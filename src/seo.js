const escapeXml = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c],
  );

function isoDate(value) {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
}

// Build from the live store, so publishing and editing require no sitemap rebuild.
// Only indexable pages with their own content are listed: the home page, the reading routes
// and every story. Archive pages 2 and up stay reachable through the pagination links, and
// theme filters are noindex, so neither belongs in the sitemap.
function sitemapDocuments(posts, siteUrl, extraPaths = []) {
  const entries = new Map();
  const add = (loc, lastmod) => entries.set(loc, { loc, lastmod });
  // The daily selection changes the home page independently of post timestamps: no lastmod.
  add('/');
  for (const path of extraPaths) add(path);
  for (const post of posts)
    add(
      `/posts/${encodeURIComponent(post.id)}`,
      isoDate(post.updated_at) || isoDate(post.created_at),
    );
  const chunks = [[]];
  let bytes = 0;
  for (const { loc, lastmod } of entries.values()) {
    const entry = `<url><loc>${escapeXml(new URL(loc, siteUrl).href)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}</url>`;
    const size = Buffer.byteLength(entry);
    if (chunks.at(-1).length >= 5000 || bytes + size > 45 * 1024 * 1024) {
      chunks.push([]);
      bytes = 0;
    }
    chunks.at(-1).push(entry);
    bytes += size;
  }
  const xml = (tag, body) =>
    `<?xml version="1.0" encoding="UTF-8"?>\n<${tag} xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</${tag}>`;
  const documents = chunks.map((chunk) => xml('urlset', chunk.join('\n')));
  return {
    root:
      documents.length === 1
        ? documents[0]
        : xml(
            'sitemapindex',
            documents
              .map(
                (_, i) =>
                  `<sitemap><loc>${escapeXml(new URL(`/sitemaps/${i + 1}.xml`, siteUrl).href)}</loc></sitemap>`,
              )
              .join('\n'),
          ),
    documents,
  };
}

module.exports = { isoDate, sitemapDocuments };
