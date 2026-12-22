import assert from 'node:assert';
import {
  timingSafeEqual,
  evaluatePasscodeStrength,
  createSessionCookie,
  verifySessionCookie,
  isAuthorized,
  getCorsHeaders,
} from '../functions/api/_auth.js';
import { verifyTwilioSignature } from '../functions/api/_twilio_sig.js';
import { onRequestPost as loginPost } from '../functions/api/login.js';
import { onRequestPost as logoutPost } from '../functions/api/logout.js';
import { onRequestGet as configCheckGet } from '../functions/api/config-check.js';
import { onRequestGet as tokenGet } from '../functions/api/token.js';
import { onRequestPost as voicePost } from '../functions/api/voice.js';
import { onRequestGet as recordingAudioGet } from '../functions/api/recording-audio.js';

const mockEnv = {
  TWILIO_ACCOUNT_SID: 'ACmockaccount12345678901234567890',
  TWILIO_API_KEY: 'SKmockkey1234567890123456789012',
  TWILIO_API_SECRET: 'mocksecret1234567890123456789012',
  TWILIO_TWIML_APP_SID: 'APmockapp1234567890123456789012',
  TWILIO_AUTH_TOKEN: 'authtoken1234567890123456789012',
  APP_PASSCODE: 'correct-horse-battery-staple-99!',
};

function createRequest(url, options = {}) {
  return new Request(url, options);
}

async function runSecurityTests() {
  console.log('🔒 Starting Security Hardening & Session Auth Test Suite...\n');

  // 1. Constant-Time Comparison
  console.log('--- 1. Testing timingSafeEqual() ---');
  {
    assert.strictEqual(timingSafeEqual('hello', 'hello'), true);
    assert.strictEqual(timingSafeEqual('hello', 'world'), false);
    assert.strictEqual(timingSafeEqual('hello', 'hell'), false);
    assert.strictEqual(timingSafeEqual('hello', 'helloo'), false);
    assert.strictEqual(timingSafeEqual('', ''), true);
    assert.strictEqual(timingSafeEqual('a', 'b'), false);
    assert.strictEqual(timingSafeEqual(null, 'test'), false);
    assert.strictEqual(timingSafeEqual(undefined, undefined), false);
    console.log('✓ timingSafeEqual works across matching, non-matching, and edge-case inputs');
  }

  // 2. Passcode Strength Evaluator
  console.log('\n--- 2. Testing evaluatePasscodeStrength() ---');
  {
    // Too short
    assert.strictEqual(evaluatePasscodeStrength('short-pass').isStrong, false);
    assert.ok(evaluatePasscodeStrength('short-pass').warning.includes('16'));

    // Too few unique characters
    assert.strictEqual(evaluatePasscodeStrength('aaaaaaaaaaaaaaaa').isStrong, false);

    // Repeated characters
    assert.strictEqual(evaluatePasscodeStrength('abcdefgh11111111').isStrong, false);

    // Common weak words
    assert.strictEqual(evaluatePasscodeStrength('admin-system-access-key').isStrong, false);
    assert.strictEqual(evaluatePasscodeStrength('my-voice-softphone-code').isStrong, false);
    assert.strictEqual(evaluatePasscodeStrength('passcode-entry-key-1234').isStrong, false);
    assert.strictEqual(evaluatePasscodeStrength('standard-password-12345').isStrong, false);

    // Sequential numbers
    assert.strictEqual(evaluatePasscodeStrength('0123456789012345').isStrong, false);

    // Strong passcode
    const strong = evaluatePasscodeStrength('correct-horse-battery-staple-99!');
    assert.strictEqual(strong.isStrong, true);
    assert.strictEqual(strong.warning, undefined);

    console.log('✓ evaluatePasscodeStrength enforces 16+ chars and rejects trivial/common patterns');
  }

  // 3. Session Cookie Signing & Verification
  console.log('\n--- 3. Testing Session Cookie Creation & Verification ---');
  {
    const cookieVal = await createSessionCookie(mockEnv, 3600);
    assert.ok(cookieVal.includes('.'), 'Cookie should be formatted as payload.signature');

    // Valid cookie
    const valid = await verifySessionCookie(cookieVal, mockEnv);
    assert.strictEqual(valid, true, 'Valid cookie must verify successfully');

    // Tampered payload
    const [payload, sig] = cookieVal.split('.');
    const tamperedPayload = payload.slice(0, -2) + 'AA';
    const tamperedRes = await verifySessionCookie(`${tamperedPayload}.${sig}`, mockEnv);
    assert.strictEqual(tamperedRes, false, 'Tampered payload must fail verification');

    // Tampered signature
    const tamperedSig = sig.slice(0, -2) + 'BB';
    const tamperedSigRes = await verifySessionCookie(`${payload}.${tamperedSig}`, mockEnv);
    assert.strictEqual(tamperedSigRes, false, 'Tampered signature must fail verification');

    // Malformed cookie string
    assert.strictEqual(await verifySessionCookie('invalid-token', mockEnv), false);
    assert.strictEqual(await verifySessionCookie('', mockEnv), false);

    console.log('✓ HMAC-SHA256 session cookie signs and validates in constant time');
  }

  // 4. Request Authorization (isAuthorized)
  console.log('\n--- 4. Testing isAuthorized() Guard ---');
  {
    // 4.1 No auth provided -> false
    const unauthReq = createRequest('https://softphone.test/api/token');
    assert.strictEqual(await isAuthorized(unauthReq, mockEnv), false);

    // 4.2 Query string ?passcode= -> MUST BE REJECTED!
    const queryPassReq = createRequest('https://softphone.test/api/token?passcode=correct-horse-battery-staple-99!');
    assert.strictEqual(await isAuthorized(queryPassReq, mockEnv), false, 'Query string ?passcode= must NOT authorize request');

    // 4.3 Authorization: Bearer <valid> -> true
    const bearerReq = createRequest('https://softphone.test/api/token', {
      headers: { Authorization: 'Bearer correct-horse-battery-staple-99!' },
    });
    assert.strictEqual(await isAuthorized(bearerReq, mockEnv), true);

    // 4.4 Authorization: Bearer <invalid> -> false
    const badBearerReq = createRequest('https://softphone.test/api/token', {
      headers: { Authorization: 'Bearer wrong-passcode' },
    });
    assert.strictEqual(await isAuthorized(badBearerReq, mockEnv), false);

    // 4.5 HttpOnly Cookie: softphone_session -> true
    const sessionCookie = await createSessionCookie(mockEnv, 3600);
    const cookieReq = createRequest('https://softphone.test/api/token', {
      headers: { Cookie: `other=123; softphone_session=${sessionCookie}; user=agent` },
    });
    assert.strictEqual(await isAuthorized(cookieReq, mockEnv), true);

    // 4.6 Unrestricted environment (no APP_PASSCODE) -> true
    const noPassEnv = { ...mockEnv, APP_PASSCODE: '' };
    assert.strictEqual(await isAuthorized(unauthReq, noPassEnv), true);

    console.log('✓ isAuthorized() strictly enforces cookie or Bearer auth and drops ?passcode=');
  }

  // 5. Login and Logout Endpoints
  console.log('\n--- 5. Testing POST /api/login and POST /api/logout ---');
  {
    // 5.1 Invalid login
    const badLoginReq = createRequest('https://softphone.test/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'wrong' }),
    });
    const badLoginRes = await loginPost({ request: badLoginReq, env: mockEnv });
    assert.strictEqual(badLoginRes.status, 401);

    // 5.2 Successful login
    const goodLoginReq = createRequest('https://softphone.test/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'correct-horse-battery-staple-99!' }),
    });
    const goodLoginRes = await loginPost({ request: goodLoginReq, env: mockEnv });
    assert.strictEqual(goodLoginRes.status, 200);

    const setCookie = goodLoginRes.headers.get('Set-Cookie');
    assert.ok(setCookie, 'Should issue Set-Cookie header');
    assert.ok(setCookie.includes('softphone_session='), 'Should contain softphone_session cookie');
    assert.ok(setCookie.includes('HttpOnly'), 'Should be HttpOnly');
    assert.ok(setCookie.includes('SameSite=Strict'), 'Should be SameSite=Strict');

    // 5.3 Successful logout
    const logoutReq = createRequest('https://softphone.test/api/logout', { method: 'POST' });
    const logoutRes = await logoutPost({ request: logoutReq, env: mockEnv });
    assert.strictEqual(logoutRes.status, 200);
    const clearCookie = logoutRes.headers.get('Set-Cookie');
    assert.ok(clearCookie.includes('Max-Age=0'), 'Logout must clear cookie with Max-Age=0');

    console.log('✓ POST /api/login issues signed HttpOnly cookie and POST /api/logout clears it');
  }

  // 6. Config Check Passcode Policy Exposure
  console.log('\n--- 6. Testing GET /api/config-check Passcode Policy ---');
  {
    const configReq = createRequest('https://softphone.test/api/config-check');
    const configRes = await configCheckGet({ request: configReq, env: mockEnv });
    const configData = await configRes.json();

    assert.strictEqual(configData.requiresPasscode, true);
    assert.ok(configData.passcodePolicy, 'Should include passcodePolicy object');
    assert.strictEqual(configData.passcodePolicy.isStrong, true);
    assert.strictEqual(configData.passcode, undefined, 'Passcode value itself must never be exposed');

    console.log('✓ GET /api/config-check safely exposes passcode policy without leaking credentials');
  }

  // 7. Twilio Webhook Signature Verification
  console.log('\n--- 7. Testing Twilio Webhook Signature Verification ---');
  {
    // Generate valid Twilio signature for test
    const testUrl = 'https://softphone.test/api/voice';
    const params = { To: '+15005550006', From: '+14155551234', CallSid: 'CAtest123' };

    // Compute expected HMAC-SHA1
    const sortedKeys = Object.keys(params).sort();
    let dataToSign = testUrl;
    for (const k of sortedKeys) {
      dataToSign += k + params[k];
    }

    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw',
      enc.encode(mockEnv.TWILIO_AUTH_TOKEN),
      { name: 'HMAC', hash: 'SHA-1' },
      false,
      ['sign']
    );
    const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(dataToSign));
    let binary = '';
    const bytes = new Uint8Array(sigBuf);
    for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
    const validSignature = btoa(binary);

    // Valid signature
    const validReq = createRequest(testUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Twilio-Signature': validSignature,
      },
      body: new URLSearchParams(params).toString(),
    });
    const validCheck = await verifyTwilioSignature(validReq, params, mockEnv);
    assert.strictEqual(validCheck.valid, true);

    // Invalid signature
    const invalidReq = createRequest(testUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Twilio-Signature': 'invalid_signature_xyz',
      },
      body: new URLSearchParams(params).toString(),
    });
    const invalidCheck = await verifyTwilioSignature(invalidReq, params, mockEnv);
    assert.strictEqual(invalidCheck.valid, false);

    // Voice webhook rejection on invalid signature
    const voiceRes = await voicePost({ request: invalidReq, env: mockEnv });
    assert.strictEqual(voiceRes.status, 403, 'Webhook with invalid signature must return 403 Forbidden');

    console.log('✓ Twilio Webhook signature verification validates authentic webhooks and rejects spoofed requests with 403');
  }

  // 8. XML Injection Guard in /api/voice
  console.log('\n--- 8. Testing XML Injection Escaping in /api/voice ---');
  {
    const injectionTo = 'agent-1</Client><Say>Hacked</Say><Client>';
    const formParams = new URLSearchParams({
      To: injectionTo,
      From: '+14155551234',
      CallSid: 'CAtest999',
    });

    const req = createRequest('https://softphone.test/api/voice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formParams.toString(),
    });

    const envWithoutToken = { ...mockEnv, TWILIO_AUTH_TOKEN: '' };
    const res = await voicePost({ request: req, env: envWithoutToken });
    const xml = await res.text();

    assert.ok(!xml.includes('<Say>Hacked</Say>'), 'Malicious XML tags must not be executed or unescaped');
    assert.ok(xml.includes('&lt;') || xml.includes('Invalid destination'), 'XML special characters must be escaped or rejected');

    console.log('✓ XML injection attempts are safely sanitized and escaped');
  }

  // 9. Strict Recording SID and Cache-Control
  console.log('\n--- 9. Testing Recording Audio SID Validation & Cache-Control ---');
  {
    const sessionCookie = await createSessionCookie(mockEnv, 3600);

    // Directory traversal attempt
    const traversalReq = createRequest('https://softphone.test/api/recording-audio?sid=../../etc/passwd', {
      headers: { Cookie: `softphone_session=${sessionCookie}` },
    });
    const traversalRes = await recordingAudioGet({ request: traversalReq, env: mockEnv });
    assert.strictEqual(traversalRes.status, 400, 'Directory traversal / invalid SID pattern must return 400');

    // Valid 32-hex SID
    const validSid = 'RE11111111111111111111111111111111';
    // Mock Twilio response
    const origFetch = globalThis.fetch;
    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
    });

    const validReq = createRequest(`https://softphone.test/api/recording-audio?sid=${validSid}`, {
      headers: { Cookie: `softphone_session=${sessionCookie}` },
    });
    const validRes = await recordingAudioGet({ request: validReq, env: mockEnv });
    assert.strictEqual(validRes.status, 200);
    assert.strictEqual(validRes.headers.get('Cache-Control'), 'private, no-store');

    globalThis.fetch = origFetch;

    console.log('✓ Recording audio strictly validates SID pattern and enforces private, no-store caching');
  }

  console.log('\n🎉 ALL SECURITY HARDENING TESTS PASSED WITH 100% SUCCESS!');
}

runSecurityTests().catch((err) => {
  console.error('\n❌ Security test failed:', err);
  process.exit(1);
});
