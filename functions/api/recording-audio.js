// Cloudflare Pages Function: GET /api/recording-audio
// Proxies Twilio recording MP3 audio streams securely to the browser with Range / seeking support

import {
  isAuthorized,
  getCorsHeaders,
  handleOptionsCors,
} from './_auth.js';
import { getConfig } from './_config.js';

export async function onRequestGet(context) {
  const env = context.env;
  const request = context.request;
  const url = new URL(request.url);

  // 1. Session & Passcode security check
  const authorized = await isAuthorized(request, env);
  if (!authorized) {
    const headers = getCorsHeaders(request, env, {
      'Content-Type': 'text/plain',
    });
    return new Response('Unauthorized: Invalid or missing authentication session', {
      status: 401,
      headers,
    });
  }

  // 2. Validate sid strictly: Twilio recording SIDs start with RE followed by 32 hex chars
  const sid = url.searchParams.get('sid');
  if (!sid || !/^RE[0-9a-fA-F]{32}$/.test(sid)) {
    const headers = getCorsHeaders(request, env, {
      'Content-Type': 'text/plain',
    });
    return new Response('Invalid or missing recording SID parameter', {
      status: 400,
      headers,
    });
  }

  // 3. Twilio credentials
  const accountSid = await getConfig(env, 'TWILIO_ACCOUNT_SID');
  const apiKey = (await getConfig(env, 'TWILIO_API_KEY')) || accountSid;
  const apiSecret = (await getConfig(env, 'TWILIO_API_SECRET')) || (await getConfig(env, 'TWILIO_AUTH_TOKEN'));

  if (!accountSid || !apiKey || !apiSecret) {
    const headers = getCorsHeaders(request, env, {
      'Content-Type': 'text/plain',
    });
    return new Response('Twilio credentials not configured', {
      status: 500,
      headers,
    });
  }

  try {
    const twilioAudioUrl = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Recordings/${sid}.mp3`;
    const basicAuth = btoa(`${apiKey}:${apiSecret}`);

    const forwardHeaders = {
      'Authorization': `Basic ${basicAuth}`,
    };
    const clientRange = request.headers.get('range') || request.headers.get('Range');
    if (clientRange) {
      forwardHeaders['Range'] = clientRange;
    }

    const res = await fetch(twilioAudioUrl, {
      headers: forwardHeaders,
    });

    if (!res.ok && res.status !== 206) {
      const headers = getCorsHeaders(request, env, {
        'Content-Type': 'text/plain',
      });
      return new Response(`Failed to fetch audio from Twilio (Status ${res.status})`, {
        status: res.status,
        headers,
      });
    }

    // Stream the audio binary back with private, no-store headers
    const audioBytes = await res.arrayBuffer();

    const getResHeader = (name) => {
      if (!res.headers) return null;
      if (typeof res.headers.get === 'function') return res.headers.get(name);
      return res.headers[name] || res.headers[name.toLowerCase()] || null;
    };

    const responseHeaders = {
      'Content-Type': getResHeader('content-type') || 'audio/mpeg',
      'Content-Length': String(audioBytes.byteLength),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, no-store',
    };

    const contentRange = getResHeader('content-range');
    if (contentRange) {
      responseHeaders['Content-Range'] = contentRange;
    }

    const headers = getCorsHeaders(request, env, responseHeaders);

    return new Response(audioBytes, {
      status: res.status,
      headers,
    });
  } catch (err) {
    console.error('[Audio Proxy Exception]:', err);
    const headers = getCorsHeaders(request, env, {
      'Content-Type': 'text/plain',
    });
    return new Response('Internal error fetching recording audio', {
      status: 500,
      headers,
    });
  }
}

export async function onRequestOptions(context = {}) {
  return handleOptionsCors(context?.request, context?.env);
}
