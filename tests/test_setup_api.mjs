import assert from 'node:assert';
import { onRequestPost as setupPost, onRequestOptions as setupOptions } from '../functions/api/setup.js';
import { onRequestGet as configCheckGet } from '../functions/api/config-check.js';
import { onRequestGet as tokenGet } from '../functions/api/token.js';
import { onRequestPost as settingsPost } from '../functions/api/settings.js';
import { onRequestGet as greetingAudioGet } from '../functions/api/greeting-audio.js';
import { onRequestPost as callStatusPost } from '../functions/api/call-status.js';
import { createSessionCookie } from '../functions/api/_auth.js';
import { getConfig, setConfig, setMultiConfig, getAllConfig } from '../functions/api/_config.js';

// Mock in-memory KV namespace
function createMockKV() {
  const store = new Map();
  return {
    get: async (key) => store.get(key) || null,
    put: async (key, val) => store.set(key, val),
    delete: async (key) => store.delete(key),
    _store: store,
  };
}

function createJsonPost(body = {}, headers = {}) {
  return {
    request: new Request('https://softphone.test/api/setup', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
      body: JSON.stringify(body),
    }),
  };
}

async function runSetupApiTests() {
  console.log('🧪 Starting Twilio 1-Click Auto-Provisioning & KV Setup Unit Tests...\n');

  const mockKV = createMockKV();
  const mockEnv = {
    SOFTPHONE_CONFIG: mockKV,
    APP_PASSCODE: 'test-secure-passcode-123!',
  };
  const validSessionToken = await createSessionCookie(mockEnv);
  const authHeaders = { Cookie: `softphone_session=${validSessionToken}` };

  // 1. Validation & Security Edge Cases
  console.log('--- 1. Testing Security Gate, Validation & Bad Inputs ---');
  {
    // 1.1 Malformed JSON body -> 400
    const res1 = await setupPost({
      request: new Request('https://softphone.test/api/setup', { method: 'POST', body: 'invalid-json' }),
      env: mockEnv,
    });
    assert.strictEqual(res1.status, 400);
    const err1 = await res1.json();
    assert.ok(err1.error.includes('Invalid JSON'), 'Malformed JSON returns 400 Invalid JSON error');

    // 1.2 Missing session cookie when APP_PASSCODE is set -> 401
    const unauthReq = createJsonPost({
      accountSid: 'AC11111111111111111111111111111111',
      authToken: 'mocktoken1234567890',
    });
    const resUnauth = await setupPost({ request: unauthReq.request, env: mockEnv });
    assert.strictEqual(resUnauth.status, 401);
    const errUnauth = await resUnauth.json();
    assert.strictEqual(errUnauth.requiresLogin, true);
    console.log('✓ Rejects unauthenticated POST /api/setup with HTTP 401 when APP_PASSCODE is set');

    // 1.3 Missing TWILIO_ACCOUNT_SID in env (even if body supplies one) -> 400
    const req2 = createJsonPost(
      { accountSid: 'AC11111111111111111111111111111111', authToken: 'mocktoken1234567890' },
      authHeaders
    );
    const res2 = await setupPost({ request: req2.request, env: mockEnv });
    assert.strictEqual(res2.status, 400);

    // 1.4 Invalid TWILIO_ACCOUNT_SID pattern in env -> 400
    const badSidEnv = { ...mockEnv, TWILIO_ACCOUNT_SID: 'INVALID_SID', TWILIO_AUTH_TOKEN: 'mocktoken1234567890' };
    const req3 = createJsonPost({}, authHeaders);
    const res3 = await setupPost({ request: req3.request, env: badSidEnv });
    assert.strictEqual(res3.status, 400);

    // 1.5 Missing / too-short TWILIO_AUTH_TOKEN in env -> 400
    const shortTokenEnv = { ...mockEnv, TWILIO_ACCOUNT_SID: 'AC11111111111111111111111111111111', TWILIO_AUTH_TOKEN: 'short' };
    const req4 = createJsonPost({}, authHeaders);
    const res4 = await setupPost({ request: req4.request, env: shortTokenEnv });
    assert.strictEqual(res4.status, 400);

    console.log('✓ Rejects malformed JSON, missing/invalid server-side Account SID, and short/missing Auth Token with HTTP 400');
  }

  // 1b. Upstream Twilio Error Edge Cases & _config.js Fallbacks
  console.log('\n--- 1b. Testing Upstream Twilio API Failures & _config.js KV Fallbacks ---');
  {
    const origFetch = globalThis.fetch;
    const secretsEnv = {
      ...mockEnv,
      TWILIO_ACCOUNT_SID: 'AC11111111111111111111111111111111',
      TWILIO_AUTH_TOKEN: 'wrongtoken1234567890',
    };

    // Twilio 401 authentication failure -> 400
    globalThis.fetch = async () => ({
      ok: false,
      status: 401,
      json: async () => ({ message: 'Authenticate' }),
    });
    const badCredsRes = await setupPost({ request: createJsonPost({}, authHeaders).request, env: secretsEnv });
    assert.strictEqual(badCredsRes.status, 400);
    const badCredsData = await badCredsRes.json();
    assert.ok(badCredsData.error.includes('Twilio Authentication Failed'));

    // Network exception during Twilio Account verification -> 502
    globalThis.fetch = async () => {
      throw new Error('ECONNREFUSED');
    };
    const netFailRes = await setupPost({
      request: createJsonPost({}, authHeaders).request,
      env: secretsEnv,
    });
    assert.strictEqual(netFailRes.status, 502);

    // Key creation failure after account verification -> 500
    globalThis.fetch = async (url) => {
      if (url.includes('/Accounts/AC11111111111111111111111111111111.json')) {
        return { ok: true, status: 200, json: async () => ({ sid: 'AC11111111111111111111111111111111' }) };
      }
      return { ok: false, status: 500, statusText: 'Internal Server Error', json: async () => ({ message: 'Key limit exceeded' }) };
    };
    const keyFailRes = await setupPost({
      request: createJsonPost({}, authHeaders).request,
      env: secretsEnv,
    });
    assert.strictEqual(keyFailRes.status, 500);

    globalThis.fetch = origFetch;
    console.log('✓ Upstream Twilio 401 (400), network error (502), and key creation failure (500) handled cleanly');

    // _config.js fallback tests: KV missing or throwing error falls back to env vars
    const envOnly = { TWILIO_CALLER_ID: ' +15550009999 ', APP_PASSCODE: 'env-passcode' };
    assert.strictEqual(await getConfig(envOnly, 'TWILIO_CALLER_ID'), '+15550009999');
    assert.strictEqual(await setConfig(envOnly, 'TWILIO_CALLER_ID', '+15551112222'), false);
    assert.strictEqual(await setMultiConfig(envOnly, { TWILIO_CALLER_ID: '+15551112222' }), false);

    const throwingKVEnv = {
      SOFTPHONE_CONFIG: {
        get: async () => {
          throw new Error('KV read timeout');
        },
      },
      TWILIO_CALLER_ID: '+15558887777',
    };
    assert.strictEqual(await getConfig(throwingKVEnv, 'TWILIO_CALLER_ID'), '+15558887777');
    const allCfg = await getAllConfig(envOnly);
    assert.strictEqual(allCfg.TWILIO_CALLER_ID, '+15550009999');
    assert.strictEqual(allCfg.APP_PASSCODE, 'env-passcode');

    // OPTIONS CORS preflight on /api/setup
    const optRes = await setupOptions({ request: new Request('https://softphone.test/api/setup', { method: 'OPTIONS' }), env: mockEnv });
    assert.strictEqual(optRes.status, 204);
    console.log('✓ _config.js KV fallback to env vars and error resilience verified');
  }

  // 2. Successful Auto-Provisioning & KV Storage
  console.log('\n--- 2. Testing Full Auto-Provisioning Flow ---');
  {
    const origFetch = globalThis.fetch;
    const fetchCalls = [];

    globalThis.fetch = async (url, options = {}) => {
      fetchCalls.push({ url, options });

      // Account verification
      if (url.endsWith('.json') && url.includes('/Accounts/AC11111111111111111111111111111111.json')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ sid: 'AC11111111111111111111111111111111', status: 'active' }),
        };
      }

      // Keys creation
      if (url.includes('/Keys.json')) {
        return {
          ok: true,
          status: 201,
          json: async () => ({ sid: 'SKautoapikey12345678901234567890', secret: 'autosecret12345678901234567890' }),
        };
      }

      // TwiML Applications creation
      if (url.includes('/Applications.json')) {
        return {
          ok: true,
          status: 201,
          json: async () => ({ sid: 'APautotwimlapp12345678901234567890' }),
        };
      }

      // Phone numbers list
      if (url.includes('/IncomingPhoneNumbers.json')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            incoming_phone_numbers: [
              {
                sid: 'PNmocknumber12345',
                phone_number: '+15559876543',
                friendly_name: 'Main Business Line',
              },
            ],
          }),
        };
      }

      // Phone number update
      if (url.includes('/IncomingPhoneNumbers/PNmocknumber12345.json')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ sid: 'PNmocknumber12345', voice_application_sid: 'APautotwimlapp12345678901234567890' }),
        };
      }

      return { ok: false, status: 404, json: async () => ({ error: 'Not found' }) };
    };

    const configuredEnv = {
      ...mockEnv,
      TWILIO_ACCOUNT_SID: 'AC11111111111111111111111111111111',
      TWILIO_AUTH_TOKEN: 'authtoken12345678901234567890',
    };
    const sessionToken = await createSessionCookie(configuredEnv);
    const setupReq = createJsonPost(
      {
        notificationPhoneNumber: '+14155559999',
        passcode: 'attempted-kv-passcode-override',
        APP_PASSCODE: 'attempted-kv-passcode-override-2',
      },
      {
        Cookie: `softphone_session=${sessionToken}`,
      }
    );

    const res = await setupPost({ request: setupReq.request, env: configuredEnv });
    assert.strictEqual(res.status, 200);

    const data = await res.json();
    assert.strictEqual(data.ok, true);
    assert.strictEqual(data.configured, true);
    assert.strictEqual(data.callerId, '+15559876543');
    assert.strictEqual(data.apiKey, 'SKautoapikey12345678901234567890');
    assert.strictEqual(data.twimlAppSid, 'APautotwimlapp12345678901234567890');

    // Check Set-Cookie header issued
    const setCookie = res.headers.get('Set-Cookie');
    assert.ok(setCookie && setCookie.includes('softphone_session='), 'Should issue softphone_session HttpOnly cookie');

    // Verify stored values in KV: API Secret is AES-GCM encrypted; SID/AuthToken/Passcode are NEVER in KV
    assert.strictEqual(mockKV._store.has('TWILIO_ACCOUNT_SID'), false, 'TWILIO_ACCOUNT_SID must never be written to KV');
    assert.strictEqual(mockKV._store.has('TWILIO_AUTH_TOKEN'), false, 'TWILIO_AUTH_TOKEN must never be written to KV');
    assert.strictEqual(mockKV._store.has('APP_PASSCODE'), false, 'KV store must not contain APP_PASSCODE key');

    assert.strictEqual(await mockKV.get('TWILIO_API_KEY'), 'SKautoapikey12345678901234567890');
    const rawEncryptedSecret = await mockKV.get('TWILIO_API_SECRET');
    assert.ok(rawEncryptedSecret && rawEncryptedSecret.startsWith('enc:v1:'), 'TWILIO_API_SECRET must be AES-GCM encrypted in KV');
    assert.notStrictEqual(rawEncryptedSecret, 'autosecret12345678901234567890');
    assert.strictEqual(await getConfig(configuredEnv, 'TWILIO_API_SECRET'), 'autosecret12345678901234567890');

    assert.strictEqual(await mockKV.get('TWILIO_TWIML_APP_SID'), 'APautotwimlapp12345678901234567890');
    assert.strictEqual(await mockKV.get('TWILIO_CALLER_ID'), '+15559876543');
    assert.strictEqual(await mockKV.get('NOTIFICATION_PHONE_NUMBER'), '+14155559999');

    console.log('✓ Auto-provisions Twilio API keys from server secrets, encrypts API secret in KV, and never stores master secrets in KV');

    // 3. Verify that GET /api/config-check reads from KV + secrets and reports configured: true
    console.log('\n--- 3. Testing /api/config-check with KV Configuration ---');
    const checkRes = await configCheckGet({ request: new Request('https://softphone.test/api/config-check'), env: configuredEnv });
    assert.strictEqual(checkRes.status, 200);
    const checkData = await checkRes.json();
    assert.strictEqual(checkData.configured, true);
    assert.strictEqual(checkData.requiresPasscode, true);
    assert.strictEqual(checkData.details.hasTwilioSecrets, true);
    assert.strictEqual(checkData.details.callerId, '+15559876543');
    assert.strictEqual(checkData.details.notificationPhoneNumber, '+14155559999');
    console.log('✓ /api/config-check successfully reports configured: true directly from KV + Secrets');

    // 4. Verify that GET /api/token reads decrypted secret from KV and returns a valid WebRTC token
    console.log('\n--- 4. Testing /api/token with KV Configuration & Session Cookie ---');
    const tokenReq = new Request('https://softphone.test/api/token', {
      headers: {
        Cookie: setCookie.split(';')[0],
      },
    });
    const tokenRes = await tokenGet({ request: tokenReq, env: configuredEnv });
    assert.strictEqual(tokenRes.status, 200);
    const tokenData = await tokenRes.json();
    assert.ok(tokenData.token, 'Should return generated JWT Voice token');
    assert.strictEqual(tokenData.identity, 'agent-1');
    console.log('✓ /api/token generates WebRTC voice access token authenticated via session cookie & encrypted KV keys');

    // 5. Verify POST /api/settings, GET /api/greeting-audio, and /api/call-status <Play> mode
    console.log('\n--- 5. Testing /api/settings, /api/greeting-audio & <Play> TwiML ---');

    // Unauthenticated settings update -> 401
    const unauthSettingsRes = await settingsPost({
      request: new Request('https://softphone.test/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ missedCallSmsBody: 'Should fail' }),
      }),
      env: configuredEnv,
    });
    assert.strictEqual(unauthSettingsRes.status, 401, 'Unauthenticated POST /api/settings must return 401');

    // Save custom SMS body + recorded audio greeting
    const sampleWavBase64 = btoa('RIFFmockwavedata');
    const authSettingsRes = await settingsPost({
      request: new Request('https://softphone.test/api/settings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: setCookie.split(';')[0],
        },
        body: JSON.stringify({
          notificationPhoneNumber: '+14155550101',
          missedCallSmsBody: 'Sorry we missed your call! Text us here.',
          missedCallVoiceGreeting: 'Custom text greeting',
          voicemailGreetingMode: 'audio',
          greetingAudioBase64: sampleWavBase64,
          greetingAudioType: 'audio/wav',
        }),
      }),
      env: configuredEnv,
    });
    assert.strictEqual(authSettingsRes.status, 200);
    const settingsData = await authSettingsRes.json();
    assert.strictEqual(settingsData.ok, true);
    assert.strictEqual(settingsData.details.missedCallSmsBody, 'Sorry we missed your call! Text us here.');
    assert.strictEqual(settingsData.details.voicemailGreetingMode, 'audio');
    assert.strictEqual(settingsData.details.hasGreetingAudio, true);

    // Fetch greeting audio endpoint
    const audioRes = await greetingAudioGet({
      request: new Request('https://softphone.test/api/greeting-audio'),
      env: configuredEnv,
    });
    assert.strictEqual(audioRes.status, 200);
    assert.strictEqual(audioRes.headers.get('Content-Type'), 'audio/wav');
    const audioText = await audioRes.text();
    assert.strictEqual(audioText, 'RIFFmockwavedata');

    // Verify /api/call-status uses <Play> when voicemailGreetingMode === 'audio'
    const webhookUrl = 'https://softphone.test/api/call-status';
    const paramsObj = {
      CallSid: 'CA111',
      DialCallStatus: 'no-answer',
      From: 'client:agent-2',
      To: '+15559876543',
    };
    let dataToSign = webhookUrl;
    for (const k of Object.keys(paramsObj).sort()) {
      dataToSign += k + paramsObj[k];
    }
    const enc = new TextEncoder();
    const hmacKey = await crypto.subtle.importKey(
      'raw',
      enc.encode('authtoken12345678901234567890'),
      { name: 'HMAC', hash: 'SHA-1' },
      false,
      ['sign']
    );
    const sigBuf = await crypto.subtle.sign('HMAC', hmacKey, enc.encode(dataToSign));
    const sigBytes = new Uint8Array(sigBuf);
    let sigBin = '';
    for (let i = 0; i < sigBytes.byteLength; i++) sigBin += String.fromCharCode(sigBytes[i]);
    const validTwilioSig = btoa(sigBin);

    const formBody = new URLSearchParams(paramsObj);
    const callStatusRes = await callStatusPost({
      request: new Request(webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-Twilio-Signature': validTwilioSig,
        },
        body: formBody.toString(),
      }),
      env: configuredEnv,
    });
    assert.strictEqual(callStatusRes.status, 200);
    const twiml = await callStatusRes.text();
    assert.ok(twiml.includes('<Play>https://softphone.test/api/greeting-audio</Play>'), 'Missed call TwiML should use <Play> when audio mode is active');

    // Clear audio greeting and verify fallback to text mode
    const clearRes = await settingsPost({
      request: new Request('https://softphone.test/api/settings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: setCookie.split(';')[0],
        },
        body: JSON.stringify({ clearGreetingAudio: true }),
      }),
      env: configuredEnv,
    });
    assert.strictEqual(clearRes.status, 200);
    const clearData = await clearRes.json();
    assert.strictEqual(clearData.details.hasGreetingAudio, false);
    assert.strictEqual(clearData.details.voicemailGreetingMode, 'text');

    console.log('✓ /api/settings, /api/greeting-audio, and <Play> TwiML mode verified end-to-end');

    globalThis.fetch = origFetch;
  }

  console.log('\n🎉 ALL AUTO-PROVISIONING & KV SETUP TESTS PASSED PERFECTLY!');
}

runSetupApiTests().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
