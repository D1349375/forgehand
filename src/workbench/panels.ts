/**
 * The panel model of the full-screen workbench (workbench-ui requirements 11 to 14, design 5.2).
 * Pure: no React, no DOM. It holds which panels are open and whether the agent panel is expanded. It is session
 * state, never part of the workspace and never an undo step.
 */

export type PanelId = 'create' | 'part' | 'objects' | 'joints' | 'printer' | 'details' | 'export' | 'hand-debug' | 'fit';

/**
 * The order the right dock stacks its panels in. `hand-debug` floats above the tray and is not in the dock.
 * `export` is placed here, but its open flag is `exportRequest !== null` in `App`, not part of `PanelState`.
 */
export const DOCK_ORDER: readonly PanelId[] = ['export', 'create', 'part', 'objects', 'joints', 'printer', 'details', 'fit'];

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
}

export interface PanelState {
  open: ReadonlySet<PanelId>;
  agentExpanded: boolean;
}

/** The panels whose open flag lives in `PanelState`. */
const STATE_PANELS: readonly PanelId[] = ['create', 'part', 'objects', 'joints', 'printer', 'details', 'hand-debug', 'fit'];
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

  // 生成與修改: the workspace becomes empty; a request ends with something to answer.
  if (emptied || (!prev.attention && next.attention)) open.push('create');
  // 零件: the selection goes from empty to non-empty, and closes when it becomes empty.
  if (prev.selectionCount === 0 && next.selectionCount > 0) open.push('part');
  if (prev.selectionCount > 0 && next.selectionCount === 0) close.push('part');
  // 物件: two or more objects; closes with an empty workspace.
  if (objectsEdge) open.push('objects');
  if (emptied) close.push('objects');
  // 接合: two or more objects, a new joint, a joint card opened or changed, a mouse join started; closes with an empty workspace.
  const newJoint = next.jointIds.some(id => !prev.jointIds.includes(id));
  const cardOpened = next.openJointId !== null && next.openJointId !== prev.openJointId;
  if (objectsEdge || newJoint || cardOpened || (!prev.mouseJoin && next.mouseJoin)) open.push('joints');
  if (emptied) close.push('joints');
  // 手勢除錯: follows hand control with ?hands=debug.
  if (!prev.handDebug && next.handDebug) open.push('hand-debug');
  if (prev.handDebug && !next.handDebug) close.push('hand-debug');
  // 試戴量測 (body-fit): follows 試戴.
  if (!prev.tryOn && next.tryOn) open.push('fit');
  if (prev.tryOn && !next.tryOn) close.push('fit');

  const expandAgent = (!prev.agentRunning && next.agentRunning) || (next.agentAnswer !== null && next.agentAnswer !== prev.agentAnswer);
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
