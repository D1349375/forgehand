import { DEFAULT_PRINTER_PROFILE, type PrinterProfile } from '../../shared/printer';
import { useLang } from '../i18n/LanguageProvider';
import { JOINT_UI_TEXT } from '../i18n/joints';
import { PRINTER_TEXT } from '../i18n/workbench-text';
import { NumberField } from '../ui/NumberField';

interface Props {
  profile: PrinterProfile;
  onChange: (profile: PrinterProfile) => void;
}

/** The five fields: name, key, allowed range (the same as `PrinterProfileSchema`). */
const FIELDS: ReadonlyArray<{ key: keyof PrinterProfile; min: number; max: number }> = [
  { key: 'slidingFit', min: 0, max: 1 },
  { key: 'pressFit', min: 0, max: 0.5 },
  { key: 'holeCompensation', min: 0, max: 1 },
  { key: 'depthAllowance', min: 0, max: 1 },
  { key: 'petgExtra', min: 0, max: 0.5 },
];

const sameProfile = (a: PrinterProfile, b: PrinterProfile) => FIELDS.every(field => a[field.key] === b[field.key]);

/**
 * 列印設定 (requirement 19): the printer's tolerances in millimetres. A change applies at once to every
 * hole, marker and check, and is stored in the browser by the caller. Not an undo step.
 */
export function PrinterPanel({ profile, onChange }: Props) {
  const { lang } = useLang();
  const text = JOINT_UI_TEXT[lang].printer;
  return <div className="panel printer-panel" aria-label={text.label} data-testid="printer-panel">
    <span className="tag printer-tag">{PRINTER_TEXT[lang].tag}</span>
    <div className="printer-fields">
      {FIELDS.map(field => <NumberField key={field.key} label={text.fields[field.key as keyof typeof text.fields]} value={profile[field.key]} min={field.min} max={field.max} digits={2}
        onCommit={value => onChange({ ...profile, [field.key]: value })} />)}
    </div>
    <p className="small-muted">{text.note}</p>
    <button type="button" className="button" disabled={sameProfile(profile, DEFAULT_PRINTER_PROFILE)} onClick={() => onChange({ ...DEFAULT_PRINTER_PROFILE })}>{text.restore}</button>
  </div>;
}
