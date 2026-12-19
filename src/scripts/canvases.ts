/**
 * dvinci.tech-faithful Canvas Engine
 * 1. FlickeringGrid (2D Canvas): 2x2px squares on 4px pitch, Float32Array flicker + pointer glow
 * 2. HalftoneField (2D Canvas fBM dot matrix): 6px pitch, 4-octave fBM drift, Gaussian pointer lens,
 *    velocity ripple, 0.9s cubic ease-out radial hover reveal, quiet-zone center thinning,
 *    zero WebGL context eviction across iOS Safari & desktop.
 */

import { getPerfProfile } from './perf';

// Precomputed 256-entry white opacity LUT eliminates per-square rgba() string allocations
const WHITE_ALPHA_LUT: string[] = Array.from(
  { length: 256 },
  (_, i) => `rgba(255,255,255,${(i / 255).toFixed(3)})`
);
const TWO_PI = Math.PI * 2;

export function initFlickeringGrids(): void {
  const canvases = document.querySelectorAll<HTMLCanvasElement>('[data-flickering-grid]');
  if (!canvases.length) return;

  const perf = getPerfProfile();
  const staticOnly = perf.isConstrained;
  const minFrameMs = perf.isLowPower ? 50 : 33; // ~20fps low-end / ~30fps normal ambient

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
    let lastDpr = 0;
    let dpr = Math.min(window.devicePixelRatio || 1, perf.dprCap);
    let squares = new Float32Array(0);
    let inView = false;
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
      dpr = Math.min(window.devicePixelRatio || 1, perf.dprCap);
      if (w === lastW && h === lastH && dpr === lastDpr) return;
      lastW = w;
      lastH = h;
      lastDpr = dpr;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;

      cols = Math.ceil(w / pitch);
      rows = Math.ceil(h / pitch);
      squares = new Float32Array(cols * rows);
      for (let i = 0; i < squares.length; i++) {
        squares[i] = Math.random() * maxOpacity;
      }
      draw();
    };

    const draw = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const rSq = hoverRadius * hoverRadius;
      const usePointer = pointerActive && !staticOnly && !perf.isCoarsePointer;
      const baseSzPx = Math.max(1, Math.round(squareSize * dpr));
      for (let c = 0; c < cols; c++) {
        const cx = c * pitch;
        const colOffset = c * rows;
        const dx = cx - smoothX;
        const dxSq = dx * dx;
        const checkPtrCol = usePointer && dxSq < rSq;
        for (let r = 0; r < rows; r++) {
          const cy = r * pitch;
          let op = squares[colOffset + r];
          let szPx = baseSzPx;
          let xPx = Math.round(cx * dpr);
          let yPx = Math.round(cy * dpr);

          if (checkPtrCol) {
            const dy = cy - smoothY;
            const distSq = dxSq + dy * dy;
            if (distSq < rSq) {
              const factor = 1 - Math.sqrt(distSq) / hoverRadius;
              op = Math.min(0.6, op + 0.16 * factor);
              const sz = squareSize * (1 + 0.3 * factor);
              const offset = (sz - squareSize) * 0.5;
              szPx = Math.max(1, Math.round(sz * dpr));
              xPx = Math.round((cx - offset) * dpr);
              yPx = Math.round((cy - offset) * dpr);
            }
          }

          if (op <= 0.005) continue;
          const lutIdx = op >= 1 ? 255 : (op * 255 + 0.5) | 0;
          ctx.fillStyle = WHITE_ALPHA_LUT[lutIdx];
          ctx.fillRect(xPx, yPx, szPx, szPx);
        }
      }
    };

    const tick = (now: number) => {
      if (!inView || document.hidden || staticOnly) {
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
      if (!staticOnly && !rafId && inView && !document.hidden) {
        lastTime = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    };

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
  const ambientMinFrameMs = perf.isLowPower ? 50 : 33; // ~20fps low-end / ~30fps normal

  canvases.forEach((canvas) => {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const ac = new AbortController();
    const { signal } = ac;

    const mode = canvas.dataset.halftone || 'project';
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

    const pitch = perf.isLowPower ? 8 : 6;
    let w = 1;
    let h = 1;
    let dpr = Math.min(window.devicePixelRatio || 1, perf.dprCap);
    let inView = false;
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
      dpr = Math.min(window.devicePixelRatio || 1, perf.dprCap);
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      if (alwaysActive) {
        originX = 0;
        originY = h * 0.5;
      }
      render();
    };

    const render = () => {
      const palette = PALETTES[mode] || PALETTES.project;
      ctx.fillStyle = palette.bg;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      if (reveal <= 0.005) return;

      const easedR = 1 - Math.pow(1 - reveal, 3);
      const maxDist = Math.hypot(w, h) * 1.05;
      const waveRadius = easedR * maxDist;

      const cols = Math.ceil(w / pitch);
      const rows = Math.ceil(h / pitch);
      const invScale = 1 / (Math.max(w, h) || 1);
      const tShiftX = time * 0.06;
      const tShiftY = time * 0.04;
      const usePtr = ptrInside && !staticOnly && !perf.isCoarsePointer;
      const invLensDenom = 1 / (78 * 78);

      for (let c = 0; c < cols; c++) {
        const x = c * pitch + pitch * 0.5;
        const xDpr = x * dpr;
        const qx = x * invScale * 2.2 + tShiftX;
        const dxOrigin = x - originX;
        const dxPtr = x - smoothX;
        for (let r = 0; r < rows; r++) {
          const y = r * pitch + pitch * 0.5;

          const distFromOrigin = Math.hypot(dxOrigin, y - originY);
          const mask = alwaysActive
            ? 1
            : smoothstep(waveRadius + 22, waveRadius - 22, distFromOrigin);
          if (mask <= 0.01) continue;

          // Center quiet zone for readable text on Show More pill
          let qMask = 1;
          if (quietZone) {
            const nx = (x / w - 0.5) * 2;
            const ny = (y / h - 0.5) * 2;
            const ell = Math.hypot(nx / 0.82, ny / 0.9);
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
            const dcSq = dxPtr * dxPtr + dyPtr * dyPtr;
            if (dcSq < 36000) {
              const dc = Math.sqrt(dcSq);
              const lens = Math.exp(-dcSq * invLensDenom);
              const ripple = vel * Math.sin(dc / 9 - time * 7) * Math.exp(-dc / 115);
              v = Math.min(1, v + lens * 0.55 + Math.max(0, ripple) * 0.25);
              hiMix = lens;
            }
          }

          // Wave front swell
          const front = !alwaysActive
            ? Math.exp(-Math.pow((distFromOrigin - waveRadius) / 26, 2)) * (1 - easedR)
            : 0;
          const radius = (v * 2.15 + front * 0.9) * mask * qMask;
          if (radius < 0.35) continue;

          const toneMix = smoothstep(0.3, 0.75, fbm(qx * 0.8 + 4.1, qy * 0.8 - 2.7));
          let cr = palette.deep[0] + (palette.warm[0] - palette.deep[0]) * toneMix;
          let cg = palette.deep[1] + (palette.warm[1] - palette.deep[1]) * toneMix;
          let cb = palette.deep[2] + (palette.warm[2] - palette.deep[2]) * toneMix;
          if (hiMix > 0.01) {
            cr += (palette.hi[0] - cr) * hiMix * 0.8;
            cg += (palette.hi[1] - cg) * hiMix * 0.8;
            cb += (palette.hi[2] - cb) * hiMix * 0.8;
          }

          ctx.fillStyle = `rgb(${cr | 0},${cg | 0},${cb | 0})`;
          ctx.beginPath();
          ctx.arc(xDpr, y * dpr, radius * dpr, 0, TWO_PI);
          ctx.fill();
        }
      }
    };

    const tick = (now: number) => {
      if (!inView || document.hidden || !isHostVisible()) {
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
      if (!rafId && inView && !document.hidden && isHostVisible()) {
        lastTs = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    };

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
