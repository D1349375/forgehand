import { describe, expect, it } from 'vitest';
import { REQUEST_MAX_CHARS, SETTLE_MAX_MS, SETTLE_MS } from '../../shared/voice';
import { RequestDetector, tailChars, type DetectedRequest } from '../../src/voice/request-detector';
import type { Timers } from '../../src/voice/transport';
/** A fake clock: callbacks run only when the test advances time. */
class FakeTimers implements Timers {
  private time = 0;
  private seq = 0;
  private readonly jobs = new Map<number, { at: number; callback: () => void }>();
  now(): number {
    return this.time;
  }
  setTimeout(callback: () => void, ms: number): unknown {
    this.seq += 1;
    this.jobs.set(this.seq, { at: this.time + ms, callback });
    return this.seq;
  }
  clearTimeout(handle: unknown): void {
    this.jobs.delete(handle as number);
  }
  get pending(): number {
    return this.jobs.size;
  }
  advance(ms: number): void {
    const end = this.time + ms;
    for (;;) {
      let next: { id: number; at: number } | null = null;
      for (const [id, job] of this.jobs) {
        if (job.at <= end && (next === null || job.at < next.at || (job.at === next.at && id < next.id))) {
          next = { id, at: job.at };
        }
      }
      if (next === null) break;
      const job = this.jobs.get(next.id)!;
      this.jobs.delete(next.id);
      this.time = next.at;
      job.callback();
    }
    this.time = end;
  }
}
function setup(maxChars = REQUEST_MAX_CHARS) {
  const timers = new FakeTimers();
  const requests: DetectedRequest[] = [];
  const detector = new RequestDetector({
    timers,
    settleMs: SETTLE_MS,
    settleMaxMs: SETTLE_MAX_MS,
    maxChars,
    onRequest: request => requests.push(request),
  });
  return { timers, requests, detector };
}
describe('request detector', () => {
  it('closes after the quiet time once a delegation has arrived', () => {
    const { timers, requests, detector } = setup();
    detector.addText('make a wristband with a battery');
    detector.delegation('item_1');
    timers.advance(SETTLE_MS - 1);
    expect(requests).toHaveLength(0);
    timers.advance(1);
    expect(requests).toEqual([{ delegationIds: ['item_1'], text: 'make a wristband with a battery' }]);
  });
  it('does not close on text alone, without a delegation', () => {
    const { timers, requests, detector } = setup();
    detector.addText('just chatting about the weather');
    timers.advance(SETTLE_MAX_MS * 2);
    expect(requests).toHaveLength(0);
  });
  it('restarts the quiet wait with every new fragment', () => {
    const { timers, requests, detector } = setup();
    detector.delegation('item_1');
    timers.advance(SETTLE_MS - 100);
    detector.addText('and a vibration motor');
    timers.advance(SETTLE_MS - 100);
    expect(requests).toHaveLength(0);
    timers.advance(100);
    expect(requests[0]!.text).toBe('and a vibration motor');
  });
  it('never waits longer than 2.5 s after the delegation event, even while the user keeps talking', () => {
    const { timers, requests, detector } = setup();
    detector.delegation('item_1');
    // A fragment every 400 ms would keep the quiet wait going forever without the 2.5 s limit.
    for (let elapsed = 0; elapsed < SETTLE_MAX_MS; elapsed += 400) {
      timers.advance(400);
      detector.addText(' more');
    }
    expect(requests).toHaveLength(1);
    expect(requests[0]!.delegationIds).toEqual(['item_1']);
    expect(timers.pending).toBe(0);
  });
  it('hands over each request once, and the next request starts with the text after it', () => {
    const { timers, requests, detector } = setup();
    detector.addText('first');
    detector.delegation('item_1');
    timers.advance(SETTLE_MS);
    detector.addText('second');
    detector.delegation('item_2');
    timers.advance(SETTLE_MS);
    expect(requests.map(request => request.text)).toEqual(['first', 'second']);
  });
  it('gives an empty text when nothing was heard after the delegation, so the controller can say so', () => {
    const { timers, requests, detector } = setup();
    detector.delegation('item_1');
    timers.advance(SETTLE_MS);
    expect(requests).toEqual([{ delegationIds: ['item_1'], text: '' }]);
  });
  it('ignores a repeated delegation id', () => {
    const { timers, requests, detector } = setup();
    detector.addText('make it');
    detector.delegation('item_1');
    timers.advance(SETTLE_MS);
    detector.addText('explode it');
    detector.delegation('item_1');
    timers.advance(SETTLE_MAX_MS * 2);
    expect(requests.map(request => request.delegationIds)).toEqual([['item_1']]);
    expect(requests[0]!.text).toBe('make it');
  });
  it('merges two delegations that arrive before the request closes, and both ids get the answer', () => {
    const { timers, requests, detector } = setup();
    detector.addText('make a band and then');
    detector.delegation('item_1');
    timers.advance(200);
    detector.delegation('item_2');
    timers.advance(SETTLE_MS);
    expect(requests).toEqual([{ delegationIds: ['item_1', 'item_2'], text: 'make a band and then' }]);
  });
  it('trims the text before it is handed over', () => {
    const { timers, requests, detector } = setup();
    detector.addText('   make it   ');
    detector.delegation('item_1');
    timers.advance(SETTLE_MS);
    expect(requests[0]!.text).toBe('make it');
  });
  it('keeps the last 4000 characters of a long request', () => {
    const { timers, requests, detector } = setup();
    detector.addText('x'.repeat(REQUEST_MAX_CHARS) + 'END');
    detector.delegation('item_1');
    timers.advance(SETTLE_MS);
    const text = requests[0]!.text;
    expect(text.length).toBe(REQUEST_MAX_CHARS);
    expect(text.endsWith('END')).toBe(true);
    expect(text.startsWith('x')).toBe(true);
  });
  it('keeps only the tail of the buffer while text arrives, so memory stays bounded', () => {
    const { timers, requests, detector } = setup(10);
    detector.addText('0123456789ABCDEF');
    detector.addText('ghij');
    detector.delegation('item_1');
    timers.advance(SETTLE_MS);
    expect(requests[0]!.text).toBe('ABCDEFghij');
  });
  it('tailChars counts characters, so Chinese and emoji are never split', () => {
    expect(tailChars('電池電路板馬達', 3)).toBe('板馬達');
    expect(tailChars('a\u{1F600}b', 2)).toBe('\u{1F600}b');
    expect(tailChars('ab', 5)).toBe('ab');
  });
  it('reset drops the waiting request, the buffer and every timer', () => {
    const { timers, requests, detector } = setup();
    detector.addText('half a request');
    detector.delegation('item_1');
    detector.reset();
    expect(timers.pending).toBe(0);
    timers.advance(SETTLE_MAX_MS * 2);
    expect(requests).toHaveLength(0);
  });
});
