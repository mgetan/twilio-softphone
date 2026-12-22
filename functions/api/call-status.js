// Cloudflare Pages Function: POST /api/call-status
// Handles Twilio <Dial> action callbacks for missed calls, dispatches lead capture SMS, sends admin alert SMS, and prompts for voicemail

import { isValidPhoneNumber, formatE164, dispatchTwilioSms } from './_twilio_sms.js';
import { verifyTwilioSignature } from './_twilio_sig.js';
import { getConfig } from './_config.js';

function escapeXml(str) {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export async function onRequestPost(context) {
  const env = context.env;
  const request = context.request;

  let DialCallStatus = '';
  let CallStatus = '';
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
    DialCallStatus = formData.get('DialCallStatus') || '';
    CallStatus = formData.get('CallStatus') || '';
    From = formData.get('From') || formData.get('Caller') || '';
    To = formData.get('To') || formData.get('Called') || '';
    CallSid = formData.get('CallSid') || '';
  } else if (contentType.includes('application/json')) {
    const json = await request.json().catch(() => ({}));
    Object.assign(paramsObj, json);
    DialCallStatus = json.DialCallStatus || '';
    CallStatus = json.CallStatus || '';
    From = json.From || json.Caller || '';
    To = json.To || json.Called || '';
    CallSid = json.CallSid || '';
  } else {
    try {
      const formData = await request.formData();
      for (const [k, v] of formData.entries()) {
        paramsObj[k] = v;
      }
      DialCallStatus = formData.get('DialCallStatus') || '';
      CallStatus = formData.get('CallStatus') || '';
      From = formData.get('From') || formData.get('Caller') || '';
      To = formData.get('To') || formData.get('Called') || '';
      CallSid = formData.get('CallSid') || '';
    } catch (_) {
      const url = new URL(request.url);
      url.searchParams.forEach((v, k) => {
        paramsObj[k] = v;
      });
      DialCallStatus = url.searchParams.get('DialCallStatus') || '';
      CallStatus = url.searchParams.get('CallStatus') || '';
      From = url.searchParams.get('From') || url.searchParams.get('Caller') || '';
      To = url.searchParams.get('To') || url.searchParams.get('Called') || '';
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

  const dialStatus = (DialCallStatus || CallStatus || '').toLowerCase().trim();
  console.log(`[Twilio Call Status] CallSid: ${CallSid}, DialCallStatus: ${DialCallStatus}, CallStatus: ${CallStatus}, From: ${From}, To: ${To}`);

  // 1. If call was answered (completed), return empty <Response/> without sending SMS
  if (dialStatus === 'completed') {
    return new Response('<?xml version="1.0" encoding="UTF-8"?>\n<Response/>\n', {
      headers: {
        'Content-Type': 'text/xml; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
      },
    });
  }

  // 2. If call was missed ('no-answer', 'busy', 'failed', 'canceled')
  const isMissed = ['no-answer', 'busy', 'failed', 'canceled'].includes(dialStatus);
  if (isMissed) {
    const backgroundPromises = [];

    // 2.1 Lead Capture SMS to Caller
    if (isValidPhoneNumber(From)) {
      const smsBody = (await getConfig(env, 'MISSED_CALL_SMS_BODY')) || 'Hi, sorry we missed your call! How can we help you today?';
      const callerId = (await getConfig(env, 'TWILIO_CALLER_ID')) || To;
      backgroundPromises.push(
        dispatchTwilioSms(env, { to: From, body: smsBody, from: callerId })
      );
    } else {
      console.log(`[Missed Call SMS Skipped]: Caller "${From}" is not a valid phone number (client ID or non-PSTN).`);
    }

    // 2.2 Admin SMS Alert Notification
    const adminPhone = (await getConfig(env, 'NOTIFICATION_PHONE_NUMBER')) || (await getConfig(env, 'ADMIN_ALERT_PHONE_NUMBER'));
    if (adminPhone && isValidPhoneNumber(adminPhone)) {
      const timeStr = new Date().toLocaleTimeString();
      const adminAlertBody = `🔔 Softphone Alert: Missed call from ${From || 'Unknown'} at ${timeStr}.`;
      const callerId = (await getConfig(env, 'TWILIO_CALLER_ID')) || To;
      backgroundPromises.push(
        dispatchTwilioSms(env, { to: adminPhone, body: adminAlertBody, from: callerId })
      );
    }

    if (backgroundPromises.length > 0) {
      if (context && typeof context.waitUntil === 'function') {
        context.waitUntil(Promise.all(backgroundPromises));
      } else {
        await Promise.all(backgroundPromises);
      }
    }

    // 2.3 Configurable voice greeting and voicemail recording
    const fallbackGreeting = 'Hi, we missed your call. We have sent you a text message. Please leave a message after the beep, and we will get back to you shortly.';
    const greetingMode = (await getConfig(env, 'VOICEMAIL_GREETING_MODE')) || 'text';
    const hasAudio = (await getConfig(env, 'VOICEMAIL_GREETING_HAS_AUDIO')) === 'true';

    let greetingElement = '';
    if (greetingMode === 'audio' && hasAudio) {
      let origin = '';
      try {
        origin = new URL(request.url).origin;
      } catch (_) {
        origin = 'https://twilio-softphone-agy.pages.dev';
      }
      const greetingAudioUrl = `${origin}/api/greeting-audio`;
      greetingElement = `  <Play>${escapeXml(greetingAudioUrl)}</Play>`;
    } else {
      const greetingConfig = await getConfig(env, 'MISSED_CALL_VOICE_GREETING');
      const greetingText = escapeXml(greetingConfig || fallbackGreeting);
      greetingElement = `  <Say>${greetingText}</Say>`;
    }

    const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
${greetingElement}
  <Record action="/api/voicemail" maxLength="120" playBeep="true" recordingStatusCallback="/api/voicemail-status"/>
  <Say>Thank you, goodbye.</Say>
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

  // Fallback for any other status
  return new Response('<?xml version="1.0" encoding="UTF-8"?>\n<Response/>\n', {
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
