/**
 * Cities and provinces named in Chinese, Japanese and Korean (Nov 20, 2026). The story matcher reads their country
 * names ("中国", "ロシア", "미국"), but not the places within: of 30,323 reports of 13 hours, the headlines of 17% of
 * those in Chinese and 13% in Japanese were linked to a place, though they name Taipei, Kaohsiung, Shanghai, Tokyo
 * or Osaka as often as a country. Chinese and Japanese write no spaces, so a name is read wherever it stands, the
 * longest first ("東京都" is Tokyo, not Kyoto); Korean names are read where no syllable comes before them ("세계대전",
 * a world war, is not Daejeon). Each with its English name as the gazetteer (or the newer list) spells it. Left out:
 * names that are as often a surname or a common word ("石川", "山口", "大分", "경기") and places the gazetteer doesn't
 * know (Guangdong, Sichuan, Hokkaido), and Kochi, whose English name is also the Indian city's;
 * "千葉", "秋田", "長野" and "岡山" are read only with 県 or 市.
 */

type Entry = [string, string]

// Chinese (both scripts) and Japanese kanji: read wherever they stand
const HAN: Entry[] = [
  // Taiwan
  ['台北', 'Taipei'], ['臺北', 'Taipei'], ['新北', 'New Taipei'], ['桃園', 'Taoyuan'], ['桃园', 'Taoyuan'], ['台中', 'Taichung'],
  ['臺中', 'Taichung'], ['台南', 'Tainan'], ['臺南', 'Tainan'], ['高雄', 'Kaohsiung'], ['基隆', 'Keelung'], ['新竹', 'Hsinchu'],
  ['嘉義', 'Chiayi'], ['嘉义', 'Chiayi'], ['花蓮', 'Hualien'], ['花莲', 'Hualien'], ['台東', 'Taitung'], ['臺東', 'Taitung'],
  ['台东', 'Taitung'], ['屏東', 'Pingtung'], ['屏东', 'Pingtung'], ['彰化', 'Changhua'], ['雲林', 'Yunlin'], ['云林', 'Yunlin'],
  ['苗栗', 'Miaoli'], ['澎湖', 'Penghu'], ['金門', 'Kinmen'], ['金门', 'Kinmen'],
  // mainland China, Hong Kong, Macau
  ['北京', 'Beijing'], ['上海', 'Shanghai'], ['广州', 'Guangzhou'], ['廣州', 'Guangzhou'], ['深圳', 'Shenzhen'], ['香港', 'Hong Kong'],
  ['澳门', 'Macau'], ['澳門', 'Macau'], ['天津', 'Tianjin'], ['重庆', 'Chongqing'], ['重慶', 'Chongqing'], ['成都', 'Chengdu'],
  ['武汉', 'Wuhan'], ['武漢', 'Wuhan'], ['杭州', 'Hangzhou'], ['南京', 'Nanjing'], ['西安', "Xi'an"], ['苏州', 'Suzhou'],
  ['蘇州', 'Suzhou'], ['浙江', 'Zhejiang'], ['江苏', 'Jiangsu'], ['江蘇', 'Jiangsu'], ['山东', 'Shandong'], ['山東', 'Shandong'],
  ['河南', 'Henan'], ['湖北', 'Hubei'], ['湖南', 'Hunan'], ['新疆', 'Xinjiang'], ['西藏', 'Tibet'], ['云南', 'Yunnan'],
  ['雲南', 'Yunnan'], ['海南', 'Hainan'], ['内蒙古', 'Inner Mongolia'], ['內蒙古', 'Inner Mongolia'], ['黑龙江', 'Heilongjiang'],
  ['黑龍江', 'Heilongjiang'], ['吉林', 'Jilin'], ['辽宁', 'Liaoning'], ['遼寧', 'Liaoning'], ['河北', 'Hebei'], ['山西', 'Shanxi'],
  ['陕西', 'Shaanxi'], ['陝西', 'Shaanxi'], ['甘肃', 'Gansu'], ['甘肅', 'Gansu'], ['贵州', 'Guizhou'], ['貴州', 'Guizhou'],
  ['广西', 'Guangxi'], ['廣西', 'Guangxi'], ['江西', 'Jiangxi'], ['安徽', 'Anhui'], ['宁夏', 'Ningxia'], ['寧夏', 'Ningxia'],
  ['青海', 'Qinghai'],
  // the provincial capitals and other large cities of mainland China (Dec 5, 2026: People's Daily's provincial
  // channels, read by the headline reader, name them more often than their province)
  ['济南', 'Jinan'], ['濟南', 'Jinan'], ['石家庄', 'Shijiazhuang'], ['石家莊', 'Shijiazhuang'], ['长沙', 'Changsha'],
  ['長沙', 'Changsha'], ['合肥', 'Hefei'], ['南宁', 'Nanning'], ['南寧', 'Nanning'], ['昆明', 'Kunming'], ['南昌', 'Nanchang'],
  ['福州', 'Fuzhou'], ['太原', 'Taiyuan'], ['乌鲁木齐', 'Urumqi'], ['烏魯木齊', 'Urumqi'], ['拉萨', 'Lhasa'], ['拉薩', 'Lhasa'],
  ['贵阳', 'Guiyang'], ['貴陽', 'Guiyang'], ['兰州', 'Lanzhou'], ['蘭州', 'Lanzhou'], ['呼和浩特', 'Hohhot'], ['哈尔滨', 'Harbin'],
  ['哈爾濱', 'Harbin'], ['长春', 'Changchun'], ['長春', 'Changchun'], ['海口', 'Haikou'], ['西宁', 'Xining'], ['西寧', 'Xining'],
  ['银川', 'Yinchuan'], ['銀川', 'Yinchuan'], ['郑州', 'Zhengzhou'], ['鄭州', 'Zhengzhou'], ['沈阳', 'Shenyang'],
  ['瀋陽', 'Shenyang'], ['沈陽', 'Shenyang'], ['大连', 'Dalian'], ['大連', 'Dalian'], ['青岛', 'Qingdao'], ['青島', 'Qingdao'],
  ['厦门', 'Xiamen'], ['廈門', 'Xiamen'], ['宁波', 'Ningbo'], ['寧波', 'Ningbo'], ['温州', 'Wenzhou'], ['溫州', 'Wenzhou'],
  // Dec 7, 2026 live read: Phoenix's fireworks-factory explosion in Pingxiang (Jiangxi) had no pin
  ['萍乡', 'Pingxiang'], ['萍鄉', 'Pingxiang'], ['无锡', 'Wuxi'], ['無錫', 'Wuxi'], ['佛山', 'Foshan'], ['东莞', 'Dongguan'],
  ['東莞', 'Dongguan'], ['珠海', 'Zhuhai'], ['唐山', 'Tangshan'], ['烟台', 'Yantai'], ['煙台', 'Yantai'], ['洛阳', 'Luoyang'],
  ['洛陽', 'Luoyang'], ['徐州', 'Xuzhou'], ['常州', 'Changzhou'], ['泉州', 'Quanzhou'], ['惠州', 'Huizhou'],
  // Dec 18, 2026 live read: People's Daily's provincial channels file stories as "city county: ..." ("昭通大关",
  // "曲靖师宗"), and their prefecture cities were not read, so the story fell to the channel's province or to a city
  // named only in passing; prefecture-level cities the gazetteer already holds (not 北海, the North Sea, nor 黄石,
  // Yellowstone, nor 日照, sunshine, nor 德州, Texas)
  ['玉溪', 'Yuxi'], ['保山', 'Baoshan'], ['楚雄', 'Chuxiong'], ['梧州', 'Wuzhou'], ['钦州', 'Qinzhou'], ['欽州', 'Qinzhou'],
  ['河池', 'Hechi'], ['上饶', 'Shangrao'], ['上饒', 'Shangrao'], ['新余', 'Xinyu'], ['荆州', 'Jingzhou'], ['荊州', 'Jingzhou'],
  ['十堰', 'Shiyan'], ['孝感', 'Xiaogan'], ['荆门', 'Jingmen'], ['荊門', 'Jingmen'], ['铜仁', 'Tongren'], ['銅仁', 'Tongren'],
  ['六盘水', 'Liupanshui'], ['六盤水', 'Liupanshui'], ['济宁', 'Jining'], ['濟寧', 'Jining'], ['泰安', 'Taian'],
  ['聊城', 'Liaocheng'], ['菏泽', 'Heze'], ['菏澤', 'Heze'], ['安阳', 'Anyang'], ['安陽', 'Anyang'], ['德阳', 'Deyang'],
  ['德陽', 'Deyang'], ['泸州', 'Luzhou'], ['瀘州', 'Luzhou'], ['乐山', 'Leshan'], ['樂山', 'Leshan'], ['南充', 'Nanchong'],
  ['遂宁', 'Suining'], ['遂寧', 'Suining'], ['自贡', 'Zigong'], ['自貢', 'Zigong'], ['攀枝花', 'Panzhihua'],
  ['沧州', 'Cangzhou'], ['滄州', 'Cangzhou'], ['廊坊', 'Langfang'], ['衡水', 'Hengshui'], ['承德', 'Chengde'],
  // Dec 27, 2026 live read: Guangxi's Ecological Civilization Forum "在广西贺州举行" sat at Beijing (China's centre),
  // since 贺州 was not read; more prefecture-level cities the gazetteer holds. Left out on purpose, words in their own
  // right or names shared with another city: 来宾 (guests), 三明 (sandwich 三明治), 清远, 中山 (Sun Yat-sen), 抚州 (Fuzhou),
  // 宿州 (Suzhou), 台州/泰州 (both Taizhou), 宜春, 金华, 黄山
  ['贺州', 'Hezhou'], ['賀州', 'Hezhou'], ['崇左', 'Chongzuo'], ['贵港', 'Guigang'], ['貴港', 'Guigang'],
  ['河源', 'Heyuan'], ['韶关', 'Shaoguan'], ['韶關', 'Shaoguan'], ['肇庆', 'Zhaoqing'], ['肇慶', 'Zhaoqing'],
  ['阳江', 'Yangjiang'], ['陽江', 'Yangjiang'], ['茂名', 'Maoming'], ['揭阳', 'Jieyang'], ['揭陽', 'Jieyang'],
  ['梅州', 'Meizhou'], ['潮州', 'Chaozhou'], ['云浮', 'Yunfu'], ['雲浮', 'Yunfu'], ['邵阳', 'Shaoyang'], ['邵陽', 'Shaoyang'],
  ['湘潭', 'Xiangtan'], ['郴州', 'Chenzhou'], ['怀化', 'Huaihua'], ['懷化', 'Huaihua'], ['娄底', 'Loudi'], ['婁底', 'Loudi'],
  ['张家界', 'Zhangjiajie'], ['張家界', 'Zhangjiajie'], ['黄冈', 'Huanggang'], ['黃岡', 'Huanggang'],
  ['咸宁', 'Xianning'], ['咸寧', 'Xianning'], ['随州', 'Suizhou'], ['隨州', 'Suizhou'], ['莆田', 'Putian'],
  ['龙岩', 'Longyan'], ['龍巖', 'Longyan'], ['宁德', 'Ningde'], ['寧德', 'Ningde'], ['漳州', 'Zhangzhou'],
  ['湖州', 'Huzhou'], ['丽水', 'Lishui'], ['麗水', 'Lishui'], ['衢州', 'Quzhou'], ['舟山', 'Zhoushan'],
  ['蚌埠', 'Bengbu'], ['阜阳', 'Fuyang'], ['阜陽', 'Fuyang'], ['安庆', 'Anqing'], ['安慶', 'Anqing'],
  ['淮南', 'Huainan'], ['亳州', 'Bozhou'], ['滁州', 'Chuzhou'], ['宿迁', 'Suqian'], ['宿遷', 'Suqian'],
  // Japan
  ['東京', 'Tokyo'], ['大阪', 'Osaka'], ['京都', 'Kyoto'], ['沖縄', 'Okinawa'], ['福岡', 'Fukuoka'], ['名古屋', 'Nagoya'],
  ['横浜', 'Yokohama'], ['神戸', 'Kōbe'], ['埼玉', 'Saitama'], ['神奈川', 'Kanagawa Prefecture'], ['愛知', 'Aichi Prefecture'],
  ['兵庫', 'Hyōgo Prefecture'], ['広島', 'Hiroshima'], ['仙台', 'Sendai'], ['札幌', 'Sapporo'], ['静岡', 'Shizuoka'],
  ['新潟', 'Niigata'], ['熊本', 'Kumamoto'], ['鹿児島', 'Kagoshima'], ['長崎', 'Nagasaki'], ['茨城', 'Ibaraki Prefecture'],
  ['栃木', 'Tochigi Prefecture'], ['群馬', 'Gunma Prefecture'], ['岐阜', 'Gifu'], ['滋賀', 'Shiga Prefecture'],
  ['和歌山', 'Wakayama Prefecture'], ['愛媛', 'Ehime Prefecture'], ['青森', 'Aomori'], ['岩手', 'Iwate Prefecture'],
  ['富山', 'Toyama Prefecture'], ['山梨', 'Yamanashi Prefecture'], ['鳥取', 'Tottori Prefecture'], ['島根', 'Shimane Prefecture'],
  ['徳島', 'Tokushima Prefecture'], ['福島', 'Fukushima'], ['千葉県', 'Chiba'], ['千葉市', 'Chiba'], ['秋田県', 'Akita Prefecture'],
  ['秋田市', 'Akita Prefecture'], ['長野県', 'Nagano Prefecture'], ['長野市', 'Nagano Prefecture'], ['岡山県', 'Okayama'], ['岡山市', 'Okayama'],
  // Dec 8, 2026 map sweep (Devon: "add more town names and increase the map accuracy globally"): the provinces the
  // gazetteer has known since (Guangdong, Sichuan, Fujian: "福建舰" is the carrier, below), China's next-largest cities and
  // its frontier and launch towns, two of Malaysia's, the Diaoyu Islands ("钓鱼台" alone is Beijing's guesthouse); Japan's
  // prefectures read only with 県 or 市 where the name is a surname or a word (石川, 山口, 宮崎, 宮城, 大分: "quite"), its
  // next-largest cities, Tokyo's wards that no other city has, and the islands and bases the news names (Noto only as its
  // peninsula, region or town: "能登上" is "can climb onto" in Chinese)
  ['广东', 'Guangdong'], ['廣東', 'Guangdong'], ['四川', 'Sichuan'], ['福建', 'Fujian Province'], ['桂林', 'Guilin'],
  ['汕头', 'Shantou'], ['汕頭', 'Shantou'], ['三亚', 'Sanya'], ['三亞', 'Sanya'], ['喀什', 'Kashgar'], ['绍兴', 'Shaoxing'],
  ['紹興', 'Shaoxing'], ['嘉兴', 'Jiaxing'], ['嘉興', 'Jiaxing'], ['扬州', 'Yangzhou'], ['揚州', 'Yangzhou'], ['宜昌', 'Yichang'],
  ['襄阳', 'Xiangyang'], ['襄陽', 'Xiangyang'], ['潍坊', 'Weifang'], ['濰坊', 'Weifang'], ['临沂', 'Linyi'], ['臨沂', 'Linyi'],
  ['保定', 'Baoding'], ['邯郸', 'Handan'], ['邯鄲', 'Handan'], ['威海', 'Weihai'], ['淄博', 'Zibo'], ['芜湖', 'Wuhu'], ['蕪湖', 'Wuhu'],
  ['绵阳', 'Mianyang'], ['綿陽', 'Mianyang'], ['宜宾', 'Yibin'], ['宜賓', 'Yibin'], ['遵义', 'Zunyi'], ['遵義', 'Zunyi'],
  ['柳州', 'Liuzhou'], ['湛江', 'Zhanjiang'], ['江门', 'Jiangmen'], ['江門', 'Jiangmen'], ['株洲', 'Zhuzhou'], ['岳阳', 'Yueyang'],
  ['岳陽', 'Yueyang'], ['衡阳', 'Hengyang'], ['衡陽', 'Hengyang'], ['赣州', 'Ganzhou'], ['贛州', 'Ganzhou'], ['九江', 'Jiujiang'],
  ['鞍山', 'Anshan'], ['丹东', 'Dandong'], ['丹東', 'Dandong'], ['齐齐哈尔', 'Qiqihar'], ['齊齊哈爾', 'Qiqihar'],
  ['牡丹江', 'Mudanjiang'], ['鄂尔多斯', 'Ordos'], ['鄂爾多斯', 'Ordos'], ['秦皇岛', 'Qinhuangdao'], ['秦皇島', 'Qinhuangdao'],
  ['张家口', 'Zhangjiakou'], ['張家口', 'Zhangjiakou'], ['雄安', "Xiong'an"], ['丽江', 'Lijiang'], ['麗江', 'Lijiang'],
  ['吐鲁番', 'Turpan'], ['吐魯番', 'Turpan'], ['日喀则', 'Shigatse'], ['日喀則', 'Shigatse'], ['敦煌', 'Dunhuang'],
  ['酒泉', 'Jiuquan'], ['西昌', 'Xichang'], ['景德镇', 'Jingdezhen'], ['景德鎮', 'Jingdezhen'], ['连云港', 'Lianyungang'],
  ['連雲港', 'Lianyungang'], ['盐城', 'Yancheng'], ['鹽城', 'Yancheng'], ['南阳', 'Nanyang'], ['南陽', 'Nanyang'],
  ['吉隆坡', 'Kuala Lumpur'], ['槟城', 'Penang'], ['檳城', 'Penang'], ['钓鱼岛', 'Diaoyu Islands'], ['釣魚島', 'Diaoyu Islands'],
  ['石川県', 'Ishikawa Prefecture'], ['山口県', 'Yamaguchi Prefecture'], ['宮崎県', 'Miyazaki Prefecture'],
  ['宮崎市', 'Miyazaki Prefecture'], ['宮城県', 'Miyagi Prefecture'], ['三重県', 'Mie Prefecture'], ['奈良県', 'Nara Prefecture'],
  ['奈良市', 'Nara Prefecture'], ['佐賀県', 'Saga Prefecture'], ['佐賀市', 'Saga Prefecture'], ['高知県', 'Kochi Prefecture'],
  ['高知市', 'Kochi Prefecture'], ['大分県', 'Ōita'], ['大分市', 'Ōita'], ['北九州', 'Kitakyushu'], ['浜松', 'Hamamatsu'],
  ['相模原', 'Sagamihara'], ['八王子', 'Hachiōji'], ['姫路', 'Himeji'], ['那覇', 'Naha'], ['旭川', 'Asahikawa'], ['函館', 'Hakodate'],
  ['岩国', 'Iwakuni'], ['佐世保', 'Sasebo'], ['横須賀', 'Yokosuka'], ['さいたま市', 'Saitama'], ['宇都宮市', 'Utsunomiya'],
  ['金沢市', 'Kanazawa'], ['高松市', 'Takamatsu'], ['松山市', 'Matsuyama'], ['川越市', 'Kawagoe'], ['大津市', 'Ōtsu'],
  ['前橋市', 'Maebashi'], ['郡山市', 'Kōriyama'], ['世田谷区', 'Setagaya'], ['練馬区', 'Tokyo'], ['大田区', 'Tokyo'],
  ['江戸川区', 'Tokyo'], ['足立区', 'Tokyo'], ['杉並区', 'Tokyo'], ['板橋区', 'Tokyo'], ['江東区', 'Tokyo'], ['品川区', 'Shinagawa'],
  ['新宿', 'Shinjuku'], ['渋谷', 'Shibuya'], ['千代田区', 'Tokyo'], ['墨田区', 'Tokyo'], ['葛飾区', 'Tokyo'], ['豊島区', 'Tokyo'],
  ['尖閣', 'Senkaku Islands'], ['与那国', 'Yonaguni'], ['宮古島', 'Miyako Island'], ['石垣島', 'Ishigaki'], ['石垣市', 'Ishigaki'],
  ['辺野古', 'Henoko'], ['普天間', 'Futenma'], ['嘉手納', 'Kadena'], ['能登半島', 'Noto Peninsula'], ['能登地方', 'Noto Peninsula'], ['能登町', 'Noto Peninsula'], ['輪島', 'Wajima'], ['珠洲', 'Suzu'],
]
// what follows a name that makes it something else: Beijing time, the Golden Gate Bridge, the Shanghai Cooperation
// Organisation, 5G's "massive connectivity" (大连接); and what comes before: the Badain Jaran desert ("巴丹吉林"), a
// river's or a country's outlet to the sea and a boast (出海口, 夸下海口), the politician Li Changchun (李长春)
const HAN_NOT_AFTER: Record<string, string[]> = {
  '北京': ['时间', '時間'], '金门': ['大桥', '大橋'], '金門': ['大桥', '大橋'], '上海': ['合作'], '大连': ['接'], '大連': ['接'],
  // the aircraft carriers Fujian, Shandong and Liaoning (Dec 8, 2026): ships, not their provinces
  '福建': ['舰', '艦', '号', '號'], '山东': ['舰', '艦', '号', '號'], '山東': ['舰', '艦', '号', '號'], '辽宁': ['舰', '艦', '号', '號'],
  '遼寧': ['舰', '艦', '号', '號'],
  '保定': ['期'],
}
const HAN_NOT_BEFORE: Record<string, string[]> = {
  '吉林': ['巴丹'], '海口': ['出', '下'], '长春': ['李'], '長春': ['李'],
  // the New Taipei candidate Li Sichuan (李四川; Dec 8, 2026)
  '四川': ['李'],
  // "确保定期" (ensure regular), "江西昌九", "河南阳光" and "云南阳", "浙江门户" (Dec 8, 2026)
  '保定': ['确', '確'], '西昌': ['江'], '南阳': ['河', '云', '雲', '湖', '海', '济', '濟'], '南陽': ['河', '云', '雲', '湖', '海', '济', '濟'],
  '江门': ['浙', '长', '長', '珠', '龙', '龍', '镇', '鎮', '内', '內'], '江門': ['浙', '长', '長', '珠', '龙', '龍', '镇', '鎮', '内', '內'],
}

// Korean: read where no syllable comes before ("세계대전", a world war, is not Daejeon), nor after a by-product
const HANGUL: Entry[] = [
  ['부산', 'Busan'], ['인천', 'Incheon'], ['대구', 'Daegu'], ['광주', 'Gwangju'], ['대전', 'Daejeon'], ['울산', 'Ulsan'],
  ['제주', 'Jeju'], ['강원', 'Gangwon'], ['수원', 'Suwon'], ['창원', 'Changwon'], ['포항', 'Pohang'],
]
const HANGUL_NOT_AFTER: Record<string, string[]> = { '부산': ['물'] }
const HANGUL_NOT_BEFORE: Record<string, string[]> = {}

const PROVINCE_WORDS = new Set([
  '河北', '山西', '辽宁', '遼寧', '吉林', '黑龙江', '黑龍江', '江苏', '江蘇', '浙江', '安徽', '福建', '江西', '山东', '山東', '河南',
  '湖北', '湖南', '广东', '廣東', '海南', '四川', '贵州', '貴州', '云南', '雲南', '陕西', '陝西', '甘肃', '甘肅', '青海',
  '内蒙古', '內蒙古', '广西', '廣西', '西藏', '宁夏', '寧夏', '新疆',
])
const CJK = /[\p{sc=Han}\p{sc=Hangul}]/u
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const byLength = (entries: Entry[]) => [...entries].sort((a, b) => b[0].length - a[0].length)
const NAMES = new Map([...HAN, ...HANGUL])
const HAN_RE = new RegExp(`(${byLength(HAN).map(e => escapeRe(e[0])).join('|')})`, 'gu')
const HANGUL_RE = new RegExp(`(?<![가-힣])(${byLength(HANGUL).map(e => escapeRe(e[0])).join('|')})`, 'gu')

/** The places a text names in Chinese, Japanese or Korean, as the gazetteer spells them, at most two, in the order named */
export function cjkPlaces(text: string): string[] {
  if (!text || !CJK.test(text)) return []
  const found: Array<{ at: number; end: number; word: string; name: string }> = []
  for (const [re, notAfter, notBefore] of [[HAN_RE, HAN_NOT_AFTER, HAN_NOT_BEFORE], [HANGUL_RE, HANGUL_NOT_AFTER, HANGUL_NOT_BEFORE]] as const) {
    for (const m of text.matchAll(re)) {
      const word = m[1]!
      const at = m.index ?? 0
      const rest = text.slice(at + word.length)
      if ((notAfter[word] ?? []).some(after => rest.startsWith(after))) continue
      if ((notBefore[word] ?? []).some(before => text.slice(0, at).endsWith(before))) continue
      const name = NAMES.get(word)
      if (name) found.push({ at, end: at + word.length, word, name })
    }
  }
  found.sort((a, b) => a.at - b.at)
  // a province written straight before its city ("广西贺州", "四川成都") is the city's address, not a second place
  const places = found.filter((f, i) => !(PROVINCE_WORDS.has(f.word) && found[i + 1] && found[i + 1]!.at === f.end && !PROVINCE_WORDS.has(found[i + 1]!.word)))
  const out: string[] = []
  for (const { name } of places) {
    if (!out.includes(name)) out.push(name)
    if (out.length >= 2) break
  }
  return out
}

/** Every place of the lists, for the tests */
export const CJK_PLACE_NAMES: readonly string[] = [...new Set([...HAN, ...HANGUL].map(e => e[1]))]
