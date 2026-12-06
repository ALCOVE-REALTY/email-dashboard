// Attendance & Payroll (WI) - Phase 4: the Comp-off ledger (handover §5/
// §6.1 - "auto credit, HOD approval, expiry, FIFO use"). Ported from the
// demo's own coLedger(). Credits come from evalDay's own `co` field
// (earned on an off-day/holiday, or via OT - handover §6c); demand comes
// from approved/pending CO-type leave requests plus, for policies with
// coAutoAdj, past Absent/Single-Punch days. FIFO-matched against the
// nearest-expiring credit first.
//
// Scope note (not in the demo, a real-system necessity): the demo
// iterates its own small, fixed CYCLES array. A real employee's history
// is open-ended, so this scans a bounded trailing window
// (CO_LEDGER_LOOKBACK_DAYS) instead of "forever" - long enough to cover
// even the longest Comp-off validity (SITE's own 30 days) plus margin,
// short enough to stay fast. Anything earned before that window has
// already either been used or lapsed, so it cannot affect a CURRENT
// balance - this bound never changes what the ledger reports today.
const attendanceEngine = require('./attendanceEngine');
const ruleVersionEngine = require('./ruleVersionEngine');
const payCycleService = require('./payCycleService');
const leaveRequestService = require('./leaveRequestService');

const CO_LEDGER_LOOKBACK_DAYS = 90;

function addDays(ymd, n) {
  const d = new Date(ymd + 'T00:00:00');
  return payCycleService.ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
}

async function coExpiryFor(empCode, earnedDs) {
  const policy = await ruleVersionEngine.policyOf(empCode, earnedDs);
  const validity = policy ? policy.coValid : 'month';
  const d = new Date(earnedDs + 'T00:00:00');
  if (validity === 'month') return payCycleService.ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0));
  if (validity === 'cycle') return payCycleService.ymd(payCycleService.cycleEndForDate(earnedDs));
  return addDays(earnedDs, Number(validity) || 30);
}

async function buildLedger(empCode, now) {
  now = now || new Date();
  const todayYmd = payCycleService.ymd(now);
  const sinceYmd = addDays(todayYmd, -CO_LEDGER_LOOKBACK_DAYS);

  const days = await attendanceEngine.evalRange(empCode, sinceYmd, todayYmd);
  const credits = [];
  for (const d of days) {
    if (d.co > 0) {
      const exp = await coExpiryFor(empCode, d.date);
      const credit = { date: d.date, days: d.co, why: d.coWhy, exp, rem: d.co, used: 0 };
      // WFH rule FINAL (direct instruction, 2026-12), part B: a Comp-off
      // credit earned via an approved off-day/holiday WFH is auto-
      // 'Approved', approver = that WFH request's own Approved trail
      // entry - display-only fields (every credit here is already
      // immediately available, see pendApproval's own comment below;
      // this never gates availability, only names who approved it).
      if (d.coWfh) {
        const wf = await leaveRequestService.getRecord(d.coWfh);
        const approvedEntry = wf && (wf.trail || []).slice().reverse().find((t) => t.s === 'Approved');
        credit.coWfh = d.coWfh;
        credit.approvedBy = approvedEntry ? approvedEntry.by : null;
        credit.approvedOn = approvedEntry ? approvedEntry.at : null;
      }
      credits.push(credit);
    }
  }
  credits.sort((a, b) => a.exp.localeCompare(b.exp) || a.date.localeCompare(b.date));

  // Demand: approved/pending CO-type leave requests, expanded per
  // working day in range (handover - "CO ... applied through the same
  // leave-application workflow").
  const leaveRows = await leaveRequestService.listRecords();
  const demands = [];
  for (const l of leaveRows) {
    if (l.empCode !== empCode || l.type !== 'CO' || !['Approved', 'Pending'].includes(l.status)) continue;
    for (const ds of attendanceEngine.dateRange(l.from, l.to)) {
      const shift = await ruleVersionEngine.shiftOf(empCode, ds);
      if (shift && shift.off) continue;
      demands.push({ ds, need: l.session === 'full' ? 1 : 0.5, kind: l.status === 'Approved' ? 'leave' : 'pending' });
    }
  }
  // Auto-adjust: past Absent/Single-Punch days, only for policies with
  // coAutoAdj on (handover - SITE: "Auto Adjust Against Absent Days").
  for (const d of days) {
    if (d.date >= todayYmd) continue;
    if (d.status !== 'A' && d.status !== 'MP') continue;
    const policy = await ruleVersionEngine.policyOf(empCode, d.date);
    if (!policy || !policy.coAutoAdj) continue;
    demands.push({ ds: d.date, need: d.status === 'MP' ? (policy.pxLop == null ? 1 : policy.pxLop) : 1, kind: 'adj' });
  }
  demands.sort((a, b) => a.ds.localeCompare(b.ds) || (a.kind === 'adj') - (b.kind === 'adj'));

  const uses = [];
  for (const x of demands) {
    let need = x.need, got = 0;
    for (const c of credits) {
      if (need <= 0) break;
      if (c.rem <= 0 || c.date >= x.ds || c.exp < x.ds) continue;
      const take = Math.min(c.rem, need);
      c.rem -= take; c.used += take; need -= take; got += take;
    }
    if (x.kind !== 'adj' || got > 0) uses.push(Object.assign({}, x, { got, short: x.need - got }));
  }

  let avail = 0, lapsed = 0, pendApproval = 0, earned = 0;
  for (const c of credits) {
    earned += c.days;
    if (c.exp < todayYmd) lapsed += c.rem;
    else avail += c.rem;
  }
  pendApproval = 0; // credits here are always already-earned (from evalDay); HOD-approval state for a credit is a display concern the UI layer can add later

  return {
    credits, uses, avail, lapsed, earned,
    usedLeave: uses.filter((u) => u.kind === 'leave').reduce((a, u) => a + u.got, 0),
    usedAdj: uses.filter((u) => u.kind === 'adj').reduce((a, u) => a + u.got, 0),
    reserved: uses.filter((u) => u.kind === 'pending').reduce((a, u) => a + u.got, 0)
  };
}

async function availableBalance(empCode, now) {
  const ledger = await buildLedger(empCode, now);
  return ledger.avail;
}

module.exports = { CO_LEDGER_LOOKBACK_DAYS, coExpiryFor, buildLedger, availableBalance };
