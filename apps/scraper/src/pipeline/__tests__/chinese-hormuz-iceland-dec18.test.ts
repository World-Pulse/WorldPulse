import { describe, it, expect } from 'vitest'
import { placeFromText } from '../geo'
import { withLocalNames } from '../local-names'

const zh = (t: string) => placeFromText(withLocalNames(t, 'zh'))

describe('Chinese straits and islands, Dec 18, 2026', () => {
  it('pins a tanker mined east of Hormuz at the strait, not at Tehran', () => {
    const p = zh('伊朗称霍尔木兹海峡以东一艘油轮起火')
    expect(p.countryCode).toBe('IR')
    expect(Math.round(p.lat as number)).toBe(27)
  })
  it('pins a jet diverted to Iceland at Iceland, not at Washington', () => {
    expect(zh('法航客机因技术原因紧急备降冰岛').countryCode).toBe('IS')
  })
  it('leaves other Chinese stories as they were', () => {
    expect(zh('伊朗宣布新措施').countryCode).toBe('IR')
  })
})
