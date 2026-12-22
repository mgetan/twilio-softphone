import assert from 'node:assert';
import worker from '../src/worker.js';
import { getCorsHeaders } from '../functions/api/_auth.js';

async function runWorkerRouterTests() {
  console.log('🧪 Starting Cloudflare Worker Router Unit Tests...\n');

  const mockAssetsCalls = [];
  const mockEnv = {
    APP_PASSCODE: 'test-passcode-123456',
    ASSETS: {
      fetch: async (req) => {
        mockAssetsCalls.push(new URL(req.url).pathname);
        return new Response('<html>SPA</html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        });
      },
    },
  };

  // 1. GET /api/config-check
  {
    const req = new Request('https://my-softphone.workers.dev/api/config-check', {
      method: 'GET',
      headers: { Origin: 'https://my-softphone.workers.dev' },
    });
    const res = await worker.fetch(req, mockEnv, {});
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.strictEqual(data.requiresPasscode, true);
    assert.strictEqual(
      res.headers.get('Access-Control-Allow-Origin'),
      'https://my-softphone.workers.dev'
    );
    console.log('✓ GET /api/config-check routes cleanly and allows *.workers.dev CORS');
  }

  // 2. OPTIONS /api/setup
  {
    const req = new Request('https://my-softphone.workers.dev/api/setup', {
      method: 'OPTIONS',
      headers: { Origin: 'https://my-softphone.workers.dev' },
    });
    const res = await worker.fetch(req, mockEnv, {});
    assert.strictEqual(res.status, 204);
    assert.strictEqual(
      res.headers.get('Access-Control-Allow-Origin'),
      'https://my-softphone.workers.dev'
    );
    console.log('✓ OPTIONS /api/setup returns 204 preflight response');
  }

  // 3. context.waitUntil forwarding on POST /api/call-status
  {
    const waitUntilPromises = [];
    const mockCtx = {
      waitUntil: (p) => waitUntilPromises.push(p),
    };
    const origFetch = globalThis.fetch;
    globalThis.fetch = async () => ({
      ok: true,
      status: 201,
      json: async () => ({ sid: 'SMmockrouter123' }),
    });

    const formBody = new URLSearchParams({
      DialCallStatus: 'no-answer',
      From: '+14155552671',
      To: '+15551234567',
      CallSid: 'CArouter123',
    });
    const req = new Request('https://my-softphone.workers.dev/api/call-status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody.toString(),
    });
    const res = await worker.fetch(req, { ...mockEnv, TWILIO_CALLER_ID: '+15551234567', TWILIO_ACCOUNT_SID: 'AC123', TWILIO_AUTH_TOKEN: '' }, mockCtx);
    globalThis.fetch = origFetch;

    assert.strictEqual(res.status, 200);
    assert.strictEqual(waitUntilPromises.length, 1, 'Expected context.waitUntil to be called once');
    await Promise.all(waitUntilPromises);
    console.log('✓ POST /api/call-status forwards context.waitUntil() to Worker ctx.waitUntil()');
  }

  // 4. Unsupported HTTP method returns 405
  {
    const req = new Request('https://my-softphone.workers.dev/api/config-check', {
      method: 'DELETE',
    });
    const res = await worker.fetch(req, mockEnv, {});
    assert.strictEqual(res.status, 405);
    console.log('✓ Unsupported method on valid API route returns HTTP 405');
  }

  // 5. Unknown API route returns 404 JSON
  {
    const req = new Request('https://my-softphone.workers.dev/api/does-not-exist', {
      method: 'GET',
    });
    const res = await worker.fetch(req, mockEnv, {});
    assert.strictEqual(res.status, 404);
    const data = await res.json();
    assert.strictEqual(data.error, 'Not Found');
    console.log('✓ Unknown /api/* route returns HTTP 404 JSON');
  }

  // 6. Non-API paths delegate to env.ASSETS.fetch
  {
    const req1 = new Request('https://my-softphone.workers.dev/');
    const res1 = await worker.fetch(req1, mockEnv, {});
    assert.strictEqual(res1.status, 200);

    const req2 = new Request('https://my-softphone.workers.dev/assets/index.js');
    const res2 = await worker.fetch(req2, mockEnv, {});
    assert.strictEqual(res2.status, 200);

    assert.deepStrictEqual(mockAssetsCalls, ['/', '/assets/index.js']);
    console.log('✓ Non-API requests delegate cleanly to env.ASSETS.fetch()');
  }

  // 7. getCorsHeaders allows *.workers.dev origins
  {
    const req = new Request('https://custom-host.example/api/token', {
      headers: { Origin: 'https://demo-user.workers.dev' },
    });
    const headers = getCorsHeaders(req, {});
    assert.strictEqual(headers['Access-Control-Allow-Origin'], 'https://demo-user.workers.dev');
    assert.strictEqual(headers['Access-Control-Allow-Credentials'], 'true');
    console.log('✓ getCorsHeaders permits *.workers.dev origins');
  }

  console.log('\n🎉 ALL WORKER ROUTER TESTS PASSED!');
}

runWorkerRouterTests().catch((err) => {
  console.error('❌ Worker router test failed:', err);
  process.exit(1);
});
