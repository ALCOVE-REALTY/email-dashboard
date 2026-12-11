// Attendance & Payroll (WI) - worker_threads entry point for the YuNet+SFace
// pipeline (2026-12, direct instruction - concurrency fix). ALL of the
// CPU-heavy work for one punch frame (JPEG decode, YuNet detect+decode,
// alignment warp, SFace embed) runs INSIDE this worker thread, never on the
// main Express event-loop thread - so 20 concurrent punches can genuinely
// run across CPU cores instead of serializing behind the main thread's one
// JS execution context (confirmed live: before this fix, 20 concurrent
// punches took ~15s EACH, not in parallel, since every punch's own
// synchronous pixel-math loops blocked the single JS thread in turn).
const { parentPort } = require('worker_threads');
const faceRecognitionService = require('./faceRecognitionService');
const imageDecodeService = require('./imageDecodeService');

// Pre-warm this worker's own ONNX sessions once at startup (session
// creation + the first inference call are both meaningfully slower than a
// warm run) - done once per worker process, well before any real traffic
// reaches the pool (faceRecognitionWorkerPool waits for a 'ready' message
// from every worker before treating the pool as usable).
async function warmUp() {
  try {
    const dummy = new Uint8Array(64 * 64 * 4).fill(128);
    await faceRecognitionService.detectAndEmbedBest(dummy, 64, 64, 0.99); // threshold 0.99 - this dummy frame is never expected to "detect" anything, only to force both ONNX sessions to load and run once
  } catch (err) {
    // A warm-up failure (e.g. a genuinely corrupt model file, caught by
    // modelIntegrityService) must still surface - the pool's 'ready' message
    // carries it so the main thread can fail closed, never silently treat
    // an unusable worker as ready.
    parentPort.postMessage({ type: 'ready', ok: false, error: err && err.message ? err.message : String(err) });
    return;
  }
  parentPort.postMessage({ type: 'ready', ok: true });
}

parentPort.on('message', async (msg) => {
  if (!msg || msg.type !== 'job') return;
  const { id, jpegBuffer, scoreThreshold } = msg;
  try {
    const buf = Buffer.from(jpegBuffer);
    const decoded = imageDecodeService.decodeJpeg(buf);
    if (!decoded.ok) {
      parentPort.postMessage({ type: 'result', id, ok: false, error: decoded.error });
      return;
    }
    const result = await faceRecognitionService.detectAndEmbedBest(decoded.data, decoded.width, decoded.height, scoreThreshold);
    if (!result.ok) {
      parentPort.postMessage({ type: 'result', id, ok: false, error: result.error, facesDetected: result.facesDetected || 0 });
      return;
    }
    const embeddingBuffer = result.embedding.buffer.slice(result.embedding.byteOffset, result.embedding.byteOffset + result.embedding.byteLength);
    parentPort.postMessage({ type: 'result', id, ok: true, embedding: embeddingBuffer, facesDetected: result.facesDetected }, [embeddingBuffer]);
  } catch (err) {
    parentPort.postMessage({ type: 'result', id, ok: false, error: err && err.message ? err.message : String(err) });
  }
});

warmUp();
