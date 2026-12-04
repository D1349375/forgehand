import { lazy, Suspense, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { BufferGeometry } from 'three';
import { assemblyOf } from '../shared/assembly';
import { realignJoint } from '../shared/contact';
import { demoModelFor } from '../shared/demo';
import { demoBraceletModel } from '../shared/demo-bracelet';
import { FIT_UI } from '../shared/i18n/fit';
import type { Lang } from '../shared/i18n/lang';
import { applyEditPlan, describeChanges, editConflicts, editErrorText, EditError, EditResultSchema, validateEditPlan, type EditPlan, type EditResult } from '../shared/edit';
import { newJoint, recommendJoint } from '../shared/joint-rules';
import type { Joint } from '../shared/joint';
import type { MaterialId } from '../shared/materials';
import { validateGenerationResult, validateModel, type GenerationResult, type ModelSpec, type Part } from '../shared/model';
import type { ExportScope } from '../shared/export-plan';
import type { DetailMode } from '../shared/edit';
import type { PrinterProfile } from '../shared/printer';
import {
  MAX_OBJECTS, WorkspaceError, workspaceErrorText, activeObject, addObject, createObject, emptyWorkspace, findObject, joinObjects, jointsRemovedBy, removeJoint, removeObject, replaceModel,
  selectParts, setActiveObject, setExplode as setWorkspaceExplode, setMaterial, setTransform, updateJoint, type ObjectTransform, type SceneObject, type Workspace,
} from '../shared/workspace';
import { SceneViewport, type JoinPreview, type SceneHandle, type TransformMode, type Vector } from './scene/SceneViewport';
import type { AssembleResult } from './scene/hand-sessions';
import { computeMarks, glowMarks } from './scene/joint-marks';
import { JointCard, type PrintPreviewState } from './joints/JointCard';
import { JointPanel } from './joints/JointPanel';
import { PrinterPanel } from './joints/PrinterPanel';
import {
  buildKit, jointCardModel, jointRows, jointSideNames, onConfirm, onMethod, onNeeds, onParam, onRecommendation, type JointPatch,
} from './joints/card-model';
import { JOINT_NOTICES } from './joints/labels';
import { mouseJoinStep, previewPoses, type MouseJoinEvent, type MouseJoinState } from './joints/mouse-join';
import { loadPrinterProfile, savePrinterProfile } from './joints/printer-store';
import { useArmTracking } from './try-on/useArmTracking';
import { AdjustBadge } from './fit/AdjustBadge';
import { CardGuide } from './fit/CardGuide';
import { fitDebugRequested } from './fit/FitDebug';
import { FitSession } from './fit/FitSession';
import { pictureSide } from './fit/placement';
import { bodySnapshotOf } from './fit/body-snapshot';
import { createFitStore } from './fit/store';
import { useBodyFit } from './fit/useBodyFit';
import type { AdjustBadgeHandle } from './fit/useWearing';
import type { BodyView } from './fit/wear-view';
import { HandOverlay, type HandOverlayHandle } from './hands/HandOverlay';
import { handGate, initialSpeedState, parseLossMs, parseMinFps, speedStep, type SpeedState } from './hands/gate';
import { HandDebugPanel, handDebugRequested } from './hands/HandDebugPanel';
import { useHandControl } from './hands/useHandControl';
import { useHandTracking } from './hands/useHandTracking';
import { FitToBodyDetailSchema, type AgentTurn, type FitToBodyDetail } from '../shared/agent';
import { armProfileOf } from '../shared/fit';
import { FitResizeError, resizeRing } from '../shared/fit-resize';
import { apiHeaders } from './i18n/api';
import { APP_TEXT, LANGUAGE_NAME, modelName } from './i18n/app';
import { sceneFailureText, sceneLabels } from './i18n/scene';
import { objectNameText } from './i18n/workspace';
import { raw, renderUiText, ui, type UiText } from './i18n/ui-text';
import { LanguageSwitch } from './i18n/LanguageSwitch';
import { useLang } from './i18n/LanguageProvider';
import { PULL_OUT_MESSAGE } from './i18n/pull-out-text';
import { AgentPanel } from './agent/AgentPanel';
import { useVoice } from './voice/useVoice';
import { VoicePanel } from './voice/VoicePanel';
import { loadDetailMode, saveDetailMode } from './fidelity/settings';
import { HISTORY_TURN_LIMIT } from './agent/request';
import type { StateEffects } from './agent/apply-state';
import { useAgentRun } from './agent/useAgentRun';
import { CLOSE_LABELS, DOCK_TEXT, HUD_TEXT, PANEL_TITLES } from './i18n/workbench-text';
import { CreatePanel } from './workbench/CreatePanel';
import { DetailsPanel } from './workbench/DetailsPanel';
import { DockPanel } from './workbench/DockPanel';
import { Critter } from './workbench/Critter';
import { parseCritterIdle, useCritterState, useIdlePop } from './workbench/critter-state';
import { zoneRectsFromDom } from './workbench/dom-zones';
import { Hud, type HudToggle } from './workbench/Hud';
import { useHudHeight, useNarrow } from './workbench/use-layout';
import {
  ArrivalGlow, ArrivalLine, ArrivalTag, CameraErrorLine, CameraLine, SnapLine, useMoments, WorkingLine,
} from './workbench/moments';
import { ObjectCaption, sourceLabelOf } from './workbench/ObjectCaption';
import { DOCK_ORDER, initialPanels, panelStep, type PanelContext, type PanelId } from './workbench/panels';
import { PartList } from './workbench/PartList';
import { PartPanel } from './workbench/PartPanel';
import { StartMessage } from './workbench/StartMessage';
import { StatusBar } from './workbench/StatusBar';
import { freeArea, rectHeight, rectWidth } from './workbench/zones';
import { canApplyEdit, pickPart } from './workspace/app-rules';
import { ObjectPanel } from './workspace/ObjectPanel';
import { OBJECT_NAME_MAX, ObjectNameError, renameObject } from './workspace/object-panel';
import { cameraErrorName, cameraErrorText, cameraFailureLog, openCameraWithRetry, SUPERSEDED } from './workspace/camera-start';
import { useWorkspace } from './workspace/useWorkspace';

/** The panel context of a page that has just loaded: an empty workspace, so 生成與修改 starts open. */
const NO_PANEL_CONTEXT: PanelContext = {
  objectCount: 0, selectionCount: 0, jointIds: [], openJointId: null, mouseJoin: false, attention: false,
  handDebug: false, agentRunning: false, agentAnswer: null, tryOn: false, focus: false, voiceLive: false,
};
type ServiceStatus = { configured: boolean; provider: string; model: string; reason?: string };
const providerLabel = (provider?: string) => provider === 'codex' ? 'Codex CLI' : provider === 'claude' ? 'Claude Code CLI' : 'OpenAI API';
/** `lang` is the language the explanation was written in: a switch after it was made keeps it, with a note (design 6.2). */
type Pending = { result: GenerationResult; startedAt: number; lang: Lang };
/** `objectId` is the object the AI answer was made for; undo/redo may leave it while the dialog is open. */
type Conflict = { result: EditResult; parts: Part[]; startedAt: number; objectId: string };
type Busy = null | 'generate' | 'edit';
const MM = 1000;
declare global { interface Window { __forgehandScene?: SceneHandle | null } }

/** The export dialog and everything behind it (fflate, the CSG module, the GLB writer) load only when the dialog first opens. */
const ExportDialog = lazy(() => import('./export/ExportDialog'));

/** `localStorage`, or `null` where the browser refuses access (the printer setting then lasts for the session). */
function browserStorage(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}

/** The notice suffix of a change that also removed joints (a deleted object, a part or face that is gone). */
function cascadeNotice(before: Workspace, after: Workspace): (lang: Lang) => string {
  const removed = jointsRemovedBy(before, after);
  // English sentences are joined with a space; the Chinese sentence follows its text directly.
  return lang => (removed > 0 ? `${lang === 'en' ? ' ' : ''}${JOINT_NOTICES.cascade(removed, lang)}` : '');
}

export default function App() {
  const { lang } = useLang();
  const [prompt, setPrompt] = useState(() => APP_TEXT[lang].defaultPrompt);
  const [instruction, setInstruction] = useState('');
  const [mode, setMode] = useState<'edit' | 'create'>('create');
  const [service, setService] = useState<ServiceStatus | null>(null);
  const store = useWorkspace();
  const { workspace } = store;
  const active = activeObject(workspace);
  const selected = workspace.selection.partIds;
  /** Exploded-view amount (0–1). Display state only: part of the workspace, never an undo step. */
  const explode = workspace.display.explode;
  const atLimit = workspace.objects.length >= MAX_OBJECTS;
  const [transformMode, setTransformMode] = useState<TransformMode>(null);
  /** The printer's tolerances: a browser setting, not part of the workspace and never an undo step. */
  const [printer, setPrinter] = useState(() => loadPrinterProfile(browserStorage()));
  /** The detail level of generated and edited models: a browser setting, never part of the workspace and never an undo step. */
  const [detailMode, setDetailMode] = useState(() => loadDetailMode(browserStorage()));
  /** 匯出套件: the open export dialog and its scope. Session state, never part of the workspace and never an undo step. */
  const [exportRequest, setExportRequest] = useState<ExportScope | null>(null);
  /** 顯示接合: session state. */
  const [showJoints, setShowJoints] = useState(true);
  const [openJointId, setOpenJointId] = useState<string | null>(null);
  const [mouseJoin, setMouseJoin] = useState<MouseJoinState>({ step: 'off' });
  /** The mouse join as the click handlers see it: updated in the same call as the state, so two quick clicks never read a stale step. */
  const mouseJoinRef = useRef<MouseJoinState>({ step: 'off' });
  const [mouseNotice, setMouseNotice] = useState('');
  /** A rejected joint change: shown in the 接合 panel, or in the card for a card action. */
  const [jointError, setJointError] = useState<UiText | null>(null);
  const [cardError, setCardError] = useState<UiText | null>(null);
  const [printPreview, setPrintPreview] = useState<{ objectId: string; partId: string; status: 'loading' | 'ready'; geometry: BufferGeometry | null } | null>(null);
  /** Each print preview request takes a number; an answer that arrives after the preview was closed or replaced is dropped. */
  const printPreviewRequest = useRef(0);
  const [pending, setPending] = useState<Pending | null>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  /** The status line and the notices. Each is a `UiText` (design 3.6): text made in the browser re-renders on a switch. */
  const [message, setMessage] = useState<UiText>(ui(l => APP_TEXT[l].start));
  /** A failure notice. Text from the server is `raw` and goes on a switch (R39); the others are `ui`. */
  const [error, setError] = useState<UiText | null>(null);
  const [clarify, setClarify] = useState<UiText | null>(null);
  const [editSummary, setEditSummary] = useState<{ changes: string; explanation: string } | null>(null);
  const [adjustError, setAdjustError] = useState<UiText | null>(null);
  /** A rejected 物件 panel change (a bad name), shown inside that panel. */
  const [objectError, setObjectError] = useState<UiText | null>(null);
  const [renderError, setRenderError] = useState<UiText | null>(null);
  const [timing, setTiming] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [camera, setCamera] = useState<'off' | 'starting' | 'on'>('off');
  /** Show the camera like a mirror (the user's left stays on the left). Only a rear camera is shown as-is. */
  const [mirrored, setMirrored] = useState(true);
  const [cameraError, setCameraError] = useState<UiText | null>(null);
  const [tryingOn, setTryingOn] = useState(false);
  const [contrast, setContrast] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const tryOnActive = tryingOn && camera === 'on';
  /** 手勢: hand control is on by default whenever the camera is on. */
  const [handsOn, setHandsOn] = useState(true);
  /** 隱藏鏡頭畫面: the video keeps playing and tracking continues, only the image is not shown. Session state. */
  const [cameraHidden, setCameraHidden] = useState(false);
  /** Hand tracking too slow for gestures (requirement 40), from the measured rate. */
  const [slow, setSlow] = useState(false);
  const speed = useRef<SpeedState>(initialSpeedState());
  /** Speed threshold: MIN_CONTROL_FPS, or ?hands-min-fps=<number> for slow machines. Read once at load. */
  const [minFps] = useState(() => parseMinFps(window.location.search));
  const [lossMs] = useState(() => parseLossMs(window.location.search));
  /** Body fit (spec body-fit): the session store of measurements and the crop request the tracking worker reads on every frame. Session state, never part of the workspace. */
  const fitStore = useMemo(createFitStore, []);
  const tracking = useHandTracking(videoRef, {
    running: camera === 'on', needed: handsOn || tryOnActive, wantPose: tryOnActive, mirrored,
    segment: fitStore.segment, onSegmenter: state => fitStore.setSegmenter(state),
    onRate: (fps, now) => {
      speed.current = speedStep(speed.current, fps, now, minFps);
      setSlow(speed.current.slow);
    },
  });
  // The hand the user chose to wear on (the panel's switch), as the side in the picture; the page renders again only when the choice changes.
  const sidePreference = useSyncExternalStore(fitStore.subscribe, () => fitStore.snapshot().sidePreference);
  const armTracking = useArmTracking(tracking.source, tracking.status, tryOnActive, sidePreference === 'auto' ? null : pictureSide(sidePreference, mirrored));
  const bodyFit = useBodyFit({ store: fitStore, source: tracking.source, enabled: tryOnActive, videoRef, mirrored });
  useEffect(() => { if (!tryingOn) fitStore.reset(); }, [tryingOn, fitStore]);
  useEffect(() => { if (camera !== 'on') fitStore.setSegmenter('idle'); }, [camera, fitStore]);
  /** What the scene draws on the wrist: the latest arm sample and the worn object, which the fit session writes into it (session state, never the workspace). */
  const bodyView = useRef<BodyView>({ sample: armTracking.sample, worn: null }).current;
  const adjustBadge = useRef<AdjustBadgeHandle>(null);
  const fitDebug = fitDebugRequested(window.location.search);
  /** The worn object (R2): the active object when fitting starts, another one by the panel's choice. Fitting ends when it is removed (R3). */
  const [wornId, setWornId] = useState<string | null>(null);
  const [demoKind, setDemoKind] = useState<'concept' | 'bracelet'>('concept');
  useEffect(() => {
    if (!tryingOn) { if (wornId !== null) setWornId(null); return; }
    if (wornId === null) { if (active) { fitStore.resetWorn(); setWornId(active.id); } return; }
    if (!workspace.objects.some(object => object.id === wornId)) { setWornId(null); setTryingOn(false); }
  }, [tryingOn, wornId, active?.id, workspace.objects, fitStore]);
  function wearObject(objectId: string) {
    fitStore.resetWorn();
    setWornId(objectId);
  }
  /** The latest `fit_to_body` card from the agent (body-fit R69). Session state: dropped when 試戴 turns off. */
  const [fitCard, setFitCard] = useState<FitToBodyDetail | null>(null);
  useEffect(() => { if (!tryingOn) setFitCard(null); }, [tryingOn]);
  /**
   * 調整為合適尺寸 (body-fit R71, decision 8): the same local resize as the agent's fit_to_body, run here without a model call.
   * It commits as one undo step. Returns the message to show when the resize does not apply, or null.
   */
  function fitWornSize(ringPartId: string, clearanceMm: number): string | null {
    if (agentActive || wornId === null) return null;
    const before = store.current();
    const object = findObject(before, wornId);
    const measurement = fitStore.derived().measurement;
    if (!object || !measurement) return null;
    const placement = fitStore.snapshot().placement;
    try {
      const result = resizeRing({
        model: object.model, ringPartId, widthMm: measurement.width.mm, thicknessMm: measurement.thickness.mm, clearanceMm,
        rollDeg: placement.rollDeg, arm: armProfileOf(measurement), placement,
      });
      if (!result.changed) { setMessage(ui(l => FIT_UI[l].numbers.sizeAlready)); return null; }
      const after = replaceModel(before, wornId, result.model);
      setAdjustError(null); setEditSummary(null); setTiming(null); setRenderError(null);
      timingRef.current = null;
      store.dispatch({ type: 'commit', next: after });
      setMessage(ui(l => FIT_UI[l].numbers.sized));
      return null;
    } catch (cause) {
      return cause instanceof FitResizeError ? cause.message : FIT_UI[lang].numbers.sizeFailed;
    }
  }
  const overlayRef = useRef<HandOverlayHandle>(null);
  const handControlOn = camera === 'on' && handsOn;
  const sceneRef = useRef<SceneHandle>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraRequest = useRef(0);
  const latest = useRef(0);
  const requestStarted = useRef(0);
  const controller = useRef<AbortController | null>(null);
  /** The workspace as of the last completed render; the fallback when a later build fails. */
  const lastRendered = useRef<Workspace | null>(null);
  /** When the request behind the latest generate, edit or agent commit started, for the active object's render time. */
  const timingRef = useRef<{ objectId: string; startedAt: number } | null>(null);
  const lastFailed = useRef<'generate' | 'edit'>('generate');
  /** The latest completed agent turns, newest last, sent as history so follow-ups have context. */
  const agentTurns = useRef<AgentTurn[]>([]);
  const agent = useAgentRun({
    lang,
    applyWorkspace: applyAgentWorkspace,
    setTryingOn,
    // The agent asks to wear an object on the wrist (`wrist`) or to stop (`off`); wearing starts 試戴 as well (body-fit R64).
    setBodyFit: change => {
      if (change.anchor === 'off') { setTryingOn(false); return; }
      if (change.objectId) wearObject(change.objectId);
      setTryingOn(true);
    },
    onToolResult: result => {
      if (result.tool !== 'fit_to_body') return;
      const parsed = FitToBodyDetailSchema.safeParse(result.detail);
      if (parsed.success) setFitCard(parsed.data);
    },
    // The agent's switch only applies while the camera is on; with it off there is no image to hide.
    setCameraHidden: hidden => { if (camera === 'on') setCameraHidden(hidden); },
    openExport: scope => setExportRequest(scope),
    getSnapshot: () => {
      // The measurement goes only while 試戴 is on; it carries numbers, never an image (body-fit R65).
      const body = tryingOn ? bodySnapshotOf(fitStore.snapshot(), wornId) : null;
      return { workspace: store.current(), tryOn: tryingOn, cameraOn: camera === 'on', printer, detail: detailMode, ...(body ? { body } : {}) };
    },
    getTurns: () => agentTurns.current,
    pushTurn: turn => { agentTurns.current = [...agentTurns.current, turn].slice(-HISTORY_TURN_LIMIT); },
  });
  /** While an agent run is active the user can only watch or cancel: manual changes would race its edits. */
  const agentActive = agent.active;
  // Voice (voice Task 3): the hook owns the session; the panel sits in the right dock (decision 2026-12-03). Starts only on a press.
  const voice = useVoice({ lang, agent, busy: Boolean(busy) });
  const gate = handGate({ tryOn: tryOnActive, slow, agentActive, exploded: explode > 0 });
  const handControl = useHandControl({
    source: tracking.source, tracker: tracking.status, enabled: handControlOn, gate, videoRef, overlayRef,
    objectCount: workspace.objects.length, sceneRef, lossMs, onPick: (objectId, partId) => pick(objectId, partId, false),
    // A fist holds a whole object: it activates it first, reads and sets the explode amount of the pull (display state, no undo step).
    onActivate: activateObject, explodeAmount: () => store.current().display.explode, setExplode: setExplodeAmount,
    // A second fist cannot join an object that is already in the held object's assembly.
    sameAssembly: (a, b) => assemblyOf(store.current(), a).includes(b),
  });
  const handDebug = handDebugRequested(window.location.search);

  // ---- The full-screen workbench (workbench-ui Task 3) ----
  // Which panels are open is session state from the pure model in src/workbench/panels.ts: never part of the workspace, never an undo step.
  const [panels, dispatchPanels] = useReducer(panelStep, null, () => initialPanels(NO_PANEL_CONTEXT));
  /** A press on a panel's toggle asks its heading to take the focus once, when the panel appears. */
  const [focusId, setFocusId] = useState<PanelId | null>(null);
  /** Focus mode (requirement 14 b): on by hand with 專注, and by itself when hand control or 試戴 turns on; off by itself when both are off. */
  const [focusOn, setFocusOn] = useState(false);
  const focusPrev = useRef({ hand: handControlOn, tryOn: tryingOn });
  useEffect(() => {
    const before = focusPrev.current;
    focusPrev.current = { hand: handControlOn, tryOn: tryingOn };
    if ((!before.hand && handControlOn) || (!before.tryOn && tryingOn)) setFocusOn(true);
    else if ((before.hand || before.tryOn) && !handControlOn && !tryingOn) setFocusOn(false);
  }, [handControlOn, tryingOn]);
  const narrow = useNarrow();
  useHudHeight();
  // The little moments (decision 11): the object and joint counts and the hand status decide which line the status bar shows.
  const moments = useMoments({ objectCount: workspace.objects.length, jointCount: workspace.joints.length, handState: handControlOn && !tryOnActive ? handControl.status.state : null });

  // Joints (assembly-joints). Everything shown is derived: checks, features and findings come from the workspace and the printer profile.
  /** Recomputed only when the objects, the joints or the printer profile change. */
  const kit = useMemo(() => buildKit(workspace, printer), [workspace.objects, workspace.joints, printer]);
  /** The joint whose card is open; a card whose joint is gone closes. */
  const cardJointId = openJointId && workspace.joints.some(joint => joint.id === openJointId) ? openJointId : null;
  const jointRowList = useMemo(() => jointRows(workspace, kit.findings, lang), [workspace.objects, workspace.joints, kit, lang]);
  const recommendations = useMemo(() => cardJointId ? recommendJoint(workspace, cardJointId, printer) : [], [workspace.objects, workspace.joints, printer, cardJointId]);
  const cardModel = useMemo(() => cardJointId ? jointCardModel(workspace, cardJointId, kit, recommendations, lang) : null, [workspace.objects, workspace.joints, kit, recommendations, cardJointId, lang]);
  const marks = useMemo(() => computeMarks(workspace, kit, cardJointId), [workspace.objects, workspace.joints, kit, cardJointId]);
  /** While a mouse join shows its preview: side b's assembly at the aligned pose, the two faces glowing and the 可以接合 cue. */
  const joinPreview = useMemo<JoinPreview | null>(() => {
    if (mouseJoin.step !== 'preview') return null;
    const poses = previewPoses(workspace, mouseJoin.plan);
    if (!poses) return null;
    return { transforms: poses.transforms, glow: glowMarks(workspace, mouseJoin.plan.a, mouseJoin.plan.b), label: poses.label, ready: true };
  }, [mouseJoin, workspace.objects, workspace.joints]);
  const printPreviewProp = useMemo(
    () => printPreview?.status === 'ready' && printPreview.geometry ? { objectId: printPreview.objectId, partId: printPreview.partId, geometry: printPreview.geometry } : null,
    [printPreview]);

  /** Each status request takes a number; an answer that arrives after a newer request was made (a language switch, a retry) is dropped. */
  const statusRequest = useRef(0);
  async function refreshService() {
    const id = ++statusRequest.current;
    try {
      const response = await fetch('/api/status', { headers: apiHeaders(lang) });
      if (!response.ok) throw new Error();
      const status = await response.json() as ServiceStatus;
      if (id === statusRequest.current) setService(status);
    } catch { if (id === statusRequest.current) setService(null); }
  }
  // The service status carries a reason line in the request language, so it is fetched again after a switch.
  useEffect(() => { void refreshService(); }, [lang]);
  // A language switch (english-ui design 6.2). Text the server wrote in the old language goes (R39), and so does the edit summary.
  // The agent's log is cleared and the panel says so (R39). A pending approximation or conflict stays: its buttons re-render, and
  // its explanation keeps a note (see the pending prop). The status line says the language changed (R34, short form).
  const seenLang = useRef(lang);
  useEffect(() => {
    if (seenLang.current === lang) return;
    seenLang.current = lang;
    const dropRaw = (text: UiText | null) => (text && text.lang !== null ? null : text);
    setError(dropRaw);
    setClarify(dropRaw);
    setEditSummary(null);
    agent.clearDisplay();
    setMessage(ui(l => APP_TEXT[l].language.switched({ to: LANGUAGE_NAME[lang] })));
  }, [lang]);
  useEffect(() => {
    return () => {
      latest.current++;
      controller.current?.abort();
      cameraRequest.current++;
      streamRef.current?.getTracks().forEach(track => track.stop());
    };
  }, []);
  useEffect(() => {
    if (!busy) return;
    const timer = window.setInterval(() => setElapsed((performance.now() - requestStarted.current) / 1000), 200);
    return () => window.clearInterval(timer);
  }, [busy]);
  // Exposed only to automated browsers so tests can click a specific part.
  useEffect(() => { if (navigator.webdriver) window.__forgehandScene = sceneRef.current; return () => { if (navigator.webdriver) window.__forgehandScene = null; }; }, []);

  // Keep the render-error fallback in step with changes that never rebuild geometry (object transform, active object,
  // selection, explode, removing an object). A workspace whose objects all have the model reference the scene last built
  // is already what the scene shows, so it becomes the fallback. Anything that needs a build waits for `onReady`.
  useEffect(() => {
    const last = lastRendered.current;
    if (!last || last === workspace) return;
    const built = new Map(last.objects.map(object => [object.id, object.model]));
    if (workspace.objects.every(object => built.get(object.id) === object.model)) lastRendered.current = workspace;
  }, [workspace]);

  // Another object becoming active ends any drag mode that belonged to the old one.
  useEffect(() => { setTransformMode(null); }, [workspace.activeObjectId]);

  /** Adds a new object and makes it active. An undo step, except the very first object. Returns false (with a notice) when it cannot be added. */
  function addNewObject(input: { id?: string; model: unknown; source: string; providerModel: string; startedAt: number | null }): boolean {
    const before = store.current();
    try {
      const object = createObject(before, { id: input.id ?? crypto.randomUUID(), model: input.model, source: input.source, providerModel: input.providerModel, createdAt: new Date().toISOString() });
      store.dispatch({ type: 'commit', next: addObject(before, object) });
      timingRef.current = input.startedAt === null ? null : { objectId: object.id, startedAt: input.startedAt };
      return true;
    } catch (cause) {
      setError(cause instanceof WorkspaceError ? ui(l => workspaceErrorText(cause.code, l)) : ui(l => APP_TEXT[l].errors.addFailed));
      setMessage(ui(l => APP_TEXT[l].notice.addRejected));
      return false;
    }
  }
  /** After undo or redo: drop notices about the change that was just reverted. */
  function afterRestore(before: Workspace, after: Workspace, label: UiText) {
    if (after.selection.partIds.length !== before.selection.partIds.length) setTransformMode(null);
    timingRef.current = null;
    setTiming(null); setAdjustError(null); setEditSummary(null);
    setMessage(label);
  }
  function undo() {
    if (agentActive) return;
    const before = store.current();
    const after = store.dispatch({ type: 'undo' });
    if (after !== before) afterRestore(before, after, ui(l => APP_TEXT[l].notice.undone));
  }
  function redo() {
    if (agentActive) return;
    const before = store.current();
    const after = store.dispatch({ type: 'redo' });
    if (after !== before) afterRestore(before, after, ui(l => APP_TEXT[l].notice.redone));
  }
  /** Selection is not an undo step. Selects `ids` in the active object; unknown ids are ignored. */
  function selectInActive(ids: string[]) {
    const before = store.current();
    const object = activeObject(before);
    if (!object) return;
    const known = new Set(object.model.parts.map(part => part.id));
    const next = selectParts(before, object.id, [...new Set(ids)].filter(id => known.has(id)));
    store.dispatch({ type: 'replace', next });
  }

  async function startCamera(facingMode: 'environment' | 'user' = 'environment') {
    const id = ++cameraRequest.current;
    setCamera('starting'); setCameraError(null);
    try {
      const devices = navigator.mediaDevices;
      if (!devices?.getUserMedia) throw new Error('unsupported');
      // A start the browser gives up on, or one another program holds for a moment, is tried again (camera-start.ts). A cancelled or
      // replaced request stops at once, and a stream that arrives late is released.
      const stream = await openCameraWithRetry(
        () => devices.getUserMedia({ video: { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false }),
        {
          isCurrent: () => id === cameraRequest.current,
          release: found => found.getTracks().forEach(track => track.stop()),
          wait: ms => new Promise<void>(resolve => { window.setTimeout(resolve, ms); }),
        });
      if (stream === SUPERSEDED) return;
      streamRef.current?.getTracks().forEach(track => track.stop());
      streamRef.current = stream;
      setMirrored(stream.getVideoTracks()[0]?.getSettings().facingMode !== 'environment');
      if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play(); }
      if (id !== cameraRequest.current) return;
      stream.getVideoTracks().forEach(track => { track.onended = () => { if (streamRef.current === stream) { stopCamera(); setCameraError(ui(l => APP_TEXT[l].camera.ended)); } }; });
      setCamera('on');
    } catch (cause) {
      if (id !== cameraRequest.current) return;
      streamRef.current?.getTracks().forEach(track => track.stop()); streamRef.current = null;
      setCamera('off');
      setTryingOn(false);
      setHandsOn(true);
      resetCameraSession();
      // Only the final failure gets here. The log carries the error name, never the message or a device label.
      const name = cameraErrorName(cause);
      console.warn(cameraFailureLog(name));
      setCameraError(ui(l => cameraErrorText(name, l)));
    }
  }
  function stopCamera() {
    cameraRequest.current++;
    streamRef.current?.getTracks().forEach(track => track.stop()); streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCamera('off');
    setTryingOn(false);
    setHandsOn(true);
    resetCameraSession();
  }
  /** Session state that only lives while the camera is on. */
  function resetCameraSession() {
    setCameraHidden(false);
    speed.current = initialSpeedState();
    setSlow(false);
  }
  function toggleTryOn() {
    if (agentActive) return;
    if (tryingOn) {
      if (camera === 'starting') stopCamera();
      else setTryingOn(false);
      return;
    }
    setTryingOn(true);
    if (camera === 'off') void startCamera('user');
  }
  function invalidateRequest() {
    latest.current++; controller.current?.abort(); controller.current = null;
    setBusy(null); setPending(null); setConflict(null); setElapsed(0);
  }
  function applyResult(result: GenerationResult, startedAt: number) {
    if (!result.design.model) return;
    setRenderError(null); setTiming(null); setEditSummary(null); setClarify(null);
    if (!addNewObject({ model: result.design.model, source: result.source, providerModel: result.model, startedAt })) return;
    setMode('edit');
    setMessage(ui(l => APP_TEXT[l].notice.building));
  }

  /** Shared request lifecycle for generation and AI edits. */
  async function callModel<T>(kind: 'generate' | 'edit', url: string, payload: unknown, accept: (body: unknown, requestId: string, startedAt: number) => void) {
    const id = ++latest.current;
    controller.current?.abort();
    const abort = new AbortController(); controller.current = abort;
    const requestId = crypto.randomUUID(); const startedAt = performance.now();
    requestStarted.current = startedAt; lastFailed.current = kind;
    setPending(null); setConflict(null); setError(null); setClarify(null); setBusy(kind); setElapsed(0);
    setMessage(ui(l => APP_TEXT[l].notice.understanding[kind]));
    // Let the server's configurable timeout (max 300s) and process cleanup
    // return a meaningful error before using this final network fallback.
    const timeout = window.setTimeout(() => abort.abort('timeout'), 340_000);
    try {
      const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...apiHeaders(lang) }, body: JSON.stringify({ ...payload as object, requestId }), signal: abort.signal });
      const body: unknown = await response.json();
      if (id !== latest.current) return;
      if (!response.ok) {
        const details = body as { error?: { message?: string } };
        throw new Error(details.error?.message || APP_TEXT[lang].errors.serviceIncomplete);
      }
      accept(body, requestId, startedAt);
    } catch (cause) {
      if (id !== latest.current) return;
      const hasObjects = store.current().objects.length > 0;
      // What is kept depends on whether the workspace has a model; the failure text is built from the parts of the request kind.
      const retainedOf = (l: Lang) => hasObjects ? APP_TEXT[l].retained[kind] : APP_TEXT[l].retained.none;
      // Text the server wrote in the request language is `raw`; the failures the browser makes are `ui` and re-render on a switch.
      setError(abort.signal.aborted ? ui(l => APP_TEXT[l].errors.timedOut({ kind: APP_TEXT[l].requestKind[kind], retained: retainedOf(l) }))
        : cause instanceof SyntaxError ? ui(l => APP_TEXT[l].errors.unreadable({ retained: retainedOf(l) }))
        : cause instanceof TypeError ? ui(l => APP_TEXT[l].errors.offline({ retained: retainedOf(l) }))
        : cause instanceof Error ? raw(cause.message, lang) : ui(l => APP_TEXT[l].errors.requestFailed));
      setMessage(ui(l => APP_TEXT[l].notice.unfinished[hasObjects ? kind : 'none']));
    } finally { window.clearTimeout(timeout); if (id === latest.current) { setBusy(null); controller.current = null; } }
  }

  async function generate() {
    if (agentActive) return;
    if (!prompt.trim()) { setError(ui(l => APP_TEXT[l].errors.promptEmpty)); return; }
    await callModel('generate', '/api/generate', { prompt: prompt.trim(), detail: detailMode }, (body, requestId, startedAt) => {
      let result: GenerationResult;
      try { result = validateGenerationResult(body); }
      catch { throw new Error(APP_TEXT[lang].errors.invalidData); }
      if (result.requestId !== requestId) throw new Error(APP_TEXT[lang].errors.mismatch);
      setService({ configured: true, provider: result.source, model: result.model });
      if (result.design.status === 'unsupported') { setError(raw(result.design.explanation, lang)); setMessage(ui(l => APP_TEXT[l].notice.unsupported)); return; }
      if (result.design.status === 'approximation') { setPending({ result, startedAt, lang }); setMessage(ui(l => APP_TEXT[l].notice.approximation)); return; }
      applyResult(result, startedAt);
    });
  }

  function applyEdit(plan: EditPlan, result: EditResult, startedAt: number, objectId: string) {
    const before = store.current();
    const check = canApplyEdit(before, objectId, 'conflict', lang);
    const target = check.ok ? findObject(before, objectId) : null;
    if (!check.ok || !target) {
      setConflict(null);
      setError(check.ok ? null : raw(check.message, lang));
      setMessage(ui(l => APP_TEXT[l].notice.editDropped));
      return;
    }
    try {
      const { model, changes } = applyEditPlan(target.model, plan);
      setRenderError(null); setTiming(null); setConflict(null);
      const edited = replaceModel(before, target.id, model, { source: result.source, providerModel: result.model });
      store.dispatch({ type: 'commit', next: selectParts(edited, target.id, [...changes.added, ...changes.updated]), before });
      timingRef.current = { objectId: target.id, startedAt };
      setEditSummary({ changes: describeChanges(target.model, model, changes, lang), explanation: plan.explanation });
      setInstruction('');
      const suffix = cascadeNotice(before, edited);
      setMessage(ui(l => APP_TEXT[l].notice.editApplied + suffix(l)));
    } catch (cause) {
      setConflict(null);
      const reason = cause instanceof EditError ? { code: cause.code, params: cause.params } : null;
      setError(ui(l => APP_TEXT[l].errors.editRejected({ reason: reason ? editErrorText(reason, l) : APP_TEXT[l].errors.editFailed })));
      setMessage(ui(l => APP_TEXT[l].notice.editDropped));
    }
  }

  async function edit() {
    if (agentActive) return;
    const base = activeObject(store.current());
    if (!base) { setError(ui(l => APP_TEXT[l].errors.noModel)); return; }
    if (!instruction.trim()) { setError(ui(l => APP_TEXT[l].errors.noInstruction)); return; }
    const selection = store.current().selection.partIds.filter(id => base.model.parts.some(part => part.id === id));
    await callModel('edit', '/api/edit', { instruction: instruction.trim(), model: base.model, selectedPartIds: selection, detail: detailMode }, (body, requestId, startedAt) => {
      let result: EditResult;
      try { result = EditResultSchema.parse(body) as EditResult; result.plan = validateEditPlan(result.plan); }
      catch { throw new Error(APP_TEXT[lang].errors.editInvalid); }
      if (result.requestId !== requestId) throw new Error(APP_TEXT[lang].errors.editMismatch);
      setService({ configured: true, provider: result.source, model: result.model });
      const { plan } = result;
      if (plan.status === 'clarify') { setClarify(raw(plan.explanation, lang)); setMessage(ui(l => APP_TEXT[l].notice.clarify)); return; }
      if (plan.status === 'unsupported') { setError(raw(plan.explanation, lang)); setMessage(ui(l => APP_TEXT[l].notice.editUnsupported)); return; }
      const check = canApplyEdit(store.current(), base.id, 'answer', lang);
      const current = check.ok ? findObject(store.current(), base.id) : null;
      if (!check.ok || !current) {
        setError(check.ok ? null : raw(check.message, lang)); setMessage(ui(l => APP_TEXT[l].notice.editDropped)); return;
      }
      const parts = editConflicts(base.model, current.model, plan);
      if (parts.length) { setConflict({ result, parts, startedAt, objectId: base.id }); setMessage(ui(l => APP_TEXT[l].notice.conflict)); return; }
      applyEdit(plan, result, startedAt, base.id);
    });
  }

  function loadDemo() {
    if (agentActive) return;
    invalidateRequest(); setError(null); setRenderError(null); setTiming(null); setEditSummary(null); setClarify(null);
    if (!addNewObject({ model: demoKind === 'bracelet' ? demoBraceletModel(lang) : demoModelFor(lang), source: 'demo', providerModel: APP_TEXT[lang].demoSource, startedAt: null })) return;
    setMode('edit');
    setMessage(ui(l => APP_TEXT[l].notice.demoLoaded));
  }

  /**
   * One `state` event from the agent. An object change is an undo step (`commit` with the workspace after activation as `before`)
   * and drops dialogs and notices that belonged to the old model, like applyResult/applyEdit; selection, explode and
   * activation alone are not undo steps. The server built the whole change: nothing is created here.
   */
  function applyAgentWorkspace({ before, after, recordUndo, objectOp }: StateEffects) {
    if (!recordUndo) {
      store.dispatch({ type: 'replace', next: after });
      if (after.display.explode > 0) setTransformMode(null);
      return;
    }
    setPending(null); setConflict(null); setEditSummary(null); setClarify(null);
    setTiming(null); setRenderError(null);
    store.dispatch({ type: 'commit', next: after, before });
    // The object whose model was added or replaced is the one whose render time is shown.
    const previous = new Map(before.objects.map(object => [object.id, object.model]));
    const built = after.objects.find(object => previous.get(object.id) !== object.model);
    timingRef.current = built ? { objectId: built.id, startedAt: performance.now() } : null;
    if (after.display.explode > 0) setTransformMode(null);
    if (objectOp === 'pull-out') {
      // The new object is the one in `after` that was not in `before`.
      const pulled = after.objects.find(object => !before.objects.some(old => old.id === object.id));
      const name = pulled?.model.name ?? '';
      const joined = after.joints.find(joint => !before.joints.some(old => old.id === joint.id));
      if (joined) {
        // create_joint on two parts of one object (requirement 50): open the new joint's card, as a mouse join does.
        const objectName = (id: string) => after.objects.find(object => object.id === id)?.model.name ?? '';
        setOpenJointId(joined.id); setCardError(null);
        const names = { name, a: objectName(joined.a.objectId), b: objectName(joined.b.objectId) };
        setMessage(ui(l => PULL_OUT_MESSAGE[l].agentPulledAndJoined(names)));
        return;
      }
      const suffix = cascadeNotice(before, after);
      setMessage(ui(l => PULL_OUT_MESSAGE[l].agentPulledOut({ name }) + suffix(l)));
      return;
    }
    if (after.objects.length > before.objects.length) { setMode('edit'); setMessage(ui(l => APP_TEXT[l].notice.agentCreated)); }
    else if (after.objects.length < before.objects.length) { const suffix = cascadeNotice(before, after); setMessage(ui(l => APP_TEXT[l].notice.agentDeleted + suffix(l))); }
    else if (built) { const suffix = cascadeNotice(before, after); setMessage(ui(l => APP_TEXT[l].notice.agentModified + suffix(l))); }
    else if (after.joints.some(joint => !before.joints.some(old => old.id === joint.id))) {
      // A joint the agent created: open its card, as a mouse join does.
      setOpenJointId(after.joints.find(joint => !before.joints.some(old => old.id === joint.id))!.id); setCardError(null);
      setMessage(ui(l => APP_TEXT[l].notice.agentJoined));
    }
    else if (after.joints.length < before.joints.length) setMessage(ui(l => APP_TEXT[l].notice.agentJointRemoved));
    else if (after.joints !== before.joints) setMessage(ui(l => APP_TEXT[l].notice.agentJointUpdated));
    else if (after.objects.some(object => object.material !== before.objects.find(old => old.id === object.id)?.material)) setMessage(ui(l => APP_TEXT[l].notice.agentMaterial));
    else setMessage(ui(l => APP_TEXT[l].notice.agentMoved));
  }
  /** Local, immediate change; validated exactly like AI output before display. */
  function adjust(next: ModelSpec, label: UiText): boolean {
    const before = store.current();
    const current = activeObject(before);
    if (!current) return false;
    try {
      const model = validateModel(next);
      const after = replaceModel(before, current.id, model);
      setAdjustError(null); setEditSummary(null); setTiming(null); setRenderError(null);
      timingRef.current = null;
      store.dispatch({ type: 'commit', next: after });
      const suffix = cascadeNotice(before, after);
      setMessage(ui(l => label.render(l) + suffix(l)));
      return true;
    } catch {
      // The validator's own text is not shown (R46): the fixed sentence says what happened.
      setAdjustError(ui(l => APP_TEXT[l].errors.adjustInvalid));
      return false;
    }
  }
  function updatePart(id: string, patch: Partial<Part>, label: UiText = ui(l => APP_TEXT[l].notice.partChanged)) {
    if (agentActive) return;
    const current = activeObject(store.current());
    if (!current) return;
    adjust({ ...current.model, parts: current.model.parts.map(part => part.id === id ? { ...part, ...patch } : part) }, label);
  }
  function removeSelected() {
    if (agentActive) return;
    const current = activeObject(store.current());
    if (!current || !selected.length) return;
    const removing = new Set(selected);
    const child = current.model.parts.find(part => part.parentId && removing.has(part.parentId) && !removing.has(part.id));
    if (child) { const childName = child.name; setAdjustError(ui(l => APP_TEXT[l].errors.attached({ name: childName }))); return; }
    if (removing.size >= current.model.parts.length) { setAdjustError(ui(l => APP_TEXT[l].errors.keepOne)); return; }
    // replaceModel drops the removed parts from the selection.
    const count = selected.length;
    if (adjust({ ...current.model, parts: current.model.parts.filter(part => !removing.has(part.id)) }, ui(l => APP_TEXT[l].notice.partsDeleted({ n: count })))) setTransformMode(null);
  }
  function pick(objectId: string | null, id: string | null, additive: boolean) {
    if (agentActive) return;
    // During a mouse join a click chooses a part for the join instead of selecting it (the part list and hand pinches too).
    if (mouseJoinRef.current.step !== 'off') { stepMouseJoin({ type: 'pick', objectId, partId: id }); return; }
    setAdjustError(null);
    const before = store.current();
    const next = pickPart(before, objectId, id, additive);
    if (next !== before) store.dispatch({ type: 'replace', next });
  }
  /** 物件 panel changes. Switching is not an undo step; rename, move and delete are one each. */
  function activateObject(id: string) {
    if (agentActive) return;
    setObjectError(null); setAdjustError(null);
    const before = store.current();
    try {
      const next = setActiveObject(before, id);
      if (next !== before) store.dispatch({ type: 'replace', next });
    } catch { setObjectError(ui(l => APP_TEXT[l].errors.objectMissing)); }
  }
  function commitObjectChange(change: (before: Workspace) => Workspace, label: UiText) {
    if (agentActive) return;
    const before = store.current();
    try {
      const next = change(before);
      setObjectError(null);
      if (next === before) return;
      setEditSummary(null); setAdjustError(null);
      store.dispatch({ type: 'commit', next });
      const suffix = cascadeNotice(before, next);
      setMessage(ui(l => label.render(l) + suffix(l)));
    } catch (cause) {
      // A rejected name gets its own message; any other error gets the fixed sentence, never its own text (R46).
      setObjectError(cause instanceof WorkspaceError ? ui(l => APP_TEXT[l].errors.objectInvalid)
        : cause instanceof ObjectNameError ? ui(l => objectNameText(cause.code, OBJECT_NAME_MAX, l))
        : ui(l => APP_TEXT[l].errors.objectFailed));
    }
  }
  const renameObjectTo = (id: string, text: string) => commitObjectChange(ws => renameObject(ws, id, text), ui(l => APP_TEXT[l].notice.objectRenamed));
  /** An object that is joined to others moves with its whole assembly (one undo step); the notice says how many others moved. */
  const moveObject = (id: string, patch: { position?: ObjectTransform['position']; rotation?: ObjectTransform['rotation'] }) => {
    const others = assemblyOf(store.current(), id).length - 1;
    commitObjectChange(ws => setTransform(ws, id, patch), others > 0 ? ui(l => JOINT_NOTICES.assemblyMoved(others, l)) : ui(l => APP_TEXT[l].notice.objectMoved));
  };
  const deleteObject = (id: string) => commitObjectChange(ws => removeObject(ws, id), ui(l => APP_TEXT[l].notice.objectDeleted));
  function setExplodeAmount(amount: number) {
    const before = store.current();
    if (before.objects.length > 0) store.dispatch({ type: 'replace', next: setWorkspaceExplode(before, amount) });
    if (amount > 0) setTransformMode(null);
  }
  /** The gizmo and a hand grab share this path: one commit, one undo step. */
  function onTransform(objectId: string, id: string, position: Vector, rotation: Vector, kind: 'translate' | 'rotate' | 'both') {
    if (agentActive || objectId !== store.current().activeObjectId) return;
    updatePart(id, { position, rotation }, ui(l => APP_TEXT[l].transform[kind]));
  }
  /** A fist moved a whole object: the 物件 panel's path, one undo step (an object joined to others moves with its assembly). */
  function onObjectMove(objectId: string, position: Vector) {
    if (agentActive) return;
    moveObject(objectId, { position });
  }
  /**
   * Two fists let go (assembly-joints Task 6). A ready snap becomes one `joinObjects` (the moves, the new joint and its card, as one undo
   * step); otherwise the moves of both objects are one commit. Returns whether it was applied: when not, the scene puts the objects back.
   */
  function onAssemble(result: AssembleResult): boolean {
    if (agentActive) return false;
    const before = store.current();
    try {
      const moves: Array<{ objectId: string; transform: ObjectTransform }> = [];
      const startOf = (id: string) => findObject(before, id)?.transform;
      const a = startOf(result.aId);
      const b = startOf(result.bId);
      if (!a || !b) return false;
      if (result.aPosition) moves.push({ objectId: result.aId, transform: { position: result.aPosition, rotation: a.rotation } });
      if (result.kind === 'join') {
        moves.push({ objectId: result.bId, transform: result.bTransform });
      } else if (result.bPosition) {
        moves.push({ objectId: result.bId, transform: { position: result.bPosition, rotation: b.rotation } });
      }
      setEditSummary(null); setAdjustError(null); setObjectError(null); setJointError(null); setCardError(null);
      if (result.kind === 'join') {
        const moved = moves.reduce((ws, move) => setTransform(ws, move.objectId, move.transform), before);
        const joint = newJoint(moved, { id: crypto.randomUUID(), createdAt: new Date().toISOString(), a: result.a, b: result.b }, printer);
        const next = joinObjects(before, { moves, joint });
        store.dispatch({ type: 'commit', next });
        setOpenJointId(joint.id);
        const names = jointSideNames(next, joint, lang);
        setMessage(ui(l => JOINT_NOTICES.joined(names.a, names.b, l)));
        return true;
      }
      if (moves.length === 0) return false;
      const next = moves.reduce((ws, move) => setTransform(ws, move.objectId, move.transform), before);
      if (next === before) return false;
      store.dispatch({ type: 'commit', next });
      const others = moves.reduce((count, move) => count + assemblyOf(before, move.objectId).length - 1, 0);
      setMessage(others > 0 ? ui(l => JOINT_NOTICES.assemblyMoved(others, l)) : ui(l => APP_TEXT[l].notice.objectMoved));
      return true;
    } catch (cause) {
      setObjectError(cause instanceof WorkspaceError ? ui(l => APP_TEXT[l].errors.objectInvalid) : ui(l => APP_TEXT[l].errors.objectFailed));
      return false;
    }
  }

  // ---- Joints: mouse join, joint changes, material, printer profile and print preview ----
  useEffect(() => { if (openJointId && !cardJointId) setOpenJointId(null); }, [openJointId, cardJointId]);
  // Any other change of the workspace (an undo step, undo, redo) or of the printer profile ends a mouse join and closes a print preview.
  useEffect(() => {
    stepMouseJoin({ type: 'workspace-changed' });
    closePrintPreview();
    setJointError(null); setCardError(null);
  }, [workspace.objects, workspace.joints, printer]);
  // An agent run starting cancels the mouse join.
  useEffect(() => { if (agentActive) stepMouseJoin({ type: 'cancel' }); }, [agentActive]);

  // The panel model's edges (requirement 13): the page tells it what changed, and it opens or closes a panel only on a change.
  const panelContext: PanelContext = {
    objectCount: workspace.objects.length, selectionCount: selected.length, jointIds: workspace.joints.map(joint => joint.id), openJointId: cardJointId,
    mouseJoin: mouseJoin.step !== 'off', attention: Boolean(error || clarify || conflict || pending), handDebug: handControlOn && handDebug,
    agentRunning: agent.status === 'running', agentAnswer: agent.reply ?? agent.error ?? null, tryOn: tryingOn, focus: focusOn,
    voiceLive: voice.voiceLive,
  };
  const lastPanelContext = useRef(panelContext);
  const panelContextKey = JSON.stringify(panelContext);
  useEffect(() => {
    const previous = lastPanelContext.current;
    lastPanelContext.current = panelContext;
    if (JSON.stringify(previous) !== panelContextKey) dispatchPanels({ type: 'context', prev: previous, next: panelContext });
    // The focus edge puts the export dialog away too: it is a dock panel, and the panel model does not hold it (requirement 14 b).
    if (!previous.focus && panelContext.focus) setExportRequest(null);
  }, [panelContextKey]);

  /** A press on a toggle (the HUD, the hand's pinch tap later). Opening asks the heading for the focus; closing 接合 ends a mouse join (R21). */
  function togglePanel(id: PanelId | 'agent') {
    if (id === 'agent') { dispatchPanels({ type: 'agent', expanded: !panels.agentExpanded }); return; }
    if (!panels.open.has(id)) setFocusId(id);
    else if (id === 'joints') stepMouseJoin({ type: 'cancel' });
    dispatchPanels({ type: 'toggle', id });
  }
  /** The close button and Esc. The focus goes back to the toggle (to the selected card for 零件) once the panel is gone (R16). */
  function closePanel(id: PanelId | 'agent') {
    if (id === 'agent') dispatchPanels({ type: 'agent', expanded: false });
    else {
      if (id === 'joints') stepMouseJoin({ type: 'cancel' });
      dispatchPanels({ type: 'close', id });
    }
    window.setTimeout(() => {
      const card = id === 'part' ? document.querySelector<HTMLElement>('.parts-tray button[aria-pressed="true"]') : null;
      (card ?? document.getElementById(`toggle-${id}`))?.focus();
    }, 0);
  }

  function stepMouseJoin(event: MouseJoinEvent) {
    const result = mouseJoinStep(mouseJoinRef.current, event, store.current(), lang);
    if (result.state !== mouseJoinRef.current) { mouseJoinRef.current = result.state; setMouseJoin(result.state); }
    setMouseNotice(result.notice ?? '');
  }
  function startMouseJoin() {
    if (agentActive) return;
    setTransformMode(null); setJointError(null); setCardError(null);
    stepMouseJoin({ type: 'start' });
  }
  /** 確認接合: the aligned move and the new joint in one result, so one undo step; the card opens. */
  function confirmMouseJoin() {
    const state = mouseJoinRef.current;
    if (state.step !== 'preview' || agentActive) return;
    const before = store.current();
    try {
      const moves = state.plan.move ? [state.plan.move] : [];
      const moved = moves.reduce((ws, move) => setTransform(ws, move.objectId, move.transform), before);
      const joint = newJoint(moved, { id: crypto.randomUUID(), createdAt: new Date().toISOString(), a: state.plan.a, b: state.plan.b }, printer);
      const next = joinObjects(before, { moves, joint });
      setEditSummary(null); setAdjustError(null); setJointError(null); setCardError(null);
      mouseJoinRef.current = { step: 'off' }; setMouseJoin({ step: 'off' }); setMouseNotice('');
      store.dispatch({ type: 'commit', next });
      setOpenJointId(joint.id);
      const names = jointSideNames(next, joint, lang);
      setMessage(ui(l => JOINT_NOTICES.joined(names.a, names.b, l)));
    } catch (cause) {
      setJointError(cause instanceof WorkspaceError ? ui(l => workspaceErrorText(cause.code, l)) : ui(l => JOINT_NOTICES.rejected(l)));
    }
  }
  /** One joint change: one commit and a notice, with the cascade suffix when it removed joints. A rejected change is reported through `report`. */
  function commitJointChange(change: (before: Workspace) => Workspace, label: (lang: Lang) => string, report: (message: UiText | null) => void): boolean {
    if (agentActive) return false;
    const before = store.current();
    try {
      const next = change(before);
      report(null);
      if (next === before) return false;
      setEditSummary(null); setAdjustError(null);
      store.dispatch({ type: 'commit', next });
      const suffix = cascadeNotice(before, next);
      setMessage(ui(l => label(l) + suffix(l)));
      return true;
    } catch (cause) {
      report(cause instanceof WorkspaceError ? ui(l => workspaceErrorText(cause.code, l)) : ui(l => JOINT_NOTICES.rejected(l)));
      return false;
    }
  }
  function changeJoint(id: string, patchFor: (ws: Workspace, joint: Joint) => JointPatch, label: (lang: Lang) => string) {
    commitJointChange(ws => {
      const joint = ws.joints.find(candidate => candidate.id === id);
      if (!joint) throw new WorkspaceError('UNKNOWN_JOINT');
      return updateJoint(ws, id, patchFor(ws, joint));
    }, label, setCardError);
  }
  function removeJointById(id: string) {
    if (commitJointChange(ws => removeJoint(ws, id), JOINT_NOTICES.removed, setCardError)) setOpenJointId(null);
  }
  const setObjectMaterial = (id: string, material: MaterialId | null) => commitObjectChange(ws => setMaterial(ws, id, material), ui(l => JOINT_NOTICES.material(l)));
  function changeDetailMode(next: DetailMode) {
    setDetailMode(next);
    saveDetailMode(browserStorage(), next);
  }

  function changePrinter(next: PrinterProfile) {
    setPrinter(next);
    savePrinterProfile(browserStorage(), next);
  }
  function closePrintPreview() {
    printPreviewRequest.current++;
    setPrintPreview(null);
  }
  /** 預覽「…」列印件: builds the printable solid of one part on demand (the CSG library loads on first use). A second press closes it. */
  async function togglePrintPreview(target: { objectId: string; partId: string }) {
    if (printPreview?.objectId === target.objectId && printPreview.partId === target.partId) { closePrintPreview(); return; }
    const request = ++printPreviewRequest.current;
    setPrintPreview({ ...target, status: 'loading', geometry: null });
    try {
      const ws = store.current();
      const part = findObject(ws, target.objectId)?.model.parts.find(candidate => candidate.id === target.partId);
      if (!part) throw new Error('missing part');
      const current = buildKit(ws, printer);
      const features = current.features.parts.get(`${target.objectId}:${target.partId}`) ?? [];
      // Features of a joint with an error are left out of the preview, like they will be in the export.
      const skip = new Set(features.filter(feature => current.findings.get(feature.jointId)?.some(finding => finding.severity === 'error')).map(feature => feature.id));
      const { printablePart, toBufferGeometry } = await import('./print/printable');
      const result = await printablePart(part, features, { skip });
      if (request !== printPreviewRequest.current) return;
      setPrintPreview({ ...target, status: 'ready', geometry: toBufferGeometry(result.mesh) });
    } catch {
      if (request !== printPreviewRequest.current) return;
      setPrintPreview(null);
      setCardError(ui(l => JOINT_NOTICES.previewFailed(l)));
    }
  }
  const previewState: PrintPreviewState | null = printPreview ? { objectId: printPreview.objectId, partId: printPreview.partId, status: printPreview.status } : null;

  // Keyboard shortcuts never fire while typing in a field.
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.closest('input, textarea, select, [contenteditable="true"]'))) return;
      const plain = !event.ctrlKey && !event.metaKey && !event.altKey;
      // `/` and a panel's Esc change no data, so they work during an agent run too (requirements 16 and 20).
      if (event.key === '/' && plain) {
        event.preventDefault();
        dispatchPanels({ type: 'agent', expanded: true });
        document.getElementById('agent-instruction')?.focus();
        return;
      }
      if (event.key === 'Escape') {
        // Esc, in this order: a running mouse join; the panel the focus is in; then the selection and the drag mode.
        if (mouseJoinRef.current.step !== 'off' && !agentActive) { stepMouseJoin({ type: 'cancel' }); return; }
        const inPanel = target?.closest<HTMLElement>('[data-panel]');
        const panelId = inPanel?.dataset.panel as PanelId | 'agent' | undefined;
        if (panelId && (panelId !== 'agent' || panels.agentExpanded)) { closePanel(panelId); return; }
        if (agentActive) return;
        selectInActive([]); setTransformMode(null);
        return;
      }
      if (agentActive) return; // undo, redo and Delete change the model or selection
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === 'z') { event.preventDefault(); if (event.shiftKey) redo(); else undo(); }
      else if ((event.ctrlKey || event.metaKey) && key === 'y') { event.preventDefault(); redo(); }
      else if (event.key === 'Delete' && selected.length) { event.preventDefault(); removeSelected(); }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  });

  const editing = mode === 'edit' && Boolean(active);
  const selectedParts = active ? selected.map(id => active.model.parts.find(part => part.id === id)).filter((part): part is Part => Boolean(part)) : [];
  const single = selectedParts.length === 1 ? selectedParts[0]! : null;
  const sourceLabel = active ? sourceLabelOf(lang, active, providerLabel) : '';
  const handLine = handControlOn && handControl.status.state !== 'hidden' ? handControl.status : null;
  const tryOnLine = tryingOn ? {
    state: armTracking.status,
    text: armTracking.status === 'tracking' && !wornId ? FIT_UI[lang].status.noObject : FIT_UI[lang].status[armTracking.status],
    warning: armTracking.status.endsWith('-error'),
    stats: armTracking.stats,
  } : null;

  // ---- The full-screen workbench: panels, docks, framing and the little moments (workbench-ui Task 3) ----
  const titles = PANEL_TITLES[lang];
  const closeLabels = CLOSE_LABELS[lang];
  const titleOf = (id: PanelId): string => id === 'fit' ? FIT_UI[lang].panel.title : id === 'export' ? HUD_TEXT[lang].exportKit : titles[id];
  const dockProps = (id: Exclude<PanelId, 'export'>) => ({
    id, title: titleOf(id), closeLabel: closeLabels[id as keyof typeof closeLabels],
    focusOnOpen: focusId === id, onFocused: () => setFocusId(null), onClose: () => closePanel(id),
  });
  const toggles: HudToggle[] = [
    { id: 'agent', title: titles.agent, open: panels.agentExpanded },
    { id: 'create', title: titles.create, open: panels.open.has('create') },
    { id: 'voice', title: titles.voice, open: panels.open.has('voice') },
    ...(active && selected.length > 0 ? [{ id: 'part' as const, title: titles.part, open: panels.open.has('part') }] : []),
    ...(active ? [
      { id: 'objects' as const, title: titles.objects, open: panels.open.has('objects') },
      { id: 'joints' as const, title: titles.joints, open: panels.open.has('joints') },
      { id: 'printer' as const, title: titles.printer, open: panels.open.has('printer') },
    ] : []),
    { id: 'details', title: titles.details, open: panels.open.has('details') },
    ...(tryingOn ? [{ id: 'fit' as const, title: titleOf('fit'), open: panels.open.has('fit') }] : []),
    ...(handDebug ? [{ id: 'hand-debug' as const, title: titles['hand-debug'], open: panels.open.has('hand-debug') }] : []),
  ];
  const showStart = !active && !tryingOn;
  const demoDisabled = agentActive || atLimit;
  const working = Boolean(busy) || agent.status === 'running';
  const tone = working ? <WorkingLine lang={lang} />
    : camera === 'starting' ? <CameraLine lang={lang} kind="starting" />
    : moments.tone === 'snap' ? <SnapLine lang={lang} />
    : moments.tone === 'arrival' ? <ArrivalLine lang={lang} />
    : moments.tone === 'found' ? <CameraLine lang={lang} kind="found" /> : null;
  // The mascot (decision 15): its pose from the work, the camera, the moments, the worn fit and the idle startle.
  const [fitState, setFitState] = useState<string | null>(null);
  const [critterIdleMs] = useState(() => parseCritterIdle(window.location.search));
  const idlePop = useIdlePop({ blocked: working || mouseJoin.step !== 'off', handState: handControlOn ? handControl.status.state : null, idleMs: critterIdleMs });
  const critter = useCritterState({ working, cameraStarting: camera === 'starting', tone: moments.tone, fit: tryOnActive ? fitState : null, idlePop });
  const framingArea = () => {
    const free = freeArea(zoneRectsFromDom());
    return { left: free.left, top: free.top, width: rectWidth(free), height: rectHeight(free) };
  };
  const panelContent: Partial<Record<PanelId, ReactNode>> = {
    export: exportRequest && <Suspense key="export" fallback={<p className="notice" role="status">{DOCK_TEXT[lang].exportLoading}</p>}>
      <ExportDialog workspace={workspace} printer={printer} request={exportRequest} viewDirection={() => sceneRef.current?.viewDirection() ?? null} onClose={() => setExportRequest(null)} />
    </Suspense>,
    // The voice session stays mounted while the panel is closed: closing the panel must not stop a live session (voice R31 wiring).
    voice: <DockPanel key="voice" keepMounted open={panels.open.has('voice')} ownHeading={false} {...dockProps('voice')}>
      <VoicePanel voice={voice} lang={lang} />
    </DockPanel>,
    create: panels.open.has('create') && <DockPanel key="create" {...dockProps('create')}>
      <CreatePanel lang={lang} detailMode={detailMode} onDetailMode={changeDetailMode} agentActive={agentActive} hasActive={Boolean(active)} editing={editing} onMode={setMode}
        prompt={prompt} onPrompt={setPrompt} onGenerate={() => void generate()} instruction={instruction} onInstruction={setInstruction} onEdit={() => void edit()}
        selectedNames={selectedParts.map(part => part.name)} atLimit={atLimit} maxObjects={MAX_OBJECTS}
        error={renderUiText(error, lang)} retryKind={lastFailed.current} onRetry={() => void (lastFailed.current === 'edit' ? edit() : generate())} clarify={renderUiText(clarify, lang)} editSummary={editSummary}
        conflict={conflict ? { partNames: conflict.parts.map(part => part.name) } : null}
        onApplyConflict={() => { if (conflict) applyEdit(conflict.result.plan, conflict.result, conflict.startedAt, conflict.objectId); }}
        onKeepConflict={() => { setConflict(null); setMessage(ui(l => APP_TEXT[l].notice.keptMine)); }}
        pending={pending ? {
          // An explanation written before a language switch keeps its language and gets a note (design 6.2).
          explanation: pending.lang === lang ? pending.result.design.explanation : `${APP_TEXT[lang].language.explanationNote} ${pending.result.design.explanation}`,
          assumptions: pending.result.design.model?.assumptions ?? [],
        } : null}
        onAcceptPending={() => { if (pending) { applyResult(pending.result, pending.startedAt); setPending(null); } }}
        onCancelPending={() => { setPending(null); setMessage(ui(l => APP_TEXT[l].notice.cancelledPending)); }}
        service={service ? { configured: service.configured, providerLabel: providerLabel(service.provider), model: modelName(service.model, lang), reason: service.reason } : null}
        onRecheck={() => void refreshService()} />
    </DockPanel>,
    part: active && panels.open.has('part') && <DockPanel key="part" {...dockProps('part')}>
      <PartPanel lang={lang} partCount={active.model.parts.length} selectedParts={selectedParts} single={single} explode={explode} transformMode={transformMode} agentActive={agentActive} adjustError={renderUiText(adjustError, lang)}
        onUpdate={(id, patch) => updatePart(id, patch)} onTransformMode={update => setTransformMode(update)} onRemove={removeSelected}
        onDeselect={() => { selectInActive([]); setTransformMode(null); }} />
    </DockPanel>,
    objects: active && panels.open.has('objects') && <DockPanel key="objects" {...dockProps('objects')}>
      <ObjectPanel objects={workspace.objects} activeObjectId={workspace.activeObjectId} disabled={agentActive} error={renderUiText(objectError, lang)}
        onActivate={activateObject} onRename={renameObjectTo} onTransform={moveObject} onRemove={deleteObject} onMaterial={setObjectMaterial} />
    </DockPanel>,
    joints: active && panels.open.has('joints') && <DockPanel key="joints" {...dockProps('joints')}>
      <JointPanel rows={jointRowList} showJoints={showJoints} mouseJoin={mouseJoin} mouseNotice={mouseNotice} error={renderUiText(jointError, lang)} disabled={agentActive}
        openJointId={cardJointId} onToggleShow={() => setShowJoints(on => !on)} onOpen={id => { setOpenJointId(id); setCardError(null); }}
        onStart={startMouseJoin} onConfirmJoin={confirmMouseJoin} onNextPair={() => stepMouseJoin({ type: 'next-pair' })} onCancelJoin={() => stepMouseJoin({ type: 'cancel' })}>
        {cardModel && cardJointId && <JointCard model={cardModel} disabled={agentActive || mouseJoin.step !== 'off'} askDisabled={agentActive || Boolean(busy)} error={renderUiText(cardError, lang)} preview={previewState}
            onNeeds={change => changeJoint(cardJointId, (ws, joint) => onNeeds(ws, joint, change, printer), JOINT_NOTICES.method)}
            onMethod={kind => changeJoint(cardJointId, (ws, joint) => onMethod(joint, kind, recommendJoint(ws, cardJointId, printer)), JOINT_NOTICES.method)}
            onParam={param => changeJoint(cardJointId, (_ws, joint) => onParam(joint, param), JOINT_NOTICES.method)}
            onConfirm={() => changeJoint(cardJointId, () => onConfirm(), JOINT_NOTICES.confirmed)}
            onUseRecommendation={() => changeJoint(cardJointId, ws => onRecommendation(recommendJoint(ws, cardJointId, printer)[0]!), JOINT_NOTICES.method)}
            onRealign={() => commitJointChange(ws => realignJoint(ws, cardJointId), JOINT_NOTICES.realigned, setCardError)}
            onPreview={target => void togglePrintPreview(target)}
            onAskAgent={() => { stepMouseJoin({ type: 'cancel' }); void agent.run(cardModel.actions.askAgent); }}
            onRemove={() => removeJointById(cardJointId)}
            onClose={() => { setOpenJointId(null); setCardError(null); }} />}
      </JointPanel>
    </DockPanel>,
    printer: active && panels.open.has('printer') && <DockPanel key="printer" ownHeading={false} {...dockProps('printer')}>
      <PrinterPanel profile={printer} onChange={changePrinter} />
    </DockPanel>,
    details: panels.open.has('details') && <DockPanel key="details" {...dockProps('details')}>
      <DetailsPanel lang={lang} model={active?.model ?? null} sourceLabel={sourceLabel} providerModel={modelName(active?.providerModel ?? '', lang)} timing={timing} />
    </DockPanel>,
    // The fit session stays mounted while the panel is closed: it carries the wearing, which must not stop when the panel is dismissed.
    fit: tryingOn && <DockPanel key="fit" keepMounted open={panels.open.has('fit')} {...dockProps('fit')}>
      <FitSession store={fitStore} bodyFit={bodyFit} workspace={workspace} wornId={wornId} onWornChange={wearObject} armStatus={armTracking.status}
        card={fitCard} onFitSize={fitWornSize}
        cameraOn={camera === 'on'} pictureSide={armTracking.side} mirrored={mirrored} source={tracking.source} sample={armTracking.sample} videoRef={videoRef}
        badge={adjustBadge} bodyView={bodyView} debug={fitDebug} onClose={toggleTryOn} onFitState={setFitState} />
    </DockPanel>,
  };

  return <div className="workbench" data-layout={narrow ? 'narrow' : 'wide'} data-tray={active ? 'true' : 'false'} data-focus={focusOn ? 'true' : 'false'}>
    <div className={`viewport ${contrast ? 'high-contrast' : ''}`} data-testid="viewport">
      <video ref={videoRef} muted playsInline autoPlay className={`camera-video ${camera === 'on' && !cameraHidden ? 'visible' : ''} ${mirrored ? 'mirrored' : ''}`} data-mirrored={mirrored} data-image-hidden={cameraHidden} aria-label={APP_TEXT[lang].videoLabel} />
      <div className="viewport-shade" />
      <SceneViewport ref={sceneRef} labels={sceneLabels(lang)} objects={workspace.objects} activeObjectId={workspace.activeObjectId} selectedIds={selected} transformMode={agentActive || mouseJoin.step !== 'off' ? null : transformMode} explode={explode}
            joints={workspace.joints} marks={marks} showJoints={showJoints} joinPreview={joinPreview} printPreview={printPreviewProp}
            bodyView={tryOnActive ? bodyView : undefined} framingArea={framingArea}
            onPick={pick} onTransform={onTransform} onObjectMove={onObjectMove} workspace={workspace} onAssemble={onAssemble}
            onError={failure => {
              setRenderError(ui(l => sceneFailureText(failure, l))); setMessage(ui(l => APP_TEXT[l].notice.renderFailed));
              // Fall back to the last workspace that rendered (an empty one if nothing did yet).
              const fallback = lastRendered.current ?? (store.current().objects.length ? emptyWorkspace() : null);
              if (fallback && fallback !== store.current()) store.dispatch({ type: 'replace', next: fallback });
            }} onReady={() => {
            const now = store.current();
            const item = activeObject(now);
            if (!item) return;
            const first = lastRendered.current?.activeObjectId !== item.id;
            lastRendered.current = now;
            const timed = timingRef.current;
            if (timed && timed.objectId === item.id) { setTiming(performance.now() - timed.startedAt); timingRef.current = null; }
            if (first) setMessage(ui(l => item.source === 'demo' ? APP_TEXT[l].notice.demoReady : APP_TEXT[l].notice.draftReady));
          }} />
      {tryOnActive && <CardGuide bodyFit={bodyFit} />}
      {tryOnActive && <AdjustBadge ref={adjustBadge} />}
      {showStart && <StartMessage lang={lang} kind={demoKind} onKind={setDemoKind} onLoad={loadDemo} disabled={demoDisabled} />}
      <div className="orientation" aria-hidden="true"><span>Y</span><i />X <b>Z</b></div>
    </div>
    {moments.tone === 'arrival' && <ArrivalGlow animationKey={moments.arrivalKey} />}
    <Hud lang={lang}
      caption={active ? <ObjectCaption lang={lang} sourceLabel={sourceLabel} name={active.model.name} partCount={active.model.parts.length} selectedParts={selectedParts} objectCount={workspace.objects.length}
        tone={moments.tone === 'arrival' ? <ArrivalTag lang={lang} /> : null} /> : null}
      toggles={toggles} onToggle={togglePanel} languageSlot={<LanguageSwitch disabled={Boolean(busy) || agentActive} disabledReason={APP_TEXT[lang].language.disabledReason} />}
      camera={camera} onCamera={() => camera === 'off' ? void startCamera() : stopCamera()}
      tryOn={{ label: FIT_UI[lang].panel.toggle, pressed: tryingOn, disabled: (camera === 'starting' && !tryingOn) || agentActive, onToggle: toggleTryOn }}
      handsOn={handsOn} onHands={() => setHandsOn(on => !on)} focus={{ pressed: focusOn, onToggle: () => setFocusOn(on => !on) }} cameraHidden={cameraHidden} onHideVideo={() => setCameraHidden(hidden => !hidden)}
      contrast={contrast} onContrast={setContrast}
      canUndo={store.canUndo} canRedo={store.canRedo} onUndo={undo} onRedo={redo} agentActive={agentActive}
      hasActive={Boolean(active)} onZoomOut={() => sceneRef.current?.zoomOut()} onZoomIn={() => sceneRef.current?.zoomIn()} onResetView={() => sceneRef.current?.reset()}
      explode={explode} onExplodeToggle={() => setExplodeAmount(explode > 0 ? 0 : 1)} onExplodeAmount={setExplodeAmount}
      exportOpen={exportRequest !== null} exportDisabled={workspace.objects.length === 0} onExport={() => setExportRequest({ scope: 'workspace', objectId: null })}
      demo={{ show: !showStart, kind: demoKind, onKind: setDemoKind, onLoad: loadDemo, disabled: demoDisabled }} />
    <div className="docks">
      <aside className="dock dock-left" data-panel="agent" data-expanded={panels.agentExpanded} style={focusOn && !panels.agentExpanded ? { display: 'none' } : undefined}>
        <AgentPanel agent={agent} disabled={Boolean(busy)} expanded={panels.agentExpanded} onToggle={() => dispatchPanels({ type: 'agent', expanded: !panels.agentExpanded })} />
      </aside>
      <aside className="dock dock-right" aria-label={DOCK_TEXT[lang].rightLabel}>
        {DOCK_ORDER.map(id => panelContent[id] || null)}
      </aside>
    </div>
    <StatusBar lang={lang} message={renderUiText(message, lang)} busy={busy} elapsed={elapsed} onCancelRequest={() => { invalidateRequest(); setMessage(ui(l => APP_TEXT[l].notice.waitCancelled)); }}
      hand={handLine} tryOn={tryOnLine} cameraError={renderUiText(cameraError, lang)} renderError={renderUiText(renderError, lang)} tone={tone} cameraErrorTone={cameraError ? <CameraErrorLine lang={lang} /> : null} />
    <Critter state={critter} />
    {active && !focusOn && <PartList lang={lang} parts={active.model.parts} selectedIds={selected} agentActive={agentActive} onPick={(partId, additive) => pick(active.id, partId, additive)} />}
    {handControlOn && handDebug && panels.open.has('hand-debug') && <DockPanel floating ownHeading={false} {...dockProps('hand-debug')}>
      <HandDebugPanel source={tracking.source} debug={handControl.debug} minFps={minFps} lossMs={lossMs} />
    </DockPanel>}
    {handControlOn && <HandOverlay ref={overlayRef} />}
  </div>;
}
