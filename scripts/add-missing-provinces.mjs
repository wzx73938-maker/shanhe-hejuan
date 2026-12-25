/**
 * 补齐空白省份景点（江西/青海/安徽/福建/贵州/山西/河北/吉林/黑龙江/内蒙古/宁夏）。
 * 直接写入 attractions.json（合并保留已有 detail），并生成简要素材 JSON。
 * 用法：node scripts/add-missing-provinces.mjs
 */
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const ATTR_FILE = join(ROOT, 'data', 'attractions', 'attractions.json');
const MATERIAL_DIR = join(ROOT, 'data', 'materials', 'missing');
mkdirSync(MATERIAL_DIR, { recursive: true });

// 新景点：id, name, type, tags, regionPath(省 市 区县), adcode, location, background, officialUrl, wikiUrl, playDurationMinutes
const additions = [
  // ===== 江西 =====
  { id: 'jx-jinggangshan', name: '井冈山风景名胜区', type: '5A', tags: ['nature','history'], regionPath: ['360000','360800','360881'], regionAdcode: '360881', location: [114.1785, 26.5855], background: '井冈山位于江西吉安，是毛泽东创建的第一个农村革命根据地，1927年秋收起义后建立，被誉为"中国革命的摇篮"。现为国家5A级景区，核心看点为黄洋界、茨坪革命旧址群、龙潭瀑布。', officialUrl: 'http://www.jgsly.com', wikiUrl: 'https://baike.baidu.com/item/井冈山', playDurationMinutes: 300 },
  { id: 'jx-lushan', name: '庐山风景名胜区', type: '5A', tags: ['nature','history'], regionPath: ['360000','360400','360483'], regionAdcode: '360483', location: [115.9841, 29.5069], background: '庐山位于江西九江，以雄奇险秀著称，历代文人题咏众多，李白"飞流直下三千尺"即写此地。1996年列入世界文化景观遗产，核心看点为三叠泉、含鄱口、美庐别墅。', officialUrl: 'http://www.china-lushan.com', wikiUrl: 'https://baike.baidu.com/item/庐山', playDurationMinutes: 360 },
  { id: 'jx-wuyuan', name: '婺源篁岭景区', type: '4A', tags: ['ancient','humanity'], regionPath: ['360000','361100','361130'], regionAdcode: '361130', location: [118.0928, 29.2405], background: '婺源篁岭位于江西上饶，是典型的徽派古村，"晒秋"景观闻名，篁岭古村依山而建，层叠的晒架晾晒农作物形成独特民俗画卷。核心看点：晒秋、徽派建筑、梯田花海。', officialUrl: 'http://www.huangling.com', wikiUrl: 'https://baike.baidu.com/item/篁岭', playDurationMinutes: 240 },
  { id: 'jx-tengwangge', name: '南昌滕王阁', type: '4A', tags: ['ancient','history'], regionPath: ['360000','360100','360103'], regionAdcode: '360103', location: [115.8786, 28.6818], background: '滕王阁位于南昌赣江东岸，始建于唐永徽四年（653年），因王勃《滕王阁序》"落霞与孤鹜齐飞"名扬天下，为江南三大名楼之一。1989年重建，核心看点为阁楼雄姿与赣江风光。', officialUrl: 'http://www.twg.com.cn', wikiUrl: 'https://baike.baidu.com/item/滕王阁', playDurationMinutes: 120 },
  { id: 'jx-sanqingshan', name: '三清山风景名胜区', type: '5A', tags: ['nature'], regionPath: ['360000','361100','361181'], regionAdcode: '361181', location: [118.0733, 28.9282], background: '三清山位于江西上饶，道教名山，因玉京、玉虚、玉华三峰如三清列坐得名。以花岗岩峰林、云海、日出著称，2008年列入世界自然遗产。核心看点为巨蟒出山、司春女神、西海岸栈道。', officialUrl: 'http://www.sqs.gov.cn', wikiUrl: 'https://baike.baidu.com/item/三清山', playDurationMinutes: 360 },
  { id: 'jx-longhushan', name: '龙虎山景区', type: '5A', tags: ['nature','history'], regionPath: ['360000','360600','360681'], regionAdcode: '360681', location: [117.0195, 28.0868], background: '龙虎山位于江西鹰潭，道教发源地，张天师后裔世代居住于此。以丹霞地貌、悬棺崖葬和道教祖庭著称，2010年列入世界自然遗产。核心看点为天师府、仙水岩悬棺、上清古镇。', officialUrl: 'http://www.longhushan.com.cn', wikiUrl: 'https://baike.baidu.com/item/龙虎山', playDurationMinutes: 300 },
  // ===== 青海 =====
  { id: 'qh-qinghaihu', name: '青海湖景区', type: '5A', tags: ['nature'], regionPath: ['630000','632500','632521'], regionAdcode: '632521', location: [100.2110, 36.8046], background: '青海湖位于青海海南州，是中国最大的内陆咸水湖，藏语称"措温布"（青色的海）。环湖油菜花、鸟岛候鸟与高原湖景著称，为国家5A级景区。核心看点为二郎剑、鸟岛、环湖公路。', officialUrl: 'http://www.qhh.cn', wikiUrl: 'https://baike.baidu.com/item/青海湖', playDurationMinutes: 300 },
  { id: 'qh-taersi', name: '塔尔寺景区', type: '5A', tags: ['history','humanity'], regionPath: ['630000','630100','630106'], regionAdcode: '630106', location: [101.5848, 36.4810], background: '塔尔寺位于西宁湟中，是藏传佛教格鲁派六大寺院之一，为宗喀巴大师诞生地，建于明洪武年间。酥油花、壁画、堆绣"艺术三绝"闻名，核心看点为大金瓦殿、酥油花馆。', officialUrl: 'http://www.taersi.com', wikiUrl: 'https://baike.baidu.com/item/塔尔寺', playDurationMinutes: 180 },
  { id: 'qh-chaka', name: '茶卡盐湖', type: '4A', tags: ['nature','non_nature'], regionPath: ['630000','632800','632802'], regionAdcode: '632802', location: [99.0707, 36.7189], background: '茶卡盐湖位于青海海西州，天然结晶盐湖，湖面如镜可倒映天空，被誉为"天空之镜"，是国家地理推荐目的地。核心看点为盐湖倒影、盐雕、小火车。', officialUrl: 'http://www.chakasaltlake.com', wikiUrl: 'https://baike.baidu.com/item/茶卡盐湖', playDurationMinutes: 240 },
  { id: 'qh-qilian', name: '祁连山草原', type: '4A', tags: ['nature'], regionPath: ['630000','632200','632221'], regionAdcode: '632221', location: [100.5505, 38.1771], background: '祁连山草原位于青海海北，是典型的高山草原，夏季绿草如茵、牛羊成群，有"东方小瑞士"之称。核心看点为草原牧场、雪山、门源油菜花。', officialUrl: '', wikiUrl: 'https://baike.baidu.com/item/祁连山草原', playDurationMinutes: 180 },
  // ===== 安徽 =====
  { id: 'ah-huangshan', name: '黄山风景名胜区', type: '5A', tags: ['nature'], regionPath: ['340000','341000','341003'], regionAdcode: '341003', location: [118.1576, 30.1317], background: '黄山位于安徽黄山市，以奇松、怪石、云海、温泉"四绝"著称，1990年列入世界文化与自然双重遗产。核心看点为迎客松、光明顶、西海大峡谷。', officialUrl: 'http://www.huangshan.com.cn', wikiUrl: 'https://baike.baidu.com/item/黄山', playDurationMinutes: 480 },
  { id: 'ah-hongcun', name: '黟县宏村', type: '5A', tags: ['ancient','humanity'], regionPath: ['340000','341000','341023'], regionAdcode: '341023', location: [117.9963, 30.0118], background: '宏村位于安徽黟县，始建于南宋，徽派古村代表，"牛形村落"布局独特，2000年列入世界文化遗产。核心看点为南湖、月沼、承志堂徽派建筑。', officialUrl: 'http://www.hongcun.com.cn', wikiUrl: 'https://baike.baidu.com/item/宏村', playDurationMinutes: 240 },
  // ===== 福建 =====
  { id: 'fj-wuyishan', name: '武夷山风景名胜区', type: '5A', tags: ['nature','history'], regionPath: ['350000','350700','350782'], regionAdcode: '350782', location: [118.0225, 27.6514], background: '武夷山位于福建南平，丹霞地貌与茶文化闻名，是儒释道三教名山和乌龙茶发源地，1999年列入世界自然与文化双遗产。核心看点为九曲溪、天游峰、大红袍景区。', officialUrl: 'http://www.wuyishan.gov.cn', wikiUrl: 'https://baike.baidu.com/item/武夷山', playDurationMinutes: 360 },
  { id: 'fj-gulangyu', name: '鼓浪屿风景名胜区', type: '5A', tags: ['history','humanity'], regionPath: ['350000','350200','350203'], regionAdcode: '350203', location: [118.0625, 24.4451], background: '鼓浪屿位于厦门，海上花园，中西建筑交融的万国建筑博览地，2017年列入世界文化遗产。核心看点为日光岩、菽庄花园、钢琴博物馆。', officialUrl: 'http://www.gly.gov.cn', wikiUrl: 'https://baike.baidu.com/item/鼓浪屿', playDurationMinutes: 360 },
  // ===== 贵州 =====
  { id: 'gz-huangguoshu', name: '黄果树瀑布景区', type: '5A', tags: ['nature'], regionPath: ['520000','520400','520423'], regionAdcode: '520423', location: [105.6670, 25.9923], background: '黄果树瀑布位于贵州安顺，中国第一大瀑布，高77.8米、宽101米，水帘洞可穿行。核心看点为瀑布主景观、陡坡塘、天星桥。', officialUrl: 'http://www.hgscn.com', wikiUrl: 'https://baike.baidu.com/item/黄果树瀑布', playDurationMinutes: 300 },
  { id: 'gz-xijiang', name: '西江千户苗寨', type: '4A', tags: ['ancient','humanity'], regionPath: ['520000','522600','522601'], regionAdcode: '522601', location: [108.1584, 26.4525], background: '西江千户苗寨位于贵州黔东南，中国最大苗族聚居村寨，吊脚楼依山而建，苗年、长桌宴等民俗丰富。核心看点：千户吊脚楼、风雨桥、苗族歌舞。', officialUrl: 'http://www.xjmz.com', wikiUrl: 'https://baike.baidu.com/item/西江千户苗寨', playDurationMinutes: 300 },
  // ===== 山西 =====
  { id: 'sx-pingyao', name: '平遥古城', type: '5A', tags: ['ancient','history'], regionPath: ['140000','140700','140728'], regionAdcode: '140728', location: [112.1637, 37.1900], background: '平遥古城位于山西晋中，保存完整的明清县城，中国第一家票号"日昇昌"诞生地，1997年列入世界文化遗产。核心看点为古城墙、日昇昌票号、明清街。', officialUrl: 'http://www.pingyao.gov.cn', wikiUrl: 'https://baike.baidu.com/item/平遥古城', playDurationMinutes: 300 },
  { id: 'sx-wutaishan', name: '五台山风景名胜区', type: '5A', tags: ['history','humanity'], regionPath: ['140000','140900','140922'], regionAdcode: '140922', location: [113.5715, 38.9887], background: '五台山位于山西忻州，中国四大佛教名山之首，文殊菩萨道场，2009年列入世界文化遗产。核心看点为显通寺、塔院寺、黛螺顶。', officialUrl: 'http://www.wutaishan.net', wikiUrl: 'https://baike.baidu.com/item/五台山', playDurationMinutes: 480 },
  // ===== 河北 =====
  { id: 'heb-chengde', name: '承德避暑山庄', type: '5A', tags: ['ancient','history'], regionPath: ['130000','130800','130802'], regionAdcode: '130802', location: [117.9359, 40.9870], background: '承德避暑山庄位于河北承德，清代皇家园林，康熙至乾隆年间建成，1994年列入世界文化遗产。核心看点为湖区、平原区、山区及周围外八庙。', officialUrl: 'http://www.bishushanzhuang.com', wikiUrl: 'https://baike.baidu.com/item/避暑山庄', playDurationMinutes: 360 },
  { id: 'heb-shanhaiguan', name: '秦皇岛山海关', type: '5A', tags: ['ancient','history'], regionPath: ['130000','130300','130302'], regionAdcode: '130302', location: [119.7497, 39.9978], background: '山海关位于河北秦皇岛，明长城东部起点，"天下第一关"，古代军事重镇。核心看点为天下第一关城楼、老龙头入海长城。', officialUrl: 'http://www.shanhaiguan.gov.cn', wikiUrl: 'https://baike.baidu.com/item/山海关', playDurationMinutes: 240 },
  // ===== 吉林 =====
  { id: 'jl-changbaishan', name: '长白山景区', type: '5A', tags: ['nature'], regionPath: ['220000','220600','220623'], regionAdcode: '220623', location: [128.0884, 42.0404], background: '长白山位于吉林延边，中国与朝鲜界山，天池为火山湖，松花江、图们江、鸭绿江源头。核心看点为天池、长白瀑布、温泉群。', officialUrl: 'http://www.changbaishan.gov.cn', wikiUrl: 'https://baike.baidu.com/item/长白山', playDurationMinutes: 360 },
  // ===== 黑龙江 =====
  { id: 'hlj-harbin-ice', name: '哈尔滨冰雪大世界', type: '4A', tags: ['modern','non_nature'], regionPath: ['230000','230100','230109'], regionAdcode: '230109', location: [126.6212, 45.8217], background: '哈尔滨冰雪大世界始建于1999年，世界最大冰雪主题乐园，每年冬季以冰雕雪雕闻名。核心看点为冰雕建筑群、冰雪滑梯、灯光秀。', officialUrl: 'http://www.hrbice.com', wikiUrl: 'https://baike.baidu.com/item/冰雪大世界', playDurationMinutes: 180 },
  { id: 'hlj-wudalianchi', name: '五大连池风景区', type: '5A', tags: ['nature'], regionPath: ['230000','231100','231182'], regionAdcode: '231182', location: [126.1710, 48.7245], background: '五大连池位于黑龙江黑河，火山堰塞湖群与矿泉著称，有"火山博物馆"之称。核心看点为老黑山火山、药泉湖、石海。', officialUrl: 'http://www.wdlc.com.cn', wikiUrl: 'https://baike.baidu.com/item/五大连池', playDurationMinutes: 300 },
  // ===== 内蒙古 =====
  { id: 'nmg-hulunbuir', name: '呼伦贝尔草原', type: '4A', tags: ['nature'], regionPath: ['150000','150700','150702'], regionAdcode: '150702', location: [119.7699, 49.2116], background: '呼伦贝尔草原位于内蒙古东部，中国最美草原之一，以呼伦湖、贝尔湖得名，夏季绿草如茵。核心看点为莫日格勒河、额尔古纳湿地、草原那达慕。', officialUrl: '', wikiUrl: 'https://baike.baidu.com/item/呼伦贝尔草原', playDurationMinutes: 480 },
  { id: 'nmg-erlian', name: '额济纳胡杨林', type: '4A', tags: ['nature'], regionPath: ['150000','152900','152923'], regionAdcode: '152923', location: [101.1338, 41.9575], background: '额济纳胡杨林位于内蒙古阿拉善，世界仅存三大胡杨林之一，金秋胡杨金黄灿烂，有"生而千年不死"之誉。核心看点为一道桥至八道桥胡杨林。', officialUrl: '', wikiUrl: 'https://baike.baidu.com/item/额济纳胡杨林', playDurationMinutes: 300 },
  // ===== 宁夏 =====
  { id: 'nx-shapotou', name: '沙坡头景区', type: '5A', tags: ['nature'], regionPath: ['640000','640500','640502'], regionAdcode: '640502', location: [105.1752, 37.4628], background: '沙坡头位于宁夏中卫，腾格里沙漠与黄河交汇处，以治沙奇迹和沙漠娱乐著称。核心看点为黄河飞索、沙漠滑沙、大漠星空。', officialUrl: 'http://www.shapotou.cn', wikiUrl: 'https://baike.baidu.com/item/沙坡头', playDurationMinutes: 300 },
];

// ---- 合并写入 attractions.json ----
let existing = [];
try { existing = JSON.parse(readFileSync(ATTR_FILE, 'utf-8')); } catch { existing = []; }
const detailMap = new Map(existing.filter((a) => a.hasDetail).map((a) => [a.id, a]));
const byId = new Map(existing.map((a) => [a.id, a]));

for (const n of additions) {
  const saved = detailMap.get(n.id);
  const attraction = {
    id: n.id, name: n.name, type: n.type, tags: n.tags,
    regionAdcode: n.regionAdcode, regionPath: n.regionPath,
    location: n.location, hasDetail: saved ? true : false,
    ...(saved ? { detail: saved.detail } : {}),
  };
  byId.set(n.id, attraction);
}
writeFileSync(ATTR_FILE, JSON.stringify([...byId.values()], null, 2));
console.log(`✓ attractions.json 已更新，新增 ${additions.length} 个景点`);

// ---- 生成简要素材 JSON ----
for (const n of additions) {
  writeFileSync(
    join(MATERIAL_DIR, `${n.id}.json`),
    JSON.stringify({
      background: n.background,
      officialUrl: n.officialUrl,
      wikiUrl: n.wikiUrl,
      playDurationMinutes: n.playDurationMinutes,
    }, null, 2),
  );
}
console.log(`✓ ${additions.length} 个简要素材 JSON 已生成`);
