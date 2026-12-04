// Attendance & Payroll (WI) - Phase 5: Audit Trail (handover §4 hub
// tile). Every Attendance & Payroll write already logs through the
// existing shared settingsAuditLog (one capped list per group, e.g.
// 'attendance-payroll-departments', 'attendance-payroll-shift-rules') -
// this just aggregates every group whose name starts with
// 'attendance-payroll-' into one combined, newest-first feed, tagging
// each entry with which group it came from. No new store, no
// duplicated writes.
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');

const GROUP_PREFIX = 'attendance-payroll-';
const PER_GROUP_LIMIT = 200;

async function listCombinedAudit({ group, limit } = {}) {
  const allGroups = await settingsAuditLog.listSettingsAuditGroups();
  const apGroups = allGroups.filter((g) => g.startsWith(GROUP_PREFIX) && (!group || g === group));
  const perGroupLists = await Promise.all(apGroups.map(async (g) => {
    const entries = await settingsAuditLog.listSettingsAudit(g, PER_GROUP_LIMIT);
    return entries.map((e) => Object.assign({}, e, { group: g }));
  }));
  const merged = [].concat(...perGroupLists).sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  return limit ? merged.slice(0, limit) : merged;
}

async function listGroups() {
  const allGroups = await settingsAuditLog.listSettingsAuditGroups();
  return allGroups.filter((g) => g.startsWith(GROUP_PREFIX)).sort();
}

module.exports = { GROUP_PREFIX, listCombinedAudit, listGroups };
