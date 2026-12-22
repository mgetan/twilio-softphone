// Cloudflare Pages Function: POST /api/voicemail-status
// Handles Twilio <Record> status callback (recordingStatusCallback)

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

  console.log(`[Voicemail Status Callback] CallSid: ${CallSid}, RecordingSid: ${RecordingSid}, Duration: ${RecordingDuration}s`);

  // Twilio status callbacks are asynchronous notifications that expect a 200/204 response (no TwiML)
  return new Response(null, {
    status: 200,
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
