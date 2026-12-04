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

async function sendViaWhatsApp(phone, code) {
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
  const text = 'Your AttendX login code is ' + code + '. Valid for 5 minutes.';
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

module.exports = { sendOtp, activeProviderName, sendViaWhatsApp, sendViaSms };
