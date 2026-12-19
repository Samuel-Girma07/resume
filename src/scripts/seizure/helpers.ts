import * as THREE from 'three';

export interface MeshOpts {
  rx?: number;
  ry?: number;
  rz?: number;
  cast?: boolean;
  receive?: boolean;
}

/** Adds a mesh with shared geometry/material at a local position. */
export function addMesh(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
  opts: MeshOpts = {}
): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  if (opts.rx) mesh.rotation.x = opts.rx;
  if (opts.ry) mesh.rotation.y = opts.ry;
  if (opts.rz) mesh.rotation.z = opts.rz;
  mesh.castShadow = opts.cast ?? true;
  mesh.receiveShadow = opts.receive ?? true;
  parent.add(mesh);
  return mesh;
}

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);

/** Axis-aligned (or Y-rotated) box built from one shared unit cube geometry. */
export function addBox(
  parent: THREE.Object3D,
  mat: THREE.Material,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  opts: MeshOpts = {}
): THREE.Mesh {
  const mesh = addMesh(parent, UNIT_BOX, mat, x, y, z, opts);
  mesh.scale.set(w, h, d);
  return mesh;
}

export interface PassiveSpec {
  x: number;
  z: number;
  w?: number;
  h?: number;
  d?: number;
  ry?: number;
  y?: number;
}

/** Instanced batch of SMD passives sitting on a board surface. */
export function addPassives(
  parent: THREE.Object3D,
  mat: THREE.Material,
  specs: PassiveSpec[],
  boardTopY: number,
  defaultH = 0.026
): THREE.InstancedMesh {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mesh = new THREE.InstancedMesh(geo, mat, specs.length);
  const dummy = new THREE.Object3D();
  specs.forEach((s, i) => {
    const w = s.w ?? 0.07;
    const h = s.h ?? defaultH;
    const d = s.d ?? 0.036;
    dummy.position.set(s.x, (s.y ?? boardTopY) + h / 2, s.z);
    dummy.rotation.set(0, s.ry ?? 0, 0);
    dummy.scale.set(w, h, d);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

/** Adds tiny gull-wing leads around a rectangular IC package in one instanced draw call. */
export function addIcLeads(
  parent: THREE.Object3D,
  mat: THREE.Material,
  cx: number,
  cz: number,
  bodyW: number,
  bodyD: number,
  baseY: number,
  countPerSide = 4
): void {
  const leadW = 0.026;
  const leadD = 0.026;
  const leadH = 0.016;
  const spanX = bodyW * 0.72;
  const spanZ = bodyD * 0.72;
  const mesh = new THREE.InstancedMesh(UNIT_BOX, mat, Math.max(1, countPerSide) * 4);
  const dummy = new THREE.Object3D();
  let index = 0;
  const place = (x: number, z: number): void => {
    dummy.position.set(x, baseY + leadH / 2, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(leadW, leadH, leadD);
    dummy.updateMatrix();
    mesh.setMatrixAt(index++, dummy.matrix);
  };

  for (let i = 0; i < countPerSide; i++) {
    const tx = countPerSide === 1 ? 0 : (i / (countPerSide - 1) - 0.5) * spanX;
    const tz = countPerSide === 1 ? 0 : (i / (countPerSide - 1) - 0.5) * spanZ;
    // left / right sides
    place(cx - bodyW / 2 - leadW * 0.35, cz + tz);
    place(cx + bodyW / 2 + leadW * 0.35, cz + tz);
    // front / back sides
    place(cx + tx, cz - bodyD / 2 - leadD * 0.35);
    place(cx + tx, cz + bodyD / 2 + leadD * 0.35);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  parent.add(mesh);
}
