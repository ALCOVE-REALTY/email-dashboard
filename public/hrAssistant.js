// HR Assistant (AI agent) - a self-contained addition to the existing
// Workforce Intelligence app. Talks to POST /api/workforce/hr-assistant/chat
// (src/aiAssistant/), renders whatever { reply, card, actions } comes back,
// and reuses this page's own setView()/VIEWS (defined in workforce.js,
// loaded just before this file) for any "open X view" action instead of
// duplicating navigation logic.
(function () {
  const btn = document.getElementById('hrAssistantBtn');
  const panel = document.getElementById('hrAssistantPanel');
  const closeBtn = document.getElementById('hrAssistantCloseBtn');
  const messagesEl = document.getElementById('hrAssistantMessages');
  // Task 6 (2026-11) - a plain <div> now, not a <form> (see workforce.html)
  // - kept the name `form` to avoid touching every line below that already
  // refers to it.
  const form = document.getElementById('hrAssistantForm');
  const input = document.getElementById('assistantQuestion');
  // Task 3 (2026-11) - `input` is a <textarea> now (see workforce.html's
  // own comment); grows with its content up to the CSS max-height (kept in
  // sync with .wf-ai-input-pill textarea's own max-height, 104px) and no
  // further, then scrolls internally. Resetting height to 'auto' first is
  // required every time - a textarea's scrollHeight only ever reports
  // "big enough to fit the content at the CURRENT height" otherwise, so it
  // would never shrink back down after deleting text.
  function autoResizeAssistantInput() {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 104) + 'px';
  }
  input.addEventListener('input', autoResizeAssistantInput);
  const plusBtn = document.getElementById('hrAssistantPlusBtn');
  const micBtn = document.getElementById('hrAssistantMicBtn');
  const attachmentChip = document.getElementById('hrAssistantAttachmentChip');
  const attachmentName = document.getElementById('hrAssistantAttachmentName');
  const attachmentRemoveBtn = document.getElementById('hrAssistantAttachmentRemove');
  const cameraInput = document.getElementById('hrAssistantCameraInput');
  const photoInput = document.getElementById('hrAssistantPhotoInput');
  const fileInput = document.getElementById('hrAssistantFileInput');
  const sheetBackdrop = document.getElementById('hrAssistantSheetBackdrop');
  const sheet = document.getElementById('hrAssistantSheet');
  const sheetHandle = document.getElementById('hrAssistantSheetHandle');
  const sheetCloseBtn = document.getElementById('hrAssistantSheetCloseBtn');
  const tileCamera = document.getElementById('hrAssistantTileCamera');
  const tilePhotos = document.getElementById('hrAssistantTilePhotos');
  const tileFiles = document.getElementById('hrAssistantTileFiles');
  const historyBtn = document.getElementById('hrAssistantHistoryBtn');
  const newChatBtn = document.getElementById('hrAssistantNewChatBtn');
  const historySheetBackdrop = document.getElementById('hrHistorySheetBackdrop');
  const historySheet = document.getElementById('hrHistorySheet');
  const historySheetCloseBtn = document.getElementById('hrHistorySheetCloseBtn');
  const historySheetSearch = document.getElementById('hrHistorySheetSearch');
  const historySheetSearchClear = document.getElementById('hrHistorySheetSearchClear');
  const historySheetList = document.getElementById('hrHistorySheetList');
  const historyViewAllBtn = document.getElementById('hrHistoryViewAllBtn');
  const historyFullPanel = document.getElementById('hrHistoryFullPanel');
  const historyFullBackBtn = document.getElementById('hrHistoryFullBackBtn');
  const historyFullCloseBtn = document.getElementById('hrHistoryFullCloseBtn');
  const historyFullSearch = document.getElementById('hrHistoryFullSearch');
  const historyFullSearchClear = document.getElementById('hrHistoryFullSearchClear');
  const historyFullList = document.getElementById('hrHistoryFullList');
  const historyClearAllBtn = document.getElementById('hrHistoryClearAllBtn');
  const reportViewOverlay = document.getElementById('hrReportViewOverlay');
  const reportViewTitle = document.getElementById('hrReportViewTitle');
  const reportViewMeta = document.getElementById('hrReportViewMeta');
  const reportViewTable = document.getElementById('hrReportViewTable');
  const reportViewTotal = document.getElementById('hrReportViewTotal');
  const reportViewCloseBtn = document.getElementById('hrReportViewCloseBtn');
  const reportViewDownloadBtn = document.getElementById('hrReportViewDownloadBtn');
  // SUBH Phase 1 redesign - Home / Important Communications / conversation
  // detail, all living inside this same panel (see workforce.html's own
  // comment on hrCommsHead/hrTodayUpdatesCard/hrCommsHubPage/hrConvoPage).
  const homeHead = document.querySelector('.wf-ai-panel-head:not(.wf-comms-head)');
  const commsHead = document.getElementById('hrCommsHead');
  const commsBackBtn = document.getElementById('hrCommsBackBtn');
  const commsHeadIcon = document.getElementById('hrCommsHeadIcon');
  const commsHeadTitle = document.getElementById('hrCommsHeadTitle');
  const commsHeadSubtitle = document.getElementById('hrCommsHeadSubtitle');
  const commsHeadBadge = document.getElementById('hrCommsHeadBadge');
  // TASK 4 (2026-11) + its follow-up, direct instruction - the "SUBH
  // Settings" page frame (relocateRealTopbarForSettingsSubpage(),
  // setBodyLockSuspendedForSettingsSubpage(), realTopbar/
  // realTopbarHomeAnchor) is gone: all 8 settings sub-pages are now normal
  // top-level .wf-view pages reached by closing this panel first, so
  // #wfTopbar never needs to be physically relocated into it anymore - it
  // always stays in its one normal spot in .wf-shell.
  const todayUpdatesCard = document.getElementById('hrTodayUpdatesCard');
  const todayUpdatesBadge = document.getElementById('hrTodayUpdatesBadge');
  // Task 4 (2026-10-28) - Important Communications hub: a hub page (two
  // tappable rows, mirroring hrHubPage below) plus two dedicated
  // sub-pages, replacing the old single page that stacked a mail card and
  // a capped WhatsApp list together.
  const commsHubPage = document.getElementById('hrCommsHubPage');
  const commsHubMailTile = document.getElementById('hrCommsHubMailTile');
  const commsHubMailBadge = document.getElementById('hrCommsHubMailBadge');
  const commsHubWaTile = document.getElementById('hrCommsHubWaTile');
  const commsHubWaBadge = document.getElementById('hrCommsHubWaBadge');
  const commsSystemStrip = document.getElementById('hrCommsSystemStrip');
  const commsMailPage = document.getElementById('hrCommsMailPage');
  const commsMailCard = document.getElementById('hrCommsMailCard');
  const commsWaAllPage = document.getElementById('hrCommsWaAllPage');
  const commsWaAllList = document.getElementById('hrCommsWaAllList');
  const commsWaAllSearch = document.getElementById('hrCommsWaAllSearch');
  const commsWaAllSearchClear = document.getElementById('hrCommsWaAllSearchClear');
  const openFlowsBtn = document.getElementById('hrOpenFlowsBtn');
  const openFlowsBadge = document.getElementById('hrOpenFlowsBadge');
  const openFlowsPage = document.getElementById('hrOpenFlowsPage');
  const openFlowsList = document.getElementById('hrOpenFlowsList');
  // Task 6 (2026-11) - "Attendance Requests" (upgrades the Open flows
  // entry point above, same icon slot - openFlowsBtn now opens this page
  // instead, see its click handler further down).
  const attnPage = document.getElementById('hrAttendanceRequestsPage');
  const attnMonthSelect = document.getElementById('hrAttnMonthSelect');
  const attnStatusChips = document.getElementById('hrAttnStatusChips');
  const attnTypeChips = document.getElementById('hrAttnTypeChips');
  const attnCountLabel = document.getElementById('hrAttnCountLabel');
  const attnExportExcel = document.getElementById('hrAttnExportExcel');
  const attnExportPdf = document.getElementById('hrAttnExportPdf');
  const attnList = document.getElementById('hrAttnList');
  // Task 6 - "Action needed" unified inbox
  const actionNeededBtn = document.getElementById('hrActionNeededBtn');
  const actionNeededBadge = document.getElementById('hrActionNeededBadge');
  const actionNeededPage = document.getElementById('hrActionNeededPage');
  const actionNeededChips = document.getElementById('hrActionNeededChips');
  const actionNeededList = document.getElementById('hrActionNeededList');
  // Task 5 - growing templates
  const templatesBtn = document.getElementById('hrTemplatesBtn');
  const templatesPage = document.getElementById('hrTemplatesPage');
  const templatesList = document.getElementById('hrTemplatesList');
  const templateSheetBackdrop = document.getElementById('hrTemplateSheetBackdrop');
  const templateSheet = document.getElementById('hrTemplateSheet');
  const templateSheetCloseBtn = document.getElementById('hrTemplateSheetCloseBtn');
  const templateSheetCancelBtn = document.getElementById('hrTemplateSheetCancelBtn');
  const templateSheetSaveBtn = document.getElementById('hrTemplateSheetSaveBtn');
  const templateSheetTitle = document.getElementById('hrTemplateSheetTitle');
  const templateTopicInput = document.getElementById('hrTemplateTopic');
  const templateWhenToUseInput = document.getElementById('hrTemplateWhenToUse');
  // Task 1 (2026-10-28) - one textarea per language, generated from
  // whichever one the owner actually typed.
  const templateReplyEnglishInput = document.getElementById('hrTemplateReplyEnglish');
  const templateReplyBanglishInput = document.getElementById('hrTemplateReplyBanglish');
  const templateReplyHinglishInput = document.getElementById('hrTemplateReplyHinglish');
  // Delivery log (Robustness pass, Pass 2, 2026-11, direct instruction)
  const deliveryLogBtn = document.getElementById('hrDeliveryLogBtn');
  const deliveryLogBadge = document.getElementById('hrDeliveryLogBadge');
  const deliveryLogPage = document.getElementById('hrDeliveryLogPage');
  const deliveryLogDeliveredLabel = document.getElementById('hrDlogDeliveredLabel');
  const deliveryLogDeliveredCount = document.getElementById('hrDlogDeliveredCount');
  const deliveryLogNotDeliveredCount = document.getElementById('hrDlogNotDeliveredCount');
  const deliveryLogChips = document.getElementById('hrDlogChips');
  const deliveryLogDateChipLabel = document.getElementById('hrDlogDateChipLabel');
  const deliveryLogDateInput = document.getElementById('hrDlogDateInput');
  const deliveryLogList = document.getElementById('hrDlogList');
  const deliveryLogOlderLoading = document.getElementById('hrDlogOlderLoading');
  const deliveryLogOlderSpinner = document.getElementById('hrDlogOlderSpinner');
  const deliveryLogOlderText = document.getElementById('hrDlogOlderText');
  const deliveryLogOlderRetryBtn = document.getElementById('hrDlogOlderRetryBtn');
  const deliveryLogReconcileBtn = document.getElementById('hrDlogReconcileBtn');
  const deliveryLogExportBackdrop = document.getElementById('hrDlogExportBackdrop');
  const deliveryLogExportSheet = document.getElementById('hrDlogExportSheet');
  const deliveryLogExportFrom = document.getElementById('hrDlogExportFrom');
  const deliveryLogExportTo = document.getElementById('hrDlogExportTo');
  const deliveryLogExportBtn = document.getElementById('hrDlogExportBtn');
  const commsHeadExportBtn = document.getElementById('hrCommsHeadExportBtn');
  const templateGenerateBtn = document.getElementById('hrTemplateGenerateBtn');
  const templateVersionsNote = document.getElementById('hrTemplateVersionsNote');
  // Task 2 (2026-10-28) - site aliases + new site detection
  const siteAliasesBadge = document.getElementById('hrSiteAliasesBadge');
  // TASK 4 (2026-11) - siteAliasesPage (the OLD panel-page container ref)
  // removed: that page moved out of the panel into its own top-level
  // view, no longer toggled via setPanelView at all.
  const siteAliasesList = document.getElementById('hrSiteAliasesList');
  const newSitesList = document.getElementById('hrNewSitesList');
  const siteAliasAddBtn = document.getElementById('hrSiteAliasAddBtn');
  const siteAliasSheetBackdrop = document.getElementById('hrSiteAliasSheetBackdrop');
  const siteAliasSheet = document.getElementById('hrSiteAliasSheet');
  const siteAliasSheetCloseBtn = document.getElementById('hrSiteAliasSheetCloseBtn');
  const siteAliasSheetCancelBtn = document.getElementById('hrSiteAliasSheetCancelBtn');
  const siteAliasSheetSaveBtn = document.getElementById('hrSiteAliasSheetSaveBtn');
  const siteAliasInput = document.getElementById('hrSiteAliasInput');
  const siteAliasSiteValueInput = document.getElementById('hrSiteAliasSiteValueInput');
  const siteAliasSheetTitle = document.getElementById('hrSiteAliasSheetTitle');
  // Department names - full parity with site aliases above (2026-10-30)
  const deptAliasesBadge = document.getElementById('hrDeptAliasesBadge');
  // TASK 4 (2026-11) - deptAliasesPage removed, same reasoning as
  // siteAliasesPage above.
  const deptAliasesList = document.getElementById('hrDeptAliasesList');
  const newDeptsList = document.getElementById('hrNewDeptsList');
  const deptAliasAddBtn = document.getElementById('hrDeptAliasAddBtn');
  const deptAliasSheetBackdrop = document.getElementById('hrDeptAliasSheetBackdrop');
  const deptAliasSheet = document.getElementById('hrDeptAliasSheet');
  const deptAliasSheetCloseBtn = document.getElementById('hrDeptAliasSheetCloseBtn');
  const deptAliasSheetCancelBtn = document.getElementById('hrDeptAliasSheetCancelBtn');
  const deptAliasSheetSaveBtn = document.getElementById('hrDeptAliasSheetSaveBtn');
  const deptAliasInput = document.getElementById('hrDeptAliasInput');
  const deptAliasDeptValueInput = document.getElementById('hrDeptAliasDeptValueInput');
  const deptAliasSheetTitle = document.getElementById('hrDeptAliasSheetTitle');
  // Company location names (2026-11-24) - full parity with site/dept aliases above
  const companyLocAliasesBadge = document.getElementById('hrCompanyLocAliasesBadge');
  const companyLocAliasesList = document.getElementById('hrCompanyLocAliasesList');
  const newCompanyLocsList = document.getElementById('hrNewCompanyLocsList');
  const companyLocAliasAddBtn = document.getElementById('hrCompanyLocAliasAddBtn');
  const companyLocAliasSheetBackdrop = document.getElementById('hrCompanyLocAliasSheetBackdrop');
  const companyLocAliasSheet = document.getElementById('hrCompanyLocAliasSheet');
  const companyLocAliasSheetCloseBtn = document.getElementById('hrCompanyLocAliasSheetCloseBtn');
  const companyLocAliasSheetCancelBtn = document.getElementById('hrCompanyLocAliasSheetCancelBtn');
  const companyLocAliasSheetSaveBtn = document.getElementById('hrCompanyLocAliasSheetSaveBtn');
  const companyLocAliasInput = document.getElementById('hrCompanyLocAliasInput');
  const companyLocAliasValueInput = document.getElementById('hrCompanyLocAliasValueInput');
  const companyLocAliasSheetTitle = document.getElementById('hrCompanyLocAliasSheetTitle');
  // Company details (TASK 1e, 2026-11) - flat list, no alias-groups: one
  // card per real HR Company value, edit-only.
  // TASK 4 (2026-11) - companyDetailsPage removed, same reasoning as
  // siteAliasesPage above.
  const companyDetailsList = document.getElementById('hrCompanyDetailsList');
  const letterLogoRow = document.getElementById('hrLetterLogoRow');
  const letterLogoFileInput = document.getElementById('hrLetterLogoFileInput');
  const companyDetailSheetBackdrop = document.getElementById('hrCompanyDetailSheetBackdrop');
  const companyDetailSheet = document.getElementById('hrCompanyDetailSheet');
  const companyDetailSheetCloseBtn = document.getElementById('hrCompanyDetailSheetCloseBtn');
  const companyDetailSheetCancelBtn = document.getElementById('hrCompanyDetailSheetCancelBtn');
  const companyDetailSheetSaveBtn = document.getElementById('hrCompanyDetailSheetSaveBtn');
  const companyDetailSheetTitle = document.getElementById('hrCompanyDetailSheetTitle');
  const companyCodeInput = document.getElementById('hrCompanyCodeInput');
  const companyAddressInput = document.getElementById('hrCompanyAddressInput');
  const companyCinInput = document.getElementById('hrCompanyCinInput');
  const companyPhoneInput = document.getElementById('hrCompanyPhoneInput');
  const companyEmailInput = document.getElementById('hrCompanyEmailInput');
  const companyWebsiteInput = document.getElementById('hrCompanyWebsiteInput');
  const companyDetailSheetErr = document.getElementById('hrCompanyDetailSheetErr');
  // PHASE 2 (2026-11), direct instruction - accountsEmails[]: reuses
  // createMailChipField (defined in public/workforce.js, loaded before
  // this file - already the exact same convention autoCcField/wfCcField/
  // wfAlsoToField below use), never a new chip widget.
  // TASK 3 (2026-11), direct instruction - Accounts emails selects from
  // the employee list only, never an outside/free-typed address.
  const companyAccountsEmailsField = createMailChipField('hrCompanyAccountsEmailsChipInput', 'hrCompanyAccountsEmailsInput', 'hrCompanyAccountsEmailsSuggest', { directoryOnly: true });
  // Letter settings (TASK 1c, 2026-11) - Ref No. format, letter codes,
  // counters, Letter Register link.
  // TASK 4 (2026-11) - letterSettingsPage removed, same reasoning as
  // siteAliasesPage above.
  const letterRefFormatInput = document.getElementById('hrLetterRefFormatInput');
  const letterRefFormatPreview = document.getElementById('hrLetterRefFormatPreview');
  const letterRefFormatChips = document.getElementById('hrLetterRefFormatChips');
  const letterRefFormatErr = document.getElementById('hrLetterRefFormatErr');
  const letterRefFormatSaveBtn = document.getElementById('hrLetterRefFormatSaveBtn');
  const letterTestEmployeeInput = document.getElementById('hrLetterTestEmployeeInput');
  const letterTestEmployeeSuggest = document.getElementById('hrLetterTestEmployeeSuggest');
  // TASK 6 (2026-11), direct instruction - switched from
  // wfKeepSuggestAboveKeyboard to wfKeepSuggestFixedAboveKeyboard (same
  // file, see its own comment): the dropdown was going invisible while
  // the keyboard was open, same root cause as the Organization Chart
  // search box used to have before it moved to fixed positioning - this
  // reuses that exact technique. ipWhatsappEmployeeSuggest (the other
  // caller of the OLD function) is untouched.
  const letterTestEmployeeReposition = window.wfKeepSuggestFixedAboveKeyboard
    ? window.wfKeepSuggestFixedAboveKeyboard(letterTestEmployeeSuggest, letterTestEmployeeInput)
    : function () {};
  const letterTestEmployeeErr = document.getElementById('hrLetterTestEmployeeErr');
  const letterTestEmployeeChipInput = document.getElementById('hrLetterTestEmployeeChipInput');
  const letterCodesList = document.getElementById('hrLetterCodesList');
  const letterCountersList = document.getElementById('hrLetterCountersList');
  const letterRegisterRow = document.getElementById('hrLetterRegisterRow');
  const letterDuplicateCodeWarnings = document.getElementById('hrLetterDuplicateCodeWarnings');
  const letterMissingTemplatesSection = document.getElementById('hrLetterMissingTemplatesSection');
  const letterMissingTemplatesList = document.getElementById('hrLetterMissingTemplatesList');
  const letterCounterSheetBackdrop = document.getElementById('hrLetterCounterSheetBackdrop');
  const letterCounterSheet = document.getElementById('hrLetterCounterSheet');
  const letterCounterSheetCloseBtn = document.getElementById('hrLetterCounterSheetCloseBtn');
  const letterCounterSheetCancelBtn = document.getElementById('hrLetterCounterSheetCancelBtn');
  const letterCounterSheetSaveBtn = document.getElementById('hrLetterCounterSheetSaveBtn');
  const letterCounterSheetTitle = document.getElementById('hrLetterCounterSheetTitle');
  const letterCounterNextInput = document.getElementById('hrLetterCounterNextInput');
  const letterCounterSheetErr = document.getElementById('hrLetterCounterSheetErr');
  // Field mapping review (2026-11, direct instruction).
  const fieldMappingSheetBackdrop = document.getElementById('hrFieldMappingSheetBackdrop');
  const fieldMappingSheet = document.getElementById('hrFieldMappingSheet');
  const fieldMappingSheetCloseBtn = document.getElementById('hrFieldMappingSheetCloseBtn');
  const fieldMappingSheetCancelBtn = document.getElementById('hrFieldMappingSheetCancelBtn');
  const fieldMappingSheetSaveBtn = document.getElementById('hrFieldMappingSheetSaveBtn');
  const fieldMappingSheetTitle = document.getElementById('hrFieldMappingSheetTitle');
  const fieldMappingList = document.getElementById('hrFieldMappingList');
  const fieldMappingSheetErr = document.getElementById('hrFieldMappingSheetErr');
  // AI usage (2026-11, direct instruction) - read-only spend summary.
  // TASK 4 (2026-11) - aiUsagePage removed, same reasoning as
  // siteAliasesPage above.
  const aiUsageChips = document.getElementById('hrAiUsageChips');
  const aiUsageChipsYear = document.getElementById('hrAiUsageChipsYear'); // TASK 2 (2026-11) - "This year", its own row
  const aiUsageLiveTotal = document.getElementById('hrAiUsageLiveTotal');
  const aiUsageTestTotal = document.getElementById('hrAiUsageTestTotal');
  const aiUsageGrandTotal = document.getElementById('hrAiUsageGrandTotal');
  const aiUsageFeatureList = document.getElementById('hrAiUsageFeatureList');
  // Data & backups (item 4, 2026-11) - Backup now, recent backups,
  // Restore from backup.
  // TASK 4 (2026-11) - dataBackupsPage removed, same reasoning as
  // siteAliasesPage above.
  const backupNowBtn = document.getElementById('hrBackupNowBtn');
  const backupNowResult = document.getElementById('hrBackupNowResult');
  const backupDailyStatus = document.getElementById('hrBackupDailyStatus');
  const backupRecentList = document.getElementById('hrBackupRecentList');
  const healthLagEl = document.getElementById('hrHealthLag');
  const healthMemEl = document.getElementById('hrHealthMem');
  const healthUptimeEl = document.getElementById('hrHealthUptime');
  const healthKvEl = document.getElementById('hrHealthKv');
  const healthUpdatedAtEl = document.getElementById('hrHealthUpdatedAt');
  // Alerts history overhaul (2026-12), commit 6, direct instruction.
  const alertsActiveLineEl = document.getElementById('hrAlertsActiveLine');
  const alertsHistoryWeekBadgeEl = document.getElementById('hrAlertsHistoryWeekBadge');
  const dataBackupsAlertsBadgeEl = document.getElementById('hrDataBackupsAlertsBadge');
  const alertsHistoryBtnEl = document.getElementById('hrAlertsHistoryBtn');
  const alertsHistoryBackdropEl = document.getElementById('hrAlertsHistoryBackdrop');
  const alertsHistorySheetEl = document.getElementById('hrAlertsHistorySheet');
  const alertsHistoryCloseBtnEl = document.getElementById('hrAlertsHistoryCloseBtn');
  const alertsHistoryChipsEl = document.getElementById('hrAlertsHistoryChips');
  const alertsHistoryListEl = document.getElementById('hrAlertsHistoryList');
  const healthRestartsEl = document.getElementById('hrHealthRestarts');
  const healthProcessLineEl = document.getElementById('hrHealthProcessLine');
  const healthRecentShutdownsEl = document.getElementById('hrHealthRecentShutdowns');
  const healthPollSkipsEl = document.getElementById('hrHealthPollSkips');
  const healthKvCommandsEl = document.getElementById('hrHealthKvCommands');
  const jobHeartbeatsList = document.getElementById('hrJobHeartbeatsList');
  const healthWaV1El = document.getElementById('hrHealthWaV1');
  const healthWaV1StatusEl = document.getElementById('hrHealthWaV1Status');
  const healthWaV1DecryptEl = document.getElementById('hrHealthWaV1Decrypt');
  const healthWaV1DupesEl = document.getElementById('hrHealthWaV1Dupes');
  const healthWaV1WebhookEl = document.getElementById('hrHealthWaV1Webhook');
  const healthWaV1DiagEl = document.getElementById('hrHealthWaV1Diag');
  // UI fix (2026-11), direct instruction - the 4 compact summary cards
  // (and their read-only detail sheets) that replaced the long inline
  // text sections above on the Data & Backups page.
  const processRestartsCard = document.getElementById('hrProcessRestartsCard');
  const processRestartsSub = document.getElementById('hrProcessRestartsSub');
  const processRestartsBackdrop = document.getElementById('hrProcessRestartsBackdrop');
  const processRestartsSheet = document.getElementById('hrProcessRestartsSheet');
  const processRestartsCloseBtn = document.getElementById('hrProcessRestartsCloseBtn');
  const incomingPipelineCard = document.getElementById('hrIncomingPipelineCard');
  const incomingPipelineSub = document.getElementById('hrIncomingPipelineSub');
  const incomingPipelineBackdrop = document.getElementById('hrIncomingPipelineBackdrop');
  const incomingPipelineSheet = document.getElementById('hrIncomingPipelineSheet');
  const incomingPipelineCloseBtn = document.getElementById('hrIncomingPipelineCloseBtn');
  const gatewayDiagCard = document.getElementById('hrGatewayDiagCard');
  const gatewayDiagSub = document.getElementById('hrGatewayDiagSub');
  const gatewayDiagBackdrop = document.getElementById('hrGatewayDiagBackdrop');
  const gatewayDiagSheet = document.getElementById('hrGatewayDiagSheet');
  const gatewayDiagCloseBtn = document.getElementById('hrGatewayDiagCloseBtn');
  // UI fix (2026-12), direct instruction, item 4 - gateway status pill
  // on the Important WhatsApp page.
  const gatewayStatusPill = document.getElementById('hrGatewayStatusPill');
  const gatewayStatusLabel = document.getElementById('hrGatewayStatusLabel');
  const gatewayStatusSince = document.getElementById('hrGatewayStatusSince');
  const gatewayStatusBackdrop = document.getElementById('hrGatewayStatusBackdrop');
  const gatewayStatusSheet = document.getElementById('hrGatewayStatusSheet');
  const gatewayStatusCloseBtn = document.getElementById('hrGatewayStatusCloseBtn');
  const gatewayStatusDetail = document.getElementById('hrGatewayStatusDetail');
  const maintenanceJobsCard = document.getElementById('hrMaintenanceJobsCard');
  const maintenanceJobsSub = document.getElementById('hrMaintenanceJobsSub');
  const maintenanceJobsBackdrop = document.getElementById('hrMaintenanceJobsBackdrop');
  const maintenanceJobsSheet = document.getElementById('hrMaintenanceJobsSheet');
  const maintenanceJobsCloseBtn = document.getElementById('hrMaintenanceJobsCloseBtn');
  // Runbook (Part A point 6, 2026-11-25, direct instruction).
  const openRunbookBtn = document.getElementById('hrOpenRunbookBtn');
  const runbookItTemplateEl = document.getElementById('hrRunbookItTemplate');
  const runbookCopyBtn = document.getElementById('hrRunbookCopyBtn');
  const backupRestoreBackdrop = document.getElementById('hrBackupRestoreBackdrop');
  const backupRestoreSheet = document.getElementById('hrBackupRestoreSheet');
  const backupRestoreCloseBtn = document.getElementById('hrBackupRestoreCloseBtn');
  const backupRestoreTitle = document.getElementById('hrBackupRestoreTitle');
  const backupRestoreBody = document.getElementById('hrBackupRestoreBody');
  // Settings history (TASK 3, 2026-11, direct instruction).
  // TASK 4 (2026-11) - settingsHistoryPage removed, same reasoning as
  // siteAliasesPage above.
  const settingsHistoryList = document.getElementById('hrSettingsHistoryList');
  const settingsHistoryRestoreBackdrop = document.getElementById('hrSettingsHistoryRestoreBackdrop');
  const settingsHistoryRestoreSheet = document.getElementById('hrSettingsHistoryRestoreSheet');
  const settingsHistoryRestoreCloseBtn = document.getElementById('hrSettingsHistoryRestoreCloseBtn');
  const settingsHistoryRestoreBody = document.getElementById('hrSettingsHistoryRestoreBody');
  // PHASE 2 (2026-11), direct instruction - "Holidays": Sundays always
  // off (computed, shown read-only) + a flat list of owner-added dates.
  const holidaysSundayNote = document.getElementById('hrHolidaysSundayNote');
  const holidaysList = document.getElementById('hrHolidaysList');
  const holidayAddBtn = document.getElementById('hrHolidayAddBtn');
  const holidaySheetBackdrop = document.getElementById('hrHolidaySheetBackdrop');
  const holidaySheet = document.getElementById('hrHolidaySheet');
  const holidaySheetCloseBtn = document.getElementById('hrHolidaySheetCloseBtn');
  const holidaySheetCancelBtn = document.getElementById('hrHolidaySheetCancelBtn');
  const holidaySheetSaveBtn = document.getElementById('hrHolidaySheetSaveBtn');
  const holidayDateInput = document.getElementById('hrHolidayDateInput');
  const holidayLabelInput = document.getElementById('hrHolidayLabelInput');
  const holidaySheetErr = document.getElementById('hrHolidaySheetErr');
  // PART A phase 1 (2026-11), direct instruction - "Data access":
  // Official/Personal/Restricted per real HR head, tap a chip to change.
  const dataAccessList = document.getElementById('hrDataAccessList');
  // TASK 2 (2026-11), direct instruction - "+Add head"/"New head found".
  const dataAccessBadge = document.getElementById('hrDataAccessBadge');
  const newHeadsFoundList = document.getElementById('hrNewHeadsFoundList');
  const addHeadBtn = document.getElementById('hrAddHeadBtn');
  const addHeadSheetBackdrop = document.getElementById('hrAddHeadSheetBackdrop');
  const addHeadSheet = document.getElementById('hrAddHeadSheet');
  const addHeadSheetCloseBtn = document.getElementById('hrAddHeadSheetCloseBtn');
  const addHeadCancelBtn = document.getElementById('hrAddHeadCancelBtn');
  const addHeadSaveBtn = document.getElementById('hrAddHeadSaveBtn');
  const addHeadSelect = document.getElementById('hrAddHeadSelect');
  const addHeadEmptyHint = document.getElementById('hrAddHeadEmptyHint');
  // PART B phase 3 (2026-11), direct instruction - "WhatsApp documents":
  // one owner-only test button, sends a small fixed PDF to the owner's
  // own WhatsApp number only.
  const hrWhatsappSendTestDocBtn = document.getElementById('hrWhatsappSendTestDocBtn');
  const hrWhatsappSendTestDocResult = document.getElementById('hrWhatsappSendTestDocResult');
  const convoPage = document.getElementById('hrConvoPage');
  const convoThread = document.getElementById('hrConvoThread');
  const convoActions = document.getElementById('hrConvoActions');
  const inputArea = document.querySelector('.wf-ai-input-area');
  // Phase 2 - Hub + Reminders
  const hubPage = document.getElementById('hrHubPage');
  const hubRemindersTile = document.getElementById('hrHubRemindersTile');
  const hubRemindersBadge = document.getElementById('hrHubRemindersBadge');
  const hubCommsTile = document.getElementById('hrHubCommsTile');
  const hubCommsBadge = document.getElementById('hrHubCommsBadge');
  const remPage = document.getElementById('hrRemPage');
  const remChips = document.getElementById('hrRemChips');
  const remSectionHeadLabel = document.getElementById('hrRemSectionHeadLabel');
  const remList = document.getElementById('hrRemList');
  // Task 3a (2026-11) - "Clear" selection mode.
  const remSectionHeadNormal = document.getElementById('hrRemSectionHeadNormal');
  const remClearBtn = document.getElementById('hrRemClearBtn');
  const remSelectBar = document.getElementById('hrRemSelectBar');
  const remSelectCancelBtn = document.getElementById('hrRemSelectCancelBtn');
  const remSelectClearBtn = document.getElementById('hrRemSelectClearBtn');
  const remSelectAllRow = document.getElementById('hrRemSelectAllRow');
  const remSelectAllCheckbox = document.getElementById('hrRemSelectAllCheckbox');
  const remAddBtn = document.getElementById('hrRemAddBtn');
  const remCompletedRow = document.getElementById('hrRemCompletedRow');
  const remCompletedBadge = document.getElementById('hrRemCompletedBadge');
  const remDetailPage = document.getElementById('hrRemDetailPage');
  const remDetailBody = document.getElementById('hrRemDetailBody');
  const remSheetBackdrop = document.getElementById('hrRemSheetBackdrop');
  const remSheet = document.getElementById('hrRemSheet');
  const remSheetTitle = document.getElementById('hrRemSheetTitle');
  const remSheetCloseBtn = document.getElementById('hrRemSheetCloseBtn');
  const remSheetCancelBtn = document.getElementById('hrRemSheetCancelBtn');
  const remSheetSaveBtn = document.getElementById('hrRemSheetSaveBtn');
  const remFieldTitle = document.getElementById('hrRemFieldTitle');
  const remFieldDetail = document.getElementById('hrRemFieldDetail');
  const remFieldDate = document.getElementById('hrRemFieldDate');
  const remFieldTime = document.getElementById('hrRemFieldTime');
  const remFieldNoTime = document.getElementById('hrRemFieldNoTime');
  const remFieldPriority = document.getElementById('hrRemFieldPriority');
  const remFieldRepeat = document.getElementById('hrRemFieldRepeat');
  // SUBH Automated Tasks
  const autoTaskBtn = document.getElementById('hrAutoTaskBtn');
  const autoTasksBar = document.getElementById('hrAutoTasksBar');
  const autoTasksBadge = document.getElementById('hrAutoTasksBadge');
  const autoListPage = document.getElementById('hrAutoListPage');
  const autoList = document.getElementById('hrAutoList');
  const autoNewBtn = document.getElementById('hrAutoNewBtn');
  const autoPage = document.getElementById('hrAutoPage');
  const autoSubject = document.getElementById('autoSubject');
  const autoSubjCount = document.getElementById('autoSubjCount');
  const autoSubjErr = document.getElementById('autoSubjErr');
  const autoAsk = document.getElementById('autoAsk');
  const autoAskErr = document.getElementById('autoAskErr');
  const autoAskExamples = document.getElementById('autoAskExamples');
  const autoAskBtn = document.getElementById('autoAskBtn');
  const autoUnderstand = document.getElementById('autoUnderstand');
  const autoSheetWrap = document.getElementById('autoSheetWrap');
  const autoSheetUrl = document.getElementById('autoSheetUrl');
  const autoSheetLoadBtn = document.getElementById('autoSheetLoadBtn');
  const autoSheetMsg = document.getElementById('autoSheetMsg');
  const autoSheetShareEmail = document.getElementById('autoSheetShareEmail');
  const autoSheetShareCopyBtn = document.getElementById('autoSheetShareCopyBtn');
  const autoSheetInfo = document.getElementById('autoSheetInfo');
  const autoGroupCard = document.getElementById('autoGroupCard');
  const autoGroupSeg = document.getElementById('autoGroupSeg');
  const autoRecSeg = document.getElementById('autoRecSeg');
  const autoRecColWrap = document.getElementById('autoRecColWrap');
  const autoRecCol = document.getElementById('autoRecCol');
  const autoSelWrap = document.getElementById('autoSelWrap');
  const autoEmpSearch = document.getElementById('autoEmpSearch');
  const autoSelAllBtn = document.getElementById('autoSelAllBtn');
  const autoSelClearBtn = document.getElementById('autoSelClearBtn');
  const autoSelCount = document.getElementById('autoSelCount');
  const autoEmpList = document.getElementById('autoEmpList');
  const autoRecHint = document.getElementById('autoRecHint');
  const autoMedSeg = document.getElementById('autoMedSeg');
  const autoMailSubjWrap = document.getElementById('autoMailSubjWrap');
  const autoMailSubj = document.getElementById('autoMailSubj');
  const autoBody = document.getElementById('autoBody');
  const autoPlaceholders = document.getElementById('autoPlaceholders');
  const autoTableToggle = document.getElementById('autoTableToggle');
  const autoTableWrap = document.getElementById('autoTableWrap');
  const autoCols = document.getElementById('autoCols');
  const autoColOrder = document.getElementById('autoColOrder');
  const autoPlaceSeg = document.getElementById('autoPlaceSeg');
  const autoAttachBtn = document.getElementById('autoAttachBtn');
  const autoAttachDropdown = document.getElementById('autoAttachDropdown');
  const autoPdfWaNote = document.getElementById('autoPdfWaNote');
  const autoDate = document.getElementById('autoDate');
  const autoTime = document.getElementById('autoTime');
  const autoRepSeg = document.getElementById('autoRepSeg');
  const autoCustomWrap = document.getElementById('autoCustomWrap');
  const autoEvery = document.getElementById('autoEvery');
  const autoCustomUnit = document.getElementById('autoCustomUnit');
  const autoWeekdaysSeg = document.getElementById('autoWeekdaysSeg');
  const autoRepRule = document.getElementById('autoRepRule');
  // TASK 1 (2026-11), direct instruction - "Sheet options"/"Outside
  // emails"/"Working day" parity port from Create Workflow.
  const autoOnlyWhereCol = document.getElementById('autoOnlyWhereCol');
  const autoOnlyWhereVal = document.getElementById('autoOnlyWhereVal');
  const autoAfterSendCol = document.getElementById('autoAfterSendCol');
  const autoAfterSendVal = document.getElementById('autoAfterSendVal');
  const autoAfterSendDate = document.getElementById('autoAfterSendDate');
  const autoSkipToNextWorkingDay = document.getElementById('autoSkipToNextWorkingDay');
  const autoScheduleNextRun = document.getElementById('autoScheduleNextRun');
  const autoSummary = document.getElementById('autoSummary');
  const autoPreviewBtn = document.getElementById('autoPreviewBtn');
  const autoTestBtn = document.getElementById('autoTestBtn');
  const autoSaveBtn = document.getElementById('autoSaveBtn');
  const autoCancelBtn = document.getElementById('autoCancelBtn');
  const autoPreviewBackdrop = document.getElementById('hrAutoPreviewBackdrop');
  const autoPreviewSheet = document.getElementById('hrAutoPreviewSheet');
  const autoPreviewCloseBtn = document.getElementById('hrAutoPreviewCloseBtn');
  const autoPreviewTitle = document.getElementById('hrAutoPreviewTitle');
  const autoPreviewBody = document.getElementById('hrAutoPreviewBody');
  // Task 2: the one shared "professional" toast stack (see showProToast)
  const proToastStack = document.getElementById('wfProToastStack');
  if (!btn || !panel) return; // this page doesn't have the assistant markup

  const history = [];
  let opened = false;
  let pendingAttachment = null; // { name } - held only in the browser, see setAttachment()
  let savedScrollY = 0;
  let currentConversationId = null;

  // Task 2 (2026-11) LIVE BUG FIX, 2nd attempt - the Task 5 (2026-11) fix
  // above (body position:fixed while the panel is open) was NOT enough on
  // live: a mobile browser's own "scroll the focused input into view"
  // behaviour, fired the instant the chat input (or any input under
  // Today's Updates) is tapped and the keyboard opens, can still nudge the
  // document even with documentElement/body both overflow:hidden AND body
  // position:fixed - and the panel used to track the app's own .wf-topbar
  // (a normal in-flow element) to sit BELOW it, so any such nudge shifted
  // where the panel's top/bottom landed for a frame, letting the real
  // dashboard underneath show through the gap. Fixed at the root instead
  // of chasing the scroll: the panel is now a literal full-screen overlay
  // (inset 0 - see .wf-ai-panel in workforce.css, unchanged) that no
  // longer tracks the topbar's position at all, so nothing it depends on
  // can be nudged out of place; its own header simply covers where the
  // app's topbar would be. The document is additionally never left
  // scrollable at all while open (overflow hidden + fixed body, pinned at
  // its saved offset, below) as a second, independent line of defence.
  function lockBodyScroll() {
    savedScrollY = window.scrollY;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    document.body.style.position = 'fixed';
    document.body.style.top = '-' + savedScrollY + 'px';
    document.body.style.left = '0';
    document.body.style.right = '0';
    document.body.style.width = '100%';
  }
  function unlockBodyScroll() {
    document.documentElement.style.overflow = '';
    document.body.style.overflow = '';
    document.body.style.position = '';
    document.body.style.top = '';
    document.body.style.left = '';
    document.body.style.right = '';
    document.body.style.width = '';
    window.scrollTo(0, savedScrollY);
  }
  // TASK 4 (2026-11) + its follow-up, direct instruction -
  // setBodyLockSuspendedForSettingsSubpage()/bodyLockSuspendedForSettingsSubpage
  // are gone: all 8 settings sub-pages are now normal top-level .wf-view
  // pages reached by closing this panel first, so <body>'s own fixed-
  // overlay lock is never suspended for them - they get native document
  // scroll the same way every other top-level page always has.

  // Keyboard handling, 2nd attempt - the viewport meta now carries
  // interactive-widget=resizes-content (see workforce.html), which on a
  // real phone browser makes the KEYBOARD itself shrink the content
  // viewport (window.innerHeight, vh, and this inset:0 panel's own box all
  // resize natively) instead of just overlaying a separate visual
  // viewport on top of an unchanged layout - so the panel's chat area
  // (flex:1) and input bar (pinned to the panel's own bottom edge, see
  // workforce.css) already shrink/sit right above the keyboard with zero
  // JS. visualViewport is kept too, belt-and-suspenders, only to correct
  // for any residual gap a browser without interactive-widget support (or
  // a mid-transition frame) might still leave - it no longer touches
  // `top` at all (the panel is always pinned to the real viewport's own
  // top edge, never the topbar's position).
  function syncPanelToViewport() {
    if (panel.hidden) return;
    const vv = window.visualViewport;
    const visibleBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
    panel.style.bottom = Math.max(0, window.innerHeight - visibleBottom) + 'px';
    scrollToBottom();
  }

  function scrollToBottom() {
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  // Two-stage loading indicator: avatar (same robot glyph as the panel
  // header, minus its decorative sparkle) beside a bubble with animated
  // dots + a label. Starts at "Thinking.." (2 dots); after 2s, if still
  // waiting, swaps to "AI is preparing your response..." (3 dots) via the
  // pending timer below - cleared by the caller the moment a real reply
  // (or error) arrives, so the second stage simply never shows if the
  // reply was already fast enough.
  const LOADING_AVATAR_SVG =
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
    '<path d="M10 3.6V5.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>' +
    '<circle cx="10" cy="2.6" r="1.1" fill="currentColor"/>' +
    '<rect x="2.6" y="5.6" width="14.8" height="12.8" rx="4.2" stroke="currentColor" stroke-width="1.8"/>' +
    '<circle cx="7.2" cy="11.4" r="1.35" fill="currentColor"/><circle cx="13" cy="11.4" r="1.35" fill="currentColor"/>' +
    '<path d="M7.8 15.2H12.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

  function addLoadingBubble() {
    const row = document.createElement('div');
    row.className = 'wf-ai-msg assistant loading m-pop';

    const inner = document.createElement('div');
    inner.className = 'wf-ai-loading-row';

    const avatar = document.createElement('span');
    avatar.className = 'wf-ai-loading-avatar';
    avatar.innerHTML = window.wiBadge ? window.wiBadge(30, null) : LOADING_AVATAR_SVG;

    const bubble = document.createElement('div');
    bubble.className = 'wf-ai-loading-bubble';
    const dots = document.createElement('span');
    dots.className = 'wf-ai-loading-dots';
    const label = document.createElement('span');
    label.className = 'wf-ai-loading-label';

    function setStage(dotCount, labelText) {
      dots.innerHTML = '';
      for (let i = 0; i < dotCount; i++) dots.appendChild(document.createElement('span'));
      label.textContent = labelText;
    }
    setStage(2, 'Thinking..');

    bubble.appendChild(dots);
    bubble.appendChild(label);
    inner.appendChild(avatar);
    inner.appendChild(bubble);
    row.appendChild(inner);
    messagesEl.appendChild(row);
    scrollToBottom();

    row._loadingTimerId = setTimeout(() => setStage(3, 'Preparing your response...'), 2000);
    return row;
  }

  function removeLoadingBubble(row) {
    clearTimeout(row._loadingTimerId);
    row.remove();
  }

  // Task 8 (2026-11) - SUBH chat box only (not WhatsApp conversations):
  // (a) long-press the sender's own message for a small Copy/Edit popup,
  // (b) a copy icon under every SUBH reply.
  // Task 1 (2026-11) LIVE BUG FIX, 2nd attempt: the first fix only
  // silenced (b) - per direct instruction, EVERY copy action in the SUBH
  // chat box (including the long-press popup's own Copy, (a)) must show
  // NO app toast at all, since Android already shows its own native
  // "Copied" bubble for every one of them.
  const MSG_COPY_ICON_SVG = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
  async function copyMsgTextSilent(text) {
    try { await navigator.clipboard.writeText(text); } catch (err) { /* clipboard API unavailable - nothing else to fall back to here */ }
  }

  // Small floating Copy/Edit popup for long-pressing one's own message -
  // lazily created once, repositioned/shown next to whichever bubble was
  // pressed. Edit puts the text back in the input (never sends it again
  // on its own); Copy uses copyMsgTextSilent now (Task 1, 2026-11, 2nd
  // attempt - see the comment above).
  let msgMenuEl = null;
  let msgMenuText = null;
  function closeMsgMenu() {
    if (msgMenuEl) msgMenuEl.hidden = true;
    msgMenuText = null;
  }
  function openMsgMenu(bubbleEl, text) {
    if (!msgMenuEl) {
      msgMenuEl = document.createElement('div');
      msgMenuEl.className = 'wf-msg-menu';
      msgMenuEl.innerHTML =
        '<button type="button" data-msg-menu-action="copy">Copy</button>' +
        '<button type="button" data-msg-menu-action="edit">Edit</button>';
      document.body.appendChild(msgMenuEl);
      msgMenuEl.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-msg-menu-action]');
        if (!btn || msgMenuText === null) return;
        if (btn.dataset.msgMenuAction === 'copy') {
          copyMsgTextSilent(msgMenuText);
        } else if (btn.dataset.msgMenuAction === 'edit') {
          // A direct consequence of the person's own tap (long-press ->
          // Edit), not an automatic update - the keyboard opening here is
          // expected, same reasoning as every other explicit-tap focus
          // elsewhere in this file.
          input.value = msgMenuText;
          autoResizeAssistantInput();
          input.focus();
        }
        closeMsgMenu();
      });
      document.addEventListener('pointerdown', (e) => {
        if (msgMenuEl && !msgMenuEl.hidden && !msgMenuEl.contains(e.target)) closeMsgMenu();
      });
      window.addEventListener('scroll', closeMsgMenu, true);
    }
    msgMenuText = text;
    msgMenuEl.hidden = false;
    const rect = bubbleEl.getBoundingClientRect();
    void msgMenuEl.offsetHeight; // ensure its own size is measured before positioning
    const menuRect = msgMenuEl.getBoundingClientRect();
    let top = rect.top - menuRect.height - 8;
    if (top < 8) top = rect.bottom + 8; // not enough room above - show below instead
    let left = rect.right - menuRect.width;
    left = Math.max(8, Math.min(left, window.innerWidth - menuRect.width - 8));
    msgMenuEl.style.top = top + 'px';
    msgMenuEl.style.left = left + 'px';
  }

  // Long-press detection (pointer events - same convention as the "Add to
  // chat" sheet's own swipe handling elsewhere in this file), delegated
  // on messagesEl since bubbles come and go dynamically. Cancelled by any
  // real movement (a scroll/swipe in progress, not a press-and-hold) past
  // a small tolerance.
  const MSG_LONG_PRESS_MS = 450;
  const MSG_LONG_PRESS_MOVE_TOLERANCE = 10;
  let msgLongPressTimer = null;
  let msgLongPressStart = null;
  function cancelMsgLongPress() {
    clearTimeout(msgLongPressTimer);
    msgLongPressTimer = null;
    msgLongPressStart = null;
  }
  messagesEl.addEventListener('pointerdown', (e) => {
    const bubbleEl = e.target.closest('.wf-ai-msg.user .wf-ai-bubble');
    if (!bubbleEl) return;
    msgLongPressStart = { x: e.clientX, y: e.clientY };
    clearTimeout(msgLongPressTimer);
    msgLongPressTimer = setTimeout(() => {
      msgLongPressTimer = null;
      openMsgMenu(bubbleEl, bubbleEl.textContent);
    }, MSG_LONG_PRESS_MS);
  });
  messagesEl.addEventListener('pointermove', (e) => {
    if (!msgLongPressStart) return;
    if (Math.abs(e.clientX - msgLongPressStart.x) > MSG_LONG_PRESS_MOVE_TOLERANCE || Math.abs(e.clientY - msgLongPressStart.y) > MSG_LONG_PRESS_MOVE_TOLERANCE) cancelMsgLongPress();
  });
  messagesEl.addEventListener('pointerup', cancelMsgLongPress);
  messagesEl.addEventListener('pointercancel', cancelMsgLongPress);

  function addBubble(role, text, attachment) {
    const row = document.createElement('div');
    row.className = 'wf-ai-msg ' + role + ' m-pop';
    if (role === 'assistant' && window.wiBadge) {
      const avatar = document.createElement('span');
      avatar.className = 'wf-ai-bot-avatar';
      avatar.innerHTML = window.wiBadge(30, null);
      row.appendChild(avatar);
    }
    const col = document.createElement('div');
    col.className = 'wf-ai-msg-col';
    if (attachment) {
      const chip = document.createElement('div');
      chip.className = 'wf-ai-msg-attachment';
      chip.textContent = '📎 ' + attachment.name;
      col.appendChild(chip);
    }
    const bubble = document.createElement('div');
    bubble.className = 'wf-ai-bubble';
    bubble.textContent = text;
    col.appendChild(bubble);
    // Task 8 (2026-11) - (a) long-press on the sender's OWN bubble opens a
    // small Copy/Edit popup (see wireMsgLongPress below); (b) every SUBH
    // reply gets its own small, always-visible copy icon underneath.
    // Task 1 (2026-11) LIVE BUG FIX - this copy icon specifically shows NO
    // app toast (Android's own native "Copied" bubble already covers it);
    // every other copy action, including (a) above, keeps the app toast.
    if (role === 'assistant' && text) {
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'wf-ai-msg-copy-btn';
      copyBtn.setAttribute('aria-label', 'Copy');
      copyBtn.innerHTML = MSG_COPY_ICON_SVG;
      copyBtn.addEventListener('click', () => copyMsgTextSilent(text));
      col.appendChild(copyBtn);
    }
    row.appendChild(col);
    messagesEl.appendChild(row);
    scrollToBottom();
    return row;
  }

  // One-time welcome block (first thing shown in an empty conversation) -
  // not a chat bubble, just the first child of the messages list, so it
  // scrolls away with everything else once real messages start stacking
  // below it. `name` is the signed-in user's own first name (read from the
  // profile-driven #drawerName element in openPanel, never hard-coded);
  // an empty string falls back to the name-less greeting.
  function addWelcome(name) {
    const wrap = document.createElement('div');
    wrap.className = 'wf-ai-welcome';

    const badge = document.createElement('div');
    badge.className = 'wf-ai-welcome-badge m-float';
    badge.innerHTML =
      // Main's robot icon was 72x72 inside this same 104px circle (16px
      // of padding each side) - the new badge SVG matches that exact
      // icon-box size now, just with the new artwork, same circle.
      (window.wiBadge ? window.wiBadge(72, 'm-fblink-3s') : '') +
      '<svg class="wf-ai-welcome-sparkle wf-ai-welcome-sparkle-lg m-twinkle" viewBox="0 0 24 24" width="22" height="22" fill="#FFBE2E"><path d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z"/></svg>' +
      '<svg class="wf-ai-welcome-sparkle wf-ai-welcome-sparkle-sm m-twinkle" style="animation-delay:.8s" viewBox="0 0 24 24" width="13" height="13" fill="#4C55E8"><path d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z"/></svg>';

    const card = document.createElement('div');
    card.className = 'wf-ai-welcome-card m-up';
    const greeting = document.createElement('p');
    greeting.className = 'wf-ai-welcome-greeting';
    greeting.innerHTML =
      // Back to the native 👋 emoji per direct request (the drawn SVG
      // replacement wasn't wanted, regardless of the earlier motion-line
      // rendering quirk on some platforms).
      '<span class="wf-ai-wave-emoji m-wave" style="font-size:18px;line-height:1;" aria-hidden="true">👋</span>' +
      '<span>' + (name ? 'Hello, ' + escapeHtml(name) + '!' : 'Hello!') + '</span>';
    const tagline = document.createElement('p');
    tagline.className = 'wf-ai-welcome-tagline';
    tagline.appendChild(document.createTextNode("I'm "));
    const taglineStrong = document.createElement('span');
    taglineStrong.className = 'wf-ai-welcome-tagline-strong';
    taglineStrong.textContent = 'SUBH';
    tagline.appendChild(taglineStrong);
    tagline.appendChild(document.createTextNode(', your intelligent HR Assistant.'));
    const sub = document.createElement('p');
    sub.className = 'wf-ai-welcome-sub';
    sub.textContent = 'How can I help you today?';
    card.appendChild(greeting);
    card.appendChild(tagline);
    card.appendChild(sub);

    wrap.appendChild(badge);
    wrap.appendChild(card);
    messagesEl.appendChild(wrap);
    scrollToBottom();
  }

  // A card counts as a real "report" (gets the generic View Report/
  // Download buttons) when it has its own total (footer) and at least
  // one row of data - as opposed to a pure navigation reply (e.g.
  // no_data_needed, navigate_to_view) which has neither.
  function isReportCard(card) {
    return Boolean(card && card.footer && (((card.rows || []).length) || ((card.tableRows || []).length)));
  }

  function generatedLabel() {
    const now = new Date();
    return 'Generated ' + now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) +
      ', ' + now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  }

  // "PDF e dao", "word e chai", "excel korun" etc. - if the person's own
  // message already named a format, Download should save that format
  // directly instead of asking again.
  function detectFormatFromText(text) {
    const t = String(text || '').toLowerCase();
    if (/\bpdf\b/.test(t)) return 'pdf';
    if (/\bword\b|\bdocx\b/.test(t)) return 'word';
    if (/\bexcel\b|\bxlsx?\b/.test(t)) return 'excel';
    return null;
  }

  // The exact data View Report/Download both work from - full (untruncated)
  // rows when the tool provided them, the same card data otherwise, so a
  // card that genuinely has nothing more than its 8-row preview (nothing
  // was truncated) still downloads correctly.
  function buildExportPayload(card) {
    const payload = {
      title: String(card.title || 'Report').replace(/\s*\(Top \d+\)\s*$/, ''),
      scope: card.footer ? card.footer.label : '',
      total: card.footer ? card.footer.value : undefined,
      totalLabel: card.footer ? card.footer.label : undefined
    };
    if (card.columns && card.columns.length) {
      payload.columns = card.columns;
      payload.tableRows = card.fullTableRows && card.fullTableRows.length ? card.fullTableRows : card.tableRows;
    } else {
      payload.rows = card.fullRows && card.fullRows.length ? card.fullRows : card.rows;
    }
    return payload;
  }

  async function downloadReport(payload, format) {
    try {
      const resp = await fetch('/api/workforce/hr-assistant/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.assign({ format }, payload))
      });
      if (!resp.ok) throw new Error('export failed');
      const blob = await resp.blob();
      const ext = format === 'pdf' ? 'pdf' : format === 'word' ? 'docx' : 'xlsx';
      const safeName = payload.title.replace(/[^a-z0-9]+/gi, '_').slice(0, 60) || 'Report';
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = safeName + '.' + ext;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (err) {
      addBubble('assistant', "Couldn't prepare that download. Please try again.");
    }
  }

  function closeDownloadMenu() {
    const existing = document.querySelector('.wf-download-format-menu');
    if (existing) existing.remove();
    document.removeEventListener('click', closeDownloadMenuOnOutsideClick, true);
  }
  function closeDownloadMenuOnOutsideClick(e) {
    const menu = document.querySelector('.wf-download-format-menu');
    if (menu && !menu.contains(e.target)) closeDownloadMenu();
  }

  function showDownloadMenu(anchorBtn, payload) {
    closeDownloadMenu();
    const menu = document.createElement('div');
    menu.className = 'wf-download-format-menu';
    [['pdf', 'PDF'], ['word', 'Word'], ['excel', 'Excel']].forEach(([format, label]) => {
      const item = document.createElement('button');
      item.type = 'button';
      item.textContent = label;
      item.addEventListener('click', () => {
        closeDownloadMenu();
        downloadReport(payload, format);
      });
      menu.appendChild(item);
    });
    anchorBtn.parentElement.appendChild(menu);
    const btnRect = anchorBtn.getBoundingClientRect();
    const parentRect = anchorBtn.parentElement.getBoundingClientRect();
    menu.style.top = (btnRect.bottom - parentRect.top + 6) + 'px';
    menu.style.left = (btnRect.left - parentRect.left) + 'px';
    setTimeout(() => document.addEventListener('click', closeDownloadMenuOnOutsideClick, true), 0);
  }

  let currentReportPayload = null;
  function closeReportView() {
    reportViewOverlay.hidden = true;
    closeDownloadMenu();
  }
  function openReportView(card) {
    const payload = buildExportPayload(card);
    currentReportPayload = payload;
    reportViewTitle.textContent = payload.title;
    reportViewMeta.textContent = generatedLabel() + (payload.scope ? ' · ' + payload.scope : '');
    const columns = payload.columns && payload.columns.length ? payload.columns : ['Item', 'Value'];
    const rows = payload.tableRows || (payload.rows || []).map((r) => [r.label, r.value]);
    const thead = '<thead><tr>' + columns.map((c) => '<th>' + escapeHtml(c) + '</th>').join('') + '</tr></thead>';
    const tbody = '<tbody>' + rows.map((r) =>
      '<tr>' + r.map((cell) => '<td>' + escapeHtml(cell === '' || cell === null || cell === undefined ? '—' : String(cell)) + '</td>').join('') + '</tr>'
    ).join('') + '</tbody>';
    reportViewTable.innerHTML = thead + tbody;
    reportViewTotal.textContent = payload.total !== undefined && payload.total !== null
      ? (payload.totalLabel || 'Total') + ': ' + payload.total
      : '';
    reportViewOverlay.hidden = false;
  }
  if (reportViewCloseBtn) reportViewCloseBtn.addEventListener('click', closeReportView);
  if (reportViewOverlay) {
    reportViewOverlay.addEventListener('click', (e) => {
      if (e.target === reportViewOverlay) closeReportView();
    });
  }
  if (reportViewDownloadBtn) {
    reportViewDownloadBtn.addEventListener('click', () => {
      if (currentReportPayload) showDownloadMenu(reportViewDownloadBtn, currentReportPayload);
    });
  }

  // The two generic buttons every report-shaped card gets, replacing
  // whichever tool-specific actions it may also carry - found live: those
  // pointed "View Report" at the full Active Employee directory instead
  // of this exact question's own filtered data. presetFormat (from the
  // person's own message, e.g. "PDF e dao") skips the format menu and
  // downloads that format directly.
  function addReportButtons(card, presetFormat) {
    const wrap = document.createElement('div');
    wrap.className = 'wf-ai-actions';
    const viewBtn = document.createElement('button');
    viewBtn.type = 'button';
    viewBtn.className = 'wf-ai-action-btn outline';
    viewBtn.textContent = 'View Report';
    viewBtn.addEventListener('click', () => openReportView(card));
    const downloadBtn = document.createElement('button');
    downloadBtn.type = 'button';
    downloadBtn.className = 'wf-ai-action-btn download';
    downloadBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="M7 11l5 5 5-5"/><path d="M5 21h14"/></svg><span>Download</span>';
    downloadBtn.addEventListener('click', () => {
      const payload = buildExportPayload(card);
      if (presetFormat) downloadReport(payload, presetFormat);
      else showDownloadMenu(downloadBtn, payload);
    });
    wrap.appendChild(viewBtn);
    wrap.appendChild(downloadBtn);
    messagesEl.appendChild(wrap);
    scrollToBottom();
  }

  function addCard(card) {
    const wrap = document.createElement('div');
    wrap.className = 'wf-ai-card';
    const title = document.createElement('div');
    title.className = 'wf-ai-card-title';
    title.textContent = card.title;
    wrap.appendChild(title);

    // Multi-column table mode (list_employees and any future row-per-record
    // tool) - a real HTML table, horizontally scrollable on narrow screens,
    // as opposed to the existing single label/value report-card rows below
    // (which every other tool still uses unchanged).
    if (card.columns && card.tableRows) {
      const scroller = document.createElement('div');
      scroller.className = 'wf-ai-card-table-scroll';
      const table = document.createElement('table');
      table.className = 'wf-ai-card-table';
      const thead = document.createElement('thead');
      const headRow = document.createElement('tr');
      card.columns.forEach((col) => {
        const th = document.createElement('th');
        th.textContent = col;
        headRow.appendChild(th);
      });
      thead.appendChild(headRow);
      table.appendChild(thead);
      const tbody = document.createElement('tbody');
      card.tableRows.forEach((cells) => {
        const tr = document.createElement('tr');
        cells.forEach((cell) => {
          const td = document.createElement('td');
          td.textContent = cell === '' || cell === null || cell === undefined ? '—' : String(cell);
          tr.appendChild(td);
        });
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      scroller.appendChild(table);
      wrap.appendChild(scroller);
    }

    (card.rows || []).forEach((r) => {
      const row = document.createElement('div');
      row.className = 'wf-ai-card-row';
      const label = document.createElement('span');
      label.className = 'label';
      label.textContent = r.label;
      const value = document.createElement('span');
      value.className = 'value';
      value.textContent = r.value === '' || r.value === null || r.value === undefined ? '' : String(r.value);
      row.appendChild(label);
      row.appendChild(value);
      wrap.appendChild(row);
    });
    if (card.footer) {
      const footer = document.createElement('div');
      footer.className = 'wf-ai-card-footer';
      footer.innerHTML = '<span>' + escapeHtml(card.footer.label) + '</span><span>' + escapeHtml(String(card.footer.value)) + '</span>';
      wrap.appendChild(footer);
    }
    if (card.note) {
      const note = document.createElement('div');
      note.className = 'wf-ai-card-note';
      note.textContent = card.note;
      wrap.appendChild(note);
    }
    messagesEl.appendChild(wrap);
    scrollToBottom();
  }

  function addActions(actions) {
    const wrap = document.createElement('div');
    wrap.className = 'wf-ai-actions';
    actions.forEach((a) => {
      const b = document.createElement('button');
      // Download actions render filled with a download icon (matching the
      // reference spec); navigate/view actions render outlined - purely a
      // display-layer distinction, the underlying action data from the
      // tool is unchanged either way.
      b.className = 'wf-ai-action-btn' + (a.downloadUrl ? ' download' : ' outline');
      b.type = 'button';
      if (a.downloadUrl) {
        b.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="M7 11l5 5 5-5"/><path d="M5 21h14"/></svg><span>' + escapeHtml(a.label) + '</span>';
      } else {
        b.textContent = a.label;
      }
      b.addEventListener('click', () => {
        if (a.downloadUrl) {
          // A same-origin <a download> click saves the file directly -
          // no new tab, no PDF-viewer navigation, no dialog - instead of
          // window.open(), which just navigated to view it inline.
          const link = document.createElement('a');
          link.href = a.downloadUrl;
          link.download = '';
          link.rel = 'noopener';
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          return;
        }
        // Task 2 (2026-11) - a panelView action stays INSIDE the SUBH
        // panel (switches to one of its own sub-pages, e.g. Action
        // needed) instead of closing the panel and navigating to a main
        // dashboard view like a.view below does.
        if (a.panelView === 'actionNeeded') {
          pushNav({ type: 'actionNeeded' });
          showActionNeeded();
          return;
        }
        closePanel();
        if (a.view && typeof setView === 'function') {
          setView(a.view, { resetHistory: true });
          if (a.view === 'letterGenerator' && a.employeeId) {
            // Best-effort prefill - the Letter Generator's own view-reset
            // (setView) already ran, so this fills the search box right
            // after it settles rather than fighting that reset.
            setTimeout(() => {
              const search = document.getElementById('letterGenEmployeeSearch');
              const idField = document.getElementById('letterGenEmployeeId');
              if (search && idField) {
                search.value = a.employeeId;
                idField.value = a.employeeId;
              }
            }, 50);
          }
        }
      });
      wrap.appendChild(b);
    });
    messagesEl.appendChild(wrap);
    scrollToBottom();
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // Task 1 (2026-10-31) - the single shared "name · number" sender
  // formatter: if a real, distinct name is known, show both; otherwise
  // show the number (or whatever id is available) ONCE - never
  // "919830025114 · 919830025114" (found live: the "name" field falls
  // back to the raw phone/chatId in several places when no real name was
  // ever resolved, so naive concatenation duplicated the number).
  function senderDisplay(name, id) {
    const n = (name == null ? '' : String(name)).trim();
    const i = (id == null ? '' : String(id)).trim();
    if (!n || n === 'The sender' || n === i) return i || n;
    if (!i) return n;
    return n + ' · ' + i;
  }

  // Task 1 (2026-10-31) - the SUBH daily summary notice gets each line's
  // label (everything up to and including the colon) in the app's accent
  // colour, the value after it in normal text, nothing bold. Every other
  // notice (gateway disconnect, redelivered-message, etc.) has no fixed
  // "label: value" shape, so it's left as plain escaped text.
  const DAILY_SUMMARY_LABELS = [
    'Auto-replies sent yesterday:',
    'Holding replies needing follow-up:',
    'HR data requests waiting for your approval:',
    'Never-auto messages waiting for you:',
    'Documents received, not yet marked done:'
  ];
  function formatNoticeHtml(text) {
    const lines = String(text == null ? '' : text).split('\n');
    if (!/^SUBH daily summary/.test(lines[0] || '')) return escapeHtml(text);
    const html = lines.map((line, i) => {
      // Task 2 (2026-11) - the title line itself ("SUBH daily summary
      // (date):") gets the same accent colour as every other line's
      // label, not just the labels below it.
      if (i === 0) return '<span class="wf-comms-daily-label">' + escapeHtml(line) + '</span>';
      const label = DAILY_SUMMARY_LABELS.find((l) => line.indexOf(l) === 0);
      if (!label) return escapeHtml(line);
      return '<span class="wf-comms-daily-label">' + escapeHtml(label) + '</span>' + escapeHtml(line.slice(label.length));
    }).join('\n');
    return '<span class="wf-comms-daily-notice">' + html + '</span>';
  }

  // Attachments are held only in the browser (as a File object) and never
  // uploaded anywhere - there's no backend endpoint to receive them and the
  // mock/Claude providers have no file-handling capability yet. Picking one
  // just shows a chip above the input row, and once the next message is
  // sent, the same chip moves into that message's bubble as a purely visual
  // record of what was attached; the file's bytes are never sent to
  // /api/workforce/hr-assistant/chat or stored anywhere else.
  function setAttachment(file) {
    if (!file) return;
    pendingAttachment = file;
    attachmentName.textContent = file.name;
    attachmentChip.hidden = false;
  }

  function clearAttachment() {
    pendingAttachment = null;
    attachmentChip.hidden = true;
    cameraInput.value = '';
    photoInput.value = '';
    fileInput.value = '';
  }

  attachmentRemoveBtn.addEventListener('click', clearAttachment);
  cameraInput.addEventListener('change', () => setAttachment(cameraInput.files[0]));
  photoInput.addEventListener('change', () => setAttachment(photoInput.files[0]));
  fileInput.addEventListener('change', () => setAttachment(fileInput.files[0]));

  // "Add to chat" bottom sheet - kept in the DOM with `hidden` toggled and
  // an `.open` class doing the actual slide animation, so the very first
  // open still transitions in (rather than jumping) and it's fully out of
  // the layout/interaction tree while closed.
  function openSheet() {
    sheetBackdrop.hidden = false;
    sheet.hidden = false;
    void sheet.offsetHeight; // force reflow so the transform transition runs
    sheetBackdrop.classList.add('open');
    sheet.classList.add('open');
  }

  function closeSheet() {
    sheetBackdrop.classList.remove('open');
    sheet.classList.remove('open');
    sheet.style.transform = '';
    const finish = () => {
      sheet.hidden = true;
      sheetBackdrop.hidden = true;
      sheet.removeEventListener('transitionend', finish);
    };
    sheet.addEventListener('transitionend', finish);
    setTimeout(finish, 300); // fallback if transitionend doesn't fire (reduced motion, etc.)
  }

  plusBtn.addEventListener('click', openSheet);
  sheetCloseBtn.addEventListener('click', closeSheet);
  sheetBackdrop.addEventListener('click', closeSheet);

  tileCamera.addEventListener('click', () => { closeSheet(); cameraInput.click(); });
  tilePhotos.addEventListener('click', () => { closeSheet(); photoInput.click(); });
  tileFiles.addEventListener('click', () => { closeSheet(); fileInput.click(); });

  // Swipe-down-to-dismiss, dragging from the handle.
  let dragStartY = null;
  let dragDelta = 0;
  function onDragStart(e) {
    dragStartY = e.touches ? e.touches[0].clientY : e.clientY;
    dragDelta = 0;
    sheet.classList.add('dragging');
  }
  function onDragMove(e) {
    if (dragStartY === null) return;
    const y = e.touches ? e.touches[0].clientY : e.clientY;
    dragDelta = Math.max(0, y - dragStartY);
    sheet.style.transform = 'translateY(' + dragDelta + 'px)';
  }
  function onDragEnd() {
    if (dragStartY === null) return;
    sheet.classList.remove('dragging');
    if (dragDelta > 90) {
      closeSheet();
    } else {
      sheet.style.transform = '';
    }
    dragStartY = null;
    dragDelta = 0;
  }
  sheetHandle.addEventListener('touchstart', onDragStart, { passive: true });
  sheetHandle.addEventListener('touchmove', onDragMove, { passive: true });
  sheetHandle.addEventListener('touchend', onDragEnd);

  // Voice input - Web Speech API. Feature-detected at load with no
  // permission prompt (the mic permission dialog only appears once
  // recognition.start() is actually called, i.e. on first tap); hidden
  // entirely on browsers that don't support it rather than showing a
  // control that would just fail.
  const SpeechRecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition;
  let recognition = null;
  let recognizing = false;

  if (!SpeechRecognitionCtor) {
    micBtn.hidden = true;
  } else {
    micBtn.addEventListener('click', () => {
      if (recognizing) {
        if (recognition) recognition.stop();
        return;
      }
      recognition = new SpeechRecognitionCtor();
      recognition.lang = navigator.language || 'en-US';
      recognition.continuous = false;
      recognition.interimResults = true;
      let finalTranscript = '';
      recognition.onstart = () => {
        recognizing = true;
        micBtn.classList.add('recording');
      };
      recognition.onresult = (event) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const transcript = event.results[i][0].transcript;
          if (event.results[i].isFinal) finalTranscript += transcript;
          else interim += transcript;
        }
        input.value = (finalTranscript + interim).trim();
        autoResizeAssistantInput();
      };
      recognition.onerror = () => {
        recognizing = false;
        micBtn.classList.remove('recording');
      };
      recognition.onend = () => {
        recognizing = false;
        micBtn.classList.remove('recording');
        recognition = null;
      };
      try {
        recognition.start();
      } catch (err) {
        recognizing = false;
        micBtn.classList.remove('recording');
      }
    });
  }

  // ---------- Chat History ----------
  // Server model: src/chatHistoryService.js. Task 8 (2026-11) LIVE BUG
  // FIX: this sheet used to be a hand-rolled draggable bottom sheet with
  // three snap points (collapsed/expanded/closed), reachable by dragging
  // its handle or by dragging the list itself - "can be dragged up/down
  // by its top." Now a fixed, non-draggable sheet: it opens straight to
  // ~80% of the visible viewport and stays there, closed only via its own
  // Close button, an outside tap on the backdrop, or the phone's back
  // button/gesture (see the popstate handler below, which closes this
  // sheet first if it's open rather than falling through to the panel's
  // own back-navigation). This sheet and the full-screen panel it hands
  // off to only exist while the main panel is already open, so they
  // deliberately don't touch lockBodyScroll/unlockBodyScroll themselves -
  // the main panel's own lock already covers their entire lifetime.
  let sheetOpen = false;
  let historySheetPushedNav = false;
  // Closing the sheet other than via back (its Close button, an outside
  // tap) unwinds its own pushed entry with a history.back() call of our
  // own - that ALSO fires a popstate a moment later, which the global
  // handler below would otherwise misread as a real hardware back-press
  // on the panel's own nav stack (and could even close the whole panel).
  // Set right before that call, and consumed/cleared by the very next
  // popstate the handler sees, so exactly that one is ignored.
  let ignoreNextPopstate = false;

  function openHistorySheet() {
    sheetOpen = true;
    historySheetBackdrop.hidden = false;
    historySheet.hidden = false;
    historySheetBackdrop.classList.add('animating');
    historySheet.style.height = '0';
    historySheetBackdrop.style.opacity = '0';
    void historySheet.offsetHeight; // force reflow so the open transition below actually runs
    const vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
    historySheet.style.height = Math.round(vh * 0.8) + 'px';
    historySheetBackdrop.style.opacity = '1';
    historySheetSearch.value = '';
    historySheetSearchClear.hidden = true;
    loadHistoryInto(historySheetList, '');
    // A dedicated history entry so the phone's own back button/gesture
    // closes just this sheet first (see the popstate handler below),
    // rather than acting on whatever panel view is underneath it.
    try { window.history.pushState({ hrNav: true, hrHistorySheetOpen: true }, ''); historySheetPushedNav = true; } catch (err) { /* best effort */ }
  }

  // fromPopstate is true when the browser itself already consumed the
  // sheet's own pushed history entry (back press/gesture) - the extra
  // history.back() below must be skipped in that case, same reasoning as
  // closePanel's own fromPopstate parameter.
  function closeHistorySheet(fromPopstate) {
    if (!sheetOpen) return;
    sheetOpen = false;
    historySheetBackdrop.style.opacity = '0';
    historySheet.style.height = '0';
    const finish = () => {
      historySheet.hidden = true;
      historySheetBackdrop.hidden = true;
      historySheetBackdrop.classList.remove('animating');
      historySheet.removeEventListener('transitionend', finish);
    };
    historySheet.addEventListener('transitionend', finish);
    setTimeout(finish, 320); // fallback if transitionend doesn't fire (reduced motion, etc.)
    if (!fromPopstate && historySheetPushedNav) {
      ignoreNextPopstate = true;
      try { window.history.back(); } catch (err) { ignoreNextPopstate = false; }
    }
    historySheetPushedNav = false;
  }

  function historyGroupFor(ts) {
    const d = new Date(ts);
    const now = new Date();
    if (d.toDateString() === now.toDateString()) return 'Today';
    const yest = new Date(now);
    yest.setDate(now.getDate() - 1);
    if (d.toDateString() === yest.toDateString()) return 'Yesterday';
    return 'Earlier';
  }
  function formatHistoryTime(ts) {
    const d = new Date(ts);
    const group = historyGroupFor(ts);
    if (group === 'Earlier') return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short' });
    return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }

  function buildHistoryRow(meta) {
    const row = document.createElement('div');
    row.className = 'wf-ai-history-row';
    row.setAttribute('role', 'button');
    row.setAttribute('tabindex', '0');
    row.dataset.id = meta.id;
    row.innerHTML =
      '<span class="wf-ai-history-row-icon"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg></span>' +
      '<span class="wf-ai-history-row-main">' +
        '<div class="wf-ai-history-row-title">' + escapeHtml(meta.title) + '</div>' +
        '<div class="wf-ai-history-row-preview">' + escapeHtml(meta.preview || '') + '</div>' +
      '</span>' +
      '<span class="wf-ai-history-row-meta">' +
        '<span class="wf-ai-history-row-time">' + formatHistoryTime(meta.updatedAt) + '</span>' +
        '<button type="button" class="wf-ai-history-row-delete" data-delete-id="' + escapeHtml(meta.id) + '" aria-label="Delete conversation">' +
          '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>' +
        '</button>' +
        '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>' +
      '</span>';
    return row;
  }

  function renderHistoryList(container, items, query) {
    container.innerHTML = '';
    if (!items.length) {
      container.innerHTML =
        '<div class="wf-ai-history-empty">' +
          '<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>' +
          '<span>' + (query ? 'No conversations found' : 'No conversations yet') + '</span>' +
        '</div>';
      return;
    }
    ['Today', 'Yesterday', 'Earlier'].forEach((label) => {
      const rows = items.filter((it) => historyGroupFor(it.updatedAt) === label);
      if (!rows.length) return;
      const heading = document.createElement('div');
      heading.className = 'wf-ai-history-group-label';
      heading.textContent = label;
      container.appendChild(heading);
      rows.forEach((meta) => container.appendChild(buildHistoryRow(meta)));
    });
  }

  // Task 4 (2026-11) - the recent-chats list's own fresh fetch, shared by
  // the prefetch-on-panel-open call and loadHistoryInto's own background
  // refresh below, so there is exactly one place that calls this endpoint
  // and populates pageDataCache.history.
  async function fetchHistoryList() {
    const resp = await fetch('/api/workforce/hr-assistant/conversations');
    const data = await resp.json();
    pageDataCache.history = data;
    return data;
  }
  function prefetchHistoryList() {
    fetchHistoryList().catch(() => { /* best effort - the history sheet falls back to its own fresh fetch if this never lands */ });
  }
  async function loadHistoryInto(container, query) {
    const trimmed = query && query.trim();
    // Task 4 (2026-11) LIVE BUG FIX: the default (no-search) list always
    // blanked the container with a spinner and waited for a network
    // round trip, even though pageDataCache.history is usually already
    // warm (prefetched the moment the panel opened). Renders instantly
    // from that cache when there's no search query, then refreshes in the
    // background and re-renders only if this exact container/query is
    // still the one on screen when the fresh data lands - same
    // stale-while-revalidate idiom as loadCommsPage. A search query is
    // never cached (too many possible values to usefully cache) and keeps
    // the original always-fresh, spinner-first behaviour.
    if (!trimmed && pageDataCache.history) {
      renderHistoryList(container, pageDataCache.history.items || [], query);
      try {
        const data = await fetchHistoryList();
        const isSheet = container === historySheetList;
        if (isSheet ? !sheetOpen : historyFullPanel.hidden) return; // closed/navigated away before the refresh landed
        const ownSearch = isSheet ? historySheetSearch : historyFullSearch;
        if (ownSearch && ownSearch.value.trim()) return; // a search was typed while the background refresh was in flight
        renderHistoryList(container, data.items || [], query);
      } catch (err) { /* keep showing the still-valid cached render */ }
      return;
    }
    container.innerHTML = '<div class="loading"><div class="spinner"></div></div>';
    try {
      const url = '/api/workforce/hr-assistant/conversations' + (trimmed ? '?q=' + encodeURIComponent(trimmed) : '');
      const resp = await fetch(url);
      const data = await resp.json();
      if (!trimmed) pageDataCache.history = data;
      renderHistoryList(container, data.items || [], query);
    } catch (err) {
      renderHistoryList(container, [], query);
    }
  }

  async function deleteConversationById(id) {
    try {
      await fetch('/api/workforce/hr-assistant/conversations/' + encodeURIComponent(id), { method: 'DELETE' });
    } catch (err) { /* best-effort - the row is removed from view regardless */ }
    if (currentConversationId === id) currentConversationId = null;
    // Task 4 (2026-11) - a mutation just happened; never serve this now-
    // stale cached list again (the caller's own loadHistoryInto right
    // after this already re-fetches fresh and re-populates it).
    pageDataCache.history = null;
  }

  function wireHistoryList(container) {
    container.addEventListener('click', async (e) => {
      const delBtn = e.target.closest('.wf-ai-history-row-delete');
      if (delBtn) {
        e.stopPropagation();
        if (!(await showConfirmDialog('Delete this conversation?'))) return;
        await deleteConversationById(delBtn.dataset.deleteId);
        const isSheet = container === historySheetList;
        loadHistoryInto(container, isSheet ? historySheetSearch.value : historyFullSearch.value);
        const otherVisible = isSheet ? !historyFullPanel.hidden : !historySheet.hidden;
        if (otherVisible) {
          const other = isSheet ? historyFullList : historySheetList;
          loadHistoryInto(other, isSheet ? historyFullSearch.value : historySheetSearch.value);
        }
        return;
      }
      const row = e.target.closest('.wf-ai-history-row');
      if (row) openConversation(row.dataset.id);
    });
    container.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const row = e.target.closest('.wf-ai-history-row');
      if (!row) return;
      e.preventDefault();
      openConversation(row.dataset.id);
    });
  }
  wireHistoryList(historySheetList);
  wireHistoryList(historyFullList);

  async function openConversation(id) {
    try {
      const resp = await fetch('/api/workforce/hr-assistant/conversations/' + encodeURIComponent(id));
      if (!resp.ok) throw new Error('not found');
      const convo = await resp.json();
      currentConversationId = convo.id;
      messagesEl.innerHTML = '';
      history.length = 0;
      let lastUserText = '';
      (convo.messages || []).forEach((m) => {
        if (m.role === 'user') {
          addBubble('user', m.text, m.attachment || null);
          lastUserText = m.text;
        } else {
          addBubble('assistant', m.text);
          if (m.card) {
            addCard(m.card);
            if (isReportCard(m.card)) addReportButtons(m.card, detectFormatFromText(lastUserText));
            else if (m.actions && m.actions.length) addActions(m.actions);
          } else if (m.actions && m.actions.length) {
            addActions(m.actions);
          }
        }
        history.push({ role: m.role, text: m.text });
      });
      if (history.length > 10) history.splice(0, history.length - 10);
      scrollToBottom();
    } catch (err) {
      addBubble('assistant', "Couldn't load that conversation. Please try again.");
    } finally {
      closeHistorySheet();
      historyFullPanel.hidden = true;
    }
  }

  function startNewChat() {
    currentConversationId = null;
    history.length = 0;
    messagesEl.innerHTML = '';
    const name = (document.getElementById('drawerName') && document.getElementById('drawerName').textContent.trim()) || '';
    const greetName = name && name !== '—' ? name.split(' ')[0] : '';
    addWelcome(greetName);
  }

  historyBtn.addEventListener('click', openHistorySheet);
  historySheetCloseBtn.addEventListener('click', closeHistorySheet);
  historySheetBackdrop.addEventListener('click', closeHistorySheet);
  newChatBtn.addEventListener('click', startNewChat);

  historyViewAllBtn.addEventListener('click', () => {
    closeHistorySheet();
    historyFullPanel.hidden = false;
    historyFullSearch.value = '';
    historyFullSearchClear.hidden = true;
    loadHistoryInto(historyFullList, '');
  });
  historyFullBackBtn.addEventListener('click', () => {
    historyFullPanel.hidden = true;
    openHistorySheet();
  });
  historyFullCloseBtn.addEventListener('click', () => { historyFullPanel.hidden = true; });
  historyClearAllBtn.addEventListener('click', async () => {
    if (!(await showConfirmDialog('Clear all chat history? This cannot be undone.'))) return;
    try {
      await fetch('/api/workforce/hr-assistant/conversations', { method: 'DELETE' });
    } catch (err) { /* best-effort */ }
    currentConversationId = null;
    loadHistoryInto(historyFullList, historyFullSearch.value);
  });

  let sheetSearchTimer = null;
  historySheetSearch.addEventListener('input', () => {
    historySheetSearchClear.hidden = !historySheetSearch.value;
    clearTimeout(sheetSearchTimer);
    sheetSearchTimer = setTimeout(() => loadHistoryInto(historySheetList, historySheetSearch.value), 250);
  });
  historySheetSearchClear.addEventListener('click', () => {
    historySheetSearch.value = '';
    historySheetSearchClear.hidden = true;
    loadHistoryInto(historySheetList, '');
    historySheetSearch.focus();
  });
  let fullSearchTimer = null;
  historyFullSearch.addEventListener('input', () => {
    historyFullSearchClear.hidden = !historyFullSearch.value;
    clearTimeout(fullSearchTimer);
    fullSearchTimer = setTimeout(() => loadHistoryInto(historyFullList, historyFullSearch.value), 250);
  });
  historyFullSearchClear.addEventListener('click', () => {
    historyFullSearch.value = '';
    historyFullSearchClear.hidden = true;
    loadHistoryInto(historyFullList, '');
    historyFullSearch.focus();
  });

  function openPanel() {
    panel.hidden = false;
    lockBodyScroll();
    syncPanelToViewport();
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', syncPanelToViewport);
      window.visualViewport.addEventListener('scroll', syncPanelToViewport);
    }
    window.addEventListener('orientationchange', syncPanelToViewport);
    // Home is always the landing page on open, per the mockup - never
    // reopens straight into Important Communications or a conversation
    // left over from an earlier session. Resets the back-navigation stack
    // too and plants one base history entry, so the very first phone-back
    // press/gesture while the panel is open closes it (see the popstate
    // listener above) instead of navigating the underlying dashboard away.
    navStack = [{ type: 'home' }];
    try { window.history.pushState({ hrNav: true, depth: 1 }, ''); } catch (err) { /* best effort */ }
    setPanelView('home');
    // Task 1 (speed fix) - renders the Today's Updates badge INSTANTLY
    // from whatever's already in pageDataCache (warm from the page-load
    // prefetch below, or an earlier open this session) - startCommsPolling
    // further down still fires its own fresh fetch immediately after, same
    // stale-while-revalidate pattern showHub()/loadCommsPage() already use
    // for their own pages.
    renderTodayUpdatesBadgeFromCache();
    if (!opened) {
      opened = true;
      const name = (document.getElementById('drawerName') && document.getElementById('drawerName').textContent.trim()) || '';
      const greetName = name && name !== '—' ? name.split(' ')[0] : '';
      addWelcome(greetName);
    }
    startCommsPolling();
    // Task 4 (2026-11) - recent chats (the history icon in the header)
    // used to always show a blocking spinner and wait for a fresh fetch,
    // even though the list rarely changes between panel opens. Prefetches
    // it here, the moment the panel itself opens, so pageDataCache.history
    // is already warm by the time the person actually taps the icon -
    // same stale-while-revalidate idiom as renderTodayUpdatesBadgeFromCache
    // above. Fire-and-forget: never blocks or delays anything else here.
    prefetchHistoryList();
    // Deliberately no auto-focus here - the keyboard should only open when
    // the person actually taps the input, not the moment the panel opens.
  }

  // fromPopstate is true when the browser itself already consumed the
  // history entry (a hardware back press/gesture - see the popstate
  // listener above) - the extra history.go unwind below must be skipped
  // in that case, since the entry it would try to remove is already gone
  // and going back further would walk out past wherever the panel was
  // opened from. Only a direct close (the X button, or navBack() finding
  // nothing left to pop) still owns an un-consumed history entry to unwind.
  function closePanel(fromPopstate) {
    panel.hidden = true;
    unlockBodyScroll();
    if (window.visualViewport) {
      window.visualViewport.removeEventListener('resize', syncPanelToViewport);
      window.visualViewport.removeEventListener('scroll', syncPanelToViewport);
    }
    window.removeEventListener('orientationchange', syncPanelToViewport);
    stopCommsPolling();
    const depth = navStack.length;
    navStack = [{ type: 'home' }];
    if (!fromPopstate && depth > 0) { try { window.history.go(-depth); } catch (err) { /* best effort */ } }
  }

  btn.addEventListener('click', openPanel);
  closeBtn.addEventListener('click', closePanel);
  // Task 3 (2026-10-28) - the side drawer (workforce.js, a separate
  // script) needs to close this panel when the owner picks a menu item
  // while the panel is open ("choosing a menu item closes the SUBH panel
  // and opens that item's page") - exposed on window since the two
  // scripts share no other call path to each other.
  window.__hrAssistantClosePanel = closePanel;
  window.__hrAssistantPanelIsOpen = () => !panel.hidden;
  // Re-sync right on focus/blur too, in addition to the visualViewport
  // listeners above - covers the moment the keyboard is animating in/out
  // before the viewport has finished settling, so the panel doesn't
  // visibly lag behind it. Task 5 (2026-11) - delegated on the whole
  // panel (focusin/focusout bubble, unlike focus/blur) rather than just
  // the main chat input, so every text input/search bar on every page
  // under Today's Updates gets the same immediate resync the chat input
  // already had.
  panel.addEventListener('focusin', (e) => { if (e.target && e.target.tagName === 'INPUT') setTimeout(syncPanelToViewport, 50); });
  panel.addEventListener('focusout', (e) => { if (e.target && e.target.tagName === 'INPUT') setTimeout(syncPanelToViewport, 50); });

  // ---------- Shared stale-while-revalidate cache (speed fix) ----------
  // communications-summary and reminders?filter=X are each fetched from
  // several places (the 30s badge poll, the Today's Updates hub, the
  // Important Communications/Reminders pages themselves) - previously
  // every one of those re-fetched from scratch with a blocking spinner.
  // This cache lets whichever call lands first (usually the badge poll,
  // which already fires the instant the panel opens) seed instantly-
  // renderable data for the others; every path still re-fetches fresh
  // data in the background and re-renders when it lands, so nothing here
  // is ever more than one poll cycle stale.
  // SPEED FIX (2026-11, direct instruction) - workflows/waAllFirst/attn/
  // templates/workflowDetail are the new cache keys added while widening
  // the "every SUBH section page opens instantly" fix beyond SUBH
  // Settings to the Today's Updates -> Reminders/Important Communications
  // tree (see CLAUDE.md's own standing rule); workflows itself pre-dates
  // this pass (already read/written elsewhere) but was never listed here -
  // added purely for documentation, no behaviour change.
  // LIVE INCIDENT (2026-11, direct instruction) - "keep a persistent
  // cache in the browser (versioned) for every menu page's last data...
  // pages show instantly even after a hard refresh." pageDataCache (and
  // aiUsageSummaryCache) already make the SECOND open of a page in the
  // same tab instant - a hard refresh wipes them, which is exactly when
  // the owner is most likely to hit a slow/failing server underneath
  // (the real incident this traces to). This tiny versioned localStorage
  // wrapper is the missing persistence layer - a bad/old/corrupt entry
  // (or a private-browsing tab that throws on access) just falls through
  // to the existing live-fetch-with-skeleton behavior, never a hard
  // failure.
  const PERSISTED_CACHE_VERSION = 'v1';
  function readPersistedCache(key) {
    try {
      const raw = localStorage.getItem('subh-cache-' + PERSISTED_CACHE_VERSION + '-' + key);
      return raw ? JSON.parse(raw) : null;
    } catch (err) { return null; }
  }
  function writePersistedCache(key, value) {
    try { localStorage.setItem('subh-cache-' + PERSISTED_CACHE_VERSION + '-' + key, JSON.stringify(value)); } catch (err) { /* private tab, quota, etc - fine to skip */ }
  }
  function clearPersistedCache(key) {
    try { localStorage.removeItem('subh-cache-' + PERSISTED_CACHE_VERSION + '-' + key); } catch (err) { /* fine to skip */ }
  }
  // SPEED FIX (2026-11, direct instruction) - "same pattern... for all
  // menu pages / SUBH Settings sections". Every one of pageDataCache's
  // own PLAIN (JSON-serializable, non-Map) fields already gets written
  // the instant a fresh fetch resolves, and explicitly nulled out the
  // instant a mutation makes it stale (see each call site's own "never
  // serve the stale cached list again" comment) - wrapping the whole
  // object in a Proxy persists/clears automatically at every one of
  // those EXISTING assignment sites, with no risk of a future one being
  // missed. Map-valued fields (reminders/convos/letterFields/attn/
  // workflowDetail) are NOT auto-persisted here - a `pageDataCache.x = `
  // assignment never happens for those (code mutates the Map in place
  // via .set()/.clear()), so they're persisted at their own small number
  // of call sites instead (see persistMapCache below).
  const PERSISTED_PAGE_DATA_KEYS = ['siteAliases', 'deptAliases', 'companyDetails', 'letterSettings', 'dataBackups', 'settingsHistory', 'holidays', 'dataAccess', 'automations', 'workflows', 'openFlows', 'waAllFirst', 'templates', 'comms'];
  // LIVE INCIDENT (2026-11), direct instruction, point 7 - "Retry must
  // actually re-fetch with backoff." Every Retry button before this just
  // re-called its own loader immediately, every tap, regardless of how
  // many times it had already just failed - indistinguishable from
  // "broken" if the underlying cause (e.g. KV contention) is still live,
  // since an instant re-hit is likely to fail instantly again too. One
  // shared helper, one counter per distinct retry key: each consecutive
  // failure for the SAME key waits longer before the real re-fetch even
  // starts (1s, 2s, 4s, capped at 8s), and the counter resets to zero the
  // moment that key's own retry actually succeeds. The caller's button
  // is expected to show its own "Retrying..." state for the duration -
  // this helper only owns the timing/counter, never the DOM.
  const retryBackoffState = new Map(); // key -> consecutive failure count
  async function retryWithBackoff(key, fn) {
    const failures = retryBackoffState.get(key) || 0;
    const delayMs = failures > 0 ? Math.min(1000 * 2 ** (failures - 1), 8000) : 0;
    if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
    try {
      const result = await fn();
      retryBackoffState.set(key, 0);
      return result;
    } catch (err) {
      retryBackoffState.set(key, failures + 1);
      throw err;
    }
  }
  const pageDataCache = new Proxy({ comms: null, commsAt: 0, reminders: new Map(), automations: null, workflows: null, openFlows: null, convos: new Map(), siteAliases: null, deptAliases: null, companyDetails: null, letterSettings: null, letterFields: new Map(), history: null, dataBackups: null, settingsHistory: null, holidays: null, dataAccess: null, waAllFirst: null, attn: new Map(), templates: null, workflowDetail: new Map() }, {
    set(target, prop, value) {
      target[prop] = value;
      if (PERSISTED_PAGE_DATA_KEYS.indexOf(prop) !== -1) {
        if (value === null || value === undefined) clearPersistedCache(prop);
        else writePersistedCache(prop, value);
      }
      return true;
    }
  });
  // Pre-seeds every persisted field BEFORE any live fetch starts - so a
  // tap straight into a settings/Today's-Updates page immediately after
  // a hard refresh (before prefetchSubhSettingsAll/pollCommsSummary even
  // resolve once) still renders last-known content instantly instead of
  // a skeleton. Each load*Page()'s own existing cache-first check
  // (`if (cached) render(cached) else skeleton`) picks this up with no
  // changes of its own needed.
  PERSISTED_PAGE_DATA_KEYS.forEach((key) => {
    const cached = readPersistedCache(key);
    if (cached !== null) pageDataCache[key] = cached;
  });
  // Map-valued caches (reminders/attn) - serialized as a plain array of
  // [key, value] entries, since Map itself isn't JSON-serializable.
  // Called explicitly at each Map's own small number of .set()/.clear()
  // call sites, never automatically (the outer Proxy above can't see
  // into a Map's own mutations).
  function persistMapCache(name, map) { writePersistedCache(name, Array.from(map.entries())); }
  function hydrateMapCache(name, map) {
    const entries = readPersistedCache(name);
    if (Array.isArray(entries)) entries.forEach(([k, v]) => map.set(k, v));
  }
  hydrateMapCache('reminders', pageDataCache.reminders);
  hydrateMapCache('attn', pageDataCache.attn);
  // Bumped by invalidateReminderCache (every reminder mutation - done/
  // undo/cancel/snooze/create/edit). Any reminders fetch in flight when a
  // mutation happens captures remMutationSeq at send time and checks it
  // again on arrival - a mismatch means a mutation landed while it was in
  // the air, so its (now-stale) response is discarded instead of being
  // cached or rendered. Found live: a background prefetch/poll response
  // issued just BEFORE an Undo could still resolve just AFTER it and
  // silently overwrite the fresh post-undo cache with the old
  // pre-undo (completed) snapshot - reopening Reminders would then show
  // the undone reminder as completed again, with nothing actually wrong
  // server-side. This closes that race everywhere, not just for Undo.
  let remMutationSeq = 0;
  // Called after any reminder mutation (done/undo/cancel/snooze/create/
  // edit) so the next load doesn't render a stale-but-cached pre-mutation
  // list for a moment before the fresh fetch corrects it.
  function invalidateReminderCache() {
    remMutationSeq++;
    pageDataCache.reminders.clear();
    clearPersistedCache('reminders'); // never serve the stale persisted list again
    pageDataCache.comms = null;
  }

  // ---------- Shared count-badge component (UI consistency fix) ----------
  // Every numeric badge across the SUBH panel (Today's Updates card, the
  // hub tiles, page headers, Important WhatsApp row counts, the reminders
  // filter chips) goes through this one function, so sizing/behavior can
  // never drift apart between them - the actual pill shape/size/color
  // live entirely in CSS (.wi-count-badge + a .danger/.neutral/.primary/
  // .success variant already on the element), this only ever touches the
  // number itself: caps at "99+", hides at zero (never shows a bare "0"),
  // and replays the little pop animation ONLY when the number actually
  // changed - not on every 30s poll that happens to redraw the same
  // value. allowZero keeps the badge visible showing "0" (its own muted
  // ".zero" look) instead of hiding - only the reminders filter chips use
  // this, since they always show their count.
  function setCountBadge(el, count, { allowZero = false } = {}) {
    if (!el) return;
    const n = Math.max(0, Number(count) || 0);
    const text = n > 99 ? '99+' : String(n);
    const changed = el.dataset.badgeCount !== String(n);
    el.dataset.badgeCount = String(n);
    if (!allowZero && n === 0) {
      el.hidden = true;
      return;
    }
    el.hidden = false;
    el.classList.toggle('zero', n === 0);
    el.textContent = text;
    if (changed) {
      el.classList.remove('wi-badge-pop');
      void el.offsetWidth; // restart the animation even if it's still mid-play
      el.classList.add('wi-badge-pop');
    }
  }

  // ---------- Schedule repeat (Task 11, 2026-11) - shared by Automated
  // Tasks and Workflows, both of which mirror the exact same Schedule
  // section markup/behaviour (auto*/wf* id prefixes only) - one set of
  // helpers instead of two copies. ----------
  const WEEKDAY_DEFS = [
    { key: 'monday', short: 'Mon' }, { key: 'tuesday', short: 'Tue' }, { key: 'wednesday', short: 'Wed' },
    { key: 'thursday', short: 'Thu' }, { key: 'friday', short: 'Fri' }, { key: 'saturday', short: 'Sat' }, { key: 'sunday', short: 'Sun' }
  ];
  // Reuses the existing .wf-auto-seg segmented-control look (same classes
  // Repeat itself uses) as a MULTI-select toggle instead of single-select
  // - no new style, just more than one button allowed "on" at once.
  function renderWeekdaySeg(container, selected) {
    if (!container) return;
    if (!container.dataset.wired) {
      container.innerHTML = WEEKDAY_DEFS.map((d) => '<button type="button" data-v="' + d.key + '">' + d.short + '</button>').join('');
      container.dataset.wired = '1';
    }
    const sel = new Set(selected || []);
    container.querySelectorAll('button[data-v]').forEach((b) => b.classList.toggle('on', sel.has(b.dataset.v)));
  }
  function getWeekdaySegValues(container) {
    if (!container) return [];
    return Array.from(container.querySelectorAll('button.on[data-v]')).map((b) => b.dataset.v);
  }
  // One human-readable rule line, used both by the create/edit page's own
  // Summary card and the list page's per-task/workflow row - "f" is
  // whatever shape has repeat/every/unit/weekdays (the read-form object,
  // or a saved task/workflow's own schedule).
  // Task 12 (2026-11) - "1st" / "15th" / "22nd" etc., for the monthDays
  // summary line below.
  function ordinal(n) { const v = n % 100; const suf = ['th', 'st', 'nd', 'rd']; return n + (suf[(v - 20) % 10] || suf[v] || suf[0]); }
  // Only ever set (lastDayOfMonth, or monthDays with 2+ real days) via Ask
  // SUBH's own structured schedule extraction - there is no manual picker
  // for these in the Repeat segment, so this only ever has something to
  // say for an Ask-SUBH-authored monthly/custom-months schedule.
  function monthDaySuffix(f) {
    if (f.lastDayOfMonth) return ' on the last day';
    if (Array.isArray(f.monthDays) && f.monthDays.length > 1) return ' on the ' + f.monthDays.map(ordinal).join(' & ');
    return '';
  }
  function describeScheduleRule(f) {
    const weekdayLabel = (keys) => (keys || []).map((k) => { const d = WEEKDAY_DEFS.find((w) => w.key === k); return d ? d.short : k; }).join(', ');
    const repeat = f.repeat === 'none' ? 'once' : f.repeat; // legacy stored value
    if (repeat === 'once') return 'Once';
    if (repeat === 'daily') return 'Daily';
    if (repeat === 'weekly') return 'Every ' + (weekdayLabel(f.weekdays) || '—');
    if (repeat === 'yearly') return 'Yearly';
    if (repeat === 'custom') {
      const n = f.every || 1;
      const unitLabel = f.unit === 'days' ? (n === 1 ? 'day' : 'days') : f.unit === 'weeks' ? (n === 1 ? 'week' : 'weeks') : (n === 1 ? 'month' : 'months');
      const onWeekdays = f.unit === 'weeks' && f.weekdays && f.weekdays.length ? ' on ' + weekdayLabel(f.weekdays) : '';
      return 'Every ' + n + ' ' + unitLabel + onWeekdays + (f.unit === 'months' ? monthDaySuffix(f) : '');
    }
    return 'Monthly' + monthDaySuffix(f); // default/legacy
  }

  // ---------- Important Communications (SUBH Phase 1 redesign) ----------
  // Every WhatsApp notification (auto-replied/holding/approval/document)
  // used to land as a free chat bubble via a 30s poll - per direct
  // instruction the main chat is now ONLY the owner's own conversation
  // with SUBH, so this poll just keeps Home's badge count current; the
  // real content lives in the Important Communications page below. It
  // also keeps pageDataCache.comms warm so that page (and the hub) can
  // render instantly instead of re-fetching from a blank state.
  let commsPollTimer = null;
  async function pollCommsSummary() {
    let data;
    try {
      const resp = await fetch('/api/workforce/hr-assistant/communications-summary');
      if (!resp.ok) return;
      data = await resp.json();
    } catch (err) { return; }
    pageDataCache.comms = data;
    pageDataCache.commsAt = Date.now();
    const total = (data.importantMailsCount || 0) + (data.importantWhatsappCount || 0) + (data.remindersPendingCount || 0);
    setCountBadge(todayUpdatesBadge, total);
    // Task 5 (2026-10-29) - the "Due now" summary banner is removed per
    // direct instruction (the list below is enough); data.remindersDueNow
    // is otherwise unused now.
    // Live visibility (item 3) - this poll now runs every ~12s (see
    // startCommsPolling) specifically so a new sender/message/approval
    // shows up on screen within ~15s of the poller seeing it, without the
    // person needing to leave and re-enter the page. renderWaListLive
    // only touches the DOM when the content actually changed, and only
    // while the relevant page is actually open - no wasted renders
    // elsewhere, no flicker when nothing's new.
    if (panelView === 'commsHub') {
      renderCommsHubBadges(data);
    } else if (panelView === 'hub') {
      renderHubBadges(data, (pageDataCache.reminders.get('today') && pageDataCache.reminders.get('today').data.counts) || { all: 0 });
    } else if (panelView === 'conversation') {
      // Task 3a (2026-10-31) - a conversation actually open on screen stays
      // live, same cadence as every other page: new incoming messages and
      // SUBH's own replies appear without needing to leave and re-open.
      pollRefreshConversationIfOpen();
    }
    // Task 6 - "live 12s refresh": the badge count stays current everywhere,
    // and the page itself re-renders when it's the one actually on screen.
    loadActionNeeded();
    // Delivery log badge - same cadence, own small endpoint (not part of
    // communications-summary's own payload).
    refreshDeliveryLogBadge();
    // Gateway status pill (item 4) - same cadence, own small endpoint.
    loadGatewayStatus();
    if (panelView === 'deliveryLog') loadDeliveryLogPage(true);
  }
  // Prefetches the reminders list alongside the comms poll (same cadence,
  // same "fire immediately on panel open" moment) purely to warm
  // pageDataCache.reminders - by the time the person actually taps into
  // Reminders or the hub, the data is very likely already sitting in
  // cache and renders instantly instead of waiting on a fresh request.
  async function prefetchRemindersAll() {
    const seqAtStart = remMutationSeq;
    try {
      // Performance fix (2026-10-30): used to fetch BOTH filter=today AND
      // filter=everything in parallel on every single panel open - but
      // every filter's response carries the SAME full counts object
      // regardless of which items it returns (computeCounts always runs
      // over the complete list), and bucketReminders (below) already knows
      // how to derive the 'today' item list from 'everything' client-side.
      // One fetch now warms BOTH cache entries - half the reminders I/O on
      // every open, for the exact same data.
      const everythingResp = await fetch('/api/workforce/hr-assistant/reminders?filter=everything');
      if (remMutationSeq !== seqAtStart) return; // a mutation landed while this was in flight - stale, drop it
      if (everythingResp.ok) {
        const data = await everythingResp.json();
        const at = Date.now();
        pageDataCache.reminders.set('everything', { data, at });
        pageDataCache.reminders.set('today', { data: { items: bucketReminders(data.items, 'today', new Date()), counts: data.counts }, at });
        persistMapCache('reminders', pageDataCache.reminders);
      }
    } catch (err) { /* best effort - a real page open will just fetch fresh */ }
  }

  // Mirrors reminderService.js's istDayKey/istDayKeyOfIso exactly (the IST
  // calendar day, YYYY-MM-DD, a UTC instant falls on) - lets the Reminders
  // page bucket Today/Upcoming/Completed from one already-fetched full
  // list instead of asking the server to re-filter on every tab tap.
  function istDayKeyOf(date) {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
    const get = (t) => (parts.find((p) => p.type === t) || {}).value || '';
    return get('year') + '-' + get('month') + '-' + get('day');
  }
  // Pure, no I/O - same bucketing rules as reminderService.js's own
  // filterReminders/isTodayBucket/isUpcomingBucket (an undated or overdue
  // reminder always counts as "Today", never silently drops out of every
  // tab). Takes the full items array from a filter=everything fetch.
  function bucketReminders(all, filter, now) {
    const todayKey = istDayKeyOf(now);
    if (filter === 'completed') return all.filter((r) => r.status === 'completed');
    if (filter === 'completedToday') return all.filter((r) => r.status === 'completed' && r.completedAt && istDayKeyOf(new Date(r.completedAt)) === todayKey);
    const pending = all.filter((r) => r.status === 'pending');
    if (filter === 'upcoming') return pending.filter((r) => r.dueAt && istDayKeyOf(new Date(r.dueAt)) > todayKey);
    return pending.filter((r) => !r.dueAt || istDayKeyOf(new Date(r.dueAt)) <= todayKey); // 'today' (and legacy 'all')
  }
  // Instant, client-side-only tab switch (<100ms, no network) - renders
  // straight from the already-cached full list. Returns false (does
  // nothing) on a genuine cold cache, so callers can fall back to a real
  // network load exactly once.
  function applyReminderFilterFromCache(filter) {
    const cached = pageDataCache.reminders.get('everything');
    if (!cached) return false;
    renderRemindersData({ items: bucketReminders(cached.data.items, filter, new Date()), counts: cached.data.counts }, filter);
    return true;
  }
  // Speed/UX fix - the poll used to fire every 12s unconditionally, even
  // while the app was backgrounded/hidden (wasted requests, and a
  // re-render could land mid-scroll/mid-tap on return) and even while the
  // person was actively tapping/scrolling that exact instant. Tracks the
  // last touch/scroll so a tick due during active interaction is deferred
  // briefly and retried, instead of either firing mid-gesture or being
  // dropped outright.
  let lastCommsInteractionAt = 0;
  let commsPollRetryTimer = null;
  document.addEventListener('pointerdown', () => { lastCommsInteractionAt = Date.now(); }, { passive: true, capture: true });
  document.addEventListener('scroll', () => { lastCommsInteractionAt = Date.now(); }, { passive: true, capture: true });
  function pollCommsSummaryIfIdle() {
    if (document.hidden) return; // paused while backgrounded - see the visibilitychange handler below
    if (Date.now() - lastCommsInteractionAt < 2000) {
      if (!commsPollRetryTimer) commsPollRetryTimer = setTimeout(() => { commsPollRetryTimer = null; pollCommsSummaryIfIdle(); }, 500);
      return;
    }
    pollCommsSummary();
  }
  function handleCommsVisibilityChange() {
    if (!document.hidden) pollCommsSummary(); // refresh once immediately on return to foreground, don't wait for the next tick
  }
  function startCommsPolling() {
    if (commsPollTimer) return;
    pollCommsSummary();
    prefetchRemindersAll();
    // 12s (was 30s) - item 3's "a new sender/message slides in within
    // ~15s of the poller seeing it" - still lightweight (one small JSON
    // fetch) and pollCommsSummary only touches the DOM when something
    // actually changed, so this doesn't cost more than the occasional
    // extra network request when the panel is just sitting open.
    commsPollTimer = setInterval(pollCommsSummaryIfIdle, 12000);
    document.addEventListener('visibilitychange', handleCommsVisibilityChange);
  }
  function renderTodayUpdatesBadgeFromCache() {
    if (!pageDataCache.comms) return;
    const data = pageDataCache.comms;
    setCountBadge(todayUpdatesBadge, (data.importantMailsCount || 0) + (data.importantWhatsappCount || 0) + (data.remindersPendingCount || 0));
  }
  // Task 1 (speed fix) - prefetches the comms summary + reminders ONCE, the
  // instant this script runs on the dashboard page itself, well before the
  // person ever taps "Ask your assistant". Without this, pageDataCache.comms
  // starts genuinely empty and the FIRST panel open of a session always had
  // to pay for a full round trip before the badge/hub could show anything -
  // every page here already renders from cache first when it has one (see
  // showHub/loadCommsPage), this just makes sure there usually already IS
  // one by the time the panel opens.
  pollCommsSummary();
  prefetchRemindersAll();
  function stopCommsPolling() {
    clearInterval(commsPollTimer);
    commsPollTimer = null;
    document.removeEventListener('visibilitychange', handleCommsVisibilityChange);
    if (commsPollRetryTimer) { clearTimeout(commsPollRetryTimer); commsPollRetryTimer = null; }
  }

  // Sub-page state machine scoped to this panel - no visible tab bar.
  // Home is the only entry surface; Important Communications and a
  // WhatsApp conversation are each reached by tapping something and left
  // again with the back arrow in commsHead, exactly like the mockup.
  let panelView = 'home';
  let activeConvoChatId = null;

  // ---------- Back-navigation stack (item 3 of the UI-polish request) ----------
  // One entry per logical screen the panel has drilled into (Home is
  // always the base, index 0, never popped) - e.g. Home -> Today's
  // Updates -> Reminders -> "Today's Completed" is 4 entries, so 3 taps of
  // the back arrow (or 3 phone-back presses) return to Home, matching the
  // mockup's own example exactly. Distinct from `panelView` (a pure DOM-
  // visibility switch with no memory of how you got there) - this stack is
  // what makes "Today's Completed" pop back to the Reminders tab you were
  // actually on, not all the way out to the hub, and what lets the phone's
  // own back gesture/button behave identically to the in-app arrow.
  // Each push also advances real browser history (pushState) so the
  // hardware back button/gesture fires a popstate we can react to exactly
  // like an in-app back tap - openPanel()/closePanel() below keep the two
  // in sync (one base history entry while the panel is open, unwound on
  // close so leaving via the X button never leaves stale states behind).
  let navStack = [{ type: 'home' }];
  function pushNav(entry) {
    navStack.push(entry);
    try { window.history.pushState({ hrNav: true, depth: navStack.length }, ''); } catch (err) { /* best effort */ }
  }
  // A plain filter-chip tap (Today/Upcoming/Completed) is a LATERAL switch,
  // not a drill-down - it never pushes its own stack entry (see item 2:
  // instant, client-side, no navigation). But it must still keep the
  // current 'reminders' stack entry's own filter in sync, so that popping
  // back to it later (e.g. after drilling into "Today's Completed" or a
  // reminder's detail) lands on whichever tab was actually showing, not
  // whichever one was active the moment the page was first opened.
  function syncTopRemindersFilter(filter) {
    const top = navStack[navStack.length - 1];
    if (top && top.type === 'reminders') top.filter = filter;
  }
  function renderNavEntry(entry) {
    if (entry.type === 'home') showHome();
    else if (entry.type === 'hub') showHub();
    else if (entry.type === 'commsHub') showCommsHub();
    else if (entry.type === 'commsMail') showCommsMail();
    else if (entry.type === 'waAll') showWaAll();
    else if (entry.type === 'openFlows') showOpenFlows();
    else if (entry.type === 'attendanceRequests') showAttendanceRequests();
    else if (entry.type === 'templates') showTemplates();
    else if (entry.type === 'deliveryLog') showDeliveryLog();
    // TASK 4 (2026-11) + its follow-up, direct instruction - the 8
    // siteAliases/deptAliases/companyDetails/letterSettings/dataBackups/
    // aiUsage/settingsHistory/holidays branches that used to be here are
    // gone: all 8 pages moved out of the panel entirely (see
    // __hrAssistantOpenSiteAliases and its siblings above) and navStack
    // can never contain one of their old `type` values again.
    else if (entry.type === 'actionNeeded') showActionNeeded();
    else if (entry.type === 'conversation') openConversationPage(entry.chatId);
    else if (entry.type === 'reminders') { activeRemFilter = entry.filter; setPanelView('reminders'); loadRemindersPage(entry.filter); }
    else if (entry.type === 'reminderDetail') openReminderDetail(entry.id);
    else if (entry.type === 'automationList') openAutomationList();
    else if (entry.type === 'automation') openAutomationCreate(entry.task || null);
    else if (entry.type === 'workflowList') openWorkflowList();
    else if (entry.type === 'workflow') openWorkflowCreate(entry.task || null);
    else if (entry.type === 'workflowDetail') openWorkflowDetail(entry.id);
  }
  // Used by the in-app back arrow - defers to window.history.back() rather
  // than popping navStack directly, so the SAME popstate handler (below)
  // drives both the in-app arrow and the phone's own back gesture/button,
  // and the two can never drift out of sync with each other.
  function navBack() {
    if (navStack.length <= 1) { closePanel(); return; }
    try { window.history.back(); } catch (err) { navStack.pop(); renderNavEntry(navStack[navStack.length - 1]); }
  }
  window.addEventListener('popstate', (e) => {
    // Task 8 (2026-11) - a popstate our OWN closeHistorySheet() triggered
    // (unwinding its pushed entry after a non-back close) - not a real
    // back-press, ignore it entirely rather than acting on the panel's
    // nav stack underneath.
    if (ignoreNextPopstate) { ignoreNextPopstate = false; return; }
    if (panel.hidden) return; // not our history entry - the panel isn't even open
    // The recent-chats sheet owns the topmost history entry whenever it's
    // open (see openHistorySheet's own pushState) - back closes just the
    // sheet first, never the panel view underneath.
    if (sheetOpen) { closeHistorySheet(true); return; }
    if (!e.state || !e.state.hrNav || navStack.length <= 1) { closePanel(true); return; }
    navStack.pop();
    renderNavEntry(navStack[navStack.length - 1]);
  });

  const REMINDERS_BELL_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>';
  const MAIL_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M22 6l-10 7L2 6"/></svg>';
  const WHATSAPP_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38c1.45.79 3.08 1.21 4.79 1.21h.01c5.46 0 9.91-4.45 9.91-9.91C21.96 6.45 17.5 2 12.04 2zm5.75 14.02c-.24.68-1.39 1.32-1.9 1.4-.5.08-1.05.15-3.34-.7-2.8-1.05-4.6-3.85-4.74-4.03-.14-.18-1.14-1.51-1.14-2.88 0-1.37.72-2.04.98-2.32.26-.28.56-.34.75-.34h.53c.17 0 .4-.02.62.47.24.55.8 1.9.87 2.04.07.14.11.31.02.5-.09.19-.14.31-.28.47-.14.16-.29.36-.42.48-.14.13-.28.28-.12.55.16.27.71 1.17 1.53 1.89 1.05.93 1.94 1.22 2.21 1.36.27.14.43.12.59-.07.16-.19.68-.79.86-1.06.18-.27.36-.22.6-.13.24.09 1.55.73 1.81.86.27.14.44.2.51.31.07.11.07.61-.17 1.29z"/></svg>';

  function setPanelView(view) {
    panelView = view;
    const isHome = view === 'home';
    const isCommsHub = view === 'commsHub';
    const isCommsMail = view === 'commsMail';
    const isConvo = view === 'conversation';
    const isHub = view === 'hub';
    const isReminders = view === 'reminders';
    const isRemDetail = view === 'reminderDetail';
    const isWaAll = view === 'waAll';
    const isOpenFlows = view === 'openFlows';
    const isAttendanceRequests = view === 'attendanceRequests';
    const isTemplates = view === 'templates';
    const isDeliveryLog = view === 'deliveryLog';
    // TASK 4 (2026-11), direct instruction - siteAliases/deptAliases/
    // companyDetails/letterSettings/aiUsage/dataBackups/settingsHistory/
    // holidays moved OUT of the panel entirely (normal top-level views now
    // - see __hrAssistantOpenSiteAliases and its siblings) - setPanelView
    // can never be called with any of their old view names again, so
    // their own isXxx flags, the relocate-the-real-topbar mechanism, and
    // the doc-scroll-mode escape hatch are all gone.
    const isActionNeeded = view === 'actionNeeded';
    const isAutoList = view === 'automationList';
    const isAutomation = view === 'automation';
    // LIVE BUG FIX (2026-11): 'workflow'/'workflowList'/'workflowDetail'
    // were never recognized here at all - openWorkflowCreate/openWorkflowList/
    // openWorkflowDetail each called setPanelView with these view names, but
    // every OTHER page's own isX/hidden toggle below still ran (hiding
    // Reminders etc.), while no branch ever un-hid hrWorkflowPage/
    // hrWorkflowListPage/hrWorkflowDetailPage - so the panel went blank
    // (only the comms header remained) instead of showing the workflow page.
    const isWorkflowList = view === 'workflowList';
    const isWorkflow = view === 'workflow';
    const isWorkflowDetail = view === 'workflowDetail';
    const usesCommsHead = !isHome;
    if (homeHead) homeHead.hidden = !isHome;
    if (commsHead) commsHead.hidden = !usesCommsHead;
    // Live bug fix (2026-11), found while building this - the `hidden`
    // ATTRIBUTE doesn't reliably hide this element: .wf-topbar's own class
    // rule (`display: flex`) has EQUAL CSS specificity to the browser's
    // default `[hidden] { display: none }` and comes later in the
    // cascade, so it wins, leaving the element visibly displayed despite
    // `hidden` being set. An inline style always wins regardless of
    // specificity ties, so this toggles style.display directly instead.
    if (todayUpdatesCard) todayUpdatesCard.hidden = !isHome;
    messagesEl.hidden = !isHome;
    if (commsHubPage) commsHubPage.hidden = !isCommsHub;
    if (commsMailPage) commsMailPage.hidden = !isCommsMail;
    if (convoPage) convoPage.hidden = !isConvo;
    if (hubPage) hubPage.hidden = !isHub;
    if (remPage) remPage.hidden = !isReminders;
    if (remDetailPage) remDetailPage.hidden = !isRemDetail;
    if (commsWaAllPage) commsWaAllPage.hidden = !isWaAll;
    if (openFlowsPage) openFlowsPage.hidden = !isOpenFlows;
    if (attnPage) attnPage.hidden = !isAttendanceRequests;
    if (templatesPage) templatesPage.hidden = !isTemplates;
    if (deliveryLogPage) deliveryLogPage.hidden = !isDeliveryLog;
    // Export icon only ever shows for this one page's own header - every
    // other branch below never touches it, so it must be forced off by
    // default and only this page's own branch turns it back on.
    if (commsHeadExportBtn) commsHeadExportBtn.hidden = !isDeliveryLog;
    // TASK 4 (2026-11) + its follow-up - the 8 siteAliasesPage/
    // deptAliasesPage/companyDetailsPage/letterSettingsPage/aiUsagePage/
    // dataBackupsPage/settingsHistoryPage/holidaysPage .hidden toggles
    // that used to be here are gone: those elements moved out of the
    // panel into their own top-level .wf-view sections (now controlled by
    // setView/viewEls instead) - leaving a stale "force hidden whenever
    // this isn't the active PANEL view" toggle here would have
    // permanently hidden their content the moment any other panel view
    // was shown, even while their own top-level wrapper was visible.
    if (actionNeededPage) actionNeededPage.hidden = !isActionNeeded;
    if (autoListPage) autoListPage.hidden = !isAutoList;
    if (autoPage) autoPage.hidden = !isAutomation;
    if (wfListPage) wfListPage.hidden = !isWorkflowList;
    if (wfPage) wfPage.hidden = !isWorkflow;
    if (wfDetailPage) wfDetailPage.hidden = !isWorkflowDetail;
    // Task 4 (2026-10-31) - the "Ask your assistant" input bar now lives
    // ONLY in the SUBH chat box itself (Home) - every other page under
    // Today's Updates and SUBH Settings hides it, not just the handful
    // that used to be listed by name here.
    if (inputArea) inputArea.hidden = !isHome;
    // Item 3 (2026-11), direct instruction - default to visible; only the 7
    // SUBH-Settings sub-page branches below hide it (channel-neutral pages
    // never show a WhatsApp-styled icon bubble at all, not even an empty
    // one - .wf-comms-head-icon's own base class still has a background
    // circle even with no icon inside). style.display, not the `hidden`
    // attribute - see settingsPageTopbar's own comment above for why the
    // attribute alone doesn't reliably work against this class's own
    // unconditional `display: flex`.
    if (commsHeadIcon) commsHeadIcon.style.display = '';
    if (isCommsHub) {
      if (commsHeadIcon) commsHeadIcon.className = 'wf-comms-head-icon';
      if (commsHeadIcon) commsHeadIcon.innerHTML = MAIL_SVG;
      if (commsHeadTitle) commsHeadTitle.textContent = 'Important Communications';
      if (commsHeadSubtitle) commsHeadSubtitle.textContent = '';
    } else if (isCommsMail) {
      if (commsHeadIcon) commsHeadIcon.className = 'wf-comms-head-icon';
      if (commsHeadIcon) commsHeadIcon.innerHTML = MAIL_SVG;
      if (commsHeadTitle) commsHeadTitle.textContent = 'Mails';
      if (commsHeadSubtitle) commsHeadSubtitle.textContent = '';
      if (commsHeadBadge) commsHeadBadge.hidden = true;
    } else if (isWaAll) {
      if (commsHeadIcon) commsHeadIcon.className = 'wf-comms-head-icon whatsapp';
      if (commsHeadIcon) commsHeadIcon.innerHTML = WHATSAPP_SVG;
      if (commsHeadTitle) commsHeadTitle.textContent = 'Important WhatsApp';
      if (commsHeadSubtitle) commsHeadSubtitle.textContent = '';
    } else if (isConvo) {
      if (commsHeadIcon) commsHeadIcon.className = 'wf-comms-head-icon whatsapp';
      if (commsHeadIcon) commsHeadIcon.innerHTML = WHATSAPP_SVG;
      if (commsHeadSubtitle) commsHeadSubtitle.textContent = '';
    } else if (isOpenFlows) {
      if (commsHeadIcon) commsHeadIcon.className = 'wf-comms-head-icon whatsapp';
      if (commsHeadIcon) commsHeadIcon.innerHTML = WHATSAPP_SVG;
      if (commsHeadTitle) commsHeadTitle.textContent = 'Open flows';
      if (commsHeadSubtitle) commsHeadSubtitle.textContent = 'Confirmations still in progress';
      if (commsHeadBadge) commsHeadBadge.hidden = true;
    } else if (isAttendanceRequests) {
      if (commsHeadIcon) commsHeadIcon.className = 'wf-comms-head-icon whatsapp';
      if (commsHeadIcon) commsHeadIcon.innerHTML = WHATSAPP_SVG;
      if (commsHeadTitle) commsHeadTitle.textContent = 'Attendance requests';
      if (commsHeadSubtitle) commsHeadSubtitle.textContent = 'Leave, half-day, late, WFH';
      if (commsHeadBadge) commsHeadBadge.hidden = true;
    } else if (isTemplates) {
      if (commsHeadIcon) commsHeadIcon.className = 'wf-comms-head-icon whatsapp';
      if (commsHeadIcon) commsHeadIcon.innerHTML = WHATSAPP_SVG;
      if (commsHeadTitle) commsHeadTitle.textContent = 'Templates';
      if (commsHeadSubtitle) commsHeadSubtitle.textContent = 'Saved fixed replies for recurring topics';
      if (commsHeadBadge) commsHeadBadge.hidden = true;
    } else if (isDeliveryLog) {
      if (commsHeadIcon) commsHeadIcon.className = 'wf-comms-head-icon whatsapp';
      if (commsHeadIcon) commsHeadIcon.innerHTML = WHATSAPP_SVG;
      if (commsHeadTitle) commsHeadTitle.textContent = 'Delivery log';
      if (commsHeadSubtitle) commsHeadSubtitle.textContent = '';
      if (commsHeadBadge) commsHeadBadge.hidden = true;
    } else if (isActionNeeded) {
      if (commsHeadIcon) commsHeadIcon.className = 'wf-comms-head-icon whatsapp';
      if (commsHeadIcon) commsHeadIcon.innerHTML = WHATSAPP_SVG;
      if (commsHeadTitle) commsHeadTitle.textContent = 'Action needed';
      if (commsHeadSubtitle) commsHeadSubtitle.textContent = 'Waiting for your input';
      if (commsHeadBadge) commsHeadBadge.hidden = true;
    } else if (isHub) {
      if (commsHeadIcon) commsHeadIcon.className = 'wf-comms-head-icon';
      if (commsHeadIcon) commsHeadIcon.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>';
      if (commsHeadTitle) commsHeadTitle.textContent = "Today's Updates";
      if (commsHeadSubtitle) commsHeadSubtitle.textContent = '';
      if (commsHeadBadge) commsHeadBadge.hidden = true;
    } else if (isReminders) {
      if (commsHeadIcon) commsHeadIcon.className = 'wf-comms-head-icon reminders';
      if (commsHeadIcon) commsHeadIcon.innerHTML = REMINDERS_BELL_SVG;
      if (commsHeadTitle) commsHeadTitle.textContent = 'Reminders';
      if (commsHeadSubtitle) commsHeadSubtitle.textContent = 'Your pending tasks & follow-ups';
      // Never carries over a stale count from whatever page was open
      // before (e.g. mails+whatsapp total from Important Communications) -
      // loadRemindersPage's own renderRemindersData call sets the correct
      // counts.all value immediately after, from cache or a fresh fetch.
      if (commsHeadBadge) commsHeadBadge.hidden = true;
    } else if (isRemDetail) {
      if (commsHeadIcon) commsHeadIcon.className = 'wf-comms-head-icon reminders';
      if (commsHeadIcon) commsHeadIcon.innerHTML = REMINDERS_BELL_SVG;
      if (commsHeadSubtitle) commsHeadSubtitle.textContent = '';
      if (commsHeadBadge) commsHeadBadge.hidden = true;
    } else if (isAutoList) {
      if (commsHeadIcon) commsHeadIcon.className = 'wf-comms-head-icon reminders';
      if (commsHeadIcon) commsHeadIcon.innerHTML = '⚡';
      if (commsHeadTitle) commsHeadTitle.textContent = 'Automated Tasks';
      if (commsHeadSubtitle) commsHeadSubtitle.textContent = 'Your saved automations';
      if (commsHeadBadge) commsHeadBadge.hidden = true;
    } else if (isAutomation) {
      if (commsHeadIcon) commsHeadIcon.className = 'wf-comms-head-icon reminders';
      if (commsHeadIcon) commsHeadIcon.innerHTML = '⚡';
      if (commsHeadTitle) commsHeadTitle.textContent = autoEditingId ? 'Edit Automated Task' : 'Create Automated Task';
      if (commsHeadSubtitle) commsHeadSubtitle.textContent = 'Set up a task to run automatically';
      if (commsHeadBadge) commsHeadBadge.hidden = true;
    } else if (isWorkflowList) {
      if (commsHeadIcon) commsHeadIcon.className = 'wf-comms-head-icon reminders';
      if (commsHeadIcon) commsHeadIcon.innerHTML = '🔀';
      if (commsHeadTitle) commsHeadTitle.textContent = 'Automated Workflows';
      if (commsHeadSubtitle) commsHeadSubtitle.textContent = 'Your saved workflows';
      if (commsHeadBadge) commsHeadBadge.hidden = true;
    } else if (isWorkflow) {
      if (commsHeadIcon) commsHeadIcon.className = 'wf-comms-head-icon reminders';
      if (commsHeadIcon) commsHeadIcon.innerHTML = '🔀';
      if (commsHeadTitle) commsHeadTitle.textContent = wfEditingId ? 'Edit Workflow' : 'Create Workflow';
      if (commsHeadSubtitle) commsHeadSubtitle.textContent = 'Set up a multi-step workflow to run automatically';
      if (commsHeadBadge) commsHeadBadge.hidden = true;
    } else if (isWorkflowDetail) {
      if (commsHeadIcon) commsHeadIcon.className = 'wf-comms-head-icon reminders';
      if (commsHeadIcon) commsHeadIcon.innerHTML = '🔀';
      if (commsHeadTitle) commsHeadTitle.textContent = 'Workflow';
      if (commsHeadSubtitle) commsHeadSubtitle.textContent = '';
      if (commsHeadBadge) commsHeadBadge.hidden = true;
    }
  }

  function formatCommsTime(ts) {
    return typeof formatHistoryTime === 'function' ? formatHistoryTime(ts) : new Date(ts).toLocaleTimeString();
  }

  function waAvatarHtml(name, i) {
    const initials = typeof avatarInitials === 'function' ? avatarInitials(name) : (String(name || '?').slice(0, 2).toUpperCase());
    const cls = typeof avatarToneClass === 'function' ? avatarToneClass(i) : 'av-1';
    return '<span class="wf-emp-avatar ' + cls + '">' + escapeHtml(initials) + '</span>';
  }

  async function dismissSystemStrip() {
    if (commsSystemStrip) { commsSystemStrip.hidden = true; commsSystemStrip.innerHTML = ''; }
    // Task 5 (2026-10-29) - LIVE BUG: the dismissed notice kept reappearing
    // because this never touched pageDataCache.comms - loadCommsPage's own
    // stale-while-revalidate render (renders the CACHED data first, THEN
    // fetches fresh) was showing the just-dismissed notice again for a
    // moment on every return to the hub page, straight from the stale
    // cache, before the fresh fetch a moment later corrected it. Cleared
    // here too so the cache agrees with the server from this instant on,
    // not just after the next poll/fetch happens to land.
    if (pageDataCache.comms) { pageDataCache.comms.systemNotices = []; writePersistedCache('comms', pageDataCache.comms); }
    try {
      await fetch('/api/workforce/hr-assistant/subh-notifications/dismiss', { method: 'POST' });
    } catch (err) { /* best effort - it'll just show again next load */ }
  }

  // Shared by the Important Communications page's own WhatsApp section
  // and the full-screen "View All" page (same data, same row markup) -
  // includes the small manual-delete icon (per direct instruction: SUBH
  // never removes a row here on its own; this explicit action, or
  // resolving every one of its items individually, are the only ways).
  // it.needsYou/it.statusLabel: new fields from getWhatsappVisibilitySnapshot
  // - a resolved (non-needs-you) row gets a status pill instead of the
  // count badge, and no delete icon (there's nothing pending to clear on
  // a conversation SUBH already finished handling on its own - "Remove
  // from Important WhatsApp" has no meaning for a row that was never
  // "in" it to begin with, it's purely an activity-visibility entry).
  // Needs-you rows are rendered IDENTICALLY to before this change.
  function buildWaRowHtml(it, i) {
    const needsYou = it.needsYou !== false;
    // Task 1 (2026-10-29), "sort like WhatsApp" - the green "Auto-
    // replied"/"Answered" status pill is gone (replaced by the x button
    // below, on every row). "Reply failed" is kept - it's not the green
    // "all done" label this task is about, it's an active warning the
    // owner still needs to notice.
    const statusPillHtml = (!needsYou && it.statusLabel === 'Reply failed')
      ? '<span class="wf-comms-wa-row-status failed">' + escapeHtml(it.statusLabel) + '</span>'
      : '';
    const badgeHtml = needsYou
      ? (it.itemCount > 1
          ? '<span class="wf-comms-wa-row-badge count wi-count-badge danger wi-badge-pop">' + (it.itemCount > 99 ? '99+' : it.itemCount) + '</span>'
          : '<span class="wf-comms-wa-row-badge"></span>')
      : '';
    // Every row gets the x now, not just needs-you ones - tapping it
    // removes that sender's row (handleWaRowDelete's existing slide-out +
    // toast + Undo), and it reappears at the top in time order the next
    // time that sender messages.
    const deleteHtml =
      '<button type="button" class="wf-comms-wa-row-delete" data-chat-id="' + escapeHtml(it.chatId) + '" aria-label="Remove from Important WhatsApp" title="Remove from Important WhatsApp">' +
        '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>' +
      '</button>';
    return (
      '<div class="wf-comms-wa-row' + (needsYou ? '' : ' resolved') + '" data-chat-id="' + escapeHtml(it.chatId) + '" role="button" tabindex="0">' +
        waAvatarHtml(it.name, i) +
        '<span class="wf-comms-wa-row-main">' +
          '<span class="wf-comms-wa-row-top">' +
            '<span class="wf-comms-wa-row-name">' + escapeHtml(it.name || it.chatId) + '</span>' +
            '<span class="wf-comms-wa-row-time">' + (it.lastMessageTime ? formatCommsTime(it.lastMessageTime) : '') + '</span>' +
          '</span>' +
          '<span class="wf-comms-wa-row-preview">' + escapeHtml(it.lastMessageText || '') + '</span>' +
        '</span>' +
        statusPillHtml +
        badgeHtml +
        deleteHtml +
      '</div>'
    );
  }
  async function handleWaRowDelete(btn) {
    const chatId = btn.dataset.chatId;
    if (!(await showConfirmDialog('Remove this conversation from Important WhatsApp? This only hides it here - nothing is deleted, and it reappears if they message again.'))) return;
    const row = btn.closest('.wf-comms-wa-row');
    // Task 2: same row-close animation as Open Flows' Close, plus an
    // actual working Undo (not just a label) - the real whatsapp-dismiss
    // call is optimistically delayed until the toast's own undo window
    // (3s) passes with no Undo click, so Undo genuinely never happens
    // server-side rather than un-doing something already committed. No
    // backend change: dismissWhatsappItem is still called exactly once,
    // just later, and only if not undone.
    let undone = false;
    beginRowCloseExit(row);
    showProToast({
      title: 'Removed from Important WhatsApp',
      type: 'success',
      undo: () => { undone = true; cancelRowCloseExit(row); }
    });
    await new Promise((resolve) => setTimeout(resolve, 3000));
    if (undone) return;
    finishRowClose(row);
    try {
      const r = await postJson('/api/workforce/hr-assistant/whatsapp-dismiss', { chatId });
      if (!r.ok) throw new Error((r.data && r.data.error) || 'Could not remove.');
    } catch (err) {
      showActionToast(err.message || 'Could not remove - try again.', null, 'error');
    }
    // Re-fetch AFTER the delete attempt (success or failure) and re-render
    // whichever WhatsApp list is on screen - this also self-corrects the
    // row if the dismiss call above failed (it was removed optimistically
    // but never actually committed server-side), and guards against a
    // slightly-stale request already in flight (e.g. the View All page's
    // own background refresh) winning the race and silently re-adding it.
    // Task 3 (2026-10-31) - the Important WhatsApp page's own list is no
    // longer part of this payload; a delete made while that page is open
    // just reloads its first page fresh (same search query, if any)
    // instead of re-rendering from communications-summary.
    if (panelView === 'waAll') loadWaAllFirstPage();
    const fresh = await fetch('/api/workforce/hr-assistant/communications-summary').then((res) => res.json()).catch(() => null);
    if (fresh) {
      pageDataCache.comms = fresh;
      if (panelView === 'commsHub') renderCommsHubBadges(fresh);
      setCountBadge(todayUpdatesBadge, (fresh.importantMailsCount || 0) + (fresh.importantWhatsappCount || 0) + (fresh.remindersPendingCount || 0));
      // Only while the WhatsApp page is actually on screen - commsHeadBadge
      // is shared with the Reminders page header, which means something
      // completely different there (counts.all, set by its own
      // renderRemindersData); writing the mails+whatsapp total here
      // unconditionally could otherwise stomp that value if this delete
      // somehow resolves after the person has already navigated away.
      if (panelView === 'waAll') {
        setCountBadge(commsHeadBadge, (fresh.importantMailsCount || 0) + (fresh.importantWhatsappCount || 0));
      }
    }
  }
  // Binds both the row-tap (open conversation) and the delete icon for
  // whichever list container just got new rows (the mixed Important
  // Communications page, or the full-screen View All page).
  function wireWaRows(container) {
    if (!container) return;
    container.querySelectorAll('.wf-comms-wa-row').forEach((row) => {
      row.addEventListener('click', () => { pushNav({ type: 'conversation', chatId: row.dataset.chatId }); openConversationPage(row.dataset.chatId); });
    });
    container.querySelectorAll('.wf-comms-wa-row-delete').forEach((btn) => {
      btn.addEventListener('click', (e) => { e.stopPropagation(); handleWaRowDelete(btn); });
    });
  }
  // Task 3 (2026-10-31) - Important WhatsApp: ALL conversations, newest
  // first, server-paginated (30 at a time, GET
  // /hr-assistant/whatsapp-all-conversations) and server-SEARCHED - the
  // search bar's `q` is sent to that same endpoint, so it covers every
  // conversation the store holds, never just whichever pages happen to
  // be scrolled into view already. waAllRequestId guards against a stale
  // in-flight request (a slow earlier page-2 fetch, or a superseded
  // search) winning a race against a newer one and clobbering its result.
  const WA_ALL_PAGE_SIZE = 30;
  const WA_ALL_SCROLL_THRESHOLD_PX = 200;
  let waAllItems = [];
  let waAllOffset = 0;
  let waAllHasMore = true;
  let waAllLoading = false;
  let waAllQuery = '';
  let waAllRequestId = 0;
  let waAllSearchDebounceTimer = null;
  function waAllLoadMoreRowHtml() {
    return '<div class="wf-comms-wa-loadmore"><div class="spinner spinner-sm"></div></div>';
  }
  // Full (re)render - used only for a fresh load/search, where resetting
  // scroll to the top is correct/expected. loadWaAllMore below NEVER calls
  // this - it appends instead, so scrolling to load older conversations
  // never rebuilds (and never visibly jumps/flickers) the rows already on
  // screen, per the "no jump" requirement.
  // LIVE INCIDENT FIX (2026-11, direct instruction) - "No conversations"
  // (or the search-no-match text) must only ever mean the server really
  // returned zero - a failed/timed-out refresh is never allowed to render
  // identically to that. true only for the duration of a failed load with
  // nothing (cached or fresh) to show; cleared the moment any load
  // succeeds.
  let waAllStale = false;
  function wireWaAllRetryBtn() {
    const btn = document.getElementById('hrWaAllRetryBtn');
    if (btn) btn.addEventListener('click', () => {
      // Point 7 - visible feedback for the backoff delay itself (never a
      // silent no-op click while a repeated failure is being backed off).
      btn.disabled = true;
      btn.textContent = 'Retrying…';
      retryWithBackoff('waAll', async () => {
        await loadWaAllFirstPage();
        if (waAllStale) throw new Error('Conversations list retry still stale');
      }).catch(() => {}); // loadWaAllFirstPage's own render already shows the retry banner again
    });
  }
  function renderWaAllList() {
    if (!commsWaAllList) return;
    if (!waAllItems.length) {
      commsWaAllList.innerHTML = waAllLoading
        ? '<div class="wf-skeleton-list"><div class="wf-skeleton-row"></div><div class="wf-skeleton-row"></div><div class="wf-skeleton-row"></div></div>'
        : waAllStale
          ? '<div class="wf-comms-empty">Couldn\'t load conversations. <button type="button" class="wf-link-btn" id="hrWaAllRetryBtn">Retry</button></div>'
          : '<div class="wf-comms-empty">' + (waAllQuery ? 'No conversations match "' + escapeHtml(waAllQuery) + '".' : 'Nothing pending - all clear!') + '</div>';
      wireWaAllRetryBtn();
      return;
    }
    // A failed refresh with a still-good cache/previous list visible keeps
    // showing those real rows (never blanked), with a small retry banner
    // on top rather than silently doing nothing or hiding the problem.
    const staleBanner = (waAllStale && !waAllLoading) ? '<div class="wf-comms-stale-banner">Couldn\'t update the list. <button type="button" class="wf-link-btn" id="hrWaAllRetryBtn">Retry</button></div>' : '';
    commsWaAllList.innerHTML = staleBanner + waAllItems.map((it, i) => buildWaRowHtml(it, i)).join('') + (waAllHasMore ? waAllLoadMoreRowHtml() : '');
    wireWaAllRetryBtn();
    wireWaRows(commsWaAllList);
  }
  // Builds new rows in a detached wrapper and wires THEM ONLY, before
  // insertion - wiring via the shared container (like renderWaAllList
  // does) would re-select every already-wired row too and stack a
  // duplicate click/delete listener onto each one every time more load.
  function waRowsToFragment(items, startIndex) {
    const wrapper = document.createElement('div');
    wrapper.innerHTML = items.map((it, i) => buildWaRowHtml(it, startIndex + i)).join('');
    wireWaRows(wrapper);
    const frag = document.createDocumentFragment();
    while (wrapper.firstChild) frag.appendChild(wrapper.firstChild);
    return frag;
  }
  // LIVE INCIDENT FIX (2026-11, direct instruction) - this never checked
  // r.ok, and the route could return a bare 500 (now a 200 with
  // stale:true instead, see workforceRoutes.js) - either way, a real
  // backend failure used to parse fine as JSON and flow straight through
  // as if it were a genuinely empty success. Both now throw, so the
  // existing catch blocks below actually run instead of silently
  // "succeeding" with nothing.
  async function fetchWaAllPage(offset) {
    const qs = new URLSearchParams({ offset: String(offset), limit: String(WA_ALL_PAGE_SIZE) });
    if (waAllQuery) qs.set('q', waAllQuery);
    const r = await fetch('/api/workforce/hr-assistant/whatsapp-all-conversations?' + qs.toString());
    const data = await r.json();
    if (!r.ok || data.stale) throw new Error((data && data.error) || 'Conversations list read failed');
    return data;
  }
  // SPEED FIX (2026-11, direct instruction) - a plain (no search) open of
  // this page used to ALWAYS blank the list and block on a fresh fetch
  // before any row could paint, even though the previous visit's first
  // page is almost always still perfectly good. Caches just that one
  // default page (pageDataCache.waAllFirst) and renders it instantly on a
  // warm cache; a real search query (waAllQuery non-empty) is completely
  // unaffected - it still always starts blank and fetches fresh, per the
  // existing direct instruction (Task 3, 2026-10-31) that a stale SEARCH
  // result must never carry over between visits. Always still fetches
  // fresh in the background and quietly replaces the cached render when
  // it lands - same stale-while-revalidate convention as every other list
  // in this file.
  async function loadWaAllFirstPage() {
    const myRequestId = ++waAllRequestId;
    waAllLoading = true;
    waAllOffset = 0;
    const cached = !waAllQuery ? pageDataCache.waAllFirst : null;
    if (cached) {
      waAllItems = cached.items;
      waAllOffset = waAllItems.length;
      waAllHasMore = cached.hasMore;
    } else {
      waAllItems = [];
    }
    renderWaAllList();
    try {
      const data = await fetchWaAllPage(0);
      if (myRequestId !== waAllRequestId) return; // superseded by a newer search/reload
      waAllItems = data.items || [];
      waAllOffset = waAllItems.length;
      waAllHasMore = Boolean(data.hasMore);
      waAllStale = false;
      if (!waAllQuery) pageDataCache.waAllFirst = { items: waAllItems, hasMore: waAllHasMore };
    } catch (err) {
      // LIVE INCIDENT FIX (2026-11, direct instruction) - a failed refresh
      // must never replace a good cache/list with an empty one, and must
      // never overwrite the persisted cache with this failure either
      // (previously nothing stopped that - see fetchWaAllPage's own
      // comment). waAllItems/pageDataCache.waAllFirst are both left
      // exactly as they were; only the stale flag changes, so
      // renderWaAllList shows a Retry banner instead of a blank/empty page.
      waAllStale = true;
      if (!cached) waAllHasMore = false; // nothing real to paginate from yet
    } finally {
      waAllLoading = false;
      renderWaAllList();
    }
  }
  async function loadWaAllMore() {
    if (waAllLoading || !waAllHasMore || !commsWaAllList) return;
    const myRequestId = waAllRequestId;
    waAllLoading = true;
    let loadMoreEl = commsWaAllList.querySelector('.wf-comms-wa-loadmore');
    if (!loadMoreEl) commsWaAllList.insertAdjacentHTML('beforeend', waAllLoadMoreRowHtml());
    try {
      const data = await fetchWaAllPage(waAllOffset);
      if (myRequestId !== waAllRequestId) return; // superseded by a newer search/reload
      const newItems = data.items || [];
      const startIndex = waAllItems.length;
      waAllItems = waAllItems.concat(newItems);
      waAllOffset = waAllItems.length;
      waAllHasMore = Boolean(data.hasMore);
      loadMoreEl = commsWaAllList.querySelector('.wf-comms-wa-loadmore');
      if (loadMoreEl) loadMoreEl.remove();
      commsWaAllList.appendChild(waRowsToFragment(newItems, startIndex));
      if (waAllHasMore) commsWaAllList.insertAdjacentHTML('beforeend', waAllLoadMoreRowHtml());
    } catch (err) {
      loadMoreEl = commsWaAllList.querySelector('.wf-comms-wa-loadmore');
      if (loadMoreEl) loadMoreEl.remove(); // next scroll near the bottom just retries
    } finally {
      waAllLoading = false;
    }
  }
  if (commsWaAllPage) {
    commsWaAllPage.addEventListener('scroll', () => {
      if (panelView !== 'waAll') return;
      const { scrollTop, scrollHeight, clientHeight } = commsWaAllPage;
      if (scrollHeight - scrollTop - clientHeight < WA_ALL_SCROLL_THRESHOLD_PX) loadWaAllMore();
    });
  }
  if (commsWaAllSearch) {
    commsWaAllSearch.addEventListener('input', () => {
      waAllQuery = commsWaAllSearch.value.trim();
      if (commsWaAllSearchClear) commsWaAllSearchClear.hidden = !waAllQuery;
      clearTimeout(waAllSearchDebounceTimer);
      waAllSearchDebounceTimer = setTimeout(loadWaAllFirstPage, 250);
    });
  }
  if (commsWaAllSearchClear) {
    commsWaAllSearchClear.addEventListener('click', () => {
      commsWaAllSearch.value = '';
      waAllQuery = '';
      commsWaAllSearchClear.hidden = true;
      clearTimeout(waAllSearchDebounceTimer);
      loadWaAllFirstPage();
      commsWaAllSearch.focus();
    });
  }

  // Task 4 (2026-10-28) - the two hub-tile badges (Mails / WhatsApp),
  // shared between the initial render and every live poll tick while the
  // hub itself is on screen.
  function renderCommsHubBadges(data) {
    setCountBadge(commsHubMailBadge, data.importantMailsCount || 0);
    setCountBadge(commsHubWaBadge, data.importantWhatsappCount || 0);
    const total = (data.importantMailsCount || 0) + (data.importantWhatsappCount || 0);
    setCountBadge(commsHeadBadge, total);
  }
  function renderCommsData(data) {
    renderCommsHubBadges(data);

    const notices = data.systemNotices || [];
    if (commsSystemStrip) {
      if (notices.length) {
        commsSystemStrip.hidden = false;
        commsSystemStrip.innerHTML =
          '<span class="wf-comms-system-strip-text">' + notices.map((n) => formatNoticeHtml(n.text)).join('\n') + '</span>' +
          '<button type="button" class="wf-comms-system-strip-dismiss" aria-label="Dismiss">' +
            '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>' +
          '</button>';
        const dismissBtn = commsSystemStrip.querySelector('.wf-comms-system-strip-dismiss');
        if (dismissBtn) dismissBtn.addEventListener('click', dismissSystemStrip);
      } else {
        commsSystemStrip.hidden = true;
        commsSystemStrip.innerHTML = '';
      }
    }

    // Phase 3 builds real Gmail-backed important mails - for now this is
    // a plain, honest empty state rather than a fake/mocked list.
    if (commsMailCard) commsMailCard.textContent = 'Mail integration coming soon.';
  }

  // The WhatsApp sub-page (Task 4; Task 3 2026-10-31: now its own
  // paginated/searched endpoint - see loadWaAllFirstPage - rather than a
  // field on the shared communications-summary payload). A fresh open of
  // the page always starts with the search cleared and the first page
  // freshly loaded - never carries a stale query or a stale list over
  // from a previous visit.
  function showWaAll() {
    setPanelView('waAll');
    if (commsWaAllSearch) commsWaAllSearch.value = '';
    waAllQuery = '';
    if (commsWaAllSearchClear) commsWaAllSearchClear.hidden = true;
    loadWaAllFirstPage();
  }
  if (commsHubWaTile) commsHubWaTile.addEventListener('click', () => { pushNav({ type: 'waAll' }); showWaAll(); });
  // The Mails sub-page (Task 4) - static placeholder today (Phase 3 builds
  // real Gmail-backed mail), but still a real page/nav entry so the
  // pattern mirrors WhatsApp's own and is ready to hold real content.
  function showCommsMail() {
    setPanelView('commsMail');
    if (commsMailCard) commsMailCard.textContent = 'Mail integration coming soon.';
  }
  if (commsHubMailTile) commsHubMailTile.addEventListener('click', () => { pushNav({ type: 'commsMail' }); showCommsMail(); });

  // "Open flows" - owner visibility fix for the stuck-test-confirmation
  // incident (a week-old pending confirmation silently blocked every new
  // HR flow from that sender, and the owner had no way to see or clear
  // it). Lists every open STEP1/2 HR-note flow and open STEP3+
  // confirmation so Subhodeep can close stuck/test ones himself.
  const OPEN_FLOWS_WAITING_ON_ICON = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>';
  function openFlowsAgeLabel(ageMs) {
    const mins = Math.max(0, Math.round(ageMs / 60000));
    if (mins < 60) return mins + 'm';
    const hours = Math.round(mins / 60);
    if (hours < 24) return hours + 'h';
    return Math.round(hours / 24) + 'd';
  }
  function openFlowsWaitingOnLabel(it) {
    if (it.waitingOn === 'manager') return "Waiting for " + (it.manager || 'the manager') + "'s confirmation";
    if (it.waitingOn === 'owner') return 'Waiting for your review';
    return "Waiting for the sender's reply";
  }
  function renderOpenFlowsList(items) {
    if (!openFlowsList) return;
    if (!items.length) { openFlowsList.innerHTML = '<div class="wf-rem-empty">No open flows.</div>'; return; }
    openFlowsList.innerHTML = items.map((it) => {
      const sender = senderDisplay(it.senderName, it.phone);
      const managerLine = it.manager ? senderDisplay(it.manager, it.managerPhone) : 'Not chosen yet';
      return '<div class="wf-auto-task-card wf-open-flow-row" data-chat-id="' + escapeHtml(it.phone || '') + '" role="button" tabindex="0">' +
        '<div class="wf-auto-task-head"><div style="flex:1;min-width:0">' +
          '<div class="wf-auto-task-subject">' + escapeHtml(sender) + '</div>' +
          '<div class="wf-auto-hint">' + escapeHtml(it.topic || 'HR matter') + (it.detail ? ' · ' + escapeHtml(it.detail) : '') + '</div>' +
          '<div class="wf-auto-hint">Manager: ' + escapeHtml(managerLine) + '</div>' +
          '<div class="wf-auto-hint" style="display:flex;align-items:center;gap:4px">' + OPEN_FLOWS_WAITING_ON_ICON + escapeHtml(openFlowsWaitingOnLabel(it)) + '</div>' +
          '<div class="wf-auto-hint">' + escapeHtml(openFlowsAgeLabel(it.ageMs)) + ' ago</div>' +
        '</div></div>' +
        '<div class="wf-auto-actions">' +
          '<button type="button" class="danger" data-kind="' + escapeHtml(it.kind) + '" data-phone="' + escapeHtml(it.phone || '') + '" data-id="' + escapeHtml(it.id || '') + '">Close</button>' +
        '</div></div>';
    }).join('');
    openFlowsList.querySelectorAll('.wf-open-flow-row').forEach((row) => {
      row.addEventListener('click', () => { pushNav({ type: 'conversation', chatId: row.dataset.chatId }); openConversationPage(row.dataset.chatId); });
    });
    // Attached directly to each Close button (not delegated on the list
    // container) so stopPropagation runs BEFORE the row's own click
    // listener above - a delegated listener on an ancestor fires only
    // after the row's own listener already would have, too late to stop it.
    openFlowsList.querySelectorAll('button[data-kind]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const kind = btn.dataset.kind, phone = btn.dataset.phone, id = btn.dataset.id;
        if (!(await showConfirmDialog('Close this flow? This stops any further messages for it and removes it from this list - use it for stuck or test flows only.', { confirmLabel: 'Close flow' }))) return;
        await runButtonAction(btn, () => postJsonOrThrow('/api/workforce/hr-assistant/open-flows/close', { kind, phone: phone || undefined, id: id || undefined }), () => {
          // Task 2: row slides+fades, the list closes its own gap, the
          // shared toast rises in with a self-drawing check - reused as-is
          // by Important WhatsApp's remove (x) below. refreshOpenFlowsBadge
          // (not loadOpenFlows) re-syncs the cache/badge without a stale-
          // cache re-render racing this row's own exit animation.
          closeRowWithToast(btn.closest('.wf-open-flow-row'), { title: 'Flow closed', type: 'success' });
          refreshOpenFlowsBadge();
        });
      });
    });
  }
  async function loadOpenFlowsItems() {
    const resp = await fetch('/api/workforce/hr-assistant/open-flows');
    const data = await resp.json();
    return data.items || [];
  }
  // Stale-while-revalidate (speed fix) - same convention as the other
  // list pages: render the cached list instantly, refresh in the background.
  async function loadOpenFlows() {
    if (!openFlowsList) return;
    if (pageDataCache.openFlows) renderOpenFlowsList(pageDataCache.openFlows);
    else openFlowsList.innerHTML = '<div class="wf-skeleton-list"><div class="wf-skeleton-row"></div><div class="wf-skeleton-row"></div></div>';
    try {
      const items = await loadOpenFlowsItems();
      pageDataCache.openFlows = items;
      if (panelView === 'openFlows') renderOpenFlowsList(items);
    } catch (err) {
      if (!pageDataCache.openFlows) openFlowsList.innerHTML = '<div class="wf-rem-empty">Could not load open flows.</div>';
    }
  }
  // The entry icon's own badge (hidden at 0) - refreshed whenever
  // Important Communications loads, since that's the only place the icon
  // itself is visible (see loadCommsPage below).
  async function refreshOpenFlowsBadge() {
    if (!openFlowsBadge) return;
    try {
      const items = await loadOpenFlowsItems();
      pageDataCache.openFlows = items;
      setCountBadge(openFlowsBadge, items.length);
      if (panelView === 'openFlows') renderOpenFlowsList(items);
    } catch (err) { /* keep showing whatever was last known */ }
  }
  function showOpenFlows() {
    setPanelView('openFlows');
    loadOpenFlows();
  }

  // Task 6 (2026-11) - "Attendance Requests" (upgrades the Open flows
  // entry point above - same icon, same badge element, now showing the
  // in-progress attendance-request count instead). Every attendance-type
  // request (leave/half-day/late/WFH/early leave/comp-off/duty change/
  // regularisation/other) SUBH's HR-note/confirmation flow has ever
  // handled, kept permanently.
  const ATTN_STEP_ORDER = ['Received', 'Approver named', 'Manager asked', 'Manager confirmed', 'Employee informed'];
  let attnState = { month: null, status: 'in_progress', type: 'all' };
  function attnMonthLabel(monthKey) {
    const [y, m] = monthKey.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  }
  // Task 1 (2026-11) LIVE BUG FIX: used to be a rolling "last 12 months"
  // window, which reached back into the PREVIOUS financial year (e.g.
  // December 2025) - the month list now starts at April of the current
  // financial year (April-March) and runs up to the current month only,
  // newest first.
  function populateAttnMonthSelect() {
    if (!attnMonthSelect || attnMonthSelect.options.length) return;
    const now = new Date();
    const curY = now.getUTCFullYear(), curM = now.getUTCMonth(); // 0-indexed
    const fyStartYear = curM >= 3 ? curY : curY - 1; // financial year begins April
    const months = [];
    let y = fyStartYear, m = 3;
    while (y < curY || (y === curY && m <= curM)) {
      months.push(y + '-' + String(m + 1).padStart(2, '0'));
      m++;
      if (m > 11) { m = 0; y++; }
    }
    months.reverse();
    months.forEach((key) => {
      const opt = document.createElement('option');
      opt.value = key;
      opt.textContent = attnMonthLabel(key);
      attnMonthSelect.appendChild(opt);
    });
    attnState.month = attnMonthSelect.value;
  }
  function attnDateTime(ts) {
    if (!ts) return '';
    return new Date(ts).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'Asia/Kolkata' }) + ', ' +
      new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' });
  }
  // The 5-step progress line - completed steps green, the current step
  // amber, pending steps grey (CSS handles the actual colouring via these
  // 3 state classes, same "done/current/pending" convention the rest of
  // this app's step-style UI already uses).
  function attnProgressHtml(item) {
    const stepIndex = { 'Received': 0, 'Approver named': 1, 'Manager asked': 2, 'Manager confirmed/denied': 3, 'Employee informed': 4, 'Expired': 2, 'Unconfirmed – HR to decide': 2, 'Cancelled': -1 }[item.currentStep];
    const completedUpTo = item.status === 'completed' ? 4 : (stepIndex === -1 ? -1 : stepIndex);
    return '<div class="wf-attn-progress">' + ATTN_STEP_ORDER.map((label, i) => {
      const dotState = completedUpTo < 0 ? 'cancelled' : i < completedUpTo ? 'done' : i === completedUpTo ? 'current' : 'pending';
      return '<span class="wf-attn-step wf-attn-step-' + dotState + '"><span class="wf-attn-step-dot"></span><span class="wf-attn-step-label">' + label + '</span></span>';
    }).join('') + '</div>';
  }
  function attnStatusLineHtml(item) {
    if (item.status === 'completed') {
      const decision = item.managerDecision === 'confirmed' ? 'Confirmed' : 'Denied';
      return '<span class="wf-attn-status-line done">✓ ' + decision + ' by ' + escapeHtml(item.approverName || 'the manager') + ' · employee informed ' + attnDateTime(item.employeeInformedAt) + '</span>';
    }
    if (item.status === 'expired') return '<span class="wf-attn-status-line expired">⚠ Expired — no manager reply in 7 days</span>';
    if (item.status === 'unconfirmed_hr_decide') return '<span class="wf-attn-status-line expired">⚠ Manager never confirmed by the monthly cutoff — your decision needed</span>';
    if (item.status === 'cancelled') return '<span class="wf-attn-status-line cancelled">Cancelled</span>';
    const w = item.waitingOn;
    if (!w) return '';
    const since = openFlowsAgeLabel(Date.now() - (w.since || item.receivedAt));
    // Task 1 (2026-11) LIVE BUG FIX: the status line used to fall back to
    // the raw employeeName field, which can be the literal "The sender"
    // placeholder (never a real name) - first name or the number only,
    // same as every other sentence-style sender reference in this app.
    const firstName = item.employeeName ? String(item.employeeName).trim().split(/\s+/)[0] : null;
    const who = w.who === 'sender' ? (firstName || item.senderPhone) + ' to name the approver' : (w.name || 'the manager') + "'s reply";
    return '<span class="wf-attn-status-line waiting">' + OPEN_FLOWS_WAITING_ON_ICON + ' Waiting for ' + escapeHtml(who) + ' · ' + since + '</span>';
  }
  // LIVE INCIDENT (2026-11), direct instruction, point 1 - "an escalated
  // request shows a red 'Escalated' pill... clears when the manager
  // replies, when I Close the request, or when it moves to 'HR to
  // decide' at the 24th cutoff." it.escalatedAt itself is only ever set
  // by the backend while the linked confirmation is still genuinely
  // 'awaiting_manager' (see GET /hr-assistant/attendance-requests) - a
  // reply, a Close, or the cutoff all move that status away on their
  // own, so this pill already clears itself with no extra client logic.
  function attnEscalatedPillHtml(it) {
    if (!it.escalatedAt) return '';
    return '<span class="wf-attn-escalated-pill">Escalated — Manager not responding · escalated ' + escapeHtml(attnDateTime(it.escalatedAt)) + '</span>';
  }
  function renderAttnList(items) {
    if (!attnList) return;
    if (!items.length) { attnList.innerHTML = '<div class="wf-rem-empty">No attendance requests for this filter.</div>'; return; }
    attnList.innerHTML = items.map((it) => {
      const badgeClass = { 'Leave': 'leave', 'Half-day': 'halfday', 'Late': 'late', 'WFH': 'wfh', 'Early leave': 'early', 'Comp-off': 'compoff', 'Duty change': 'duty', 'Official duty': 'duty', 'Other': 'other', 'Regularisation': 'reg' }[it.requestType] || 'other';
      // LIVE INCIDENT (2026-12), direct instruction - Remind must also
      // recover a card blocked at the approver stage BEFORE it ever
      // reached a manager (cancelReason set by recordBlockedAtApprover,
      // e.g. the old Director rule - since removed), not just a normal
      // in-progress wait. "Add approver" is a SEPARATE, additional action
      // for a card with no approver named at all yet (still waiting on the
      // sender to name one) - the owner can pick one directly instead of
      // waiting, alongside the existing Remind-the-sender nudge.
      const canRemind = it.status === 'in_progress' || (it.status === 'cancelled' && it.cancelReason);
      const canAddApprover = !it.approverName && it.status === 'in_progress';
      const canClose = it.status === 'in_progress' || it.status === 'expired';
      // Direct instruction (2026-11) - "HR to decide": the owner marks
      // Approved/Rejected directly here (manager never answered by the
      // cutoff), with "Inform employee" as their own explicit per-
      // decision choice - never sent automatically.
      const canHrDecide = it.status === 'unconfirmed_hr_decide';
      // Task 1 (2026-11) LIVE BUG FIX: used to show the raw employeeName
      // (which can be the literal "The sender" placeholder) - the SAME
      // shared "Name · Number" formatter every other WhatsApp-derived
      // list in this app already uses, falling back to just the phone
      // number when no real employee match was found at all.
      const nameLine = escapeHtml(senderDisplay(it.employeeName, it.senderPhone)) + (it.employeeId ? ' · ' + escapeHtml(it.employeeId) : '');
      return '<div class="wf-auto-task-card wf-attn-row" data-id="' + escapeHtml(it.id) + '">' +
        '<div class="wf-auto-task-head"><div style="flex:1;min-width:0">' +
          '<div class="wf-auto-task-subject">' + nameLine + '</div>' +
          '<div class="wf-auto-hint">For ' + escapeHtml(it.requestDates) + ' · received ' + attnDateTime(it.receivedAt) + '</div>' +
        '</div><span class="wf-attn-type-badge wf-attn-type-' + badgeClass + '">' + escapeHtml(it.requestType) + '</span></div>' +
        attnProgressHtml(it) +
        attnStatusLineHtml(it) +
        attnEscalatedPillHtml(it) +
        (canRemind || canAddApprover || canClose ? '<div class="wf-open-flow-actions">' +
          (canRemind ? '<button type="button" class="wf-attn-action-btn wf-attn-remind-btn" data-id="' + escapeHtml(it.id) + '">Remind</button>' : '') +
          (canAddApprover ? '<button type="button" class="wf-attn-action-btn outline wf-attn-add-approver-btn" data-id="' + escapeHtml(it.id) + '">Add approver</button>' : '') +
          (canClose ? '<button type="button" class="wf-attn-action-btn outline wf-attn-close-btn" data-id="' + escapeHtml(it.id) + '">Close</button>' : '') +
          '</div>' : '') +
        (canHrDecide ?
          '<label class="wf-attn-inform-row"><input type="checkbox" class="wf-attn-inform-checkbox" data-id="' + escapeHtml(it.id) + '" /> Inform employee</label>' +
          '<div class="wf-open-flow-actions">' +
            '<button type="button" class="wf-attn-action-btn wf-attn-hr-decide-btn" data-id="' + escapeHtml(it.id) + '" data-decision="approved">Approve</button>' +
            '<button type="button" class="wf-attn-action-btn outline wf-attn-hr-decide-btn" data-id="' + escapeHtml(it.id) + '" data-decision="rejected">Reject</button>' +
          '</div>' : '') +
      '</div>'; // Task 14 (2026-11) LIVE BUG FIX - this card's own OUTER div was never closed, so the browser's HTML error-recovery nested every next card inside the previous one (box inside box inside box, narrower each time, labels squashed) instead of a flat list of same-width cards.
    }).join('');
    attnList.querySelectorAll('.wf-attn-remind-btn').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!(await showConfirmDialog('Send a reminder to whoever this request is waiting on?'))) return;
        try {
          await postJsonOrThrow('/api/workforce/hr-assistant/attendance-requests/' + encodeURIComponent(btn.dataset.id) + '/remind', {});
          showProToast({ title: 'Reminder sent' });
          // A card blocked at the approver stage moves back to "in
          // progress" once this succeeds (see attendanceRequestService.js's
          // sendManagerConfirmationNow) - reload so its status/actions on
          // screen reflect that straight away, not just on the next poll.
          loadAttendanceRequests();
        } catch (err) {
          showProToast({ title: err.message || 'Could not send the reminder', type: 'error' });
        }
      });
    });
    attnList.querySelectorAll('.wf-attn-add-approver-btn').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const picked = await showApproverPickerDialog();
        if (!picked) return;
        if (!(await showConfirmDialog('Send the manager confirmation to ' + picked.name + '?'))) return;
        try {
          await postJsonOrThrow('/api/workforce/hr-assistant/attendance-requests/' + encodeURIComponent(btn.dataset.id) + '/remind', { approverPhone: picked.phone, approverName: picked.name });
          showProToast({ title: 'Confirmation sent to ' + picked.name });
          loadAttendanceRequests();
        } catch (err) {
          showProToast({ title: err.message || 'Could not send the confirmation', type: 'error' });
        }
      });
    });
    attnList.querySelectorAll('.wf-attn-close-btn').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!(await showConfirmDialog('Close this attendance request? It stays in the list, marked Cancelled.'))) return;
        try {
          await postJsonOrThrow('/api/workforce/hr-assistant/attendance-requests/' + encodeURIComponent(btn.dataset.id) + '/close', {});
          showProToast({ title: 'Request closed' });
          loadAttendanceRequests();
        } catch (err) {
          showProToast({ title: err.message || 'Could not close the request', type: 'error' });
        }
      });
    });
    // Direct instruction (2026-11) - "HR to decide": Approve/Reject,
    // with "Inform employee" read fresh from its own checkbox at click
    // time (the owner's explicit per-decision choice, never automatic).
    attnList.querySelectorAll('.wf-attn-hr-decide-btn').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const decision = btn.dataset.decision;
        const verb = decision === 'approved' ? 'Approve' : 'Reject';
        if (!(await showConfirmDialog(verb + ' this attendance request? The manager never confirmed it by the monthly cutoff.'))) return;
        const checkbox = attnList.querySelector('.wf-attn-inform-checkbox[data-id="' + CSS.escape(btn.dataset.id) + '"]');
        const informEmployee = Boolean(checkbox && checkbox.checked);
        try {
          await postJsonOrThrow('/api/workforce/hr-assistant/attendance-requests/' + encodeURIComponent(btn.dataset.id) + '/hr-decide', { decision, informEmployee });
          showProToast({ title: verb + 'd' + (informEmployee ? ' · employee informed' : '') });
          loadAttendanceRequests();
        } catch (err) {
          showProToast({ title: err.message || 'Could not record the decision', type: 'error' });
        }
      });
    });
  }
  // Extracted (speed fix) so the same "apply this response's chips/count
  // label/list" logic can run either from a warm cache (instantly) or
  // from a fresh fetch (below) - never duplicated.
  function applyAttnData(data) {
    if (attnStatusChips) {
      attnStatusChips.querySelectorAll('.wf-rem-chip').forEach((chip) => {
        const c = (data.counts || {})[chip.dataset.status] || 0;
        const countEl = chip.querySelector('.wf-rem-chip-count');
        if (countEl) countEl.textContent = c;
      });
    }
    if (attnCountLabel) {
      attnCountLabel.textContent = (data.items || []).length + ' ' + attnState.status.replace('_', ' ');
    }
    renderAttnList(data.items || []);
  }
  // SPEED FIX (2026-11, direct instruction) - this used to ALWAYS show a
  // skeleton and block on a fresh fetch before any content could paint,
  // for every filter combination, every single time. Caches the last
  // response per exact filter combo (month+type+status) and renders it
  // instantly on a warm cache - same stale-while-revalidate convention as
  // every other list in this file; always still fetches fresh in the
  // background and quietly reconciles if the owner hasn't since switched
  // to a different month/type/status.
  async function loadAttendanceRequests() {
    if (!attnList) return;
    populateAttnMonthSelect();
    const cacheKey = attnState.month + '|' + attnState.type + '|' + attnState.status;
    const qs = new URLSearchParams({ month: attnState.month, type: attnState.type, status: attnState.status });
    const cached = pageDataCache.attn.get(cacheKey);
    if (cached) applyAttnData(cached);
    else attnList.innerHTML = '<div class="wf-skeleton-list"><div class="wf-skeleton-row"></div><div class="wf-skeleton-row"></div></div>';
    try {
      const resp = await fetch('/api/workforce/hr-assistant/attendance-requests?' + qs.toString());
      const data = await resp.json();
      pageDataCache.attn.set(cacheKey, data);
      persistMapCache('attn', pageDataCache.attn);
      // The owner may have already switched month/type/status while this
      // was in flight - a stale response for the OLD combo must never
      // paint over whatever's now showing for the new one.
      if (cacheKey !== attnState.month + '|' + attnState.type + '|' + attnState.status) return;
      applyAttnData(data);
    } catch (err) {
      if (!cached) attnList.innerHTML = '<div class="wf-rem-empty">Could not load attendance requests.</div>';
    }
  }
  if (attnMonthSelect) attnMonthSelect.addEventListener('change', () => { attnState.month = attnMonthSelect.value; loadAttendanceRequests(); });
  if (attnStatusChips) {
    attnStatusChips.querySelectorAll('.wf-rem-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        attnStatusChips.querySelectorAll('.wf-rem-chip').forEach((c) => c.setAttribute('aria-pressed', 'false'));
        chip.setAttribute('aria-pressed', 'true');
        attnState.status = chip.dataset.status;
        loadAttendanceRequests();
      });
    });
  }
  if (attnTypeChips) {
    attnTypeChips.querySelectorAll('.wf-attn-type-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        attnTypeChips.querySelectorAll('.wf-attn-type-chip').forEach((c) => c.setAttribute('aria-pressed', 'false'));
        chip.setAttribute('aria-pressed', 'true');
        attnState.type = chip.dataset.type;
        loadAttendanceRequests();
      });
    });
  }
  function attnExportUrl(format) {
    const qs = new URLSearchParams({ month: attnState.month, type: attnState.type, format });
    return '/api/workforce/hr-assistant/attendance-requests/export?' + qs.toString();
  }
  // Task 1 (2026-11) LIVE BUG FIX: a bare `location.href`/new-tab
  // navigation to an authenticated API route doesn't carry whatever this
  // deployment's own login/session layer needs (live symptom: a blank
  // page showing {"error":"not_authenticated","ok":false}) - every OTHER
  // download in this app goes through the page's own fetch() instead
  // (same as shareFile in workforce.js), which DOES carry it. Downloads
  // the real response as a blob and saves it via a throwaway object-URL
  // anchor, exactly like shareFile's own "no native share support"
  // fallback already does - never a direct link/new tab to the API route.
  async function downloadAuthenticatedFile(url, fallbackFilename) {
    try {
      const resp = await fetch(url);
      if (!resp.ok) {
        let message = 'Could not download the file.';
        try { const data = await resp.clone().json(); if (data && data.error) message = data.error; } catch (err) { /* not JSON - keep the generic message */ }
        throw new Error(message);
      }
      const blob = await resp.blob();
      const disposition = resp.headers.get('Content-Disposition') || '';
      const match = /filename="?([^";]+)"?/.exec(disposition);
      const filename = (match && match[1]) || fallbackFilename;
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);
    } catch (err) {
      showProToast({ title: err.message || 'Could not download the file', type: 'error' });
    }
  }
  if (attnExportExcel) attnExportExcel.addEventListener('click', (e) => { e.preventDefault(); downloadAuthenticatedFile(attnExportUrl('excel'), 'Attendance_Requests_' + attnState.month + '.xlsx'); });
  if (attnExportPdf) attnExportPdf.addEventListener('click', (e) => { e.preventDefault(); downloadAuthenticatedFile(attnExportUrl('pdf'), 'Attendance_Requests_' + attnState.month + '.pdf'); });
  function attnCurrentMonthKey() {
    const now = new Date();
    return now.getUTCFullYear() + '-' + String(now.getUTCMonth() + 1).padStart(2, '0');
  }
  // LIVE INCIDENT (2026-11), direct instruction, point 1 - "the
  // Attendance requests icon shows a red count of escalated requests."
  // The badge element is already styled red/danger (it used to show the
  // general in_progress count) - this is the one, more urgent number
  // the owner actually needs to see at a glance now, from the SAME
  // route's new escalatedCount field.
  async function refreshAttnBadge() {
    if (!openFlowsBadge) return;
    try {
      const resp = await fetch('/api/workforce/hr-assistant/attendance-requests?month=' + attnCurrentMonthKey() + '&status=in_progress');
      const data = await resp.json();
      setCountBadge(openFlowsBadge, data.escalatedCount || 0);
    } catch (err) { /* keep showing whatever was last known */ }
  }
  function showAttendanceRequests() {
    setPanelView('attendanceRequests');
    loadAttendanceRequests();
  }
  if (openFlowsBtn) openFlowsBtn.addEventListener('click', () => { pushNav({ type: 'attendanceRequests' }); showAttendanceRequests(); });

  // Task 5 - growing templates: list (topic/times used/On-off/edit/
  // delete) + the shared Save/Edit sheet, opened either from here or from
  // "Save as template" on a model-written reply bubble in a conversation.
  let editingTemplateId = null;
  function setTemplateVersionFields(versions) {
    const v = versions || {};
    if (templateReplyEnglishInput) templateReplyEnglishInput.value = v.english || '';
    if (templateReplyBanglishInput) templateReplyBanglishInput.value = v.banglish || '';
    if (templateReplyHinglishInput) templateReplyHinglishInput.value = v.hinglish || '';
  }
  // Task 1 (2026-10-28) - drafts the two missing versions from whichever
  // one already has text, using the real topic/whenToUse already typed (if
  // any) for context. Never overwrites a field the owner already filled in
  // themselves UNLESS forceAll is true (the explicit "Generate" button, or
  // a true migration where it's the only field with content anyway).
  async function generateMissingTemplateVersions(forceAll) {
    const current = {
      english: (templateReplyEnglishInput && templateReplyEnglishInput.value || '').trim(),
      banglish: (templateReplyBanglishInput && templateReplyBanglishInput.value || '').trim(),
      hinglish: (templateReplyHinglishInput && templateReplyHinglishInput.value || '').trim()
    };
    const source = current.english || current.banglish || current.hinglish;
    if (!source) return;
    if (templateVersionsNote) templateVersionsNote.hidden = false;
    try {
      const r = await postJsonOrThrow('/api/workforce/hr-assistant/reply-templates/generate-versions', {
        text: source,
        topic: (templateTopicInput && templateTopicInput.value || '').trim(),
        whenToUse: (templateWhenToUseInput && templateWhenToUseInput.value || '').trim()
      });
      const versions = r.versions || {};
      if (forceAll) {
        setTemplateVersionFields(versions);
      } else {
        if (!current.english && versions.english && templateReplyEnglishInput) templateReplyEnglishInput.value = versions.english;
        if (!current.banglish && versions.banglish && templateReplyBanglishInput) templateReplyBanglishInput.value = versions.banglish;
        if (!current.hinglish && versions.hinglish && templateReplyHinglishInput) templateReplyHinglishInput.value = versions.hinglish;
      }
    } catch (err) {
      showActionToast(err.message || 'Could not generate the other versions - try again.', null, 'error');
    } finally {
      if (templateVersionsNote) templateVersionsNote.hidden = true;
    }
  }
  if (templateGenerateBtn) templateGenerateBtn.addEventListener('click', () => generateMissingTemplateVersions(true));
  function openTemplateSheet(existing) {
    editingTemplateId = existing ? existing.id : null;
    if (templateSheetTitle) templateSheetTitle.textContent = existing ? 'Edit template' : 'Save as template';
    if (templateTopicInput) templateTopicInput.value = existing ? existing.topic : '';
    if (templateWhenToUseInput) templateWhenToUseInput.value = existing ? existing.whenToUse : '';
    // existing.replyText is always {english,banglish,hinglish} from the
    // server - a plain-string fallback is only for a stale cached record
    // from before this feature existed.
    const versions = existing && existing.replyText && typeof existing.replyText === 'object'
      ? existing.replyText
      : { english: (existing && existing.replyText) || '', banglish: '', hinglish: '' };
    setTemplateVersionFields(existing ? versions : null);
    if (templateSheetSaveBtn) { templateSheetSaveBtn.classList.remove('is-loading', 'is-success', 'is-error'); templateSheetSaveBtn.disabled = false; }
    templateSheetBackdrop.hidden = false;
    templateSheet.hidden = false;
    void templateSheet.offsetHeight;
    templateSheetBackdrop.classList.add('open');
    templateSheet.classList.add('open');
    // Existing templates saved before this feature (or one missing a
    // version for any other reason) - draft the missing ones right away,
    // for the owner to review/edit before Save, per direct instruction.
    if (existing && (!versions.english || !versions.banglish || !versions.hinglish)) {
      generateMissingTemplateVersions(false);
    }
  }
  // "Save as template" on a model-written reply passes just the reply
  // text (a string, in whichever language it happened to be drafted in),
  // not a full template record - immediately drafts the other two
  // versions for review, leaving topic/when-to-use for the owner to name.
  function openTemplateSheetFromReply(replyText) {
    editingTemplateId = null;
    if (templateSheetTitle) templateSheetTitle.textContent = 'Save as template';
    if (templateTopicInput) templateTopicInput.value = '';
    if (templateWhenToUseInput) templateWhenToUseInput.value = '';
    setTemplateVersionFields(null);
    if (templateSheetSaveBtn) { templateSheetSaveBtn.classList.remove('is-loading', 'is-success', 'is-error'); templateSheetSaveBtn.disabled = false; }
    templateSheetBackdrop.hidden = false;
    templateSheet.hidden = false;
    void templateSheet.offsetHeight;
    templateSheetBackdrop.classList.add('open');
    templateSheet.classList.add('open');
    if (replyText) {
      // Put it straight into whichever field actually matches - simplest
      // and always correct: let the generate call's own language
      // detection decide where the original text belongs, same as a
      // migration, rather than guessing the language client-side first.
      if (templateReplyEnglishInput) templateReplyEnglishInput.value = replyText;
      generateMissingTemplateVersions(true);
    }
  }
  function closeTemplateSheet() {
    templateSheetBackdrop.classList.remove('open');
    templateSheet.classList.remove('open');
    setTimeout(() => { templateSheetBackdrop.hidden = true; templateSheet.hidden = true; }, 320);
  }
  if (templateSheetCloseBtn) templateSheetCloseBtn.addEventListener('click', closeTemplateSheet);
  if (templateSheetCancelBtn) templateSheetCancelBtn.addEventListener('click', closeTemplateSheet);
  if (templateSheetBackdrop) templateSheetBackdrop.addEventListener('click', closeTemplateSheet);
  if (templateSheetSaveBtn) {
    templateSheetSaveBtn.addEventListener('click', async () => {
      const topic = (templateTopicInput.value || '').trim();
      const whenToUse = (templateWhenToUseInput.value || '').trim();
      const replyText = {
        english: (templateReplyEnglishInput && templateReplyEnglishInput.value || '').trim(),
        banglish: (templateReplyBanglishInput && templateReplyBanglishInput.value || '').trim(),
        hinglish: (templateReplyHinglishInput && templateReplyHinglishInput.value || '').trim()
      };
      if (!topic || !whenToUse || !replyText.english || !replyText.banglish || !replyText.hinglish) {
        showActionToast('Topic, when to use, and all three reply versions are required.', null, 'warning');
        return;
      }
      await runButtonAction(templateSheetSaveBtn, () => {
        return editingTemplateId
          ? postJsonOrThrow('/api/workforce/hr-assistant/reply-templates/' + encodeURIComponent(editingTemplateId), { topic, whenToUse, replyText })
          : postJsonOrThrow('/api/workforce/hr-assistant/reply-templates', { topic, whenToUse, replyText });
      }, () => {
        closeTemplateSheet();
        showProToast({ title: 'Template saved', type: 'success' });
        if (panelView === 'templates') loadTemplatesPage();
      }, { resetAfterSuccess: true });
    });
  }
  function templateRowHtml(t) {
    return '<div class="wf-auto-task-card" data-id="' + escapeHtml(t.id) + '">' +
      '<div class="wf-auto-task-head"><div style="flex:1;min-width:0">' +
        '<div class="wf-auto-task-subject">' + escapeHtml(t.topic) + '</div>' +
        '<div class="wf-auto-hint">' + escapeHtml(t.whenToUse) + '</div>' +
        '<div class="wf-auto-hint">Used ' + (t.usageCount || 0) + ' time' + (t.usageCount === 1 ? '' : 's') + '</div>' +
      '</div>' +
      '<label class="wf-rem-checkbox-row" style="flex-shrink:0"><input type="checkbox" data-action="toggle" ' + (t.enabled !== false ? 'checked' : '') + ' /> On</label>' +
      '</div>' +
      '<div class="wf-auto-actions">' +
        '<button type="button" class="plain" data-action="edit">Edit</button>' +
        '<button type="button" class="danger" data-action="delete">Delete</button>' +
      '</div></div>';
  }
  // Extracted (speed fix) so the real list can be painted either from a
  // warm pageDataCache.templates (instantly) or from a fresh fetch below -
  // never duplicated between the two.
  function renderTemplatesList(items) {
    if (!templatesList) return;
    if (!items.length) { templatesList.innerHTML = '<div class="wf-rem-empty">No saved templates yet. Use "Save as template" on any SUBH reply in a WhatsApp conversation.</div>'; return; }
    templatesList.innerHTML = items.map(templateRowHtml).join('');
    templatesList.querySelectorAll('[data-action="toggle"]').forEach((cb) => {
      cb.addEventListener('change', async () => {
        const id = cb.closest('[data-id]').dataset.id;
        try {
          await postJsonOrThrow('/api/workforce/hr-assistant/reply-templates/' + encodeURIComponent(id) + '/toggle', { enabled: cb.checked });
        } catch (err) { cb.checked = !cb.checked; showActionToast(err.message || 'Could not update - try again.', null, 'error'); }
      });
    });
    templatesList.querySelectorAll('[data-action="edit"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.closest('[data-id]').dataset.id;
        const existing = items.find((t) => t.id === id);
        if (existing) openTemplateSheet(existing);
      });
    });
    templatesList.querySelectorAll('[data-action="delete"]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.closest('[data-id]').dataset.id;
        if (!(await showConfirmDialog('Delete this template? Future messages on this topic will go back to getting a model-written reply.', { confirmLabel: 'Delete' }))) return;
        await runButtonAction(btn, () => fetch('/api/workforce/hr-assistant/reply-templates/' + encodeURIComponent(id), { method: 'DELETE' }).then((res) => res.json()), () => {
          closeRowWithToast(btn.closest('.wf-auto-task-card'), { title: 'Template deleted', type: 'success' });
        });
      });
    });
  }
  // SPEED FIX (2026-11, direct instruction) - this used to ALWAYS show a
  // skeleton and block on a fresh fetch before any content could paint.
  // Same stale-while-revalidate convention as every other list in this
  // file: render pageDataCache.templates instantly if warm, then always
  // still fetch fresh in the background and reconcile.
  async function loadTemplatesPage() {
    if (!templatesList) return;
    if (pageDataCache.templates) renderTemplatesList(pageDataCache.templates);
    else templatesList.innerHTML = '<div class="wf-skeleton-list"><div class="wf-skeleton-row"></div><div class="wf-skeleton-row"></div></div>';
    try {
      const r = await fetch('/api/workforce/hr-assistant/reply-templates').then((res) => res.json());
      const items = r.items || [];
      pageDataCache.templates = items;
      if (panelView === 'templates') renderTemplatesList(items);
    } catch (err) {
      if (!pageDataCache.templates) templatesList.innerHTML = '<div class="wf-rem-empty">Could not load templates.</div>';
    }
  }
  function showTemplates() {
    setPanelView('templates');
    loadTemplatesPage();
  }
  if (templatesBtn) templatesBtn.addEventListener('click', () => { pushNav({ type: 'templates' }); showTemplates(); });

  // Delivery log (Robustness pass, Pass 2, 2026-11, direct instruction) -
  // "instant load (shell + cached data first, background refresh)", same
  // pageDataCache convention as every other page here (e.g. Templates
  // above). State kept module-local, reset only when the filter/date
  // actually changes - reopening the page without changing either shows
  // the same list instantly from cache while a background refresh runs.
  let dlogFilter = 'all';
  let dlogDate = null; // null = today (IST) - resolved server-side
  let dlogOffset = 0;
  let dlogHasMore = true;
  let dlogLoading = false;
  function todayIstDateInputValue() {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); // en-CA => YYYY-MM-DD
  }
  function dlogPillClass(tone) { return tone === 'red' ? 'red' : tone === 'amber' ? 'amber' : 'green'; }
  function buildDlogCardHtml(item) {
    return '<div class="wf-dlog-card' + (item.notDelivered ? ' not-delivered' : '') + '" data-id="' + escapeHtml(item.id) + '" data-chat-id="' + escapeHtml(item.chatId) + '">' +
      '<div class="wf-dlog-card-top">' +
        '<span class="wf-dlog-card-name">' + escapeHtml(item.name || item.chatId) + '</span>' +
        '<span class="wf-dlog-pill ' + dlogPillClass(item.statusTone) + '">' + escapeHtml(item.status) + '</span>' +
      '</div>' +
      '<div class="wf-dlog-card-text">&ldquo;' + escapeHtml(item.text) + '&rdquo;</div>' +
      '<div class="wf-dlog-card-detail">' + escapeHtml(item.detailLine) + '</div>' +
      (item.notDelivered
        ? '<div class="wf-dlog-card-actions">' +
            '<button type="button" class="wf-dlog-resend-btn" data-text="' + escapeHtml(item.text) + '">↻ Resend</button>' +
            '<button type="button" class="wf-dlog-open-chat-btn">Open chat</button>' +
          '</div>'
        : '') +
    '</div>';
  }
  function renderDlogStats(stats, dateKey) {
    const isToday = !dateKey || dateKey === todayIstDateInputValue();
    if (deliveryLogDeliveredLabel) deliveryLogDeliveredLabel.textContent = isToday ? 'Delivered today' : 'Delivered';
    if (deliveryLogDeliveredCount) deliveryLogDeliveredCount.textContent = String(stats.deliveredCount);
    if (deliveryLogNotDeliveredCount) deliveryLogNotDeliveredCount.textContent = String(stats.notDeliveredCount);
  }
  function wireDlogCardButtons(container) {
    container.querySelectorAll('.wf-dlog-resend-btn').forEach((btn) => {
      if (btn.dataset.wired) return;
      btn.dataset.wired = '1';
      btn.addEventListener('click', async () => {
        const card = btn.closest('.wf-dlog-card');
        if (!card || btn.disabled) return;
        btn.disabled = true;
        const original = btn.textContent;
        btn.textContent = 'Resending…';
        try {
          const resp = await fetch('/api/workforce/hr-assistant/whatsapp-resend', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chatId: card.dataset.chatId, text: btn.dataset.text, name: card.querySelector('.wf-dlog-card-name').textContent })
          });
          const data = await resp.json();
          if (data && data.ok) {
            showActionToast('Resent - checking delivery…');
            loadDeliveryLogPage(true);
          } else {
            showActionToast('Resend failed: ' + ((data && data.error) || 'unknown error'));
            btn.disabled = false; btn.textContent = original;
          }
        } catch (err) {
          showActionToast('Resend failed: ' + err.message);
          btn.disabled = false; btn.textContent = original;
        }
      });
    });
    container.querySelectorAll('.wf-dlog-open-chat-btn').forEach((btn) => {
      if (btn.dataset.wired) return;
      btn.dataset.wired = '1';
      btn.addEventListener('click', () => {
        const card = btn.closest('.wf-dlog-card');
        if (!card) return;
        pushNav({ type: 'conversation', chatId: card.dataset.chatId });
        openConversationPage(card.dataset.chatId);
      });
    });
  }
  // LIVE INCIDENT (2026-11, direct instruction) - "The loading spinner at
  // the bottom never stops. When there's nothing more to load, hide it
  // (show 'No more messages'); if loading fails, show a Retry." The
  // spinner only ever used to get hidden in `finally` once the request
  // SETTLED - if the backend request hung (no server-side timeout existed
  // before this same incident's fix to the delivery-log route), it just
  // sat there indefinitely. The server now always answers within a few
  // seconds either way, and this renders the three real end states
  // (loading / end-of-list / retry) instead of only ever showing a
  // spinner or silently nothing.
  function setDlogOlderState(state) {
    if (!deliveryLogOlderLoading) return;
    deliveryLogOlderLoading.hidden = state === 'hidden';
    if (deliveryLogOlderSpinner) deliveryLogOlderSpinner.hidden = state !== 'loading';
    if (deliveryLogOlderText) deliveryLogOlderText.hidden = state !== 'end';
    if (deliveryLogOlderRetryBtn) deliveryLogOlderRetryBtn.hidden = state !== 'retry';
  }
  if (deliveryLogOlderRetryBtn) deliveryLogOlderRetryBtn.addEventListener('click', () => {
    // A stale fallback response (workforceRoutes.js's own timeout path)
    // reports hasMore:false like a genuine end-of-list - force it back
    // to true so the normal "more to load" guard doesn't just no-op the
    // retry tap.
    dlogHasMore = true;
    deliveryLogOlderRetryBtn.disabled = true;
    const originalLabel = deliveryLogOlderRetryBtn.textContent;
    deliveryLogOlderRetryBtn.textContent = 'Retrying…';
    // Point 7 - loadDeliveryLogPage never throws (its own try/catch is
    // fully internal, signaling failure only via setDlogOlderState), so
    // "did THIS retry still fail" is read back from the resulting button
    // visibility state right after it resolves.
    retryWithBackoff('dlogOlder', async () => {
      await loadDeliveryLogPage(false);
      if (deliveryLogOlderRetryBtn && !deliveryLogOlderRetryBtn.hidden) throw new Error('Delivery log retry still failing');
    }).catch(() => {}).finally(() => {
      if (deliveryLogOlderRetryBtn) { deliveryLogOlderRetryBtn.disabled = false; deliveryLogOlderRetryBtn.textContent = originalLabel; }
    });
  });
  // LIVE INCIDENT (2026-11, direct instruction) - "Opening the Delivery
  // log must be instant: page, stat cards and the latest cards appear
  // immediately on tap from cache... same rule as all other pages." Only
  // the default view (today, filter 'all') is persisted - the one the
  // owner actually lands on by tapping the icon; a filtered/dated view
  // always goes straight to a live fetch, same as before.
  function isDlogDefaultView() { return dlogFilter === 'all' && !dlogDate; }
  async function loadDeliveryLogPage(reset) {
    if (reset) { dlogOffset = 0; dlogHasMore = true; }
    if (dlogLoading || (!dlogHasMore && !reset)) return;
    const usingDefaultView = isDlogDefaultView();
    let renderedFromCache = false;
    if (reset && usingDefaultView && deliveryLogList) {
      const cached = readPersistedCache('delivery-log-today');
      if (cached) {
        deliveryLogList.innerHTML = (cached.items || []).map(buildDlogCardHtml).join('') || '<div class="wf-comms-empty">No messages for this date.</div>';
        wireDlogCardButtons(deliveryLogList);
        if (cached.stats) renderDlogStats(cached.stats, null);
        renderedFromCache = true;
      }
    }
    dlogLoading = true;
    if (!reset) setDlogOlderState('loading');
    try {
      const params = new URLSearchParams({ filter: dlogFilter, offset: String(dlogOffset), limit: '20' });
      if (dlogDate) params.set('date', dlogDate);
      const resp = await fetch('/api/workforce/hr-assistant/delivery-log?' + params.toString());
      const data = await resp.json();
      if (panelView !== 'deliveryLog') return; // navigated away meanwhile
      // A timed-out/erroring read (stale:true, workforceRoutes.js's own
      // fallback) must never blank out a good cached view the owner is
      // already looking at - leave it exactly as rendered from cache.
      if (data && data.stale && renderedFromCache) { setDlogOlderState('retry'); return; }
      // LIVE INCIDENT FIX (2026-11, direct instruction) - "20 Nov shows
      // empty although it had cards yesterday": a stale:true fallback
      // (workforceRoutes.js's own 6s-timeout catch) used to fall straight
      // through to the normal render path whenever there was no cache to
      // fall back to (always true for a date-filtered view, since the
      // persisted cache only ever covers today/filter=all) - rendering an
      // empty items:[] list and zeroed stats, visually IDENTICAL to "this
      // day genuinely has zero records". A real transient KV/timeout
      // failure must never look like a real empty day - shown as its own
      // distinct, explicit retry state instead, same principle as the
      // Conversations list fix (point 3): "No messages" only when the
      // server really returns zero.
      if (reset && data && data.stale) {
        if (deliveryLogList) {
          deliveryLogList.innerHTML = '<div class="wf-comms-empty">Couldn\'t load the delivery log for this date. <button type="button" class="wf-link-btn" id="hrDlogRetryInlineBtn">Retry</button></div>';
          const retryBtn = document.getElementById('hrDlogRetryInlineBtn');
          if (retryBtn) retryBtn.addEventListener('click', () => {
            retryBtn.disabled = true;
            retryBtn.textContent = 'Retrying…';
            // loadDeliveryLogPage never throws (fully internal try/catch) -
            // this id only ever exists inside the stale-fallback branch
            // itself, so its continued presence right after the call is
            // what proves this SAME retry failed again (a success replaces
            // this whole block with real content instead).
            retryWithBackoff('dlogInline', async () => {
              await loadDeliveryLogPage(true);
              if (document.getElementById('hrDlogRetryInlineBtn')) throw new Error('Delivery log retry still failing');
            }).catch(() => {});
          });
        }
        setDlogOlderState('retry');
        return;
      }
      const items = (data && data.items) || [];
      dlogHasMore = Boolean(data && data.hasMore);
      dlogOffset += items.length;
      const html = items.map(buildDlogCardHtml).join('');
      if (deliveryLogList) {
        if (reset) deliveryLogList.innerHTML = html || '<div class="wf-comms-empty">No messages for this date.</div>';
        else deliveryLogList.insertAdjacentHTML('beforeend', html);
        wireDlogCardButtons(deliveryLogList);
      }
      if (data && data.stats) renderDlogStats(data.stats, dlogDate);
      if (reset && usingDefaultView && !(data && data.stale)) writePersistedCache('delivery-log-today', { items, stats: data && data.stats });
      // A timed-out/erroring read (workforceRoutes.js's own fallback)
      // comes back as valid JSON with stale:true and hasMore:false -
      // never a thrown error here - so that path needs its own explicit
      // Retry too, not just the genuine "reached the end" case.
      setDlogOlderState(dlogHasMore ? 'hidden' : (data && data.stale ? 'retry' : 'end'));
    } catch (err) {
      if (reset && deliveryLogList && !renderedFromCache) deliveryLogList.innerHTML = '<div class="wf-comms-empty">Could not load the delivery log.</div>';
      if (!reset || renderedFromCache) setDlogOlderState('retry');
    } finally {
      dlogLoading = false;
    }
  }
  function showDeliveryLog() {
    setPanelView('deliveryLog');
    loadDeliveryLogPage(true);
  }
  if (deliveryLogBtn) deliveryLogBtn.addEventListener('click', () => { pushNav({ type: 'deliveryLog' }); showDeliveryLog(); });
  // LIVE INCIDENT (2026-11, direct instruction) - "correct today's
  // wrongly-marked entries if possible" - owner-triggered re-check
  // against the real gateway feed (never automatic), then reloads the
  // list so any correction shows immediately.
  if (deliveryLogReconcileBtn) {
    deliveryLogReconcileBtn.addEventListener('click', async () => {
      await runButtonAction(deliveryLogReconcileBtn, () => postJsonOrThrow('/api/workforce/hr-assistant/delivery-log/reconcile-today', {}), (result) => {
        const checked = (result && result.checked) || 0;
        const corrected = (result && result.corrected) || 0;
        showActionToast(checked === 0 ? 'No flagged entries from today' : corrected > 0 ? 'Corrected ' + corrected + ' of ' + checked + ' flagged entries' : 'Checked ' + checked + ' - still not confirmed');
        loadDeliveryLogPage(true);
      }, { toastFn: (msg) => showActionToast(msg, null, 'error') });
    });
  }
  // Point 6, direct instruction - "red marks in chats link directly to
  // the matching card" (opens the page pre-filtered to Not delivered;
  // see buildConvoMsgBubbleHtml's own comment for why a literal per-
  // message deep link isn't meaningful here).
  function openDeliveryLogFilteredToNotDelivered() {
    dlogFilter = 'not_delivered';
    dlogDate = null;
    if (deliveryLogChips) {
      deliveryLogChips.querySelectorAll('.wf-rem-chip[data-filter]').forEach((c) => c.setAttribute('aria-pressed', c.dataset.filter === 'not_delivered' ? 'true' : 'false'));
    }
    if (deliveryLogDateChipLabel) deliveryLogDateChipLabel.textContent = 'Today';
    pushNav({ type: 'deliveryLog' });
    showDeliveryLog();
  }
  if (deliveryLogPage) {
    deliveryLogPage.addEventListener('scroll', () => {
      if (panelView !== 'deliveryLog') return;
      if (deliveryLogPage.scrollHeight - deliveryLogPage.scrollTop - deliveryLogPage.clientHeight < 200) loadDeliveryLogPage(false);
    });
  }
  if (deliveryLogChips) {
    deliveryLogChips.querySelectorAll('.wf-rem-chip[data-filter]').forEach((chip) => {
      chip.addEventListener('click', () => {
        deliveryLogChips.querySelectorAll('.wf-rem-chip[data-filter]').forEach((c) => c.setAttribute('aria-pressed', c === chip ? 'true' : 'false'));
        dlogFilter = chip.dataset.filter;
        loadDeliveryLogPage(true);
      });
    });
  }
  if (deliveryLogDateInput) {
    deliveryLogDateInput.addEventListener('change', () => {
      const val = deliveryLogDateInput.value;
      if (!val) return;
      dlogDate = val;
      const isToday = val === todayIstDateInputValue();
      if (deliveryLogDateChipLabel) deliveryLogDateChipLabel.textContent = isToday ? 'Today' : new Date(val + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
      loadDeliveryLogPage(true);
    });
  }
  // Export for IT - date range + format sheet, same bottom-sheet
  // backdrop/open-close convention as the Template sheet above.
  // LIVE INCIDENT FIX (2026-11, direct instruction) - "the download icon
  // does nothing on tap": this only ever toggled the `hidden` attribute,
  // never the `.open` class every sibling sheet in this file also adds
  // (see openTemplateSheet*/closeTemplateSheet above) - .wf-ai-sheet and
  // .wf-ai-sheet-backdrop both sit at opacity:0/translateY(100%) until
  // `.open` is added (workforce.css), so removing `hidden` alone left an
  // INVISIBLE, full-screen backdrop sitting over the whole page (still
  // receiving taps, just never shown) while the sheet itself stayed
  // transformed off-screen - every subsequent tap on the page silently
  // hit that invisible backdrop instead of whatever was underneath it,
  // exactly matching "does nothing on tap". void ...offsetHeight forces
  // a layout flush before adding `.open` so the slide-up transition
  // actually plays, same as the Template sheet's own open function.
  function openDlogExportSheet() {
    if (deliveryLogExportFrom) deliveryLogExportFrom.value = dlogDate || todayIstDateInputValue();
    if (deliveryLogExportTo) deliveryLogExportTo.value = dlogDate || todayIstDateInputValue();
    if (deliveryLogExportBackdrop) deliveryLogExportBackdrop.hidden = false;
    if (deliveryLogExportSheet) deliveryLogExportSheet.hidden = false;
    if (deliveryLogExportSheet) void deliveryLogExportSheet.offsetHeight;
    if (deliveryLogExportBackdrop) deliveryLogExportBackdrop.classList.add('open');
    if (deliveryLogExportSheet) deliveryLogExportSheet.classList.add('open');
  }
  function closeDlogExportSheet() {
    if (deliveryLogExportBackdrop) deliveryLogExportBackdrop.classList.remove('open');
    if (deliveryLogExportSheet) deliveryLogExportSheet.classList.remove('open');
    setTimeout(() => {
      if (deliveryLogExportBackdrop) deliveryLogExportBackdrop.hidden = true;
      if (deliveryLogExportSheet) deliveryLogExportSheet.hidden = true;
    }, 320);
  }
  if (commsHeadExportBtn) commsHeadExportBtn.addEventListener('click', openDlogExportSheet);
  if (deliveryLogExportBackdrop) deliveryLogExportBackdrop.addEventListener('click', closeDlogExportSheet);
  if (deliveryLogExportBtn) {
    deliveryLogExportBtn.addEventListener('click', async () => {
      if (deliveryLogExportBtn.disabled) return; // double-tap guard
      const dateFrom = deliveryLogExportFrom ? deliveryLogExportFrom.value : '';
      const dateTo = deliveryLogExportTo ? deliveryLogExportTo.value : '';
      const format = (deliveryLogExportSheet && deliveryLogExportSheet.querySelector('input[name="hrDlogExportFormat"]:checked') || {}).value || 'csv';
      if (!dateFrom || !dateTo) return;
      deliveryLogExportBtn.disabled = true;
      const original = deliveryLogExportBtn.textContent;
      deliveryLogExportBtn.textContent = 'Exporting…';
      try {
        const resp = await fetch('/api/workforce/hr-assistant/delivery-log/export', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dateFrom, dateTo, format })
        });
        if (!resp.ok) { const err = await resp.json().catch(() => ({})); throw new Error(err.error || 'Export failed'); }
        const blob = await resp.blob();
        const disposition = resp.headers.get('Content-Disposition') || '';
        const match = /filename="([^"]+)"/.exec(disposition);
        const filename = match ? match[1] : ('Delivery_Log.' + format);
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
        window.URL.revokeObjectURL(url);
        deliveryLogExportBtn.textContent = '✓ Exported';
        setTimeout(closeDlogExportSheet, 700);
      } catch (err) {
        showActionToast('Export failed: ' + err.message);
      } finally {
        setTimeout(() => { deliveryLogExportBtn.disabled = false; deliveryLogExportBtn.textContent = original; }, 800);
      }
    });
  }
  // Badge (red count of today's not-delivered messages) - polled on the
  // SAME cycle as every other panel badge (pollActionableSummary below
  // already runs every ~12s regardless of which page is open).
  async function refreshDeliveryLogBadge() {
    try {
      const resp = await fetch('/api/workforce/hr-assistant/delivery-log/badge');
      const data = await resp.json();
      const n = (data && data.notDeliveredToday) || 0;
      if (deliveryLogBadge) {
        deliveryLogBadge.hidden = n <= 0;
        deliveryLogBadge.textContent = String(n);
      }
    } catch (err) { /* best effort - badge just stays at its last known value */ }
  }
  // UI fix (2026-12), direct instruction, item 4 - gateway status pill on
  // the Important WhatsApp page, same cadence/own-small-endpoint
  // convention as refreshDeliveryLogBadge above.
  async function loadGatewayStatus() {
    try {
      const resp = await fetch('/api/workforce/hr-assistant/gateway-status');
      const data = await resp.json();
      renderGatewayStatusPill(data);
    } catch (err) { /* best effort - pill just stays at its last known value */ }
  }

  // Task 2 (2026-10-28) - site aliases + new site detection.
  // Task 8 (2026-10-29) - ONE card per GROUP (site value), per direct
  // instruction: "list of groups with their names, Edit per group
  // aliases, Delete per aliases". Each alias within the group keeps its
  // own inline Delete; "Edit" bulk-replaces the WHOLE group's alias list
  // in one go (the site value itself is fixed, real HR Master data - never
  // editable here, only which colloquial names map to it).
  function siteAliasGroupHtml(group) {
    const aliasRows = group.aliases.map((a) =>
      '<div class="wf-site-alias-chip" data-id="' + escapeHtml(a.id) + '">' +
        '<span>' + escapeHtml(a.alias) + '</span>' +
        '<button type="button" class="wf-site-alias-chip-delete" data-action="delete" aria-label="Delete this alias">' +
          '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>' +
        '</button>' +
      '</div>'
    ).join('');
    return '<div class="wf-auto-task-card" data-site-value="' + escapeHtml(group.siteValue) + '">' +
      '<div class="wf-auto-task-head"><div style="flex:1;min-width:0">' +
        '<div class="wf-auto-task-subject">' + escapeHtml(group.siteValue) + '</div>' +
      '</div></div>' +
      '<div class="wf-site-alias-chips">' + (aliasRows || '<span class="wf-auto-hint">No aliases yet.</span>') + '</div>' +
      '<div class="wf-auto-actions"><button type="button" class="plain" data-action="edit-group">Edit</button></div></div>';
  }
  function newSiteCardHtml(item) {
    const suggested = (item.suggestedAliases || []).join(', ');
    return '<div class="wf-auto-task-card" data-site="' + escapeHtml(item.siteValue) + '">' +
      '<div class="wf-auto-task-subject">New location found: ' + escapeHtml(item.siteValue) + '</div>' +
      '<label class="wf-rem-field"><span>Aliases (edit if needed, comma-separated - leave blank if none needed)</span>' +
      '<input type="text" data-role="new-site-aliases" value="' + escapeHtml(suggested) + '" /></label>' +
      // LIVE BUG FIX (2026-11), direct instruction, item 5 - "Decline" next
      // to "Confirm": removes the card immediately, never suggested again
      // (still addable later via "+ Add").
      '<div class="wf-auto-actions"><button type="button" class="plain" data-action="decline">Decline</button><button type="button" class="plain" data-action="confirm">Confirm</button></div></div>';
  }
  // Task 2 (2026-10-31) - stale-while-revalidate, same pattern as every
  // other hot page in this panel: render instantly from cache (warmed by
  // prefetchSubhSettingsAll when SUBH Settings opens, see workforce.js),
  // then always refetch in the background to correct anything that
  // changed since - never a blocking skeleton when a cached render exists.
  function renderSiteAliasesPage(aliases, newSites) {
      if (newSitesList) {
        newSitesList.innerHTML = newSites.length ? newSites.map(newSiteCardHtml).join('') : '';
        newSitesList.querySelectorAll('[data-action="confirm"]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const card = btn.closest('[data-site]');
            const siteValue = card.dataset.site;
            const input = card.querySelector('[data-role="new-site-aliases"]');
            const aliasWords = (input.value || '').split(',').map((s) => s.trim()).filter(Boolean);
            await runButtonAction(btn, () => postJsonOrThrow('/api/workforce/hr-assistant/new-sites/confirm', { siteValue, aliasWords }), () => {
              closeRowWithToast(card, { title: 'Site confirmed', type: 'success' });
              pageDataCache.siteAliases = null; // a mutation just happened - never serve the stale cached count/list again
              loadSiteAliasesBadge();
            });
          });
        });
        // LIVE BUG FIX (2026-11), direct instruction, item 5 - "Decline".
        newSitesList.querySelectorAll('[data-action="decline"]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const card = btn.closest('[data-site]');
            const siteValue = card.dataset.site;
            await runButtonAction(btn, () => postJsonOrThrow('/api/workforce/hr-assistant/new-sites/decline', { siteValue }), () => {
              closeRowWithToast(card, { title: 'Site declined - won\'t be suggested again', type: 'success' });
              pageDataCache.siteAliases = null;
              loadSiteAliasesBadge();
            });
          });
        });
      }
      if (!aliases.length) { siteAliasesList.innerHTML = '<div class="wf-rem-empty">No location names saved yet.</div>'; }
      else {
        // Grouped by siteValue, in first-seen order (stable across loads
        // since the backend already returns them in a consistent order).
        const groups = [];
        const groupBySiteValue = new Map();
        aliases.forEach((a) => {
          let group = groupBySiteValue.get(a.siteValue);
          if (!group) { group = { siteValue: a.siteValue, aliases: [] }; groupBySiteValue.set(a.siteValue, group); groups.push(group); }
          group.aliases.push(a);
        });
        siteAliasesList.innerHTML = groups.map(siteAliasGroupHtml).join('');
        siteAliasesList.querySelectorAll('[data-action="delete"]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const chip = btn.closest('[data-id]');
            const id = chip.dataset.id;
            if (!(await showConfirmDialog('Delete this alias?', { confirmLabel: 'Delete' }))) return;
            await runButtonAction(btn, () => fetch('/api/workforce/hr-assistant/site-aliases/' + encodeURIComponent(id), { method: 'DELETE' }).then((res) => res.json()), () => {
              chip.remove();
              showActionToast('Alias deleted');
              pageDataCache.siteAliases = null; // a mutation just happened - never serve the stale cached list again
              // The group card itself (and its own count) only needs a
              // full reload if that was its LAST alias - cheaper to just
              // re-fetch than track per-group counts client-side for a
              // list this small.
              if (!siteAliasesList.querySelector('[data-site-value="' + CSS.escape(chip.closest('[data-site-value]').dataset.siteValue) + '"] [data-id]')) loadSiteAliasesPage();
            });
          });
        });
        siteAliasesList.querySelectorAll('[data-action="edit-group"]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const card = btn.closest('[data-site-value]');
            const group = groups.find((g) => g.siteValue === card.dataset.siteValue);
            openSiteAliasSheet({ mode: 'edit', siteValue: group.siteValue, aliases: group.aliases });
          });
        });
      }
  }
  async function loadSiteAliasesPage() {
    if (!siteAliasesList) return;
    const cached = pageDataCache.siteAliases;
    if (cached) renderSiteAliasesPage(cached.aliases, cached.newSites);
    else {
      siteAliasesList.innerHTML = '<div class="wf-skeleton-list"><div class="wf-skeleton-row"></div><div class="wf-skeleton-row"></div></div>';
      if (newSitesList) newSitesList.innerHTML = '';
    }
    try {
      const [aliasResp, newSitesResp] = await Promise.all([
        fetch('/api/workforce/hr-assistant/site-aliases').then((res) => res.json()),
        fetch('/api/workforce/hr-assistant/new-sites').then((res) => res.json())
      ]);
      const aliases = aliasResp.items || [];
      const newSites = newSitesResp.items || [];
      pageDataCache.siteAliases = { aliases, newSites };
      renderSiteAliasesPage(aliases, newSites);
    } catch (err) {
      if (!cached) siteAliasesList.innerHTML = '<div class="wf-rem-empty">Could not load location names.</div>';
      // else: keep showing the still-valid cached render
    }
  }
  // Warms pageDataCache.siteAliases ahead of time (see
  // prefetchSubhSettingsAll) - the badge reads the same cached "new sites"
  // count instead of its own separate fetch when it's already warm.
  async function loadSiteAliasesBadge() {
    if (!siteAliasesBadge) return;
    if (pageDataCache.siteAliases) {
      setCountBadge(siteAliasesBadge, pageDataCache.siteAliases.newSites.length);
      return;
    }
    try {
      const r = await fetch('/api/workforce/hr-assistant/new-sites').then((res) => res.json());
      setCountBadge(siteAliasesBadge, (r.items || []).length);
    } catch (err) { /* best effort */ }
  }
  // TASK 4 (2026-11) - showSiteAliases() removed: it's dead code now that
  // __hrAssistantOpenSiteAliases calls loadSiteAliasesPage() directly and
  // nothing else ever called this (setPanelView('siteAliases') can never
  // be reached again).
  // UI fix (2026-10-29) - "SUBH Settings" moved OUT of the SUBH panel's own
  // page system into a normal ☰-menu dashboard view (see workforce.js) -
  // same layout/header/back-behaviour as every other drawer item, no chat
  // input bar. That view's own "Site names" card opens the panel straight
  // to Site names - the panel's former intermediate "SUBH Settings" page
  // is gone, so this is now the one way in from outside the panel.
  // TASK 4 (2026-11), direct instruction - this page moved OUT of the SUBH
  // panel entirely into a normal top-level view (siteAliasesView, same
  // shell as every other menu page). Its own back button is a dedicated
  // [data-back-to-subh-settings] (wired in workforce.js), fixed to SUBH
  // Settings regardless of entry point - not the generic [data-back]/
  // viewHistory chain, since this page can also be reached from places
  // other than SUBH Settings' own tiles. This function's own NAME is kept
  // (other code still calls it by name) - only its implementation changes.
  // closePanel(true): this page never does its own history.pushState (no
  // panel involvement left at all), so closePanel's internal history.go(-
  // navStack.length) rewind must be skipped (the `true` arg is the same
  // "fromPopstate" skip closePanel already honors for a close triggered by
  // real browser back nav) - LIVE BUG FIX found while verifying this task:
  // calling it unguarded corrupted browser history after opening any 2 of
  // these pages back to back with no real panel open in between (navStack
  // resets to length 1, never 0, so the NEXT unrelated close call replayed
  // the same rewind against history it never actually pushed).
  window.__hrAssistantOpenSiteAliases = function () {
    if (window.__hrAssistantClosePanel) window.__hrAssistantClosePanel(true);
    if (window.setView) window.setView('siteAliases', { resetHistory: true });
    loadSiteAliasesPage();
  };
  // Lets the new top-level "SUBH Settings" dashboard view (workforce.js)
  // refresh the "new sites pending" badge on its OWN "Site names" card -
  // same element (#hrSiteAliasesBadge), just moved out of the panel.
  window.__hrAssistantRefreshSiteAliasesBadge = loadSiteAliasesBadge;
  function closeSiteAliasSheet() {
    siteAliasSheetBackdrop.classList.remove('open');
    siteAliasSheet.classList.remove('open');
    setTimeout(() => { siteAliasSheetBackdrop.hidden = true; siteAliasSheet.hidden = true; }, 320);
  }
  // Task 8 (2026-10-29) - one sheet, two modes: "add" creates a brand new
  // group (a site value + its initial aliases); "edit" bulk-replaces an
  // EXISTING group's alias list (the site value itself is fixed real HR
  // Master data, never editable here - the field is disabled and the
  // group's current aliases are tracked for a diff on Save, since the
  // backend only ever offers add-one/delete-one, never a bulk replace).
  let siteAliasSheetState = { mode: 'add', siteValue: '', existingAliases: [] };
  function openSiteAliasSheet({ mode, siteValue, aliases }) {
    siteAliasSheetState = { mode, siteValue: siteValue || '', existingAliases: aliases || [] };
    if (siteAliasSheetTitle) siteAliasSheetTitle.textContent = mode === 'edit' ? 'Edit "' + siteValue + '"' : 'Add a new group';
    if (siteAliasSiteValueInput) { siteAliasSiteValueInput.value = siteValue || ''; siteAliasSiteValueInput.disabled = mode === 'edit'; }
    if (siteAliasInput) siteAliasInput.value = mode === 'edit' ? (aliases || []).map((a) => a.alias).join(', ') : '';
    siteAliasSheetBackdrop.hidden = false;
    siteAliasSheet.hidden = false;
    void siteAliasSheet.offsetHeight;
    siteAliasSheetBackdrop.classList.add('open');
    siteAliasSheet.classList.add('open');
  }
  if (siteAliasAddBtn) siteAliasAddBtn.addEventListener('click', () => openSiteAliasSheet({ mode: 'add' }));
  if (siteAliasSheetCloseBtn) siteAliasSheetCloseBtn.addEventListener('click', closeSiteAliasSheet);
  if (siteAliasSheetCancelBtn) siteAliasSheetCancelBtn.addEventListener('click', closeSiteAliasSheet);
  if (siteAliasSheetBackdrop) siteAliasSheetBackdrop.addEventListener('click', closeSiteAliasSheet);
  if (siteAliasSheetSaveBtn) {
    siteAliasSheetSaveBtn.addEventListener('click', async () => {
      const siteValue = (siteAliasSheetState.mode === 'edit' ? siteAliasSheetState.siteValue : (siteAliasSiteValueInput.value || '')).trim();
      const newAliasWords = (siteAliasInput.value || '').split(',').map((s) => s.trim()).filter(Boolean);
      if (!siteValue || !newAliasWords.length) { showActionToast('Both fields are required.', null, 'warning'); return; }
      await runButtonAction(siteAliasSheetSaveBtn, async () => {
        if (siteAliasSheetState.mode === 'edit') {
          // Diff against what this group already had: delete aliases the
          // owner removed from the text field, add ones that are new -
          // case-insensitive so re-typing the same word with different
          // casing is never treated as a change.
          const existingByLower = new Map(siteAliasSheetState.existingAliases.map((a) => [a.alias.toLowerCase(), a]));
          const newByLower = new Map(newAliasWords.map((w) => [w.toLowerCase(), w]));
          const toDelete = siteAliasSheetState.existingAliases.filter((a) => !newByLower.has(a.alias.toLowerCase()));
          const toAdd = newAliasWords.filter((w) => !existingByLower.has(w.toLowerCase()));
          for (const a of toDelete) await fetch('/api/workforce/hr-assistant/site-aliases/' + encodeURIComponent(a.id), { method: 'DELETE' });
          for (const w of toAdd) await postJsonOrThrow('/api/workforce/hr-assistant/site-aliases', { alias: w, siteValue });
        } else {
          for (const w of newAliasWords) await postJsonOrThrow('/api/workforce/hr-assistant/site-aliases', { alias: w, siteValue });
        }
        return { ok: true };
      }, () => {
        closeSiteAliasSheet();
        showProToast({ title: siteAliasSheetState.mode === 'edit' ? 'Group updated' : 'Group added', type: 'success' });
        pageDataCache.siteAliases = null; // a mutation just happened - never serve the stale cached list again
        // LIVE BUG FIX (2026-11) - this sheet can only be open while its
        // own top-level siteAliasesView is showing (TASK 4 moved the page
        // out of the panel), so the stale `panelView === 'siteAliases'`
        // guard here never matched again and silently stopped refreshing
        // the list after Save. Always reload instead.
        loadSiteAliasesPage();
      }, { resetAfterSuccess: true });
    });
  }

  // Department names - full parity with site aliases above, per direct
  // instruction (2026-10-30). Every function below is the exact same
  // shape as its site-alias counterpart, just department-scoped.
  function deptAliasGroupHtml(group) {
    const aliasRows = group.aliases.map((a) =>
      '<div class="wf-site-alias-chip" data-id="' + escapeHtml(a.id) + '">' +
        '<span>' + escapeHtml(a.alias) + '</span>' +
        '<button type="button" class="wf-site-alias-chip-delete" data-action="delete" aria-label="Delete this alias">' +
          '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>' +
        '</button>' +
      '</div>'
    ).join('');
    return '<div class="wf-auto-task-card" data-dept-value="' + escapeHtml(group.deptValue) + '">' +
      '<div class="wf-auto-task-head"><div style="flex:1;min-width:0">' +
        '<div class="wf-auto-task-subject">' + escapeHtml(group.deptValue) + '</div>' +
      '</div></div>' +
      '<div class="wf-site-alias-chips">' + (aliasRows || '<span class="wf-auto-hint">No aliases yet.</span>') + '</div>' +
      '<div class="wf-auto-actions"><button type="button" class="plain" data-action="edit-group">Edit</button></div></div>';
  }
  function newDeptCardHtml(item) {
    const suggested = (item.suggestedAliases || []).join(', ');
    return '<div class="wf-auto-task-card" data-dept="' + escapeHtml(item.deptValue) + '">' +
      '<div class="wf-auto-task-subject">New department found: ' + escapeHtml(item.deptValue) + '</div>' +
      '<label class="wf-rem-field"><span>Aliases (edit if needed, comma-separated - leave blank if none needed)</span>' +
      '<input type="text" data-role="new-dept-aliases" value="' + escapeHtml(suggested) + '" /></label>' +
      // LIVE BUG FIX (2026-11), direct instruction, item 5 - same "Decline"
      // button as Site names above.
      '<div class="wf-auto-actions"><button type="button" class="plain" data-action="decline">Decline</button><button type="button" class="plain" data-action="confirm">Confirm</button></div></div>';
  }
  // Task 2 (2026-10-31) - same stale-while-revalidate treatment as
  // renderSiteAliasesPage above.
  function renderDeptAliasesPage(aliases, newDepts) {
      if (newDeptsList) {
        newDeptsList.innerHTML = newDepts.length ? newDepts.map(newDeptCardHtml).join('') : '';
        newDeptsList.querySelectorAll('[data-action="confirm"]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const card = btn.closest('[data-dept]');
            const deptValue = card.dataset.dept;
            const input = card.querySelector('[data-role="new-dept-aliases"]');
            const aliasWords = (input.value || '').split(',').map((s) => s.trim()).filter(Boolean);
            await runButtonAction(btn, () => postJsonOrThrow('/api/workforce/hr-assistant/new-depts/confirm', { deptValue, aliasWords }), () => {
              closeRowWithToast(card, { title: 'Department confirmed', type: 'success' });
              pageDataCache.deptAliases = null; // a mutation just happened - never serve the stale cached count/list again
              loadDeptAliasesBadge();
            });
          });
        });
        // LIVE BUG FIX (2026-11), direct instruction, item 5 - "Decline".
        newDeptsList.querySelectorAll('[data-action="decline"]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const card = btn.closest('[data-dept]');
            const deptValue = card.dataset.dept;
            await runButtonAction(btn, () => postJsonOrThrow('/api/workforce/hr-assistant/new-depts/decline', { deptValue }), () => {
              closeRowWithToast(card, { title: 'Department declined - won\'t be suggested again', type: 'success' });
              pageDataCache.deptAliases = null;
              loadDeptAliasesBadge();
            });
          });
        });
      }
      if (!aliases.length) { deptAliasesList.innerHTML = '<div class="wf-rem-empty">No department names saved yet.</div>'; }
      else {
        const groups = [];
        const groupByDeptValue = new Map();
        aliases.forEach((a) => {
          let group = groupByDeptValue.get(a.deptValue);
          if (!group) { group = { deptValue: a.deptValue, aliases: [] }; groupByDeptValue.set(a.deptValue, group); groups.push(group); }
          group.aliases.push(a);
        });
        deptAliasesList.innerHTML = groups.map(deptAliasGroupHtml).join('');
        deptAliasesList.querySelectorAll('[data-action="delete"]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const chip = btn.closest('[data-id]');
            const id = chip.dataset.id;
            if (!(await showConfirmDialog('Delete this alias?', { confirmLabel: 'Delete' }))) return;
            await runButtonAction(btn, () => fetch('/api/workforce/hr-assistant/dept-aliases/' + encodeURIComponent(id), { method: 'DELETE' }).then((res) => res.json()), () => {
              chip.remove();
              showActionToast('Alias deleted');
              pageDataCache.deptAliases = null; // a mutation just happened - never serve the stale cached list again
              if (!deptAliasesList.querySelector('[data-dept-value="' + CSS.escape(chip.closest('[data-dept-value]').dataset.deptValue) + '"] [data-id]')) loadDeptAliasesPage();
            });
          });
        });
        deptAliasesList.querySelectorAll('[data-action="edit-group"]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const card = btn.closest('[data-dept-value]');
            const group = groups.find((g) => g.deptValue === card.dataset.deptValue);
            openDeptAliasSheet({ mode: 'edit', deptValue: group.deptValue, aliases: group.aliases });
          });
        });
      }
  }
  async function loadDeptAliasesPage() {
    if (!deptAliasesList) return;
    const cached = pageDataCache.deptAliases;
    if (cached) renderDeptAliasesPage(cached.aliases, cached.newDepts);
    else {
      deptAliasesList.innerHTML = '<div class="wf-skeleton-list"><div class="wf-skeleton-row"></div><div class="wf-skeleton-row"></div></div>';
      if (newDeptsList) newDeptsList.innerHTML = '';
    }
    try {
      const [aliasResp, newDeptsResp] = await Promise.all([
        fetch('/api/workforce/hr-assistant/dept-aliases').then((res) => res.json()),
        fetch('/api/workforce/hr-assistant/new-depts').then((res) => res.json())
      ]);
      const aliases = aliasResp.items || [];
      const newDepts = newDeptsResp.items || [];
      pageDataCache.deptAliases = { aliases, newDepts };
      renderDeptAliasesPage(aliases, newDepts);
    } catch (err) {
      if (!cached) deptAliasesList.innerHTML = '<div class="wf-rem-empty">Could not load department names.</div>';
    }
  }
  async function loadDeptAliasesBadge() {
    if (!deptAliasesBadge) return;
    if (pageDataCache.deptAliases) {
      setCountBadge(deptAliasesBadge, pageDataCache.deptAliases.newDepts.length);
      return;
    }
    try {
      const r = await fetch('/api/workforce/hr-assistant/new-depts').then((res) => res.json());
      setCountBadge(deptAliasesBadge, (r.items || []).length);
    } catch (err) { /* best effort */ }
  }
  // Task 2 (2026-10-31) - warms every SUBH Settings tile's own cache the
  // moment SUBH Settings opens (called from workforce.js - see its own
  // 'subhSettings' view-enter case), so by the time the owner actually
  // taps into any one of them, that page renders instantly from cache
  // instead of waiting on a fresh fetch. Best-effort, one isolated
  // try/catch per tile - a single slow/failing endpoint only ever leaves
  // ITS OWN tile to fall back to a normal fetch-on-open, never blocks or
  // breaks any other tile's own prefetch.
  //
  // ISSUE 4 (2026-11), live bug fix, two real root causes found here:
  // 1. Only 4 of this page's 7 tiles were ever warmed here (Site names/
  //    Department names/Company details/Letter settings) - AI usage/Data
  //    & backups/Settings history each already had the right "render
  //    from cache, refetch in background" pattern in their own
  //    load*Page() (same as the other 4), but their caches were simply
  //    never warmed here, so the FIRST tap into any of them after
  //    opening SUBH Settings always paid the full live round trip
  //    on-screen. All 7 are now warmed, consistently.
  // 2. Despite this function's own comment already claiming "Runs in
  //    parallel", the 4 original fetch groups were actually chained
  //    SEQUENTIALLY (each `await`ed before the next one even started) -
  //    on a slow connection this could add up to several real round
  //    trips' worth of time before every tile was warm. Every group
  //    below now actually runs concurrently (each its own self-contained
  //    async function, invoked immediately and raced together in one
  //    Promise.all) - total time is now roughly the SLOWEST single
  //    endpoint, not the sum of all of them.
  function prefetchSubhSettingsAll() {
    return Promise.all([
      (async () => {
        try {
          const [aliasResp, newSitesResp] = await Promise.all([
            fetch('/api/workforce/hr-assistant/site-aliases').then((res) => res.json()),
            fetch('/api/workforce/hr-assistant/new-sites').then((res) => res.json())
          ]);
          pageDataCache.siteAliases = { aliases: aliasResp.items || [], newSites: newSitesResp.items || [] };
        } catch (err) { /* best effort - a real page open will just fetch fresh */ }
      })(),
      (async () => {
        try {
          const [deptAliasResp, newDeptsResp] = await Promise.all([
            fetch('/api/workforce/hr-assistant/dept-aliases').then((res) => res.json()),
            fetch('/api/workforce/hr-assistant/new-depts').then((res) => res.json())
          ]);
          pageDataCache.deptAliases = { aliases: deptAliasResp.items || [], newDepts: newDeptsResp.items || [] };
        } catch (err) { /* best effort - a real page open will just fetch fresh */ }
      })(),
      (async () => {
        try {
          const [companyLocAliasResp, newCompanyLocsResp] = await Promise.all([
            fetch('/api/workforce/hr-assistant/companyloc-aliases').then((res) => res.json()),
            fetch('/api/workforce/hr-assistant/new-companylocs').then((res) => res.json())
          ]);
          pageDataCache.companyLocAliases = { aliases: companyLocAliasResp.items || [], newCompanyLocs: newCompanyLocsResp.items || [] };
        } catch (err) { /* best effort - a real page open will just fetch fresh */ }
      })(),
      (async () => {
        try {
          const companyResp = await fetch('/api/workforce/hr-assistant/company-details').then((res) => res.json());
          pageDataCache.companyDetails = { items: companyResp.items || [], logo: companyResp.logo || null };
        } catch (err) { /* best effort - a real page open will just fetch fresh */ }
      })(),
      (async () => {
        try {
          pageDataCache.letterSettings = await fetch('/api/workforce/hr-assistant/letter-settings').then((res) => res.json());
        } catch (err) { /* best effort - a real page open will just fetch fresh */ }
      })(),
      (async () => {
        try {
          aiUsageSummaryCache = await fetch('/api/workforce/hr-assistant/ai-usage').then((res) => res.json());
          // SPEED FIX (2026-11, direct instruction) - aiUsageSummaryCache
          // is a bare variable, not a pageDataCache field, so it never
          // got the Proxy's automatic persist the other 8 blocks here get
          // for free - persisted explicitly here so a hard refresh right
          // after this prefetch (before loadAiUsagePage's own later
          // fetch would otherwise persist it) still has something to
          // render from instantly.
          if (aiUsageSummaryCache && !aiUsageSummaryCache.stale) writePersistedCache('ai-usage', aiUsageSummaryCache);
        } catch (err) { /* best effort - a real page open will just fetch fresh */ }
      })(),
      (async () => {
        try {
          const r = await fetch('/api/workforce/hr-assistant/backups').then((res) => res.json());
          pageDataCache.dataBackups = { recent: r.recent || [], dailyState: r.dailyState || null };
        } catch (err) { /* best effort - a real page open will just fetch fresh */ }
      })(),
      (async () => {
        try {
          const r = await fetch('/api/workforce/hr-assistant/settings-history').then((res) => res.json());
          pageDataCache.settingsHistory = { items: r.items || [] };
        } catch (err) { /* best effort - a real page open will just fetch fresh */ }
      })(),
      (async () => {
        try {
          const r = await fetch('/api/workforce/hr-assistant/holidays').then((res) => res.json());
          pageDataCache.holidays = { items: r.items || [] };
        } catch (err) { /* best effort - a real page open will just fetch fresh */ }
      })(),
      // SPEED FIX (2026-11, direct instruction) - Data access was the one
      // SUBH Settings section missing from this warm-up list, even though
      // loadDataAccessPage() itself already has the correct cache-first
      // shape - every OTHER section was warm by the time the owner tapped
      // in, so Data access alone always paid a full live round trip. Same
      // shape as every block above: pageDataCache.dataAccess is exactly
      // what loadDataAccessPage() itself reads/writes. TASK 2 (2026-11,
      // direct instruction) widened this to also warm the "new heads"
      // scan (its own live-sheet read, the slower of the two) in the
      // SAME parallel warm-up, never a second round trip paid later.
      (async () => {
        try {
          const [r, newHeadsResp] = await Promise.all([
            fetch('/api/workforce/hr-assistant/data-access').then((res) => res.json()),
            fetch('/api/workforce/hr-assistant/data-access/new-heads').then((res) => res.json())
          ]);
          pageDataCache.dataAccess = { items: r.items || [], newHeadsFound: newHeadsResp.newHeadsFound || [], headsNotFound: newHeadsResp.headsNotFound || [] };
          loadDataAccessBadge();
        } catch (err) { /* best effort - a real page open will just fetch fresh */ }
      })()
    ]);
  }
  window.__hrAssistantPrefetchSubhSettings = prefetchSubhSettingsAll;
  // TASK 4 (2026-11) - showDeptAliases() removed, same dead-code reasoning
  // as showSiteAliases above.
  // Opened from the top-level "SUBH Settings" dashboard view's own
  // "Department names" card (see workforce.js) - same pattern as
  // __hrAssistantOpenSiteAliases.
  // TASK 4 (2026-11), direct instruction - same move-out-of-the-panel
  // rewrite as __hrAssistantOpenSiteAliases above.
  // LIVE BUG FIX (2026-11) - closePanel(true): see
  // window.__hrAssistantOpenSiteAliases's own comment above for why the
  // skip-the-history-rewind argument is required here.
  window.__hrAssistantOpenDeptAliases = function () {
    if (window.__hrAssistantClosePanel) window.__hrAssistantClosePanel(true);
    if (window.setView) window.setView('deptAliases', { resetHistory: true });
    loadDeptAliasesPage();
  };
  window.__hrAssistantRefreshDeptAliasesBadge = loadDeptAliasesBadge;
  function closeDeptAliasSheet() {
    deptAliasSheetBackdrop.classList.remove('open');
    deptAliasSheet.classList.remove('open');
    setTimeout(() => { deptAliasSheetBackdrop.hidden = true; deptAliasSheet.hidden = true; }, 320);
  }
  let deptAliasSheetState = { mode: 'add', deptValue: '', existingAliases: [] };
  function openDeptAliasSheet({ mode, deptValue, aliases }) {
    deptAliasSheetState = { mode, deptValue: deptValue || '', existingAliases: aliases || [] };
    if (deptAliasSheetTitle) deptAliasSheetTitle.textContent = mode === 'edit' ? 'Edit "' + deptValue + '"' : 'Add a new group';
    if (deptAliasDeptValueInput) { deptAliasDeptValueInput.value = deptValue || ''; deptAliasDeptValueInput.disabled = mode === 'edit'; }
    if (deptAliasInput) deptAliasInput.value = mode === 'edit' ? (aliases || []).map((a) => a.alias).join(', ') : '';
    deptAliasSheetBackdrop.hidden = false;
    deptAliasSheet.hidden = false;
    void deptAliasSheet.offsetHeight;
    deptAliasSheetBackdrop.classList.add('open');
    deptAliasSheet.classList.add('open');
  }
  if (deptAliasAddBtn) deptAliasAddBtn.addEventListener('click', () => openDeptAliasSheet({ mode: 'add' }));
  if (deptAliasSheetCloseBtn) deptAliasSheetCloseBtn.addEventListener('click', closeDeptAliasSheet);
  if (deptAliasSheetCancelBtn) deptAliasSheetCancelBtn.addEventListener('click', closeDeptAliasSheet);
  if (deptAliasSheetBackdrop) deptAliasSheetBackdrop.addEventListener('click', closeDeptAliasSheet);
  if (deptAliasSheetSaveBtn) {
    deptAliasSheetSaveBtn.addEventListener('click', async () => {
      const deptValue = (deptAliasSheetState.mode === 'edit' ? deptAliasSheetState.deptValue : (deptAliasDeptValueInput.value || '')).trim();
      const newAliasWords = (deptAliasInput.value || '').split(',').map((s) => s.trim()).filter(Boolean);
      if (!deptValue || !newAliasWords.length) { showActionToast('Both fields are required.', null, 'warning'); return; }
      await runButtonAction(deptAliasSheetSaveBtn, async () => {
        if (deptAliasSheetState.mode === 'edit') {
          const existingByLower = new Map(deptAliasSheetState.existingAliases.map((a) => [a.alias.toLowerCase(), a]));
          const newByLower = new Map(newAliasWords.map((w) => [w.toLowerCase(), w]));
          const toDelete = deptAliasSheetState.existingAliases.filter((a) => !newByLower.has(a.alias.toLowerCase()));
          const toAdd = newAliasWords.filter((w) => !existingByLower.has(w.toLowerCase()));
          for (const a of toDelete) await fetch('/api/workforce/hr-assistant/dept-aliases/' + encodeURIComponent(a.id), { method: 'DELETE' });
          for (const w of toAdd) await postJsonOrThrow('/api/workforce/hr-assistant/dept-aliases', { alias: w, deptValue });
        } else {
          for (const w of newAliasWords) await postJsonOrThrow('/api/workforce/hr-assistant/dept-aliases', { alias: w, deptValue });
        }
        return { ok: true };
      }, () => {
        closeDeptAliasSheet();
        showProToast({ title: deptAliasSheetState.mode === 'edit' ? 'Group updated' : 'Group added', type: 'success' });
        pageDataCache.deptAliases = null; // a mutation just happened - never serve the stale cached list again
        // LIVE BUG FIX (2026-11) - same stale-panelView-guard fix as
        // Site names' own save handler above.
        loadDeptAliasesPage();
      }, { resetAfterSuccess: true });
    });
  }

  // Company location names (2026-11-24) - full parity with site/dept
  // aliases above. Every function below is the exact same shape as its
  // department-alias counterpart just above, just Company-Location-scoped.
  function companyLocAliasGroupHtml(group) {
    const aliasRows = group.aliases.map((a) =>
      '<div class="wf-site-alias-chip" data-id="' + escapeHtml(a.id) + '">' +
        '<span>' + escapeHtml(a.alias) + '</span>' +
        '<button type="button" class="wf-site-alias-chip-delete" data-action="delete" aria-label="Delete this alias">' +
          '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>' +
        '</button>' +
      '</div>'
    ).join('');
    return '<div class="wf-auto-task-card" data-companyloc-value="' + escapeHtml(group.companyLocationValue) + '">' +
      '<div class="wf-auto-task-head"><div style="flex:1;min-width:0">' +
        '<div class="wf-auto-task-subject">' + escapeHtml(group.companyLocationValue) + '</div>' +
      '</div></div>' +
      '<div class="wf-site-alias-chips">' + (aliasRows || '<span class="wf-auto-hint">No aliases yet.</span>') + '</div>' +
      '<div class="wf-auto-actions"><button type="button" class="plain" data-action="edit-group">Edit</button></div></div>';
  }
  function newCompanyLocCardHtml(item) {
    const suggested = (item.suggestedAliases || []).join(', ');
    return '<div class="wf-auto-task-card" data-companyloc="' + escapeHtml(item.companyLocationValue) + '">' +
      '<div class="wf-auto-task-subject">New Company Location found: ' + escapeHtml(item.companyLocationValue) + '</div>' +
      '<label class="wf-rem-field"><span>Aliases (edit if needed, comma-separated - leave blank if none needed)</span>' +
      '<input type="text" data-role="new-companyloc-aliases" value="' + escapeHtml(suggested) + '" /></label>' +
      '<div class="wf-auto-actions"><button type="button" class="plain" data-action="decline">Decline</button><button type="button" class="plain" data-action="confirm">Confirm</button></div></div>';
  }
  function renderCompanyLocAliasesPage(aliases, newCompanyLocs) {
      if (newCompanyLocsList) {
        newCompanyLocsList.innerHTML = newCompanyLocs.length ? newCompanyLocs.map(newCompanyLocCardHtml).join('') : '';
        newCompanyLocsList.querySelectorAll('[data-action="confirm"]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const card = btn.closest('[data-companyloc]');
            const companyLocationValue = card.dataset.companyloc;
            const input = card.querySelector('[data-role="new-companyloc-aliases"]');
            const aliasWords = (input.value || '').split(',').map((s) => s.trim()).filter(Boolean);
            await runButtonAction(btn, () => postJsonOrThrow('/api/workforce/hr-assistant/new-companylocs/confirm', { companyLocationValue, aliasWords }), () => {
              closeRowWithToast(card, { title: 'Company Location confirmed', type: 'success' });
              pageDataCache.companyLocAliases = null;
              loadCompanyLocAliasesBadge();
            });
          });
        });
        newCompanyLocsList.querySelectorAll('[data-action="decline"]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const card = btn.closest('[data-companyloc]');
            const companyLocationValue = card.dataset.companyloc;
            await runButtonAction(btn, () => postJsonOrThrow('/api/workforce/hr-assistant/new-companylocs/decline', { companyLocationValue }), () => {
              closeRowWithToast(card, { title: 'Company Location declined - won\'t be suggested again', type: 'success' });
              pageDataCache.companyLocAliases = null;
              loadCompanyLocAliasesBadge();
            });
          });
        });
      }
      if (!aliases.length) { companyLocAliasesList.innerHTML = '<div class="wf-rem-empty">No Company Location names saved yet.</div>'; }
      else {
        const groups = [];
        const groupByValue = new Map();
        aliases.forEach((a) => {
          let group = groupByValue.get(a.companyLocationValue);
          if (!group) { group = { companyLocationValue: a.companyLocationValue, aliases: [] }; groupByValue.set(a.companyLocationValue, group); groups.push(group); }
          group.aliases.push(a);
        });
        companyLocAliasesList.innerHTML = groups.map(companyLocAliasGroupHtml).join('');
        companyLocAliasesList.querySelectorAll('[data-action="delete"]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const chip = btn.closest('[data-id]');
            const id = chip.dataset.id;
            if (!(await showConfirmDialog('Delete this alias?', { confirmLabel: 'Delete' }))) return;
            await runButtonAction(btn, () => fetch('/api/workforce/hr-assistant/companyloc-aliases/' + encodeURIComponent(id), { method: 'DELETE' }).then((res) => res.json()), () => {
              chip.remove();
              showActionToast('Alias deleted');
              pageDataCache.companyLocAliases = null;
              if (!companyLocAliasesList.querySelector('[data-companyloc-value="' + CSS.escape(chip.closest('[data-companyloc-value]').dataset.companylocValue) + '"] [data-id]')) loadCompanyLocAliasesPage();
            });
          });
        });
        companyLocAliasesList.querySelectorAll('[data-action="edit-group"]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const card = btn.closest('[data-companyloc-value]');
            const group = groups.find((g) => g.companyLocationValue === card.dataset.companylocValue);
            openCompanyLocAliasSheet({ mode: 'edit', companyLocationValue: group.companyLocationValue, aliases: group.aliases });
          });
        });
      }
  }
  async function loadCompanyLocAliasesPage() {
    if (!companyLocAliasesList) return;
    const cached = pageDataCache.companyLocAliases;
    if (cached) renderCompanyLocAliasesPage(cached.aliases, cached.newCompanyLocs);
    else {
      companyLocAliasesList.innerHTML = '<div class="wf-skeleton-list"><div class="wf-skeleton-row"></div><div class="wf-skeleton-row"></div></div>';
      if (newCompanyLocsList) newCompanyLocsList.innerHTML = '';
    }
    try {
      const [aliasResp, newCompanyLocsResp] = await Promise.all([
        fetch('/api/workforce/hr-assistant/companyloc-aliases').then((res) => res.json()),
        fetch('/api/workforce/hr-assistant/new-companylocs').then((res) => res.json())
      ]);
      const aliases = aliasResp.items || [];
      const newCompanyLocs = newCompanyLocsResp.items || [];
      pageDataCache.companyLocAliases = { aliases, newCompanyLocs };
      renderCompanyLocAliasesPage(aliases, newCompanyLocs);
    } catch (err) {
      if (!cached) companyLocAliasesList.innerHTML = '<div class="wf-rem-empty">Could not load Company Location names.</div>';
    }
  }
  async function loadCompanyLocAliasesBadge() {
    if (!companyLocAliasesBadge) return;
    if (pageDataCache.companyLocAliases) {
      setCountBadge(companyLocAliasesBadge, pageDataCache.companyLocAliases.newCompanyLocs.length);
      return;
    }
    try {
      const r = await fetch('/api/workforce/hr-assistant/new-companylocs').then((res) => res.json());
      setCountBadge(companyLocAliasesBadge, (r.items || []).length);
    } catch (err) { /* best effort */ }
  }
  window.__hrAssistantOpenCompanyLocAliases = function () {
    if (window.__hrAssistantClosePanel) window.__hrAssistantClosePanel(true);
    if (window.setView) window.setView('companyLocAliases', { resetHistory: true });
    loadCompanyLocAliasesPage();
  };
  window.__hrAssistantRefreshCompanyLocAliasesBadge = loadCompanyLocAliasesBadge;
  function closeCompanyLocAliasSheet() {
    companyLocAliasSheetBackdrop.classList.remove('open');
    companyLocAliasSheet.classList.remove('open');
    setTimeout(() => { companyLocAliasSheetBackdrop.hidden = true; companyLocAliasSheet.hidden = true; }, 320);
  }
  let companyLocAliasSheetState = { mode: 'add', companyLocationValue: '', existingAliases: [] };
  function openCompanyLocAliasSheet({ mode, companyLocationValue, aliases }) {
    companyLocAliasSheetState = { mode, companyLocationValue: companyLocationValue || '', existingAliases: aliases || [] };
    if (companyLocAliasSheetTitle) companyLocAliasSheetTitle.textContent = mode === 'edit' ? 'Edit "' + companyLocationValue + '"' : 'Add a new group';
    if (companyLocAliasValueInput) { companyLocAliasValueInput.value = companyLocationValue || ''; companyLocAliasValueInput.disabled = mode === 'edit'; }
    if (companyLocAliasInput) companyLocAliasInput.value = mode === 'edit' ? (aliases || []).map((a) => a.alias).join(', ') : '';
    companyLocAliasSheetBackdrop.hidden = false;
    companyLocAliasSheet.hidden = false;
    void companyLocAliasSheet.offsetHeight;
    companyLocAliasSheetBackdrop.classList.add('open');
    companyLocAliasSheet.classList.add('open');
  }
  if (companyLocAliasAddBtn) companyLocAliasAddBtn.addEventListener('click', () => openCompanyLocAliasSheet({ mode: 'add' }));
  if (companyLocAliasSheetCloseBtn) companyLocAliasSheetCloseBtn.addEventListener('click', closeCompanyLocAliasSheet);
  if (companyLocAliasSheetCancelBtn) companyLocAliasSheetCancelBtn.addEventListener('click', closeCompanyLocAliasSheet);
  if (companyLocAliasSheetBackdrop) companyLocAliasSheetBackdrop.addEventListener('click', closeCompanyLocAliasSheet);
  if (companyLocAliasSheetSaveBtn) {
    companyLocAliasSheetSaveBtn.addEventListener('click', async () => {
      const companyLocationValue = (companyLocAliasSheetState.mode === 'edit' ? companyLocAliasSheetState.companyLocationValue : (companyLocAliasValueInput.value || '')).trim();
      const newAliasWords = (companyLocAliasInput.value || '').split(',').map((s) => s.trim()).filter(Boolean);
      if (!companyLocationValue || !newAliasWords.length) { showActionToast('Both fields are required.', null, 'warning'); return; }
      await runButtonAction(companyLocAliasSheetSaveBtn, async () => {
        if (companyLocAliasSheetState.mode === 'edit') {
          const existingByLower = new Map(companyLocAliasSheetState.existingAliases.map((a) => [a.alias.toLowerCase(), a]));
          const newByLower = new Map(newAliasWords.map((w) => [w.toLowerCase(), w]));
          const toDelete = companyLocAliasSheetState.existingAliases.filter((a) => !newByLower.has(a.alias.toLowerCase()));
          const toAdd = newAliasWords.filter((w) => !existingByLower.has(w.toLowerCase()));
          for (const a of toDelete) await fetch('/api/workforce/hr-assistant/companyloc-aliases/' + encodeURIComponent(a.id), { method: 'DELETE' });
          for (const w of toAdd) await postJsonOrThrow('/api/workforce/hr-assistant/companyloc-aliases', { alias: w, companyLocationValue });
        } else {
          for (const w of newAliasWords) await postJsonOrThrow('/api/workforce/hr-assistant/companyloc-aliases', { alias: w, companyLocationValue });
        }
        return { ok: true };
      }, () => {
        closeCompanyLocAliasSheet();
        showProToast({ title: companyLocAliasSheetState.mode === 'edit' ? 'Group updated' : 'Group added', type: 'success' });
        pageDataCache.companyLocAliases = null;
        loadCompanyLocAliasesPage();
      }, { resetAfterSuccess: true });
    });
  }

  // Company details (TASK 1e, 2026-11), direct instruction - a flat list,
  // no alias-groups: one card per real HR Company value, edit-only (cards
  // come and go with the HR data, never a separate add/delete here), plus
  // one shared "Letter logo" at the top used on every letter.
  function companyDetailCardHtml(item) {
    const summaryParts = [item.code, item.phone, item.email].filter(Boolean);
    return '<div class="wf-auto-task-card" data-company="' + escapeHtml(item.company) + '">' +
      '<div class="wf-auto-task-head"><div style="flex:1;min-width:0">' +
      '<div class="wf-auto-task-subject">' + escapeHtml(item.company) + '</div>' +
      '<div class="wf-auto-hint">' + (summaryParts.length ? escapeHtml(summaryParts.join(' · ')) : 'No details saved yet') + '</div>' +
      '</div></div>' +
      '<div class="wf-auto-actions"><button type="button" class="plain" data-action="edit-company">Edit</button></div></div>';
  }
  function letterLogoRowHtml(logo) {
    const preview = logo && logo.dataUrl
      ? '<img src="' + escapeHtml(logo.dataUrl) + '" alt="Letter logo" style="height:40px;max-width:120px;object-fit:contain;border-radius:6px;border:1px solid var(--wi-border-2)" />'
      : '<div class="wf-auto-hint">No logo uploaded yet</div>';
    return '<div class="wf-auto-task-card" id="hrLetterLogoCard">' +
      '<div class="wf-auto-task-head"><div style="flex:1;min-width:0">' + preview + '</div></div>' +
      '<div class="wf-auto-actions"><button type="button" class="plain" data-action="upload-logo">' + (logo && logo.dataUrl ? 'Replace' : 'Upload') + '</button></div></div>';
  }
  function renderCompanyDetailsPage(items, logo) {
    if (letterLogoRow) {
      letterLogoRow.innerHTML = letterLogoRowHtml(logo);
      const uploadBtn = letterLogoRow.querySelector('[data-action="upload-logo"]');
      if (uploadBtn) uploadBtn.addEventListener('click', () => { if (letterLogoFileInput) letterLogoFileInput.click(); });
    }
    if (!companyDetailsList) return;
    if (!items.length) { companyDetailsList.innerHTML = '<div class="wf-rem-empty">No companies found in the HR data yet.</div>'; return; }
    companyDetailsList.innerHTML = items.map(companyDetailCardHtml).join('');
    companyDetailsList.querySelectorAll('[data-action="edit-company"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const company = btn.closest('[data-company]').dataset.company;
        const item = items.find((i) => i.company === company);
        openCompanyDetailSheet(item);
      });
    });
  }
  async function loadCompanyDetailsPage() {
    if (!companyDetailsList) return;
    const cached = pageDataCache.companyDetails;
    if (cached) renderCompanyDetailsPage(cached.items, cached.logo);
    else {
      companyDetailsList.innerHTML = '<div class="wf-skeleton-list"><div class="wf-skeleton-row"></div><div class="wf-skeleton-row"></div></div>';
      if (letterLogoRow) letterLogoRow.innerHTML = '';
    }
    try {
      // TASK 3 (2026-11) - "on every load": force a live HR-data check
      // (same ?refresh=1 convention other pages already use), rather than
      // risk showing a list up to 2 minutes stale on this settings page.
      const r = await fetch('/api/workforce/hr-assistant/company-details?refresh=1').then((res) => res.json());
      const items = r.items || [];
      const logo = r.logo || null;
      pageDataCache.companyDetails = { items, logo };
      renderCompanyDetailsPage(items, logo);
    } catch (err) {
      if (!cached) companyDetailsList.innerHTML = '<div class="wf-rem-empty">Could not load company details.</div>';
    }
  }
  // TASK 4 (2026-11) - showCompanyDetails() removed, same dead-code
  // reasoning as showSiteAliases above.
  // Opened from the top-level "SUBH Settings" dashboard view's own
  // "Company details" card (see workforce.js) - same pattern as
  // __hrAssistantOpenSiteAliases/__hrAssistantOpenDeptAliases.
  // TASK 4 (2026-11), direct instruction - same move-out-of-the-panel
  // rewrite as __hrAssistantOpenSiteAliases above. LIVE BUG FIX (2026-11) -
  // closePanel(true): see that same function's own comment for why.
  window.__hrAssistantOpenCompanyDetails = function () {
    if (window.__hrAssistantClosePanel) window.__hrAssistantClosePanel(true);
    if (window.setView) window.setView('companyDetails', { resetHistory: true });
    loadCompanyDetailsPage();
  };
  function closeCompanyDetailSheet() {
    companyDetailSheetBackdrop.classList.remove('open');
    companyDetailSheet.classList.remove('open');
    setTimeout(() => { companyDetailSheetBackdrop.hidden = true; companyDetailSheet.hidden = true; }, 320);
  }
  let companyDetailSheetCompany = '';
  function openCompanyDetailSheet(item) {
    companyDetailSheetCompany = item.company;
    if (companyDetailSheetTitle) companyDetailSheetTitle.textContent = 'Edit "' + item.company + '"';
    if (companyCodeInput) companyCodeInput.value = item.code || '';
    if (companyAddressInput) companyAddressInput.value = item.address || '';
    if (companyCinInput) companyCinInput.value = item.cin || '';
    if (companyPhoneInput) companyPhoneInput.value = item.phone || '';
    if (companyEmailInput) companyEmailInput.value = item.email || '';
    if (companyWebsiteInput) companyWebsiteInput.value = item.website || '';
    companyAccountsEmailsField.setChips(item.accountsEmails || []);
    if (companyDetailSheetErr) { companyDetailSheetErr.textContent = ''; companyDetailSheetErr.classList.add('hidden'); }
    companyDetailSheetBackdrop.hidden = false;
    companyDetailSheet.hidden = false;
    void companyDetailSheet.offsetHeight;
    companyDetailSheetBackdrop.classList.add('open');
    companyDetailSheet.classList.add('open');
  }
  if (companyDetailSheetCloseBtn) companyDetailSheetCloseBtn.addEventListener('click', closeCompanyDetailSheet);
  if (companyDetailSheetCancelBtn) companyDetailSheetCancelBtn.addEventListener('click', closeCompanyDetailSheet);
  if (companyDetailSheetBackdrop) companyDetailSheetBackdrop.addEventListener('click', closeCompanyDetailSheet);
  if (companyDetailSheetSaveBtn) {
    companyDetailSheetSaveBtn.addEventListener('click', async () => {
      const code = (companyCodeInput.value || '').trim();
      if (!code) {
        if (companyDetailSheetErr) { companyDetailSheetErr.textContent = 'Company code is required.'; companyDetailSheetErr.classList.remove('hidden'); }
        return;
      }
      if (companyDetailSheetErr) { companyDetailSheetErr.textContent = ''; companyDetailSheetErr.classList.add('hidden'); }
      const fields = {
        code,
        address: (companyAddressInput.value || '').trim(),
        cin: (companyCinInput.value || '').trim(),
        phone: (companyPhoneInput.value || '').trim(),
        email: (companyEmailInput.value || '').trim(),
        website: (companyWebsiteInput.value || '').trim(),
        accountsEmails: companyAccountsEmailsField.getChips()
      };
      await runButtonAction(companyDetailSheetSaveBtn, () => postJsonOrThrow('/api/workforce/hr-assistant/company-details/' + encodeURIComponent(companyDetailSheetCompany), fields), () => {
        closeCompanyDetailSheet();
        showProToast({ title: 'Company details saved', type: 'success' });
        pageDataCache.companyDetails = null; // a mutation just happened - never serve the stale cached list again
        // LIVE BUG FIX (2026-11) - same stale-panelView-guard fix as
        // Site names' own save handler above.
        loadCompanyDetailsPage();
      }, { resetAfterSuccess: true });
    });
  }
  if (letterLogoFileInput) {
    letterLogoFileInput.addEventListener('change', () => {
      const file = letterLogoFileInput.files && letterLogoFileInput.files[0];
      letterLogoFileInput.value = '';
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          await postJsonOrThrow('/api/workforce/hr-assistant/letter-logo', { dataUrl: reader.result, contentType: file.type || null });
          showProToast({ title: 'Letter logo updated', type: 'success' });
          pageDataCache.companyDetails = null; // a mutation just happened - never serve the stale cached logo again
          loadCompanyDetailsPage();
        } catch (err) {
          showActionToast((err && err.message) || 'Could not upload the logo.', null, 'error');
        }
      };
      reader.readAsDataURL(file);
    });
  }

  // PHASE 2 (2026-11), direct instruction - "Holidays": Sundays always
  // off (computed client-side here too, same plain calendar-date logic
  // as holidaysService.isSunday - never sent to the server just to find
  // out which days of THIS month are Sundays), plus a flat list of
  // owner-added dates with their own "+ Add"/Delete. No bulk-edit sheet
  // (unlike Site/Department names' alias groups) - a holiday has no
  // group to rename, just add one date or delete one date.
  function thisMonthSundaysLabel(now) {
    const d = new Date(now.getFullYear(), now.getMonth(), 1);
    const sundays = [];
    while (d.getMonth() === now.getMonth()) {
      if (d.getDay() === 0) sundays.push(d.getDate());
      d.setDate(d.getDate() + 1);
    }
    const monthName = now.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    return sundays.length
      ? 'Sundays are always a holiday (computed automatically, never stored). This month (' + monthName + '): ' + sundays.join(', ') + '.'
      : 'Sundays are always a holiday (computed automatically, never stored).';
  }
  function formatHolidayDate(dateStr) {
    try {
      return new Date(dateStr + 'T00:00:00Z').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
    } catch (err) { return dateStr; }
  }
  function holidayRowHtml(item) {
    return '<div class="wf-site-alias-chip" data-date="' + escapeHtml(item.date) + '" style="width:100%;justify-content:space-between">' +
      '<span>' + escapeHtml(formatHolidayDate(item.date)) + (item.label ? ' - ' + escapeHtml(item.label) : '') + '</span>' +
      '<button type="button" class="wf-site-alias-chip-delete" data-action="delete-holiday" aria-label="Delete this holiday">' +
        '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>' +
      '</button>' +
    '</div>';
  }
  function renderHolidaysPage(items) {
    if (holidaysSundayNote) holidaysSundayNote.textContent = thisMonthSundaysLabel(new Date());
    if (!holidaysList) return;
    if (!items.length) { holidaysList.innerHTML = '<div class="wf-rem-empty">No holiday dates added yet.</div>'; return; }
    holidaysList.innerHTML = items.map(holidayRowHtml).join('');
    holidaysList.querySelectorAll('[data-action="delete-holiday"]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const row = btn.closest('[data-date]');
        const date = row.dataset.date;
        if (!(await showConfirmDialog('Delete this holiday?', { confirmLabel: 'Delete' }))) return;
        await runButtonAction(btn, () => fetch('/api/workforce/hr-assistant/holidays/' + encodeURIComponent(date), { method: 'DELETE' }).then((res) => res.json()), () => {
          row.remove();
          showActionToast('Holiday deleted');
          pageDataCache.holidays = null; // a mutation just happened - never serve the stale cached list again
          if (!holidaysList.querySelector('[data-date]')) holidaysList.innerHTML = '<div class="wf-rem-empty">No holiday dates added yet.</div>';
        });
      });
    });
  }
  async function loadHolidaysPage() {
    if (!holidaysList) return;
    const cached = pageDataCache.holidays;
    if (cached) renderHolidaysPage(cached.items);
    else holidaysList.innerHTML = '<div class="wf-skeleton-list"><div class="wf-skeleton-row"></div><div class="wf-skeleton-row"></div></div>';
    try {
      const r = await fetch('/api/workforce/hr-assistant/holidays').then((res) => res.json());
      const items = r.items || [];
      pageDataCache.holidays = { items };
      renderHolidaysPage(items);
    } catch (err) {
      if (!cached) holidaysList.innerHTML = '<div class="wf-rem-empty">Could not load holidays.</div>';
    }
  }
  // TASK 4 FOLLOW-UP (2026-11), direct instruction - "if it's listed under
  // SUBH Settings, move it too": Holidays moves out of the panel into a
  // normal top-level view (holidaysView), same move as the 7 pages above -
  // showHolidays()/the old openPanel()+navStack branching are gone, same
  // dead-code reasoning as __hrAssistantOpenSiteAliases's own rewrite.
  // closePanel(true): same LIVE BUG FIX as every other open-function above.
  // Runbook (Part A point 6, 2026-11-25, direct instruction) - "a short
  // 'If SUBH stops replying' runbook page linked from the System health
  // card... a ready-to-send message template for IT." Pure static
  // content - no API call, so unlike Holidays above there's no load
  // function, just the view switch. Reached by drilling INTO Data &
  // backups (the health card lives there), so no resetHistory - the
  // generic [data-back] button already returns there correctly (see
  // setView's own comment on the drill-in vs. fresh-entry distinction).
  const RUNBOOK_IT_TEMPLATE = 'Hi, SUBH (our WhatsApp HR assistant) has not been replying since [TIME YOU NOTICED].\n\n' +
    'The System health card on our dashboard currently shows:\n[paste the warning line(s) from the System health card here]\n\n' +
    'Could you please check the WhatsApp gateway/server status on your end? Screenshots attached.\n\nThanks!';
  if (runbookItTemplateEl) runbookItTemplateEl.textContent = RUNBOOK_IT_TEMPLATE;
  if (openRunbookBtn) openRunbookBtn.addEventListener('click', () => {
    if (window.setView) window.setView('subhRunbook');
  });
  if (runbookCopyBtn) runbookCopyBtn.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(RUNBOOK_IT_TEMPLATE); } catch (err) { /* clipboard API unavailable - the template is still shown plainly above */ }
    runbookCopyBtn.textContent = 'Copied ✓';
    setTimeout(() => { runbookCopyBtn.textContent = 'Copy'; }, 1800);
  });
  window.__hrAssistantOpenHolidays = function () {
    if (window.__hrAssistantClosePanel) window.__hrAssistantClosePanel(true);
    if (window.setView) window.setView('holidays', { resetHistory: true });
    loadHolidaysPage();
  };
  function closeHolidaySheet() {
    holidaySheetBackdrop.classList.remove('open');
    holidaySheet.classList.remove('open');
    setTimeout(() => { holidaySheetBackdrop.hidden = true; holidaySheet.hidden = true; }, 320);
  }
  function openHolidaySheet() {
    if (holidayDateInput) holidayDateInput.value = '';
    if (holidayLabelInput) holidayLabelInput.value = '';
    if (holidaySheetErr) { holidaySheetErr.textContent = ''; holidaySheetErr.classList.add('hidden'); }
    holidaySheetBackdrop.hidden = false;
    holidaySheet.hidden = false;
    void holidaySheet.offsetHeight;
    holidaySheetBackdrop.classList.add('open');
    holidaySheet.classList.add('open');
  }
  if (holidayAddBtn) holidayAddBtn.addEventListener('click', openHolidaySheet);
  if (holidaySheetCloseBtn) holidaySheetCloseBtn.addEventListener('click', closeHolidaySheet);
  if (holidaySheetCancelBtn) holidaySheetCancelBtn.addEventListener('click', closeHolidaySheet);
  if (holidaySheetBackdrop) holidaySheetBackdrop.addEventListener('click', closeHolidaySheet);
  if (holidaySheetSaveBtn) {
    holidaySheetSaveBtn.addEventListener('click', async () => {
      const date = (holidayDateInput.value || '').trim();
      if (!date) {
        if (holidaySheetErr) { holidaySheetErr.textContent = 'Date is required.'; holidaySheetErr.classList.remove('hidden'); }
        return;
      }
      if (holidaySheetErr) { holidaySheetErr.textContent = ''; holidaySheetErr.classList.add('hidden'); }
      const label = (holidayLabelInput.value || '').trim();
      await runButtonAction(holidaySheetSaveBtn, () => postJsonOrThrow('/api/workforce/hr-assistant/holidays', { date, label }), () => {
        closeHolidaySheet();
        showProToast({ title: 'Holiday added', type: 'success' });
        pageDataCache.holidays = null; // a mutation just happened - never serve the stale cached list again
        // LIVE BUG FIX (2026-11) - same stale-panelView-guard fix as
        // Site names' own save handler (see its comment).
        loadHolidaysPage();
      }, { resetAfterSuccess: true });
    });
  }

  // "Data access" (PART A phase 1, 2026-11), direct instruction -
  // Official/Personal/Restricted per real HR head, tap a chip to change
  // (no separate Save step - each tap is its own immediate save, same
  // "tap to change" the owner asked for). This page is data + UI only;
  // nothing in the real WhatsApp decision pipeline reads this list yet
  // (that's phase 2) - this page cannot change anything about how SUBH
  // actually answers a WhatsApp sender today.
  const DATA_ACCESS_TIER_LABELS = { official: 'Official', personal: 'Personal', restricted: 'Restricted' };
  // TASK 2 (2026-11), direct instruction - point (f): make a tier change
  // feel instant. optimisticTier (when given) is the chip the owner JUST
  // tapped, rendered pre-selected right away - the real render (after the
  // save resolves) always wins since it fully replaces this markup, so a
  // failed save can never leave a wrongly-selected chip behind (the error
  // path below re-renders with the ORIGINAL tier, never this guess).
  function dataAccessRowHtml(item, headsNotFound, optimisticTier) {
    const notFound = (headsNotFound || []).find((h) => h.key === item.key);
    const effectiveTier = optimisticTier || item.tier;
    return '<div class="wf-auto-task-card" data-head-key="' + escapeHtml(item.key) + '">' +
      '<div class="wf-auto-task-subject">' + escapeHtml(item.label) + (item.isDerived ? ' <small style="font-weight:400;opacity:.65">(derived, not a raw HR column)</small>' : '') + '</div>' +
      '<div class="wf-rem-chips" style="margin-top:8px">' +
        ['official', 'personal', 'restricted'].map((t) => '<button type="button" class="wf-rem-chip wf-card-action-btn" data-tier="' + t + '" aria-pressed="' + (effectiveTier === t ? 'true' : 'false') + '">' + DATA_ACCESS_TIER_LABELS[t] + '</button>').join('') +
      '</div>' +
      (notFound ? (
        '<div class="wf-auto-hint" style="color:var(--wi-red-700);font-weight:700;margin-top:6px">Head not found in HR Master (was "' + escapeHtml(notFound.sourceHeader) + '")</div>' +
        '<div class="wf-auto-actions"><button type="button" class="plain" data-action="remove-head" style="color:var(--wi-red-700)">Remove</button></div>'
      ) : '') +
    '</div>';
  }
  // "New head found" card - mirrors newSiteCardHtml's own shape (see its
  // comment), but with a tier CHOICE (default Personal, point c) instead
  // of an alias text field.
  function newHeadFoundCardHtml(item) {
    return '<div class="wf-auto-task-card" data-new-head-id="' + escapeHtml(item.id) + '">' +
      '<div class="wf-auto-task-subject">New head found: ' + escapeHtml(item.header) + '</div>' +
      '<div class="wf-rem-chips" style="margin-top:8px">' +
        ['official', 'personal', 'restricted'].map((t) => '<button type="button" class="wf-rem-chip" data-tier="' + t + '" aria-pressed="' + (t === 'personal' ? 'true' : 'false') + '">' + DATA_ACCESS_TIER_LABELS[t] + '</button>').join('') +
      '</div>' +
      '<div class="wf-auto-actions"><button type="button" class="plain" data-action="decline">Decline</button><button type="button" class="plain" data-action="confirm">Confirm</button></div></div>';
  }
  function renderDataAccessPage(items, newHeadsFound) {
    if (newHeadsFoundList) newHeadsFoundList.innerHTML = (newHeadsFound || []).length ? newHeadsFound.map(newHeadFoundCardHtml).join('') : '';
    dataAccessList.innerHTML = items.map((item) => dataAccessRowHtml(item, (pageDataCache.dataAccess || {}).headsNotFound)).join('');
  }
  async function loadDataAccessPage() {
    if (!dataAccessList) return;
    const cached = pageDataCache.dataAccess;
    if (cached) renderDataAccessPage(cached.items, cached.newHeadsFound);
    else {
      dataAccessList.innerHTML = '<div class="wf-skeleton-list"><div class="wf-skeleton-row"></div><div class="wf-skeleton-row"></div></div>';
      if (newHeadsFoundList) newHeadsFoundList.innerHTML = '';
    }
    try {
      const [r, newHeadsResp] = await Promise.all([
        fetch('/api/workforce/hr-assistant/data-access').then((res) => res.json()),
        fetch('/api/workforce/hr-assistant/data-access/new-heads').then((res) => res.json())
      ]);
      const items = r.items || [];
      const newHeadsFound = newHeadsResp.newHeadsFound || [];
      const headsNotFound = newHeadsResp.headsNotFound || [];
      pageDataCache.dataAccess = { items, newHeadsFound, headsNotFound };
      renderDataAccessPage(items, newHeadsFound);
      loadDataAccessBadge();
    } catch (err) {
      if (!cached) dataAccessList.innerHTML = '<div class="wf-rem-empty">Could not load the data access list.</div>';
    }
  }
  async function loadDataAccessBadge() {
    if (!dataAccessBadge) return;
    if (pageDataCache.dataAccess) { setCountBadge(dataAccessBadge, pageDataCache.dataAccess.newHeadsFound.length); return; }
    try {
      const r = await fetch('/api/workforce/hr-assistant/data-access/new-heads').then((res) => res.json());
      setCountBadge(dataAccessBadge, (r.newHeadsFound || []).length);
    } catch (err) { /* best effort */ }
  }
  window.__hrAssistantRefreshDataAccessBadge = loadDataAccessBadge;
  window.__hrAssistantOpenDataAccess = function () {
    if (window.__hrAssistantClosePanel) window.__hrAssistantClosePanel(true);
    if (window.setView) window.setView('dataAccess', { resetHistory: true });
    loadDataAccessPage();
  };
  if (dataAccessList) {
    dataAccessList.addEventListener('click', async (e) => {
      const removeBtn = e.target.closest('[data-action="remove-head"]');
      if (removeBtn) {
        const card = removeBtn.closest('[data-head-key]');
        const key = card.dataset.headKey;
        if (!(await showConfirmDialog('Remove this head? It will no longer be classified.', { confirmLabel: 'Remove' }))) return;
        await runButtonAction(removeBtn, () => fetch('/api/workforce/hr-assistant/data-access/heads/' + encodeURIComponent(key), { method: 'DELETE' }).then((res) => res.json()), () => {
          card.remove();
          pageDataCache.dataAccess = null;
          showActionToast('Removed');
        }, { toastFn: (msg) => showActionToast(msg, null, 'error') });
        return;
      }
      const btn = e.target.closest('[data-tier]');
      if (!btn) return;
      const card = btn.closest('[data-head-key]');
      if (!card) return;
      const key = card.dataset.headKey;
      const tier = btn.dataset.tier;
      if (btn.getAttribute('aria-pressed') === 'true') return; // already this tier - nothing to save
      // Point (f) - optimistic: the tapped chip looks selected IMMEDIATELY,
      // before the save even starts (never waits for the server to decide
      // what the row should look like). On failure, the card is rebuilt
      // back to the tier it had BEFORE this tap (originalTier, captured
      // now) - the toastFn below runs exactly on that failure path.
      const originalTier = (card.querySelector('[data-tier][aria-pressed="true"]') || {}).dataset ? card.querySelector('[data-tier][aria-pressed="true"]').dataset.tier : null;
      const label = card.querySelector('.wf-auto-task-subject').textContent;
      const headsNotFound = (pageDataCache.dataAccess || {}).headsNotFound;
      card.outerHTML = dataAccessRowHtml({ key, label }, headsNotFound, tier);
      const newCard = dataAccessList.querySelector('[data-head-key="' + CSS.escape(key) + '"]');
      const newBtn = newCard ? newCard.querySelector('[data-tier="' + tier + '"]') : null;
      await runButtonAction(newBtn || btn, () => postJsonOrThrow('/api/workforce/hr-assistant/data-access/' + encodeURIComponent(key), { tier }), (r) => {
        pageDataCache.dataAccess = pageDataCache.dataAccess ? Object.assign({}, pageDataCache.dataAccess, { items: r.items || [] }) : { items: r.items || [], newHeadsFound: [], headsNotFound: [] };
        const freshCard = dataAccessList.querySelector('[data-head-key="' + CSS.escape(key) + '"]');
        if (freshCard) freshCard.outerHTML = dataAccessRowHtml((r.items || []).find((x) => x.key === key) || { key, label, tier }, pageDataCache.dataAccess.headsNotFound);
        showActionToast('Saved');
      }, { resetAfterSuccess: true, toastFn: (msg) => {
        showActionToast(msg, null, 'error');
        const staleCard = dataAccessList.querySelector('[data-head-key="' + CSS.escape(key) + '"]');
        if (staleCard) staleCard.outerHTML = dataAccessRowHtml({ key, label }, headsNotFound, originalTier);
      } });
    });
  }
  if (newHeadsFoundList) {
    newHeadsFoundList.addEventListener('click', async (e) => {
      const card = e.target.closest('[data-new-head-id]');
      if (!card) return;
      const id = card.dataset.newHeadId;
      const confirmBtn = e.target.closest('[data-action="confirm"]');
      const declineBtn = e.target.closest('[data-action="decline"]');
      if (confirmBtn) {
        const pressedChip = card.querySelector('[data-tier][aria-pressed="true"]');
        const tier = pressedChip ? pressedChip.dataset.tier : 'personal';
        await runButtonAction(confirmBtn, () => postJsonOrThrow('/api/workforce/hr-assistant/data-access/new-heads/' + encodeURIComponent(id) + '/confirm', { tier }), () => {
          closeRowWithToast(card, { title: 'Head added ✓', type: 'success' });
          pageDataCache.dataAccess = null;
          // Unlike Decline (nothing else to show), Confirm creates a brand
          // new real head - the main list below must pick it up too, not
          // just the badge.
          loadDataAccessPage();
          loadDataAccessBadge();
        }, { toastFn: (msg) => showActionToast(msg, null, 'error') });
        return;
      }
      if (declineBtn) {
        await runButtonAction(declineBtn, () => postJsonOrThrow('/api/workforce/hr-assistant/data-access/new-heads/' + encodeURIComponent(id) + '/decline', {}), () => {
          closeRowWithToast(card, { title: 'Declined - won\'t be suggested again', type: 'success' });
          pageDataCache.dataAccess = null;
          loadDataAccessBadge();
        }, { toastFn: (msg) => showActionToast(msg, null, 'error') });
        return;
      }
      const tierBtn = e.target.closest('[data-tier]');
      if (tierBtn) card.querySelectorAll('[data-tier]').forEach((b) => b.setAttribute('aria-pressed', b === tierBtn ? 'true' : 'false'));
    });
  }
  // "+Add head" sheet - the dropdown is the SAME searchable-select
  // component as the Organization Chart search box/Field mapping's own
  // picker (a native <select>, auto-wrapped by the global enhancer in
  // workforce-ui-enhance.js) - per direct instruction, reused verbatim,
  // never a new widget. The <select> element itself stays in the DOM
  // permanently (already wrapped at page load); only its <option>s are
  // swapped per open - the enhancer's own per-select MutationObserver
  // keeps its popup list in sync with that automatically.
  function openAddHeadSheet() {
    if (!addHeadSheet) return;
    addHeadSheetBackdrop.hidden = false;
    addHeadSheet.hidden = false;
    void addHeadSheet.offsetHeight;
    addHeadSheetBackdrop.classList.add('open');
    addHeadSheet.classList.add('open');
    addHeadSelect.innerHTML = '<option value="">Loading…</option>';
    addHeadEmptyHint.hidden = true;
    fetch('/api/workforce/hr-assistant/data-access/addable-heads').then((res) => res.json()).then((r) => {
      const items = r.items || [];
      if (!items.length) {
        addHeadSelect.innerHTML = '';
        addHeadEmptyHint.hidden = false;
        return;
      }
      addHeadSelect.innerHTML = items.map((c) => '<option value="' + escapeHtml(String(c.colIndex)) + '" data-header="' + escapeHtml(c.header) + '">' + escapeHtml(c.header) + '</option>').join('');
    }).catch(() => {
      addHeadSelect.innerHTML = '';
      addHeadEmptyHint.hidden = false;
      addHeadEmptyHint.textContent = 'Could not load HR Master columns.';
    });
  }
  function closeAddHeadSheet() {
    if (!addHeadSheet) return;
    addHeadSheetBackdrop.classList.remove('open'); addHeadSheet.classList.remove('open');
    setTimeout(() => { addHeadSheetBackdrop.hidden = true; addHeadSheet.hidden = true; }, 320);
  }
  if (addHeadBtn) addHeadBtn.addEventListener('click', openAddHeadSheet);
  if (addHeadSheetCloseBtn) addHeadSheetCloseBtn.addEventListener('click', closeAddHeadSheet);
  if (addHeadCancelBtn) addHeadCancelBtn.addEventListener('click', closeAddHeadSheet);
  if (addHeadSheetBackdrop) addHeadSheetBackdrop.addEventListener('click', closeAddHeadSheet);
  if (addHeadSaveBtn) {
    addHeadSaveBtn.addEventListener('click', async () => {
      const option = addHeadSelect.options[addHeadSelect.selectedIndex];
      if (!option || !option.value) { showActionToast('Pick a column first.', null, 'error'); return; }
      const colIndex = option.value;
      const header = option.dataset.header || option.textContent;
      await runButtonAction(addHeadSaveBtn, () => postJsonOrThrow('/api/workforce/hr-assistant/data-access/heads', { colIndex, header, tier: 'personal' }), () => {
        closeAddHeadSheet();
        showActionToast('Added ✓');
        pageDataCache.dataAccess = null;
        loadDataAccessPage();
      }, { resetAfterSuccess: true, toastFn: (msg) => showActionToast(msg, null, 'error') });
    });
  }

  // PART B phase 3 (2026-11), direct instruction - "WhatsApp documents":
  // sends a small fixed test PDF to the owner's own registered WhatsApp
  // number (resolved server-side), never to anyone else. requestFn itself
  // throws on a send failure (not just a route-level error) so
  // runButtonAction's own standard spinner/tick/error styling applies to
  // a real send failure too, not only a 4xx/5xx - the SAME button
  // treatment every other Settings action button uses (Backup now, Sync
  // data now, ...), never a bespoke one. Double-tap is already blocked by
  // runButtonAction itself (ignores a click while .is-loading is set).
  // LIVE BUG FIX (2026-11) - the button previously had class="primary",
  // which matches NO CSS rule anywhere in this app (confirmed by reading
  // every stylesheet) - it rendered as a bare, unstyled native <button>,
  // and its spinner/tick never applied either, since that CSS is scoped
  // to .wf-convo-action-btn/.wf-ai-action-btn/.wf-rem-add-btn/
  // .wf-card-action-btn specifically (see wi-theme.css's own comment).
  // Fixed in the HTML (class="wf-ai-action-btn", the same class every
  // other standalone Settings action button already uses).
  window.__hrAssistantOpenWhatsappDocuments = function () {
    if (window.__hrAssistantClosePanel) window.__hrAssistantClosePanel(true);
    if (window.setView) window.setView('whatsappDocuments', { resetHistory: true });
  };
  // LIVE BUG FIX (2026-11) - this used to be ONE request awaiting the
  // whole gateway upload synchronously, which started failing live with a
  // browser-side "Failed to fetch" (something in the real network path
  // cut the connection before the server could respond, up to ~62s in).
  // Same fix as fullStoreBackupService's own background job: start the
  // job (near-instant response), then poll its status - the button's own
  // spinner/tick timing (below) is unaffected, since runButtonAction
  // treats "start + poll until done" as one requestFn exactly like it
  // already treated the single old request.
  // SPEED FIX (2026-11-23), direct instruction - "tap to sent in a few
  // seconds... on failure show the gateway's error in plain words within
  // ~15s, never spin forever." The v1 gateway's own send + status-confirm
  // normally finishes in a few seconds (see whatsappDocTestJob.js's own
  // bounded wait); polling tighter (500ms, was 1500ms) and capping the
  // ceiling at 15s (was ~2 minutes) matches both halves of that directly -
  // a real success shows almost immediately, and a real failure is never
  // hidden behind a near-two-minute wait.
  async function pollWhatsappDocTestJobUntilDone(jobId) {
    for (let i = 0; i < 30; i++) { // 15s ceiling at 500ms/poll
      const job = await fetch('/api/workforce/hr-assistant/whatsapp/send-test-document/status/' + encodeURIComponent(jobId)).then((res) => res.json());
      if (job.status === 'done') return job;
      if (job.status === 'failed') throw new Error(job.error || "Couldn't reach the WhatsApp gateway - try again.");
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    throw new Error('WhatsApp gateway didn\'t respond in time - try again.');
  }
  if (hrWhatsappSendTestDocBtn) {
    hrWhatsappSendTestDocBtn.addEventListener('click', async () => {
      await runButtonAction(hrWhatsappSendTestDocBtn, async () => {
        // Direct instruction - the server already translates a real send
        // failure into a short, plain-language reason (e.g. "Couldn't
        // reach the WhatsApp gateway - try again.") - never the raw
        // "fetch failed"/a Node error string. See
        // classifyWhatsAppNetworkError in whatsappService.js.
        const started = await postJsonOrThrow('/api/workforce/hr-assistant/whatsapp/send-test-document/start', {});
        return pollWhatsappDocTestJobUntilDone(started.jobId);
      }, async (job) => {
        // Clears any earlier failure text the instant a retry succeeds,
        // and holds the tick a little longer than runButtonAction's own
        // standard 550ms (direct instruction: "~2s" total) - this is the
        // ONE confirmation that a real external WhatsApp message actually
        // went out, worth a slightly more deliberate pause than an
        // ordinary settings save.
        if (hrWhatsappSendTestDocResult) {
          // Direct instruction - "report the measured tap -> sent ->
          // delivered times" - shown right on the button's own result
          // line so every real tap self-reports its own timing, not just
          // a one-off measurement.
          const t = job && job.result && job.result.timings;
          const statusLabel = job && job.result && job.result.deliveryStatus;
          hrWhatsappSendTestDocResult.textContent = t
            ? ('Sent in ' + (t.totalMs / 1000).toFixed(1) + 's' + (statusLabel ? ' - status: ' + statusLabel : ''))
            : '';
        }
        await new Promise((resolve) => setTimeout(resolve, 1450));
      }, {
        resetAfterSuccess: true,
        toastFn: (msg) => { if (hrWhatsappSendTestDocResult) hrWhatsappSendTestDocResult.textContent = msg; else showActionToast(msg, null, 'error'); }
      });
    });
  }

  // Letter settings (TASK 1c, 2026-11), direct instruction - Ref No.
  // format with a live preview + tap-to-insert chips, a code per letter
  // type, atomic per-company/type/FY counters with an owner Edit
  // override, and the Letter Register sheet link. A reference number is
  // assigned only when a letter is actually sent (server-side,
  // letterSettingsService.assignRefNo) - this page only ever PEEKS at the
  // next number, never consumes one.
  let letterSettingsState = { letterTypeLabels: {}, fy: '' };

  // Test employee picker (PART C item 3, 2026-11, direct instruction) -
  // who "Send test to me" sends as, shared by every letter type's own
  // Send-test button. Modeled on the existing single-select employee
  // picker (public/workforce.js's ipWhatsappEmployeeSearchInput/
  // ipWhatsappEmployeeSuggest) - same input/suggest-list/click-to-select
  // shape, server-filtered (not a client-side pre-fetched directory)
  // since each candidate also needs a live eligibility check.
  let letterTestEmployeeSelectedId = null;
  let letterTestEmployeeSelectedName = null;
  let letterTestEmployeeSearchToken = 0; // stale-response guard, same convention as createMailChipField's own directory fetch
  // ISSUE 2(a) (2026-11), direct instruction - a pick is now shown as a
  // removable CHIP (same .wf-mail-chip visual language as every other
  // employee/contact search in this app - createMailChipField in
  // workforce.js), not plain input text: the input hides while a chip is
  // shown, and the × button clears it and brings the input back, same
  // shape as Create Workflow's "Also send" To field.
  function renderLetterTestEmployeeChip() {
    if (!letterTestEmployeeChipInput || !letterTestEmployeeInput) return;
    const existing = letterTestEmployeeChipInput.querySelector('.wf-mail-chip');
    if (existing) existing.remove();
    if (!letterTestEmployeeSelectedId) {
      letterTestEmployeeInput.hidden = false;
      return;
    }
    letterTestEmployeeInput.hidden = true;
    const chip = document.createElement('span');
    chip.className = 'wf-mail-chip';
    chip.innerHTML = '<span>' + escapeHtml(letterTestEmployeeSelectedName || '') + '</span><button type="button" aria-label="Clear selected employee">×</button>';
    chip.querySelector('button').addEventListener('click', () => {
      letterTestEmployeeSelectedId = null;
      letterTestEmployeeSelectedName = null;
      letterTestEmployeeInput.value = '';
      renderLetterTestEmployeeChip();
      letterTestEmployeeInput.focus();
    });
    letterTestEmployeeChipInput.insertBefore(chip, letterTestEmployeeInput);
  }
  function selectLetterTestEmployee(emp) {
    letterTestEmployeeSelectedId = emp.employeeId;
    letterTestEmployeeSelectedName = emp.name;
    letterTestEmployeeInput.value = '';
    letterTestEmployeeSuggest.hidden = true;
    if (letterTestEmployeeErr) { letterTestEmployeeErr.textContent = ''; letterTestEmployeeErr.classList.add('hidden'); }
    renderLetterTestEmployeeChip();
  }
  function renderLetterTestEmployeeSuggest(results) {
    if (!letterTestEmployeeSuggest) return;
    letterTestEmployeeSuggest.innerHTML = '';
    if (!results.length) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = 'No matching employee found.';
      letterTestEmployeeSuggest.appendChild(li);
      letterTestEmployeeSuggest.hidden = false;
      letterTestEmployeeReposition();
      return;
    }
    results.forEach((emp) => {
      const li = document.createElement('li');
      const b = document.createElement('b');
      b.textContent = emp.name;
      li.appendChild(b);
      // Task 4(b) (2026-11), direct instruction - "name · code · company",
      // same shape as this app's OTHER employee search boxes (the
      // ipWhatsapp employee picker's own <b>name</b> + sub-line, public/
      // workforce.js). ISSUE 2(a) (2026-11) - the picker now only ever
      // receives ACTIVE candidates from the server, so the "ineligible"
      // sub-line reason left here covers a still-ACTIVE employee missing
      // a DOJ/company/company-code only, never a status mismatch.
      const sub = document.createElement('span');
      sub.className = 'wf-mail-suggest-sub';
      let subText = [emp.employeeId, emp.company].filter(Boolean).join(' · ');
      if (!emp.eligible) {
        li.style.opacity = '0.65';
        subText = subText ? (subText + ' · ⚠ ' + emp.reason) : ('⚠ ' + emp.reason);
      }
      sub.textContent = subText;
      li.appendChild(sub);
      // Item 7(a) (2026-11), direct instruction - same shared fix as every
      // other picker: without this, picking a suggestion blurs the input
      // first, and that blur/refocus cycle re-opens this very list right
      // after the click closes it.
      li.addEventListener('mousedown', (e) => e.preventDefault());
      li.addEventListener('click', () => selectLetterTestEmployee(emp));
      letterTestEmployeeSuggest.appendChild(li);
    });
    letterTestEmployeeSuggest.hidden = false;
    letterTestEmployeeReposition();
  }
  async function searchLetterTestEmployees(q) {
    const token = ++letterTestEmployeeSearchToken;
    let data;
    try {
      data = await fetch('/api/workforce/hr-assistant/letter-settings/employee-picker?q=' + encodeURIComponent(q)).then((r) => r.json());
    } catch (err) { return; }
    if (token !== letterTestEmployeeSearchToken) return; // the input changed again while this was in flight
    renderLetterTestEmployeeSuggest(data.results || []);
  }
  if (letterTestEmployeeInput) {
    letterTestEmployeeInput.addEventListener('input', () => {
      letterTestEmployeeSelectedId = null; letterTestEmployeeSelectedName = null; // typing again invalidates a prior pick, same convention as the existing ipWhatsapp picker
      const q = letterTestEmployeeInput.value.trim();
      if (!q) { letterTestEmployeeSuggest.hidden = true; return; }
      searchLetterTestEmployees(q);
    });
    letterTestEmployeeInput.addEventListener('focus', () => {
      if (letterTestEmployeeInput.value.trim()) searchLetterTestEmployees(letterTestEmployeeInput.value.trim());
    });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('#hrLetterTestEmployeeChipInput') && !e.target.closest('#hrLetterTestEmployeeSuggest')) {
        letterTestEmployeeSuggest.hidden = true;
      }
    });
  }
  // LIVE BUG FIX (2026-11), direct instruction, item 4 - this used to
  // pre-fill the picker with whoever "Send test to me" would default to,
  // the moment the page loaded (so it was never actually empty, and
  // sometimes silently picked someone like "Suman Kotal" the owner never
  // chose). Removed entirely, per direct instruction: the field now stays
  // EMPTY until the owner actively picks someone - see runSendTestLetter's
  // own "pick an employee first" guard below for what happens if they
  // try to send without picking.

  // Field mapping review (2026-11, direct instruction) - per Drive
  // template: SUBH proposes a source for every placeholder (via
  // GET /hr-assistant/letter-templates/:key/fields, which only ever
  // auto-proposes for a placeholder with no SAVED choice yet - a saved
  // owner choice is never overwritten), the owner reviews/edits, Save
  // persists it (shared by Letter settings, workflows and tasks - the
  // same mapping everywhere, since it's keyed by template, not by
  // caller). "Send test to me" opens this SAME sheet automatically when
  // no mapping is saved yet, and re-runs itself once Save succeeds.
  let fieldMappingState = { templateKey: null, autoSendTestBtn: null };
  // ISSUE 2(c) (2026-11), direct instruction - "Send test to me" now
  // opens a PDF PREVIEW first (openPdfPreviewSheet, defined further down
  // this file alongside Create Workflow's own "Preview a document" -
  // the SAME sheet/viewer, reused, never a second one), with an optional
  // "Email to me" inside it. Nothing is mailed and no Letter Register
  // row is touched until the owner explicitly taps that - a closed/
  // abandoned preview is a no-op. Test Ref No. stays TEST either way;
  // the real counter is never touched by this feature at all.
  // Item 4(a) (2026-11), direct instruction, live correction - the sheet's
  // title reads "<Letter type> - <Employee name>" (e.g. "Confirmation
  // Letter - Subhodeep Kundu Chowdhury") instead of the old generic "Test
  // letter preview" - letterLabel is the real display name already shown
  // on this template's own card (data-letter-label, set in
  // letterCodeRowHtml above), falling back to the raw template key on the
  // rare chance it's missing. Wrapping/never-overflowing is handled in CSS
  // (#hrWorkflowPreviewTitle, scoped to this one shared sheet).
  function openLetterTestPreview(previewResult, templateKey, letterLabel) {
    const title = (letterLabel || templateKey) + ' - ' + previewResult.employeeName;
    openPdfPreviewSheet({
      title,
      fetchPdf: () => Promise.resolve(previewResult),
      buildExtraHtml: () => (
        '<div class="wf-auto-hint" style="margin-top:10px">For ' + escapeHtml(previewResult.employeeName) + ' (' + escapeHtml(previewResult.employeeCode) + '), Ref No. ' + escapeHtml(previewResult.refNo) + '. Nothing has been sent yet.</div>' +
        '<button type="button" class="wf-ai-action-btn" data-action="email-test-letter" style="margin-top:10px">✉ Email to me</button>'
      ),
      onRendered: () => {
        const emailBtn = wfPreviewBody ? wfPreviewBody.querySelector('[data-action="email-test-letter"]') : null;
        if (!emailBtn) return;
        emailBtn.addEventListener('click', () => {
          runButtonAction(emailBtn, () => postJsonOrThrow('/api/workforce/hr-assistant/letter-settings/send-test-letter/email', {
            employeeId: previewResult.employeeCode, templateKey,
            refNo: previewResult.refNo, filename: previewResult.filename, pdfBase64: previewResult.pdfBase64
          }), (emailResult) => {
            showActionToast('Test letter sent to ' + emailResult.mailedTo + ' (Ref No. ' + previewResult.refNo + ')' + (emailResult.registerAppended ? '' : ' - register append failed, see server log'));
          }, { toastFn: (msg) => showActionToast(msg, null, 'error') });
        });
      }
    }).catch(() => {}); // error already rendered inline by openPdfPreviewSheet
  }
  async function runSendTestLetter(btn, templateKey, letterLabel) {
    // LIVE BUG FIX (2026-11), direct instruction, item 4 - with the
    // auto-default removed above, "Send test to me" must refuse up front
    // (never silently falling back to the server's own default employee)
    // when nobody has actually been picked.
    if (!letterTestEmployeeSelectedId) {
      showActionToast('Pick an employee first', null, 'error');
      return;
    }
    await runButtonAction(btn, () => postJsonOrThrow('/api/workforce/hr-assistant/letter-settings/send-test-letter', {
      templateKey, employeeId: letterTestEmployeeSelectedId || undefined
    }), (result) => {
      openLetterTestPreview(result, templateKey, letterLabel);
    }, {
      resetAfterSuccess: true,
      toastFn: (msg, err) => {
        if (err && err.code === 'no_mapping') { openFieldMappingSheet(templateKey, { autoSendTestBtn: btn, autoSendTestLabel: letterLabel }); return; }
        // PART C item 3 (2026-11, direct instruction) - "specific missing-
        // field messaging with a button to open Company Details."
        if (err && err.needsCompanyDetails) {
          showProToast({
            title: msg, type: 'error', undo: () => { if (window.__hrAssistantOpenCompanyDetails) window.__hrAssistantOpenCompanyDetails(); },
            actionLabel: 'Open Company Details'
          });
          return;
        }
        showActionToast(msg, null, 'error');
      }
    });
  }
  // Reuses wfMappingRowHtml/wfMappingSecondaryHtml/wfMappingData/
  // WF_MAPPING_SOURCE_LABELS - the SAME row-rendering code the Create
  // Workflow page's own field-mapping review already uses (defined
  // further down this file), rather than a second, parallel
  // implementation - keeps both surfaces behaviorally identical by
  // construction, not by convention.
  function readFieldMappingFromDom(container) {
    const mapping = {};
    container.querySelectorAll('[data-placeholder]').forEach((card) => {
      const placeholder = card.dataset.placeholder;
      const source = card.querySelector('[data-role="source"]').value;
      const entry = { source };
      if (source === 'hr_column') entry.column = card.querySelector('[data-role="column"]').value;
      else if (source === 'derived') entry.rule = card.querySelector('[data-role="rule"]').value;
      else if (source === 'company_field') entry.field = card.querySelector('[data-role="field"]').value;
      else if (source === 'fixed') entry.value = card.querySelector('[data-role="value"]').value;
      mapping[placeholder] = entry;
    });
    return mapping;
  }
  function closeFieldMappingSheet() {
    if (!fieldMappingSheetBackdrop || !fieldMappingSheet) return;
    fieldMappingSheetBackdrop.classList.remove('open');
    fieldMappingSheet.classList.remove('open');
    setTimeout(() => { fieldMappingSheetBackdrop.hidden = true; fieldMappingSheet.hidden = true; }, 320);
  }
  async function openFieldMappingSheet(templateKey, opts) {
    opts = opts || {};
    fieldMappingState = { templateKey, autoSendTestBtn: opts.autoSendTestBtn || null, autoSendTestLabel: opts.autoSendTestLabel || null };
    if (fieldMappingSheetTitle) fieldMappingSheetTitle.textContent = 'Review fields';
    if (fieldMappingSheetErr) { fieldMappingSheetErr.textContent = ''; fieldMappingSheetErr.classList.add('hidden'); }
    if (!fieldMappingSheetBackdrop || !fieldMappingSheet || !fieldMappingList) return;
    fieldMappingList.innerHTML = '<div class="wf-skeleton-list"><div class="wf-skeleton-row"></div><div class="wf-skeleton-row"></div></div>';
    fieldMappingSheetBackdrop.hidden = false;
    fieldMappingSheet.hidden = false;
    void fieldMappingSheet.offsetHeight;
    fieldMappingSheetBackdrop.classList.add('open');
    fieldMappingSheet.classList.add('open');
    function renderFields(data) {
      wfMappingData = { hrColumns: data.hrColumns || [], derivedRules: data.derivedRules || {}, companyFields: data.companyFields || {} };
      fieldMappingList.innerHTML = (data.placeholders || []).map((p) => wfMappingRowHtml(p, data.mapping[p] || { source: 'unknown' })).join('');
      fieldMappingList.querySelectorAll('[data-role="source"]').forEach((sel) => {
        sel.addEventListener('change', () => wfRerenderMappingSecondary(sel.closest('[data-placeholder]')));
      });
    }
    // Prefetched by loadLetterSettingsPage right after the Letter Settings
    // page itself loads - render instantly from cache when present, never
    // re-fetching (and never showing the skeleton at all) for a template
    // already warmed this way.
    const cachedFields = pageDataCache.letterFields.get(templateKey);
    if (cachedFields) { renderFields(cachedFields); return; }
    try {
      const data = await fetch('/api/workforce/hr-assistant/letter-templates/' + encodeURIComponent(templateKey) + '/fields').then((r) => r.json());
      if (data.error) throw new Error(data.error);
      pageDataCache.letterFields.set(templateKey, data);
      renderFields(data);
    } catch (err) {
      fieldMappingList.innerHTML = '<div class="wf-rem-empty">Could not load fields: ' + escapeHtml(err.message) + '</div>';
    }
  }
  if (fieldMappingSheetCloseBtn) fieldMappingSheetCloseBtn.addEventListener('click', closeFieldMappingSheet);
  if (fieldMappingSheetCancelBtn) fieldMappingSheetCancelBtn.addEventListener('click', closeFieldMappingSheet);
  if (fieldMappingSheetBackdrop) fieldMappingSheetBackdrop.addEventListener('click', closeFieldMappingSheet);
  if (fieldMappingSheetSaveBtn) {
    fieldMappingSheetSaveBtn.addEventListener('click', async () => {
      const mapping = readFieldMappingFromDom(fieldMappingList);
      const templateKey = fieldMappingState.templateKey;
      const autoSendTestBtn = fieldMappingState.autoSendTestBtn;
      const autoSendTestLabel = fieldMappingState.autoSendTestLabel;
      await runButtonAction(fieldMappingSheetSaveBtn, () => postJsonOrThrow('/api/workforce/hr-assistant/letter-templates/' + encodeURIComponent(templateKey) + '/fields', { mapping }), async () => {
        closeFieldMappingSheet();
        pageDataCache.letterSettings = null;
        pageDataCache.letterFields.delete(templateKey);
        loadLetterSettingsPage();
        // "after Save, continue the test" (direct instruction) - only
        // when this sheet was opened automatically by "Send test to me"
        // hitting the no-mapping dead end, never for a plain "Fields" open.
        if (autoSendTestBtn) await runSendTestLetter(autoSendTestBtn, templateKey, autoSendTestLabel);
      }, { resetAfterSuccess: true, toastFn: (msg) => { if (fieldMappingSheetErr) { fieldMappingSheetErr.textContent = msg; fieldMappingSheetErr.classList.remove('hidden'); } } });
    });
  }
  function letterRefFormatSamplePreview(format) {
    const types = Object.keys(letterSettingsState.letterTypeLabels || {});
    const firstType = types[0] || 'confirmation';
    const letterCode = (letterSettingsState.letterCodes && letterSettingsState.letterCodes[firstType]) || 'CONF';
    return (format || '')
      .split('{Company_Code}').join('ARPL')
      .split('{Letter_Code}').join(letterCode)
      .split('{FY}').join(letterSettingsState.fy || '2026-27')
      .split('{Serial}').join('0001');
  }
  function updateLetterRefFormatPreview() {
    if (!letterRefFormatPreview) return;
    const format = (letterRefFormatInput && letterRefFormatInput.value) || '';
    letterRefFormatPreview.textContent = format ? ('Example: ' + letterRefFormatSamplePreview(format)) : '';
  }
  // TASK 2 (2026-11), direct instruction - letter types follow the
  // templates automatically, never an Add/Delete here; each card shows
  // the display name (editable, next to the code) and its code as TEXT
  // with Edit buttons only - no always-visible Save button. Each Edit
  // reveals its own inline field + Save/Cancel (code unique/uppercase/
  // 2-6 letters, validated authoritatively server-side in
  // letterSettingsService.saveLetterCode/saveLetterDisplayName).
  function letterCodeRowHtml(letterType, label, code, fieldsStatus) {
    // "Send test letter to me" (2026-11, direct instruction) - every
    // template is a Drive one now (TASK 2, 2026-11).
    const sendTestBtn = '<button type="button" class="plain wf-card-action-btn" data-action="send-test-letter">Send test to me</button>';
    // Field mapping (2026-11, direct instruction) - "Fields" opens the
    // review/proposal sheet; the hint line shows live mapped/total counts
    // from the server's own fieldsStatus (same source the sheet itself
    // uses, so this can never disagree with what Save would persist).
    const fieldsBtn = '<button type="button" class="plain" data-action="open-field-mapping">Fields</button>';
    const fs = fieldsStatus || { mapped: 0, total: 0 };
    const fieldsText = fs.total === 0 ? 'no placeholders found' :
      (fs.mapped === fs.total ? fs.total + '/' + fs.total + ' mapped' : (fs.total - fs.mapped) + ' need your input');
    const fieldsHint = '<div class="wf-auto-hint" data-role="letter-fields-status">Fields: ' + escapeHtml(fieldsText) + '</div>';
    return '<div class="wf-auto-task-card" data-letter-type="' + escapeHtml(letterType) + '" data-letter-label="' + escapeHtml(label) + '">' +
      '<div class="wf-auto-task-head"><div style="flex:1;min-width:0">' +
      '<div class="wf-auto-task-subject" data-role="letter-name-display">' + escapeHtml(label) +
      ' <button type="button" class="plain" data-action="edit-letter-name" style="font-size:0.7rem;padding:2px 6px">Edit name</button></div>' +
      '<div data-role="letter-name-edit-wrap" style="margin-top:4px" hidden>' +
      '<label class="wf-rem-field"><input type="text" data-role="letter-name-input" value="' + escapeHtml(label || '') + '" /></label>' +
      '<div class="wf-auto-err hidden" data-role="letter-name-err" style="padding:0"></div>' +
      '<div class="wf-auto-actions" style="margin-top:4px">' +
      '<button type="button" class="plain wf-card-action-btn" data-action="save-letter-name">Save</button>' +
      '<button type="button" class="plain" data-action="cancel-letter-name">Cancel</button>' +
      '</div></div>' +
      '<div class="wf-auto-hint" data-role="letter-code-display">Code: ' + escapeHtml(code || '—') + '</div>' +
      fieldsHint +
      '<div data-role="letter-code-edit-wrap" style="margin-top:6px" hidden>' +
      '<label class="wf-rem-field"><input type="text" data-role="letter-code-input" value="' + escapeHtml(code || '') + '" maxlength="6" style="text-transform:uppercase" /></label>' +
      '<div class="wf-auto-err hidden" data-role="letter-code-err" style="padding:0"></div>' +
      '</div>' +
      '</div></div>' +
      '<div class="wf-auto-actions" data-role="letter-code-actions-view"><button type="button" class="plain" data-action="edit-letter-code">Edit code</button>' + fieldsBtn + sendTestBtn + '</div>' +
      '<div class="wf-auto-actions" data-role="letter-code-actions-edit" style="display:none">' +
      '<button type="button" class="plain wf-card-action-btn" data-action="save-letter-code">Save</button>' +
      '<button type="button" class="plain" data-action="cancel-letter-code">Cancel</button>' +
      '</div></div>';
  }
  // TASK 2 (2026-11), direct instruction - counters now key by LETTER
  // CODE, not by template (letterSettingsService's own counterKey), so
  // this renders ONE card per code - "<code> (<label1>, <label2>) · next
  // 0013" when 2+ templates share it, just "<label> · next 0013"
  // otherwise.
  function letterCounterRowHtml(item) {
    const labels = (item.templateKeys || []).map((k) => (letterSettingsState.letterTypeLabels && letterSettingsState.letterTypeLabels[k]) || k);
    const title = labels.length > 1 ? (item.code + ' (' + labels.join(', ') + ')') : (labels[0] || item.code);
    return '<div class="wf-auto-task-card" data-code="' + escapeHtml(item.code) + '" data-template-key="' + escapeHtml((item.templateKeys || [])[0] || '') + '">' +
      '<div class="wf-auto-task-head"><div style="flex:1;min-width:0">' +
      '<div class="wf-auto-task-subject">' + escapeHtml(title) + ' · next ' + escapeHtml(String(item.nextNumber).padStart(4, '0')) + '</div>' +
      '</div></div>' +
      '<div class="wf-auto-actions"><button type="button" class="plain" data-action="edit-counter">Edit</button></div></div>';
  }
  function renderLetterSettingsPage(data) {
    letterSettingsState = data;
    if (letterRefFormatInput) letterRefFormatInput.value = data.refFormat || '';
    updateLetterRefFormatPreview();
    if (letterRefFormatChips) {
      letterRefFormatChips.innerHTML = (data.placeholders || []).map((p) =>
        '<button type="button" class="plain" data-chip="' + escapeHtml(p) + '" style="font-size:0.74rem;padding:5px 10px;border-radius:999px;background:var(--wi-primary-50);color:var(--wi-primary-800);border:none;font-weight:700">' + escapeHtml(p) + '</button>'
      ).join('');
      letterRefFormatChips.querySelectorAll('[data-chip]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (!letterRefFormatInput) return;
          const chip = btn.dataset.chip;
          const start = letterRefFormatInput.selectionStart != null ? letterRefFormatInput.selectionStart : letterRefFormatInput.value.length;
          const end = letterRefFormatInput.selectionEnd != null ? letterRefFormatInput.selectionEnd : letterRefFormatInput.value.length;
          const val = letterRefFormatInput.value || '';
          letterRefFormatInput.value = val.slice(0, start) + chip + val.slice(end);
          letterRefFormatInput.focus();
          const pos = start + chip.length;
          letterRefFormatInput.setSelectionRange(pos, pos);
          updateLetterRefFormatPreview();
        });
      });
    }
    if (letterCodesList) {
      letterCodesList.innerHTML = (data.letterTypes || []).map((t) => letterCodeRowHtml(t, (data.letterTypeLabels || {})[t] || t, (data.letterCodes || {})[t], (data.fieldsStatus || {})[t])).join('');
      // .wf-auto-actions has its own explicit `display: flex` rule, which
      // (author stylesheet origin beats user-agent origin in the cascade)
      // overrides the native [hidden] attribute's default display:none -
      // those two toggle via inline style instead; the other two have no
      // such conflicting rule, so the plain attribute works for them.
      function setLetterCodeEditMode(card, editing) {
        card.querySelector('[data-role="letter-code-display"]').hidden = editing;
        card.querySelector('[data-role="letter-code-edit-wrap"]').hidden = !editing;
        card.querySelector('[data-role="letter-code-actions-view"]').style.display = editing ? 'none' : '';
        card.querySelector('[data-role="letter-code-actions-edit"]').style.display = editing ? '' : 'none';
      }
      letterCodesList.querySelectorAll('[data-action="edit-letter-code"]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const card = btn.closest('[data-letter-type]');
          setLetterCodeEditMode(card, true);
          const input = card.querySelector('[data-role="letter-code-input"]');
          if (input) { input.focus(); input.select(); }
        });
      });
      letterCodesList.querySelectorAll('[data-action="cancel-letter-code"]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const card = btn.closest('[data-letter-type]');
          const letterType = card.dataset.letterType;
          const input = card.querySelector('[data-role="letter-code-input"]');
          if (input) input.value = (letterSettingsState.letterCodes || {})[letterType] || '';
          const err = card.querySelector('[data-role="letter-code-err"]');
          if (err) { err.textContent = ''; err.classList.add('hidden'); }
          setLetterCodeEditMode(card, false);
        });
      });
      letterCodesList.querySelectorAll('[data-action="save-letter-code"]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const card = btn.closest('[data-letter-type]');
          const letterType = card.dataset.letterType;
          const input = card.querySelector('[data-role="letter-code-input"]');
          const code = (input ? input.value : '').trim().toUpperCase();
          const err = card.querySelector('[data-role="letter-code-err"]');
          if (!/^[A-Z]{2,6}$/.test(code)) {
            if (err) { err.textContent = 'Code must be 2-6 letters (A-Z).'; err.classList.remove('hidden'); }
            return;
          }
          if (err) { err.textContent = ''; err.classList.add('hidden'); }
          await runButtonAction(btn, () => postJsonOrThrow('/api/workforce/hr-assistant/letter-settings/letter-code', { letterType, code }), () => {
            showActionToast('Letter code saved');
            pageDataCache.letterSettings = null;
            loadLetterSettingsPage();
          }, { resetAfterSuccess: true, toastFn: (msg) => { if (err) { err.textContent = msg; err.classList.remove('hidden'); } } });
        });
      });
      letterCodesList.querySelectorAll('[data-action="send-test-letter"]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const card = btn.closest('[data-letter-type]');
          runSendTestLetter(btn, card.dataset.letterType, card.dataset.letterLabel);
        });
      });
      letterCodesList.querySelectorAll('[data-action="open-field-mapping"]').forEach((btn) => {
        btn.addEventListener('click', () => {
          // LIVE BUG FIX (2026-11), direct instruction - no busy-guard here
          // before meant a fast double-tap could fire two concurrent
          // fetches for the same template's fields.
          if (btn.disabled) return;
          btn.disabled = true;
          const card = btn.closest('[data-letter-type]');
          openFieldMappingSheet(card.dataset.letterType).finally(() => { btn.disabled = false; });
        });
      });
      // TASK 2 (2026-11), direct instruction - editable display name, same
      // view/edit toggle shape as the code above, its own independent
      // Edit/Save/Cancel.
      function setLetterNameEditMode(card, editing) {
        card.querySelector('[data-role="letter-name-display"]').hidden = editing;
        card.querySelector('[data-role="letter-name-edit-wrap"]').hidden = !editing;
      }
      letterCodesList.querySelectorAll('[data-action="edit-letter-name"]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const card = btn.closest('[data-letter-type]');
          setLetterNameEditMode(card, true);
          const input = card.querySelector('[data-role="letter-name-input"]');
          if (input) { input.focus(); input.select(); }
        });
      });
      letterCodesList.querySelectorAll('[data-action="cancel-letter-name"]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const card = btn.closest('[data-letter-type]');
          const letterType = card.dataset.letterType;
          const input = card.querySelector('[data-role="letter-name-input"]');
          if (input) input.value = (letterSettingsState.letterTypeLabels || {})[letterType] || '';
          const err = card.querySelector('[data-role="letter-name-err"]');
          if (err) { err.textContent = ''; err.classList.add('hidden'); }
          setLetterNameEditMode(card, false);
        });
      });
      letterCodesList.querySelectorAll('[data-action="save-letter-name"]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const card = btn.closest('[data-letter-type]');
          const letterType = card.dataset.letterType;
          const input = card.querySelector('[data-role="letter-name-input"]');
          const name = (input ? input.value : '').trim();
          const err = card.querySelector('[data-role="letter-name-err"]');
          if (!name) {
            if (err) { err.textContent = 'Name cannot be empty.'; err.classList.remove('hidden'); }
            return;
          }
          if (err) { err.textContent = ''; err.classList.add('hidden'); }
          await runButtonAction(btn, () => postJsonOrThrow('/api/workforce/hr-assistant/letter-settings/display-name', { letterType, name }), () => {
            showActionToast('Name saved');
            pageDataCache.letterSettings = null;
            loadLetterSettingsPage();
          }, { resetAfterSuccess: true, toastFn: (msg) => { if (err) { err.textContent = msg; err.classList.remove('hidden'); } } });
        });
      });
    }
    if (letterDuplicateCodeWarnings) {
      const warnings = data.duplicateCodeWarnings || [];
      letterDuplicateCodeWarnings.innerHTML = warnings.map((w) =>
        '<div class="wf-auto-err" style="margin:0 4px 8px;padding:8px 10px">Two templates use ' + escapeHtml(w.code) + ' - they share one serial (' + w.labels.map(escapeHtml).join(', ') + ').</div>'
      ).join('');
    }
    if (letterCountersList) {
      if (!(data.counters || []).length) letterCountersList.innerHTML = '<div class="wf-rem-empty">No letter types found yet.</div>';
      else {
        letterCountersList.innerHTML = data.counters.map(letterCounterRowHtml).join('');
        letterCountersList.querySelectorAll('[data-action="edit-counter"]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const card = btn.closest('[data-code]');
            openLetterCounterSheet({ code: card.dataset.code, letterType: card.dataset.templateKey });
          });
        });
      }
    }
    if (letterMissingTemplatesSection && letterMissingTemplatesList) {
      const missing = data.missingTemplateWorkflows || [];
      letterMissingTemplatesSection.hidden = !missing.length;
      if (missing.length) {
        letterMissingTemplatesList.innerHTML = missing.map((w) =>
          '<div class="wf-auto-task-card"><div class="wf-auto-task-head"><div style="flex:1;min-width:0">' +
          '<div class="wf-auto-task-subject">' + escapeHtml(w.subject || w.id) + '</div>' +
          '<div class="wf-auto-hint">Template missing - choose a Drive template. (' + w.fields.map((f) => escapeHtml(f.field)).join(', ') + ')</div>' +
          '</div></div></div>'
        ).join('');
      }
    }
    if (letterRegisterRow) {
      // TASK 4(a) (2026-11), direct instruction - the owner sets the
      // register by pasting the link of a Google Sheet they created
      // themselves in "SUBH Letter Templates" (so they own it and have
      // edit rights); when none is set yet, show "Set register sheet"
      // instead of the old dead "Not created yet" text.
      letterRegisterRow.innerHTML = data.registerLink && data.registerLink.url
        ? '<div class="wf-auto-task-card"><div class="wf-auto-task-head"><div style="flex:1;min-width:0"><div class="wf-auto-hint">Every sent letter is logged here automatically.</div></div></div><div class="wf-auto-actions"><a class="wf-ai-action-btn download" href="' + escapeHtml(data.registerLink.url) + '" target="_blank" rel="noopener"><span>Open Letter Register ↗</span></a></div></div>'
        : '<div class="wf-auto-task-card"><div class="wf-auto-task-head"><div style="flex:1;min-width:0">' +
          '<div class="wf-auto-hint">Paste the link of a Google Sheet you created yourself in "SUBH Letter Templates" - SUBH will write the header row and start logging every sent letter to it.</div>' +
          '<label class="wf-rem-field" style="margin-top:8px"><input type="text" data-role="letter-register-input" placeholder="https://docs.google.com/spreadsheets/d/…" autocomplete="off" /></label>' +
          '<div class="wf-auto-err hidden" data-role="letter-register-err" style="padding:0"></div>' +
          '</div></div>' +
          '<div class="wf-auto-actions"><button type="button" class="plain" data-action="set-letter-register">Set register sheet</button></div></div>';
      const setRegisterBtn = letterRegisterRow.querySelector('[data-action="set-letter-register"]');
      if (setRegisterBtn) {
        setRegisterBtn.addEventListener('click', async () => {
          const input = letterRegisterRow.querySelector('[data-role="letter-register-input"]');
          const err = letterRegisterRow.querySelector('[data-role="letter-register-err"]');
          const url = (input ? input.value : '').trim();
          if (!url) {
            if (err) { err.textContent = 'Paste the sheet link first.'; err.classList.remove('hidden'); }
            return;
          }
          if (err) { err.textContent = ''; err.classList.add('hidden'); }
          await runButtonAction(setRegisterBtn, () => postJsonOrThrow('/api/workforce/hr-assistant/letter-settings/register', { url }), () => {
            showActionToast('Letter Register sheet set');
            pageDataCache.letterSettings = null;
            loadLetterSettingsPage();
          }, { resetAfterSuccess: true, toastFn: (msg) => { if (err) { err.textContent = msg; err.classList.remove('hidden'); } } });
        });
      }
    }
  }
  async function loadLetterSettingsPage() {
    if (!letterCodesList) return;
    const cached = pageDataCache.letterSettings;
    if (cached) renderLetterSettingsPage(cached);
    else {
      letterCodesList.innerHTML = '<div class="wf-skeleton-list"><div class="wf-skeleton-row"></div><div class="wf-skeleton-row"></div></div>';
      if (letterCountersList) letterCountersList.innerHTML = '';
    }
    try {
      const data = await fetch('/api/workforce/hr-assistant/letter-settings').then((res) => res.json());
      pageDataCache.letterSettings = data;
      renderLetterSettingsPage(data);
      prefetchLetterTemplateFields(data.letterTypes || []);
    } catch (err) {
      if (!cached) letterCodesList.innerHTML = '<div class="wf-rem-empty">Could not load letter settings.</div>';
    }
  }
  // LIVE BUG FIX (2026-11), direct instruction - "Fields" used to only ever
  // start loading a template's placeholders/mapping once the owner tapped
  // it, so the sheet (already open-immediately-with-a-skeleton, see
  // openFieldMappingSheet below) sat on that skeleton for a full live Drive
  // round-trip every time. Fired once, right after the Letter Settings
  // page's own data resolves, for every current letter type not already
  // cached - a tap on "Fields" afterward then renders straight from cache,
  // instantly. Best-effort only: a failed prefetch just leaves that one
  // template to fall back to its own normal on-tap fetch, never surfaced
  // as an error here.
  function prefetchLetterTemplateFields(letterTypes) {
    letterTypes.forEach((templateKey) => {
      if (pageDataCache.letterFields.has(templateKey)) return;
      fetch('/api/workforce/hr-assistant/letter-templates/' + encodeURIComponent(templateKey) + '/fields')
        .then((r) => r.json())
        .then((data) => { if (!data.error) pageDataCache.letterFields.set(templateKey, data); })
        .catch(() => {});
    });
  }
  // TASK 4 (2026-11) - showLetterSettings() removed, same dead-code
  // reasoning as showSiteAliases above.
  // TASK 4 (2026-11), direct instruction - same move-out-of-the-panel
  // rewrite as __hrAssistantOpenSiteAliases above. LIVE BUG FIX (2026-11) -
  // closePanel(true): see that same function's own comment for why.
  window.__hrAssistantOpenLetterSettings = function () {
    if (window.__hrAssistantClosePanel) window.__hrAssistantClosePanel(true);
    if (window.setView) window.setView('letterSettings', { resetHistory: true });
    loadLetterSettingsPage();
  };

  // AI usage (2026-11, direct instruction) - read-only: today/this week/
  // this month totals (live vs. tests) + a by-feature breakdown, from
  // GET /hr-assistant/ai-usage (src/aiAssistant/aiUsageLog.js).
  let activeAiUsageRange = 'today';
  let aiUsageSummaryCache = null;
  function renderAiUsageRange(summary, range) {
    const r = (summary && summary[range]) || { liveUsd: 0, testUsd: 0, totalUsd: 0, byFeature: [] };
    if (aiUsageLiveTotal) aiUsageLiveTotal.textContent = '$' + r.liveUsd.toFixed(2);
    if (aiUsageTestTotal) aiUsageTestTotal.textContent = '$' + r.testUsd.toFixed(2);
    if (aiUsageGrandTotal) aiUsageGrandTotal.textContent = '$' + r.totalUsd.toFixed(2);
    if (!aiUsageFeatureList) return;
    if (!r.byFeature.length) {
      aiUsageFeatureList.innerHTML = '<div class="wf-rem-empty">No AI calls recorded for this period.</div>';
      return;
    }
    aiUsageFeatureList.innerHTML = r.byFeature.map((f) => (
      '<div class="wf-rem-item" style="display:flex;align-items:center;justify-content:space-between;padding:10px 12px">' +
        '<span>' + escapeHtml(f.feature) + '</span>' +
        '<span style="display:flex;gap:10px;align-items:center">' +
          '<span class="wf-auto-hint" style="margin:0">' + f.calls + ' call' + (f.calls === 1 ? '' : 's') + '</span>' +
          '<strong>$' + f.usd.toFixed(2) + '</strong>' +
        '</span>' +
      '</div>'
    )).join('');
  }
  async function loadAiUsagePage() {
    if (!aiUsageFeatureList) return;
    if (!aiUsageSummaryCache) aiUsageSummaryCache = readPersistedCache('ai-usage');
    if (aiUsageSummaryCache) renderAiUsageRange(aiUsageSummaryCache, activeAiUsageRange);
    else aiUsageFeatureList.innerHTML = '<div class="wf-skeleton-list"><div class="wf-skeleton-row"></div><div class="wf-skeleton-row"></div></div>';
    try {
      const summary = await fetch('/api/workforce/hr-assistant/ai-usage').then((res) => res.json());
      // The route's own timeout/error fallback is valid JSON with
      // stale:true - a real refresh, never thrown here, so it must not
      // overwrite a GOOD persisted cache with an all-zero one.
      if (summary && summary.stale && aiUsageSummaryCache) { renderAiUsageRange(aiUsageSummaryCache, activeAiUsageRange); return; }
      aiUsageSummaryCache = summary;
      if (!summary || !summary.stale) writePersistedCache('ai-usage', summary);
      renderAiUsageRange(summary, activeAiUsageRange);
    } catch (err) {
      if (!aiUsageSummaryCache) aiUsageFeatureList.innerHTML = '<div class="wf-rem-empty">Could not load AI usage.</div>';
    }
  }
  // TASK 2 (2026-11) - "This year" lives in its OWN row/container (a
  // plain flex row can't wrap a 4th chip onto its own line), so picking
  // a chip in either row must un-press the other row's chip too - one
  // shared handler bound to both containers, never two separate
  // "selected range" states.
  function onAiUsageChipClick(e) {
    const chip = e.target.closest('.wf-rem-chip');
    if (!chip) return;
    activeAiUsageRange = chip.dataset.range;
    [aiUsageChips, aiUsageChipsYear].forEach((container) => {
      if (!container) return;
      container.querySelectorAll('.wf-rem-chip').forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
    });
    if (aiUsageSummaryCache) renderAiUsageRange(aiUsageSummaryCache, activeAiUsageRange);
  }
  if (aiUsageChips) aiUsageChips.addEventListener('click', onAiUsageChipClick);
  if (aiUsageChipsYear) aiUsageChipsYear.addEventListener('click', onAiUsageChipClick);
  // TASK 4 (2026-11) - showAiUsage() removed, same dead-code reasoning as
  // showSiteAliases above.
  // TASK 4 (2026-11), direct instruction - same move-out-of-the-panel
  // rewrite as __hrAssistantOpenSiteAliases above. LIVE BUG FIX (2026-11) -
  // closePanel(true): see that same function's own comment for why.
  window.__hrAssistantOpenAiUsage = function () {
    if (window.__hrAssistantClosePanel) window.__hrAssistantClosePanel(true);
    if (window.setView) window.setView('aiUsage', { resetHistory: true });
    loadAiUsagePage();
  };

  // Data & backups (item 4, 2026-11), direct instruction - Backup now
  // (reuses the SAME ad-hoc job the owner-only diag route already
  // starts/polls - nothing duplicated), recent backups, Restore from
  // backup (preview -> confirm, additive-only).
  function renderBackupDailyStatus(dailyState) {
    if (!backupDailyStatus) return;
    if (!dailyState) { backupDailyStatus.textContent = ''; return; }
    if (dailyState.status === 'done' && dailyState.result) {
      const when = new Date(dailyState.result.exportedAt || dailyState.date).toLocaleString();
      backupDailyStatus.innerHTML = '✓ Last successful backup: ' + escapeHtml(when) + ' · ' + (dailyState.result.totalKeys || 0) + ' keys';
    } else if (dailyState.status === 'failed_final') {
      const attempts = dailyState.attempts || [];
      const lastErr = attempts.length ? attempts[attempts.length - 1].error : null;
      backupDailyStatus.innerHTML = '⚠ Last night\'s backup didn\'t complete (' + attempts.length + ' attempt(s)' + (lastErr ? ', last error: ' + escapeHtml(lastErr) : '') + ').';
    } else {
      backupDailyStatus.textContent = '';
    }
  }
  function backupRowHtml(b) {
    const when = b.createdAt ? new Date(b.createdAt).toLocaleString() : '—';
    const sub = (b.totalKeys || 0) + ' keys' + (b.skippedCount ? ', ' + b.skippedCount + ' skipped' : '');
    return '<div class="wf-auto-task-card" data-file-id="' + escapeHtml(b.fileId) + '">' +
      '<div class="wf-auto-task-head"><div style="flex:1;min-width:0">' +
      '<div class="wf-auto-task-subject">' + escapeHtml(when) + '</div>' +
      '<div class="wf-auto-hint">' + escapeHtml(sub) + '</div>' +
      '</div></div>' +
      '<div class="wf-auto-actions">' +
      '<a class="plain" href="' + escapeHtml(b.driveLink || '#') + '" target="_blank" rel="noopener">Open</a>' +
      '<button type="button" class="plain" data-action="restore-backup">Restore</button>' +
      '</div></div>';
  }
  function renderBackupRecentList(recent) {
    if (!backupRecentList) return;
    if (!recent || !recent.length) { backupRecentList.innerHTML = '<div class="wf-rem-empty">No backups yet.</div>'; return; }
    backupRecentList.innerHTML = recent.map(backupRowHtml).join('');
    backupRecentList.querySelectorAll('[data-action="restore-backup"]').forEach((btn) => {
      btn.addEventListener('click', () => openBackupRestoreSheet(btn.closest('[data-file-id]').dataset.fileId));
    });
  }
  // System health card (2026-11, direct instruction) - a tiny, independent
  // fetch (never blocks or is blocked by the backups list above) of
  // whatever systemHealthMonitor.js's own once-a-minute sampler last
  // recorded. "—" placeholders stay as-is if the server has no sample
  // yet (e.g. the scheduler process hasn't started, or under a minute
  // since it did) rather than showing a misleading zero.
  function msLabel(ms) { return typeof ms === 'number' ? Math.round(ms) + 'ms' : '—'; }
  function uptimeLabel(sec) {
    if (typeof sec !== 'number') return '—';
    const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
    if (d > 0) return d + 'd ' + h + 'h';
    if (h > 0) return h + 'h ' + m + 'm';
    return m + 'm';
  }
  // Job-heartbeat + process-start rendering (2026-11, direct instruction) -
  // "show processStart and jobHeartbeats on the System health card, I can
  // only check on my phone." Both come back on the same system-health
  // response the metrics above already use - see GET
  // /hr-assistant/system-health (src/workforceRoutes.js).
  // UI fix (2026-11) - extracted so the new "Maintenance jobs" summary
  // card (renderMaintenanceJobsSummary below) counts failing jobs with
  // the EXACT same predicate the per-job row already uses, rather than a
  // second hand-copied version that could drift from it.
  function isJobFailing(h) {
    return Boolean(h.lastError) && (!h.lastSuccessAt || (h.lastEndAt && h.lastEndAt > h.lastSuccessAt));
  }
  function jobHeartbeatRowHtml(h) {
    const failing = isJobFailing(h);
    const successLine = h.lastSuccessAt ? ('Last success ' + actionNeededAgeLabel(Date.now() - h.lastSuccessAt) + ' ago') : 'Never succeeded yet';
    const errorLine = failing ? ('<div class="wf-auto-hint" style="color:var(--wf-danger,#c0392b)">' + escapeHtml(h.lastError) + '</div>') : '';
    return '<div class="wf-auto-task-card">' +
      '<div class="wf-auto-task-head"><div style="flex:1;min-width:0">' +
      '<div class="wf-auto-task-subject">' + escapeHtml(h.name) + '</div>' +
      '<div class="wf-auto-hint">' + escapeHtml(successLine) + (h.consecutiveFailures ? (' · ' + h.consecutiveFailures + ' failure(s) in a row') : '') + '</div>' +
      errorLine +
      '</div></div></div>';
  }
  function renderJobHeartbeatsList(jobHeartbeats) {
    if (!jobHeartbeatsList) return;
    if (!jobHeartbeats || !jobHeartbeats.length) { jobHeartbeatsList.innerHTML = '<div class="wf-rem-empty">No sample yet.</div>'; return; }
    jobHeartbeatsList.innerHTML = jobHeartbeats.map(jobHeartbeatRowHtml).join('');
  }
  // UI fix (2026-11), direct instruction - compact summary-card helpers
  // for the Data & Backups page. Read-only sheets, so no fetch-on-open is
  // needed - they just reveal content the page already fetched and
  // rendered into the (now relocated, same ids) elements inside them.
  function openReadOnlySheet(backdrop, sheet) {
    if (!sheet) return;
    if (backdrop) backdrop.hidden = false;
    sheet.hidden = false;
    requestAnimationFrame(() => { if (backdrop) backdrop.classList.add('open'); sheet.classList.add('open'); });
  }
  function closeReadOnlySheet(backdrop, sheet) {
    if (backdrop) backdrop.classList.remove('open');
    if (sheet) sheet.classList.remove('open');
    setTimeout(() => { if (backdrop) backdrop.hidden = true; if (sheet) sheet.hidden = true; }, 280);
  }
  // Red/amber summary visible without opening the card, per direct
  // instruction - a plain inline color (same tokens .wf-rem-pill.high/
  // .wf-comms-stale-banner already use elsewhere), cleared back to the
  // default ink color for the "nothing wrong" case.
  function setCardSubTone(el, tone) {
    if (!el) return;
    el.style.color = tone === 'danger' ? 'var(--wi-red-700)' : tone === 'warn' ? 'var(--wi-yellow-700)' : '';
  }
  function renderProcessRestartsSummary(processStart) {
    if (!processRestartsSub) return;
    if (!processStart || !processStart.last) { processRestartsSub.textContent = 'No sample yet.'; setCardSubTone(processRestartsSub, null); return; }
    const startsToday = typeof processStart.startsToday === 'number' ? processStart.startsToday : null;
    const age = actionNeededAgeLabel(Date.now() - processStart.last.ts);
    processRestartsSub.textContent = 'Started ' + age + ' ago' + (startsToday !== null ? (' · ' + startsToday + ' restart' + (startsToday === 1 ? '' : 's') + ' today') : '');
    setCardSubTone(processRestartsSub, null);
  }
  // Incoming pipeline (2026-11), direct instruction - "OK" / "STUCK at
  // <stage>", a NEW aggregate derived server-side (see
  // systemHealthMonitor.js's own getIncomingPipelineStatus) from existing
  // signals (gateway connection, poll-loop heartbeat, reply-pipeline-
  // stuck check) - this just renders whatever that already decided.
  function renderIncomingPipelineSummary(incomingPipeline) {
    if (!incomingPipelineSub) return;
    if (!incomingPipeline || incomingPipeline.ok === null || incomingPipeline.ok === undefined) {
      incomingPipelineSub.textContent = 'No sample yet.'; setCardSubTone(incomingPipelineSub, null); return;
    }
    if (incomingPipeline.ok) { incomingPipelineSub.textContent = 'OK'; setCardSubTone(incomingPipelineSub, null); return; }
    incomingPipelineSub.textContent = 'STUCK at ' + incomingPipeline.stage;
    setCardSubTone(incomingPipelineSub, 'danger');
  }
  // UI fix (2026-12), direct instruction, item 4 - gateway status pill.
  // severity comes straight from the server (systemHealthMonitor.js's
  // getGatewayPillStatus - see that function's own comment for the
  // green/amber/red band definitions); this only ever renders what it's
  // given, never re-derives anything client-side.
  function gatewayStatusDetailText(status) {
    if (!status || !status.severity) return 'No health check has run yet.';
    if (status.severity === 'green') {
      return status.recentlyRecovered
        ? '✅ Recovered - the WhatsApp gateway is healthy again.' + (status.recoveredAt ? (' (' + actionNeededAgeLabel(Date.now() - status.recoveredAt) + ' ago)') : '')
        : 'The WhatsApp gateway is healthy.';
    }
    const lines = [(status.severity === 'red' ? '🔴 WhatsApp gateway problem' : '🟡 WhatsApp gateway degraded') + (status.note ? ': ' + status.note : '.')];
    if (status.sinceMs) lines.push('Ongoing for ' + actionNeededAgeLabel(Date.now() - status.sinceMs) + '.');
    if (status.severity === 'red') lines.push('An alert (WhatsApp + email) has been sent - it will send a "Recovered" message once this clears.');
    return lines.join('\n');
  }
  // UI fix (2026-12), direct instruction - moved from a bare icon-row dot
  // to a labeled pill (dot + "Connected"/"Reconnecting"/"Disconnected",
  // tinted green/amber/red via the shared .wf-dlog-pill classes), with a
  // grey "since <date, time>" note alongside once not connected. Same
  // severity values the pill always had (green/amber/red/null) - only
  // what's rendered from them changed, never the data itself.
  const GATEWAY_STATUS_LABEL = { green: 'Connected', amber: 'Reconnecting', red: 'Disconnected' };
  function renderGatewayStatusPill(status) {
    const severity = (status && status.severity) || null;
    if (gatewayStatusPill) {
      gatewayStatusPill.classList.remove('green', 'amber', 'red');
      if (severity) gatewayStatusPill.classList.add(severity);
    }
    // LIVE INCIDENT fix (2026-12, "flow-health alert") - the gateway
    // itself is genuinely connected here (only message flow has gone
    // silent) - "Reconnecting" would be actively misleading for this
    // specific amber case, so it gets its own exact label instead.
    if (gatewayStatusLabel) {
      gatewayStatusLabel.textContent = (severity === 'amber' && status && Number.isFinite(status.flowSilenceMinutes))
        ? ('Connected · no messages for ' + status.flowSilenceMinutes + ' min')
        : (severity && GATEWAY_STATUS_LABEL[severity]) || 'Connected';
    }
    if (gatewayStatusSince) {
      if (severity && severity !== 'green' && status.sinceMs) {
        gatewayStatusSince.textContent = 'since ' + attnDateTime(status.sinceMs);
        gatewayStatusSince.hidden = false;
      } else {
        gatewayStatusSince.hidden = true;
      }
    }
    if (gatewayStatusDetail) gatewayStatusDetail.textContent = gatewayStatusDetailText(status);
  }
  function renderMaintenanceJobsSummary(jobHeartbeats) {
    if (!maintenanceJobsSub) return;
    if (!jobHeartbeats || !jobHeartbeats.length) { maintenanceJobsSub.textContent = 'No sample yet.'; setCardSubTone(maintenanceJobsSub, null); return; }
    const failingCount = jobHeartbeats.filter(isJobFailing).length;
    if (failingCount === 0) {
      maintenanceJobsSub.textContent = jobHeartbeats.length + ' job' + (jobHeartbeats.length === 1 ? '' : 's') + ' OK';
      setCardSubTone(maintenanceJobsSub, null);
      return;
    }
    maintenanceJobsSub.textContent = failingCount + ' job' + (failingCount === 1 ? '' : 's') + ' failing';
    setCardSubTone(maintenanceJobsSub, 'danger');
  }
  if (processRestartsCard) processRestartsCard.addEventListener('click', () => openReadOnlySheet(processRestartsBackdrop, processRestartsSheet));
  if (processRestartsCloseBtn) processRestartsCloseBtn.addEventListener('click', () => closeReadOnlySheet(processRestartsBackdrop, processRestartsSheet));
  if (processRestartsBackdrop) processRestartsBackdrop.addEventListener('click', () => closeReadOnlySheet(processRestartsBackdrop, processRestartsSheet));
  if (incomingPipelineCard) incomingPipelineCard.addEventListener('click', () => openReadOnlySheet(incomingPipelineBackdrop, incomingPipelineSheet));
  if (incomingPipelineCloseBtn) incomingPipelineCloseBtn.addEventListener('click', () => closeReadOnlySheet(incomingPipelineBackdrop, incomingPipelineSheet));
  if (incomingPipelineBackdrop) incomingPipelineBackdrop.addEventListener('click', () => closeReadOnlySheet(incomingPipelineBackdrop, incomingPipelineSheet));
  if (gatewayDiagCard) gatewayDiagCard.addEventListener('click', () => openReadOnlySheet(gatewayDiagBackdrop, gatewayDiagSheet));
  if (gatewayDiagCloseBtn) gatewayDiagCloseBtn.addEventListener('click', () => closeReadOnlySheet(gatewayDiagBackdrop, gatewayDiagSheet));
  if (gatewayDiagBackdrop) gatewayDiagBackdrop.addEventListener('click', () => closeReadOnlySheet(gatewayDiagBackdrop, gatewayDiagSheet));
  if (gatewayStatusPill) gatewayStatusPill.addEventListener('click', () => openReadOnlySheet(gatewayStatusBackdrop, gatewayStatusSheet));
  if (gatewayStatusCloseBtn) gatewayStatusCloseBtn.addEventListener('click', () => closeReadOnlySheet(gatewayStatusBackdrop, gatewayStatusSheet));
  if (gatewayStatusBackdrop) gatewayStatusBackdrop.addEventListener('click', () => closeReadOnlySheet(gatewayStatusBackdrop, gatewayStatusSheet));
  if (maintenanceJobsCard) maintenanceJobsCard.addEventListener('click', () => openReadOnlySheet(maintenanceJobsBackdrop, maintenanceJobsSheet));
  if (maintenanceJobsCloseBtn) maintenanceJobsCloseBtn.addEventListener('click', () => closeReadOnlySheet(maintenanceJobsBackdrop, maintenanceJobsSheet));
  if (maintenanceJobsBackdrop) maintenanceJobsBackdrop.addEventListener('click', () => closeReadOnlySheet(maintenanceJobsBackdrop, maintenanceJobsSheet));
  // Alerts history overhaul (2026-12), commit 6, direct instruction - "N
  // active alert(s)" line + the Data & backups tile badge are rendered
  // from the SAME small summary object, fed from two different places:
  // loadSystemHealthCard's own already-fetched payload (the card is open)
  // and the standalone summary fetch below (the SUBH Settings tile list,
  // where the Data & backups page itself was never opened). The full
  // entry list (the side sheet) is only ever fetched when the sheet is
  // actually opened - same "never load heavy data the owner hasn't asked
  // to see yet" discipline as every other detail sheet on this page.
  function alertsWhen(ts) {
    return ts ? new Date(ts).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '—';
  }
  function alertsDuration(ms) {
    const mins = Math.max(1, Math.round(ms / 60000));
    if (mins < 60) return mins + ' min';
    const hours = Math.floor(mins / 60);
    const remMins = mins % 60;
    return hours + 'h' + (remMins ? ' ' + remMins + ' min' : '');
  }
  function renderAlertsSummary(summary) {
    const activeCount = (summary && summary.activeCount) || 0;
    const thisWeekCount = (summary && summary.thisWeekCount) || 0;
    setCountBadge(dataBackupsAlertsBadgeEl, activeCount);
    if (alertsHistoryWeekBadgeEl) alertsHistoryWeekBadgeEl.textContent = thisWeekCount + ' this week';
    if (!alertsActiveLineEl) return;
    if (activeCount > 0 && summary.primaryActive) {
      alertsActiveLineEl.hidden = false;
      alertsActiveLineEl.className = 'wf-alerts-active-line ' + (summary.primaryActive.side === 'both' ? 'red' : 'amber');
      alertsActiveLineEl.textContent = activeCount + ' active alert' + (activeCount > 1 ? 's' : '') + ': ' + summary.primaryActive.label + ' since ' + alertsWhen(summary.primaryActive.startedAt);
    } else {
      alertsActiveLineEl.hidden = true;
    }
  }
  async function loadAlertsSummaryStandalone() {
    try {
      const r = await fetch('/api/workforce/hr-assistant/system-health-alerts-summary').then((res) => res.json());
      renderAlertsSummary(r);
    } catch (err) { /* best effort */ }
  }
  window.__hrAssistantRefreshAlertsBadge = loadAlertsSummaryStandalone;
  let alertsHistoryCache = null;
  let alertsHistoryFilter = 'all';
  function renderAlertsEntry(e) {
    const isActive = !e.endedAt;
    const severityClass = e.side === 'both' ? 'red' : 'amber';
    const timeText = isActive ? ('Since ' + alertsWhen(e.startedAt)) : (alertsWhen(e.startedAt) + ' → ' + alertsWhen(e.endedAt));
    const durationMs = (isActive ? Date.now() : e.endedAt) - e.startedAt;
    const durationText = alertsDuration(durationMs) + (isActive ? ' so far' : '');
    return '<div class="wf-alerts-entry">' +
      '<div class="wf-alerts-entry-top"><span class="wf-alerts-dot ' + severityClass + '"></span><span class="wf-alerts-entry-label">' + escapeHtml(e.label || e.checkKey || 'Alert') + '</span></div>' +
      '<div class="wf-alerts-entry-time">' + timeText + '</div>' +
      '<div class="wf-alerts-entry-tags">' +
        '<span class="wf-alerts-tag who">Me</span>' +
        (e.sentToIt ? '<span class="wf-alerts-tag who">IT</span>' : '') +
        '<span class="wf-alerts-tag ' + (isActive ? 'status-active' : 'status-recovered') + '">' + (isActive ? 'Still active' : 'Recovered') + '</span>' +
        '<span class="wf-alerts-tag duration">' + durationText + '</span>' +
      '</div>' +
    '</div>';
  }
  function renderAlertsHistoryList() {
    if (!alertsHistoryListEl) return;
    const list = (alertsHistoryCache || []).filter((e) => {
      if (alertsHistoryFilter === 'active') return !e.endedAt;
      if (alertsHistoryFilter === 'it') return Boolean(e.sentToIt);
      return true;
    });
    if (!list.length) {
      alertsHistoryListEl.innerHTML = '<div class="wf-alerts-empty">' + (alertsHistoryFilter !== 'all' ? 'No alerts match this filter.' : 'No alerts yet — good sign.') + '</div>';
      return;
    }
    alertsHistoryListEl.innerHTML = '<div class="wf-rem-list">' + list.map(renderAlertsEntry).join('') + '</div>';
  }
  function setAlertsHistoryFilter(f) {
    alertsHistoryFilter = f;
    if (alertsHistoryChipsEl) Array.from(alertsHistoryChipsEl.querySelectorAll('.wf-alerts-chip')).forEach((b) => b.classList.toggle('on', b.dataset.filter === f));
    renderAlertsHistoryList();
  }
  if (alertsHistoryChipsEl) alertsHistoryChipsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.wf-alerts-chip');
    if (btn) setAlertsHistoryFilter(btn.dataset.filter);
  });
  async function openAlertsHistorySheet() {
    openReadOnlySheet(alertsHistoryBackdropEl, alertsHistorySheetEl);
    if (alertsHistoryListEl) alertsHistoryListEl.innerHTML = '<div class="loading"><div class="spinner"></div></div>';
    try {
      const r = await fetch('/api/workforce/hr-assistant/system-health-alerts-history').then((res) => res.json());
      alertsHistoryCache = r.items || [];
      renderAlertsHistoryList();
    } catch (err) {
      if (alertsHistoryListEl) alertsHistoryListEl.innerHTML = '<div class="wf-alerts-empty">Could not load alerts history.</div>';
    }
  }
  if (alertsHistoryBtnEl) alertsHistoryBtnEl.addEventListener('click', openAlertsHistorySheet);
  if (alertsHistoryCloseBtnEl) alertsHistoryCloseBtnEl.addEventListener('click', () => closeReadOnlySheet(alertsHistoryBackdropEl, alertsHistorySheetEl));
  if (alertsHistoryBackdropEl) alertsHistoryBackdropEl.addEventListener('click', () => closeReadOnlySheet(alertsHistoryBackdropEl, alertsHistorySheetEl));
  function renderProcessStart(processStart) {
    if (healthRestartsEl) healthRestartsEl.textContent = (processStart && typeof processStart.startsToday === 'number') ? String(processStart.startsToday) : '—';
    if (!healthProcessLineEl) return;
    if (!processStart || !processStart.last) { healthProcessLineEl.textContent = ''; return; }
    const last = processStart.last;
    let line = 'Process started ' + actionNeededAgeLabel(Date.now() - last.ts) + ' ago' + (last.commitId ? (', commit ' + last.commitId) : '');
    if (last.previousShutdownReason) line += ' — previous stop: ' + last.previousShutdownReason;
    // CRASH LOOP (2026-11-23), direct instruction - when NO catchable exit
    // reason was recorded at all (an uncatchable SIGKILL - no exception/
    // signal handler could have fired), this is the one remaining clue:
    // what the process was last doing, shortly before it stopped existing.
    else if (last.lastActivityBeforeThisStart) {
      const a = last.lastActivityBeforeThisStart;
      line += ' — no catchable exit reason recorded (likely SIGKILL) — last activity: ' + a.label + ' (' + Math.round(a.msBeforeThisStart / 1000) + 's before this start)';
    }
    healthProcessLineEl.textContent = line;
  }
  // CRASH LOOP (2026-11-23), direct instruction - "show the last 5
  // restarts with time, reason and uptime-before-death... a SIGTERM with
  // no error = the host killed it - say so plainly."
  function shutdownEntryLine(entry) {
    const when = actionNeededAgeLabel(Date.now() - entry.at) + ' ago';
    const aliveFor = typeof entry.uptimeMs === 'number' ? msLabel(entry.uptimeMs) : '—';
    const mem = entry.memory ? (entry.memory.rssMb + ' MB RSS / ' + entry.memory.heapUsedMb + ' MB heap') : '—';
    const plain = entry.kind === 'signal'
      ? 'Host-initiated stop, no application error (deploy/restart/health check/memory limit)'
      : entry.reason;
    return when + ' — ' + plain + ' — was up ' + aliveFor + ' — ' + mem;
  }
  function renderRecentShutdowns(recentShutdowns) {
    if (!healthRecentShutdownsEl) return;
    if (!recentShutdowns || !recentShutdowns.length) { healthRecentShutdownsEl.textContent = ''; return; }
    healthRecentShutdownsEl.textContent = 'Recent restarts:\n' + recentShutdowns.map(shutdownEntryLine).join('\n');
  }
  // LIVE INCIDENT (2026-11-24), direct instruction - "log, per skipped
  // incoming message, the reason (masked number + reason) so it's
  // visible on the System health card" - no server log access, so this
  // is the one place to actually see why a message never got a reply.
  function renderRecentPollSkips(recentPollSkips) {
    if (!healthPollSkipsEl) return;
    if (!recentPollSkips || !recentPollSkips.length) { healthPollSkipsEl.textContent = ''; return; }
    const lines = recentPollSkips.map((s) => ageLabelOrDash(s.at) + ' — ' + s.contact + ' — ' + s.reason + (s.detail ? ' (' + s.detail + ')' : ''));
    healthPollSkipsEl.textContent = 'Recent skipped incoming messages:\n' + lines.join('\n');
  }
  // HARDENING (2026-11-25, direct instruction), Part B item 4c - "count
  // our KV commands per minute and measure latency per command type."
  function renderKvCommandStats(kvCommandStats) {
    if (!healthKvCommandsEl) return;
    if (!kvCommandStats || !kvCommandStats.length) { healthKvCommandsEl.textContent = ''; return; }
    const lines = kvCommandStats.map((s) => s.command.toUpperCase() + ': ' + s.callsLast5Min + '/5min, p50 ' + msLabel(s.p50Ms) + ', p95 ' + msLabel(s.p95Ms));
    healthKvCommandsEl.textContent = 'KV commands (this process):\n' + lines.join('\n');
  }
  // New WhatsApp gateway (2026-11, direct instruction, Commit 3; extended
  // 2026-11-23, LIVE INCIDENT, direct instruction - "Gateway diagnostics"
  // block). Shown whenever there is ANY sign the new gateway is
  // configured (a session result, a webhook registration, or a
  // diagnostics object at all) - never gated on waiting for the 2-minute
  // health-check tick alone, so this is visible within seconds of a
  // restart, not up to 2 minutes later. Each row renders independently
  // (try/catch per section) so one missing/odd field can never blank out
  // the rest of the card.
  function ageLabelOrDash(ts) { return ts ? (actionNeededAgeLabel(Date.now() - new Date(ts).getTime()) + ' ago') : '—'; }
  function renderGatewayV1Health(gatewayV1) {
    if (!healthWaV1El) return;
    try {
      const session = gatewayV1 && gatewayV1.session;
      const diag = gatewayV1 && gatewayV1.diagnostics;
      const hasAnySignal = Boolean(session) || Boolean(gatewayV1 && gatewayV1.webhookRegistered) || Boolean(diag);
      if (!hasAnySignal) { healthWaV1El.hidden = true; return; }
      healthWaV1El.hidden = false;
      const status = session && session.status;
      if (healthWaV1StatusEl) healthWaV1StatusEl.textContent = (status && (status.status || (status.connected ? 'connected' : 'unknown'))) || '—';
      if (healthWaV1DecryptEl) healthWaV1DecryptEl.textContent = (session && typeof session.decryptionFailures === 'number') ? String(session.decryptionFailures) : '—';
      if (healthWaV1DupesEl) healthWaV1DupesEl.textContent = (session && typeof session.duplicatesSuppressed === 'number') ? String(session.duplicatesSuppressed) : '—';
      if (healthWaV1WebhookEl) healthWaV1WebhookEl.textContent = gatewayV1.webhookRegistered ? 'Registered' : 'Not registered';
    } catch (err) { /* the 4 stat cards above are best-effort - the diagnostics block below is independent */ }
    try {
      // UI fix (2026-11) - the diagnostics CARD is now a separate element
      // from healthWaV1El (pulled out so the 4 stat cards above stay
      // exactly as they were), but gated the SAME way (any sign the new
      // gateway is configured) so it appears/disappears in lockstep with
      // them rather than ever showing with nothing real behind it.
      const hasAnySignal = Boolean(gatewayV1 && gatewayV1.session) || Boolean(gatewayV1 && gatewayV1.webhookRegistered) || Boolean(gatewayV1 && gatewayV1.diagnostics);
      if (gatewayDiagCard) gatewayDiagCard.hidden = !hasAnySignal;
      if (!healthWaV1DiagEl) return;
      const diag = gatewayV1 && gatewayV1.diagnostics;
      if (!diag) {
        healthWaV1DiagEl.textContent = 'No diagnostics yet.';
        if (gatewayDiagSub) { gatewayDiagSub.textContent = 'No diagnostics yet.'; setCardSubTone(gatewayDiagSub, null); }
        return;
      }
      if (diag.error) {
        healthWaV1DiagEl.textContent = 'Diagnostics error: ' + diag.error;
        if (gatewayDiagSub) { gatewayDiagSub.textContent = 'Diagnostics error'; setCardSubTone(gatewayDiagSub, 'danger'); }
        return;
      }
      const hit = diag.lastWebhookHit;
      const poll = diag.lastPoll;
      const lines = [
        'Webhook secret on file: ' + (diag.webhookSecretPresent ? 'yes' : 'no'),
        'Last webhook hit: ' + (hit ? (ageLabelOrDash(hit.at) + ' — ' + hit.outcome + (hit.detail ? ' (' + hit.detail + ')' : '')) : 'never'),
        'Last backup poll: ' + (poll ? (ageLabelOrDash(poll.at) + ' — ' + (poll.ok ? (poll.totalSeen + ' event(s) seen, ' + poll.totalKept + ' kept') : ('FAILED: ' + poll.error)) + ', cursor ' + poll.cursor) : 'never run'),
        'Last message written to our feed: ' + (diag.lastMessageWrittenToFeed ? ageLabelOrDash(diag.lastMessageWrittenToFeed.at) : 'none'),
        'Last reply sent (via feed): ' + (diag.lastMessageRepliedTo ? ageLabelOrDash(diag.lastMessageRepliedTo.at) : 'none'),
        'Gateway\'s own last received/sent: ' + (diag.gatewayLastReceivedAt ? ageLabelOrDash(diag.gatewayLastReceivedAt) : '—') + ' / ' + (diag.gatewayLastSentAt ? ageLabelOrDash(diag.gatewayLastSentAt) : '—')
      ];
      healthWaV1DiagEl.textContent = lines.join('\n');
      // Summary line format per direct instruction: "Last webhook hit 0m
      // ago · OK". "OK" here means a webhook hit was actually recorded and
      // this diagnostics read itself had no error - a poll failure alone
      // (poll.ok false) still tips it to amber, visible without opening.
      if (gatewayDiagSub) {
        const hitLabel = hit ? (ageLabelOrDash(hit.at) + (hit.outcome && hit.outcome !== 'ok' ? (' · ' + hit.outcome) : '')) : 'never';
        const pollFailed = Boolean(poll) && poll.ok === false;
        const hitFailed = Boolean(hit) && hit.outcome && hit.outcome !== 'ok';
        gatewayDiagSub.textContent = 'Last webhook hit ' + hitLabel + ' · ' + ((pollFailed || hitFailed) ? 'Issue' : 'OK');
        setCardSubTone(gatewayDiagSub, (pollFailed || hitFailed) ? 'warn' : null);
      }
    } catch (err) {
      if (healthWaV1DiagEl) healthWaV1DiagEl.textContent = 'Could not render gateway diagnostics.';
      if (gatewayDiagSub) { gatewayDiagSub.textContent = 'Could not load diagnostics.'; setCardSubTone(gatewayDiagSub, 'danger'); }
    }
  }
  async function loadSystemHealthCard() {
    if (!healthLagEl) return;
    try {
      const data = await fetch('/api/workforce/hr-assistant/system-health').then((res) => res.json());
      const m = data && data.metrics;
      try { renderProcessStart(data && data.processStart); } catch (err) { /* independent of the rest */ }
      try { renderProcessRestartsSummary(data && data.processStart); } catch (err) { /* independent of the rest */ }
      try { renderRecentShutdowns(data && data.recentShutdowns); } catch (err) { /* independent of the rest */ }
      try { renderRecentPollSkips(data && data.recentPollSkips); } catch (err) { /* independent of the rest */ }
      try { renderIncomingPipelineSummary(data && data.incomingPipeline); } catch (err) { /* independent of the rest */ }
      try { renderKvCommandStats(data && data.kvCommandStats); } catch (err) { /* independent of the rest */ }
      try { renderJobHeartbeatsList(data && data.jobHeartbeats); } catch (err) { /* independent of the rest */ }
      try { renderMaintenanceJobsSummary(data && data.jobHeartbeats); } catch (err) { /* independent of the rest */ }
      // LIVE INCIDENT (2026-11-23) - moved AFTER the core metrics render
      // below (was before) and wrapped here too, on top of its own
      // internal try/catch, so a problem rendering the new gateway block
      // can never prevent event-loop lag/memory/uptime/KV from showing,
      // which is exactly what this card looked like when it went
      // completely blank in production.
      if (!m) { if (healthUpdatedAtEl) healthUpdatedAtEl.textContent = 'No sample yet.'; }
      else {
        healthLagEl.textContent = msLabel(m.eventLoopLagMs);
        if (healthMemEl) healthMemEl.textContent = typeof m.rssMb === 'number' ? m.rssMb + ' MB' : '—';
        if (healthUptimeEl) healthUptimeEl.textContent = uptimeLabel(m.uptimeSec);
        if (healthKvEl) healthKvEl.textContent = msLabel(m.kvLatencyP95Ms);
        if (healthUpdatedAtEl) healthUpdatedAtEl.textContent = 'Updated ' + actionNeededAgeLabel(Date.now() - m.ts) + ' ago';
      }
      try { renderGatewayV1Health(data && data.gatewayV1); } catch (err) { /* independent of the rest */ }
      try { renderAlertsSummary(data && data.alertsSummary); } catch (err) { /* independent of the rest */ }
    } catch (err) {
      if (healthUpdatedAtEl) healthUpdatedAtEl.textContent = 'Could not load system health: ' + err.message;
    }
  }
  async function loadDataBackupsPage() {
    loadSystemHealthCard();
    if (!backupRecentList) return;
    const cached = pageDataCache.dataBackups;
    if (cached) { renderBackupRecentList(cached.recent); renderBackupDailyStatus(cached.dailyState); }
    else backupRecentList.innerHTML = '<div class="wf-skeleton-list"><div class="wf-skeleton-row"></div><div class="wf-skeleton-row"></div></div>';
    try {
      const r = await fetch('/api/workforce/hr-assistant/backups').then((res) => res.json());
      pageDataCache.dataBackups = { recent: r.recent || [], dailyState: r.dailyState || null };
      renderBackupRecentList(r.recent || []);
      renderBackupDailyStatus(r.dailyState || null);
    } catch (err) {
      if (!cached) backupRecentList.innerHTML = '<div class="wf-rem-empty">Could not load backups.</div>';
    }
  }
  // TASK 4 (2026-11) - showDataBackups() removed, same dead-code
  // reasoning as showSiteAliases above (its backupNowResult reset moved
  // into __hrAssistantOpenDataBackups directly).
  // Opened from the top-level "SUBH Settings" dashboard view's own
  // "Data & backups" card (see public/workforce.js) - same pattern as
  // __hrAssistantOpenCompanyDetails/__hrAssistantOpenAiUsage.
  // TASK 4 (2026-11), direct instruction - same move-out-of-the-panel
  // rewrite as __hrAssistantOpenSiteAliases above (keeps showDataBackups'
  // own backupNowResult reset, the one extra line this page had).
  // LIVE BUG FIX (2026-11) - closePanel(true): see that same function's
  // own comment for why.
  // LIVE INCIDENT fix (2026-12, "pill lag") - the gateway pill now also
  // updates immediately via a webhook push (see processEvent's own
  // comment), but that's only useful if the OPEN page actually re-fetches
  // soon after - before this, the card only ever refreshed once, when
  // first opened. Same always-on-while-ever-opened-once pattern as
  // commsPollTimer above (started once, left running - this is one
  // small JSON fetch, same cost class). Guarded so re-opening this page
  // never stacks a second timer.
  let systemHealthPollTimer = null;
  function startSystemHealthPolling() {
    if (systemHealthPollTimer) return;
    systemHealthPollTimer = setInterval(loadSystemHealthCard, 8000);
  }
  window.__hrAssistantOpenDataBackups = function () {
    if (window.__hrAssistantClosePanel) window.__hrAssistantClosePanel(true);
    if (window.setView) window.setView('dataBackups', { resetHistory: true });
    if (backupNowResult) backupNowResult.innerHTML = '';
    loadDataBackupsPage();
    startSystemHealthPolling();
  };

  // Settings history (TASK 3, 2026-11, direct instruction) - every
  // write/delete to owner settings, filterable by group, Restore per
  // change (re-uses each store's own real save/delete function - no
  // more powerful than the owner re-typing the old value by hand).
  const RESTORABLE_ACTIONS = { saved: true, deleted: true, override: true };
  function formatHistoryValue(v) {
    if (v === null || v === undefined) return '(none)';
    if (typeof v === 'object') return Object.keys(v).length ? JSON.stringify(v) : '(empty)';
    return String(v);
  }
  function describeHistoryEntry(e) {
    if (e.action === 'saved' || e.action === 'override') {
      if (e.before && typeof e.before === 'object' && e.after && typeof e.after === 'object') {
        const changedKeys = Object.keys(e.after).filter((k) => JSON.stringify(e.after[k]) !== JSON.stringify((e.before || {})[k]));
        if (!changedKeys.length) return 'Saved (no visible change)';
        return changedKeys.map((k) => k + ': ' + formatHistoryValue(e.before[k]) + ' → ' + formatHistoryValue(e.after[k])).join(', ');
      }
      return formatHistoryValue(e.before) + ' → ' + formatHistoryValue(e.after);
    }
    if (e.action === 'deleted') return 'Deleted: ' + formatHistoryValue(e.before);
    if (e.action === 'corrected') return 'Removed: ' + formatHistoryValue(e.before);
    if (e.action === 'ambiguous_match') return 'Ambiguous match - candidates: ' + (e.candidates || []).join(', ');
    if (e.action === 'reattached') return 'Reattached from "' + escapeHtml(e.from || '') + '"';
    return e.action || 'Change';
  }
  function historyRowHtml(e, idx) {
    const when = e.at ? new Date(e.at).toLocaleString() : '—';
    const canRestore = e.restorable !== false && RESTORABLE_ACTIONS[e.action];
    // ISSUE 3(a) (2026-11), direct instruction - a system-made correction
    // (e.g. undoing SUBH's own internal temp-copy name that leaked into a
    // real owner-settings store) must read as CLEARLY not an owner edit,
    // never blend in with the rest of the list.
    const isSystemCorrection = e.source === 'system-correction';
    return '<div class="wf-auto-task-card" data-history-idx="' + idx + '">' +
      '<div class="wf-auto-task-head"><div style="flex:1;min-width:0">' +
      '<div class="wf-auto-task-subject">' + escapeHtml(e.groupLabel || e.group) +
      (isSystemCorrection ? ' <span class="wf-auto-hint" style="color:var(--wi-danger,#B3261E);font-weight:800">⚙ System correction</span>' : '') +
      '</div>' +
      '<div class="wf-auto-hint">' + escapeHtml(when) + ' · ' + escapeHtml(describeHistoryEntry(e)) + '</div>' +
      (isSystemCorrection && e.reason ? '<div class="wf-auto-hint">' + escapeHtml(e.reason) + '</div>' : '') +
      '</div></div>' +
      (canRestore ? '<div class="wf-auto-actions"><button type="button" class="plain" data-action="restore-history">Restore</button></div>' : '') +
      '</div>';
  }
  let settingsHistoryItemsCache = [];
  // ISSUE 3(b) (2026-11), direct instruction - removed the filter chips:
  // one single list of every setting change, newest first, no group
  // filtering UI any more (listHistory's own backend sort already puts
  // newest first - this just renders it as-is).
  function renderSettingsHistoryList(items) {
    if (!settingsHistoryList) return;
    settingsHistoryItemsCache = items || [];
    if (!settingsHistoryItemsCache.length) { settingsHistoryList.innerHTML = '<div class="wf-rem-empty">No settings changes yet.</div>'; return; }
    settingsHistoryList.innerHTML = settingsHistoryItemsCache.map(historyRowHtml).join('');
    settingsHistoryList.querySelectorAll('[data-action="restore-history"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.closest('[data-history-idx]').dataset.historyIdx);
        openSettingsHistoryRestoreSheet(settingsHistoryItemsCache[idx]);
      });
    });
  }
  async function loadSettingsHistoryPage() {
    if (!settingsHistoryList) return;
    const cached = pageDataCache.settingsHistory;
    if (cached) renderSettingsHistoryList(cached.items);
    else settingsHistoryList.innerHTML = '<div class="wf-skeleton-list"><div class="wf-skeleton-row"></div><div class="wf-skeleton-row"></div></div>';
    try {
      const r = await fetch('/api/workforce/hr-assistant/settings-history').then((res) => res.json());
      pageDataCache.settingsHistory = { items: r.items || [] };
      renderSettingsHistoryList(r.items || []);
    } catch (err) {
      if (!cached) settingsHistoryList.innerHTML = '<div class="wf-rem-empty">Could not load settings history.</div>';
    }
  }
  // TASK 4 (2026-11) - showSettingsHistory() removed, same dead-code
  // reasoning as showSiteAliases above.
  // TASK 4 (2026-11), direct instruction - same move-out-of-the-panel
  // rewrite as __hrAssistantOpenSiteAliases above. LIVE BUG FIX (2026-11) -
  // closePanel(true): see that same function's own comment for why.
  window.__hrAssistantOpenSettingsHistory = function () {
    if (window.__hrAssistantClosePanel) window.__hrAssistantClosePanel(true);
    if (window.setView) window.setView('settingsHistory', { resetHistory: true });
    loadSettingsHistoryPage();
  };
  function closeSettingsHistoryRestoreSheet() {
    if (settingsHistoryRestoreBackdrop) settingsHistoryRestoreBackdrop.classList.remove('open');
    if (settingsHistoryRestoreSheet) settingsHistoryRestoreSheet.classList.remove('open');
    setTimeout(() => { if (settingsHistoryRestoreBackdrop) settingsHistoryRestoreBackdrop.hidden = true; if (settingsHistoryRestoreSheet) settingsHistoryRestoreSheet.hidden = true; }, 280);
  }
  if (settingsHistoryRestoreCloseBtn) settingsHistoryRestoreCloseBtn.addEventListener('click', closeSettingsHistoryRestoreSheet);
  if (settingsHistoryRestoreBackdrop) settingsHistoryRestoreBackdrop.addEventListener('click', closeSettingsHistoryRestoreSheet);
  function openSettingsHistoryRestoreSheet(entry) {
    if (!settingsHistoryRestoreSheet || !settingsHistoryRestoreBody) return;
    const when = entry.at ? new Date(entry.at).toLocaleString() : '—';
    settingsHistoryRestoreBody.innerHTML =
      '<div class="wf-auto-hint">' + escapeHtml(entry.groupLabel || entry.group) + ' · ' + escapeHtml(when) + '</div>' +
      '<div class="wf-auto-hint" style="margin-top:6px">' + escapeHtml(describeHistoryEntry(entry)) + '</div>' +
      '<div class="wf-auto-hint" style="margin-top:10px">This will write the earlier value back, the same as editing it by hand. Nothing else is touched.</div>' +
      '<button type="button" class="wf-ai-action-btn download" id="hrSettingsHistoryRestoreConfirmBtn" style="width:100%;margin-top:14px;justify-content:center"><span>Confirm restore</span></button>';
    settingsHistoryRestoreBackdrop.hidden = false;
    settingsHistoryRestoreSheet.hidden = false;
    requestAnimationFrame(() => { settingsHistoryRestoreBackdrop.classList.add('open'); settingsHistoryRestoreSheet.classList.add('open'); });
    const confirmBtn = document.getElementById('hrSettingsHistoryRestoreConfirmBtn');
    if (confirmBtn) {
      confirmBtn.addEventListener('click', () => {
        runButtonAction(confirmBtn, () => postJsonOrThrow('/api/workforce/hr-assistant/settings-history/restore', { entry }), (result) => {
          if (!result || result.ok === false) throw new Error((result && result.error) || 'Could not restore this change.');
          settingsHistoryRestoreBody.innerHTML = '<div class="wf-auto-hint">✓ Restored.</div>';
          showActionToast('Restored');
          pageDataCache.settingsHistory = null;
          // LIVE BUG FIX (2026-11) - same stale-panelView-guard fix as
          // Site names' own save handler, see its comment above.
          loadSettingsHistoryPage();
        }, { toastFn: (msg) => showActionToast(msg, null, 'error') });
      });
    }
  }
  // Polls the SAME ad-hoc backup job status route the owner-only diag
  // route already uses - never a separate/duplicate job mechanism.
  async function pollBackupJobUntilDone(jobId) {
    for (let i = 0; i < 200; i++) {
      const job = await fetch('/api/workforce/hr-assistant/diag/full-backup/status/' + encodeURIComponent(jobId)).then((res) => res.json());
      if (job.status === 'done') return job;
      if (job.status === 'failed') throw new Error(job.error || 'Backup failed.');
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    throw new Error('Backup is taking longer than expected - check back shortly.');
  }
  if (backupNowBtn) {
    backupNowBtn.addEventListener('click', () => {
      if (backupNowResult) backupNowResult.innerHTML = '';
      runButtonAction(backupNowBtn, async () => {
        const started = await postJsonOrThrow('/api/workforce/hr-assistant/diag/full-backup/start', {});
        return pollBackupJobUntilDone(started.jobId);
      }, (job) => {
        const result = job.result || {};
        if (backupNowResult) {
          backupNowResult.innerHTML = '✓ ' + (result.totalKeys || 0) + ' keys backed up' + (result.skippedCount ? ', ' + result.skippedCount + ' skipped' : '') +
            (result.driveLink ? ' - <a href="' + escapeHtml(result.driveLink) + '" target="_blank" rel="noopener">Open in Drive</a>' : '');
        }
        pageDataCache.dataBackups = null; // a new backup just happened - never serve the stale cached list/status again
        // LIVE BUG FIX (2026-11) - same stale-panelView-guard fix as
        // Site names' own save handler above.
        loadDataBackupsPage();
      }, { resetAfterSuccess: true, toastFn: (msg) => { if (backupNowResult) backupNowResult.innerHTML = '⚠ ' + escapeHtml(msg); } });
    });
  }
  function closeBackupRestoreSheet() {
    if (backupRestoreBackdrop) backupRestoreBackdrop.classList.remove('open');
    if (backupRestoreSheet) backupRestoreSheet.classList.remove('open');
    setTimeout(() => { if (backupRestoreBackdrop) backupRestoreBackdrop.hidden = true; if (backupRestoreSheet) backupRestoreSheet.hidden = true; }, 280);
  }
  if (backupRestoreCloseBtn) backupRestoreCloseBtn.addEventListener('click', closeBackupRestoreSheet);
  if (backupRestoreBackdrop) backupRestoreBackdrop.addEventListener('click', closeBackupRestoreSheet);
  function renderBackupRestoreConfirmed(result) {
    if (!backupRestoreBody) return;
    if (result.errors && result.errors.length) {
      backupRestoreBody.innerHTML = '<div class="wf-auto-hint">✓ Restored ' + result.restoredCount + ' key(s).</div>' +
        '<div class="wf-auto-skip">⚠ ' + result.errors.length + ' key(s) could not be restored.</div>';
    } else {
      backupRestoreBody.innerHTML = '<div class="wf-auto-hint">✓ Restored ' + result.restoredCount + ' key(s). Nothing else was touched.</div>';
    }
  }
  function renderBackupRestorePreview(fileId, preview) {
    if (!backupRestoreBody) return;
    const when = preview.exportedAt ? new Date(preview.exportedAt).toLocaleString() : '—';
    const byType = Object.entries(preview.byType || {}).map(([t, n]) => t + ': ' + n).join(', ') || '—';
    backupRestoreBody.innerHTML =
      '<div class="wf-auto-hint">Backed up: ' + escapeHtml(when) + '</div>' +
      '<div class="wf-auto-hint">Total keys: ' + (preview.totalKeys || 0) + '</div>' +
      '<div class="wf-auto-hint">By type: ' + escapeHtml(byType) + '</div>' +
      '<div class="wf-auto-hint" style="margin-top:10px">This will restore every key in this backup. It will never delete anything that isn\'t in the file.</div>' +
      '<button type="button" class="wf-ai-action-btn download" id="hrBackupRestoreConfirmBtn" style="width:100%;margin-top:14px;justify-content:center"><span>Confirm restore</span></button>';
    const confirmBtn = document.getElementById('hrBackupRestoreConfirmBtn');
    if (confirmBtn) {
      confirmBtn.addEventListener('click', () => {
        runButtonAction(confirmBtn, () => postJsonOrThrow('/api/workforce/hr-assistant/backups/' + encodeURIComponent(fileId) + '/restore', { confirm: true }), (result) => {
          renderBackupRestoreConfirmed(result);
          showActionToast('Restore complete');
        }, { toastFn: (msg) => showActionToast(msg, null, 'error') });
      });
    }
  }
  async function openBackupRestoreSheet(fileId) {
    if (!backupRestoreSheet) return;
    if (backupRestoreTitle) backupRestoreTitle.textContent = 'Restore from backup';
    if (backupRestoreBody) backupRestoreBody.innerHTML = '<div class="wf-rem-empty">Loading preview…</div>';
    if (backupRestoreBackdrop) backupRestoreBackdrop.hidden = false;
    backupRestoreSheet.hidden = false;
    requestAnimationFrame(() => { if (backupRestoreBackdrop) backupRestoreBackdrop.classList.add('open'); backupRestoreSheet.classList.add('open'); });
    try {
      const preview = await postJsonOrThrow('/api/workforce/hr-assistant/backups/' + encodeURIComponent(fileId) + '/preview', {});
      renderBackupRestorePreview(fileId, preview);
    } catch (err) {
      if (backupRestoreBody) backupRestoreBody.innerHTML = '<div class="wf-auto-skip">⚠ ' + escapeHtml(err.message || 'Could not load this backup.') + '</div>';
    }
  }
  if (letterRefFormatInput) letterRefFormatInput.addEventListener('input', updateLetterRefFormatPreview);
  if (letterRefFormatSaveBtn) {
    letterRefFormatSaveBtn.addEventListener('click', async () => {
      if (letterRefFormatErr) { letterRefFormatErr.textContent = ''; letterRefFormatErr.classList.add('hidden'); }
      await runButtonAction(letterRefFormatSaveBtn, () => postJsonOrThrow('/api/workforce/hr-assistant/letter-settings/ref-format', { format: letterRefFormatInput.value }), () => {
        showProToast({ title: 'Ref No. format saved', type: 'success' });
        pageDataCache.letterSettings = null;
      }, { resetAfterSuccess: true, toastFn: (msg) => { if (letterRefFormatErr) { letterRefFormatErr.textContent = msg; letterRefFormatErr.classList.remove('hidden'); } } });
    });
  }
  function closeLetterCounterSheet() {
    letterCounterSheetBackdrop.classList.remove('open');
    letterCounterSheet.classList.remove('open');
    setTimeout(() => { letterCounterSheetBackdrop.hidden = true; letterCounterSheet.hidden = true; }, 320);
  }
  // TASK 2 (2026-11), direct instruction - counters are per CODE now;
  // `letterType` here is just a REPRESENTATIVE template key (any template
  // sharing this code resolves to the exact same counter server-side), so
  // the existing letterType-based counter route needs no change.
  let letterCounterSheetState = { letterType: '' };
  function openLetterCounterSheet({ code, letterType }) {
    letterCounterSheetState = { letterType };
    const item = (letterSettingsState.counters || []).find((c) => c.code === code);
    const labels = (item && item.templateKeys || []).map((k) => (letterSettingsState.letterTypeLabels || {})[k] || k);
    const title = labels.length ? labels.join(', ') : (code || letterType);
    if (letterCounterSheetTitle) letterCounterSheetTitle.textContent = 'Edit "' + title + '"';
    if (letterCounterNextInput) letterCounterNextInput.value = item ? item.nextNumber : 1;
    if (letterCounterSheetErr) { letterCounterSheetErr.textContent = ''; letterCounterSheetErr.classList.add('hidden'); }
    letterCounterSheetBackdrop.hidden = false;
    letterCounterSheet.hidden = false;
    void letterCounterSheet.offsetHeight;
    letterCounterSheetBackdrop.classList.add('open');
    letterCounterSheet.classList.add('open');
  }
  if (letterCounterSheetCloseBtn) letterCounterSheetCloseBtn.addEventListener('click', closeLetterCounterSheet);
  if (letterCounterSheetCancelBtn) letterCounterSheetCancelBtn.addEventListener('click', closeLetterCounterSheet);
  if (letterCounterSheetBackdrop) letterCounterSheetBackdrop.addEventListener('click', closeLetterCounterSheet);
  if (letterCounterSheetSaveBtn) {
    letterCounterSheetSaveBtn.addEventListener('click', async () => {
      const nextNumber = Number(letterCounterNextInput.value);
      if (!Number.isInteger(nextNumber) || nextNumber < 1) {
        if (letterCounterSheetErr) { letterCounterSheetErr.textContent = 'Enter a whole number of 1 or more.'; letterCounterSheetErr.classList.remove('hidden'); }
        return;
      }
      if (letterCounterSheetErr) { letterCounterSheetErr.textContent = ''; letterCounterSheetErr.classList.add('hidden'); }
      await runButtonAction(letterCounterSheetSaveBtn, () => postJsonOrThrow('/api/workforce/hr-assistant/letter-settings/counter', { letterType: letterCounterSheetState.letterType, nextNumber }), () => {
        closeLetterCounterSheet();
        showProToast({ title: 'Counter updated', type: 'success' });
        pageDataCache.letterSettings = null;
        // LIVE BUG FIX (2026-11) - same stale-panelView-guard fix as
        // Site names' own save handler above.
        loadLetterSettingsPage();
      }, { resetAfterSuccess: true });
    });
  }

  // Task 6 - "Action needed" unified inbox. Each card's inner action-group
  // HTML is built by the EXACT SAME buildConvoActions a conversation's own
  // action cards use (see above) - only ever given ONE item in ONE of its
  // arrays, so it renders exactly one action-group per card. The wiring
  // below is a parallel copy of renderConvoActionsAndWire's own handlers,
  // necessarily separate because those thread the single globally "active"
  // conversation's chatId (activeConvoChatId) - here every card belongs to
  // a DIFFERENT sender, so each handler reads its OWN chatId off the card's
  // own data attribute instead. Same endpoints, same payloads, same
  // success/error handling - acting here and acting in chat are the same
  // action on the same underlying item (one source of truth).
  let actionNeededFilter = 'all';
  function miniConvoForActionItem(item) {
    const base = { chatId: item.chatId, name: item.name, neverAuto: Boolean(item.neverAuto), pendingApprovals: [], pendingDrafts: [], openFollowups: [], pendingDocuments: [], ambiguousHrConfirmations: [] };
    if (item.kind === 'approval') base.pendingApprovals = [item.data];
    else if (item.kind === 'draft') base.pendingDrafts = [item.data];
    else if (item.kind === 'followup') base.openFollowups = [item.data];
    else if (item.kind === 'document') base.pendingDocuments = [item.data];
    else if (item.kind === 'hr_confirmation_ambiguous') base.ambiguousHrConfirmations = [item.data];
    return base;
  }
  function actionNeededAgeLabel(ageMs) {
    const mins = Math.max(0, Math.round(ageMs / 60000));
    if (mins < 60) return mins + 'm';
    const hours = Math.round(mins / 60);
    if (hours < 24) return hours + 'h';
    return Math.round(hours / 24) + 'd';
  }
  // Task 3 (2026-10-28) - automation cards have no WhatsApp sender at all
  // (no "Open chat", a different action set), so they're built/wired as a
  // separate branch rather than forcing them through miniConvoForActionItem/
  // buildConvoActions, which only know about WhatsApp-sender item kinds.
  function actionNeededAutomationCardHtml(item) {
    const waitingTag = item.ageMs > 2 * 60 * 60 * 1000 ? '<span class="wf-action-needed-waiting-tag">Waiting ' + actionNeededAgeLabel(item.ageMs) + '</span>' : '';
    const isMissedRun = item.kind === 'automation_missed_run';
    const actionsHtml = isMissedRun
      ? '<div class="wf-auto-actions">' +
          '<button type="button" class="primary" data-auto-action="missed-send" data-auto-id="' + escapeHtml(item.data.id) + '">Send now</button>' +
          '<button type="button" class="plain" data-auto-action="missed-skip" data-auto-id="' + escapeHtml(item.data.id) + '">Skip</button>' +
        '</div>'
      : '<div class="wf-auto-actions">' +
          '<button type="button" class="primary" data-auto-action="approve" data-auto-id="' + escapeHtml(item.data.id) + '">Approve</button>' +
          '<button type="button" class="plain" data-auto-action="preview" data-auto-id="' + escapeHtml(item.data.id) + '">Preview</button>' +
        '</div>';
    return '<div class="wf-auto-task-card" data-automation-id="' + escapeHtml(item.data.id) + '">' +
      '<div class="wf-action-needed-card-head">' +
        '<span class="wf-auto-task-subject">' + escapeHtml(item.name) + waitingTag + '</span>' +
        '<button type="button" class="wf-action-needed-openchat" data-open-automations="1">Automated Tasks ›</button>' +
      '</div>' +
      '<div class="wf-auto-hint">' + actionNeededAgeLabel(item.ageMs) + ' ago' + (isMissedRun ? ' · scheduled for ' + autoWhen(item.data.scheduledFor) : '') + '</div>' +
      actionsHtml +
    '</div>';
  }
  function wireActionNeededAutomationCard(card) {
    const openAutoBtn = card.querySelector('[data-open-automations]');
    if (openAutoBtn) openAutoBtn.addEventListener('click', () => { pushNav({ type: 'automationList' }); setPanelView('automationList'); loadAutomationsBadgeAndList(true); });
    card.querySelectorAll('[data-auto-action]').forEach((b) => {
      const id = b.dataset.autoId, action = b.dataset.autoAction;
      b.addEventListener('click', async () => {
        if (action === 'preview') { await runButtonAction(b, () => autoPreviewSaved(id), null, { resetAfterSuccess: true, toastFn: AUTO_TOAST_ERR.toastFn }); return; }
        if (action === 'approve') {
          await runButtonAction(b, () => postJsonOrThrow('/api/workforce/hr-assistant/automations/' + encodeURIComponent(id) + '/approve', {}), () => {
            closeRowWithToast(card, { title: 'First run approved', type: 'success' });
            refreshActionNeeded();
          }, AUTO_TOAST_ERR);
          return;
        }
        if (action === 'missed-send') {
          await runButtonAction(b, () => postJsonOrThrow('/api/workforce/hr-assistant/automations/' + encodeURIComponent(id) + '/missed-run/send', {}), (r) => {
            closeRowWithToast(card, { title: 'Sent: ' + (r.sentCount || 0) + ' sent, ' + (r.skippedCount || 0) + ' skipped', type: 'success' });
            refreshActionNeeded();
          }, AUTO_TOAST_ERR);
          return;
        }
        if (action === 'missed-skip') {
          await runButtonAction(b, () => postJsonOrThrow('/api/workforce/hr-assistant/automations/' + encodeURIComponent(id) + '/missed-run/skip', {}), () => {
            closeRowWithToast(card, { title: 'Skipped', type: 'success' });
            refreshActionNeeded();
          }, AUTO_TOAST_ERR);
          return;
        }
      });
    });
  }
  // Task 2 (2026-10-28) - the sender said something was approved/
  // instructed but, even after 2 re-asks, never managed to say by whom -
  // the owner types the real name in here (same resolution path a
  // sender's own answer would have gone through).
  function actionNeededHrNoteEscalatedCardHtml(item) {
    const waitingTag = item.ageMs > 2 * 60 * 60 * 1000 ? '<span class="wf-action-needed-waiting-tag">Waiting ' + actionNeededAgeLabel(item.ageMs) + '</span>' : '';
    return '<div class="wf-auto-task-card" data-chat-id="' + escapeHtml(item.chatId) + '" data-escalation-id="' + escapeHtml(item.data.id) + '">' +
      '<div class="wf-action-needed-card-head">' +
        '<span class="wf-auto-task-subject">' + escapeHtml(senderDisplay(item.name, item.chatId)) + waitingTag + '</span>' +
        '<button type="button" class="wf-action-needed-openchat" data-open-chat="' + escapeHtml(item.chatId) + '">Open chat ›</button>' +
      '</div>' +
      '<div class="wf-auto-hint">Says ' + escapeHtml(item.data.summaryLocalized || item.data.summary || item.data.topicLabel || 'something') + ' was ' + (item.data.actionKind === 'instruction' ? 'told to them' : 'approved') + ', but couldn\'t say by whom even after 2 re-asks</div>' +
      '<div class="wf-auto-hint">' + actionNeededAgeLabel(item.ageMs) + ' ago</div>' +
      '<label class="wf-rem-field"><span>Who approved/instructed this?</span><input type="text" data-escalation-name placeholder="Full name" /></label>' +
      '<div class="wf-auto-actions">' +
        '<button type="button" class="primary" data-escalation-action="resolve">Confirm</button>' +
        '<button type="button" class="plain" data-escalation-action="dismiss">Dismiss</button>' +
      '</div>' +
    '</div>';
  }
  function wireActionNeededHrNoteEscalatedCard(card) {
    const openChatBtn = card.querySelector('[data-open-chat]');
    if (openChatBtn) openChatBtn.addEventListener('click', () => { pushNav({ type: 'conversation', chatId: card.dataset.chatId }); openConversationPage(card.dataset.chatId); });
    const id = card.dataset.escalationId;
    card.querySelectorAll('[data-escalation-action]').forEach((b) => {
      b.addEventListener('click', async () => {
        const action = b.dataset.escalationAction;
        if (action === 'dismiss') {
          await runButtonAction(b, () => postJsonOrThrow('/api/workforce/hr-assistant/hr-note-escalations/' + encodeURIComponent(id) + '/dismiss', {}), () => {
            closeRowWithToast(card, { title: 'Dismissed', type: 'success' });
            refreshActionNeeded();
          });
          return;
        }
        const nameInput = card.querySelector('[data-escalation-name]');
        const personName = (nameInput && nameInput.value || '').trim();
        if (!personName) { showActionToast('Enter the name first.', null, 'warning'); return; }
        await runButtonAction(b, () => postJsonOrThrow('/api/workforce/hr-assistant/hr-note-escalations/' + encodeURIComponent(id) + '/resolve', { personName }), () => {
          closeRowWithToast(card, { title: 'Sent ✓', type: 'success' });
          pollCommsSummary();
          refreshActionNeeded();
        });
      });
    });
  }
  // Part A phase 2 (2026-11, direct instruction) - a Restricted-tier
  // refusal ("someone else's Aadhaar/PAN/bank/salary/UAN/ESI - never
  // sent, not even via an approval card") or an unmatched-number data
  // request refusal ("sender's number isn't a registered employee") -
  // never actionable (nothing was ever prepared to send), just
  // informational with a Dismiss button, same shape as every other FYI
  // card in this inbox.
  function actionNeededDataAccessNoticeCardHtml(item) {
    const isUnmatched = item.data.kind === 'unmatched_sender';
    const title = isUnmatched ? 'Unregistered number asked for HR data' : 'Restricted field request refused';
    // Rule 6 (2026-11) - repeated messages from the same unregistered
    // number are merged server-side (upsertUnmatchedSenderNotice) into
    // this one record's own growing count/message, rather than a new
    // card per message - shown here as a small "× N" badge, latest
    // message text already in item.data.message. HR reports fix 4/5
    // (2026-11-24), direct instruction - the SAME merge now also applies
    // to a repeated restricted-field request for the same person+field
    // (upsertRestrictedFieldNotice) - same badge, same reasoning.
    const repeatBadge = item.data.count > 1 ? ' <span class="wi-count-badge neutral">× ' + Number(item.data.count) + '</span>' : '';
    return '<div class="wf-auto-task-card" data-chat-id="' + escapeHtml(item.chatId) + '" data-data-access-notice-id="' + escapeHtml(item.data.id) + '">' +
      '<div class="wf-action-needed-card-head">' +
        '<span class="wf-auto-task-subject">' + escapeHtml(senderDisplay(item.name, item.chatId)) + repeatBadge + '</span>' +
        '<button type="button" class="wf-action-needed-openchat" data-open-chat="' + escapeHtml(item.chatId) + '">Open chat ›</button>' +
      '</div>' +
      '<div class="wf-auto-hint">' + escapeHtml(title) + (item.data.fieldLabel ? ' (' + escapeHtml(item.data.fieldLabel) + ')' : '') + '</div>' +
      '<div class="wf-auto-hint">' + escapeHtml(item.data.message || '') + '</div>' +
      '<div class="wf-auto-hint">' + actionNeededAgeLabel(item.ageMs) + ' ago</div>' +
      '<div class="wf-auto-actions">' +
        '<button type="button" class="plain" data-data-access-notice-action="dismiss">Dismiss</button>' +
      '</div>' +
    '</div>';
  }
  function wireActionNeededDataAccessNoticeCard(card) {
    const openChatBtn = card.querySelector('[data-open-chat]');
    if (openChatBtn) openChatBtn.addEventListener('click', () => { pushNav({ type: 'conversation', chatId: card.dataset.chatId }); openConversationPage(card.dataset.chatId); });
    const id = card.dataset.dataAccessNoticeId;
    const dismissBtn = card.querySelector('[data-data-access-notice-action="dismiss"]');
    if (dismissBtn) dismissBtn.addEventListener('click', async () => {
      await runButtonAction(dismissBtn, () => postJsonOrThrow('/api/workforce/hr-assistant/data-access-notices/' + encodeURIComponent(id) + '/dismiss', {}), () => {
        closeRowWithToast(card, { title: 'Dismissed', type: 'success' });
        refreshActionNeeded();
      });
    });
  }
  // System health alert (2026-11, direct instruction) - KV/gateway/
  // reply-pipeline check (systemHealthMonitor.js, every 2 min). The ONE
  // card in this whole inbox styled as an explicit red/critical alert
  // (wf-auto-task-card--critical, see wi-theme.css) - direct instruction:
  // "show a red Action-needed card". No chat behind it, so no "Open
  // chat" button - just the failure list + Dismiss (which simply clears
  // the current slot; the monitor's own next tick re-raises it if it's
  // still failing).
  function actionNeededSystemHealthCardHtml(item) {
    const failures = (item.data.failures || []).map((f) => '<div class="wf-auto-hint">' + escapeHtml(f) + '</div>').join('');
    return '<div class="wf-auto-task-card wf-auto-task-card--critical" data-health-alert="1">' +
      '<div class="wf-action-needed-card-head">' +
        '<span class="wf-auto-task-subject">🚨 SUBH health check failed</span>' +
      '</div>' +
      failures +
      '<div class="wf-auto-hint">' + actionNeededAgeLabel(item.ageMs) + ' ago</div>' +
      '<div class="wf-auto-actions">' +
        '<button type="button" class="plain" data-health-action="dismiss">Dismiss</button>' +
      '</div>' +
    '</div>';
  }
  function wireActionNeededSystemHealthCard(card) {
    const dismissBtn = card.querySelector('[data-health-action="dismiss"]');
    if (dismissBtn) dismissBtn.addEventListener('click', async () => {
      await runButtonAction(dismissBtn, () => postJsonOrThrow('/api/workforce/hr-assistant/system-health-alert/dismiss', {}), () => {
        closeRowWithToast(card, { title: 'Dismissed', type: 'success' });
        refreshActionNeeded();
      });
    });
  }
  // LIVE INCIDENT (2026-11, direct instruction) - "raise a red Action-
  // needed card... every time [the fallback] is used". Same shape as the
  // system health card above - this fires separately (SUBH's own reply
  // pipeline threw and sent AUTOREPLY_ERROR_FALLBACK instead of a real
  // reply), distinct from a KV/gateway/scheduler check failing.
  function actionNeededAiFallbackCardHtml(item) {
    const d = item.data || {};
    return '<div class="wf-auto-task-card wf-auto-task-card--critical" data-ai-fallback-alert="1">' +
      '<div class="wf-action-needed-card-head">' +
        '<span class="wf-auto-task-subject">🚨 SUBH sent a fallback reply instead of a real one</span>' +
      '</div>' +
      '<div class="wf-auto-hint">Latest: ' + escapeHtml(d.contactName || 'a contact') + (d.lang ? ' (' + escapeHtml(d.lang) + ')' : '') + '</div>' +
      '<div class="wf-auto-hint">' + (d.count || 1) + ' time' + ((d.count || 1) === 1 ? '' : 's') + ' since this started' + ' · ' + actionNeededAgeLabel(item.ageMs) + ' ago</div>' +
      '<div class="wf-auto-actions">' +
        '<button type="button" class="plain" data-ai-fallback-action="dismiss">Dismiss</button>' +
      '</div>' +
    '</div>';
  }
  function wireActionNeededAiFallbackCard(card) {
    const dismissBtn = card.querySelector('[data-ai-fallback-action="dismiss"]');
    if (dismissBtn) dismissBtn.addEventListener('click', async () => {
      await runButtonAction(dismissBtn, () => postJsonOrThrow('/api/workforce/hr-assistant/ai-fallback-alert/dismiss', {}), () => {
        closeRowWithToast(card, { title: 'Dismissed', type: 'success' });
        refreshActionNeeded();
      });
    });
  }
  // Task 16/18 (2026-11) - a message auto-recovery (see
  // recoverStuckIncomingMessages server-side) could not resolve on its
  // own. No real action to take beyond seeing the stuck text and either
  // opening the chat to handle it by hand or dismissing it (clears the
  // underlying burst buffer too, server-side).
  function actionNeededStuckIncomingCardHtml(item) {
    const waitingTag = item.ageMs > 2 * 60 * 1000 ? '<span class="wf-action-needed-waiting-tag">Waiting ' + actionNeededAgeLabel(item.ageMs) + '</span>' : '';
    return '<div class="wf-auto-task-card" data-chat-id="' + escapeHtml(item.chatId) + '" data-stuck-id="' + escapeHtml(item.data.id) + '">' +
      '<div class="wf-action-needed-card-head">' +
        '<span class="wf-auto-task-subject">' + escapeHtml(senderDisplay(item.name, item.chatId)) + waitingTag + '</span>' +
        '<button type="button" class="wf-action-needed-openchat" data-open-chat="' + escapeHtml(item.chatId) + '">Open chat ›</button>' +
      '</div>' +
      '<div class="wf-auto-hint">⏱️ No reply sent for this message yet: "' + escapeHtml(String(item.data.text || '').slice(0, 160)) + '"</div>' +
      '<div class="wf-auto-hint">' + actionNeededAgeLabel(item.ageMs) + ' ago</div>' +
      '<div class="wf-auto-actions">' +
        '<button type="button" class="plain" data-stuck-action="dismiss">Dismiss</button>' +
      '</div>' +
    '</div>';
  }
  function wireActionNeededStuckIncomingCard(card) {
    const openChatBtn = card.querySelector('[data-open-chat]');
    if (openChatBtn) openChatBtn.addEventListener('click', () => { pushNav({ type: 'conversation', chatId: card.dataset.chatId }); openConversationPage(card.dataset.chatId); });
    const dismissBtn = card.querySelector('[data-stuck-action="dismiss"]');
    if (dismissBtn) dismissBtn.addEventListener('click', async () => {
      await runButtonAction(dismissBtn, () => postJsonOrThrow('/api/workforce/hr-assistant/stuck-incoming/' + encodeURIComponent(card.dataset.stuckId) + '/dismiss', {}), () => {
        closeRowWithToast(card, { title: 'Dismissed', type: 'success' });
        refreshActionNeeded();
      });
    });
  }
  // AI usage alert (2026-11, direct instruction) - alert only, never an
  // action to take beyond looking at the page; no dismiss button, it
  // simply stops appearing once the day rolls over (the underlying flag
  // is per-day - see aiUsageLog.getTodaysFiredAlert).
  function actionNeededAiUsageCardHtml(item) {
    return '<div class="wf-auto-task-card" data-ai-usage-alert="1">' +
      '<div class="wf-action-needed-card-head">' +
        '<span class="wf-auto-task-subject">💰 Today\'s live AI spend: $' + Number(item.data.liveUsd).toFixed(2) + '</span>' +
        '<button type="button" class="wf-action-needed-openchat" data-open-ai-usage="1">View AI usage ›</button>' +
      '</div>' +
      '<div class="wf-auto-hint">Passed today\'s alert threshold - alert only, AI keeps working normally.</div>' +
    '</div>';
  }
  function wireActionNeededAiUsageCard(card) {
    const openBtn = card.querySelector('[data-open-ai-usage]');
    // TASK 4 (2026-11), direct instruction - reached from deep inside the
    // panel's own Action-Needed card, a second entry point into the same
    // top-level AI usage view __hrAssistantOpenAiUsage opens - its own
    // [data-back-to-subh-settings] button still always returns to SUBH
    // Settings regardless of entry point (see that function's own
    // comment). closePanel(true): same LIVE BUG FIX as there - skips
    // closePanel's history.go rewind, which this page never pushed.
    if (openBtn) openBtn.addEventListener('click', () => {
      if (window.__hrAssistantClosePanel) window.__hrAssistantClosePanel(true);
      if (window.setView) window.setView('aiUsage', { resetHistory: true });
      loadAiUsagePage();
    });
  }
  // Live request (2026-11, direct instruction) - every system/automated
  // alert (nightly backup failure, a settings group going empty,
  // Together We Can sync failures) now lands under the SAME "Automations"
  // chip as Automated Tasks/Workflow items, each with its own real
  // reason and a working Retry/Open action - same inline-card convention
  // as actionNeededAutomationCardHtml above, not a one-off pattern.
  //
  // Nightly backup failure - "Retry now" reuses the EXACT SAME job
  // (postJsonOrThrow('/diag/full-backup/start') + pollBackupJobUntilDone)
  // the Data & Backups page's own "Backup now" button already uses - one
  // source of truth. A successful run already marks today's daily-backup
  // state 'done' server-side (fullStoreBackupService.
  // markDailyBackupDoneIfToday, called from the SAME job's own success
  // path) - that's what makes this card disappear on the next poll.
  function actionNeededBackupFailedCardHtml(item) {
    const waitingTag = item.ageMs > 2 * 60 * 60 * 1000 ? '<span class="wf-action-needed-waiting-tag">Waiting ' + actionNeededAgeLabel(item.ageMs) + '</span>' : '';
    return '<div class="wf-auto-task-card" data-backup-failed="1">' +
      '<div class="wf-action-needed-card-head">' +
        '<span class="wf-auto-task-subject">Nightly backup failed' + waitingTag + '</span>' +
        '<button type="button" class="wf-action-needed-openchat" data-open-data-backups="1">Data & backups ›</button>' +
      '</div>' +
      '<div class="wf-auto-hint">' + escapeHtml(item.data.lastError || 'Unknown error') + ' (' + (item.data.attempts || 0) + ' attempt(s), ' + escapeHtml(item.data.date || '') + ')</div>' +
      '<div class="wf-auto-hint">' + actionNeededAgeLabel(item.ageMs) + ' ago</div>' +
      '<div class="wf-auto-actions">' +
        '<button type="button" class="primary" data-backup-action="retry">Retry now</button>' +
        '<button type="button" class="plain" data-backup-action="dismiss">Dismiss</button>' +
      '</div>' +
    '</div>';
  }
  function wireActionNeededBackupFailedCard(card) {
    const openBtn = card.querySelector('[data-open-data-backups]');
    if (openBtn) openBtn.addEventListener('click', () => { if (window.__hrAssistantOpenDataBackups) window.__hrAssistantOpenDataBackups(); });
    card.querySelectorAll('[data-backup-action]').forEach((b) => {
      b.addEventListener('click', async () => {
        if (b.dataset.backupAction === 'dismiss') {
          await runButtonAction(b, () => postJsonOrThrow('/api/workforce/hr-assistant/daily-backup/dismiss', {}), () => {
            closeRowWithToast(card, { title: 'Dismissed', type: 'success' });
            refreshActionNeeded();
          });
          return;
        }
        await runButtonAction(b, async () => {
          const started = await postJsonOrThrow('/api/workforce/hr-assistant/diag/full-backup/start', {});
          return pollBackupJobUntilDone(started.jobId);
        }, () => {
          closeRowWithToast(card, { title: 'Backup completed', type: 'success' });
          refreshActionNeeded();
        }, { toastFn: (msg) => showActionToast(msg, null, 'error') });
      });
    });
  }
  // A settings group going empty is informational (go check if that's
  // expected), never a "retry" - "Open" takes the owner to Settings
  // history to investigate/restore; Dismiss reuses the existing
  // settings-health dismiss route exactly as the dedicated Settings
  // health page's own card already does.
  function actionNeededSettingsHealthCardHtml(item) {
    const waitingTag = item.ageMs > 2 * 60 * 60 * 1000 ? '<span class="wf-action-needed-waiting-tag">Waiting ' + actionNeededAgeLabel(item.ageMs) + '</span>' : '';
    return '<div class="wf-auto-task-card" data-settings-health-group="' + escapeHtml(item.data.group) + '">' +
      '<div class="wf-action-needed-card-head">' +
        '<span class="wf-auto-task-subject">"' + escapeHtml(item.data.group) + '" settings are now empty' + waitingTag + '</span>' +
        '<button type="button" class="wf-action-needed-openchat" data-open-settings-history="1">Settings history ›</button>' +
      '</div>' +
      '<div class="wf-auto-hint">Had ' + (item.data.lastKnownGoodCount || 0) + ' before - check if this is expected.</div>' +
      '<div class="wf-auto-hint">' + actionNeededAgeLabel(item.ageMs) + ' ago</div>' +
      '<div class="wf-auto-actions">' +
        '<button type="button" class="plain" data-settings-health-action="dismiss">Dismiss</button>' +
      '</div>' +
    '</div>';
  }
  function wireActionNeededSettingsHealthCard(card) {
    const openBtn = card.querySelector('[data-open-settings-history]');
    if (openBtn) openBtn.addEventListener('click', () => { if (window.__hrAssistantOpenSettingsHistory) window.__hrAssistantOpenSettingsHistory(); });
    const dismissBtn = card.querySelector('[data-settings-health-action="dismiss"]');
    if (dismissBtn) dismissBtn.addEventListener('click', async () => {
      await runButtonAction(dismissBtn, () => postJsonOrThrow('/api/workforce/hr-assistant/settings-health/' + encodeURIComponent(card.dataset.settingsHealthGroup) + '/dismiss', {}), () => {
        closeRowWithToast(card, { title: 'Dismissed', type: 'success' });
        refreshActionNeeded();
      });
    });
  }
  // Together We Can sync failure - "Retry" re-runs the sync directly from
  // this card (same /sync-now route the Integrations page's own "Sync
  // data now"/Retry button calls); "Open Integrations ›" navigates to the
  // real page (a plain top-level ☰-menu dashboard view in workforce.js,
  // not part of this panel) - closes this panel first, then calls
  // workforce.js's own global setView, same as any other cross-script
  // open-page call in this file (e.g. window.__hrAssistantOpenCompanyDetails
  // pattern, just in the other direction since this page lives outside
  // the panel). sync-now always resolves HTTP 200 even on a DOMAIN
  // failure (ok:false) - postJsonOrThrow only throws on a real HTTP/`error`
  // failure, so the real ok/reason check happens inside onSuccess here,
  // never assumed from "the request didn't throw".
  function actionNeededTwcFailedCardHtml(item) {
    const waitingTag = item.ageMs > 2 * 60 * 60 * 1000 ? '<span class="wf-action-needed-waiting-tag">Waiting ' + actionNeededAgeLabel(item.ageMs) + '</span>' : '';
    const detail = item.data.httpStatus ? (' (HTTP ' + item.data.httpStatus + (item.data.responseBodyText ? ': ' + item.data.responseBodyText : '') + ')') : '';
    return '<div class="wf-auto-task-card" data-twc-failed="1">' +
      '<div class="wf-action-needed-card-head">' +
        '<span class="wf-auto-task-subject">Together We Can sync failed' + waitingTag + '</span>' +
        '<button type="button" class="wf-action-needed-openchat" data-open-integrations="1">Integrations ›</button>' +
      '</div>' +
      '<div class="wf-auto-hint">' + escapeHtml((item.data.reason || 'Unknown error') + detail) + '</div>' +
      '<div class="wf-auto-hint">' + actionNeededAgeLabel(item.ageMs) + ' ago</div>' +
      '<div class="wf-auto-actions">' +
        '<button type="button" class="primary" data-twc-action="retry">Retry</button>' +
      '</div>' +
    '</div>';
  }
  function wireActionNeededTwcFailedCard(card) {
    const openBtn = card.querySelector('[data-open-integrations]');
    if (openBtn) openBtn.addEventListener('click', () => {
      if (window.__hrAssistantClosePanel) window.__hrAssistantClosePanel();
      if (window.setView) window.setView('integrations', { resetHistory: true });
    });
    const retryBtn = card.querySelector('[data-twc-action="retry"]');
    if (retryBtn) retryBtn.addEventListener('click', async () => {
      await runButtonAction(retryBtn, () => postJsonOrThrow('/api/workforce/hr-assistant/together-we-can/sync-now', {}), (r) => {
        refreshActionNeeded();
        if (r && r.ok) closeRowWithToast(card, { title: 'Synced ✓ ' + r.employeeCount + ' employees', type: 'success' });
        else showActionToast('Still failing: ' + ((r && r.reason) || 'unknown error'), null, 'error');
      }, { toastFn: (msg) => showActionToast(msg, null, 'error') });
    });
  }
  // Point 6 (2026-11), direct instruction - "60-second latency watchdog ->
  // red Action-needed card". Same self-clearing, no-Dismiss-button shape
  // as the escalated-confirmation card right above (the server-side
  // marker disappears on its own the moment SUBH actually replies) -
  // styled critical/red per the explicit ask, unlike that one.
  // UI fix (2026-12), direct instruction, point 5 - a send the (e)
  // frequency breaker paused, or one held back because neither KV nor the
  // local fallback could durably record it first - never silently
  // dropped. Shows the real recipient, the exact message, and the reason,
  // with "Send anyway" (forces it through, bypassing the guard) and
  // "Dismiss" (clears the card without sending) - same card shape as
  // every other actionable Action-needed item here.
  const BLOCKED_SEND_REASON_LABEL = {
    frequency_breaker: 'Paused: more than 3 messages to this recipient in 10 minutes (possible loop)',
    content_dedup: 'Paused: the exact same message was already sent to this recipient within 6 hours',
    storage_failure: 'Held: could not durably save this before sending (data storage issue)'
  };
  function actionNeededBlockedSendCardHtml(item) {
    const reasonLabel = BLOCKED_SEND_REASON_LABEL[item.data.reason] || item.data.detail || 'A send was held back';
    return '<div class="wf-auto-task-card wf-auto-task-card--critical" data-chat-id="' + escapeHtml(item.chatId) + '" data-blocked-send-id="' + escapeHtml(item.data.id) + '">' +
      '<div class="wf-action-needed-card-head">' +
        '<span class="wf-auto-task-subject">🔴 Send held back: ' + escapeHtml(senderDisplay(item.name, item.chatId)) + '</span>' +
        '<button type="button" class="wf-action-needed-openchat" data-open-chat="' + escapeHtml(item.chatId) + '">Open chat ›</button>' +
      '</div>' +
      '<div class="wf-auto-hint">' + escapeHtml(reasonLabel) + '</div>' +
      '<div class="wf-auto-hint" style="white-space:pre-wrap;">' + escapeHtml(item.data.replyText || '') + '</div>' +
      '<div class="wf-auto-hint">' + actionNeededAgeLabel(item.ageMs) + ' ago</div>' +
      '<div class="wf-auto-actions">' +
        '<button type="button" class="primary" data-blocked-send-action="send">Send anyway</button>' +
        '<button type="button" class="plain" data-blocked-send-action="dismiss">Dismiss</button>' +
      '</div>' +
    '</div>';
  }
  function wireActionNeededBlockedSendCard(card) {
    const openChatBtn = card.querySelector('[data-open-chat]');
    if (openChatBtn) openChatBtn.addEventListener('click', () => { pushNav({ type: 'conversation', chatId: card.dataset.chatId }); openConversationPage(card.dataset.chatId); });
    const id = card.dataset.blockedSendId;
    card.querySelectorAll('[data-blocked-send-action]').forEach((b) => {
      b.addEventListener('click', async () => {
        const action = b.dataset.blockedSendAction;
        const path = action === 'send' ? '/send-anyway' : '/dismiss';
        await runButtonAction(b, () => postJsonOrThrow('/api/workforce/hr-assistant/blocked-sends/' + encodeURIComponent(id) + path, {}), () => {
          closeRowWithToast(card, { title: action === 'send' ? 'Sent ✓' : 'Dismissed', type: 'success' });
          refreshActionNeeded();
        });
      });
    });
  }
  function actionNeededReplyLatencyWatchdogCardHtml(item) {
    const w = item.data || {};
    const overdueSec = typeof w.arrivedAt === 'number' ? Math.max(0, Math.round((Date.now() - w.arrivedAt) / 1000)) : null;
    return '<div class="wf-auto-task-card wf-auto-task-card--critical" data-chat-id="' + escapeHtml(item.chatId) + '">' +
      '<div class="wf-action-needed-card-head">' +
        '<span class="wf-auto-task-subject">🔴 No reply in 60+ seconds: ' + escapeHtml(item.name || item.chatId) + '</span>' +
        '<button type="button" class="wf-action-needed-openchat" data-open-chat="' + escapeHtml(item.chatId) + '">Open chat ›</button>' +
      '</div>' +
      '<div class="wf-auto-hint">' + (overdueSec !== null ? ('Still unanswered ' + overdueSec + 's and counting') : 'Still unanswered') + '</div>' +
    '</div>';
  }
  function actionNeededCardHtml(item) {
    if (item.kind === 'automation_missed_run' || item.kind === 'automation_first_run') return actionNeededAutomationCardHtml(item);
    if (item.kind === 'hr_note_escalated') return actionNeededHrNoteEscalatedCardHtml(item);
    if (item.kind === 'blocked_send') return actionNeededBlockedSendCardHtml(item);
    if (item.kind === 'reply_latency_watchdog') return actionNeededReplyLatencyWatchdogCardHtml(item);
    if (item.kind === 'data_access_notice') return actionNeededDataAccessNoticeCardHtml(item);
    if (item.kind === 'system_health_alert') return actionNeededSystemHealthCardHtml(item);
    if (item.kind === 'ai_fallback_alert') return actionNeededAiFallbackCardHtml(item);
    if (item.kind === 'stuck_incoming') return actionNeededStuckIncomingCardHtml(item);
    if (item.kind === 'ai_usage_alert') return actionNeededAiUsageCardHtml(item);
    if (item.kind === 'daily_backup_failed') return actionNeededBackupFailedCardHtml(item);
    if (item.kind === 'settings_group_empty') return actionNeededSettingsHealthCardHtml(item);
    if (item.kind === 'together_we_can_failed') return actionNeededTwcFailedCardHtml(item);
    const waitingTag = item.ageMs > 2 * 60 * 60 * 1000 ? '<span class="wf-action-needed-waiting-tag">Waiting ' + actionNeededAgeLabel(item.ageMs) + '</span>' : '';
    return '<div class="wf-auto-task-card" data-chat-id="' + escapeHtml(item.chatId) + '">' +
      '<div class="wf-action-needed-card-head">' +
        '<span class="wf-auto-task-subject">' + escapeHtml(senderDisplay(item.name, item.chatId)) + waitingTag + '</span>' +
        '<button type="button" class="wf-action-needed-openchat" data-open-chat="' + escapeHtml(item.chatId) + '">Open chat ›</button>' +
      '</div>' +
      '<div class="wf-auto-hint">' + actionNeededAgeLabel(item.ageMs) + ' ago</div>' +
      buildConvoActions(miniConvoForActionItem(item)) +
    '</div>';
  }
  function wireActionNeededCard(card, chatId) {
    if (card.dataset.automationId) { wireActionNeededAutomationCard(card); return; }
    if (card.dataset.escalationId) { wireActionNeededHrNoteEscalatedCard(card); return; }
    if (card.dataset.blockedSendId) { wireActionNeededBlockedSendCard(card); return; }
    if (card.dataset.dataAccessNoticeId) { wireActionNeededDataAccessNoticeCard(card); return; }
    if (card.dataset.healthAlert) { wireActionNeededSystemHealthCard(card); return; }
    if (card.dataset.aiFallbackAlert) { wireActionNeededAiFallbackCard(card); return; }
    if (card.dataset.stuckId) { wireActionNeededStuckIncomingCard(card); return; }
    if (card.dataset.aiUsageAlert) { wireActionNeededAiUsageCard(card); return; }
    if (card.dataset.backupFailed) { wireActionNeededBackupFailedCard(card); return; }
    if (card.dataset.settingsHealthGroup) { wireActionNeededSettingsHealthCard(card); return; }
    if (card.dataset.twcFailed) { wireActionNeededTwcFailedCard(card); return; }
    const openChatBtn = card.querySelector('[data-open-chat]');
    if (openChatBtn) openChatBtn.addEventListener('click', () => { pushNav({ type: 'conversation', chatId }); openConversationPage(chatId); });
    card.querySelectorAll('[data-approval-action]').forEach((b) => {
      b.addEventListener('click', async () => {
        const action = b.dataset.approvalAction;
        const group = b.closest('.wf-convo-action-group');
        if (action === 'edit-toggle') { enterCardEditMode(group); return; }
        let selectedIndex = null;
        if (action === 'approve') {
          const checked = card.querySelector('input[name="wf-approval-candidate-' + CSS.escape(b.dataset.approvalId) + '"]:checked');
          if (checked) selectedIndex = Number(checked.value);
        }
        const editedText = group.dataset.editedText || null;
        await runButtonAction(b, () => postJsonOrThrow('/api/workforce/hr-assistant/whatsapp-approval', { id: b.dataset.approvalId, action, selectedIndex, editedText }), () => {
          closeRowWithToast(card, { title: action === 'reject' ? 'Declined' : 'Sent ✓', type: 'success' });
          pollCommsSummary();
          refreshActionNeeded();
        });
      });
    });
    card.querySelectorAll('[data-draft-action]').forEach((b) => {
      b.addEventListener('click', async () => {
        const action = b.dataset.draftAction;
        const group = b.closest('.wf-convo-action-group');
        if (action === 'edit-toggle') { enterCardEditMode(group); return; }
        const editedText = group.dataset.editedText || null;
        const requestFn = action === 'skip'
          ? () => postJsonOrThrow('/api/workforce/hr-assistant/whatsapp-reply', { contactId: chatId, action: 'skip' })
          : () => postJsonOrThrow('/api/workforce/hr-assistant/whatsapp-reply', { contactId: chatId, action: 'send', editedText });
        await runButtonAction(b, requestFn, () => {
          closeRowWithToast(card, { title: action === 'skip' ? 'Skipped' : 'Sent ✓', type: 'success' });
          pollCommsSummary();
          refreshActionNeeded();
        });
      });
    });
    card.querySelectorAll('[data-followup-action]').forEach((b) => {
      b.addEventListener('click', async () => {
        await runButtonAction(b, () => postJsonOrThrow('/api/workforce/hr-assistant/whatsapp-followup-done', { chatId }), () => {
          closeRowWithToast(card, { title: 'Marked done ✓', type: 'success' });
          pollCommsSummary();
          refreshActionNeeded();
        });
      });
    });
    card.querySelectorAll('[data-document-action]').forEach((b) => {
      b.addEventListener('click', async () => {
        await runButtonAction(b, () => postJsonOrThrow('/api/workforce/hr-assistant/whatsapp-document-done', { chatId }), () => {
          closeRowWithToast(card, { title: 'Marked done ✓', type: 'success' });
          pollCommsSummary();
          refreshActionNeeded();
        });
      });
    });
    card.querySelectorAll('[data-hrconfirm-action]').forEach((b) => {
      b.addEventListener('click', async () => {
        const group = b.closest('.wf-convo-action-group');
        const id = group && group.dataset.hrconfirmId;
        const decision = b.dataset.hrconfirmAction;
        await runButtonAction(b, () => postJsonOrThrow('/api/workforce/hr-assistant/whatsapp-hr-confirmation-resolve', { id, decision }), () => {
          closeRowWithToast(card, { title: decision === 'ask_again' ? 'Asked again ✓' : 'Resolved ✓', type: 'success' });
          pollCommsSummary();
          refreshActionNeeded();
        });
      });
    });
    wireNeverAutoToggles(card);
  }
  let actionNeededItemsCache = [];
  // SPEED FIX (2026-11, direct instruction) - distinguishes "never loaded
  // yet this session" from "loaded, and genuinely empty", so showActionNeeded
  // below knows whether actionNeededItemsCache is real data worth painting
  // immediately or just its unset default.
  let actionNeededLoadedOnce = false;
  // Task 6 (2026-10-29) - LIVE BUG: this rebuilt the ENTIRE list's innerHTML
  // (tearing down and recreating every card + re-attaching every listener)
  // on every single 12s poll tick while this page was open, REGARDLESS of
  // whether anything actually changed - loadActionNeeded/pollCommsSummary
  // calls this unconditionally. On a real device with a real list this is
  // exactly what reads as "hangs"/"needs two taps"/"the screen jumps like
  // it's reloading": a tap mid-gesture can land on a DOM node a poll tick
  // destroys and rebuilds out from under it, and typing into an edit
  // textarea gets silently wiped by the next tick. Same fingerprint-skip
  // technique already used by Reminders' own list (lastRemListFingerprint)
  // and the WhatsApp list (renderWaListLive) - ageMs is excluded from the
  // fingerprint on purpose (it drifts every second on its own and would
  // never let two ticks compare equal even with nothing really changed).
  let lastActionNeededFingerprint = null;
  function actionNeededFingerprint(filter, items) {
    return filter + '::' + items.map((it) => { const { ageMs, ...stable } = it; return JSON.stringify(stable); }).join('\u0002');
  }
  function renderActionNeeded() {
    if (!actionNeededList) return;
    const counts = { all: actionNeededItemsCache.length, data_requests: 0, approvals: 0, automations: 0 };
    actionNeededItemsCache.forEach((it) => { counts[it.category] = (counts[it.category] || 0) + 1; });
    if (actionNeededChips) {
      actionNeededChips.querySelectorAll('[data-filter]').forEach((chip) => {
        const countEl = chip.querySelector('[data-count]');
        if (countEl) countEl.textContent = counts[chip.dataset.filter] || 0;
        chip.classList.toggle('on', chip.dataset.filter === actionNeededFilter);
      });
    }
    const filtered = actionNeededFilter === 'all' ? actionNeededItemsCache : actionNeededItemsCache.filter((it) => it.category === actionNeededFilter);
    const fp = actionNeededFingerprint(actionNeededFilter, filtered);
    if (fp === lastActionNeededFingerprint) return;
    lastActionNeededFingerprint = fp;
    if (!filtered.length) { actionNeededList.innerHTML = '<div class="wf-rem-empty">Nothing waiting on you right now.</div>'; return; }
    // Task 7 (2026-11) - filtered arrives oldest-first (listActionNeededItems'
    // own canonical sort) - reversed here, display-only, same as
    // buildConvoActions above, so the newest item is always on top.
    actionNeededList.innerHTML = filtered.slice().reverse().map(actionNeededCardHtml).join('');
    actionNeededList.querySelectorAll('.wf-auto-task-card').forEach((card) => wireActionNeededCard(card, card.dataset.chatId));
  }
  async function loadActionNeeded() {
    try {
      const r = await fetch('/api/workforce/hr-assistant/action-needed').then((res) => res.json());
      actionNeededItemsCache = r.items || [];
      actionNeededLoadedOnce = true;
      setCountBadge(actionNeededBadge, actionNeededItemsCache.length);
      if (panelView === 'actionNeeded') renderActionNeeded();
    } catch (err) { /* keep showing whatever was last known */ }
  }
  // Called from the 12s comms poll (live refresh, Task 6 requirement) and
  // right after any action-needed card's own action succeeds.
  function refreshActionNeeded() { loadActionNeeded(); }
  // SPEED FIX (2026-11, direct instruction) - actionNeededItemsCache is
  // already kept warm continuously by the 12s comms poll above (which
  // calls loadActionNeeded() unconditionally, regardless of which page is
  // actually on screen, and fires immediately on panel/script load too),
  // so by the time this page is actually tapped into the data is very
  // likely already sitting there - this used to ignore that and always
  // block on a fresh fetch before painting anything. Renders the warm
  // cache instantly now; the fetch below still always runs in the
  // background to correct it if anything changed since.
  function showActionNeeded() {
    setPanelView('actionNeeded');
    if (actionNeededLoadedOnce) renderActionNeeded();
    else if (actionNeededList) actionNeededList.innerHTML = '<div class="wf-skeleton-list"><div class="wf-skeleton-row"></div><div class="wf-skeleton-row"></div></div>';
    loadActionNeeded();
  }
  if (actionNeededBtn) actionNeededBtn.addEventListener('click', () => { pushNav({ type: 'actionNeeded' }); showActionNeeded(); });
  if (actionNeededChips) {
    actionNeededChips.querySelectorAll('[data-filter]').forEach((chip) => {
      chip.addEventListener('click', () => { actionNeededFilter = chip.dataset.filter; renderActionNeeded(); });
    });
  }

  // Stale-while-revalidate (speed fix): renders whatever's already cached
  // (usually warm from the 30s badge poll) instantly, with no spinner,
  // then always still fetches fresh data in the background and re-renders
  // when it lands - so the page is never more than one poll cycle stale
  // and a slow/failed fetch never leaves it blank. Only a true cold start
  // (nothing cached yet) shows the skeleton placeholder.
  async function loadCommsPage() {
    refreshAttnBadge(); // fire-and-forget, independent of the mails/WhatsApp render below
    loadSiteAliasesBadge(); // fire-and-forget, same reasoning
    loadDeptAliasesBadge(); // fire-and-forget, same reasoning
    loadCompanyLocAliasesBadge(); // fire-and-forget, same reasoning
    // SPEED FIX (2026-11, direct instruction) - same "fire-and-forget the
    // instant Important Communications opens" convention as the 3 lines
    // above, warming the 3 sub-pages one tap further in (WhatsApp/
    // Attendance Requests/Templates) that otherwise each always paid a
    // full live round trip on first tap even after gaining a cache-first
    // shape - same bug shape as the original Data access fix, just one
    // hub level deeper. All 3 reuse their own page's real load function
    // (never a separate fetch path) and are safe to run while that page
    // is hidden - exactly how loadAutomationsBadgeAndList(false) already
    // warms Automated Tasks from showReminders().
    loadWaAllFirstPage();
    loadAttendanceRequests();
    loadTemplatesPage();
    if (pageDataCache.comms) renderCommsData(pageDataCache.comms);
    let data;
    try {
      const resp = await fetch('/api/workforce/hr-assistant/communications-summary');
      data = await resp.json();
      pageDataCache.comms = data;
      pageDataCache.commsAt = Date.now();
    } catch (err) {
      if (pageDataCache.comms) return; // keep showing the still-valid cached render
      data = { importantMailsCount: 0, whatsappItems: [], importantWhatsappCount: 0, systemNotices: [] };
    }
    if (panelView !== 'commsHub') return; // navigated away before the fetch resolved
    renderCommsData(data);
  }

  function showHome() {
    setPanelView('home');
  }

  function showCommsHub() {
    setPanelView('commsHub');
    loadCommsPage();
  }

  // Status line per aCase/outcome - a short, honest "what SUBH did" read
  // rather than the raw internal enum values.
  function convoStatusLine(lastOutcome) {
    if (!lastOutcome) return null;
    const { aCase, outcome } = lastOutcome;
    if (outcome === 'sent') return { text: 'SUBH: auto-replied', tone: 'resolved' };
    if (outcome === 'draft_mode') return { text: 'SUBH: draft ready - needs your review', tone: 'waiting' };
    // 'send_failed' is now the INTERIM state (a retry is already queued
    // ~60s out, see sendOrReportAutoReply) - 'not_delivered' is the final
    // state after that retry also failed, matching the per-bubble "Not
    // delivered" flag's own wording above.
    if (outcome === 'send_failed') return { text: 'SUBH: send failed - retrying', tone: 'waiting' };
    if (outcome === 'not_delivered') return { text: 'SUBH: Not delivered - escalated', tone: 'escalated' };
    if (outcome === 'never_auto_pending') return { text: 'SUBH: waiting for your review', tone: 'waiting' };
    if (aCase === 'holding') return { text: 'SUBH: waiting for your answer', tone: 'waiting' };
    return null;
  }

  async function postJson(url, body) {
    const resp = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    let data = {};
    try { data = await resp.json(); } catch (err) { /* ignore */ }
    return { ok: resp.ok, data };
  }
  // Wraps postJson so a failed response THROWS (for runButtonAction's own
  // try/catch) instead of silently returning {ok:false}.
  async function postJsonOrThrow(url, body) {
    const r = await postJson(url, body);
    if (!r.ok) {
      const err = new Error((r.data && r.data.error) || 'Request failed.');
      // A machine-readable error code (2026-11), when the server sends one
      // (e.g. "no_mapping") - purely additive, every existing catch site
      // here only ever reads err.message, never err.code.
      if (r.data && r.data.code) err.code = r.data.code;
      // PART C item 3 (2026-11) - same additive convention, for
      // send-test-letter's own needsCompanyDetails flag.
      if (r.data && r.data.needsCompanyDetails) err.needsCompanyDetails = true;
      throw err;
    }
    return r.data;
  }

  // ---------- Generic button-action feedback (tap -> spinner -> success/
  // error, never freezes the page) ----------
  // Every action button across the SUBH panel (approval Send/Decline,
  // draft Send/Edit/Skip, follow-up/document Mark done, reminder-detail
  // Mark done/Edit/Cancel/Undo/Snooze, the Add/Edit Reminder sheet's Save,
  // the reminder row's own checkbox) goes through this: disables ONLY
  // that one button (everything else on the page, including other cards
  // mid-request, stays fully usable - no full-page loader, no re-render
  // of the whole list). The button keeps its own real size/shape the
  // whole time (per direct instruction - never shrinks to a circle);
  // only the label/background change: a centered spinner replaces the
  // (hidden, not removed) label while loading, then a brief green
  // checkmark before `onSuccess` runs (card removal/navigation/toast), or
  // red with "Retry" on error - card/row untouched, nothing lost, and
  // tapping "Retry" (same button, re-enabled, same click listener) just
  // runs it again.
  async function runButtonAction(btn, requestFn, onSuccess, opts) {
    opts = opts || {};
    const toast = opts.toastFn || ((msg) => showActionToast(msg, null, 'error'));
    if (!btn || btn.classList.contains('is-loading')) return;
    btn.disabled = true;
    btn.classList.remove('is-error', 'is-success');
    btn.classList.add('is-loading');
    try {
      const result = await requestFn();
      btn.classList.remove('is-loading');
      btn.classList.add('is-success');
      await new Promise((resolve) => setTimeout(resolve, 550));
      if (onSuccess) await onSuccess(result);
      // Opt-in only (reminderService's own Mark done/Send/etc. all keep the
      // default "stays disabled + green" behavior, since their row/card
      // normally disappears right after) - a button the owner taps
      // repeatedly on the SAME page (Ask SUBH, Send test, Save - once it's
      // been reopened later) needs to return to its idle, re-clickable
      // state instead, or it silently eats every click after the first.
      if (opts.resetAfterSuccess) { btn.classList.remove('is-success'); btn.disabled = false; }
    } catch (err) {
      btn.classList.remove('is-loading');
      btn.classList.add('is-error');
      btn.disabled = false;
      // Second arg (the raw error) is new (2026-11) and purely additive -
      // every existing toastFn only takes (msg), so passing a 2nd param
      // they never declared changes nothing for them.
      toast((err && err.message) || 'Something went wrong - tap Retry.', err);
    }
  }
  // Exposed (2026-12, Task B) so OTHER client scripts loaded on the same
  // page (attendance-payroll.js, workforce.js) can reuse this exact
  // tap -> spinner -> success/error behavior on their own server-request
  // buttons instead of each hand-rolling their own - one shared helper,
  // same convention as every other window.__hrAssistant* export below.
  // Byte-identical behavior for every existing internal call above, which
  // keep calling the local `runButtonAction` name unchanged.
  window.__hrAssistantRunButtonAction = runButtonAction;
  // Fades + collapses a card out of the DOM in place - never touches any
  // OTHER card and never re-fetches/re-renders the whole list.
  function dismissCard(card) {
    if (!card) return;
    card.classList.add('wf-card-exit');
    setTimeout(() => card.remove(), 320);
  }

  // Inline edit mode for an approval/draft card's free-text preview (no
  // browser prompt()/confirm()/alert() dialogs anywhere in SUBH). Swaps
  // the preview span for a textarea + Save/Cancel row; Save stores the
  // edited text on the card itself (dataset.editedText, read by the Send
  // handler below instead of re-prompting) and restores the plain preview
  // look; Cancel restores the original text untouched. Shared by both
  // approval and draft cards since both share the same "preview span +
  // actions row" shape (see buildConvoActions) - never wired for a
  // multi-candidate approval card, which has no free-text preview to edit.
  function enterCardEditMode(card) {
    if (!card || card.dataset.editing === '1') return;
    const preview = card.querySelector('[data-role="preview"]');
    const actionsRow = card.querySelector('[data-role="actions"]');
    if (!preview || !actionsRow) return;
    card.dataset.editing = '1';
    const originalText = card.dataset.editedText || preview.textContent;
    actionsRow.style.display = 'none';
    const textarea = document.createElement('textarea');
    textarea.className = 'wf-convo-edit-textarea';
    textarea.value = originalText;
    preview.replaceWith(textarea);
    const editRow = document.createElement('span');
    editRow.className = 'wf-convo-action-row wf-convo-edit-row';
    editRow.innerHTML =
      '<button type="button" class="wf-convo-action-btn outline" data-edit-cancel>Cancel</button>' +
      '<button type="button" class="wf-convo-action-btn primary" data-edit-save>Save</button>';
    textarea.insertAdjacentElement('afterend', editRow);
    textarea.focus();
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    function exit(finalText, saved) {
      const newPreview = document.createElement('span');
      newPreview.className = 'wf-convo-action-preview';
      newPreview.dataset.role = 'preview';
      newPreview.textContent = finalText;
      textarea.replaceWith(newPreview);
      editRow.remove();
      actionsRow.style.display = '';
      card.dataset.editing = '';
      if (saved) card.dataset.editedText = finalText;
    }
    editRow.querySelector('[data-edit-cancel]').addEventListener('click', () => exit(originalText, false));
    editRow.querySelector('[data-edit-save]').addEventListener('click', () => exit(textarea.value.trim() || originalText, true));
  }

  // In-app confirm, no browser confirm() dialogs anywhere in SUBH (item 4
  // of the UI-polish request explicitly covers "any other alert/confirm/
  // prompt" beyond just the approval card). Built once, reused for every
  // destructive confirmation; resolves true (Confirm tapped) or false
  // (Cancel or backdrop tapped) - callers `await` it exactly like the
  // browser dialog they replace.
  let confirmOverlayEl = null;
  function showConfirmDialog(message, opts) {
    opts = opts || {};
    if (!confirmOverlayEl) {
      confirmOverlayEl = document.createElement('div');
      confirmOverlayEl.className = 'wf-confirm-overlay';
      confirmOverlayEl.innerHTML =
        '<div class="wf-confirm-box">' +
          '<p class="wf-confirm-text"></p>' +
          '<div class="wf-confirm-row">' +
            '<button type="button" class="wf-convo-action-btn outline" data-confirm-cancel>Cancel</button>' +
            '<button type="button" class="wf-convo-action-btn danger" data-confirm-ok>Confirm</button>' +
          '</div>' +
        '</div>';
      document.body.appendChild(confirmOverlayEl);
    }
    confirmOverlayEl.querySelector('.wf-confirm-text').textContent = message;
    const okBtn = confirmOverlayEl.querySelector('[data-confirm-ok]');
    okBtn.textContent = opts.confirmLabel || 'Confirm';
    confirmOverlayEl.classList.add('open');
    return new Promise((resolve) => {
      const cancelBtn = confirmOverlayEl.querySelector('[data-confirm-cancel]');
      function cleanup(result) {
        confirmOverlayEl.classList.remove('open');
        okBtn.onclick = null;
        cancelBtn.onclick = null;
        confirmOverlayEl.onclick = null;
        resolve(result);
      }
      okBtn.onclick = () => cleanup(true);
      cancelBtn.onclick = () => cleanup(false);
      confirmOverlayEl.onclick = (e) => { if (e.target === confirmOverlayEl) cleanup(false); };
    });
  }

  // LIVE INCIDENT (2026-12), direct instruction - "Add approver" picker
  // for an Attendance request card with none named yet: type-to-search
  // (debounced, server-side fuzzy match - see GET .../employee-search),
  // tap a result to pick it. Resolves to {name, phone} or null (cancelled),
  // same shape showConfirmDialog's own boolean result is read by its
  // callers - never a separate modal-state variable the caller has to
  // track itself.
  let approverPickerOverlayEl = null;
  function showApproverPickerDialog() {
    if (!approverPickerOverlayEl) {
      approverPickerOverlayEl = document.createElement('div');
      approverPickerOverlayEl.className = 'wf-confirm-overlay';
      approverPickerOverlayEl.innerHTML =
        '<div class="wf-confirm-box wf-approver-picker-box">' +
          '<p class="wf-confirm-text">Add approver</p>' +
          '<input type="text" class="wf-approver-picker-input" placeholder="Type a name...">' +
          '<div class="wf-approver-picker-results wf-rem-list"></div>' +
          '<div class="wf-confirm-row">' +
            '<button type="button" class="wf-convo-action-btn outline" data-picker-cancel>Cancel</button>' +
          '</div>' +
        '</div>';
      document.body.appendChild(approverPickerOverlayEl);
    }
    const input = approverPickerOverlayEl.querySelector('.wf-approver-picker-input');
    const results = approverPickerOverlayEl.querySelector('.wf-approver-picker-results');
    const cancelBtn = approverPickerOverlayEl.querySelector('[data-picker-cancel]');
    input.value = '';
    results.innerHTML = '';
    approverPickerOverlayEl.classList.add('open');
    setTimeout(() => input.focus(), 0);
    return new Promise((resolve) => {
      let debounceTimer = null;
      function cleanup(result) {
        approverPickerOverlayEl.classList.remove('open');
        input.oninput = null;
        cancelBtn.onclick = null;
        approverPickerOverlayEl.onclick = null;
        clearTimeout(debounceTimer);
        resolve(result);
      }
      cancelBtn.onclick = () => cleanup(null);
      approverPickerOverlayEl.onclick = (e) => { if (e.target === approverPickerOverlayEl) cleanup(null); };
      input.oninput = () => {
        clearTimeout(debounceTimer);
        const q = input.value.trim();
        if (!q) { results.innerHTML = ''; return; }
        debounceTimer = setTimeout(async () => {
          let items = [];
          try {
            const resp = await fetch('/api/workforce/hr-assistant/employee-search?q=' + encodeURIComponent(q));
            const data = await resp.json();
            items = data.items || [];
          } catch (err) { items = []; }
          results.innerHTML = items.length
            ? items.map((it) => '<div class="wf-rem-row wf-approver-picker-result" data-phone="' + escapeHtml(it.phone) + '" data-name="' + escapeHtml(it.name) + '">' + escapeHtml(it.name) + (it.department ? ' · ' + escapeHtml(it.department) : '') + '</div>').join('')
            : '<div class="wf-rem-empty">No match.</div>';
          results.querySelectorAll('.wf-approver-picker-result').forEach((row) => {
            row.onclick = () => cleanup({ name: row.dataset.name, phone: row.dataset.phone });
          });
        }, 250);
      };
    });
  }

  // One action group PER OUTSTANDING ITEM, never collapsed to "the first
  // one" - found live (see getWhatsappConversation's own comment) that a
  // single WhatsApp number can carry several pending approvals for
  // different named requesters at once, which an earlier version of this
  // function silently reduced to just one. A group whose item names a
  // requester different from the conversation's own header name says so
  // explicitly ("For: <name>"), so approving/rejecting the right one is
  // never a guess.
  function forLabel(itemName, convoName) {
    return (itemName && itemName !== convoName) ? ('<span class="wf-convo-action-for">For: ' + escapeHtml(itemName) + '</span>') : '';
  }

  function buildConvoActions(convo) {
    const groups = [];
    // Task 7 (2026-11) LIVE BUG FIX: convo.pendingApprovals arrives
    // oldest-first (listPendingApprovals' own canonical sort, relied on
    // elsewhere and left unchanged) - reversed here, display-only, so the
    // newest request's card renders FIRST/on top of the stack, not last/
    // at the bottom underneath older ones.
    (convo.pendingApprovals || []).slice().reverse().forEach((a) => {
      // A grouped multi-candidate approval (several name matches for one
      // contact-number request, see queueMultiCandidateContactApproval)
      // renders as ONE card with a radio list instead of the plain
      // preview text - Send uses whichever candidate is selected (first
      // one checked by default).
      const hasCandidates = Array.isArray(a.candidates) && a.candidates.length > 1;
      const bodyHtml = hasCandidates
        ? '<div class="wf-convo-approval-candidates">' +
            a.candidates.map((c, i) =>
              '<label class="wf-convo-approval-candidate">' +
                '<input type="radio" name="wf-approval-candidate-' + escapeHtml(a.id) + '" value="' + i + '"' + (i === 0 ? ' checked' : '') + '>' +
                '<span>' + escapeHtml(c.name) + ' — ' + escapeHtml(c.department) + '</span>' +
              '</label>'
            ).join('') +
          '</div>'
        : '<span class="wf-convo-action-preview" data-role="preview">' + escapeHtml(a.error ? ('Could not prepare an answer: ' + a.error) : (a.text || '')) + '</span>';
      // Own Aadhaar/PAN exception - a visibly distinct warning label, and
      // Edit is never offered at all (spec: "Keep the Edit option off for
      // the Aadhaar/PAN value") - the only two actions are Send (sends the
      // exact prepared text, unedited) and Decline.
      const isSensitiveId = Boolean(a.sensitiveIdRequest);
      const actionLabel = isSensitiveId
        ? '⚠️ Own ' + escapeHtml(a.sensitiveIdFieldLabel || 'ID') + ' request'
        : 'Pending data request approval';
      groups.push(
        '<div class="wf-convo-action-group' + (isSensitiveId ? ' wf-convo-action-sensitive' : '') + '" data-action-type="approval">' +
          '<span class="wf-convo-action-label">' + actionLabel + '</span>' +
          forLabel(a.name, convo.name) +
          bodyHtml +
          (a.error ? '' :
            '<span class="wf-convo-action-row" data-role="actions">' +
              '<button type="button" class="wf-convo-action-btn primary" data-approval-action="approve" data-approval-id="' + escapeHtml(a.id) + '">Send</button>' +
              (hasCandidates || isSensitiveId ? '' : '<button type="button" class="wf-convo-action-btn text" data-approval-action="edit-toggle" data-approval-id="' + escapeHtml(a.id) + '">Edit</button>') +
              '<button type="button" class="wf-convo-action-btn danger" data-approval-action="reject" data-approval-id="' + escapeHtml(a.id) + '">Decline</button>' +
            '</span>'
          ) +
        '</div>'
      );
    });
    (convo.pendingDrafts || []).forEach((d) => {
      groups.push(
        '<div class="wf-convo-action-group" data-action-type="draft" data-contact-id="' + escapeHtml(d.contactId) + '">' +
          '<span class="wf-convo-action-label">Pending draft reply</span>' +
          forLabel(d.name, convo.name) +
          '<span class="wf-convo-action-preview" data-role="preview">' + escapeHtml(d.draftReply || '') + '</span>' +
          '<span class="wf-convo-action-row" data-role="actions">' +
            '<button type="button" class="wf-convo-action-btn primary" data-draft-action="send">Send</button>' +
            '<button type="button" class="wf-convo-action-btn text" data-draft-action="edit-toggle">Edit</button>' +
            '<button type="button" class="wf-convo-action-btn danger" data-draft-action="skip">Skip</button>' +
          '</span>' +
        '</div>'
      );
    });
    (convo.openFollowups || []).forEach((f) => {
      groups.push(
        '<div class="wf-convo-action-group" data-action-type="followup">' +
          '<span class="wf-convo-action-label">Open follow-up</span>' +
          forLabel(f.name, convo.name) +
          '<span class="wf-convo-action-preview">' + escapeHtml(f.summary || '') + '</span>' +
          '<span class="wf-convo-action-row"><button type="button" class="wf-convo-action-btn primary" data-followup-action="done">Mark done</button></span>' +
        '</div>'
      );
    });
    (convo.pendingDocuments || []).forEach((doc) => {
      groups.push(
        '<div class="wf-convo-action-group" data-action-type="document">' +
          '<span class="wf-convo-action-label">Document received</span>' +
          '<span class="wf-convo-action-preview">Sent a file for ' + escapeHtml(doc.topic || '') + '</span>' +
          '<span class="wf-convo-action-row">' +
            '<a class="wf-convo-action-btn outline" style="text-align:center;text-decoration:none;" href="/api/workforce/hr-assistant/whatsapp-document/' + encodeURIComponent(convo.chatId) + '" target="_blank" rel="noopener">View file</a>' +
            '<button type="button" class="wf-convo-action-btn primary" data-document-action="done">Mark done</button>' +
          '</span>' +
        '</div>'
      );
    });
    (convo.ambiguousHrConfirmations || []).forEach((c) => {
      groups.push(
        '<div class="wf-convo-action-group" data-action-type="hr-confirm-ambiguous" data-hrconfirm-id="' + escapeHtml(c.id) + '">' +
          '<span class="wf-convo-action-label">🤔 ' + escapeHtml(c.name) + '\'s reply is unclear</span>' +
          '<span class="wf-convo-action-preview">"' + escapeHtml((c.unclearTexts || []).join('" / "')) + '" (' + escapeHtml(c.summary || '') + ')</span>' +
          '<span class="wf-convo-action-row">' +
            '<button type="button" class="wf-convo-action-btn primary" data-hrconfirm-action="confirmed">Confirmed</button>' +
            '<button type="button" class="wf-convo-action-btn danger" data-hrconfirm-action="declined">Not confirmed</button>' +
            '<button type="button" class="wf-convo-action-btn text" data-hrconfirm-action="ask_again">Ask again</button>' +
          '</span>' +
        '</div>'
      );
    });
    // Task 1 (2026-10-29) - data-never-auto-toggle (scoped by data-chat-id
    // on the SAME element) instead of a hardcoded global id: this markup
    // is reused both on the conversation page (one at a time, id was fine)
    // and on the Action-needed list (several cards on screen at once,
    // where a duplicate id meant only the FIRST card's toggle could ever
    // be found/wired at all - every other one was silently dead/"stuck").
    groups.push(
      '<div class="wf-convo-action-group">' +
        '<span class="wf-convo-toggle-row">' +
          '<span class="wf-convo-toggle-label">Never auto-reply to this contact</span>' +
          '<button type="button" class="wf-convo-toggle" data-never-auto-toggle data-chat-id="' + escapeHtml(convo.chatId) + '" data-name="' + escapeHtml(convo.name || convo.chatId) + '" aria-pressed="' + (convo.neverAuto ? 'true' : 'false') + '"></button>' +
        '</span>' +
      '</div>'
    );
    return groups.join('');
  }
  // Task 1 (2026-10-29) - shared wiring for every "Never auto-reply"
  // toggle wherever buildConvoActions renders one (conversation page,
  // Action-needed cards) - one real POST per tap (button disabled while
  // in flight, guarding the double-tap/double-POST class of bug), and a
  // failed save REVERTS the optimistic flip + shows an error toast
  // instead of silently leaving the UI out of sync with the server (found
  // while fixing this: the old handler never checked the POST's result at
  // all, so a failed save looked IDENTICAL to a successful one until the
  // page was reopened later and the toggle had silently reverted itself -
  // this is what "gets stuck" looked like from the owner's side).
  function wireNeverAutoToggles(root) {
    root.querySelectorAll('[data-never-auto-toggle]').forEach((toggle) => {
      toggle.addEventListener('click', async () => {
        if (toggle.disabled) return;
        const chatId = toggle.dataset.chatId;
        const next = toggle.getAttribute('aria-pressed') !== 'true';
        toggle.disabled = true;
        toggle.setAttribute('aria-pressed', String(next));
        const r = await postJson('/api/workforce/hr-assistant/whatsapp-never-auto', { chatId, enabled: next });
        toggle.disabled = false;
        if (!r.ok || !(r.data && r.data.ok)) {
          toggle.setAttribute('aria-pressed', String(!next)); // revert the optimistic flip
          showActionToast((r.data && r.data.error) || 'Could not save - try again.', null, 'error');
          return;
        }
        const label = toggle.dataset.name || chatId;
        showActionToast(next ? 'Auto-reply off for ' + label : 'Auto-reply on for ' + label);
        // Keep every OTHER on-screen toggle for the SAME contact (e.g. the
        // conversation page open behind an Action-needed card, or several
        // Action-needed cards for the same sender) in sync immediately,
        // without waiting for the next 12s poll.
        document.querySelectorAll('[data-never-auto-toggle][data-chat-id="' + CSS.escape(chatId) + '"]').forEach((t) => { if (t !== toggle) t.setAttribute('aria-pressed', String(next)); });
        if (pageDataCache.convos.has(chatId)) pageDataCache.convos.get(chatId).neverAuto = next;
      });
    });
  }

  // Stale-while-revalidate (speed fix) - a conversation used to always
  // show a blank spinner and leave every action button missing from the
  // DOM until the fetch resolved, so the first tap on Send/Edit/Decline
  // etc. always landed on nothing. Opening an already-visited chat now
  // renders its last-known thread+actions instantly from cache (correct
  // title included), with a background refresh right behind it.
  async function openConversationPage(chatId) {
    activeConvoChatId = chatId;
    setPanelView('conversation');
    const cached = pageDataCache.convos.get(chatId);
    if (cached) {
      renderConvoThread(cached);
      renderConvoActionsAndWire(cached);
      // Task 4 (2026-11) - records what was just rendered so the fresh
      // fetch reloadConversation() fires right below never re-renders
      // (and so never re-triggers the action cards' own entrance
      // animation, incl. the "Never auto-reply" toggle's card) when it
      // turns out to be the exact same data - see reloadConversation's
      // own comment. Without this, a cached open always repainted the
      // actions area TWICE in a row even when nothing had changed.
      convoPollFingerprints.set(chatId, JSON.stringify(cached));
    } else {
      if (commsHeadTitle) commsHeadTitle.textContent = 'Loading…';
      if (convoThread) convoThread.innerHTML = '<div class="loading"><div class="spinner"></div></div>';
      if (convoActions) convoActions.innerHTML = '';
    }
    await reloadConversation();
  }

  async function fetchConvo(chatId) {
    const resp = await fetch('/api/workforce/hr-assistant/whatsapp-conversation/' + encodeURIComponent(chatId));
    return resp.json();
  }
  // Per-bubble "Not delivered" flag (live incident fix) - the
  // conversation-level status pill below only ever shows the chat's MOST
  // RECENT outcome, which can hide an earlier real delivery failure the
  // moment anything else gets logged for this same chat afterward. A
  // failed/undelivered OUTGOING bubble is flagged right on itself
  // instead, regardless of what happened later in the chat. Shared by
  // the initial render and loadOlderConvoMessages below (Task 4,
  // 2026-11) so both build identical bubble markup.
  const CONVO_NOT_DELIVERED_OUTCOMES = ['send_failed', 'not_delivered'];
  function buildConvoMsgBubbleHtml(m) {
    return '<div class="wf-convo-msg ' + (m.direction === 'out' ? 'out' : 'in') + '">' +
      '<span class="wf-convo-msg-bubble">' + escapeHtml(m.text) + '</span>' +
      (m.direction === 'out' && CONVO_NOT_DELIVERED_OUTCOMES.includes(m.outcome) ?
        // Pass 2, direct instruction point 6 - "red marks in chats link
        // directly to the matching card" (the Delivery log page). A real
        // per-message deep link isn't meaningful here (the evidence log
        // is keyed separately from this inbox-log entry) - opens the page
        // pre-filtered to Not delivered instead, which is where this
        // exact message's own card lives.
        '<button type="button" class="wf-convo-msg-failed" title="Open Delivery log">Not delivered</button>' +
        '<button type="button" class="wf-convo-msg-resend" data-text="' + escapeHtml(m.text) + '">Resend</button>'
        : '') +
      // Task 1 NEW EVIDENCE (2026-10-29) - the safety-net skip
      // (isStaleRepeatedMessage) never auto-replies, so this is the only
      // visible sign the message arrived at all - shown right on it,
      // same spirit as the outgoing "Not delivered" flag above.
      (m.direction === 'in' && m.repeated ? '<span class="wf-convo-msg-repeated">Repeated message</span>' : '') +
      // Task 5 - "Save as template" on any of SUBH's own outgoing
      // replies, so a recurring model-written reply can be turned into
      // a permanent fixed one without touching code.
      (m.direction === 'out' ? '<button type="button" class="wf-convo-msg-save-template" data-text="' + escapeHtml(m.text) + '" title="Save as template">📄 Save as template</button>' : '') +
      '<span class="wf-convo-msg-time">' + formatCommsTime(m.ts) + '</span>' +
    '</div>';
  }
  // Task 4 (2026-11) - infinite-scroll-UP pagination state for the
  // conversation currently open. Reset every time a FRESH thread is
  // rendered (a new chat opened, or this same chat's initial page
  // re-fetched) - convoOlderOffset starts at however many messages the
  // initial load already showed, so the first "older" request picks up
  // exactly where that left off.
  let convoOlderOffset = 0;
  let convoHasMoreOlder = true;
  let convoLoadingOlder = false;
  // Resend button (2026-11, direct instruction) - a direct manual resend
  // of the exact text already shown on a "Not delivered" bubble. Not
  // destructive (never deletes/overwrites anything), so no confirm sheet
  // first - just resend and toast the result, same as every other quick
  // action in this panel.
  async function resendConvoMessage(btn) {
    if (!activeConvoChatId || btn.disabled) return;
    const text = btn.dataset.text;
    btn.disabled = true;
    const originalLabel = btn.textContent;
    btn.textContent = 'Resending…';
    try {
      const resp = await fetch('/api/workforce/hr-assistant/whatsapp-resend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatId: activeConvoChatId, text, name: commsHeadTitle ? commsHeadTitle.textContent : activeConvoChatId })
      });
      const data = await resp.json();
      if (data && data.ok) {
        showActionToast('Resent - checking delivery…');
        await reloadConversation();
      } else {
        showActionToast('Resend failed: ' + ((data && data.error) || 'unknown error'));
        btn.disabled = false;
        btn.textContent = originalLabel;
      }
    } catch (err) {
      showActionToast('Resend failed: ' + err.message);
      btn.disabled = false;
      btn.textContent = originalLabel;
    }
  }
  function renderConvoThread(convo) {
    if (commsHeadTitle) commsHeadTitle.textContent = convo.name || convo.chatId;
    const status = convoStatusLine(convo.lastOutcome);
    const items = convo.thread || [];
    const thread = items.map(buildConvoMsgBubbleHtml).join('');
    if (convoThread) {
      convoThread.innerHTML = (thread || '<div class="wf-comms-empty">No recent messages stored for this chat.</div>') +
        (status ? '<span class="wf-convo-status-line ' + status.tone + '">' + escapeHtml(status.text) + '</span>' : '');
      // The actual scrollable element is the PAGE (.wf-convo-page,
      // overflow-y:auto), never the thread div itself (that's just a
      // plain flex child, has no scrollbar of its own) - scrolling THAT
      // was a pre-existing no-op.
      if (convoPage) convoPage.scrollTop = convoPage.scrollHeight;
      convoThread.querySelectorAll('.wf-convo-msg-save-template').forEach((btn) => {
        btn.addEventListener('click', () => openTemplateSheetFromReply(btn.dataset.text));
      });
      convoThread.querySelectorAll('.wf-convo-msg-resend').forEach((btn) => {
        btn.addEventListener('click', () => resendConvoMessage(btn));
      });
      convoThread.querySelectorAll('.wf-convo-msg-failed').forEach((btn) => {
        btn.addEventListener('click', () => openDeliveryLogFilteredToNotDelivered());
      });
    }
    // A fresh page's worth of messages (not an in-place no-op re-render)
    // - reset older-message pagination for whatever chat this is. Only
    // assumed to possibly have more if the initial page came back full;
    // a short conversation (fewer messages than one page) never needs to
    // try loading more at all.
    convoOlderOffset = items.length;
    convoHasMoreOlder = items.length >= CONVO_PAGE_SIZE_CLIENT;
    convoLoadingOlder = false;
    const existingTop = convoThread && convoThread.querySelector('.wf-convo-older-loading');
    if (existingTop) existingTop.remove();
  }
  // Mirrors the backend's own CONVO_PAGE_SIZE (whatsappAssistant.js) -
  // only used here to decide whether the INITIAL page might have more
  // (exactly `limit` back = maybe more; fewer = definitely not). Getting
  // this slightly wrong costs at most one harmless extra "load older"
  // request near the top of a short conversation, never a correctness
  // issue, since the real stop condition is always the server's own
  // hasMore/empty-page response.
  const CONVO_PAGE_SIZE_CLIENT = 30;
  function convoOlderLoadingHtml() {
    return '<div class="wf-convo-older-loading"><div class="spinner spinner-sm"></div></div>';
  }
  async function loadOlderConvoMessages() {
    if (convoLoadingOlder || !convoHasMoreOlder || !activeConvoChatId || !convoThread || !convoPage) return;
    const chatId = activeConvoChatId;
    convoLoadingOlder = true;
    if (!convoThread.querySelector('.wf-convo-older-loading')) convoThread.insertAdjacentHTML('afterbegin', convoOlderLoadingHtml());
    try {
      const resp = await fetch('/api/workforce/hr-assistant/whatsapp-conversation/' + encodeURIComponent(chatId) + '/older?offset=' + convoOlderOffset + '&limit=' + CONVO_PAGE_SIZE_CLIENT);
      const data = await resp.json();
      if (activeConvoChatId !== chatId || panelView !== 'conversation') return; // navigated away meanwhile
      const loadingEl = convoThread.querySelector('.wf-convo-older-loading');
      if (loadingEl) loadingEl.remove();
      const items = (data && data.items) || [];
      convoHasMoreOlder = Boolean(data && data.hasMore);
      if (!items.length) return;
      convoOlderOffset += items.length;
      // Prepend without disturbing scroll position: capture the page's
      // scrollHeight BEFORE inserting, then shift scrollTop by exactly how
      // much taller the page just got - the owner's eyes stay on the same
      // message they were already looking at, nothing visibly jumps.
      const prevScrollHeight = convoPage.scrollHeight;
      const prevScrollTop = convoPage.scrollTop;
      convoThread.insertAdjacentHTML('afterbegin', items.map(buildConvoMsgBubbleHtml).join(''));
      convoThread.querySelectorAll('.wf-convo-msg-save-template').forEach((btn) => {
        if (!btn.dataset.wired) { btn.dataset.wired = '1'; btn.addEventListener('click', () => openTemplateSheetFromReply(btn.dataset.text)); }
      });
      convoThread.querySelectorAll('.wf-convo-msg-resend').forEach((btn) => {
        if (!btn.dataset.wired) { btn.dataset.wired = '1'; btn.addEventListener('click', () => resendConvoMessage(btn)); }
      });
      convoThread.querySelectorAll('.wf-convo-msg-failed').forEach((btn) => {
        if (!btn.dataset.wired) { btn.dataset.wired = '1'; btn.addEventListener('click', () => openDeliveryLogFilteredToNotDelivered()); }
      });
      convoPage.scrollTop = prevScrollTop + (convoPage.scrollHeight - prevScrollHeight);
      // Keep the cached thread in sync so navigating away and back shows
      // the already-expanded history instead of collapsing back to just
      // the initial page.
      const cached = pageDataCache.convos.get(chatId);
      if (cached) cached.thread = items.concat(cached.thread || []);
    } catch (err) {
      const loadingEl = convoThread.querySelector('.wf-convo-older-loading');
      if (loadingEl) loadingEl.remove();
      // best effort - the next scroll near the top just retries
    } finally {
      convoLoadingOlder = false;
    }
  }
  if (convoPage) {
    convoPage.addEventListener('scroll', () => {
      if (panelView !== 'conversation') return;
      if (convoPage.scrollTop < 200) loadOlderConvoMessages();
    });
  }
  // Fire-and-forget after an action button succeeds (speed/UX fix) -
  // updates ONLY the message thread (so the just-sent reply shows up),
  // never convoActions - the action cards already reflect the correct
  // state locally (dismissCard already removed the one that was just
  // resolved), so re-rendering them here would disturb any OTHER card
  // still mid-request or discard its visual state.
  async function refreshConvoThreadOnly() {
    if (!activeConvoChatId) return;
    const chatId = activeConvoChatId;
    try {
      let convo = await fetchConvo(chatId);
      if (activeConvoChatId !== chatId || panelView !== 'conversation') return; // navigated away meanwhile
      // Task 4 (2026-11) - see reloadConversation's identical comment:
      // never let this collapse history the owner has already scrolled up
      // and loaded.
      convo = mergeWithLoadedOlderHistory(chatId, convo);
      pageDataCache.convos.set(chatId, convo);
      renderConvoThread(convo);
    } catch (err) { /* best effort - thread just won't show the latest message until reopened */ }
  }

  // Task 4 (2026-11) - fetchConvo always returns just the INITIAL page of
  // messages (the latest CONVO_PAGE_SIZE_CLIENT) - without this, a live
  // update landing while the owner has scrolled up and loaded extra older
  // history (loadOlderConvoMessages above) would silently collapse their
  // expanded view back down to just that one page the instant anything
  // changed. Merges back in whatever was cached that's OLDER than the
  // fresh page's own earliest message, by timestamp (robust regardless of
  // exactly how many older pages were loaded) - a no-op when nothing
  // extra had been loaded.
  function mergeWithLoadedOlderHistory(chatId, freshConvo) {
    const cached = pageDataCache.convos.get(chatId);
    const freshThread = freshConvo.thread || [];
    if (!cached || !cached.thread || !cached.thread.length || !freshThread.length) return freshConvo;
    const earliestFreshTs = freshThread[0].ts;
    const olderPortion = cached.thread.filter((m) => m.ts < earliestFreshTs);
    if (!olderPortion.length) return freshConvo;
    return Object.assign({}, freshConvo, { thread: olderPortion.concat(freshThread) });
  }
  async function reloadConversation() {
    if (!activeConvoChatId) return;
    const chatId = activeConvoChatId;
    let convo;
    try {
      convo = await fetchConvo(chatId);
    } catch (err) {
      // Speed fix - a transient fetch error must never wipe out a
      // perfectly good cached render that's already on screen; only shown
      // when there was nothing cached to fall back on.
      if (!pageDataCache.convos.get(chatId) && convoThread) convoThread.innerHTML = '<div class="wf-comms-empty">Could not load this conversation.</div>';
      return;
    }
    if (activeConvoChatId !== chatId) return; // navigated to a different chat while this was in flight
    // Task 4 (2026-11) - the "Never auto-reply" section (and the rest of
    // the action cards) used to visibly jump TWICE on every open: once
    // from openConversationPage's own synchronous cache-render, then
    // again right here the instant this fetch resolved - rebuilding the
    // SAME action-group markup from scratch re-triggers its own entrance
    // animation a second time even when nothing actually changed (the
    // overwhelmingly common case - this fetch usually just confirms the
    // cache was already right). Skipping an identical re-render fixes
    // that at the source, same fingerprint technique
    // pollRefreshConversationIfOpen already uses for its own 12s-poll
    // re-renders. Fingerprinted on the RAW fetch (before merging back any
    // loaded-older history) so this still correctly detects "did the
    // latest page itself change".
    const fingerprint = JSON.stringify(convo);
    if (fingerprint === convoPollFingerprints.get(chatId)) return;
    convoPollFingerprints.set(chatId, fingerprint);
    convo = mergeWithLoadedOlderHistory(chatId, convo);
    pageDataCache.convos.set(chatId, convo);
    renderConvoThread(convo);
    renderConvoActionsAndWire(convo);
  }
  // Task 3a (2026-10-31) - the 12s comms-poll tick's own live refresh for
  // an open conversation page (see pollCommsSummary above). Fingerprinted
  // per chat (same technique as renderWaListLive) so a tick with nothing
  // new never re-renders at all - no flicker. The thread always catches
  // up live; the action CARDS only rebuild when nothing in them is
  // currently mid-request (Send/Edit/Decline already in flight would lose
  // its spinner/edit state if rebuilt out from under it) - they simply
  // catch up on the next tick once free, same as the thread does.
  const convoPollFingerprints = new Map(); // chatId -> JSON fingerprint of the last poll-rendered convo
  async function pollRefreshConversationIfOpen() {
    if (!activeConvoChatId || panelView !== 'conversation') return;
    const chatId = activeConvoChatId;
    let convo;
    try {
      convo = await fetchConvo(chatId);
    } catch (err) { return; } // best effort - keeps showing whatever's already rendered
    if (activeConvoChatId !== chatId || panelView !== 'conversation') return; // navigated away meanwhile
    const fingerprint = JSON.stringify(convo);
    if (fingerprint === convoPollFingerprints.get(chatId)) return; // nothing changed - skip the rebuild
    convoPollFingerprints.set(chatId, fingerprint);
    // Task 4 (2026-11) - see reloadConversation's identical comment: never
    // let a live update collapse history the owner has already scrolled
    // up and loaded.
    convo = mergeWithLoadedOlderHistory(chatId, convo);
    pageDataCache.convos.set(chatId, convo);
    renderConvoThread(convo);
    if (!convoActions || !convoActions.querySelector('.is-loading')) renderConvoActionsAndWire(convo);
  }
  function renderConvoActionsAndWire(convo) {
    if (convoActions) {
      convoActions.innerHTML = buildConvoActions(convo);
      // Every handler below: runButtonAction manages ONLY the tapped
      // button's own visual state (spinner -> success/error), and on
      // success dismisses just that one card (dismissCard) plus a
      // background thread refresh + badge poll - never a full
      // reloadConversation(), so nothing else on the page is disturbed
      // and several cards can be mid-request at the same time.
      convoActions.querySelectorAll('[data-approval-action]').forEach((b) => {
        b.addEventListener('click', async () => {
          const action = b.dataset.approvalAction;
          const card = b.closest('.wf-convo-action-group');
          if (action === 'edit-toggle') { enterCardEditMode(card); return; }
          let selectedIndex = null;
          if (action === 'approve') {
            // Which candidate is checked, if this card has the
            // multi-candidate radio list (see buildConvoActions) -
            // defaults to the first one, same as its default-checked radio.
            const checked = convoActions.querySelector('input[name="wf-approval-candidate-' + CSS.escape(b.dataset.approvalId) + '"]:checked');
            if (checked) selectedIndex = Number(checked.value);
          }
          const editedText = card.dataset.editedText || null;
          await runButtonAction(b, () => postJsonOrThrow('/api/workforce/hr-assistant/whatsapp-approval', { id: b.dataset.approvalId, action, selectedIndex, editedText }), () => {
            dismissCard(card);
            showActionToast(action === 'reject' ? 'Declined' : 'Sent ✓');
            pollCommsSummary();
            refreshConvoThreadOnly();
          });
        });
      });
      convoActions.querySelectorAll('[data-draft-action]').forEach((b) => {
        b.addEventListener('click', async () => {
          const action = b.dataset.draftAction;
          const card = b.closest('.wf-convo-action-group');
          if (action === 'edit-toggle') { enterCardEditMode(card); return; }
          let requestFn;
          if (action === 'skip') {
            requestFn = () => postJsonOrThrow('/api/workforce/hr-assistant/whatsapp-reply', { contactId: activeConvoChatId, action: 'skip' });
          } else {
            const editedText = card.dataset.editedText || null;
            requestFn = () => postJsonOrThrow('/api/workforce/hr-assistant/whatsapp-reply', { contactId: activeConvoChatId, action: 'send', editedText });
          }
          await runButtonAction(b, requestFn, () => {
            dismissCard(card);
            showActionToast(action === 'skip' ? 'Skipped' : 'Sent ✓');
            pollCommsSummary();
            refreshConvoThreadOnly();
          });
        });
      });
      convoActions.querySelectorAll('[data-followup-action]').forEach((b) => {
        b.addEventListener('click', async () => {
          const card = b.closest('.wf-convo-action-group');
          await runButtonAction(b, () => postJsonOrThrow('/api/workforce/hr-assistant/whatsapp-followup-done', { chatId: activeConvoChatId }), () => {
            dismissCard(card);
            showActionToast('Marked done ✓');
            pollCommsSummary();
          });
        });
      });
      convoActions.querySelectorAll('[data-document-action]').forEach((b) => {
        b.addEventListener('click', async () => {
          const card = b.closest('.wf-convo-action-group');
          await runButtonAction(b, () => postJsonOrThrow('/api/workforce/hr-assistant/whatsapp-document-done', { chatId: activeConvoChatId }), () => {
            dismissCard(card);
            showActionToast('Marked done ✓');
            pollCommsSummary();
          });
        });
      });
      convoActions.querySelectorAll('[data-hrconfirm-action]').forEach((b) => {
        b.addEventListener('click', async () => {
          const card = b.closest('.wf-convo-action-group');
          const id = card && card.dataset.hrconfirmId;
          const decision = b.dataset.hrconfirmAction;
          await runButtonAction(b, () => postJsonOrThrow('/api/workforce/hr-assistant/whatsapp-hr-confirmation-resolve', { id, decision }), () => {
            dismissCard(card);
            showActionToast(decision === 'ask_again' ? 'Asked again ✓' : 'Resolved ✓');
            pollCommsSummary();
          });
        });
      });
      wireNeverAutoToggles(convoActions);
    }
  }

  if (todayUpdatesCard) todayUpdatesCard.addEventListener('click', () => { pushNav({ type: 'hub' }); showHub(); });
  if (commsBackBtn) commsBackBtn.addEventListener('click', navBack);

  // ---------- Phase 2: Hub + Reminders ----------
  function renderHubBadges(comms, remCounts) {
    const commsTotal = (comms.importantMailsCount || 0) + (comms.importantWhatsappCount || 0);
    setCountBadge(hubCommsBadge, commsTotal);
    setCountBadge(hubRemindersBadge, remCounts.all || 0);
  }
  // Stale-while-revalidate (speed fix): the comms poll and reminders
  // prefetch (see startCommsPolling) usually already have both of these
  // warm by the time someone taps "Today's Updates", so this renders
  // instantly from cache and only hits the network again in the
  // background to correct the badges if anything changed since.
  async function showHub() {
    setPanelView('hub');
    const seqAtStart = remMutationSeq;
    const cachedRem = pageDataCache.reminders.get('today');
    if (pageDataCache.comms || cachedRem) {
      renderHubBadges(pageDataCache.comms || {}, (cachedRem && cachedRem.data.counts) || { all: 0 });
    }
    let comms = pageDataCache.comms || { importantWhatsappCount: 0, importantMailsCount: 0 };
    let remCounts = (cachedRem && cachedRem.data.counts) || { all: 0 };
    try {
      const [commsResp, remResp] = await Promise.all([
        fetch('/api/workforce/hr-assistant/communications-summary').then((r) => r.json()),
        fetch('/api/workforce/hr-assistant/reminders?filter=today').then((r) => r.json())
      ]);
      comms = commsResp;
      pageDataCache.comms = commsResp;
      pageDataCache.commsAt = Date.now();
      if (remMutationSeq === seqAtStart) { pageDataCache.reminders.set('today', { data: remResp, at: Date.now() }); persistMapCache('reminders', pageDataCache.reminders); }
      remCounts = remResp.counts || remCounts;
    } catch (err) {
      if (pageDataCache.comms || cachedRem) return; // keep the still-valid cached render
    }
    if (panelView !== 'hub') return; // navigated away before the fetch resolved
    renderHubBadges(comms, remCounts);
  }
  if (hubRemindersTile) hubRemindersTile.addEventListener('click', () => { pushNav({ type: 'reminders', filter: 'today' }); showReminders(); });
  if (hubCommsTile) hubCommsTile.addEventListener('click', () => { pushNav({ type: 'commsHub' }); showCommsHub(); });

  function priorityLabel(p) { return p === 'high' ? 'High' : p === 'low' ? 'Low' : 'Medium'; }
  function sourceLabel(s) { return s === 'email' ? 'Email' : s === 'whatsapp' ? 'WhatsApp' : s === 'report' ? 'Report' : 'Manual'; }
  function reminderTimeLabel(r) {
    if (!r.dueAt) return '';
    const d = new Date(r.dueAt);
    const today = new Date();
    const isToday = d.toDateString() === today.toDateString();
    const tomorrow = new Date(today); tomorrow.setDate(today.getDate() + 1);
    const isTomorrow = d.toDateString() === tomorrow.toDateString();
    const dayLabel = isToday ? 'Today' : isTomorrow ? 'Tomorrow' : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'Asia/Kolkata' });
    if (!r.hasTime) return dayLabel;
    return dayLabel + ', ' + d.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
  }

  let remItemsById = new Map();
  let activeRemFilter = 'today';
  // Task 3a (2026-11) - "Clear" selection mode state. Selection is
  // per-visit, never persisted - switching filter/tab or leaving the
  // Reminders page exits it (see the chip/Today's Completed handlers and
  // setRemSelectMode below).
  let remSelectMode = false;
  let remSelectedIds = new Set();

  function renderReminderRow(r) {
    const row = document.createElement('div');
    row.className = 'wf-rem-row';
    row.dataset.id = r.id;
    const isDone = r.status === 'completed';
    row.innerHTML =
      // Task 3a (2026-11) - always in the DOM, only shown while the list
      // carries .wf-rem-select-mode (see setRemSelectMode) - avoids a
      // full re-render of every row just to enter/exit selection mode.
      '<span class="wf-rem-row-select-wrap"><input type="checkbox" class="wf-rem-select-checkbox wf-rem-row-select-cb" data-id="' + escapeHtml(r.id) + '" /></span>' +
      '<span class="wf-rem-row-icon ' + r.source + '">' +
        (r.source === 'whatsapp' ? WHATSAPP_SVG : r.source === 'email' ? MAIL_SVG : r.source === 'report'
          ? '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>'
          : '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>') +
      '</span>' +
      '<span class="wf-rem-row-main" data-open="' + escapeHtml(r.id) + '">' +
        '<span class="wf-rem-row-top">' +
          '<span class="wf-rem-row-title">' + escapeHtml(r.title) + '</span>' +
          (isDone ? '' : '<span class="wf-rem-pill ' + r.priority + '">' + priorityLabel(r.priority) + '</span>') +
        '</span>' +
        '<span class="wf-rem-row-meta">' + sourceLabel(r.source) + (reminderTimeLabel(r) ? ' • ' + reminderTimeLabel(r) : '') + '</span>' +
        (r.detail ? '<span class="wf-rem-row-detail">' + escapeHtml(r.detail) + '</span>' : '') +
      '</span>' +
      '<span class="wf-rem-row-actions">' +
        (isDone ? '' : '<button type="button" class="wf-rem-checkbox" aria-label="Mark done"></button>') +
        '<svg class="wf-rem-row-chevron" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>' +
      '</span>';
    // Task 13 (2026-11) LIVE BUG FIX: the open-tap target used to be just
    // .wf-rem-row-main (the middle text column) - the icon on the left and
    // the chevron/padding on the right were dead zones that silently did
    // nothing, reading as "needs two taps" whenever a tap landed there.
    // The WHOLE row is the tap target now; the "mark done"/selection
    // checkboxes below already stopPropagation() so this never double-
    // fires for them. Task 3a (2026-11) - in selection mode, tapping
    // anywhere on the row toggles its own checkbox instead of opening the
    // detail page.
    row.addEventListener('click', () => {
      if (remSelectMode) { toggleRemSelection(r.id); return; }
      pushNav({ type: 'reminderDetail', id: r.id }); openReminderDetail(r.id);
    });
    const checkbox = row.querySelector('.wf-rem-checkbox');
    if (checkbox) checkbox.addEventListener('click', (e) => { e.stopPropagation(); completeReminderRow(r.id, checkbox, row); });
    const selectCb = row.querySelector('.wf-rem-row-select-cb');
    selectCb.checked = remSelectedIds.has(r.id);
    selectCb.addEventListener('click', (e) => { e.stopPropagation(); toggleRemSelection(r.id); });
    row.classList.toggle('wf-rem-row-selected', remSelectedIds.has(r.id));
    return row;
  }

  // Task 17b/c (2026-11) LIVE BUG FIX: this used to fade+scale the row
  // (.completing, no height transition) then yank it out with a plain
  // .remove() - the row's own space in the list collapsed INSTANTLY the
  // moment that fired, a visible jump, not a smooth close-the-gap - and
  // separately reloaded + fully rebuilt the WHOLE list 450ms later just
  // to refresh the header/chip counts, a second jump layered on top of
  // the first. Reuses the same slide+fade+height-collapse row-close
  // animation Open Flows/Important WhatsApp already use (beginRowCloseExit/
  // finishRowClose, ~0.3s), and refreshReminderCountsOnly updates every
  // count in place without ever touching the list's own DOM - only the
  // one row that was actually completed ever animates or disappears.
  async function completeReminderRow(id, checkboxBtn, rowEl) {
    await runButtonAction(checkboxBtn, () => postJsonOrThrow('/api/workforce/hr-assistant/reminders/' + encodeURIComponent(id) + '/done', {}), async () => {
      invalidateReminderCache();
      if (rowEl) {
        beginRowCloseExit(rowEl);
        setTimeout(() => finishRowClose(rowEl), 320);
      }
      showActionToast('Done ✓', async () => {
        await postJson('/api/workforce/hr-assistant/reminders/' + encodeURIComponent(id) + '/undo', {});
        invalidateReminderCache();
        loadRemindersPage(activeRemFilter);
      });
      refreshReminderCountsOnly();
    });
  }
  // Fetches fresh counts (and keeps remItemsById/the page cache current)
  // without ever rebuilding #hrRemList - the completed row above already
  // animated itself out; rebuilding the list here on top of that would
  // just be the "full re-render" jump this fix removes. The list still
  // naturally re-syncs itself (via the normal fingerprint check) the next
  // time it's genuinely re-rendered, e.g. switching filter tabs.
  async function refreshReminderCountsOnly() {
    try {
      const resp = await fetch('/api/workforce/hr-assistant/reminders?filter=everything');
      const data = await resp.json();
      pageDataCache.reminders.set('everything', { data, at: Date.now() });
      persistMapCache('reminders', pageDataCache.reminders);
      remItemsById = new Map((data.items || []).map((r) => [r.id, r]));
      setCountBadge(commsHeadBadge, data.counts.all);
      setCountBadge(remCompletedBadge, data.counts.todayCompleted || 0);
      if (remChips) {
        remChips.querySelectorAll('.wf-rem-chip').forEach((chip) => {
          const countEl = chip.querySelector('.wf-rem-chip-count');
          setCountBadge(countEl, data.counts[chip.dataset.filter] || 0, { allowZero: true });
        });
      }
    } catch (err) { /* best effort - counts simply stay as they were until the next real reload */ }
  }

  // ---- Task 3a (2026-11): "Clear" multi-select ----
  function updateRemSelectBar() {
    const n = remSelectedIds.size;
    if (remSelectClearBtn) {
      remSelectClearBtn.textContent = 'Clear (' + n + ')';
      remSelectClearBtn.disabled = n === 0;
    }
    if (remSelectAllCheckbox) {
      const visibleIds = Array.from(remList ? remList.querySelectorAll('.wf-rem-row') : []).map((row) => row.dataset.id);
      remSelectAllCheckbox.checked = visibleIds.length > 0 && visibleIds.every((id) => remSelectedIds.has(id));
    }
  }
  function toggleRemSelection(id) {
    if (remSelectedIds.has(id)) remSelectedIds.delete(id); else remSelectedIds.add(id);
    const row = remList ? remList.querySelector('.wf-rem-row[data-id="' + CSS.escape(id) + '"]') : null;
    if (row) {
      const cb = row.querySelector('.wf-rem-row-select-cb');
      if (cb) cb.checked = remSelectedIds.has(id);
      row.classList.toggle('wf-rem-row-selected', remSelectedIds.has(id));
    }
    updateRemSelectBar();
  }
  function setRemSelectMode(on) {
    remSelectMode = on;
    remSelectedIds = new Set();
    if (remList) remList.classList.toggle('wf-rem-select-mode', on);
    if (remSectionHeadNormal) remSectionHeadNormal.hidden = on;
    if (remSelectBar) remSelectBar.hidden = !on;
    if (remSelectAllRow) remSelectAllRow.hidden = !on;
    if (remList) remList.querySelectorAll('.wf-rem-row-select-cb').forEach((cb) => { cb.checked = false; });
    if (remList) remList.querySelectorAll('.wf-rem-row-selected').forEach((row) => row.classList.remove('wf-rem-row-selected'));
    updateRemSelectBar();
  }
  if (remClearBtn) remClearBtn.addEventListener('click', () => setRemSelectMode(true));
  if (remSelectCancelBtn) remSelectCancelBtn.addEventListener('click', () => setRemSelectMode(false));
  if (remSelectAllCheckbox) {
    remSelectAllCheckbox.addEventListener('change', () => {
      const visibleIds = Array.from(remList ? remList.querySelectorAll('.wf-rem-row') : []).map((row) => row.dataset.id);
      if (remSelectAllCheckbox.checked) visibleIds.forEach((id) => remSelectedIds.add(id));
      else remSelectedIds = new Set();
      visibleIds.forEach((id) => {
        const row = remList.querySelector('.wf-rem-row[data-id="' + CSS.escape(id) + '"]');
        if (row) {
          const cb = row.querySelector('.wf-rem-row-select-cb');
          if (cb) cb.checked = remSelectedIds.has(id);
          row.classList.toggle('wf-rem-row-selected', remSelectedIds.has(id));
        }
      });
      updateRemSelectBar();
    });
  }
  if (remSelectClearBtn) {
    remSelectClearBtn.addEventListener('click', async () => {
      const ids = Array.from(remSelectedIds);
      if (!ids.length) return;
      if (!(await showConfirmDialog('Delete ' + ids.length + ' reminder' + (ids.length === 1 ? '' : 's') + '? This can\'t be undone.'))) return;
      remSelectClearBtn.disabled = true;
      try {
        await postJsonOrThrow('/api/workforce/hr-assistant/reminders/delete-many', { ids });
      } catch (err) {
        showActionToast("Couldn't delete - please retry.", null, 'error');
        remSelectClearBtn.disabled = false;
        return;
      }
      ids.forEach((id) => {
        const row = remList.querySelector('.wf-rem-row[data-id="' + CSS.escape(id) + '"]');
        if (row) beginRowCloseExit(row);
      });
      invalidateReminderCache();
      setTimeout(() => {
        ids.forEach((id) => {
          const row = remList.querySelector('.wf-rem-row[data-id="' + CSS.escape(id) + '"]');
          finishRowClose(row);
        });
        lastRemListFingerprint = null; // force the next render to actually paint over the just-removed rows
        setRemSelectMode(false);
        loadRemindersPage(activeRemFilter);
      }, 320);
      showProToast({ title: ids.length + ' reminder' + (ids.length === 1 ? '' : 's') + ' deleted' });
    });
  }

  // UI fix (2026-10-29) - the old black-pill #hrRemToast element is gone;
  // every call site in this file keeps the same showActionToast(text,
  // onUndo, type) signature, now a thin wrapper around the one shared
  // "professional" toast (showProToast) every other SUBH page already
  // uses. type defaults to 'success' - callers in a catch block or a
  // pre-flight validation check pass 'error'/'warning' explicitly.
  function showActionToast(text, onUndo, type) {
    showProToast({ title: text, type: type || 'success', undo: onUndo });
  }

  // Task 2 (2026-10), Task 1 (2026-11) - ONE shared "professional" toast
  // component (white card, soft shadow, rounded corners, coloured left
  // accent + icon, shrinking progress line) - this is now the ONLY toast
  // style anywhere in SUBH: showActionToast/showAutoToast above/below are
  // both thin wrappers around it (the old black-pill #hrRemToast element
  // is long gone), and public/workforce.js's own former alert()/
  // showWiToast calls now route through window.subhToast (see its
  // definition further down in this file) into this exact same function.
  // Stacks (several toasts can be on screen at once, newest closest to
  // the input bar) and respects prefers-reduced-motion (checkmark-draw/
  // progress-shrink become no-ops in CSS; this function's own JS logic
  // needs no branching for it).
  function showProToast(opts) {
    opts = opts || {};
    if (!proToastStack) return null;
    const type = opts.type || 'success';
    // Task 4 (2026-11) LIVE BUG FIX: shortened further per direct
    // instruction - success/info 1.8s -> 1.3s, error/warning 3.5s -> 2s.
    // A toast with an Undo button is its own case: the button must stay
    // on screen long enough to actually tap it, so it keeps 3s regardless
    // of type - this also fixes a real pre-existing mismatch where an
    // Undo toast (always type 'success' at every call site) disappeared
    // at 1.8s/1.3s while the caller's own "commit after the undo window"
    // wait was hardcoded to 3s, so the button vanished long before the
    // window it was supposed to cover actually closed. The progress bar's
    // own transition (below) always matches this exact value.
    const duration = opts.duration || (opts.undo ? 3000 : (type === 'error' || type === 'warning' ? 2000 : 1300));
    proToastStack.classList.toggle('anchor-top', opts.anchor === 'top');
    const el = document.createElement('div');
    el.className = 'wf-pro-toast' + (type !== 'success' ? ' ' + type : '');
    el.setAttribute('role', 'status');
    const iconHtml = type === 'success'
      ? '<svg viewBox="0 0 36 36" width="20" height="20" aria-hidden="true"><circle class="wf-pro-toast-check-circle" cx="18" cy="18" r="15" fill="none" stroke-width="2"/><path class="wf-pro-toast-check-path" d="M10 19l5 5 11-11"/></svg>'
      : '<span class="wf-pro-toast-icon-text">' + (type === 'error' ? '✕' : '⚠') + '</span>';
    el.innerHTML =
      '<span class="wf-pro-toast-icon">' + iconHtml + '</span>' +
      '<span class="wf-pro-toast-body">' +
        '<span class="wf-pro-toast-title"></span>' +
        (opts.subtext ? '<span class="wf-pro-toast-subtext"></span>' : '') +
      '</span>' +
      (opts.undo ? '<button type="button" class="wf-pro-toast-undo">' + (opts.actionLabel || 'Undo') + '</button>' : '') +
      '<span class="wf-pro-toast-progress"></span>';
    el.querySelector('.wf-pro-toast-title').textContent = opts.title || '';
    if (opts.subtext) el.querySelector('.wf-pro-toast-subtext').textContent = opts.subtext;
    proToastStack.appendChild(el);
    let dismissed = false;
    let timer = null;
    function dismiss() {
      if (dismissed) return;
      dismissed = true;
      clearTimeout(timer);
      el.classList.add('leaving');
      // Task 4 (2026-11) - fade-out shortened to ~0.15s (matches the
      // .wf-pro-toast.leaving animation duration in wi-theme.css, +20ms
      // so the element is removed just after its own exit animation, not
      // mid-fade), from the previous ~0.2s.
      setTimeout(() => el.remove(), 170);
    }
    if (opts.undo) {
      const undoBtn = el.querySelector('.wf-pro-toast-undo');
      undoBtn.addEventListener('click', () => { dismiss(); opts.undo(); });
    }
    const progress = el.querySelector('.wf-pro-toast-progress');
    progress.style.transitionDuration = duration + 'ms';
    requestAnimationFrame(() => progress.classList.add('shrink'));
    timer = setTimeout(dismiss, duration);
    return { dismiss };
  }
  // Task 1 (2026-11) - the one way any OTHER script on this page (today,
  // only public/workforce.js) raises a SUBH-style notification, so every
  // notification across all SUBH pages genuinely goes through this same
  // showProToast - no separate alert()/black-pill/anything else anywhere.
  // workforce.js loads before this file, but every real call happens from
  // an event handler well after both scripts have finished their own
  // top-level setup, so this is always defined by the time it's used;
  // workforce.js still guards the call in case hrAssistant.js's own early
  // return (no SUBH markup on this page) ever left it unset.
  window.__hrAssistantToast = function (text, type) {
    showProToast({ title: text, type: type || 'success' });
  };
  // The row-close animation (slide+fade, list closes its own gap in place)
  // shared by Open Flows' Close button and Important WhatsApp's remove
  // (x) - a dedicated class/helper so it never touches the generic
  // .wf-card-exit/dismissCard pattern used by every other card in this
  // file. Split into begin/cancel/finish so a reversible (Undo-able) use
  // (Important WhatsApp) and a one-way use (Open Flows, no Undo) can share
  // the same visual animation.
  function beginRowCloseExit(row) {
    if (!row) return;
    row.style.maxHeight = row.scrollHeight + 'px';
    row.classList.add('wf-row-close-exit');
    void row.offsetHeight; // force reflow so the next class actually transitions
    requestAnimationFrame(() => row.classList.add('wf-row-close-exit-active'));
  }
  function cancelRowCloseExit(row) {
    if (!row) return;
    row.classList.remove('wf-row-close-exit-active');
    setTimeout(() => { row.classList.remove('wf-row-close-exit'); row.style.maxHeight = ''; }, 340);
  }
  function finishRowClose(row) {
    if (row && row.parentNode) row.remove();
  }
  // One-way close (no Undo) - Open Flows' own Close button.
  function closeRowWithToast(row, toastOpts) {
    beginRowCloseExit(row);
    showProToast(toastOpts);
    setTimeout(() => finishRowClose(row), 320);
  }

  // Both 'completed' (full history, the Completed tab) and 'completedToday'
  // (the "Today's Completed" row) are completed-oriented views - same
  // heading, same "no X yet" copy, just a different underlying item set.
  function isCompletedFilter(filter) { return filter === 'completed' || filter === 'completedToday'; }

  // Fingerprints the exact fields renderReminderRow actually displays -
  // NOT a reference/identity check, a content check. Speed/responsiveness
  // fix: found live, a row needed 2-3 taps to open. Root cause - the
  // stale-while-revalidate fetch below replaces the ENTIRE list's DOM
  // (remList.innerHTML = '' + rebuild) the moment fresh data lands, often
  // 200-500ms after the cached render; if that background response
  // resolves while a tap is still mid-flight (finger down, not yet
  // lifted), the row the finger is on gets torn out from under it and the
  // tap is lost - exactly a "needs another try" symptom, worse on a
  // slower phone/connection. When the fresh data is IDENTICAL to what's
  // already on screen (the overwhelmingly common case for a 30s poll),
  // skipping the rebuild entirely means the DOM nodes never move and a
  // tap in progress always completes normally.
  function remListFingerprint(items) {
    return (items || []).map((r) => [r.id, r.status, r.title, r.priority, r.dueAt, r.detail].join('\u0001')).join('\u0002');
  }
  let lastRemListFingerprint = null;
  // LIVE BUG FIX (2026-11, direct instruction) - a failed/non-2xx reminders
  // fetch must never be mistaken for "the server really returned zero" (the
  // same incident class as waAllStale above). true only for the duration of
  // a failed load; cleared the moment any load succeeds.
  let remStale = false;
  function wireRemRetryBtn() {
    const btn = document.getElementById('hrRemRetryBtn');
    if (btn) btn.addEventListener('click', () => {
      btn.disabled = true;
      btn.textContent = 'Retrying…';
      retryWithBackoff('reminders', async () => {
        await loadRemindersPage(activeRemFilter);
        if (remStale) throw new Error('Reminders retry still failing');
      }).catch(() => {
        // A REPEATED failure with the same cached items/filter never
        // changes renderRemindersData's own fingerprint (speed-fix skip,
        // see remListFingerprint), so the list area is never rebuilt and
        // this exact button instance would otherwise stay disabled
        // forever after its first retry tap - reset it here so a second
        // retry is still possible. A no-op once a real render replaced it
        // (the success path, or a fresh cold-failure rebuild).
        if (btn.isConnected) { btn.disabled = false; btn.textContent = 'Retry'; }
      });
    });
  }
  // Cold-start failure only (no cached data at all to fall back to) - the
  // list area becomes a clear "couldn't load" state with Retry, never the
  // ordinary empty-state text, and badges/chips are left exactly as their
  // last known-good values (never zeroed out from a failure).
  function renderRemLoadFailedState() {
    if (!remList) return;
    lastRemListFingerprint = null; // force a real rebuild once data does arrive
    remList.innerHTML = '<div class="wf-rem-empty">Couldn\'t load reminders. <button type="button" class="wf-link-btn" id="hrRemRetryBtn">Retry</button></div>';
    wireRemRetryBtn();
  }

  function renderRemindersData(data, filter) {
    remItemsById = new Map((data.items || []).map((r) => [r.id, r]));
    // The header badge always means the same thing everywhere it appears
    // (Home badge, hub tile, here) - total pending - never the filter
    // currently on screen, so it can never visibly disagree with the hub
    // tile/Home badge a moment later.
    setCountBadge(commsHeadBadge, data.counts.all);
    if (remSectionHeadLabel) remSectionHeadLabel.textContent = isCompletedFilter(filter) ? 'Completed Reminders' : 'Pending Reminders';
    // Task 9 (2026-11) - hrRemSectionBadge (a duplicate of the header
    // badge above) is removed from this line entirely, so Clear can sit
    // at its far right instead (see workforce.html/wi-theme.css).
    // Task 3a (2026-11) - nothing to select/clear on an empty list.
    if (remClearBtn) remClearBtn.hidden = data.items.length === 0;
    // "Today's Completed" row/badge is always TODAY's completed count,
    // never the full history (that lives under the Completed tab) -
    // regardless of which filter happens to be on screen right now.
    setCountBadge(remCompletedBadge, data.counts.todayCompleted || 0);
    if (remChips) {
      remChips.querySelectorAll('.wf-rem-chip').forEach((chip) => {
        const f = chip.dataset.filter;
        chip.setAttribute('aria-pressed', String(f === filter));
        const countEl = chip.querySelector('.wf-rem-chip-count');
        setCountBadge(countEl, data.counts[f] || 0, { allowZero: true });
      });
    }
    if (remList) {
      // remStale folded into the fingerprint so a stale-flag flip alone
      // (no item change) still forces the banner to actually appear/clear.
      const fp = filter + '::' + remStale + '::' + remListFingerprint(data.items);
      if (fp !== lastRemListFingerprint) {
        lastRemListFingerprint = fp;
        remList.innerHTML = '';
        if (!data.items.length) {
          // A failed load must never render identically to a genuine
          // zero-result state (same incident class as waAllStale/
          // renderWaAllList) - only ever "No pending reminders" when the
          // server really returned zero.
          remList.innerHTML = remStale
            ? '<div class="wf-rem-empty">Couldn\'t load reminders. <button type="button" class="wf-link-btn" id="hrRemRetryBtn">Retry</button></div>'
            : '<div class="wf-rem-empty">' + (isCompletedFilter(filter) ? 'No completed reminders yet.' : 'No pending reminders.') + '</div>';
          if (remStale) wireRemRetryBtn();
        } else {
          if (remStale) {
            remList.insertAdjacentHTML('afterbegin', '<div class="wf-comms-stale-banner">Couldn\'t update — <button type="button" class="wf-link-btn" id="hrRemRetryBtn">Retry</button></div>');
            wireRemRetryBtn();
          }
          data.items.forEach((r) => remList.appendChild(renderReminderRow(r)));
        }
      }
    }
  }

  // Stale-while-revalidate (speed fix), same approach as loadCommsPage:
  // render cached data (if any) instantly with no spinner, always refetch
  // fresh in the background, and only show the skeleton placeholder on a
  // true cold start. requestedFilter is captured at call time so a fast
  // filter-chip switch never lets a slower, now-stale response clobber
  // whatever filter is actually showing by the time it resolves; seqAtStart
  // does the same for a mutation (done/undo/...) that lands mid-flight.
  // Always fetches the FULL list (filter=everything) regardless of which
  // tab is requested - items.length here covers every status/date, so a
  // single response serves every tab via bucketReminders. Only the actual
  // page-open (showReminders) and a cache-invalidating mutation ever reach
  // the network; a plain tab tap (see the chip handler below) renders
  // straight from this same cached payload and never calls this function
  // at all when the cache is already warm.
  async function loadRemindersPage(filter) {
    activeRemFilter = filter || 'today';
    const requestedFilter = activeRemFilter;
    const seqAtStart = remMutationSeq;
    const cached = pageDataCache.reminders.get('everything');
    // No skeleton when the list already has real rows (e.g. right after
    // completeReminderRow's optimistic removal, which invalidates the
    // cache then reloads) - replacing them with a skeleton would make the
    // just-completed row flash back into view and then disappear again
    // once the fresh data arrives. Only a genuine cold load gets one.
    const hasExistingRender = Boolean(remList && remList.children.length && !remList.querySelector('.wf-skeleton-row'));
    if (cached) {
      applyReminderFilterFromCache(requestedFilter);
    } else if (remList && !hasExistingRender) {
      lastRemListFingerprint = null; // force the next real render to actually paint, not skip as "unchanged"
      remList.innerHTML = '<div class="wf-skeleton-list"><div class="wf-skeleton-row"></div><div class="wf-skeleton-row"></div><div class="wf-skeleton-row"></div></div>';
    }
    let data;
    try {
      const resp = await fetch('/api/workforce/hr-assistant/reminders?filter=everything');
      data = await resp.json();
      // LIVE BUG FIX (2026-11, direct instruction) - fetch() only rejects on
      // a network failure, never on an HTTP error status, so a genuine
      // backend failure (e.g. the route's own 500 on a KV/Redis outage)
      // used to parse fine as JSON ({error: ...}, no items/counts at all)
      // and flow straight through to renderRemindersData as if it were real
      // data - same incident class as fetchWaAllPage's own !r.ok check.
      if (!resp.ok) throw new Error((data && data.error) || 'Reminders list read failed');
      remStale = false;
      if (remMutationSeq === seqAtStart) { pageDataCache.reminders.set('everything', { data, at: Date.now() }); persistMapCache('reminders', pageDataCache.reminders); }
    } catch (err) {
      // Never fall back to a fake "zero reminders" shape - that would be
      // indistinguishable from the server genuinely returning zero. A
      // still-good cache keeps showing its real rows (now with a stale
      // banner); with nothing cached at all, the list area shows a clear
      // "couldn't load" state with Retry instead.
      remStale = true;
      if (activeRemFilter !== requestedFilter) return;
      if (remMutationSeq !== seqAtStart) return;
      if (cached) {
        renderRemindersData({ items: bucketReminders(cached.data.items, requestedFilter, new Date()), counts: cached.data.counts }, requestedFilter);
      } else {
        renderRemLoadFailedState();
      }
      return;
    }
    if (activeRemFilter !== requestedFilter) return; // filter/page changed before this resolved
    if (remMutationSeq !== seqAtStart) return; // a mutation landed mid-flight - a fresh load for it is already underway
    renderRemindersData({ items: bucketReminders(data.items, requestedFilter, new Date()), counts: data.counts }, requestedFilter);
  }

  function showReminders() {
    setPanelView('reminders');
    loadRemindersPage('today');
    loadAutomationsBadgeAndList(false);
    // SPEED FIX (2026-11, direct instruction) - same exact bug shape as
    // the earlier Data access fix (29a1f14): loadWorkflowsBadgeAndList's
    // own openWorkflowList() already has the correct cache-first shape
    // (render pageDataCache.workflows instantly if warm, else skeleton),
    // but nothing ever warmed pageDataCache.workflows before the owner
    // actually tapped "Automated Workflows" - automations got warmed
    // here (the line above) the moment Reminders opened, workflows never
    // did, so Automated Workflows alone always paid a full live round
    // trip on first tap. Mirrors the line above exactly.
    loadWorkflowsBadgeAndList(false);
  }
  if (remChips) {
    remChips.addEventListener('click', (e) => {
      const chip = e.target.closest('.wf-rem-chip');
      if (!chip) return;
      if (remSelectMode) setRemSelectMode(false); // Task 3a - switching tabs exits selection mode
      const filter = chip.dataset.filter;
      activeRemFilter = filter;
      syncTopRemindersFilter(filter);
      // Instant client-side-only switch when the full list is already
      // cached (the overwhelmingly common case, since showReminders()
      // always warms it first) - falls back to a real load only on a
      // genuine cold cache (e.g. a mutation invalidated it a moment ago).
      if (!applyReminderFilterFromCache(filter)) loadRemindersPage(filter);
    });
  }
  if (remCompletedRow) {
    remCompletedRow.addEventListener('click', () => {
      if (remSelectMode) setRemSelectMode(false); // Task 3a - switching tabs exits selection mode
      // Its own back-stack level (item 3) - distinct from whichever filter
      // chip is currently active, so Back returns to THAT tab exactly as
      // left, not all the way out to the hub.
      pushNav({ type: 'reminders', filter: 'completedToday' });
      activeRemFilter = 'completedToday';
      if (!applyReminderFilterFromCache('completedToday')) loadRemindersPage('completedToday');
    });
  }

  // ---- Add/Edit Reminder sheet (simple slide-up, see CSS comment) ----
  let editingReminderId = null;
  function openReminderSheet(existing) {
    editingReminderId = existing ? existing.id : null;
    remSheetTitle.textContent = existing ? 'Edit Reminder' : 'Add Reminder';
    remFieldTitle.value = existing ? existing.title : '';
    remFieldDetail.value = existing ? (existing.detail || '') : '';
    if (existing && existing.dueAt) {
      const d = new Date(existing.dueAt);
      remFieldDate.value = d.toISOString().slice(0, 10);
      remFieldTime.value = existing.hasTime ? d.toLocaleTimeString('en-GB', { hour12: false, hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '';
      remFieldNoTime.checked = !existing.hasTime;
    } else {
      remFieldDate.value = new Date().toISOString().slice(0, 10);
      remFieldTime.value = '';
      remFieldNoTime.checked = false;
    }
    remFieldPriority.value = existing ? existing.priority : 'medium';
    remFieldRepeat.value = existing ? existing.repeat : 'none';
    // Reset the Save button back to idle - runButtonAction leaves it in
    // .is-success after a previous save (by design, since a dismissed
    // card never needs resetting), but this sheet is reused across opens.
    if (remSheetSaveBtn) { remSheetSaveBtn.classList.remove('is-loading', 'is-success', 'is-error'); remSheetSaveBtn.disabled = false; }
    remSheetBackdrop.hidden = false;
    remSheet.hidden = false;
    void remSheet.offsetHeight;
    remSheetBackdrop.classList.add('open');
    remSheet.classList.add('open');
  }
  function closeReminderSheet() {
    remSheetBackdrop.classList.remove('open');
    remSheet.classList.remove('open');
    setTimeout(() => { remSheetBackdrop.hidden = true; remSheet.hidden = true; }, 320);
  }
  if (remAddBtn) remAddBtn.addEventListener('click', () => openReminderSheet(null));
  if (remSheetCloseBtn) remSheetCloseBtn.addEventListener('click', closeReminderSheet);
  if (remSheetCancelBtn) remSheetCancelBtn.addEventListener('click', closeReminderSheet);
  if (remSheetBackdrop) remSheetBackdrop.addEventListener('click', closeReminderSheet);
  if (remSheetSaveBtn) {
    remSheetSaveBtn.addEventListener('click', async () => {
      const title = remFieldTitle.value.trim();
      if (!title) { remFieldTitle.focus(); return; }
      const payload = {
        title,
        detail: remFieldDetail.value.trim(),
        date: remFieldDate.value || null,
        time: remFieldNoTime.checked ? null : (remFieldTime.value || null),
        priority: remFieldPriority.value,
        repeat: remFieldRepeat.value
      };
      const url = editingReminderId ? '/api/workforce/hr-assistant/reminders/' + encodeURIComponent(editingReminderId) : '/api/workforce/hr-assistant/reminders';
      await runButtonAction(remSheetSaveBtn, () => postJsonOrThrow(url, payload), () => {
        invalidateReminderCache();
        closeReminderSheet();
        if (panelView === 'reminderDetail' && editingReminderId) openReminderDetail(editingReminderId);
        else loadRemindersPage(activeRemFilter);
      }, { resetAfterSuccess: true });
    });
  }

  // ---- Reminder detail ----
  function buildReminderDetail(r) {
    const rows = [
      ['Title', r.title],
      ['Detail', r.detail || '—'],
      ['Due', reminderTimeLabel(r) || 'No date set'],
      ['Priority', priorityLabel(r.priority)],
      ['Source', sourceLabel(r.source)],
      ['Repeat', r.repeat === 'none' ? 'None' : r.repeat.charAt(0).toUpperCase() + r.repeat.slice(1)],
      ['Status', r.status.charAt(0).toUpperCase() + r.status.slice(1)]
    ];
    let html = '<div class="wf-rem-detail-card">' + rows.map(([label, value]) =>
      '<div><div class="wf-rem-detail-field-label">' + escapeHtml(label) + '</div><div class="wf-rem-detail-field-value">' + escapeHtml(value) + '</div></div>'
    ).join('') + '</div>';
    html += '<div class="wf-convo-action-group">';
    if (r.status === 'pending') {
      html += '<span class="wf-convo-action-row">' +
        '<button type="button" class="wf-convo-action-btn primary" data-rd-action="done">Mark done</button>' +
        '<button type="button" class="wf-convo-action-btn outline" data-rd-action="edit">Edit</button>' +
        '<button type="button" class="wf-convo-action-btn danger" data-rd-action="cancel">Cancel</button>' +
      '</span>';
      html += '<span class="wf-convo-action-row">' +
        '<button type="button" class="wf-convo-action-btn outline" data-rd-snooze="15">Snooze 15m</button>' +
        '<button type="button" class="wf-convo-action-btn outline" data-rd-snooze="60">Snooze 1h</button>' +
        '<button type="button" class="wf-convo-action-btn outline" data-rd-snooze="tomorrow10">Tomorrow 10AM</button>' +
      '</span>';
    } else {
      html += '<span class="wf-convo-action-row"><button type="button" class="wf-convo-action-btn outline" data-rd-action="undo">Undo</button></span>';
    }
    if (r.linkedChatId) {
      html += '<span class="wf-convo-action-row"><button type="button" class="wf-convo-action-btn outline" data-rd-action="open-chat">Open WhatsApp conversation</button></span>';
    }
    html += '</div>';
    return html;
  }

  function openReminderDetail(id) {
    const r = remItemsById.get(id);
    if (!r) return;
    setPanelView('reminderDetail');
    if (commsHeadTitle) commsHeadTitle.textContent = r.title;
    remDetailBody.innerHTML = buildReminderDetail(r);
    remDetailBody.querySelectorAll('[data-rd-action]').forEach((b) => {
      b.addEventListener('click', async () => {
        const action = b.dataset.rdAction;
        if (action === 'edit') { openReminderSheet(r); return; }
        if (action === 'open-chat') { pushNav({ type: 'conversation', chatId: r.linkedChatId }); openConversationPage(r.linkedChatId); return; }
        const map = { done: 'done', cancel: 'cancel', undo: 'undo' };
        const toastText = action === 'done' ? 'Marked done ✓' : action === 'cancel' ? 'Cancelled' : 'Undone';
        await runButtonAction(b, () => postJsonOrThrow('/api/workforce/hr-assistant/reminders/' + encodeURIComponent(id) + '/' + map[action], {}), () => {
          invalidateReminderCache();
          showActionToast(toastText);
          // Back to whichever Reminders tab this detail was opened from
          // (already below it on the stack) - not a forward navigation,
          // so this pops rather than pushing a new 'reminders' entry.
          navBack();
        });
      });
    });
    remDetailBody.querySelectorAll('[data-rd-snooze]').forEach((b) => {
      b.addEventListener('click', async () => {
        const which = b.dataset.rdSnooze;
        let body;
        if (which === 'tomorrow10') {
          const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(10, 0, 0, 0);
          body = { until: d.toISOString() };
        } else {
          body = { minutes: Number(which) };
        }
        await runButtonAction(b, () => postJsonOrThrow('/api/workforce/hr-assistant/reminders/' + encodeURIComponent(id) + '/snooze', body), () => {
          invalidateReminderCache();
          showActionToast('Snoozed');
          navBack();
        });
      });
    });
  }

  // Task 6 (2026-11) - `form` is a plain <div> now (no native form-submit
  // event to listen for), so Enter-to-send and the send button are wired
  // directly: Enter in the input (without Shift, which stays a newline)
  // and a click on the send button both call the same handler a submit
  // event used to.
  async function sendAssistantMessage(e) {
    e.preventDefault();
    const text = input.value.trim();
    const attachment = pendingAttachment;
    if (!text && !attachment) return;

    input.value = '';
    autoResizeAssistantInput();
    input.disabled = true;
    const sendBtn = form.querySelector('.wf-ai-send-btn');
    if (sendBtn) sendBtn.disabled = true;
    clearAttachment();

    addBubble('user', text || ('Shared a file: ' + attachment.name), attachment);

    // Attachments aren't wired to anything yet - neither provider can see or
    // analyze the file (see setAttachment above, it never leaves the
    // browser), so this says so explicitly rather than silently answering
    // only the typed text and leaving the person to guess whether the file
    // was used.
    if (attachment) {
      addBubble('assistant', "I can't analyze attachments yet - that'll work once the AI provider is connected. " + (text ? "I'll answer your question below, but I haven't looked at " + attachment.name + '.' : "I haven't looked at " + attachment.name + '.'));
    }

    if (!text) {
      input.disabled = false;
      if (sendBtn) sendBtn.disabled = false;
      // Task 7 (2026-11) - never re-focus here: the keyboard should only
      // open when the person actually taps the input themselves.
      return;
    }

    history.push({ role: 'user', text });
    const loadingRow = addLoadingBubble();

    // One request attempt; throws on any non-OK response (including a
    // Vercel function timeout, which comes back as a non-JSON error
    // page, not just a network failure) so the caller can retry it.
    async function attemptChatRequest() {
      const resp = await fetch('/api/workforce/hr-assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          history: history.slice(-10),
          conversationId: currentConversationId,
          attachmentName: attachment ? attachment.name : null
        })
      });
      if (!resp.ok) throw new Error('chat request failed: ' + resp.status);
      return resp.json();
    }

    try {
      let data;
      try {
        data = await attemptChatRequest();
      } catch (firstErr) {
        // The stronger AI sometimes takes long enough to hit a timeout -
        // a single automatic retry covers that transient case so the
        // person doesn't have to notice a failure and retry it
        // themselves; only a second failure is shown as a real error.
        data = await attemptChatRequest();
      }
      removeLoadingBubble(loadingRow);
      if (data.conversationId) currentConversationId = data.conversationId;
      addBubble('assistant', data.reply || 'Done.');
      history.push({ role: 'assistant', text: data.reply || '' });
      if (data.card) {
        addCard(data.card);
        if (isReportCard(data.card)) addReportButtons(data.card, detectFormatFromText(text));
        else if (data.actions && data.actions.length) addActions(data.actions);
      } else if (data.actions && data.actions.length) {
        addActions(data.actions);
      }
    } catch (err) {
      removeLoadingBubble(loadingRow);
      addBubble('assistant', 'Something went wrong. Please try again.');
    } finally {
      input.disabled = false;
      if (sendBtn) sendBtn.disabled = false;
      // Task 7 (2026-11) LIVE BUG FIX: re-focusing here opened the keyboard
      // by itself the instant SUBH's reply arrived, even though the person
      // never tapped the input again - the keyboard should only open on an
      // actual tap.
    }
  }
  const sendAssistantBtn = document.getElementById('hrAssistantSendBtn');
  if (sendAssistantBtn) sendAssistantBtn.addEventListener('click', sendAssistantMessage);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) sendAssistantMessage(e);
  });

  // ---------- SUBH Automated Tasks ----------
  // Built from the approved sample (WI-Redesign-Kit/reference/
  // subh-automation-sample.html) - same sections/order/copy/flow, real
  // data and a real Claude call in place of the sample's own demo data and
  // toy keyword parser. Reuses every existing helper already defined above
  // (postJson/postJsonOrThrow/runButtonAction/showActionToast/
  // showConfirmDialog/escapeHtml/setCountBadge/pushNav/setPanelView) rather
  // than introducing a second copy of any of them.
  const AUTO_EXAMPLES = [
    'Proti maser 1 tarikh 10 tay, jader confirmation ei mashe pending, tader HOD ke alada mail korbe'
  ];
  const AUTO_PLACEHOLDERS = ['{Employee_No}', '{Employee_Name}', '{Designation}', '{Current_Month}', '{Current_Year}'];
  const AUTO_SOURCE_LABELS = { master: 'Employee Master', confirmations: 'Probation Confirmations', birthdays: 'Birthdays', exits: 'Exits (currently inactive)', sheet: 'Custom Google Sheet', none: 'No data — just a message' };
  const AUTO_EMP_COLUMNS = ['Employee_No', 'Employee_Name', 'Designation', 'Department', 'Location', 'Company', 'DOJ', 'Confirmation Date', 'DOB', 'Tenure', 'Total Experience', 'Employment Type', 'Status', 'Reporting DOER', 'Reporting Manager', 'Official Email', 'Personal Email', 'Contact No'];
  const AUTO_EMP_PERSON_COLS = [['reportingDoer', 'Reporting DOER'], ['reportingManager', 'Reporting Manager'], ['self', 'The employee (own email/phone)']];

  let autoEditingId = null;
  let autoPlan = null;        // the full plan object being edited - null until Ask SUBH / an edit populates it
  let autoSchedule = { date: '', time: '10:00', repeat: 'monthly', every: 2 };
  // Task 12 (2026-11) - monthDays/lastDayOfMonth only ever come from Ask
  // SUBH's own structured schedule extraction - there is no manual picker
  // for "twice a month"/"last day of the month" in the Repeat segment, so
  // they are held here (not read from any DOM control) and carried
  // through to Save as-is, UNTIL the owner manually touches Date/Repeat/
  // Every/Unit/weekday chips - at that point they are cleared, since a
  // manual edit means the owner is now defining the schedule plainly.
  let autoScheduleExtra = { monthDays: null, lastDayOfMonth: false };
  let autoSelected = new Set();   // selectedEmployeeIds, when rec === 'selected'
  let autoExcluded = new Set();   // row keys left out by the owner in the understanding table
  let autoTableCols = [];
  let autoConfirmed = false;
  let autoEmployeesCache = null;  // [{employeeId,name,department,email,contactNumber}], fetched once per session
  let autoLastPreview = null;     // last /automations/preview response, reused by the summary box + Preview sheet
  let autoSheetContext = null;    // { sheetUrl, sheetId, fileName, tabs:[{title,headers,rowCount}] } - the currently loaded sheet, sent along with every Ask SUBH call so it can understand "the Addition sheet"
  let autoServiceAccountEmail = null;
  // Same chip-picker component as the app's existing "Send Mail" popup
  // (createMailChipField, defined in workforce.js - loaded before this
  // script, so it's a plain global here) - type a name, pick a real HR-
  // master address, or type+Enter a raw email. A dedicated instance, never
  // the Send Mail popup's own mailCcField/mailToField.
  const autoCcField = createMailChipField('autoCcChipInput', 'autoCcInput', 'autoCcSuggest');
  // TASK 1 (2026-11), direct instruction - "Outside emails" parity port,
  // same noDirectory reasoning as Create Workflow's own wfOutsideField.
  const autoOutsideField = createMailChipField('autoOutsideChipInput', 'autoOutsideInput', 'autoOutsideSuggest', { noDirectory: true });

  // Task 2: Automated Tasks' own toast is now a thin wrapper around the
  // one shared showProToast component (top-anchored, since these two
  // pages hide the assistant input bar and keep Save/Preview/Send test
  // inline at the bottom of the page instead) - never the Reminders
  // page's black pill (showActionToast/#hrRemToast, left completely
  // untouched for every other caller in this file).
  function showAutoToast(text, type) {
    showProToast({ title: text, type: type || 'success', anchor: 'top' });
  }
  // Every automation action routed through runButtonAction uses this
  // toast for its error path too (opts.toastFn), instead of the global
  // black-pill one every other button in this file still uses by default.
  const AUTO_TOAST_ERR = { toastFn: (msg) => showAutoToast(msg, 'error') };

  function autoSegVal(container) { const b = container && container.querySelector('button.on'); return b ? b.dataset.v : null; }
  // Task 10 (2026-11) - [data-v] scopes this to the segment's OWN buttons
  // only: the "Attachment as" button nests its own PDF/Excel dropdown
  // (data-fmt, not data-v) inside autoPlaceSeg, and this must never touch
  // that dropdown's own independent .on state.
  function autoSetSeg(container, v) { if (!container) return; container.querySelectorAll('button[data-v]').forEach((b) => b.classList.toggle('on', b.dataset.v === v)); }
  // Task 10 (2026-11) - "Attachment as" PDF/Excel, independent of (and
  // never disturbed by) the body/pdf segment's own .on state above.
  function autoAttachFormatVal() {
    const b = autoAttachDropdown && autoAttachDropdown.querySelector('button.on');
    return b ? b.dataset.fmt : 'pdf';
  }
  function autoSetAttachFormat(fmt) {
    if (!autoAttachDropdown) return;
    autoAttachDropdown.querySelectorAll('button[data-fmt]').forEach((b) => b.classList.toggle('on', b.dataset.fmt === fmt));
  }
  function closeAutoAttachDropdown() { if (autoAttachDropdown) autoAttachDropdown.classList.add('hidden'); }

  async function fetchAutoEmployees() {
    if (autoEmployeesCache) return autoEmployeesCache;
    try {
      const resp = await fetch('/api/workforce/hr-assistant/automations/employees');
      const data = await resp.json();
      autoEmployeesCache = data.items || [];
    } catch (err) { autoEmployeesCache = []; }
    return autoEmployeesCache;
  }

  // ---------- List page ----------
  function autoStatusPill(t) {
    if (t.status === 'active') return '<span class="wf-auto-task-status active">Active</span>';
    if (t.status === 'completed') return '<span class="wf-auto-task-status completed">Completed</span>';
    if (t.status === 'paused') return '<span class="wf-auto-task-status paused">Paused</span>';
    if (t.status === 'failed') return '<span class="wf-auto-task-status failed">Failed</span>';
    return '<span class="wf-auto-task-status pending">Waiting for first-run approval</span>';
  }
  function autoRecLabel(t) {
    if (t.plan.rec === 'column') return 'Person in "' + (t.plan.recCol === 'self' ? 'own contact' : (AUTO_EMP_PERSON_COLS.find((p) => p[0] === t.plan.recCol) || [, t.plan.recCol])[1]) + '"';
    return (t.plan.selectedEmployeeIds || []).length + ' recipient(s)';
  }
  function autoRepeatLabel(t) { return describeScheduleRule(t.schedule); }
  function autoWhen(iso) { return iso ? new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '—'; }
  // PERF FIX (2026-11), direct instruction - factored the per-item markup
  // out of renderAutomationList so a single card can be re-rendered in
  // place (patchAutomationCard below) after Approve/Pause/Resume/Run now,
  // instead of re-fetching and rebuilding the WHOLE list for a one-row
  // change. `data-card-id` on the outer wrapper is new (purely additive -
  // nothing else reads/depends on its absence) so that single card can be
  // found and replaced directly.
  function automationCardHtml(t) {
    const srcLabel = t.plan.source === 'sheet' ? 'Custom Google Sheet' : (AUTO_SOURCE_LABELS[t.plan.source] || 'Data');
    const missed = t.pendingMissedRun ? '<div class="wf-auto-missed">⚠ Missed run (' + escapeHtml(autoWhen(t.pendingMissedRun.scheduledFor)) + ') — send now?<div class="wf-auto-actions"><button type="button" class="primary wf-card-action-btn" data-a="missed-send" data-id="' + escapeHtml(t.id) + '">Send</button><button type="button" class="plain wf-card-action-btn" data-a="missed-skip" data-id="' + escapeHtml(t.id) + '">Skip</button></div></div>' : '';
    return '<div class="wf-auto-task-card" data-card-id="' + escapeHtml(t.id) + '">' +
      '<div class="wf-auto-task-head"><div style="flex:1;min-width:0">' +
        '<div class="wf-auto-task-subject">' + escapeHtml(t.subject) + '</div>' +
        '<div class="wf-auto-hint">' + escapeHtml(srcLabel) + '</div>' +
        '<div class="wf-auto-hint">' + (t.plan.mediator === 'mail' ? '✉️ Mail' : '💬 WhatsApp') + ' · ' + escapeHtml(autoRepeatLabel(t)) + ' · ' + escapeHtml(autoRecLabel(t)) + '</div>' +
        '<div class="wf-auto-hint">Next: <b>' + (t.status === 'paused' ? '— (paused)' : escapeHtml(autoWhen(t.nextRunAt))) + '</b>' + (t.lastRun ? ' · Last run: ' + escapeHtml(autoWhen(t.lastRun.at)) + ' · ' + t.lastRun.sentCount + ' sent, ' + t.lastRun.skippedCount + ' skipped' : '') + '</div>' +
      '</div>' + autoStatusPill(t) + '</div>' +
      missed +
      '<div class="wf-auto-actions">' +
        (t.status === 'pending_approval' ? '<button type="button" class="primary wf-card-action-btn" data-a="approve" data-id="' + escapeHtml(t.id) + '">Approve first run</button>' : '') +
        '<button type="button" class="plain wf-card-action-btn" data-a="preview" data-id="' + escapeHtml(t.id) + '">Preview</button>' +
        '<button type="button" class="plain wf-card-action-btn" data-a="run" data-id="' + escapeHtml(t.id) + '">Run now</button>' +
        '<button type="button" class="plain wf-card-action-btn" data-a="edit" data-id="' + escapeHtml(t.id) + '">Edit</button>' +
        (t.status === 'paused' ? '<button type="button" class="plain wf-card-action-btn" data-a="resume" data-id="' + escapeHtml(t.id) + '">Resume</button>' : (t.status === 'active' ? '<button type="button" class="plain wf-card-action-btn" data-a="pause" data-id="' + escapeHtml(t.id) + '">Pause</button>' : '')) +
        '<button type="button" class="danger wf-card-action-btn" data-a="delete" data-id="' + escapeHtml(t.id) + '">Delete</button>' +
      '</div></div>';
  }
  function renderAutomationList(items) {
    if (!autoList) return;
    if (!items.length) { autoList.innerHTML = '<div class="wf-rem-empty">No automated tasks yet.<br>Tap "New Automated Task" to create one.</div>'; return; }
    autoList.innerHTML = items.map(automationCardHtml).join('');
  }
  // Replaces exactly ONE card's DOM node with freshly-built HTML from its
  // updated item - never a full list refetch+rerender for a one-row
  // change (Approve/Pause/Resume/Run now all have the real, already-
  // mutated item in hand from their own POST response, so this needs no
  // extra network call either). Falls back to the full reload only if the
  // card genuinely isn't in the DOM yet (shouldn't happen in practice).
  function patchAutomationCard(item) {
    if (pageDataCache.automations) {
      const idx = pageDataCache.automations.findIndex((x) => x.id === item.id);
      if (idx !== -1) pageDataCache.automations[idx] = item;
    }
    const card = autoList && autoList.querySelector('[data-card-id="' + CSS.escape(item.id) + '"]');
    if (!card) { loadAutomationsBadgeAndList(true); return; }
    card.outerHTML = automationCardHtml(item);
    if (pageDataCache.automations) setCountBadge(autoTasksBadge, pageDataCache.automations.filter((t) => t.status === 'active' || t.status === 'pending_approval').length, { allowZero: true });
  }
  // Stale-while-revalidate (speed fix, same convention as loadCommsPage) -
  // the list used to only ever fetch fresh, so re-opening it always left
  // the page blank/stale until a round-trip finished and any tap in that
  // window landed on dead content. Cached items also back the Edit
  // action below, so it never needs a redundant second fetch.
  async function loadAutomationsBadgeAndList(renderList) {
    if (renderList && pageDataCache.automations) renderAutomationList(pageDataCache.automations);
    else if (renderList && autoList) autoList.innerHTML = '<div class="wf-skeleton-list"><div class="wf-skeleton-row"></div><div class="wf-skeleton-row"></div></div>';
    try {
      const resp = await fetch('/api/workforce/hr-assistant/automations');
      const data = await resp.json();
      const items = data.items || [];
      pageDataCache.automations = items;
      setCountBadge(autoTasksBadge, items.filter((t) => t.status === 'active' || t.status === 'pending_approval').length, { allowZero: true });
      if (renderList && panelView === 'automationList') renderAutomationList(items);
      return items;
    } catch (err) {
      if (pageDataCache.automations) return pageDataCache.automations; // keep showing the still-valid cached render
      if (renderList && autoList) autoList.innerHTML = '<div class="wf-rem-empty">Could not load automated tasks.</div>';
      return [];
    }
  }
  function openAutomationList() {
    setPanelView('automationList');
    loadAutomationsBadgeAndList(true);
  }
  if (autoTasksBar) autoTasksBar.addEventListener('click', () => { pushNav({ type: 'automationList' }); openAutomationList(); });
  if (autoNewBtn) autoNewBtn.addEventListener('click', () => { pushNav({ type: 'automation', task: null }); openAutomationCreate(null); });
  if (autoTaskBtn) autoTaskBtn.addEventListener('click', () => { pushNav({ type: 'automation', task: null }); openAutomationCreate(null); });
  if (autoList) {
    autoList.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-a]');
      if (!b) return;
      const id = b.dataset.id, action = b.dataset.a;
      if (action === 'preview') { await runButtonAction(b, () => autoPreviewSaved(id), null, { resetAfterSuccess: true, toastFn: AUTO_TOAST_ERR.toastFn }); return; }
      if (action === 'edit') {
        await runButtonAction(b, async () => {
          const items = pageDataCache.automations || await loadAutomationsBadgeAndList(false);
          const t = items.find((x) => x.id === id);
          if (!t) throw new Error('Could not load that task.');
          return t;
        }, (t) => { pushNav({ type: 'automation', task: t }); openAutomationCreate(t); }, { resetAfterSuccess: true, toastFn: AUTO_TOAST_ERR.toastFn });
        return;
      }
      // PERF FIX (2026-11), direct instruction - approve/pause/resume/run/
      // missed-send/missed-skip all now patch just their own card from the
      // updated item their own POST response already carries
      // (patchAutomationCard above), instead of re-fetching and rebuilding
      // the whole list for a one-row change.
      if (action === 'approve') { await runButtonAction(b, () => postJsonOrThrow('/api/workforce/hr-assistant/automations/' + encodeURIComponent(id) + '/approve', {}), (r) => { showAutoToast('First run approved — it will send automatically at its scheduled time.'); patchAutomationCard(r.item); }, AUTO_TOAST_ERR); return; }
      if (action === 'pause') { await runButtonAction(b, () => postJsonOrThrow('/api/workforce/hr-assistant/automations/' + encodeURIComponent(id) + '/pause', {}), (r) => { showAutoToast('Paused — no future sends.'); patchAutomationCard(r.item); }, AUTO_TOAST_ERR); return; }
      if (action === 'resume') { await runButtonAction(b, () => postJsonOrThrow('/api/workforce/hr-assistant/automations/' + encodeURIComponent(id) + '/resume', {}), (r) => { showAutoToast('Resumed.'); patchAutomationCard(r.item); }, AUTO_TOAST_ERR); return; }
      if (action === 'run') {
        if (!(await showConfirmDialog('Run this task now? It will really send to everyone who matches, right now.', { confirmLabel: 'Run now' }))) return;
        await runButtonAction(b, () => postJsonOrThrow('/api/workforce/hr-assistant/automations/' + encodeURIComponent(id) + '/run-now', {}), (r) => { showAutoToast('Run complete: ' + (r.sentCount || 0) + ' sent, ' + (r.skippedCount || 0) + ' skipped.'); if (r.item) patchAutomationCard(r.item); else loadAutomationsBadgeAndList(true); }, AUTO_TOAST_ERR);
        return;
      }
      if (action === 'delete') {
        if (!(await showConfirmDialog('Delete this automated task? This can\'t be undone.', { confirmLabel: 'Delete' }))) return;
        // Same proven "fade+collapse in place, no refetch" pattern as
        // every other card-delete in this file (see dismissCard's own
        // comment) - just also splices pageDataCache so a later cache-
        // first render never resurrects the deleted row.
        await runButtonAction(b, () => fetchDeleteAutomation(id), () => {
          showAutoToast('Deleted.');
          if (pageDataCache.automations) pageDataCache.automations = pageDataCache.automations.filter((x) => x.id !== id);
          dismissCard(b.closest('.wf-auto-task-card'));
          if (pageDataCache.automations) setCountBadge(autoTasksBadge, pageDataCache.automations.filter((t) => t.status === 'active' || t.status === 'pending_approval').length, { allowZero: true });
        }, AUTO_TOAST_ERR);
        return;
      }
      if (action === 'missed-send') { await runButtonAction(b, () => postJsonOrThrow('/api/workforce/hr-assistant/automations/' + encodeURIComponent(id) + '/missed-run/send', {}), (r) => { showAutoToast('Sent: ' + (r.sentCount || 0) + ' sent, ' + (r.skippedCount || 0) + ' skipped.'); if (r.item) patchAutomationCard(r.item); else loadAutomationsBadgeAndList(true); }, AUTO_TOAST_ERR); return; }
      if (action === 'missed-skip') { await runButtonAction(b, () => postJsonOrThrow('/api/workforce/hr-assistant/automations/' + encodeURIComponent(id) + '/missed-run/skip', {}), (r) => { showAutoToast('Skipped.'); patchAutomationCard(r.item); }, AUTO_TOAST_ERR); return; }
    });
  }
  // DELETE has no body to send via postJsonOrThrow's POST-only helper -
  // a tiny dedicated fetch instead of adding a method param to every other
  // postJson caller in this file.
  async function fetchDeleteAutomation(id) {
    const resp = await fetch('/api/workforce/hr-assistant/automations/' + encodeURIComponent(id), { method: 'DELETE' });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data.error || 'Request failed.');
    return data;
  }

  // ---------- Create/Edit page ----------
  // Task 9b (2026-11), REVERSED by Task 15a (2026-11) per direct
  // instruction: the Create page's own default schedule is the real
  // current IST date/time, to the EXACT minute - never rounded up to the
  // next 5-minute mark (Task 9b's own rounding) and never a blank
  // date/hardcoded 10:00. Mirrors the backend's own istParts
  // (automationService.js), computed client-side via the same
  // Intl-in-Asia/Kolkata technique so it's correct regardless of the
  // device's own timezone setting. The Ask SUBH/Save logic (e.g.
  // ensureNotTooSoon on the backend) is untouched - this only affects
  // what the schedule fields are pre-filled with when the page opens.
  function currentIstDateTime() {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const get = (t) => parts.find((p) => p.type === t).value;
    const pad = (n) => String(n).padStart(2, '0');
    return { date: get('year') + '-' + pad(Number(get('month'))) + '-' + pad(Number(get('day'))), time: pad(Number(get('hour'))) + ':' + pad(Number(get('minute'))) };
  }
  function autoResetForm() {
    autoEditingId = null; autoPlan = null; autoConfirmed = false; autoExcluded = new Set(); autoSelected = new Set();
    autoTableCols = ['Employee_No', 'Employee_Name', 'Designation', 'Department'];
    const defaultWhen = currentIstDateTime();
    autoSchedule = { date: defaultWhen.date, time: defaultWhen.time, repeat: 'monthly', every: 2 };
    autoScheduleExtra = { monthDays: null, lastDayOfMonth: false };
    if (autoSubject) autoSubject.value = '';
    if (autoAsk) autoAsk.value = '';
    if (autoUnderstand) autoUnderstand.innerHTML = '';
    // Task 15b (2026-11) LIVE BUG FIX: autoRefreshSummary (the only thing
    // that ever writes autoSummary's content) bails out early while there
    // is no autoPlan yet (just reset to null above) - on a fresh open this
    // left the box's own HTML completely empty, rendering as a bare
    // tinted strip (.wf-auto-summary's own background/padding, no text)
    // until Ask SUBH produced a plan. A plain placeholder line now fills
    // it immediately on open, in the box's own established format.
    if (autoSummary) autoSummary.innerHTML = '<div class="wf-auto-summary-title">Summary</div><div class="wf-auto-summary-line">⚠ Ask SUBH and confirm the plan first</div>';
    autoSheetContext = null;
    if (autoSheetUrl) autoSheetUrl.value = '';
    if (autoSheetMsg) { autoSheetMsg.textContent = ''; autoSheetMsg.classList.add('hidden'); }
    if (autoSheetInfo) autoSheetInfo.innerHTML = '';
    autoSetSeg(autoGroupSeg, 'each');
    autoSetSeg(autoRecSeg, 'selected');
    autoSetSeg(autoMedSeg, 'mail');
    autoSetSeg(autoPlaceSeg, 'body');
    autoSetAttachFormat('pdf');
    closeAutoAttachDropdown();
    autoSetSeg(autoRepSeg, 'monthly');
    if (autoMailSubj) autoMailSubj.value = '';
    if (autoBody) autoBody.value = '';
    if (autoTableToggle) autoTableToggle.checked = false;
    if (autoDate) autoDate.value = defaultWhen.date;
    if (autoTime) autoTime.value = defaultWhen.time;
    if (autoEvery) autoEvery.value = 2;
    if (autoCustomUnit) autoCustomUnit.value = 'months';
    if (autoWeekdaysSeg) renderWeekdaySeg(autoWeekdaysSeg, []);
    autoCcField.reset();
    // TASK 1 (2026-11), direct instruction - "Sheet options"/"Outside
    // emails"/"Working day", all off/empty by default = today's exact
    // behaviour, same discipline Create Workflow's own Phase 4 addition
    // already followed.
    if (autoOnlyWhereVal) autoOnlyWhereVal.value = '';
    if (autoAfterSendVal) autoAfterSendVal.value = '';
    if (autoAfterSendDate) autoAfterSendDate.checked = false;
    autoOutsideField.reset();
    if (autoSkipToNextWorkingDay) autoSkipToNextWorkingDay.checked = false;
    if (autoScheduleNextRun) autoScheduleNextRun.textContent = '';
    if (autoEmpSearch) autoEmpSearch.value = '';
    renderAutoRecCols();
    renderAutoSheetOptionCols();
  }
  function autoPopulateForm(t) {
    autoEditingId = t.id;
    autoPlan = JSON.parse(JSON.stringify(t.plan));
    autoConfirmed = true;
    autoExcluded = new Set(t.excludedKeys || []);
    autoSelected = new Set(t.plan.selectedEmployeeIds || []);
    autoTableCols = [...(t.plan.tableColumns || [])];
    autoSchedule = Object.assign({ date: '', time: '10:00', repeat: 'monthly', every: 2, unit: 'months', weekdays: [] }, t.schedule);
    autoScheduleExtra = { monthDays: t.schedule.monthDays || null, lastDayOfMonth: Boolean(t.schedule.lastDayOfMonth) };
    if (autoSubject) autoSubject.value = t.subject;
    if (autoAsk) autoAsk.value = t.originalAsk || '';
    autoSetSeg(autoGroupSeg, t.plan.group);
    autoSetSeg(autoRecSeg, t.plan.rec);
    autoSetSeg(autoMedSeg, t.plan.mediator);
    autoSetSeg(autoPlaceSeg, t.plan.tablePlacement || 'body');
    autoSetAttachFormat(t.plan.attachmentFormat || 'pdf');
    closeAutoAttachDropdown();
    autoSetSeg(autoRepSeg, t.schedule.repeat === 'none' ? 'once' : t.schedule.repeat);
    if (autoMailSubj) autoMailSubj.value = t.plan.mailSubject || '';
    if (autoBody) autoBody.value = t.plan.body || '';
    if (autoTableToggle) autoTableToggle.checked = Boolean(t.plan.table);
    if (autoDate) autoDate.value = t.schedule.date || '';
    if (autoTime) autoTime.value = t.schedule.time || '10:00';
    if (autoEvery) autoEvery.value = t.schedule.every || 2;
    if (autoCustomUnit) autoCustomUnit.value = t.schedule.unit || 'months';
    if (autoWeekdaysSeg) renderWeekdaySeg(autoWeekdaysSeg, t.schedule.weekdays || []);
    autoCcField.setChips((t.plan.cc || '').split(',').map((s) => s.trim()).filter(Boolean));
    // TASK 1 (2026-11), direct instruction - "Sheet options"/"Outside
    // emails"/"Working day" parity port.
    const so = t.plan.sheetOptions || {};
    renderAutoSheetOptionCols();
    if (autoOnlyWhereCol) autoOnlyWhereCol.value = (so.onlyWhere && so.onlyWhere.column) || '';
    if (autoOnlyWhereVal) autoOnlyWhereVal.value = (so.onlyWhere && so.onlyWhere.value) || '';
    if (autoAfterSendCol) autoAfterSendCol.value = (so.afterSend && so.afterSend.column) || '';
    if (autoAfterSendVal) autoAfterSendVal.value = (so.afterSend && so.afterSend.value) || '';
    if (autoAfterSendDate) autoAfterSendDate.checked = Boolean(so.afterSend && so.afterSend.alsoWriteDate);
    autoOutsideField.setChips(Array.isArray(t.plan.outsideEmails) ? t.plan.outsideEmails : []);
    if (autoSkipToNextWorkingDay) autoSkipToNextWorkingDay.checked = Boolean(t.schedule.skipToNextWorkingDay);
    autoSheetContext = null; // this editing session doesn't have a fresh multi-tab listing yet - tap Load again to refresh/change tab
    if (t.plan.source === 'sheet') {
      if (autoSheetUrl) autoSheetUrl.value = t.plan.sheetUrl || '';
      if (autoSheetInfo) {
        autoSheetInfo.innerHTML = t.plan.sheetTab
          ? '<div class="wf-auto-sheet-tab on"><div class="title">' + escapeHtml(t.plan.sheetTab) + ' ✓</div><div class="meta">' + ((t.plan.sheetColumns || []).length) + ' column(s): ' + escapeHtml((t.plan.sheetColumns || []).join(', ')) + ' — tap Load above to refresh</div></div>'
          : '';
      }
    } else if (autoSheetInfo) autoSheetInfo.innerHTML = '';
    renderAutoRecCols();
    if (autoRecCol) autoRecCol.value = t.plan.recCol || 'reportingDoer';
    renderAutoCols();
    renderAutoEmpList();
    renderAutoUnderstanding();
  }
  // Defensive reset for every (re)open of this page - #autoSaveBtn/
  // #autoTestBtn/#autoAskBtn are static, never-recreated DOM nodes (just
  // hidden/shown across visits), so any class/disabled state a previous
  // visit left behind (the root cause of "Save/Send test does nothing"
  // the second time - runButtonAction leaves a button disabled+green
  // after a success that isn't marked resetAfterSuccess, or mid-flight if
  // the page was left while a request was still in progress) would
  // otherwise persist forever and silently eat every future click.
  function autoResetButtonState(btn) {
    if (!btn) return;
    btn.disabled = false;
    btn.classList.remove('is-loading', 'is-success', 'is-error');
  }
  function openAutomationCreate(t) {
    autoResetButtonState(autoSaveBtn);
    autoResetButtonState(autoTestBtn);
    autoResetButtonState(autoAskBtn);
    autoResetButtonState(autoSheetLoadBtn);
    // PERF FIX (2026-11), direct instruction - this used to `await
    // fetchAutoEmployees()` before setPanelView ever ran, so the page sat
    // on the old screen for a full network round trip (or longer, cold)
    // every single open. setPanelView now fires FIRST - the page appears
    // instantly with the form already populated from local data and
    // whatever employee list is already cached (or a skeleton, cold) -
    // and the employee fetch/render happens in the background after.
    if (t) autoPopulateForm(t); else autoResetForm();
    // LIVE BUG FIX (2026-11), direct instruction - re-derive the Load
    // button's own tick/disabled state from whatever autoResetForm/
    // autoPopulateForm just put in the box (autoResetButtonState above
    // already ran, but unconditionally enables it - this corrects that to
    // "disabled only while the box is actually empty", matching a fresh
    // Create as much as an Edit that opens with an existing link already
    // in the box).
    autoSyncSheetLoadBtnState();
    // Task 14 (2026-11) LIVE BUG FIX: after a failed save, autoSubjErr/
    // autoAskErr stay visible (set true by the validation check on Save,
    // see validateAutoForm below) until the NEXT save attempt explicitly
    // re-checks them - neither autoResetForm nor autoPopulateForm ever
    // touched them, so reopening this page (new task or edit) kept
    // showing a stale "required" error with nothing actually wrong yet.
    // Every open now starts with both hidden, unconditionally.
    if (autoSubjErr) autoSubjErr.classList.add('hidden');
    if (autoAskErr) autoAskErr.classList.add('hidden');
    if (!autoAskExamples.dataset.wired) {
      autoAskExamples.innerHTML = AUTO_EXAMPLES.map((x, i) => '<button type="button" data-ex="' + i + '">' + escapeHtml(x) + '</button>').join('');
      autoAskExamples.dataset.wired = '1';
    }
    if (!autoPlaceholders.dataset.wired) {
      autoPlaceholders.innerHTML = AUTO_PLACEHOLDERS.map((p) => '<button type="button" data-p="' + escapeHtml(p) + '">' + escapeHtml(p) + '</button>').join('');
      autoPlaceholders.dataset.wired = '1';
    }
    if (autoEmpList && !autoEmployeesCache) autoEmpList.innerHTML = '<div class="wf-skeleton-list"><div class="wf-skeleton-row"></div><div class="wf-skeleton-row"></div></div>';
    else renderAutoEmpList();
    autoSync();
    setPanelView('automation');
    fetchAutoEmployees().then(() => { renderAutoEmpList(); autoSync(); });
    loadServiceAccountEmailOnce();
  }

  function renderAutoRecCols() {
    if (!autoRecCol) return;
    const opts = (autoPlan && autoPlan.source === 'sheet')
      ? [['self', 'This row (Email / Phone column)']].concat((autoPlan.sheetColumns || []).filter((c) => !/^(email|phone|e-?mail|contact|mobile)/i.test(c) && !/date/i.test(c)).map((c) => [c, c]))
      : AUTO_EMP_PERSON_COLS;
    autoRecCol.innerHTML = opts.map(([v, l]) => '<option value="' + escapeHtml(v) + '">' + escapeHtml(l) + '</option>').join('');
  }
  // TASK 1 (2026-11), direct instruction - "Sheet options" column pickers,
  // parity port of Create Workflow's own renderWfSheetOptionCols.
  function renderAutoSheetOptionCols() {
    const cols = (autoPlan && autoPlan.source === 'sheet') ? (autoPlan.sheetColumns || []) : [];
    if (autoOnlyWhereCol) {
      const cur = autoOnlyWhereCol.value;
      autoOnlyWhereCol.innerHTML = '<option value="">— all rows —</option>' + cols.map((c) => '<option value="' + escapeHtml(c) + '">' + escapeHtml(c) + '</option>').join('');
      if (cols.includes(cur)) autoOnlyWhereCol.value = cur;
    }
    if (autoAfterSendCol) {
      const cur2 = autoAfterSendCol.value;
      autoAfterSendCol.innerHTML = '<option value="">— don\'t update —</option>' + cols.map((c) => '<option value="' + escapeHtml(c) + '">' + escapeHtml(c) + '</option>').join('');
      if (cols.includes(cur2)) autoAfterSendCol.value = cur2;
    }
  }
  function renderAutoEmpList() {
    if (!autoEmpList || !autoEmployeesCache) return;
    const q = (autoEmpSearch && autoEmpSearch.value || '').toLowerCase();
    const filtered = autoEmployeesCache.filter((e) => (e.name + ' ' + e.employeeId + ' ' + e.department).toLowerCase().includes(q));
    autoEmpList.innerHTML = filtered.map((e) =>
      '<label class="wf-auto-emp"><input type="checkbox" data-no="' + escapeHtml(e.employeeId) + '" ' + (autoSelected.has(e.employeeId) ? 'checked' : '') + ' />' +
      '<div style="flex:1"><div style="font-weight:700">' + escapeHtml(e.name) + '</div><small>' + escapeHtml(e.department || '') + ' · ' + escapeHtml(e.email || 'no email') + ' · ' + escapeHtml(e.contactNumber || 'no phone') + '</small></div></label>'
    ).join('');
    if (autoSelCount) autoSelCount.textContent = autoSelected.size + ' selected';
  }
  if (autoEmpList) autoEmpList.addEventListener('change', (e) => { const no = e.target.dataset.no; if (!no) return; e.target.checked ? autoSelected.add(no) : autoSelected.delete(no); renderAutoEmpList(); autoSync(); });
  if (autoEmpSearch) autoEmpSearch.addEventListener('input', renderAutoEmpList);
  if (autoSelAllBtn) autoSelAllBtn.addEventListener('click', () => { (autoEmployeesCache || []).forEach((e) => autoSelected.add(e.employeeId)); renderAutoEmpList(); autoSync(); });
  if (autoSelClearBtn) autoSelClearBtn.addEventListener('click', () => { autoSelected.clear(); renderAutoEmpList(); autoSync(); });

  function renderAutoCols() {
    if (!autoCols) return;
    const avail = (autoPlan && autoPlan.source === 'sheet') ? (autoPlan.sheetColumns || []) : AUTO_EMP_COLUMNS;
    autoCols.innerHTML = avail.map((h) => '<button type="button" class="' + (autoTableCols.includes(h) ? 'on' : '') + '" data-c="' + escapeHtml(h) + '">' + (autoTableCols.includes(h) ? '✓ ' : '+ ') + escapeHtml(h) + '</button>').join('');
    if (autoColOrder) autoColOrder.textContent = autoTableCols.length ? 'Order: ' + autoTableCols.join(' | ') : 'Pick at least one column.';
  }
  if (autoCols) autoCols.addEventListener('click', (e) => {
    const b = e.target.closest('[data-c]'); if (!b) return;
    const c = b.dataset.c;
    autoTableCols = autoTableCols.includes(c) ? autoTableCols.filter((x) => x !== c) : [...autoTableCols, c];
    // A manual column edit means "no longer the whole sheet" - without
    // this, buildMessages would keep following the sheet's own live
    // headers and silently ignore this very choice (see sheetUseAllColumns
    // in automationService.js).
    if (autoPlan && autoPlan.source === 'sheet') autoPlan.sheetUseAllColumns = false;
    renderAutoCols(); autoSync();
  });
  // "Tap to insert" has to land wherever the owner was actually typing
  // (Mail subject OR Body), not always Body - tapping the chip button
  // itself steals focus away from whichever field they were in, so the
  // LAST focused field is tracked here rather than read at click time.
  // selectionStart/selectionEnd on an input/textarea persist their last
  // value even after it loses focus, so the cursor position is still
  // exactly where they left it.
  let autoLastActiveField = autoBody;
  if (autoMailSubj) autoMailSubj.addEventListener('focus', () => { autoLastActiveField = autoMailSubj; });
  if (autoBody) autoBody.addEventListener('focus', () => { autoLastActiveField = autoBody; });
  if (autoPlaceholders) autoPlaceholders.addEventListener('click', (e) => {
    const b = e.target.closest('[data-p]');
    if (!b) return;
    const subjectVisible = autoMailSubjWrap && !autoMailSubjWrap.classList.contains('hidden');
    const field = (autoLastActiveField === autoMailSubj && subjectVisible) ? autoMailSubj : autoBody;
    if (!field) return;
    const st = field.selectionStart ?? field.value.length;
    const en = field.selectionEnd ?? st;
    field.value = field.value.slice(0, st) + b.dataset.p + field.value.slice(en);
    field.focus();
    const caret = st + b.dataset.p.length;
    field.setSelectionRange(caret, caret);
    autoLastActiveField = field;
    autoSync();
  });

  [autoGroupSeg, autoRecSeg, autoMedSeg, autoPlaceSeg, autoRepSeg].forEach((seg) => {
    if (!seg) return;
    // Task 10 (2026-11) - !b.dataset.v also guards against the "Attachment
    // as" dropdown's own PDF/Excel buttons (data-fmt, not data-v), which
    // live inside autoPlaceSeg and would otherwise deselect BOTH segment
    // options here if their own click handler's stopPropagation below
    // were ever bypassed.
    // Task 12 (2026-11) - a manual Repeat click means the owner is now
    // defining the schedule plainly - monthDays/lastDayOfMonth (Ask
    // SUBH-only, no manual picker) never silently linger past that.
    seg.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b || !b.dataset.v) return; autoSetSeg(seg, b.dataset.v); if (seg === autoRepSeg) autoScheduleExtra = { monthDays: null, lastDayOfMonth: false }; autoSync(); if (autoPlan) renderAutoUnderstanding(); });
  });
  // Weekday chips (Task 11, 2026-11) - MULTI-select toggle, unlike the
  // single-select segments above: clicking one just flips its own "on"
  // state, never clears the others.
  if (autoWeekdaysSeg) autoWeekdaysSeg.addEventListener('click', (e) => { const b = e.target.closest('button[data-v]'); if (!b) return; b.classList.toggle('on'); autoSync(); if (autoPlan) renderAutoUnderstanding(); });
  if (autoCustomUnit) autoCustomUnit.addEventListener('change', () => { autoScheduleExtra = { monthDays: null, lastDayOfMonth: false }; autoSync(); if (autoPlan) renderAutoUnderstanding(); });
  if (autoDate) autoDate.addEventListener('input', () => { autoScheduleExtra = { monthDays: null, lastDayOfMonth: false }; });
  if (autoEvery) autoEvery.addEventListener('input', () => { autoScheduleExtra = { monthDays: null, lastDayOfMonth: false }; });
  if (autoAttachBtn) {
    autoAttachBtn.addEventListener('click', () => {
      if (autoAttachDropdown) autoAttachDropdown.classList.toggle('hidden');
    });
  }
  if (autoAttachDropdown) {
    autoAttachDropdown.addEventListener('click', (e) => {
      e.stopPropagation(); // never let this also reach autoPlaceSeg's own delegated segment-select listener above
      const b = e.target.closest('[data-fmt]');
      if (!b) return;
      autoSetAttachFormat(b.dataset.fmt);
      closeAutoAttachDropdown();
      autoSync();
      if (autoPlan) renderAutoUnderstanding();
    });
  }
  document.addEventListener('click', (e) => {
    if (autoAttachDropdown && !autoAttachDropdown.classList.contains('hidden') &&
      !autoAttachDropdown.contains(e.target) && !autoAttachBtn.contains(e.target)) {
      closeAutoAttachDropdown();
    }
  });
  if (autoRecCol) autoRecCol.addEventListener('change', () => { autoSync(); if (autoPlan) renderAutoUnderstanding(); });
  if (autoTableToggle) autoTableToggle.addEventListener('change', autoSync);
  [autoSubject, autoMailSubj, autoBody, autoDate, autoTime, autoEvery, autoOnlyWhereVal, autoAfterSendVal].forEach((el) => { if (el) el.addEventListener('input', autoSync); });
  document.getElementById('autoCcInput').addEventListener('input', autoSync);
  document.getElementById('autoCcChipInput').addEventListener('click', () => setTimeout(autoSync, 0)); // chip add/remove happens on click (Enter/comma go through the same input events too, but a suggestion click does not)
  // TASK 1 (2026-11), direct instruction - "Sheet options"/"Outside
  // emails"/"Working day" wiring, parity port of Create Workflow's own.
  if (autoOnlyWhereCol) autoOnlyWhereCol.addEventListener('change', autoSync);
  if (autoAfterSendCol) autoAfterSendCol.addEventListener('change', autoSync);
  if (autoAfterSendDate) autoAfterSendDate.addEventListener('change', autoSync);
  if (autoSkipToNextWorkingDay) autoSkipToNextWorkingDay.addEventListener('change', autoSync);
  if (document.getElementById('autoOutsideInput')) document.getElementById('autoOutsideInput').addEventListener('input', autoSync);
  if (document.getElementById('autoOutsideChipInput')) document.getElementById('autoOutsideChipInput').addEventListener('click', () => setTimeout(autoSync, 0));

  function autoReadForm() {
    return {
      subject: (autoSubject && autoSubject.value || '').trim(),
      source: autoPlan ? autoPlan.source : 'master',
      group: autoSegVal(autoGroupSeg) || 'each',
      rec: autoSegVal(autoRecSeg) || 'selected',
      recCol: autoRecCol ? autoRecCol.value : null,
      mediator: autoSegVal(autoMedSeg) || 'mail',
      mailSubject: autoMailSubj ? autoMailSubj.value : '',
      body: autoBody ? autoBody.value : '',
      table: autoTableToggle ? autoTableToggle.checked : false,
      tablePlacement: autoSegVal(autoPlaceSeg) || 'body',
      attachmentFormat: autoAttachFormatVal(),
      date: autoDate ? autoDate.value : '',
      time: autoTime ? autoTime.value : '10:00',
      repeat: autoSegVal(autoRepSeg) || 'monthly',
      every: autoEvery ? Number(autoEvery.value) || 1 : 2,
      unit: autoCustomUnit ? autoCustomUnit.value : 'months',
      weekdays: getWeekdaySegValues(autoWeekdaysSeg),
      monthDays: autoScheduleExtra.monthDays,
      lastDayOfMonth: autoScheduleExtra.lastDayOfMonth,
      // TASK 1 (2026-11), direct instruction - "Working day", off by
      // default, today's behaviour unchanged.
      skipToNextWorkingDay: Boolean(autoSkipToNextWorkingDay && autoSkipToNextWorkingDay.checked),
      cc: autoCcField.getChips().join(', ')
    };
  }
  function autoBuildPlanFromForm(f) {
    const base = autoPlan || { source: 'master', conds: [], match: 'all', sheetUrl: null, sheetId: null, sheetColumns: null };
    return Object.assign({}, base, {
      group: f.group, rec: f.rec, recCol: f.recCol, selectedEmployeeIds: Array.from(autoSelected),
      mediator: f.mediator, mailSubject: f.mailSubject, body: f.body, cc: f.cc || null,
      table: f.table, tableColumns: [...autoTableCols], tablePlacement: f.mediator === 'wa' ? 'body' : f.tablePlacement,
      attachmentFormat: f.attachmentFormat || 'pdf',
      // TASK 1 (2026-11), direct instruction - "Sheet options", all off/
      // empty by default (null/null) = today's exact single-sheet, no-
      // filter, no-write-back behaviour, matching automationService.js's
      // own documented plan.sheetOptions shape.
      sheetOptions: {
        onlyWhere: (autoOnlyWhereCol && autoOnlyWhereCol.value) ? { column: autoOnlyWhereCol.value, value: autoOnlyWhereVal ? autoOnlyWhereVal.value : '' } : null,
        afterSend: (autoAfterSendCol && autoAfterSendCol.value) ? { column: autoAfterSendCol.value, value: autoAfterSendVal ? autoAfterSendVal.value : '', alsoWriteDate: Boolean(autoAfterSendDate && autoAfterSendDate.checked) } : null
      },
      // TASK 1 (2026-11), direct instruction - "Outside emails" (Selected
      // people only) - saved regardless of the CURRENT mode (so switching
      // back and forth never loses the chips), but the engine only ever
      // reads this in the "Selected people" branch.
      outsideEmails: autoOutsideField.getChips()
    });
  }
  let autoSyncTimer = null;
  function autoSync() {
    const f = autoReadForm();
    if (autoSubjCount) autoSubjCount.textContent = f.subject.length;
    const isNone = autoPlan && autoPlan.source === 'none';
    // #autoSheetWrap (the Google Sheet link) is ALWAYS visible here, not
    // only for a sheet source (direct instruction) - no toggle needed.
    if (autoGroupCard) autoGroupCard.classList.toggle('hidden', Boolean(isNone));
    const colBtn = autoRecSeg && autoRecSeg.querySelector('[data-v="column"]');
    if (colBtn) colBtn.classList.toggle('hidden', Boolean(isNone));
    if (autoRecColWrap) autoRecColWrap.classList.toggle('hidden', f.rec !== 'column');
    if (autoSelWrap) autoSelWrap.classList.toggle('hidden', f.rec !== 'column' ? false : true);
    if (autoRecHint) autoRecHint.textContent = f.rec === 'column' ? 'Each matching row goes only to the person in that column. Every message holds only that one row.' : '';
    if (autoMailSubjWrap) autoMailSubjWrap.classList.toggle('hidden', f.mediator !== 'mail');
    if (autoTableWrap) autoTableWrap.classList.toggle('hidden', !f.table);
    // WhatsApp + PDF attachment is blocked (direct instruction) - the
    // gateway has no send-media capability today.
    const pdfBtn = autoPlaceSeg && autoPlaceSeg.querySelector('[data-v="pdf"]');
    if (pdfBtn) pdfBtn.disabled = f.mediator === 'wa';
    if (autoPdfWaNote) autoPdfWaNote.textContent = f.mediator === 'wa' ? "The WhatsApp gateway doesn't support file attachments yet - the table will go in the message body instead." : '';
    if (f.mediator === 'wa' && autoSegVal(autoPlaceSeg) === 'pdf') autoSetSeg(autoPlaceSeg, 'body');
    if (autoCustomWrap) autoCustomWrap.classList.toggle('hidden', f.repeat !== 'custom');
    const showWeekdays = f.repeat === 'weekly' || (f.repeat === 'custom' && f.unit === 'weeks');
    if (autoWeekdaysSeg) { autoWeekdaysSeg.classList.toggle('hidden', !showWeekdays); if (showWeekdays) renderWeekdaySeg(autoWeekdaysSeg, f.weekdays); }
    const day = f.date ? new Date(f.date + 'T00:00:00Z').getUTCDate() : null;
    if (autoRepRule) autoRepRule.textContent = (f.repeat === 'monthly' && day > 28) ? ('Months without day ' + day + ' run on their last day.') : (f.repeat === 'yearly' && f.date && f.date.slice(5) === '02-29' ? '29 Feb → runs on 28 Feb in non-leap years.' : (f.repeat === 'weekly' && !f.weekdays.length ? 'Pick at least one day of the week.' : ''));
    clearTimeout(autoSyncTimer);
    autoSyncTimer = setTimeout(autoRefreshSummary, 250);
  }
  async function autoRefreshSummary() {
    if (!autoSummary || !autoPlan) return;
    const f = autoReadForm();
    const plan = autoBuildPlanFromForm(f);
    const schedule = { date: f.date, time: f.time, repeat: f.repeat, every: f.every, unit: f.unit, weekdays: f.weekdays, monthDays: f.monthDays, lastDayOfMonth: f.lastDayOfMonth, skipToNextWorkingDay: f.skipToNextWorkingDay };
    try {
      const resp = await fetch('/api/workforce/hr-assistant/automations/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plan, excludedKeys: Array.from(autoExcluded), schedule }) });
      const data = await resp.json();
      autoLastPreview = data;
      // TASK 1 (2026-11), direct instruction - Schedule's own "Next run:"
      // live preview, parity port of Create Workflow's own
      // wfScheduleNextRun - built from the SAME real /preview response the
      // Summary panel already uses, shows the moved-from date only when
      // the flag actually moved something.
      if (autoScheduleNextRun) {
        if (!data.nextRunAt) { autoScheduleNextRun.textContent = ''; }
        else {
          const moved = data.rawNextRunAt && data.rawNextRunAt !== data.nextRunAt;
          autoScheduleNextRun.innerHTML = 'Next run: <b>' + escapeHtml(wfWhen(data.nextRunAt)) + '</b>' +
            (moved ? ' <span class="wf-nf-moved">(Sunday/holiday → moved from ' + escapeHtml(wfWhen(data.rawNextRunAt)) + ')</span>' : '');
        }
      }
      const srcLabel = plan.source === 'sheet' ? 'Custom Google Sheet' : (AUTO_SOURCE_LABELS[plan.source] || 'Data');
      // Short labels only in THIS compact box - the fuller dropdown option
      // text ("Reporting DOER") is what made this line wrap on a phone;
      // "Send to the person in" (step 3) keeps its own full wording as-is.
      const RECCOL_SHORT = { reportingDoer: 'HOD', reportingManager: 'Manager', self: 'the employee' };
      const recTxt = f.rec === 'column' ? 'the person in "' + (RECCOL_SHORT[f.recCol] || f.recCol || '') + '"' : autoSelected.size + ' selected';
      if (data.blocked) {
        autoSummary.innerHTML = '<div class="wf-auto-summary-title">Summary</div><div class="wf-auto-summary-line" style="color:var(--wi-red-700);font-weight:800;white-space:normal">⚠ Can\'t run right now: ' + escapeHtml(data.blocked.reason) + '</div>';
      } else {
        autoSummary.innerHTML = '<div class="wf-auto-summary-title">Summary</div>' +
          '<div class="wf-auto-summary-line">' + (autoConfirmed ? '✓ Plan confirmed' : '⚠ Ask SUBH and confirm the plan first') + '</div>' +
          '<div class="wf-auto-summary-line">' + escapeHtml(srcLabel) + (autoExcluded.size ? ' · ' + autoExcluded.size + ' removed' : '') + '</div>' +
          '<div class="wf-auto-summary-line">' + (f.mediator === 'mail' ? '✉️ Mail' : '💬 WhatsApp') + ' → ' + escapeHtml(recTxt) + (f.cc ? ' (+ CC)' : '') + '</div>' +
          '<div class="wf-auto-summary-line">' + describeScheduleRule(f) + ' · next run <b>' + escapeHtml(data.nextRunAt ? new Date(data.nextRunAt).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '—') + '</b></div>' +
          '<div class="wf-auto-summary-line">Next run would send <b>' + ((data.sent || []).length) + '</b> message(s).</div>';
      }
      // The understanding card's own per-row table reads autoLastPreview too
      // - without this it would stay stuck on whatever was available at the
      // moment it last rendered (e.g. empty, right after Ask SUBH) and never
      // catch up once this debounced fetch actually resolves.
      renderAutoUnderstanding();
    } catch (err) { /* summary is best-effort - never blocks the form */ }
  }

  // ---------- Ask SUBH ----------
  if (autoAskExamples) autoAskExamples.addEventListener('click', (e) => { const b = e.target.closest('[data-ex]'); if (!b) return; autoAsk.value = AUTO_EXAMPLES[+b.dataset.ex]; autoDoAsk(); });
  if (autoAskBtn) autoAskBtn.addEventListener('click', autoDoAsk);
  async function autoDoAsk() {
    const text = (autoAsk && autoAsk.value || '').trim();
    if (autoAskErr) autoAskErr.classList.toggle('hidden', Boolean(text));
    if (!text) { showAutoToast('Write what you want to automate.', 'warning'); return; }
    await runButtonAction(autoAskBtn, () => postJsonOrThrow('/api/workforce/hr-assistant/automations/ask', { text, sheetContext: autoSheetContext }), (draft) => {
      if (!draft.ok) {
        autoPlan = null; autoConfirmed = false;
        if (autoUnderstand) autoUnderstand.innerHTML = '<div class="wf-auto-unclear"><h3>🤔 SUBH needs one more detail</h3><ul>' + draft.unclear.map((u) => '<li>Please tell me ' + escapeHtml(u) + '.</li>').join('') + '</ul><div class="wf-auto-hint">Add it to your sentence above and tap Ask SUBH again.</div></div>';
        autoSync();
        return;
      }
      autoPlan = draft.plan; autoConfirmed = false; autoExcluded = new Set();
      autoSelected = new Set(draft.plan.selectedEmployeeIds || []);
      autoTableCols = [...(draft.plan.tableColumns || [])];
      autoSchedule = draft.schedule;
      autoScheduleExtra = { monthDays: draft.schedule.monthDays || null, lastDayOfMonth: Boolean(draft.schedule.lastDayOfMonth) };
      if (!autoSubject.value) autoSubject.value = draft.subject || '';
      autoSetSeg(autoGroupSeg, draft.plan.group);
      autoSetSeg(autoRecSeg, draft.plan.rec);
      autoSetSeg(autoMedSeg, draft.plan.mediator);
      autoSetSeg(autoPlaceSeg, draft.plan.tablePlacement || 'body');
      autoSetAttachFormat(draft.plan.attachmentFormat || 'pdf');
      closeAutoAttachDropdown();
      autoSetSeg(autoRepSeg, draft.schedule.repeat);
      autoMailSubj.value = draft.plan.mailSubject || '';
      autoBody.value = draft.plan.body || '';
      autoTableToggle.checked = Boolean(draft.plan.table);
      autoDate.value = draft.schedule.date || '';
      autoTime.value = draft.schedule.time || '10:00';
      autoEvery.value = draft.schedule.every || 2;
      if (autoCustomUnit) autoCustomUnit.value = draft.schedule.unit || 'months';
      if (autoWeekdaysSeg) renderWeekdaySeg(autoWeekdaysSeg, draft.schedule.weekdays || []);
      // TASK 1 (2026-11), direct instruction - "Sheet options"/"Outside
      // emails"/"Working day" - same population logic autoPopulateForm
      // (EDIT mode) already uses for the identical plan.sheetOptions/
      // outsideEmails shape, just applied to a freshly drafted plan.
      if (autoSkipToNextWorkingDay) autoSkipToNextWorkingDay.checked = Boolean(draft.schedule.skipToNextWorkingDay);
      renderAutoRecCols();
      if (autoRecCol) autoRecCol.value = draft.plan.recCol || 'reportingDoer';
      renderAutoCols();
      renderAutoEmpList();
      renderAutoSheetInfo();
      const soDraft = draft.plan.sheetOptions || {};
      renderAutoSheetOptionCols();
      if (autoOnlyWhereCol) autoOnlyWhereCol.value = (soDraft.onlyWhere && soDraft.onlyWhere.column) || '';
      if (autoOnlyWhereVal) autoOnlyWhereVal.value = (soDraft.onlyWhere && soDraft.onlyWhere.value) || '';
      if (autoAfterSendCol) autoAfterSendCol.value = (soDraft.afterSend && soDraft.afterSend.column) || '';
      if (autoAfterSendVal) autoAfterSendVal.value = (soDraft.afterSend && soDraft.afterSend.value) || '';
      if (autoAfterSendDate) autoAfterSendDate.checked = Boolean(soDraft.afterSend && soDraft.afterSend.alsoWriteDate);
      autoOutsideField.setChips(Array.isArray(draft.plan.outsideEmails) ? draft.plan.outsideEmails : []);
      autoSync();
      renderAutoUnderstanding();
    }, { resetAfterSuccess: true, toastFn: AUTO_TOAST_ERR.toastFn });
  }
  async function loadServiceAccountEmailOnce() {
    if (autoServiceAccountEmail) return autoServiceAccountEmail;
    try {
      const resp = await fetch('/api/workforce/hr-assistant/automations/sheet-service-account');
      const data = await resp.json();
      autoServiceAccountEmail = data.email || 'the service account';
    } catch (err) { autoServiceAccountEmail = 'the service account'; }
    if (autoSheetShareEmail) autoSheetShareEmail.textContent = autoServiceAccountEmail;
    return autoServiceAccountEmail;
  }
  // Task 4 (2026-10-28), direct instruction - no more app-level "Copied"
  // toast: Android's own native "Copied" bubble (fired by the browser
  // itself on navigator.clipboard.writeText()) plus this button's own
  // label change is enough; a second, redundant toast on top of it was
  // the actual complaint. Root cause of an earlier fix "not taking effect
  // live": this file is served with a manual cache-busting version query
  // (hrAssistant.js?v=N in workforce.html) that has to be bumped by hand
  // on every change, or a browser that already cached the old file keeps
  // using it indefinitely - bumped as part of this same commit.
  if (autoSheetShareCopyBtn) autoSheetShareCopyBtn.addEventListener('click', async () => {
    const email = await loadServiceAccountEmailOnce();
    try { await navigator.clipboard.writeText(email); } catch (err) { /* clipboard API unavailable - the email is still shown plainly in the box */ }
    autoSheetShareCopyBtn.textContent = 'Copied ✓';
    autoSheetShareCopyBtn.classList.add('copied');
    setTimeout(() => { autoSheetShareCopyBtn.textContent = 'Copy'; autoSheetShareCopyBtn.classList.remove('copied'); }, 1800);
  });

  // LIVE BUG FIX (2026-11), direct instruction - the box's current text no
  // longer matching the sheet autoSheetContext was actually loaded from is
  // the ONE real signal for "stale, tap Load again" - checked fresh here
  // (not cached in a flag) so pasting the SAME link back makes the tick/
  // info reappear without a reload, per direct instruction.
  function autoSheetUrlMatchesLoaded() {
    return Boolean(autoSheetContext) && (autoSheetUrl && autoSheetUrl.value || '').trim() === autoSheetContext.sheetUrl;
  }
  function renderAutoSheetInfo() {
    if (!autoSheetInfo) return;
    if (!autoSheetUrlMatchesLoaded()) { autoSheetInfo.innerHTML = ''; return; }
    const chosenTab = autoPlan && autoPlan.source === 'sheet' ? autoPlan.sheetTab : null;
    autoSheetInfo.innerHTML = '<div class="wf-auto-sheet-file">✓ ' + escapeHtml(autoSheetContext.fileName) + '</div>' +
      autoSheetContext.tabs.map((t) => (
        '<div class="wf-auto-sheet-tab' + (t.title === chosenTab ? ' on' : '') + '" data-tab="' + escapeHtml(t.title) + '">' +
          '<div class="title">' + escapeHtml(t.title) + (t.title === chosenTab ? ' ✓' : '') + '</div>' +
          '<div class="meta">' + t.rowCount + ' row(s) · ' + (t.headers.length ? escapeHtml(t.headers.join(', ')) : 'no columns found') + '</div>' +
        '</div>'
      )).join('');
  }
  if (autoSheetInfo) autoSheetInfo.addEventListener('click', (e) => {
    const card = e.target.closest('[data-tab]'); if (!card || !autoSheetContext) return;
    const tab = autoSheetContext.tabs.find((t) => t.title === card.dataset.tab);
    if (!tab) return;
    if (!autoPlan) autoPlan = { source: 'sheet', conds: [], match: 'all' };
    autoPlan.source = 'sheet'; autoPlan.sheetUrl = autoSheetContext.sheetUrl; autoPlan.sheetId = autoSheetContext.sheetId;
    autoPlan.sheetTab = tab.title; autoPlan.sheetColumns = tab.headers;
    // Live bug fix (2026-10-30) - autoTableCols otherwise keeps whatever it
    // held before (autoResetForm's own built-in-source default, e.g.
    // "Employee_No", or a DIFFERENT sheet/tab's own columns) - those stale
    // names never match this tab's real headers, so the picker correctly
    // shows nothing checked, but they silently rode along in the submitted
    // plan.tableColumns anyway (Preview then failed: "column 'Employee_No'
    // is missing"). Defaults to every column in this tab, same as the
    // server's own "Ask SUBH" default for a fresh sheet plan.
    autoTableCols = [...tab.headers];
    renderAutoSheetInfo(); renderAutoRecCols(); renderAutoCols(); renderAutoSheetOptionCols(); autoSync();
    if (autoPlan) renderAutoUnderstanding();
  });

  // LIVE BUG FIX (2026-11), direct instruction - TASK 7's own fix never
  // actually worked: it only cleared autoSheetContext and re-rendered the
  // info panel, but the green tick/disabled state lives entirely on the
  // BUTTON's own classList (is-success, set by runButtonAction on a
  // successful Load) - something neither that code nor runButtonAction
  // itself ever resets on its own (runButtonAction's own "stays disabled+
  // green" default is deliberate for buttons whose row disappears right
  // after; this one's row/page does NOT disappear). So the tick/disabled
  // state was permanently stuck after the FIRST successful Load, on every
  // platform - never actually a mobile-only event issue. Fixed by making
  // the button's own visual state a pure function of "does the box's
  // current text match what's actually loaded", re-derived on every input
  // event (autoSheetUrlMatchesLoaded above), instead of a one-way class
  // the original fix forgot to ever reverse.
  function autoSyncSheetLoadBtnState() {
    if (!autoSheetLoadBtn) return;
    autoSheetLoadBtn.classList.remove('is-loading', 'is-error');
    const url = (autoSheetUrl && autoSheetUrl.value || '').trim();
    if (autoSheetUrlMatchesLoaded()) {
      autoSheetLoadBtn.classList.add('is-success');
      autoSheetLoadBtn.disabled = true;
    } else {
      autoSheetLoadBtn.classList.remove('is-success');
      autoSheetLoadBtn.disabled = !url;
    }
  }
  if (autoSheetLoadBtn) autoSheetLoadBtn.addEventListener('click', async () => {
    loadServiceAccountEmailOnce();
    const url = (autoSheetUrl && autoSheetUrl.value || '').trim();
    if (autoSheetMsg) autoSheetMsg.classList.add('hidden');
    if (!/docs\.google\.com\/spreadsheets/.test(url)) { if (autoSheetMsg) { autoSheetMsg.textContent = 'Paste a Google Sheet link first.'; autoSheetMsg.classList.remove('hidden'); } return; }
    // Direct instruction - loading a NEW link fully replaces the old sheet;
    // any column selection the new sheet doesn't have gets silently reset
    // to empty by renderAutoSheetOptionCols/renderAutoRecCols below (their
    // own rebuild-from-the-new-column-list never re-selects a value that
    // isn't in it) - captured here, before that happens, just to show a
    // short note when it actually drops something real.
    const prevOnlyWhereCol = autoOnlyWhereCol ? autoOnlyWhereCol.value : '';
    const prevAfterSendCol = autoAfterSendCol ? autoAfterSendCol.value : '';
    await runButtonAction(autoSheetLoadBtn, () => postJsonOrThrow('/api/workforce/hr-assistant/automations/load-sheet', { sheetUrl: url }), (r) => {
      autoSheetContext = { sheetUrl: url, sheetId: r.sheetId, fileName: r.fileName, tabs: r.tabs };
      // A single tab auto-selects itself - no reason to make the owner
      // pick when there's only one real choice.
      if (r.tabs.length === 1) {
        if (!autoPlan) autoPlan = { source: 'sheet', conds: [], match: 'all' };
        autoPlan.source = 'sheet'; autoPlan.sheetUrl = url; autoPlan.sheetId = r.sheetId;
        autoPlan.sheetTab = r.tabs[0].title; autoPlan.sheetColumns = r.tabs[0].headers;
        // Live bug fix (2026-10-30) - see the identical reset in the
        // multi-tab picker's own click handler above for why.
        autoTableCols = [...r.tabs[0].headers];
        renderAutoRecCols(); renderAutoCols(); renderAutoSheetOptionCols();
        const newCols = r.tabs[0].headers;
        const droppedCol = (prevOnlyWhereCol && !newCols.includes(prevOnlyWhereCol)) || (prevAfterSendCol && !newCols.includes(prevAfterSendCol));
        if (droppedCol && autoSheetMsg) { autoSheetMsg.textContent = 'Loaded. Some column selections from the old sheet weren\'t found here and were cleared.'; autoSheetMsg.classList.remove('hidden'); }
      }
      renderAutoSheetInfo();
      autoSyncSheetLoadBtnState();
      autoSync();
      if (autoPlan) renderAutoUnderstanding();
    }, { toastFn: (msg) => { if (autoSheetMsg) { autoSheetMsg.textContent = msg; autoSheetMsg.classList.remove('hidden'); } else showAutoToast(msg, 'error'); } });
  });
  // TASK 7 (2026-11) + its LIVE BUG FIX (2026-11), direct instruction -
  // any change to the box's text (typing, paste, clear, select-all+
  // delete, a tapped keyboard suggestion - 'input' fires for all of these
  // on every browser, desktop and mobile alike) re-derives the button's
  // tick/disabled state and the info panel together, from whatever the
  // box actually holds right now - never a one-way flag. Pasting the
  // SAME link back makes both reappear without reloading; emptying the
  // box or typing a different one reverts to a plain, enabled Load
  // (disabled only while the box is empty).
  if (autoSheetUrl) autoSheetUrl.addEventListener('input', () => {
    renderAutoSheetInfo();
    autoSyncSheetLoadBtnState();
  });

  // Plain-words description of the plan's date condition, e.g. "next
  // month — November for the 30 Oct run" - the exact phrasing the owner
  // sees must match what the deterministic engine actually does (inMonth/
  // inNextMonth/inPrevMonth/inSpecificMonth/nextN/today), never a vaguer
  // approximation of it.
  function autoMonthName(monthIdx) { return new Date(Date.UTC(2001, monthIdx, 1)).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' }); }
  function describePeriod(plan, dateStr) {
    const cond = (plan.conds || []).find((c) => ['inMonth', 'inNextMonth', 'inPrevMonth', 'inSpecificMonth', 'nextN', 'today'].includes(c.op));
    if (!cond) return '';
    if (cond.op === 'today') return ' on the run day itself';
    if (cond.op === 'nextN') return ' in the next ' + (cond.val || 7) + ' days';
    if (cond.op === 'inSpecificMonth') { const mn = Number(cond.val); return mn >= 1 && mn <= 12 ? ' in ' + autoMonthName(mn - 1) + ' (every year)' : ''; }
    const ref = dateStr ? new Date(dateStr + 'T00:00:00Z') : null;
    const label = cond.op === 'inNextMonth' ? 'next month' : cond.op === 'inPrevMonth' ? 'the previous month' : 'this month';
    if (!ref) return ' ' + label;
    let targetMonth = ref.getUTCMonth();
    if (cond.op === 'inNextMonth') targetMonth = (targetMonth + 1) % 12;
    else if (cond.op === 'inPrevMonth') targetMonth = (targetMonth + 11) % 12;
    return ' ' + label + ' — ' + autoMonthName(targetMonth) + ' for the ' + ref.getUTCDate() + ' ' + autoMonthName(ref.getUTCMonth()).slice(0, 3) + ' run';
  }
  // Table columns + any non-default date format + sort, in plain words -
  // "Employee_Name, Department, DOB (day + month, no year), sorted by DOB
  // 1 -> 31".
  function describeTable(plan, cols) {
    if (!cols.length) return '';
    const fmtLabel = { 'DD Mon': 'day + month, no year', 'DD-MM-YYYY': 'DD-MM-YYYY', 'DD Month YYYY': 'full date', 'DD-MM-ReportedYear': 'day + month, shown with this run\'s own year' };
    let txt = cols.map((c) => {
      const fmt = plan.columnFormats && plan.columnFormats[c];
      return fmt ? c + ' (' + (fmtLabel[fmt] || fmt) + ')' : c;
    }).join(', ');
    // "5 of 7 columns" - only meaningful for a sheet where specific columns
    // were chosen out of the tab's own full set (never for "same as the
    // sheet", which always means every column that exists right now).
    if (plan.source === 'sheet' && plan.sheetUseAllColumns === false && plan.sheetColumns && plan.sheetColumns.length > cols.length) {
      txt += ' (' + cols.length + ' of ' + plan.sheetColumns.length + ' columns)';
    }
    if (plan.sort && plan.sort.col) {
      const dir = plan.sort.dir === 'desc' ? 'descending' : 'ascending';
      txt += ', sorted by ' + plan.sort.col + (plan.sort.mode === 'dayOfMonth' ? ' (day of month)' : '') + ' ' + dir;
    }
    return txt;
  }
  function renderAutoUnderstanding() {
    if (!autoUnderstand) return;
    if (!autoPlan) { autoUnderstand.innerHTML = ''; return; }
    const f = autoReadForm();
    const isSheetSrc = autoPlan.source === 'sheet';
    const rowCountKnown = autoLastPreview && Array.isArray(autoLastPreview.rows) ? autoLastPreview.rows.length : null;
    const srcLabel = isSheetSrc
      ? (autoSheetContext ? autoSheetContext.fileName : 'Custom Google Sheet') +
        (autoPlan.sheetTab ? ' → tab "' + autoPlan.sheetTab + '"' : '') +
        (rowCountKnown != null ? ' — all ' + rowCountKnown + ' row' + (rowCountKnown === 1 ? '' : 's') + (autoPlan.sheetUseAllColumns ? ', same columns as the sheet' : '') : '')
      : (AUTO_SOURCE_LABELS[autoPlan.source] || 'Data');
    const namedRecipients = [...(autoEmployeesCache || []).filter((e) => autoSelected.has(e.employeeId)).map((e) => e.name), ...(autoPlan.selectedRawEmails || [])];
    const recTxt = f.rec === 'column' ? (f.recCol === 'self' ? 'each person themself' : 'each row\'s own ' + (autoRecCol && autoRecCol.selectedOptions[0] ? autoRecCol.selectedOptions[0].textContent : f.recCol)) : (namedRecipients.join(', ') || '—');
    const how = autoPlan.source === 'none' ? '' : (f.group === 'each' ? ' — one separate message per row' : ' — one combined list');
    const sched = describeScheduleRule(f);
    const lines = [
      '<b>' + (isSheetSrc ? 'Data' : 'Who') + ':</b> ' + escapeHtml(srcLabel) + escapeHtml(describePeriod(autoPlan, f.date)),
      '<b>Sends to:</b> ' + escapeHtml(recTxt) + escapeHtml(how),
      '<b>By:</b> ' + (f.mediator === 'mail' ? 'Mail' : 'WhatsApp') + (f.table ? ' · table ' + (f.tablePlacement === 'pdf' ? 'as ' + (f.attachmentFormat === 'excel' ? 'Excel' : 'PDF') + ' attachment' : 'in the message') : ''),
      '<b>When:</b> ' + escapeHtml(sched) + ', first run ' + escapeHtml(autoLastPreview && autoLastPreview.nextRunAt ? new Date(autoLastPreview.nextRunAt).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '—')
    ];
    if (f.table && autoTableCols.length) lines.push('<b>Table:</b> ' + escapeHtml(describeTable(autoPlan, autoTableCols)));
    if (autoPlan.source === 'sheet' && !autoPlan.sheetColumns) {
      autoUnderstand.innerHTML = '<div class="wf-auto-und"><h3>SUBH understood</h3><ul>' + lines.map((l) => '<li>' + l + '</li>').join('') + '</ul><div class="wf-auto-hint" style="margin-top:8px">Load your Google Sheet link above to see the data.</div></div>';
      return;
    }
    const rows = (autoLastPreview && autoLastPreview.rows) || [];
    const rowsHtml = autoPlan.source === 'none' ? '' : ('<table><tr><th>Person</th><th>Message goes to</th><th></th></tr>' + (rows.length ? rows.map((r) => {
      const key = r._key, out = autoExcluded.has(key);
      const sentEntry = (autoLastPreview.sent || []).find((s) => s.key === key);
      const skipEntry = (autoLastPreview.skipped || []).find((s) => s.key === key);
      let to = '';
      if (f.rec === 'column') to = sentEntry ? '<span class="ok">' + escapeHtml(sentEntry.to) + '</span>' : '<span class="bad">' + escapeHtml((skipEntry && skipEntry.reason) || 'will skip') + '</span>';
      else to = escapeHtml(recTxt);
      return '<tr style="' + (out ? 'opacity:.4;text-decoration:line-through' : '') + '"><td>' + escapeHtml(r['Employee_Name'] || r['Name'] || '—') + '</td><td>' + to + '</td><td><button type="button" class="wf-auto-row-x" data-ex-row="' + escapeHtml(key) + '">' + (out ? '↺' : '×') + '</button></td></tr>';
    }).join('') : '<tr><td colspan="3">Nobody matches for the next run.</td></tr>') + '</table>');
    autoUnderstand.innerHTML = '<div class="wf-auto-und"><h3>SUBH understood' + (autoConfirmed ? ' <span class="ok">✓ confirmed</span>' : '') + '</h3><ul>' + lines.map((l) => '<li>' + l + '</li>').join('') + '</ul>' +
      (autoPlan.source === 'none' ? '' : '<div class="wf-auto-hint" style="margin-top:8px">For the next run: ' + rows.length + ' people. Tap × to leave someone out.</div>') +
      rowsHtml +
      (autoConfirmed ? '<div class="wf-auto-confirmed">✓ Plan confirmed — you can still change anything below.</div>' : '<div class="wf-auto-ask-row"><button type="button" class="wf-ai-action-btn download" id="autoYesBtn">✓ Yes, that\'s right</button><button type="button" class="wf-ai-action-btn outline" id="autoNoBtn">Change it</button></div>') +
      '</div>';
    const yesBtn = document.getElementById('autoYesBtn'), noBtn = document.getElementById('autoNoBtn');
    if (yesBtn) yesBtn.onclick = () => { autoConfirmed = true; renderAutoUnderstanding(); autoSync(); showAutoToast('Plan confirmed ✓ — check the message & schedule below.'); };
    if (noBtn) noBtn.onclick = () => { if (autoAsk) autoAsk.focus(); showAutoToast('Edit your sentence (e.g. "only HR department") and tap Ask SUBH again.', 'warning'); };
  }
  if (autoUnderstand) autoUnderstand.addEventListener('click', (e) => { const b = e.target.closest('[data-ex-row]'); if (!b) return; const k = b.dataset.exRow; autoExcluded.has(k) ? autoExcluded.delete(k) : autoExcluded.add(k); renderAutoUnderstanding(); autoSync(); });

  // ---------- Preview / Test / Save ----------
  function autoRenderPreviewBody(data, title) {
    if (autoPreviewTitle) autoPreviewTitle.textContent = title;
    if (data.blocked) {
      if (autoPreviewBody) autoPreviewBody.innerHTML = '<div class="wf-auto-skip">⚠ Can\'t run right now: ' + escapeHtml(data.blocked.reason) + '</div>';
      if (autoPreviewBackdrop) autoPreviewBackdrop.hidden = false;
      if (autoPreviewSheet) { autoPreviewSheet.hidden = false; requestAnimationFrame(() => autoPreviewSheet.classList.add('open')); }
      return;
    }
    const sent = data.sent || [], skipped = data.skipped || [];
    let html = '<div class="wf-auto-hint">' + sent.length + ' message(s)' + (data.nextRunAt ? ' · run on ' + escapeHtml(new Date(data.nextRunAt).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })) : '') + '</div>';
    html += skipped.map((s) => '<div class="wf-auto-skip">⚠ ' + escapeHtml(s.who) + ': ' + escapeHtml(s.reason) + '</div>').join('');
    if (!sent.length) html += '<div class="wf-rem-empty">Nothing to send on this run.</div>';
    else html += sent.map((m, i) => {
      let body = '<div class="wf-auto-msg"><div class="to">' + (i + 1) + '. To: ' + escapeHtml(m.to) + ' &lt;' + escapeHtml(m.addr) + '&gt;</div>';
      if (m.subject) body += '<div class="subj">Subject: ' + escapeHtml(m.subject) + '</div>';
      body += '<pre>' + escapeHtml(m.body) + '</pre>';
      if (m.table && m.table.length && m.tablePlacement === 'body') body += '<div class="wf-auto-tbl"><table><tr>' + m.tableColumns.map((c) => '<th>' + escapeHtml(c) + '</th>').join('') + '</tr>' + m.table.map((r) => '<tr>' + m.tableColumns.map((c) => '<td>' + escapeHtml(r[c] instanceof Object ? '' : (r[c] == null ? '—' : String(r[c]))) + '</td>').join('') + '</tr>').join('') + '</table></div>';
      if (m.table && m.table.length && m.tablePlacement === 'pdf') {
        // Task 10 (2026-11) - reflects whichever format is currently
        // selected ("Attachment as" PDF/Excel), same live-form read
        // autoSubject.value already uses on this exact line.
        const isExcelPreview = autoAttachFormatVal() === 'excel';
        body += '<div class="wf-auto-pdf"><div class="wf-auto-pdf-name">📎 ' + escapeHtml((autoSubject.value || 'Report') + (m.who ? '-' + m.who : '') + (isExcelPreview ? '.xlsx' : '.pdf')) + '</div></div>';
      }
      return body + '</div>';
    }).join('');
    if (autoPreviewBody) autoPreviewBody.innerHTML = html;
    if (autoPreviewBackdrop) autoPreviewBackdrop.hidden = false;
    if (autoPreviewSheet) { autoPreviewSheet.hidden = false; requestAnimationFrame(() => autoPreviewSheet.classList.add('open')); }
  }
  function autoClosePreview() {
    if (autoPreviewSheet) autoPreviewSheet.classList.remove('open');
    setTimeout(() => { if (autoPreviewSheet) autoPreviewSheet.hidden = true; if (autoPreviewBackdrop) autoPreviewBackdrop.hidden = true; }, 280);
  }
  if (autoPreviewCloseBtn) autoPreviewCloseBtn.addEventListener('click', autoClosePreview);
  if (autoPreviewBackdrop) autoPreviewBackdrop.addEventListener('click', autoClosePreview);
  if (autoPreviewBtn) autoPreviewBtn.addEventListener('click', async () => {
    autoSync();
    // PERF FIX (2026-11), direct instruction - same fix as Workflow's own
    // wfPreviewBtn handler above: open the sheet with a loading skeleton
    // immediately instead of staying invisible for the whole
    // /automations/preview round trip.
    if (autoPreviewTitle) autoPreviewTitle.textContent = 'Preview — next run';
    if (autoPreviewBody) autoPreviewBody.innerHTML = '<div class="wf-rem-empty">Generating…</div>';
    if (autoPreviewBackdrop) autoPreviewBackdrop.hidden = false;
    if (autoPreviewSheet) { autoPreviewSheet.hidden = false; requestAnimationFrame(() => autoPreviewSheet.classList.add('open')); }
    await autoRefreshSummary();
    if (autoLastPreview) autoRenderPreviewBody(autoLastPreview, 'Preview — next run');
  });
  // Throws on failure (never swallows its own error) so the caller's own
  // runButtonAction shows the real red/error state instead of a false
  // success - reuses the cached list instead of a redundant fetch.
  async function autoPreviewSaved(id) {
    const items = pageDataCache.automations || await loadAutomationsBadgeAndList(false);
    const t = items.find((x) => x.id === id);
    if (!t) throw new Error('Could not find that task.');
    const previewResp = await fetch('/api/workforce/hr-assistant/automations/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plan: t.plan, excludedKeys: t.excludedKeys, schedule: t.schedule }) });
    const previewData = await previewResp.json();
    autoRenderPreviewBody(previewData, 'Preview — ' + t.subject);
  }
  if (autoTestBtn) autoTestBtn.addEventListener('click', async () => {
    if (!autoEditingId) { showAutoToast('Save the automation first, then you can send a test.', 'warning'); return; }
    await runButtonAction(autoTestBtn, async () => {
      const r = await postJsonOrThrow('/api/workforce/hr-assistant/automations/' + encodeURIComponent(autoEditingId) + '/send-test', {});
      // The route always answers 200 even when the send itself failed
      // (e.g. the run lock was busy) - postJsonOrThrow only throws on a
      // transport/HTTP error, so a business failure has to be promoted to
      // a thrown error here, or it would silently fall through as if
      // nothing happened (the exact bug this fixes).
      if (!r.ok) throw new Error(r.error || 'Could not send the test.');
      // Direct instruction fix - a genuine send failure (expired Gmail
      // token, WhatsApp gateway down, etc.) used to reach here as an
      // ordinary resolved result, so the button showed its SUCCESS state
      // and the toast said the same vague "nothing to test" as a real
      // no-data case. Promoting the real per-recipient failure reason to
      // a thrown error here makes runButtonAction show its red/error
      // state with that exact reason, never a generic "failed".
      const testResult = r.results && r.results[0];
      if (testResult && testResult.status === 'failed') throw new Error(testResult.error || 'Could not send the test.');
      return r;
    }, (r) => {
      const status = r.results && r.results[0] && r.results[0].status;
      const msg = status === 'sent' ? 'Test sent to you ✓'
        : status === 'draft_mode' ? 'Draft mode is on (real sends are off) - nothing was actually sent.'
        : 'Nothing to test on this run — no message would be sent right now.';
      showAutoToast(msg, status === 'sent' ? 'success' : 'warning');
    }, { resetAfterSuccess: true, toastFn: AUTO_TOAST_ERR.toastFn });
  });

  function autoValidate(f) {
    let ok = true;
    if (autoSubjErr) autoSubjErr.classList.toggle('hidden', Boolean(f.subject));
    if (!f.subject) ok = false;
    const askText = (autoAsk && autoAsk.value || '').trim();
    if (autoAskErr) autoAskErr.classList.toggle('hidden', Boolean(askText));
    if (!askText) { showAutoToast('Tell SUBH what to automate first.', 'warning'); ok = false; }
    if (!autoConfirmed) { showAutoToast('Ask SUBH and confirm the plan first.', 'warning'); ok = false; }
    if (!f.date || !f.time) { showAutoToast('Date and time are required.', 'warning'); ok = false; }
    if (f.repeat === 'weekly' && !f.weekdays.length) { showAutoToast('Pick at least one day of the week.', 'warning'); ok = false; }
    if (f.repeat === 'custom' && (!Number(f.every) || !f.unit)) { showAutoToast('Set how often the custom repeat should run.', 'warning'); ok = false; }
    if (f.rec === 'selected' && !autoSelected.size) { showAutoToast('Select at least one recipient.', 'warning'); ok = false; }
    if (!f.body.trim()) { showAutoToast('Message body is required.', 'warning'); ok = false; }
    if (f.table && !autoTableCols.length) { showAutoToast('Pick at least one table column.', 'warning'); ok = false; }
    if (autoPlan && autoPlan.source === 'sheet' && !autoPlan.sheetColumns) { showAutoToast('Load the Google Sheet first.', 'warning'); ok = false; }
    if (autoCcField.getChips().some((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))) { showAutoToast('One of the CC addresses doesn\'t look like a valid email.', 'warning'); ok = false; }
    return ok;
  }
  if (autoSaveBtn) autoSaveBtn.addEventListener('click', async () => {
    autoSync();
    const f = autoReadForm();
    if (!autoValidate(f)) return;
    const plan = autoBuildPlanFromForm(f);
    const schedule = { date: f.date, time: f.time, repeat: f.repeat, every: f.every, unit: f.unit, weekdays: f.weekdays, monthDays: f.monthDays, lastDayOfMonth: f.lastDayOfMonth, skipToNextWorkingDay: f.skipToNextWorkingDay };
    const payload = { subject: f.subject, originalAsk: (autoAsk && autoAsk.value || '').trim(), plan, excludedKeys: Array.from(autoExcluded), schedule };
    const url = autoEditingId ? '/api/workforce/hr-assistant/automations/' + encodeURIComponent(autoEditingId) : '/api/workforce/hr-assistant/automations';
    await runButtonAction(autoSaveBtn, () => postJsonOrThrow(url, payload), (result) => {
      // Task 9d (2026-11) - Save's own re-check moved the schedule (it had
      // drifted to within 2 minutes of firing, or already passed, since it
      // was first set up) - told plainly, never silently.
      if (result && result.scheduleAdjustedTo) {
        showAutoToast('Run time had passed — moved to ' + autoWhen(result.scheduleAdjustedTo) + '.', 'warning');
      } else {
        showAutoToast(autoEditingId ? 'Automation updated ✓' : 'Saved ✓ — first run waits for your approval.');
      }
      navStack = navStack.filter((n) => n.type !== 'automation');
      pushNav({ type: 'automationList' });
      openAutomationList();
    }, { resetAfterSuccess: true, toastFn: AUTO_TOAST_ERR.toastFn });
  });
  if (autoCancelBtn) autoCancelBtn.addEventListener('click', navBack);

  // ================= SUBH Automate Workflow (2026-11) =================
  // An Automated Task that also follows up and acts on replies - built
  // from docs/samples/subh-workflow-sample.html. Mirrors the Automated
  // Tasks controller just above section-for-section (same reset/populate/
  // sync/Ask-SUBH/Preview/Test/Save shape, same runButtonAction/
  // showProToast/createMailChipField plumbing) for sections 1-4 and
  // Schedule/Summary/Preview/Test/Save/Cancel; sections 5-8 (Also send,
  // Documents, If there's no reply, When they reply) are new. v1 ships
  // only the 4 built-in letter templates (direct instruction) - no
  // custom Word/Google Doc upload option in this UI yet.
  const WF_EXAMPLES = [
    'Proti maser 1 tarikh oi maser pending probation confirmation gulo protita employee-r Reporting Manager ke alada mail korbe, ar HR team-er 4 jon ke confirmation letter-er PDF soho ekta list mail. 2 din-e reply na ele follow-up. Approved hole "Noted with thanks", extension hole koto mash jene employee ke Extension of Probation Period mail.'
  ];
  const WF_PLACEHOLDERS = ['{Employee_No}', '{Employee_Name}', '{Designation}', '{Department}', '{Manager_Name}', '{Current_Month}', '{Current_Year}'];
  // PHASE 5 (2026-11) - "companyAccountsTeam"/"anyEmail" added, text
  // only, no icons (owner's own explicit note) - 'anyEmail' also reveals
  // a free-typed email field (rule.sendToEmail) when selected.
  const WF_SEND_TO_LABELS = { self: 'The employee', manager: 'The Reporting Manager', hr: 'HR team', accounts: 'Accounts team', companyAccountsTeam: "Each Company's Accounts Team (Company details)", anyEmail: 'Any email' };
  // PHASE 6 (2026-11) - "Reply in the original mail thread" - a NESTED
  // ("Their reply") rule's own "To" gains this one extra option (matches
  // the owner's own approved design reference, docs/design/workflow-v2-sample.html,
  // SEND_TO_SUB = [['thread', '...'], ...SEND_TO] - listed FIRST, never
  // merged into WF_SEND_TO_LABELS itself since a TOP-LEVEL rule never
  // offers it).
  const WF_SEND_TO_REPLY_IN_THREAD = 'replyInOriginalThread';
  const WF_SEND_TO_LABELS_NESTED = Object.assign({ replyInOriginalThread: 'Reply in the original mail thread' }, WF_SEND_TO_LABELS);
  // PHASE 5 (2026-11) - client-side mirror of workflowService.js's own
  // parseDetailFieldNames (comma-separated -> trimmed, deduped-by-nothing
  // array) - used only to render the Summary panel's own "(reads: ...)"
  // line; the actual stored value is always the raw string, same as
  // every other free-text rule field.
  function parseWfDetailFieldNames(raw) { return String(raw || '').split(',').map((s) => s.trim()).filter(Boolean); }
  // TASK 2 (2026-11), direct instruction ("Letter types cleanup"): the 4
  // built-in letters are gone - both the Section 6 "Template" dropdown
  // (wfDocsTpl) and a rule's own "Attach a document" dropdown now list
  // only real, current Drive templates, from this ONE live list
  // (loadWfDocsTemplateOptions populates it, re-rendering any already-
  // drawn rules so the two dropdowns can never disagree).
  let wfTemplateOptionsList = [];

  // ---------- DOM refs ----------
  const wfTaskBtn = document.getElementById('hrWorkflowTaskBtn');
  const wfTasksBar = document.getElementById('hrWorkflowTasksBar');
  const wfTasksBadge = document.getElementById('hrWorkflowTasksBadge');
  const wfListPage = document.getElementById('hrWorkflowListPage');
  const wfPage = document.getElementById('hrWorkflowPage');
  const wfList = document.getElementById('hrWorkflowList');
  const wfNewBtn = document.getElementById('hrWorkflowNewBtn');
  const wfSubject = document.getElementById('wfSubject');
  const wfSubjCount = document.getElementById('wfSubjCount');
  const wfSubjErr = document.getElementById('wfSubjErr');
  const wfAsk = document.getElementById('wfAsk');
  const wfAskErr = document.getElementById('wfAskErr');
  const wfAskExamples = document.getElementById('wfAskExamples');
  const wfAskBtn = document.getElementById('wfAskBtn');
  const wfUnderstand = document.getElementById('wfUnderstand');
  const wfSheetUrl = document.getElementById('wfSheetUrl');
  const wfSheetLoadBtn = document.getElementById('wfSheetLoadBtn');
  const wfSheetMsg = document.getElementById('wfSheetMsg');
  const wfSheetShareEmail = document.getElementById('wfSheetShareEmail');
  const wfSheetShareCopyBtn = document.getElementById('wfSheetShareCopyBtn');
  const wfSheetInfo = document.getElementById('wfSheetInfo');
  // PHASE 4 (2026-11) - "Sheet options" green box.
  const wfOnlyWhereCol = document.getElementById('wfOnlyWhereCol');
  const wfOnlyWhereVal = document.getElementById('wfOnlyWhereVal');
  const wfAfterSendCol = document.getElementById('wfAfterSendCol');
  const wfAfterSendVal = document.getElementById('wfAfterSendVal');
  const wfAfterSendDate = document.getElementById('wfAfterSendDate');
  const wfGroupCard = document.getElementById('wfGroupCard');
  const wfGroupSeg = document.getElementById('wfGroupSeg');
  const wfRecSeg = document.getElementById('wfRecSeg');
  const wfRecColWrap = document.getElementById('wfRecColWrap');
  const wfRecCol = document.getElementById('wfRecCol');
  const wfSelWrap = document.getElementById('wfSelWrap');
  const wfEmpSearch = document.getElementById('wfEmpSearch');
  const wfSelAllBtn = document.getElementById('wfSelAllBtn');
  const wfSelClearBtn = document.getElementById('wfSelClearBtn');
  const wfSelCount = document.getElementById('wfSelCount');
  const wfEmpList = document.getElementById('wfEmpList');
  const wfRecHint = document.getElementById('wfRecHint');
  const wfMedSeg = document.getElementById('wfMedSeg');
  const wfMedWaAttachWarn = document.getElementById('wfMedWaAttachWarn');
  const wfMailSubjWrap = document.getElementById('wfMailSubjWrap');
  const wfMailSubj = document.getElementById('wfMailSubj');
  const wfBody = document.getElementById('wfBody');
  const wfPlaceholders = document.getElementById('wfPlaceholders');
  const wfTableToggle = document.getElementById('wfTableToggle');
  const wfTableWrap = document.getElementById('wfTableWrap');
  const wfCols = document.getElementById('wfCols');
  const wfColOrder = document.getElementById('wfColOrder');
  const wfPlaceSeg = document.getElementById('wfPlaceSeg');
  const wfAttachBtn = document.getElementById('wfAttachBtn');
  const wfAttachDropdown = document.getElementById('wfAttachDropdown');
  const wfPdfWaNote = document.getElementById('wfPdfWaNote');
  const wfAlsoOn = document.getElementById('wfAlsoOn');
  const wfAlsoWrap = document.getElementById('wfAlsoWrap');
  const wfAlsoSubj = document.getElementById('wfAlsoSubj');
  const wfAlsoBody = document.getElementById('wfAlsoBody');
  const wfAlsoTable = document.getElementById('wfAlsoTable');
  const wfAlsoDocs = document.getElementById('wfAlsoDocs');
  const wfDocsOn = document.getElementById('wfDocsOn');
  const wfDocsWrap = document.getElementById('wfDocsWrap');
  const wfDocsTpl = document.getElementById('wfDocsTpl');
  const wfDocsMappingWrap = document.getElementById('wfDocsMappingWrap');
  const wfDocsMappingList = document.getElementById('wfDocsMappingList');
  const wfDocsMappingSaveBtn = document.getElementById('wfDocsMappingSaveBtn');
  const wfDocsWhere = document.getElementById('wfDocsWhere');
  const wfDocsPreviewBtn = document.getElementById('wfDocsPreviewBtn');
  const wfFuDays = document.getElementById('wfFuDays');
  const wfFuMax = document.getElementById('wfFuMax');
  const wfFuBody = document.getElementById('wfFuBody');
  // PHASE 3 (2026-11) - "Smarter follow-ups" green box.
  const wfFuWorkingDaysOnly = document.getElementById('wfFuWorkingDaysOnly');
  const wfFuFixedTimeOn = document.getElementById('wfFuFixedTimeOn');
  const wfFuFixedTimeWrap = document.getElementById('wfFuFixedTimeWrap');
  const wfFuFixedTime = document.getElementById('wfFuFixedTime');
  const wfFuMentionMissing = document.getElementById('wfFuMentionMissing');
  const wfFuLiveExample = document.getElementById('wfFuLiveExample');
  const wfRulesEl = document.getElementById('wfRules');
  const wfAddRuleBtn = document.getElementById('wfAddRuleBtn');
  const wfDate = document.getElementById('wfDate');
  const wfTime = document.getElementById('wfTime');
  const wfRepSeg = document.getElementById('wfRepSeg');
  const wfCustomWrap = document.getElementById('wfCustomWrap');
  const wfEvery = document.getElementById('wfEvery');
  const wfCustomUnit = document.getElementById('wfCustomUnit');
  const wfWeekdaysSeg = document.getElementById('wfWeekdaysSeg');
  const wfRepRule = document.getElementById('wfRepRule');
  // PHASE 3 (2026-11) - Schedule's own "run on the next working day" green box.
  const wfSkipToNextWorkingDay = document.getElementById('wfSkipToNextWorkingDay');
  const wfScheduleNextRun = document.getElementById('wfScheduleNextRun');
  const wfSummary = document.getElementById('wfSummary');
  const wfPreviewBtn = document.getElementById('wfPreviewBtn');
  const wfTestBtn = document.getElementById('wfTestBtn');
  const wfSaveBtn = document.getElementById('wfSaveBtn');
  const wfCancelBtn = document.getElementById('wfCancelBtn');
  const wfPreviewBackdrop = document.getElementById('hrWorkflowPreviewBackdrop');
  const wfPreviewSheet = document.getElementById('hrWorkflowPreviewSheet');
  const wfPreviewCloseBtn = document.getElementById('hrWorkflowPreviewCloseBtn');
  const wfPreviewTitle = document.getElementById('hrWorkflowPreviewTitle');
  const wfPreviewBody = document.getElementById('hrWorkflowPreviewBody');
  const wfDetailPage = document.getElementById('hrWorkflowDetailPage');
  const wfDetailTitle = document.getElementById('wfDetailTitle');
  const wfDetailSub = document.getElementById('wfDetailSub');
  const wfDetailActions = document.getElementById('wfDetailActions');
  const wfDetailCounts = document.getElementById('wfDetailCounts');
  const wfDetailAlsoLog = document.getElementById('wfDetailAlsoLog');
  const wfDetailRows = document.getElementById('wfDetailRows');

  const wfCcField = createMailChipField('wfCcChipInput', 'wfCcInput', 'wfCcSuggest');
  // TASK 5(c) (2026-11), direct instruction - "Also send"'s own To field
  // is the same search-and-select chip widget as Cc, never the old HR
  // team/Accounts team dropdown.
  const wfAlsoToField = createMailChipField('wfAlsoToChipInput', 'wfAlsoToInput', 'wfAlsoToSuggest');
  // PHASE 4 (2026-11) - "Outside emails" (Selected people only) - the
  // SAME reused chip widget, never a 5th one built from scratch.
  // TASK 2 (2026-11), direct instruction - Outside emails will never match
  // an employee, so the directory dropdown is skipped entirely here; typed
  // text is validated as an email by format only.
  const wfOutsideField = createMailChipField('wfOutsideChipInput', 'wfOutsideInput', 'wfOutsideSuggest', { noDirectory: true });

  function showWfToast(text, type) { showProToast({ title: text, type: type || 'success', anchor: 'top' }); }
  const WF_TOAST_ERR = { toastFn: (msg) => showWfToast(msg, 'error') };

  let wfEditingId = null;
  let wfPlan = null;
  // TASK 8 (2026-11), direct instruction - "Another sheet / tab" UI (inputs
  // + "+ Add another sheet / tab" button) was removed from the Sheet
  // options box, but an ALREADY-SAVED workflow using it must keep working;
  // this remembers whatever secondSheet value was loaded (from an existing
  // saved workflow, or from Ask SUBH's own freshly drafted plan) so wfSave
  // can pass it straight through unchanged, with no UI left to edit or
  // clear it - never re-derived from the now-removed DOM elements.
  let wfLoadedSecondSheet = null;
  // Task 12 (2026-11) - same Ask-SUBH-only pass-through as Automated
  // Tasks' own autoScheduleExtra (see its comment).
  let wfScheduleExtra = { monthDays: null, lastDayOfMonth: false };
  let wfSelected = new Set();
  let wfExcluded = new Set();
  let wfTableCols = [];
  let wfConfirmed = false;
  let wfLastPreview = null;
  let wfSheetContext = null;
  let wfRules = [];
  let wfSyncTimer = null;
  let wfDetailWorkflow = null; // the workflow definition currently shown on the progress board
  let wfDetailRun = null;      // its latest (or selected) run

  function wfSegVal(container) { const b = container && container.querySelector('button.on'); return b ? b.dataset.v : null; }
  function wfSetSeg(container, v) { if (!container) return; container.querySelectorAll('button[data-v]').forEach((b) => b.classList.toggle('on', b.dataset.v === v)); }
  // Task 19 (2026-11) - "Attachment as" PDF/Excel, same pattern as the
  // Automated Task page's own autoAttachFormatVal/autoSetAttachFormat.
  function wfAttachFormatVal() {
    const b = wfAttachDropdown && wfAttachDropdown.querySelector('button.on');
    return b ? b.dataset.fmt : 'pdf';
  }
  function wfSetAttachFormat(fmt) {
    if (!wfAttachDropdown) return;
    wfAttachDropdown.querySelectorAll('button[data-fmt]').forEach((b) => b.classList.toggle('on', b.dataset.fmt === fmt));
  }
  function closeWfAttachDropdown() { if (wfAttachDropdown) wfAttachDropdown.classList.add('hidden'); }
  function wfResetButtonState(btn) { if (!btn) return; btn.disabled = false; btn.classList.remove('is-loading', 'is-success', 'is-error'); }

  // ---------- List page ----------
  function wfStatusPill(w) {
    if (w.status === 'active') return '<span class="wf-auto-task-status active">Active</span>';
    if (w.status === 'completed') return '<span class="wf-auto-task-status completed">Completed</span>';
    if (w.status === 'paused') return '<span class="wf-auto-task-status paused">Paused</span>';
    return '<span class="wf-auto-task-status pending">Waiting for first-run approval</span>';
  }
  function wfRepeatLabel(w) { return describeScheduleRule(w.schedule); }
  function wfWhen(iso) { return iso ? new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '—'; }
  // PHASE 3 (2026-11) - a plain "YYYY-MM-DD" calendar date string (as
  // workflowService.buildFollowUpLiveExample returns), formatted for
  // display - never re-parsed as a timezone-sensitive instant.
  function wfDateOnly(dateStr) { return dateStr ? new Date(dateStr + 'T00:00:00Z').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' }) : '—'; }
  // Owner's own instruction: "Summary / Preview ... also show the new
  // options when used" - only appends anything when at least one
  // "Smarter follow-ups" option is actually on; all off (today's default)
  // -> empty string, Summary line unchanged from before Phase 3.
  function wfSmartFollowUpSummarySuffix(f) {
    const bits = [];
    if (f.fuWorkingDaysOnly) bits.push('working days only');
    if (f.fuFixedTimeOfDay) bits.push('at ' + f.fuFixedTimeOfDay);
    if (f.fuMentionMissing) bits.push('mentions what\'s missing');
    return bits.length ? ' (' + bits.join(', ') + ')' : '';
  }
  // PERF FIX (2026-11), direct instruction - same per-item extraction as
  // automationCardHtml above, so a single card can be patched in place
  // after Approve/Pause/Resume/Run now instead of a full list
  // refetch+rebuild. Reuses the outer card's existing data-open="<id>"
  // (already there for the Progress-on-card-tap behavior) as the lookup
  // key - no new attribute needed.
  function workflowCardHtml(w) {
    const missed = w.pendingMissedRun ? '<div class="wf-auto-missed">⚠ Missed run (' + escapeHtml(wfWhen(w.pendingMissedRun.scheduledFor)) + ') — send now?<div class="wf-auto-actions"><button type="button" class="primary wf-card-action-btn" data-a="missed-send" data-id="' + escapeHtml(w.id) + '">Send</button><button type="button" class="plain wf-card-action-btn" data-a="missed-skip" data-id="' + escapeHtml(w.id) + '">Skip</button></div></div>' : '';
    return '<div class="wf-auto-task-card" data-open="' + escapeHtml(w.id) + '">' +
      '<div class="wf-auto-task-head"><div style="flex:1;min-width:0">' +
        '<div class="wf-auto-task-subject">' + escapeHtml(w.subject) + '</div>' +
        '<div class="wf-auto-hint">' + (w.plan.mediator === 'mail' ? '✉️ Mail' : '💬 WhatsApp') + ' · ' + escapeHtml(wfRepeatLabel(w)) + ' · ' + (w.plan.rules || []).length + ' rule(s)</div>' +
        '<div class="wf-auto-hint">Next: <b>' + (w.status === 'paused' ? '— (paused)' : escapeHtml(wfWhen(w.nextRunAt))) + '</b></div>' +
      '</div>' + wfStatusPill(w) + '</div>' +
      missed +
      '<div class="wf-auto-actions">' +
        (w.status === 'pending_approval' ? '<button type="button" class="primary wf-card-action-btn" data-a="approve" data-id="' + escapeHtml(w.id) + '">Approve first run</button>' : '') +
        '<button type="button" class="plain wf-card-action-btn" data-a="open" data-id="' + escapeHtml(w.id) + '">Progress</button>' +
        '<button type="button" class="plain wf-card-action-btn" data-a="run" data-id="' + escapeHtml(w.id) + '">Run now</button>' +
        '<button type="button" class="plain wf-card-action-btn" data-a="edit" data-id="' + escapeHtml(w.id) + '">Edit</button>' +
        (w.status === 'paused' ? '<button type="button" class="plain wf-card-action-btn" data-a="resume" data-id="' + escapeHtml(w.id) + '">Resume</button>' : (w.status === 'active' ? '<button type="button" class="plain wf-card-action-btn" data-a="pause" data-id="' + escapeHtml(w.id) + '">Pause</button>' : '')) +
        '<button type="button" class="danger wf-card-action-btn" data-a="delete" data-id="' + escapeHtml(w.id) + '">Delete</button>' +
      '</div></div>';
  }
  function renderWorkflowList(items) {
    if (!wfList) return;
    if (!items.length) { wfList.innerHTML = '<div class="wf-rem-empty">No workflows yet.<br>Tap "New Workflow" to create one.</div>'; return; }
    wfList.innerHTML = items.map(workflowCardHtml).join('');
  }
  // Same reasoning as patchAutomationCard above - replaces exactly ONE
  // card from its already-updated item (the POST response Approve/Pause/
  // Resume/Run now already carry), never a full list refetch+rerender.
  function patchWorkflowCard(item) {
    if (pageDataCache.workflows) {
      const idx = pageDataCache.workflows.findIndex((x) => x.id === item.id);
      if (idx !== -1) pageDataCache.workflows[idx] = item;
    }
    const card = wfList && wfList.querySelector('[data-open="' + CSS.escape(item.id) + '"]');
    if (!card) { loadWorkflowsBadgeAndList(true); return; }
    card.outerHTML = workflowCardHtml(item);
    if (pageDataCache.workflows) setCountBadge(wfTasksBadge, pageDataCache.workflows.filter((w) => w.status === 'active' || w.status === 'pending_approval').length, { allowZero: true });
  }
  async function loadWorkflowsBadgeAndList(renderList) {
    if (renderList && pageDataCache.workflows) renderWorkflowList(pageDataCache.workflows);
    else if (renderList && wfList) wfList.innerHTML = '<div class="wf-skeleton-list"><div class="wf-skeleton-row"></div><div class="wf-skeleton-row"></div></div>';
    try {
      const resp = await fetch('/api/workforce/hr-assistant/workflows');
      const data = await resp.json();
      const items = data.items || [];
      pageDataCache.workflows = items;
      setCountBadge(wfTasksBadge, items.filter((w) => w.status === 'active' || w.status === 'pending_approval').length, { allowZero: true });
      if (renderList && panelView === 'workflowList') renderWorkflowList(items);
      return items;
    } catch (err) {
      if (pageDataCache.workflows) return pageDataCache.workflows;
      if (renderList && wfList) wfList.innerHTML = '<div class="wf-rem-empty">Could not load workflows.</div>';
      return [];
    }
  }
  function openWorkflowList() { setPanelView('workflowList'); loadWorkflowsBadgeAndList(true); }
  if (wfTasksBar) wfTasksBar.addEventListener('click', () => { pushNav({ type: 'workflowList' }); openWorkflowList(); });
  if (wfNewBtn) wfNewBtn.addEventListener('click', () => { pushNav({ type: 'workflow', task: null }); openWorkflowCreate(null); });
  if (wfTaskBtn) wfTaskBtn.addEventListener('click', () => { pushNav({ type: 'workflow', task: null }); openWorkflowCreate(null); });
  async function fetchDeleteWorkflow(id) {
    const resp = await fetch('/api/workforce/hr-assistant/workflows/' + encodeURIComponent(id), { method: 'DELETE' });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data.error || 'Request failed.');
    return data;
  }
  if (wfList) {
    wfList.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-a]');
      if (!b) return;
      const id = b.dataset.id, action = b.dataset.a;
      if (action === 'open') { await runButtonAction(b, async () => { const items = pageDataCache.workflows || await loadWorkflowsBadgeAndList(false); const w = items.find((x) => x.id === id); if (!w) throw new Error('Could not load that workflow.'); return w; }, (w) => { pushNav({ type: 'workflowDetail', id: w.id }); openWorkflowDetail(w.id); }, { resetAfterSuccess: true, toastFn: WF_TOAST_ERR.toastFn }); return; }
      if (action === 'edit') { await runButtonAction(b, async () => { const items = pageDataCache.workflows || await loadWorkflowsBadgeAndList(false); const w = items.find((x) => x.id === id); if (!w) throw new Error('Could not load that workflow.'); return w; }, (w) => { pushNav({ type: 'workflow', task: w }); openWorkflowCreate(w); }, { resetAfterSuccess: true, toastFn: WF_TOAST_ERR.toastFn }); return; }
      // PERF FIX (2026-11), direct instruction - same "patch just this one
      // card from the item the POST response already carries" fix as
      // renderAutomationList's own click handler above, instead of a full
      // list refetch+rebuild for a one-row change. `r.item` is absent only
      // for the rare "not found"/"already running" edge cases, where
      // nothing actually changed - falls back to a full reload only then.
      if (action === 'approve') { await runButtonAction(b, () => postJsonOrThrow('/api/workforce/hr-assistant/workflows/' + encodeURIComponent(id) + '/approve', {}), (r) => { showWfToast('First run approved — it will send automatically at its scheduled time.'); patchWorkflowCard(r.item); }, WF_TOAST_ERR); return; }
      if (action === 'pause') { await runButtonAction(b, () => postJsonOrThrow('/api/workforce/hr-assistant/workflows/' + encodeURIComponent(id) + '/pause', {}), (r) => { showWfToast('Paused — no future sends.'); patchWorkflowCard(r.item); }, WF_TOAST_ERR); return; }
      if (action === 'resume') { await runButtonAction(b, () => postJsonOrThrow('/api/workforce/hr-assistant/workflows/' + encodeURIComponent(id) + '/resume', {}), (r) => { showWfToast('Resumed.'); patchWorkflowCard(r.item); }, WF_TOAST_ERR); return; }
      if (action === 'run') {
        if (!(await showConfirmDialog('Run this workflow now? It will really send to everyone who matches, right now.', { confirmLabel: 'Run now' }))) return;
        await runButtonAction(b, () => postJsonOrThrow('/api/workforce/hr-assistant/workflows/' + encodeURIComponent(id) + '/run-now', {}), (r) => {
          showWfToast(r.ok ? ('Run complete: ' + (r.sentCount || 0) + ' sent, ' + (r.skippedCount || 0) + ' skipped.') : (r.error || 'Could not run.'), r.ok ? 'success' : 'error');
          if (r.item) patchWorkflowCard(r.item); else loadWorkflowsBadgeAndList(true);
        }, WF_TOAST_ERR);
        return;
      }
      if (action === 'delete') {
        if (!(await showConfirmDialog('Delete this workflow? This can\'t be undone.', { confirmLabel: 'Delete' }))) return;
        await runButtonAction(b, () => fetchDeleteWorkflow(id), () => {
          showWfToast('Deleted.');
          if (pageDataCache.workflows) pageDataCache.workflows = pageDataCache.workflows.filter((x) => x.id !== id);
          dismissCard(b.closest('.wf-auto-task-card'));
          if (pageDataCache.workflows) setCountBadge(wfTasksBadge, pageDataCache.workflows.filter((w) => w.status === 'active' || w.status === 'pending_approval').length, { allowZero: true });
        }, WF_TOAST_ERR);
        return;
      }
      if (action === 'missed-send') { await runButtonAction(b, () => postJsonOrThrow('/api/workforce/hr-assistant/workflows/' + encodeURIComponent(id) + '/missed-run/send', {}), (r) => { showWfToast('Sent: ' + (r.sentCount || 0) + ' sent, ' + (r.skippedCount || 0) + ' skipped.'); if (r.item) patchWorkflowCard(r.item); else loadWorkflowsBadgeAndList(true); }, WF_TOAST_ERR); return; }
      if (action === 'missed-skip') { await runButtonAction(b, () => postJsonOrThrow('/api/workforce/hr-assistant/workflows/' + encodeURIComponent(id) + '/missed-run/skip', {}), (r) => { showWfToast('Skipped.'); patchWorkflowCard(r.item); }, WF_TOAST_ERR); return; }
    });
  }

  // ---------- Create/Edit page ----------
  function wfResetForm() {
    wfEditingId = null; wfPlan = null; wfConfirmed = false; wfExcluded = new Set(); wfSelected = new Set();
    wfTableCols = ['Employee_No', 'Employee_Name', 'Designation', 'Department'];
    wfRules = [];
    const defaultWhen = currentIstDateTime();
    if (wfSubject) wfSubject.value = '';
    if (wfAsk) wfAsk.value = '';
    if (wfUnderstand) wfUnderstand.innerHTML = '';
    if (wfSummary) wfSummary.innerHTML = '<div class="wf-auto-summary-title">Summary</div><div class="wf-auto-summary-line">⚠ Ask SUBH and confirm the plan first</div>';
    wfSheetContext = null;
    if (wfSheetUrl) wfSheetUrl.value = '';
    if (wfSheetMsg) { wfSheetMsg.textContent = ''; wfSheetMsg.classList.add('hidden'); }
    if (wfSheetInfo) wfSheetInfo.innerHTML = '';
    wfSetSeg(wfGroupSeg, 'each');
    wfSetSeg(wfRecSeg, 'column');
    wfSetSeg(wfMedSeg, 'mail');
    wfSetSeg(wfPlaceSeg, 'body');
    wfSetAttachFormat('pdf');
    closeWfAttachDropdown();
    wfSetSeg(wfRepSeg, 'monthly');
    if (wfMailSubj) wfMailSubj.value = '';
    if (wfBody) wfBody.value = '';
    if (wfTableToggle) wfTableToggle.checked = false;
    if (wfDate) wfDate.value = defaultWhen.date;
    if (wfTime) wfTime.value = defaultWhen.time;
    if (wfEvery) wfEvery.value = 2;
    if (wfCustomUnit) wfCustomUnit.value = 'months';
    if (wfWeekdaysSeg) renderWeekdaySeg(wfWeekdaysSeg, []);
    wfScheduleExtra = { monthDays: null, lastDayOfMonth: false };
    if (wfSkipToNextWorkingDay) wfSkipToNextWorkingDay.checked = false;
    if (wfAlsoOn) wfAlsoOn.checked = false;
    wfAlsoToField.reset();
    if (wfAlsoSubj) wfAlsoSubj.value = '';
    if (wfAlsoBody) wfAlsoBody.value = '';
    if (wfAlsoTable) wfAlsoTable.checked = false;
    if (wfAlsoDocs) wfAlsoDocs.checked = false;
    if (wfDocsOn) wfDocsOn.checked = false;
    if (wfDocsTpl) wfDocsTpl.value = '';
    if (wfDocsWhere) wfDocsWhere.value = 'also';
    if (wfFuDays) wfFuDays.value = 2;
    if (wfFuMax) wfFuMax.value = 2;
    if (wfFuBody) wfFuBody.value = '';
    if (wfFuWorkingDaysOnly) wfFuWorkingDaysOnly.checked = false;
    if (wfFuFixedTimeOn) wfFuFixedTimeOn.checked = false;
    if (wfFuFixedTime) wfFuFixedTime.value = '10:00';
    if (wfFuMentionMissing) wfFuMentionMissing.checked = false;
    wfCcField.reset();
    if (wfEmpSearch) wfEmpSearch.value = '';
    // PHASE 4 (2026-11) - "Sheet options" + "Outside emails", all off/
    // empty by default = today's exact behaviour.
    wfLoadedSecondSheet = null;
    if (wfOnlyWhereVal) wfOnlyWhereVal.value = '';
    if (wfAfterSendVal) wfAfterSendVal.value = '';
    if (wfAfterSendDate) wfAfterSendDate.checked = false;
    wfOutsideField.reset();
    renderWfRecCols();
    renderWfSheetOptionCols();
    renderWfRules();
  }
  function wfPopulateForm(w) {
    wfEditingId = w.id;
    wfPlan = JSON.parse(JSON.stringify(w.plan));
    wfConfirmed = true;
    wfExcluded = new Set(w.excludedKeys || []);
    wfSelected = new Set(w.plan.selectedEmployeeIds || []);
    wfTableCols = [...(w.plan.tableColumns || [])];
    wfRules = JSON.parse(JSON.stringify(w.plan.rules || []));
    if (wfSubject) wfSubject.value = w.subject;
    if (wfAsk) wfAsk.value = w.originalAsk || '';
    wfSetSeg(wfGroupSeg, w.plan.group);
    wfSetSeg(wfRecSeg, w.plan.rec);
    wfSetSeg(wfMedSeg, w.plan.mediator);
    wfSetSeg(wfPlaceSeg, w.plan.tablePlacement || 'body');
    wfSetAttachFormat(w.plan.attachmentFormat || 'pdf');
    closeWfAttachDropdown();
    wfSetSeg(wfRepSeg, w.schedule.repeat === 'none' ? 'once' : w.schedule.repeat);
    if (wfMailSubj) wfMailSubj.value = w.plan.mailSubject || '';
    if (wfBody) wfBody.value = w.plan.body || '';
    if (wfTableToggle) wfTableToggle.checked = Boolean(w.plan.table);
    if (wfDate) wfDate.value = w.schedule.date || '';
    if (wfTime) wfTime.value = w.schedule.time || '10:00';
    if (wfEvery) wfEvery.value = w.schedule.every || 2;
    if (wfCustomUnit) wfCustomUnit.value = w.schedule.unit || 'months';
    if (wfWeekdaysSeg) renderWeekdaySeg(wfWeekdaysSeg, w.schedule.weekdays || []);
    wfScheduleExtra = { monthDays: w.schedule.monthDays || null, lastDayOfMonth: Boolean(w.schedule.lastDayOfMonth) };
    if (wfSkipToNextWorkingDay) wfSkipToNextWorkingDay.checked = Boolean(w.schedule.skipToNextWorkingDay);
    wfCcField.setChips((w.plan.cc || '').split(',').map((s) => s.trim()).filter(Boolean));
    const also = w.plan.also || { on: false };
    if (wfAlsoOn) wfAlsoOn.checked = Boolean(also.on);
    wfAlsoToField.setChips(Array.isArray(also.to) ? also.to : []);
    if (wfAlsoSubj) wfAlsoSubj.value = also.subject || '';
    if (wfAlsoBody) wfAlsoBody.value = also.body || '';
    if (wfAlsoTable) wfAlsoTable.checked = Boolean(also.table);
    if (wfAlsoDocs) wfAlsoDocs.checked = Boolean(also.docs);
    const docs = w.plan.docs || { on: false };
    if (wfDocsOn) wfDocsOn.checked = Boolean(docs.on);
    // TASK 2 (2026-11), direct instruction: no more 'confirmation' default
    // - a <select> silently ignores a value with no matching <option>,
    // which is exactly right here: if this workflow's saved template is a
    // retired built-in or a since-deleted Drive file, the dropdown simply
    // shows no selection rather than silently swapping in some other one.
    if (wfDocsTpl) wfDocsTpl.value = docs.template || '';
    if (wfDocsWhere) wfDocsWhere.value = docs.attachTo || 'also';
    const fu = w.plan.followUp || { days: 2, max: 2, body: '' };
    if (wfFuDays) wfFuDays.value = fu.days || 2;
    if (wfFuMax) wfFuMax.value = fu.max || 2;
    if (wfFuBody) wfFuBody.value = fu.body || '';
    if (wfFuWorkingDaysOnly) wfFuWorkingDaysOnly.checked = Boolean(fu.workingDaysOnly);
    if (wfFuFixedTimeOn) wfFuFixedTimeOn.checked = Boolean(fu.fixedTimeOfDay);
    if (wfFuFixedTime) wfFuFixedTime.value = fu.fixedTimeOfDay || '10:00';
    if (wfFuMentionMissing) wfFuMentionMissing.checked = Boolean(fu.mentionMissing);
    wfSheetContext = null;
    if (w.plan.source === 'sheet') {
      if (wfSheetUrl) wfSheetUrl.value = w.plan.sheetUrl || '';
      if (wfSheetInfo) wfSheetInfo.innerHTML = w.plan.sheetTab ? '<div class="wf-auto-sheet-tab on"><div class="title">' + escapeHtml(w.plan.sheetTab) + ' ✓</div><div class="meta">' + ((w.plan.sheetColumns || []).length) + ' column(s) — tap Load above to refresh</div></div>' : '';
    } else if (wfSheetInfo) wfSheetInfo.innerHTML = '';
    renderWfRecCols();
    if (wfRecCol) wfRecCol.value = w.plan.recCol || 'reportingManager';
    renderWfCols();
    renderWfEmpList();
    // PHASE 4 (2026-11) - "Sheet options" + "Outside emails".
    const so = w.plan.sheetOptions || {};
    // TASK 8 (2026-11) - remembered as-is, no UI left to edit/clear it -
    // see wfLoadedSecondSheet's own comment.
    wfLoadedSecondSheet = (so.secondSheet && (so.secondSheet.url || so.secondSheet.tab)) ? so.secondSheet : null;
    renderWfSheetOptionCols();
    if (wfOnlyWhereCol) wfOnlyWhereCol.value = (so.onlyWhere && so.onlyWhere.column) || '';
    if (wfOnlyWhereVal) wfOnlyWhereVal.value = (so.onlyWhere && so.onlyWhere.value) || '';
    if (wfAfterSendCol) wfAfterSendCol.value = (so.afterSend && so.afterSend.column) || '';
    if (wfAfterSendVal) wfAfterSendVal.value = (so.afterSend && so.afterSend.value) || '';
    if (wfAfterSendDate) wfAfterSendDate.checked = Boolean(so.afterSend && so.afterSend.alsoWriteDate);
    wfOutsideField.setChips(Array.isArray(w.plan.outsideEmails) ? w.plan.outsideEmails : []);
    renderWfRules();
    renderWfUnderstanding();
  }
  // TASK 1(b) (2026-11), direct instruction - every Drive template (Google
  // Doc / .docx already in the owner's "SUBH Letter Templates" folder)
  // appears automatically. TASK 2 (2026-11), direct instruction ("Letter
  // types cleanup"): the 4 built-ins are gone - always rebuilt from the
  // live list (never cached) so a template added to Drive shows up the
  // next time this page opens, with no separate "refresh" step, and an
  // EMPTY list renders as "No templates yet" rather than leaving stale
  // markup in place (never silently falling back to a built-in).
  async function loadWfDocsTemplateOptions() {
    if (!wfDocsTpl) return;
    let items = [];
    try {
      const r = await fetch('/api/workforce/hr-assistant/letter-templates').then((res) => res.json());
      items = r.items || [];
    } catch (err) { /* best effort - falls through to the empty-state option below */ }
    wfTemplateOptionsList = items;
    wfDocsTpl.innerHTML = items.length
      ? items.map((t) => '<option value="' + escapeHtml(t.key) + '">' + escapeHtml(t.label) + '</option>').join('')
      : '<option value="">No templates yet - add one to SUBH Letter Templates</option>';
    // A rule's own "Attach a document" dropdown (wfRenderRuleFields) reads
    // from wfTemplateOptionsList too - re-render any rules already drawn
    // before this fetch resolved, so it never shows a stale/empty list.
    if (wfRulesEl) renderWfRules();
  }
  // TASK 1(c) (2026-11), direct instruction - field mapping for a Drive
  // template: SUBH detects every {placeholder} and proposes how to fill
  // it (HR column / derived rule / company field / reference number /
  // today's date / fixed text / "Ask me" when it can't map one); the
  // owner reviews and changes any before Save mapping. Hidden entirely
  // for a built-in template (confirmation/extension/experience/relieving),
  // which has no placeholders to map.
  const WF_MAPPING_SOURCE_LABELS = { hr_column: 'HR column', derived: 'Derived rule', company_field: 'Company field', ref_no: 'Reference number', today: "Today's date", fixed: 'Fixed text', unknown: 'Ask me' };
  let wfMappingData = null; // last-loaded { hrColumns, derivedRules, companyFields } for the current template
  function wfMappingSecondaryHtml(placeholder, m) {
    if (m.source === 'hr_column') {
      return '<select data-role="column">' + wfMappingData.hrColumns.map((c) => '<option value="' + escapeHtml(c) + '"' + (c === m.column ? ' selected' : '') + '>' + escapeHtml(c) + '</option>').join('') + '</select>';
    }
    if (m.source === 'derived') {
      return '<select data-role="rule">' + Object.keys(wfMappingData.derivedRules).map((k) => '<option value="' + escapeHtml(k) + '"' + (k === m.rule ? ' selected' : '') + '>' + escapeHtml(wfMappingData.derivedRules[k]) + '</option>').join('') + '</select>';
    }
    if (m.source === 'company_field') {
      return '<select data-role="field">' + Object.keys(wfMappingData.companyFields).map((k) => '<option value="' + escapeHtml(k) + '"' + (k === m.field ? ' selected' : '') + '>' + escapeHtml(wfMappingData.companyFields[k]) + ' (' + escapeHtml(k) + ')</option>').join('') + '</select>';
    }
    if (m.source === 'fixed') {
      return '<input type="text" data-role="value" value="' + escapeHtml(m.value || '') + '" placeholder="Fixed text" />';
    }
    return '';
  }
  function wfMappingRowHtml(placeholder, m) {
    return '<div class="wf-auto-task-card" data-placeholder="' + escapeHtml(placeholder) + '" style="padding:10px">' +
      '<div class="wf-auto-task-subject" style="font-family:monospace">' + escapeHtml(placeholder) + '</div>' +
      '<label class="wf-rem-field" style="margin-top:6px"><span>Source</span><select data-role="source">' +
      Object.keys(WF_MAPPING_SOURCE_LABELS).map((k) => '<option value="' + k + '"' + (k === m.source ? ' selected' : '') + '>' + WF_MAPPING_SOURCE_LABELS[k] + '</option>').join('') +
      '</select></label>' +
      '<div data-role="secondary" style="margin-top:6px">' + wfMappingSecondaryHtml(placeholder, m) + '</div>' +
      '</div>';
  }
  function wfRerenderMappingSecondary(card) {
    const placeholder = card.dataset.placeholder;
    const source = card.querySelector('[data-role="source"]').value;
    const secondary = card.querySelector('[data-role="secondary"]');
    secondary.innerHTML = wfMappingSecondaryHtml(placeholder, { source });
  }
  function renderWfDocsMapping(data) {
    wfMappingData = { hrColumns: data.hrColumns || [], derivedRules: data.derivedRules || {}, companyFields: data.companyFields || {} };
    if (!wfDocsMappingList) return;
    wfDocsMappingList.innerHTML = (data.placeholders || []).map((p) => wfMappingRowHtml(p, data.mapping[p] || { source: 'unknown' })).join('');
    wfDocsMappingList.querySelectorAll('[data-role="source"]').forEach((sel) => {
      sel.addEventListener('change', () => wfRerenderMappingSecondary(sel.closest('[data-placeholder]')));
    });
  }
  // Fetches the live placeholder/proposal list for whichever Drive
  // template is currently selected - a no-op (and the section hides) for
  // a built-in template, which has no placeholders at all.
  async function loadWfDocsMapping() {
    if (!wfDocsTpl || !wfDocsMappingWrap) return;
    const key = wfDocsTpl.value;
    const isDrive = key.indexOf('drive:') === 0;
    wfDocsMappingWrap.classList.toggle('hidden', !isDrive);
    if (!isDrive) return;
    wfDocsMappingList.innerHTML = '<div class="wf-skeleton-list"><div class="wf-skeleton-row"></div><div class="wf-skeleton-row"></div></div>';
    try {
      const data = await fetch('/api/workforce/hr-assistant/letter-templates/' + encodeURIComponent(key) + '/fields').then((res) => res.json());
      if (data.error) { wfDocsMappingList.innerHTML = '<div class="wf-rem-empty">' + escapeHtml(data.error) + '</div>'; return; }
      renderWfDocsMapping(data);
    } catch (err) {
      wfDocsMappingList.innerHTML = '<div class="wf-rem-empty">Could not load this template\'s placeholders.</div>';
    }
  }
  if (wfDocsTpl) wfDocsTpl.addEventListener('change', loadWfDocsMapping);
  if (wfDocsMappingSaveBtn) {
    wfDocsMappingSaveBtn.addEventListener('click', async () => {
      const key = wfDocsTpl.value;
      const mapping = {};
      wfDocsMappingList.querySelectorAll('[data-placeholder]').forEach((card) => {
        const placeholder = card.dataset.placeholder;
        const source = card.querySelector('[data-role="source"]').value;
        const entry = { source };
        if (source === 'hr_column') entry.column = card.querySelector('[data-role="column"]').value;
        else if (source === 'derived') entry.rule = card.querySelector('[data-role="rule"]').value;
        else if (source === 'company_field') entry.field = card.querySelector('[data-role="field"]').value;
        else if (source === 'fixed') entry.value = card.querySelector('[data-role="value"]').value;
        mapping[placeholder] = entry;
      });
      await runButtonAction(wfDocsMappingSaveBtn, () => postJsonOrThrow('/api/workforce/hr-assistant/letter-templates/' + encodeURIComponent(key) + '/fields', { mapping }), () => {
        showActionToast('Field mapping saved');
      }, { resetAfterSuccess: true });
    });
  }
  function openWorkflowCreate(w) {
    wfResetButtonState(wfSaveBtn); wfResetButtonState(wfTestBtn); wfResetButtonState(wfAskBtn); wfResetButtonState(wfSheetLoadBtn);
    // PERF FIX (2026-11), direct instruction - this used to await 3
    // sequential fetches (employees, Drive templates, field mapping)
    // before setPanelView ever ran, so the page sat on the old screen for
    // the whole chain every single open - the worst offender of the 4
    // slow-open paths reported. setPanelView now fires synchronously,
    // right after a cheap, local wfResetForm() clears any stale data left
    // over from a previous open (so the page shows a clean/skeleton state
    // instantly, never someone else's old workflow) - the real async
    // chain below (unchanged in content or order - same dropdown-value-
    // before-options-exist ordering constraint the old comments already
    // documented) now runs AFTER the page is visible, filling the form in
    // (via wfPopulateForm(w) for an edit) once each step lands.
    wfResetForm();
    // LIVE BUG FIX (2026-11), direct instruction - re-derive the Load
    // button's own tick/disabled state (the box is empty right after this
    // wfResetForm(), whether this is a fresh Create or the first instant
    // of an Edit - wfPopulateForm fills the real saved link in later,
    // inside the async chain below, where it gets synced again).
    wfSyncSheetLoadBtnState();
    if (wfSubjErr) wfSubjErr.classList.add('hidden');
    if (wfAskErr) wfAskErr.classList.add('hidden');
    if (!wfAskExamples.dataset.wired) { wfAskExamples.innerHTML = WF_EXAMPLES.map((x, i) => '<button type="button" data-ex="' + i + '">' + escapeHtml(x) + '</button>').join(''); wfAskExamples.dataset.wired = '1'; }
    if (!wfPlaceholders.dataset.wired) { wfPlaceholders.innerHTML = WF_PLACEHOLDERS.map((p) => '<button type="button" data-p="' + escapeHtml(p) + '">' + escapeHtml(p) + '</button>').join(''); wfPlaceholders.dataset.wired = '1'; }
    if (wfEmpList && !autoEmployeesCache) wfEmpList.innerHTML = '<div class="wf-skeleton-list"><div class="wf-skeleton-row"></div><div class="wf-skeleton-row"></div></div>';
    else renderWfEmpList();
    wfSync();
    setPanelView('workflow');
    (async () => {
      await fetchAutoEmployees();
      renderWfEmpList();
      loadServiceAccountEmailOnce().then((email) => { if (wfSheetShareEmail) wfSheetShareEmail.textContent = email; });
      // Must finish BEFORE wfPopulateForm/wfResetForm below, since they set
      // wfDocsTpl.value - a <select> silently ignores a value with no
      // matching <option> yet, so a saved Drive-template workflow would
      // otherwise re-open showing the wrong (first) template selected.
      await loadWfDocsTemplateOptions();
      if (w) wfPopulateForm(w); else wfResetForm();
      wfSyncSheetLoadBtnState();
      wfSync();
      // Drive-template field mapping, same reasoning as loadWfDocsTemplateOptions's
      // own comment - must run AFTER wfDocsTpl.value is actually set above.
      await loadWfDocsMapping();
    })();
  }
  function renderWfRecCols() {
    if (!wfRecCol) return;
    const opts = (wfPlan && wfPlan.source === 'sheet')
      ? [['self', 'This row (Email / Phone column)']].concat((wfPlan.sheetColumns || []).filter((c) => !/^(email|phone|e-?mail|contact|mobile)/i.test(c) && !/date/i.test(c)).map((c) => [c, c]))
      : AUTO_EMP_PERSON_COLS;
    // PHASE 4 (2026-11) - "Each Company's Accounts Team (Company details)",
    // text only (no icon, per direct instruction) - appended to
    // WORKFLOW'S OWN copy of this option list only. Deliberately never
    // added to AUTO_EMP_PERSON_COLS itself, which Automated Tasks' own
    // identical-LOOKING dropdown (renderAutoRecCols, same file) also
    // reads from - that feature has no such option today and must never
    // gain one as a side effect of this change.
    const withAccountsTeam = opts.concat([['companyAccountsTeam', "Each Company's Accounts Team (Company details)"]]);
    const prevVal = wfRecCol.value;
    wfRecCol.innerHTML = withAccountsTeam.map(([v, l]) => '<option value="' + escapeHtml(v) + '">' + escapeHtml(l) + '</option>').join('');
    if (withAccountsTeam.some(([v]) => v === prevVal)) wfRecCol.value = prevVal;
  }
  // PHASE 4 (2026-11) - "Only rows where"/"After sending, update" column
  // dropdowns - populated from the ALREADY-loaded sheet's real headers,
  // the SAME mechanism (wfPlan.sheetColumns) renderWfCols/renderWfRecCols
  // already use for their own Field-mapping-style column dropdowns. Empty
  // (just the one placeholder option) whenever no sheet is loaded.
  function renderWfSheetOptionCols() {
    const cols = (wfPlan && wfPlan.source === 'sheet') ? (wfPlan.sheetColumns || []) : [];
    if (wfOnlyWhereCol) {
      const cur = wfOnlyWhereCol.value;
      wfOnlyWhereCol.innerHTML = '<option value="">— all rows —</option>' + cols.map((c) => '<option value="' + escapeHtml(c) + '">' + escapeHtml(c) + '</option>').join('');
      if (cols.includes(cur)) wfOnlyWhereCol.value = cur;
    }
    if (wfAfterSendCol) {
      const cur2 = wfAfterSendCol.value;
      wfAfterSendCol.innerHTML = '<option value="">— don\'t update —</option>' + cols.map((c) => '<option value="' + escapeHtml(c) + '">' + escapeHtml(c) + '</option>').join('');
      if (cols.includes(cur2)) wfAfterSendCol.value = cur2;
    }
  }
  function renderWfEmpList() {
    if (!wfEmpList || !autoEmployeesCache) return;
    const q = (wfEmpSearch && wfEmpSearch.value || '').toLowerCase();
    const filtered = autoEmployeesCache.filter((e) => (e.name + ' ' + e.employeeId + ' ' + e.department).toLowerCase().includes(q));
    wfEmpList.innerHTML = filtered.map((e) =>
      '<label class="wf-auto-emp"><input type="checkbox" data-no="' + escapeHtml(e.employeeId) + '" ' + (wfSelected.has(e.employeeId) ? 'checked' : '') + ' />' +
      '<div style="flex:1"><div style="font-weight:700">' + escapeHtml(e.name) + '</div><small>' + escapeHtml(e.department || '') + ' · ' + escapeHtml(e.email || 'no email') + ' · ' + escapeHtml(e.contactNumber || 'no phone') + '</small></div></label>'
    ).join('');
    if (wfSelCount) wfSelCount.textContent = wfSelected.size + ' selected';
  }
  if (wfEmpList) wfEmpList.addEventListener('change', (e) => { const no = e.target.dataset.no; if (!no) return; e.target.checked ? wfSelected.add(no) : wfSelected.delete(no); renderWfEmpList(); wfSync(); });
  if (wfEmpSearch) wfEmpSearch.addEventListener('input', renderWfEmpList);
  if (wfSelAllBtn) wfSelAllBtn.addEventListener('click', () => { (autoEmployeesCache || []).forEach((e) => wfSelected.add(e.employeeId)); renderWfEmpList(); wfSync(); });
  if (wfSelClearBtn) wfSelClearBtn.addEventListener('click', () => { wfSelected.clear(); renderWfEmpList(); wfSync(); });

  function renderWfCols() {
    if (!wfCols) return;
    const avail = (wfPlan && wfPlan.source === 'sheet') ? (wfPlan.sheetColumns || []) : AUTO_EMP_COLUMNS;
    wfCols.innerHTML = avail.map((h) => '<button type="button" class="' + (wfTableCols.includes(h) ? 'on' : '') + '" data-c="' + escapeHtml(h) + '">' + (wfTableCols.includes(h) ? '✓ ' : '+ ') + escapeHtml(h) + '</button>').join('');
    if (wfColOrder) wfColOrder.textContent = wfTableCols.length ? 'Order: ' + wfTableCols.join(' | ') : 'Pick at least one column.';
  }
  if (wfCols) wfCols.addEventListener('click', (e) => {
    const b = e.target.closest('[data-c]'); if (!b) return;
    const c = b.dataset.c;
    wfTableCols = wfTableCols.includes(c) ? wfTableCols.filter((x) => x !== c) : [...wfTableCols, c];
    if (wfPlan && wfPlan.source === 'sheet') wfPlan.sheetUseAllColumns = false;
    renderWfCols(); wfSync();
  });
  let wfLastActiveField = wfBody;
  if (wfMailSubj) wfMailSubj.addEventListener('focus', () => { wfLastActiveField = wfMailSubj; });
  if (wfBody) wfBody.addEventListener('focus', () => { wfLastActiveField = wfBody; });
  if (wfPlaceholders) wfPlaceholders.addEventListener('click', (e) => {
    const b = e.target.closest('[data-p]'); if (!b) return;
    const subjectVisible = wfMailSubjWrap && !wfMailSubjWrap.classList.contains('hidden');
    const field = (wfLastActiveField === wfMailSubj && subjectVisible) ? wfMailSubj : wfBody;
    if (!field) return;
    const st = field.selectionStart ?? field.value.length, en = field.selectionEnd ?? st;
    field.value = field.value.slice(0, st) + b.dataset.p + field.value.slice(en);
    field.focus(); const caret = st + b.dataset.p.length; field.setSelectionRange(caret, caret);
    wfLastActiveField = field; wfSync();
  });

  [wfGroupSeg, wfRecSeg, wfMedSeg, wfRepSeg, wfPlaceSeg].forEach((seg) => {
    if (!seg) return;
    // Task 12 (2026-11) - see Automated Tasks' own identical comment.
    // Task 19 (2026-11) - !b.dataset.v also guards against wfAttachDropdown's
    // own PDF/Excel buttons (data-fmt, not data-v) nested inside wfPlaceSeg.
    // PHASE 5.1 (2026-11) - switching the mediator must re-render the rule
    // cards live (never just on initial load) so the WA-disabled
    // attachment options/hints above react immediately.
    seg.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b || !b.dataset.v) return; wfSetSeg(seg, b.dataset.v); if (seg === wfRepSeg) wfScheduleExtra = { monthDays: null, lastDayOfMonth: false }; if (seg === wfMedSeg) renderWfRules(); wfSync(); if (wfPlan) renderWfUnderstanding(); });
  });
  if (wfAttachBtn) {
    wfAttachBtn.addEventListener('click', () => {
      if (wfAttachDropdown) wfAttachDropdown.classList.toggle('hidden');
    });
  }
  if (wfAttachDropdown) {
    wfAttachDropdown.addEventListener('click', (e) => {
      e.stopPropagation(); // never let this also reach wfPlaceSeg's own delegated segment-select listener above
      const b = e.target.closest('[data-fmt]');
      if (!b) return;
      wfSetAttachFormat(b.dataset.fmt);
      closeWfAttachDropdown();
      wfSync();
      if (wfPlan) renderWfUnderstanding();
    });
  }
  document.addEventListener('click', (e) => {
    if (wfAttachDropdown && !wfAttachDropdown.classList.contains('hidden') &&
      !wfAttachDropdown.contains(e.target) && !wfAttachBtn.contains(e.target)) {
      closeWfAttachDropdown();
    }
  });
  if (wfWeekdaysSeg) wfWeekdaysSeg.addEventListener('click', (e) => { const b = e.target.closest('button[data-v]'); if (!b) return; b.classList.toggle('on'); wfSync(); if (wfPlan) renderWfUnderstanding(); });
  if (wfCustomUnit) wfCustomUnit.addEventListener('change', () => { wfScheduleExtra = { monthDays: null, lastDayOfMonth: false }; wfSync(); if (wfPlan) renderWfUnderstanding(); });
  if (wfDate) wfDate.addEventListener('input', () => { wfScheduleExtra = { monthDays: null, lastDayOfMonth: false }; });
  if (wfEvery) wfEvery.addEventListener('input', () => { wfScheduleExtra = { monthDays: null, lastDayOfMonth: false }; });
  if (wfRecCol) wfRecCol.addEventListener('change', () => { wfSync(); if (wfPlan) renderWfUnderstanding(); });
  if (wfTableToggle) wfTableToggle.addEventListener('change', wfSync);
  if (wfAlsoOn) wfAlsoOn.addEventListener('change', wfSync);
  if (wfDocsOn) wfDocsOn.addEventListener('change', wfSync);
  [wfSubject, wfMailSubj, wfBody, wfAlsoSubj, wfAlsoBody, wfFuDays, wfFuMax, wfFuBody, wfDate, wfTime, wfEvery, wfOnlyWhereVal, wfAfterSendVal].forEach((el) => { if (el) el.addEventListener('input', wfSync); });
  if (document.getElementById('wfCcInput')) document.getElementById('wfCcInput').addEventListener('input', wfSync);
  if (document.getElementById('wfCcChipInput')) document.getElementById('wfCcChipInput').addEventListener('click', () => setTimeout(wfSync, 0));
  if (document.getElementById('wfAlsoToInput')) document.getElementById('wfAlsoToInput').addEventListener('input', wfSync);
  if (document.getElementById('wfAlsoToChipInput')) document.getElementById('wfAlsoToChipInput').addEventListener('click', () => setTimeout(wfSync, 0));
  // PHASE 4 (2026-11) - "Sheet options" + "Outside emails" wiring.
  if (wfOnlyWhereCol) wfOnlyWhereCol.addEventListener('change', wfSync);
  if (wfAfterSendCol) wfAfterSendCol.addEventListener('change', wfSync);
  if (wfAfterSendDate) wfAfterSendDate.addEventListener('change', wfSync);
  if (document.getElementById('wfOutsideInput')) document.getElementById('wfOutsideInput').addEventListener('input', wfSync);
  if (document.getElementById('wfOutsideChipInput')) document.getElementById('wfOutsideChipInput').addEventListener('click', () => setTimeout(wfSync, 0));

  function wfReadForm() {
    return {
      subject: (wfSubject && wfSubject.value || '').trim(),
      source: wfPlan ? wfPlan.source : 'master',
      group: wfSegVal(wfGroupSeg) || 'each',
      rec: wfSegVal(wfRecSeg) || 'column',
      recCol: wfRecCol ? wfRecCol.value : null,
      mediator: wfSegVal(wfMedSeg) || 'mail',
      mailSubject: wfMailSubj ? wfMailSubj.value : '',
      body: wfBody ? wfBody.value : '',
      table: wfTableToggle ? wfTableToggle.checked : false,
      tablePlacement: wfSegVal(wfPlaceSeg) || 'body',
      attachmentFormat: wfAttachFormatVal(),
      date: wfDate ? wfDate.value : '',
      time: wfTime ? wfTime.value : '10:00',
      repeat: wfSegVal(wfRepSeg) || 'monthly',
      every: wfEvery ? Number(wfEvery.value) || 1 : 2,
      unit: wfCustomUnit ? wfCustomUnit.value : 'months',
      weekdays: getWeekdaySegValues(wfWeekdaysSeg),
      monthDays: wfScheduleExtra.monthDays,
      lastDayOfMonth: wfScheduleExtra.lastDayOfMonth,
      // PHASE 3 (2026-11) - off by default, today's behaviour unchanged.
      skipToNextWorkingDay: Boolean(wfSkipToNextWorkingDay && wfSkipToNextWorkingDay.checked),
      fuWorkingDaysOnly: Boolean(wfFuWorkingDaysOnly && wfFuWorkingDaysOnly.checked),
      fuFixedTimeOfDay: (wfFuFixedTimeOn && wfFuFixedTimeOn.checked && wfFuFixedTime) ? wfFuFixedTime.value : null,
      fuMentionMissing: Boolean(wfFuMentionMissing && wfFuMentionMissing.checked),
      cc: wfCcField.getChips().join(', ')
    };
  }
  function wfBuildPlanFromForm(f) {
    const base = wfPlan || { source: 'master', conds: [], match: 'all', sheetUrl: null, sheetId: null, sheetColumns: null };
    return Object.assign({}, base, {
      group: f.group, rec: f.rec, recCol: f.recCol, selectedEmployeeIds: Array.from(wfSelected),
      mediator: f.mediator, mailSubject: f.mailSubject, body: f.body, cc: f.cc || null,
      table: f.table, tableColumns: [...wfTableCols], tablePlacement: f.mediator === 'wa' ? 'body' : f.tablePlacement, attachmentFormat: f.attachmentFormat,
      also: {
        on: Boolean(wfAlsoOn && wfAlsoOn.checked), to: wfAlsoToField.getChips(),
        subject: wfAlsoSubj ? wfAlsoSubj.value : '', body: wfAlsoBody ? wfAlsoBody.value : '',
        table: Boolean(wfAlsoTable && wfAlsoTable.checked), docs: Boolean(wfAlsoDocs && wfAlsoDocs.checked)
      },
      docs: { on: Boolean(wfDocsOn && wfDocsOn.checked), template: wfDocsTpl ? wfDocsTpl.value : '', attachTo: wfDocsWhere ? wfDocsWhere.value : 'also' },
      followUp: {
        days: Number(wfFuDays && wfFuDays.value) || 2, max: Number(wfFuMax && wfFuMax.value) || 2, body: wfFuBody ? wfFuBody.value : '',
        // PHASE 3 (2026-11) - "Smarter follow-ups", off/empty by default.
        workingDaysOnly: f.fuWorkingDaysOnly, fixedTimeOfDay: f.fuFixedTimeOfDay, mentionMissing: f.fuMentionMissing
      },
      // PHASE 4 (2026-11) - "Sheet options", all off/empty by default
      // (null/null/null) = today's exact single-sheet, no-filter, no-
      // write-back behaviour, matching workflowService.js's own
      // documented plan.sheetOptions shape.
      sheetOptions: {
        // TASK 8 (2026-11) - no UI left to set/change this (see
        // wfLoadedSecondSheet's own comment) - passed through exactly as
        // loaded, never re-derived from DOM elements that no longer exist.
        secondSheet: wfLoadedSecondSheet || null,
        onlyWhere: (wfOnlyWhereCol && wfOnlyWhereCol.value) ? { column: wfOnlyWhereCol.value, value: wfOnlyWhereVal ? wfOnlyWhereVal.value : '' } : null,
        afterSend: (wfAfterSendCol && wfAfterSendCol.value) ? { column: wfAfterSendCol.value, value: wfAfterSendVal ? wfAfterSendVal.value : '', alsoWriteDate: Boolean(wfAfterSendDate && wfAfterSendDate.checked) } : null
      },
      // PHASE 4 (2026-11) - "Outside emails" (Selected people only) -
      // saved regardless of the CURRENT mode (so switching back and
      // forth never loses the chips), but the engine only ever reads
      // this in the "Selected people" branch (see workflowService.js's
      // own comment on this exact point).
      outsideEmails: wfOutsideField.getChips(),
      // PHASE 6 (2026-11) - hard 2-level cap for "Next stage", stripped
      // here too (client-side) as well as server-side
      // (workflowService.sanitizeWorkflowRules) - a sub-rule's own
      // nextStageOn/sub, if somehow present, is never sent at all.
      rules: JSON.parse(JSON.stringify(wfRules)).map((r) => {
        if (Array.isArray(r.sub)) r.sub = r.sub.map((sr) => { delete sr.nextStageOn; delete sr.sub; return sr; });
        return r;
      })
    });
  }
  function wfSync() {
    const f = wfReadForm();
    if (wfSubjCount) wfSubjCount.textContent = f.subject.length;
    const isNone = wfPlan && wfPlan.source === 'none';
    if (wfGroupCard) wfGroupCard.classList.toggle('hidden', Boolean(isNone));
    const colBtn = wfRecSeg && wfRecSeg.querySelector('[data-v="column"]');
    if (colBtn) colBtn.classList.toggle('hidden', Boolean(isNone));
    if (wfRecColWrap) wfRecColWrap.classList.toggle('hidden', f.rec !== 'column');
    if (wfSelWrap) wfSelWrap.classList.toggle('hidden', f.rec !== 'selected');
    if (wfRecHint) wfRecHint.textContent = f.rec === 'column' ? 'Each matching row goes only to the person in that column. Every message holds only that one row.' : '';
    if (wfMailSubjWrap) wfMailSubjWrap.classList.toggle('hidden', f.mediator !== 'mail');
    if (wfTableWrap) wfTableWrap.classList.toggle('hidden', !f.table);
    // Task 19 (2026-11) - same WhatsApp-blocks-PDF note/reset as the
    // Automated Task page's own autoSync (the gateway has no send-media
    // capability today) - a table there can only ever go in the body.
    const wfPdfBtn = wfPlaceSeg && wfPlaceSeg.querySelector('[data-v="pdf"]');
    if (wfPdfBtn) wfPdfBtn.disabled = f.mediator === 'wa';
    if (wfPdfWaNote) wfPdfWaNote.textContent = f.mediator === 'wa' ? "The WhatsApp gateway doesn't support file attachments yet - the table will go in the message body instead." : '';
    if (f.mediator === 'wa' && wfSegVal(wfPlaceSeg) === 'pdf') wfSetSeg(wfPlaceSeg, 'body');
    // PHASE 5.1 (2026-11) - live, impossible-to-miss banner near the
    // mediator toggle whenever a WA-mediated workflow already has one of
    // the 3 attachment-only options set (a saved WA workflow opened for
    // edit, or a Mail workflow switched to WA after already having one
    // set) - recomputed every wfSync(), so it reacts the instant the
    // owner flips the mediator, never just on initial load. Warning only
    // - never strips/blocks anything, the owner can still save this way.
    if (wfMedWaAttachWarn) {
      const waAttachIssues = wfMediatorAttachmentIssues(f.mediator, wfRules);
      wfMedWaAttachWarn.classList.toggle('hidden', !waAttachIssues.length);
      if (waAttachIssues.length) {
        const optionNames = Array.from(new Set(waAttachIssues.map((x) => x.option)));
        wfMedWaAttachWarn.textContent = '⚠ WhatsApp doesn\'t support attachments yet - "' + optionNames.join('", "') + '" won\'t work until this is Mail.';
      }
    }
    if (wfAlsoWrap) wfAlsoWrap.classList.toggle('hidden', !(wfAlsoOn && wfAlsoOn.checked));
    if (wfDocsWrap) wfDocsWrap.classList.toggle('hidden', !(wfDocsOn && wfDocsOn.checked));
    const day = f.date ? new Date(f.date + 'T00:00:00Z').getUTCDate() : null;
    if (wfCustomWrap) wfCustomWrap.classList.toggle('hidden', f.repeat !== 'custom');
    const wfShowWeekdays = f.repeat === 'weekly' || (f.repeat === 'custom' && f.unit === 'weeks');
    if (wfWeekdaysSeg) { wfWeekdaysSeg.classList.toggle('hidden', !wfShowWeekdays); if (wfShowWeekdays) renderWeekdaySeg(wfWeekdaysSeg, f.weekdays); }
    if (wfRepRule) wfRepRule.textContent = (f.repeat === 'monthly' && day > 28) ? ('Months without day ' + day + ' run on their last day.') : (f.repeat === 'weekly' && !f.weekdays.length ? 'Pick at least one day of the week.' : '');
    // PHASE 3 (2026-11) - "Send at a fixed time" reveals its own time field, same checkbox-reveals-wrap convention as Also-send/Documents above.
    if (wfFuFixedTimeWrap) wfFuFixedTimeWrap.classList.toggle('hidden', !(wfFuFixedTimeOn && wfFuFixedTimeOn.checked));
    clearTimeout(wfSyncTimer);
    wfSyncTimer = setTimeout(wfRefreshSummary, 250);
  }
  async function wfRefreshSummary() {
    if (!wfSummary || !wfPlan) return;
    const f = wfReadForm();
    const plan = wfBuildPlanFromForm(f);
    const schedule = { date: f.date, time: f.time, repeat: f.repeat, every: f.every, unit: f.unit, weekdays: f.weekdays, monthDays: f.monthDays, lastDayOfMonth: f.lastDayOfMonth, skipToNextWorkingDay: f.skipToNextWorkingDay };
    try {
      const resp = await fetch('/api/workforce/hr-assistant/workflows/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plan, excludedKeys: Array.from(wfExcluded), schedule }) });
      const data = await resp.json();
      wfLastPreview = data;
      // PHASE 3 (2026-11) - Schedule's own "Next run:" live preview, built
      // from the SAME real /preview response the Summary panel already
      // uses (never a second, client-side-guessed computation) - shows
      // the moved-from date only when the flag actually moved something.
      if (wfScheduleNextRun) {
        if (!data.nextRunAt) { wfScheduleNextRun.textContent = ''; }
        else {
          const moved = data.rawNextRunAt && data.rawNextRunAt !== data.nextRunAt;
          wfScheduleNextRun.innerHTML = 'Next run: <b>' + escapeHtml(wfWhen(data.nextRunAt)) + '</b>' +
            (moved ? ' <span class="wf-nf-moved">(Sunday/holiday → moved from ' + escapeHtml(wfWhen(data.rawNextRunAt)) + ')</span>' : '');
        }
      }
      // "Smarter follow-ups" live example - a REAL computation from the
      // CURRENT follow-up settings/today's date/the real holiday list
      // (workflowService.buildFollowUpLiveExample), never a static string.
      if (wfFuLiveExample) {
        const steps = data.followUpExample || [];
        const fmtStep = (s) => {
          if (s.kind === 'first') return 'First mail ' + wfDateOnly(s.date);
          if (s.kind === 'followup') return 'Follow-up ' + s.n + ': ' + wfDateOnly(s.date) + (s.time ? ' · ' + s.time : '');
          return 'No reply by ' + wfDateOnly(s.date) + ' → Action-needed card';
        };
        wfFuLiveExample.innerHTML = steps.length ? '<b>Live example:</b> ' + steps.map(fmtStep).join(' → ') : '';
      }
      // PHASE 4 (2026-11) - "companyAccountsTeam", short label for the
      // Summary line, same RECCOL_SHORT map as every other recCol value.
      const RECCOL_SHORT = { reportingDoer: 'HOD', reportingManager: 'Manager', self: 'the employee', companyAccountsTeam: "each company's Accounts Team" };
      const recTxt = f.rec === 'column' ? 'the person in "' + (RECCOL_SHORT[f.recCol] || f.recCol || '') + '"' : wfSelected.size + ' selected';
      if (data.blocked) {
        wfSummary.innerHTML = '<div class="wf-auto-summary-title">Summary</div><div class="wf-auto-summary-line" style="color:var(--wi-red-700);font-weight:800;white-space:normal">⚠ Can\'t run right now: ' + escapeHtml(data.blocked.reason) + '</div>';
      } else {
        // PHASE 4 (2026-11), owner's own instruction ("if trivial, extend
        // Summary now") - one line each, only when actually used; the
        // AI-driven fill-from-text / Preview sheet's own rendering of
        // these stays Phase 7's job.
        const outsideCount = wfOutsideField.getChips().length;
        wfSummary.innerHTML = '<div class="wf-auto-summary-title">Summary</div>' +
          '<div class="wf-auto-summary-line">' + (wfConfirmed ? '✓ Plan confirmed' : '⚠ Ask SUBH and confirm the plan first') + '</div>' +
          '<div class="wf-auto-summary-line">' + (f.mediator === 'mail' ? '✉️ Mail' : '💬 WhatsApp') + ' → ' + escapeHtml(recTxt) + (f.cc ? ' (+ CC)' : '') + '</div>' +
          (data.alsoMessage ? '<div class="wf-auto-summary-line">+ 1 mail → ' + escapeHtml(data.alsoMessage.to) + '</div>' : '') +
          (f.rec === 'selected' && outsideCount ? '<div class="wf-auto-summary-line">+ ' + outsideCount + ' outside email(s)</div>' : '') +
          (plan.sheetOptions && plan.sheetOptions.secondSheet ? '<div class="wf-auto-summary-line">📑 Also reads a second sheet/tab</div>' : '') +
          (plan.sheetOptions && plan.sheetOptions.onlyWhere && plan.sheetOptions.onlyWhere.column ? '<div class="wf-auto-summary-line">🔎 Only rows where ' + escapeHtml(plan.sheetOptions.onlyWhere.column) + ' = ' + escapeHtml(plan.sheetOptions.onlyWhere.value || '') + '</div>' : '') +
          (plan.sheetOptions && plan.sheetOptions.afterSend && plan.sheetOptions.afterSend.column ? '<div class="wf-auto-summary-line">✅ After sending, updates ' + escapeHtml(plan.sheetOptions.afterSend.column) + '</div>' : '') +
          '<div class="wf-auto-summary-line">🔁 Follow up every ' + (wfFuDays ? wfFuDays.value : 2) + ' day(s), up to ' + (wfFuMax ? wfFuMax.value : 2) + ' time(s)' + wfSmartFollowUpSummarySuffix(f) + '</div>' +
          (f.skipToNextWorkingDay ? '<div class="wf-auto-summary-line">📅 Runs on the next working day if it falls on a Sunday/holiday</div>' : '') +
          '<div class="wf-auto-summary-line">🤖 ' + wfRules.length + ' reply rule(s)</div>' +
          // PHASE 5 (2026-11), owner's own "if trivial, extend Summary"
          // judgment call (same convention as Phase 4 above) - one line
          // each, only when actually used by at least one rule.
          (wfRules.some((r) => parseWfDetailFieldNames(r.detailFields).length) ? '<div class="wf-auto-summary-line">🔎 reads: ' + escapeHtml(Array.from(new Set(wfRules.flatMap((r) => parseWfDetailFieldNames(r.detailFields)))).join(', ')) + '</div>' : '') +
          (wfRules.some((r) => r.then === WF_THEN_WAIT_FOR_ATTACHMENTS) ? '<div class="wf-auto-summary-line">📎 at least one rule will wait for attachments</div>' : '') +
          (wfRules.some((r) => r.alsoDo && ((r.alsoDo.driveUpload && r.alsoDo.driveUpload.on) || (r.alsoDo.sheetUpdate && r.alsoDo.sheetUpdate.on))) ? '<div class="wf-auto-summary-line">✅ also save to Drive &amp; update the sheet</div>' : '') +
          // PHASE 6 (2026-11), same "if trivial, extend Summary" judgment call.
          (wfRules.some((r) => r.nextStageOn && (r.sub || []).length) ? '<div class="wf-auto-summary-line">🔁 at least one rule opens a "Next stage" for their reply</div>' : '') +
          '<div class="wf-auto-summary-line">' + describeScheduleRule(f) + ' · next run <b>' + escapeHtml(data.nextRunAt ? wfWhen(data.nextRunAt) : '—') + '</b></div>' +
          '<div class="wf-auto-summary-line">Next run would send <b>' + ((data.sent || []).length) + '</b> first message(s).</div>';
      }
      renderWfUnderstanding();
    } catch (err) { /* summary is best-effort - never blocks the form */ }
  }
  ['wfFuDays', 'wfFuMax', 'wfDocsTpl', 'wfDocsWhere', 'wfSkipToNextWorkingDay', 'wfFuWorkingDaysOnly', 'wfFuFixedTimeOn', 'wfFuFixedTime', 'wfFuMentionMissing'].forEach((id) => { const el = document.getElementById(id); if (el) el.addEventListener('change', wfSync); });

  // ---------- Rules (Section 8) ----------
  // PHASE 5 (2026-11) - "attachmentsFromReply" appended to the real
  // Drive-template list (never a permanent entry in wfTemplateOptionsList
  // itself, which is also the Section 6 "Template" dropdown's own live
  // list and must stay template-keys-only).
  const WF_SEND_DOCUMENT_ATTACHMENTS_FROM_REPLY = 'attachmentsFromReply';
  const WF_THEN_WAIT_FOR_ATTACHMENTS = 'waitForAttachments';
  // PHASE 5.1 (2026-11), direct instruction - "WhatsApp mediator: don't
  // leave rules that can never finish." A WhatsApp reply's own attachments
  // never reach this engine (handleIncomingMedia routes WA media to a
  // completely separate flow, workflowService.js never sees it - a
  // WA-mediated rule using one of these 3 options would just wait
  // forever). The actual warning-trigger logic lives in the ONE shared
  // helper, public/wfMediatorGuard.js (window.wfMediatorGuard), loaded
  // before this file (see workforce.html) specifically so the SAME
  // function backs both this UI (disabling the controls live in
  // wfRenderRuleFields below, the live banner in wfSync, and the Save/
  // Preview warnings on wfSaveBtn/wfPreviewBtn) and a Node-side
  // deterministic test with zero browser involved
  // (scripts/check-workflow-v2-wa-mediator-guard.js) - never duplicated
  // logic. Mail-mediated workflows never call this with mediator !== 'wa',
  // so this is a WA-only additive guard, zero behaviour change for Mail.
  const WF_MEDIATOR_ATTACH_HINT = (window.wfMediatorGuard && window.wfMediatorGuard.HINT) || 'Mail only for now';
  function wfMediatorAttachmentIssues(mediator, rules) {
    return window.wfMediatorGuard ? window.wfMediatorGuard.mediatorAttachmentIssues(mediator, rules) : [];
  }
  // PHASE 6 (2026-11) - shared rule-editor render/read/validate helper,
  // reused a SECOND time for `.sub[]` ("Next stage" -> nested rules for
  // their reply) rather than duplicated: `subIndex` is null/undefined for
  // a top-level rule, or the sub-rule's own index within its parent's
  // `.sub[]` when nested. Every field attribute carries BOTH `data-r`
  // (the TOP-level rule index, same meaning as before this phase) and,
  // when nested, `data-sub` (the sub-rule index) - the change/input
  // listeners below resolve the right object from these two together
  // (wfResolveRule). A nested rule gets the FULL rule-editor surface
  // Phase 5/5.1 already built (detailFields/sendTo/sendDocument/then/
  // alsoDo, same WA-mediator guard) MINUS `nextStageOn`/`sub` themselves
  // (the hard 2-level cap - the "Next stage" box below is only ever
  // rendered when `subIndex == null`) PLUS one extra "To" option only a
  // nested rule gets ("Reply in the original mail thread").
  function wfRenderRuleFields(r, i, subIndex, label) {
    const nested = subIndex != null;
    const attr = (k) => 'data-r="' + i + '" data-k="' + k + '"' + (nested ? ' data-sub="' + subIndex + '"' : '');
    const isWaMediator = wfSegVal(wfMedSeg) === 'wa';
    const alsoDo = r.alsoDo || {};
    const driveUpload = alsoDo.driveUpload || {};
    const sheetUpdate = alsoDo.sheetUpdate || {};
    // "Update the sheet" is ONE text field in the UI ("e.g. Status =
    // Done", matching the approved design reference exactly) - parsed
    // into the stored {column, value} shape on every input (see the
    // 'alsoSheetUpdateText' input handler below); re-render it from
    // those same two fields so a reload/edit shows the identical text.
    const sheetUpdateText = sheetUpdate.column ? (sheetUpdate.column + (sheetUpdate.value ? ' = ' + sheetUpdate.value : ' =')) : '';
    const sendToLabels = nested ? WF_SEND_TO_LABELS_NESTED : WF_SEND_TO_LABELS;
    const rmBtn = nested ? '<button type="button" class="wf-auto-cond-rm" data-rmsub="' + i + '.' + subIndex + '" aria-label="Remove rule">×</button>' : '<button type="button" class="wf-auto-cond-rm" data-rmrule="' + i + '" aria-label="Remove rule">×</button>';
    return '<div class="wf-auto-rule-card' + (nested ? ' nested' : '') + '"><div class="wf-auto-rule-head"><span>' + escapeHtml(label || ('Rule ' + (i + 1))) + '</span>' + rmBtn + '</div>' +
      '<label class="wf-rem-field">If the reply means<input type="text" ' + attr('when') + ' value="' + escapeHtml(r.when || '') + '" placeholder="e.g. Approved / confirmed" autocomplete="off"></label>' +
      // PHASE 5 (2026-11) - "Details — take from the reply" (owner's own
      // approved design reference wording/placement) - a single comma-
      // separated field-names text input (rule.detailFields), matching
      // the design sample's own `take` field exactly; parsed into a clean
      // array only where the engine needs it
      // (workflowService.parseDetailFieldNames). Reuses the Phase 3
      // .wf-nf-box/.wf-nf-title/.wf-nf-badge green-box classes, never new
      // CSS.
      '<div class="wf-nf-box"><div class="wf-nf-title">🔎 Details — take from the reply</div>' +
      '<input type="text" ' + attr('detailFields') + ' value="' + escapeHtml(r.detailFields || '') + '" placeholder="e.g. amount, reference no., date" autocomplete="off" style="margin-top:8px;width:100%;box-sizing:border-box">' +
      '<div class="wf-auto-hint">SUBH reads them from the reply → use as {Amount}, {Reference}, {Date}… in the next messages.</div></div>' +
      '<label class="wf-auto-check"><input type="checkbox" ' + attr('askDetail_on') + ' ' + (r.askDetail ? 'checked' : '') + '> First ask for a missing detail</label>' +
      (r.askDetail ? (
        // PHASE 5 (2026-11) - owner's own wording: "now asks only if the
        // detail isn't already in the reply" - this is the EXISTING
        // behaviour (classify_workflow_reply already tries to extract the
        // same answer in the same breath, workflowService.js's
        // processWorkflowReply), just called out here so it's visible in
        // the UI next to the checkbox it describes.
        '<div class="wf-auto-hint" style="color:var(--wi-green-700);font-weight:700">Now asks only if the detail isn\'t already in the reply.</div>' +
        '<div class="wf-rem-field-row"><label class="wf-rem-field">Detail<input type="text" ' + attr('askDetail') + ' value="' + escapeHtml(r.askDetail || '') + '" placeholder="e.g. number of months" autocomplete="off"></label>' +
        '<label class="wf-rem-field">Follow up after (days)<input type="number" min="1" ' + attr('askFollowUpDays') + ' value="' + (r.askFollowUpDays || '') + '" placeholder="default"></label></div>' +
        '<label class="wf-rem-field">SUBH asks<textarea ' + attr('askQuestion') + ' class="wf-auto-body" style="min-height:70px" autocomplete="off">' + escapeHtml(r.askQuestion || '') + '</textarea></label>' +
        // PHASE 3 (2026-11) - "Same options apply to a rule's own Follow
        // up after (days)" (owner's own wording) - mirrors the plan-level
        // "Smarter follow-ups" box's 3 options for THIS rule's own
        // cadence; unset (the default for every rule) falls back to the
        // plan-level setting (effectiveFollowUpSettings in workflowService.js).
        '<div class="wf-rem-field-row" style="margin-top:4px">' +
        '<label class="wf-auto-check"><input type="checkbox" ' + attr('askFollowUpWorkingDaysOnly') + ' ' + (r.askFollowUpWorkingDaysOnly ? 'checked' : '') + '> Working days only</label>' +
        '<label class="wf-auto-check"><input type="checkbox" ' + attr('askFollowUpFixedTimeOn') + ' ' + (r.askFollowUpFixedTimeOfDay ? 'checked' : '') + '> Fixed time</label>' +
        '</div>' +
        (r.askFollowUpFixedTimeOfDay ? '<label class="wf-rem-field">Time<input type="time" ' + attr('askFollowUpFixedTimeOfDay') + ' value="' + escapeHtml(r.askFollowUpFixedTimeOfDay) + '"></label>' : '') +
        '<label class="wf-auto-check"><input type="checkbox" ' + attr('askFollowUpMentionMissing') + ' ' + (r.askFollowUpMentionMissing ? 'checked' : '') + '> Mention what\'s still missing</label>'
      ) : '') +
      '<label class="wf-rem-field">SUBH replies<textarea ' + attr('replyText') + ' class="wf-auto-body" style="min-height:60px" autocomplete="off">' + escapeHtml(r.replyText || '') + '</textarea></label>' +
      '<label class="wf-auto-check"><input type="checkbox" ' + attr('sendTo_on') + ' ' + (r.sendTo ? 'checked' : '') + '> Then send a message to someone</label>' +
      (r.sendTo ? (
        '<label class="wf-rem-field">To<select ' + attr('sendTo') + '>' + Object.keys(sendToLabels).map((v) => '<option value="' + v + '" ' + (r.sendTo === v ? 'selected' : '') + '>' + sendToLabels[v] + '</option>').join('') + '</select></label>' +
        // PHASE 5 (2026-11) - "Any email" reveals a free-typed address
        // field (rule.sendToEmail) - text only, no icon, per owner's note.
        (r.sendTo === 'anyEmail' ? '<label class="wf-rem-field">Email address<input type="email" ' + attr('sendToEmail') + ' value="' + escapeHtml(r.sendToEmail || '') + '" placeholder="name@company.com" autocomplete="off"></label>' : '') +
        '<label class="wf-rem-field">Subject<input type="text" ' + attr('sendSubject') + ' value="' + escapeHtml(r.sendSubject || '') + '" autocomplete="off"></label>' +
        '<label class="wf-rem-field">Body<textarea ' + attr('sendBody') + ' class="wf-auto-body" style="min-height:90px" autocomplete="off">' + escapeHtml(r.sendBody || '') + '</textarea></label>' +
        '<div class="wf-auto-hint">{Reply_Detail} = what they told SUBH (only filled when "ask for a missing detail" above is used). Any name from "Details — take from the reply" above is also usable, e.g. {Amount}.</div>' +
        '<label class="wf-rem-field">Attach a document<select ' + attr('sendDocument') + '><option value="">None</option>' + wfTemplateOptionsList.map((t) => '<option value="' + escapeHtml(t.key) + '" ' + (r.sendDocument === t.key ? 'selected' : '') + '>' + escapeHtml(t.label) + '</option>').join('') + '<option value="' + WF_SEND_DOCUMENT_ATTACHMENTS_FROM_REPLY + '" ' + (r.sendDocument === WF_SEND_DOCUMENT_ATTACHMENTS_FROM_REPLY ? 'selected' : '') + (isWaMediator ? ' disabled' : '') + '>Attachments from the reply (forward)</option></select></label>' +
        (isWaMediator ? '<div class="wf-auto-hint" data-wa-mediator-hint="attachmentsFromReply">' + WF_MEDIATOR_ATTACH_HINT + '</div>' : '') +
        // PHASE 6 (2026-11) - "Next stage" (top-level rules only, matching
        // the owner's own approved design reference's exact placement -
        // right after "Attach a document", before "Ask me before sending
        // this message"). A nested rule never shows this - the hard
        // 2-level cap.
        (nested ? '' : (
          '<div class="wf-nf-box"><div class="wf-nf-title">Next stage</div>' +
          '<label class="wf-auto-check"><input type="checkbox" data-r="' + i + '" data-k="nextStageOn" ' + (r.nextStageOn ? 'checked' : '') + '> Wait for their reply → rules for their reply</label>' +
          (r.nextStageOn ? (
            (r.sub || []).map((sr, j) => wfRenderRuleFields(sr, i, j, '↳ Their reply ' + (j + 1))).join('') +
            '<button type="button" class="wf-ai-action-btn outline" data-addsub="' + i + '" style="margin-top:10px">+ Add rule for their reply</button>' +
            '<div class="wf-auto-hint">Two levels max: rules for their reply can\'t open another stage.</div>'
          ) : '') +
          '</div>'
        )) +
        '<label class="wf-auto-check"><input type="checkbox" ' + attr('askMeFirst') + ' ' + (r.askMeFirst ? 'checked' : '') + '> Ask me before sending this message</label>'
      ) : '') +
      '<label class="wf-rem-field">Then<select ' + attr('then') + '><option value="stop" ' + (r.then === 'stop' ? 'selected' : '') + '>Done for this record</option><option value="wait" ' + (r.then === 'wait' ? 'selected' : '') + '>Keep waiting (follow up again)</option><option value="askme" ' + (r.then === 'askme' ? 'selected' : '') + '>Ask me</option><option value="' + WF_THEN_WAIT_FOR_ATTACHMENTS + '" ' + (r.then === WF_THEN_WAIT_FOR_ATTACHMENTS ? 'selected' : '') + (isWaMediator ? ' disabled' : '') + '>Wait for attachments (e.g. documents)</option></select></label>' +
      (isWaMediator ? '<div class="wf-auto-hint" data-wa-mediator-hint="waitForAttachments">' + WF_MEDIATOR_ATTACH_HINT + '</div>' : '') +
      // PHASE 5 (2026-11) - "Also do" green box - flat, independent of
      // `then` (never nested under it). Both off by default.
      '<div class="wf-nf-box"><div class="wf-nf-title">Also do</div>' +
      '<label class="wf-auto-check"><input type="checkbox" ' + attr('alsoDoDriveOn') + ' ' + (driveUpload.on ? 'checked' : '') + (isWaMediator ? ' disabled' : '') + '> Save attachments to a Drive folder</label>' +
      (isWaMediator ? '<div class="wf-auto-hint" data-wa-mediator-hint="driveUpload">' + WF_MEDIATOR_ATTACH_HINT + '</div>' : '') +
      (driveUpload.on ? '<input type="text" ' + attr('alsoDoDrivePath') + ' value="' + escapeHtml(driveUpload.pathPattern || '') + '" placeholder="e.g. Documents/{Month}/{Employee_Name}.pdf" autocomplete="off" style="margin-top:8px"' + (isWaMediator ? ' disabled' : '') + '>' : '') +
      '<label class="wf-auto-check"><input type="checkbox" ' + attr('alsoDoSheetOn') + ' ' + (sheetUpdate.on ? 'checked' : '') + '> Update the sheet</label>' +
      (sheetUpdate.on ? '<input type="text" ' + attr('alsoDoSheetText') + ' value="' + escapeHtml(sheetUpdateText) + '" placeholder="e.g. Status = Done" autocomplete="off" style="margin-top:8px">' : '') +
      '</div>' +
      '</div>';
  }
  function renderWfRules() {
    if (!wfRulesEl) return;
    wfRulesEl.innerHTML = wfRules.length ? wfRules.map((r, i) => wfRenderRuleFields(r, i, null, 'Rule ' + (i + 1))).join('') : '<div class="wf-auto-hint" style="margin-top:8px">No rules yet — add one for each kind of reply.</div>';
  }
  // PHASE 6 (2026-11) - resolves the rule object a change/input event
  // actually targets: the TOP-level rule (`data-r` only) or one of its
  // `.sub[]` entries (`data-r` + `data-sub` together) - the ONE place
  // every field handler below goes through, so a nested field never
  // accidentally writes onto the wrong rule.
  function wfResolveRule(t) {
    const i = t.dataset.r; if (i == null) return null;
    const top = wfRules[+i]; if (!top) return null;
    if (t.dataset.sub == null) return top;
    top.sub = top.sub || [];
    return top.sub[+t.dataset.sub] || null;
  }
  function wfNewRuleObject() {
    return { when: '', detailFields: '', askDetail: null, askQuestion: null, askFollowUpDays: null, askFollowUpWorkingDaysOnly: null, askFollowUpFixedTimeOfDay: null, askFollowUpMentionMissing: null, replyText: '', sendTo: null, sendToEmail: null, sendSubject: null, sendBody: null, sendDocument: null, askMeFirst: false, then: 'stop', alsoDo: null };
  }
  if (wfRulesEl) {
    wfRulesEl.addEventListener('change', (e) => {
      const t = e.target, i = t.dataset.r; if (i == null) return;
      const rule = wfResolveRule(t); if (!rule) return;
      if (t.dataset.k === 'askDetail_on') { rule.askDetail = t.checked ? (rule.askDetail || ' ') : null; if (!t.checked) { rule.askQuestion = null; rule.askFollowUpDays = null; rule.askFollowUpWorkingDaysOnly = null; rule.askFollowUpFixedTimeOfDay = null; rule.askFollowUpMentionMissing = null; } renderWfRules(); wfSync(); return; }
      // PHASE 3 (2026-11) - rule-level "Smarter follow-ups" companions, same checkbox-derives-from-value convention as askDetail_on/sendTo_on above.
      if (t.dataset.k === 'askFollowUpWorkingDaysOnly') { rule.askFollowUpWorkingDaysOnly = t.checked; wfSync(); return; }
      if (t.dataset.k === 'askFollowUpMentionMissing') { rule.askFollowUpMentionMissing = t.checked; wfSync(); return; }
      if (t.dataset.k === 'askFollowUpFixedTimeOn') { rule.askFollowUpFixedTimeOfDay = t.checked ? (rule.askFollowUpFixedTimeOfDay || '10:00') : null; renderWfRules(); wfSync(); return; }
      if (t.dataset.k === 'sendTo_on') { rule.sendTo = t.checked ? 'self' : null; if (!t.checked) { rule.sendSubject = null; rule.sendBody = null; rule.sendDocument = null; rule.askMeFirst = false; rule.sendToEmail = null; } renderWfRules(); wfSync(); return; }
      // PHASE 5 (2026-11) - the To <select> itself (not the checkbox
      // above) now needs a re-render too: switching to/from 'anyEmail'
      // shows/hides its own email field, and switching AWAY from it
      // clears any previously-typed address rather than leaving it
      // silently stored but unused.
      if (t.dataset.k === 'sendTo') { rule.sendTo = t.value; if (t.value !== 'anyEmail') rule.sendToEmail = null; renderWfRules(); wfSync(); if (wfPlan) renderWfUnderstanding(); return; }
      if (t.dataset.k === 'askMeFirst') { rule.askMeFirst = t.checked; wfSync(); return; }
      // PHASE 6 (2026-11) - "Next stage" checkbox (top-level rules only -
      // never reaches a sub-rule, which never renders this control).
      if (t.dataset.k === 'nextStageOn') { rule.nextStageOn = t.checked; if (t.checked) rule.sub = rule.sub || []; renderWfRules(); wfSync(); return; }
      // PHASE 5 (2026-11) - "Also do" checkboxes, same checkbox-derives-
      // from-value convention as every other box here: turning one OFF
      // clears its own fields (never leaves a stale path/column saved
      // but invisible), turning one ON seeds an empty, off... no, ON
      // object so the conditional input below actually renders.
      if (t.dataset.k === 'alsoDoDriveOn') {
        rule.alsoDo = rule.alsoDo || {};
        rule.alsoDo.driveUpload = t.checked ? { on: true, pathPattern: (rule.alsoDo.driveUpload && rule.alsoDo.driveUpload.pathPattern) || '' } : null;
        renderWfRules(); wfSync(); return;
      }
      if (t.dataset.k === 'alsoDoSheetOn') {
        rule.alsoDo = rule.alsoDo || {};
        rule.alsoDo.sheetUpdate = t.checked ? { on: true, column: (rule.alsoDo.sheetUpdate && rule.alsoDo.sheetUpdate.column) || '', value: (rule.alsoDo.sheetUpdate && rule.alsoDo.sheetUpdate.value) || '' } : null;
        renderWfRules(); wfSync(); return;
      }
      rule[t.dataset.k] = t.value;
      wfSync();
      if (wfPlan) renderWfUnderstanding();
    });
    wfRulesEl.addEventListener('input', (e) => {
      const t = e.target, i = t.dataset.r; if (i == null || t.type === 'checkbox' || t.tagName === 'SELECT') return;
      const rule = wfResolveRule(t); if (!rule) return;
      if (t.dataset.k === 'askDetail') { rule.askDetail = t.value; return; }
      // PHASE 5 (2026-11) - "Details — take from the reply" is a plain
      // comma-separated string field, same free-text convention as
      // askDetail above - stored exactly as typed, parsed into a clean
      // array only where the engine needs it.
      if (t.dataset.k === 'detailFields') { rule.detailFields = t.value; return; }
      if (t.dataset.k === 'sendToEmail') { rule.sendToEmail = t.value; return; }
      if (t.dataset.k === 'alsoDoDrivePath') { rule.alsoDo = rule.alsoDo || {}; rule.alsoDo.driveUpload = rule.alsoDo.driveUpload || { on: true }; rule.alsoDo.driveUpload.pathPattern = t.value; return; }
      // "Update the sheet" - ONE free-text field ("Status = Done",
      // matching the approved design reference exactly), split on the
      // FIRST '=' into {column, value} - the actual stored/engine shape
      // (workflowService.js's own alsoDo.sheetUpdate = {column, value,
      // on}). An in-progress edit with no '=' yet (or an empty value
      // after it) simply leaves column/value as whatever's been typed so
      // far - validated for real only at Save (wfValidate below).
      if (t.dataset.k === 'alsoDoSheetText') {
        rule.alsoDo = rule.alsoDo || {}; rule.alsoDo.sheetUpdate = rule.alsoDo.sheetUpdate || { on: true };
        const eq = t.value.indexOf('=');
        rule.alsoDo.sheetUpdate.column = (eq === -1 ? t.value : t.value.slice(0, eq)).trim();
        rule.alsoDo.sheetUpdate.value = eq === -1 ? '' : t.value.slice(eq + 1).trim();
        return;
      }
      rule[t.dataset.k] = t.value;
    });
    wfRulesEl.addEventListener('click', (e) => {
      const rmRule = e.target.closest('[data-rmrule]');
      if (rmRule) { wfRules.splice(+rmRule.dataset.rmrule, 1); renderWfRules(); wfSync(); return; }
      // PHASE 6 (2026-11) - "+ Add rule for their reply" / removing one.
      const addSub = e.target.closest('[data-addsub]');
      if (addSub) {
        const rule = wfRules[+addSub.dataset.addsub]; if (!rule) return;
        rule.sub = rule.sub || [];
        rule.sub.push(wfNewRuleObject());
        renderWfRules(); wfSync(); return;
      }
      const rmSub = e.target.closest('[data-rmsub]');
      if (rmSub) {
        const parts = rmSub.dataset.rmsub.split('.');
        const rule = wfRules[+parts[0]];
        if (rule && Array.isArray(rule.sub)) rule.sub.splice(+parts[1], 1);
        renderWfRules(); wfSync();
      }
    });
  }
  if (wfAddRuleBtn) wfAddRuleBtn.addEventListener('click', () => { wfRules.push(Object.assign(wfNewRuleObject(), { nextStageOn: false, sub: [] })); renderWfRules(); wfSync(); });

  // ---------- Ask SUBH ----------
  if (wfAskExamples) wfAskExamples.addEventListener('click', (e) => { const b = e.target.closest('[data-ex]'); if (!b) return; wfAsk.value = WF_EXAMPLES[+b.dataset.ex]; wfDoAsk(); });
  if (wfAskBtn) wfAskBtn.addEventListener('click', wfDoAsk);
  async function wfDoAsk() {
    const text = (wfAsk && wfAsk.value || '').trim();
    if (wfAskErr) wfAskErr.classList.toggle('hidden', Boolean(text));
    if (!text) { showWfToast('Write what you want to automate.', 'warning'); return; }
    await runButtonAction(wfAskBtn, () => postJsonOrThrow('/api/workforce/hr-assistant/workflows/ask', { text, sheetContext: wfSheetContext }), (draft) => {
      if (!draft.ok) {
        wfPlan = null; wfConfirmed = false;
        if (wfUnderstand) wfUnderstand.innerHTML = '<div class="wf-auto-unclear"><h3>🤔 SUBH needs one more detail</h3><ul>' + draft.unclear.map((u) => '<li>Please tell me ' + escapeHtml(u) + '.</li>').join('') + '</ul><div class="wf-auto-hint">Add it to your sentence above and tap Ask SUBH again.</div></div>';
        wfSync();
        return;
      }
      wfPlan = draft.plan; wfConfirmed = false; wfExcluded = new Set();
      wfSelected = new Set(draft.plan.selectedEmployeeIds || []);
      wfTableCols = [...(draft.plan.tableColumns || [])];
      wfRules = JSON.parse(JSON.stringify(draft.plan.rules || []));
      if (!wfSubject.value) wfSubject.value = draft.subject || '';
      wfSetSeg(wfGroupSeg, draft.plan.group);
      wfSetSeg(wfRecSeg, draft.plan.rec);
      wfSetSeg(wfMedSeg, draft.plan.mediator);
      wfSetSeg(wfPlaceSeg, draft.plan.tablePlacement || 'body');
      wfSetAttachFormat(draft.plan.attachmentFormat || 'pdf');
      closeWfAttachDropdown();
      wfSetSeg(wfRepSeg, draft.schedule.repeat);
      wfMailSubj.value = draft.plan.mailSubject || '';
      wfBody.value = draft.plan.body || '';
      wfTableToggle.checked = Boolean(draft.plan.table);
      wfDate.value = draft.schedule.date || '';
      wfTime.value = draft.schedule.time || '10:00';
      wfEvery.value = draft.schedule.every || 2;
      if (wfCustomUnit) wfCustomUnit.value = draft.schedule.unit || 'months';
      if (wfWeekdaysSeg) renderWeekdaySeg(wfWeekdaysSeg, draft.schedule.weekdays || []);
      wfScheduleExtra = { monthDays: draft.schedule.monthDays || null, lastDayOfMonth: Boolean(draft.schedule.lastDayOfMonth) };
      if (wfSkipToNextWorkingDay) wfSkipToNextWorkingDay.checked = Boolean(draft.schedule.skipToNextWorkingDay);
      if (wfAlsoOn) wfAlsoOn.checked = Boolean(draft.plan.also && draft.plan.also.on);
      wfAlsoToField.setChips((draft.plan.also && draft.plan.also.to) || []);
      if (wfAlsoSubj) wfAlsoSubj.value = (draft.plan.also && draft.plan.also.subject) || '';
      if (wfAlsoBody) wfAlsoBody.value = (draft.plan.also && draft.plan.also.body) || '';
      if (wfAlsoTable) wfAlsoTable.checked = Boolean(draft.plan.also && draft.plan.also.table);
      if (wfAlsoDocs) wfAlsoDocs.checked = Boolean(draft.plan.also && draft.plan.also.docs);
      if (wfDocsOn) wfDocsOn.checked = Boolean(draft.plan.docs && draft.plan.docs.on);
      if (wfDocsTpl) wfDocsTpl.value = (draft.plan.docs && draft.plan.docs.template) || '';
      if (wfDocsWhere) wfDocsWhere.value = (draft.plan.docs && draft.plan.docs.attachTo) || 'also';
      if (wfFuDays) wfFuDays.value = (draft.plan.followUp && draft.plan.followUp.days) || 2;
      if (wfFuMax) wfFuMax.value = (draft.plan.followUp && draft.plan.followUp.max) || 2;
      if (wfFuBody) wfFuBody.value = (draft.plan.followUp && draft.plan.followUp.body) || '';
      if (wfFuWorkingDaysOnly) wfFuWorkingDaysOnly.checked = Boolean(draft.plan.followUp && draft.plan.followUp.workingDaysOnly);
      if (wfFuFixedTimeOn) wfFuFixedTimeOn.checked = Boolean(draft.plan.followUp && draft.plan.followUp.fixedTimeOfDay);
      if (wfFuFixedTime) wfFuFixedTime.value = (draft.plan.followUp && draft.plan.followUp.fixedTimeOfDay) || '10:00';
      if (wfFuMentionMissing) wfFuMentionMissing.checked = Boolean(draft.plan.followUp && draft.plan.followUp.mentionMissing);
      renderWfRecCols();
      if (wfRecCol) wfRecCol.value = draft.plan.recCol || 'reportingManager';
      renderWfCols();
      renderWfEmpList();
      // PHASE 7 (2026-11) - Ask SUBH now DOES fill these fields when the
      // model resolved them - same population logic wfPopulateForm (EDIT
      // mode) already uses for the identical plan.sheetOptions/
      // outsideEmails shape, just applied to a freshly drafted plan
      // instead of a saved one.
      const soDraft = draft.plan.sheetOptions || {};
      // TASK 8 (2026-11) - remembered as-is, no UI left to edit/clear it -
      // see wfLoadedSecondSheet's own comment.
      wfLoadedSecondSheet = (soDraft.secondSheet && (soDraft.secondSheet.url || soDraft.secondSheet.tab)) ? soDraft.secondSheet : null;
      renderWfSheetOptionCols();
      if (wfOnlyWhereCol) wfOnlyWhereCol.value = (soDraft.onlyWhere && soDraft.onlyWhere.column) || '';
      if (wfOnlyWhereVal) wfOnlyWhereVal.value = (soDraft.onlyWhere && soDraft.onlyWhere.value) || '';
      if (wfAfterSendCol) wfAfterSendCol.value = (soDraft.afterSend && soDraft.afterSend.column) || '';
      if (wfAfterSendVal) wfAfterSendVal.value = (soDraft.afterSend && soDraft.afterSend.value) || '';
      if (wfAfterSendDate) wfAfterSendDate.checked = Boolean(soDraft.afterSend && soDraft.afterSend.alsoWriteDate);
      wfOutsideField.setChips(Array.isArray(draft.plan.outsideEmails) ? draft.plan.outsideEmails : []);
      renderWfRules();
      renderWfSheetInfo();
      wfSync();
      renderWfUnderstanding();
    }, { resetAfterSuccess: true, toastFn: WF_TOAST_ERR.toastFn });
  }
  if (wfSheetShareCopyBtn) wfSheetShareCopyBtn.addEventListener('click', async () => {
    const email = await loadServiceAccountEmailOnce();
    try { await navigator.clipboard.writeText(email); } catch (err) { /* clipboard API unavailable */ }
    wfSheetShareCopyBtn.textContent = 'Copied ✓'; wfSheetShareCopyBtn.classList.add('copied');
    setTimeout(() => { wfSheetShareCopyBtn.textContent = 'Copy'; wfSheetShareCopyBtn.classList.remove('copied'); }, 1800);
  });
  // LIVE BUG FIX (2026-11), direct instruction - same "does the box's
  // current text actually match what's loaded" check as
  // autoSheetUrlMatchesLoaded above, so pasting the SAME link back shows
  // the tick/info again without reloading.
  function wfSheetUrlMatchesLoaded() {
    return Boolean(wfSheetContext) && (wfSheetUrl && wfSheetUrl.value || '').trim() === wfSheetContext.sheetUrl;
  }
  function renderWfSheetInfo() {
    if (!wfSheetInfo) return;
    if (!wfSheetUrlMatchesLoaded()) { wfSheetInfo.innerHTML = ''; return; }
    const chosenTab = wfPlan && wfPlan.source === 'sheet' ? wfPlan.sheetTab : null;
    wfSheetInfo.innerHTML = '<div class="wf-auto-sheet-file">✓ ' + escapeHtml(wfSheetContext.fileName) + '</div>' +
      wfSheetContext.tabs.map((t) => ('<div class="wf-auto-sheet-tab' + (t.title === chosenTab ? ' on' : '') + '" data-tab="' + escapeHtml(t.title) + '"><div class="title">' + escapeHtml(t.title) + (t.title === chosenTab ? ' ✓' : '') + '</div><div class="meta">' + t.rowCount + ' row(s) · ' + (t.headers.length ? escapeHtml(t.headers.join(', ')) : 'no columns found') + '</div></div>')).join('');
  }
  if (wfSheetInfo) wfSheetInfo.addEventListener('click', (e) => {
    const card = e.target.closest('[data-tab]'); if (!card || !wfSheetContext) return;
    const tab = wfSheetContext.tabs.find((t) => t.title === card.dataset.tab); if (!tab) return;
    if (!wfPlan) wfPlan = { source: 'sheet', conds: [], match: 'all' };
    wfPlan.source = 'sheet'; wfPlan.sheetUrl = wfSheetContext.sheetUrl; wfPlan.sheetId = wfSheetContext.sheetId;
    wfPlan.sheetTab = tab.title; wfPlan.sheetColumns = tab.headers; wfTableCols = [...tab.headers];
    renderWfSheetInfo(); renderWfRecCols(); renderWfCols(); renderWfSheetOptionCols(); wfSync();
    if (wfPlan) renderWfUnderstanding();
  });
  // LIVE BUG FIX (2026-11), direct instruction - same fix/same reasoning
  // as autoSyncSheetLoadBtnState above: the tick/disabled state is the
  // Load BUTTON's own classList, which TASK 7's original fix never
  // touched - only re-rendering the info panel. Now re-derived on every
  // input event from whatever the box actually holds.
  function wfSyncSheetLoadBtnState() {
    if (!wfSheetLoadBtn) return;
    wfSheetLoadBtn.classList.remove('is-loading', 'is-error');
    const url = (wfSheetUrl && wfSheetUrl.value || '').trim();
    if (wfSheetUrlMatchesLoaded()) {
      wfSheetLoadBtn.classList.add('is-success');
      wfSheetLoadBtn.disabled = true;
    } else {
      wfSheetLoadBtn.classList.remove('is-success');
      wfSheetLoadBtn.disabled = !url;
    }
  }
  if (wfSheetLoadBtn) wfSheetLoadBtn.addEventListener('click', async () => {
    loadServiceAccountEmailOnce();
    const url = (wfSheetUrl && wfSheetUrl.value || '').trim();
    if (wfSheetMsg) wfSheetMsg.classList.add('hidden');
    if (!/docs\.google\.com\/spreadsheets/.test(url)) { if (wfSheetMsg) { wfSheetMsg.textContent = 'Paste a Google Sheet link first.'; wfSheetMsg.classList.remove('hidden'); } return; }
    // Direct instruction - same "note when a stale column selection gets
    // dropped by the new sheet" as Create Automated Task's own Load
    // handler above.
    const prevOnlyWhereCol = wfOnlyWhereCol ? wfOnlyWhereCol.value : '';
    const prevAfterSendCol = wfAfterSendCol ? wfAfterSendCol.value : '';
    await runButtonAction(wfSheetLoadBtn, () => postJsonOrThrow('/api/workforce/hr-assistant/workflows/load-sheet', { sheetUrl: url }), (r) => {
      wfSheetContext = { sheetUrl: url, sheetId: r.sheetId, fileName: r.fileName, tabs: r.tabs };
      if (r.tabs.length === 1) {
        if (!wfPlan) wfPlan = { source: 'sheet', conds: [], match: 'all' };
        wfPlan.source = 'sheet'; wfPlan.sheetUrl = url; wfPlan.sheetId = r.sheetId;
        wfPlan.sheetTab = r.tabs[0].title; wfPlan.sheetColumns = r.tabs[0].headers; wfTableCols = [...r.tabs[0].headers];
        renderWfRecCols(); renderWfCols(); renderWfSheetOptionCols();
        const newCols = r.tabs[0].headers;
        const droppedCol = (prevOnlyWhereCol && !newCols.includes(prevOnlyWhereCol)) || (prevAfterSendCol && !newCols.includes(prevAfterSendCol));
        if (droppedCol && wfSheetMsg) { wfSheetMsg.textContent = 'Loaded. Some column selections from the old sheet weren\'t found here and were cleared.'; wfSheetMsg.classList.remove('hidden'); }
      }
      renderWfSheetInfo(); wfSyncSheetLoadBtnState(); wfSync();
      if (wfPlan) renderWfUnderstanding();
    }, { toastFn: (msg) => { if (wfSheetMsg) { wfSheetMsg.textContent = msg; wfSheetMsg.classList.remove('hidden'); } else showWfToast(msg, 'error'); } });
  });
  // TASK 7 (2026-11) + its LIVE BUG FIX (2026-11), direct instruction -
  // same "re-derive both the info panel and the button's tick/disabled
  // state from whatever the box actually holds, on every input event" as
  // Create Automated Task's own autoSheetUrl listener above.
  if (wfSheetUrl) wfSheetUrl.addEventListener('input', () => {
    renderWfSheetInfo();
    wfSyncSheetLoadBtnState();
  });

  function renderWfUnderstanding() {
    if (!wfUnderstand) return;
    if (!wfPlan) { wfUnderstand.innerHTML = ''; return; }
    const f = wfReadForm();
    // PHASE 7 (2026-11) - a freshly-built plan from the LIVE form (same
    // helper Summary/Preview already use), so "SUBH understood" reflects
    // the CURRENT sheet-options/outside-emails state too, never a stale
    // snapshot from whenever Ask SUBH last ran - same freshness Summary
    // already had for these exact fields.
    const plan = wfBuildPlanFromForm(f);
    const isSheetSrc = wfPlan.source === 'sheet';
    const srcLabel = isSheetSrc ? (wfSheetContext ? wfSheetContext.fileName : 'Custom Google Sheet') + (wfPlan.sheetTab ? ' → tab "' + wfPlan.sheetTab + '"' : '') : (AUTO_SOURCE_LABELS[wfPlan.source] || 'Data');
    const namedRecipients = [...(autoEmployeesCache || []).filter((e) => wfSelected.has(e.employeeId)).map((e) => e.name), ...(wfPlan.selectedRawEmails || [])];
    // PHASE 7 (2026-11) - "companyAccountsTeam" gets its own plain-English
    // label here too (same RECCOL_SHORT idea Summary already has), rather
    // than falling into the generic "each row's own <column label>"
    // phrasing, which read oddly for this one fixed-keyword value.
    const recTxt = f.rec === 'column'
      ? (f.recCol === 'self' ? 'each person themself' : f.recCol === 'companyAccountsTeam' ? 'each company\'s own Accounts Team' : 'each row\'s own ' + (wfRecCol && wfRecCol.selectedOptions[0] ? wfRecCol.selectedOptions[0].textContent : f.recCol))
      : (namedRecipients.join(', ') || '—');
    const outsideCount = (plan.rec === 'selected' && Array.isArray(plan.outsideEmails)) ? plan.outsideEmails.length : 0;
    const so = plan.sheetOptions || {};
    const lines = [
      '<b>Who:</b> ' + escapeHtml(srcLabel),
      '<b>Sends to:</b> ' + escapeHtml(recTxt) + (f.group === 'each' ? ' — one separate message per row' : ' — one combined list') + (outsideCount ? ' + ' + outsideCount + ' outside email(s)' : ''),
      '<b>By:</b> ' + (f.mediator === 'mail' ? 'Mail' : 'WhatsApp') + (f.table ? ' · table ' + (f.tablePlacement === 'pdf' ? 'as ' + (f.attachmentFormat === 'excel' ? 'Excel' : 'PDF') + ' attachment' : 'in the message') : ''),
      '<b>When:</b> ' + escapeHtml(describeScheduleRule(f)) + ', first run ' + escapeHtml(wfLastPreview && wfLastPreview.nextRunAt ? wfWhen(wfLastPreview.nextRunAt) : '—') +
        (f.skipToNextWorkingDay ? ' (moves to the next working day if it falls on a Sunday/holiday)' : ''),
      '🔁 No reply in <b>' + (wfFuDays ? wfFuDays.value : 2) + ' day(s)</b> → follow up (max ' + (wfFuMax ? wfFuMax.value : 2) + '), then alert you' + wfSmartFollowUpSummarySuffix(f),
      // PHASE 4 (2026-11) - "Sheet options" (second sheet/tab, row
      // filter, after-send update), same "only when actually set"
      // discipline Summary already uses for these.
      ...(so.secondSheet ? ['📑 Also reads a second sheet/tab'] : []),
      ...(so.onlyWhere && so.onlyWhere.column ? ['🔎 Only rows where ' + escapeHtml(so.onlyWhere.column) + ' = ' + escapeHtml(so.onlyWhere.value || '')] : []),
      ...(so.afterSend && so.afterSend.column ? ['✅ After sending, updates ' + escapeHtml(so.afterSend.column)] : []),
      // PHASE 5 (2026-11) - mentions "Details — take from the reply"/
      // "Also do" when used (same low-risk "if trivial" judgment call
      // Phases 3/4 made for their own new boxes), and the new
      // "Wait for attachments" then-value.
      // PHASE 7 (2026-11) - also mentions a "Next stage" (Phase 6) when a
      // rule opens one, same "only when used" discipline.
      ...wfRules.map((r) => (r.askDetail ? '⏳' : '✅') + ' "' + escapeHtml(r.when || '(unnamed rule)') + '"' +
        (parseWfDetailFieldNames(r.detailFields).length ? ' (reads: ' + escapeHtml(parseWfDetailFieldNames(r.detailFields).join(', ')) + ')' : '') +
        ' → ' + (r.askDetail ? 'ask for ' + escapeHtml(r.askDetail) + ' → ' : '') + '"' + escapeHtml((r.replyText || '').slice(0, 60)) + (((r.replyText || '').length > 60) ? '…' : '') + '"' +
        (r.sendTo ? ' → mail to ' + (r.sendTo === 'anyEmail' ? escapeHtml(r.sendToEmail || 'any email') : (WF_SEND_TO_LABELS[r.sendTo] || r.sendTo)) + (r.sendDocument === WF_SEND_DOCUMENT_ATTACHMENTS_FROM_REPLY ? ' (forwards their attachment)' : '') + (r.askMeFirst ? ' (asks you first)' : '') : '') +
        ' → ' + (r.then === 'stop' ? 'done' : r.then === 'wait' ? 'keep waiting' : r.then === WF_THEN_WAIT_FOR_ATTACHMENTS ? 'wait for attachments' : 'ask you') +
        (((r.alsoDo && r.alsoDo.driveUpload && r.alsoDo.driveUpload.on) || (r.alsoDo && r.alsoDo.sheetUpdate && r.alsoDo.sheetUpdate.on)) ? ' + also ' + [r.alsoDo.driveUpload && r.alsoDo.driveUpload.on ? 'save to Drive' : null, r.alsoDo.sheetUpdate && r.alsoDo.sheetUpdate.on ? 'update the sheet' : null].filter(Boolean).join(' & ') : '') +
        ((r.nextStageOn && (r.sub || []).length) ? ' + opens a "Next stage" with ' + r.sub.length + ' rule(s) for their reply' : '')),
      '❓ Unclear reply → a card for you'
    ];
    wfUnderstand.innerHTML = '<div class="wf-auto-und"><h3>SUBH understood' + (wfConfirmed ? ' <span class="ok">✓ confirmed</span>' : '') + '</h3><ul>' + lines.map((l) => '<li>' + l + '</li>').join('') +
      '</ul>' + (wfConfirmed ? '<div class="wf-auto-confirmed">✓ Plan confirmed — you can still change anything below.</div>' : '<div class="wf-auto-ask-row"><button type="button" class="wf-ai-action-btn download" id="wfYesBtn">✓ Yes, that\'s right</button><button type="button" class="wf-ai-action-btn outline" id="wfNoBtn">Change it</button></div>') + '</div>';
    const yesBtn = document.getElementById('wfYesBtn'), noBtn = document.getElementById('wfNoBtn');
    if (yesBtn) yesBtn.onclick = () => { wfConfirmed = true; renderWfUnderstanding(); wfSync(); showWfToast('Plan confirmed ✓ — check the message & schedule below.'); };
    if (noBtn) noBtn.onclick = () => { if (wfAsk) wfAsk.focus(); showWfToast('Edit your sentence and tap Ask SUBH again.', 'warning'); };
  }

  // ---------- Preview / Test / Save ----------
  function wfRenderPreviewBody(data, title) {
    if (wfPreviewTitle) wfPreviewTitle.textContent = title;
    if (data.blocked) {
      if (wfPreviewBody) wfPreviewBody.innerHTML = '<div class="wf-auto-skip">⚠ Can\'t run right now: ' + escapeHtml(data.blocked.reason) + '</div>';
      if (wfPreviewBackdrop) wfPreviewBackdrop.hidden = false;
      if (wfPreviewSheet) { wfPreviewSheet.hidden = false; requestAnimationFrame(() => wfPreviewSheet.classList.add('open')); }
      return;
    }
    const sent = data.sent || [], skipped = data.skipped || [];
    function msgHtml(m, label) {
      // LIVE BUG FIX (2026-11), direct instruction, item 2 - the Also-send
      // message has no separate "name" concept (it's a chip-entered email
      // list), so the backend sets both `to` and `addr` to the SAME joined
      // string - showing both literally duplicated the addresses ("To: a,
      // b, c <a, b, c>"). Only append the "<addr>" part when it actually
      // differs from `to` - every ordinary message (name != email) renders
      // exactly as before.
      let body = '<div class="wf-auto-msg"><div class="to">' + label + ' To: ' + escapeHtml(m.to) + (m.addr && m.addr !== m.to ? ' &lt;' + escapeHtml(m.addr) + '&gt;' : '') + '</div>';
      if (m.subject) body += '<div class="subj">Subject: ' + escapeHtml(m.subject) + '</div>';
      body += '<pre>' + escapeHtml(m.body) + '</pre>';
      if (m.table && m.table.length && m.tablePlacement !== 'pdf') body += '<div class="wf-auto-tbl"><table><tr>' + m.tableColumns.map((c) => '<th>' + escapeHtml(c) + '</th>').join('') + '</tr>' + m.table.map((r) => '<tr>' + m.tableColumns.map((c) => '<td>' + escapeHtml(r[c] == null ? '—' : String(r[c])) + '</td>').join('') + '</tr>').join('') + '</table></div>';
      if (m.table && m.table.length && m.tablePlacement === 'pdf') {
        // Task 19 (2026-11) - reflects whichever format is currently
        // selected ("Attachment as" PDF/Excel), same live-form read
        // wfSubject.value already uses on this exact line.
        const isExcelPreview = wfAttachFormatVal() === 'excel';
        body += '<div class="wf-auto-pdf"><div class="wf-auto-pdf-name">📎 ' + escapeHtml((wfSubject.value || 'Report') + (m.who ? '-' + m.who : '') + (isExcelPreview ? '.xlsx' : '.pdf')) + '</div></div>';
      }
      // LIVE BUG FIX (2026-11), direct instruction, item 2 - "Attach the
      // generated documents" (plan.also.docs) already sends this message's
      // real attachments down as m.attachments[] (workflowService.js's own
      // buildWorkflowMessages) - Preview simply never read it. Shows the
      // first filename, plus a total count whenever there's more than one
      // (e.g. "12 files)"), the same way the first messages already show
      // theirs via the block above.
      if (m.attachments && m.attachments.length) {
        body += '<div class="wf-auto-pdf"><div class="wf-auto-pdf-name">📎 ' + escapeHtml(m.attachments[0].filename) + (m.attachments.length > 1 ? ' … (' + m.attachments.length + ' files)' : '') + '</div></div>';
      }
      return body + '</div>';
    }
    let html = '<div class="wf-auto-hint">' + sent.length + ' first message(s)' + (data.alsoMessage ? ' + 1 also-send message' : '') + (data.nextRunAt ? ' · run on ' + escapeHtml(wfWhen(data.nextRunAt)) : '') + '</div>';
    html += skipped.map((s) => '<div class="wf-auto-skip">⚠ ' + escapeHtml(s.who) + ': ' + escapeHtml(s.reason) + '</div>').join('');
    if (!sent.length && !data.alsoMessage) html += '<div class="wf-rem-empty">Nothing to send on this run.</div>';
    else { html += sent.map((m, i) => msgHtml(m, (i + 1) + '.')).join(''); if (data.alsoMessage) html += msgHtml(data.alsoMessage, 'Also:'); }
    if (wfPreviewBody) wfPreviewBody.innerHTML = html;
    if (wfPreviewBackdrop) wfPreviewBackdrop.hidden = false;
    if (wfPreviewSheet) { wfPreviewSheet.hidden = false; requestAnimationFrame(() => wfPreviewSheet.classList.add('open')); }
  }
  function wfClosePreview() {
    if (wfPreviewSheet) wfPreviewSheet.classList.remove('open');
    setTimeout(() => { if (wfPreviewSheet) wfPreviewSheet.hidden = true; if (wfPreviewBackdrop) wfPreviewBackdrop.hidden = true; }, 280);
  }
  if (wfPreviewCloseBtn) wfPreviewCloseBtn.addEventListener('click', wfClosePreview);
  if (wfPreviewBackdrop) wfPreviewBackdrop.addEventListener('click', wfClosePreview);
  if (wfPreviewBtn) wfPreviewBtn.addEventListener('click', async () => {
    wfSync();
    // PHASE 5.1 (2026-11) - WhatsApp mediator guard: warn (never block) on
    // Preview too, same shared helper as Save below and the live banner.
    const waPreviewIssues = wfMediatorAttachmentIssues(wfReadForm().mediator, wfRules);
    if (waPreviewIssues.length) showWfToast('⚠ WhatsApp doesn\'t support attachments yet - this preview won\'t reflect "' + Array.from(new Set(waPreviewIssues.map((x) => x.option))).join('", "') + '".', 'warning');
    // PERF FIX (2026-11), direct instruction - the sheet used to stay
    // completely invisible for the whole /workflows/preview round trip
    // (wfRenderPreviewBody, the only thing that un-hides it, was only ever
    // called AFTER awaiting wfRefreshSummary). Open it immediately with a
    // loading skeleton - same pattern openPdfPreviewSheet already uses
    // below - then let wfRenderPreviewBody overwrite the body once the
    // real data lands; its own hidden/open toggle is then just a no-op.
    if (wfPreviewTitle) wfPreviewTitle.textContent = 'Preview — next run';
    if (wfPreviewBody) wfPreviewBody.innerHTML = '<div class="wf-rem-empty">Generating…</div>';
    if (wfPreviewBackdrop) wfPreviewBackdrop.hidden = false;
    if (wfPreviewSheet) { wfPreviewSheet.hidden = false; requestAnimationFrame(() => wfPreviewSheet.classList.add('open')); }
    await wfRefreshSummary(); if (wfLastPreview) wfRenderPreviewBody(wfLastPreview, 'Preview — next run');
  });
  // Task 20 (2026-11) LIVE BUG FIX, direct instruction: real PDF instead
  // of a placeholder text string - fetches the actual generated PDF
  // (exactly the file that will be attached) and renders it inline.
  //
  // Item 4 (2026-11), direct instruction, live correction - the previous
  // <iframe src="data:application/pdf;base64,...">  looked fine on
  // desktop, but on Chrome Android a data-URI PDF an iframe can't render
  // inline falls back to the BROWSER'S OWN native UI: raw base64 text
  // spilling out of the box, plus a big full-width blue "Open" button -
  // not a CSS bug in this app's own markup. The real fix is rendering the
  // PDF ourselves, client-side, with pdf.js (lazy-loaded, see
  // wfLoadPdfJs below - zero network/API calls beyond the one-time library
  // fetch; it only decodes bytes already sent by the server) onto real
  // <canvas> pages, fit to the box's own width - readable on any device
  // without ever leaving the app. A small, app-styled "Open" button (same
  // outline style as the app's other small buttons, centered under the
  // pages - never Chrome's own giant native one) still opens the PDF in a
  // new tab for anyone who wants it full-size, alongside the existing
  // Download link.
  //
  // ISSUE 2(c) (2026-11), direct instruction - factored out of this one
  // click handler into a SHARED function so Letter settings' "Send test
  // to me" (runSendTestLetter/openLetterTestPreview, defined earlier in
  // this file) reuses this SAME preview sheet/viewer instead of building
  // a second one. `buildExtraHtml`/`onRendered` let a caller add its own
  // controls (e.g. "Email to me") into the SAME rendered body without
  // forking the markup or the canvas/Download/Open wiring - this function
  // stays generic (Workflow's own "Preview a document" caller needs its
  // own appropriate title, never a letter-specific one - see
  // openLetterTestPreview's own title string for that caller's half).
  let wfPdfJsModulePromise = null;
  function wfLoadPdfJs() {
    if (!wfPdfJsModulePromise) {
      wfPdfJsModulePromise = import('/vendor/pdfjs-dist/pdf.min.mjs').then((mod) => {
        mod.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs-dist/pdf.worker.min.mjs';
        return mod;
      });
    }
    return wfPdfJsModulePromise;
  }
  function wfBase64ToUint8Array(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  // Renders every page of the given base64 PDF as its own <canvas>, fit to
  // containerEl's own current width (times devicePixelRatio for a sharp,
  // not blurry, render on a high-DPI phone screen), appended in order.
  async function wfRenderPdfPages(containerEl, pdfBase64) {
    const pdfjsLib = await wfLoadPdfJs();
    const loadingTask = pdfjsLib.getDocument({ data: wfBase64ToUint8Array(pdfBase64) });
    const pdf = await loadingTask.promise;
    const cssWidth = Math.max(1, containerEl.clientWidth - 16); // minus the box's own padding
    const dpr = window.devicePixelRatio || 1;
    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1 });
      const scale = cssWidth / baseViewport.width;
      const viewport = page.getViewport({ scale: scale * dpr });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      canvas.style.width = Math.round(cssWidth) + 'px';
      containerEl.appendChild(canvas);
      const ctx = canvas.getContext('2d');
      await page.render({ canvasContext: ctx, viewport }).promise;
    }
  }
  function openPdfPreviewSheet({ title, loadingLabel, fetchPdf, buildExtraHtml, onRendered }) {
    if (wfPreviewTitle) wfPreviewTitle.textContent = title || 'Document preview';
    if (wfPreviewBody) wfPreviewBody.innerHTML = '<div class="wf-rem-empty">' + escapeHtml(loadingLabel || 'Generating…') + '</div>';
    if (wfPreviewBackdrop) wfPreviewBackdrop.hidden = false;
    if (wfPreviewSheet) { wfPreviewSheet.hidden = false; requestAnimationFrame(() => wfPreviewSheet.classList.add('open')); }
    return (async () => {
      try {
        const data = await fetchPdf();
        const dataUrl = 'data:application/pdf;base64,' + data.pdfBase64;
        const extraHtml = buildExtraHtml ? buildExtraHtml(data) : '';
        if (wfPreviewBody) wfPreviewBody.innerHTML =
          (data.usedSample ? '<div class="wf-auto-hint">No record matches this plan yet - showing a sample employee\'s details instead.</div>' : '') +
          '<div class="wf-auto-doc-preview" id="wfPdfPreviewPages"><div class="wf-rem-empty">Rendering…</div></div>' +
          '<div class="wf-auto-doc-preview-openrow" style="margin-top:10px;gap:8px">' +
          '<a class="wf-ai-action-btn outline" href="' + dataUrl + '" target="_blank" rel="noopener">Open</a>' +
          '<a class="wf-ai-action-btn outline" href="' + dataUrl + '" download="' + escapeHtml(data.filename) + '">⬇ Download</a>' +
          '</div>' +
          extraHtml;
        const pagesEl = wfPreviewBody ? wfPreviewBody.querySelector('#wfPdfPreviewPages') : null;
        if (pagesEl) {
          try {
            pagesEl.innerHTML = '';
            await wfRenderPdfPages(pagesEl, data.pdfBase64);
          } catch (renderErr) {
            // Rendering itself failing (a malformed PDF, pdf.js failing to
            // load) must never hide the Open/Download buttons above, which
            // already work from the exact same bytes regardless - only
            // this one box falls back to a plain message.
            pagesEl.innerHTML = '<div class="wf-auto-hint">Could not render a preview - use Open or Download above.</div>';
          }
        }
        if (onRendered) onRendered(data);
        return data;
      } catch (err) {
        if (wfPreviewBody) wfPreviewBody.innerHTML = '<div class="wf-auto-skip">⚠ ' + escapeHtml(err.message || 'Could not generate this document.') + '</div>';
        throw err;
      }
    })();
  }
  if (wfDocsPreviewBtn) wfDocsPreviewBtn.addEventListener('click', () => {
    const tpl = wfDocsTpl ? wfDocsTpl.value : '';
    const tplLabel = (wfTemplateOptionsList.find((t) => t.key === tpl) || {}).label || tpl;
    openPdfPreviewSheet({
      title: 'Document preview',
      loadingLabel: 'Generating the ' + tplLabel + '…',
      fetchPdf: () => {
        const plan = wfBuildPlanFromForm(wfReadForm());
        return postJsonOrThrow('/api/workforce/hr-assistant/workflows/preview-document', { plan });
      }
    }).catch(() => {}); // error already rendered inline by openPdfPreviewSheet - nothing else to do here
  });
  if (wfTestBtn) wfTestBtn.addEventListener('click', async () => {
    if (!wfEditingId) { showWfToast('Save the workflow first, then you can send a test.', 'warning'); return; }
    await runButtonAction(wfTestBtn, async () => {
      const r = await postJsonOrThrow('/api/workforce/hr-assistant/workflows/' + encodeURIComponent(wfEditingId) + '/send-test', {});
      if (!r.ok) throw new Error(r.error || 'Could not send the test.');
      const testResult = r.results && r.results[0];
      if (testResult && testResult.status === 'failed') throw new Error(testResult.error || 'Could not send the test.');
      return r;
    }, (r) => {
      const status = r.results && r.results[0] && r.results[0].status;
      const msg = status === 'sent' ? 'Test sent to you ✓' : status === 'draft_mode' ? 'Draft mode is on (real sends are off) - nothing was actually sent.' : 'Nothing to test on this run — no message would be sent right now.';
      showWfToast(msg, status === 'sent' ? 'success' : 'warning');
    }, { resetAfterSuccess: true, toastFn: WF_TOAST_ERR.toastFn });
  });
  // PHASE 6 (2026-11) - every rule AND every sub-rule (nested "their
  // reply" rules), flattened one level - used so the SAME validation
  // rules Phase 5 already wrote for top-level rules also apply to
  // sub-rules, without duplicating each check.
  function wfAllRulesFlat() { return wfRules.concat(wfRules.flatMap((r) => r.sub || [])); }
  function wfValidate(f) {
    let ok = true;
    if (wfSubjErr) wfSubjErr.classList.toggle('hidden', Boolean(f.subject));
    if (!f.subject) ok = false;
    const askText = (wfAsk && wfAsk.value || '').trim();
    if (wfAskErr) wfAskErr.classList.toggle('hidden', Boolean(askText));
    if (!askText) { showWfToast('Tell SUBH what to automate first.', 'warning'); ok = false; }
    if (!wfConfirmed) { showWfToast('Ask SUBH and confirm the plan first.', 'warning'); ok = false; }
    if (!f.date || !f.time) { showWfToast('Date and time are required.', 'warning'); ok = false; }
    if (f.repeat === 'weekly' && !f.weekdays.length) { showWfToast('Pick at least one day of the week.', 'warning'); ok = false; }
    if (f.repeat === 'custom' && (!Number(f.every) || !f.unit)) { showWfToast('Set how often the custom repeat should run.', 'warning'); ok = false; }
    if (f.rec === 'selected' && !wfSelected.size) { showWfToast('Select at least one recipient.', 'warning'); ok = false; }
    if (!f.body.trim()) { showWfToast('Message body is required.', 'warning'); ok = false; }
    if (f.table && !wfTableCols.length) { showWfToast('Pick at least one table column.', 'warning'); ok = false; }
    if (wfPlan && wfPlan.source === 'sheet' && !wfPlan.sheetColumns) { showWfToast('Load the Google Sheet first.', 'warning'); ok = false; }
    if (!wfRules.length) { showWfToast('Add at least one reply rule.', 'warning'); ok = false; }
    // PHASE 6 (2026-11) - wfAllRulesFlat() (top-level rules + every
    // "Next stage" sub-rule) replaces the bare wfRules.some(...) for
    // every one of these - the same "Every rule needs..." validation now
    // applies identically to a nested rule.
    if (wfAllRulesFlat().some((r) => !r.when || !r.replyText)) { showWfToast('Every rule needs "what it means" and "SUBH replies" filled in.', 'warning'); ok = false; }
    if (wfRules.some((r) => r.nextStageOn && !(r.sub || []).length)) { showWfToast('"Wait for their reply" needs at least one rule for their reply.', 'warning'); ok = false; }
    // PHASE 5 (2026-11) - new per-rule fields that need SOMETHING typed
    // once their own checkbox/dropdown is on, same "Every rule needs..."
    // validation convention as the line above.
    if (wfAllRulesFlat().some((r) => r.sendTo === 'anyEmail' && !(r.sendToEmail || '').trim())) { showWfToast('Add the email address for "Any email" on every rule that uses it.', 'warning'); ok = false; }
    if (wfAllRulesFlat().some((r) => r.alsoDo && r.alsoDo.driveUpload && r.alsoDo.driveUpload.on && !(r.alsoDo.driveUpload.pathPattern || '').trim())) { showWfToast('Add the Drive folder path pattern for "Save attachments to a Drive folder" on every rule that uses it.', 'warning'); ok = false; }
    if (wfAllRulesFlat().some((r) => r.alsoDo && r.alsoDo.sheetUpdate && r.alsoDo.sheetUpdate.on && !(r.alsoDo.sheetUpdate.column || '').trim())) { showWfToast('"Update the sheet" needs a column (e.g. "Status = Done") on every rule that uses it.', 'warning'); ok = false; }
    if (wfCcField.getChips().some((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))) { showWfToast('One of the CC addresses doesn\'t look like a valid email.', 'warning'); ok = false; }
    if (wfAlsoOn && wfAlsoOn.checked) {
      if (!wfAlsoToField.getChips().length) { showWfToast('Add at least one "Also send" recipient.', 'warning'); ok = false; }
      else if (wfAlsoToField.getChips().some((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))) { showWfToast('One of the "Also send" addresses doesn\'t look like a valid email.', 'warning'); ok = false; }
    }
    return ok;
  }
  if (wfSaveBtn) wfSaveBtn.addEventListener('click', async () => {
    wfSync();
    const f = wfReadForm();
    if (!wfValidate(f)) return;
    // PHASE 5.1 (2026-11) - WhatsApp mediator guard: warn (never block) on
    // Save too - the owner can still choose to save it this way (e.g.
    // preparing for later WA media support), they just need to clearly
    // know it won't work yet. Never strips/clears the rule's own settings.
    const waSaveIssues = wfMediatorAttachmentIssues(f.mediator, wfRules);
    if (waSaveIssues.length) showWfToast('⚠ WhatsApp doesn\'t support attachments yet - saving anyway, but "' + Array.from(new Set(waSaveIssues.map((x) => x.option))).join('", "') + '" won\'t work until this is Mail.', 'warning');
    const plan = wfBuildPlanFromForm(f);
    const schedule = { date: f.date, time: f.time, repeat: f.repeat, every: f.every, unit: f.unit, weekdays: f.weekdays, monthDays: f.monthDays, lastDayOfMonth: f.lastDayOfMonth, skipToNextWorkingDay: f.skipToNextWorkingDay };
    const payload = { subject: f.subject, originalAsk: (wfAsk && wfAsk.value || '').trim(), plan, excludedKeys: Array.from(wfExcluded), schedule };
    const url = wfEditingId ? '/api/workforce/hr-assistant/workflows/' + encodeURIComponent(wfEditingId) : '/api/workforce/hr-assistant/workflows';
    await runButtonAction(wfSaveBtn, () => postJsonOrThrow(url, payload), (result) => {
      if (result && result.scheduleAdjustedTo) showWfToast('Run time had passed — moved to ' + wfWhen(result.scheduleAdjustedTo) + '.', 'warning');
      else showWfToast(wfEditingId ? 'Workflow updated ✓' : 'Saved ✓ — first run waits for your approval.');
      navStack = navStack.filter((n) => n.type !== 'workflow');
      pushNav({ type: 'workflowList' });
      openWorkflowList();
    }, { resetAfterSuccess: true, toastFn: WF_TOAST_ERR.toastFn });
  });
  if (wfCancelBtn) wfCancelBtn.addEventListener('click', navBack);

  // ---------- Progress board (detail page) ----------
  // PHASE 5 (2026-11) - 'waitingAttachments' added ("Wait for
  // attachments" - a record waiting specifically for a later reply that
  // carries a real attachment; falls into the SAME generic "Stop" action
  // as 'waiting'/'followed' below, no special button needed).
  const WF_STATE_LABELS = { sent: ['Sent', 's-pending'], waiting: ['Waiting', 's-pending'], followed: ['Followed up', 's-pending'], asked: ['Detail asked', 's-paused'], waitingAttachments: ['Waiting for attachment', 's-paused'], needs: ['Needs you', 's-red'], done: ['Done ✓', 's-active'], noreply: ['No reply — needs you', 's-red'], stopped: ['Stopped', 's-paused'], skipped: ['Skipped', 's-paused'] };
  function wfRecordName(rec) { return (rec.row && (rec.row['Employee_Name'] || rec.row['Name'])) || rec.key || '—'; }
  // PHASE 6 (2026-11) - client-side mirror of workflowService.isRecordFullyDone/
  // isStageTerminal - a record only reads as fully done once its own
  // top-level status AND (if any) its stage's status are BOTH terminal.
  const WF_TERMINAL_STATUSES = ['done', 'stopped', 'skipped'];
  function wfIsStageTerminal(stage) { return !stage || WF_TERMINAL_STATUSES.includes(stage.status); }
  function wfIsRecordFullyDone(rec) { return WF_TERMINAL_STATUSES.includes(rec.status) && wfIsStageTerminal(rec.stage); }
  async function openWorkflowDetail(id) {
    setPanelView('workflowDetail');
    try {
      const w = await (pageDataCache.workflows || []).find((x) => x.id === id) || await (async () => { const items = await loadWorkflowsBadgeAndList(false); return items.find((x) => x.id === id); })();
      wfDetailWorkflow = w;
    } catch (err) { wfDetailWorkflow = null; }
    // SPEED FIX (2026-11, direct instruction) - the counts/rows area used
    // to always stay blank until wfLoadDetail's own live fetch resolved,
    // even on a workflow whose detail was already opened earlier this
    // session. Renders the last-known run for this workflow instantly if
    // one is cached, else a skeleton - same stale-while-revalidate
    // convention as every other list in this file; wfLoadDetail below
    // always still fetches fresh and reconciles.
    const cachedDetail = wfDetailWorkflow && pageDataCache.workflowDetail.get(wfDetailWorkflow.id);
    if (cachedDetail) { wfDetailRun = cachedDetail.run; renderWfDetail(); }
    else if (wfDetailRows) wfDetailRows.innerHTML = '<div class="wf-skeleton-list"><div class="wf-skeleton-row"></div><div class="wf-skeleton-row"></div></div>';
    await wfLoadDetail();
  }
  async function wfLoadDetail() {
    if (!wfDetailWorkflow) return;
    const idAtStart = wfDetailWorkflow.id;
    if (wfDetailTitle) wfDetailTitle.textContent = wfDetailWorkflow.subject;
    try {
      const [wResp, runsResp] = await Promise.all([
        fetch('/api/workforce/hr-assistant/workflows').then((r) => r.json()),
        fetch('/api/workforce/hr-assistant/workflows/' + encodeURIComponent(wfDetailWorkflow.id) + '/runs').then((r) => r.json())
      ]);
      wfDetailWorkflow = (wResp.items || []).find((x) => x.id === wfDetailWorkflow.id) || wfDetailWorkflow;
      wfDetailRun = (runsResp.items || [])[0] || null;
      pageDataCache.workflowDetail.set(idAtStart, { run: wfDetailRun });
    } catch (err) { /* keep showing whatever was last known */ }
    // Never paint a resolved fetch for a workflow the owner has since
    // navigated away from (a different page, or a different workflow's
    // detail opened in the meantime).
    if (panelView !== 'workflowDetail' || !wfDetailWorkflow || wfDetailWorkflow.id !== idAtStart) return;
    renderWfDetail();
  }
  function renderWfDetail() {
    if (!wfDetailWorkflow) return;
    if (wfDetailSub) wfDetailSub.textContent = (wfDetailWorkflow.status === 'paused' ? 'Paused' : 'Next: ' + wfWhen(wfDetailWorkflow.nextRunAt)) + (wfDetailRun ? ' · run ' + wfWhen(wfDetailRun.runAt) : '');
    if (wfDetailActions) {
      wfDetailActions.innerHTML =
        (wfDetailWorkflow.status === 'paused'
          ? '<button type="button" class="wf-open-flows-btn" data-da="resume" title="Resume"><span class="wf-open-flows-btn-circle">▶</span></button>'
          : '<button type="button" class="wf-open-flows-btn" data-da="pause" title="Pause"><span class="wf-open-flows-btn-circle">⏸</span></button>') +
        '<button type="button" class="wf-open-flows-btn" data-da="edit" title="Edit"><span class="wf-open-flows-btn-circle">✎</span></button>' +
        '<button type="button" class="wf-open-flows-btn" data-da="delete" title="Delete"><span class="wf-open-flows-btn-circle">🗑</span></button>';
    }
    const rows = (wfDetailRun && wfDetailRun.records) || [];
    const c = (k) => rows.filter((x) => x.status === k).length;
    // PHASE 6 (2026-11) - a stuck STAGE is counted separately from a
    // stuck PARENT - the two can coexist on the same record.
    const stageNeedsCount = rows.filter((x) => x.stage && (x.stage.status === 'needs' || x.stage.status === 'noreply')).length;
    const fullyDoneCount = rows.filter(wfIsRecordFullyDone).length;
    if (wfDetailCounts) {
      wfDetailCounts.innerHTML = [
        ['Waiting', c('waiting') + c('sent')], ['Followed up', c('followed')], ['Detail asked', c('asked')], ['Waiting for attachment', c('waitingAttachments')], ['Done', fullyDoneCount],
        ['Needs you', c('needs') + c('noreply'), true],
        ['Their reply needs you', stageNeedsCount, true]
      ].map(([l, n, red]) => '<span class="cp' + (red && n ? ' red' : '') + '">' + l + ' <b>' + n + '</b></span>').join('');
    }
    if (wfDetailAlsoLog) wfDetailAlsoLog.textContent = (wfDetailRun && wfDetailRun.alsoLog) ? wfDetailRun.alsoLog : '';
    if (!wfDetailRows) return;
    if (!rows.length) { wfDetailRows.innerHTML = '<div class="wf-rem-empty">No run yet - it sends automatically at the scheduled time, or tap Run now from the list.</div>'; return; }
    wfDetailRows.innerHTML = rows.map((rec, i) => {
      const [lab, cls] = WF_STATE_LABELS[rec.status] || ['—', 's-pending'];
      let act = '';
      const rules = (wfDetailWorkflow && wfDetailWorkflow.plan && wfDetailWorkflow.plan.rules) || [];
      let lastReplySnippet = '';
      if (rec.status === 'needs' && rec.pendingApproval) act = '<button type="button" class="wf-send-mail-btn" data-da2="sendok" data-i="' + i + '">Approve &amp; send</button><button type="button" class="wf-send-mail-btn" data-da2="decline" data-i="' + i + '">Decline</button>';
      else if (rec.status === 'needs') {
        // The reply that came back unclear, plus one button per rule (the
        // owner tells SUBH which rule it actually meant) and a generic
        // fallback - matches the approved sample's own unclear-reply card
        // exactly ("a card for me with the reply, a button per rule and
        // Ask again").
        const lastReply = (rec.history || []).slice().reverse().find((h) => h.who !== 'SUBH' && !String(h.who || '').startsWith('SUBH '));
        lastReplySnippet = lastReply ? '<div class="wf-auto-hint" style="margin-top:6px">Their reply: "' + escapeHtml((lastReply.text || '').slice(0, 160)) + '"</div>' : '';
        act = rules.map((r, k) => '<button type="button" class="wf-send-mail-btn" data-da2="pickrule" data-i="' + i + '" data-k="' + k + '">' + escapeHtml(r.when || ('Rule ' + (k + 1))) + '</button>').join('') +
          '<button type="button" class="wf-send-mail-btn" data-da2="markdone" data-i="' + i + '">Mark done</button><button type="button" class="wf-send-mail-btn" data-da2="stop" data-i="' + i + '">Stop</button>';
      }
      else if (rec.status === 'noreply') act = '<button type="button" class="wf-send-mail-btn" data-da2="remind" data-i="' + i + '">Send another reminder</button><button type="button" class="wf-send-mail-btn" data-da2="stop" data-i="' + i + '">Stop</button>';
      else if (!['done', 'stopped', 'skipped'].includes(rec.status)) act = '<button type="button" class="wf-send-mail-btn" data-da2="stop" data-i="' + i + '">Stop</button>';
      const hist = (rec.history || []).map((h) => '<div><b>' + escapeHtml(h.who) + ':</b> ' + escapeHtml((h.text || '').slice(0, 220)) + '</div>').join('');
      // PHASE 6 (2026-11) - "Next stage" ("their reply") - its OWN status
      // chip and action buttons, rendered alongside (never instead of)
      // the parent's own - a record can have a stuck parent AND a stuck
      // stage at the SAME time, each needing its own action.
      let stageBlock = '';
      if (rec.stage) {
        const [slab, scls] = WF_STATE_LABELS[rec.stage.status] || ['—', 's-pending'];
        let sact = '';
        if (rec.stage.status === 'needs' && rec.stage.pendingApproval) sact = '<button type="button" class="wf-send-mail-btn" data-da3="sendok" data-i="' + i + '">Approve &amp; send</button><button type="button" class="wf-send-mail-btn" data-da3="decline" data-i="' + i + '">Decline</button>';
        else if (rec.stage.status === 'needs') {
          const parentRule = rules[rec.stage.ruleIndex];
          const subRules = (parentRule && parentRule.sub) || [];
          sact = subRules.map((sr, k) => '<button type="button" class="wf-send-mail-btn" data-da3="pickrule" data-i="' + i + '" data-k="' + k + '">' + escapeHtml(sr.when || ('Rule ' + (k + 1))) + '</button>').join('') +
            '<button type="button" class="wf-send-mail-btn" data-da3="markdone" data-i="' + i + '">Mark done</button><button type="button" class="wf-send-mail-btn" data-da3="stop" data-i="' + i + '">Stop</button>';
        } else if (rec.stage.status === 'noreply') sact = '<button type="button" class="wf-send-mail-btn" data-da3="remind" data-i="' + i + '">Send another reminder</button><button type="button" class="wf-send-mail-btn" data-da3="stop" data-i="' + i + '">Stop</button>';
        else if (!wfIsStageTerminal(rec.stage)) sact = '<button type="button" class="wf-send-mail-btn" data-da3="stop" data-i="' + i + '">Stop</button>';
        stageBlock = '<div class="wf-auto-task-head" style="margin-top:8px;border-top:1px dashed var(--wi-border,#ddd);padding-top:8px">' +
          '<div style="flex:1;min-width:0"><div class="wf-auto-task-subject">↳ Their reply</div></div><span class="status ' + scls + '">' + slab + '</span></div>' +
          '<div class="wf-auto-actions">' + sact + '</div>';
      }
      return '<div class="wf-auto-task-card"><div class="wf-auto-task-head"><div style="flex:1;min-width:0"><div class="wf-auto-task-subject">' + escapeHtml(wfRecordName(rec)) + '</div>' +
        '<div class="wf-auto-hint">first mail to ' + escapeHtml((rec.contact && rec.contact.name) || '—') + (rec.followUpCount ? ' · follow-ups ' + rec.followUpCount : '') + '</div></div><span class="status ' + cls + '">' + lab + '</span></div>' +
        lastReplySnippet + '<div class="hist">' + hist + '</div><div class="wf-auto-actions">' + act + '</div>' + stageBlock + '</div>';
    }).join('');
  }
  if (wfDetailActions) wfDetailActions.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-da]'); if (!b || !wfDetailWorkflow) return;
    const id = wfDetailWorkflow.id, action = b.dataset.da;
    if (action === 'pause') { await runButtonAction(b, () => postJsonOrThrow('/api/workforce/hr-assistant/workflows/' + encodeURIComponent(id) + '/pause', {}), () => { showWfToast('Paused.'); wfLoadDetail(); }, WF_TOAST_ERR); }
    if (action === 'resume') { await runButtonAction(b, () => postJsonOrThrow('/api/workforce/hr-assistant/workflows/' + encodeURIComponent(id) + '/resume', {}), () => { showWfToast('Resumed.'); wfLoadDetail(); }, WF_TOAST_ERR); }
    if (action === 'edit') { pushNav({ type: 'workflow', task: wfDetailWorkflow }); openWorkflowCreate(wfDetailWorkflow); }
    if (action === 'delete') { if (await showConfirmDialog('Delete this workflow? This can\'t be undone.', { confirmLabel: 'Delete' })) { await runButtonAction(b, () => fetchDeleteWorkflow(id), () => { showWfToast('Deleted.'); navBack(); }, WF_TOAST_ERR); } }
  });
  // Per-record actions use the SAME real routes the "Action needed" cards
  // (Phase 4/5) will also call - never a separate, second implementation.
  if (wfDetailRows) wfDetailRows.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-da2]'); if (!b || !wfDetailRun) return;
    const rec = wfDetailRun.records[+b.dataset.i]; if (!rec) return;
    const action = b.dataset.da2;
    const base = '/api/workforce/hr-assistant/workflows/' + encodeURIComponent(wfDetailWorkflow.id) + '/runs/' + encodeURIComponent(wfDetailRun.id) + '/records/' + encodeURIComponent(rec.key);
    if (action === 'sendok') { await runButtonAction(b, () => postJsonOrThrow(base + '/approve-send', {}), () => { showWfToast('Sent ✓'); wfLoadDetail(); }, WF_TOAST_ERR); return; }
    if (action === 'decline') { await runButtonAction(b, () => postJsonOrThrow(base + '/decline', {}), () => { showWfToast('Declined - nothing was sent.'); wfLoadDetail(); }, WF_TOAST_ERR); return; }
    if (action === 'markdone') { await runButtonAction(b, () => postJsonOrThrow(base + '/mark-done', {}), () => { showWfToast('Marked done.'); wfLoadDetail(); }, WF_TOAST_ERR); return; }
    if (action === 'stop') { await runButtonAction(b, () => postJsonOrThrow(base + '/stop', {}), () => { showWfToast('Stopped.'); wfLoadDetail(); }, WF_TOAST_ERR); return; }
    if (action === 'remind') { await runButtonAction(b, () => postJsonOrThrow(base + '/remind', {}), () => { showWfToast('Reminder sent.'); wfLoadDetail(); }, WF_TOAST_ERR); return; }
    if (action === 'pickrule') { await runButtonAction(b, () => postJsonOrThrow(base + '/resolve-unclear', { ruleIndex: +b.dataset.k }), () => { showWfToast('Resolved ✓'); wfLoadDetail(); }, WF_TOAST_ERR); return; }
  });
  // PHASE 6 (2026-11) - the SAME 6 actions, for a record's own STAGE
  // ("their reply") - separate `data-da3` buttons calling the separate
  // `/stage-*` routes, never the parent-level `/*` routes above.
  if (wfDetailRows) wfDetailRows.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-da3]'); if (!b || !wfDetailRun) return;
    const rec = wfDetailRun.records[+b.dataset.i]; if (!rec) return;
    const action = b.dataset.da3;
    const base = '/api/workforce/hr-assistant/workflows/' + encodeURIComponent(wfDetailWorkflow.id) + '/runs/' + encodeURIComponent(wfDetailRun.id) + '/records/' + encodeURIComponent(rec.key);
    if (action === 'sendok') { await runButtonAction(b, () => postJsonOrThrow(base + '/stage-approve-send', {}), () => { showWfToast('Sent ✓'); wfLoadDetail(); }, WF_TOAST_ERR); return; }
    if (action === 'decline') { await runButtonAction(b, () => postJsonOrThrow(base + '/stage-decline', {}), () => { showWfToast('Declined - nothing was sent.'); wfLoadDetail(); }, WF_TOAST_ERR); return; }
    if (action === 'markdone') { await runButtonAction(b, () => postJsonOrThrow(base + '/stage-mark-done', {}), () => { showWfToast('Marked done.'); wfLoadDetail(); }, WF_TOAST_ERR); return; }
    if (action === 'stop') { await runButtonAction(b, () => postJsonOrThrow(base + '/stage-stop', {}), () => { showWfToast('Stopped.'); wfLoadDetail(); }, WF_TOAST_ERR); return; }
    if (action === 'remind') { await runButtonAction(b, () => postJsonOrThrow(base + '/stage-remind', {}), () => { showWfToast('Reminder sent.'); wfLoadDetail(); }, WF_TOAST_ERR); return; }
    if (action === 'pickrule') { await runButtonAction(b, () => postJsonOrThrow(base + '/stage-resolve-unclear', { ruleIndex: +b.dataset.k }), () => { showWfToast('Resolved ✓'); wfLoadDetail(); }, WF_TOAST_ERR); return; }
  });

  // ---------- Pull-to-refresh (Task 2, 2026-11) ----------
  // Chrome's own pull-down refresh never reaches any page in here: every
  // one of them lives inside #hrAssistantPanel, a FIXED full-screen
  // overlay (see .wf-ai-panel's own comment) - the real document behind
  // it never scrolls, so the browser never even sees the gesture. This
  // reimplements the same gesture locally, scoped to each page's own
  // scrollable container, wired to that SAME page's own existing
  // data-reload function (never a full app/page reload, never a switch
  // to a different view) - same look as Chrome's own: a white circle
  // with an indigo circular arrow, following the finger, spinning while
  // the real reload is in flight.
  const WF_PTR_THRESHOLD = 70;
  const WF_PTR_MAX_PULL = 110;
  const WF_PTR_ARROW_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7"/><polyline points="21 3 21 9 15 9"/></svg>';
  function wfPtrIsInteractiveTarget(el) {
    return Boolean(el && el.closest && el.closest('input, textarea, select, [contenteditable="true"]'));
  }
  // `onRefresh` may return a promise (or not) - either way the indicator
  // stays spinning for at least 400ms, so a near-instant cached reload
  // never looks like a flicker instead of a real refresh.
  function attachPullToRefresh(container, onRefresh) {
    if (!container || container.__wfPtrAttached) return;
    container.__wfPtrAttached = true;
    if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
    const indicator = document.createElement('div');
    indicator.className = 'wf-ptr-indicator';
    indicator.innerHTML = WF_PTR_ARROW_SVG;
    container.prepend(indicator);
    let startY = 0, startX = 0, tracking = false, dragging = false, refreshing = false;
    container.addEventListener('touchstart', (e) => {
      if (refreshing || container.scrollTop > 0 || wfPtrIsInteractiveTarget(e.target)) { tracking = false; return; }
      const t = e.touches[0];
      startY = t.clientY; startX = t.clientX; tracking = true; dragging = false;
    }, { passive: true });
    container.addEventListener('touchmove', (e) => {
      if (!tracking || refreshing) return;
      const t = e.touches[0];
      const dy = t.clientY - startY, dx = t.clientX - startX;
      if (!dragging) {
        if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
        // Only engage for a predominantly vertical, downward drag - a
        // horizontal swipe (e.g. a scrollable button row) is left alone.
        if (dy <= 0 || Math.abs(dy) <= Math.abs(dx)) { tracking = false; return; }
        dragging = true;
        indicator.classList.add('wf-ptr-dragging');
      }
      if (container.scrollTop > 0) { tracking = false; dragging = false; indicator.classList.remove('wf-ptr-dragging', 'wf-ptr-ready'); indicator.style.opacity = '0'; indicator.style.transform = 'translateY(0)'; return; }
      // "ready" is tied directly to the RAW finger distance (dy) - the
      // literal "~70px" threshold from the request. The indicator's own
      // on-screen travel is mildly damped and capped (WF_PTR_MAX_PULL) so
      // it never races far ahead of the finger on a very long pull, but
      // that's purely cosmetic and never shifts the trigger point itself.
      const pull = Math.min(WF_PTR_MAX_PULL, dy * 0.85);
      const progress = Math.min(1, dy / WF_PTR_THRESHOLD);
      indicator.style.opacity = String(progress);
      indicator.style.transform = 'translateY(' + pull + 'px) rotate(' + (progress * 360) + 'deg)';
      indicator.classList.toggle('wf-ptr-ready', dy >= WF_PTR_THRESHOLD);
      e.preventDefault();
    }, { passive: false });
    function wfPtrFinishDrag() {
      if (!dragging) { tracking = false; return; }
      const wasReady = indicator.classList.contains('wf-ptr-ready');
      dragging = false; tracking = false;
      indicator.classList.remove('wf-ptr-dragging', 'wf-ptr-ready');
      if (!wasReady) { indicator.style.opacity = '0'; indicator.style.transform = 'translateY(0)'; return; }
      refreshing = true;
      indicator.classList.add('wf-ptr-spinning');
      indicator.style.opacity = '1';
      indicator.style.transform = 'translateY(' + WF_PTR_THRESHOLD + 'px)';
      const startedAt = Date.now();
      Promise.resolve().then(onRefresh).catch(() => {}).then(() => {
        const wait = Math.max(0, 400 - (Date.now() - startedAt));
        setTimeout(() => {
          indicator.classList.remove('wf-ptr-spinning');
          indicator.style.opacity = '0';
          indicator.style.transform = 'translateY(0)';
          refreshing = false;
        }, wait);
      });
    }
    container.addEventListener('touchend', wfPtrFinishDrag, { passive: true });
    container.addEventListener('touchcancel', wfPtrFinishDrag, { passive: true });
  }
  // One scrollable container per SUBH page named in the request, each
  // wired to that SAME page's own existing reload function - never a
  // fresh/duplicate fetch path, so a pull-refresh can never drift from
  // what that page's own badge/poll logic already considers "fresh".
  // "Mails" has no real data source yet (showCommsMail's own static
  // placeholder) - still wired for a consistent gesture everywhere, it
  // just re-shows the same placeholder. The Create/Edit Automated Task
  // form (#hrAutoPage) and a single reminder's own detail page are
  // intentionally NOT included - mid-edit content should never be
  // silently replaced by a pull gesture.
  // LIVE BUG FIX (2026-11), direct instruction, item 8 - the 8 SUBH-
  // Settings sub-pages (hrSiteAliasesPage/hrDeptAliasesPage/
  // hrCompanyDetailsPage/hrLetterSettingsPage/hrDataBackupsPage/
  // hrSettingsHistoryPage/hrHolidaysPage - hrAiUsagePage was never in this
  // list to begin with) are deliberately REMOVED from here: this custom
  // gesture must never fire on them at all, so Chrome's own native
  // pull-to-refresh can reach them instead. TASK 4 (2026-11) + its
  // follow-up moved all 8 out to normal top-level .wf-view pages, which
  // already get native document scroll by default - this map stays
  // exactly as it was (none of the 8 were ever in it to remove).
  const WF_PTR_REFRESH_BY_ID = {
    hrAssistantMessages: () => pollCommsSummary(),
    hrHubPage: () => showHub(),
    hrRemPage: () => loadRemindersPage(activeRemFilter),
    hrAutoListPage: () => loadAutomationsBadgeAndList(true),
    hrCommsHubPage: () => loadCommsPage(),
    hrCommsMailPage: () => { showCommsMail(); return Promise.resolve(); },
    hrCommsWaAllPage: () => loadWaAllFirstPage(),
    hrOpenFlowsPage: () => loadOpenFlows(),
    hrAttendanceRequestsPage: () => loadAttendanceRequests(),
    hrActionNeededPage: () => loadActionNeeded(),
    hrTemplatesPage: () => loadTemplatesPage(),
    hrConvoPage: () => reloadConversation(),
    // LIVE INCIDENT (2026-11, direct instruction) - "pull-to-refresh...
    // must work like other pages" - Delivery log is a .wf-comms-page
    // sibling of every other page already in this map (WhatsApp
    // conversations/Attendance Requests/Action needed/Templates) but was
    // simply never added when it shipped, so this gesture silently did
    // nothing on it (and, being a panel sub-page rather than a top-level
    // .wf-view, Chrome's own native pull-to-refresh can't reach it
    // either - this custom gesture IS the "pull to refresh" for pages
    // shaped like this one).
    hrDeliveryLogPage: () => loadDeliveryLogPage(true)
  };
  Object.keys(WF_PTR_REFRESH_BY_ID).forEach((id) => {
    const el = document.getElementById(id);
    if (el) attachPullToRefresh(el, WF_PTR_REFRESH_BY_ID[id]);
  });
})();
