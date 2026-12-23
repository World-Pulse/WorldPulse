/**
 * Dec 17, 2026 live read: Medcom.id's "Putri Giorgia Meloni Kirim Surat ke Presiden Korsel" was pinned at Surat,
 * Gujarat. Indonesian and Malay "surat" is a letter or document.
 */
import { describe, it, expect } from 'vitest'
import { withHomeNames, placeFromText } from '../geo'

describe('Indonesian and Malay "Surat"', () => {
  it('is a letter, not the Indian city', () => {
    expect(withHomeNames('Putri Giorgia Meloni Kirim Surat ke Presiden Korsel', 'ID')).not.toMatch(/Surat/)
    expect(withHomeNames('Surat Edaran Menteri soal libur', 'ID')).not.toMatch(/Surat/)
    expect(withHomeNames('Surat pengesahan dihantar', 'MY')).not.toMatch(/Surat/)
    expect(placeFromText(withHomeNames('Putri Giorgia Meloni Kirim Surat ke Presiden Korsel', 'ID'))?.name || '').not.toMatch(/Surat/i)
  })
  it('keeps the city when the text names India, and for other outlets', () => {
    expect(withHomeNames('Kebakaran pabrik tekstil di Surat, India', 'ID')).toMatch(/Surat/)
    expect(withHomeNames('Kebakaran di Surat Gujarat', 'ID')).toMatch(/Surat/)
    expect(withHomeNames('Fire at a textile mill in Surat', 'IN')).toMatch(/Surat/)
    expect(withHomeNames('Kapal ke Surat Thani', 'ID')).toMatch(/Surat Thani/)
  })
  it('still reads Bursa as the exchange', () => {
    expect(withHomeNames('Saham di Bursa naik', 'ID')).toMatch(/the bourse/)
  })
})
