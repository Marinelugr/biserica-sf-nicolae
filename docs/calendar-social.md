# Calendarul zilei pe rețelele sociale

O dată pe zi, la 04:00 (ora Chișinăului), site-ul poate posta calendarul zilei pe Telegram și pe pagina de Facebook.
Ambele destinații sunt **OPRITE** la început. Nimic nu se postează până nu le pornești din **Admin → Calendarul zilei**
(`/admin/calendar-social`, cu legătură și din „Postează de pe telefon”).

## Ce conține postarea și de unde vine

| Rând | Sursa | Când lipsește |
| --- | --- | --- |
| Data + stilul vechi | calculată | niciodată |
| Sărbătoarea | aceleași liste și calcule ca pagina `/calendar` | dacă ziua nu e în listă |
| Postul | perioadele de post și zilele de post aspru ale paginii `/calendar` | în afara lor |
| Sfinții zilei | tabela `Saint` (cron-ul „sfinții zilei”) | dacă nu există sau datele sunt neverosimile |
| Citirile | **nu există pe site** (evanghelia de pe prima pagină e un text fix) | mereu |
| Linkul zilei | `/calendar?zi=…&luna=…&an=…` | niciodată |

- Peste 4 sfinți: primii 3 și „și alții”. Întâi cei marcați în baza de date (`MARE`, `praznic`), apoi ordinea din calendarul-sursă.
- Miercurile și vinerile de peste an nu apar ca zile de post: site-ul nu are regula lor, cu dezlegări. La fel, „Zi fără post” nu se scrie.
- Tabela `Saint` nu are an, deci păstrează duminici și praznice mobile din alți ani, citiri și „Zi fara post”. Postarea ia doar
  intrările care încep limpede ca nume de sfânt. O zi cu peste 60 de intrări e socotită importată greșit și sfinții se omit
  (azi, doar 12 aprilie: 4767 de rânduri).
- Zi fără sfinți: se postează data, sărbătoarea/postul și linkul; jurnalul notează asta.
- Imagine: calendarul nu are o imagine proprie, doar fotografia generală a site-ului, deci se trimit text și link.

## Ce ai de făcut

### 1. Baza de date și deploy

1. Rulează `backups/calendar-social-schema-2026-12-27.sql` (un tabel nou, `SocialPost`), înainte de deploy.
2. Deploy. Revenire: deploy la versiunea veche, apoi `backups/calendar-social-schema-ROLLBACK-2026-12-27.sql`.

### 2. Telegram

1. În Telegram, scrie-i lui **@BotFather**: `/newbot`, alege numele. Primești token-ul. Nu îl trimite nimănui.
2. Creează canalul (sau folosește unul existent) și adaugă botul ca **administrator**, cu dreptul de a publica mesaje.
3. Pentru probă, fă întâi un canal **privat** separat.
4. Pune pe server, în `~/.config/parohie/env` (pașii din `docs/tophost/DEPLOY.md`, „Rotirea unui secret”):
   - `TELEGRAM_BOT_TOKEN`
   - `TELEGRAM_CHANNEL_ID`: `@numele_canalului` la un canal public sau id-ul `-100…` la unul privat.
5. Admin → Calendarul zilei → Telegram → **Verifică legătura** (doar citește), apoi pornește comutatorul.

### 3. Facebook

**Concluzie: pare realizabil pentru pagina ta, fără Tech Provider, dar nu e dovedit până la prima postare reală.**

- Accesul standard e dat pentru oamenii cu rol în aplicație, iar verificarea firmei e cerută în documentație la accesul
  avansat (când aplicația lucrează pentru alții). Tu ești administrator și al aplicației, și al paginii.
- **Modul dezvoltare nu ajunge:** documentația spune că ce se creează în acest mod se vede doar de cei cu rol în
  aplicație. Aplicația trebuie trecută în modul publicat (Live).
- **Neconfirmat:** documentația nu spune limpede că, în Live și doar cu acces standard, postarea e văzută de toți. Dacă
  Meta cere totuși App Review sau verificare, oprește-te aici; Telegram merge separat.
- Trebuie să fie o **pagină** Facebook. Nu am confirmat că un profil personal ar putea primi postări prin API; verifică ce este `PreotMarin`.

Pași:

1. Pe developers.facebook.com, în aplicația ta (sau una nouă, tip Business), cazul de utilizare pentru administrarea paginilor.
2. În Graph API Explorer, generează un token de utilizator cu `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`.
   Documentația paginii de postare mai enumeră `pages_manage_engagement` și `pages_read_user_engagement`; adaugă-le doar dacă Meta le cere.
3. Prelungește token-ul de utilizator (~60 de zile), apoi cere `/me/accounts` cu el. De acolo ia `id` și `access_token` ale paginii.
   Token-ul de pagină obținut astfel nu are dată de expirare, dar poate fi anulat (de exemplu la schimbarea parolei).
4. Treci aplicația în modul Live.
5. Pune pe server `FACEBOOK_PAGE_ID` și `FACEBOOK_PAGE_TOKEN`.
6. Admin → Facebook → **Verifică legătura**, pornește comutatorul, apoi **Postează acum** și uită-te la postare
   **dintr-o fereastră privată, fără cont**. Dacă nu se vede, oprește comutatorul.

### 4. Cron în cPanel

În crontab, în blocul `# BEGIN parohie-cron` … `# END parohie-cron` (are deja `CRON_TZ=UTC`):

```
*/10 1-3 * * * $HOME/bin/parohie-cron.sh /api/cron/social-calendar >/dev/null 2>&1
```

Acoperă 04:00 și iarna (02:00 UTC), și vara (01:00 UTC). În afara orei 04:xx locale, ruta nu face nimic.

## Oprire și reînnoirea token-ului

- Oprire: comutatorul din admin. Are efect imediat, și pentru cron, și pentru „Postează acum”.
- Token Telegram nou: @BotFather → `/revoke`, apoi înlocuiești `TELEGRAM_BOT_TOKEN`.
- Token Facebook nou: pașii 2, 3 și 5 de mai sus.
- După orice schimbare: `touch ~/parohie/tmp/restart.txt`, apoi „Verifică legătura”.

## O singură postare pe zi

- Constrângere unică pe zi + destinație și revendicare atomică a rândului; rulările simultane nu dublează postarea.
- Cel mult 6 încercări pe zi, doar după un refuz sigur.
- Dacă răspunsul se pierde, starea devine **incert**. Facebook: la următoarea rulare se caută postarea în pagină, iar dacă nu
  există se reia. Telegram: botul nu poate citi canalul, deci adminul te întreabă dacă postarea apare; până atunci nu se repetă.

## Jurnalul

- Admin → Calendarul zilei → „Ultimele 14 postări”; complet, în tabela `SocialPost` (90 de zile).
- `~/logs/parohie-cron.log`: `success` este fals când o postare a eșuat sau e incertă.
- În jurnalul aplicației, liniile `[calendar-social]`. Token-urile nu apar nicăieri.

## Teste

`npx vitest run src/lib/social-calendar` și `e2e/calendar-social.e2e.mjs` (antetul scriptului spune cum se rulează).
Variabilele `SOCIAL_TEST_*_BASE` sunt doar pentru E2E și acceptă numai `http://127.0.0.1:<port>`.

## Surse

[Pages API: posts](https://developers.facebook.com/docs/pages-api/posts) ·
[Access levels](https://developers.facebook.com/docs/graph-api/overview/access-levels) ·
[App modes](https://developers.facebook.com/docs/development/build-and-test/app-modes) ·
[Long-lived tokens](https://developers.facebook.com/docs/facebook-login/guides/access-tokens/get-long-lived) ·
[Telegram Bot API](https://core.telegram.org/bots/api) (consultate pe 27.12.2026)
