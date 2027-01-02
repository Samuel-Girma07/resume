/**
 * Seizure Safety System — interactive procedural Three.js exploded view.
 *
 * Loaded lazily (dynamic import) only when the card nears the viewport and the
 * device passes capability checks. Renders with a transparent canvas over the
 * existing sage + halftone card media, with soft studio lighting and a shadow
 * catch plane so the hardware appears grounded on the card itself.
 *
 * Motion: auto loop (assembled hold → staggered vertical explode → 3/4
 * turntable hold → reassemble), drag to orbit, click/tap to toggle exploded /
 * assembled, keyboard orbit + toggle, paused off-screen and on hidden tabs.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createMaterials } from './materials';
import { buildTopShell, buildBottomShell, buildStrap, type TopShellResult } from './parts-shell';
import { buildEspBoard, buildMpuBoard } from './parts-boards';
import { buildBatteryGroup, buildMotorGroup } from './parts-power';
import { getPerfProfile } from '../perf';

/* ------------------------------ easing ---------------------------------- */
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const clamp01 = (x: number) => clamp(x, 0, 1);
const easeInOutCubic = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const easeInOutSine = (x: number) => -(Math.cos(Math.PI * x) - 1) / 2;

function wrapAngle(a: number): number {
  let r = a % (Math.PI * 2);
  if (r > Math.PI) r -= Math.PI * 2;
  if (r < -Math.PI) r += Math.PI * 2;
  return r;
}

/** Soft elliptical ambient-occlusion blob under the base. */
function makeContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(128, 128, 6, 128, 128, 126);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.32, 'rgba(255,255,255,0.72)');
    g.addColorStop(0.62, 'rgba(255,255,255,0.3)');
    g.addColorStop(0.86, 'rgba(255,255,255,0.07)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ------------------------------ timeline --------------------------------- */
const HOLD0 = 1.05; // assembled hold
const EXP_DUR = 2.55; // staggered explode
const TURNTABLE = 3.75; // exploded 3/4 turntable hold
const RE_DUR = 2.35; // reassemble
const SETTLE = 4.25; // assembled hold + gentle sway
const EXP_END = HOLD0 + EXP_DUR;
const TURN_END = EXP_END + TURNTABLE;
const RE_END = TURN_END + RE_DUR;
const TOTAL = RE_END + SETTLE;

/** Linear explode progress 0..1 for auto loop time (seconds). */
function autoP(t: number): number {
  if (t < HOLD0) return 0;
  if (t < EXP_END) return (t - HOLD0) / EXP_DUR;
  if (t < TURN_END) return 1;
  if (t < RE_END) return 1 - (t - TURN_END) / RE_DUR;
  return 0;
}

/** Unwrapped auto yaw (radians). Advances exactly 2π per loop so it stays continuous. */
function autoYaw(t: number): number {
  const base = 0.1;
  if (t < HOLD0) {
    return base + 0.06 * Math.sin((Math.PI * t) / HOLD0);
  }
  if (t < EXP_END) {
    return base + 0.1 * easeInOutSine((t - HOLD0) / EXP_DUR);
  }
  if (t < TURN_END) {
    const u = (t - EXP_END) / TURNTABLE;
    return base + 0.1 + Math.PI * 2 * easeInOutCubic(u);
  }
  if (t < RE_END) {
    const u = (t - TURN_END) / RE_DUR;
    return base + 0.1 + Math.PI * 2 - Math.PI * 2 * easeInOutSine(u);
  }
  const u = (t - RE_END) / SETTLE;
  return base + Math.PI * 2 + 0.06 * Math.sin(Math.PI * u);
}

/* ------------------------------ framing ---------------------------------- */
const FOV_DEG = 30;
const BASE_EL = 0.43;
const FIT = {
  assembled: { height: 3.42, width: 6.5, targetY: -0.3 },
  exploded: { height: 7.0, width: 4.6, targetY: 1.68 }
};

/* ------------------------------ layer rig -------------------------------- */
interface LayerRef {
  obj: THREE.Object3D;
  baseY: number;
  baseZ: number;
  offset: number;
  win: [number, number];
}

export type SeizureComponentId = 'shell' | 'mcu' | 'imu' | 'power' | 'siren' | 'strap';

export interface SeizureAnchorPoint {
  compId: SeizureComponentId;
  x: number;
  y: number;
  visible: boolean;
}

const COMPONENT_IDS: readonly SeizureComponentId[] = ['shell', 'mcu', 'imu', 'power', 'siren', 'strap'];

const COMPONENT_FOCUS: Record<
  SeizureComponentId,
  { exploded: boolean; layerIdx: number | null; yaw: number; pitch: number }
> = {
  shell: { exploded: true, layerIdx: 0, yaw: 0.16, pitch: 0.12 },
  mcu: { exploded: true, layerIdx: 1, yaw: -0.34, pitch: 0.14 },
  imu: { exploded: true, layerIdx: 2, yaw: 0.36, pitch: 0.18 },
  power: { exploded: true, layerIdx: 3, yaw: 0.46, pitch: 0.2 },
  siren: { exploded: true, layerIdx: 4, yaw: -0.38, pitch: 0.15 },
  strap: { exploded: true, layerIdx: null, yaw: -0.6, pitch: 0.1 }
};

export interface ArmbandSceneHandle {
  dispose: () => void;
  setExternalPause: (paused: boolean) => void;
  setExploded: (exploded: boolean) => void;
  focusComponent: (id: SeizureComponentId | null) => void;
  resize: (immediateBuffer?: boolean) => void;
}

export interface ArmbandSceneOptions {
  ariaDescribedBy?: string;
  onComponentClick?: (id: SeizureComponentId | null) => void;
  onAnchorUpdate?: (anchor: SeizureAnchorPoint | null) => void;
}

interface ClonedMatState {
  mat: THREE.MeshStandardMaterial;
  baseColor: THREE.Color;
  baseEmissive: THREE.Color;
  baseEmissiveIntensity: number;
  baseOpacity: number;
  baseTransparent: boolean;
  baseDepthWrite: boolean;
  isLed: boolean;
  isTopLed: boolean;
  isLightCream: boolean;
  isStrap: boolean;
  hlBoost: number;
  hlColor: THREE.Color;
}

const DIM_COLOR = new THREE.Color(0x9fb0a8);
const HL_EMISSIVE_DEFAULT = new THREE.Color(0x9ed9c8);
const HL_EMISSIVE_CREAM = new THREE.Color(0xf2faf6);
const HL_EMISSIVE_STRAP = new THREE.Color(0x4ba88d);

function tagComponentGroup(group: THREE.Object3D, compId: SeizureComponentId): void {
  group.userData.seizureComp = compId;
  group.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      child.userData.seizureComp = compId;
    }
  });
}

function createFocusBracket(target: THREE.Object3D): {
  lines: THREE.LineSegments;
  material: THREE.LineBasicMaterial;
} {
  target.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(target);
  const invParent = new THREE.Matrix4().copy(target.matrixWorld).invert();
  box.applyMatrix4(invParent);

  const pad = 0.085;
  const minX = box.min.x - pad;
  const maxX = box.max.x + pad;
  const minY = box.min.y - pad;
  const maxY = box.max.y + pad;
  const minZ = box.min.z - pad;
  const maxZ = box.max.z + pad;

  const sizeX = maxX - minX;
  const sizeY = maxY - minY;
  const sizeZ = maxZ - minZ;
  const armX = clamp(sizeX * 0.2, 0.14, 0.34);
  const armY = clamp(sizeY * 0.36, 0.08, 0.24);
  const armZ = clamp(sizeZ * 0.2, 0.14, 0.34);

  const verts: number[] = [];
  const pushSeg = (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number) => {
    verts.push(x1, y1, z1, x2, y2, z2);
  };

  for (const sx of [-1, 1] as const) {
    const x = sx < 0 ? minX : maxX;
    for (const sy of [-1, 1] as const) {
      const y = sy < 0 ? minY : maxY;
      for (const sz of [-1, 1] as const) {
        const z = sz < 0 ? minZ : maxZ;
        pushSeg(x, y, z, x - sx * armX, y, z);
        pushSeg(x, y, z, x, y - sy * armY, z);
        pushSeg(x, y, z, x, y, z - sz * armZ);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  const material = new THREE.LineBasicMaterial({
    color: 0x0f766e,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    toneMapped: false
  });
  const lines = new THREE.LineSegments(geo, material);
  lines.userData.isHighlightHelper = true;
  lines.raycast = () => {};
  lines.visible = false;
  target.add(lines);
  return { lines, material };
}

export function mountSeizureArmband(
  root: HTMLElement,
  onFallback?: () => void,
  options?: ArmbandSceneOptions
): ArmbandSceneHandle {
  const canvasEl = root.querySelector<HTMLCanvasElement>('[data-seizure-canvas]');
  if (!canvasEl) throw new Error('Seizure 3D canvas missing');
  const canvas: HTMLCanvasElement = canvasEl;

  const toggleBtn = root.querySelector<HTMLButtonElement>('[data-seizure-toggle]');
  const toggleLabel = root.querySelector<HTMLElement>('[data-seizure-toggle-label]');
  const hintEl = root.querySelector<HTMLElement>('[data-seizure-hint]');
  const coarsePointer = window.matchMedia('(pointer: coarse)').matches;

  // Adaptive quality: cap DPR at 1.25x on low-power and 1.5x on desktop (~0.9 MP max)
  // so Firefox WebRender and laptop GPUs stay locked at 60fps without visual loss.
  const lowPower = getPerfProfile().isLowPower;
  const pixelRatioCap = lowPower ? 1.25 : 1.5;
  const frameInterval = lowPower ? 1000 / 30 : 0;

  /* ---------------------------- renderer --------------------------------- */
  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: !lowPower,
    powerPreference: 'default',
    premultipliedAlpha: true
  });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV_DEG, 1, 0.1, 60);

  /* ---------------------------- environment ------------------------------ */
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const envRT = pmrem.fromScene(room, 0.04);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.5;
  room.dispose();
  pmrem.dispose();

  /* ------------------------------ lights --------------------------------- */
  scene.add(new THREE.HemisphereLight(0xffffff, 0xb8d2c6, 0.52));

  const key = new THREE.DirectionalLight(0xfff3e0, 2.25);
  key.position.set(2.6, 9.8, 5.2);
  key.target.position.set(0, 1.1, 0);
  key.castShadow = true;
  const shadowSize = 512;
  key.shadow.mapSize.set(shadowSize, shadowSize);
  key.shadow.camera.left = -4.6;
  key.shadow.camera.right = 4.6;
  key.shadow.camera.top = 5.4;
  key.shadow.camera.bottom = -4.4;
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 28;
  key.shadow.bias = -0.0005;
  key.shadow.normalBias = 0.03;
  key.shadow.radius = 4.5;
  scene.add(key, key.target);

  const fill = new THREE.DirectionalLight(0xdcebff, 0.38);
  fill.position.set(-5.5, 4.6, 3.8);
  scene.add(fill);

  const rim = new THREE.DirectionalLight(0xffffff, 0.82);
  rim.position.set(-1.6, 5.4, -6.5);
  scene.add(rim);

  /* ----------------------- soft contact shadow blob ---------------------- */
  const contactTex = makeContactShadowTexture();
  const contact = new THREE.Mesh(
    new THREE.PlaneGeometry(7.4, 5.2),
    new THREE.MeshBasicMaterial({
      map: contactTex,
      color: 0x0b1d18,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      toneMapped: false
    })
  );
  contact.rotation.x = -Math.PI / 2;
  contact.position.set(0, -0.558, -0.22);
  contact.renderOrder = -1;
  scene.add(contact);

  /* ------------------------------ model ---------------------------------- */
  const mats = createMaterials();
  const assembly = new THREE.Group();
  assembly.name = 'seizure-armband';
  scene.add(assembly);

  const top: TopShellResult = buildTopShell(mats);
  const bottom = buildBottomShell(mats);
  const strap = buildStrap(mats);
  const esp = buildEspBoard(mats);
  const mpu = buildMpuBoard(mats);
  const battery = buildBatteryGroup(mats);
  const motor = buildMotorGroup(mats);

  const mpuBase = new THREE.Vector3(0.05, -0.06, 0.06);
  mpu.position.copy(mpuBase);
  assembly.add(top.group, esp, mpu, battery, motor, bottom, strap);

  tagComponentGroup(top.group, 'shell');
  tagComponentGroup(bottom, 'shell');
  tagComponentGroup(esp, 'mcu');
  tagComponentGroup(mpu, 'imu');
  tagComponentGroup(battery, 'power');
  tagComponentGroup(motor, 'siren');
  tagComponentGroup(strap, 'strap');

  const compGroups: Record<SeizureComponentId, THREE.Object3D[]> = {
    shell: [top.group, bottom],
    mcu: [esp],
    imu: [mpu],
    power: [battery],
    siren: [motor],
    strap: [strap]
  };
  const hitRoots: THREE.Object3D[] = [top.group, esp, mpu, battery, motor, bottom, strap];

  const layers: LayerRef[] = [
    { obj: top.group, baseY: 0, baseZ: 0, offset: 3.9, win: [0.0, 0.62] },
    { obj: esp, baseY: 0, baseZ: 0, offset: 3.14, win: [0.08, 0.7] },
    { obj: mpu, baseY: mpuBase.y, baseZ: mpuBase.z, offset: 2.51, win: [0.16, 0.78] },
    { obj: battery, baseY: 0, baseZ: 0, offset: 2.05, win: [0.24, 0.86] },
    { obj: motor, baseY: 0, baseZ: 0, offset: 1.28, win: [0.32, 0.94] }
  ];

  /* ----------------------- highlight & raycast state --------------------- */
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const anchorWorld = new THREE.Vector3();
  const anchorCand = new THREE.Vector3();
  const anchorProj = new THREE.Vector3();
  const strapLocalAnchors = [
    new THREE.Vector3(-2.58, -0.28, -0.35),
    new THREE.Vector3(2.58, -0.28, -0.35),
    new THREE.Vector3(0, -0.28, -1.53)
  ];

  let materialsIsolated = false;
  const compMatStates: Record<SeizureComponentId, ClonedMatState[]> = {
    shell: [],
    mcu: [],
    imu: [],
    power: [],
    siren: [],
    strap: []
  };
  const compDim: Record<SeizureComponentId, number> = {
    shell: 0,
    mcu: 0,
    imu: 0,
    power: 0,
    siren: 0,
    strap: 0
  };
  const compHl: Record<SeizureComponentId, number> = {
    shell: 0,
    mcu: 0,
    imu: 0,
    power: 0,
    siren: 0,
    strap: 0
  };
  let bracketsReady = false;
  const focusBrackets: Partial<
    Record<SeizureComponentId, { lines: THREE.LineSegments; material: THREE.LineBasicMaterial }>
  > = {};
  let focusedComp: SeizureComponentId | null = null;
  let focusedShellSub: 'top' | 'bottom' = 'top';
  let pendingShellSub: 'top' | 'bottom' | null = null;
  let lastAnchorWasNull = true;
  let lastAnchorComp: SeizureComponentId | null = null;
  let lastAnchorX = -9999;
  let lastAnchorY = -9999;
  let lastAnchorVis = false;
  let lastBufW = 0;
  let lastBufH = 0;
  let lastBufDpr = 0;
  let bufResizeTimer = 0;
  let needsRender = true;
  let lastHoverRaycastAt = 0;
  let idleLedTimer = 0;
  let lastShadowP = -1;
  let lastShadowSlidesSum = -1;

  function ensureComponentHighlightRig(): void {
    if (!materialsIsolated) {
      materialsIsolated = true;
      const ledSet = new Set<THREE.Material>([
        mats.ledRed,
        mats.ledAmber,
        mats.ledGreen,
        mats.ledTinyRed,
        mats.ledTinyGreen
      ]);
      const topLedSet = new Set<THREE.Material>([mats.ledRed, mats.ledAmber, mats.ledGreen]);

      for (const compId of COMPONENT_IDS) {
        const cloneMap = new Map<THREE.Material, THREE.Material>();
        const cloneForComp = (src: THREE.Material): THREE.Material => {
          const existing = cloneMap.get(src);
          if (existing) return existing;
          const cloned = src.clone();
          cloneMap.set(src, cloned);

          if (cloned instanceof THREE.MeshStandardMaterial) {
            const isTopLed = topLedSet.has(src);
            const isLed = ledSet.has(src);
            if (isTopLed) {
              for (const led of top.leds) {
                if (led.material === src) led.material = cloned;
              }
            }
            const isLightCream = src === mats.cream || src === mats.creamLight || src === mats.creamRecess;
            const isStrap = src === mats.strap || src === mats.strapFold;
            const isHole = src === mats.hole;
            compMatStates[compId].push({
              mat: cloned,
              baseColor: cloned.color.clone(),
              baseEmissive: cloned.emissive.clone(),
              baseEmissiveIntensity: cloned.emissiveIntensity,
              baseOpacity: cloned.opacity,
              baseTransparent: cloned.transparent,
              baseDepthWrite: cloned.depthWrite,
              isLed,
              isTopLed,
              isLightCream,
              isStrap,
              hlBoost: isHole ? 0 : isLightCream ? 0.018 : isStrap ? 0.045 : 0.025,
              hlColor: isStrap ? HL_EMISSIVE_STRAP : isLightCream ? HL_EMISSIVE_CREAM : HL_EMISSIVE_DEFAULT
            });
          }
          return cloned;
        };

        for (const grp of compGroups[compId]) {
          grp.traverse((obj) => {
            if (obj.userData.isHighlightHelper) return;
            const mesh = obj as THREE.Mesh;
            if (!mesh.isMesh || !mesh.material) return;
            if (Array.isArray(mesh.material)) {
              mesh.material = mesh.material.map((m) => cloneForComp(m));
            } else {
              mesh.material = cloneForComp(mesh.material);
            }
          });
        }
      }
    }

    if (!bracketsReady) {
      bracketsReady = true;
      focusBrackets.shell = createFocusBracket(top.group);
      focusBrackets.mcu = createFocusBracket(esp);
      focusBrackets.imu = createFocusBracket(mpu);
      focusBrackets.power = createFocusBracket(battery);
      focusBrackets.siren = createFocusBracket(motor);
    }
  }

  /* ------------------------------ state ---------------------------------- */
  let disposed = false;
  let raf = 0;
  let lastNow = 0;
  let lastFrameNow = 0;
  let elapsed = 0;
  let aspect = 1;
  const camTarget = new THREE.Vector3();

  let autoClock = 0;
  let pNow = 0;

  let manualMode = false;
  let manualP = 0;
  let manualTarget = 0;
  let manualSpeed = 0.8;
  let manualYaw = 0.1;

  let spinFrozen = false;
  let frozenYaw = 0;
  let userYaw = 0;
  let userPitch = 0;

  let focusLayerIdx: number | null = null;
  const focusSlides = [0, 0, 0, 0, 0];
  let targetCamYaw: number | null = null;
  let targetCamPitch: number | null = null;

  let visible = true;
  let inViewport = true;
  let scrollPaused = false;
  let externalPaused = false;

  let activePointer: number | null = null;
  let dragging = false;
  let maxMove = 0;
  let downX = 0;
  let downY = 0;
  let lastX = 0;
  let lastY = 0;
  let downAt = 0;

  const ac = new AbortController();
  const sig = ac.signal;

  /* ------------------------------ helpers -------------------------------- */
  let lastExplodedHud = false;

  function isExplodedState(): boolean {
    return manualMode ? manualTarget === 1 : pNow >= 0.5;
  }

  function syncHud(): void {
    const exploded = isExplodedState();
    lastExplodedHud = exploded;
    if (toggleBtn) {
      toggleBtn.dataset.state = manualMode ? (exploded ? 'exploded' : 'assembled') : 'auto';
      toggleBtn.dataset.exploded = String(exploded);
    }
    if (toggleLabel) toggleLabel.textContent = exploded ? 'Assemble' : 'Explode';
    if (hintEl) {
      if (manualMode) {
        hintEl.textContent = `${coarsePointer ? 'Tap' : 'Click'} to ${exploded ? 'assemble' : 'explode'}`;
      } else {
        hintEl.textContent = coarsePointer ? 'Swipe to orbit' : 'Drag to orbit';
      }
    }
  }

  function setExplodedState(exploded: boolean): void {
    if (disposed) return;
    if (!manualMode) {
      manualMode = true;
      manualYaw = spinFrozen ? frozenYaw : wrapAngle(autoYaw(autoClock));
      manualP = pNow;
    }
    manualTarget = exploded ? 1 : 0;
    manualSpeed = 1 / (0.58 + 0.18 * Math.abs(manualTarget - manualP));
    syncHud();
    schedule();
  }

  function toggleExplode(): void {
    if (disposed) return;
    if (focusedComp !== null) {
      focusComponentState(null);
      options?.onComponentClick?.(null);
    }
    focusLayerIdx = null;
    targetCamYaw = null;
    targetCamPitch = null;
    setExplodedState(!isExplodedState());
  }

  function focusComponentState(id: SeizureComponentId | null): void {
    if (disposed) return;
    if (!id) {
      focusedComp = null;
      pendingShellSub = null;
      focusLayerIdx = null;
      targetCamYaw = null;
      targetCamPitch = null;
      if (!lastAnchorWasNull) {
        lastAnchorWasNull = true;
        options?.onAnchorUpdate?.(null);
      }
      schedule();
      return;
    }
    ensureComponentHighlightRig();
    focusedComp = id;
    if (id === 'shell') {
      focusedShellSub = pendingShellSub ?? 'top';
      pendingShellSub = null;
    } else {
      pendingShellSub = null;
    }
    const cfg = COMPONENT_FOCUS[id];
    setExplodedState(cfg.exploded);
    focusLayerIdx = cfg.layerIdx;
    targetCamYaw = cfg.yaw;
    targetCamPitch = cfg.pitch;
    schedule();
  }

  function applyHighlightMaterials(dt: number): void {
    if (!materialsIsolated) return;
    const k = Math.min(1, dt * 10);
    for (const compId of COMPONENT_IDS) {
      const targetHl = focusedComp === compId ? 1 : 0;
      const targetDim = focusedComp !== null && focusedComp !== compId ? 1 : 0;
      compHl[compId] += (targetHl - compHl[compId]) * k;
      compDim[compId] += (targetDim - compDim[compId]) * k;
      if (Math.abs(targetHl - compHl[compId]) < 0.002) compHl[compId] = targetHl;
      if (Math.abs(targetDim - compDim[compId]) < 0.002) compDim[compId] = targetDim;

      const h = compHl[compId];
      const d = compDim[compId];
      const states = compMatStates[compId];

      for (const st of states) {
        const mat = st.mat;
        if (d > 0.004) {
          mat.transparent = true;
          mat.depthWrite = false;
          // Keep dimmed layers as crisp, low-opacity architectural ghosts so front layers NEVER wash out the selected part
          const dimDrop = st.isLightCream ? 0.86 : st.isStrap ? 0.82 : 0.78;
          mat.opacity = st.baseOpacity * (1 - dimDrop * d);
          mat.color.copy(st.baseColor).lerp(DIM_COLOR, 0.16 * d);
          if (st.isLed) {
            if (!st.isTopLed) {
              mat.emissiveIntensity = st.baseEmissiveIntensity * (1 - 0.85 * d);
            }
          } else {
            mat.emissive.copy(st.baseEmissive);
            mat.emissiveIntensity = st.baseEmissiveIntensity * (1 - 0.8 * d);
          }
        } else if (h > 0.004) {
          mat.transparent = st.baseTransparent;
          mat.depthWrite = st.baseDepthWrite;
          mat.opacity = st.baseOpacity;
          mat.color.copy(st.baseColor);
          if (!st.isLed) {
            mat.emissive.copy(st.baseEmissive).lerp(st.hlColor, h);
            mat.emissiveIntensity = st.baseEmissiveIntensity + st.hlBoost * h;
          } else if (!st.isTopLed) {
            mat.emissiveIntensity = st.baseEmissiveIntensity * (1 + 0.25 * h);
          }
        } else {
          mat.transparent = st.baseTransparent;
          mat.depthWrite = st.baseDepthWrite;
          mat.opacity = st.baseOpacity;
          mat.color.copy(st.baseColor);
          mat.emissive.copy(st.baseEmissive);
          if (!st.isTopLed) mat.emissiveIntensity = st.baseEmissiveIntensity;
        }
      }

      const bracket = focusBrackets[compId];
      if (bracket) {
        const op = h * 0.85;
        bracket.material.opacity = op;
        bracket.lines.visible = op > 0.01;
      }
    }
  }

  function computeAnchorWorld(compId: SeizureComponentId): void {
    switch (compId) {
      case 'mcu':
        anchorWorld.set(0, 0.09, 0).applyMatrix4(esp.matrixWorld);
        break;
      case 'imu':
        anchorWorld.set(0, 0.03, 0).applyMatrix4(mpu.matrixWorld);
        break;
      case 'power':
        anchorWorld.set(-0.15, -0.17, 0.02).applyMatrix4(battery.matrixWorld);
        break;
      case 'siren':
        anchorWorld.set(-0.52, -0.24, 0).applyMatrix4(motor.matrixWorld);
        break;
      case 'shell':
        if (focusedShellSub === 'bottom') {
          anchorWorld.set(0, -0.22, 1.38).applyMatrix4(bottom.matrixWorld);
        } else {
          anchorWorld.set(0, 0.46, 0).applyMatrix4(top.group.matrixWorld);
        }
        break;
      case 'strap': {
        let bestDist = Infinity;
        for (const pt of strapLocalAnchors) {
          anchorCand.copy(pt).applyMatrix4(strap.matrixWorld);
          const dist = anchorCand.distanceToSquared(camera.position);
          if (dist < bestDist) {
            bestDist = dist;
            anchorWorld.copy(anchorCand);
          }
        }
        break;
      }
    }
  }

  function emitAnchor(force = false): void {
    if (!options?.onAnchorUpdate) return;
    if (focusedComp === null) {
      if (!lastAnchorWasNull) {
        lastAnchorWasNull = true;
        lastAnchorComp = null;
        options.onAnchorUpdate(null);
      }
      return;
    }
    const w = root.clientWidth;
    const h = root.clientHeight;
    if (w < 2 || h < 2) return;
    // Matrices are already fresh right after renderer.render(scene, camera)
    computeAnchorWorld(focusedComp);
    anchorProj.copy(anchorWorld).project(camera);
    const x = (anchorProj.x * 0.5 + 0.5) * w;
    const y = (-anchorProj.y * 0.5 + 0.5) * h;
    const visible =
      anchorProj.z >= -1 &&
      anchorProj.z <= 1 &&
      x >= -24 &&
      x <= w + 24 &&
      y >= -24 &&
      y <= h + 24;
    if (
      !force &&
      !lastAnchorWasNull &&
      lastAnchorComp === focusedComp &&
      lastAnchorVis === visible &&
      Math.abs(x - lastAnchorX) < 0.4 &&
      Math.abs(y - lastAnchorY) < 0.4
    ) {
      return;
    }
    lastAnchorWasNull = false;
    lastAnchorComp = focusedComp;
    lastAnchorX = x;
    lastAnchorY = y;
    lastAnchorVis = visible;
    options.onAnchorUpdate({ compId: focusedComp, x, y, visible });
  }

  function hitTestComponent(
    clientX: number,
    clientY: number
  ): { compId: SeizureComponentId; shellSub: 'top' | 'bottom' } | null {
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return null;
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObjects(hitRoots, true);
    let fallbackHit: { compId: SeizureComponentId; shellSub: 'top' | 'bottom' } | null = null;
    for (const hit of hits) {
      const compId = hit.object.userData?.seizureComp as SeizureComponentId | undefined;
      if (!compId) continue;
      let shellSub: 'top' | 'bottom' = 'top';
      if (compId === 'shell') {
        let cur: THREE.Object3D | null = hit.object;
        while (cur) {
          if (cur === bottom) {
            shellSub = 'bottom';
            break;
          }
          cur = cur.parent;
        }
      }
      // If a component is currently highlighted, prefer clicking through ghosted layers straight onto it
      if (focusedComp !== null && compId === focusedComp) {
        return { compId, shellSub };
      }
      if (!fallbackHit) fallbackHit = { compId, shellSub };
    }
    return fallbackHit;
  }

  function applyExplode(p: number): void {
    const explodedFactor = clamp01((p - 0.55) / 0.45);
    layers.forEach((layer, idx) => {
      const [a, b] = layer.win;
      const u = clamp01((p - a) / (b - a));
      const e = easeInOutCubic(u);
      layer.obj.position.y = layer.baseY + layer.offset * e;
      layer.obj.position.z = layer.baseZ + 0.54 * focusSlides[idx] * explodedFactor;
    });
  }

  function updateLeds(dt: number): void {
    elapsed += dt;
    const shellDim = compDim.shell;
    top.leds.forEach((led, i) => {
      const wave = 0.5 + 0.5 * Math.sin(elapsed * 1.9 - i * 0.55);
      const pulse = 0.86 + 0.24 * wave;
      led.material.emissiveIntensity = led.baseIntensity * (0.9 + 0.2 * wave) * (1 - 0.78 * shellDim);
      led.glow.opacity = clamp01(led.baseGlow * pulse * (1 - 0.88 * shellDim));
    });
  }

  function updateCamera(p: number, yaw: number): void {
    // Zoom out ahead of the staggered lift so the top shell stays in frame.
    const camEase = easeInOutSine(clamp01(p / 0.55));
    const fitA = FIT.assembled;
    const fitE = FIT.exploded;
    const needH = fitA.height + (fitE.height - fitA.height) * camEase;
    const needW = fitA.width + (fitE.width - fitA.width) * camEase;
    const targetY = fitA.targetY + (fitE.targetY - fitA.targetY) * camEase;
    const halfTan = Math.tan((FOV_DEG * Math.PI) / 360);
    const rH = needH / (2 * halfTan);
    const rW = needW / (2 * halfTan * Math.max(0.35, aspect));
    const radius = Math.max(rH, rW);
    const el = clamp(BASE_EL + camEase * 0.015 + userPitch, 0.14, 1.06);
    camTarget.set(0, targetY, 0);
    camera.position.set(
      radius * Math.sin(yaw) * Math.cos(el),
      camTarget.y + radius * Math.sin(el),
      radius * Math.cos(yaw) * Math.cos(el)
    );
    camera.lookAt(camTarget);
  }

  /* ------------------------------ render loop ---------------------------- */
  function commitBufferResize(): void {
    if (bufResizeTimer) {
      window.clearTimeout(bufResizeTimer);
      bufResizeTimer = 0;
    }
    if (disposed) return;
    const w = root.clientWidth;
    const h = root.clientHeight;
    if (w < 2 || h < 2) return;
    const dpr = Math.max(
      1,
      Math.min(window.devicePixelRatio || 1, pixelRatioCap, Math.sqrt(900000 / (w * h)))
    );
    if (w !== lastBufW || h !== lastBufH || Math.abs(dpr - lastBufDpr) > 0.02) {
      lastBufW = w;
      lastBufH = h;
      lastBufDpr = dpr;
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
    }
    aspect = w / h;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    needsRender = true;
  }

  function resize(immediateBuffer = false): void {
    const w = root.clientWidth;
    const h = root.clientHeight;
    if (w < 2 || h < 2) return;
    const nextAspect = w / h;
    if (Math.abs(nextAspect - aspect) > 0.0005) {
      aspect = nextAspect;
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      needsRender = true;
    }
    if (immediateBuffer || lastBufW === 0) {
      commitBufferResize();
    } else if (w !== lastBufW || h !== lastBufH) {
      // Defer GPU framebuffer reallocation until CSS width transition settles (0 distortion via camera.aspect!)
      if (bufResizeTimer) window.clearTimeout(bufResizeTimer);
      bufResizeTimer = window.setTimeout(() => {
        bufResizeTimer = 0;
        commitBufferResize();
        requestRender();
      }, 140);
    }
  }

  function isSceneAnimating(): boolean {
    if (!manualMode) return true;
    if (dragging) return true;
    if (manualP !== manualTarget) return true;
    if (targetCamYaw !== null || targetCamPitch !== null) return true;
    for (let i = 0; i < focusSlides.length; i++) {
      const target = focusLayerIdx === i ? 1 : 0;
      if (Math.abs(target - focusSlides[i]) > 0.003) return true;
    }
    if (materialsIsolated) {
      for (const compId of COMPONENT_IDS) {
        const targetHl = focusedComp === compId ? 1 : 0;
        const targetDim = focusedComp !== null && focusedComp !== compId ? 1 : 0;
        if (Math.abs(targetHl - compHl[compId]) > 0.003 || Math.abs(targetDim - compDim[compId]) > 0.003) {
          return true;
        }
      }
    }
    return false;
  }

  function update(dt: number): void {
    if (manualMode) {
      if (manualP !== manualTarget) {
        const dir = Math.sign(manualTarget - manualP);
        const step = dt * manualSpeed;
        manualP = dir > 0 ? Math.min(manualTarget, manualP + step) : Math.max(manualTarget, manualP - step);
      }
      pNow = manualP;
    } else {
      autoClock = (autoClock + Math.min(dt, 0.1)) % TOTAL;
      pNow = autoP(autoClock);
    }

    if (!manualMode && isExplodedState() !== lastExplodedHud) syncHud();

    const kSlide = Math.min(1, dt * 8);
    let slidesSum = 0;
    for (let i = 0; i < focusSlides.length; i++) {
      const target = focusLayerIdx === i ? 1 : 0;
      focusSlides[i] += (target - focusSlides[i]) * kSlide;
      if (Math.abs(target - focusSlides[i]) < 0.002) focusSlides[i] = target;
      slidesSum += focusSlides[i];
    }

    if (targetCamYaw !== null && !dragging) {
      const k = Math.min(1, dt * 6.5);
      const dyaw = wrapAngle(targetCamYaw - (manualYaw + userYaw));
      manualYaw += dyaw * k;
      const dpitch = (targetCamPitch ?? 0) - userPitch;
      userPitch += dpitch * k;
      if (Math.abs(dyaw) < 0.004 && Math.abs(dpitch) < 0.004) {
        manualYaw = targetCamYaw - userYaw;
        userPitch = targetCamPitch ?? 0;
        targetCamYaw = null;
        targetCamPitch = null;
      }
    }

    applyExplode(pNow);
    applyHighlightMaterials(dt);
    updateLeds(dt);

    // Recompute shadow map ONLY when geometry layers actually move (never on idle or camera orbit!)
    if (Math.abs(pNow - lastShadowP) > 0.001 || Math.abs(slidesSum - lastShadowSlidesSum) > 0.002) {
      lastShadowP = pNow;
      lastShadowSlidesSum = slidesSum;
      renderer.shadowMap.needsUpdate = true;
    }

    let yaw: number;
    if (manualMode) {
      yaw = manualYaw + userYaw;
    } else if (spinFrozen) {
      yaw = frozenYaw + userYaw;
    } else {
      yaw = autoYaw(autoClock);
    }
    updateCamera(pNow, yaw);
  }

  function clearIdleLedTimer(): void {
    if (idleLedTimer) {
      window.clearTimeout(idleLedTimer);
      idleLedTimer = 0;
    }
  }

  function frame(now: number): void {
    raf = 0;
    if (disposed) return;
    // Quantise to ~30 fps on low-power devices; skip extra repaint work.
    if (frameInterval && !needsRender && lastFrameNow && now - lastFrameNow < frameInterval - 1) {
      schedule();
      return;
    }
    const dt = lastNow ? Math.min(0.05, (now - lastNow) / 1000) : 0.016;
    lastNow = now;
    lastFrameNow = now;
    needsRender = false;
    update(dt);
    renderer.render(scene, camera);
    emitAnchor();

    if (isSceneAnimating()) {
      schedule();
    } else {
      // Scene is visually settled: drop to 0% GPU while inspecting internal boards,
      // or gentle 8fps LED shimmer when the top shell is clearly visible.
      lastNow = 0;
      if (focusedComp === null || focusedComp === 'shell') {
        clearIdleLedTimer();
        idleLedTimer = window.setTimeout(() => {
          idleLedTimer = 0;
          if (!disposed && visible && inViewport && !scrollPaused && !externalPaused) {
            needsRender = true;
            schedule();
          }
        }, 125);
      }
    }
  }

  function requestRender(): void {
    needsRender = true;
    clearIdleLedTimer();
    schedule();
  }

  function schedule(): void {
    if (disposed || raf) return;
    if (!visible || !inViewport || scrollPaused || externalPaused) return;
    raf = requestAnimationFrame(frame);
  }

  function pause(): void {
    clearIdleLedTimer();
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
    lastNow = 0;
    lastFrameNow = 0;
  }

  /* ------------------------------ input ---------------------------------- */
  function onPointerDown(e: PointerEvent): void {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    activePointer = e.pointerId;
    dragging = false;
    maxMove = 0;
    root.dataset.pointerActive = 'true';
    downX = lastX = e.clientX;
    downY = lastY = e.clientY;
    downAt = performance.now();
  }

  function onPointerMove(e: PointerEvent): void {
    if (activePointer === null) {
      if (e.pointerType !== 'touch' && options?.onComponentClick) {
        if (isExplodedState() && pNow >= 0.45) {
          const now = performance.now();
          if (now - lastHoverRaycastAt >= 90) {
            lastHoverRaycastAt = now;
            canvas.style.cursor = hitTestComponent(e.clientX, e.clientY) ? 'pointer' : '';
          }
        } else {
          canvas.style.cursor = '';
        }
      }
      return;
    }
    if (activePointer !== e.pointerId) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
    if (dist > maxMove) maxMove = dist;
    if (!dragging) {
      if (dist < 6) return;
      dragging = true;
      canvas.style.cursor = '';
      root.dataset.dragging = 'true';
      targetCamYaw = null;
      targetCamPitch = null;
      if (!manualMode && !spinFrozen) {
        spinFrozen = true;
        frozenYaw = wrapAngle(autoYaw(autoClock));
      }
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        /* pointer capture is best-effort */
      }
    }
    lastX = e.clientX;
    lastY = e.clientY;
    userYaw -= dx * 0.0072;
    userPitch = clamp(userPitch + dy * 0.0052, -0.34, 0.6);
    requestRender();
    if (e.cancelable) e.preventDefault();
  }

  function onPointerUp(e: PointerEvent): void {
    if (activePointer !== e.pointerId) return;
    const wasDragging = dragging;
    const moved = maxMove;
    activePointer = null;
    dragging = false;
    root.dataset.dragging = 'false';
    root.dataset.pointerActive = 'false';
    if (!wasDragging && moved < 6 && performance.now() - downAt < 700) {
      if (options?.onComponentClick && (isExplodedState() || pNow >= 0.45)) {
        const hit = hitTestComponent(e.clientX, e.clientY);
        if (hit) {
          if (hit.compId === 'shell') pendingShellSub = hit.shellSub;
          options.onComponentClick(hit.compId);
          return;
        }
        if (focusedComp !== null) {
          options.onComponentClick(null);
          return;
        }
      }
      toggleExplode();
    }
  }

  function onPointerCancel(e: PointerEvent): void {
    if (activePointer !== e.pointerId) return;
    activePointer = null;
    dragging = false;
    root.dataset.dragging = 'false';
    root.dataset.pointerActive = 'false';
  }

  function onPointerLeave(): void {
    if (activePointer === null) canvas.style.cursor = '';
  }

  canvas.addEventListener('pointerdown', onPointerDown, { signal: sig });
  canvas.addEventListener('pointermove', onPointerMove, { signal: sig, passive: false });
  canvas.addEventListener('pointerup', onPointerUp, { signal: sig });
  canvas.addEventListener('pointercancel', onPointerCancel, { signal: sig });
  canvas.addEventListener('pointerleave', onPointerLeave, { signal: sig });
  canvas.addEventListener('dragstart', (e) => e.preventDefault(), { signal: sig });

  toggleBtn?.addEventListener(
    'click',
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      toggleExplode();
    },
    { signal: sig }
  );

  root.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        if (!manualMode && !spinFrozen) {
          spinFrozen = true;
          frozenYaw = wrapAngle(autoYaw(autoClock));
        }
        if (e.key === 'ArrowLeft') userYaw += 0.16;
        if (e.key === 'ArrowRight') userYaw -= 0.16;
        if (e.key === 'ArrowUp') userPitch = clamp(userPitch - 0.07, -0.34, 0.6);
        if (e.key === 'ArrowDown') userPitch = clamp(userPitch + 0.07, -0.34, 0.6);
        requestRender();
      }
      // Keyboard toggle only when the stage itself is focused; the button
      // handles Enter/Space natively without double-toggling.
      if ((e.key === 'Enter' || e.key === ' ') && e.target === root) {
        e.preventDefault();
        toggleExplode();
      }
    },
    { signal: sig }
  );

  /* ------------------------------ observers ------------------------------ */
  const resizeObserver = new ResizeObserver(() => {
    resize(false);
    requestRender();
  });
  resizeObserver.observe(root);

  const viewObserver = new IntersectionObserver(
    (entries) => {
      const entry = entries[entries.length - 1];
      inViewport = entry.isIntersecting;
      if (inViewport) schedule();
      else pause();
    },
    { threshold: 0.04 }
  );
  viewObserver.observe(root);

  const onVisibility = () => {
    visible = !document.hidden;
    if (visible) schedule();
    else pause();
  };
  document.addEventListener('visibilitychange', onVisibility, { signal: sig });

  // Pause 3D render ticks during active page scrolling so laptop GPUs dedicate full frame budget to smooth scroll
  window.addEventListener(
    'portfolio:scroll-state',
    (ev) => {
      scrollPaused = Boolean((ev as CustomEvent<{ scrolling?: boolean }>).detail?.scrolling);
      if (scrollPaused) pause();
      else schedule();
    },
    { signal: sig }
  );

  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  const onMq = (ev: MediaQueryListEvent) => {
    if (ev.matches) fallback();
  };
  mq.addEventListener('change', onMq, { signal: sig });

  const onLost = (e: Event) => {
    e.preventDefault();
    fallback();
  };
  canvas.addEventListener('webglcontextlost', onLost, { signal: sig });

  window.addEventListener(
    'pagehide',
    (e) => {
      // Keep the scene alive for back-forward cache restores.
      if (!e.persisted) teardown();
    },
    { signal: sig }
  );
  window.addEventListener(
    'pageshow',
    (e) => {
      if (!e.persisted || disposed) return;
      visible = !document.hidden;
      resize();
      if (visible && inViewport) schedule();
    },
    { signal: sig }
  );

  /* ------------------------------ lifecycle ------------------------------ */
  function disposeResources(): void {
    clearIdleLedTimer();
    if (bufResizeTimer) {
      window.clearTimeout(bufResizeTimer);
      bufResizeTimer = 0;
    }
    resizeObserver.disconnect();
    viewObserver.disconnect();
    ac.abort();
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
    scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = (mesh as unknown as { material?: THREE.Material | THREE.Material[] }).material;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else if (mat) mat.dispose();
    });
    mats.dispose();
    contactTex.dispose();
    envRT.dispose();
    renderer.dispose();
  }

  function teardown(): void {
    if (disposed) return;
    disposed = true;
    disposeResources();
  }

  function fallback(): void {
    if (disposed) return;
    teardown();
    root.dataset.mode = 'fallback';
    root.dataset.dragging = 'false';
    root.removeAttribute('aria-describedby');
    root.removeAttribute('tabindex');
    onFallback?.();
  }

  // Initial frame (assembled, front 3/4) before revealing the canvas.
  root.dataset.mode = 'fallback';
  root.dataset.dragging = 'false';
  root.dataset.pointerActive = 'false';
  spinFrozen = false;
  autoClock = 0;
  resize();
  syncHud();
  update(0);
  renderer.render(scene, camera);
  root.dataset.mode = '3d';
  root.tabIndex = 0;
  root.setAttribute('aria-describedby', options?.ariaDescribedBy ?? 'seizure-3d-help');
  schedule();

  return {
    setExternalPause: (paused: boolean) => {
      if (disposed || externalPaused === paused) return;
      externalPaused = paused;
      if (externalPaused) pause();
      else requestRender();
    },
    setExploded: (exploded: boolean) => {
      setExplodedState(exploded);
      requestRender();
    },
    focusComponent: (id: SeizureComponentId | null) => {
      focusComponentState(id);
      requestRender();
    },
    resize: (immediateBuffer = false) => {
      if (disposed) return;
      resize(immediateBuffer);
      requestRender();
      emitAnchor(true);
    },
    dispose: () => {
      teardown();
      root.dataset.mode = 'fallback';
      root.dataset.dragging = 'false';
      root.dataset.pointerActive = 'false';
      root.removeAttribute('aria-describedby');
      root.removeAttribute('tabindex');
    }
  };
}
