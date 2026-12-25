import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const PORTS = [5173, 5178];
// 用明确的 IPv4 回环地址：localhost 在不同电脑上可能解析到 ::1 或 127.0.0.1，
// 交给老师打开时不能赌 DNS 顺序。
const HOME_URL = 'http://127.0.0.1:5173';
const HEALTH_URL = 'http://127.0.0.1:5178/api/health';
const windows = process.platform === 'win32';
let child;
let childExited = false;
let stopping = false;

function message(error) {
  return error instanceof Error ? error.message : String(error);
}

export async function assertFreePort(port) {
  async function probe(host, ipv6Only) {
    await new Promise((resolve, reject) => {
      const server = createServer();
      server.once('error', reject);
      server.listen({ port, host, exclusive: true, ipv6Only }, () => {
        server.close((error) => error ? reject(error) : resolve());
      });
    });
  }
  // Windows may allow a wildcard bind while a loopback-only service is running.
  // Probe loopback and wildcard addresses in each family independently.
  for (const address of [
    { host: '127.0.0.1', family: 'IPv4', ipv6Only: false },
    { host: '0.0.0.0', family: 'IPv4', ipv6Only: false },
    { host: '::1', family: 'IPv6', ipv6Only: true },
    { host: '::', family: 'IPv6', ipv6Only: true },
  ]) {
    try {
      await probe(address.host, address.ipv6Only);
    } catch (error) {
      if (address.family === 'IPv6'
        && ['EAFNOSUPPORT', 'EADDRNOTAVAIL', 'EPROTONOSUPPORT'].includes(error.code)) continue;
      throw new Error('端口 ' + port + '（' + address.family + '）无法使用（'
        + (error.code || message(error)) + '）。请先关闭占用该端口的程序，再重新启动。');
    }
  }
}

async function preflight() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 20 || (major === 20 && minor < 9)) {
    throw new Error('需要 Node.js 20.9 或更新版本，请安装 Node.js LTS。');
  }
  for (const relative of ['package.json', 'server/package.json', 'shared/package.json', 'web/package.json']) {
    if (!existsSync(join(ROOT, relative))) throw new Error(`项目文件缺失：${relative}。请完整解压项目后运行。`);
  }
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  if (!pkg.scripts?.dev) throw new Error('package.json 中缺少 dev 启动命令。');
  for (const dependency of ['express', 'vite', 'typescript', 'tsx', 'concurrently']) {
    if (!existsSync(join(ROOT, 'node_modules', dependency, 'package.json'))) {
      throw new Error(`依赖尚未安装完整：${dependency}。请双击 start.bat，或在项目目录执行 npm ci。`);
    }
  }
  for (const port of PORTS) await assertFreePort(port);
}

async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  if (child && !childExited && child.pid) {
    if (windows) {
      // Kill only the process tree started by this launcher, never all node.exe.
      await new Promise((resolve) => {
        const killer = spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
          windowsHide: true, stdio: 'ignore', shell: false,
        });
        killer.once('error', resolve);
        killer.once('close', resolve);
      });
    } else {
      try { process.kill(-child.pid, 'SIGTERM'); } catch { /* already stopped */ }
      await Promise.race([
        new Promise((resolve) => child.once('close', resolve)),
        delay(3000),
      ]);
      if (!childExited) {
        try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already stopped */ }
      }
    }
  }
  process.exit(code);
}

async function ready() {
  try {
    const health = await fetch(HEALTH_URL, { signal: AbortSignal.timeout(2000) });
    if (!health.ok || (await health.json()).ok !== true) return false;
    const page = await fetch(HOME_URL, { signal: AbortSignal.timeout(2000) });
    if (!page.ok) return false;
    return (await page.text()).includes('id="root"');
  } catch {
    return false;
  }
}

export async function runningProjectReady({ homeUrl = HOME_URL, root = ROOT } = {}) {
  try {
    const page = await fetch(homeUrl, { signal: AbortSignal.timeout(2000) });
    if (!page.ok) return false;
    const html = await page.text();
    if (!html.includes('id="root"') || !html.includes('<title>旅游地图 · 深度旅行导览</title>')) return false;
    const health = await fetch(new URL('/api/health', homeUrl), { signal: AbortSignal.timeout(2000) });
    if (!health.ok) return false;
    const state = await health.json();
    if (state.ok !== true || typeof state.mock !== 'boolean' || typeof state.amapJsAvailable !== 'boolean') return false;
    // Vite's React development output names the exact source file. Check it
    // before reusing an occupied port, so another project copy is not mistaken
    // for the directory whose launcher was double-clicked.
    const entry = await fetch(new URL('/src/main.tsx', homeUrl), { signal: AbortSignal.timeout(2000) });
    if (!entry.ok) return false;
    const source = await entry.text();
    const sourcePath = join(resolve(root), 'web', 'src', 'main.tsx').replaceAll(String.fromCharCode(92), '/');
    const literal = JSON.stringify(sourcePath);
    return windows ? source.toLowerCase().includes(literal.toLowerCase()) : source.includes(literal);
  } catch {
    return false;
  }
}

export async function openBrowser() {
  if (process.env.TRAVEL_MAP_NO_BROWSER === '1') {
    console.log('已设置 TRAVEL_MAP_NO_BROWSER=1，自动打开浏览器已关闭。网址：' + HOME_URL);
    return false;
  }
  console.log('正在打开默认浏览器：' + HOME_URL);

  // 三种打开方式按序兜底。老师电脑的默认浏览器关联可能异常、或 cmd 的 start
  // 被策略拦下，只靠一种方式不能保证"双击就跳网页"。
  const attempts = windows
    ? [
        {
          cmd: process.env.ComSpec || 'cmd.exe',
          args: ['/d', '/s', '/c', 'start "" "' + HOME_URL + '"'],
          opts: { windowsHide: true, windowsVerbatimArguments: true },
        },
        { cmd: 'rundll32.exe', args: ['url.dll,FileProtocolHandler', HOME_URL], opts: { windowsHide: true } },
        {
          cmd: 'powershell.exe',
          args: ['-NoProfile', '-NonInteractive', '-Command', "Start-Process '" + HOME_URL + "'"],
          opts: { windowsHide: true },
        },
      ]
    : [{ cmd: process.platform === 'darwin' ? 'open' : 'xdg-open', args: [HOME_URL], opts: {} }];

  async function tryOnce(spec) {
    return await new Promise((resolveOnce) => {
      const opener = spawn(spec.cmd, spec.args, {
        ...spec.opts, stdio: 'ignore', shell: false,
      });
      let settled = false;
      const finish = (ok, timedOut = false) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        opener.unref();
        resolveOnce({ ok, timedOut });
      };
      // 浏览器关联有时会让 shell 一直不退出；不要因为等待而卡住启动流程，
      // 也不能把用户刚打开的浏览器误杀掉。
      const timeout = setTimeout(() => finish(false, true), 3000);
      opener.once('error', () => finish(false));
      opener.once('close', (code) => finish(code === 0));
    });
  }

  for (let i = 0; i < attempts.length; i += 1) {
    const result = await tryOnce(attempts[i]);
    // 超时通常表示请求已经发出、只是 shell 没退出，视为成功，不要再开第二个窗口。
    if (result.ok || result.timedOut) {
      if (result.timedOut) console.log('已发出打开浏览器的请求；如果没有弹出网页，请访问 ' + HOME_URL);
      return true;
    }
    if (i < attempts.length - 1) console.log('默认方式未能打开网页，尝试备用方式…');
  }
  console.log('浏览器未自动打开，请手动访问：' + HOME_URL);
  return false;
}

async function main() {
  if (process.argv.slice(2).some((arg) => arg !== '--check')) throw new Error('用法：node tools/start.mjs [--check]');
  if (!process.argv.includes('--check') && await runningProjectReady()) {
    console.log('当前目录的旅游地图已在运行，直接打开网页。');
    await openBrowser();
    return;
  }
  await preflight();
  console.log('启动检查通过：项目文件、依赖和端口正常。');
  if (process.argv.includes('--check')) return;

  process.on('SIGINT', () => { console.log('\n正在关闭本次启动的服务…'); void stop(0); });
  process.on('SIGTERM', () => { void stop(0); });
  child = windows
    ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/c', 'npm run dev'], {
      cwd: ROOT, stdio: 'inherit', windowsHide: true, shell: false, env: { ...process.env, PORT: '5178' },
    })
    : spawn('npm', ['run', 'dev'], {
      cwd: ROOT, stdio: 'inherit', detached: true, shell: false, env: { ...process.env, PORT: '5178' },
    });
  child.once('error', (error) => {
    console.error(`无法启动 npm：${message(error)}`);
    void stop(1);
  });
  child.once('close', (code) => {
    childExited = true;
    if (!stopping) {
      console.error(`开发服务已退出（退出码 ${code ?? '未知'}）。请查看上面的报错。`);
      void stop(code || 1);
    }
  });

  const deadline = Date.now() + 120_000;
  while (!stopping && !childExited && Date.now() < deadline) {
    if (await ready()) {
      console.log(`\n旅游地图已就绪：${HOME_URL}`);
      console.log('请保留此窗口；按 Ctrl+C 可关闭本次服务。');
      await openBrowser();
      return;
    }
    await delay(700);
  }
  if (!stopping && !childExited) {
    console.error('等待服务就绪超过 120 秒，请查看上面的错误信息。');
    await stop(1);
  }
}

const entryPath = process.argv[1] && resolve(process.argv[1]);
const thisPath = fileURLToPath(import.meta.url);
if (entryPath && (windows ? entryPath.toLowerCase() === thisPath.toLowerCase() : entryPath === thisPath)) {
  main().catch(async (error) => {
    console.error(`启动失败：${message(error)}`);
    await stop(1);
  });
}
