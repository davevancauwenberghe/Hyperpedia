function redirect(res, to, code = 302) {
  res.writeHead(code, { Location: to });
  res.end();
}
// Public pages are identical for every anonymous visitor, so Cloudflare may keep a
// successful response for five minutes. Browsers still revalidate (Cache-Control:
// no-cache), and admin or failed responses are never shared. Cloudflare consumes this
// header and does not pass it on.
const EDGE_CACHE = 'max-age=300';
function send(res, html, code = 200, type = 'text/html; charset=utf-8') {
  if (
    code === 200 &&
    ['GET', 'HEAD'].includes(res.req?.method) &&
    !res.req?.admin &&
    res.getHeader('Cache-Control') === 'no-cache'
  )
    res.setHeader('Cloudflare-CDN-Cache-Control', EDGE_CACHE);
  res.writeHead(code, { 'Content-Type': type });
  res.end(res.req?.method === 'HEAD' ? undefined : html);
}

module.exports = { send, redirect };
