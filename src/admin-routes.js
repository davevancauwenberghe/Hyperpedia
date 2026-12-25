const crypto = require('node:crypto');
const { readForm } = require('./forms');
const { layout } = require('./layout');
const { send, redirect } = require('./http');
const { getSiteUrl } = require('./origin');
const { escapeHtml } = require('./html');
const { titleKey, normalizeSearch } = require('./archive');
const { MAX_RECOGNITIONS } = require('./recognitions');
const { version: APP_VERSION } = require('../package.json');
const {
  loginPage,
  loginPageOptions,
  adminPostForm,
  adminDashboard,
  postRevision,
  formDraft,
  unsavedPage,
  editConflict,
  deleteStoryPage,
  adminStoriesPage,
} = require('./admin-ui');

// Where the administrator can try again after a rejected form.
function retryPath(pathname) {
  const [, , kind, postId, replyId] = pathname.split('/');
  if (kind === 'reply' && postId && !replyId) return `/posts/${postId}`;
  return pathname === '/admin/posts' ? '/admin' : pathname;
}
async function collect(req) {
  const body = await readForm(req);
  const pathname = req.urlObj.pathname;
  if (pathname.startsWith('/admin/')) {
    const reply = pathname.startsWith('/admin/reply/');
    const fields = reply ? ['author', 'body'] : ['author', 'title', 'body'];
    if (
      fields.some((key) => !body[key]?.trim()) ||
      (body.title || '').length > 300 ||
      (body.author || '').length > 200 ||
      (body.originalReplier || '').length > 200 ||
      (body.labels || '').length > 2000
    ) {
      // Shown to the administrator together with the submitted text (see server.js).
      throw Object.assign(
        new Error(
          reply
            ? 'Vul de naam van de beheerder en de reactie in. Namen mogen hoogstens 200 tekens lang zijn.'
            : 'Vul een titel, auteur en tekst in. De titel mag hoogstens 300 tekens lang zijn, de auteur 200 en de labels samen 2000.',
        ),
        {
          status: 400,
          expose: true,
          draft: formDraft(body, reply ? 'reply' : 'story'),
          retryPath: retryPath(pathname),
        },
      );
    }
  }
  return body;
}
function parseLabels(value) {
  return [
    ...new Set(
      String(value || '')
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean),
    ),
  ].slice(0, 12);
}
function editableReply(post, id) {
  const replies = post?.replies?.filter((reply) => String(reply.id) === id) || [];
  return replies.length === 1 && typeof replies[0].id === 'string' ? replies[0] : undefined;
}

// The "Ik herken dit" total typed in an admin form: empty means unchanged; anything but a
// whole number in range is shown back with the typed text.
function recognitionsFrom(body, pathname, retry = retryPath(pathname)) {
  const raw = String(body.recognitions ?? '').trim();
  if (raw === '') return null;
  if (!/^\d{1,8}$/.test(raw) || Number(raw) > MAX_RECOGNITIONS)
    throw Object.assign(
      new Error(
        `Vul bij herkenningen een geheel getal van 0 tot ${MAX_RECOGNITIONS.toLocaleString('nl-BE')} in.`,
      ),
      { status: 400, expose: true, draft: formDraft(body, 'story'), retryPath: retry },
    );
  return Number(raw);
}
// Set a total only when the administrator changed it, so a reader's click made while the form
// was open is not undone by saving something else.
function changedRecognitions(body, count) {
  return count !== null && String(count) !== String(body.recognitionsWas ?? '');
}
const STORIES_PER_PAGE = 50;

function createAdminRoutes({ store, auth, readLoginBody, requireAdmin }) {
  const {
    allPosts,
    postsForEdit,
    savePosts,
    purgePostRead,
    removePostRead,
    recognitionCount,
    setRecognitionCount,
    removeRecognitions,
    getStats,
    checkAdminCredentials,
    getPathExport,
  } = store;
  async function route(req, res, method) {
    const pathname = req.urlObj.pathname;
    if (method === 'GET' && /^\/admin\/read-metrics\/[^/]+\/purge$/.test(pathname)) {
      if (requireAdmin(req, res)) return;
      const postId = decodeURIComponent(pathname.split('/')[3]);
      const post = store.getPost(postId);
      if (!post) return send(res, 'Niet gevonden', 404);
      return send(
        res,
        layout(
          'Leesteller wissen',
          `<section class="panel"><h1>Leesteller wissen?</h1><p>Dit zet de leesteller van “${escapeHtml(post.title)}” terug op nul. Het verhaal en de reacties blijven bewaard.</p><form method="post" action="${escapeHtml(pathname)}" class="form-actions"><input type="hidden" name="confirmation" value="yes"><button class="danger">Ja, teller wissen</button><a class="button secondary" href="/admin">Annuleren</a></form></section>`,
          { admin: true, robots: 'noindex, nofollow', siteUrl: getSiteUrl(req) },
        ),
      );
    }
    if (method === 'POST' && /^\/admin\/read-metrics\/[^/]+\/purge$/.test(pathname)) {
      if (requireAdmin(req, res)) return;
      const [, , , postId] = pathname.split('/').map(decodeURIComponent);
      if (!allPosts().some((post) => post.id === postId)) return send(res, 'Niet gevonden', 404);
      const body = await readForm(req);
      if (body.confirmation !== 'yes')
        return send(res, 'Bevestig het wissen via het beheeroverzicht.', 400);
      purgePostRead(postId);
      return redirect(res, '/admin');
    }
    if (method === 'GET' && pathname === '/login')
      return send(res, layout('Login', loginPage(), loginPageOptions(req)));
    if (method === 'POST' && pathname === '/login') {
      const key = auth.loginKey(req);
      // Upload admission and deadlines are independent of password-verification slots.
      const body = await readLoginBody(req, key);
      const retry = auth.beginLogin(key);
      if (retry) {
        res.setHeader('Retry-After', String(retry));
        return send(
          res,
          layout(
            'Login',
            loginPage(`Wacht ${retry} seconden voordat je opnieuw probeert in te loggen.`),
            loginPageOptions(req),
          ),
          429,
        );
      }
      try {
        const valid = await checkAdminCredentials(body.username, body.password || '');
        const lock = auth.endLogin(key, valid);
        if (!valid) {
          if (lock) res.setHeader('Retry-After', String(lock));
          const message = lock
            ? 'Te veel mislukte pogingen. Wacht 60 seconden voordat je het opnieuw probeert.'
            : 'Inloggen mislukt. Controleer je gebruikersnaam en wachtwoord.';
          return send(
            res,
            layout('Login', loginPage(message), loginPageOptions(req)),
            lock ? 429 : 401,
          );
        }
        res.writeHead(302, {
          Location: '/admin',
          'Set-Cookie': auth.createSession(req, body.remember === 'yes'),
        });
        return res.end();
      } finally {
        auth.cancelLogin(key);
      }
    }
    if (method === 'POST' && pathname === '/logout') {
      res.writeHead(302, { Location: '/', 'Set-Cookie': auth.logout(req) });
      return res.end();
    }
    if (method === 'GET' && pathname === '/admin/export') {
      if (requireAdmin(req, res)) return;
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="hyperpedia-archive-v${APP_VERSION}.json"`,
      );
      return send(
        res,
        JSON.stringify(
          {
            schemaVersion: 1,
            appVersion: APP_VERSION,
            exportedAt: new Date().toISOString(),
            posts: allPosts(),
            ...getPathExport(),
          },
          null,
          2,
        ),
        200,
        'application/json; charset=utf-8',
      );
    }
    if (method === 'GET' && pathname === '/admin') {
      if (requireAdmin(req, res)) return;
      return send(
        res,
        layout('Beheer', adminDashboard(getStats()), { admin: true, robots: 'noindex, nofollow' }),
      );
    }
    if (method === 'POST' && pathname === '/admin/posts') {
      if (requireAdmin(req, res)) return;
      const body = await collect(req);
      const recognitions = recognitionsFrom(body, pathname);
      // A title already in the archive (ignoring case, accents and punctuation) asks for
      // confirmation first, so the same story is not imported twice. The form keeps its text.
      const key = titleKey(body.title);
      const duplicates =
        key && body.allowDuplicateTitle !== 'yes'
          ? allPosts().filter((post) => titleKey(post.title) === key)
          : [];
      if (duplicates.length)
        return send(
          res,
          layout('Titel bestaat al', adminPostForm(null, { values: body, duplicates }), {
            admin: true,
            robots: 'noindex, nofollow',
            siteUrl: getSiteUrl(req),
          }),
          409,
        );
      const posts = postsForEdit(null);
      const id = crypto.randomBytes(6).toString('base64url');
      const timestamp = new Date().toISOString();
      posts.push({
        id,
        author: body.author.trim(),
        title: body.title.trim(),
        body: body.body,
        labels: parseLabels(body.labels),
        replies: [],
        created_at: timestamp,
        updated_at: timestamp,
      });
      savePosts(posts);
      if (recognitions) setRecognitionCount(id, recognitions);
      return redirect(res, `/posts/${id}`);
    }

    if (method === 'GET' && /^\/admin\/reply\/[^/]+\/[^/]+\/edit$/.test(pathname)) {
      if (requireAdmin(req, res)) return;
      const [, , , postId, replyId] = pathname.split('/').map(decodeURIComponent);
      const p = allPosts().find((x) => x.id === postId);
      const reply = editableReply(p, replyId);
      if (!p || !reply) return send(res, 'Niet gevonden', 404);
      return send(
        res,
        layout(
          'Reactie bewerken',
          `<section class="panel"><h1>Reactie bewerken</h1><form method="post" action="/admin/reply/${encodeURIComponent(p.id)}/${encodeURIComponent(reply.id)}/edit" class="stack"><input type="hidden" name="revision" value="${postRevision(p)}"><label>Reageert op (naam)<input name="originalReplier" value="${escapeHtml(reply.originalReplier || p.author)}" maxlength="200" required></label><label>Naam beheerder<input name="author" value="${escapeHtml(reply.author || 'Beheerder')}" maxlength="200" required></label><label>Reactie<textarea name="body" rows="6" required>${escapeHtml(reply.body)}</textarea></label><div class="form-actions"><button>Reactie bijwerken</button><a class="button secondary" href="/posts/${encodeURIComponent(p.id)}">Annuleren</a></div></form></section>`,
          { admin: true, robots: 'noindex, nofollow' },
        ),
      );
    }
    if (method === 'POST' && /^\/admin\/reply\/[^/]+\/[^/]+\/edit$/.test(pathname)) {
      if (requireAdmin(req, res)) return;
      const [, , , postId, replyId] = pathname.split('/').map(decodeURIComponent);
      const body = await collect(req);
      const posts = postsForEdit(postId);
      const p = posts.find((x) => x.id === postId);
      const reply = editableReply(p, replyId);
      if (!p || !reply) return send(res, 'Niet gevonden', 404);
      if (body.revision !== postRevision(p)) return editConflict(req, res, body, postId, replyId);
      Object.assign(reply, {
        originalReplier: (body.originalReplier || p.author).trim(),
        author: body.author.trim(),
        body: body.body,
        updated_at: new Date().toISOString(),
      });
      p.updated_at = new Date().toISOString();
      savePosts(posts);
      return redirect(res, `/posts/${encodeURIComponent(postId)}`);
    }
    if (method === 'POST' && /^\/admin\/reply\/[^/]+\/[^/]+\/delete$/.test(pathname)) {
      if (requireAdmin(req, res)) return;
      const [, , , postId, replyId] = pathname.split('/').map(decodeURIComponent);
      const body = await readForm(req);
      const posts = postsForEdit(postId);
      const p = posts.find((x) => x.id === postId);
      if (!p) return send(res, 'Niet gevonden', 404);
      if (!editableReply(p, replyId)) return send(res, 'Geen unieke reactie gevonden.', 404);
      const index = p.replies.findIndex((reply) => reply.id === replyId);
      if (index < 0) return send(res, 'Niet gevonden', 404);
      if (body.revision !== postRevision(p)) return editConflict(req, res, body, postId, replyId);
      p.replies.splice(index, 1);
      p.updated_at = new Date().toISOString();
      savePosts(posts);
      return redirect(res, `/posts/${encodeURIComponent(postId)}`);
    }
    if (method === 'POST' && /^\/admin\/reply\/[^/]+$/.test(pathname)) {
      if (requireAdmin(req, res)) return;
      const id = decodeURIComponent(pathname.split('/').pop());
      const body = await collect(req);
      const posts = postsForEdit(id);
      const post = posts.find((item) => item.id === id);
      if (!post) return send(res, 'Niet gevonden', 404);
      const timestamp = new Date().toISOString();
      post.replies.push({
        id: crypto.randomBytes(6).toString('base64url'),
        originalReplier: (body.originalReplier || post.author).trim(),
        author: body.author.trim(),
        body: body.body,
        created_at: timestamp,
      });
      post.updated_at = timestamp;
      savePosts(posts);
      return redirect(res, `/posts/${encodeURIComponent(id)}`);
    }
    if (method === 'GET' && /^\/admin\/delete\/[^/]+$/.test(pathname)) {
      if (requireAdmin(req, res)) return;
      const post = store.getPost(decodeURIComponent(pathname.split('/').pop()));
      if (!post) return send(res, 'Niet gevonden', 404);
      return send(
        res,
        layout('Verhaal verwijderen', deleteStoryPage(post), {
          admin: true,
          robots: 'noindex, nofollow',
          siteUrl: getSiteUrl(req),
        }),
      );
    }
    if (method === 'POST' && /^\/admin\/delete\/[^/]+$/.test(pathname)) {
      if (requireAdmin(req, res)) return;
      const id = decodeURIComponent(pathname.split('/').pop());
      const body = await readForm(req);
      const post = store.getPost(id);
      if (!post) return send(res, 'Niet gevonden', 404);
      if (body.confirmation !== 'yes')
        return send(res, 'Bevestig het verwijderen via de knop bij het verhaal.', 400);
      if (allPosts().length <= 1)
        return unsavedPage(req, res, {
          status: 409,
          title: 'Laatste verhaal',
          heading: 'Het laatste verhaal blijft staan',
          message:
            'Een productie-installatie start alleen met een gevuld archief. Voeg eerst een ander verhaal toe als je dit verhaal wilt verwijderen.',
          href: `/posts/${encodeURIComponent(id)}`,
          linkText: 'Terug naar het verhaal',
        });
      if (body.revision !== postRevision(post))
        return unsavedPage(req, res, {
          status: 409,
          title: 'Verhaal gewijzigd',
          heading: 'Dit verhaal is intussen gewijzigd',
          message: 'Bekijk de laatste versie voordat je het verwijdert. Er is niets verwijderd.',
          href: `/admin/delete/${encodeURIComponent(id)}`,
          linkText: 'Opnieuw bekijken',
        });
      // Untouched stories stay the same frozen records, so legacy replies elsewhere are kept.
      savePosts(allPosts().filter((item) => item.id !== id));
      removePostRead(id);
      removeRecognitions(id);
      return redirect(res, '/admin');
    }
    if (method === 'GET' && /^\/admin\/edit\/[^/]+$/.test(pathname)) {
      if (requireAdmin(req, res)) return;
      const id = decodeURIComponent(pathname.split('/').pop());
      const p = allPosts().find((x) => x.id === id);
      if (!p) return send(res, 'Niet gevonden', 404);
      return send(
        res,
        layout('Bewerken', adminPostForm(p, { recognitions: recognitionCount(id) }), {
          admin: true,
          robots: 'noindex, nofollow',
        }),
      );
    }
    if (method === 'POST' && /^\/admin\/edit\/[^/]+$/.test(pathname)) {
      if (requireAdmin(req, res)) return;
      const id = decodeURIComponent(pathname.split('/').pop());
      const body = await collect(req);
      const posts = postsForEdit(id);
      const post = posts.find((item) => item.id === id);
      if (!post) return send(res, 'Niet gevonden', 404);
      if (body.revision !== postRevision(post)) return editConflict(req, res, body, id);
      const recognitions = recognitionsFrom(body, pathname);
      Object.assign(post, {
        author: body.author.trim(),
        title: body.title.trim(),
        body: body.body,
        labels: parseLabels(body.labels),
        updated_at: new Date().toISOString(),
      });
      savePosts(posts);
      if (changedRecognitions(body, recognitions)) setRecognitionCount(id, recognitions);
      return redirect(res, `/posts/${encodeURIComponent(id)}`);
    }
    if (method === 'GET' && pathname === '/admin/verhalen') {
      if (requireAdmin(req, res)) return;
      const q = (req.urlObj.searchParams.get('q') || '').trim().slice(0, 200);
      const needle = normalizeSearch(q);
      const added = (post) => Date.parse(post.created_at) || 0;
      const stories = allPosts()
        .filter(
          (post) =>
            !needle ||
            normalizeSearch(`${post.title} ${post.author} ${post.labels.join(' ')}`).includes(
              needle,
            ),
        )
        .sort((a, b) => added(b) - added(a) || a.title.localeCompare(b.title, 'nl'));
      const pages = Math.max(1, Math.ceil(stories.length / STORIES_PER_PAGE));
      const page = Math.min(
        pages,
        Math.max(1, Number.parseInt(req.urlObj.searchParams.get('page') || '1', 10) || 1),
      );
      const reads = new Map(getStats().postReads.map((post) => [post.id, post.read_count]));
      return send(
        res,
        layout(
          'Alle verhalen',
          adminStoriesPage({
            stories: stories.slice((page - 1) * STORIES_PER_PAGE, page * STORIES_PER_PAGE),
            total: stories.length,
            q,
            page,
            pages,
            reads,
            recognitions: recognitionCount,
            back: `/admin/verhalen${req.urlObj.search}`,
          }),
          { admin: true, robots: 'noindex, nofollow', siteUrl: getSiteUrl(req) },
        ),
      );
    }
    if (method === 'POST' && /^\/admin\/herkenningen\/[^/]+$/.test(pathname)) {
      if (requireAdmin(req, res)) return;
      const id = decodeURIComponent(pathname.split('/').pop());
      const body = await readForm(req);
      // Only back to the overview, never to an address supplied from elsewhere.
      const back = /^\/admin\/verhalen(?:\?[^#]*)?$/.test(body.back || '')
        ? body.back
        : '/admin/verhalen';
      if (!store.getPost(id)) return send(res, 'Niet gevonden', 404);
      const recognitions = recognitionsFrom(body, pathname, back);
      if (changedRecognitions(body, recognitions)) setRecognitionCount(id, recognitions);
      return redirect(res, `${back}#verhaal-${encodeURIComponent(id)}`, 303);
    }
  }
  return async (req, res, method) => {
    const pathname = req.urlObj.pathname;
    if (
      pathname !== '/login' &&
      pathname !== '/logout' &&
      pathname !== '/admin' &&
      !pathname.startsWith('/admin/')
    )
      return false;
    await route(req, res, method);
    return res.writableEnded;
  };
}
module.exports = { createAdminRoutes };
