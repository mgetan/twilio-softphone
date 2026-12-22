import assert from 'node:assert';
import { onRequestGet as callsGet } from '../functions/api/calls.js';
import {
  onRequestGet as recordingsGet,
  onRequestDelete as recordingsDelete,
  onRequestOptions as recordingsOptions,
} from '../functions/api/recordings.js';

console.log('🧪 Starting Pagination & Voicemail Delete Automated Test Suite...\n');

const mockEnv = {
  TWILIO_ACCOUNT_SID: 'ACmockaccount12345678901234567890',
  TWILIO_API_KEY: 'SKmockapikey12345678901234567890',
  TWILIO_API_SECRET: 'mockapisecret1234567890',
  PASSCODE: 'SecurePasscode16CharsLong!',
};

const validAuthHeaders = {
  Authorization: 'Bearer SecurePasscode16CharsLong!',
};

// --- Test 1: GET /api/calls Pagination & Security ---
console.log('--- 1. Testing GET /api/calls Pagination ---');

// 1a. Invalid pageToken format
{
  const req = new Request('https://softphone.test/api/calls?pageToken=../../bad*token', {
    headers: validAuthHeaders,
  });
  const res = await callsGet({ request: req, env: mockEnv });
  assert.strictEqual(res.status, 400, 'Malformed pageToken should return 400');
  const data = await res.json();
  assert.ok(data.error.includes('pageToken'), 'Error message should mention pageToken');
  console.log('✓ Invalid pageToken rejected with 400');
}

// 1b. Mock Twilio fetch with pagination token & pageSize clamping
{
  let capturedUrl = '';
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    capturedUrl = String(url);
    return new Response(
      JSON.stringify({
        calls: [
          {
            sid: 'CA11111111111111111111111111111111',
            direction: 'inbound',
            from: '+15551234567',
            to: '+15559876543',
            status: 'completed',
            duration: '45',
            start_time: '2026-11-15T12:00:00Z',
          },
        ],
        next_page_uri: '/2010-04-01/Accounts/ACmock/Calls.json?Page=1&PageToken=PA999&PageSize=50',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  try {
    const req = new Request('https://softphone.test/api/calls?pageSize=100&pageToken=PA12345', {
      headers: validAuthHeaders,
    });
    const res = await callsGet({ request: req, env: mockEnv });
    assert.strictEqual(res.status, 200);
    const data = await res.json();

    assert.ok(capturedUrl.includes('PageSize=50'), 'PageSize should be clamped to max 50');
    assert.ok(capturedUrl.includes('PageToken=PA12345'), 'PageToken should be forwarded to Twilio');
    assert.strictEqual(data.nextPageToken, 'PA999', 'Next page token parsed from next_page_uri');
    assert.strictEqual(data.hasMore, true, 'hasMore should be true');
    assert.strictEqual(data.calls.length, 1, 'Calls array returned');
    console.log('✓ GET /api/calls clamping, pageToken forwarding, and nextPageToken parsing verified');
  } finally {
    globalThis.fetch = originalFetch;
  }
}

// --- Test 2: GET /api/recordings Pagination ---
console.log('\n--- 2. Testing GET /api/recordings Pagination ---');

// 2a. Invalid pageToken format
{
  const req = new Request('https://softphone.test/api/recordings?pageToken=invalid%20token$#', {
    headers: validAuthHeaders,
  });
  const res = await recordingsGet({ request: req, env: mockEnv });
  assert.strictEqual(res.status, 400);
  console.log('✓ Invalid pageToken rejected on /api/recordings');
}

// 2b. Successful recordings pagination
{
  let capturedUrl = '';
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    capturedUrl = String(url);
    if (capturedUrl.includes('Recordings.json')) {
      return new Response(
        JSON.stringify({
          recordings: [
            {
              sid: 'REaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
              date_created: '2026-11-15T10:00:00Z',
              duration: '15',
              call_sid: 'CAmockcall123',
            },
          ],
          next_page_uri: '/2010-04-01/Accounts/ACmock/Recordings.json?Page=1&PageToken=PARecNext&PageSize=20',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ calls: [] }), { status: 200 });
  };

  try {
    const req = new Request('https://softphone.test/api/recordings?pageSize=20&pageToken=PARecCur', {
      headers: validAuthHeaders,
    });
    const res = await recordingsGet({ request: req, env: mockEnv });
    assert.strictEqual(res.status, 200);
    const data = await res.json();

    assert.strictEqual(data.nextPageToken, 'PARecNext');
    assert.strictEqual(data.hasMore, true);
    assert.strictEqual(data.recordings.length, 1);
    assert.strictEqual(data.recordings[0].sid, 'REaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    console.log('✓ GET /api/recordings pagination metadata and recordings returned correctly');
  } finally {
    globalThis.fetch = originalFetch;
  }
}

// --- Test 3: DELETE /api/recordings ---
console.log('\n--- 3. Testing DELETE /api/recordings ---');

// 3a. Unauthorized
{
  const req = new Request('https://softphone.test/api/recordings?sid=REaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', {
    method: 'DELETE',
  });
  const res = await recordingsDelete({ request: req, env: mockEnv });
  assert.strictEqual(res.status, 401, 'Unauthorized request must return 401');
  console.log('✓ Unauthorized DELETE returns 401');
}

// 3b. Invalid SID format (e.g. wrong prefix, wrong length, path traversal)
{
  const invalidSids = [
    '',
    'CA12345678901234567890123456789012',
    'RE123',
    'REaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa;rm -rf',
    '../REaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  ];

  for (const sid of invalidSids) {
    const req = new Request(`https://softphone.test/api/recordings?sid=${encodeURIComponent(sid)}`, {
      method: 'DELETE',
      headers: validAuthHeaders,
    });
    const res = await recordingsDelete({ request: req, env: mockEnv });
    assert.strictEqual(res.status, 400, `Invalid SID "${sid}" should return 400`);
  }
  console.log('✓ Invalid or malicious SID formats rejected with 400');
}

// 3c. Valid SID deletion against Twilio REST API
{
  let deletedTwilioUrl = '';
  let deletedMethod = '';
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    deletedTwilioUrl = String(url);
    deletedMethod = opts?.method || 'GET';
    return new Response(null, { status: 204 }); // Twilio DELETE returns 204 No Content
  };

  try {
    const validSid = 'RE1234567890abcdef1234567890abcdef';
    const req = new Request(`https://softphone.test/api/recordings?sid=${validSid}`, {
      method: 'DELETE',
      headers: validAuthHeaders,
    });
    const res = await recordingsDelete({ request: req, env: mockEnv });
    assert.strictEqual(res.status, 200);
    const data = await res.json();

    assert.strictEqual(data.ok, true);
    assert.strictEqual(data.deletedSid, validSid);
    assert.strictEqual(deletedMethod, 'DELETE');
    assert.ok(deletedTwilioUrl.includes(`/Recordings/${validSid}.json`));
    console.log('✓ Valid recording deletion triggers Twilio DELETE and returns 200 ok');
  } finally {
    globalThis.fetch = originalFetch;
  }
}

// --- Test 4: OPTIONS CORS Handler ---
console.log('\n--- 4. Testing CORS Options for DELETE ---');
{
  const res = await recordingsOptions();
  assert.strictEqual(res.status, 204);
  const allowMethods = res.headers.get('Access-Control-Allow-Methods') || '';
  assert.ok(allowMethods.includes('DELETE'), 'Access-Control-Allow-Methods should include DELETE');
  console.log('✓ OPTIONS CORS header includes DELETE method');
}

console.log('\n🎉 ALL PAGINATION & VOICEMAIL DELETE TESTS PASSED WITH 100% SUCCESS!');
