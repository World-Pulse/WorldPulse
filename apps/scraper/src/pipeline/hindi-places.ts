/**
 * India's states, districts and larger towns as Hindi writes them (Dec 16, 2026; Devon, 7:45 AM: "Yes", to adding "the Hindi
 * names of India's states and larger towns ... so those stories land on the map"). On Dec 14 and 15 two in three Hindi
 * stories had no country (9,158 of 13,438 on Dec 15): local-names.ts knew twelve Indian cities and no state, and the name
 * table (world-names.ts) only cities of 300,000 people, when nothing else in a story named a place.
 *
 * hindiPlaces() writes the names in English before local-names.ts's own Hindi rules run, for finding a story's place only:
 * the story keeps its words. A town the gazetteer knows goes by its name there ("Gorakhpur"); one it doesn't gets an entry
 * of its own with its state ("Gonda, Uttar Pradesh"), so a short name that is a word or a place elsewhere ("Una", "Sagar",
 * "Rewa") is never read alone in another language's text (geo.ts adds HINDI_TOWNS to the gazetteer).
 *
 * One spelling for all the ways a name is written (hindiPlain): without the dot under a letter ("छत्तीसगढ़"), with the same
 * sign for a nasal however it is written ("चण्डीगढ़", "चंडीगढ़"; "राँची", "रांची"; "मुम्बई", "मुंबई").
 *
 * Names that are also everyday words are read only where the words around them say the town is meant (BESIDE_A_PLACE_WORD and
 * RULES below): "गया" (went), "सागर" (sea, and a first name), "मंडी" (a market), "बस्ती" (a settlement), "कोटा" (a quota),
 * "धार" (a blade's edge), "गुना" (times: "तीन गुना"), "सीधी" (straight), "पाली" (a shift), "दुर्ग" (a fort), "पन्ना" (a page),
 * "आरा" (a saw, and a name), "सूरत" (a face: "किसी भी सूरत में"), "संभल" ("संभल कर", carefully), "डोडा" (poppy husk).
 * Left out: "बाढ़" (a flood), "कल्याण" (welfare), "आनंद" (joy), "दमन" (repression), "गिर" (fall), "खेड़ा" (a hamlet), "नर्मदा" (the
 * river), "द्वारका" (Gujarat's, and a part of Delhi), "कश्मीर" alone (either side of the line; English leaves it out too).
 * A name two states share is read by the state the story names, else as India: Hamirpur, Balrampur, Pratapgarh, Aurangabad.
 *
 * Positions are from Wikidata (CC0), checked against the towns the gazetteer already knew.
 *
 * @module pipeline/hindi-places
 */

/** The states and territories, by the gazetteer's names */
const STATES: ReadonlyArray<readonly [name: string, hindi: string]> = [
  ['Uttar Pradesh', 'उत्तर प्रदेश, उत्तरप्रदेश, यूपी, उप्र'], ['Bihar', 'बिहार, चंपारण'], ['Jharkhand', 'झारखंड'],
  ['Madhya Pradesh', 'मध्य प्रदेश, मध्यप्रदेश, एमपी, मप्र'], ['Rajasthan', 'राजस्थान'], ['Haryana', 'हरियाणा'],
  ['Punjab, India', 'पंजाब'], ['Himachal Pradesh', 'हिमाचल प्रदेश, हिमाचल'], ['Uttarakhand', 'उत्तराखंड, उत्तरांचल'],
  ['Chhattisgarh', 'छत्तीसगढ, छग'], ['Gujarat', 'गुजरात'], ['Maharashtra', 'महाराष्ट्र'],
  ['West Bengal', 'पश्चिम बंगाल, पश्चिमी बंगाल, बंगाल'], ['Odisha', 'ओडिशा, उडीसा'], ['Karnataka', 'कर्नाटक'],
  ['Tamil Nadu', 'तमिलनाडु, तमिल नाडु'], ['Kerala', 'केरल'], ['Telangana', 'तेलंगाना'],
  ['Andhra Pradesh', 'आंध्र प्रदेश, आंध्रप्रदेश, आंध्र'], ['Assam', 'असम'], ['Manipur', 'मणिपुर'], ['Meghalaya', 'मेघालय'],
  ['Mizoram', 'मिजोरम'], ['Nagaland', 'नागालैंड, नगालैंड'], ['Tripura', 'त्रिपुरा'], ['Sikkim', 'सिक्किम'],
  ['Arunachal Pradesh', 'अरुणाचल प्रदेश, अरुणाचल'], ['Goa, India', 'गोवा'],
  ['Jammu and Kashmir', 'जम्मू-कश्मीर, जम्मू कश्मीर, जम्मू और कश्मीर, जम्मू एवं कश्मीर, जम्मू व कश्मीर'], ['Ladakh', 'लद्दाख'],
  ['Puducherry', 'पुडुचेरी, पुदुचेरी, पांडिचेरी, पॉन्डिचेरी, पॉंडिचेरी'],
  ['Andaman and Nicobar Islands', 'अंडमान और निकोबार, अंडमान एवं निकोबार, अंडमान-निकोबार, अंडमान निकोबार, अंडमान'],
  ['Lakshadweep', 'लक्षद्वीप'], ['Chandigarh', 'चंडीगढ'], ['New Delhi', 'नई दिल्ली, दिल्ली'],
]

/**
 * The towns, state by state: the English name, the Hindi ones (in hindiPlain's spelling) and, for a town the gazetteer
 * doesn't know by that name, where it is. A town with no Hindi name (West Bengal's last 22, Dec 18, 2026) is here for the
 * Bengali names local-names.ts writes ("Bolpur, West Bengal") and the Bengali papers' web addresses only.
 */
const TOWNS: ReadonlyArray<readonly [state: string, towns: string]> = [
  ['Uttar Pradesh', `
    Agra|आगरा
    Aligarh|अलीगढ
    Ambedkar Nagar|अंबेडकर नगर, अंबेडकरनगर, आंबेडकर नगर, आंबेडकरनगर|26.43, 82.54
    Amethi|अमेठी|26.169, 81.799
    Amroha|अमरोहा|28.904, 78.468
    Auraiya|औरैया|26.463, 79.512
    Ayodhya|अयोध्या, फैजाबाद
    Azamgarh|आजमगढ|26.06, 83.19
    Baghpat|बागपत|28.95, 77.22
    Bahraich|बहराइच
    Ballia|बलिया|25.762, 84.152
    Balrampur|बलरामपुर|27.43, 82.186
    Banda|बांदा|25.483, 80.333
    Barabanki|बाराबंकी|26.92, 81.2
    Bareilly|बरेली
    Basti|बस्ती|26.794, 82.733
    Bhadohi|भदोही, संत रविदास नगर|25.42, 82.57
    Bijnor|बिजनौर|29.37, 78.13
    Budaun|बदायूं
    Bulandshahr|बुलंदशहर
    Chandauli|चंदौली|25.257, 83.268
    Chitrakoot|चित्रकूट|25.214, 80.915
    Deoria|देवरिया|26.502, 83.779
    Etah|एटा|27.63, 78.67
    Etawah|इटावा
    Farrukhabad|फर्रुखाबाद, फर्रूखाबाद|27.391, 79.579
    Fatehpur|फतेहपुर|25.93, 80.8
    Firozabad|फिरोजाबाद
    Noida|नोएडा, गौतमबुद्धनगर, गौतमबुद्ध नगर, गौतम बुद्ध नगर, गौतम बुद्धनगर
    Greater Noida|ग्रेटर नोएडा|28.496, 77.536
    Ghaziabad|गाजियाबाद
    Ghazipur|गाजीपुर|25.583, 83.567
    Gonda|गोंडा|27.134, 81.954
    Gorakhpur|गोरखपुर
    Hamirpur|हमीरपुर|25.95, 80.15
    Hapur|हापुड|28.73, 77.775
    Hardoi|हरदोई|27.395, 80.128
    Hathras|हाथरस
    Jalaun|जालौन|26.145, 79.336
    Orai|उरई|25.98, 79.47
    Jaunpur|जौनपुर|25.754, 82.687
    Jhansi|झांसी
    Kannauj|कन्नौज|27.031, 79.922
    Kanpur|कानपुर, कानपुर देहात
    Kasganj|कासगंज|27.808, 78.646
    Kaushambi|कौशांबी|25.531, 81.378
    Kushinagar|कुशीनगर|26.74, 83.889
    Lakhimpur Kheri|लखीमपुर खीरी, लखीमपुर-खीरी, लखीमपुर|27.95, 80.77
    Lalitpur|ललितपुर|24.69, 78.419
    Lucknow|लखनऊ
    Maharajganj|महाराजगंज, महराजगंज|27.145, 83.558
    Mahoba|महोबा|25.28, 79.873
    Mainpuri|मैनपुरी|27.23, 79.02
    Mathura|मथुरा|27.492, 77.674
    Vrindavan|वृंदावन|27.573, 77.693
    Mau|मऊ|25.942, 83.561
    Meerut|मेरठ
    Mirzapur|मिर्जापुर|25.146, 82.569
    Moradabad|मुरादाबाद
    Muzaffarnagar|मुजफ्फरनगर, मुजफ्फर नगर
    Pilibhit|पीलीभीत
    Pratapgarh|प्रतापगढ|25.897, 81.945
    Prayagraj|प्रयागराज, इलाहाबाद
    Rae Bareli|रायबरेली|26.231, 81.233
    Rampur|रामपुर
    Saharanpur|सहारनपुर
    Sambhal|संभल|28.585, 78.571
    Sant Kabir Nagar|संत कबीर नगर, संतकबीरनगर, संतकबीर नगर, संत कबीरनगर|26.78, 83.06
    Shahjahanpur|शाहजहांपुर
    Shamli|शामली|29.45, 77.32
    Shravasti|श्रावस्ती|27.517, 82.051
    Siddharthnagar|सिद्धार्थनगर, सिद्धार्थ नगर|27.3, 83.094
    Sitapur|सीतापुर
    Sonbhadra|सोनभद्र|24.69, 83.065
    Sultanpur|सुल्तानपुर, सुलतानपुर|26.262, 82.072
    Unnao|उन्नाव|26.55, 80.48
    Varanasi|वाराणसी, बनारस, काशी
    Mughalsarai|मुगलसराय, पंडित दीनदयाल उपाध्याय नगर|25.282, 83.12
    Chandausi|चंदौसी|28.45, 78.77
    Modinagar|मोदीनगर|28.911, 77.635
    Khurja|खुर्जा|28.25, 77.85`],
  ['Bihar', `
    Araria|अररिया|26.135, 87.465
    Arwal|अरवल|25.25, 84.68
    Banka|बांका|24.88, 86.92
    Begusarai|बेगूसराय|25.42, 86.13
    Bhagalpur|भागलपुर
    Bhojpur|भोजपुर|25.563, 84.671
    Arrah|आरा|25.563, 84.671
    Buxar|बक्सर|25.561, 83.981
    Darbhanga|दरभंगा|26.157, 85.9
    East Champaran|पूर्वी चंपारण|26.583, 84.833
    West Champaran|पश्चिम चंपारण, पश्चिमी चंपारण|26.8, 84.5
    Motihari|मोतिहारी|26.65, 84.917
    Bettiah|बेतिया|26.802, 84.499
    Gaya|गयाजी, गया जी, गया|24.75, 85.017
    Bodh Gaya|बोधगया, बोध गया|24.695, 84.993
    Gopalganj|गोपालगंज|26.47, 84.43
    Jamui|जमुई|24.92, 86.22
    Jehanabad|जहानाबाद|25.214, 84.987
    Kaimur|कैमूर, भभुआ|25.041, 83.612
    Katihar|कटिहार|25.538, 87.57
    Khagaria|खगडिया|25.5, 86.48
    Kishanganj|किशनगंज|26.079, 87.937
    Lakhisarai|लखीसराय|25.171, 86.103
    Madhepura|मधेपुरा|25.914, 86.783
    Madhubani|मधुबनी|26.365, 86.073
    Munger|मुंगेर, हवेली खडगपुर|25.381, 86.465
    Muzaffarpur|मुजफ्फरपुर
    Nalanda|नालंदा|25.136, 85.443
    Bihar Sharif|बिहारशरीफ, बिहार शरीफ|25.2, 85.52
    Nawada|नवादा|24.88, 85.53
    Patna|पटना
    Purnia|पूर्णिया, पूर्णियां
    Rohtas|रोहतास|24.628, 83.92
    Sasaram|सासाराम|24.95, 84.03
    Saharsa|सहरसा|25.88, 86.6
    Samastipur|समस्तीपुर|25.85, 85.767
    Saran|सारण|25.917, 84.75
    Chapra|छपरा|25.781, 84.754
    Sheikhpura|शेखपुरा|25.14, 85.841
    Sheohar|शिवहर|26.514, 85.293
    Sitamarhi|सीतामढी|26.6, 85.48
    Siwan|सिवान, सीवान|26.22, 84.36
    Supaul|सुपौल|25.93, 86.25
    Vaishali|वैशाली|25.987, 85.126
    Hajipur|हाजीपुर|25.707, 85.221
    Bagaha|बगहा|27.125, 84.065
    Raxaul|रक्सौल|26.983, 84.85
    Rajgir|राजगीर|25.03, 85.42
    Mokama|मोकामा|25.39, 85.919
    Forbesganj|फारबिसगंज, फॉरबिसगंज|26.3, 87.25
    Danapur|दानापुर|25.633, 85.05
    Barauni|बरौनी|25.475, 85.968`],
  ['Jharkhand', `
    Bokaro|बोकारो|23.669, 86.151
    Chatra|चतरा|24.204, 84.877
    Deoghar|देवघर|24.48, 86.7
    Dhanbad|धनबाद
    Dumka|दुमका|24.27, 87.25
    Garhwa|गढवा|24.18, 83.82
    Giridih|गिरिडीह|24.181, 86.311
    Godda|गोड्डा|24.83, 87.22
    Gumla|गुमला|23.044, 84.542
    Hazaribagh|हजारीबाग|23.98, 85.35
    Jamtara|जामताडा|23.95, 86.8
    Khunti|खूंटी|23.014, 85.272
    Koderma|कोडरमा|24.444, 85.551
    Latehar|लातेहार|23.75, 84.5
    Lohardaga|लोहरदगा|23.43, 84.68
    Pakur|पाकुड|24.63, 87.85
    Palamu|पलामू|24.03, 84.07
    Medininagar|मेदिनीनगर, मेदिनी नगर, डालटनगंज|24.033, 84.067
    Ramgarh|रामगढ|23.631, 85.561
    Ranchi|रांची
    Sahibganj|साहिबगंज, साहेबगंज|25.242, 87.63
    Seraikela|सरायकेला, सरायकेला-खरसावां, सरायकेला खरसावां|22.7, 85.931
    Simdega|सिमडेगा|22.62, 84.52
    Chaibasa|चाईबासा, पश्चिमी सिंहभूम, पश्चिम सिंहभूम|22.57, 85.82
    Jamshedpur|जमशेदपुर, टाटानगर, पूर्वी सिंहभूम
    Ghatshila|घाटशिला|22.586, 86.48
    Jharia|झरिया|23.752, 86.42`],
  ['Madhya Pradesh', `
    Agar Malwa|आगर मालवा, आगर-मालवा|23.715, 76.013
    Alirajpur|आलीराजपुर, अलीराजपुर|22.305, 74.353
    Anuppur|अनूपपुर|23.1, 81.68
    Ashoknagar|अशोकनगर, अशोक नगर|24.34, 77.43
    Balaghat|बालाघाट|21.8, 80.18
    Barwani|बडवानी|22.03, 74.9
    Betul|बैतूल|21.92, 77.9
    Bhind|भिंड|26.562, 78.791
    Bhopal|भोपाल
    Burhanpur|बुरहानपुर
    Chhatarpur|छतरपुर|24.918, 79.589
    Chhindwara|छिंदवाडा|22.06, 78.948
    Damoh|दमोह|23.84, 79.45
    Datia|दतिया|25.67, 78.47
    Dewas|देवास|22.967, 76.067
    Dhar|धार|22.599, 75.303
    Dindori|डिंडौरी, डिंडोरी|22.941, 81.08
    Guna|गुना|24.65, 77.317
    Gwalior|ग्वालियर
    Harda|हरदा|22.33, 77.1
    Narmadapuram|नर्मदापुरम, होशंगाबाद|22.75, 77.72
    Indore|इंदौर
    Jabalpur|जबलपुर
    Jhabua|झाबुआ|22.77, 74.6
    Katni|कटनी|23.837, 80.394
    Khandwa|खंडवा|21.83, 76.33
    Khargone|खरगोन|21.828, 75.619
    Mandla|मंडला|22.6, 80.38
    Mandsaur|मंदसौर|24.03, 75.08
    Morena|मुरैना|26.5, 78.0
    Narsinghpur|नरसिंहपुर|22.95, 79.2
    Neemuch|नीमच|24.45, 74.87
    Niwari|निवाडी|25.312, 78.668
    Panna|पन्ना|24.72, 80.2
    Raisen|रायसेन|23.33, 77.8
    Rajgarh|राजगढ|24.008, 76.733
    Ratlam|रतलाम
    Rewa|रीवा|24.517, 81.283
    Sagar|सागर|23.839, 78.738
    Satna|सतना|24.598, 80.828
    Sehore|सीहोर|23.2, 77.08
    Seoni|सिवनी|22.08, 79.53
    Shahdol|शहडोल|23.28, 81.35
    Shajapur|शाजापुर|23.43, 76.27
    Sheopur|श्योपुर|25.67, 76.7
    Shivpuri|शिवपुरी|25.433, 77.65
    Sidhi|सीधी|24.42, 81.88
    Singrauli|सिंगरौली|24.11, 82.39
    Tikamgarh|टीकमगढ|24.651, 78.981
    Ujjain|उज्जैन
    Umaria|उमरिया|23.524, 80.837
    Vidisha|विदिशा|23.524, 77.806
    Mauganj|मऊगंज|24.68, 81.88
    Maihar|मैहर|24.27, 80.75
    Pandhurna|पांढुर्णा, पांढुर्ना|21.6, 78.52
    Khajuraho|खजुराहो|24.853, 79.925
    Omkareshwar|ओंकारेश्वर|22.246, 76.151
    Itarsi|इटारसी|22.62, 77.75
    Pithampur|पीथमपुर|22.62, 75.693
    Mhow|महू|22.552, 75.757
    Orchha|ओरछा|25.35, 78.64`],
  ['Rajasthan', `
    Ajmer|अजमेर
    Alwar|अलवर
    Banswara|बांसवाडा|23.541, 74.442
    Baran|बारां|25.1, 76.517
    Barmer|बाडमेर|25.744, 71.397
    Bharatpur|भरतपुर|27.217, 77.49
    Bhilwara|भीलवाडा
    Bikaner|बीकानेर
    Bundi|बूंदी|25.438, 75.637
    Chittorgarh|चित्तौडगढ, चित्तौड|24.889, 74.624
    Churu|चूरू|28.3, 74.95
    Dausa|दौसा|26.89, 76.336
    Dholpur|धौलपुर|26.7, 77.9
    Dungarpur|डूंगरपुर|23.843, 73.714
    Hanumangarh|हनुमानगढ|29.583, 74.317
    Jaipur|जयपुर
    Jaisalmer|जैसलमेर|26.917, 70.917
    Jalore|जालोर, जालौर|25.347, 72.618
    Jhalawar|झालावाड|24.6, 76.15
    Jhunjhunu|झुंझुनूं, झुंझुनू, झुंझुनु|28.126, 75.398
    Jodhpur|जोधपुर
    Karauli|करौली|26.5, 77.0
    Kota|कोटा|25.18, 75.83
    Nagaur|नागौर|27.2, 73.733
    Pali|पाली|25.773, 73.323
    Rajsamand|राजसमंद|25.059, 73.889
    Sawai Madhopur|सवाई माधोपुर, सवाईमाधोपुर|26.021, 76.354
    Sikar|सीकर
    Sirohi|सिरोही|24.883, 72.867
    Sri Ganganagar|श्रीगंगानगर, श्री गंगानगर, गंगानगर|29.92, 73.875
    Tonk|टोंक
    Udaipur|उदयपुर
    Beawar|ब्यावर|26.101, 74.32
    Balotra|बालोतरा|25.83, 72.23
    Deeg|डीग|27.476, 77.328
    Phalodi|फलोदी, फलौदी|27.131, 72.364
    Khairthal|खैरथल|27.835, 76.639
    Kotputli|कोटपूतली|27.717, 76.2
    Behror|बहरोड|27.888, 76.286
    Salumbar|सलूंबर|24.13, 74.05
    Didwana|डीडवाना|27.4, 74.57
    Kuchaman|कुचामन|27.152, 74.858
    Kishangarh|किशनगढ|26.574, 74.867
    Pushkar|पुष्कर|26.49, 74.554
    Mount Abu|माउंट आबू|24.593, 72.716
    Nathdwara|नाथद्वारा|24.929, 73.819
    Bhiwadi|भिवाडी|28.21, 76.87
    Pokhran|पोकरण|26.919, 71.921`],
  ['Haryana', `
    Ambala|अंबाला
    Bhiwani|भिवानी
    Charkhi Dadri|चरखी दादरी|28.59, 76.27
    Faridabad|फरीदाबाद
    Fatehabad|फतेहाबाद|29.512, 75.455
    Gurugram|गुरुग्राम, गुडगांव
    Hisar|हिसार|29.149, 75.737
    Jhajjar|झज्जर|28.606, 76.656
    Jind|जींद|29.316, 76.314
    Kaithal|कैथल|29.802, 76.397
    Karnal|करनाल
    Kurukshetra|कुरुक्षेत्र|29.971, 76.85
    Mahendragarh|महेंद्रगढ|28.28, 76.15
    Narnaul|नारनौल|28.044, 76.108
    Nuh|नूंह, नूह, मेवात|28.103, 77.001
    Tohana|टोहाना|29.7, 75.9
    Palwal|पलवल|28.143, 77.327
    Panchkula|पंचकूला, पंचकुला|30.694, 76.85
    Panipat|पानीपत
    Rewari|रेवाडी|28.183, 76.617
    Rohtak|रोहतक
    Sirsa|सिरसा
    Sonipat|सोनीपत
    Yamunanagar|यमुनानगर, यमुना नगर|30.129, 77.28
    Hansi|हांसी|29.1, 75.97
    Manesar|मानेसर|28.354, 76.94
    Bahadurgarh|बहादुरगढ|28.691, 76.931`],
  ['Punjab', `
    Amritsar|अमृतसर
    Barnala|बरनाला|30.37, 75.54
    Bathinda|बठिंडा, भटिंडा|30.213, 74.952
    Faridkot|फरीदकोट|30.67, 74.76
    Fatehgarh Sahib|फतेहगढ साहिब|30.644, 76.397
    Fazilka|फाजिल्का|30.403, 74.025
    Firozpur|फिरोजपुर|30.917, 74.6
    Gurdaspur|गुरदासपुर|32.033, 75.4
    Hoshiarpur|होशियारपुर
    Jalandhar|जालंधर, जलंधर
    Kapurthala|कपूरथला|31.38, 75.38
    Ludhiana|लुधियाना
    Malerkotla|मालेरकोटला, मलेरकोटला|30.517, 75.883
    Mansa|मानसा|29.998, 75.401
    Moga|मोगा|30.817, 75.17
    Mohali|मोहाली, एसएएस नगर|30.719, 76.718
    Phagwara|फगवाडा|31.224, 75.771
    Kotkapura|कोटकपूरा|30.583, 74.833
    Muktsar|मुक्तसर, श्री मुक्तसर साहिब, मुक्तसर साहिब|30.473, 74.515
    Nawanshahr|नवांशहर|31.125, 76.116
    Pathankot|पठानकोट
    Patiala|पटियाला
    Rupnagar|रूपनगर, रोपड|30.966, 76.533
    Sangrur|संगरूर|30.233, 75.833
    Tarn Taran|तरनतारन, तरन तारन|31.46, 74.93
    Abohar|अबोहर
    Zirakpur|जीरकपुर|30.65, 76.82`],
  ['Himachal Pradesh', `
    Chamba|चंबा|32.556, 76.125
    Kangra|कांगडा|32.103, 76.273
    Kinnaur|किन्नौर|31.583, 78.417
    Kullu|कुल्लू|31.96, 77.1
    Lahaul and Spiti|लाहौल-स्पीति, लाहौल स्पीति, लाहौल|32.5, 77.6
    Mandi|मंडी|31.711, 76.929
    Shimla|शिमला
    Sirmaur|सिरमौर|30.559, 77.294
    Solan|सोलन|30.92, 77.12
    Una|ऊना|31.584, 76.193
    Dharamsala|धर्मशाला
    Manali|मनाली|32.245, 77.188
    Nahan|नाहन|30.56, 77.293
    Palampur|पालमपुर|32.12, 76.53
    Dalhousie|डलहौजी|32.53, 75.98
    Baddi|बद्दी|30.941, 76.777`],
  ['Uttarakhand', `
    Almora|अल्मोडा|29.62, 79.67
    Bageshwar|बागेश्वर|29.85, 79.77
    Chamoli|चमोली|30.42, 79.33
    Champawat|चंपावत|29.33, 80.1
    Dehradun|देहरादून
    Haridwar|हरिद्वार
    Nainital|नैनीताल|29.392, 79.454
    Pauri|पौडी, पौडी गढवाल|30.15, 78.775
    Pithoragarh|पिथौरागढ|29.586, 80.215
    Rudraprayag|रुद्रप्रयाग|30.286, 78.982
    Tehri|टिहरी, टिहरी गढवाल, नई टिहरी|30.38, 78.48
    Udham Singh Nagar|ऊधम सिंह नगर, उधम सिंह नगर, ऊधमसिंह नगर, उधमसिंह नगर, ऊधमसिंहनगर, उधमसिंहनगर|28.98, 79.4
    Uttarkashi|उत्तरकाशी|30.729, 78.443
    Rishikesh|ऋषिकेश|30.1, 78.3
    Haldwani|हल्द्वानी|29.215, 79.528
    Rudrapur|रुद्रपुर|28.971, 79.397
    Kashipur|काशीपुर|29.21, 78.962
    Roorkee|रुडकी|29.861, 77.889
    Mussoorie|मसूरी|30.456, 78.078
    Joshimath|जोशीमठ, ज्योतिर्मठ|30.555, 79.565
    Kedarnath|केदारनाथ|30.733, 79.067
    Badrinath|बद्रीनाथ, बदरीनाथ|30.742, 79.496
    Gairsain|गैरसैंण|30.055, 79.289
    Kotdwar|कोटद्वार|29.745, 78.52`],
  ['Chhattisgarh', `
    Balod|बालोद|20.73, 81.2
    Baloda Bazar|बलौदाबाजार, बलौदा बाजार|21.67, 82.17
    Bastar|बस्तर|19.067, 82.033
    Jagdalpur|जगदलपुर|19.07, 82.03
    Bemetara|बेमेतरा|21.72, 81.537
    Bijapur|बीजापुर|18.792, 80.817
    Dantewada|दंतेवाडा|18.9, 81.35
    Dhamtari|धमतरी|20.71, 81.55
    Durg|दुर्ग|21.192, 81.276
    Bhilai|भिलाई
    Gariaband|गरियाबंद|20.633, 82.067
    Pendra|गौरेला-पेंड्रा-मरवाही, गौरेला पेंड्रा मरवाही, पेंड्रा|22.77, 81.95
    Janjgir|जांजगीर, जांजगीर-चांपा, जांजगीर चांपा|22.017, 82.567
    Jashpur|जशपुर|22.785, 83.846
    Kawardha|कवर्धा, कबीरधाम|22.02, 81.25
    Kanker|कांकेर|20.268, 81.501
    Kondagaon|कोंडागांव|19.6, 81.67
    Korba|कोरबा|22.346, 82.696
    Baikunthpur|बैकुंठपुर|23.25, 82.55
    Mahasamund|महासमुंद|21.1, 82.1
    Mungeli|मुंगेली|22.07, 81.68
    Narayanpur|नारायणपुर|19.717, 81.25
    Raigarh|रायगढ|21.9, 83.4
    Raipur|रायपुर
    Rajnandgaon|राजनांदगांव|21.097, 81.029
    Sukma|सुकमा|18.392, 81.658
    Surajpur|सूरजपुर|23.22, 82.85
    Ambikapur|अंबिकापुर, सरगुजा|23.12, 83.2
    Sakti|सक्ती|22.03, 82.97
    Sarangarh|सारंगढ|21.6, 83.08
    Khairagarh|खैरागढ|21.42, 80.97
    Manendragarh|मनेंद्रगढ|23.192, 82.2
    Dongargarh|डोंगरगढ|21.188, 80.759`],
  ['Gujarat', `
    Ahmedabad|अहमदाबाद
    Surat|सूरत
    Vadodara|वडोदरा, बडौदा
    Rajkot|राजकोट
    Bhavnagar|भावनगर
    Jamnagar|जामनगर|22.47, 70.07
    Junagadh|जूनागढ|21.52, 70.47
    Gandhinagar|गांधीनगर
    Bharuch|भरूच|21.7, 72.967
    Kutch|कच्छ|23.4, 69.8
    Bhuj|भुज
    Morbi|मोरबी|22.817, 70.833
    Mehsana|मेहसाणा|23.6, 72.4
    Porbandar|पोरबंदर
    Banaskantha|बनासकांठा, पालनपुर|24.173, 72.431
    Dahod|दाहोद|22.834, 74.256
    Godhra|गोधरा|22.776, 73.615
    Valsad|वलसाड|20.633, 72.933
    Vapi|वापी|20.367, 72.9
    Navsari|नवसारी
    Ankleshwar|अंकलेश्वर|21.6, 73.0
    Somnath|सोमनाथ|20.889, 70.401
    Amreli|अमरेली|21.617, 71.233
    Surendranagar|सुरेंद्रनगर|22.725, 71.633`],
  ['Maharashtra', `
    Navi Mumbai|नवी मुंबई|19.03, 73.01
    Mumbai|मुंबई, बंबई, बॉंबे, बांबे
    Pune|पुणे
    Nagpur|नागपुर
    Nashik|नासिक, नाशिक
    Thane|ठाणे
    Chhatrapati Sambhajinagar|छत्रपति संभाजीनगर, छत्रपति संभाजी नगर, संभाजीनगर|19.88, 75.32
    Solapur|सोलापुर|17.67, 75.901
    Kolhapur|कोल्हापुर
    Amravati|अमरावती
    Akola|अकोला
    Jalgaon|जलगांव|21.017, 75.567
    Latur|लातूर
    Nanded|नांदेड
    Beed|बीड|18.99, 75.754
    Dhule|धुले
    Chandrapur|चंद्रपुर
    Yavatmal|यवतमाल|20.4, 78.133
    Wardha|वर्धा|20.75, 78.617
    Gondia|गोंदिया|21.45, 80.2
    Gadchiroli|गढचिरौली, गडचिरोली|20.167, 80.0
    Buldhana|बुलढाणा, बुलढाना|20.533, 76.183
    Washim|वाशिम|20.1, 77.15
    Hingoli|हिंगोली|19.72, 77.15
    Parbhani|परभणी
    Jalna|जालना|19.833, 75.883
    Dharashiv|धाराशिव, उस्मानाबाद|18.167, 76.05
    Ahilyanagar|अहिल्यानगर, अहमदनगर|19.083, 74.733
    Satara|सतारा, सातारा|17.683, 73.983
    Sangli|सांगली
    Ratnagiri|रत्नागिरी, रत्नागिरि|16.983, 73.3
    Sindhudurg|सिंधुदुर्ग|16.109, 73.691
    Raigad|रायगड|18.65, 72.88
    Palghar|पालघर|19.7, 72.77
    Nandurbar|नंदुरबार|21.367, 74.25
    Bhiwandi|भिवंडी
    Dombivli|डोंबिवली|19.218, 73.087
    Vasai-Virar|वसई-विरार, वसई विरार, वसई, विरार|19.47, 72.8
    Panvel|पनवेल|18.98, 73.1
    Shirdi|शिरडी|19.77, 74.48
    Pandharpur|पंढरपुर|17.67, 75.33
    Malegaon|मालेगांव
    Baramati|बारामती|18.15, 74.58
    Pimpri-Chinchwad|पिंपरी-चिंचवड, पिंपरी चिंचवड|18.628, 73.813
    Lonavala|लोनावला, लोनावाला|18.755, 73.406`],
  ['Jammu and Kashmir', `
    Jammu|जम्मू
    Srinagar|श्रीनगर
    Anantnag|अनंतनाग
    Baramulla|बारामूला, बारामुला
    Pulwama|पुलवामा
    Kupwara|कुपवाडा|34.541, 74.243
    Budgam|बडगाम|34.015, 74.721
    Bandipora|बांदीपोरा, बांदीपुरा|34.417, 74.643
    Ganderbal|गांदरबल|34.23, 74.78
    Shopian|शोपियां, शोपियन|33.72, 74.83
    Kulgam|कुलगाम|33.64, 75.02
    Kathua|कठुआ|32.386, 75.517
    Samba|सांबा|32.57, 75.12
    Udhampur|उधमपुर, ऊधमपुर|32.93, 75.13
    Reasi|रियासी|33.081, 74.832
    Rajouri|राजौरी|33.25, 74.25
    Poonch|पुंछ|33.767, 74.1
    Doda|डोडा|33.13, 75.57
    Kishtwar|किश्तवाड|33.32, 75.77
    Ramban|रामबन|33.25, 75.25
    Pahalgam|पहलगाम
    Gulmarg|गुलमर्ग|34.048, 74.385
    Sopore|सोपोर|34.286, 74.463
    Katra|कटरा|32.991, 74.931`],
  ['Ladakh', `
    Leh|लेह|34.164, 77.585
    Kargil|कारगिल`],
  ['West Bengal', `
    Kolkata|कोलकाता, कलकत्ता
    Howrah|हावडा
    Siliguri|सिलीगुडी
    Darjeeling|दार्जिलिंग, दार्जीलिंग
    Asansol|आसनसोल, चिनाकुडी, चिनाकुरी, चिनाकुडा, चीनाकुडी, चीनाकुरी, कुल्टी
    Durgapur|दुर्गापुर|23.55, 87.32
    Malda|मालदा|25.004, 88.146
    Murshidabad|मुर्शिदाबाद|24.18, 88.27
    Nandigram|नंदीग्राम|22.01, 87.99
    Sandeshkhali|संदेशखाली|22.366, 88.876
    Cooch Behar|कूचबिहार, कूच बिहार|26.317, 89.433
    Jalpaiguri|जलपाईगुडी|26.517, 88.733
    Bardhaman|बर्धमान, बर्दवान|23.25, 87.85
    Hooghly|हुगली|22.906, 88.37
    Birbhum|बीरभूम|23.91, 87.527
    Bankura|बांकुडा|23.25, 87.067
    Purulia|पुरुलिया|23.333, 86.367
    Kharagpur|खडगपुर|22.33, 87.324
    North 24 Parganas|उत्तर 24 परगना|22.717, 88.483
    South 24 Parganas|दक्षिण 24 परगना|22.526, 88.332
    Alipurduar||26.484, 89.525
    Kalimpong||27.059, 88.47
    Bolpur||23.67, 87.716
    Santiniketan||23.681, 87.686
    Jhargram||22.45, 86.983
    Tamluk||22.3, 87.92
    Digha||21.627, 87.507
    Barasat||22.723, 88.481
    Basirhat||22.657, 88.867
    Barrackpore||22.764, 88.378
    Chandannagar||22.867, 88.367
    Kurseong||26.883, 88.277
    Balurghat||25.219, 88.764
    Raiganj||25.619, 88.126
    Maynaguri||26.567, 88.817
    Katwa||23.65, 88.133
    Ranaghat||23.18, 88.57
    Bangaon||23.05, 88.82
    Uluberia||22.47, 88.11
    Diamond Harbour||22.191, 88.191
    Nadia||23.47, 88.55
    Baharampur||24.1, 88.25`],
  ['Odisha', `
    Bhubaneswar|भुवनेश्वर
    Cuttack|कटक
    Puri|पुरी|19.8, 85.817
    Rourkela|राउरकेला|22.249, 84.883
    Sambalpur|संबलपुर
    Balasore|बालासोर, बालेश्वर|21.503, 86.925
    Brahmapur|ब्रह्मपुर, बरहमपुर
    Jharsuguda|झारसुगुडा|21.85, 84.033
    Koraput|कोरापुट|18.817, 82.717
    Kandhamal|कंधमाल|20.47, 84.23
    Keonjhar|क्योंझर|21.629, 85.582
    Malkangiri|मलकानगिरी, मलकानगिरि|18.35, 81.9`],
  ['Karnataka', `
    Bengaluru|बेंगलुरु, बेंगलुरू, बेंगलूरु, बेंगलूरू, बेंगलूर, बंगलुरु, बंगलुरू, बंगलूरू, बंगलूरु, बंगलूर, बेंगलौर, बंगलौर, बैंगलोर, बैंगलुरु
    Mysuru|मैसूर, मैसूरु, मैसुरु
    Mangaluru|मंगलुरु, मंगलुरू, मंगलूरु, मंगलौर, मेंगलुरु, मेंगलुरू, मैंगलूर
    Hubballi|हुबली, हुब्बली
    Belagavi|बेलगावी, बेलगाम, बेलगांव
    Kalaburagi|कलबुर्गी, कलबुरगी, गुलबर्गा, कल्बुर्गि
    Ballari|बल्लारी, बेल्लारी
    Udupi|उडुपी|13.332, 74.746
    Shivamogga|शिवमोगा, शिमोगा, शिवमोग्गा
    Davangere|दावणगेरे`],
  ['Tamil Nadu', `
    Chennai|चेन्नई, मद्रास
    Madurai|मदुरै, मदुरई
    Coimbatore|कोयंबटूर, कोयंबतूर
    Tiruchirappalli|तिरुचिरापल्ली, त्रिची
    Salem|सेलम|11.65, 78.167
    Tirunelveli|तिरुनेलवेली, तिरूनेलवेली
    Tuticorin|तूतीकोरिन, थूथुकुडी
    Vellore|वेल्लोर
    Kanchipuram|कांचीपुरम
    Rameswaram|रामेश्वरम|9.28, 79.3
    Kanyakumari|कन्याकुमारी|8.067, 77.533
    Karur|करूर|10.96, 78.075
    Tiruppur|तिरुपुर, तिरुप्पुर, तिरूपुर`],
  ['Kerala', `
    Thiruvananthapuram|तिरुवनंतपुरम, तिरुअनंतपुरम, त्रिवेंद्रम
    Kochi|कोच्चि, कोचीन
    Kozhikode|कोझिकोड, कोझीकोड, कोषिक्कोड
    Thrissur|त्रिशूर, तृश्शूर
    Kannur|कन्नूर
    Kollam|कोल्लम
    Palakkad|पलक्कड
    Malappuram|मलप्पुरम
    Alappuzha|अलाप्पुझा, अलप्पुझा
    Kottayam|कोट्टायम
    Wayanad|वायनाड
    Idukki|इडुक्की
    Sabarimala|सबरीमाला, सबरीमला|9.41, 77.0`],
  ['Telangana', `
    Hyderabad, India|हैदराबाद
    Warangal|वारंगल, वरंगल
    Nizamabad|निजामाबाद
    Karimnagar|करीमनगर
    Khammam|खम्मम
    Secunderabad|सिकंदराबाद|17.45, 78.5`],
  ['Andhra Pradesh', `
    Visakhapatnam|विशाखापत्तनम, विशाखापट्टनम, विशाखापटनम, विजाग
    Vijayawada|विजयवाडा
    Guntur|गुंटूर
    Tirupati|तिरुपति, तिरुमाला, तिरुमला
    Kurnool|कुरनूल
    Nellore|नेल्लोर
    Kakinada|काकीनाडा
    Srikakulam|श्रीकाकुलम|18.3, 83.9
    Rajahmundry|राजमुंदरी, राजामुंदरी`],
  ['Assam', `
    Guwahati|गुवाहाटी
    Dibrugarh|डिब्रूगढ
    Silchar|सिलचर
    Jorhat|जोरहाट|26.758, 94.203
    Tezpur|तेजपुर|26.62, 92.79
    Dispur|दिसपुर
    Tinsukia|तिनसुकिया|27.489, 95.36
    Dhubri|धुबरी|26.02, 90.0
    Kokrajhar|कोकराझार|26.4, 90.27
    Karbi Anglong|कार्बी आंगलोंग|26.0, 93.5`],
  ['Manipur', `
    Imphal|इंफाल
    Churachandpur|चुराचांदपुर|24.346, 93.697`],
  ['Meghalaya', `
    Shillong|शिलांग, शिलॉन्ग`],
  ['Mizoram', `
    Aizawl|आइजोल, आइजॉल`],
  ['Nagaland', `
    Kohima|कोहिमा
    Dimapur|दीमापुर|25.913, 93.742`],
  ['Arunachal Pradesh', `
    Itanagar|ईटानगर, इटानगर
    Tawang|तवांग|27.588, 91.865`],
  ['Tripura', `
    Agartala|अगरतला`],
  ['Sikkim', `
    Gangtok|गंगटोक`],
  ['Goa', `
    Panaji|पणजी`],
]

/** Towns that share a name with one above: read only where the story says which (RULES) */
const NAMESAKES: ReadonlyArray<readonly [state: string, town: string, lat: number, lng: number]> = [
  ['Himachal Pradesh', 'Hamirpur', 31.686, 76.521], ['Himachal Pradesh', 'Bilaspur', 31.341, 76.756], ['Himachal Pradesh', 'Rampur', 31.449, 77.629],
  ['Himachal Pradesh', 'Bir', 32.043, 76.722], ['Chhattisgarh', 'Balrampur', 23.607, 83.612], ['Rajasthan', 'Pratapgarh', 24.032, 74.78],
  ['Bihar', 'Aurangabad', 24.752, 84.374], ['Uttarakhand', 'Srinagar', 30.222, 78.784], ['Uttar Pradesh', 'Jewar', 28.122, 77.556],
  ['Maharashtra', 'Bhandara', 21.17, 79.655], ['Gujarat', 'Anand', 22.565, 72.929],
]
/** Shown with their state: a name two states share, or one the gazetteer knows as a place in another country */
const WITH_STATE = new Set(['Hamirpur', 'Bilaspur', 'Rampur', 'Balrampur', 'Pratapgarh', 'Aurangabad', 'Srinagar', 'Salem', 'Bhojpur',
  'Lalitpur', 'Bharatpur', 'Anand', 'Bir', 'Puri', 'Una', 'Rewa', 'Sagar', 'Mandi', 'Banda', 'Mansa', 'Samba', 'Saran', 'Baran', 'Sakti', 'Guna',
  'Pali', 'Dhar', 'Kota', 'Beed', 'Leh', 'Nuh', 'Mau', 'Vapi'])

/**
 * One spelling for a Hindi name however it is written: no dot under a letter (the nukta), no invisible joiners, and one sign
 * for a nasal (candrabindu, or a nasal letter before its own consonants)
 */
export function hindiPlain(text: string): string {
  return text.normalize('NFC').replace(/[\u093C\u200B-\u200D\u2060\uFEFF]/g, '').replace(/\u0901/g, '\u0902')
    .replace(/\u0919\u094D(?=[\u0915-\u0918])|\u091E\u094D(?=[\u091A-\u091D])|\u0923\u094D(?=[\u091F-\u0922])|\u0928\u094D(?=[\u0924-\u0927])|\u092E\u094D(?=[\u092A-\u092D])/g, '\u0902')
}

type TownPoint = { lat: number; lng: number; country: string; region: string; name: string }
const towns: Record<string, TownPoint> = {
  'punjab, india': { lat: 31.0245, lng: 75.3762, country: 'IN', region: 'Punjab', name: 'Punjab' },
  'goa, india': { lat: 15.492, lng: 73.818, country: 'IN', region: 'Goa', name: 'Goa' },
}
/** A name's English, by its Hindi spelling */
const ENGLISH = new Map<string, string>()
/** The state a town is in, by its English name here; a state's or a territory's own name is in STATE_NAMES */
const STATE_OF = new Map<string, string>()
const STATE_NAMES = new Set(STATES.map(([name]) => name))
/** The towns the gazetteer doesn't know alone, by their English name in lower case: for Latin letters in a Hindi headline */
const LATIN = new Map<string, string>()

/** A state's towns as web addresses write them ("sant-kabir-nagar"), with their English name here */
const SLUGS = new Map<string, Map<string, string>>()
const slugOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-')
const addSlug = (state: string, slug: string, as: string) => {
  if (!SLUGS.has(state)) SLUGS.set(state, new Map())
  SLUGS.get(state)!.set(slug, as)
}

const addTown = (state: string, town: string, lat: number, lng: number): string => {
  const full = `${town}, ${state}`
  addSlug(state, slugOf(town), full)
  towns[full.toLowerCase()] = { lat, lng, country: 'IN', region: state, name: WITH_STATE.has(town) ? full : town }
  STATE_OF.set(full, state)
  return full
}
for (const [name, hindi] of STATES) for (const h of hindi.split(', ')) ENGLISH.set(hindiPlain(h), name)
for (const [state, rows] of TOWNS) {
  for (const row of rows.trim().split('\n')) {
    const [town, hindi, at] = row.trim().split('|') as [string, string, string | undefined]
    const [lat, lng] = (at ?? '').split(', ').map(Number)
    const as = at ? addTown(state, town, lat!, lng!) : town
    if (at) LATIN.set(town.toLowerCase(), as)
    else { STATE_OF.set(as, state); addSlug(state, slugOf(town.replace(', India', '')), as) }
    // (a town with no Hindi name adds none: an empty one would be read everywhere)
    for (const h of hindi.split(', ')) if (h) ENGLISH.set(hindiPlain(h), as)
  }
}
for (const [state, town, lat, lng] of NAMESAKES) addTown(state, town, lat, lng)
// the gazetteer's own towns that only RULES names
for (const [state, town] of [['Chhattisgarh', 'Bilaspur'], ['Maharashtra', 'Aurangabad'], ['Andhra Pradesh', 'Amaravati'], ['Karnataka', 'Vijayapura']] as const) {
  STATE_OF.set(town, state)
  addSlug(state, slugOf(town), town)
}
// the two states' High Court sits in Chandigarh
for (const and of ['-', ' ', ' एवं ', ' और ', ' व ', ' एंड ']) for (const court of ['हाईकोर्ट', 'हाई कोर्ट', 'उच्च न्यायालय', 'HC']) ENGLISH.set(`पंजाब${and}हरियाणा ${court}`, 'Chandigarh')

/** The towns the gazetteer gets from here (geo.ts), by name and state in lower case */
export const HINDI_TOWNS: Readonly<Record<string, TownPoint>> = towns

const W = '[\\p{L}\\p{M}\\p{N}]'
const whole = (words: string, flags = 'u') => new RegExp(`(?<!${W})(?:${words})(?!${W})`, flags)
const next = (words: string) => new RegExp(`^[\\s-]+(?:${words})(?!${W})`, 'u')
const prev = (words: string) => new RegExp(`(?<!${W})(?:${words})[\\s-]+$`, 'u')
/** The start of a headline or a clause: nothing before, or a mark */
const OPENS = /(?:^|[:|,;।?!\-–—"'“”‘’(/])\s*$/u
/** Words that make the name before them a town or a district */
const PLACE_WORD = next('जिला|जिले|जनपद|शहर|पुलिस|नगर निगम|नगर पालिका|नगरपालिका|कलेक्टर|कलेक्ट्रेट|कलेक्टोरेट|डीएम|एसपी|एसएसपी|लोकसभा|विधानसभा सीट|रेलवे|स्टेशन|जंक्शन|एयरपोर्ट|हवाई अड्डा|मेडिकल कॉलेज|सेंट्रल जेल|जिला अस्पताल|संभाग')
const CASE_WORD = next('में|के|की|का|से|को')
const IN_WORD = next('में')
const stateWords = new Map(STATES.map(([name, hindi]) => [name, hindi.split(', ').map(hindiPlain).join('|')]))

interface Around { before: string; after: string; text: string }
/** The English name, null when the word isn't the place here, "…" when it is part of another name */
type Rule = (a: Around, as: string) => string | null

/** An everyday word: the town beside a place word ("मंडी जिले"), after its state ("हिमाचल के मंडी में"), as a label ("कोटा: ...") */
const asTown = (state: string, opening?: RegExp): Rule => {
  const inState = new RegExp(`(?<!${W})(?:${stateWords.get(state)})\\s+(?:(?:के|की|में|स्थित)\\s+)?$`, 'u')
  return ({ before, after }, as) => PLACE_WORD.test(after) || inState.test(before)
    || (OPENS.test(before) && (/^\s*[:|]/u.test(after) || !!opening?.test(after))) ? as : null
}
const unless = (words: RegExp): Rule => ({ after }, as) => (words.test(after) ? null : as)
const notAbout = (words: string): Rule => { const re = whole(words); return ({ text }, as) => (re.test(text) ? null : as) }
/** A name more than one state has: the state the story names, else only the country (or `other`, the town it nearly always is) */
const whichState = (choices: Array<[words: string, as: string]>, other?: string): Rule => {
  const tests = choices.map(([words, as]) => [whole(words), as] as const)
  return ({ text }) => tests.find(([re]) => re.test(text))?.[1] ?? other ?? 'India'
}
const UP = stateWords.get('Uttar Pradesh')!
const HP = `${stateWords.get('Himachal Pradesh')}|शिमला|सुक्खू|जयराम ठाकुर`
const RJ = stateWords.get('Rajasthan')!
const CG = `${stateWords.get('Chhattisgarh')}|रायपुर|सरगुजा|अंबिकापुर`
const MH = `${stateWords.get('Maharashtra')}|मुंबई|पुणे`

const PAKISTANS_PUNJAB = whole('लाहौर|मरियम नवाज|नवाज शरीफ|शहबाज|इमरान खान|पीटीआई|हाफिज सईद|रावलपिंडी|फैसलाबाद|मुल्तान|सियालकोट|गुजरांवाला|बहावलपुर')
const INDIAS_PUNJAB = whole('अमृतसर|लुधियाना|जालंधर|चंडीगढ|भगवंत मान|सीएम मान|बीएसएफ|फिरोजपुर|गुरदासपुर|तरनतारन|फाजिल्का|पठानकोट|अकाली|हरियाणा|ड्रोन')
const WITH_KATRA = whole('वैष्णो|जम्मू|जम्मू-कश्मीर|जम्मू कश्मीर|वंदे भारत|रियासी|श्रीनगर')
const WITH_DHARAMSHALA = whole(`${HP}|कांगडा|तपोवन|विधानसभा|क्रिकेट|टी20|वनडे|टेस्ट|मैच|स्टेडियम|दलाई लामा|मैक्लोडगंज`)
const ODISHA = whole(stateWords.get('Odisha')!)

const RULES: Readonly<Record<string, Rule>> = {
  'बंगाल': ({ before, after }, as) => next('की खाडी').test(after) || next('वॉरियर्स|वारियर्स|टाइगर|टाइगर्स').test(after) ? '…' : prev('ईस्ट|पूर्वी').test(before) ? null : as,
  // Pakistan's Punjab, by its cities and its politicians
  'पंजाब': ({ before, after, text }, as) => prev('पाकिस्तान के|पाकिस्तान में|पाक के|पाकिस्तानी').test(before) || next('पाकिस्तान').test(after)
    || (PAKISTANS_PUNJAB.test(text) && !INDIAS_PUNJAB.test(text)) ? null : as,
  // "एमपी-एमएलए कोर्ट", the courts for members of parliament and assemblies
  'एमपी': unless(/^[\s\-–]*(?:और\s+)?एमएलए/u),
  'त्रिपुरा': unless(next('सुंदरी')),
  'गया': ({ before, after }, as) => (OPENS.test(before) && !next('है|हैं|था|थे|थी|हो').test(after)) || new RegExp(`(?<!${W})(?:बिहार|पटना|बोधगया)\\s+(?:(?:के|से|और|व)\\s+)?$`, 'u').test(before)
    || next('जिला|जिले|जंक्शन|एयरपोर्ट').test(after) ? as : null,
  'गया जी': ({ before }, as) => (OPENS.test(before) || prev('में|से|के|की|और|व|बिहार').test(before) ? as : null),
  'सागर': asTown('Madhya Pradesh', CASE_WORD), 'धार': asTown('Madhya Pradesh', CASE_WORD), 'गुना': asTown('Madhya Pradesh', CASE_WORD),
  'सीधी': asTown('Madhya Pradesh', next('में|के|से')), 'कोटा': asTown('Rajasthan', next('में|की|से|के(?!\\s+(?:तहत|लिए|अंतर्गत))')),
  'पाली': asTown('Rajasthan', CASE_WORD), 'दुर्ग': (a, as) => next('भिलाई').test(a.after) || prev('रायपुर|भिलाई').test(a.before) ? as : asTown('Chhattisgarh', CASE_WORD)(a, as),
  'मंडी': asTown('Himachal Pradesh'), 'सिरमौर': asTown('Himachal Pradesh', next('में|के')), 'बस्ती': asTown('Uttar Pradesh'),
  'वैशाली': asTown('Bihar', IN_WORD), 'आरा': (a, as) => next('मशीन|मशीनों|मिल|मिलों').test(a.after) ? null : OPENS.test(a.before) ? as : asTown('Bihar')(a, as),
  'भंडारा': asTown('Maharashtra'), 'धुले': asTown('Maharashtra', next('में')),
  'पन्ना': (a, as) => next('प्रमुख|प्रमुखों|धाय|लाल').test(a.after) ? null : next('टाइगर|में|के|की|से|को').test(a.after) || OPENS.test(a.before) ? as : asTown('Madhya Pradesh')(a, as),
  'सोमनाथ': (a, as) => next('मंदिर|ट्रस्ट|ज्योतिर्लिंग|महादेव|में|धाम|स्वाभिमान').test(a.after) ? as : asTown('Gujarat')(a, as),
  'खूंटी': unless(next('पर')), 'कटनी': ({ before, after }, as) => (prev('धान|धान की|फसल|फसल की|गेहूं|गेहूं की').test(before) || next('रोपनी|दौनी|गीत|गीतों').test(after) ? null : as),
  'संभल': unless(next('कर|जा|जाइए|जाएं|जाओ|जाता|जाती|जाते|नहीं|पाया|पाई|पाए|पाता|पाती|गया|गई|गए|रहा|रही|लो|लिया|सका|सकी|के\\s+(?:रहना|रहें|रहो|चलना|चलें|चलो|बोलना|खेलना)')),
  'सूरत': ({ before, after }, as) => prev('भी|हर|किसी|इस|उस|ऐसी|जिस|की|शक्ल|मौजूदा|बदली|भोली|दूसरी').test(before) ? null
    : next('में|के|से|की|को|पुलिस|शहर|एयरपोर्ट|रेलवे|कोर्ट|डायमंड').test(after) || /^\s*[:|,]/u.test(after) ? as : null,
  'पुरी': (a, as) => next('जगन्नाथ|रथ यात्रा|रथयात्रा|शंकराचार्य|धाम|पीठ|जिले|जिला').test(a.after) ? as : asTown('Odisha', CASE_WORD)(a, as),
  'पुष्कर': unless(next('सिंह|धामी|कुमार|लाल|राज|नाथ|शर्मा|त्यागी')),
  // Bageshwar Dham, the preacher Dhirendra Shastri's seat, is in Chhatarpur, Madhya Pradesh; "बागेश्वर बाबा" is the man himself
  'बागेश्वर': ({ before, after }, as) => (next('धाम (?:में|पर|पहुंचे|स्थित|जा|गए)').test(after) ? 'Chhatarpur, Madhya Pradesh'
    : next('धाम|बाबा|सरकार|वाले|महाराज|पीठाधीश्वर|पीठाधीश').test(after) || prev('बाबा').test(before) ? '…' : as),
  'सिरसा': ({ before }, as) => (prev('सिंह|मनजिंदर|मंत्री').test(before) ? null : as),
  'डोडा': notAbout('चूरा|पोस्त|अफीम|डोडाचूरा|तस्कर|तस्करी'), 'बीड': ({ after }, as) => (next('बिलिंग').test(after) ? 'Bir, Himachal Pradesh' : as),
  'वापी': ({ before }, as) => (prev('ज्ञान').test(before) ? '…' : as), 'बडौदा': ({ before }, as) => (prev('ऑफ|आफ').test(before) ? '…' : as),
  'पौडी': ({ before }, as) => (prev('हर की|हरकी').test(before) ? 'Haridwar' : as),
  // a market or a lane in many towns, and Vaishno Devi's Katra
  'कटरा': ({ text }, as) => (WITH_KATRA.test(text) ? as : null),
  // an inn for pilgrims, and the town
  'धर्मशाला': ({ before, after, text }, as) => (OPENS.test(before) || PLACE_WORD.test(after) || WITH_DHARAMSHALA.test(text) ? as : null),
  'श्रीनगर': whichState([['गढवाल|चौरास|पौडी|उत्तराखंड|रुद्रप्रयाग|चमोली', 'Srinagar, Uttarakhand']], 'Srinagar'),
  'अमरावती': whichState([['आंध्र|आंध्र प्रदेश|नायडू|चंद्रबाबू|जगन', 'Amaravati']], 'Amravati'),
  'बिलासपुर': whichState([[`${HP}|घुमारवीं|नैना देवी`, 'Bilaspur, Himachal Pradesh']], 'Bilaspur'),
  'रायगढ': whichState([[`${MH}|कोंकण|अलीबाग|शिवाजी|पनवेल`, 'Raigad, Maharashtra']], 'Raigarh, Chhattisgarh'),
  'सूरजपुर': whichState([[`${UP}|नोएडा|ग्रेटर नोएडा`, 'Greater Noida, Uttar Pradesh']], 'Surajpur, Chhattisgarh'),
  'बीजापुर': whichState([['कर्नाटक', 'Vijayapura']], 'Bijapur, Chhattisgarh'),
  'हमीरपुर': whichState([[`${HP}|नादौन|सुजानपुर|भोरंज|बडसर|अनुराग ठाकुर`, 'Hamirpur, Himachal Pradesh'], [`${UP}|बुंदेलखंड|महोबा|बांदा|कानपुर|मौदहा|राठ`, 'Hamirpur, Uttar Pradesh']]),
  'बलरामपुर': whichState([[`${CG}|रामानुजगंज|राजपुर`, 'Balrampur, Chhattisgarh'], [`${UP}|गोंडा|श्रावस्ती|बहराइच|तुलसीपुर|उतरौला|देवीपाटन`, 'Balrampur, Uttar Pradesh']]),
  'प्रतापगढ': whichState([[`${RJ}|अरनोद|धरियावद|छोटी सादडी|चित्तौडगढ|बांसवाडा`, 'Pratapgarh, Rajasthan'], [`${UP}|राजा भैया|कुंडा|लालगंज|प्रयागराज|सुल्तानपुर`, 'Pratapgarh, Uttar Pradesh']]),
  'औरंगाबाद': whichState([['बिहार|पटना|गया|रोहतास|दाउदनगर|रफीगंज|नबीनगर', 'Aurangabad, Bihar'], [`${MH}|मराठवाडा|संभाजीनगर`, 'Aurangabad']]),
  'रामपुर': ({ after }, as) => (next('बुशहर').test(after) ? 'Rampur, Himachal Pradesh' : next('गांव|थाना').test(after) ? null : as),
  'राजगढ': notAbout(`${RJ}|चूरू|अलवर|${HP}`), 'रामगढ': (a, as) => (next('ताल').test(a.after) ? 'Gorakhpur' : notAbout(`${RJ}|${UP}|अलवर|जैसलमेर|कैमूर|सोनभद्र`)(a, as)),
  'सुल्तानपुर': ({ after }, as) => (next('लोधी').test(after) ? 'Kapurthala, Punjab' : as), 'फिरोजपुर': ({ after }, as) => (next('झिरका').test(after) ? 'Nuh, Haryana' : as),
  'सिवनी': ({ after }, as) => (next('मालवा').test(after) ? 'Narmadapuram, Madhya Pradesh' : as), 'रोहतास': unless(next('नगर')),
  'काशी': unless(next('नाथ|राम|प्रसाद|सिंह')), 'मथुरा': unless(next('महतो|प्रसाद|दास|लाल|राम|सिंह|रोड')), 'अयोध्या': unless(next('प्रसाद|नाथ|सिंह')),
  'केदारनाथ': unless(next('सिंह|अग्रवाल|पांडेय|पांडे|शुक्ला|फिल्म')), 'बद्रीनाथ': unless(next('की दुल्हनिया')),
  'बूंदी': unless(next('के लड्डू|का लड्डू|लड्डू|रायता')), 'बरेली': unless(next('की बर्फी')),
  // the series "Mirzapur", not the city: in quotes, or by its season, its film or its people
  'मिर्जापुर': (a, as) => (/['"‘’“”]$/u.test(a.before) || /^\s*[:-]?\s*(?:द\s+(?:मूवी|फिल्म)|फिल्म|मूवी|सीजन|वेब|सीरीज|[2-5०-९](?!\d))/u.test(a.after) ? null
    : notAbout('मुन्ना भैया|कालीन भैया|गुड्डू पंडित|अली फजल|वेब सीरीज|ओटीटी')(a, as)),
  'ललितपुर': notAbout('नेपाल|काठमांडू'), 'भरतपुर': notAbout('नेपाल|काठमांडू|चितवन'), 'गोपालगंज': notAbout('बांग्लादेश|ढाका|शेख हसीना'),
  'हैदराबाद': notAbout('पाकिस्तान|सिंध|कराची|पीएसएल|PSL|किंग्समेन|किंग्समैन'),
  // "बांका" is a billhook too ("बांका-कुल्हाड़ी से हत्या"), "बालेश्वर" a man's name
  'बांका': asTown('Bihar', next('में|के|की|का')), 'बालेश्वर': ({ text }, as) => (ODISHA.test(text) ? as : null),
  // Rajasthan's Itawa, in Kota district
  'इटावा': whichState([['राजस्थान|पंचायत समिति|एसीबी|कोटा जिले|बूंदी', 'Kota, Rajasthan']], 'Etawah'),
  // only with the words that make them a place: "जेवर" is jewellery, "कोरिया" Korea, "आणंद" only with its own letter
  'जेवर एयरपोर्ट': () => 'Jewar, Uttar Pradesh', 'जेवर हवाई अड्डा': () => 'Jewar, Uttar Pradesh', 'जेवर हवाई अड्डे': () => 'Jewar, Uttar Pradesh',
  'कोरिया जिला': () => 'Baikunthpur, Chhattisgarh', 'कोरिया जिले': () => 'Baikunthpur, Chhattisgarh', 'आणंद': () => 'Anand, Gujarat',
  'हर की पैडी': () => 'Haridwar', 'हरकी पैडी': () => 'Haridwar', 'कल्याण-डोंबिवली': () => 'Dombivli, Maharashtra',
}

/**
 * Cricket's, kabaddi's and football's teams and the banks named after a place: India's, and seldom there ("दिल्ली कैपिटल्स
 * ने खरीदा" is the auction, not Delhi). A newspaper's name is no place at all
 */
const INDIAS = whole([
  'दिल्ली कैपिटल्स', 'मुंबई इंडियंस', 'कोलकाता नाइट राइडर्स', 'चेन्नई सुपर किंग्स', 'पंजाब किंग्स', 'राजस्थान रॉयल्स', 'सनराइजर्स हैदराबाद',
  'लखनऊ सुपर जायंट्स', 'गुजरात टाइटंस', 'गुजरात टाइटन्स', 'गुजरात जायंट्स', 'रॉयल चैलेंजर्स बेंगलुरु', 'रॉयल चैलेंजर्स बैंगलोर',
  'यूपी वॉरियर्स', 'यूपी वारियर्स', 'यूपी वॉरियर्ज', 'यूपी वारियर्ज', 'यूपी योद्धा', 'यूपी योद्धाज', 'पटना पाइरेट्स', 'जयपुर पिंक पैंथर्स',
  'हरियाणा स्टीलर्स', 'दबंग दिल्ली', 'बेंगलुरु बुल्स', 'बंगलुरु बुल्स', 'बेंगलुरु एफसी', 'केरल ब्लास्टर्स', 'मुंबई सिटी एफसी', 'हैदराबाद एफसी',
  'ओडिशा एफसी', 'एफसी गोवा', 'जमशेदपुर एफसी', 'पंजाब नेशनल बैंक', 'पंजाब एंड सिंध बैंक', 'बैंक ऑफ महाराष्ट्र', 'बैंक ऑफ बडौदा',
].map(hindiPlain).join('|'), 'gu')
const PAPERS = whole('पंजाब केसरी', 'gu')

/** Other countries and cities a Hindi headline sets a story in ("कनाडा में पंजाब के युवक की हत्या"); not all are read as places */
const ABROAD = 'अमेरिका|यूएस|यूएसए|न्यूयॉर्क|कैलिफोर्निया|टेक्सास|ब्रिटेन|यूके|लंदन|इंग्लैंड|कनाडा|ऑस्ट्रेलिया|सिडनी|मेलबर्न|न्यूजीलैंड|नेपाल|काठमांडू|भूटान|'
  + 'पाकिस्तान|लाहौर|कराची|इस्लामाबाद|बांग्लादेश|ढाका|श्रीलंका|कोलंबो|मालदीव|अफगानिस्तान|काबुल|चीन|बीजिंग|हांगकांग|ताइवान|जापान|टोक्यो|दक्षिण कोरिया|उत्तर कोरिया|'
  + 'रूस|मॉस्को|मास्को|यूक्रेन|यूएई|दुबई|अबू धाबी|शारजाह|सऊदी अरब|सऊदी|रियाद|कुवैत|कतर|दोहा|ओमान|मस्कट|बहरीन|इराक|ईरान|तेहरान|इजरायल|इजराइल|गाजा|लेबनान|सीरिया|यमन|'
  + 'तुर्की|मिस्र|जर्मनी|फ्रांस|पेरिस|इटली|स्पेन|पुर्तगाल|पोलैंड|नीदरलैंड|बेल्जियम|स्वीडन|आयरलैंड|यूरोप|मलेशिया|सिंगापुर|थाईलैंड|बैंकॉक|कंबोडिया|लाओस|म्यांमार|वियतनाम|'
  + 'इंडोनेशिया|फिलीपींस|दक्षिण अफ्रीका|अफ्रीका|केन्या|नाइजीरिया|मॉरीशस|ब्राजील|मेक्सिको|अर्जेंटीना|पनामा'

const names = [...new Set([...ENGLISH.keys(), ...Object.keys(RULES)])].sort((a, b) => b.length - a.length)
const NAMES = new RegExp(`(?<!${W})(?:${names.join('|')})(?!${W})`, 'gu')

/** What a label in Latin letters names before its headline: "Datia News: ...", "UP Politics: ..." */
const LABEL = '(?=\\s+(?:News|Weather|Police|Crime|Politics|Election|Elections|Accident|Murder|Encounter|Road|Fire|Cabinet|Board|Violence|Budget|Assembly|Panchayat|Nikay|Chunav|Samachar|Youth|Rape|Theft|Bus|Train|Airport|Hospital|Jail|Suicide|Blast|Fog|Cold|Traffic|Court|Mine)(?!\\p{L}))'
const LATIN_MORE: Readonly<Record<string, string>> = {
  'bulandshahar': 'Bulandshahr', 'badaun': 'Budaun', 'raebareli': 'Rae Bareli, Uttar Pradesh', 'raibareli': 'Rae Bareli, Uttar Pradesh',
  'siddharth nagar': 'Siddharthnagar, Uttar Pradesh', 'ambedkarnagar': 'Ambedkar Nagar, Uttar Pradesh', 'lakhimpur': 'Lakhimpur Kheri, Uttar Pradesh',
  'chinakuri': 'Asansol', 'purnea': 'Purnia', 'jalor': 'Jalore, Rajasthan', 'ara': 'Arrah, Bihar', 'sriganganagar': 'Sri Ganganagar, Rajasthan', 'ganganagar': 'Sri Ganganagar, Rajasthan',
  'yamuna nagar': 'Yamunanagar, Haryana', 'janjgir champa': 'Janjgir, Chhattisgarh', 'kabirdham': 'Kawardha, Chhattisgarh',
  'hamirpur': 'India', 'balrampur': 'India', 'pratapgarh': 'India',
  'up': 'Uttar Pradesh', 'mp': 'Madhya Pradesh', 'cg': 'Chhattisgarh', 'hp': 'Himachal Pradesh', 'jk': 'Jammu and Kashmir', 'j&k': 'Jammu and Kashmir',
}
const latin = new Map([...LATIN, ...Object.entries(LATIN_MORE)])
const latinNames = [...latin.keys()].sort((a, b) => b.length - a.length)
/** Longer names anywhere in a Hindi text; short ones ("Una", "Dhar", "Guna") and the states' letters only as a label */
const LATIN_NAMES = new RegExp(`(?<!${W})(?:(?:${latinNames.filter(n => n.length > 5 && !LATIN_MORE[n]).join('|')})(?!${W})|(?:${latinNames.join('|')})${LABEL})`, 'giu')

const ABROAD_NAMES = whole(ABROAD, 'gu')
/** The story is in the place: "गोंडा में", "यूपी के कई जिलों में" (up to three words between, and no mark) */
const IN_IT = new RegExp(`^(?:[\\s-]+[^\\s,:;|।?!…]+){0,3}?[\\s-]+(?:में|स्थित)(?!${W})`, 'u')
const RIGHT_IN_IT = next('में')
/** Somebody or something of the place, or come from it: "पंजाब के युवक", "महाराष्ट्र पुलिस का जवान", "सबरीमाला से लौट रहे" */
const OF_IT = next('(?:पुलिस\\s+)?(?:का|के|की)|निवासी|वासी|मॉडल|से\\s+(?:लौट|लौटे|लौटते|आ|आए|आई|आया|जा|गए|गई|पहुंचे|पहुंची|पहुंचा|भागे|भागा)')
/** Beside it, or after its example, not in it: "यूपी से लगे वन क्षेत्र", "गुजरात की तर्ज पर" */
const BESIDE = next('से\\s+(?:लगे|लगी|लगा|लगते|लगती|सटे|सटी|सटा)|की\\s+तर्ज')
/** "अमेरिका में बैठकर पंजाब में ...": who sits abroad, not where it happened */
const SITS_THERE = next('में\\s+(?:बैठे|बैठा|बैठी|बैठकर|छिपे|छिपा|छिपकर|मौजूद|रह|रहने|रहकर|बसे)')

interface Hit { at: number; end: number; as: string | null; abroad?: boolean; inIt?: boolean; rightIn?: boolean; ofIt?: boolean }

/**
 * A Hindi text with India's states and towns in English, as the place-finder knows them (local-names.ts, withLocalNames).
 * The place-finder takes the first place a text names, so a name that only leads to the place is left out ("…"):
 * a state before its own town ("यूपी के सहारनपुर में", "बिहार न्यूज मुजफ्फरपुर में"), and where someone is from, when the
 * story is set elsewhere ("महाराष्ट्र की महिला की गोवा में मौत", "कनाडा में पंजाब के युवक की हत्या").
 */
export function hindiPlaces(text: string): string {
  const spelt = hindiPlain(text)
  const plain = spelt.replace(PAPERS, '…').replace(INDIAS, 'India')
  const hits: Hit[] = []
  for (const m of plain.matchAll(NAMES)) {
    const at = m.index ?? 0, end = at + m[0].length
    const rule = RULES[m[0]]
    const as = ENGLISH.get(m[0]) ?? ''
    const name = rule ? rule({ before: plain.slice(Math.max(0, at - 40), at), after: plain.slice(end, end + 60), text: plain }, as) : as
    if (name) hits.push({ at, end, as: BESIDE.test(plain.slice(end, end + 30)) ? '…' : name })
  }
  if (/[A-Za-z]{2}/.test(plain)) {
    for (const m of plain.matchAll(LATIN_NAMES)) {
      const name = /^\p{Lu}/u.test(m[0]) ? latin.get(m[0].toLowerCase()) : undefined
      if (name) hits.push({ at: m.index ?? 0, end: (m.index ?? 0) + m[0].length, as: name })
    }
  }
  if (!hits.length) return plain === spelt ? text : plain
  for (const m of plain.matchAll(ABROAD_NAMES)) hits.push({ at: m.index ?? 0, end: (m.index ?? 0) + m[0].length, as: null, abroad: true })
  hits.sort((a, b) => a.at - b.at)
  hits.forEach((h, i) => {
    const after = plain.slice(h.end, Math.min(hits[i + 1]?.at ?? plain.length, h.end + 60))
    h.inIt = IN_IT.test(after)
    h.rightIn = RIGHT_IN_IT.test(after)
    h.ofIt = !h.inIt && OF_IT.test(after)
  })
  const indias = hits.filter(h => !h.abroad && h.as !== '…')
  const out = new Set<Hit>(hits.filter(h => h.abroad && SITS_THERE.test(plain.slice(h.end, h.end + 40))))
  // a state before a town of its own
  hits.forEach((h, i) => {
    const then = hits[i + 1]
    if (h.as && STATE_NAMES.has(h.as) && then?.as && STATE_OF.get(then.as) === h.as.replace(', India', '')) out.add(h)
  })
  // set in another country, with only people or things of India's places
  const set = hits.find(h => h.abroad && h.rightIn && !out.has(h))
  if (set && !indias.some(h => h.inIt)) for (const h of indias) if (h.ofIt) out.add(h)
  // of one Indian place, set in another, in the same clause
  for (const h of indias) {
    if (out.has(h)) continue
    const there = h.ofIt ? indias.find(x => x.at > h.at && x.rightIn && !/[,:;|।?!]/u.test(plain.slice(h.end, x.at))) : undefined
    if (!there) break
    out.add(h)
  }
  let done = '', from = 0
  for (const h of hits) {
    if ((h.abroad && !out.has(h)) || h.at < from) continue
    done += plain.slice(from, h.at) + (out.has(h) ? '…' : h.as)
    from = h.end
  }
  return done + plain.slice(from)
}

// ── The state a Hindi outlet files a story under, in its web address (Dec 16, 2026) ────────────────────────────────

/**
 * Town pages the outlets spell another way than the English name here ("shrawasti", "raebareli", "sidharth-nagar")
 */
const SPELT: ReadonlyArray<readonly [state: string, slugs: string]> = [
  ['Uttar Pradesh', 'allahabad=Prayagraj, faizabad=Ayodhya, sidharth-nagar=Siddharthnagar, sidharthnagar=Siddharthnagar, siddharth-nagar=Siddharthnagar, '
    + 'raebareli=Rae Bareli, raibareli=Rae Bareli, shrawasti=Shravasti, bulandshahar=Bulandshahr, badaun=Budaun, gautam-budh-nagar=Greater Noida, '
    + 'gautam-buddha-nagar=Greater Noida, lakhimpur=Lakhimpur Kheri, kheri=Lakhimpur Kheri, ambedkarnagar=Ambedkar Nagar, santkabirnagar=Sant Kabir Nagar, '
    + 'sant-kabirnagar=Sant Kabir Nagar, sant-ravidas-nagar=Bhadohi, maharajgang=Maharajganj, kaushambhi=Kaushambi, pratapgarh-up=Pratapgarh, hamirpur-up=Hamirpur'],
  ['Bihar', 'jahanabad=Jehanabad, shekhapura=Sheikhpura, purnea=Purnia, ara=Arrah, chhapra=Chapra, biharsharif=Bihar Sharif, bhabhua=Kaimur, champaran-east=East Champaran, '
    + 'champaran-west=West Champaran, purvi-champaran=East Champaran, paschim-champaran=West Champaran'],
  ['Jharkhand', 'kodarma=Koderma, sahebganj=Sahibganj, hazaribag=Hazaribagh, saraikela=Seraikela, saraikela-kharsawan=Seraikela, east-singhbhum=Jamshedpur, '
    + 'west-singhbhum=Chaibasa, daltonganj=Medininagar'],
  ['Madhya Pradesh', 'hoshangabad=Narmadapuram, ashok-nagar=Ashoknagar, narsimhapur=Narsinghpur, dr-ambedkar-nagar=Mhow, nagda=Ujjain'],
  ['Rajasthan', 'sriganganagar=Sri Ganganagar, ganganagar=Sri Ganganagar, salumber=Salumbar, jalor=Jalore, chittaurgarh=Chittorgarh, sawaimadhopur=Sawai Madhopur, '
    + 'pratapgarh-raj=Pratapgarh, pratapgarh-rajasthan=Pratapgarh, bassi=Jaipur'],
  ['Haryana', 'gurgaon=Gurugram, yamuna-nagar=Yamunanagar, mewat=Nuh, sonepat=Sonipat, hissar=Hisar'],
  ['Punjab', 'ropar=Rupnagar, sas-nagar=Mohali, tarntaran=Tarn Taran, ferozepur=Firozpur, sbs-nagar=Nawanshahr, shri-muktsar-sahib=Muktsar, sri-muktsar-sahib=Muktsar'],
  ['Himachal Pradesh', 'hamirpur-hp=Hamirpur, bilaspur-hp=Bilaspur, rampur-bushahar=Rampur, rampur-bushahr=Rampur, sirmour=Sirmaur, dharmshala=Dharamsala, '
    + 'dharamshala=Dharamsala, lahaul-spiti=Lahaul and Spiti, lahul-spiti=Lahaul and Spiti'],
  ['Uttarakhand', 'us-nagar=Udham Singh Nagar, udhamsinghnagar=Udham Singh Nagar, udhamsingh-nagar=Udham Singh Nagar, pauri-garhwal=Pauri, tehri-garhwal=Tehri, new-tehri=Tehri'],
  ['Chhattisgarh', 'balodabazar=Baloda Bazar, janjgir-champa=Janjgir, kabirdham=Kawardha, surguja=Ambikapur, sarguja=Ambikapur, koriya=Baikunthpur, jagdalpur-bastar=Jagdalpur'],
]
for (const [state, slugs] of SPELT) {
  for (const pair of slugs.split(', ')) {
    const [slug, town] = pair.split('=') as [string, string]
    const as = SLUGS.get(state)?.get(slugOf(town))
    if (as) addSlug(state, slug, as)
  }
}

/**
 * The districts of Karnataka, Kerala, Maharashtra and Gujarat by the slugs their own outlets put in a story's address, for
 * the Kannada, Malayalam, Marathi and Gujarati papers (Dec 16, 2026; Devon, 5:32 PM ET: "Read the place from the web
 * address ... For our Kannada, Malayalam, Marathi and Gujarati papers, as we now do for Hindi"): the towns the gazetteer
 * knows that the lists above leave out, and the old names ("bellary", "trivandrum", "baroda"). A district whose town the
 * gazetteer doesn't know is read as its state ("hassan", "kolar"), and a town as its district's ("karad" is Satara's).
 */
const ADDRESS_TOWNS: ReadonlyArray<readonly [state: string, slugs: string]> = [
  ['Karnataka', 'bengaluru-urban=Bengaluru, bengaluru-rural=Bengaluru, bangalore=Bengaluru, bangalore-urban=Bengaluru, '
    + 'bangalore-rural=Bengaluru, bellary=Ballari, belgaum=Belagavi, gulbarga=Kalaburagi, mysore=Mysuru, shimoga=Shivamogga, '
    + 'mangalore=Mangaluru, dakshina-kannada=Mangaluru, hubli=Hubballi, hubballi-dharwad=Hubballi, dharwad=Hubballi, '
    + 'davanagere=Davangere, bidar=Bidar, mandya=Mandya, raichur=Raichur, tumakuru=Tumakuru, tumkur=Tumakuru, bijapur=Vijayapura, '
    + 'hosapete=Hosapete, hospet=Hosapete, vijayanagara=Hosapete, bagalkot=Karnataka, bagalkote=Karnataka, chamarajanagar=Karnataka, '
    + 'chamarajanagara=Karnataka, chikkaballapur=Karnataka, chikkaballapura=Karnataka, chikkamagaluru=Karnataka, '
    + 'chikmagalur=Karnataka, chitradurga=Karnataka, gadag=Karnataka, hassan=Karnataka, haveri=Karnataka, kodagu=Karnataka, '
    + 'madikeri=Karnataka, kolar=Karnataka, koppal=Karnataka, ramanagara=Karnataka, ramanagar=Karnataka, uttara-kannada=Karnataka, '
    + 'karwar=Karnataka, yadgir=Karnataka, yadagiri=Karnataka, yadagir=Karnataka, dakshinakannada=Mangaluru, dharawad=Hubballi, '
    + 'uttarakannada=Karnataka, bengaluru-city=Bengaluru, bangalore-city=Bengaluru, chikka-ballapur=Karnataka, koppala=Karnataka'],
  ['Kerala', 'ernakulam=Ernakulam, pathanamthitta=Pathanamthitta, kasaragod=Kasaragod, kasargod=Kasaragod, '
    + 'trivandrum=Thiruvananthapuram, alleppey=Alappuzha, cochin=Kochi, calicut=Kozhikode, palghat=Palakkad, trichur=Thrissur, '
    + 'quilon=Kollam, cannanore=Kannur, kalpetta=Wayanad, thodupuzha=Idukki'],
  ['Maharashtra', 'aurangabad=Chhatrapati Sambhajinagar, sambhajinagar=Chhatrapati Sambhajinagar, '
    + 'osmanabad=Dharashiv, ahmednagar=Ahilyanagar, ahmadnagar=Ahilyanagar, nasik=Nashik, pcmc=Pimpri-Chinchwad, '
    + 'pimpri=Pimpri-Chinchwad, mumbai-city=Mumbai, mumbai-suburban=Mumbai, malegaon=Malegaon, kalyan=Kalyan, alibag=Raigad, '
    + 'karad=Satara, ichalkaranji=Kolhapur, buldana=Buldhana, gondiya=Gondia, chandrpur=Chandrapur, sangali=Sangli, yevatmal=Yavatmal'],
  // Dec 16, 2026, night (Devon, 7:24 PM ET: "Can you do it tonight? If the server can handle it", the Telugu and Tamil papers)
  ['Tamil Nadu', 'ariyalur=Tamil Nadu, chengalpattu=Tamil Nadu, chennai=Chennai, kovai=Coimbatore, cuddalore=Cuddalore, '
    + 'dharmapuri=Tamil Nadu, dindigul=Dindigul, erode=Tamil Nadu, kallakurichi=Tamil Nadu, kancheepuram=Kanchipuram, '
    + 'kanniyakumari=Kanyakumari, nagercoil=Nagercoil, krishnagiri=Tamil Nadu, hosur=Tamil Nadu, mayiladuthurai=Tamil Nadu, '
    + 'nagapattinam=Tamil Nadu, nagai=Tamil Nadu, namakkal=Tamil Nadu, nilgiris=Tamil Nadu, the-nilgiris=Tamil Nadu, '
    + 'ooty=Tamil Nadu, perambalur=Tamil Nadu, pudukkottai=Tamil Nadu, pudukottai=Tamil Nadu, ramanathapuram=Tamil Nadu, '
    + 'ramnad=Tamil Nadu, ranipet=Tamil Nadu, sivaganga=Tamil Nadu, sivagangai=Tamil Nadu, tenkasi=Tamil Nadu, thanjavur=Thanjavur, '
    + 'tanjore=Thanjavur, theni=Tamil Nadu, thoothukudi=Tuticorin, trichy=Tiruchirappalli, tiruchi=Tiruchirappalli, '
    + 'thirunelveli=Tirunelveli, nellai=Tirunelveli, tirupattur=Tamil Nadu, thirupattur=Tamil Nadu, tirupathur=Tamil Nadu, '
    + 'tirupur=Tiruppur, thiruppur=Tiruppur, tiruvallur=Tamil Nadu, thiruvallur=Tamil Nadu, tiruvannamalai=Tiruvannamalai, '
    + 'thiruvannamalai=Tiruvannamalai, tiruvarur=Tamil Nadu, thiruvarur=Tamil Nadu, viluppuram=Tamil Nadu, villupuram=Tamil Nadu, '
    + 'virudhunagar=Tamil Nadu, kumbakonam=Kumbakonam'],
  ['Puducherry', 'puducherry=Puducherry, pondicherry=Puducherry, karaikal=Puducherry'],
  ['Andhra Pradesh', 'alluri-sitharama-raju=Andhra Pradesh, anakapalli=Andhra Pradesh, anantapur=Andhra Pradesh, '
    + 'anantapuramu=Andhra Pradesh, ananthapuramu=Andhra Pradesh, annamayya=Andhra Pradesh, bapatla=Andhra Pradesh, '
    + 'chittoor=Andhra Pradesh, east-godavari=Rajahmundry, rajahmundry=Rajahmundry, rajamahendravaram=Rajahmundry, '
    + 'konaseema=Andhra Pradesh, eluru=Andhra Pradesh, kakinada=Kakinada, krishna=Machilipatnam, machilipatnam=Machilipatnam, '
    + 'nandyal=Nandyal, ntr=Vijayawada, palnadu=Andhra Pradesh, parvatipuram-manyam=Andhra Pradesh, '
    + 'parvathipuram-manyam=Andhra Pradesh, prakasam=Ongole, ongole=Ongole, nellore=Nellore, sps-nellore=Nellore, '
    + 'sri-sathya-sai=Andhra Pradesh, srikakulam=Srikakulam, vizag=Visakhapatnam, visakha=Visakhapatnam, vizianagaram=Vizianagaram, '
    + 'west-godavari=Andhra Pradesh, ysr-kadapa=Andhra Pradesh, kadapa=Andhra Pradesh, amaravati=Amaravati, '
    + 'amaravati-krishna=Andhra Pradesh'],
  ['Telangana', 'adilabad=Adilabad, bhadradri-kothagudem=Telangana, badradri-kothagudem=Telangana, kothagudem=Telangana, '
    + 'hanumakonda=Telangana, hanamkonda=Telangana, jagtial=Telangana, jagityal=Telangana, jangaon=Telangana, '
    + 'jayashankar-bhupalpally=Telangana, jogulamba-gadwal=Telangana, kamareddy=Telangana, kumuram-bheem-asifabad=Telangana, '
    + 'mahabubabad=Telangana, mahabubnagar=Telangana, mahbubnagar=Telangana, mancherial=Telangana, medak=Telangana, '
    + 'medchal=Telangana, medchal-malkajgiri=Telangana, mulugu=Telangana, nagarkurnool=Telangana, nalgonda=Telangana, '
    + 'narayanpet=Telangana, nirmal=Telangana, peddapalli=Telangana, rajanna-sircilla=Telangana, sircilla=Telangana, '
    + 'rangareddy=Telangana, ranga-reddy=Telangana, sangareddy=Telangana, siddipet=Telangana, suryapet=Telangana, '
    + 'vikarabad=Telangana, wanaparthy=Telangana, yadadri=Telangana, yadadri-bhuvanagiri=Telangana'],
  ['Gujarat', 'baroda=Vadodara, ahmadabad=Ahmedabad, amdavad=Ahmedabad, kachchh=Kutch, kachh=Kutch, mahesana=Mehsana, '
    + 'panchmahal=Godhra, panchmahals=Godhra, gir-somnath=Somnath, palanpur=Banaskantha, gandhidham=Kutch, kheda=Gujarat, '
    + 'nadiad=Gujarat, sabarkantha=Gujarat, himmatnagar=Gujarat, aravalli=Gujarat, modasa=Gujarat, mahisagar=Gujarat, '
    + 'botad=Gujarat, chhota-udaipur=Gujarat, devbhoomi-dwarka=Gujarat, dwarka=Gujarat, narmada=Gujarat, tapi=Gujarat, '
    + 'dang=Gujarat, dangs=Gujarat, patan=Gujarat, veraval=Somnath'],
  // Dec 18, 2026, the Bengali papers (bengaliAddressPlace): the districts by their own and their old names, and Kolkata's
  // parts. The coal mine at Chinakuri, in Kulti, is Asansol's (the Hindi names say so too)
  ['West Bengal', 'kulti=Asansol, chinakuri=Asansol, burdwan=Bardhaman, purba-bardhaman=Bardhaman, purba-burdwan=Bardhaman, '
    + 'east-burdwan=Bardhaman, paschim-bardhaman=Asansol, paschim-burdwan=Asansol, west-burdwan=Asansol, midnapore=Medinipur, '
    + 'medinipur=Medinipur, paschim-medinipur=Medinipur, west-midnapore=Medinipur, purba-medinipur=Tamluk, east-midnapore=Tamluk, '
    + 'coochbehar=Cooch Behar, uttar-dinajpur=Raiganj, north-dinajpur=Raiganj, dakshin-dinajpur=Balurghat, '
    + 'south-dinajpur=Balurghat, shantiniketan=Santiniketan, krishnanagar=Krishnanagar, haldia=Haldia, berhampore=Baharampur, '
    + 'calcutta=Kolkata, salt-lake=Kolkata, saltlake=Kolkata, bidhannagar=Kolkata, new-town=Kolkata, newtown=Kolkata, '
    + 'dum-dum=Kolkata, dumdum=Kolkata'],
]
for (const [state, slugs] of ADDRESS_TOWNS) {
  for (const pair of slugs.split(', ')) {
    const [slug, town] = pair.split('=') as [string, string]
    const as = SLUGS.get(state)?.get(slugOf(town)) ?? town
    if (as !== state && !STATE_OF.has(as)) STATE_OF.set(as, state)
    addSlug(state, slug, as)
  }
}
/** A region's page between the state and the district ("/maharashtra/vidarbha/nagpur/..."): the district is after it */
const REGION_PAGES = new Set(['vidarbha', 'marathwada', 'konkan', 'kokan', 'khandesh', 'paschim-maharashtra', 'uttar-maharashtra',
  'western-maharashtra', 'north-maharashtra', 'saurashtra', 'madhya-gujarat', 'uttar-gujarat', 'dakshin-gujarat', 'south-gujarat',
  'north-gujarat', 'central-gujarat', 'karavali', 'malnad', 'malenadu', 'kalyana-karnataka', 'kittur-karnataka', 'north-karnataka'])

/** A state's page in an address, by its slug; "new-delhi" and "delhi-ncr" are Delhi's */
const STATE_PAGES = new Map<string, string>([
  ...STATES.map(([name]) => [slugOf(name.replace(', India', '')), name] as [string, string]),
  ['delhi', 'New Delhi'], ['delhi-ncr', 'New Delhi'], ['chhattishgarh', 'Chhattisgarh'], ['uttrakhand', 'Uttarakhand'], ['himachal', 'Himachal Pradesh'], ['jammu-kashmir', 'Jammu and Kashmir'],
  ['up', 'Uttar Pradesh'], ['mp', 'Madhya Pradesh'], ['cg', 'Chhattisgarh'], ['orissa', 'Odisha'],
])
/** ETV Bharat's letters for a state, at the end of a story's address */
const ETV_STATES: Readonly<Record<string, string>> = { up: 'Uttar Pradesh', br: 'Bihar', gj: 'Gujarat', ka: 'Karnataka', kl: 'Kerala', mh: 'Maharashtra' }
/** A state by its plain name, as withLocalNames writes it ("Punjab, India", for Pakistan has one too) */
const STATE_AS = new Map(STATES.map(([name]) => [name.replace(', India', ''), name] as const))
/** Pages an address may name before the state: "/local/uttar-pradesh/...", "/video/himachal-pradesh/una/..." */
const BEFORE_STATE = new Set(['local', 'state', 'state-local', 'video', 'video-shots', 'photo-gallery', 'india', 'metro'])
/** The towns around Delhi that the Delhi pages carry too */
const AROUND_DELHI = new Set(['Ghaziabad', 'Noida', 'Greater Noida', 'Gurugram', 'Faridabad', 'Hapur, Uttar Pradesh'])
/**
 * Each state's capital: an outlet files the whole state's news from its office there ("/bihar/patna-city-...", "/rajasthan/jaipur/..."),
 * so that page stands for the state. Dainik Bhaskar's local pages name the part of town, so there the capital is meant
 */
const CAPITAL_PAGES = new Set(['Lucknow', 'Patna', 'Ranchi', 'Bhopal', 'Jaipur', 'Raipur', 'Dehradun', 'Shimla', 'Mumbai', 'Kolkata', 'Ahmedabad', 'Gandhinagar', 'Chandigarh'])

/** The state, and the town where it says one, that a Hindi outlet's web address files a story under; `as` as withLocalNames writes it */
export function hindiAddressPlace(link: string, cityIsTown = false): { state: string; as: string } | null {
  let host = '', parts: string[] = []
  try {
    const url = new URL(link)
    host = url.hostname.replace(/^www\./, '')
    parts = decodeURIComponent(url.pathname).toLowerCase().split('/').filter(Boolean)
  } catch { return null }
  // a news brief is many stories and no one place: Divya Bhaskar's national morning brief sits on its Gujarat page
  // ("/local/gujarat/news/divya-bhaskar-morning-news-brief-pm-modi-brussels-...", Dec 16, 2026)
  if (parts.some(part => /(?:morning|evening|news)-brief/.test(part))) return null
  const filed = (state: string, town: string | undefined, exact = false) =>
    ({ state, as: town && (exact || cityIsTown || !CAPITAL_PAGES.has(town)) ? town : state })

  // a town's own page: its state too when only one state has such a town
  const townPage = (page: string, states = [...SLUGS.keys()]) => {
    const found = states.filter(state => SLUGS.get(state)!.has(page))
    return found.length === 1 ? filed(STATE_AS.get(found[0]!) ?? found[0]!, SLUGS.get(found[0]!)!.get(page)) : null
  }

  // Patrika has a page for each town ("/jhabua-news/..."), most of them in four states
  if (host === 'patrika.com') {
    const page = /^([a-z-]+)-news$/.exec(parts[0] ?? '')?.[1]
    if (!page) return null
    if (STATE_PAGES.has(page)) return filed(STATE_PAGES.get(page)!, undefined)
    return townPage(page, ['Rajasthan', 'Madhya Pradesh', 'Chhattisgarh', 'Uttar Pradesh']) ?? townPage(page)
  }
  // ETV Bharat ends the address with the state's letters and the date ("/hi/state/...-ups26121603231", "/gu/state/...-gjs...")
  if (host === 'etvbharat.com') {
    const code = parts[1] === 'state' ? /-(up|br|gj|ka|kl|mh)s\d{6,}$/.exec(parts[2] ?? '')?.[1] : undefined
    return code ? filed(ETV_STATES[code]!, undefined) : null
  }
  // The Kannada, Malayalam, Marathi and Gujarati papers' own pages (Dec 16, 2026): a district's page ("vijayavani.net/
  // district/hassan/...", "mathrubhumi.com/thrissur/news/...", "gujaratsamachar.com/news/baroda/...", "esakal.com/
  // uttar-maharashtra/nashik/...") or the state's ("varthabharati.in/state/...", "prajavani.net/news/karnataka-news/...")
  const inState = (state: string, page: string | undefined) =>
    !page ? null : STATE_PAGES.get(page) === state ? filed(state, undefined) : townPage(page, [state])
  const leading = (states: string[], page: string) => {
    if (!page) return null
    const own = STATE_PAGES.get(page)
    if (own && states.includes(own)) return filed(own, undefined)
    let best = '', at = ''
    for (const state of states) {
      for (const slug of SLUGS.get(state)?.keys() ?? []) if ((page === slug || page.startsWith(`${slug}-`)) && slug.length > best.length) { best = slug; at = state }
    }
    return best ? filed(STATE_AS.get(at) ?? at, SLUGS.get(at)!.get(best)) : null
  }
  switch (host) {
    case 'vijayavani.net': return parts[0] === 'district' ? inState('Karnataka', parts[1]) : null
    case 'prajavani.net':
      return parts[0] === 'district' ? inState('Karnataka', parts[1])
        : parts[0] === 'news' && parts[1] === 'karnataka-news' ? filed('Karnataka', undefined) : null
    case 'varthabharati.in': return inState('Karnataka', parts[0] === 'state' ? 'karnataka' : parts[0])
    case 'vijaykarnataka.com': return parts[0] === 'news' ? inState('Karnataka', parts[1]) : null
    case 'mathrubhumi.com': return inState('Kerala', parts[0])
    case 'asianetnews.com': return parts[0] === 'kerala-news' ? filed('Kerala', undefined) : null
    case 'gujaratsamachar.com': return parts[0] === 'news' ? inState('Gujarat', parts[1]) : null
    // Telugu papers (Dec 16, 2026, night): "eenadu.net/telugu-news/districts/nellore-news/...", "andhrajyothy.com/2026/
    // telangana/hyderabad/...", "ntnews.com/khammam/badradri-kothagudem/..." (a district's sub-district page before the story)
    case 'eenadu.net':
      if (parts[0] !== 'telugu-news') return null
      return parts[1] === 'districts' ? leading(['Andhra Pradesh', 'Telangana', 'Karnataka'], (parts[2] ?? '').replace(/-news$/, ''))
        : parts[1] === 'telangana' || parts[1] === 'andhra-pradesh' ? filed(STATE_PAGES.get(parts[1])!, undefined) : null
    case 'andhrajyothy.com': {
      const state = STATE_PAGES.get(parts[1] ?? '')
      if (state !== 'Andhra Pradesh' && state !== 'Telangana') return null
      return (parts.length > 3 ? townPage(parts[2]!, [state]) : null) ?? filed(state, undefined)
    }
    case 'ntnews.com':
      if (parts[0] === 'telangana') return filed('Telangana', undefined)
      if (parts[0] === 'andhrapradesh-news') return filed('Andhra Pradesh', undefined)
      if (parts.length > 2 && !/\d$/.test(parts[1] ?? '')) return townPage(parts[0]!, ['Telangana']) ? (townPage(parts[1]!, ['Telangana']) ?? filed('Telangana', undefined)) : null
      return townPage(parts[0] ?? '', ['Telangana'])
    case '10tv.in': return parts[0] === 'telugu-news' && (parts[1] === 'telangana' || parts[1] === 'andhra-pradesh') ? filed(STATE_PAGES.get(parts[1])!, undefined) : null
    // Tamil papers: "dinamalar.com/news/tamil-nadu-district-news-salem/...", "dinakaran.com/district/salem_171226_1/",
    // "dinamani.com/all-editions/edition-chennai/thirupattur/..." (an edition's district; the Delhi edition's is Delhi's)
    case 'dinamalar.com': {
      if (parts[0] !== 'news') return null
      const district = /^tamil-nadu-district-news-(.+)$/.exec(parts[1] ?? '')?.[1]
      if (district) return townPage(district, ['Tamil Nadu']) ?? filed('Tamil Nadu', undefined)
      return parts[1] === 'tamil-nadu-news' ? filed('Tamil Nadu', undefined) : parts[1] === 'puducherry' ? filed('Puducherry', undefined) : null
    }
    case 'dinakaran.com':
      if (parts[0] === 'district') return townPage((parts[1] ?? '').split('_')[0]!, ['Tamil Nadu']) ?? filed('Tamil Nadu', undefined)
      return parts[0] === 'news' && parts[1] === 'tamilnadu_news' ? filed('Tamil Nadu', undefined) : null
    case 'dinamani.com':
      if (parts[0] === 'all-editions' && /^edition-/.test(parts[1] ?? '')) {
        if (parts[1] === 'edition-new-delhi') return parts[2] === 'newdelhi' ? filed('New Delhi', undefined) : null
        return (parts.length > 3 ? townPage(parts[2]!, ['Tamil Nadu', 'Puducherry']) : null) ?? filed('Tamil Nadu', undefined)
      }
      // its own district pages too ("/virudhunagar/2026/dec/16/...", "/newdelhi/2026/dec/16/...")
      return parts[0] === 'tamilnadu' ? filed('Tamil Nadu', undefined) : parts[0] === 'newdelhi' ? filed('New Delhi', undefined)
        : parts.length > 1 ? townPage(parts[0] ?? '', ['Tamil Nadu', 'Puducherry']) : null
    // Maalai Malar's "/news/tamilnadu/" and Mana Telangana's "/telangana-breaking-news/" are not: they carried Kashmir's, Madhya
    // Pradesh's, a film's and the banks' news on Dec 16
    case 'dailythanthi.com': case 'hindutamil.in':
      return parts[0] === 'news' && parts[1] === 'tamilnadu' ? filed('Tamil Nadu', undefined) : null
    case 'maalaimalar.com': case 'manatelangana.news': return null
    case 'polimernews.com': return parts[0] === 'tamilnadunews' || parts[0] === 'districtnews' ? filed('Tamil Nadu', undefined) : null
    case 'esakal.com': case 'saamtv.esakal.com':
      // a region's desk is the state's: "/uttar-maharashtra/nashik/..." is Nashik's office, and it files Dhule's, Jalgaon's and
      // Nandurbar's news too ("dhule-ambedkar-bus-station-protest", "shrirpur-science-exhibition-winners"); "/maharashtra/..." as
      // every outlet's, below
      if (parts[0] !== 'maharashtra') {
        return REGION_PAGES.has(parts[0] ?? '') || parts[0] === 'mumbai-pune' ? filed('Maharashtra', undefined) : inState('Maharashtra', parts[0])
      }
  }
  for (let i = 0; i < Math.min(3, parts.length - 1); i++) {
    const state = STATE_PAGES.get(parts[i]!)
    if (!state) {
      if (BEFORE_STATE.has(parts[i]!)) continue
      // Amar Ujala's and Navbharat Times' city pages ("/video/gorakhpur/...", "/metro/mumbai/...")
      return host === 'amarujala.com' || parts[i - 1] === 'metro' ? townPage(parts[i]!) : null
    }
    // IBC24 files the national news agency's stories from its Mumbai office under Maharashtra, wherever they are
    if (host === 'ibc24.in' && state === 'Maharashtra') return null
    const page = parts.slice(i + 1).find(x => x !== 'story' && x !== 'news' && !REGION_PAGES.has(x)) ?? ''
    if (state === 'New Delhi') {
      const near = [...AROUND_DELHI].find(town => page === slugOf(town.split(',')[0]!) || (page === 'gurgaon' && town === 'Gurugram'))
      return near ? { state: STATE_OF.get(near)!, as: near } : filed(state, undefined)
    }
    // Jagran files Punjab's and Haryana's from their shared capital ("/punjab/chandigarh-haryana-cet-..."); Amar Ujala's
    // "/punjab/chandigarh-punjab/..." is the state's own page
    if (/^chandigarh-(?!punjab$|haryana$)/.test(page)) return { state: 'Chandigarh', as: 'Chandigarh' }
    let best = ''
    for (const slug of SLUGS.get(state.replace(', India', ''))?.keys() ?? []) {
      if ((page === slug || page.startsWith(`${slug}-`)) && slug.length > best.length) best = slug
    }
    return filed(state, best ? SLUGS.get(state.replace(', India', ''))!.get(best) : undefined, host === 'bhaskar.com')
  }
  return null
}

const SHOWN_STATE = new Map<string, string>()
for (const [as, state] of STATE_OF) SHOWN_STATE.set((towns[as.toLowerCase()]?.name ?? as).toLowerCase(), STATE_AS.get(state) ?? state)
for (const [name] of STATES) SHOWN_STATE.set(name.replace(', India', '').toLowerCase(), name)
for (const [shown, state] of [['delhi', 'New Delhi'], ['bangalore', 'Karnataka'], ['hyderabad, india', 'Telangana']] as const) SHOWN_STATE.set(shown, state)

const SHARED_CAPITAL = new Set(['Chandigarh', 'Punjab, India', 'Haryana'])

/** Whether a headline sets its story in another country ("कनाडा में पंजाबी युवक की हत्या") and in no place in India */
function setAbroad(title: string): boolean {
  const plain = hindiPlain(title)
  const after = (m: RegExpMatchArray) => plain.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 60)
  return [...plain.matchAll(ABROAD_NAMES)].some(m => RIGHT_IN_IT.test(after(m)) && !SITS_THERE.test(after(m)))
    && ![...plain.matchAll(NAMES)].some(m => IN_IT.test(after(m)))
}

/**
 * The place to pin a Hindi outlet's story at by its web address, as withLocalNames writes it; null to keep the one its words
 * gave (`shown`, its name on the map, and its country). `overTown` when they name a town in another state: the caller keeps
 * that one if the two are close. Of 2,509 Hindi stories of Dec 13 to 16, 1,583 have a state in their address. Read by hand:
 * - 521 whose words name no place: the address's state was right for all but about seven (national stories, and one of Odisha's);
 * - where the words' place lies in that state, it stays, the closer one ("बारां में जीत-हार का काउंटडाउन");
 * - where the two differ (54), the address was right 48 times: the words name where somebody is from or goes, what the story is
 *   compared with ("केरल ... में बर्ड फ्लू के बाद एटा में अलर्ट", "पाकिस्तान से बेहतर है भारत का बासमती"), or a town's twin in
 *   another state ("फतेहपुर", in Rajasthan's Shekhawati).
 */
export function hindiFiledPlace(title: string, link: string, shown: string | null, country: string | null): { as: string; overTown: boolean } | null {
  const filed = hindiAddressPlace(link)
  if (!filed) return null
  if (country !== 'IN') return setAbroad(title) ? null : { as: filed.as, overTown: false }
  return filedInIndia(filed, shown)
}

/**
 * The same for a Kannada, Malayalam, Marathi or Gujarati paper (Dec 16, 2026): the place its address files a story under
 * when the words name no place, only India, or a place in another state. A country abroad that the words name stays (the
 * reader has no names in these scripts yet, so it can't tell a story set abroad from one only naming a country). The
 * address's town is the town, the state capital's too ("esakal.com/mumbai/...", "gujaratsamachar.com/news/ahmedabad/..."):
 * these papers' city pages are that city's news.
 */
export function regionalFiledPlace(link: string, shown: string | null, country: string | null): { as: string; overTown: boolean } | null {
  const filed = hindiAddressPlace(link, true)
  if (!filed) return null
  if (country === null) return { as: filed.as, overTown: false }
  if (country !== 'IN') return null
  // the words name only the state and the address its town: a small town the map has no point for ("வால்பாறை", Valparai, on
  // Dinamani's Coimbatore page)
  if ((shown ?? '').toLowerCase() === filed.state.replace(', India', '').toLowerCase() && filed.as !== filed.state) {
    return { as: filed.as, overTown: false }
  }
  return filedInIndia(filed, shown)
}

/** Bangladesh's divisions by their pages in its papers' addresses ("ajkerpatrika.com/bangladesh/barisal/..."), as their seats */
const BD_DIVISIONS: Readonly<Record<string, string>> = {
  dhaka: 'Dhaka', chattogram: 'Chittagong', chittagong: 'Chittagong', barisal: 'Barisal', barishal: 'Barisal', khulna: 'Khulna',
  rajshahi: 'Rajshahi', rangpur: 'Rangpur', sylhet: 'Sylhet', mymensingh: 'Mymensingh',
}
/** Bangladesh's districts by their pages ("ajkerpatrika.com/bangladesh/pirojpur/..."), as the map knows their towns */
const BD_DISTRICTS: Readonly<Record<string, string>> = Object.fromEntries((
  'gazipur=Gazipur, tangail=Tangail, narayanganj=Narayanganj, bogura=Bogura, bogra=Bogura, noakhali=Noakhali, sirajganj=Sirajganj, '
  + 'dinajpur=Dinajpur District, brahmanbaria=Brahmanbaria, kishoreganj=Kishoreganj, jashore=Jashore, jessore=Jashore, '
  + 'pabna=Pabna, naogaon=Naogaon, sunamganj=Sunamganj, chandpur=Chandpur District, narsingdi=Narsingdi, gaibandha=Gaibandha, '
  + 'jamalpur=Jamalpur District, habiganj=Habiganj, netrokona=Netrokona, netrakona=Netrokona, satkhira=Satkhira, '
  + 'faridpur=Faridpur District, kushtia=Kushtia, moulvibazar=Moulvibazar, maulvibazar=Moulvibazar, kurigram=Kurigram, '
  + 'jhenaidah=Jhenaidah, lakshmipur=Lakshmipur, laxmipur=Lakshmipur, natore=Natore, chapainawabganj=Chapai Nawabganj, '
  + 'chapai-nawabganj=Chapai Nawabganj, nilphamari=Nilphamari, feni=Feni, munshiganj=Munshiganj, bagerhat=Bagerhat, '
  + 'manikganj=Manikganj, patuakhali=Patuakhali, thakurgaon=Thakurgaon, sherpur=Sherpur District, lalmonirhat=Lalmonirhat, '
  + 'gopalganj=Gopalganj District, shariatpur=Shariatpur, madaripur=Madaripur, chuadanga=Chuadanga, panchagarh=Panchagarh, '
  + 'pirojpur=Pirojpur, magura=Magura, joypurhat=Joypurhat, barguna=Barguna, narail=Narail, meherpur=Meherpur, '
  + 'jhalokati=Jhalokati, jhalakathi=Jhalokati, rangamati=Rangamati, bandarban=Bandarban, khagrachhari=Khagrachhari, '
  + 'khagrachari=Khagrachhari, coxsbazar=Cox\'s Bazar, coxs-bazar=Cox\'s Bazar, cumilla=Comilla, comilla=Comilla, bhola=Bhola, '
  + 'rajbari=Rajbari'
).split(', ').map(pair => pair.split('=') as [string, string]))
/** Ei Samay's desks in West Bengal ("eisamay.com/west-bengal-news/bardhaman-news/..."): a district's, else the state's */
const EI_SAMAY_DESKS: Readonly<Record<string, string>> = {
  'kolkata-news': 'Kolkata', 'howrah-news': 'Howrah', 'hooghly-news': 'Hooghly, West Bengal',
  'bardhaman-news': 'Bardhaman, West Bengal', 'midnapore-news': 'Medinipur',
}

type BengaliFiled = { country: 'IN' | 'BD'; westBengal: boolean; as: string }

/** Where in a slug a place's own slug first stands as whole words ("central-forces-deployed-in-murshidabad-..."), or -1 */
function slugAt(page: string, slug: string): number {
  if (page === slug || page.startsWith(`${slug}-`)) return 0
  const at = page.indexOf(`-${slug}-`)
  return at >= 0 ? at + 1 : page.endsWith(`-${slug}`) ? page.length - slug.length : -1
}

/**
 * The place a Bengali paper's web address files a story under, where its page names one (Dec 18, 2026): Kolkata's, West
 * Bengal's or a district's ("tv9bangla.com/west-bengal/jalpaiguri/...", "eisamay.com/west-bengal-news/bardhaman-news/..."),
 * India's ("sangbadpratidin.in/india/...") or Bangladesh's or a division's ("ajkerpatrika.com/bangladesh/barisal/...").
 * On West Bengal's pages, the district or town the story's slug names first ("asansol-chinakuri-rescue-work-..."); on
 * India's, the state ("assam-to-get-new-land-policy-..."), by its whole name ("mp-kirti-azad-..." is a member of
 * parliament). Not the pages that name no place ("/national/", "/country/", "/saradesh/"): that a Bangladeshi paper's
 * national page is Bangladesh's is the reading of what means the country without naming it, which waits for Devon's word.
 */
export function bengaliAddressPlace(link: string): BengaliFiled | null {
  let host = '', parts: string[] = []
  try {
    const url = new URL(link)
    host = url.hostname.replace(/^www\./, '')
    parts = decodeURIComponent(url.pathname).toLowerCase().split('/').filter(Boolean)
  } catch { return null }
  if (parts.length < 2) return null
  const india = (as = 'India'): BengaliFiled => ({ country: 'IN', westBengal: false, as })
  const bangladesh = (as = 'Bangladesh'): BengaliFiled => ({ country: 'BD', westBengal: false, as })
  const westBengal = (as = 'West Bengal'): BengaliFiled => ({ country: 'IN', westBengal: true, as })
  // the first place a slug names among some places' own slugs; the longer where two start together ("north-24-parganas")
  const first = (page: string | undefined, slugs: Iterable<string>) => {
    let best = '', bestAt = Infinity
    for (const slug of slugs) {
      const at = page ? slugAt(page, slug) : -1
      if (at >= 0 && (at < bestAt || (at === bestAt && slug.length > best.length))) { best = slug; bestAt = at }
    }
    return best
  }
  const wb = SLUGS.get('West Bengal')!
  const inWestBengal = (...pages: Array<string | undefined>) => {
    for (const page of pages) {
      const slug = first(page, wb.keys())
      if (slug) return westBengal(wb.get(slug)!)
    }
    return westBengal()
  }
  const states = [...STATE_PAGES.keys()].filter(slug => slug.length > 3)
  const inIndia = (page: string | undefined) => {
    const state = STATE_PAGES.get(first(page, states))
    return state === 'West Bengal' ? inWestBengal(page) : india(state ?? 'India')
  }
  const [section, page] = parts as [string, string]
  switch (host) {
    case 'eisamay.com': {
      if (section === 'bangladesh-news') return bangladesh()
      if (section !== 'west-bengal-news' || parts.length < 3) return null
      const town = first(parts[2], wb.keys())
      return westBengal(town ? wb.get(town) : EI_SAMAY_DESKS[page])
    }
    // the Statesman's Kolkata page is the state's news ("state signs 2,500 MW deal", the cold "in several districts")
    case 'tv9bangla.com': case 'aajkaal.in': case 'kolkata24x7.in': case 'sangbadpratidin.in': case 'dainikstatesmannews.com':
      if (section === 'kolkata') return host === 'dainikstatesmannews.com' ? westBengal() : westBengal('Kolkata')
      if (section === 'west-bengal' || section === 'bengal') return inWestBengal(parts[2], page)
      if (section === 'india') return inIndia(page)
      return section === 'bangladesh' ? bangladesh() : null
    // ETV Bharat: the West Bengal desk's state news ends in its letters and the date ("/bn/state/...-wbs26121705505")
    case 'etvbharat.com':
      if (section !== 'bn') return null
      if (page === 'state' && /-wbs\d{6,}$/.test(parts[2] ?? '')) return inWestBengal(parts[2])
      return page === 'bharat' ? inIndia(parts[2]) : null
    case 'ajkerpatrika.com': case 'dailyamardesh.com':
      if (section === 'bangladesh') return bangladesh(BD_DIVISIONS[page] ?? BD_DISTRICTS[page])
      return (section === 'international' || section === 'world') && page === 'india' ? india() : null
    case 'bhorerkagoj.net':
      return section === 'capital' ? bangladesh('Dhaka') : BD_DIVISIONS[section] ?? BD_DISTRICTS[section] ? bangladesh(BD_DIVISIONS[section] ?? BD_DISTRICTS[section])
        : section === 'india' ? india() : null
    case 'prothomalo.com':
      if (section === 'bangladesh' || (section === 'video' && page === 'bangladesh')) return bangladesh(page === 'capital' ? 'Dhaka' : undefined)
      return section === 'world' && page === 'india' ? india() : null
    case 'bangla.bdnews24.com': return section === 'bangladesh' || section === 'samagrabangladesh' ? bangladesh() : null
    case 'banglanews24.com': return section === 'daily-chittagong' ? bangladesh('Chittagong') : null
    case 'channel24bd.tv': return section === 'capital' ? bangladesh('Dhaka') : section === 'chittagong24' ? bangladesh('Chittagong') : null
    case 'sarabangla.net': return section === 'bangladesh' ? bangladesh() : section === 'news' && page === 'capital' ? bangladesh('Dhaka') : null
  }
  return null
}

/**
 * The place to pin a Bengali paper's story at by its web address (Dec 18, 2026), as filedPlace uses it; null to keep the
 * one its words gave. Only where the words name no place, only the country the address names, or only West Bengal and
 * the address a part of it: a place the words name stays, for these papers' pages are their desks', not the stories'
 * places (Kolkata's carries the state's news, Bangladesh's a story of Dhaka's deputy high commissioner in Delhi).
 */
export function bengaliFiledPlace(link: string, shown: string | null, country: string | null): { as: string; overTown: boolean } | null {
  const filed = bengaliAddressPlace(link)
  if (!filed) return null
  if (country === null) return { as: filed.as, overTown: false }
  if (country !== filed.country) return null
  const name = (shown ?? '').toLowerCase()
  const onlyMore = name === (country === 'BD' ? 'bangladesh' : 'india') || (name === 'west bengal' && filed.westBengal)
  return onlyMore && filed.as.toLowerCase() !== name ? { as: filed.as, overTown: false } : null
}

function filedInIndia(filed: { state: string; as: string }, shown: string | null): { as: string; overTown: boolean } | null {
  const name = (shown ?? '').toLowerCase()
  const state = SHOWN_STATE.get(name)
  // only the country, or a party's or a court's seat ("BJP" reads as New Delhi, India)
  if (name === 'india' || name === 'new delhi, india') return { as: filed.as, overTown: false }
  // an Indian town this list doesn't hold: no telling which state it is in
  if (!state || state === filed.state) return null
  if (SHARED_CAPITAL.has(state) && SHARED_CAPITAL.has(filed.state) && (state === 'Chandigarh' || filed.state === 'Chandigarh')) return null
  return { as: filed.as, overTown: name === 'new delhi' || name !== state.replace(', India', '').toLowerCase() }
}
