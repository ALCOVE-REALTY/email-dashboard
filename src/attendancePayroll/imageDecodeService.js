// Attendance & Payroll (WI) - JPEG decode wrapper (2026-12, direct
// instruction, SFace migration Option C). jpeg-js (pure JS, BSD-3-Clause, zero
// dependencies, no native binary - deliberately chosen over `sharp` to avoid
// a native-binary deploy risk in Alcove Deploy's Docker image) is the ONE
// place in this codebase that decodes a JPEG - kept behind this thin wrapper
// specifically so a future switch to `sharp` (if point 4's concurrency
// measurement ever needs it) is a one-file change, never a call-site hunt.
//
// SAFETY (direct instruction) - a small/malformed JPEG can still claim a huge
// decoded resolution (a classic "decompression bomb": a few KB of compressed
// data unpacking to gigabytes of raw pixels) - checked BEFORE any decode
// work via jpeg-js's own `maxResolutionInMP`/`maxMemoryUsageInMB` options
// (added for exactly this attack class), not just by inspecting the
// post-decode width/height after the expensive part already happened. The
// raw upload byte size is also capped first, cheaply, before jpeg-js ever
// sees the buffer at all.
const jpeg = require('jpeg-js');

const MAX_JPEG_BYTES = 1024 * 1024; // 1 MB - a 640px-long-side frame at q0.8 is ~tens of KB
const MAX_DIMENSION = 1280; // long side - a client-side bug/attacker sending a bigger frame than asked is rejected, not silently resized
const MAX_RESOLUTION_MP = (MAX_DIMENSION * MAX_DIMENSION) / 1e6; // generous square upper bound, real frames are far smaller
const MAX_MEMORY_MB = 32; // MAX_DIMENSION^2 * 4 bytes (RGBA) is ~6.5MB - a wide margin, still far below jpeg-js's own 512MB default

// buffer: a Node Buffer of raw JPEG bytes (never written to disk - this
// function only ever returns a decoded in-memory pixel array to its caller).
// Returns { ok: true, data (Uint8ClampedArray RGBA), width, height } or
// { ok: false, error } - never throws, so a bad/oversized upload is always a
// clean rejection for the caller (punchService) to turn into a normal
// "please try again" response, never an unhandled crash.
function decodeJpeg(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) {
    return { ok: false, error: 'No image data was provided.' };
  }
  if (buffer.length > MAX_JPEG_BYTES) {
    return { ok: false, error: `Image is too large (${buffer.length} bytes, max ${MAX_JPEG_BYTES}).` };
  }
  let decoded;
  try {
    decoded = jpeg.decode(buffer, {
      maxResolutionInMP: MAX_RESOLUTION_MP,
      maxMemoryUsageInMB: MAX_MEMORY_MB,
      formatAsRGBA: true
    });
  } catch (err) {
    return { ok: false, error: 'Could not decode image: ' + (err && err.message ? err.message : String(err)) };
  }
  if (!decoded || !decoded.width || !decoded.height || !decoded.data) {
    return { ok: false, error: 'Decoded image had no usable pixel data.' };
  }
  if (decoded.width > MAX_DIMENSION || decoded.height > MAX_DIMENSION) {
    return { ok: false, error: `Decoded image is too large (${decoded.width}x${decoded.height}, max ${MAX_DIMENSION} per side).` };
  }
  return { ok: true, data: decoded.data, width: decoded.width, height: decoded.height };
}

module.exports = { decodeJpeg, MAX_JPEG_BYTES, MAX_DIMENSION };
