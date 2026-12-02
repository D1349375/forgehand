import { describe, expect, it } from 'vitest';
import { CRITTER_IDLE_MS, CRITTER_POP_MS, critterState, parseCritterIdle, type CritterInput } from '../../src/workbench/critter-state';

const input = (patch: Partial<CritterInput> = {}): CritterInput => ({
  working: false, cameraStarting: false, tone: null, fit: null, idlePop: false, ...patch,
});

describe('critterState (requirement 15 priority order)', () => {
  it('lurks when nothing is going on', () => {
    expect(critterState(input())).toBe('lurking');
  });

  it('shows working above everything else', () => {
    const everything = input({ working: true, tone: 'arrival', idlePop: true, fit: 'presses', cameraStarting: true });
    expect(critterState(everything)).toBe('working');
    expect(critterState(input({ working: true, tone: 'snap' }))).toBe('working');
  });

  it('pops for arrival and snap, above the idle startle, the fit and the camera', () => {
    expect(critterState(input({ tone: 'arrival' }))).toBe('pop');
    expect(critterState(input({ tone: 'snap' }))).toBe('pop');
    expect(critterState(input({ tone: 'arrival', fit: 'fits', cameraStarting: true }))).toBe('pop');
  });

  it('pops for the idle startle, above the fit and the camera', () => {
    expect(critterState(input({ idlePop: true }))).toBe('pop');
    expect(critterState(input({ idlePop: true, fit: 'fits', cameraStarting: true, tone: 'found' }))).toBe('pop');
  });

  it('is worried when the fit presses or is loose, above a fit that fits', () => {
    expect(critterState(input({ fit: 'presses' }))).toBe('worried');
    expect(critterState(input({ fit: 'loose' }))).toBe('worried');
    expect(critterState(input({ fit: 'presses', cameraStarting: true }))).toBe('worried');
  });

  it('is happy when the fit fits, above the camera and the found hands', () => {
    expect(critterState(input({ fit: 'fits' }))).toBe('happy');
    expect(critterState(input({ fit: 'fits', cameraStarting: true, tone: 'found' }))).toBe('happy');
  });

  it('peeks while the camera starts or the hands are found', () => {
    expect(critterState(input({ cameraStarting: true }))).toBe('peek');
    expect(critterState(input({ tone: 'found' }))).toBe('peek');
  });

  it('lets the other fit states fall through to peek or lurking', () => {
    for (const fit of ['mixed', 'cannot-pass', 'open', 'no-ring']) {
      expect(critterState(input({ fit }))).toBe('lurking');
      expect(critterState(input({ fit, cameraStarting: true }))).toBe('peek');
    }
  });

  it('lets each rule win over the rules below it, with all of them set', () => {
    expect(critterState(input({ working: true, tone: 'snap', idlePop: true, fit: 'loose', cameraStarting: true }))).toBe('working');
    expect(critterState(input({ tone: 'snap', idlePop: true, fit: 'loose', cameraStarting: true }))).toBe('pop');
    expect(critterState(input({ idlePop: true, fit: 'loose', cameraStarting: true }))).toBe('pop');
    expect(critterState(input({ fit: 'loose', cameraStarting: true }))).toBe('worried');
    expect(critterState(input({ fit: 'fits', cameraStarting: true, tone: 'found' }))).toBe('happy');
    expect(critterState(input({ cameraStarting: true, tone: 'found' }))).toBe('peek');
  });
});

describe('parseCritterIdle (?critter-idle=<ms>)', () => {
  it('uses CRITTER_IDLE_MS without the parameter', () => {
    expect(parseCritterIdle('')).toBe(CRITTER_IDLE_MS);
    expect(parseCritterIdle('?hands=debug')).toBe(CRITTER_IDLE_MS);
    expect(CRITTER_IDLE_MS).toBe(20000);
  });

  it('reads a value between 1000 and 60000 ms, with or without the leading question mark', () => {
    expect(parseCritterIdle('?critter-idle=1500')).toBe(1500);
    expect(parseCritterIdle('critter-idle=3000&x=1')).toBe(3000);
    expect(parseCritterIdle('?critter-idle=1000')).toBe(1000);
    expect(parseCritterIdle('?critter-idle=60000')).toBe(60000);
  });

  it('rounds a fraction', () => {
    expect(parseCritterIdle('?critter-idle=1500.4')).toBe(1500);
  });

  it('falls back to the default for a value outside the range, a non-number or an empty value', () => {
    expect(parseCritterIdle('?critter-idle=999')).toBe(CRITTER_IDLE_MS);
    expect(parseCritterIdle('?critter-idle=60001')).toBe(CRITTER_IDLE_MS);
    expect(parseCritterIdle('?critter-idle=soon')).toBe(CRITTER_IDLE_MS);
    expect(parseCritterIdle('?critter-idle=')).toBe(CRITTER_IDLE_MS);
  });

  it('keeps the pop length at 900 ms', () => {
    expect(CRITTER_POP_MS).toBe(900);
  });
});
