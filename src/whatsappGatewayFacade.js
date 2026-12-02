// New WhatsApp gateway migration (2026-11, direct instruction) - Commit 4.
// A drop-in facade with the EXACT SAME interface as whatsappService.js
// (the old client) for everything a send-side caller actually uses:
// sendWhatsAppMessage, sendWhatsAppDocument, sendPresence,
// getConnectionStatus, plus every pure/gateway-agnostic helper
// (normalizePhone, isSyntheticTestPhone, classifyWhatsAppNetworkError,
// isGroupChat, isIgnoredBroadcastType, isValidPhoneNumber, isLikelyLid).
//
// Call sites swap `require('./whatsappService')` for this file (Commit 5)
// and change NOTHING else - every return shape below matches what the old
// client already returned, so existing code that reads .ok/.error/
// .gatewayMessageId/.httpStatus keeps working unchanged. The ONLY new
// field is .waKey, added (never replacing anything) on a successful new-
// gateway send, which confirmOrRecoverSend (Commit 3) already knows how
// to use when present and safely ignores when absent.
//
// listChats/listMessages (Commit 6) - old gateway: unchanged passthrough.
// New gateway: served from whatsappGatewayV1Feed.js, a local store built
// specifically to answer this same query shape (see that file's own
// header comment for why a direct translation isn't possible - the new
// gateway has no per-contact, numeric-id-paginated query at all).
const whatsapp = require('./whatsappService');
const gatewayMode = require('./whatsappGatewayMode');
const gatewayV1 = require('./whatsappGatewayV1');

function normalizePhone(raw) { return whatsapp.normalizePhone(raw); }
function isSyntheticTestPhone(raw) { return whatsapp.isSyntheticTestPhone(raw); }
function classifyWhatsAppNetworkError(err) { return whatsapp.classifyWhatsAppNetworkError(err); }
function isGroupChat(contactId) { return whatsapp.isGroupChat(contactId); }
function isIgnoredBroadcastType(contactId) { return whatsapp.isIgnoredBroadcastType(contactId); }
function isValidPhoneNumber(contactId) { return whatsapp.isValidPhoneNumber(contactId); }
function isLikelyLid(contactId) { return whatsapp.isLikelyLid(contactId); }

// sendWhatsAppMessage(phone, message, opts?) -> old shape:
//   {ok:true, gatewayMessageId, gatewayResponse, httpStatus, waKey?}
//   {ok:false, error, gatewayResponse?, httpStatus?}
// opts.idempotencyKey (2026-11-28, direct instruction, item 2 part (b)) -
// optional, forwarded to the new gateway's own Idempotency-Key header
// (gatewayV1.sendText already supports this, it just was never passed
// through here before). Never forwarded to the OLD gateway client (being
// retired, has no such concept) - that path is completely unaffected.
async function sendWhatsAppMessage(phone, message, opts) {
  if (!gatewayMode.isNewGatewayEnabled()) return whatsapp.sendWhatsAppMessage(phone, message);
  const result = await gatewayV1.sendText(phone, message, opts);
  if (!result.ok) return { ok: false, error: result.error, gatewayResponse: result.gatewayResponse || null, httpStatus: result.httpStatus || null };
  return {
    ok: true,
    gatewayMessageId: result.gatewayMessageId,
    waKey: result.waKey,
    gatewayResponse: { waKey: result.waKey, status: result.status },
    httpStatus: result.httpStatus
  };
}

// sendWhatsAppDocument(phone, fileBuffer, filename, caption, mimeType?) ->
// old shape:
//   {ok:true, gatewayMessageId, gatewayResponse, waKey?}
//   {ok:false, error, gatewayResponse?, httpStatus?, debugCode?, debugMessage?}
// mimeType (2026-11-24, HR reports Phase 2, direct instruction) - optional,
// defaults to 'application/pdf' exactly like before, so the one existing
// real caller (whatsappDocTestJob.js, PDF-only) is unaffected. The OLD
// gateway client still only ever sends 'application/pdf' regardless (it
// hard-codes the attachment's contentType) - unchanged, since that
// gateway is being retired and has never sent anything but a PDF.
// opts.idempotencyKey - same addition/reasoning as sendWhatsAppMessage
// above.
async function sendWhatsAppDocument(phone, fileBuffer, filename, caption, mimeType, opts) {
  if (!gatewayMode.isNewGatewayEnabled()) return whatsapp.sendWhatsAppDocument(phone, fileBuffer, filename, caption);
  const media = { base64: Buffer.from(fileBuffer).toString('base64'), mimeType: mimeType || 'application/pdf', fileName: filename };
  const result = await gatewayV1.sendDocument(phone, media, caption || null, opts);
  if (!result.ok) return { ok: false, error: result.error, gatewayResponse: result.gatewayResponse || null, httpStatus: result.httpStatus || null, debugCode: result.debugCode, debugMessage: result.debugMessage };
  return {
    ok: true,
    gatewayMessageId: result.gatewayMessageId,
    waKey: result.waKey,
    gatewayResponse: { waKey: result.waKey, status: result.status }
  };
}

// sendPresence(phone, state) -> old shape: {ok, status?, error?}. No
// documented typing/presence endpoint exists on the new gateway (see
// docs/new-gateway-api.txt) - this is purely cosmetic and never on the
// critical reply path either way (same posture the old client's own
// sendPresence already has), so a clean, harmless no-op failure is
// exactly as safe here as the old client's own unconfirmed 404 is today.
async function sendPresence(phone, state) {
  if (!gatewayMode.isNewGatewayEnabled()) return whatsapp.sendPresence(phone, state);
  return { ok: false, error: 'typing presence is not supported on the new WhatsApp gateway' };
}

// getConnectionStatus() -> old shape is a bare string ('connected' /
// 'disconnected' / 'unknown'), read by systemHealthMonitor.js's own
// checkGateway() via explicitly-named fields on whatever object IS
// returned (status.connected===false / status.status==='disconnected' /
// status.state==='disconnected') - a bare string fails all three of
// those checks harmlessly, so returning one here (built from the new
// gateway's own documented status values) keeps checkGateway() working
// unchanged for both gateways without needing its own new-gateway branch.
//
// LIVE INCIDENT (2026-11-24), ROOT CAUSE - this used to check
// `status.connected === false` as its OWN independent veto, BEFORE even
// looking at `status.status` - so a real "active" session with a
// momentary connected:false blip (this function runs on the FAST ~5s
// poll tick, via checkGatewayConnection - a genuinely transient flicker
// is expected here far more than on the slower 2-minute health check)
// was reported as fully "disconnected", feeding checkGatewayConnection's
// own 3-consecutive-bad-checks confirm threshold within ~15 seconds -
// a real, repeating false disconnect. Now uses the one shared
// interpretNumberStatus (see its own comment in whatsappGatewayV1.js) -
// "active" is unconditionally connected regardless of what `connected`
// says that instant. A transient "linking" state is deliberately NOT
// treated as disconnected here either - this fast tick's own 3-check
// confirm window (~15s) is far too tight for how long a normal reconnect
// can legitimately take; systemHealthMonitor.js's own slower, dedicated
// check is where a "linking" that persists for several real minutes
// actually gets flagged (see checkGatewayV1Session's own comment).
async function getConnectionStatus() {
  if (!gatewayMode.isNewGatewayEnabled()) return whatsapp.getConnectionStatus();
  const status = await gatewayV1.getNumberStatus();
  const interpreted = gatewayV1.interpretNumberStatus(status);
  return interpreted.level === 'bad' ? 'disconnected' : 'connected';
}

// listMessages(contactId, limit) -> old shape: a flat array of
// {id, direction, type, recipient, created_at, content, message_id}.
// contactId === null/undefined means the global recent-activity feed
// (pollOnce's own main query); a real contactId means the per-contact
// feed (fetchAllMessagesForCatchup's own query).
async function listMessages(contactId, limit) {
  if (!gatewayMode.isNewGatewayEnabled()) return whatsapp.listMessages(contactId, limit);
  const feed = require('./whatsappGatewayV1Feed');
  return contactId ? feed.listContactFeed(contactId, limit) : feed.listGlobalFeed(limit);
}

// listChats() -> old shape: [{contact, name}, ...], used only for a
// cosmetic group-name lookup (groupNameFor). Groups never reach the new
// gateway's own feed at all (shouldIgnoreMessage drops them before they
// are ever recorded - "ignore group chats", direct instruction), so an
// empty list here is correct, not a stub standing in for missing work -
// groupNameFor's own caller already falls back to the raw id when a name
// is missing, exactly as it does for any OTHER unresolved id today.
async function listChats() {
  if (!gatewayMode.isNewGatewayEnabled()) return whatsapp.listChats();
  return [];
}

module.exports = {
  sendWhatsAppMessage, sendWhatsAppDocument, sendPresence, getConnectionStatus,
  listMessages, listChats,
  classifyWhatsAppNetworkError, normalizePhone, isSyntheticTestPhone,
  isGroupChat, isIgnoredBroadcastType, isValidPhoneNumber, isLikelyLid
};
