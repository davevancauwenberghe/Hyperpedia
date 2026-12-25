const test = require('node:test');
const assert = require('node:assert/strict');
const { sitemapDocuments } = require('../src/seo');

test('sitemap lists the home page, extra pages and every post, with genuine dates', () => {
  const posts = Array.from({ length: 37 }, (_, i) => ({
    id: `post-${i}`,
    labels: ['stress & ademhaling'],
    updated_at: i ? undefined : '2026-10-10T12:00:00Z',
    created_at: i === 1 ? '2026-07-21T12:00:00Z' : undefined,
  }));
  const { root } = sitemapDocuments(posts, 'https://hyperpedia.app/', ['/leesroutes']);
  assert.equal((root.match(/<url>/g) || []).length, 39);
  assert.match(root, /<loc>https:\/\/hyperpedia\.app\/<\/loc>/);
  assert.match(root, /<loc>https:\/\/hyperpedia\.app\/leesroutes<\/loc>/);
  // Pagination and theme filters are reachable through links, not listed.
  assert.doesNotMatch(root, /\?page=|\?label=/);
  assert.equal((root.match(/<lastmod>/g) || []).length, 2);
  assert.match(root, /2026-10-10T12:00:00.000Z/);
  assert.match(root, /2026-07-21T12:00:00.000Z/);
  assert.doesNotMatch(root, /1970|priority|changefreq/);
});

test('large archives split into discoverable sitemap documents without losing posts', () => {
  const posts = Array.from({ length: 10001 }, (_, i) => ({ id: `post-${i}`, labels: [] }));
  const { root, documents } = sitemapDocuments(posts, 'https://hyperpedia.app/');
  assert.match(root, /<sitemapindex/);
  assert.equal(documents.length, 3);
  for (let i = 0; i < documents.length; i++) {
    assert.ok(documents[i].match(/<url>/g).length <= 5000);
    assert.ok(root.includes(`https://hyperpedia.app/sitemaps/${i + 1}.xml`));
  }
  assert.equal((documents.join('').match(/<loc>[^<]*\/posts\//g) || []).length, 10001);
});
