// Cloudflare Pages Function: POST /api/voicemail
// Handles Twilio <Record> action callback, sends admin SMS alerts in background, and ends call cleanly

import { isValidPhoneNumber, formatE164, dispatchTwilioSms } from './_twilio_sms.js';
import { verifyTwilioSignature } from './_twilio_sig.js';

export async function onRequestPost(context) {
  const env = context.env;
  const request = context.request;

  let RecordingUrl = '';
  let RecordingSid = '';
  let RecordingDuration = '';
  let From = '';
  let To = '';
  let CallSid = '';
  const paramsObj = {};

  const contentType = request.headers.get('content-type') || '';
  if (contentType.includes('application/x-www-form-urlencoded')) {
    const formData = await request.formData();
    for (const [k, v] of formData.entries()) {
      paramsObj[k] = v;
    }
    RecordingUrl = formData.get('RecordingUrl') || '';
    RecordingSid = formData.get('RecordingSid') || '';
    RecordingDuration = formData.get('RecordingDuration') || '';
    From = formData.get('From') || formData.get('Caller') || '';
    To = formData.get('To') || formData.get('Called') || '';
    CallSid = formData.get('CallSid') || '';
  } else if (contentType.includes('application/json')) {
    const json = await request.json().catch(() => ({}));
    Object.assign(paramsObj, json);
    RecordingUrl = json.RecordingUrl || '';
    RecordingSid = json.RecordingSid || '';
    RecordingDuration = json.RecordingDuration || '';
    From = json.From || json.Caller || '';
    To = json.To || json.Called || '';
    CallSid = json.CallSid || '';
  } else {
    try {
      const formData = await request.formData();
      for (const [k, v] of formData.entries()) {
        paramsObj[k] = v;
      }
      RecordingUrl = formData.get('RecordingUrl') || '';
      RecordingSid = formData.get('RecordingSid') || '';
      RecordingDuration = formData.get('RecordingDuration') || '';
      From = formData.get('From') || formData.get('Caller') || '';
      To = formData.get('To') || formData.get('Called') || '';
      CallSid = formData.get('CallSid') || '';
    } catch (_) {
      const url = new URL(request.url);
      url.searchParams.forEach((v, k) => {
        paramsObj[k] = v;
      });
      RecordingUrl = url.searchParams.get('RecordingUrl') || '';
      RecordingSid = url.searchParams.get('RecordingSid') || '';
      RecordingDuration = url.searchParams.get('RecordingDuration') || '';
      From = url.searchParams.get('From') || '';
      To = url.searchParams.get('To') || '';
      CallSid = url.searchParams.get('CallSid') || '';
    }
  }

  // Twilio Webhook Signature Verification
  const sigResult = await verifyTwilioSignature(request, paramsObj, env);
  if (!sigResult.valid) {
    return new Response(
      '<?xml version="1.0" encoding="UTF-8"?>\n<Response><Reject reason="rejected"/></Response>',
      {
        status: 403,
        headers: {
          'Content-Type': 'text/xml; charset=utf-8',
        },
      }
    );
  }

  console.log(`[Voicemail Action] CallSid: ${CallSid}, RecordingSid: ${RecordingSid}, Duration: ${RecordingDuration}s, From: ${From}`);

  const durationSec = RecordingDuration ? String(RecordingDuration) : '0';

  // 1. Send Admin SMS Notification via Twilio in the background (omitting raw Twilio media URL)
  const adminPhone = env.NOTIFICATION_PHONE_NUMBER || env.ADMIN_ALERT_PHONE_NUMBER || env.OWNER_PHONE_NUMBER;
  if (adminPhone && isValidPhoneNumber(adminPhone)) {
    const smsAlert = `🎙️ Softphone Voicemail: New message (${durationSec}s) from ${From || 'Unknown'}. Listen in your Softphone Voicemails tab.`;
    const smsPromise = dispatchTwilioSms(env, { to: adminPhone, body: smsAlert, from: env.TWILIO_CALLER_ID || To });
    if (context && typeof context.waitUntil === 'function') {
      context.waitUntil(smsPromise);
    } else {
      await smsPromise;
    }
  }

  const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>Thank you. Your message has been received. Goodbye.</Say>
  <Hangup/>
</Response>
`;

  return new Response(twiml, {
    headers: {
      'Content-Type': 'text/xml; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
    },
  });
}

export async function onRequestOptions() {
  return new Response(null, {
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  });
}
