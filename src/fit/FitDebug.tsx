import { useEffect, useRef, useState } from 'react';
import { median } from '../../shared/fit';
import { FIT_UI, sourceName } from '../../shared/i18n/fit';
import type { Lang } from '../../shared/i18n/lang';
import type { HandSource } from '../hands/useHandTracking';
import { downloadRecording, LandmarkRecorder } from './recorder';
import type { FitStore } from './store';
import type { BodyFitApi } from './useBodyFit';
import type { WearingApi } from './useWearing';

/**
 * The debug line of body fit (R74, design 4.4, 8.6): `?fit=debug` shows the tracking rate, the segmenter's time and interval, the age of
 * the latest mask, the scale source and factor, the scale spread, the anchor jitter, the fit recompute time and the main-thread time of the
 * wearing view; `?fit=record` also offers the landmark recorder (開始記錄 / 停止並下載). Measuring the real device is what this line is for:
 * it keeps the median and the minimum tracking rate over the session, and the minimum while a measure step runs.
 */

export type FitDebugMode = 'off' | 'debug' | 'record';

/** `?fit=debug` or `?fit=record`; anything else is off. */
export function fitDebugRequested(search: string): FitDebugMode {
  const value = new URLSearchParams(search).get('fit');
  return value === 'debug' || value === 'record' ? value : 'off';
}

/** The tracking rates sampled once a second: for the whole session and for the seconds in which a measure step ran. */
export class RateMeter {
  private all: number[] = [];
  private measuring: number[] = [];

  push(rate: number | null, measuring: boolean): void {
    if (rate === null || !Number.isFinite(rate)) return;
    this.all.push(rate);
    if (measuring) this.measuring.push(rate);
    if (this.all.length > 3600) this.all.shift();
    if (this.measuring.length > 600) this.measuring.shift();
  }

  /** Median and minimum of the session, and the minimum of the measuring seconds; null while there is nothing yet. */
  stats(): { median: number; min: number; burstMin: number | null } | null {
    if (!this.all.length) return null;
    return { median: median(this.all), min: Math.min(...this.all), burstMin: this.measuring.length ? Math.min(...this.measuring) : null };
  }
}

const fixed = (value: number | null | undefined, digits = 1): string => (value === null || value === undefined || !Number.isFinite(value) ? '-' : value.toFixed(digits));

export function FitDebug({ mode, source, store, bodyFit, wearing, lang }: {
  mode: FitDebugMode;
  source: HandSource;
  store: FitStore;
  bodyFit: BodyFitApi;
  wearing: WearingApi;
  lang: Lang;
}) {
  const text = FIT_UI[lang].debug;
  const [line, setLine] = useState('');
  const [burst, setBurst] = useState('');
  const [recording, setRecording] = useState(false);
  const [recorded, setRecorded] = useState(0);
  const meter = useRef(new RateMeter());
  const recorder = useRef(new LandmarkRecorder());
  const measuring = useRef(false);
  measuring.current = bodyFit.live.step !== null;
  const latest = useRef({ bodyFit, wearing, lang });
  latest.current = { bodyFit, wearing, lang };

  useEffect(() => {
    if (mode === 'off') return;
    const masks: number[] = [];
    const gaps: number[] = [];
    const lags: number[] = [];
    let lastMaskAt: number | null = null;
    // The age of a mask counts from the capture of its frame, which is what the occlusion lags by (R59); `lags` is capture to arrival.
    let lastCapturedAt: number | null = null;
    const off = source.subscribe(frame => {
      recorder.current.push(frame);
      if (!frame.mask) return;
      masks.push(frame.mask.ms);
      if (masks.length > 30) masks.shift();
      if (lastMaskAt !== null) { gaps.push(frame.receivedAt - lastMaskAt); if (gaps.length > 30) gaps.shift(); }
      lags.push(frame.receivedAt - frame.capturedAt);
      if (lags.length > 30) lags.shift();
      lastMaskAt = frame.receivedAt;
      lastCapturedAt = frame.capturedAt;
    });
    let ticks = 0;
    const timer = window.setInterval(() => {
      ticks++;
      if (ticks % 2 === 0) meter.current.push(source.rate(), measuring.current);
      const canvas = document.querySelector<HTMLElement>('[data-testid="scene-canvas"]');
      const dataset = canvas?.dataset ?? {};
      const stats = meter.current.stats();
      const k = store.k();
      const now = performance.now();
      const current = latest.current;
      setLine(FIT_UI[current.lang].debug.line({
        fps: fixed(source.rate()), fpsMedian: fixed(stats?.median), fpsMin: fixed(stats?.min),
        seg: masks.length ? fixed(median(masks), 0) : '-', interval: gaps.length ? fixed(median(gaps), 0) : '-',
        age: lastCapturedAt === null ? '-' : fixed(now - lastCapturedAt, 0), lag: lags.length ? fixed(median(lags), 0) : '-',
        occlusion: dataset.fitOcclusion ?? '-', light: dataset.fitLight ?? '-',
        source: sourceName(current.lang, store.derived().source), k: k.toFixed(3),
        spread: dataset.fitScaleSpread ?? '-', jitter: dataset.fitJitter ?? '-', fitMs: fixed(current.wearing.evalMs.current, 1), mainMs: dataset.fitMs ?? '-',
        extraMs: dataset.fitExtraMs ?? '-',
      }));
      setBurst(stats?.burstMin === null || stats === null ? '' : FIT_UI[current.lang].debug.burst({ min: fixed(stats.burstMin) }));
      setRecorded(recorder.current.count);
    }, 500);
    return () => { off(); window.clearInterval(timer); };
  }, [mode, source, store]);

  if (mode === 'off') return null;
  return <div className="fit-debug" data-testid="fit-debug">
    <p data-testid="fit-debug-line">{line}</p>
    {burst && <p data-testid="fit-debug-burst">{burst}</p>}
    {mode === 'record' && <div className="fit-choices">
      {!recording
        ? <button type="button" className="button" onClick={() => { recorder.current.start(); setRecording(true); }}>{text.record}</button>
        : <button type="button" className="button" onClick={() => { downloadRecording(recorder.current.stop()); setRecording(false); }}>{text.stop}</button>}
      {recording && <span className="small-muted">{text.recording({ frames: String(recorded) })}</span>}
    </div>}
  </div>;
}
