Checklist niche dilam. Age eta docs/attendance-payroll/ROADMAP.md-e HUBOHU save koro (commit koro) — porer session/compaction-e ekhan theke porbe. Tarpor ei order-e kaj koro.

A5 — Face punch flicker fix (baki angsho):
- "2-3 sec window" = EK attempt: window-e client 3-5 frame batch kore 1-2 bar server-e pathabe; cooldown (10 fail) + spoof counter shudhu window shesh-e +1, window-er bhitorer silent retry gona na.
- Sticky match: match/verified hole ek-du kharap frame-e status bad-e jabe na; fvSync-e fs1→bad instant flip na.
- "Unauthorized face found…" shudhu ~2-3 sec sposhto mismatch-er por.
- Verified hole camera overlay guidance hide (ekhon "Verified" + "Face not clear" eksathe dekhay — bug). "Verified" dekhiye punch atke thake (Cancel-e) — fix.

D23 — Device reset message: /attendx?reason=device-reset pele login page-e "Your device was reset by HR. Please log in again." (demo style).

D23b — AttendX profile sheet: "Demo sign-in" button-er jaygay "Logout" (session clear → login page); "Demo sign-in" production-e kokhono na. Approver text: HOD-1 ID thakle "Approver: <naam> (HOD)", na thakle "Approver: HR" ("no HOD set" soriye).

C14 — Console write-hooks (apConsoleBridgeWrite.js, demo-copy console; existing API reuse; prottek group-e afterWrite scoped refetch + spinner + server permission + audit + test):
  1. Shift rules: saveShift, delShift, saveGrp, delGrp, setAssign, bulkShift, restore (effective-from version)
  2. Holidays: addHol, delHol, renHol, typHol
  3. Office locations: addSite, delSite, setSite, setRad, setUnit, pinHere
  4. Face: fregSave, faceDel (descriptor only) + Matching settings (faceTh, livenessMode ai/ai_strict, spoofMode shadow/enforce; "Off" nei)
  5. Access: addHr, setHrRole, toggleHr
  6. Policy: setPol — strict whitelist + type/range validation + audit (unknown key → 400)
  7. Payroll: doStep (run/lock) + exports (CSV, Payroll/Owner only, audit)
  (Done already: act, assignLeave, coAct, odrApprove/Reject/Notify, odaGrant/Revoke, cancel/resubmit, Add/Delete dept hidden, wish hidden.)

C16 — Demo-copy console-e approved patch (demo design-e): Salary Master upload/edit (Payroll/Owner only), Device card (View/Reset), Flagged punches (Clear/Block/Unblock, cooldown + suspected soho).

D24 — AttendX spinner (local helper + demo .spin): Send code, Verify, Apply (leave/WFH), Submit, Cancel, Resubmit, Outdoor request — disable + spinner, error-e enable + message.

C19 — Attendance & Payroll section-er LOOK = WI software-er baki menu-r moto: scoped theme layer (.ap-section) — font family/size, text color, card, button, input/dropdown, table, chip, spacing WI token-e. Demo HTML/JS/structure/content bodlabe na. WI-r baki page-e effect na.

C20 — Acceptance: (a) feature/content parity — prottek view-e demo-r sob field/button/column/label/filter ache, click-flow result same (leave approve, WFH approve, leave assign, shift edit + effective-from, holiday add, office location add, face register, section access, payroll run, reports export, outdoor approve); (b) style-check screenshot — prottek view WI-r 2-ta existing page-er pashe, 390px + 1440px, docs/attendance-payroll/screenshots/style-check/. PROGRESS_REPORT-e table.

C21 — WI menu "Attendance & Payroll" → demo-copy console mount-er exact diff (file, line) AMAKE DEKHABE — anumoti chara mount na. Tarpor hand-built console unused (delete na).

A8 — Shadow mode: DONE (Round 29). Pilot-er por 1-2 soptaho-r data diye final threshold report.

Niyom: prottek commit-e related suite + full gate 1x; prottek group shesh-e full gate 3x. Port 3000 server stop/restart korbe na (lagle amake bolo); test-e alada port + temp store/temp CSV. Push/deploy na. Prottek group shesh-e chhoto report.
