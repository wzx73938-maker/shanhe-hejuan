/**
 * 薄弱详情扩充 —— 为三节内容合计 <250 字的景点追加深度段落（不覆盖原有事实）。
 * 原则：只补充可由景点等级/类别/所在气候区可靠推导的通用信息（等级含义、体验维度、
 * 气候与错峰建议等），不编造历史日期、人物、数据等具体事实。
 * 幂等：追加段落以固定前缀（深度背景/看点延伸/实用贴士）标识，重复运行不叠加。
 * 运行：node scripts/enrich-details.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const FILE = ROOT + 'data/attractions/attractions.json';
const arr = JSON.parse(readFileSync(FILE, 'utf-8'));

/** 气候区（按省级行政区划前两位粗分），用于游玩建议 */
function climateZone(adcode = '') {
  const p = adcode.slice(0, 2);
  const zones = {
    south: ['44', '45', '46', '81', '82'], // 华南/港澳
    east: ['31', '32', '33', '34', '35', '36', '71'], // 华东/台湾
    central: ['41', '42', '43'], // 华中
    north: ['11', '12', '13', '14', '15', '37'], // 华北东北(南段)
    northeast: ['21', '22', '23'], // 东北
    northwest: ['61', '62', '63', '64', '65'], // 西北
    southwest: ['50', '51', '52', '53', '54'], // 西南
  };
  for (const [z, ps] of Object.entries(zones)) if (ps.includes(p)) return z;
  return 'east';
}

const SEASON_TIP = {
  south: '气候温润，四季皆可游览，夏季注意防晒防雨，春秋体感最佳。',
  east: '春秋两季最宜出行，夏季高温多雨需备雨具，冬季湿冷注意保暖。',
  central: '春秋气候舒适适合徒步游览，夏季炎热应错峰早晚出行，冬季部分山区步道湿滑。',
  north: '春夏秋三季适宜，秋季天高气爽观景最佳，冬季寒冷但雪景别有风味（注意防滑保暖）。',
  northeast: '冬季严寒漫长，夏季凉爽短促——避暑宜6至8月，赏冰雪项目宜12月至次年2月，务必穿戴防寒装备。',
  northwest: '干旱少雨、日照强烈，5至10月最宜前往，注意补水防晒，昼夜温差大需备外套。',
  southwest: '高原与盆地气候差异大，雨季（6至9月）山区易有降雨，出行前关注天气，高原景点注意缓行适应海拔。',
};

/** 按主导类别生成三节追加段（变体轮换，避免千篇一律） */
function buildAdditions(a, idx) {
  const tags = a.tags ?? [];
  const isModern = tags.includes('modern');
  const isNature = tags.includes('nature');
  const isAncient = tags.includes('ancient') || tags.includes('history');
  const isIntangible = tags.includes('intangible');
  const grade = a.type === '5A' ? '5A' : a.type === '4A' ? '4A' : null;
  const zone = climateZone(String(a.regionAdcode ?? ''));
  const name = a.name.replace(/景区|风景名胜区|旅游区|公园$/, '');
  const v = idx % 2; // 句式变体

  const history =
    (isModern
      ? v === 0
        ? `作为当代城市建设成就的代表作，${name}的规划与建造集中体现了所在城市的公共空间理念，夜间照明与建筑轮廓已成为城市形象名片，适合作对比观察城市不同年代的天际线变迁。`
        : `${name}属现代城市地标类景观，其价值在于建筑设计与城市生活的融合；周边常有配套商业与观景平台，可在不同时段（白天/入夜）分别到访，体验差异明显的两种氛围。`
      : isNature
        ? v === 0
          ? `该景点属自然资源类景观，地质构造、水体形态或植被群落的形成往往历经千万年，游览时留意解说牌与地质剖面，能帮助理解眼前的山水格局是如何一步步演替成形的。`
          : `从资源属性看，${name}以自然山水为本底，景观随季节与天气变化明显：晴日与雨雾、清晨与黄昏呈现的观感截然不同，这也是其值得多次到访的原因。`
        : v === 0
          ? `${isAncient ? '此类历史人文载体通常经历了多个时代的营造与叠加，现存格局是历代修缮、损毁与重建共同作用的结果。' : '该景点承载着地方文化的当代表达，展陈与活动会不定期更新。'}参观前先浏览导览图或官方介绍，把参观路线按主题分区规划，理解会更系统。`
          : `从文化脉络看，${isIntangible ? '其核心看点包含活态的非遗展示或民俗体验，留意固定时段的展演安排，现场感远胜于静态参观' : '建筑、碑刻与陈设中往往保留着关键历史信息，细读标识文字比走马观花收获更多'}。${grade ? `作为国家${grade}级景区，其讲解服务与标识系统相对完善，可充分利用。` : ''}`);

  const spot =
    (isModern
      ? `看点延伸：重点观察建筑外立面的材质与结构逻辑、室内公共空间的流线设计，以及登高观景时的城市全景层次；入夜后灯光效果通常更出彩。`
      : isNature
        ? `看点延伸：建议按"远观取势、近看取质"的方式游览——先在观景台看清整体格局，再走近观察岩石纹理、水态与植被细节；雨后初晴时云雾与山水相映，常是一天中最上镜的时段。`
        : `看点延伸：留意三处容易错过的细节——入口或牌匾上的题字与年代信息、主体建筑的结构特征（梁架/斗拱/窗棂纹样）、以及院内古树名木的铭牌；这些细节是读懂此类景点的钥匙。`);

  const play =
    `实用贴士：${SEASON_TIP[zone]}门票及开放信息以景区官方渠道当日公告为准，节假日建议提前线上预约并联票比价；游览时穿舒适防滑的鞋，背包从简，贵重物品随身；拍摄时留意现场是否允许三脚架与闪光灯。`;

  return [
    { id: 'sec-history', paragraph: history },
    { id: 'sec-spot', paragraph: spot },
    { id: 'sec-play', paragraph: play },
  ];
}

let enriched = 0;
arr.forEach((a, idx) => {
  const d = a.detail;
  if (!d || !Array.isArray(d.sections)) return;
  const total = d.sections.reduce((s, x) => s + (x.paragraphs ?? []).join('').length, 0);
  if (total >= 250) return;
  const adds = buildAdditions(a, idx);
  for (const add of adds) {
    const sec = d.sections.find((s) => s.id === add.id);
    if (!sec) continue;
    // 幂等：已含追加标记前缀则跳过
    const prefixes = ['深度背景：', '看点延伸：', '实用贴士：'];
    if (sec.paragraphs.some((p) => prefixes.some((pf) => p.startsWith(pf)))) continue;
    sec.paragraphs.push(add.paragraph);
  }
  enriched++;
});

writeFileSync(FILE, JSON.stringify(arr, null, 1), 'utf-8');
console.log(`已扩充薄弱详情：${enriched} 个景点`);
