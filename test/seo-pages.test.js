const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('titles, descriptions and links give search engines one clear address per page', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hyper-seo-pages-'));
  process.env.DATA_DIR = dir;
  process.env.SESSION_SECRET = 'seo-pages-test-secret-'.repeat(3);
  delete process.env.SITE_URL;
  delete require.cache[require.resolve('../src/store')];
  delete require.cache[require.resolve('../src/server')];
  const store = require('../src/store');
  const long = 'Word elke nacht gillend wakker met een gevoel van stikken en paniek';
  store.savePosts(
    Array.from({ length: 40 }, (_, i) => ({
      id: `post-${i}`,
      title: i ? `Verhaal ${String(i).padStart(2, '0')}` : long,
      author: 'Auteur',
      body: i === 1 ? 'Kort verhaal.' : 'Een langere ervaring met ademhaling en onrust. '.repeat(8),
      labels: ['ademhaling'],
      replies: i === 1 ? [{ id: 'r', author: 'Lezer', body: 'Herkenbaar' }] : [],
    })),
  );
  const { server } = require('../src/server');
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  // Local only: without SITE_URL nothing redirects to the production host.
  const get = async (url) => {
    const response = await fetch(base + url, { redirect: 'manual' });
    assert.equal(response.status, 200, url);
    return response.text();
  };
  const title = (html) => html.match(/<title>([^<]*)<\/title>/)[1];
  const description = (html) => html.match(/<meta name="description" content="([^"]*)"/)[1];

  const home = await get('/');
  // Cards link to the story's own address, never to ?from= variants.
  assert.doesNotMatch(home, /\?from=/);
  assert.match(home, /href="\/posts\/post-1"/);
  // No SearchAction: Google retired the sitelinks search box and crawled the template.
  assert.doesNotMatch(home, /SearchAction|search_term_string/);

  // Later archive pages: short distinct titles and their own descriptions.
  const second = await get('/?page=2');
  assert.equal(title(second), 'Alle verhalen – pagina 2 · Hyperpedia');
  assert.match(description(second), /^Pagina 2 van 3 van het archief/);
  assert.notEqual(description(second), description(home));

  // A long story title keeps its own words instead of the site name.
  assert.equal(title(await get('/posts/post-0')), long);
  assert.equal(title(await get('/posts/post-2')), 'Verhaal 02 · Hyperpedia');
  // A short story says what the page is.
  assert.equal(
    description(await get('/posts/post-1')),
    'Kort verhaal. Lees de ervaring en 1 reactie op Hyperpedia.',
  );
  assert.ok(description(await get('/posts/post-2')).length > 100);

  // Reading routes describe how much there is to read.
  const routeUrl = (await get('/leesroutes')).match(/class="path-card" href="([^"]+)"/)[1];
  assert.match(
    description(await get(routeUrl)),
    /^Een korte leesroute met ervaringen binnen het thema ademhaling\. 5 verhalen, samen ongeveer \d+ (minuut|minuten) leestijd\.$/,
  );
});
