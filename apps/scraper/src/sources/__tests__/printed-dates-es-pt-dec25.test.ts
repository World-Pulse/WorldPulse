import { describe, expect, it } from 'vitest'
import { printedDay } from '../page-headlines'

// Dec 25, 2026: front pages in Spanish and Portuguese (Guatemala, Honduras, Cuba, Mozambique) print their days in
// words. The English and French forms keep working as before.
describe('printedDay in Spanish and Portuguese', () => {
  it('reads "24 de diciembre de 2026" and its Portuguese form', () => {
    expect(printedDay('Publicado el 24 de diciembre de 2026')).toBe('2026-12-24')
    expect(printedDay('Maputo, 3 de dezembro de 2026')).toBe('2026-12-03')
    expect(printedDay('9 de março de 2026')).toBe('2026-03-09')
    expect(printedDay('15 de setiembre del 2026')).toBe('2026-09-15')
  })
  it('reads month-first and short forms', () => {
    expect(printedDay('diciembre 24, 2026')).toBe('2026-12-24')
    expect(printedDay('24 dic. 2026 - 10:15')).toBe('2026-12-24')
    expect(printedDay('2 out 2026')).toBe('2026-10-02')
    expect(printedDay('Julio 4 de 2026')).toBe('2026-07-04')
  })
  it('keeps English and French', () => {
    expect(printedDay('December 20, 2026')).toBe('2026-12-20')
    expect(printedDay('23 December 2026')).toBe('2026-12-23')
    expect(printedDay('18 décembre 2026')).toBe('2026-12-18')
  })
  it('reads nothing from words that are not months', () => {
    expect(printedDay('Hace 3 horas')).toBe('')
    expect(printedDay('24 de equipos de 2026')).toBe('')
    expect(printedDay('31 de febrero de 2026')).toBe('')
  })
})
