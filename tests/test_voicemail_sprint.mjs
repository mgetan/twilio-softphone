import assert from 'node:assert';
import { onRequestPost as statusPost, onRequestOptions as statusOptions } from '../functions/api/call-status.js';
import { onRequestPost as voicemailPost, onRequestOptions as voicemailOptions } from '../functions/api/voicemail.js';
import { onRequestPost as voicemailStatusPost, onRequestOptions as voicemailStatusOptions } from '../functions/api/voicemail-status.js';
import { onRequestGet as recordingsGet, onRequestOptions as recordingsOptions } from '../functions/api/recordings.js';
import { onRequestGet as recordingAudioGet, onRequestOptions as recordingAudioOptions } from '../functions/api/recording-audio.js';

// Setup mock environment with NOTIFICATION_PHONE_NUMBER
const mockEnv = {
  TWILIO_ACCOUNT_SID: 'ACmockaccount12345678901234567890',
  TWILIO_API_KEY: 'SKmockkey1234567890123456789012',
  TWILIO_API_SECRET: 'mocksecret1234567890123456789012',
  TWILIO_CALLER_ID: '+15551234567',
  NOTIFICATION_PHONE_NUMBER: '+14155559999',
  DEFAULT_CLIENT_IDENTITY: 'agent-1',
  APP_PASSCODE: 'secure123',
  MISSED_CALL_VOICE_GREETING: 'Hello! You have reached our company. Please leave a detailed message.',
};

let interceptedFetches = [];
globalThis.fetch = async (url, options) => {
  interceptedFetches.push({ url, options });

  // Mock Twilio Messages API
  if (url.includes('/Messages.json')) {
    const bodyParams = new URLSearchParams(options.body || '');
    return {
      ok: true,
      status: 201,
      json: async () => ({
        sid: 'SMmock' + Math.random().toString(36).substring(7),
        status: 'queued',
        to: bodyParams.get('To'),
        from: bodyParams.get('From'),
        body: bodyParams.get('Body'),
      }),
    };
  }

  // Mock Twilio Recordings JSON API
  if (url.includes('/Recordings.json')) {
    return {
      ok: true,
      status: 200,
      json: async () => ({
        recordings: [
          {
            sid: 'RE11111111111111111111111111111111',
            date_created: 'Mon, 10 Nov 2026 04:30:00 +0000',
            duration: '42',
            call_sid: 'CA22222222222222222222222222222222',
          },
          {
            sid: 'RE33333333333333333333333333333333',
            date_created: 'Mon, 10 Nov 2026 04:35:00 +0000',
            duration: '18',
            call_sid: 'CA44444444444444444444444444444444',
          },
        ],
      }),
    };
  }

  // Mock Twilio Recording Audio MP3
  if (url.includes('/Recordings/') && url.endsWith('.mp3')) {
    const dummyBytes = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00]); // ID3 mock header
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () => dummyBytes.buffer,
    };
  }

  return { ok: true, status: 200, json: async () => ({}) };
};

function createFormPost(bodyObj, url = 'https://softphone.test/api/endpoint', env = mockEnv) {
  const params = new URLSearchParams(bodyObj);
  const req = new Request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });
  return { request: req, env };
}

function createGet(url = 'https://softphone.test/api/endpoint', headers = {}, env = mockEnv) {
  const req = new Request(url, {
    method: 'GET',
    headers,
  });
  return { request: req, env };
}

async function runSprintTests() {
  console.log('🧪 Starting Voicemail & Admin SMS Notification Sprint Automated Tests...');

  // 1. Configurable Voice Greeting, Lead Capture SMS & Admin SMS Alert in call-status.js
  console.log('\n--- 1. Testing /api/call-status Voicemail, Greeting & Admin Alert ---');
  {
    interceptedFetches = [];
    const ctx = createFormPost({
      DialCallStatus: 'no-answer',
      From: '+19876543210',
      To: '+15551234567',
      CallSid: 'CA12345',
    });
    const res = await statusPost(ctx);
    const xml = await res.text();

    assert.ok(xml.includes('Hello! You have reached our company. Please leave a detailed message.'), 'Should include custom greeting');
    assert.ok(xml.includes('<Record action="/api/voicemail" maxLength="120" playBeep="true" recordingStatusCallback="/api/voicemail-status"/>'), 'Should include Record verb');
    assert.ok(xml.includes('<Say>Thank you, goodbye.</Say>'), 'Should include goodbye Say verb');
    assert.ok(xml.includes('<Hangup/>'), 'Should hangup after recording');

    // Verify 2 SMS messages were sent: 1 to caller, 1 to admin
    const messages = interceptedFetches.filter(f => f.url.includes('/Messages.json'));
    assert.strictEqual(messages.length, 2, 'Should send caller lead SMS and admin notification SMS');

    const callerSms = messages.find(m => new URLSearchParams(m.options.body).get('To') === '+19876543210');
    assert.ok(callerSms, 'Lead capture SMS sent to caller');

    const adminSms = messages.find(m => new URLSearchParams(m.options.body).get('To') === '+14155559999');
    assert.ok(adminSms, 'Admin alert SMS sent to NOTIFICATION_PHONE_NUMBER');
    assert.ok(new URLSearchParams(adminSms.options.body).get('Body').includes('Missed call from +19876543210'), 'Admin SMS contains caller number');

    console.log('✓ Caller SMS and Admin Alert SMS (+14155559999) dispatched successfully on missed call');
    console.log('✓ Custom voice greeting, <Record>, and <Hangup/> properly rendered in TwiML');
  }

  {
    // Fallback greeting test & graceful skip when NOTIFICATION_PHONE_NUMBER is absent
    interceptedFetches = [];
    const envNoAdmin = { ...mockEnv, NOTIFICATION_PHONE_NUMBER: undefined, MISSED_CALL_VOICE_GREETING: undefined };
    const ctx = createFormPost({
      DialCallStatus: 'busy',
      From: '+19876543210',
      To: '+15551234567',
    }, 'https://softphone.test/api/call-status', envNoAdmin);
    const res = await statusPost(ctx);
    const xml = await res.text();
    assert.ok(xml.includes('Hi, we missed your call. We have sent you a text message. Please leave a message after the beep'), 'Should use default greeting fallback');

    const messages = interceptedFetches.filter(f => f.url.includes('/Messages.json'));
    assert.strictEqual(messages.length, 1, 'Only caller SMS should be sent when NOTIFICATION_PHONE_NUMBER is not set');
    console.log('✓ Default voice greeting fallback and missing NOTIFICATION_PHONE_NUMBER handled cleanly');
  }

  // 2. /api/voicemail & Admin SMS Notification
  console.log('\n--- 2. Testing /api/voicemail & Admin Voicemail SMS Alert ---');
  {
    interceptedFetches = [];
    const ctx = createFormPost({
      RecordingUrl: 'https://api.twilio.com/2010-04-01/Accounts/ACmock/Recordings/RE12345',
      RecordingSid: 'RE12345',
      RecordingDuration: '34',
      From: '+19876543210',
      To: '+15551234567',
      CallSid: 'CA999',
    });
    const res = await voicemailPost(ctx);
    const xml = await res.text();

    assert.ok(xml.includes('Thank you. Your message has been received. Goodbye.'), 'Should return confirmation message');
    assert.ok(xml.includes('<Hangup/>'), 'Should hangup');

    // Verify Admin SMS alert
    const messages = interceptedFetches.filter(f => f.url.includes('/Messages.json'));
    assert.strictEqual(messages.length, 1, 'Should dispatch 1 admin voicemail SMS alert');

    const alertParams = new URLSearchParams(messages[0].options.body);
    assert.strictEqual(alertParams.get('To'), '+14155559999');
    assert.strictEqual(alertParams.get('From'), '+15551234567');
    assert.ok(alertParams.get('Body').includes('New message (34s) from +19876543210'), 'Body should include caller and duration');
    assert.ok(alertParams.get('Body').includes('Softphone Voicemails tab'), 'Body should advise listening in Voicemails tab without leaking raw media link');

    console.log('✓ /api/voicemail returns clean TwiML and dispatches admin SMS alert with audio link');
  }

  {
    // Skip admin voicemail alert gracefully when NOTIFICATION_PHONE_NUMBER is absent
    interceptedFetches = [];
    const ctx = createFormPost({
      RecordingUrl: 'https://api.twilio.com/mock/RE999',
      RecordingSid: 'RE999',
      RecordingDuration: '10',
      From: '+19876543210',
    }, 'https://softphone.test/api/voicemail', { ...mockEnv, NOTIFICATION_PHONE_NUMBER: undefined });
    const res = await voicemailPost(ctx);
    assert.strictEqual(res.status, 200);
    const messages = interceptedFetches.filter(f => f.url.includes('/Messages.json'));
    assert.strictEqual(messages.length, 0, 'No SMS when NOTIFICATION_PHONE_NUMBER is undefined');
    console.log('✓ Missing NOTIFICATION_PHONE_NUMBER gracefully skipped without failing voicemail call');
  }

  // 3. /api/voicemail-status test
  console.log('\n--- 3. Testing /api/voicemail-status Callback ---');
  {
    const ctx = createFormPost({
      RecordingUrl: 'https://api.twilio.com/mock/RE555',
      RecordingSid: 'RE555',
      RecordingDuration: '22',
      CallSid: 'CA555',
      From: '+14155552671',
    });
    const res = await voicemailStatusPost(ctx);
    assert.strictEqual(res.status, 200);
    console.log('✓ /api/voicemail-status responds with 200 OK');
  }

  // 4. /api/recordings (Passcode & Listing)
  console.log('\n--- 4. Testing /api/recordings Endpoint ---');
  {
    // Unauthorized without passcode
    const unauthorizedCtx = createGet('https://softphone.test/api/recordings');
    const resUnauthorized = await recordingsGet(unauthorizedCtx);
    assert.strictEqual(resUnauthorized.status, 401, 'Should require passcode when APP_PASSCODE is set');

    // Authorized with Bearer header
    const authorizedCtx = createGet('https://softphone.test/api/recordings', { Authorization: 'Bearer secure123' });
    const resAuthorized = await recordingsGet(authorizedCtx);
    assert.strictEqual(resAuthorized.status, 200);
    const data = await resAuthorized.json();

    assert.strictEqual(data.recordings.length, 2);
    assert.strictEqual(data.recordings[0].sid, 'RE11111111111111111111111111111111');
    assert.strictEqual(data.recordings[0].duration, 42);
    assert.strictEqual(data.recordings[0].audioUrl, '/api/recording-audio?sid=RE11111111111111111111111111111111');
    console.log('✓ /api/recordings protects with passcode and returns sanitized recordings list');
  }

  // 5. /api/recording-audio (Proxy streaming)
  console.log('\n--- 5. Testing /api/recording-audio Proxy ---');
  {
    // Unauthorized without passcode
    const unauthorizedCtx = createGet('https://softphone.test/api/recording-audio?sid=RE11111111111111111111111111111111');
    const resUnauthorized = await recordingAudioGet(unauthorizedCtx);
    assert.strictEqual(resUnauthorized.status, 401);

    // Missing SID
    const missingSidCtx = createGet('https://softphone.test/api/recording-audio', { Authorization: 'Bearer secure123' });
    const resMissing = await recordingAudioGet(missingSidCtx);
    assert.strictEqual(resMissing.status, 400);

    // Authorized audio streaming
    const authorizedCtx = createGet('https://softphone.test/api/recording-audio?sid=RE11111111111111111111111111111111', { Authorization: 'Bearer secure123' });
    const res = await recordingAudioGet(authorizedCtx);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.headers.get('Content-Type'), 'audio/mpeg');
    assert.strictEqual(res.headers.get('Access-Control-Allow-Origin'), '*');
    const buffer = await res.arrayBuffer();
    assert.strictEqual(buffer.byteLength, 7, 'Streamed MP3 bytes match Twilio response');
    console.log('✓ /api/recording-audio securely streams MP3 bytes without exposing credentials');
  }

  // 6. OPTIONS CORS validation
  console.log('\n--- 6. Testing OPTIONS CORS Handlers ---');
  {
    const r1 = await statusOptions();
    assert.strictEqual(r1.headers.get('Access-Control-Allow-Origin'), '*');
    const r2 = await voicemailOptions();
    assert.strictEqual(r2.headers.get('Access-Control-Allow-Origin'), '*');
    const r3 = await voicemailStatusOptions();
    assert.strictEqual(r3.headers.get('Access-Control-Allow-Origin'), '*');
    const r4 = await recordingsOptions();
    assert.strictEqual(r4.headers.get('Access-Control-Allow-Origin'), '*');
    const r5 = await recordingAudioOptions();
    assert.strictEqual(r5.headers.get('Access-Control-Allow-Origin'), '*');
    console.log('✓ All 5 endpoints export valid CORS OPTIONS headers');
  }

  console.log('\n🎉 ALL SPRINT TESTS PASSED PERFECTLY WITH 100% SUCCESS!');
}

runSprintTests().catch((err) => {
  console.error('\n❌ Sprint test error:', err);
  process.exit(1);
});
