/**
 * 乡镇级数据生成 · 全国扩展 —— 为各省景点密集的重点区县补充乡镇/街道点位。
 *
 * 与 build-towns.mjs（浙江试点）相同规格：中心点 + 示意半径，adcode 确定性生成。
 * 乡镇名为真实乡镇/街道名称，坐标为公开地理参考近似值（GCJ-02）。
 * 输出：data/regions/towns/{districtAdcode}.json
 *
 * 运行：node scripts/build-towns-nationwide.mjs
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const TOWNS_DIR = join(ROOT, 'data', 'regions', 'towns');
mkdirSync(TOWNS_DIR, { recursive: true });

const townsByDistrict = {
  // ===== 北京 =====
  '110114': [ // 昌平区（十三陵）
    { name: '十三陵镇', center: [116.2264, 40.2739], radius: 6000 },
    { name: '南口镇', center: [116.1186, 40.2389], radius: 5000 },
    { name: '小汤山镇', center: [116.3856, 40.1767], radius: 4500 },
  ],
  '110119': [ // 延庆区（八达岭）
    { name: '八达岭镇', center: [116.0069, 40.3592], radius: 5000 },
    { name: '康庄镇', center: [115.8956, 40.3836], radius: 4500 },
    { name: '旧县镇', center: [116.0536, 40.5439], radius: 5000 },
  ],
  // ===== 天津 =====
  '120225': [ // 蓟州区（盘山/黄崖关）
    { name: '官庄镇', center: [117.3167, 40.0667], radius: 5000 },
    { name: '下营镇', center: [117.4667, 40.2167], radius: 5500 },
    { name: '渔阳镇', center: [117.4000, 40.0333], radius: 4000 },
  ],
  // ===== 河北 =====
  '130802': [ // 承德·双桥区（避暑山庄）
    { name: '狮子沟镇', center: [117.9500, 41.0000], radius: 4000 },
    { name: '双峰寺镇', center: [117.9833, 41.0167], radius: 4500 },
    { name: '大石庙镇', center: [117.9667, 40.9333], radius: 4000 },
  ],
  '130303': [ // 秦皇岛·山海关区
    { name: '第一关镇', center: [119.7667, 40.0000], radius: 3500 },
    { name: '石河镇', center: [119.7833, 40.0333], radius: 4000 },
    { name: '孟姜镇', center: [119.8167, 40.0167], radius: 4000 },
  ],
  // ===== 山西 =====
  '140728': [ // 晋中·平遥县
    { name: '古陶镇', center: [112.1833, 37.2000], radius: 3500 },
    { name: '中都乡', center: [112.1500, 37.1833], radius: 4000 },
    { name: '岳壁乡', center: [112.2167, 37.2167], radius: 4500 },
  ],
  '140922': [ // 忻州·五台县（五台山）
    { name: '台怀镇', center: [113.6000, 39.0000], radius: 5000 },
    { name: '金岗库乡', center: [113.5667, 38.9667], radius: 5000 },
    { name: '豆村镇', center: [113.4000, 38.8500], radius: 4500 },
  ],
  // ===== 内蒙古 =====
  '152923': [ // 阿拉善·额济纳旗（胡杨林）
    { name: '达来呼布镇', center: [101.0667, 41.9500], radius: 6000 },
    { name: '东风镇', center: [100.9500, 41.8000], radius: 8000 },
    { name: '苏泊淖尔苏木', center: [101.1500, 42.0500], radius: 8000 },
  ],
  '150627': [ // 鄂尔多斯·伊金霍洛旗（成吉思汗陵）
    { name: '伊金霍洛镇', center: [109.7500, 39.3500], radius: 5000 },
    { name: '阿勒腾席热镇', center: [109.7333, 39.5667], radius: 4500 },
    { name: '札萨克镇', center: [109.5833, 39.4333], radius: 5000 },
  ],
  // ===== 辽宁 =====
  '210103': [ // 沈阳·沈河区（沈阳故宫）
    { name: '皇城街道', center: [123.4500, 41.7950], radius: 2000 },
    { name: '风雨坛街道', center: [123.4400, 41.7900], radius: 2000 },
    { name: '滨河街道', center: [123.4450, 41.7800], radius: 2000 },
  ],
  '210202': [ // 大连·中山区（老虎滩）
    { name: '老虎滩街道', center: [121.6800, 38.8700], radius: 3000 },
    { name: '桃源街道', center: [121.6600, 38.8800], radius: 2500 },
    { name: '葵英街道', center: [121.6500, 38.8900], radius: 2500 },
  ],
  // ===== 吉林 =====
  '222426': [ // 延边·安图县（长白山）
    { name: '二道白河镇', center: [128.1167, 42.4500], radius: 6000 },
    { name: '松江镇', center: [128.2500, 42.5500], radius: 5000 },
    { name: '明月镇', center: [128.9000, 42.5833], radius: 5000 },
  ],
  '220582': [ // 通化·集安市（高句丽遗址）
    { name: '太王镇', center: [126.1833, 41.1167], radius: 5000 },
    { name: '青石镇', center: [126.2500, 41.1500], radius: 4500 },
    { name: '麻线乡', center: [126.1500, 41.0833], radius: 4500 },
  ],
  // ===== 黑龙江 =====
  '232701': [ // 大兴安岭·漠河市（北极村）
    { name: '北极镇', center: [122.5333, 53.4667], radius: 8000 },
    { name: '西林吉镇', center: [122.5333, 52.9667], radius: 6000 },
    { name: '兴安镇', center: [123.0500, 53.2833], radius: 7000 },
  ],
  '231084': [ // 牡丹江·宁安市（镜泊湖）
    { name: '镜泊镇', center: [128.6333, 43.7667], radius: 6000 },
    { name: '渤海镇', center: [129.0500, 43.9667], radius: 5000 },
    { name: '宁安镇', center: [129.4667, 44.3333], radius: 4500 },
  ],
  // ===== 上海 =====
  '310118': [ // 青浦区（朱家角）
    { name: '朱家角镇', center: [121.0531, 31.1097], radius: 4000 },
    { name: '金泽镇', center: [120.9333, 31.0667], radius: 4500 },
    { name: '练塘镇', center: [121.0167, 31.0167], radius: 4000 },
  ],
  // ===== 江苏 =====
  '320583': [ // 苏州·昆山市（周庄）
    { name: '周庄镇', center: [120.8500, 31.1167], radius: 3500 },
    { name: '锦溪镇', center: [120.9000, 31.1000], radius: 3500 },
    { name: '千灯镇', center: [121.0167, 31.2667], radius: 4000 },
  ],
  '320102': [ // 南京·玄武区（中山陵）
    { name: '孝陵卫街道', center: [118.8600, 32.0400], radius: 3000 },
    { name: '玄武门街道', center: [118.7900, 32.0700], radius: 2500 },
    { name: '梅园新村街道', center: [118.8000, 32.0500], radius: 2500 },
  ],
  // ===== 安徽 =====
  '341023': [ // 黄山·黟县（宏村/西递）
    { name: '宏村镇', center: [117.9833, 29.9167], radius: 4000 },
    { name: '西递镇', center: [117.9833, 29.9000], radius: 4000 },
    { name: '碧阳镇', center: [117.9333, 29.9167], radius: 3500 },
  ],
  '341021': [ // 黄山·歙县（徽州古城）
    { name: '徽城镇', center: [118.4333, 29.8667], radius: 3500 },
    { name: '深渡镇', center: [118.6000, 29.8500], radius: 4500 },
    { name: '许村镇', center: [118.3500, 29.9500], radius: 4000 },
  ],
  // ===== 福建 =====
  '350782': [ // 南平·武夷山市
    { name: '武夷街道', center: [118.0167, 27.7167], radius: 4500 },
    { name: '星村镇', center: [117.9667, 27.6667], radius: 5000 },
    { name: '五夫镇', center: [118.1333, 27.6333], radius: 4500 },
  ],
  '350803': [ // 龙岩·永定区（土楼）
    { name: '湖坑镇', center: [116.9667, 24.5833], radius: 4500 },
    { name: '高头乡', center: [117.0000, 24.6167], radius: 4000 },
    { name: '下洋镇', center: [116.9167, 24.5500], radius: 4500 },
  ],
  // ===== 江西 =====
  '360483': [ // 九江·庐山市（庐山）
    { name: '牯岭镇', center: [115.9833, 29.5667], radius: 4000 },
    { name: '海会镇', center: [116.0500, 29.5500], radius: 4500 },
    { name: '温泉镇', center: [115.9500, 29.4833], radius: 4000 },
  ],
  '361130': [ // 上饶·婺源县
    { name: '江湾镇', center: [118.0500, 29.3833], radius: 4000 },
    { name: '紫阳镇', center: [117.8667, 29.2500], radius: 3500 },
    { name: '秋口镇', center: [117.9500, 29.3000], radius: 4000 },
  ],
  // ===== 山东 =====
  '370902': [ // 泰安·泰山区（泰山）
    { name: '泰前街道', center: [117.1167, 36.2000], radius: 3000 },
    { name: '岱庙街道', center: [117.1167, 36.1833], radius: 2500 },
    { name: '大津口乡', center: [117.1500, 36.2667], radius: 4000 },
  ],
  '370881': [ // 济宁·曲阜市（三孔）
    { name: '鲁城街道', center: [116.9833, 35.6000], radius: 3000 },
    { name: '尼山镇', center: [117.0167, 35.5333], radius: 4500 },
    { name: '小雪街道', center: [116.9500, 35.5667], radius: 3500 },
  ],
  // ===== 河南 =====
  '410185': [ // 郑州·登封市（少林寺）
    { name: '少林街道', center: [112.9333, 34.5000], radius: 4000 },
    { name: '嵩阳街道', center: [113.0333, 34.4500], radius: 3000 },
    { name: '中岳街道', center: [113.0667, 34.4333], radius: 3000 },
  ],
  '410324': [ // 洛阳·栾川县（老君山）
    { name: '城关镇', center: [111.6167, 33.7833], radius: 3500 },
    { name: '栾川乡', center: [111.6000, 33.7667], radius: 4000 },
    { name: '庙子镇', center: [111.7500, 33.7667], radius: 4500 },
  ],
  // ===== 湖北 =====
  '420381': [ // 十堰·丹江口市（武当山）
    { name: '武当山街道', center: [111.0000, 32.4000], radius: 4500 },
    { name: '六里坪镇', center: [110.9500, 32.5500], radius: 4000 },
    { name: '均县镇', center: [111.1167, 32.5833], radius: 4500 },
  ],
  '422801': [ // 恩施州·恩施市（大峡谷）
    { name: '沐抚街道', center: [109.1833, 30.4500], radius: 5000 },
    { name: '屯堡乡', center: [109.2167, 30.4167], radius: 5000 },
    { name: '板桥镇', center: [109.1333, 30.5167], radius: 5000 },
  ],
  // ===== 湖南 =====
  '430811': [ // 张家界·武陵源区
    { name: '军地坪街道', center: [110.4333, 29.3500], radius: 3500 },
    { name: '索溪峪街道', center: [110.4667, 29.3667], radius: 4000 },
    { name: '协合乡', center: [110.4500, 29.3333], radius: 4500 },
  ],
  '433123': [ // 湘西·凤凰县
    { name: '沱江镇', center: [109.6000, 27.9500], radius: 3500 },
    { name: '阿拉营镇', center: [109.5167, 27.9333], radius: 4000 },
    { name: '山江镇', center: [109.5667, 28.0167], radius: 4000 },
  ],
  // ===== 广东 =====
  '440224': [ // 韶关·仁化县（丹霞山）
    { name: '丹霞街道', center: [113.7500, 25.0833], radius: 4000 },
    { name: '周田镇', center: [113.8333, 25.0167], radius: 4500 },
    { name: '大桥镇', center: [113.8000, 25.1333], radius: 4000 },
  ],
  '445102': [ // 潮州·湘桥区（广济桥）
    { name: '湘桥街道', center: [116.6500, 23.6667], radius: 2500 },
    { name: '城西街道', center: [116.6333, 23.6500], radius: 2500 },
    { name: '桥东街道', center: [116.6667, 23.6667], radius: 2500 },
  ],
  // ===== 广西 =====
  '450321': [ // 桂林·阳朔县
    { name: '阳朔镇', center: [110.5000, 24.7833], radius: 3500 },
    { name: '兴坪镇', center: [110.5833, 24.9167], radius: 4500 },
    { name: '白沙镇', center: [110.4667, 24.8333], radius: 4000 },
  ],
  '450328': [ // 桂林·龙胜县（龙脊梯田）
    { name: '龙脊镇', center: [110.1167, 25.7500], radius: 5000 },
    { name: '龙胜镇', center: [110.0167, 25.8000], radius: 4000 },
    { name: '和平乡', center: [110.0833, 25.7833], radius: 4500 },
  ],
  // ===== 海南 =====
  '460204': [ // 三亚·天涯区（天涯海角）
    { name: '天涯镇', center: [109.3500, 18.3000], radius: 4000 },
    { name: '凤凰镇', center: [109.3000, 18.2833], radius: 4000 },
    { name: '育才镇', center: [109.3833, 18.4000], radius: 5000 },
  ],
  '460205': [ // 三亚·海棠区（蜈支洲岛）
    { name: '海棠湾镇', center: [109.7333, 18.3500], radius: 5000 },
    { name: '藤桥镇', center: [109.7667, 18.3833], radius: 4500 },
    { name: '林旺镇', center: [109.7167, 18.3333], radius: 4500 },
  ],
  // ===== 重庆 =====
  '500156': [ // 武隆区（天生三桥）
    { name: '仙女山镇', center: [107.7000, 29.4500], radius: 5000 },
    { name: '巷口镇', center: [107.7500, 29.3167], radius: 4000 },
    { name: '江口镇', center: [107.8667, 29.2833], radius: 4500 },
  ],
  '500103': [ // 渝中区（洪崖洞/解放碑）
    { name: '解放碑街道', center: [106.5667, 29.5500], radius: 2000 },
    { name: '朝天门街道', center: [106.5833, 29.5667], radius: 2000 },
    { name: '南纪门街道', center: [106.5500, 29.5500], radius: 2000 },
  ],
  // ===== 四川 =====
  '513225': [ // 阿坝·九寨沟县
    { name: '漳扎镇', center: [103.9000, 33.2667], radius: 5000 },
    { name: '南坪镇', center: [104.2333, 33.2667], radius: 4500 },
    { name: '双河镇', center: [104.0667, 33.2000], radius: 4500 },
  ],
  '511181': [ // 乐山·峨眉山市
    { name: '黄湾镇', center: [103.3833, 29.5333], radius: 4500 },
    { name: '绥山镇', center: [103.4833, 29.6000], radius: 3500 },
    { name: '高桥镇', center: [103.4167, 29.5833], radius: 4000 },
  ],
  // ===== 贵州 =====
  '520423': [ // 安顺·镇宁县（黄果树）
    { name: '黄果树镇', center: [105.6667, 25.9833], radius: 4500 },
    { name: '城关镇', center: [105.7667, 26.0500], radius: 3500 },
    { name: '扁担山乡', center: [105.7000, 26.0167], radius: 4000 },
  ],
  '522634': [ // 黔东南·雷山县（西江千户苗寨）
    { name: '西江镇', center: [108.1833, 26.4833], radius: 4500 },
    { name: '丹江镇', center: [108.0667, 26.3833], radius: 3500 },
    { name: '郎德镇', center: [108.1333, 26.4167], radius: 4000 },
  ],
  // ===== 云南 =====
  '530702': [ // 丽江·古城区
    { name: '大研街道', center: [100.2333, 26.8833], radius: 2500 },
    { name: '束河街道', center: [100.2000, 26.9167], radius: 3000 },
    { name: '西安街道', center: [100.2167, 26.8833], radius: 2500 },
  ],
  '530126': [ // 昆明·石林县
    { name: '鹿阜街道', center: [103.2667, 24.7667], radius: 3500 },
    { name: '石林街道', center: [103.3333, 24.8167], radius: 4000 },
    { name: '长湖镇', center: [103.3667, 24.7500], radius: 4000 },
  ],
  // ===== 西藏 =====
  '540102': [ // 拉萨·城关区（布达拉宫）
    { name: '八廓街道', center: [91.1167, 29.6500], radius: 2000 },
    { name: '吉崩岗街道', center: [91.1167, 29.6567], radius: 2000 },
    { name: '公德林街道', center: [91.1000, 29.6467], radius: 2000 },
  ],
  '540223': [ // 日喀则·定日县（珠峰）
    { name: '协格尔镇', center: [87.1167, 28.6500], radius: 6000 },
    { name: '扎西宗乡', center: [86.9500, 28.2500], radius: 8000 },
    { name: '岗嘎镇', center: [86.6167, 28.4167], radius: 7000 },
  ],
  // ===== 陕西 =====
  '610115': [ // 西安·临潼区（兵马俑/华清宫）
    { name: '秦陵街道', center: [109.2167, 34.3833], radius: 3500 },
    { name: '骊山街道', center: [109.2000, 34.3667], radius: 3000 },
    { name: '新丰街道', center: [109.2667, 34.3667], radius: 3500 },
  ],
  '610582': [ // 渭南·华阴市（华山）
    { name: '华山镇', center: [110.0833, 34.5667], radius: 4500 },
    { name: '太华路街道', center: [110.0833, 34.5833], radius: 3000 },
    { name: '罗敷镇', center: [109.9667, 34.6167], radius: 4000 },
  ],
  // ===== 甘肃 =====
  '620982': [ // 酒泉·敦煌市
    { name: '沙州镇', center: [94.6667, 40.1333], radius: 3500 },
    { name: '莫高镇', center: [94.8167, 40.0667], radius: 4500 },
    { name: '月牙泉镇', center: [94.6833, 40.0833], radius: 4500 },
  ],
  '623027': [ // 甘南·夏河县（拉卜楞寺）
    { name: '拉卜楞镇', center: [102.5167, 35.1833], radius: 4000 },
    { name: '王格尔塘镇', center: [102.6000, 35.2500], radius: 4500 },
    { name: '桑科镇', center: [102.4500, 35.1167], radius: 6000 },
  ],
  // ===== 青海 =====
  '630106': [ // 西宁·湟中区（塔尔寺）
    { name: '鲁沙尔镇', center: [101.5667, 36.5000], radius: 3500 },
    { name: '多巴镇', center: [101.6333, 36.6333], radius: 4000 },
    { name: '上新庄镇', center: [101.6000, 36.4500], radius: 4000 },
  ],
  '632821': [ // 海西·乌兰县（茶卡盐湖）
    { name: '茶卡镇', center: [99.0833, 36.7833], radius: 6000 },
    { name: '希里沟镇', center: [98.4833, 36.9167], radius: 5000 },
    { name: '柯柯镇', center: [98.6667, 36.8500], radius: 5500 },
  ],
  // ===== 宁夏 =====
  '640105': [ // 银川·西夏区（镇北堡/西夏陵）
    { name: '镇北堡镇', center: [106.0000, 38.6667], radius: 4500 },
    { name: '兴泾镇', center: [105.9833, 38.5500], radius: 4000 },
    { name: '贺兰山西路街道', center: [106.0500, 38.5500], radius: 3000 },
  ],
  '640502': [ // 中卫·沙坡头区
    { name: '迎水桥镇', center: [105.0833, 37.4667], radius: 5000 },
    { name: '文昌镇', center: [105.1833, 37.5000], radius: 3500 },
    { name: '柔远镇', center: [105.2333, 37.5000], radius: 4000 },
  ],
  // ===== 新疆 =====
  '654321': [ // 阿勒泰·布尔津县（喀纳斯）
    { name: '布尔津镇', center: [86.8667, 47.7000], radius: 5000 },
    { name: '禾木哈纳斯蒙古族乡', center: [87.4333, 48.5667], radius: 8000 },
    { name: '冲乎尔镇', center: [87.0667, 47.9667], radius: 6000 },
  ],
  '652302': [ // 昌吉·阜康市（天山天池）
    { name: '博峰街街道', center: [87.9667, 44.1500], radius: 3500 },
    { name: '阜新街道', center: [87.9500, 44.1667], radius: 3500 },
    { name: '三工河哈萨克族乡', center: [88.0000, 44.0500], radius: 6000 },
  ],
};

/** 乡镇 adcode = 区县 adcode(6位) + 序号(2位)，确定性生成 */
const allTowns = Object.entries(townsByDistrict).flatMap(([districtAdcode, towns]) =>
  towns.map((t, i) => ({
    adcode: `${districtAdcode}${String(i + 1).padStart(2, '0')}`,
    name: t.name,
    parentDistrictAdcode: districtAdcode,
    center: t.center,
    radiusMeters: t.radius,
  })),
);

const byDistrict = new Map();
for (const t of allTowns) {
  const list = byDistrict.get(t.parentDistrictAdcode) ?? [];
  list.push(t);
  byDistrict.set(t.parentDistrictAdcode, list);
}
for (const [district, list] of byDistrict) {
  writeFileSync(join(TOWNS_DIR, `${district}.json`), JSON.stringify(list, null, 2));
}
console.log(`✓ data/regions/towns/ 新增 ${allTowns.length} 个乡镇，覆盖 ${byDistrict.size} 个区县（${new Set(Object.keys(townsByDistrict).map((d) => d.slice(0, 2))).size} 个省级行政区）`);
