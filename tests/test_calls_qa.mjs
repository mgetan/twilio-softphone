import assert from 'node:assert';
import {
  onRequestGet as callsGet,
  onRequestOptions as callsOptions,
  normalizeTwilioCalls,
} from '../functions/api/calls.js';
import { mergeCallHistory } from '../client/src/utils/callHistory.js';
import { createSessionCookie } from '../functions/api/_auth.js';

const baseEnv = {
  TWILIO_ACCOUNT_SID: 'ACqaCalls0000000000000000000000000',
  TWILIO_API_KEY: 'SKqaCalls0000000000000000000000000',
  TWILIO_API_SECRET: 'secretqaCalls00000000000000000000',
  APP_PASSCODE: 'qa-calls-pass-2026',
};

let fetchOverride = null;
globalThis.fetch = async (url, options) => {
  if (fetchOverride) {
    return fetchOverride(url, options);
  }
  return {
    ok: true,
    status: 200,
    json: async () => ({ calls: [] }),
  };
};

function createGet(url, headers = {}, env = baseEnv) {
  return {
    request: new Request(url, { method: 'GET', headers }),
    env,
  };
}

async function runCallsQATests() {
  console.log('🛡️ STARTING ADVERSARIAL QA SUITE FOR BIDIRECTIONAL CALL HISTORY & CLOUD SYNC 🛡️\n');

  let passed = 0;
  let total = 0;
  function markPass(name) {
    passed++;
    total++;
    console.log(`  ✅ PASS: ${name}`);
  }

  // =========================================================================
  // 1. normalizeTwilioCalls Edge Cases
  // =========================================================================
  console.log('--- Suite 1: normalizeTwilioCalls() Edge Cases & Deduplication ---');

  {
    assert.deepStrictEqual(normalizeTwilioCalls(null), []);
    assert.deepStrictEqual(normalizeTwilioCalls(undefined), []);
    assert.deepStrictEqual(normalizeTwilioCalls({}), []);
    assert.deepStrictEqual(normalizeTwilioCalls([]), []);
    markPass('Handles null, undefined, non-array, and empty array inputs safely');
  }

  {
    // Simultaneous ring: agent-1 answers, agent-2 gets canceled -> must NOT mark as missed
    const simRingCalls = [
      {
        sid: 'CA_SIM_PARENT',
        direction: 'inbound',
        from: '+14155550001',
        to: '+15551234567',
        status: 'completed',
        duration: '60',
        start_time: 'Wed, 11 Nov 2026 05:00:00 +0000',
      },
      {
        sid: 'CA_SIM_C1',
        parent_call_sid: 'CA_SIM_PARENT',
        direction: 'outbound-dial',
        from: '+14155550001',
        to: 'client:agent-1',
        status: 'completed',
        duration: '58',
      },
      {
        sid: 'CA_SIM_C2',
        parent_call_sid: 'CA_SIM_PARENT',
        direction: 'outbound-dial',
        from: '+14155550001',
        to: 'client:agent-2',
        status: 'canceled',
        duration: '0',
      },
    ];
    const res = normalizeTwilioCalls(simRingCalls);
    assert.strictEqual(res.length, 1);
    assert.strictEqual(res[0].status, 'completed');
    assert.strictEqual(res[0].duration, 60);
    markPass('Simultaneous ring with one answered leg and one canceled leg resolves to completed');
  }

  {
    // Simultaneous ring where ALL child legs fail/busy/no-answer -> must resolve to missed
    const allMissedRing = [
      {
        sid: 'CA_MISS_RING',
        direction: 'inbound',
        from: '+14155550002',
        to: '+15551234567',
        status: 'completed', // parent went to voicemail prompt
        duration: '15',
        date_created: 'Wed, 11 Nov 2026 05:10:00 +0000', // no start_time fallback test
      },
      {
        sid: 'CA_MISS_C1',
        parent_call_sid: 'CA_MISS_RING',
        direction: 'outbound-dial',
        from: '+14155550002',
        to: 'client:agent-1',
        status: 'no-answer',
      },
      {
        sid: 'CA_MISS_C2',
        parent_call_sid: 'CA_MISS_RING',
        direction: 'outbound-dial',
        from: '+14155550002',
        to: 'client:agent-2',
        status: 'busy',
      },
    ];
    const res = normalizeTwilioCalls(allMissedRing);
    assert.strictEqual(res.length, 1);
    assert.strictEqual(res[0].status, 'missed');
    assert.strictEqual(res[0].timestamp, 'Wed, 11 Nov 2026 05:10:00 +0000');
    markPass('Simultaneous ring where all client legs miss resolves to missed & falls back to date_created');
  }

  {
    // Outbound API & Outbound Dial calls (answered & unanswered) + filtering client legs
    const outboundCalls = [
      {
        sid: 'CA_OUT_P1',
        direction: 'inbound',
        from: 'client:agent-1',
        to: '+15005550006',
        status: 'completed',
        duration: '20',
        start_time: 'Wed, 11 Nov 2026 05:20:00 +0000',
      },
      {
        sid: 'CA_OUT_C1',
        parent_call_sid: 'CA_OUT_P1',
        direction: 'outbound-dial',
        from: '+15551234567',
        to: '+15005550006',
        status: 'completed',
        duration: '18',
        start_time: 'Wed, 11 Nov 2026 05:20:01 +0000',
      },
      {
        sid: 'CA_OUT_API_BUSY',
        direction: 'outbound-api',
        from: '+15551234567',
        to: '+442079460991',
        status: 'busy',
        duration: null,
        start_time: 'Wed, 11 Nov 2026 05:25:00 +0000',
      },
      {
        sid: 'CA_CLIENT_INTERNAL',
        direction: 'outbound-dial',
        from: '+15551234567',
        to: 'client:support',
        status: 'completed',
      },
    ];
    const res = normalizeTwilioCalls(outboundCalls);
    assert.strictEqual(res.length, 2, 'Client parent leg and internal client: target must be excluded');
    assert.strictEqual(res[0].sid, 'CA_OUT_API_BUSY');
    assert.strictEqual(res[0].direction, 'outbound');
    assert.strictEqual(res[0].status, 'busy');
    assert.strictEqual(res[0].duration, 0);
    assert.strictEqual(res[1].sid, 'CA_OUT_C1');
    assert.strictEqual(res[1].to, '+15005550006');
    markPass('Outbound dial/api normalized accurately while stripping client: legs');
  }

  // =========================================================================
  // 2. GET /api/calls Endpoint Authorization & Resilience
  // =========================================================================
  console.log('\n--- Suite 2: GET /api/calls Security & Error Resilience ---');

  {
    // 2.1 Missing passcode
    const res = await callsGet(createGet('https://softphone.test/api/calls'));
    assert.strictEqual(res.status, 401);
    const json = await res.json();
    assert.strictEqual(json.requiresPasscode, true);
    markPass('Rejects missing passcode with HTTP 401');
  }

  {
    // 2.2 Rejection of query string ?passcode= (security hardening)
    const resQuery = await callsGet(createGet('https://softphone.test/api/calls?passcode=qa-calls-pass-2026'));
    assert.strictEqual(resQuery.status, 401, 'Query string ?passcode= must be strictly rejected');

    // 2.2b Wrong Bearer passcode -> 401
    const resWrong = await callsGet(createGet('https://softphone.test/api/calls', { Authorization: 'Bearer wrong' }));
    assert.strictEqual(resWrong.status, 401);
    markPass('Rejects ?passcode= query parameter and invalid Bearer passcode with HTTP 401');
  }

  {
    // 2.3 Authorized via Bearer header & HttpOnly session cookie
    fetchOverride = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        calls: [
          {
            sid: 'CA_TEST_1',
            direction: 'inbound',
            from: '+14155559999',
            to: '+15551234567',
            status: 'completed',
            duration: '12',
            start_time: 'Wed, 11 Nov 2026 06:00:00 +0000',
          },
        ],
      }),
    });

    // Valid Bearer
    const resBearer = await callsGet(
      createGet('https://softphone.test/api/calls', { Authorization: 'Bearer qa-calls-pass-2026' })
    );
    assert.strictEqual(resBearer.status, 200);
    const dataBearer = await resBearer.json();
    assert.strictEqual(dataBearer.calls.length, 1);

    // Valid HttpOnly session cookie
    const sessionCookie = await createSessionCookie(baseEnv, 3600);
    const resCookie = await callsGet(
      createGet('https://softphone.test/api/calls', { Cookie: `softphone_session=${sessionCookie}` })
    );
    assert.strictEqual(resCookie.status, 200);
    const dataCookie = await resCookie.json();
    assert.strictEqual(dataCookie.calls.length, 1);

    markPass('Authorizes securely via Bearer token header and HttpOnly session cookie');
  }

  {
    // 2.4 Missing APP_PASSCODE allows open access
    const envNoPass = { ...baseEnv, APP_PASSCODE: undefined };
    const res = await callsGet(createGet('https://softphone.test/api/calls', {}, envNoPass));
    assert.strictEqual(res.status, 200);
    markPass('Allows access when APP_PASSCODE is unconfigured');
  }

  {
    // 2.5 Missing Twilio credentials -> 400 clean JSON error
    const envNoCreds = { ...baseEnv, TWILIO_ACCOUNT_SID: '' };
    const res = await callsGet(
      createGet('https://softphone.test/api/calls', { Authorization: 'Bearer qa-calls-pass-2026' }, envNoCreds)
    );
    assert.strictEqual(res.status, 400);
    const json = await res.json();
    assert.deepStrictEqual(json.calls, []);
    markPass('Returns HTTP 400 with empty calls array when Twilio credentials are missing');
  }

  {
    // 2.6 Upstream Twilio error (503) handled cleanly
    fetchOverride = async () => ({
      ok: false,
      status: 503,
      json: async () => ({ message: 'Twilio Service Unavailable' }),
    });
    const res = await callsGet(
      createGet('https://softphone.test/api/calls', { Authorization: 'Bearer qa-calls-pass-2026' })
    );
    assert.strictEqual(res.status, 503);
    const json = await res.json();
    assert.strictEqual(json.error, 'Twilio Service Unavailable');
    assert.deepStrictEqual(json.calls, []);
    markPass('Handles upstream Twilio 503 error gracefully');
  }

  {
    // 2.7 Network fetch exception -> 500 clean JSON error
    fetchOverride = async () => {
      throw new Error('DNS resolution timeout');
    };
    const res = await callsGet(
      createGet('https://softphone.test/api/calls', { Authorization: 'Bearer qa-calls-pass-2026' })
    );
    assert.strictEqual(res.status, 500);
    const json = await res.json();
    assert.strictEqual(json.error, 'DNS resolution timeout');
    assert.deepStrictEqual(json.calls, []);
    fetchOverride = null;
    markPass('Catches network exceptions safely with HTTP 500 JSON fallback');
  }

  {
    // 2.8 CORS OPTIONS preflight
    const res = await callsOptions();
    assert.strictEqual(res.headers.get('Access-Control-Allow-Origin'), '*');
    assert.ok(res.headers.get('Access-Control-Allow-Methods').includes('GET'));
    markPass('OPTIONS CORS headers verified');
  }

  // =========================================================================
  // 3. mergeCallHistory() Adversarial Deduplication
  // =========================================================================
  console.log('\n--- Suite 3: mergeCallHistory() Client Deduplication & Sorting ---');

  {
    assert.deepStrictEqual(mergeCallHistory([], []), []);
    assert.deepStrictEqual(mergeCallHistory(undefined, undefined), []);
    markPass('Empty/undefined cloud & local call lists return []');
  }

  {
    const baseTime = new Date('2026-11-11T06:00:00.000Z').getTime();

    const cloud = [
      {
        id: 'CA_CLOUD_1',
        direction: 'outbound',
        to: '+14155551234',
        from: '+15551234567',
        duration: 30,
        status: 'completed',
        timestamp: new Date(baseTime).toISOString(),
      },
      {
        id: 'CA_CLOUD_UK',
        direction: 'inbound',
        from: '+442079460991',
        to: '+15551234567',
        duration: 45,
        status: 'completed',
        timestamp: new Date(baseTime - 600000).toISOString(),
      },
    ];

    const local = [
      // Duplicate outbound formatted as 10-digit US within 60s -> MUST DEDUPLICATE
      {
        id: 'local_dup_us',
        direction: 'outbound',
        to: '(415) 555-1234',
        duration: 31,
        status: 'completed',
        timestamp: new Date(baseTime + 45000).toISOString(),
      },
      // Duplicate UK formatted with spaces within 30s -> MUST DEDUPLICATE
      {
        id: 'local_dup_uk',
        direction: 'inbound',
        from: '+44 20 7946 0991',
        duration: 44,
        status: 'completed',
        timestamp: new Date(baseTime - 580000).toISOString(),
      },
      // Same number, SAME direction, but 5 minutes later (300s > 120s) -> MUST PRESERVE
      {
        id: 'local_repeat_call',
        direction: 'outbound',
        to: '415-555-1234',
        duration: 15,
        status: 'completed',
        timestamp: new Date(baseTime + 300000).toISOString(),
      },
      // Same number, DIFFERENT direction (inbound instead of outbound) within 10s -> MUST PRESERVE
      {
        id: 'local_diff_dir',
        direction: 'inbound',
        from: '+14155551234',
        duration: 0,
        status: 'declined',
        timestamp: new Date(baseTime + 10000).toISOString(),
      },
    ];

    const merged = mergeCallHistory(cloud, local);
    assert.strictEqual(merged.length, 4, 'Expected 2 cloud + 2 distinct local calls (2 duplicates stripped)');
    assert.strictEqual(merged[0].id, 'local_repeat_call', 'Newest call (baseTime + 300s) first');
    assert.strictEqual(merged[1].id, 'local_diff_dir', 'Different direction call preserved (baseTime + 10s)');
    assert.strictEqual(merged[2].id, 'CA_CLOUD_1', 'Cloud record kept over local duplicate');
    assert.strictEqual(merged[3].id, 'CA_CLOUD_UK', 'Cloud UK record kept over spaced local duplicate');
    markPass('Deduplicates US/International formats within 120s while preserving distinct timestamps & directions');
  }

  console.log(`\n=================================================================`);
  console.log(`🏆 ALL CALL HISTORY ADVERSARIAL QA TESTS PASSED! (${passed}/${total})`);
  console.log(`=================================================================\n`);
}

runCallsQATests().catch((err) => {
  console.error('\n❌ CALLS QA TEST FAILED:', err);
  process.exit(1);
});
