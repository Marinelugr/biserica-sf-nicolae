# „📱 De pe telefon” — media trimise de pe telefon în formularele din admin

## Folosire
1. În orice formular din admin (copertă, icoană, fotografie, galerie, editorul de text → „🖼️ Poză / video”), apasă **📱 De pe telefon**.
2. Scanează codul QR cu telefonul (sau copiază linkul). Pe telefon: „📷 Fă o poză / filmează” sau „🖼️ Alege din galerie”.
3. Miniaturile apar pe calculator în ~2 s. Apasă „Folosește ca copertă” / „Adaugă în galerie” / „Inserează” sau „Ignoră”.
4. Alternativ, logat pe telefon: **/admin/telefon**; fișierele apar la „🗂 Din bibliotecă → Încărcate de pe telefon” în orice formular.

## Arhitectură
- Tabele noi: `MediaPairing` (doar SHA-256 al tokenului; TTL 30 min, prelungit cât e deschisă fereastra, max 4 h; max 30 fișiere, numărare atomică) și `MediaInboxItem` (`uploading|pending|used|expired`).
- Token: 32 de octeți aleatori (256 biți), base64url. Tokenul brut apare doar în URL-ul arătat adminului.
- Poze: telefon (HEIC→JPEG, restul neatinse) → `POST /api/media/pairing/<token>/upload` → verificare după octeți (JPEG, PNG, WebP, GIF, HEIC/HEIF; fără SVG/PDF) → procesorul comun (`docs/semn-poze.md`): original privat, semn, fără EXIF/GPS, miniatură → Storage `inbox/<uuid>.webp`.
- Video: URL semnat Supabase → telefonul trimite direct în Storage (nu trece prin Node) → `complete` verifică primii octeți (MP4/MOV/WebM) și mărimea; altfel șterge.
- „Folosește”: mută fișierul din `inbox/` în `admin/`, `thumbnails/`, `video/` și dă formularului adresa publică, exact ca un upload obișnuit (merge și pe formulare nesalvate).
- Polling la 2 s (fără SSE/WebSocket). Rate limit în memorie: 60 cereri/min/IP, 45/min/token, 20 tokenuri greșite/min/IP.
- `/m/*`: fără header/footer/linkuri, `noindex` (meta + `X-Robots-Tag`), `Referrer-Policy: no-referrer`, `Disallow` în robots.txt.

## Limite
| Ce | Limită | De unde |
| --- | --- | --- |
| Poză | 25 MB | aplicație (TopHost nu taie până la 25 MB, vezi `docs/tophost/DEPLOY.md`) |
| Video | **50 MB** (nu 300 MB) | Supabase Free: max 50 MB/fișier. `MEDIA_VIDEO_MAX_MB` (opțional) doar după upgrade la Pro |
| Fișiere/sesiune | 30 | |
| Nefolosite | 24 h (cod QR), 30 zile (/admin/telefon) | curățarea |

Video-urile **nu** sunt curățate de metadate (GPS): pe server nu există ffmpeg. Pozele da. Fișierele `.mov` HEVC de pe iPhone nu se redau în Chrome pe calculator.
Free tier Supabase are și o cotă totală de stocare; video-urile o consumă repede — pentru clipuri lungi rămâne YouTube.

## Cron de curățare (cPanel)
Folosește `CRON_SECRET`-ul existent și scriptul existent `~/bin/parohie-cron.sh`. În blocul `# BEGIN parohie-cron` din crontab:
```
30 3 * * * ~/bin/parohie-cron.sh /api/cron/media-cleanup
```
Rulare manuală: `ssh tophost-parintel '~/bin/parohie-cron.sh /api/cron/media-cleanup; tail -1 ~/logs/parohie-cron.log'`.

## Migrare
`backups/media-telefon-schema-2026-12-21.sql` (doar CREATE TABLE/INDEX + FK între tabelele noi), anulare: `...-ROLLBACK-2026-12-21.sql`.

## Teste
- `npm test` (unitare: token, expirare, revocare, rate limit, MIME după octeți, nume; rutele publice cu negative).
- E2E: `e2e/media-telefon.e2e.mjs` (PGlite + Storage imitat + `next start` + Chromium cu 2 contexte). Se rulează dintr-o copie fără `.env`, după `next build`:
  `OLD_SCHEMA_SQL=<schema main.sql> NEW_SCHEMA_SQL=backups/media-telefon-schema-2026-12-21.sql PLAYWRIGHT_MODULE=<cale>/playwright/index.mjs node e2e/media-telefon.e2e.mjs`
