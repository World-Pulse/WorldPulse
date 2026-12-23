import { describe, it, expect } from 'vitest'
import { placeFromText } from '../geo'
import { withLocalNames } from '../local-names'

describe('Vietnamese "Việt Mỹ" is a name, Dec 20, 2026', () => {
  it('does not read a Viet-America hospital as the United States', () => {
    const t = '3 gia đình quân nhân hiếm muộn được hỗ trợ 100% chi phí IVF tại Bệnh viện Việt Mỹ'
    expect(placeFromText(withLocalNames(t, 'vi')).countryCode).not.toBe('US')
  })
  it('still reads Mỹ as the United States elsewhere', () => {
    expect(placeFromText(withLocalNames('Tổng thống Mỹ phát biểu tại Washington', 'vi')).countryCode).toBe('US')
  })
})
