import type { ReactNode, Ref } from 'react';
import type { Lang } from '../../shared/i18n/lang';
import { HUD_TEXT } from '../i18n/workbench-text';
import { DemoEntry, type DemoKind } from './DemoEntry';
import type { PanelId } from './panels';

/** One panel toggle of the first row (requirement 15). `id` is `agent` for the left dock's expand and collapse. */
export interface HudToggle { id: PanelId | 'agent'; title: string; open: boolean }

export interface HudProps {
  lang: Lang;
  rootRef?: Ref<HTMLElement>;
  /** The object caption (`ObjectCaption`), or null without an active object. */
  caption: ReactNode;
  toggles: readonly HudToggle[];
  onToggle: (id: PanelId | 'agent') => void;
  /** The place of english-ui's language switch (requirement 4). */
  languageSlot?: ReactNode;
  camera: 'off' | 'starting' | 'on';
  onCamera: () => void;
  tryOn: { label: string; pressed: boolean; disabled: boolean; onToggle: () => void };
  handsOn: boolean;
  onHands: () => void;
  /** 專注: focus mode on or off by hand (requirement 14 b); the next automatic edge overrides it. */
  focus: { pressed: boolean; onToggle: () => void };
  cameraHidden: boolean;
  onHideVideo: () => void;
  contrast: boolean;
  onContrast: (on: boolean) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  /** True while an agent run is active: the controls that change data are disabled. */
  agentActive: boolean;
  hasActive: boolean;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onResetView: () => void;
  explode: number;
  onExplodeToggle: () => void;
  onExplodeAmount: (amount: number) => void;
  exportOpen: boolean;
  exportDisabled: boolean;
  onExport: () => void;
  /** The demo button of the toolbar: shown whenever the start message is not (requirement 25). */
  demo: { show: boolean; kind: DemoKind; onKind: (kind: DemoKind) => void; onLoad: () => void; disabled: boolean };
  /** A small element beside the camera button, for the moment of the camera waking (decision 11). */
  cameraTone?: ReactNode;
}

/** The HUD: brand, caption and panel toggles on the first row; the toolbar on the second. It has no state of its own. */
export function Hud(props: HudProps) {
  const { lang } = props;
  const text = HUD_TEXT[lang];
  const cameraText = props.camera === 'off' ? text.camera.open : props.camera === 'starting' ? text.camera.cancelOpen : text.camera.close;
  const dotText = props.camera === 'on' ? text.camera.on : props.camera === 'starting' ? text.camera.starting : text.camera.off;
  return <header className="hud" ref={props.rootRef} aria-label={text.label}>
    <div className="hud-row hud-top">
      <a className="brand" href="/" aria-label={text.homeLabel}><span className="brand-icon">F</span><span>FORGEHAND<small>{text.tagline}</small></span></a>
      {props.caption}
      <div className="hud-toggles" role="group" aria-label={text.togglesLabel}>
        {props.toggles.map(toggle => <button key={toggle.id} type="button" id={`toggle-${toggle.id}`} className={`toggle ${toggle.open ? 'active' : ''}`}
          aria-expanded={toggle.open} aria-controls={`panel-${toggle.id}`} onClick={() => props.onToggle(toggle.id)}>{toggle.title}</button>)}
      </div>
      {props.languageSlot}
    </div>
    <div className="hud-row hud-toolbar">
      <div className="button-group">
        <span className={`camera-dot ${props.camera}`} aria-hidden="true" title={dotText} />
        <button type="button" className="button" onClick={props.onCamera}>{cameraText}</button>
        {props.cameraTone}
        <button className={`button ${props.tryOn.pressed ? 'active' : ''}`} type="button" aria-pressed={props.tryOn.pressed} disabled={props.tryOn.disabled} onClick={props.tryOn.onToggle}>{props.tryOn.label}</button>
        {props.camera === 'on' && <button className={`button ${props.handsOn ? 'active' : ''}`} type="button" aria-pressed={props.handsOn} onClick={props.onHands}>{text.hands}</button>}
        <button className={`button ${props.focus.pressed ? 'active' : ''}`} type="button" aria-pressed={props.focus.pressed} onClick={props.focus.onToggle}>{text.focus}</button>
        {props.camera === 'on' && <button className={`button ${props.cameraHidden ? 'active' : ''}`} type="button" aria-pressed={props.cameraHidden} onClick={props.onHideVideo}>{text.hideVideo}</button>}
        <label className="contrast-toggle"><input type="checkbox" checked={props.contrast} onChange={event => props.onContrast(event.target.checked)} />{text.contrast}</label>
      </div>
      <div className="button-group">
        <button type="button" className="button" onClick={props.onUndo} disabled={!props.canUndo || props.agentActive} title="Ctrl+Z">{text.undo}</button>
        <button type="button" className="button" onClick={props.onRedo} disabled={!props.canRedo || props.agentActive} title="Ctrl+Shift+Z">{text.redo}</button>
        <button type="button" className="icon-button" onClick={props.onZoomOut} aria-label={text.zoomOut} disabled={!props.hasActive}>−</button>
        <button type="button" className="icon-button" onClick={props.onZoomIn} aria-label={text.zoomIn} disabled={!props.hasActive}>&#xFF0B;</button>
        <button type="button" className="button" onClick={props.onResetView} disabled={!props.hasActive}>{text.resetView}</button>
      </div>
      {props.hasActive && <div className="button-group explode-toolbar">
        <button type="button" className={`button ${props.explode > 0 ? 'active' : ''}`} aria-pressed={props.explode > 0} disabled={props.agentActive} onClick={props.onExplodeToggle}>{props.explode > 0 ? text.explode.off : text.explode.on}</button>
        <label className="explode-slider"><span>{text.explode.amount}</span>
          <input type="range" min={0} max={100} step={1} value={Math.round(props.explode * 100)} aria-label={text.explode.amount} aria-describedby="explode-note" disabled={props.agentActive} onChange={event => props.onExplodeAmount(Number(event.target.value) / 100)} />
          <output>{Math.round(props.explode * 100)}%</output></label>
        <span id="explode-note" className="visually-hidden">{text.explode.note}</span>
      </div>}
      <div className="button-group">
        <button type="button" id="toggle-export" className="button" aria-expanded={props.exportOpen} aria-controls="panel-export" onClick={props.onExport} disabled={props.exportDisabled}>{text.exportKit}</button>
        {props.demo.show && <DemoEntry lang={lang} place="hud" kind={props.demo.kind} onKind={props.demo.onKind} onLoad={props.demo.onLoad} disabled={props.demo.disabled} />}
      </div>
    </div>
  </header>;
}
