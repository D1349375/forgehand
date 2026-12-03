/**
 * The panel model of the full-screen workbench (workbench-ui requirements 11 to 14, design 5.2).
 * Pure: no React, no DOM. It holds which panels are open and whether the agent panel is expanded. It is session
 * state, never part of the workspace and never an undo step.
 */

export type PanelId = 'create' | 'part' | 'objects' | 'joints' | 'printer' | 'details' | 'export' | 'hand-debug' | 'fit' | 'voice';

/**
 * The order the right dock stacks its panels in. `hand-debug` floats above the tray and is not in the dock.
 * `export` is placed here, but its open flag is `exportRequest !== null` in `App`, not part of `PanelState`.
 * `voice` sits right after `export`, at the top of the dock (voice decision 2026-12-03: it is opened from the HUD).
 */
export const DOCK_ORDER: readonly PanelId[] = ['export', 'voice', 'create', 'part', 'objects', 'joints', 'printer', 'details', 'fit'];

/** What the opening and closing edges are computed from. `App` builds one from its state after every change. */
export interface PanelContext {
  objectCount: number;
  selectionCount: number;
  jointIds: readonly string[];
  openJointId: string | null;
  mouseJoin: boolean;
  /** A generate or edit request ended with something to answer: an error, a question, a conflict or an approximation. */
  attention: boolean;
  /** Hand control is on while the URL has `?hands=debug`. */
  handDebug: boolean;
  agentRunning: boolean;
  /** The agent's reply or error text, or null. */
  agentAnswer: string | null;
  /** Body fit: 試戴 is on. */
  tryOn: boolean;
  /** Focus mode (requirement 14 b): on by hand, or by itself when hand control or 試戴 turns on. */
  focus: boolean;
  /** The voice session is connecting or live. The focus edge keeps the voice panel open while this is true. */
  voiceLive: boolean;
}

export interface PanelState {
  open: ReadonlySet<PanelId>;
  agentExpanded: boolean;
}

/** The panels whose open flag lives in `PanelState`. */
const STATE_PANELS: readonly PanelId[] = ['create', 'part', 'objects', 'joints', 'printer', 'details', 'hand-debug', 'fit', 'voice'];
const isStatePanel = (id: PanelId): boolean => STATE_PANELS.includes(id);

/** The state of a page that has just loaded: 生成與修改 is open for an empty workspace (R13). */
export function initialPanels(context: PanelContext): PanelState {
  const open = new Set<PanelId>();
  if (context.objectCount === 0) open.add('create');
  if (context.handDebug) open.add('hand-debug');
  if (context.tryOn) open.add('fit');
  return { open, agentExpanded: false };
}

export interface PanelTriggers { open: PanelId[]; close: PanelId[]; expandAgent: boolean }

/**
 * The table of requirement 13, one line per row. A panel opens or closes only on a change (an edge) between `prev` and
 * `next`, never because a value stays high, so a panel the user closed stays closed until its next edge (R14).
 */
export function panelTriggers(prev: PanelContext, next: PanelContext): PanelTriggers {
  const open: PanelId[] = [];
  const close: PanelId[] = [];
  const objectsEdge = prev.objectCount < 2 && next.objectCount >= 2;
  const emptied = prev.objectCount > 0 && next.objectCount === 0;
  const attentionEdge = !prev.attention && next.attention;
  const tryOnEdge = !prev.tryOn && next.tryOn;

  if (next.focus) {
    // Focus mode (requirement 14 b): a request that needs an answer and 試戴 still open their panels; nothing else opens by itself.
    if (attentionEdge) open.push('create');
    if (tryOnEdge) open.push('fit');
  } else {
    // 生成與修改: the workspace becomes empty; a request ends with something to answer.
    if (emptied || attentionEdge) open.push('create');
    // 零件: the selection goes from empty to non-empty.
    if (prev.selectionCount === 0 && next.selectionCount > 0) open.push('part');
    // 物件: two or more objects.
    if (objectsEdge) open.push('objects');
    // 接合: two or more objects, a new joint, a joint card opened or changed, a mouse join started.
    const newJoint = next.jointIds.some(id => !prev.jointIds.includes(id));
    const cardOpened = next.openJointId !== null && next.openJointId !== prev.openJointId;
    if (objectsEdge || newJoint || cardOpened || (!prev.mouseJoin && next.mouseJoin)) open.push('joints');
    // 手勢除錯: opens with hand control and ?hands=debug.
    if (!prev.handDebug && next.handDebug) open.push('hand-debug');
    // 試戴量測 (body-fit): opens with 試戴.
    if (tryOnEdge) open.push('fit');
  }
  // Closing edges apply in every mode: they only put a panel away.
  // 零件 closes when the selection becomes empty.
  if (prev.selectionCount > 0 && next.selectionCount === 0) close.push('part');
  // 物件 and 接合 close when the workspace becomes empty.
  if (emptied) close.push('objects', 'joints');
  if (prev.handDebug && !next.handDebug) close.push('hand-debug');
  if (prev.tryOn && !next.tryOn) close.push('fit');

  const expandAgent = !next.focus && ((!prev.agentRunning && next.agentRunning) || (next.agentAnswer !== null && next.agentAnswer !== prev.agentAnswer));
  return { open, close, expandAgent };
}

export type PanelEvent =
  | { type: 'toggle'; id: PanelId }
  | { type: 'open'; id: PanelId }
  | { type: 'close'; id: PanelId }
  | { type: 'agent'; expanded: boolean }
  | { type: 'context'; prev: PanelContext; next: PanelContext };

/** The next state. Returns the same object when nothing changes, so a reducer built on it does not render for nothing. */
export function panelStep(state: PanelState, event: PanelEvent): PanelState {
  switch (event.type) {
    case 'toggle':
      if (!isStatePanel(event.id)) return state;
      return withPanel(state, event.id, !state.open.has(event.id));
    case 'open':
      return isStatePanel(event.id) ? withPanel(state, event.id, true) : state;
    case 'close':
      return isStatePanel(event.id) ? withPanel(state, event.id, false) : state;
    case 'agent':
      return state.agentExpanded === event.expanded ? state : { ...state, agentExpanded: event.expanded };
    case 'context': {
      const triggers = panelTriggers(event.prev, event.next);
      let next = state;
      // The focus edge puts every panel away except 試戴量測, and collapses the agent panel (requirement 14 b).
      // The voice panel stays open too while a voice session is connecting or live (voice R22, 2026-12-03 decision).
      if (!event.prev.focus && event.next.focus) {
        for (const id of STATE_PANELS) {
          if (id === 'fit') continue;
          if (id === 'voice' && event.next.voiceLive) continue;
          next = withPanel(next, id, false);
        }
        if (next.agentExpanded) next = { ...next, agentExpanded: false };
      }
      for (const id of triggers.close) next = withPanel(next, id, false);
      for (const id of triggers.open) next = withPanel(next, id, true);
      if (triggers.expandAgent && !next.agentExpanded) next = { ...next, agentExpanded: true };
      return next;
    }
  }
}

function withPanel(state: PanelState, id: PanelId, open: boolean): PanelState {
  if (state.open.has(id) === open) return state;
  const next = new Set(state.open);
  if (open) next.add(id); else next.delete(id);
  return { ...state, open: next };
}
