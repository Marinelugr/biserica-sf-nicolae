# Audit media în admin (înainte de „Adaugă de pe telefon”)

Ramura `feature/media-de-pe-telefon`, 2026-12-21. Doar citire; modificările sunt descrise în `docs/media-telefon.md`.

## 1. Locurile unde admin-ul încarcă sau alege media

| Pagină | Câmp | Componentă (înainte) | Ce se salvează |
| --- | --- | --- | --- |
| `admin/stiri/nou` (articol = știre, model `Article`) | Imagine principală | `ImageUploadButton` | `Article.imageUrl` |
| `admin/stiri/nou` | Galerie foto | `MediaGallery` (mod „în așteptare”, `entityId=null`) | `MediaItem` (`article`) după salvare |
| `admin/stiri/nou` | Conținut | `TipTapEditor` | HTML; **fără imagini inline** (editorul nu avea extensie de imagine) |
| `admin/stiri/[id]` | Imagine principală, galerie, conținut | `ImageUploadButton`, `MediaGallery`, `TipTapEditor` | idem |
| `admin/carti` (cărți, acatiste, canoane, **rugăciuni** = carte cu tipul `RUGACIUNE`, vieți de sfinți) | Copertă | `ImageUploadButton` | `LibraryBook.imageUrl` |
| `admin/carti` | Galerie imagini | `ImageUploadButton` (câte una) | `LibraryBook.galleryUrls[]` |
| `admin/carti` | Video | doar URL YouTube/Vimeo (text) | `LibraryBook.videoUrl` |
| `admin/sfinti` | Icoană | `ImageUploadButton` | `Saint.iconUrl` |
| `admin/sfinti` | Galerie | `MediaGallery` (în așteptare la sfânt nou) | `MediaItem` (`saint`) |
| `admin/sfantul-nicolae` | Icoană, galerie | `ImageUploadButton`, `MediaGallery` | `Setting` + `MediaItem` (`saint`, `sfantul-nicolae`) |
| `admin/paroh` | Poza parohului, galerie | `ImageUploadButton`, `MediaGallery` | `Priest.photoUrl`, `MediaItem` (`priest`) |
| `admin/mesaj-parinte` | Poza Părintelui | `ImageUploadButton` | `PriestMessage.photoUrl` |
| `admin/magazin` | Imaginea produsului | `ImageUploadButton` | `Product.imageUrl` |
| `admin/istoria-bisericii` | Galerie | `MediaGallery` | `MediaItem` (`history`) |
| `admin/donatii` | Galerie | `MediaGallery` | `MediaItem` (`donatii`) |
| `admin/contact`, `admin/paroh`, `admin/sfinti`… | Texte bogate | `TipTapEditor` | HTML, fără imagini |
| `admin/video` | — | doar linkuri YouTube/Facebook (miniaturi de la platformă) | `Video.url` |

Nu există: pagină de admin pentru modelul `Prayer` (rugăciunile se editează ca cărți de tip „Rugăciune”),
upload de PDF, upload de fișiere video, avatar de utilizator, bibliotecă media comună.

## 2. Infrastructura

- **Stocare:** Supabase Storage, bucket public `images` (`SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`, folosite doar pe
  server). Prefixe: `admin/…` (poze), `thumbnails/…` (miniaturi). Nu se scrie nimic pe discul TopHost.
- **Compresie:** ramura `compress-images-storage` e deja în `main` (0 commit-uri în afara lui). Două etape:
  browser (`src/lib/imageOptimizer.ts`: canvas → WebP 1920 px; HEIC → JPEG cu `heic-to` în `src/lib/heic.ts`) și server
  (`src/lib/imageProcessorServer.ts`: `sharp` → `.rotate()` după EXIF, max 2000 px, WebP 80, `sharp.concurrency(1)`).
  `sharp` precompilat nu decodează HEIC (HEVC) → serverul refuză HEIC cu mesaj.
  Observație: dacă WebP-ul ar ieși mai mare decât originalul, `processImageBuffer` păstrează **originalul, cu EXIF/GPS**.
  Pentru telefon am adăugat o etapă care elimină metadatele și în acest caz (vezi documentația).
- **Limite:**
  - aplicație: `MAX_SIZE_MB = 20` în `/api/admin/upload`;
  - TopHost (LiteSpeed + Passenger): măsurat în `docs/tophost/DEPLOY.md`, nu taie cererile până la 25 MB;
  - Next 16: `proxy.ts` nu rulează pe `/api` (matcher), deci limita de 10 MB pentru corpul cererilor din proxy nu se aplică;
  - **Supabase Free: maximum 50 MB per fișier** (limita globală nu poate depăși 50 MB pe planul Free), plus limita
    proprie a bucket-ului, dacă e setată (nu am acces de citire la setările din producție).
- **Protecția admin-ului:** NextAuth v5 (JWT, `Credentials`). `src/proxy.ts` protejează paginile `/admin/*`; rutele
  `/api/admin/*` nu trec prin proxy și verifică fiecare `auth()`. Toți utilizatorii au rolul `admin`.
- **Prisma:** `MediaItem` (url, thumbnailUrl, caption, order, entityType, entityId) pentru galerii; câmpuri URL simple
  pentru copertă/icoană/poză; `LibraryBook.galleryUrls String[]`. Schema se aplică în producție cu SQL generat de
  `prisma migrate diff` (fișiere în `backups/`), nu cu `prisma/migrations` (folderul nu există).
- **Animații:** GSAP există doar pe site-ul public (`src/lib/anim/gsap.ts`); admin-ul nu are animații GSAP.

## 3. Componentă comună

Nu exista o componentă comună: logica de compresie + încărcare era copiată în `ImageUploadButton` și în `MediaGallery`.
Am creat `src/components/admin/media/MediaPicker.tsx` (calculator / bibliotecă / telefon) și am mutat toate locurile de mai sus
la ea; logica de pregătire a pozelor stă într-un singur loc (`src/lib/media/clientPrepare.ts`), folosită și de pagina de pe telefon.
