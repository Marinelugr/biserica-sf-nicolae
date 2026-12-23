# Audit autentificare admin (înainte de passkeys)

Ramura `feature/passkeys`, 2026-12-23, pornită din `main` (`548000f`). Doar citire; modificările sunt în `docs/passkeys.md`.

## Cum funcționa login-ul

| Element | Situația pe `main` |
| --- | --- |
| Bibliotecă | NextAuth v5 (`next-auth@5.0.0-beta.31`), configurată în `src/auth.ts` |
| Metodă | Un singur provider `Credentials` (email + parolă), parola verificată cu `bcryptjs` față de `User.password` |
| Sesiune | `strategy: "jwt"`: JWT criptat în cookie httpOnly (`__Secure-authjs.session-token` pe HTTPS, SameSite=Lax). Fără tabel de sesiuni folosit. Durata: implicită NextAuth, 30 de zile, prelungită la folosire |
| Protecție pagini | `src/proxy.ts`: `/admin/*` trece prin `auth()` și callback-ul `authorized` (redirect la `/admin/login`) |
| Protecție API | Fiecare rută `/api/admin/*` cheamă `auth()` (proxy-ul nu acoperă `/api`) |
| Model | `User` (id, email unic, password bcrypt, role `admin`); `Account`/`Session` există din adapter, dar nu sunt folosite cu JWT |
| Rate limit login | **Nu există** pe `/api/auth/callback/credentials` (în afara scopului acestei funcții; vezi recomandări) |
| Logout | `AdminSignOutButton` → `signOut({ callbackUrl: '/admin/login' })`: șterge cookie-ul. JWT-ul nu e revocabil pe server (un cookie copiat rămâne valid până expiră) |
| Pagina de login | `src/app/admin/login/page.tsx` (client). Era **indexabilă** (meta `robots: index` din layout-ul rădăcină); `robots.txt` avea deja `Disallow: /admin/` |
| `/admin/setari` | Link în meniu, dar pagina **nu exista** (404) |

## Domeniu și RP ID

- Producție: `https://parintelemarin.com` (TopHost, AutoSSL). `AUTH_URL=https://parintelemarin.com` pe server.
- `www.parintelemarin.com` → 301 spre apex (`.htaccess`, blocul `parohie-redirects`).
- `biserica-sf-nicolae.org` și `www.` → 301 spre `https://parintelemarin.com` (`.htaccess` al domeniului adițional).
- Concluzie: WebAuthn rulează doar pe `parintelemarin.com`. **RP ID = `parintelemarin.com`**, fără subdomeniu. Niciun alt domeniu nu servește admin-ul, deci niciunul nu poate folosi aceleași chei. `.org` are alt eTLD+1 și oricum nu ar putea folosi un RP ID `parintelemarin.com`.

## Recomandări (în afara acestei funcții)

- Rate limit și pe login-ul cu parolă (`/api/auth/callback/credentials`).
- Link-ul „Setări” era mort: acum duce la pagina nouă cu „Dispozitive de încredere”.
