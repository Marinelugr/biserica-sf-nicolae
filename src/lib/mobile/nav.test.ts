import { describe, expect, it } from 'vitest'
import { afterLoginPath, safeAdminNext } from './nav'

describe('după login', () => {
  it('acceptă doar căi din /admin', () => {
    expect(safeAdminNext('/admin/mobil')).toBe('/admin/mobil')
    expect(safeAdminNext('/admin/mobil/nou?tip=stire')).toBe('/admin/mobil/nou?tip=stire')
    expect(safeAdminNext('/admin')).toBe('/admin')
    for (const bad of ['https://evil.example/admin', '//evil.example', '/administrator', '/admin/../x', '/admin/login', '/admin\\evil', '/admin/x?a=<b>', '', null]) {
      expect(safeAdminNext(bad as string)).toBeNull()
    }
  })
  it('în aplicația instalată, implicit /admin/mobil', () => {
    expect(afterLoginPath('', true)).toBe('/admin/mobil')
    expect(afterLoginPath('', false)).toBe('/admin')
    expect(afterLoginPath('?next=%2Fadmin%2Fsetari', true)).toBe('/admin/setari')
    expect(afterLoginPath('?next=https%3A%2F%2Fevil.example', false)).toBe('/admin')
  })
})
