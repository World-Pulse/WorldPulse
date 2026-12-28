import { it, expect } from 'vitest'
import { placeFromText, withoutNonPlaceNames } from '../geo'
const at = (t: string) => placeFromText(withoutNonPlaceNames(t, '', 'US')[0])
it("a US invasion, strike or attack on a country is that country's story (Dec 26)", () => {
  expect(at('Is a US invasion of Cuba next? Warship patrols, Pentagon drills fuel mounting fears of an imminent strike').countryCode).toBe('CU')
  expect(at('US strike on Venezuela, officials warn').countryCode).toBe('VE')
  expect(at('Is a US attack on Iran next?').countryCode).toBe('IR')
  expect(at('Israeli strikes against Lebanon, UN says').countryCode).toBe('LB')
})
it('other countries and plain US stories are unchanged', () => {
  expect(at('US jobs report beats forecasts').countryCode).toBe('US')
  expect(at('Strike in Kenya halts trains').countryCode).toBe('KE')
  expect(at('Attack on the US embassy in Baghdad').countryCode).toBe('IQ')
})
