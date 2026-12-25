/**
 * 景点数据骨架生成 —— 建立 attractions.json 的结构与初始条目。
 *
 * 真实素材（讲解/图片/来源）在 M7 逐景点采集后回填。
 * 初始骨架保证：前端/后端数据结构可用、全国概览能显示代表性景点。
 */
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const ATTR_DIR = join(ROOT, 'data', 'attractions');
mkdirSync(ATTR_DIR, { recursive: true });

/**
 * 骨架景点（浙江 5A 为主 + 代表性 4A/3A/2A + 酒店/故居/古村落/都市居所）。
 * 坐标/regionPath 依据行政区划数据（GCJ-02，高德坐标系）。
 * 具体采集值（坐标核验、讲解、图片）在 M7 完成。
 */
const attractions = [
  // ============ 浙江省 5A 景区（代表性首批） ============
  {
    id: 'zj-hangzhou-westlake',
    name: '杭州西湖风景名胜区',
    type: '5A',
    tags: ['nature', 'humanity', 'history', 'tangible'],
    regionAdcode: '330106', // 杭州市·西湖区
    regionPath: ['330000', '330100', '330106'],
    location: [120.1384, 30.2455],
    hasDetail: false,
  },
  {
    id: 'zj-hangzhou-lingshan',
    name: '杭州灵隐寺景区',
    type: '5A',
    tags: ['ancient', 'humanity', 'history', 'tangible'],
    regionAdcode: '330106',
    regionPath: ['330000', '330100', '330106'],
    location: [120.1014, 30.2431],
    hasDetail: false,
  },
  {
    id: 'zj-tonglu-yanziyan',
    name: '桐庐瑶琳仙境景区',
    type: '5A',
    tags: ['nature', 'non_nature'],
    regionAdcode: '330122', // 杭州市·桐庐县
    regionPath: ['330000', '330100', '330122'],
    location: [119.6249, 29.7928],
    hasDetail: false,
  },
  {
    id: 'zj-qiandao-hu',
    name: '千岛湖风景区',
    type: '5A',
    tags: ['nature', 'history'],
    regionAdcode: '330127', // 杭州市·淳安县
    regionPath: ['330000', '330100', '330127'],
    location: [119.0433, 29.6054],
    hasDetail: false,
  },
  {
    id: 'zj-jiaxing-wuzhen',
    name: '乌镇景区',
    type: '5A',
    tags: ['ancient', 'humanity', 'history', 'tangible'],
    regionAdcode: '330483', // 嘉兴市·桐乡市
    regionPath: ['330000', '330400', '330483', '33048301', '3304830101'], // 乌镇镇→乌镇西栅景区村
    location: [120.4871, 30.7433],
    hasDetail: false,
  },
  {
    id: 'zj-jiaxing-nanhu',
    name: '南湖旅游区',
    type: '5A',
    tags: ['history', 'humanity', 'nature'],
    regionAdcode: '330402', // 嘉兴市·南湖区
    regionPath: ['330000', '330400', '330402'],
    location: [120.7678, 30.7531],
    hasDetail: false,
  },
  {
    id: 'zj-wenzhou-yandang',
    name: '雁荡山风景名胜区',
    type: '5A',
    tags: ['nature', 'history'],
    regionAdcode: '330382', // 温州市·乐清市
    regionPath: ['330000', '330300', '330382'],
    location: [121.0862, 28.3484],
    hasDetail: false,
  },
  {
    id: 'zj-shaoxing-luxun',
    name: '绍兴鲁迅故里·沈园景区',
    type: '5A',
    tags: ['history', 'humanity', 'tangible'],
    regionAdcode: '330602', // 绍兴市·越城区
    regionPath: ['330000', '330600', '330602'],
    location: [120.5794, 29.9977],
    hasDetail: false,
  },
  {
    id: 'zj-shaoxing-xinchang',
    name: '新昌大佛寺文化旅游区',
    type: '5A',
    tags: ['ancient', 'humanity', 'history'],
    regionAdcode: '330624', // 绍兴市·新昌县
    regionPath: ['330000', '330600', '330624'],
    location: [120.9029, 29.4890],
    hasDetail: false,
  },
  {
    id: 'zj-taizhou-tiantai',
    name: '天台山旅游景区',
    type: '5A',
    tags: ['nature', 'history', 'ancient'],
    regionAdcode: '331023', // 台州市·天台县
    regionPath: ['330000', '331000', '331023'],
    location: [121.0270, 29.1685],
    hasDetail: false,
  },
  {
    id: 'zj-taizhou-shenxianju',
    name: '神仙居景区',
    type: '5A',
    tags: ['nature'],
    regionAdcode: '331024', // 台州市·仙居县
    regionPath: ['330000', '331000', '331024'],
    location: [120.5300, 28.7126],
    hasDetail: false,
  },
  {
    id: 'zj-lishui-xianju',
    name: '仙都风景名胜区',
    type: '5A',
    tags: ['nature', 'history'],
    regionAdcode: '331122', // 丽水市·缙云县
    regionPath: ['330000', '331100', '331122'],
    location: [120.0928, 28.6508],
    hasDetail: false,
  },
  {
    id: 'zj-ningbo-xikou',
    name: '溪口雪窦山风景名胜区',
    type: '5A',
    tags: ['history', 'nature', 'humanity'],
    regionAdcode: '330283', // 宁波市·奉化区
    regionPath: ['330000', '330200', '330283'],
    location: [121.2797, 29.6897],
    hasDetail: false,
  },
  // ============ 代表性 4A / 3A / 2A ============
  {
    id: 'zj-hangzhou-yuhang-tangqi',
    name: '塘栖古镇',
    type: '4A',
    tags: ['ancient', 'humanity', 'history', 'tangible'],
    regionAdcode: '330113', // 杭州市·临平区
    regionPath: ['330000', '330100', '330113'],
    location: [120.1920, 30.4730],
    hasDetail: false,
  },
  {
    id: 'zj-wenzhou-jintai',
    name: '温州江心屿景区',
    type: '4A',
    tags: ['history', 'nature', 'tangible'],
    regionAdcode: '330302', // 温州市·鹿城区
    regionPath: ['330000', '330300', '330302'],
    location: [120.6456, 28.0200],
    hasDetail: false,
  },
  {
    id: 'zj-hangzhou-liangzhu',
    name: '良渚古城遗址公园',
    type: '4A',
    tags: ['ancient', 'history', 'tangible'],
    regionAdcode: '330110', // 杭州市·余杭区
    regionPath: ['330000', '330100', '330110'],
    location: [119.9811, 30.3954],
    hasDetail: false,
  },
  {
    id: 'zj-jinhua-bagua',
    name: '兰溪诸葛八卦村',
    type: '4A',
    tags: ['ancient', 'history', 'tangible'],
    regionAdcode: '330781', // 金华市·兰溪市
    regionPath: ['330000', '330700', '330781', '33078101', '3307810101'], // 诸葛镇→诸葛八卦村
    location: [119.4401, 29.2250],
    hasDetail: false,
  },
  {
    id: 'zj-nanxun-guzhen',
    name: '南浔古镇',
    type: '4A',
    tags: ['ancient', 'humanity', 'history'],
    regionAdcode: '330503', // 湖州市·南浔区
    regionPath: ['330000', '330500', '330503', '33050301', '3305030101'], // 南浔镇→南浔古镇村
    location: [120.4214, 30.8791],
    hasDetail: false,
  },
  {
    id: 'zj-yongjia-nanxijiang',
    name: '楠溪江风景名胜区',
    type: '4A',
    tags: ['nature', 'history'],
    regionAdcode: '330324', // 温州市·永嘉县
    regionPath: ['330000', '330300', '330324'],
    location: [120.6893, 28.3721],
    hasDetail: false,
  },
  // ============ 3A / 2A 景区 ============
  {
    id: 'zj-hangzhou-hupao',
    name: '虎跑梦泉景区',
    type: '3A',
    tags: ['nature', 'history', 'humanity'],
    regionAdcode: '330106', // 杭州市·西湖区
    regionPath: ['330000', '330100', '330106'],
    location: [120.1236, 30.2162],
    hasDetail: false,
  },
  {
    id: 'zj-hangzhou-longjing',
    name: '龙井问茶景区',
    type: '3A',
    tags: ['nature', 'humanity', 'intangible'],
    regionAdcode: '330106',
    regionPath: ['330000', '330100', '330106'],
    location: [120.1161, 30.2218],
    hasDetail: false,
  },
  {
    id: 'zj-hangzhou-qinghes',
    name: '清河坊历史文化街区',
    type: '2A',
    tags: ['ancient', 'humanity', 'history', 'intangible'],
    regionAdcode: '330102', // 杭州市·上城区
    regionPath: ['330000', '330100', '330102'],
    location: [120.1699, 30.2428],
    hasDetail: false,
  },
  {
    id: 'zj-shaoxing-xianheng',
    name: '绍兴咸亨酒店',
    type: '2A',
    tags: ['humanity', 'history', 'intangible'],
    regionAdcode: '330602', // 绍兴市·越城区
    regionPath: ['330000', '330600', '330602'],
    location: [120.5844, 29.9980],
    hasDetail: false,
  },
  // ============ 名人故居 ============
  {
    id: 'zj-jinhua-aiqing',
    name: '义乌陈望道故居',
    type: 'residence',
    tags: ['history', 'humanity'],
    regionAdcode: '330782', // 金华市·义乌市
    regionPath: ['330000', '330700', '330782'],
    location: [120.0784, 29.3064],
    hasDetail: false,
  },
  // ============ 古村落 ============
  {
    id: 'zj-fuyang-longmen',
    name: '富阳龙门古镇',
    type: 'ancient_village',
    tags: ['ancient', 'history', 'tangible'],
    regionAdcode: '330111', // 杭州市·富阳区
    regionPath: ['330000', '330100', '330111', '33011101', '3301110101'], // 龙门镇→龙门古镇村
    location: [119.9600, 29.9213],
    hasDetail: false,
  },
  // ============ 现代化都市居所 ============
  {
    id: 'zj-hangzhou-qianjiang',
    name: '杭州钱江新城CBD',
    type: 'urban_residence',
    tags: ['modern', 'non_nature'],
    regionAdcode: '330102', // 杭州市·上城区
    regionPath: ['330000', '330100', '330102'],
    location: [120.2108, 30.2429],
    hasDetail: false,
  },
  // ============ 经济型酒店 ============
  {
    id: 'zj-hangzhou-ht-westlake',
    name: '如家酒店（杭州西湖店）',
    type: 'hotel',
    tags: ['modern', 'non_nature'],
    regionAdcode: '330106',
    regionPath: ['330000', '330100', '330106'],
    location: [120.1455, 30.2460],
    hasDetail: false,
  },
  // ============ 全国其他省份代表性景点（概览标注） ============
  // 北京
  {
    id: 'bj-gugong',
    name: '故宫博物院',
    type: '5A',
    tags: ['ancient', 'history', 'humanity', 'tangible'],
    regionAdcode: '110101',
    regionPath: ['110000', '110100', '110101'],
    location: [116.3971, 39.9172],
    hasDetail: false,
  },
  {
    id: 'bj-badaling',
    name: '八达岭长城',
    type: '5A',
    tags: ['ancient', 'history', 'tangible'],
    regionAdcode: '110119', // 北京市·延庆区
    regionPath: ['110000', '110100', '110119'],
    location: [116.0101, 40.3588],
    hasDetail: false,
  },
  // 上海
  {
    id: 'sh-waitan',
    name: '上海外滩',
    type: '4A',
    tags: ['modern', 'history', 'humanity'],
    regionAdcode: '310101',
    regionPath: ['310000', '310100', '310101'],
    location: [121.4900, 31.2397],
    hasDetail: false,
  },
  {
    id: 'sh-yuyuan',
    name: '豫园',
    type: '4A',
    tags: ['ancient', 'history', 'humanity', 'tangible'],
    regionAdcode: '310101',
    regionPath: ['310000', '310100', '310101'],
    location: [121.4911, 31.2268],
    hasDetail: false,
  },
  // 江苏
  {
    id: 'js-suzhou-zhuozhengyuan',
    name: '苏州拙政园',
    type: '5A',
    tags: ['ancient', 'history', 'tangible'],
    regionAdcode: '320508', // 苏州市·姑苏区
    regionPath: ['320000', '320500', '320508'],
    location: [120.6254, 31.3220],
    hasDetail: false,
  },
  {
    id: 'js-nanjing-sunzhongshan',
    name: '南京中山陵',
    type: '5A',
    tags: ['history', 'humanity', 'tangible'],
    regionAdcode: '320104', // 南京市·秦淮区
    regionPath: ['320000', '320100', '320104'],
    location: [118.8489, 32.0611],
    hasDetail: false,
  },
  // 四川
  {
    id: 'sc-chengdu-panda',
    name: '成都大熊猫繁育研究基地',
    type: '5A',
    tags: ['nature', 'non_nature'],
    regionAdcode: '510108', // 成都市·成华区
    regionPath: ['510000', '510100', '510108'],
    location: [104.1540, 30.7360],
    hasDetail: false,
  },
  {
    id: 'sc-jiuzhaigou',
    name: '九寨沟风景名胜区',
    type: '5A',
    tags: ['nature', 'non_nature'],
    regionAdcode: '513225', // 阿坝州·九寨沟县
    regionPath: ['510000', '513200', '513225'],
    location: [103.9218, 33.2595],
    hasDetail: false,
  },
  // 陕西
  {
    id: 'sx-xian-terracotta',
    name: '秦始皇兵马俑博物馆',
    type: '5A',
    tags: ['ancient', 'history', 'tangible'],
    regionAdcode: '610104', // 西安市·莲湖区（临潼区 610115）
    regionPath: ['610000', '610100', '610115'],
    location: [109.2829, 34.3840],
    hasDetail: false,
  },
  {
    id: 'sx-xian-huashan',
    name: '华山风景名胜区',
    type: '5A',
    tags: ['nature', 'history'],
    regionAdcode: '610502', // 渭南市·华阴市
    regionPath: ['610000', '610500', '610502'],
    location: [110.0826, 34.4839],
    hasDetail: false,
  },
  // 云南
  {
    id: 'yn-lijiang-gucheng',
    name: '丽江古城',
    type: '5A',
    tags: ['ancient', 'history', 'humanity', 'tangible'],
    regionAdcode: '530702', // 丽江市·古城区
    regionPath: ['530000', '530700', '530702'],
    location: [100.2297, 26.8722],
    hasDetail: false,
  },
  {
    id: 'yn-dali-cangshan',
    name: '大理崇圣寺三塔',
    type: '5A',
    tags: ['ancient', 'history', 'tangible'],
    regionAdcode: '532901', // 大理州·大理市
    regionPath: ['530000', '532900', '532901'],
    location: [100.1473, 25.7060],
    hasDetail: false,
  },
  // 广东
  {
    id: 'gd-guangzhou-zoo',
    name: '广州长隆旅游度假区',
    type: '5A',
    tags: ['nature', 'non_nature'],
    regionAdcode: '440113',
    regionPath: ['440000', '440100', '440113'],
    location: [113.3126, 23.0013],
    hasDetail: false,
  },
  {
    id: 'gd-danxiashan',
    name: '丹霞山风景名胜区',
    type: '5A',
    tags: ['nature'],
    regionAdcode: '440224', // 韶关市·仁化县
    regionPath: ['440000', '440200', '440224'],
    location: [113.7410, 25.0119],
    hasDetail: false,
  },
  // 广西
  {
    id: 'gx-guilin-lijiang',
    name: '桂林漓江风景名胜区',
    type: '5A',
    tags: ['nature', 'history'],
    regionAdcode: '450305', // 桂林市·雁山区（阳朔 450321）
    regionPath: ['450000', '450300', '450321'],
    location: [110.4948, 24.7798],
    hasDetail: false,
  },
  // 湖南
  {
    id: 'hn-zhangjiajie',
    name: '张家界武陵源风景名胜区',
    type: '5A',
    tags: ['nature'],
    regionAdcode: '430811', // 张家界市·武陵源区
    regionPath: ['430000', '430800', '430811'],
    location: [110.5361, 29.3473],
    hasDetail: false,
  },
  // 河南
  {
    id: 'hn-shaolin',
    name: '嵩山少林寺',
    type: '5A',
    tags: ['ancient', 'history', 'tangible'],
    regionAdcode: '410122', // 郑州市·中牟县（登封 410185）
    regionPath: ['410000', '410100', '410185'],
    location: [112.9445, 34.5076],
    hasDetail: false,
  },
  // 新疆
  {
    id: 'xj-tianchi',
    name: '天山天池风景名胜区',
    type: '5A',
    tags: ['nature'],
    regionAdcode: '652302', // 昌吉州·阜康市
    regionPath: ['650000', '652300', '652302'],
    location: [88.1186, 43.8833],
    hasDetail: false,
  },
  // 西藏
  {
    id: 'xz-potala',
    name: '布达拉宫',
    type: '5A',
    tags: ['ancient', 'history', 'tangible'],
    regionAdcode: '540102', // 拉萨市·城关区
    regionPath: ['540000', '540100', '540102'],
    location: [91.1171, 29.6573],
    hasDetail: false,
  },
  // 甘肃
  {
    id: 'gs-dunhuang-mogao',
    name: '敦煌莫高窟',
    type: '5A',
    tags: ['ancient', 'history', 'tangible'],
    regionAdcode: '620982', // 酒泉市·敦煌市
    regionPath: ['620000', '620900', '620982'],
    location: [94.8096, 40.0375],
    hasDetail: false,
  },
  // 海南
  {
    id: 'hn-sanya-yalong',
    name: '三亚亚龙湾国家旅游度假区',
    type: '5A',
    tags: ['nature', 'non_nature'],
    regionAdcode: '460202', // 三亚市·吉阳区（亚龙湾属吉阳）
    regionPath: ['460000', '460200', '460202'],
    location: [109.6486, 18.2360],
    hasDetail: false,
  },
  // ============ 现代化建筑地标 ============
  {
    id: 'sh-center-tower',
    name: '上海中心大厦',
    type: 'urban_residence',
    tags: ['modern', 'non_nature'],
    regionAdcode: '310115', // 上海市·浦东新区
    regionPath: ['310000', '310100', '310115'],
    location: [121.5056, 31.2356],
    hasDetail: false,
  },
  {
    id: 'sh-shanghai-tower',
    name: '上海金茂大厦',
    type: 'urban_residence',
    tags: ['modern', 'non_nature'],
    regionAdcode: '310115',
    regionPath: ['310000', '310100', '310115'],
    location: [121.5063, 31.2389],
    hasDetail: false,
  },
  {
    id: 'gd-guangzhou-tower',
    name: '广州塔（小蛮腰）',
    type: 'urban_residence',
    tags: ['modern', 'non_nature'],
    regionAdcode: '440105', // 广州市·海珠区
    regionPath: ['440000', '440100', '440105'],
    location: [113.3245, 23.1064],
    hasDetail: false,
  },
  {
    id: 'bj-citic-tower',
    name: '北京中信大厦（中国尊）',
    type: 'urban_residence',
    tags: ['modern', 'non_nature'],
    regionAdcode: '110105', // 北京市·朝阳区
    regionPath: ['110000', '110100', '110105'],
    location: [116.4666, 39.9135],
    hasDetail: false,
  },
  {
    id: 'sz-pingan-tower',
    name: '深圳平安金融中心',
    type: 'urban_residence',
    tags: ['modern', 'non_nature'],
    regionAdcode: '440304', // 深圳市·福田区
    regionPath: ['440000', '440300', '440304'],
    location: [114.0566, 22.5333],
    hasDetail: false,
  },
  {
    id: 'cd-chifeng-tower',
    name: '成都天府熊猫塔',
    type: 'urban_residence',
    tags: ['modern', 'non_nature'],
    regionAdcode: '510106', // 成都市·金牛区
    regionPath: ['510000', '510100', '510106'],
    location: [104.0805, 30.6682],
    hasDetail: false,
  },
  {
    id: 'xa-bell-tower',
    name: '西安钟楼',
    type: 'urban_residence',
    tags: ['ancient', 'history', 'tangible'],
    regionAdcode: '610103', // 西安市·碑林区
    regionPath: ['610000', '610100', '610103'],
    location: [108.9420, 34.2610],
    hasDetail: false,
  },
  // ============ 小众/冷门景点 ============
  {
    id: 'sh-tianzifang',
    name: '上海田子坊',
    type: 'ancient_village',
    tags: ['humanity', 'history', 'modern'],
    regionAdcode: '310104', // 上海市·徐汇区
    regionPath: ['310000', '310100', '310104'],
    location: [121.4630, 31.2094],
    hasDetail: false,
  },
  {
    id: 'sh-wukang-mansion',
    name: '上海武康大楼',
    type: 'urban_residence',
    tags: ['modern', 'history', 'humanity'],
    regionAdcode: '310104',
    regionPath: ['310000', '310100', '310104'],
    location: [121.4403, 31.2140],
    hasDetail: false,
  },
  {
    id: 'bj-798-artzone',
    name: '北京798艺术区',
    type: 'urban_residence',
    tags: ['modern', 'humanity', 'non_nature'],
    regionAdcode: '110105',
    regionPath: ['110000', '110100', '110105'],
    location: [116.4984, 39.9843],
    hasDetail: false,
  },
  {
    id: 'bj-summer-palace',
    name: '北京什刹海',
    type: '3A',
    tags: ['history', 'nature', 'humanity'],
    regionAdcode: '110102', // 北京市·西城区
    regionPath: ['110000', '110100', '110102'],
    location: [116.3886, 39.9405],
    hasDetail: false,
  },
  {
    id: 'cd-kuanzhai',
    name: '成都宽窄巷子',
    type: '4A',
    tags: ['history', 'humanity', 'ancient'],
    regionAdcode: '510105', // 成都市·青羊区
    regionPath: ['510000', '510100', '510105'],
    location: [104.0654, 30.6698],
    hasDetail: false,
  },
  {
    id: 'cd-dujiangyan',
    name: '都江堰景区',
    type: '5A',
    tags: ['ancient', 'history', 'tangible'],
    regionAdcode: '510181', // 成都市·都江堰市
    regionPath: ['510000', '510100', '510181'],
    location: [103.6195, 31.0071],
    hasDetail: false,
  },
  {
    id: 'xa-huimin-street',
    name: '西安回民街',
    type: '3A',
    tags: ['humanity', 'history', 'intangible'],
    regionAdcode: '610102', // 西安市·新城区（回坊属莲湖）
    regionPath: ['610000', '610100', '610104'],
    location: [108.9353, 34.2630],
    hasDetail: false,
  },
  {
    id: 'gz-shamian',
    name: '广州沙面岛',
    type: '4A',
    tags: ['history', 'humanity', 'tangible'],
    regionAdcode: '440103', // 广州市·荔湾区
    regionPath: ['440000', '440100', '440103'],
    location: [113.2386, 23.1102],
    hasDetail: false,
  },
  {
    id: 'sz-wangyezhou',
    name: '深圳甘坑客家小镇',
    type: '4A',
    tags: ['history', 'humanity', 'ancient'],
    regionAdcode: '440307', // 深圳市·龙岗区
    regionPath: ['440000', '440300', '440307'],
    location: [114.1215, 22.6503],
    hasDetail: false,
  },
  {
    id: 'suzhou-pingjiang',
    name: '苏州平江路',
    type: '4A',
    tags: ['history', 'humanity', 'ancient'],
    regionAdcode: '320508',
    regionPath: ['320000', '320500', '320508'],
    location: [120.6283, 31.3125],
    hasDetail: false,
  },
  {
    id: 'nj-laomendong',
    name: '南京老门东',
    type: '4A',
    tags: ['history', 'humanity', 'ancient'],
    regionAdcode: '320104',
    regionPath: ['320000', '320100', '320104'],
    location: [118.7919, 32.0065],
    hasDetail: false,
  },
  {
    id: 'dl-xinghai',
    name: '大连星海广场',
    type: '3A',
    tags: ['modern', 'nature'],
    regionAdcode: '210204', // 大连市·沙河口区
    regionPath: ['210000', '210200', '210204'],
    location: [121.5847, 38.8700],
    hasDetail: false,
  },
  {
    id: 'qd-zhanqiao',
    name: '青岛栈桥',
    type: '4A',
    tags: ['history', 'nature'],
    regionAdcode: '370202', // 青岛市·市南区
    regionPath: ['370000', '370200', '370202'],
    location: [120.3213, 36.0618],
    hasDetail: false,
  },
  {
    id: 'wh-yellow-crane',
    name: '武汉黄鹤楼',
    type: '5A',
    tags: ['ancient', 'history', 'tangible'],
    regionAdcode: '420103', // 武汉市·武昌区
    regionPath: ['420000', '420100', '420103'],
    location: [114.3076, 30.5467],
    hasDetail: false,
  },
  {
    id: 'cq-hongyadong',
    name: '重庆洪崖洞',
    type: '4A',
    tags: ['modern', 'humanity', 'tangible'],
    regionAdcode: '500103', // 重庆市·渝中区
    regionPath: ['500000', '500100', '500103'],
    location: [106.5783, 29.5634],
    hasDetail: false,
  },
  {
    id: 'cs-yuelu',
    name: '长沙岳麓山',
    type: '5A',
    tags: ['nature', 'history', 'humanity'],
    regionAdcode: '430104', // 长沙市·岳麓区
    regionPath: ['430000', '430100', '430104'],
    location: [112.9388, 28.1900],
    hasDetail: false,
  },
];

// ---- 合并已采集素材：若 attractions.json 已存在且含 detail，保留这些 detail ----
// 防止重新生成骨架时把 build-attraction-data.mjs 采集写入的素材覆盖掉。
const ATTR_FILE = join(ATTR_DIR, 'attractions.json');
let existing = [];
try {
  existing = JSON.parse(readFileSync(ATTR_FILE, 'utf-8'));
} catch {
  existing = [];
}
const detailMap = new Map(existing.filter((a) => a.hasDetail).map((a) => [a.id, a]));

const merged = attractions.map((a) => {
  const saved = detailMap.get(a.id);
  if (saved) {
    // 骨架仅更新非 detail 字段（坐标/标签等），保留已采集素材
    return { ...saved, ...a, hasDetail: true, detail: saved.detail };
  }
  return a;
});

writeFileSync(ATTR_FILE, JSON.stringify(merged, null, 2));
console.log(`✓ data/attractions/attractions.json (${merged.length} 个景点，${detailMap.size} 个保留已采集素材)`);
