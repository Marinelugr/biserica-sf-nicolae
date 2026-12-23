import { describe, it, expect } from 'vitest'
import { RateLimiter, clientIp } from './rateLimit'

describe('RateLimiter', () => {
  it('permite până la limită în fereastră, apoi refuză', () => {
    const rl = new RateLimiter(3, 1000)
    expect([rl.take('a', 0), rl.take('a', 1), rl.take('a', 2), rl.take('a', 3)]).toEqual([true, true, true, false])
  })

  it('chei separate (token vs IP)', () => {
    const rl = new RateLimiter(1, 1000)
    expect(rl.take('ip:1', 0)).toBe(true)
    expect(rl.take('ip:2', 0)).toBe(true)
    expect(rl.take('ip:1', 1)).toBe(false)
  })

  it('fereastra glisează', () => {
    const rl = new RateLimiter(2, 1000)
    rl.take('a', 0); rl.take('a', 500)
    expect(rl.take('a', 900)).toBe(false)
    expect(rl.take('a', 1001)).toBe(true)
  })

  it('memorie limitată la multe chei', () => {
    const rl = new RateLimiter(1, 1000, 10)
    for (let i = 0; i < 50; i++) rl.take(`k${i}`, 0)
    expect((rl as unknown as { hits: Map<string, number[]> }).hits.size).toBeLessThanOrEqual(10)
  })

  it('IP din x-forwarded-for: ultima adresă (scrisă de serverul nostru), nu cea trimisă de client', () => {
    expect(clientIp(new Headers({ 'x-forwarded-for': '1.2.3.4, 10.0.0.1' }))).toBe('10.0.0.1')
    // un client care inventează adrese în față nu-și schimbă cheia de limitare
    expect(clientIp(new Headers({ 'x-forwarded-for': 'fals-1, 203.0.113.9' }))).toBe(clientIp(new Headers({ 'x-forwarded-for': 'fals-2, 203.0.113.9' })))
    expect(clientIp(new Headers({ 'x-real-ip': ' 5.6.7.8 ' }))).toBe('5.6.7.8')
    expect(clientIp(new Headers())).toBe('necunoscut')
  })
})
