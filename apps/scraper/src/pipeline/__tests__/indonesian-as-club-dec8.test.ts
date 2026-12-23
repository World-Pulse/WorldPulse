/**
 * Dec 8, 2026 live read: mediaindonesia.com and antaranews.com's "AS Roma vs Sporting CP" stories were pinned in the
 * United States, because Indonesian "AS" is Amerika Serikat. A club named AS (Roma, Monaco) is not the country.
 */
import { describe, it, expect } from 'vitest'
import { withLocalNames } from '../local-names'

describe('Indonesian "AS"', () => {
  it('leaves the clubs AS Roma and AS Monaco alone', () => {
    expect(withLocalNames('AS Roma imbang lawan Sporting CP di kandang sendiri', 'id')).not.toMatch(/United States/)
    expect(withLocalNames('Hasil Liga Champions: AS Roma vs Sporting CP Berakhir Imbang Tanpa Gol', 'id')).not.toMatch(/United States/)
    expect(withLocalNames('Kemenangan AS Monaco atas Lille', 'id')).not.toMatch(/United States/)
  })
  it('still reads AS as the United States otherwise', () => {
    expect(withLocalNames('Sanksi AS terhadap Iran diperluas', 'id')).toMatch(/United States/)
    expect(withLocalNames('Presiden AS bertemu Prabowo', 'id')).toMatch(/United States/)
  })
})
