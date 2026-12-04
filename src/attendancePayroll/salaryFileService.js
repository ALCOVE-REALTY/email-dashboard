// Attendance & Payroll (WI) - Phase 6: Salary Master bulk upload file
// handling (.xlsx/.xls/.csv parsing + the pre-filled download template),
// using exceljs - already a dependency of this app (src/reportExport.js,
// src/tableExcelReport.js), no new package added.
const ExcelJS = require('exceljs');
const employeeService = require('../employeeService');
const payCycleService = require('./payCycleService');

const EXPECTED_HEADERS = ['Employee Code', 'Employee Name', 'Gross Salary (Monthly)', 'Effective From'];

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

// Parses the first worksheet into plain rows, skipping the header row
// and any fully-blank row. Columns matched by POSITION (same order as
// the downloaded template), not by header text, so re-saving the
// template in Excel (which can reformat header cells) never breaks it.
async function parseUploadedFile(buffer, originalFileName) {
  const wb = await loadWorkbookFromBuffer(buffer, originalFileName);
  const sheet = wb.worksheets[0];
  if (!sheet) return [];
  const rows = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return; // header
    const empCode = cellText(row.getCell(1));
    const employeeName = cellText(row.getCell(2));
    const gross = cellText(row.getCell(3));
    const effectiveFrom = cellText(row.getCell(4));
    if (!empCode && !employeeName && !gross && !effectiveFrom) return; // fully blank row
    rows.push({ empCode, employeeName, gross, effectiveFrom });
  });
  return rows;
}

function cellText(cell) {
  if (!cell || cell.value == null) return '';
  const v = cell.value;
  if (v instanceof Date) return payCycleService.ymd(v);
  if (typeof v === 'object' && v.text != null) return String(v.text).trim();
  return String(v).trim();
}

// The pre-filled "Download template" - every active employee's code +
// name already filled in, gross left blank, Effective From defaulted to
// the current pay cycle (HR can change individual rows to the next
// cycle instead).
async function buildTemplateWorkbookBuffer() {
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const active = (employees || []).filter((e) => String(e.status || '').toUpperCase() === 'ACTIVE');
  const currentCycle = payCycleService.currentCycleStartYmd();
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('Salary Master');
  const headerRow = sheet.addRow(EXPECTED_HEADERS);
  headerRow.font = { bold: true };
  active.forEach((e) => { sheet.addRow([e.employeeId, e.name, '', currentCycle]); });
  sheet.columns.forEach((col) => { col.width = 26; });
  return wb.xlsx.writeBuffer();
}

module.exports = { EXPECTED_HEADERS, parseUploadedFile, buildTemplateWorkbookBuffer };
