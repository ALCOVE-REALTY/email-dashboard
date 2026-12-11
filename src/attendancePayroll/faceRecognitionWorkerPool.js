// Attendance & Payroll (WI) - worker_threads pool manager for the YuNet+SFace
// pipeline (2026-12, direct instruction). Keeps the main Express event loop
// free of CPU-heavy pixel math by handing every punch frame's full
// decode+detect+embed pipeline to a pool of worker_threads, sized to the
// machine's own CPU cores. See faceRecognitionWorker.js for what runs inside
// each worker.
const os = require('os');
const path = require('path');
const { Worker } = require('worker_threads');

const POOL_SIZE = Math.max(1, os.cpus().length - 1);
const QUEUE_TIMEOUT_MS = 10000;
const WORKER_SCRIPT = path.join(__dirname, 'faceRecognitionWorker.js');

let workers = null; // array of { worker, busy, nextJobId }
let initPromise = null;
const queue = []; // { jpegBuffer, scoreThreshold, resolve, reject, enqueuedAt, timeoutHandle }

function spawnWorker() {
  return new Promise((resolve, reject) => {
    const worker = new Worker(WORKER_SCRIPT);
    const entry = { worker, busy: false, currentJob: null };
    let settledReady = false;

    worker.on('message', (msg) => {
      if (!msg) return;
      if (msg.type === 'ready') {
        if (settledReady) return;
        settledReady = true;
        if (msg.ok) {
          resolve(entry);
        } else {
          reject(new Error('Worker failed to warm up: ' + msg.error));
        }
        return;
      }
      if (msg.type === 'result') {
        const job = entry.currentJob;
        entry.currentJob = null;
        entry.busy = false;
        if (job) {
          clearTimeout(job.timeoutHandle);
          if (msg.ok) job.resolve({ embedding: Float32Array.from(new Float32Array(msg.embedding)), facesDetected: msg.facesDetected });
          else job.reject(Object.assign(new Error(msg.error || 'Face recognition failed.'), { facesDetected: msg.facesDetected || 0 }));
        }
        dispatchNext();
      }
    });

    worker.on('error', (err) => {
      if (!settledReady) {
        settledReady = true;
        reject(err);
        return;
      }
      const job = entry.currentJob;
      entry.currentJob = null;
      entry.busy = false;
      if (job) {
        clearTimeout(job.timeoutHandle);
        job.reject(err);
      }
      dispatchNext();
    });

    worker.on('exit', (code) => {
      if (!workers) return;
      const idx = workers.indexOf(entry);
      if (idx !== -1) workers.splice(idx, 1);
      if (code !== 0) {
        // A crashed worker's current job (if any) already got rejected via
        // the 'error' event above in the normal case; if the process died
        // without one (a hard native crash), reject here so the caller is
        // never left hanging forever.
        if (entry.currentJob) {
          clearTimeout(entry.currentJob.timeoutHandle);
          entry.currentJob.reject(new Error('Worker exited unexpectedly (code ' + code + ').'));
        }
      }
    });
  });
}

async function init() {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    workers = [];
    const spawned = await Promise.all(Array.from({ length: POOL_SIZE }, spawnWorker));
    workers.push(...spawned);
    return workers;
  })();
  return initPromise;
}

function dispatchNext() {
  if (!queue.length) return;
  const idleWorker = workers && workers.find((w) => !w.busy);
  if (!idleWorker) return;
  const job = queue.shift();
  clearTimeout(job.queueTimeoutHandle);
  idleWorker.busy = true;
  idleWorker.currentJob = job;
  job.timeoutHandle = setTimeout(() => {
    // A worker that never replies (a true hang, not just slow) must not
    // wedge this slot forever - reject the caller and let the pool keep
    // going; the worker itself is left running (killing/respawning a truly
    // wedged worker is a further hardening step, not required to hit the
    // stated 1s/5s targets today).
    if (idleWorker.currentJob === job) {
      idleWorker.currentJob = null;
      idleWorker.busy = false;
      job.reject(new Error('Face recognition timed out.'));
      dispatchNext();
    }
  }, QUEUE_TIMEOUT_MS);
  idleWorker.worker.postMessage({ type: 'job', id: Date.now(), jpegBuffer: job.jpegBuffer, scoreThreshold: job.scoreThreshold }, [job.jpegBuffer]);
}

async function recognizeFace(jpegBuffer, scoreThreshold) {
  await init();
  return new Promise((resolve, reject) => {
    // jpegBuffer is transferred (zero-copy) into the worker - callers must
    // not reuse the buffer they pass in after calling this.
    const transferable = jpegBuffer.buffer.slice(jpegBuffer.byteOffset, jpegBuffer.byteOffset + jpegBuffer.byteLength);
    const job = { jpegBuffer: transferable, scoreThreshold, resolve, reject, enqueuedAt: Date.now() };
    job.queueTimeoutHandle = setTimeout(() => {
      const idx = queue.indexOf(job);
      if (idx !== -1) {
        queue.splice(idx, 1);
        reject(Object.assign(new Error('Server busy, please retry in a few seconds'), { code: 'FACE_POOL_BUSY' }));
      }
    }, QUEUE_TIMEOUT_MS);
    queue.push(job);
    dispatchNext();
  });
}

function poolStats() {
  return {
    poolSize: workers ? workers.length : 0,
    busy: workers ? workers.filter((w) => w.busy).length : 0,
    queued: queue.length
  };
}

module.exports = { recognizeFace, init, poolStats, POOL_SIZE, QUEUE_TIMEOUT_MS };
