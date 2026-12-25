/**
 * 热门+小众景点简要素材批量生成。
 * 用法：node scripts/niche-brief-batch.mjs
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const DIR = join(ROOT, 'data', 'materials', 'niche');
mkdirSync(DIR, { recursive: true });

const items = [
  { id: 'xa-bell-tower', name: '西安钟楼', background: '始建于明洪武十七年（1384年），1582年整体迁建至市中心十字路口，是现存形制最大、保存最完整的明代钟楼，1996年列为全国重点文物保护单位。核心看点：明代木构楼体、「晨钟暮鼓」仪式、仿唐景云钟。', officialUrl: 'http://www.zglxa.com', wikiUrl: 'https://baike.baidu.com/item/西安钟楼', playDurationMinutes: 90 },
  { id: 'xa-huimin-street', name: '西安回民街', background: '即北院门回坊文化风情街，位于鼓楼北侧，明清时已成回族聚居与商贸中心，1900年慈禧驻跸北院而盛极一时。1993年建成仿古文化旅游街。核心看点：化觉巷清真大寺、牛羊肉泡馍等清真美食、仿明清街区。', officialUrl: '', wikiUrl: 'https://baike.baidu.com/item/回民街', playDurationMinutes: 90 },
  { id: 'gz-shamian', name: '广州沙面岛', background: '原为珠江冲积沙洲，1861年《沙面租界条约》签订后辟为英法租界。现存169栋19世纪欧陆风情建筑，有「欧洲建筑博物馆」之称，1996年沙面建筑群列为全国重点文物保护单位。核心看点：红楼、露德圣母堂、汇丰银行旧址。', officialUrl: '', wikiUrl: 'https://baike.baidu.com/item/沙面岛', playDurationMinutes: 120 },
  { id: 'sz-wangyezhou', name: '深圳甘坑客家小镇', background: '源于明清客家村落甘坑村，约350年前梅州客家人迁此定居，因泉甘溪多而得名。2016年起华侨城以「修旧如旧」方式打造客家文化小镇，2022年评为国家3A级景区。核心看点：客家排屋、南香楼、状元府、非遗甘坑凉帽。', officialUrl: '', wikiUrl: 'https://baike.baidu.com/item/甘坑古镇', playDurationMinutes: 120 },
  { id: 'suzhou-pingjiang', name: '苏州平江路', background: '宋政和三年（1113年）苏州升平江府，路名由此而来。平江路沿河而建，保留「河街相邻、水陆并行」的双棋盘格局，是苏州古城保存最完整的历史街区，2009年入选首批中国历史文化名街。核心看点：小桥流水、昆曲博物馆。', officialUrl: '', wikiUrl: 'https://baike.baidu.com/item/平江路', playDurationMinutes: 120 },
  { id: 'nj-laomendong', name: '南京老门东', background: '因位于中华门（明代聚宝门）以东得名，明清时为南京商业居住最发达地区，600余年街巷格局未变。2010年按传统样式整修，2013年开放，2023年入选国家级文化产业示范园区。核心看点：明城墙、三条营、箍桶巷、沈万三故居。', officialUrl: 'http://www.njqh.gov.cn/dmqh/yzqh/lmdlswhjq/', wikiUrl: 'https://baike.baidu.com/item/老门东', playDurationMinutes: 120 },
  { id: 'dl-xinghai', name: '大连星海广场', background: '前身为星海湾废弃盐场，1993年填海动工，1997年建成，总面积176万平方米。内圆直径199.9米寓意建市百年，1999年落成「百年城雕」纪念大连建市一百年。核心看点：千人足迹城雕、星海湾海景。', officialUrl: '', wikiUrl: 'https://baike.baidu.com/item/大连星海广场', playDurationMinutes: 90 },
  { id: 'qd-zhanqiao', name: '青岛栈桥', background: '1892年由清登州镇总兵章高元为军需而建，是青岛最早的码头。1931年扩建至440米，桥端建民族风格双层八角亭阁「回澜阁」，成为青岛标志。2006年列为山东省文物保护单位。核心看点：回澜阁、「长虹远引」海景。', officialUrl: 'http://www.qingdao.gov.cn/yfqd/qdwl/cjfw/wyqhb/202009/t20200902_518755.shtml', wikiUrl: 'https://baike.baidu.com/item/栈桥', playDurationMinutes: 60 },
  { id: 'wh-yellow-crane', name: '武汉黄鹤楼', background: '始建于三国吴黄武二年（223年），初为夏口城军事瞭望楼，历代屡毁屡建。现楼以清代「同治楼」为原型，1985年重建，通高51.4米。因崔颢《黄鹤楼》诗名扬天下，为5A级景区、江南三大名楼之一。核心看点：登楼瞰长江、诗词文化。', officialUrl: 'http://www.cnhhl.com', wikiUrl: 'https://baike.baidu.com/item/黄鹤楼', playDurationMinutes: 120 },
  { id: 'cq-hongyadong', name: '重庆洪崖洞', background: '古为重庆城门「洪崖门」，明初筑城时因势陡设为闭门，20世纪二三十年代依崖搭起吊脚楼。2006年建成民俗风貌区，为13层吊脚楼群，有「中华悬崖城」之称，国家4A级景区。核心看点：吊脚楼夜景、洪崖滴翠、巴渝美食。', officialUrl: '', wikiUrl: 'https://baike.baidu.com/item/洪崖洞', playDurationMinutes: 120 },
  { id: 'cs-yuelu', name: '长沙岳麓山', background: '南岳衡山72峰之尾，山中岳麓书院始建于北宋开宝九年（976年），为「千年学府」；爱晚亭建于清乾隆五十七年（1792年），为中国四大名亭之一。2012年评为5A级景区，有「一座岳麓山，半部近代史」之说。核心看点：岳麓书院、爱晚亭、名人墓葬。', officialUrl: '', wikiUrl: 'https://baike.baidu.com/item/岳麓山', playDurationMinutes: 180 },
  { id: 'cd-kuanzhai', name: '成都宽窄巷子', background: '清康熙五十七年（1718年）在少城基础上筑满城驻八旗官兵，现存宽、窄、井三条巷子（原兴仁、太平、如意胡同），为成都唯一保存的清代古街道。2008年保护性改造后开放，2020年评为首批全国示范步行街。核心看点：川西四合院、盖碗茶、川剧。', officialUrl: 'http://www.kzxz.com.cn', wikiUrl: 'https://baike.baidu.com/item/宽窄巷子', playDurationMinutes: 120 },
  { id: 'cd-dujiangyan', name: '都江堰景区', background: '战国秦昭王时期（约前256年）蜀郡太守李冰主持始建，以鱼嘴、飞沙堰、宝瓶口实现无坝引水，两千余年仍发挥防洪灌溉作用，造就「天府之国」。2000年列入世界文化遗产，国家5A级景区。核心看点：鱼嘴分水、宝瓶口、安澜索桥。', officialUrl: 'http://www.djy517.com', wikiUrl: 'https://baike.baidu.com/item/都江堰', playDurationMinutes: 180 },
];

for (const it of items) {
  writeFileSync(join(DIR, `${it.id}.json`), JSON.stringify(it, null, 2));
}
console.log(`✓ ${items.length} 个热门+小众景点简要素材已生成`);
