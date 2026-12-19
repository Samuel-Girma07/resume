/**
 * Procedural canvas textures for the Seizure Safety System 3D armband.
 * Every map is drawn at runtime — no external image assets are fetched.
 */
import * as THREE from 'three';

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas2d(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function tex(canvas: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/* -------------------------------------------------------------------------- */
/* Soft glow sprite for status LEDs                                             */
/* -------------------------------------------------------------------------- */
export function makeGlowTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas2d(128, 128);
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, 'rgba(255,255,255,0.72)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.22)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* -------------------------------------------------------------------------- */
/* Micro-bump for matte cream plastic                                           */
/* -------------------------------------------------------------------------- */
export function makePlasticBump(): THREE.CanvasTexture {
  const size = 128;
  const [c, ctx] = canvas2d(size, size);
  const img = ctx.createImageData(size, size);
  const rand = mulberry32(7411);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 118 + Math.floor(rand() * 22);
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  return t;
}

/* -------------------------------------------------------------------------- */
/* Black woven Velcro / nylon strap                                             */
/* -------------------------------------------------------------------------- */
export function makeWeaveTexture(variant: 'strap' | 'fold' = 'strap'): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = canvas2d(size, size);
  const rand = mulberry32(variant === 'strap' ? 90210 : 31337);
  const dense = variant === 'fold' ? 16 : 12;
  const cell = size / dense;

  ctx.fillStyle = '#111214';
  ctx.fillRect(0, 0, size, size);

  // Horizontal weft rows (alternating over/under like a tight weave)
  for (let row = 0; row < dense; row++) {
    for (let col = 0; col < dense; col++) {
      const over = (row + col) % 2 === 0;
      const x = col * cell;
      const y = row * cell;
      const shade = 34 + Math.floor(rand() * 34) + (over ? 10 : 0);
      ctx.fillStyle = `rgb(${shade},${shade + 2},${shade + 5})`;
      const pad = cell * 0.13;
      const rw = cell - pad * 2;
      const rh = cell * (over ? 0.72 : 0.42);
      const rx = x + pad + (over ? 0 : cell * 0.16);
      const ry = y + (cell - rh) / 2 + (over ? 0 : cell * 0.14);
      ctx.beginPath();
      ctx.roundRect(rx, ry, rw, rh, cell * 0.18);
      ctx.fill();

      // Fiber highlight along the raised strands
      if (rand() > 0.22) {
        const hl = 88 + Math.floor(rand() * 46);
        ctx.fillStyle = `rgba(${hl},${hl + 3},${hl + 8},${over ? 0.5 : 0.3})`;
        ctx.fillRect(rx + rw * 0.16, ry + rh * (over ? 0.18 : 0.3), rw * (0.4 + rand() * 0.32), Math.max(1, rh * 0.14));
      }
    }
  }

  // Fine nylon fuzz
  for (let i = 0; i < 900; i++) {
    const v = 40 + Math.floor(rand() * 80);
    ctx.fillStyle = `rgba(${v},${v + 2},${v + 6},${0.1 + rand() * 0.2})`;
    ctx.fillRect(rand() * size, rand() * size, 1 + rand() * 1.6, 1 + rand() * 2.4);
  }

  // Subtle woven binding edge bands (top/bottom in V = strap edges)
  const edge = ctx.createLinearGradient(0, 0, 0, 20);
  edge.addColorStop(0, 'rgba(6,6,8,0.8)');
  edge.addColorStop(1, 'rgba(6,6,8,0)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, size, 20);
  ctx.save();
  ctx.translate(0, size);
  ctx.scale(1, -1);
  ctx.fillRect(0, 0, size, 20);
  ctx.restore();

  const t = tex(c, true);
  t.repeat.set(1, 1);
  return t;
}

/* -------------------------------------------------------------------------- */
/* Shared PCB drawing helpers                                                   */
/* -------------------------------------------------------------------------- */
interface PcbPalette {
  mask: string;
  maskEdge: string;
  trace: string;
  pad: string;
  silk: string;
}

function pcbBase(
  w: number,
  h: number,
  palette: PcbPalette,
  seed: number
): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const [c, ctx] = canvas2d(w, h);
  const rand = mulberry32(seed);
  ctx.fillStyle = palette.mask;
  ctx.fillRect(0, 0, w, h);

  // Fiberglass weave mottling
  for (let i = 0; i < 2400; i++) {
    const a = 0.02 + rand() * 0.05;
    ctx.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`;
    ctx.fillRect(rand() * w, rand() * h, 2 + rand() * 8, 1 + rand() * 3);
  }

  // Soft edge vignette to imply solder-mask pooling at the board edge
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, palette.maskEdge);
  grad.addColorStop(0.5, 'rgba(0,0,0,0)');
  grad.addColorStop(1, palette.maskEdge);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  return [c, ctx];
}

function drawTrace(
  ctx: CanvasRenderingContext2D,
  pts: Array<[number, number]>,
  color: string,
  width = 2.2
): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.stroke();
}

function drawVia(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, gold: string, hole = '#0c0d0e'): void {
  ctx.fillStyle = gold;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = hole;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.45, 0, Math.PI * 2);
  ctx.fill();
}

function drawPassive(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  body: string,
  cap = '#c9cdd2'
): void {
  ctx.fillStyle = cap;
  ctx.fillRect(x - w / 2 - 2, y - h / 2, w + 4, h);
  ctx.fillStyle = body;
  ctx.fillRect(x - w / 2, y - h / 2, w, h);
}

/* -------------------------------------------------------------------------- */
/* Black ESP32 dev board (1024 × 644 → board 2.42 × 1.52)                       */
/* -------------------------------------------------------------------------- */
export function makeEspPcbTexture(): THREE.CanvasTexture {
  const W = 1024;
  const H = 644;
  const palette: PcbPalette = {
    mask: '#0e1012',
    maskEdge: 'rgba(0,0,0,0.35)',
    trace: '#1c2427',
    pad: '#c9a24a',
    silk: 'rgba(224,228,226,0.82)'
  };
  const [c, ctx] = pcbBase(W, H, palette, 4401);
  const rand = mulberry32(552);

  // Dense routed traces on the right half (shield sits left of centre)
  for (let i = 0; i < 34; i++) {
    const y0 = 60 + (i % 12) * 44 + (rand() - 0.5) * 14;
    const x0 = 430 + rand() * 60;
    const x1 = 620 + rand() * 300;
    drawTrace(ctx, [[x0, y0], [x0 + 34, y0], [x0 + 58, y0 + (rand() - 0.5) * 40], [x1, y0 + (rand() - 0.5) * 70]], palette.trace, 2.4);
  }
  // Antenna keep-out hatch on far left
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  ctx.fillRect(28, 170, 92, 300);
  for (let y = 180; y < 470; y += 18) drawTrace(ctx, [[36, y], [112, y]], 'rgba(180,190,190,0.1)', 1.4);

  // Bus + mounting holes
  for (let i = 0; i < 16; i++) {
    const x = 56 + i * 60;
    drawVia(ctx, x, 38, 8, palette.pad);
    drawVia(ctx, x, H - 38, 8, palette.pad);
  }
  drawVia(ctx, 956, 320, 15, palette.pad);

  // Header holes along both long edges
  for (let i = 0; i < 15; i++) {
    const x = 108 + i * 57.7;
    drawVia(ctx, x, 88, 10, palette.pad);
    drawVia(ctx, x, H - 88, 10, palette.pad);
  }

  // Silkscreen labels
  ctx.fillStyle = palette.silk;
  ctx.font = '600 17px ui-monospace, monospace';
  ctx.textAlign = 'center';
  const frontLabels = ['3V3', 'EN', 'VP', 'VN', '34', '35', '32', '33', '25', '26', '27', '14', '12', '13', 'GND'];
  frontLabels.forEach((label, i) => ctx.fillText(label, 108 + i * 57.7, H - 56));
  const backLabels = ['VIN', 'GND', 'D13', 'D12', 'D14', 'D27', 'D26', 'D25', 'D33', 'D32', 'D35', 'D34', 'VN', 'VP', 'EN'];
  backLabels.forEach((label, i) => ctx.fillText(label, 108 + i * 57.7, 62));

  ctx.font = '700 26px ui-monospace, monospace';
  ctx.textAlign = 'left';
  ctx.fillText('ESP32-DEVKIT', 640, 66);
  ctx.font = '500 16px ui-monospace, monospace';
  ctx.fillStyle = 'rgba(224,228,226,0.55)';
  ctx.fillText('WROOM-32 · 38PIN', 642, 92);
  ctx.fillText('USB', 930, 300);
  drawTrace(ctx, [[640, 112], [990, 112], [990, 282]], palette.silk, 1.6);

  // Gold test pads + logo glyph
  for (let i = 0; i < 6; i++) drawVia(ctx, 640 + i * 22, 126, 5, palette.pad);
  drawVia(ctx, 700, 182, 24, palette.pad);
  drawVia(ctx, 760, 182, 24, palette.pad);
  ctx.fillStyle = '#101214';
  ctx.font = '700 22px ui-monospace, monospace';
  ctx.fillText('~', 686, 190);
  ctx.fillText('✓', 748, 190);

  // Discrete component footprints printed on mask
  const passiveSpots: Array<[number, number, number, number]> = [
    [520, 190, 30, 14], [560, 190, 30, 14], [520, 226, 30, 14], [566, 226, 30, 14],
    [620, 260, 34, 16], [662, 260, 34, 16], [712, 260, 34, 16], [800, 420, 30, 14],
    [838, 420, 30, 14], [880, 420, 30, 14], [520, 470, 30, 14], [560, 470, 30, 14],
    [600, 470, 30, 14], [642, 470, 30, 14], [860, 250, 30, 14], [900, 250, 30, 14]
  ];
  passiveSpots.forEach(([x, y, w, h], i) => {
    drawPassive(
      ctx,
      x + 26,
      y + 26,
      w,
      h,
      ['#b98a56', '#1c1d20', '#b9b4a2', '#2a2c30'][i % 4]
    );
  });

  const t = tex(c, true);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/* -------------------------------------------------------------------------- */
/* ESP RF shield brushed label                                                 */
/* -------------------------------------------------------------------------- */
export function makeShieldTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas2d(512, 408);
  const g = ctx.createLinearGradient(0, 0, 512, 408);
  g.addColorStop(0, '#d5d8db');
  g.addColorStop(0.45, '#b3b8bd');
  g.addColorStop(1, '#9ea4aa');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 408);
  const rand = mulberry32(99);
  for (let i = 0; i < 700; i++) {
    ctx.fillStyle = `rgba(255,255,255,${0.02 + rand() * 0.06})`;
    ctx.fillRect(0, rand() * 408, 512, 1);
  }
  ctx.strokeStyle = 'rgba(40,46,52,0.35)';
  ctx.lineWidth = 5;
  ctx.strokeRect(18, 18, 476, 372);

  ctx.fillStyle = 'rgba(36,42,47,0.82)';
  ctx.font = '700 54px ui-monospace, monospace';
  ctx.fillText('ESP32', 52, 132);
  ctx.font = '600 27px ui-monospace, monospace';
  ctx.fillText('WROOM-32', 54, 176);
  ctx.font = '500 18px ui-monospace, monospace';
  ctx.fillStyle = 'rgba(36,42,47,0.62)';
  ctx.fillText('802.11 b/g/n  Wi-Fi + BT', 54, 212);
  ctx.fillText('FCC ID: 2AC7Z-ESPWROOM32', 54, 348);
  // 2D data matrix
  const cell = 9;
  const ox = 392;
  const oy = 250;
  const mr = mulberry32(1987);
  for (let y = 0; y < 9; y++) {
    for (let x = 0; x < 9; x++) {
      const border = x === 0 || y === 8 || (x === 8 && y === 0);
      if (border || mr() > 0.5) {
        ctx.fillStyle = 'rgba(34,40,45,0.82)';
        ctx.fillRect(ox + x * cell, oy + y * cell, cell, cell);
      }
    }
  }
  const t = tex(c, true);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/* -------------------------------------------------------------------------- */
/* Blue MPU6050 breakout (768 × 452 → board 1.52 × 0.90)                        */
/* -------------------------------------------------------------------------- */
export function makeMpuPcbTexture(): THREE.CanvasTexture {
  const W = 768;
  const H = 452;
  const palette: PcbPalette = {
    mask: '#1a5cab',
    maskEdge: 'rgba(6,26,64,0.34)',
    trace: '#2f79cf',
    pad: '#e0b64f',
    silk: 'rgba(236,243,255,0.9)'
  };
  const [c, ctx] = pcbBase(W, H, palette, 6050);
  const rand = mulberry32(811);

  // Bus traces radiating from the sensor footprint to the header edge
  for (let i = 0; i < 12; i++) {
    const x = 150 + i * 31;
    drawTrace(ctx, [[x, 330], [x, 268], [x + (rand() - 0.5) * 26, 226]], palette.trace, 3.2);
  }
  for (let i = 0; i < 10; i++) {
    const y = 100 + i * 26;
    drawTrace(ctx, [[128, y], [220 + rand() * 30, y], [260, y + (rand() - 0.5) * 30]], palette.trace, 2.6);
  }
  drawTrace(ctx, [[520, 120], [640, 120], [690, 170]], palette.trace, 2.6);
  drawTrace(ctx, [[520, 360], [640, 360], [690, 310]], palette.trace, 2.6);

  // Gold corner mounting rings + 8-pin header row
  const holes: Array<[number, number]> = [
    [74, 74], [W - 74, 74], [74, H - 74], [W - 74, H - 74],
    [152, 92], [232, 92], [312, 92], [392, 92], [472, 92], [552, 92], [622, 92], [678, 92]
  ];
  holes.forEach(([x, y], i) => drawVia(ctx, x, y, i < 4 ? 27 : 15, palette.pad, '#0d2547'));
  // Extra square header pads near front edge
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = palette.pad;
    ctx.beginPath();
    ctx.roundRect(250 + i * 54, H - 106, 28, 28, 5);
    ctx.fill();
    ctx.fillStyle = '#123a70';
    ctx.beginPath();
    ctx.roundRect(258 + i * 54, H - 98, 12, 12, 3);
    ctx.fill();
  }
  for (let i = 0; i < 5; i++) drawVia(ctx, 168 + i * 28, 372, 8, palette.pad, '#0d2547');

  // Silkscreen
  ctx.fillStyle = palette.silk;
  ctx.font = '700 30px ui-monospace, monospace';
  ctx.fillText('MPU-6050', 128, H - 28);
  ctx.font = '600 18px ui-monospace, monospace';
  ctx.textAlign = 'right';
  ctx.fillText('GY-521 · 6-AXIS', W - 40, H - 30);
  ctx.textAlign = 'left';
  ctx.font = '600 16px ui-monospace, monospace';
  ['VCC', 'GND', 'SCL', 'SDA', 'XDA', 'XCL', 'AD0', 'INT'].forEach((l, i) => {
    ctx.save();
    ctx.translate(170 + i * 34, 146);
    ctx.fillText(l, 0, 0);
    ctx.restore();
  });
  ctx.beginPath();
  ctx.arc(W - 62, 62, 20, 0, Math.PI * 2);
  ctx.strokeStyle = palette.silk;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(W - 62, 62, 6, 0, Math.PI * 2);
  ctx.fillStyle = palette.silk;
  ctx.fill();

  const t = tex(c, true);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/* -------------------------------------------------------------------------- */
/* Green LiPo charger board (512 × 384 → board 0.78 × 0.58)                     */
/* -------------------------------------------------------------------------- */
export function makeChargerPcbTexture(): THREE.CanvasTexture {
  const W = 512;
  const H = 384;
  const palette: PcbPalette = {
    mask: '#1e7a45',
    maskEdge: 'rgba(4,30,16,0.36)',
    trace: '#2f9c5e',
    pad: '#e1ba57',
    silk: 'rgba(238,250,242,0.92)'
  };
  const [c, ctx] = pcbBase(W, H, palette, 803);
  const rand = mulberry32(101);
  for (let i = 0; i < 16; i++) {
    const y = 46 + i * 19;
    drawTrace(ctx, [[40, y], [150 + rand() * 50, y], [220, y + (rand() - 0.5) * 40], [380, y + (rand() - 0.5) * 54]], palette.trace, 2.4);
  }
  // Input solder pads (left) and mounting holes
  [[38, 96], [38, 156], [38, 250], [38, 310]].forEach(([x, y]) => drawVia(ctx, x, y, 17, palette.pad, '#0a2e1a'));
  drawVia(ctx, 474, 58, 11, palette.pad, '#0a2e1a');
  drawVia(ctx, 474, 326, 11, palette.pad, '#0a2e1a');
  // Passives
  const passives: Array<[number, number, number, number, string]> = [
    [160, 82, 30, 15, '#c7a06a'], [204, 82, 30, 15, '#c7a06a'], [160, 134, 30, 15, '#1c1d20'],
    [250, 308, 30, 15, '#c7a06a'], [296, 308, 30, 15, '#1c1d20'], [342, 308, 30, 15, '#c7a06a'],
    [132, 250, 28, 14, '#c7a06a'], [132, 296, 28, 14, '#1c1d20'], [290, 70, 28, 14, '#1c1d20']
  ];
  passives.forEach(([x, y, w, h, body]) => drawPassive(ctx, x, y, w, h, body));

  ctx.fillStyle = palette.silk;
  ctx.font = '700 24px ui-monospace, monospace';
  ctx.fillText('TP4056', 188, 206);
  ctx.font = '600 15px ui-monospace, monospace';
  ctx.fillText('Li-ion 1S', 190, 230);
  ctx.fillText('B+  B-', 62, 356);
  ctx.textAlign = 'right';
  ctx.fillText('USB-C 5V', W - 26, 44);
  const t = tex(c, true);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/* -------------------------------------------------------------------------- */
/* Small blue USB-C trigger board (512 × 372 → board 0.66 × 0.48)               */
/* -------------------------------------------------------------------------- */
export function makeUsbcPcbTexture(): THREE.CanvasTexture {
  const W = 512;
  const H = 372;
  const palette: PcbPalette = {
    mask: '#1657a6',
    maskEdge: 'rgba(5,22,58,0.34)',
    trace: '#2c74c9',
    pad: '#dfb64f',
    silk: 'rgba(234,242,255,0.9)'
  };
  const [c, ctx] = pcbBase(W, H, palette, 771);
  for (let i = 0; i < 10; i++) {
    const y = 74 + i * 23;
    drawTrace(ctx, [[96 + (i % 3) * 22, y], [190, y], [230 + (i % 2) * 14, 130 + (i % 4) * 36]], palette.trace, 2.4);
  }
  [[58, 66], [58, H - 66], [438, 64], [438, H - 64]].forEach(([x, y]) => drawVia(ctx, x, y, 16, palette.pad, '#0c2850'));
  ctx.fillStyle = palette.silk;
  ctx.font = '700 22px ui-monospace, monospace';
  ctx.fillText('USB-C', 170, H - 34);
  ctx.font = '600 15px ui-monospace, monospace';
  ctx.fillText('PD 5V TRIGGER', 120, 44);
  ctx.textAlign = 'center';
  ctx.fillText('+', 58, H - 18);
  ctx.fillText('−', 104, H - 18);
  const t = tex(c, true);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/* -------------------------------------------------------------------------- */
/* Battery wrap label                                                          */
/* -------------------------------------------------------------------------- */
export function makeBatteryTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas2d(512, 256);
  const g = ctx.createLinearGradient(0, 0, 512, 256);
  g.addColorStop(0, '#d9dcdf');
  g.addColorStop(0.35, '#c3c7cb');
  g.addColorStop(0.62, '#e3e6e8');
  g.addColorStop(1, '#b0b5ba');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 256);
  const rand = mulberry32(404);
  for (let i = 0; i < 150; i++) {
    ctx.fillStyle = `rgba(255,255,255,${0.03 + rand() * 0.05})`;
    ctx.fillRect(0, rand() * 256, 512, 1);
  }
  // Soft foil creases near edges
  ctx.strokeStyle = 'rgba(70,78,86,0.22)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(20, 30);
  ctx.lineTo(380, 24);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(22, 38);
  ctx.lineTo(380, 32);
  ctx.stroke();

  ctx.fillStyle = 'rgba(48,54,60,0.72)';
  ctx.font = '700 30px ui-monospace, monospace';
  ctx.fillText('Li-Po 3.7V', 46, 122);
  ctx.font = '600 19px ui-monospace, monospace';
  ctx.fillStyle = 'rgba(48,54,60,0.55)';
  ctx.fillText('1000mAh  3.7Wh  1C', 48, 154);
  ctx.font = '600 15px ui-monospace, monospace';
  ctx.fillText('Rechargeable Li-ion Polymer Battery', 48, 196);
  // small warning glyphs
  ctx.strokeStyle = 'rgba(48,54,60,0.5)';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(44, 212, 22, 22);
  ctx.beginPath();
  ctx.moveTo(50, 228);
  ctx.lineTo(60, 218);
  ctx.stroke();
  ctx.strokeRect(74, 212, 22, 22);
  ctx.beginPath();
  ctx.arc(85, 223, 6, 0, Math.PI * 2);
  ctx.stroke();
  const t = tex(c, true);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}
