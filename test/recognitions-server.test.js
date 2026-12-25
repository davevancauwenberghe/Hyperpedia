const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

async function fixture(t, posts) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hyper-recognitions-'));
  process.env.DATA_DIR = dir;
  process.env.SESSION_SECRET = 'recognitions-test-secret-'.repeat(3);
  delete process.env.SITE_URL;
  delete require.cache[require.resolve('../src/store')];
  delete require.cache[require.resolve('../src/server')];
  const store = require('../src/store');
  store.saveAdmin('admin', 'recognitions-test-password');
  store.savePosts(posts);
  const { server } = require('../src/server');
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const recognise = (id, headers = { accept: 'application/json' }) =>
    fetch(`${base}/posts/${encodeURIComponent(id)}/herken`, {
      method: 'POST',
      headers,
      redirect: 'manual',
    });
  const login = async () => {
    const response = await fetch(base + '/login', {
      method: 'POST',
      body: new URLSearchParams({ username: 'admin', password: 'recognitions-test-password' }),
      redirect: 'manual',
    });
    return response.headers.get('set-cookie').split(';')[0];
  };
  return { store, base, recognise, login };
}
const stories = (count) =>
  Array.from({ length: count }, (_, i) => ({
    id: `verhaal-${i}`,
    title: `Verhaal ${String(i).padStart(2, '0')}`,
    author: 'Auteur',
    body: 'Tekst',
    labels: ['adem'],
    replies: i ? [] : [{ id: 'r', author: 'Lezer', body: 'Herkenbaar' }],
  }));

test('"Ik herken dit" counts once per reader and shows on the story, its card and its data', async (t) => {
  const { store, base, recognise } = await fixture(t, stories(12));
  const story = await (await fetch(`${base}/posts/verhaal-0`)).text();
  assert.match(story, /<form method="post" action="\/posts\/verhaal-0\/herken" data-recognize/);
  assert.match(story, /Herken je je in dit verhaal\?/);
  // Before the replies, right after the story text.
  assert.ok(story.indexOf('id="herkenning"') < story.indexOf('class="replies"'));
  const first = await recognise('verhaal-0');
  assert.deepEqual(await first.json(), { ok: true, counted: true, count: 1 });
  // A repeat from the same connection is not counted again.
  assert.deepEqual(await (await recognise('verhaal-0')).json(), {
    ok: true,
    counted: false,
    count: 1,
  });
  // Without JavaScript the form returns to the story.
  const form = await recognise('verhaal-1', {});
  assert.equal(form.status, 303);
  assert.equal(form.headers.get('location'), '/posts/verhaal-1#herkenning');
  assert.equal(store.recognitionCount('verhaal-1'), 1);
  assert.match(await (await fetch(`${base}/posts/verhaal-1`)).text(), /1 lezer herkent dit/);
  // Unknown stories, other sites and oversized bodies are refused.
  assert.equal((await recognise('bestaat-niet')).status, 404);
  const crossSite = await recognise('verhaal-2', {
    accept: 'application/json',
    origin: 'https://other.example',
  });
  assert.equal(crossSite.status, 403);
  const large = await fetch(`${base}/posts/verhaal-2/herken`, {
    method: 'POST',
    headers: { accept: 'application/json' },
    body: 'x'.repeat(2048),
  });
  assert.equal(large.status, 413);
  assert.equal(store.recognitionCount('verhaal-2'), 0);
  // At most ten new recognitions a minute from one connection.
  for (let i = 2; i < 10; i++) assert.equal((await recognise(`verhaal-${i}`)).status, 200);
  const limited = await recognise('verhaal-10');
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
  // Cards show the total with the icon before the replies; the story data carries it too.
  store.setRecognitionCount('verhaal-0', 1234);
  const home = await (await fetch(base)).text();
  const card = home
    .match(/<section class="stories-index"[\s\S]*?<\/section>/)[0]
    .match(/<article class="card" data-story-id="verhaal-0"[\s\S]*?<\/article>/)[0];
  assert.match(
    card,
    /<span class="card-meta"><span class="card-recognitions"><svg class="icon icon-recognize"[\s\S]*?<span aria-hidden="true">1\.234<\/span><span class="visually-hidden">1\.234 lezers herkennen dit<\/span><\/span><span class="reply-count">1 reactie<\/span>/,
  );
  assert.doesNotMatch(
    home.match(/<article class="card" data-story-id="verhaal-11"[\s\S]*?<\/article>/)[0],
    /card-meta/,
  );
  const data = JSON.parse(
    (await (await fetch(`${base}/posts/verhaal-0`)).text()).match(
      /<script type="application\/ld\+json">([\s\S]*?)<\/script>/,
    )[1],
  );
  assert.deepEqual(data.interactionStatistic, {
    '@type': 'InteractionCounter',
    interactionType: 'https://schema.org/LikeAction',
    userInteractionCount: 1234,
  });
});

test('administrators see every story and set "Ik herken dit" totals without undoing readers', async (t) => {
  const { store, base, recognise, login } = await fixture(t, [
    ...stories(3),
    { id: 'zoek', title: 'Tintelingen', author: 'Bram', body: 'Tekst', labels: ['handen'] },
  ]);
  assert.equal((await fetch(base + '/admin/verhalen', { redirect: 'manual' })).status, 302);
  const cookie = await login();
  const admin = (url, init = {}) =>
    fetch(base + url, { ...init, headers: { cookie, ...init.headers }, redirect: 'manual' });
  const overview = await (await admin('/admin/verhalen')).text();
  assert.match(overview, /<h1>Alle verhalen<\/h1>/);
  assert.equal((overview.match(/class="admin-story"/g) || []).length, 4);
  assert.match(overview, /href="\/admin\/edit\/zoek"/);
  assert.match(overview, /href="\/admin\/delete\/zoek"/);
  assert.match(await (await admin('/admin')).text(), /href="\/admin\/verhalen"/);
  // Search covers title, author and themes.
  for (const q of ['tintel', 'BRAM', 'handen']) {
    const found = await (await admin(`/admin/verhalen?q=${q}`)).text();
    assert.equal((found.match(/class="admin-story"/g) || []).length, 1, q);
  }
  // Setting a total from the overview returns to the same place in the list.
  const set = (id, fields) =>
    admin(`/admin/herkenningen/${id}`, {
      method: 'POST',
      body: new URLSearchParams(fields),
    });
  const saved = await set('verhaal-1', {
    recognitions: '40',
    recognitionsWas: '0',
    back: '/admin/verhalen?q=verhaal',
  });
  assert.equal(saved.status, 303);
  assert.equal(saved.headers.get('location'), '/admin/verhalen?q=verhaal#verhaal-verhaal-1');
  assert.equal(store.recognitionCount('verhaal-1'), 40);
  // A reader clicks while the form is open; saving the unchanged value keeps that click.
  await recognise('verhaal-1');
  await set('verhaal-1', { recognitions: '40', recognitionsWas: '40' });
  assert.equal(store.recognitionCount('verhaal-1'), 41);
  // The return address stays inside the overview.
  const elsewhere = await set('verhaal-1', {
    recognitions: '41',
    recognitionsWas: '41',
    back: 'https://other.example/',
  });
  assert.equal(elsewhere.headers.get('location'), '/admin/verhalen#verhaal-verhaal-1');
  for (const value of ['-3', '1e3', '2.5']) {
    const invalid = await set('verhaal-1', { recognitions: value, recognitionsWas: '41' });
    assert.equal(invalid.status, 400, value);
    const page = await invalid.text();
    assert.match(page, /geheel getal van 0 tot 10\.000\.000/);
    // The typed value comes back with the rest of the draft.
    assert.match(page, new RegExp(`Herkenningen: ${value.replace('.', '\\.')}`));
  }
  assert.equal(store.recognitionCount('verhaal-1'), 41);
  // The story form carries the total; a text edit leaves a newer total alone.
  const editor = await (await admin('/admin/edit/verhaal-1')).text();
  assert.match(editor, /name="recognitions"[^>]*value="41"/);
  assert.match(editor, /name="recognitionsWas" value="41"/);
  const revision = editor.match(/name="revision" value="([^"]+)"/)[1];
  store.setRecognitionCount('verhaal-1', 42);
  const edited = await admin('/admin/edit/verhaal-1', {
    method: 'POST',
    body: new URLSearchParams({
      revision,
      title: 'Verhaal 01 bewerkt',
      author: 'Auteur',
      body: 'Nieuwe tekst',
      labels: 'adem',
      recognitions: '41',
      recognitionsWas: '41',
    }),
  });
  assert.equal(edited.status, 302);
  assert.equal(store.getPost('verhaal-1').title, 'Verhaal 01 bewerkt');
  // An edit conflict keeps the typed total in the draft as well.
  const conflict = await admin('/admin/edit/verhaal-1', {
    method: 'POST',
    body: new URLSearchParams({
      revision,
      title: 'Andere titel',
      author: 'Auteur',
      body: 'Tekst',
      recognitions: '99',
      recognitionsWas: '42',
    }),
  });
  assert.equal(conflict.status, 409);
  assert.match(await conflict.text(), /Herkenningen: 99/);
  assert.equal(store.recognitionCount('verhaal-1'), 42);
  // A new story can start with the likes it had on the forum.
  const added = await admin('/admin/posts', {
    method: 'POST',
    body: new URLSearchParams({
      title: 'Van het forum',
      author: 'Forumlid',
      body: 'Tekst',
      recognitions: '17',
    }),
  });
  const id = decodeURIComponent(added.headers.get('location').split('/').pop());
  assert.equal(store.recognitionCount(id), 17);
  // Deleting a story removes its total.
  const confirm = await (await admin(`/admin/delete/${id}`)).text();
  await admin(`/admin/delete/${id}`, {
    method: 'POST',
    body: new URLSearchParams({
      revision: confirm.match(/name="revision" value="([^"]+)"/)[1],
      confirmation: 'yes',
    }),
  });
  assert.equal(store.getPost(id), undefined);
  assert.equal(Object.hasOwn(store.getRecognitions().posts, id), false);
});
