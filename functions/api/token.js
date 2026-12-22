// Cloudflare Pages Function: GET /api/token
import {
  isAuthorized,
  getCorsHeaders,
  handleOptionsCors,
} from './_auth.js';
import { getAllConfig } from './_config.js';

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

export async function onRequestGet(context) {
  const env = context.env;
  const request = context.request;
  const url = new URL(request.url);

  // 1. Session & Passcode security check
  const authorized = await isAuthorized(request, env);
  if (!authorized) {
    const headers = getCorsHeaders(request, env, {
      'Content-Type': 'application/json',
    });
    return new Response(
      JSON.stringify({
        error: 'Unauthorized: Invalid or missing authentication session',
        requiresPasscode: true,
      }),
      {
        status: 401,
        headers,
      }
    );
  }

  const config = await getAllConfig(env);
  const identity = url.searchParams.get('identity') || config.DEFAULT_CLIENT_IDENTITY || 'agent-1';

  const {
    TWILIO_ACCOUNT_SID,
    TWILIO_API_KEY,
    TWILIO_API_SECRET,
    TWILIO_TWIML_APP_SID,
  } = config;

  if (!TWILIO_ACCOUNT_SID || !TWILIO_API_KEY || !TWILIO_API_SECRET || !TWILIO_TWIML_APP_SID) {
    return new Response(
      JSON.stringify({
        error: 'Twilio credentials not configured in Cloudflare KV or environment variables',
        details: {
          hasAccountSid: Boolean(TWILIO_ACCOUNT_SID),
          hasApiKey: Boolean(TWILIO_API_KEY),
          hasApiSecret: Boolean(TWILIO_API_SECRET),
          hasTwimlAppSid: Boolean(TWILIO_TWIML_APP_SID),
        },
      }),
      {
        status: 400,
        headers: getCorsHeaders(request, env, {
          'Content-Type': 'application/json',
        }),
      }
    );
  }

  try {
    const now = Math.floor(Date.now() / 1000);
    const ttl = 3600;

    const header = {
      alg: 'HS256',
      typ: 'JWT',
      cty: 'twilio-fpa;v=1',
    };

    const payload = {
      jti: `${TWILIO_API_KEY}-${now}`,
      grants: {
        identity: identity,
        voice: {
          incoming: {
            allow: true,
          },
          outgoing: {
            application_sid: TWILIO_TWIML_APP_SID,
          },
        },
      },
      iat: now,
      exp: now + ttl,
      iss: TWILIO_API_KEY,
      sub: TWILIO_ACCOUNT_SID,
    };

    const encodedHeader = base64UrlEncode(JSON.stringify(header));
    const encodedPayload = base64UrlEncode(JSON.stringify(payload));
    const message = `${encodedHeader}.${encodedPayload}`;

    // Sign with HMAC-SHA256 using TWILIO_API_SECRET
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(TWILIO_API_SECRET),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );

    const signature = await crypto.subtle.sign(
      'HMAC',
      key,
      new TextEncoder().encode(message)
    );

    const encodedSignature = base64UrlEncode(new Uint8Array(signature));
    const token = `${message}.${encodedSignature}`;

    return new Response(
      JSON.stringify({
        identity,
        token,
        expiresIn: ttl,
      }),
      {
        headers: getCorsHeaders(request, env, {
          'Content-Type': 'application/json',
        }),
      }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err.message }),
      {
        status: 500,
        headers: getCorsHeaders(request, env, {
          'Content-Type': 'application/json',
        }),
      }
    );
  }
}

export async function onRequestOptions(context = {}) {
  return handleOptionsCors(context?.request, context?.env);
}

