// Attendance & Payroll (WI) - YuNet (face detection) + SFace (recognition),
// 2026-12 direct instruction (SFace migration, Option C - "full YuNet+SFace
// server-side"). Replaces face-api.js as the production IDENTITY match
// engine (chosen after a 3-model LFW benchmark: best FRR @ FAR 0.01%,
// ~50ms/frame, Apache-2.0 - see docs/attendance-payroll/FACE_SECURITY.md
// item #1 and models/MODELS.md). face-api.js stays CLIENT-SIDE for UX only
// (face-box guidance, the active-liveness-challenge yaw) - it is never again
// the source of the identity decision once this is wired into punchService.
//
// Both ONNX graphs are raw (no OpenCV-style built-in pre/post-processing) -
// this file re-implements YuNet's anchor-free box/keypoint decode and
// SFace's 5-point ArcFace alignment entirely in JS. NONE of this was
// reverse-engineered from memory or guessed: every formula below (stride
// loop, box/keypoint decode, the score formula, the ArcFace reference
// template, the BGR->RGB preprocessing swap) was validated by running real
// images through OpenCV's own cv2.FaceDetectorYN/cv2.FaceRecognizerSF as a
// ground-truth oracle (scratch-only, local, never shipped) until this JS
// port matched to within floating-point noise - see
// scripts/check-attendance-payroll-face-recognition.js for the resulting
// regression tests, and models/MODELS.md for a summary of the validation.
const path = require('path');
const modelIntegrityService = require('./modelIntegrityService');

const MODEL_DIR = path.join(__dirname, '..', '..', 'models', 'face-recognition');
const YUNET_PATH = path.join(MODEL_DIR, 'yunet.onnx');
const SFACE_PATH = path.join(MODEL_DIR, 'sface.onnx');

const YUNET_INPUT_SIZE = 640;
const YUNET_STRIDES = [8, 16, 32];
const LETTERBOX_PAD_VALUE = 114; // standard YOLO-style neutral-gray padding
const DEFAULT_SCORE_THRESHOLD = 0.6;
const NMS_IOU_THRESHOLD = 0.3; // matches OpenCV's own FaceDetectorYN default, confirmed against it directly
const SFACE_INPUT_SIZE = 112;

// Standard, widely-published ArcFace 112x112 reference landmark template -
// confirmed (not assumed) to reproduce OpenCV's own alignCrop() output
// (mean pixel diff ~0.0005 across a real-image sample, final embedding
// cosine similarity 1.000000) during this feature's own validation.
const ARCFACE_DST = [
  [38.2946, 51.6963],
  [73.5318, 51.5014],
  [56.0252, 71.7366],
  [41.5493, 92.3655],
  [70.7299, 92.2041]
];

let ort = null;
function getOrt() {
  if (!ort) {
    ort = require('onnxruntime-node');
    // Suppress onnxruntime-node's own "warning"/"info" graph-optimization
    // console spam on every session create - errors/fatals still surface.
    ort.env.logLevel = 'error';
  }
  return ort;
}

let integrityChecked = false;
let integrityError = null;
function ensureIntegrity() {
  if (integrityChecked) {
    if (integrityError) throw integrityError;
    return;
  }
  integrityChecked = true;
  try {
    modelIntegrityService.verifyModelDir(MODEL_DIR);
  } catch (err) {
    integrityError = err;
    throw err;
  }
}

// intraOpNumThreads/interOpNumThreads pinned to 1: onnxruntime-node's own
// default spins up a per-session internal thread pool sized to the
// machine's CPU count. Each faceRecognitionWorkerPool worker thread loads
// BOTH sessions - with the default left in place, N worker threads x 2
// sessions x (CPU-count) internal threads massively oversubscribes the
// real core count, which is what the worker-pool concurrency fix is
// supposed to avoid in the first place (confirmed live: 20-concurrent got
// WORSE after moving to worker threads until this was pinned - the pool's
// own one-job-per-worker model is the only parallelism intended here).
const SINGLE_THREAD_SESSION_OPTIONS = { intraOpNumThreads: 1, interOpNumThreads: 1 };

let yunetSessionPromise = null;
function getYunetSession() {
  ensureIntegrity();
  if (!yunetSessionPromise) yunetSessionPromise = getOrt().InferenceSession.create(YUNET_PATH, SINGLE_THREAD_SESSION_OPTIONS);
  return yunetSessionPromise;
}
let sfaceSessionPromise = null;
function getSfaceSession() {
  ensureIntegrity();
  if (!sfaceSessionPromise) sfaceSessionPromise = getOrt().InferenceSession.create(SFACE_PATH, SINGLE_THREAD_SESSION_OPTIONS);
  return sfaceSessionPromise;
}

// ---- pixel helpers --------------------------------------------------

// Bilinear-samples an RGBA buffer (as produced by imageDecodeService) at a
// fractional (x, y), clamped to the image bounds - returns [r, g, b]
// (alpha is never used anywhere in this pipeline). Matches OpenCV's default
// INTER_LINEAR edge behavior (clamp-to-edge) closely enough for this
// purpose - this function is only ever used to shrink a frame down to
// YUNET_INPUT_SIZE, never to read past a real edge pixel meaningfully.
function sampleRGBABilinear(rgba, width, height, x, y) {
  const cx = Math.min(Math.max(x, 0), width - 1);
  const cy = Math.min(Math.max(y, 0), height - 1);
  const x0 = Math.floor(cx), y0 = Math.floor(cy);
  const x1 = Math.min(x0 + 1, width - 1), y1 = Math.min(y0 + 1, height - 1);
  const fx = cx - x0, fy = cy - y0;
  const idx = (xx, yy) => (yy * width + xx) * 4;
  const out = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const p00 = rgba[idx(x0, y0) + c];
    const p10 = rgba[idx(x1, y0) + c];
    const p01 = rgba[idx(x0, y1) + c];
    const p11 = rgba[idx(x1, y1) + c];
    const top = p00 + (p10 - p00) * fx;
    const bottom = p01 + (p11 - p01) * fx;
    out[c] = top + (bottom - top) * fy;
  }
  return out;
}

// Resizes an RGBA source to (newW, newH) and writes it into a BGR, HWC,
// uint8-rounded canvas (a plain Uint8Array) - rounding to uint8 BEFORE the
// ONNX tensor cast deliberately mirrors cv2.resize()'s own uint8 output
// (confirmed during validation to matter for bit-faithfulness, not an
// arbitrary choice).
function resizeRGBAToBgrUint8(rgba, width, height, newW, newH) {
  const out = new Uint8Array(newW * newH * 3);
  const scaleX = width / newW, scaleY = height / newH;
  for (let oy = 0; oy < newH; oy++) {
    const sy = (oy + 0.5) * scaleY - 0.5;
    for (let ox = 0; ox < newW; ox++) {
      const sx = (ox + 0.5) * scaleX - 0.5;
      const [r, g, b] = sampleRGBABilinear(rgba, width, height, sx, sy);
      const o = (oy * newW + ox) * 3;
      out[o] = Math.round(b); // BGR order
      out[o + 1] = Math.round(g);
      out[o + 2] = Math.round(r);
    }
  }
  return out;
}

// Letterboxes an RGBA frame into a YUNET_INPUT_SIZE square BGR canvas -
// resize (keeping aspect ratio) + pad at the bottom/right only (top-left
// placement, no centering - simpler, and the coordinate remap this implies
// was itself validated: dividing a decoded box/keypoint by `scale` maps it
// directly back to the original frame, confirmed to ~0.00002px against
// OpenCV's own detector on a genuinely non-square test frame).
function letterboxToBgrCanvas(rgba, width, height, size, padValue) {
  const scale = size / Math.max(width, height);
  const newW = Math.max(1, Math.round(width * scale));
  const newH = Math.max(1, Math.round(height * scale));
  const resized = resizeRGBAToBgrUint8(rgba, width, height, newW, newH);
  const canvas = new Uint8Array(size * size * 3).fill(padValue);
  for (let y = 0; y < newH; y++) {
    const srcRowStart = y * newW * 3;
    const dstRowStart = y * size * 3;
    canvas.set(resized.subarray(srcRowStart, srcRowStart + newW * 3), dstRowStart);
  }
  return { canvas, scale, newW, newH };
}

// HWC BGR uint8 -> CHW float32 (NCHW tensor data, batch size 1) - no
// mean/std normalization, raw 0-255 values (confirmed to match both
// OpenCV's YuNet AND SFace preprocessing during validation - only SFace
// additionally needs a BGR->RGB channel swap, done separately in
// bgrToRgbChwFloat32 below, right before the embedding net).
function bgrHwcToChwFloat32(canvas, size) {
  const n = size * size;
  const data = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    data[i] = canvas[i * 3];         // B
    data[n + i] = canvas[i * 3 + 1]; // G
    data[2 * n + i] = canvas[i * 3 + 2]; // R
  }
  return data;
}

// Same as above but swaps B and R first - confirmed (not assumed) that
// SFace's embedding net needs RGB order, unlike YuNet's BGR (cosine
// similarity against OpenCV's own feature() output was ~0.89-0.97 with raw
// BGR, 1.000000 once swapped to RGB).
function bgrHwcToRgbChwFloat32(canvas, size) {
  const n = size * size;
  const data = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    data[i] = canvas[i * 3 + 2];         // R
    data[n + i] = canvas[i * 3 + 1];     // G
    data[2 * n + i] = canvas[i * 3];     // B
  }
  return data;
}

// Bilinear-samples a BGR HWC uint8 canvas at a fractional (x, y) - returns
// [b, g, r], 0 (black) for any out-of-bounds sample (matches
// cv2.warpAffine's own borderValue=0 used throughout this feature's
// validation).
function sampleBgrCanvasBilinear(canvas, size, x, y) {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const x1 = x0 + 1, y1 = y0 + 1;
  const fx = x - x0, fy = y - y0;
  const inBounds = (xx, yy) => xx >= 0 && xx < size && yy >= 0 && yy < size;
  const at = (xx, yy, c) => (inBounds(xx, yy) ? canvas[(yy * size + xx) * 3 + c] : 0);
  const out = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const p00 = at(x0, y0, c), p10 = at(x1, y0, c), p01 = at(x0, y1, c), p11 = at(x1, y1, c);
    const top = p00 + (p10 - p00) * fx;
    const bottom = p01 + (p11 - p01) * fx;
    out[c] = top + (bottom - top) * fy;
  }
  return out;
}

// Warps a BGR HWC uint8 canvas through a forward 2x3 affine matrix M (maps
// SOURCE coords -> DEST coords, same convention as cv2.warpAffine's default)
// into an outSize x outSize BGR HWC uint8 crop - inverts M once, then
// bilinear-samples the source for every destination pixel. Confirmed
// against cv2.warpAffine's own output during validation (the Python
// reference implementation of this exact math, via cv2.warpAffine itself,
// was what the alignment/embedding pipeline was validated against).
function warpAffineBgr(canvas, size, M, outSize) {
  // M = [[a, b, tx], [c, d, ty]] maps [x,y,1] (source) -> [x',y'] (dest).
  // Invert the 2x2 linear part + translation to go dest -> source.
  const [a, b, tx] = M[0];
  const [c, d, ty] = M[1];
  const det = a * d - b * c;
  if (Math.abs(det) < 1e-12) return null; // degenerate landmarks - caller treats this as a failed alignment
  const ia = d / det, ib = -b / det;
  const ic = -c / det, id = a / det;
  const out = new Uint8Array(outSize * outSize * 3);
  for (let oy = 0; oy < outSize; oy++) {
    for (let ox = 0; ox < outSize; ox++) {
      const dx = ox - tx, dy = oy - ty;
      const sx = ia * dx + ib * dy;
      const sy = ic * dx + id * dy;
      const [bb, gg, rr] = sampleBgrCanvasBilinear(canvas, size, sx, sy);
      const o = (oy * outSize + ox) * 3;
      out[o] = Math.round(bb); out[o + 1] = Math.round(gg); out[o + 2] = Math.round(rr);
    }
  }
  return out;
}

// ---- similarity transform (5-point alignment) ------------------------

// Solves the 2D similarity transform (uniform scale + rotation +
// translation, 4 degrees of freedom: u = a*x - b*y + tx, v = b*x + a*y + ty)
// minimizing least-squares error over N point correspondences, via the
// normal equations (a small, fixed 4x4 linear system - Gaussian elimination
// with partial pivoting, a standard, unambiguous numerical method, not a
// guessed formula). Confirmed (not assumed) to be numerically equivalent to
// the textbook Umeyama/SVD similarity solution for this landmark-alignment
// use case (max coefficient difference ~0.00002 across a real-image sample,
// final embedding cosine similarity ~0.9999994) - chosen over an SVD-based
// solve specifically because a 2x2 SVD closed form is easy to get subtly
// wrong from memory, while this is a plain least-squares linear solve.
function solveSimilarityTransform(src, dst) {
  const n = src.length;
  // Normal equations for A^T A x = A^T b, x = [a, b, tx, ty]
  const ATA = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  const ATb = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    const [x, y] = src[i];
    const [u, v] = dst[i];
    // row1: [x, -y, 1, 0] . [a,b,tx,ty] = u
    // row2: [y,  x, 0, 1] . [a,b,tx,ty] = v
    const rows = [
      { coeffs: [x, -y, 1, 0], rhs: u },
      { coeffs: [y, x, 0, 1], rhs: v }
    ];
    for (const row of rows) {
      for (let p = 0; p < 4; p++) {
        for (let q = 0; q < 4; q++) ATA[p][q] += row.coeffs[p] * row.coeffs[q];
        ATb[p] += row.coeffs[p] * row.rhs;
      }
    }
  }
  const sol = solveLinearSystem4(ATA, ATb);
  if (!sol) return null;
  const [a, b, tx, ty] = sol;
  return [[a, -b, tx], [b, a, ty]];
}

// Gaussian elimination with partial pivoting for a small, fixed 4x4 system
// - standard, deterministic, no external dependency.
function solveLinearSystem4(A, b) {
  const n = 4;
  const M = A.map((row, i) => row.concat([b[i]]));
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    if (Math.abs(M[pivot][col]) < 1e-12) return null;
    if (pivot !== col) { const tmp = M[col]; M[col] = M[pivot]; M[pivot] = tmp; }
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col] / M[col][col];
      for (let c = col; c <= n; c++) M[r][c] -= factor * M[col][c];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

// ---- YuNet decode ------------------------------------------------------

function sigmoidAlreadyApplied(v) {
  // Confirmed during validation: this exported graph's cls_*/obj_* outputs
  // are ALREADY sigmoid-activated probabilities (not raw logits) - clamped
  // defensively in case of any numerical drift, never re-sigmoided.
  return Math.min(Math.max(v, 0), 1);
}

function decodeYuNetOutputs(outputsByName, scoreThreshold) {
  const candidates = [];
  for (const stride of YUNET_STRIDES) {
    const cls = outputsByName['cls_' + stride].data;
    const obj = outputsByName['obj_' + stride].data;
    const bbox = outputsByName['bbox_' + stride].data;
    const kps = outputsByName['kps_' + stride].data;
    const fw = YUNET_INPUT_SIZE / stride;
    const count = cls.length;
    for (let idx = 0; idx < count; idx++) {
      const score = Math.sqrt(sigmoidAlreadyApplied(cls[idx]) * sigmoidAlreadyApplied(obj[idx]));
      if (score < scoreThreshold) continue;
      const row = Math.floor(idx / fw);
      const col = idx % fw;
      const bo = idx * 4;
      const dx = bbox[bo], dy = bbox[bo + 1], dw = bbox[bo + 2], dh = bbox[bo + 3];
      const cx = (col + dx) * stride;
      const cy = (row + dy) * stride;
      const w = Math.exp(dw) * stride;
      const h = Math.exp(dh) * stride;
      const x = cx - w / 2;
      const y = cy - h / 2;
      const ko = idx * 10;
      const landmarks = [];
      for (let k = 0; k < 5; k++) {
        const kx = (col + kps[ko + 2 * k]) * stride;
        const ky = (row + kps[ko + 2 * k + 1]) * stride;
        landmarks.push([kx, ky]);
      }
      candidates.push({ x, y, w, h, score, landmarks });
    }
  }
  return candidates;
}

function boxIou(a, b) {
  const ax1 = a.x, ay1 = a.y, ax2 = a.x + a.w, ay2 = a.y + a.h;
  const bx1 = b.x, by1 = b.y, bx2 = b.x + b.w, by2 = b.y + b.h;
  const ix1 = Math.max(ax1, bx1), iy1 = Math.max(ay1, by1);
  const ix2 = Math.min(ax2, bx2), iy2 = Math.min(ay2, by2);
  const iw = Math.max(0, ix2 - ix1), ih = Math.max(0, iy2 - iy1);
  const inter = iw * ih;
  const union = a.w * a.h + b.w * b.h - inter;
  return union > 0 ? inter / union : 0;
}

function nms(candidates, iouThreshold) {
  const sorted = candidates.slice().sort((p, q) => q.score - p.score);
  const keep = [];
  for (const c of sorted) {
    if (keep.every((k) => boxIou(c, k) < iouThreshold)) keep.push(c);
  }
  return keep;
}

// ---- public API ---------------------------------------------------------

// rgba: Uint8ClampedArray/Uint8Array from imageDecodeService.decodeJpeg.
// Returns { ok: true, faces: [{x,y,w,h,score,landmarks}], ... } in the
// YUNET_INPUT_SIZE letterboxed canvas's own coordinate space (NOT the
// original frame - alignment/embedding below work directly in this space,
// so no remap is needed for the identity pipeline itself) plus `scale` for
// any caller that wants to report a box in original-frame coordinates
// (dividing x/y/w/h by `scale` - validated separately to ~0.00002px).
async function detectFaces(rgba, width, height, scoreThreshold) {
  const threshold = typeof scoreThreshold === 'number' ? scoreThreshold : DEFAULT_SCORE_THRESHOLD;
  const { canvas, scale } = letterboxToBgrCanvas(rgba, width, height, YUNET_INPUT_SIZE, LETTERBOX_PAD_VALUE);
  const session = await getYunetSession();
  const ortLib = getOrt();
  const tensorData = bgrHwcToChwFloat32(canvas, YUNET_INPUT_SIZE);
  const tensor = new ortLib.Tensor('float32', tensorData, [1, 3, YUNET_INPUT_SIZE, YUNET_INPUT_SIZE]);
  const results = await session.run({ input: tensor });
  const candidates = decodeYuNetOutputs(results, threshold);
  const faces = nms(candidates, NMS_IOU_THRESHOLD);
  return { canvas, scale, faces };
}

// Aligns + embeds the given face (as returned by detectFaces, same
// letterboxed-canvas coordinate space) - returns a 128-float Float32Array
// embedding, or null if the landmarks are degenerate (near-zero-area,
// should never happen for a real detection above DEFAULT_SCORE_THRESHOLD).
async function embedFace(canvas, face) {
  const M = solveSimilarityTransform(face.landmarks, ARCFACE_DST);
  if (!M) return null;
  const aligned = warpAffineBgr(canvas, YUNET_INPUT_SIZE, M, SFACE_INPUT_SIZE);
  if (!aligned) return null;
  const session = await getSfaceSession();
  const ortLib = getOrt();
  const tensorData = bgrHwcToRgbChwFloat32(aligned, SFACE_INPUT_SIZE);
  const tensor = new ortLib.Tensor('float32', tensorData, [1, 3, SFACE_INPUT_SIZE, SFACE_INPUT_SIZE]);
  const results = await session.run({ data: tensor }); // confirmed via onnxruntime introspection - this graph's input tensor is named "data", not "input" (unlike yunet.onnx)
  const outputName = Object.keys(results)[0];
  return Float32Array.from(results[outputName].data);
}

// rgba/width/height: a decoded JPEG frame. Returns the single BEST-scoring
// face's embedding plus the TOTAL number of faces detected (>1 is a
// multiple-faces signal for a future caller - this function itself makes
// no accept/reject decision, it only reports facesDetected) - or
// { ok: false, error } if no face/alignment failure.
async function detectAndEmbedBest(rgba, width, height, scoreThreshold) {
  const { canvas, faces } = await detectFaces(rgba, width, height, scoreThreshold);
  if (!faces.length) return { ok: false, error: 'No face detected.', facesDetected: 0 };
  const best = faces[0]; // already sorted by score (desc) via nms()
  const embedding = await embedFace(canvas, best);
  if (!embedding) return { ok: false, error: 'Face alignment failed.', facesDetected: faces.length };
  return { ok: true, embedding, face: best, facesDetected: faces.length };
}

function cosineDistance(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  if (denom === 0) return 1;
  return 1 - dot / denom;
}

module.exports = {
  YUNET_INPUT_SIZE, SFACE_INPUT_SIZE, DEFAULT_SCORE_THRESHOLD, NMS_IOU_THRESHOLD, ARCFACE_DST,
  letterboxToBgrCanvas, bgrHwcToChwFloat32, bgrHwcToRgbChwFloat32,
  decodeYuNetOutputs, nms, boxIou, solveSimilarityTransform, warpAffineBgr,
  detectFaces, embedFace, detectAndEmbedBest, cosineDistance,
  ensureIntegrity
};
