import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { ExportScope } from '../../shared/export-plan';
import type { Lang } from '../../shared/i18n/lang';
import type { PrinterProfile } from '../../shared/printer';
import type { Workspace } from '../../shared/workspace';
import { loadManifold } from '../print/manifold';
import type { Vector } from '../scene/SceneViewport';
import { useLang } from '../i18n/LanguageProvider';
import { EXPORT_TEXT } from '../i18n/export';
import {
  fileRows, formatKb, problemBanner, sameSnapshot, scopeChoiceVisible, snapshotKey, summaryLines, type SnapshotKey,
} from './dialog-model';
import { downloadBytes } from './download';
import type { ExportFinding } from './findings';
import { explodedLayout, renderKitImage } from './kit-image';
import { kitZip, prepareKit, type PreparedKit } from './prepare';
/**
 * The export dialog (requirements 2, 14 to 15, 18, 20 to 22, 51 to 54, design 7.3). It is not modal: the scene stays
 * visible and usable. It prepares the kit once per snapshot of the workspace, scope, printer profile and language, shows
 * the summary and the findings, and downloads bytes that already exist. This module is loaded lazily (`React.lazy`).
 */
interface Props {
  workspace: Workspace;
  printer: PrinterProfile;
  request: ExportScope;
  /** The direction from the view's target to its camera, or null before the view exists. */
  viewDirection: () => Vector | null;
  onClose: () => void;
}
type Phase =
  | { state: 'preparing'; done: number; total: number }
  | { state: 'ready'; kit: PreparedKit; exportedAt: Date; key: SnapshotKey }
  | { state: 'failed' };
const ICONS = { error: '⛔', warning: '⚠', info: 'ℹ' } as const;
const yieldNow = () => new Promise<void>(resolve => setTimeout(resolve, 0));
const basename = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const isAbort = (error: unknown) => error instanceof DOMException && error.name === 'AbortError';
/** The snapshot of this render, or null when the scope cannot be resolved (an empty workspace, a removed object). Equal snapshots share one object. */
function useSnapshot(workspace: Workspace, scope: ExportScope, profile: PrinterProfile, lang: Lang): SnapshotKey | null {
  const previous = useRef<SnapshotKey | null>(null);
  let next: SnapshotKey | null;
  try { next = snapshotKey(workspace, scope, profile, lang); } catch { next = null; }
  if (next && previous.current && sameSnapshot(previous.current, next)) next = previous.current;
  previous.current = next;
  return next;
}
function FindingItem({ finding, words }: { finding: ExportFinding; words: Record<ExportFinding['severity'], string> }) {
  return <li className={`finding ${finding.severity}`} data-code={finding.code}>
    <span className="finding-icon" aria-hidden="true">{ICONS[finding.severity]}</span>
    <span className="finding-word">{words[finding.severity]}</span>
    <span>{finding.message}</span>
  </li>;
}
export default function ExportDialog({ workspace, printer, request, viewDirection, onClose }: Props) {
  const { lang } = useLang();
  const text = EXPORT_TEXT[lang].dialog;
  const [scope, setScope] = useState<ExportScope>(request);
  const [phase, setPhase] = useState<Phase>({ state: 'preparing', done: 0, total: 0 });
  const [notice, setNotice] = useState('');
  const section = useRef<HTMLElement>(null);
  /** The snapshot of the last run, to tell a change from the first run (and from React's second run of the effect). */
  const lastRun = useRef<SnapshotKey | null>(null);
  /** The scope select changed the snapshot: that is not a change of the workspace, so it gets no notice. */
  const scopeEdit = useRef(false);
  const snapshot = useSnapshot(workspace, scope, printer, lang);
  // A new request (the agent asks again while the dialog is open) replaces the scope.
  useEffect(() => setScope(request), [request]);
  // The dialog is the first panel of the control column: focus brings it into view and lets Esc reach it.
  useEffect(() => { section.current?.focus(); }, []);
  useEffect(() => { if (!snapshot) onClose(); }, [snapshot]);
  useEffect(() => {
    if (!snapshot) return;
    const controller = new AbortController();
    const { signal } = controller;
    // A switch of language is not a change of the workspace either: the kit is only prepared again (english-ui R31).
    const changed = lastRun.current !== null && lastRun.current !== snapshot && !scopeEdit.current && lastRun.current.lang === snapshot.lang;
    lastRun.current = snapshot;
    scopeEdit.current = false;
    setNotice(changed ? text.changed : '');
    setPhase({ state: 'preparing', done: 0, total: 0 });
    const exportedAt = new Date();
    const view = viewDirection();
    prepareKit({
      workspace, scope, profile: printer, exportedAt, signal, yieldNow, loadManifold, lang: snapshot.lang,
      onProgress: (done, total) => { if (!signal.aborted) setPhase({ state: 'preparing', done, total }); },
      renderImage: (scoped, steps) => renderKitImage(scoped, explodedLayout(scoped, steps), view),
      writeGlb: async objects => (await import('./glb')).writeGlb(objects),
    }).then(kit => {
      if (signal.aborted) return;
      setNotice('');
      setPhase({ state: 'ready', kit, exportedAt, key: snapshot });
    }, (error: unknown) => {
      // Nothing about the failure is shown or logged (requirement 54).
      if (signal.aborted || isAbort(error)) return;
      setPhase({ state: 'failed' });
    });
    return () => controller.abort();
  }, [snapshot]);
  // A kit built for an older snapshot is never offered: the render between a change and the new run shows the preparing state.
  const shown: Phase = phase.state === 'ready' && phase.key !== snapshot ? { state: 'preparing', done: 0, total: 0 } : phase;
  const kit = shown.state === 'ready' ? shown.kit : null;
  const rows = kit ? fileRows(kit, lang) : [];
  const banner = kit ? problemBanner(kit.findings, lang) : null;
  const important = kit ? kit.findings.filter(finding => finding.severity !== 'info') : [];
  const hints = kit ? kit.findings.filter(finding => finding.severity === 'info') : [];
  const showScope = scopeChoiceVisible(workspace) || scope.scope === 'assembly';
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    onClose();
  };
  const downloadFile = (path: string) => {
    const file = kit?.files.find(entry => entry.path === path);
    if (file) downloadBytes(basename(file.path), file.bytes, file.mime);
  };
  return <section ref={section} tabIndex={-1} className="panel export-dialog" role="dialog" aria-label={text.label} data-testid="export-dialog" onKeyDown={onKeyDown}
    data-export-state={shown.state}
    data-export-files={JSON.stringify(rows.map(({ path, bytes }) => ({ path, bytes })))}
    data-export-findings={JSON.stringify(kit ? kit.findings.map(finding => finding.code) : [])}
    data-export-image={kit ? (kit.imageMissing ? 'missing' : 'ok') : undefined}>
    <div className="panel-heading"><span className="eyebrow">EXPORT KIT</span></div>
    <h2>{text.label}</h2>
    {showScope && <div className="text-field export-scope">
      <label htmlFor="export-scope">{text.scopeLabel}</label>
      <select id="export-scope" value={scope.scope} onChange={event => {
        scopeEdit.current = true;
        setScope({ scope: event.target.value === 'assembly' ? 'assembly' : 'workspace', objectId: null });
      }}>
        <option value="workspace">{text.scopeWorkspace}</option>
        <option value="assembly">{text.scopeAssembly}</option>
      </select>
    </div>}
    {notice && <p className="notice info" role="status">{notice}</p>}
    {shown.state === 'preparing' && <div className="export-progress" role="status">
      <p>{text.progress({ done: shown.done, total: shown.total })}</p>
      <progress max={Math.max(shown.total, 1)} value={shown.done} />
      <button type="button" className="text-button" onClick={onClose}>{text.stop}</button>
    </div>}
    {shown.state === 'failed' && <p className="notice warning" role="alert">{text.failed}</p>}
    {kit && <>
      <div className="export-summary">{summaryLines(kit, lang).map(line => <p key={line}>{line}</p>)}</div>
      {important.length > 0 && <ul className="export-findings" aria-label={text.checks}>{important.map((finding, index) => <FindingItem key={`${finding.code}-${index}`} finding={finding} words={text.words} />)}</ul>}
      {hints.length > 0 && <details className="export-hints">
        <summary>{text.hints({ n: hints.length })}</summary>
        <ul className="export-findings">{hints.map((finding, index) => <FindingItem key={`${finding.code}-${index}`} finding={finding} words={text.words} />)}</ul>
      </details>}
      {banner && <p className="notice export-banner" role="status">{banner}</p>}
      {kit.imageMissing && <p className="notice info">{text.imageMissing}</p>}
      <button type="button" className="button primary" onClick={() => shown.state === 'ready' && downloadBytes(kit.zipName, kitZip(kit, shown.exportedAt), 'application/zip')}>{text.download}</button>
      <ul className="export-files" aria-label={text.files}>{rows.map(row => <li key={row.path}>
        <span className="export-path">{row.path}</span>
        <span className="small-muted">{formatKb(row.bytes)}</span>
        <button type="button" className="text-button" onClick={() => downloadFile(row.path)}>{row.label}</button>
      </li>)}</ul>
    </>}
    <button type="button" className="button export-close" onClick={onClose}>{text.close}</button>
  </section>;
}
