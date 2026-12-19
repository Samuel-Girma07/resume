/**
 * Circuit boards: black ESP dev board and blue MPU6050 breakout.
 * Coordinates are assembled-world for the ESP board and board-local for the MPU.
 */
import * as THREE from 'three';
import { roundedCylinderGeometry, roundedPlateGeometry, roundedSlabGeometry } from './geometry';
import { addBox, addIcLeads, addMesh, addPassives } from './helpers';
import type { ArmbandMaterials } from './materials';

/* --------------------------------------------------------------------------
   ESP dev board — centred on (0, 0.04, 0), PCB spans Y ∈ [0.015, 0.065]
   -------------------------------------------------------------------------- */
export function buildEspBoard(m: ArmbandMaterials): THREE.Group {
  const group = new THREE.Group();
  group.name = 'esp-board';

  addMesh(group, roundedSlabGeometry(2.42, 0.05, 1.52, 0.11, 0.014, 2, 6), m.pcbCore, 0, 0.04, 0);
  addMesh(group, new THREE.PlaneGeometry(2.38, 1.48), m.pcbEsp, 0, 0.0656, 0, {
    rx: -Math.PI / 2,
    cast: false
  });

  // RF shield can + brushed label
  addMesh(group, roundedSlabGeometry(1.03, 0.024, 0.85, 0.054, 0.01, 2, 5), m.metalDark, -0.38, 0.076, -0.03);
  addMesh(group, roundedSlabGeometry(0.98, 0.098, 0.8, 0.045, 0.02, 3, 6), m.shield, -0.38, 0.118, -0.03);
  addMesh(group, new THREE.PlaneGeometry(0.88, 0.7), m.shieldLabel, -0.38, 0.1682, -0.03, {
    rx: -Math.PI / 2,
    cast: false
  });

  // PCB antenna keep-out plate on the left end
  addMesh(group, roundedSlabGeometry(0.24, 0.022, 0.34, 0.03, 0.008, 2, 4), m.blackGloss, -1.0, 0.076, -0.02, {
    cast: false
  });
  for (let i = 0; i < 4; i++) {
    addBox(group, m.gold, 0.02, 0.008, 0.24 - i * 0.03, -1.09 + i * 0.06, 0.09, -0.02);
  }

  // Micro-USB receptacle on the right edge
  addMesh(group, roundedSlabGeometry(0.26, 0.125, 0.44, 0.035, 0.014, 2, 5), m.metal, 1.17, 0.1275, 0);
  addMesh(group, roundedPlateGeometry(0.34, 0.07, 0.03, 0.012), m.hole, 1.296, 0.1275, 0, {
    ry: Math.PI / 2,
    cast: false
  });
  addMesh(group, roundedPlateGeometry(0.26, 0.026, 0.01, 0.008), m.metalDark, 1.305, 0.1275, 0, {
    ry: Math.PI / 2,
    cast: false
  });

  // 2 × 15 pin headers (plastic strips on top, pins reaching down below the board)
  const stripGeo = roundedSlabGeometry(2.16, 0.062, 0.105, 0.02, 0.016, 2, 3);
  addMesh(group, stripGeo, m.blackGloss, 0, 0.095, 0.62);
  addMesh(group, stripGeo, m.blackGloss, 0, 0.095, -0.62);
  const pinGeo = new THREE.BoxGeometry(0.028, 0.212, 0.028);
  const pins = new THREE.InstancedMesh(pinGeo, m.metal, 30);
  const dummy = new THREE.Object3D();
  let idx = 0;
  for (const z of [0.62, -0.62]) {
    for (let i = 0; i < 15; i++) {
      dummy.position.set(-1.008 + i * 0.144, 0.03, z);
      dummy.updateMatrix();
      pins.setMatrixAt(idx++, dummy.matrix);
    }
  }
  pins.instanceMatrix.needsUpdate = true;
  pins.castShadow = false;
  pins.receiveShadow = true;
  group.add(pins);

  // USB-UART bridge (8-pin SOIC)
  addMesh(group, roundedSlabGeometry(0.2, 0.04, 0.14, 0.022, 0.008, 2, 3), m.chip, 0.42, 0.085, 0.16);
  addIcLeads(group, m.chipLeg, 0.42, 0.16, 0.2, 0.14, 0.066, 4);

  // Voltage regulator + crystal
  addMesh(group, roundedSlabGeometry(0.17, 0.045, 0.11, 0.02, 0.008, 2, 3), m.chip, 0.84, 0.0875, -0.34);
  addBox(group, m.chipLeg, 0.09, 0.012, 0.07, 0.84, 0.068, -0.34);
  addMesh(group, roundedSlabGeometry(0.18, 0.044, 0.078, 0.03, 0.012, 2, 4), m.metal, 0.52, 0.087, -0.36);

  // EN / BOOT tactile buttons
  [
    [0.66, 0.45],
    [0.66, -0.45]
  ].forEach(([x, z]) => {
    addMesh(group, roundedSlabGeometry(0.13, 0.04, 0.1, 0.02, 0.008, 2, 3), m.blackGloss, x, 0.085, z);
    addMesh(group, roundedCylinderGeometry(0.036, 0.04, 0.012, 16, 2), m.metal, x, 0.121, z);
  });

  // Electrolytic capacitors
  const capGeo = roundedCylinderGeometry(0.052, 0.095, 0.012, 18, 2);
  const capTop = new THREE.CylinderGeometry(0.024, 0.024, 0.008, 12);
  [
    [0.96, 0.36],
    [0.95, -0.16]
  ].forEach(([x, z]) => {
    addMesh(group, capGeo, m.metal, x, 0.1125, z);
    addMesh(group, capTop, m.blackGloss, x, 0.1605, z, { cast: false });
  });

  // Tiny power / TX LEDs
  addBox(group, m.ledTinyRed, 0.062, 0.032, 0.036, 0.7, 0.081, 0.31);
  addBox(group, m.ledTinyGreen, 0.062, 0.032, 0.036, 0.7, 0.081, 0.24);

  // Passives
  addPassives(
    group,
    m.passiveTan,
    [
      { x: 0.3, z: -0.5, ry: 0.1 },
      { x: 0.38, z: -0.5 },
      { x: 0.3, z: 0.51 },
      { x: 0.52, z: 0.51, ry: 0.2 },
      { x: 0.22, z: -0.3, ry: Math.PI / 2 },
      { x: 0.26, z: 0.3, ry: Math.PI / 2 },
      { x: 0.75, z: 0.1, ry: 0.3 },
      { x: 0.79, z: 0.18, ry: 0.3 }
    ],
    0.065
  );
  addPassives(
    group,
    m.passiveDark,
    [
      { x: 0.36, z: -0.25 },
      { x: 0.3, z: -0.17, ry: Math.PI / 2 },
      { x: 0.6, z: 0.3 },
      { x: 0.58, z: 0.37 },
      { x: 0.86, z: 0.17 },
      { x: 0.94, z: 0.06, ry: Math.PI / 2 },
      { x: 0.15, z: 0.3, ry: Math.PI / 2 },
      { x: 0.15, z: -0.38, ry: Math.PI / 2 }
    ],
    0.065
  );
  addPassives(
    group,
    m.passiveSilver,
    [
      { x: 0.2, z: 0.12, ry: Math.PI / 2, w: 0.062, h: 0.03, d: 0.036 },
      { x: 0.68, z: -0.26 },
      { x: 0.66, z: 0.13, ry: Math.PI / 2 }
    ],
    0.065
  );

  return group;
}

/* --------------------------------------------------------------------------
   MPU6050 breakout — board-local coordinates, 1.52 × 0.90, centred at origin
   -------------------------------------------------------------------------- */
export function buildMpuBoard(m: ArmbandMaterials): THREE.Group {
  const group = new THREE.Group();
  group.name = 'mpu-board';

  addMesh(group, roundedSlabGeometry(1.52, 0.04, 0.9, 0.075, 0.011, 2, 6), m.pcbCore, 0, 0, 0);
  addMesh(group, new THREE.PlaneGeometry(1.48, 0.86), m.pcbMpu, 0, 0.0207, 0, {
    rx: -Math.PI / 2,
    cast: false
  });

  // Gold-plated corner mounting rings
  const ringGeo = new THREE.TorusGeometry(0.082, 0.024, 8, 26);
  const holeGeo = new THREE.CylinderGeometry(0.058, 0.058, 0.02, 20);
  (
    [
      [-0.6, -0.29],
      [0.6, -0.29],
      [-0.6, 0.29],
      [0.6, 0.29]
    ] as Array<[number, number]>
  ).forEach(([x, z]) => {
    addMesh(group, ringGeo, m.gold, x, 0.0235, z, { rx: Math.PI / 2, cast: false });
    addMesh(group, holeGeo, m.hole, x, 0.021, z, { cast: false });
  });

  // QFN sensor package + leads
  addMesh(group, roundedSlabGeometry(0.26, 0.042, 0.26, 0.02, 0.008, 2, 3), m.chip, 0.04, 0.042, -0.03);
  addIcLeads(group, m.chipLeg, 0.04, -0.03, 0.26, 0.26, 0.0212, 6);
  // Pin-1 dimple
  addMesh(group, new THREE.CylinderGeometry(0.018, 0.018, 0.004, 12), m.groove, -0.045, 0.064, -0.115, {
    cast: false
  });

  // Companion SOIC
  addMesh(group, roundedSlabGeometry(0.18, 0.036, 0.12, 0.02, 0.007, 2, 3), m.chip, 0.3, 0.039, 0.17);
  addIcLeads(group, m.chipLeg, 0.3, 0.17, 0.18, 0.12, 0.0212, 4);

  // 8-pin header strip on the back edge (pins drop below the board)
  addMesh(group, roundedSlabGeometry(0.76, 0.046, 0.078, 0.02, 0.012, 2, 3), m.blackGloss, -0.02, 0.044, -0.345);
  for (let i = 0; i < 8; i++) {
    addBox(group, m.metal, 0.022, 0.1, 0.022, -0.363 + i * 0.098, -0.006, -0.345, { cast: false });
  }

  // Passives
  addPassives(
    group,
    m.passiveTan,
    [
      { x: -0.44, z: 0.2, w: 0.088, d: 0.052, h: 0.034 },
      { x: -0.44, z: -0.06, w: 0.088, d: 0.052, h: 0.034 },
      { x: -0.2, z: 0.15, ry: Math.PI / 2 },
      { x: 0.38, z: 0.28, ry: Math.PI / 2 },
      { x: 0.48, z: 0.02 }
    ],
    0.021
  );
  addPassives(
    group,
    m.passiveDark,
    [
      { x: -0.22, z: -0.12 },
      { x: 0.2, z: -0.12, ry: Math.PI / 2 },
      { x: 0.44, z: -0.16, ry: Math.PI / 2 },
      { x: 0.12, z: 0.26 },
      { x: -0.04, z: 0.26 },
      { x: 0.44, z: 0.22 }
    ],
    0.021
  );
  addPassives(
    group,
    m.passiveSilver,
    [
      { x: -0.16, z: -0.23, w: 0.09, d: 0.046, h: 0.034 },
      { x: 0.24, z: 0.26, ry: Math.PI / 2, w: 0.07, d: 0.036, h: 0.03 }
    ],
    0.021
  );

  return group;
}
