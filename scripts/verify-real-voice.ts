/**
 * The opt-in real voice check (voice design section 11; requirement 45). It calls the real GPT-Live service and bills
 * per minute. Without `--confirm` it prints the estimate and the warning and exits without starting anything.
 *
 *   npm run verify:voice                              prints the warning only
 *   npm run verify:voice -- --confirm                 runs scenario a (the English demo)
 *   npm run verify:voice -- --confirm --scenario=all  runs a, b and c in turn
 *
 * With `--confirm` it (1) checks that ports 5197 and 8797 are free, (2) writes the sample WAV files with
 * scripts/make-voice-sample.ps1 into artifacts/local/voice/, (3) starts the real server, which reads OPENAI_API_KEY from
 * its own `.env` (this script never reads or prints the key), (4) runs tests/e2e/live-voice.spec.ts once per scenario
 * with RUN_LIVE_VOICE=1, and (5) stops the server it started. Reports go to artifacts/local/.
 * Every child process is started with shell: false; user text never goes into a command line.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { PRICE_ACTIVE_PER_MIN, estimateCost } from '../shared/voice';
const PORT = 5197;
const API_PORT = 8797;
const BASE_URL = `http://127.0.0.1:${PORT}`;
/** Active seconds planned per scenario, from requirement 45 (about $0.10 for a, $0.25 for all three). */
const SCENARIOS: Record<'a' | 'b' | 'c', { label: string; activeSeconds: number; priority: string }> = {
  a: { label: 'English demo sentence and follow-up (A)', activeSeconds: 120, priority: 'P0' },
  b: { label: 'Traditional Chinese sentence with part names and numbers (B)', activeSeconds: 60, priority: 'P1' },
  c: { label: 'stubbed run longer than the 30 s idle timeout (C)', activeSeconds: 120, priority: 'P1' },
};
const sampleDir = path.resolve('artifacts', 'local', 'voice');
function argValue(name: string): string | null {
  const found = process.argv.find(arg => arg.startsWith(`--${name}=`));
  return found ? found.slice(name.length + 3) : null;
}
function printEstimate(keys: Array<'a' | 'b' | 'c'>): void {
  console.log('Estimated cost of the real GPT-Live check (from the per-minute price, not the real bill):');
  for (const key of keys) {
    const scenario = SCENARIOS[key];
    const cost = estimateCost(scenario.activeSeconds, 0);
    console.log(`  ${key}: ${scenario.label}, ${scenario.activeSeconds} s active, about $${cost.toFixed(2)} (${scenario.priority})`);
  }
  const total = keys.reduce((sum, key) => sum + estimateCost(SCENARIOS[key].activeSeconds, 0), 0);
  console.log(`  total: about $${total.toFixed(2)} at $${PRICE_ACTIVE_PER_MIN.toFixed(2)} per active minute.`);
}
/** True when something already listens on the port. Used to refuse to start over another process. */
function portInUse(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const socket = net.connect({ port, host: '127.0.0.1' });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}
function runToEnd(command: string, args: string[], env: NodeJS.ProcessEnv): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { shell: false, stdio: 'inherit', env });
    child.once('error', reject);
    child.once('exit', code => resolve(code ?? 1));
  });
}
async function waitForServer(timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${BASE_URL}/api/status`);
      if (response.ok) return true;
    } catch {
      // not up yet
    }
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  return false;
}
/** Stops the server this script started, and its Vite child. Windows needs the process tree stopped. */
function stopServer(server: ChildProcess): void {
  if (server.pid === undefined || server.exitCode !== null) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F'], { shell: false, stdio: 'ignore' });
  } else {
    server.kill('SIGTERM');
  }
}
async function main(): Promise<number> {
  const scenarioArg = argValue('scenario') ?? 'a';
  if (scenarioArg !== 'a' && scenarioArg !== 'b' && scenarioArg !== 'c' && scenarioArg !== 'all') {
    console.error('--scenario must be a, b, c or all');
    return 2;
  }
  const keys: Array<'a' | 'b' | 'c'> = scenarioArg === 'all' ? ['a', 'b', 'c'] : [scenarioArg];
  if (!process.argv.includes('--confirm')) {
    console.log('WARNING: this check calls the real GPT-Live service and is billed per minute.');
    printEstimate(keys);
    console.log('Nothing was started. Run again with --confirm only after you approve this cost.');
    return 0;
  }
  printEstimate(keys);
  for (const port of [PORT, API_PORT]) {
    if (await portInUse(port)) {
      console.error(`Port ${port} is in use. Stop the process that uses it (not started by this check), then try again.`);
      return 1;
    }
  }
  const script = path.resolve('scripts', 'make-voice-sample.ps1');
  if (!existsSync(script)) {
    console.error('scripts/make-voice-sample.ps1 is missing.');
    return 1;
  }
  console.log('Writing the sample WAV files (Windows speech engine) ...');
  const sampleCode = await runToEnd('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-OutDir', sampleDir], process.env);
  if (sampleCode !== 0) {
    console.error('The sample files were not written. The message above says why. Nothing was called.');
    return 1;
  }
  console.log('Starting the real server (it reads its own .env; the key is not shown here) ...');
  const tsxCli = path.resolve('node_modules', 'tsx', 'dist', 'cli.mjs');
  const server = spawn(process.execPath, [tsxCli, 'server/index.ts'], {
    shell: false,
    stdio: 'inherit',
    env: { ...process.env, PORT: String(PORT), API_PORT: String(API_PORT) },
  });
  try {
    if (!(await waitForServer(90_000))) {
      console.error('The server did not answer in 90 s.');
      return 1;
    }
    const playwrightCli = path.resolve('node_modules', '@playwright', 'test', 'cli.js');
    let failed = 0;
    for (const key of keys) {
      console.log(`Running scenario ${key} ...`);
      const code = await runToEnd(process.execPath, [playwrightCli, 'test', 'tests/e2e/live-voice.spec.ts', '--reporter=list'], {
        ...process.env,
        RUN_LIVE_VOICE: '1',
        VOICE_SCENARIO: key,
        PLAYWRIGHT_GPU: '1',
        PLAYWRIGHT_BASE_URL: BASE_URL,
      });
      if (code !== 0) failed += 1;
    }
    console.log(failed === 0 ? 'Done. The reports are in artifacts/local/ (voice-report-*.json).' : `${failed} scenario(s) failed; see the output above and the reports in artifacts/local/.`);
    return failed === 0 ? 0 : 1;
  } finally {
    stopServer(server);
  }
}
main().then(code => {
  process.exitCode = code;
}, error => {
  console.error('The real voice check stopped with an error:', error instanceof Error ? error.message : 'unknown error');
  process.exitCode = 1;
});
