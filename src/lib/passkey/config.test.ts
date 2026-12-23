import { describe, expect, it } from 'vitest'
import { cleanLabel, defaultLabel, webAuthnConfig } from './config'

describe('webAuthnConfig', () => {
  it('din AUTH_URL în producție: rpID fără subdomeniu și origine HTTPS', () => {
    expect(webAuthnConfig({ AUTH_URL: 'https://parintelemarin.com' })).toEqual({ rpID: 'parintelemarin.com', origin: 'https://parintelemarin.com' })
  })
  it('variabilele WEBAUTHN_* au prioritate', () => {
    expect(webAuthnConfig({ AUTH_URL: 'https://x.ro', WEBAUTHN_ORIGIN: 'http://localhost:3000/', WEBAUTHN_RP_ID: 'localhost' })).toEqual({ rpID: 'localhost', origin: 'http://localhost:3000' })
  })
  it('implicit: parintelemarin.com', () => {
    expect(webAuthnConfig({}).rpID).toBe('parintelemarin.com')
  })
})

describe('etichete', () => {
  it('eticheta implicită din User-Agent', () => {
    expect(defaultLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe('iPhone')
    expect(defaultLabel('Mozilla/5.0 (Linux; Android 15; Pixel 9)')).toBe('Telefon Android')
    expect(defaultLabel(null)).toBe('Dispozitiv')
  })
  it('cleanLabel: fără HTML/control, max 60, gol → implicit', () => {
    expect(cleanLabel('<script>x</script>', 'D')).toBe('scriptx/script')
    expect(cleanLabel('a'.repeat(100), 'D')).toHaveLength(60)
    expect(cleanLabel('  ', 'D')).toBe('D')
    expect(cleanLabel(42, 'D')).toBe('D')
  })
})
