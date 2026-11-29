import * as THREE from 'three';
import type { Placement } from '../../shared/body';
import type { AngleFit, ArmProfile, FitEvaluation } from '../../shared/fit';
import { DEFAULT_BAND_OFFSET_MM, PROXY_ELBOW_MM, PROXY_HAND_MM } from '../../shared/fit-constants';
import type { RingFrame } from '../../shared/fit-geometry';
import type { Part } from '../../shared/model';
import { buildModel, disposeObject } from '../scene/geometry';
import { coverFrameBounds } from '../try-on/arm-pose';
import { AnchorSmoother, type AnchorFrame, type WearSample } from './anchor';
import { buildFitRibbon } from './fit-ribbon';
import { bodyToView, objectToRingMm, ringToBody, type WornObject } from './placement';

/**
 * The view of the worn object (body fit design 8.3), the replacement of the stand-in cuff of `arm-preview.ts`. It draws, over the
 * camera picture and in the picture's own units, the user's object at true size on the wrist: opaque, lit and in its part colours
 * (R33), with the fit ribbon on its inner rim and a depth-only stand-in of the arm that hides its far side; a faint ghost of the far
 * side stays (`DEFAULT_BACK_OPACITY`, `?armBack=0..1`). Occlusion by the real arm's mask, the contact shadow and the light from the
 * video belong to Task 5. The workspace object and its transform are never touched: the worn object is a second build of the model.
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
  /** The arm at the band position, for the depth stand-in. */
  arm: ArmProfile;
}

/** The scene's input: the latest arm sample (a ref, read every frame) and the worn object, or null while nothing is worn. */
export interface BodyView {
  sample: { readonly current: WearSample | null };
  worn: BodyViewWorn | null;
}

const opaqueDecorate = (geometry: THREE.BufferGeometry, part: Part): THREE.Object3D => {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    color: part.color, roughness: 0.55, metalness: 0.15, side: THREE.DoubleSide,
  }));
  mesh.name = `${part.id}:worn`;
  return mesh;
};

/** The arm as a depth-only open tube along the body's Y axis: width along X, thickness along Z, in millimetres (body frame). */
function buildArmProxy(arm: ArmProfile): THREE.Mesh {
  const rings = 24;
  const around = 28;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const s = -PROXY_HAND_MM + (PROXY_HAND_MM + PROXY_ELBOW_MM) * i / rings;
    const a = arm.widthAt(s) / 2;
    const b = arm.thicknessAt(s) / 2;
    const y = -(DEFAULT_BAND_OFFSET_MM + s);
    for (let j = 0; j < around; j++) {
      const phi = j / around * Math.PI * 2;
      positions.push(a * Math.sin(phi), y, b * Math.cos(phi));
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < around; j++) {
      const k = (j + 1) % around;
      const p = i * around + j, q = i * around + k, r = (i + 1) * around + j, t = (i + 1) * around + k;
      indices.push(p, r, q, q, r, t);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide }));
  mesh.name = 'arm-proxy';
  mesh.frustumCulled = false;
  // Before everything that is drawn with a depth test, so the far side of the object fails it.
  mesh.renderOrder = -1;
  return mesh;
}

interface Faded { material: THREE.Material; base: number }

export function createWearView({ backOpacity = DEFAULT_BACK_OPACITY }: { backOpacity?: number } = {}) {
  const scene = new THREE.Scene();
  const ghostScene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 0.5, -0.5, 0.01, 12);
  camera.position.z = 4;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x4b5866, 1.15));
  const key = new THREE.DirectionalLight(0xffffff, 1.5);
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
  /** The ring frame in millimetres: the object and the ribbon. */
  const ringGroup = matrixGroup('ring');
  /** The same chain for the ghost of the far side, in its own scene. */
  const ghostRing = matrixGroup('ghost-ring');
  scene.add(armGroup, ringGroup);
  ghostScene.add(ghostRing);

  const smoother = new AnchorSmoother();
  let worn: BodyViewWorn | null = null;
  let objectGroup: THREE.Group | null = null;
  let ghostGroup: THREE.Group | null = null;
  let ribbon: THREE.Mesh | null = null;
  let proxy: THREE.Mesh | null = null;
  let faded: Faded[] = [];
  let lastObjects: BodyViewWorn['objects'] | null = null;
  let lastRing: RingFrame | null = null;
  let lastFit: FitEvaluation | null = null;
  let lastArm: ArmProfile | null = null;
  let lastSample: WearSample | null = null;
  let dirty = true;
  let opacity = 0;
  let appliedOpacity = -1;
  let canvasAspect = 0;
  let sourceAspect = 0;
  let anchorFrame: AnchorFrame | null = null;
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
          faded.push({ material: entry, base: entry.opacity });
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

  function rebuildProxy(next: BodyViewWorn): void {
    if (proxy) { disposeObject(proxy); proxy = null; }
    proxy = buildArmProxy(next.arm);
    armGroup.add(proxy);
  }

  /** Sets what is worn. Cheap when only the placement changed; rebuilds the parts that changed (disposing the old ones). */
  function setWorn(next: BodyViewWorn | null): void {
    if (next === worn) return;
    worn = next;
    dirty = true;
    if (!next) {
      lastObjects = null; lastRing = null; lastFit = null; lastArm = null;
      if (objectGroup) { disposeObject(objectGroup); objectGroup = null; }
      if (ghostGroup) { disposeObject(ghostGroup); ghostGroup = null; }
      if (ribbon) { disposeObject(ribbon); ribbon = null; }
      if (proxy) { disposeObject(proxy); proxy = null; }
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
  }

  /** Follows the latest sample; returns whether anything changed and the scene must be drawn again. */
  function update(sample: WearSample | null, enabled: boolean, now: number): boolean {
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
    if (!visible || !worn || !anchorFrame) return changed;

    sourceAspect = anchorFrame.sourceAspect;
    const calibrated = { position: anchorFrame.position, orientation: anchorFrame.orientation, mmPerUnit: anchorFrame.mmPerUnit * worn.k };
    const base = bodyToView(calibrated, worn.mirrored);
    const ring = new THREE.Matrix4().multiplyMatrices(base, ringToBody(worn.placement));
    armGroup.matrix.copy(base);
    ringGroup.matrix.copy(ring);
    ghostRing.matrix.copy(ring);
    for (const group of [armGroup, ringGroup, ghostRing]) group.matrixWorldNeedsUpdate = true;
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
    dispose() {
      setWorn(null);
      disposeObject(scene);
      disposeObject(ghostScene);
    },
  };
}

export type WearView = ReturnType<typeof createWearView>;
