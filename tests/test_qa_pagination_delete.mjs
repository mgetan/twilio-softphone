import assert from 'node:assert';
import {
  onRequestGet as recordingsGet,
  onRequestDelete as recordingsDelete,
  onRequestOptions as recordingsOptions,
} from '../functions/api/recordings.js';
import {
  onRequestGet as callsGet,
  onRequestOptions as callsOptions,
} from '../functions/api/calls.js';
import { createSessionCookie } from '../functions/api/_auth.js';

const mockEnv = {
  TWILIO_ACCOUNT_SID: 'ACmockaccount12345678901234567890',
  TWILIO_API_KEY: 'SKmockkey1234567890123456789012',
  TWILIO_API_SECRET: 'mocksecret1234567890123456789012',
  APP_PASSCODE: 'correct-horse-battery-staple-99!',
};

let interceptedFetches = [];
let fetchOverride = null;

globalThis.fetch = async (url, options) => {
  interceptedFetches.push({ url, options });
  if (fetchOverride) {
    return fetchOverride(url, options);
  }
  return {
    ok: true,
    status: 200,
    json: async () => ({}),
  };
};

function createCtx(url, method = 'GET', headers = {}, env = mockEnv) {
  return {
    request: new Request(url, { method, headers }),
    env,
  };
}

async function runPaginationAndDeleteTests() {
  console.log('🧪 Starting Adversarial QA Suite: Pagination & Voicemail Delete...\n');

  let passed = 0;
  let total = 0;
  function markPass(name) {
    passed++;
    total++;
    console.log(`  ✅ PASS: ${name}`);
  }

  const sessionCookie = await createSessionCookie(mockEnv, 3600);
  const authHeaders = {
    Cookie: `softphone_session=${sessionCookie}`,
  };

  // =========================================================================
  // 1. DELETE /api/recordings Authorization & Input Validation
  // =========================================================================
  console.log('--- 1. Testing DELETE /api/recordings Security & SID Validation ---');

  {
    // 1.1 Unauthorized DELETE request (no cookie, no Bearer)
    const ctx = createCtx('https://softphone.test/api/recordings?sid=RE11111111111111111111111111111111', 'DELETE');
    const res = await recordingsDelete(ctx);
    assert.strictEqual(res.status, 401, 'Unauthorized DELETE must return 401');
    const body = await res.json();
    assert.strictEqual(body.requiresPasscode, true);
    markPass('Unauthorized DELETE /api/recordings returns HTTP 401');
  }

  {
    // 1.2 Invalid / missing SID parameters
    const maliciousSids = [
      '',                                                  // Empty
      '../../etc/passwd',                                 // Path traversal
      '..%2F..%2Fetc%2Fpasswd',                           // URL encoded traversal
      'CA11111111111111111111111111111111',               // Call SID (CA) instead of Recording SID (RE)
      'SM11111111111111111111111111111111',               // Message SID (SM)
      'RE123',                                            // Too short
      'RE111111111111111111111111111111111',              // 33 hex chars (too long)
      'RE1111111111111111111111111111111g',               // Non-hex 'g'
      'RE11111111111111111111111111111111;DROP TABLE',   // SQL injection
      'RE11111111111111111111111111111111<script>',       // XSS payload
    ];

    for (const sid of maliciousSids) {
      const url = `https://softphone.test/api/recordings${sid ? `?sid=${encodeURIComponent(sid)}` : ''}`;
      const ctx = createCtx(url, 'DELETE', authHeaders);
      const res = await recordingsDelete(ctx);
      assert.strictEqual(res.status, 400, `Expected 400 for malicious SID "${sid}"`);
      const body = await res.json();
      assert.ok(body.error.includes('recording SID parameter'), 'Error message must specify SID parameter issue');
    }
    markPass('All 10 malicious, malformed, and non-RE SID inputs rejected with HTTP 400');
  }

  // =========================================================================
  // 2. DELETE /api/recordings Twilio Upstream Status Handling
  // =========================================================================
  console.log('\n--- 2. Testing DELETE /api/recordings Upstream Twilio Statuses ---');

  {
    // 2.1 Successful deletion (Twilio 204 No Content)
    interceptedFetches = [];
    fetchOverride = async (url, options) => {
      assert.strictEqual(options.method, 'DELETE');
      assert.ok(url.includes('/Recordings/RE11111111111111111111111111111111.json'));
      return { ok: true, status: 204, json: async () => ({}) };
    };

    const ctx = createCtx('https://softphone.test/api/recordings?sid=RE11111111111111111111111111111111', 'DELETE', authHeaders);
    const res = await recordingsDelete(ctx);
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.ok, true);
    assert.strictEqual(body.deletedSid, 'RE11111111111111111111111111111111');
    markPass('Successful deletion (Twilio 204) returns 200 with ok: true and deletedSid');
  }

  {
    // 2.2 Upstream Twilio 404 (recording already deleted or doesn't exist)
    fetchOverride = async () => ({
      ok: false,
      status: 404,
      json: async () => ({ code: 20404, message: 'The requested resource was not found' }),
    });

    const ctx = createCtx('https://softphone.test/api/recordings?sid=RE22222222222222222222222222222222', 'DELETE', authHeaders);
    const res = await recordingsDelete(ctx);
    assert.strictEqual(res.status, 404);
    const body = await res.json();
    assert.ok(body.error.includes('not found'));
    markPass('Upstream Twilio 404 returned cleanly without server crash');
  }

  {
    // 2.3 Upstream Twilio 500 / Network Exception
    fetchOverride = async () => {
      throw new Error('Twilio API connection timeout');
    };

    const ctx = createCtx('https://softphone.test/api/recordings?sid=RE33333333333333333333333333333333', 'DELETE', authHeaders);
    const res = await recordingsDelete(ctx);
    assert.strictEqual(res.status, 500);
    const body = await res.json();
    assert.ok(body.error.includes('Twilio API connection timeout'));
    fetchOverride = null; // reset
    markPass('Network timeout during DELETE handled gracefully with HTTP 500');
  }

  // =========================================================================
  // 3. Pagination & PageSize Clamping on GET /api/recordings
  // =========================================================================
  console.log('\n--- 3. Testing GET /api/recordings Pagination & PageSize Clamping ---');

  {
    // 3.1 Malicious pageToken parameter format
    const badTokens = [
      '<script>alert(1)</script>',
      '; rm -rf /',
      'token with spaces',
      'token"with"quotes',
      "token'with'single",
      'token\nwith\nnewlines',
    ];

    for (const t of badTokens) {
      const ctx = createCtx(`https://softphone.test/api/recordings?pageToken=${encodeURIComponent(t)}`, 'GET', authHeaders);
      const res = await recordingsGet(ctx);
      assert.strictEqual(res.status, 400, `Expected 400 for bad pageToken "${t}"`);
      const body = await res.json();
      assert.strictEqual(body.error, 'Invalid pageToken parameter format');
    }
    markPass('Malicious pageToken patterns rejected with HTTP 400 on /api/recordings');
  }

  {
    // 3.2 PageSize clamping: min (1), max (50), default (20), negative, NaN
    const testCases = [
      { input: '0', expected: 1 },
      { input: '-10', expected: 1 },
      { input: '100', expected: 50 },
      { input: '500', expected: 50 },
      { input: 'NaN', expected: 20 },
      { input: 'not_a_number', expected: 20 },
      { input: '35', expected: 35 },
    ];

    for (const tc of testCases) {
      interceptedFetches = [];
      fetchOverride = async (url) => {
        if (url.includes('/Recordings.json')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              recordings: [],
              next_page_uri: null,
            }),
          };
        }
        return { ok: true, status: 200, json: async () => ({}) };
      };

      const ctx = createCtx(`https://softphone.test/api/recordings?pageSize=${tc.input}`, 'GET', authHeaders);
      const res = await recordingsGet(ctx);
      assert.strictEqual(res.status, 200);

      const recFetch = interceptedFetches.find(f => f.url.includes('/Recordings.json'));
      assert.ok(recFetch, 'Must call Twilio Recordings.json');
      const calledUrl = new URL(recFetch.url);
      assert.strictEqual(calledUrl.searchParams.get('PageSize'), String(tc.expected), `Expected PageSize ${tc.expected} for input ${tc.input}`);
    }
    markPass('pageSize clamped safely between 1 and 50 (default 20 for NaN/invalid)');
  }

  {
    // 3.3 Valid PageToken forwarding and nextPageToken parsing from next_page_uri
    interceptedFetches = [];
    fetchOverride = async (url) => {
      if (url.includes('/Recordings.json')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            recordings: [
              {
                sid: 'REaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
                date_created: 'Sun, 15 Nov 2026 10:00:00 +0000',
                duration: '45',
                call_sid: 'CA11111111111111111111111111111111',
              },
            ],
            next_page_uri: '/2010-04-01/Accounts/ACmock/Recordings.json?PageSize=10&PageToken=PA999_NEXT_TOKEN',
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    };

    const ctx = createCtx('https://softphone.test/api/recordings?pageSize=10&pageToken=PA111_CURR_TOKEN', 'GET', authHeaders);
    const res = await recordingsGet(ctx);
    assert.strictEqual(res.status, 200);
    const body = await res.json();

    assert.strictEqual(body.recordings.length, 1);
    assert.strictEqual(body.nextPageToken, 'PA999_NEXT_TOKEN');
    assert.strictEqual(body.hasMore, true);

    const recFetch = interceptedFetches.find(f => f.url.includes('/Recordings.json'));
    assert.ok(recFetch.url.includes('PageToken=PA111_CURR_TOKEN'));
    markPass('Valid PageToken forwarded to Twilio and next_page_uri parsed into nextPageToken / hasMore');
  }

  // =========================================================================
  // 4. Pagination & PageSize Clamping on GET /api/calls
  // =========================================================================
  console.log('\n--- 4. Testing GET /api/calls Pagination & PageSize Clamping ---');

  {
    // 4.1 Malicious pageToken on /api/calls
    const badTokens = ['<script>', '; drop table', 'token spaces'];
    for (const t of badTokens) {
      const ctx = createCtx(`https://softphone.test/api/calls?pageToken=${encodeURIComponent(t)}`, 'GET', authHeaders);
      const res = await callsGet(ctx);
      assert.strictEqual(res.status, 400);
      const body = await res.json();
      assert.strictEqual(body.error, 'Invalid pageToken parameter format');
    }
    markPass('Malicious pageToken patterns rejected on /api/calls');
  }

  {
    // 4.2 PageSize clamping on /api/calls
    interceptedFetches = [];
    fetchOverride = async (url) => {
      if (url.includes('/Calls.json')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            calls: [],
            next_page_uri: '/2010-04-01/Accounts/ACmock/Calls.json?PageSize=50&PageToken=CALL_NEXT_123',
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    };

    const ctx = createCtx('https://softphone.test/api/calls?pageSize=9999', 'GET', authHeaders);
    const res = await callsGet(ctx);
    assert.strictEqual(res.status, 200);
    const body = await res.json();

    assert.strictEqual(body.nextPageToken, 'CALL_NEXT_123');
    assert.strictEqual(body.hasMore, true);

    const callFetch = interceptedFetches.find(f => f.url.includes('/Calls.json'));
    const calledUrl = new URL(callFetch.url);
    assert.strictEqual(calledUrl.searchParams.get('PageSize'), '50', 'Calls PageSize must clamp to 50 max');
    markPass('Calls pageSize clamped to 50 max and nextPageToken extracted from next_page_uri');
  }

  // =========================================================================
  // 5. CORS Methods Verification
  // =========================================================================
  console.log('\n--- 5. Testing CORS Preflight for DELETE Support ---');

  {
    const resOpt = await recordingsOptions({ request: new Request('https://softphone.test/api/recordings', { method: 'OPTIONS' }), env: mockEnv });
    const allowMethods = resOpt.headers.get('Access-Control-Allow-Methods') || '';
    assert.ok(allowMethods.includes('DELETE'), 'CORS Access-Control-Allow-Methods must include DELETE');
    assert.ok(allowMethods.includes('GET'));
    assert.ok(allowMethods.includes('POST'));
    markPass('CORS preflight handler explicitly supports DELETE method');
  }

  console.log(`\n=================================================================`);
  console.log(`🏆 ALL PAGINATION & VOICEMAIL DELETE QA TESTS PASSED! (${passed}/${total})`);
  console.log(`=================================================================\n`);
}

runPaginationAndDeleteTests().catch((err) => {
  console.error('\n❌ QA TEST FAILED:', err);
  process.exit(1);
});
