// Cloudflare Pages Function: POST /api/voice
import { verifyTwilioSignature } from './_twilio_sig.js';
import { getConfig } from './_config.js';

function escapeXml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export async function onRequestPost(context) {
  const env = context.env;
  const request = context.request;

  let To = '';
  let From = '';
  let CallSid = '';
  const paramsObj = {};

  const contentType = request.headers.get('content-type') || '';
  if (contentType.includes('application/x-www-form-urlencoded')) {
    const formData = await request.formData();
    for (const [k, v] of formData.entries()) {
      paramsObj[k] = v;
    }
    To = formData.get('To') || formData.get('Called') || '';
    From = formData.get('From') || formData.get('Caller') || '';
    CallSid = formData.get('CallSid') || '';
  } else if (contentType.includes('application/json')) {
    const json = await request.json().catch(() => ({}));
    Object.assign(paramsObj, json);
    To = json.To || json.Called || '';
    From = json.From || json.Caller || '';
    CallSid = json.CallSid || '';
  }

  // 1. Twilio Webhook Signature Verification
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

  const callerIdConfig = await getConfig(env, 'TWILIO_CALLER_ID');
  const targetClient = (await getConfig(env, 'DEFAULT_CLIENT_IDENTITY')) || 'agent-1';

  let cleanCallerId = (callerIdConfig || From || '').trim();
  if (cleanCallerId && !cleanCallerId.startsWith('+') && !cleanCallerId.startsWith('client:')) {
    cleanCallerId = '+' + cleanCallerId.replace(/[^\d]/g, '');
  }

  let twiml = '<?xml version="1.0" encoding="UTF-8"?>\n<Response>\n';

  if (!To) {
    twiml += '  <Say>Thank you for calling. No destination was provided. Goodbye.</Say>\n</Response>';
  } else {
    // Validate destination format against malicious characters
    const trimmedTo = To.trim();
    const isPhoneNumber = /^[\d+\-()\s]{7,}$/.test(trimmedTo);
    const isValidClient = /^[a-zA-Z0-9_\-\.\:\+@]{1,128}$/.test(trimmedTo);

    if (isPhoneNumber) {
      let cleanNumber = trimmedTo.replace(/[^\d+]/g, '');
      if (!cleanNumber.startsWith('+')) {
        if (cleanNumber.length === 10) {
          cleanNumber = '+1' + cleanNumber;
        } else {
          cleanNumber = '+' + cleanNumber;
        }
      }

      // If incoming call is to our Twilio number, route to internal agent
      if (cleanCallerId && cleanNumber === cleanCallerId) {
        twiml += `  <Dial callerId="${escapeXml(From || cleanCallerId)}" answerOnBridge="true" action="/api/call-status" method="POST" timeout="20">\n`;
        twiml += `    <Client>${escapeXml(targetClient)}</Client>\n`;
        twiml += '  </Dial>\n</Response>';
      } else {
        twiml += `  <Dial callerId="${escapeXml(cleanCallerId)}" answerOnBridge="true">\n`;
        twiml += `    <Number>${escapeXml(cleanNumber)}</Number>\n`;
        twiml += '  </Dial>\n</Response>';
      }
    } else if (isValidClient) {
      // Internal Client identity (e.g. agent-1, support)
      twiml += `  <Dial callerId="${escapeXml(cleanCallerId)}" answerOnBridge="true" action="/api/call-status" method="POST" timeout="20">\n`;
      twiml += `    <Client>${escapeXml(trimmedTo)}</Client>\n`;
      twiml += '  </Dial>\n</Response>';
    } else {
      twiml += '  <Say>Invalid destination format. Call terminated.</Say>\n  <Hangup/>\n</Response>';
    }
  }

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
      'Access-Control-Allow-Headers': 'Content-Type, X-Twilio-Signature',
    },
  });
}
