// Attendance & Payroll (WI) - Phase 3: pluggable OTP delivery (your own
// direct instruction). WhatsApp (SUBH's existing send gateway) is the
// active provider now. An SMS provider is implemented here too but
// stays OFF by default (AP_OTP_SMS_ENABLED) until the IT team's real
// system is plugged in - its endpoint/credentials come from env/config,
// never hard-coded, so turning it on later is a config change, not a
// code change.
// The shared drop-in facade (whatsappGatewayFacade.js), never
// whatsappService.js/whatsappGatewayV1.js directly - every real send in
// this app goes through this one facade's own queue, a regression guard
// enforced by check-whatsapp-gateway-facade.js.
const whatsappGatewayFacade = require('../whatsappGatewayFacade');

// AP_TEST_WHATSAPP_ALLOWLIST (your own direct instruction) - scoped ONLY to
// this file's own real WhatsApp send (AP's OTP), never touching SUBH's own
// whatsappGatewayFacade sends elsewhere. Unset (the normal/production
// state): zero behaviour change, every real employee's number is sent to as
// before. Set to a comma-separated list of numbers (any format
// normalizePhone accepts): a target NOT on the list never reaches the real
// gateway at all - logged clearly and returned as {ok:true, skipped:true},
// never treated as a send failure (devMode's own DEV OTP console fallback
// already covers local login regardless of this).
function allowlistedPhones() {
  const raw = process.env.AP_TEST_WHATSAPP_ALLOWLIST;
  if (!raw) return null;
  const set = new Set();
  raw.split(',').forEach((p) => {
    const normalized = whatsappGatewayFacade.normalizePhone(p.trim());
    if (normalized) set.add(normalized);
  });
  return set;
}

// LOGIN FLOW redesign (2026-12) - employeeAuthService asks this BEFORE
// sending, so a number off the allowlist never leaves the spinner waiting
// (outside local dev it gets an immediate "could not be sent" error).
// Only meaningful for the WhatsApp provider - the allowlist is WhatsApp-only.
function isBlockedByAllowlist(phone) {
  if (activeProviderName() !== 'whatsapp') return false;
  const allowlist = allowlistedPhones();
  if (!allowlist) return false;
  return !allowlist.has(whatsappGatewayFacade.normalizePhone(phone));
}

async function sendViaWhatsApp(phone, code) {
  const allowlist = allowlistedPhones();
  if (allowlist) {
    const normalized = whatsappGatewayFacade.normalizePhone(phone);
    if (!allowlist.has(normalized)) {
      console.log('[AttendX OTP] AP_TEST_WHATSAPP_ALLOWLIST set - skipped real WhatsApp send to ' + phone + ' (not on the allowlist)');
      return { ok: true, skipped: true, reason: 'not_in_ap_test_whatsapp_allowlist' };
    }
  }
  const text = 'Your AttendX login code is ' + code + '. It is valid for 5 minutes. Do not share this code with anyone.';
  return whatsappGatewayFacade.sendWhatsAppMessage(phone, text);
}

// Generic REST shape - the exact endpoint/payload the IT team's real SMS
// system expects isn't known yet, so this is a placeholder contract
// (POST {to, message} with a bearer token) meant to be adjusted once
// those details are shared, not a finished integration.
async function sendViaSms(phone, code) {
  const url = process.env.AP_SMS_PROVIDER_URL;
  const apiKey = process.env.AP_SMS_PROVIDER_API_KEY;
  if (!url || !apiKey) throw new Error('SMS OTP provider is enabled but AP_SMS_PROVIDER_URL/AP_SMS_PROVIDER_API_KEY are not configured.');
  // Android WebOTP auto-read (LOGIN FLOW redesign) - only when the domain
  // is configured: the last line must be "@<domain> #<code>" exactly.
  const webOtpDomain = String(process.env.AP_OTP_WEBOTP_DOMAIN || '').trim();
  const text = 'Your AttendX login code is ' + code + '. Valid for 5 minutes.' + (webOtpDomain ? '\n\n@' + webOtpDomain + ' #' + code : '');
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
    body: JSON.stringify({ to: phone, message: text })
  });
  if (!res.ok) throw new Error('SMS provider request failed: HTTP ' + res.status);
  return { ok: true };
}

function activeProviderName() {
  return process.env.AP_OTP_SMS_ENABLED === '1' ? 'sms' : 'whatsapp';
}

async function sendOtp(phone, code) {
  const provider = activeProviderName();
  if (provider === 'sms') return sendViaSms(phone, code);
  return sendViaWhatsApp(phone, code);
}

module.exports = { sendOtp, activeProviderName, sendViaWhatsApp, sendViaSms, isBlockedByAllowlist };
