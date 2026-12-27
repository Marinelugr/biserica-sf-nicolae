// Limitare simplă, în memorie, pe fereastră glisantă. Pe TopHost Passenger poate porni 2 procese,
// deci limita efectivă poate fi de până la 2× — acceptat: limita fermă (30 de fișiere) e în bază.

export class RateLimiter {
  private hits = new Map<string, number[]>()
  constructor(private readonly max: number, private readonly windowMs: number, private readonly maxKeys = 10_000) {}

  /** true = permis (și înregistrat); false = peste limită. */
  take(key: string, now: number = Date.now()): boolean {
    const from = now - this.windowMs
    const list = (this.hits.get(key) ?? []).filter(t => t > from)
    if (list.length >= this.max) { this.hits.set(key, list); return false }
    list.push(now)
    this.hits.set(key, list)
    if (this.hits.size > this.maxKeys) this.prune(now)
    return true
  }

  /** Uită cheia (ex. după o parolă corectă). */
  clear(key: string) { this.hits.delete(key) }

  private prune(now: number) {
    const from = now - this.windowMs
    for (const [k, list] of this.hits) if (!list.some(t => t > from)) this.hits.delete(k)
    // tot prea multe chei (atac cu IP-uri diferite): golim — mai bine permisiv decât memorie nelimitată
    if (this.hits.size > this.maxKeys) this.hits.clear()
  }
}

/**
 * IP-ul clientului de la LiteSpeed/Passenger. Folosit doar ca cheie în memorie, nu se loghează.
 * ULTIMA adresă din X-Forwarded-For e cea scrisă de serverul nostru; cele dinainte le poate trimite oricine
 * (cu ele limita s-ar ocoli). La fel ca `clientAddress` din src/lib/bible/reportCore.ts.
 */
export function clientIp(headers: Headers): string {
  const last = headers.get('x-forwarded-for')?.split(',').map(s => s.trim()).filter(Boolean).pop()
  return last || headers.get('x-real-ip')?.trim() || 'necunoscut'
}
