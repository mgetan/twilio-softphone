// Cloudflare Workers entrypoint with Static Assets
// Dispatches /api/* requests to existing functions/api/* handlers and serves frontend assets via env.ASSETS.

import * as callStatus from '../functions/api/call-status.js';
import * as calls from '../functions/api/calls.js';
import * as configCheck from '../functions/api/config-check.js';
import * as greetingAudio from '../functions/api/greeting-audio.js';
import * as login from '../functions/api/login.js';
import * as logout from '../functions/api/logout.js';
import * as recordingAudio from '../functions/api/recording-audio.js';
import * as recordings from '../functions/api/recordings.js';
import * as settings from '../functions/api/settings.js';
import * as setup from '../functions/api/setup.js';
import * as token from '../functions/api/token.js';
import * as voice from '../functions/api/voice.js';
import * as voicemail from '../functions/api/voicemail.js';
import * as voicemailStatus from '../functions/api/voicemail-status.js';

const API_ROUTES = {
  '/api/call-status': callStatus,
  '/api/calls': calls,
  '/api/config-check': configCheck,
  '/api/greeting-audio': greetingAudio,
  '/api/login': login,
  '/api/logout': logout,
  '/api/recording-audio': recordingAudio,
  '/api/recordings': recordings,
  '/api/settings': settings,
  '/api/setup': setup,
  '/api/token': token,
  '/api/voice': voice,
  '/api/voicemail': voicemail,
  '/api/voicemail-status': voicemailStatus,
};

const METHOD_TO_HANDLER = {
  GET: 'onRequestGet',
  HEAD: 'onRequestGet',
  POST: 'onRequestPost',
  DELETE: 'onRequestDelete',
  OPTIONS: 'onRequestOptions',
};

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const pathname = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;

    if (pathname.startsWith('/api/')) {
      const routeModule = API_ROUTES[pathname];
      if (!routeModule) {
        return new Response(JSON.stringify({ error: 'Not Found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const method = request.method.toUpperCase();
      const handlerName = METHOD_TO_HANDLER[method];
      const handler = handlerName ? routeModule[handlerName] : null;

      if (typeof handler !== 'function') {
        return new Response(JSON.stringify({ error: 'Method Not Allowed' }), {
          status: 405,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const context = {
        request,
        env,
        waitUntil: (promise) => ctx?.waitUntil?.(promise),
      };

      const response = await handler(context);
      if (method === 'HEAD' && response) {
        return new Response(null, {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers,
        });
      }
      return response;
    }

    if (env?.ASSETS && typeof env.ASSETS.fetch === 'function') {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not Found', { status: 404 });
  },
};
