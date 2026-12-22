import assert from 'node:assert';
import {
  onRequestGet as callsGet,
  onRequestOptions as callsOptions,
  normalizeTwilioCalls,
} from '../functions/api/calls.js';
import { mergeCallHistory } from '../client/src/utils/callHistory.js';

const mockEnv = {
  TWILIO_ACCOUNT_SID: 'ACmockaccount12345678901234567890',
  TWILIO_API_KEY: 'SKmockkey1234567890123456789012',
  TWILIO_API_SECRET: 'mocksecret1234567890123456789012',
  APP_PASSCODE: 'secret999',
};

const mockTwilioCallsResponse = {
  calls: [
    // 1. Outbound PSTN call (Parent WebRTC leg + Child PSTN leg)
    {
      sid: 'CA_OUT_PARENT',
      parent_call_sid: null,
      direction: 'inbound',
      from: 'client:agent-1',
      to: '+15005550006',
      status: 'completed',
      duration: '15',
      start_time: 'Wed, 11 Nov 2026 04:10:00 +0000',
    },
    {
      sid: 'CA_OUT_CHILD',
      parent_call_sid: 'CA_OUT_PARENT',
      direction: 'outbound-dial',
      from: '+15551234567',
      to: '+15005550006',
      status: 'completed',
      duration: '12',
      start_time: 'Wed, 11 Nov 2026 04:10:02 +0000',
    },
    // 2. Inbound Answered PSTN call (Parent PSTN leg + Child client leg)
    {
      sid: 'CA_IN_ANS_PARENT',
      parent_call_sid: null,
      direction: 'inbound',
      from: '+14155551111',
      to: '+15551234567',
      status: 'completed',
      duration: '45',
      start_time: 'Wed, 11 Nov 2026 04:05:00 +0000',
    },
    {
      sid: 'CA_IN_ANS_CHILD',
      parent_call_sid: 'CA_IN_ANS_PARENT',
      direction: 'outbound-dial',
      from: '+14155551111',
      to: 'client:agent-1',
      status: 'completed',
      duration: '42',
      start_time: 'Wed, 11 Nov 2026 04:05:03 +0000',
    },
    // 3. Inbound Missed PSTN call (Parent marked completed due to voicemail, child no-answer)
    {
      sid: 'CA_IN_MISS_PARENT',
      parent_call_sid: null,
      direction: 'inbound',
      from: '+14155552222',
      to: '+15551234567',
      status: 'completed',
      duration: '18',
      start_time: 'Wed, 11 Nov 2026 04:20:00 +0000',
    },
    {
      sid: 'CA_IN_MISS_CHILD',
      parent_call_sid: 'CA_IN_MISS_PARENT',
      direction: 'outbound-dial',
      from: '+14155552222',
      to: 'client:agent-1',
      status: 'no-answer',
      duration: '0',
      start_time: 'Wed, 11 Nov 2026 04:20:02 +0000',
    },
    // 4. Internal client-to-client call (must be ignored)
    {
      sid: 'CA_INTERNAL_1',
      parent_call_sid: null,
      direction: 'inbound',
      from: 'client:agent-1',
      to: 'client:agent-2',
      status: 'completed',
      duration: '10',
      start_time: 'Wed, 11 Nov 2026 04:00:00 +0000',
    },
    {
      sid: 'CA_INTERNAL_2',
      parent_call_sid: 'CA_INTERNAL_1',
      direction: 'outbound-dial',
      from: 'client:agent-1',
      to: 'client:agent-2',
      status: 'completed',
      duration: '9',
      start_time: 'Wed, 11 Nov 2026 04:00:01 +0000',
    },
  ],
};

globalThis.fetch = async (url, options) => {
  if (url.includes('/Calls.json')) {
    return {
      ok: true,
      status: 200,
      json: async () => mockTwilioCallsResponse,
    };
  }
  return { ok: true, status: 200, json: async () => ({}) };
};

function createGet(url, headers = {}, env = mockEnv) {
  return {
    request: new Request(url, { method: 'GET', headers }),
    env,
  };
}

async function runCallsSprintTests() {
  console.log('🧪 Starting Bidirectional Call History & Cloud Sync Tests...');

  // 1. Smart Leg Normalization unit tests
  console.log('\n--- 1. Testing normalizeTwilioCalls() ---');
  {
    const normalized = normalizeTwilioCalls(mockTwilioCallsResponse.calls);
    assert.strictEqual(normalized.length, 3, 'Should produce exactly 3 normalized calls (no duplicate legs, no internal client calls)');

    // Sorted newest first: Missed (04:20) -> Outbound (04:10) -> Inbound Answered (04:05)
    assert.strictEqual(normalized[0].sid, 'CA_IN_MISS_PARENT');
    assert.strictEqual(normalized[0].direction, 'inbound');
    assert.strictEqual(normalized[0].from, '+14155552222');
    assert.strictEqual(normalized[0].status, 'missed');
    assert.strictEqual(normalized[0].source, 'twilio');

    assert.strictEqual(normalized[1].sid, 'CA_OUT_CHILD');
    assert.strictEqual(normalized[1].direction, 'outbound');
    assert.strictEqual(normalized[1].to, '+15005550006');
    assert.strictEqual(normalized[1].duration, 12);
    assert.strictEqual(normalized[1].status, 'completed');

    assert.strictEqual(normalized[2].sid, 'CA_IN_ANS_PARENT');
    assert.strictEqual(normalized[2].direction, 'inbound');
    assert.strictEqual(normalized[2].from, '+14155551111');
    assert.strictEqual(normalized[2].duration, 45);
    assert.strictEqual(normalized[2].status, 'completed');

    console.log('✓ Smart leg normalization avoids duplicates, marks missed client legs, and sorts newest first');
  }

  // 2. GET /api/calls endpoint tests
  console.log('\n--- 2. Testing GET /api/calls Endpoint ---');
  {
    // Unauthorized without passcode
    const resUnauth = await callsGet(createGet('https://softphone.test/api/calls'));
    assert.strictEqual(resUnauth.status, 401);

    // Authorized via Bearer header
    const resAuth = await callsGet(
      createGet('https://softphone.test/api/calls', { Authorization: 'Bearer secret999' })
    );
    assert.strictEqual(resAuth.status, 200);
    const data = await resAuth.json();
    assert.strictEqual(data.calls.length, 3);
    console.log('✓ GET /api/calls enforces passcode and returns normalized Twilio calls');

    // OPTIONS CORS
    const resOpt = await callsOptions();
    assert.strictEqual(resOpt.headers.get('Access-Control-Allow-Origin'), '*');
    console.log('✓ GET /api/calls OPTIONS CORS headers verified');
  }

  // 3. mergeCallHistory deduplication tests
  console.log('\n--- 3. Testing mergeCallHistory() ---');
  {
    const cloudCalls = normalizeTwilioCalls(mockTwilioCallsResponse.calls);
    const localCalls = [
      // Duplicate of CA_IN_ANS_PARENT (formatted US number within 120s)
      {
        id: 'local-dup',
        direction: 'inbound',
        from: '(415) 555-1111',
        to: 'agent-1',
        duration: 44,
        status: 'completed',
        timestamp: '2026-11-11T04:05:10.000Z',
      },
      // Unique simulated/recent call that should be preserved
      {
        id: 'local-sim',
        direction: 'inbound',
        from: '+1 (555) 382-9011',
        to: 'agent-1',
        duration: 0,
        status: 'declined',
        timestamp: '2026-11-11T04:25:00.000Z',
      },
    ];

    const merged = mergeCallHistory(cloudCalls, localCalls);
    assert.strictEqual(merged.length, 4, 'Should deduplicate matching cloud call while keeping unique local call');
    assert.strictEqual(merged[0].id, 'local-sim', 'Newest local declined call should appear first');
    assert.strictEqual(merged[0].status, 'declined');
    assert.ok(!merged.some((c) => c.id === 'local-dup'), 'Matching local call should be replaced by Twilio cloud record');
    console.log('✓ mergeCallHistory deduplicates synced calls and preserves local declined/sim calls');
  }

  console.log('\n🎉 ALL BIDIRECTIONAL CALL HISTORY & CLOUD SYNC TESTS PASSED!');
}

runCallsSprintTests().catch((err) => {
  console.error('\n❌ Call history sprint test error:', err);
  process.exit(1);
});
