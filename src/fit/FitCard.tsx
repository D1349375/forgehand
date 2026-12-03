import type { FitToBodyDetail } from '../../shared/agent';
import type { FitSummary } from '../../shared/body';
import { FIT_UI, stateText, summaryLines } from '../../shared/i18n/fit';
import type { Lang } from '../../shared/i18n/lang';
import { useLang } from '../i18n/LanguageProvider';
/**
 * The agent's fit result (body-fit R69, R82): the state and the numbers before and after the change, and the agent's message.
 * It shows the numbers only. The fit dial needs the inner profile of the ring, which a fit summary does not carry.
 */
export function FitCard({ card }: { card: FitToBodyDetail }) {
  const { lang } = useLang();
  const text = FIT_UI[lang].numbers;
  // "fit-card" is taken by the card calibration section, so the agent's card has its own test id.
  return <section className="fit-section fit-card" data-testid="agent-fit-card">
    <h4>{text.cardHeading}</h4>
    <FitCardColumn lang={lang} label={text.cardBefore} summary={card.before} testId="fit-card-before" notApplied={text.cardNotApplied} />
    <FitCardColumn lang={lang} label={text.cardAfter} summary={card.after} testId="fit-card-after" notApplied={text.cardNotApplied} />
    <p className="small-muted" data-testid="fit-card-message">{card.message}</p>
  </section>;
}
function FitCardColumn({ lang, label, summary, testId, notApplied }: {
  lang: Lang; label: string; summary: FitSummary | null; testId: string; notApplied: string;
}) {
  return <div className="fit-card-column" data-testid={testId}>
    <p><strong>{label}</strong></p>
    {summary ? <>
      <p data-state={summary.state}>{stateText(lang, summary.state)}</p>
      <ul className="fit-lines">{summaryLines(lang, summary).map((line, index) => <li key={index}>{line}</li>)}</ul>
    </> : <p className="fit-note">{notApplied}</p>}
  </div>;
}
