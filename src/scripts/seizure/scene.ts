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
  offset: number;
  win: [number, number];
}

export interface ArmbandSceneHandle {
  dispose: () => void;
}

export function mountSeizureArmband(
  root: HTMLElement,
  onFallback?: () => void
): ArmbandSceneHandle {
  const canvasEl = root.querySelector<HTMLCanvasElement>('[data-seizure-canvas]');
  if (!canvasEl) throw new Error('Seizure 3D canvas missing');
  const canvas: HTMLCanvasElement = canvasEl;

  const toggleBtn = root.querySelector<HTMLButtonElement>('[data-seizure-toggle]');
  const toggleLabel = root.querySelector<HTMLElement>('[data-seizure-toggle-label]');
  const hintEl = root.querySelector<HTMLElement>('[data-seizure-hint]');
  const coarsePointer = window.matchMedia('(pointer: coarse)').matches;

  // Adaptive quality: low-power devices get a 1.5x pixel cap, smaller shadows,
  // and a 30 fps render cap. Capable desktops render at up to 2x / 60 fps.
  const lowPower = getPerfProfile().isLowPower;
  const pixelRatioCap = lowPower ? 1.5 : 2;
  const frameInterval = lowPower ? 1000 / 30 : 0;

  /* ---------------------------- renderer --------------------------------- */
  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    powerPreference: 'default',
    premultipliedAlpha: true
  });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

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
  const shadowSize = lowPower ? 512 : 1024;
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

  const layers: LayerRef[] = [
    { obj: top.group, baseY: 0, offset: 3.9, win: [0.0, 0.62] },
    { obj: esp, baseY: 0, offset: 3.14, win: [0.08, 0.7] },
    { obj: mpu, baseY: mpuBase.y, offset: 2.51, win: [0.16, 0.78] },
    { obj: battery, baseY: 0, offset: 2.05, win: [0.24, 0.86] },
    { obj: motor, baseY: 0, offset: 1.28, win: [0.32, 0.94] }
  ];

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

  let visible = true;
  let inViewport = true;
  let scrollPaused = false;

  let activePointer: number | null = null;
  let dragging = false;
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

  function toggleExplode(): void {
    if (disposed) return;
    if (!manualMode) {
      manualMode = true;
      manualYaw = spinFrozen ? frozenYaw : wrapAngle(autoYaw(autoClock));
      manualP = pNow;
      manualTarget = pNow < 0.5 ? 1 : 0;
    } else {
      manualTarget = manualTarget === 1 ? 0 : 1;
    }
    manualSpeed = 1 / (1.0 + 0.32 * Math.abs(manualTarget - manualP));
    syncHud();
  }

  function applyExplode(p: number): void {
    layers.forEach((layer) => {
      const [a, b] = layer.win;
      const u = clamp01((p - a) / (b - a));
      const e = easeInOutCubic(u);
      layer.obj.position.y = layer.baseY + layer.offset * e;
    });
  }

  function updateLeds(dt: number): void {
    elapsed += dt;
    top.leds.forEach((led, i) => {
      const wave = 0.5 + 0.5 * Math.sin(elapsed * 1.9 - i * 0.55);
      const pulse = 0.86 + 0.24 * wave;
      led.material.emissiveIntensity = led.baseIntensity * (0.9 + 0.2 * wave);
      led.glow.opacity = clamp01(led.baseGlow * pulse);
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
    const rW = needW / (2 * halfTan * Math.max(0.75, aspect));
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
  function resize(): void {
    const w = root.clientWidth;
    const h = root.clientHeight;
    if (w < 2 || h < 2) return;
    // Crisp on retina phones (small canvas), capped at 1.5x/2x and ~1.4 MP.
    const dpr = Math.min(window.devicePixelRatio || 1, pixelRatioCap, Math.sqrt(1400000 / (w * h)));
    renderer.setPixelRatio(Math.max(1, dpr));
    renderer.setSize(w, h, false);
    aspect = w / h;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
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

    applyExplode(pNow);
    updateLeds(dt);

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

  function frame(now: number): void {
    raf = 0;
    if (disposed) return;
    // Quantise to ~30 fps on low-power devices; skip extra repaint work.
    if (frameInterval && lastFrameNow && now - lastFrameNow < frameInterval - 1) {
      schedule();
      return;
    }
    const dt = lastNow ? Math.min(0.05, (now - lastNow) / 1000) : 0.016;
    lastNow = now;
    lastFrameNow = now;
    update(dt);
    renderer.render(scene, camera);
    schedule();
  }

  function schedule(): void {
    if (disposed || raf) return;
    if (!visible || !inViewport || scrollPaused) return;
    raf = requestAnimationFrame(frame);
  }

  function pause(): void {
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
    downX = lastX = e.clientX;
    downY = lastY = e.clientY;
    downAt = performance.now();
  }

  function onPointerMove(e: PointerEvent): void {
    if (activePointer !== e.pointerId) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    if (!dragging) {
      const totalDx = e.clientX - downX;
      const totalDy = e.clientY - downY;
      if (Math.hypot(totalDx, totalDy) < 7) return;
      dragging = true;
      root.dataset.dragging = 'true';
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
    if (e.cancelable) e.preventDefault();
  }

  function onPointerUp(e: PointerEvent): void {
    if (activePointer !== e.pointerId) return;
    const wasDragging = dragging;
    activePointer = null;
    dragging = false;
    root.dataset.dragging = 'false';
    if (!wasDragging && performance.now() - downAt < 700) {
      toggleExplode();
    }
  }

  function onPointerCancel(e: PointerEvent): void {
    if (activePointer !== e.pointerId) return;
    activePointer = null;
    dragging = false;
    root.dataset.dragging = 'false';
  }

  canvas.addEventListener('pointerdown', onPointerDown, { signal: sig });
  canvas.addEventListener('pointermove', onPointerMove, { signal: sig, passive: false });
  canvas.addEventListener('pointerup', onPointerUp, { signal: sig });
  canvas.addEventListener('pointercancel', onPointerCancel, { signal: sig });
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
    resize();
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
  spinFrozen = false;
  autoClock = 0;
  resize();
  syncHud();
  update(0);
  renderer.render(scene, camera);
  root.dataset.mode = '3d';
  root.tabIndex = 0;
  root.setAttribute('aria-describedby', 'seizure-3d-help');
  schedule();

  return {
    dispose: () => {
      teardown();
      root.dataset.mode = 'fallback';
      root.dataset.dragging = 'false';
      root.removeAttribute('aria-describedby');
      root.removeAttribute('tabindex');
    }
  };
}
