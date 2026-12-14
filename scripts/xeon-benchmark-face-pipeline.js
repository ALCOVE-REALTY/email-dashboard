// Offline CPU/RAM benchmark of the real punch face-recognition pipeline
// (YuNet detect + SFace embed), for Alcove IT's own use when sizing the
// production container's CPU/RAM allocation on their Xeon hardware.
//
// Scope confirmed with Subhodeep before building (2026-12-14, per
// docs/attendance-payroll/ROADMAP.md B12's own standing note): peak
// concurrency to simulate = 50-100 simultaneous punches (a shift-start
// rush across the company); steady-state measurement window = ~2 minutes;
// the script REQUIRES a real, caller-supplied face JPEG (--image) rather
// than bundling one - a committed employee photo in a script meant to
// hand to IT would not be appropriate, and synthetic noise would never
// let YuNet detect a face at all, which would silently skip the SFace
// embedding step entirely and under-measure the real cost.
//
// Exercises the EXACT production entry point (faceRecognitionWorkerPool.
// recognizeFace, worker_threads-pool-sized to os.cpus().length-1, same
// 0.6 score threshold sfaceVerifyQueueService.js's own real call uses) -
// not a reimplementation. Fully standalone: no Express server, no Redis/
// apStore, no network - confirmed by reading faceRecognitionWorkerPool.js/
// faceRecognitionWorker.js's own requires, so this genuinely runs offline
// on IT's own box with nothing but Node + this repo's node_modules.
//
// This script is MEANT to load the CPU heavily and briefly, by design -
// that is the whole point of a sizing benchmark, run on IT's own isolated
// test hardware, never on a shared dev/production box and never alongside
// this project's own pre-push gate. Do not confuse this with the
// project's general "CPU-heavy background job" caution (low-priority,
// one-at-a-time, checkpointed) - that convention is for chores sharing a
// box with live traffic; this is an intentional, isolated stress test.
//
// Usage:
//   node scripts/xeon-benchmark-face-pipeline.js --image <path-to-jpg> [--concurrency 75] [--duration 120] [--warmup 10]
//
//   --image <path>        REQUIRED. Any real JPEG with one clearly visible
//                          face (a personal/stock test photo - never a real
//                          employee's registered photo).
//   --concurrency <n>     Simultaneous in-flight punches to simulate.
//                          Default 75 (confirmed range: 50-100).
//   --duration <seconds>  Steady-state measurement window. Default 120.
//   --warmup <seconds>    Discarded warmup window before measuring (lets
//                          the worker pool and ONNX sessions settle, and
//                          fails fast if the image has no detectable
//                          face). Default 10.
const fs = require('fs');
const os = require('os');
const path = require('path');

const faceRecognitionWorkerPool = require('../src/attendancePayroll/faceRecognitionWorkerPool');

const SCORE_THRESHOLD = 0.6; // same value sfaceVerifyQueueService.js's real call uses

function parseArgs(argv) {
  const out = { concurrency: 75, duration: 120, warmup: 10 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--image') out.image = argv[++i];
    else if (a === '--concurrency') out.concurrency = parseInt(argv[++i], 10);
    else if (a === '--duration') out.duration = parseInt(argv[++i], 10);
    else if (a === '--warmup') out.warmup = parseInt(argv[++i], 10);
  }
  return out;
}

function percentile(sortedMs, p) {
  if (!sortedMs.length) return null;
  const idx = Math.min(sortedMs.length - 1, Math.floor((p / 100) * sortedMs.length));
  return sortedMs[idx];
}

function fmtMs(v) { return v === null ? 'n/a' : v.toFixed(1) + 'ms'; }

// Resource sampler - polls process.cpuUsage()/memoryUsage() on an
// interval and keeps delta-based "equivalent whole cores busy" (user+sys
// CPU time since last sample, divided by wall-clock elapsed, divided by
// nothing further - this is already in "cores" units, not a %) and RSS,
// so the final report can give IT a figure directly usable for a CPU/RAM
// container limit, not just a raw percentage.
function startResourceSampler(intervalMs) {
  const samples = [];
  let lastCpu = process.cpuUsage();
  let lastTime = Date.now();
  const handle = setInterval(() => {
    const now = Date.now();
    const cpu = process.cpuUsage();
    const elapsedMs = now - lastTime;
    const userDeltaUs = cpu.user - lastCpu.user;
    const sysDeltaUs = cpu.system - lastCpu.system;
    const equivalentCores = elapsedMs > 0 ? ((userDeltaUs + sysDeltaUs) / 1000) / elapsedMs : 0;
    samples.push({ t: now, equivalentCores, rssMb: process.memoryUsage().rss / (1024 * 1024) });
    lastCpu = cpu;
    lastTime = now;
  }, intervalMs);
  return { handle, samples };
}

async function runWindow({ imageBuffer, concurrency, durationMs, recordResult }) {
  const deadline = Date.now() + durationMs;
  let inFlight = 0;
  let stopped = false;

  return new Promise((resolve) => {
    function launchOne() {
      if (stopped) return;
      inFlight++;
      const jobBuf = Buffer.from(imageBuffer); // fresh copy - recognizeFace transfers (consumes) its input
      const startedAt = Date.now();
      faceRecognitionWorkerPool.recognizeFace(jobBuf, SCORE_THRESHOLD)
        .then((result) => { recordResult({ ok: true, ms: Date.now() - startedAt, facesDetected: result.facesDetected }); })
        .catch((err) => { recordResult({ ok: false, ms: Date.now() - startedAt, error: err.message }); })
        .finally(() => {
          inFlight--;
          if (!stopped && Date.now() < deadline) {
            launchOne();
          } else if (inFlight === 0) {
            resolve();
          }
        });
    }
    for (let i = 0; i < concurrency; i++) launchOne();
    // Safety net in case concurrency is 0 or launches finish instantly.
    const stopTimer = setTimeout(() => { stopped = true; if (inFlight === 0) resolve(); }, durationMs);
    stopTimer.unref && stopTimer.unref();
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.image) {
    console.error('Usage: node scripts/xeon-benchmark-face-pipeline.js --image <path-to-jpg> [--concurrency 75] [--duration 120] [--warmup 10]');
    console.error('--image is required - a real JPEG with a visible face (never a real employee\'s registered photo).');
    process.exit(1);
  }
  const imagePath = path.resolve(args.image);
  if (!fs.existsSync(imagePath)) {
    console.error('Image not found: ' + imagePath);
    process.exit(1);
  }
  const imageBuffer = fs.readFileSync(imagePath);

  console.log('Xeon face-pipeline benchmark');
  console.log('='.repeat(70));
  console.log('CPU cores detected: ' + os.cpus().length + ' (' + (os.cpus()[0] || {}).model + ')');
  console.log('Worker pool size (os.cpus().length - 1): ' + faceRecognitionWorkerPool.POOL_SIZE);
  console.log('Concurrency: ' + args.concurrency);
  console.log('Warmup: ' + args.warmup + 's, Measurement window: ' + args.duration + 's');
  console.log('Image: ' + imagePath + ' (' + imageBuffer.length + ' bytes)');
  console.log('='.repeat(70));

  console.log('Spinning up worker pool...');
  console.log('(onnxruntime may print a burst of yellow "graph optimization" warnings here -');
  console.log(' one-time model-loading noise per worker, confirmed harmless, never during the');
  console.log(' actual measurement window below - safe to scroll past.)');
  await faceRecognitionWorkerPool.init();
  console.log('Pool ready (' + faceRecognitionWorkerPool.POOL_SIZE + ' workers).');

  // ---- Warmup (discarded) - also fails fast if the image has no
  // detectable face, instead of only showing up as a wall of errors in
  // the real measurement window. ----
  console.log('');
  console.log('Warming up (' + args.warmup + 's, discarded)...');
  let warmupFaceSeen = false;
  let warmupErrors = 0;
  await runWindow({
    imageBuffer,
    concurrency: Math.min(args.concurrency, faceRecognitionWorkerPool.POOL_SIZE * 2),
    durationMs: args.warmup * 1000,
    recordResult: (r) => { if (r.ok && r.facesDetected > 0) warmupFaceSeen = true; if (!r.ok) warmupErrors++; }
  });
  if (!warmupFaceSeen) {
    console.error('');
    console.error('No face was detected in the supplied image during warmup (' + warmupErrors + ' error(s) seen).');
    console.error('This benchmark needs an image where YuNet can actually find a face -');
    console.error('try a clearer, front-facing, well-lit photo.');
    process.exit(1);
  }
  console.log('Warmup OK - face detected, pipeline exercising the real embed step.');

  // ---- Real measurement window ----
  console.log('');
  console.log('Running measurement window (' + args.duration + 's at concurrency ' + args.concurrency + ')...');
  const latencies = [];
  const errors = {};
  let okCount = 0, errCount = 0;
  const sampler = startResourceSampler(1000);
  const windowStart = Date.now();
  await runWindow({
    imageBuffer,
    concurrency: args.concurrency,
    durationMs: args.duration * 1000,
    recordResult: (r) => {
      if (r.ok) { okCount++; latencies.push(r.ms); }
      else { errCount++; errors[r.error] = (errors[r.error] || 0) + 1; }
    }
  });
  const wallMs = Date.now() - windowStart;
  clearInterval(sampler.handle);

  latencies.sort((a, b) => a - b);
  const total = okCount + errCount;
  const cores = sampler.samples.map((s) => s.equivalentCores);
  const rss = sampler.samples.map((s) => s.rssMb);
  const avgCores = cores.length ? cores.reduce((a, b) => a + b, 0) / cores.length : 0;
  const peakCores = cores.length ? Math.max(...cores) : 0;
  const avgRss = rss.length ? rss.reduce((a, b) => a + b, 0) / rss.length : 0;
  const peakRss = rss.length ? Math.max(...rss) : 0;

  console.log('');
  console.log('='.repeat(70));
  console.log('RESULTS');
  console.log('='.repeat(70));
  console.log('Total jobs: ' + total + ' (' + okCount + ' ok, ' + errCount + ' error)');
  console.log('Throughput: ' + (total / (wallMs / 1000)).toFixed(1) + ' jobs/sec');
  console.log('Latency  p50=' + fmtMs(percentile(latencies, 50)) + '  p90=' + fmtMs(percentile(latencies, 90)) +
    '  p99=' + fmtMs(percentile(latencies, 99)) + '  max=' + fmtMs(latencies.length ? latencies[latencies.length - 1] : null));
  console.log('CPU (equivalent whole cores busy): avg=' + avgCores.toFixed(2) + '  peak=' + peakCores.toFixed(2) +
    '  (of ' + os.cpus().length + ' cores on this machine)');
  console.log('RSS memory: avg=' + avgRss.toFixed(0) + 'MB  peak=' + peakRss.toFixed(0) + 'MB');
  if (errCount) {
    console.log('');
    console.log('Errors seen:');
    Object.entries(errors).forEach(([msg, count]) => console.log('  ' + count + 'x: ' + msg));
  }
  console.log('');
  console.log('Sizing guidance (directional, not a guarantee): allocate at least');
  console.log('ceil(peak equivalent cores) = ' + Math.ceil(peakCores) + ' CPU core(s), and at least');
  console.log('peak RSS x ~1.3 safety margin = ' + Math.ceil(peakRss * 1.3) + 'MB RAM, for this pipeline ALONE at');
  console.log(args.concurrency + ' concurrent punches - this does not include the rest of the app\'s own');
  console.log('baseline CPU/RAM (Express, Redis/KV I/O, other features), which should be added on top.');
  console.log('='.repeat(70));

  process.exit(0);
}

main().catch((err) => { console.error('BENCHMARK CRASHED', err); process.exit(1); });
