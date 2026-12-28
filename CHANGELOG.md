# Changelog

## 0.11.0 — 2026-12-28

A lighter look, borrowing the glass panels of Cherry Creek:

- **Glass.** The header floats as a rounded glass bar over the page and blurs what scrolls under it; cards, panels, the story, the sidebar, the footer, the consent banner and the dialog are translucent panels with a light top edge and a soft shadow. Behind them a still wash of peach, sky blue and sage shows through. Only the header, the consent banner and the dialog blur, so long archive pages keep scrolling smoothly. Panels no longer have the coloured top border.
- **Day.** Softer colours with no pure white anywhere: the lightest surfaces are a warm cream, easier on the eyes when reading for long.
- **Night.** A blue-grey night sky instead of dark brown, with glass panels that are lighter than the page, neutral frosted theme chips and a soft peach primary button.
- **OLED.** A third theme in true black, so OLED screens leave those pixels off: no glow, panels drawn by their edges, text a little dimmer than white. The theme button now steps through day, night and OLED and shows the current one (sun, moon, light bulb); its name says which theme comes next. OLED is only ever the reader's own choice, kept like the other themes.
- The header marks the page you are on (*Leesroutes* also inside a route), and buttons in the page rise a pixel under the pointer.
- Every text colour keeps at least 4.5:1 contrast on the glass in all three themes, measured over the most coloured part of the wash.

## 0.10.1 — 2026-12-27

Search engines, after a crawl of the live site and a look at Search Console:

- Story cards link to the story's own address instead of `?from=…` variants. The way back to a filtered or later archive page now comes from the referrer ("Terug naar je selectie"); old `?from=` links keep working. In Search Console most of the 151 *Alternate page with proper canonical tag* entries were these variants, multiplied by theme, page and page size.
- Remove the `SearchAction` from the home page's structured data. Google retired the sitelinks search box and crawled the `?q={search_term_string}` template as a page.
- Keep titles within about 65 characters: long story titles drop " · Hyperpedia", later archive pages are "Alle verhalen – pagina N".
- Give later archive pages, reading routes ("… 5 verhalen, samen ongeveer 9 minuten leestijd.") and short stories descriptions of their own.
- The 117 *Server error (5xx)* entries in Search Console all date from 31 October, the move to the VPS; the vhost's `retry=0` from 0.9.1 keeps deployments from adding new ones.

## 0.10.0 — 2026-12-25

- **Ik herken dit.** A button at the end of every story, before the replies, with a soft heart icon that fills once you recognise the story. It counts once per reader: the browser remembers it (functional storage, like the reading list) and the server ignores a repeat from the same connection for a day, using keyed digests in memory only, with at most ten new recognitions a minute per connection. It works as a plain form without JavaScript. For the rest of the session the browser keeps the total it was shown, so a page Cloudflare cached before the click never shows a lower number. The total appears below the story ("12 lezers herkennen dit"), on story cards before the replies, and as a `LikeAction` count in the story's structured data.
- **Alle verhalen** in the administration: every story with its author, date added, replies and reads, searchable and 50 per page, with links to open, edit and delete it.
- Administrators set the *Ik herken dit* total per story there or in the story form, for example the likes from the original forum. Totals live in their own file, so a reader's click never conflicts with an edit, and a form only changes a total that was edited. Deleting a story removes its total; `check:data` reports the sum.
- The privacy page describes the button and its storage.

## 0.9.2 — 2026-12-25

- Adding a story whose title is already in the archive (ignoring case, accents, spacing and punctuation) shows the existing story and keeps the form filled in. Tick *Toch toevoegen* when it really is another story with the same title.
- The "Nieuw" label disappears for a visitor once they open the story, and still after two weeks for everyone. The browser keeps only the IDs of opened new stories, for at most 15 days: for the session without consent, across visits with the reading-preferences consent. Withdrawing consent forgets the list; nothing is sent to the server. The privacy page lists both storage keys.

## 0.9.1 — 2026-12-25

- Apache: `retry=0` on the proxy, so after a deployment restarts the app the next request reaches it again; the default kept answering 503 for a minute. Meanwhile visitors and crawlers get a short Dutch notice with `Retry-After: 30`.
- Apache: Authenticated Origin Pulls, enforced as soon as Cloudflare's CA file is on the server, so requests straight to the server's IP no longer bypass Cloudflare. The README gives the rollout order.
- Apache: TLS 1.2 and 1.3 only, no server version on Apache's own error pages, and the Cloudflare address list checked against Cloudflare's current list (unchanged).
- `check-apache.js` covers the restart, the notice and the client-certificate requirement.

## 0.9.0 — 2026-12-25

- List stories added from now on first in "Alle verhalen", newest on top, so a new story opens page 1 and moves down as more arrive. The stories that were already in the archive keep their alphabetical order after them. Search results still rank by relevance.
- Mark a story with a "Nieuw" label on its card for two weeks after it was added. Theme chips on cards take the same shape, so only the colour sets the label apart.

### Search engines

- Keep theme filters (`?label=`) out of the index. They repeated the home page around a filtered list, so search engines saw near-duplicates of the home page; the reading routes give each theme its own indexable page.
- Name no canonical on pages that are noindex. Search results and page-size variants said "noindex" while pointing their canonical at the home page, which sends conflicting signals.
- List only the home page, the reading routes and the stories in the sitemap; numbered archive pages and theme filters stay reachable through their links.
- Redirect a trailing slash on any path (such as `/leesroutes/`) to the address without it, instead of a 404 on some paths. Paths that start with two slashes never redirect off-site.
- Title reading-route pages "Leesroute: …" and give the route overview its own description.
- Document what is indexed and what Search Console is expected to report in the README.

### Social previews

- Redraw the social preview image: the H mark, the "Hyperpedia" wordmark in Georgia like the site, the tagline and the domain, centred so square crops (WhatsApp, iMessage) keep the whole name. The old image fell back to another typeface and its tagline ran over a background shape. It is 30 KB, well under WhatsApp's limit.
- `scripts/generate-app-icons.js` renders the social preview from `public/social-preview.svg` as well; pass `social-preview.png` to render only that image.
- Add each story's themes as `article:tag`.

### Consistent interface

- Make the login error readable in the dark theme; it showed light text on a pale pink box (contrast 1.6:1, now checked in every browser engine). Remove the unused flash messages that had the same fixed colours.
- Use the arrow that matches where a link goes: down for "Ontdek het archief", right for related stories, and an "external" arrow plus a screen-reader note only on the link to Burnout Insight, which opens a new tab.
- Give route cards, route steps and reading-list cards the same corners, surface and shadow as story cards, and the search panel and footer the same corners as other panels.
- Use one size for small buttons in cards, replies, statistics and pagination. Route steps say "Lees verder" with the story title for screen readers, like story cards.
- Style form selects like text fields, with one drawn chevron at the same place in every browser instead of the native arrow pushed into the rounded corner, and show typed text in regular weight instead of bold.
- Give the page picker, its "Ga" button, the page numbers and previous/next one height (44px), type and pill shape.
- Make the header controls one height (44px), with the theme toggle and the administrator's links matching the public links, also on small screens.
- Style "Bekijk alle leesroutes" like the other secondary links, and use one text for missing pages.
- Replace English words in the administration ("Portal", "posts", "Reads per post", "replier") with Dutch ones, and keep form buttons at their natural width.

## 0.8.2 — 2026-12-25

Each step of a reading route is now short and keeps you in the route:

- Show where you are at the top of a story read from a route: the route name and "Verhaal 2 van 5", with dots for the steps.
- Put the previous and next buttons straight after the story text instead of after every reply.
- Fold the replies away behind "Lees de 10 reacties". A link to one reply, or printing the story, opens them. Outside a route the replies stay open as before.
- Replace "Misschien herken je dit ook" with the route's own stories next to the text, with the current one marked.
- Show the reading time of the stories, without replies, on route cards and route pages instead of "jouw tempo".

## 0.8.1 — 2026-12-25

- Deploy production from CI: after a push to `main`, a `deploy` job calls Coolify's deploy webhook once the unit, browser and container checks have passed, and only while the tested commit is still the tip of `main`. The container checks moved into the same `CI` workflow, and Coolify's own auto-deploy should stay off.
- Remove the Fly.io deployment history from GitHub and recreate the `production` environment for the Coolify secrets, limited to `main`.
- Translate the README and package description to English; the site itself stays Dutch.

## 0.8.0 — 2026-12-25

### Administration

- Delete a whole story from its page after a confirmation that checks the current revision; its read total goes too and reading paths skip it, as the privacy page promises.
- Show why an administrator form was rejected (missing fields, overlong names, invalid reading paths) on a page that keeps the submitted text, instead of a bare "Ongeldig verzoek.". Reply forms enforce the 200-character name limit in the browser as well.
- After a restart or deploy ends the server-side session, submitting an admin form shows the typed text with a link to log in again instead of silently discarding it.
- Keep the last story, because a production start requires a populated archive. Retire a legacy `hyper-posts.json` on the first save, so deleted or edited stories do not linger there; its bytes go into the rotating backups.

### Reading experience and accessibility

- Apply stored focus mode before the first paint, so story pages no longer flash the header and jump (layout shift up to 0.2). Render the reading list from browser storage straight away and mark deleted stories once the catalogue answers.
- Raise contrast to WCAG AA for theme chips, placeholders, the focus ring, inactive carousel dots and the dark-theme danger button.
- Cap the default story width at about 110 characters per line on very wide screens and make the narrower option about 80; ordinary laptop widths still use the whole column.
- Use h3 for story cards and reading-path cards inside sections, give the missing-story page a heading, give the carousel dots a group role and show carousel controls only when JavaScript can drive them.
- Keep stable names on toggle buttons whose state is announced through aria-pressed, and start bookmark and removal names with their visible text.
- Keep focused controls and the end of the page clear of the sticky header and the consent banner on small screens; place the banner before the main content in the reading order.
- Keep saved stories whose timestamp came from a clock that ran ahead, instead of silently dropping them.

### Performance and security

- Let Cloudflare keep successful public pages for five minutes through `Cloudflare-CDN-Cache-Control`, while browsers keep revalidating; administrator, login and failed responses are never shared.
- Cache card previews per archive snapshot, reuse number and date formatters, pick related stories in one pass, compress assets with Brotli quality 11 and prepare them at startup.
- Let the installed-app worker leave content-hashed asset URLs to the browser cache.
- Count an IPv6 /64 as one visitor for read counts and login limits, and drop the oldest deduplication entry instead of refusing every reader after a burst.
- Send one fixed CSP: JSON-LD data blocks never needed script hashes.
- Run the container on Node 26 with Debian 13 (trixie), a read-only root filesystem, no Linux capabilities, `no-new-privileges`, a process limit and bounded container logs. Dependabot no longer proposes Node major versions.

### Maintenance

- Run the browser regression checks in Chromium, Firefox and WebKit in CI (`npm run test:browser:all` locally), installing Firefox and WebKit with a fallback for slow Ubuntu mirrors. Make the checks independent of macOS keyboard behaviour and engine-specific timing.
- Test on Node 22, 24 and 26; update cross-spawn in the lockfile for its advisory; drop the obsolete minimatch override; mark the package private.
- Remove temporary test directories after each run, drop Fly-era test leftovers and document backup and recovery.
- Exercise a real archive write inside the hardened Compose container in CI; make `.dockerignore` an allowlist of what the image needs.
- Pin the base image to `node:26.15.1-trixie-slim` and its digest, so builds are reproducible and Dependabot proposes Node 26 patches and rebuilt Debian images as tested pull requests.
- Let Dependabot wait seven days before proposing a new release in every ecosystem, and give major development-tool updates their own pull request.
- Update Playwright to 1.66.1.

### Hosting

- Cloudflare: Bot Fight Mode and its JavaScript detections off (the CSP blocked the injected script), Browser Cache TTL set to respect the origin's headers (it had turned the worker's `no-cache` into four hours), minimum TLS 1.2, a cache rule for anonymous public pages and Smart Tiered Cache. AI crawlers and search engines stay welcome.

## 0.7.0 — 2026-10-31

- Fix reply edit/delete redirects for encoded archive IDs; require current revisions for story/reply edits and reply deletion, trim reply names, reject duplicate reply IDs and delete one exact match.
- Keep id-less archived replies and attribution anchors readable while hiding unavailable edit controls.
- Preserve complete emoji and combining characters in previews, rotate daily groups by four stories, and require explicit keyboard-friendly page selection.
- Reuse frozen archive snapshots and a cached UTF-8 search index with relevance ranking; adapt the initial six-row layout locally without a second homepage request or added URL parameters.
- Require an explicit first-party statistics consent signal, bound/deduplicate public read requests, buffer totals and flush every thirty seconds and on graceful shutdown.
- Add CSP with exact SEO JSON-LD hashes, Permissions-Policy, compressed/ETagged versioned assets, and revalidatable worker updates. Preserve security headers on the offline fallback.
- Trust Cloudflare client IPs only from its published proxy ranges in Apache; add HTTPS HSTS and verify both TLS and forwarding with an isolated integration test.
- Raise PBKDF2-SHA256 to 600,000 iterations with login-time upgrades and equal password derivation for unknown usernames. Replace argv passwords with hidden confirmation or bounded stdin, enforcing sixteen characters for new credentials.
- Keep five private pre-edit archive backups, add counter-reset confirmation, handle shutdown/rejections, and split admin, layout, asset, security and origin handling into focused modules.
- Run the default image as Node, allow 512 MiB and a graceful stop window on the VPS, and retire Fly-only deployment/client-IP handling.
- Add ESLint/Prettier, Dependabot for npm/Actions/Docker, pinned Action commits, synthetic load measurements and regressions for the review findings.
- Accept legacy duplicate/numeric reply IDs and old counter values on reads without rewriting data; retain strict write validation and report compatibility warnings in the read-only data check.
- Make password-hash upgrades best-effort without weakening concurrent-reset checks; derive immutable asset URLs and installed-app updates from content hashes.
- Bound edit-time memory with single-story copies, on-disk backups, streamed atomic archive writes and reuse of the saved snapshot; exercise three edits and searches under the real 512 MiB container limit.
- Name Cloudflare and Contabo in the privacy details; minimize access logs and isolate Hyperpedia's daily, approximately two-week log retention.

## 0.6.3 — 2026-10-29

- Add a Coolify Compose deployment with `/srv/hyperpedia/data` mounted at `/data` and a loopback-only port for the existing Apache proxy.
- Run the container as the Node user and include an image health check; keep data and migration archives out of the build context.
- Require an existing populated archive and valid admin record for the migration deployment, validate optional stores, and provide a read-only data check.
- Support Apache's explicitly trusted, overwritten client-address header for login limits without trusting arbitrary forwarding headers.
- Add data-copy and proxy-trust regressions, plus a container CI check for empty-volume rejection, original admin login and persistence across restart.

## 0.6.2 — 2026-10-14

- Shorten the visible privacy page, put technical storage details in a collapsed disclosure, and align its responsive layout with the shared page width.
- Preserve separate one-year privacy choices, withdrawal, browser-specific reading lists and the configured privacy contact.
- Use Hyperpedia in the consent banner; keep the controller's name and contact on the privacy page.
- Remove the pre-consent bookmark import, obsolete preference cleanup and migration-only browser checks; only the current reading-list format is used.
- Recover the reading list after an unresponsive catalogue request, keeping saved links and removal controls usable.
- Fix structured-data and attribution reply links for archived identifiers containing spaces, percent signs, Unicode or punctuation; preserve existing reply anchors.
- Verify the refinements with unit coverage and browser regressions for stalled requests, actual reply targets and expanded privacy details across nine screen widths.

## 0.6.1 — 2026-10-13

- Remove save controls from story previews, the continue-reading shelf, progress indicators, reading history and automatic position restoration. Preserve existing saved stories while deleting the old history record.
- Consolidate all story options in a quiet Leesvoorkeuren disclosure and remember explicit open/closed choices across refreshes and viewport sizes.
- Clarify that reading lists belong to one browser and browser profile and expire saved entries after one year.
- Add an unobtrusive consent banner and editable privacy/storage settings. Keep durable reading preferences and anonymous story-count requests off until separate consent; remember acceptance or refusal for 365 days, support revocation across tabs and explain storage purposes and lifetimes.
- Make administrator login cookies session-only by default, with an explicit seven-day remember-me choice.
- Retain archive routes, author attribution, social previews and responsive pagination; cover storage migration, consent, expiry, controls and layouts with regressions.

### Discovery, privacy contact and installed app

- Configure Dave Van Cauwenberghe and the supplied contact URL for the production privacy notice.
- Review live crawler access; retain public search/AI access, add a bounded live llms.txt context guide, and preserve complete sitemap coverage.
- Use explicit archive-list metadata, reply anchor URLs, versioned social-preview images, secure image URLs and large-preview permission for indexable pages.
- Improve installed-app icons, manifest shortcuts, safe-area spacing and installation guidance inside the existing information dialog. Add an installed-app-only public offline fallback with no visited-page or private-page caching.

## 0.6.0 — 2026-10-12

### Personal reading

- Save stories to a private reading list on the current device and remove them individually or clear the list and reading progress.
- Resume unfinished stories from the homepage or reading list, restoring the paragraph position across screen sizes.
- Add focus mode, section navigation and an optional reading-progress indicator. Focus and progress-display preferences persist locally.
- Add themed reading paths with a clear sequence and ending. Administrators can select and order three to five stories with stale-edit protection.
- Keep bookmarks consistent through responsive pagination and browser tabs, handle deleted stories, and degrade gracefully when local storage or JavaScript is unavailable.
- Add subtle control/card transitions and disable new animation when reduced motion is requested.

### Structured data and maintenance

- Give story and reply authors working, contribution-specific attribution URLs with clear archive context; matching display names are never merged into inferred identities.
- Keep social preview images in sharing metadata and remove the generic preview from forum-post structured data.
- Include public reading paths in the sitemap; private reading-list views and attribution pages remain outside it.
- Export curated path definitions with the archive and preserve corrupt selection files rather than overwriting them. Public theme routes and primary archive exports remain usable when selections are unreadable; exports include an explicit warning for missing route data.
- Add server and browser regressions covering author links, path editing, private storage, resume/focus controls, reduced motion, and mobile/desktop layouts.

## 0.5.1 — 2026-10-12

- Read the bounded login request body before acquiring a password-verification slot, preventing unfinished uploads from blocking administrator login.
- Limit login uploads to 8 KiB, one per address and 16 overall, with a five-second absolute deadline and connection closure on rejection or expiration.
- Preserve the original replier, administrator name and draft text on reply edit conflicts, with a link back to the specific reply editor.
- Add regressions for four simultaneous unfinished Fly login uploads and complete reply conflict recovery.

## 0.5.0 — 2026-10-12

### Interface and reading

- Establish one version source for package metadata, visible footer, startup log, response header, exports and browser assets.
- Replace emoji/text symbols in interface controls with decorative inline SVG icons.
- Remove the public admin navigation button; management remains available at `/login`.
- Adapt stories per page to six full rows of the current card columns, with up to 36 stories on wide screens.
- Preserve the visible story during resizing and keep the current archive readable on loading errors.
- Fill the available story width by default, with saved text-size and narrower-width preferences.
- Add native sharing when available, canonical link copying with a fallback, and a light print layout.
- Preserve search/topic/page context when opening and returning from stories.
- Support accent-insensitive, case-insensitive searches with multiple words across stories and replies.
- Export all archived stories and replies as JSON from the admin dashboard.

### Reliability and maintenance

- Extract authentication, archive selection/search and icons from the HTTP server into focused modules.
- Run password verification asynchronously with bounded concurrency and guarded login attempts.
- Revoke replaced sessions, validate password records, and reject spoofed local forwarding headers.
- Match admin paths exactly and guard story/reply edits against conflicting changes from another tab.
- Validate archive shapes before writing, use isolated file caches, and flush temporary files before atomic replacement.
- Exclude authenticated admin reading from public read metrics.
- Use Brussels dates for daily picks and stop automatic midnight reloads that interrupted visitors.
- Restrict static assets to GET/HEAD and fix clicks inside dialog padding incorrectly dismissing the dialog.
- Keep sitemap/default archive URLs stable while marking adaptive page-size variants as nonindexable.
- Add browser regressions in the Node 24 CI job for adaptive pagination, resizing and reading tools.
- Align the Docker runtime with Node 24, install from the lockfile, and correct the documented Fly app/volume names.

Earlier work was not tracked under a consistent semantic version.
