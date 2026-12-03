import { describe, expect, it } from 'vitest';
import { basicAuthAllows, createDailyCounter, DEFAULT_HOSTING, HostingConfigError, isLoopbackHost, parseHostingEnv } from '../../server/hosting';
/*
 * Hosting settings (deploy spec, R1 to R10). These tests read and validate environment values only. They
 * start no server and call no service. The password values below are placeholders that only these tests use.
 */
const parse = (env: Record<string, string | undefined>) => parseHostingEnv(env);
const startupErrorOf = (env: Record<string, string | undefined>): string => {
  try {
    parse(env);
  } catch (error) {
    expect(error).toBeInstanceOf(HostingConfigError);
    return (error as Error).message;
  }
  throw new Error('expected parseHostingEnv to throw');
};
describe('parseHostingEnv defaults (deploy R12)', () => {
  it('gives loopback, no origins, no password and no limits when nothing is set', () => {
    const options = parse({});
    expect(options).toEqual({ host: '127.0.0.1', allowedOrigins: [] });
    expect(options.site).toBeUndefined();
    expect(options.dailyModelLimit).toBeUndefined();
    expect(options.dailyVoiceLimit).toBeUndefined();
    expect(parse({})).toEqual(DEFAULT_HOSTING);
  });
  it('treats empty values as unset (D3)', () => {
    expect(parse({ HOST: '', ALLOWED_ORIGINS: '', SITE_USER: '', SITE_PASSWORD: '', DAILY_MODEL_LIMIT: '', DAILY_VOICE_LIMIT: '' }))
      .toEqual({ host: '127.0.0.1', allowedOrigins: [] });
  });
});
describe('HOST (deploy R1)', () => {
  it.each(['127.0.0.1', '::1', 'localhost', '0.0.0.0', '::'])('accepts %s', host => {
    expect(parse({ HOST: host }).host).toBe(host);
  });
  it('trims the value', () => {
    expect(parse({ HOST: '  0.0.0.0  ' }).host).toBe('0.0.0.0');
  });
  it.each(['192.168.1.5', '10.0.0.1', 'example.com', '0.0.0.0.0'])('stops at start for %s', host => {
    expect(startupErrorOf({ HOST: host })).toContain('HOST');
  });
});
describe('ALLOWED_ORIGINS (deploy R2)', () => {
  it('reads a comma-separated list, trims entries and skips empty ones', () => {
    const options = parse({ ALLOWED_ORIGINS: ' https://forgehand-abcd.onrender.com , http://localhost:3000,, ' });
    expect(options.allowedOrigins).toEqual(['https://forgehand-abcd.onrender.com', 'http://localhost:3000']);
  });
  it('removes duplicate entries', () => {
    expect(parse({ ALLOWED_ORIGINS: 'https://a.example,https://a.example' }).allowedOrigins).toEqual(['https://a.example']);
  });
  it.each([
    'https://a.example/',
    'https://a.example/path',
    'https://a.example?x=1',
    'https://a.example#top',
    'ftp://a.example',
    'a.example',
    'https://A.example',
    'https://user:pw@a.example',
  ])('stops at start for %s', entry => {
    const message = startupErrorOf({ ALLOWED_ORIGINS: entry });
    expect(message).toContain('ALLOWED_ORIGINS');
    expect(message).not.toContain(entry);
  });
});
describe('site password (deploy R4)', () => {
  it('reads both values when both are set', () => {
    expect(parse({ SITE_USER: 'judge', SITE_PASSWORD: 'pw-PLACEHOLDER' }).site).toEqual({ user: 'judge', password: 'pw-PLACEHOLDER' });
  });
  it('keeps the password as typed, with spaces', () => {
    expect(parse({ SITE_USER: 'judge', SITE_PASSWORD: ' pw ' }).site?.password).toBe(' pw ');
  });
  it('stops at start when only one of the two is set', () => {
    expect(startupErrorOf({ SITE_USER: 'judge' })).toContain('SITE_USER and SITE_PASSWORD');
    expect(startupErrorOf({ SITE_PASSWORD: 'pw-PLACEHOLDER' })).toContain('SITE_USER and SITE_PASSWORD');
    expect(startupErrorOf({ SITE_USER: '', SITE_PASSWORD: 'pw-PLACEHOLDER' })).toContain('SITE_USER and SITE_PASSWORD');
  });
  it('accepts 200 characters and stops at 201', () => {
    expect(parse({ SITE_USER: 'u'.repeat(200), SITE_PASSWORD: 'p' }).site?.user).toHaveLength(200);
    expect(startupErrorOf({ SITE_USER: 'u'.repeat(201), SITE_PASSWORD: 'p' })).toContain('SITE_USER');
    expect(startupErrorOf({ SITE_USER: 'u', SITE_PASSWORD: 'p'.repeat(201) })).toContain('SITE_PASSWORD');
  });
  it('never puts the password in a startup message', () => {
    const secret = 'SECRET-VALUE-PLACEHOLDER-1234567890';
    expect(startupErrorOf({ SITE_USER: 'judge', SITE_PASSWORD: secret, DAILY_MODEL_LIMIT: 'abc' })).not.toContain(secret);
    expect(startupErrorOf({ SITE_USER: 'judge', SITE_PASSWORD: 'x'.repeat(201) })).not.toContain('xxxxx');
  });
});
describe('daily limits (deploy R7, R8, R10)', () => {
  it('reads positive whole numbers', () => {
    expect(parse({ DAILY_MODEL_LIMIT: '5', DAILY_VOICE_LIMIT: ' 20 ' })).toMatchObject({ dailyModelLimit: 5, dailyVoiceLimit: 20 });
  });
  it.each(['0', '-1', '1.5', 'abc', '1e3', '12x'])('stops at start for DAILY_MODEL_LIMIT=%s', value => {
    expect(startupErrorOf({ DAILY_MODEL_LIMIT: value })).toContain('DAILY_MODEL_LIMIT');
  });
  it('stops at start for a bad DAILY_VOICE_LIMIT', () => {
    expect(startupErrorOf({ DAILY_VOICE_LIMIT: '0' })).toContain('DAILY_VOICE_LIMIT');
  });
});
describe('isLoopbackHost', () => {
  it('is true for the three loopback names and false for the public addresses', () => {
    expect(['127.0.0.1', '::1', 'localhost'].every(isLoopbackHost)).toBe(true);
    expect(isLoopbackHost('0.0.0.0')).toBe(false);
    expect(isLoopbackHost('::')).toBe(false);
  });
});
describe('basicAuthAllows (deploy R4)', () => {
  const site = { user: 'judge', password: 'pw-PLACEHOLDER' };
  const header = (text: string) => `Basic ${Buffer.from(text, 'utf8').toString('base64')}`;
  it('accepts the right user name and password', () => {
    expect(basicAuthAllows(header('judge:pw-PLACEHOLDER'), site)).toBe(true);
  });
  it('accepts the scheme in any letter case', () => {
    expect(basicAuthAllows(`basic ${Buffer.from('judge:pw-PLACEHOLDER').toString('base64')}`, site)).toBe(true);
  });
  it('rejects a wrong password, a wrong user name and a partly right pair', () => {
    expect(basicAuthAllows(header('judge:wrong'), site)).toBe(false);
    expect(basicAuthAllows(header('someone:pw-PLACEHOLDER'), site)).toBe(false);
    expect(basicAuthAllows(header('judge:pw-PLACEHOLDER-more'), site)).toBe(false);
  });
  it('lets the password contain a colon, because the user name ends at the first colon', () => {
    const colon = { user: 'judge', password: 'a:b' };
    expect(basicAuthAllows(header('judge:a:b'), colon)).toBe(true);
    expect(basicAuthAllows(header('judge:a'), colon)).toBe(false);
  });
  it('rejects a missing header, another scheme, text without a colon and bad base64', () => {
    expect(basicAuthAllows(undefined, site)).toBe(false);
    expect(basicAuthAllows(`Bearer ${Buffer.from('judge:pw-PLACEHOLDER').toString('base64')}`, site)).toBe(false);
    expect(basicAuthAllows(header('judgepw-PLACEHOLDER'), site)).toBe(false);
    expect(basicAuthAllows('Basic !!!not-base64!!!', site)).toBe(false);
  });
});
describe('createDailyCounter (deploy R7, R10)', () => {
  it('allows the limit per UTC day and resets at the next day', () => {
    let now = new Date('2026-12-03T23:30:00Z');
    const counter = createDailyCounter(2, () => now);
    expect([counter.take(), counter.take(), counter.take()]).toEqual([true, true, false]);
    now = new Date('2026-12-04T00:10:00Z');
    expect([counter.take(), counter.take(), counter.take()]).toEqual([true, true, false]);
  });
});
