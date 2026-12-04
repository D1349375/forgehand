import { createCodexAppServerProvider } from './app-server';
import { createClaudeCodeProvider } from './claude';
import { createCodexProvider } from './codex';
import { createOpenAIProvider, GenerationError, type ModelProvider } from './provider';
import { CLI_DEFAULT_MODEL } from './i18n/errors';

/** Server-only selection. All implementations share the same design contract. Startup errors are English (english-ui R26). */
export async function createModelHost(env: NodeJS.ProcessEnv = process.env): Promise<ModelProvider> {
  const name = env.MODEL_PROVIDER?.trim() || 'codex';
  if (name !== 'codex' && name !== 'claude' && name !== 'openai') throw new Error('MODEL_PROVIDER must be codex, claude or openai');
  const timeoutMs = Number(env.MODEL_TIMEOUT_MS || 180_000);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 300_000) throw new Error('MODEL_TIMEOUT_MS must be an integer from 1000 to 300000');
  if (name === 'openai') return createOpenAIProvider({ apiKey: env.OPENAI_API_KEY, model: env.OPENAI_MODEL, timeoutMs });
  if (name === 'claude') return createClaudeCodeProvider({ executable: env.CLAUDE_CLI_PATH, model: env.CLAUDE_MODEL, timeoutMs });
  const transport = env.CODEX_TRANSPORT?.trim() || 'app-server';
  if (transport !== 'app-server' && transport !== 'exec') throw new Error('CODEX_TRANSPORT must be app-server or exec');
  const options = { executable: env.CODEX_CLI_PATH, model: env.CODEX_MODEL, timeoutMs };
  if (transport === 'exec') return Object.assign(await createCodexProvider(options), { transport: 'exec' as const });
  try { return await createCodexAppServerProvider(options); }
  catch (error) {
    // The local UI/demo remains available; real generation is never replaced.
    const safe = error instanceof GenerationError ? error : new GenerationError('APP_SERVER_FAILED', { key: 'APP_SERVER_NOT_READY' }, 503);
    // The model label stays the zh-TW value until english-ui Task 4 maps the marker (R27).
    return { name: 'codex', transport: 'app-server', configured: false,
      model: env.CODEX_MODEL?.trim() || CLI_DEFAULT_MODEL['zh-TW'], statusText: safe.text ?? { key: 'APP_SERVER_NOT_READY' },
      async generate() { throw safe; } };
  }
}
