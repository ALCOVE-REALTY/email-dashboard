// Attendance & Payroll (WI) - shared AES-256-GCM helper for every
// encrypted-at-rest value in this feature (face templates, salary).
// Extracted from faceTemplateService.js's own original inline
// implementation (Phase 2, this same branch) so Phase 6's salary data
// reuses the identical, already-reviewed technique instead of a second
// copy - each caller passes its OWN env var name, so a face-template key
// compromise and a salary key compromise are still independent secrets.
const crypto = require('crypto');

function requireKey(envVarName) {
  const key = process.env[envVarName];
  if (!key) throw new Error(envVarName + ' is not configured');
  // A 32-byte hex string (64 chars) is used directly (AES-256); any other
  // string is hashed down to exactly 32 bytes, so a human-chosen
  // passphrase in .env still works, never a silent wrong-length crash.
  if (/^[0-9a-f]{64}$/i.test(key)) return Buffer.from(key, 'hex');
  return crypto.createHash('sha256').update(key).digest();
}

function encryptJson(envVarName, value) {
  const key = requireKey(envVarName);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(value), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return iv.toString('base64') + '.' + authTag.toString('base64') + '.' + encrypted.toString('base64');
}

function decryptJson(envVarName, payload) {
  const key = requireKey(envVarName);
  const [ivB64, tagB64, dataB64] = String(payload || '').split('.');
  if (!ivB64 || !tagB64 || !dataB64) throw new Error('Malformed encrypted payload');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]);
  return JSON.parse(decrypted.toString('utf8'));
}

module.exports = { encryptJson, decryptJson };
