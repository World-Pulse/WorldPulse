/**
 * Word rules for a news item's category (pipeline/categories.ts), shared by
 * the RSS reader and classify.ts. Headlines from the live site, Oct 10–11, 2026.
 */

import { describe, it, expect } from 'vitest'
import { categorizeText, categorizeArticle, lede } from '../categories'

describe('categorizeText', () => {
  it('files health stories in Portuguese, Spanish, French and German by their disease words', () => {
    expect(categorizeText('Quatro casos de tuberculose em Câmara de Lobos na Madeira')).toBe('health')
    expect(categorizeText('Brote de sarampión en Chihuahua suma 40 casos')).toBe('health')
    expect(categorizeText('Nouveau foyer de rougeole dans le Doubs')).toBe('health')
    expect(categorizeText('Masern: Zahl der Fälle in Berlin steigt')).toBe('health')
    expect(categorizeText('Campanha de vacinas chega a 200 escolas')).toBe('health')
  })
  it('files the stories the old rules got wrong', () => {
    expect(categorizeText('Pope Leo XIV to undergo surgery to remove lump on lung')).toBe('health')
    expect(categorizeText('Children among 109 dead after boat capsizes off Djibouti, UN says')).toBe('disaster')
    expect(categorizeText('Riyadh airport strike kills 12, Saudi Arabia threatens decisive response')).toBe('conflict')
    expect(categorizeText('Shooter kills 8 people and himself in Pennsylvania — police')).toBe('conflict')
    expect(categorizeText('Escalating fighting in Yemen worsens food security crisis')).toBe('conflict')
    expect(categorizeText('Nursing shortage prompts Philly schools to offer loan repayment')).toBe('health')
    expect(categorizeText('Tunisia\'s Carthage Music Days puts its faith in the local scene')).toBe('culture')
  })

  it('files deadly accidents as disasters, not conflict (Nov 27, 2026: the Cairo fuel tanker fire went to Bluesky as CONFLICT)', () => {
    // the story's own headlines, as filed under conflict that day
    expect(categorizeText('31 killed in Egypt in fuel tanker explosion')).toBe('disaster')
    expect(categorizeText('Fuel tanker explosion kills 31 on Egyptian highway')).toBe('disaster')
    expect(categorizeText('31 killed in Egypt fuel tanker fire; PM Shehbaz offers condolences')).toBe('disaster')
    expect(categorizeText('Egypt detains driver over Cairo fuel tanker fire that killed 31')).toBe('disaster')
    expect(categorizeText('Egypt arrests driver accused of causing deadly Cairo fuel tanker crash')).toBe('disaster')
    expect(categorizeText('Saudi Arabia extends condolences to Egypt over deadly fuel tanker explosion in Giza')).toBe('disaster')
    expect(categorizeText('Mirziyoyev sends condolences to Egyptian president over Cairo fire that killed 31')).toBe('disaster')
    expect(categorizeText('Gas cylinder explosion kills 6 at a restaurant in Lahore')).toBe('disaster')
    expect(categorizeText('Fireworks warehouse blast kills 9 in Mexico')).toBe('disaster')
    // the same fire's other headlines (its reports still under conflict after the first repair)
    expect(categorizeText('At least 30 killed in Egypt vehicle fire, health ministry says')).toBe('disaster')
    expect(categorizeText('At least 30 killed in highway fire in Cairo district')).toBe('disaster')
    expect(categorizeText('Egypt: 31 people killed in Cairo after fuel truck overturns')).toBe('disaster')
    expect(categorizeText('Fuel truck fire kills 30, injures 15 in Cairo')).toBe('disaster')
    expect(categorizeText('Deadly fire erupts near Cairo killing dozens of people')).toBe('disaster')
  })
  it('keeps a tanker hit in fighting under conflict', () => {
    expect(categorizeText('Drone strike sets off fuel tanker explosion in Gaza, 5 killed')).toBe('conflict')
    expect(categorizeText('Houthi attack causes oil tanker fire in the Red Sea')).toBe('conflict')
    expect(categorizeText('Russian missiles hit Odesa; gas station fire kills 3')).toBe('conflict')
    expect(categorizeText('Explosion kills 5 at a wedding hall in Kabul')).toBe('conflict')
    expect(categorizeText('Troops open deadly fire on protesters in Nairobi')).toBe('conflict')
    expect(categorizeText('Israeli forces open deadly fire on Gaza aid seekers')).not.toBe('disaster')
    expect(categorizeText('Gunmen open deadly fire at a market in Abuja')).not.toBe('disaster')
    expect(categorizeText('Deadly fire in Lagos market kills 12')).toBe('disaster')
    expect(categorizeText('Car bomb sets off highway fire near Mogadishu, 7 killed')).toBe('conflict')
  })

  it('files a game, a film sequel and an AI lab story by topic, not by the outlet (Nov 20 live read)', () => {
    expect(categorizeText('Grand Theft Auto VI takes record $3.8 bn on first day')).toBe('culture')
    expect(categorizeText("'Home Alone' sequel at Disney: Macaulay Culkin to return as Kevin McCallister")).toBe('culture')
    expect(categorizeText("Claude solved math's greatest riddle, says Anthropic researcher")).toBe('technology')
  })

  it('files club football as sports, not politics, and leaves strikes alone', () => {
    expect(categorizeText('Ten Hag tells Ronaldo he is not in his plans')).toBe('sports')
    expect(categorizeText('Soccer striker completes move after transfer talks')).toBe('sports')
    expect(categorizeText('Football club mourns fans killed in stadium crush')).toBe('sports')
    expect(categorizeText('Missile strike on a football pitch kills 5')).toBe('conflict')
    expect(categorizeText('Air strike hits village, 3 killed')).toBe('conflict')
  })

  it('files gymnastics, swimming and other everyday sports as sports, not politics', () => {
    expect(categorizeText('Gymnast wins gold for Algeria at the world championships')).toBe('sports')
    expect(categorizeText('Swimmer breaks national record in Lagos')).toBe('sports')
    expect(categorizeText('Boxing champion visits parliament')).toBe('sports')
    expect(categorizeText('Gunmen attack swimming pool, 4 killed')).toBe('conflict')
    expect(categorizeText('Morocco named hosts of the Africa Cup of Nations as AFCON moves to a two-year cycle')).toBe('sports')
    expect(categorizeText('Copa América draw announced')).toBe('sports')
  })

  it('reads care words in a headline only, and not "rushed to hospital"', () => {
    expect(categorizeText('Two Carlton players treated in hospital after needing care')).toBeNull()
    // The description's "medical evacuation" doesn't make a sea standoff health news
    expect(categorizeText(
      "Marcos sees 'new phase' of escalation in West Philippine Sea",
      "President Marcos said China's obstruction of a medical evacuation mission signalled a new phase.",
    )).toBeNull()
  })

  it('leaves names and figures of speech alone', () => {
    // "Oscar" the man, a "novel approach", a career "derailed", a "bestselling" car
    expect(categorizeText('Anti-ICE protests in New York', 'Protesters demand action after officers shot Oscar Belgal.')).toBeNull()
    expect(categorizeText('Case study: Apartment solar? A novel approach from Bucharest')).toBeNull()
    expect(categorizeText('Ex-TV host recalls washing dishes', 'A drug scandal derailed his entertainment career.')).toBeNull()
    expect(categorizeText("The EU's China dilemma", "The Jaecoo 7 became Britain's bestselling car.")).toBeNull()
    // "who" the pronoun isn't the WHO
    expect(categorizeText('A Working-Class Marxist Who Faced the Apocalypse')).toBeNull()
  })

  it('keeps an animal attack out of conflict', () => {
    expect(categorizeText('Man dies after entering tiger enclosure at UK zoo')).toBe('other')
  })
})

describe('categorizeArticle', () => {
  it('reads the headline, then the opening', () => {
    expect(categorizeArticle('Ruas confirmed as governor with 50.88%', 'Ruas won the runoff election on Sunday.')).toBe('elections')
    expect(categorizeArticle('Panama counts the damage', 'A powerful earthquake shook the country overnight.')).toBe('disaster')
  })

  it('falls back to politics, then urgent wording, then "other"', () => {
    expect(categorizeArticle('Trump urges Zelensky replacement as diesel row rages', null)).toBe('geopolitics')
    expect(categorizeArticle('India braces for second day of major protests', null)).toBe('geopolitics')
    expect(categorizeArticle('Residents told to leave', 'An evacuation order was issued at noon.')).toBe('breaking')
    expect(categorizeArticle("Love Island's Anton Danyluk hard launches new girlfriend", null)).toBe('other')
    expect(categorizeArticle('How Philly’s best ice cream gets made', '')).toBe('other')
  })

  it("doesn't read the rest of a long article", () => {
    const body = `${'The novelist spent a decade on the book, she said. '.repeat(10)}Her late uncle fought in the war.`
    expect(categorizeArticle('Alicia Malone mixes popcorn and blood in her first mystery', body)).toBe('culture')
  })
})

describe('lede', () => {
  it('keeps short text and cuts long text at a word', () => {
    expect(lede('  A short\n opening. ')).toBe('A short opening.')
    expect(lede(null)).toBe('')
    const cut = lede('word '.repeat(200), 50)
    expect(cut.length).toBeLessThanOrEqual(50)
    expect(cut.endsWith('word')).toBe(true)
  })
})

describe('a figurative tsunami (Nov 8, 2026)', () => {
  it('is no disaster: the blue tsunami of an election, in English or Spanish', () => {
    expect(categorizeText('DAVID MARCUS: Where does the blue tsunami leave old school Dems like John Fetterman?')).not.toBe('disaster')
    expect(categorizeText('El tsunami azul y el fenómeno demócrata en las elecciones en Estados Unidos')).not.toBe('disaster')
    expect(categorizeText('[Aziz Huq] Utilizing US midterm tsunami')).not.toBe('disaster')
    expect(categorizeText('A tsunami of lawsuits hits the tariff policy')).not.toBe('disaster')
  })

  it('while the sea\'s still is', () => {
    expect(categorizeText('Tsunami warning issued after magnitude 7.6 quake off Japan')).toBe('disaster')
    expect(categorizeText('Tsunami waves reach the coast of Chile')).toBe('disaster')
  })
})
