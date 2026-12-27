const crypto = require('node:crypto');
const { readForm } = require('./forms');
const {
  readingPaths,
  themeId,
  replyKey,
  authorData,
  validatePathDefinitions,
} = require('./reading');
const { escapeHtml } = require('./html');
const { formDraft } = require('./admin-ui');
const ui = require('./reading-ui');
const revision = (definitions) =>
  crypto.createHash('sha256').update(JSON.stringify(definitions)).digest('hex');

const pathCache = new WeakMap();
function availablePaths(posts, store = require('./store')) {
  try {
    const definitions = store.getPathDefinitions();
    const cached = pathCache.get(posts);
    if (cached?.definitions === definitions) return cached.routes;
    const routes = readingPaths(posts, definitions);
    pathCache.set(posts, { definitions, routes });
    return routes;
  } catch (error) {
    console.warn('Reading path selections are unreadable; using theme routes:', error.message);
    return readingPaths(posts);
  }
}

function createReadingPages({ layout, send, redirect, requireAdmin, getSiteUrl, isAdmin, store }) {
  const { allPosts, getPathDefinitions, savePathDefinitions } = store;
  return async function handle(req, res, method) {
    const pathname = req.urlObj.pathname;
    const options = {
      admin: isAdmin(req),
      siteUrl: getSiteUrl(req),
      canonicalPath: pathname,
    };
    const notFound = () =>
      send(
        res,
        layout(
          'Niet gevonden',
          '<section class="panel"><h1>Pagina niet gevonden</h1><p>Deze pagina bestaat niet.</p><a href="/">Terug naar alle verhalen</a></section>',
          { ...options, robots: 'noindex, follow' },
        ),
        404,
      );
    if (method === 'GET' && pathname === '/leeslijst') {
      res.setHeader('X-Robots-Tag', 'noindex, follow');
      send(
        res,
        layout('Mijn leeslijst', ui.libraryPage(), {
          ...options,
          robots: 'noindex, follow',
        }),
      );
      return true;
    }
    if (method === 'GET' && pathname === '/leeslijst/catalogus.json') {
      res.setHeader('X-Robots-Tag', 'noindex');
      send(
        res,
        JSON.stringify({
          posts: allPosts().map((post) => ({
            id: post.id,
            title: post.title,
            author: post.author,
          })),
        }),
        200,
        'application/json; charset=utf-8',
      );
      return true;
    }
    if (
      method === 'GET' &&
      (pathname === '/leesroutes' || /^\/leesroutes\/[^/]+$/.test(pathname))
    ) {
      const routes = availablePaths(allPosts(), store);
      if (pathname === '/leesroutes')
        send(
          res,
          layout('Leesroutes', ui.pathsPage(routes), {
            ...options,
            description:
              'Kies een leesroute: een kleine verzameling herkenbare verhalen binnen één thema, zoals hyperventilatie, angst of stress.',
          }),
        );
      else {
        const route = routes.find(
          (route) => route.id === decodeURIComponent(pathname.split('/').pop()),
        );
        if (!route) notFound();
        else
          send(
            res,
            layout(`Leesroute: ${route.title}`, ui.pathPage(route), {
              ...options,
              description: ui.routeDescription(route),
            }),
          );
      }
      return true;
    }
    const attribution = pathname.match(/^\/bronvermelding\/([^/]+)(?:\/reacties\/([^/]+))?$/);
    if (method === 'GET' && attribution) {
      const post = allPosts().find((post) => post.id === decodeURIComponent(attribution[1]));
      const key = attribution[2] && decodeURIComponent(attribution[2]);
      const reply =
        post && key && post.replies.find((reply, index) => replyKey(reply, index) === key);
      if (!post || (key && !reply)) notFound();
      else {
        const name = reply ? reply.author || 'Beheerder' : post.author;
        const person = authorData(name, pathname, getSiteUrl(req));
        send(
          res,
          layout(`Bronvermelding: ${name}`, ui.attributionPage(post, name, reply, key), {
            ...options,
            robots: 'noindex, follow',
            structuredData: {
              '@context': 'https://schema.org',
              '@type': 'WebPage',
              url: new URL(pathname, getSiteUrl(req)).href,
              name: `Bronvermelding: ${name}`,
              mainEntity: person,
            },
          }),
        );
      }
      return true;
    }
    if (pathname !== '/admin/leesroutes' && pathname !== '/admin/leesroutes/reset') return false;
    if (requireAdmin(req, res)) return true;
    const posts = allPosts();
    const definitions = getPathDefinitions();
    if (method === 'GET' && pathname === '/admin/leesroutes') {
      const routes = readingPaths(posts, definitions);
      const id = req.urlObj.searchParams.get('id');
      const current =
        routes.find((route) => route.id === id) || definitions.find((route) => route.id === id);
      if (id && !current) notFound();
      else
        send(
          res,
          layout(
            'Leesroutes beheren',
            ui.pathEditor(routes, posts, definitions, revision(definitions), current),
            { ...options, robots: 'noindex, nofollow' },
          ),
        );
      return true;
    }
    if (method !== 'POST') return false;
    const body = await readForm(req);
    // Re-read after the body arrived: a second tab may have saved meanwhile.
    const latest = getPathDefinitions();
    if (body.revision !== revision(latest)) {
      const draft = formDraft(body, 'path');
      send(
        res,
        layout(
          'Leesroutes gewijzigd',
          `<section class="panel"><h1>De leesroutes zijn intussen gewijzigd</h1><p>Open de laatste versie voordat je verder bewerkt. Je invoer blijft hieronder beschikbaar.</p><textarea rows="10" readonly>${escapeHtml(draft)}</textarea><p><a href="/admin/leesroutes">Laatste versie openen</a></p></section>`,
          { ...options, robots: 'noindex, nofollow' },
        ),
        409,
      );
      return true;
    }
    if (pathname.endsWith('/reset')) {
      if (!latest.some((route) => route.id === body.id)) notFound();
      else {
        savePathDefinitions(latest.filter((route) => route.id !== body.id));
        redirect(res, '/admin/leesroutes');
      }
      return true;
    }
    const postIds = [1, 2, 3, 4, 5].map((index) => body[`post${index}`]).filter(Boolean);
    const id =
      body.id || `${themeId(body.title || 'leesroute')}-${crypto.randomBytes(3).toString('hex')}`;
    const definition = {
      id,
      title: (body.title || '').trim(),
      description: (body.description || '').trim(),
      postIds,
    };
    const next = [...latest.filter((route) => route.id !== id), definition];
    try {
      validatePathDefinitions(next);
      const existingIds = new Set(allPosts().map((post) => post.id));
      if (postIds.some((id) => !existingIds.has(id))) throw new Error('Missing story');
    } catch {
      // Shown to the administrator together with the submitted choices (see server.js).
      throw Object.assign(
        new Error('Kies drie tot vijf verschillende, bestaande verhalen en een korte titel.'),
        {
          status: 400,
          expose: true,
          draft: formDraft(body, 'path'),
          retryPath: body.id
            ? `/admin/leesroutes?id=${encodeURIComponent(body.id)}`
            : '/admin/leesroutes',
        },
      );
    }
    savePathDefinitions(next);
    redirect(res, `/admin/leesroutes?id=${encodeURIComponent(id)}`);
    return true;
  };
}
module.exports = { createReadingPages, availablePaths };
