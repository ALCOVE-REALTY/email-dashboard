// Attendance & Payroll (WI) - model-file integrity check (2026-12, direct
// instruction). A committed ONNX model is part of this repo, but nothing
// stops a later deploy from shipping a tampered/corrupted/wrong-version file
// under the same name - verified once per process, before the model is ever
// loaded, against a committed SHA256SUMS file (see models/MODELS.md). A
// mismatch is never silently ignored: the caller gets a clear error and the
// feature that needed the model is disabled, not run against an unverified
// file.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Parses the plain `sha256sum`-style format this repo's SHA256SUMS files use:
// one "<hex>  <filename>" pair per line (two spaces, matching `sha256sum`'s
// own output - `sha256sum -c` also accepts this file directly if ever needed
// by hand).
function parseSumsFile(sumsPath) {
  const text = fs.readFileSync(sumsPath, 'utf8');
  const map = {};
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const match = trimmed.match(/^([0-9a-fA-F]{64})\s+\*?(.+)$/);
    if (!match) continue;
    map[match[2].trim()] = match[1].toLowerCase();
  }
  return map;
}

function sha256File(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

// dir: absolute path to a model directory containing its own SHA256SUMS file.
// Throws a clear, specific error (never a silent pass) the first time any
// listed file is missing or doesn't match - callers (faceRecognitionService,
// antiSpoofService) call this once before first model load and let the
// feature fail closed if it throws.
function verifyModelDir(dir) {
  const sumsPath = path.join(dir, 'SHA256SUMS');
  const expected = parseSumsFile(sumsPath);
  const names = Object.keys(expected);
  if (!names.length) throw new Error(`No checksums found in ${sumsPath}`);
  for (const name of names) {
    const filePath = path.join(dir, name);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Model integrity check failed: ${filePath} is missing (expected sha256 ${expected[name]}).`);
    }
    const actual = sha256File(filePath);
    if (actual !== expected[name]) {
      throw new Error(`Model integrity check failed: ${filePath} does not match its committed SHA256SUMS (expected ${expected[name]}, got ${actual}). Face punch is disabled until this is resolved.`);
    }
  }
  return true;
}

module.exports = { verifyModelDir, parseSumsFile, sha256File };
