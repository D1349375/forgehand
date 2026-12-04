import { describe, expect, it, vi } from 'vitest';
import { APP_TEXT } from '../../src/i18n/app';
import {
  CAMERA_ATTEMPTS, CAMERA_RETRY_WAIT_MS, SUPERSEDED, cameraErrorName, cameraErrorText, cameraFailureLog, openCameraWithRetry, shouldRetryCamera,
} from '../../src/workspace/camera-start';
/** An error shaped like the ones getUserMedia rejects with: only the name matters to the rules. */
const named = (name: string): Error => Object.assign(new Error(`device label for ${name}`), { name });
describe('camera retry decision', () => {
  it('retries AbortError (the camera did not start in time) and NotReadableError (another program holds it)', () => {
    expect(shouldRetryCamera('AbortError', 1)).toBe(true);
    expect(shouldRetryCamera('NotReadableError', 1)).toBe(true);
  });
  it('does not retry the other errors, so they fail at once', () => {
    for (const name of ['NotAllowedError', 'SecurityError', 'NotFoundError', 'TypeError', 'OverconstrainedError', '', 'Error']) {
      expect(shouldRetryCamera(name, 1)).toBe(false);
    }
  });
  it('allows three attempts in all: the first try and two retries', () => {
    expect(CAMERA_ATTEMPTS).toBe(3);
    expect(shouldRetryCamera('AbortError', 1)).toBe(true);
    expect(shouldRetryCamera('AbortError', 2)).toBe(true);
    expect(shouldRetryCamera('AbortError', 3)).toBe(false);
  });
  it('waits about one second between attempts', () => {
    expect(CAMERA_RETRY_WAIT_MS).toBe(1000);
  });
  it('reads the error name only, never the message', () => {
    expect(cameraErrorName(named('AbortError'))).toBe('AbortError');
    expect(cameraErrorName(new Error('x'))).toBe('Error');
    expect(cameraErrorName('AbortError')).toBe('');
    expect(cameraErrorName(null)).toBe('');
    expect(cameraErrorName({ name: 42 })).toBe('');
  });
});
describe('camera error text (both languages)', () => {
  const cases: Array<[string, 'denied' | 'notFound' | 'busy' | 'timedOut' | 'failed']> = [
    ['NotAllowedError', 'denied'], ['SecurityError', 'denied'], ['NotFoundError', 'notFound'],
    ['NotReadableError', 'busy'], ['AbortError', 'timedOut'], ['TypeError', 'failed'], ['', 'failed'],
  ];
  it.each(cases)('maps %s to its message in both languages', (name, key) => {
    expect(cameraErrorText(name, 'zh-TW')).toBe(APP_TEXT['zh-TW'].camera[key]);
    expect(cameraErrorText(name, 'en')).toBe(APP_TEXT.en.camera[key]);
  });
  it('keeps the zh-TW sentences that did not change, character for character', () => {
    expect(cameraErrorText('NotAllowedError', 'zh-TW')).toBe('攝影機授權遭拒。請在瀏覽器網址列允許攝影機後，重新開啟。你仍可操作 3D 模型。');
    expect(cameraErrorText('NotFoundError', 'zh-TW')).toBe('找不到攝影機。請連接設備後重新開啟。');
    expect(cameraErrorText('NotReadableError', 'zh-TW')).toBe('攝影機可能正被其他程式使用。請關閉佔用程式後重試。');
  });
  it('the generic sentence no longer mentions localhost, in either language', () => {
    expect(cameraErrorText('TypeError', 'zh-TW')).toBe('無法開啟攝影機。請確認攝影機可用，再重新開啟。');
    expect(cameraErrorText('TypeError', 'zh-TW')).not.toMatch(/localhost/);
    expect(cameraErrorText('TypeError', 'en')).not.toMatch(/localhost/i);
  });
  it('the timeout sentence is friendly and says that pressing again usually works', () => {
    expect(cameraErrorText('AbortError', 'zh-TW')).toBe('攝影機等太久還沒醒來，再按一次通常就能打開。');
    expect(cameraErrorText('AbortError', 'en')).toBe('The camera took too long to wake up. Press the button again, and it usually opens.');
  });
  it('the console line carries the error name only, and says so for a nameless error', () => {
    expect(cameraFailureLog('AbortError')).toBe('[camera] start failed: AbortError');
    expect(cameraFailureLog('')).toBe('[camera] start failed: unknown');
    expect(cameraFailureLog('AbortError')).not.toMatch(/device label/);
  });
});
describe('openCameraWithRetry', () => {
  const stream = { id: 'stream' };
  const noWait = async () => {};
  it('returns the stream on the first success, without waiting', async () => {
    const open = vi.fn(async () => stream);
    const wait = vi.fn(noWait);
    const result = await openCameraWithRetry(open, { isCurrent: () => true, release: vi.fn(), wait });
    expect(result).toBe(stream);
    expect(open).toHaveBeenCalledTimes(1);
    expect(wait).not.toHaveBeenCalled();
  });
  it('retries a timeout, waiting before each retry, and returns the stream that works', async () => {
    const open = vi.fn().mockRejectedValueOnce(named('AbortError')).mockRejectedValueOnce(named('AbortError')).mockResolvedValueOnce(stream);
    const wait = vi.fn(noWait);
    const result = await openCameraWithRetry(open, { isCurrent: () => true, release: vi.fn(), wait });
    expect(result).toBe(stream);
    expect(open).toHaveBeenCalledTimes(3);
    expect(wait.mock.calls).toEqual([[CAMERA_RETRY_WAIT_MS], [CAMERA_RETRY_WAIT_MS]]);
  });
  it('gives up after the third failed attempt and throws that last error', async () => {
    const last = named('NotReadableError');
    const open = vi.fn().mockRejectedValueOnce(named('AbortError')).mockRejectedValueOnce(named('AbortError')).mockRejectedValueOnce(last);
    const wait = vi.fn(noWait);
    await expect(openCameraWithRetry(open, { isCurrent: () => true, release: vi.fn(), wait })).rejects.toBe(last);
    expect(open).toHaveBeenCalledTimes(CAMERA_ATTEMPTS);
    expect(wait).toHaveBeenCalledTimes(CAMERA_ATTEMPTS - 1);
  });
  it('fails at once, without a retry, for an error that retrying cannot fix', async () => {
    const denied = named('NotAllowedError');
    const open = vi.fn().mockRejectedValue(denied);
    const wait = vi.fn(noWait);
    await expect(openCameraWithRetry(open, { isCurrent: () => true, release: vi.fn(), wait })).rejects.toBe(denied);
    expect(open).toHaveBeenCalledTimes(1);
    expect(wait).not.toHaveBeenCalled();
  });
  it('stops retrying at once when the request is cancelled during the wait', async () => {
    let current = true;
    const open = vi.fn().mockRejectedValue(named('AbortError'));
    const wait = vi.fn(async () => { current = false; });
    await expect(openCameraWithRetry(open, { isCurrent: () => current, release: vi.fn(), wait })).resolves.toBe(SUPERSEDED);
    expect(open).toHaveBeenCalledTimes(1);
  });
  it('does not retry an error that arrives after the request was replaced', async () => {
    const open = vi.fn().mockRejectedValue(named('AbortError'));
    const wait = vi.fn(noWait);
    const result = await openCameraWithRetry(open, { isCurrent: () => false, release: vi.fn(), wait });
    expect(result).toBe(SUPERSEDED);
    expect(open).toHaveBeenCalledTimes(1);
    expect(wait).not.toHaveBeenCalled();
  });
  it('releases a stream that comes back after the request was replaced, and reports SUPERSEDED', async () => {
    const release = vi.fn();
    const result = await openCameraWithRetry(async () => stream, { isCurrent: () => false, release, wait: noWait });
    expect(result).toBe(SUPERSEDED);
    expect(release).toHaveBeenCalledWith(stream);
  });
});
