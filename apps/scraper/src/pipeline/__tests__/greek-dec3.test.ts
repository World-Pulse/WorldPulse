import { describe, it, expect } from 'vitest'
import { placeFromText } from '../geo'
import { withLocalNames } from '../local-names'

const el = (t: string) => placeFromText(withLocalNames(t, 'el')).countryCode ?? null

describe('Greek names, round 3 (Dec 3, 2026)', () => {
  it('pins by the country the story is about', () => {
    expect(el('Πλημμύρες στα Ιμαλάια: Το Νεπάλ ανακηρύσσει νεκρούς τους 3.915 αγνοούμενους')).toBe('NP')
    expect(el('Πρώην δήμαρχος, κρατούμενος για διακίνηση ναρκωτικών, επανεκλέγεται στον Ισημερινό')).toBe('EC')
    expect(el('Σεισμός στη Βολιβία και στο Μαρόκο')).not.toBeNull()
    expect(el('Δύο νεκροί στην Τανζανία από πλημμύρες')).toBe('TZ')
    expect(el('Συνάντηση στη Λιθουανία για την ασφάλεια')).toBe('LT')
  })
  it('leaves the equator alone', () => {
    expect(el('Ο ισημερινός κύκλος και ο καιρός')).toBeNull()
  })
})
