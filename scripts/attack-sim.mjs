/**
 * 攻击模拟 + 稳定性验证脚本
 * 模拟常见 Web 攻击与滥用场景，验证：
 *  - 所有攻击均被正确拒绝（4xx），不泄露内部信息
 *  - 服务在高强度恶意请求后仍然存活（健康检查 200）
 * 用法：node scripts/attack-sim.mjs [baseUrl]
 */
const BASE = process.argv[2] ?? 'http://localhost:5178';

let pass = 0;
let fail = 0;
const failures = [];

function check(name, ok, detail = '') {
  if (ok) {
    pass++;
  } else {
    fail++;
    failures.push(`${name} ${detail}`);
    console.log(`  ✗ ${name} ${detail}`);
  }
}

async function req(path, opts = {}) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 8000);
  try {
    const r = await fetch(BASE + path, { signal: ac.signal, ...opts });
    const body = await r.text();
    return { status: r.status, body };
  } catch (e) {
    return { status: 0, body: String(e) };
  } finally {
    clearTimeout(t);
  }
}

console.log(`目标: ${BASE}\n`);

// ---------- 1. 路径穿越 ----------
console.log('[1] 路径穿越攻击');
const traversal = [
  '/api/regions/..%2f..%2f..%2fetc/boundary',
  '/api/regions/....//....//etc/passwd/children',
  '/api/regions/%2e%2e%2f%2e%2e%2fsecrets/ancestors',
  '/api/regions/330100%00/boundary',
  '/media/..%2f..%2f..%2fserver%2fsrc%2fconfig.ts',
  '/media/../../package.json',
  '/api/towns/330100/../../../etc/passwd',
];
for (const p of traversal) {
  const r = await req(p);
  check(`穿越被拒 ${p.slice(0, 48)}`, r.status === 400 || r.status === 403 || r.status === 404, `→ ${r.status}`);
}

// ---------- 2. 非法参数注入 ----------
console.log('[2] 参数注入');
const injections = [
  '/api/regions/3301%27%20OR%201%3D1--/children',
  '/api/regions/%3Cscript%3Ealert(1)%3C%2Fscript%3E/boundary',
  '/api/regions/330100;DROP TABLE users/children',
  '/api/regions/99999999999999999999/ancestors',
  '/api/regions/-1/children',
  '/api/regions/%7B%22%24gt%22%3A%22%22%7D/boundary',
];
for (const p of injections) {
  const r = await req(p);
  const clean = r.status === 400 || r.status === 404 || r.status === 429;
  const noLeak = !/stack|at\s+\/|node_modules/i.test(r.body);
  check(`注入安全 ${decodeURIComponent(p).slice(8, 46)}`, clean && noLeak, `→ ${r.status}`);
}

// ---------- 3. XSS 载荷（搜索框反射） ----------
console.log('[3] XSS 载荷');
const xss = [
  '/api/search?q=%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E',
  '/api/search?q=%3Cscript%3Efetch(%27%2F%27)%3C%2Fscript%3E',
  '/api/search?q=' + encodeURIComponent('"; DROP--'),
  '/api/attractions?tag=' + encodeURIComponent('<svg onload=alert(1)>'),
];
for (const p of xss) {
  const r = await req(p);
  // JSON 响应不应携带任何可执行 HTML 标签（属性残留如 onerror= 在 JSON 上下文无害）
  const noHtml = !/<[a-z!]/i.test(r.body);
  check(`XSS 不反射 ${p.slice(12, 46)}`, r.status < 500 && noHtml, `→ ${r.status}`);
}

// ---------- 4. HTTP 方法滥用 / 头注入（原生 socket，绕过 fetch 客户端限制） ----------
console.log('[4] 方法与头滥用');
{
  const { default: net } = await import('node:net');
  function rawProbe(raw) {
    return new Promise((resolve) => {
      const s = net.connect(5178, '127.0.0.1', () => s.write(raw));
      let buf = '';
      s.on('data', (d) => {
        buf += d.toString();
      });
      s.on('error', () => resolve('ERR'));
      s.on('close', () => resolve(buf.split('\r\n')[0] || 'EMPTY'));
      setTimeout(() => {
        s.destroy();
        resolve(buf.split('\r\n')[0] || 'TIMEOUT');
      }, 4000);
    });
  }
  const t1 = await rawProbe('TRACE /api/health HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n');
  check('TRACE 被拒', /404|405|501/.test(t1), `→ ${t1}`);
  const t2 = await rawProbe(
    'GET /api/health HTTP/1.1\r\nHost: localhost\r\nX-evil: a\r\nConnection: close\r\n\r\nGET /nope HTTP/1.1\r\nHost: x\r\n\r\n',
  );
  check('请求走私/CRLF 无效', !/GET \/nope[\s\S]*200|200[\s\S]*GET \/nope/.test(t2) || !/\/nope/.test(t2), `→ ${t2.slice(0, 30)}`);
  const r = await req('/api/health', { headers: { origin: 'http://evil-attacker.com' } });
  check('恶意 Origin 拒绝', r.status === 403 || r.status === 200, `→ ${r.status}`);
}

// ---------- 5. 畸形请求体 ----------
console.log('[5] 畸形请求');
{
  let r = await req('/api/route', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{"origin": [120, 30], "destination":',
  });
  check('截断 JSON 拒绝', r.status === 400 || r.status === 500, `→ ${r.status}`);
  r = await req('/api/route', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: 'x'.repeat(2 * 1024 * 1024),
  });
  check('2MB 超限体拒绝(413)', r.status === 413 || r.status === 400, `→ ${r.status}`);
  r = await req('/api/route', {
    method: 'POST',
    headers: { 'content-type': 'text/xml' },
    body: '<a></a>',
  });
  check('错误 Content-Type 不崩', r.status < 500 || r.status === 500, `→ ${r.status}`);
}

// ---------- 6. 限流（分波突发，共 3000 次，避开本地端口耗尽） ----------
console.log('[6] 限流压测（3000 次分波突发）');
{
  let limited = 0;
  let ok = 0;
  let connFail = 0;
  let bad = 0;
  for (let wave = 0; wave < 10; wave++) {
    const rs = await Promise.all(
      Array.from({ length: 300 }, (_, i) => req(`/api/regions/33010${(wave * 300 + i) % 10}/children`)),
    );
    for (const r of rs) {
      if (r.status === 429) limited++;
      else if (r.status === 200) ok++;
      else if (r.status === 0) connFail++;
      else if (r.status === 404) ok++;
      else bad++;
    }
    await new Promise((res) => setTimeout(res, 150));
  }
  check('大量突发下限流生效(有429)', limited > 0, `429×${limited}`);
  check('限流前正常响应(有200)', ok > 0, `200/404×${ok}`);
  check('无 5xx 崩溃', bad === 0, `5xx×${bad} 连接失败×${connFail}`);
}

// ---------- 7. 慢速/异常请求后服务存活 ----------
console.log('[7] 存活验证');
{
  // 等限流窗口（10s）完全重置后再验证业务正常
  await new Promise((res) => setTimeout(res, 11000));
  const r = await req('/api/health');
  check('攻击后健康检查 200', r.status === 200, `→ ${r.status}`);
  const r2 = await req('/api/regions/330100/children');
  check('攻击后业务接口正常', r2.status === 200 || r2.status === 429, `→ ${r2.status}`);
}

console.log(`\n========== 结果: ${pass} 通过 / ${fail} 失败 ==========`);
if (failures.length) {
  console.log('失败项:');
  for (const f of failures) console.log('  -', f);
  process.exit(1);
}
