import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { copyFile, lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const DIRECTORY_ALLOWLIST = ['data', 'culture-content', 'server', 'shared', 'web', 'scripts', 'tools', 'docs', 'assets'];
const FILE_ALLOWLIST = ['package.json', 'package-lock.json', '.env.example', '.gitignore', 'README.md', 'HANDOFF.md', 'start.bat', '打包分享.bat', 'create-shortcut.vbs'];
const SKIP_DIRECTORIES = new Set(['node_modules', 'dist', 'build', '.git', '.workbuddy', '.cache', 'cache', 'logs', 'screenshots', 'coverage', 'playwright-report', 'test-results', '.shots']);
const BASELINE = 'docs/baseline-manifest.json';
const changesOnly = process.argv.includes('--changes');

function excluded(name) {
  if (name.startsWith('.env') && name !== '.env.example') return true;
  return /(?:\.log(?:\.\d+)?|\.tmp|\.temp|\.bak|\.orig|\.tsbuildinfo)$/i.test(name)
    || /^shot-.*\.png$/i.test(name) || /^(?:Thumbs\.db|\.DS_Store)$/i.test(name);
}

function excludedDirectory(relative) {
  const normalized = relative.replaceAll('\\', '/');
  // 便携运行时（node.exe + npm CLI + 图标）是"没装 Node、没网也能打开"的唯一保障。
  // 它内部恰好也叫 node_modules、也含 dist 目录，必须整段豁免通用排除规则，
  // 否则打出来的包会缺 npm-cli.js，对方双击 start.bat 直接失败。
  if (normalized === 'tools/runtime' || normalized.startsWith('tools/runtime/')) return false;
  const name = normalized.split('/').at(-1);
  return SKIP_DIRECTORIES.has(name)
    || normalized === 'data/attractions/enrichment/backup';
}

async function collect() {
  const files = [];
  async function walk(relative) {
    const absolute = join(ROOT, relative);
    const info = await lstat(absolute);
    // Never follow junctions or symlinks into an external directory.
    if (info.isSymbolicLink()) return;
    if (info.isDirectory()) {
      if (excludedDirectory(relative)) return;
      for (const entry of (await readdir(absolute)).sort()) {
        if (!excluded(entry)) await walk(`${relative}/${entry}`);
      }
    } else if (info.isFile() && !excluded(relative.split('/').at(-1))) {
      if (/[\r\n]/.test(relative)) throw new Error('文件名包含换行，无法安全打包。');
      files.push(relative);
    }
  }
  for (const relative of [...FILE_ALLOWLIST, ...DIRECTORY_ALLOWLIST]) {
    if (existsSync(join(ROOT, relative))) await walk(relative);
  }
  return files.sort();
}

async function sha256(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

function baselineEntries(data) {
  const source = data.files ?? data;
  const result = new Map();
  const add = (path, value) => {
    const normalized = String(path).replaceAll('\\', '/').replace(/^\.\//, '');
    if (!normalized || normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)
      || normalized.split('/').includes('..')) throw new Error(`基线含非法路径：${path}`);
    const hash = typeof value === 'string' ? value : value?.sha256 ?? value?.hash;
    if (typeof hash !== 'string' || !/^[a-f\d]{64}$/i.test(hash)) throw new Error(`基线缺少有效 SHA-256：${path}`);
    result.set(normalized, hash.toLowerCase());
  };
  if (Array.isArray(source)) {
    for (const item of source) add(item.path ?? item.relativePath, item);
  } else if (source && typeof source === 'object') {
    for (const [path, value] of Object.entries(source)) add(path, value);
  } else throw new Error('无法识别基线清单，请使用 files 数组或路径到 SHA-256 的映射。');
  return result;
}

async function runTar(archive, cwd, list) {
  let source = list;
  if (process.platform === 'win32') {
    source = list + '.native';
    // Windows bsdtar reads -T using its system ANSI code page.
    // Reject unrepresentable filenames rather than silently corrupting them.
    const script = "$ErrorActionPreference='Stop'; $utf8=[Text.UTF8Encoding]::new($false,$true); $text=[IO.File]::ReadAllText($env:TRAVEL_MAP_LIST_SOURCE,$utf8); $encoding=[Text.Encoding]::GetEncoding([Text.Encoding]::Default.CodePage,[Text.EncoderExceptionFallback]::new(),[Text.DecoderExceptionFallback]::new()); [IO.File]::WriteAllText($env:TRAVEL_MAP_LIST_TARGET,$text,$encoding)";
    await new Promise((resolvePromise, reject) => {
      const convert = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
        shell: false, windowsHide: true, stdio: ['ignore', 'ignore', 'inherit'],
        env: { ...process.env, TRAVEL_MAP_LIST_SOURCE: list, TRAVEL_MAP_LIST_TARGET: source },
      });
      convert.once('error', (error) => reject(new Error('无法准备 Windows 打包清单：' + error.message)));
      convert.once('close', (code) => code === 0 ? resolvePromise() : reject(new Error('文件名无法转换为本机打包清单；请检查是否含本机字符集不支持的字符。')));
    });
  }
  // Windows 上 PATH 里若混进 Git Bash 的 GNU tar，会不认 bsdtar 的
  // `--options zip:hdrcharset=UTF-8`，直接报 "unrecognized option" 打包失败。
  // 显式指向系统自带的 bsdtar，保证在 cmd、PowerShell、Git Bash 下结果一致。
  const systemTar = process.platform === 'win32'
    ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe')
    : '';
  const tarCommand = systemTar && existsSync(systemTar) ? systemTar : 'tar';
  await new Promise((resolvePromise, reject) => {
    const child = spawn(tarCommand, ['-a', '-c', '-f', archive, '--options', 'zip:hdrcharset=UTF-8', '-C', cwd, '--no-recursion', '-T', source], {
      shell: false, windowsHide: true, stdio: ['ignore', 'inherit', 'inherit'],
    });
    child.once('error', (error) => reject(new Error(`无法运行 tar：${error.message}。Windows 10/11 通常已自带 tar。`)));
    child.once('close', (code) => code === 0 ? resolvePromise() : reject(new Error(`tar 打包失败，退出码 ${code}。`)));
  });
}

async function main() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 20 || (major === 20 && minor < 9)) throw new Error('需要 Node.js 20.9 或更新版本。');
  if (process.argv.slice(2).some((arg) => arg !== '--changes')) throw new Error('用法：node tools/package.mjs [--changes]');
  for (const required of ['package.json', 'package-lock.json', 'web/package.json', 'server/package.json', 'shared/package.json']) {
    if (!existsSync(join(ROOT, required))) throw new Error(`项目文件缺失：${required}。请从完整项目运行打包工具。`);
  }
  const files = await collect();
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const suffix = randomBytes(4).toString('hex');
  const archive = resolve(ROOT, '..', `travel-map-${changesOnly ? 'changes' : 'source'}-${stamp}-${suffix}.zip`);
  if (existsSync(archive)) throw new Error('目标压缩包已存在，请重新执行。');
  const temp = await mkdtemp(join(tmpdir(), 'travel-map-package-'));
  try {
    let archiveRoot = ROOT;
    let entries = files;
    if (changesOnly) {
      if (!existsSync(join(ROOT, BASELINE))) throw new Error(`缺少 ${BASELINE}，无法判断修改；请先使用完整打包。`);
      const raw = await readFile(join(ROOT, BASELINE), 'utf8');
      const baselineData = JSON.parse(raw);
      const original = baselineEntries(baselineData);
      const current = new Map();
      const added = [];
      const modified = [];
      for (const file of files) {
        if (file === BASELINE) continue;
        const hash = await sha256(join(ROOT, file));
        current.set(file, hash);
        if (!original.has(file)) added.push(file);
        else if (original.get(file) !== hash) modified.push(file);
      }
      const deleted = [...original.keys()].filter((file) => file !== BASELINE && !current.has(file)).sort();
      archiveRoot = join(temp, 'changes');
      await mkdir(archiveRoot, { recursive: true });
      entries = [...added, ...modified].sort();
      for (const file of entries) {
        const destination = join(archiveRoot, file);
        if (!destination.startsWith(`${archiveRoot}${sep}`)) throw new Error('打包路径越界。');
        await mkdir(dirname(destination), { recursive: true });
        await copyFile(join(ROOT, file), destination);
      }
      const changeset = {
        formatVersion: 1,
        createdAt: new Date().toISOString(),
        baseVersion: baselineData.version ?? baselineData.id ?? null,
        baseManifestSha256: createHash('sha256').update(raw).digest('hex'),
        added, modified, deleted,
        files: entries.map((path) => ({ path, sha256: current.get(path) })),
        note: '删除清单仅作合并依据；请交给合并者审核，不要直接覆盖整个项目。此包不含依赖和密钥。',
      };
      await writeFile(join(archiveRoot, 'CHANGESET.json'), `${JSON.stringify(changeset, null, 2)}\n`, 'utf8');
      entries.push('CHANGESET.json');
      console.log(`变更：新增 ${added.length}，修改 ${modified.length}，删除 ${deleted.length}。`);
    }
    const list = join(temp, 'files.txt');
    await writeFile(list, `${entries.map((file) => `./${file}`).join('\n')}\n`, 'utf8');
    console.log(`正在打包 ${entries.length} 个文件；含图标与便携运行时，不含项目依赖、构建产物、密钥和缓存。`);
    await runTar(archive, archiveRoot, list);
    console.log(`打包完成：${archive}`);
    console.log(changesOnly
      ? '请连同本轮修改说明一起发给合并者。'
      : '对方解压后双击 start.bat；本包不含 node_modules，首次运行需联网安装依赖。若要完全离线交付，请直接复制整个项目文件夹（含 node_modules 与 tools\\runtime）。');
  } catch (error) {
    // This is the unique archive created by this invocation, never an older package.
    await rm(archive, { force: true }).catch(() => {});
    throw error;
  } finally {
    const resolvedTemp = resolve(temp);
    if (resolvedTemp.startsWith(`${resolve(tmpdir())}${sep}travel-map-package-`)) {
      await rm(resolvedTemp, { recursive: true, force: true });
    }
  }
}

main().catch((error) => {
  console.error(`打包失败：${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
