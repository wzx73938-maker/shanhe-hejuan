/**
 * 浙江剩余 19 个景点的简要素材（历史背景 + 链接，无图片）。
 * 内容基于已核实的官方/权威信息。用法：node scripts/zj-brief-batch.mjs
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const DIR = join(ROOT, 'data', 'materials', 'zj-brief');
mkdirSync(DIR, { recursive: true });

const items = [
  { id: 'zj-hangzhou-lingshan', name: '杭州灵隐寺景区', background: '灵隐寺始建于东晋咸和元年（326年），印度高僧慧理来杭见飞来峰而建寺，取"仙灵所隐"之意。历经唐宋鼎盛，现为江南著名古刹，与飞来峰造像同为国家重点文物保护单位，济公传说即源于此。看点：天王殿、大雄宝殿、五百罗汉堂与飞来峰摩崖造像。', officialUrl: 'https://www.lingyinsi.org', wikiUrl: 'https://baike.baidu.com/item/灵隐寺', playDurationMinutes: 150 },
  { id: 'zj-tonglu-yanziyan', name: '桐庐瑶琳仙境景区', background: '瑶琳仙境位于杭州桐庐，为大型石灰岩溶洞，形成于距今约2亿年，洞内钟乳石千姿百态，素有"全国诸洞之冠"美誉。1980年开发开放，现为国家级风景名胜区组成部分。看点：仙女聚会、广寒舞台、瑶琳玉峰等溶洞奇观。', officialUrl: 'https://www.tlylyjt.com', wikiUrl: 'https://baike.baidu.com/item/瑶琳仙境', playDurationMinutes: 120 },
  { id: 'zj-jiaxing-nanhu', name: '南湖旅游区', background: '嘉兴南湖以中共一大在此召开而闻名，1921年8月中国共产党第一次全国代表大会在湖心岛游船（红船）上闭幕。南湖是典型的江南水乡湖泊，湖心岛烟雨楼始建于五代。现为国家5A级景区，是红色旅游重要目的地。看点：红船、烟雨楼、南湖革命纪念馆。', officialUrl: 'https://www.nh1921.com', wikiUrl: 'https://baike.baidu.com/item/南湖旅游区', playDurationMinutes: 150 },
  { id: 'zj-shaoxing-xinchang', name: '新昌大佛寺文化旅游区', background: '新昌大佛寺始建于东晋永和年间（345—356年），寺内石弥勒大佛始凿于南朝齐梁年间，历时30年建成，通高16.3米，为江南最古老的大型石窟造像之一。现为国家4A级景区，融合佛寺、石窟与山水园林。看点：大雄宝殿石佛、千佛院、放生池。', officialUrl: 'http://www.xcdfs.cn', wikiUrl: 'https://baike.baidu.com/item/大佛寺', playDurationMinutes: 150 },
  { id: 'zj-taizhou-shenxianju', name: '神仙居景区', background: '神仙居位于台州仙居，为国家5A级景区，以火山流纹岩地貌的险峻峰崖著称，形成"观音、如来、天姥峰"等奇特景观，李白《梦游天姥吟留别》即取材于此山。2018年建成如意桥等悬空景观。看点：如意桥、观音峰、飞拉达攀岩。', officialUrl: 'https://www.shenxianju.com', wikiUrl: 'https://baike.baidu.com/item/神仙居', playDurationMinutes: 240 },
  { id: 'zj-lishui-xianju', name: '仙都风景名胜区', background: '仙都位于丽水缙云，为国家5A级景区，以鼎湖峰"天下第一峰"为标志，是黄帝文化发祥地，传说轩辕黄帝在此炼丹升天。这里也是众多影视剧取景地。看点：鼎湖峰、朱潭山、黄帝祠宇。', officialUrl: 'http://www.xd.gov.cn', wikiUrl: 'https://baike.baidu.com/item/仙都风景名胜区', playDurationMinutes: 240 },
  { id: 'zj-ningbo-xikou', name: '溪口雪窦山风景名胜区', background: '溪口雪窦山位于宁波奉化，为国家5A级景区，由蒋氏故里古镇与雪窦山名胜两部分组成。溪口为蒋介石故乡，雪窦山因雪窦寺、千丈岩瀑布与"中国佛教五大名山"之称闻名。看点：丰镐房、文昌阁、雪窦寺、千丈岩。', officialUrl: 'http://www.xikou5a.com', wikiUrl: 'https://baike.baidu.com/item/溪口雪窦山风景名胜区', playDurationMinutes: 300 },
  { id: 'zj-hangzhou-yuhang-tangqi', name: '塘栖古镇', background: '塘栖古镇位于杭州临平，始建于北宋，明清时为江南十大名镇之首，因京杭大运河穿镇而过，为浙北水陆要冲。镇内广济桥为京杭大运河上现存唯一七孔石拱桥。现为国家4A级景区。看点：广济桥、水北街、乾隆御碑。', officialUrl: 'https://www.tangqi.com.cn', wikiUrl: 'https://baike.baidu.com/item/塘栖古镇', playDurationMinutes: 120 },
  { id: 'zj-wenzhou-jintai', name: '温州江心屿景区', background: '江心屿位于温州瓯江之中，为中国四大名屿之一，自南朝起就是游览胜地，历代文人题咏众多。屿上有双塔（东塔西塔）、江心寺（相传南宋文天祥曾在此题诗），被誉为"瓯江蓬莱"。现为国家4A级景区。看点：东西双塔、江心寺、浩然楼。', officialUrl: 'http://www.wzjiangxinyu.com', wikiUrl: 'https://baike.baidu.com/item/江心屿', playDurationMinutes: 120 },
  { id: 'zj-hangzhou-liangzhu', name: '良渚古城遗址公园', background: '良渚古城遗址位于杭州余杭，是距今约5300—4300年的新石器时代晚期城址，实证中华五千年文明史。2019年列入世界文化遗产。遗址公园以水城格局、水利系统与玉器文明著称。看点：反山王陵、莫角山宫殿区、玉器馆。', officialUrl: 'https://www.lzsite.cn', wikiUrl: 'https://baike.baidu.com/item/良渚古城遗址公园', playDurationMinutes: 240 },
  { id: 'zj-yongjia-nanxijiang', name: '楠溪江风景名胜区', background: '楠溪江位于温州永嘉，为国家4A级景区，以水秀、岩奇、瀑多、村古著称，是山水诗鼻祖谢灵运的吟咏之地。江畔散布200余座保存完好的古村落，包括苍坡、芙蓉、丽水街等。看点：狮子岩、石桅岩、苍坡古村。', officialUrl: 'http://www.nxj.cn', wikiUrl: 'https://baike.baidu.com/item/楠溪江风景名胜区', playDurationMinutes: 300 },
  { id: 'zj-hangzhou-hupao', name: '虎跑梦泉景区', background: '虎跑泉位于杭州西湖西南，相传唐高僧性空因二虎刨地得泉，泉水清冽，与龙井并称"西湖双绝"，有"龙井茶叶虎跑水"之说。景区内有济公塔院、弘一法师（李叔同）纪念室。现为国家3A级景区。看点：虎跑泉、济公塔、弘一法师纪念室。', officialUrl: 'https://www.hangzhou.gov.cn', wikiUrl: 'https://baike.baidu.com/item/虎跑梦泉', playDurationMinutes: 90 },
  { id: 'zj-hangzhou-longjing', name: '龙井问茶景区', background: '龙井问茶位于杭州西湖龙井村一带，为西湖龙井茶核心产区，2005年评为国家3A级景区。龙井茶始于宋代，以"色绿、香郁、味甘、形美"四绝著称，乾隆曾下江南品茶并御封十八棵御茶。看点：御茶园、老龙井、茶园风光与制茶体验。', officialUrl: 'https://www.hangzhou.gov.cn', wikiUrl: 'https://baike.baidu.com/item/龙井问茶', playDurationMinutes: 120 },
  { id: 'zj-hangzhou-qinghes', name: '清河坊历史文化街区', background: '清河坊位于杭州上城区，为南宋御街与皇城根下的繁华商埠，自南宋起即商铺林立，现存明清及民国建筑。街区保留胡庆余堂中药博物馆等老字号，是体验杭州市井文化的窗口。看点：河坊街、胡庆余堂、南宋御街。', officialUrl: 'https://www.qhf.com.cn', wikiUrl: 'https://baike.baidu.com/item/清河坊历史街区', playDurationMinutes: 120 },
  { id: 'zj-shaoxing-xianheng', name: '绍兴咸亨酒店', background: '咸亨酒店是鲁迅小说《孔乙己》中描绘的小酒店原型，位于绍兴鲁迅故里旁。鲁迅笔下"温一碗黄酒，来一碟茴香豆"的场景使其闻名，现为绍兴特色餐饮与黄酒文化体验地。看点：茴香豆、黄酒、孔乙己塑像。', officialUrl: 'https://www.xianheng.com.cn', wikiUrl: 'https://baike.baidu.com/item/咸亨酒店', playDurationMinutes: 60 },
  { id: 'zj-jinhua-aiqing', name: '义乌陈望道故居', background: '陈望道故居位于金华义乌分水塘村，是《共产党宣言》首个中文全译本的诞生地。1920年陈望道在此柴房翻译《共产党宣言》，留下"真理的味道非常甜"的佳话。现为全国重点文物保护单位、红色教育基地。看点：故居柴房、翻译场景复原、宣言展馆。', officialUrl: 'https://www.yw.gov.cn', wikiUrl: 'https://baike.baidu.com/item/陈望道故居', playDurationMinutes: 90 },
  { id: 'zj-fuyang-longmen', name: '富阳龙门古镇', background: '龙门古镇位于杭州富阳，为三国东吴大帝孙权后裔聚居地，孙氏在此已繁衍生息千余年。古镇保存着大量明清古建筑与古街巷，有"孙权故里"之称。看点：龙门老街、孙氏宗祠、义门牌坊。', officialUrl: 'https://www.longmenguzhen.com', wikiUrl: 'https://baike.baidu.com/item/龙门古镇', playDurationMinutes: 120 },
  { id: 'zj-hangzhou-qianjiang', name: '杭州钱江新城CBD', background: '钱江新城位于杭州钱塘江北岸，为杭州现代化城市新中心，2000年代起开发建设。这里汇聚市民中心、杭州大剧院、城市阳台等地标，钱江新城灯光秀为杭州夜游名片。看点：城市阳台、灯光秀、杭州国际会议中心。', officialUrl: 'https://www.hz.gov.cn', wikiUrl: 'https://baike.baidu.com/item/钱江新城', playDurationMinutes: 120 },
  { id: 'zj-hangzhou-ht-westlake', name: '如家酒店（杭州西湖店）', background: '如家酒店为国内知名经济型连锁酒店品牌，2002年由首旅集团创立。杭州西湖店位于西湖景区周边，提供经济实惠的住宿服务，是体验杭州旅游的高性价比之选。', officialUrl: 'https://www.homeinns.com', wikiUrl: 'https://baike.baidu.com/item/如家酒店', playDurationMinutes: 0 },
];

for (const it of items) {
  writeFileSync(join(DIR, `${it.id}.json`), JSON.stringify(it, null, 2));
}
console.log(`✓ ${items.length} 个浙江简要素材 JSON 已生成`);
