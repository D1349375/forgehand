import { describe, expect, it } from 'vitest';
import { hasCjk } from '../../shared/i18n/format';
import { PRICE_ACTIVE_PER_MIN } from '../../shared/voice';
import { VOICE_TEXT } from '../../src/i18n/voice-text';
import { NOTICE_PRICE, formatElapsed } from '../../src/voice/VoicePanel';
import type { VoiceMessageCode } from '../../src/voice/state';
/**
 * The voice string table (requirement 47, design section 7). The compile-time checks come from defineText; these tests
 * check what the types cannot: both languages carry the same keys, the price comes from the constant, every message code
 * has a sentence, the English side has no Chinese, and the control names avoid the words other tests select without `exact`.
 */
const en = VOICE_TEXT.en;
const zh = VOICE_TEXT['zh-TW'];
/** Every key path of a nested table, as dotted names. Functions count as leaves. */
function keyPaths(table: object, prefix = ''): string[] {
  return Object.entries(table).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === 'object' && value !== null ? keyPaths(value, path) : [path];
  });
}
/** Every string that the English side shows, with the functions called on sample values. */
function englishStrings(): string[] {
  const sample = { price: '0.05', time: '00:00', seconds: 1, minutes: 2, name: 'x' };
  const out: string[] = [];
  const walk = (value: unknown): void => {
    if (typeof value === 'string') out.push(value);
    else if (typeof value === 'function') out.push(String((value as (p: typeof sample) => string)(sample)));
    else if (value && typeof value === 'object') Object.values(value).forEach(walk);
  };
  walk(en);
  return out;
}
describe('VOICE_TEXT', () => {
  it('has the same keys in zh-TW and English', () => {
    expect(keyPaths(en).sort()).toEqual(keyPaths(zh).sort());
  });

  it('has a sentence for every message code', () => {
    const codes: Record<VoiceMessageCode, true> = {
      not_configured: true, no_access: true, limit: true, busy: true, mic_denied: true, mic_missing: true,
      unsupported: true, connect_timeout: true, unavailable: true, connection_lost: true, service_error: true, daily_limit: true,
      stopped_idle: true, stopped_cap: true, run_cancelled: true,
    };
    expect(Object.keys(zh.messages).sort()).toEqual(Object.keys(codes).sort());
    expect(Object.keys(en.messages).sort()).toEqual(Object.keys(codes).sort());
  });

  it('writes the price from the constant, not as a fixed string', () => {
    expect(NOTICE_PRICE).toBe(PRICE_ACTIVE_PER_MIN.toFixed(2));
    expect(zh.notice.body({ price: '9.99' })).toContain('9.99');
    expect(en.notice.body({ price: '9.99' })).toContain('9.99');
    expect(en.notice.body({ price: NOTICE_PRICE })).toContain(`$${NOTICE_PRICE}`);
  });

  it('keeps Chinese out of the English side', () => {
    for (const text of englishStrings()) expect(hasCjk(text)).toBe(false);
  });

  it('keeps Chinese on the zh-TW side, where the notice explains that Chinese voice is experimental', () => {
    expect(zh.notice.body({ price: NOTICE_PRICE })).toContain('實驗性');
    expect(en.notice.body({ price: NOTICE_PRICE })).toContain('Chinese voice is experimental');
  });

  it('keeps the control names clear of the words other tests select by partial name', () => {
    const forbidden = ['取消', '復原', '重做', '刪除零件', '刪除物件', '載入示範模型', '生成 3D 草案', '關閉匯出', '匯出套件'];
    const names = [zh.toggleStart, zh.toggleStop, zh.mute, zh.notice.agree, zh.notice.decline];
    for (const name of names) {
      for (const word of forbidden) expect(name).not.toContain(word);
    }
  });
});
describe('formatElapsed', () => {
  it('formats seconds as m:ss', () => {
    expect(formatElapsed(0)).toBe('00:00');
    expect(formatElapsed(65)).toBe('01:05');
    expect(formatElapsed(600)).toBe('10:00');
  });
});
