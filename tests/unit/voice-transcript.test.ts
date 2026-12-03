import { describe, expect, it } from 'vitest';
import { LINE_GAP_MS, MAX_LINES } from '../../shared/voice';
import {
  EMPTY_TRANSCRIPT, appendDelta, type TranscriptDelta, type TranscriptState,
} from '../../src/voice/transcript';
const user = (text: string, startMs: number | null = 0, endMs: number | null = 200): TranscriptDelta =>
  ({ side: 'user', text, startMs, endMs });
const assistant = (text: string, startMs: number | null = 0, endMs: number | null = 200): TranscriptDelta =>
  ({ side: 'assistant', text, startMs, endMs });
const run = (deltas: TranscriptDelta[], from: TranscriptState = EMPTY_TRANSCRIPT): TranscriptState =>
  deltas.reduce(appendDelta, from);
describe('transcript joining', () => {
  it('joins consecutive deltas of one speaker into one line, exactly as received', () => {
    const state = run([user('What is', 1000, 1200), user(' the battery', 1200, 1500), user(' life')]);
    expect(state.lines).toHaveLength(1);
    expect(state.lines[0]).toMatchObject({ side: 'user', text: 'What is the battery life', startMs: 1000, endMs: 200 });
  });
  it('keeps repeated words and spaces the service sent', () => {
    const state = run([user('the the '), user('  end')]);
    expect(state.lines[0]!.text).toBe('the the   end');
  });
  it('starts a new line when the speaker changes', () => {
    const state = run([user('make a band'), assistant('Sure'), user('now explode it')]);
    expect(state.lines.map(line => [line.side, line.text])).toEqual([
      ['user', 'make a band'],
      ['assistant', 'Sure'],
      ['user', 'now explode it'],
    ]);
  });
  it('starts a new line after a gap of more than 1.5 s, and joins at exactly 1.5 s', () => {
    const joined = run([user('one', 0, 1000), user(' two', 1000 + LINE_GAP_MS, 2000)]);
    expect(joined.lines).toHaveLength(1);
    const split = run([user('one', 0, 1000), user(' two', 1000 + LINE_GAP_MS + 1, 3000)]);
    expect(split.lines.map(line => line.text)).toEqual(['one', ' two']);
  });
  it('joins when a time is unknown rather than inventing a gap', () => {
    const state = run([user('one', null, null), user(' two', null, null)]);
    expect(state.lines).toHaveLength(1);
  });
  it('joins Traditional Chinese text without adding spaces', () => {
    const state = run([user('做一個'), user('手環，含電池'), user('、電路板')]);
    expect(state.lines).toHaveLength(1);
    expect(state.lines[0]!.text).toBe('做一個手環，含電池、電路板');
  });
  it('the demo sentence stays one line in its own words', () => {
    const state = run([
      user('a smart bracelet', 0, 600),
      user(' with a battery,', 600, 1100),
      user(' a PCB and a haptic motor', 1100, 2000),
    ]);
    expect(state.lines).toHaveLength(1);
    expect(state.lines[0]!.text).toBe('a smart bracelet with a battery, a PCB and a haptic motor');
  });
  it('an empty delta changes nothing and returns the same state', () => {
    const before = run([user('hello')]);
    expect(appendDelta(before, user(''))).toBe(before);
  });
  it('does not change the earlier state or its lines', () => {
    const before = run([user('one')]);
    const snapshot = JSON.stringify(before);
    const after = appendDelta(before, user(' two'));
    expect(JSON.stringify(before)).toBe(snapshot);
    expect(after.lines[0]).not.toBe(before.lines[0]);
    expect(after.lines).not.toBe(before.lines);
  });
  it('gives every new line a fresh id, and ids keep growing after old lines drop out', () => {
    let state = EMPTY_TRANSCRIPT;
    for (let index = 0; index < MAX_LINES + 5; index++) {
      state = appendDelta(state, assistant(`line ${index}`, index * 10_000, index * 10_000 + 100));
    }
    expect(state.lines).toHaveLength(MAX_LINES);
    expect(state.lines[0]!.text).toBe('line 5');
    const ids = state.lines.map(line => line.id);
    expect(new Set(ids).size).toBe(MAX_LINES);
    expect(state.nextId).toBe(MAX_LINES + 6);
  });
  it('keeps at most the last 40 lines', () => {
    let state = EMPTY_TRANSCRIPT;
    for (let index = 0; index < 60; index++) {
      state = appendDelta(state, user(`n${index}`, index * 10_000, index * 10_000));
    }
    expect(state.lines).toHaveLength(MAX_LINES);
    expect(state.lines.at(-1)!.text).toBe('n59');
  });
});
