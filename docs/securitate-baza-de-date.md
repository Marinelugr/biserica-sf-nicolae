# Securitatea bazei de date (Supabase)

## Regula
Nimic din schema `public` nu este accesibil prin API-ul public al Supabase. Rolurile `anon` și `authenticated` nu au niciun drept, iar toate tabelele au Row Level Security (RLS) pornit, fără politici. Sunt două bariere independente: dacă una e slăbită din greșeală, cealaltă ține.

Site-ul nu are nevoie de API-ul public:

| Cine | Cum ajunge la date | Afectat de RLS |
|---|---|---|
| Aplicația, cron-urile, scripturile | Prisma, rolul `postgres` (deține tabelele, are BYPASSRLS) | nu |
| Încărcarea pozelor | `SUPABASE_SERVICE_ROLE_KEY`, doar pe server, doar Storage | nu |
| Telefonul, la video | adresă semnată de server, pentru un singur fișier | nu |
| Browserul vizitatorului | doar adresele publice ale pozelor din bucketul `images` | nu |

În codul trimis browserului nu există nicio cheie Supabase. Nu adăuga una: cheia `service_role` ocolește RLS și nu are voie să iasă de pe server.

## La fiecare migrare de schemă
1. Rulează SQL-ul migrării, ca rolul `postgres`.
2. Rulează din nou `prisma/securitate/acces-public.sql`. Se poate repeta oricând: pornește RLS pe tabelele noi și retrage drepturile. Dacă rămâne ceva deschis, se anulează singur.
3. Rulează `prisma/securitate/verificare.sql`: orice rând afișat este o problemă.

Tabelele, secvențele și funcțiile noi create de `postgres` nu mai primesc drepturi publice nici fără pasul 2 (`ALTER DEFAULT PRIVILEGES`), dar RLS nu pornește singur, așa că pasul 2 rămâne obligatoriu.

De știut:
- Drepturile implicite ale rolului intern `supabase_admin` nu pot fi schimbate de `postgres`. Ele contează doar pentru obiecte create de Supabase însuși în `public`; `verificare.sql` le arată.
- O funcție nouă, în orice schemă, nu mai poate fi executată de alte roluri fără `GRANT EXECUTE` explicit.
- Dacă o funcție a site-ului ar avea vreodată nevoie de acces public direct, se adaugă o politică minimă pe acel tabel, justificată aici.

## Storage
Există un singur bucket, `images`, public: oricine are adresa unei poze o poate deschide. `anon` nu poate lista fișierele (RLS pe `storage.objects`, fără politici). Originalele nesemnate nu sunt în Supabase, ci pe discul TopHost, în afara site-ului.

## Teste
- `e2e/acces-public.e2e.mjs`: fiecare operație, pe fiecare tabel, pentru ambele roluri, plus tabele și funcții noi.
- Orice suită E2E poate rula cu accesul închis: `node --import ./e2e/acces-public/rls-preload.mjs e2e/<suita>.e2e.mjs`.

## Întoarcere
SQL-ul de ROLLBACK este în `backups/` (nu în Git). Redeschide public toate tabelele, deci se folosește doar dacă aplicația nu mai poate citi baza.
