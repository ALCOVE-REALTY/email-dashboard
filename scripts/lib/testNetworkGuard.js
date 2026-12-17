// Outbound-network guard for test child processes (2026-12-18, direct
// instruction, after the followUpExample check's live-Google-fetch bug:
// a suite that's supposed to be fully deterministic/offline can silently
// depend on another suite's cache being warm, only failing loudly the
// day that cache happens to be cold). Loaded via `--require` (NODE_OPTIONS)
// into every run-pre-push-checks.js child, BEFORE any check-*.js or app
// module has a chance to resolve a real hostname.
//
// Default-deny: ONLY loopback (127.0.0.1 / localhost / ::1 - the local
// fake Upstash HTTP server every check-*.js already uses) is allowed.
// An extra host can be allowed via NETWORK_GUARD_ALLOWED_HOSTS (comma-
// separated) - meant for a real-SQL runner's own test_ap_ suites to
// allowlist just their configured AP_SQL_HOST, never for use inside the
// ordinary gate (run-pre-push-checks.js never sets this var).
//
// Intercepts dns.lookup/dns.promises.lookup - the one place virtually
// every outbound connection (http, https, the built-in fetch/undici, the
// mysql2 driver) resolves a HOSTNAME before connecting, regardless of
// which higher-level library made the call. A direct net.Socket.prototype.
// connect patch was tried first and proved unreliable - Node's own
// Happy-Eyeballs/dual-stack connection racing (on by default since
// Node 18) calls it through internal paths that don't reliably surface a
// synchronous throw back to the caller. DNS interception has none of
// that: it's a single, stable, well-documented async callback API every
// path funnels through. A LITERAL (already-numeric) IP skips DNS
// entirely in Node's net module, so that's checked separately too.
'use strict';

const dns = require('dns');
const net = require('net');

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '0.0.0.0', '[::1]']);
const EXTRA = String(process.env.NETWORK_GUARD_ALLOWED_HOSTS || '')
  .split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);
const ALLOWED = new Set([...LOOPBACK, ...EXTRA]);

function isAllowedHost(host) {
  return ALLOWED.has(String(host || '').toLowerCase());
}
function blockedError(host) {
  const err = new Error('test tried live network call to ' + host);
  err.code = 'ENOTFOUND';
  return err;
}

// ---- dns.lookup / dns.promises.lookup ----
const originalLookup = dns.lookup;
dns.lookup = function guardedLookup(hostname, options, callback) {
  const cb = typeof options === 'function' ? options : callback;
  if (!isAllowedHost(hostname)) { cb(blockedError(hostname)); return; }
  return originalLookup.apply(dns, arguments);
};
const originalPromisesLookup = dns.promises.lookup;
dns.promises.lookup = function guardedPromisesLookup(hostname, options) {
  if (!isAllowedHost(hostname)) return Promise.reject(blockedError(hostname));
  return originalPromisesLookup.apply(dns.promises, arguments);
};

// ---- a literal (already-numeric) IP skips DNS entirely in net.Socket.connect ----
function hostFromConnectArgs(args) {
  const first = args[0];
  if (typeof first === 'string') return null; // IPC path / Windows named pipe - no network host
  if (first && typeof first === 'object') {
    const h = first.host != null ? first.host : first.hostname;
    return h != null ? h : null;
  }
  if (typeof first === 'number') return typeof args[1] === 'string' ? args[1] : null;
  return null;
}
const IPV4_LITERAL = /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;
const originalConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function guardedConnect(...args) {
  const host = hostFromConnectArgs(args);
  if (host !== null && (IPV4_LITERAL.test(String(host)) || net.isIP(String(host))) && !isAllowedHost(host)) {
    throw blockedError(host);
  }
  return originalConnect.apply(this, args);
};
