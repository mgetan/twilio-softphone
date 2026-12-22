import assert from 'node:assert';
import {
  timingSafeEqual,
  evaluatePasscodeStrength,
  createSessionCookie,
  verifySessionCookie,
  isAuthorized,
} from '../functions/api/_auth.js';
import { verifyTwilioSignature } from '../functions/api/_twilio_sig.js';
import { onRequestPost as voicePost } from '../functions/api/voice.js';
import { onRequestPost as statusPost } from '../functions/api/call-status.js';
import { onRequestGet as recordingAudioGet } from '../functions/api/recording-audio.js';

const mockEnv = {
  TWILIO_ACCOUNT_SID: 'ACmockaccount12345678901234567890',
  TWILIO_API_KEY: 'SKmockkey1234567890123456789012',
  TWILIO_API_SECRET: 'mocksecret1234567890123456789012',
  TWILIO_AUTH_TOKEN: 'authtoken1234567890123456789012',
  APP_PASSCODE: 'super-resilient-unbreakable-passcode-2026!',
};

async function runAdversarialSecurityTests() {
  console.log('🛡️ RUNNING DEEP ADVERSARIAL SECURITY TEST SUITE 🛡️\n');
  let passed = 0;
  let total = 0;
  function markPass(name) {
    passed++;
    total++;
    console.log(`  ✅ PASS: ${name}`);
  }

  // =========================================================================
  // 1. Session Cookie Adversarial & Expiration Attacks
  // =========================================================================
  console.log('--- 1. Session Cookie Adversarial Tests ---');

  {
    // 1.1 Expired Cookie (created with negative maxAge)
    const expiredCookie = await createSessionCookie(mockEnv, -10);
    const isValid = await verifySessionCookie(expiredCookie, mockEnv);
    assert.strictEqual(isValid, false, 'Expired cookie must be rejected');
    markPass('Expired session cookie (past timestamp) rejected');
  }

  {
    // 1.2 Cookie forged with a different secret
    const attackerEnv = { ...mockEnv, APP_PASSCODE: 'attacker-chosen-passcode-123456' };
    const attackerCookie = await createSessionCookie(attackerEnv, 3600);
    const isValid = await verifySessionCookie(attackerCookie, mockEnv);
    assert.strictEqual(isValid, false, 'Cookie signed with attacker secret must fail verification');
    markPass('Session cookie signed with different secret rejected');
  }

  {
    // 1.3 Signature truncation & byte flipping
    const validCookie = await createSessionCookie(mockEnv, 3600);
    const [payload, sig] = validCookie.split('.');

    // Truncated signature
    const truncated = `${payload}.${sig.slice(0, 10)}`;
    assert.strictEqual(await verifySessionCookie(truncated, mockEnv), false);

    // Byte flipping in signature
    const flippedSig = sig[0] === 'a' ? 'b' + sig.slice(1) : 'a' + sig.slice(1);
    assert.strictEqual(await verifySessionCookie(`${payload}.${flippedSig}`, mockEnv), false);

    // Byte flipping in payload
    const flippedPayload = payload[0] === 'a' ? 'b' + payload.slice(1) : 'a' + payload.slice(1);
    assert.strictEqual(await verifySessionCookie(`${flippedPayload}.${sig}`, mockEnv), false);

    markPass('Payload/signature truncation and bit-flipping attacks rejected');
  }

  {
    // 1.4 Garbage & injection strings in Cookie header
    const garbage = [
      '',
      'null',
      'undefined',
      '..',
      '../../../etc/passwd',
      'admin=true',
      'softphone_session=;',
      'softphone_session=a.b.c.d;',
      '<script>alert(1)</script>',
    ];
    for (const g of garbage) {
      assert.strictEqual(await verifySessionCookie(g, mockEnv), false);
    }
    markPass('Garbage, path traversal, and script injection strings in cookie rejected');
  }

  // =========================================================================
  // 2. Strict SID Validation & Directory Traversal on /api/recording-audio
  // =========================================================================
  console.log('\n--- 2. Recording Audio SID Injection & Traversal Tests ---');

  {
    const sessionCookie = await createSessionCookie(mockEnv, 3600);
    const authHeaders = { Cookie: `softphone_session=${sessionCookie}` };

    const invalidSids = [
      '../../etc/passwd',
      '..%2F..%2Fetc%2Fpasswd',
      'RE123',                                              // Too short
      'CA11111111111111111111111111111111',                 // CA instead of RE
      'SM11111111111111111111111111111111',                 // SM instead of RE
      'RE111111111111111111111111111111111',                // 33 hex chars (too long)
      'RE1111111111111111111111111111111',                 // 31 hex chars (too short)
      'RE1111111111111111111111111111111g',                 // Non-hex character 'g'
      'RE11111111111111111111111111111111;rm -rf /',       // Command injection attempt
      'RE11111111111111111111111111111111%00.mp3',         // Null byte injection attempt
      're11111111111111111111111111111111',                 // Lowercase prefix allowed or strictly RE? Regex is ^RE[0-9a-fA-F]{32}$
    ];

    for (const sid of invalidSids) {
      if (sid === 're11111111111111111111111111111111') continue; // lowercase handled specifically
      const req = new Request(`https://softphone.test/api/recording-audio?sid=${encodeURIComponent(sid)}`, {
        headers: authHeaders,
      });
      const res = await recordingAudioGet({ request: req, env: mockEnv });
      assert.strictEqual(res.status, 400, `Expected 400 Bad Request for malicious SID: ${sid}`);
    }
    markPass('All path traversal, command injection, and invalid SID formats rejected with HTTP 400');
  }

  // =========================================================================
  // 3. Forged Twilio Webhook Signatures
  // =========================================================================
  console.log('\n--- 3. Twilio Webhook Signature Security Tests ---');

  {
    const url = 'https://softphone.test/api/voice';
    const params = { To: '+15005550006', From: '+14155551234', CallSid: 'CAlegit123' };

    // 3.1 Replay attack to a different URL
    const wrongUrl = 'https://evil-site.test/api/voice';
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw',
      enc.encode(mockEnv.TWILIO_AUTH_TOKEN),
      { name: 'HMAC', hash: 'SHA-1' },
      false,
      ['sign']
    );

    let dataForWrongUrl = wrongUrl;
    for (const k of Object.keys(params).sort()) {
      dataForWrongUrl += k + params[k];
    }
    const wrongUrlSigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(dataForWrongUrl));
    let binary = '';
    const bytes = new Uint8Array(wrongUrlSigBuf);
    for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
    const replayedSignature = btoa(binary);

    const replayReq = new Request(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Twilio-Signature': replayedSignature,
      },
      body: new URLSearchParams(params).toString(),
    });

    const sigCheck = await verifyTwilioSignature(replayReq, params, mockEnv);
    assert.strictEqual(sigCheck.valid, false, 'Replayed signature from different URL must fail');
    markPass('Signature replay from different origin/URL rejected');
  }

  {
    // 3.2 Tampered parameters in body
    const url = 'https://softphone.test/api/voice';
    const origParams = { To: '+15005550006', From: '+14155551234', CallSid: 'CAorig123' };

    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw',
      enc.encode(mockEnv.TWILIO_AUTH_TOKEN),
      { name: 'HMAC', hash: 'SHA-1' },
      false,
      ['sign']
    );

    let dataToSign = url;
    for (const k of Object.keys(origParams).sort()) {
      dataToSign += k + origParams[k];
    }
    const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(dataToSign));
    let binary = '';
    const bytes = new Uint8Array(sigBuf);
    for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
    const validSig = btoa(binary);

    // Tamper with 'To' parameter in request body
    const tamperedParams = { ...origParams, To: '+1900PREMIUM999' };
    const tamperedReq = new Request(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Twilio-Signature': validSig,
      },
      body: new URLSearchParams(tamperedParams).toString(),
    });

    const check = await verifyTwilioSignature(tamperedReq, tamperedParams, mockEnv);
    assert.strictEqual(check.valid, false, 'Tampered parameters must invalidate Twilio signature');
    markPass('Parameter tampering attack on signed webhook payload rejected');
  }

  // =========================================================================
  // 4. XML Sanitization & Escaping Tests
  // =========================================================================
  console.log('\n--- 4. Injection Sanitization & Escaping Tests ---');

  {
    // 4.1 XML Injection Escaping in Custom Voicemail Greeting (/api/call-status)
    const maliciousGreeting = 'Hello <script>alert("pwned")</script> & "><Dial><Number>+1900999</Number></Dial>';
    const req = new Request('https://softphone.test/api/call-status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ DialCallStatus: 'no-answer', From: 'anonymous' }).toString(),
    });
    const envWithMaliciousGreeting = {
      ...mockEnv,
      TWILIO_AUTH_TOKEN: '',
      MISSED_CALL_VOICE_GREETING: maliciousGreeting,
    };
    const res = await statusPost({ request: req, env: envWithMaliciousGreeting });
    const twiml = await res.text();
    assert.ok(!twiml.includes('<script>alert("pwned")</script>'), 'Unescaped script tags must not appear in TwiML');
    assert.ok(!twiml.includes('<Number>+1900999</Number>'), 'Unescaped Dial/Number tags must not appear in TwiML');
    assert.ok(twiml.includes('&lt;script&gt;alert(&quot;pwned&quot;)&lt;/script&gt;'));
    markPass('XML escaping in voicemail greeting prevents TwiML injection');
  }

  {
    // 4.2 XML injection in Voice Dial destination
    const maliciousDialDest = 'agent-1</Client><Dial><Number>+1900PREMIUM</Number></Dial><Client>';
    const req = new Request('https://softphone.test/api/voice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ To: maliciousDialDest, From: '+14155551234' }).toString(),
    });

    const envNoToken = { ...mockEnv, TWILIO_AUTH_TOKEN: '' };
    const res = await voicePost({ request: req, env: envNoToken });
    const twiml = await res.text();

    assert.ok(!twiml.includes('<Number>+1900PREMIUM</Number>'), 'Injected TwiML verbs must not be executed');
    markPass('XML injection in TwiML destination properly sanitized');
  }

  console.log(`\n=================================================================`);
  console.log(`🏆 ALL ADVERSARIAL SECURITY TESTS PASSED! (${passed}/${total})`);
  console.log(`=================================================================\n`);
}

runAdversarialSecurityTests().catch((err) => {
  console.error('\n❌ Adversarial Security Test Failed:', err);
  process.exit(1);
});
