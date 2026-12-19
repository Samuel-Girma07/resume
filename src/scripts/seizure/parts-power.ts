/**
 * Power & alert hardware: silver LiPo pouch with Kapton band + green USB-C
 * charger, and the black cylindrical vibration/alert module with its blue
 * USB-C trigger board. Both groups keep their hook-up wires attached.
 */
import * as THREE from 'three';
import { roundedCylinderGeometry, roundedPlateGeometry, roundedSlabGeometry, wireGeometry } from './geometry';
import { addBox, addIcLeads, addMesh, addPassives } from './helpers';
import type { ArmbandMaterials } from './materials';

/* --------------------------------------------------------------------------
   LiPo pouch + charger (assembled-world coordinates inside the group)
   -------------------------------------------------------------------------- */
export function buildBatteryGroup(m: ArmbandMaterials): THREE.Group {
  const group = new THREE.Group();
  group.name = 'battery-charger';

  // Silver pouch: spans X ∈ [-1.38, 0.46], Y ∈ [-0.285, -0.115], Z ∈ [-0.5, 0.5]
  addMesh(group, roundedSlabGeometry(1.84, 0.17, 1.0, 0.1, 0.062, 4, 8), m.battery, -0.46, -0.2, 0);
  addMesh(group, new THREE.PlaneGeometry(1.62, 0.8), m.batteryLabel, -0.48, -0.1142, 0, {
    rx: -Math.PI / 2,
    cast: false
  });

  // Kapton tape wrapped around the right end
  addMesh(group, roundedSlabGeometry(0.25, 0.196, 1.06, 0.1, 0.066, 3, 8), m.kapton, 0.33, -0.2, 0);
  addMesh(group, roundedSlabGeometry(0.02, 0.2, 1.068, 0.1, 0.068, 2, 6), m.kaptonEdge, 0.208, -0.2, 0, {
    cast: false
  });
  addMesh(group, roundedSlabGeometry(0.02, 0.2, 1.068, 0.1, 0.068, 2, 6), m.kaptonEdge, 0.452, -0.2, 0, {
    cast: false
  });

  // --- Green USB-C charger board ---
  const charger = new THREE.Group();
  charger.position.set(0.86, -0.125, 0.06);
  charger.rotation.y = -0.16;
  group.add(charger);

  const top = 0.0175;
  addMesh(charger, roundedSlabGeometry(0.7, 0.035, 0.5, 0.075, 0.01, 2, 6), m.pcbCore, 0, 0, 0);
  addMesh(charger, new THREE.PlaneGeometry(0.66, 0.46), m.pcbCharger, 0, top + 0.0004, 0, {
    rx: -Math.PI / 2,
    cast: false
  });

  // USB-C receptacle on the right edge
  addMesh(charger, roundedSlabGeometry(0.2, 0.085, 0.25, 0.035, 0.014, 2, 5), m.metal, 0.44, 0.034, 0);
  addMesh(charger, roundedPlateGeometry(0.19, 0.058, 0.028, 0.012), m.hole, 0.542, 0.034, 0, {
    ry: Math.PI / 2,
    cast: false
  });
  addMesh(charger, roundedPlateGeometry(0.15, 0.02, 0.009, 0.008), m.metalDark, 0.551, 0.034, 0, {
    ry: Math.PI / 2,
    cast: false
  });

  // Charger IC + leads
  addMesh(charger, roundedSlabGeometry(0.15, 0.038, 0.15, 0.02, 0.007, 2, 3), m.chip, -0.11, 0.037, -0.02);
  addIcLeads(charger, m.chipLeg, -0.11, -0.02, 0.15, 0.15, 0.0182, 4);

  // Solder pads on the left edge (wires land here)
  const padGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.008, 16);
  addMesh(charger, padGeo, m.gold, -0.3, top + 0.004, 0.03, { cast: false });
  addMesh(charger, padGeo, m.gold, -0.3, top + 0.004, 0.13, { cast: false });

  addPassives(
    charger,
    m.passiveTan,
    [
      { x: -0.25, z: 0.17, w: 0.07, d: 0.034 },
      { x: -0.17, z: 0.17, w: 0.07, d: 0.034 },
      { x: 0.06, z: 0.17, w: 0.07, d: 0.034 },
      { x: 0.13, z: 0.17, ry: Math.PI / 2, w: 0.07, d: 0.034 },
      { x: -0.26, z: -0.17, ry: Math.PI / 2, w: 0.07, d: 0.034 },
      { x: 0.08, z: -0.17, w: 0.07, d: 0.034 }
    ],
    top
  );
  addPassives(
    charger,
    m.passiveDark,
    [
      { x: 0.17, z: -0.1, ry: Math.PI / 2, w: 0.065, d: 0.032 },
      { x: 0.07, z: -0.02, ry: Math.PI / 2, w: 0.065, d: 0.032 },
      { x: -0.03, z: 0.17, w: 0.065, d: 0.032 }
    ],
    top
  );
  addBox(charger, m.ledTinyRed, 0.06, 0.03, 0.034, -0.01, top + 0.015, 0.2);
  addBox(charger, m.ledTinyGreen, 0.06, 0.03, 0.034, 0.19, top + 0.015, 0.14);

  // Red / black battery leads looping from the pouch end to the charger pads
  const redGeo = wireGeometry(
    [
      [0.4, -0.165, -0.12],
      [0.55, -0.14, -0.2],
      [0.72, -0.072, -0.17],
      [0.72, -0.06, -0.02],
      [0.64, -0.094, 0.03],
      [0.555, -0.102, 0.04]
    ],
    0.028,
    56
  );
  const blackGeo = wireGeometry(
    [
      [0.4, -0.17, -0.02],
      [0.56, -0.145, 0.02],
      [0.77, -0.08, 0.04],
      [0.8, -0.062, 0.16],
      [0.72, -0.088, 0.18],
      [0.64, -0.1, 0.145],
      [0.585, -0.102, 0.135]
    ],
    0.028,
    56
  );
  addMesh(group, redGeo, m.wireRed, 0, 0, 0);
  addMesh(group, blackGeo, m.wireBlack, 0, 0, 0);

  return group;
}

/* --------------------------------------------------------------------------
   Alert motor/buzzer + small blue USB-C board (assembled-world coordinates)
   -------------------------------------------------------------------------- */
export function buildMotorGroup(m: ArmbandMaterials): THREE.Group {
  const group = new THREE.Group();
  group.name = 'motor-usbc';

  // Cylindrical vibration / buzzer module
  addMesh(group, roundedCylinderGeometry(0.335, 0.21, 0.036, 44, 5), m.blackMatte, -0.55, -0.325, 0);
  // Top face: sound hole + embossed ring + polarity mark
  addMesh(group, new THREE.CylinderGeometry(0.068, 0.068, 0.012, 22), m.hole, -0.55, -0.2175, 0, { cast: false });
  addMesh(group, new THREE.TorusGeometry(0.09, 0.012, 8, 30), m.blackGloss, -0.55, -0.2175, 0, {
    rx: Math.PI / 2,
    cast: false
  });
  addMesh(group, new THREE.TorusGeometry(0.048, 0.008, 8, 22), m.blackGloss, -0.43, -0.2178, 0.07, {
    rx: Math.PI / 2,
    cast: false
  });
  addBox(group, m.blackGloss, 0.05, 0.01, 0.01, -0.43, -0.2178, 0.07);
  // Seam around the base
  addMesh(group, new THREE.TorusGeometry(0.338, 0.009, 8, 48), m.blackGloss, -0.55, -0.388, 0, {
    rx: Math.PI / 2,
    cast: false
  });
  // Wire grommet
  addBox(group, m.blackGloss, 0.14, 0.085, 0.15, -0.235, -0.318, 0.03);

  // Mounting ear pointing front-left with screw hole
  const tab = new THREE.Group();
  tab.position.set(-0.55, 0, 0);
  tab.rotation.y = -2.53;
  group.add(tab);
  addMesh(tab, roundedSlabGeometry(0.34, 0.06, 0.2, 0.08, 0.022, 2, 6), m.blackMatte, 0.42, -0.405, 0);
  addMesh(tab, new THREE.CylinderGeometry(0.048, 0.048, 0.014, 20), m.hole, 0.52, -0.3735, 0, { cast: false });

  // --- Small blue USB-C trigger board ---
  const board = new THREE.Group();
  board.position.set(0.84, -0.33, 0.05);
  board.rotation.y = -0.1;
  group.add(board);

  const top = 0.0175;
  addMesh(board, roundedSlabGeometry(0.66, 0.035, 0.48, 0.07, 0.01, 2, 6), m.pcbCore, 0, 0, 0);
  addMesh(board, new THREE.PlaneGeometry(0.62, 0.44), m.pcbUsbc, 0, top + 0.0004, 0, {
    rx: -Math.PI / 2,
    cast: false
  });

  // USB-C receptacle
  addMesh(board, roundedSlabGeometry(0.2, 0.085, 0.24, 0.035, 0.014, 2, 5), m.metal, 0.36, 0.033, 0);
  addMesh(board, roundedPlateGeometry(0.19, 0.056, 0.026, 0.012), m.hole, 0.462, 0.033, 0, {
    ry: Math.PI / 2,
    cast: false
  });
  addMesh(board, roundedPlateGeometry(0.14, 0.02, 0.009, 0.008), m.metalDark, 0.471, 0.033, 0, {
    ry: Math.PI / 2,
    cast: false
  });

  // QFN controller
  addMesh(board, roundedSlabGeometry(0.16, 0.038, 0.16, 0.018, 0.007, 2, 3), m.chip, -0.04, 0.037, -0.03);
  addIcLeads(board, m.chipLeg, -0.04, -0.03, 0.16, 0.16, 0.0182, 5);

  // Gold corner mounting rings
  const ringGeo = new THREE.TorusGeometry(0.036, 0.013, 8, 20);
  [-0.27, 0.27].forEach((x) => {
    [-0.17, 0.17].forEach((z) => {
      addMesh(board, ringGeo, m.gold, x, 0.0195, z, { rx: Math.PI / 2, cast: false });
      addMesh(board, new THREE.CylinderGeometry(0.022, 0.022, 0.014, 12), m.hole, x, 0.0175, z, { cast: false });
    });
  });

  addPassives(
    board,
    m.passiveTan,
    [
      { x: -0.2, z: 0.12, w: 0.07, d: 0.034 },
      { x: -0.14, z: 0.15, ry: Math.PI / 2, w: 0.07, d: 0.034 },
      { x: 0.1, z: 0.13, w: 0.07, d: 0.034 },
      { x: 0.16, z: 0.13, ry: Math.PI / 2, w: 0.07, d: 0.034 }
    ],
    top
  );
  addPassives(
    board,
    m.passiveDark,
    [
      { x: 0.12, z: -0.14, ry: Math.PI / 2, w: 0.065, d: 0.032 },
      { x: 0.19, z: -0.06, w: 0.065, d: 0.032 },
      { x: -0.22, z: -0.06, ry: Math.PI / 2, w: 0.065, d: 0.032 }
    ],
    top
  );
  addBox(board, m.ledTinyRed, 0.06, 0.03, 0.034, 0.03, top + 0.015, 0.19);

  // Motor leads drooping across to the board pads
  const redGeo = wireGeometry(
    [
      [-0.24, -0.312, 0.06],
      [-0.1, -0.372, 0.13],
      [0.14, -0.405, 0.11],
      [0.36, -0.365, 0.06],
      [0.5, -0.318, 0.03],
      [0.565, -0.302, 0.015]
    ],
    0.025,
    56
  );
  const blackGeo = wireGeometry(
    [
      [-0.24, -0.322, -0.02],
      [-0.1, -0.385, 0.0],
      [0.16, -0.425, -0.02],
      [0.38, -0.38, 0.0],
      [0.52, -0.322, 0.08],
      [0.6, -0.302, 0.115]
    ],
    0.025,
    56
  );
  addMesh(group, redGeo, m.wireRed, 0, 0, 0);
  addMesh(group, blackGeo, m.wireBlack, 0, 0, 0);

  return group;
}
