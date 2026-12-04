// Attendance & Payroll (WI) - Phase 3: a small, self-contained signed-
// cookie helper for AttendX's own employee session (ap_emp_session).
// Deliberately a FRESH, independent copy of hrAuth.js's own small HMAC
// cookie technique (same proven shape: base64url payload + hex HMAC
// signature, timing-safe compare) rather than importing/exporting from
// hrAuth.js - that file is existing WI code the user asked not to touch
// without an explicit ask-first, and this needs no behavior from it
// beyond the technique itself, which this file reproduces independently.
const crypto = require('crypto');

function hmac(secret, data) {
  return crypto.createHmac('sha256', secret).update(data).digest();
}
function timingSafeEqualStr(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}
function base64url(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function sign(secret, payloadB64) {
  return hmac(secret, payloadB64).toString('hex');
}
function signedCookieValue(secret, payloadObj) {
  const payloadB64 = base64url(Buffer.from(JSON.stringify(payloadObj)));
  return payloadB64 + '.' + sign(secret, payloadB64);
}
function readSignedCookie(secret, raw) {
  if (!raw) return null;
  const dot = raw.lastIndexOf('.');
  if (dot === -1) return null;
  const payloadB64 = raw.slice(0, dot);
  const signature = raw.slice(dot + 1);
  if (!timingSafeEqualStr(signature, sign(secret, payloadB64))) return null;
  try {
    const json = Buffer.from(payloadB64.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    return JSON.parse(json);
  } catch { return null; }
}
function parseCookies(req) {
  const header = req.headers.cookie;
  const out = {};
  if (!header) return out;
  header.split(';').forEach((pair) => {
    const idx = pair.indexOf('=');
    if (idx === -1) return;
    const key = pair.slice(0, idx).trim();
    const value = pair.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(value);
  });
  return out;
}
function isHttpsRequest(req) {
  return Boolean(req && (req.secure || String((req.get && req.get('x-forwarded-proto')) || '').toLowerCase() === 'https'));
}
function setCookie(req, res, name, value, maxAgeMs) {
  const parts = [name + '=' + encodeURIComponent(value), 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=' + Math.round(maxAgeMs / 1000)];
  if (isHttpsRequest(req)) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}
function clearCookie(req, res, name) {
  const parts = [name + '=', 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (isHttpsRequest(req)) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

module.exports = { signedCookieValue, readSignedCookie, parseCookies, setCookie, clearCookie };
