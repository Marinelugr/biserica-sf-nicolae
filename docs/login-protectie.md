# Protecția loginului cu parolă

## Pe scurt

- După **5 parole greșite** pe același cont, intrarea cu parola se oprește **15 minute**. Dacă se repetă: 30, 60, apoi
  câte 120 de minute. Blocarea **se ridică singură**, niciodată nu e permanentă.
- Schimbarea adresei IP nu ajută: contorul e pe cont. Separat, o adresă are voie **10 greșeli** pe orice conturi.
- **Face ID / amprenta merge și în timpul blocării.** De aceea merită activată pe telefon și pe calculator.
- *Admin → Setări → „Încercări de intrare”*: ultimele 20 de parole greșite (dată, IP mascat) și blocările active, cu **Deblochează**.

## Dacă ești blocat

1. Intră cu Face ID / amprentă, apoi *Setări → Deblochează*. Sau așteaptă: pagina de login spune câte minute mai sunt.
2. Dacă blocările se repetă fără să fi greșit tu, cineva îți știe emailul și încearcă parole. Contul e în siguranță; folosește
   passkey-ul. Încercările făcute în timpul blocării nu o prelungesc.

## Regulile

| Regulă | Valoare (`src/lib/login/policy.ts`) |
| --- | --- |
| Greșeli pe cont | 5; se adună dacă între ele sunt cel mult 15 minute |
| Greșeli pe IP (IPv6: pe rețeaua /64) | 10. Mai larg decât contul, ca o singură persoană care greșește să nu fie blocată de două ori |
| Orice parolă trimisă, de la un IP | 30 pe minut |
| Pauza | 15 → 30 → 60 → 120 de minute; după 24 de ore fără greșeli pornește iar de la 15 |
| Parola corectă | șterge contorul contului și nu se numără la IP |
| Confirmarea parolei la adăugarea unui passkey | aceeași regulă de 5, cu contor separat (o blocare a loginului nu o afectează) |

## Cum funcționează

- `src/lib/login/guard.server.ts` refolosește ce exista: `clientIp` (ultima adresă din `X-Forwarded-For`, cea scrisă de
  server; cele inventate de client nu contează), `RateLimiter` și cheia HMAC de la raportările din Biblie.
- **De ce în bază, nu doar în memorie:** Passenger oprește aplicația după 5 minute fără cereri și poate porni două
  procese. În memorie, o blocare de 15 minute s-ar pierde. `RateLimiter` rămâne primul filtru și rezerva: dacă tabelele
  lipsesc sau baza refuză scrierea, aceleași limite se țin în memorie, iar loginul merge.
- Încercarea se numără **înainte** de verificarea parolei, cu scriere condiționată: cererile simultane nu trec de limită.
- Cât ține blocarea, parola nici nu se verifică: nici cea corectă nu intră și răspunsul nu spune nimic despre ea.
- **Fără indicii despre conturi:** „Date incorecte.” și blocarea sunt identice pentru un email inexistent. Și acolo se
  face o verificare bcrypt cu același cost, iar orice refuz durează cel puțin 0,9 secunde.
- **Ce se păstrează:** contorul (`LoginThrottle`) are doar chei HMAC și IP-ul mascat; jurnalul (`LoginFailure`, 30 de zile)
  are data, IP-ul mascat și dacă emailul era al unui cont. Niciodată parola, emailul tastat sau IP-ul întreg.
- „Deblochează” cere sesiune de admin și merge de cel mult 5 ori la rând, apoi intră în aceeași pauză crescătoare. Treapta
  pauzei se păstrează: dacă greșelile continuă, următoarea blocare e mai lungă.
- **Compromis asumat:** cine îți știe emailul poate opri temporar intrarea cu parola. E prețul regulii „alt IP nu ocolește
  blocarea”. Passkey-ul nu e afectat, de aceea ține cel puțin unul activ.

## Celelalte rute de autentificare

| Rută | Limită |
| --- | --- |
| Login cu passkey: opțiuni / verificare | 20 / 10 pe minut și IP (existente) |
| Schimbarea tichetului de passkey în sesiune | 20 pe minut și IP (**nou**) |
| Înregistrare passkey | 30 pe minut și utilizator (existentă); confirmarea parolei: ca mai sus (**ținută acum în bază**) |
| Cod QR: generare | 20 pe minut și utilizator (**nou**) |
| Cod QR: pagina `/m/…` | 30 pe minut și IP (**nou**) |
| Cod QR: încărcări, coduri greșite | 60, respectiv 20 pe minut și IP (existente) |
| Cron-uri | secret lung, trimis în antet; nu se poate ghici, fără limită separată |

## Livrare

1. Backup al bazei, apoi `backups/login-protectie-schema-2026-12-27.sql` (două tabele noi, nimic existent nu se schimbă).
2. Merge și deploy ca de obicei. Nu sunt variabile noi.
3. Probă: într-o fereastră privată greșește parola o dată. Apare „Date incorecte.”, iar încercarea se vede în Setări.

Anulare: rollback-ul aplicației, **apoi** `backups/login-protectie-schema-ROLLBACK-2026-12-27.sql`.

## Teste

- Unitare: `src/lib/login/*.test.ts`, `src/app/api/admin/login-security/route.test.ts`.
- E2E: `e2e/login-protectie.e2e.mjs`, Chromium și WebKit, la 390 și 1440 px (comanda e în capul fișierului). În WebKit
  semnătura passkey o face scriptul, pentru că acel motor nu are autentificator virtual.
