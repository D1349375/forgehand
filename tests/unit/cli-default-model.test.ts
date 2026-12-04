import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../server/app';
import { createModelHost } from '../../server/model-host';
/** A CLI path that does not exist: the provider reports "not installed" without starting anything. */
const missingCli = () => join(tmpdir(), `forgehand-missing-${randomUUID()}.exe`);
describe('cli-default model marker (english-ui R27)', () => {
  it('a Codex CLI without a configured model reports the language-neutral marker, not the Chinese text', async () => {
    const provider = await createModelHost({ MODEL_PROVIDER: 'codex', CODEX_TRANSPORT: 'exec', CODEX_CLI_PATH: missingCli() });
    expect(provider.model).toBe('cli-default');
  });
  it('the status route sends the marker', async () => {
    const provider = await createModelHost({ MODEL_PROVIDER: 'codex', CODEX_TRANSPORT: 'exec', CODEX_CLI_PATH: missingCli() });
    const response = await request(createApp({ provider })).get('/api/status');
    expect(response.body.model).toBe('cli-default');
  });
  it('a configured model name is sent as it is', async () => {
    const provider = await createModelHost({ MODEL_PROVIDER: 'codex', CODEX_TRANSPORT: 'exec', CODEX_CLI_PATH: missingCli(), CODEX_MODEL: 'gpt-test-model' });
    expect(provider.model).toBe('gpt-test-model');
  });
});
