/**
 * 批量写入其他省份景点的简要素材（一段历史背景 + 链接 + 可选视频）。
 * 数据来自已核实的采集结果。无图片（浙江已按完整标准）。
 * 用法：node scripts/brief-materials-batch.mjs
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const DIR = join(ROOT, 'data', 'materials', 'brief');
mkdirSync(DIR, { recursive: true });

const items = [
  // ===== 华北华东 =====
  {
    id: 'bj-gugong',
    background: '始建于明永乐四年（1406年），1420年建成，为明清两代皇宫，先后有24位皇帝在此居住执政；1925年改建为博物院。是世界现存规模最大、保存最完整的木结构古建筑群，1987年列入世界文化遗产。看点：太和殿等中轴大殿、养心殿、珍宝馆及180余万件馆藏文物。',
    officialUrl: 'https://www.dpm.org.cn',
    wikiUrl: 'https://baike.baidu.com/item/故宫博物院',
    video: { title: '故宫博物院建院100周年宣传片', url: 'https://www.bilibili.com/video/BV1qr47zaEjM/', sourceTitle: '故宫博物院官方B站账号' },
    playDurationMinutes: 240,
  },
  {
    id: 'bj-badaling',
    background: '八达岭长城位于北京延庆军都山关沟古道北口，为居庸关前哨、明长城最著名段落，明代隆庆至万历年间修建关城敌楼，是明长城中最早向游人开放的地段。世界文化遗产、国家5A级景区。看点：关城、北八楼「好汉坡」与长城四季风光。',
    officialUrl: 'http://www.badaling.cn',
    wikiUrl: 'https://baike.baidu.com/item/八达岭长城',
    video: null,
    playDurationMinutes: 180,
  },
  {
    id: 'sh-waitan',
    background: '外滩位于黄浦江西岸，全长约1.5公里。1843年上海开埠后辟建，19世纪末至20世纪初外资银行、商行云集，成为远东金融中心，有「东方华尔街」之称；1996年外滩建筑群列为全国重点文物保护单位。看点：52幢「万国建筑博览群」、外白渡桥与对岸陆家嘴天际线。',
    officialUrl: 'https://www.shhuangpu.gov.cn',
    wikiUrl: 'https://baike.baidu.com/item/外滩',
    video: null,
    playDurationMinutes: 120,
  },
  {
    id: 'sh-yuyuan',
    background: '豫园始建于明嘉靖三十八年（1559年），为四川布政使潘允端营建、供父母颐养，历时二十余年建成，园名取「豫悦老亲」之意。是上海现存最完整的江南古典园林，全国重点文物保护单位。看点：三穗堂、奇石「玉玲珑」、九曲桥与湖心亭。',
    officialUrl: 'https://www.yugarden.com.cn',
    wikiUrl: 'https://baike.baidu.com/item/豫园',
    video: { title: '豫园仲秋文化盛宴主题短片', url: 'https://www.bilibili.com/video/BV1XP41187sB/', sourceTitle: '豫园官方' },
    playDurationMinutes: 120,
  },
  {
    id: 'js-suzhou-zhuozhengyuan',
    background: '拙政园始建于明正德四年（1509年），为明御史王献臣罢官还乡后所建，取晋代潘岳《闲居赋》「拙者之为政」句意命名。与颐和园、避暑山庄、留园并称中国四大名园，1997年列入世界文化遗产。看点：远香堂、见山楼、小飞虹等以水为主体的江南园林景致。',
    officialUrl: 'http://www.szzzy.cn',
    wikiUrl: 'https://baike.baidu.com/item/拙政园',
    video: null,
    playDurationMinutes: 150,
  },
  {
    id: 'js-nanjing-sunzhongshan',
    background: '中山陵是孙中山先生陵墓，位于南京紫金山南麓，1926年动工、1929年建成并举行奉安大典，由建筑师吕彦直设计，陵墓平面呈警钟形、融合中西建筑风格。1961年列入首批全国重点文物保护单位。看点：博爱坊、石阶墓道、陵门、碑亭与祭堂。',
    officialUrl: 'https://zschina.nanjing.gov.cn',
    wikiUrl: 'https://baike.baidu.com/item/中山陵',
    video: null,
    playDurationMinutes: 150,
  },
  // ===== 西南西北 =====
  {
    id: 'sc-chengdu-panda',
    background: '1987年建成开放，缘起于1983年箭竹大面积开花枯死引发的大熊猫抢救保护，以从野外救回的6只大熊猫为基础开展科研繁育。现为世界著名的大熊猫迁地保护、科研繁育与科普旅游基地，可近距离观赏大熊猫、小熊猫等珍稀动物。',
    officialUrl: 'https://www.panda.org.cn/',
    wikiUrl: 'https://baike.baidu.com/item/成都大熊猫繁育研究基地',
    video: { title: '官网熊猫视频栏目', url: 'https://www.panda.org.cn/yd/culture/videos/', sourceTitle: '成都大熊猫基地官网' },
    playDurationMinutes: 180,
  },
  {
    id: 'sc-jiuzhaigou',
    background: '因沟内九个藏族村寨得名，以翠海、叠瀑、彩林、雪峰、藏情「五绝」著称。1978年划为国家级自然保护区，1992年列入《世界自然遗产名录》，被誉为「童话世界」「人间仙境」。看点：五花海、诺日朗瀑布、长海等。',
    officialUrl: 'https://www.jiuzhai.com/',
    wikiUrl: 'https://baike.baidu.com/item/九寨沟风景名胜区',
    video: { title: '官网视频栏目', url: 'https://www.jiuzhai.com/dynamic/video/videolist', sourceTitle: '九寨沟景区官网' },
    playDurationMinutes: 300,
  },
  {
    id: 'sx-xian-terracotta',
    background: '1974年村民打井时发现兵马俑坑，1979年10月1日建成开放，是秦始皇陵大型陪葬坑遗址上的专题性博物馆。坑内出土与真人真马等大的陶俑陶马8000余件，被誉为「世界第八大奇迹」；秦始皇帝陵（含兵马俑坑）1987年列入《世界遗产名录》。',
    officialUrl: 'https://www.bmy.com.cn/',
    wikiUrl: 'https://baike.baidu.com/item/秦始皇兵马俑博物馆',
    video: null,
    playDurationMinutes: 180,
  },
  {
    id: 'sx-xian-huashan',
    background: '古称「西岳」，五岳之一，位于陕西华阴，以「奇险天下第一山」著称，为距今约7000多万年的花岗岩山体，是道教全真派圣地。1982年列入首批国家重点风景名胜区。看点：长空栈道、鹞子翻身、千尺幢及东峰观日等。',
    officialUrl: 'https://www.hshan.com/',
    wikiUrl: 'https://baike.baidu.com/item/华山',
    video: null,
    playDurationMinutes: 360,
  },
  {
    id: 'yn-lijiang-gucheng',
    background: '又名大研镇，始建于宋末元初（13世纪后期），是纳西族聚居地，融合多民族建筑风格，曾为茶马古道重镇，古城不设城墙。1997年12月以整座古城列入《世界文化遗产名录》，由大研古城、白沙民居建筑群、束河民居建筑群三部分组成。',
    officialUrl: 'http://www.ljgc.gov.cn/',
    wikiUrl: 'https://baike.baidu.com/item/丽江古城',
    video: null,
    playDurationMinutes: 240,
  },
  {
    id: 'yn-dali-cangshan',
    background: '崇圣寺三塔位于大理古城西北、苍山应乐峰下，崇圣寺始建于唐代开元年间，为南诏、大理国皇家寺院。主塔千寻塔建于南诏劝丰佑时期（823—859年），高69.13米，为密檐式砖塔；南北两小塔建于宋代大理国时期。1961年列入首批全国重点文物保护单位。',
    officialUrl: 'https://www.dalisanta.com/',
    wikiUrl: 'https://baike.baidu.com/item/崇圣寺三塔',
    video: { title: '《风花雪月 自在大理》宣传片', url: 'https://www.dalisanta.com/content/read/39.html', sourceTitle: '崇圣寺三塔官网' },
    playDurationMinutes: 120,
  },
  // ===== 华南华中 =====
  {
    id: 'gd-guangzhou-zoo',
    background: '长隆集团始创于1989年，广州长隆旅游度假区位于广州番禺，1997年香江野生动物世界（今长隆野生动物世界）开业，后陆续建成欢乐世界、水上乐园、国际大马戏等。2007年获评国家5A级旅游景区，为中国内地首个获全球主题娱乐协会「全球最佳主题乐园」奖的度假区。',
    officialUrl: 'https://www.chimelong.com',
    wikiUrl: 'https://baike.baidu.com/item/广州长隆旅游度假区',
    video: { title: '长隆品牌片《一起在长隆 一直在童年》', url: 'https://www.xinpianchang.com/a12728125', sourceTitle: '新片场' },
    playDurationMinutes: 300,
  },
  {
    id: 'gd-danxiashan',
    background: '丹霞山位于广东韶关，由白垩纪内陆湖泊沉积的红层经长期侵蚀而成，1928年地质学家冯景兰在此命名「丹霞层」，为「丹霞地貌」命名地。2004年成为全球首批世界地质公园，2010年作为「中国丹霞」列入世界自然遗产。核心看点有赤壁丹崖、阳元石、长老峰等。',
    officialUrl: 'http://dxs.sg.gov.cn',
    wikiUrl: 'https://baike.baidu.com/item/丹霞山',
    video: { title: '央视《自然中国之丹霞山》', url: 'https://tv.cctv.com/2026/05/21/VIDEVbx6NJKnVe4q9hYKaHzi260521.shtml', sourceTitle: '央视网' },
    playDurationMinutes: 240,
  },
  {
    id: 'gx-guilin-lijiang',
    background: '漓江发源于猫儿山，流经桂林、阳朔，宋代已有「桂林山水甲天下」之誉。1982年列为首批国家级风景名胜区，2014年其喀斯特区域作为「中国南方喀斯特」扩展列入世界自然遗产。核心看点为喀斯特峰林、烟雨漓江、象鼻山、九马画山等。',
    officialUrl: 'https://www.liriver.org.cn',
    wikiUrl: 'https://baike.baidu.com/item/桂林漓江风景名胜区',
    video: { title: '央视六集纪录片《漓江》', url: 'https://tv.cctv.com/2024/09/26/VIDEHVXTN2K1FWBOgvtNr8A2240926.shtml', sourceTitle: '央视网' },
    playDurationMinutes: 300,
  },
  {
    id: 'hn-zhangjiajie',
    background: '武陵源位于湖南张家界，由张家界国家森林公园、索溪峪、天子山、杨家界组成，以罕见的石英砂岩峰林著称，有「三千奇峰、八百秀水」之誉。1982年建成中国第一个国家森林公园，1992年列入世界自然遗产。核心看点为袁家界、金鞭溪、百龙天梯等。',
    officialUrl: 'http://www.hnzjj.com',
    wikiUrl: 'https://baike.baidu.com/item/武陵源风景名胜区',
    video: { title: '央视《世界自然遗产武陵源》', url: 'https://tv.cctv.com/yskd/special/wly/index.shtml', sourceTitle: '央视网' },
    playDurationMinutes: 360,
  },
  {
    id: 'hn-shaolin',
    background: '少林寺位于河南登封嵩山少室山麓，始建于北魏太和十九年（495年），为北魏孝文帝敕建。菩提达摩在此面壁九年传禅，被尊为禅宗初祖，故有「禅宗祖庭」之称；唐初十三棍僧救秦王李世民，获「天下第一名刹」之誉。现为世界文化遗产「天地之中」组成部分，以禅、武、医闻名。',
    officialUrl: 'http://www.shaolin.org.cn',
    wikiUrl: 'https://baike.baidu.com/item/少林寺',
    video: null,
    playDurationMinutes: 180,
  },
  {
    id: 'xz-potala',
    background: '布达拉宫位于拉萨红山，始建于7世纪吐蕃松赞干布时期，为迎娶文成公主所建，后毁于战乱。1645年五世达赖重建，此后成为历世达赖喇嘛冬宫及西藏政教合一统治中心。1961年列为首批全国重点文物保护单位，1994年列入世界文化遗产，以红宫、白宫、历代达赖灵塔为看点。',
    officialUrl: 'http://www.potalapalace.cn',
    wikiUrl: 'https://baike.baidu.com/item/布达拉宫',
    video: null,
    playDurationMinutes: 180,
  },
  // ===== 边疆 =====
  {
    id: 'xj-tianchi',
    background: '天池古称「瑶池」，位于新疆阜康博格达峰北麓，为高山堰塞湖，相传周穆王曾在此与西王母相会；「天池」之名由清乾隆年间新疆都统明亮定名。1982年列入全国首批重点风景名胜区，2013年作为「新疆天山」组成部分入选世界自然遗产。核心看点为海拔1910米的高山湖泊与雪峰森林。',
    officialUrl: 'http://www.xjtstc.com',
    wikiUrl: 'https://baike.baidu.com/item/天山天池',
    video: { title: '官方文旅宣传片《遇见天山天池》', url: 'https://www.bilibili.com/video/BV1QDXAB8E2T/', sourceTitle: '新疆天池管理委员会等联合出品' },
    playDurationMinutes: 240,
  },
  {
    id: 'gs-dunhuang-mogao',
    background: '莫高窟（千佛洞）位于甘肃敦煌鸣沙山东麓，始建于前秦建元二年（366年），由僧人乐僔开凿首窟，此后历代营造千年不辍，现存洞窟735个、壁画约4.5万平方米、彩塑2000余尊，为世界现存规模最大、内容最丰富的佛教艺术宝库。1961年列为全国重点文物保护单位，1987年列入世界文化遗产。',
    officialUrl: 'http://www.dha.ac.cn',
    wikiUrl: 'https://baike.baidu.com/item/莫高窟',
    video: { title: '敦煌研究院官方系列《云赏敦煌》', url: 'https://www.bilibili.com/video/BV1gY4y1f7b1/', sourceTitle: '敦煌研究院官方B站' },
    playDurationMinutes: 240,
  },
  {
    id: 'hn-sanya-yalong',
    background: '亚龙湾位于海南三亚市东南28公里，为半月形海湾，有「天下第一湾」之称。原为偏远渔村，1992年10月经国务院批准设立为国家旅游度假区，是全国首批12个国家级旅游度假区之一。区内形成滨海度假酒店集群，为海南标志性度假胜地。',
    officialUrl: 'http://www.yalongbay.net',
    wikiUrl: 'https://baike.baidu.com/item/亚龙湾',
    video: null,
    playDurationMinutes: 240,
  },
];

for (const it of items) {
  writeFileSync(join(DIR, `${it.id}.json`), JSON.stringify(it, null, 2));
}
console.log(`✓ ${items.length} 个简要素材 JSON 已生成到 data/materials/brief/`);
