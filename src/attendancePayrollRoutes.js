// Attendance & Payroll (WI) - Phase 1: router hook + section-access gate.
// Mounted at /api/attendance/* in server.js, behind hrAuth.requireHrAuth
// (same as /api/workforce) - every route here additionally requires an
// active Attendance & Payroll section-access grant (or the fixed owner
// identity), so a logged-in HR user with no grant gets a 403 on
// everything under this prefix, exactly like an unauthenticated request
// gets a 401 one level up. No existing route, menu item, or store is
// touched by this file.
//
// The gate is resolved INLINE at the top of every handler (gateOrReject
// below), not as router-level/per-route middleware - same convention
// workforceRoutes.js's own owner-gated routes already use (an inline
// memoryService.isOwner(req.hrUser.email) check, e.g. the Holidays
// routes) - so every route stays a single, directly-testable function,
// the same callRoute(router, method, path) harness every other check-*.js
// suite in this repo already uses (it grabs only a route's OWN final
// handler, never a separate middleware chain in front of it).
const express = require('express');
const router = express.Router();
const sectionAccessService = require('./attendancePayroll/sectionAccessService');

// Resolves the caller's access; on no access, writes the 403 itself and
// returns null (the caller returns immediately). On access, returns the
// resolved {permission, active, isOwner, readOnly, allowedViews} object.
async function gateOrReject(req, res) {
  let access;
  try {
    access = await sectionAccessService.resolveAccess(req.hrUser && req.hrUser.email);
  } catch (err) {
    access = { permission: null, active: false, isOwner: false, readOnly: false, allowedViews: [] };
  }
  if (!access.active) { res.status(403).json({ error: 'No access to Attendance & Payroll' }); return null; }
  return access;
}

router.get('/my-access', async (req, res) => {
  const access = await gateOrReject(req, res);
  if (!access) return;
  res.json({ ok: true, permission: access.permission, isOwner: access.isOwner, readOnly: access.readOnly, allowedViews: access.allowedViews });
});

router.get('/section-access', async (req, res) => {
  const access = await gateOrReject(req, res);
  if (!access) return;
  if (!access.isOwner) return res.status(403).json({ error: 'Owner only' });
  const records = await sectionAccessService.listAccessRecords();
  res.json({ ok: true, items: records.sort((a, b) => (a.email || '').localeCompare(b.email || '')) });
});

router.post('/section-access', async (req, res) => {
  const access = await gateOrReject(req, res);
  if (!access) return;
  if (!access.isOwner) return res.status(403).json({ error: 'Owner only' });
  const { email, name, permission, active } = req.body || {};
  const result = await sectionAccessService.upsertAccess({ email, name, permission, active, by: req.hrUser.email });
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

router.delete('/section-access/:email', async (req, res) => {
  const access = await gateOrReject(req, res);
  if (!access) return;
  if (!access.isOwner) return res.status(403).json({ error: 'Owner only' });
  const result = await sectionAccessService.deleteAccess(req.params.email, req.hrUser.email);
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

module.exports = router;
