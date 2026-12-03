import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
/**
 * Boundaries of the voice code (design section 11). Files under src/ never name the key variable, the OpenAI endpoint or an
 * Authorization header: the key stays on the server. src/voice and src/hands do not import each other.
 */
const ROOT = path.resolve(__dirname, '..', '..');
function filesUnder(folder: string): string[] {
  return readdirSync(folder).flatMap(name => {
    const full = path.join(folder, name);
    if (statSync(full).isDirectory()) return filesUnder(full);
    return /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}
const read = (file: string): string => readFileSync(file, 'utf8');
describe('src/ never sees the key or the OpenAI endpoint', () => {
  const srcFiles = filesUnder(path.join(ROOT, 'src'));

  it('scans a real set of files', () => {
    expect(srcFiles.some(file => file.includes(`${path.sep}voice${path.sep}`))).toBe(true);
  });

  for (const needle of ['OPENAI_API_KEY', 'api.openai.com', 'Authorization']) {
    it(`does not mention ${needle}`, () => {
      const hits = srcFiles.filter(file => read(file).includes(needle)).map(file => path.relative(ROOT, file));
      expect(hits).toEqual([]);
    });
  }
});
describe('src/voice and src/hands stay apart', () => {
  const importsOf = (file: string): string[] => [...read(file).matchAll(/from\s+['"]([^'"]+)['"]/g)].map(match => match[1]!);

  it('src/voice does not import src/hands', () => {
    const voiceFiles = filesUnder(path.join(ROOT, 'src', 'voice'));
    const hits = voiceFiles.flatMap(file => importsOf(file).filter(spec => spec.includes('hands')).map(spec => `${path.relative(ROOT, file)} -> ${spec}`));
    expect(hits).toEqual([]);
  });

  it('src/hands does not import src/voice', () => {
    const handFiles = filesUnder(path.join(ROOT, 'src', 'hands'));
    const hits = handFiles.flatMap(file => importsOf(file).filter(spec => spec.includes('voice')).map(spec => `${path.relative(ROOT, file)} -> ${spec}`));
    expect(hits).toEqual([]);
  });
});
