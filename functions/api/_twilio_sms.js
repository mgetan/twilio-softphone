// Twilio SMS dispatch helper for Cloudflare Pages Functions
import { getConfig } from './_config.js';

export function isValidPhoneNumber(num) {
  if (!num || typeof num !== 'string') return false;
  const trimmed = num.trim();
  if (trimmed.startsWith('client:') || trimmed.toLowerCase().startsWith('sim_')) {
    return false;
  }
  if (/[a-zA-Z]/.test(trimmed)) {
    return false;
  }
  const digitsOnly = trimmed.replace(/\D/g, '');
  return digitsOnly.length >= 7 && digitsOnly.length <= 15;
}

export function formatE164(num) {
  if (!num || typeof num !== 'string') return '';
  let cleaned = num.trim().replace(/[^\d+]/g, '');
  if (!cleaned.startsWith('+')) {
    const digits = cleaned.replace(/\D/g, '');
    if (digits.length === 10) {
      cleaned = '+1' + digits;
    } else {
      cleaned = '+' + digits;
    }
  }
  return cleaned;
}

export async function dispatchTwilioSms(env, { to, body, from }) {
  const accountSid = await getConfig(env, 'TWILIO_ACCOUNT_SID');
  const apiKey = (await getConfig(env, 'TWILIO_API_KEY')) || accountSid;
  const apiSecret = (await getConfig(env, 'TWILIO_API_SECRET')) || (await getConfig(env, 'TWILIO_AUTH_TOKEN'));
  const callerId = formatE164(from || (await getConfig(env, 'TWILIO_CALLER_ID')) || '');

  if (!accountSid || !apiKey || !apiSecret || !callerId || !to) {
    console.warn('[Twilio SMS Dispatch Skipped]: Missing credentials, caller ID, or recipient number.', {
      hasAccountSid: Boolean(accountSid),
      hasApiKey: Boolean(apiKey),
      hasApiSecret: Boolean(apiSecret),
      hasCallerId: Boolean(callerId),
      hasTo: Boolean(to),
    });
    return { skipped: true };
  }

  const cleanTo = formatE164(to);
  const smsUrl = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`;
  const smsParams = new URLSearchParams();
  smsParams.set('From', callerId);
  smsParams.set('To', cleanTo);
  smsParams.set('Body', body);

  const basicAuth = btoa(`${apiKey}:${apiSecret}`);

  try {
    const twilioRes = await fetch(smsUrl, {
      method: 'POST',
      headers: {
        'Authorization': `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: smsParams.toString(),
    });

    const twilioData = await twilioRes.json().catch(() => ({}));
    if (!twilioRes.ok) {
      console.error(`[Twilio SMS Error] HTTP ${twilioRes.status}:`, twilioData);
      return { success: false, status: twilioRes.status, error: twilioData };
    }

    console.log(`[Twilio SMS Sent]: SID=${twilioData.sid}, To=${cleanTo}`);
    return { success: true, sid: twilioData.sid };
  } catch (err) {
    console.error('[Twilio SMS Exception]:', err.message || err);
    return { success: false, error: err.message };
  }
}
