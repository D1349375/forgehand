import { describe, expect, it } from 'vitest';
import { COMMENTARY_MAX_TOKENS } from '../../shared/voice';
import {
  cancelledCommentary, clipToTokens, emptyCommentary, errorCommentary, estimateTokens, languageNote,
  replacedCommentary, resultCommentary,
} from '../../src/voice/commentary';
describe('commentary wrappers', () => {
  it('wraps a finished reply in an English line with the reply after it', () => {
    expect(resultCommentary('Wristband built: 3 parts.')).toBe(
      "Result of the user's request: Wristband built: 3 parts.",
    );
  });
  it('keeps a Traditional Chinese reply as it is, after the English wrapper', () => {
    expect(resultCommentary('已產生「手環」，共 3 個零件。')).toBe(
      "Result of the user's request: 已產生「手環」，共 3 個零件。",
    );
  });
  it('flattens line breaks so the commentary is one plain line', () => {
    expect(resultCommentary('First line.\n\nSecond   line.')).toBe(
      "Result of the user's request: First line. Second line.",
    );
  });
  it('never speaks raw JSON: a JSON-like reply gives the generic line', () => {
    const text = resultCommentary('{"parts":[{"name":"case"}]}');
    expect(text).not.toContain('{');
    expect(text).toContain('Tell the user it is done');
    expect(resultCommentary('[1, 2, 3]')).not.toContain('[');
  });
  it('an empty reply gives the generic line', () => {
    expect(resultCommentary('   ')).toContain('Tell the user it is done');
  });
  it('a failed run says the request could not be completed, with the sanitized message', () => {
    expect(errorCommentary('the agent stopped early')).toBe(
      'The request could not be completed. Tell the user: the agent stopped early',
    );
  });
  it('an empty error message still gives a sentence the model can read', () => {
    expect(errorCommentary('  ')).toContain('Tell the user: the workbench could not run the request');
  });
  it('the fixed lines are English and say what the model should do', () => {
    expect(replacedCommentary()).toMatch(/replaced by a newer one/);
    expect(cancelledCommentary()).toMatch(/cancelled/);
    expect(emptyCommentary()).toMatch(/Ask the user to repeat/);
  });
  it('a language note names the new language in English', () => {
    expect(languageNote('en')).toContain('English');
    expect(languageNote('zh-TW')).toContain('Traditional Chinese');
  });
});
describe('token estimate and clipping', () => {
  it('counts ASCII characters at 0.25 and other characters at 1.5', () => {
    expect(estimateTokens('abcd')).toBe(1);
    expect(estimateTokens('電池')).toBe(3);
    expect(estimateTokens('a電')).toBe(1.75);
  });
  it('returns text that fits unchanged', () => {
    expect(clipToTokens('Short reply.')).toBe('Short reply.');
  });
  it('cuts a long reply at the last sentence end that fits', () => {
    const sentence = 'The wristband has a battery and a board. ';
    const long = sentence.repeat(40);
    const clipped = clipToTokens(long, 100);
    expect(estimateTokens(clipped)).toBeLessThanOrEqual(100);
    expect(clipped.endsWith('board.')).toBe(true);
  });
  it('cuts after a Chinese full stop too', () => {
    const clipped = clipToTokens('電池已裝好。電路板已接上。馬達還沒裝。'.repeat(20), 60);
    expect(clipped.endsWith('。')).toBe(true);
    expect(estimateTokens(clipped)).toBeLessThanOrEqual(60);
  });
  it('hard cuts when there is no sentence end', () => {
    const clipped = clipToTokens('word '.repeat(200), 50);
    expect(estimateTokens(clipped)).toBeLessThanOrEqual(50);
    expect(clipped.endsWith('word')).toBe(true);
  });
  it('a long reply stays inside the commentary limit', () => {
    const text = resultCommentary('Done. '.repeat(500));
    expect(estimateTokens(text)).toBeLessThanOrEqual(COMMENTARY_MAX_TOKENS);
  });
});
