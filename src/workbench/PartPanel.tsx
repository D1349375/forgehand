import type { ReactNode } from 'react';
import type { Lang } from '../../shared/i18n/lang';
import type { Part } from '../../shared/model';
import type { TransformMode, Vector } from '../scene/SceneViewport';
import { PART_TEXT } from '../i18n/workbench-text';
import { NumberField } from '../ui/NumberField';

const MM = 1000;

export interface PartPanelProps {
  lang: Lang;
  partCount: number;
  selectedParts: readonly Part[];
  /** The one selected part, or null for none or several. */
  single: Part | null;
  /** The exploded-view amount: above 0 the drag handles are off. */
  explode: number;
  transformMode: TransformMode;
  agentActive: boolean;
  adjustError: string;
  onUpdate: (id: string, patch: Partial<Part>) => void;
  onTransformMode: (update: (mode: TransformMode) => TransformMode) => void;
  onRemove: () => void;
  onDeselect: () => void;
  /** The slot `design-fidelity` fills with its fit-check notices (requirement 11). */
  notices?: ReactNode;
}

/** The 零件 panel: today's part editor, moved. The part list itself is the tray at the bottom. */
export function PartPanel(props: PartPanelProps) {
  const text = PART_TEXT[props.lang];
  const { single, selectedParts, agentActive, explode, transformMode } = props;
  const vector = (label: string, value: Vector, key: 'dimensions' | 'position' | 'rotation') => {
    const config = key === 'rotation' ? { scale: 1, min: -360, max: 360, digits: 1, unit: '°' }
      : key === 'dimensions' ? { scale: MM, min: 1, max: 100_000, digits: 1, unit: 'mm' } : { scale: MM, min: -100_000, max: 100_000, digits: 1, unit: 'mm' };
    return <fieldset className="vector-field"><legend>{label}<small>{config.unit}</small></legend>
      {(['x', 'y', 'z'] as const).map(axis => <NumberField key={axis} label={`${label} ${axis.toUpperCase()}`} value={value[axis]} scale={config.scale} min={config.min} max={config.max} digits={config.digits} disabled={agentActive}
        onCommit={number => single && props.onUpdate(single.id, { [key]: { ...value, [axis]: number } } as Partial<Part>)} />)}
    </fieldset>;
  };
  return <section className="panel parts-panel" aria-label={text.region}>
    <div className="panel-heading"><span className="eyebrow">{text.eyebrow}</span><span className="tag">{text.count({ n: props.partCount })}</span></div>
    <h2>{text.heading}</h2>
    {!selectedParts.length && <p className="small-muted">{text.hint}</p>}
    {props.adjustError && <p className="notice warning" role="alert">{props.adjustError}</p>}
    {single && <div className="part-editor" data-testid="part-editor">
      <div className="editor-row"><label className="text-field"><span>{text.nameText}</span><input key={`name-${single.id}-${single.name}`} defaultValue={single.name} aria-label={text.nameLabel} maxLength={500} disabled={agentActive}
        onBlur={event => { const value = event.target.value.trim(); if (value && value !== single.name) props.onUpdate(single.id, { name: value }); else event.target.value = single.name; }}
        onKeyDown={event => { if (event.key === 'Enter') (event.target as HTMLInputElement).blur(); }} /></label>
        <label className="color-field"><span>{text.colorText}</span><input type="color" aria-label={text.colorLabel} disabled={agentActive} value={single.color.toLowerCase()} onChange={event => props.onUpdate(single.id, { color: event.target.value })} /></label></div>
      <p className="small-muted">{text.info({ primitive: single.primitive, role: single.role === 'interior' ? text.roleInterior : text.roleExterior, base: single.parentId ? text.baseParent : text.baseOrigin })}</p>
      {vector(text.dimensions, single.dimensions, 'dimensions')}
      {vector(text.position, single.position, 'position')}
      {vector(text.rotation, single.rotation, 'rotation')}
      <div className="button-group editor-actions">
        <button type="button" disabled={explode > 0 || agentActive} className={`button ${transformMode === 'translate' ? 'active' : ''}`} aria-pressed={transformMode === 'translate'} onClick={() => props.onTransformMode(mode => mode === 'translate' ? null : 'translate')}>{text.dragMove}</button>
        <button type="button" disabled={explode > 0 || agentActive} className={`button ${transformMode === 'rotate' ? 'active' : ''}`} aria-pressed={transformMode === 'rotate'} onClick={() => props.onTransformMode(mode => mode === 'rotate' ? null : 'rotate')}>{text.dragRotate}</button>
      </div>
      {explode > 0 && <p className="small-muted">{text.exploded}</p>}
    </div>}
    {props.notices}
    {selectedParts.length > 0 && <div className="button-group editor-actions">
      <button type="button" className="button danger" disabled={agentActive} onClick={props.onRemove}>{selectedParts.length > 1 ? text.deleteMany({ n: selectedParts.length }) : text.deleteOne}</button>
      <button type="button" className="text-button" disabled={agentActive} onClick={props.onDeselect}>{text.deselect}</button>
    </div>}
  </section>;
}
