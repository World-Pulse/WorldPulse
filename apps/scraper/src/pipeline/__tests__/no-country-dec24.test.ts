import { describe, expect, it } from 'vitest'
import { withLocalNames } from '../local-names'
import { withHomeNames } from '../geo'

/**
 * Dec 24, 2026: the stats chat's no-country read (claude/no-country-dec24.md; Devon, 2:29 PM ET: "Proceed on 1 and 2").
 * Names the place-finder missed in its sample: Hebrew, Korean, Bulgarian, Greek, Finnish, Polish and Bengali names and
 * endings, home abbreviations, and Spanish and Portuguese country adjectives (singular, lower case).
 */
const has = (text: string, name: string) => expect(text).toContain(name)

describe('names the place-finder missed (Dec 24)', () => {
  it('Hebrew', () => {
    has(withLocalNames('צבא כווית הודיע', 'he'), 'Kuwait')
    has(withLocalNames('נער נפצע בלאנוס שבארגנטינה', 'he'), 'Argentina')
  })
  it('Korean, and a Korean outlet\'s Japanese page', () => {
    has(withLocalNames('그리스 정부가 발표', 'ko'), 'Greece')
    has(withLocalNames('수원에서 화재', 'ko'), 'Suwon')
    expect(withLocalNames('고양이가 구조됐다', 'ko')).not.toContain('Goyang')
    has(withLocalNames('韓国軍「愛妓峰ツリー、屋外点灯式不可」', 'ko'), 'South Korea')
  })
  it('Bulgarian and Macedonian', () => {
    has(withLocalNames('какво би задържало младите в България', 'bg'), 'Bulgaria')
    has(withLocalNames('Пожар в София', 'bg'), 'Sofia')
    has(withLocalNames('Арестуваха кмета на сръбския Димитровград', 'bg'), 'Serbia')
    has(withLocalNames('Протест во Скопје', 'mk'), 'Skopje')
  })
  it('Greek suburbs of Athens', () => {
    has(withLocalNames('Αυτοκίνητο παρέσυρε γυναίκα στον Άλιμο', 'el'), 'Athens')
    has(withLocalNames('Κακοκαιρία στην Αττική', 'el'), 'Athens')
  })
  it('Finnish, Polish and Bengali endings', () => {
    has(withLocalNames('Tulipalo Jätkäsaaressa', 'fi'), 'Helsinki')
    has(withLocalNames('Kolari Tampereella', 'fi'), 'Tampere')
    has(withLocalNames('Powódź w Kinszasie', 'pl'), 'Kinshasa')
    has(withLocalNames('Niemiecki rząd ogłosił', 'pl'), 'Germany')
    has(withLocalNames('বেলুড় মঠে উৎসব', 'bn'), 'Kolkata')
  })
  it('Spanish and Portuguese adjectives: singular, lower case, not a surname or a roller coaster', () => {
    has(withLocalNames('Detienen a un niño ucraniano', 'es'), 'Ukraine')
    has(withLocalNames('Presidente argentino visita', 'pt'), 'Argentina')
    expect(withLocalNames('En riesgo más de mil mexicanos', 'es')).not.toContain('Mexico')
    expect(withLocalNames('Gabriel Leone será Renato Russo', 'pt')).not.toContain('Russia')
    expect(withLocalNames('Una montaña rusa en el parque', 'es')).not.toContain('Russia')
    expect(withLocalNames('Acidente na montanha-russa', 'pt')).not.toContain('Russia')
  })
  it('home abbreviations', () => {
    has(withHomeNames('WB Mine Deaths: 2 Company Officials Held', 'IN'), 'West Bengal')
    expect(withHomeNames('WB approves loan; the World Bank said', 'IN')).not.toContain('West Bengal')
    has(withHomeNames('Turista morre na orla de Guarujá (SP)', 'BR'), 'São Paulo')
    has(withHomeNames('Calor en CDMX', 'MX'), 'Mexico City')
    has(withHomeNames('Corte de luz en CABA', 'AR'), 'Buenos Aires')
    has(withHomeNames('NRW-Wetter an Weihnachten', 'DE'), 'Düsseldorf')
    has(withHomeNames('Göppinger Imbiss schließt', 'DE'), 'Stuttgart')
    has(withHomeNames('حادث مروع بالبحيرة', 'EG'), 'Egypt')
  })
})
