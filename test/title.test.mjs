// The Matineo title page: it names the title from the link itself, opens
// Matineo and reads nothing else. Offline: fetch is stubbed to fail the test if
// the page ever calls out. Run with `npm test`.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { onRequestGet } from '../functions/t/[kind]/[slug].js';
import { titleOf } from '../config/title-links.js';

async function get(path) {
  const url = new URL(`https://invite.zovia.studio${path}`);
  const [, , kind, slug] = url.pathname.split('/');
  const realFetch = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = async () => {
    fetched += 1;
    throw new Error('the title page must not fetch');
  };
  try {
    const response = await onRequestGet({
      request: new Request(url),
      params: { kind: decodeURIComponent(kind), slug: decodeURIComponent(slug) },
    });
    return { status: response.status, response, html: await response.text(), fetched };
  } finally {
    globalThis.fetch = realFetch;
  }
}

test('a film link names the film and opens Matineo', async () => {
  const { status, response, html, fetched } = await get('/t/movie/603-the-apartment-1960?app=matineo');
  assert.equal(status, 200);
  assert.equal(fetched, 0);
  assert.match(html, /<h1>The Apartment \(1960\)<\/h1>/);
  assert.match(html, /Open it in Matineo/);
  assert.match(html, /<a class="primary-button" href="zovia-matineo:\/\/t\/movie\/603">Open in Matineo<\/a>/);
  assert.equal(response.headers.get('Content-Type'), 'text/html; charset=utf-8');
  assert.equal(response.headers.get('Set-Cookie'), null);
});

test('the page is not indexed and sends no referrer, on a page and on a refusal', async () => {
  const ok = await get('/t/movie/1-call-this-number-to-claim-your-prize');
  const refused = await get('/t/person/1-x');
  assert.equal(ok.status, 200);
  assert.equal(refused.status, 404);
  for (const { response } of [ok, refused]) {
    assert.equal(response.headers.get('X-Robots-Tag'), 'noindex, nofollow');
    assert.equal(response.headers.get('Referrer-Policy'), 'no-referrer');
    assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.equal(response.headers.get('Content-Type'), 'text/html; charset=utf-8');
  }
  assert.match(ok.html, /<meta name="robots" content="noindex">/);
});

test('a show link with no name says a show', async () => {
  const { status, html } = await get('/t/tv/1399');
  assert.equal(status, 200);
  assert.match(html, /<h1>A show on Matineo<\/h1>/);
  assert.match(html, /href="zovia-matineo:\/\/t\/tv\/1399"/);
});

test('a film link with no name says a film', async () => {
  const { html } = await get('/t/movie/603');
  assert.match(html, /<h1>A film on Matineo<\/h1>/);
});

test('a year alone is not a name', async () => {
  const { html } = await get('/t/movie/603-1960');
  assert.match(html, /<h1>A film on Matineo<\/h1>/);
});

test('a name with no year has no brackets', async () => {
  const { html } = await get('/t/tv/1399-game-of-thrones');
  assert.match(html, /<h1>Game Of Thrones<\/h1>/);
});

test('the app value does not change the page, and a missing one still works', async () => {
  const base = (await get('/t/movie/603-the-apartment-1960')).html;
  for (const q of ['?app=zistil', '?app=constructor', '?app=%3Cscript%3E', '?app=']) {
    const { status, html } = await get(`/t/movie/603-the-apartment-1960${q}`);
    assert.equal(status, 200, q);
    assert.equal(html, base, q);
  }
});

test('nothing else in the query reaches the page', async () => {
  const { html } = await get('/t/movie/603-the-apartment-1960?app=matineo&x=<script>alert(1)</script>&household=H1');
  assert.doesNotMatch(html, /alert\(1\)|household|H1/);
});

test('the page runs no script, loads nothing remote and tracks nothing', async () => {
  const { html } = await get('/t/movie/603-the-apartment-1960?app=matineo');
  assert.doesNotMatch(html, /<script|\son[a-z]+\s*=|<iframe|<form|fetch\(|analytics|gtag|pixel/i);
  assert.doesNotMatch(html, /(?:src|href)="https?:\/\/(?!apps\.apple|play\.google)/);
});

test('Matineo is coming soon while it has no store listing', async () => {
  const { html } = await get('/t/movie/603-the-apartment-1960?app=matineo');
  assert.match(html, /Matineo is coming soon\./);
  assert.doesNotMatch(html, /apps\.apple|play\.google|class="store-button"/);
});

test('hostile or malformed links are refused with the error page', async () => {
  const bad = [
    ['movie', '<script>alert(1)</script>'],
    ['movie', '%3Cscript%3E'],
    ['movie', `603-${'a'.repeat(200)}`],
    ['movie', '603-..-x'],
    ['movie', 'abc'],
    ['movie', ''],
    ['movie', '603-'],
    ['movie', '603--x'],
    ['movie', '603-The-Apartment'],
    ['movie', '1234567890-x'],
    ['movie', `603-${Array.from({ length: 61 }, () => 'a').join('-')}`],
    ['person', '603-someone'],
    ['__proto__', '603-x'],
    ['', '603-x'],
  ];
  for (const [kind, slug] of bad) {
    const response = await onRequestGet({
      request: new Request('https://invite.zovia.studio/t/x/y'),
      params: { kind, slug },
    });
    const html = await response.text();
    assert.equal(response.status, 404, `${kind}/${slug}`);
    assert.match(html, /Invalid Link/);
    assert.doesNotMatch(html, /<script>alert|Open in Matineo/);
  }
});

test('a slug of exactly 120 characters still renders, one more does not', async () => {
  const slug = `603-${'a'.repeat(116)}`;
  assert.equal(slug.length, 120);
  assert.equal((await get(`/t/movie/${slug}`)).status, 200);
  assert.equal((await get(`/t/movie/${slug}a`)).status, 404);
});

test('titleOf names only from the link', () => {
  assert.deepEqual(titleOf('movie', '603-the-apartment-1960'), {
    kind: 'movie',
    id: '603',
    name: 'The Apartment',
    year: '1960',
  });
  assert.deepEqual(titleOf('tv', '1399'), { kind: 'tv', id: '1399', name: null, year: null });
  assert.equal(titleOf('movie', 42), null);
});

test('the Universal Link file: Matineo claims /t/* with app=matineo and nobody else does', () => {
  const aasa = JSON.parse(
    fs.readFileSync(new URL('../public/.well-known/apple-app-site-association', import.meta.url), 'utf8'),
  );
  const claims = aasa.applinks.details.filter((d) =>
    d.components.some((c) => typeof c['/'] === 'string' && c['/'].startsWith('/t/')),
  );
  assert.equal(claims.length, 1);
  assert.deepEqual(claims[0].appIDs, ['RX8B46BS6H.studio.zovia.matineo']);
  const component = claims[0].components.find((c) => c['/'] === '/t/*');
  assert.deepEqual(component['?'], { app: 'matineo' });
  assert.notEqual(component.exclude, true);
});
