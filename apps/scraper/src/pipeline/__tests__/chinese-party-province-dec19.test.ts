import { describe, it, expect } from 'vitest'
import { placeFromText } from '../geo'
import { withLocalNames } from '../local-names'
import { scriptPlaces } from '../insert-signal'

describe('Chinese Party congresses of a province, Dec 19, 2026', () => {
  it('does not read the Party of a province as China', () => {
    const t = '中国共产党辽宁省第十四次代表大会胜利闭幕'
    expect(placeFromText(withLocalNames(t, 'zh')).point).toBe(false)
    expect(scriptPlaces(withLocalNames(t, 'zh'))).toContain('Liaoning')
  })
  it('still reads the Party and China elsewhere as China', () => {
    expect(placeFromText(withLocalNames('中国共产党举行新闻发布会', 'zh')).countryCode).toBe('CN')
    expect(placeFromText(withLocalNames('中国经济增长放缓', 'zh')).countryCode).toBe('CN')
  })
})
