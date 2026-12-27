# Audit înainte de „Postează de pe telefon” (PWA)

Ramura `feature/pwa-mobil`, 2026-12-23, pornită din `main` (`b807abc`). Am verificat la început că există deja
„Media de pe telefon” (`/admin/telefon`, `/api/admin/media/phone/*`, `MediaInboxItem`) și login-ul cu passkey
(`Passkey`, `AuthChallenge`, `/api/auth/passkey/*`). Ambele sunt în `main`, deci nu le-am reimplementat.

## 1. Tipurile de conținut din admin

| Tip pe telefon | Model | Rute admin existente | Câmpuri obligatorii | Publicare / programare |
| --- | --- | --- | --- | --- |
| Știre, Articol | `Article` | `POST /api/admin/stiri`, `PATCH`/`DELETE /api/admin/stiri/[id]` | `titleRo`, `slug` (unic, 409 dacă există) | `published` + `publishedAt`; `scheduledFor` (ora Chișinăului, `chisinauLocalToUTC`) |
| Rugăciune, Acatist | `LibraryBook` (`type` = `RUGACIUNE` / `ACATIST`) | `POST /api/admin/carti`, `PATCH`/`DELETE /api/admin/carti/[id]` | `titleRo`, `type` | **nu există** stare de publicare sau programare: apare pe site imediat |
| Anunț | `Anunt` | `POST /api/admin/anunturi`, `PATCH`/`DELETE /api/admin/anunturi/[id]` | `titlu`, `mesaj`, `zileAfisare ≥ 1` | `activ` + `dataStart` (zi) + `zileAfisare` |
| (nefolosite) | `Prayer` (fără UI de admin), `Video` (doar linkuri YouTube) | — | — | — |

„Știre” și „Articol” sunt același model `Article`. Pe site singura diferență e `category` (text liber). În producție
apar „Evenimente”/„Eveniment”, „Învățături”, „Teologie” etc., iar 8 articole n-au categorie. Pe telefon,
„Știre” pune implicit categoria „Evenimente”, iar „Articol” lasă categoria la alegere.

## 2. Validări și slug-uri

- **Articole:** validarea era scrisă direct în rute. Rutele cer `titleRo` și `slug`, iar slug-ul duplicat dă 409.
  `normalizeSeoKeywords` curăță cuvintele-cheie.
- **Slugify** exista în trei copii: NFD în `admin/stiri/nou/page.tsx`, NFD în `api/admin/carti/route.ts` și
  `utils.slugify` cu hartă de diacritice (folosit în alte locuri). Am mutat varianta NFD, cea folosită de articole
  și cărți, în `src/lib/content/slug.ts`, cu același rezultat.
- **Cărți:** dacă slug-ul există, se adaugă `-${Date.now()}`.
- **Anunțuri:** titlul și mesajul nu pot fi goale, zilele trebuie să fie ≥ 1, iar linkul trebuie să fie URL http(s).
  `parseDateOnly` exista în două copii.
- **Galerii (`MediaItem`):** `POST /api/admin/media` cu `attachMany`. Se acceptă doar `entityType` din
  `article|saint|priest|history|donatii`, maximum 100 de elemente, și doar adrese din Storage-ul nostru
  (`${SUPABASE_URL}/storage/v1/object/public/`). `order` e indexul.

**Decizie:** am extras logica în servicii comune: `src/lib/content/{slug,articles.server,books.server,anunturi.server,gallery.server}.ts`.
Rutele de pe calculator le folosesc acum pe acestea, cu aceleași răspunsuri, coduri și mesaje (verificat în E2E,
secțiunea de regresie). Aplicația de pe telefon cheamă aceleași funcții. Validarea și slug-urile nu sunt duplicate.

## 3. Cache și invalidare

Toate paginile publice relevante (`/stiri`, `/stiri/[slug]`, `/carti/[slug]`, pagina principală cu anunțuri) sunt
`force-dynamic`. Nu există `revalidatePath`/`revalidateTag` pentru conținut, deci **nu e nevoie de invalidarea
cache-ului**: o postare publicată apare la următoarea cerere. Vizibilitatea publică vine din `publicArticleWhere`
și `scheduledGate` (`published` și `scheduledFor` gol sau trecut).

## 4. Observații (nemodificate, de știut)

- `PATCH /api/admin/stiri/[id]` pune `publishedAt = now` la **fiecare** salvare a unui articol publicat, deci data
  afișată se schimbă la editare. Telefonul folosește același serviciu, deci face la fel. N-am schimbat
  comportamentul de pe calculator. Se poate corecta separat, dacă se dorește.
- `MediaItem` nu avea dimensiuni. Am adăugat `width`/`height` opționale (`NULL` la cele vechi), ca galeria
  publică să facă rânduri justificate fără salturi. Pentru pozele vechi, dimensiunile se măsoară în browser.
- `LibraryBook` nu are ciornă și nici programare. Pe telefon, rugăciunile și acatistele au doar „Publică acum”.
  Ciorna rămâne pe telefon și pe server (`MobileDraft`), nu pe site.
- Galeria cărților e `LibraryBook.galleryUrls[]` (fără dimensiuni). Coperta e `imageUrl`.
- Spațiul ocupat în Storage se poate citi ieftin, cu o singură sumă din `storage.objects` (aceeași bază). La
  2026-12-23: 423 de obiecte, 326 MB din 1 GB (planul Free).
- Pozele din producție: 5 articole au galerie, cea mai mare are 50 de poze. Limita de 100 de poze per postare e
  deja impusă de `attachMany`.

## 5. Completări (2026-12-27)

Prima versiune era deja în `main` (PR #27). Față de cerința completă lipseau: video, ștergere, dată, „Poze în galerie”,
confirmarea publicării, verificarea CSRF, CSP, delogarea, reautentificarea la 30 de zile, imaginile de pornire iPhone și
testele în WebKit. Service worker-ul păstra scheletul paginilor de sub login; acum păstrează doar un schelet public.

- **Data la editare** (observația din §4): telefonul păstrează acum data postării. Calculatorul a rămas neschimbat.
- **Neatins, recomandare:** loginul cu parolă (`src/auth.ts`) nu are limită de încercări. Loginul cu passkey are.
