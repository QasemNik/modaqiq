import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PORTABLE_TEMPLATES_DIR = path.join(__dirname, 'portable');
const OUT_ROOT = path.join(ROOT_DIR, 'dist', 'portable');
const CACHE_DIR = path.join(ROOT_DIR, '.cache', 'portable-runtime');

const ALLOWED_TARGETS = new Set([
  'win-x64',
  'linux-x64',
  'darwin-arm64',
  'darwin-x64',
  'none',
]);

const ALLOWED_NODE_LINE_RE = /^v(22|24|26)\.x$/;

const FORBIDDEN_FILE_NAMES = new Set([
  '.env',
  '.env.local',
  '.env.production',
  '.env.development',
  '.env.test',
  '.modaqiq.pid',
]);

const FORBIDDEN_EXTENSIONS = new Set(['.pem', '.key', '.crt', '.p12', '.log']);

function parseArgs(argv) {
  const opts = {
    target: 'win-x64',
    nodeLine: 'v22.x',
    skipBuild: false,
    noZip: false,
    keepCache: true,
  };

  for (const arg of argv) {
    if (arg.startsWith('--target=')) {
      opts.target = arg.slice('--target='.length).trim();
    } else if (arg.startsWith('--node-line=')) {
      opts.nodeLine = arg.slice('--node-line='.length).trim();
    } else if (arg === '--skip-build') {
      opts.skipBuild = true;
    } else if (arg === '--no-zip') {
      opts.noZip = true;
    } else if (arg === '--no-cache') {
      opts.keepCache = false;
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Usage: node scripts/build-portable.mjs [options]',
          '  --target=win-x64|linux-x64|darwin-arm64|darwin-x64|none  (default: win-x64)',
          '  --node-line=v22.x|v24.x|v26.x                            (default: v22.x)',
          '  --skip-build                                             Reuse existing .next/standalone',
          '  --no-zip                                                 Skip archive creation',
          '  --no-cache                                               Do not cache Node download',
        ].join('\n')
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (!ALLOWED_TARGETS.has(opts.target)) {
    throw new Error(
      `Unsupported target "${opts.target}". Allowed: ${[...ALLOWED_TARGETS].join(', ')}`
    );
  }
  if (!ALLOWED_NODE_LINE_RE.test(opts.nodeLine)) {
    throw new Error(
      `Unsupported Node line "${opts.nodeLine}". Allowed: v22.x, v24.x, v26.x`
    );
  }

  return opts;
}

function isForbiddenEntry(name) {
  if (name === '.git' || name === '.next-cache') return true;
  if (FORBIDDEN_FILE_NAMES.has(name)) return true;
  if (name.startsWith('.env.') && name !== '.env.example') return true;
  const ext = path.extname(name).toLowerCase();
  if (FORBIDDEN_EXTENSIONS.has(ext)) return true;
  return false;
}

function copyFilteredDir(srcDir, destDir) {
  if (!fs.existsSync(srcDir)) return;
  fs.mkdirSync(destDir, { recursive: true });

  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (isForbiddenEntry(entry.name)) continue;
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);

    if (entry.isDirectory()) {
      copyFilteredDir(srcPath, destPath);
    } else if (entry.isSymbolicLink()) {
      const resolved = fs.realpathSync(srcPath);
      const stat = fs.statSync(resolved);
      if (stat.isDirectory()) {
        copyFilteredDir(resolved, destPath);
      } else {
        fs.copyFileSync(resolved, destPath);
      }
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
      fs.chmodSync(destPath, fs.statSync(srcPath).mode);
    }
  }
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) {
      hash.update(buffer.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function runChecked(command, args, options = {}) {
  const res = spawnSync(command, args, {
    stdio: 'inherit',
    ...options,
  });
  if (res.error) {
    throw res.error;
  }
  if (res.status !== 0) {
    throw new Error(`Command failed (${command} ${args.join(' ')}) with exit code ${res.status}`);
  }
}

function findCommand(candidates) {
  for (const cmd of candidates) {
    const res = spawnSync(cmd, ['--version'], { stdio: 'ignore' });
    if (!res.error && res.status === 0) return cmd;
  }
  return null;
}

function runNextProductionBuild() {
  const nextBin = path.join(ROOT_DIR, 'node_modules', 'next', 'dist', 'bin', 'next');
  if (!fs.existsSync(nextBin)) {
    throw new Error('node_modules/next/dist/bin/next not found. Run install first.');
  }
  console.log('[1/5] Running Next.js production standalone build...');
  runChecked(process.execPath, [nextBin, 'build'], {
    cwd: ROOT_DIR,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      NEXT_TELEMETRY_DISABLED: '1',
    },
  });
}

async function fetchText(url) {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  return res.text();
}

async function downloadFile(url, destPath) {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} downloading ${url}`);
  }
  const arrayBuffer = await res.arrayBuffer();
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, Buffer.from(arrayBuffer));
}

async function resolveNodeRuntimeInfo(nodeLine, target) {
  const ext = target === 'win-x64' ? 'zip' : target.startsWith('linux-') ? 'tar.xz' : 'tar.gz';
  const baseUrl = `https://nodejs.org/dist/latest-${nodeLine}`;
  const shasumsText = await fetchText(`${baseUrl}/SHASUMS256.txt`);

  const suffix = `-${target}.${ext}`;
  const line = shasumsText
    .split(/\r?\n/)
    .find((entry) => entry.trim().endsWith(suffix));

  if (!line) {
    throw new Error(`Could not locate Node.js archive ending with ${suffix} in ${baseUrl}/SHASUMS256.txt`);
  }

  const [expectedSha256, fileName] = line.trim().split(/\s+/);
  if (!/^[a-f0-9]{64}$/i.test(expectedSha256) || !fileName) {
    throw new Error(`Invalid SHASUMS256 line: ${line}`);
  }

  return {
    fileName,
    expectedSha256: expectedSha256.toLowerCase(),
    url: `${baseUrl}/${fileName}`,
    ext,
    version: fileName.replace(/^node-/, '').replace(suffix, ''),
  };
}

function extractNodeRuntime(archivePath, runtimeInfo, runtimeOutDir) {
  const tmpExtractDir = path.join(OUT_ROOT, `.tmp-extract-${Date.now()}`);
  fs.rmSync(tmpExtractDir, { recursive: true, force: true });
  fs.mkdirSync(tmpExtractDir, { recursive: true });
  fs.mkdirSync(runtimeOutDir, { recursive: true });

  const archiveRootName = runtimeInfo.fileName.replace(/\.(zip|tar\.xz|tar\.gz)$/, '');
  try {
    if (runtimeInfo.ext === 'zip') {
      const py = findCommand(['python3', 'python']);
      if (py) {
        runChecked(py, [
          '-c',
          [
            'import os, sys, zipfile',
            'archive, out_dir, root = sys.argv[1], sys.argv[2], sys.argv[3]',
            'wanted = {f"{root}/node.exe": "node.exe", f"{root}/LICENSE": "LICENSE"}',
            'with zipfile.ZipFile(archive, "r") as zf:',
            '    for src, dst in wanted.items():',
            '        if src not in zf.namelist():',
            '            raise RuntimeError(f"Missing {src} inside archive")',
            '        with zf.open(src) as f_in, open(os.path.join(out_dir, dst), "wb") as f_out:',
            '            f_out.write(f_in.read())',
          ].join('\n'),
          archivePath,
          runtimeOutDir,
          archiveRootName,
        ]);
      } else if (process.platform === 'win32') {
        runChecked('powershell.exe', [
          '-NoProfile',
          '-Command',
          `Expand-Archive -Path '${archivePath}' -DestinationPath '${tmpExtractDir}' -Force`,
        ]);
        fs.copyFileSync(
          path.join(tmpExtractDir, archiveRootName, 'node.exe'),
          path.join(runtimeOutDir, 'node.exe')
        );
        fs.copyFileSync(
          path.join(tmpExtractDir, archiveRootName, 'LICENSE'),
          path.join(runtimeOutDir, 'LICENSE')
        );
      } else {
        runChecked('unzip', ['-j', '-o', archivePath, `${archiveRootName}/node.exe`, `${archiveRootName}/LICENSE`, '-d', runtimeOutDir]);
      }
    } else {
      const py = findCommand(['python3', 'python']);
      if (py) {
        runChecked(py, [
          '-c',
          [
            'import os, sys, tarfile',
            'archive, out_dir, root = sys.argv[1], sys.argv[2], sys.argv[3]',
            'wanted = {f"{root}/bin/node": ("bin/node", 0o755), f"{root}/LICENSE": ("LICENSE", 0o644)}',
            'found = set()',
            'with tarfile.open(archive, "r:*") as tf:',
            '    for member in tf.getmembers():',
            '        if member.name in wanted:',
            '            rel_dst, mode = wanted[member.name]',
            '            dst_path = os.path.join(out_dir, rel_dst)',
            '            os.makedirs(os.path.dirname(dst_path), exist_ok=True)',
            '            src_f = tf.extractfile(member)',
            '            if src_f is None:',
            '                raise RuntimeError(f"Could not read {member.name}")',
            '            with open(dst_path, "wb") as f_out:',
            '                f_out.write(src_f.read())',
            '            os.chmod(dst_path, mode)',
            '            found.add(member.name)',
            'missing = set(wanted.keys()) - found',
            'if missing:',
            '    raise RuntimeError(f"Missing entries in archive: {missing}")',
          ].join('\n'),
          archivePath,
          runtimeOutDir,
          archiveRootName,
        ]);
      } else {
        const tarArgs = [
          '-xf',
          archivePath,
          '-C',
          tmpExtractDir,
          `${archiveRootName}/bin/node`,
          `${archiveRootName}/LICENSE`,
        ];
        runChecked('tar', tarArgs);
        const binDir = path.join(runtimeOutDir, 'bin');
        fs.mkdirSync(binDir, { recursive: true });
        const nodeDest = path.join(binDir, 'node');
        fs.copyFileSync(path.join(tmpExtractDir, archiveRootName, 'bin', 'node'), nodeDest);
        fs.chmodSync(nodeDest, 0o755);
        fs.copyFileSync(
          path.join(tmpExtractDir, archiveRootName, 'LICENSE'),
          path.join(runtimeOutDir, 'LICENSE')
        );
      }
    }
  } finally {
    fs.rmSync(tmpExtractDir, { recursive: true, force: true });
  }
}

async function bundleNodeRuntime(nodeLine, target, bundleDir, keepCache) {
  console.log(`[3/5] Resolving official Node.js (${nodeLine}) runtime for ${target}...`);
  const info = await resolveNodeRuntimeInfo(nodeLine, target);
  const archiveDir = keepCache ? CACHE_DIR : path.join(OUT_ROOT, '.tmp-dl');
  const archivePath = path.join(archiveDir, info.fileName);

  let needDownload = true;
  if (keepCache && fs.existsSync(archivePath)) {
    const existingHash = sha256File(archivePath);
    if (existingHash === info.expectedSha256) {
      console.log(`      Using cached ${info.fileName} (SHA-256 verified)`);
      needDownload = false;
    } else {
      fs.unlinkSync(archivePath);
    }
  }

  if (needDownload) {
    console.log(`      Downloading ${info.url}...`);
    await downloadFile(info.url, archivePath);
    const actualHash = sha256File(archivePath);
    if (actualHash !== info.expectedSha256) {
      fs.unlinkSync(archivePath);
      throw new Error(
        `SHA-256 mismatch for ${info.fileName}! Expected ${info.expectedSha256}, got ${actualHash}`
      );
    }
    console.log(`      SHA-256 verified: ${actualHash}`);
  }

  const runtimeOutDir = path.join(bundleDir, 'runtime');
  extractNodeRuntime(archivePath, info, runtimeOutDir);
  if (!keepCache) {
    fs.rmSync(archiveDir, { recursive: true, force: true });
  }

  return info;
}

function copyLauncherTemplates(bundleDir) {
  const files = [
    { name: 'launcher.mjs', crlf: false, exec: false },
    { name: 'Start-Modaqiq.bat', crlf: true, exec: false },
    { name: 'Stop-Modaqiq.bat', crlf: true, exec: false },
    { name: 'Start-Modaqiq.sh', crlf: false, exec: true },
    { name: 'README-PORTABLE.txt', crlf: true, exec: false },
  ];

  for (const file of files) {
    const src = path.join(PORTABLE_TEMPLATES_DIR, file.name);
    const dest = path.join(bundleDir, file.name);
    const raw = fs.readFileSync(src, 'utf8').replace(/\r\n/g, '\n');
    const finalContent = file.crlf ? raw.replace(/\n/g, '\r\n') : raw;
    fs.writeFileSync(dest, finalContent, 'utf8');
    fs.chmodSync(dest, file.exec ? 0o755 : 0o644);
  }
}

function verifyBundleSecurityAndCompleteness(bundleDir, target) {
  const required = [
    'server.js',
    'launcher.mjs',
    'Start-Modaqiq.bat',
    'Stop-Modaqiq.bat',
    'Start-Modaqiq.sh',
    'README-PORTABLE.txt',
    '.env.example',
    '.next/static',
    'public/pdf.worker.min.mjs',
    'public/docs/editorial-stylebook.pdf',
    'public/assets/aistudio/quran-simple-min_72292478.txt',
  ];

  if (target === 'win-x64') {
    required.push('runtime/node.exe');
  } else if (target !== 'none') {
    required.push('runtime/bin/node');
  }

  for (const rel of required) {
    const full = path.join(bundleDir, rel);
    if (!fs.existsSync(full)) {
      throw new Error(`Bundle verification failed: missing ${rel}`);
    }
  }

  let fileCount = 0;
  let totalBytes = 0;

  function scan(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (isForbiddenEntry(entry.name)) {
        throw new Error(
          `Security guard failed: forbidden file detected in bundle: ${path.relative(bundleDir, path.join(dir, entry.name))}`
        );
      }
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        scan(full);
      } else {
        fileCount += 1;
        totalBytes += fs.statSync(full).size;
      }
    }
  }

  scan(bundleDir);
  return { fileCount, totalBytes };
}

function createZipArchive(bundleDir, bundleName) {
  const zipPath = path.join(OUT_ROOT, `${bundleName}.zip`);
  fs.rmSync(zipPath, { force: true });

  const py = findCommand(['python3', 'python']);
  if (py) {
    runChecked(py, [
      '-c',
      [
        'import os, stat, sys, zipfile',
        'src_dir, zip_path, root_name = sys.argv[1], sys.argv[2], sys.argv[3]',
        'with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:',
        '    for base, dirs, files in os.walk(src_dir):',
        '        dirs.sort()',
        '        files.sort()',
        '        for name in files:',
        '            full = os.path.join(base, name)',
        '            rel = os.path.relpath(full, src_dir).replace(os.sep, "/")',
        '            arcname = f"{root_name}/{rel}"',
        '            st = os.stat(full)',
        '            zi = zipfile.ZipInfo.from_file(full, arcname)',
        '            zi.compress_type = zipfile.ZIP_DEFLATED',
        '            zi.external_attr = (stat.S_IMODE(st.st_mode) << 16)',
        '            with open(full, "rb") as f:',
        '                zf.writestr(zi, f.read(), compress_type=zipfile.ZIP_DEFLATED, compresslevel=6)',
      ].join('\n'),
      bundleDir,
      zipPath,
      bundleName,
    ]);
  } else if (process.platform === 'win32') {
    runChecked('powershell.exe', [
      '-NoProfile',
      '-Command',
      `Compress-Archive -Path '${bundleDir}' -DestinationPath '${zipPath}' -Force`,
    ]);
  } else {
    runChecked('zip', ['-r', '-q', zipPath, bundleName], { cwd: OUT_ROOT });
  }

  const zipHash = sha256File(zipPath);
  const shaPath = `${zipPath}.sha256`;
  fs.writeFileSync(shaPath, `${zipHash}  ${path.basename(zipPath)}\n`, 'utf8');
  return { zipPath, zipHash, zipBytes: fs.statSync(zipPath).size, shaPath };
}

function formatMiB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const standaloneDir = path.join(ROOT_DIR, '.next', 'standalone');
  const staticDir = path.join(ROOT_DIR, '.next', 'static');
  const publicDir = path.join(ROOT_DIR, 'public');
  const dataDir = path.join(ROOT_DIR, 'data');

  if (!opts.skipBuild) {
    runNextProductionBuild();
  } else {
    console.log('[1/5] Skipping Next.js build (--skip-build).');
  }

  if (!fs.existsSync(path.join(standaloneDir, 'server.js'))) {
    throw new Error('.next/standalone/server.js not found. Build without --skip-build first.');
  }

  const bundleName = `modaqiq-${opts.target}`;
  const bundleDir = path.join(OUT_ROOT, bundleName);
  fs.rmSync(bundleDir, { recursive: true, force: true });
  fs.mkdirSync(bundleDir, { recursive: true });

  console.log(`[2/5] Assembling standalone app in ${path.relative(ROOT_DIR, bundleDir)}...`);
  copyFilteredDir(standaloneDir, bundleDir);
  copyFilteredDir(staticDir, path.join(bundleDir, '.next', 'static'));
  copyFilteredDir(publicDir, path.join(bundleDir, 'public'));
  if (fs.existsSync(dataDir)) {
    copyFilteredDir(dataDir, path.join(bundleDir, 'data'));
  }

  const envExampleSrc = path.join(ROOT_DIR, '.env.example');
  if (fs.existsSync(envExampleSrc)) {
    fs.copyFileSync(envExampleSrc, path.join(bundleDir, '.env.example'));
  }

  copyLauncherTemplates(bundleDir);

  let runtimeInfo = null;
  if (opts.target !== 'none') {
    runtimeInfo = await bundleNodeRuntime(opts.nodeLine, opts.target, bundleDir, opts.keepCache);
  } else {
    console.log('[3/5] Skipping bundled Node.js runtime (--target=none).');
  }

  console.log('[4/5] Verifying bundle security & required assets...');
  const stats = verifyBundleSecurityAndCompleteness(bundleDir, opts.target);

  let archiveInfo = null;
  if (!opts.noZip) {
    console.log('[5/5] Creating compressed portable ZIP archive...');
    archiveInfo = createZipArchive(bundleDir, bundleName);
  } else {
    console.log('[5/5] Skipping ZIP creation (--no-zip).');
  }

  console.log('------------------------------------------------------------');
  console.log(`Portable Bundle ready: ${path.relative(ROOT_DIR, bundleDir)}`);
  console.log(`  Target      : ${opts.target}`);
  if (runtimeInfo) {
    console.log(`  Node Runtime: ${runtimeInfo.version} (SHA-256 verified)`);
  }
  console.log(`  Files       : ${stats.fileCount}`);
  console.log(`  Unpacked    : ${formatMiB(stats.totalBytes)}`);
  if (archiveInfo) {
    console.log(`  ZIP Archive : ${path.relative(ROOT_DIR, archiveInfo.zipPath)} (${formatMiB(archiveInfo.zipBytes)})`);
    console.log(`  ZIP SHA-256 : ${archiveInfo.zipHash}`);
  }
  console.log('------------------------------------------------------------');
}

main().catch((err) => {
  console.error(`[build-portable ERROR] ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
