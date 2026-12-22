// Cloudflare Pages Function: POST /api/logout
// Clears signed HttpOnly session cookie and returns CORS headers

import { getCorsHeaders, handleOptionsCors } from './_auth.js';

export async function onRequestPost(context) {
  const env = context.env;
  const request = context.request;

  const isSecure =
    request.url.startsWith('https:') ||
    request.headers.get('x-forwarded-proto') === 'https';

  const clearCookieHeader = `softphone_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${
    isSecure ? '; Secure' : ''
  }`;

  const headers = getCorsHeaders(request, env, {
    'Content-Type': 'application/json',
    'Set-Cookie': clearCookieHeader,
  });

  return new Response(
    JSON.stringify({
      ok: true,
      loggedOut: true,
    }),
    {
      status: 200,
      headers,
    }
  );
}

export async function onRequestOptions(context = {}) {
  return handleOptionsCors(context?.request, context?.env);
}
