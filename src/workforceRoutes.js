const express = require('express');
const crypto = require('crypto');
const employeeService = require('./employeeService');
const analytics = require('./workforceAnalytics');
const movementTracker = require('./movementTracker');
const { buildIncrementLetterPdf, buildPromotionIncrementLetterPdf, buildConfirmationLetterPdf } = require('./letterPdf');
const insuranceService = require('./insuranceService');
const gmailService = require('./gmailService');
const { buildTablePdfBuffer } = require('./pdfReport');
const { buildTableExcelBuffer } = require('./tableExcelReport');
const orgChartServerPdf = require('./orgChartServerPdf');
const { buildReportPdf, buildReportExcel, buildReportWord } = require('./reportExport');
const aiAssistant = require('./aiAssistant/provider');
const aiRateLimiter = require('./aiAssistant/rateLimiter');
const toolCallLog = require('./aiAssistant/toolCallLog');
const chatHistoryService = require('./chatHistoryService');
const whatsappAssistant = require('./aiAssistant/whatsappAssistant');
const hrReportService = require('./aiAssistant/hrReportService');
const whatsappPollScheduler = require('./whatsappPollScheduler');
const attendanceRequestService = require('./aiAssistant/attendanceRequestService');
const memoryService = require('./aiAssistant/memoryService');
const documentRequests = require('./aiAssistant/documentRequests');
const reminderService = require('./aiAssistant/reminderService');
const automationService = require('./aiAssistant/automationService');
const workflowService = require('./aiAssistant/workflowService');
const aiUsageLog = require('./aiAssistant/aiUsageLog');
const systemHealthMonitor = require('./aiAssistant/systemHealthMonitor');
const companyDetailsService = require('./aiAssistant/companyDetailsService');
const storeHealthDiag = require('./aiAssistant/storeHealthDiag');
const fullStoreBackupService = require('./aiAssistant/fullStoreBackupService');
const apPilotSqlBackupService = require('./attendancePayroll/apPilotSqlBackupService');
const whatsappDocTestJob = require('./aiAssistant/whatsappDocTestJob');
const settingsHealthCheck = require('./aiAssistant/settingsHealthCheck');
const settingsHistoryService = require('./aiAssistant/settingsHistoryService');
const letterSettingsService = require('./aiAssistant/letterSettingsService');
const driveTemplatesService = require('./aiAssistant/driveTemplatesService');
const driveTemplateFieldsService = require('./aiAssistant/driveTemplateFieldsService');
const driveTemplateGenerationService = require('./aiAssistant/driveTemplateGenerationService');
const sheetsAuth = require('./sheetsAuth');
const hrAccountCommands = require('./hrAccountCommands');
const hrAuthAlerts = require('./hrAuthAlerts');
const fileStorage = require('./fileStorage');
// New WhatsApp gateway (2026-11, direct instruction, Commit 5) - this
// route's own `whatsapp` var is used only for a single send
// (sendWhatsAppMessage, line ~1970), so its require target moves to the
// facade outright; old gateway behavior is unchanged.
const whatsapp = require('./whatsappGatewayFacade');
const redisHealth = require('./redisHealth');
const togetherWeCanService = require('./aiAssistant/togetherWeCanService');
const holidaysService = require('./aiAssistant/holidaysService');
const dataAccessService = require('./aiAssistant/dataAccessService');

const router = express.Router();

function configErrorMessage(missing) {
  return 'Missing configuration: ' + missing.join(', ') + '.';
}

function wantsForceRefresh(req) {
  return req.query.refresh === '1' || req.query.refresh === 'true';
}

// formatCollar/filterEmployees now live in employeeService.js (shared with
// the HR Assistant's list_employees/group_employees tools, which filter
// identically to this route).
const { formatCollar } = employeeService;

// Exact server-side copy of the on-screen "Export PDF" report's own sort/
// grouping (public/workforce.js: DESIGNATION_RANK_TIERS/designationRank/
// COLLAR_RANK/collarRank/formatAgeYearsMonths), used by the Doer Management
// "Send Mail" PDF attachment below to match that report's design exactly -
// deliberately a separate copy from workforceAnalytics.js's own
// ORG_DESIGNATION_TIERS, which uses different rank numbers for the org
// chart's own (different) card ordering.
const EMPLOYEE_REPORT_DESIGNATION_TIERS = [
  { rank: 10, test: /\b(DIRECTOR|CHAIRMAN|COMPANY SECRETARY|MANAGING DIRECTOR)\b/ },
  { rank: 20, test: /\bVICE PRESIDENT\b/ },
  { rank: 30, test: /\b(GENERAL MANAGER|\bGM\b|PLANT MANAGER|FINANCE CONTROLLER)\b/ },
  { rank: 40, test: /\bDGM\b/ },
  { rank: 50, test: /\bAGM\b/ },
  { rank: 60, test: /\b(SR\.?|SENIOR)\s*MANAGER\b/ },
  { rank: 80, test: /\bDEPUTY MANAGER\b/ },
  { rank: 90, test: /\b(ASSISTANT MANAGER|ASST\.?\s*MAN[AG]ER)\b/ },
  { rank: 70, test: /\bMANAGER\b/ },
  { rank: 100, test: /\b(SR\.?|SENIOR)\s*ENGINEER\b/ },
  { rank: 100, test: /\b(SR\.?|SENIOR)\s*EXECUTIVE\b/ },
  { rank: 130, test: /\bJR\.?\s*EXECUTIVE\b|\bJUNIOR EXECUTIVE\b/ },
  { rank: 120, test: /\bENGINEER\b/ },
  { rank: 120, test: /\bEXECUTIVE\b/ },
  { rank: 130, test: /\bDTE\b/ },
  { rank: 135, test: /\b(SR\.?|SENIOR)\s*(DATA ENTRY OPERATOR|DEO)\b/ },
  { rank: 140, test: /\b(DATA ENTRY OPERATOR|DEO)\b/ },
  { rank: 150, test: /\b(SR\.?|SENIOR)\s*(SUPERVISOR|FOREMAN)\b/ },
  { rank: 160, test: /\b(SUPERVISOR|FOREMAN)\b/ },
  { rank: 180, test: /\b(SR\.?|SENIOR)\b/ },
  { rank: 210, test: /\b(ASST\.?|ASSISTANT)\b/ },
  { rank: 215, test: /\bOPERATOR\b/ },
  { rank: 220, test: /\b(HELPER|LABOUR|LABOURER|SWEEPER|HOUSE\s*KEEP|HOUSE STAFF|OFFICE BOY|COOK|STEWARD|GARDENER|SECURITY GUARD|CARE\s*TAKER|PANDIT|DOG TRAINER)\b/ }
];
const EMPLOYEE_REPORT_DESIGNATION_DEFAULT_RANK = 200;

function employeeReportDesignationRank(designation) {
  const upper = String(designation || '').toUpperCase();
  const tier = EMPLOYEE_REPORT_DESIGNATION_TIERS.find((t) => t.test.test(upper));
  return tier ? tier.rank : EMPLOYEE_REPORT_DESIGNATION_DEFAULT_RANK;
}

const EMPLOYEE_REPORT_COLLAR_RANK = { White: 0, Blue: 1, 'Group-D': 2 };
function employeeReportCollarRank(collar) {
  return collar in EMPLOYEE_REPORT_COLLAR_RANK ? EMPLOYEE_REPORT_COLLAR_RANK[collar] : 99;
}

function formatAgeYearsMonths(dob) {
  if (!dob) return '—';
  const now = new Date();
  let years = now.getUTCFullYear() - dob.getUTCFullYear();
  let months = now.getUTCMonth() - dob.getUTCMonth();
  if (now.getUTCDate() < dob.getUTCDate()) months--;
  if (months < 0) { years--; months += 12; }
  return years + 'Y ' + months + 'M';
}

router.use((req, res, next) => {
  const status = employeeService.getConfigStatus();
  if (!status.ok) {
    return res.status(500).json({ error: configErrorMessage(status.missing) });
  }
  next();
});

router.get('/status', async (req, res) => {
  try {
    const { employees, fetchedAt } = await employeeService.getEmployeeData({
      forceRefresh: wantsForceRefresh(req)
    });
    res.json({
      ok: true,
      totalRecords: employees.length,
      lastFetched: new Date(fetchedAt).toISOString(),
      cacheTtlSeconds: employeeService.CACHE_TTL_MS / 1000
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/overview', async (req, res) => {
  try {
    const { employees } = await employeeService.getEmployeeData({
      forceRefresh: wantsForceRefresh(req)
    });
    const now = new Date();
    const currentYear = now.getUTCFullYear();
    const currentMonth = now.getUTCMonth();

    const total = employees.length;
    const active = employees.filter((e) => e.status === 'ACTIVE').length;
    const noticePeriod = employees.filter((e) => e.status === 'NOTICE PERIOD').length;
    const inactive = employees.filter((e) => e.status === 'INACTIVE').length;
    const probation = employees.filter((e) => e.employmentType.toLowerCase() === 'probation').length;
    const confirmed = employees.filter((e) => e.employmentType.toLowerCase() === 'confirmed').length;
    const activeProbation = employees.filter((e) => e.status === 'ACTIVE' && e.employmentType.toLowerCase() === 'probation').length;
    const activeConfirmed = employees.filter((e) => e.status === 'ACTIVE' && e.employmentType.toLowerCase() === 'confirmed').length;
    const joinedThisMonth = employees.filter(
      (e) => e.doj && e.doj.getUTCFullYear() === currentYear && e.doj.getUTCMonth() === currentMonth
    ).length;

    res.json({
      total,
      active,
      noticePeriod,
      inactive,
      probation,
      confirmed,
      activeProbation,
      activeConfirmed,
      joinedThisMonth
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/filters', async (req, res) => {
  try {
    const { employees, departmentNames, locationNames, reportingManagerNames } = await employeeService.getEmployeeData();
    const collars = Array.from(new Set(employees.map((e) => formatCollar(e.groupD)).filter(Boolean)));
    res.json({
      departments: Array.from(departmentNames.values()).sort((a, b) => a.localeCompare(b)),
      locations: Array.from(locationNames.values()).sort((a, b) => a.localeCompare(b)),
      reportingManagers: Array.from(reportingManagerNames.values()).sort((a, b) => a.localeCompare(b)),
      collars: collars.sort((a, b) => a.localeCompare(b))
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Company Name dropdown on Generate Letter's forms - the MASTER tab's own
// company list (column Q), not Employee_Master's per-employee Company
// column, since the user wants the sheet's maintained master list here.
router.get('/companies', async (req, res) => {
  try {
    const companies = await employeeService.getCompanyList();
    res.json({ companies });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/employees', async (req, res) => {
  try {
    const { employees, departmentNames, locationNames, reportingManagerNames } = await employeeService.getEmployeeData({
      forceRefresh: wantsForceRefresh(req)
    });
    const filtered = employeeService.filterEmployees(employees, req.query);
    const items = filtered.map((e) => ({
      employeeId: e.employeeId,
      name: e.name,
      department: departmentNames.get(e.departmentKey) || e.department,
      designation: e.designation,
      groupD: formatCollar(e.groupD),
      gender: e.gender,
      location: locationNames.get(e.locationKey) || e.location,
      reportingDoer: e.reportingDoer,
      reportingManager: reportingManagerNames.get(e.reportingManagerKey) || e.reportingManager,
      doj: e.doj ? e.doj.toISOString() : null,
      tenure: e.tenure,
      totalExperience: e.totalExperience,
      dob: e.dob ? e.dob.toISOString() : null,
      uan: e.uan,
      esiNumber: e.esiNumber,
      email: e.email,
      emailPersonal: e.emailPersonal,
      aadhar: e.aadhar,
      pan: e.pan,
      contactNumber: e.contactNumber,
      permanentAddress: e.permanentAddress,
      presentAddress: e.presentAddress,
      employmentType: e.employmentType,
      status: e.status
    }));
    res.json({
      total: filtered.length,
      truncated: false,
      items
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// A real PDF file for the Employee Data list's own Share button (e.g. the
// Dashboard's "Department Wise Headcount" -> clicking a department ->
// Employee Data). Only the 'default' on-screen report (public/workforce.js,
// directoryReportVariant) is mirrored here - the Age Distribution/Birthday/
// Workforce Movement variants swap columns or sort order and stay print-
// only for now, so their Share button is hidden client-side. Same filters
// as /employees (matchesFilters), same Collar/Department/designation-rank
// sort and subtitle text as exportEmployeesPdf's own default branch, built
// server-side instead of from window.print()'s HTML so it can exist as a
// real file to share.
router.get('/employees/pdf', async (req, res) => {
  try {
    const { employees, departmentNames } = await employeeService.getEmployeeData({
      forceRefresh: wantsForceRefresh(req)
    });
    const filtered = employeeService.filterEmployees(employees, req.query);

    const sorted = filtered.slice().sort((a, b) => {
      const collarA = employeeReportCollarRank(formatCollar(a.groupD));
      const collarB = employeeReportCollarRank(formatCollar(b.groupD));
      if (collarA !== collarB) return collarA - collarB;
      const deptA = departmentNames.get(a.departmentKey) || a.department || '';
      const deptB = departmentNames.get(b.departmentKey) || b.department || '';
      const deptDiff = deptA.localeCompare(deptB);
      if (deptDiff !== 0) return deptDiff;
      const rankDiff = employeeReportDesignationRank(a.designation) - employeeReportDesignationRank(b.designation);
      if (rankDiff !== 0) return rankDiff;
      const desigDiff = (a.designation || '').localeCompare(b.designation || '');
      if (desigDiff !== 0) return desigDiff;
      return (a.name || '').localeCompare(b.name || '');
    });

    const rows = [];
    let lastCollarHeading = null;
    sorted.forEach((e) => {
      const collarHeading = formatCollar(e.groupD) || 'Unspecified Collar';
      if (collarHeading !== lastCollarHeading) {
        rows.push({ section: collarHeading });
        lastCollarHeading = collarHeading;
      }
      rows.push([
        e.employeeId,
        e.name,
        e.designation || '—',
        departmentNames.get(e.departmentKey) || e.department || '—',
        formatCollar(e.groupD) || '—',
        formatAgeYearsMonths(e.dob),
        e.gender || '—',
        e.location || '—',
        e.doj ? e.doj.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'
      ]);
    });

    // Same filterParts idea as exportEmployeesPdf's own subtitle (public/
    // workforce.js) - status/department/HOD/employmentType/location, only
    // the ones actually present in this request's filters.
    const filterParts = [];
    if (req.query.status) filterParts.push(String(req.query.status).toUpperCase() === 'ACTIVE' ? 'Active' : String(req.query.status).toUpperCase());
    if (req.query.department) {
      filterParts.push(String(req.query.department));
      const managerCounts = {};
      sorted.forEach((e) => {
        if (e.reportingManager) managerCounts[e.reportingManager] = (managerCounts[e.reportingManager] || 0) + 1;
      });
      let hodName = null;
      let hodCount = 0;
      Object.entries(managerCounts).forEach(([name, count]) => {
        if (count > hodCount) { hodName = name; hodCount = count; }
      });
      if (hodName) filterParts.push('HOD: ' + hodName);
    }
    if (req.query.employmentType) filterParts.push(String(req.query.employmentType));
    if (req.query.location) filterParts.push(String(req.query.location));

    const now = new Date();
    const pdfBuffer = await buildTablePdfBuffer({
      title: 'Employee Data Report',
      subtitle:
        (filterParts.length ? filterParts.join(' · ') + ' · ' : '') +
        sorted.length + ' employee' + (sorted.length === 1 ? '' : 's') + ' · Generated ' +
        now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
      columns: ['Employee Code', 'Name', 'Designation', 'Department', 'Collar', 'Age', 'Gender', 'Location', 'DOJ'],
      rows,
      // Matches exportEmployeesPdf ("Export PDF"), which prints portrait.
      landscape: false
    });

    // Trailing dot(s) stripped after the whitespace swap - many department
    // names end in "DEPT." (MEP DEPT., FACADE DEPT., ...), which otherwise
    // lands right before the appended ".pdf" as a double dot. Matches the
    // client's own filename slug (public/workforce.js, shareEmployeesPdf).
    const slug = (s) => String(s).replace(/\s+/g, '_').replace(/\.+$/, '');
    const filenameParts = ['Employee_Data'];
    if (req.query.department) filenameParts.push(slug(req.query.department));
    if (req.query.location) filenameParts.push(slug(req.query.location));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="' + filenameParts.join('_') + '.pdf"');
    res.send(pdfBuffer);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/breakdowns', async (req, res) => {
  try {
    const { employees, departmentNames, locationNames, doerNames } = await employeeService.getEmployeeData();
    const statusFilter = req.query.status
      ? (e) => e.status === String(req.query.status).toUpperCase()
      : null;
    res.json({
      departments: analytics.departmentBreakdown(employees, departmentNames, statusFilter),
      locations: analytics.locationBreakdown(employees, locationNames, statusFilter),
      doers: analytics.doerBreakdown(employees, doerNames, statusFilter)
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// A real PDF file for the Department Wise Headcount "View all" page's own
// Share button - that page has never had a print-based Export PDF of its
// own, so this is a fresh report rather than mirroring an existing
// window.print() flow, through the same pdfReport.js builder as the other
// Share buttons. Percentage is share of ACTIVE headcount overall (not the
// sum of department counts specifically), matching how the on-screen bars'
// own percentages are computed (see barListItem's shareTotal param).
router.get('/department-breakdown/pdf', async (req, res) => {
  try {
    const { employees, departmentNames } = await employeeService.getEmployeeData();
    const isActive = (e) => e.status === 'ACTIVE';
    const rows = analytics.departmentBreakdown(employees, departmentNames, isActive);
    const totalActive = employees.filter(isActive).length;

    const pdfBuffer = await buildTablePdfBuffer({
      title: 'Department Wise Headcount Report',
      subtitle: 'Active Employees · Generated ' + new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
      columns: ['Departments', 'Count', 'Percentage'],
      rows: rows.length
        ? [
            ...rows.map((r) => [r.name, r.count, (Math.round((r.count / totalActive) * 1000) / 10) + '%']),
            { bold: true, cells: ['Total', totalActive, '100%'] }
          ]
        : [['No department data', '', '']],
      landscape: false
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="Department_Headcount.pdf"');
    res.send(pdfBuffer);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/org-chart', async (req, res) => {
  try {
    if (!req.query.department) {
      return res.status(400).json({ error: 'department is required' });
    }
    const { employees, departmentNames } = await employeeService.getEmployeeData({
      forceRefresh: wantsForceRefresh(req)
    });
    const targetKey = employeeService.normalizeKey(req.query.department);
    // Optional: narrow the chart to one specific HOD's own tagged staff,
    // for departments with more than one real HOD (see buildOrgChart's own
    // hodOptions) - omitted or not one of that department's actual HODs,
    // falls back to the default whole-department view.
    const hodKey = req.query.hod ? employeeService.normalizeKey(req.query.hod) : null;
    res.json(analytics.buildOrgChart(employees, departmentNames, targetKey, hodKey));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PDF-only, deeper hierarchy (Managing Director -> Director(s) ->
// HOD(s) -> designation cards) for departments that actually have more
// than one Director/HOD - see buildOrgChartPdfTree. The on-screen view
// keeps using plain /org-chart above, unaffected.
router.get('/org-chart-pdf', async (req, res) => {
  try {
    if (!req.query.department) {
      return res.status(400).json({ error: 'department is required' });
    }
    const { employees, departmentNames } = await employeeService.getEmployeeData({
      forceRefresh: wantsForceRefresh(req)
    });
    const targetKey = employeeService.normalizeKey(req.query.department);
    res.json(analytics.buildOrgChartPdfTree(employees, departmentNames, targetKey));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUBLIC_BASE_URL (this project's stable production domain) is the source
// of truth, same reasoning as interviewPanelRoutes.js's own baseUrl() -
// deliberately not VERCEL_URL, which is only that one deployment's own
// throwaway hostname. Falls back to the request's own host for local dev.
function baseUrl(req) {
  if (process.env.PUBLIC_BASE_URL) return process.env.PUBLIC_BASE_URL.replace(/\/$/, '');
  // Behind the platform the app lives under a prefix; keep it in absolute links.
  return req.protocol + '://' + req.get('host') + require('./basePath').basePathFor(req);
}

// Server-side export: our OWN headless browser drives the exact same
// export flow a real click already runs (see orgChartServerPdf.js),
// instead of relying on the requesting device's own print pipeline - the
// mobile-vs-desktop inconsistency this replaces was never in the chart's
// own geometry, it was Chromium's or Safari's own print-to-PDF step,
// which was never something the app could control from the client side.
// requireHrAuth (mounted on this whole router) already guarantees
// req.hrUser here - no separate auth check needed.
router.get('/org-chart-pdf-server', async (req, res) => {
  try {
    if (!req.query.department) {
      return res.status(400).json({ error: 'department is required' });
    }
    const pdfBytes = await orgChartServerPdf.generateOrgChartPdfBuffer({
      email: req.hrUser.email,
      department: req.query.department,
      baseUrl: baseUrl(req)
    });
    // page.pdf() returns a Uint8Array, not a true Node Buffer -
    // res.send() only recognizes Buffer.isBuffer() for raw binary output,
    // otherwise it silently JSON-serializes the byte array instead of
    // sending real PDF bytes.
    res.set('Content-Type', 'application/pdf');
    res.set('Content-Disposition', 'attachment; filename="' + encodeURIComponent(req.query.department) + '-Org-Chart.pdf"');
    res.send(Buffer.from(pdfBytes));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Doer Management's "Send Mail" button - emails that Reporting DOER's own
// active team list as a PDF to their EA, using the same PDF-attachment
// pattern as the Mediclaim Exits/Additions "Send Mail" buttons
// (src/insuranceRoutes.js). Recipients come from the same "Mediclaim
// Addition & Deletion Automation" spreadsheet's "Mail Id" tab, but a
// separate per-doer block of columns (F/G) from the flat insurance
// recipients (A/B) - see insuranceService.getAllDoerMailRecipients.
// Live default To/Cc for the doer/send-mail compose popup below to
// pre-fill (public/workforce.js's openMailCompose) - same lookup the send
// route itself falls back to when no override is given.
// Task 4 (2026-10-29) - "Send Mail" popup: attachment format + a one-off
// subject/body edit. DOJ/DOB here are already real Date objects from
// employeeService (never sheet free-text), so "dates as dates" applies in
// full for this section's Excel attachment.
function doerMailSubject(reportingDoer) { return 'Updated Doer List – ' + reportingDoer; }
function doerMailText(reportingDoer) {
  return 'Hi,\n\n' + 'Please find the attached Doer list currently working under ' + reportingDoer + ', shared for your reference and records.';
}
router.get('/doer/mail-defaults', async (req, res) => {
  try {
    const reportingDoer = String(req.query.reportingDoer || '').trim();
    if (!reportingDoer) {
      return res.status(400).json({ error: 'reportingDoer is required' });
    }
    const recipientsMap = await insuranceService.getAllDoerMailRecipients();
    const recipients = recipientsMap.get(reportingDoer.toLowerCase());
    if (!recipients || !recipients.to) {
      return res.status(400).json({ error: 'No mail recipients configured for "' + reportingDoer + '" in the Mail Id sheet.' });
    }
    res.json(Object.assign({}, recipients, { subject: doerMailSubject(reportingDoer), text: doerMailText(reportingDoer), hasAttachment: true, defaultFormat: 'pdf' }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/doer/send-mail', async (req, res) => {
  try {
    const reportingDoer = String((req.body && req.body.reportingDoer) || '').trim();
    if (!reportingDoer) {
      return res.status(400).json({ error: 'reportingDoer is required' });
    }
    // The Send Mail compose popup always sends whatever's currently in its
    // To/Cc fields (defaulted from, but editable past, the Mail Id sheet) -
    // only falls back to looking those up itself when called without an
    // override, e.g. a future direct API caller.
    const overrideTo = req.body && typeof req.body.to === 'string' ? req.body.to.trim() : '';
    const format = req.body && req.body.format === 'excel' ? 'excel' : 'pdf';
    const subjectOverride = req.body && typeof req.body.subject === 'string' ? req.body.subject.trim() : '';
    const textOverride = req.body && typeof req.body.text === 'string' ? req.body.text.trim() : '';

    const { employees, departmentNames } = await employeeService.getEmployeeData({ forceRefresh: true });

    const doerKey = employeeService.normalizeKey(reportingDoer);
    const teamEmployees = employees.filter((e) => e.status === 'ACTIVE' && e.reportingDoerKey === doerKey);
    if (!teamEmployees.length) {
      return res.status(400).json({ error: 'No active employees found for Reporting DOER "' + reportingDoer + '".' });
    }

    let recipients;
    if (overrideTo) {
      recipients = { to: overrideTo, cc: req.body && typeof req.body.cc === 'string' ? req.body.cc.trim() : '' };
    } else {
      const recipientsMap = await insuranceService.getAllDoerMailRecipients();
      recipients = recipientsMap.get(reportingDoer.toLowerCase());
      if (!recipients || !recipients.to) {
        return res.status(400).json({ error: 'No mail recipients configured for "' + reportingDoer + '" in the Mail Id sheet.' });
      }
    }

    // Same sort as the on-screen "Export PDF" report: Collar, then
    // Department, then designation seniority tier, then Designation text,
    // then Name - see EMPLOYEE_REPORT_DESIGNATION_TIERS/collarRank above.
    const sorted = teamEmployees.slice().sort((a, b) => {
      const collarA = employeeReportCollarRank(formatCollar(a.groupD));
      const collarB = employeeReportCollarRank(formatCollar(b.groupD));
      if (collarA !== collarB) return collarA - collarB;
      const deptA = departmentNames.get(a.departmentKey) || a.department || '';
      const deptB = departmentNames.get(b.departmentKey) || b.department || '';
      const deptDiff = deptA.localeCompare(deptB);
      if (deptDiff !== 0) return deptDiff;
      const rankDiff = employeeReportDesignationRank(a.designation) - employeeReportDesignationRank(b.designation);
      if (rankDiff !== 0) return rankDiff;
      const desigDiff = (a.designation || '').localeCompare(b.designation || '');
      if (desigDiff !== 0) return desigDiff;
      return (a.name || '').localeCompare(b.name || '');
    });

    // Same shape as the on-screen report: a full-width Collar heading bar
    // (print-section-row) each time the collar changes, exactly like
    // exportEmployeesPdf's own lastGroupHeading tracking.
    const now = new Date();
    const columns = ['Employee Code', 'Name', 'Designation', 'Department', 'Collar', 'Age', 'Gender', 'Location', 'DOJ'];
    const rows = [];
    // Excel-only sibling of `rows` above - identical data/order, but DOJ
    // is a real Date object (Task 4: "dates as dates") instead of the
    // PDF's pre-formatted display string; every other column is already
    // plain text either way.
    const excelRows = [];
    let lastCollarHeading = null;
    sorted.forEach((e) => {
      const collarHeading = formatCollar(e.groupD) || 'Unspecified Collar';
      if (collarHeading !== lastCollarHeading) {
        rows.push({ section: collarHeading });
        excelRows.push({ section: collarHeading });
        lastCollarHeading = collarHeading;
      }
      const commonCells = [
        e.employeeId,
        e.name,
        e.designation || '—',
        departmentNames.get(e.departmentKey) || e.department || '—',
        formatCollar(e.groupD) || '—',
        formatAgeYearsMonths(e.dob),
        e.gender || '—',
        e.location || '—'
      ];
      rows.push(commonCells.concat([e.doj ? e.doj.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—']));
      excelRows.push(commonCells.concat([e.doj instanceof Date ? e.doj : '—']));
    });

    const subtitle = 'Reporting DOER: ' + reportingDoer + ' · ' +
      sorted.length + ' employee' + (sorted.length === 1 ? '' : 's') + ' · Generated ' +
      now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    const attachmentBuffer = format === 'excel'
      ? await buildTableExcelBuffer({ title: 'Employee Data Report', subtitle, columns, rows: excelRows })
      // exportEmployeesPdf ("Export PDF") prints portrait - only the
      // separate Pending Confirmations report forces landscape.
      : await buildTablePdfBuffer({ title: 'Employee Data Report', subtitle, columns, rows, landscape: false });

    await gmailService.sendMailWithAttachment({
      to: recipients.to,
      cc: recipients.cc,
      subject: subjectOverride || doerMailSubject(reportingDoer),
      text: textOverride || doerMailText(reportingDoer),
      attachment: {
        filename: 'Doer_List_' + reportingDoer.replace(/\s+/g, '_') + '_' + now.toISOString().slice(0, 10) + (format === 'excel' ? '.xlsx' : '.pdf'),
        content: attachmentBuffer,
        contentType: format === 'excel' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/pdf'
      }
    });

    res.json({ ok: true, sentTo: recipients.to, cc: recipients.cc, employeeCount: sorted.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Task 4 (2026-10-29): default subject/body text, factored out so both the
// mail-defaults GET (for the compose popup's pre-fill/reset and its
// subject/body edit sheet) and the send-mail POST (its no-override
// fallback) share one source of truth. The month name is only known once
// the month's own birthday list is computed, so it's a parameter here
// rather than a zero-arg constant like doerMailSubject/doerMailText.
function birthdayMailSubject(monthName) { return monthName + ' Birthday Greeting Cards – Design Request'; }
function birthdayMailText() {
  return 'Hi,\n\n' +
    'Please find the list of the below employees having birthdays this month & kindly design individual birthday greeting cards, so we can share these in the group on their respective dates.';
}

// Live default To/Cc for the birthdays/send-mail compose popup below to
// pre-fill (public/workforce.js's openMailCompose).
router.get('/birthdays/mail-defaults', async (req, res) => {
  try {
    const recipients = await insuranceService.getBirthdayMailRecipients();
    if (!recipients || !recipients.to) {
      return res.status(400).json({ error: 'No mail recipients configured for the Birthday List in the Mail Id sheet.' });
    }
    const monthName = new Date().toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
    res.json(Object.assign({}, recipients, { subject: birthdayMailSubject(monthName), text: birthdayMailText(), hasAttachment: true, defaultFormat: 'pdf' }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// All Insights' Birthday point "Send Mail" button - emails this month's
// birthday list to the Graphics team as the same PDF Export PDF produces
// for that point (Employee Code, Name, Designation, Department, Collar,
// Location, Date - see exportEmployeesPdf's isBirthdayReport branch,
// public/workforce.js). No body needed beyond an optional To/Cc override -
// the send always means "this month", matching the insight's own scope,
// same as pendingConfirmationsThisMonth needing no input either.
router.post('/birthdays/send-mail', async (req, res) => {
  try {
    const overrideTo = req.body && typeof req.body.to === 'string' ? req.body.to.trim() : '';
    const format = req.body && req.body.format === 'excel' ? 'excel' : 'pdf';
    const subjectOverride = req.body && typeof req.body.subject === 'string' ? req.body.subject.trim() : '';
    const textOverride = req.body && typeof req.body.text === 'string' ? req.body.text.trim() : '';

    const { employees, departmentNames } = await employeeService.getEmployeeData({ forceRefresh: true });

    const now = new Date();
    const sorted = employeeService.getBirthdayEmployees(employees, now);
    if (!sorted.length) {
      return res.status(400).json({ error: 'No employees have a birthday this month.' });
    }

    let recipients;
    if (overrideTo) {
      recipients = { to: overrideTo, cc: req.body && typeof req.body.cc === 'string' ? req.body.cc.trim() : '' };
    } else {
      recipients = await insuranceService.getBirthdayMailRecipients();
      if (!recipients || !recipients.to) {
        return res.status(400).json({ error: 'No mail recipients configured for the Birthday List in the Mail Id sheet.' });
      }
    }

    // Filter/sort/row-shaping (NOTICE PERIOD counts, INACTIVE doesn't; day
    // of the month then name A-Z) now lives once in employeeService, shared
    // with the HR Assistant's birthday card/PDF so neither can drift from
    // the other - see employeeService.getBirthdayEmployees/birthdayRowFor.
    const rows = sorted.map((e) => employeeService.birthdayRowFor(e, departmentNames, now));
    // Excel-only sibling of `rows` - identical data/order, but the Date
    // column is a real Date object for this year's birthday (same "this
    // year" projection birthdayRowFor's own formatDobCurrentYear does)
    // instead of the PDF's pre-formatted display string. e.dob is already
    // a real Date from employeeService (never sheet free-text), so "dates
    // as dates" applies in full here, same as the Doer route's DOJ.
    const excelRows = sorted.map((e) => {
      const cells = employeeService.birthdayRowFor(e, departmentNames, now);
      const dobThisYear = e.dob instanceof Date ? new Date(Date.UTC(now.getUTCFullYear(), e.dob.getUTCMonth(), e.dob.getUTCDate())) : '—';
      return cells.slice(0, -1).concat([dobThisYear]);
    });
    const monthName = now.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });

    const attachmentBuffer = format === 'excel'
      ? await buildTableExcelBuffer({
        title: 'Birthday List',
        subtitle: employeeService.birthdaySubtitle(sorted.length, now),
        columns: employeeService.BIRTHDAY_REPORT_COLUMNS,
        rows: excelRows
      })
      : await buildTablePdfBuffer({
        title: 'Birthday List',
        subtitle: employeeService.birthdaySubtitle(sorted.length, now),
        columns: employeeService.BIRTHDAY_REPORT_COLUMNS,
        rows,
        landscape: false
      });

    await gmailService.sendMailWithAttachment({
      to: recipients.to,
      cc: recipients.cc,
      subject: subjectOverride || birthdayMailSubject(monthName),
      text: textOverride || birthdayMailText(),
      attachment: {
        filename: 'Birthday_List_' + monthName + '_' + now.getUTCFullYear() + (format === 'excel' ? '.xlsx' : '.pdf'),
        content: attachmentBuffer,
        contentType: format === 'excel' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/pdf'
      }
    });

    res.json({ ok: true, sentTo: recipients.to, cc: recipients.cc, employeeCount: sorted.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Autocomplete source for every Send Mail compose popup's To/Cc fields
// (public/workforce.js's getMailDirectory) - every active employee with an
// email on file, plus every address already configured across the Mail Id
// sheet's own blocks (Doer, Birthday), deduped by email. Addresses with no
// employee behind them (design@, hr@, manager.hr@...) just use the address
// itself as the display name, same as an unnamed contact in Gmail.
router.get('/mail-directory', async (req, res) => {
  try {
    const [{ employees }, doerRecipients, birthdayRecipients] = await Promise.all([
      employeeService.getEmployeeData(),
      insuranceService.getAllDoerMailRecipients(),
      insuranceService.getBirthdayMailRecipients()
    ]);

    const seen = new Map();
    employees.forEach((e) => {
      if (e.status === 'INACTIVE' || !e.email) return;
      const key = e.email.trim().toLowerCase();
      if (!seen.has(key)) seen.set(key, { name: e.name || e.email, email: e.email.trim() });
    });
    function addAddresses(recipients) {
      if (!recipients) return;
      [recipients.to, recipients.cc].forEach((field) => {
        (field || '').split(',').map((s) => s.trim()).filter(Boolean).forEach((email) => {
          const key = email.toLowerCase();
          if (!seen.has(key)) seen.set(key, { name: email, email });
        });
      });
    }
    doerRecipients.forEach((recipients) => addAddresses(recipients));
    addAddresses(birthdayRecipients);

    const directory = Array.from(seen.values()).sort((a, b) => a.name.localeCompare(b.name));
    res.json({ directory });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/joining-trend', async (req, res) => {
  try {
    const { employees } = await employeeService.getEmployeeData();
    const months = Math.min(36, Math.max(1, Number(req.query.months) || 12));
    res.json({ buckets: analytics.joiningTrend(employees, months) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/insights', async (req, res) => {
  try {
    const { employees, departmentNames, locationNames, doerNames } = await employeeService.getEmployeeData();
    res.json({ insights: analytics.buildInsights(employees, departmentNames, locationNames, doerNames) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Powers the Pending Confirmations report (Dashboard -> Probation ->
// "Pending Confirmations") - the whole current month's confirmation-due
// list (1st to last day), regardless of whether an employee's Employment
// Type has already been updated to Confirmed by the time this is generated
// later in the month.
router.get('/pending-confirmations', async (req, res) => {
  try {
    const { employees, departmentNames, locationNames, reportingManagerNames } = await employeeService.getEmployeeData();
    const matches = analytics.pendingConfirmationsThisMonth(employees).map((e) => ({
      employeeId: e.employeeId,
      name: e.name,
      department: departmentNames.get(e.departmentKey) || e.department,
      designation: e.designation,
      location: locationNames.get(e.locationKey) || e.location,
      doj: e.doj ? e.doj.toISOString() : null,
      confirmationDate: e.doj ? analytics.probationCompletionDate(e.doj).toISOString() : null,
      reportingDoer: e.reportingDoer,
      reportingManager: reportingManagerNames.get(e.reportingManagerKey) || e.reportingManager
    }));
    res.json({ total: matches.length, items: matches });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// A real PDF file for the Probation stat block's Share button (on the
// Dashboard's own "Employment Type" panel) - the on-screen "Pending
// Confirmations" button itself is a plain window.print() with no file to
// hand to navigator.share. Same title/columns/rows/landscape layout as that
// on-screen report (renderPendingConfirmationsReport in workforce.js),
// through the same pdfReport.js builder the Mediclaim/Upcoming Joinings
// PDFs already use. Signature column is left blank, same as on screen -
// meant for a pen signature on the printed page, not a real value.
router.get('/pending-confirmations/pdf', async (req, res) => {
  try {
    const { employees, departmentNames, locationNames, reportingManagerNames } = await employeeService.getEmployeeData();
    const items = analytics.pendingConfirmationsThisMonth(employees).map((e) => ({
      employeeId: e.employeeId,
      name: e.name,
      designation: e.designation,
      department: departmentNames.get(e.departmentKey) || e.department,
      location: locationNames.get(e.locationKey) || e.location,
      confirmationDate: e.doj ? analytics.probationCompletionDate(e.doj) : null,
      reportingManager: reportingManagerNames.get(e.reportingManagerKey) || e.reportingManager
    })).sort((a, b) => {
      const dateDiff = new Date(a.confirmationDate) - new Date(b.confirmationDate);
      if (dateDiff !== 0) return dateDiff;
      return (a.name || '').localeCompare(b.name || '');
    });

    const monthLabel = new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
    const pdfBuffer = await buildTablePdfBuffer({
      title: 'Pending Confirmations Report',
      subtitle: monthLabel + ' · ' + items.length + ' employee' + (items.length === 1 ? '' : 's') + ' · Generated ' +
        new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
      columns: ['Employee Code', 'Name', 'Designation', 'Department', 'Location', 'Confirmation Date', 'HOD Name', 'Signature'],
      rows: items.length
        ? items.map((it) => [
            it.employeeId,
            it.name,
            it.designation || '—',
            it.department || '—',
            it.location || '—',
            it.confirmationDate ? new Date(it.confirmationDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—',
            it.reportingManager || '—',
            ''
          ])
        : [['No confirmations due this month', '', '', '', '', '', '', '']],
      landscape: true
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="Pending_Confirmations.pdf"');
    res.send(pdfBuffer);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/tenure', async (req, res) => {
  try {
    const { employees } = await employeeService.getEmployeeData();
    res.json(analytics.tenureAnalytics(employees));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/age', async (req, res) => {
  try {
    const { employees } = await employeeService.getEmployeeData();
    res.json(analytics.ageAnalytics(employees));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/gender', async (req, res) => {
  try {
    const { employees } = await employeeService.getEmployeeData();
    res.json(analytics.genderAnalytics(employees));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/collar', async (req, res) => {
  try {
    const { employees } = await employeeService.getEmployeeData();
    res.json(analytics.collarAnalytics(employees));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Task 15 (2026-11) - Company Distribution (Demographics), same shape/
// route convention as Category (collar) Distribution just above.
router.get('/company', async (req, res) => {
  try {
    const { employees, companyNames } = await employeeService.getEmployeeData();
    res.json(analytics.companyAnalytics(employees, companyNames));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Shared by the Tenure/Age Distribution/Gender Distribution/Doer Management
// Share buttons below - all four are the same shape (a label, an employee
// count, a % of total) with a bold Total row, just different data sources
// and column-1 labels (set per-route via each call's own `columns` array).
function distributionPdfRows(buckets, total) {
  return buckets.length
    ? [
        ...buckets.map((b) => [b.label, b.count, (Math.round((b.count / (total || 1)) * 1000) / 10) + '%']),
        { bold: true, cells: ['Total', total, '100%'] }
      ]
    : [['No data', '', '']];
}

// Real PDF files for Tenure/Age/Gender's own Share buttons - none of these
// three pages has ever had a print-based Export PDF of its own, so each is
// a fresh report (same shape as Department Wise Headcount's), through the
// same pdfReport.js builder as the other Share buttons.
router.get('/tenure/pdf', async (req, res) => {
  try {
    const { employees } = await employeeService.getEmployeeData();
    const data = analytics.tenureAnalytics(employees);
    const pdfBuffer = await buildTablePdfBuffer({
      title: 'Tenure Report',
      subtitle: 'Active Employees · Generated ' + new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
      columns: ['Tenure Range', 'Employees', '% of Total'],
      rows: distributionPdfRows(data.buckets, data.eligibleCount),
      landscape: false
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="Tenure_Report.pdf"');
    res.send(pdfBuffer);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/age/pdf', async (req, res) => {
  try {
    const { employees } = await employeeService.getEmployeeData();
    const data = analytics.ageAnalytics(employees);
    const pdfBuffer = await buildTablePdfBuffer({
      title: 'Age Distribution Report',
      subtitle: 'Active Employees · Generated ' + new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
      columns: ['Age Range', 'Employees', '% of Total'],
      rows: distributionPdfRows(data.buckets, data.eligibleCount),
      landscape: false
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="Age_Distribution.pdf"');
    res.send(pdfBuffer);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/gender/pdf', async (req, res) => {
  try {
    const { employees } = await employeeService.getEmployeeData();
    const data = analytics.genderAnalytics(employees);
    const pdfBuffer = await buildTablePdfBuffer({
      title: 'Gender Distribution Report',
      subtitle: 'Active Employees · Generated ' + new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
      columns: ['Gender', 'Employees', '% of Total'],
      rows: distributionPdfRows(data.buckets, data.eligibleCount),
      landscape: false
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="Gender_Distribution.pdf"');
    res.send(pdfBuffer);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/collar/pdf', async (req, res) => {
  try {
    const { employees } = await employeeService.getEmployeeData();
    const data = analytics.collarAnalytics(employees);
    const pdfBuffer = await buildTablePdfBuffer({
      title: 'Category Distribution Report',
      subtitle: 'Active Employees · Generated ' + new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
      columns: ['Category', 'Employees', '% of Total'],
      rows: distributionPdfRows(data.buckets, data.eligibleCount),
      landscape: false
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="Category_Distribution.pdf"');
    res.send(pdfBuffer);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/company/pdf', async (req, res) => {
  try {
    const { employees, companyNames } = await employeeService.getEmployeeData();
    const data = analytics.companyAnalytics(employees, companyNames);
    const pdfBuffer = await buildTablePdfBuffer({
      title: 'Company Distribution Report',
      subtitle: 'Active Employees · Generated ' + new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
      columns: ['Company', 'Employees', '% of Total'],
      rows: distributionPdfRows(data.buckets, data.eligibleCount),
      landscape: false
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="Company_Distribution.pdf"');
    res.send(pdfBuffer);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Same fixed DOER_DISPLAY_ORDER sort as the on-screen list (see
// public/workforce.js's own copy of this list) - kept in sync by hand since
// this is the only other place that needs the exact same display order.
const DOER_DISPLAY_ORDER = [
  'amar nath shroff', 'ajay kumar shroff', 'archana shroff', 'yashaswi shroff',
  'saurabh baid', 'aakriti shroff', 'r & d', 'association', 'common'
];
router.get('/doer-breakdown/pdf', async (req, res) => {
  try {
    const { employees, doerNames } = await employeeService.getEmployeeData();
    const rows = analytics.doerBreakdown(employees, doerNames, (e) => e.status === 'ACTIVE').slice().sort((a, b) => {
      const ai = DOER_DISPLAY_ORDER.indexOf(a.name.toLowerCase().trim());
      const bi = DOER_DISPLAY_ORDER.indexOf(b.name.toLowerCase().trim());
      if (ai === -1 && bi === -1) return b.count - a.count;
      if (ai === -1) return 1;
      if (bi === -1) return -1;
      return ai - bi;
    });
    const total = rows.reduce((sum, r) => sum + r.count, 0);

    const pdfBuffer = await buildTablePdfBuffer({
      title: 'Reporting DOER Wise Headcount Report',
      subtitle: 'Active · ' + rows.length + ' DOER' + (rows.length === 1 ? '' : 's') + ' · Generated ' + new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
      columns: ['Reporting Doer', 'Employees', '% of Total'],
      rows: distributionPdfRows(rows.map((r) => ({ label: r.name, count: r.count })), total),
      landscape: false
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="Doer_Headcount.pdf"');
    res.send(pdfBuffer);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// All four Employee Movements KPI counts in one response - what
// renderMovementBreakdown's own prefetch calls instead of hitting all four
// individual routes below concurrently. On Vercel, four near-simultaneous
// requests can each land on a different cold serverless instance - none of
// which share movementTracker's in-memory caches (or its ensureTabsOnce
// tab-existence cache) - so a burst like that pays the full cold-start
// Sheets API cost (including ensureTabs' own 3 round-trips per field) up
// to four times over instead of once, which is what made the KPI cards sit
// on their loading state for noticeably longer than they should. This is
// exactly one request, one instance, one real read of each of the four
// change logs. Same days as renderMovementBreakdown's own per-type
// defaults (MOVEMENT_TYPES, public/workforce.js) - Promotions stays
// unwindowed (the complete log, not just the last year) since Generate
// Letter needs the full history, not just a recent slice.
router.get('/movement-bundle', async (req, res) => {
  try {
    const opts = { forceRefresh: wantsForceRefresh(req) };
    const [department, designation, company, location] = await Promise.all([
      movementTracker.getTransfersInLastDays(365, opts),
      movementTracker.getPromotionsInLastDays(3650, opts),
      movementTracker.getCompanyTransfersInLastDays(365, opts),
      movementTracker.getLocationTransfersInLastDays(365, opts)
    ]);
    res.json({ department, designation, company, location });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Real change counts from movementTracker's own daily-snapshot logs (a
// separate spreadsheet, isolated from Employee_Master) - each starts at 0
// from whenever its tracker first ran, since no backdated history exists
// to reconstruct.
router.get('/dept-transfers', async (req, res) => {
  try {
    const days = Math.min(3650, Math.max(1, Number(req.query.days) || 365));
    const data = await movementTracker.getTransfersInLastDays(days);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Department/Designation are cross-referenced from the HR Master sheet by
// Employee ID, the same way covered-employees/family-members do it - the
// tracker log itself only ever has the from/to values for whichever one
// field it's watching, never the employee's other current details.
async function withDepartmentAndDesignation(items) {
  const hrData = await employeeService.getEmployeeData({});
  const hrByEmployeeId = new Map(hrData.employees.map((e) => [e.employeeId, e]));
  return items.map((it) => {
    const hr = hrByEmployeeId.get(it.employeeId);
    return {
      ...it,
      department: hr ? (hrData.departmentNames.get(hr.departmentKey) || hr.department) : '',
      designation: hr ? hr.designation : ''
    };
  });
}

// Generate Letter needs Department for the letter's own recipient block.
router.get('/promotions', async (req, res) => {
  try {
    const days = Math.min(3650, Math.max(1, Number(req.query.days) || 365));
    const data = await movementTracker.getPromotionsInLastDays(days);
    const items = await withDepartmentAndDesignation(data.items);
    res.json({ total: data.total, items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/company-transfers', async (req, res) => {
  try {
    const days = Math.min(3650, Math.max(1, Number(req.query.days) || 365));
    const data = await movementTracker.getCompanyTransfersInLastDays(days);
    const items = await withDepartmentAndDesignation(data.items);
    res.json({ total: data.total, items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/location-transfers', async (req, res) => {
  try {
    const days = Math.min(3650, Math.max(1, Number(req.query.days) || 365));
    const data = await movementTracker.getLocationTransfersInLastDays(days);
    const items = await withDepartmentAndDesignation(data.items);
    res.json({ total: data.total, items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Shared real-file PDF for all four Employee Movements detail pages
// (Inter-Department Transfers, Promotions, Company Transfers, Location
// Transfers - both their own Export PDF and Share buttons, public/
// workforce.js) - same pdfReport.js builder as every other PDF in this
// app, so it reads the same "professional" branded style. fromLabel/
// toLabel echo the on-screen list's own route labels (MOVEMENT_TYPES) so
// the PDF matches what's actually on screen. Date is always the LAST
// column, shown as month + year only (not the exact day).
async function buildMovementPdfBuffer({ title, noun, items, fromLabel, toLabel, includeDepartment, includeDesignation }) {
  const sorted = items.slice().sort((a, b) => new Date(b.date) - new Date(a.date));
  const columns = ['Employee Code', 'Name'];
  if (includeDesignation) columns.push('Designation');
  if (includeDepartment) columns.push('Department');
  columns.push(fromLabel, toLabel, 'Date');
  const rows = sorted.map((it) => {
    const row = [it.employeeId || '—', it.name || '—'];
    if (includeDesignation) row.push(it.designation || '—');
    if (includeDepartment) row.push(it.department || '—');
    row.push(
      it.from || '—',
      it.to || '—',
      it.date ? new Date(it.date).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) : '—'
    );
    return row;
  });
  return buildTablePdfBuffer({
    title,
    subtitle: sorted.length + ' ' + noun + (sorted.length === 1 ? '' : 's') + ' · Generated ' +
      new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
    columns,
    rows: rows.length ? rows : [['No records found', ...columns.slice(1).map(() => '')]],
    landscape: false
  });
}

router.get('/dept-transfers/pdf', async (req, res) => {
  try {
    const days = Math.min(3650, Math.max(1, Number(req.query.days) || 365));
    const data = await movementTracker.getTransfersInLastDays(days);
    const pdfBuffer = await buildMovementPdfBuffer({
      title: 'Inter-Department Transfers',
      noun: 'transfer',
      items: data.items,
      fromLabel: 'From Department',
      toLabel: 'To Department'
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="Inter_Department_Transfers.pdf"');
    res.send(pdfBuffer);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/promotions/pdf', async (req, res) => {
  try {
    const days = Math.min(3650, Math.max(1, Number(req.query.days) || 365));
    const data = await movementTracker.getPromotionsInLastDays(days);
    const items = await withDepartmentAndDesignation(data.items);
    const pdfBuffer = await buildMovementPdfBuffer({
      title: 'Promotions',
      noun: 'promotion',
      items,
      fromLabel: 'From Designation',
      toLabel: 'To Designation',
      includeDepartment: true
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="Promotions.pdf"');
    res.send(pdfBuffer);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/company-transfers/pdf', async (req, res) => {
  try {
    const days = Math.min(3650, Math.max(1, Number(req.query.days) || 365));
    const data = await movementTracker.getCompanyTransfersInLastDays(days);
    const items = await withDepartmentAndDesignation(data.items);
    const pdfBuffer = await buildMovementPdfBuffer({
      title: 'Company Transfers',
      noun: 'transfer',
      items,
      fromLabel: 'From Company',
      toLabel: 'To Company',
      includeDepartment: true,
      includeDesignation: true
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="Company_Transfers.pdf"');
    res.send(pdfBuffer);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/location-transfers/pdf', async (req, res) => {
  try {
    const days = Math.min(3650, Math.max(1, Number(req.query.days) || 365));
    const data = await movementTracker.getLocationTransfersInLastDays(days);
    const items = await withDepartmentAndDesignation(data.items);
    const pdfBuffer = await buildMovementPdfBuffer({
      title: 'Location Transfers',
      noun: 'transfer',
      items,
      fromLabel: 'From Location',
      toLabel: 'To Location',
      includeDepartment: true,
      includeDesignation: true
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="Location_Transfers.pdf"');
    res.send(pdfBuffer);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Increment Letter PDF - a real, final-format document (see letterPdf.js
// for why it reproduces the company's own Word template exactly rather
// than a generic layout).
router.post('/letters/increment', async (req, res) => {
  try {
    const {
      title, employeeName, employeeId, department, companyName, refNo,
      currentDesignation, currentGross, revisedGross, currentNotice, revisedNotice,
      effectiveDate, incrementYear
    } = req.body || {};
    if (!employeeName || !companyName || !refNo || !currentGross || !revisedGross || !effectiveDate) {
      return res.status(400).json({ error: 'Missing required letter fields' });
    }
    const buffer = await buildIncrementLetterPdf({
      title: title || 'Mr.',
      employeeName,
      employeeId: employeeId || '',
      department: department || '',
      companyName,
      refNo,
      currentDesignation: currentDesignation || '',
      currentGross,
      revisedGross,
      currentNotice: currentNotice || '',
      revisedNotice: revisedNotice || '',
      effectiveDate,
      incrementYear: incrementYear || ''
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      'inline; filename="Increment_Letter_' + employeeName.replace(/[^a-z0-9]+/gi, '_') + '.pdf"'
    );
    res.send(buffer);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Promotion & Increment Letter PDF - same idea, its own template (see
// letterPdf.js).
router.post('/letters/promotion-increment', async (req, res) => {
  try {
    const {
      title, employeeName, employeeId, department, companyName, refNo,
      fromDesignation, toDesignation, currentGross, revisedGross,
      currentNotice, revisedNotice, effectiveDate, incrementYear
    } = req.body || {};
    if (!employeeName || !companyName || !refNo || !fromDesignation || !toDesignation ||
        !currentGross || !revisedGross || !effectiveDate) {
      return res.status(400).json({ error: 'Missing required letter fields' });
    }
    const buffer = await buildPromotionIncrementLetterPdf({
      title: title || 'Mr.',
      employeeName,
      employeeId: employeeId || '',
      department: department || '',
      companyName,
      refNo,
      fromDesignation,
      toDesignation,
      currentGross,
      revisedGross,
      currentNotice: currentNotice || '',
      revisedNotice: revisedNotice || '',
      effectiveDate,
      incrementYear: incrementYear || ''
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      'inline; filename="Promotion_Increment_Letter_' + employeeName.replace(/[^a-z0-9]+/gi, '_') + '.pdf"'
    );
    res.send(buffer);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Confirmation Letter PDF - a real, final-format document (see letterPdf.js
// for why it reproduces the company's own Confirmation Letter template
// exactly rather than a generic layout).
router.post('/letters/confirmation', async (req, res) => {
  try {
    const { title, employeeName, employeeId, companyName, refNo, position, doj, confirmationDate } = req.body || {};
    if (!employeeName || !companyName || !refNo || !position || !doj || !confirmationDate) {
      return res.status(400).json({ error: 'Missing required letter fields' });
    }
    const buffer = await buildConfirmationLetterPdf({
      title: title || 'Mr.',
      employeeName,
      employeeId: employeeId || '',
      companyName,
      refNo,
      position,
      doj,
      confirmationDate
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      'inline; filename="Confirmation_Letter_' + employeeName.replace(/[^a-z0-9]+/gi, '_') + '.pdf"'
    );
    res.send(buffer);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/data-quality', async (req, res) => {
  try {
    const { employees } = await employeeService.getEmployeeData();
    const report = analytics.dataQualityReport(employees);
    // UI fix (2026-11), direct instruction, item 4 - "Spelling variants"
    // is owner-only (everything else on this report stays visible to
    // every HR user exactly as it already was).
    if (!memoryService.isOwner(req.hrUser.email)) delete report.spellingVariants;
    res.json(report);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// HR Assistant (AI agent) - see src/aiAssistant/. requireHrAuth (mounted
// on this whole router) already gates this exactly like every other
// /api/workforce route - no separate auth needed. The provider behind
// this is a mock today (src/aiAssistant/provider.js explains how a real
// Claude-backed one plugs in later) - message content is never logged.
router.post('/hr-assistant/chat', async (req, res) => {
  try {
    const message = req.body && req.body.message;
    if (!message || typeof message !== 'string') {
      return res.status(400).json({ error: 'message is required' });
    }
    const history = Array.isArray(req.body.history) ? req.body.history.slice(-10) : [];
    const conversationId = typeof req.body.conversationId === 'string' ? req.body.conversationId : null;
    const attachmentName = typeof req.body.attachmentName === 'string' ? req.body.attachmentName : null;

    // Hard cost cap, checked before the AI provider is ever called - see
    // rateLimiter.js. A rejected request never reaches OpenAI/Claude, so
    // it costs nothing even if a client-side bug fires this in a loop.
    const rateCheck = await aiRateLimiter.checkAndConsume(req.hrUser.email);
    if (!rateCheck.allowed) {
      return res.status(429).json({
        error: 'Too many requests - please wait a moment before trying again.',
        retryAfterSeconds: rateCheck.retryAfterSeconds
      });
    }

    // Owner-only interception: SUBH MEMORY commands and the global
    // WhatsApp auto-reply switch never reach the normal AI pipeline -
    // both control what SUBH is allowed to actually SEND to real
    // people, so trigger detection stays deterministic code (not the
    // model's own judgement about when a command was meant). Trigger
    // detection for memory itself (first word vs mentioned-elsewhere)
    // happens inside handleMemoryMessage - here we only gate by owner
    // + a cheap "does the word even appear" pre-filter.
    if (memoryService.isOwner(req.hrUser.email)) {
      const switchMatch = message.match(/^\s*auto reply (on|off|status)\s*$/i);
      if (switchMatch) {
        const action = switchMatch[1].toLowerCase();
        let reply;
        if (action === 'status') {
          reply = await whatsappAssistant.buildAutoReplyStatusReply();
        } else {
          await whatsappAssistant.setAutoReplyEnabled(action === 'on');
          reply = 'WhatsApp auto-reply is now ' + action.toUpperCase() + '.';
        }
        const savedConversationId = await chatHistoryService.appendTurn(req.hrUser.email, conversationId, { userText: message, assistantText: reply, card: null, actions: null }).catch(() => null);
        return res.json({ reply, card: null, actions: null, conversationId: savedConversationId });
      }

      // HR-auth account commands (send test email / list+approve+deny
      // pending sign-ups) - checked early, same reasoning as every other
      // deterministic command here: whether someone gets dashboard access
      // is never left to the normal AI pipeline's judgement.
      const accountResult = await hrAccountCommands.handleAccountCommand(message, req.hrUser.email)
        .catch((err) => ({ reply: 'Account command process korte giye error holo: ' + err.message }));
      if (accountResult) {
        const savedConversationId = await chatHistoryService.appendTurn(req.hrUser.email, conversationId, { userText: message, assistantText: accountResult.reply, card: null, actions: null }).catch(() => null);
        return res.json({ reply: accountResult.reply, card: null, actions: null, conversationId: savedConversationId });
      }

      // Task 1 (2026-11) LIVE BUG FIX - an HR-data question, or a
      // follow-up continuing the owner's own immediately preceding data
      // question (e.g. "Tade nam din" asking for the names after a
      // count), is resolved deterministically here, BEFORE the approval-
      // count check below - checked live: with approvals pending, the
      // (now-removed) free-text approval-command classifier used to
      // intercept every message, including a plain data follow-up, and
      // mis-answered it as if it were about the pending approvals
      // instead. Same engine, same code-computed templates, as
      // WhatsApp's own data requests - see resolveOwnerChatHrDataQuery's
      // own comment. Returns null (falls through) for anything that
      // isn't a data question at all.
      const hrDataResult = await whatsappAssistant.resolveOwnerChatHrDataQuery({ message, history, ownerEmail: req.hrUser.email })
        .catch(() => null);
      if (hrDataResult) {
        const savedConversationId = await chatHistoryService.appendTurn(req.hrUser.email, conversationId, { userText: message, assistantText: hrDataResult.reply, card: hrDataResult.card || null, actions: hrDataResult.actions || null }).catch(() => null);
        return res.json({ reply: hrDataResult.reply, card: hrDataResult.card || null, actions: hrDataResult.actions || null, conversationId: savedConversationId });
      }

      // Task 2 (2026-11) LIVE BUG FIX: the old free-text approval-command
      // system (handleApprovalCommand) is removed - its own "Kon-ta
      // pathabo?" list kept interrupting ordinary conversation, live
      // (e.g. "Please share their contact no" got answered with the
      // pending-approvals list). Action needed is now the only place to
      // act on an approval. The chat box does exactly one narrow,
      // deterministic thing instead: answer an EXPLICIT "how many pending
      // approvals" question with a one-line count and a button that opens
      // Action needed - never shown automatically, never in reply to
      // anything else. See handleApprovalCountQuestion's own comment.
      const approvalCountResult = await whatsappAssistant.handleApprovalCountQuestion(message, req.hrUser.email)
        .catch(() => null);
      if (approvalCountResult) {
        const savedConversationId = await chatHistoryService.appendTurn(req.hrUser.email, conversationId, { userText: message, assistantText: approvalCountResult.reply, card: null, actions: approvalCountResult.actions || null }).catch(() => null);
        return res.json({ reply: approvalCountResult.reply, card: null, actions: approvalCountResult.actions || null, conversationId: savedConversationId });
      }

      const memoryResult = await memoryService.handleMemoryMessage(message, req.hrUser.email, history)
        .catch((err) => ({ reply: 'Memory command process korte giye error holo: ' + err.message }));
      if (memoryResult) {
        // Proactive follow-up (spec point 7) - a newly created/updated
        // memory may already answer someone who's been waiting on
        // WhatsApp; resolve that right now instead of waiting for them
        // to ask again, and tell the owner what went out.
        let reply = memoryResult.reply;
        if (memoryResult.record) {
          const resolved = await whatsappAssistant.resolveFollowupsForMemory(memoryResult.record).catch(() => []);
          if (resolved.length) {
            reply += '\n\nProactively janiye deoa holo: ' + resolved.map((r) => r.name + ' ("' + r.replyText + '")').join('; ');
          }
        }
        const savedConversationId = await chatHistoryService.appendTurn(req.hrUser.email, conversationId, { userText: message, assistantText: reply, card: null, actions: null }).catch(() => null);
        return res.json({ reply, card: null, actions: null, conversationId: savedConversationId });
      }

      // SUBH Reminders (Phase 2) - owner-only, same null-to-fall-through
      // convention as the approval/memory checks above. Pre-filtered
      // inside handleReminderCommand itself (cheap keyword check before
      // ever calling Claude), same pattern handleMemoryMessage uses.
      const reminderResult = await reminderService.handleReminderCommand(message, req.hrUser.email, new Date())
        .catch((err) => ({ reply: 'Reminder command process korte giye error holo: ' + err.message }));
      if (reminderResult) {
        const savedConversationId = await chatHistoryService.appendTurn(req.hrUser.email, conversationId, { userText: message, assistantText: reminderResult.reply, card: null, actions: null }).catch(() => null);
        return res.json({ reply: reminderResult.reply, card: null, actions: null, conversationId: savedConversationId });
      }

      // Never-auto-reply list (spec item 3) - add/remove by name or
      // number, resolved against the real directory for a name.
      const neverAutoAdd = message.match(/^\s*(.+?)\s*ke auto reply korbe na\s*$/i) || message.match(/^\s*never auto reply\s+(.+)$/i);
      const neverAutoRemove = message.match(/^\s*remove\s+(.+?)\s+from never-auto\s*$/i);
      if (neverAutoAdd || neverAutoRemove) {
        const who = (neverAutoAdd || neverAutoRemove)[1].trim();
        const resolved = await whatsappAssistant.resolvePersonToPhone(who);
        let reply;
        if (!resolved) {
          reply = '"' + who + '" ke khuje pelam na (naam ba number check korun).';
        } else {
          const phone = resolved.phone || resolved;
          const label = resolved.name || phone;
          if (neverAutoAdd) { await whatsappAssistant.addToNeverAuto(phone, { name: label, source: 'owner-chat' }); reply = '✓ ' + label + ' ekhon never-auto-reply list e - SUBH auto-send korbe na, draft + notification pabe.'; }
          else { await whatsappAssistant.removeFromNeverAuto(phone, { name: label, source: 'owner-chat' }); reply = '✓ ' + label + ' never-auto-reply list theke sorano holo.'; }
        }
        const savedConversationId = await chatHistoryService.appendTurn(req.hrUser.email, conversationId, { userText: message, assistantText: reply, card: null, actions: null }).catch(() => null);
        return res.json({ reply, card: null, actions: null, conversationId: savedConversationId });
      }

      // Approver short names (approver-report item 1, 2026-12 direct
      // instruction) - "<alias> mane <employee name>" adds/updates an
      // alias (so a sender writing "SB" or "S.B. Sir" as the approver
      // resolves straight to that employee - see resolveApproverShortName
      // in whatsappAssistant.js); "remove alias <alias>" removes one;
      // "list aliases" lists them all - same chat-command style as the
      // never-auto-reply list just above.
      const aliasAdd = message.match(/^\s*([a-zA-Z][a-zA-Z.]{0,5})\s+mane\s+(.+)$/i);
      const aliasRemove = message.match(/^\s*remove\s+alias\s+(.+?)\s*$/i);
      const aliasList = /^\s*(list aliases|alias list dekhao|approver aliases?\s*list)\s*$/i.test(message);
      if (aliasAdd || aliasRemove || aliasList) {
        let reply;
        if (aliasAdd) {
          const [, alias, who] = aliasAdd;
          const result = await whatsappAssistant.addApproverAlias(alias, who, { source: 'owner-chat' });
          reply = result.ok ? ('✓ "' + alias.toUpperCase() + '" ekhon ' + result.item.employeeName + '-er jonno.') : ('"' + who + '" ke khuje pelam na (naam ba number check korun).');
        } else if (aliasRemove) {
          const result = await whatsappAssistant.removeApproverAliasByText(aliasRemove[1]);
          reply = result.ok ? ('✓ "' + aliasRemove[1] + '" alias mucche gelo.') : ('"' + aliasRemove[1] + '" alias khuje pelam na.');
        } else {
          const items = await whatsappAssistant.listApproverAliases();
          reply = items.length ? items.map((a) => a.alias.toUpperCase() + ' = ' + a.employeeName).join('\n') : 'Kono approver short name saved nei.';
        }
        const savedConversationId = await chatHistoryService.appendTurn(req.hrUser.email, conversationId, { userText: message, assistantText: reply, card: null, actions: null }).catch(() => null);
        return res.json({ reply, card: null, actions: null, conversationId: savedConversationId });
      }

      // Document request follow-through (spec item 5b/5d) - "<name>-er
      // document dekhechi"/"done" marks it resolved (stays in the daily
      // summary otherwise); "delete <name>-er document" removes the
      // stored file early.
      const docDone = message.match(/^\s*(.+?)[-\s]*(?:er)?\s*document\s*(?:dekhechi|done)\s*$/i);
      const docDelete = message.match(/^\s*delete\s+(.+?)[-\s]*(?:er)?\s*document\s*$/i);
      if (docDone || docDelete) {
        const who = (docDone || docDelete)[1].trim();
        const phone = await documentRequests.resolvePersonToPhone(who);
        let reply;
        if (!phone) {
          reply = '"' + who + '" ke khuje pelam na.';
        } else if (docDone) {
          reply = (await documentRequests.markDone(phone)) ? '✓ ' + who + '-er document marked done.' : 'Oi naam-e kono document request khuje pelam na.';
        } else {
          reply = (await documentRequests.deleteDocument(phone)) ? '✓ ' + who + '-er document deleted.' : 'Oi naam-e kono document request khuje pelam na.';
        }
        const savedConversationId = await chatHistoryService.appendTurn(req.hrUser.email, conversationId, { userText: message, assistantText: reply, card: null, actions: null }).catch(() => null);
        return res.json({ reply, card: null, actions: null, conversationId: savedConversationId });
      }

      // Open-followup resolution (not in a WhatsApp number's own
      // commands - this is purely an owner bookkeeping command for the
      // daily summary's "needing follow-up" list).
      const followupDone = message.match(/^\s*(.+?)\s+follow\s*-?\s*up\s*(?:hoye geche|done)\s*$/i);
      if (followupDone) {
        const who = followupDone[1].trim();
        const reply = (await whatsappAssistant.clearOpenFollowup(who)) ? '✓ ' + who + '-er follow-up cleared.' : '"' + who + '" er kono open follow-up khuje pelam na.';
        const savedConversationId = await chatHistoryService.appendTurn(req.hrUser.email, conversationId, { userText: message, assistantText: reply, card: null, actions: null }).catch(() => null);
        return res.json({ reply, card: null, actions: null, conversationId: savedConversationId });
      }
    }

    const result = await aiAssistant.getResponse({ message, history, user: req.hrUser });

    // provider.js tags a reply with _fallback:true when the real AI
    // provider threw and this turn silently ran on the dumb mock instead
    // (see its own comment) - surfaced here as a response header, not a
    // JSON field, so the reply body sent to the client is byte-identical
    // to a normal turn; this is purely an inspectable signal (checked via
    // the tool-log, or devtools' Network tab), never shown in the chat UI.
    const wasFallback = Boolean(result._fallback);
    delete result._fallback;
    if (wasFallback) res.set('X-HR-Assistant-Mode', 'fallback');

    // Best-effort save - chatHistoryService never throws (see its own
    // fail-soft design), so a history outage can never turn into a
    // broken reply here; savedConversationId just comes back null.
    const savedConversationId = await chatHistoryService.appendTurn(req.hrUser.email, conversationId, {
      userText: message,
      userAttachment: attachmentName ? { name: attachmentName } : null,
      assistantText: result.reply,
      card: result.card || null,
      actions: result.actions || null
    });

    res.json(Object.assign({}, result, { conversationId: savedConversationId }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Chat History - see chatHistoryService.js. Every route here degrades to
// an empty/no-op result rather than a hard error when Upstash is
// unavailable, so the History UI just shows "no history" instead of
// breaking the assistant.
router.get('/hr-assistant/conversations', async (req, res) => {
  const items = await chatHistoryService.listConversations(req.hrUser.email, { query: req.query.q });
  res.json({ items, historyAvailable: chatHistoryService.isAvailable() });
});

router.get('/hr-assistant/conversations/:id', async (req, res) => {
  const convo = await chatHistoryService.getConversation(req.hrUser.email, req.params.id);
  if (!convo) return res.status(404).json({ error: 'Conversation not found.' });
  res.json(convo);
});

router.delete('/hr-assistant/conversations/:id', async (req, res) => {
  await chatHistoryService.deleteConversation(req.hrUser.email, req.params.id);
  res.json({ ok: true });
});

router.delete('/hr-assistant/conversations', async (req, res) => {
  await chatHistoryService.clearAllConversations(req.hrUser.email);
  res.json({ ok: true });
});

// Download for a specific chat report, in whichever format was asked for.
// Takes exactly the same {title, scope, columns, rows/tableRows, total,
// totalLabel} the browser already has from that reply's own card data -
// not a fresh server-side query - so the file is guaranteed to match
// what View Report showed, not a separately recomputed report.
router.post('/hr-assistant/export', async (req, res) => {
  try {
    const format = String(req.body.format || '').toLowerCase();
    const payload = {
      title: req.body.title,
      scope: req.body.scope,
      columns: req.body.columns,
      rows: req.body.rows,
      tableRows: req.body.tableRows,
      total: req.body.total,
      totalLabel: req.body.totalLabel
    };
    const safeName = String(payload.title || 'Report').replace(/[^a-z0-9]+/gi, '_').slice(0, 60) || 'Report';
    if (format === 'pdf') {
      const buf = await buildReportPdf(payload);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="' + safeName + '.pdf"');
      return res.send(buf);
    }
    if (format === 'excel') {
      const buf = await buildReportExcel(payload);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="' + safeName + '.xlsx"');
      return res.send(buf);
    }
    if (format === 'word') {
      const buf = await buildReportWord(payload);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      res.setHeader('Content-Disposition', 'attachment; filename="' + safeName + '.docx"');
      return res.send(buf);
    }
    return res.status(400).json({ error: 'format must be pdf, word, or excel' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Audit trail of what the AI actually did - tool name + params only, never
// employee data (see toolCallLog.js). Any signed-in HR user can review it
// (same requireHrAuth gate as everything else on this router); there's no
// separate admin tier in this app.
// Owner-only diagnostic (2026-11, direct instruction) - the push-blocking
// "invalid x-api-key" turned out to survive three different pasted
// values, raising the question of whether production is even using the
// SAME key as whatever's in .env locally. This compares a server's
// configured ANTHROPIC_API_KEY by SHA-256 fingerprint only - never the
// key itself - against another server's fingerprint from the same route,
// so a mismatch is provable without either key ever leaving its own
// process. ANTHROPIC_API_KEY is the ONLY env var any Claude call site in
// this app reads (verified by grepping every src/aiAssistant/*.js) - no
// alias, no base-URL override exists to also check.
router.get('/hr-assistant/diag/anthropic-key', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  const key = process.env.ANTHROPIC_API_KEY || '';
  if (!key) return res.json({ configured: false });
  const fingerprint = crypto.createHash('sha256').update(key).digest('hex').slice(0, 8);
  const result = { configured: true, length: key.length, prefix: key.slice(0, 7), fingerprint };
  // ?test=1 (2026-11, direct instruction) - the fingerprint matching
  // doesn't prove the key actually WORKS against Anthropic right now, so
  // this makes ONE tiny real call (max_tokens:1) and reports only the
  // HTTP status and Anthropic's own error "type" field (e.g.
  // "authentication_error") - never the key, never the response body,
  // which could echo request details back. Uses CLAUDE_MODEL_FAST (the
  // SAME env var every other fast-tier call site in this app already
  // reads, see claudeProvider.js) rather than its own hardcoded model
  // string - direct instruction (2026-11): a hardcoded model id here
  // caused its own separate 404 once CLAUDE_MODEL_MAIN's value was fixed,
  // since that hardcoded one wasn't available to the new key at all.
  if (req.query.test === '1') {
    if (!process.env.CLAUDE_MODEL_FAST) return res.json(Object.assign(result, { testStatus: null, testErrorType: 'CLAUDE_MODEL_FAST is not set' }));
    try {
      const resp = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: process.env.CLAUDE_MODEL_FAST, max_tokens: 1, messages: [{ role: 'user', content: 'hi' }] })
      });
      result.testStatus = resp.status;
      if (!resp.ok) {
        const body = await resp.json().catch(() => null);
        result.testErrorType = (body && body.error && body.error.type) || null;
      }
    } catch (err) {
      result.testStatus = null;
      result.testErrorType = 'request_failed';
    }
  }
  res.json(result);
});

// PART A (2026-11), direct instruction, URGENT DATA LOSS investigation -
// owner-only, READ-ONLY. Company Details looked blank after being saved
// days earlier - this reports exactly what's in whatever store this
// process is connected to right now (host only, never the token - same
// fingerprint pattern as /diag/anthropic-key above), every saved
// company-detail key with whether it has a code and its TTL, a few other
// settings keys for comparison, and the CURRENT HR company list - so the
// owner can compare before/after and see any mismatch directly, instead
// of guessing. See companyDetailsService.diagCompanyDetailsStore's own
// comment - every operation here is a read, nothing can write or delete.
router.get('/hr-assistant/diag/company-details-store', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    res.json(await companyDetailsService.diagCompanyDetailsStore());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PART A follow-up (2026-11), direct instruction - "do OLDER keys still
// exist" (reminders/automations/AI-usage days/letter counters from well
// before this incident)? Owner-only, READ-ONLY - see
// storeHealthDiag.diagOlderKeysStillExist's own comment for exactly what
// this checks and why.
router.get('/hr-assistant/diag/older-keys', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    res.json(await storeHealthDiag.diagOlderKeysStillExist());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Full one-time store backup/restore (2026-11, direct instruction) -
// "before I deploy subh-store (a restart), I need a full backup in case
// persistence is off and the restart wipes it." See
// fullStoreBackupService.js's own comment for exactly what this covers
// (every key, any Redis type) and the restore-is-additive-only guarantee.
// Direct download - now batched/concurrency-limited internally (see
// fullStoreBackupService.js), so it's meaningfully faster than before,
// but production's real key count can still be slow enough to be cut
// off by a proxy/request timeout before the browser gets a response.
// Keep this for a smaller/local store; for production, use the two
// background-job routes below instead (they never block the request).
router.get('/hr-assistant/diag/full-backup', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const backup = await fullStoreBackupService.exportFullStore();
    res.setHeader('Content-Disposition', 'attachment; filename="subh-store-backup-' + backup.exportedAt.replace(/[:.]/g, '-') + '.json"');
    res.json(backup);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
// Background full-store backup job (2026-11, direct instruction - fixes
// the live proxy-timeout seen on the synchronous route above). Starts
// the export in the background and returns immediately with a job id;
// the export uploads its own JSON straight to Drive "SUBH Letter
// Templates/Backups/<date-time>.json" under the owner's own OAuth
// identity once done - poll the status route below for progress and the
// Drive link.
router.post('/hr-assistant/diag/full-backup/start', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    res.json(await fullStoreBackupService.startBackupJob({ startedBy: req.hrUser.email }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.get('/hr-assistant/diag/full-backup/status/:jobId', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const job = await fullStoreBackupService.getBackupJob(req.params.jobId);
    if (!job) return res.status(404).json({ error: 'No backup job found with that id (it may have expired after 7 days).' });
    res.json(job);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
// Body: { backup: <the exact JSON downloaded above>, confirm: true }.
// Without confirm:true, this only returns the preview (counts by type,
// a sample of key names) and writes nothing - call it once to show what
// WOULD be restored, then again with confirm:true once the owner agrees.
router.post('/hr-assistant/diag/full-backup/restore', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { backup, confirm } = req.body || {};
    if (!backup || !Array.isArray(backup.keys)) return res.status(400).json({ error: 'body.backup must be the exact JSON from /diag/full-backup.' });
    res.json(await fullStoreBackupService.restoreFullStore(backup, { confirm: confirm === true }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// "Data & backups" page (item 4, 2026-11, direct instruction) - owner-
// only, SUBH Settings: Backup now (reuses the diag/full-backup/start +
// status routes above verbatim - same job, same polling, nothing
// duplicated), a list of recent backups, and Restore from backup
// (pick a file -> preview -> confirm).
router.get('/hr-assistant/backups', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const [recent, dailyState] = await Promise.all([
      fullStoreBackupService.listBackupManifest(),
      fullStoreBackupService.getDailyBackupState()
    ]);
    res.json({ recent, dailyState });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/backups/:fileId/preview', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    res.json(await fullStoreBackupService.previewBackupFromDrive(req.params.fileId));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
// Body: { confirm: true }. Without it, this behaves exactly like the
// preview route above (fullStoreBackupService.restoreFullStore's own
// "no confirm -> preview only, writes nothing" guarantee) - the
// frontend always calls /preview first anyway, this is just the same
// safety held at the API level too.
router.post('/hr-assistant/backups/:fileId/restore', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    res.json(await fullStoreBackupService.restoreBackupFromDrive(req.params.fileId, { confirm: req.body && req.body.confirm === true }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// AI usage page (2026-11, direct instruction) - owner-only, SUBH Settings.
// Today/this-week/this-month totals (live vs. tests) + a by-feature
// breakdown, backed by src/aiAssistant/aiUsageLog.js's own day-keyed
// Redis log (every real call across all 7 call sites that make one).
// LIVE INCIDENT (2026-11, direct instruction) - "Every API must answer
// within a few seconds with valid JSON... never hang." getUsageSummary()
// is normally a single fast Redis GET (see aiUsageLog's own comment),
// but under real KV pressure (the listDeliveryEvidence fix above is the
// main cause this was traced to) even that single call could stall for
// a long time with nothing here to time it out - the page would then
// just spin until the platform's OWN timeout eventually killed the
// request. A timed-out/errored read now returns a valid, zeroed summary
// with stale:true in a few seconds instead, so the page can render
// something rather than hang.
const EMPTY_AI_USAGE_BUCKET = { liveUsd: 0, testUsd: 0, totalUsd: 0, liveCalls: 0, testCalls: 0, totalCalls: 0, byFeature: [] };
const AI_USAGE_TIMEOUT_MS = 6000;
router.get('/hr-assistant/ai-usage', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const summary = await withTimeout(aiUsageLog.getUsageSummary(), AI_USAGE_TIMEOUT_MS, 'AI usage read timed out');
    res.json(summary);
  } catch (err) {
    res.json({
      stale: true, error: err.message,
      today: EMPTY_AI_USAGE_BUCKET, week: EMPTY_AI_USAGE_BUCKET, month: EMPTY_AI_USAGE_BUCKET, year: EMPTY_AI_USAGE_BUCKET
    });
  }
});

router.get('/hr-assistant/tool-log', async (req, res) => {
  const limit = Math.min(parseInt(req.query.limit, 10) || 100, 500);
  const items = await toolCallLog.listRecent(limit);
  res.json({ items, logAvailable: toolCallLog.isAvailable() });
});

// SUBH's WhatsApp assistant (Phase F) - 1:1 chats only (whatsappAssistant.js
// excludes groups permanently, before any draft is ever created). DRAFT-ONLY:
// these routes never call the real send API unless WHATSAPP_ASSISTANT_REAL_SEND=1
// is explicitly set, which is NOT the default - "send" otherwise just reports
// what it would have sent, same draft either way.
router.get('/hr-assistant/whatsapp-pending', async (req, res) => {
  const items = await whatsappAssistant.listPendingDrafts();
  res.json({ items, available: whatsappAssistant.isAvailable() });
});

// Owner-only (spec points 1c/6 - "notify me"/"after each auto-send, post
// in SUBH chat"). Pop semantics - returned items are cleared immediately
// so the same notification isn't shown again on the next poll; anyone
// other than the configured owner just gets an empty list, no error.
router.get('/hr-assistant/subh-notifications', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.json({ items: [] });
  const items = await whatsappAssistant.listOwnerNotifications();
  if (items.length) await whatsappAssistant.clearOwnerNotifications();
  res.json({ items });
});

// Owner-only document view (spec 5b/5d's "a link only I can open") -
// the file is served by phone number, never a content-guessable id, and
// gated behind the same owner check as every other document/memory
// command; everyone else gets a plain 403, never served the file or
// even told whether a request exists for that number.
router.get('/hr-assistant/whatsapp-document/:phone', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const request = await documentRequests.getRequest(req.params.phone);
    if (!request || !request.fileRef) return res.status(404).json({ error: 'No stored document for that number.' });
    const file = await fileStorage.getFile(request.fileRef);
    res.set('Content-Type', file.mimeType || request.mimeType || 'application/octet-stream');
    res.send(file.buffer);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/hr-assistant/whatsapp-reply', async (req, res) => {
  try {
    const { contactId, action, editedText } = req.body || {};
    if (!contactId || !action) return res.status(400).json({ error: 'contactId and action are required' });

    // Logged here too (not just the auto-send pipeline) - found live
    // that an untracked skip made it impossible to later tell whether a
    // real draft was wrongly discarded or just stale test data (see
    // conversation). Reason codes only, never message content.
    if (action === 'skip') {
      const draftsBeforeSkip = await whatsappAssistant.listPendingDrafts();
      const skipped = draftsBeforeSkip.find((d) => d.contactId === contactId);
      await whatsappAssistant.removePendingDraft(contactId);
      await whatsappAssistant.logAutoReplyEvent({ senderType: skipped && skipped.type === 'group' ? 'group' : 'direct', aCase: 'manual', memoryId: null, action: 'manual_skip' });
      return res.json({ ok: true, sent: false });
    }
    if (action !== 'send') return res.status(400).json({ error: 'action must be "send" or "skip"' });

    const drafts = await whatsappAssistant.listPendingDrafts();
    const draft = drafts.find((d) => d.contactId === contactId);
    if (!draft) return res.status(404).json({ error: 'No pending draft for that chat (already sent/skipped?).' });
    const textToSend = (typeof editedText === 'string' && editedText.trim()) || draft.draftReply || '';
    if (typeof editedText === 'string' && editedText.trim() && whatsappAssistant.textHasForbiddenField(textToSend)) {
      return res.status(400).json({ error: "This message still contains personal data (PII) that can't be sent over WhatsApp - please remove that first." });
    }

    // Same per-chat scoping as the auto-send path (step 1 of the
    // two-step go-live can't be bypassed just by routing through a
    // manually-approved never-auto draft instead).
    const realSendEnabled = whatsappAssistant.isRealSendAllowedFor(contactId);
    let sendResult = { ok: true };
    if (realSendEnabled) {
      // sendWhatsAppMessage's own validation only accepts an 11-15 digit
      // phone number - a group draft's contactId is the gateway's longer
      // (18+ digit) group id, so a real group send needs its own gateway
      // call (not yet built - real sending stays off for groups and 1:1s
      // alike until WHATSAPP_ASSISTANT_REAL_SEND is deliberately turned on,
      // and group real-sending needs this addressed first either way).
      sendResult = draft.type === 'group'
        ? { ok: false, error: 'Real sending to a WhatsApp group is not implemented yet.' }
        : await whatsapp.sendWhatsAppMessage(contactId, textToSend);
    }
    await whatsappAssistant.removePendingDraft(contactId);
    await whatsappAssistant.logAutoReplyEvent({
      senderType: draft.type === 'group' ? 'group' : 'direct', aCase: 'manual', memoryId: null,
      action: realSendEnabled ? (sendResult.ok ? 'manual_sent' : 'manual_send_failed') : 'manual_draft_mode'
    });
    res.json({ ok: sendResult.ok, sent: realSendEnabled && sendResult.ok, draftMode: !realSendEnabled, text: textToSend, error: sendResult.ok ? null : sendResult.error });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// "shorter"/"more formal" chat commands (hrAssistant.js) - rewrites the
// pending draft's text in place, never re-decides the case/fact.
router.post('/hr-assistant/whatsapp-revise-draft', async (req, res) => {
  try {
    const { contactId, mode } = req.body || {};
    if (!contactId || (mode !== 'shorter' && mode !== 'more_formal')) {
      return res.status(400).json({ error: 'contactId and a valid mode ("shorter"/"more_formal") are required' });
    }
    const drafts = await whatsappAssistant.listPendingDrafts();
    const draft = drafts.find((d) => d.contactId === contactId);
    if (!draft) return res.status(404).json({ error: 'No pending draft for that chat (already sent/skipped?).' });
    const revised = await whatsappAssistant.reviseDraftText(draft.draftReply || '', mode);
    if (!revised) return res.status(500).json({ error: 'Revision came back empty - please try again.' });
    await whatsappAssistant.updatePendingDraft(contactId, revised);
    res.json({ ok: true, draftReply: revised });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/hr-assistant/whatsapp-list', async (req, res) => {
  try {
    const { phone, list } = req.body || {};
    if (!phone || (list !== 'allow' && list !== 'block')) {
      return res.status(400).json({ error: 'phone and list ("allow" or "block") are required' });
    }
    const ok = list === 'allow' ? await whatsappAssistant.addToAllowlist(phone) : await whatsappAssistant.addToBlocklist(phone);
    res.json({ ok });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---------------- Important Communications (SUBH Phase 1 redesign) ----------------
// Owner-only, same gate as subh-notifications/memory commands above -
// everyone else on this shared router just gets an empty/zeroed result,
// never an error (the Home badge and Communications page simply show
// nothing for a non-owner, same convention as every other owner-only
// surface here).
// LIVE INCIDENT (2026-11), direct instruction, point 3 - this is the
// single MOST frequently-hit dashboard route (every panel's own ~12s
// poll, regardless of which page is open) and, until now, the one real
// gap in this file's own "never hang, always valid JSON" pattern already
// used everywhere else (AI usage/Conversations/Delivery log) - it had NO
// timeout and NO try/catch at all, so a single slow dependency here would
// have hung the single most-polled request in the app indefinitely.
const COMMS_SUMMARY_TIMEOUT_MS = 6000;
router.get('/hr-assistant/communications-summary', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) {
    return res.json({ importantMailsCount: 0, whatsappItems: [], importantWhatsappCount: 0, systemNotices: [], remindersPendingCount: 0, remindersDueNow: [] });
  }
  const now = new Date();
  const fallback = { importantMailsCount: 0, whatsappItems: [], importantWhatsappCount: 0, systemNotices: [], remindersPendingCount: 0, remindersDueNow: [] };
  try {
    // Speed fix: one shared reminder snapshot (getDashboardSnapshot) instead
    // of two separate reminderService calls (dueReminders + listReminders)
    // that each independently re-fetched the full reminder list.
    const [waSnapshot, systemNotices, reminderSnapshot, authAlerts] = await withTimeout(Promise.all([
      whatsappAssistant.getWhatsappVisibilitySnapshot(now),
      whatsappAssistant.listSystemNotices(),
      reminderService.getDashboardSnapshot(now),
      hrAuthAlerts.listAuthAlerts()
    ]), COMMS_SUMMARY_TIMEOUT_MS, 'Communications summary read timed out');
    const reminderCounts = reminderSnapshot.counts;
    // The Redis-outage notice (if any) is tracked in-process, never in
    // Redis itself (see redisHealth's own comment) - prepended here rather
    // than going through postOwnerNotification/listSystemNotices, since
    // those themselves depend on the very thing that might be down.
    const redisNotice = redisHealth.currentNotice();
    const allNotices = [...(redisNotice ? [redisNotice] : []), ...authAlerts, ...systemNotices];
    const payload = {
      importantMailsCount: 0, // Phase 3
      // whatsappItems: the main Important Communications page - needs-you
      // (any age) + resolved conversations with activity in the last 24h.
      // Task 3 (2026-10-31) - the Important WhatsApp page's own full,
      // infinite-scrolling list is fetched separately now (see
      // GET /hr-assistant/whatsapp-all-conversations below), only while that
      // page is actually open, instead of being computed on every poll of
      // this endpoint whether or not anyone is looking at it.
      whatsappItems: waSnapshot.recentItems,
      // Badge/header counts only ever reflect needs-you items, regardless of
      // which page is currently on screen - never the resolved-conversation
      // rows mixed in for live visibility.
      importantWhatsappCount: waSnapshot.needsYouCount,
      systemNotices: allNotices,
      // Home's badge = pending reminders + needs-you WhatsApp items (+ mails
      // later) per spec - the TOTAL pending count.
      // Task 5 (2026-10-29) - remindersDueNow (the "Due now" summary banner's
      // own data) is removed per direct instruction; the Reminders list
      // below already shows everything due.
      remindersPendingCount: reminderCounts.all
    };
    cacheGoodDashboardResponse('communications-summary', payload);
    res.json(payload);
  } catch (err) {
    res.json(staleDashboardResponseOr('communications-summary', fallback, err));
  }
});

// Task 3 (2026-10-31) - the Important WhatsApp page's own data: ALL
// conversations, newest first, server-paginated (offset/limit, default
// page size 30) and server-searched (q, over every conversation this
// store still holds, never just whatever page happens to be loaded in
// the browser). Same owner-only gate as communications-summary above.
// LIVE INCIDENT (2026-11, direct instruction) - "Conversations list
// sometimes shows only up to a stale date, sometimes completely empty,
// then correct after several refreshes" - this had no timeout at all (a
// slow read just hung) and a real failure came back as a bare 500 with
// no items/hasMore fields; the frontend's own fetch call never checked
// response.ok either, so that 500 was silently treated as a valid,
// genuinely-empty success. Now mirrors the Delivery log route's own
// pattern exactly: times out instead of hanging, and a timeout/error
// returns 200 with an explicit stale:true shape the frontend can tell
// apart from a real empty list - see listAllWhatsappConversationsPage's
// own comment for the deeper cause (full root-cause analysis).
const WHATSAPP_ALL_CONVERSATIONS_TIMEOUT_MS = 8000;
router.get('/hr-assistant/whatsapp-all-conversations', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  const offset = parseInt(req.query.offset, 10) || 0;
  const limit = parseInt(req.query.limit, 10) || 30;
  try {
    const result = await withTimeout(
      whatsappAssistant.listAllWhatsappConversationsPage({ offset, limit, query: req.query.q }),
      WHATSAPP_ALL_CONVERSATIONS_TIMEOUT_MS, 'Conversations list read timed out'
    );
    // Point 3 (2026-11), direct instruction - "cached answers for
    // dashboard": only the FIRST page of an unfiltered (no search) load is
    // cached - that's the one real "open the page" case this is for; a
    // search query or a later scroll page falling back to an unrelated
    // cached page would be actively misleading, so those simply get the
    // existing empty-shell fallback on failure, unchanged.
    if (!req.query.q && offset === 0) cacheGoodDashboardResponse('whatsapp-all-conversations', result);
    res.json(result);
  } catch (err) {
    if (!req.query.q && offset === 0) {
      return res.json(staleDashboardResponseOr('whatsapp-all-conversations', { items: [], hasMore: false, total: 0 }, err));
    }
    res.json({ items: [], hasMore: false, total: 0, stale: true, error: err.message });
  }
});

// ---------------- SUBH Reminders (Phase 2) ----------------
// Same owner-only gate as every reminders-adjacent route above.
router.get('/hr-assistant/reminders', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const filter = ['all', 'everything', 'today', 'upcoming', 'completed', 'completedToday'].includes(req.query.filter) ? req.query.filter : 'today';
    const { items, counts } = await reminderService.listReminders(filter, new Date());
    res.json({ items, counts });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/hr-assistant/reminders', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const now = new Date();
    const { title, detail, date, time, priority, repeat, linkedChatId, linkedEmployeeId } = req.body || {};
    if (!title || !String(title).trim()) return res.status(400).json({ error: 'title is required' });
    let dueAt = null, hasTime = false;
    if (date) {
      const resolved = reminderService.resolveReminderDateTime(date, time || null, now);
      if (!resolved.ok) return res.status(400).json({ error: 'Could not resolve that date/time.' });
      dueAt = resolved.dueAt; hasTime = resolved.hasTime;
    }
    const record = reminderService.newReminder({
      title, detail, dueAt, hasTime, priority, repeat, source: 'manual',
      linkedChatId: linkedChatId || null, linkedEmployeeId: linkedEmployeeId || null, now
    });
    await reminderService.saveReminder(record);
    res.json({ ok: true, item: record });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Task 3a (2026-11) - bulk permanent delete ("Clear (N)" in selection
// mode). Registered BEFORE the generic /reminders/:id route just below,
// since Express would otherwise match "delete-many" as that route's
// :id param first (routes match in registration order).
router.post('/hr-assistant/reminders/delete-many', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const ids = Array.isArray(req.body && req.body.ids) ? req.body.ids.filter((id) => typeof id === 'string' && id) : [];
    if (!ids.length) return res.status(400).json({ error: 'ids is required' });
    await Promise.all(ids.map((id) => reminderService.deleteReminder(id)));
    res.json({ ok: true, deletedCount: ids.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/hr-assistant/reminders/:id', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const existing = await reminderService.getReminder(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Reminder not found.' });
    const now = new Date();
    const { title, detail, date, time, priority, repeat, linkedChatId, linkedEmployeeId } = req.body || {};
    if (title !== undefined) existing.title = title;
    if (detail !== undefined) existing.detail = detail;
    if (priority !== undefined) existing.priority = priority;
    if (repeat !== undefined) existing.repeat = repeat;
    if (linkedChatId !== undefined) existing.linkedChatId = linkedChatId;
    if (linkedEmployeeId !== undefined) existing.linkedEmployeeId = linkedEmployeeId;
    if (date !== undefined) {
      if (date === null) { existing.dueAt = null; existing.hasTime = false; }
      else {
        const resolved = reminderService.resolveReminderDateTime(date, time || null, now);
        if (!resolved.ok) return res.status(400).json({ error: 'Could not resolve that date/time.' });
        existing.dueAt = resolved.dueAt; existing.hasTime = resolved.hasTime;
      }
      existing.notifiedAt = null; // a changed due date/time can fire again
    }
    await reminderService.saveReminder(existing);
    res.json({ ok: true, item: existing });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// done/undo/cancel/snooze now each wrapped in try/catch (they weren't
// before) - saveReminder (called inside each of these) now THROWS on a
// real write failure instead of silently swallowing it, so without this
// wrapper the throw would reach Express' default handler instead of the
// clean {error} JSON postJsonOrThrow/runButtonAction expect.
router.post('/hr-assistant/reminders/:id/done', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const r = await reminderService.markDone(req.params.id, new Date());
    if (!r) return res.status(404).json({ error: 'Reminder not found.' });
    res.json({ ok: true, item: r });
  } catch (err) {
    res.status(500).json({ error: "Couldn't save - please retry." });
  }
});
router.post('/hr-assistant/reminders/:id/undo', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const r = await reminderService.undoDone(req.params.id);
    if (!r) return res.status(404).json({ error: 'Reminder not found.' });
    res.json({ ok: true, item: r });
  } catch (err) {
    res.status(500).json({ error: "Couldn't save - please retry." });
  }
});
router.post('/hr-assistant/reminders/:id/cancel', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const r = await reminderService.cancelReminder(req.params.id);
    if (!r) return res.status(404).json({ error: 'Reminder not found.' });
    res.json({ ok: true, item: r });
  } catch (err) {
    res.status(500).json({ error: "Couldn't save - please retry." });
  }
});
router.post('/hr-assistant/reminders/:id/snooze', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { minutes, until } = req.body || {};
    const now = new Date();
    let untilIso;
    if (until) untilIso = new Date(until).toISOString();
    else if (minutes) untilIso = new Date(now.getTime() + Number(minutes) * 60000).toISOString();
    else return res.status(400).json({ error: 'minutes or until is required' });
    const r = await reminderService.snoozeReminder(req.params.id, untilIso);
    if (!r) return res.status(404).json({ error: 'Reminder not found.' });
    res.json({ ok: true, item: r });
  } catch (err) {
    res.status(500).json({ error: "Couldn't save - please retry." });
  }
});

router.get('/hr-assistant/reminder-settings', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  res.json(await reminderService.getSettings());
});
router.post('/hr-assistant/reminder-settings', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { waOptIn, waNumber } = req.body || {};
    await reminderService.saveSettings({ waOptIn: Boolean(waOptIn), waNumber: waNumber || null });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: "Couldn't save - please retry." });
  }
});

// ---------------- SUBH Automated Tasks ----------------
// Lightweight employee list for the "Selected people" picker - name/dept/
// email/phone only (never aadhar/pan/bank/salary), same employeeService
// data every other HR feature already reads.
router.get('/hr-assistant/automations/employees', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { employees } = await employeeService.getEmployeeData();
    res.json({ items: employees.filter((e) => e.status !== 'INACTIVE').map((e) => ({ employeeId: e.employeeId, name: e.name, department: e.department, email: e.email, contactNumber: e.contactNumber })) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/hr-assistant/automations', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const items = await automationService.listRawAutomations();
    res.json({ items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/hr-assistant/automations/ask', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { text, sheetContext } = req.body || {};
    if (!text || !String(text).trim()) return res.status(400).json({ error: 'text is required' });
    const parsed = await automationService.parseAutomationAsk(String(text).trim(), sheetContext || null);
    const draft = await automationService.draftPlanFromParsed(parsed, new Date(), sheetContext || null);
    res.json(draft);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Real file name + EVERY tab's own headers and row count (direct
// instruction) - the owner picks a tab from this, and it's also what's
// handed to parseAutomationAsk as context so "the Addition sheet" means
// something real.
router.post('/hr-assistant/automations/load-sheet', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { sheetUrl } = req.body || {};
    const result = await automationService.loadSheetInfo(sheetUrl);
    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json(Object.assign({}, result, { sheetUrl }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// The REAL service account address to share a sheet with - shown as a
// hint next to the Google Sheet link field (direct instruction: never a
// placeholder).
router.get('/hr-assistant/automations/sheet-service-account', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  res.json({ email: sheetsAuth.getServiceAccountEmail() });
});

// Shared by the in-app Preview sheet AND the create/edit page's own live
// "N people match for the next run" line - same automationService.buildMessages
// call either way, so neither can ever show a different answer than what a
// real run would actually do.
router.post('/hr-assistant/automations/preview', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { plan, excludedKeys, schedule } = req.body || {};
    if (!plan) return res.status(400).json({ error: 'plan is required' });
    const now = new Date();
    // TASK 1 (2026-11) - rawNextRunAt is the UNADJUSTED value (today's
    // exact behaviour); runAt additionally advances past a Sunday/holiday
    // ONLY when schedule.skipToNextWorkingDay is set - same
    // raw-vs-skip-aware pair the Workflow preview route above already
    // returns, so Create Automated Task's own "Working day" box can show
    // "moved from X" only when something genuinely moved.
    const rawNextRunAt = automationService.computeNextRun(schedule, now);
    const runAt = await automationService.computeAutomationNextRun(schedule, now);
    const result = await automationService.buildMessages({ plan, excludedKeys: excludedKeys || [] }, runAt ? new Date(runAt) : now);
    res.json({ ...result, nextRunAt: runAt, rawNextRunAt });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/hr-assistant/automations', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const now = new Date();
    const { subject, originalAsk, plan, excludedKeys, schedule } = req.body || {};
    if (!subject || !String(subject).trim()) return res.status(400).json({ error: 'Task Subject is required.' });
    if (!plan || !schedule || !schedule.date || !schedule.time) return res.status(400).json({ error: 'A confirmed plan and schedule are required.' });
    const record = automationService.newAutomation({ subject: String(subject).trim(), originalAsk, plan, excludedKeys: excludedKeys || [], schedule, now, createdBy: req.hrUser.email });
    // Task 9d (2026-11) - Save's own re-check: the schedule may have
    // drifted to within 2 minutes of firing (or already passed) since it
    // was first put together - moved to the next valid occurrence here,
    // and the owner is told so via scheduleAdjustedTo (never silently).
    // TASK 1 (2026-11) - ensureAutomationNotTooSoon additionally respects
    // schedule.skipToNextWorkingDay (off/absent = byte-identical to
    // ensureNotTooSoon, see its own comment).
    const safeNextRunAt = await automationService.ensureAutomationNotTooSoon(schedule, now);
    const scheduleAdjustedTo = safeNextRunAt !== record.nextRunAt ? safeNextRunAt : null;
    record.nextRunAt = safeNextRunAt;
    await automationService.saveAutomation(record);
    res.json({ ok: true, item: record, scheduleAdjustedTo });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/hr-assistant/automations/:id', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const existing = await automationService.getAutomation(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Automated task not found.' });
    const now = new Date();
    const { subject, originalAsk, plan, excludedKeys, schedule } = req.body || {};
    if (subject !== undefined) existing.subject = subject;
    if (originalAsk !== undefined) existing.originalAsk = originalAsk;
    if (plan !== undefined) existing.plan = plan;
    if (excludedKeys !== undefined) existing.excludedKeys = excludedKeys;
    let scheduleAdjustedTo = null;
    if (schedule !== undefined) {
      existing.schedule = schedule;
      // Task 9d (2026-11) - same Save-time re-check as creation above.
      // TASK 1 (2026-11) - ensureAutomationNotTooSoon, same skip-aware
      // reasoning as the create route above.
      const rawNextRunAt = automationService.computeNextRun(schedule, now);
      existing.nextRunAt = await automationService.ensureAutomationNotTooSoon(schedule, now);
      scheduleAdjustedTo = existing.nextRunAt !== rawNextRunAt ? existing.nextRunAt : null;
      existing.pendingMissedRun = null;
      // Task 11 (2026-11) - editing a "Completed" (one-shot already run)
      // task with a new schedule that actually has a future run revives
      // it, rather than leaving it stuck showing Completed forever.
      if (existing.status === 'completed' && existing.nextRunAt) existing.status = 'active';
    }
    existing.updatedAt = now.toISOString();
    await automationService.saveAutomation(existing);
    res.json({ ok: true, item: existing, scheduleAdjustedTo });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/hr-assistant/automations/:id', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    await automationService.deleteAutomation(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// "Approve first run" only activates the task (direct instruction) - it
// never sends anything itself. The first real send happens exactly like
// every later one, naturally, when the scheduler finds nextRunAt due.
router.post('/hr-assistant/automations/:id/approve', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const a = await automationService.getAutomation(req.params.id);
    if (!a) return res.status(404).json({ error: 'Automated task not found.' });
    a.status = 'active';
    a.updatedAt = new Date().toISOString();
    await automationService.saveAutomation(a);
    res.json({ ok: true, item: a });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/automations/:id/pause', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const a = await automationService.getAutomation(req.params.id);
    if (!a) return res.status(404).json({ error: 'Automated task not found.' });
    a.status = 'paused';
    a.updatedAt = new Date().toISOString();
    await automationService.saveAutomation(a);
    res.json({ ok: true, item: a });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/automations/:id/resume', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const a = await automationService.getAutomation(req.params.id);
    if (!a) return res.status(404).json({ error: 'Automated task not found.' });
    const now = new Date();
    a.status = 'active';
    if (!a.nextRunAt || new Date(a.nextRunAt).getTime() < now.getTime()) a.nextRunAt = automationService.computeNextRun(a.schedule, now);
    a.updatedAt = now.toISOString();
    await automationService.saveAutomation(a);
    res.json({ ok: true, item: a });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/automations/:id/run-now', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await automationService.runAutomation(req.params.id, {}, new Date());
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/automations/:id/send-test', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const a = await automationService.getAutomation(req.params.id);
    if (!a) return res.status(404).json({ error: 'Automated task not found.' });
    // Live bug fix - the frontend never actually sent a `phone` field (no
    // UI for it exists), so every WhatsApp-mediator test send failed
    // every time with this check. The owner's own LOGIN email (shared/
    // role address) is never used to look this up - confirmed live that
    // it can legitimately be a DIFFERENT employee's own directory email,
    // not the owner's. The owner's own employee record is instead found
    // via employeeService.findOwnerEmployeeRecord(), which resolves the
    // owner's real, personally-distinguishing email first (the same
    // source of truth hrAccountCommands.js already uses) and only then
    // exact-matches it against the directory's own email column.
    // SUBH_OWNER_WHATSAPP_NUMBER remains available as an explicit
    // override for whenever that record has no contact number on file.
    let testTo = a.plan.mediator === 'mail' ? req.hrUser.email : process.env.SUBH_OWNER_WHATSAPP_NUMBER;
    if (!testTo && a.plan.mediator !== 'mail') {
      const ownerRecord = await employeeService.findOwnerEmployeeRecord().catch(() => null);
      testTo = ownerRecord && ownerRecord.contactNumber;
    }
    if (!testTo) return res.status(400).json({ error: a.plan.mediator === 'mail' ? 'No owner email on file.' : 'Could not find your own WhatsApp number - check your HR record has a contact number on file, or set SUBH_OWNER_WHATSAPP_NUMBER.' });
    const result = await automationService.runAutomation(req.params.id, { isTest: true, testTo }, new Date());
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/automations/:id/missed-run/send', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await automationService.resolveMissedRun(req.params.id, 'send', new Date());
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/automations/:id/missed-run/skip', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await automationService.resolveMissedRun(req.params.id, 'skip', new Date());
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---------------- SUBH Automate Workflow ----------------
// Mirrors every one of the Automated Tasks routes above, one-for-one
// (same owner gate, same error shapes, same "approve only activates,
// never sends" contract, same missed-run Send/Skip) - "Automated
// Workflows" is deliberately the SAME shape of feature with reply-
// handling added on top, never a second, differently-behaved system.
router.get('/hr-assistant/workflows', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const items = await workflowService.listRawWorkflows();
    res.json({ items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/hr-assistant/workflows/ask', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { text, sheetContext } = req.body || {};
    if (!text || !String(text).trim()) return res.status(400).json({ error: 'text is required' });
    // Closing the "Ask SUBH can't pick a Drive template by name" gap
    // (2026-11, direct instruction): fetch the real template list (4
    // built-ins + whatever's actually in the SUBH Letter Templates Drive
    // folder) ONCE and feed it to both the NLU tool and its own
    // validation, so a plain-language mention of a Drive template's name
    // resolves to that exact template - never guessed. Best-effort: if
    // Drive is briefly unreachable, falls back to just the 4 built-ins
    // rather than failing the whole ask.
    const templateOptions = await driveTemplatesService.listAllLetterTemplates().catch(() => []);
    const parsed = await workflowService.parseWorkflowAsk(String(text).trim(), sheetContext || null, templateOptions);
    const draft = await workflowService.draftWorkflowPlanFromParsed(parsed, new Date(), sheetContext || null, templateOptions);
    res.json(draft);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Sheet loading/service-account address are IDENTICAL to Automated
// Tasks' own (same Google service account, same read-only client) -
// reused directly rather than duplicated.
router.post('/hr-assistant/workflows/load-sheet', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { sheetUrl } = req.body || {};
    const result = await automationService.loadSheetInfo(sheetUrl);
    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json(Object.assign({}, result, { sheetUrl }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.get('/hr-assistant/workflows/sheet-service-account', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  res.json({ email: sheetsAuth.getServiceAccountEmail() });
});

// Shared by the in-app Preview sheet AND the create/edit page's own live
// "N people match for the next run" line - same workflowService.buildWorkflowMessages
// call either way, so neither can ever show a different answer than what a
// real run would actually do.
router.post('/hr-assistant/workflows/preview', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { plan, excludedKeys, schedule } = req.body || {};
    if (!plan) return res.status(400).json({ error: 'plan is required' });
    const now = new Date();
    // PHASE 3 (2026-11) - rawNextRunAt is the UNADJUSTED value (today's
    // exact behaviour); runAt additionally advances past a Sunday/
    // holiday ONLY when schedule.skipToNextWorkingDay is set, so the
    // Create Workflow page's new Schedule green box can show "moved from
    // X" only when something genuinely moved. followUpExample is the
    // "Smarter follow-ups" live example, computed from the CURRENT
    // (possibly unsaved) plan.followUp - same real holiday data the
    // engine itself will use, never a static string.
    const rawNextRunAt = automationService.computeNextRun(schedule, now);
    const runAt = await workflowService.computeWorkflowNextRun(schedule, now);
    const [result, followUpExample] = await Promise.all([
      workflowService.buildWorkflowMessages({ plan, excludedKeys: excludedKeys || [] }, runAt ? new Date(runAt) : now),
      workflowService.buildFollowUpLiveExample(plan.followUp, now)
    ]);
    res.json({ ...result, nextRunAt: runAt, rawNextRunAt, followUpExample });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Task 20 (2026-11) LIVE BUG FIX, direct instruction - real PDF for
// "Preview a document" (previously just a placeholder text string). Works
// from the in-progress plan alone, never requires the workflow to be
// saved first - see previewWorkflowDocument's own comment for the real-
// match-vs-sample-record fallback.
router.post('/hr-assistant/workflows/preview-document', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { plan } = req.body || {};
    if (!plan) return res.status(400).json({ error: 'plan is required' });
    const result = await workflowService.previewWorkflowDocument(plan, new Date());
    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json({ ok: true, pdfBase64: result.buffer.toString('base64'), filename: result.filename, usedSample: result.usedSample });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/hr-assistant/workflows', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const now = new Date();
    const { subject, originalAsk, plan, excludedKeys, schedule } = req.body || {};
    if (!subject || !String(subject).trim()) return res.status(400).json({ error: 'Workflow Subject is required.' });
    if (!plan || !schedule || !schedule.date || !schedule.time) return res.status(400).json({ error: 'A confirmed plan and schedule are required.' });
    if (!plan.rules || !plan.rules.length) return res.status(400).json({ error: 'Add at least one reply rule.' });
    // PHASE 6 (2026-11) - hard 2-level cap for "Next stage", enforced
    // server-side regardless of what the UI sent.
    plan.rules = workflowService.sanitizeWorkflowRules(plan.rules);
    const record = workflowService.newWorkflow({ subject: String(subject).trim(), originalAsk, plan, excludedKeys: excludedKeys || [], schedule, now, createdBy: req.hrUser.email });
    // PHASE 3 (2026-11) - workflowService.ensureWorkflowNotTooSoon mirrors
    // automationService.ensureNotTooSoon byte-for-byte whenever
    // schedule.skipToNextWorkingDay is off (today's default for every
    // workflow), and additionally advances past a Sunday/holiday when
    // it's on.
    const safeNextRunAt = await workflowService.ensureWorkflowNotTooSoon(schedule, now);
    const scheduleAdjustedTo = safeNextRunAt !== record.nextRunAt ? safeNextRunAt : null;
    record.nextRunAt = safeNextRunAt;
    await workflowService.saveWorkflow(record);
    res.json({ ok: true, item: record, scheduleAdjustedTo });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/hr-assistant/workflows/:id', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const existing = await workflowService.getWorkflow(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Workflow not found.' });
    const now = new Date();
    const { subject, originalAsk, plan, excludedKeys, schedule } = req.body || {};
    if (subject !== undefined) existing.subject = subject;
    if (originalAsk !== undefined) existing.originalAsk = originalAsk;
    if (plan !== undefined) {
      // PHASE 6 (2026-11) - hard 2-level cap for "Next stage", enforced
      // server-side regardless of what the UI sent.
      if (plan.rules) plan.rules = workflowService.sanitizeWorkflowRules(plan.rules);
      existing.plan = plan;
    }
    if (excludedKeys !== undefined) existing.excludedKeys = excludedKeys;
    let scheduleAdjustedTo = null;
    if (schedule !== undefined) {
      existing.schedule = schedule;
      const rawNextRunAt = automationService.computeNextRun(schedule, now);
      existing.nextRunAt = await workflowService.ensureWorkflowNotTooSoon(schedule, now);
      scheduleAdjustedTo = existing.nextRunAt !== rawNextRunAt ? existing.nextRunAt : null;
      existing.pendingMissedRun = null;
      // Task 11 (2026-11) - same revive-on-reschedule as Automated Tasks.
      if (existing.status === 'completed' && existing.nextRunAt) existing.status = 'active';
    }
    existing.updatedAt = now.toISOString();
    await workflowService.saveWorkflow(existing);
    res.json({ ok: true, item: existing, scheduleAdjustedTo });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/hr-assistant/workflows/:id', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    await workflowService.deleteWorkflow(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// "Approve first run" only activates the workflow (same contract as
// Automated Tasks) - it never sends anything itself. The first real send
// happens exactly like every later one, naturally, when the scheduler
// finds nextRunAt due.
router.post('/hr-assistant/workflows/:id/approve', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const w = await workflowService.getWorkflow(req.params.id);
    if (!w) return res.status(404).json({ error: 'Workflow not found.' });
    w.status = 'active';
    w.updatedAt = new Date().toISOString();
    await workflowService.saveWorkflow(w);
    res.json({ ok: true, item: w });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/workflows/:id/pause', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const w = await workflowService.getWorkflow(req.params.id);
    if (!w) return res.status(404).json({ error: 'Workflow not found.' });
    w.status = 'paused';
    w.updatedAt = new Date().toISOString();
    await workflowService.saveWorkflow(w);
    res.json({ ok: true, item: w });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/workflows/:id/resume', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const w = await workflowService.getWorkflow(req.params.id);
    if (!w) return res.status(404).json({ error: 'Workflow not found.' });
    const now = new Date();
    w.status = 'active';
    if (!w.nextRunAt || new Date(w.nextRunAt).getTime() < now.getTime()) w.nextRunAt = automationService.computeNextRun(w.schedule, now);
    w.updatedAt = now.toISOString();
    await workflowService.saveWorkflow(w);
    res.json({ ok: true, item: w });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/workflows/:id/run-now', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await workflowService.runWorkflow(req.params.id, {}, new Date());
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/workflows/:id/send-test', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const w = await workflowService.getWorkflow(req.params.id);
    if (!w) return res.status(404).json({ error: 'Workflow not found.' });
    // Same owner-identity resolution as Automated Tasks' own send-test -
    // see that route's own comment for why the login email is never
    // trusted for a WhatsApp test send.
    let testTo = w.plan.mediator === 'mail' ? req.hrUser.email : process.env.SUBH_OWNER_WHATSAPP_NUMBER;
    if (!testTo && w.plan.mediator !== 'mail') {
      const ownerRecord = await employeeService.findOwnerEmployeeRecord().catch(() => null);
      testTo = ownerRecord && ownerRecord.contactNumber;
    }
    if (!testTo) return res.status(400).json({ error: w.plan.mediator === 'mail' ? 'No owner email on file.' : 'Could not find your own WhatsApp number - check your HR record has a contact number on file, or set SUBH_OWNER_WHATSAPP_NUMBER.' });
    const result = await workflowService.runWorkflow(req.params.id, { isTest: true, testTo }, new Date());
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/workflows/:id/missed-run/send', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await workflowService.resolveMissedRun(req.params.id, 'send', new Date());
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/workflows/:id/missed-run/skip', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await workflowService.resolveMissedRun(req.params.id, 'skip', new Date());
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
// Progress board - lists every run for a workflow (newest first) and the
// one it should open to by default (the latest).
router.get('/hr-assistant/workflows/:id/runs', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const items = await workflowService.listRuns(req.params.id);
    res.json({ items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.get('/hr-assistant/workflows/:id/runs/:runId', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const run = await workflowService.getRun(req.params.id, req.params.runId);
    if (!run) return res.status(404).json({ error: 'Run not found.' });
    res.json({ item: run });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Per-record progress-board actions - every one of these drives the SAME
// state machine the automatic follow-up/reply-reading jobs also drive
// (see workflowService.js's own withRecord), never a second copy of the
// logic. `key` is the record's own stable row/sheet key, exactly as
// returned in a run's records list.
router.post('/hr-assistant/workflows/:id/runs/:runId/records/:key/stop', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await workflowService.stopWorkflowRecord(req.params.id, req.params.runId, req.params.key);
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  } catch (err) { res.status(500).json({ error: err.message }); }
});
router.post('/hr-assistant/workflows/:id/runs/:runId/records/:key/mark-done', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await workflowService.markWorkflowRecordDone(req.params.id, req.params.runId, req.params.key);
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  } catch (err) { res.status(500).json({ error: err.message }); }
});
router.post('/hr-assistant/workflows/:id/runs/:runId/records/:key/remind', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await workflowService.remindWorkflowRecordNow(req.params.id, req.params.runId, req.params.key);
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  } catch (err) { res.status(500).json({ error: err.message }); }
});
router.post('/hr-assistant/workflows/:id/runs/:runId/records/:key/approve-send', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await workflowService.approveSendWorkflowRecord(req.params.id, req.params.runId, req.params.key);
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  } catch (err) { res.status(500).json({ error: err.message }); }
});
router.post('/hr-assistant/workflows/:id/runs/:runId/records/:key/decline', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await workflowService.declineWorkflowRecordApproval(req.params.id, req.params.runId, req.params.key);
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  } catch (err) { res.status(500).json({ error: err.message }); }
});
router.post('/hr-assistant/workflows/:id/runs/:runId/records/:key/resolve-unclear', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { ruleIndex } = req.body || {};
    if (typeof ruleIndex !== 'number') return res.status(400).json({ error: 'ruleIndex is required.' });
    const result = await workflowService.resolveUnclearWorkflowRecord(req.params.id, req.params.runId, req.params.key, ruleIndex);
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// PHASE 6 (2026-11) - the SAME 6 actions above, for a record's own STAGE
// (rec.stage, "Next stage" / "their reply") instead of the parent - never
// the same endpoint, since a record can have BOTH a stuck parent AND a
// stuck stage needing a DIFFERENT action at the same time.
router.post('/hr-assistant/workflows/:id/runs/:runId/records/:key/stage-stop', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await workflowService.stopWorkflowStage(req.params.id, req.params.runId, req.params.key);
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  } catch (err) { res.status(500).json({ error: err.message }); }
});
router.post('/hr-assistant/workflows/:id/runs/:runId/records/:key/stage-mark-done', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await workflowService.markWorkflowStageDone(req.params.id, req.params.runId, req.params.key);
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  } catch (err) { res.status(500).json({ error: err.message }); }
});
router.post('/hr-assistant/workflows/:id/runs/:runId/records/:key/stage-remind', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await workflowService.remindWorkflowStageNow(req.params.id, req.params.runId, req.params.key);
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  } catch (err) { res.status(500).json({ error: err.message }); }
});
router.post('/hr-assistant/workflows/:id/runs/:runId/records/:key/stage-approve-send', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await workflowService.approveSendWorkflowStage(req.params.id, req.params.runId, req.params.key);
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  } catch (err) { res.status(500).json({ error: err.message }); }
});
router.post('/hr-assistant/workflows/:id/runs/:runId/records/:key/stage-decline', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await workflowService.declineWorkflowStageApproval(req.params.id, req.params.runId, req.params.key);
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  } catch (err) { res.status(500).json({ error: err.message }); }
});
router.post('/hr-assistant/workflows/:id/runs/:runId/records/:key/stage-resolve-unclear', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { ruleIndex } = req.body || {};
    if (typeof ruleIndex !== 'number') return res.status(400).json({ error: 'ruleIndex is required.' });
    const result = await workflowService.resolveUnclearWorkflowStage(req.params.id, req.params.runId, req.params.key, ruleIndex);
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/hr-assistant/whatsapp-conversation/:chatId', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const convo = await whatsappAssistant.getWhatsappConversation(req.params.chatId);
    res.json(convo);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Task 4 (2026-11) - infinite-scroll-UP pagination: the conversation page's
// own initial load (above) already shows the latest messages; this is
// "load the next batch of OLDER ones", fired as the owner scrolls toward
// the top of the thread. offset 0 here is the SAME latest page the
// initial load already rendered - callers pass offset=CONVO_PAGE_SIZE for
// the first "older" batch, then keep adding however many they've already
// loaded.
router.get('/hr-assistant/whatsapp-conversation/:chatId/older', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const offset = parseInt(req.query.offset, 10) || 0;
    const limit = parseInt(req.query.limit, 10) || 30;
    const result = await whatsappAssistant.getOlderConversationMessages({ chatId: req.params.chatId, offset, limit });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Resend button (2026-11, direct instruction - "Resend button... already
// agreed") - for a bubble already shown as "Not delivered" (outcome
// send_failed/not_delivered) in the conversation UI. This is a direct,
// manual resend of the EXACT text already shown on that bubble - never
// re-runs any decision, never re-classifies, never asks the model for
// anything new - the owner has already read the text and just wants it
// to actually go out. Goes through the SAME confirmOrRecoverSend
// auto-recovery/evidence-log pipeline as every other real send, so a
// manual resend gets exactly the same delivery guarantee as an automatic
// one.
router.post('/hr-assistant/whatsapp-resend', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { chatId, text, name } = req.body || {};
    if (!chatId || !text) return res.status(400).json({ error: 'chatId and text are required.' });
    const sendResult = await whatsappAssistant.sendWhatsAppChunked(chatId, text);
    const sentAt = Date.now();
    if (sendResult.ok) {
      await whatsappAssistant.logInboxEvent({ chatId, name: name || chatId, isGroup: false, messageSummary: text.slice(0, 160), aCase: 'manual_resend', sentText: text, outcome: 'sent', sentAt, gatewayMessageId: sendResult.gatewayMessageId || null });
      whatsappAssistant.confirmOrRecoverSend({ chatId, name: name || chatId, replyText: text, sentAt, gatewayMessageId: sendResult.gatewayMessageId, httpStatus: sendResult.httpStatus }).catch(() => {});
      return res.json({ ok: true });
    }
    await whatsappAssistant.logInboxEvent({ chatId, name: name || chatId, isGroup: false, messageSummary: text.slice(0, 160), aCase: 'manual_resend', sentText: text, outcome: 'not_delivered', sentAt });
    res.json({ ok: false, error: sendResult.error || 'Could not send.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delivery log (Pass 2, direct instruction) - list + badge count, owner
// only, reading straight from the evidence log Pass 1 already writes.
// LIVE INCIDENT (2026-11, direct instruction) - same "never hang, always
// valid JSON within a few seconds" fix as the AI usage route above. This
// route's own bottom-of-page infinite-scroll spinner used to have no way
// to know the difference between "still loading" and "the request died"
// - a timed-out/errored read now comes back fast with hasMore:false and
// stale:true so the frontend can show a Retry instead of spinning
// forever (see hrAssistant.js's own loadDeliveryLogPage fix).
const DELIVERY_LOG_TIMEOUT_MS = 6000;
router.get('/hr-assistant/delivery-log', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  const filter = ['not_delivered', 'retried'].includes(req.query.filter) ? req.query.filter : 'all';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : undefined;
  const offset = parseInt(req.query.offset, 10) || 0;
  const limit = Math.min(parseInt(req.query.limit, 10) || 20, 100);
  // Point 3 (2026-11), direct instruction - "cached answers for
  // dashboard": cached per filter+date (the real dimensions the owner
  // actually switches between), first page only, same reasoning as the
  // Conversations list above.
  const cacheKey = 'delivery-log:' + filter + ':' + (date || 'all');
  try {
    const result = await withTimeout(whatsappAssistant.queryDeliveryEvidence({ filter, date, offset, limit }), DELIVERY_LOG_TIMEOUT_MS, 'Delivery log read timed out');
    if (offset === 0) cacheGoodDashboardResponse(cacheKey, result);
    res.json(result);
  } catch (err) {
    if (offset === 0) {
      return res.json(staleDashboardResponseOr(cacheKey, { items: [], hasMore: false, total: 0, stats: { deliveredCount: 0, notDeliveredCount: 0 } }, err));
    }
    res.json({ items: [], hasMore: false, total: 0, stats: { deliveredCount: 0, notDeliveredCount: 0 }, stale: true, error: err.message });
  }
});
// HR reports Phase 5 (2026-11-24, direct instruction) - "Reports sent
// log": a plain, owner-only read of hrReportService's own durable send
// log (most recent first) - same gate pattern as every other owner-only
// route in this file.
router.get('/hr-assistant/reports-sent-log', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const limit = Number(req.query.limit) || 50;
    const items = await hrReportService.listReportsSentLog(limit);
    res.json({ items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.get('/hr-assistant/delivery-log/badge', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.json({ notDeliveredToday: 0 });
  try {
    const count = await withTimeout(whatsappAssistant.countNotDeliveredToday(), DELIVERY_LOG_TIMEOUT_MS, 'Delivery log badge timed out');
    res.json({ notDeliveredToday: count });
  } catch (err) {
    res.json({ notDeliveredToday: 0 });
  }
});
// Export for IT (point 4) - CSV built by hand (no CSV library used
// anywhere else in this codebase, and the fields here are simple enough
// not to need one - commas/quotes in message text are escaped per the
// standard RFC 4180 double-quote rule); PDF reuses buildTablePdfBuffer,
// same convention as every other report export in this file.
function csvEscape(value) {
  const s = String(value === undefined || value === null ? '' : value);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
router.post('/hr-assistant/delivery-log/export', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { dateFrom, dateTo, format } = req.body || {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
      return res.status(400).json({ error: 'dateFrom and dateTo (YYYY-MM-DD) are required.' });
    }
    if (format !== 'csv' && format !== 'pdf') return res.status(400).json({ error: 'format must be "csv" or "pdf".' });
    const rows = await whatsappAssistant.listDeliveryEvidenceForExport(dateFrom, dateTo);
    const rangeLabel = dateFrom === dateTo ? dateFrom : dateFrom + '_to_' + dateTo;
    if (format === 'csv') {
      const columns = ['Time', 'Contact Name', 'Number', 'Message (first 100 chars)', 'Status', 'Gateway HTTP Status', 'Gateway Message ID', 'Feed Confirmed', 'Retry Count', 'Retry Times'];
      const lines = [columns.join(',')].concat(rows.map((r) => [r.time, r.name, r.chatId, r.text, r.status, r.httpStatus, r.gatewayMessageId, r.confirmed, r.retryCount, r.retryTimes].map(csvEscape).join(',')));
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="Delivery_Log_' + rangeLabel + '.csv"');
      return res.send(lines.join('\r\n'));
    }
    const pdfBuffer = await buildTablePdfBuffer({
      title: 'WhatsApp Delivery Log',
      subtitle: rangeLabel.replace(/_to_/, ' to ') + ' · ' + rows.length + ' message' + (rows.length === 1 ? '' : 's') + ' · Generated ' +
        new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
      columns: ['Time', 'Contact', 'Number', 'Message', 'Status', 'HTTP', 'Gateway ID', 'Confirmed', 'Retries'],
      rows: rows.length
        ? rows.map((r) => [r.time, r.name, r.chatId, r.text, r.status, String(r.httpStatus || '—'), r.gatewayMessageId || '—', r.confirmed, String(r.retryCount)])
        : [['No messages in this date range', '', '', '', '', '', '', '', '']],
      landscape: true
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="Delivery_Log_' + rangeLabel + '.pdf"');
    res.send(pdfBuffer);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
// LIVE INCIDENT (2026-11, direct instruction) - "correct today's
// wrongly-marked entries if possible." Owner-triggered (never automatic -
// this re-checks the real gateway feed, which is only worth paying for
// when the owner actually wants it) from a button on the Delivery log
// page itself.
router.post('/hr-assistant/delivery-log/reconcile-today', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await whatsappAssistant.reconcileTodaysDeliveryEvidence();
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/hr-assistant/whatsapp-approval', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { id, action, editInstruction, selectedIndex, editedText } = req.body || {};
    if (!id || (action !== 'approve' && action !== 'reject')) {
      return res.status(400).json({ error: 'id and action ("approve" or "reject") are required' });
    }
    const approval = await whatsappAssistant.resolveApprovalById(id);
    if (!approval) return res.status(404).json({ error: 'That approval is no longer pending (already resolved?).' });
    // selectedIndex only matters for a grouped multi-candidate approval
    // (see queueMultiCandidateContactApproval) - which candidate's own
    // field actually gets sent; ignored otherwise.
    const reply = action === 'reject'
      ? await whatsappAssistant.executeApprovalReject(approval)
      : await whatsappAssistant.executeApprovalSend(approval, editInstruction || null, Number.isInteger(selectedIndex) ? selectedIndex : null, editedText || null);
    res.json({ ok: true, reply });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Owner's decision on a manager's unclear reply to an HR confirmation
// (item 9's "Confirmed / Not confirmed / Ask again" card) - mirrors the
// whatsapp-approval route's own shape exactly.
router.post('/hr-assistant/whatsapp-hr-confirmation-resolve', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { id, decision } = req.body || {};
    if (!id || !['confirmed', 'declined', 'ask_again'].includes(decision)) {
      return res.status(400).json({ error: 'id and decision ("confirmed", "declined" or "ask_again") are required' });
    }
    const result = await whatsappAssistant.resolveAmbiguousHrConfirmation(id, decision);
    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Task 2 (2026-10-28) - the sender said something was approved/instructed
// but, even after 2 re-asks, couldn't say by whom (see
// handleUnclearFlowReply's own comment) - the owner types the real name in
// here, which reuses the exact resolution path a sender's own answer
// would have gone through.
router.post('/hr-assistant/hr-note-escalations/:id/resolve', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { personName, hint } = req.body || {};
    if (!personName) return res.status(400).json({ error: 'personName is required' });
    const result = await whatsappAssistant.resolveHrNoteEscalation(req.params.id, personName, hint);
    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/hr-note-escalations/:id/dismiss', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    await whatsappAssistant.dismissHrNoteEscalation(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
// UI fix (2026-12), direct instruction, point 5 - the Action-needed card
// for a send the frequency breaker paused, or one held back because
// neither KV nor the local fallback could durably record it first.
router.post('/hr-assistant/blocked-sends/:id/send-anyway', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await whatsappAssistant.sendBlockedSendAnyway(req.params.id);
    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/blocked-sends/:id/dismiss', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await whatsappAssistant.dismissBlockedSend(req.params.id);
    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
// Part A phase 2 - Action-needed card for a Restricted-tier refusal or an
// unmatched-number data-request refusal (see RESTRICTED_FIELD_BLOCK_REPLY/
// UNMATCHED_SENDER_DATA_REPLY in whatsappAssistant.js) - never actionable,
// just acknowledges it was seen, same shape as every other dismiss route
// in this section.
router.post('/hr-assistant/data-access-notices/:id/dismiss', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    await whatsappAssistant.dismissDataAccessNotice(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
// System health alert (2026-11, direct instruction) - the one Action-
// needed card systemHealthMonitor.js's 2-minute check raises; dismissing
// it just clears the current slot (the SAME function the monitor itself
// calls once everything passes again) - never actionable beyond that.
router.post('/hr-assistant/system-health-alert/dismiss', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    await whatsappAssistant.clearSystemHealthAlert();
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
// AI fallback alert (2026-11, direct instruction) - dismissing just
// clears the current slot, same convention as the system health alert
// dismiss right above (whatsappAssistant.js's own comment explains why a
// single overwritten slot is enough).
router.post('/hr-assistant/ai-fallback-alert/dismiss', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    await whatsappAssistant.clearAiFallbackAlert();
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
// Alerts history overhaul (2026-12), commit 6, direct instruction - shared
// by the System health card's own "N active alert(s)" line/Data & backups
// tile badge (computeAlertsSummary, cheap - one KV read) and the side
// sheet's full list (the dedicated history route below, only fetched when
// that sheet actually opens). "This week" = startedAt within the last 7
// days, regardless of active/recovered - "primaryActive" is the LONGEST-
// RUNNING still-active incident (the one most worth naming in a single
// line when several are active at once).
async function computeAlertsSummary() {
  const history = await systemHealthMonitor.listHealthAlertsHistory().catch(() => []);
  const now = Date.now();
  const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
  const activeEntries = history.filter((e) => !e.endedAt);
  const thisWeekCount = history.filter((e) => (e.startedAt || 0) >= weekAgo).length;
  const primaryActive = activeEntries.reduce((oldest, e) => (!oldest || (e.startedAt || 0) < (oldest.startedAt || 0) ? e : oldest), null);
  return {
    activeCount: activeEntries.length,
    thisWeekCount,
    primaryActive: primaryActive ? { label: primaryActive.label, startedAt: primaryActive.startedAt, side: primaryActive.side } : null
  };
}
// System health metrics card (2026-11, direct instruction - "Alcove
// Deploy has no CPU/memory/restart graphs... show them on a small
// System health card so I can see them on my phone"). A pure in-memory
// read of whatever systemHealthMonitor.js's own once-a-minute sampler
// last recorded (see its own comment) - never triggers a fresh KV/
// gateway check itself, so viewing this card can never add to the load
// it's there to help diagnose.
router.get('/hr-assistant/system-health', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  // LIVE INCIDENT (2026-11, direct instruction) - "Is the process
  // restarting?... show last start time on the System health card" /
  // "show each job's last successful run on the System health card" -
  // processStart is a real KV read (durable, survives the restart it's
  // counting); jobHeartbeats is a pure in-memory read of whatever this
  // SAME process's own maintenance tick last recorded (see
  // whatsappPollScheduler.js's own runMaintenanceJob) - neither one
  // triggers a fresh check itself, same "viewing this card never adds to
  // the load it's there to help diagnose" rule the metrics sampler above
  // already follows.
  const processStart = await whatsappAssistant.getProcessStartInfo().catch(() => null);
  // CRASH LOOP (2026-11-23), direct instruction - "show the last 5
  // restarts with time, reason and uptime-before-death." Own independent
  // try/catch, same "one failing section can never blank the rest" rule
  // as gatewayV1Diagnostics below.
  const recentShutdowns = await whatsappAssistant.listRecentShutdowns(5).catch(() => []);
  // LIVE INCIDENT (2026-11-24), direct instruction - "log, per skipped
  // message, the reason (masked number + reason) so it's visible on the
  // System health card." Own independent try/catch, same posture as
  // every other diagnostic read on this route.
  const recentPollSkips = await whatsappAssistant.listRecentPollSkips(10).catch(() => []);
  // New WhatsApp gateway (2026-11, direct instruction, Commit 3) - a true
  // no-op object when WHATSAPP_GATEWAY isn't "new" (gatewaySession stays
  // null, webhookRegistered stays false), same "viewing the card never
  // adds load" rule as everything else on this route: gatewaySession is
  // whatever runHealthCheck's own 2-minute tick last found (never a fresh
  // gateway call from this route), and the webhook registration read is a
  // single local Redis GET, not a call to the gateway itself.
  const webhookRegistration = await require('./whatsappGatewayV1Receive').getStoredWebhookRegistration().catch(() => null);
  // LIVE INCIDENT (2026-11-23, direct instruction) - "Gateway diagnostics"
  // block. Deliberately its OWN try/catch, completely independent of
  // everything above - a failure gathering this must never blank out the
  // metrics/processStart/jobHeartbeats that already worked before this
  // was added (getGatewayDiagnostics itself is already all-best-effort
  // internally, but this is a second, outer safety net in case the
  // module itself fails to load).
  let gatewayV1Diagnostics = null;
  try { gatewayV1Diagnostics = await require('./whatsappGatewayV1Receive').getGatewayDiagnostics(); }
  catch (err) { gatewayV1Diagnostics = { error: err.message }; }
  // HARDENING (2026-11-24), direct instruction, point 1 (webhook
  // durability) - a dead letter is a webhook event whose processing
  // failed every retry attempt; visible here, with a Retry action below,
  // same independent-try/catch posture as every other section.
  const webhookDeadLetters = await require('./whatsappGatewayV1Receive').listWebhookDeadLetters(20).catch(() => []);
  const gatewayV1Info = {
    session: systemHealthMonitor.getLatestGatewayV1Session(),
    webhookRegistered: Boolean(webhookRegistration),
    webhookUrl: webhookRegistration ? webhookRegistration.url : null,
    diagnostics: gatewayV1Diagnostics
  };
  // HARDENING (2026-11-25, direct instruction), Part B item 4c - "count
  // our KV commands per minute and measure latency per command type."
  // Pure in-memory read (kvInstrumentation.js's own rolling stats,
  // already being filled by real traffic as it happens) - same "viewing
  // the card never adds load" rule as everything else on this route.
  let kvCommandStats = [];
  try { kvCommandStats = require('./kvInstrumentation').getKvCommandStats(); } catch (err) { kvCommandStats = []; }
  // UI fix (2026-11), direct instruction - "Incoming pipeline: OK/STUCK at
  // <stage>" for the Data & Backups page's new compact card. Same
  // "viewing the card never adds load" rule as everything else on this
  // route - getIncomingPipelineStatus() is a pure in-memory read of
  // whatever runHealthCheck's own 2-minute tick last found, never a fresh
  // check of its own.
  let incomingPipeline = { ok: null, stage: null, error: null, sampleAt: null };
  try { incomingPipeline = systemHealthMonitor.getIncomingPipelineStatus(); } catch (err) { /* best effort */ }
  const alertsSummary = await computeAlertsSummary().catch(() => ({ activeCount: 0, thisWeekCount: 0, primaryActive: null }));
  res.json({ metrics: systemHealthMonitor.getLatestMetrics(), processStart, recentShutdowns, recentPollSkips, jobHeartbeats: whatsappPollScheduler.getJobHeartbeats(), gatewayV1: gatewayV1Info, webhookDeadLetters, kvCommandStats, incomingPipeline, alertsSummary });
});
// Alerts history overhaul (2026-12), commit 6, direct instruction - the
// lightweight summary alone (no processStart/shutdowns/diagnostics), for
// the Data & backups tile badge when the SUBH Settings tile list opens -
// the Data & backups page itself may never have been visited, so this
// can't just reuse the heavier route above's own cached payload.
router.get('/hr-assistant/system-health-alerts-summary', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.json({ activeCount: 0, thisWeekCount: 0, primaryActive: null });
  try {
    res.json(await computeAlertsSummary());
  } catch (err) {
    res.json({ activeCount: 0, thisWeekCount: 0, primaryActive: null, error: err.message });
  }
});
// Alerts history overhaul (2026-12), commit 6, direct instruction - the
// full list (up to 200 entries, 90 days) for the side sheet. Filtering
// (All/Active/Sent to IT) happens client-side against this one fetch,
// same "cheap enough to just send it all" choice every other short list
// in this app already makes (e.g. the reminders list's own filter chips).
router.get('/hr-assistant/system-health-alerts-history', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.json({ items: [] });
  try {
    const items = await systemHealthMonitor.listHealthAlertsHistory();
    res.json({ items });
  } catch (err) {
    res.json({ items: [], error: err.message });
  }
});
// UI fix (2026-12), direct instruction, item 4 - the gateway status pill
// on the Important WhatsApp page. Read-only, never triggers a fresh
// gateway call of its own (same "viewing never adds load" rule as the
// system-health route above) - same owner-only gate as every other
// SUBH Assistant route, with a neutral/empty fallback for a non-owner
// viewer rather than a hard 403, matching communications-summary's own
// graceful-degradation convention for this same page.
router.get('/hr-assistant/gateway-status', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) {
    return res.json({ severity: null, note: null, sinceMs: null, recentlyRecovered: false, recoveredAt: null, gatewayMode: null });
  }
  try {
    const status = await systemHealthMonitor.getGatewayPillStatus();
    res.json(status);
  } catch (err) {
    res.json({ severity: null, note: null, sinceMs: null, recentlyRecovered: false, recoveredAt: null, gatewayMode: null, error: err.message });
  }
});
// HARDENING (2026-11-24), direct instruction, point 1 - manual retry for
// one dead-letter entry (identified by its position in the list the GET
// route above just returned) - re-attempts it immediately; on a further
// failure it goes back into the normal bounded retry queue rather than
// sitting dead just because one manual attempt also failed.
router.post('/hr-assistant/webhook-dead-letters/:index/retry', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const index = Number(req.params.index);
    if (!Number.isInteger(index) || index < 0) return res.status(400).json({ error: 'Invalid index.' });
    const result = await require('./whatsappGatewayV1Receive').retryDeadLetter(index);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Part B phase 3 (2026-11, direct instruction), LIVE BUG FIX (2026-11) -
// the first real test of WhatsApp DOCUMENT sending (not just text): a
// small, fixed PDF to the OWNER'S OWN registered WhatsApp number, never
// anyone else. This used to be ONE synchronous route awaiting the whole
// gateway upload (+ its own one retry) before responding - up to ~62s -
// which started failing live with a browser-side "Failed to fetch" (no
// response reached the browser at all, something in the real network path
// between the browser and this app cut the connection before the server
// finished). Split into start+status, same background-job pattern
// fullStoreBackupService.js already uses for the exact same class of bug
// (see whatsappDocTestJob.js's own comment) - the route returns almost
// immediately with a job id; the owner's own button polls the status
// route until done/failed. Resolution order for "the owner's own WhatsApp
// number" (done inside startSendTestDocumentJob, fast - a genuine setup
// problem surfaces as a normal 400 right away, never silently lost in the
// background) mirrors the existing automation send-test route exactly:
// SUBH_OWNER_WHATSAPP_NUMBER (explicit override) first, then the owner's
// own real employee record's contact number. Receiving files
// (handleIncomingMedia) is a completely separate, untouched flow.
router.post('/hr-assistant/whatsapp/send-test-document/start', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await whatsappDocTestJob.startSendTestDocumentJob();
    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json({ jobId: result.jobId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.get('/hr-assistant/whatsapp/send-test-document/status/:jobId', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const job = await whatsappDocTestJob.getJob(req.params.jobId);
    if (!job) return res.status(404).json({ error: 'No job found with that id (it may have expired).' });
    res.json(job);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Task 16/18 (2026-11) - Action-needed card for a message auto-recovery
// (see recoverStuckIncomingMessages) could not resolve on its own.
// Dismissing it clears the underlying burst buffer too (see
// dismissStuckIncomingMessage's own comment) - there's no real reply left
// to send, this just acknowledges it was seen.
router.post('/hr-assistant/stuck-incoming/:contactId/dismiss', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await whatsappAssistant.dismissStuckIncomingMessage(req.params.contactId);
    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Owner visibility fix (live incident: a week-old stuck test confirmation
// silently blocked all new HR flows from that sender) - every open STEP1/2
// flow and every open STEP3+ confirmation in one list, with a way to close
// stuck/test ones directly instead of them sitting invisible.
router.get('/hr-assistant/open-flows', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const items = await whatsappAssistant.listOpenHrFlowsForOwner();
    res.json({ items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/hr-assistant/open-flows/close', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { kind, phone, id } = req.body || {};
    if (kind === 'hr_note_flow') {
      if (!phone) return res.status(400).json({ error: 'phone is required' });
      await whatsappAssistant.closeOpenHrNoteFlow(phone);
      return res.json({ ok: true });
    }
    if (kind === 'hr_confirmation') {
      if (!id) return res.status(400).json({ error: 'id is required' });
      const result = await whatsappAssistant.closeOpenHrConfirmation(id);
      if (!result.ok) return res.status(400).json({ error: result.error });
      return res.json({ ok: true });
    }
    return res.status(400).json({ error: 'kind must be "hr_note_flow" or "hr_confirmation"' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Task 6 (2026-11) - "Attendance Requests" page: an upgrade of the Open
// Flows entry point in the Important WhatsApp header (same icon slot,
// renamed) - every attendance-type request (leave/half-day/late/WFH/
// early leave/comp-off/duty change/regularisation/other) that has come
// through SUBH's HR-note/confirmation flow, kept permanently (open AND
// finished), with a month selector and status/type filters.
router.get('/hr-assistant/attendance-requests', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const monthKey = String(req.query.month || '') || attendanceRequestService.monthKeyOf(Date.now());
    const type = req.query.type ? String(req.query.type) : 'all';
    const statusFilter = req.query.status ? String(req.query.status) : 'all';
    // Every request in this month, regardless of type/status - the base
    // for both the status-chip counts (In progress/Completed/All) and
    // the type-chip counts (Leave/Half-day/...), which must stay stable
    // as the OTHER filter changes, never collapsing to just whichever
    // single type/status happens to be selected right now.
    const monthRows = await attendanceRequestService.listForMonth(monthKey, {});
    const counts = {
      all: monthRows.length,
      in_progress: monthRows.filter((r) => r.derivedStatus === 'in_progress').length,
      completed: monthRows.filter((r) => r.derivedStatus === 'completed').length,
      unconfirmed_hr_decide: monthRows.filter((r) => r.derivedStatus === 'unconfirmed_hr_decide').length
    };
    const typeCounts = {};
    monthRows.forEach((r) => { typeCounts[r.requestType] = (typeCounts[r.requestType] || 0) + 1; });
    let filtered = type === 'all' ? monthRows : monthRows.filter((r) => r.requestType === type);
    if (statusFilter !== 'all') filtered = filtered.filter((r) => r.derivedStatus === statusFilter);
    // LIVE INCIDENT (2026-11), direct instruction, point 1 - "escalations
    // belong on the Attendance request card, not in Action needed." The
    // escalation itself still only ever lives on the hrConfirmation
    // record (escalatedAt, set by checkHrConfirmationNudges) - this is
    // the ONE place that now reads it back onto its matching attendance
    // card, instead of listActionNeededItems surfacing it as a separate
    // card of its own (removed there - see whatsappAssistant.js).
    const items = await Promise.all(filtered.map(async (r) => {
      let escalatedAt = null;
      if (r.linkedConfirmationId) {
        const linked = await whatsappAssistant.getHrConfirmation(r.linkedConfirmationId).catch(() => null);
        if (linked && linked.status === 'awaiting_manager' && linked.escalatedAt) escalatedAt = linked.escalatedAt;
      }
      return {
        id: r.id, employeeName: r.employeeName, employeeId: r.employeeId, requestType: r.requestType,
        requestDates: r.requestDates, receivedAt: r.receivedAt,
        status: r.derivedStatus, currentStep: attendanceRequestService.currentStepLabel(r),
        waitingOn: attendanceRequestService.waitingOnLabel(r),
        managerDecision: r.managerDecision, managerDecisionAt: r.managerDecisionAt,
        employeeInformedAt: r.employeeInformedAt, approverName: r.approverName,
        // "Remind" needs to tell a card blocked at the approver stage
        // (cancelReason set by recordBlockedAtApprover) apart from a plain
        // manual Close/merge (neither of which ever sets this field) - see
        // the Remind click handler in hrAssistant.js.
        cancelReason: r.cancelReason || null,
        senderPhone: r.senderPhone, lastReminderAt: r.lastReminderAt, escalatedAt,
        timeline: { receivedAt: r.receivedAt, approverNamedAt: r.approverNamedAt, managerAskedAt: r.managerAskedAt, managerDecisionAt: r.managerDecisionAt, employeeInformedAt: r.employeeInformedAt }
      };
    }));
    const escalatedCount = items.filter((it) => it.escalatedAt).length;
    res.json({ items, counts, typeCounts, month: monthKey, escalatedCount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// LIVE INCIDENT (2026-12), direct instruction - approverPhone/approverName
// (both optional) are the owner's own "Add approver" pick for a card that
// never had one named at all; remindRecord itself decides whether this is
// a normal reminder or a first-ever manager confirmation that never went
// out (e.g. a card the old Director rule blocked before it reached a
// manager - see attendanceRequestService.js's own comment).
router.post('/hr-assistant/attendance-requests/:id/remind', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { approverPhone, approverName } = req.body || {};
    const approverOverride = approverPhone ? { phone: approverPhone, name: approverName || null } : null;
    const result = await attendanceRequestService.remindRecord(req.params.id, approverOverride);
    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
// LIVE INCIDENT (2026-12), direct instruction - "Add approver" picker for
// an Attendance request card that never had one named at all. Fuzzy name
// match, same convention as employeeService's own name resolution
// elsewhere - only employees with a contact number on file can be sent a
// manager confirmation at all, so anyone without one is filtered out here
// rather than failing later inside the send itself.
router.get('/hr-assistant/employee-search', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const q = String(req.query.q || '').trim();
    if (!q) return res.json({ items: [] });
    const { employees } = await employeeService.getEmployeeData();
    const matches = employeeService.fuzzyMatchEmployeesByName(employees, q).filter((e) => e.contactNumber).slice(0, 8);
    res.json({ items: matches.map((e) => ({ name: e.name, phone: e.contactNumber, department: e.department || null })) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/hr-assistant/attendance-requests/:id/close', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await attendanceRequestService.closeRecord(req.params.id);
    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Direct instruction (2026-11) - the owner's own Approved/Rejected
// decision for a request that reached its monthly cutoff with the
// manager never having answered ("HR to decide"). informEmployee is the
// owner's own explicit per-decision choice (the UI's own checkbox),
// never automatic.
router.post('/hr-assistant/attendance-requests/:id/hr-decide', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const decision = req.body && req.body.decision;
    if (decision !== 'approved' && decision !== 'rejected') return res.status(400).json({ error: 'decision must be "approved" or "rejected".' });
    const informEmployee = Boolean(req.body && req.body.informEmployee);
    const result = await attendanceRequestService.resolveHrToDecideRecord(req.params.id, decision, informEmployee);
    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/hr-assistant/attendance-requests/export', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const monthKey = String(req.query.month || '') || attendanceRequestService.monthKeyOf(Date.now());
    const type = req.query.type ? String(req.query.type) : 'all';
    const format = String(req.query.format || 'excel').toLowerCase();
    const rows = await attendanceRequestService.listForMonth(monthKey, { type });
    const columns = attendanceRequestService.exportColumns();
    const tableRows = attendanceRequestService.exportRows(rows);
    const title = 'Attendance Requests';
    const subtitle = monthKey + (type !== 'all' ? ' · ' + type : '') + ' · ' + rows.length + ' request' + (rows.length === 1 ? '' : 's');
    const safeName = 'Attendance_Requests_' + monthKey;
    if (format === 'pdf') {
      const buf = await buildTablePdfBuffer({ title, subtitle, columns, rows: tableRows, landscape: true });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="' + safeName + '.pdf"');
      return res.send(buf);
    }
    const buf = await buildTableExcelBuffer({ title, subtitle, columns, rows: tableRows });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="' + safeName + '.xlsx"');
    res.send(buf);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// One-time (re-runnable, skips anything already linked) backfill from
// whatever the real HR-confirmation/note-flow store currently holds -
// triggered manually by the owner, never automatically.
router.post('/hr-assistant/attendance-requests/backfill', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await attendanceRequestService.backfillFromExisting();
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Task 5 (2026-10-27) - growing templates: "Save as template" on a model-
// written reply, and the Templates list (topic/times used/On-off/edit/
// delete) next to Open Flows. Built-in flow templates (STEP1-5, job
// application, vacancy enquiry) are fixed in code, never editable here.
router.get('/hr-assistant/reply-templates', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const items = await whatsappAssistant.listReplyTemplates();
    res.json({ items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Task 1 (2026-10-28) - "AI understands, code speaks" for templates in
// every language: given ONE reference version (whatever the owner first
// typed/is saving), drafts natural versions in the other two languages
// for the owner to review/edit in the sheet BEFORE anything is saved -
// never auto-saved by this route itself. Reused both for a brand new
// template and for migrating an older, single-language one.
router.post('/hr-assistant/reply-templates/generate-versions', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { text, topic, whenToUse } = req.body || {};
    if (!text) return res.status(400).json({ error: 'text is required' });
    const versions = await whatsappAssistant.generateTemplateVersions(text, topic, whenToUse);
    if (!versions) return res.status(500).json({ error: 'Could not generate the other language versions - try again.' });
    res.json({ ok: true, versions });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/hr-assistant/reply-templates', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { topic, whenToUse, replyText } = req.body || {};
    if (!topic || !whenToUse || !replyText) return res.status(400).json({ error: 'topic, whenToUse and replyText are required' });
    const saved = await whatsappAssistant.saveReplyTemplate({ topic, whenToUse, replyText });
    if (!saved) return res.status(500).json({ error: 'Could not save the template.' });
    res.json({ ok: true, item: saved });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/hr-assistant/reply-templates/:id', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const existing = await whatsappAssistant.getReplyTemplate(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Template not found.' });
    const { topic, whenToUse, replyText } = req.body || {};
    const saved = await whatsappAssistant.saveReplyTemplate(Object.assign({}, existing, {
      topic: topic || existing.topic,
      whenToUse: whenToUse || existing.whenToUse,
      replyText: replyText || existing.replyText
    }));
    res.json({ ok: true, item: saved });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/hr-assistant/reply-templates/:id/toggle', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { enabled } = req.body || {};
    if (typeof enabled !== 'boolean') return res.status(400).json({ error: 'enabled (boolean) is required' });
    const saved = await whatsappAssistant.setReplyTemplateEnabled(req.params.id, enabled);
    if (!saved) return res.status(404).json({ error: 'Template not found.' });
    res.json({ ok: true, item: saved });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/hr-assistant/reply-templates/:id', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    await whatsappAssistant.deleteReplyTemplate(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Task 2 (2026-10-28) - site aliases: an owner-editable map so a
// colloquial site name ("Serampore", "Curve") matches the HR Master's own
// data code for that site ("SRM-Site"/"54,Chowringee-Site"). The GET here
// also seeds the 5 confirmed default groups on first load (idempotent -
// see ensureDefaultSiteAliasesSeeded's own comment).
router.get('/hr-assistant/site-aliases', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    await whatsappAssistant.ensureDefaultSiteAliasesSeeded();
    const items = await whatsappAssistant.listSiteAliases();
    res.json({ items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/hr-assistant/site-aliases', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { alias, siteValue } = req.body || {};
    if (!alias || !siteValue) return res.status(400).json({ error: 'alias and siteValue are required' });
    const saved = await whatsappAssistant.saveSiteAlias({ alias, siteValue, confirmed: true });
    if (!saved) return res.status(500).json({ error: 'Could not save the alias.' });
    await whatsappAssistant.refreshSiteAliasCacheNow();
    res.json({ ok: true, item: saved });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/hr-assistant/site-aliases/:id', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    await whatsappAssistant.deleteSiteAlias(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// "New sites" - a plain scan (never a reactive per-message heuristic) of
// the real HR Master's distinct location values against a known-values
// baseline, run fresh every time the owner opens this page.
router.get('/hr-assistant/new-sites', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const items = await whatsappAssistant.scanForNewSites();
    res.json({ items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/hr-assistant/new-sites/confirm', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { siteValue, aliasWords } = req.body || {};
    if (!siteValue) return res.status(400).json({ error: 'siteValue is required' });
    const ok = await whatsappAssistant.confirmNewSite(siteValue, Array.isArray(aliasWords) ? aliasWords : []);
    if (!ok) return res.status(500).json({ error: 'Could not confirm this site.' });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// LIVE BUG FIX (2026-11), direct instruction, item 5 - "Decline" next to
// "Confirm": same shape as /confirm above, minus aliasWords (never saves
// an alias) - whatsappAssistant.declineNewSite both removes the card and
// marks the site "known" so it's never suggested again.
router.post('/hr-assistant/new-sites/decline', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { siteValue } = req.body || {};
    if (!siteValue) return res.status(400).json({ error: 'siteValue is required' });
    const ok = await whatsappAssistant.declineNewSite(siteValue);
    if (!ok) return res.status(500).json({ error: 'Could not decline this site.' });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Department names - full parity with the site-names routes above, per
// direct instruction (2026-10-30): "QC" etc. need the same owner-editable
// alias + auto-detection treatment department values already lacked.
router.get('/hr-assistant/dept-aliases', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    await whatsappAssistant.ensureDefaultDeptAliasesSeeded();
    const items = await whatsappAssistant.listDeptAliases();
    res.json({ items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/hr-assistant/dept-aliases', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { alias, deptValue } = req.body || {};
    if (!alias || !deptValue) return res.status(400).json({ error: 'alias and deptValue are required' });
    const saved = await whatsappAssistant.saveDeptAlias({ alias, deptValue, confirmed: true });
    if (!saved) return res.status(500).json({ error: 'Could not save the alias.' });
    await whatsappAssistant.refreshDeptAliasCacheNow();
    res.json({ ok: true, item: saved });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/hr-assistant/dept-aliases/:id', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    await whatsappAssistant.deleteDeptAlias(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/hr-assistant/new-depts', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const items = await whatsappAssistant.scanForNewDepts();
    res.json({ items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/hr-assistant/new-depts/confirm', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { deptValue, aliasWords } = req.body || {};
    if (!deptValue) return res.status(400).json({ error: 'deptValue is required' });
    const ok = await whatsappAssistant.confirmNewDept(deptValue, Array.isArray(aliasWords) ? aliasWords : []);
    if (!ok) return res.status(500).json({ error: 'Could not confirm this department.' });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// LIVE BUG FIX (2026-11), direct instruction, item 5 - same as the Site
// names decline route above.
router.post('/hr-assistant/new-depts/decline', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { deptValue } = req.body || {};
    if (!deptValue) return res.status(400).json({ error: 'deptValue is required' });
    const ok = await whatsappAssistant.declineNewDept(deptValue);
    if (!ok) return res.status(500).json({ error: 'Could not decline this department.' });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Company Location names (2026-11-24), direct instruction - HR reports
// live bug fix: "Sangam" is the HR sheet's own Company Location value,
// not a Working Location one - full parity with the site/department
// routes above.
router.get('/hr-assistant/companyloc-aliases', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    await whatsappAssistant.ensureDefaultCompanyLocAliasesSeeded();
    const items = await whatsappAssistant.listCompanyLocAliases();
    res.json({ items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/companyloc-aliases', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { alias, companyLocationValue } = req.body || {};
    if (!alias || !companyLocationValue) return res.status(400).json({ error: 'alias and companyLocationValue are required' });
    const saved = await whatsappAssistant.saveCompanyLocAlias({ alias, companyLocationValue, confirmed: true });
    if (!saved) return res.status(500).json({ error: 'Could not save the alias.' });
    await whatsappAssistant.refreshCompanyLocAliasCacheNow();
    res.json({ ok: true, item: saved });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.delete('/hr-assistant/companyloc-aliases/:id', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    await whatsappAssistant.deleteCompanyLocAlias(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.get('/hr-assistant/new-companylocs', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const items = await whatsappAssistant.scanForNewCompanyLocs();
    res.json({ items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/new-companylocs/confirm', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { companyLocationValue, aliasWords } = req.body || {};
    if (!companyLocationValue) return res.status(400).json({ error: 'companyLocationValue is required' });
    const ok = await whatsappAssistant.confirmNewCompanyLoc(companyLocationValue, Array.isArray(aliasWords) ? aliasWords : []);
    if (!ok) return res.status(500).json({ error: 'Could not confirm this Company Location.' });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/new-companylocs/decline', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { companyLocationValue } = req.body || {};
    if (!companyLocationValue) return res.status(400).json({ error: 'companyLocationValue is required' });
    const ok = await whatsappAssistant.declineNewCompanyLoc(companyLocationValue);
    if (!ok) return res.status(500).json({ error: 'Could not decline this Company Location.' });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// TASK 1(e) (2026-11), direct instruction - "Company details" settings:
// one card per distinct Company value already in the real HR data (the
// company's own full legal name IS that HR column value - never stored
// again here), edit-only, cards come and go with the HR data. Plus one
// shared "Letter logo" for every company/letter.
router.get('/hr-assistant/company-details', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const items = await companyDetailsService.listCompanyDetails({ forceRefresh: wantsForceRefresh(req) });
    const logo = await companyDetailsService.getLetterLogo();
    res.json({ items, logo });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/company-details/:company', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await companyDetailsService.saveCompanyDetails(decodeURIComponent(req.params.company), req.body || {});
    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json({ ok: true, item: result.item });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/letter-logo', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { dataUrl, contentType } = req.body || {};
    if (!dataUrl) return res.status(400).json({ error: 'dataUrl is required' });
    const result = await companyDetailsService.saveLetterLogo({ dataUrl, contentType });
    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PHASE 2 (2026-11), direct instruction - "Holidays": a new, owner-only
// store. Sundays are always a holiday (computed server-side by
// holidaysService.isSunday/isHoliday, never stored); owner-added specific
// dates are the only thing persisted - same isOwner gating convention as
// every other owner-only route above. Nothing else in this app reads this
// store yet (wiring it into the Workflow schedule/follow-up logic is a
// later phase) - this is data-management only.
router.get('/hr-assistant/holidays', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    res.json({ items: await holidaysService.listHolidayDates() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/holidays', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { date, label } = req.body || {};
    const result = await holidaysService.addHoliday({ date, label });
    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json({ ok: true, items: result.items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.delete('/hr-assistant/holidays/:date', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await holidaysService.removeHoliday(decodeURIComponent(req.params.date));
    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json({ ok: true, items: result.items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// "Data access" (PART A phase 1, 2026-11), direct instruction - the
// owner-editable Official/Personal/Restricted classification page. This
// phase is data + UI only - nothing in the real WhatsApp pipeline reads
// this yet (that's phase 2).
router.get('/hr-assistant/data-access', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    res.json({ items: await dataAccessService.listDataAccessHeads() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/data-access/:key', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await dataAccessService.setHeadTier(req.params.key, (req.body || {}).tier);
    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json({ ok: true, items: result.items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
// TASK 2 (2026-11), direct instruction - "+Add head"/"New head found".
// Same split as the existing site-aliases/new-sites pair: the plain
// heads list above stays a pure Redis read (never blocks the page
// open); these 2 GET routes are the ONLY ones that touch the live HR
// Master sheet, and only when the owner actually opens "+Add head" or
// the new-heads scan, never on a plain page load.
router.get('/hr-assistant/data-access/new-heads', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    res.json(await dataAccessService.scanDataAccessHeads());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.get('/hr-assistant/data-access/addable-heads', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    res.json({ items: await dataAccessService.listAddableHeads() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/data-access/new-heads/:id/confirm', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await dataAccessService.confirmNewHead(req.params.id, (req.body || {}).tier);
    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json({ ok: true, items: result.items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/data-access/new-heads/:id/decline', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await dataAccessService.declineNewHead(req.params.id);
    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/data-access/heads', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { colIndex, header, tier } = req.body || {};
    const result = await dataAccessService.addHeadManually(colIndex, header, tier);
    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json({ ok: true, items: result.items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.delete('/hr-assistant/data-access/heads/:key', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await dataAccessService.removeHead(req.params.key);
    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// TASK 1(b)/(c) (2026-11), direct instruction - "Letter settings": Ref No.
// format (with a live preview + tap-to-insert chips), a code + display
// name per template. TASK 2 (2026-11), direct instruction ("Letter types
// cleanup"): the letter-type list is now ONLY real Drive templates
// (driveTemplatesService.listAllLetterTemplates() no longer returns the 4
// built-ins - same list the Create Workflow page's own Template dropdown
// uses, so the two can never disagree); counters are now ONE CARD PER
// CODE, not per template (letterSettingsService's own counters are keyed
// by code - see migrateCountersToPerCodeOnly - so two templates sharing a
// code already share one real counter; this just renders that correctly
// instead of showing it twice); `duplicateCodeWarnings` flags any code
// still used by 2+ templates ("Two templates use CONF..."); `missingTemplateWorkflows`
// lists any saved workflow/task whose plan.docs.template or a rule's
// sendDocument no longer resolves to a real template (a retired built-in,
// or a Drive file since moved/deleted) - the owner's own "list them for
// me" requirement.
router.get('/hr-assistant/letter-settings', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const now = new Date();
    const fy = letterSettingsService.computeFinancialYear(now);
    const [settings, registerLink, templates, missingTemplateWorkflows] = await Promise.all([
      letterSettingsService.getLetterSettings(),
      letterSettingsService.getLetterRegisterLink(),
      driveTemplatesService.listAllLetterTemplates(),
      workflowService.listWorkflowsWithMissingTemplates().catch(() => [])
    ]);
    const letterTypeLabels = {};
    const letterCodes = {};
    templates.forEach((t) => { letterTypeLabels[t.key] = t.label; letterCodes[t.key] = t.code; });
    const letterTypes = templates.map((t) => t.key);
    // One counter card per CODE (not per template) - group templates by
    // their resolved code, then read the counter ONCE per code (any
    // template sharing that code resolves to the exact same counter
    // internally, so the representative type's value is correct for all
    // of them).
    const byCode = new Map();
    templates.forEach((t) => {
      if (!t.code) return;
      if (!byCode.has(t.code)) byCode.set(t.code, []);
      byCode.get(t.code).push(t.key);
    });
    const counters = [];
    for (const [code, templateKeys] of byCode) {
      const current = await letterSettingsService.getCounterValue(templateKeys[0], fy);
      counters.push({ code, templateKeys, fy, nextNumber: current + 1 });
    }
    const duplicateCodeWarnings = driveTemplatesService.findDuplicateLetterCodeWarnings(templates);
    // Field-mapping status (2026-11, direct instruction) - "Fields: N/M
    // mapped" per Drive template, same live extractPlaceholders()/
    // getTemplateMapping() pair the Fields review sheet itself uses, so
    // this card can never show a count that disagrees with what Save
    // would actually persist.
    const fieldsStatus = {};
    await Promise.all(templates.map(async (t) => {
      try {
        const [placeholders, saved] = await Promise.all([
          driveTemplateFieldsService.extractPlaceholders(t.driveFileId, t.mimeType),
          driveTemplateFieldsService.getTemplateMapping(t.key)
        ]);
        const mapped = placeholders.filter((p) => saved[p] && saved[p].source && saved[p].source !== 'unknown').length;
        fieldsStatus[t.key] = { mapped, total: placeholders.length };
      } catch (err) { fieldsStatus[t.key] = { mapped: 0, total: 0, error: err.message }; }
    }));
    res.json(Object.assign({}, settings, { fy, letterTypes, letterTypeLabels, letterCodes, counters, duplicateCodeWarnings, missingTemplateWorkflows, registerLink, fieldsStatus }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
// TASK 2 (2026-11), direct instruction - editable display name per
// template, alongside its code (letterSettingsService.saveLetterDisplayName).
router.post('/hr-assistant/letter-settings/display-name', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { letterType, name } = req.body || {};
    const result = await letterSettingsService.saveLetterDisplayName(letterType, name);
    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
// TASK 1(b) (2026-11), direct instruction - the merged Template list
// (built-in + every Drive template) for the Create Workflow page's own
// dropdown - same source listAllLetterTemplates() above, so a template
// added to Drive shows up here without any separate "refresh" step (this
// route always lists fresh, never cached server-side).
router.get('/hr-assistant/letter-templates', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const items = await driveTemplatesService.listAllLetterTemplates();
    res.json({ items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
// TASK 1(c) (2026-11), direct instruction - placeholder detection + field
// mapping for ONE Drive template: extracts its real placeholders live,
// loads any already-saved mapping, and auto-proposes (via Claude, then
// strictly validated) for any placeholder that isn't saved yet - a saved
// owner choice is NEVER overwritten by a fresh proposal. Every placeholder
// always comes back with SOME mapping (worst case 'unknown'), so the
// owner's review UI never has a gap.
router.get('/hr-assistant/letter-templates/:key/fields', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const key = decodeURIComponent(req.params.key);
    if (!driveTemplatesService.isDriveTemplateKey(key)) return res.status(400).json({ error: 'Only a Drive template has placeholders to map.' });
    const templates = await driveTemplatesService.listAllLetterTemplates();
    const meta = templates.find((t) => t.key === key);
    if (!meta) return res.status(404).json({ error: 'This Drive template is no longer available.' });
    const fileId = driveTemplatesService.driveFileIdFromKey(key);
    const [placeholders, saved] = await Promise.all([
      driveTemplateFieldsService.extractPlaceholders(fileId, meta.mimeType),
      driveTemplateFieldsService.getTemplateMapping(key)
    ]);
    const missing = placeholders.filter((p) => !saved[p]);
    const proposed = missing.length ? await driveTemplateFieldsService.proposeFieldMapping(missing) : {};
    const mapping = {};
    placeholders.forEach((p) => { mapping[p] = saved[p] || proposed[p] || { source: 'unknown' }; });
    res.json({
      placeholders, mapping,
      hrColumns: driveTemplateFieldsService.HR_COLUMNS, derivedRules: driveTemplateFieldsService.DERIVED_RULES, companyFields: driveTemplateFieldsService.COMPANY_FIELDS
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/letter-templates/:key/fields', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const key = decodeURIComponent(req.params.key);
    if (!driveTemplatesService.isDriveTemplateKey(key)) return res.status(400).json({ error: 'Only a Drive template has a mapping to save.' });
    const result = await driveTemplateFieldsService.saveTemplateMapping(key, (req.body || {}).mapping || {});
    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/letter-settings/ref-format', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await letterSettingsService.saveRefNoFormat((req.body || {}).format);
    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/letter-settings/letter-code', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { letterType, code } = req.body || {};
    const result = await letterSettingsService.saveLetterCode(letterType, code);
    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/letter-settings/counter', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { letterType, nextNumber } = req.body || {};
    if (!letterType) return res.status(400).json({ error: 'letterType is required.' });
    const fy = letterSettingsService.computeFinancialYear(new Date());
    const result = await letterSettingsService.setCounterOverride(letterType, fy, nextNumber);
    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
// TASK 4(a) (2026-11), direct instruction - the owner pastes the link of
// a Google Sheet THEY created (inside "SUBH Letter Templates", so they
// own it) to use as the Letter Register; SUBH writes the header row only
// if it's empty and never creates this sheet itself.
router.post('/hr-assistant/letter-settings/register', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await letterSettingsService.setRegisterSheetLink((req.body || {}).url);
    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ISSUE 2 (2026-11), live bug fix + new behaviour, direct instruction -
// "Send test to me" used to fill the template AND immediately email the
// owner AND append a TEST Letter Register row, all in ONE request, with
// NO timeout anywhere in that chain (listAllLetterTemplates/
// getTemplateMapping/generateDriveTemplateLetter/uploadSentLetterPdf/
// appendToLetterRegister/getSignedInAddress/sendMailWithAttachment are
// all real Drive/Sheets/Gmail network calls) - if any single one of them
// ever hung, the request itself never resolved and the button's own
// spinner sat there forever with no error ever reaching the frontend to
// clear it (the actual live bug reported). `withTimeout` below puts a
// hard 30s ceiling around the whole chain either way, reporting a clear,
// specific timeout error rather than hanging silently - see its own
// comment for the one known, accepted tradeoff (the real Drive/Gmail
// call already in flight isn't truly cancelled, since neither this route
// nor the services it calls hold an AbortController anywhere in this
// chain; a very rare late success after a reported timeout can still
// complete in the background - acceptable for an owner-triggered manual
// test/diagnostic action, never anything automated or employee-facing).
//
// Split into two steps (shared validation/resolution factored into
// resolveSendTestLetterContext, used by both):
//  1. This route only fills the template and returns the PDF for
//     PREVIEW (frontend reuses Create Workflow's own "Preview a
//     document" sheet, see openPdfPreviewSheet in hrAssistant.js - never
//     a second preview viewer). No Letter Register row, no email - a
//     closed/abandoned preview never shows up as a real TEST row. The
//     Ref No. shown here IS the final one used if the owner goes on to
//     email it (never re-rolled), but the real counter is never touched
//     either way (assignRefNo is never called by this feature).
//  2. POST .../send-test-letter/email, reached ONLY from the preview
//     sheet's own "Email to me" button, takes the EXACT pdfBase64/
//     filename/refNo this route just generated (never regenerated) so
//     what gets registered/emailed is provably identical to what the
//     owner just looked at - this is the ONLY place a TEST Letter
//     Register row is appended or the owner's mailbox is sent anything.
const SEND_TEST_LETTER_TIMEOUT_MS = 30000;
const SEND_TEST_LETTER_TIMEOUT_MESSAGE = 'This is taking too long (over 30s) - the Drive or Gmail step may be stuck. Please try again in a moment.';
function withTimeout(promise, ms, message) {
  let timer;
  const timeout = new Promise((_resolve, reject) => {
    timer = setTimeout(() => { const e = new Error(message); e.isTimeout = true; reject(e); }, ms);
  });
  return Promise.race([Promise.resolve(promise), timeout]).finally(() => clearTimeout(timer));
}
// LIVE INCIDENT (2026-11), direct instruction, point 3 - "short timeouts/
// cached answers for dashboard". withTimeout above already stops a slow
// dashboard read from hanging, but every route that uses it still fell
// back to an EMPTY shell (items: [], stale: true) on a timeout/error -
// correctly non-misleading, but needless: the owner's phone would show
// "nothing here" instead of the last real answer it already had a moment
// ago. In-memory only (same "resets on restart, that's fine" posture as
// every other diagnostic in this app) - never a correctness concern since
// every cached payload is always marked stale:true with its own real age,
// never presented as fresh.
const DASHBOARD_LAST_GOOD_CACHE = new Map();
function cacheGoodDashboardResponse(key, payload) {
  DASHBOARD_LAST_GOOD_CACHE.set(key, { payload, ts: Date.now() });
}
function staleDashboardResponseOr(key, fallback, err) {
  const entry = DASHBOARD_LAST_GOOD_CACHE.get(key);
  if (!entry) return Object.assign({}, fallback, { stale: true, error: err.message });
  return Object.assign({}, entry.payload, { stale: true, staleAgeMs: Date.now() - entry.ts, error: err.message });
}
// Resolves WHICH template/mapping/employee a "Send test to me" preview
// or email step is for - one place so the two steps can never disagree.
// Never touches `res` - returns {ok:true, tpl, mapping, chosen,
// companyDetails} or {ok:false, status, body} for the caller to send.
async function resolveSendTestLetterContext(reqBody) {
  const { templateKey, employeeId } = reqBody || {};
  if (!templateKey || !driveTemplatesService.isDriveTemplateKey(templateKey)) {
    return { ok: false, status: 400, body: { error: 'templateKey must be a Drive template key ("drive:<fileId>").' } };
  }
  const templates = await driveTemplatesService.listAllLetterTemplates();
  const tpl = templates.find((t) => t.key === templateKey);
  if (!tpl) return { ok: false, status: 404, body: { error: 'That template was not found in SUBH Letter Templates.' } };

  const [{ employees }, mapping] = await Promise.all([
    employeeService.getEmployeeData(),
    driveTemplateFieldsService.getTemplateMapping(templateKey)
  ]);
  if (!Object.keys(mapping).length) {
    // code: 'no_mapping' (2026-11, direct instruction) - a reliable,
    // machine-readable marker (not string-matching) so the frontend can
    // open the SAME Fields review sheet automatically, pre-filled with
    // SUBH's own proposal, instead of a dead-end error.
    return { ok: false, status: 400, body: { error: 'No field mapping is saved for this template yet - review and save it below, then this runs again automatically.', code: 'no_mapping' } };
  }
  // PART C item 3 (2026-11, direct instruction) - an explicitly chosen
  // employee (from the picker) gets checked and, if ineligible, reported
  // with the EXACT specific reason (never a one-size-fits-all message);
  // with no choice given, falls back to the last-used-then-auto-pick
  // default, unchanged for any existing caller.
  let chosen = null, companyDetails = null;
  if (employeeId) {
    chosen = employees.find((e) => e.employeeId === employeeId) || null;
    const check = await letterSettingsService.checkTestEmployeeEligibility(chosen);
    if (!check.eligible) {
      return { ok: false, status: 400, body: { error: check.reason, needsCompanyDetails: Boolean(check.needsCompanyDetails) } };
    }
    companyDetails = check.companyDetails;
  } else {
    const picked = await letterSettingsService.pickDefaultTestEmployee(employees);
    chosen = picked.employee;
    companyDetails = picked.companyDetails;
    if (!chosen) return { ok: false, status: 400, body: { error: 'No eligible real employee found (ACTIVE, has a DOJ, and a company with a code set in Company details).' } };
  }
  return { ok: true, tpl, mapping, chosen, companyDetails };
}
async function buildSendTestLetterPreview(reqBody) {
  const resolved = await resolveSendTestLetterContext(reqBody);
  if (!resolved.ok) return resolved;
  const { tpl, mapping, chosen, companyDetails } = resolved;

  const now = new Date();
  const fy = letterSettingsService.computeFinancialYear(now);
  const letterCode = tpl.code || 'TPL';
  const refNo = companyDetails.code + '/HR/' + letterCode + '/' + fy + '/TEST';
  const row = automationService.empRow(chosen);
  const placeholders = Object.keys(mapping);
  const ctx = { row, companyDetails, refNo, now };
  const genResult = await driveTemplateGenerationService.generateDriveTemplateLetter(tpl.driveFileId, tpl.mimeType, mapping, placeholders, ctx);
  if (!genResult.ok) return { ok: false, status: 400, body: { error: 'Could not fill the template: ' + genResult.error } };

  const filename = 'TEST-' + tpl.label.replace(/\.(docx?|gdoc)$/i, '').replace(/\s+/g, '-') + '-' + chosen.name.replace(/\s+/g, '_') + '.pdf';
  return {
    ok: true, status: 200, body: {
      ok: true, employeeName: chosen.name, employeeCode: chosen.employeeId, refNo, filename,
      pdfBase64: genResult.buffer.toString('base64')
    }
  };
}
router.post('/hr-assistant/letter-settings/send-test-letter', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await withTimeout(buildSendTestLetterPreview(req.body), SEND_TEST_LETTER_TIMEOUT_MS, SEND_TEST_LETTER_TIMEOUT_MESSAGE);
    res.status(result.status).json(result.body);
  } catch (err) {
    if (err.isTimeout) return res.status(504).json({ error: err.message, timeout: true });
    res.status(500).json({ error: err.message });
  }
});
async function buildSendTestLetterEmail(reqBody) {
  const { employeeId, templateKey, refNo, filename, pdfBase64 } = reqBody || {};
  if (!refNo || !filename || !pdfBase64) {
    return { ok: false, status: 400, body: { error: 'Missing the previewed letter - generate the preview again before emailing.' } };
  }
  const { employees } = await employeeService.getEmployeeData();
  const chosen = employees.find((e) => e.employeeId === employeeId) || null;
  const check = await letterSettingsService.checkTestEmployeeEligibility(chosen);
  if (!check.eligible) return { ok: false, status: 400, body: { error: check.reason, needsCompanyDetails: Boolean(check.needsCompanyDetails) } };
  const templates = await driveTemplatesService.listAllLetterTemplates();
  const tpl = templates.find((t) => t.key === templateKey);
  const buffer = Buffer.from(pdfBase64, 'base64');
  const now = new Date();
  const uploadResult = await letterSettingsService.uploadSentLetterPdf({ buffer, filename, date: now });

  let registerError = null;
  try {
    await letterSettingsService.appendToLetterRegister({
      date: now.toISOString().slice(0, 10), refNo, employeeCode: chosen.employeeId,
      name: chosen.name, company: chosen.company, letterType: 'confirmation',
      workflow: 'TEST - Send test letter to me (' + (tpl ? tpl.label : templateKey) + ')', batch: 'TEST · ' + now.toISOString().slice(0, 10),
      pdfLink: uploadResult.url
    });
  } catch (err) {
    registerError = err.message; // still mail the PDF below - a register-append failure here is reported, not silently swallowed
  }

  const ownerEmail = await gmailService.getSignedInAddress().catch(() => null);
  if (!ownerEmail) return { ok: false, status: 500, body: { error: 'Could not determine the signed-in Gmail address to send the test to.' } };
  await gmailService.sendMailWithAttachment({
    to: ownerEmail,
    subject: 'SUBH test letter - ' + (tpl ? tpl.label : templateKey),
    text: 'Test letter for ' + chosen.name + ' (' + chosen.employeeId + '), Ref No. ' + refNo + '. This is a TEST send - the Confirmation counter was not touched, and the Letter Register row (if it appended) is marked TEST.',
    attachment: { filename, contentType: 'application/pdf', content: buffer }
  });

  await letterSettingsService.setLastTestEmployeeId(chosen.employeeId);
  return { ok: true, status: 200, body: { ok: true, mailedTo: ownerEmail, registerAppended: !registerError, registerError, pdfUrl: uploadResult.url } };
}
router.post('/hr-assistant/letter-settings/send-test-letter/email', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const result = await withTimeout(buildSendTestLetterEmail(req.body), SEND_TEST_LETTER_TIMEOUT_MS, SEND_TEST_LETTER_TIMEOUT_MESSAGE);
    res.status(result.status).json(result.body);
  } catch (err) {
    if (err.isTimeout) return res.status(504).json({ error: err.message, timeout: true });
    res.status(500).json({ error: err.message });
  }
});
// Test employee picker (PART C item 3, 2026-11, direct instruction) -
// search by name/employee code, each candidate annotated with whether
// it currently qualifies for "Send test to me" and, if not, the exact
// reason (same shared check send-test-letter itself uses, never a
// second copy). `defaultEmployeeId` is who the send route would pick
// if the owner never explicitly chooses anyone - lets the picker
// pre-fill itself instead of opening blank.
//
// ISSUE 2(a) (2026-11), live bug fix - typing into this search bar
// showed NO dropdown in production. Root cause: `pickDefaultTestEmployee`
// was being recomputed on EVERY keystroke request (even one WITH a
// search query, where the frontend never reads `defaultEmployeeId` at
// all - see initLetterTestEmployeePicker in hrAssistant.js, which only
// ever calls this route with no `q`). That function's own fallback path
// does a SEQUENTIAL for-loop over the WHOLE real employee list, awaiting
// a Redis-backed company-details check per employee until it finds the
// first eligible one - on the real employee directory (hundreds of
// people), this is slow enough that several keystrokes in a row each
// fire their own slow request, and `searchLetterTestEmployees`'s own
// stale-response guard (by design) discards every response except the
// LAST one to resolve - so the suggestion list never visibly updated
// while typing continued, looking exactly like "no dropdown ever
// appears". Now only computed when `q` is empty (the one case the
// frontend actually needs it for). Also now matches "the app's other
// employee search" pattern (e.g. the ipWhatsapp picker's own
// `employees-whatsapp` route) by only ever showing ACTIVE employees -
// an inactive/notice-period person is no longer offered as a pick at
// all (previously shown greyed-out with a status reason).
router.get('/hr-assistant/letter-settings/employee-picker', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const q = String(req.query.q || '').trim().toLowerCase();
    const { employees: allEmployees } = await employeeService.getEmployeeData();
    const employees = allEmployees.filter((e) => e.status === 'ACTIVE');
    let candidates = employees;
    if (q) {
      candidates = employees.filter((e) =>
        String(e.name || '').toLowerCase().includes(q) || String(e.employeeId || '').toLowerCase().includes(q));
      candidates = candidates.slice(0, 15);
      const results = await Promise.all(candidates.map(async (e) => {
        const check = await letterSettingsService.checkTestEmployeeEligibility(e);
        return {
          employeeId: e.employeeId, name: e.name, company: e.company || null, eligible: check.eligible,
          reason: check.reason, needsCompanyDetails: Boolean(check.needsCompanyDetails)
        };
      }));
      return res.json({ results, defaultEmployeeId: null });
    }
    const defaultPick = await letterSettingsService.pickDefaultTestEmployee(employees);
    candidates = candidates.slice(0, 15);
    // The default pick is always represented in the response, even if
    // they'd otherwise fall outside the first 15 candidates - so the
    // frontend can always pre-fill the picker with them on first load,
    // never leaving the field blank just because of where they happen
    // to sit in the employee list.
    if (defaultPick.employee && !candidates.some((e) => e.employeeId === defaultPick.employee.employeeId)) {
      candidates = [defaultPick.employee].concat(candidates);
    }
    const results = await Promise.all(candidates.map(async (e) => {
      const check = await letterSettingsService.checkTestEmployeeEligibility(e);
      return {
        employeeId: e.employeeId, name: e.name, company: e.company || null, eligible: check.eligible,
        reason: check.reason, needsCompanyDetails: Boolean(check.needsCompanyDetails)
      };
    }));
    res.json({ results, defaultEmployeeId: defaultPick.employee ? defaultPick.employee.employeeId : null });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Task 6 (2026-10-27) - "Action needed" unified inbox, one card per
// pending item across every sender. UI + wiring only - reads the exact
// same stores every existing per-conversation action card already reads
// (see listActionNeededItems's own comment); acting on an item here uses
// the SAME endpoints as acting in chat (whatsapp-approval, whatsapp-
// reply, whatsapp-followup-done, whatsapp-document-done, whatsapp-hr-
// confirmation-resolve), so there is only ever one source of truth.
// Task 3 (2026-10-28) - automation items (missed runs, first-run
// approvals) merged in HERE rather than inside whatsappAssistant.js's own
// listActionNeededItems, since automationService.js already requires
// whatsappAssistant (for postOwnerNotification) - requiring it back would
// be a circular import. This route already requires both, so it's the
// natural place to combine them. One source of truth: these items carry
// no snapshot of their own state beyond id/subject/schedule - acting on
// them (via the existing /automations/:id/approve and /missed-run/
// send|skip routes, called identically from here and from the Automated
// Tasks list) always re-reads/re-writes the real automation record, never
// a separate copy.
router.get('/hr-assistant/action-needed', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const [items, automations, workflowItems, aiUsageAlertUsd, backupAlertItem, apPilotSqlBackupAlertItem, settingsHealthItems, twcFailureItem] = await Promise.all([
      whatsappAssistant.listActionNeededItems(),
      automationService.listRawAutomations().catch(() => []),
      workflowService.listWorkflowActionNeededItems().catch(() => []),
      aiUsageLog.getTodaysFiredAlert().catch(() => null),
      fullStoreBackupService.getBackupActionNeededItem().catch(() => null),
      apPilotSqlBackupService.getBackupActionNeededItem().catch(() => null),
      settingsHealthCheck.getSettingsHealthActionNeededItems().catch(() => []),
      togetherWeCanService.getActionNeededItem().catch(() => null)
    ]);
    const backupItems = backupAlertItem ? [backupAlertItem] : [];
    if (apPilotSqlBackupAlertItem) backupItems.push(apPilotSqlBackupAlertItem);
    const twcItems = twcFailureItem ? [twcFailureItem] : [];
    const aiUsageItems = [];
    if (typeof aiUsageAlertUsd === 'number') {
      const ts = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z').getTime();
      aiUsageItems.push({
        kind: 'ai_usage_alert', category: 'ai_usage', chatId: null,
        name: 'Today\'s live AI spend has passed the alert threshold', ts, ageMs: Math.max(0, Date.now() - ts),
        data: { liveUsd: aiUsageAlertUsd }
      });
    }
    const automationItems = [];
    for (const a of automations) {
      if (a.pendingMissedRun) {
        const ts = new Date(a.pendingMissedRun.scheduledFor).getTime() || Date.now();
        automationItems.push({
          kind: 'automation_missed_run', category: 'automations', chatId: null,
          name: 'Missed run — ' + a.subject, ts, ageMs: Math.max(0, Date.now() - ts),
          data: { id: a.id, subject: a.subject, scheduledFor: a.pendingMissedRun.scheduledFor, discoveredAt: a.pendingMissedRun.discoveredAt }
        });
      }
      if (a.status === 'pending_approval') {
        const ts = new Date(a.createdAt || Date.now()).getTime() || Date.now();
        automationItems.push({
          kind: 'automation_first_run', category: 'automations', chatId: null,
          name: 'Waiting for first-run approval — ' + a.subject, ts, ageMs: Math.max(0, Date.now() - ts),
          data: { id: a.id, subject: a.subject, nextRunAt: a.nextRunAt }
        });
      }
    }
    const merged = items.concat(automationItems, workflowItems, aiUsageItems, backupItems, settingsHealthItems, twcItems).sort((x, y) => x.ts - y.ts);
    res.json({ items: merged });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
// Dismiss the daily-backup-failed card (2026-11, direct instruction) -
// same convention as every other dismiss route in this file: it only
// ever clears the ONE card it names, never touches the underlying
// record otherwise (tonight's 02:00 run still happens normally).
router.post('/hr-assistant/daily-backup/dismiss', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    res.json(await fullStoreBackupService.dismissBackupActionNeeded());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
// Dismiss the pilot-SQL-backup-failed card - same convention as the
// general backup's own dismiss route right above (only ever clears this
// ONE card; tonight's 02:00 run still happens normally).
router.post('/hr-assistant/pilot-sql-backup/dismiss', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    res.json(await apPilotSqlBackupService.dismissBackupActionNeeded());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
// Dismiss a "settings group is now empty" card (PART B item 4) - same
// convention as every other dismiss route here: only clears this ONE
// card, never touches the underlying data. The card re-appears
// automatically if the SAME group empties out again later (a fresh
// flag, not the same one re-shown).
router.post('/hr-assistant/settings-health/:group/dismiss', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    res.json(await settingsHealthCheck.dismissFlaggedGroup(req.params.group));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// "Settings history" (TASK 3, 2026-11, direct instruction) - owner-only,
// filterable by group, with Restore per change. `?group=<name>` narrows
// to one group (same names settingsAuditLog's groups already use, plus
// 'company-details'); omitted shows every group, newest first.
router.get('/hr-assistant/settings-history', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const [items, groups] = await Promise.all([
      settingsHistoryService.listHistory({ group: req.query.group || null }),
      settingsHistoryService.listHistoryGroups()
    ]);
    res.json({ items, groups });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
// Body: { entry: <the EXACT history item from the list above> }. Restore
// re-uses the store's own existing save/delete function - no more
// powerful than the owner re-typing the old value by hand via Edit.
router.post('/hr-assistant/settings-history/restore', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const entry = req.body && req.body.entry;
    if (!entry || !entry.group) return res.status(400).json({ error: 'body.entry (the exact history item) is required.' });
    res.json(await settingsHistoryService.restoreEntry(entry));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/hr-assistant/whatsapp-followup-done', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { chatId } = req.body || {};
    if (!chatId) return res.status(400).json({ error: 'chatId is required' });
    const ok = await whatsappAssistant.clearOpenFollowup(chatId);
    res.json({ ok });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/hr-assistant/whatsapp-document-done', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { chatId } = req.body || {};
    if (!chatId) return res.status(400).json({ error: 'chatId is required' });
    const ok = await documentRequests.markDone(chatId);
    res.json({ ok });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Owner-only manual delete of one row from Important WhatsApp (per direct
// instruction - SUBH never removes a row here on its own; this explicit
// action is the only way besides resolving each item individually).
// Clears pending approvals/draft/follow-up for the chat; also marks any
// received document done, same as its own "Mark done" button, so the row
// doesn't immediately reappear from that one leftover item.
router.post('/hr-assistant/whatsapp-dismiss', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { chatId } = req.body || {};
    if (!chatId) return res.status(400).json({ error: 'chatId is required' });
    await whatsappAssistant.dismissWhatsappItem(chatId);
    await documentRequests.markDone(chatId).catch(() => false);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// LIVE INCIDENT (2026-12), direct instruction - "tell me exactly who is
// on that list now" - read-only, the Important WhatsApp page's own
// toolbar sheet. Removal reuses the EXISTING POST route right below
// (same audit-logged addToNeverAuto/removeFromNeverAuto path), never a
// second copy of that logic.
router.get('/hr-assistant/never-auto-list', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const items = await whatsappAssistant.listNeverAutoWithNames();
    res.json({ items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/whatsapp-never-auto', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { chatId, enabled } = req.body || {};
    if (!chatId || typeof enabled !== 'boolean') {
      return res.status(400).json({ error: 'chatId and a boolean enabled are required' });
    }
    const name = await whatsappAssistant.resolveSenderName(chatId).catch(() => null);
    const auditOpts = { name: name || chatId, source: 'owner-ui' };
    const ok = enabled ? await whatsappAssistant.addToNeverAuto(chatId, auditOpts) : await whatsappAssistant.removeFromNeverAuto(chatId, auditOpts);
    res.json({ ok, enabled });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/hr-assistant/subh-notifications/dismiss', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  await whatsappAssistant.dismissSystemNotices();
  await hrAuthAlerts.clearAuthAlerts();
  res.json({ ok: true });
});

// "Together We Can" sync (2026-11, new feature) - owner-only, every route
// gated exactly like every other owner-only route on this router
// (memoryService.isOwner(req.hrUser.email)). Zero AI/Claude calls - pure
// deterministic data sync (src/aiAssistant/togetherWeCanService.js).

// Live bug fix (2026-11), direct instruction - Preview's diff/warning
// messages only ever named an Emp Code ("AR001: status ACTIVE ->
// INACTIVE"), never the employee's real NAME the owner actually
// recognizes at a glance. Best-effort name enrichment lives here, at the
// route layer (via the already-cached employee directory), not inside
// togetherWeCanService.js - keeps that module's own messages Emp-Code-
// only and simple to assert on in its deterministic test suite; a
// directory lookup failure here never breaks Preview, it just falls back
// to the Emp-Code-only wording.
async function twcEmployeeNameMap() {
  try {
    const { employees } = await employeeService.getEmployeeData();
    return new Map(employees.map((e) => [e.employeeId, e.name]));
  } catch (err) { return new Map(); }
}
function twcEnrichMessage(message, empCode, nameMap) {
  if (!empCode) return message;
  const name = nameMap.get(empCode);
  if (!name) return message;
  return message.replace(empCode + ':', name + ' (' + empCode + '):');
}
function twcEnrichPreview(preview, nameMap) {
  const changed = preview.changedSinceLastSync || { count: 0, items: [] };
  const items = changed.items.map((i) => Object.assign({}, i, { message: twcEnrichMessage(i.message, i.empCode, nameMap) }));
  const warnings = (preview.warnings || []).map((w) => Object.assign({}, w, { message: twcEnrichMessage(w.message, w.empCode, nameMap) }));
  return Object.assign({}, preview, { changedSinceLastSync: Object.assign({}, changed, { items }), warnings });
}
router.get('/hr-assistant/together-we-can/preview', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const [preview, nameMap] = await Promise.all([
      togetherWeCanService.buildPreview({ forceRefresh: true }),
      twcEmployeeNameMap()
    ]);
    res.json(twcEnrichPreview(preview, nameMap));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/hr-assistant/together-we-can/sync-now', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    res.json(await togetherWeCanService.sendFullSync({ triggeredBy: 'manual:' + req.hrUser.email }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Background-job versions of Preview/Sync now (2026-11, direct
// instruction) - "long work runs as a background job with status
// polling like Backup now / WhatsApp documents so the connection is
// never cut." Same start+status shape as diag/full-backup and whatsapp/
// send-test-document above; the synchronous GET /preview and POST
// /sync-now routes above are left exactly as they were (still used
// as-is by the daily auto-sync tick and any other direct caller) -
// these are additive, new entry points for the owner's own buttons.
router.post('/hr-assistant/together-we-can/preview/start', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    res.json(await togetherWeCanService.startPreviewJob());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.get('/hr-assistant/together-we-can/preview/status/:jobId', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    let job = await togetherWeCanService.getJob(req.params.jobId);
    if (!job) return res.status(404).json({ error: 'No preview job found with that id (it may have expired).' });
    // Same employee-name enrichment the synchronous GET /preview route
    // already applies - done here, once, on the way out, rather than
    // inside the job runner (which has no reason to know about this
    // route-level presentation concern).
    if (job.status === 'done' && job.result) {
      const nameMap = await twcEmployeeNameMap();
      job = Object.assign({}, job, { result: twcEnrichPreview(job.result, nameMap) });
    }
    res.json(job);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/together-we-can/sync-now/start', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    res.json(await togetherWeCanService.startSyncJob({ triggeredBy: 'manual:' + req.hrUser.email }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.get('/hr-assistant/together-we-can/sync-now/status/:jobId', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const job = await togetherWeCanService.getJob(req.params.jobId);
    if (!job) return res.status(404).json({ error: 'No sync job found with that id (it may have expired).' });
    res.json(job);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/hr-assistant/together-we-can/test-one', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { employeeId } = req.body || {};
    if (!employeeId) return res.status(400).json({ error: 'employeeId is required.' });
    res.json(await togetherWeCanService.sendTestOne({ employeeId }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/hr-assistant/together-we-can/history', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const [history, nameMap] = await Promise.all([togetherWeCanService.listHistory(), twcEmployeeNameMap()]);
    // Item 4(b) (2026-11), direct instruction - the sync history detail
    // sheet's summary names each changed employee ("Tathagata Sengupta
    // (AR00xxxx): ...") - same best-effort name enrichment as Preview,
    // applied here to each entry's own changedItems.
    const enriched = history.map((h) => Object.assign({}, h, {
      changedItems: (h.changedItems || []).map((i) => Object.assign({}, i, { message: twcEnrichMessage(i.message, i.empCode, nameMap) }))
    }));
    res.json({ history: enriched });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Live bug fix (2026-11), direct instruction - the persistent "Together We
// Can sync failed — <reason>" Action-needed-style card the Integrations
// page loads on open (and after any failed sync), so a failure is never
// only an easy-to-miss toast. Cleared automatically the moment a later
// sync (manual or auto) succeeds - see togetherWeCanService.clearFailure.
router.get('/hr-assistant/together-we-can/failure', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    res.json({ failure: await togetherWeCanService.getFailure() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// "Field mapping" (2026-11, new feature, direct instruction after the live
// header-mismatch bug) - which real Employee_Master header each of the 4
// API fields reads from, owner-editable from a dropdown of the LIVE row-4
// headers (getHeaderList is mapping-independent, so this works even while
// the currently-saved mapping is broken - exactly this bug's own repro).
// LIVE BUG FIX (2026-11, direct instruction) - getFieldMapping() (fast,
// Redis-only) and getHeaderList() (now cached/backgrounded, see its own
// comment) are still fetched together, but neither can block the other
// from landing, and getHeaderList() itself never throws anymore (it
// reports a failure in its own return value instead) - this route now
// always returns valid JSON with the saved mapping intact, even on a
// live-sheet read failure.
// ?refreshHeaders=1 - the Field mapping page's own Retry button, after a
// failed/stale header load - forces a genuinely fresh live read instead
// of re-serving the same cached (possibly empty) result.
router.get('/hr-assistant/together-we-can/field-mapping', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const [mapping, headerResult] = await Promise.all([
      togetherWeCanService.getFieldMapping(),
      togetherWeCanService.getHeaderList({ forceRefresh: req.query.refreshHeaders === '1' })
    ]);
    res.json({ mapping, headers: headerResult.headers, headersStale: headerResult.stale, headersError: headerResult.error || null });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/hr-assistant/together-we-can/field-mapping', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { empCode, status, hodId, reportingDoerId } = req.body || {};
    res.json(await togetherWeCanService.saveFieldMapping({ empCode, status, hodId, reportingDoerId }));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/hr-assistant/together-we-can/settings', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    res.json(await togetherWeCanService.getSettings());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/hr-assistant/together-we-can/settings', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const { enabled, time } = req.body || {};
    res.json(await togetherWeCanService.saveSettings({ enabled, time }));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Employee picker for "Test with one employee" - name/company enrichment
// (best-effort, via the already-cached employee directory) happens here,
// not inside togetherWeCanService.js, so that module's own test surface
// stays limited to mocking sheetsAuth alone.
router.get('/hr-assistant/together-we-can/employees', async (req, res) => {
  if (!memoryService.isOwner(req.hrUser.email)) return res.status(403).json({ error: 'Not authorized.' });
  try {
    const candidates = await togetherWeCanService.listPickerCandidates();
    let byId = new Map();
    try {
      const { employees } = await employeeService.getEmployeeData();
      byId = new Map(employees.map((e) => [e.employeeId, e]));
    } catch (err) { /* best effort - picker still works with just Emp Code if the directory lookup fails */ }
    const results = candidates.map((c) => {
      const emp = byId.get(c.employeeId);
      return { employeeId: c.employeeId, name: (emp && emp.name) || c.employeeId, company: emp && emp.company, statusRaw: c.statusRaw };
    });
    res.json({ results });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
// ISSUE 2(b) (2026-11) - exported ONLY so scripts/check-letter-settings.js
// can unit-test the generic timeout mechanism itself (a tiny ms value, not
// the real 30s production constant - no test ever actually waits 30s for
// this) without needing a real hung Drive/Gmail call to prove it works.
module.exports.withTimeout = withTimeout;
// Point 3 (2026-11), direct instruction - exported ONLY for
// scripts/check-letter-settings.js to unit-test the shared "cached
// answers for dashboard" mechanism directly, same convention as
// withTimeout right above.
module.exports.cacheGoodDashboardResponse = cacheGoodDashboardResponse;
module.exports.staleDashboardResponseOr = staleDashboardResponseOr;
