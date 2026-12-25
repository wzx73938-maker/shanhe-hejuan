/**
 * 现代建筑 + 小众景点的简要素材批量生成。
 * 用法：node scripts/modern-brief-batch.mjs
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const DIR = join(ROOT, 'data', 'materials', 'modern');
mkdirSync(DIR, { recursive: true });

const items = [
  { id: 'sh-center-tower', name: '上海中心大厦', background: '2008年动工、2017年全面投入运营，高632米，为中国第一、世界第二高楼。坐落浦东陆家嘴金融区，120°螺旋扭转的双层玻璃幕墙造型独特；核心看点为118-119层「上海之巅」观光厅与126层电涡流阻尼器观光层。', officialUrl: 'https://www.shanghaitower.com/', wikiUrl: 'https://baike.baidu.com/item/上海中心大厦', playDurationMinutes: 120 },
  { id: 'sh-shanghai-tower', name: '上海金茂大厦', background: '位于浦东陆家嘴，1994年动工、1999年建成开业，高420.5米、88层，建成时为中国第一高楼。由美国SOM事务所设计，外观借鉴中国古塔造型，「金茂」谐音「经贸」；核心看点为88层观光厅与「金茂云中漫步」空中步道。', officialUrl: 'http://www.jinmao88.com/', wikiUrl: 'https://baike.baidu.com/item/上海金茂大厦', playDurationMinutes: 120 },
  { id: 'gd-guangzhou-tower', name: '广州塔（小蛮腰）', background: '位于珠江南岸，2005年动工、2010年建成开放，高600米，为中国第一高塔。为迎接2010年广州亚运会而建，塔身两椭圆扭转135°、腰部收细，形似「小蛮腰」；核心看点为塔顶摩天轮、速降座椅与高空观光层。', officialUrl: 'https://www.cantontower.com/', wikiUrl: 'https://baike.baidu.com/item/广州塔', playDurationMinutes: 120 },
  { id: 'bj-citic-tower', name: '北京中信大厦（中国尊）', background: '位于北京CBD核心区，2011年动工、2018年竣工，高528米、地上108层，为北京第一高楼、中信集团总部。外形仿中国古代礼器「尊」而得名「中国尊」，是2018年全球建成的最高建筑；核心看点为顶部观光平台。', officialUrl: '', wikiUrl: 'https://baike.baidu.com/item/北京中信大厦', playDurationMinutes: 90 },
  { id: 'sz-pingan-tower', name: '深圳平安金融中心', background: '位于深圳福田CBD，2009年动工、2017年竣工，高599米、118层，为深圳第一高楼、建成时世界第四高楼。它是中国平安总部，流线型塔身可降低风荷载；核心看点为116层「云际观光层」Free Sky，含创吉尼斯纪录的悬空玻璃观景台。', officialUrl: 'http://www.shenzhenfreesky.com/', wikiUrl: 'https://baike.baidu.com/item/深圳平安金融中心', playDurationMinutes: 90 },
  { id: 'cd-chifeng-tower', name: '成都天府熊猫塔', background: '位于成都成华区猛追湾，1992年动工、2004年主体建成，高339米，为中国西部第一高塔、广播电视发射枢纽。塔身四条斜撑寓意「四川」、顶部形似盖碗茶；2018年由「四川广播电视塔」更名「天府熊猫塔」，核心看点为高空观光层与旋转餐厅。', officialUrl: '', wikiUrl: 'https://baike.baidu.com/item/天府熊猫塔', playDurationMinutes: 90 },
  { id: 'sh-tianzifang', name: '上海田子坊', background: '位于黄浦区泰康路210弄，街区形成于20世纪30年代的石库门里弄，1998年起由马路集市改造，2001年经黄永玉题名「田子坊」。它保留原住民与弄堂肌理，将旧厂房、民居改为艺术工作室与创意店铺；核心看点是石库门风貌与市井生活交融的文创街区。', officialUrl: 'http://www.tianzifang.cn/', wikiUrl: 'https://baike.baidu.com/item/田子坊', playDurationMinutes: 120 },
  { id: 'sh-wukang-mansion', name: '上海武康大楼', background: '位于淮海中路与武康路交会的五岔路口，1924年由匈牙利建筑师邬达克设计建成，原名「诺曼底公寓」，是上海最早的外廊式公寓大楼。1953年更名「武康大楼」，外观形似巨轮、属法国文艺复兴式；核心看点为历史风貌立面与海派街景，亦是著名影视取景地。', officialUrl: '', wikiUrl: 'https://baike.baidu.com/item/武康大楼', playDurationMinutes: 60 },
  { id: 'bj-798-artzone', name: '北京798艺术区', background: '位于朝阳区酒仙桥，前身为1950年代东德援建的「718联合厂」（华北无线电器材联合厂），1957年投产，厂房为罕见的包豪斯风格。2002年起闲置厂房被艺术家改造为画廊与工作室，形成中国最具国际影响力的当代艺术区；核心看点是大跨度锯齿形厂房与各类艺术展览。', officialUrl: 'https://www.798artdistrict.com.cn/', wikiUrl: 'https://baike.baidu.com/item/798艺术区', playDurationMinutes: 180 },
  { id: 'bj-summer-palace', name: '北京什刹海', background: '位于北京西城区，由前海、后海、西海三片水域组成。金代称「白莲潭」，元代为积水潭、京杭大运河漕运终点码头，明代建桥后形成三海格局。沿岸胡同纵横、王府众多（如恭王府），与北海、中南海合称「六海」；核心看点为其水系、胡同与京味生活风貌。', officialUrl: 'http://shichahai.bjxch.gov.cn/', wikiUrl: 'https://baike.baidu.com/item/什刹海', playDurationMinutes: 180 },
];

for (const it of items) {
  writeFileSync(join(DIR, `${it.id}.json`), JSON.stringify(it, null, 2));
}
console.log(`✓ ${items.length} 个现代建筑/小众景点简要素材已生成`);
