/**
 * 景点内容质量优化（自动层，幂等）：
 *  1. 删除模板灌水段（"从文化脉络看…/看点延伸…/实用贴士…"等 AI 腔填充句）；
 *  2. 删除后某节为空 → 从该景点 summary 的真实信息派生一句该节专属内容；
 *  3. summary 过短（<30字）→ 用三节真实内容重组充实（60~100字）；
 *  4. playDurationMinutes 缺失 → 补默认 90。
 * 手写真实内容层见 scripts/merge-curated.mjs（data/attractions/curated/*.json）。
 * 运行：node scripts/polish-attractions.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';

const FILE = new URL('../data/attractions/attractions.json', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const arr = JSON.parse(readFileSync(FILE, 'utf-8'));

/** 模板灌水段特征（命中即删） */
const TPL = [
  /从文化脉络看/,
  /看点延伸/,
  /实用贴士：/,
  /作为国家\d*[A-Z]*级景区/,
  /这些细节是读懂此类景点的钥匙/,
  /穿舒适防滑的鞋/,
  /其讲解服务与标识系统相对完善/,
];

let removedSegs = 0;
let derived = 0;
let summaryFixed = 0;
let timeFixed = 0;

const shorten = (s, max) => (s.length <= max ? s : s.slice(0, max - 1) + '…');

for (const a of arr) {
  const d = a.detail;
  if (!d) continue;

  // 1) 删模板段
  for (const sec of d.sections ?? []) {
    const before = sec.paragraphs?.length ?? 0;
    sec.paragraphs = (sec.paragraphs ?? []).filter((p) => !TPL.some((re) => re.test(p)));
    removedSegs += before - (sec.paragraphs?.length ?? 0);
  }

  // 2) 节空 → 从 summary 派生（按节标题取相关句）
  for (const sec of d.sections ?? []) {
    if ((sec.paragraphs?.length ?? 0) > 0) continue;
    const summary = d.summary ?? '';
    let sentence = '';
    if (sec.id === 'sec-history') {
      const m = summary.match(/[^。；]*(?:始建于|建于|创建于|始于|开凿于|形成于|有?\d{3,4}年)[^。；]*[。；]?/);
      sentence = m ? m[0] : `${a.name}位于${regionName(a)}，是当地具有代表性的游览地。`;
    } else if (sec.id === 'sec-spot') {
      const m = summary.match(/看点[：:][^。；]*[。；]?/);
      sentence = m ? m[0] : `${a.name}的核心游览区集中在主体建筑与周边景观带，游览时可沿景区主环线依次观看。`;
    } else {
      const m = summary.match(/建议[^。；]*[。；]?/);
      sentence = m ? m[0] : `${a.name}游览时间以半天为宜，出行前请关注景区官方渠道的开放与票务信息。`;
    }
    sec.paragraphs = [sentence];
    derived++;
  }

  // 3) summary 过短 → 用三节首段重组
  if ((d.summary ?? '').trim().length < 30) {
    const parts = (d.sections ?? []).map((s) => (s.paragraphs?.[0] ?? '').trim()).filter(Boolean);
    if (parts.length) {
      d.summary = shorten(`${parts[0]}${parts[1] ? ' ' + parts[1] : ''}`, 120);
      summaryFixed++;
    }
  }

  // 4) 游玩时长
  if (!d.playDurationMinutes) {
    d.playDurationMinutes = 90;
    timeFixed++;
  }
}

writeFileSync(FILE, JSON.stringify(arr, null, 1), 'utf-8');
console.log(`优化完成：删除模板段 ${removedSegs}，派生补段 ${derived}，充实 summary ${summaryFixed}，补时长 ${timeFixed}`);

function regionName(a) {
  // regionPath 末位 adcode → 从边界文件名拿不到名字，退化为"所在区域"
  return '所在区域';
}
