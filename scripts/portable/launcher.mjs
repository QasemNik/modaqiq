import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SERVER_SCRIPT = path.join(__dirname, 'server.js');
const PID_FILE = path.join(__dirname, '.modaqiq.pid');
const ENV_LOCAL_FILE = path.join(__dirname, '.env.local');
const MAX_PORT_ATTEMPTS = 20;
const HEALTH_TIMEOUT_MS = 45_000;

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return 0;
  const content = fs.readFileSync(filePath, 'utf8');
  let loaded = 0;

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;

    const key = line.slice(0, eqIndex).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    if (Object.prototype.hasOwnProperty.call(process.env, key)) continue;

    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }

    process.env[key] = value;
    loaded += 1;
  }

  return loaded;
}

function isPortFree(port, host) {
  return new Promise((resolve) => {
    const tester = net.createServer();
    tester.once('error', () => resolve(false));
    tester.once('listening', () => {
      tester.close(() => resolve(true));
    });
    tester.listen(port, host);
  });
}

async function findAvailablePort(startPort, host) {
  for (let offset = 0; offset < MAX_PORT_ATTEMPTS; offset += 1) {
    const candidate = startPort + offset;
    if (candidate > 65535) break;
    if (await isPortFree(candidate, host)) {
      return candidate;
    }
  }
  throw new Error(
    `No free port found in range ${startPort}-${startPort + MAX_PORT_ATTEMPTS - 1} on ${host}.`
  );
}

function checkHealth(url) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: 2000 }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForServer(healthUrl, child, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Server exited early with code ${child.exitCode}.`);
    }
    if (await checkHealth(healthUrl)) {
      return;
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Server did not respond at ${healthUrl} within ${timeoutMs / 1000}s.`);
}

function openBrowser(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;

  const safeUrl = parsed.toString();
  let cmd;
  let args;
  let options = { stdio: 'ignore', detached: true };

  if (process.platform === 'win32') {
    cmd = 'cmd.exe';
    args = ['/c', 'start', '', safeUrl];
    options = { ...options, windowsHide: true };
  } else if (process.platform === 'darwin') {
    cmd = 'open';
    args = [safeUrl];
  } else {
    cmd = 'xdg-open';
    args = [safeUrl];
  }

  try {
    const opener = spawn(cmd, args, options);
    opener.on('error', () => {
      console.log(`Could not auto-open browser. Please open manually: ${safeUrl}`);
    });
    opener.unref();
  } catch {
    console.log(`Could not auto-open browser. Please open manually: ${safeUrl}`);
  }
}

function removePidFile() {
  try {
    if (fs.existsSync(PID_FILE)) {
      fs.unlinkSync(PID_FILE);
    }
  } catch {
    // Ignore cleanup errors on exit.
  }
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const noOpen = args.has('--no-open') || process.env.MODAQIQ_NO_BROWSER === '1';

  if (!fs.existsSync(SERVER_SCRIPT)) {
    throw new Error(`server.js not found in ${__dirname}. Bundle may be incomplete.`);
  }

  const loadedEnvCount = loadEnvFile(ENV_LOCAL_FILE);
  const rawHost = (process.env.HOSTNAME || '127.0.0.1').trim() || '127.0.0.1';
  const browserHost = rawHost === '0.0.0.0' || rawHost === '::' ? '127.0.0.1' : rawHost;
  const preferredPort = Number.parseInt(process.env.PORT || '3000', 10);
  const startPort =
    Number.isInteger(preferredPort) && preferredPort >= 1024 && preferredPort <= 65500
      ? preferredPort
      : 3000;

  const port = await findAvailablePort(startPort, rawHost);
  const appUrl = `http://${browserHost}:${port}`;
  const healthUrl = `${appUrl}/api/health`;

  console.log('====================================================');
  console.log('  Modaqiq Portable Local Server');
  console.log('====================================================');
  console.log(`  Runtime : Node ${process.version}`);
  console.log(`  Config  : ${loadedEnvCount > 0 ? `.env.local loaded (${loadedEnvCount} vars)` : 'Offline defaults (no .env.local)'}`);
  console.log(`  Address : ${appUrl}`);
  console.log('  Press Ctrl+C or close this window to stop.');
  console.log('----------------------------------------------------');

  const child = spawn(process.execPath, [SERVER_SCRIPT], {
    cwd: __dirname,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      HOSTNAME: rawHost,
      PORT: String(port),
    },
    stdio: 'inherit',
  });

  if (child.pid) {
    fs.writeFileSync(PID_FILE, `${child.pid}\n`, 'utf8');
  }

  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    removePidFile();
    if (child.exitCode === null) {
      child.kill(signal || 'SIGTERM');
    }
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('exit', removePidFile);

  child.on('exit', (code) => {
    removePidFile();
    process.exit(code ?? 0);
  });

  await waitForServer(healthUrl, child, HEALTH_TIMEOUT_MS);
  console.log(`  Ready!  : ${appUrl}`);
  if (!noOpen) {
    openBrowser(appUrl);
  }
}

main().catch((err) => {
  removePidFile();
  console.error(`[Modaqiq Launcher Error] ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
