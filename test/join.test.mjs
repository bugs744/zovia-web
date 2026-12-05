// The invite page: it shows the code, opens the right app and reads nothing
// about the household. Offline: fetch is stubbed. Run with `npm test`.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

import { onRequestGet } from '../functions/join/[token].js';

const store = (id) => ({
  ios: `https://apps.apple.com/app/${id}`,
  android: `https://play.google.com/store/apps/details?id=${id}`,
});

// appName -> [package, display name, has a ZoviaAppVersions row, is in stores]
const APPS = {
  zistil: ['studio.zovia.zentry.android', 'Zistil', true, true],
  zots: ['studio.zovia.zots', 'Zots', true, true],
  zyve: ['studio.zovia.zyve', 'Zyve', true, true],
  zupply: ['studio.zovia.zupply', 'Zupply', true, true],
  zynq: ['studio.zovia.zynq', 'Zynq', true, false],
  zarden: ['studio.zovia.zarden', 'Zarden', true, true],
  stamps: ['studio.zovia.stamps', 'Stamps', false, false],
  comingup: ['studio.zovia.comingup', 'Coming Up', true, false],
  matineo: ['studio.zovia.matineo', 'Matineo', false, false],
};

function rowFor(appName) {
  const [, displayName, hasRow, inStores] = APPS[appName] || [];
  if (!hasRow) return null;
  return {
    appName,
    appDisplayName: displayName,
    primaryColor: '#123456',
    storeUrliOS: inStores ? store(appName).ios : '',
    storeUrlAndroid: inStores ? store(appName).android : '',
  };
}

async function get(path, { userAgent, parse = 'ok' } = {}) {
  const url = new URL(`https://invite.zovia.studio${path}`);
  const token = decodeURIComponent(url.pathname.split('/')[2]);
  const reads = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const target = new URL(input);
    reads.push(target.pathname);
    if (parse === 'down') return new Response('{}', { status: 503 });
    if (target.pathname !== '/classes/ZoviaAppVersions') {
      return new Response('{"code":119,"error":"Permission denied"}', { status: 400 });
    }
    const row = rowFor(JSON.parse(target.searchParams.get('where')).appName);
    return Response.json({ results: row ? [row] : [] });
  };
  try {
    const headers = userAgent ? { 'User-Agent': userAgent } : {};
    const response = await onRequestGet({
      request: new Request(url, { headers }),
      params: { token },
    });
    return { status: response.status, html: await response.text(), reads };
  } finally {
    globalThis.fetch = realFetch;
  }
}

// Runs the page's own script as a phone or computer would, then taps the button.
function tap(html, userAgent) {
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const location = { href: 'https://invite.zovia.studio/join/AB12CD' };
  const toast = { textContent: '', classList: { add() {}, remove() {} } };
  const element = () => ({ style: {}, classList: { add() {}, remove() {} } });
  const context = vm.createContext({
    window: { location, addEventListener() {} },
    navigator: { userAgent },
    document: {
      getElementById: (id) => (id === 'successToast' ? toast : element()),
      querySelector: element,
      createElement: element,
      addEventListener() {},
      body: { appendChild() {}, removeChild() {} },
    },
    setTimeout: (fn) => fn(),
    encodeURIComponent,
    Date,
  });
  vm.runInContext(`${script}\nhandleJoinSpace();`, context);
  return { href: location.href, toast: toast.textContent };
}

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)';
const ANDROID = 'Mozilla/5.0 (Linux; Android 16)';

for (const [appName, [androidPackage, displayName, , inStores]] of Object.entries(APPS)) {
  test(`${appName}: renders its own page without reading the household`, async () => {
    const { status, html, reads } = await get(`/join/ab12cd?app=${appName}`);

    assert.equal(status, 200);
    assert.deepEqual(reads, ['/classes/ZoviaAppVersions']);
    assert.match(html, /id="inviteCode">AB12CD</);
    assert.match(html, new RegExp(`Open in ${displayName}`));
    assert.doesNotMatch(html, /Admin approval|Private Space|Public Space|member/i);

    assert.equal(tap(html, IPHONE).href, `zovia-${appName}://join/AB12CD`);
    assert.ok(
      tap(html, ANDROID).href.startsWith(
        `intent://join/AB12CD#Intent;scheme=zovia-${appName};package=${androidPackage};`,
      ),
    );

    // Only this app's store pages, never another app's.
    const links = [...html.matchAll(/https:\/\/(?:apps\.apple|play\.google)[^"']*/g)].map((m) => m[0]);
    if (inStores) {
      assert.deepEqual(links.sort(), [store(appName).ios, store(appName).android].sort());
      assert.doesNotMatch(html, /coming soon/i);
    } else {
      assert.deepEqual(links, []);
      assert.match(html, /coming soon to the App Store and Google Play/);
    }
  });
}

test('a link with no app opens Zistil, as before', async () => {
  const { status, html, reads } = await get('/join/AB12CD');
  assert.equal(status, 200);
  assert.match(html, /Open in Zistil/);
  assert.deepEqual(reads, ['/classes/ZoviaAppVersions']);
});

test('the app is picked from the user agent when the link names none', async () => {
  const { html } = await get('/join/AB12CD', { userAgent: 'Zupply/2.0 CFNetwork' });
  assert.match(html, /Open in Zupply/);
});

test('an app name in any case is accepted', async () => {
  const { html } = await get('/join/AB12CD?app=Matineo');
  assert.match(html, /Open in Matineo/);
});

test('a computer is told to use a phone and goes nowhere', async () => {
  const { html } = await get('/join/AB12CD?app=zupply');
  const result = tap(html, 'Mozilla/5.0 (Macintosh)');
  assert.equal(result.href, 'https://invite.zovia.studio/join/AB12CD');
  assert.match(result.toast, /mobile device/);
});

test('a code that is not a code is refused before anything is read', async () => {
  for (const bad of ['ab', 'ABCDEFGHIJKLM', '%22%3Balert(1)%2F%2F', '%7B%22%24ne%22%3Anull%7D']) {
    const { status, html, reads } = await get(`/join/${bad}?app=zupply`);
    assert.equal(status, 404, bad);
    assert.deepEqual(reads, [], bad);
    assert.doesNotMatch(html, /alert\(1\)/);
  }
});

test('when the store lookup fails the page still works and claims nothing about stores', async () => {
  const { status, html } = await get('/join/AB12CD?app=zupply', { parse: 'down' });
  assert.equal(status, 200);
  assert.match(html, /id="inviteCode">AB12CD</);
  assert.doesNotMatch(html, /coming soon|yet\?|apps\.apple|play\.google/i);
  assert.equal(tap(html, IPHONE).href, 'zovia-zupply://join/AB12CD');
});

async function getWith(path, { headers = {}, row = null } = {}) {
  const url = new URL(`https://invite.zovia.studio${path}`);
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ results: row ? [row] : [] });
  try {
    const response = await onRequestGet({
      request: new Request(url, { headers }),
      params: { token: decodeURIComponent(url.pathname.split('/')[2]) },
    });
    return { status: response.status, html: await response.text() };
  } finally {
    globalThis.fetch = realFetch;
  }
}

test('hostile ZoviaAppVersions values, User-Agent and Referer cannot add markup or script', async () => {
  const { status, html } = await getWith('/join/AB12CD?app=zupply', {
    headers: { 'User-Agent': '"><script>ua()</script>', Referer: '"><script>ref()</script>' },
    row: {
      appDisplayName: 'X</title><script>name()</script>',
      primaryColor: 'red;}</style><script>css()</script>',
      storeUrliOS: 'https://apps.apple.com/app/x" onclick="ios()',
      storeUrlAndroid: "https://play.google.com/x' onclick='and()",
    },
  });
  assert.equal(status, 200);
  assert.equal((html.match(/<script>/g) || []).length, 1, 'only the page script');
  assert.equal((html.match(/<\/style>/g) || []).length, 2, 'only the two page style blocks close');
  assert.doesNotMatch(html, /onclick="ios|onclick='and|<\/title><script/);
});

test('an app name that is an Object prototype key falls back to Zistil', async () => {
  for (const app of ['constructor', '__proto__', 'hasOwnProperty', 'valueOf']) {
    const { html } = await getWith(`/join/AB12CD?app=${app}`);
    assert.match(html, /scheme: "zovia-zistil"/, app);
  }
});
