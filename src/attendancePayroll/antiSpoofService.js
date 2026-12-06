// Attendance & Payroll (WI) - PASSIVE ANTI-SPOOF (2026-12 security incident
// fix - see docs/attendance-payroll/PROGRESS_REPORT.md "Round 12"). Runs a
// real MiniFASNet (Silent-Face-Anti-Spoofing, Apache-2.0) ONNX model
// SERVER-SIDE to score whether a submitted face crop shows a live person
// or a print/screen-replay attack - the old client-only "second frame
// detected a face" heuristic gave zero real protection against a static
// photo (see policyService.js's own comment for the full incident).
//
// Preprocessing exactly matches the reference PyTorch->ONNX conversion
// (yakhyo/face-anti-spoofing, Apache-2.0) this model was sourced from:
// 80x80 input, CHW, BGR channel order, raw 0-255 pixel values (NO mean/std
// normalization). The crop/resize itself happens CLIENT-SIDE (browser
// <canvas>, two scales - 2.7x and 4.0x around the detected face box, per
// MiniFASNetV2/V1SE's own trained scale) specifically so no new
// server-side image-decoding dependency (sharp/jimp/canvas) is needed -
// the client sends raw RGBA pixel arrays for an already-80x80 crop, and
// this file only ever does tensor math on numbers it's given, never an
// image decode. onnxruntime-node is the ONE new, explicitly user-approved
// dependency.
const path = require('path');

const MODEL_DIR = path.join(__dirname, '..', '..', 'models', 'anti-spoof');
const INPUT_SIZE = 80;
const REAL_CLASS_INDEX = 1; // 3-class logits: community convention + the reference wrapper - index 1 = "Real"

let ort = null;
function getOrt() {
  if (!ort) ort = require('onnxruntime-node');
  return ort;
}

let sessionV2Promise = null; // scale 2.7
let sessionV1SEPromise = null; // scale 4.0
function getSessionV2() {
  if (!sessionV2Promise) sessionV2Promise = getOrt().InferenceSession.create(path.join(MODEL_DIR, 'MiniFASNetV2.onnx'));
  return sessionV2Promise;
}
function getSessionV1SE() {
  if (!sessionV1SEPromise) sessionV1SEPromise = getOrt().InferenceSession.create(path.join(MODEL_DIR, 'MiniFASNetV1SE.onnx'));
  return sessionV1SEPromise;
}

function softmax(logits) {
  const max = Math.max.apply(null, logits);
  const exps = logits.map((x) => Math.exp(x - max));
  const sum = exps.reduce((a, b) => a + b, 0);
  return exps.map((x) => x / sum);
}

// pixels: a flat RGBA array (Uint8ClampedArray-shaped, plain numbers over
// JSON), length must be exactly INPUT_SIZE*INPUT_SIZE*4 (an already
// 80x80-cropped frame - cropping/resizing happens client-side). Produces a
// CHW, BGR, un-normalized Float32Array matching the model's real training
// preprocessing (source images were read via OpenCV, which is BGR).
function validatePixels(pixels) {
  return Array.isArray(pixels) && pixels.length === INPUT_SIZE * INPUT_SIZE * 4;
}

function rgbaPixelsToBgrChwTensor(pixels) {
  const n = INPUT_SIZE * INPUT_SIZE;
  const data = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    const r = pixels[i * 4];
    const g = pixels[i * 4 + 1];
    const b = pixels[i * 4 + 2];
    data[i] = b;           // channel 0 = B
    data[n + i] = g;       // channel 1 = G
    data[2 * n + i] = r;   // channel 2 = R
  }
  return data;
}

async function scoreWithSession(sessionPromise, pixels) {
  if (!validatePixels(pixels)) return { ok: false, error: 'Expected an 80x80 RGBA pixel crop.' };
  const session = await sessionPromise;
  const tensorData = rgbaPixelsToBgrChwTensor(pixels);
  const ortLib = getOrt();
  const tensor = new ortLib.Tensor('float32', tensorData, [1, 3, INPUT_SIZE, INPUT_SIZE]);
  const results = await session.run({ input: tensor });
  const output = Array.from(results.output.data);
  const probs = softmax(output);
  return { ok: true, realScore: probs[REAL_CLASS_INDEX] };
}

// One captured frame must include BOTH scales (2.7x in scale2p7Pixels,
// 4.0x in scale4p0Pixels) - the ensemble is the average of both models'
// "real" probability for that frame.
async function scoreFrame(frame) {
  const [r2, r1] = await Promise.all([
    scoreWithSession(getSessionV2(), frame.scale2p7Pixels),
    scoreWithSession(getSessionV1SE(), frame.scale4p0Pixels)
  ]);
  if (!r2.ok) return { ok: false, error: r2.error };
  if (!r1.ok) return { ok: false, error: r1.error };
  return { ok: true, score: (r2.realScore + r1.realScore) / 2 };
}

// frames: array of >= 3 {scale2p7Pixels, scale4p0Pixels} - the real/spoof
// score is the average across every submitted crop (policyService.js's
// own comment on livenessPassScore/livenessChallengeScore describes this
// exact shape).
async function assessLiveness(frames) {
  if (!Array.isArray(frames) || frames.length < 3) {
    return { ok: false, error: 'At least 3 face frames are required for the liveness check.' };
  }
  const perFrame = [];
  for (const frame of frames) {
    const result = await scoreFrame(frame);
    if (!result.ok) return { ok: false, error: result.error || 'Liveness scoring failed.' };
    perFrame.push(result.score);
  }
  const avgScore = perFrame.reduce((a, b) => a + b, 0) / perFrame.length;
  const minScore = Math.min.apply(null, perFrame);
  return { ok: true, avgScore, minScore, perFrame };
}

module.exports = {
  INPUT_SIZE, REAL_CLASS_INDEX,
  validatePixels, rgbaPixelsToBgrChwTensor, softmax,
  scoreFrame, assessLiveness,
  getSessionV2, getSessionV1SE
};
