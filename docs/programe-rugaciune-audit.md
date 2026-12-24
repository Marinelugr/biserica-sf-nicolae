# Audit înainte de „Programe de rugăciune”

Ramura `feature/programe-rugaciune`, 2026-12-24. Doar citire (cod + titlurile din biblioteca de pe producție, citite fără nicio scriere).

## 1. Cum sunt modelate acatistele și rugăciunile

- **Biblioteca** = modelul `LibraryBook` (`slug` unic, `titleRo`, `type`, `categoryId?` → `BookCategory`, `contentRo` HTML, `ordine`). Pagina publică: `/carti/<slug>`; categoriile: `/carti/categorie/<tip>`.
- `type` e text liber, folosit ca tip: `ACATIST`, `CANON`, `RUGACIUNE`, `SLUJBA`, `VIATA`, `PREDICA`, `ALTELE`, `TEOLOGIE`. Nu există un tip `PARACLIS`.
- Pe producție (24.12.2026) sunt 23 de texte: 12 cu tipul `ACATIST`. Unul dintre ele e de fapt o rugăciune („Rugăciunea Preasfințitului Eremei… către Sfântul Mare Mucenic Pantelimon”). Mai sunt 7 rugăciuni ale zilelor săptămânii, Prohodul și 3 texte de teologie. **Nu există** Paraclisul Maicii Domnului, Canonul către Îngerul Păzitor și acatistele Sf. Mina, Sf. Arhangheli, Acoperământului, Bunei Vestiri, Sf. Pantelimon și Sf. Ioachim și Ana.
- Unele titluri vechi au diacritice cu sedilă („mulţumire”, „Preasfinţitului”). Normalizarea le tratează la fel ca pe cele cu virgulă.
- `Article` (știrile) are `category` text, dar nu conține acatiste. Modelul vechi `Prayer` (din `prisma/seed.ts`) nu se mai folosește în pagini.

## 2. Paginile publice

- Cadrul „Profil și flux”: `PageShell` (coloana de profil + fluxul), `PageHead` (firimituri, eyebrow, un singur `h1`, lead), clasele `card`, `tile`, `chip`, `btn`, `h-s`/`h-m`/`h-l`, `eyebrow`, `mute`.
- Identitatea vizuală pe secțiuni stă în `src/app/sections.css` (`data-sec` / `data-head`). Pentru rugăciune există deja secțiunea `rugaciune` (violet `#b3a8ff`, iconița lumânare). Detaliile sunt în `docs/DESIGN-SECTIUNI.md`.
- **GSAP e deja în proiect** (`gsap`, `@gsap/react`, `src/lib/anim/gsap.ts`, `RevealScope` cu `data-reveal`). Programele nu adaugă animații noi.
- **Layout-ul rădăcină citește `headers()`** (modul „bare”), iar limba vine dintr-un cookie. De aceea toate paginile se randează la cerere (`force-dynamic`), iar build-ul din CI nu are acces la bază. Un ISR static adevărat ar cere o refactorizare a întregului site. Decizia se află în `docs/programe-rugaciune.md`.
- Meniul: `src/components/layout/Header.tsx` (primar + „Parohia” + Contact), cu test în `Header.test.ts`. Subsolul: `Footer.tsx`. Etichetele sunt în `src/lib/i18n/{ro,en,ru}.ts`.
- Partajare: `components/shared/ShareButtons.tsx` (WhatsApp, Facebook, Telegram, copiere), fără Viber.
- Căutarea site-ului: `src/app/cautare/page.tsx` (Prisma `contains`, pe categorii).
- Sitemap: `src/app/sitemap.ts`, cu cache de o oră pe proces și test în `sitemap.test.ts`.
- Testul `src/lib/openGraph.test.ts` cere ca fiecare pagină publică să-și declare `og:url` prin `pageUrl()` / `pageOpenGraph()`.

## 3. Componente admin

- Paginile din admin sunt componente client cu stiluri inline (paleta `#0D0905` / `#C9A84C` / `#8B1A1A`), plus `AdminSidebar`, `AdminSignOutButton` și meniul din `adminLinks.ts`.
- Reordonarea prin drag-and-drop folosește deja `@dnd-kit` (`admin/carti`).
- Paginile `/admin/*` sunt protejate de `src/proxy.ts` (callback-ul `authorized` → `/admin/login?next=`). Rutele `/api/admin/*` nu trec prin proxy: fiecare își verifică singură sesiunea (`requireAdminUser` din `src/lib/mobile/http.server.ts`).
- PWA-ul de admin (`/admin/mobil`) are service worker-ul cu scope `/admin/`: pentru pagini, rețeaua mai întâi; pentru `/api`, niciodată din cache.

## 4. PDF și imagini OG

- **PDF:** nu există un generator. Tipărirea se face din browser („Salvează ca PDF”).
- **OG:** `src/app/og/biblie/[...parts]/route.tsx` folosește `next/og` (`ImageResponse`, Satori), cu fonturile Cormorant din `public/og/` și stema `logo-mark.png`. URL-ul se termină în `.png`, ca să ocolească `src/proxy.ts`. Restul paginilor folosesc imaginea implicită a site-ului.
