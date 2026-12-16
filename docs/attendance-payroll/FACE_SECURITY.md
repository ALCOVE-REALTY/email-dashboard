# AttendX Face Punch — Threat Model & Gap Analysis (2026-12-10)

Scope: the 17 items Subhodeep listed after confirming the 18:04 AR000356 incident fix
(cross-frame identity consistency, commit `632c198`) live. Doc only — no code in this
file. Every proposed fix below uses only what's already in this repo (Node,
onnxruntime-node, face-api.js, Redis via `apStore`) or SFace/YuNet (Apache-2.0,
self-hosted, already benchmarked) — nothing paid, nothing third-party-hosted.

Priority buckets are exactly the two Subhodeep named: **Go-live-er age** (before
go-live) or **Pilot-er por** (after pilot). ETA is implementation time only (coding +
its own tests + 1 clean gate), not calendar time waiting on anything else.

---

## Jaliyati (attack scenarios)

### 1. Onyo manush-er live face

- **Ekhon ache**: Cross-frame identity consistency (`faceTemplateService.
  assessFrameIdentityConsistency`, threshold 0.55, **enforced**) — closes the exact
  18:04 incident shape (frame 1 genuine, frames 2-3 swapped). Best-of-N matching
  itself (`verifyMatchBestOfN`) still only checks each frame against the STORED
  template with face-api.js's own recognition model (EER ~3.53% but FRR 22.79% @ FAR
  0.01% per the LFW benchmark — the worst of the 3 benchmarked models at the strict
  operating point).
- **Ki korte hobe**: SFace + YuNet migration (chosen production model — best FRR @
  FAR 0.01%, ~50ms, Apache-2.0). Port `faceTemplateService`'s descriptor compare +
  `demo-engine.js`'s capture path from face-api.js's 128-float descriptor to SFace's
  128-float embedding (same shape, different model/weights — `onnxruntime-node`,
  already user-approved for `antiSpoofService.js`). Validate against the existing
  Python benchmark's own output on 300 real images before switching the live
  threshold. `AP_FACE_ENCRYPTION_KEY`-encrypted storage, duplicate-rejection, and
  multi-template logic are all model-agnostic — unchanged.
- **Priority**: Go-live-er age (this IS the production face-matching engine; the
  current model's own FRR number is the single biggest false-reject risk at launch).
- **ETA**: 1-2 days (already scoped in the prior session — Node port + 300-image
  validation + threshold calibration + full gate).

### 2. Photo/video/screen (presentation attack)

- **Ekhon ache**: A real server-side passive liveness model (MiniFASNet via
  `antiSpoofService.js`, Apache-2.0, already running) scores every submitted frame.
  Majority-vote decision (`punchService.js` line ~492) with a frame-quality gate
  (`assessFrameQuality`) so a dark/blurry genuine frame is never scored at all. An
  active step-up challenge mechanism **already exists and is wired**
  (`challengeTokenService.js` + `punchService.js` lines 460-482) — single-use,
  30s-TTL, server-issued left/right head-turn token, yaw-swing verified server-side.
  **Gap**: the challenge only fires when `policy.livenessMode === 'ai_strict'`, and
  even then unconditionally ("regardless of score"), never tied to a borderline band
  — exactly backwards from what was asked ("step-up shudhu borderline-e"). In the
  DEFAULT mode (`'ai'`), the challenge path is never reached at all. Also,
  `policy.spoofMode` defaults to `'shadow'` — a clear spoof-suspected verdict never
  blocks a punch today in production (only logs + HR-visible flag), by original
  design, pending real calibration data.
- **#2a SUPERSEDED (2026-12-13, direct instruction)** — this item's original plan
  ((a) below) assumed a single avg-score band (`livenessChallengeScore <= avgScore <
  livenessPassScore`) for default `'ai'` mode. That band was real when this doc was
  written, but the later **Round 29 calibration-driven redesign**
  (`policyService.js`'s own comment, `punchService.js` lines 508-532) replaced it:
  real AR000356 calibration data showed a genuinely-live face in low light and a
  held-up photo occupy badly overlapping avg-score ranges, so no single band could
  separate them. Default mode now decides liveness via a **per-frame majority
  vote** against `livenessMajorityThreshold` instead — `livenessChallengeScore`/
  `livenessPassScore` apply ONLY to `'ai_strict'`'s own hard-floor-then-challenge
  flow now, not to default mode at all. Asked Subhodeep how to redefine "borderline"
  for the majority-vote model before writing any step-up-wiring code (a real
  security-model ambiguity, not a mechanical wiring job) — decision: **the
  majority-vote + shadow/enforce flagging IS the borderline-handling mechanism
  already; no new step-up path is added to default mode.** This item is closed as
  superseded, not implemented. HR can still opt a site/employee into `'ai_strict'`
  (always-on active challenge) directly if a specific case needs stronger
  assurance - that existing escalation path is unchanged and sufficient.
- **Ki korte hobe**: ~~(a) wire the EXISTING challenge mechanism into default `'ai'`
  mode for a borderline band~~ — superseded, see above, not building this. (b) once
  shadow-mode data (already being logged) shows a safe threshold, flip `spoofMode`
  to `'enforce'` in production — **a separate, explicit decision requiring
  Subhodeep's own OK, never silently flipped** (already a hard rule in CLAUDE.md's
  Owner data safety / this feature's own earlier approval) - this half is
  UNCHANGED/still pending, pilot-gated.
- **Priority**: (a) CLOSED (superseded, no code). The `spoofMode: 'enforce'` flip
  itself (b) is gated on real pilot data, so it's **Pilot-er por** by necessity, not
  preference — flagging this
  split explicitly so "Go-live-age" doesn't wrongly imply enforce-by-launch.
- **ETA**: (a) 0 — closed, no code. (b) 0 new code — a policy value change once data supports it.

### 3. Virtual camera (OBS/ManyCam) / injected video

- **Ekhon ache**: Nothing. `getUserMedia({video:{facingMode:'user', width:{ideal:480},
  height:{ideal:480}}, audio:false})` in `demo-engine.js` has no device/label
  filtering at all — any `MediaStream` the browser offers (a real camera, a virtual
  camera driver, an injected stream) is accepted identically.
- **Ki korte hobe**: `navigator.mediaDevices.enumerateDevices()` + reject a
  `videoinput` whose `label` matches known virtual-camera signatures ("OBS",
  "ManyCam", "Virtual", "DroidCam", "Snap Camera", ...) — a real, if inherently
  incomplete, blocklist (a sophisticated attacker can rename a virtual device). Pair
  with "desktop-only blocked" (AttendX is meant mobile-only in production; a
  `navigator.userAgentData`/UA-string mobile check already has a natural home
  alongside this). Explicitly exempt local dev (same `apStore.isLocalStoreEnabled()`
  convention Fix B just used) so testing isn't broken.
- **Priority**: Pilot-er por — lower urgency (mobile-only app, desktop punch is
  already meant to be blocked for a different, structural reason), and a
  label-blocklist has real false-positive risk (a legitimately-named "Virtual Webcam"
  driver bundled with some real laptops) worth getting right with production device
  data rather than guessing now.
- **ETA**: 3-4 hours once prioritized.

### 4. Request replay/tampering

- **Ekhon ache**: `attemptId` is CLIENT-generated (`Date.now().toString(36) +
  Math.random()...`, `demo-engine.js`'s `CAM.attemptId`) — used only for
  rejection-dedup counting (`shouldCountRejectionForAttempt`), never as a real
  anti-replay credential. No server-issued, single-use, short-TTL nonce exists for
  the punch request itself (the challenge-token mechanism in item 2 is the closest
  precedent, but scoped only to `ai_strict`'s active-liveness path). Server time is
  already authoritative for the punch TIMESTAMP (handover's own rule, confirmed
  unchanged) — the gap is specifically a captured-and-replayed face+GPS payload, not
  timestamp tampering.
- **Ki korte hobe**: a new `attemptNonceService.js` (same `apStore` Redis convention
  as `challengeTokenService.js` — literally the same shape, generalized): server
  issues a nonce when the punch sheet opens (`POST /api/attendx/punch/nonce` or
  folded into whatever opens the sheet today), single-use + 30-60s TTL, required on
  the real `recordPunch` call, consumed exactly once. Client score (face dist,
  liveness score) is already never trusted as-is (server re-verifies everything) —
  this closes the one remaining gap: a captured, byte-identical request being
  resubmitted later.
- **Priority**: Go-live-er age — a structural anti-replay gap on the actual
  authentication path, cheap to close (small, self-contained new file + one route
  wire-up), no dependency on pilot data.
- **ETA**: 3-4 hours.

### 5. Fake GPS app

- **Ekhon ache**: `officeLocationService.nearestLocation` computes Haversine
  distance + accuracy slack (`Math.min(accuracyM, 50)`) against the geofence radius.
  **Gaps, confirmed by reading the function directly**: no MINIMUM accuracy
  threshold — a wildly inaccurate reading (e.g. `accuracyM: 5000`) is silently capped
  at 50m slack rather than rejected outright; no impossible-speed-jump check between
  an employee's consecutive punches (nothing compares this punch's location/time
  against their own last punch); no IP-location cross-check at all (no IP is even
  captured in the punch record today, confirmed via `punchService.recordPunch`'s
  param list).
- **Ki korte hobe**: (a) reject (not just cap) when `accuracyM` is above a sane
  ceiling (e.g. >100m — a mock-GPS app often reports suspiciously PERFECT accuracy,
  not bad accuracy, so this alone is weak — see (b)); (b) impossible-speed check: on
  each punch, compare against this employee's own immediately-prior punch
  (lat/lng/server-timestamp, already stored) — flag (not necessarily hard-block, to
  avoid false-positives from GPS drift) if implied speed exceeds a generous ceiling
  (e.g. 150 km/h); (c) capture the request's IP (Express already has `req.ip`/
  `x-forwarded-for` via whatever reverse proxy Alcove Deploy uses) and store it on
  the punch record for HR's own visual cross-check — a full IP-geolocation lookup is
  explicitly OUT (would require a third-party/paid geo-IP service or a periodically-
  updated free GeoLite2-style database file bundled into the repo, more effort than
  this item's own risk currently justifies).
- **Priority**: Go-live-er age for (a)+(b) (cheap, closes an easy, genuinely-exploitable
  gap — fake-GPS apps are trivially installable). (c) (IP capture + HR display, no
  lookup) is Go-live-age too, pure plumbing. A real IP-geolocation database is
  Pilot-er por (meaningfully more effort, lower incremental value until real abuse
  patterns are seen).
- **ETA**: (a)+(b)+(c) ~ 4-5 hours combined.

### 6. Buddy punching via shared phone

- **Ekhon ache**: BOTH pieces named are already done. Device binding
  (`deviceBindingService.js`) is a real atomic store-level claim (`SET...NX`, works
  across multiple instances) — confirmed re-implemented this way earlier this
  session, with a concurrent-2-login regression test. Face anti-buddy-punching
  (`faceTemplateService.findNearestOther`, run at both registration AND every punch
  via `verifyMatchBestOfN`) rejects a live face that's a closer match to a DIFFERENT
  employee's template than to the claimed one's.
- **Ki korte hobe**: nothing new.
- **Priority**: n/a (done).
- **ETA**: n/a.

### 7. Brute force

- **Ekhon ache**: Done. `FACE_FAIL_MAX = 10` fails within `FACE_FAIL_WINDOW_SECONDS
  = 600` (10 min) triggers `FACE_LOCK_MS = 5 * 60 * 1000` (a 5-min cooldown), with
  `listCurrentlyLocked()`/`clearFaceLock()` giving HR visibility + a manual override
  (confirmed directly in `punchService.js`).
- **Ki korte hobe**: nothing new.
- **Priority**: n/a (done).
- **ETA**: n/a.

---

## Genuine user shomossa (bhul reject jate na hoy)

### 8. Kom alo / blur / backlight

- **Ekhon ache**: Done. `antiSpoofService.assessFrameQuality` (brightness ≥40,
  contrast ≥10, majority-of-frames rule) returns `requiresBetterLight: true` with a
  friendly "Face not clear — move to better light" message, BEFORE any liveness
  verdict runs, and is never counted as a real attempt (no fail-counter increment).
- **Ki korte hobe**: nothing new (the cutoffs are explicitly a conservative starting
  point per the file's own comment — revisit numbers once shadow-mode brightness
  data exists, not a structural gap).
- **Priority**: n/a (done; numeric recalibration is a data-driven follow-up, not a
  gap).
- **ETA**: n/a.

### 9. Ek-er beshi face frame-e (multiple faces)

- **Ekhon ache**: Nothing. The real production punch capture (`demo-engine.js`
  lines 251-252) and the mobile AttendX app (`public/js/attendx.js` line 457) both
  call face-api.js's `detectSingleFace` — this silently returns only the
  HIGHEST-SCORING face when 2+ are present, with no signal to the caller that a
  second face existed at all. Registration (`attendance-payroll.js` line 1156) uses
  `detectAllFaces` across several input sizes but also just picks a "best" single
  result, never rejecting on a count > 1.
- **Ki korte hobe**: switch capture paths to `detectAllFaces`, check
  `detections.length`, and reject with "Only one face please" whenever ≥2 are found
  above a sane confidence floor (avoids false-triggering on a blurry background
  face/poster) — client-side guidance message (fast, no round-trip) PLUS a
  server-side re-check (the server already receives frame-level data server-side via
  `antiSpoofFrames`/`faceDescriptors` — a `facesDetected` count per frame, sent
  alongside, closes the "client lied" gap the same way every other check here does).
- **Priority**: Go-live-er age — cheap, and a 2nd person in frame during a punch
  (shoulder-surfing a colleague, or someone else simply visible behind the
  employee) is a real existing report-ability gap for HR, not just a cosmetic
  message.
- **ETA**: 3-4 hours (client capture-path change + server facesDetected check + test).

### 10. Mask / sunglasses / cap

- **Ekhon ache**: Nothing explicit. No occlusion detection anywhere — relies purely
  on the match score naturally dropping for an occluded face, which gives a generic
  "Unauthorized face found" rather than an actionable message, and risks a
  frustrating false reject with no guidance.
- **Ki korte hobe**: face-api.js's own landmark output (already computed for every
  frame, for yaw in the active-challenge path) exposes eye/mouth/nose landmark
  confidence — a simple landmark-visibility heuristic (e.g. mouth/nose landmarks
  missing or low-confidence) can trigger "Please remove mask/glasses" BEFORE running
  the match/liveness pipeline at all, same "friendly retry, never counted" shape as
  item 8's brightness gate.
- **Priority**: Go-live-er age — cheap (reuses data already being computed), and
  directly reduces false-reject frustration at launch, which is exactly the kind of
  support-ticket risk a pilot rollout is sensitive to.
- **ETA**: 4-5 hours (needs a little live tuning of the landmark-confidence cutoff,
  same caveat item 8's brightness numbers carry).

### 11. Chehara bodlano (appearance drift)

- **Ekhon ache**: Partial. Multi-template support
  (`MAX_TEMPLATES_PER_EMPLOYEE = 3`, oldest auto-dropped) already tolerates a
  reasonable range of drift across re-registrations, and HR already has a manual
  "Remove + register fresh" reset path. **Gap**: nothing proactively tells HR a
  specific employee's match scores are trending down over time — drift is only ever
  discovered reactively (the employee starts failing/complaining).
  `record.face.frameConsistencyMax`/liveness scores are already stored per punch
  (this session's own Fix A), so the raw data to compute a trend already exists.
- **Ki korte hobe**: a scheduled (existing periodic-tick convention, e.g.
  `whatsappPollScheduler.js`'s daily tick pattern) job computing each employee's
  rolling N-punch average match distance; flag (HR-visible card, same convention as
  `ap_audit`/Flagged Punches) when it crosses a drift threshold, suggesting
  re-registration.
- **Priority**: Pilot-er por — needs real production score history to set a
  meaningful drift threshold; building it on zero real data risks a noisy, useless
  alert.
- **ETA**: ~1 day once pilot data exists.

### 12. Registration quality gate

- **Ekhon ache**: Partial. `attendance-payroll.js` (HR-supervised registration UI)
  already enforces face-size (`box.width / minSide >= 0.18`) and detector-score
  (`r.detection.score >= 0.6`) before allowing Save, with a clear quality-score
  readout. **Gaps**: no explicit single-face-only reject at registration time (same
  underlying gap as item 9, here at an even more consequential moment — a bad
  registration template poisons every future punch); no guided "3 angles" capture
  flow — multi-template support exists, but only accumulates ad hoc across separate,
  unguided re-registration events, never a single structured session.
- **Ki korte hobe**: (a) reuse item 9's multi-face detection at registration too
  (same fix, same commit scope makes sense); (b) a simple 3-step guided capture
  (center → turn-left → turn-right, reusing the EXISTING yaw-computation code the
  active-challenge path already has) that saves all 3 as the initial template set in
  one HR-supervised session, rather than relying on separate future re-registrations
  to accumulate angle diversity.
- **Priority**: Go-live-er age — registration quality is the single input with the
  most leverage over both false-accept and false-reject rates at launch; (a) is
  shared work with item 9.
- **ETA**: (a) covered by item 9's own estimate. (b) 1 day (new guided UI flow).

### 13. Network fail majhe punch

- **Ekhon ache**: Done. `punchService.js`'s existing same-type-punch dedup window
  (`SPAM_WINDOW_MS = 60 * 1000`, confirmed directly) treats a retried punch of the
  same type within 60 seconds as a duplicate tap/retry, not a second real punch —
  this already covers "network dies mid-request, employee retries" without creating
  a duplicate attendance record.
- **Ki korte hobe**: nothing new structurally. A clearer CLIENT-side error message on
  a genuine network failure (distinct from "duplicate ignored") is a pure UX polish,
  not a safety gap.
- **Priority**: n/a (core safety already done); the UX polish is Pilot-er por at most.
- **ETA**: n/a / ~1 hour if the UX polish is wanted.

### 14. Jomoj / lookalike (twins)

- **Ekhon ache**: Partial. The SAME anti-buddy-punching nearest-other check (item 6)
  that blocks Person B punching in as Person A also structurally helps against a
  twin — but today it's a binary accept/reject, with no SPECIFIC "this was a close
  call against a DIFFERENT employee's template" flag distinct from the existing
  spoof-suspicion flag HR already reviews (`punchFlagService.listFlaggedPunches`).
- **Ki korte hobe**: when `findNearestOther`'s best distance is within some margin of
  the actual accept threshold (a genuine near-miss, not an outright reject), log it
  as its own flagged-punch reason (e.g. `near_match_other_employee`) for HR's
  existing Flagged Punches review — reusing the whole existing flag/review UI, just
  a new reason code feeding it.
- **Priority**: Pilot-er por — the practical risk is already substantially mitigated
  by item 6's existing hard block; this is a refinement for HR visibility, not a new
  security boundary, and benefits from real near-miss data to tune the margin.
- **ETA**: 3-4 hours once prioritized.

---

## System

### 15. Reason code prottek attempt-e

- **Ekhon ache**: Done. Every rejection already carries one of 13 distinct,
  structured reason codes via `logRejection` (confirmed via direct grep of every
  call site): `no_gps`, `blocked`, `rate_limited`, `no_open_in`, `not_registered`,
  `face_changed_during_capture`, `face_error`, `face_no_match`, `liveness_error`,
  `spoof_detected`, `challenge_expired`, `challenge_failed`,
  `spoof_suspected_shadow`, `outside_location`. A weekly HR "suspicious report"
  digest using this data does NOT yet exist (see item 17 — the per-attempt coding is
  done, the aggregation/report is not).
- **Ki korte hobe**: nothing new for the per-attempt coding itself.
- **Priority**: n/a (per-attempt part done; the weekly-report part is item 17).
- **ETA**: n/a.

### 16. Attack regression suite

- **Ekhon ache**: Partial. This session's own fix added real, specific regression
  tests for the face-swap/cross-frame-consistency bug and the local spoof-enforce
  override (`check-attendance-payroll-phase3.js`, 196/196 passing) — but there is no
  SINGLE suite systematically covering every one of these 17 threat-model cases
  end-to-end; most of the newly-proposed items above (9, 10, 4, 5, etc.) have no
  test today because the feature itself doesn't exist yet.
- **Ki korte hobe**: as each item above is implemented, its own deterministic
  regression test lands in the SAME commit (per the branch's own standing gate
  cadence) — no separate "write the whole suite later" step. Once items 1-14 above
  are implemented, a short NAMED checklist section (e.g.
  `check-attendance-payroll-face-security.js`) consolidating one test per item
  (many will just be references to tests already added inline) gives a single
  place that maps 1:1 to this doc, so a future change can't silently regress a
  named threat case without a reviewer noticing which one.
- **Priority**: Go-live-er age for "test lands with its own fix" (already the
  existing branch convention, not new work). The CONSOLIDATED named-mapping suite
  specifically is Go-live-er age too, but naturally sequenced LAST (it's a thin
  index over tests that land throughout implementing items 1-14, not something to
  write before those tests exist).
- **ETA**: ~2-3 hours for the consolidated index suite itself, done after the other
  items land.

### 17. Weekly metric

- **Ekhon ache**: Nothing. No digest/metrics job exists anywhere in
  `src/attendancePayroll/` (confirmed via grep for weekly/digest/metric across every
  file in that directory) — reject rate, flag rate, and avg match score are each
  individually computable from existing stored data (`logRejection` entries,
  `punchFlagService` records, `record.face.frameConsistencyMax`/dist on every punch)
  but nothing aggregates or alerts on them today.
- **Ki korte hobe**: a weekly scheduled job (reusing the existing periodic-tick
  pattern) computing: reject rate (rejections / total attempts), flag rate (flagged
  / total punches), avg match score — over the trailing 7 days, compared against the
  PRIOR 7 days; alert (an existing-style Action-needed card, or a WhatsApp note to
  Subhodeep via the already-existing gateway) only on a meaningful jump, never a
  routine weekly ping with nothing notable to say.
- **Priority**: Go-live-er age for the underlying per-attempt data capture (already
  done, item 15) and a MINIMAL version of this (a simple computed number on an
  existing admin page, no alerting) directly supports the already-agreed "3-5 din
  por real shadow-mode data dekhe threshold tighten korbo" plan from Fix A — so a
  bare read of this data should exist before go-live. The alerting/trend-comparison
  layer on top is Pilot-er por (needs a real baseline week to compare against
  meaningfully).
- **ETA**: minimal version (a number on a page) ~3 hours; full weekly-alert version
  ~1 day, after a pilot baseline week exists.

---

## Punch performance budget (2026-12-15, direct instruction)

The punch flow has a real, enforced latency budget, verified by
`scripts/check-attendance-payroll-punch-perf-ui.js` (registered in the gate's
`UI_CHECKS`):

- **Tap → camera preview**: under 0.7s.
- **Tap → verified result**: under 2s.

These targets are met by keeping every slow step OFF the tap's own critical
path, never by weakening any check above:

- Face-api models (items 9-12's own detection/landmark/recognition models)
  preload and warm up during the app's idle app-load window, never at tap -
  `faceLoad()` is memoized, so a tap only ever awaits an already-resolved
  promise.
- `getUserMedia()` and the one-time punch nonce fetch (item 4's own
  anti-replay token) both start in the SAME tap handler, in parallel with
  each other and with GPS - never one gating the other.
- GPS (item 5's own accuracy/geofence check) is served from a continuously-
  updated background watch when a fix is both fresh (≤8s old) and already
  accurate enough per `policy.gpsMaxAccuracyM` - the exact same accuracy/
  geofence check a brand-new fix would have to pass runs either way; this
  only skips the GPS hardware round-trip itself, never the check.

**Rule for every future addition to this flow**: a new security/UX step
(another frame check, a second challenge, a new consent gate, etc.) MUST
join this same parallel-start shape - kicked off alongside camera/GPS/nonce,
never inserted as a further sequential `await` in the tap handler or in
`startCam()`'s existing await chain. `check-attendance-payroll-punch-perf-ui.js`
enforces this structurally: it asserts the models are warm before any tap,
that `getUserMedia()` is literally the first call a tap makes, and that
camera + nonce genuinely overlap in wall-clock time (not just call order) -
a sequential regression anywhere in this path fails that suite loudly,
before it ever reaches a real phone.

**Server-side component of the budget (item C3, 2026-12, found live)**: the
2s target above was being silently blown past on the SERVER side, not the
client - `punchService.js`'s Face B adaptive wait (the SAME-response "did the
background SFace check finish in time" race) was `SFACE_ADAPTIVE_WAIT_MS =
3000`, meaning the HTTP response itself could sit blocked for a full 3
seconds, directly matching a live-reported "Verifying…" taking 3-4s. Cut to
`500`ms: a fast SFace run still gets its verdict in the same response (no
behavior change for that case); anything slower now correctly, and much
sooner, falls back to `{status:'pending'}` with the SAME background verify
still running to completion and updating the record exactly as before - this
is a pure response-latency knob, not a security control, so reducing it
never skips or weakens SFace verification itself, only how long the client
waits to hear the immediate verdict vs. seeing it update shortly after. The
success-screen hold (`fvSuccess`'s own `setTimeout` before auto-closing) was
separately found hardcoded to 2200ms in both the demo and real punch paths -
cut to 800ms, matching this budget's own target.

**Still open**: the right STEADY-STATE value for `SFACE_ADAPTIVE_WAIT_MS`
depends on real SFace per-frame timing on actual pilot hardware (ROADMAP
B12's Xeon benchmark, not yet run) - 500ms is a deliberately conservative
interim value, not a measured one. Real phone measurement of the full
tap-to-verified number (client steps above + this server component) is
still the user's own to do, per the standing note below.

Post-pilot (not required before go-live): log real punch timing server-side
in a daily summary (building on `punchService.js`'s existing non-production
`[punch-timing]` per-attempt console breakdown) so a slow stage can be
caught in aggregate, not just spotted ad hoc.

---

## SFace verify queue — restart-safety and the retry/give-up deadline (2026-12-15, direct instruction)

Face B (the async SFace/YuNet background re-verify, `sfaceVerifyQueueService.js`)
never un-accepts an already-recorded punch — face-api's own Best-of-N verdict
already accepted it before the punch was ever saved. Its own job is purely to
flag a genuine mismatch for HR review, never silently, and never to leave a
job pending forever.

- **Restart-safe by construction**: every job is persisted to the store the
  instant it's created (encrypted frames, `JOB_TTL_SECONDS` = 30 min outer
  TTL), not held in process memory — a server restart loses nothing. The
  periodic tick (`sweepAndProcessOneTick()`, every `TICK_INTERVAL_MS` = 2s)
  picks up any job regardless of whether its own process ever saw it created.
- **One forced retry before giving up**: a job pending past `SWEEP_TIMEOUT_MS`
  (10 min) gets ONE prioritized real verification attempt — ahead of the
  normal oldest-first pick — rather than an immediate give-up. Only if that
  retry itself fails to resolve the job (a genuinely wedged/erroring path) is
  it finalized, after a further `RETRY_GRACE_MS` (2 min) grace window, to
  "Under review" with reason `verify_timeout` ("Verification timed out" in
  HR's Flagged Punches list). No job can ever stay pending beyond
  `SWEEP_TIMEOUT_MS + RETRY_GRACE_MS` (12 min total).
- Covered by `scripts/check-attendance-payroll-sface-verify.js`: restart-
  resume, the forced-retry attempt (proven via a real resolved verdict, not
  an immediate timeout), and the backstop give-up once a retry has already
  run and failed.

---

## Employee-facing verify status — nothing, ever, except an HR reject (2026-12-15,
## direct instruction — supersedes this doc's earlier "employee sees Under
## review" design)

Face B's live status (`pending`/`under_review`/`match`) and face-match
score/distance are **forensic signals for HR only** — an employee's own ESS
view (`demo-engine.js`'s `APP==='ess'` mode) never shows any of it, at any
stage, not even a bare "Under review"/"Verifying…" badge. A punch always
displays as a normal Check-in/Check-out while Face B is pending or has
passed. The one and only thing an employee ever sees from this pipeline is
after HR has explicitly rejected a flagged punch (`punchFlagService.voidPunch`,
console-only, `POST /api/attendance/punches/:id/void`) — a small red "Punch
not accepted — contact HR" note on that specific punch, and the day's
attendance recomputes to exclude it (`attendanceEngine.js`'s
`getSessionsForDate` filters `!r.voided`). An HR **accept** (no void call made)
produces no visible change for the employee at all.

This is enforced in two layers, both employee-facing surfaces:
- **Server**: `punchService.sanitizeRecordForEmployee()`, applied in
  `attendxRoutes.js`'s `POST /punch` route, strips `face`/`sface` entirely
  from the live punch response. `apBridgeService.js`'s `buildPunchesFor(...,
  {forEss:true})` does the same for the page-load punch history bridge (the
  console's own call, with no `forEss`, is unchanged — HR still sees real
  score/distance/status there).
- **Client**: `demo-engine.js`'s `faceChip`/`sfaceChip` are `APP==='ess'`-gated
  (plain checkmark only, no score/status ever); a new `essPunchNote(p)` shows
  the reject message only when `p.voided` is true. Covered by
  `scripts/check-attendance-payroll-phase3.js` (the "Bug-fix (2026-12-15,
  direct instruction)" section).

---

## Confirmed priority + order (2026-12-10, direct instruction)

**GO-LIVE-ER AGE, in this exact order — one item at a time, each with its own
impact check, related suite, a new attack-regression test (item 16's own rule:
"test lands with its own fix", not a separate later pass), one full gate, then a
short report:**

1. #1 SFace migration (Node `onnxruntime-node`, YuNet+SFace, crop stays memory-only,
   300-image validation against the Python benchmark's own output).
2. #12 Registration quality gate (size/blur/light/frontal/single-face) + a guided
   3-angle capture — built on top of #1's SFace descriptors, not face-api.js's.
3. #4 Server-issued one-time nonce (30-60s expiry) — the punch request itself is
   never trusted on the client's `attemptId` alone.
4. #9 Multiple-face reject ("Only one face please", via `detectAllFaces`'s count).
5. #3 Virtual-camera label block + desktop-punch block (local dev /
   `apStore.isLocalStoreEnabled()` explicitly exempted, same convention as Fix B).
6. #2a Step-up challenge wired into the DEFAULT liveness mode, firing ONLY in the
   borderline band — not `ai_strict`'s existing always-on form.
7. #5 (basic only) GPS accuracy minimum — exact meter ceiling proposed separately
   below, Subhodeep's confirmation pending before this one is implemented.

**PILOT-ER POR** (moved here explicitly, direct instruction):

- #5 (remainder): impossible-speed-jump check + IP capture/cross-check.
- #10 Mask/sunglasses/cap guidance.
- #11 Appearance-drift alert to HR.
- #14 Twin near-match flag (distinct from the existing spoof flag).
- #17 Weekly metrics (both the minimal number AND the full alerting version).
- #2b `spoofMode: 'enforce'` flip — a separate, data-gated decision, never bundled
  into #2a's wiring work above.

### GPS accuracy minimum — proposal for #7 (pending confirmation)

Reject (friendly retry, never counted as a real attempt — same shape as the
existing brightness gate, item 8) whenever `accuracyM > 100` metres, before any
geofence distance check runs. Reasoning: ordinary outdoor phone GPS is typically
5-20m, and even a poor indoor/urban-canyon fix is usually under 50-75m within a
few seconds of retrying — 100m is a wide enough margin to almost never false-reject
a genuine employee, while still catching a GPS fix bad enough that the existing
50m accuracy-slack would otherwise silently paper over it. This is deliberately
**not** a spoofing countermeasure by itself (a fake-GPS app typically reports
suspiciously GOOD accuracy, which this never catches — that's what the
impossible-speed-jump check, correctly deferred to Pilot-er por, is for) — it only
closes the "an unreliably bad fix got accepted anyway" gap. Message:
"GPS location not accurate enough — move outdoors or wait a few seconds and try
again."

---

## Summary table

| # | Item | Status | Priority | ETA |
|---|---|---|---|---|
| 1 | Live-face swap / SFace | Cross-frame DONE; PRIMARY match still face-api.js (`verifyMatchBestOfN`/`faceThreshold`) - SFace only runs as the async Face B secondary/background check so far, NOT yet the engine deciding accept/reject. Groundwork (dual-template registration, SFace embedding compute, benchmark) now DONE, making the eventual full swap cheaper than scoped - swap itself still PLANNED | Go-live | 1-2 days (re-verified 2026-12-13 - unchanged from original estimate, groundwork already banked) |
| 2a | Step-up challenge wiring (default mode, borderline-only) | **CLOSED/SUPERSEDED (2026-12-13)** - see item 2's own write-up above. The Round 29 majority-vote redesign replaced the single avg-score band this plan assumed; re-asked Subhodeep how to redefine "borderline" for the new model - decision: majority-vote + shadow/enforce flagging already IS the borderline handling, no new step-up path added to default mode. `'ai_strict'`'s existing always-on challenge remains the escalation path for a specific site/employee if ever needed | n/a | 0 - closed, no code |
| 2b | spoofMode → enforce | EXISTS (shadow default) | Pilot-er por (data-gated) | 0 (policy flip) |
| 3 | Virtual camera | DONE (2026-12-13) | n/a | n/a |
| 4 | Replay/nonce | DONE (2026-12) - `attemptNonceService.js` + `GET /api/attendx/punch/nonce`, consumed single-use at the route layer before `punchService.recordPunch` | n/a | n/a |
| 5 | GPS accuracy/speed/IP | PARTIAL | Go-live (a/b/c); Pilot (geo-IP db) | 4-5 hrs |
| 6 | Buddy punching | DONE | n/a | n/a |
| 7 | Brute force | DONE | n/a | n/a |
| 8 | Low light guidance | DONE | n/a | n/a |
| 9 | Multiple faces | DONE (2026-12-13) | n/a | n/a |
| 10 | Mask/sunglasses | MISSING | Go-live | 4-5 hrs |
| 11 | Appearance drift alert | PARTIAL | Pilot-er por | ~1 day |
| 12 | Registration quality gate | PARTIAL | Go-live | +1 day (3-angle flow) |
| 13 | Network fail / duplicate | DONE | n/a | n/a |
| 14 | Twin near-match flag | PARTIAL | Pilot-er por | 3-4 hrs |
| 15 | Reason codes | DONE | n/a | n/a |
| 16 | Attack regression suite | PARTIAL (ongoing) | Go-live | 2-3 hrs (index, last) |
| 17 | Weekly metrics | MISSING | Go-live (minimal); Pilot (alerting) | 3 hrs / 1 day |

**Total new Go-live-er age work** (excluding already-done items and SFace, which has
its own separate ETA): roughly 4-5 days of implementation, one item at a time, each
with its own impact check, related suite, and one full gate — per the standing
branch cadence.
