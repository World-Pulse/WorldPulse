/**
 * Place names in the languages the reader added on Oct 31, 2026 (sources round 6), and words in the
 * reader's languages that only look like a place.
 *
 * The 18 countries that had no outlet of their own publish in German (Austria, Liechtenstein), Slovene,
 * Romanian (Moldova), Montenegrin, Albanian (Kosovo), Catalan (Andorra), Italian (San Marino), Danish
 * (Greenland), Dutch (Suriname) and Malay (Brunei), or in English. The place-finder knows places by their
 * English names, and French, Spanish and Portuguese country names (country-names-intl.ts), so a headline
 * about "Deutschland", "Rusija" or "SHBA" named no place, and a national outlet's story about another
 * country would have been pinned at the outlet's home.
 *
 * withLocalNames() rewrites a headline or summary from a feed in one of these languages into the English
 * names the place-finder knows ("Wien" → "Vienna", "Mali i Zi" → "Montenegro", "Weißes Haus" → "White
 * House"), for finding its place only: the story keeps its own words. Each language has its own list, so a
 * word that is a place in one language and a name or a word in another ("Francia" is France in Italian
 * and a first name in Spanish, "Island" is Iceland in Danish and German) counts only in the first. Endings
 * cover the cases these languages decline names in ("Rusiji", "Shqipërisë", "Deutschlands").
 *
 * Masks: words a feed's language uses every day that the English names would read as a place. In Italian,
 * Slovene, Montenegrin and Albanian "mali" (ills, small, the mountain) is not Mali; in Italian, Spanish,
 * Portuguese, Catalan and Romanian "usa" (uses, a door) is not the USA; Italian "modi" (ways) is not
 * Narendra Modi; Spanish "irán" and Portuguese "irão" (they will go), Spanish "chile" (a pepper),
 * Portuguese "peru" (a turkey) and lowercase "maduro" (ripe) are none of those places or people. Masks
 * match lowercase only: the place itself is written with a capital ("Mali", "USA", "Irán", "Modi").
 * In Slovene, Montenegrin and Albanian "Mali" is blanked out in any case, since a headline can start with
 * it ("Mali broj turista", few tourists), and the country there mostly goes by its other cases ("u Maliju").
 */

import { hindiPlaces } from './hindi-places'

const B = '(?<![\\p{L}\\p{N}])'
const E = '(?![\\p{L}\\p{N}])'

type Rule = [RegExp, string]

/** Any case: "deutschland", "Deutschland", "DEUTSCHLAND" */
const r = (alts: string, as: string): Rule => [new RegExp(`${B}(?:${alts})${E}`, 'giu'), as]
/** As written: "SAD" is the United States in Montenegrin, "sad" is "now" */
const cs = (alts: string, as: string): Rule => [new RegExp(`${B}(?:${alts})${E}`, 'gu'), as]
/** A word that only looks like a place: blanked out, as written (lowercase) */
const mask = (alts: string): Rule => cs(alts, '…')
/**
 * World cities by a language's own names, as written (Nov 6, 2026: Spanish, Portuguese, Italian and German missed most
 * capitals, "Pekín", "Pequim", "Lisbona", "Kairo"; French had none): with their capital, since several are words or
 * names in lower case ("damas", "colonia"). Not Mecca: "ein Mekka für Surfer", "la meca del cine" are figures of speech.
 */
const towns = (pairs: Array<[string, string]>): Rule[] => pairs.map(([alts, as]) => cs(alts, as))

const GERMAN: Rule[] = [
  r('vereinigte[nr]?\\s+arabische[nr]?\\s+emirate[n]?', 'United Arab Emirates'),
  r('vereinigte[nr]?\\s+staaten(?:\\s+von\\s+amerika)?', 'United States'),
  r('vereinigte[ns]?\\s+k[öo]nigreichs?|gro[ßs]britanniens?', 'United Kingdom'),
  r('deutschlands?', 'Germany'), r('[öo]sterreichs?', 'Austria'), r('schweiz', 'Switzerland'),
  r('frankreichs?', 'France'), r('italiens?', 'Italy'), r('spaniens?', 'Spain'), r('portugals', 'Portugal'),
  r('ru(?:ss|ß)lands?', 'Russia'), r('wei(?:ss|ß)ru(?:ss|ß)lands?', 'Belarus'), r('t[üu]rkei', 'Turkey'),
  r('griechenlands?', 'Greece'), r('niederlanden?', 'Netherlands'), r('belgiens?', 'Belgium'),
  r('luxemburgs?', 'Luxembourg'), r('d[äa]nemarks?', 'Denmark'), r('schwedens?', 'Sweden'), r('norwegens?', 'Norway'),
  r('finnlands?', 'Finland'), r('irlands?', 'Ireland'), cs('Islands?', 'Iceland'), r('polens?', 'Poland'),
  r('ungarns?', 'Hungary'), r('tschechiens?|tschechische[nr]?\\s+republik', 'Czechia'), r('slowakei', 'Slovakia'),
  r('sloweniens?', 'Slovenia'), r('kroatiens?', 'Croatia'), r('serbiens?', 'Serbia'),
  r('bosnien(?:[-\\s]+(?:und\\s+)?herzegowina)?', 'Bosnia'), r('albaniens?', 'Albania'),
  r('nordmazedoniens?', 'North Macedonia'), r('rum[äa]niens?', 'Romania'), r('bulgariens?', 'Bulgaria'),
  r('republik\\s+moldau|moldaus?|moldawiens?', 'Moldova'), r('litauens?', 'Lithuania'), r('lettlands?', 'Latvia'),
  r('estlands?', 'Estonia'), r('georgiens?', 'Republic of Georgia'), r('armeniens?', 'Armenia'),
  r('aserbaidschans?', 'Azerbaijan'), r('kasachstans?', 'Kazakhstan'), r('usbekistans?', 'Uzbekistan'),
  r('gaza(?:streifen|-streifen)', 'Gaza'), r('pal[äa]stinas?', 'Palestine'), r('syriens?', 'Syria'), r('libanons?', 'Lebanon'), r('jordaniens?', 'Jordanian'),
  r('[äa]gyptens?', 'Egypt'), r('saudi[-\\s]arabiens?', 'Saudi Arabia'), r('jemens?', 'Yemen'), r('katars?', 'Qatar'),
  r('indiens?', 'India'), r('nordkoreas?', 'North Korea'), r('s[üu]dkoreas?', 'South Korea'),
  r('indonesiens?', 'Indonesia'), r('philippinen', 'Philippines'), r('australiens?', 'Australia'),
  r('neuseelands?', 'New Zealand'), r('kanadas?', 'Canada'), r('mexikos?', 'Mexico'), r('brasiliens?', 'Brazil'),
  r('argentiniens?', 'Argentina'), r('kolumbiens?', 'Colombia'), r('kubas?', 'Cuba'), r('s[üu]dafrikas?', 'South Africa'),
  r('marokkos?', 'Morocco'), r('algeriens?', 'Algeria'), r('tunesiens?', 'Tunisia'), r('libyens?', 'Libya'),
  r('[äa]thiopiens?', 'Ethiopia'), r('tschads?', 'Chadian'), r('gr[öo]nlands?', 'Greenland'), r('vatikans?', 'Vatican'),
  r('wiens?', 'Vienna'), r('m[üu]nchens?', 'Munich'), r('br[üu]ssels?', 'Brussels'), r('moskaus?', 'Moscow'),
  r('pekings?', 'Beijing'), r('kiews?', 'Kyiv'), r('warschaus?', 'Warsaw'), r('prags?', 'Prague'),
  r('belgrads?', 'Belgrade'), r('roms?', 'Rome'), r('athens?', 'Athens'), r('wei(?:ss|ß)e[ns]?\\s+haus(?:es)?', 'White House'),
  r('kreml', 'Kremlin'),
  // adjectives, as English "Russian" or "Chinese" count ("nordkoreanische Hacker", "russische Drohnen")
  r('russische[nrsm]?', 'Russian'), r('ukrainische[nrsm]?', 'Ukrainian'), r('amerikanische[nrsm]?', 'United States'),
  r('chinesische[nrsm]?', 'Chinese'), r('nordkoreanische[nrsm]?', 'North Korea'), r('s[üu]dkoreanische[nrsm]?', 'South Korea'),
  r('israelische[nrsm]?', 'Israeli'), r('iranische[nrsm]?', 'Iranian'), r('t[üu]rkische[nrsm]?', 'Turkish'),
  r('franz[öo]sische[nrsm]?', 'French'), r('italienische[nrsm]?', 'Italian'), r('britische[nrsm]?', 'United Kingdom'),
  r('japanische[nrsm]?', 'Japanese'), r('indische[nrsm]?', 'Indian'), r('ungarische[nrsm]?', 'Hungary'),
  r('tschechische[nrsm]?', 'Czech'), r('slowenische[nrsm]?', 'Slovenian'), r('kroatische[nrsm]?', 'Croatian'),
  r('serbische[nrsm]?', 'Serbian'), r('schweizer(?:ische[nrsm]?)?', 'Swiss'), r('syrische[nrsm]?', 'Syrian'),
  r('pal[äa]stinensische[nrsm]?', 'Palestinian'), r('griechische[nrsm]?', 'Greece'), r('rum[äa]nische[nrsm]?', 'Romanian'),
  r('deutsche[nrsm]?', 'German'), r('[öo]sterreichische[nrsm]?', 'Austria'),
  ...towns([
    ['Kairo', 'Cairo'], ['Krakau', 'Krakow'], ['Algier', 'Algiers'], ['Teheran', 'Tehran'], ['Bagdad', 'Baghdad'], ['Dschidda', 'Jeddah'],
    ['Kapstadt', 'Cape Town'], ['Kopenhagen', 'Copenhagen'], ['Den\\s+Haag', 'The Hague'], ['Lissabon', 'Lisbon'], ['Tokio', 'Tokyo'],
    ['Genf', 'Geneva'], ['Bukarest', 'Bucharest'], ['Damaskus', 'Damascus'], ['Riad', 'Riyadh'], ['Tripolis', 'Tripoli'],
    ['Khartum', 'Khartoum'], ['Addis\\s+Abeba', 'Addis Ababa'], ['Schanghai', 'Shanghai'], ['Taipeh', 'Taipei'], ['Kalkutta', 'Kolkata'],
    ['Karatschi', 'Karachi'], ['Sankt\\s+Petersburg', 'Saint Petersburg'], ['Mailand', 'Milan'], ['Venedig', 'Venice'],
    ['Florenz', 'Florence'], ['Neapel', 'Naples'], ['Genua', 'Genoa'], ['Havanna', 'Havana'], ['Westjordanland', 'West Bank'],
    ['Mossul', 'Mosul'], ['Charkiw', 'Kharkiv'], ['Cherson', 'Kherson'], ['Donezk', 'Donetsk'], ['Saporischschja', 'Zaporizhzhia'],
    ['Krim', 'Crimea'], ['Sewastopol', 'Sevastopol'], ['Neu-Delhi', 'New Delhi'], ['Mexiko-Stadt', 'Mexico City'],
    ['Hongkong', 'Hong Kong'], ['Köln', 'Cologne'], ['Nürnberg', 'Nuremberg'], ['Lüttich', 'Liège'], ['Antwerpen', 'Antwerp'],
    ['Brügge', 'Bruges'], ['Stra(?:ß|ss)burg', 'Strasbourg'], ['Hormus|Ormus', 'Hormuz'],
  ]),
]

const ITALIAN: Rule[] = [
  r('stati\\s+uniti(?:\\s+d[\'’]america)?', 'United States'),
  r('regno\\s+unito|gran\\s+bretagna|inghilterra', 'United Kingdom'),
  r('emirati\\s+arabi(?:\\s+uniti)?', 'United Arab Emirates'),
  r('corea\\s+del\\s+nord', 'North Korea'), r('corea\\s+del\\s+sud', 'South Korea'),
  r('citt[àa]\\s+del\\s+vaticano|santa\\s+sede', 'Vatican'), r('nuova\\s+zelanda', 'New Zealand'),
  r('francia', 'France'), r('germania', 'Germany'), r('spagna', 'Spain'), r('portogallo', 'Portugal'),
  r('svizzera', 'Switzerland'), r('turchia', 'Turkey'), r('ungheria', 'Hungary'), r('croazia', 'Croatia'),
  r('moldavia', 'Moldova'), r('ucraina', 'Ukraine'), r('bielorussia', 'Belarus'), r('belgio', 'Belgium'),
  r('paesi\\s+bassi|olanda', 'Netherlands'), r('lussemburgo', 'Luxembourg'), r('svezia', 'Sweden'),
  r('norvegia', 'Norway'), r('islanda', 'Iceland'), r('cina', 'China'), r('giappone', 'Japan'), r('siria', 'Syria'),
  r('israele', 'Israel'), r('giordania', 'Jordanian'), r('egitto', 'Egypt'), r('marocco', 'Morocco'),
  r('brasile', 'Brazil'), r('messico', 'Mexico'), r('groenlandia', 'Greenland'),
  r('mosca', 'Moscow'), r('pechino', 'Beijing'), r('bruxelles', 'Brussels'), r('londra', 'London'), r('parigi', 'Paris'),
  r('berlino', 'Berlin'), r('gerusalemme', 'Jerusalem'), r('varsavia', 'Warsaw'), r('atene', 'Athens'),
  r('belgrado', 'Belgrade'), r('lubiana', 'Ljubljana'), r('zagabria', 'Zagreb'), r('bucarest', 'Bucharest'),
  r('praga', 'Prague'), r('roma', 'Rome'), r('milano', 'Milan'), r('casa\\s+bianca', 'White House'),
  r('cremlino', 'Kremlin'),
  mask('mali|usa|modi'),
  ...towns([
    ['Algeri', 'Algiers'], ['Teheran', 'Tehran'], ['Gedda', 'Jeddah'], ['Città\\s+del\\s+Capo', 'Cape Town'],
    ['Copenaghen', 'Copenhagen'], ["L['’]Aia", 'The Hague'], ['Lisbona', 'Lisbon'], ['Edimburgo', 'Edinburgh'], ['Seul', 'Seoul'],
    ['Ginevra', 'Geneva'], ['Damasco', 'Damascus'], ['Riad', 'Riyadh'], ['Tunisi', 'Tunis'], ['Khartum', 'Khartoum'],
    ['Addis\\s+Abeba', 'Addis Ababa'], ['Giacarta', 'Jakarta'], ['San\\s+Pietroburgo', 'Saint Petersburg'], ['Stoccolma', 'Stockholm'],
    ['Dublino', 'Dublin'], ['Anversa', 'Antwerp'], ['Francoforte', 'Frankfurt'], ['Amburgo', 'Hamburg'], ['Colonia', 'Cologne'],
    ['Zurigo', 'Zurich'], ['Losanna', 'Lausanne'], ['Basilea', 'Basel'], ['Lucerna', 'Lucerne'], ['Berna', 'Bern'],
    ['Monaco\\s+di\\s+Baviera', 'Munich'], ['Torino', 'Turin'], ['Venezia', 'Venice'], ['Firenze', 'Florence'],
    ['Napoli', 'Naples'], ['Genova', 'Genoa'], ['Siviglia', 'Seville'], ['Barcellona', 'Barcelona'],
    ['Città\\s+del\\s+Messico', 'Mexico City'], ["L['’]Avana", 'Havana'], ['Filadelfia', 'Philadelphia'], ['Cisgiordania', 'West Bank'],
    ['Bassora', 'Basra'], ['Sebastopoli', 'Sevastopol'], ['Nuova\\s+Delhi', 'New Delhi'], ['Hormuz|Ormuz', 'Hormuz'], ['Cracovia', 'Krakow'],
  ]),
]

const CATALAN: Rule[] = [
  r('estats\\s+units', 'United States'), r('regne\\s+unit|gran\\s+bretanya', 'United Kingdom'),
  r('espanya', 'Spain'), r('alemanya', 'Germany'), r('it[àa]lia', 'Italy'), r('su[ïi]ssa', 'Switzerland'),
  r('b[èe]lgica', 'Belgium'), r('pa[ïi]sos\\s+baixos|holanda', 'Netherlands'), r('ucra[ïi]na', 'Ukraine'),
  r('xina', 'China'), r('jap[óo]', 'Japan'), r('marroc', 'Morocco'), r('alg[èe]ria', 'Algeria'), r('gr[èe]cia', 'Greece'),
  r('egipte', 'Egypt'), r('l[íi]ban', 'Lebanon'), r('m[èe]xic', 'Mexico'), r('vene[çc]uela', 'Venezuela'),
  r('col[òo]mbia', 'Colombia'), r('xile', 'Chile'),
  r('moscou', 'Moscow'), r('pequ[íi]n', 'Beijing'), r('brussel[·.]?les', 'Brussels'), r('londres', 'London'),
  r('par[íi]s', 'Paris'), r('casa\\s+blanca', 'White House'),
  r('escaldes(?:[-\\s]engordany)?', 'Escaldes-Engordany'), r('sant\\s+juli[àa]\\s+de\\s+l[òo]ria', 'Sant Julia de Loria'),
  mask('usa'),
]

const DANISH: Rule[] = [
  r('gr[øo]nlands?|kalaallit\\s+nunaat', 'Greenland'), r('danmarks?', 'Denmark'), r('tysklands?', 'Germany'),
  r('sveriges?', 'Sweden'), r('norges?', 'Norway'), cs('Islands?', 'Iceland'), r('storbritanniens?', 'United Kingdom'),
  r('ruslands?', 'Russia'), r('hviderus?lands?', 'Belarus'), r('kinas?', 'China'), r('frankrigs?', 'France'),
  r('spaniens?', 'Spain'), r('italiens?', 'Italy'), r('nederlandenes?', 'Netherlands'), r('polens?', 'Poland'),
  r('[øo]strigs?', 'Austria'), r('schweiz', 'Switzerland'), r('belgiens?', 'Belgium'), r('tyrkiets?', 'Turkey'),
  r('gr[æa]kenlands?', 'Greece'), r('syriens?', 'Syria'), r('egyptens?', 'Egypt'), r('libanons?', 'Lebanon'),
  r('pal[æa]stinas?', 'Palestine'), r('nordkoreas?', 'North Korea'), r('sydkoreas?', 'South Korea'),
  r('indiens?', 'India'), r('brasiliens?', 'Brazil'), r('australiens?', 'Australia'), r('sydafrikas?', 'South Africa'),
  r('estlands?', 'Estonia'), r('letlands?', 'Latvia'), r('litauens?', 'Lithuania'), r('ungarns?', 'Hungary'),
  r('tjekkiets?', 'Czechia'), r('rum[æa]niens?', 'Romania'),
  r('k[øo]benhavns?', 'Copenhagen'), r('moskvas?', 'Moscow'), r('bruxelles', 'Brussels'), r('kiev|kyjiv', 'Kyiv'),
  r('det\\s+hvide\\s+hus', 'White House'), r('kreml', 'Kremlin'),
  // Sermitsiaq.AG (Nov 9, 2026) takes world news from the wires, which named no place: "Amerikanske aktiemarkeder
  // stabiliserer sig" (adjectives, as English "Russian" counts), "Alaskas valgmyndighed" (a name spelled as in English,
  // with the genitive s) and other countries' Danish names. Not the Nordic neighbours' adjectives ("norske", "svenske",
  // "færøske"), common in Greenland's own news
  r('amerikansk[e]?', 'United States'), r('russisk[e]?', 'Russian'), r('ukrainsk[e]?', 'Ukrainian'),
  r('kinesisk[e]?', 'Chinese'), r('israelsk[e]?', 'Israeli'), r('iransk[e]?', 'Iranian'), r('tyrkisk[e]?', 'Turkish'),
  r('britisk[e]?', 'United Kingdom'), r('japansk[e]?', 'Japanese'), r('indisk[e]?', 'Indian'), r('tysk[e]?', 'German'),
  r('syrisk[e]?', 'Syrian'), r('pal[æa]stinensisk[e]?', 'Palestinian'), r('nordkoreansk[e]?', 'North Korea'),
  r('sydkoreansk[e]?', 'South Korea'), r('gr[øo]nlandsk[e]?', 'Greenland'),
  r('alaskas', 'Alaska'), r('ukraines', 'Ukraine'), r('israels', 'Israel'), r('irans', 'Iran'), r('iraks?', 'Iraq'),
  r('japans', 'Japan'), r('canadas', 'Canada'), r('mexicos', 'Mexico'), r('venezuelas', 'Venezuela'), r('gazas', 'Gaza'),
  r('saudi-arabiens?', 'Saudi Arabia'), r('irlands?', 'Ireland'), r('skotlands?', 'Scotland'), r('cyperns?', 'Cyprus'),
  r('kroatiens?', 'Croatia'), r('serbiens?', 'Serbia'), r('indonesiens?', 'Indonesia'), r('filippinerne', 'Philippines'),
  r('marokkos?', 'Morocco'), r('algeriets?', 'Algeria'), r('libyens?', 'Libya'), r('etiopiens?', 'Ethiopia'),
  r('f[æa]r[øo]erne', 'Faroe Islands'),
  r('(?:[øo]st|vest|syd|nord|nordvest|nord[øo]st|sydvest|syd[øo]st|midt)gr[øo]nlands?', 'Greenland'),
  // "i" (in) and "besøger" (visits) put what follows them where the story is, as in English: "Amerikanske politikere
  // besøger Grønland" is Greenland's, "Valg i USA" the United States'
  cs('i', 'in'), r('bes[øo]g(?:er|te|e)', 'visits'),
  // an envoy's country is not where the story is (geo.ts withoutEnvoyCountries): "Ny amerikansk konsul" is Nuuk's
  r('ambassad[øo]r(?:en|er|erne)?', 'ambassador'), r('ambassade(?:n|r|rne)?', 'embassy'),
  r('konsulat(?:et|er|erne)?', 'consulate'), r('konsul(?:en|er|erne)?', 'consul'),
  ...towns([
    ['Peking', 'Beijing'], ['Athen', 'Athens'], ['Lissabon', 'Lisbon'], ['Haag', 'The Hague'], ['Kairo', 'Cairo'],
    ['Teheran', 'Tehran'], ['Bagdad', 'Baghdad'], ['Damaskus', 'Damascus'], ['Warszawa', 'Warsaw'], ['Prag', 'Prague'],
    ['Wien', 'Vienna'], ['Genève', 'Geneva'], ['Hamborg', 'Hamburg'], ['München', 'Munich'], ['Gøteborg', 'Gothenburg'],
    ['Vestbredden', 'West Bank'],
  ]),
]

const DUTCH: Rule[] = [
  r('verenigde\\s+staten', 'United States'), r('verenigd\\s+koninkrijk|groot[-\\s]brittanni[ëe]', 'United Kingdom'),
  r('zuid[-\\s]afrika', 'South Africa'), r('noord[-\\s]korea', 'North Korea'), r('zuid[-\\s]korea', 'South Korea'),
  // (French Guiana is not Guyana, nor France's capital)
  r('frans[-\\s]guyana', '…'),
  r('nederlandse?', 'Netherlands'), r('nederland', 'Netherlands'), r('duitsland', 'Germany'), r('frankrijk', 'France'),
  r('belgi[ëe]', 'Belgium'), r('spanje', 'Spain'), r('itali[ëe]', 'Italy'), r('rusland', 'Russia'),
  r('oekra[ïi]ne', 'Ukraine'), r('turkije', 'Turkey'), r('marokko', 'Morocco'), r('syri[ëe]', 'Syria'),
  r('zwitserland', 'Switzerland'), r('oostenrijk', 'Austria'), r('polen', 'Poland'), r('griekenland', 'Greece'),
  r('zweden', 'Sweden'), r('noorwegen', 'Norway'), r('denemarken', 'Denmark'), r('brazili[ëe]', 'Brazil'),
  r('indonesi[ëe]', 'Indonesia'),
  r('nieuw[-\\s]nickerie', 'Nickerie'), r('den\\s+haag', 'The Hague'), r('brussel', 'Brussels'), r('moskou', 'Moscow'),
  r('peking', 'Beijing'), r('kiev', 'Kyiv'), r('witte\\s+huis', 'White House'),
]

const ROMANIAN: Rule[] = [
  r('statele\\s+unite(?:\\s+ale\\s+americii)?', 'United States'), cs('SUA', 'United States'),
  r('marea\\s+britanie|regatul\\s+unit', 'United Kingdom'), r('[țţt][ăa]rile\\s+de\\s+jos|olanda', 'Netherlands'),
  r('transnistri(?:a|ei)|st[âa]nga\\s+nistrului', 'Transnistria'), r('g[ăa]g[ăa]uzi(?:a|ei)', 'Gagauzia'),
  r('moldovei', 'Moldova'), r('rom[âa]ni(?:a|ei)', 'Romania'), r('ucrain(?:a|ei)', 'Ukraine'), r('rusi(?:a|ei)', 'Russia'),
  r('germani(?:a|ei)', 'Germany'), r('fran[țţt](?:a|ei)', 'France'), r('itali(?:a|ei)', 'Italy'),
  r('spani(?:a|ei)', 'Spain'), r('chin(?:a|ei)', 'China'), r('japoni(?:a|ei)', 'Japan'), r('turci(?:a|ei)', 'Turkey'),
  r('ungari(?:a|ei)', 'Hungary'), r('bulgariei', 'Bulgaria'), r('poloni(?:a|ei)', 'Poland'), r('greci(?:a|ei)', 'Greece'),
  r('serbiei', 'Serbia'), r('austriei', 'Austria'), r('elve[țţt]i(?:a|ei)', 'Switzerland'), r('belgi(?:a|ei)', 'Belgium'),
  r('israelului', 'Israel'), r('iranului', 'Iran'), r('siri(?:a|ei)', 'Syria'),
  r('chi[șşs]in[ăa]u(?:lui)?', 'Chisinau'), r('tiraspol(?:ul|ului)', 'Tiraspol'), r('bucure[șşs]ti(?:ului)?', 'Bucharest'), r('moscova', 'Moscow'),
  r('bruxelles', 'Brussels'), r('londra', 'London'), r('kiev(?:ul|ului)?', 'Kyiv'), r('casa\\s+alb[ăa]', 'White House'),
  r('kremlin(?:ul|ului)', 'Kremlin'),
  r('rus(?:ă|a|esc|ească|easca|ești|eşti|esti|ii|ilor)', 'Russian'), r('ucrainean(?:ă|a|ul|ului|ii|ilor|ca|e)?', 'Ukrainian'),
  r('american(?:ă|a|ul|ului|ii|ilor|ca|e)?', 'United States'), r('chinez(?:ă|a|ul|ii|e|esc|ească)?', 'Chinese'),
  r('israelian(?:ă|a|ul|ii|e)?', 'Israeli'), r('turc(?:ă|a|ul|ii|e|esc|ească)?', 'Turkish'),
  r('francez(?:ă|a|ul|ii|e)?', 'French'), r('britanic(?:ă|a|ul|ii|e)?', 'United Kingdom'),
  mask('usa'),
]

const SLOVENE: Rule[] = [
  // Slovene "in" is "and" ("ZDA in Kitajska", the US and China), not where something happens
  r('in', 'and'),
  r('bosn[aeio]\\s+in\\s+hercegovin[aeio]', 'Bosnia'), r('[čc]rn[aeio]\\s+gor[aeio]', 'Montenegro'),
  r('severn[aeio]\\s+makedonij[aeio]|makedonij[aeio]', 'North Macedonia'),
  r('velik[aeio]\\s+britanij[aeio]|zdru[žz]en[aeo]\\s+kraljestv[aou]', 'United Kingdom'), cs('ZDA', 'United States'),
  r('slovenij[aeio]', 'Slovenia'), r('hrva[šs]k[aeio]', 'Croatia'), r('avstrij[aeio]', 'Austria'),
  r('italij[aeio]', 'Italy'), r('mad[žz]arsk[aeio]', 'Hungary'), r('nem[čc]ij[aeio]', 'Germany'),
  r('francij[aeio]', 'France'), r('[šs]panij[aeio]', 'Spain'), r('rusij[aeio]', 'Russia'), r('ukrajin[aeio]', 'Ukraine'),
  r('kitajsk(?:a|e|i|o|ega|emu|em|im|ih|imi|ima)', 'China'), r('japonsk[aeio]', 'Japan'), r('srbij[aeio]', 'Serbia'), r('albanij[aeio]', 'Albania'),
  r('gr[čc]ij[aeio]', 'Greece'), r('tur[čc]ij[aeio]', 'Turkey'), r('izrael(?:a|u|om)?', 'Israel'),
  r('poljsk(?:a|e|i|o|em)', 'Poland'), r('var[šs]av[aeio]', 'Warsaw'), r('[čc]e[šs]k[aeio]', 'Czechia'), r('slova[šs]k[aeio]', 'Slovakia'),
  r('romunij[aeio]', 'Romania'), r('bolgarij[aeio]', 'Bulgaria'), r('[šs]vic[aeio]', 'Switzerland'),
  r('belgij[aeio]', 'Belgium'), r('nizozemsk[aeio]', 'Netherlands'), r('[šs]vedsk[aeio]', 'Sweden'),
  r('norve[šs]k[aeio]', 'Norway'), r('kanad[aeio]', 'Canada'), r('mehik[aeio]', 'Mexico'),
  r('brazilij[aeio]', 'Brazil'), r('indij[aeio]', 'India'), r('irana|iranu', 'Iran'), r('sirij[aeio]', 'Syria'),
  r('egipt(?:a|u|om)', 'Egypt'),
  r('ljubljan[aeio]', 'Ljubljana'), r('maribor(?:u|a|om)', 'Maribor'), r('celj[eau]', 'Celje'),
  r('koper|kopr(?:u|a)', 'Slovenia'), r('kranj(?:u|a)', 'Kranj'), r('nov(?:o|em)\\s+mest(?:o|u)', 'Novo Mesto'),
  r('nov[aeio]\\s+goric[aeio]', 'Nova Gorica'), r('velenj[eau]', 'Velenje'), r('ptuj(?:u|a)', 'Ptuj'),
  r('dunaj(?:u|a)?', 'Vienna'), r('trst(?:u|a)?', 'Trieste'), r('zagreb(?:u|a)', 'Zagreb'),
  r('beograd(?:u|a)?', 'Belgrade'), r('bruselj|brusl(?:ju|ja)', 'Brussels'), r('moskv[aeio]', 'Moscow'),
  r('kijev(?:u|a)?', 'Kyiv'), r('peking(?:u|a)', 'Beijing'), r('bel[aeio]\\s+hi[šs][aeio]', 'White House'),
  r('kremelj|kremlj[aeu]', 'Kremlin'),
  r('rusk(?:i|a|o|e|ega|emu|em|im|ih|imi|ima)', 'Russian'), r('ukrajinsk(?:i|a|o|e|ega|emu|em|im|ih|imi|ima)', 'Ukrainian'),
  r('ameri[šs]k(?:i|a|o|e|ega|emu|em|im|ih|imi|ima)', 'United States'), r('izraelsk(?:i|a|o|e|ega|emu|em|im|ih|imi|ima)', 'Israeli'),
  r('nem[šs]k(?:i|a|o|e|ega|emu|em|im|ih|imi|ima)', 'German'), r('italijansk(?:i|a|o|e|ega|emu|em|im|ih|imi|ima)', 'Italian'),
  r('francosk(?:i|a|o|e|ega|emu|em|im|ih|imi|ima)', 'French'), r('britansk(?:i|a|o|e|ega|emu|em|im|ih|imi|ima)', 'United Kingdom'),
  r('srbsk(?:i|a|o|e|ega|emu|em|im|ih|imi|ima)', 'Serbian'),
  r('mali', '…'),
  // Mali by its other cases ("v Maliju"), as the comment at the top has it, and Bamako's (Dec 25, 2026; after "mali" is
  // blanked out, which would take the name they give)
  r('malij(?:a|u|em|om)', 'Mali'), r('bamak(?:a|u|om)', 'Bamako'),
]

const MONTENEGRIN: Rule[] = [
  r('crn(?:a|e|oj|u|om)\\s+gor(?:a|e|i|u|om)', 'Montenegro'),
  r('bosn(?:a|e|i|u)\\s+i\\s+hercegovin(?:a|e|i|u)', 'Bosnia'),
  r('sjedinjen(?:e|ih|im)\\s+(?:ameri[čc]k(?:e|ih|im)\\s+)?dr[žz]av(?:e|a|ama)', 'United States'), cs('SAD', 'United States'),
  r('velik(?:a|e|oj|u)\\s+britanij(?:a|e|i|u)', 'United Kingdom'),
  r('(?:sjevern(?:a|e|oj|u)\\s+)?makedonij(?:a|e|i|u|om)', 'North Macedonia'),
  r('srbij(?:a|e|i|u|om)', 'Serbia'), r('hrvatsk(?:a|e|oj|u|om)', 'Croatia'), r('albanij(?:a|e|i|u|om)', 'Albania'),
  r('kosov(?:a|u|om)', 'Kosovo'), r('njema[čc]k(?:a|e|i|o|oj|u|om|og|oga|ih|im|ima)', 'Germany'), r('francusk(?:a|e|oj|u|om)', 'France'),
  r('italij(?:a|e|i|u|om)', 'Italy'), r('rusij(?:a|e|i|u|om)', 'Russia'), r('ukrajin(?:a|e|i|u|om)', 'Ukraine'),
  cs('Kin(?:a|e|i|u|om)', 'China'), r('tursk(?:a|e|i|o|oj|u|om|og|oga|ih|im|ima)', 'Turkey'), r('gr[čc]k(?:a|e|oj|u|om)', 'Greece'),
  r('austrij(?:a|e|i|u|om)', 'Austria'), r('ma[đd]arsk(?:a|e|oj|u|om)', 'Hungary'), r('slovenij(?:a|e|i|u|om)', 'Slovenia'),
  r('izrael(?:a|u|om)?', 'Israel'), r('poljsk(?:a|e|oj|u|om)', 'Poland'), r('[čc]e[šs]k(?:a|e|oj|u|om)', 'Czechia'),
  r('slova[čc]k(?:a|e|oj|u|om)', 'Slovakia'), r('rumunij(?:a|e|i|u|om)', 'Romania'), r('bugarsk(?:a|e|oj|u|om)', 'Bulgaria'),
  r('[šs]vajcarsk(?:a|e|oj|u|om)', 'Switzerland'), r('belgij(?:a|e|i|u|om)', 'Belgium'),
  r('holandij(?:a|e|i|u|om)|nizozemsk(?:a|e|oj|u)', 'Netherlands'), r('[šs]vedsk(?:a|e|oj|u|om)', 'Sweden'),
  r('kanad(?:a|e|i|u|om)', 'Canada'), r('japan(?:a|u|om)', 'Japan'), r('indij(?:a|e|i|u|om)', 'India'),
  r('iran(?:a|u|om)', 'Iran'), r('sirij(?:a|e|i|u|om)', 'Syria'), r('egipt(?:a|u|om)', 'Egypt'),
  r('krakov(?:a|u|om)', 'Krakow'), r('istanbul(?:a|u|om)', 'Istanbul'),
  r('podgoric(?:a|e|i|u|om)', 'Podgorica'), r('nik[šs]i[ćc](?:a|u|em)?', 'Niksic'), r('budv(?:a|e|i|u|om)', 'Budva'),
  r('herceg[-\\s]nov(?:i|og|om)', 'Herceg Novi'), r('cetinj(?:e|a|u|em)', 'Cetinje'),
  r('bijel(?:o|og|om)\\s+polj(?:e|a|u)', 'Bijelo Polje'), r('pljevlj(?:a|ima)', 'Pljevlja'), r('ulcinj(?:a|u|em)?', 'Ulcinj'),
  r('kotor(?:a|u|om)?', 'Kotor'), r('tivt(?:a|u|om)|tivat', 'Tivat'), r('beranama', 'Berane'),
  r('beograd(?:a|u|om)?', 'Belgrade'), r('zagreb(?:a|u|om)', 'Zagreb'), r('sarajev(?:a|u|om)', 'Sarajevo'),
  r('pri[šs]tin(?:a|e|i|u|om)', 'Pristina'), r('brisel(?:a|u|om)?', 'Brussels'), r('moskv(?:a|e|i|u|om)', 'Moscow'),
  r('va[šs]ington(?:a|u|om)?', 'Washington'), r('kijev(?:a|u|om)?', 'Kyiv'), r('peking(?:a|u|om)', 'Beijing'),
  r('bijel(?:a|e|oj|u)\\s+ku[ćc](?:a|e|i|u)', 'White House'), r('kremlj(?:a|u|om)?', 'Kremlin'),
  r('rusk(?:i|a|o|e|og|oga|om|omu|oj|u|ih|im|ima)', 'Russian'), r('ukrajinsk(?:i|a|o|e|og|oga|om|omu|oj|u|ih|im|ima)', 'Ukrainian'),
  r('ameri[čc]k(?:i|a|o|e|og|oga|om|omu|oj|u|ih|im|ima)', 'United States'), r('kinesk(?:i|a|o|e|og|oga|om|omu|oj|u|ih|im|ima)', 'Chinese'),
  r('izraelsk(?:i|a|o|e|og|oga|om|omu|oj|u|ih|im|ima)', 'Israeli'),
  // Bosnian and Serbian towns in the cases a sentence puts them in ("u Zenici", "u Tuzli"), which no gazetteer lists
  r('zenic(?:a|e|i|u|om)', 'Zenica'), r('tuzl(?:a|e|i|u|om)', 'Tuzla'), r('mostar(?:a|u|om)?', 'Mostar'),
  r('banj(?:a|e|oj|u)\\s+luk(?:a|e|i|u|om)|banj(?:a|e|oj|u)\\s+luc(?:i)|banjaluk(?:a|e|i|u|om)', 'Banja Luka'),
  r('biha[ćc](?:a|u|em)?', 'Bihac'), r('bijeljin(?:a|e|i|u|om)', 'Bijeljina'), r('travnik(?:a|u|om)?', 'Travnik'),
  r('novog\\s+sada|novom\\s+sadu', 'Novi Sad'), r('kragujevc(?:a|u|em)|kragujevac', 'Kragujevac'),
  // Montenegro's other towns and Sofia in their cases (Nov 14: Aktuelno's "zaobilaznica oko Bara" and "konferenciji u Sofiji" sat at
  // Podgorica); Bar, Plav and Sofija are also a word, a colour and a given name, so they are read capitalised after a place preposition
  cs('(?<=(?:^|[^\\p{L}])(?:u|iz|oko|kod|do|za|na|sa|prema|blizu)\\s)Bar(?:a|u|om)', 'Bar, Montenegro'), cs('(?<=(?:^|[^\\p{L}])(?:u|iz|oko|kod|do|za|na|sa|prema|blizu)\\s)Sofij(?:i|e|u)', 'Sofia'),
  r('kola[šs]in(?:a|u|om)?', 'Kolasin'), r('[žz]abljak(?:a|u|om)?', 'Zabljak'), r('mojkovc(?:a|u|em)|mojkovac', 'Mojkovac'),
  r('danilovgrad(?:a|u|om)?', 'Danilovgrad'), r('ro[žz]aj(?:e|a|ama)', 'Rozaje'), r('andrijevic(?:a|e|i|u|om)', 'Andrijevica'),
  // Foreign capitals in their cases (Nov 16: Portal Analitika's "Podrška evropskih liberala u Dablinu" and "Drakić na Bečkom ekonomskom forumu"
  // sat at Podgorica, the outlet's home)
  r('dablin(?:a|u|om)?', 'Dublin'), r('be[čc](?:a|u|om|kom|ki|kog|koj|kim)', 'Vienna'), r('pariz(?:a|u|om)?', 'Paris'),
  r('berlin(?:a|u|om)', 'Berlin'), r('london(?:a|u|om)', 'London'), r('budimpe[šs]t(?:a|e|i|u|om)', 'Budapest'),
  r('var[šs]av(?:a|e|i|u|om)', 'Warsaw'), r('lisabon(?:a|u|om)?', 'Lisbon'), r('madrid(?:a|u|om)', 'Madrid'),
  r('mali', '…'),
  // Mali by its other cases ("u Maliju", "iz Malija"), as the comment at the top has it, and Bamako's (Dec 25, 2026: the
  // country's own word in these languages read as no place; after "mali" is blanked out, which would take the name)
  r('malij(?:a|u|em|om)', 'Mali'), r('bamak(?:a|u|om)', 'Bamako'),
]

const ALBANIAN: Rule[] = [
  // "Mali i Zi" (the Black Mountain) is Montenegro, before "mali" (the mountain) is blanked out
  r('mal(?:i|it|in)\\s+(?:i|t[ëe]|e)\\s+zi', 'Montenegro'),
  r('shtetet\\s+e\\s+bashkuara(?:\\s+t[ëe]\\s+amerik[ëe]s)?', 'United States'), cs('SHBA(?:-?(?:ja|t[ëe]|s[ëe]|n[ëe]))?', 'United States'),
  r('mbret[ëe]ri(?:a|s[ëe]|n[ëe])?\\s+e\\s+bashkuar|britani(?:a|s[ëe]|n[ëe])?\\s+e\\s+madhe', 'United Kingdom'),
  r('maqedoni(?:a|s[ëe]|n[ëe])?(?:\\s+e\\s+veriut)?', 'North Macedonia'),
  r('bosnj(?:a|[ëe]s?|[ëe]n)(?:\\s+dhe\\s+hercegovin(?:a|[ëe]s?|[ëe]n))?', 'Bosnia'),
  r('shqip[ëe]ri(?:a|s[ëe]|n[ëe])?', 'Albania'), r('kosov(?:a|[ëe]s?|[ëe]n)', 'Kosovo'), r('serbi(?:a|s[ëe]|n[ëe])?', 'Serbia'),
  r('greqi(?:a|s[ëe]|n[ëe])?', 'Greece'), r('turqi(?:a|s[ëe]|n[ëe])?', 'Turkey'), r('itali(?:a|s[ëe]|n[ëe])?', 'Italy'),
  r('gjermani(?:a|s[ëe]|n[ëe])?', 'Germany'), r('franc(?:a|[ëe]s?|[ëe]n)', 'France'),
  r('zvic(?:[ëe]r|ra|r[ëe]s|r[ëe]n)', 'Switzerland'), r('austri(?:a|s[ëe]|n[ëe])?', 'Austria'),
  r('kroaci(?:a|s[ëe]|n[ëe])?', 'Croatia'), r('slloveni(?:a|s[ëe]|n[ëe])?', 'Slovenia'), r('hungari(?:a|s[ëe]|n[ëe])?', 'Hungary'),
  r('bullgari(?:a|s[ëe]|n[ëe])?', 'Bulgaria'), r('rumani(?:a|s[ëe]|n[ëe])?', 'Romania'), r('rusi(?:a|s[ëe]|n[ëe])?', 'Russia'),
  r('ukrain(?:a|[ëe]s?|[ëe]n)', 'Ukraine'), cs('Kin(?:a|[ëe]s?|[ëe]n)', 'China'), r('japoni(?:a|s[ëe]|n[ëe])?', 'Japan'),
  r('izrael(?:i|it|in)?', 'Israel'), r('iran(?:i|it|in)', 'Iran'), r('siri(?:a|s[ëe]|n[ëe])?', 'Syria'),
  r('egjipt(?:i|it|in)?', 'Egypt'), r('spanj(?:a|[ëe]s?|[ëe]n)', 'Spain'), r('poloni(?:a|s[ëe]|n[ëe])?', 'Poland'),
  r('belgjik(?:a|[ëe]s?|[ëe]n)', 'Belgium'), r('holand(?:a|[ëe]s?|[ëe]n)', 'Netherlands'),
  r('prisht(?:ina|in[ëe]s?|in[ëe]n)', 'Pristina'), r('prizren(?:i|it|in)', 'Prizren'), r('mitrovic(?:a|[ëe]s?|[ëe]n)', 'Mitrovica'),
  r('pej(?:a|[ëe]s?|[ëe]n)', 'Peja'), r('gjakov(?:a|[ëe]s?|[ëe]n)', 'Gjakova'), r('ferizaj(?:i|t|n)', 'Ferizaj'),
  r('gjilan(?:i|it|in)', 'Gjilan'), r('podujev(?:a|[ëe]s?|[ëe]n)', 'Podujeva'), r('vushtrri(?:a|s[ëe]|n[ëe])', 'Vushtrri'),
  // Kosovo's smaller towns by their Albanian names (Nov 16: an Albanian outlet's "Han i Elezit" story sat at Skopje, the outlet's home)
  r('han(?:i)?\\s+i\\s+elezit', 'Hani i Elezit'), r('ka[çc]anik(?:u|ut)?', 'Kacanik'), r('lipjan(?:i|it|in)?', 'Lipljan'),
  r('fush[ëe]\\s+kosov(?:a|[ëe]s?|[ëe]n)', 'Kosovo Polje'), r('malishev(?:a|[ëe]s?|[ëe]n)', 'Malisevo'),
  r('rahovec(?:i|it|in)?', 'Orahovac'), r('suhar(?:ek[ëe]|ek[ëe]s|ek[ëe]n)', 'Suva Reka'), r('de[çc]an(?:i|it|in)?', 'Decani'),
  r('tiran(?:a|[ëe]s?|[ëe]n)', 'Tirana'), r('beograd(?:i|it|in)?', 'Belgrade'), r('shkup(?:i|it|in)?', 'Skopje'),
  r('bruksel(?:i|it|in)?', 'Brussels'), r('mosk(?:va|[ëe]s?|[ëe]n)', 'Moscow'), r('uashington(?:i|it|in)?', 'Washington'),
  r('kiev(?:i|it|in)?', 'Kyiv'),
  // North Macedonia's, Serbia's and Montenegro's Albanian-speaking towns by their own names (Nov 8, 2026: Portalb's "Në
  // Kumanovë u shënua 81-vjetori i Ansamblit" sat in Skopje). Not "Dibër", also Albania's own county
  r('kumanov(?:a|[ëe]s?|[ëe]n)', 'Kumanovo'), r('tetov(?:a|[ëe]s?|[ëe]n)', 'Tetovo'), r('gostivar(?:i|it|in)?', 'Gostivar'),
  r('strug(?:a|[ëe]s?|[ëe]n)', 'Struga'), r('k[ëe]r[çc]ov(?:a|[ëe]s?|[ëe]n)', 'Kicevo'), r('oh[ëe]r|ohr(?:i|it|in)', 'Ohrid'),
  r('presh(?:eva|ev[ëe]s?|ev[ëe]n)', 'Presevo'), r('bujanoc(?:i|it|in)?', 'Bujanovac'), r('ulqin(?:i|it|in)?', 'Ulcinj'),
  r('sht[ëe]pi(?:a|s[ëe])?\\s+e\\s+bardh[ëe]', 'White House'), r('kreml(?:in)?(?:i|it)?', 'Kremlin'),
  r('kanad(?:a|aja|as[ëe]|an[ëe])', 'Canada'), r('ruse|rus[ëe]t|rus[ëe]ve', 'Russian'),
  r('amerikan(?:e|[ëe]t|[ëe]ve|i|it)?', 'United States'), r('kinez(?:e|[ëe]t|[ëe]ve|i|it)?', 'Chinese'),
  r('ukrainas(?:e|i|it)?', 'Ukrainian'), r('izraelit(?:e|[ëe]t|[ëe]ve|i)?', 'Israeli'), r('gjerman(?:e|[ëe]t|[ëe]ve|i|it)?', 'German'),
  r('mali', '…'),
  // "Beni" before a surname is a man's first name, not the Congo's Beni (Nov 9, 2026: Portalb's "Beni Shaqiri u bë
  // këshilltar i Gjorgjievskit" sat in Beni)
  cs('Beni(?=\\s+\\p{Lu})', '…'),
]

const MALAY: Rule[] = [
  r('amerika\\s+syarikat', 'United States'), r('korea\\s+selatan', 'South Korea'), r('korea\\s+utara', 'North Korea'),
  r('arab\\s+saudi', 'Saudi Arabia'), r('jepun', 'Japan'), r('cina', 'China'), r('filipina', 'Philippines'),
  r('perancis', 'France'), r('jerman', 'Germany'), r('belanda', 'Netherlands'), r('itali', 'Italy'),
  r('sepanyol', 'Spain'), r('mesir', 'Egypt'), r('turki', 'Turkey'), r('kemboja', 'Cambodia'), r('kanada', 'Canada'),
  r('rumah\\s+putih', 'White House'),
]

/**
 * Lithuanian (Nov 6, 2026): Lithuania's own names only. Its feeds are Lithuania's own news (15min less its world
 * section, LRT's "In Lithuania"), so a story that names a neighbour in passing ("pasienyje su Baltarusija", at the
 * border with Belarus) stays at home rather than going abroad. "palaužė" (broke down) read as Palau: the
 * place-finder took "Palau" before a letter it doesn't know as a word's end (seen in LRT's sports headlines).
 */
const LITHUANIAN: Rule[] = [
  r('lietuv(?:a|os|ai|ą|oje)', 'Lithuania'), r('viln(?:ius|iaus|iui|ių|iuje)', 'Vilnius'),
  r('kaun(?:as|o|ui|ą|e)', 'Kaunas'), r('klaip[ėe]d(?:a|os|ai|ą|oje)', 'Klaipeda'),
  r('[šs]iaul(?:iai|ių|iams|ius|iuose)', 'Siauliai'), mask('palauž\\p{L}*'),
]

/**
 * Arabic (Nov 6, 2026; the Arabic press of Jordan, and later Syria and Bahrain): the places their headlines name most,
 * with the article and the little words joined to a name ("الأردن", "بالأردن", "للأردن", "والعراق"), and the peoples'
 * adjectives ("الأردنية", "سوريون"). The text's vowel marks and hamzas are dropped first (arabicPlain), so "الأُرْدُنِّ"
 * and "الاردن" read alike. Left out: names that are everyday words or names too ("عمان" is Amman and Oman, "الرياض" also
 * gardens, "جدة" a grandmother, "الزرقاء" blue, "تركي" a first name, "هند" without its article a woman's name).
 */
const AL = '(?:[وف]?[بلك]?ال|[وف]?لل|[وف]?[بلك]|[وف])?'   // the article, "and", "in", "to", "as" before a name
const AL_ONLY = '(?:[وف]?[بلك]?ال|[وف]?لل)'                 // the article itself, required
const PEOPLE = '(?:ي|ي[ةه]|يون|يين)?'                         // the people's adjective and plural
// The rules are written with the letters as spelled ("إسرائيل", "الجزائر") and read as arabicPlain leaves the text
// (Nov 6, 2026: "اسرائيل" with its ئ never matched the plain "اسراييل", so "الحكومة الإسرائيلية" named no place)
const ARABIC: Rule[] = ([
  // clubs named after a city, before the city (a Real Madrid or PSG story is sport, not Madrid's or Paris's news)
  r(`${AL}ريال\\s+مدريد|${AL}اتلتيكو\\s+مدريد|${AL}باريس\\s+سان\\s+جيرمان`, '…'),
  // ...and a league is its country's (Nov 8, 2026: Al-Watan's "البايرن ودورتموند يصران على الصدارة في البوندسليغا",
  // Bayern and Dortmund stay top of the Bundesliga, sat in Damascus, the outlet's home)
  r(`${AL}بوندسليغا|${AL}بوندسليجا`, 'Germany'), r(`${AL}ليغا|${AL}ليجا`, 'Spain'),
  r(`${AL}بريميرليغ|${AL}بريمرليغ`, 'England'), r(`${AL}كالتشيو`, 'Italy'),
  r(`${AL}اردن${PEOPLE}`, 'Jordanian'), r(`${AL}اربد`, 'Irbid'), r(`${AL_ONLY}عقب[ةه]`, 'Aqaba'),
  // Nov 15, 2026: Jordan's other governorate towns (Roya's Hamoud church verdict story named "بالكرك" and sat unpinned)
  r(`${AL}كرك`, 'Karak'), r(`${AL_ONLY}زرقاء`, 'Az Zarqa'), r(`${AL_ONLY}مفرق`, 'Mafraq'), r(`${AL}جرش`, 'Jerash'),
  r(`${AL}مادبا`, 'Madaba'), r(`${AL_ONLY}طفيل[ةه]`, 'Tafilah'), r(`${AL}عجلون`, 'Ajloun'),
  r(`${AL}سوري(?:ا|[ةه]|ون|ين)?`, 'Syria'), r(`${AL}دمشق`, 'Damascus'), r(`${AL}حلب`, 'Aleppo'), r(`${AL}حمص`, 'Homs'),
  r(`${AL}ادلب`, 'Idlib'), r(`${AL_ONLY}لاذقي[ةه]`, 'Latakia'), r(`${AL}درعا`, 'Daraa'), r(`${AL_ONLY}حسك[ةه]`, 'Hasakah'),
  r(`${AL}دير\\s+الزور`, 'Deir ez-Zor'), r(`${AL_ONLY}سويداء`, 'Suwayda'), r(`${AL}طرطوس`, 'Tartus'),
  r(`${AL}بحرين${PEOPLE}`, 'Bahrain'), r(`${AL_ONLY}منام[ةه]`, 'Manama'), r(`${AL_ONLY}محرق`, 'Muharraq'), r(`${AL_ONLY}رفاع`, 'Riffa'),
  r(`${AL}عراق${PEOPLE}`, 'Iraq'), r(`${AL}بغداد`, 'Baghdad'), r(`${AL_ONLY}بصر[ةه]`, 'Basra'), r(`${AL_ONLY}موصل`, 'Mosul'),
  r(`${AL}اربيل`, 'Erbil'), r(`${AL}لبنان${PEOPLE}`, 'Lebanon'), r(`${AL}بيروت`, 'Beirut'), r(`${AL}مصر${PEOPLE}`, 'Egypt'),
  r(`${AL_ONLY}قاهر[ةه]`, 'Cairo'), r(`${AL}سعودي[ةه]?`, 'Saudi Arabia'), r(`${AL}مك[ةه]\\s+المكرم[ةه]|${AL}مك[ةه]`, 'Makkah'),
  r(`${AL}فلسطين${PEOPLE}`, 'Palestine'), r(`${AL}غز[ةه]`, 'Gaza'), r(`${AL_ONLY}ضف[ةه]\\s+(?:ال)?غربي[ةه]`, 'West Bank'),
  r(`${AL_ONLY}قدس`, 'Jerusalem'), r(`${AL}رام\\s+الله`, 'Ramallah'), r(`${AL}اسرائيل${PEOPLE}`, 'Israel'),
  r(`${AL}ايران${PEOPLE}`, 'Iran'), r(`${AL}طهران`, 'Tehran'), r(`${AL}قشم`, 'Qeshm'), r(`${AL}هرمز`, 'Hormuz'), r(`${AL}تركيا|${AL}تركي[ةه]`, 'Turkey'), r(`${AL}انقر[ةه]`, 'Ankara'),
  r(`${AL}اسطنبول`, 'Istanbul'), r(`${AL}قطر${PEOPLE}`, 'Qatar'), r(`${AL_ONLY}دوح[ةه]`, 'Doha'),
  r(`${AL}امارات${PEOPLE}`, 'United Arab Emirates'), r(`${AL}دبي`, 'Dubai'), r(`${AL}ابو\\s?ظبي`, 'Abu Dhabi'),
  r(`${AL}كويت${PEOPLE}`, 'Kuwait'), r(`سلطن[ةه]\\s+عمان`, 'Oman'), r(`${AL_ONLY}يمن${PEOPLE}|${AL}يمني(?:[ةه]|ون|ين)?`, 'Yemen'),
  r(`${AL}صنعاء`, 'Sanaa'), r(`${AL}الولايات\\s+المتحد[ةه](?:\\s+الامريكي[ةه]|\\s+الاميركي[ةه])?`, 'United States'),
  r(`${AL}(?:امريكا|اميركا|امريكي|اميركي)(?:[ةه]|ون|ين)?`, 'United States'), r(`${AL}واشنطن`, 'Washington'),
  r(`${AL}روسيا|${AL}روسي(?:[ةه]|ون|ين)?`, 'Russia'), r(`${AL}موسكو`, 'Moscow'), r(`${AL}كرملين`, 'Moscow'),
  r(`${AL}اوكرانيا|${AL}اوكراني(?:[ةه]|ون|ين)?`, 'Ukraine'), r(`${AL}كييف`, 'Kyiv'), r(`${AL_ONLY}صين|${AL}صيني(?:[ةه]|ون|ين)?`, 'China'),
  r(`${AL}بكين`, 'Beijing'), r(`${AL}بريطانيا|${AL}بريطاني(?:[ةه]|ون|ين)?`, 'United Kingdom'), r(`${AL}لندن`, 'London'),
  r(`${AL}فرنسا|${AL}فرنسي(?:[ةه]|ون|ين)?`, 'France'), r(`${AL}باريس`, 'Paris'), r(`${AL}المانيا|${AL}الماني(?:[ةه]|ون|ين)?`, 'Germany'),
  r(`${AL}برلين`, 'Berlin'), r(`${AL}كازاخستان`, 'Kazakhstan'), r(`${AL}استانا`, 'Astana'), r(`${AL}استونيا`, 'Estonia'),
  r(`${AL}اندونيسيا`, 'Indonesia'), r(`${AL}هولندا`, 'Netherlands'), r(`${AL_ONLY}سويد`, 'Sweden'), r(`${AL}بيرو`, 'Peru'),
  r(`${AL_ONLY}يابان|${AL}ياباني(?:[ةه]|ون|ين)?`, 'Japan'), r(`${AL_ONLY}هند|${AL}هندي(?:[ةه])?`, 'India'),
  r(`${AL}باكستان${PEOPLE}`, 'Pakistan'), r(`${AL}افغانستان`, 'Afghanistan'),
  // Nov 6, 2026, 2 PM, with Syria's and Bahrain's Arabic press: Syria's other cities ("ريف حماة", "بالرقة"), and the
  // countries and cities their world news names. Left out: "حماة" without a place word before it (also protectors:
  // "حماة الوطن"), "تدمر" (also destroys), "سيول" (also floods), "كابل" (a cable), "كوبا" (a cup), "روما" (mostly the
  // football club), "رومانيا"'s adjective (also Roman: "المدرج الروماني"), "الكندي" (a family name), "اوسلو" (mostly
  // the Oslo Accords), "طرابلس" (Libya's and Lebanon's), "صور" (also pictures), "الباب" (also the door), "دوما" (also
  // the Duma), "جورجيا" (also the US state)
  r(`(?<=(?:ريف|محافظ[ةه]|مدين[ةه]|ريفي|في|من|الى)\\s)حما[ةه]|[وب]حما[ةه]`, 'Hama'), r(`${AL_ONLY}قنيطر[ةه]`, 'Quneitra'),
  r(`${AL_ONLY}رق[ةه]`, 'Raqqa'), r(`${AL_ONLY}قامشلي|${AL}قامشلو`, 'Qamishli'), r(`${AL}عفرين`, 'Afrin'),
  r(`${AL}منبج`, 'Manbij'), r(`${AL_ONLY}بوكمال|${AL}ابو\\s?كمال`, 'Abu Kamal'), r(`${AL}جسر\\s+الشغور`, 'Jisr al-Shughur'),
  r(`${AL}اقليم\\s+كردستان(?:\\s+العراق)?|${AL}كردستان\\s+العراق`, 'Iraqi Kurdistan'), r(`${AL}كركوك`, 'Kirkuk'),
  r(`${AL_ONLY}نجف`, 'Najaf'), r(`${AL}كربلاء`, 'Karbala'),
  // Sulaymaniyah only after a place word or a joined "in" ("التكية السليمانية" is the Sulaymaniyya Takiyya in Damascus)
  r(`(?<=(?:في|محافظ[ةه]|مدين[ةه]|من|الى)\\s)السليماني[ةه]|[وب]السليماني[ةه]|للسليماني[ةه]`, 'Sulaymaniyah'),
  r(`${AL_ONLY}فلوج[ةه]`, 'Fallujah'), r(`${AL}حيفا`, 'Haifa'), r(`${AL}تل\\s?ابيب`, 'Tel Aviv'), r(`${AL}نابلس`, 'Nablus'),
  r(`${AL}رفح`, 'Rafah'), r(`${AL}خان\\s+يونس`, 'Khan Younis'), r(`[وف]?[بل]?جنين`, 'Jenin'), r(`${AL}صيدا`, 'Sidon'),
  r(`${AL}بعلبك`, 'Baalbek'), r(`${AL}بنغازي`, 'Benghazi'), r(`${AL}مصرات[ةه]`, 'Misrata'), r(`${AL_ONLY}خرطوم`, 'Khartoum'),
  r(`${AL}ام\\s?درمان`, 'Omdurman'), r(`${AL_ONLY}فاشر`, 'El Fasher'), r(`${AL}دارفور`, 'Darfur'),
  r(`${AL}بور\\s?سودان`, 'Port Sudan'), r(`${AL_ONLY}دار\\s+البيضاء`, 'Casablanca'), r(`${AL_ONLY}رباط`, 'Rabat'),
  r(`${AL}مراكش`, 'Marrakech'), r(`${AL}نواكشوط`, 'Nouakchott'), r(`${AL}مقديشو`, 'Mogadishu'),
  r(`${AL}اديس\\s+ابابا`, 'Addis Ababa'), r(`${AL_ONLY}حديد[ةه]`, 'Hodeidah'), r(`${AL}عدن`, 'Aden'), r(`${AL}تعز`, 'Taiz'),
  r(`${AL_ONLY}شارق[ةه]`, 'Sharjah'), r(`${AL_ONLY}مدين[ةه]\\s+المنور[ةه]`, 'Medina'), r(`${AL_ONLY}بيت\\s+الابيض`, 'White House'),
  r(`${AL}فاتيكان`, 'Vatican'), r(`${AL}نيويورك`, 'New York'), r(`${AL}ديترويت`, 'Detroit'),
  r(`${AL}لوس\\s+انجلوس|${AL}لوس\\s+انجليس`, 'Los Angeles'), r(`${AL}شيكاغو`, 'Chicago'), r(`${AL}تورنتو|${AL}تورونتو`, 'Toronto'),
  r(`${AL}براغ`, 'Prague'), r(`${AL}مدريد`, 'Madrid'), r(`${AL}بروكسل`, 'Brussels'), r(`${AL}جنيف`, 'Geneva'),
  r(`${AL}فيينا`, 'Vienna'), r(`${AL}اثينا`, 'Athens'), r(`${AL}ستوكهولم`, 'Stockholm'), r(`${AL}كوبنهاغن|${AL}كوبنهاجن`, 'Copenhagen'),
  r(`${AL}وارسو`, 'Warsaw'), r(`${AL}بودابست`, 'Budapest'), r(`${AL}بوخارست`, 'Bucharest'), r(`${AL}مينسك`, 'Minsk'),
  r(`${AL}طوكيو`, 'Tokyo'), r(`${AL}نيودلهي|${AL}نيو\\s+دلهي`, 'New Delhi'), r(`${AL}اسلام\\s?اباد`, 'Islamabad'),
  r(`${AL}كراتشي`, 'Karachi'), r(`${AL}مومباي`, 'Mumbai'), r(`${AL}جاكرتا`, 'Jakarta'), r(`${AL}كوالالمبور`, 'Kuala Lumpur'),
  r(`${AL}بانكوك`, 'Bangkok'), r(`${AL}هانوي`, 'Hanoi'), r(`${AL}مانيلا`, 'Manila'), r(`${AL}سنغافور[ةه]`, 'Singapore'),
  r(`${AL}هونغ\\s?كونغ|${AL}هونج\\s?كونج`, 'Hong Kong'), r(`${AL}شنغهاي`, 'Shanghai'), r(`${AL}تايبيه`, 'Taipei'),
  r(`${AL}باكو`, 'Baku'), r(`${AL}يريفان`, 'Yerevan'), r(`${AL}تبليسي`, 'Tbilisi'),
  r(`${AL}جنوب\\s+السودان`, 'South Sudan'), r(`${AL_ONLY}سودان${PEOPLE}`, 'Sudan'), r(`${AL_ONLY}مغرب${PEOPLE}|${AL}مغربي(?:[ةه]|ون|ين)?`, 'Morocco'),
  r(`${AL_ONLY}جزائر${PEOPLE}`, 'Algeria'), r(`${AL}تونس${PEOPLE}`, 'Tunisia'), r(`${AL}ليبيا|${AL}ليبي(?:[ةه]|ون|ين)?`, 'Libya'),
  r(`${AL}موريتانيا|${AL}موريتاني(?:[ةه]|ون|ين)?`, 'Mauritania'), r(`${AL_ONLY}صومال${PEOPLE}`, 'Somalia'),
  r(`${AL}جيبوتي`, 'Djibouti'), r(`${AL}اثيوبيا|${AL}اثيوبي(?:[ةه]|ون|ين)?`, 'Ethiopia'), r(`${AL}اريتريا`, 'Eritrea'),
  r(`${AL}كينيا`, 'Kenya'), r(`${AL}نيجيريا`, 'Nigeria'), r(`${AL}تشاد`, 'Chadian'),
  r(`${AL}اسبانيا|${AL}اسباني(?:[ةه]|ون|ين)?`, 'Spain'), r(`${AL_ONLY}برتغال${PEOPLE}`, 'Portugal'),
  r(`${AL}انجلترا|${AL}انكلترا`, 'England'),
  r(`${AL}ايطاليا|${AL}ايطالي(?:[ةه]|ون|ين)?`, 'Italy'), r(`${AL_ONLY}يونان${PEOPLE}`, 'Greece'), r(`${AL}قبرص${PEOPLE}`, 'Cyprus'),
  r(`${AL}بلجيكا|${AL}بلجيكي(?:[ةه]|ون|ين)?`, 'Belgium'), r(`${AL}سويسرا|${AL}سويسري(?:[ةه]|ون|ين)?`, 'Switzerland'),
  r(`${AL_ONLY}نمسا|${AL}نمساوي(?:[ةه]|ون|ين)?`, 'Austria'), r(`${AL}بولندا|${AL}بولندي(?:[ةه]|ون|ين)?`, 'Poland'),
  r(`${AL_ONLY}مجر${PEOPLE}`, 'Hungary'), r(`${AL_ONLY}تشيك${PEOPLE}`, 'Czechia'), r(`${AL}رومانيا`, 'Romania'),
  r(`${AL}بلغاريا`, 'Bulgaria'), r(`${AL}صربيا|${AL}صربي(?:[ةه]|ون|ين)?`, 'Serbia'), r(`${AL}كرواتيا`, 'Croatia'),
  r(`${AL}البانيا`, 'Albania'), r(`${AL}مالطا`, 'Malta'), r(`${AL_ONLY}دنمارك${PEOPLE}`, 'Denmark'),
  r(`${AL_ONLY}نرويج${PEOPLE}`, 'Norway'), r(`${AL}فنلندا`, 'Finland'), r(`${AL}ايرلندا|${AL}ايرلندي(?:[ةه]|ون|ين)?`, 'Ireland'),
  r(`${AL}كندا|${AL}كندي(?:[ةه]|ون|ين)`, 'Canada'), r(`${AL_ONLY}مكسيك${PEOPLE}`, 'Mexico'), r(`${AL_ONLY}برازيل${PEOPLE}`, 'Brazil'),
  r(`${AL_ONLY}ارجنتين${PEOPLE}`, 'Argentina'), r(`${AL}فنزويلا|${AL}فنزويلي(?:[ةه]|ون|ين)?`, 'Venezuela'),
  r(`${AL}كولومبيا`, 'Colombia'), r(`${AL}تشيلي`, 'Chile'), r(`${AL}استراليا|${AL}استرالي(?:[ةه]|ون|ين)?`, 'Australia'),
  r(`${AL}كوريا\\s+الشمالي[ةه]`, 'North Korea'), r(`${AL}كوريا\\s+الجنوبي[ةه]`, 'South Korea'), r(`${AL}تايوان`, 'Taiwan'),
  r(`${AL}ماليزيا`, 'Malaysia'), r(`${AL_ONLY}فلبين`, 'Philippines'), r(`${AL}فيتنام`, 'Vietnam'), r(`${AL}تايلاند`, 'Thailand'),
  r(`${AL}بنغلاديش`, 'Bangladesh'), r(`${AL}ميانمار`, 'Myanmar'), r(`${AL}سريلانكا`, 'Sri Lanka'),
  r(`${AL}اذربيجان`, 'Azerbaijan'), r(`${AL}ارمينيا`, 'Armenia'), r(`${AL}اوزبكستان`, 'Uzbekistan'),
  r(`${AL}قيرغيزستان|${AL}قرغيزستان`, 'Kyrgyzstan'), r(`${AL}طاجيكستان`, 'Tajikistan'), r(`${AL}تركمانستان`, 'Turkmenistan'),
  r(`${AL}منغوليا`, 'Mongolia'),
  // Nov 6, 2026, 8:44 PM QA: Syria TV's "Paraguay's Senate impeaches President Peña" was pinned in Damascus because the
  // Latin American, African and other countries below had no Arabic name here. Left out as also everyday words: "كوبا"
  // (Cuba, also a cup), "مالي" (Mali, also financial), "اكرا" (Accra), "دكا" (Dhaka), "سيول", "روما", "جورجيا"
  r(`${AL}باراغواي|${AL}باراجواي`, 'Paraguay'), r(`${AL}اوروغواي|${AL}اوروجواي`, 'Uruguay'), r(`${AL}بوليفيا`, 'Bolivia'),
  r(`${AL_ONLY}اكوادور`, 'Ecuador'), r(`${AL}بنما`, 'Panama'), r(`${AL}غواتيمالا|${AL}جواتيمالا`, 'Guatemala'),
  r(`${AL}هندوراس`, 'Honduras'), r(`${AL}نيكاراغوا|${AL}نيكاراجوا`, 'Nicaragua'), r(`${AL}كوستاريكا`, 'Costa Rica'),
  r(`${AL_ONLY}سلفادور`, 'El Salvador'), r(`${AL}هايتي`, 'Haiti'), r(`${AL}دومينيكان`, 'Dominican Republic'),
  r(`${AL}غانا`, 'Ghana'), r(`${AL_ONLY}سنغال`, 'Senegal'), r(`${AL}اوغندا|${AL}اوجندا`, 'Uganda'), r(`${AL}تنزانيا`, 'Tanzania'),
  r(`${AL}جنوب\\s+افريقيا`, 'South Africa'), r(`${AL}زيمبابوي`, 'Zimbabwe'), r(`${AL}انغولا|${AL}انجولا`, 'Angola'),
  r(`${AL_ONLY}نيجر`, 'Niger'), r(`${AL_ONLY}كاميرون`, 'Cameroon'), r(`${AL}رواندا`, 'Rwanda'), r(`${AL}موزمبيق`, 'Mozambique'),
  r(`${AL}زامبيا`, 'Zambia'), r(`${AL}مدغشقر`, 'Madagascar'), r(`${AL}نيبال`, 'Nepal'), r(`${AL}كمبوديا`, 'Cambodia'),
  r(`${AL}ايسلندا`, 'Iceland'), r(`${AL}لاتفيا`, 'Latvia'), r(`${AL}ليتوانيا`, 'Lithuania'), r(`${AL}بيلاروس(?:يا)?`, 'Belarus'),
  r(`${AL}سلوفاكيا`, 'Slovakia'), r(`${AL}سلوفينيا`, 'Slovenia'), r(`${AL}بوسن[ةه]`, 'Bosnia'), r(`${AL}مولدوفا`, 'Moldova'),
  r(`${AL}نيوزيلند[ا]?`, 'New Zealand'), r(`${AL}لوكسمبورغ`, 'Luxembourg'),
  r(`${AL}ليما`, 'Lima'), r(`${AL}بوينس\\s+ايرس|${AL}بيونس\\s+ايرس`, 'Buenos Aires'), r(`${AL}بوغوتا|${AL}بوجوتا`, 'Bogota'),
  r(`${AL}هافانا`, 'Havana'), r(`${AL}برازيليا`, 'Brasilia'), r(`${AL}مونتفيديو`, 'Montevideo'), r(`${AL}كاراكاس`, 'Caracas'),
  r(`${AL}اسونسيون`, 'Asuncion'), r(`${AL}كيتو`, 'Quito'), r(`${AL}مكسيكو\\s+سيتي`, 'Mexico City'),
  r(`${AL}ساو\\s+باولو`, 'Sao Paulo'), r(`${AL}بريتوريا`, 'Pretoria'), r(`${AL}نيروبي`, 'Nairobi'), r(`${AL}كمبالا`, 'Kampala'),
  r(`${AL}كينشاسا`, 'Kinshasa'), r(`${AL}كانبيرا`, 'Canberra'), r(`${AL}اوتاوا`, 'Ottawa'), r(`${AL}لشبونة`, 'Lisbon'),
  r(`${AL}هلسنكي`, 'Helsinki'), r(`${AL}كاتماندو`, 'Kathmandu'),
  // Dec 8, 2026 map sweep: the Arab world's other cities, read as their country or not at all until now (Riyadh, Jeddah,
  // Alexandria, Hebron, Bethlehem...). Not the words among them: "صور" (Tyre; pictures), "العين" (Al Ain; the eye),
  // "العيون" (Laayoune; eyes), "الأبيض" (El Obeid; white), "الجنينة" (El Geneina; the garden), "العمارة" (Amarah; the
  // building), "الزاوية" (Zawiya; the corner), "فاس" (Fez; an axe, فأس, once its hamza is gone), "مصر الجديدة" (Heliopolis;
  // "the new Egypt"); Tripoli, Tunis and Algiers are also Lebanon's city and two countries' names; "الشيخ زايد" and "6 أكتوبر"
  // only as the cities ("مدينة الشيخ زايد"), being a ruler and a date; Jeddah only where it can't be a grandmother ("في جدة"),
  // and after "in", "from" or "city" the names that are also words: Marib (مآرب, aims), Sirte (سرت, it spread), Sabha (سبّها),
  // Ramadi (grey), Nasiriyah (Nasserism), Diwaniyah (a Kuwaiti gathering); Muscat not in "مسقط رأس" (birthplace); not Sousse
  // (a weevil), nor Nabatieh after "Nabataean" words.
  r(`${AL_ONLY}اسكندري[ةه]`, 'Alexandria'), r(`${AL_ONLY}جيز[ةه]`, 'Giza'), r(`${AL_ONLY}سويس`, 'Suez'), r(`${AL}بور\\s?سعيد`, 'Port Said'),
  r(`${AL_ONLY}اسماعيلي[ةه]`, 'Ismailia'), r(`${AL_ONLY}اقصر`, 'Luxor'), r(`${AL}اسوان`, 'Aswan'), r(`${AL}سيناء|${AL}سينا`, 'Sinai'),
  r(`${AL_ONLY}عريش`, 'El Arish'), r(`${AL_ONLY}غردق[ةه]`, 'Hurghada'), r(`${AL}شرم\\s+الشيخ`, 'Sharm El Sheikh'),
  r(`${AL_ONLY}منصور[ةه]`, 'Mansoura'), r(`${AL}طنطا`, 'Tanta'), r(`${AL_ONLY}زقازيق`, 'Zagazig'), r(`${AL}اسيوط`, 'Asyut'),
  r(`${AL_ONLY}منيا`, 'Minya'), r(`${AL}سوهاج`, 'Sohag'), r(`${AL}قنا`, 'Qena'), r(`${AL_ONLY}فيوم`, 'Fayoum'), r(`${AL}بني\\s+سويف`, 'Beni Suef'),
  r(`${AL}دمنهور`, 'Damanhur'), r(`${AL}دمياط`, 'Damietta'), r(`${AL}(?:مرسى\\s+)?مطروح`, 'Marsa Matruh'), r(`${AL_ONLY}علمين`, 'El Alamein'),
  r(`${AL}كفر\\s+الشيخ`, 'Kafr El Sheikh'), r(`${AL}بنها`, 'Banha'), r(`${AL_ONLY}عاصم[ةه]\\s+(?:ال)?اداري[ةه]`, 'New Administrative Capital'),
  r(`${AL}حلوان`, 'Helwan'), r(`${AL}امباب[ةه]`, 'Imbaba'), r(`${AL}مدين[ةه]\\s+نصر`, 'Nasr City'), r(`${AL}شبرا\\s+(?:ال)?خيم[ةه]`, 'Shubra El Kheima'),
  r(`${AL_ONLY}محل[ةه]\\s+(?:ال)?كبرى`, 'El Mahalla El Kubra'), r(`${AL}شبين\\s+(?:ال)?كوم`, 'Shibin El Kom'), r(`${AL}ادفو`, 'Edfu'),
  r(`${AL}اسنا`, 'Esna'), r(`${AL}قليوب`, 'Qalyub'), r(`${AL}دسوق`, 'Desouk'), r(`${AL}ميت\\s+غمر`, 'Mit Ghamr'), r(`${AL}بلبيس`, 'Belbis'),
  r(`${AL}منوف`, 'Menouf'), r(`${AL}مدين[ةه]\\s+الشيخ\\s+زايد`, 'Sheikh Zayed City'), r(`${AL}مدين[ةه]\\s+(?:6|السادس\\s+من)\\s+اكتوبر`, '6th of October City'),
  r(`${AL}سيو[ة]`, 'Siwa'), r(`${AL}مرسى\\s+علم`, 'Marsa Alam'),
  r(`${AL_ONLY}رياض`, 'Riyadh'), r(`(?<=(?:في|من|الى|حتى|محافظ[ةه]|ميناء|مطار|محادثات|منبر|مدين[ةه]|اتفاق)\\s)جد[ةه]|بجد[ةه]`, 'Jeddah'),
  r(`${AL_ONLY}دمام`, 'Dammam'), r(`${AL}ابها`, 'Abha'), r(`${AL}تبوك`, 'Tabuk'), r(`${AL}نيوم`, 'Neom'), r(`${AL_ONLY}طائف`, 'Taif'),
  r(`${AL}جازان|${AL}جيزان`, 'Jazan'), r(`${AL}نجران`, 'Najran'), r(`${AL}مسقط(?!\\s+راس)`, 'Muscat'), r(`${AL}صلال[ةه]`, 'Salalah'),
  r(`${AL}عجمان`, 'Ajman'), r(`${AL}راس\\s+الخيم[ةه]`, 'Ras Al Khaimah'), r(`${AL_ONLY}فجير[ةه]`, 'Fujairah'),
  r(`${AL}وهران`, 'Oran'), r(`${AL}عناب[ةه]`, 'Annaba'), r(`${AL}تلمسان`, 'Tlemcen'), r(`${AL}سطيف`, 'Setif'), r(`${AL}بجاي[ةه]`, 'Bejaia'),
  r(`${AL}ورقل[ةه]`, 'Ouargla'), r(`${AL}تمنراست`, 'Tamanrasset'), r(`${AL}صفاقس`, 'Sfax'),
  r(`${AL_ONLY}قيروان`, 'Kairouan'), r(`${AL}بنزرت`, 'Bizerte'), r(`${AL}قابس`, 'Gabes'), r(`${AL}قفص[ة]`, 'Gafsa'),
  r(`${AL}طنج[ةه]`, 'Tangier'), r(`${AL}اكادير|${AL}اغادير`, 'Agadir'), r(`${AL}مكناس`, 'Meknes'), r(`${AL}وجد[ة]`, 'Oujda'),
  r(`${AL}تطوان`, 'Tetouan'), r(`(?<=(?:في|من|الى|مدين[ةه])\\s)سرت|بسرت`, 'Sirte'), r(`(?<=(?:في|من|الى|مدين[ةه])\\s)سبها|بسبها`, 'Sabha'), r(`${AL}درن[ة]`, 'Derna'), r(`${AL}طبرق`, 'Tobruk'),
  r(`${AL}غريان`, 'Gharyan'),
  r(`(?<!ابراهيم\\s)${AL_ONLY}خليل`, 'Hebron'), r(`${AL}بيت\\s+لحم`, 'Bethlehem West Bank'), r(`${AL}طولكرم`, 'Tulkarm'), r(`${AL}قلقيلي[ةه]`, 'Qalqilya'),
  r(`${AL}اريحا`, 'Jericho West Bank'), r(`${AL}دير\\s+البلح`, 'Deir al-Balah'), r(`${AL}بيت\\s+لاهيا`, 'Beit Lahia'), r(`${AL}جباليا`, 'Jabalia'),
  r(`${AL_ONLY}نصيرات`, 'Nuseirat'), r(`${AL}سلفيت`, 'Salfit'), r(`${AL}طوباس`, 'Tubas'),
  r(`(?<!(?:الحضار[ةه]|المملك[ةه]|الكتاب[ةه]|اللغ[ةه]|المدين[ةه]|الاثار|النقوش|الدول[ةه]|الانباط)\\s)${AL_ONLY}نبطي[ةه]`, 'Nabatieh'), r(`${AL}بنت\\s+جبيل`, 'Bint Jbeil'), r(`${AL}مرجعيون`, 'Marjayoun'),
  r(`${AL_ONLY}ضاحي[ةه]\\s+(?:ال)?جنوبي[ةه]`, 'Dahieh'), r(`${AL}جوني[ةه]`, 'Jounieh'), r(`${AL}زحل[ة]`, 'Zahle'),
  r(`(?<=(?:في|من|مدين[ةه]|قضاء)\\s)الرمادي|بالرمادي`, 'Ramadi'), r(`${AL}تكريت`, 'Tikrit'), r(`${AL}سامراء`, 'Samarra'), r(`${AL}دهوك`, 'Duhok'),
  r(`(?<=(?:في|من|مدين[ةه])\\s)الناصري[ةه]|بالناصري[ةه]`, 'Nasiriyah'), r(`${AL_ONLY}كوت`, 'Al-Kut'), r(`(?<=(?:في|من|مدين[ةه]|محافظ[ةه])\\s)الديواني[ةه]|بالديواني[ةه]`, 'Diwaniyah'),
  r(`${AL}ذ[يى]\\s+قار`, 'Dhi Qar'), r(`${AL}ميسان`, 'Maysan'), r(`${AL}ديالى`, 'Diyala'), r(`${AL_ONLY}[أا]نبار`, 'Al Anbar'),
  r(`(?<=محافظ[ةه]\\s)(?:ال)?مثنى`, 'Al Muthanna'), r(`(?<=محافظ[ةه]\\s)واسط`, 'Wasit'),
  r(`(?<=(?:في|من|الى|مدين[ةه]|محافظ[ةه]|جبه[ةه]|جبهات)\\s)مارب|بمارب`, 'Marib'), r(`${AL_ONLY}مكلا`, 'Mukalla'), r(`${AL}حضرموت`, 'Hadramaut'), r(`${AL}صعد[ة]`, 'Saada'),
  r(`${AL}كسلا`, 'Kassala'), r(`${AL}ود\\s+مدني`, 'Wad Madani'), r(`${AL}نيالا`, 'Nyala'), r(`${AL}كادقلي`, 'Kadugli'),
  r(`${AL_ONLY}قضارف`, 'Gedaref'), r(`${AL}عطبر[ةه]`, 'Atbara'), r(`${AL}سنار`, 'Sennar'), r(`${AL}كردفان`, 'Kordofan'),
] as Rule[]).map(([pattern, as]): Rule => [new RegExp(arabicPlain(pattern.source), pattern.flags), as])

/** Arabic text without its vowel marks, hamzas (أ إ آ are ا) and tatweel, for the rules above to read */
export function arabicPlain(text: string): string {
  return text.normalize('NFD').replace(/[ً-ٰٟـ]/g, '').normalize('NFC')
}

/**
 * Russian (Nov 6, 2026; Kyrgyzstan's Russian-language press): Kyrgyzstan's places and its neighbours, with the endings
 * Russian declines names in ("в Бишкеке", "из России", "Кыргызстана"), and the adjectives of its provinces ("в Ошской
 * области"). Their stories are mostly Kyrgyzstan's own, so the rest stay at home.
 */
/**
 * Russian words that name a country but not where the story is, blanked out before the places are read (Dec 16, 2026,
 * evening; Devon, 5:26 PM: "Yes", to fixing the wording behind the wrong pins of the Russian and Bengali names that went
 * live at 2:44 PM). The 5 wrong of the 40 new pins read by hand were these:
 *   - the attacker: after a strike, the words up to its target ("удар Израиля по посту ООН на юге Сирии": the post, in
 *     Syria) or, with no target, the name right after it ("погибших при ударе Израиля"); the one that strikes ("Израиль
 *     нанес удары по Ливану"); and a country's military ("Военные Израиля по ошибке обстреляли позиции ООН в Сирии",
 *     "ВМС Великобритании", "Армии обороны Израиля");
 *   - who receives condolences ("Лапид выразил соболезнования Непалу");
 *   - the other side of relations, talks, a deal, trade or a meeting ("отношения ЕС с Израилем", "переговорах с США");
 *   - where someone came back from ("Журналист Акинченко вернулся из США домой").
 * The target ("удар по Киеву", "атака на Израиль") and where something happened ("в Сирии", "В Белгороде обстреляли
 * автобус") stay.
 */
const RU_STRIKE = '(?:[Аа]виау|[Уу])дар(?:а|у|ом|е|ы|ов|ам|ами|ах)?|[Аа]так(?:а|и|у|ой|ою|е|ам|ами|ах)?'
  + '|[Нн]ападени(?:е|я|ю|ем|и|й|ям|ями|ях)|[Вв]торжени(?:е|я|ю|ем|и|й|ям|ями|ях)'
/** The verbs of striking, as their stems: "нанес удар", "атаковали", "обстреляли", "бомбят" */
const RU_STRIKES = '(?:нан[её]с|нанесл|нанос|атаковал|атакует|атакуют|ударил|обстрелял|обстреливает|обстреливают|бомбил|бомбит|бомбят)'
const RU_NAME = '\\p{Lu}[\\p{L}\\p{M}-]*'
const RU_NAMES = `${RU_NAME}(?:\\s+${RU_NAME})?`
const RU_NOT_WHERE: Rule[] = [
  // the attacker, between a strike and its target ("удар Израиля по", "удары ВВС Израиля и США по"); not across where it
  // happened ("удар в Сирии по")
  [new RegExp(`(${B}(?:${RU_STRIKE})${E})((?:\\s+(?!(?:по|на|в|во|у|под|из|около|возле|близ)${E})\\S+){1,4}?)(?=\\s+(?:по|на)${E})`, 'gu'), '$1 …'],
  // ...right after a strike with no target ("при ударе Израиля")
  [new RegExp(`(${B}(?:${RU_STRIKE})\\s+)${RU_NAME}`, 'gu'), '$1…'],
  // ...the one that strikes, unless it is where ("Израиль нанес удары по Ливану"; not "В Белгороде обстреляли автобус")
  [new RegExp(`(?<!(?:^|\\s)(?:[Вв]о?|[Нн]а|[Пп]од|[Пп]о|[Ии]з|[Уу])\\s)${B}${RU_NAME}(?=\\s+${RU_STRIKES}\\p{L}*${E})`, 'gu'), '…'],
  // ...and a country's military when it strikes ("Военные Израиля по ошибке обстреляли позиции ООН в Сирии"); not otherwise
  // ("Боец ВС РФ рассказал, как родные встретили новость о его возвращении" is a soldier back home in Russia)
  [new RegExp(`(${B}(?:[Вв]оенн(?:ые|ых|ым|ыми)|[Аа]рми(?:я|и|ю|ей|ею)(?:\\s+обороны)?|[Вв]ойск(?:а|ам|ами|ах)?|ВВС|ВМС|ВКС|ВС|[Вв]ооруж[её]нн(?:ые|ых|ым|ыми)\\s+сил(?:ы|ам|ами|ах)?)\\s+)${RU_NAME}(?=(?:\\s+[^\\s,.;:!?]+){0,3}?\\s+${RU_STRIKES}\\p{L}*${E})`, 'gu'), '$1…'],
  // who receives condolences, up to four words ("соболезнования Непалу", "соболезнования народу и правительству Непала")
  [new RegExp(`(${B}[Сс]оболезновани(?:е|я|ю|ем|и|й|ям|ями|ях))((?:\\s+(?!(?:в|во|на|из|по|с|со|после|за|от|к|ко|для)${E})[^\\s,.;:!?«»"()]+){1,4})`, 'gu'), '$1 …'],
  // the other side of relations, talks, a deal, trade or a meeting ("отношения ЕС с Израилем", "переговорах с США")
  [new RegExp(`(${B}(?:[Оо]тношени|[Пп]ереговор|[Сс]отрудничеств|[Дд]иалог|[Сс]оглашени|[Сс]делк|[Тт]орговл)\\p{L}*(?:\\s+(?!(?:в|во|на|из|по)${E})[^\\s,.;:!?]+){0,3}?\\s+со?\\s+)${RU_NAMES}`, 'gu'), '$1…'],
  [new RegExp(`(${B}[Вв]стреч(?:а|и|у|ей|е|ах|ами)\\s+со?\\s+)${RU_NAMES}`, 'gu'), '$1…'],
  // where someone came back or arrived from ("вернулся из США домой", "вернулся домой из Катара")
  [new RegExp(`(${B}(?:[Вв]ернул|[Вв]озвращ|[Вв]ернёт|[Вв]ернет|[Пп]рибыл|[Пп]риехал|[Пп]рилетел|[Пп]рилетит|[Пп]риедет|[Пп]рибудет)\\p{L}*\\s+(?:\\p{Ll}+\\s+)?из\\s+)${RU_NAMES}`, 'gu'), '$1…'],
]
const RUSSIAN: Rule[] = [
  ...RU_NOT_WHERE,
  // Dec 28, 2026: Kommersant's "Иран ... разлив нефти в Ормузском проливе" sat at Tehran, not the strait
  r('(?:х)?ормуз(?:ск(?:ий|ого|ом|ому|им|ие|их)\\s+пролив(?:а|е|у|ом)?|(?:а|е|у|ом)?)', 'Strait of Hormuz'),
  r('кыргызстан(?:а|е|у|ом)?|киргизи(?:я|и|ю|ей)|кыргызск\\p{L}*|кыргызстанц\\p{L}*', 'Kyrgyzstan'),
  r('бишкек(?:а|е|у|ом)?|бишкекск\\p{L}*', 'Bishkek'), r('ош(?:а|е|у|ом)?|ошск\\p{L}*', 'Osh'),
  r('джалал-абад(?:а|е|у|ом)?|джалал-абадск\\p{L}*', 'Jalal-Abad'), r('каракол(?:а|е|у|ом)?', 'Karakol'),
  r('иссык-кул(?:ь|я|е|ю|ем)|иссык-кульск\\p{L}*', 'Issyk-Kul'), r('нарын(?:а|е|у|ом)?|нарынск\\p{L}*', 'Naryn'),
  r('баткен(?:а|е|у|ом)?|баткенск\\p{L}*', 'Batken'), r('токмок(?:а|е|у|ом)?', 'Tokmok'),
  r('росси(?:я|и|ю|ей)|российск\\p{L}*', 'Russia'), cs('РФ', 'Russia'), r('москв(?:а|ы|е|у|ой)', 'Moscow'),
  r('казахстан(?:а|е|у|ом)?|казахстанск\\p{L}*', 'Kazakhstan'), r('астан(?:а|ы|е|у|ой)', 'Astana'), r('алмат(?:ы|е)', 'Almaty'),
  r('узбекистан(?:а|е|у|ом)?', 'Uzbekistan'), r('ташкент(?:а|е|у|ом)?', 'Tashkent'),
  r('таджикистан(?:а|е|у|ом)?', 'Tajikistan'), r('душанбе', 'Dushanbe'), r('туркменистан(?:а|е|у|ом)?', 'Turkmenistan'),
  r('кита(?:й|я|е|ю|ем)', 'China'), r('пекин(?:а|е|у|ом)?', 'Beijing'), cs('США', 'United States'),
  r('вашингтон(?:а|е|у|ом)?', 'Washington'), r('украин(?:а|ы|е|у|ой)', 'Ukraine'), r('киев(?:а|е|у|ом)?', 'Kyiv'),
  r('беларус(?:ь|и|ью)', 'Belarus'), r('минск(?:а|е|у|ом)?', 'Minsk'), r('турци(?:я|и|ю|ей)', 'Turkey'),
  r('иран(?:а|е|у|ом)?', 'Iran'), r('афганистан(?:а|е|у|ом)?', 'Afghanistan'), r('германи(?:я|и|ю|ей)', 'Germany'),
  r('франци(?:я|и|ю|ей)', 'France'), r('великобритани(?:я|и|ю|ей)', 'United Kingdom'), r('япони(?:я|и|ю|ей)', 'Japan'),
  r('инди(?:я|и|ю|ей)', 'India'), r('монголи(?:я|и|ю|ей)', 'Mongolia'), r('сальвадор(?:а|е|у|ом)?', 'El Salvador'),
  // Dec 24, 2026: a country's adjective names it as in English ("Polish president", "Turkish court"): TASS's "Польский президент
  // просит вернуть пуговицу" sat at Moscow. Left out as in English: American, British and English (the language).
  r('польск\\p{L}*', 'Poland'), r('украинск\\p{L}*', 'Ukraine'), r('белорусск\\p{L}*', 'Belarus'), r('литовск\\p{L}*', 'Lithuania'),
  r('латвийск\\p{L}*', 'Latvia'), r('эстонск\\p{L}*', 'Estonia'), r('финск\\p{L}*', 'Finland'), r('шведск\\p{L}*', 'Sweden'),
  r('норвежск\\p{L}*', 'Norway'), r('датск\\p{L}*', 'Denmark'), r('венгерск\\p{L}*', 'Hungary'), r('румынск\\p{L}*', 'Romania'),
  r('молдавск\\p{L}*', 'Moldova'), r('болгарск\\p{L}*', 'Bulgaria'), r('сербск\\p{L}*', 'Serbia'), r('грузинск\\p{L}*', 'Republic of Georgia'),
  r('армянск\\p{L}*', 'Armenia'), r('азербайджанск\\p{L}*', 'Azerbaijan'), r('турецк\\p{L}*', 'Turkey'), r('израильск\\p{L}*', 'Israel'),
  r('иранск\\p{L}*', 'Iran'), r('иракск\\p{L}*', 'Iraq'), r('сирийск\\p{L}*', 'Syria'), r('афганск\\p{L}*', 'Afghanistan'),
  r('японск\\p{L}*', 'Japan'), r('немецк\\p{L}*', 'Germany'), r('французск\\p{L}*', 'France'),
  r('итальянск\\p{L}*', 'Italy'), r('испанск\\p{L}*', 'Spain'), r('греческ\\p{L}*', 'Greece'), r('чешск\\p{L}*', 'Czech Republic'),
  r('словацк\\p{L}*', 'Slovakia'), r('китайск\\p{L}*', 'China'),
  // Dec 8, 2026 map sweep: Russia's regions and towns, and Ukraine's, Kazakhstan's and Belarus's in Russian, in their cases
  // ("в Белгороде", "Белгородской области", "в Нижнем Новгороде", "Ростова-на-Дону"). Before, the map found 1 of Russia's 100
  // biggest places written in Russian (Moscow): "Пожар в Белгороде и Курске" named no place. As written, with their capital,
  // since many are also words or names in lower case ("курган", a mound; "орёл", an eagle; "изюм", raisins). Left out: Vladimir
  // (Putin's first name), Korolyov, Pushkin, Chekhov and Zhukovsky (people), Shakhty (mines), Armavir (Armenia's too), Rovno
  // ("ровно", exactly), Chita. Dnipro only after "в", "из" or "город" ("на Днепре" is the river), Mykolaiv and Lviv only where
  // no surname can be (Nikolaev, Lvova-Belova), Engels not after Friedrich. A region's adjective alone counts for the border
  // regions only ("белгородские власти"), Moscow's and Saint Petersburg's street and station names being others'
  // ("Курский вокзал" aside); the others with "область" or "край".
  cs('Московск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Moscow Oblast'), cs('Ленинградск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Saint Petersburg'),
  cs('Свердловск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Sverdlovsk Oblast'), cs('Ростовск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Rostov Oblast'),
  cs('Тюменск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Tyumen Oblast'), cs('Челябинск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Chelyabinsk Oblast'),
  cs('Самарск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Samara Oblast'), cs('Нижегородск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Nizhny Novgorod Oblast'),
  cs('Новосибирск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Novosibirsk Oblast'), cs('Кемеровск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Kemerovo Oblast'),
  cs('Волгоградск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Volgograd Oblast'), cs('Саратовск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Saratov Oblast'),
  cs('Иркутск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Irkutsk Oblast'), cs('Воронежск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Voronezh Oblast'),
  cs('Оренбургск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Orenburg Oblast'), cs('Омск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Omsk Oblast'),
  cs('Запорожск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Zaporizhzhia'), cs('Белгородск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Belgorod Oblast'),
  cs('Тульск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Tula'), cs('Владимирск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Vladimir Oblast'),
  cs('Пензенск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Penza Oblast'), cs('Тверск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Tver Oblast'),
  cs('Ярославск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Yaroslavl Oblast'), cs('Ульяновск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Ulyanovsk Oblast'),
  cs('Вологодск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Vologda Oblast'), cs('Брянск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Bryansk Oblast'),
  cs('Кировск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Kirov Oblast'), cs('Липецк(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Lipetsk Oblast'),
  cs('Курск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Kursk Oblast'), cs('Рязанск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Ryazan Oblast'),
  cs('Томск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Tomsk Oblast'), cs('Калужск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Kaluga Oblast'),
  cs('Калининградск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Kaliningrad Oblast'),
  cs('Архангельск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Arkhangelsk Oblast'), cs('Тамбовск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Tambov Oblast'),
  cs('Астраханск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Astrakhan Oblast'), cs('Ивановск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Ivanovo Oblast'),
  cs('Смоленск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Smolensk Oblast'), cs('Амурск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Blagoveshchensk'),
  cs('Курганск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Kurgan Oblast'), cs('Орловск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Oryol Oblast'),
  cs('Мурманск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Murmansk Oblast'), cs('Псковск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Pskov Oblast'),
  cs('Новгородск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Novgorod Oblast'), cs('Костромск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Kostroma Oblast'),
  cs('Сахалинск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Sakhalin Oblast'), cs('Магаданск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Magadan Oblast'),
  cs('Пермск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Perm Krai'), cs('Донецк(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Donetsk'),
  cs('Луганск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Luhansk'), cs('Харьковск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Kharkiv'),
  cs('Херсонск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Kherson'), cs('Днепропетровск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Dnipro'),
  cs('Николаевск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Mykolaiv'), cs('Одесск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Odesa'),
  cs('Сумск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Sumy'), cs('Черниговск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Chernihiv'),
  cs('Киевск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Kyiv'), cs('Полтавск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Poltava'),
  cs('Львовск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Lviv'), cs('Винницк(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Vinnytsia'),
  cs('Житомирск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Zhytomyr'), cs('Карагандинск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Karaganda'),
  cs('Мангистауск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Aktau'), cs('Атырауск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Atyrau'),
  cs('Актюбинск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Aktobe'), cs('Павлодарск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Pavlodar'),
  cs('Костанайск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Kostanay'), cs('Кызылординск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Kyzylorda'),
  cs('Жамбылск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Taraz'), cs('Туркестанск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Turkistan'),
  cs('Алматинск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Almaty'), cs('Гомельск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Gomel'),
  cs('Гродненск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Grodno'), cs('Витебск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Vitebsk'),
  cs('Могилевск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Mogilev'), cs('Минск(?:ая|ой|ую|ою)\\s+област(?:ь|и|ью)', 'Minsk'),
  cs('Краснодарск(?:ий|ого|ому|им|ом)\\s+кра(?:й|я|ю|ем|е)', 'Krasnodar Krai'),
  cs('Ставропольск(?:ий|ого|ому|им|ом)\\s+кра(?:й|я|ю|ем|е)', 'Stavropol Krai'),
  cs('Красноярск(?:ий|ого|ому|им|ом)\\s+кра(?:й|я|ю|ем|е)', 'Krasnoyarsk Krai'), cs('Пермск(?:ий|ого|ому|им|ом)\\s+кра(?:й|я|ю|ем|е)', 'Perm Krai'),
  cs('Алтайск(?:ий|ого|ому|им|ом)\\s+кра(?:й|я|ю|ем|е)', 'Barnaul'), cs('Приморск(?:ий|ого|ому|им|ом)\\s+кра(?:й|я|ю|ем|е)', 'Primorsky Krai'),
  cs('Хабаровск(?:ий|ого|ому|им|ом)\\s+кра(?:й|я|ю|ем|е)', 'Khabarovsk Krai'),
  cs('Забайкальск(?:ий|ого|ому|им|ом)\\s+кра(?:й|я|ю|ем|е)', 'Zabaykalsky Krai'),
  cs('Камчатск(?:ий|ого|ому|им|ом)\\s+кра(?:й|я|ю|ем|е)', 'Kamchatka Krai'), r('подмосковь(?:е|я|ю|ем)|подмосковн\\p{L}*', 'Moscow Oblast'),
  cs('Кубан(?:ь|и|ью)', 'Krasnodar Krai'), cs('Приморь(?:е|я|ю|ем)', 'Primorsky Krai'), cs('Забайкаль(?:е|я|ю|ем)', 'Zabaykalsky Krai'),
  cs('Камчатк(?:а|и|е|у|ой)', 'Kamchatka Krai'), cs('Кузбасс(?:а|е|у|ом)?', 'Kemerovo Oblast'),
  cs('Ямал(?:а|е|у|ом)?|ЯНАО', 'Yamalo-Nenets Autonomous Okrug'), cs('Югр(?:а|ы|е|у|ой)|ХМАО', 'Khanty-Mansi Autonomous Okrug'),
  cs('Чукотк(?:а|и|е|у|ой)', 'Chukotka Autonomous Okrug'), cs('Башкортостан(?:а|е|у|ом|ем)?', 'Bashkortostan'),
  cs('Татарстан(?:а|е|у|ом|ем)?', 'Tatarstan'), cs('Дагестан(?:а|е|у|ом|ем)?', 'Dagestan'), cs('Ингушети(?:я|и|ю|ей)', 'Ingushetia'),
  cs('Хакаси(?:я|и|ю|ей)', 'Khakassia'), cs('Адыге(?:я|и|е|ю|ей|ею)', 'Adygea'), cs('Калмыки(?:я|и|ю|ей)', 'Kalmykia'),
  cs('Мордови(?:я|и|ю|ей)', 'Mordovia'), cs('Буряти(?:я|и|ю|ей)', 'Buryatia'), cs('Карели(?:я|и|ю|ей)', 'Karelia'),
  cs('Кабардино-Балкари(?:я|и|ю|ей)', 'Kabardino-Balkaria'), cs('Чечн(?:я|и|е|ю|ей|ею)', 'Chechnya'), cs('Удмурти(?:я|и|ю|ей)', 'Izhevsk'),
  cs('Чуваши(?:я|и|ю|ей)', 'Cheboksary'), cs('Якути(?:я|и|ю|ей)', 'Yakutsk'), cs('Карачаево-Черкеси(?:я|и|ю|ей)', 'Cherkessk'),
  cs('Тыв(?:а|ы|и|е|у|ой|ою)', 'Kyzyl'), cs('Тув(?:а|ы|и|е|у|ой|ою)', 'Kyzyl'), cs('Башкири(?:я|и|ю|ей)', 'Bashkortostan'),
  cs('Северн(?:ая|ой|ую)\\s+Осети(?:я|и|ю|ей)', 'North Ossetia'), cs('Чеченск(?:ая|ой|ую)\\s+Республик(?:а|и|е|у|ой)', 'Chechnya'),
  cs('Марий\\s+Эл', 'Yoshkar-Ola'), cs('Республик(?:а|и|е|у|ой)\\s+Коми|Коми', 'Syktyvkar'),
  cs('Крым(?:а|у|ом|е)?|[Кк]рымск(?:ий|ая|ое|ие|ого|ой|ому|ую|им|ом|их|ими|ым|ыми|ых|ую)', 'Crimea'), cs('ДНР', 'Donetsk'), cs('ЛНР', 'Luhansk'),
  r('белгородск(?:ий|ая|ое|ие|ого|ой|ому|ую|им|ом|их|ими|ым|ыми|ых|ую)', 'Belgorod Oblast'),
  r('курск(?:ий|ая|ое|ие|ого|ой|ому|ую|им|ом|их|ими|ым|ыми|ых|ую)', 'Kursk Oblast'),
  r('брянск(?:ий|ая|ое|ие|ого|ой|ому|ую|им|ом|их|ими|ым|ыми|ых|ую)', 'Bryansk Oblast'),
  cs('Нижн(?:ий|ого|ом|ому|им|ем|его|ему)\\s+Новгород(?:а|е|у|ом|ем)?', 'Nizhny Novgorod'),
  cs('Велик(?:ий|ого|ом|ому|им|ем|его|ему)\\s+Новгород(?:а|е|у|ом|ем)?', 'Veliky Novgorod'), cs('Ростов(?:а|е|у|ом|ем)?-на-Дону', 'Rostov-on-Don'),
  cs('Комсомольск(?:а|е|у|ом|ем)?-на-Амуре', 'Komsomolsk-on-Amur'),
  cs('Петропавловск(?:а|е|у|ом|ем)?-Камчатск(?:ий|ого|ом|ому|им|ем|его|ему)', 'Petropavlovsk-Kamchatsky'),
  cs('Южно-Сахалинск(?:а|е|у|ом|ем)?', 'Yuzhno-Sakhalinsk'),
  cs('Набережн(?:ые|ие|ых|их|ым|им|ыми|ими)\\s+Челн(?:ы|и|ах|ам|ами)', 'Naberezhnye Chelny'),
  cs('Нижн(?:ий|ого|ом|ому|им|ем|его|ему)\\s+Тагил(?:а|е|у|ом|ем)?', 'Nizhny Tagil'),
  cs('Стар(?:ый|ого|ом|ому|ым)\\s+Оскол(?:а|е|у|ом|ем)?', 'Stary Oskol'), cs('Нов(?:ый|ого|ом|ому|ым)\\s+Уренг(?:ой|ого|ом|ому|ым)', 'Novy Urengoy'),
  cs('Улан-Удэ', 'Ulan-Ude'), cs('Йошкар-Ол(?:а|ы|и|е|у|ой|ою)', 'Yoshkar-Ola'), cs('Ханты-Мансийск(?:а|е|у|ом|ем)?', 'Khanty-Mansiysk'),
  cs('Новосибирск(?:а|е|у|ом|ем)?', 'Novosibirsk'), cs('Екатеринбург(?:а|е|у|ом|ем)?', 'Yekaterinburg'), cs('Казан(?:ь|и|ью|я|е|ю|ем)', 'Kazan'),
  cs('Челябинск(?:а|е|у|ом|ем)?', 'Chelyabinsk'), cs('Краснодар(?:а|е|у|ом|ем)?', 'Krasnodar'), cs('Самар(?:а|ы|и|е|у|ой|ою)', 'Samara'),
  cs('Уф(?:а|ы|и|е|у|ой|ою)', 'Ufa'), cs('Омск(?:а|е|у|ом|ем)?', 'Omsk'), cs('Красноярск(?:а|е|у|ом|ем)?', 'Krasnoyarsk'),
  cs('Воронеж(?:а|е|у|ом|ем)?', 'Voronezh'), cs('Перм(?:ь|и|ью|я|е|ю|ем)', 'Perm Krai'), cs('Волгоград(?:а|е|у|ом|ем)?', 'Volgograd'),
  cs('Тюмен(?:ь|и|ью|я|е|ю|ем)', 'Tyumen'), cs('Саратов(?:а|е|у|ом|ем)?', 'Saratov'), cs('Тольятт(?:ы|и|ах|ам|ами)', 'Tolyatti'),
  cs('Махачкал(?:а|ы|и|е|у|ой|ою)', 'Makhachkala'), cs('Барнаул(?:а|е|у|ом|ем)?', 'Barnaul'), cs('Ижевск(?:а|е|у|ом|ем)?', 'Izhevsk'),
  cs('Хабаровск(?:а|е|у|ом|ем)?', 'Khabarovsk'), cs('Ульяновск(?:а|е|у|ом|ем)?', 'Ulyanovsk'), cs('Иркутск(?:а|е|у|ом|ем)?', 'Irkutsk'),
  cs('Владивосток(?:а|е|у|ом|ем)?', 'Vladivostok'), cs('Ярославл(?:ь|и|ью|я|е|ю|ем)', 'Yaroslavl'), cs('Ставропол(?:ь|и|ью|я|е|ю|ем)', 'Stavropol'),
  cs('Соч(?:ы|и|ах|ам|ами)', 'Sochi'), cs('Томск(?:а|е|у|ом|ем)?', 'Tomsk'), cs('Балаших(?:а|ы|и|е|у|ой|ою)', 'Balashikha'), cs('Ногинск(?:а|е|у|ом)?', 'Noginsk'),
  cs('Кемерово', 'Kemerovo'), cs('Оренбург(?:а|е|у|ом|ем)?', 'Orenburg'), cs('Новокузнецк(?:а|е|у|ом|ем)?', 'Novokuznetsk'),
  cs('Рязан(?:ь|и|ью|я|е|ю|ем)', 'Ryazan'), cs('Чебоксар(?:ы|и|ах|ам|ами)', 'Cheboksary'), cs('Калининград(?:а|е|у|ом|ем)?', 'Kaliningrad'),
  cs('Пенз(?:а|ы|и|е|у|ой|ою)', 'Penza'), cs('Липецк(?:а|е|у|ом|ем)?', 'Lipetsk'), cs('Астрахан(?:ь|и|ью|я|е|ю|ем)', 'Astrakhan'),
  cs('Тул(?:а|ы|и|е|у|ой|ою)', 'Tula'), cs('Курск(?:а|е|у|ом|ем)?', 'Kursk'), cs('Сургут(?:а|е|у|ом|ем)?', 'Surgut'),
  cs('Твер(?:ь|и|ью|я|е|ю|ем)', 'Tver'), cs('Магнитогорск(?:а|е|у|ом|ем)?', 'Magnitogorsk'), cs('Брянск(?:а|е|у|ом|ем)?', 'Bryansk'),
  cs('Иваново', 'Ivanovo'), cs('Калуг(?:а|ы|и|е|у|ой|ою)', 'Kaluga'), cs('Белгород(?:а|е|у|ом|ем)?', 'Belgorod'),
  cs('Подольск(?:а|е|у|ом|ем)?', 'Podolsk'), cs('Якутск(?:а|е|у|ом|ем)?', 'Yakutsk'), cs('Вологд(?:а|ы|и|е|у|ой|ою)', 'Vologda'),
  cs('Смоленск(?:а|е|у|ом|ем)?', 'Smolensk'), cs('Саранск(?:а|е|у|ом|ем)?', 'Saransk'), cs('Курган(?:а|е|у|ом|ем)?', 'Kurgan'),
  cs('Черепов(?:ец|ца|це|цу|цем)', 'Cherepovets'), cs('Архангельск(?:а|е|у|ом|ем)?', 'Arkhangelsk'),
  cs('Владикавказ(?:а|е|у|ом|ем)?', 'Vladikavkaz'), cs('Нижневартовск(?:а|е|у|ом|ем)?', 'Nizhnevartovsk'), cs('Грозн(?:ый|ого|ом|ому|ым)', 'Grozny'),
  cs('Мытищ(?:ы|и|ах|ам|ами)', 'Mytishchi'), cs('Стерлитамак(?:а|е|у|ом|ем)?', 'Sterlitamak'), cs('Костром(?:а|ы|и|е|у|ой|ою)', 'Kostroma'),
  cs('Мурманск(?:а|е|у|ом|ем)?', 'Murmansk'), cs('Новороссийск(?:а|е|у|ом|ем)?', 'Novorossiysk'), cs('Химк(?:ы|и|ах|ам|ами)', 'Khimki'),
  cs('Тамбов(?:а|е|у|ом|ем)?', 'Tambov'), cs('Нальчик(?:а|е|у|ом|ем)?', 'Nalchik'), cs('Нижнекамск(?:а|е|у|ом|ем)?', 'Nizhnekamsk'),
  cs('Таганрог(?:а|е|у|ом|ем)?', 'Taganrog'), cs('Благовещенск(?:а|е|у|ом|ем)?', 'Blagoveshchensk'), cs('Люберц(?:ы|и|ах|ам|ами)', 'Lyubertsy'),
  cs('Петрозаводск(?:а|е|у|ом|ем)?', 'Petrozavodsk'), cs('Братск(?:а|е|у|ом|ем)?', 'Bratsk'), cs('Сыктывкар(?:а|е|у|ом|ем)?', 'Syktyvkar'),
  cs('Ангарск(?:а|е|у|ом|ем)?', 'Angarsk'), cs('Пятигорск(?:а|е|у|ом|ем)?', 'Pyatigorsk'), cs('Псков(?:а|е|у|ом|ем)?', 'Pskov'),
  cs('Орск(?:а|е|у|ом|ем)?', 'Orsk'), cs('Абакан(?:а|е|у|ом|ем)?', 'Abakan'), cs('Балаково', 'Balakovo'), cs('Бийск(?:а|е|у|ом|ем)?', 'Biysk'),
  cs('Уссурийск(?:а|е|у|ом|ем)?', 'Ussuriysk'), cs('Норильск(?:а|е|у|ом|ем)?', 'Norilsk'), cs('Рыбинск(?:а|е|у|ом|ем)?', 'Rybinsk'),
  cs('Коломн(?:а|ы|и|е|у|ой|ою)', 'Kolomna'), cs('Волгодонск(?:а|е|у|ом|ем)?', 'Volgodonsk'), cs('Новочеркасск(?:а|е|у|ом|ем)?', 'Novocherkassk'),
  cs('Сызран(?:ь|и|ью|я|е|ю|ем)', 'Syzran'), cs('Златоуст(?:а|е|у|ом|ем)?', 'Zlatoust'), cs('Северодвинск(?:а|е|у|ом|ем)?', 'Severodvinsk'),
  cs('Керч(?:ь|и|ью|я|е|ю|ем)', 'Kerch'), cs('Серпухов(?:а|е|у|ом|ем)?', 'Serpukhov'), cs('Майкоп(?:а|е|у|ом|ем)?', 'Maykop'),
  cs('Кисловодск(?:а|е|у|ом|ем)?', 'Kislovodsk'), cs('Обнинск(?:а|е|у|ом|ем)?', 'Obninsk'), cs('Кызыл(?:а|е|у|ом|ем)?', 'Kyzyl'),
  cs('Дербент(?:а|е|у|ом|ем)?', 'Derbent'), cs('Назран(?:ь|и|ью|я|е|ю|ем)', 'Nazran'), cs('Черкесск(?:а|е|у|ом|ем)?', 'Cherkessk'),
  cs('Элист(?:а|ы|и|е|у|ой|ою)', 'Elista'), cs('Магадан(?:а|е|у|ом|ем)?', 'Magadan'), cs('Туапсе', 'Tuapse'), cs('Ейск(?:а|е|у|ом|ем)?', 'Yeysk'),
  cs('Каспийск(?:а|е|у|ом|ем)?', 'Kaspiysk'), cs('Моздок(?:а|е|у|ом|ем)?', 'Mozdok'), cs('Миллерово', 'Millerovo'),
  cs('Морозовск(?:а|е|у|ом|ем)?', 'Morozovsk'), cs('Тихорецк(?:а|е|у|ом|ем)?', 'Tikhoretsk'), cs('Усть-Луг(?:а|ы|и|е|у|ой|ою)', 'Ust-Luga'),
  cs('Кириш(?:ы|и|ах|ам|ами)', 'Kirishi'), cs('Приморско-Ахтарск(?:а|е|у|ом|ем)?', 'Primorsko-Akhtarsk'), cs('Домодедово', 'Domodedovo'),
  cs('Внуково', 'Vnukovo'), cs('Шереметьево', 'Sheremetyevo'), cs('Красногорск(?:а|е|у|ом|ем)?', 'Krasnogorsk'), cs('Одинцово', 'Odintsovo'),
  cs('Севастопол(?:ь|и|ью|я|е|ю|ем)', 'Sevastopol'), cs('Симферопол(?:ь|и|ью|я|е|ю|ем)', 'Simferopol'), cs('Ялт(?:а|ы|и|е|у|ой|ою)', 'Yalta'),
  cs('Феодоси(?:я|и|ю|ей)', 'Feodosia'), cs('Евпатори(?:я|и|ю|ей)', 'Yevpatoria'),
  cs('Крив(?:ой|ого|ом|ому|ым)\\s+Рог(?:а|е|у|ом|ем)?', 'Kryvyi Rih'), cs('Бел(?:ая|ой|ую|ою)\\s+Церков(?:ь|и|ью|я|е|ю|ем)', 'Bila Tserkva'),
  cs('Нов(?:ая|ой|ую|ою)\\s+Каховк(?:а|ы|и|е|у|ой|ою)', 'Nova Kakhovka'),
  cs('Камен(?:ец|ца|це|цу|цем)-Подольск(?:ий|ого|ом|ому|им|ем|его|ему)', 'Kamianets-Podilskyi'),
  cs('Ивано-Франковск(?:а|е|у|ом|ем)?', 'Ivano-Frankivsk'), cs('Харьков(?:а|е|у|ом|ем)?', 'Kharkiv'), cs('Одесс(?:а|ы|и|е|у|ой|ою)', 'Odesa'),
  cs('Днепропетровск(?:а|е|у|ом|ем)?', 'Dnipro'), cs('Херсон(?:а|е|у|ом|ем)?', 'Kherson'), cs('Чернигов(?:а|е|у|ом|ем)?', 'Chernihiv'),
  cs('Полтав(?:а|ы|и|е|у|ой|ою)', 'Poltava'), cs('Винниц(?:а|ы|и|е|у|ой|ою)', 'Vinnytsia'), cs('Житомир(?:а|е|у|ом|ем)?', 'Zhytomyr'),
  cs('Краматорск(?:а|е|у|ом|ем)?', 'Kramatorsk'), cs('Славянск(?:а|е|у|ом|ем)?', 'Sloviansk'), cs('Покровск(?:а|е|у|ом|ем)?', 'Pokrovsk'),
  cs('Купянск(?:а|е|у|ом|ем)?', 'Kupiansk'), cs('Константиновк(?:а|ы|и|е|у|ой|ою)', 'Kostiantynivka'), cs('Мариупол(?:ь|и|ью|я|е|ю|ем)', 'Mariupol'),
  cs('Бахмут(?:а|е|у|ом|ем)?', 'Bakhmut'), cs('Артемовск(?:а|е|у|ом|ем)?', 'Bakhmut'), cs('Авдеевк(?:а|ы|и|е|у|ой|ою)', 'Avdiivka'),
  cs('Мелитопол(?:ь|и|ью|я|е|ю|ем)', 'Melitopol'), cs('Бердянск(?:а|е|у|ом|ем)?', 'Berdiansk'), cs('Энергодар(?:а|е|у|ом|ем)?', 'Enerhodar'),
  cs('Северодонецк(?:а|е|у|ом|ем)?', 'Sievierodonetsk'), cs('Лисичанск(?:а|е|у|ом|ем)?', 'Lysychansk'), cs('Луцк(?:а|е|у|ом|ем)?', 'Lutsk'),
  cs('Тернопол(?:ь|и|ью|я|е|ю|ем)', 'Ternopil'), cs('Ужгород(?:а|е|у|ом|ем)?', 'Uzhhorod'), cs('Черновц(?:ы|и|ах|ам|ами)', 'Chernivtsi'),
  cs('Черкасс(?:ы|и|ах|ам|ами)', 'Cherkasy'), cs('Кропивницк(?:ий|ого|ом|ому|им|ем|его|ему)', 'Kropyvnytskyi'),
  cs('Кременчуг(?:а|е|у|ом|ем)?', 'Kremenchuk'), cs('Никопол(?:ь|и|ью|я|е|ю|ем)', 'Nikopol'), cs('Изюм(?:а|е|у|ом|ем)?', 'Izium'),
  cs('Каховк(?:а|ы|и|е|у|ой|ою)', 'Kakhovka'), cs('Волчанск(?:а|е|у|ом|ем)?', 'Vovchansk'), cs('Торецк(?:а|е|у|ом|ем)?', 'Toretsk'),
  cs('Мирноград(?:а|е|у|ом|ем)?', 'Myrnohrad'), cs('Селидово', 'Selydove'), cs('Угледар(?:а|е|у|ом|ем)?', 'Vuhledar'), cs('Курахово', 'Kurakhove'),
  cs('Макеевк(?:а|ы|и|е|у|ой|ою)', 'Makiivka'), cs('Горловк(?:а|ы|и|е|у|ой|ою)', 'Horlivka'), cs('Алчевск(?:а|е|у|ом|ем)?', 'Alchevsk'),
  cs('Измаил(?:а|е|у|ом|ем)?', 'Izmail'), cs('Уман(?:ь|и|ью|я|е|ю|ем)', 'Uman'), cs('Очаков(?:а|е|у|ом|ем)?', 'Ochakiv'),
  cs('Луганск(?:а|е|у|ом|ем)?', 'Luhansk'), cs('Донецк(?:а|е|у|ом|ем)?', 'Donetsk'), cs('Сум(?:ы|и|ах|ам|ами)', 'Sumy'),
  cs('Усть-Каменогорск(?:а|е|у|ом|ем)?', 'Oskemen'), cs('Шымкент(?:а|е|у|ом|ем)?', 'Shymkent'), cs('Караганд(?:а|ы|и|е|у|ой|ою)', 'Karaganda'),
  cs('Актобе', 'Aktobe'), cs('Тараз(?:а|е|у|ом|ем)?', 'Taraz'), cs('Павлодар(?:а|е|у|ом|ем)?', 'Pavlodar'),
  cs('Атырау', 'Atyrau'), cs('Костанай', 'Kostanay'), cs('Кызылорд(?:а|ы|и|е|у|ой|ою)', 'Kyzylorda'), cs('Уральск(?:а|е|у|ом|ем)?', 'Uralsk'),
  cs('Туркестан(?:а|е|у|ом|ем)?', 'Turkistan'), cs('Актау', 'Aktau'), cs('Темиртау', 'Temirtau'), cs('Экибастуз(?:а|е|у|ом|ем)?', 'Ekibastuz'),
  cs('Кокшетау', 'Kokshetau'), cs('Жанаозен(?:а|е|у|ом|ем)?', 'Zhanaozen'), cs('Жезказган(?:а|е|у|ом|ем)?', 'Zhezkazgan'),
  cs('Байконур(?:а|е|у|ом|ем)?', 'Baikonur'), cs('Гомел(?:ь|и|ью|я|е|ю|ем)', 'Gomel'),
  cs('Гродно', 'Grodno'), cs('Витебск(?:а|е|у|ом|ем)?', 'Vitebsk'), cs('Могил[её]в(?:а|е|у|ом|ем)?', 'Mogilev'),
  cs('Бобруйск(?:а|е|у|ом|ем)?', 'Bobruisk'), cs('Баранович(?:ы|и|ах|ам|ами)', 'Baranovichi'),
  cs('(?:Санкт-)?Петербург(?:а|е|у|ом)?|петербургск\\p{L}*', 'Saint Petersburg'), cs('Ростов(?:а|е|у|ом)?(?!-|\\s+Велик)', 'Rostov-on-Don'),
  cs('(?<=(?:^|\\s)(?:[Вв]о?|[Ии]з|[Гг]ород[ае]?)\\s)Днепр(?:е|а|у|ом)?', 'Dnipro'),
  cs('(?<=(?:в|во|из|под)\\s)(?:Николаеве|Николаев(?=[,.]))', 'Mykolaiv'), cs('(?<=во\\s)Львове|(?<=из\\s)Львова', 'Lviv'),
  cs('(?<!(?:Фридрих|Ф\\.)\\s?)Энгельс(?:а|е|у|ом)?', 'Engels air base'), cs('Петропавловск(?:а|е|у|ом)?(?!-)', 'Petropavl'),
  cs('Часов(?:ом|ого|ой)?\\s+Яр(?:а|е|у|ом)?', 'Chasiv Yar'), cs('Гуляйпол(?:е|я|ю|ем)', 'Huliaipole'), cs('Запорожь(?:е|я|ю|ем)', 'Zaporizhzhia'),
  cs('Джанко(?:й|я|е|ю|ем)', 'Dzhankoi'), cs('Киров(?:а|е|у|ом)?', 'Kirov'), cs('Ор(?:ёл|ел|ла|ле|лу|лом)', 'Oryol'),
  // Dec 16, 2026 (Devon, 1:28 PM: "Yes proceed", to teaching the place reader the Russian and Bengali spellings of country
  // names): the world's countries and their capitals, in their cases. Until now the list knew Kyrgyzstan's neighbours and
  // a dozen others, so "Военные Израиля по ошибке обстреляли позиции ООН в Сирии" (Meduza) named no place, and with only
  // Russian papers telling it, the story was drawn as Russia. Nouns only, not the adjectives ("американский доллар",
  // "турецкий поток" are no place). As written, with a capital, where the name is also a word in lower case ("Куба", a
  // cube's; "Катар", catarrh; "Чили", chili; "Перу", a feather's; "Вена", a vein; "Рига", a barn; "Доха", a fur coat;
  // "Гавана", "Дели", divide; "Газа", gas's). Northern Ireland and South Sudan before Ireland and Sudan; Georgia as the
  // English place-finder knows the country ("Republic of Georgia"), Jordan as its people ("Jordanian").
  r('сири(?:я|и|ю|ей|ею)', 'Syria'), r('израил(?:ь|я|ю|ем|е)', 'Israel'), r('ливан(?:а|у|ом|е)?', 'Lebanon'),
  r('ирак(?:а|у|ом|е)?', 'Iraq'), r('египет|египт(?:а|у|ом|е)', 'Egypt'), r('иордани(?:я|и|ю|ей|ею)', 'Jordanian'),
  r('палестин(?:а|ы|е|у|ой|ою)', 'Palestine'), cs('[Сс]ектор(?:а|е|у|ом)?\\s+Газа|Газ(?:а|ы|е|у|ой|ою)', 'Gaza'),
  cs('Саудовск(?:ая|ой|ую|ою)\\s+Арави(?:я|и|ю|ей|ею)', 'Saudi Arabia'), cs('Катар(?:а|у|ом|е)?', 'Qatar'),
  cs('ОАЭ|Объединённ(?:ые|ых|ым|ыми)\\s+Арабск(?:ие|их|им|ими)\\s+Эмират(?:ы|ов|ам|ами|ах)', 'United Arab Emirates'),
  r('йемен(?:а|у|ом|е)?', 'Yemen'), r('кувейт(?:а|у|ом|е)?', 'Kuwait'), cs('Оман(?:а|у|ом|е)?', 'Oman'),
  r('бахрейн(?:а|у|ом|е)?', 'Bahrain'), r('грузи(?:я|и|ю|ей|ею)', 'Republic of Georgia'), r('армени(?:я|и|ю|ей|ею)', 'Armenia'),
  r('азербайджан(?:а|у|ом|е)?', 'Azerbaijan'), r('молдави(?:я|и|ю|ей|ею)|молдов(?:а|ы|е|у|ой|ою)', 'Moldova'),
  r('польш(?:а|и|е|у|ей|ею)', 'Poland'), r('литв(?:а|ы|е|у|ой|ою)', 'Lithuania'), r('латви(?:я|и|ю|ей|ею)', 'Latvia'),
  r('эстони(?:я|и|ю|ей|ею)', 'Estonia'), r('финлянди(?:я|и|ю|ей|ею)', 'Finland'), r('швеци(?:я|и|ю|ей|ею)', 'Sweden'),
  r('норвеги(?:я|и|ю|ей|ею)', 'Norway'), r('дани(?:я|и|ю|ей|ею)', 'Denmark'), r('итали(?:я|и|ю|ей|ею)', 'Italy'),
  r('испани(?:я|и|ю|ей|ею)', 'Spain'), r('португали(?:я|и|ю|ей|ею)', 'Portugal'),
  r('нидерланд(?:ы|ов|ах|ам|ами)|голланди(?:я|и|ю|ей|ею)', 'Netherlands'), r('бельги(?:я|и|ю|ей|ею)', 'Belgium'),
  r('австри(?:я|и|ю|ей|ею)', 'Austria'), r('швейцари(?:я|и|ю|ей|ею)', 'Switzerland'), r('чехи(?:я|и|ю|ей|ею)', 'Czechia'),
  r('словаки(?:я|и|ю|ей|ею)', 'Slovakia'), r('венгри(?:я|и|ю|ей|ею)', 'Hungary'), r('румыни(?:я|и|ю|ей|ею)', 'Romania'),
  r('болгари(?:я|и|ю|ей|ею)', 'Bulgaria'), r('серби(?:я|и|ю|ей|ею)', 'Serbia'), r('хорвати(?:я|и|ю|ей|ею)', 'Croatia'),
  r('словени(?:я|и|ю|ей|ею)', 'Slovenia'), r('босни(?:я|и|ю|ей|ею)', 'Bosnia'), r('черногори(?:я|и|ю|ей|ею)', 'Montenegro'),
  r('македони(?:я|и|ю|ей|ею)', 'North Macedonia'), r('албани(?:я|и|ю|ей|ею)', 'Albania'), r('греци(?:я|и|ю|ей|ею)', 'Greece'),
  r('кипр(?:а|у|ом|е)?', 'Cyprus'), cs('Северн(?:ая|ой|ую|ою)\\s+Ирланди(?:я|и|ю|ей|ею)', 'Northern Ireland'),
  r('ирланди(?:я|и|ю|ей|ею)', 'Ireland'), r('исланди(?:я|и|ю|ей|ею)', 'Iceland'), r('британи(?:я|и|ю|ей|ею)', 'United Kingdom'),
  r('люксембург(?:а|у|ом|е)?', 'Luxembourg'), r('канад(?:а|ы|е|у|ой|ою)', 'Canada'), r('мексик(?:а|и|е|у|ой|ою)', 'Mexico'),
  r('бразили(?:я|и|ю|ей|ею)', 'Brazil'), r('аргентин(?:а|ы|е|у|ой|ою)', 'Argentina'), r('венесуэл(?:а|ы|е|у|ой|ою)', 'Venezuela'),
  cs('Куб(?:а|ы|е|у|ой|ою)', 'Cuba'), r('колумби(?:я|и|ю|ей|ею)', 'Colombia'), cs('Чили', 'Chile'), cs('Перу', 'Peru'),
  r('эквадор(?:а|у|ом|е)?', 'Ecuador'), r('боливи(?:я|и|ю|ей|ею)', 'Bolivia'), cs('Панам(?:а|ы|е|у|ой|ою)', 'Panama'),
  r('гаити', 'Haiti'), r('никарагуа', 'Nicaragua'), r('гондурас(?:а|у|ом|е)?', 'Honduras'),
  cs('КНДР|Северн(?:ая|ой|ую|ою)\\s+Коре(?:я|и|е|ю|ей|ею)', 'North Korea'), cs('Южн(?:ая|ой|ую|ою)\\s+Коре(?:я|и|е|ю|ей|ею)', 'South Korea'),
  r('вьетнам(?:а|у|ом|е)?', 'Vietnam'), r('таиланд(?:а|у|ом|е)?', 'Thailand'), r('индонези(?:я|и|ю|ей|ею)', 'Indonesia'),
  r('малайзи(?:я|и|ю|ей|ею)', 'Malaysia'), r('филиппин(?:ы|ах|ам|ами)?', 'Philippines'), r('камбодж(?:а|и|е|у|ей|ею)', 'Cambodia'),
  r('лаос(?:а|у|ом|е)?', 'Laos'), r('мьянм(?:а|ы|е|у|ой|ою)', 'Myanmar'), r('сингапур(?:а|у|ом|е)?', 'Singapore'),
  r('гонконг(?:а|у|ом|е)?', 'Hong Kong'), r('тайван(?:ь|я|ю|ем|е)', 'Taiwan'), r('пакистан(?:а|у|ом|е)?', 'Pakistan'),
  r('бангладеш', 'Bangladesh'), r('шри-ланк(?:а|и|е|у|ой|ою)', 'Sri Lanka'), r('непал(?:а|у|ом|е)?', 'Nepal'),
  r('австрали(?:я|и|ю|ей|ею)', 'Australia'), r('нов(?:ая|ой|ую|ою)\\s+зеланди(?:я|и|ю|ей|ею)', 'New Zealand'),
  cs('ЮАР|Южн(?:ая|ой|ую|ою)\\s+Африк(?:а|и|е|у|ой|ою)', 'South Africa'), r('нигери(?:я|и|ю|ей|ею)', 'Nigeria'),
  r('эфиопи(?:я|и|ю|ей|ею)', 'Ethiopia'), r('кени(?:я|и|ю|ей|ею)', 'Kenya'), r('сомали', 'Somalia'),
  cs('Южн(?:ый|ого|ом|ому|ым)\\s+Судан(?:а|у|ом|е)?', 'South Sudan'), r('судан(?:а|у|ом|е)?', 'Sudan'),
  r('ливи(?:я|и|ю|ей|ею)', 'Libya'), r('алжир(?:а|у|ом|е)?', 'Algeria'), r('марокко', 'Morocco'), r('тунис(?:а|у|ом|е)?', 'Tunisia'),
  r('сенегал(?:а|у|ом|е)?', 'Senegal'), r('камерун(?:а|у|ом|е)?', 'Cameroon'), r('уганд(?:а|ы|е|у|ой|ою)', 'Uganda'),
  r('руанд(?:а|ы|е|у|ой|ою)', 'Rwanda'), r('танзани(?:я|и|ю|ей|ею)', 'Tanzania'), r('мозамбик(?:а|у|ом|е)?', 'Mozambique'),
  r('зимбабве', 'Zimbabwe'), r('мадагаскар(?:а|у|ом|е)?', 'Madagascar'), r('буркина-фасо', 'Burkina Faso'),
  r('дамаск(?:а|у|ом|е)?', 'Damascus'), r('бейрут(?:а|у|ом|е)?', 'Beirut'), r('багдад(?:а|у|ом|е)?', 'Baghdad'),
  r('тегеран(?:а|у|ом|е)?', 'Tehran'), r('тель-авив(?:а|у|ом|е)?', 'Tel Aviv'), r('иерусалим(?:а|у|ом|е)?', 'Jerusalem'),
  r('каир(?:а|у|ом|е)?', 'Cairo'), r('эр-рияд(?:а|у|ом|е)?', 'Riyadh'), cs('Дох(?:а|и|е|у|ой)', 'Doha'),
  r('дуба(?:й|я|ю|ем|е)', 'Dubai'), r('абу-даби', 'Abu Dhabi'), r('анкар(?:а|ы|е|у|ой|ою)', 'Ankara'),
  r('стамбул(?:а|у|ом|е)?', 'Istanbul'), r('тбилиси', 'Tbilisi'), r('ереван(?:а|у|ом|е)?', 'Yerevan'), r('баку', 'Baku'),
  r('кишин[её]в(?:а|у|ом|е)?', 'Chisinau'), r('варшав(?:а|ы|е|у|ой|ою)', 'Warsaw'), r('вильнюс(?:а|у|ом|е)?', 'Vilnius'),
  cs('Риг(?:а|и|е|у|ой|ою)', 'Riga'), r('таллин(?:н)?(?:а|у|ом|е)?', 'Tallinn'), r('хельсинки', 'Helsinki'),
  r('стокгольм(?:а|у|ом|е)?', 'Stockholm'), r('осло', 'Oslo'), r('копенгаген(?:а|у|ом|е)?', 'Copenhagen'),
  r('берлин(?:а|у|ом|е)?', 'Berlin'), r('париж(?:а|у|ем|е)?', 'Paris'), r('лондон(?:а|у|ом|е)?', 'London'),
  cs('Рим(?:а|у|ом|е)?', 'Rome'), r('мадрид(?:а|у|ом|е)?', 'Madrid'), r('лиссабон(?:а|у|ом|е)?', 'Lisbon'),
  r('амстердам(?:а|у|ом|е)?', 'Amsterdam'), r('брюссел(?:ь|я|ю|ем|е)', 'Brussels'), cs('Вен(?:а|ы|е|у|ой|ою)', 'Vienna'),
  r('женев(?:а|ы|е|у|ой|ою)', 'Geneva'), r('праг(?:а|и|е|у|ой|ою)', 'Prague'), r('будапешт(?:а|у|ом|е)?', 'Budapest'),
  r('бухарест(?:а|у|ом|е)?', 'Bucharest'), r('белград(?:а|у|ом|е)?', 'Belgrade'), r('афин(?:ы|ах|ам|ами)?', 'Athens'),
  r('нью-йорк(?:а|у|ом|е)?', 'New York'), r('оттав(?:а|ы|е|у|ой|ою)', 'Ottawa'), r('мехико', 'Mexico City'),
  cs('Гаван(?:а|ы|е|у|ой|ою)', 'Havana'), r('каракас(?:а|у|ом|е)?', 'Caracas'), r('буэнос-айрес(?:а|у|ом|е)?', 'Buenos Aires'),
  r('сеул(?:а|у|ом|е)?', 'Seoul'), r('пхеньян(?:а|у|ом|е)?', 'Pyongyang'), r('токио', 'Tokyo'), r('хано(?:й|я|ю|ем|е)', 'Hanoi'),
  r('бангкок(?:а|у|ом|е)?', 'Bangkok'), r('джакарт(?:а|ы|е|у|ой|ою)', 'Jakarta'), r('исламабад(?:а|у|ом|е)?', 'Islamabad'),
  cs('(?:Нью-)?Дели', 'New Delhi'), r('кабул(?:а|у|ом|е)?', 'Kabul'), r('белорусси(?:я|и|ю|ей|ею)', 'Belarus'),
  r('ватикан(?:а|у|ом|е)?', 'Vatican'), r('косово', 'Kosovo'),
  // Dec 16, 2026, evening: the countries this list still missed ("у берегов Джибути" was placed by the "ВМС Великобритании"
  // of its summary), as written with a capital, since several are words in lower case ("чад", fumes; "бутан", butane).
  // Not Togo ("Того", "of that", starts sentences). Chad as its people: the English place-finder reads "Chad" alone as a
  // first name. The Guineas with a second word before Guinea itself.
  cs('Джибути', 'Djibouti'), cs('Эритре(?:я|и|е|ю|ей|ею)', 'Eritrea'), cs('Чад(?:а|у|ом|е)?', 'Chadian'), cs('Нигер(?:а|у|ом|е)?', 'Niger'),
  cs('Мали', 'Mali'), cs('Ган(?:а|ы|е|у|ой|ою)', 'Ghana'), cs('Экваториальн(?:ая|ой|ую|ою)\\s+Гвине(?:я|и|е|ю|ей|ею)', 'Equatorial Guinea'),
  cs('Гвине(?:я|и|е|ю|ей|ею)-Бисау', 'Guinea-Bissau'), cs('Папуа\\s*[—–-]\\s*Нов(?:ая|ой|ую|ою)\\s+Гвине(?:я|и|е|ю|ей|ею)', 'Papua New Guinea'),
  cs('Гвине(?:я|и|е|ю|ей|ею)', 'Guinea'), cs("Кот-д['’]Ивуар(?:а|у|ом|е)?", 'Ivory Coast'), cs('Ангол(?:а|ы|е|у|ой|ою)', 'Angola'),
  cs('Замби(?:я|и|ю|ей|ею)', 'Zambia'), cs('Намиби(?:я|и|ю|ей|ею)', 'Namibia'), cs('Ботсван(?:а|ы|е|у|ой|ою)', 'Botswana'),
  cs('ДРК|ДР\\s+Конго|Демократическ(?:ая|ой|ую|ою)\\s+Республик(?:а|и|е|у|ой|ою)\\s+Конго', 'DR Congo'), cs('Конго', 'Congo'),
  cs('Габон(?:а|у|ом|е)?', 'Gabon'), cs('Бурунди', 'Burundi'), cs('Сьерра-Леоне', 'Sierra Leone'), cs('Либери(?:я|и|ю|ей|ею)', 'Liberia'),
  cs('Мавритани(?:я|и|ю|ей|ею)', 'Mauritania'), cs('Гамби(?:я|и|ю|ей|ею)', 'Gambia'), cs('Бенин(?:а|у|ом|е)?', 'Benin'),
  cs('Малави', 'Malawi'), cs('ЦАР|Центральноафриканск(?:ая|ой|ую|ою)\\s+Республик(?:а|и|е|у|ой|ою)', 'Central African Republic'),
  cs('Уругва(?:й|я|е|ю|ем)', 'Uruguay'), cs('Парагва(?:й|я|е|ю|ем)', 'Paraguay'), cs('Гватемал(?:а|ы|е|у|ой|ою)', 'Guatemala'),
  cs('Коста-Рик(?:а|и|е|у|ой|ою)', 'Costa Rica'), cs('Доминиканск(?:ая|ой|ую|ою)\\s+Республик(?:а|и|е|у|ой|ою)', 'Dominican Republic'),
  cs('Ямайк(?:а|и|е|у|ой|ою)', 'Jamaica'), cs('Мальт(?:а|ы|е|у|ой|ою)', 'Malta'), cs('Монако', 'Monaco'), cs('Андорр(?:а|ы|е|у|ой|ою)', 'Andorra'),
  cs('Лихтенштейн(?:а|у|ом|е)?', 'Liechtenstein'), cs('Сан-Марино', 'San Marino'), cs('Бутан(?:а|у|ом|е)?', 'Bhutan'),
  cs('Мальдив(?:ы|ах|ам|ами)?', 'Maldives'), cs('Бруне(?:й|я|е|ю|ем)', 'Brunei'),
]

/**
 * Mongolian (Nov 6, 2026; Ikon.mn): Mongolia's provinces and towns, and the countries and capitals its world news names,
 * with the endings Mongolian adds to a name ("Хятадын", "Орост", "Японоос", "АНУ-ын", "Улаанбаатарт"). Its stories are
 * mostly Mongolia's own, so the rest stay at home, and a province named beside a donor keeps the story there ("Японы
 * ЗГ-ын буцалтгүй тусламжаар Булган аймгийн ..." is Bulgan's: a province is a place, Japan only a country). A country's
 * language is not the country ("орос хэлний багш", a Russian teacher). As written with a capital only, being everyday
 * words too: "Булган" (sable), "Өлгий" (a cradle), "Дархан" (a craftsman), "Бутан" (butane), "Орхон", "Эрдэнэт",
 * "Эрээн" (motley), and
 * "Дорнод" (eastern; not before Asia or Europe). Sükhbaatar (also the hero, and Ulaanbaatar's square and district) and
 * Töv (centre) only before "аймаг"; English (Англи) left out, mostly the language or the Premier League.
 */
const MN_END = '(?:-?(?:гийн|ийн|ын|йн|ий|ы|н|гийг|ийг|ыг|йг|г|ад|эд|од|өд|даа|дээ|доо|дөө|таа|тээ|тоо|төө|д|т|гаас|гээс|иас|аас|ээс|оос|өөс|ас|гаар|гээр|иар|аар|ээр|оор|өөр|ар|эр|тай|тэй|той|төй|ууд|үүд|чууд))?'
const NOT_LANGUAGE = '(?!\\s+хэл(?:ний|ээр|ийг|ийн|ээс|тэй)?(?!\\p{L}))'
const AIMAG = '\\s+айм(?:аг|агт|агтай|гийн|гаас|гийг|гаар)'   // "аймаг" (province), "аймгийн" (of the province), ...
const mn = (stem: string, as: string): Rule => r(`(?:${stem})${MN_END}${NOT_LANGUAGE}`, as)
const mnAsWritten = (stem: string, as: string): Rule => cs(`(?:${stem})${MN_END}`, as)
const MONGOLIAN: Rule[] = [
  mn('өвөр\\s+монгол', 'Inner Mongolia'), mn('монгол(?:\\s+улс)?', 'Mongolia'), mn('улаанбаатар', 'Ulaanbaatar'),
  mnAsWritten('УБ', 'Ulaanbaatar'), mnAsWritten('Дархан(?:-Уул)?', 'Darkhan'), mnAsWritten('Эрдэнэт', 'Erdenet'),
  mnAsWritten('Орхон', 'Orkhon'), mn('архангай', 'Arkhangai'), mn('баян-өлгий', 'Bayan-Olgii'), mnAsWritten('Өлгий', 'Olgii'),
  mn('баянхонгор', 'Bayankhongor'), mnAsWritten('Булган', 'Bulgan'), mn('говь-алтай', 'Govi-Altai'), mn('говьсүмбэр', 'Govisumber'),
  mn('дорноговь', 'Dornogovi'), cs(`Дорнод${MN_END}(?!\\s+(?:Ази|Европ|Сибир))`, 'Dornod'), mn('дундговь', 'Dundgovi'),
  mn('завхан', 'Zavkhan'), mn('өвөрхангай', 'Uvurkhangai'), mn('өмнөговь', 'Umnugovi'), r(`сүхбаатар${AIMAG}`, 'Sukhbaatar Province'),
  mn('сэлэнгэ', 'Selenge'), r(`төв${AIMAG}`, 'Tov Province'), mn('увс', 'Uvs Province'), mn('ховд', 'Khovd'),
  mn('хөвсгөл', 'Khuvsgul'), mn('хэнтий', 'Khentii'), mn('замын-үүд', 'Zamiin-Uud'),
  mn('хятад', 'China'), mnAsWritten('БНХАУ', 'China'), mn('орос', 'Russia'), mnAsWritten('ОХУ', 'Russia'), mn('япон', 'Japan'),
  mnAsWritten('АНУ', 'United States'), mn('америк', 'United States'), mn('өмнөд\\s+солонгос', 'South Korea'),
  mn('хойд\\s+солонгос', 'North Korea'), mnAsWritten('БНСУ', 'South Korea'), mnAsWritten('БНАСАУ|КНДР', 'North Korea'),
  mn('солонгос', 'South Korea'), mn('казахстан|хасагстан', 'Kazakhstan'), mn('кыргызстан|киргиз', 'Kyrgyzstan'),
  mn('узбекистан', 'Uzbekistan'), mn('герман', 'Germany'), mn('франц', 'France'), mn('их\\s+британи', 'United Kingdom'),
  mn('энэтхэг', 'India'), mn('турк', 'Turkey'), mn('украин', 'Ukraine'), mn('беларусь', 'Belarus'), mn('иран', 'Iran'),
  mn('израиль|израил', 'Israel'), mn('саудын\\s+араб', 'Saudi Arabia'), mn('испани', 'Spain'), mn('итали', 'Italy'),
  mn('канад', 'Canada'), mn('австрали', 'Australia'), mn('австри', 'Austria'), mn('вьетнам', 'Vietnam'), mn('тайланд', 'Thailand'),
  mn('сингапур', 'Singapore'), mn('тайвань|тайван', 'Taiwan'), mn('хонконг', 'Hong Kong'), mn('польш', 'Poland'),
  mn('унгар', 'Hungary'), mn('швейцари|швейцарь', 'Switzerland'), mn('швед', 'Sweden'), mn('норвеги', 'Norway'),
  mn('финланд', 'Finland'), mn('нидерланд|голланд', 'Netherlands'), mn('бельги', 'Belgium'), mn('грек', 'Greece'),
  mn('бразил', 'Brazil'), mn('аргентин', 'Argentina'), mn('мексик', 'Mexico'), mn('египет', 'Egypt'),
  mn('афганистан', 'Afghanistan'), mn('пакистан', 'Pakistan'), mn('ирак', 'Iraq'), mn('сири', 'Syria'), mn('ливан', 'Lebanon'),
  mn('катар', 'Qatar'), mn('палестин', 'Palestine'), mn('газын\\s+зурвас', 'Gaza'), mn('иордан', 'Jordanian'),
  mn('кувейт', 'Kuwait'), mn('бахрейн', 'Bahrain'), mn('оман', 'Oman'), mn('йемен', 'Yemen'),
  mnAsWritten('АНЭУ', 'United Arab Emirates'), mn('арабын\\s+нэгдсэн\\s+эмират', 'United Arab Emirates'),
  mn('тажикистан', 'Tajikistan'), mn('туркменистан', 'Turkmenistan'), mn('азербайжан', 'Azerbaijan'), mn('армени', 'Armenia'),
  mn('гүрж', 'Republic of Georgia'), mn('молдав', 'Moldova'), mn('румын', 'Romania'), mn('болгар', 'Bulgaria'),
  mn('серби', 'Serbia'), mn('хорват', 'Croatia'), mn('словак', 'Slovakia'), mn('словени', 'Slovenia'), mn('чех', 'Czechia'),
  mn('эстони', 'Estonia'), mn('латви', 'Latvia'), mn('литва', 'Lithuania'), mn('дани', 'Denmark'), mn('ирланд', 'Ireland'),
  mn('исланд', 'Iceland'), mn('португал', 'Portugal'), mn('шинэ\\s+зеланд', 'New Zealand'), mn('ватикан', 'Vatican'),
  mn('индонез', 'Indonesia'), mn('малайз', 'Malaysia'), mn('филиппин', 'Philippines'), mn('камбож', 'Cambodia'),
  mn('лаос', 'Laos'), mn('мьянмар', 'Myanmar'), mn('бангладеш', 'Bangladesh'), mn('шри[-\\s]ланк(?:а)?', 'Sri Lanka'),
  mn('непал', 'Nepal'), mnAsWritten('Бутан', 'Bhutan'), mn('өмнөд\\s+африк', 'South Africa'), mn('нигери', 'Nigeria'),
  mn('кени', 'Kenya'), mn('этиоп', 'Ethiopia'), mn('өмнөд\\s+судан', 'South Sudan'), mn('судан', 'Sudan'), mn('ливи', 'Libya'), mn('тунис', 'Tunisia'), mn('алжир', 'Algeria'),
  mn('марокко', 'Morocco'), mn('парагвай', 'Paraguay'), mn('уругвай', 'Uruguay'), mn('чили', 'Chile'), mn('перу', 'Peru'),
  mn('колумби', 'Colombia'), mn('венесуэл', 'Venezuela'), mn('куба', 'Cuba'), mn('эквадор', 'Ecuador'), mn('боливи', 'Bolivia'),
  mn('бээжин', 'Beijing'), mn('москва', 'Moscow'),
  mn('токио', 'Tokyo'), mn('сөүл', 'Seoul'), mn('вашингтон', 'Washington'), mn('лондон', 'London'), mn('парис', 'Paris'),
  mn('берлин', 'Berlin'), r('цагаан\\s+орд(?:он|ны|онд|оноос|ныг)', 'White House'), mn('кремль|кремл', 'Kremlin'),
  mn('хөх\\s+хот', 'Hohhot'), mnAsWritten('Эрээн', 'Inner Mongolia'),
]

/** Words that only look like a place in the three languages the reader took before round 6 */
const SPANISH: Rule[] = [
  mask('usa|irán|chile|maduros?'),
  // Dec 24, 2026 (the stats chat's no-country read, claude/no-country-dec24.md; Devon, 2:29 PM ET: "Proceed on 1 and 2"): a country's adjective names it, as Russian's do (22e368e7): "niño ucraniano", "cantante mexicano" named no place.
  // Singular and lower case only, as English counts "Cuban" but not "Cubans" ("mil mexicanos" in Cuba are in Cuba) and
  // a capital is a surname ("Renato Russo", "Vincenzo Italiano"). Left out, as there: estadounidense and británico; and words that are also something else (chino, india, dominicano)
  mask('montañas?\\s+rusas?|ruleta\\s+rusa|ensaladilla\\s+rusa|ensalada\\s+rusa'),
  cs('ucranian(?:o|a)', 'Ukraine'), cs('rus(?:o|a)', 'Russia'), cs('mexican(?:o|a)', 'Mexico'),
  cs('argentin(?:o|a)', 'Argentina'), cs('colombian(?:o|a)', 'Colombia'), cs('venezolan(?:o|a)', 'Venezuela'),
  cs('peruan(?:o|a)', 'Peru'), cs('chilen(?:o|a)', 'Chile'), cs('brasileñ(?:o|a)', 'Brazil'), cs('cuban(?:o|a)', 'Cuba'),
  cs('guatemaltec(?:o|a)', 'Guatemala'), cs('hondureñ(?:o|a)', 'Honduras'), cs('salvadoreñ(?:o|a)', 'El Salvador'),
  cs('nicaragüense', 'Nicaragua'), cs('panameñ(?:o|a)', 'Panama'), cs('bolivian(?:o|a)', 'Bolivia'),
  cs('paraguay(?:o|a)', 'Paraguay'), cs('uruguay(?:o|a)', 'Uruguay'), cs('ecuatorian(?:o|a)', 'Ecuador'),
  cs('haitian(?:o|a)', 'Haiti'), cs('israelí', 'Israel'), cs('iraní', 'Iran'), cs('palestin(?:o|a)', 'Palestine'),
  cs('libanesa|libanés', 'Lebanon'), cs('turc(?:o|a)', 'Turkey'), cs('alemán|alemana', 'Germany'),
  cs('francés|francesa', 'France'), cs('italian(?:o|a)', 'Italy'), cs('japonés|japonesa', 'Japan'),
  cs('polac(?:o|a)', 'Poland'), cs('grieg(?:o|a)', 'Greece'), cs('canadiense', 'Canada'), cs('portugués|portuguesa', 'Portugal'),
  ...towns([
    ['Londres', 'London'], ['Moscú|Moscu', 'Moscow'], ['Bruselas', 'Brussels'], ['Pekín|Pekin', 'Beijing'], ['Argel', 'Algiers'],
    ['Varsovia', 'Warsaw'], ['Viena', 'Vienna'], ['Atenas(?!\\s+de\\s+Alajuela)', 'Athens'], ['Teherán|Teheran', 'Tehran'],
    ['Bagdad', 'Baghdad'], ['Yeda', 'Jeddah'], ['Ciudad\\s+del\\s+Cabo', 'Cape Town'], ['Copenhague', 'Copenhagen'],
    ['La\\s+Haya', 'The Hague'], ['Lisboa', 'Lisbon'], ['Edimburgo', 'Edinburgh'], ['Jerusalén|Jerusalen', 'Jerusalem'], ['Seúl', 'Seoul'],
    ['Tokio', 'Tokyo'], ['Nueva\\s+York', 'New York'], ['Ginebra', 'Geneva'], ['Praga', 'Prague'], ['Bucarest', 'Bucharest'],
    ['Belgrado', 'Belgrade'], ['Estambul', 'Istanbul'], ['Damasco', 'Damascus'], ['Amán', 'Amman'], ['Riad', 'Riyadh'],
    ['Abu\\s+Dabi', 'Abu Dhabi'], ['Mascate', 'Muscat'], ['Saná', 'Sanaa'], ['Jartum', 'Khartoum'], ['Adís\\s+Abeba|Addis\\s+Abeba', 'Addis Ababa'],
    ['Johannesburgo', 'Johannesburg'], ['Yakarta', 'Jakarta'], ['Bombay', 'Mumbai'], ['Calcuta', 'Kolkata'], ['Daca', 'Dhaka'],
    ['San\\s+Petersburgo', 'Saint Petersburg'], ['Estocolmo', 'Stockholm'], ['Amberes', 'Antwerp'], ['Fráncfort|Francfort', 'Frankfurt'],
    ['Hamburgo', 'Hamburg'], ['Venecia', 'Venice'], ['Nápoles', 'Naples'], ['Génova', 'Genoa'], ['Sevilla', 'Seville'], ['Oporto', 'Porto'],
    ['Ciudad\\s+de\\s+M[ée]xico', 'Mexico City'], ['La\\s+Habana', 'Havana'], ['Puerto\\s+Príncipe', 'Port-au-Prince'],
    ['Nueva\\s+Orleans', 'New Orleans'], ['Filadelfia', 'Philadelphia'], ['Sídney', 'Sydney'], ['Cisjordania', 'West Bank'],
    ['Alepo', 'Aleppo'], ['Basora', 'Basra'], ['Járkov|Jarkov', 'Kharkiv'], ['Jersón|Jerson', 'Kherson'], ['Lugansk', 'Luhansk'],
    ['Mariúpol', 'Mariupol'], ['Zaporiyia|Zaporiyya', 'Zaporizhzhia'], ['Sebastopol', 'Sevastopol'], ['Nueva\\s+Delhi', 'New Delhi'],
    ['Ormuz', 'Hormuz'], ['Cracovia', 'Krakow'],
    // Mexico City's Colonia Roma is a neighbourhood, not Rome
    ['(?<![Cc]olonia\\s|[Cc]ol\\.\\s)Roma(?![\\s-]+(?:Norte|Sur))', 'Rome'],
  ]),
]
const PORTUGUESE: Rule[] = [
  mask('usa|irão|peru|maduros?'),
  // Dec 24, 2026 (the stats chat's no-country read, claude/no-country-dec24.md; Devon, 2:29 PM ET: "Proceed on 1 and 2"): a country's adjective names it, as Russian's do (22e368e7). Singular and lower case only (see Spanish). Left out: norte-americano and britânico
  mask('montanhas?-russas?|roleta\\s+russa|salada\\s+russa'),
  cs('ucranian(?:o|a)', 'Ukraine'), cs('russ(?:o|a)', 'Russia'), cs('mexican(?:o|a)', 'Mexico'),
  cs('argentin(?:o|a)', 'Argentina'), cs('colombian(?:o|a)', 'Colombia'), cs('venezuelan(?:o|a)', 'Venezuela'),
  cs('peruan(?:o|a)', 'Peru'), cs('chilen(?:o|a)', 'Chile'), cs('cuban(?:o|a)', 'Cuba'), cs('guatemaltec(?:o|a)', 'Guatemala'),
  cs('hondurenh(?:o|a)', 'Honduras'), cs('haitian(?:o|a)', 'Haiti'), cs('bolivian(?:o|a)', 'Bolivia'),
  cs('paraguai(?:o|a)', 'Paraguay'), cs('uruguai(?:o|a)', 'Uruguay'), cs('equatorian(?:o|a)', 'Ecuador'),
  cs('israelense', 'Israel'), cs('iranian(?:o|a)', 'Iran'), cs('palestin(?:o|a)', 'Palestine'), cs('sírio', 'Syria'),
  cs('libanês|libanesa', 'Lebanon'), cs('turc(?:o|a)', 'Turkey'), cs('alemão|alemã', 'Germany'),
  cs('francês|francesa', 'France'), cs('italian(?:o|a)', 'Italy'), cs('japonês|japonesa', 'Japan'),
  cs('chinês|chinesa', 'China'), cs('polon(?:ês|esa)', 'Poland'), cs('greg(?:o|a)', 'Greece'),
  cs('canadense', 'Canada'), cs('moçambican(?:o|a)', 'Mozambique'), cs('angolan(?:o|a)', 'Angola'),
  cs('portugu(?:ês|esa)', 'Portugal'), cs('cabo-verdian(?:o|a)', 'Cape Verde'),
  ...towns([
    ['Londres', 'London'], ['Moscovo|Moscou', 'Moscow'], ['Bruxelas', 'Brussels'], ['Pequim', 'Beijing'], ['Argel', 'Algiers'],
    ['Varsóvia|Varsovia', 'Warsaw'], ['Cracóvia|Cracovia', 'Krakow'], ['Viena', 'Vienna'], ['Atenas', 'Athens'], ['Beirute', 'Beirut'], ['Teerão|Teerã|Teerao', 'Tehran'],
    ['Cabul', 'Kabul'], ['Bagdade|Bagdá', 'Baghdad'], ['Jidá', 'Jeddah'], ['Cidade\\s+do\\s+Cabo', 'Cape Town'],
    ['Copenhaga|Copenhague', 'Copenhagen'], ['Haia', 'The Hague'], ['Lisboa', 'Lisbon'], ['Edimburgo', 'Edinburgh'], ['Seul', 'Seoul'],
    ['Tóquio', 'Tokyo'], ['Nova\\s+(?:Iorque|York)', 'New York'], ['Berlim', 'Berlin'], ['Roma', 'Rome'], ['Genebra', 'Geneva'],
    // "praga" is also a pest (Nov 8, 2026: the Observador's "Praga devasta 90% da castanha na Terceira", a pest on the
    // Azores, sat in Prague): the city after "em", "de", "para"... or before a comma or a colon
    ['(?<=(?:^|[^\\p{L}])(?:em|de|para|a|à|até|desde|por|via|e)\\s+)Praga|Praga(?=\\s*(?:[,.;:)]|$))', 'Prague'],
    ['Budapeste', 'Budapest'], ['Bucareste', 'Bucharest'], ['Belgrado', 'Belgrade'], ['Ancara', 'Ankara'],
    ['Istambul', 'Istanbul'], ['Damasco', 'Damascus'], ['Amã', 'Amman'], ['Riade', 'Riyadh'], ['Mascate', 'Muscat'], ['Tunes', 'Tunis'],
    ['Dacar', 'Dakar'], ['Cartum', 'Khartoum'], ['Adis\\s+Abeba', 'Addis Ababa'], ['Joanesburgo', 'Johannesburg'], ['Xangai', 'Shanghai'],
    ['Taipé', 'Taipei'], ['Banguecoque', 'Bangkok'], ['Singapura', 'Singapore'], ['Jacarta', 'Jakarta'], ['Nova\\s+D[ée]lhi|Nova\\s+Deli', 'New Delhi'],
    ['Bombaim', 'Mumbai'], ['Calcutá', 'Kolkata'], ['Carachi', 'Karachi'], ['Islamabade', 'Islamabad'], ['Daca', 'Dhaka'],
    ['São\\s+Petersburgo', 'Saint Petersburg'], ['Estocolmo', 'Stockholm'], ['Helsínquia', 'Helsinki'], ['Amesterdão|Amsterdã', 'Amsterdam'],
    ['Antuérpia', 'Antwerp'], ['Munique', 'Munich'], ['Hamburgo', 'Hamburg'], ['Col[óô]nia(?!\\s+do\\s+Sacramento)', 'Cologne'],
    ['Zurique', 'Zurich'], ['Milão', 'Milan'], ['Turim', 'Turin'], ['Veneza', 'Venice'], ['Florença', 'Florence'], ['Nápoles', 'Naples'],
    ['G[ée]nova', 'Genoa'], ['Sevilha', 'Seville'], ['Cidade\\s+do\\s+México', 'Mexico City'], ['Montevideu', 'Montevideo'],
    ['Quebeque', 'Quebec'], ['Otava', 'Ottawa'], ['Nova\\s+Orle(?:ães|ans)', 'New Orleans'], ['Filadélfia', 'Philadelphia'],
    ['Cisjordânia', 'West Bank'], ['Telavive', 'Tel Aviv'], ['Alepo', 'Aleppo'], ['Mossul', 'Mosul'], ['Bassorá', 'Basra'],
    ['Zaporíjia', 'Zaporizhzhia'], ['Crimeia', 'Crimea'], ['Sebastopol', 'Sevastopol'], ['Lugansk', 'Luhansk'], ['Ormuz', 'Hormuz'],
    // Puerto Rico, not Porto (Nov 9, 2026: Notícias do Norte's "Armandina Cunha já se encontra no Porto Rico" sat in Portugal)
    ['Porto\\s+Rico', 'Puerto Rico'],
    // Brazilians' own short names (Dec 24, 2026: Estado de Minas's "clínica de BH" sat at the country pin): written as such, capitals only
    ['BH', 'Belo Horizonte'], ['Floripa', 'Florianópolis'], ['Sampa', 'São Paulo'],
  ]),
]
/** French: no list until Nov 6, 2026, so Le Monde's "à Londres", "Moscou" or "Bruxelles" named no place */
const FRENCH: Rule[] = towns([
  ['Londres', 'London'], ['Moscou', 'Moscow'], ['Bruxelles', 'Brussels'], ['Pékin|Pekin', 'Beijing'], ['Caire', 'Cairo'], ['Alger', 'Algiers'],
  ['Varsovie', 'Warsaw'], ['Cracovie', 'Krakow'], ['(?<![Ll]a\\s|Haute-)Vienne(?!\\s+\\((?:Is[èe]re)\\))', 'Vienna'], ['Athènes|Athenes', 'Athens'],
  ['Beyrouth', 'Beirut'], ['Téhéran|Teheran', 'Tehran'], ['Kaboul', 'Kabul'], ['Bagdad', 'Baghdad'], ['Djeddah', 'Jeddah'],
  ['(?:Le|du|au)\\s+Cap(?![\\p{L}-])', 'Cape Town'], ['Copenhague', 'Copenhagen'], ['La\\s+Haye', 'The Hague'],
  ['Lisbonne', 'Lisbon'], ['Édimbourg|Edimbourg', 'Edinburgh'], ['Bucarest', 'Bucharest'], ['Damas', 'Damascus'], ['Riyad', 'Riyadh'],
  ['Abou\\s+Dhabi', 'Abu Dhabi'], ['Mascate', 'Muscat'], ['Addis[-\\s]+Abeba', 'Addis Ababa'], ['Djakarta', 'Jakarta'], ['Manille', 'Manila'],
  ['Bombay', 'Mumbai'], ['Calcutta', 'Kolkata'], ['Dacca', 'Dhaka'], ['Saint-Pétersbourg', 'Saint Petersburg'], ['Anvers', 'Antwerp'],
  ['Gand', 'Ghent'], ['Francfort', 'Frankfurt'], ['Hambourg', 'Hamburg'], ['Bâle', 'Basel'], ['Berne', 'Bern'], ['Venise', 'Venice'],
  ['Gênes', 'Genoa'], ['Barcelone', 'Barcelona'], ['La\\s+Havane', 'Havana'], ['Saint-Domingue', 'Santo Domingo'],
  ['La\\s+Nouvelle-Orléans', 'New Orleans'], ['Philadelphie', 'Philadelphia'], ['Cisjordanie', 'West Bank'],
  ['Jérusalem-Est', 'East Jerusalem'], ['Alep', 'Aleppo'], ['Mossoul', 'Mosul'], ['Bassora', 'Basra'], ['Ispahan', 'Isfahan'],
  ['Chiraz', 'Shiraz'], ['Louhansk', 'Luhansk'], ['Marioupol', 'Mariupol'], ['Zaporijjia|Zaporijia', 'Zaporizhzhia'], ['Crimée', 'Crimea'],
  ['Sébastopol', 'Sevastopol'], ['Koursk', 'Kursk'], ['Briansk', 'Bryansk'], ['Ormuz', 'Hormuz'], ['Nouvelle-Delhi', 'New Delhi'],
  ['Smyrne', 'Izmir'], ['Pyongyang', 'Pyongyang'],
  // countries and US states the place-finder doesn't know in French (Nov 7, 2026: "Élections au Chili" was no place); not
  // "Équateur" (also Congo's province), "Géorgie" (the country or the state), "Virginie" (a first name)
  ['Chili', 'Chile'], ['Suède', 'Sweden'], ['Écosse|Ecosse', 'Scotland'], ['Groenland', 'Greenland'], ['Népal', 'Nepal'],
  ['Bhoutan', 'Bhutan'], ['(?<=(?:[Aa]u|[Dd]u|[Ll]e)\\s)Salvador', 'El Salvador'], ['Floride', 'Florida'], ['Californie', 'California'],
  ['Louisiane', 'Louisiana'], ['Pennsylvanie', 'Pennsylvania'], ['Caroline\\s+du\\s+Nord', 'North Carolina'],
  ['Caroline\\s+du\\s+Sud', 'South Carolina'], ['Nouveau-Mexique', 'New Mexico'],
  // Haiti's central bank, whose daily rate Haitian outlets post as "Taux de référence de la BRH pour le 12 novembre" with no
  // place word (Nov 12, 2026: one such post sat in the United States, its sibling that said "Haïti" in Haiti)
  ['BRH', 'Haiti'],
])

/**
 * Turkish, Polish, Hungarian, Czech, Indonesian and Ukrainian (Nov 18, 2026; Devon: "Let's work in parallel on languages
 * as a priority"): the countries, capitals and towns their headlines name most, with the endings each language adds
 * to a name, and the peoples' adjectives, so a story from a feed in one of them finds its place as an English one does.
 * Turkish joins its endings to a name with an apostrophe ("Türkiye'de", "ABD'nin", "İstanbul'da"); Hungarian joins
 * them straight on ("Magyarországon", "Budapesten", "Kijevből"); Polish, Czech and Ukrainian decline ("w Polsce", "v
 * Praze", "у Києві"). Left out: names that are everyday words ("Fas" only as written: Morocco; Turkish "Çin" only with
 * its capital: China; Indonesian "AS" only in capitals: the United States, "as" is a word; Polish "Włochy" is Italy but
 * also a Warsaw district, kept since the country is far more common).
 */
const TR_END = "(?:['’]\\p{L}+)?"
const tr = (stem: string, as: string): Rule => r(`(?:${stem})${TR_END}`, as)
const trAsWritten = (stem: string, as: string): Rule => cs(`(?:${stem})${TR_END}`, as)
const TURKISH: Rule[] = [
  tr('türkiye|turkiye', 'Turkey'), trAsWritten('ABD', 'United States'), tr('amerika\\s+birleşik\\s+devletleri', 'United States'),
  tr('rusya', 'Russia'), tr('ukrayna', 'Ukraine'), trAsWritten('Çin', 'China'), tr('i̇ran|İran|iran', 'Iran'),
  tr('irak', 'Iraq'), tr('suriye', 'Syria'), tr('i̇srail|İsrail|israil', 'Israel'), tr('filistin', 'Palestine'),
  tr('gazze', 'Gaza'), tr('lübnan', 'Lebanon'), tr('mısır', 'Egypt'), tr('suudi\\s+arabistan', 'Saudi Arabia'),
  tr('katar', 'Qatar'), tr('birleşik\\s+arap\\s+emirlikleri', 'United Arab Emirates'), trAsWritten('BAE', 'United Arab Emirates'),
  tr('yunanistan', 'Greece'), tr('kıbrıs', 'Cyprus'), tr('almanya', 'Germany'), tr('fransa', 'France'),
  tr('i̇ngiltere|İngiltere|ingiltere|birleşik\\s+krallık', 'United Kingdom'), tr('i̇talya|İtalya|italya', 'Italy'),
  tr('i̇spanya|İspanya|ispanya', 'Spain'), tr('azerbaycan', 'Azerbaijan'), tr('ermenistan', 'Armenia'),
  tr('gürcistan', 'Republic of Georgia'), tr('hindistan', 'India'), tr('afganistan', 'Afghanistan'), tr('japonya', 'Japan'),
  tr('güney\\s+kore', 'South Korea'), tr('kuzey\\s+kore', 'North Korea'), tr('cezayir', 'Algeria'), trAsWritten('Fas', 'Morocco'),
  tr('tunus', 'Tunisia'), tr('ürdün', 'Jordanian'), tr('yemen', 'Yemen'), tr('libya', 'Libya'), tr('somali', 'Somalia'),
  tr('i̇stanbul|İstanbul|istanbul', 'Istanbul'), tr('i̇zmir|İzmir|izmir', 'Izmir'), tr('moskova', 'Moscow'),
  tr('brüksel', 'Brussels'), tr('tahran', 'Tehran'), trAsWritten('Şam', 'Damascus'), tr('bağdat', 'Baghdad'),
  tr('kahire', 'Cairo'), tr('atina', 'Athens'), tr('londra', 'London'), tr('pekin', 'Beijing'), tr('halep', 'Aleppo'),
  tr('kudüs', 'Jerusalem'), tr('beyaz\\s+saray', 'White House'),
  // adjectives and peoples ("Rus askerleri", "İsrailli yetkililer")
  cs('Rus', 'Russian'), tr('i̇srailli|İsrailli|israilli', 'Israeli'), tr('i̇ranlı|İranlı|iranlı', 'Iranian'), tr('çinli', 'Chinese'),
  tr('ukraynalı', 'Ukrainian'), tr('amerikan', 'United States'),
]

const POLISH: Rule[] = [
  // Dec 24, 2026 (the stats chat's no-country read, claude/no-country-dec24.md; Devon, 2:29 PM ET: "Proceed on 1 and 2"): rmf24's "w Kinszasie" and "Betlejem" named no place; and more countries by their adjective
  r('kinszas(?:a|y|ie|ę|ą)', 'Kinshasa'), r('betlejem', 'West Bank'), r('kongo', 'Democratic Republic of the Congo'),
  r('niemieck\\p{L}*', 'Germany'), r('francusk\\p{L}*', 'France'), r('włosk\\p{L}*', 'Italy'), r('hiszpańsk\\p{L}*', 'Spain'),
  r('tureck\\p{L}*', 'Turkey'), r('węgiersk\\p{L}*', 'Hungary'), r('czesk\\p{L}*', 'Czech Republic'), r('słowack\\p{L}*', 'Slovakia'),
  r('litewsk\\p{L}*', 'Lithuania'), r('japońsk\\p{L}*', 'Japan'), r('indyjsk\\p{L}*', 'India'), r('brazylijsk\\p{L}*', 'Brazil'),
  r('meksykańsk\\p{L}*', 'Mexico'), r('kanadyjsk\\p{L}*', 'Canada'), r('szwedzk\\p{L}*', 'Sweden'), r('norwesk\\p{L}*', 'Norway'),
  r('duńsk\\p{L}*', 'Denmark'), r('fińsk\\p{L}*', 'Finland'), r('greck\\p{L}*', 'Greece'), r('rumuńsk\\p{L}*', 'Romania'),
  r('polsk(?:a|i|ę|ą)|polsce', 'Poland'), r('warszaw(?:a|y|ie|ę|ą)', 'Warsaw'), r('krak(?:ów|owa|owie|owem)', 'Krakow'),
  r('gdańsk(?:a|u|iem)?', 'Gdansk'), r('wrocław(?:ia|iu|iem)?', 'Wroclaw'), r('pozna(?:ń|nia|niu)', 'Poznan'),
  r('łód(?:ź)|łodzi', 'Lodz'), r('lublin(?:a|ie)?', 'Lublin'), r('rosj(?:a|i|ę|ą)', 'Russia'), r('ukrain(?:a|y|ie|ę|ą)', 'Ukraine'),
  r('białoru(?:ś|si|sią)', 'Belarus'), r('niem(?:cy|iec|czech|com)', 'Germany'), r('francj(?:a|i|ę|ą)', 'France'),
  r('wielk(?:a|iej)\\s+brytani(?:a|i|ę|ą)', 'United Kingdom'), r('stan(?:y|ów|ach|ami)\\s+zjednoczon(?:e|ych|ymi)', 'United States'),
  cs('USA', 'United States'), r('chin(?:y|ach|om|ami)', 'China'), r('litw(?:a|y|ie|ę|ą)', 'Lithuania'),
  r('łotw(?:a|y|ie|ę|ą)', 'Latvia'), r('estoni(?:a|i|ę|ą)', 'Estonia'), r('czech(?:y|ach)', 'Czechia'),
  r('słowacj(?:a|i|ę|ą)', 'Slovakia'), r('węg(?:ry|ier|rzech)', 'Hungary'), r('izrael(?:a|u|em)?', 'Israel'),
  r('iran(?:u|ie|em)?', 'Iran'), r('turcj(?:a|i|ę|ą)', 'Turkey'), r('włoch(?:y)?', 'Italy'), r('hiszpani(?:a|i|ę|ą)', 'Spain'),
  r('szwecj(?:a|i|ę|ą)', 'Sweden'), r('norwegi(?:a|i|ę|ą)', 'Norway'), cs('Dani(?:a|i|ę|ą)', 'Denmark'),
  r('finlandi(?:a|i|ę|ą)', 'Finland'), r('rumuni(?:a|i|ę|ą)', 'Romania'), r('bułgari(?:a|i|ę|ą)', 'Bulgaria'),
  r('grecj(?:a|i|ę|ą)', 'Greece'), r('japoni(?:a|i|ę|ą)', 'Japan'), r('kore(?:a|i|ę)\\s+północn(?:a|ej|ą)', 'North Korea'),
  r('kore(?:a|i|ę)\\s+południow(?:a|ej|ą)', 'South Korea'), r('strefi?(?:a|e|ie)\\s+gazy', 'Gaza'),
  r('moskw(?:a|y|ie|ę|ą)', 'Moscow'), r('kij(?:ów|owa|owie|owem)', 'Kyiv'), r('bruksel(?:a|i|ę|ą)', 'Brussels'),
  r('waszyngton(?:ie|u)?', 'Washington'), r('biał(?:y|ego|ym)\\s+dom(?:u|em)?', 'White House'), r('krem(?:l|la|lu)', 'Kremlin'),
  r('rosyjsk\\p{L}*', 'Russian'), r('ukraińsk\\p{L}*', 'Ukrainian'), r('chińsk\\p{L}*', 'Chinese'),
  r('amerykańsk\\p{L}*', 'United States'), r('izraelsk\\p{L}*', 'Israeli'), r('irańsk\\p{L}*', 'Iranian'),
  r('białorusk\\p{L}*', 'Belarus'),
]

const HUNGARIAN: Rule[] = [
  r('magyarorsz[áa]g\\p{L}*', 'Hungary'), r('budapest\\p{L}*', 'Budapest'), r('debrecen\\p{L}*', 'Debrecen'),
  r('szeged\\p{L}*', 'Szeged'), r('miskolc\\p{L}*', 'Miskolc'), r('oroszorsz[áa]g\\p{L}*', 'Russia'),
  r('ukrajn[áa]\\p{L}*', 'Ukraine'), r('németorsz[áa]g\\p{L}*', 'Germany'), r('franciaorsz[áa]g\\p{L}*', 'France'),
  r('olaszorsz[áa]g\\p{L}*', 'Italy'), r('spanyolorsz[áa]g\\p{L}*', 'Spain'), r('lengyelorsz[áa]g\\p{L}*', 'Poland'),
  r('horvátorsz[áa]g\\p{L}*', 'Croatia'), r('csehorsz[áa]g\\p{L}*', 'Czechia'), r('törökorsz[áa]g\\p{L}*', 'Turkey'),
  r('görögorsz[áa]g\\p{L}*', 'Greece'), r('nagy-britanni\\p{L}*|egyesült\\s+királyság\\p{L}*', 'United Kingdom'),
  r('egyesült\\s+államok\\p{L}*', 'United States'), cs('USA\\p{L}*|USA-\\p{L}+', 'United States'),
  r('kín[áa](?:ban|ba|ból|nak|val|hoz|tól)?|kínai\\p{L}*', 'China'), r('izrael\\p{L}*', 'Israel'), r('ir[áa]n(?:ban|ba|ból|nal|i|nak)?', 'Iran'),
  r('szerbi[áa]\\p{L}*', 'Serbia'), r('románi[áa]\\p{L}*', 'Romania'), r('szlováki[áa]\\p{L}*', 'Slovakia'),
  r('ausztri[áa]\\p{L}*', 'Austria'), r('japán\\p{L}*', 'Japan'), r('brüsszel\\p{L}*', 'Brussels'),
  r('moszkv[áa]\\p{L}*', 'Moscow'), r('kijev\\p{L}*', 'Kyiv'), r('bécs\\p{L}*', 'Vienna'),
  r('fehér\\s+ház\\p{L}*', 'White House'), r('kreml\\p{L}*', 'Kremlin'),
  r('orosz\\p{L}*', 'Russian'), r('ukrán\\p{L}*', 'Ukrainian'), r('amerikai\\p{L}*', 'United States'),
]

const CZECH: Rule[] = [
  r('česk(?:o|a|u|em)|česk(?:á|é|ou)\\s+republi(?:ka|ky|ce|ku|kou)', 'Czechia'), r('prah(?:a|y|u|ou)|praze', 'Prague'),
  r('brn(?:o|a|ě|em)', 'Brno'), r('ostrav(?:a|y|ě|u|ou)', 'Ostrava'), r('plz(?:eň|ně|ni|ní)', 'Plzen'),
  r('slovensk(?:o|a|u|em)', 'Slovakia'), r('rusk(?:o|a|u|em)', 'Russia'), r('ukrajin(?:a|y|ě|u|ou)', 'Ukraine'),
  r('německ(?:o|a|u|em)', 'Germany'), r('rakousk(?:o|a|u|em)', 'Austria'), r('polsk(?:o|a|u|em)', 'Poland'),
  r('maďarsk(?:o|a|u|em)', 'Hungary'), r('franci(?:e|i)', 'France'), r('itáli(?:e|i)', 'Italy'),
  r('španělsk(?:o|a|u|em)', 'Spain'), r('(?:velk(?:á|é|ou)\\s+)?británi(?:e|i)', 'United Kingdom'),
  r('spojen(?:é|ých|ým)\\s+stát(?:y|ů|ech|ům)', 'United States'), cs('USA', 'United States'), r('čín(?:a|y|ě|u|ou)', 'China'),
  r('izrael(?:e|i|em)?', 'Israel'), r('írán(?:u|em)?', 'Iran'), r('moskv(?:a|y|ě|u|ou)', 'Moscow'),
  r('kyjev(?:a|ě|em)?', 'Kyiv'), r('brusel(?:u|em)?', 'Brussels'), r('bíl(?:ý|ého|ém)\\s+d(?:ům|omu|omě)', 'White House'),
  r('krem(?:l|lu)', 'Kremlin'), r('rusk(?:ý|á|é|ých|ou|ého|ému|ým|ými)', 'Russian'),
  r('ukrajinsk\\p{L}*', 'Ukrainian'), r('americk\\p{L}*', 'United States'), r('čínsk\\p{L}*', 'Chinese'),
  r('izraelsk\\p{L}*', 'Israeli'),
]

// ("AS" is the US, but "AS Roma" and "AS Monaco" are clubs: Dec 8, 2026, two Indonesian outlets' Roma-Sporting match sat in the US)
const INDONESIAN: Rule[] = [
  r('amerika\\s+serikat', 'United States'), cs('AS(?!\\s+(?:Roma|Monaco|Nancy|Cannes|Saint-[EÉ]tienne|Tren[cč][ií]n|Trencin))', 'United States'), r('tiongkok|cina', 'China'), r('jepang', 'Japan'),
  r('korea\\s+selatan', 'South Korea'), r('korea\\s+utara', 'North Korea'), r('rusia', 'Russia'), r('ukraina', 'Ukraine'),
  r('inggris', 'United Kingdom'), r('prancis', 'France'), r('jerman', 'Germany'), r('belanda', 'Netherlands'),
  r('italia', 'Italy'), r('spanyol', 'Spain'), r('arab\\s+saudi', 'Saudi Arabia'), r('mesir', 'Egypt'), r('turki', 'Turkey'),
  r('irak', 'Iraq'), r('suriah', 'Syria'), r('palestina', 'Palestine'), r('yordania', 'Jordanian'),
  r('uni\\s+emirat\\s+arab', 'United Arab Emirates'), r('filipina', 'Philippines'), r('singapura', 'Singapore'),
  r('kamboja', 'Cambodia'), r('selandia\\s+baru', 'New Zealand'), r('afganistan', 'Afghanistan'),
  r('gedung\\s+putih', 'White House'),
]

const UKRAINIAN: Rule[] = [
  r('(?:х)?ормуз(?:ьк(?:а|ій|ої|у|ою|им|ого)\\s+протоц(?:і|а|и|у|ою)|(?:а|і|у|ом)?)', 'Strait of Hormuz'),
  // Nov 24, 2026 live read: three Ukrainian outlets' "Зеленський підтвердив удар ... у Фінській затоці" sat at Ukraine (the first country named); the water is where the story is
  r('фінськ(?:а|ій|ої|у|ою)\\s+затоц(?:і|а|и|у|ею)', 'in the Gulf of Finland'),
  r('україн(?:а|и|і|у|ою)', 'Ukraine'), r('ки(?:їв|єва|єву|єві|євом)|київщин\\p{L}*', 'Kyiv'), r('харк(?:ів|ова|ову|ові|овом)', 'Kharkiv'),
  r('одес(?:а|и|і|у|ою)', 'Odesa'), r('льв(?:ів|ова|ову|ові|овом)', 'Lviv'), r('дніпр(?:о|а|і|ом)', 'Dnipro'),
  r('запоріжж(?:я|і|ям)', 'Zaporizhzhia'), r('херсон(?:а|і|у|ом)?', 'Kherson'), r('донецьк(?:а|у|ом)?', 'Donetsk'),
  r('луганськ(?:а|у|ом)?', 'Luhansk'), r('донбас(?:у|і)?', 'Donbas'), r('крим(?:у|ом)?', 'Crimea'),
  r('маріупол(?:ь|я|і)', 'Mariupol'), r('микола(?:їв|єва|єву|єві|євом)', 'Mykolaiv'), cs('Сум(?:и|ах|ам)', 'Sumy'),
  r('черніг(?:ів|ова|ову|ові|овом)', 'Chernihiv'), r('полтав(?:а|и|і|у)', 'Poltava'), r('покровськ(?:а|у)?', 'Pokrovsk'),
  r('росі(?:я|ї|ю|єю)', 'Russia'), r('москв(?:а|и|і|у|ою)', 'Moscow'), r('білорус(?:ь|і|сю)', 'Belarus'),
  cs('США', 'United States'), r('польщ(?:а|і|у|ею)', 'Poland'), r('німеччин(?:а|и|і|у|ою)', 'Germany'),
  r('франці(?:я|ї|ю|єю)', 'France'), r('британі(?:я|ї|ю|єю)', 'United Kingdom'), r('кита(?:й|ю|ї|єм)', 'China'),
  r('туреччин(?:а|и|і|у|ою)', 'Turkey'), r('іран(?:у|і|ом)?', 'Iran'), r('ізра(?:їль|їлю|їлем)', 'Israel'),
  r('угорщин(?:а|и|і|у|ою)', 'Hungary'), r('румуні(?:я|ї|ю|єю)', 'Romania'), r('молдов(?:а|и|і|у|ою)', 'Moldova'),
  r('біл(?:ий|ого|ому)\\s+д(?:ім|ому|омі)', 'White House'), r('кремл(?:ь|я|і|ем)', 'Kremlin'),
  r('вашингтон(?:а|і|у|ом)?', 'Washington'), r('брюссел(?:ь|я|і|ем)', 'Brussels'),
  // More countries and capitals (Nov 22, 2026 live read: a Ukrainian outlet's "Російський корвет «Меркурій» у Лівії" sat at
  // Ukraine, the outlet's home, because Libya was not in the list). Capitals in capitals where the word is also a name.
  // Left out: Cuba ("кубу" is a cube), "Газа" without its capital is kept, "сирі" and "ліві" alone are words.
  r('північн(?:а|ої|ій|у|ою)\\s+коре(?:я|ї|ю|єю)', 'North Korea'), cs('КНДР', 'North Korea'),
  r('південн(?:а|ої|ій|у|ою)\\s+коре(?:я|ї|ю|єю)', 'South Korea'), r('коре(?:я|ї|ю|єю)', 'South Korea'),
  r('ліві(?:я|ї|ю|єю)', 'Libya'), r('сирі(?:я|ї|ю|єю)', 'Syria'), r('судан(?:у|і|ом)?', 'Sudan'), r('єгипт(?:у|і|ом)?', 'Egypt'),
  r('ірак(?:у|і|ом)?', 'Iraq'), r('афганістан(?:у|і|ом)?', 'Afghanistan'), r('пакистан(?:у|і|ом)?', 'Pakistan'),
  r('ліван(?:у|і|ом)?', 'Lebanon'), r('ємен(?:у|і|ом)?', 'Yemen'), r('сауд(?:івськ|ськ)\\p{L}*', 'Saudi Arabia'),
  r('грузі(?:я|ї|ю|єю)', 'Republic of Georgia'), r('вірмені(?:я|ї|ю|єю)', 'Armenia'), r('азербайджан(?:у|і|ом)?', 'Azerbaijan'),
  r('казахстан(?:у|і|ом)?', 'Kazakhstan'), r('узбекистан(?:у|і|ом)?', 'Uzbekistan'),
  r('япон(?:ія|ії|ію|ією)', 'Japan'), r('інді(?:я|ї|ю|єю)', 'India'), r('австралі(?:я|ї|ю|єю)', 'Australia'),
  r('італі(?:я|ї|ю|єю)', 'Italy'), r('іспані(?:я|ї|ю|єю)', 'Spain'), r('греці(?:я|ї|ю|єю)', 'Greece'), r('кіпр(?:у|і|ом)?', 'Cyprus'),
  r('литв(?:а|и|і|у|ою)', 'Lithuania'), r('латві(?:я|ї|ю|єю)', 'Latvia'), r('естон(?:ія|ії|ію|ією)', 'Estonia'),
  r('фінлянд(?:ія|ії|ію|ією)', 'Finland'), r('швеці(?:я|ї|ю|єю)', 'Sweden'), r('норвегі(?:я|ї|ю|єю)', 'Norway'),
  r('дані(?:я|ї|ю|єю)', 'Denmark'), r('нідерланд(?:и|ів|ах|ам)', 'Netherlands'), r('бельгі(?:я|ї|ю|єю)', 'Belgium'),
  r('австрі(?:я|ї|ю|єю)', 'Austria'), r('швейцарі(?:я|ї|ю|єю)', 'Switzerland'), r('чехі(?:я|ї|ю|єю)', 'Czech Republic'),
  r('словаччин(?:а|и|і|у|ою)', 'Slovakia'), r('болгарі(?:я|ї|ю|єю)', 'Bulgaria'), r('сербі(?:я|ї|ю|єю)', 'Serbia'),
  r('хорват(?:ія|ії|ію|ією)', 'Croatia'), r('босні(?:я|ї|ю|єю)', 'Bosnia and Herzegovina'), r('косов(?:о|а|у)', 'Kosovo'),
  r('бразилі(?:я|ї|ю|єю)', 'Brazil'), r('канад(?:а|и|і|у|ою)', 'Canada'), r('мексик(?:а|и|і|у|ою)', 'Mexico'),
  r('аргентин(?:а|и|і|у|ою)', 'Argentina'), r('венесуел(?:а|и|і|у|ою)', 'Venezuela'),
  r('єрусалим(?:а|і|у|ом)?', 'Jerusalem'), r('тегеран(?:а|і|у|ом)?', 'Tehran'), r('лондон(?:а|і|у|ом)?', 'London'),
  r('париж(?:а|і|у|ем)?', 'Paris'), r('берлін(?:а|і|у|ом)?', 'Berlin'), cs('Рим(?:у|і|ом)?', 'Rome'),
  r('мадрид(?:а|і|у|ом)?', 'Madrid'), r('пекін(?:а|і|у|ом)?', 'Beijing'), r('токіо', 'Tokyo'), r('анкар(?:а|и|і|у|ою)', 'Ankara'),
  r('стамбул(?:а|і|у|ом)?', 'Istanbul'), r('антал(?:ія|ії|ію|ією)', 'Antalya'), r('каїр(?:а|і|у|ом)?', 'Cairo'),
  r('дамаск(?:а|і|у|ом)?', 'Damascus'), r('багдад(?:а|і|у|ом)?', 'Baghdad'), r('тбілісі', 'Tbilisi'), r('баку', 'Baku'),
  r('вільнюс(?:а|і|у|ом)?', 'Vilnius'), r('варшав(?:а|и|і|у|ою)', 'Warsaw'), r('праг(?:а|и|і|у|ою)|празі', 'Prague'),
  r('будапешт(?:а|і|у|ом)?', 'Budapest'), r('бухарест(?:а|і|у|ом)?', 'Bucharest'), r('белград(?:а|і|у|ом)?', 'Belgrade'),
  r('нью-йорк(?:а|у|ом)?', 'New York'), r('сеул(?:а|і|у|ом)?', 'Seoul'), r('тель-авів(?:а|і|у|ом)?', 'Tel Aviv'),
  // Dec 6, 2026 live read: UNN's "Хусити атакували ... Al Faisaliah Tower у Ер-Ріяді" sat at Tehran (Riyadh was not in the list)
  r('(?:ер-)?ріяд(?:а|і|у|ом)?', 'Riyadh'), r('джидд(?:а|и|і|у|ою)', 'Jeddah'), r('дубай|дубаї|дубая', 'Dubai'),
  r('абу-дабі', 'Abu Dhabi'), r('бейрут(?:а|і|у|ом)?', 'Beirut'), r('амман(?:а|і|у|ом)?', 'Amman'),
  r('сектор(?:а|і|у|ом)?\\s+газ(?:а|и|і)', 'Gaza'), cs('Газ(?:а|и)', 'Gaza'),
  // Dec 8, 2026 map sweep: the regions ("Харківська область", "на Сумщині") and the towns the war news names, with the
  // changes Ukrainian makes inside a name ("Кривий Ріг", "у Кривому Розі"; "Тернопіль", "у Тернополі"; "Горлівка", "у
  // Горлівці"), and Russia's towns that Ukrainian outlets report strikes on. Before, only 12 of Ukraine's 100 biggest
  // places were found in Ukrainian. "Рівне" (also "even"), "Буча" (also "a fuss") and "Ізюм" (also raisins) as written.
  r('донецьк(?:а|ої|ій|у|ою)\\s+област\\p{L}*|донеччин\\p{L}*', 'Donetsk'), r('луганськ(?:а|ої|ій|у|ою)\\s+област\\p{L}*|луганщин\\p{L}*', 'Luhansk'),
  r('харківськ(?:а|ої|ій|у|ою)\\s+област\\p{L}*|харківщин\\p{L}*', 'Kharkiv'), r('сумськ(?:а|ої|ій|у|ою)\\s+област\\p{L}*|сумщин\\p{L}*', 'Sumy'),
  r('чернігівськ(?:а|ої|ій|у|ою)\\s+област\\p{L}*|чернігівщин\\p{L}*', 'Chernihiv'), r('полтавськ(?:а|ої|ій|у|ою)\\s+област\\p{L}*|полтавщин\\p{L}*', 'Poltava'),
  r('дніпропетровськ(?:а|ої|ій|у|ою)\\s+област\\p{L}*|дніпропетровщин\\p{L}*|дніпровщин\\p{L}*', 'Dnipro'),
  r('запорізьк(?:а|ої|ій|у|ою)\\s+област\\p{L}*|запоріжжі|запоріжж(?:я|ям)', 'Zaporizhzhia'),
  r('херсонськ(?:а|ої|ій|у|ою)\\s+област\\p{L}*|херсонщин\\p{L}*', 'Kherson'), r('миколаївськ(?:а|ої|ій|у|ою)\\s+област\\p{L}*|миколаївщин\\p{L}*', 'Mykolaiv'),
  r('одеськ(?:а|ої|ій|у|ою)\\s+област\\p{L}*|одещин\\p{L}*', 'Odesa'), r('київськ(?:а|ої|ій|у|ою)\\s+област\\p{L}*', 'Kyiv'),
  r('житомирськ(?:а|ої|ій|у|ою)\\s+област\\p{L}*|житомирщин\\p{L}*', 'Zhytomyr'), r('вінницьк(?:а|ої|ій|у|ою)\\s+област\\p{L}*|вінниччин\\p{L}*', 'Vinnytsia'),
  r('черкаськ(?:а|ої|ій|у|ою)\\s+област\\p{L}*|черкащин\\p{L}*', 'Cherkasy'), r('кіровоградськ(?:а|ої|ій|у|ою)\\s+област\\p{L}*|кіровоградщин\\p{L}*', 'Kirovohrad'),
  r('хмельницьк(?:а|ої|ій|у|ою)\\s+област\\p{L}*|хмельниччин\\p{L}*', 'Khmelnytskyi'), r('рівненськ(?:а|ої|ій|у|ою)\\s+област\\p{L}*|рівненщин\\p{L}*', 'Rivne'),
  r('волинськ(?:а|ої|ій|у|ою)\\s+област\\p{L}*|волин(?:ь|і|ню)', 'Volyn'), r('тернопільськ(?:а|ої|ій|у|ою)\\s+област\\p{L}*|тернопільщин\\p{L}*', 'Ternopil'),
  r('львівськ(?:а|ої|ій|у|ою)\\s+област\\p{L}*|львівщин\\p{L}*', 'Lviv'), r('івано-франківськ(?:а|ої|ій|у|ою)\\s+област\\p{L}*|прикарпатт(?:я|і|ям)', 'Ivano-Frankivsk'),
  r('закарпатськ(?:а|ої|ій|у|ою)\\s+област\\p{L}*|закарпатт(?:я|і|ям)', 'Uzhhorod'), r('чернівецьк(?:а|ої|ій|у|ою)\\s+област\\p{L}*|буковин\\p{L}*', 'Chernivtsi'),
  r('крив(?:ий|ого|ому|им)\\s+(?:ріг|рогу|розі|рогом)', 'Kryvyi Rih'), cs('Біл(?:а|ої|ій|у|ою)\\s+Церкв(?:а|и|і|у|ою)', 'Bila Tserkva'),
  r('нов(?:а|ої|ій|у|ою)\\s+каховк(?:а|и|у|ою)|нов(?:ій|ої)\\s+каховці', 'Nova Kakhovka'), r('каховк(?:а|и|у|ою)|каховці', 'Kakhovka'),
  r('час(?:ів|ового|овому|овим)\\s+яр(?:у|і|ом)?', 'Chasiv Yar'), r('кам[\'’ʼ]янц(?:я|і|ем)-подільськ\\p{L}*|кам[\'’ʼ]янець-подільськ\\p{L}*', 'Kamianets-Podilskyi'),
  r('івано-франківськ(?:а|у|ом)?', 'Ivano-Frankivsk'), r('вінниц(?:я|і|ю|ею)', 'Vinnytsia'), r('житомир(?:а|і|у|ом)?', 'Zhytomyr'),
  r('краматорськ(?:а|у|ом)?', 'Kramatorsk'), r('слов[\'’ʼ]янськ(?:а|у|ом)?', 'Sloviansk'), r('костянтинівк(?:а|и|у|ою)|костянтинівці', 'Kostiantynivka'),
  r('мирноград(?:а|і|у|ом)?', 'Myrnohrad'), r('торецьк(?:а|у|ом)?', 'Toretsk'), r('бахмут(?:а|і|у|ом)?', 'Bakhmut'),
  r('авдіївк(?:а|и|у|ою)|авдіївці', 'Avdiivka'), r('куп[\'’ʼ]янськ(?:а|у|ом)?', 'Kupiansk'), r('гуляйпол(?:е|я|і|ем)', 'Huliaipole'),
  cs('Оріхов(?:а|і|у|ом)|Оріхів', 'Orikhiv'), r('вовчанськ(?:а|у|ом)?', 'Vovchansk'), r('сіверськ(?:а|у|ом)?', 'Siversk'),
  r('сіверськодонецьк(?:а|у|ом)?|сєвєродонецьк(?:а|у|ом)?', 'Sievierodonetsk'), r('лисичанськ(?:а|у|ом)?', 'Lysychansk'),
  r('горлівк(?:а|и|у|ою)|горлівці', 'Horlivka'), r('макіївк(?:а|и|у|ою)|макіївці', 'Makiivka'), r('алчевськ(?:а|у|ом)?', 'Alchevsk'),
  r('мелітопол(?:ь|я|і|ем)', 'Melitopol'), r('бердянськ(?:а|у|ом)?', 'Berdiansk'), r('енергодар(?:а|і|у|ом)?', 'Enerhodar'),
  r('нікопол(?:ь|я|і|ем)', 'Nikopol'), cs('Марганц(?:я|і|ем)|Марганець', 'Marhanets'), r('кременчу(?:к|ка|ку|ці|ком)', 'Kremenchuk'),
  r('кропивницьк(?:ий|ого|ому|им)', 'Kropyvnytskyi'), r('очаков(?:а|і|у|ом)|очаків', 'Ochakiv'), r('ізмаїл(?:а|і|у|ом)?', 'Izmail'),
  r('луцьк(?:а|у|ом)?', 'Lutsk'), r('тернопол(?:я|і|ем)|тернопіль', 'Ternopil'), r('ужгород(?:а|і|у|ом)?', 'Uzhhorod'),
  r('чернівц(?:і|ів|ям|ях|ями)', 'Chernivtsi'), cs('(?<!Богдан\\s)Хмельницьк(?:ий|ого|ому|им)', 'Khmelnytskyi'), cs('Черкас(?:и|ах|ам)?', 'Cherkasy'),
  cs('Бровар(?:и|ах|ам|ів)', 'Brovary'), r('борисп(?:іль|оля|олі|олем)', 'Boryspil'), r('ірп(?:інь|еня|ені|енем)', 'Irpin'),
  cs('Буч(?:а|і|у|ею)', 'Bucha'), cs('Рівн(?:е|ого|ому|им)', 'Rivne'), cs('Ізюм(?:а|і|у|ом)?', 'Izium'), r('уман(?:ь|і|ню)', 'Uman'),
  r('шостк(?:а|и|у|ою)|шостці', 'Shostka'), r('охтирк(?:а|и|у|ою)|охтирці', 'Okhtyrka'), r('конотоп(?:а|і|у|ом)?', 'Konotop'),
  r('павлоград(?:а|і|у|ом)?', 'Pavlohrad'), r('ковел(?:ь|я|і|ем)', 'Kovel'), r('мукачев(?:о|а|і|ому)', 'Mukachevo'),
  r('сімферопол(?:ь|я|і|ем)', 'Simferopol'), r('севастопол(?:ь|я|і|ем)', 'Sevastopol'), r('ялт(?:а|и|і|у|ою)', 'Yalta'),
  r('феодосі(?:я|ї|ю|єю)', 'Feodosia'), r('євпаторі(?:я|ї|ю|єю)', 'Yevpatoria'), r('керч(?:і|ю|ем)?', 'Kerch'), r('джанко(?:й|я|ї|ю|єм)', 'Dzhankoi'),
  // Russia's towns in Ukrainian
  r('бєлгород(?:а|і|у|ом)?|бєлгородщин\\p{L}*|бєлгородськ\\p{L}*', 'Belgorod'), r('курськ(?:а|ої|ій|у|ою)\\s+област\\p{L}*|курськ(?:а|у|ом)?|курщин\\p{L}*', 'Kursk'),
  r('брянськ(?:а|ої|ій|у|ою)\\s+област\\p{L}*|брянськ(?:а|у|ом)?|брянщин\\p{L}*', 'Bryansk'), r('воронеж(?:а|і|у|ем)?', 'Voronezh'),
  r('ростов(?:а|і|у|ом)?-на-дону|ростов(?:а|і|у|ом)?', 'Rostov-on-Don'), r('новоросійськ(?:а|у|ом)?', 'Novorossiysk'), r('туапсе', 'Tuapse'),
  r('краснодар(?:а|і|у|ом)?|краснодарськ(?:ий|ого|ому|им)\\s+кра(?:й|ю|ї|єм)', 'Krasnodar'), r('таганрог(?:а|і|у|ом)?', 'Taganrog'),
  r('саратов(?:а|і|у|ом)?', 'Saratov'), cs('Енгельс(?:а|і|у|ом)?', 'Engels air base'), r('смоленськ(?:а|у|ом)?', 'Smolensk'),
  r('липецьк(?:а|у|ом)?', 'Lipetsk'), r('тамбов(?:а|і|у|ом)?', 'Tambov'), r('рязан(?:ь|і|ню)', 'Ryazan'), r('калуг(?:а|и|у|ою)|калузі', 'Kaluga'),
  cs('Казан(?:ь|і|ню)', 'Kazan'), r('волгоград(?:а|і|у|ом)?', 'Volgograd'), r('астрахан(?:ь|і|ню)', 'Astrakhan'),
  r('(?:санкт-)?петербург(?:а|і|у|ом)?', 'Saint Petersburg'), r('мурманськ(?:а|у|ом)?', 'Murmansk'), r('єйськ(?:а|у|ом)?', 'Yeysk'),
  r('приморсько-ахтарськ(?:а|у|ом)?', 'Primorsko-Akhtarsk'), r('міллеров(?:о|е|ого|ому)', 'Millerovo'), r('морозовськ(?:а|у|ом)?', 'Morozovsk'),
  r('моздок(?:а|у|ом)?', 'Mozdok'), r('усть-луз(?:і)|усть-луг(?:а|и|у|ою)', 'Ust-Luga'), r('кириш(?:і|ах|ам)', 'Kirishi'),
  r('новосибірськ(?:а|у|ом)?', 'Novosibirsk'), r('єкатеринбург(?:а|і|у|ом)?', 'Yekaterinburg'), r('челябінськ(?:а|у|ом)?', 'Chelyabinsk'),
  r('чечн(?:я|і|ю|ею)', 'Chechnya'), r('дагестан(?:у|і|ом)?', 'Dagestan'), r('татарстан(?:у|і|ом)?', 'Tatarstan'), r('башкортостан(?:у|і|ом)?|башкирі(?:я|ї|ю|єю)', 'Bashkortostan'),
  r('російськ\\p{L}*', 'Russian'), r('українськ\\p{L}*', 'Ukrainian'), r('американськ\\p{L}*', 'United States'),
]

/**
 * Greek, Korean, Urdu, Persian and Vietnamese (Nov 18, 2026; Devon: "we need to add more language coverage").
 *
 * Greek is read without its accents (greekPlain: "Ελλάδα", "ΕΛΛΑΔΑ" and "ελλαδα" are one word to these rules) and
 * declines its names ("της Ελλάδας", "στην Κύπρο", "του Κιέβου"). Left out: "Κάιρο" (Cairo; "καιρό" is the weather),
 * "Μακεδονία" alone (a Greek region; North Macedonia is "Βόρεια Μακεδονία" or "Σκόπια"); "Κίνα" only with its capital
 * ("κινά" is "moves"). Rhodes and Ioannina, which the place-finder doesn't know by name, count for Greece.
 */
const GREEK: Rule[] = [
  // Dec 24, 2026 (the stats chat's no-country read, claude/no-country-dec24.md; Devon, 2:29 PM ET: "Proceed on 1 and 2"): Attica and its suburbs ("Αυτοκίνητο παρέσυρε γυναίκα στον Άλιμο") and more towns
  r('αττικ(?:η|ης)', 'Athens'), r('αλιμο(?:ς|υ)?', 'Athens'), r('γλυφαδ(?:α|ας)', 'Athens'), r('περιστερι(?:ου)?', 'Athens'),
  r('μαρουσι(?:ου)?', 'Athens'), r('κηφισι(?:α|ας)', 'Athens'), r('πειραια', 'Piraeus'), r('βολο(?:ς|υ)', 'Volos'),
  r('καλαματ(?:α|ας)', 'Kalamata'), r('χανι(?:α|ων)', 'Crete'), r('καβαλ(?:α|ας)', 'Kavala'), r('ξανθ(?:η|ης)', 'Xanthi'),
  r('κομοτην(?:η|ης)', 'Greece'), r('σερρ(?:ες|ων)', 'Greece'), r('τρικαλ(?:α|ων)', 'Greece'), r('χαλκιδ(?:α|ας)', 'Chalkida'),
  r('αλεξανδρουπολ(?:η|ης)', 'Alexandroupoli'), r('ρεθυμν(?:ο|ου)', 'Crete'), r('ευβοι(?:α|ας)', 'Greece'),
  // Nov 24, 2026 live read: "Ζελένσκι: Η Ουκρανία πίσω από την επίθεση ... στον Κόλπο της Φινλανδίας" (tanea) sat at Ukraine; the water is where the story is
  r('κολπ(?:ο|ου)\\s+(?:της\\s+)?φινλανδι(?:ας|α)', 'in the Gulf of Finland'),
  r('ελλαδ(?:α|ας|ος)|ελληνικ\\p{L}*', 'Greece'), r('αθην(?:α|ας|ων)', 'Athens'), r('θεσσαλονικ(?:η|ης)', 'Thessaloniki'),
  r('πειραι(?:ας|α|ως)', 'Piraeus'), r('πατρ(?:α|ας|ων)', 'Patras'), r('κρητ(?:η|ης)', 'Crete'), r('ροδο(?:ς|υ)?', 'Greece'),
  r('ηρακλει(?:ο|ου)', 'Heraklion'), r('λαρισ(?:α|ας|ης)', 'Larissa'), r('ιωαννιν(?:α|ων)', 'Greece'),
  r('λεσβο(?:ς|υ)?', 'Lesbos'), r('κερκυρ(?:α|ας)', 'Corfu'), r('σαντοριν(?:η|ης)', 'Santorini'),
  r('κυπρ(?:ος|ου|ο)|κυπριακ\\p{L}*', 'Cyprus'), r('λευκωσι(?:α|ας)', 'Nicosia'), r('λεμεσ(?:ος|ου|ο)', 'Limassol'),
  r('λαρνακ(?:α|ας)', 'Larnaca'), r('παφ(?:ος|ου|ο)', 'Paphos'), r('αμμοχωστ(?:ος|ου|ο)', 'Famagusta'),
  r('τουρκι(?:α|ας)|τουρκικ\\p{L}*|τουρκ(?:ος|οι|ων)', 'Turkey'), r('αγκυρ(?:α|ας)', 'Ankara'),
  r('κωνσταντινουπολ(?:η|ης)|ισταμπουλ', 'Istanbul'), r('ρωσι(?:α|ας)|ρωσικ\\p{L}*|ρωσ(?:οι|ων)', 'Russia'),
  r('μοσχ(?:α|ας)', 'Moscow'), r('κρεμλιν(?:ο|ου)', 'Kremlin'), r('ουκρανι(?:α|ας)|ουκρανικ\\p{L}*|ουκραν(?:οι|ων)', 'Ukraine'),
  r('κιεβ(?:ο|ου)', 'Kyiv'), r('ηπα', 'United States'), r('αμερικ(?:η|ης)|αμερικαν\\p{L}*', 'United States'),
  r('ουασιγκτον', 'Washington'), r('λευκ(?:ος|ου|ο)\\s+οικ(?:ος|ου|ο)', 'White House'),
  cs('Κιν(?:α|ας)|ΚΙΝ(?:Α|ΑΣ)', 'China'), r('κινεζ\\p{L}*', 'China'), r('πεκιν(?:ο|ου)', 'Beijing'),
  r('ισραηλ|ισραηλιν\\p{L}*', 'Israel'), r('ιερουσαλημ', 'Jerusalem'), r('τελ\\s+αβιβ', 'Tel Aviv'),
  r('ιραν|ιρανικ\\p{L}*|ιραν(?:οι|ων)', 'Iran'), r('τεχεραν(?:η|ης)?', 'Tehran'), r('γαζ(?:α|ας)', 'Gaza'),
  r('παλαιστιν(?:η|ης)', 'Palestine'), r('λιβαν(?:ος|ου|ο)', 'Lebanon'), r('συρι(?:α|ας)', 'Syria'),
  r('αιγυπτ(?:ος|ου|ο)', 'Egypt'), r('ιρακ', 'Iraq'), r('σαουδικ(?:η|ης)\\s+αραβι(?:α|ας)', 'Saudi Arabia'),
  r('ιορδανι(?:α|ας)', 'Jordanian'), r('λιβυ(?:η|ης)', 'Libya'), r('γερμανι(?:α|ας)|γερμανικ\\p{L}*', 'Germany'),
  r('βερολιν(?:ο|ου)', 'Berlin'), r('γαλλι(?:α|ας)|γαλλικ\\p{L}*', 'France'), r('παρισι(?:ου)?', 'Paris'),
  r('βρετανι(?:α|ας)|βρετανικ\\p{L}*|ηνωμενο\\s+βασιλειο', 'United Kingdom'), r('λονδιν(?:ο|ου)', 'London'),
  r('ιταλι(?:α|ας)', 'Italy'), r('ισπανι(?:α|ας)', 'Spain'), r('πολωνι(?:α|ας)', 'Poland'), r('σερβι(?:α|ας)', 'Serbia'),
  r('αλβανι(?:α|ας)', 'Albania'), r('βουλγαρι(?:α|ας)', 'Bulgaria'), r('ρουμανι(?:α|ας)', 'Romania'),
  r('βορει(?:α|ας)\\s+μακεδονι(?:α|ας)|σκοπι(?:α|ων)', 'North Macedonia'), r('βρυξελλ(?:ες|ων)', 'Brussels'),
  r('ιαπωνι(?:α|ας)', 'Japan'), r('ινδι(?:α|ας)', 'India'), r('βορει(?:α|ας)\\s+κορε(?:α|ας)', 'North Korea'),
  r('νοτι(?:α|ας)\\s+κορε(?:α|ας)', 'South Korea'), r('βενεζουελ(?:α|ας)', 'Venezuela'), r('αρμενι(?:α|ας)', 'Armenia'),
  r('αφγανισταν', 'Afghanistan'), r('πακισταν', 'Pakistan'),
  // Nov 20, 2026 (Greek round 2): a "Γουατεμάλα: ... από τις ΗΠΑ" story sat at Washington and the Los Angeles and
  // San Francisco floods at Washington too: the list above knew 70 names and no Latin America, Africa south of Libya,
  // Gulf state other than Saudi Arabia, or American city. Left out: "Κούβα" and "Περού" in lower case ("κουβά" is
  // a bucket), "Σόφια" (a first name), "Γεωργία" (the American state as often as the country).
  r('γουατεμαλ(?:α|ας)', 'Guatemala'), r('μεξικ(?:ο|ου)|μεξικαν\\p{L}*', 'Mexico'), r('βραζιλι(?:α|ας)|βραζιλιαν\\p{L}*', 'Brazil'),
  r('αργεντιν(?:η|ης)', 'Argentina'), r('χιλη(?:ς)?', 'Chile'), r('κολομβι(?:α|ας)', 'Colombia'), cs('Περου|ΠΕΡΟΥ', 'Peru'),
  cs('Κουβα|ΚΟΥΒΑ', 'Cuba'), r('καναδ(?:ας|α|ου)', 'Canada'), r('αυστραλι(?:α|ας)', 'Australia'),
  r('νιγηρι(?:α|ας)', 'Nigeria'), r('κενυα(?:ς)?', 'Kenya'), r('αιθιοπι(?:α|ας)', 'Ethiopia'),
  r('νοτι(?:ο|ου)\\s+σουδαν', 'South Sudan'), r('σουδαν', 'Sudan'), r('υεμεν(?:η|ης)', 'Yemen'),
  cs('Κατ[αά]ρ|ΚΑΤΑΡ', 'Qatar'), r('κουβειτ', 'Kuwait'), cs('Ομαν|ΟΜΑΝ', 'Oman'), r('εμιρατ(?:α|ων)', 'United Arab Emirates'),
  r('ντουμπαι', 'Dubai'), r('ταιβαν', 'Taiwan'), r('φιλιππιν(?:ες|ων)', 'Philippines'), r('ινδονησι(?:α|ας)', 'Indonesia'),
  r('μπαγκλαντες', 'Bangladesh'), r('καζακσταν', 'Kazakhstan'), r('αζερμπαιτζαν', 'Azerbaijan'),
  r('ιρλανδι(?:α|ας)', 'Ireland'), r('σουηδι(?:α|ας)', 'Sweden'), r('νορβηγι(?:α|ας)', 'Norway'),
  r('φινλανδι(?:α|ας)', 'Finland'), r('δανι(?:α|ας)', 'Denmark'), r('ολλανδι(?:α|ας)', 'Netherlands'),
  r('βελγι(?:ο|ου)', 'Belgium'), r('αυστρι(?:α|ας)', 'Austria'), r('ελβετι(?:α|ας)', 'Switzerland'),
  r('ουγγαρι(?:α|ας)', 'Hungary'), r('τσεχι(?:α|ας)', 'Czechia'), r('κροατι(?:α|ας)', 'Croatia'),
  r('βοσνι(?:α|ας)', 'Bosnia'), r('μαυροβουνι(?:ο|ου)', 'Montenegro'), r('κοσοβ(?:ο|ου)', 'Kosovo'),
  r('μολδαβι(?:α|ας)', 'Moldova'), r('λευκορωσι(?:α|ας)', 'Belarus'),
  r('ουασινγκτον', 'Washington'), r('λος\\s+αντζελες', 'Los Angeles'), r('σαν\\s+φρανσισκο', 'San Francisco'),
  r('νε(?:α|ας)\\s+υορκ(?:η|ης)', 'New York'), r('σικαγ(?:ο|ου)', 'Chicago'), r('μαιαμι', 'Miami'),
  r('τεξας', 'Texas'), r('καλιφορνι(?:α|ας)', 'California'), r('φλοριντα', 'Florida'), r('λας\\s+βεγκας', 'Las Vegas'),
  r('βοστων(?:η|ης)', 'Boston'), r('βηρυτ(?:ος|ου|ο)', 'Beirut'), r('δαμασκ(?:ος|ου|ο)', 'Damascus'),
  r('βαγδατ(?:η|ης)', 'Baghdad'), r('ριαντ', 'Riyadh'), r('δελχι', 'Delhi'), r('τοκιο', 'Tokyo'), r('σεουλ', 'Seoul'),
  r('μαδριτ(?:η|ης)', 'Madrid'), r('ρωμ(?:η|ης)', 'Rome'), r('βιεννη(?:ς)?', 'Vienna'), r('βαρσοβι(?:α|ας)', 'Warsaw'),
  r('βελιγραδι(?:ου)?', 'Belgrade'), r('τιρανα', 'Tirana'), r('βουκουρεστι(?:ου)?', 'Bucharest'),
  r('πραγα(?:ς)?', 'Prague'), r('στοκχολμ(?:η|ης)', 'Stockholm'), r('οδησσ(?:ος|ου|ο)', 'Odesa'),
  r('χαρκοβ(?:ο|ου)', 'Kharkiv'), r('ντονετσκ', 'Donetsk'),
  // Dec 3, 2026 live read: skai.gr's "Πλημμύρες στα Ιμαλάια: Το Νεπάλ ανακηρύσσει νεκρούς ..." and "Πρώην δήμαρχος ...
  // επανεκλέγεται στον Ισημερινό" (Ecuador) had no pin: the lists above stop at 130 names and skip Nepal, the Andes,
  // Central America, most of Africa, South-East Asia and the Baltics. "Ισημερινός" only with a capital (the equator is
  // lower case); "Γεωργία", "Αϊτή" and "Κονγκό" left out (a US state, a word, two countries).
  r('νεπαλ', 'Nepal'), cs('Ισημερινο(?:ς|υ)?|ΙΣΗΜΕΡΙΝΟΣ', 'Ecuador'), r('βολιβι(?:α|ας)', 'Bolivia'),
  r('παραγουα(?:η|ης)', 'Paraguay'), r('ουρουγουα(?:η|ης)', 'Uruguay'), r('παναμ(?:ας|α)', 'Panama'),
  r('ονδουρ(?:α|ας)', 'Honduras'), r('νικαραγουα', 'Nicaragua'), r('κοστα\\s+ρικα', 'Costa Rica'),
  r('μαροκ(?:ο|ου)', 'Morocco'), r('αλγερι(?:α|ας)', 'Algeria'), r('τυνησι(?:α|ας)', 'Tunisia'),
  r('σομαλι(?:α|ας)', 'Somalia'), r('τανζανι(?:α|ας)', 'Tanzania'), r('ουγκαντ(?:α|ας)', 'Uganda'),
  r('γκανα', 'Ghana'), r('καμερουν', 'Cameroon'), r('ρουαντ(?:α|ας)', 'Rwanda'), r('ζιμπαμπουε', 'Zimbabwe'),
  r('νοτι(?:α|ας)\\s+αφρικ(?:η|ης)', 'South Africa'), r('νε(?:α|ας)\\s+ζηλανδι(?:α|ας)', 'New Zealand'),
  r('ταιλανδ(?:η|ης)', 'Thailand'), r('βιετναμ', 'Vietnam'), r('καμποτζ(?:η|ης)', 'Cambodia'),
  r('μιανμαρ', 'Myanmar'), r('σρι\\s+λανκα', 'Sri Lanka'), r('μογγολι(?:α|ας)', 'Mongolia'),
  r('πορτογαλι(?:α|ας)', 'Portugal'), r('ισλανδι(?:α|ας)', 'Iceland'), r('μαλτ(?:α|ας)', 'Malta'),
  r('λιθουανι(?:α|ας)', 'Lithuania'), r('λετονι(?:α|ας)', 'Latvia'), r('εσθονι(?:α|ας)', 'Estonia'),
  r('σλοβακι(?:α|ας)', 'Slovakia'), r('σλοβενι(?:α|ας)', 'Slovenia'),
]

/** Greek without its accents, for the rules above to read ("Ελλάδας" as "Ελλαδας") */
export function greekPlain(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC')
}

/**
 * Korean joins its particles to the name ("미국의", of the US; "중국에서", in China; "북한은"), and its people ("미국인").
 * "가자" alone is "let's go": Gaza is "가자지구". "인도" is also the pavement and humane ("인도적", "인도주의"), blanked
 * first; Indonesia before India. Vietnamese "Ý" (Italy) only with its capital and not "Ý kiến" (opinion) and its kin.
 */
const KO_END = '(?:에서는|에서도|에게서|으로는|에서|에게|으로|까지|부터|과의|와의|에선|에도|은|는|이|가|을|를|의|에|로|와|과|도|만|인|산|측|발|군|정부)?'
const ko = (stem: string, as: string): Rule => r(`(?:${stem})${KO_END}`, as)
const KOREAN: Rule[] = [
  mask('인도적|인도주의\\p{L}*'), ko('인도네시아', 'Indonesia'),
  ko('한국|대한민국|남한', 'South Korea'), ko('북한', 'North Korea'), ko('미국', 'United States'), ko('중국', 'China'),
  ko('일본', 'Japan'), ko('러시아', 'Russia'), ko('우크라이나', 'Ukraine'), ko('이란', 'Iran'), ko('이스라엘', 'Israel'),
  ko('가자지구', 'Gaza'), ko('팔레스타인', 'Palestine'), ko('레바논', 'Lebanon'), ko('시리아', 'Syria'), ko('이라크', 'Iraq'),
  ko('사우디아라비아|사우디', 'Saudi Arabia'), ko('튀르키예|터키', 'Turkey'), ko('이집트', 'Egypt'), ko('카타르', 'Qatar'),
  ko('예멘', 'Yemen'), ko('독일', 'Germany'), ko('프랑스', 'France'), ko('영국', 'United Kingdom'), ko('이탈리아', 'Italy'),
  ko('스페인', 'Spain'), ko('폴란드', 'Poland'), ko('대만', 'Taiwan'), ko('베트남', 'Vietnam'), ko('태국', 'Thailand'),
  ko('필리핀', 'Philippines'), ko('인도', 'India'), ko('파키스탄', 'Pakistan'), ko('호주', 'Australia'), ko('캐나다', 'Canada'),
  ko('멕시코', 'Mexico'), ko('브라질', 'Brazil'), ko('베네수엘라', 'Venezuela'), ko('몽골', 'Mongolia'),
  ko('싱가포르', 'Singapore'), ko('말레이시아', 'Malaysia'),
  // Nov 29, 2026: "美 LA 인근 해상서 규모 5.0 지진" (Segye) was filed at Washington. Headlines write the US as the one
  // character 美 (alone, not inside a Chinese word) and Los Angeles as Latin "LA" with a particle right after it.
  [/(?<!\p{Script=Han})美(?=[\s·,'"‘’“”]|$)/gu, ' United States '],
  [/(?<![\p{L}\p{N}])LA(?![A-Za-z0-9])/gu, ' Los Angeles '],
  ko('서울', 'Seoul'), ko('부산', 'Busan'), ko('인천', 'Incheon'), ko('대구', 'Daegu'), ko('광주', 'Gwangju'),
  ko('대전', 'Daejeon'), ko('울산', 'Ulsan'), ko('제주', 'Jeju'), ko('평양', 'Pyongyang'), ko('베이징|북경', 'Beijing'),
  ko('상하이', 'Shanghai'), ko('홍콩', 'Hong Kong'), ko('도쿄', 'Tokyo'), ko('오사카', 'Osaka'), ko('워싱턴', 'Washington'),
  ko('백악관', 'White House'), ko('모스크바', 'Moscow'), ko('크렘린', 'Kremlin'), ko('키이우|키예프', 'Kyiv'),
  ko('예루살렘', 'Jerusalem'), ko('테헤란', 'Tehran'), ko('브뤼셀', 'Brussels'), ko('런던', 'London'), ko('베를린', 'Berlin'),
  // Dec 24, 2026 (the stats chat's no-country read, claude/no-country-dec24.md; Devon, 2:29 PM ET: "Proceed on 1 and 2"): chosun's and others' "그리스" (Greece) named no place; the country list was partial
  ko('그리스', 'Greece'), ko('네덜란드', 'Netherlands'), ko('벨기에', 'Belgium'), ko('스위스', 'Switzerland'), ko('오스트리아', 'Austria'),
  ko('스웨덴', 'Sweden'), ko('노르웨이', 'Norway'), ko('덴마크', 'Denmark'), ko('핀란드', 'Finland'), ko('헝가리', 'Hungary'),
  ko('체코', 'Czech Republic'), ko('루마니아', 'Romania'), ko('불가리아', 'Bulgaria'), ko('세르비아', 'Serbia'), ko('아일랜드', 'Ireland'),
  ko('포르투갈', 'Portugal'), ko('뉴질랜드', 'New Zealand'), ko('아르헨티나', 'Argentina'), ko('칠레', 'Chile'), ko('콜롬비아', 'Colombia'),
  ko('페루', 'Peru'), ko('쿠바', 'Cuba'), ko('남아공|남아프리카공화국', 'South Africa'), ko('나이지리아', 'Nigeria'), ko('케냐', 'Kenya'),
  ko('에티오피아', 'Ethiopia'), ko('아프가니스탄', 'Afghanistan'), ko('방글라데시', 'Bangladesh'), ko('미얀마', 'Myanmar'),
  ko('캄보디아', 'Cambodia'), ko('라오스', 'Laos'), ko('네팔', 'Nepal'), ko('스리랑카', 'Sri Lanka'), ko('카자흐스탄', 'Kazakhstan'),
  ko('우즈베키스탄', 'Uzbekistan'), ko('아랍에미리트', 'United Arab Emirates'), ko('쿠웨이트', 'Kuwait'), ko('요르단', 'Jordanian'),
  ko('리비아', 'Libya'), ko('모로코', 'Morocco'), ko('알제리', 'Algeria'), ko('튀니지', 'Tunisia'), ko('그린란드', 'Greenland'),
  ko('파리', 'Paris'), ko('로마', 'Rome'), ko('뉴욕', 'New York'), ko('타이베이', 'Taipei'), ko('하노이', 'Hanoi'), ko('방콕', 'Bangkok'),
  ko('수원', 'Suwon'), ko('창원', 'Changwon'), ko('청주', 'Cheongju'), ko('전주시', 'Jeonju'), ko('포항', 'Pohang'), ko('성남', 'Seongnam'),
  ko('천안시', 'South Korea'), ko('김해시', 'South Korea'), ko('세종시', 'Sejong'),  // (고양 is also 고양이, a cat; 용인 and 전주 are words too)
  ko('경기도', 'South Korea'), ko('강원도|강원', 'South Korea'), ko('충청북도|충북|충청남도|충남', 'South Korea'),
  ko('전라북도|전북|전라남도|전남', 'South Korea'), ko('경상북도|경북|경상남도|경남', 'South Korea'),
]

/**
 * Urdu and Persian are read like Arabic (arabicPlain: no vowel marks; آ as ا), with their own letters folded to one
 * spelling (urduPersianPlain: Arabic ي and ك as ی and ک, which some of their sites type). Urdu's little words stand
 * apart ("پاکستان میں", "امریکا کے"); its peoples end in ی ("پاکستانی", "بھارتی"). Left out: Urdu "شام" (Syria, also
 * evening), "چینی" (Chinese, also sugar) and "بے چین" (restless, not China); Persian "هند" is India.
 */
const URDU: Rule[] = ([
  mask('بے\\s?چین(?:ی)?|سکون\\s+و\\s+چین|چین\\s+و\\s+سکون'),
  r('پاکستان(?:ی)?', 'Pakistan'), r('اسلام\\s?آباد', 'Islamabad'), r('کراچی', 'Karachi'), r('لاہور', 'Lahore'),
  r('پشاور', 'Peshawar'), r('کوئٹہ', 'Quetta'), r('راولپنڈی', 'Rawalpindi'), r('ملتان', 'Multan'), r('فیصل\\s?آباد', 'Faisalabad'),
  r('گوادر', 'Gwadar'), r('بلوچستان', 'Balochistan'), r('خیبر\\s+پختونخوا', 'Khyber Pakhtunkhwa'), r('سندھ', 'Sindh'),
  r('گلگت(?:[-\\s]بلتستان)?', 'Gilgit'), r('بھارت(?:ی)?|ہندوستان(?:ی)?', 'India'),
  r('نئی\\s+دہلی|دہلی', 'New Delhi'), r('ممبئی', 'Mumbai'), r('افغانستان|افغان', 'Afghanistan'), r('کابل', 'Kabul'),
  r('ایران(?:ی)?', 'Iran'), r('تہران', 'Tehran'), r('چین', 'China'), r('بیجنگ', 'Beijing'),
  r('امریکا|امریکہ|امریکی', 'United States'), r('واشنگٹن', 'Washington'), r('وائٹ\\s+ہاؤس', 'White House'),
  r('روس(?:ی)?', 'Russia'), r('ماسکو', 'Moscow'), r('یوکرین(?:ی)?', 'Ukraine'), r('اسرائیل(?:ی)?', 'Israel'),
  r('غزہ', 'Gaza'), r('فلسطین(?:ی)?', 'Palestine'), r('سعودی\\s+عرب|سعودی', 'Saudi Arabia'), r('قطر', 'Qatar'),
  r('متحدہ\\s+عرب\\s+امارات', 'United Arab Emirates'), r('دبئی', 'Dubai'), r('ترکی', 'Turkey'), r('مصر', 'Egypt'),
  r('عراق', 'Iraq'), r('لبنان', 'Lebanon'), r('یمن', 'Yemen'), r('برطانیہ|برطانوی', 'United Kingdom'), r('لندن', 'London'),
  r('فرانس', 'France'), r('جرمنی', 'Germany'), r('جاپان', 'Japan'), r('بنگلہ\\s?دیش', 'Bangladesh'), r('ڈھاکہ', 'Dhaka'),
  r('سری\\s?لنکا', 'Sri Lanka'), r('نیپال', 'Nepal'),
  // Dec 7, 2026: a US jet down near Hormuz (Public News) sat at Washington
  r('ہرمز', 'Hormuz'),
  // Dec 8, 2026 map sweep: Pakistan's district towns, Karachi's towns and the places the news from Balochistan and the
  // northwest names (Reko Diq, Mastung, Bajaur, Tirah, Parachinar). Before, the map found 13 of Pakistan's 100 biggest places
  // in Urdu. Left out, being words too: "قصور" (Kasur; a fault), "اٹک" (Attock; stuck), "مردان" (Mardan; men), "کرم" (Kurram;
  // kindness); Hyderabad (the map's is India's), Jhelum (the river), Mirpur (Dhaka's too).
  r('سیالکوٹ', 'Sialkot'), r('گوجرانوالہ', 'Gujranwala'), r('سرگودھا', 'Sargodha'), r('بہاولپور', 'Bahawalpur'), r('سکھر', 'Sukkur'),
  r('لاڑکانہ', 'Larkana'), r('شیخوپورہ', 'Sheikhupura'), r('رحیم\\s?یار\\s?خان', 'Rahim Yar Khan'), r('جھنگ', 'Jhang'),
  r('ڈیرہ\\s+غازی\\s+خان', 'Dera Ghazi Khan'), r('ڈیرہ\\s+اسماعیل\\s+خان', 'Dera Ismail Khan'), r('ایبٹ\\s?آباد', 'Abbottabad'),
  r('سوات', 'Swat'), r('بنوں', 'Bannu'), r('کوہاٹ', 'Kohat'), r('چترال', 'Chitral'), r('مظفر\\s?آباد', 'Muzaffarabad'), r('آزاد\\s+کشمیر', 'Muzaffarabad'),
  r('اسکردو|سکردو', 'Skardu'), r('تربت', 'Turbat'), r('پنجگور', 'Panjgur'), r('خضدار', 'Khuzdar'), r('مستونگ', 'Mastung'), r('ژوب', 'Zhob'),
  r('لورالائی', 'Loralai'), r('چاغی', 'Chagai'), r('ریکو\\s?ڈک', 'Reko Diq'), r('باجوڑ', 'Bajaur'),
  r('(?:شمالی|جنوبی)\\s+وزیرستان|وزیرستان', 'Waziristan'), r('تیراہ', 'Tirah'), r('پاراچنار', 'Parachinar'), r('چکوال', 'Chakwal'),
  r('اوکاڑہ', 'Okara'), r('ساہیوال', 'Sahiwal'), r('نواب\\s?شاہ|بینظیر\\s?آباد', 'Nawabshah'), r('میرپور\\s+خاص', 'Mirpur Khas'),
  r('تھرپارکر', 'Tharparkar'), r('بدین', 'Badin'), r('ٹھٹھہ', 'Thatta'), r('جیکب\\s?آباد', 'Jacobabad'), r('خانیوال', 'Khanewal'),
  r('مظفر\\s?گڑھ', 'Muzaffargarh'), r('پاکپتن', 'Pakpattan'), r('حافظ\\s?آباد', 'Hafizabad'), r('منڈی\\s+بہاؤالدین', 'Mandi Bahauddin'),
  r('کامونکی|کامونکے', 'Kamoke'), r('مریدکے', 'Muridke'), r('گوجرہ', 'Gojra'), r('بورے\\s?والا', 'Burewala'), r('چشتیاں', 'Chishtian'),
  r('کوٹری', 'Kotri'), r('اورنگی', 'Orangi'), r('لیاری', 'Lyari'), r('کورنگی', 'Korangi'), r('ملیر', 'Malir'), r('مینگورہ', 'Mingora'),
  r('لکی\\s+مروت', 'Lakki Marwat'), r('چارسدہ', 'Charsadda'), r('صوابی', 'Swabi'), r('مانسہرہ', 'Mansehra'),
] as Rule[]).map(([pattern, as]): Rule => [new RegExp(urduPersianPlain(pattern.source), pattern.flags), as])

const PERSIAN: Rule[] = ([
  r('ایران(?:ی)?', 'Iran'), r('تهران', 'Tehran'), r('اصفهان', 'Isfahan'), r('مشهد', 'Mashhad'), r('شیراز', 'Shiraz'),
  r('تبریز', 'Tabriz'), r('اهواز', 'Ahvaz'), r('کرمانشاه', 'Kermanshah'), r('بندر\\s?عباس', 'Bandar Abbas'),
  r('تنگه\\s+هرمز|هرمز', 'Hormuz'), r('آمریکا(?:یی)?|ایالات\\s+متحده', 'United States'), r('واشنگتن', 'Washington'),
  r('کاخ\\s+سفید', 'White House'), r('روسیه', 'Russia'), r('مسکو', 'Moscow'), r('کرملین', 'Kremlin'), r('چین', 'China'),
  r('پکن', 'Beijing'), r('اسرائیل(?:ی)?', 'Israel'), r('غزه', 'Gaza'), r('فلسطین(?:ی)?', 'Palestine'), r('لبنان', 'Lebanon'),
  r('بیروت', 'Beirut'), r('سوریه', 'Syria'), r('دمشق', 'Damascus'), r('عراق', 'Iraq'), r('بغداد', 'Baghdad'),
  r('عربستان(?:\\s+سعودی)?', 'Saudi Arabia'), r('ترکیه', 'Turkey'), r('آنکارا', 'Ankara'), r('افغانستان', 'Afghanistan'),
  r('کابل', 'Kabul'), r('هرات', 'Herat'), r('قندهار', 'Kandahar'), r('پاکستان', 'Pakistan'), r('هند', 'India'),
  r('اوکراین', 'Ukraine'), r('آلمان', 'Germany'), r('فرانسه', 'France'), r('انگلیس|بریتانیا', 'United Kingdom'),
  r('لندن', 'London'), r('پاریس', 'Paris'), r('ژاپن', 'Japan'), r('کره\\s+شمالی', 'North Korea'), r('کره\\s+جنوبی', 'South Korea'),
  r('یمن', 'Yemen'), r('قطر', 'Qatar'), r('امارات', 'United Arab Emirates'), r('بحرین', 'Bahrain'), r('کویت', 'Kuwait'),
  r('عمان', 'Oman'), r('مصر', 'Egypt'), r('جمهوری\\s+آذربایجان', 'Azerbaijan'), r('باکو', 'Baku'), r('ارمنستان', 'Armenia'),
  // Dec 8, 2026 map sweep: Iran's provinces (at their capitals) and towns, and the sites the war news names (Natanz, Fordow,
  // Kharg, Parchin). Before, the map found 19 of Iran's 100 biggest places in Persian. Not "کردستان" before Iraq ("کردستان
  // عراق", "اقلیم کردستان"), nor "ساری" (Sari; also "flowing"), "بابل" (Babol; also Babylon), "خوی" (also a temper), "کیش".
  r('کرج', 'Karaj'), r('قم', 'Qom'), r('یزد', 'Yazd'), r('کرمان', 'Kerman'), r('رشت', 'Rasht'), r('اراک', 'Arak'), r('زنجان', 'Zanjan'),
  r('همدان', 'Hamadan'), r('اردبیل', 'Ardabil'), r('قزوین', 'Qazvin'), r('ارومیه', 'Urmia'), r('سنندج', 'Sanandaj'),
  r('خرم[\u200c\\s]?آباد', 'Khorramabad'), r('بوشهر', 'Bushehr'), r('زاهدان', 'Zahedan'), r('بیرجند', 'Birjand'), r('گرگان', 'Gorgan'),
  r('یاسوج', 'Yasuj'), r('شهرکرد', 'Shahrekord'), r('بجنورد', 'Bojnord'), r('سمنان', 'Semnan'), r('قشم', 'Qeshm'), r('چابهار', 'Chabahar'),
  r('جاسک', 'Jask'), r('نطنز', 'Natanz'), r('فردو', 'Fordow'), r('جزیره\\s+خارک|خارک', 'Kharg Island'), r('پارچین', 'Parchin'),
  r('سقز', 'Saqqez'), r('مهاباد', 'Mahabad'), r('آبادان', 'Abadan'), r('دزفول', 'Dezful'), r('اندیمشک', 'Andimeshk'), r('نیشابور', 'Nishapur'),
  r('سبزوار', 'Sabzevar'), r('کاشان', 'Kashan'), r('رفسنجان', 'Rafsanjan'), r('اسلامشهر', 'Eslamshahr'), r('ملارد', 'Malard'),
  r('پاکدشت', 'Pakdasht'), r('نجف[\u200c\\s]?آباد', 'Najafabad'), r('قائم[\u200c\\s]?شهر', 'Qaem Shahr'), r('لاهیجان', 'Lahijan'),
  r('مرودشت', 'Marvdasht'), r('جوانرود', 'Javanrud'), r('پیرانشهر', 'Piranshahr'), r('ایرانشهر', 'Iranshahr'),
  r('بندر\\s?انزلی|انزلی', 'Bandar Anzali'), r('بندر\\s?ماهشهر|ماهشهر', 'Bandar Mahshahr'),
  r('خوزستان', 'Khuzestan'), r('سیستان\\s+و\\s+بلوچستان', 'Sistan and Baluchestan'), r('(?<!اقلیم\\s)کردستان(?!\\s+عراق)', 'Sanandaj'),
  r('آذربایجان\\s+شرقی', 'Tabriz'), r('آذربایجان\\s+غربی', 'Urmia'), r('گیلان', 'Rasht'), r('مازندران', 'Mazandaran'),
  r('هرمزگان', 'Hormozgan'), r('خراسان\\s+رضوی', 'Mashhad'), r('خراسان\\s+شمالی', 'Bojnord'), r('خراسان\\s+جنوبی', 'Birjand'),
  r('لرستان', 'Khorramabad'), r('چهارمحال\\s+و\\s+بختیاری', 'Shahrekord'), r('کهگیلویه(?:\\s+و\\s+بویراحمد)?', 'Yasuj'),
] as Rule[]).map(([pattern, as]): Rule => [new RegExp(urduPersianPlain(pattern.source), pattern.flags), as])

/** Urdu and Persian as arabicPlain leaves them, with Arabic ي and ك as their ی and ک */
export function urduPersianPlain(text: string): string {
  return arabicPlain(text).replace(/ي/g, 'ی').replace(/ك/g, 'ک')
}

/**
 * Vietnamese writes most names in two syllables ("Trung Quốc", "Hàn Quốc"). The one-syllable names are everyday words
 * or people's names too, so: "Mỹ" (the United States) only with its capital and not in a place or a name ("Mỹ Đình",
 * "Mỹ Tho", "Mỹ Linh"); "Nga" (Russia) not after a woman's name ("Thị Nga"); "Pháp" (France) not in "Pháp luật" (law)
 * and its kin; "Đức" (Germany) and "Anh" (Britain) only where a country stands ("tại Đức", "Thủ tướng Anh"), both being
 * common names.
 */
const VI_BEFORE = '(?<=(?:nước|tại|ở|của|với|sang|từ|người|và|Thủ tướng|Tổng thống|Bộ trưởng|Ngoại trưởng|Đại sứ|chính phủ|Chính phủ|Mỹ,|Pháp,|Nga,|Đức,|Anh,)\\s)'
const VIETNAMESE: Rule[] = [
  r('việt\\s+nam', 'Vietnam'), r('hà\\s+nội', 'Hanoi'),
  r('tp\\.?\\s?hcm|tp\\.?\\s+hồ\\s+chí\\s+minh|thành\\s+phố\\s+hồ\\s+chí\\s+minh|sài\\s+gòn', 'Ho Chi Minh City'),
  r('đà\\s+nẵng', 'Da Nang'), r('hải\\s+phòng', 'Haiphong'), r('cần\\s+thơ', 'Can Tho'),
  r('nha\\s+trang', 'Nha Trang'), r('hạ\\s+long', 'Ha Long'), // "đối tác Hoa Kỳ" (US partners), "doanh nghiệp / công ty / tập đoàn Hoa Kỳ" name whose firm it is, not where the story is (Dec 14, 2026)
  r('(?<!(?:đối\\s+tác|doanh\\s+nghiệp|công\\s+ty|tập\\s+đoàn|nhà\\s+đầu\\s+tư)\\s)hoa\\s+kỳ', 'United States'),
  // Dec 7, 2026: provinces and towns read as Vietnam only until now
  r('phú\\s+quốc', 'Phu Quoc'), r('hải\\s+dương', 'Hai Duong'), r('đồng\\s+nai', 'Dong Nai'), r('lâm\\s+đồng', 'Lam Dong'), r('bình\\s+định', 'Binh Dinh'), r('quy\\s+nhơn', 'Quy Nhon'), r('gia\\s+lai', 'Gia Lai'),
  r('pleiku', 'Pleiku'), r('đắk\\s+lắk|đăk\\s+lăk', 'Dak Lak'), r('buôn\\s+ma\\s+thuột', 'Buon Ma Thuot'), r('cà\\s+mau', 'Ca Mau'), r('lạng\\s+sơn', 'Lang Son'), r('cao\\s+bằng', 'Cao Bang'), r('hà\\s+giang', 'Ha Giang'),
  r('điện\\s+biên', 'Dien Bien'), r('nam\\s+định', 'Nam Dinh'), r('phú\\s+yên', 'Phu Yen'), r('đồng\\s+tháp', 'Dong Thap'), r('bến\\s+tre', 'Ben Tre'), r('sóc\\s+trăng', 'Soc Trang'), r('sa\\s+pa', 'Sa Pa'),
  // Dec 8, 2026 map sweep: the provinces and towns still read as Vietnam ("Hưng Yên", "An Giang", "Vũng Tàu", "Đà Lạt", "Hội An");
  // "Huế" no longer read as Vietnam (the map has had Huế since Nov 6), "Lào Cai" no longer as Laos. Hoàng Sa is the Paracel Islands. Names that are
  // also words with a capital only ("xã hội an toàn", a safe society, is not Hội An).
  r('lào\\s+cai', 'Lao Cai'), cs('Lai\\s+Châu', 'Lai Chau'), cs('Sơn\\s+La', 'Son La'), r('hưng\\s+yên', 'Hung Yen'), cs('An\\s+Giang', 'An Giang'),
  r('(?:bà\\s+rịa\\s*[-–]\\s*)?vũng\\s+tàu', 'Vung Tau'), r('bà\\s+rịa', 'Ba Ria'), cs('Tiền\\s+Giang', 'Tien Giang'), cs('Long\\s+An', 'Long An'),
  cs('Hà\\s+Nam', 'Ha Nam'), r('thủ\\s+đức', 'Thu Duc'), r('phan\\s+thiết', 'Phan Thiet'), cs('Long\\s+Xuyên', 'Long Xuyen'), cs('Hà\\s+Tiên', 'Ha Tien'),
  r('côn\\s+đảo', 'Con Dao'), r('(?:quần\\s+đảo\\s+)?hoàng\\s+sa', 'Paracel Islands'), r('mũi\\s+né', 'Mui Ne'), r('móng\\s+cái', 'Mong Cai'),
  r('đà\\s+lạt', 'Dalat'), cs('Hội\\s+An', 'Hoi An'),
  // Dec 20, 2026: "Bệnh viện Việt Mỹ" (Viet-America hospital) is a name, not the United States
  cs('(?<!Việt\\s)Mỹ(?!\\s+(?:Đình|Tho|Linh|Tâm|Phước|Hào|Lộc|Hạnh|Xuyên|Lệ|Duyên|Hương|Ngọc|An|Hòa|Thuận))', 'United States'),
  r('trung\\s+quốc', 'China'), r('nhật\\s+bản', 'Japan'), r('hàn\\s+quốc', 'South Korea'), r('triều\\s+tiên', 'North Korea'),
  cs('(?<!(?:Thị|Thiên|Hằng|Quỳnh|Thúy|Thanh|Tuyết|Kim|Thu|Hồng|Lê|Nguyễn|Trần)\\s)Nga', 'Russia'),
  cs('Pháp(?!\\s+(?:luật|lý|chế|y|nhân|định|quyền|lệnh|môn|sư|hội|bảo|danh|trị|đình))', 'France'),
  cs(`${VI_BEFORE}Đức`, 'Germany'), r('cộng\\s+hòa\\s+liên\\s+bang\\s+đức', 'Germany'),
  cs(`${VI_BEFORE}Anh(?!\\s+(?:ấy|ta|em|chị|trai))`, 'United Kingdom'), r('vương\\s+quốc\\s+anh', 'United Kingdom'),
  r('ấn\\s+độ', 'India'), r('thái\\s+lan', 'Thailand'), r('campuchia', 'Cambodia'), cs('Lào(?!\\s+Cai)', 'Laos'), cs('Úc', 'Australia'),
  r('ả\\s+rập\\s+xê\\s+út', 'Saudi Arabia'), r('thổ\\s+nhĩ\\s+kỳ', 'Turkey'), r('đài\\s+loan', 'Taiwan'),
  r('bắc\\s+kinh', 'Beijing'), r('mát-?xcơ-?va', 'Moscow'), r('nhà\\s+trắng', 'White House'), r('điện\\s+kremlin', 'Kremlin'),
  r('bình\\s+nhưỡng', 'Pyongyang'), r('hồng\\s+kông', 'Hong Kong'), r('thượng\\s+hải', 'Shanghai'), r('ai\\s+cập', 'Egypt'),
  r('i-?ran', 'Iran'), r('i-?xra-?en', 'Israel'), r('dải\\s+gaza', 'Gaza'), r('tây\\s+ban\\s+nha', 'Spain'),
  cs('Ý(?!\\s+(?:kiến|tưởng|nghĩa|định|chí|thức|muốn|tế))', 'Italy'),
]

/**
 * Hindi (Nov 18, 2026; Aaj Tak and Navbharat Times, added on Devon's word). Its little words stand apart ("भारत में",
 * "अमेरिका के"), and a word's vowel signs are marks, not letters, so a name ends only where no letter or mark follows:
 * "चीन" (China) is not "चीनी" (Chinese, also sugar), left out. Nukta spellings are read either way ("ग़ाज़ा", "गाजा").
 */
const HB = '(?<![\\p{L}\\p{M}\\p{N}])'
const HE = '(?![\\p{L}\\p{M}\\p{N}])'
const hi = (alts: string, as: string): Rule => [new RegExp(`${HB}(?:${alts})${HE}`, 'gu'), as]
const HINDI: Rule[] = [
  hi('भारत|भारतीय|हिंदुस्तान', 'India'), hi('दिल्ली|नई दिल्ली', 'New Delhi'), hi('मुंबई', 'Mumbai'), hi('कोलकाता', 'Kolkata'),
  hi('चेन्नई', 'Chennai'), hi('बेंगलुरु|बेंगलुरू', 'Bengaluru'), hi('हैदराबाद', 'India'), hi('लखनऊ', 'Lucknow'),
  hi('पटना', 'Patna'), hi('जयपुर', 'Jaipur'), hi('भोपाल', 'Bhopal'), hi('अहमदाबाद', 'Ahmedabad'), hi('पुणे', 'Pune'),
  hi('पाकिस्तान|पाकिस्तानी', 'Pakistan'), hi('इस्लामाबाद', 'Islamabad'), hi('बांग्लादेश|बांग्लादेशी', 'Bangladesh'),
  hi('ढाका', 'Dhaka'), hi('नेपाल', 'Nepal'), hi('श्रीलंका', 'Sri Lanka'), hi('अफगानिस्तान|अफ़ग़ानिस्तान', 'Afghanistan'),
  hi('चीन', 'China'), hi('बीजिंग', 'Beijing'), hi('अमेरिका|अमेरिकी', 'United States'), hi('वॉशिंगटन|वाशिंगटन', 'Washington'),
  hi('व्हाइट हाउस', 'White House'), hi('न्यूयॉर्क|न्यूयार्क', 'New York'), hi('रूस|रूसी', 'Russia'), hi('मॉस्को|मास्को', 'Moscow'), hi('यूक्रेन', 'Ukraine'),
  hi('ईरान|ईरानी', 'Iran'), hi('इजरायल|इज़राइल|इजराइल|इस्राइल|इजरायली', 'Israel'), hi('गाजा|ग़ाज़ा|गाज़ा', 'Gaza'),
  hi('सऊदी अरब|सऊदी', 'Saudi Arabia'), hi('कतर|क़तर', 'Qatar'), hi('दुबई', 'Dubai'), hi('ब्रिटेन', 'United Kingdom'),
  hi('लंदन', 'London'), hi('फ्रांस', 'France'), hi('जर्मनी', 'Germany'), hi('जापान', 'Japan'), hi('उत्तर कोरिया', 'North Korea'),
  hi('दक्षिण कोरिया', 'South Korea'), hi('कनाडा', 'Canada'), hi('ऑस्ट्रेलिया', 'Australia'), hi('तुर्की', 'Turkey'),
]

/**
 * Japanese, Chinese and Thai (Nov 18, 2026; Devon: "Add ... Japanese, Chinese and Thai"). They write no spaces, so a
 * name is found wherever it stands, without word edges. Left out or narrowed: "米" alone (rice) — the United States
 * only in "米国", "米軍", "日米" and their kin; "美" alone (beautiful) — only "美国", "美軍", "中美"; Japanese "中国" in
 * "中国地方" (a region of Japan) and "中国電力"; "タイ" alone (a tie, a sea bream) — Thailand only as "タイ政府" and kin;
 * Thai "ลาว" (Laos) inside "ลาวา" (lava).
 */
// (the English name set apart by spaces, so the place-finder reads it as a word inside unspaced text)
const cjk = (alts: string, as: string): Rule => [new RegExp(`(?:${alts})`, 'gu'), ` ${as} `]
const cjkMask = (alts: string): Rule => [new RegExp(`(?:${alts})`, 'gu'), '…']
const JAPANESE: Rule[] = [
  cjkMask('中国地方|中国電力|中国新聞|中国自動車道'),
  cjk('米国|米軍|米政府|米大統領|米国務|米国防|米中|米露|米ロ|米朝|日米|対米|訪米|駐米|全米|米側|米紙|米兵|米財務|米連邦|ホワイトハウス|ワシントン', 'United States'),
  cjk('中国|中国政府|中国軍', 'China'), cjk('北京', 'Beijing'), cjk('上海', 'Shanghai'), cjk('深セン|深圳', 'Shenzhen'),
  cjk('香港', 'Hong Kong'), cjk('台湾', 'Taiwan'), cjk('台北', 'Taipei'), cjk('韓国', 'South Korea'), cjk('ソウル', 'Seoul'),
  cjk('北朝鮮', 'North Korea'), cjk('平壌', 'Pyongyang'), cjk('ロシア', 'Russia'), cjk('モスクワ', 'Moscow'), cjk('クレムリン', 'Kremlin'),
  cjk('ウクライナ', 'Ukraine'), cjk('キーウ|キエフ', 'Kyiv'), cjk('イスラエル', 'Israel'), cjk('ガザ', 'Gaza'), cjk('イラン', 'Iran'),
  cjk('サウジアラビア|サウジ', 'Saudi Arabia'), cjk('イエメン', 'Yemen'), cjk('レバノン', 'Lebanon'), cjk('シリア', 'Syria'),
  cjk('イギリス|英国|英政府', 'United Kingdom'), cjk('フランス', 'France'), cjk('ドイツ', 'Germany'), cjk('インド', 'India'),
  cjk('パキスタン', 'Pakistan'), cjk('フィリピン', 'Philippines'), cjk('ベトナム', 'Vietnam'), cjk('タイ政府|タイ王国|タイ首相|タイ国内|タイ・カンボジア', 'Thailand'),
  cjk('カンボジア', 'Cambodia'), cjk('ミャンマー', 'Myanmar'), cjk('インドネシア', 'Indonesia'), cjk('オーストラリア|豪州', 'Australia'),
  cjk('カナダ', 'Canada'), cjk('メキシコ', 'Mexico'), cjk('ブラジル', 'Brazil'), cjk('ベネズエラ', 'Venezuela'), cjk('トルコ', 'Turkey'),
  cjk('沖縄', 'Okinawa'), cjk('東京', 'Tokyo'), cjk('大阪', 'Osaka'), cjk('京都', 'Kyoto'), cjk('名古屋', 'Nagoya'), cjk('北海道|札幌', 'Sapporo'),
  cjk('福岡', 'Fukuoka'), cjk('広島', 'Hiroshima'), cjk('神戸', 'Kobe'), cjk('仙台', 'Sendai'), cjk('横浜', 'Yokohama'), cjk('日本|政府与党', 'Japan'),
]
const CHINESE: Rule[] = [
  // "中国共产党辽宁省第十四次代表大会": the Communist Party's congress of a province is that province's, not China's (Dec 19, 2026)
  cjkMask('中国共产党(?=[\\u4e00-\\u9fff]{2,3}(?:省|自治区|市))'),
  // Names that sit inside another's (Dec 23, 2026): 白俄罗斯 holds 俄罗斯 and 印度尼西亚 holds 印度, so they are read first
  cjk('白俄罗斯|白俄羅斯', 'Belarus'), cjk('印度尼西亚|印度尼西亞|印尼', 'Indonesia'),
  cjk('美国|美國|美军|美軍|美方|中美|美中|访美|訪美|白宫|白宮|华盛顿|華盛頓|特朗普|川普|美法官|美议员|美議員|美官员|美官員|美总统|美總統', 'United States'),
  cjk('中国大陆|中國大陸|大陆|大陸|中国|中國|中共|解放军|解放軍', 'China'), cjk('北京', 'Beijing'), cjk('上海', 'Shanghai'), cjk('深圳', 'Shenzhen'),
  cjk('广州|廣州', 'Guangzhou'), cjk('香港', 'Hong Kong'), cjk('澳门|澳門', 'Macau'), cjk('台湾|台灣|臺灣', 'Taiwan'), cjk('台北|臺北', 'Taipei'),
  cjk('台中|臺中', 'Taichung'), cjk('台南|臺南', 'Tainan'), cjk('高雄', 'Kaohsiung'), cjk('日本', 'Japan'), cjk('东京|東京', 'Tokyo'),
  cjk('韩国|韓國|南韩|南韓', 'South Korea'), cjk('首尔|首爾', 'Seoul'), cjk('朝鲜|朝鮮|北韩|北韓', 'North Korea'), cjk('平壤', 'Pyongyang'),
  cjk('俄罗斯|俄羅斯|俄国|俄國|俄军|俄軍|俄方|俄乌|俄烏|普京|普丁', 'Russia'), cjk('莫斯科', 'Moscow'), cjk('克里姆林宫|克里姆林宮', 'Kremlin'),
  cjk('乌克兰|烏克蘭|乌方|乌军|烏軍|泽连斯基|澤連斯基|泽伦斯基', 'Ukraine'), cjk('基辅|基輔', 'Kyiv'), cjk('以色列|以军|以軍', 'Israel'), cjk('加沙|加薩', 'Gaza'), cjk('伊朗', 'Iran'),
  cjk('沙特|沙乌地|沙烏地', 'Saudi Arabia'), cjk('也门|葉門', 'Yemen'), cjk('黎巴嫩', 'Lebanon'), cjk('叙利亚|敘利亞', 'Syria'),
  cjk('英国|英國', 'United Kingdom'), cjk('法国|法國', 'France'), cjk('德国|德國', 'Germany'), cjk('印度', 'India'),
  cjk('巴基斯坦', 'Pakistan'), cjk('菲律宾|菲律賓', 'Philippines'), cjk('越南', 'Vietnam'), cjk('泰国|泰國', 'Thailand'),
  cjk('柬埔寨', 'Cambodia'), cjk('缅甸|緬甸', 'Myanmar'), cjk('印尼|印度尼西亚', 'Indonesia'), cjk('马来西亚|馬來西亞', 'Malaysia'),
  cjk('新加坡', 'Singapore'), cjk('澳大利亚|澳洲', 'Australia'), cjk('加拿大', 'Canada'), cjk('墨西哥', 'Mexico'), cjk('巴西', 'Brazil'),
  cjk('委内瑞拉|委內瑞拉', 'Venezuela'), cjk('土耳其', 'Turkey'),
  // More countries Chinese outlets name in a headline (Dec 23, 2026: 塞尔维亚央行前行长 ... 总理候选人 sat at Beijing, the outlet's home)
  cjk('塞尔维亚|塞爾維亞', 'Serbia'), cjk('索马里|索馬里', 'Somalia'), cjk('波兰|波蘭', 'Poland'), cjk('匈牙利', 'Hungary'),
  cjk('西班牙', 'Spain'), cjk('意大利|義大利', 'Italy'), cjk('荷兰|荷蘭', 'Netherlands'), cjk('比利时|比利時', 'Belgium'),
  cjk('瑞典', 'Sweden'), cjk('挪威', 'Norway'), cjk('芬兰|芬蘭', 'Finland'), cjk('希腊|希臘', 'Greece'), cjk('罗马尼亚|羅馬尼亞', 'Romania'),
  cjk('保加利亚|保加利亞', 'Bulgaria'), cjk('捷克', 'Czechia'), cjk('奥地利|奧地利', 'Austria'), cjk('葡萄牙', 'Portugal'),
  cjk('爱尔兰|愛爾蘭', 'Ireland'), cjk('丹麦|丹麥', 'Denmark'),
  cjk('亚美尼亚|亞美尼亞', 'Armenia'), cjk('阿塞拜疆', 'Azerbaijan'), cjk('哈萨克斯坦|哈薩克斯坦', 'Kazakhstan'),
  cjk('伊拉克', 'Iraq'), cjk('阿富汗', 'Afghanistan'), cjk('埃及', 'Egypt'), cjk('古巴', 'Cuba'),
  cjk('尼日利亚|奈及利亞|尼日利亞', 'Nigeria'), cjk('肯尼亚|肯亞|肯尼亞', 'Kenya'), cjk('埃塞俄比亚|衣索比亞|埃塞俄比亞', 'Ethiopia'),
  cjk('南非', 'South Africa'), cjk('阿根廷', 'Argentina'), cjk('智利', 'Chile'), cjk('秘鲁|祕魯|秘魯', 'Peru'),
  cjk('尼泊尔|尼泊爾', 'Nepal'), cjk('孟加拉', 'Bangladesh'), cjk('斯里兰卡|斯里蘭卡', 'Sri Lanka'), cjk('蒙古国|蒙古國', 'Mongolia'),
  cjk('新西兰|紐西蘭', 'New Zealand'), cjk('卡塔尔|卡達|卡塔爾', 'Qatar'), cjk('阿联酋|阿聯酋', 'United Arab Emirates'),
  // Seas, straits and the far north in the news (jiemian, Dec 18: a tanker mined east of Hormuz sat at Tehran, a jet diverted to Iceland at Washington)
  cjk('霍尔木兹海峡|霍爾木茲海峽|霍尔木兹|霍爾木茲', 'Strait of Hormuz'), cjk('冰岛|冰島', 'Iceland'),
  // Capitals the wire stories strike or name (Dec 27, 2026: "以色列空襲貝魯特" sat in Israel, the actor, not Beirut)
  cjk('贝鲁特|貝魯特', 'Beirut'), cjk('德黑兰|德黑蘭', 'Tehran'), cjk('大马士革|大馬士革', 'Damascus'), cjk('巴格达|巴格達', 'Baghdad'),
  cjk('喀布尔|喀布爾', 'Kabul'), cjk('开罗|開羅', 'Cairo'), cjk('耶路撒冷', 'Jerusalem'), cjk('特拉维夫|特拉維夫', 'Tel Aviv'),
  cjk('萨那|薩那', 'Sanaa'), cjk('利雅得', 'Riyadh'), cjk('伊斯兰堡|伊斯蘭堡', 'Islamabad'), cjk('新德里', 'New Delhi'),
  // An air raid or bombing on a place: said in English so that the place it falls on is the story's (see TARGET_BEFORE in geo.ts)
  cjk('空袭|空襲|轰炸|轟炸', 'strikes on'),
]
const THAI: Rule[] = [
  cjkMask('ลาวา'),
  cjk('ประเทศไทย|ไทย', 'Thailand'), cjk('กรุงเทพมหานคร|กรุงเทพฯ|กรุงเทพ|กทม\\.', 'Bangkok'), cjk('เชียงใหม่', 'Chiang Mai'),
  cjk('ภูเก็ต', 'Phuket'), cjk('พัทยา', 'Pattaya'), cjk('กัมพูชา', 'Cambodia'), cjk('เมียนมา|พม่า', 'Myanmar'), cjk('ลาว', 'Laos'),
  cjk('มาเลเซีย', 'Malaysia'), cjk('สหรัฐอเมริกา|สหรัฐฯ|สหรัฐ|ทำเนียบขาว|วอชิงตัน', 'United States'), cjk('จีน', 'China'),
  cjk('ปักกิ่ง', 'Beijing'), cjk('ญี่ปุ่น', 'Japan'), cjk('รัสเซีย', 'Russia'), cjk('ยูเครน', 'Ukraine'), cjk('อิสราเอล', 'Israel'),
  cjk('อิหร่าน', 'Iran'), cjk('กาซา', 'Gaza'), cjk('เวียดนาม', 'Vietnam'), cjk('อินเดีย', 'India'), cjk('อังกฤษ', 'United Kingdom'),
  cjk('ฝรั่งเศส', 'France'), cjk('เยอรมนี', 'Germany'), cjk('เกาหลีใต้', 'South Korea'), cjk('เกาหลีเหนือ', 'North Korea'),
  cjk('สิงคโปร์', 'Singapore'), cjk('อินโดนีเซีย', 'Indonesia'), cjk('ฟิลิปปินส์', 'Philippines'),
]

/** Swahili (Nov 18, 2026: HabariLEO, the list's first Swahili feed); East Africa's own place names are spelt as in English */
const SWAHILI: Rule[] = [
  r('ikulu\\s+ya\\s+marekani', 'White House'), r('marekani', 'United States'), r('uingereza', 'United Kingdom'),
  r('ufaransa', 'France'), r('ujerumani', 'Germany'), r('urusi', 'Russia'), r('japani', 'Japan'), r('uchina', 'China'),
  r('afrika\\s+kusini', 'South Africa'), r('sudan\\s+kusini', 'South Sudan'), r('misri', 'Egypt'), r('msumbiji', 'Mozambique'),
  r('jamhuri\\s+ya\\s+kidemokrasia\\s+ya\\s+kongo', 'Democratic Republic of the Congo'), r('uhindi', 'India'),
  r('israeli', 'Israel'), r('irani', 'Iran'), r('uturuki', 'Turkey'), r('ugiriki', 'Greece'), r('uholanzi', 'Netherlands'),
  r('uarabuni\\s+wa\\s+saudi|saudia', 'Saudi Arabia'), r('korea\\s+kusini', 'South Korea'), r('korea\\s+kaskazini', 'North Korea'),
]

/**
 * Malagasy (Dec 23, 2026: for Malagasy News and Radio Don Bosco, Madagascar's two readable feeds in Malagasy). Madagascar's
 * own towns are spelt as in English (Antananarivo, Toamasina, Mahajanga); the island itself and the world's countries aren't
 */
const MALAGASY: Rule[] = [
  r('madagasikara', 'Madagascar'), r('etazonia|amerika', 'United States'), r('frantsa', 'France'),
  r('angletera|grande-bretagne', 'United Kingdom'), r('alemaina', 'Germany'), r('rosia', 'Russia'), r('sina', 'China'),
  r('japana', 'Japan'), r('afrika\\s+atsimo', 'South Africa'), r('maorisy|morisy', 'Mauritius'), r('kaomoro|komoro', 'Comoros'),
  r('mozambika', 'Mozambique'), r('ejipta', 'Egypt'), r('italia', 'Italy'), r('espaina', 'Spain'), r('okraina', 'Ukraine'),
  r('israely', 'Israel'), r('torkia', 'Turkey'),
]

/**
 * Bengali (Nov 19, 2026: Dainik Azadi of Chittagong, the list's first Bengali feed). Its case endings join the name
 * ("ঢাকায়" in Dhaka, "বাংলাদেশের" of Bangladesh, "চট্টগ্রামে" in Chittagong), so a name may carry one; its vowel signs are
 * marks, so "চীন" (China) is not "চীনা" (Chinese).
 */
// য় comes as one letter (\u09df) or as য with a dot below; both were meant here, but the first was typed as the second (Dec 8,
// 2026: "ঢাকায়" with the one-letter য় named no place)
// So do ড় and ঢ়. Dec 16, 2026: names and text are both read in Unicode's composed form (NFC), which writes all three
// as two (withLocalNames), so a name matches whichever way either is typed ("ইসরায়েলের", of Israel, named no place).
// Endings "-তে" (in: "দিল্লিতে") and "-ও" (also: "ভারতেও") added. Dec 18, 2026: and "-য়ের", "-য়ে", a name's that ends in a
// vowel ("কাপ্তাইয়ের", of Kaptai; "দুবাইয়ে", in Dubai)
const BN_ENDS = '(?:ের|এর|য়ের|য়ে|য়|\u09df|ে|র|কে|তে)'
const bn = (alts: string, as: string): Rule =>
  [new RegExp(`${HB}(?:${alts})${BN_ENDS}?ও?${HE}`.normalize('NFC'), 'gu'), as]
/**
 * A country or a foreign capital, but not as what is acted on ("-কে": "শ্রীলঙ্কাকে হারিয়ে", beating Sri Lanka; "দিল্লিকে বার্তা",
 * a message to Delhi): the side beaten or the country addressed is not where the story is (Dec 16, 2026)
 */
const bnc = (alts: string, as: string): Rule =>
  [new RegExp(`${HB}(?:${alts})(?:ের|এর|য়ের|য়ে|য়|\u09df|ে|র|তে)?ও?${HE}`.normalize('NFC'), 'gu'), as]
/**
 * Dec 16, 2026: words that name a place but not where the story is, blanked out before the places are read. In
 * Bengali the attacker comes first, in the genitive ("ইসরায়েলের হামলায়", in Israel's attack), as do the side played
 * ("শ্রীলঙ্কার বিরুদ্ধে", against Sri Lanka) and a flight's destination ("কুয়ালালামপুরের উদ্দেশে", bound for Kuala Lumpur), and
 * a place one goes to stands before the verb ("মালয়েশিয়া গেল প্রথম ফ্লাইট", the first flight went to Malaysia; the story
 * is Dhaka's new terminal). Any word there is blanked: none of them is a place the story is in.
 * Dec 16, 2026, evening (Devon, 5:26 PM: "Yes", to fixing the wording behind the wrong pins): also where somebody came
 * back or arrived from ("কাতার থেকে দেশে ফিরেই বিমানবন্দরে আটক", detained at Dhaka's airport back from Qatar; not "গুলশান থেকে
 * ... গ্রেপ্তার", arrested in Gulshan), who is offered condolences, solidarity or support ("নেপালের প্রতি সমবেদনা"), and the
 * other side of relations, a deal, talks, a meeting or trade ("ভারতের সঙ্গে বাণিজ্য চুক্তি"). "মার্কিন" (American) is the
 * attacker as "X-এর" is ("মার্কিন হামলায়"), and a two-word name is blanked whole ("মার্কিন যুক্তরাষ্ট্রের", "সৌদি আরব").
 */
const BN_TWO = '(?:(?:মার্কিন|সৌদি|দক্ষিণ|উত্তর|সংযুক্ত\\s+আরব)\\s+)?'
const BN_BACK = 'ফির\\S*|ফের(?:ত|া|ার|েন)\\S*|এল|এলো|এলেন|এসে\\S*|আসা|আসার|আসেন|আসছে|আসছেন|আসবে|আসবেন|আসলে|আসতে|পৌঁছ\\S*'
const BN_NOT_WHERE: Rule[] = [
  [new RegExp(`${HB}(?:${BN_TWO}\\S+?(?:ের|এর|র)|মার্কিন)(?=\\s+(?:বিরুদ্ধে|বিপক্ষে|উদ্দেশে|উদ্দেশ্যে|হামলা|বিমান\\s+হামলা|ড্রোন\\s+হামলা|ক্ষেপণাস্ত্র\\s+হামলা|গোলা|বোমা)\\S*${HE})`.normalize('NFC'), 'gu'), '…'],
  [new RegExp(`${HB}${BN_TWO}\\S+(?=\\s+(?:গেল|গেলেন|গেছে|গেছেন|যাচ্ছে|যাচ্ছেন|যাবে|যাবেন|পাড়ি)${HE})`.normalize('NFC'), 'gu'), '…'],
  [new RegExp(`${HB}${BN_TWO}\\S+(?=\\s+থেকে(?:\\s+\\S+)?\\s+(?:${BN_BACK})${HE})`.normalize('NFC'), 'gu'), '…'],
  [new RegExp(`${HB}${BN_TWO}\\S+?(?:ের|এর|র)(?=\\s+প্রতি\\s+(?:সমবেদনা|শোক|সহমর্মিতা|সংহতি|সমর্থন)\\S*${HE})`.normalize('NFC'), 'gu'), '…'],
  [new RegExp(`${HB}${BN_TWO}\\S+?(?:ের|এর|র)(?=\\s+(?:সঙ্গে|সাথে)\\s+(?:\\S+\\s+)?(?:সম্পর্ক|চুক্তি|বৈঠক|আলোচনা|বাণিজ্য|সংলাপ|সমঝোতা)\\S*${HE})`.normalize('NFC'), 'gu'), '…'],
]
/**
 * bn() but not before or after some words, nor in a text with some words anywhere (Dec 18, 2026): "রাজস্থান রয়্যালস",
 * "রাজস্থানের একাদশ" and, in a story of the IPL auction, "নিলামে নাহিদকে দলে নেয় রাজস্থান" are a cricket side's; "আল জাজিরা"
 * is a channel, "শালবন বিহার" a monastery
 */
const bnBut = (alts: string, as: string, notAfter: string, notBefore = '', notInText = ''): Rule =>
  [new RegExp((`${notBefore ? `(?<!(?:${notBefore})[\\s-]*)` : ''}${HB}(?:${alts})${BN_ENDS}?ও?${HE}`
    + `${notAfter ? `(?![\\s-]*(?:${notAfter}))` : ''}`
    + `${notInText ? `(?<!(?:${notInText})[\\s\\S]*)(?![\\s\\S]*(?:${notInText}))` : ''}`).normalize('NFC'), 'gu'), as]
/** Words after a state's or a city's name that make it a cricket side's: Royals, XI, for (playing for), camp, jersey, captain, franchise */
const BN_SIDE = 'রয়্যাল|একাদশ|হয়ে|শিবির|জার্সি|অধিনায়ক|ফ্র্যাঞ্চাইজি'
/** Words of the IPL anywhere in a headline or a summary: its sides go by their cities' names alone */
const BN_IPL = 'আইপিএল|IPL|নিলাম|রয়্যালস|টাইটান্স|সুপার\\s+কিংস|জায়ান্টস|চ্যালেঞ্জার্স|ফ্র্যাঞ্চাইজি|স্কোয়াড'
/** ...and of cricket, for a state's name ("রানার দলের অধিনায়ক কে, জানাল রাজস্থান": Rajasthan Royals said who captains Rana's side) */
const BN_CRICKET = `${BN_IPL}|অধিনায়ক|ক্রিকেট|পেসার|বোলার|উইকেট`
/** A student of a university is a person, not the university's place ("ঘাটাইলে নদীতে ডুবে জাবি শিক্ষার্থীসহ ...", drowned at Ghatail) */
const BN_STUDENT = 'শিক্ষার্থী|ছাত্র|ছাত্রী'
/**
 * bn() where the word after the name was blanked as not where the story is (BN_NOT_WHERE): the name is part of that
 * word's ("বেঙ্গালুরু এফসি'র বিরুদ্ধে", against Bengaluru FC, leaves "বেঙ্গালুরু …")
 */
const bnd = (alts: string, as: string): Rule => bnBut(alts, as, '…')
/** West Bengal's districts and towns, and India's cities, as Bengali writes them, and as the map knows them */
const BN_INDIA_TOWNS: ReadonlyArray<readonly [bengali: string, as: string]> = [
  ['চিনাকুড়ি|চিনাকুরি|কুলটি|আসানসোল', 'Asansol'], ['হাওড়া', 'Howrah'], ['শিলিগুড়ি', 'Siliguri'], ['দার্জিলিং', 'Darjeeling'],
  ['মালদা|মালদহ', 'Malda, West Bengal'], ['মুর্শিদাবাদ', 'Murshidabad, West Bengal'], ['বহরমপুর', 'Baharampur, West Bengal'],
  ['সন্দেশখালি|সন্দেশখালী', 'Sandeshkhali, West Bengal'], ['কোচবিহার|কুচবিহার', 'Cooch Behar, West Bengal'],
  ['জলপাইগুড়ি', 'Jalpaiguri, West Bengal'], ['হুগলি|হুগলী|চুঁচুড়া', 'Hooghly, West Bengal'], ['বীরভূম', 'Birbhum, West Bengal'],
  ['বাঁকুড়া', 'Bankura, West Bengal'], ['পুরুলিয়া', 'Purulia, West Bengal'], ['খড়গপুর|খড়্গপুর', 'Kharagpur, West Bengal'],
  ['নদিয়া|নদীয়া', 'Nadia, West Bengal'], ['কৃষ্ণনগর', 'Krishnanagar'], ['হলদিয়া', 'Haldia'], ['আলিপুরদুয়ার', 'Alipurduar, West Bengal'],
  ['কালিম্পং', 'Kalimpong, West Bengal'], ['বোলপুর', 'Bolpur, West Bengal'], ['শান্তিনিকেতন', 'Santiniketan, West Bengal'],
  ['ঝাড়গ্রাম', 'Jhargram, West Bengal'], ['তমলুক', 'Tamluk, West Bengal'], ['দিঘা|দীঘা', 'Digha, West Bengal'],
  ['বারাসত', 'Barasat, West Bengal'], ['বসিরহাট', 'Basirhat, West Bengal'], ['ব্যারাকপুর', 'Barrackpore, West Bengal'],
  ['চন্দননগর', 'Chandannagar, West Bengal'], ['কার্শিয়াং', 'Kurseong, West Bengal'], ['বালুরঘাট', 'Balurghat, West Bengal'],
  ['ময়নাগুড়ি', 'Maynaguri, West Bengal'], ['কাটোয়া', 'Katwa, West Bengal'], ['রানাঘাট', 'Ranaghat, West Bengal'],
  ['বনগাঁ', 'Bangaon, West Bengal'], ['উলুবেড়িয়া', 'Uluberia, West Bengal'], ['ডায়মন্ড\\s*হারবার', 'Diamond Harbour, West Bengal'],
  ['মেদিনীপুর', 'Medinipur'], ['সিউড়ি', 'Birbhum, West Bengal'], ['দিনহাটা', 'Cooch Behar, West Bengal'],
  ['ভাঙড়', 'South 24 Parganas, West Bengal'], ['মেমারি', 'Bardhaman, West Bengal'], ['বালেশ্বর', 'Balasore, Odisha'], ['কলকাতা', 'Kolkata'],
  ['সুরাট', 'Surat'], ['অযোধ্যা', 'Ayodhya'], ['আগরতলা', 'Agartala'], ['গুয়াহাটি|গৌহাটি', 'Guwahati'], ['শিলং', 'Shillong'],
  ['রাঁচি|রাঁচী', 'Ranchi'], ['পাটনা', 'Patna'], ['বারাণসী|বেনারস', 'Varanasi'], ['আহমেদাবাদ|আমেদাবাদ|আমদাবাদ', 'Ahmedabad'],
  ['জয়পুর', 'Jaipur'], ['পুনে', 'Pune'], ['নাগপুর', 'Nagpur'], ['ইম্ফল', 'Imphal'], ['চণ্ডীগড়|চন্ডীগড়', 'Chandigarh'],
  ['কিশনগঞ্জ', 'Kishanganj, Bihar'], ['আগ্রা', 'Agra'], ['কানপুর', 'Kanpur'], ['প্রয়াগরাজ|এলাহাবাদ', 'Prayagraj'], ['মিরাট', 'Meerut'],
  ['নয়ডা', 'Noida'], ['গাজিয়াবাদ', 'Ghaziabad'], ['গুরুগ্রাম|গুরগাঁও', 'Gurugram'], ['অমৃতসর', 'Amritsar'], ['লুধিয়ানা', 'Ludhiana'],
  ['জলন্ধর', 'Jalandhar'], ['যোধপুর', 'Jodhpur'], ['আজমির|আজমীর', 'Ajmer'], ['ভোপাল', 'Bhopal'], ['ইন্দোর', 'Indore'],
  ['গোয়ালিয়র', 'Gwalior'], ['জব্বলপুর|জবলপুর', 'Jabalpur'], ['ভাদোদরা', 'Vadodara'], ['রাজকোট', 'Rajkot'], ['নাসিক', 'Nashik'],
  ['বিশাখাপত্তনম|বিশাখাপট্টনম', 'Visakhapatnam'], ['বিজয়ওয়াড়া', 'Vijayawada'], ['কোয়েম্বাটুর|কোয়েম্বাতুর', 'Coimbatore'],
  ['মাদুরাই', 'Madurai'], ['তিরুবনন্তপুরম', 'Thiruvananthapuram'], ['মাইসুরু|মহীশূর', 'Mysuru'], ['ম্যাঙ্গালোর|মেঙ্গালুরু', 'Mangaluru'],
  ['দেহরাদুন|দেরাদুন', 'Dehradun'], ['শিমলা', 'Shimla'], ['ধানবাদ', 'Dhanbad'], ['জামশেদপুর', 'Jamshedpur'], ['বোধগয়া', 'Bodh Gaya, Bihar'],
  ['গয়া', 'Gaya, Bihar'], ['কটক', 'Cuttack'], ['পুরী', 'Puri, Odisha'], ['দ্বারভাঙ্গা|দারভাঙ্গা|দ্বারভাঙা', 'Darbhanga, Bihar'],
  ['মুজফফরপুর|মুজফ্ফরপুর', 'Muzaffarpur'], ['ভাগলপুর', 'Bhagalpur'], ['পূর্ণিয়া', 'Purnia'], ['হরিদ্বার', 'Haridwar'],
  ['ঋষিকেশ', 'Rishikesh, Uttarakhand'], ['মথুরা', 'Mathura, Uttar Pradesh'], ['গোরক্ষপুর|গোরখপুর', 'Gorakhpur'],
  ['সম্ভল', 'Sambhal, Uttar Pradesh'], ['নৈনিতাল', 'Nainital, Uttarakhand'], ['শিলচর', 'Silchar'], ['ডিব্রুগড়', 'Dibrugarh'],
  ['জোরহাট', 'Jorhat'], ['তেজপুর', 'Tezpur'], ['ধুবড়ি', 'Dhubri, Assam'], ['কোকরাঝাড়', 'Kokrajhar, Assam'], ['গ্যাংটক', 'Gangtok'],
  ['আইজল', 'Aizawl'], ['কোহিমা', 'Kohima'], ['ইটানগর', 'Itanagar'], ['পোর্ট\\s*ব্লেয়ার', 'Port Blair'],
]
/** India's states (and Punjab, read only before one of its towns), for the town after a state's name ("উত্তরপ্রদেশের আগ্রায়") */
const BN_STATE_NAMES = 'পশ্চিমবঙ্গ|উত্তর\\s*প্রদেশ|বিহার|রাজস্থান|গুজরাট|গুজরাত|মহারাষ্ট্র|মধ্য\\s*প্রদেশ|কর্নাটক|কর্ণাটক|কেরল|কেরালা|'
  + 'তামিলনাড়ু|তামিলনাডু|অন্ধ্র\\s*প্রদেশ|অন্ধ্র|তেলেঙ্গানা|তেলঙ্গানা|ওড়িশা|ওডিশা|উড়িষ্যা|ঝাড়খণ্ড|ঝাড়খন্ড|ছত্তীসগঢ়|ছত্তিশগড়|ছত্তীসগড়|'
  + 'ছত্তিসগড়|আসাম|অসম|মেঘালয়|মিজোরাম|মণিপুর|নাগাল্যান্ড|অরুণাচল|সিকিম|গোয়া|হরিয়ানা|হিমাচল|উত্তরাখণ্ড|উত্তরাখন্ড|পাঞ্জাব|জম্মু'
/**
 * Dec 18, 2026 (Devon, 7:38 AM ET: "Proceed", the Bengali place names fix): the places of West Bengal, India and
 * Bangladesh that Bengali stories name and the list didn't know. Of 2,404 Bengali stories of Dec 17 and 18, 1,477 had no
 * country; "চিনাকুড়ি" (Chinakuri, the coal mine at Kulti, Asansol, where miners were trapped) alone was named in 45 of them.
 * - West Bengal's districts and towns (the list knew Kolkata only), as "Town, West Bengal" where the gazetteer knows the
 *   town only with its state (hindi-places.ts). Not Durgapur, Raiganj, Raniganj, Kalna, Serampore, Hili or the Sundarbans
 *   alone (Bangladesh has its own), nor "উত্তরবঙ্গ" and "দক্ষিণবঙ্গ" (each country's north and south; "উত্তরবঙ্গ সংবাদ" is a
 *   paper). "বর্ধমান" (also "growing") only as the town: with an ending, before a place word or after "পূর্ব".
 * - India's states and cities (the list knew Kolkata and Delhi); a town after its state's name ("উত্তরপ্রদেশের আগ্রায়") is the
 *   place, not the state, which is named first. Not Punjab, Kashmir, Hyderabad, Mumbai, Udaipur, Kota or Tripura (also
 *   Pakistan's, both sides of the line, Sindh's, the cricket side's, Tripura's, a quota, a people of Bangladesh's hills),
 *   nor a cricket or football side (BN_SIDE, BN_IPL; "গুজরাট টাইটান্স", "রয়্যাল চ্যালেঞ্জার্স বেঙ্গালুরু", "কেরালা ব্লাস্টার্স"),
 *   Bhuvneshwar Kumar (the bowler), a Buddhist monastery ("শালবন বিহার") as Bihar, or "অসম" (unequal) as Assam but with an ending.
 * - Bangladesh: Khagrachhari, the district town the Dec 8 list left out; the universities and medical colleges by their
 *   short names ("ঢাবি", Dhaka University; "চমেক", Chittagong Medical College; not "ববি" or "খুবি", also a name and a
 *   misspelt "very"; "জাবির" only before a university word, Jabir being a name; "রাবি" not before "নদী", the Ravi);
 *   Dhaka's parts; and the upazilas and landmarks the news names, at their district towns, which the map has points for
 *   (Sitakunda as Chittagong, Rooppur as Pabna). Mirpur and Mohammadpur not after Kushtia's and Magura's, which have
 *   their own; Nandigram not after Bogura's; Jajira not after "আল" (Al Jazeera); Sonargaon not beside "হোটেল" (Dhaka's hotel).
 */
const BN_DEC18: Rule[] = [
  // a constituency before its member's title is the member's ("বর্ধমান-দুর্গাপুরের সাংসদ কীর্তি আজাদ" in a row in parliament)
  [new RegExp(`${HB}\\S+?(?:ের|এর|র)(?=\\s+(?:সাংসদ|বিধায়ক|এমপি|এমএলএ)${HE})`.normalize('NFC'), 'gu'), '…'],
  bn('বিহারের\\s+গোপালগঞ্জ', 'Gopalganj, Bihar'),
  [new RegExp((`${HB}(?:${BN_STATE_NAMES})(?:ের|এর|র)\\s+(?=(?:${BN_INDIA_TOWNS.map(([names]) => names).join('|')})`
    + `${BN_ENDS}?ও?${HE})`).normalize('NFC'), 'gu'), ''],
  bnd('উত্তর\\s*(?:২৪|24|চব্বিশ)\\s*-?\\s*পরগ(?:না|ণা)', 'North 24 Parganas, West Bengal'),
  bnd('দক্ষিণ\\s*(?:২৪|24|চব্বিশ)\\s*-?\\s*পরগ(?:না|ণা)', 'South 24 Parganas, West Bengal'),
  bnd('দক্ষিণ\\s+দিনাজপুর', 'Balurghat, West Bengal'), bnd('উত্তর\\s+দিনাজপুর', 'Raiganj, West Bengal'),
  bnd('পূর্ব\\s+মেদিনীপুর', 'Tamluk, West Bengal'), bnd('পশ্চিম\\s+মেদিনীপুর', 'Medinipur'),
  bnd('পূর্ব\\s+বর্ধমান', 'Bardhaman, West Bengal'), bnd('পশ্চিম\\s+বর্ধমান', 'Asansol'),
  [new RegExp((`${HB}বর্ধমান(?:(?:ের|এর|ে|তে)ও?${HE}|(?=[\\s-]+(?:জেলা|শহর|স্টেশন|পুরসভা|মেডিক্যাল|মেডিকেল|`
    + 'বিশ্ববিদ্যালয়|রাজবাড়ি|সদর|আসন)))').normalize('NFC'), 'gu'), 'Bardhaman, West Bengal'],
  bnBut('নন্দীগ্রাম', 'Nandigram, West Bengal', '…|উপজেলা', 'বগুড়ার'), bnd('ডুয়ার্স', 'West Bengal'),
  // Kolkata's parts
  bnBut('বিধাননগর|সল্ট\\s*লেক|নিউ\\s*টাউন|রাজারহাট|দমদম|টালিগঞ্জ|যাদবপুর|শিয়ালদহ|ধর্মতলা|বেলেঘাটা|উল্টোডাঙা|উল্টোডাঙ্গা|গড়িয়াহাট|'
    + 'পার্ক\\s+স্ট্রিট|বালিগঞ্জ', 'Kolkata', '…|সিটি'),
  // the towns and cities, but not the cricket sides' (Chennai, Lucknow, Bengaluru; Kolkata and Delhi are read as before),
  // nor Bhuvneshwar Kumar
  ...BN_INDIA_TOWNS.filter(([, as]) => as !== 'Kolkata' && as !== 'Ayodhya').map(([names, as]) => bnd(names, as)),
  // (Ayodhya's hills are Purulia's)
  bnBut('অযোধ্যা', 'Ayodhya', '…|পাহাড়|রেঞ্জ|হিল', 'পুরুলিয়ার'),
  bnBut('চেন্নাই', 'Chennai', `…|সুপার|(?:\\S+\\s+)?এফসি|${BN_SIDE}`, '', BN_IPL),
  bnBut('বেঙ্গালুরু|বেঙ্গালুরূ|ব্যাঙ্গালোর', 'Bengaluru', `…|(?:\\S+\\s+)?এফসি|${BN_SIDE}`, 'চ্যালেঞ্জার্স', BN_IPL),
  bnBut('লখনউ|লক্ষ্ণৌ|লখনৌ', 'Lucknow', `…|সুপার|${BN_SIDE}`, '', BN_IPL), bnBut('ভুবনেশ্বর', 'Bhubaneswar', '…|কুমার'),
  // India's states
  bnBut('বিহার', 'Bihar', '…', 'বৌদ্ধ|শালবন|সোমপুর|পাহাড়পুর|ভাসু|আনন্দ|বসন্ত|ময়ূর|জগদ্দল|সীতাকোট|হলুদ|বিক্রমপুর|মহা'),
  bnd('উত্তর\\s*প্রদেশ', 'Uttar Pradesh'), bnBut('রাজস্থান', 'Rajasthan', `…|${BN_SIDE}`, '', BN_CRICKET),
  bnBut('গুজরাট|গুজরাত', 'Gujarat', `…|টাইটান|${BN_SIDE}`, '', BN_CRICKET), bnd('মহারাষ্ট্র', 'Maharashtra'), bnd('মধ্য\\s*প্রদেশ', 'Madhya Pradesh'),
  bnd('কর্নাটক|কর্ণাটক', 'Karnataka'), bnBut('কেরল|কেরালা', 'Kerala', '…|ব্লাস্টার্স'), bnd('তামিলনাড়ু|তামিলনাডু|তামিল\\s+নাড়ু', 'Tamil Nadu'),
  bnd('অন্ধ্র\\s*প্রদেশ|অন্ধ্র', 'Andhra Pradesh'), bnd('তেলেঙ্গানা|তেলঙ্গানা', 'Telangana'), bnd('ওড়িশা|ওডিশা|উড়িষ্যা', 'Odisha'),
  bnd('ঝাড়খণ্ড|ঝাড়খন্ড', 'Jharkhand'), bnd('ছত্তীসগঢ়|ছত্তিশগড়|ছত্তীসগড়|ছত্তিসগড়', 'Chhattisgarh'), bnd('আসাম', 'Assam'),
  [new RegExp(`${HB}অসম(?:ের|এর|ে|তে)ও?${HE}`.normalize('NFC'), 'gu'), 'Assam'],
  bnd('মেঘালয়', 'Meghalaya'), bnd('মিজোরাম', 'Mizoram'), bnBut('মণিপুর', 'Manipur', '…|স্কুল|উচ্চ|বিদ্যালয়|হাই'), bnd('নাগাল্যান্ড', 'Nagaland'),
  bnd('অরুণাচল', 'Arunachal Pradesh'), bnd('সিকিম', 'Sikkim'), bnd('গোয়া', 'Goa, India'), bnd('হরিয়ানা', 'Haryana'),
  bnd('হিমাচল', 'Himachal Pradesh'), bnd('উত্তরাখণ্ড|উত্তরাখন্ড', 'Uttarakhand'),
  bnd('জম্মু\\s*(?:ও|-|এবং)\\s*কাশ্ম(?:ী|ি)র', 'Jammu and Kashmir'), bnd('জম্মু', 'Jammu'), bnd('লাদাখ', 'Ladakh'),
  // Bangladesh
  bnd('খাগড়াছড়ি', 'Khagrachhari'),
  ...([['ঢাবি|বুয়েট|ঢামেক|জবি|শেকৃবি|ডাকসু', 'Dhaka'], ['জাকসু', 'Savar'], ['রাকসু|রামেক|রুয়েট', 'Rajshahi'],
    ['চবি|চমেক|চুয়েট|চাকসু', 'Chittagong'], ['কুবি', 'Comilla'], ['শাবিপ্রবি', 'Sylhet'], ['বেরোবি|রমেক', 'Rangpur'],
    ['নোবিপ্রবি', 'Noakhali'], ['পাবিপ্রবি', 'Pabna'], ['মাভাবিপ্রবি', 'Tangail'], ['যবিপ্রবি', 'Jashore'], ['হাবিপ্রবি', 'Dinajpur District'],
    ['বশেমুরবিপ্রবি', 'Gopalganj District'], ['পবিপ্রবি', 'Patuakhali'], ['বাকৃবি|মমেক', 'Mymensingh'], ['শেবাচিম', 'Barisal'],
    ['কুয়েট', 'Khulna']] as const).map(([names, as]) => bnBut(names, as, `…|${BN_STUDENT}`)),
  [new RegExp((`${HB}(?:জাবি(?:তে|কে|এর)?ও?${HE}(?![\\s-]*(?:…|${BN_STUDENT}))|জাবির(?=\\s+(?:উপাচার্য|প্রশাসন|ক্যাম্পাস|হল|ভিসি|`
    + 'প্রক্টর|রেজিস্ট্রার|সিন্ডিকেট|সিনেট)))').normalize('NFC'), 'gu'), 'Savar'],
  bnBut('রাবি', 'Rajshahi', `…|নদী|${BN_STUDENT}`),
  bnBut('মিরপুর', 'Dhaka', '…', 'কুষ্টিয়ার'), bnBut('মোহাম্মদপুর', 'Dhaka', '…', 'মাগুরার'),
  bnd('উত্তরা|গুলশান|বনানী|ধানমন্ডি|ধানমণ্ডি|যাত্রাবাড়ী|যাত্রাবাড়ি|মতিঝিল|পল্টন|নয়াপল্টন|শাহবাগ|বাড্ডা|রামপুরা|খিলগাঁও|তেজগাঁও|'
    + 'কারওয়ান\\s*বাজার|কাওরান\\s*বাজার|ফার্মগেট|মগবাজার|কামরাঙ্গীরচর|ডেমরা|আগারগাঁও|খিলক্ষেত|কাকরাইল|সেগুনবাগিচা|মালিবাগ|'
    + 'নীলক্ষেত|সায়েদাবাদ|কমলাপুর|হাতিরঝিল|বাংলামোটর|ভাটারা|রমনা|কুর্মিটোলা|গুলিস্তান', 'Dhaka'),
  bnd('সীতাকুণ্ড|সীতাকুন্ড|হাটহাজারী|পতেঙ্গা|আগ্রাবাদ|বাঁশখালী|মিরসরাই|রাঙ্গুনিয়া|পটিয়া', 'Chittagong'),
  bnd('উখিয়া|চকরিয়া|মহেশখালী|মাতারবাড়ী|মাতারবাড়ি', "Cox's Bazar"), bnd('সেন্ট\\s*মার্টিন', 'Teknaf'),
  bnd('রূপগঞ্জ|ফতুল্লা|সিদ্ধিরগঞ্জ|আড়াইহাজার', 'Narayanganj'), bnBut('সোনারগাঁও|সোনারগাঁ', 'Narayanganj', '…|হোটেল', 'হোটেল'),
  bnd('বেনাপোল', 'Jashore'), bnd('মোংলা|রামপাল', 'Bagerhat'), bnd('কুয়াকাটা|কলাপাড়া', 'Patuakhali'), bnd('রূপপুর|ঈশ্বরদী', 'Pabna'),
  bnd('শ্রীমঙ্গল', 'Moulvibazar'), bnd('পাইকগাছা', 'Khulna'), bnd('শিবচর', 'Madaripur'), bnd('দৌলতদিয়া|গোয়ালন্দ', 'Rajbari'),
  bnd('পাটুরিয়া', 'Manikganj'), bnd('আখাউড়া|আশুগঞ্জ', 'Brahmanbaria'), bnd('জাফলং|তামাবিল|গোয়াইনঘাট|কানাইঘাট|জকিগঞ্জ', 'Sylhet'),
  bnd('বুড়িমারী|পাটগ্রাম', 'Lalmonirhat'), bnd('তেঁতুলিয়া|বাংলাবান্ধা', 'Panchagarh'), bnd('চরফ্যাশন', 'Bhola'),
  bnd('কাপ্তাই|সাজেক', 'Rangamati'), bnd('মানিকছড়ি|দীঘিনালা|পানছড়ি|মাটিরাঙ্গা|গুইমারা', 'Khagrachhari'),
  bnd('থানচি|নাইক্ষ্যংছড়ি|ঘুমধুম', 'Bandarban'), bnd('সোনামসজিদ', 'Chapai Nawabganj'), bnd('কাপাসিয়া', 'Gazipur'),
  bnd('সিরাজদিখান', 'Munshiganj'), bnd('চৌদ্দগ্রাম|দাউদকান্দি|লাকসাম', 'Comilla'), bnBut('জাজিরা', 'Shariatpur', '…', 'আল'),
]
const BENGALI: Rule[] = [
  ...BN_NOT_WHERE,
  ...BN_DEC18,
  // Dec 24, 2026 (the stats chat's no-country read, claude/no-country-dec24.md; Devon, 2:29 PM ET: "Proceed on 1 and 2"): "বেলুড় মঠে" (at Belur Math, by Kolkata) named no place
  bn('বেলুড়', 'Kolkata'), bn('হাওড়া', 'Howrah'), bn('শিলিগুড়ি', 'Siliguri'), bn('দুর্গাপুর', 'West Bengal'), bn('আসানসোল', 'Asansol'),
  bn('বাংলাদেশ', 'Bangladesh'), bn('ঢাকা', 'Dhaka'), bn('চট্টগ্রাম', 'Chittagong'), bn('সিলেট', 'Sylhet'), bn('খুলনা', 'Khulna'),
  bn('রাজশাহী', 'Rajshahi'), bn('বরিশাল', 'Barisal'), bn('রংপুর', 'Rangpur'), bn('কক্সবাজার', "Cox's Bazar"),
  bn('ময়মনসিংহ', 'Mymensingh'), bn('কুমিল্লা', 'Comilla'), bnc('ভারত', 'India'), bn('কলকাতা', 'Kolkata'),
  bn('পশ্চিমবঙ্গ', 'West Bengal'), bnc('মিয়ানমার|মায়ানমার', 'Myanmar'), bnc('পাকিস্তান', 'Pakistan'), bnc('নেপাল', 'Nepal'),
  bnc('চীন', 'China'), bnc('যুক্তরাষ্ট্র|মার্কিন যুক্তরাষ্ট্র', 'United States'), bnc('রাশিয়া', 'Russia'), bnc('ইউক্রেন', 'Ukraine'),
  bnc('ইরান', 'Iran'), bnc('ইসরায়েল|ইসরাইল', 'Israel'), bn('গাজা', 'Gaza'), bnc('সৌদি আরব', 'Saudi Arabia'),
  bnc('যুক্তরাজ্য|ব্রিটেন', 'United Kingdom'), bnc('জাপান', 'Japan'),
  // Dec 5, 2026: a US jet down near Hormuz was pinned at Washington, Reko Diq's mine at Islamabad
  bn('হরমুজ|হোর্মুজ', 'Hormuz'), bn('বেলুচিস্তান|বালুচিস্তান', 'Balochistan'), bn('কোয়েটা', 'Quetta'),
  // Dec 8, 2026 map sweep: Bangladesh's district towns, read as Bangladesh until now (the map knew 5 of 64), with ড়, ঢ় and য়
  // written either way; the six that India has too as "X District". Not "ভোলা" (Bhola; also "to forget") nor
  // "রাজবাড়ী" (Rajbari; also a palace, "নাটোর রাজবাড়ী").
  bn('গাজীপুর', 'Gazipur'), bn('টাঙ্গাইল|টাঙাইল', 'Tangail'), bn('নারায়ণগঞ্জ|নারায়ণগঞ্জ', 'Narayanganj'), bn('বগুড়া|বগুড়া', 'Bogura'),
  bn('নোয়াখালী|নোয়াখালী', 'Noakhali'), bn('সিরাজগঞ্জ', 'Sirajganj'), bn('দিনাজপুর', 'Dinajpur District'),
  bn('ব্রাহ্মণবাড়িয়া|ব্রাহ্মণবাড়িয়া', 'Brahmanbaria'), bn('কিশোরগঞ্জ', 'Kishoreganj'), bn('যশোর', 'Jashore'), bn('পাবনা', 'Pabna'),
  bn('নওগাঁ', 'Naogaon'), bn('সুনামগঞ্জ', 'Sunamganj'), bn('চাঁদপুর', 'Chandpur District'), bn('নরসিংদী', 'Narsingdi'), bn('গাইবান্ধা', 'Gaibandha'),
  bn('জামালপুর', 'Jamalpur District'), bn('হবিগঞ্জ', 'Habiganj'), bn('নেত্রকোণা|নেত্রকোনা', 'Netrokona'), bn('সাভার', 'Savar'), bn('সাতক্ষীরা', 'Satkhira'),
  bn('ফরিদপুর', 'Faridpur District'), bn('কুষ্টিয়া|কুষ্টিয়া', 'Kushtia'), bn('মৌলভীবাজার', 'Moulvibazar'), bn('কুড়িগ্রাম|কুড়িগ্রাম', 'Kurigram'),
  bn('ঝিনাইদহ', 'Jhenaidah'), bn('লক্ষ্মীপুর', 'Lakshmipur'), bn('নাটোর', 'Natore'), bn('চাঁপাইনবাবগঞ্জ|চাঁপাই নবাবগঞ্জ', 'Chapai Nawabganj'),
  bn('নীলফামারী', 'Nilphamari'), bn('ফেনী', 'Feni'), bn('মুন্সীগঞ্জ|মুন্সিগঞ্জ', 'Munshiganj'), bn('বাগেরহাট', 'Bagerhat'),
  bn('মানিকগঞ্জ', 'Manikganj'), bn('পটুয়াখালী|পটুয়াখালী', 'Patuakhali'), bn('ঠাকুরগাঁও', 'Thakurgaon'), bn('শেরপুর', 'Sherpur District'),
  bn('লালমনিরহাট', 'Lalmonirhat'), bn('গোপালগঞ্জ', 'Gopalganj District'), bn('শরীয়তপুর|শরীয়তপুর', 'Shariatpur'), bn('মাদারীপুর', 'Madaripur'),
  bn('চুয়াডাঙ্গা|চুয়াডাঙ্গা', 'Chuadanga'), bn('পঞ্চগড়|পঞ্চগড়', 'Panchagarh'), bn('পিরোজপুর', 'Pirojpur'),
  bn('মাগুরা', 'Magura'), bn('কেরানীগঞ্জ', 'Keraniganj'), bn('জয়পুরহাট|জয়পুরহাট', 'Joypurhat'), bn('বরগুনা', 'Barguna'),
  bn('নড়াইল|নড়াইল', 'Narail'), bn('মেহেরপুর', 'Meherpur'), bn('কালিয়াকৈর|কালিয়াকৈর', 'Kaliakair'), bn('ঝালকাঠি', 'Jhalokati'),
  bn('রাঙ্গামাটি|রাঙামাটি', 'Rangamati'), bn('বান্দরবান', 'Bandarban'), bn('টঙ্গী', 'Tongi'), bn('সন্দ্বীপ', 'Sandwip'), bn('মাইজদী', 'Maijdee'),
  bn('ভাসানচর|ভাসান চর', 'Bhasan Char'), bn('আশুলিয়া|আশুলিয়া', 'Ashulia'), bn('কুতুপালং', 'Kutupalong'), bn('টেকনাফ', 'Teknaf'),
  // Dec 16, 2026 (Devon, 1:28 PM: "Yes proceed", to teaching the place reader the Russian and Bengali spellings of country
  // names): the world's countries and capitals. Until now the list knew 20 countries beside Bangladesh's own places, so
  // "সিরিয়ায় জাতিসংঘের চৌকিতে ইসরাইলি গোলা" (Amar Desh) named no place and, with only Bangladeshi papers telling it, was drawn as
  // Bangladesh. Nouns only, not the adjectives ("ইরানি", "জাপানি"), with মার্কিন, Bengali's word for the US before a noun
  // ("মার্কিন প্রেসিডেন্ট"). Not England (mostly the cricket side), Mumbai (mostly the IPL side) nor Riyadh (also a name, a cricketer's). Jordan as its
  // people ("Jordanian"), as the English place-finder knows the country.
  bnc('সিরিয়া', 'Syria'), bnc('লেবানন', 'Lebanon'), bnc('ইরাক', 'Iraq'), bnc('ফিলিস্তিন', 'Palestine'), bnc('জর্ডান', 'Jordanian'),
  bnc('মিসর|মিশর', 'Egypt'), bnc('তুরস্ক', 'Turkey'), bnc('কাতার', 'Qatar'), bnc('সংযুক্ত আরব আমিরাত|আমিরাত', 'United Arab Emirates'),
  bnc('কুয়েত', 'Kuwait'), bnc('ওমান', 'Oman'), bnc('বাহরাইন', 'Bahrain'), bnc('ইয়েমেন', 'Yemen'), bnc('আফগানিস্তান', 'Afghanistan'),
  bnc('শ্রীলঙ্কা', 'Sri Lanka'), bnc('মালদ্বীপ', 'Maldives'), bnc('ভুটান', 'Bhutan'), bnc('মালয়েশিয়া', 'Malaysia'),
  bnc('সিঙ্গাপুর', 'Singapore'), bnc('ইন্দোনেশিয়া', 'Indonesia'), bnc('থাইল্যান্ড', 'Thailand'), bnc('ভিয়েতনাম', 'Vietnam'),
  bnc('ফিলিপাইন', 'Philippines'), bnc('কম্বোডিয়া', 'Cambodia'), bnc('দক্ষিণ কোরিয়া', 'South Korea'), bnc('উত্তর কোরিয়া', 'North Korea'),
  bnc('তাইওয়ান', 'Taiwan'), bnc('হংকং', 'Hong Kong'), bnc('অস্ট্রেলিয়া', 'Australia'), bnc('নিউজিল্যান্ড', 'New Zealand'),
  bnc('কানাডা', 'Canada'), bnc('মেক্সিকো', 'Mexico'), bnc('ব্রাজিল', 'Brazil'), bnc('আর্জেন্টিনা', 'Argentina'), bnc('ভেনেজুয়েলা', 'Venezuela'),
  bnc('কিউবা', 'Cuba'), bnc('কলম্বিয়া', 'Colombia'), bnc('জার্মানি', 'Germany'), bnc('ফ্রান্স', 'France'), bnc('ইতালি', 'Italy'),
  bnc('স্পেন', 'Spain'), bnc('পর্তুগাল', 'Portugal'), bnc('নেদারল্যান্ডস', 'Netherlands'), bnc('বেলজিয়াম', 'Belgium'),
  bnc('সুইজারল্যান্ড', 'Switzerland'), bnc('সুইডেন', 'Sweden'), bnc('নরওয়ে', 'Norway'), bnc('ডেনমার্ক', 'Denmark'), bnc('ফিনল্যান্ড', 'Finland'),
  bnc('পোল্যান্ড', 'Poland'), bnc('গ্রিস|গ্রীস', 'Greece'), bnc('অস্ট্রিয়া', 'Austria'), bnc('আয়ারল্যান্ড', 'Ireland'),
  bnc('দক্ষিণ আফ্রিকা', 'South Africa'), bnc('নাইজেরিয়া', 'Nigeria'), bnc('কেনিয়া', 'Kenya'), bnc('ইথিওপিয়া', 'Ethiopia'),
  bnc('সুদান', 'Sudan'), bnc('লিবিয়া', 'Libya'), bnc('মরক্কো', 'Morocco'), bnc('আলজেরিয়া', 'Algeria'), bnc('তিউনিসিয়া', 'Tunisia'),
  bnc('সোমালিয়া', 'Somalia'), bnc('ওয়াশিংটন', 'Washington'), bnc('নিউইয়র্ক|নিউ ইয়র্ক', 'New York'), bnc('লন্ডন', 'London'),
  bnc('প্যারিস', 'Paris'), bnc('মস্কো', 'Moscow'), bnc('বেইজিং', 'Beijing'), bnc('টোকিও', 'Tokyo'),
  bnc('নয়াদিল্লি|নয়া দিল্লি|দিল্লি', 'New Delhi'), bnc('তেহরান', 'Tehran'), bnc('দোহা', 'Doha'),
  bnc('জেরুজালেম', 'Jerusalem'), bnc('দামেস্ক', 'Damascus'), bnc('বৈরুত', 'Beirut'), bnc('কায়রো', 'Cairo'), bnc('ইসলামাবাদ', 'Islamabad'),
  bnc('করাচি', 'Karachi'), bnc('লাহোর', 'Lahore'), bnc('কাবুল', 'Kabul'), bnc('কাঠমান্ডু', 'Kathmandu'), bnc('কলম্বো', 'Colombo'),
  bnc('দুবাই', 'Dubai'), bnc('আবুধাবি', 'Abu Dhabi'), bnc('কুয়ালালামপুর', 'Kuala Lumpur'), bnc('ব্যাংকক', 'Bangkok'),
  bnc('জাকার্তা', 'Jakarta'), bnc('ইয়াঙ্গুন', 'Yangon'), bnc('রাখাইন', 'Rakhine'), bnc('কিয়েভ|কিইভ', 'Kyiv'), bnc('বার্লিন', 'Berlin'),
  bnc('জেনেভা', 'Geneva'), bnc('ব্রাসেলস', 'Brussels'), bnc('মার্কিন', 'United States'),
  // A match, "বাংলাদেশ বনাম অস্ট্রেলিয়া", reads "v" as English headlines write it, so with both sides named it is in neither
  // (news-rss.ts FIXTURE_HEADLINE): a Test against Australia is not in Australia
  [new RegExp(`${HB}বনাম${HE}`.normalize('NFC'), 'gu'), 'vs'],
]

/**
 * Hebrew (Nov 19, 2026: Bizportal, the list's first Hebrew feed). Its little words join the name as one letter
 * ("בישראל" in Israel, "לעזה" to Gaza, "מאיראן" from Iran, "והמצרים"), so a name may carry one or two of them.
 */
const he = (alts: string, as: string): Rule => [new RegExp(`${HB}(?:[ובכלמהש]{0,3})(?:${alts})${HE}`, 'gu'), as]
const HEBREW: Rule[] = [
  he('ישראל', 'Israel'), he('תל אביב', 'Tel Aviv'), he('ירושלים', 'Jerusalem'), he('חיפה', 'Haifa'), he('עזה', 'Gaza'),
  he('ארה"ב|ארה״ב|ארצות הברית', 'United States'), he('איראן', 'Iran'), he('לבנון', 'Lebanon'), he('סוריה', 'Syria'),
  he('מצרים', 'Egypt'), he('ירדן', 'Jordanian'), he('רוסיה', 'Russia'), he('אוקראינה', 'Ukraine'), he('סין', 'China'),
  he('בריטניה', 'United Kingdom'), he('צרפת', 'France'), he('גרמניה', 'Germany'), he('יפן', 'Japan'),
  // Dec 24, 2026 (the stats chat's no-country read, claude/no-country-dec24.md; Devon, 2:29 PM ET: "Proceed on 1 and 2"): walla's "צבא כווית" (Kuwait's army) and "בלאנוס שבארגנטינה" (in Lanús, Argentina) named no place
  he('כווית', 'Kuwait'), he('ארגנטינה', 'Argentina'), he('ברזיל', 'Brazil'), he('מקסיקו', 'Mexico'), he('קנדה', 'Canada'),
  he('איטליה', 'Italy'), he('ספרד', 'Spain'), he('יוון', 'Greece'), he('קפריסין', 'Cyprus'), he('טורקיה', 'Turkey'),
  he('פולין', 'Poland'), he('הודו', 'India'), he('אוסטרליה', 'Australia'), he('קטאר', 'Qatar'), he('סעודיה|ערב הסעודית', 'Saudi Arabia'),
  he('עיראק', 'Iraq'), he('תימן', 'Yemen'), he('איחוד האמירויות|האמירויות', 'United Arab Emirates'), he('מרוקו', 'Morocco'),
  he('ביירות', 'Beirut'), he('דמשק', 'Damascus'), he('קהיר', 'Cairo'), he('טהרן', 'Tehran'), he('וושינגטון', 'Washington'),
  he('מוסקבה', 'Moscow'), he('קייב|קייב', 'Kyiv'), he('לונדון', 'London'), he('פריז', 'Paris'), he('ברלין', 'Berlin'),
  he('ניו יורק', 'New York'), he('הבית הלבן', 'White House'), he('רמאללה', 'Ramallah'), he('ג\'נין|ג׳נין', 'Jenin'),
  he('שכם', 'Nablus'), he('חברון', 'Hebron'), he('יהודה ושומרון|הגדה המערבית|הגדה', 'West Bank'), he('עכו', 'Israel'),
  he('נתניה', 'Netanya'), he('באר שבע', 'Beersheba'), he('אשדוד', 'Ashdod'), he('אשקלון', 'Ashkelon'), he('אילת', 'Eilat'),
  he('נצרת', 'Nazareth'), he('טבריה', 'Tiberias'), he('רמת גן', 'Ramat Gan'), he('הרצליה', 'Herzliya'), he('פתח תקווה', 'Petah Tikva'),
  he('ראשון לציון', 'Rishon LeZion'), he('חולון', 'Holon'), he('בני ברק', 'Bnei Brak'), he('רחובות', 'Rehovot'), he('שדרות', 'Sderot'),
  he('הגליל', 'Israel'), he('הנגב', 'Israel'), 
]

/**
 * Slovak, Estonian and Latvian (Nov 19, 2026: the thin-countries round's first feeds in them). Their case endings join
 * the name ("v Rusku", "Venemaal", "Krievijā"), so the forms they take are listed; the adjectives ("ruský", "Vene",
 * "Krievijas" aside) are not places.
 */
const SLOVAK: Rule[] = [
  r('rusk[oua]|ruskom', 'Russia'), r('ukrajin[aeuy]|ukrajinou', 'Ukraine'), r('nemeck[oua]|nemeckom', 'Germany'),
  r('rak[uú]sk[oua]', 'Austria'), r('maďarsk[oua]', 'Hungary'), r('poľsk[oua]', 'Poland'), r('česk[oua]|česká republika|českej republike', 'Czech Republic'),
  r('francúzsk[oua]', 'France'), r('veľk[aá] británi[ae]|veľkej británii', 'United Kingdom'), r('čín[aeuy]|číne', 'China'),
  r('spojen[ée] štáty|spojených štátoch|usa', 'United States'), r('izrael[ia]?|izraeli', 'Israel'),
]
const ESTONIAN: Rule[] = [
  r('venemaa(?:l|le|lt|ga|st|sse|d)?', 'Russia'), r('ukraina(?:s|sse|st|l|le|lt|ga|t)?', 'Ukraine'), r('saksamaa(?:l|le|lt|ga|d)?', 'Germany'),
  r('soome(?:s|sse|st|ga)?', 'Finland'), r('läti(?:s|sse|st|ga)?', 'Latvia'), r('leedu(?:s|sse|st|ga)?', 'Lithuania'),
  r('rootsi(?:s|sse|st|ga)?', 'Sweden'), r('hiina(?:s|sse|st|ga)?', 'China'), r('prantsusmaa(?:l|le|lt|ga)?', 'France'),
  r('suurbritannia(?:s|sse|st|ga)?', 'United Kingdom'), r('ameerika ühendriigi(?:d|des|dega|dest)?|usa(?:s|sse|st|ga)?', 'United States'),
  // Dec 17, 2026: Estonian cities and more countries. Delfi's "Brüsselis" (in Brussels) and "Tallinna börsil" (on Tallinn's
  // exchange) had no pin or sat at the wrong country. The ending joins the name: -s in, -sse into, -st from, -l on, -le to, -ga with.
  r('br[üu]ssel(?:i|is|isse|ist|il|ile|ilt|iga)?', 'Brussels'), r('tallinn(?:a|as|asse|ast|al|ale|alt|aga)?', 'Tallinn'),
  r('tartu(?:s|sse|st|l|le|lt|ga)?', 'Tartu'), r('narva(?:s|sse|st|l|le|lt|ga)?', 'Narva'), r('pärnu(?:s|sse|st|l|le|lt|ga)?', 'Pärnu'),
  r('washington(?:i|is|isse|ist)?', 'Washington'), r('moskva(?:s|sse|st|l|le|lt|ga)?', 'Moscow'), r('kiiev(?:i|is|isse|ist)?', 'Kyiv'),
  r('londo(?:n|ni|nis|nisse|nist)', 'London'), r('berliin(?:i|is|isse|ist)?', 'Berlin'), r('pariis(?:i|is|isse|ist)?', 'Paris'),
  r('varssavi(?:s|sse|st)?', 'Warsaw'), r('riia(?:s|sse|st)?', 'Riga'), r('vilnius(?:es|esse|est)?', 'Vilnius'), r('helsingi(?:s|sse|st)?', 'Helsinki'),
  r('poola(?:s|sse|st|l|le|lt|ga)?', 'Poland'), r('iisrael(?:i|is|isse|ist)?', 'Israel'), r('iraan(?:i|is|isse|ist)?', 'Iran'),
  r('türgi(?:s|sse|st|ga)?', 'Turkey'), r('valgevene(?:s|sse|st|ga)?', 'Belarus'), r('moldova(?:s|sse|st|l|le|lt|ga)?', 'Moldova'),
  r('hispaania(?:s|sse|st|ga)?', 'Spain'), r('itaalia(?:s|sse|st|ga)?', 'Italy'), r('jaapan(?:i|is|isse|ist)?', 'Japan'),
  r('india(?:s|sse|st|ga)?', 'India'), r('süüria(?:s|sse|st|ga)?', 'Syria'), r('gruusia(?:s|sse|st|ga)?', 'Republic of Georgia'),
  r('taani(?:s|sse|st|ga)?', 'Denmark'), r('norra(?:s|sse|st|ga)?', 'Norway'), r('gaza(?:s|sse|st)?', 'Gaza'),
]
const LATVIAN: Rule[] = [
  r('krievij[aāsiu]|krievijā', 'Russia'), r('ukrain[aāsiu]|ukrainā', 'Ukraine'), r('vācij[aāsiu]|vācijā', 'Germany'),
  r('lietuv[aāsiu]|lietuvā', 'Lithuania'), r('igaunij[aāsiu]|igaunijā', 'Estonia'), r('polij[aāsiu]|polijā', 'Poland'),
  r('ķīn[aāsiu]|ķīnā', 'China'), r('francij[aāsiu]|francijā', 'France'), r('lielbritānij[aāsiu]|lielbritānijā', 'United Kingdom'),
  r('zviedrij[aāsiu]|zviedrijā', 'Sweden'), r('somij[aāsiu]|somijā', 'Finland'), r('asv', 'United States'),
]

/**
 * Bulgarian, Macedonian, Norwegian, Finnish and Icelandic (Nov 19, 2026: the push to 1,000's first feeds in them);
 * Croatian is read with the Montenegrin names, the same words. Finnish and Icelandic join their case endings to the
 * name ("Venäjällä", "Úkraínu"), so the forms they take are listed.
 */
const BULGARIAN: Rule[] = [
  // Dec 24, 2026 (the stats chat's no-country read, claude/no-country-dec24.md; Devon, 2:29 PM ET: "Proceed on 1 and 2"): fakti.bg's "какво би задържало младите в България" named no place: Bulgaria, its towns, its people's adjective
  r('българи(?:я|ята)', 'Bulgaria'), r('софия', 'Sofia'), r('пловдив', 'Plovdiv'), r('варна', 'Varna'), r('бургас', 'Burgas'),
  r('русе', 'Bulgaria'), r('стара\\s+загора', 'Stara Zagora'), r('плевен', 'Pleven'), r('благоевград', 'Blagoevgrad'),
  r('велико\\s+търново', 'Veliko Tarnovo'), r('шумен', 'Bulgaria'), r('добрич', 'Dobrich'), r('сливен', 'Sliven'), r('хасково', 'Haskovo'),
  r('скопие', 'Skopje'), r('белград', 'Belgrade'), r('атина', 'Athens'), r('букурещ', 'Bucharest'), r('истанбул', 'Istanbul'),
  r('руск(?:и|а|о|ите|ия)', 'Russia'), r('украинск\\p{L}*', 'Ukraine'), r('турск\\p{L}*', 'Turkey'), r('гръцк\\p{L}*', 'Greece'),
  r('сръбск\\p{L}*', 'Serbia'), r('румънск\\p{L}*', 'Romania'), r('германск\\p{L}*|немск\\p{L}*', 'Germany'), r('френск\\p{L}*', 'France'),
  r('китайск\\p{L}*', 'China'), r('израелск\\p{L}*', 'Israel'), r('иранск\\p{L}*', 'Iran'), r('македонск\\p{L}*', 'North Macedonia'),
  r('български\\p{L}*|българск\\p{L}*', 'Bulgaria'),
  r('русия', 'Russia'), r('украйна', 'Ukraine'), r('германия', 'Germany'), r('турция', 'Turkey'), r('гърция', 'Greece'),
  r('румъния', 'Romania'), r('сърбия', 'Serbia'), r('северна македония', 'North Macedonia'), r('сащ', 'United States'),
  r('китай', 'China'), r('франция', 'France'), r('великобритания', 'United Kingdom'), r('израел', 'Israel'), r('иран', 'Iran'),
  // Dec 3, 2026: a Bulgarian story on Nepal's floods had no pin; the definite article (Непалът, Индията) is allowed
  r('непал(?:ът|та)?', 'Nepal'), r('бангладеш(?:ът|та)?', 'Bangladesh'), r('пакистан(?:ът|та)?', 'Pakistan'),
  r('афганистан(?:ът|та)?', 'Afghanistan'), r('индия(?:ът|та)?', 'India'), r('шри ланка(?:ът|та)?', 'Sri Lanka'),
  r('мианмар(?:ът|та)?', 'Myanmar'), r('тайланд(?:ът|та)?', 'Thailand'), r('виетнам(?:ът|та)?', 'Vietnam'),
  r('филипините(?:ът|та)?', 'Philippines'), r('индонезия(?:ът|та)?', 'Indonesia'), r('малайзия(?:ът|та)?', 'Malaysia'),
  r('сингапур(?:ът|та)?', 'Singapore'), r('камбоджа(?:ът|та)?', 'Cambodia'), r('монголия(?:ът|та)?', 'Mongolia'),
  r('казахстан(?:ът|та)?', 'Kazakhstan'), r('узбекистан(?:ът|та)?', 'Uzbekistan'),
  r('армения(?:ът|та)?', 'Armenia'), r('азербайджан(?:ът|та)?', 'Azerbaijan'), r('ирак(?:ът|та)?', 'Iraq'),
  r('ливан(?:ът|та)?', 'Lebanon'), r('саудитска арабия(?:ът|та)?', 'Saudi Arabia'),
  r('йемен(?:ът|та)?', 'Yemen'), r('египет(?:ът|та)?', 'Egypt'), r('либия(?:ът|та)?', 'Libya'),
  r('судан(?:ът|та)?', 'Sudan'), r('етиопия(?:ът|та)?', 'Ethiopia'), r('кения(?:ът|та)?', 'Kenya'),
  r('нигерия(?:ът|та)?', 'Nigeria'), r('мароко(?:ът|та)?', 'Morocco'), r('алжир(?:ът|та)?', 'Algeria'),
  r('тунис(?:ът|та)?', 'Tunisia'), r('куба(?:ът|та)?', 'Cuba'), r('венецуела(?:ът|та)?', 'Venezuela'),
  r('колумбия(?:ът|та)?', 'Colombia'), r('аржентина(?:ът|та)?', 'Argentina'), r('бразилия(?:ът|та)?', 'Brazil'),
  r('мексико(?:ът|та)?', 'Mexico'), r('еквадор(?:ът|та)?', 'Ecuador'), r('боливия(?:ът|та)?', 'Bolivia'),
  r('хаити(?:ът|та)?', 'Haiti'), r('албания(?:ът|та)?', 'Albania'), r('косово(?:ът|та)?', 'Kosovo'),
  r('хърватия(?:ът|та)?', 'Croatia'), r('словения(?:ът|та)?', 'Slovenia'), r('словакия(?:ът|та)?', 'Slovakia'),
  r('чехия(?:ът|та)?', 'Czechia'), r('австрия(?:ът|та)?', 'Austria'), r('швейцария(?:ът|та)?', 'Switzerland'),
  r('холандия(?:ът|та)?', 'Netherlands'), r('белгия(?:ът|та)?', 'Belgium'), r('испания(?:ът|та)?', 'Spain'),
  r('португалия(?:ът|та)?', 'Portugal'), r('италия(?:ът|та)?', 'Italy'), r('норвегия(?:ът|та)?', 'Norway'),
  r('швеция(?:ът|та)?', 'Sweden'), r('финландия(?:ът|та)?', 'Finland'), r('дания(?:ът|та)?', 'Denmark'),
  r('ирландия(?:ът|та)?', 'Ireland'), r('литва(?:ът|та)?', 'Lithuania'), r('латвия(?:ът|та)?', 'Latvia'),
  r('естония(?:ът|та)?', 'Estonia'), r('австралия(?:ът|та)?', 'Australia'), r('канада(?:ът|та)?', 'Canada'),
  r('япония(?:ът|та)?', 'Japan'), r('полша(?:ът|та)?', 'Poland'), r('унгария(?:ът|та)?', 'Hungary'),
  r('молдова(?:ът|та)?', 'Moldova'), r('беларус(?:ът|та)?', 'Belarus'), r('тайван(?:ът|та)?', 'Taiwan'),
  r('южна африка(?:ът|та)?', 'South Africa'), r('сирия(?:ът|та)?', 'Syria'), r('палестина(?:ът|та)?', 'Palestine'),
  r('черна гора(?:ът|та)?', 'Montenegro'), r('босна и херцеговина(?:ът|та)?', 'Bosnia and Herzegovina'),
  r('кипър(?:ът|та)?', 'Cyprus'),
]
const MACEDONIAN: Rule[] = [
  // Dec 24, 2026 (the stats chat's no-country read, claude/no-country-dec24.md; Devon, 2:29 PM ET: "Proceed on 1 and 2"): Macedonian forms of the country and towns
  r('скопје', 'Skopje'), r('(?:северна\\s+)?македонија', 'North Macedonia'), r('битола', 'Bitola'), r('куманово', 'Kumanovo'),
  r('охрид', 'Ohrid'), r('тетово', 'Tetovo'), r('белград', 'Belgrade'), r('софија', 'Sofia'),
  r('русија', 'Russia'), r('украина', 'Ukraine'), r('германија', 'Germany'), r('турција', 'Turkey'), r('грција', 'Greece'),
  r('бугарија', 'Bulgaria'), r('србија', 'Serbia'), r('албанија', 'Albania'), r('косово', 'Kosovo'), r('сад', 'United States'),
  r('кина', 'China'), r('франција', 'France'), r('израел', 'Israel'),
  // Dec 3, 2026: the same round of countries as Bulgarian
  r('непал', 'Nepal'), r('бангладеш', 'Bangladesh'), r('пакистан', 'Pakistan'), r('авганистан', 'Afghanistan'),
  r('индија', 'India'), r('шри ланка', 'Sri Lanka'), r('мјанмар', 'Myanmar'), r('тајланд', 'Thailand'),
  r('виетнам', 'Vietnam'), r('филипини', 'Philippines'), r('индонезија', 'Indonesia'), r('малезија', 'Malaysia'),
  r('сингапур', 'Singapore'), r('камбоџа', 'Cambodia'), r('монголија', 'Mongolia'), r('казахстан', 'Kazakhstan'),
  r('узбекистан', 'Uzbekistan'), r('ерменија', 'Armenia'), r('азербејџан', 'Azerbaijan'),
  r('ирак', 'Iraq'), r('либан', 'Lebanon'), r('саудиска арабија', 'Saudi Arabia'), r('јемен', 'Yemen'),
  r('египет', 'Egypt'), r('либија', 'Libya'), r('судан', 'Sudan'), r('етиопија', 'Ethiopia'), r('кенија', 'Kenya'),
  r('нигерија', 'Nigeria'), r('мароко', 'Morocco'), r('алжир', 'Algeria'), r('тунис', 'Tunisia'), r('куба', 'Cuba'),
  r('венецуела', 'Venezuela'), r('колумбија', 'Colombia'), r('аргентина', 'Argentina'), r('бразил', 'Brazil'),
  r('мексико', 'Mexico'), r('еквадор', 'Ecuador'), r('боливија', 'Bolivia'), r('хаити', 'Haiti'),
  r('хрватска', 'Croatia'), r('словенија', 'Slovenia'), r('словачка', 'Slovakia'), r('чешка', 'Czechia'),
  r('австрија', 'Austria'), r('швајцарија', 'Switzerland'), r('холандија', 'Netherlands'), r('белгија', 'Belgium'),
  r('шпанија', 'Spain'), r('португалија', 'Portugal'), r('италија', 'Italy'), r('норвешка', 'Norway'),
  r('шведска', 'Sweden'), r('финска', 'Finland'), r('данска', 'Denmark'), r('ирска', 'Ireland'),
  r('литванија', 'Lithuania'), r('латвија', 'Latvia'), r('естонија', 'Estonia'), r('австралија', 'Australia'),
  r('канада', 'Canada'), r('јапонија', 'Japan'), r('полска', 'Poland'), r('унгарија', 'Hungary'),
  r('молдавија', 'Moldova'), r('белорусија', 'Belarus'), r('тајван', 'Taiwan'), r('сирија', 'Syria'),
  r('палестина', 'Palestine'), r('црна гора', 'Montenegro'), r('босна и херцеговина', 'Bosnia and Herzegovina'),
  r('кипар', 'Cyprus'),
]
const NORWEGIAN: Rule[] = [
  r('russland', 'Russia'), r('ukraina', 'Ukraine'), r('tyskland', 'Germany'), r('sverige', 'Sweden'), r('danmark', 'Denmark'),
  r('finland', 'Finland'), r('kina', 'China'), r('frankrike', 'France'), r('storbritannia', 'United Kingdom'), r('usa', 'United States'),
  r('israel', 'Israel'), r('iran', 'Iran'), r('svalbard', 'Svalbard'),
]
const FINNISH: Rule[] = [
  // Dec 24, 2026 (the stats chat's no-country read, claude/no-country-dec24.md; Devon, 2:29 PM ET: "Proceed on 1 and 2"): hs.fi's "Jätkäsaaressa" named no place; Finland and its towns in their cases
  r('suomi|suomessa|suomen|suomeen|suomesta|suomea|suomelle|suomella', 'Finland'),
  r('helsinki|helsingissä|helsingin|helsinkiin|helsingistä|helsingille', 'Helsinki'), r('jätkäsaar(?:i|essa|en|een|esta)', 'Helsinki'),
  r('espoo|espoossa|espoon|espooseen|espoosta', 'Espoo'), r('vantaa|vantaalla|vantaan|vantaalle|vantaalta', 'Helsinki'),
  r('tampere|tampereella|tampereen|tampereelle|tampereelta', 'Tampere'), r('turku|turussa|turun|turkuun|turusta', 'Turku'),
  r('oulu|oulussa|oulun|ouluun|oulusta', 'Oulu'), r('jyväskylä|jyväskylässä|jyväskylän', 'Jyvaskyla'), r('kuopio(?:ssa|n|on|sta)?', 'Kuopio'),
  r('rovaniemi|rovaniemellä|rovaniemen', 'Rovaniemi'), r('lappi|lapissa|lapin|lappiin', 'Finland'),
  r('venäjä(?:llä|lle|ltä|n|ä|stä|än)?|venäjää', 'Russia'), r('ukraina(?:n|ssa|an|sta|lle|lla)?|ukrainaa', 'Ukraine'),
  r('ruotsi(?:n|ssa|in|sta)?|ruotsia', 'Sweden'), r('saksa(?:n|ssa|an|sta)?|saksaa', 'Germany'), r('viro(?:n|ssa|on|sta)?|viroa', 'Estonia'),
  r('norja(?:n|ssa|an|sta)?|norjaa', 'Norway'), r('kiina(?:n|ssa|an|sta)?|kiinaa', 'China'), r('ranska(?:n|ssa|an|sta)?|ranskaa', 'France'),
  r('yhdysvallat|yhdysvaltojen|yhdysvalloissa|yhdysvaltoihin', 'United States'), r('israel(?:in|issa|iin)?', 'Israel'),
]
const ICELANDIC: Rule[] = [
  r('rússland(?:i|s)?', 'Russia'), r('úkraín(?:a|u|ar)', 'Ukraine'), r('bandaríkin|bandaríkjunum|bandaríkjanna', 'United States'),
  r('noreg(?:ur|i|s)', 'Norway'), r('danmörk(?:u)?|danmerkur', 'Denmark'), r('svíþjóð(?:ar)?', 'Sweden'), r('þýskaland(?:i|s)?', 'Germany'),
  r('bretland(?:i|s)?', 'United Kingdom'), r('grænland(?:i|s)?', 'Greenland'), r('kína', 'China'), r('ísrael', 'Israel'),
]

/**
 * Georgian and Somali (Nov 19, 2026: Netgazeti and Caasimada, the push to 1,000's first feeds in them). Georgian joins
 * its case endings to the name ("რუსეთში" in Russia, "უკრაინაში" in Ukraine), so a name may carry one.
 */
const ka = (alts: string, as: string): Rule => [new RegExp(`${HB}(?:${alts})(?:ში|ის|მა|ს|დან|თან|ზე)?${HE}`, 'gu'), as]
const GEORGIAN: Rule[] = [
  ka('საქართველო|საქართველოს|საქართველოში', 'Republic of Georgia'), ka('თბილის[ი]?', 'Tbilisi'), ka('ბათუმ[ი]?', 'Batumi'), ka('რუსეთ[ი]?', 'Russia'),
  ka('უკრაინა|უკრაინ', 'Ukraine'), ka('სომხეთ[ი]?', 'Armenia'),
  ka('აზერბაიჯან[ი]?', 'Azerbaijan'), ka('თურქეთ[ი]?', 'Turkey'), ka('აშშ', 'United States'),
]
const SOMALI: Rule[] = [
  r('muqdisho', 'Mogadishu'), r('soomaaliya', 'Somalia'), r('soomaaliland', 'Somaliland'), r('puntland|garoowe', 'Garowe'),
  r('hargeysa', 'Hargeisa'), r('kismaayo', 'Kismayo'), r('baydhabo', 'Baidoa'), r('gaalkacyo', 'Galkayo'), r('itoobiya', 'Ethiopia'),
  r('kenya', 'Kenya'), r('jabuuti', 'Djibouti'), r('imaaraadka', 'United Arab Emirates'), r('mareykanka', 'United States'),
]

/**
 * The languages of India's own scripts, Sindhi and Amharic (Nov 19, 2026; Devon, 5:33 PM: "more local language
 * coverage"): Tamil, Telugu, Kannada, Malayalam, Marathi, Gujarati, Odia and Assamese join their endings to a name
 * ("சென்னையில்", in Chennai; "हैदराबादमध्ये"; "ভাৰতত"), so a name is read from its start and the whole word taken;
 * Amharic puts its little words before it ("በአዲስ አበባ", in Addis Ababa). Hyderabad is read as Telangana (Pakistan
 * has one too), Sindhi's as Sindh. Left out: short names that begin other words (Tamil "காசா", Gaza, begins "காசாளர்",
 * a cashier; "சீன", Chinese, begins "சீனிவாசன்", a name).
 */
const ag = (alts: string, as: string): Rule => [new RegExp(`${HB}(?:${alts})[\\p{L}\\p{M}]*`, 'gu'), as]
const TAMIL: Rule[] = [
  ag('இந்திய', 'India'), ag('தமிழ்நாட|தமிழக', 'Tamil Nadu'), ag('சென்னை', 'Chennai'), ag('கோவை|கோயம்புத்தூ', 'Coimbatore'),
  ag('மதுரை', 'Madurai'), ag('புதுச்சேரி', 'Puducherry'), ag('கேரள', 'Kerala'), ag('கர்நாடக', 'Karnataka'),
  ag('டெல்லி|தில்லி', 'New Delhi'), ag('மும்பை', 'Mumbai'), ag('பெங்களூ', 'Bengaluru'), ag('இலங்கை', 'Sri Lanka'),
  ag('கொழும்ப', 'Colombo'), ag('யாழ்ப்பாண', 'Jaffna'), ag('பாகிஸ்தான', 'Pakistan'), ag('வங்கதேச', 'Bangladesh'),
  ag('நேபாள', 'Nepal'), ag('சீனா', 'China'), ag('அமெரிக்க', 'United States'), ag('ரஷ்ய', 'Russia'), ag('உக்ரைன', 'Ukraine'),
  ag('ஈரான', 'Iran'), ag('இஸ்ரேல', 'Israel'), ag('ஜப்பான', 'Japan'), ag('பிரிட்டன', 'United Kingdom'),
  // Tamil Nadu's towns (Dec 10, 2026 live read: Dinamani's "தூத்துக்குடியில் இன்று மின்தடை" and "நெல்லை மாவட்டத்தில்..."
  // had no pin; indic-places.ts knew them for the entity links but this table, which makes the pin, did not)
  ag('திருச்சிராப்பள்ளி|திருச்சி', 'Tiruchirappalli'), ag('திருநெல்வேலி|நெல்லை', 'Tirunelveli'), ag('தூத்துக்குடி', 'Tuticorin'),
  ag('தஞ்சாவூர', 'Thanjavur'), ag('வேலூர', 'Vellore'), ag('திருப்பூர', 'Tiruppur'), ag('நாகர்கோவில', 'Nagercoil'),
  ag('திண்டுக்கல', 'Dindigul'), ag('காஞ்சிபுரம', 'Kanchipuram'), ag('கடலூர', 'Cuddalore'), ag('திருவண்ணாமலை', 'Tiruvannamalai'),
  ag('திருப்பரங்குன்றம', 'Madurai'),
  // Dec 16, 2026, night (Devon, 7:24 PM ET: "Can you do it tonight?"): the districts and towns of the Dec 16 headlines that had no
  // pin, the other states, and the countries the other languages' tables have. A name that begins other words is cut short:
  // தேனிலவு (honeymoon) is no Theni, பிரான்சிஸ் no France
  ag('சேலம|சேலத்', 'Salem, Tamil Nadu'), ag('ஈரோடு|ஈரோட்ட', 'Tamil Nadu'), ag('நாமக்கல', 'Tamil Nadu'), ag('கிருஷ்ணகிரி', 'Tamil Nadu'),
  ag('தர்மபுரி|தருமபுரி', 'Tamil Nadu'), ag('ஓசூர', 'Tamil Nadu'), ag('கரூர', 'Karur, Tamil Nadu'), ag('திருப்பத்தூர', 'Tamil Nadu'),
  ag('வாணியம்பாடி|ஆம்பூர', 'Tamil Nadu'), ag('புதுக்கோட்டை|அறந்தாங்கி', 'Tamil Nadu'), ag('சிவகங்கை', 'Tamil Nadu'),
  ag('ராமநாதபுர', 'Tamil Nadu'), ag('ராமேஸ்வர', 'Rameswaram, Tamil Nadu'), ag('விருதுநகர|சிவகாசி|ராஜபாளைய', 'Tamil Nadu'),
  ag('தேனி(?![லச])', 'Tamil Nadu'), ag('தென்காசி|கோவில்பட்டி|திருச்செந்தூர', 'Tamil Nadu'), ag('கன்னியாகுமரி', 'Kanyakumari, Tamil Nadu'),
  ag('நாகப்பட்டின|மயிலாடுதுறை|திருவாரூர', 'Tamil Nadu'), ag('கும்பகோண', 'Kumbakonam'), ag('பெரம்பலூர|அரியலூர', 'Tamil Nadu'),
  ag('நீலகிரி|குன்னூர|கொடைக்கானல|பொள்ளாச்சி|வால்பாறை|மேட்டுப்பாளைய', 'Tamil Nadu'), ag('திருவள்ளூர|செங்கல்பட்ட|ஸ்ரீபெரும்புதூர', 'Tamil Nadu'),
  ag('தாம்பர', 'Chennai'), ag('விழுப்புர|திண்டிவன|கள்ளக்குறிச்சி|ராணிப்பேட்டை', 'Tamil Nadu'), ag('காரைக்கால|பாண்டிச்சேரி', 'Puducherry'),
  ag('ஆந்திர', 'Andhra Pradesh'), ag('தெலங்கான|தெலுங்கான', 'Telangana'), ag('ஹைதராபாத|ஐதராபாத', 'Hyderabad, India'),
  ag('திருப்பதி', 'Tirupati'), ag('விஜயவாடா', 'Vijayawada'), ag('விசாகப்பட்டின', 'Visakhapatnam'), ag('திருவனந்தபுர', 'Thiruvananthapuram'),
  ag('சபரிமலை', 'Sabarimala, Kerala'), ag('பஞ்சாப', 'Punjab, India'), ag('சத்தீஸ்க', 'Chhattisgarh'), ag('குஜராத', 'Gujarat'),
  ag('மகாராஷ்டிர', 'Maharashtra'), ag('ஒடிசா|ஒடிஸா', 'Odisha'), ag('பீகார|பிகார', 'Bihar'),
  ag('உத்தரப் பிரதேச|உத்தரப்பிரதேச|உத்தர பிரதேச', 'Uttar Pradesh'), ag('மேற்கு வங்க', 'West Bengal'), ag('கொல்கத்தா', 'Kolkata'),
  ag('காஷ்மீர', 'Jammu and Kashmir'), ag('துபாய', 'Dubai'), ag('சவுதி', 'Saudi Arabia'), ag('கனடா', 'Canada'),
  ag('ஆஸ்திரேலிய', 'Australia'), ag('சிங்கப்பூர', 'Singapore'), ag('மலேசிய', 'Malaysia'), ag('தாய்லாந்த', 'Thailand'),
  ag('ஜெர்மன', 'Germany'), ag('பிரான்ஸ(?!ிஸ)', 'France'), ag('இங்கிலாந்த', 'United Kingdom'),
]
const TELUGU: Rule[] = [
  ag('భారత', 'India'), ag('తెలంగాణ', 'Telangana'), ag('హైదరాబాద', 'Telangana'), ag('ఆంధ్రప్రదేశ|ఏపీ', 'Andhra Pradesh'),
  ag('విజయవాడ', 'Vijayawada'), ag('విశాఖ', 'Visakhapatnam'), ag('తిరుపతి', 'Tirupati'), ag('వరంగల', 'Warangal'),
  ag('చెన్నై', 'Chennai'), ag('బెంగళూరు', 'Bengaluru'), ag('ఢిల్లీ|న్యూఢిల్లీ', 'New Delhi'), ag('ముంబై|ముంబయి', 'Mumbai'),
  ag('పాకిస్తాన|పాకిస్థాన', 'Pakistan'), ag('బంగ్లాదేశ', 'Bangladesh'), ag('శ్రీలంక', 'Sri Lanka'), ag('నేపాల', 'Nepal'),
  ag('చైనా', 'China'), ag('అమెరికా', 'United States'), ag('రష్యా', 'Russia'), ag('ఉక్రెయిన', 'Ukraine'), ag('ఇరాన', 'Iran'),
  ag('ఇజ్రాయెల', 'Israel'), ag('జపాన', 'Japan'), ag('బ్రిటన', 'United Kingdom'),
  // Dec 16, 2026, night: Telangana's and Andhra Pradesh's districts and towns, the other states and more countries. Nagarkurnool
  // before Kurnool (its name ends in Kurnool's); కడపటి ("latest") is no Kadapa, కర్ణాటక సంగీతం (Carnatic music) no Karnataka
  ag('సికింద్రాబాద', 'Secunderabad, Telangana'), ag('కరీంనగర', 'Karimnagar'), ag('ఖమ్మం', 'Khammam'), ag('నిజామాబాద', 'Nizamabad'),
  ag('ఆదిలాబాద', 'Adilabad'), ag('నాగర్‌కర్నూల|నాగర్ కర్నూల|నాగర్కర్నూల', 'Telangana'), ag('నల్గొండ|నల్లగొండ|మెదక', 'Telangana'),
  ag('సిద్దిపేట|సిద్ధిపేట|సంగారెడ్డి|కామారెడ్డి|సూర్యాపేట', 'Telangana'), ag('మహబూబ్‌నగర|మహబూబ్ నగర|మహబూబ్నగర|మహబూబాబాద', 'Telangana'),
  ag('జగిత్యాల|మంచిర్యాల|వికారాబాద|పెద్దపల్లి|జనగామ', 'Telangana'), ag('భద్రాచల|కొత్తగూడెం|బాన్సువాడ|సిరిసిల్ల|వేములవాడ', 'Telangana'),
  ag('హనుమకొండ|హన్మకొండ|కాజీపేట', 'Warangal'), ag('రామగుండం|యాదాద్రి|నారాయణపేట|వనపర్తి|గద్వాల', 'Telangana'),
  ag('గచ్చిబౌలి|శంషాబాద', 'Hyderabad, India'),
  ag('గుంటూర', 'Guntur'), ag('నెల్లూర', 'Nellore'), ag('కర్నూల', 'Kurnool'), ag('కాకినాడ', 'Kakinada'),
  ag('రాజమహేంద్రవర|రాజమండ్రి', 'Rajahmundry'), ag('శ్రీకాకుళ', 'Srikakulam, Andhra Pradesh'), ag('విజయనగరం', 'Vizianagaram'),
  ag('ఒంగోలు', 'Ongole'), ag('నంద్యాల', 'Nandyal'), ag('మచిలీపట్నం', 'Machilipatnam'), ag('అమరావతి', 'Amaravati'),
  ag('శ్రీశైల', 'Srisailam'), ag('తిరుమల', 'Tirupati'), ag('ఇంద్రకీలాద్రి', 'Vijayawada'),
  ag('అనంతపుర|కడప(?!ట)|చిత్తూరు|ఏలూరు|మంగళగిరి|తెనాలి|పోలవరం|మదనపల్లె|మదనపల్లి|భీమవరం|పల్నాడు', 'Andhra Pradesh'),
  ag('నరసరావుపేట|ప్రొద్దుటూరు|హిందూపురం|అనకాపల్లి|బాపట్ల|పార్వతీపురం', 'Andhra Pradesh'),
  ag('కర్ణాటక(?!\\s*సంగీత)', 'Karnataka'), ag('కేరళ', 'Kerala'), ag('తమిళనాడు', 'Tamil Nadu'), ag('శబరిమల', 'Sabarimala, Kerala'),
  ag('ఒడిశా', 'Odisha'), ag('మహారాష్ట్ర', 'Maharashtra'), ag('గుజరాత', 'Gujarat'), ag('పంజాబ', 'Punjab, India'),
  ag('బీహార|బిహార', 'Bihar'), ag('ఉత్తరప్రదేశ|ఉత్తర ప్రదేశ', 'Uttar Pradesh'), ag('కోల్‌కతా|కోల్కతా', 'Kolkata'),
  ag('ఛత్తీస్‌గఢ|ఛత్తీస్గఢ|ఛత్తీస్ గఢ', 'Chhattisgarh'),
  ag('కాశ్మీర|కశ్మీర', 'Jammu and Kashmir'), ag('దుబాయ', 'Dubai'), ag('సౌదీ', 'Saudi Arabia'), ag('కెనడా', 'Canada'),
  ag('ఆస్ట్రేలియా', 'Australia'), ag('సింగపూర', 'Singapore'), ag('మలేషియా', 'Malaysia'), ag('థాయ్‌లాండ|థాయిలాండ', 'Thailand'),
  ag('జర్మనీ', 'Germany'), ag('ఫ్రాన్స', 'France'), ag('ఇంగ్లాండ|ఇంగ్లండ', 'United Kingdom'),
]
const KANNADA: Rule[] = [
  ag('ಭಾರತ', 'India'), ag('ಕರ್ನಾಟಕ', 'Karnataka'), ag('ಬೆಂಗಳೂರ', 'Bengaluru'), ag('ಮೈಸೂರ', 'Mysuru'), ag('ಮಂಗಳೂರ', 'Mangaluru'),
  ag('ಹುಬ್ಬಳ್ಳಿ', 'Karnataka'), ag('ಬೆಳಗಾವಿ', 'Belagavi'), ag('ಕೇರಳ', 'Kerala'), ag('ದೆಹಲಿ', 'New Delhi'), ag('ಮುಂಬೈ', 'Mumbai'),
  ag('ಚೆನ್ನೈ', 'Chennai'), ag('ಹೈದರಾಬಾದ', 'Telangana'), ag('ಪಾಕಿಸ್ತಾನ', 'Pakistan'), ag('ಬಾಂಗ್ಲಾದೇಶ', 'Bangladesh'),
  ag('ಶ್ರೀಲಂಕಾ', 'Sri Lanka'), ag('ನೇಪಾಳ', 'Nepal'), ag('ಚೀನಾ', 'China'), ag('ಅಮೆರಿಕ', 'United States'), ag('ರಷ್ಯಾ', 'Russia'),
  ag('ಉಕ್ರೇನ', 'Ukraine'), ag('ಇರಾನ', 'Iran'), ag('ಇಸ್ರೇಲ', 'Israel'), ag('ಜಪಾನ', 'Japan'),
]
const MALAYALAM: Rule[] = [
  ag('ഇന്ത്യ', 'India'), ag('കേരള', 'Kerala'), ag('തിരുവനന്തപുര', 'Thiruvananthapuram'), ag('കൊച്ചി', 'Kochi'),
  ag('കോഴിക്കോട', 'Kozhikode'), ag('തൃശ്ശൂ|തൃശൂ', 'Thrissur'), ag('കണ്ണൂ', 'Kannur'), ag('മലപ്പുറ', 'Malappuram'),
  ag('ഡൽഹി|ദില്ലി', 'New Delhi'), ag('മുംബൈ', 'Mumbai'), ag('ചെന്നൈ', 'Chennai'), ag('ബെംഗളൂരു|ബംഗളൂരു', 'Bengaluru'),
  ag('പാകിസ്ഥാ|പാക്കിസ്ഥാ', 'Pakistan'), ag('ചൈന', 'China'), ag('അമേരിക്ക', 'United States'), ag('റഷ്യ', 'Russia'),
  ag('യുക്രെയ്|യുക്രൈ', 'Ukraine'), ag('ഇറാ[നൻ]', 'Iran'), ag('ഇസ്രായേ|ഇസ്രയേ', 'Israel'), ag('ഗാസ', 'Gaza'),
  ag('സൗദി', 'Saudi Arabia'), ag('യുഎഇ', 'United Arab Emirates'), ag('ദുബായ', 'Dubai'), ag('ഖത്ത', 'Qatar'),
  ag('ശ്രീലങ്ക', 'Sri Lanka'), ag('ജപ്പാ', 'Japan'),
  // Dec 24, 2026 live read (H-0124): a Malayalam story about an event in Asansol sat at New Delhi, the outlet's fallback,
  // because the table held no place outside Kerala. The other states, big cities and neighbours, spelled as the outlets do.
  ag('[അആ]സൻസോ[ൾള]', 'Asansol'), ag('കൊൽക്കത്ത|കൊല്‍ക്കത്ത', 'Kolkata'), ag('പശ്ചിമ\\s?ബംഗാ[ൾള]', 'West Bengal'),
  ag('തമിഴ്നാട|തമിഴ്\u200dനാട', 'Tamil Nadu'), ag('കർണാടക|കര്‍ണാടക', 'Karnataka'), ag('ഹൈദരാബാദ', 'Hyderabad, India'),
  ag('തെലങ്കാന', 'Telangana'), ag('ആന്ധ്ര', 'Andhra Pradesh'), ag('ഗുജറാത്ത', 'Gujarat'),
  ag('മഹാരാഷ്ട്ര', 'Maharashtra'), ag('ഉത്തർ\\s?പ്രദേശ', 'Uttar Pradesh'), ag('ബംഗ്ലാദേശ', 'Bangladesh'),
  ag('നേപ്പാ[ൾള]', 'Nepal'), ag('അഫ്ഗാനിസ്ഥാ', 'Afghanistan'),
]
const MARATHI: Rule[] = [
  ag('भारत', 'India'), ag('महाराष्ट्र', 'Maharashtra'), ag('मुंबई', 'Mumbai'), ag('पुणे|पुण्या', 'Pune'), ag('नागपूर', 'Nagpur'),
  ag('नाशिक', 'Nashik'), ag('ठाणे|ठाण्या', 'Thane'), ag('कोल्हापूर', 'Kolhapur'),
  ag('दिल्ली', 'New Delhi'), ag('गुजरात', 'Gujarat'), ag('कर्नाटक', 'Karnataka'), ag('पाकिस्तान', 'Pakistan'),
  ag('बांगलादेश', 'Bangladesh'), ag('चीन', 'China'), ag('अमेरिके|अमेरिका', 'United States'), ag('रशिया', 'Russia'),
  ag('युक्रेन', 'Ukraine'), ag('इराण', 'Iran'), ag('इस्रायल', 'Israel'), ag('जपान', 'Japan'), ag('ब्रिटन', 'United Kingdom'),
]
const GUJARATI: Rule[] = [
  ag('ભારત', 'India'), ag('ગુજરાત', 'Gujarat'), ag('અમદાવાદ', 'Ahmedabad'), ag('સુરત', 'Surat'), ag('વડોદરા', 'Vadodara'),
  ag('રાજકોટ', 'Rajkot'), ag('ગાંધીનગર', 'Gandhinagar'), ag('મુંબઈ', 'Mumbai'), ag('દિલ્હી', 'New Delhi'),
  ag('પાકિસ્તાન', 'Pakistan'), ag('ચીન', 'China'), ag('અમેરિકા', 'United States'), ag('રશિયા', 'Russia'), ag('યુક્રેન', 'Ukraine'),
  ag('ઈરાન|ઇરાન', 'Iran'), ag('ઇઝરાયલ|ઈઝરાયેલ|ઇઝરાયેલ', 'Israel'), ag('બાંગ્લાદેશ', 'Bangladesh'), ag('જાપાન', 'Japan'),
]
const ODIA: Rule[] = [
  ag('ଭାରତ', 'India'), ag('ଓଡ଼ିଶା|ଓଡିଶା', 'Odisha'), ag('ଭୁବନେଶ୍ୱର', 'Bhubaneswar'), ag('କଟକ', 'Cuttack'),
  ag('ସମ୍ବଲପୁର', 'Sambalpur'), ag('ଦିଲ୍ଲୀ', 'New Delhi'), ag('ପାକିସ୍ତାନ', 'Pakistan'), ag('ଚୀନ', 'China'),
  ag('ଆମେରିକା', 'United States'), ag('ଋଷିଆ|ରୁଷିଆ', 'Russia'), ag('ୟୁକ୍ରେନ', 'Ukraine'), ag('ଇରାନ', 'Iran'), ag('ବାଂଲାଦେଶ', 'Bangladesh'),
]
const ASSAMESE: Rule[] = [
  ag('ভাৰত', 'India'), ag('অসম', 'Assam'), ag('গুৱাহাটী', 'Guwahati'), ag('ডিব্ৰুগড়', 'Dibrugarh'), ag('যোৰহাট', 'Assam'),
  ag('শিলচৰ', 'Silchar'), ag('মেঘালয়', 'Meghalaya'), ag('মণিপুৰ', 'Manipur'), ag('নাগালেণ্ড|নাগালেণ্ড', 'Nagaland'),
  ag('অৰুণাচল', 'Arunachal Pradesh'), ag('বাংলাদেশ', 'Bangladesh'), ag('দিল্লী', 'New Delhi'), ag('পাকিস্তান', 'Pakistan'),
  ag('চীন', 'China'), ag('আমেৰিকা', 'United States'), ag('ৰাছিয়া|ৰুছ', 'Russia'), ag('ইউক্ৰেইন', 'Ukraine'), ag('ইৰাণ|ইৰান', 'Iran'),
]
const SINDHI: Rule[] = [
  ag('پاڪستان|پاکستان', 'Pakistan'), ag('سنڌ', 'Sindh'), ag('حيدرآباد', 'Sindh'), ag('ڪراچي|کراچی', 'Karachi'),
  ag('لاڙڪاڻ', 'Larkana'), ag('سکر', 'Sukkur'), ag('اسلام آباد', 'Islamabad'), ag('لاهور', 'Lahore'), ag('ڪوئيٽا', 'Quetta'),
  ag('بلوچستان', 'Balochistan'), ag('ڀارت|بھارت', 'India'), ag('افغانستان', 'Afghanistan'), ag('ايران', 'Iran'),
  ag('آمريڪا|امريڪا', 'United States'), ag('چين', 'China'),
]
const am = (alts: string, as: string): Rule => [new RegExp(`${HB}(?:[በለየከ]|ከነ)?(?:${alts})[\\p{L}\\p{M}]*`, 'gu'), as]
const AMHARIC: Rule[] = [
  am('ኢትዮጵያ', 'Ethiopia'), am('አዲስ አበባ', 'Addis Ababa'), am('ትግራይ', 'Tigray'), am('ኦሮሚያ', 'Oromia'), am('ባሕር ዳር|ባህር ዳር', 'Bahir Dar'),
  am('መቀሌ', 'Mekelle'), am('ድሬዳዋ|ድሬ ዳዋ', 'Dire Dawa'), am('ጎንደር', 'Gondar'), am('ሀዋሳ|ሐዋሳ', 'Hawassa'), am('ኤርትራ', 'Eritrea'),
  am('ሱዳን', 'Sudan'), am('ሶማሊያ', 'Somalia'), am('ኬንያ', 'Kenya'), am('ግብፅ', 'Egypt'), am('ጅቡቲ', 'Djibouti'),
  am('አሜሪካ', 'United States'), am('ቻይና', 'China'), am('ሩሲያ', 'Russia'), am('እስራኤል', 'Israel'),
]

/**
 * Punjabi (Gurmukhi), Sinhala, Burmese and Filipino (Nov 19, 2026: the lists' first feeds in them). Punjabi and Sinhala
 * join their endings to a name like the Indian scripts above ("ලංකාවේ", in Lanka); Burmese writes no spaces between
 * its words, so its names are found anywhere, as Chinese and Thai ones are. Filipino shares most place names with
 * English; its own are its names for countries and Manila ("hapon", Japan, is also the afternoon: left out). Punjab is
 * read as India's (Pakistan has one too).
 */
const PUNJABI: Rule[] = [
  ag('ਭਾਰਤ', 'India'), ag('ਪੰਜਾਬ', 'Chandigarh'), ag('ਚੰਡੀਗੜ੍ਹ', 'Chandigarh'), ag('ਅੰਮ੍ਰਿਤਸਰ', 'Amritsar'), ag('ਲੁਧਿਆਣ', 'Ludhiana'),
  ag('ਜਲੰਧਰ', 'Jalandhar'), ag('ਪਟਿਆਲ', 'Patiala'), ag('ਦਿੱਲੀ', 'New Delhi'), ag('ਹਰਿਆਣ', 'Haryana'), ag('ਪਾਕਿਸਤਾਨ', 'Pakistan'),
  ag('ਲਾਹੌਰ', 'Lahore'), ag('ਕੈਨੇਡਾ', 'Canada'), ag('ਅਮਰੀਕ', 'United States'), ag('ਇੰਗਲੈਂਡ|ਬ੍ਰਿਟੇਨ', 'United Kingdom'),
  ag('ਆਸਟ੍ਰੇਲੀਆ', 'Australia'), ag('ਚੀਨ', 'China'), ag('ਰੂਸ', 'Russia'), ag('ਯੂਕਰੇਨ', 'Ukraine'), ag('ਇਜ਼ਰਾਈਲ|ਇਜ਼ਰਾਇਲ', 'Israel'),
  ag('ਈਰਾਨ', 'Iran'), ag('ਗ੍ਰੀਨਲੈਂਡ', 'Greenland'),
]
const SINHALA: Rule[] = [
  ag('ලංකා', 'Sri Lanka'), ag('කොළඹ', 'Colombo'), ag('මහනුවර', 'Kandy'), ag('ගාල්ල', 'Galle'), ag('යාපනය', 'Jaffna'),
  ag('ත්‍රිකුණාමල|ත්රිකුණාමල', 'Trincomalee'), ag('මඩකලපුව', 'Batticaloa'), ag('ඉන්දියා', 'India'), ag('චීන', 'China'),
  ag('ඇමරිකා', 'United States'), ag('රුසියා', 'Russia'), ag('යුක්රේන', 'Ukraine'), ag('ඊශ්‍රායල|ඊශ්රායල', 'Israel'), ag('ඉරාන', 'Iran'),
  ag('පකිස්තාන', 'Pakistan'), ag('මාලදිවයින', 'Maldives'), ag('බංග්ලාදේශ', 'Bangladesh'), ag('ජපාන', 'Japan'),
  ag('එංගලන්ත|බ්‍රිතාන්‍ය|බ්රිතාන්ය', 'United Kingdom'),
]
const BURMESE: Rule[] = [
  cjk('မြန်မာ', 'Myanmar'), cjk('ရန်ကုန်', 'Yangon'), cjk('နေပြည်တော်', 'Naypyidaw'), cjk('မန္တလေး', 'Mandalay'), cjk('ရခိုင်', 'Rakhine'),
  cjk('ကချင်', 'Kachin'), cjk('စစ်ကိုင်း', 'Sagaing'), cjk('တရုတ်', 'China'), cjk('ထိုင်း', 'Thailand'), cjk('အိန္ဒိယ', 'India'),
  cjk('ဘင်္ဂလားဒေ့ရှ်', 'Bangladesh'), cjk('အမေရိကန်', 'United States'), cjk('ရုရှား', 'Russia'), cjk('ဂျပန်', 'Japan'),
]
const FILIPINO: Rule[] = [
  r('pilipinas|pinas', 'Philippines'), r('maynila|kamaynilaan', 'Manila'), r('lungsod quezon', 'Quezon City'),
  r('estados unidos|amerika', 'United States'), r('tsina', 'China'), r('rusya', 'Russia'), r('ukranya', 'Ukraine'),
]

/**
 * Nepali, Armenian, Bosnian, Uzbek, Kazakh, Swedish and Azerbaijani (Nov 19, 2026; Devon, 8:37 PM: "cover languages where readers
 * are"): the lists' first feeds in them. Nepali and Armenian join their endings to a name ("काठमाडौंमा", in Kathmandu;
 * "Երևանում", in Yerevan), as Uzbek and Kazakh do ("Toshkentda", "Астанада"): a name is read from its start. Nepal's
 * towns the gazetteer doesn't tell apart from India's (Lalitpur, Janakpur) are read as Nepal; so are its provinces.
 * Left out: Nepali "कतार" (Qatar, and a queue), Swedish "Vasa" (a Finnish town, a warship and a king's house).
 */
const agi = (alts: string, as: string): Rule => [new RegExp(`${HB}(?:${alts})[\\p{L}\\p{M}]*`, 'giu'), as]
const NEPALI: Rule[] = [
  ag('नेपालगन्ज|नेपालगञ्ज', 'Nepalgunj'),   // before Nepal, which it starts with
  ag('नेपाल', 'Nepal'), ag('काठमाडौं|काठमाडौँ|काठमाण्डौ|काठमाण्डू', 'Kathmandu'), ag('पोखरा', 'Pokhara'), ag('विराटनगर', 'Biratnagar'),
  // Dec 8, 2026 map sweep: the towns the map now knows, at their own place; Lalitpur (India's too) and Dharan stay Nepal.
  // Not "दमक" (Damak; also a glow, and "दमकल", a fire engine).
  ag('भक्तपुर', 'Bhaktapur'), ag('जनकपुर(?:धाम)?', 'Janakpur'), ag('वीरगन्ज|वीरगञ्ज|बीरगन्ज|बीरगञ्ज', 'Birgunj'), ag('बुटवल', 'Butwal'),
  ag('धनगढी', 'Dhangadhi'), ag('हेटौंडा|हेटौडा', 'Hetauda'), ag('इटहरी', 'Itahari'), ag('घोराही', 'Ghorahi'),
  ag('वीरेन्द्रनगर|बीरेन्द्रनगर', 'Birendranagar'), ag('धुलिखेल', 'Dhulikhel'), ag('भीमदत्त', 'Bhimdatta'), ag('कलैया', 'Kalaiya'),
  ag('सिरहा', 'Siraha'), ag('मलंगवा', 'Malangawa'), ag('प्युठान|प्यूठान', 'Pyuthan'),
  ag('ललितपुर|धरान', 'Nepal'),
  ag('कोशी|मधेश|बागमती|गण्डकी|लुम्बिनी|कर्णाली|सुदूरपश्चिम', 'Nepal'),
  ag('भारत', 'India'), ag('नयाँ दिल्ली|दिल्ली', 'New Delhi'), ag('चीन', 'China'), ag('बेइजिङ', 'Beijing'), ag('अमेरिका', 'United States'),
  ag('बेलायत', 'United Kingdom'), ag('लन्डन', 'London'), ag('जापान', 'Japan'), ag('रुस|रूस', 'Russia'), ag('युक्रेन', 'Ukraine'),
  ag('पाकिस्तान', 'Pakistan'), ag('बंगलादेश|बङ्गलादेश|बाङ्लादेश', 'Bangladesh'), ag('भुटान', 'Bhutan'), ag('श्रीलंका|श्रीलङ्का', 'Sri Lanka'),
  ag('इजरायल|इजराइल', 'Israel'), ag('इरान|ईरान', 'Iran'), ag('साउदी', 'Saudi Arabia'), ag('मलेसिया', 'Malaysia'),
  ag('दक्षिण कोरिया', 'South Korea'), ag('संयुक्त अरब इमिरेट्स|युएई', 'United Arab Emirates'), ag('अष्ट्रेलिया|अस्ट्रेलिया', 'Australia'),
  ag('क्यानडा', 'Canada'),
]
const ARMENIAN: Rule[] = [
  agi('Հայաստան', 'Armenia'), agi('Երևան|Երեւան', 'Yerevan'), agi('Գյումրի', 'Gyumri'), agi('Վանաձոր', 'Vanadzor'),
  agi('Սյունիք|Տավուշ|Շիրակ|Լոռի|Կոտայք|Գեղարքունիք|Արմավիր|Արագածոտն', 'Armenia'), agi('Արցախ|Լեռնային Ղարաբաղ', 'Azerbaijan'),
  agi('Ադրբեջան', 'Azerbaijan'), agi('Բաքու', 'Baku'), agi('Վրաստան', 'Republic of Georgia'), agi('Թբիլիսի', 'Tbilisi'),
  agi('Թուրքիա', 'Turkey'), agi('Իրան', 'Iran'), agi('Ռուսաստան', 'Russia'), agi('Մոսկվա', 'Moscow'), agi('Ուկրաինա', 'Ukraine'),
  agi('ԱՄՆ', 'United States'), agi('Վաշինգտոն', 'Washington'), agi('Ֆրանսիա', 'France'), agi('Փարիզ', 'Paris'),
  agi('Գերմանիա', 'Germany'), agi('Իսրայել', 'Israel'), agi('Չինաստան', 'China'), agi('Հնդկաստան', 'India'),
]
const BOSNIAN: Rule[] = [
  cs('BiH', 'Bosnia'), r('republik(?:a|e|i|u|om)\\s+srpsk(?:a|e|oj|u|om)', 'Bosnia'), r('mostar(?:a|u|om)?', 'Mostar'),
  r('banj(?:a|e|i|u|om)\\s+luk(?:a|e|i|u|om)', 'Banja Luka'),
  ...MONTENEGRIN,
]
// Uzbek's o‘ and g‘ are written with several marks, or none
const AP = "[‘ʻ'’`]?"
const UZBEK: Rule[] = [
  agi(`o${AP}zbekiston`, 'Uzbekistan'), agi('toshkent', 'Tashkent'), agi('samarqand', 'Samarkand'), agi('buxoro', 'Bukhara'),
  agi(`farg${AP}ona`, 'Fergana'), agi('andijon', 'Andijan'), agi('namangan', 'Namangan'), agi('nukus', 'Nukus'),
  agi(`qoraqalpog${AP}iston`, 'Uzbekistan'), agi(`qozog${AP}iston`, 'Kazakhstan'), agi(`qirg${AP}iziston`, 'Kyrgyzstan'),
  agi('tojikiston', 'Tajikistan'), agi('turkmaniston', 'Turkmenistan'), agi(`afg${AP}oniston`, 'Afghanistan'),
  agi('rossiya', 'Russia'), agi('moskva', 'Moscow'), agi('xitoy', 'China'), agi('aqsh', 'United States'), agi('turkiya', 'Turkey'),
  agi('eron', 'Iran'), agi('isroil', 'Israel'), agi('ukraina', 'Ukraine'), agi('germaniya', 'Germany'), agi('fransiya', 'France'),
  agi('yaponiya', 'Japan'), agi('hindiston', 'India'), agi('pokiston', 'Pakistan'), agi('janubiy\\s+koreya', 'South Korea'),
]
const KAZAKH: Rule[] = [
  agi('Қазақстан', 'Kazakhstan'), agi('Астана', 'Astana'), agi('Алматы', 'Almaty'), agi('Шымкент', 'Shymkent'),
  agi('Қарағанды', 'Karaganda'), agi('Ақтөбе', 'Aktobe'), agi('Атырау', 'Atyrau'), agi('Ресей', 'Russia'), agi('Мәскеу', 'Moscow'),
  agi('Қытай', 'China'), agi('Бейжің', 'Beijing'), agi('АҚШ', 'United States'), agi('Өзбекстан', 'Uzbekistan'),
  agi('Қырғызстан', 'Kyrgyzstan'), agi('Тәжікстан', 'Tajikistan'), agi('Түрікменстан', 'Turkmenistan'), agi('Түркия', 'Turkey'),
  agi('Иран', 'Iran'), agi('Израиль', 'Israel'), agi('Украина', 'Ukraine'), agi('Германия', 'Germany'), agi('Франция', 'France'),
  agi('Жапония', 'Japan'), agi('Үндістан', 'India'), agi('Ауғанстан', 'Afghanistan'),
  // Dec 8, 2026 map sweep: the regional centres and towns, as written with their capital ("таразы" is a pair of scales)
  ag('Тараз', 'Taraz'), ag('Павлодар', 'Pavlodar'), ag('Семей', 'Semey'), ag('Өскемен', 'Oskemen'), ag('Қызылорда', 'Kyzylorda'),
  ag('Қостанай', 'Kostanay'), ag('Петропавл', 'Petropavl'), ag('Түркістан', 'Turkistan'), ag('Ақтау|Маңғыстау', 'Aktau'),
  ag('Теміртау', 'Temirtau'), ag('Екібастұз', 'Ekibastuz'), ag('Көкшетау', 'Kokshetau'), ag('Талдықорған', 'Taldykorgan'),
  ag('(?<!Дінмұхамед\\s)Қонаев', 'Konaev'), ag('Жезқазған', 'Zhezkazgan'), ag('Жаңаөзен', 'Zhanaozen'), ag('Байқоңыр', 'Baikonur'),
]
// Azerbaijani writes "İ" for its capital i, which case-insensitive matching doesn't take for "i"; "Çin" (China) only
// with its own endings ("çinar" is a plane tree); Ganja as Azerbaijan (the place-finder reads "Ganja" only with its
// country, as it is also cannabis)
const AZERBAIJANI: Rule[] = [
  agi('azərbaycan', 'Azerbaijan'), agi('bakı', 'Baku'), agi('gəncə|sumqayıt|naxçıvan|lənkəran|şəki|mingəçevir', 'Azerbaijan'),
  agi('qarabağ|xankəndi|şuşa', 'Azerbaijan'), agi('ermənistan', 'Armenia'), agi('[İi]rəvan', 'Yerevan'),
  agi('gürcüstan', 'Republic of Georgia'), agi('tiflis', 'Tbilisi'), agi('türkiyə', 'Turkey'), agi('ankara', 'Ankara'),
  agi('[İi]stanbul', 'Istanbul'), agi('rusiya', 'Russia'), agi('moskva', 'Moscow'), agi('[İi]ran', 'Iran'), agi('ukrayna', 'Ukraine'),
  cs('ABŞ', 'United States'), agi('vaşinqton', 'Washington'), agi('fransa', 'France'), agi('almaniya', 'Germany'),
  r('böyük\\s+britaniya(?:nın|da|ya)?', 'United Kingdom'), r('çin(?:in|ə|də|dən|lə)?', 'China'), agi('[İi]srail', 'Israel'),
  agi('fələstin', 'Palestine'), agi('qəzza', 'Gaza'), agi('hindistan', 'India'), agi('qazaxıstan', 'Kazakhstan'),
  agi('özbəkistan', 'Uzbekistan'), r('ağ\\s+ev(?:in|də|dən)?', 'White House'),
  // Nov 21, 2026: "Hanoyda" (in Hanoi) left a state visit's stories with no pin, and "Vyetnam" none of its stories
  agi('hanoy', 'Hanoi'), agi('vyetnam', 'Vietnam'), agi('pekin', 'Beijing'), agi('yaponiya', 'Japan'),
]
const sv = (alts: string, as: string): Rule => r(`(?:${alts})s?`, as)
const SWEDISH: Rule[] = [
  sv('sverige', 'Sweden'), sv('göteborg', 'Gothenburg'), sv('malmö', 'Malmö'), sv('helsingfors', 'Helsinki'),
  sv('åbo|esbo|vanda|tammerfors|uleåborg|borgå|jakobstad|karleby', 'Finland'), sv('norge', 'Norway'), sv('danmark', 'Denmark'),
  sv('köpenhamn', 'Copenhagen'), sv('tyskland', 'Germany'), sv('frankrike', 'France'), sv('ryssland', 'Russia'), sv('kina', 'China'),
  sv('peking', 'Beijing'), sv('polen', 'Poland'), sv('storbritannien', 'United Kingdom'), sv('nederländerna', 'Netherlands'),
  sv('spanien', 'Spain'), sv('italien', 'Italy'), sv('grekland', 'Greece'), sv('turkiet', 'Turkey'), sv('ukraina', 'Ukraine'),
  sv('indien', 'India'), sv('sydkorea', 'South Korea'), sv('nordkorea', 'North Korea'), sv('sydafrika', 'South Africa'),
  sv('österrike', 'Austria'), sv('schweiz', 'Switzerland'), sv('belgien', 'Belgium'), sv('estland', 'Estonia'), sv('lettland', 'Latvia'),
  sv('litauen', 'Lithuania'), cs('Islands?', 'Iceland'), sv('grönland', 'Greenland'), sv('bryssel', 'Brussels'), sv('moskva', 'Moscow'),
  r('vita\\s+huset', 'White House'),
]

/**
 * Hausa (Nov 20, 2026; Devon, Nov 19, 8:37 PM: "cover languages where readers are"): about 94 million speakers in
 * Nigeria, Niger and beyond, the list's first feeds in it. A name may take the linker "-r" or "-n" ("Najeriyar", "the
 * Nigeria"), and is written with the hooked letters ɗ ƙ ɓ or without them ("Iraƙi", "Iraki"). Nigeria's states and
 * cities keep their English names in Hausa (Kano, Kaduna, Borno, Abuja), so only the others are here; Niger State
 * ("Neja") and Plateau ("Filato") read as Nigeria. China is "Sin" with its capital only. "mali" (wealth) is blanked
 * out in lower case: the country is "Mali". Chad ("Chadi") as "Chadian": the place-finder doesn't read "Chad" alone, a
 * first name.
 */
const ha = (alts: string, as: string): Rule => r(`(?:${alts})[rn]?`, as)
const HAUSA: Rule[] = [
  mask('mali'),
  ha('n[ai]jeriya', 'Nigeria'), ha('legas', 'Lagos'), ha('zariya', 'Zaria'), ha('fatakwal', 'Port Harcourt'),
  ha('neja|filato|binuwai|benuwai', 'Nigeria'),
  ha('nijar', 'Niger'), ha('yamai', 'Niamey'), ha('agadas', 'Agadez'), ha('damagaram', 'Zinder'),
  ha('chadi|cadi', 'Chadian'), ha('kamaru', 'Cameroon'), ha('libiya', 'Libya'), ha('aljeriya', 'Algeria'), ha('masar', 'Egypt'),
  ha('moroko', 'Morocco'), ha('tunisiya', 'Tunisia'), ha('habasha', 'Ethiopia'), r('sudan\\s+ta\\s+kudu', 'South Sudan'),
  r('afirka\\s+ta\\s+kudu', 'South Africa'),
  ha('amurka', 'United States'), ha('birtaniya|ingila', 'United Kingdom'), ha('landan', 'London'), ha('faransa', 'France'),
  ha('jamus', 'Germany'), ha('rasha', 'Russia'), cs('Sin', 'China'), ha('indiya', 'India'), ha('ira[ƙk]i', 'Iraq'),
  ha('siriya', 'Syria'), ha("isra[’'‘ʼ]?ila", 'Israel'), ha('falas[ɗd]inu', 'Palestine'), ha('labanan', 'Lebanon'),
  ha('saudiyy?a|saudi\\s+arabiya', 'Saudi Arabia'), ha('turkiyy?a', 'Turkey'), ha('yukuren|yukren', 'Ukraine'),
  ha('afganistan', 'Afghanistan'), ha('katar', 'Qatar'), r('koriya\\s+ta\\s+arewa', 'North Korea'),
  r('koriya\\s+ta\\s+kudu', 'South Korea'), ha('kanada', 'Canada'), ha('barazil', 'Brazil'),
]

/**
 * Pashto, Khmer and Kurdish (Sorani) (Nov 26, 2026: the lists' first feeds in them). Pashto and Sorani are written in
 * Arabic script and join endings to a name ("کابل کې", in Kabul; "هەولێرەوە", from Erbil), so their longer names are
 * read from a name's start with its endings and their short ones only as whole words; both spellings of the letters
 * their sites mix (ي and ی, ه and ھ) are listed. Khmer writes no spaces between words, so its names are found anywhere,
 * as Thai and Burmese ones are, but never where the next letter is stacked under the last (U+17D2, a longer word):
 * "ចិន" is China, "ចិន្តា" a thought. Province names that are also everyday words (Khmer's Kandal, "middle"; Kep;
 * Pashto's Farah) are left out.
 */
const PASHTO: Rule[] = [
  ag('افغانستان', 'Afghanistan'), ag('کابل|كابل', 'Kabul'), ag('کندهار|کندھار|قندهار', 'Kandahar'), ag('هرات', 'Herat'),
  ag('مزار\\s?شریف', 'Mazar-i-Sharif'), ag('جلال\\s?اباد|جلال‌آباد', 'Jalalabad'), ag('کندز|کندوز|قندوز', 'Kunduz'),
  ag('ننګرهار|ننگرهار|هلمند|پکتیا|پکتیکا|غزني|غزنی|بدخشان|کونړ|لغمان|لوګر|پروان|وردګ|زابل|ارزګان|اروزګان|نیمروز|بادغیس|بغلان|تخار|پنجشیر|نورستان|کاپیسا|دایکندي|بامیان|فاریاب|جوزجان|سمنګان', 'Afghanistan'),
  r('خوست|بلخ', 'Afghanistan'),
  ag('پاکستان', 'Pakistan'), ag('اسلام\\s?اباد|اسلام‌آباد', 'Islamabad'), ag('پېښور|پیښور|پشاور', 'Peshawar'), ag('کوټه|کوټې|کویټه', 'Quetta'),
  ag('خیبر\\s?پښتونخوا|بلوچستان|وزیرستان', 'Pakistan'),
  ag('ایران', 'Iran'), ag('تهران', 'Tehran'), r('هند|هندوستان', 'India'), ag('ډهلي|دهلي', 'New Delhi'), r('چین', 'China'),
  ag('روسیه|روسیې', 'Russia'), ag('امریکا|امریکې|امریکه', 'United States'), ag('واشنګټن|واشنگتن', 'Washington'),
  ag('ترکیه|ترکیې', 'Turkey'), r('قطر', 'Qatar'), ag('دوحه', 'Doha'), ag('ازبکستان', 'Uzbekistan'), ag('تاجکستان', 'Tajikistan'),
  ag('ترکمنستان', 'Turkmenistan'), ag('اسرائیل', 'Israel'), ag('غزې|غزه', 'Gaza'), ag('سعودي|سعودی', 'Saudi Arabia'),
  ag('اوکراین', 'Ukraine'), ag('بریتانیا|برتانیا|انګلستان', 'United Kingdom'), ag('المان', 'Germany'), ag('فرانسه|فرانسې', 'France'),
]
const KURDISH: Rule[] = [
  ag('هەولێر|ھەولێر', 'Erbil'), ag('سلێمانی', 'Sulaymaniyah'), ag('دهۆک|دھۆک', 'Duhok'), ag('کەرکووک|کەرکوک', 'Kirkuk'),
  ag('هەڵەبجە|ھەڵەبجە', 'Iraq'), ag('مووسڵ|موسڵ', 'Mosul'), ag('بەغدا', 'Baghdad'), ag('بەسرە', 'Basra'),
  ag('عێراق|عیراق', 'Iraq'), ag('هەرێمی\\s+کوردستان|ھەرێمی\\s+کوردستان', 'Erbil'),
  ag('ئێران', 'Iran'), ag('تاران', 'Tehran'), r('سنە', 'Sanandaj'), ag('مەهاباد|مەھاباد', 'Mahabad'), ag('کرماشان', 'Kermanshah'),
  ag('ورمێ', 'Urmia'), ag('سەقز|مەریوان', 'Iran'),
  ag('تورکیا', 'Turkey'), ag('ئەنقەرە', 'Ankara'), ag('ئەستەنبوڵ', 'Istanbul'), ag('ئامەد|دیاربەکر', 'Diyarbakir'),
  ag('سووریا|سوریا', 'Syria'), ag('دیمەشق', 'Damascus'), ag('قامیشلۆ', 'Qamishli'), ag('کۆبانێ', 'Kobani'),
  ag('ئەمریکا', 'United States'), ag('واشنتۆن', 'Washington'), ag('ڕووسیا|روسیا', 'Russia'), r('چین', 'China'),
  ag('ئیسرائیل', 'Israel'), ag('غەززە|غەزە', 'Gaza'), ag('لوبنان', 'Lebanon'), ag('ئوردن', 'Amman'), ag('سعودیە|سعودی', 'Saudi Arabia'),
  ag('ئوکرانیا|ئۆکرانیا', 'Ukraine'), ag('بەریتانیا', 'United Kingdom'), ag('ئەڵمانیا', 'Germany'), ag('فەڕەنسا', 'France'),
  r('قەتەر', 'Qatar'), ag('یەمەن', 'Yemen'),
]
/**
 * Yoruba (Nov 26, 2026: Voice of Nigeria's Yoruba service, the list's first): its sites mark tones and dots under some
 * letters, or leave them out, so names are read with the marks taken off ("Nàìjíríà", "Naijiria"). Lagos is left out:
 * without its marks "Eko" is also "lesson".
 */
const YORUBA: Rule[] = [
  r('naijiria|naija', 'Nigeria'), r('abuja', 'Abuja'), r('ibadan', 'Ibadan'), r('osogbo|oshogbo', 'Osogbo'),
  r('abeokuta', 'Abeokuta'), r('akure', 'Akure'), r('ilorin', 'Ilorin'), r('kano', 'Kano'), r('kaduna', 'Kaduna'),
  r('port\\s+harcourt', 'Port Harcourt'), r('amerika', 'United States'), r('ile\\s+geesi|ilu\\s+geesi', 'United Kingdom'),
  r('saina', 'China'), r('rosia|rosha', 'Russia'), r('isireli', 'Israel'), r('faranse', 'France'), r('jamani', 'Germany'),
  r('ghana', 'Ghana'), r('orile[-\\s]ede\\s+olominira\\s+benin|benin', 'Benin'),
]
/** Yoruba without its tone marks and dots under letters, for its names */
const yorubaPlain = (text: string): string => text.normalize('NFD').replace(/\p{M}+/gu, '')
/**
 * Igbo and Fulfulde (Dec 4, 2026: Voice of Nigeria's Igbo and Fulfulde services, the lists' first). Their headlines name
 * most places as English does ("Mba Germany", "Gaza", "UK", "Beijing"); Nigeria is "Naijiria" in Igbo (with its dots
 * and tone marks, "Naịjirịa", read without them, as Yoruba) and "Naajeeriya" in Fulfulde ("Lesdi Naajeeriya", the
 * land of Nigeria). Igbo's United States is "Amerịka".
 */
const IGBO: Rule[] = [
  r('naijiria|naijeria', 'Nigeria'), r('amerika', 'United States'),
]
const FULFULDE: Rule[] = [
  r('naajeeriya|najeeriya|nijeeriya', 'Nigeria'),
]
/**
 * Lao (Dec 4, 2026: Lao Economic Daily, the list's first feed in Lao and Laos's second outlet). Lao writes no spaces
 * between the words of a phrase, so a name is found where it stands, but not when a vowel or tone mark of the next
 * letter follows it. Left out or narrowed, as each is also an everyday word or part of one: "ລາວ" alone is also "he"
 * or "she" (and sits in "ບັກລາວາ", baklava), so Laos is "ສປປ ລາວ" (the Lao PDR) or "ປະເທດລາວ"; "ໄທ" is Thailand but
 * not the Tai Dam, Tai Daeng or Tai Lue peoples ("ໄທດຳ", "ໄທແດງ", "ໄທລື້"); "ອັງກິດ" is the UK but not the English
 * language ("ພາສາອັງກິດ"); "ຝຣັ່ງ" alone is any Westerner, so France is "ຝຣັ່ງເສດ" or "ປະເທດຝຣັ່ງ"; the United States is
 * "ສະຫະລັດ", as "ອາເມລິກາ" is also South and Latin America. Provinces as the place-finder names them.
 */
const lo = (alts: string, as: string): Rule =>
  [new RegExp(`(?:${alts})(?![\\u0EB1\\u0EB4-\\u0EBC\\u0EC8-\\u0ECD])`, 'gu'), ` ${as} `]
const LAO: Rule[] = [
  lo('ສປປ\\s*ລາວ|ປະເທດ\\s*ລາວ', 'Laos'), lo('ວຽງຈັນ', 'Vientiane'), lo('ຫຼວງພະບາງ|ຫລວງພະບາງ', 'Luang Prabang'),
  lo('ສະຫວັນນະເຂດ', 'Savannakhet'), lo('ປາກເຊ', 'Pakse'), lo('ຈຳປາສັກ|ຈໍາປາສັກ', 'Champasak'), lo('ທ່າແຂກ', 'Thakhek'),
  lo('ຄຳມ່ວນ|ຄໍາມ່ວນ', 'Khammouane'), lo('ຊຽງຂວາງ', 'Xiangkhouang'), lo('ອັດຕະປື', 'Attapeu'), lo('ສາລະວັນ', 'Salavan'),
  lo('ເຊກອງ', 'Sekong'), lo('ບໍລິຄຳໄຊ|ບໍລິຄໍາໄຊ', 'Bolikhamxai'), lo('ຫຼວງນ້ຳທາ|ຫຼວງນໍ້າທາ', 'Luang Namtha'),
  lo('ອຸດົມໄຊ', 'Oudomxay'), lo('ບໍ່ແກ້ວ', 'Bokeo'), lo('ໄຊຍະບູລີ', 'Sainyabuli'), lo('ຜົ້ງສາລີ', 'Phongsaly'),
  lo('ຫົວພັນ', 'Houaphanh'),
  lo('ໄທ(?![ດລແ])', 'Thailand'), lo('ບາງກອກ', 'Bangkok'), lo('ຫວຽດນາມ', 'Vietnam'), lo('ຮ່າໂນ້ຍ', 'Hanoi'),
  lo('ກຳປູເຈຍ|ກໍາປູເຈຍ', 'Cambodia'), lo('ມຽນມາ', 'Myanmar'), lo('ຈີນ', 'China'), lo('ປັກກິ່ງ', 'Beijing'),
  lo('ສະຫະລັດ', 'United States'), lo('ຍີ່ປຸ່ນ', 'Japan'), lo('ເກົາຫຼີໃຕ້', 'South Korea'), lo('ເກົາຫຼີເໜືອ', 'North Korea'),
  lo('ຣັດເຊຍ|ລັດເຊຍ', 'Russia'), lo('ຢູເຄຣນ|ອູແກຣນ|ຢູແກຣນ', 'Ukraine'), lo('ອິນເດຍ', 'India'),
  lo('ອິນໂດເນເຊຍ', 'Indonesia'), lo('ມາເລເຊຍ', 'Malaysia'), lo('ສິງກະໂປ', 'Singapore'), lo('ຟີລິບປິນ', 'Philippines'),
  lo('ອົດສະຕຣາລີ|ອົດສະຕາລີ', 'Australia'), lo('ບຣາຊິນ|ບາຊິນ', 'Brazil'), lo('ເຢຍລະມັນ', 'Germany'),
  lo('ຝຣັ່ງເສດ|ປະເທດ\\s*ຝຣັ່ງ', 'France'), lo('ສະຫະລາຊະອານາຈັກ|(?<!ພາສາ)ອັງກິດ', 'United Kingdom'),
  lo('ອິດສະຣາເອນ|ອິສຣາເອນ', 'Israel'), lo('ອີຣ່ານ|ອີຣານ', 'Iran'), lo('ອີຣັກ', 'Iraq'), lo('ຕວກກີ|ຕັວກກີ', 'Turkey'),
  lo('ອາແຊັກໄບຊານ|ອາເຊີໄບຈານ', 'Azerbaijan'),
]
/**
 * Tibetan (Dec 4, 2026: Tibet Times, the list's first feed in Tibetan, from Dharamsala). Each syllable ends in a tsheg
 * (་), so a name is a whole run of syllables: it starts the text or follows a tsheg, a shad or a space, and ends before
 * one, or with a particle joined to its last syllable ("ལྷ་སར", to Lhasa; "ཀ་ན་ཌའི", Canada's). "བོད" is Tibet (and its
 * people, "བོད་མི"); China is "རྒྱ་ནག" ("རྒྱ" alone is also "vast", and "རྒྱ་གཞུང" is the Chinese government); Australia
 * is "ཨོ་གླིང" or "ཨོ་སི་ཊྲེ་ལི་ཡ"; the United States "ཨ་རི".
 */
const bo = (alts: string, as: string): Rule =>
  [new RegExp(`(?<=^|[\\s\\u0F0B-\\u0F14])(?:${alts})(?:ར|ས|འི)?(?=$|[\\s\\u0F0B-\\u0F14])`, 'gu'), ` ${as} `]
const TIBETAN: Rule[] = [
  bo('བོད', 'Tibet'), bo('ལྷ་ས', 'Lhasa'), bo('ཆབ་མདོ', 'Chamdo'), bo('གཞིས་ཀ་རྩེ', 'Shigatse'), bo('རྒྱ་ནག', 'China'),
  bo('པེ་ཅིང', 'Beijing'), bo('ཟི་ལིང|སི་ལིང', 'Xining'), bo('མཚོ་སྔོན', 'Qinghai'), bo('ཀན་སུའུ', 'Gansu'),
  bo('ཞིན་ཅང', 'Xinjiang'), bo('ཧོང་ཀོང', 'Hong Kong'), bo('ཐའེ་ཝན', 'Taiwan'),
  bo('རྒྱ་གར', 'India'), bo('ལྡི་ལི', 'Delhi'), bo('རྡ་རམ་ས་ལ', 'Dharamsala'), bo('བལ་ཡུལ', 'Nepal'), bo('ཁ་ཐ་མན་ཌུ', 'Kathmandu'),
  bo('ཨ་རི', 'United States'), bo('ཁ་ན་ཌ|ཀ་ན་ཌ', 'Canada'), bo('ཧྥ་རན་སི', 'France'), bo('འཇར་མན', 'Germany'),
  bo('ཨོ་གླིང|ཨོ་སི་ཊྲེ་ལི་ཡ', 'Australia'), bo('ཉི་ཧོང', 'Japan'), bo('ཨུ་རུ་སུ', 'Russia'),
]
const kh = (alts: string, as: string): Rule => [new RegExp(`(?:${alts})(?!\\u17D2)`, 'gu'), ` ${as} `]
const KHMER: Rule[] = [
  kh('កម្ពុជា', 'Cambodia'), kh('ភ្នំពេញ', 'Phnom Penh'), kh('សៀមរាប', 'Siem Reap'), kh('បាត់ដំបង', 'Battambang'),
  kh('ព្រះសីហនុ', 'Sihanoukville'),
  kh('ថៃ', 'Thailand'), kh('បាងកក', 'Bangkok'), kh('វៀតណាម', 'Vietnam'), kh('ហាណូយ', 'Hanoi'), kh('ឡាវ', 'Laos'),
  kh('ចិន', 'China'), kh('អាមេរិក', 'United States'), kh('រុស្ស៊ី', 'Russia'), kh('ជប៉ុន', 'Japan'),
  kh('កូរ៉េខាងត្បូង', 'South Korea'), kh('កូរ៉េខាងជើង', 'North Korea'), kh('ឥណ្ឌា', 'India'), kh('អ៊ុយក្រែន', 'Ukraine'),
  kh('អ៊ីស្រាអែល', 'Israel'), kh('អ៊ីរ៉ង់', 'Iran'), kh('មីយ៉ាន់ម៉ា|ភូមា', 'Myanmar'), kh('ម៉ាឡេស៊ី', 'Malaysia'),
  kh('សិង្ហបុរី', 'Singapore'), kh('ឥណ្ឌូណេស៊ី', 'Indonesia'), kh('ហ្វីលីពីន', 'Philippines'), kh('បារាំង', 'France'),
  kh('អង់គ្លេស', 'United Kingdom'), kh('អាល្លឺម៉ង់', 'Germany'), kh('អូស្ត្រាលី', 'Australia'),
]

/**
 * Afaan Oromoo, Tigrinya and Afar (Dec 6, 2026; Devon, Dec 5, 11:38 PM: "Add feeds in the missing languages"): Fana's
 * desks in them, the lists' first feeds in these three of Ethiopia's working languages. Oromo and Afar write in Latin
 * letters and join their endings to a name ("Finfinneetti", in Addis Ababa; "Itiyoppiyak", from Ethiopia), so a name
 * is read from its start and the whole word taken. Tigrinya writes in Ge'ez letters, as Amharic does, with spellings
 * of its own ("መቐለ", Mekelle; "ኣዲስ ኣበባ"; "ግብጺ", Egypt) and its little words "ብ", "ን" and "ከም" joined to the front.
 * The spellings are the ones the desks use, counted on 80 of each desk's stories: Fana's Oromo desk writes Ethiopia
 * "Itiyoophiyaa" (245 times) and "Itoophiyaa" (25), Addis Ababa "Finfinnee" (202); its Afar desk "Itiyoppiya" and
 * "Qafar" (the Afar). The Afar Region is read as Semera, its capital (the place-finder has no Afar Region to place),
 * as Punjabi's Punjab is read as Chandigarh. Somaalee, in Oromo, is Ethiopia's Somali Region; Somalia is "Somaaliyaa". Left out: Oromo
 * "Iraan" (Iran: not used by the desk, and too near "irraa", from), the Afar names of Djibouti and Eritrea (not found
 * in the desk's stories).
 */
const tg = (alts: string, as: string): Rule => [new RegExp(`${HB}(?:[ብንከ]|ከም)?(?:${alts})[\\p{L}\\p{M}]*`, 'gu'), as]
const OROMO: Rule[] = [
  agi('itiyoophiya|itoophiya', 'Ethiopia'), agi('finfinnee', 'Addis Ababa'), agi('oromiyaa', 'Oromia'), agi('amaaraa', 'Amhara'),
  agi('tigiraay|tigraay', 'Tigray'), agi('afaar', 'Semera'), agi('somaalee', 'Somali Region'), agi('jimmaa', 'Jimma'),
  agi('naqamtee', 'Nekemte'), agi('hawaasaa', 'Hawassa'), agi('harar', 'Harar'), agi('dirr?ee?\\s+dhawaa', 'Dire Dawa'),
  agi('baahir\\s+daar', 'Bahir Dar'), agi('gondar|gondor', 'Gondar'),
  agi('sudaan\\s+kibbaa', 'South Sudan'), agi('sudaan', 'Sudan'), agi('ertiraa|eritiraa', 'Eritrea'), agi('jibuutii', 'Djibouti'),
  agi('somaaliyaa', 'Somalia'), agi('keeniyaa|keenyaa', 'Kenya'), agi('masrii|gibxii', 'Egypt'),
  agi('ameerikaa', 'United States'), agi('chaayinaa', 'China'), agi('raashiyaa|ruusiyaa', 'Russia'), agi('yuu?kireen', 'Ukraine'),
  agi("israa['’ʼ]?e?el|israa['’ʼ]?iil", 'Israel'), agi('gaazaa', 'Gaza'), agi('hindii', 'India'),
  agi('ingilaandi|biriteen', 'United Kingdom'), agi('jarmanii?', 'Germany'), agi('faransaay', 'France'),
]
const TIGRINYA: Rule[] = [
  tg('ኢትዮጵያ', 'Ethiopia'), tg('ኣዲስ ኣበባ|አዲስ አበባ', 'Addis Ababa'), tg('ትግራይ', 'Tigray'), tg('መቐለ|መቀሌ', 'Mekelle'),
  tg('ኣምሓራ|አማራ', 'Amhara'), tg('ኦሮሚያ|ኦሮምያ', 'Oromia'), tg('ዓፋር', 'Semera'), tg('ኣኽሱም|ኣክሱም', 'Axum'),
  tg('ዓዲግራት', 'Adigrat'), tg('ዓድዋ', 'Adwa'), tg('ሑመራ', 'Humera'), tg('ኣላማጣ', 'Alamata'),
  tg('ኤርትራ', 'Eritrea'), tg('ኣስመራ', 'Asmara'), tg('ደቡብ ሱዳን', 'South Sudan'), tg('ሱዳን', 'Sudan'), tg('ግብጺ', 'Egypt'),
  tg('ሶማልያ|ሶማሊያ', 'Somalia'), tg('ኬንያ', 'Kenya'), tg('ጅቡቲ', 'Djibouti'),
  tg('ኣሜሪካ|ኣመሪካ|አሜሪካ', 'United States'), tg('ቻይና', 'China'), tg('ሩስያ|ሩሲያ', 'Russia'), tg('እስራኤል', 'Israel'),
  tg('ዩክሬን', 'Ukraine'), tg('እንግሊዝ|ብሪጣንያ', 'United Kingdom'),
]
const AFAR: Rule[] = [
  agi('itiyoppiya', 'Ethiopia'), agi('addis\\s+ababa', 'Addis Ababa'), agi('qafar', 'Semera'), agi('samara', 'Semera'),
  agi('oromiya', 'Oromia'), agi('amhaara|amaara', 'Amhara'), agi('tigray', 'Tigray'),
  agi('ameerika', 'United States'), agi('ruusiya', 'Russia'),
]

/**
 * Basque, Galician, Welsh, Irish, Maltese, Belarusian, Kinyarwanda and Faroese (Dec 8, 2026: the languages sweep's
 * first feeds in them; Devon, Dec 7, 10:15 PM: "start a sweep toward 100 languages next"). Their own countries' places,
 * their neighbours and the countries the news names most, in the forms their headlines write them:
 *   - Basque joins its case endings to a name ("Errusiako", "Bilbon", "AEBetan"): a name with its ending.
 *   - Galician writes most countries as Spanish does, which the place-finder knows; its own spellings ("Ucraína",
 *     "Alemaña", "Xapón", "Bruxelas") are listed, with Spanish's look-alike words ("irán": they will go; "peru": a
 *     turkey). Santiago is Compostela in Galicia's news, not Chile's capital, unless a surname follows ("Santiago Abascal").
 *   - Welsh and Irish change a name's first letter after some words ("yng Nghymru", "i nGaillimh", "na hÉireann",
 *     "ó Bhéal Feirste"): each form is listed. Irish "an Bhreatain Bheag" is Wales, so it comes before Britain.
 *   - Maltese writes the article on the name ("l-Italja", "ir-Russja"); the name after it is matched.
 *   - Belarusian declines ("у Мінску", "з Расіяй"), in both its spellings ("Расія" and "Расея", "Мінск" and "Менск").
 *   - Kinyarwanda names countries with a class prefix ("u Bufaransa", France; "u Bushinwa", China); "Congo" in Rwanda's
 *     news is the Democratic Republic of the Congo.
 *   - Faroese declines ("í Fraklandi", "Føroyum"); Tórshavn and Klaksvík read as the Faroe Islands.
 */
const BASQUE: Rule[] = [
  // Basque words that are places elsewhere (Dec 8, 2026: 6 of Berria's first 15 reports sat in Nigeria): "edo" (or) is not
  // Edo State, "ondo" (well, next to) not Ondo State, "gabon" (Christmas Eve: "gabon afaria") not Gabon, "bihar" (tomorrow)
  // not Bihar, and Donostia's Antigua quarter ("Antigua auzoko") not Antigua and Barbuda
  mask('edo|Edo|ondo|Ondo|gabon|Gabon|bihar|Bihar|Antigua(?!\\s+eta\\s+Barbuda)'),
  agi('euskal\\s+herri', 'Basque Country, Spain'), agi('euskadi', 'Basque Country, Spain'), agi('nafarroa', 'Navarre, Spain'),
  agi('gipuzkoa', 'Gipuzkoa'), agi('bizkaia', 'Biscay'), cs('Araba(?:ko|n|ra|tik|ri|k)?', 'Álava'),
  agi('bilbo', 'Bilbao'), agi('donostia', 'San Sebastián'), agi('gasteiz', 'Vitoria-Gasteiz, Spain'), agi('iruñe|iruña', 'Pamplona'),
  agi('baiona', 'Bayonne, France'), agi('espainia', 'Spain'), agi('frantzia', 'France'), agi('madril', 'Madrid'), agi('paris', 'Paris'),
  agi('katalunia', 'Catalonia, Spain'), agi('galizia', 'Galicia, Spain'), agi('bartzelona', 'Barcelona'), agi('lisboa', 'Lisbon'),
  agi('errusia', 'Russia'), agi('moskua', 'Moscow'), agi('ukraina', 'Ukraine'),
  agi('estatu\\s+batu', 'United States'), cs('AEB(?:ak|ek|etako|etan|en|ei|etara|etatik)?', 'United States'),
  agi('etxe\\s+zuri', 'White House'), agi('txina', 'China'), agi('japonia', 'Japan'), agi('alemania', 'Germany'),
  agi('erresuma\\s+batu', 'United Kingdom'), agi('ingalaterra', 'England'), agi('italia', 'Italy'), agi('brusela', 'Brussels'),
  agi('londres', 'London'), agi('israel', 'Israel'), agi('palestin', 'Palestine'), agi('gaza', 'Gaza'),
  cs('Iran(?:go|en|ek|era|dik|i)?', 'Iran'), agi('turkia', 'Turkey'), agi('venezuela', 'Venezuela'), agi('kolonbia', 'Colombia'),
  agi('bogota', 'Bogotá'), agi('mexiko', 'Mexico'), agi('argentina', 'Argentina'), agi('kuba', 'Cuba'),
]
const GALICIAN: Rule[] = [
  mask('usa|irán|chile|peru|maduros?'),
  ...towns([
    ['Galiza', 'Galicia, Spain'], ['(?<!Santiago\\s+de\\s+)Compostela', 'Santiago de Compostela'],
    ['Santiago(?:\\s+de\\s+Compostela)?(?![\\s-]+(?:de\\s+(?:Chile|Cuba)|\\p{Lu}))', 'Santiago de Compostela'],
    ['A\\s+Coruña|Coruña', 'A Coruña'], ['Euskadi', 'Basque Country, Spain'], ['Cataluña|Catalunya', 'Catalonia, Spain'],
    ['Ucraína', 'Ukraine'], ['Alemaña', 'Germany'], ['Xapón', 'Japan'], ['Arxentina', 'Argentina'], ['Exipto', 'Egypt'],
    ['Xordania', 'Jordanian'], ['Marrocos', 'Morocco'], ['Alxeria|Alxéria', 'Algeria'], ['Bélxica', 'Belgium'],
    ['Países\\s+Baixos', 'Netherlands'], ['Suíza', 'Switzerland'], ['Romanía', 'Romania'], ['Paraguai', 'Paraguay'],
    ['Uruguai', 'Uruguay'], ['Corea\\s+do\\s+Sur', 'South Korea'], ['Corea\\s+do\\s+Norte', 'North Korea'], ['Paquistán', 'Pakistan'],
    ['Nova\\s+Zelandia', 'New Zealand'], ['Nixeria', 'Nigeria'], ['Quenia', 'Kenya'], ['Iemen', 'Yemen'], ['Iraque', 'Iraq'],
    ['EUA|EE\\.\\s?UU\\.|EEUU', 'United States'], ['Casa\\s+Branca', 'White House'], ['Moscova', 'Moscow'], ['Bruxelas', 'Brussels'],
    ['Pequín', 'Beijing'], ['Nova\\s+(?:York|Iorque)', 'New York'], ['Xenebra', 'Geneva'], ['Xerusalén', 'Jerusalem'],
    ['Cisxordania', 'West Bank'], ['Londres', 'London'], ['Lisboa', 'Lisbon'], ['Varsovia', 'Warsaw'], ['Viena', 'Vienna'],
    ['Atenas', 'Athens'], ['Teherán', 'Tehran'], ['Tokio', 'Tokyo'], ['Seúl', 'Seoul'], ['Nova\\s+Delhi', 'New Delhi'],
    ['O\\s+Cairo', 'Cairo'], ['Estrasburgo', 'Strasbourg'],
  ]),
]
const WELSH: Rule[] = [
  // "adre" (home: "ar y ffordd adre") is not Adré in Chad (Dec 8, 2026, from Golwg360's first reports)
  mask('adre|Adre'),
  r('gogledd\\s+iwerddon', 'Northern Ireland'), r('iwerddon', 'Ireland'), r('cymru|gymru|nghymru|chymru', 'Wales'),
  r('lloegr|loegr', 'England'), r('(?:yr\\s+)?alban', 'Scotland'), r('(?:y\\s+)?deyrnas\\s+unedig', 'United Kingdom'),
  r('prydain(?:\\s+fawr)?|brydain|mhrydain|phrydain', 'United Kingdom'),
  r('caerdydd|gaerdydd|nghaerdydd|chaerdydd', 'Cardiff'), r('abertawe', 'Swansea'), r('wrecsam', 'Wrexham'),
  r('caerfyrddin|gaerfyrddin|nghaerfyrddin|chaerfyrddin', 'Carmarthen, Wales'), r('gaernarfon|nghaernarfon|chaernarfon', 'Caernarfon, Wales'),
  r('porthmadog|borthmadog|mhorthmadog|phorthmadog', 'Porthmadog, Wales'), r('ynys\\s+m[ôo]n|sir\\s+f[ôo]n', 'Anglesey'),
  r('llundain|lundain', 'London'), r('caeredin|gaeredin|nghaeredin|chaeredin', 'Edinburgh'), r('dulyn|ddulyn|nulyn', 'Dublin'),
  r('brwsel|frwsel|mrwsel', 'Brussels'), r('moscfa|foscfa', 'Moscow'), r('efrog\\s+newydd', 'New York'),
  r('ffrainc', 'France'), r('almaen', 'Germany'), r('sbaen', 'Spain'), r('eidal', 'Italy'), r('rwsia', 'Russia'),
  r('wcr[aá]in', 'Ukraine'), r('tsieina|tseina', 'China'), r('siapan', 'Japan'), r('(?:yr\\s+)?unol\\s+daleithiau', 'United States'),
  r('y\\s+t[ŷy]\\s+gwyn', 'White House'), r('palesteina|phalesteina|balesteina', 'Palestine'), r('(?:yr\\s+)?aifft', 'Egypt'),
  r('norwy', 'Norway'), r('denmarc', 'Denmark'), r('g?wlad\\s+belg', 'Belgium'), r('iseldiroedd', 'Netherlands'),
  r('groeg', 'Greece'), r('twrci|dwrci|thwrci|nhwrci', 'Turkey'), r('g?wlad\\s+pwyl', 'Poland'), r('swistir', 'Switzerland'),
  r('awstria', 'Austria'), r('awstralia', 'Australia'), r('mecsico', 'Mexico'),
]
const IRISH: Rule[] = [
  // "lae" (of the day: "an lae inniu") is not Lae in Papua New Guinea (Dec 8, 2026, from RTÉ Nuacht's first reports)
  mask('lae|Lae'),
  r('(?:t|dt|th)uaisceart\\s+h?[ée]ireann', 'Northern Ireland'), r('h?[ée]ir(?:e|inn|eann)', 'Ireland'),
  r('(?:mb|bh|b)aile\\s+[áa]tha\\s+cliath', 'Dublin'), r('g?corcaigh|chorcaigh|ch?orca[íi]', 'Cork'),
  r('n?gh?aillimhe?', 'Galway'), r('luimn(?:each|igh)', 'Limerick, Ireland'), r('(?:bp|ph|p)ort\\s+l[áa]irge', 'Waterford, Ireland'),
  r('(?:mb|bh|b)[ée]al\\s+feirste', 'Belfast'), cs('(?:nD|Dh|D)oire', 'Derry'), r('(?:nd|dh|d)[úu]n\\s+na\\s+ngall', 'Donegal'),
  r('(?:gc|ch|c)iarra[íi]', 'Kerry, Ireland'), r('aontroim|aontroma', 'Antrim'), r('(?:mb|mh|m)aigh\\s+eo', 'Mayo, Ireland'),
  r('sligeach|shligigh|shligeach', 'Sligo'), r('(?:gc|ch|c)ill\\s+dara', 'Kildare'), r('(?:gc|ch|c)ill\\s+chainnigh', 'Kilkenny, Ireland'),
  r('loch\\s+gh?arman', 'Wexford'), r('(?:dt|th|t)iobraid\\s+[áa]rann', 'Tipperary'), r('ard\\s+mhacha', 'Armagh'),
  r('(?:nd|dh|d)roichead\\s+[áa]tha', 'Drogheda'), r('(?:nd|dh|d)[úu]n\\s+dealgan', 'Dundalk, Ireland'),
  r('sh?asana', 'England'), r('(?:an\\s+)?bh?reatain(?:e)?\\s+bh?eag', 'Wales'), r('r[íi]ocht\\s+aontaithe', 'United Kingdom'),
  r('(?:an\\s+)?bh?reatain(?:e)?(?:\\s+mh[óo]r)?', 'United Kingdom'), r('albain|h?alban', 'Scotland'),
  r('fh?rainc(?:e)?', 'France'), r('gh?earm[áa]in(?:e)?', 'Germany'), r('sp[áa]inn(?:e)?', 'Spain'), r('h?iod[áa]il(?:e)?', 'Italy'),
  r('r[úu]is(?:e)?', 'Russia'), r('h?[úu]cr[áa]in(?:e)?', 'Ukraine'),
  r('st[áa]it\\s+aontaithe(?:\\s+mh?eirice[áa])?', 'United States'), r('mh?eirice[áa]', 'United States'),
  r('ts[íi]n', 'China'), cs('na\\s+Síne', 'China'), r('tseap[áa]in|na\\s+seap[áa]ine', 'Japan'), r('iosra(?:el|[ée]il)', 'Israel'),
  r('ph?alaist[íi]n(?:e)?', 'Palestine'), r('ngaza', 'Gaza'), r('h?iar[áa]in(?:e)?', 'Iran'), r('h?[ée]igipt(?:e)?', 'Egypt'),
  cs('Tuirc(?:e)?', 'Turkey'), r('h?[íi]silt[íi]r(?:e)?', 'Netherlands'), r('bh?eilg(?:e)?', 'Belgium'), r('ph?olainn(?:e)?', 'Poland'),
  r('gh?r[ée]ig(?:e)?', 'Greece'), r('bh?ruis[ée]il', 'Brussels'), r('londain', 'London'), r('(?:bp|ph|p)[áa]ras', 'Paris'),
  r('mh?osc[óo]', 'Moscow'), r('nua[-\\s]eabhrac', 'New York'), r('(?:an\\s+)?teach\\s+b[áa]n', 'White House'),
]
const MALTESE: Rule[] = [
  // Muscat is one of Malta's commonest surnames (Oman's capital is Masqat in Maltese)
  mask('Muscat'),
  r('għawdex|għawdx(?:i|ija|in)', 'Gozo, Malta'), r('san\\s+ġiljan', "St Julian's"), r('(?:l-)?imdina', 'Mdina'),
  r('italja', 'Italy'), r('sqallija', 'Sicily, Italy'), r('ġermanja', 'Germany'), r('russja', 'Russia'), r('ukrajna', 'Ukraine'),
  r('ċina', 'China'), r('ġappun', 'Japan'), r('stati\\s+uniti(?:\\s+tal-amerika)?', 'United States'), r('amerika', 'United States'),
  r('renju\\s+unit', 'United Kingdom'), r('ingilterra', 'England'), r('skozja', 'Scotland'), r('irlanda', 'Ireland'),
  r('franza', 'France'), r('spanja', 'Spain'), r('libja', 'Libya'), r('tuneżija', 'Tunisia'), r('eġittu', 'Egypt'),
  r('iżrael', 'Israel'), r('palestina', 'Palestine'), r('gaża', 'Gaza'), r('turkija', 'Turkey'), r('greċja', 'Greece'),
  r('olanda', 'Netherlands'), r('belġju', 'Belgium'), r('polonja', 'Poland'), r('ungerija', 'Hungary'), r('żvezja', 'Sweden'),
  r('svizzera', 'Switzerland'), r('awstrija', 'Austria'), r('awstralja', 'Australia'), r('kanada', 'Canada'),
  r('brussell', 'Brussels'), r('londra', 'London'), cs('Ruma', 'Rome'), r('pariġi', 'Paris'), r('moska', 'Moscow'), r('vatikan', 'Vatican'),
]
const BELARUSIAN: Rule[] = [
  r('беларус(?:ь|і|сю)', 'Belarus'), r('(?:мінск|менск)(?:а|у|ам)?', 'Minsk'), r('гомел(?:ь|ем)|гомл(?:я|і)', 'Gomel'),
  r('магілё(?:ў|ва|ве|вам)', 'Mogilev'), r('віцебск(?:а|у|ам)?', 'Vitebsk'), r('гродн(?:а|е|у|ам)|гародн(?:я|і|ю|яй)', 'Grodno'),
  r('брэст(?:а|у|ам)?|брэсце', 'Brest, Belarus'), r('пінск(?:а|у|ам)?', 'Pinsk'), r('бабруйск(?:а|у|ам)?', 'Babruysk'),
  r('барысаў|барысава|барысаве', 'Barysaw'), r('мазыр(?:а|ы|ам)?', 'Mazyr'), r('жлобін(?:а|е)?', 'Zhlobin, Belarus'),
  r('светлагорск(?:а|у)?', 'Svetlogorsk, Belarus'), r('салігорск(?:а|у)?', 'Soligorsk, Belarus'),
  r('расі(?:я|і|ю|яй)|расе(?:я|і|ю|яй)', 'Russia'), r('маскв(?:а|ы|е|у|ой)', 'Moscow'), r('крэмл(?:ь|я|і|ем)|крамл(?:я|і|ем)', 'Kremlin'),
  r('украін(?:а|ы|е|у|ай)', 'Ukraine'), r('кіе(?:ў|ва|ве|вам)', 'Kyiv'), r('польшч(?:а|ы|у|ай)', 'Poland'), r('варшав(?:а|ы|е|у|ай)', 'Warsaw'),
  r('літв(?:а|ы|е|у|ой)', 'Lithuania'), r('вільн(?:я|і|ю|яй)', 'Vilnius'), r('латві(?:я|і|ю|яй)', 'Latvia'), r('рыг(?:а|і|у|ай)|рызе', 'Riga'),
  cs('ЗША', 'United States'), r('вашынгтон(?:а|е|у|ам)?', 'Washington'), r('бел(?:ы|ага|ым)\\s+д(?:ом|ома|оме|аме)', 'White House'),
  r('кіта(?:й|я|і|ем)', 'China'), r('германі(?:я|і|ю|яй)|нямеччын(?:а|ы|е|у|ай)', 'Germany'), r('францы(?:я|і|ю|яй)', 'France'),
  r('(?:вяліка)?брытані(?:я|і|ю|яй)', 'United Kingdom'), r('ізраіл(?:ь|я|і|ем)', 'Israel'), cs('Газ(?:а|ы|е)', 'Gaza'),
  r('іран(?:а|е|у|ам)?', 'Iran'), r('турцы(?:я|і|ю|яй)', 'Turkey'), r('венгры(?:я|і|ю|яй)', 'Hungary'), r('швецы(?:я|і|ю|яй)', 'Sweden'),
  r('брусэл(?:ь|я|і|ем)', 'Brussels'), r('абу-дабі', 'Abu Dhabi'),
]
const KINYARWANDA: Rule[] = [
  // "aba" (those, and a first name: "Aba Marcus") is not Aba in Nigeria, "ibiza" (disasters) not Ibiza, "asaba" (asks)
  // not Asaba in Nigeria (Dec 8, 2026: Kigali Today's RIB story sat there), "Loni" (the UN, from "l'ONU") not Loni in India
  mask('aba|Aba|ibiza|Ibiza|asaba|Asaba|Loni|LONI'),
  r('(?:aba|umu|iki)nyarwanda', 'Rwanda'),
  r("repubulika\\s+iharanira\\s+demokarasi\\s+ya\\s+(?:congo|kongo)", 'Democratic Republic of the Congo'), cs('RDC', 'Democratic Republic of the Congo'),
  cs('(?:Congo|Kongo)(?![\\s-]+Brazzaville)', 'Democratic Republic of the Congo'),
  r('u?bufaransa', 'France'), r('u?bwongereza', 'United Kingdom'), r('u?bushinwa', 'China'), r('u?burusiya', 'Russia'),
  r('u?budage', 'Germany'), r('u?bubiligi', 'Belgium'), r('u?buhinde', 'India'), r('u?buyapani', 'Japan'), r('u?butaliyani', 'Italy'),
  r('u?buholandi', 'Netherlands'), r('u?busuwisi', 'Switzerland'), r('leta\\s+zunze\\s+ubumwe\\s+za\\s+amerika', 'United States'),
  r('amerika', 'United States'), r('isira(?:yeli|heli)', 'Israel'), r('misiri', 'Egypt'), r('turu?kiya|turikiya', 'Turkey'),
  r("afurika\\s+y['’]epfo", 'South Africa'), r("sudani\\s+y['’]epfo", 'South Sudan'), r('sudani', 'Sudan'), r('tanzaniya', 'Tanzania'),
  r('etiyopiya', 'Ethiopia'), r('somaliya', 'Somalia'), r('nijeriya', 'Nigeria'), r('arabiya\\s+sawudite', 'Saudi Arabia'),
  r('kanada', 'Canada'), r('burezili', 'Brazil'), r('esipanye', 'Spain'),
]
const FAROESE: Rule[] = [
  // "tema" (topic) is not Tema in Ghana: KVF's feed ends every item with its page's labels ("Tema Sortering:", "Tema:")
  // (Dec 8, 2026: 13 of KVF's first 20 reports sat in Ghana); "mongu" (many) is not Mongu in Zambia, "oman" (down, above:
  // "oman fyri") not Oman, which Faroese writes with its capital
  mask('tema|Tema|mongu|Mongu|oman'),
  r('føroy(?:ar|um|a)', 'Faroe Islands'), r('tórshavn(?:ar)?', 'Faroe Islands'), cs('Havn(?:ar|ini)?', 'Faroe Islands'),
  r('klaksvík(?:ar)?', 'Faroe Islands'), r('danmark(?:ar)?', 'Denmark'), r('keypmannahavn(?:ar)?', 'Copenhagen'),
  r('ísland(?:s|i)?', 'Iceland'), r('noreg(?:s|i)?', 'Norway'), r('grønland(?:s|i)?', 'Greenland'), r('svøríki(?:s)?', 'Sweden'),
  r('finnland(?:s|i)?', 'Finland'), r('frakland(?:s|i)?', 'France'), r('týskland(?:s|i)?', 'Germany'), r('russland(?:s|i)?', 'Russia'),
  r('ukraina|ukrainu', 'Ukraine'), r('kina', 'China'), r('bretland(?:s|i)?', 'United Kingdom'), r('pólland(?:s|i)?', 'Poland'),
  r('spani(?:a|u)', 'Spain'), r('itali(?:a|u)', 'Italy'), r('ísrael(?:s)?', 'Israel'), r('brússel', 'Brussels'),
  r('sambandsrík(?:ini|junum|janna|i)', 'United States'), r('amerika', 'United States'),
]

/**
 * Fourteen more languages (Dec 11, 2026: the languages sweep's batch 2 and the Dec 8 search's new languages; Devon, Dec 8,
 * 7:45 PM: "No it's ok, 10 per day until Sunday deadline"): Zulu, Kyrgyz, Tajik, Tatar, Divehi, Greenlandic, Northern Sami,
 * Bashkir, Occitan, Turkmen, Chechen, Afrikaans, Xhosa and Scottish Gaelic. From each language's feeds' headlines (read
 * Dec 9) run through the place-finder: their own countries' places, their neighbours and the countries their news names
 * most, in the forms their headlines write them.
 *   - Kyrgyz, Tatar, Bashkir and Chechen join their endings to a name ("Бишкекте", "Казанда", "Өфөлә", "Парижехь") and
 *     borrow most country and city names from Russian ("Германия", "Франция", "Брюссель"): the borrowed stems are one list
 *     for the four, each language's own names before it ("Орусия", "Мәскәү", "Рәсәй", "Оьрсийчоь").
 *   - Tajik writes Persian names in Cyrillic ("Эрон", "Олмон", "Фаронса", "Ҳиндустон").
 *   - Chechen names a land with -чоь ("Нохчийчоь", Chechnya; "Оьрсийчоь", Russia; "ГӀалгӀайчоь", Ingushetia), its
 *     palochka written Ӏ, I or 1.
 *   - Greenlandic and Northern Sami join endings too ("Danmarkimi", in Denmark; "Norggas", in Norway), Sami with its
 *     consonant gradation ("Guovdageaidnu", "Guovdageainnus"; "Giron" is Kiruna, "Girona" Kiruna's). Soft hyphens, which
 *     Ávvir writes inside words ("Guovda­geainnus"), are dropped before reading.
 *   - Zulu and Xhosa glue a prefix to a name ("eThekwini", in Durban; "yaseGoli", of Johannesburg; "neBangladesh", with
 *     Bangladesh): a lowercase prefix before a capital is dropped first (nguniPlain), then the names are read.
 *   - Divehi: Thaana, with its endings ("މާލޭގައި", in Malé; "އިންޑިއާގެ", India's).
 *   - Scottish Gaelic changes a name's first letter after some words ("à Ghlaschu", "Dhùn Èideann"), as Irish does.
 * Words that are places elsewhere, from the samples: Sami "Vigo" (Norway's school-application portal, not Vigo in
 * Spain); the Bashkir band AY YOLA (not Yola in Nigeria); Xhosa "eSt George's Park" (the cricket ground in Gqeberha, not
 * the town of George); Afrikaans "Heidelberg" (Gauteng's, not Germany's).
 */
const ce_ = '[ӀӏI1]'  // Chechen's palochka, as its sites write it
/** Names Kyrgyz, Tatar, Bashkir and Chechen borrow from Russian, as stems that take each language's endings */
const CYRILLIC_BORROWED: Rule[] = [
  ag('Германи', 'Germany'), ag('Франци', 'France'), ag('Итали', 'Italy'), ag('Испани', 'Spain'), ag('Португали', 'Portugal'),
  ag('Польш', 'Poland'), ag('Украин', 'Ukraine'), ag('Беларус', 'Belarus'), ag('Молдов', 'Moldova'), ag('Латви', 'Latvia'),
  ag('Литв', 'Lithuania'), ag('Эстони', 'Estonia'), ag('Финлянди', 'Finland'), ag('Швеци', 'Sweden'), ag('Норвеги', 'Norway'),
  ag('Дани[яюиеә]', 'Denmark'), ag('Нидерланд', 'Netherlands'), ag('Бельги', 'Belgium'), ag('Швейцари', 'Switzerland'),
  ag('Австри', 'Austria'), ag('Чехи', 'Czech Republic'), ag('Словаки', 'Slovakia'), ag('Венгри', 'Hungary'), ag('Румыни', 'Romania'),
  ag('Болгари', 'Bulgaria'), ag('Серби[яюиеә]', 'Serbia'), ag('Хорвати', 'Croatia'), ag('Греци', 'Greece'), ag('Армени', 'Armenia'),
  ag('Грузи[яюиеә]', 'Republic of Georgia'), ag('Израил', 'Israel'), ag('Палестин', 'Palestine'), ag('Газа', 'Gaza'),
  ag('Иран', 'Iran'), ag('Ирак', 'Iraq'), ag('Сири[яюиеә]', 'Syria'), ag('Ливан', 'Lebanon'), ag('Иордани', 'Jordanian'),
  ag('Египет|Египт', 'Egypt'), ag('Ливи[яюиеә]', 'Libya'), ag('Сауд', 'Saudi Arabia'), ag('Катар', 'Qatar'),
  ag('Афганистан', 'Afghanistan'), ag('Пакистан', 'Pakistan'), ag('Инди[яюиеә]', 'India'), ag('Бангладеш', 'Bangladesh'),
  ag('Непал', 'Nepal'), ag('Шри-Ланк', 'Sri Lanka'), ag('Индонези', 'Indonesia'), ag('Малайзи', 'Malaysia'),
  ag('Вьетнам|Въетнам', 'Vietnam'), ag('Таиланд', 'Thailand'), ag('Филиппин', 'Philippines'), ag('Монголи', 'Mongolia'),
  ag('Австрали', 'Australia'), ag('Канада', 'Canada'), ag('Мексик', 'Mexico'), ag('Бразили', 'Brazil'), ag('Аргентин', 'Argentina'),
  ag('Венесуэл', 'Venezuela'), ag('Колумби', 'Colombia'), ag('Эквадор', 'Ecuador'), ag('Нигери', 'Nigeria'), ag('Эфиопи', 'Ethiopia'),
  ag('Кени[яюие]', 'Kenya'), ag('Судан', 'Sudan'),
  ag('Брюссел', 'Brussels'), ag('Лондон', 'London'), ag('Париж', 'Paris'), ag('Берлин', 'Berlin'), ag('Вашингтон', 'Washington'),
  ag('Нью-Йорк', 'New York'), ag('Пекин', 'Beijing'), ag('Токио', 'Tokyo'), ag('Сеул', 'Seoul'), ag('Киев', 'Kyiv'),
  ag('Минск', 'Minsk'), ag('Тегеран', 'Tehran'), ag('Анкара', 'Ankara'), ag('Стамбул', 'Istanbul'), ag('Ташкент', 'Tashkent'),
  ag('Астана', 'Astana'), ag('Алматы', 'Almaty'), ag('Бишкек', 'Bishkek'), ag('Душанбе', 'Dushanbe'), ag('Ашхабад', 'Ashgabat'),
  ag('Ереван', 'Yerevan'), ag('Тбилиси', 'Tbilisi'), ag('Женев', 'Geneva'), ag('Дубай', 'Dubai'),
  ag('Санкт-Петербург|Петербург', 'Saint Petersburg'), ag('Екатеринбург', 'Yekaterinburg'), ag('Новосибирск', 'Novosibirsk'),
  ag('Самара', 'Samara'), ag('Оренбург', 'Orenburg'), ag('Челябинск', 'Chelyabinsk'), ag('Ульяновск', 'Ulyanovsk'),
  ag('Сочи', 'Sochi'), ag('Краснодар', 'Krasnodar'), ag('Волгоград', 'Volgograd'), ag('Ижевск', 'Izhevsk'),
  ag('Чебоксар', 'Cheboksary'), ag('Курск', 'Kursk'), ag('Белгород', 'Belgorod'), ag('Брянск', 'Bryansk'),
  ag('Севастопол', 'Sevastopol'), ag('Дагестан', 'Dagestan'), ag('Махачкал', 'Makhachkala'), ag('Ингушети', 'Ingushetia'),
  ag('Ставропол', 'Stavropol'), ag('Беслан', 'North Ossetia'), ag('Нальчик', 'Nalchik'), ag('Владикавказ', 'Vladikavkaz'),
  ag('Кремл', 'Kremlin'),
]
const KYRGYZ: Rule[] = [
  ag('Кыргызстан', 'Kyrgyzstan'), ag('Бишкек', 'Bishkek'), cs('Ош(?:то|ко|тон|тун|ту|тогу|тук|тук\\p{L}+|\\s+шаар\\p{L}*)?', 'Osh'),
  ag('Жалал-Абад', 'Jalal-Abad'), ag('Каракол', 'Karakol'), cs('Нарын(?:да|га|дан|дын|ды|дагы|\\s+облус\\p{L}*)?', 'Naryn'),
  cs('Талас(?:та|ка|тан|тын|ты|тагы|\\s+облус\\p{L}*)?', 'Talas, Kyrgyzstan'), ag('Баткен', 'Batken'), ag('Токмок', 'Tokmok'),
  ag('Ысык-Көл|Ысыккөл', 'Issyk-Kul'), ag('Өзгөн', 'Kyrgyzstan'), ag('Кара-Балта|Чолпон-Ата|Кызыл-Кыя|Майлуу-Суу|Таш-Көмүр', 'Kyrgyzstan'),
  ag('Орусия|Россия', 'Russia'), ag('Москв', 'Moscow'), ag('Казакстан', 'Kazakhstan'), ag('Өзбекстан', 'Uzbekistan'),
  ag('Тажикстан', 'Tajikistan'), ag('Түркмөнстан', 'Turkmenistan'), ag('Кытай', 'China'), ag('Шинжаң', 'Xinjiang'),
  ag('АКШ', 'United States'), ag('Америка', 'United States'), ag('Түркия', 'Turkey'), ag('Жапония', 'Japan'),
  ag('Ооганстан', 'Afghanistan'), ag('Түндүк\\s+Корея', 'North Korea'), ag('Түштүк\\s+Корея|Корея', 'South Korea'),
  ag('Улуу\\s+Британия|Британия', 'United Kingdom'), ag('Азербайжан', 'Azerbaijan'), ag('БАЭ', 'United Arab Emirates'),
  ...CYRILLIC_BORROWED,
]
const TATAR: Rule[] = [
  ag('Татарстан', 'Tatarstan'), ag('Казан', 'Kazan'), ag('Яр\\s+Чаллы|Чаллы', 'Naberezhnye Chelny'), ag('Түбән\\s+Кама', 'Nizhnekamsk'),
  ag('Әлмәт', 'Almetyevsk'), ag('Яшел\\s+Үзән|Бөгелмә|Чистай|Алабуга|Лениногорск', 'Tatarstan'),
  ag('Мәскәү', 'Moscow'), ag('Россия|Русия', 'Russia'), ag('Башкортстан', 'Bashkortostan'),
  ag('Өфө', 'Ufa'), ag('Чуваш(?:стан|ия)', 'Cheboksary'), ag('Удмуртия', 'Izhevsk'), ag('Төркия', 'Turkey'), ag('Кытай', 'China'),
  ag('АКШ', 'United States'), ag('Америка', 'United States'), ag('Казакъстан|Казахстан', 'Kazakhstan'), ag('Үзбәкстан', 'Uzbekistan'),
  ag('Таҗикстан', 'Tajikistan'), ag('Кыргызстан', 'Kyrgyzstan'), ag('Төрекмәнстан', 'Turkmenistan'), ag('Әзәрбайҗан', 'Azerbaijan'),
  ag('Исраил', 'Israel'), ag('Бөекбритания|Бөек\\s+Британия', 'United Kingdom'), ag('Япония', 'Japan'), ag('Һиндстан', 'India'),
  ag('Сүрия', 'Syria'), ag('Мисыр', 'Egypt'), ag('Себер', 'Siberia'), ag('Кырым', 'Crimea'), ag('Әстерхан', 'Astrakhan'),
  ag('Түмән', 'Tyumen'), ag('Ырынбур', 'Orenburg'), ag('Төньяк\\s+Корея', 'North Korea'), ag('Көньяк\\s+Корея', 'South Korea'),
  ...CYRILLIC_BORROWED,
]
const BASHKIR: Rule[] = [
  // AY YOLA, a Bashkir folk band, is not Yola in Nigeria (Dec 9, from Bashinform's Bashkir feed)
  mask('YOLA'),
  ag('Башҡортостан', 'Bashkortostan'), ag('Өфө', 'Ufa'), ag('Стәрлетамаҡ', 'Sterlitamak'), ag('Салауат(?!\\s+Юла)', 'Salavat'),
  ag('Нефтекама', 'Neftekamsk'), ag('Белорет|Туймазы|Ишембай|Мәләүез|Сибай|Учалы|Баймаҡ|Бөрө|Ҡумертау|Ағиҙел', 'Bashkortostan'),
  ag('Рәсәй', 'Russia'), ag('Мәскәү', 'Moscow'), ag('Татарстан', 'Tatarstan'), ag('Ҡазан', 'Kazan'), ag('Ырымбур', 'Orenburg'),
  ag('Силәбе', 'Chelyabinsk'), ag('Һамар', 'Samara'), ag('Ҡырым', 'Crimea'), ag('АҠШ', 'United States'), ag('Америка', 'United States'),
  ag('Ҡытай', 'China'), ag('Төркиә|Төркия', 'Turkey'), ag('Ҡаҙағстан|Ҡаҙаҡстан', 'Kazakhstan'), ag('Үзбәкстан', 'Uzbekistan'),
  ag('Ҡырғыҙстан', 'Kyrgyzstan'), ag('Бөйөк\\s+Британия', 'United Kingdom'), ag('Япония', 'Japan'), ag('Һиндостан', 'India'),
  ag('Әзербайжан', 'Azerbaijan'),
  ...CYRILLIC_BORROWED,
]
const CHECHEN: Rule[] = [
  ag('Нохчийч', 'Chechnya'), ag('Нохчийн\\s+Республик', 'Chechnya'), ag(`Соьлжа-Г${ce_}ал`, 'Grozny'), ag('Грозн', 'Grozny'),
  ag(`Г${ce_}алг${ce_}айч`, 'Ingushetia'), ag('Оьрсийч|Росси', 'Russia'), ag('Моск', 'Moscow'), ag(`Г${ce_}уьмс|Гудермес`, 'Chechnya'),
  ag('Гуьржийч', 'Republic of Georgia'), ag('Казахстан', 'Kazakhstan'), ag('Япон', 'Japan'), ag('Туркойч|Турци', 'Turkey'),
  ag('Америк', 'United States'), cs('АЦШ', 'United States'), ag('Босни', 'Bosnia and Herzegovina'),
  cs('Вен(?:а|ехь|ера|ене|ин)', 'Vienna'),
  ...CYRILLIC_BORROWED,
]
const TAJIK: Rule[] = [
  ag('Тоҷикистон', 'Tajikistan'), ag('Душанбе', 'Dushanbe'), ag('Хуҷанд', 'Khujand'), ag('Бохтар', 'Tajikistan'),
  ag('Кӯлоб', 'Kulob'), ag('Хоруғ', 'Khorog'), ag('Истаравшан|Панҷакент', 'Tajikistan'),
  ag('Турсунзода|Ваҳдат|Ҳисор|Норак|Роғун', 'Tajikistan'), ag('Бадахшон', 'Gorno-Badakhshan'), ag('Суғд', 'Tajikistan'),
  ag('Хатлон', 'Khatlon'), ag('Русия', 'Russia'), ag('Маскав', 'Moscow'), ag('Ӯзбекистон', 'Uzbekistan'), ag('Тошкент', 'Tashkent'),
  ag('Қирғизистон', 'Kyrgyzstan'), ag('Қазоқистон', 'Kazakhstan'), ag('Остона', 'Astana'), ag('Туркманистон', 'Turkmenistan'),
  ag('Афғонистон', 'Afghanistan'), ag('Кобул', 'Kabul'), ag('Эрон', 'Iran'), ag('Теҳрон', 'Tehran'), cs('Чин(?:ро|и|ӣ|ҳо)?', 'China'),
  ag('Пекин', 'Beijing'), cs('ИМА', 'United States'), ag('Амрико', 'United States'), ag('Вашингтон', 'Washington'),
  ag('Олмон', 'Germany'), ag('Фаронса', 'France'), ag('Бритониё|Британияи\\s+Кабир', 'United Kingdom'), ag('Лондон', 'London'),
  ag('Ҷопон', 'Japan'), ag('Туркия', 'Turkey'), ag('Ветнам|Вйетнам|Вьетнам', 'Vietnam'), ag('Ҳаной|Ханой', 'Hanoi'),
  cs('Лаос\\p{L}*', 'Laos'), ag('Вйентян|Вентян', 'Vientiane'), ag('Ҳиндустон', 'India'), ag('Покистон', 'Pakistan'),
  ag('Исроил', 'Israel'), ag('Ғазза', 'Gaza'), ag('Фаластин', 'Palestine'), ag('Украина', 'Ukraine'), ag('Киев', 'Kyiv'),
  ag('Белорус', 'Belarus'), ag('Озарбойҷон', 'Azerbaijan'), ag('Арманистон', 'Armenia'), ag('Гурҷистон', 'Republic of Georgia'),
  ag('Ироқ', 'Iraq'), ag('Сурия', 'Syria'), cs('Миср(?:и|ро)?', 'Egypt'), ag('Арабистони\\s+Саудӣ', 'Saudi Arabia'), ag('Қатар', 'Qatar'),
  ag('Женева', 'Geneva'), ag('Ню\\s+Йорк|Нью-Йорк', 'New York'), ag('Кореяи\\s+Шимолӣ', 'North Korea'),
  ag('Кореяи\\s+Ҷанубӣ|Корея', 'South Korea'), ag('Брюссел', 'Brussels'), ag('Париж', 'Paris'), ag('Берлин', 'Berlin'),
]
const TURKMEN: Rule[] = [
  agi('türkmenistan', 'Turkmenistan'), agi('aşgabat', 'Ashgabat'), cs('Mary(?:da|nyň|ny|dan|a|\\s+welaýat\\p{L}*)?', 'Mary, Turkmenistan'),
  agi('daşoguz', 'Dashoguz'), agi('türkmenabat', 'Türkmenabat'), agi('türkmenbaşy', 'Türkmenbaşy'), agi('balkanabat', 'Balkanabat'),
  cs('(?:Lebap|Ahal|Balkan)\\s+welaýat\\p{L}*', 'Turkmenistan'), agi('russi[ýy]a', 'Russia'), agi('moskwa', 'Moscow'),
  agi('gazagystan', 'Kazakhstan'), agi('özbegistan', 'Uzbekistan'), agi('täjigistan', 'Tajikistan'), agi('gyrgyzystan', 'Kyrgyzstan'),
  agi('owganystan', 'Afghanistan'), agi('eýran', 'Iran'), agi('hytaý', 'China'), ag('ABŞ', 'United States'),
  agi('birleşen\\s+ştatlar', 'United States'), agi('amerika', 'United States'), agi('waşington', 'Washington'), agi('türkiýe', 'Turkey'),
  agi('ukraina', 'Ukraine'), agi('kiýew', 'Kyiv'), agi('azerbaýjan', 'Azerbaijan'), agi('gruziýa', 'Republic of Georgia'),
  agi('ermenistan', 'Armenia'), agi('germaniýa', 'Germany'), agi('fransiýa', 'France'), agi('beýik\\s+britaniýa', 'United Kingdom'),
  agi('ysraýyl', 'Israel'), ag('Gaza', 'Gaza'), agi('hindistan', 'India'), agi('pakistan', 'Pakistan'), agi('ýaponiýa', 'Japan'),
  agi('saud\\s+arabystan', 'Saudi Arabia'), agi('birleşen\\s+arap\\s+emirlik', 'United Arab Emirates'), agi('brýussel', 'Brussels'),
  agi('pekin', 'Beijing'), agi('stambul', 'Istanbul'), agi('belarus', 'Belarus'), agi('siriýa', 'Syria'), agi('yrak', 'Iraq'),
]
const GREENLANDIC: Rule[] = [
  agi('kalaallit\\s+nuna', 'Greenland'), cs('Nuu(?:k|mmi|mmut|mmit|p|mmik|mmiu\\p{L}*)', 'Nuuk'), agi('ilulissa', 'Ilulissat'),
  agi('sisimiu', 'Sisimiut'), agi('qaqort', 'Qaqortoq'), cs('Aasia(?:at|nni|nnut|nnit)', 'Greenland'), agi('maniitsu|maniitsoq', 'Greenland'),
  agi('tasiila', 'Greenland'), agi('upernavi|uummanna|qaanaa|paamiu|nanortali|narsarsua|ittoqqortoormii', 'Greenland'),
  agi('kangerlussua', 'Kangerlussuaq'), agi('danmark', 'Denmark'), agi('københavn', 'Copenhagen'), agi('savalimmiu', 'Faroe Islands'),
  cs('Island\\p{L}*', 'Iceland'), cs('Norg\\p{L}*', 'Norway'), ag('USA', 'United States'), agi('amerika', 'United States'),
  agi('canada|kanata', 'Canada'), agi('rusland', 'Russia'), agi('ukrain', 'Ukraine'), cs('Kina\\p{L}*', 'China'),
  agi('schweiz', 'Switzerland'), agi('tyskland', 'Germany'), agi('frankrig', 'France'), agi('englandi', 'England'),
  agi('bruxelles|brussel', 'Brussels'), agi('washington', 'Washington'),
]
const SAMI: Rule[] = [
  // "Vigo" is Norway's school-application portal ("Vigo-portála"), not Vigo in Spain (Dec 9, from Ávvir's feed)
  mask('Vigo'),
  cs('Giron(?:a|is|ii)?', 'Kiruna'), agi('norg', 'Norway'), agi('ruoŧ', 'Sweden'), agi('suom[ae]|suopm', 'Finland'),
  agi('ruošš', 'Russia'), agi('guovdageai|kárášjo|hámmárfeast|girkonjárg|álttá|áltá', 'Finnmark'), agi('ohcejo|anár|lappi', 'Lapland, Finland'),
  agi('romsa|romssa', 'Tromsø'), agi('čáhcesuol', 'Vadsø'),
  agi('helsse', 'Helsinki'), agi('stockholbm', 'Stockholm'), agi('roavvenjárg', 'Rovaniemi'),
  agi('johkamohk|jiellevár', 'Norrbotten'), agi('finnmárk', 'Finnmark'),
  agi('nordlánd', 'Nordland'), agi('madrid', 'Madrid'), agi('mexico', 'Mexico'), agi('amerihká', 'United States'),
  ag('USA', 'United States'), agi('kiinn', 'China'), agi('duiska', 'Germany'), agi('frankriik', 'France'),
  agi('eŋgland', 'England'), agi('ukrain', 'Ukraine'), agi('islánd', 'Iceland'), agi('dánmárk', 'Denmark'),
  cs('Espánj(?:a|as|ii)', 'Spain'), agi('brüssel', 'Brussels'),
]
const OCCITAN: Rule[] = towns([
  ['Tolosa', 'Toulouse'], ['Marselha', 'Marseille'], ['Montpelhièr', 'Montpellier'], ['Niça', 'Nice, France'], ['Bordèu', 'Bordeaux'],
  ['Lemòtges', 'Limoges'], ['Avinhon', 'Avignon'], ['Nimes|Nîmes', 'Nîmes'], ['Carcassona|Rodés|Montalban|Pau|Bajona', 'France'], ['Tarba', 'Tarbes'],
  ['Provença|Lengadòc|Auvèrnhe|Lemosin|Gasconha|Occitània|Occitania', 'France'], ["Val\\s+d['’]Aran|Aran", 'Catalonia, Spain'], ['Catalonha', 'Catalonia, Spain'],
  ['França', 'France'], ['Espanha', 'Spain'], ['Itàlia', 'Italy'], ['Alemanha', 'Germany'], ['Anglatèrra', 'England'],
  ['Reialme\\s+Unit', 'United Kingdom'], ['Rússia', 'Russia'], ['Ucraïna', 'Ukraine'], ['Estats\\s+Units', 'United States'],
  ['París', 'Paris'], ['Brussèlas', 'Brussels'], ['Lion', 'Lyon'], ['Grenòble', 'Grenoble'], ['Tolon', 'Toulon'],
  ['Perpinyà|Perpinhan', 'Perpignan'],
  ['Andòrra', 'Andorra'], ['Bretanha', 'Rennes'], ['Còrsega|Corsega', 'Corsica'], ['País\\s+Basc', 'Basque Country, Spain'],
  ['Galícia', 'Galicia, Spain'], ['Polonha', 'Poland'], ['Grècia', 'Greece'], ['Turquia', 'Turkey'], ['Japon', 'Japan'],
  ['Israèl', 'Israel'], ['Genèva', 'Geneva'], ['Mónegue', 'Monaco'], ['Nòva\\s+Galas\\s+del\\s+Sud', 'New South Wales'],
  ['Austràlia', 'Australia'],
])
/** Zulu and Xhosa: a lowercase prefix glued to a capitalized name ("eThekwini", "yaseGoli", "kwi-ANC") comes off first */
export function nguniPlain(text: string): string {
  return text.replace(/(?<![\p{L}\p{N}])(?:[eiou]|ka|ku|kwa|kwi|kwe|se|ye|we|ne|na|nge|ngo|nga|lo|le|la|lase|yase|wase|kwase|zase|base|sase|kuse)-?(?=\p{Lu})/gu, '')
}
const ZULU: Rule[] = [
  cs('Thekwini|Theku', 'Durban'), cs('Goli|Jozi', 'Johannesburg'), cs('Mzansi', 'South Africa'), r('Ningizimu\\s+Afrika', 'South Africa'),
  cs('KwaZulu(?:-Natal)?|Zulu-Natal|KZN', 'KwaZulu-Natal'), cs('Mgungundlovu', 'Pietermaritzburg'), cs('Mlazi|Mashu|Nanda|Phinetown', 'Durban'),
  cs('Dukuza', 'KwaZulu-Natal'), cs('Pitoli', 'Pretoria'), cs('Kapa', 'Cape Town'), cs('Melika', 'United States'),
  cs('Ngilandi', 'England'), cs('Brithani|Bhrithani', 'United Kingdom'), cs('Rashiya|Rasiya', 'Russia'), cs('Shayina', 'China'),
  cs('Freyistata', 'Free State, South Africa'), cs('Sowetho', 'Soweto'),
]
const XHOSA: Rule[] = [
  // "eSt George's Park" is the cricket ground in Gqeberha, not the town of George (Dec 9, from Isolezwe lesiXhosa)
  cs("St\\.?\\s+George['’]?s\\s+Park", 'Gqeberha'),
  cs('Mzantsi(?:\\s+Afrika)?', 'South Africa'), cs('Monti', 'Eastern Cape, South Africa'), cs('Kapa', 'Cape Town'),
  cs('Rhawuti(?:ni)?', 'Johannesburg'), cs('Bhayi', 'Gqeberha'), cs('Qonce|Ngcobo|Butterworth|Gcuwa', 'Eastern Cape, South Africa'),
  cs('Mpuma\\s+Koloni', 'Eastern Cape, South Africa'), cs('Ntshona\\s+Koloni', 'Western Cape, South Africa'),
  cs('Mantla\\s+Koloni', 'Northern Cape, South Africa'),
  cs('Goli', 'Johannesburg'), cs('Thekwini', 'Durban'), cs('Pitoli', 'Pretoria'), cs('Melika', 'United States'),
  cs('Ngilane|Ngilani', 'England'), cs('Rashiya', 'Russia'), cs('Tshayina', 'China'),
]
const AFRIKAANS: Rule[] = [
  // Heidelberg in South Africa's news is Gauteng's (Dec 9, from Maroela Media)
  cs('Heidelberg', 'Gauteng'),
  agi('suid-afrika', 'South Africa'), agi('kaapstad', 'Cape Town'), agi('wes-kaap', 'Western Cape, South Africa'), agi('oos-kaap|oos-londen', 'Eastern Cape, South Africa'),
  agi('noord-kaap', 'Northern Cape, South Africa'), agi('vrystaat', 'Free State, South Africa'), cs('Noordwes', 'North West, South Africa'),
  cs('Nelson\\s+Mandelabaai|Gqeberha', 'Gqeberha'), cs('Potch', 'Potchefstroom'), cs('Jhb', 'Johannesburg'),
  agi('rusland', 'Russia'), agi('oekraïne', 'Ukraine'), cs('VSA|(?<!Suid-|Noord-|Latyns-|Sentraal-)Amerika', 'United States'), agi('(?:groot-)?brittanje', 'United Kingdom'),
  agi('engeland', 'England'), agi('duitsland', 'Germany'), agi('frankryk', 'France'), agi('nederland', 'Netherlands'),
  agi('belgië', 'Belgium'), agi('sjina', 'China'), agi('indië', 'India'), cs('Gasa', 'Gaza'), agi('namibië', 'Namibia'),
  agi('mosambiek', 'Mozambique'), agi('australië', 'Australia'), agi('nieu-seeland', 'New Zealand'), agi('kanada', 'Canada'),
  agi('brasilië', 'Brazil'), agi('argentinië', 'Argentina'), agi('egipte', 'Egypt'), agi('nigerië', 'Nigeria'), agi('ethiopië', 'Ethiopia'),
  cs('Brussel', 'Brussels'), cs('Londen', 'London'), cs('Berlyn', 'Berlin'), cs('Moskou', 'Moscow'), cs('Kiëf', 'Kyiv'),
  r('wit\\s+huis', 'White House'), agi('switserland', 'Switzerland'), agi('oostenryk', 'Austria'), agi('spanje', 'Spain'),
  agi('italië', 'Italy'), agi('griekeland', 'Greece'), agi('turkye', 'Turkey'), agi('sirië', 'Syria'), agi('libanon', 'Lebanon'),
  agi('saoedi-arabië', 'Saudi Arabia'), agi('suid-korea', 'South Korea'), agi('noord-korea', 'North Korea'),
]
const GAELIC: Rule[] = [
  r('(?:na\\s+)?h-?alba', 'Scotland'), r('g?h?laschu', 'Glasgow'), r('dh?ùn\\s+[èe]ideann', 'Edinburgh'), r('obar\\s+dh?eathain', 'Aberdeen'),
  r('inbhir\\s+nis', 'Inverness'), r('steòrnabhagh|steornabhagh', 'Outer Hebrides'), r('dh?ùn\\s+dè', 'Dundee'), r('sh?ruighlea', 'Stirling'),
  r('(?:an\\s+t-)?eilean\\s+sgitheanach', 'Scottish Highlands'), r('na\\s+h-eileanan\\s+(?:siar|an\\s+iar)|eileanan\\s+siar', 'Outer Hebrides'),
  r('leòdhas|leodhas|(?:na\\s+)?hearadh|uibhist|barraigh', 'Outer Hebrides'),
  r('(?:a[n’\']?\\s+)?gh?àidhealtachd', 'Scottish Highlands'), r('arcaibh', 'Orkney'), r('sealtainn', 'Shetland Islands'),
  r('sh?asainn', 'England'), r('lh?unnainn', 'London'), r('(?:an\\s+)?rìoghachd\\s+aonaichte', 'United Kingdom'),
  r('bh?reatainn(?:\\s+mh?òr)?', 'United Kingdom'), r('[èe]irinn\\s+a\\s+tuath', 'Northern Ireland'), r('h-?[èe]irinn', 'Ireland'),
  r("(?:a'\\s+)?ch?uimrigh", 'Wales'), r('(?:na\\s+)?stàitean\\s+aonaichte', 'United States'), r('ameireagaidh', 'United States'),
  r('(?:an\\s+)?fh?raing', 'France'), r("(?:a'\\s+)?gh?earmailt", 'Germany'), r('(?:an\\s+)?ruis', 'Russia'),
  r('(?:an\\s+)?ugràin|úcráin', 'Ukraine'), r('sìona', 'China'), r('iapan|seapan', 'Japan'), r('iosrael', 'Israel'),
  r('gh?àsa', 'Gaza'), r('(?:an\\s+)?spàinn', 'Spain'), r('(?:an\\s+)?eadailt', 'Italy'), r('nirribhidh', 'Norway'),
  r('danmhairg', 'Denmark'), r('astràilia', 'Australia'), r('bh?ruiseal', 'Brussels'), r('ph?àras', 'Paris'), r('mh?osgo', 'Moscow'),
  r('(?:an\\s+)?taigh\\s+gh?eal', 'White House'),
]
const DHIVEHI: Rule[] = [
  ag('ދިވެހިރާއްޖ|ރާއްޖ', 'Maldives'), ag('ހުޅުމާލެ|ހުޅުމާލޭ|ވިލިމާލެ|ވިލިމާލޭ|މާލެ|މާލޭ', 'Malé, Maldives'),
  ag('އައްޑޫ|ފުވައްމުލ|ކުޅުދުއްފުށި|ތިނަދޫ', 'Maldives'), ag('އިންޑިއާ', 'India'), ag('ސްރީލަންކާ|ލަންކާ', 'Sri Lanka'),
  ag('ކޮޅަނބ', 'Colombo'), ag('ޗައިނާ', 'China'), ag('އެމެރިކާ', 'United States'), ag('އިސްރާއީލ', 'Israel'),
  ag('ފަލަސްތީނ', 'Palestine'), ag('ޣައްޒާ|ގާޒާ|ގައްޒާ', 'Gaza'), ag('ރަޝިއާ', 'Russia'), ag('ޔުކްރެއިނ', 'Ukraine'),
  ag('ޖަޕާނ', 'Japan'), ag('ސައުދީ', 'Saudi Arabia'), ag('ތުރުކީ|ތުރުކިއ', 'Turkey'), ag('ބަންގްލަދޭޝ', 'Bangladesh'),
  ag('ޕާކިސްތާނ', 'Pakistan'), ag('އީރާނ|އިރާނ', 'Iran'), ag('ބްރިޓަނ|ޔޫކޭ', 'United Kingdom'), ag('ފްރާންސ', 'France'),
  ag('ޖަރުމަނ', 'Germany'), ag('މެލޭޝިއާ|މަލޭޝިއާ', 'Malaysia'), ag('ސިންގަޕޫރ', 'Singapore'), ag('ތައިލެންޑ|ތައިލަންޑ', 'Thailand'),
  ag('އޮސްޓްރޭލިއާ', 'Australia'), ag('ޤަޠަރ|ގަތަރ', 'Qatar'), ag('ދުބާއީ|ދުބައި', 'Dubai'), ag('އެމިރޭޓްސ', 'United Arab Emirates'),
  ag('މިޞްރ|މިސްރ', 'Egypt'), ag('ނޭޕާލ', 'Nepal'), ag('އިންޑޮނޭޝިއާ', 'Indonesia'), ag('އަފްގާނިސްތާނ', 'Afghanistan'),
  ag('ދިއްލީ|ދިއްލި', 'New Delhi'), ag('ލަންޑަނ', 'London'),
]

export const LOCAL_NAMES: Record<string, Rule[]> = {
  ja: JAPANESE, zh: CHINESE, th: THAI,
  hi: HINDI,
  de: GERMAN, it: ITALIAN, ca: CATALAN, da: DANISH, kl: GREENLANDIC, nl: DUTCH, ro: ROMANIAN, sl: SLOVENE,
  sr: MONTENEGRIN, cnr: MONTENEGRIN, sq: ALBANIAN, ms: MALAY, es: SPANISH, pt: PORTUGUESE, lt: LITHUANIAN,
  ar: ARABIC, ru: RUSSIAN, mn: MONGOLIAN, fr: FRENCH,
  tr: TURKISH, pl: POLISH, hu: HUNGARIAN, cs: CZECH, id: INDONESIAN, uk: UKRAINIAN,
  el: GREEK, ko: KOREAN, ur: URDU, fa: PERSIAN, vi: VIETNAMESE, sw: SWAHILI, mg: MALAGASY, bn: BENGALI, he: HEBREW, sk: SLOVAK, et: ESTONIAN, lv: LATVIAN,
  bg: BULGARIAN, mk: MACEDONIAN, no: NORWEGIAN, nb: NORWEGIAN, fi: FINNISH, is: ICELANDIC, hr: MONTENEGRIN, ka: GEORGIAN, so: SOMALI,
  ta: TAMIL, te: TELUGU, kn: KANNADA, ml: MALAYALAM, mr: MARATHI, gu: GUJARATI, or: ODIA, as: ASSAMESE, sd: SINDHI, am: AMHARIC,
  pa: PUNJABI, si: SINHALA, my: BURMESE, tl: FILIPINO, fil: FILIPINO,
  ne: NEPALI, hy: ARMENIAN, bs: BOSNIAN, uz: UZBEK, kk: KAZAKH, sv: SWEDISH, az: AZERBAIJANI,
  ha: HAUSA,
  ps: PASHTO, km: KHMER, ku: KURDISH, yo: YORUBA,
  ig: IGBO, ff: FULFULDE, lo: LAO, bo: TIBETAN,
  om: OROMO, ti: TIGRINYA, aa: AFAR,
  eu: BASQUE, gl: GALICIAN, cy: WELSH, ga: IRISH, mt: MALTESE, be: BELARUSIAN, rw: KINYARWANDA, fo: FAROESE,
  zu: ZULU, ky: KYRGYZ, tg: TAJIK, tt: TATAR, dv: DHIVEHI, se: SAMI, ba: BASHKIR, oc: OCCITAN, tk: TURKMEN, ce: CHECHEN,
  af: AFRIKAANS, xh: XHOSA, gd: GAELIC,
}

/** The text with its language's place names in English and its look-alike words blanked out, for finding its place */
/**
 * Two papers' old typewriter spellings, as Tamil writes them now: Dinamani's ா் for ர் ("திருப்பூா்", Tiruppur) and Dinamalar's
 * ுா for ூ ("கடலுார்", Cuddalore). Neither pair is Tamil spelling otherwise
 */
const tamilPlain = (text: string) => text.replace(/ா்/g, 'ர்').replace(/ுா/g, 'ூ')

export function withLocalNames(text: string, language: string | null | undefined): string {
  let lang = language ? language.toLowerCase().split('-')[0]! : ''
  // A Korean outlet's Japanese pages (chosun.com's "韓国軍「愛妓峰ツリー…」") come with the feed's language, ko: kana in
  // the text means Japanese, so its names are read as Japanese (Dec 24, 2026)
  if (lang === 'ko' && /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text) && !/\p{Script=Hangul}/u.test(text)) lang = 'ja'
  const rules = lang ? LOCAL_NAMES[lang] : undefined
  if (!rules || !text) return text
  // soft hyphens inside words ("Guovda\u00ADgeainnus", Ávvir's) hide a name; they are invisible, so they go first
  const plain = text.replace(/\u00AD/g, '')
  let out = rules === ARABIC ? arabicPlain(plain)
    : rules === URDU || rules === PERSIAN ? urduPersianPlain(plain)
      : rules === GREEK ? greekPlain(plain) : rules === YORUBA || rules === IGBO ? yorubaPlain(plain)
        : rules === ZULU || rules === XHOSA ? nguniPlain(plain) : rules === HINDI ? hindiPlaces(plain)
          : rules === BENGALI ? plain.normalize('NFC') : rules === TAMIL ? tamilPlain(plain) : plain
  for (const [pattern, as] of rules) out = out.replace(pattern, as)
  return out
}
