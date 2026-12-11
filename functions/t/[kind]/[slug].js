// Cloudflare Pages Function: renders the Matineo title page.
// Route: GET /t/:kind/:slug?app=matineo   (slug is <tmdb id>-<name words>-<year>)
//
// The page reads nothing from the request except the path (a public TMDB id and
// a slug of the name) and the `app` value, which does not change the page: it is
// always Matineo's. No lookup, no fetch, no cookie, no script, no analytics. It
// names the title, offers a button that opens Matineo, and says where to get the
// app (or that it is coming soon). Every value goes through the template's
// escaping.
//
// Templates are precompiled at build time: see scripts/build-templates.js.

import { renderTitle, renderError } from '../../_templates.js';
import { getAppConfig } from '../../../config/app-configs.js';
import { titleOf } from '../../../config/title-links.js';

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
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      // The heading is words a sender chose in the link: keep it out of search
      // results, and send no referrer from the page.
      'X-Robots-Tag': 'noindex, nofollow',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function errorPage(status, title, message) {
  return htmlResponse(renderError({ title, message }, escapeHtml), status);
}

export async function onRequestGet(context) {
  const { params } = context;
  const title = titleOf(params.kind, params.slug);

  if (!title) {
    return errorPage(404, 'Invalid Link', 'This title link is not complete.');
  }

  const platform = getAppConfig('matineo');
  const noun = title.kind === 'tv' ? 'show' : 'film';

  return htmlResponse(
    renderTitle(
      {
        heading: title.name
          ? `${title.name}${title.year ? ` (${title.year})` : ''}`
          : `A ${noun} on ${platform.displayName}`,
        appDisplayName: platform.displayName,
        deepLink: `${platform.scheme}://t/${title.kind}/${title.id}`,
        iosUrl: platform.appStoreUrl || '',
        androidUrl: platform.playStoreUrl || '',
        primaryColor: platform.primaryColor,
      },
      escapeHtml,
    ),
  );
}
