# parintelemarin.com

Site-ul bisericii „Sfântul Ierarh Nicolae” din Hîrtopul Mic: Next.js, React, Prisma și Supabase (Postgres și Storage).

## Pe calculator

```bash
npm install
npx prisma generate
npm run dev        # http://localhost:3000
```

Variabilele stau în `.env`, care nu se comite. Numele lor sunt în `docs/tophost/DEPLOY.md`, la „Secrete”.

```bash
npm test           # teste unitare
npm run lint
npm run build
```

Testele E2E sunt în `e2e/`; comanda e în capul fiecărui fișier.

## Publicare

Doar pe TopHost: `scripts/deploy-tophost.sh`, din `main`. Revenirea: `scripts/rollback-tophost.sh`.
Pașii, cron-urile și DNS-ul sunt în `docs/tophost/DEPLOY.md`.
