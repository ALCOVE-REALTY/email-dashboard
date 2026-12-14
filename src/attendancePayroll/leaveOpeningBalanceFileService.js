// Attendance & Payroll (WI) - Leave opening balance Excel import (go-live
// checklist item 5 / ROADMAP.md B9, direct instruction: "columns emp code,
// PL, SL, CL ityadi"). The real ledger only ever credits PL/ML/BL
// (leaveService.js's own LEDGER_TYPES - CO is engine-only, WFH is
// request-based, neither goes through a manual ledger at all) - SL/CL
// don't exist anywhere in this app's real leave-type catalog, so the
// instruction's "PL, SL, CL ityadi" is read as the general shape of the
// ask (a small set of per-employee leave-day columns), not literal column
// codes; the real importable columns are PL/ML/BL.
//
// Uses exceljs - already a dependency of this app (src/reportExport.js,
// src/tableExcelReport.js, src/attendancePayroll/salaryFileService.js),
// no new package added, no license/cost check needed (MIT, confirmed via
// node_modules/exceljs/package.json).
//
// Same parsing convention as salaryFileService.js: columns matched by
// POSITION (not header text), so re-saving the template in Excel never
// breaks it; a fully-blank row is skipped.
const ExcelJS = require('exceljs');
const employeeService = require('../employeeService');

const EXPECTED_HEADERS = ['Employee Code', 'Employee Name', 'PL', 'ML', 'BL'];

async function loadWorkbookFromBuffer(buffer, originalFileName) {
  const wb = new ExcelJS.Workbook();
  const isCsv = /\.csv$/i.test(originalFileName || '');
  if (isCsv) {
    const { Readable } = require('stream');
    await wb.csv.read(Readable.from(buffer));
  } else {
    await wb.xlsx.load(buffer);
  }
  return wb;
}

function cellText(cell) {
  if (!cell || cell.value == null) return '';
  const v = cell.value;
  if (typeof v === 'object' && v.text != null) return String(v.text).trim();
  return String(v).trim();
}

// Parses the first worksheet into plain rows. PL/ML/BL are left as raw
// text ('' when the cell is blank, meaning "don't touch this type for
// this employee") - leaveOpeningBalanceService.validateOpeningBalanceRow
// does the actual number parsing/validation, same split of
// responsibility as salaryFileService.parseUploadedFile +
// salaryService.validateRow.
async function parseUploadedFile(buffer, originalFileName) {
  const wb = await loadWorkbookFromBuffer(buffer, originalFileName);
  const sheet = wb.worksheets[0];
  if (!sheet) return [];
  const rows = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return; // header
    const empCode = cellText(row.getCell(1));
    const employeeName = cellText(row.getCell(2));
    const pl = cellText(row.getCell(3));
    const ml = cellText(row.getCell(4));
    const bl = cellText(row.getCell(5));
    if (!empCode && !employeeName && !pl && !ml && !bl) return; // fully blank row
    rows.push({ empCode, employeeName, pl, ml, bl });
  });
  return rows;
}

// The pre-filled "Download template" - every active employee's code +
// name already filled in, PL/ML/BL left BLANK (not their current balance,
// which for a brand-new ledger is 0 for everyone anyway) - same "leave it
// blank for HR to fill in the real number" convention
// salaryFileService.buildTemplateWorkbookBuffer uses for gross.
async function buildTemplateWorkbookBuffer() {
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const active = (employees || []).filter((e) => String(e.status || '').toUpperCase() === 'ACTIVE');
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('Leave Opening Balance');
  const headerRow = sheet.addRow(EXPECTED_HEADERS);
  headerRow.font = { bold: true };
  active.forEach((e) => { sheet.addRow([e.employeeId, e.name, '', '', '']); });
  sheet.columns.forEach((col) => { col.width = 22; });
  return wb.xlsx.writeBuffer();
}

module.exports = { EXPECTED_HEADERS, parseUploadedFile, buildTemplateWorkbookBuffer };
