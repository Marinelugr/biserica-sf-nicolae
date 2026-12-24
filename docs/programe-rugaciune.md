# Programe de rugăciune

Modul public `/programe-de-rugaciune` cu un program pentru fiecare cerere (sănătate, serviciu etc.). Fiecare program are lista de rugăciuni, de obicei „câte un acatist pe zi, 40 de zile”. Ramura este `feature/programe-rugaciune`; auditul se află în `docs/programe-rugaciune-audit.md`.

## Date

- **`PrayerProgram`**:
  - `slug` unic, `title`, `group` (`SANATATE | FAMILIE | COPII | MUNCA_BANI | DUHOVNICESC`);
  - `intro` (text simplu, afișat sub titlu);
  - `durationDays` (implicit 40), `acatistRotation`, `order`, `published`.
- **`PrayerProgramItem`**:
  - `programId` (ștergerea programului îi șterge elementele), `order`;
  - `kind` (`ACATIST | PARACLIS | CANON | PSALM | PSALTIRE | RUGACIUNE_ZILNICA | POST | TAINA | PRACTICA`);
  - `label`, `frequency`, `rotates`;
  - `linkedContentId` → `LibraryBook` (`ON DELETE SET NULL`: dacă textul dispare din bibliotecă, elementul ajunge la „De legat”);
  - `note`.
- **Migrare:**
  - SQL-ul se află în `backups/programe-rugaciune-schema-2026-12-24.sql`: 2 tipuri enum, 2 tabele, 4 indexuri, 2 chei străine, toate pe tabelele noi;
  - ROLLBACK-ul se află în `backups/programe-rugaciune-schema-ROLLBACK-2026-12-24.sql`;
  - **Nu s-a rulat pe producție.**
- **Vizitatorii:** progresul lor **nu** se ține în bază. Totul stă în `localStorage`, pe dispozitivul lor.

## Seed (20 de programe)

```
npm run db:seed:programe -- --dry-run   # doar arată ce s-ar lega; nu scrie nimic
npm run db:seed:programe                # scrie în baza din DATABASE_URL (după migrare)
```

- **Idempotent.** Un program se caută după `slug`. Dacă nu există, se creează, publicat, cu toate elementele. Dacă există, câmpurile lui și elementele **nu se ating**; se încearcă doar legarea elementelor încă nelegate. Testul E2E rulează scriptul de 2 ori: rămân 20 de programe și 104 elemente, aceleași id-uri, iar o notă scrisă între rulări se păstrează.
- **Datele** se află în `src/lib/prayer/seedData.ts`. `source` păstrează textul din foaie, iar `label` forma afișată. Testul unitar verifică numărul de elemente pe program față de foi (5, 5, 6, 4, 4, 4, 4, 5, 4, 4, 5, 8, 9, 7, 5, 9, 6, 3, 4, 3 = 104).
- **Legarea automată** (`src/lib/prayer/match.ts`) se aplică doar acatistelor, paraclisului și canonului:
  - titlul cărții trebuie să înceapă cu tipul („Acatist…”, „Paraclis…”, „Canon…”);
  - titlul trebuie să conțină toate cuvintele-cheie ale elementului, fără diacritice și fără cuvintele de rang (Sfântului, Ierarh, Mare Mucenic…), comparate pe primele 6 litere (Acoperământul/Acoperământului);
  - mai multe potriviri → nu se leagă.

  Astfel, „Rugăciunea … către Sf. Pantelimon” **nu** se leagă la „Acatistul Sfântului Pantelimon”.
- **Pe biblioteca de pe producție (24.12.2026, doar citire):**
  - **19 din 69** de elemente se leagă automat (Spiridon ×9, Stelian ×5, Ioan Botezătorul ×4, Nicolae ×1);
  - **50 rămân „De legat”**, pentru că textele lor nu există încă în bibliotecă:
    - Paraclisul Maicii Domnului (12);
    - Canonul către Îngerul Păzitor (11);
    - acatistele Arhanghelilor Mihail și Gavriil (8), Acoperământului Maicii Domnului (7), Sf. M. Mc. Mina (6), Bunei Vestiri (3), Sf. Pantelimon (2) și Sf. Ioachim și Ana (1).

  După ce se adaugă în bibliotecă, o nouă rulare a seed-ului le leagă automat. Se pot lega și din admin.

### Cum s-au transcris foile

- **Abrevierile** (`expandAbbreviations`):
  - Ac. → Acatistul;
  - Sf. → Sfântului;
  - Sf. M. Mc. → Sfântului Mare Mucenic;
  - Sf. Arh. → Sfinților Arhangheli;
  - „Sf. Ioachim și Ana” → Sfinților;
  - „Sf. Maslu” → Sfântul Maslu.
- **„Ac. Acoperământul Maicii Domnului”** → „Acatistul **Acoperământului** Maicii Domnului”: acordul gramatical al titlului, nu o schimbare de conținut.
- **Frecvența e separată de text:** „De 7 ori/zi Împărate Ceresc” → `label` „Împărate Ceresc”, `frequency` „de 7 ori/zi”. La fel la „Psalmii 37 și 67 – zilnic/seara”, „O Psaltire în 40 zile (una–două catisme/zi)”, „Psaltirea de 2 ori (1 catismă/zi)”, „De 7 ori la Sf. Maslu” (→ „Sfântul Maslu”, „de 7 ori”) și „Anafură și aghiazmă dimineața”. „Miercuri și Vineri post” devine `label` „Post”, `frequency` „miercuri și vineri”. Pe foaia tipărită: „Împărate Ceresc — de 7 ori/zi”.
- **„Aghiazmă (agheazmă) zămislire”:** se afișează „Aghiazmă zămislire”. Forma din foaie („Agheazmă zămislire”) stă în `note`.
- **„Vindecare / Op.”** rămâne exact ca în foaie (abrevierea „Op.” nu e în lista dată). Se poate schimba din admin.
- **Rotația:** doar elementele `ACATIST` au `rotates = true`. Toate programele au 40 de zile și `acatistRotation = true`.

## Pagini publice

- **`/programe-de-rugaciune`:**
  - grupe (Sănătate, Familie, Copii, Muncă și nevoi, Viața duhovnicească) cu carduri: titlu, descriere scurtă (nota de început sau primele rugăciuni), număr de rugăciuni;
  - căutare în browser (fără diacritice, în titlu, rugăciuni și grupă) și filtru pe grupă;
  - pentru 100+ programe: cel mult 9 carduri pe grupă, apoi „Arată toate”; în căutare, câte 24 + „Arată mai multe”;
  - titlurile lungi se rup echilibrat (`text-wrap: balance`, `overflow-wrap: anywhere`).
- **`/programe-de-rugaciune/<slug>`:**
  - titlu, nota de început, „Se citește câte un acatist pe zi. 40 de zile”;
  - lista cu tip și frecvență; acatistele legate trimit la `/carti/<slug>`.
- **Urmărirea personală** (`ProgramTracker`, `src/lib/prayer/schedule.ts`):
  - **„Începe programul”** salvează în `localStorage` (`pm-program:<slug>`) doar `{ v, start: "YYYY-MM-DD", checks: { zi: [idElement] } }`.
  - **Ziua curentă** = zile de calendar local de la start + 1. Data se ia în fusul orar al browserului, iar ora de vară nu contează. Dacă ceasul sau fusul arată o dată dinaintea startului, rămâne ziua 1. După `durationDays`, programul apare ca „încheiat”.
  - **„Acatistul de azi”** = acatistele în ordinea listei, reluate ciclic: ziua *n* → `(n-1) mod număr`.
  - **Bifele pe zile:** azi se bifează acatistul zilei + celelalte rugăciuni. Grila cu cele 40 de zile arată zilele cu bife, pe cele fără bife (chenar punctat), ziua de azi și zilele viitoare. O zi trecută se poate deschide și bifa.
  - **Zilele fără bife** se arată fără reproș („Zile fără bife: 2, 4 și 7. Poți bifa o zi trecută… sau poți continua de azi.”).
  - **„Reia de la capăt”** are o confirmare în pagină, fără fereastră de dialog.
  - Ziua se recalculează la revenirea în pagină, la focus și o dată la 30 s, deci și peste miezul nopții. O stare stricată în `localStorage` e ignorată.
- **Foaia de tipărit:** butonul „Tipărește / Descarcă PDF” deschide tipărirea din browser (PDF prin „Salvează ca PDF”). Foaia e mutată în `<body>`, iar `@media print` ascunde restul paginii. Conține titlul mare, lista cu buline, „Se citește câte un acatist pe zi. 40 de zile” și adresa. Programul cu 9 elemente încape pe o pagină A4.
- **Trimitere:** Viber (`viber://forward`), WhatsApp, Telegram, copiere link.
- **Imagine OG pe program:** `/og/programe-de-rugaciune/<slug>.png?v=<updatedAt>`. Folosește același mecanism ca Biblia; fonturile, stema și paleta sunt acum în `src/lib/og/assets.server.tsx`.
- **SEO:**
  - titlu și descriere unice pe program;
  - canonic românesc, `og:url` prin `pageUrl()`;
  - JSON-LD: `CollectionPage` + `ItemList` pe listă; `WebPage` + `ItemList` + `BreadcrumbList` pe program;
  - sitemap: lista + programele publicate, doar în română (fără variante ru/en: conținutul există numai în română).
- **Navigare și căutare:**
  - meniul principal are „Rugăciuni” (en „Prayers”, ru „Молитвы”), după „Bibliotecă”;
  - subsolul are „Programe de rugăciune”;
  - căutarea site-ului (`/cautare`) caută și în programe (titlu + rugăciuni).

### Cache (în loc de ISR static)

Layout-ul site-ului citește `headers()` (limba și modul „bare”), deci nicio pagină nu poate fi static prerandată fără o refactorizare a întregului site. În plus, build-ul din CI nu are acces la bază. Soluția aleasă:

- datele programelor trec prin `unstable_cache` cu tag-ul `prayer-programs` și `revalidate: 300`;
- fiecare modificare din admin apelează `revalidateTag('prayer-programs', { expire: 0 })`.

Pe un singur proces, schimbarea se vede imediat (verificat în E2E). Cu mai multe procese Passenger, celelalte procese se actualizează în cel mult 5 minute.

## Admin: `/admin/programe-rugaciune`

- **Protecție:** paginile sunt protejate ca restul adminului (proxy → login cu `next`). Rutele API verifică sesiunea (`requireAdminUser`); fără sesiune, toate cele 9 rute întorc **401**.
- **Lista:** programele, cu filtrul și butonul Publicat/Nepublicat. Formularul „Program nou” (titlu, slug opțional, grupă) creează programul **nepublicat** și deschide editorul.
- **„De legat”:** acatistele, paraclisele și canoanele fără text, fiecare cu linkul „Alege textul →” spre elementul din editor.
- **Editorul:**
  - toate câmpurile programului;
  - elementele (adăugare, editare, ștergere cu confirmare în pagină);
  - reordonare prin drag-and-drop (`@dnd-kit`, cu mouse, atingere și tastatură) și cu butoanele ↑ ↓ pentru telefon;
  - „Leagă la bibliotecă” (sugestia automată + căutare în titluri), „Scoate legătura”.
  - Pe telefon, câmpurile și butoanele au cel puțin 44 px și nu apare scroll orizontal.
- **Rute API:**

  ```
  GET/POST       /api/admin/programe-rugaciune
  GET/PATCH/DEL  /api/admin/programe-rugaciune/[id]
  POST           /api/admin/programe-rugaciune/[id]/items
  POST           /api/admin/programe-rugaciune/[id]/reorder      { ids: [...] } — exact elementele programului, altfel 409
  PATCH/DELETE   /api/admin/programe-rugaciune/items/[itemId]
  GET            /api/admin/programe-rugaciune/books?q=&kind=&label=
  ```

- **Validare** (`src/lib/prayer/validate.ts`): slug `a-z0-9-`, slug duplicat → 409, durata 1–366, cel mult 100 de elemente pe program, textul legat trebuie să existe.

## Teste

- **Unitare** (`src/lib/prayer/*.test.ts`, `sitemap.test.ts`, `Header.test.ts`):
  - ziua curentă: ziua 1, ziua 40, după 40, schimbare de an, an bisect, ora de vară, ceas dat înapoi, sărit peste zile;
  - fus orar (Chișinău / Tokyo / New York / Los Angeles, miezul nopții local);
  - acatistul zilei (ciclu complet, ziua 40 cu 3 și cu 4 acatiste);
  - bife și zile ratate, starea din `localStorage`;
  - datele de seed și abrevierile;
  - potrivirea cu biblioteca (inclusiv diacritice cu sedilă, ambiguitate, rugăciune ≠ acatist);
  - validarea din admin.
- **E2E** (`e2e/programe-rugaciune.e2e.mjs`): migrarea pe schema de pe `main` + seed-ul real de 2 ori, lista, căutarea, programul, urmărirea, tipărirea (CSS print + PDF), telefonul, accesibilitatea (etichete, tastatură, contrast ≥ 4,5:1), sitemap-ul, căutarea site-ului, adminul (neautentificat → 401; CRUD, reordonare, legare, publicare) și regresia.

  ```
  OLD_SCHEMA_SQL=<schema main.sql> NEW_SCHEMA_SQL=backups/programe-rugaciune-schema-2026-12-24.sql \
  PLAYWRIGHT_MODULE=<…/playwright/index.mjs> SHOTS=<folder> node e2e/programe-rugaciune.e2e.mjs
  ```

  Se rulează dintr-o copie fără `.env`, după `next build`.

## Pași manuali (la livrare)

1. **Backup** al bazei de pe producție.
2. **Migrarea:** rulează `backups/programe-rugaciune-schema-2026-12-24.sql` (doar tabele noi).
3. **Seed-ul:** `npm run db:seed:programe -- --dry-run`, apoi `npm run db:seed:programe`. Rezultatul: 20 de programe publicate și 19 legături.
4. **Merge** și deploy (`scripts/deploy-tophost.sh`).
5. **Textele lipsă:** se adaugă în Bibliotecă (Paraclisul, Canonul Îngerului Păzitor, cele 6 acatiste). Apoi se rulează din nou seed-ul sau se leagă din „De legat”.
