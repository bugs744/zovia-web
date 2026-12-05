// Cloudflare Pages Function: renders the invite landing page.
// Route: GET /join/:token?app=<appId>
//
// The page reads nothing about the household, so nobody holding or guessing a
// code learns anything from the web. It shows the code, a button that opens the
// app, and where to get the app. The app checks the code when it joins.
// ZUserGroup is closed to this key on purpose: do not read it here.
//
// Data flow per request:
//   1. detectAppId(...) picks which Zovia app the invite is for
//   2. Look up ZoviaAppVersions for that app: brand color, store URLs and
//      display name (DB is the source of truth for these)
//   3. Merge with app-configs.js platform wiring (URL scheme, Android
//      package name; not in the DB)
//   4. Render the precompiled join-space template
//
// Templates are precompiled at build time: see scripts/build-templates.js.
// This file uses native fetch (no axios) since Cloudflare Workers run V8
// isolates, not Node.

import { renderJoinSpace, renderError } from '../_templates.js';
import { getAppConfigForSpace, detectAppId } from '../../config/app-configs.js';

const PARSE_APP_ID = 'PT5etrzSWIMulTzgbT7jmL7nkt6sa4tdeXgkHJQZ';
const PARSE_REST_KEY = '1NZ4ZGOHphuZxRiC1h48XblSv9I7X7VgWhiky0lO';
const PARSE_SERVER_URL = 'https://parseapi.back4app.com';

const PARSE_HEADERS = {
  'X-Parse-Application-Id': PARSE_APP_ID,
  'X-Parse-REST-API-Key': PARSE_REST_KEY,
  'Content-Type': 'application/json',
};

const escapeHtml = (value) => {
  if (value == null) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

function htmlResponse(body, status = 200) {
  return new Response(body, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

function errorPage(status, title, message) {
  return htmlResponse(renderError({ title, message }, escapeHtml), status);
}

async function fetchParse(path, params) {
  const url = new URL(`${PARSE_SERVER_URL}${path}`);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  // Cache Parse lookups at the edge — app metadata changes rarely.
  const res = await fetch(url.toString(), {
    headers: PARSE_HEADERS,
    cf: { cacheTtl: 60, cacheEverything: true },
  });
  if (!res.ok) throw new Error(`Parse ${res.status}`);
  return res.json();
}

// Only letters and digits reach the page, at a code's length.
const CODE_SHAPE = /^[A-Za-z0-9]{4,12}$/;

// { row, failed }: no row and a failed read differ, because only the first
// means the app has no store listing.
async function lookupAppVersion(appId) {
  try {
    const body = await fetchParse('/classes/ZoviaAppVersions', {
      where: JSON.stringify({ appName: appId }),
      limit: '1',
    });
    return { row: body.results?.[0] || null, failed: false };
  } catch {
    return { row: null, failed: true };
  }
}

export async function onRequestGet(context) {
  const { request, params } = context;
  const { token } = params;

  if (!CODE_SHAPE.test(token)) {
    return errorPage(404, 'Invalid Invite', 'This invite link is not complete.');
  }

  const appId = detectAppId({
    explicitAppId: new URL(request.url).searchParams.get('app'),
    userAgent: request.headers.get('User-Agent'),
    referer: request.headers.get('Referer'),
    defaultAppId: 'zistil',
  });
  const platform = getAppConfigForSpace(appId);
  const { row, failed } = await lookupAppVersion(appId);

  return htmlResponse(
    renderJoinSpace(
      {
        spaceName: platform.inviteTitle || 'A shared space',
        inviteToken: token.toUpperCase(),
        appId,
        appDisplayName: row?.appDisplayName || platform.displayName || 'Zovia',
        // DB wins for display, branding and store URLs; code owns wiring.
        appConfig: {
          scheme: platform.scheme,
          androidPackage: platform.androidPackage,
          iosUrl: row?.storeUrliOS || '',
          androidUrl: row?.storeUrlAndroid || '',
          primaryColor: row?.primaryColor || platform.primaryColor || '#3498DB',
          storesUnknown: failed,
        },
      },
      escapeHtml,
    ),
  );
}
