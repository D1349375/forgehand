import type { Lang } from '../../shared/i18n/lang';
import { START_TEXT } from '../i18n/workbench-text';
import { DemoEntry, type DemoKind } from './DemoEntry';
import { StartLine, StartPupil } from './moments';

interface Props {
  lang: Lang;
  kind: DemoKind;
  onKind: (kind: DemoKind) => void;
  onLoad: () => void;
  disabled: boolean;
}

/** The empty workspace's message (requirement 5): the start text, the one 載入示範模型 button and the privacy line. */
export function StartMessage({ lang, kind, onKind, onLoad, disabled }: Props) {
  const text = START_TEXT[lang];
  return <div className="start-message">
    <div className="reticle"><span /><i /><StartPupil /></div>
    <h2>{text.heading}</h2>
    <p className="start-description">{text.line1}<br />{text.line2}</p>
    <StartLine lang={lang} />
    <DemoEntry lang={lang} place="start" kind={kind} onKind={onKind} onLoad={onLoad} disabled={disabled} />
    <p className="start-privacy">{text.privacy}</p>
  </div>;
}
