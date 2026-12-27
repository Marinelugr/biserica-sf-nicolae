# Login în admin cu passkey (Face ID / Touch ID / amprentă)

Pe telefon intri în `/admin` cu Face ID, fără parolă. **Parola rămâne** metoda de rezervă și funcționează exact ca înainte.

## Folosire

1. **Activare pe telefon.** Intră cu parola de pe telefon. Jos apare propunerea „🔐 Activează Face ID pe acest dispozitiv?” → **Activează** → confirmă cu Face ID.
   Altfel: meniu → **⚙️ Setări** → *Dispozitive de încredere* → „+ Adaugă acest dispozitiv” (poți scrie un nume).
   **Reconfirmare:** adăugarea unui dispozitiv cere un login cu parola din ultimele 10 minute; altfel apare câmpul „Confirmă parola”.
   O sesiune pornită cu Face ID nu poate adăuga alt dispozitiv fără parolă (un telefon furat și deblocat nu poate înrola un passkey nou).
2. **Login.** Pe `/admin/login` apasă **„🔐 Intră cu Face ID / amprentă”**. Pe iPhone, passkey-ul apare și ca sugestie direct în câmpul de email (autofill).
3. **Gestiune.** *Setări → Dispozitive de încredere*: listă (când a fost adăugat / folosit), **Redenumește**, **Revocă**.
   Ultima metodă de autentificare a contului nu poate fi revocată (azi contul are mereu parolă, deci orice passkey se poate revoca).

## Dacă pierzi telefonul

1. Intră în admin cu **parola** de pe alt dispozitiv.
2. *Setări → Dispozitive de încredere* → **Revocă** telefonul pierdut.
3. Efect imediat: passkey-ul nu mai deschide sesiuni noi, **iar sesiunea deja deschisă pe telefonul pierdut (dacă a pornit cu acel passkey) se închide** la următoarea cerere.
4. Dacă pe telefonul pierdut erai logat **cu parola**, sesiunea aceea nu e legată de passkey și **nu se închide** prin revocare sau prin schimbarea parolei (sesiunile sunt JWT fără stare pe server). Ca să o închizi: schimbă `AUTH_SECRET`/`NEXTAUTH_SECRET` pe server (toată lumea va trebui să intre din nou), apoi schimbă parola.
   Limita e cunoscută: închiderea individuală a sesiunilor cu parolă ar cere o coloană nouă în `User` („sesiuni valide după”), în afara acestei funcții (doar tabele noi).
5. Passkey-urile sincronizate prin iCloud Keychain / Google Password Manager rămân în contul Apple/Google: revocarea din admin le face inutilizabile pe site, oricare ar fi dispozitivul.

## Cum funcționează

| Pas | Rută | Detalii |
| --- | --- | --- |
| Opțiuni înregistrare | `POST /api/admin/passkey/register/options` | Doar cu sesiune de admin **și** login cu parola < 10 min sau `{ password }` corect (5 greșeli, apoi pauză crescătoare: `docs/login-protectie.md`). `authenticatorAttachment: platform`, `residentKey: preferred`, `userVerification: required`, atestare `none` |
| Verificare înregistrare | `POST /api/admin/passkey/register/verify` | Challenge-ul trebuie să fie al aceluiași utilizator. Se salvează cheia publică COSE, contorul, transporturile |
| Opțiuni login | `POST /api/auth/passkey/options` | Public, rate limit 20/min/IP. Credential descoperibil (fără nume de utilizator) |
| Verificare login | `POST /api/auth/passkey/verify` | Public, rate limit 10/min/IP. Verifică semnătura, originea, RP ID, contorul și `userVerified`. Întoarce un **tichet** de unică folosință (60 s) |
| Sesiune | `signIn('passkey', { ticket })` | Provider NextAuth `passkey` (în `src/auth.ts`): tichetul se schimbă în **aceeași sesiune JWT** ca la parolă (cookie httpOnly, Secure pe HTTPS, SameSite=Lax, 30 de zile, prelungită la folosire) |
| Listă / redenumire / revocare | `GET /api/admin/passkey`, `PATCH`/`DELETE /api/admin/passkey/[id]` | Doar propriile passkey-uri. Revocarea păstrează rândul (`revokedAt`) |

**Challenge-uri:** generate pe server (32 de octeți aleatori). În tabelul `AuthChallenge` se păstrează **doar SHA-256**, cu scopul (`register` / `login` / `ticket`), TTL 5 min (tichet: 60 s). Se marchează folosite **înainte** de verificarea criptografică, deci un răspuns nu poate fi reluat nici dacă verificarea pică. Challenge-ul din răspunsul clientului e folosit doar dacă hash-ul lui există, e nefolosit, neexpirat și are scopul potrivit. Contorul se actualizează condiționat (`WHERE counter = vechi`), deci două cereri paralele cu același răspuns nu trec amândouă.

**Sesiuni legate de passkey:** JWT-ul unei sesiuni pornite cu passkey conține id-ul passkey-ului. Callback-ul `jwt` verifică la fiecare citire a sesiunii că passkey-ul nu e revocat. Dacă e revocat, cookie-ul se șterge. Sesiunile pornite cu parola nu sunt afectate.

**Ce nu se loghează:** challenge-uri, tichete, ID-uri de credential, chei. Erorile bibliotecii WebAuthn (care pot conține challenge-uri) nu se loghează; în log apare doar `[passkey] eroare internă: <tip>`. Mesajele către utilizator sunt generice și nu dezvăluie dacă există un cont.

**Pagina de login** și tot `/admin` au acum `noindex, nofollow` (meta), pe lângă `Disallow: /admin/` din robots.txt.

## Variabile de mediu

| Variabilă | Obligatorie | Implicit |
| --- | --- | --- |
| `WEBAUTHN_RP_ID` | nu | hostname-ul din `WEBAUTHN_ORIGIN` / `AUTH_URL` → `parintelemarin.com` |
| `WEBAUTHN_ORIGIN` | nu | `AUTH_URL` / `NEXTAUTH_URL` / `NEXT_PUBLIC_SITE_URL` → `https://parintelemarin.com` |

Pe server `AUTH_URL=https://parintelemarin.com` există deja, deci **nu trebuie setat nimic nou**. Recomandat totuși explicit: `WEBAUTHN_RP_ID=parintelemarin.com` și `WEBAUTHN_ORIGIN=https://parintelemarin.com`.
RP ID-ul și originea **nu** se iau niciodată din antetele cererii. **Schimbarea RP ID-ului invalidează toate passkey-urile.**

## Migrare

- `backups/passkeys-schema-2026-12-23.sql`: creează doar `Passkey` și `AuthChallenge` (+ indexuri, FK `Passkey.userId → User.id ON DELETE CASCADE`). Nu modifică tabele existente.
- Anulare: `backups/passkeys-schema-ROLLBACK-2026-12-23.sql` (șterge doar cele 2 tabele noi; login-ul cu parola rămâne neatins).
- **Ordinea la livrare: întâi migrarea, apoi deploy-ul.** Codul nou citește `Passkey`/`AuthChallenge`; login-ul cu parola nu depinde de ele.

## Dependențe

`@simplewebauthn/server@14.2.1` și `@simplewebauthn/browser@14.2.0`. `next-auth@5.0.0-beta.31` declară `@simplewebauthn/*@^9` ca peer **opțional** (pentru providerul său WebAuthn experimental, nefolosit aici). Conflictul e rezolvat cu `overrides` în `package.json` (fără `--force` / `--legacy-peer-deps`); `npm ci` funcționează.

## Teste

- Unitare: `src/lib/passkey/*.test.ts` (31), cu un autentificator software ES256 și o bază Prisma în memorie: challenge expirat/refolosit/inventat/cu alt scop, origin și RP ID greșite, fără user verification, contor regresat, credential revocat/necunoscut, utilizator inexistent, userHandle străin, tichet expirat/refolosit, revocarea ultimei metode, redenumire.
- E2E: `e2e/passkeys.e2e.mjs`: PGlite + `next start` (build de producție) + Chromium cu autentificator WebAuthn virtual (CDP). Se rulează dintr-o copie fără `.env`:
  `OLD_SCHEMA_SQL=<schema main.sql> NEW_SCHEMA_SQL=backups/passkeys-schema-2026-12-23.sql PLAYWRIGHT_MODULE=<cale>/playwright/index.mjs node e2e/passkeys.e2e.mjs`

## Limite

- Rate limit-ul rutelor de passkey e în memorie (parola are contorul în bază: `docs/login-protectie.md`), per proces (Passenger poate porni 2 → până la 2×). Cheia e **ultima** adresă din `X-Forwarded-For` (cea scrisă de LiteSpeed), deci adresele inventate de client nu ocolesc limita; aceeași corecție se aplică și rate limit-ului de la „media de pe telefon”.
- iPhone: passkey-urile din iCloud Keychain au contorul mereu 0 (normal; verificarea de regresie se aplică doar autentificatoarelor cu contor).
- Pe un calculator fără autentificator integrat, butonul apare (browserul suportă WebAuthn), dar înregistrarea „platform” nu e posibilă; mesajul explică.
