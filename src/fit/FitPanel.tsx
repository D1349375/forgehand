import { useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react';
import type { FitToBodyDetail } from '../../shared/agent';
import type { Closure, Placement, RingChoice } from '../../shared/body';
import { effectiveClearance } from '../../shared/fit';
import { CLEARANCE_PRESETS_MM, MEASURE_FRAMES, ROLL_MAX_DEG, ROLL_MIN_DEG, SLIDE_MAX_MM, SLIDE_MIN_MM, TILT_MAX_DEG, TILT_MIN_DEG } from '../../shared/fit-constants';
import { formatMm } from '../../shared/fit-text';
import { cameraErrorText, FIT_UI, lengthText, measuredText, sourceName, stateText, summaryLines } from '../../shared/i18n/fit';
import { useLang } from '../i18n/LanguageProvider';
import { calibrationDirection } from './card';
import { FitCard } from './FitCard';
import { dialModelOfEvaluation, FitDial } from './FitDial';
import type { StepKind, WaitReason } from './measure';
import { parseClearance, parseTape, type FitStore, type SidePreference, type TapeKey, type TapeUnit } from './store';
import type { BodyFitApi } from './useBodyFit';
import type { WearingApi } from './useWearing';

/** The fit state of R77: what the tracking and the worn object are doing for the fit session. */
export type FitPanelState = 'off' | 'loading' | 'searching' | 'worn' | 'error';

const STEP_KINDS: readonly StepKind[] = ['width', 'thickness', 'passage'];
const TAPE_KEYS: readonly TapeKey[] = ['circumferenceMm', 'widthMm', 'thicknessMm'];
const REASON_KEY: Record<WaitReason, 'noHand' | 'palm' | 'thumbUp' | 'flat' | 'still' | 'noMask'> = {
  'no-hand': 'noHand', palm: 'palm', 'thumb-up': 'thumbUp', flat: 'flat', still: 'still', 'no-mask': 'noMask',
};
const PLACEMENT_KEYS = ['slideMm', 'tiltDeg', 'rollDeg'] as const;
type PlacementKey = typeof PLACEMENT_KEYS[number];
/** Range, button step and unit of each placement value (R35). */
const PLACEMENT_FIELD: Record<PlacementKey, { min: number; max: number; step: number; unit: string; label: 'slide' | 'tilt' | 'roll' }> = {
  slideMm: { min: SLIDE_MIN_MM, max: SLIDE_MAX_MM, step: 1, unit: 'mm', label: 'slide' },
  tiltDeg: { min: TILT_MIN_DEG, max: TILT_MAX_DEG, step: 1, unit: '°', label: 'tilt' },
  rollDeg: { min: ROLL_MIN_DEG, max: ROLL_MAX_DEG, step: 5, unit: '°', label: 'roll' },
};

const unitText = (mm: number, unit: TapeUnit): string => String(unit === 'cm' ? Math.round(mm) / 10 : Math.round(mm * 10) / 10);
const ringValue = (ring: RingChoice | null): string => (ring === null ? 'auto' : ring.kind === 'part' ? `part:${ring.partId}` : `axis:${ring.axis}`);
const ringFromValue = (value: string): RingChoice | null => {
  if (value.startsWith('part:')) return { kind: 'part', partId: value.slice(5) };
  if (value.startsWith('axis:')) return { kind: 'axis', axis: value.slice(5) as 'x' | 'y' | 'z' };
  return null;
};

/** A number field with ± buttons for one placement value (R35); the draft is kept only while the field is being typed in. */
function PlacementField({ id, value, label, onChange, increase, decrease }: {
  id: PlacementKey; value: number; label: string; onChange: (value: number) => void; increase: string; decrease: string;
}) {
  const spec = PLACEMENT_FIELD[id];
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? String(Math.round(value * 10) / 10);
  const commit = () => {
    if (draft !== null) {
      const number = Number(draft.trim().replace(',', '.'));
      if (draft.trim() !== '' && Number.isFinite(number)) onChange(Math.min(spec.max, Math.max(spec.min, number)));
    }
    setDraft(null);
  };
  return <div className="fit-placement-row" data-testid={`fit-placement-${id}`}>
    <label>
      <span>{label}</span>
      <input inputMode="decimal" value={shown} aria-label={label} data-testid={`fit-placement-input-${id}`}
        onFocus={() => setDraft(String(Math.round(value * 10) / 10))} onChange={event => setDraft(event.target.value)} onBlur={commit}
        onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => { if (event.key === 'Enter') { event.preventDefault(); commit(); } }} />
      <small>{spec.unit}</small>
    </label>
    <button type="button" className="icon-button" aria-label={decrease} onClick={() => onChange(Math.max(spec.min, value - spec.step))}>−</button>
    <button type="button" className="icon-button" aria-label={increase} onClick={() => onChange(Math.min(spec.max, value + spec.step))}>+</button>
  </div>;
}

/**
 * The fit panel (R76): the worn object and side, the size source, the guided wrist measurement, the card calibration, the
 * tape input, the ring and its closure, the placement, the clearance, and the fit numbers with the dial. It takes
 * `{ store, bodyFit, wearing, ... }` only, so `workbench-ui` can mount it in its slot unchanged. The local resize button
 * 調整為合適尺寸 and the fit card belong to Task 6.
 */
export function FitPanel({ store, bodyFit, wearing, state, objectName, objects, onWornChange, onClose, card, onFitSize, children }: {
  store: FitStore;
  bodyFit: BodyFitApi;
  wearing: WearingApi;
  state: FitPanelState;
  objectName: string | null;
  /** The objects of the workspace, to wear another one. */
  objects: readonly { id: string; name: string }[];
  onWornChange: (objectId: string) => void;
  onClose: () => void;
  /** The latest fit card from the agent, shown under the fit numbers (body-fit R82). */
  card?: FitToBodyDetail | null;
  /**
   * 調整為合適尺寸 (body-fit R71): resizes the worn ring with the given ring part and effective clearance. Returns the message to
   * show when the resize does not apply, or null.
   */
  onFitSize?: (ringPartId: string, clearanceMm: number) => string | null;
  /** The debug line (`?fit=debug`), drawn under the panel's content. */
  children?: ReactNode;
}) {
  const { lang } = useLang();
  const text = FIT_UI[lang];
  const snapshot = useSyncExternalStore(store.subscribe, store.snapshot);
  const derived = store.derived();
  const { live } = bodyFit;
  const measurement = derived.measurement;
  const [unit, setUnit] = useState<TapeUnit>('mm');
  const [drafts, setDrafts] = useState<Record<TapeKey, string>>({ circumferenceMm: '', widthMm: '', thicknessMm: '' });
  const [errors, setErrors] = useState<Partial<Record<TapeKey, { min: number; max: number }>>>({});
  const [customDraft, setCustomDraft] = useState('');
  const [customInvalid, setCustomInvalid] = useState(false);
  const [sizeError, setSizeError] = useState('');

  const stepActive = live.step !== null;
  const cardActive = live.card !== 'off';
  const measured = STEP_KINDS.some(kind => snapshot.steps[kind] !== null);
  const dataStep = cardActive ? 'card' : live.step ? live.step.kind : snapshot.steps.width && snapshot.steps.thickness ? 'done' : 'idle';
  // The passage step is for a closed ring only (R21, R47): a ring that opens, or no ring at all, never needs the hand's width.
  const needsPassage = wearing.ringKind === 'closed' && snapshot.closure === 'closed';
  const steps = STEP_KINDS.filter(kind => kind !== 'passage' || needsPassage);
  const summary = wearing.summary;

  function commitTape(key: TapeKey) {
    const result = parseTape(key, drafts[key], unit);
    if (!result.ok) { setErrors(current => ({ ...current, [key]: { min: result.min, max: result.max } })); return; }
    setErrors(current => { const next = { ...current }; delete next[key]; return next; });
    store.setTape(key, result.mm);
    if (result.mm !== null) setDrafts(current => ({ ...current, [key]: unitText(result.mm!, unit) }));
  }
  function changeUnit(next: TapeUnit) {
    setUnit(next);
    setErrors({});
    const tape = store.snapshot().tape;
    setDrafts({
      circumferenceMm: tape.circumferenceMm === null ? '' : unitText(tape.circumferenceMm, next),
      widthMm: tape.widthMm === null ? '' : unitText(tape.widthMm, next),
      thicknessMm: tape.thicknessMm === null ? '' : unitText(tape.thicknessMm, next),
    });
  }
  function clearTape() {
    store.clearTape();
    setErrors({});
    setDrafts({ circumferenceMm: '', widthMm: '', thicknessMm: '' });
  }
  function commitCustom() {
    const mm = parseClearance(customDraft);
    if (mm === null) { setCustomInvalid(true); return; }
    setCustomInvalid(false);
    store.setClearanceCustom(mm);
  }
  const setPlacementValue = (key: PlacementKey) => (value: number) => store.setPlacement({ ...store.snapshot().placement, [key]: value } as Placement);
  const enterCommits = (commit: () => void) => (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') { event.preventDefault(); commit(); }
  };

  const sideText = !wearing.sideKnown ? text.panel.sideNone : wearing.side === 'left' ? text.panel.sideLeft : text.panel.sideRight;
  const tapeLabels: Record<TapeKey, string> = { circumferenceMm: text.tape.circumference, widthMm: text.tape.width, thicknessMm: text.tape.thickness };
  const step = live.step;
  const calibration = snapshot.calibration ? calibrationDirection(snapshot.calibration.k) : null;
  const delegateIsCpu = live.delegate === 'CPU';
  const sideChoices: readonly { value: SidePreference; label: string }[] = [
    { value: 'left', label: text.wear.sideLeftButton }, { value: 'right', label: text.wear.sideRightButton }, { value: 'auto', label: text.wear.sideAuto },
  ];
  const closureChoices: readonly { value: Closure; label: string }[] = [
    { value: 'closed', label: text.wear.closureClosed }, { value: 'open', label: text.wear.closureOpen }, { value: 'clasp', label: text.wear.closureClasp },
  ];
  const ringNote = wearing.ring === null ? '' : wearing.ring.ringPartId !== null
    ? text.wear.ringByPart({ name: wearing.partName(wearing.ring.ringPartId) }) : text.wear.ringByBody;
  const dial = wearing.evaluation && measurement ? dialModelOfEvaluation(wearing.evaluation, measurement) : null;
  // 調整為合適尺寸 (R71): only a tube or torus ring can be resized here; the agent handles any other shape.
  const ringPartId = wearing.ring?.ringPartId ?? null;
  const ringPart = ringPartId === null ? undefined : wearing.worn?.objects.flatMap(entry => entry.model.parts).find(part => part.id === ringPartId);
  const ringResizable = ringPart?.primitive === 'tube' || ringPart?.primitive === 'torus';
  const sizeDisabledTitle = wearing.worn === null || !measurement ? text.numbers.sizeNoMeasure : !ringResizable ? text.numbers.sizeNeedsAi : undefined;
  function fitSize() {
    if (!measurement || ringPartId === null || !ringResizable || !onFitSize) return;
    // The same clearance the fit uses (design 6.2): a closed ring that must pass the hand gets the larger of the two.
    const clearanceMm = effectiveClearance({
      clearanceMm: snapshot.clearance.mm,
      opens: wearing.evaluation?.analysis.opens ?? snapshot.closure !== 'closed',
      passageWidthMm: measurement.passage?.mm ?? null,
      wristCircumferenceMm: measurement.circumference.mm,
    });
    setSizeError(onFitSize(ringPartId, clearanceMm) ?? '');
  }

  return <section className="panel fit-panel" data-testid="fit-panel" aria-label={text.panel.title}
    data-fit-state={state} data-fit-source={derived.source} data-fit-step={dataStep} data-fit-summary={summary ? JSON.stringify(summary) : undefined}>
    <span className="eyebrow">BODY FIT</span>
    <h2>{text.panel.title}</h2>
    <dl className="fit-facts">
      <div><dt>{text.panel.object}</dt><dd data-testid="fit-object">{objectName ?? text.panel.noObject}</dd></div>
      <div><dt>{text.panel.side}</dt><dd data-testid="fit-side">{sideText}</dd></div>
    </dl>
    <div className="fit-section" data-testid="fit-wear">
      <h3>{text.wear.sideHeading}</h3>
      <div className="fit-choices" role="group" aria-label={text.wear.sideHeading}>
        {sideChoices.map(choice => <button key={choice.value} type="button" className={`button ${snapshot.sidePreference === choice.value ? 'active' : ''}`}
          aria-pressed={snapshot.sidePreference === choice.value} onClick={() => store.setSidePreference(choice.value)}>{choice.label}</button>)}
      </div>
      {objects.length > 1 && <label className="fit-unit">{text.wear.objectLabel}
        <select value={wearing.wornId ?? ''} aria-label={text.wear.objectLabel} data-testid="fit-object-select" onChange={event => onWornChange(event.target.value)}>
          {objects.map(object => <option key={object.id} value={object.id}>{object.name}</option>)}
        </select>
      </label>}
    </div>

    <div className="fit-section" data-testid="fit-source">
      <h3>{text.source.heading}</h3>
      <p>{text.source.current({ source: measurement ? sourceName(lang, derived.source) : snapshot.calibration ? sourceName(lang, 'card') : text.source.none })}</p>
    </div>

    <div className="fit-section" data-testid="fit-measure">
      <h3>{text.measure.heading}</h3>
      {snapshot.segmenter === 'loading' && <p className="fit-note" role="status">{text.measure.segmenterLoading}</p>}
      {snapshot.segmenter === 'error' && <p className="fit-note warning" role="alert">{text.measure.segmenterError}</p>}
      {delegateIsCpu && <p className="fit-note">{text.measure.cpu}</p>}
      <ol className="fit-steps">
        {steps.map(kind => {
          const running = step?.kind === kind;
          const copy = text.measure[kind];
          const result = snapshot.steps[kind];
          return <li key={kind} className={running ? 'running' : ''} data-testid={`fit-step-${kind}`} data-done={result ? 'true' : 'false'}>
            <div className="fit-step-head">
              <strong>{copy.title}</strong>
              <button type="button" className="button" disabled={(stepActive && !running) || cardActive || state === 'off'}
                onClick={() => (running ? bodyFit.stopStep() : bodyFit.startStep(kind))}>{running ? text.measure.stop : copy.button}</button>
            </div>
            {kind === 'passage' && !running && <p className="fit-note">{text.measure.passage.note}</p>}
            {running && step && <div className="fit-step-body" role="status" aria-live="polite" data-testid="fit-step-status" data-phase={step.state.phase}>
              <p>{copy.instruction}</p>
              {step.state.phase === 'waiting' && <p className="fit-reason" data-reason={step.state.reason}>{text.measure.reason[REASON_KEY[step.state.reason]]}</p>}
              {(step.state.phase === 'waiting' || step.state.phase === 'recording') && <>
                <progress max={MEASURE_FRAMES} value={step.state.accepted} aria-label={text.measure.progress({ n: step.state.accepted, total: MEASURE_FRAMES })} />
                <span className="small-muted">{text.measure.progress({ n: step.state.accepted, total: MEASURE_FRAMES })}</span>
              </>}
            </div>}
          </li>;
        })}
      </ol>
      {!needsPassage && wearing.wornId !== null && <p className="fit-note" data-testid="fit-passage-skipped">{text.measure.passage.skipped}</p>}
      {live.unstable && <p className="fit-note warning" role="alert" data-testid="fit-unstable">{text.measure.unstable}</p>}
      {measurement && <div className="fit-result" data-testid="fit-result">
        <p>{text.measure.result({ width: lengthText(measurement.width), thickness: lengthText(measurement.thickness), circumference: measuredText(lang, measurement.circumference) })}</p>
        {measurement.thicknessAssumed && <p className="fit-note">{text.measure.thicknessAssumed}</p>}
        {measurement.passage && <p>{text.measure.passageResult({ value: measuredText(lang, measurement.passage) })}</p>}
      </div>}
      {measured && <button type="button" className="text-button" disabled={stepActive || cardActive}
        onClick={() => { store.clearSteps(); bodyFit.startStep('width'); }}>{text.measure.again}</button>}
    </div>

    <div className="fit-section" data-testid="fit-card">
      <h3>{text.card.heading}</h3>
      {cardActive
        ? <p className="fit-note" role="status">{live.card === 'aiming' ? text.card.instruction : text.card.frozenHelp}</p>
        : <>
          <button type="button" className="button" disabled={!live.tracking || stepActive || state === 'off'} onClick={() => bodyFit.startCard()}>{text.card.start}</button>
          {!live.tracking && <p className="fit-note">{text.card.needHand}</p>}
        </>}
      {calibration && !cardActive && <div data-testid="fit-calibration">
        <p>{calibration.direction === 'same' ? text.card.same : calibration.direction === 'bigger' ? text.card.biggerBy({ percent: calibration.percent }) : text.card.smallerBy({ percent: calibration.percent })}</p>
        <button type="button" className="text-button" onClick={() => store.setCalibration(null)}>{text.card.clear}</button>
      </div>}
    </div>

    <div className="fit-section" data-testid="fit-tape">
      <h3>{text.tape.heading}</h3>
      <label className="fit-unit">{text.tape.unit}
        <select value={unit} aria-label={text.tape.unit} onChange={event => changeUnit(event.target.value as TapeUnit)}>
          <option value="mm">mm</option>
          <option value="cm">cm</option>
        </select>
      </label>
      {TAPE_KEYS.map(key => <div key={key} className={`fit-field ${errors[key] ? 'invalid' : ''}`}>
        <label>
          <span>{tapeLabels[key]}</span>
          <input inputMode="decimal" value={drafts[key]} aria-label={tapeLabels[key]} aria-invalid={Boolean(errors[key])} data-testid={`fit-tape-${key}`}
            onChange={event => setDrafts(current => ({ ...current, [key]: event.target.value }))} onBlur={() => commitTape(key)} onKeyDown={enterCommits(() => commitTape(key))} />
        </label>
        {errors[key] && <p className="fit-note warning" role="alert">{text.tape.range({ min: errors[key]!.min, max: errors[key]!.max })}</p>}
      </div>)}
      {derived.tapeInconsistent && <p className="fit-note warning" role="alert">{text.tape.inconsistent}</p>}
      {derived.cameraError && <p className="fit-note" data-testid="fit-camera-error">{cameraErrorText(lang, derived.cameraError.cameraMm, derived.cameraError.tapeMm, derived.cameraError.cameraSource)}</p>}
      {(snapshot.tape.circumferenceMm !== null || snapshot.tape.widthMm !== null || snapshot.tape.thicknessMm !== null) &&
        <button type="button" className="text-button" onClick={clearTape}>{text.tape.clear}</button>}
    </div>

    <div className="fit-section" data-testid="fit-ring">
      <h3>{text.wear.ringHeading}</h3>
      <label className="fit-unit">{text.wear.ringLabel}
        <select value={ringValue(snapshot.ring)} aria-label={text.wear.ringLabel} data-testid="fit-ring-select" disabled={wearing.worn === null}
          onChange={event => store.setRing(ringFromValue(event.target.value))}>
          <option value="auto">{text.wear.ringAuto}</option>
          {wearing.candidates.map(candidate => <option key={candidate.partId} value={`part:${candidate.partId}`}>{wearing.partName(candidate.partId)}</option>)}
          <option value="axis:x">{text.wear.ringAxisX}</option>
          <option value="axis:y">{text.wear.ringAxisY}</option>
          <option value="axis:z">{text.wear.ringAxisZ}</option>
        </select>
      </label>
      {ringNote && <p className="fit-note" data-testid="fit-ring-note">{ringNote}</p>}
      <h3>{text.wear.closureHeading}</h3>
      <div className="fit-choices" role="group" aria-label={text.wear.closureHeading}>
        {closureChoices.map(choice => <button key={choice.value} type="button" className={`button ${snapshot.closure === choice.value ? 'active' : ''}`}
          aria-pressed={snapshot.closure === choice.value} disabled={wearing.ringKind === 'none'} onClick={() => store.setClosure(choice.value)}>{choice.label}</button>)}
      </div>
      {wearing.ringKind === 'none' && wearing.worn !== null && <p className="fit-note">{text.wear.closureDisabled}</p>}
    </div>

    <div className="fit-section" data-testid="fit-placement">
      <h3>{text.wear.placementHeading}</h3>
      {PLACEMENT_KEYS.map(key => <PlacementField key={key} id={key} value={snapshot.placement[key]} label={text.wear[PLACEMENT_FIELD[key].label]}
        increase={text.wear.increase({ name: text.wear[PLACEMENT_FIELD[key].label] })} decrease={text.wear.decrease({ name: text.wear[PLACEMENT_FIELD[key].label] })}
        onChange={setPlacementValue(key)} />)}
      <button type="button" className="text-button" onClick={() => store.resetPlacement()}>{text.wear.reset}</button>
      <p className="small-muted">{text.wear.handHint}</p>
    </div>

    <div className="fit-section" data-testid="fit-clearance">
      <h3>{text.clearance.heading}</h3>
      <div className="fit-choices" role="group" aria-label={text.clearance.heading}>
        {(['snug', 'comfort', 'loose'] as const).map(preset => <button key={preset} type="button" className={`button ${snapshot.clearance.preset === preset ? 'active' : ''}`}
          aria-pressed={snapshot.clearance.preset === preset} onClick={() => store.setClearancePreset(preset)}>{text.clearance[preset]} <small>{text.clearance.value({ mm: String(CLEARANCE_PRESETS_MM[preset]) })}</small></button>)}
        <button type="button" className={`button ${snapshot.clearance.preset === 'custom' ? 'active' : ''}`} aria-pressed={snapshot.clearance.preset === 'custom'}
          onClick={() => { setCustomDraft(formatMm(snapshot.clearance.mm)); store.setClearanceCustom(snapshot.clearance.mm); }}>{text.clearance.custom}</button>
      </div>
      {snapshot.clearance.preset === 'custom' && <label className={`fit-field ${customInvalid ? 'invalid' : ''}`}>
        <span>{text.clearance.customLabel}</span>
        <input inputMode="decimal" value={customDraft} aria-label={text.clearance.customLabel} aria-invalid={customInvalid}
          onChange={event => setCustomDraft(event.target.value)} onBlur={commitCustom} onKeyDown={enterCommits(commitCustom)} />
      </label>}
      <p className="small-muted">{text.clearance.help}</p>
    </div>

    <div className="fit-section" data-testid="fit-numbers">
      <h3>{text.numbers.heading}</h3>
      {wearing.worn === null ? <p className="fit-note">{text.panel.needObject}</p>
        : !measurement ? <p className="fit-note" data-testid="fit-not-measured">{text.numbers.notMeasured}</p>
        : summary && <>
          <p data-testid="fit-state-label" data-state={summary.state}><strong>{text.numbers.stateLabel}</strong> {stateText(lang, summary.state)}</p>
          <ul className="fit-lines" data-testid="fit-lines">{summaryLines(lang, summary).map(line => <li key={line}>{line}</li>)}</ul>
          {dial && <FitDial model={dial} summary={summary} lang={lang} />}
        </>}
      <button type="button" className="button" data-testid="fit-size" disabled={sizeDisabledTitle !== undefined || !onFitSize}
        title={sizeDisabledTitle} onClick={fitSize}>{text.numbers.sizeButton}</button>
      {!ringResizable && wearing.worn !== null && measurement !== null && <p className="small-muted" data-testid="fit-size-hint">{text.numbers.sizeHint}</p>}
      {sizeError && <p className="fit-note" role="alert" data-testid="fit-size-error">{sizeError}</p>}
      {card && <FitCard card={card} />}
    </div>

    <button type="button" className="button" onClick={onClose}>{text.panel.end}</button>
    <p className="small-muted">{text.panel.note}</p>
    {children}
  </section>;
}
