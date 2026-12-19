/**
 * Structural armband parts: cream top shell (button, LEDs, grille, ports),
 * hollow cream bottom shell (screw bosses, strap slots, floor) and the
 * woven black hook-and-loop strap loop.
 */
import * as THREE from 'three';
import { roundedCylinderGeometry, roundedPlateGeometry, roundedRingGeometry, roundedSlabGeometry, ribbonGeometry, type RibbonSample } from './geometry';
import { addMesh, type MeshOpts } from './helpers';
import type { ArmbandMaterials } from './materials';

export interface LedBinding {
  material: THREE.MeshStandardMaterial;
  glow: THREE.SpriteMaterial;
  color: THREE.Color;
  baseIntensity: number;
  baseGlow: number;
}

export interface TopShellResult {
  group: THREE.Group;
  leds: LedBinding[];
}

/* --------------------------------------------------------------------------
   Top shell — sits at assembled Y ∈ [0.09, 0.50] (+ button & LEDs on top)
   -------------------------------------------------------------------------- */
export function buildTopShell(m: ArmbandMaterials): TopShellResult {
  const group = new THREE.Group();
  group.name = 'top-shell';

  const capGeo = roundedSlabGeometry(3.0, 0.32, 3.0, 0.46, 0.085, 5, 10);
  addMesh(group, capGeo, m.cream, 0, 0.34, 0);

  // Stepped inner lip that slips into the bottom tray when assembled
  const lipGeo = roundedSlabGeometry(2.84, 0.12, 2.84, 0.40, 0.032, 3, 8);
  addMesh(group, lipGeo, m.cream, 0, 0.14, 0);

  // Underside snap tabs at the four corners
  const tabGeo = roundedSlabGeometry(0.24, 0.12, 0.13, 0.035, 0.02, 2, 5);
  const tabPos: Array<[number, number]> = [
    [-1.02, 1.1],
    [1.02, 1.1],
    [-1.02, -1.1],
    [1.02, -1.1]
  ];
  tabPos.forEach(([x, z]) => addMesh(group, tabGeo, m.cream, x, 0.072, z, { cast: false }));

  // --- Tactile centre button ---
  const grooveGeo = new THREE.TorusGeometry(0.528, 0.026, 10, 72);
  addMesh(group, grooveGeo, m.groove, 0, 0.504, 0, { rx: Math.PI / 2, cast: false });
  const buttonGeo = roundedCylinderGeometry(0.508, 0.082, 0.034, 56, 5);
  addMesh(group, buttonGeo, m.creamLight, 0, 0.531, 0);
  // Soft inner ring on the button face (tooling detail)
  const btnRing = new THREE.TorusGeometry(0.4, 0.008, 8, 64);
  addMesh(group, btnRing, m.creamRecess, 0, 0.573, 0, { rx: Math.PI / 2, cast: false });

  // --- Status LEDs: red / amber / green ---
  const leds: LedBinding[] = [];
  const ledDefs: Array<{ x: number; mat: THREE.MeshStandardMaterial; glow: string; color: number }> = [
    { x: -0.335, mat: m.ledRed, glow: '#ff2a16', color: 0xff2a16 },
    { x: 0.0, mat: m.ledAmber, glow: '#ffab00', color: 0xffab00 },
    { x: 0.335, mat: m.ledGreen, glow: '#27e65c', color: 0x27e65c }
  ];
  const bezelGeo = roundedCylinderGeometry(0.112, 0.03, 0.012, 28, 2);
  const domeGeo = new THREE.SphereGeometry(0.086, 28, 18);
  ledDefs.forEach((def) => {
    addMesh(group, bezelGeo, m.groove, def.x, 0.505, -0.8, { cast: false });
    const dome = addMesh(group, domeGeo, def.mat, def.x, 0.521, -0.8, { cast: false });
    dome.scale.y = 0.62;
    const glowMat = new THREE.SpriteMaterial({
      map: m.glowTex,
      color: new THREE.Color(def.glow),
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false
    });
    const sprite = new THREE.Sprite(glowMat);
    sprite.position.set(def.x, 0.548, -0.8);
    sprite.scale.setScalar(0.36);
    group.add(sprite);
    leds.push({
      material: def.mat,
      glow: glowMat,
      color: new THREE.Color(def.color),
      baseIntensity: def.mat.emissiveIntensity,
      baseGlow: 0.55
    });
  });

  // --- Speaker grille: 10 staggered holes, bottom-right of the top face ---
  const gx = 0.86;
  const gz = 0.82;
  const holeOffsets: Array<[number, number]> = [];
  [-0.315, -0.105, 0.105, 0.315].forEach((dz) => holeOffsets.push([0, dz]));
  [-0.215, 0, 0.215].forEach((dz) => {
    holeOffsets.push([-0.205, dz], [0.205, dz]);
  });
  const holeGeo = new THREE.CylinderGeometry(0.062, 0.062, 0.016, 20);
  const bevelGeo = new THREE.TorusGeometry(0.07, 0.016, 8, 24);
  holeOffsets.forEach(([dx, dz]) => {
    addMesh(group, bevelGeo, m.creamRecess, gx + dx, 0.5, gz + dz, { rx: Math.PI / 2, cast: false });
    addMesh(group, holeGeo, m.hole, gx + dx, 0.495, gz + dz, { cast: false });
  });

  // --- Left side wall ports: USB-C + lanyard/slider pill ---
  const usbSlot = roundedPlateGeometry(0.34, 0.1, 0.048, 0.012);
  addMesh(group, usbSlot, m.hole, -1.494, 0.365, 0.12, { ry: -Math.PI / 2, cast: false });
  const usbTongue = roundedPlateGeometry(0.24, 0.034, 0.016, 0.008);
  addMesh(group, usbTongue, m.metalDark, -1.507, 0.365, 0.12, { ry: -Math.PI / 2, cast: false });
  const sliderSlot = roundedPlateGeometry(0.19, 0.062, 0.031, 0.012);
  addMesh(group, sliderSlot, m.groove, -1.494, 0.255, 0.12, { ry: -Math.PI / 2, cast: false });
  const sliderKnob = roundedPlateGeometry(0.08, 0.05, 0.025, 0.01);
  addMesh(group, sliderKnob, m.creamRecess, -1.508, 0.255, 0.12, { ry: -Math.PI / 2, cast: false });

  return { group, leds };
}

/* --------------------------------------------------------------------------
   Bottom shell — outer tray spans Y ∈ [-0.55, 0.14]
   -------------------------------------------------------------------------- */
export function buildBottomShell(m: ArmbandMaterials): THREE.Group {
  const group = new THREE.Group();
  group.name = 'bottom-shell';

  // Hollow rounded tray wall
  const ringGeo = roundedRingGeometry(3.0, 0.6, 3.0, 0.46, 0.125, 0.065, 4);
  addMesh(group, ringGeo, m.cream, 0, -0.16, 0);
  // Solid floor (its top face at Y = -0.37 forms the interior floor)
  const floorGeo = roundedSlabGeometry(3.0, 0.18, 3.0, 0.46, 0.07, 4, 10);
  addMesh(group, floorGeo, m.cream, 0, -0.46, 0);

  // Screw bosses rising from the floor
  const tallGeo = roundedCylinderGeometry(0.115, 0.4, 0.018, 24, 2);
  const shortGeo = roundedCylinderGeometry(0.115, 0.2, 0.018, 24, 2);
  const boreGeo = new THREE.CylinderGeometry(0.056, 0.056, 0.012, 18);
  const tallSpots: Array<[number, number]> = [
    [-0.42, -0.98],
    [-0.02, -0.98],
    [1.06, -1.02]
  ];
  tallSpots.forEach(([x, z]) => {
    addMesh(group, tallGeo, m.cream, x, -0.17, z);
    addMesh(group, boreGeo, m.hole, x, 0.032, z, { cast: false });
  });
  const shortSpots: Array<[number, number]> = [
    [-1.04, 0.99],
    [0.55, 1.01]
  ];
  shortSpots.forEach(([x, z]) => {
    addMesh(group, shortGeo, m.cream, x, -0.27, z);
    addMesh(group, boreGeo, m.hole, x, -0.169, z, { cast: false });
  });

  // Strap slots in the left / right walls (dark recess + subtle rim)
  const slotGeo = roundedPlateGeometry(0.46, 0.36, 0.16, 0.02);
  const rimGeo = new THREE.TorusGeometry(0.255, 0.014, 6, 4);
  [1, -1].forEach((side) => {
    const opts: MeshOpts = { ry: (side * Math.PI) / 2, cast: false };
    addMesh(group, slotGeo, m.hole, side * 1.492, -0.29, 0.63, opts);
    // Thin cream lip around the slot (subtle tooling highlight)
    const rim = addMesh(group, rimGeo, m.creamRecess, side * 1.504, -0.29, 0.63, opts);
    rim.scale.set(1, 0.7, 1);
  });

  return group;
}

/* --------------------------------------------------------------------------
   Woven strap loop — clipped inside the pod so the exploded tray stays clean
   -------------------------------------------------------------------------- */
function sampleEllipse(
  a: number,
  r: number,
  zc: number,
  th0: number,
  th1: number,
  step: number,
  sStart = 0,
  sOffset = 0
): RibbonSample[] {
  const out: RibbonSample[] = [];
  const n = Math.max(2, Math.ceil(Math.abs(th1 - th0) / step));
  let s = sStart;
  let prevX = 0;
  let prevZ = 0;
  for (let i = 0; i <= n; i++) {
    const th = th0 + ((th1 - th0) * i) / n;
    const x = a * Math.cos(th);
    const z = zc + r * Math.sin(th);
    const nxRaw = Math.cos(th) / a;
    const nzRaw = Math.sin(th) / r;
    const nLen = Math.hypot(nxRaw, nzRaw) || 1;
    if (i > 0) s += Math.hypot(x - prevX, z - prevZ);
    prevX = x;
    prevZ = z;
    out.push({ x, z, nx: nxRaw / nLen, nz: nzRaw / nLen, s: s + sOffset });
  }
  return out;
}

export function buildStrap(m: ArmbandMaterials): THREE.Group {
  const group = new THREE.Group();
  group.name = 'strap';

  const a = 2.6;
  const r = 1.2;
  const zc = -0.35;
  // Gap where the front of the band passes through the closed pod footprint
  const thetaC = Math.acos(1.4 / a);
  const main = sampleEllipse(a, r, zc, Math.PI - thetaC, Math.PI * 2 + thetaC, 0.045);
  const mainGeo = ribbonGeometry([main], 0.085, 0.36, -0.29, 1 / 0.42, 1 / 0.42, false);
  addMesh(group, mainGeo, m.strap, 0, 0, 0);

  // Overlapping folded end on the left side of the loop
  const fold = sampleEllipse(a + 0.075, r + 0.075, zc, 2.41, 3.87, 0.045, 0, 0.17);
  const foldGeo = ribbonGeometry([fold], 0.072, 0.385, -0.283, 1 / 0.36, 1 / 0.36, true);
  addMesh(group, foldGeo, m.strapFold, 0, 0, 0);

  return group;
}
