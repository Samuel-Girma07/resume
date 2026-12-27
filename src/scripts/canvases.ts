/**
 * dvinci.tech-faithful Canvas Engine
 * 1. FlickeringGrid (2D Canvas): 2x2px squares on 4px pitch, Float32Array flicker + pointer glow
 * 2. HalftoneField (2D Canvas fBM dot matrix): 6px pitch, 4-octave fBM drift, Gaussian pointer lens,
 *    velocity ripple, 0.9s cubic ease-out radial hover reveal, quiet-zone center thinning,
 *    zero WebGL context eviction across iOS Safari & desktop.
 */

import { getPerfProfile } from './perf';

// 32-bit white pixel word for zero-allocation ImageData squares
const LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
const alphaWord = (alpha: number) =>
  ((LITTLE_ENDIAN ? (alpha << 24) | 0xffffff : ((0xffffff << 8) | alpha) >>> 0) >>> 0);
const TWO_PI = Math.PI * 2;

export function initFlickeringGrids(): void {
  const canvases = document.querySelectorAll<HTMLCanvasElement>('[data-flickering-grid]');
  if (!canvases.length) return;

  const perf = getPerfProfile();
  const staticOnly = perf.isConstrained;
  const minFrameMs = perf.isLowPower ? 70 : 50; // ~15fps low-end / ~20fps ambient

  canvases.forEach((canvas) => {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const ac = new AbortController();
    const { signal } = ac;

    const squareSize = Number(canvas.dataset.squareSize || 2);
    const gridGap = Number(canvas.dataset.gridGap || 2);
    const pitch = squareSize + gridGap;
    const maxOpacity = Number(canvas.dataset.maxOpacity || 0.25);
    const flickerChance = Number(canvas.dataset.flickerChance || 0.3);
    const hoverRadius = Number(canvas.dataset.hoverRadius || 70);

    let cols = 0;
    let rows = 0;
    let lastW = 0;
    let lastH = 0;
    let squares = new Float32Array(0);
    let pixels = new Uint32Array(0);
    let image: ImageData | null = null;
    let inView = false;
    let scrollPaused = false;
    let rafId = 0;
    let lastTime = 0;
    let pointerX = -9999;
    let pointerY = -9999;
    let smoothX = -9999;
    let smoothY = -9999;
    let pointerActive = false;

    const host = canvas.parentElement;
    const endAnchorSel = host?.dataset.endAnchor;
    const endAnchorEl = endAnchorSel ? document.querySelector<HTMLElement>(endAnchorSel) : null;

    const syncAnchorHeight = () => {
      if (!host || !endAnchorEl) return;
      const hostTop = host.getBoundingClientRect().top + window.scrollY;
      const anchorBottom = endAnchorEl.getBoundingClientRect().bottom + window.scrollY;
      const targetH = Math.max(80, Math.round(anchorBottom - hostTop + 12));
      if (Math.abs(host.offsetHeight - targetH) >= 1) {
        host.style.height = `${targetH}px`;
      }
    };

    const setup = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      syncAnchorHeight();
      const rect = parent.getBoundingClientRect();
      const w = Math.max(1, Math.floor(rect.width));
      const h = Math.max(1, Math.floor(rect.height));
      if (w === lastW && h === lastH) return;
      lastW = w;
      lastH = h;
      // 1 buffer pixel per CSS pixel: putImageData is far cheaper than thousands of fillRect calls
      canvas.width = w;
      canvas.height = h;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;

      cols = Math.ceil(w / pitch);
      rows = Math.ceil(h / pitch);
      squares = new Float32Array(cols * rows);
      for (let i = 0; i < squares.length; i++) {
        squares[i] = Math.random() * maxOpacity;
      }
      pixels = new Uint32Array(w * h);
      image = new ImageData(new Uint8ClampedArray(pixels.buffer), w, h);
      draw();
    };

    const draw = () => {
      if (!image) return;
      const w = lastW;
      const h = lastH;
      pixels.fill(0);

      const rSq = hoverRadius * hoverRadius;
      const usePointer = pointerActive && !staticOnly && !perf.isCoarsePointer;
      const baseSz = Math.max(1, Math.round(squareSize));
      for (let c = 0; c < cols; c++) {
        const cx = c * pitch;
        const colOffset = c * rows;
        const dx = cx - smoothX;
        const dxSq = dx * dx;
        const checkPtrCol = usePointer && dxSq < rSq;
        for (let r = 0; r < rows; r++) {
          let op = squares[colOffset + r];
          let sz = baseSz;
          let grow = 0;
          const cy = r * pitch;
          if (checkPtrCol) {
            const dy = cy - smoothY;
            const distSq = dxSq + dy * dy;
            if (distSq < rSq) {
              const factor = 1 - Math.sqrt(distSq) / hoverRadius;
              op = Math.min(0.6, op + 0.16 * factor);
              const grown = squareSize * (1 + 0.3 * factor);
              sz = Math.max(1, Math.round(grown));
              grow = (grown - squareSize) * 0.5;
            }
          }
          if (op <= 0.005) continue;
          const word = alphaWord(Math.min(255, (op * 255 + 0.5) | 0));
          const x0 = Math.max(0, Math.round(cx - grow));
          const y0 = Math.max(0, Math.round(cy - grow));
          const x1 = Math.min(w, x0 + sz);
          const y1 = Math.min(h, y0 + sz);
          for (let y = y0; y < y1; y++) {
            const base = y * w;
            for (let x = x0; x < x1; x++) pixels[base + x] = word;
          }
        }
      }
      ctx.putImageData(image, 0, 0);
    };

    const tick = (now: number) => {
      if (!inView || document.hidden || staticOnly || scrollPaused) {
        rafId = 0;
        return;
      }
      if (lastTime > 0 && now - lastTime < minFrameMs) {
        rafId = requestAnimationFrame(tick);
        return;
      }
      const dt = Math.min((now - (lastTime || now)) / 1000, 0.1);
      lastTime = now;

      const prob = flickerChance * dt;
      for (let i = 0; i < squares.length; i++) {
        if (Math.random() < prob) {
          squares[i] = Math.random() * maxOpacity;
        }
      }
      if (pointerActive && !perf.isCoarsePointer) {
        const k = 1 - Math.exp(-6 * dt);
        smoothX += (pointerX - smoothX) * k;
        smoothY += (pointerY - smoothY) * k;
      }

      draw();
      rafId = requestAnimationFrame(tick);
    };

    const start = () => {
      if (!staticOnly && !scrollPaused && !rafId && inView && !document.hidden) {
        lastTime = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    };

    window.addEventListener(
      'portfolio:scroll-state',
      (ev) => {
        scrollPaused = Boolean((ev as CustomEvent<{ scrolling?: boolean }>).detail?.scrolling);
        if (scrollPaused) {
          if (rafId) {
            cancelAnimationFrame(rafId);
            rafId = 0;
          }
        } else {
          start();
        }
      },
      { signal }
    );

    if (host && !staticOnly && !perf.isCoarsePointer) {
      host.addEventListener('pointermove', (e) => {
        const rect = canvas.getBoundingClientRect();
        pointerX = e.clientX - rect.left;
        pointerY = e.clientY - rect.top;
        if (!pointerActive) {
          smoothX = pointerX;
          smoothY = pointerY;
          pointerActive = true;
        }
      }, { passive: true, signal });
      host.addEventListener('pointerleave', () => {
        pointerActive = false;
      }, { passive: true, signal });
    }

    const io = new IntersectionObserver(
      (entries) => {
        inView = entries[0]?.isIntersecting ?? false;
        if (inView) {
          if (staticOnly) draw();
          else start();
        } else if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      },
      { threshold: 0 }
    );
    io.observe(canvas);

    const ro = new ResizeObserver(setup);
    if (host) ro.observe(host);
    if (endAnchorEl) ro.observe(endAnchorEl);
    window.addEventListener('resize', setup, { passive: true, signal });
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (!signal.aborted) setup();
      }).catch(() => {});
    }

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && inView && !staticOnly) start();
      else if (document.hidden && rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }, { signal });

    window.addEventListener('pagehide', () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      io.disconnect();
      ro.disconnect();
      ac.abort();
    }, { once: true });

    setup();
  });
}

/* Fast trig-free integer hash + 3-octave fBM matching HalftoneField aesthetics */
function hash2(x: number, y: number): number {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function noise2(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number): number {
  let v = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < 3; i++) {
    v += amp * noise2(x * freq, y * freq);
    freq *= 2.02;
    amp *= 0.5;
  }
  return v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

interface Palette {
  bg: string;
  warm: [number, number, number];
  deep: [number, number, number];
  hi: [number, number, number];
}

const PALETTES: Record<string, Palette> = {
  project: {
    bg: '#0e0c0b',
    warm: [194, 65, 12],
    deep: [159, 18, 57],
    hi: [245, 158, 11]
  },
  emebet: {
    bg: '#17100c',
    warm: [245, 158, 11],
    deep: [154, 52, 18],
    hi: [254, 243, 199]
  },
  intake: {
    bg: '#ece5d8',
    warm: [245, 158, 11],
    deep: [154, 52, 18],
    hi: [28, 25, 23]
  },
  seizure: {
    bg: '#e9f1ec',
    warm: [45, 212, 191],
    deep: [15, 118, 110],
    hi: [200, 64, 43]
  },
  toast: {
    bg: '#14110a',
    warm: [245, 184, 46],
    deep: [185, 127, 12],
    hi: [255, 201, 77]
  }
};

export function initHalftoneFields(): void {
  const canvases = document.querySelectorAll<HTMLCanvasElement>('[data-halftone]');
  if (!canvases.length) return;

  const perf = getPerfProfile();
  const staticOnly = perf.isConstrained;
  const ambientMinFrameMs = perf.isLowPower ? 70 : 50; // ~15fps low-end / ~20fps ambient

  canvases.forEach((canvas) => {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const ac = new AbortController();
    const { signal } = ac;

    const mode = canvas.dataset.halftone || 'project';
    const palette = PALETTES[mode] || PALETTES.project;
    const TONE_BUCKETS = 6;
    const HI_BUCKETS = 3;
    const BUCKET_COUNT = TONE_BUCKETS * HI_BUCKETS;
    const bucketColors: string[] = [];
    for (let t = 0; t < TONE_BUCKETS; t++) {
      const tone = t / (TONE_BUCKETS - 1);
      const cr = palette.deep[0] + (palette.warm[0] - palette.deep[0]) * tone;
      const cg = palette.deep[1] + (palette.warm[1] - palette.deep[1]) * tone;
      const cb = palette.deep[2] + (palette.warm[2] - palette.deep[2]) * tone;
      for (let hi = 0; hi < HI_BUCKETS; hi++) {
        const mix = hi * 0.4 * 0.8;
        const rr = cr + (palette.hi[0] - cr) * mix;
        const rg = cg + (palette.hi[1] - cg) * mix;
        const rb = cb + (palette.hi[2] - cb) * mix;
        bucketColors.push(`rgb(${rr | 0},${rg | 0},${rb | 0})`);
      }
    }
    const bucketX: number[][] = Array.from({ length: BUCKET_COUNT }, () => []);
    const bucketY: number[][] = Array.from({ length: BUCKET_COUNT }, () => []);
    const bucketR: number[][] = Array.from({ length: BUCKET_COUNT }, () => []);
    const alwaysActive = canvas.dataset.alwaysActive === 'true';
    const quietZone = canvas.dataset.quiet === 'true';
    const toastHost = alwaysActive ? canvas.closest<HTMLElement>('.launch-toast') : null;
    const isHostVisible = () => !toastHost || toastHost.dataset.visible === 'true';
    const triggerSel = canvas.dataset.triggerSelector;
    let triggerEl: Element | null = canvas.parentElement;
    if (triggerSel) {
      try {
        triggerEl = canvas.closest(triggerSel) || canvas.parentElement;
      } catch {
        triggerEl = canvas.parentElement;
      }
    }

    const pitch = perf.isLowPower ? 9 : 7;
    let w = 1;
    let h = 1;
    const dpr = 1;
    let inView = false;
    let scrollPaused = false;
    let isActive = alwaysActive;
    let reveal = alwaysActive ? 1 : 0;
    let originX = 0;
    let originY = 0;
    let ptrX = -999;
    let ptrY = -999;
    let smoothX = -999;
    let smoothY = -999;
    let vel = 0;
    let ptrInside = false;
    let time = Math.random() * 20;
    let rafId = 0;
    let lastTs = 0;

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      w = Math.max(1, Math.floor(rect.width));
      h = Math.max(1, Math.floor(rect.height));
      canvas.width = w;
      canvas.height = h;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      if (alwaysActive) {
        originX = 0;
        originY = h * 0.5;
      }
      render();
    };

    const render = () => {
      ctx.fillStyle = palette.bg;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      if (reveal <= 0.005) return;

      const easedR = 1 - Math.pow(1 - reveal, 3);
      const maxDist = Math.sqrt(w * w + h * h) * 1.05;
      const waveRadius = easedR * maxDist;

      const cols = Math.ceil(w / pitch);
      const rows = Math.ceil(h / pitch);
      const invScale = 1 / (Math.max(w, h) || 1);
      const tShiftX = time * 0.06;
      const tShiftY = time * 0.04;
      const usePtr = ptrInside && !staticOnly && !perf.isCoarsePointer;
      const invLensDenom = 1 / (78 * 78);

      for (let b = 0; b < BUCKET_COUNT; b++) {
        bucketX[b].length = 0;
        bucketY[b].length = 0;
        bucketR[b].length = 0;
      }

      for (let c = 0; c < cols; c++) {
        const x = c * pitch + pitch * 0.5;
        const qx = x * invScale * 2.2 + tShiftX;
        const dxOrigin = x - originX;
        const dxPtr = x - smoothX;
        const dxPtrSq = dxPtr * dxPtr;
        const nxQuiet = (x / w - 0.5) * 2;
        for (let r = 0; r < rows; r++) {
          const y = r * pitch + pitch * 0.5;
          const dyOrigin = y - originY;
          const distFromOrigin = Math.sqrt(dxOrigin * dxOrigin + dyOrigin * dyOrigin);
          const mask = alwaysActive
            ? 1
            : smoothstep(waveRadius + 22, waveRadius - 22, distFromOrigin);
          if (mask <= 0.01) continue;

          // Center quiet zone for readable text on Show More pill
          let qMask = 1;
          if (quietZone) {
            const ny = (y / h - 0.5) * 2;
            const qxq = nxQuiet / 0.82;
            const qyq = ny / 0.9;
            const ell = Math.sqrt(qxq * qxq + qyq * qyq);
            const jitter = hash2(c, r) * 0.45;
            qMask = smoothstep(0.35, 1.32, ell + jitter);
            if (qMask <= 0.05) continue;
          }

          const qy = y * invScale * 2.2 - tShiftY;
          const n = fbm(qx, qy);
          let v = smoothstep(0.35, 0.72, n);

          let hiMix = 0;
          if (usePtr) {
            const dyPtr = y - smoothY;
            const dcSq = dxPtrSq + dyPtr * dyPtr;
            if (dcSq < 36000) {
              const dc = Math.sqrt(dcSq);
              const lens = Math.exp(-dcSq * invLensDenom);
              const ripple = vel * Math.sin(dc / 9 - time * 7) * Math.exp(-dc / 115);
              v = Math.min(1, v + lens * 0.55 + Math.max(0, ripple) * 0.25);
              hiMix = lens;
            }
          }

          // Wave front swell
          const frontDist = (distFromOrigin - waveRadius) / 26;
          const front = !alwaysActive
            ? Math.exp(-frontDist * frontDist) * (1 - easedR)
            : 0;
          const radius = (v * 2.15 + front * 0.9) * mask * qMask;
          if (radius < 0.35) continue;

          const toneMix = smoothstep(0.3, 0.75, fbm(qx * 0.8 + 4.1, qy * 0.8 - 2.7));
          const toneIdx = Math.min(TONE_BUCKETS - 1, (toneMix * (TONE_BUCKETS - 1) + 0.5) | 0);
          const hiIdx = hiMix > 0.55 ? 2 : hiMix > 0.16 ? 1 : 0;
          const b = toneIdx * HI_BUCKETS + hiIdx;
          bucketX[b].push(x * dpr);
          bucketY[b].push(y * dpr);
          bucketR[b].push(radius * dpr);
        }
      }

      // One fill call per color bucket instead of one per dot
      for (let b = 0; b < BUCKET_COUNT; b++) {
        const xs = bucketX[b];
        if (!xs.length) continue;
        const ys = bucketY[b];
        const rs = bucketR[b];
        ctx.fillStyle = bucketColors[b];
        ctx.beginPath();
        for (let k = 0; k < xs.length; k++) {
          ctx.moveTo(xs[k] + rs[k], ys[k]);
          ctx.arc(xs[k], ys[k], rs[k], 0, TWO_PI);
        }
        ctx.fill();
      }
    };

    const tick = (now: number) => {
      if (!inView || document.hidden || !isHostVisible() || (scrollPaused && !ptrInside)) {
        rafId = 0;
        return;
      }
      const isAmbientOnly = alwaysActive && !ptrInside;
      const frameGap = isAmbientOnly || perf.isLowPower ? ambientMinFrameMs : 0;
      if (frameGap > 0 && lastTs > 0 && now - lastTs < frameGap) {
        rafId = requestAnimationFrame(tick);
        return;
      }
      const dt = Math.min((now - (lastTs || now)) / 1000, 0.1);
      lastTs = now;

      if (!staticOnly) {
        time += dt;
        if (isActive && reveal < 1) {
          reveal = Math.min(1, reveal + dt / 0.9);
        } else if (!isActive && reveal > 0) {
          reveal = Math.max(0, reveal - dt / 0.6);
        }

        if (ptrInside && !perf.isCoarsePointer) {
          const k = 1 - Math.exp(-12 * dt);
          const dx = ptrX - smoothX;
          const dy = ptrY - smoothY;
          smoothX += dx * k;
          smoothY += dy * k;
          vel = Math.min(1, Math.hypot(dx, dy) * 0.03);
        } else {
          vel *= Math.exp(-4 * dt);
        }
      } else {
        reveal = isActive ? 1 : 0;
        vel = 0;
      }

      render();

      const stillNeedsFrames =
        !staticOnly && (alwaysActive ? !perf.isLowPower || ptrInside : isActive || reveal > 0.005);
      if (stillNeedsFrames) {
        rafId = requestAnimationFrame(tick);
      } else {
        rafId = 0;
      }
    };

    const kick = () => {
      if (!rafId && inView && !document.hidden && isHostVisible() && (!scrollPaused || ptrInside)) {
        lastTs = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    };

    window.addEventListener(
      'portfolio:scroll-state',
      (ev) => {
        scrollPaused = Boolean((ev as CustomEvent<{ scrolling?: boolean }>).detail?.scrolling);
        if (scrollPaused && !ptrInside) {
          if (rafId) {
            cancelAnimationFrame(rafId);
            rafId = 0;
          }
        } else if (!scrollPaused && inView && isHostVisible() && !staticOnly && (alwaysActive ? !perf.isLowPower : isActive || reveal > 0.005)) {
          kick();
        }
      },
      { signal }
    );

    if (triggerEl && !alwaysActive) {
      triggerEl.addEventListener('pointerenter', (ev) => {
        const e = ev as PointerEvent;
        const rect = canvas.getBoundingClientRect();
        originX = e.clientX - rect.left;
        originY = e.clientY - rect.top;
        ptrX = originX;
        ptrY = originY;
        smoothX = originX;
        smoothY = originY;
        ptrInside = true;
        isActive = true;
        if (staticOnly) {
          reveal = 1;
          render();
        } else {
          kick();
        }
      }, { passive: true, signal });

      triggerEl.addEventListener('pointermove', (ev) => {
        const e = ev as PointerEvent;
        const rect = canvas.getBoundingClientRect();
        ptrX = e.clientX - rect.left;
        ptrY = e.clientY - rect.top;
        ptrInside = true;
      }, { passive: true, signal });

      triggerEl.addEventListener('pointerleave', () => {
        ptrInside = false;
        isActive = false;
        if (staticOnly) {
          reveal = 0;
          render();
        } else {
          kick();
        }
      }, { passive: true, signal });
    } else if (triggerEl && alwaysActive && !staticOnly && !perf.isCoarsePointer) {
      triggerEl.addEventListener('pointermove', (ev) => {
        const e = ev as PointerEvent;
        const rect = canvas.getBoundingClientRect();
        ptrX = e.clientX - rect.left;
        ptrY = e.clientY - rect.top;
        if (!ptrInside) {
          smoothX = ptrX;
          smoothY = ptrY;
          ptrInside = true;
          kick();
        }
      }, { passive: true, signal });
      triggerEl.addEventListener('pointerleave', () => {
        ptrInside = false;
      }, { passive: true, signal });
    }

    const io = new IntersectionObserver(
      (entries) => {
        inView = entries[0]?.isIntersecting ?? false;
        if (inView) {
          if (staticOnly || (alwaysActive && perf.isLowPower)) render();
          else if (alwaysActive || isActive || reveal > 0) kick();
        } else if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      },
      { threshold: 0 }
    );
    io.observe(canvas);

    const ro = new ResizeObserver(resize);
    if (canvas.parentElement) ro.observe(canvas.parentElement);

    let mo: MutationObserver | null = null;
    if (toastHost) {
      mo = new MutationObserver(() => {
        if (isHostVisible()) {
          render();
          if (!staticOnly && !perf.isLowPower) kick();
        } else if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      });
      mo.observe(toastHost, { attributes: true, attributeFilter: ['data-visible'] });
    }

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && inView && isHostVisible() && !staticOnly && (alwaysActive ? !perf.isLowPower : isActive)) kick();
      else if (document.hidden && rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }, { signal });

    window.addEventListener('pagehide', () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      io.disconnect();
      ro.disconnect();
      mo?.disconnect();
      ac.abort();
    }, { once: true });

    resize();
  });
}
