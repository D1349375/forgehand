import { describe, expect, it } from 'vitest';
import { DOCK_ORDER, initialPanels, panelStep, panelTriggers, type PanelContext, type PanelId, type PanelState } from '../../src/workbench/panels';

const context = (patch: Partial<PanelContext> = {}): PanelContext => ({
  objectCount: 1, selectionCount: 0, jointIds: [], openJointId: null, mouseJoin: false, attention: false,
  handDebug: false, agentRunning: false, agentAnswer: null, tryOn: false, focus: false, voiceLive: false, ...patch,
});
const state = (...open: PanelId[]): PanelState => ({ open: new Set(open), agentExpanded: false });
const opens = (prev: Partial<PanelContext>, next: Partial<PanelContext>) => panelTriggers(context(prev), context(next));

describe('initialPanels', () => {
  it('opens 生成與修改 for an empty workspace and nothing else', () => {
    expect(initialPanels(context({ objectCount: 0 }))).toEqual({ open: new Set(['create']), agentExpanded: false });
  });

  it('opens nothing for a workspace that has objects', () => {
    expect(initialPanels(context({ objectCount: 2 })).open.size).toBe(0);
  });

  it('opens the hand debug panel and the fit panel when they apply at load', () => {
    expect([...initialPanels(context({ handDebug: true, tryOn: true })).open].sort()).toEqual(['fit', 'hand-debug']);
  });
});

describe('panelTriggers, row by row (requirement 13)', () => {
  it('生成與修改 opens when the workspace becomes empty, not while it stays empty', () => {
    expect(opens({ objectCount: 1 }, { objectCount: 0 }).open).toContain('create');
    expect(opens({ objectCount: 0 }, { objectCount: 0 }).open).not.toContain('create');
    expect(opens({ objectCount: 0 }, { objectCount: 1 }).open).not.toContain('create');
  });

  it('生成與修改 opens when a request ends with something to answer, on the edge only', () => {
    expect(opens({ attention: false }, { attention: true }).open).toContain('create');
    expect(opens({ attention: true }, { attention: true }).open).not.toContain('create');
    expect(opens({ attention: true }, { attention: false }).open).not.toContain('create');
    expect(opens({ attention: true }, { attention: false }).close).not.toContain('create');
  });

  it('零件 opens when the selection goes from empty to non-empty, and closes when it becomes empty', () => {
    expect(opens({ selectionCount: 0 }, { selectionCount: 1 }).open).toContain('part');
    expect(opens({ selectionCount: 1 }, { selectionCount: 2 }).open).not.toContain('part');
    expect(opens({ selectionCount: 2 }, { selectionCount: 0 }).close).toContain('part');
    expect(opens({ selectionCount: 0 }, { selectionCount: 0 }).close).not.toContain('part');
  });

  it('物件 opens when the object count goes from 0 or 1 to 2 or more, and closes when the workspace is empty', () => {
    expect(opens({ objectCount: 1 }, { objectCount: 2 }).open).toContain('objects');
    expect(opens({ objectCount: 0 }, { objectCount: 3 }).open).toContain('objects');
    expect(opens({ objectCount: 2 }, { objectCount: 3 }).open).not.toContain('objects');
    expect(opens({ objectCount: 3 }, { objectCount: 2 }).open).not.toContain('objects');
    expect(opens({ objectCount: 2 }, { objectCount: 0 }).close).toContain('objects');
    expect(opens({ objectCount: 3 }, { objectCount: 1 }).close).not.toContain('objects');
  });

  it('接合 opens on the object edge, a new joint, a joint card opened or changed, and a mouse join starting', () => {
    expect(opens({ objectCount: 1 }, { objectCount: 2 }).open).toContain('joints');
    expect(opens({ jointIds: ['a'] }, { jointIds: ['a', 'b'] }).open).toContain('joints');
    expect(opens({ jointIds: ['a', 'b'] }, { jointIds: ['a'] }).open).not.toContain('joints');
    expect(opens({ openJointId: null }, { openJointId: 'a' }).open).toContain('joints');
    expect(opens({ openJointId: 'a' }, { openJointId: 'b' }).open).toContain('joints');
    expect(opens({ openJointId: 'a' }, { openJointId: 'a' }).open).not.toContain('joints');
    expect(opens({ openJointId: 'a' }, { openJointId: null }).open).not.toContain('joints');
    expect(opens({ mouseJoin: false }, { mouseJoin: true }).open).toContain('joints');
    expect(opens({ mouseJoin: true }, { mouseJoin: true }).open).not.toContain('joints');
    expect(opens({ mouseJoin: true }, { mouseJoin: false }).open).not.toContain('joints');
  });

  it('接合 closes when the workspace becomes empty', () => {
    expect(opens({ objectCount: 2 }, { objectCount: 0 }).close).toContain('joints');
  });

  it('列印設定 and 詳細資料 never open or close by themselves', () => {
    const everything = opens({ objectCount: 0 }, { objectCount: 2, selectionCount: 1, jointIds: ['a'], openJointId: 'a', mouseJoin: true, attention: true, handDebug: true, tryOn: true, agentRunning: true });
    for (const id of ['printer', 'details'] as const) expect(everything.open).not.toContain(id);
    const emptied = opens({ objectCount: 2, selectionCount: 1, jointIds: ['a'], tryOn: true }, { objectCount: 0 });
    for (const id of ['printer', 'details'] as const) expect(emptied.close).not.toContain(id);
  });

  it('手勢除錯 follows hand control with ?hands=debug', () => {
    expect(opens({ handDebug: false }, { handDebug: true }).open).toContain('hand-debug');
    expect(opens({ handDebug: true }, { handDebug: false }).close).toContain('hand-debug');
    expect(opens({ handDebug: true }, { handDebug: true }).open).not.toContain('hand-debug');
  });

  it('試戴量測 follows 試戴', () => {
    expect(opens({ tryOn: false }, { tryOn: true }).open).toContain('fit');
    expect(opens({ tryOn: true }, { tryOn: false }).close).toContain('fit');
    expect(opens({ tryOn: true }, { tryOn: true }).open).not.toContain('fit');
  });

  it('the agent panel expands when a run starts and when a reply or an error arrives, not otherwise', () => {
    expect(opens({ agentRunning: false }, { agentRunning: true }).expandAgent).toBe(true);
    expect(opens({ agentRunning: true }, { agentRunning: true }).expandAgent).toBe(false);
    expect(opens({ agentRunning: true }, { agentRunning: false }).expandAgent).toBe(false);
    expect(opens({ agentAnswer: null }, { agentAnswer: 'done' }).expandAgent).toBe(true);
    expect(opens({ agentAnswer: 'done' }, { agentAnswer: 'another' }).expandAgent).toBe(true);
    expect(opens({ agentAnswer: 'done' }, { agentAnswer: 'done' }).expandAgent).toBe(false);
    expect(opens({ agentAnswer: 'done' }, { agentAnswer: null }).expandAgent).toBe(false);
  });

  it('nothing happens when nothing changed', () => {
    expect(opens({}, {})).toEqual({ open: [], close: [], expandAgent: false });
  });
});

describe('panelStep', () => {
  it('toggles a panel open and closed', () => {
    const open = panelStep(state(), { type: 'toggle', id: 'objects' });
    expect(open.open.has('objects')).toBe(true);
    expect(panelStep(open, { type: 'toggle', id: 'objects' }).open.has('objects')).toBe(false);
  });

  it('opens and closes with explicit events and returns the same object when the panel is already so', () => {
    const base = state('details');
    expect(panelStep(base, { type: 'open', id: 'details' })).toBe(base);
    expect(panelStep(base, { type: 'close', id: 'printer' })).toBe(base);
    expect(panelStep(base, { type: 'open', id: 'printer' }).open.has('printer')).toBe(true);
    expect(panelStep(base, { type: 'close', id: 'details' }).open.has('details')).toBe(false);
  });

  it('never mutates the state it was given', () => {
    const base = state('create');
    const frozen = Object.freeze({ ...base, open: Object.freeze(new Set(base.open)) as ReadonlySet<PanelId> });
    const next = panelStep(frozen, { type: 'open', id: 'objects' });
    expect(base.open.has('objects')).toBe(false);
    expect(frozen.open.has('objects')).toBe(false);
    expect(next.open.has('objects')).toBe(true);
  });

  it('does not keep the export dialog in its state: it is shown by exportRequest', () => {
    const base = state();
    expect(panelStep(base, { type: 'open', id: 'export' })).toBe(base);
    expect(panelStep(base, { type: 'toggle', id: 'export' })).toBe(base);
  });

  it('expands and collapses the agent panel, with the same object when it is already so', () => {
    const base = state();
    const expanded = panelStep(base, { type: 'agent', expanded: true });
    expect(expanded.agentExpanded).toBe(true);
    expect(panelStep(expanded, { type: 'agent', expanded: true })).toBe(expanded);
    expect(panelStep(expanded, { type: 'agent', expanded: false }).agentExpanded).toBe(false);
    expect(panelStep(base, { type: 'agent', expanded: false })).toBe(base);
  });

  it('applies the edges of a context change: close first, then open, then the agent', () => {
    const next = panelStep(state('part'), { type: 'context', prev: context({ selectionCount: 1 }), next: context({ selectionCount: 0, objectCount: 2, agentRunning: true }) });
    expect(next.open.has('part')).toBe(false);
    expect(next.open.has('objects')).toBe(true);
    expect(next.open.has('joints')).toBe(true);
    expect(next.agentExpanded).toBe(true);
  });

  it('returns the same state for a context change without an edge', () => {
    const base = state('objects');
    expect(panelStep(base, { type: 'context', prev: context(), next: context() })).toBe(base);
    // An edge whose panels are already open changes nothing either.
    const both = state('objects', 'joints');
    expect(panelStep(both, { type: 'context', prev: context({ objectCount: 1 }), next: context({ objectCount: 2 }) })).toBe(both);
  });

  it('keeps a panel the user closed closed until its next edge (requirement 14)', () => {
    // 物件 opened by itself, the user closed it, a later change with no edge leaves it closed, a new edge opens it again.
    let current = panelStep(state(), { type: 'context', prev: context({ objectCount: 1 }), next: context({ objectCount: 2 }) });
    expect(current.open.has('objects')).toBe(true);
    current = panelStep(current, { type: 'close', id: 'objects' });
    current = panelStep(current, { type: 'context', prev: context({ objectCount: 2 }), next: context({ objectCount: 3 }) });
    expect(current.open.has('objects')).toBe(false);
    current = panelStep(current, { type: 'context', prev: context({ objectCount: 3 }), next: context({ objectCount: 1 }) });
    current = panelStep(current, { type: 'context', prev: context({ objectCount: 1 }), next: context({ objectCount: 2 }) });
    expect(current.open.has('objects')).toBe(true);
  });

  it('does not reopen a panel the user closed while its value stays high', () => {
    const closed = panelStep(state('create'), { type: 'close', id: 'create' });
    const still = panelStep(closed, { type: 'context', prev: context({ attention: true }), next: context({ attention: true }) });
    expect(still).toBe(closed);
  });
});

describe('focus mode (requirement 14 b)', () => {
  const focused = (patch: Partial<PanelContext> = {}) => context({ focus: true, ...patch });
  const focusOpens = (prev: Partial<PanelContext>, next: Partial<PanelContext>) => panelTriggers(focused(prev), focused(next));

  it('in focus, a new selection, a second object, a new joint, a joint card and an agent run open nothing', () => {
    const selection = focusOpens({ selectionCount: 0 }, { selectionCount: 1 });
    expect(selection.open).not.toContain('part');
    const second = focusOpens({ objectCount: 1 }, { objectCount: 2 });
    expect(second.open).not.toContain('objects');
    expect(second.open).not.toContain('joints');
    expect(focusOpens({ jointIds: ['a'] }, { jointIds: ['a', 'b'] }).open).not.toContain('joints');
    expect(focusOpens({ openJointId: null }, { openJointId: 'a' }).open).not.toContain('joints');
    const run = focusOpens({ agentRunning: false }, { agentRunning: true });
    expect(run.open).toEqual([]);
    expect(run.expandAgent).toBe(false);
    const answer = focusOpens({ agentAnswer: null }, { agentAnswer: 'done' });
    expect(answer.expandAgent).toBe(false);
    expect(focusOpens({ handDebug: false }, { handDebug: true }).open).not.toContain('hand-debug');
  });

  it('in focus, the attention edge still opens 生成與修改, and the 試戴 edge still opens 試戴量測', () => {
    expect(focusOpens({ attention: false }, { attention: true }).open).toEqual(['create']);
    expect(focusOpens({ tryOn: false }, { tryOn: true }).open).toEqual(['fit']);
  });

  it('in focus, an emptied workspace does not open 生成與修改 by itself, because it is no attention edge', () => {
    expect(focusOpens({ objectCount: 1 }, { objectCount: 0 }).open).not.toContain('create');
  });

  it('the focus edge closes every open panel except 試戴量測, and collapses the agent panel', () => {
    const open = state('create', 'part', 'objects', 'joints', 'printer', 'details', 'hand-debug', 'fit');
    const expanded = { ...open, agentExpanded: true };
    const next = panelStep(expanded, { type: 'context', prev: context({ focus: false }), next: focused() });
    expect([...next.open]).toEqual(['fit']);
    expect(next.agentExpanded).toBe(false);
  });

  it('the focus edge with a 試戴 edge keeps 試戴量測 open, and an attention edge at the same time opens 生成與修改', () => {
    const next = panelStep(state('part'), { type: 'context', prev: context({ focus: false }), next: focused({ tryOn: true, attention: true }) });
    expect(new Set(next.open)).toEqual(new Set(['fit', 'create']));
  });

  it('a toggle and an explicit open still work in focus', () => {
    const inFocus = panelStep(state(), { type: 'context', prev: context(), next: focused() });
    expect(panelStep(inFocus, { type: 'toggle', id: 'objects' }).open.has('objects')).toBe(true);
    expect(panelStep(inFocus, { type: 'open', id: 'part' }).open.has('part')).toBe(true);
    expect(panelStep(inFocus, { type: 'agent', expanded: true }).agentExpanded).toBe(true);
  });

  it('leaving focus reopens nothing: the panels stay closed until their own edges', () => {
    const inFocus = panelStep(state('objects', 'fit'), { type: 'context', prev: context(), next: focused() });
    const left = panelStep(inFocus, { type: 'context', prev: focused(), next: context() });
    expect([...left.open]).toEqual(['fit']);
    expect(left.agentExpanded).toBe(false);
  });
});

describe('DOCK_ORDER', () => {
  it('stacks the right dock as requirement 19 says, with the export dialog on top and the fit panel last', () => {
    expect(DOCK_ORDER).toEqual(['export', 'voice', 'create', 'part', 'objects', 'joints', 'printer', 'details', 'fit']);
    expect(DOCK_ORDER).not.toContain('hand-debug');
  });
});

describe('voice panel (voice spec Task 3, 2026-12-03 decision)', () => {
  const focusCtx = (patch: Partial<PanelContext> = {}) => context({ focus: true, ...patch });

  it('the focus edge keeps voice open while a session is live', () => {
    const base = state('voice', 'create');
    const next = panelStep(base, { type: 'context', prev: context(), next: focusCtx({ voiceLive: true }) });
    expect([...next.open]).toEqual(['voice']);
  });

  it('the focus edge closes voice when no session is live', () => {
    const base = state('voice', 'create');
    const next = panelStep(base, { type: 'context', prev: context(), next: focusCtx({ voiceLive: false }) });
    expect(next.open.has('voice')).toBe(false);
    expect(next.open.has('create')).toBe(false);
  });

  it('no edge opens voice by itself', () => {
    const changes: Array<[Partial<PanelContext>, Partial<PanelContext>]> = [
      [{ objectCount: 0 }, { objectCount: 2 }],
      [{ selectionCount: 0 }, { selectionCount: 1 }],
      [{ attention: false }, { attention: true }],
      [{ tryOn: false }, { tryOn: true }],
      [{ agentRunning: false }, { agentRunning: true }],
      [{ voiceLive: false }, { voiceLive: true }],
    ];
    for (const [prev, next] of changes) {
      expect(panelTriggers(context(prev), context(next)).open).not.toContain('voice');
      expect(panelTriggers(focusCtx(prev), focusCtx(next)).open).not.toContain('voice');
    }
  });

  it('a toggle opens and closes voice, in focus mode too', () => {
    const opened = panelStep(state(), { type: 'toggle', id: 'voice' });
    expect(opened.open.has('voice')).toBe(true);
    expect(panelStep(opened, { type: 'toggle', id: 'voice' }).open.has('voice')).toBe(false);
    const inFocus = panelStep(state(), { type: 'context', prev: context(), next: focusCtx() });
    expect(panelStep(inFocus, { type: 'toggle', id: 'voice' }).open.has('voice')).toBe(true);
  });
});
