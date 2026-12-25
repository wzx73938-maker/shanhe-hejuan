/**
 * 压力/滥用扩展测试 —— 补充 attack-sim 未覆盖的场景
 *  1. 随机 adcode 模糊（1000 个随机编码，验证缓存与 404 路径稳定性）
 *  2. 超长 URL path（2KB）
 *  3. 超多查询参数（100 个）
 *  4. 大文件端点滥用（/api/regions/neighbors 1.7MB 连续拉取，验证 LRU 缓存）
 *  5. 超长/超多请求头
 *  6. 混合并发负载（搜索+区域+景点混合 3 波）
 * 通过标准：无 5xx、无超时(>3s)、攻击后健康检查正常。
 * 运行：node scripts/stress-sim.mjs
 */
const BASE = process.argv[2] ?? 'http://localhost:5178';
let pass = 0, fail = 0;
const failures = [];
function check(name, ok, detail = '') {
  if (ok) pass++;
  else { fail++; failures.push(`${name} ${detail}`); console.log(`  ✗ ${name} ${detail}`); }
}
async function req(path, opts = {}) {
  const t0 = Date.now();
  try {
    const r = await fetch(BASE + path, { signal: AbortSignal.timeout(8000), ...opts });
    return { status: r.status, ms: Date.now() - t0 };
  } catch {
    return { status: 0, ms: Date.now() - t0 };
  }
}

console.log(`目标: ${BASE}\n`);

// ---- 1. 随机 adcode 模糊 ----
console.log('[1] 随机 adcode 模糊（1000 个）');
{
  let bad = 0;
  for (let i = 0; i < 1000; i++) {
    const len = 4 + Math.floor(Math.random() * 9);
    let code = '';
    for (let j = 0; j < len; j++) code += Math.floor(Math.random() * 10);
    const r = await req(`/api/regions/${code}/children`);
    if (r.status >= 500 || (r.status === 0 && r.ms > 3000)) bad++;
  }
  check('随机编码无 5xx/超时', bad === 0, `→ bad×${bad}`);
}

// ---- 2. 超长 URL path ----
console.log('[2] 超长 URL');
{
  const r = await req('/api/regions/' + '1'.repeat(2000) + '/children');
  check('2KB path 快速拒绝', (r.status >= 400 && r.status < 500) || r.status === 404 || (r.status === 0 && r.ms < 500), `→ ${r.status} ${r.ms}ms`);
}

// ---- 3. 超多查询参数 ----
console.log('[3] 100 个查询参数');
{
  const qs = Array.from({ length: 100 }, (_, i) => `p${i}=${'x'.repeat(50)}`).join('&');
  const r = await req(`/api/search?q=西湖&${qs}`);
  check('多参数不崩', r.status < 500 && r.status !== 0, `→ ${r.status}`);
}

// ---- 4. 大文件端点滥用（缓存验证） ----
console.log('[4] neighbors 大文件连续拉取 ×10');
{
  // 先等全局限流窗口（10s）重置，避免被 429 干扰缓存性能测量
  await new Promise((res) => setTimeout(res, 11000));
  const rs = [];
  for (let i = 0; i < 10; i++) rs.push(await req('/api/regions/neighbors'));
  const ok = rs.filter((r) => r.status === 200).length;
  const slow = rs.filter((r) => r.ms > 3000).length;
  const limited = rs.filter((r) => r.status === 429).length;
  check('全部 200（或被限流）', ok + limited === 10, `→ ok×${ok} 429×${limited}`);
  check('缓存后无慢响应', slow === 0, `→ slow×${slow}（首次可慢，缓存后应 <1s）`);
  const okMs = rs.filter((r) => r.status === 200).map((r) => r.ms);
  console.log('  200 时延:', okMs.join(',') || '无');
}

// ---- 5. 超长/超多请求头 ----
console.log('[5] 请求头滥用');
{
  const headers = { 'x-junk-single': 'A'.repeat(16000) };
  for (let i = 0; i < 80; i++) headers[`x-junk-${i}`] = 'B'.repeat(200);
  const r = await req('/api/health', { headers });
  check('大/多 header 不崩', r.status === 200 || r.status === 431 || r.status === 429, `→ ${r.status}`);
}

// ---- 6. 混合并发负载 ----
console.log('[6] 混合并发负载（3 波 × 150）');
{
  const paths = ['/api/health', '/api/regions/provinces', '/api/attractions?regionAdcode=330100', '/api/search?q=%E8%A5%BF%E6%B9%96'];
  let bad = 0, slow = 0;
  for (let wave = 0; wave < 3; wave++) {
    const rs = await Promise.all(
      Array.from({ length: 150 }, (_, i) => req(paths[(wave * 150 + i) % paths.length])),
    );
    bad += rs.filter((r) => r.status >= 500 || (r.status === 0 && r.ms > 3000)).length;
    slow += rs.filter((r) => r.status !== 429 && r.status !== 0 && r.ms > 3000).length;
    await new Promise((res) => setTimeout(res, 200));
  }
  check('混合负载无 5xx/超时', bad === 0, `→ bad×${bad}`);
  check('实际处理无慢响应', slow === 0, `→ slow×${slow}`);
}

// ---- 7. 存活验证 ----
console.log('[7] 存活验证');
await new Promise((res) => setTimeout(res, 11000));
{
  const r = await req('/api/health');
  check('压测后健康检查 200', r.status === 200, `→ ${r.status}`);
  const r2 = await req('/api/regions/330100/children');
  check('压测后业务正常', r2.status === 200 || r2.status === 429, `→ ${r2.status}`);
}

console.log(`\n========== 压力扩展测试: ${pass} 通过 / ${fail} 失败 ==========`);
if (failures.length) {
  console.log('失败项:');
  for (const f of failures) console.log('  -', f);
  process.exit(1);
}
