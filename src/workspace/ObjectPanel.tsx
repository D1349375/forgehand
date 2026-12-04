import { MaterialIdSchema, type MaterialId } from '../../shared/materials';
import { MAX_OBJECTS, type ObjectTransform, type SceneObject } from '../../shared/workspace';
import { MATERIAL_OPTIONS } from '../joints/labels';
import { useLang } from '../i18n/LanguageProvider';
import { OBJECT_TEXT } from '../i18n/workspace';
import { NumberField } from '../ui/NumberField';
import { OBJECT_NAME_MAX, objectRows } from './object-panel';

const MM = 1000;
const AXES = ['x', 'y', 'z'] as const;

interface Props {
  objects: SceneObject[];
  activeObjectId: string | null;
  /** True while an agent run is active: every control is disabled. */
  disabled: boolean;
  /** A rename that was rejected, shown inside the panel (already in the current language). */
  error?: string;
  onActivate: (id: string) => void;
  onRename: (id: string, text: string) => void;
  onRemove: (id: string) => void;
  onTransform: (id: string, patch: { position?: ObjectTransform['position']; rotation?: ObjectTransform['rotation'] }) => void;
  /** The 材料 select: `null` is 未指定. */
  onMaterial: (id: string, material: MaterialId | null) => void;
}

/** The 物件 panel: switch, rename, set the material, move and delete the objects of the workspace. */
export function ObjectPanel({ objects, activeObjectId, disabled, error, onActivate, onRename, onRemove, onTransform, onMaterial }: Props) {
  const { lang } = useLang();
  const text = OBJECT_TEXT[lang];
  const rows = objectRows({ objects, activeObjectId });
  const active = objects.find(object => object.id === activeObjectId) ?? null;
  const vector = (label: string, key: 'position' | 'rotation', object: SceneObject) => {
    const value = object.transform[key];
    const config = key === 'position' ? { scale: MM, min: -100_000, max: 100_000, unit: 'mm' } : { scale: 1, min: -360, max: 360, unit: '°' };
    return <fieldset className="vector-field"><legend>{label}<small>{config.unit}</small></legend>
      {AXES.map(axis => <NumberField key={axis} label={`${label} ${axis.toUpperCase()}`} value={value[axis]} scale={config.scale} min={config.min} max={config.max} digits={1} disabled={disabled}
        onCommit={number => onTransform(object.id, { [key]: { ...value, [axis]: number } })} />)}
    </fieldset>;
  };
  return <section className="panel objects-panel" aria-label={text.region}>
    <div className="panel-heading"><span className="eyebrow">OBJECTS</span><span className="tag">{objects.length} / {MAX_OBJECTS}</span></div>
    <h2>{text.heading}</h2>
    <ul className="object-picker" aria-label={text.listLabel}>{rows.map(row => <li key={row.id}>
      <button type="button" aria-pressed={row.active} disabled={disabled} className={row.active ? 'selected' : ''} onClick={() => onActivate(row.id)}>
        <span>{row.name}<small>{text.parts({ n: row.partCount })}</small></span></button></li>)}</ul>
    {error && <p className="notice warning" role="alert">{error}</p>}
    {active && <div className="object-editor">
      <label className="text-field"><span>{text.nameLabel}</span><input key={`name-${active.id}-${active.model.name}`} defaultValue={active.model.name} aria-label={text.nameField} maxLength={OBJECT_NAME_MAX} disabled={disabled}
        onBlur={event => { onRename(active.id, event.target.value); event.target.value = active.model.name; }}
        onKeyDown={event => { if (event.key === 'Enter') (event.target as HTMLInputElement).blur(); }} /></label>
      <label className="text-field"><span>{text.materialLabel}</span><select aria-label={text.materialField} value={active.material ?? ''} disabled={disabled}
        onChange={event => { const parsed = MaterialIdSchema.safeParse(event.target.value); onMaterial(active.id, parsed.success ? parsed.data : null); }}>
        {MATERIAL_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
      {vector(text.vector.position, 'position', active)}
      {vector(text.vector.rotation, 'rotation', active)}
      <div className="button-group editor-actions"><button type="button" className="button danger" disabled={disabled} onClick={() => onRemove(active.id)}>{text.remove}</button></div>
    </div>}
  </section>;
}
