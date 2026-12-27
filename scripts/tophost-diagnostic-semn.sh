#!/usr/bin/env bash
# Diagnostic „Semn pe poze” pe TopHost, ÎNAINTE de deploy (docs/semn-poze.md). Îl rulează Marin, de pe Mac:
#   scripts/tophost-diagnostic-semn.sh
# Nu atinge aplicația, baza sau Supabase. Creează ~/parohie-originale (dacă lipsește), scrie acolo un fișier de probă,
# verifică din afară că nu se poate descărca, apoi șterge fișierul de probă. Durează sub un minut.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/tophost-lib.sh

PROBE="proba-$(openssl rand -hex 12).txt"
SECRET="continut-privat-$(openssl rand -hex 12)"
cleanup() { remote "rm -f ~/parohie-originale/$PROBE" || log "șterge manual ~/parohie-originale/$PROBE"; }
trap cleanup EXIT

log "sharp, memorie și timp pe server"
{ sed 's/^export //' src/lib/sign/glyphs.generated.ts; cat scripts/tophost-diagnostic-semn.mjs; } \
  | remote "cd ~/parohie/app && PATH=~/nodevenv/parohie/22/bin:\$PATH PROBE=$PROBE SECRET=$SECRET node --input-type=module -"

log "spațiul contului"
remote "uapi Quota get_quota_info 2>/dev/null | grep -E 'megabyte_limit|megabytes_used|inodes_used' || quota -s"

log "folderul originalelor NU trebuie să fie accesibil pe web"
leaks=0
for p in "parohie-originale/$PROBE" "~parintel/parohie-originale/$PROBE" "../parohie-originale/$PROBE" "%2e%2e/parohie-originale/$PROBE" "foto/x/..%2f..%2fparohie-originale%2f$PROBE" "$PROBE"; do
  body=$(curl -sS --path-as-is --max-time 15 --resolve "$SITE_HOST:443:$SERVER_IP" -w '\n%{http_code}' "https://$SITE_HOST/$p" || true)
  if grep -q "$SECRET" <<<"$body"; then log "✗ ACCESIBIL: /$p"; leaks=1; else log "✓ /$p → ${body##*$'\n'}"; fi
done
[ "$leaks" = 0 ] || die "originalele se pot descărca de pe web: NU face deploy"
log "gata: totul e în regulă dacă mai sus nu apare niciun ✗"
