/**
 * Dec 10, 2026 live read: La Nación's "incendio en calle de Tibás" and Infobae's "Escuelas de Broward finalizan las
 * vacaciones" had no pin because the gazetteer lacked Costa Rica's San José suburbs and Broward County.
 */
import { describe, it, expect } from 'vitest'
import { placeFromText } from '../geo'

describe('Costa Rica suburbs and Broward', () => {
  it('pins Tibás, Escazú and Heredia in Costa Rica', () => {
    for (const t of ['Bomberos atendió incendio en calle de Tibás', 'Accidente en Escazú deja dos heridos', 'Robo en Heredia']) {
      const r = placeFromText(t) as { point: boolean; countryCode?: string }
      expect(r.point).toBe(true)
      expect(r.countryCode).toBe('CR')
    }
  })
  it('pins Broward schools in Florida', () => {
    const r = placeFromText('Escuelas de Broward finalizan las vacaciones') as { point: boolean; countryCode?: string }
    expect(r.point).toBe(true)
    expect(r.countryCode).toBe('US')
  })
})
