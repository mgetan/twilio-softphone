import assert from 'node:assert';
import { onRequestPost as voicePost, onRequestOptions as voiceOptions } from '../functions/api/voice.js';
import { onRequestPost as statusPost, onRequestOptions as statusOptions } from '../functions/api/call-status.js';

// Setup mock environment
const mockEnv = {
  TWILIO_ACCOUNT_SID: 'ACmockaccount12345678901234567890',
  TWILIO_API_KEY: 'SKmockkey1234567890123456789012',
  TWILIO_API_SECRET: 'mocksecret1234567890123456789012',
  TWILIO_CALLER_ID: '+15551234567',
  DEFAULT_CLIENT_IDENTITY: 'agent-1',
  MISSED_CALL_SMS_BODY: 'Custom SMS: Sorry we missed you!',
};

// Mock global fetch to intercept Twilio Messages API calls
let interceptedFetchCalls = [];
globalThis.fetch = async (url, options) => {
  interceptedFetchCalls.push({ url, options });
  if (url.includes('api.twilio.com/2010-04-01/Accounts')) {
    return {
      ok: true,
      status: 201,
      json: async () => ({
        sid: 'SMmockmessage12345678901234567890',
        status: 'queued',
        to: options.body ? new URLSearchParams(options.body).get('To') : '',
        from: options.body ? new URLSearchParams(options.body).get('From') : '',
        body: options.body ? new URLSearchParams(options.body).get('Body') : '',
      }),
    };
  }
  return { ok: true, status: 200, json: async () => ({}) };
};

// Helper to create mock Context with FormData (x-www-form-urlencoded)
function createFormDataContext(bodyObj, env = mockEnv) {
  const params = new URLSearchParams(bodyObj);
  const req = new Request('https://softphone.test/api/endpoint', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });
  return { request: req, env };
}

// Helper to create mock Context with JSON
function createJsonContext(bodyObj, env = mockEnv) {
  const req = new Request('https://softphone.test/api/endpoint', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(bodyObj),
  });
  return { request: req, env };
}

async function runTests() {
  console.log('🧪 Starting Unit & Integration Tests for Missed Call Auto-Text...');

  // --- 1. voice.js tests ---
  console.log('\n--- 1. Testing /api/voice ---');
  {
    // 1.1 Inbound call destined to internal client (e.g. agent-1)
    const ctx = createFormDataContext({ To: 'agent-1', From: '+19876543210' });
    const res = await voicePost(ctx);
    const xml = await res.text();
    assert.strictEqual(res.status, 200);
    assert.ok(xml.includes('<Client>agent-1</Client>'), 'Expected <Client>agent-1</Client>');
    assert.ok(xml.includes('action="/api/call-status"'), 'Expected action="/api/call-status"');
    assert.ok(xml.includes('method="POST"'), 'Expected method="POST"');
    assert.ok(xml.includes('timeout="20"'), 'Expected timeout="20"');
    console.log('✓ /api/voice internal client dial includes action="/api/call-status", method="POST", timeout="20"');
  }

  {
    // 1.2 Inbound call to Twilio phone number (+15551234567)
    const ctx = createFormDataContext({ To: '+15551234567', From: '+19876543210' });
    const res = await voicePost(ctx);
    const xml = await res.text();
    assert.ok(xml.includes('<Client>agent-1</Client>'), 'Expected routing to agent-1 for incoming Twilio number');
    assert.ok(xml.includes('action="/api/call-status"'), 'Expected action="/api/call-status"');
    assert.ok(xml.includes('timeout="20"'), 'Expected timeout="20"');
    console.log('✓ /api/voice inbound call to TWILIO_CALLER_ID routes to Client with call-status webhook');
  }

  {
    // 1.3 Outbound call to PSTN number (+15005550006)
    const ctx = createFormDataContext({ To: '+15005550006', From: 'agent-1' });
    const res = await voicePost(ctx);
    const xml = await res.text();
    assert.ok(xml.includes('<Number>+15005550006</Number>'), 'Expected <Number>+15005550006</Number>');
    assert.ok(!xml.includes('/api/call-status'), 'Outbound calls should not have /api/call-status client dial');
    console.log('✓ /api/voice outbound PSTN dial functions correctly without client action');
  }

  {
    // 1.4 OPTIONS CORS test
    const res = await voiceOptions();
    assert.strictEqual(res.headers.get('Access-Control-Allow-Origin'), '*');
    console.log('✓ /api/voice OPTIONS CORS headers verified');
  }

  // --- 2. call-status.js tests ---
  console.log('\n--- 2. Testing /api/call-status ---');

  {
    // 2.1 Call answered (DialCallStatus = completed)
    interceptedFetchCalls = [];
    const ctx = createFormDataContext({
      DialCallStatus: 'completed',
      CallStatus: 'in-progress',
      From: '+19876543210',
      To: '+15551234567',
      CallSid: 'CA12345',
    });
    const res = await statusPost(ctx);
    const xml = await res.text();
    assert.strictEqual(interceptedFetchCalls.length, 0, 'No SMS should be dispatched on completed call');
    assert.ok(xml.includes('<Response/>'), 'Expected empty <Response/> on completed call');
    console.log('✓ Answered call (completed) returns <Response/> and dispatches NO SMS');
  }

  {
    // 2.2 Missed call (no-answer) from valid E.164 phone number via FormData
    interceptedFetchCalls = [];
    const ctx = createFormDataContext({
      DialCallStatus: 'no-answer',
      CallStatus: 'in-progress',
      From: '+19876543210',
      To: '+15551234567',
      CallSid: 'CA12345',
    });
    const res = await statusPost(ctx);
    const xml = await res.text();

    assert.strictEqual(interceptedFetchCalls.length, 1, 'Expected 1 SMS fetch call');
    const call = interceptedFetchCalls[0];
    assert.ok(call.url.includes('/Accounts/ACmockaccount12345678901234567890/Messages.json'));

    const expectedAuth = 'Basic ' + Buffer.from('SKmockkey1234567890123456789012:mocksecret1234567890123456789012').toString('base64');
    assert.strictEqual(call.options.headers['Authorization'], expectedAuth);

    const bodyParams = new URLSearchParams(call.options.body);
    assert.strictEqual(bodyParams.get('From'), '+15551234567');
    assert.strictEqual(bodyParams.get('To'), '+19876543210');
    assert.strictEqual(bodyParams.get('Body'), 'Custom SMS: Sorry we missed you!');

    assert.ok(xml.includes('Hi, we missed your call. We have sent you a text message. Please leave a message after the beep'));
    assert.ok(xml.includes('<Record action="/api/voicemail"'));
    console.log('✓ Missed call (no-answer) dispatches SMS to caller and returns Voicemail/Record TwiML');
  }

  {
    // 2.3 Missed call (busy) from 10-digit number via JSON
    interceptedFetchCalls = [];
    const ctx = createJsonContext({
      DialCallStatus: 'busy',
      CallStatus: 'completed',
      From: '9876543210', // 10 digit, needs +1 normalization
      To: '+15551234567',
      CallSid: 'CA99999',
    });
    const res = await statusPost(ctx);
    const xml = await res.text();

    assert.strictEqual(interceptedFetchCalls.length, 1);
    const bodyParams = new URLSearchParams(interceptedFetchCalls[0].options.body);
    assert.strictEqual(bodyParams.get('To'), '+19876543210', 'Should normalize 10-digit US number to +19876543210');
    assert.ok(xml.includes('<Record action="/api/voicemail"'));
    console.log('✓ Busy call normalizes 10-digit phone number to standard E.164 and dispatches SMS');
  }

  {
    // 2.4 Missed call (failed)
    interceptedFetchCalls = [];
    const ctx = createFormDataContext({
      DialCallStatus: 'failed',
      From: '+14155552671',
      To: '+15551234567',
    });
    const res = await statusPost(ctx);
    const xml = await res.text();
    assert.strictEqual(interceptedFetchCalls.length, 1);
    assert.ok(xml.includes('<Record action="/api/voicemail"'));
    console.log('✓ Failed call dispatches SMS and returns Voicemail/Record TwiML');
  }

  {
    // 2.5 Caller is internal Client ID (client:agent-2 or support) -> should NOT dispatch SMS
    interceptedFetchCalls = [];
    const ctx = createFormDataContext({
      DialCallStatus: 'no-answer',
      From: 'client:agent-2',
      To: 'agent-1',
    });
    const res = await statusPost(ctx);
    const xml = await res.text();
    assert.strictEqual(interceptedFetchCalls.length, 0, 'No SMS should be sent to client: identities');
    assert.ok(xml.includes('<Record action="/api/voicemail"'));
    console.log('✓ Call from client identity (client:agent-2) skips SMS dispatch safely');
  }

  {
    // 2.6 Caller is alphanumeric (support) -> should NOT dispatch SMS
    interceptedFetchCalls = [];
    const ctx = createFormDataContext({
      DialCallStatus: 'no-answer',
      From: 'support',
      To: 'agent-1',
    });
    const res = await statusPost(ctx);
    const xml = await res.text();
    assert.strictEqual(interceptedFetchCalls.length, 0, 'No SMS should be sent to alphanumeric identities');
    assert.ok(xml.includes('<Record action="/api/voicemail"'));
    console.log('✓ Call from alphanumeric name (support) skips SMS dispatch safely');
  }

  {
    // 2.7 Default SMS body when MISSED_CALL_SMS_BODY is not defined
    interceptedFetchCalls = [];
    const envWithoutBody = { ...mockEnv, MISSED_CALL_SMS_BODY: undefined };
    const ctx = createFormDataContext({
      DialCallStatus: 'no-answer',
      From: '+19876543210',
      To: '+15551234567',
    }, envWithoutBody);
    await statusPost(ctx);
    assert.strictEqual(interceptedFetchCalls.length, 1);
    const bodyParams = new URLSearchParams(interceptedFetchCalls[0].options.body);
    assert.strictEqual(bodyParams.get('Body'), 'Hi, sorry we missed your call! How can we help you today?');
    console.log('✓ Default MISSED_CALL_SMS_BODY fallback used when env variable is omitted');
  }

  {
    // 2.8 OPTIONS CORS test
    const res = await statusOptions();
    assert.strictEqual(res.headers.get('Access-Control-Allow-Origin'), '*');
    console.log('✓ /api/call-status OPTIONS CORS headers verified');
  }

  console.log('\n🎉 ALL TESTS PASSED SUCCESSFULLY! 100% SPEC COMPLIANT.');
}

runTests().catch((err) => {
  console.error('\n❌ Test failure:', err);
  process.exit(1);
});
