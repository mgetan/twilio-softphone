// Cloudflare Pages Function / Worker Route: POST /api/setup
// Reads TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN strictly from server-side Cloudflare Secrets,
// auto-provisions Twilio API Key + TwiML App + phone link, and stores encrypted API Secret in KV.

import {
  isAuthorized,
  getRequiredPasscode,
  createSessionCookie,
  getCorsHeaders,
  handleOptionsCors,
} from './_auth.js';
import { getConfig, setMultiConfig, encryptSecret } from './_config.js';
import { formatE164, isValidPhoneNumber } from './_twilio_sms.js';

export async function onRequestPost(context) {
  const env = context.env;
  const request = context.request;

  let body = {};
  try {
    const rawText = await request.text();
    if (rawText && rawText.trim()) {
      body = JSON.parse(rawText);
    }
  } catch (_) {
    return new Response(
      JSON.stringify({ error: 'Invalid JSON request payload' }),
      {
        status: 400,
        headers: getCorsHeaders(request, env, { 'Content-Type': 'application/json' }),
      }
    );
  }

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

  const notificationPhone = (body.notificationPhoneNumber || body.NOTIFICATION_PHONE_NUMBER || '').trim();
  const selectedPhoneNumber = (body.selectedPhoneNumber || body.callerId || body.TWILIO_CALLER_ID || '').trim();

  // 2. Read Account SID & Auth Token strictly from server-side Cloudflare Secrets / env
  const accountSid = (await getConfig(env, 'TWILIO_ACCOUNT_SID')).trim();
  const authToken = (await getConfig(env, 'TWILIO_AUTH_TOKEN')).trim();

  if (!accountSid || !/^AC[0-9a-fA-F]{32}$/.test(accountSid)) {
    return new Response(
      JSON.stringify({
        error:
          'TWILIO_ACCOUNT_SID is not configured in Cloudflare Worker Secrets. Add a valid Account SID (starts with AC...) in Cloudflare Variables and Secrets.',
      }),
      {
        status: 400,
        headers: getCorsHeaders(request, env, { 'Content-Type': 'application/json' }),
      }
    );
  }

  if (!authToken || authToken.length < 16) {
    return new Response(
      JSON.stringify({
        error:
          'TWILIO_AUTH_TOKEN is not configured in Cloudflare Worker Secrets. Add your Twilio Auth Token in Cloudflare Variables and Secrets.',
      }),
      {
        status: 400,
        headers: getCorsHeaders(request, env, { 'Content-Type': 'application/json' }),
      }
    );
  }

  // 3. Verify Account SID & Auth Token directly with Twilio REST API
  const twilioAuthHeader = `Basic ${btoa(`${accountSid}:${authToken}`)}`;
  try {
    const accountVerifyRes = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}.json`, {
      headers: { Authorization: twilioAuthHeader },
    });

    if (!accountVerifyRes.ok) {
      const errJson = await accountVerifyRes.json().catch(() => ({}));
      return new Response(
        JSON.stringify({
          error: `Twilio Authentication Failed: ${errJson.message || 'Invalid Account SID or Auth Token'}. Check your Cloudflare Worker Secrets.`,
        }),
        {
          status: 400,
          headers: getCorsHeaders(request, env, { 'Content-Type': 'application/json' }),
        }
      );
    }
  } catch (err) {
    return new Response(
      JSON.stringify({ error: `Network error connecting to Twilio API: ${err.message}` }),
      {
        status: 502,
        headers: getCorsHeaders(request, env, { 'Content-Type': 'application/json' }),
      }
    );
  }

  let generatedApiKey = '';
  let generatedApiSecret = '';
  let generatedTwimlAppSid = '';
  let configuredCallerId = '';

  try {
    // 4. Automatically provision Twilio API Key & Secret
    const keyParams = new URLSearchParams();
    keyParams.set('FriendlyName', `Web Softphone Key - ${new Date().toISOString().slice(0, 10)}`);

    const keyRes = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Keys.json`, {
      method: 'POST',
      headers: {
        Authorization: twilioAuthHeader,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: keyParams.toString(),
    });

    if (!keyRes.ok) {
      const errJson = await keyRes.json().catch(() => ({}));
      throw new Error(`Failed to create Twilio API Key: ${errJson.message || keyRes.statusText}`);
    }

    const keyData = await keyRes.json();
    generatedApiKey = keyData.sid;
    generatedApiSecret = keyData.secret;

    // 5. Automatically create TwiML Application
    let publicOrigin = '';
    try {
      const reqUrl = new URL(request.url);
      publicOrigin = reqUrl.origin;
    } catch (_) {
      publicOrigin = 'https://twilio-softphone-agy.pages.dev';
    }

    const voiceWebhookUrl = `${publicOrigin}/api/voice`;

    const appParams = new URLSearchParams();
    appParams.set('FriendlyName', 'Web Softphone TwiML App');
    appParams.set('VoiceUrl', voiceWebhookUrl);
    appParams.set('VoiceMethod', 'POST');

    const appRes = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Applications.json`, {
      method: 'POST',
      headers: {
        Authorization: twilioAuthHeader,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: appParams.toString(),
    });

    if (!appRes.ok) {
      const errJson = await appRes.json().catch(() => ({}));
      throw new Error(`Failed to create TwiML App: ${errJson.message || appRes.statusText}`);
    }

    const appData = await appRes.json();
    generatedTwimlAppSid = appData.sid;

    // 6. Discover active Phone Numbers in Twilio Account
    const numbersRes = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/IncomingPhoneNumbers.json?PageSize=50`,
      {
        headers: { Authorization: twilioAuthHeader },
      }
    );

    let phoneNumbersList = [];
    if (numbersRes.ok) {
      const numbersData = await numbersRes.json();
      phoneNumbersList = numbersData.incoming_phone_numbers || [];
    }

    // Connect the primary or selected phone number to the new TwiML App
    if (phoneNumbersList.length > 0) {
      let targetNumberObj = phoneNumbersList[0];
      if (selectedPhoneNumber) {
        const cleanSelected = formatE164(selectedPhoneNumber);
        const match = phoneNumbersList.find(
          (p) => formatE164(p.phone_number) === cleanSelected || p.friendly_name === selectedPhoneNumber
        );
        if (match) {
          targetNumberObj = match;
        }
      }

      configuredCallerId = targetNumberObj.phone_number;

      const updateParams = new URLSearchParams();
      updateParams.set('VoiceApplicationSid', generatedTwimlAppSid);

      await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/IncomingPhoneNumbers/${targetNumberObj.sid}.json`,
        {
          method: 'POST',
          headers: {
            Authorization: twilioAuthHeader,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: updateParams.toString(),
        }
      ).catch((err) => {
        console.warn('[Twilio Number Link Warning]: Could not auto-link VoiceApplicationSid:', err);
      });
    } else if (selectedPhoneNumber) {
      configuredCallerId = formatE164(selectedPhoneNumber);
    }
  } catch (err) {
    return new Response(
      JSON.stringify({ error: `Twilio Auto-Provisioning Error: ${err.message}` }),
      {
        status: 500,
        headers: getCorsHeaders(request, env, { 'Content-Type': 'application/json' }),
      }
    );
  }

  // 7. Encrypt TWILIO_API_SECRET and store non-master config in Cloudflare KV
  // TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and APP_PASSCODE stay strictly in Cloudflare Secrets.
  const encryptedApiSecret = await encryptSecret(generatedApiSecret, authToken);

  const kvEntries = {
    TWILIO_API_KEY: generatedApiKey,
    TWILIO_API_SECRET: encryptedApiSecret,
    TWILIO_TWIML_APP_SID: generatedTwimlAppSid,
    TWILIO_CALLER_ID: configuredCallerId,
    DEFAULT_CLIENT_IDENTITY: 'agent-1',
  };

  if (notificationPhone && isValidPhoneNumber(notificationPhone)) {
    kvEntries.NOTIFICATION_PHONE_NUMBER = formatE164(notificationPhone);
  }

  const stored = await setMultiConfig(env, kvEntries);
  if (!stored) {
    console.warn('[Setup Warning]: KV Namespace (env.SOFTPHONE_CONFIG) not bound; running in memory/env fallback.');
  }

  // 8. Generate session cookie so user is immediately logged in
  const cookieVal = await createSessionCookie(env, 86400);
  const isSecure = request.url.startsWith('https:') || request.headers.get('x-forwarded-proto') === 'https';
  const cookieHeader = `softphone_session=${cookieVal}; Path=/; HttpOnly; SameSite=Strict; Max-Age=86400${
    isSecure ? '; Secure' : ''
  }`;

  const headers = getCorsHeaders(request, env, {
    'Content-Type': 'application/json',
    'Set-Cookie': cookieHeader,
  });

  return new Response(
    JSON.stringify({
      ok: true,
      message: 'Twilio account successfully connected and auto-configured!',
      configured: true,
      callerId: configuredCallerId,
      hasPhoneNumbers: Boolean(configuredCallerId),
      apiKey: generatedApiKey,
      twimlAppSid: generatedTwimlAppSid,
    }),
    {
      status: 200,
      headers,
    }
  );
}

export async function onRequestOptions(context = {}) {
  return handleOptionsCors(context?.request, context?.env);
}
