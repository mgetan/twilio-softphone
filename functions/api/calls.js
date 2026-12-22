// Cloudflare Pages Function: GET /api/calls
// Fetches and normalizes call history from Twilio Calls REST API (avoiding duplicate legs)

import {
  isAuthorized,
  getCorsHeaders,
  handleOptionsCors,
} from './_auth.js';
import { getConfig } from './_config.js';

const MISSED_STATUSES = new Set(['no-answer', 'busy', 'canceled', 'failed']);

export function normalizeTwilioCalls(rawCalls) {
  if (!Array.isArray(rawCalls)) return [];

  // 1. Group child legs by parent_call_sid
  const childrenByParent = new Map();
  for (const c of rawCalls) {
    if (c.parent_call_sid) {
      if (!childrenByParent.has(c.parent_call_sid)) {
        childrenByParent.set(c.parent_call_sid, []);
      }
      childrenByParent.get(c.parent_call_sid).push(c);
    }
  }

  const normalized = [];

  for (const c of rawCalls) {
    const direction = (c.direction || '').toLowerCase();
    const from = c.from || '';
    const to = c.to || '';

    // Ignore parent WebRTC legs initiated by client (e.g. from: 'client:agent-1')
    // and internal client-to-client calls
    if (from.startsWith('client:')) {
      continue;
    }

    if (direction === 'inbound' && from) {
      const children = childrenByParent.get(c.sid) || [];
      const clientChildren = children.filter((ch) => (ch.to || '').startsWith('client:'));

      let status = c.status || 'completed';
      if (
        (clientChildren.length > 0 &&
          clientChildren.every((ch) => MISSED_STATUSES.has((ch.status || '').toLowerCase()))) ||
        MISSED_STATUSES.has(status.toLowerCase())
      ) {
        status = 'missed';
      }

      normalized.push({
        id: c.sid,
        sid: c.sid,
        direction: 'inbound',
        from,
        to,
        duration: Number(c.duration || 0),
        status,
        timestamp: c.start_time || c.date_created,
        source: 'twilio',
      });
    } else if (
      (direction === 'outbound-dial' || direction === 'outbound-api') &&
      to &&
      !to.startsWith('client:')
    ) {
      normalized.push({
        id: c.sid,
        sid: c.sid,
        direction: 'outbound',
        from,
        to,
        duration: Number(c.duration || 0),
        status: c.status || 'completed',
        timestamp: c.start_time || c.date_created,
        source: 'twilio',
      });
    }
  }

  // Sort newest first
  normalized.sort((a, b) => {
    const timeA = a.timestamp ? new Date(a.timestamp).getTime() : 0;
    const timeB = b.timestamp ? new Date(b.timestamp).getTime() : 0;
    return timeB - timeA;
  });

  return normalized;
}

export async function onRequestGet(context) {
  const env = context.env;
  const request = context.request;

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

  // 2. Validate Twilio credentials
  const accountSid = await getConfig(env, 'TWILIO_ACCOUNT_SID');
  const apiKey = (await getConfig(env, 'TWILIO_API_KEY')) || accountSid;
  const apiSecret = (await getConfig(env, 'TWILIO_API_SECRET')) || (await getConfig(env, 'TWILIO_AUTH_TOKEN'));

  if (!accountSid || !apiKey || !apiSecret) {
    return new Response(
      JSON.stringify({
        error: 'Twilio credentials not configured in Cloudflare environment variables',
        calls: [],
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
    const url = new URL(request.url);
    const pageSizeParam = parseInt(url.searchParams.get('pageSize'), 10);
    const pageSize = Math.min(Math.max(isNaN(pageSizeParam) ? 20 : pageSizeParam, 1), 50);

    const rawPageToken = url.searchParams.get('pageToken') || '';
    let pageToken = '';
    if (rawPageToken) {
      if (!/^[a-zA-Z0-9_.:+~-]+$/.test(rawPageToken)) {
        return new Response(
          JSON.stringify({ error: 'Invalid pageToken parameter format' }),
          {
            status: 400,
            headers: getCorsHeaders(request, env, {
              'Content-Type': 'application/json',
            }),
          }
        );
      }
      pageToken = rawPageToken;
    }

    let twilioUrl = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Calls.json?PageSize=${pageSize}`;
    if (pageToken) {
      twilioUrl += `&PageToken=${encodeURIComponent(pageToken)}`;
    }

    const basicAuth = btoa(`${apiKey}:${apiSecret}`);

    const res = await fetch(twilioUrl, {
      headers: {
        'Authorization': `Basic ${basicAuth}`,
      },
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      console.error('[Calls API Error]:', res.status, errData);
      return new Response(
        JSON.stringify({
          error: errData.message || 'Failed to fetch calls from Twilio',
          calls: [],
          nextPageToken: null,
          hasMore: false,
        }),
        {
          status: res.status,
          headers: getCorsHeaders(request, env, {
            'Content-Type': 'application/json',
          }),
        }
      );
    }

    const data = await res.json();
    const calls = normalizeTwilioCalls(data.calls || []);

    let nextPageToken = null;
    if (data.next_page_uri) {
      try {
        const nextUrl = new URL(data.next_page_uri, 'https://api.twilio.com');
        nextPageToken = nextUrl.searchParams.get('PageToken') || null;
      } catch (_) {}
    }

    return new Response(
      JSON.stringify({
        calls,
        nextPageToken,
        hasMore: Boolean(nextPageToken),
      }),
      {
        headers: getCorsHeaders(request, env, {
          'Content-Type': 'application/json',
        }),
      }
    );
  } catch (err) {
    console.error('[Calls Exception]:', err);
    return new Response(
      JSON.stringify({ error: err.message, calls: [], nextPageToken: null, hasMore: false }),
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
