const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { replyAnchor, replyKey } = require('../src/reading');

async function fixture(t, posts) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hyper-review-http-'));
  process.env.DATA_DIR = dir;
  process.env.SESSION_SECRET = 'review-test-secret-'.repeat(4);
  delete process.env.SITE_URL;
  delete require.cache[require.resolve('../src/store')];
  delete require.cache[require.resolve('../src/server')];
  const store = require('../src/store');
  store.saveAdmin('admin', 'review-test-password');
  store.savePosts(posts);
  const { server } = require('../src/server');
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const login = await fetch(base + '/login', {
    method: 'POST',
    body: new URLSearchParams({ username: 'admin', password: 'review-test-password' }),
    redirect: 'manual',
  });
  assert.equal(login.status, 302);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const revision = async (route) =>
    (await (await fetch(base + route, { headers: { cookie } })).text()).match(
      /name="revision" value="([^"]+)"/,
    )[1];
  return { store, base, cookie, revision, dir };
}
test('reply edit and delete encode archived IDs, trim names, and remove only the intended reply', async (t) => {
  const ids = ['a%20b', 'story €1'];
  const { store, base, cookie, revision } = await fixture(
    t,
    ids.map((id) => ({
      id,
      title: 'Archief',
      body: 'Tekst',
      replies: [
        { id: 'first', body: 'Eerste' },
        { id: 'second', body: 'Tweede' },
      ],
    })),
  );
  for (const id of ids) {
    const editor = `/admin/reply/${encodeURIComponent(id)}/first/edit`;
    const edit = await fetch(base + editor, {
      method: 'POST',
      headers: { cookie },
      body: new URLSearchParams({
        revision: await revision(editor),
        originalReplier: '  Origineel  ',
        author: '  Beheerder  ',
        body: 'Bijgewerkt',
      }),
      redirect: 'manual',
    });
    assert.equal(edit.status, 302);
    assert.equal(edit.headers.get('location'), '/posts/' + encodeURIComponent(id));
    assert.equal((await fetch(base + edit.headers.get('location'))).status, 200);
    assert.equal(store.getPost(id).replies[0].author, 'Beheerder');
    assert.equal(store.getPost(id).replies[0].originalReplier, 'Origineel');
    const remove = await fetch(base + editor.replace('/edit', '/delete'), {
      method: 'POST',
      headers: { cookie },
      body: new URLSearchParams({ revision: await revision(editor) }),
      redirect: 'manual',
    });
    assert.equal(remove.status, 302);
    assert.equal(remove.headers.get('location'), '/posts/' + encodeURIComponent(id));
    assert.deepEqual(
      store.getPost(id).replies.map((reply) => reply.id),
      ['second'],
    );
  }
});
test('missing and stale revisions fail closed for stories, reply edits and reply deletion', async (t) => {
  const { store, base, cookie, revision } = await fixture(t, [
    {
      id: 'one',
      title: 'Origineel',
      author: 'Auteur',
      body: 'Tekst',
      replies: [{ id: 'reply', body: 'Antwoord' }],
    },
  ]);
  const headers = { cookie };
  const missingStory = await fetch(base + '/admin/edit/one', {
    method: 'POST',
    headers,
    body: new URLSearchParams({ title: 'Concept', author: 'Auteur', body: 'Mijn concept' }),
  });
  assert.equal(missingStory.status, 409);
  assert.match(await missingStory.text(), /Mijn concept/);
  const missingReply = await fetch(base + '/admin/reply/one/reply/edit', {
    method: 'POST',
    headers,
    body: new URLSearchParams({
      originalReplier: 'Oorsprong',
      author: 'Beheerder',
      body: 'Reactieconcept',
    }),
  });
  assert.equal(missingReply.status, 409);
  assert.match(await missingReply.text(), /Oorsprong/);
  const old = await revision('/admin/reply/one/reply/edit');
  const edited = store.postsForEdit();
  edited[0].body = 'Andere tab';
  store.savePosts(edited);
  for (const body of [new URLSearchParams(), new URLSearchParams({ revision: old })]) {
    const remove = await fetch(base + '/admin/reply/one/reply/delete', {
      method: 'POST',
      headers,
      body,
    });
    assert.equal(remove.status, 409);
  }
  assert.equal(store.getPost('one').title, 'Origineel');
  assert.equal(store.getPost('one').replies[0].body, 'Antwoord');
});
test('legacy id-less reply anchors remain stable and have no broken administration controls', async (t) => {
  const reply = { author: 'Lezer', body: 'Oude reactie' };
  const { base, cookie } = await fixture(t, [
    {
      id: 'legacy',
      title: 'Oud verhaal',
      replies: [reply, { id: 'valid', body: 'Nieuwere reactie' }],
    },
  ]);
  const html = await (await fetch(base + '/posts/legacy', { headers: { cookie } })).text();
  assert.ok(html.includes(`id="${replyAnchor(replyKey(reply, 0))}"`));
  assert.doesNotMatch(html, /\/undefined\//);
  assert.equal((html.match(/Reactie bewerken<\/a>/g) || []).length, 1);
});

test('legacy duplicate and numeric reply IDs stay public without ambiguous administration controls', async (t) => {
  const { base, cookie, dir } = await fixture(t, [{ id: 'legacy', title: 'Archief' }]);
  const file = path.join(dir, 'hyperpedia-posts.json');
  const content = JSON.stringify({
    posts: [
      {
        id: 'legacy',
        title: 'Archief',
        replies: [
          { id: 'same', body: 'Eerste antwoord' },
          { id: 'same', body: 'Tweede antwoord' },
          { id: 42, body: 'Numeriek antwoord' },
          { id: '42', body: 'Dezelfde tekstuele sleutel' },
        ],
      },
    ],
  });
  fs.writeFileSync(file, content);
  for (const headers of [{}, { cookie }]) {
    const response = await fetch(base + '/posts/legacy', { headers });
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /Eerste antwoord/);
    assert.match(html, /Tweede antwoord/);
    assert.match(html, /Numeriek antwoord/);
    assert.doesNotMatch(html, /Reactie bewerken<\/a>/);
    assert.ok(html.includes(`id="${replyAnchor('id-42')}"`));
  }
  assert.equal(
    (await fetch(base + '/admin/reply/legacy/same/edit', { headers: { cookie } })).status,
    404,
  );
  assert.equal(
    (await fetch(base + '/admin/reply/legacy/same/delete', { method: 'POST', headers: { cookie } }))
      .status,
    404,
  );
  assert.equal(fs.readFileSync(file, 'utf8'), content);
});
test('clearing a read counter requires a separate confirmation and preserves the story', async (t) => {
  const { store, base, cookie } = await fixture(t, [{ id: 'one', title: 'Een verhaal' }]);
  store.recordPostRead('one');
  const route = '/admin/read-metrics/one/purge';
  const page = await fetch(base + route, { headers: { cookie } });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Leesteller wissen\?/);
  assert.equal(store.getStats().readCount, 1);
  assert.equal((await fetch(base + route, { method: 'POST', headers: { cookie } })).status, 400);
  assert.equal(store.getStats().readCount, 1);
  const confirmed = await fetch(base + route, {
    method: 'POST',
    headers: { cookie },
    body: new URLSearchParams({ confirmation: 'yes' }),
    redirect: 'manual',
  });
  assert.equal(confirmed.status, 302);
  assert.equal(store.getStats().readCount, 0);
  assert.equal(store.getPost('one').title, 'Een verhaal');
});

test('untouched legacy reply IDs cannot block unrelated administrator writes', async (t) => {
  const { store, base, cookie, revision, dir } = await fixture(t, [
    { id: 'clean', title: 'Clean', author: 'Auteur', body: 'Original' },
  ]);
  const legacy = {
    id: 'legacy',
    title: 'Oud verhaal',
    replies: [
      { id: 'duplicate', body: 'Eerste' },
      { id: 'duplicate', body: 'Tweede' },
      { id: 42, body: 'Numeriek' },
    ],
  };
  const file = path.join(dir, 'hyperpedia-posts.json');
  fs.writeFileSync(file, JSON.stringify({ posts: [...store.allPosts(), legacy] }));
  const headers = { cookie };
  const edit = await fetch(base + '/admin/edit/clean', {
    method: 'POST',
    headers,
    redirect: 'manual',
    body: new URLSearchParams({
      revision: await revision('/admin/edit/clean'),
      title: 'Edited',
      author: 'Auteur',
      body: 'Edited text',
    }),
  });
  assert.equal(edit.status, 302);
  assert.equal(store.getPost('clean').title, 'Edited');
  const reply = await fetch(base + '/admin/reply/clean', {
    method: 'POST',
    headers,
    redirect: 'manual',
    body: new URLSearchParams({ originalReplier: 'Auteur', author: 'Beheerder', body: 'A reply' }),
  });
  assert.equal(reply.status, 302);
  const create = await fetch(base + '/admin/posts', {
    method: 'POST',
    headers,
    redirect: 'manual',
    body: new URLSearchParams({ title: 'New story', author: 'Auteur', body: 'New text' }),
  });
  assert.equal(create.status, 302);
  assert.equal(store.allPosts().length, 3);
  assert.deepEqual(store.getPost('legacy').replies, legacy.replies);
  assert.deepEqual(
    JSON.parse(fs.readFileSync(file)).posts.find((post) => post.id === 'legacy').replies,
    legacy.replies,
  );
  const before = fs.readFileSync(file);
  const changedLegacy = store.postsForEdit('legacy');
  changedLegacy.find((post) => post.id === 'legacy').title = 'Changed';
  assert.throws(() => store.savePosts(changedLegacy), /reactie-ID/);
  const newInvalid = store.postsForEdit(null);
  newInvalid.push({ id: 'invalid-new', replies: [{ id: 42 }] });
  assert.throws(() => store.savePosts(newInvalid), /reactie-ID/);
  assert.deepEqual(fs.readFileSync(file), before);
});

test('editing a legacy story explains rejected writes with 422 and preserves every data file', async (t) => {
  const { store, base, cookie, revision, dir } = await fixture(t, [
    { id: 'legacy', title: 'Oud verhaal', author: 'Auteur', body: 'Originele tekst' },
  ]);
  const file = path.join(dir, 'hyperpedia-posts.json');
  const posts = store.postsForEdit();
  posts[0].replies = [
    { id: 'duplicate', body: 'Eerste reactie' },
    { id: 'duplicate', body: 'Tweede reactie' },
    { id: 42, body: 'Numerieke sleutel' },
    { id: 'unique', body: 'Unieke reactie' },
  ];
  fs.writeFileSync(file, JSON.stringify({ posts }));
  const before = new Map(
    fs.readdirSync(dir).map((name) => [name, fs.readFileSync(path.join(dir, name))]),
  );
  const currentRevision = await revision('/admin/edit/legacy');
  const actions = [
    [
      '/admin/edit/legacy',
      { revision: currentRevision, title: 'Nieuwe titel', author: 'Auteur', body: 'Concept' },
    ],
    [
      '/admin/reply/legacy',
      { author: 'Beheerder', originalReplier: 'Auteur', body: 'Nieuwe reactie' },
    ],
    ['/admin/reply/legacy/unique/delete', { revision: currentRevision }],
  ];
  for (const [route, fields] of actions) {
    const response = await fetch(base + route, {
      method: 'POST',
      headers: { cookie },
      body: new URLSearchParams(fields),
      redirect: 'manual',
    });
    assert.equal(response.status, 422, route);
    const message = await response.text();
    assert.match(message, /reactie-ID’s/);
    assert.match(message, /Je wijziging is niet opgeslagen/);
    assert.match(message, /npm run check:data/);
    assert.doesNotMatch(message, /Er ging iets mis/);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('x-robots-tag'), 'noindex');
    assert.deepEqual(fs.readdirSync(dir).sort(), [...before.keys()].sort());
    for (const [name, bytes] of before)
      assert.deepEqual(fs.readFileSync(path.join(dir, name)), bytes);
    assert.equal(store.getPost('legacy').title, 'Oud verhaal');
    assert.deepEqual(store.getPost('legacy').replies, posts[0].replies);
  }
});
test('public counters require an explicit first-party consent signal, deduplicate repeats and rate limit bursts', async (t) => {
  const { store, base, dir } = await fixture(
    t,
    Array.from({ length: 32 }, (_, index) => ({ id: 'story-' + index })),
  );
  const url = base + '/posts/story-0/read';
  assert.equal((await fetch(url, { method: 'POST' })).status, 403);
  assert.equal(
    (await fetch(url, { method: 'POST', headers: { 'x-hyperpedia-consent': 'statistics' } }))
      .status,
    403,
  );
  const headers = { origin: base, 'x-hyperpedia-consent': 'statistics' };
  const first = await fetch(url, { method: 'POST', headers });
  assert.deepEqual(await first.json(), { ok: true, counted: true });
  for (let index = 0; index < 300; index++) {
    const repeated = await fetch(url, { method: 'POST', headers });
    assert.equal((await repeated.json()).counted, false);
  }
  assert.equal(store.getStats().readCount, 1);
  assert.equal(fs.existsSync(path.join(dir, 'hyperpedia-read-metrics.json')), false);
  for (let index = 1; index < 30; index++)
    assert.equal(
      (await fetch(`${base}/posts/story-${index}/read`, { method: 'POST', headers })).status,
      200,
    );
  const limited = await fetch(base + '/posts/story-30/read', { method: 'POST', headers });
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
  assert.equal(store.getStats().readCount, 30);
});

test('deleting a story needs confirmation and the current revision, and leaves no read total behind', async (t) => {
  const { store, base, cookie, dir } = await fixture(t, [
    { id: 'gone €1', title: 'Te verwijderen', author: 'Lezer', replies: [{ body: 'Oud' }] },
  ]);
  // Untouched legacy reply IDs elsewhere must not block the deletion.
  const legacy = { id: 'legacy', title: 'Ouder verhaal', replies: [{ id: 7, body: 'Numeriek' }] };
  fs.writeFileSync(
    path.join(dir, 'hyperpedia-posts.json'),
    JSON.stringify({ posts: [...store.allPosts(), legacy] }),
  );
  const route = `/admin/delete/${encodeURIComponent('gone €1')}`;
  const story = await (
    await fetch(`${base}/posts/${encodeURIComponent('gone €1')}`, { headers: { cookie } })
  ).text();
  assert.ok(story.includes(`href="${route}"`));
  const page = await fetch(base + route, { headers: { cookie } });
  assert.equal(page.status, 200);
  const confirmation = await page.text();
  assert.match(confirmation, /Verhaal verwijderen\?/);
  assert.match(confirmation, /back-ups/);
  const revision = confirmation.match(/name="revision" value="([^"]+)"/)[1];
  store.recordPostRead('gone €1');
  store.flushReadMetrics();
  const post = (body) =>
    fetch(base + route, { method: 'POST', headers: { cookie }, body, redirect: 'manual' });
  assert.equal((await post(new URLSearchParams({ revision }))).status, 400);
  const stale = await post(new URLSearchParams({ revision: 'old', confirmation: 'yes' }));
  assert.equal(stale.status, 409);
  assert.match(await stale.text(), /Er is niets verwijderd/);
  assert.equal(store.allPosts().length, 2);
  const deleted = await post(new URLSearchParams({ revision, confirmation: 'yes' }));
  assert.equal(deleted.status, 302);
  assert.equal(deleted.headers.get('location'), '/admin');
  assert.deepEqual(
    store.allPosts().map((item) => item.id),
    ['legacy'],
  );
  assert.equal(store.allPosts()[0].replies[0].id, 7);
  const metrics = JSON.parse(fs.readFileSync(path.join(dir, 'hyperpedia-read-metrics.json')));
  assert.equal(Object.hasOwn(metrics.posts, 'gone €1'), false);
  assert.equal((await fetch(`${base}/posts/${encodeURIComponent('gone €1')}`)).status, 404);
  assert.equal(
    (
      await fetch(base + route, {
        method: 'POST',
        body: new URLSearchParams({ revision }),
        redirect: 'manual',
      })
    ).status,
    302,
    'Deleting requires an administrator',
  );
});

test('rejected administrator forms explain why and keep the submitted text', async (t) => {
  const { base, cookie, revision } = await fixture(t, [
    { id: 'one', title: 'Een verhaal', author: 'Lezer', body: 'Tekst' },
    { id: 'two', title: 'Tweede', author: 'Lezer', body: 'Tekst' },
    { id: 'three', title: 'Derde', author: 'Lezer', body: 'Tekst' },
  ]);
  const edit = await fetch(base + '/admin/edit/one', {
    method: 'POST',
    headers: { cookie },
    body: new URLSearchParams({
      revision: await revision('/admin/edit/one'),
      title: 'Nieuwe <titel>',
      author: 'Lezer',
      body: '   ',
    }),
  });
  assert.equal(edit.status, 400);
  assert.match(edit.headers.get('content-type'), /text\/html/);
  const html = await edit.text();
  assert.match(html, /Je wijziging is niet opgeslagen/);
  assert.match(html, /Vul een titel, auteur en tekst in/);
  assert.match(html, /Titel: Nieuwe &lt;titel&gt;/);
  assert.match(html, /href="\/admin\/edit\/one"/);
  const reply = await fetch(base + '/admin/reply/one', {
    method: 'POST',
    headers: { cookie },
    body: new URLSearchParams({ originalReplier: 'x'.repeat(201), author: 'Beheer', body: 'Hoi' }),
  });
  assert.equal(reply.status, 400);
  const replyHtml = await reply.text();
  assert.match(replyHtml, /Namen mogen hoogstens 200 tekens/);
  assert.match(replyHtml, /Naam beheerder: Beheer/);
  assert.match(replyHtml, /href="\/posts\/one"/);
  const paths = await fetch(base + '/admin/leesroutes', {
    method: 'POST',
    headers: { cookie },
    body: new URLSearchParams({
      revision: await revision('/admin/leesroutes'),
      title: 'Dubbel',
      post1: 'one',
      post2: 'one',
      post3: 'two',
    }),
  });
  assert.equal(paths.status, 400);
  const pathsHtml = await paths.text();
  assert.match(pathsHtml, /Kies drie tot vijf verschillende, bestaande verhalen/);
  assert.match(pathsHtml, /Verhalen: one, one, two/);
  const anonymous = await fetch(base + '/admin/edit/one', {
    method: 'POST',
    body: new URLSearchParams({ title: '', body: '', author: '' }),
    redirect: 'manual',
  });
  assert.equal(anonymous.status, 302, 'Visitors without a session never see form details');
});

test('an expired administrator session keeps the submitted text instead of discarding it', async (t) => {
  const { store, base, cookie, revision } = await fixture(t, [
    { id: 'one', title: 'Een verhaal', author: 'Lezer', body: 'Tekst' },
  ]);
  const current = await revision('/admin/edit/one');
  // The signed cookie stays genuine while its server-side session is gone, as after a restart.
  await fetch(base + '/logout', { method: 'POST', headers: { cookie }, redirect: 'manual' });
  const response = await fetch(base + '/admin/edit/one', {
    method: 'POST',
    headers: { cookie },
    body: new URLSearchParams({
      revision: current,
      title: 'Een verhaal',
      author: 'Lezer',
      body: 'Mijn lange <bewerking>',
    }),
    redirect: 'manual',
  });
  assert.equal(response.status, 401);
  const html = await response.text();
  assert.match(html, /Je beheersessie is verlopen/);
  assert.match(html, /Mijn lange &lt;bewerking&gt;/);
  assert.match(html, /href="\/login"/);
  assert.doesNotMatch(html, /Uitloggen/);
  assert.equal(store.allPosts()[0].body, 'Tekst');
  const forged = await fetch(base + '/admin/edit/one', {
    method: 'POST',
    headers: { cookie: `hyperpedia_session=${'a'.repeat(64)}.${'b'.repeat(64)}` },
    body: new URLSearchParams({ body: 'x' }),
    redirect: 'manual',
  });
  assert.equal(forged.status, 302, 'Only genuine cookies get the draft page');
});

test('public pages may be cached at the edge for five minutes, private and failed ones never', async (t) => {
  const { base, cookie } = await fixture(t, [
    { id: 'one', title: 'Een verhaal', author: 'Lezer', body: 'Tekst' },
    { id: 'two', title: 'Tweede', author: 'Lezer', body: 'Tekst' },
  ]);
  const edge = async (route, headers = {}) => {
    const response = await fetch(base + route, { headers, redirect: 'manual' });
    return [response.status, response.headers.get('cloudflare-cdn-cache-control')];
  };
  for (const route of ['/', '/posts/one', '/leesroutes', '/sitemap.xml', '/llms.txt'])
    assert.deepEqual(await edge(route), [200, 'max-age=300'], route);
  assert.equal((await fetch(base + '/')).headers.get('cache-control'), 'no-cache');
  assert.deepEqual(await edge('/posts/one', { cookie }), [200, null]);
  assert.deepEqual(await edge('/admin', { cookie }), [200, null]);
  assert.deepEqual(await edge('/posts/missing'), [404, null]);
  assert.deepEqual(await edge('/healthz'), [200, null]);
  assert.deepEqual(await edge('/login'), [200, null]);
  const read = await fetch(base + '/posts/one/read', {
    method: 'POST',
    headers: { origin: base, 'x-hyperpedia-consent': 'statistics' },
  });
  assert.equal(read.headers.get('cloudflare-cdn-cache-control'), null);
});

test('the last story cannot be deleted, because a production start requires an archive', async (t) => {
  const { store, base, cookie } = await fixture(t, [
    { id: 'only', title: 'Enige', author: 'Lezer', body: 'Tekst' },
  ]);
  const page = await (await fetch(base + '/admin/delete/only', { headers: { cookie } })).text();
  const revision = page.match(/name="revision" value="([^"]+)"/)[1];
  const response = await fetch(base + '/admin/delete/only', {
    method: 'POST',
    headers: { cookie },
    body: new URLSearchParams({ revision, confirmation: 'yes' }),
  });
  assert.equal(response.status, 409);
  assert.match(await response.text(), /Het laatste verhaal blijft staan/);
  assert.equal(store.allPosts().length, 1);
});

test('the first save retires the legacy archive file, whose bytes stay in the backups', async (t) => {
  const { store, base, cookie, revision, dir } = await fixture(t, [
    { id: 'keep', title: 'Blijft', author: 'Lezer', body: 'Tekst' },
    { id: 'gone', title: 'Weg', author: 'Lezer', body: 'PRIVATE-TEXT' },
  ]);
  const current = path.join(dir, 'hyperpedia-posts.json');
  const legacy = path.join(dir, 'hyper-posts.json');
  fs.renameSync(current, legacy);
  assert.equal(store.allPosts().length, 2, 'The legacy file is still read');
  const response = await fetch(base + '/admin/delete/gone', {
    method: 'POST',
    headers: { cookie },
    body: new URLSearchParams({
      revision: await revision('/admin/delete/gone'),
      confirmation: 'yes',
    }),
    redirect: 'manual',
  });
  assert.equal(response.status, 302);
  assert.equal(fs.existsSync(legacy), false);
  assert.doesNotMatch(fs.readFileSync(current, 'utf8'), /PRIVATE-TEXT/);
  assert.match(fs.readFileSync(`${current}.bak`, 'utf8'), /PRIVATE-TEXT/);
});

test('an expired session never shows a draft for delete, purge or reset forms', async (t) => {
  const { base, cookie, revision } = await fixture(t, [
    {
      id: 'one',
      title: 'Een verhaal',
      author: 'Lezer',
      body: 'Tekst',
      replies: [{ id: 'r1', body: 'Hoi' }],
    },
    { id: 'two', title: 'Tweede', author: 'Lezer', body: 'Tekst' },
  ]);
  const current = await revision('/admin/edit/one');
  await fetch(base + '/logout', { method: 'POST', headers: { cookie }, redirect: 'manual' });
  for (const route of [
    '/admin/reply/one/r1/delete',
    '/admin/delete/one',
    '/admin/read-metrics/one/purge',
    '/admin/leesroutes/reset',
  ]) {
    const response = await fetch(base + route, {
      method: 'POST',
      headers: { cookie },
      body: new URLSearchParams({ revision: current, confirmation: 'yes' }),
      redirect: 'manual',
    });
    assert.equal(response.status, 401, route);
    assert.doesNotMatch(await response.text(), /Jouw invoer/, route);
  }
  const reply = await fetch(base + '/admin/reply/one', {
    method: 'POST',
    headers: { cookie },
    body: new URLSearchParams({ author: 'Beheer', body: 'Mijn reactie' }),
    redirect: 'manual',
  });
  assert.equal(reply.status, 401);
  assert.match(await reply.text(), /Naam beheerder: Beheer/);
});

test('stories added by an administrator open the archive list with a "Nieuw" label', async (t) => {
  const { base, cookie } = await fixture(t, [
    { id: 'bos', title: 'Bos', body: 'Tekst', created_at: '2026-07-21T12:00:00.000Z' },
    { id: 'aarde', title: 'Aarde', body: 'Tekst', created_at: '2026-10-14T21:40:41.594Z' },
    { id: 'oud', title: 'Oud verhaal', body: 'Tekst' },
  ]);
  const add = async (title) => {
    const response = await fetch(base + '/admin/posts', {
      method: 'POST',
      headers: { cookie },
      body: new URLSearchParams({ title, author: 'Lezer', body: 'Een nieuw verhaal.' }),
      redirect: 'manual',
    });
    assert.equal(response.status, 302);
  };
  // Only the archive list; the daily carousel above it reuses the same cards.
  const cards = async () =>
    (await (await fetch(base + '/')).text())
      .match(/<section class="stories-index"[\s\S]*?<\/section>/)[0]
      .match(/<article class="card"[\s\S]*?<\/article>/g);
  const titles = async () => (await cards()).map((card) => card.match(/<h3><a [^>]*>([^<]+)</)[1]);
  assert.deepEqual(await titles(), ['Aarde', 'Bos', 'Oud verhaal']);
  await add('Zweten in de nacht');
  await add('Adem tellen');
  assert.deepEqual(await titles(), [
    'Adem tellen',
    'Zweten in de nacht',
    'Aarde',
    'Bos',
    'Oud verhaal',
  ]);
  const labelled = (await cards()).map((card) =>
    card.includes('<span class="new-badge">Nieuw</span>'),
  );
  assert.deepEqual(labelled, [true, true, false, false, false]);
});

test('a new story with a title already in the archive asks for confirmation and keeps the form', async (t) => {
  const { store, base, cookie } = await fixture(t, [
    { id: 'bestaand', title: 'Kortademig na het sporten', author: 'Anna', body: 'Oud verhaal' },
  ]);
  const add = (fields) =>
    fetch(base + '/admin/posts', {
      method: 'POST',
      headers: { cookie },
      body: new URLSearchParams({ author: 'Lezer', body: 'Een <nieuw> verhaal.', ...fields }),
      redirect: 'manual',
    });
  // Case, accents, spacing and punctuation do not make a title different.
  const blocked = await add({ title: '  KORTADÉMIG na  het sporten! ', labels: 'adem, sport' });
  assert.equal(blocked.status, 409);
  const html = await blocked.text();
  assert.match(html, /class="duplicate-warning field-wide" role="alert"/);
  assert.match(
    html,
    /<a href="\/posts\/bestaand" target="_blank" rel="noopener">Kortademig na het sporten/,
  );
  assert.match(html, /name="allowDuplicateTitle" value="yes"/);
  assert.match(html, /value=" {2}KORTADÉMIG na {2}het sporten! "/);
  assert.match(html, /value="adem, sport"/);
  assert.match(html, /Een &lt;nieuw&gt; verhaal\.<\/textarea>/);
  assert.match(html, /robots" content="noindex, nofollow"/);
  assert.equal(store.allPosts().length, 1);
  // Ticking the box adds it anyway; a different title never asks.
  const allowed = await add({ title: 'Kortademig na het sporten', allowDuplicateTitle: 'yes' });
  assert.equal(allowed.status, 302);
  assert.equal((await add({ title: 'Kortademig na het zwemmen' })).status, 302);
  assert.equal(store.allPosts().length, 3);
  // A just-added story marks its page, so the browser can drop its "Nieuw" label once read.
  const page = await (await fetch(base + allowed.headers.get('location'))).text();
  assert.match(page, /data-new-story="[^"]+"/);
  assert.doesNotMatch(await (await fetch(base + '/posts/bestaand')).text(), /data-new-story/);
});
