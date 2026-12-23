/**
 * Headlines in Spanish, French, Portuguese, Italian and German read in English words, for telling whether two
 * reports in two languages are one story (Dec 5, 2026; Devon: "The China tunnel fire appears twice in the top 5,
 * once in English (56 outlets) and once in Spanish (26 outlets). One event is being split into two stories by
 * language."). The same-story rule (correlate.ts, isSameStory) compares headlines word by word: "Highway tunnel fire
 * in China kills 26" and "Incendio en un túnel deja 26 muertos en China" share only the toll and the country, so the
 * English reports of Fujian's tunnel fire were one story and the Spanish, French and Portuguese reports another.
 * A story with names in its headlines (Nidal Hasan, Fort Hood) was found across languages by its names; an event
 * without them never was.
 *
 * Here a headline's words of the news (what happened, to what, where, how many) are put in English, word for word:
 * "Incendio en un túnel deja 26 muertos en China" reads "fire en un tunnel deja 26 killed en China". English
 * headlines get one word for each thing they say several ways ("blaze", "inferno" and "fire"; "dead", "died" and
 * "killed"), the word the other languages' are put in. Only isSameStory's translated look uses this, for two
 * headlines in different languages; two headlines in one language are compared as before. Numbers written in words
 * become digits ("cinco empleados", "twenty-six killed"), and the other languages' words for nationalities become
 * English ones ("ruso" → "Russian"), which the place list knows.
 *
 * Words are matched as written, without accents and in lower case (foldAccents), each form listed: a word left out
 * stays as it was, so a gap here costs a match, never makes one up. Words that are also another language's common
 * words with another meaning are left out ("car" is a bus in French; "brand" a fire in German, but a German headline
 * is only read with German's words).
 */

/** A word without its accents, in lower case, as correlate.ts's foldAccents writes it (kept here: correlate.ts reads this file) */
const LETTER_FOLDS: Record<string, string> = { 'ß': 'ss', 'æ': 'ae', 'œ': 'oe', 'ø': 'o', 'đ': 'd', 'ð': 'd', 'ł': 'l', 'ı': 'i', 'þ': 'th', 'ħ': 'h' }
function foldAccents(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '').replace(/[ßæœøđðłıþħ]/g, ch => LETTER_FOLDS[ch] ?? ch).normalize('NFC')
}

export type CrossLanguage = 'en' | 'es' | 'fr' | 'pt' | 'it' | 'de'
export const CROSS_LANGUAGES: readonly CrossLanguage[] = ['en', 'es', 'fr', 'pt', 'it', 'de']

/**
 * The news's words: an English word, then its forms in English (the synonyms put in it), Spanish, French,
 * Portuguese, Italian and German, as written without accents. A form may be several words ("alto el fuego").
 */
const LEXICON: Array<[english: string, en: string, es: string, fr: string, pt: string, it: string, de: string]> = [
  // ── what happened to people
  ['killed', 'dead deaths death die dies died dying killed kills kill killing fatalities',
    'muerto muertos muerta muertas muere mueren murio murieron muerte muertes fallecido fallecidos fallecida fallecidas fallece fallecen fallecio fallecieron mata matan mato mataron deceso decesos',
    'mort morts morte mortes meurt meurent tue tues tuee tuees tuent decede decedes decedent deces',
    'morto mortos morta mortas morre morrem morreu morreram morte mortes matou mataram mata matam falecido falecidos faleceu faleceram obito obitos',
    'morto morti morta morte muore muoiono uccisi ucciso uccisa uccise uccide decesso deceduti vittime',
    'tot tote toten tod todesopfer stirbt sterben starben getotet umgekommen'],
  ['injured', 'injured injuries injury wounded wounds hurt',
    'herido heridos herida heridas lesionado lesionados',
    'blesse blesses blessee blessees blessure blessures',
    'ferido feridos ferida feridas',
    'ferito feriti ferita ferite',
    'verletzt verletzte verletzten verwundet verwundete'],
  ['missing', 'missing',
    'desaparecido desaparecidos desaparecida desaparecidas',
    'disparu disparus disparue disparues',
    'desaparecido desaparecidos desaparecida desaparecidas',
    'disperso dispersi dispersa disperse',
    'vermisst vermisste vermissten'],
  ['trapped', 'trapped',
    'atrapado atrapados atrapada atrapadas',
    'piege pieges piegee piegees',
    'preso presos encurralados',
    'intrappolato intrappolati intrappolata intrappolate',
    'eingeschlossen eingeschlossene'],
  ['rescue', 'rescue rescued rescuers',
    'rescate rescatados rescatan rescatistas rescata rescato rescatado rescatada rescatadas rescataron rescatar',
    'sauvetage secours secourus sauveteurs secouru secourue',
    'resgate resgatados socorristas resgata resgatou resgatado resgatada resgatar',
    'soccorsi salvataggio soccorritori salvato salvata salvati',
    'rettung gerettet retter rettet'],
  ['evacuated', 'evacuated evacuate evacuation evacuations',
    'evacuados evacuacion evacuan',
    'evacues evacuation evacuations',
    'evacuados evacuacao',
    'evacuati evacuazione',
    'evakuiert evakuierung'],

  // ── fires, blasts and the weather
  ['fire', 'fire fires blaze blazes inferno flames burning burned burnt',
    'incendio incendios incendia incendian incendiarse incendiado incendiada incendiados fuego llamas',
    'incendie incendies flammes brule',
    'incendio incendios fogo chamas',
    'incendio incendi rogo fiamme',
    'brand brande feuer flammen'],
  ['explosion', 'explosion explosions blast blasts explode explodes exploded',
    'explosion explosiones explota explotan exploto estallido',
    'explosion explosions explose',
    'explosao explosoes explode explodiu',
    'esplosione esplosioni esplode esploso',
    'explosion explosionen explodiert'],
  ['earthquake', 'earthquake earthquakes quake quakes tremor',
    'terremoto sismo seismo temblor',
    'seisme seismes tremblement',
    'terremoto sismo tremor',
    'terremoto sisma scossa',
    'erdbeben beben'],
  ['flood', 'flood floods flooding floodwaters',
    'inundacion inundaciones',
    'inondation inondations crue crues',
    'inundacao inundacoes enchente enchentes cheia cheias',
    'alluvione alluvioni inondazione inondazioni',
    'hochwasser uberschwemmung uberschwemmungen flut'],
  ['storm', 'storm storms',
    'tormenta tormentas',
    'tempete tempetes orage orages',
    'tempestade tempestades',
    'tempesta tempeste maltempo',
    'sturm unwetter'],
  ['hurricane', 'hurricane', 'huracan', 'ouragan', 'furacao', 'uragano', 'hurrikan'],
  ['typhoon', 'typhoon', 'tifon', 'typhon', 'tufao', 'tifone', 'taifun'],
  ['landslide', 'landslide landslides mudslide mudslides',
    'deslave deslaves deslizamiento deslizamientos',
    'glissement eboulement',
    'deslizamento deslizamentos',
    'frana frane',
    'erdrutsch erdrutsche'],
  ['avalanche', 'avalanche', 'avalancha alud', 'avalanche', 'avalanche', 'valanga', 'lawine'],
  ['volcano', 'volcano eruption erupts', 'volcan erupcion', 'volcan eruption', 'vulcao erupcao', 'vulcano eruzione', 'vulkan vulkanausbruch'],

  // ── accidents and what they happen to
  ['crash', 'crash crashes crashed accident accidents collision collide collides collided',
    'accidente accidentes choque choques colision estrello estrellado estrellada estrellados estrelladas estrellarse estrellaron',
    'accident accidents collision ecrase ecrasement',
    'acidente acidentes colisao',
    'incidente incidenti schianto scontro collisione',
    'unfall unfalle absturz kollision'],
  ['derails', 'derail derails derailed derailment',
    'descarrila descarrilamiento',
    'deraille deraillement',
    'descarrila descarrilamento',
    'deraglia deragliamento',
    'entgleist entgleisung'],
  ['sinks', 'sink sinks sank capsize capsizes capsized shipwreck',
    'naufragio naufraga hunde hundimiento',
    'naufrage chavire',
    'naufragio naufraga afunda naufragou',
    'naufragio affonda',
    'untergang sinkt kentert'],
  ['plane', 'plane planes airplane aircraft airliner jet jets jetliner',
    'avion aviones avioneta aeronave',
    'avion avions',
    'aviao avioes aeronave',
    'aereo aerei',
    'flugzeug flugzeuge'],
  // Dec 5, 2026, evening: the F-16 down near Hormuz was a story of 100 outlets in English and one of 31 in Spanish
  // ("Un caza F-16 de EE.UU. se estrelló en el estrecho de Ormuz y un dron naval rescató al piloto")
  ['pilot', 'pilot pilots', 'piloto pilotos', 'pilote pilotes', 'piloto pilotos', 'pilota piloti', 'pilot piloten'],
  ['fighter', 'fighter fighters warplane warplanes',
    'caza cazas',
    'chasseur chasseurs',
    'caca cacas',
    'caccia',
    'kampfjet kampfjets kampfflugzeug kampfflugzeuge'],
  ['downed', 'downed',
    'derribo derribado derribada derribados derribaron derriba cae cayo caer caida',
    'abattu abattue abattus',
    'derrubado derrubada abatido abatida cai caiu queda',
    'abbattuto abbattuta abbattuti precipitato precipitata precipita',
    'abgeschossen abschuss abgesturzt'],
  ['helicopter', 'helicopter', 'helicoptero', 'helicoptere', 'helicoptero', 'elicottero', 'hubschrauber helikopter'],
  ['train', 'train trains', 'tren trenes', 'train trains', 'trem trens comboio', 'treno treni', 'zug'],
  ['bus', 'bus buses coach', 'autobus bus omnibus colectivo', 'autobus autocar', 'onibus autocarro', 'autobus pullman', 'bus reisebus'],
  ['truck', 'truck trucks lorry lorries', 'camion camiones', 'camion camions', 'caminhao caminhoes camiao', 'tir', 'lkw lastwagen laster'],
  ['boat', 'boat boats ship ships vessel vessels ferry',
    'barco barcos embarcacion buque',
    'bateau bateaux navire embarcation',
    'barco barcos navio embarcacao',
    'barca barcone nave imbarcazione traghetto',
    'boot schiff'],
  ['tunnel', 'tunnel tunnels', 'tunel tuneles', 'tunnel tunnels', 'tunel tuneis', 'galleria tunnel', 'tunnel'],
  ['bridge', 'bridge', 'puente', 'pont', 'ponte', 'ponte', 'brucke'],
  ['highway', 'highway highways motorway expressway freeway road',
    'autopista autovia carretera',
    'autoroute autoroutier autoroutiere',
    'rodovia autoestrada estrada rodoviario rodoviaria',
    'autostrada',
    'autobahn'],
  ['mine', 'mine mines', 'mina minas', 'mine mines', 'mina minas', 'miniera', 'bergwerk grube'],
  ['factory', 'factory plant', 'fabrica planta', 'usine', 'fabrica', 'fabbrica stabilimento', 'fabrik'],
  ['building', 'building', 'edificio', 'immeuble', 'predio edificio', 'palazzo edificio', 'gebaude'],
  ['collapse', 'collapse collapses collapsed', 'derrumbe colapso', 'effondrement', 'desabamento', 'crollo', 'einsturz'],

  // ── violence, crime and the courts
  ['attack', 'attack attacks attacked',
    'ataque ataques atentado atentados ataca atacan',
    'attaque attaques attentat attentats',
    'ataque ataques atentado atentados',
    'attacco attacchi attentato attentati',
    'angriff angriffe anschlag'],
  ['bomb', 'bomb bombs bombing bombings',
    'bomba bombas bombardeo bombardeos',
    'bombe bombes bombardement bombardements',
    'bomba bombas bombardeio bombardeios',
    'bomba bombe bombardamento bombardamenti',
    'bombe bomben'],
  ['shooting', 'shooting shootings shooter gunman gunmen gunfire',
    'tiroteo tiroteos balacera tirador',
    'fusillade tireur',
    'tiroteio atirador',
    'sparatoria',
    'schiesserei schutze'],
  ['stabbing', 'stabbing stabbed stabs', 'apunalamiento apunalado', 'poignarde poignardee', 'esfaqueado esfaqueamento', 'accoltellato accoltellata', 'messerangriff erstochen'],
  ['hostages', 'hostage hostages', 'rehen rehenes', 'otage otages', 'refem refens', 'ostaggio ostaggi', 'geisel geiseln'],
  ['kidnapped', 'kidnapped kidnapping abducted abduction',
    'secuestro secuestrados secuestrado secuestran',
    'enlevement enleves',
    'sequestro sequestrados',
    'rapimento rapiti',
    'entfuhrung entfuhrt'],
  ['massacre', 'massacre', 'masacre matanza', 'massacre tuerie', 'massacre chacina', 'strage massacro', 'massaker blutbad'],
  ['drone', 'drone drones', 'dron drones', 'drone drones', 'drone drones', 'drone droni', 'drohne drohnen'],
  ['missile', 'missile missiles rocket rockets', 'misil misiles cohete cohetes', 'missile missiles roquette roquettes', 'missil misseis', 'missile missili razzo razzi', 'rakete raketen'],
  ['executed', 'executed executes execution',
    'ejecuta ejecutan ejecuto ejecutado ejecucion',
    'execute executer execution',
    'executa executado execucao',
    'giustiziato esecuzione',
    'hingerichtet hinrichtung'],
  ['police', 'police policeman policemen', 'policia policias', 'police policiers gendarmes', 'policia policiais', 'polizia carabinieri', 'polizei'],
  ['arrested', 'arrested arrest arrests detained',
    'detenido detenidos detenida arresto arrestado arrestados capturado',
    'arrete arretes arretee interpelle',
    'detido detidos detida',
    'arrestato arrestati arrestata fermato',
    'festgenommen festnahme verhaftet'],
  ['prison', 'prison jail', 'carcel prision', 'prison', 'prisao cadeia', 'carcere prigione', 'gefangnis'],
  ['sentenced', 'sentenced sentence', 'condenado condenada condena sentencia', 'condamne condamnee condamnation', 'condenado condenada condenacao', 'condannato condannata condanna', 'verurteilt'],
  ['court', 'court', 'tribunal corte', 'tribunal cour', 'tribunal', 'tribunale corte', 'gericht'],

  // ── war and politics
  ['soldiers', 'soldier soldiers troops', 'soldado soldados tropas', 'soldat soldats troupes', 'soldado soldados tropas', 'soldato soldati truppe', 'soldat soldaten truppen'],
  ['army', 'army', 'ejercito', 'armee', 'exercito', 'esercito', 'armee bundeswehr'],
  ['war', 'war', 'guerra', 'guerre', 'guerra', 'guerra', 'krieg'],
  ['ceasefire', 'ceasefire truce', 'tregua', 'treve', 'tregua tregua', 'tregua', 'waffenruhe waffenstillstand feuerpause'],
  ['election', 'election elections', 'eleccion elecciones comicios', 'election elections', 'eleicao eleicoes', 'elezione elezioni', 'wahl wahlen'],
  ['protest', 'protest protests protesters demonstration demonstrators',
    'protesta protestas manifestacion manifestaciones manifestantes',
    'manifestation manifestations manifestants',
    'protesto protestos manifestacao manifestacoes manifestantes',
    'protesta proteste manifestazione manifestanti',
    'protest proteste demonstration demonstranten'],
  ['resigns', 'resign resigns resigned resignation', 'dimite renuncia dimision', 'demissionne demission', 'renuncia demissao', 'dimissioni dimette', 'rucktritt'],
  ['nuclear', 'nuclear', 'nuclear nucleares', 'nucleaire nucleaires', 'nuclear nucleares', 'nucleare nucleari', 'atomar nuklear'],
  ['research', 'research', 'investigacion investigaciones', 'recherche', 'pesquisa', 'ricerca', 'forschung'],
  ['center', 'center centre', 'centro', 'centre', 'centro', 'centro', 'zentrum'],
  ['workers', 'workers worker employees employee staff',
    'trabajador trabajadores empleado empleados',
    'ouvrier ouvriers salarie salaries employe employes',
    'trabalhador trabalhadores funcionario funcionarios operarios',
    'lavoratore lavoratori dipendente dipendenti operai',
    'arbeiter mitarbeiter beschaftigte'],
]

/** Phrases first: "alto el fuego" is a ceasefire, not a fire (letters on either side end a phrase, accented ones too) */
const B = '(?<![\\p{L}\\p{M}])'
const E = '(?![\\p{L}\\p{M}])'
const phrase = (source: string) => new RegExp(`${B}${source}${E}`, 'giu')
const PHRASES: Array<[RegExp, string]> = [
  [phrase('alto\\s+el\\s+fuego'), 'ceasefire'],
  [phrase('cessez[\\s-]+le[\\s-]+feu'), 'ceasefire'],
  [phrase('cessar[\\s-]+fogo'), 'ceasefire'],
  [phrase('cessate\\s+il\\s+fuoco'), 'ceasefire'],
  [phrase('pelot[oó]n\\s+de\\s+fusilamiento'), 'firing squad'],
  [phrase('pelot[aã]o\\s+de\\s+fuzilamento'), 'firing squad'],
  [phrase('peloton\\s+d[\'’]ex[ée]cution'), 'firing squad'],
  [phrase('plotone\\s+d[\'’]esecuzione'), 'firing squad'],
  [phrase('erschie(?:ß|ss)ungskommando'), 'firing squad'],
  [phrase('fusil(?:a|an|o|ó|aron|ado|ada|ados|amiento)'), 'executed firing squad'],
  [phrase('fuzil(?:a|ou|ado|ada|amento)'), 'executed firing squad'],
  [phrase('fusill[ée]e?s?'), 'executed firing squad'],
  [phrase('fucilat[oai]'), 'executed firing squad'],
  [phrase('centro\\s+de\\s+investigaci[oó]n'), 'research center'],
  [phrase('centre\\s+de\\s+recherches?'), 'research center'],
  [phrase('centro\\s+de\\s+pesquisas?'), 'research center'],
  [phrase('centro\\s+di\\s+ricerca'), 'research center'],
  [phrase('forschungszentrum'), 'research center'],
  // a plane brought down, in English as in the others' one word ("goes down", "shot down": downed)
  [phrase('(?:goes|went|gone|going|shot|brought|brings)\\s+down'), 'downed'],
  [phrase('se\\s+estrell(?:a|an|o|ó|aron)'), 'crash'],
  [phrase('fighter\\s+jets?'), 'fighter plane'],
  [phrase('avi[oó]n(?:es)?\\s+de\\s+combate'), 'fighter plane'],
  [phrase('avions?\\s+de\\s+(?:combat|chasse)'), 'fighter plane'],
  [phrase('avi[aã]o\\s+de\\s+(?:combate|ca[cç]a)'), 'fighter plane'],
  [phrase('aere[oi]\\s+da\\s+(?:combattimento|caccia)'), 'fighter plane'],
  [phrase('fuego\\s+amigo'), 'friendly fire'],
  [phrase('tirs?\\s+amis?'), 'friendly fire'],
  [phrase('fogo\\s+amigo'), 'friendly fire'],
  [phrase('fuoco\\s+amico'), 'friendly fire'],
  [phrase('eigenbeschuss'), 'friendly fire'],
  // the Strait of Hormuz, which the place list knows by its English name
  [phrase('estrecho\\s+de\\s+ormuz'), 'Strait of Hormuz'],
  [phrase('d[ée]troit\\s+d[\'’]\\s*ormuz'), 'Strait of Hormuz'],
  [phrase('estreito\\s+de\\s+ormuz'), 'Strait of Hormuz'],
  [phrase('stretto\\s+di\\s+hormuz'), 'Strait of Hormuz'],
  [phrase('stra(?:ß|ss)e\\s+von\\s+hormus'), 'Strait of Hormuz'],
  [phrase('(?:ormuz|hormus)'), 'Hormuz'],
  // the United States as Spanish and Portuguese headlines write it ("EE UU", "EUA"; "EE.UU." the place list reads)
  [/(?<![\p{L}\p{M}])EE\.?\s?UU\.?(?![\p{L}\p{M}])/gu, 'US'],
  [/(?<![\p{L}\p{M}])EUA(?![\p{L}\p{M}])/gu, 'US'],
  [phrase('incendio\\s+forestal'), 'wildfire'],
  [phrase('incendie\\s+de\\s+for[eê]t'), 'wildfire'],
  [phrase('waldbrand'), 'wildfire'],
  [phrase('forest\\s+fire'), 'wildfire'],
]

/** Numbers written as words, 1 to 20 and the tens; English's compound numbers ("twenty-six") as one */
const NUMBERS: Record<Exclude<CrossLanguage, 'en'>, string> = {
  es: 'uno:1 una:1 dos:2 tres:3 cuatro:4 cinco:5 seis:6 siete:7 ocho:8 nueve:9 diez:10 once:11 doce:12 trece:13 catorce:14 quince:15 dieciseis:16 diecisiete:17 dieciocho:18 diecinueve:19 veinte:20 veintiuno:21 veintidos:22 veintitres:23 veinticuatro:24 veinticinco:25 veintiseis:26 veintisiete:27 veintiocho:28 veintinueve:29 treinta:30 cuarenta:40 cincuenta:50 cien:100 centenar:100 docena:12',
  fr: 'deux:2 trois:3 quatre:4 cinq:5 six:6 sept:7 huit:8 neuf:9 dix:10 onze:11 douze:12 treize:13 quatorze:14 quinze:15 seize:16 vingt:20 trente:30 quarante:40 cinquante:50 cent:100 centaine:100 dizaine:10 douzaine:12',
  pt: 'dois:2 duas:2 tres:3 quatro:4 cinco:5 seis:6 sete:7 oito:8 nove:9 dez:10 onze:11 doze:12 treze:13 catorze:14 quinze:15 dezesseis:16 dezasseis:16 dezessete:17 dezoito:18 dezenove:19 vinte:20 trinta:30 quarenta:40 cinquenta:50 cem:100 centena:100 dezena:10 duzia:12',
  it: 'due:2 tre:3 quattro:4 cinque:5 sei:6 sette:7 otto:8 nove:9 dieci:10 undici:11 dodici:12 tredici:13 quattordici:14 quindici:15 sedici:16 diciassette:17 diciotto:18 diciannove:19 venti:20 ventuno:21 ventidue:22 ventitre:23 ventiquattro:24 venticinque:25 ventisei:26 ventisette:27 ventotto:28 ventinove:29 trenta:30 quaranta:40 cinquanta:50 cento:100 decina:10 dozzina:12',
  de: 'zwei:2 drei:3 vier:4 funf:5 sechs:6 sieben:7 acht:8 neun:9 zehn:10 elf:11 zwolf:12 dreizehn:13 vierzehn:14 funfzehn:15 sechzehn:16 siebzehn:17 achtzehn:18 neunzehn:19 zwanzig:20 sechsundzwanzig:26 dreissig:30 vierzig:40 funfzig:50 hundert:100 dutzend:12',
}
const EN_TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 }
const EN_UNITS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 }

/** Nationalities, as the English place list knows them ("Russian", "Chinese") */
const NATIONALITIES: Record<Exclude<CrossLanguage, 'en'>, string> = {
  es: 'ruso:Russian rusa:Russian rusos:Russian rusas:Russian chino:Chinese chinos:Chinese china:China estadounidense:American estadounidenses:American frances:French francesa:French aleman:German alemana:German britanico:British britanica:British iran:Iran irani:Iranian israeli:Israeli ucraniano:Ukrainian ucraniana:Ukrainian japones:Japanese japonesa:Japanese mexicano:Mexican mexicana:Mexican brasileno:Brazilian brasilena:Brazilian turco:Turkish turca:Turkish sirio:Syrian siria:Syria pakistani:Pakistani indonesio:Indonesian italiano:Italian italiana:Italian espanol:Spanish espanola:Spanish surcoreano:South Korean norcoreano:North Korean',
  fr: 'russe:Russian russes:Russian chinois:Chinese chinoise:Chinese americain:American americaine:American americains:American britannique:British allemand:German allemande:German iranien:Iranian iranienne:Iranian israelien:Israeli israelienne:Israeli ukrainien:Ukrainian ukrainienne:Ukrainian japonais:Japanese japonaise:Japanese mexicain:Mexican bresilien:Brazilian turc:Turkish turque:Turkish syrien:Syrian syrienne:Syrian italien:Italian italienne:Italian espagnol:Spanish espagnole:Spanish',
  pt: 'russo:Russian russa:Russian russos:Russian chines:Chinese chinesa:Chinese americano:American americana:American norte-americano:American britanico:British alemao:German alema:German iraniano:Iranian israelense:Israeli israelita:Israeli ucraniano:Ukrainian ucraniana:Ukrainian japones:Japanese japonesa:Japanese mexicano:Mexican brasileiro:Brazilian brasileira:Brazilian turco:Turkish turca:Turkish sirio:Syrian italiano:Italian espanhol:Spanish',
  it: 'russo:Russian russa:Russian russi:Russian cinese:Chinese cinesi:Chinese cina:China americano:American americana:American statunitense:American britannico:British tedesco:German tedesca:German iraniano:Iranian israeliano:Israeli ucraino:Ukrainian ucraina:Ukraine giapponese:Japanese messicano:Mexican brasiliano:Brazilian turco:Turkish turca:Turkish siriano:Syrian spagnolo:Spanish francese:French',
  de: 'russisch:Russian russische:Russian russischen:Russian chinesisch:Chinese chinesische:Chinese chinesischen:Chinese amerikanisch:American amerikanische:American britisch:British iranisch:Iranian israelisch:Israeli ukrainisch:Ukrainian japanisch:Japanese turkisch:Turkish syrisch:Syrian italienisch:Italian spanisch:Spanish franzosisch:French',
}

type WordMap = Map<string, string>
const MAPS = new Map<CrossLanguage, WordMap>()
for (const [i, lang] of CROSS_LANGUAGES.entries()) {
  const map: WordMap = new Map()
  for (const row of LEXICON) {
    for (const form of row[i + 1]!.split(/\s+/)) if (form) map.set(form, row[0])
  }
  if (lang !== 'en') {
    for (const pair of NUMBERS[lang].split(' ')) { const [w, n] = pair.split(':'); map.set(w!, n!) }
    for (const pair of NATIONALITIES[lang].split(' ')) { const [w, n] = pair.split(':'); map.set(w!, n!) }
  }
  MAPS.set(lang, map)
}

/** The languages this file reads, from a report's two-letter code ('es', 'es ' from a CHAR(2) column) */
export function crossLanguage(code: string | null | undefined): CrossLanguage | null {
  const c = String(code ?? '').trim().toLowerCase()
  return (CROSS_LANGUAGES as readonly string[]).includes(c) ? c as CrossLanguage : null
}

/**
 * A headline with its words of the news in English (see the file's note): its phrases, then each word, matched
 * without its accents; every other word as written (names, places and digits stay where they are). English
 * headlines get the one English word for each thing (LEXICON's first column) and their compound numbers as digits.
 */
export function inEnglishWords(title: string, lang: CrossLanguage): string {
  let text = title
  for (const [re, english] of PHRASES) text = text.replace(re, english)
  if (lang === 'en') {
    text = text.replace(/(?<![\p{L}\p{M}])(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[\s-]+(one|two|three|four|five|six|seven|eight|nine)(?![\p{L}\p{M}])/giu,
      (_m, tens: string, unit: string) => String(EN_TENS[tens.toLowerCase()]! + EN_UNITS[unit.toLowerCase()]!))
  }
  const map = MAPS.get(lang)!
  return text.replace(/[\p{L}\p{M}]+/gu, word => map.get(foldAccents(word)) ?? word)
}

/** For the tests: the forms listed under two different English words in one language (the map keeps the last) */
export function lexiconConflicts(): string[] {
  const out: string[] = []
  for (const [i, lang] of CROSS_LANGUAGES.entries()) {
    const first = new Map<string, string>()
    for (const row of LEXICON) {
      for (const form of row[i + 1]!.split(/\s+/)) {
        if (!form) continue
        const was = first.get(form)
        if (was && was !== row[0]) out.push(`${lang} ${form}: ${was} / ${row[0]}`)
        else first.set(form, row[0])
      }
    }
  }
  return out
}

/** For the tests: every form of every language with the English it reads as */
export function crossLanguageMaps(): ReadonlyMap<CrossLanguage, ReadonlyMap<string, string>> {
  return MAPS
}
