import * as THREE from 'three';
import type { Placement } from '../../shared/body';
import type { AngleFit, ArmProfile, FitEvaluation } from '../../shared/fit';
import type { RingFrame } from '../../shared/fit-geometry';
import type { Part } from '../../shared/model';
import { buildModel, disposeObject } from '../scene/geometry';
import { coverFrameBounds } from '../try-on/arm-pose';
import { AnchorSmoother, type AnchorFrame, type WearSample } from './anchor';
import { buildFitRibbon } from './fit-ribbon';
import { LightFollower } from './light';
import { buildArmProxy, createMaskLayer, maskAgeMs, maskShift, type BodySensors, type OcclusionMode } from './occlusion';
import { bodyToView, objectToRingMm, ringToBody, type WornObject } from './placement';
import { buildContactShadow } from './shadow';

/**
 * The view of the worn object (body fit design 8.3 and 9), the replacement of the stand-in cuff of `arm-preview.ts`. It draws, over the
 * camera picture and in the picture's own units, the user's object at true size on the wrist: opaque, lit and in its part colours
 * (R33), with the fit ribbon beside its edges. The real arm hides its far side (R58): a depth-only stand-in of the arm, cut to the
 * segmentation mask, is drawn first; a faint ghost of the far side stays (`DEFAULT_BACK_OPACITY`, `?armBack=0..1`). A soft contact shadow
 * lies on the skin (R60) and the lights follow the video's brightness (R61). The workspace object and its transform are never touched:
 * the worn object is a second build of the model.
 *
 * Three passes per frame: the ghost of the far side, then the occlusion pass (shadow and depth stand-in; timed on its own for the debug
 * line), then the object with its ribbon.
 */

/**
 * Opacity of the object's far side behind the arm, relative to the near side. 0 hides it like a real opaque arm; a faint far side
 * keeps the ring's volume readable (user feedback 2026-11-12: a fully hidden back looked fake).
 */
export const DEFAULT_BACK_OPACITY = 0.3;

/** What the scene needs to draw the worn object; built by `useWearing` and rebuilt when something changes. */
export interface BodyViewWorn {
  /** The object that is worn; its frame is the frame of `ring`. */
  rootId: string;
  /** The root and the objects joined to it, each with its matrix into the root's frame (metres). All are hidden on the stage. */
  objects: readonly WornObject[];
  /** The ring frame in the root's frame (metres), or null when there is nothing to place. */
  ring: RingFrame | null;
  placement: Placement;
  /** The picture is mirrored (R34). */
  mirrored: boolean;
  /** Card calibration factor: millimetres per pixel are the estimate times this. */
  k: number;
  /** The fit of the object on the measured wrist: the ribbon is built from it. Null before a measurement. */
  fit: FitEvaluation | null;
  /** The fit the contact shadow is built from: `fit`, or the fit on the default wrist before a measurement (no map is shown from it). */
  contact?: FitEvaluation | null;
  /** The arm at the band position, for the depth stand-in. */
  arm: ArmProfile;
}

/** The scene's input: the latest arm sample (a ref, read every frame) and the worn object, or null while nothing is worn. */
export interface BodyView {
  sample: { readonly current: WearSample | null };
  worn: BodyViewWorn | null;
  /** The wrist mask and luma of the camera picture, written by the fit session; the view only reads them. */
  sensors?: BodySensors;
}

/** What the wear view reports for the data attributes of the canvas and the debug line. */
export interface WearState {
  occlusion: OcclusionMode;
  shadow: 'on' | 'off';
  /** The light factor, two decimals. */
  light: string;
  /** Age of the mask in use since its frame was captured, in milliseconds; null without a mask. */
  maskAgeMs: number | null;
}

const opaqueDecorate = (geometry: THREE.BufferGeometry, part: Part): THREE.Object3D => {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    color: part.color, roughness: 0.55, metalness: 0.15, side: THREE.DoubleSide,
  }));
  mesh.name = `${part.id}:worn`;
  return mesh;
};

/** Base intensities of the two lights; the light follower scales them. */
const HEMISPHERE_INTENSITY = 1.15;
const KEY_INTENSITY = 1.5;

interface Faded { material: THREE.Material; base: number }

/**
 * The opacity a material was built with, remembered the first time it is collected (right after it is built). The materials are
 * collected again when only the ribbon or the fit changes, possibly while the view is faded out; reading `opacity` then would take
 * the fade for the material's own opacity and leave the object invisible after it fades back in.
 */
export function baseOpacityOf(material: THREE.Material): number {
  const data = material.userData as { baseOpacity?: number };
  data.baseOpacity ??= material.opacity;
  return data.baseOpacity;
}

export function createWearView({ backOpacity = DEFAULT_BACK_OPACITY }: { backOpacity?: number } = {}) {
  const scene = new THREE.Scene();
  const occlusionScene = new THREE.Scene();
  const ghostScene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 0.5, -0.5, 0.01, 12);
  camera.position.z = 4;
  const hemisphere = new THREE.HemisphereLight(0xffffff, 0x4b5866, HEMISPHERE_INTENSITY);
  scene.add(hemisphere);
  const key = new THREE.DirectionalLight(0xffffff, KEY_INTENSITY);
  key.position.set(-0.6, 1, 1.6);
  scene.add(key);

  const matrixGroup = (name: string): THREE.Group => {
    const group = new THREE.Group();
    group.name = name;
    group.matrixAutoUpdate = false;
    return group;
  };
  /** The arm stand-in, in the body frame (millimetres). */
  const armGroup = matrixGroup('arm');
  /** The contact shadow, in the ring frame (millimetres). */
  const shadowGroup = matrixGroup('shadow');
  /** The ring frame in millimetres: the object and the ribbon. */
  const ringGroup = matrixGroup('ring');
  /** The same chain for the ghost of the far side, in its own scene. */
  const ghostRing = matrixGroup('ghost-ring');
  occlusionScene.add(armGroup, shadowGroup);
  scene.add(ringGroup);
  ghostScene.add(ghostRing);

  const smoother = new AnchorSmoother();
  const maskLayer = createMaskLayer();
  const light = new LightFollower();
  let worn: BodyViewWorn | null = null;
  let objectGroup: THREE.Group | null = null;
  let ghostGroup: THREE.Group | null = null;
  let ribbon: THREE.Mesh | null = null;
  let proxy: THREE.Mesh | null = null;
  let shadow: THREE.Mesh | null = null;
  let faded: Faded[] = [];
  let lastObjects: BodyViewWorn['objects'] | null = null;
  let lastRing: RingFrame | null = null;
  let lastFit: FitEvaluation | null = null;
  let lastContact: FitEvaluation | null = null;
  let lastArm: ArmProfile | null = null;
  let lastSample: WearSample | null = null;
  let dirty = true;
  let opacity = 0;
  let appliedOpacity = -1;
  let canvasAspect = 0;
  let sourceAspect = 0;
  let anchorFrame: AnchorFrame | null = null;
  /** The anchor at the capture time of the mask in use, in frame heights; null when it could not be told (the mask is then not moved). */
  let maskAnchor: { x: number; y: number } | null = null;
  let occlusion: OcclusionMode = 'off';
  let maskAge: number | null = null;
  let lightShown = 1;
  // Main-thread time of the extra work (mask upload, light, the occlusion pass), summed over the rendered frames since the last report.
  let extraMs = 0;
  let extraFrames = 0;
  const size = new THREE.Vector2();
  const lastPosition = new THREE.Vector3();
  const lastRotation = new THREE.Quaternion();

  function collectFaded(): void {
    faded = [];
    const seen = new Set<THREE.Material>();
    for (const root of [objectGroup, ghostGroup, ribbon]) {
      root?.traverse(object => {
        const material = (object as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        for (const entry of Array.isArray(material) ? material : material ? [material] : []) {
          if (seen.has(entry)) continue;
          seen.add(entry);
          faded.push({ material: entry, base: baseOpacityOf(entry) });
        }
      });
    }
    appliedOpacity = -1;
  }

  function rebuildObjects(next: BodyViewWorn): void {
    if (objectGroup) disposeObject(objectGroup);
    if (ghostGroup) disposeObject(ghostGroup);
    objectGroup = null;
    ghostGroup = null;
    if (!next.ring) return;
    const toRing = objectToRingMm(next.ring);
    const ghostMaterials = new Map<string, THREE.MeshBasicMaterial>();
    objectGroup = matrixGroup('worn-objects');
    objectGroup.matrix.copy(toRing);
    ringGroup.add(objectGroup);
    if (backOpacity > 0) {
      ghostGroup = matrixGroup('worn-ghost');
      ghostGroup.matrix.copy(toRing);
      ghostRing.add(ghostGroup);
    }
    for (const entry of next.objects) {
      const built = buildModel(entry.model, opaqueDecorate);
      built.matrixAutoUpdate = false;
      built.matrix.copy(entry.matrix);
      objectGroup.add(built);
      if (ghostGroup) {
        const ghost = buildModel(entry.model, (geometry, part) => {
          let material = ghostMaterials.get(part.color);
          if (!material) {
            material = new THREE.MeshBasicMaterial({ color: part.color, opacity: backOpacity, transparent: true, depthWrite: false, depthTest: false, side: THREE.BackSide });
            ghostMaterials.set(part.color, material);
          }
          return new THREE.Mesh(geometry, material);
        });
        ghost.matrixAutoUpdate = false;
        ghost.matrix.copy(entry.matrix);
        ghostGroup.add(ghost);
      }
    }
  }

  function rebuildRibbon(next: BodyViewWorn): void {
    if (ribbon) { disposeObject(ribbon); ribbon = null; }
    const fit = next.fit;
    if (!fit?.inner || fit.analysis.summary.state === 'no-ring') return;
    ribbon = buildFitRibbon(fit.inner, fit.analysis.angles as readonly AngleFit[]);
    if (ribbon) ringGroup.add(ribbon);
  }

  function rebuildShadow(next: BodyViewWorn): void {
    if (shadow) { disposeObject(shadow); shadow = null; }
    const fit = next.contact ?? next.fit;
    if (!fit?.inner || fit.analysis.summary.state === 'no-ring') return;
    shadow = buildContactShadow(fit.inner, fit.analysis.angles as readonly AngleFit[], maskLayer.uniforms);
    if (shadow) shadowGroup.add(shadow);
    appliedOpacity = -1;
  }

  function rebuildProxy(next: BodyViewWorn): void {
    if (proxy) { disposeObject(proxy); proxy = null; }
    proxy = buildArmProxy(next.arm, maskLayer.uniforms);
    armGroup.add(proxy);
  }

  /** Sets what is worn. Cheap when only the placement changed; rebuilds the parts that changed (disposing the old ones). */
  function setWorn(next: BodyViewWorn | null): void {
    if (next === worn) return;
    worn = next;
    dirty = true;
    if (!next) {
      lastObjects = null; lastRing = null; lastFit = null; lastContact = null; lastArm = null;
      if (objectGroup) { disposeObject(objectGroup); objectGroup = null; }
      if (ghostGroup) { disposeObject(ghostGroup); ghostGroup = null; }
      if (ribbon) { disposeObject(ribbon); ribbon = null; }
      if (proxy) { disposeObject(proxy); proxy = null; }
      if (shadow) { disposeObject(shadow); shadow = null; }
      faded = [];
      return;
    }
    let reCollect = false;
    if (next.objects !== lastObjects || next.ring !== lastRing) {
      rebuildObjects(next);
      lastObjects = next.objects;
      lastRing = next.ring;
      reCollect = true;
    }
    if (next.fit !== lastFit || reCollect) {
      rebuildRibbon(next);
      lastFit = next.fit;
      reCollect = true;
    }
    const contact = next.contact ?? next.fit;
    if (contact !== lastContact || reCollect) {
      rebuildShadow(next);
      lastContact = contact;
    }
    if (next.arm !== lastArm) {
      rebuildProxy(next);
      lastArm = next.arm;
    }
    if (reCollect) collectFaded();
  }

  function applyOpacity(): void {
    if (appliedOpacity === opacity) return;
    appliedOpacity = opacity;
    for (const { material, base } of faded) {
      const transparent = opacity < 1 || base < 1;
      if (material.transparent !== transparent) { material.transparent = transparent; material.needsUpdate = true; }
      material.opacity = base * opacity;
    }
    if (shadow) (shadow.userData.fade as { value: number }).value = opacity;
  }

  /** Takes in the latest mask and luma of the camera picture and moves the mask with the anchor; returns whether the picture changes. */
  function followSensors(sensors: BodySensors | undefined, now: number): boolean {
    const started = performance.now();
    let changed = false;
    const feed = sensors?.mask ?? null;
    if (feed !== maskLayer.feed) {
      if (feed) {
        maskLayer.setMask(feed);
        // The anchor when the picture was taken: the mask shows the arm where it was then.
        maskAnchor = smoother.positionAt(feed.capturedAt);
      } else {
        maskLayer.clear();
        maskAnchor = null;
      }
      changed = true;
    }
    const mode = anchorFrame ? maskLayer.prepare(now, maskShift(anchorFrame.position, maskAnchor)) : 'proxy';
    if (mode !== occlusion) { occlusion = mode; changed = true; }
    maskAge = maskLayer.feed ? maskAgeMs(maskLayer.feed, now) : null;
    const factor = light.update(sensors?.luma?.value ?? null, now);
    if (Math.abs(factor - lightShown) > 0.002) {
      lightShown = factor;
      hemisphere.intensity = HEMISPHERE_INTENSITY * factor;
      key.intensity = KEY_INTENSITY * factor;
      changed = true;
    }
    extraMs += performance.now() - started;
    return changed;
  }

  /** Follows the latest sample; returns whether anything changed and the scene must be drawn again. */
  function update(sample: WearSample | null, enabled: boolean, now: number, sensors?: BodySensors): boolean {
    let changed = dirty;
    dirty = false;
    if (!enabled) {
      if (lastSample) { smoother.reset(); lastSample = null; }
      anchorFrame = null;
    } else {
      if (sample && sample !== lastSample) { smoother.push(sample); lastSample = sample; }
      anchorFrame = smoother.update(now, sample !== null);
    }
    const visible = Boolean(anchorFrame && worn && worn.ring && objectGroup);
    const nextOpacity = visible ? anchorFrame!.opacity : 0;
    if (nextOpacity !== opacity) { opacity = nextOpacity; changed = true; }
    if (!visible || !worn || !anchorFrame) {
      if (occlusion !== 'off') { occlusion = 'off'; maskAge = null; changed = true; }
      return changed;
    }
    if (followSensors(sensors, now)) changed = true;

    sourceAspect = anchorFrame.sourceAspect;
    const calibrated = { position: anchorFrame.position, orientation: anchorFrame.orientation, mmPerUnit: anchorFrame.mmPerUnit * worn.k };
    const base = bodyToView(calibrated, worn.mirrored);
    const ring = new THREE.Matrix4().multiplyMatrices(base, ringToBody(worn.placement));
    armGroup.matrix.copy(base);
    ringGroup.matrix.copy(ring);
    shadowGroup.matrix.copy(ring);
    ghostRing.matrix.copy(ring);
    for (const group of [armGroup, shadowGroup, ringGroup, ghostRing]) group.matrixWorldNeedsUpdate = true;
    applyOpacity();
    if (lastPosition.distanceToSquared(anchorFrame.position) > 1e-10 || lastRotation.angleTo(anchorFrame.orientation) > 1e-4 || changed) changed = true;
    lastPosition.copy(anchorFrame.position);
    lastRotation.copy(anchorFrame.orientation);
    return changed;
  }

  function render(renderer: THREE.WebGLRenderer): void {
    if (opacity === 0 || !anchorFrame) return;
    renderer.getSize(size);
    const aspect = size.x / size.y;
    if (canvasAspect !== aspect || camera.userData.sourceAspect !== sourceAspect) {
      canvasAspect = aspect;
      camera.userData.sourceAspect = sourceAspect;
      const bounds = coverFrameBounds(sourceAspect, canvasAspect);
      camera.left = -bounds.width / 2;
      camera.right = bounds.width / 2;
      camera.top = bounds.height / 2;
      camera.bottom = -bounds.height / 2;
      camera.updateProjectionMatrix();
    }
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    try {
      renderer.clearDepth();
      if (ghostGroup) renderer.render(ghostScene, camera);
      const started = performance.now();
      renderer.render(occlusionScene, camera);
      extraMs += performance.now() - started;
      extraFrames++;
      renderer.render(scene, camera);
    } finally {
      renderer.autoClear = autoClear;
    }
  }

  return {
    update,
    render,
    setWorn,
    /** The anchor smoother, for the debug line and the tests. */
    anchor: smoother,
    get opacity() { return opacity; },
    /** The object that is shown on the wrist, or '' . */
    get wornId() { return worn?.rootId ?? ''; },
    /** What the canvas reports for tests (R62) and what the debug line shows. */
    get state(): WearState {
      return { occlusion, shadow: opacity > 0 && shadow ? 'on' : 'off', light: lightShown.toFixed(2), maskAgeMs: maskAge };
    },
    /** The average main-thread time of the extra work per rendered frame since the last call, in milliseconds; null when nothing was drawn. */
    takeExtraMs(): number | null {
      const value = extraFrames ? extraMs / extraFrames : null;
      extraMs = 0;
      extraFrames = 0;
      return value;
    },
    dispose() {
      setWorn(null);
      maskLayer.dispose();
      disposeObject(scene);
      disposeObject(occlusionScene);
      disposeObject(ghostScene);
    },
  };
}

export type WearView = ReturnType<typeof createWearView>;
