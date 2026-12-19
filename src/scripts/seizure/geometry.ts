/**
 * Small geometry helpers shared by the armband parts.
 * Shapes are authored in real-world-ish units (1 unit ≈ 30 mm) with Y up.
 */
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

function roundedRectShape(w: number, d: number, r: number): THREE.Shape {
  const hw = w / 2;
  const hd = d / 2;
  const rr = Math.min(r, hw, hd);
  const s = new THREE.Shape();
  s.moveTo(-hw + rr, -hd);
  s.lineTo(hw - rr, -hd);
  s.absarc(hw - rr, -hd + rr, rr, -Math.PI / 2, 0, false);
  s.lineTo(hw, hd - rr);
  s.absarc(hw - rr, hd - rr, rr, 0, Math.PI / 2, false);
  s.lineTo(-hw + rr, hd);
  s.absarc(-hw + rr, hd - rr, rr, Math.PI / 2, Math.PI, false);
  s.lineTo(-hw, -hd + rr);
  s.absarc(-hw + rr, -hd + rr, rr, Math.PI, Math.PI * 1.5, false);
  return s;
}

function smoothGeometry(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const merged = mergeVertices(geo, 1e-4);
  merged.computeVertexNormals();
  return merged;
}

/**
 * Rounded-square slab (width X, height Y, depth Z) with a fillet on every edge.
 * Built by extruding a rounded rectangle along Y so corners and edge fillets can
 * differ in radius (unlike RoundedBoxGeometry).
 */
export function roundedSlabGeometry(
  w: number,
  h: number,
  d: number,
  cornerRadius: number,
  bevel = 0.06,
  bevelSegments = 4,
  curveSegments = 8,
  taperTop = 1
): THREE.BufferGeometry {
  const b = Math.min(bevel, h / 2 - 0.001, w / 2 - 0.01, d / 2 - 0.01);
  const shapeW = w - b * 2;
  const shapeD = d - b * 2;
  const shape = roundedRectShape(shapeW, shapeD, Math.max(0.002, cornerRadius - b));
  const depth = Math.max(0.002, h - b * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: b > 0.0005,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments,
    curveSegments,
    steps: 1
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -(h / 2 - b), 0);
  void taperTop;
  return smoothGeometry(geo);
}

/** Hollow rounded tray: rounded-rect ring extruded along Y with rounded fillets. */
export function roundedRingGeometry(
  w: number,
  h: number,
  d: number,
  cornerRadius: number,
  wall: number,
  bevel = 0.06,
  bevelSegments = 4
): THREE.BufferGeometry {
  const b = Math.min(bevel, h / 2 - 0.001);
  const shapeW = w - b * 2;
  const shapeD = d - b * 2;
  const outer = roundedRectShape(shapeW, shapeD, Math.max(0.002, cornerRadius - b));
  const innerW = shapeW - wall * 2;
  const innerD = shapeD - wall * 2;
  const innerR = Math.max(0.01, cornerRadius - wall - b * 0.4);
  const hole = new THREE.Path();
  const ihw = innerW / 2;
  const ihd = innerD / 2;
  const ir = Math.min(innerR, ihw - 0.01, ihd - 0.01);
  hole.moveTo(-ihw + ir, ihd);
  hole.lineTo(ihw - ir, ihd);
  hole.absarc(ihw - ir, ihd - ir, ir, Math.PI / 2, 0, true);
  hole.lineTo(ihw, -ihd + ir);
  hole.absarc(ihw - ir, -ihd + ir, ir, 0, -Math.PI / 2, true);
  hole.lineTo(-ihw + ir, -ihd);
  hole.absarc(-ihw + ir, -ihd + ir, ir, -Math.PI / 2, -Math.PI, true);
  hole.lineTo(-ihw, ihd - ir);
  hole.absarc(-ihw + ir, ihd - ir, ir, Math.PI, Math.PI / 2, true);
  outer.holes.push(hole);

  const depth = Math.max(0.002, h - b * 2);
  const geo = new THREE.ExtrudeGeometry(outer, {
    depth,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments,
    curveSegments: 8,
    steps: 1
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -(h / 2 - b), 0);
  return smoothGeometry(geo);
}

/** Rounded cylinder / puck centered on Y=0 with small top & bottom fillets. */
export function roundedCylinderGeometry(
  radius: number,
  height: number,
  bevel = 0.03,
  radialSegments = 40,
  bevelSegments = 4
): THREE.BufferGeometry {
  const r = radius;
  const h = height;
  const b = Math.min(bevel, r * 0.45, h * 0.45);
  const pts: THREE.Vector2[] = [new THREE.Vector2(0, 0)];
  const half = h / 2;
  if (b <= 0.0001) {
    pts.push(new THREE.Vector2(r, 0), new THREE.Vector2(r, h), new THREE.Vector2(0, h));
  } else {
    pts.push(new THREE.Vector2(r - b, 0));
    for (let i = 1; i <= bevelSegments; i++) {
      const a = (i / bevelSegments) * (Math.PI / 2);
      pts.push(new THREE.Vector2(r - b + Math.sin(a) * b, b - Math.cos(a) * b));
    }
    pts.push(new THREE.Vector2(r, b));
    pts.push(new THREE.Vector2(r, h - b));
    for (let i = 1; i <= bevelSegments; i++) {
      const a = (i / bevelSegments) * (Math.PI / 2);
      pts.push(new THREE.Vector2(r - b + Math.cos(a) * b, h - b + Math.sin(a) * b));
    }
    pts.push(new THREE.Vector2(0, h));
  }
  const geo = new THREE.LatheGeometry(pts, radialSegments);
  geo.translate(0, -half, 0);
  return geo;
}

/** Rounded-rectangle outline as a flat shape (for HUD-style insets, slots, etc.). */
export function roundedPlateGeometry(w: number, h: number, r: number, depth = 0.02): THREE.BufferGeometry {
  const shape = roundedRectShape(w, h, r);
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 6 });
  return geo;
}

export interface RibbonSample {
  x: number;
  z: number;
  nx: number;
  nz: number;
  s: number;
}

/**
 * Builds a woven strap band from one or more runs of centreline samples.
 * Each sample carries its outward unit normal (nx, nz) in the XZ plane.
 */
export function ribbonGeometry(
  runs: RibbonSample[][],
  thickness: number,
  height: number,
  yCenter: number,
  uScale: number,
  vScale: number,
  caps = false
): THREE.BufferGeometry {
  const halfT = thickness / 2;
  const yMin = yCenter - height / 2;
  const yMax = yCenter + height / 2;
  const parts: THREE.BufferGeometry[] = [];

  const pushQuadStrip = (
    ringPoint: (smp: RibbonSample, side: -1 | 1) => [THREE.Vector3, THREE.Vector3],
    flip: boolean
  ) => {
    // ringPoint returns bottom & top vertices for the given side (side = -1 inner, +1 outer)
    runs.forEach((run) => {
      if (run.length < 2) return;
      const positions: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      run.forEach((smp, i) => {
        const [b, t] = ringPoint(smp, 1);
        positions.push(b.x, b.y, b.z, t.x, t.y, t.z);
        uvs.push(smp.s * uScale, 0, smp.s * uScale, height * vScale);
        if (i < run.length - 1) {
          const a = i * 2;
          const bI = a + 1;
          const c = a + 2;
          const d = a + 3;
          if (flip) indices.push(a, bI, c, bI, d, c);
          else indices.push(a, c, bI, bI, c, d);
        }
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setIndex(indices);
      g.computeVertexNormals();
      parts.push(g);
    });
  };

  const outerB = (s: RibbonSample) => new THREE.Vector3(s.x + s.nx * halfT, yMin, s.z + s.nz * halfT);
  const outerT = (s: RibbonSample) => new THREE.Vector3(s.x + s.nx * halfT, yMax, s.z + s.nz * halfT);
  const innerB = (s: RibbonSample) => new THREE.Vector3(s.x - s.nx * halfT, yMin, s.z - s.nz * halfT);
  const innerT = (s: RibbonSample) => new THREE.Vector3(s.x - s.nx * halfT, yMax, s.z - s.nz * halfT);

  // Outer wall
  pushQuadStrip((s, _side) => [outerB(s), outerT(s)], false);
  // Inner wall (flip winding)
  pushQuadStrip((s, _side) => [innerB(s), innerT(s)], true);

  // Top & bottom horizontal faces
  const pushHorizontal = (y: number, isTop: boolean) => {
    runs.forEach((run) => {
      if (run.length < 2) return;
      const positions: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      run.forEach((smp, i) => {
        const ix = smp.x - smp.nx * halfT;
        const iz = smp.z - smp.nz * halfT;
        const ox = smp.x + smp.nx * halfT;
        const oz = smp.z + smp.nz * halfT;
        positions.push(ix, y, iz, ox, y, oz);
        uvs.push(smp.s * uScale, 0, smp.s * uScale, thickness * vScale);
        if (i < run.length - 1) {
          const a = i * 2;
          const bI = a + 1;
          const c = a + 2;
          const d = a + 3;
          if (isTop) indices.push(a, c, bI, bI, c, d);
          else indices.push(a, bI, c, bI, d, c);
        }
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setIndex(indices);
      const merged = mergeVertices(g, 1e-4);
      merged.computeVertexNormals();
      parts.push(merged);
    });
  };
  // Note: with flat strip normals, top faces need to point +Y and bottom faces -Y.
  pushHorizontal(yMax, true);
  pushHorizontal(yMin, false);

  if (caps) {
    runs.forEach((run) => {
      if (run.length < 2) return;
      [run[0], run[run.length - 1]].forEach((smp, endIdx) => {
        const ib: [number, number, number] = [smp.x - smp.nx * halfT, yMin, smp.z - smp.nz * halfT];
        const it: [number, number, number] = [smp.x - smp.nx * halfT, yMax, smp.z - smp.nz * halfT];
        const ob: [number, number, number] = [smp.x + smp.nx * halfT, yMin, smp.z + smp.nz * halfT];
        const ot: [number, number, number] = [smp.x + smp.nx * halfT, yMax, smp.z + smp.nz * halfT];
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute([...ib, ...it, ...ob, ...ot], 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 0, 1, 1], 2));
        const flip = endIdx === 0;
        g.setIndex(flip ? [0, 1, 2, 1, 3, 2] : [0, 2, 1, 1, 2, 3]);
        g.computeVertexNormals();
        parts.push(g);
      });
    });
  }

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged!;
}

/** Tube along a smooth 3D curve — used for the red/black hookup wires. */
export function wireGeometry(points: Array<[number, number, number]>, radius: number, segments = 48): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)), false, 'catmullrom', 0.5);
  return new THREE.TubeGeometry(curve, segments, radius, 8, false);
}
