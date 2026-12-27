import { describe, expect, it } from 'vitest'
import { isSameOrigin, needsOriginCheck } from './sameOrigin'

const h = (o: Record<string, string>) => new Headers({ host: 'parintelemarin.com', ...o })

describe('CSRF: isSameOrigin', () => {
  it('acceptă doar originea proprie', () => {
    expect(isSameOrigin(h({ origin: 'https://parintelemarin.com' }))).toBe(true)
    expect(isSameOrigin(h({ origin: 'https://parintelemarin.com', 'sec-fetch-site': 'same-origin' }))).toBe(true)
    expect(isSameOrigin(h({ host: '127.0.0.1:3000', 'x-forwarded-host': 'parintelemarin.com', origin: 'https://parintelemarin.com' }))).toBe(true)
  })
  it('respinge alt site, subdomeniu, „null”, lipsa originii și Sec-Fetch-Site străin', () => {
    for (const origin of ['https://evil.example', 'https://x.parintelemarin.com', 'https://parintelemarin.com.evil.example', 'null', '']) {
      expect(isSameOrigin(h(origin ? { origin } : {})), origin).toBe(false)
    }
    for (const site of ['cross-site', 'same-site', 'none']) expect(isSameOrigin(h({ origin: 'https://parintelemarin.com', 'sec-fetch-site': site })), site).toBe(false)
  })
  it('doar metodele care schimbă ceva cer verificarea', () => {
    expect(['GET', 'HEAD'].some(needsOriginCheck)).toBe(false)
    expect(['POST', 'PUT', 'PATCH', 'DELETE'].every(needsOriginCheck)).toBe(true)
  })
})
