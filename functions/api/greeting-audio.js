// Cloudflare Pages Function: GET /api/greeting-audio
// Serves the uploaded or recorded voicemail greeting audio for Twilio <Play> and browser preview

import { getCorsHeaders, handleOptionsCors } from './_auth.js';
import { getConfig } from './_config.js';

function base64ToUint8Array(base64) {
  const clean = base64.replace(/^data:[^;]+;base64,/, '').trim();
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function onRequestGet(context) {
  const env = context.env;
  const request = context.request;

  const base64Audio = await getConfig(env, 'VOICEMAIL_GREETING_AUDIO_BASE64');
  if (!base64Audio) {
    return new Response('No greeting audio configured', {
      status: 404,
      headers: getCorsHeaders(request, env, { 'Content-Type': 'text/plain' }),
    });
  }

  const contentType = (await getConfig(env, 'VOICEMAIL_GREETING_AUDIO_TYPE')) || 'audio/wav';

  try {
    const bytes = base64ToUint8Array(base64Audio);
    return new Response(bytes, {
      status: 200,
      headers: getCorsHeaders(request, env, {
        'Content-Type': contentType,
        'Content-Length': String(bytes.byteLength),
        'Cache-Control': 'no-cache',
      }),
    });
  } catch (err) {
    return new Response(`Invalid greeting audio data: ${err.message}`, {
      status: 500,
      headers: getCorsHeaders(request, env, { 'Content-Type': 'text/plain' }),
    });
  }
}

export async function onRequestOptions(context = {}) {
  return handleOptionsCors(context?.request, context?.env);
}
