/**
 * Shared PBR materials for the armband assembly.
 */
import * as THREE from 'three';
import {
  makeBatteryTexture,
  makeChargerPcbTexture,
  makeEspPcbTexture,
  makeGlowTexture,
  makeMpuPcbTexture,
  makePlasticBump,
  makeShieldTexture,
  makeUsbcPcbTexture,
  makeWeaveTexture
} from './textures';

export interface ArmbandMaterials {
  cream: THREE.MeshStandardMaterial;
  creamLight: THREE.MeshStandardMaterial;
  creamRecess: THREE.MeshStandardMaterial;
  groove: THREE.MeshStandardMaterial;
  hole: THREE.MeshStandardMaterial;
  pcbCore: THREE.MeshStandardMaterial;
  pcbEsp: THREE.MeshStandardMaterial;
  pcbMpu: THREE.MeshStandardMaterial;
  pcbCharger: THREE.MeshStandardMaterial;
  pcbUsbc: THREE.MeshStandardMaterial;
  shield: THREE.MeshStandardMaterial;
  shieldLabel: THREE.MeshStandardMaterial;
  metal: THREE.MeshStandardMaterial;
  metalDark: THREE.MeshStandardMaterial;
  gold: THREE.MeshStandardMaterial;
  battery: THREE.MeshStandardMaterial;
  batteryLabel: THREE.MeshStandardMaterial;
  kapton: THREE.MeshPhysicalMaterial;
  kaptonEdge: THREE.MeshStandardMaterial;
  blackMatte: THREE.MeshStandardMaterial;
  blackGloss: THREE.MeshStandardMaterial;
  chip: THREE.MeshStandardMaterial;
  chipLeg: THREE.MeshStandardMaterial;
  passiveTan: THREE.MeshStandardMaterial;
  passiveDark: THREE.MeshStandardMaterial;
  passiveSilver: THREE.MeshStandardMaterial;
  wireRed: THREE.MeshStandardMaterial;
  wireBlack: THREE.MeshStandardMaterial;
  strap: THREE.MeshStandardMaterial;
  strapFold: THREE.MeshStandardMaterial;
  ledRed: THREE.MeshStandardMaterial;
  ledAmber: THREE.MeshStandardMaterial;
  ledGreen: THREE.MeshStandardMaterial;
  ledTinyRed: THREE.MeshStandardMaterial;
  ledTinyGreen: THREE.MeshStandardMaterial;
  glowTex: THREE.CanvasTexture;
  dispose: () => void;
}

export function createMaterials(): ArmbandMaterials {
  const bump = makePlasticBump();
  const glowTex = makeGlowTexture();
  const espTex = makeEspPcbTexture();
  const shieldTex = makeShieldTexture();
  const mpuTex = makeMpuPcbTexture();
  const chargerTex = makeChargerPcbTexture();
  const usbcTex = makeUsbcPcbTexture();
  const batteryTex = makeBatteryTexture();
  const weaveTex = makeWeaveTexture('strap');
  const weaveFoldTex = makeWeaveTexture('fold');

  const cream = new THREE.MeshStandardMaterial({
    color: 0xe9e4d8,
    roughness: 0.62,
    metalness: 0.0,
    bumpMap: bump,
    bumpScale: 0.35
  });
  const creamLight = new THREE.MeshStandardMaterial({
    color: 0xf1ede3,
    roughness: 0.5,
    metalness: 0.0,
    bumpMap: bump,
    bumpScale: 0.25
  });
  const creamRecess = new THREE.MeshStandardMaterial({ color: 0xcfc8b8, roughness: 0.74 });
  const groove = new THREE.MeshStandardMaterial({ color: 0x8f8878, roughness: 0.85 });
  const hole = new THREE.MeshStandardMaterial({ color: 0x16150f, roughness: 0.95 });

  const pcbCore = new THREE.MeshStandardMaterial({ color: 0x0f1113, roughness: 0.55, metalness: 0.12 });
  const pcbEsp = new THREE.MeshStandardMaterial({ map: espTex, roughness: 0.42, metalness: 0.28 });
  const pcbMpu = new THREE.MeshStandardMaterial({ map: mpuTex, roughness: 0.4, metalness: 0.25 });
  const pcbCharger = new THREE.MeshStandardMaterial({ map: chargerTex, roughness: 0.42, metalness: 0.22 });
  const pcbUsbc = new THREE.MeshStandardMaterial({ map: usbcTex, roughness: 0.4, metalness: 0.25 });
  const shield = new THREE.MeshStandardMaterial({ color: 0xbfc5ca, roughness: 0.32, metalness: 0.88 });
  const shieldLabel = new THREE.MeshStandardMaterial({
    map: shieldTex,
    roughness: 0.38,
    metalness: 0.62
  });
  const metal = new THREE.MeshStandardMaterial({ color: 0xb9bec4, roughness: 0.28, metalness: 0.9 });
  const metalDark = new THREE.MeshStandardMaterial({ color: 0x6d7278, roughness: 0.36, metalness: 0.85 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xd7ac4a, roughness: 0.3, metalness: 0.92 });

  const battery = new THREE.MeshStandardMaterial({ color: 0xc8ccd0, roughness: 0.34, metalness: 0.78 });
  const batteryLabel = new THREE.MeshStandardMaterial({
    map: batteryTex,
    roughness: 0.32,
    metalness: 0.6
  });
  const kapton = new THREE.MeshPhysicalMaterial({
    color: 0xe3a613,
    roughness: 0.2,
    metalness: 0.2,
    clearcoat: 0.7,
    clearcoatRoughness: 0.25,
    emissive: 0x6a4300,
    emissiveIntensity: 0.16,
    transparent: true,
    opacity: 0.94
  });
  const kaptonEdge = new THREE.MeshStandardMaterial({ color: 0xb9850d, roughness: 0.28, metalness: 0.25 });

  const blackMatte = new THREE.MeshStandardMaterial({ color: 0x1a1b1e, roughness: 0.58, metalness: 0.16 });
  const blackGloss = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.32, metalness: 0.2 });
  const chip = new THREE.MeshStandardMaterial({ color: 0x18191c, roughness: 0.42, metalness: 0.08 });
  const chipLeg = new THREE.MeshStandardMaterial({ color: 0xc4c8cc, roughness: 0.32, metalness: 0.86 });
  const passiveTan = new THREE.MeshStandardMaterial({ color: 0xb28a5c, roughness: 0.58 });
  const passiveDark = new THREE.MeshStandardMaterial({ color: 0x222327, roughness: 0.5 });
  const passiveSilver = new THREE.MeshStandardMaterial({ color: 0xcfd2d5, roughness: 0.34, metalness: 0.6 });
  const wireRed = new THREE.MeshStandardMaterial({ color: 0xc6201d, roughness: 0.48 });
  const wireBlack = new THREE.MeshStandardMaterial({ color: 0x131314, roughness: 0.54 });

  const strap = new THREE.MeshStandardMaterial({
    map: weaveTex,
    bumpMap: weaveTex,
    bumpScale: 0.5,
    color: 0xdfe3ea,
    roughness: 0.93,
    metalness: 0.02,
    side: THREE.DoubleSide
  });
  const strapFold = new THREE.MeshStandardMaterial({
    map: weaveFoldTex,
    bumpMap: weaveFoldTex,
    bumpScale: 0.7,
    color: 0xcdd2da,
    roughness: 0.96,
    metalness: 0.02,
    side: THREE.DoubleSide
  });

  const makeLed = (color: number, emissive: number, intensity: number) =>
    new THREE.MeshStandardMaterial({
      color,
      emissive,
      emissiveIntensity: intensity,
      roughness: 0.25,
      metalness: 0.0,
      toneMapped: false
    });
  const ledRed = makeLed(0xff2f1f, 0xff1405, 1.9);
  const ledAmber = makeLed(0xffb800, 0xff8f00, 1.7);
  const ledGreen = makeLed(0x35e46a, 0x0bd23f, 1.7);
  const ledTinyRed = makeLed(0xff5a4c, 0xff2010, 1.2);
  const ledTinyGreen = makeLed(0x5ff28a, 0x18e050, 1.2);

  const textures = [glowTex, espTex, shieldTex, mpuTex, chargerTex, usbcTex, batteryTex, weaveTex, weaveFoldTex, bump];
  const materials = [
    cream, creamLight, creamRecess, groove, hole, pcbCore, pcbEsp, pcbMpu, pcbCharger, pcbUsbc,
    shield, shieldLabel, metal, metalDark, gold, battery, batteryLabel, kapton, kaptonEdge,
    blackMatte, blackGloss, chip, chipLeg, passiveTan, passiveDark, passiveSilver, wireRed, wireBlack,
    strap, strapFold, ledRed, ledAmber, ledGreen, ledTinyRed, ledTinyGreen
  ];

  return {
    cream, creamLight, creamRecess, groove, hole, pcbCore, pcbEsp, pcbMpu, pcbCharger, pcbUsbc,
    shield, shieldLabel, metal, metalDark, gold, battery, batteryLabel, kapton, kaptonEdge,
    blackMatte, blackGloss, chip, chipLeg, passiveTan, passiveDark, passiveSilver, wireRed, wireBlack,
    strap, strapFold, ledRed, ledAmber, ledGreen, ledTinyRed, ledTinyGreen, glowTex,
    dispose: () => {
      textures.forEach((t) => t.dispose());
      materials.forEach((m) => m.dispose());
    }
  };
}
