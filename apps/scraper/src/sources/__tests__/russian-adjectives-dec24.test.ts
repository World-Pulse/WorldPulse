/**
 * Dec 24, 2026: in Russian a country's adjective names it, as "Polish president" does in English. TASS's "Польский
 * президент просит вернуть пуговицу" sat at Moscow, the outlet's home. American, British and English are left out, as in English.
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../lib/redis', () => ({ redis: {} }))

const { inferGeo } = await import('../news-rss')

const outlet = (countryCode: string) =>
  ({ id: 'no-pin', defaultLat: 0, defaultLng: 0, defaultLocation: 'x', countryCode, language: 'ru' }) as never
const country = (title: string, cc = 'RU') => (inferGeo(title, '', outlet(cc)) as { countryCode?: string } | null)?.countryCode ?? null

describe('Russian country adjectives', () => {
  const cases: Array<[string, string]> = [
    ['Польский президент просит вернуть оторванную в потасовке пуговицу', 'PL'],
    ['Турецкий суд приговорил журналиста', 'TR'],
    ['Венгерские власти закрыли границу', 'HU'],
    ['Сирийская армия вошла в город', 'SY'],
    ['Финский министр обсудил поставки газа', 'FI'],
    ['Израильские самолёты нанесли удар', 'IL'],
    ['Немецкого посла вызвали в МИД', 'DE'],
    ['Китайский автопром растёт', 'CN'],
  ]
  for (const [title, cc] of cases) it(title, () => expect(country(title)).toBe(cc))

  it('leaves American, British and the Indian Ocean alone', () => {
    expect(country('Американский рэпер выпустил альбом')).not.toBe('US')
    expect(country('Британский актёр получил награду')).not.toBe('GB')
    expect(country('Индийский океан взволновался')).not.toBe('IN')
  })
})
