import { useEffect, useRef, useState } from 'react';
import { handsOfSide, poseHand, SideLock, type WearSample } from '../fit/anchor';
import { mmPerPx } from '../fit/measure';
import type { HandSource, TrackerStatus } from '../hands/useHandTracking';
import { ARM_HOLD_MS, ArmTracker, type ArmSide, type TrackingDelegate } from './arm-pose';

export type ArmTrackingStatus = 'off' | 'loading' | 'searching' | 'tracking' | 'load-error' | 'track-error';

/** Live tracking speed, refreshed about once a second. */
export interface ArmTrackingStats {
  delegate: TrackingDelegate; fps: number; inferenceMs: number;
  /** Frames per second in which the model found a hand, and in which an arm pose could be placed. */
  handFps: number; armFps: number;
  /** How the latest placed arm got its forearm direction. */
  source: 'elbow' | 'hand' | null;
}

/**
 * Body fit as a consumer of the shared hand tracking: each frame places the worn arm (body fit design 8.1), and a sample that outlives
 * its `validUntil` falls back to `searching`. The worn side is locked (R31, R45): the first side seen stays the worn one, and another
 * arm never takes over unless the worn arm has been missing for a long time. `preferredSide` (the side in the picture, from the panel's
 * switch) fixes the side and drops the other hand before it reaches the tracker. The sample carries the scale in millimetres per
 * frame-height unit from the metric hand landmarks, and the smoothed time between results, for the anchor.
 */
export function useArmTracking(source: HandSource, tracker: TrackerStatus, enabled: boolean, preferredSide: ArmSide | null = null) {
  const sample = useRef<WearSample | null>(null);
  const [tracked, setTracked] = useState(false);
  const [stats, setStats] = useState<ArmTrackingStats | null>(null);
  /** The worn side in the picture, once an arm has been found. */
  const [side, setSide] = useState<ArmSide | null>(null);

  useEffect(() => {
    sample.current = null;
    setStats(null);
    setTracked(false);
    setSide(null);
    if (!enabled) return;
    const arm = new ArmTracker();
    const lock = new SideLock(preferredSide);
    let window_ = { start: performance.now(), frames: 0, inference: 0, hands: 0, arms: 0 };
    let lastSource: ArmTrackingStats['source'] = null;
    let tracking = false;
    let lastSide: ArmSide | null = null;
    let lastReceived: number | null = null;
    let interval: number | null = null;
    const setTracking = (next: boolean) => {
      if (next !== tracking) { tracking = next; setTracked(next); }
    };
    const unsubscribeFrames = source.subscribe(frame => {
      const now = performance.now();
      if (lastReceived !== null) {
        const gap = frame.receivedAt - lastReceived;
        interval = interval === null ? gap : interval + 0.3 * (gap - interval);
      }
      lastReceived = frame.receivedAt;
      let placed = arm.update(preferredSide ? handsOfSide(frame, preferredSide) : frame, frame.capturedAt);
      if (placed && !lock.accept(placed.side, frame.capturedAt)) placed = null;
      window_.frames++;
      window_.inference += frame.inferenceMs;
      if (frame.hands.length) window_.hands++;
      if (placed) { window_.arms++; lastSource = placed.source; }
      if (now - window_.start >= 1000) {
        const perSecond = 1000 / (now - window_.start);
        setStats({ delegate: source.delegate() ?? 'CPU', fps: window_.frames * perSecond, inferenceMs: window_.inference / window_.frames,
          handFps: window_.hands * perSecond, armFps: window_.arms * perSecond, source: lastSource });
        window_ = { start: now, frames: 0, inference: 0, hands: 0, arms: 0 };
      }
      if (placed) {
        // Slow machines can legitimately take longer than the tracking-loss
        // grace period to return the next frame. Keep a bounded stale deadline
        // based on inference time, and fade sooner on an explicit miss.
        const validFor = Math.min(3500, Math.max(ARM_HOLD_MS, (frame.receivedAt - frame.requestedAt) * 2 + 100));
        const hand = poseHand(frame, placed);
        const perPixel = hand ? mmPerPx(hand, frame) : null;
        sample.current = {
          ...placed, seenAt: frame.receivedAt, capturedAt: frame.capturedAt, validUntil: frame.receivedAt + validFor,
          mmPerUnit: perPixel === null ? null : perPixel * frame.height, intervalMs: interval,
        };
        if (lock.side !== lastSide) { lastSide = lock.side; setSide(lock.side); }
        setTracking(true);
      } else {
        sample.current = null;
        setTracking(false);
      }
    });
    const unsubscribeTicks = source.onTick(now => {
      if (sample.current && now > sample.current.validUntil) setTracking(false);
    });
    return () => {
      unsubscribeFrames();
      unsubscribeTicks();
      sample.current = null;
    };
  }, [source, enabled, preferredSide]);

  let status: ArmTrackingStatus;
  if (!enabled || tracker === 'off') status = 'off';
  else if (tracker === 'loading') status = 'loading';
  else if (tracker === 'load-error' || tracker === 'track-error') status = tracker;
  else status = tracked ? 'tracking' : 'searching';
  return { sample, status, stats, side };
}
