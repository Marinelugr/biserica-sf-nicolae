import { describe, it, expect } from 'vitest'
import { parseIdList, parseItem, parseProgram } from './validate'

describe('parseProgram', () => {
  it('creare: slug generat din titlu', () => expect(parseProgram({ title: 'Copil sănătos / Copil liniștit', group: 'COPII' }, false)).toEqual({ title: 'Copil sănătos / Copil liniștit', slug: 'copil-sanatos-copil-linistit', group: 'COPII' }))
  it('creare fără titlu sau grupă → 400', () => {
    expect(() => parseProgram({ group: 'COPII' }, false)).toThrow(/Titlu/)
    expect(() => parseProgram({ title: 'X', group: 'ALTA' }, false)).toThrow(/grupa/)
  })
  it('slug invalid → 400', () => expect(() => parseProgram({ slug: 'Cu Spații' }, true)).toThrow(/slug/))
  it('PATCH parțial: doar câmpurile trimise', () => expect(parseProgram({ published: false }, true)).toEqual({ published: false }))
  it('durata între 1 și 366', () => {
    expect(parseProgram({ durationDays: '40' }, true)).toEqual({ durationDays: 40 })
    expect(() => parseProgram({ durationDays: 0 }, true)).toThrow()
    expect(() => parseProgram({ durationDays: 2.5 }, true)).toThrow()
  })
  it('notă goală → null', () => expect(parseProgram({ intro: '  ' }, true)).toEqual({ intro: null }))
  it('corp invalid', () => { expect(() => parseProgram(null, true)).toThrow(); expect(() => parseProgram([], true)).toThrow() })
})

describe('parseItem', () => {
  it('element nou', () => expect(parseItem({ kind: 'ACATIST', label: ' Acatistul Sfântului Spiridon ', rotates: true }, false)).toEqual({ kind: 'ACATIST', label: 'Acatistul Sfântului Spiridon', rotates: true }))
  it('tip necunoscut → 400', () => expect(() => parseItem({ kind: 'X', label: 'a' }, false)).toThrow(/tipul/))
  it('legare / dezlegare', () => {
    expect(parseItem({ linkedContentId: 'cm123' }, true)).toEqual({ linkedContentId: 'cm123' })
    expect(parseItem({ linkedContentId: null }, true)).toEqual({ linkedContentId: null })
    expect(() => parseItem({ linkedContentId: '../x' }, true)).toThrow()
  })
  it('text prea lung', () => expect(() => parseItem({ label: 'a'.repeat(301) }, true)).toThrow(/300/))
})

describe('parseIdList', () => {
  it('ok', () => expect(parseIdList({ ids: ['a', 'b'] })).toEqual(['a', 'b']))
  it('dubluri / tipuri greșite → 400', () => {
    expect(() => parseIdList({ ids: ['a', 'a'] })).toThrow()
    expect(() => parseIdList({ ids: [1] })).toThrow()
    expect(() => parseIdList({})).toThrow()
  })
})
