// Cloudflare Pages Function: GET /api/recordings & DELETE /api/recordings
// Fetches list of voicemails / recordings from Twilio REST API with pagination and deletion support

import {
  isAuthorized,
  getCorsHeaders,
  handleOptionsCors,
} from './_auth.js';
import { getConfig } from './_config.js';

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
        recordings: [],
        nextPageToken: null,
        hasMore: false,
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

    let twilioRecUrl = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Recordings.json?PageSize=${pageSize}`;
    if (pageToken) {
      twilioRecUrl += `&PageToken=${encodeURIComponent(pageToken)}`;
    }

    const twilioCallsUrl = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Calls.json?PageSize=50`;
    const basicAuth = btoa(`${apiKey}:${apiSecret}`);

    // Fetch recordings and calls in parallel to resolve caller ID metadata
    const [recRes, callsRes] = await Promise.all([
      fetch(twilioRecUrl, {
        headers: {
          'Authorization': `Basic ${basicAuth}`,
        },
      }),
      fetch(twilioCallsUrl, {
        headers: {
          'Authorization': `Basic ${basicAuth}`,
        },
      }).catch(() => null),
    ]);

    if (!recRes.ok) {
      const errData = await recRes.json().catch(() => ({}));
      console.error('[Recordings API Error]:', recRes.status, errData);
      return new Response(
        JSON.stringify({
          error: errData.message || 'Failed to fetch recordings from Twilio',
          recordings: [],
          nextPageToken: null,
          hasMore: false,
        }),
        {
          status: recRes.status,
          headers: getCorsHeaders(request, env, {
            'Content-Type': 'application/json',
          }),
        }
      );
    }

    const data = await recRes.json();
    const callsData = callsRes && callsRes.ok ? await callsRes.json().catch(() => ({})) : {};
    const callsMap = new Map();
    for (const c of (callsData.calls || [])) {
      if (c.sid) {
        callsMap.set(c.sid, { from: c.from, to: c.to });
      }
    }

    const rawList = data.recordings || [];

    const recordings = rawList.map((r) => {
      const callInfo = callsMap.get(r.call_sid) || {};
      return {
        sid: r.sid,
        dateCreated: r.date_created,
        duration: parseInt(r.duration, 10) || 0,
        callSid: r.call_sid,
        from: callInfo.from || null,
        to: callInfo.to || null,
        audioUrl: `/api/recording-audio?sid=${r.sid}`,
      };
    });

    let nextPageToken = null;
    if (data.next_page_uri) {
      try {
        const nextUrl = new URL(data.next_page_uri, 'https://api.twilio.com');
        nextPageToken = nextUrl.searchParams.get('PageToken') || null;
      } catch (_) {}
    }

    return new Response(
      JSON.stringify({
        recordings,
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
    console.error('[Recordings Exception]:', err);
    return new Response(
      JSON.stringify({ error: err.message, recordings: [], nextPageToken: null, hasMore: false }),
      {
        status: 500,
        headers: getCorsHeaders(request, env, {
          'Content-Type': 'application/json',
        }),
      }
    );
  }
}

export async function onRequestDelete(context) {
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
    const sid = url.searchParams.get('sid') || '';

    // Validate recording SID format (Twilio SID starts with RE followed by 32 hex chars)
    if (!/^RE[0-9a-fA-F]{32}$/.test(sid)) {
      return new Response(
        JSON.stringify({ error: 'Invalid or missing recording SID parameter' }),
        {
          status: 400,
          headers: getCorsHeaders(request, env, {
            'Content-Type': 'application/json',
          }),
        }
      );
    }

    const twilioDeleteUrl = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Recordings/${sid}.json`;
    const basicAuth = btoa(`${apiKey}:${apiSecret}`);

    const res = await fetch(twilioDeleteUrl, {
      method: 'DELETE',
      headers: {
        'Authorization': `Basic ${basicAuth}`,
      },
    });

    if (res.status === 204 || res.ok) {
      return new Response(
        JSON.stringify({ ok: true, deletedSid: sid }),
        {
          status: 200,
          headers: getCorsHeaders(request, env, {
            'Content-Type': 'application/json',
          }),
        }
      );
    }

    const errData = await res.json().catch(() => ({}));
    return new Response(
      JSON.stringify({
        error: errData.message || 'Failed to delete recording from Twilio',
      }),
      {
        status: res.status,
        headers: getCorsHeaders(request, env, {
          'Content-Type': 'application/json',
        }),
      }
    );
  } catch (err) {
    console.error('[Delete Recording Exception]:', err);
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
