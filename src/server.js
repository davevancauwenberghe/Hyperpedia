const http = require('node:http');
const { isoDate: toIsoDate, sitemapDocuments } = require('./seo');
const { version: APP_VERSION } = require('../package.json');
const { icon } = require('./icons');
const { escapeHtml, previewText } = require('./html');
const { layout } = require('./layout');
const { getSiteUrl, redirectToCanonicalOrigin } = require('./origin');
const { send, redirect } = require('./http');
const { securityHeaders } = require('./security');
const { serveAsset, assetUrl } = require('./assets');
const { createAdminRoutes } = require('./admin-routes');
const {
  adminReplyForm,
  formatNumber,
  postRevision,
  formDraft,
  unsavedPage,
} = require('./admin-ui');
const { createReadTracking } = require('./read-tracking');
const {
  createRecognitions,
  recognitionText,
  recognitionLabel,
  numberFormat,
} = require('./recognitions');
const { attributionPath, authorData, replyKey, replyAnchor, replyHref } = require('./reading');
const readingUi = require('./reading-ui');
const { privacyPage } = require('./privacy');
const { robotsText, llmsText } = require('./discovery');
const { createReadingPages, availablePaths } = require('./reading-pages');
const { createAuth } = require('./auth');
const { createLoginBodyReader, readForm } = require('./forms');
const { searchPosts, storiesOfTheDay, pageSize, archiveIndex, isNewStory } = require('./archive');
const store = require('./store');
const { allPosts, getPost, flushReadMetrics, startReadMetricsFlusher, stopReadMetricsFlusher } =
  store;
const auth = createAuth();
const readLoginBody = createLoginBodyReader();
const POSTS_PER_PAGE = 18;

function toSeoDescription(value, fallback) {
  const compact = String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
  return compact ? previewText(compact, 155) : fallback;
}
// A short story says what the page is, so search results show more than a fragment.
function storyDescription(post) {
  const description = toSeoDescription(post.body, post.title);
  if (description.length >= 100) return description;
  const replies = (post.replies || []).length;
  return `${description} Lees de ervaring${replies ? ` en ${replies} ${replies === 1 ? 'reactie' : 'reacties'}` : ''} op Hyperpedia.`;
}
function renderStoriesOfTheDay(posts) {
  if (!posts.length) return '';
  const slides = posts
    .map(
      (post, index) =>
        `<div class="daily-story-slide${index === 0 ? ' is-active' : ''}" id="daily-story-${index + 1}" role="group" aria-roledescription="slide" aria-label="Verhaal ${index + 1} van ${posts.length}"${index === 0 ? '' : ' hidden aria-hidden="true"'}>${postCard(post)}</div>`,
    )
    .join('');
  const dots = posts
    .map(
      (_, index) =>
        `<button type="button" class="daily-story-dot${index === 0 ? ' is-active' : ''}" aria-label="Toon verhaal ${index + 1}" aria-controls="daily-story-${index + 1}"${index === 0 ? ' aria-current="true"' : ''}></button>`,
    )
    .join('');
  if (posts.length === 1)
    return `<div class="daily-story-frame"><div class="daily-story-track">${slides}</div></div>`;
  return `<div class="daily-story-frame" data-daily-stories><div class="daily-story-track" aria-live="polite">${slides}</div><div class="daily-story-controls" hidden><button type="button" class="daily-story-arrow" data-daily-prev aria-label="Vorig verhaal">${icon('left')}</button><div class="daily-story-dots" role="group" aria-label="Verhalen van de dag">${dots}</div><button type="button" class="daily-story-arrow" data-daily-next aria-label="Volgend verhaal">${icon('right')}</button></div></div>`;
}
function homepageStructuredData(posts, req) {
  const siteUrl = getSiteUrl(req);
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'Hyperpedia',
    url: siteUrl,
    description:
      'Een rustige encyclopedie met herkenbare forumverhalen over lichamelijke stresssignalen.',
    mainEntity: {
      '@type': 'ItemList',
      name: 'Verhalen uit het Hyperpedia-archief',
      itemListElement: posts.map((post, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: post.title,
        url: new URL(`/posts/${encodeURIComponent(post.id)}`, siteUrl).href,
      })),
    },
  };
}
function postStructuredData(post, req) {
  const siteUrl = getSiteUrl(req);
  return {
    '@context': 'https://schema.org',
    '@type': 'DiscussionForumPosting',
    headline: post.title,
    text: post.body,
    author: authorData(post.author, attributionPath(post), siteUrl),
    datePublished: toIsoDate(post.created_at),
    dateModified: toIsoDate(post.updated_at) || toIsoDate(post.created_at),
    inLanguage: 'nl',
    commentCount: (post.replies || []).length,
    ...(store.recognitionCount(post.id)
      ? {
          interactionStatistic: {
            '@type': 'InteractionCounter',
            interactionType: 'https://schema.org/LikeAction',
            userInteractionCount: store.recognitionCount(post.id),
          },
        }
      : {}),
    comment: (post.replies || []).map((reply, index) => ({
      '@type': 'Comment',
      text: reply.body,
      author: authorData(reply.author || 'Beheerder', attributionPath(post, reply, index), siteUrl),
      datePublished: toIsoDate(reply.created_at),
      dateModified: toIsoDate(reply.updated_at),
      url: new URL(replyHref(post, replyKey(reply, index)), siteUrl).href,
    })),
    mainEntityOfPage: new URL(`/posts/${encodeURIComponent(post.id)}`, siteUrl).href,
    keywords: (post.labels || []).join(', '),
    url: new URL(`/posts/${encodeURIComponent(post.id)}`, siteUrl).toString(),
  };
}

function isAdmin(req) {
  return Boolean(req.admin);
}
function requireAdmin(req, res) {
  if (!isAdmin(req)) {
    redirect(res, '/login');
    return true;
  }
  return false;
}
// Snapshot posts are frozen and replaced whenever the archive changes, so a preview
// computed once per post object can never go stale.
const cardPreviews = new WeakMap();
function cardPreview(post) {
  let preview = cardPreviews.get(post);
  if (preview === undefined) {
    preview = escapeHtml(previewText(post.body, 230));
    cardPreviews.set(post, preview);
  }
  return preview;
}
// Cards link to the story's own address, the one search engines index. The way back to a
// selection travels with the browser instead (see app.js), not as ?from= variants to crawl.
function postCard(post) {
  const url = `/posts/${encodeURIComponent(post.id)}`;
  const labels = post.labels || [];
  return `<article class="card" data-story-id="${escapeHtml(post.id)}"><div class="card-top"><p class="eyebrow">${escapeHtml(post.author)}</p>${isNewStory(post) ? '<span class="new-badge">Nieuw</span>' : ''}${labels.map((l) => `<a class="label" href="/?label=${encodeURIComponent(l)}">${escapeHtml(l)}</a>`).join('')}</div><h3><a href="${escapeHtml(url)}">${escapeHtml(post.title)}</a></h3><p>${cardPreview(post)}</p><div class="card-actions"><a class="button secondary" href="${escapeHtml(url)}" aria-label="Lees verder: ${escapeHtml(post.title)}">Lees verder</a>${cardMeta(post)}</div></article>`;
}

// A quick glance on a card: how many readers recognise the story, then the replies.
function cardMeta(post) {
  const count = store.recognitionCount(post.id);
  const replies = (post.replies || []).length;
  if (!count && !replies) return '';
  return `<span class="card-meta">${count ? `<span class="card-recognitions">${icon('recognize')}<span aria-hidden="true">${numberFormat.format(count)}</span><span class="visually-hidden">${recognitionLabel(count)}</span></span>` : ''}${replies ? `<span class="reply-count">${replies} reactie${replies === 1 ? '' : 's'}</span>` : ''}</span>`;
}

function pageUrl({ q = '', label = '', page = 1, perPage = POSTS_PER_PAGE } = {}) {
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (label) params.set('label', label);
  if (page > 1) params.set('page', String(page));
  if (perPage !== POSTS_PER_PAGE) params.set('perPage', String(perPage));
  const query = params.toString();
  return `/${query ? `?${query}` : ''}`;
}
function homepageCanonicalPath({ q = '', label = '', page = 1 } = {}) {
  return q ? '/' : pageUrl({ label, page });
}
function renderPagination({
  q = '',
  label = '',
  page = 1,
  totalPages = 1,
  totalPosts = 0,
  perPage = POSTS_PER_PAGE,
} = {}) {
  const first = Math.min(Math.max(page - 1, 1), Math.max(totalPages - 2, 1));
  const pages = Array.from({ length: Math.min(3, totalPages) }, (_, index) => first + index);
  const pageOptions = Array.from({ length: totalPages }, (_, index) => index + 1)
    .map(
      (number) =>
        `<option value="${number}"${number === page ? ' selected' : ''}>Pagina ${number} van ${totalPages}</option>`,
    )
    .join('');
  return `<nav class="pagination" aria-label="Verhalenpagina's"${totalPages <= 1 ? ' hidden' : ''}><form class="page-picker" method="get" action="/" data-page-picker>${q ? `<input type="hidden" name="q" value="${escapeHtml(q)}">` : ''}${label ? `<input type="hidden" name="label" value="${escapeHtml(label)}">` : ''}<input type="hidden" name="perPage" value="${perPage}"><label><span class="visually-hidden">Ga naar pagina</span><select data-page-select name="page" aria-label="Pagina ${page} van ${totalPages}; kies een pagina en druk op Ga">${pageOptions}</select></label><button class="secondary" type="submit">Ga</button><span>· ${formatNumber(totalPosts)} verhalen</span></form><div data-page-links><a data-page-prev class="button secondary${page === 1 ? ' disabled' : ''}" href="${page === 1 ? '#' : pageUrl({ q, label, page: page - 1, perPage })}" aria-label="Vorige pagina"${page === 1 ? ' aria-disabled="true" tabindex="-1"' : ''}>${icon('left')} Vorige</a>${pages.map((number) => (number === page ? `<span class="page-current" aria-current="page">${number}</span>` : `<a class="page-link" href="${pageUrl({ q, label, page: number, perPage })}">${number}</a>`)).join('')}<a data-page-next class="button secondary${page === totalPages ? ' disabled' : ''}" href="${page === totalPages ? '#' : pageUrl({ q, label, page: page + 1, perPage })}" aria-label="Volgende pagina"${page === totalPages ? ' aria-disabled="true" tabindex="-1"' : ''}>Volgende ${icon('right')}</a></div></nav>`;
}

function burnoutInsightCta() {
  return `<section class="external-forum-cta" aria-labelledby="burnout-insight-title"><div><p class="eyebrow">Nieuwe vragen stellen</p><h2 id="burnout-insight-title">Zoek je een actieve plek om verder te praten?</h2><p>Hyperpedia bewaart oudere forumverhalen als archief. Wil je zelf anoniem delen, reageren op anderen of herkenning vinden bij mensen die nu hetzelfde meemaken? Bezoek dan het forum van Burnout Insight en kom in contact met lotgenoten.</p></div><a class="button" href="https://www.burnoutinsight.com" target="_blank" rel="noopener noreferrer">Naar Burnout Insight ${icon('external')}<span class="visually-hidden"> (opent in een nieuw tabblad)</span></a></section>`;
}

function renderText(value) {
  return String(value || '')
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n/)
    .map((paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, '<br>')}</p>`)
    .join('');
}
function renderReplies(post, { admin = false } = {}) {
  const replies = post.replies || [];
  if (!replies.length) return '';
  const replyIds = new Map();
  for (const reply of replies)
    replyIds.set(String(reply.id), (replyIds.get(String(reply.id)) || 0) + 1);

  return `<section class="replies" aria-labelledby="replies-title"><h2 id="replies-title">Reacties</h2>${replies.map((reply, index) => `<article class="reply" id="${escapeHtml(replyAnchor(replyKey(reply, index)))}"><p class="eyebrow">Reactie op ${escapeHtml(reply.originalReplier || post.author)}</p><h3><a class="author-link" href="${attributionPath(post, reply, index)}">${escapeHtml(reply.author || 'Beheerder')}</a></h3><div>${renderText(reply.body)}</div>${admin && typeof reply.id === 'string' && reply.id && replyIds.get(String(reply.id)) === 1 ? `<div class="reply-actions"><a class="button secondary" href="/admin/reply/${encodeURIComponent(post.id)}/${encodeURIComponent(reply.id)}/edit">Reactie bewerken</a><form method="post" action="/admin/reply/${encodeURIComponent(post.id)}/${encodeURIComponent(reply.id)}/delete"><input type="hidden" name="revision" value="${postRevision(post)}"><button class="danger" type="submit">Reactie verwijderen</button></form></div>` : ''}</article>`).join('')}</section>`;
}

// Inside a reading route the next step sits right after the story text and the replies
// are folded away, so each step of the route stays short.
function storyContent(post, route, admin) {
  const body = `<div class="body" id="story-text">${renderText(post.body)}</div>${recognizeBlock(post)}`;
  const replies = renderReplies(post, { admin });
  if (route)
    return `<div class="story-content in-route">${body}${readingUi.pathContext(route, post)}${readingUi.routeReplies((post.replies || []).length, replies)}</div>`;
  // The text and its button share one column when the replies sit beside them.
  return `<div class="story-content${replies ? ' has-replies' : ''}"><div class="story-main">${body}</div>${replies}</div>`;
}
// "Ik herken dit" at the end of the story. A plain form without JavaScript; app.js sends it in
// the background, remembers it in this browser and updates the count.
function recognizeBlock(post) {
  const count = store.recognitionCount(post.id);
  return `<div class="recognize" id="herkenning"><form method="post" action="/posts/${encodeURIComponent(post.id)}/herken" data-recognize="${escapeHtml(post.id)}"><button class="recognize-button" type="submit" aria-pressed="false" aria-describedby="recognize-count">${icon('recognize')}<span data-recognize-label>Ik herken dit</span></button></form><p class="recognize-count" id="recognize-count" data-recognize-count data-recognize-total="${count}" aria-live="polite">${escapeHtml(recognitionText(count))}</p></div>`;
}

function storySidebar(post, archive) {
  const labels = new Set(post.labels || []);
  // One pass over the title-sorted snapshot: keep the three stories that share the most
  // themes, with title order breaking ties.
  const best = [];
  if (labels.size)
    for (const item of archiveIndex(archive).ordered) {
      if (item.id === post.id) continue;
      const overlap = (item.labels || []).filter((label) => labels.has(label)).length;
      if (!overlap) continue;
      let index = best.length;
      while (index > 0 && best[index - 1].overlap < overlap) index--;
      if (index < 3) {
        best.splice(index, 0, { item, overlap });
        best.length = Math.min(best.length, 3);
      }
    }
  const related = best.map(({ item }) => item);
  return `<aside class="story-sidebar" id="related-stories" aria-label="Verder in het archief">${labels.size ? `<section class="sidebar-panel"><p class="eyebrow">In dit verhaal</p><h2>Thema's</h2><div class="labels">${[...labels].map((label) => `<a class="label" href="/?label=${encodeURIComponent(label)}">${escapeHtml(label)}</a>`).join('')}</div></section>` : ''}${related.length ? `<section class="sidebar-panel related-stories"><p class="eyebrow">Verder lezen</p><h2>Misschien herken je dit ook</h2>${related.map((item) => `<a class="related-story" href="/posts/${encodeURIComponent(item.id)}"><span>${escapeHtml(item.title)}</span><small>${escapeHtml(item.author)}</small><span class="related-arrow">${icon('right')}</span></a>`).join('')}</section>` : ''}<a class="sidebar-back" href="/">Bekijk alle verhalen ${icon('right')}</a></aside>`;
}

function withRequest(req) {
  auth.authenticate(req);
  req.urlObj = new URL(req.url, 'http://localhost');
}
function backToArchive(value) {
  if (typeof value !== 'string' || !value.startsWith('/?') || value.length > 2000) return '/';
  const params = new URL(value, 'http://localhost').searchParams;
  const number = Number(params.get('page') || '1');
  return pageUrl({
    q: (params.get('q') || '').trim().slice(0, 300),
    label: (params.get('label') || '').trim().slice(0, 200),
    page: Number.isSafeInteger(number) && number > 0 ? number : 1,
    perPage: pageSize(params.get('perPage')),
  });
}
function storyActions(post, siteUrl) {
  const url = new URL(`/posts/${encodeURIComponent(post.id)}`, siteUrl).href;
  return `<div class="reader-actions" data-story-actions hidden>${readingUi.storyTools(post)}<button class="secondary" type="button" data-story-share>${icon('share')} Delen</button><button class="secondary" type="button" data-story-copy>${icon('copy')} Link kopiëren</button><button class="secondary" type="button" data-story-print>${icon('print')} Afdrukken</button><input class="share-url" aria-label="Link naar dit verhaal" value="${escapeHtml(url)}" readonly data-share-url hidden><p class="action-feedback" role="status" aria-live="polite" data-action-status data-reading-status></p></div>`;
}

const handleReadingPages = createReadingPages({
  layout,
  send,
  redirect,
  requireAdmin,
  getSiteUrl,
  isAdmin,
  store,
});
const handleAdminRoutes = createAdminRoutes({ store, auth, readLoginBody, requireAdmin });
const handleReadTracking = createReadTracking({
  store,
  clientKey: auth.loginKey,
  getSiteUrl,
  send,
});
const handleRecognitions = createRecognitions({
  store,
  clientKey: auth.loginKey,
  send,
  redirect,
});

async function handler(req, res) {
  securityHeaders(res);
  withRequest(req);
  const method = req.method === 'HEAD' ? 'GET' : req.method;
  const pathname = req.urlObj.pathname;
  if (method === 'GET' && pathname === '/healthz') {
    res.setHeader('Cache-Control', 'no-store');
    return send(res, 'ok\n', 200, 'text/plain; charset=utf-8');
  }
  if (redirectToCanonicalOrigin(req, res)) return;
  // One address per page: /leesroutes/ and /posts/id/ move to the address without the slash.
  // Only a single leading slash qualifies, so "//host/" never becomes an off-site redirect.
  const withoutSlash = pathname.replace(/\/+$/, '');
  if (method === 'GET' && withoutSlash !== pathname && /^\/[^/]/.test(withoutSlash))
    return redirect(res, withoutSlash + req.urlObj.search, 308);
  res.setHeader('Cache-Control', 'no-cache');
  if (
    pathname.startsWith('/admin') ||
    pathname === '/login' ||
    pathname === '/logout' ||
    req.admin
  ) {
    res.setHeader('Cache-Control', 'private, no-store');
  }
  if (pathname.startsWith('/admin') || pathname === '/login' || pathname === '/logout')
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  if (
    method === 'POST' &&
    (req.headers['sec-fetch-site'] === 'cross-site' ||
      (req.headers.origin && req.headers.origin !== new URL(getSiteUrl(req)).origin))
  ) {
    return send(res, 'Dit formulier komt van een andere website.', 403);
  }
  if (!['GET', 'POST'].includes(method)) {
    res.setHeader('Allow', 'GET, HEAD, POST');
    return send(res, 'Methode niet toegestaan', 405);
  }
  if (serveAsset(req, res)) return;
  if (method === 'POST' && req.staleSession && pathname.startsWith('/admin/')) {
    // The server restarted since login: show what was typed instead of dropping it.
    const body = await readForm(req, { timeoutMs: 10_000 });
    const kind = /\/(?:delete|purge|reset)$/.test(pathname)
      ? ''
      : pathname.startsWith('/admin/reply/')
        ? 'reply'
        : pathname.startsWith('/admin/leesroutes')
          ? 'path'
          : pathname === '/admin/posts' || pathname.startsWith('/admin/edit/')
            ? 'story'
            : '';
    return unsavedPage(req, res, {
      status: 401,
      title: 'Sessie verlopen',
      heading: 'Je beheersessie is verlopen',
      message:
        'Je wijziging is niet opgeslagen, bijvoorbeeld omdat de server intussen opnieuw is gestart. Kopieer je invoer, log opnieuw in en probeer het nog eens.',
      draft: kind ? formDraft(body, kind) : '',
      href: '/login',
      linkText: 'Opnieuw inloggen',
    });
  }
  if (method === 'GET' && pathname === '/privacy')
    return send(
      res,
      layout('Privacy & opslag', privacyPage(), {
        canonicalPath: '/privacy',
        siteUrl: getSiteUrl(req),
        admin: isAdmin(req),
        robots: 'noindex, follow',
      }),
    );
  if (await handleReadingPages(req, res, method)) return;
  if (await handleAdminRoutes(req, res, method)) return;
  if (handleReadTracking(req, res)) return;
  if (handleRecognitions(req, res)) return;
  if (method === 'GET' && pathname === '/robots.txt')
    return send(res, robotsText(getSiteUrl(req)), 200, 'text/plain; charset=utf-8');
  if (method === 'GET' && pathname === '/llms.txt') {
    const posts = allPosts();
    res.setHeader('X-Robots-Tag', 'noindex, follow');
    return send(
      res,
      llmsText(posts, availablePaths(posts), getSiteUrl(req)),
      200,
      'text/plain; charset=utf-8',
    );
  }
  if (
    method === 'GET' &&
    (pathname === '/sitemap.xml' || /^\/sitemaps\/[1-9]\d*\.xml$/.test(pathname))
  ) {
    const archive = allPosts();
    const sitemap = sitemapDocuments(archive, getSiteUrl(req), [
      '/leesroutes',
      ...availablePaths(archive).map((route) => readingUi.pathUrl(route)),
    ]);
    const xml =
      pathname === '/sitemap.xml'
        ? sitemap.root
        : sitemap.documents[Number(pathname.match(/\d+/)[0]) - 1];
    return send(
      res,
      xml || 'Niet gevonden',
      xml ? 200 : 404,
      xml ? 'application/xml; charset=utf-8' : 'text/plain; charset=utf-8',
    );
  }
  if (method === 'GET' && pathname === '/') {
    const perPage = pageSize(req.urlObj.searchParams.get('perPage'));
    if (
      req.urlObj.searchParams.has('perPage') &&
      (perPage === POSTS_PER_PAGE || String(perPage) !== req.urlObj.searchParams.get('perPage'))
    ) {
      req.urlObj.searchParams.delete('perPage');
      return redirect(res, `${pathname}${req.urlObj.search}`, 308);
    }
    const q = (req.urlObj.searchParams.get('q') || '').trim().slice(0, 300);
    const label = (req.urlObj.searchParams.get('label') || '').trim().slice(0, 200);
    const archive = allPosts();
    let posts = searchPosts(archive, q);
    if (label) posts = posts.filter((p) => (p.labels || []).includes(label));
    const requestedPage = Number.parseInt(req.urlObj.searchParams.get('page') || '1', 10);
    const totalPosts = posts.length;
    const totalPages = Math.max(1, Math.ceil(totalPosts / perPage));
    const page = Math.min(Math.max(Number.isNaN(requestedPage) ? 1 : requestedPage, 1), totalPages);
    const normalizedPath = pageUrl({ q, label, page, perPage });
    if (req.urlObj.searchParams.has('page') && req.urlObj.searchParams.get('page') !== String(page))
      return redirect(res, normalizedPath, 308);
    if (req.urlObj.searchParams.get('page') === '1') return redirect(res, normalizedPath, 308);
    const visiblePosts = posts.slice((page - 1) * perPage, page * perPage);
    const allLabels = archiveIndex(archive).labels;
    const pagination = renderPagination({ q, label, page, totalPages, totalPosts, perPage });
    const reserve = `<template data-archive-reserve data-offset="${(page - 1) * perPage + visiblePosts.length}">${posts
      .slice((page - 1) * perPage + visiblePosts.length, (page - 1) * perPage + 36)
      .map((post) => postCard(post))
      .join('')}</template>`;
    const dailyStories = storiesOfTheDay(archive);
    const resultTitle = q
      ? `Zoekresultaten voor “${escapeHtml(q)}”`
      : label
        ? `Verhalen over ${escapeHtml(label)}`
        : 'Alle verhalen';
    // Later pages get a short, distinct title and description of their own.
    const pageTitle = q
      ? `Zoeken naar ${q}${page > 1 ? ` – pagina ${page}` : ''}`
      : label
        ? `Verhalen over ${label}${page > 1 ? ` – pagina ${page}` : ''}`
        : page > 1
          ? `Alle verhalen – pagina ${page}`
          : 'Ervaringen over hyperventilatie en overprikkeling';
    const description = label
      ? `Lees herkenbare ervaringen over ${label}, stress, ademhaling en lichamelijke sensaties op Hyperpedia.`
      : page > 1
        ? `Pagina ${page} van ${totalPages} van het archief: herkenbare verhalen over hyperventilatie, stress en lichamelijke sensaties.`
        : undefined;
    const labels = allLabels
      .map((l) => {
        const selected = l === label;
        return `<a class="label${selected ? ' selected' : ''}" href="${selected ? pageUrl({ q, perPage }) : pageUrl({ q, label: l, perPage })}"${selected ? ' aria-current="true"' : ''}>${escapeHtml(l)}</a>`;
      })
      .join('');
    const content = `<section class="hero home-hero"><div class="hero-copy"><p class="eyebrow">Een rustig leesarchief</p><h1>Herkenning voor onrustige momenten</h1><p>Lees op je eigen tempo ervaringen over stress, ademhaling en vreemde lichamelijke sensaties. Soms helpt het al om te merken dat je niet de enige bent.</p><a class="hero-link" href="#find-stories-title">Ontdek het archief ${icon('down')}</a></div><section class="daily-stories" aria-labelledby="daily-stories-title"><div class="section-heading"><p class="eyebrow">Een verhaal voor vandaag</p><h2 id="daily-stories-title">Misschien herken je iets</h2></div>${renderStoriesOfTheDay(dailyStories)}</section></section><section class="toolbar" aria-labelledby="find-stories-title"><div class="section-heading"><p class="eyebrow">Vind herkenning</p><h2 id="find-stories-title">Waar wil je over lezen?</h2></div><form class="search-form" role="search">${perPage !== POSTS_PER_PAGE ? `<input type="hidden" name="perPage" value="${perPage}">` : ''}${label ? `<input type="hidden" name="label" value="${escapeHtml(label)}">` : ''}<label for="story-search">Zoek in alle verhalen en reacties</label><div class="search-controls"><input id="story-search" name="q" value="${escapeHtml(q)}" placeholder="Bijvoorbeeld tintelingen, benauwdheid of duizeligheid"><button>${icon('search')} Zoeken</button></div></form><div class="filter-heading"><strong>Thema's</strong>${label ? `<a href="${escapeHtml(pageUrl({ q, perPage }))}">Wis selectie</a>` : ''}</div><div class="labels">${labels}</div></section><section class="stories-index" aria-labelledby="stories-title"><div class="section-heading stories-heading"><div><p class="eyebrow">Ervaringen uit het archief</p><h2 id="stories-title">${resultTitle}</h2></div><p>${formatNumber(totalPosts)} ${totalPosts === 1 ? 'verhaal' : 'verhalen'}</p></div><div class="grid" data-post-grid data-page="${page}" data-per-page="${perPage}" data-total="${totalPosts}" data-query="${escapeHtml(q)}" data-label="${escapeHtml(label)}">${visiblePosts.length ? visiblePosts.map((post) => postCard(post)).join('') : '<p class="empty">Hier zijn nog geen verhalen voor gevonden. Probeer een ander woord of thema.</p>'}</div></section>${reserve}${pagination}${readingUi.pathsPreview(availablePaths(archive))}${burnoutInsightCta()}`;
    return send(
      res,
      layout(pageTitle, content, {
        admin: isAdmin(req),
        description,
        canonicalPath: homepageCanonicalPath({
          q,
          label,
          page:
            perPage === POSTS_PER_PAGE
              ? page
              : Math.floor(((page - 1) * perPage) / POSTS_PER_PAGE) + 1,
        }),
        siteUrl: getSiteUrl(req),
        // Theme filters repeat the home page around a filtered list; the reading routes give each
        // theme its own indexable page. Filters stay crawlable but out of the index.
        robots:
          q || label || !totalPosts || perPage !== POSTS_PER_PAGE
            ? 'noindex, follow'
            : 'index, follow',
        structuredData: homepageStructuredData(visiblePosts, req),
      }),
    );
  }
  if (method === 'GET' && /^\/posts\/[^/]+$/.test(pathname)) {
    const id = decodeURIComponent(pathname.split('/').pop());
    const archive = allPosts();
    const post = getPost(id);
    if (!post)
      return send(
        res,
        layout(
          'Niet gevonden',
          '<section class="panel"><h1>Verhaal niet gevonden</h1><p>Dit verhaal bestaat niet of staat niet meer in het archief.</p><a href="/">Terug naar alle verhalen</a></section>',
          {
            admin: isAdmin(req),
            canonicalPath: pathname,
            siteUrl: getSiteUrl(req),
            robots: 'noindex, follow',
          },
        ),
        404,
      );
    const route = availablePaths(archive).find(
      (route) =>
        route.id === req.urlObj.searchParams.get('route') &&
        route.posts.some((item) => item.id === post.id),
    );
    const backPath = backToArchive(req.urlObj.searchParams.get('from'));
    const content = `<div class="story-layout"><article class="story" data-reader${isAdmin(req) ? '' : ` data-post-id="${escapeHtml(post.id)}"`}${isNewStory(post) ? ` data-new-story="${escapeHtml(post.id)}"` : ''}><header class="story-heading">${route ? readingUi.routeBar(route, post) : `<a class="back-link" href="${escapeHtml(backPath)}" data-back-link>${icon('left')} <span>${req.urlObj.searchParams.has('from') ? 'Terug naar je selectie' : 'Terug naar alle verhalen'}</span></a>`}<p class="eyebrow story-author"><a class="author-link" href="${attributionPath(post)}">${escapeHtml(post.author)}</a></p><h1>${escapeHtml(post.title)}</h1><details class="reading-preferences"><summary>Leesvoorkeuren <span class="focus-summary" data-focus-summary hidden>· focus aan</span>${icon('right')}</summary><div class="reader-options"><div class="reader-settings"><label for="reading-size">Tekstgrootte</label><select id="reading-size" data-reading-size><option value="normal">Standaard</option><option value="large">Groter</option><option value="extra">Extra groot</option></select><label for="reading-width">Leesbreedte</label><select id="reading-width" data-reading-width><option value="wide">Ruim</option><option value="focused">Smaller</option></select></div>${storyActions(post, getSiteUrl(req))}<p class="reader-storage-note">Je leeslijst blijft in deze browser. <a href="/privacy">Opslagvoorkeuren</a></p></div></details></header>${storyContent(post, route, isAdmin(req))}${isAdmin(req) ? `<p class="form-actions"><a class="button" href="/admin/edit/${encodeURIComponent(post.id)}">Bewerken</a><a class="button danger" href="/admin/delete/${encodeURIComponent(post.id)}">Verhaal verwijderen</a></p>${adminReplyForm(post)}` : ''}</article>${route ? readingUi.routeSidebar(route, post) : storySidebar(post, archive)}</div>`;
    return send(
      res,
      layout(post.title, content, {
        admin: isAdmin(req),
        description: storyDescription(post),
        canonicalPath: `/posts/${encodeURIComponent(post.id)}`,
        type: 'article',
        siteUrl: getSiteUrl(req),
        structuredData: postStructuredData(post, req),
        post,
      }),
    );
  }

  res.setHeader('X-Robots-Tag', 'noindex');
  send(
    res,
    layout(
      'Niet gevonden',
      '<section class="panel"><h1>Pagina niet gevonden</h1><p>Deze pagina bestaat niet.</p><a href="/">Terug naar alle verhalen</a></section>',
      { siteUrl: getSiteUrl(req), robots: 'noindex, follow', canonicalPath: pathname },
    ),
    404,
  );
}

const server = http.createServer((req, res) => {
  handler(req, res).catch((error) => {
    const status = error instanceof URIError ? 400 : error.status || 500;
    if (status === 500) console.error('Request failed:', error);
    if (res.headersSent) return res.end();
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex');
    if (error.closeConnection) {
      res.setHeader('Connection', 'close');
      res.shouldKeepAlive = false;
    }
    if (status === 429) res.setHeader('Retry-After', '1');
    // Validation messages written for the administrator come with the submitted text.
    if (error.expose && req.admin)
      return unsavedPage(req, res, {
        status,
        title: 'Niet opgeslagen',
        heading: 'Je wijziging is niet opgeslagen',
        message: error.message,
        draft: error.draft,
        href: error.retryPath || '/admin',
        linkText: 'Terug naar het formulier',
      });
    send(
      res,
      status === 500
        ? 'Er ging iets mis. Probeer het later opnieuw.'
        : status === 400 && !error.expose
          ? 'Ongeldig verzoek.'
          : error.message,
      status,
      'text/plain; charset=utf-8',
    );
  });
});
let trackingTimer;
server.on('listening', () => {
  // Compress the public assets now rather than during the first visitor's request.
  try {
    assetUrl('sw.js');
  } catch (error) {
    console.error('Could not prepare public assets:', error.message);
  }
  startReadMetricsFlusher();
  trackingTimer = setInterval(() => {
    handleReadTracking.cleanup();
    handleRecognitions.cleanup();
  }, 60_000);
  trackingTimer.unref();
});
server.on('close', () => {
  clearInterval(trackingTimer);
  stopReadMetricsFlusher();
  try {
    flushReadMetrics();
  } catch (error) {
    console.error('Could not flush read totals on close:', error.message);
  }
});

if (require.main === module) {
  require('./lifecycle').installLifecycle(server, store);
  const PORT = Number(process.env.PORT || 8080);
  if (!Number.isInteger(PORT) || PORT < 0 || PORT > 65535)
    throw new Error('PORT must be a valid TCP port.');
  const HOST = process.env.HOST || '0.0.0.0';

  server.listen(PORT, HOST, () => {
    console.log(`Hyperpedia v${APP_VERSION} listening on ${HOST}:${server.address().port}`);
  });
}
module.exports = { server, handler };
