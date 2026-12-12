// Foreground QA launcher. Only the parent holding the Expo ChildProcess can stop it.
/* global __dirname */
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs, parseEnv } = require('node:util');
const { setTimeout: wait } = require('node:timers/promises');

const root = fs.realpathSync(path.resolve(__dirname, '..'));
const local = path.join(root, '.env.local');
const env = { ...(fs.existsSync(local) ? parseEnv(fs.readFileSync(local, 'utf8')) : {}), ...process.env };
const action = process.argv[2];
const { values } = parseArgs({ args: process.argv.slice(3), options: {
  port: { type: 'string' }, ...(action === 'start' && { clear: { type: 'boolean' } }),
} });
const port = Number(values.port ?? env.GYMSTAR_METRO_PORT ?? 18103);
const url = 'http://127.0.0.1:' + port + '/status';
const state = path.join(root, '.expo', 'gymstar-metro-' + port + '.json');

async function probe() {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5000), redirect: 'manual' });
    if (response.status !== 200 || (await response.text()).trim() !== 'packager-status:running') {
      return 'occupied (unexpected /status)';
    }
    const header = response.headers.get('x-react-native-project-root');
    if (!header) return 'Metro running (unknown project)';
    const project = decodeURIComponent(header);
    if (fs.realpathSync(project) !== root) return 'Metro running in another project: ' + project;
    return 'running';
  } catch (error) {
    return error.cause?.code === 'ECONNREFUSED' ? 'free' : 'unverified (' + error.message + ')';
  }
}

function start() {
  for (const key of ['EXPO_PUBLIC_API_BASE_URL', 'EXPO_PUBLIC_WEB_API_BASE_URL']) {
    if (!/^https?:\/\//.test(env[key] ?? '') || new URL(env[key]).hostname === '192.0.2.10') {
      throw new Error('Configure ' + key + ' in apps/mobile/.env.local first.');
    }
    const endpoint = new URL(env[key]);
    if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
      throw new Error('Expected a public API endpoint without credentials, query or fragment: ' + key);
    }
  }
  const cli = path.join(path.dirname(require.resolve('expo/package.json')), 'bin', 'cli');
  fs.mkdirSync(path.dirname(state), { recursive: true });
  const id = randomUUID();
  // Exclusive per-worktree lock covers the interval before Metro starts listening.
  try {
    fs.writeFileSync(state, JSON.stringify({ id, launcher: process.pid }), { flag: 'wx' });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    throw new Error('Existing launcher state. Check the original terminal and ' + state);
  }
  const signal = state + '.' + id + '.stop';
  const args = [cli, 'start', '--go', '--lan', '--web', '--port', String(port), '--max-workers', '1'];
  if (values.clear) args.push('--clear');
  // CI prevents Expo from prompting to start on a different port or enabling watch mode.
  const child = spawn(process.execPath, args, {
    cwd: root, stdio: 'inherit',
    env: { NODE_OPTIONS: '--max-old-space-size=2048', ...env, CI: '1', BROWSER: 'none' },
  });
  const stop = () => {
    if (child.exitCode === null && !child.killed) child.kill('SIGTERM');
  };
  const timer = setInterval(() => { if (fs.existsSync(signal)) stop(); }, 400);
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  child.on('error', error => console.error(error.message));
  child.once('close', code => {
    clearInterval(timer);
    fs.rmSync(signal, { force: true });
    fs.rmSync(state, { force: true });
    process.exitCode = child.killed ? 0 : (code ?? 1);
  });
}

async function main() {
  if (!['start', 'status', 'stop'].includes(action)) throw new Error('Expected start, status or stop');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid Metro port');
  const status = await probe();
  console.log(url, status === 'running' ? 'packager-status:running ' + root : status);
  if (action === 'stop') {
    if (!fs.existsSync(state)) {
      if (status === 'free') return;
      throw new Error('Unmanaged listener. Use Ctrl+C in its original terminal after verifying ownership.');
    }
    const { id, launcher } = JSON.parse(fs.readFileSync(state, 'utf8'));
    if (!/^[a-f0-9-]{36}$/.test(id) || !Number.isSafeInteger(launcher) || launcher < 1) throw new Error('Invalid launcher state');
    process.kill(launcher, 0); // Existence check only. Never terminate a PID from disk.
    fs.writeFileSync(state + '.' + id + '.stop', '', { flag: 'wx' });
    for (let i = 0; i < 50; i++) {
      await wait(200);
      if (!fs.existsSync(state) && await probe() === 'free') {
        console.log('Stopped. Port ' + port + ' is free.');
        return;
      }
    }
    throw new Error('Stop not confirmed. Check the launcher terminal and metro:status.');
  }
  if (action === 'start' && status === 'free') return start();
  if (status === 'running') return;
  process.exitCode = status === 'free' ? 1 : 2;
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 2;
});
