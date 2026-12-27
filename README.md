# Hyperpedia

A calm, Dutch-language reading archive about hyperventilation, overstimulation, stress and physical sensations. It preserves stories and their replies from forums that are now closed; the site itself is in Dutch.

## Coolify on the VPS

The Compose configuration runs Hyperpedia through Coolify behind an existing Apache proxy.

- Repository: `davevancauwenberghe/Hyperpedia`; build pack **Docker Compose**, file `/compose.yaml`.
- Apache keeps ports 80/443. The application only publishes `127.0.0.1:18081` to container port 8080.
- The VPS folder `/srv/hyperpedia/data` is mounted at `/data`. Put the existing files in place, owned by UID/GID 1000, before the first deployment.
- Set `SESSION_SECRET` in Coolify to a random value of at least 32 characters. The Compose configuration holds the production URL and privacy details.
- Production uses `REQUIRE_EXISTING_DATA=true`: a missing or empty archive, a missing administrator file or corrupt optional storage stops the start.
- `npm run check:data` checks the data without writing and only prints counts. Keep a single writing process/container.
- The container runs as `node` (UID/GID 1000), has a 512 MiB memory limit and gets fifteen seconds to shut down cleanly.
- Outside `/data` the container is read-only, without Linux capabilities, with `no-new-privileges`, at most 128 processes and container logs of at most 3 × 5 MB. After a deployment, check with `docker inspect` that Coolify kept these options.

### Deploying

Production deploys from CI, not from Coolify's own auto-deploy, so only a commit that passed every check reaches the site. After a push to `main`, the `deploy` job in `.github/workflows/ci.yml` waits for the unit, browser and container jobs and then calls Coolify's deploy webhook. Coolify's webhook cannot name a commit and deploys `main` as it is at that moment, so the job only calls it while the tested commit is still the tip of `main`; if `main` has moved on, the newer commit's own run deploys it once its checks pass.

- In Coolify, turn **Auto Deploy** off for the resource, so a push alone deploys nothing.
- In GitHub, the `production` environment (limited to `main`) holds two secrets: `COOLIFY_WEBHOOK`, the resource's deploy webhook URL, and `COOLIFY_TOKEN`, a Coolify API token allowed to deploy. Without them the `deploy` job fails and nothing is deployed.
- To redeploy by hand, re-run the `deploy` job of the latest run on `main`, or deploy from Coolify.

### Cloudflare

- SSL/TLS is Full (strict) with Always Use HTTPS and at least TLS 1.2.
- Browser Cache TTL is **Respect Existing Headers**. A fixed value overrides shorter headers from the app, such as the service worker's `no-cache`.
- Bot Fight Mode is off: the script Cloudflare injects for it is blocked by the CSP. AI crawlers and search engines stay welcome; Cloudflare manages no `robots.txt` and blocks no AI bots, so the site's own `robots.txt` and `llms.txt` apply.
- The cache rule *Hyperpedia: cache public pages for anonymous visitors* makes GET and HEAD requests outside `/admin`, `/login`, `/logout` and `/healthz`, and without the `hyperpedia_session` cookie, eligible for caching. The app sets the lifetime: successful public pages send `Cloudflare-CDN-Cache-Control: max-age=300`, browsers get `no-cache`. An edit is therefore visible to everyone within five minutes; purge the cache in Cloudflare if you need it sooner.
- Smart Tiered Cache and Crawler Hints are on.

### Apache

`deploy/apache-hyperpedia.conf` is the vhost (CI starts it in a disposable Apache container with `scripts/check-apache.js`):

- `mod_remoteip` trusts `CF-Connecting-IP` only from Cloudflare's published proxy addresses; HSTS over HTTPS; TLS 1.2 and 1.3 only; no server version on Apache's own error pages.
- `retry=0` on the proxy: during a deployment Apache tries the restarted app on the next request instead of answering 503 for a minute. Meanwhile visitors and crawlers get a short Dutch notice with `Retry-After: 30`.
- Hyperpedia has its own log folder and a daily rotation of about two weeks (`deploy/logrotate-hyperpedia.conf`); the access log contains no search terms, referrers or browser identification.

**Authenticated Origin Pulls.** The vhost requires Cloudflare's client certificate as soon as Cloudflare's CA file exists; until then nothing changes. To enforce it (needs Apache 2.4.34 or later for `<IfFile>`), first turn on **Global** under SSL/TLS → Origin Server → Authenticated Origin Pulls in Cloudflare (harmless on its own: Cloudflare only presents the certificate when the origin asks for it), then on the server:

```bash
sudo curl -fsSL -o /etc/ssl/cloudflare/authenticated_origin_pull_ca.pem https://developers.cloudflare.com/ssl/static/authenticated_origin_pull_ca.pem
sudo cp deploy/apache-hyperpedia.conf /etc/apache2/sites-available/hyperpedia.conf
sudo apachectl configtest && sudo systemctl reload apache2
curl -sk -o /dev/null -w '%{http_code}\n' --resolve hyperpedia.app:443:127.0.0.1 https://hyperpedia.app/healthz  # now fails: no client certificate
```

Keep AOP on in Cloudflare while the file exists, or every request fails. Global AOP proves a request comes through Cloudflare, not through this zone; zone-level AOP with your own certificate is stricter and replaces the CA file with your own CA.


### Search engines

`SITE_URL=https://hyperpedia.app` makes every other host or protocol (www, http) redirect there with 308, and is the base for canonical links, the sitemap and `robots.txt`. A trailing slash redirects to the address without it.

- **Indexed:** the home page and its numbered pages (`?page=2`, each with its own canonical), the reading routes (`/leesroutes` and every route) and every story (`/posts/<id>`).
- **Kept out of the index (`noindex, follow`, no canonical):** theme filters (`?label=`), search results (`?q=`), page-size variants (`?perPage=`), the reading list, privacy, attribution pages (`/bronvermelding/…`), login and administration. Search Console lists these under *Excluded by 'noindex' tag*; that is intended.
- **Sitemap:** `/sitemap.xml` lists the home page, the reading routes and every story with its last change. It is built from the live archive, so new stories appear without a rebuild. Submit it once in Search Console for the `hyperpedia.app` property.
- *Page with redirect* for `http://` and `www.` addresses and *Alternate page with proper canonical tag* for story links with `?route=` (and older `?from=` links) are expected as well. Story cards link to the story's own address; the way back to a filtered or later archive page comes from the browser's referrer, so no `?from=` variants are created any more.
- Titles stay within about 65 characters: a long story title drops the " · Hyperpedia" suffix, later archive pages are titled "Alle verhalen – pagina N". Later pages, reading routes and short stories get descriptions of their own. The home page has no `SearchAction`: Google no longer uses it and crawled its `?q={search_term_string}` template as an address.

## Running locally

```bash
npm ci
DATA_DIR=./data npm run create-admin -- admin
DATA_DIR=./data SESSION_SECRET='replace-this-with-a-random-value-of-at-least-32-characters' npm start
```

Open `http://localhost:8080`. Administration is at `/login`. For an empty local development setup, `REQUIRE_EXISTING_DATA` is off by default.

The administrator command asks twice for a hidden password of at least sixteen characters. Never pass passwords as arguments. For automation there is `--password-stdin`; feed it from a secret manager or a protected file, without typing the password into a shell command.

## Data and administration

Stories and replies live in `hyperpedia-posts.json`, the administrator hash in `hyperpedia-admin.json`, read totals in `hyperpedia-read-metrics.json`, the *Ik herken dit* totals in `hyperpedia-recognitions.json` and curated reading paths in `hyperpedia-reading-paths.json`. The older server files `hyper-posts.json` and `hyper-admin.json` remain readable. When moving hosts, copy the whole `/data` folder; the admin export does not include every account and statistics file.

The archive list shows stories added since v0.9.0 first, newest on top, with a **Nieuw** label for their first two weeks or until the visitor opens them; the stories that were there before keep their alphabetical order after them (see `NEWEST_FIRST_SINCE` in `src/archive.js`). Adding a story whose title is already in the archive (ignoring case, accents and punctuation) shows the existing story and keeps the form filled in; tick *Toch toevoegen* when it really is another story. **Alle verhalen** (`/admin/verhalen`) lists every story, the most recently added first, 50 per page and searchable by title, author or theme, with its replies and reads, links to edit or delete it, and its *Ik herken dit* total. That total can be set there, or in the story form (for example to the likes a story had on its forum); readers add to it with the button below each story, and saving a form only changes the total when it was edited, so a reader's click made meanwhile is kept. A story can be deleted with the **Verhaal verwijderen** button on the story, after a confirmation. Its read and *Ik herken dit* totals go too, and reading paths skip the story. The five private backups described below keep the story until five later changes. When an administrator form is rejected, the story changed in the meantime or the admin session expired (for example after a restart), Hyperpedia shows the reason and the submitted text, so it can be copied.

New administrator passwords use PBKDF2-SHA256 with 600,000 iterations. Older hashes keep working and are upgraded on a successful login, keeping the same password. If writing that upgrade fails, the login still works and the upgrade is retried later. Server sessions live in memory and end on a restart. Unreadable or corrupt archive files are never silently overwritten.

Every archive change keeps five earlier versions in `hyperpedia-posts.json.bak` and `.bak.1` to `.bak.4`, with private file permissions. A remaining legacy `hyper-posts.json` is removed on the first save; its content goes into those backups. The last story cannot be deleted, because a production installation only starts with a populated archive. The backups help after a mistaken edit; also keep independent backups outside the VPS. Old replies without an ID stay readable with their existing anchors and get no unusable edit buttons. Duplicate or numeric legacy reply IDs also stay readable; ambiguous edit actions are hidden. New writes are still strictly validated. `check:data` reports legacy reply IDs and normalised counters as warnings and changes no files.

Public requests share an immutable archive snapshot; sort orders and search fields are reused per file version. Normal admin changes copy only the edited story. Backups are copied on disk and archive writes are serialised one story at a time. Search ranks title and theme matches above matches in the text and replies. The first archive page adapts its six rows to the screen width locally.

Story counts require an explicit same-origin consent signal, are bounded and count a story at most once per fifteen minutes per network address. An IPv6 /64 counts as one address, for login limits too, so rotating addresses from one connection cannot bypass the limits. Only totals are stored, every thirty seconds and on a clean shutdown. An abrupt process stop can lose the last thirty seconds of counts. Stories and admin changes are still saved atomically straight away.

Login uploads are limited to 8 KiB, one per client address and 16 at a time, with an absolute deadline of five seconds. The four password checks have their own limit. `TRUST_APACHE_PROXY=true` is only for the bundled vhost, which overwrites `X-Hyperpedia-Client-IP`, with a backend port that is only reachable locally.

The app sends a CSP and a Permissions-Policy. Only the site's own scripts are allowed; inline scripts, inline handlers and external scripts stay blocked. The SEO JSON-LD is a data block that browsers do not run, so it needs no hashes. `CSP_REPORT_ONLY=true` is available for a controlled trial; note that scripts Cloudflare injects itself (such as Bot Fight Mode) would then run. Static URLs use a content hash, compression, ETags and immutable caching, so a CSS or JavaScript change gets a new URL even without a version bump. The service worker stays revalidatable; its URL covers every public asset, so the offline app shell refreshes with them.

## Privacy and browser storage

The cookie banner uses the site name Hyperpedia. The privacy contact details are on `/privacy`. Durable reading preferences and anonymous story counts are off by default and can be allowed or refused separately. Both choices last 365 days; withdrawing stops future optional processing.

Without consent, reading preferences only last for the browser session. The same goes for the list of new stories a visitor has opened: their IDs, kept at most 15 days, so the **Nieuw** label disappears once a story is read (`hyperpedia-seen-v1` with consent, `hyperpedia-session-seen-v1` without). Saved stories stay in the current browser and browser profile only; they are never sent to the server. *Ik herken dit* needs no consent, because the visitor chooses it: the server keeps one total per story and, to avoid counting twice, a key derived from the network address for at most a day in memory; the browser remembers which stories it recognised (`hyperpedia-recognized-v1`, one year) and, for the session, the total it was shown (`hyperpedia-session-recognitions-v1`), so a page cached by Cloudflare never shows a lower number right after a click. Browser storage belongs to the domain: as long as Hyperpedia stays on `https://hyperpedia.app`, reading lists and choices survive a server move.

## Versions and checks

`package.json` holds the app version shown in the footer and in admin exports; asset URLs follow their content. Node 22 or newer is required; the container uses Node 26 on Debian 13 (trixie). A new Node major is adopted by hand once it is LTS, together with the CI matrix and this README; Dependabot does not propose it. The base image is pinned to an exact version and digest (`node:26.15.1-trixie-slim@sha256:…`), so every build is the same; Dependabot proposes new Node 26 patches and rebuilt Debian images as pull requests that CI tests first.

```bash
npm test
npm run lint
npm run format:check
npm run test:browser
npm run test:browser:all
npm run benchmark -- 3000
npm run benchmark -- 6000 --edits
```

`npm run format` applies the formatter. The benchmark creates a temporary synthetic archive and never opens production data. ESLint, Prettier and Playwright are development dependencies only; the server has no runtime dependencies.

CI checks Node 22/24/26, four browser checks in Chromium, Firefox and WebKit (Safari's engine), the real Compose image, log rotation and Apache with temporary certificates, and then deploys `main`. Chromium uses the Chrome installed on the Ubuntu 24.04 runner; Firefox and WebKit come from Playwright itself, with their Ubuntu packages. Locally, `BROWSER_ENGINE=firefox` or `BROWSER_ENGINE=webkit` selects another engine and `npm run test:browser:all` runs all three; install missing browsers once with `npx playwright install chromium firefox webkit`. `BROWSER_EXECUTABLE` selects an existing Chromium browser. The checks cover the original login, data kept across a restart, the CSP, responsive pagination and safe proxy headers. The container test uses a 512 MiB limit, a 256 MiB V8 heap and three real admin edits with a search after each. Dependabot follows npm, Actions and Docker and waits a week before proposing a new release (security updates excepted); Actions are pinned to commit SHAs and the base image to its digest. Minor updates of the development tools come together, a new major on its own.

## Backup and recovery

The automatic `.bak` files sit on the same disk as the archive. Also keep a regular copy of the whole `/srv/hyperpedia/data` folder outside the VPS, for example through provider snapshots or an encrypted daily copy to other storage. The folder also holds the administrator hash, so the destination must stay private. Every write is an atomic replacement, so a plain copy of the folder is consistent per file.

To recover:

1. Stop the container in Coolify.
2. Put the folder back at `/srv/hyperpedia/data`, owned by UID/GID 1000 with mode `0700` (`sudo chown -R 1000:1000` and `sudo chmod 0700`).
3. Check the data without writing, using the image Coolify built (see `docker images`): `docker run --rm --read-only --network none --user 1000:1000 -v /srv/hyperpedia/data:/data:ro <image> node scripts/check-data.js`.
4. Start the container again and log in to check the administrator.

A new server also needs the Apache modules `ssl`, `headers`, `remoteip`, `proxy`, `proxy_http` and `socache_shmcb` (`a2enmod`), the log folder `/var/log/apache2/hyperpedia` and `deploy/logrotate-hyperpedia.conf` in `/etc/logrotate.d/`.
