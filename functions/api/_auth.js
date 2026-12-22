// Shared Authentication, Session, and Cryptography Utilities for Softphone
// Compatible with both Cloudflare Workers / Pages Functions and Node.js (v18+)

import { getConfig } from './_config.js';
export { getConfig };

/**
 * Constant-time string comparison to prevent timing attacks.
 * Compares two strings by encoding to UTF-8 and performing XOR over max length.
 */
export function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') {
    return false;
  }
  const enc = new TextEncoder();
  const bufA = enc.encode(a);
  const bufB = enc.encode(b);

  const len = Math.max(bufA.length, bufB.length);
  let diff = bufA.length ^ bufB.length;
  for (let i = 0; i < len; i++) {
    const byteA = i < bufA.length ? bufA[i] : 0;
    const byteB = i < bufB.length ? bufB[i] : 0;
    diff |= byteA ^ byteB;
  }
  return diff === 0;
}

/**
 * Evaluates passcode complexity and returns { isStrong, warning }.
 * Passcodes must be >= 16 chars and free of trivial patterns.
 */
export function evaluatePasscodeStrength(passcode) {
  if (!passcode || typeof passcode !== 'string') {
    return { isStrong: false, warning: 'Passcode is missing or empty' };
  }

  if (passcode.length < 16) {
    return {
      isStrong: false,
      warning: `Passcode length (${passcode.length}) is under recommended minimum of 16 characters`,
    };
  }

  // Check unique character count
  const uniqueChars = new Set(passcode);
  if (uniqueChars.size < 6) {
    return {
      isStrong: false,
      warning: 'Passcode contains too few unique characters (minimum 6 required)',
    };
  }

  // Reject 8+ consecutive repeated characters
  if (/(.)\1{7,}/.test(passcode)) {
    return {
      isStrong: false,
      warning: 'Passcode contains repeated character sequences of 8 or more characters',
    };
  }

  // Reject common weak patterns
  const lower = passcode.toLowerCase();
  const commonWeakWords = ['password', 'passcode', '12345678', 'qwerty', 'softphone', 'admin'];
  for (const word of commonWeakWords) {
    if (lower.includes(word)) {
      return {
        isStrong: false,
        warning: `Passcode contains common pattern '${word}'`,
      };
    }
  }

  // Reject purely sequential digits (e.g., 0123456789012345) or sequential letters
  let isAscendingDigits = true;
  let isDescendingDigits = true;
  for (let i = 1; i < passcode.length; i++) {
    const prev = passcode.charCodeAt(i - 1);
    const curr = passcode.charCodeAt(i);
    if (curr !== prev + 1) isAscendingDigits = false;
    if (curr !== prev - 1) isDescendingDigits = false;
  }
  if ((isAscendingDigits || isDescendingDigits) && /^\d+$/.test(passcode)) {
    return {
      isStrong: false,
      warning: 'Passcode consists of trivial sequential numbers',
    };
  }

  return { isStrong: true };
}

export async function getRequiredPasscode(env) {
  if (!env) return '';
  const kvPasscode = await getConfig(env, 'APP_PASSCODE');
  if (kvPasscode) return kvPasscode;
  return (env.APP_PASSCODE || (typeof process !== 'undefined' ? process.env?.APP_PASSCODE : '') || '').trim();
}

export async function getSessionSecret(env) {
  const secret =
    (await getConfig(env, 'SESSION_SECRET')) ||
    (await getConfig(env, 'APP_PASSCODE')) ||
    (await getConfig(env, 'TWILIO_API_SECRET')) ||
    (await getConfig(env, 'TWILIO_AUTH_TOKEN'));

  if (secret) return secret;
  if (
    typeof process !== 'undefined' &&
    (!process.env.NODE_ENV || process.env.NODE_ENV === 'test' || process.env.NODE_ENV === 'development')
  ) {
    return 'twilio-softphone-session-secret-fallback-key-32b';
  }
  throw new Error('Security Error: No session signing secret or APP_PASSCODE configured.');
}

function base64UrlEncode(data) {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(str) {
  let b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) {
    b64 += '=';
  }
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Creates a signed HttpOnly session cookie token: <payloadB64>.<sigB64>
 */
export async function createSessionCookie(env, maxAgeSeconds = 86400) {
  const secret = await getSessionSecret(env);
  const exp = Date.now() + maxAgeSeconds * 1000;
  const payloadStr = JSON.stringify({ exp, v: 1 });
  const payloadB64 = base64UrlEncode(payloadStr);

  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(payloadB64));
  const sigB64 = base64UrlEncode(new Uint8Array(sigBuf));

  return `${payloadB64}.${sigB64}`;
}

/**
 * Verifies the signed session cookie in constant time and checks expiration.
 */
export async function verifySessionCookie(cookieValue, env) {
  if (!cookieValue || typeof cookieValue !== 'string') return false;
  const parts = cookieValue.split('.');
  if (parts.length !== 2) return false;
  const [payloadB64, sigB64] = parts;

  try {
    const payloadStr = base64UrlDecode(payloadB64);
    const payload = JSON.parse(payloadStr);
    if (!payload.exp || typeof payload.exp !== 'number' || payload.exp <= Date.now()) {
      return false;
    }

    const secret = await getSessionSecret(env);
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw',
      enc.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const expectedSigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(payloadB64));
    const expectedSigB64 = base64UrlEncode(new Uint8Array(expectedSigBuf));

    return timingSafeEqual(sigB64, expectedSigB64);
  } catch (_) {
    return false;
  }
}

/**
 * Parses standard Cookie header string into key-value map.
 */
export function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return cookies;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx > -1) {
      const key = pair.slice(0, idx).trim();
      const val = pair.slice(idx + 1).trim();
      cookies[key] = decodeURIComponent(val);
    }
  }
  return cookies;
}

/**
 * Validates request authorization:
 * 1. If no passcode is configured, returns true.
 * 2. Accepts valid `softphone_session` HttpOnly cookie.
 * 3. Accepts `Authorization: Bearer <passcode>` header.
 * Notice: Query parameter passcode (?passcode=) is strictly disallowed!
 */
export async function isAuthorized(request, env) {
  const requiredPasscode = await getRequiredPasscode(env);
  if (!requiredPasscode) {
    if (
      typeof process !== 'undefined' &&
      (!process.env.NODE_ENV || process.env.NODE_ENV === 'test' || process.env.NODE_ENV === 'development')
    ) {
      return true;
    }
    return false;
  }

  // 1. Check HttpOnly cookie
  const cookieHeader = (typeof request.headers?.get === 'function'
    ? request.headers.get('Cookie') || request.headers.get('cookie')
    : request.headers?.cookie) || '';

  const cookies = parseCookies(cookieHeader);
  const sessionToken = cookies['softphone_session'];
  if (sessionToken) {
    const isValid = await verifySessionCookie(sessionToken, env);
    if (isValid) {
      return true;
    }
  }

  // 2. Check Authorization header
  const authHeader = (typeof request.headers?.get === 'function'
    ? request.headers.get('Authorization') || request.headers.get('authorization')
    : request.headers?.authorization) || '';

  if (authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer && timingSafeEqual(bearer, requiredPasscode)) {
      return true;
    }
  }

  return false;
}

/**
 * Helper to generate strict, origin-validated CORS headers.
 * Disallows wildcard `*` with credentials.
 */
export function getCorsHeaders(request = {}, env = {}, customHeaders = {}) {
  const origin = (typeof request?.headers?.get === 'function'
    ? request.headers.get('Origin') || request.headers.get('origin')
    : request?.headers?.origin) || '';

  const allowedOriginConfig = env?.ALLOWED_ORIGIN || env?.CORS_ORIGIN || '';

  let requestOrigin = '';
  try {
    const reqUrl = typeof request?.url === 'string' ? new URL(request.url) : null;
    if (reqUrl) {
      requestOrigin = reqUrl.origin;
    }
  } catch (_) {}

  let matchedOrigin = '';
  if (origin) {
    if (allowedOriginConfig) {
      const allowedList = allowedOriginConfig.split(',').map((o) => o.trim());
      if (allowedList.includes(origin) || allowedList.includes('*')) {
        matchedOrigin = origin;
      }
    } else if (
      !requestOrigin ||
      origin === requestOrigin ||
      origin.endsWith('.pages.dev') ||
      origin.endsWith('.workers.dev') ||
      origin.startsWith('http://localhost') ||
      origin.startsWith('http://127.0.0.1')
    ) {
      matchedOrigin = origin;
    }
  } else {
    // Non-browser client, unit test, or no origin header sent
    matchedOrigin = '*';
  }

  const headers = {
    Vary: 'Origin',
    ...customHeaders,
  };

  if (matchedOrigin === '*') {
    headers['Access-Control-Allow-Origin'] = '*';
  } else if (matchedOrigin) {
    headers['Access-Control-Allow-Origin'] = matchedOrigin;
    headers['Access-Control-Allow-Credentials'] = 'true';
  }

  return headers;
}

export function handleOptionsCors(request = {}, env = {}) {
  const corsHeaders = getCorsHeaders(request, env, {
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Twilio-Signature',
    'Access-Control-Max-Age': '86400',
  });

  return new Response(null, {
    status: 204,
    headers: corsHeaders,
  });
}
