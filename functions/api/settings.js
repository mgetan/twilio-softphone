// Cloudflare Pages Function: POST /api/settings
// Saves notification phone, missed-call SMS text, and voicemail greeting (text or audio) to KV

import {
  isAuthorized,
  getRequiredPasscode,
  getCorsHeaders,
  handleOptionsCors,
} from './_auth.js';
import { getAllConfig, setMultiConfig } from './_config.js';
import { formatE164, isValidPhoneNumber } from './_twilio_sms.js';

const ALLOWED_AUDIO_TYPES = new Set([
  'audio/wav',
  'audio/x-wav',
  'audio/mpeg',
  'audio/mp3',
]);
const MAX_AUDIO_BASE64_LENGTH = 3500000; // ~2.5 MB decoded

export async function onRequestPost(context) {
  const env = context.env;
  const request = context.request;

  // 1. Security Check: Require authenticated session if passcode is configured
  const existingPasscode = await getRequiredPasscode(env);
  if (existingPasscode) {
    const isSessionAuth = await isAuthorized(request, env);
    if (!isSessionAuth) {
      return new Response(
        JSON.stringify({
          error: 'Unauthorized: Session login required to update settings.',
          requiresLogin: true,
        }),
        {
          status: 401,
          headers: getCorsHeaders(request, env, { 'Content-Type': 'application/json' }),
        }
      );
    }
  }

  let body = {};
  try {
    body = await request.json();
  } catch (_) {
    return new Response(
      JSON.stringify({ error: 'Invalid JSON request payload' }),
      {
        status: 400,
        headers: getCorsHeaders(request, env, { 'Content-Type': 'application/json' }),
      }
    );
  }

  const updates = {};

  // 2. Notification Phone Number
  if (Object.prototype.hasOwnProperty.call(body, 'notificationPhoneNumber')) {
    const rawPhone = String(body.notificationPhoneNumber || '').trim();
    if (!rawPhone) {
      updates.NOTIFICATION_PHONE_NUMBER = '';
    } else if (!isValidPhoneNumber(rawPhone)) {
      return new Response(
        JSON.stringify({ error: 'Invalid notification phone number format.' }),
        {
          status: 400,
          headers: getCorsHeaders(request, env, { 'Content-Type': 'application/json' }),
        }
      );
    } else {
      updates.NOTIFICATION_PHONE_NUMBER = formatE164(rawPhone);
    }
  }

  // 3. Missed-Call SMS Body
  if (Object.prototype.hasOwnProperty.call(body, 'missedCallSmsBody')) {
    const smsBody = String(body.missedCallSmsBody || '').trim();
    if (smsBody.length > 1000) {
      return new Response(
        JSON.stringify({ error: 'Missed-call SMS message must be 1000 characters or fewer.' }),
        {
          status: 400,
          headers: getCorsHeaders(request, env, { 'Content-Type': 'application/json' }),
        }
      );
    }
    updates.MISSED_CALL_SMS_BODY = smsBody;
  }

  // 4. Voicemail Voice Greeting Text
  if (Object.prototype.hasOwnProperty.call(body, 'missedCallVoiceGreeting')) {
    const greetingText = String(body.missedCallVoiceGreeting || '').trim();
    if (greetingText.length > 2000) {
      return new Response(
        JSON.stringify({ error: 'Voicemail greeting text must be 2000 characters or fewer.' }),
        {
          status: 400,
          headers: getCorsHeaders(request, env, { 'Content-Type': 'application/json' }),
        }
      );
    }
    updates.MISSED_CALL_VOICE_GREETING = greetingText;
  }

  // 5. Voicemail Greeting Mode ('text' | 'audio')
  if (Object.prototype.hasOwnProperty.call(body, 'voicemailGreetingMode')) {
    const mode = String(body.voicemailGreetingMode || '').trim().toLowerCase();
    if (mode !== 'text' && mode !== 'audio') {
      return new Response(
        JSON.stringify({ error: "voicemailGreetingMode must be 'text' or 'audio'." }),
        {
          status: 400,
          headers: getCorsHeaders(request, env, { 'Content-Type': 'application/json' }),
        }
      );
    }
    updates.VOICEMAIL_GREETING_MODE = mode;
  }

  // 6. Recorded / Uploaded Voicemail Greeting Audio
  if (body.clearGreetingAudio === true) {
    updates.VOICEMAIL_GREETING_AUDIO_BASE64 = '';
    updates.VOICEMAIL_GREETING_AUDIO_TYPE = '';
    updates.VOICEMAIL_GREETING_HAS_AUDIO = 'false';
    updates.VOICEMAIL_GREETING_MODE = 'text';
  } else if (body.greetingAudioBase64) {
    const rawBase64 = String(body.greetingAudioBase64).trim();
    const audioType = String(body.greetingAudioType || 'audio/wav').trim().toLowerCase();

    if (!ALLOWED_AUDIO_TYPES.has(audioType)) {
      return new Response(
        JSON.stringify({ error: 'Unsupported audio format. Please upload a .wav or .mp3 file.' }),
        {
          status: 400,
          headers: getCorsHeaders(request, env, { 'Content-Type': 'application/json' }),
        }
      );
    }

    if (rawBase64.length > MAX_AUDIO_BASE64_LENGTH) {
      return new Response(
        JSON.stringify({ error: 'Audio file is too large. Maximum size is 2.5 MB.' }),
        {
          status: 400,
          headers: getCorsHeaders(request, env, { 'Content-Type': 'application/json' }),
        }
      );
    }

    updates.VOICEMAIL_GREETING_AUDIO_BASE64 = rawBase64;
    updates.VOICEMAIL_GREETING_AUDIO_TYPE = audioType;
    updates.VOICEMAIL_GREETING_HAS_AUDIO = 'true';
  }

  if (Object.keys(updates).length > 0) {
    await setMultiConfig(env, updates);
  }

  const config = await getAllConfig(env);

  return new Response(
    JSON.stringify({
      ok: true,
      details: {
        callerId: config.TWILIO_CALLER_ID || null,
        notificationPhoneNumber: config.NOTIFICATION_PHONE_NUMBER || null,
        missedCallSmsBody:
          config.MISSED_CALL_SMS_BODY ||
          'Hi, sorry we missed your call! How can we help you today?',
        missedCallVoiceGreeting:
          config.MISSED_CALL_VOICE_GREETING ||
          'Hi, we missed your call. We have sent you a text message. Please leave a message after the beep, and we will get back to you shortly.',
        voicemailGreetingMode: config.VOICEMAIL_GREETING_MODE || 'text',
        hasGreetingAudio: config.VOICEMAIL_GREETING_HAS_AUDIO === 'true',
      },
    }),
    {
      status: 200,
      headers: getCorsHeaders(request, env, { 'Content-Type': 'application/json' }),
    }
  );
}

export async function onRequestOptions(context = {}) {
  return handleOptionsCors(context?.request, context?.env);
}
