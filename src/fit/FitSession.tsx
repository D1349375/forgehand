import { useEffect, type RefObject } from 'react';
import type { Workspace } from '../../shared/workspace';
import type { HandSource } from '../hands/useHandTracking';
import { useLang } from '../i18n/LanguageProvider';
import type { ArmSide } from '../try-on/arm-pose';
import type { ArmTrackingStatus } from '../try-on/useArmTracking';
import type { FitToBodyDetail } from '../../shared/agent';
import type { WearSample } from './anchor';
import { FitDebug, type FitDebugMode } from './FitDebug';
import { FitPanel, type FitPanelState } from './FitPanel';
import type { FitStore } from './store';
import type { BodySensors } from './occlusion';
import type { BodyFitApi } from './useBodyFit';
import { useWearing, type AdjustBadgeHandle } from './useWearing';
import type { BodyView } from './wear-view';

/**
 * The body-fit session while 試戴 is on: the fit panel with its wearing logic. It lives only while fitting, so the page does not render
 * again for a placement drag or a recompute of the fit: the worn object goes to the scene through the mutable `bodyView` (the scene
 * reads it on every frame), and the panel reads the store itself. `workbench-ui` can mount it in its panel slot unchanged.
 */
export function FitSession({ store, bodyFit, workspace, wornId, onWornChange, armStatus, cameraOn, pictureSide, mirrored, source, sample, videoRef, badge, bodyView, debug, onClose, onFitState, card, onFitSize }: {
  store: FitStore;
  bodyFit: BodyFitApi;
  workspace: Workspace;
  /** The worn object's id, or null while there is none. */
  wornId: string | null;
  onWornChange: (objectId: string) => void;
  armStatus: ArmTrackingStatus;
  cameraOn: boolean;
  /** The side in the picture, once the tracker found an arm. */
  pictureSide: ArmSide | null;
  mirrored: boolean;
  source: HandSource;
  sample: RefObject<WearSample | null>;
  videoRef: RefObject<HTMLVideoElement | null>;
  badge: RefObject<AdjustBadgeHandle | null>;
  /** The object the scene reads: its `worn` is written here and cleared when the session ends. */
  bodyView: BodyView;
  debug: FitDebugMode;
  onClose: () => void;
  /** The state of the worn fit (`summary.state`), or null while nothing is worn. The page uses it for the mascot's pose. */
  onFitState?: (state: string | null) => void;
  /** The latest fit card from the agent, shown under the fit numbers (body-fit R82). */
  card?: FitToBodyDetail | null;
  /** 調整為合適尺寸: resizes the worn ring in the page; returns the message to show, or null (body-fit R71). */
  onFitSize?: (ringPartId: string, clearanceMm: number) => string | null;
}) {
  const { lang } = useLang();
  const wearing = useWearing({ workspace, wornId, store, pictureSide, mirrored, enabled: cameraOn, source, sample, videoRef, badge, lang });
  const fitState = wearing.summary?.state ?? null;
  useEffect(() => { onFitState?.(fitState); }, [fitState, onFitState]);
  useEffect(() => {
    bodyView.worn = wearing.worn;
    return () => { bodyView.worn = null; };
  }, [bodyView, wearing.worn]);

  // The wrist mask and the luma of the camera picture go straight to the scene, which uploads the mask to the GPU (R58 to R61). Nothing
  // here renders, and the mask never leaves the page.
  useEffect(() => {
    const sensors: BodySensors = { mask: null, luma: null };
    bodyView.sensors = sensors;
    const off = source.subscribe(frame => {
      if (frame.mask) sensors.mask = { mask: frame.mask, frame: { width: frame.width, height: frame.height }, capturedAt: frame.capturedAt };
      if (frame.luma !== undefined) sensors.luma = { value: frame.luma, at: frame.receivedAt };
    });
    return () => { off(); bodyView.sensors = undefined; };
  }, [bodyView, source]);

  // `worn` only while an object is really worn: the arm is tracked and there is an object to show on it (R77).
  const state: FitPanelState = !cameraOn ? 'loading'
    : armStatus === 'tracking' ? (wearing.worn ? 'worn' : 'searching')
      : armStatus === 'load-error' || armStatus === 'track-error' ? 'error'
        : armStatus === 'searching' ? 'searching' : 'loading';
  const objectName = workspace.objects.find(object => object.id === wornId)?.model.name ?? null;
  const objects = workspace.objects.map(object => ({ id: object.id, name: object.model.name }));
  return <FitPanel store={store} bodyFit={bodyFit} wearing={wearing} state={state} objectName={objectName} objects={objects} onWornChange={onWornChange} onClose={onClose}
    card={card ?? null} onFitSize={onFitSize}>
    <FitDebug mode={debug} source={source} store={store} bodyFit={bodyFit} wearing={wearing} lang={lang} />
  </FitPanel>;
}
