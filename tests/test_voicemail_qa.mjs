import assert from 'node:assert';
import { onRequestPost as statusPost, onRequestOptions as statusOptions } from '../functions/api/call-status.js';
import { onRequestPost as voicemailPost, onRequestOptions as voicemailOptions } from '../functions/api/voicemail.js';
import { onRequestPost as voicemailStatusPost, onRequestOptions as voicemailStatusOptions } from '../functions/api/voicemail-status.js';
import { onRequestGet as recordingsGet, onRequestOptions as recordingsOptions } from '../functions/api/recordings.js';
import { onRequestGet as recordingAudioGet, onRequestOptions as recordingAudioOptions } from '../functions/api/recording-audio.js';

const mockEnv = {
  TWILIO_ACCOUNT_SID: 'ACqa000000000000000000000000000000',
  TWILIO_API_KEY: 'SKqa00000000000000000000000000000000',
  TWILIO_API_SECRET: 'mocksecretqa0000000000000000000000',
  TWILIO_CALLER_ID: '+15551234567',
  NOTIFICATION_PHONE_NUMBER: '+14155559999',
  DEFAULT_CLIENT_IDENTITY: 'agent-1',
  APP_PASSCODE: 'qa-super-secret-pass',
  MISSED_CALL_VOICE_GREETING: 'Welcome to Antigravity. Please leave a message after the tone.',
};

let interceptedFetches = [];
let fetchOverride = null;

globalThis.fetch = async (url, options) => {
  interceptedFetches.push({ url, options });
  if (fetchOverride) {
    return fetchOverride(url, options);
  }

  // Twilio Messages API mock
  if (url.includes('/Messages.json')) {
    const params = new URLSearchParams(options.body || '');
    return {
      ok: true,
      status: 201,
      json: async () => ({
        sid: 'SM' + Math.random().toString(36).substring(2, 12),
        status: 'queued',
        to: params.get('To'),
        from: params.get('From'),
        body: params.get('Body'),
      }),
    };
  }

  // Twilio Recordings list mock
  if (url.includes('/Recordings.json')) {
    return {
      ok: true,
      status: 200,
      json: async () => ({
        recordings: [
          {
            sid: 'REaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
            date_created: 'Tue, 11 Nov 2026 05:00:00 +0000',
            duration: '25',
            call_sid: 'CA11111111111111111111111111111111',
          },
          {
            sid: 'REbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
            date_created: 'Tue, 11 Nov 2026 05:15:00 +0000',
            duration: '60',
            call_sid: 'CA22222222222222222222222222222222',
          },
        ],
      }),
    };
  }

  // Twilio Recording MP3 proxy mock
  if (url.includes('/Recordings/') && url.endsWith('.mp3')) {
    const mockMp3 = new Uint8Array([0x49, 0x44, 0x33, 0x04, 0x00, 0x00, 0x00]);
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () => mockMp3.buffer,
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

function createJsonPost(bodyObj, url = 'https://softphone.test/api/endpoint', env = mockEnv) {
  const req = new Request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(bodyObj),
  });
  return { request: req, env };
}

function createGet(url, headers = {}, env = mockEnv) {
  const req = new Request(url, {
    method: 'GET',
    headers,
  });
  return { request: req, env };
}

async function runVoicemailQATests() {
  console.log('🛡️ RUNNING COMPREHENSIVE VOICEMAIL & OWNER SMS QA TEST SUITE 🛡️\n');

  let passed = 0;
  let total = 0;
  function markPass(name) {
    passed++;
    total++;
    console.log(`  ✅ PASS: ${name}`);
  }

  // =========================================================================
  // 1. TwiML Generation, Greeting Configuration & XML Escaping
  // =========================================================================
  console.log('--- Suite 1: TwiML Greeting & XML Escaping ---');

  {
    // 1.1 Custom greeting with XML injection characters
    interceptedFetches = [];
    const xmlInjectionGreeting = 'Welcome & hello to <Antigravity "Tech">! Don\'t hang up.';
    const envWithSpecialChars = { ...mockEnv, MISSED_CALL_VOICE_GREETING: xmlInjectionGreeting };
    const ctx = createFormPost({
      DialCallStatus: 'no-answer',
      From: '+15551112222',
      To: '+15551234567',
    }, 'https://softphone.test/api/call-status', envWithSpecialChars);

    const res = await statusPost(ctx);
    const xml = await res.text();
    assert.strictEqual(res.status, 200);
    assert.ok(xml.includes('Welcome &amp; hello to &lt;Antigravity &quot;Tech&quot;&gt;! Don&apos;t hang up.'), 'Special chars must be safely escaped');
    assert.ok(xml.includes('<Record action="/api/voicemail" maxLength="120" playBeep="true" recordingStatusCallback="/api/voicemail-status"/>'));
    assert.ok(xml.includes('<Hangup/>'));
    markPass('Custom greeting XML injection characters safely escaped in TwiML');
  }

  {
    // 1.2 Default fallback greeting when MISSED_CALL_VOICE_GREETING is undefined
    interceptedFetches = [];
    const envNoGreeting = { ...mockEnv, MISSED_CALL_VOICE_GREETING: undefined };
    const ctx = createFormPost({
      DialCallStatus: 'busy',
      From: '+15551112222',
      To: '+15551234567',
    }, 'https://softphone.test/api/call-status', envNoGreeting);

    const res = await statusPost(ctx);
    const xml = await res.text();
    assert.ok(xml.includes('Hi, we missed your call. We have sent you a text message. Please leave a message after the beep'));
    markPass('Sensible default greeting rendered when MISSED_CALL_VOICE_GREETING is omitted');
  }

  // =========================================================================
  // 2. Dual SMS Alerts (Caller Lead Capture + Owner Notification)
  // =========================================================================
  console.log('\n--- Suite 2: Dual SMS Dispatch (Caller & Owner Alert) ---');

  {
    // 2.1 Both Caller and Owner receive distinct SMS messages on missed call
    interceptedFetches = [];
    const ctx = createFormPost({
      DialCallStatus: 'no-answer',
      From: '+19876543210',
      To: '+15551234567',
      CallSid: 'CAtestmissed01',
    });

    const res = await statusPost(ctx);
    assert.strictEqual(res.status, 200);

    const smsCalls = interceptedFetches.filter(f => f.url.includes('/Messages.json'));
    assert.strictEqual(smsCalls.length, 2, 'Expected exactly 2 SMS dispatches');

    const callerSms = smsCalls.find(f => new URLSearchParams(f.options.body).get('To') === '+19876543210');
    assert.ok(callerSms, 'Lead capture SMS sent to caller');
    const callerBody = new URLSearchParams(callerSms.options.body).get('Body');
    assert.ok(callerBody.includes('Hi, sorry we missed your call!'), 'Caller received polite auto-text');

    const ownerSms = smsCalls.find(f => new URLSearchParams(f.options.body).get('To') === '+14155559999');
    assert.ok(ownerSms, 'Admin alert SMS sent to NOTIFICATION_PHONE_NUMBER');
    const ownerBody = new URLSearchParams(ownerSms.options.body).get('Body');
    assert.ok(ownerBody.includes('🔔 Softphone Alert: Missed call from +19876543210'), 'Owner SMS contains caller number and bell icon');

    markPass('Dual SMS successfully dispatched: 1 to caller, 1 to owner');
  }

  {
    // 2.2 Anonymous caller: Caller SMS skipped, Owner alert STILL notified!
    interceptedFetches = [];
    const ctx = createFormPost({
      DialCallStatus: 'no-answer',
      From: 'anonymous',
      To: '+15551234567',
    });

    const res = await statusPost(ctx);
    assert.strictEqual(res.status, 200);

    const smsCalls = interceptedFetches.filter(f => f.url.includes('/Messages.json'));
    assert.strictEqual(smsCalls.length, 1, 'Only owner alert SMS should be sent');

    const ownerSms = smsCalls[0];
    const ownerParams = new URLSearchParams(ownerSms.options.body);
    assert.strictEqual(ownerParams.get('To'), '+14155559999');
    assert.ok(ownerParams.get('Body').includes('Missed call from anonymous'));

    markPass('Anonymous caller skips caller SMS but still alerts owner of missed call attempt');
  }

  {
    // 2.3 Unconfigured NOTIFICATION_PHONE_NUMBER gracefully skips owner alert
    interceptedFetches = [];
    const envNoOwner = { ...mockEnv, NOTIFICATION_PHONE_NUMBER: undefined };
    const ctx = createFormPost({
      DialCallStatus: 'failed',
      From: '+19876543210',
      To: '+15551234567',
    }, 'https://softphone.test/api/call-status', envNoOwner);

    const res = await statusPost(ctx);
    assert.strictEqual(res.status, 200);

    const smsCalls = interceptedFetches.filter(f => f.url.includes('/Messages.json'));
    assert.strictEqual(smsCalls.length, 1, 'Only caller SMS dispatched when owner phone is unset');
    assert.strictEqual(new URLSearchParams(smsCalls[0].options.body).get('To'), '+19876543210');

    markPass('Missing NOTIFICATION_PHONE_NUMBER gracefully handled without errors');
  }

  // =========================================================================
  // 3. Voicemail Callback & Owner Recording SMS Alert
  // =========================================================================
  console.log('\n--- Suite 3: /api/voicemail Callback & Recording Alert ---');

  {
    // 3.1 Successful voicemail recording triggers owner SMS with audio link
    interceptedFetches = [];
    const ctx = createFormPost({
      RecordingUrl: 'https://api.twilio.com/2010-04-01/Accounts/ACmock/Recordings/RE998877',
      RecordingSid: 'RE998877',
      RecordingDuration: '47',
      From: '+19876543210',
      To: '+15551234567',
      CallSid: 'CAvoicemail01',
    }, 'https://softphone.test/api/voicemail');

    const res = await voicemailPost(ctx);
    const xml = await res.text();
    assert.strictEqual(res.status, 200);
    assert.ok(xml.includes('Thank you. Your message has been received. Goodbye.'));
    assert.ok(xml.includes('<Hangup/>'));

    const smsCalls = interceptedFetches.filter(f => f.url.includes('/Messages.json'));
    assert.strictEqual(smsCalls.length, 1);
    const sms = smsCalls[0];
    const params = new URLSearchParams(sms.options.body);
    assert.strictEqual(params.get('To'), '+14155559999');
    assert.ok(params.get('Body').includes('🎙️ Softphone Voicemail: New message (47s) from +19876543210'));
    assert.ok(params.get('Body').includes('Listen in your Softphone Voicemails tab'), 'Body omits raw Twilio media link to protect audio privacy');

    markPass('/api/voicemail dispatches owner alert SMS with duration and privacy-safe instructions');
  }

  {
    // 3.2 Empty or missing RecordingUrl handled without crashing
    interceptedFetches = [];
    const ctx = createFormPost({
      RecordingUrl: '',
      RecordingSid: '',
      RecordingDuration: '',
      From: '',
    }, 'https://softphone.test/api/voicemail');

    const res = await voicemailPost(ctx);
    assert.strictEqual(res.status, 200);
    const smsCalls = interceptedFetches.filter(f => f.url.includes('/Messages.json'));
    assert.strictEqual(smsCalls.length, 1);
    const body = new URLSearchParams(smsCalls[0].options.body).get('Body');
    assert.ok(body.includes('from Unknown'), 'Handles missing From gracefully');
    assert.ok(body.includes('New message (0s) from Unknown'), 'Handles missing RecordingDuration safely');

    markPass('/api/voicemail handles empty RecordingUrl and From without throw or crash');
  }

  {
    // 3.3 Twilio SMS API rejection does not fail the voicemail HTTP response
    interceptedFetches = [];
    fetchOverride = async (url) => {
      if (url.includes('/Messages.json')) {
        return {
          ok: false,
          status: 400,
          json: async () => ({ code: 21211, message: 'Invalid phone number' }),
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    };

    const ctx = createFormPost({
      RecordingUrl: 'https://api.twilio.com/mock/REfail',
      RecordingSid: 'REfail',
      RecordingDuration: '12',
      From: '+19876543210',
    }, 'https://softphone.test/api/voicemail');

    const res = await voicemailPost(ctx);
    assert.strictEqual(res.status, 200, 'Voicemail TwiML response must remain 200 OK despite SMS API error');
    fetchOverride = null; // reset

    markPass('SMS dispatch failure does not crash or interrupt voicemail webhook response');
  }

  // =========================================================================
  // 4. /api/recordings Security & Schema
  // =========================================================================
  console.log('\n--- Suite 4: /api/recordings Security & Response Schema ---');

  {
    // 4.1 Missing passcode -> 401 Unauthorized
    const ctx = createGet('https://softphone.test/api/recordings');
    const res = await recordingsGet(ctx);
    assert.strictEqual(res.status, 401);
    const json = await res.json();
    assert.strictEqual(json.requiresPasscode, true);
    markPass('/api/recordings rejects unauthenticated requests with HTTP 401');
  }

  {
    // 4.2 Query string ?passcode= must be strictly rejected (vulnerability fix)
    const ctxQuery = createGet('https://softphone.test/api/recordings?passcode=qa-super-secret-pass');
    const resQuery = await recordingsGet(ctxQuery);
    assert.strictEqual(resQuery.status, 401, 'Query string ?passcode= must be rejected');

    // 4.2b Wrong Bearer passcode -> 401 Unauthorized
    const ctxWrong = createGet('https://softphone.test/api/recordings', { Authorization: 'Bearer wrongpass' });
    const resWrong = await recordingsGet(ctxWrong);
    assert.strictEqual(resWrong.status, 401);
    markPass('/api/recordings rejects ?passcode= query and incorrect Bearer passcode with HTTP 401');
  }

  {
    // 4.3 Bearer token authorization -> 200 OK
    const ctx = createGet('https://softphone.test/api/recordings', {
      'Authorization': 'Bearer qa-super-secret-pass',
    });
    const res = await recordingsGet(ctx);
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.strictEqual(Array.isArray(data.recordings), true);
    assert.strictEqual(data.recordings.length, 2);
    assert.strictEqual(data.recordings[0].sid, 'REaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    assert.strictEqual(data.recordings[0].duration, 25);
    assert.strictEqual(data.recordings[0].audioUrl, '/api/recording-audio?sid=REaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    markPass('/api/recordings authenticates via Bearer header and returns sanitized schema');
  }

  {
    // 4.4 Twilio API failure handled gracefully
    fetchOverride = async (url) => {
      if (url.includes('/Recordings.json')) {
        return {
          ok: false,
          status: 502,
          json: async () => ({ message: 'Bad Gateway from Twilio' }),
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    };

    const ctx = createGet('https://softphone.test/api/recordings', { Authorization: 'Bearer qa-super-secret-pass' });
    const res = await recordingsGet(ctx);
    assert.strictEqual(res.status, 502);
    const data = await res.json();
    assert.strictEqual(data.error, 'Bad Gateway from Twilio');
    assert.deepStrictEqual(data.recordings, []);
    fetchOverride = null; // reset

    markPass('/api/recordings forwards upstream Twilio error gracefully with empty list');
  }

  {
    // 4.5 Caller 'from' and 'to' metadata enrichment via parallel Calls.json lookup
    fetchOverride = async (url) => {
      if (url.includes('/Recordings.json')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            recordings: [
              {
                sid: 'RE_CALLER_META_1',
                date_created: 'Thu, 13 Nov 2026 12:00:00 +0000',
                duration: '35',
                call_sid: 'CA_MATCHING_1',
              },
            ],
          }),
        };
      }
      if (url.includes('/Calls.json')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            calls: [
              {
                sid: 'CA_MATCHING_1',
                from: '+14155557788',
                to: '+15551234567',
              },
            ],
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    };

    const ctx = createGet('https://softphone.test/api/recordings', { Authorization: 'Bearer qa-super-secret-pass' });
    const res = await recordingsGet(ctx);
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.strictEqual(data.recordings.length, 1);
    assert.strictEqual(data.recordings[0].sid, 'RE_CALLER_META_1');
    assert.strictEqual(data.recordings[0].from, '+14155557788');
    assert.strictEqual(data.recordings[0].to, '+15551234567');
    assert.strictEqual(data.recordings[0].callSid, 'CA_MATCHING_1');
    fetchOverride = null; // reset
    markPass('/api/recordings successfully enriches recordings with caller from/to metadata');
  }

  {
    // 4.6 Calls.json failure gracefully falls back with null from/to without failing recordings request
    fetchOverride = async (url) => {
      if (url.includes('/Recordings.json')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            recordings: [
              {
                sid: 'RE_GRACEFUL_1',
                date_created: 'Thu, 13 Nov 2026 12:30:00 +0000',
                duration: '15',
                call_sid: 'CA_UNKNOWN_OR_FAILED',
              },
            ],
          }),
        };
      }
      if (url.includes('/Calls.json')) {
        return {
          ok: false,
          status: 500,
          json: async () => ({ message: 'Twilio Calls internal error' }),
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    };

    const ctx = createGet('https://softphone.test/api/recordings', { Authorization: 'Bearer qa-super-secret-pass' });
    const res = await recordingsGet(ctx);
    assert.strictEqual(res.status, 200, 'Recordings endpoint must return 200 even if Calls.json fails');
    const data = await res.json();
    assert.strictEqual(data.recordings.length, 1);
    assert.strictEqual(data.recordings[0].sid, 'RE_GRACEFUL_1');
    assert.strictEqual(data.recordings[0].from, null);
    assert.strictEqual(data.recordings[0].to, null);
    fetchOverride = null; // reset
    markPass('/api/recordings gracefully falls back with null from/to when Calls.json encounters error');
  }

  // =========================================================================
  // 5. /api/recording-audio Proxy Streaming
  // =========================================================================
  console.log('\n--- Suite 5: /api/recording-audio Proxy Streaming ---');

  {
    // 5.1 Missing passcode -> 401
    const ctx = createGet('https://softphone.test/api/recording-audio?sid=RE123');
    const res = await recordingAudioGet(ctx);
    assert.strictEqual(res.status, 401);
    markPass('/api/recording-audio rejects unauthorized request with 401');
  }

  {
    // 5.2 Missing sid parameter -> 400 Bad Request
    const ctx = createGet('https://softphone.test/api/recording-audio', { Authorization: 'Bearer qa-super-secret-pass' });
    const res = await recordingAudioGet(ctx);
    assert.strictEqual(res.status, 400);
    markPass('/api/recording-audio requires sid parameter (400)');
  }

  {
    // 5.3 Valid proxy streaming returns audio/mpeg and strict Cache-Control: private, no-store
    const ctx = createGet('https://softphone.test/api/recording-audio?sid=REaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', {
      Authorization: 'Bearer qa-super-secret-pass',
    });
    const res = await recordingAudioGet(ctx);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.headers.get('Content-Type'), 'audio/mpeg');
    assert.strictEqual(res.headers.get('Accept-Ranges'), 'bytes');
    assert.strictEqual(res.headers.get('Cache-Control'), 'private, no-store');
    assert.ok(res.headers.get('Access-Control-Allow-Origin') !== undefined);

    const bytes = await res.arrayBuffer();
    assert.strictEqual(bytes.byteLength, 7);
    markPass('/api/recording-audio streams audio/mpeg binary with Cache-Control: private, no-store');
  }

  // =========================================================================
  // 6. CORS OPTIONS Verification for All New Endpoints
  // =========================================================================
  console.log('\n--- Suite 6: CORS OPTIONS Preflight Handlers ---');

  {
    const endpoints = [
      { name: 'call-status', fn: statusOptions },
      { name: 'voicemail', fn: voicemailOptions },
      { name: 'voicemail-status', fn: voicemailStatusOptions },
      { name: 'recordings', fn: recordingsOptions },
      { name: 'recording-audio', fn: recordingAudioOptions },
    ];

    for (const ep of endpoints) {
      const res = await ep.fn();
      assert.strictEqual(res.headers.get('Access-Control-Allow-Origin'), '*');
      assert.ok(res.headers.get('Access-Control-Allow-Methods').includes('OPTIONS'));
    }
    markPass('All 5 endpoint OPTIONS handlers return valid CORS preflight headers');
  }

  console.log(`\n=================================================================`);
  console.log(`🏆 ALL VOICEMAIL QA ADVERSARIAL TESTS PASSED! (${passed}/${total})`);
  console.log(`=================================================================\n`);
}

runVoicemailQATests().catch((err) => {
  console.error('\n❌ QA TEST FAILED:', err);
  process.exit(1);
});
