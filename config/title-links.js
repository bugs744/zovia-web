// Validation and naming for Matineo title links: /t/<kind>/<id>-<slug>.
// Shared by the Pages Function (functions/t/[kind]/[slug].js) and the Express
// twin in server.js. The link carries only public facts: a TMDB id and a slug of
// the name and year. Nothing about a household, a sender or an account.

const KINDS = new Set(['movie', 'tv']);
const SLUG = /^(\d{1,9})(?:-([a-z0-9]+(?:-[a-z0-9]+){0,59}))?$/;

/** `{ kind, id, name }` from `/t/<kind>/<id>-<slug>`, or null. The name is the slug's words, for the page only. */
function titleOf(kind, slug) {
  if (!KINDS.has(kind) || typeof slug !== 'string' || slug.length > 120) return null;
  const m = SLUG.exec(slug);
  if (!m) return null;
  const words = (m[2] || '').split('-').filter(Boolean);
  const year = words.length && /^(19|20)\d\d$/.test(words[words.length - 1]) ? words.pop() : null;
  const name = words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  return { kind, id: m[1], name: name || null, year };
}

module.exports = { titleOf };
