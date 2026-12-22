// Cloudflare Pages Function: GET /api/config-check
import {
  getRequiredPasscode,
  evaluatePasscodeStrength,
  getCorsHeaders,
  handleOptionsCors,
} from './_auth.js';
import { getAllConfig } from './_config.js';

export async function onRequestGet(context) {
  const env = context.env;
  const request = context.request;

  const config = await getAllConfig(env);

  const hasAccountSid = Boolean(config.TWILIO_ACCOUNT_SID);
  const hasApiKey = Boolean(config.TWILIO_API_KEY);
  const hasApiSecret = Boolean(config.TWILIO_API_SECRET);
  const hasTwimlAppSid = Boolean(config.TWILIO_TWIML_APP_SID);
  const hasCallerId = Boolean(config.TWILIO_CALLER_ID);
  const hasAuthToken = Boolean(config.TWILIO_AUTH_TOKEN);

  const configured = hasAccountSid && hasApiKey && hasApiSecret && hasTwimlAppSid;
  const passcode = await getRequiredPasscode(env);
  const requiresPasscode = Boolean(passcode);

  const passcodePolicy = requiresPasscode ? evaluatePasscodeStrength(passcode) : null;

  const headers = getCorsHeaders(request, env, {
    'Content-Type': 'application/json',
  });

  return new Response(
    JSON.stringify({
      configured,
      requiresPasscode,
      passcodePolicy,
      details: {
        hasAccountSid,
        hasApiKey,
        hasApiSecret,
        hasTwimlAppSid,
        hasCallerId,
        hasAuthToken,
        hasTwilioSecrets: Boolean(hasAccountSid && hasAuthToken),
        callerId: config.TWILIO_CALLER_ID || null,
        defaultIdentity: config.DEFAULT_CLIENT_IDENTITY || 'agent-1',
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
      headers,
    }
  );
}

export async function onRequestOptions(context = {}) {
  return handleOptionsCors(context?.request, context?.env);
}
