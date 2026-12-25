# Hyperpedia

Een rustig Nederlandstalig leesarchief over hyperventilatie, overprikkeling, stress en lichamelijke sensaties.

## Coolify op de VPS

De Compose-configuratie draait Hyperpedia via Coolify achter een bestaande Apache-proxy.

- Repository: `davevancauwenberghe/Hyperpedia`; build pack **Docker Compose**, bestand `/compose.yaml`.
- Apache behoudt poorten 80/443. De applicatie publiceert alleen `127.0.0.1:18081` naar containerpoort 8080.
- De VPS-map `/srv/hyperpedia/data` wordt gekoppeld aan `/data`. Zet de bestaande bestanden en eigendom UID/GID 1000 klaar vóór de eerste deployment.
- Stel `SESSION_SECRET` in Coolify in op een willekeurige waarde van minstens 32 tekens. De Compose-configuratie bevat de productie-URL en privacygegevens.
- De productieconfiguratie gebruikt `REQUIRE_EXISTING_DATA=true`: een ontbrekend/leeg archief, ontbrekend beheerderbestand of corrupte optionele opslag voorkomt opstarten.
- `npm run check:data` controleert de gegevens zonder te schrijven en toont alleen aantallen. Behoud één schrijvend proces/container.
- De container draait als `node` (UID/GID 1000), heeft een geheugenlimiet van 512 MiB en krijgt vijftien seconden om netjes af te sluiten.
- Buiten `/data` is de container alleen-lezen, zonder Linux-capabilities, met `no-new-privileges`, maximaal 128 processen en containerlogs van hoogstens 3 × 5 MB. Controleer na een deployment met `docker inspect` dat Coolify deze opties heeft overgenomen.

### Cloudflare

- SSL/TLS staat op Full (strict) met Always Use HTTPS en minimaal TLS 1.2.
- Browser Cache TTL staat op **Respect Existing Headers**. Een vaste waarde overschrijft kortere headers van de app, zoals de `no-cache` van de serviceworker.
- Bot Fight Mode staat uit: het script dat Cloudflare daarvoor invoegt, wordt door de CSP geblokkeerd. AI-crawlers en zoekmachines blijven welkom; Cloudflare beheert geen `robots.txt` en blokkeert geen AI-bots, zodat de eigen `robots.txt` en `llms.txt` gelden.
- De cacheregel *Hyperpedia: cache public pages for anonymous visitors* laat GET- en HEAD-verzoeken buiten `/admin`, `/login`, `/logout` en `/healthz`, en zonder de cookie `hyperpedia_session`, in aanmerking komen voor caching. De duur komt van de app: geslaagde publieke pagina's sturen `Cloudflare-CDN-Cache-Control: max-age=300`, browsers krijgen `no-cache`. Een bewerking is dus binnen vijf minuten voor iedereen zichtbaar; wil je het sneller, leeg dan de cache in Cloudflare.
- Smart Tiered Cache en Crawler Hints staan aan.

De Apache-vhost gebruikt `mod_remoteip` met uitsluitend Cloudflare's gepubliceerde proxy-adressen en stuurt HSTS op HTTPS. Hyperpedia heeft een eigen logmap en een dagelijkse rotatie van ongeveer twee weken; de toegangslog bevat geen zoektermen, verwijzende pagina of browseridentificatie.

## Lokaal starten

```bash
npm ci
DATA_DIR=./data npm run create-admin -- beheerder
DATA_DIR=./data SESSION_SECRET='vervang-dit-door-een-willekeurige-waarde-van-minstens-32-tekens' npm start
```

Open `http://localhost:8080`. Beheer staat op `/login`. Voor een lege lokale ontwikkelomgeving staat `REQUIRE_EXISTING_DATA` standaard uit.

De beheerderopdracht vraagt tweemaal om een verborgen wachtwoord van minimaal zestien tekens. Geef wachtwoorden nooit als argument mee. Voor automatisering bestaat `--password-stdin`; lever invoer vanuit een secret manager of beschermd bestand, zonder het wachtwoord in een shellopdracht te typen.

## Gegevens en beheer

Verhalen en reacties staan in `hyperpedia-posts.json`, de beheerderhash in `hyperpedia-admin.json`, leestotalen in `hyperpedia-read-metrics.json` en handmatige leesroutes in `hyperpedia-reading-paths.json`. Oudere serverbestanden `hyper-posts.json` en `hyper-admin.json` blijven leesbaar. Kopieer bij een hostingmigratie de volledige `/data`-map; de beheerexport bevat niet alle account- en statistiekgegevens.

Een verhaal verwijderen kan via de knop **Verhaal verwijderen** bij het verhaal, na een bevestiging. Daarbij verdwijnt ook de leesteller; leesroutes slaan het verhaal over. De vijf privéback-ups hieronder bevatten het verhaal nog tot vijf latere wijzigingen. Wordt een beheerformulier geweigerd, is het verhaal intussen gewijzigd of is de beheersessie verlopen (bijvoorbeeld na een herstart), dan toont Hyperpedia de reden en de ingevoerde tekst, zodat je die kunt kopiëren.

Nieuwe beheerwachtwoorden gebruiken PBKDF2-SHA256 met 600.000 iteraties. Oudere hashes blijven werken en worden bij een geslaagde login opgewaardeerd, met behoud van het wachtwoord. Als het wegschrijven van die upgrade mislukt, blijft de login werken en wordt de upgrade later opnieuw geprobeerd. Serversessies staan in het geheugen en eindigen bij een herstart. Onleesbare of corrupte archiefbestanden worden niet stilzwijgend overschreven.

Elke archiefwijziging bewaart vijf eerdere versies in `hyperpedia-posts.json.bak` en `.bak.1` tot `.bak.4`, met private bestandsrechten. Staat er nog een oud `hyper-posts.json`, dan verdwijnt dat bij de eerste opslag; de inhoud gaat dan mee in die back-ups. Het laatste verhaal kan niet worden verwijderd, omdat een productie-installatie alleen met een gevuld archief start. Dit helpt bij een verkeerde bewerking; maak daarnaast onafhankelijke back-ups buiten de VPS. Oude reacties zonder ID blijven leesbaar met hun bestaande ankers en krijgen geen onbruikbare bewerkknoppen. Ook dubbele of numerieke oude reactie-ID's blijven leesbaar; onduidelijke bewerkacties worden verborgen. Nieuwe schrijfacties blijven streng gevalideerd. `check:data` meldt oude reactie-ID's en genormaliseerde tellers als waarschuwing en wijzigt geen bestanden.

Publieke verzoeken delen een onveranderlijke archiefsnapshot; sortering en zoekvelden worden per bestandsversie hergebruikt. Normale beheerwijzigingen kopiëren alleen het gewijzigde verhaal. Back-ups worden op schijf gekopieerd en archiefwrites worden per verhaal geserialiseerd. Zoeken rangschikt titel- en thematreffers hoger dan treffers in de tekst en reacties. De eerste archiefpagina past haar zes rijen lokaal aan de schermbreedte aan.

Verhaaltellingen vereisen een expliciet signaal van toestemming vanaf dezelfde origin, worden begrensd en tellen een verhaal hoogstens eenmaal per kwartier per netwerkadres. Een IPv6-/64-blok telt daarbij als één adres, ook voor de loginlimieten, zodat wisselende adressen van één aansluiting de limieten niet omzeilen. Alleen totalen worden opgeslagen, elke dertig seconden en bij normaal afsluiten. Een abrupte processtop kan de laatste dertig seconden aan tellingen verliezen. Verhalen en beheeraanpassingen blijven direct atomair opgeslagen.

Loginuploads zijn begrensd op 8 KiB, één per clientadres en 16 tegelijk, met een absolute termijn van vijf seconden. De vier wachtwoordcontroles hebben een eigen limiet. `TRUST_APACHE_PROXY=true` is uitsluitend voor de meegeleverde vhost die `X-Hyperpedia-Client-IP` overschrijft, met een backendpoort die alleen lokaal bereikbaar is.

De app stuurt CSP en Permissions-Policy. Alleen eigen scripts zijn toegestaan; inline scripts, inline handlers en externe scripts blijven geblokkeerd. De SEO-JSON-LD is een datablok dat browsers niet uitvoeren, dus daarvoor zijn geen hashes nodig. `CSP_REPORT_ONLY=true` is beschikbaar voor een gecontroleerde proef; houd er rekening mee dat scripts die Cloudflare zelf invoegt (zoals Bot Fight Mode) dan wel draaien. Statische URL's gebruiken een inhoudshash, compressie, ETags en immutable caching. Een CSS- of JavaScriptwijziging krijgt daardoor ook zonder appversiewijziging een nieuwe URL. De serviceworker blijft hercontroleerbaar; zijn URL houdt rekening met alle publieke assets zodat de offline-appshell mee vernieuwt.

## Privacy en browseropslag

De cookiebanner gebruikt de sitenaam Hyperpedia. De privacycontactgegevens staan op `/privacy`. Duurzame leesvoorkeuren en anonieme verhaaltellingen staan standaard uit en kunnen afzonderlijk worden toegestaan of geweigerd. Beide keuzes gelden 365 dagen; intrekken stopt toekomstige optionele verwerking.

Zonder toestemming gelden leesvoorkeuren alleen voor de browsersessie. Bewaarde verhalen blijven uitsluitend in de huidige browser en het browserprofiel; ze worden niet naar de server gestuurd. Browseropslag hoort bij het domein: zolang Hyperpedia op `https://hyperpedia.app` blijft, blijven leeslijsten en keuzes ook bij een serverwissel bewaard.

## Versies en controles

`package.json` bevat de appversie voor footer en beheerexports; asset-URL's volgen hun inhoud. Node 22 of nieuwer is vereist; de container gebruikt Node 26 op Debian 13 (trixie). Een nieuwe Node-hoofdversie neem je met de hand over zodra die LTS is, samen met de CI-matrix en deze README; Dependabot stelt die niet voor. De basisimage staat vast op een exacte versie en digest (`node:26.15.1-trixie-slim@sha256:…`), zodat elke build dezelfde is; Dependabot stelt nieuwe Node 26-patches en herbouwde Debian-images voor als pull request, die CI eerst test.

```bash
npm test
npm run lint
npm run format:check
npm run test:browser
npm run test:browser:all
npm run benchmark -- 3000
npm run benchmark -- 6000 --edits
```

`npm run format` past de formatter toe. De benchmark maakt een tijdelijk synthetisch archief en opent geen productiegegevens. ESLint, Prettier en Playwright zijn alleen ontwikkelafhankelijkheden; de server heeft geen runtime-afhankelijkheden.

CI controleert Node 22/24/26, vier browsercontroles in Chromium, Firefox en WebKit (de engine van Safari), de echte Compose-image, logrotatie en Apache met tijdelijke certificaten. Chromium gebruikt de aanwezige Chrome-installatie op de Ubuntu 24.04-runner; Firefox en WebKit komen van Playwright zelf, met de bijbehorende Ubuntu-pakketten. `BROWSER_ENGINE=firefox` of `BROWSER_ENGINE=webkit` kiest lokaal een andere engine en `npm run test:browser:all` draait ze alle drie; installeer ontbrekende browsers eenmalig met `npx playwright install chromium firefox webkit`. Met `BROWSER_EXECUTABLE` kies je een bestaande Chromium-browser. Daarbij worden de oorspronkelijke login, gegevensbehoud na herstart, CSP, responsieve paginering en veilige proxyheaders gecontroleerd. De containertest gebruikt een 512 MiB-limiet, een V8-heap van 256 MiB en drie echte beheeraanpassingen met zoeken na elke wijziging. Dependabot volgt npm, Actions en Docker en wacht een week voordat het een nieuwe versie voorstelt (beveiligingsupdates niet); Actions zijn op commit-SHA en de basisimage op digest vastgezet. Kleine updates van de ontwikkeltools komen samen, een nieuwe hoofdversie apart.

## Back-up en herstel

De automatische `.bak`-bestanden staan op dezelfde schijf als het archief. Bewaar daarom ook regelmatig een kopie van de hele `/srv/hyperpedia/data`-map buiten de VPS, bijvoorbeeld via snapshots van de provider of een versleutelde dagelijkse kopie naar andere opslag. Die map bevat ook de beheerderhash, dus de bestemming moet privé blijven. Elke schrijfactie is een atomische vervanging, dus een gewone kopie van de map is per bestand consistent.

Herstellen:

1. Stop de container in Coolify.
2. Zet de map terug op `/srv/hyperpedia/data` met eigenaar UID/GID 1000 en rechten `0700` (`sudo chown -R 1000:1000` en `sudo chmod 0700`).
3. Controleer de gegevens zonder te schrijven, met de image die Coolify heeft gebouwd (zie `docker images`): `docker run --rm --read-only --network none --user 1000:1000 -v /srv/hyperpedia/data:/data:ro <image> node scripts/check-data.js`.
4. Start de container opnieuw en log in om de beheerder te controleren.

Een nieuwe server heeft daarnaast de Apache-modules `ssl`, `headers`, `remoteip`, `proxy`, `proxy_http` en `socache_shmcb` nodig (`a2enmod`), de logmap `/var/log/apache2/hyperpedia` en `deploy/logrotate-hyperpedia.conf` in `/etc/logrotate.d/`.
