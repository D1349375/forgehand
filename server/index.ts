import 'dotenv/config';
import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { createApp } from './app';
import { createModelHost } from './model-host';
import { isLoopbackHost, parseHostingEnv } from './hosting';

const port = Number(process.env.PORT || 5173);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('PORT must be an integer from 1024 to 65535');
const production = process.argv.includes('--production') || process.env.NODE_ENV === 'production';
const apiPort = production ? port : Number(process.env.API_PORT || 8787);
if (!Number.isInteger(apiPort) || apiPort < 1024 || apiPort > 65535 || (!production && apiPort === port)) {
  throw new Error('API_PORT must be an integer from 1024 to 65535, and must differ from PORT in development mode');
}
const timeoutMs = Number(process.env.MODEL_TIMEOUT_MS || 180_000);
const agentMaxRounds = Number(process.env.AGENT_MAX_ROUNDS || 6);
if (!Number.isInteger(agentMaxRounds) || agentMaxRounds < 1 || agentMaxRounds > 20) throw new Error('AGENT_MAX_ROUNDS must be an integer from 1 to 20');
const agentTotalTimeoutMs = Number(process.env.AGENT_TOTAL_TIMEOUT_MS || 600_000);
if (!Number.isInteger(agentTotalTimeoutMs) || agentTotalTimeoutMs < 1000) throw new Error('AGENT_TOTAL_TIMEOUT_MS must be an integer of at least 1000 (milliseconds)');
// Hosting settings (HOST, ALLOWED_ORIGINS, SITE_*, DAILY_*). A bad value stops the server here. Values are never logged.
const hosting = parseHostingEnv(process.env);
const provider = await createModelHost();
// Voice reads its key whatever MODEL_PROVIDER is (voice requirement 6). The key is never logged.
const voice = { apiKey: process.env.OPENAI_API_KEY, model: process.env.VOICE_MODEL };
const app = createApp({ provider, timeoutMs, agentMaxRounds, agentTotalTimeoutMs, voice,
  staticDirectory: production ? 'dist' : undefined, hosting });
// Keep the model host independent of Vite's runtime and native workers.
// Production serves dist directly; development proxies /api from Vite.
let frontend: ChildProcess | null = null;
const loopback = isLoopbackHost(hosting.host);
const onOff = (enabled: boolean) => (enabled ? 'on' : 'off');
const server = app.listen(apiPort, hosting.host, () => {
  if (loopback) console.log(`Forgehand local server: http://127.0.0.1:${port}`);
  else console.log(`Forgehand listening on ${hosting.host}:${port}; site password ${onOff(hosting.site !== undefined)}; `
    + `daily model limit ${onOff(hosting.dailyModelLimit !== undefined)}; daily voice limit ${onOff(hosting.dailyVoiceLimit !== undefined)}`);
  console.log(`Model service: ${provider.name} / ${provider.model}; ${provider.configured ? 'configured (connection quality not measured yet)' : 'not configured or not logged in'}`);
  if (!production) {
    frontend = spawn(process.execPath, [path.resolve('node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
      windowsHide: true, shell: false, stdio: 'inherit', env: { ...process.env, FORGEHAND_API_PORT: String(apiPort) },
    });
    frontend.on('error', () => { console.error('The frontend server could not start. Check that the dependencies are installed.'); stop(); });
    frontend.on('exit', () => { void stop(); });
  }
});
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  server.closeAllConnections();
  server.close();
  if (frontend?.pid && process.platform === 'win32') {
    const taskkill = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
    const killer = spawn(taskkill, ['/pid', String(frontend.pid), '/T', '/F'], { windowsHide: true, shell: false, stdio: 'ignore' });
    killer.on('error', () => { frontend?.kill(); });
  } else frontend?.kill('SIGTERM');
  try { await provider.dispose?.(); }
  catch { console.error('The model connection was not confirmed closed. Check this CLI process.'); }
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => { void stop(); });
