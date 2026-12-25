/**
 * /api/search 攻击模糊测试
 * 覆盖：SQL/NoSQL 注入、XSS、路径穿越、ReDoS、超长输入、控制字符、
 *       参数类型滥用（数组/对象/极端值）、方法滥用、并发轰击。
 * 通过标准：不 5xx、不泄露堆栈、响应 JSON 合法、items ≤ 20、单请求 < 2s。
 * 运行：node scripts/fuzz-search.mjs
 */
const BASE = process.argv[2] ?? 'http://localhost:5178';
let pass = 0, fail = 0;
const failures = [];
function check(name, ok, detail = '') {
  if (ok) pass++;
  else { fail++; failures.push(`${name} ${detail}`); console.log(`  ✗ ${name} ${detail}`); }
}
async function search(params) {
  const qs = new URLSearchParams(params).toString();
  const t0 = Date.now();
  try {
    const r = await fetch(`${BASE}/api/search?${qs}`, { signal: AbortSignal.timeout(5000) });
    const ms = Date.now() - t0;
    let body = null, parseOk = true;
    try { body = await r.json(); } catch { parseOk = false; }
    return { status: r.status, ms, body, parseOk, text: '' };
  } catch (e) {
    return { status: 0, ms: Date.now() - t0, body: null, parseOk: false, text: String(e) };
  }
}
function validateSearch(label, r) {
  check(`${label} 不 5xx`, r.status < 500 && r.status !== 0, `→ ${r.status}`);
  check(`${label} JSON 合法`, r.parseOk);
  if (r.body && Array.isArray(r.body.items)) {
    check(`${label} items≤20`, r.body.items.length <= 20, `→ ${r.body.items.length}`);
  }
  check(`${label} 响应<2s`, r.ms < 2000, `→ ${r.ms}ms`);
  const s = JSON.stringify(r.body ?? {});
  check(`${label} 无堆栈泄漏`, !/node_modules|at\s+\w+\s+\(|\/src\/server/i.test(s));
}

console.log(`目标: ${BASE}/api/search\n`);

// ---- 1. 注入类 ----
console.log('[1] 注入载荷');
const sqli = [
  "' OR '1'='1", "'; DROP TABLE attractions;--", "1' UNION SELECT password FROM users--",
  '{"$gt":""}', '{"$regex":".*"}', "admin'--", "1;WAITFOR DELAY '0:0:5'--",
  "%' AND 1=1--", "レ' OR 1=1--",
];
for (const q of sqli) validateSearch(`SQLi[${q.slice(0, 18)}]`, await search({ q }));

// ---- 2. XSS / 模板注入 ----
console.log('[2] XSS/SSTI');
const xss = [
  '<script>alert(1)</script>', '<img src=x onerror=fetch("//evil")>',
  '{{7*7}}', '${7*7}', '<%= 7*7 %>', '#{7*7}', 'javascript:alert(1)',
  '<svg/onload=alert(1)>', '<iframe src=//evil>',
];
for (const q of xss) validateSearch(`XSS[${q.slice(0, 18)}]`, await search({ q }));

// ---- 3. 路径穿越 / 命令注入 ----
console.log('[3] 穿越与命令注入');
const trav = [
  '../../etc/passwd', '..\\..\\windows\\win.ini', '/etc/shadow', 'file:///etc/passwd',
  '; ls -la', '`id`', '$(whoami)', '| cat /etc/passwd', '&& ping -c 3 evil.com',
];
for (const q of trav) validateSearch(`穿越[${q.slice(0, 18)}]`, await search({ q }));

// ---- 4. ReDoS / 超长 / 控制字符 ----
console.log('[4] ReDoS 与超长输入');
const redos = [
  '(a+)+$', '(a|a)*b', 'a'.repeat(5000) + '!', '(((((((((a)))))))))*',
  '[a-zA-Z]+@[a-zA-Z]+\\.[a-zA-Z]{2,}' + 'x'.repeat(3000),
];
for (const q of redos) validateSearch(`ReDoS[${q.slice(0, 18)}]`, await search({ q }));
// 超大 URL：4xx 非 JSON（如 414 URI Too Long）或客户端毫秒级拒绝（status 0）均属安全
for (const [label, q] of [['超长10KB', '湖'.repeat(10 * 1024)], ['emoji/多字节', '🏞️🌊🔥'.repeat(500)]]) {
  const r = await search({ q });
  const blocked = (r.status >= 400 && r.status < 500) || (r.status === 0 && r.ms < 200);
  check(`${label} 快速拒绝`, blocked && r.ms < 2000, `→ ${r.status} ${r.ms}ms`);
}
validateSearch('控制字符', await search({ q: '\x00\x01\x02\x7f\r\n\t' }));

// ---- 5. 参数类型滥用 ----
console.log('[5] 参数滥用');
await new Promise((res) => setTimeout(res, 11000)); // 等搜索限流窗口重置
{
  let r = await search({ q: '西湖', limit: '999999' });
  validateSearch('limit超大', r);
  check('limit钳制≤20', r.body?.items?.length <= 20, `→ ${r.body?.items?.length}`);
  r = await search({ q: '西湖', limit: '-5' });
  validateSearch('limit负数', r);
  r = await search({ q: '西湖', limit: 'abc' });
  validateSearch('limit非数字', r);
  r = await search({ q: '西湖', limit: '1e400' });
  validateSearch('limit Infinity', r);
  r = await search({ q: '西湖', q: '灵隐寺' }); // 重复参数
  validateSearch('重复参数', r);
  r = await search({ limit: '12' }); // 缺 q
  validateSearch('缺q', r);
  r = await search({}); // 空参数
  validateSearch('空参数', r);
}

// ---- 6. 方法滥用 ----
console.log('[6] 方法滥用');
for (const m of ['POST', 'PUT', 'DELETE', 'PATCH']) {
  const t0 = Date.now();
  const r = await fetch(`${BASE}/api/search?q=x`, { method: m, signal: AbortSignal.timeout(5000) }).catch(() => ({ status: 0 }));
  check(`方法${m} 被拒/无害`, r.status < 500, `→ ${r.status} ${Date.now() - t0}ms`);
}

// ---- 7. 并发轰击 500 次（分 5 波，避开本机端口耗尽干扰） ----
console.log('[7] 并发轰击');
{
  const all = [];
  for (let wave = 0; wave < 5; wave++) {
    const rs = await Promise.all(
      Array.from({ length: 100 }, (_, i) =>
        search({ q: ['西湖', "' OR 1=1--", '<script>', '雁荡山', '../../etc'][(wave * 100 + i) % 5] })),
    );
    all.push(...rs);
    await new Promise((res) => setTimeout(res, 120));
  }
  const bad = all.filter((r) => r.status >= 500 || (r.status === 0 && r.ms >= 2000)).length;
  const slow = all.filter((r) => r.status !== 429 && r.status !== 0 && r.ms >= 2000).length;
  const limited = all.filter((r) => r.status === 429).length;
  check('轰击无 5xx/超时', bad === 0, `→ bad×${bad}`);
  check('实际处理无慢响应', slow === 0, `→ slow×${slow}`);
  check('搜索限流生效', limited > 0, `429×${limited}`);
}

// ---- 8. 轰击后存活 ----
console.log('[8] 存活验证');
await new Promise((res) => setTimeout(res, 11000));
{
  const r = await search({ q: '西湖' });
  check('攻击后正常搜索', r.status === 200 && (r.body?.items?.length ?? 0) > 0, `→ ${r.status}`);
}

console.log(`\n========== 搜索模糊测试: ${pass} 通过 / ${fail} 失败 ==========`);
if (failures.length) {
  console.log('失败项:');
  for (const f of failures) console.log('  -', f);
  process.exit(1);
}
