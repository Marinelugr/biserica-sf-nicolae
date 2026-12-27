# Semn pe poze: PARINTELEMARIN.COM

Orice poză de conținut încărcată din admin sau de pe telefon primește jos textul **PARINTELEMARIN.COM**. Pozele publicate înainte rămân neatinse.

## Cum funcționează
Toate căile de încărcare trec prin `src/lib/sign/assets.server.ts`, care folosește un singur procesor (`src/lib/imageProcessorServer.ts`):

1. originalul se salvează în depozitul privat de pe TopHost;
2. orientare EXIF → redimensionare la max. 2000 px → **semn** → WebP (PNG dacă are transparență) + miniatură de 480 px, fără EXIF/GPS;
3. fișierul public ajunge în Supabase, iar versiunea se notează în tabelul `MediaAsset`.

| Cale | Intrare |
| --- | --- |
| Calculator (formulare, galerii, editor) | `POST /api/admin/upload` |
| Telefon prin cod QR | `POST /api/media/pairing/<token>/upload` → `…/inbox/<id>/use` |
| `/admin/telefon` și `/admin/mobil` (PWA) | `POST /api/admin/media/phone/upload` → `…/inbox/<id>/use` |
| Rotire în PWA | `POST /api/admin/mobil/rotate` (din original, cu semnul pus din nou) |
| „Fără semn” / „Cu semn” | `POST /api/admin/media/sign` |

Nu există o rută de import de poze pe server. Pozele din fluxurile externe (alte site-uri, YouTube) nu trec prin Storage și nu primesc semn.

- **Fără semn dublu:** aceeași poză reîncărcată refolosește versiunea existentă. O poză descărcată de pe site și reîncărcată neschimbată e recunoscută după hash și se reface din original. Limită: o copie recomprimată (WhatsApp, captură de ecran) nu poate fi recunoscută; folosește „Fără semn”.
- **Adresă nouă la fiecare versiune** (rotire, semn pus/scos, text schimbat). Fișierul vechi nu se șterge, fiindcă poate fi folosit în altă parte.
- **Browserul trimite poza originală** (până la 25 MB), nu una micșorată la 1920 px ca înainte. HEIC se convertește în browser, recunoscut după octeți (telefoanele salvează și HEIC cu extensia `.jpg`). Încărcarea pe date mobile consumă deci mai mult.

## Aspect
Toți parametrii sunt în `src/lib/sign/config.ts`.

| Parametru | Valoare |
| --- | --- |
| Font | EB Garamond Medium (500), OFL, în `branding/semn/` |
| Lățime | 40% din poză; litere între 14 și 48 px, cel mult 8% din înălțime (panorame) |
| Poziție | centrat, la 0,9 înălțimi de literă de marginea de jos |
| Culoare | alb, opacitate 88%, umbră reglată după luminozitatea benzii de jos |
| Fundal foarte luminos (peste 0,68) | gradient fin doar sub text, cel mult 24% |
| Fără semn | poze sub 500 px lățime, miniaturi sub 300 px, GIF animat |

**De ce EB Garamond:** față de Cormorant SC și Playfair Display SC, liniile subțiri rămân vizibile la 14–20 px și pe fundal aglomerat. Comparația s-a făcut pe 25 de poze.
Textul e transformat o singură dată în trasee SVG; serverul nu are nevoie de fonturi. După schimbarea textului sau a fontului: `npm run sign:glyphs`, apoi crește `SIGN_VERSION`.
Foile de contact (necomise): `~/dev/semn-poze-capturi-parintelemarin/`. Se refac cu `node scripts/sign-contact-sheet.mjs <folder> <ieșire.jpg>`.

## Ce primește semn
Comutatoarele sunt în **Admin → Semn pe poze** și se aplică pozelor încărcate sau refăcute de atunci înainte.

| Colecție | Unde | Implicit |
| --- | --- | --- |
| conținut | știri, articole, toate galeriile, pozele din text | da |
| produse | Magazin | da |
| icoane | Sfinți, Sfântul Nicolae | **nu** |
| coperți | Bibliotecă; acatiste și rugăciuni din PWA | **nu** |
| portret | Paroh, Mesajul Părintelui | niciodată |

Logo-urile, iconițele, fundalurile și imaginile OG implicite sunt fișiere statice din `public/` și nu trec prin procesor.

## Limita de fire de pe TopHost
Umbra semnului e desenată de `librsvg`, care pornește implicit câte un fir pe nucleu (128 pe server). Contul are limită de
fire, iar eșecul oprește tot procesul: 503 la încărcarea unei poze sau la `/foto/<id>/card.jpg`. De aceea
`render.server.ts` pune `RAYON_NUM_THREADS=1`. În jurnalul Passenger, problema apare ca „global thread pool has not been initialized”.

## Unde se taie poza
| Loc | Rezolvare |
| --- | --- |
| Carduri 4:3 (Știri, prima știre de pe Acasă, Magazin) | decupaj făcut de server, cu semnul pus **după** tăiere: `/foto/<id>/card.jpg` |
| Miniaturile de ~150 px de pe Acasă | `/foto/<id>/mini.jpg`, fără semn |
| Facebook / WhatsApp (știri și cărți) | `/foto/<id>/og.jpg`, 1200×630, JPEG progresiv 86 |
| Galerii | nu taie; reparată caseta 4:3 care tăia pozele verticale fără dimensiuni salvate |
| Descrierea din galerie | ridicată deasupra semnului |

Decupajele se păstrează pe discul TopHost, nu în Supabase.

## Originalele private
- Implicit în `~/parohie-originale` (700/600), în afara `public_html` și a folderului aplicației, care se înlocuiește la deploy.
- `MEDIA_ORIGINALS_DIR` (opțional): altă cale absolută. Aplicația refuză căile publice.
- `MEDIA_ORIGINALS_LIMIT_MB` (opțional, implicit 8000): peste limită se păstrează o versiune redusă la 3000 px.
- Dacă originalul nu se poate salva, încărcarea se oprește cu mesaj.
- **Nu au backup.** Dacă se pierd, pozele publice rămân, dar nu mai pot fi rotite și nici nu li se mai poate schimba semnul. Pot conține GPS: nu le copia într-un loc public.

## Punere în funcțiune (Marin)
1. `scripts/tophost-diagnostic-semn.sh`: sharp, memorie, spațiu și faptul că originalele nu sunt accesibile pe web. Nu trebuie să apară niciun ✗.
2. Backup al bazei, apoi `backups/semn-poze-schema-2026-12-27.sql`. **Înainte de deploy:** codul nou cere tabelul.
3. Merge și deploy ca de obicei.
4. O poză de probă din admin și una de pe telefon; verifică pagina știrii și previzualizarea din Facebook.

Anulare: rollback-ul aplicației, apoi `backups/semn-poze-schema-ROLLBACK-2026-12-27.sql`.

## Teste
- `npm test`.
- `e2e/semn-poze.e2e.mjs` (`BROWSER=chromium|webkit`), dintr-o copie fără `.env`, după `next build`.
