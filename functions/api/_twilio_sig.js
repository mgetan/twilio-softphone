// Twilio Webhook Signature Verification using Web Crypto (HMAC-SHA1)
// Works across Cloudflare Pages Functions, Workers, and Node.js (v18+)

import { timingSafeEqual, getConfig } from './_auth.js';

/**
 * Validates incoming Twilio webhook HTTP request signature against TWILIO_AUTH_TOKEN.
 * @param {Request|Object} request - Fetch Request or Express Request
 * @param {Object} paramsObj - Form data / JSON payload parameters sent in request body
 * @param {Object} env - Environment variables containing TWILIO_AUTH_TOKEN
 * @returns {Promise<{ valid: boolean, skipped?: boolean, reason?: string }>}
 */
export async function verifyTwilioSignature(request, paramsObj = {}, env = {}) {
  const authToken = (await getConfig(env, 'TWILIO_AUTH_TOKEN')).trim();

  // If TWILIO_AUTH_TOKEN is not configured:
  if (!authToken) {
    if (
      typeof process !== 'undefined' &&
      (!process.env.NODE_ENV || process.env.NODE_ENV === 'test' || process.env.NODE_ENV === 'development')
    ) {
      console.warn('[Twilio Signature Warning]: TWILIO_AUTH_TOKEN is not configured. Webhook signature verification bypassed.');
      return { valid: true, skipped: true };
    }
    console.error('[Twilio Signature Error]: TWILIO_AUTH_TOKEN is not configured. Webhook signature verification rejected.');
    return { valid: false, reason: 'TWILIO_AUTH_TOKEN is not configured' };
  }

  // Extract signature header
  const signature = (typeof request.headers?.get === 'function'
    ? request.headers.get('X-Twilio-Signature') || request.headers.get('x-twilio-signature')
    : request.headers?.['x-twilio-signature']) || '';

  if (!signature) {
    console.error('[Twilio Signature Error]: Missing X-Twilio-Signature header on webhook request');
    return { valid: false, reason: 'Missing X-Twilio-Signature header' };
  }

  // Reconstruct effective URL for validation
  let urlStr = request.url || '';
  try {
    const rawUrl = new URL(urlStr, 'http://localhost');
    const forwardedHost = (typeof request.headers?.get === 'function'
      ? request.headers.get('X-Forwarded-Host') || request.headers.get('Host')
      : request.headers?.['x-forwarded-host'] || request.headers?.['host']) || rawUrl.host;

    const forwardedProto = (typeof request.headers?.get === 'function'
      ? request.headers.get('X-Forwarded-Proto')
      : request.headers?.['x-forwarded-proto']) || (rawUrl.protocol ? rawUrl.protocol.replace(':', '') : 'https');

    urlStr = `${forwardedProto}://${forwardedHost}${rawUrl.pathname}${rawUrl.search}`;
  } catch (_) {
    // Fall back to original urlStr
  }

  // Twilio signature spec: Append sorted key-value pairs to URL without delimiter
  let dataToSign = urlStr;
  if (paramsObj && typeof paramsObj === 'object') {
    const sortedKeys = Object.keys(paramsObj).sort();
    for (const key of sortedKeys) {
      const val = paramsObj[key];
      dataToSign += key + (val !== undefined && val !== null ? String(val) : '');
    }
  }

  // Calculate HMAC-SHA1
  try {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw',
      enc.encode(authToken.trim()),
      { name: 'HMAC', hash: 'SHA-1' },
      false,
      ['sign']
    );

    const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(dataToSign));
    const bytes = new Uint8Array(sigBuf);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    const expectedSigB64 = btoa(binary);

    const matches = timingSafeEqual(signature.trim(), expectedSigB64.trim());
    if (!matches) {
      console.error('[Twilio Signature Error]: Signature mismatch for URL:', urlStr);
      return { valid: false, reason: 'Signature mismatch' };
    }

    return { valid: true };
  } catch (err) {
    console.error('[Twilio Signature Exception]:', err.message);
    return { valid: false, reason: err.message };
  }
}
