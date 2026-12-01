import { DEMO_TEXT } from '../../shared/i18n/demo-bracelet';
import type { Lang } from '../../shared/i18n/lang';
import { HUD_TEXT, START_TEXT } from '../i18n/workbench-text';

export type DemoKind = 'concept' | 'bracelet';

interface Props {
  lang: Lang;
  kind: DemoKind;
  onKind: (kind: DemoKind) => void;
  onLoad: () => void;
  disabled: boolean;
  /** `start`: the empty workspace's button (named 載入示範模型); `hud`: the toolbar's, with the 非 AI 生成 tag inside the name. */
  place: 'start' | 'hud';
}

/**
 * The demo selector and the one 載入示範模型 button (requirement 25). Only one of the two places is on screen at a time,
 * so there is exactly one button and one selector.
 */
export function DemoEntry({ lang, kind, onKind, onLoad, disabled, place }: Props) {
  const picker = DEMO_TEXT[lang].picker;
  return <span className={`demo-entry demo-entry-${place}`}>
    <select className="demo-picker" aria-label={picker.label} value={kind} disabled={disabled} onChange={event => onKind(event.target.value as DemoKind)}>
      <option value="concept">{picker.concept}</option>
      <option value="bracelet">{picker.bracelet}</option>
    </select>
    {place === 'start'
      ? <button type="button" className="button ghost" onClick={onLoad} disabled={disabled}>{START_TEXT[lang].demo}</button>
      : <button type="button" className="button demo-button" onClick={onLoad} disabled={disabled}>{HUD_TEXT[lang].demo.load} <span>{HUD_TEXT[lang].demo.tag}</span></button>}
  </span>;
}
