# Aplicația „Postează de pe telefon” (PWA)

Adresa este `https://parintelemarin.com/admin/mobil`. Se instalează pe ecranul telefonului ca „PM Admin” și se deschide direct la „Postează”.
Pagina `/admin/mobil` are `noindex`, cere login (Face ID / amprentă sau parolă) și nu apare în meniul public.

## Instalare

### iPhone (Safari)
1. Deschide `parintelemarin.com/admin/mobil` în **Safari** (nu în Chrome sau în browserul din Facebook).
2. Intră cu Face ID sau cu parola.
3. Apasă **Partajează** (pătratul cu săgeata în sus), apoi **„Adaugă pe ecranul principal”** → **Adaugă**.
4. Deschide **PM Admin** de pe ecran. Dacă cere din nou login, folosește Face ID: passkey-ul merge și în aplicația instalată, pe același domeniu.

### Android (Chrome)
1. Deschide `parintelemarin.com/admin/mobil` în **Chrome** și intră cu amprenta sau cu parola.
2. Apasă **„Instalează acum”** pe pagina „Instalează aplicația”, sau meniul **⋮** → **„Instalează aplicația”**.

Pagina „Instalează aplicația” (`/admin/mobil/instaleaza`) are aceleași instrucțiuni.

## Cum se folosește

1. **Acasă:** butoane mari pentru Știre, Articol, Rugăciune, Acatist și Anunț. Sub ele sunt ciornele și ultimele 10 postări, cu starea lor (Publicat, Programat, Ciornă, Expirat), plus butoanele **Editează**, **Depublică** (cere o a doua atingere) și **Vezi**.
2. **Postarea are 3 pași:**
   1. **Text:** titlul și textul. Textul se poate dicta, cu 🎤 sau cu microfonul tastaturii. Formatare simplă:
      rând liber = paragraf, `## ` = subtitlu, `- ` = listă, `**îngroșat**`, `*cursiv*`.
   2. **Poze** (nu există la anunț): se pot alege multe deodată. Ordinea e după ora fotografierii. Pozele se pot muta trăgând de ⠿ sau cu ↑ ↓, se pot roti cu ⟳ (se salvează un fișier nou, rotit), se pot șterge cu ✕, iar ★ alege coperta (implicit e prima poză).
   3. **Publică:** previzualizare „așa va arăta pe site” (aceleași stiluri și aceeași galerie ca pagina publică), apoi **Publică acum**, **Programează** (data și ora Moldovei) sau **Ciornă** (salvată pe site ca nepublicată; la rugăciuni rămâne doar pe telefon și pe server).
3. **Editare rapidă:** **Editează** pe o postare face o ciornă din ea. Dacă textul a fost formatat pe calculator (linkuri, imagini în text), pe telefon se schimbă doar titlul, pozele și publicarea, iar textul rămâne neatins.

## Ciorna și modul offline

- Fiecare modificare se salvează **imediat în telefon** (IndexedDB) și, **la cel mult 5 secunde**, pe server (tabelul `MobileDraft`). O ciornă se poate relua din telefon sau de pe alt dispozitiv logat.
- Fiecare salvare are un număr de versiune (`rev`). O versiune mai veche, de exemplu de pe un telefon rămas offline, nu o suprascrie pe una mai nouă.
- **Fără internet** poți scrie, alege poze și apăsa „Publică”. Pozele rămân în telefon, iar indicatorul arată „Fără internet – salvat în telefon”. Când revine conexiunea, pozele se încarcă, ciorna se salvează, iar publicarea cerută se face singură. Dacă închizi aplicația între timp, la redeschidere reia de unde a rămas.
- La închiderea aplicației, ultimul text scris se scrie sincron și într-o copie de urgență (`localStorage`), ca să nu se piardă nici ultima frază.
- **Încărcarea pozelor:** 3 în paralel, cu progres pe fiecare poză și progres total. Pozele pleacă neatinse (doar HEIC → JPEG), apoi serverul păstrează originalul, le comprimă, pune semnul (`docs/semn-poze.md`), corectează orientarea după EXIF și șterge EXIF/GPS. Erorile de rețea sau de server se reiau singure (după 1 s, 3 s, 8 s, 15 s și 30 s). Fișierele invalide (de exemplu un `.jpg` care nu e poză) primesc mesaj și butonul „Reîncearcă”.

## Ce se instalează / tehnic

| Fișier | Rol |
| --- | --- |
| `public/admin/manifest.webmanifest` | nume „Părintele Marin – Admin”, `start_url` `/admin/mobil`, `scope` `/admin/`, `standalone`, culorile admin-ului |
| `public/admin/icons/*` | iconițe 192, 512, maskable 512 și apple-touch-icon 180, derivate din `logo-mark.png` (cu un „+” auriu) |
| `public/admin/sw-mobil.js` | service worker minimal (vezi mai jos), fără bibliotecă |
| `src/app/admin/mobil/*` | paginile (fără date în HTML; datele vin din API) |
| `src/app/api/admin/mobil/*` | `posts`, `drafts`, `drafts/[clientId]`, `publish`, `unpublish`, `edit`, `rotate`, `storage`: toate cer sesiune de admin, altfel 401, și au `Cache-Control: no-store` |
| `src/lib/content/*` | servicii comune cu admin-ul de pe calculator (slug, validări, galerii) |
| `src/lib/mobile/*`, `src/components/admin/mobil/*` | ciorne, EXIF, ordine, text ↔ HTML, coada de încărcare |

**Service worker** (scope `/admin/`):
- păstrează în cache **doar** scheletul paginilor `/admin/mobil`, `/admin/mobil/nou` și `/admin/mobil/instaleaza` (HTML fără date) și fișierele `/_next/static/*`;
- **niciodată** `/api/*`, alte pagini de admin, răspunsuri cu redirect (login) sau erori;
- la pagini încearcă întâi rețeaua, iar cache-ul se folosește doar offline;
- testul E2E verifică toate acestea.

**Galeria publică** (`PublicGallery`, folosită pe toate paginile cu galerie) e acum în rânduri justificate: fiecare
poză are lățimea proporțională cu raportul ei, rândurile umplu toată lățimea, fără goluri și fără decupare. Are lazy
loading și același lightbox, cu swipe și taste.

## Limite

- **Cel mult 100 de poze** într-o postare. Dacă alegi mai multe, se păstrează primele 100 și apare un mesaj.
- O poză are cel mult 25 MB (limita existentă din „Media de pe telefon”).
- **Spațiul Supabase Free** e de aproximativ 1 GB. Pagina arată un avertisment de la 80%; limita se schimbă cu `MEDIA_STORAGE_LIMIT_MB`.
- **Rotirea** face un fișier nou. Cel vechi nu se șterge, pentru că poate fi folosit în altă parte. Se curăță din biblioteca media.
- Pe iPhone, datele site-ului (inclusiv ciornele netrimise) pot fi șterse de iOS dacă aplicația nu e deschisă câteva săptămâni. Ciornele salvate pe server rămân.
- Rugăciunile și acatistele nu au ciornă sau programare pe site (modelul `LibraryBook` nu are aceste câmpuri).
- Videoclipurile nu se adaugă din aplicația de postare: se folosește „De pe telefon” din admin.
- Lighthouse 12 nu mai are categoria „PWA”. Instalabilitatea se verifică în E2E cu aceleași verificări din Chrome (`Page.getInstallabilityErrors`, `Page.getAppManifest`).

## Variabile noi

- `MEDIA_STORAGE_LIMIT_MB` (opțională, implicit `1024`): limita pentru avertismentul de spațiu.

## Migrare (de făcut manual, ca la funcțiile precedente)

- `backups/pwa-mobil-schema-2026-12-23.sql`: creează tabelul `MobileDraft` și adaugă coloanele opționale `MediaItem.width`/`height` (fără ștergeri sau rescrieri de date).
- `backups/pwa-mobil-schema-ROLLBACK-2026-12-23.sql`: anulează migrarea. Se pierd doar ciornele de pe telefon și dimensiunile salvate.

## Teste

- **Unitare:** `src/lib/mobile/*.test.ts` (EXIF, ordine, text ↔ HTML, 5.000 de cuvinte, redirect după login).
- **E2E:** `e2e/pwa-mobil.e2e.mjs`. Se rulează dintr-o copie fără `.env`, după `next build`:

  ```
  OLD_SCHEMA_SQL=<schema de pe main.sql> NEW_SCHEMA_SQL=backups/pwa-mobil-schema-2026-12-23.sql \
  PLAYWRIGHT_MODULE=/cale/playwright/index.mjs SHOTS=/cale/capturi node e2e/pwa-mobil.e2e.mjs
  ```

  Testul folosește viewport de iPhone, autentificator WebAuthn virtual (Face ID), 60 de poze cu EXIF 1/3/6/8 și date amestecate, mod offline, cazuri negative și regresia admin-ului de pe calculator.
