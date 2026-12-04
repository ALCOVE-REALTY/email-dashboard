// Attendance & Payroll (WI) - pay cycle math (handover §6c/§6b/§7). Every
// cycle runs 25th (previous month) -> 24th (this month), computed fresh
// from a real Date every call - NEVER a hard-coded cycle date anywhere in
// this file, per the handover's own explicit rule ("Pay cycles are
// generated automatically - never hard-code cycle dates"). Shared by
// every Attendance & Payroll feature that needs "which cycle is this
// date in" / "has this cycle already closed" (Holidays §6b, Shift Rules
// §6c, Leave §7/§8).

function cycleStartForDate(d) {
  const date = typeof d === 'string' ? new Date(d + 'T00:00:00') : new Date(d);
  const day = date.getDate();
  const year = date.getFullYear();
  const month = date.getMonth();
  return day >= 25 ? new Date(year, month, 25) : new Date(year, month - 1, 25);
}

function cycleEndForDate(d) {
  const start = cycleStartForDate(d);
  // The 24th of the month AFTER the cycle's own start month.
  return new Date(start.getFullYear(), start.getMonth() + 1, 24);
}

function endOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999);
}

// True once the cycle that DATE falls in has closed (its own 24th,
// 23:59:59, has passed relative to `now`) - a closed cycle's figures
// never change again (handover §6c/§6b/§9 acceptance checklist).
function isDateInClosedCycle(dateStr, now) {
  now = now || new Date();
  return now.getTime() > endOfDay(cycleEndForDate(dateStr)).getTime();
}

function ymd(date) {
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
}

// "This pay cycle" / "next pay cycle" effective-from options (handover
// §6c) - computed from `now` (real server time, defaults to new Date()),
// never a stored/hard-coded value.
function currentCycleStartYmd(now) {
  return ymd(cycleStartForDate(now || new Date()));
}
function nextCycleStartYmd(now) {
  const end = cycleEndForDate(now || new Date());
  const next = new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1);
  return ymd(next);
}

module.exports = {
  cycleStartForDate, cycleEndForDate, isDateInClosedCycle,
  currentCycleStartYmd, nextCycleStartYmd, ymd
};
