const crypto = require('node:crypto');

// POST /posts/:id/herken: "Ik herken dit". A reader's own action, so it needs no consent;
// the server keeps only one total per story. The browser remembers what it recognised; as a
// backstop the server ignores a repeat from the same connection for a day, using short-lived
// keyed digests in memory only (no addresses are stored).
const REPEAT_WINDOW = 24 * 60 * 60_000;
// The highest total an administrator may set, and a ceiling for counting.
const MAX_RECOGNITIONS = 10_000_000;
const numberFormat = new Intl.NumberFormat('nl-BE');

function createRecognitions({ store, clientKey, send, redirect, now = Date.now }) {
  const secret = crypto.randomBytes(32);
  const clients = new Map();
  const counted = new Map();
  let cleanedAt = 0;
  function cleanup(time, force = false) {
    if (!force && time - cleanedAt < 60_000) return;
    for (const [key, value] of clients) if (value.expires <= time) clients.delete(key);
    for (const [key, expires] of counted) if (expires <= time) counted.delete(key);
    cleanedAt = time;
  }
  function handle(req, res) {
    const match = req.urlObj.pathname.match(/^\/posts\/([^/]+)\/herken$/);
    if (req.method !== 'POST' || !match) return false;
    const id = decodeURIComponent(match[1]);
    // Scripts ask for JSON; a plain form (no JavaScript) goes back to the story.
    const json = /application\/json/.test(req.headers.accept || '');
    const respond = (status, counted = false) => {
      const count = store.recognitionCount(id);
      if (json)
        return send(
          res,
          JSON.stringify({ ok: status === 200, counted, count }),
          status,
          'application/json; charset=utf-8',
        );
      if (status === 200) return redirect(res, `/posts/${encodeURIComponent(id)}#herkenning`, 303);
      return send(res, 'Dat lukte niet. Probeer het later opnieuw.', status);
    };
    if (!store.getPost(id)) {
      if (json) send(res, JSON.stringify({ ok: false }), 404, 'application/json; charset=utf-8');
      else send(res, 'Niet gevonden', 404);
      return true;
    }
    // A form sends at most an empty body; anything larger is not this button.
    if (req.headers['transfer-encoding'] || Number(req.headers['content-length'] || 0) > 1024) {
      res.setHeader('Connection', 'close');
      res.shouldKeepAlive = false;
      respond(413);
      return true;
    }
    const time = now();
    cleanup(time);
    const address = clientKey(req);
    const client = crypto.createHmac('sha256', secret).update(address).digest('hex');
    const key = crypto
      .createHmac('sha256', secret)
      .update(address)
      .update('\0')
      .update(id)
      .digest('hex');
    if (counted.get(key) > time) {
      respond(200);
      return true;
    }
    let bucket = clients.get(client);
    if (!bucket || bucket.expires <= time) {
      if (!bucket && clients.size >= 2048) {
        res.setHeader('Retry-After', '60');
        respond(429);
        return true;
      }
      bucket = { count: 0, expires: time + 60_000 };
      clients.set(client, bucket);
    }
    if (bucket.count >= 10) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((bucket.expires - time) / 1000))));
      respond(429);
      return true;
    }
    store.recordRecognition(id);
    bucket.count++;
    // Bounded memory: every entry lives equally long, so the first key is the oldest.
    counted.delete(key);
    if (counted.size >= 8192) counted.delete(counted.keys().next().value);
    counted.set(key, time + REPEAT_WINDOW);
    respond(200, true);
    return true;
  }
  handle.cleanup = () => cleanup(now(), true);
  return handle;
}

// "1 lezer herkent dit", "12 lezers herkennen dit".
function recognitionLabel(count) {
  return `${numberFormat.format(count)} ${count === 1 ? 'lezer herkent' : 'lezers herkennen'} dit`;
}
// Below a story; nothing yet invites the first reader.
function recognitionText(count) {
  return count ? recognitionLabel(count) : 'Herken je je in dit verhaal?';
}

module.exports = {
  createRecognitions,
  recognitionText,
  recognitionLabel,
  numberFormat,
  MAX_RECOGNITIONS,
};
