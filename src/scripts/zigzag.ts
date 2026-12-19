/**
 * Scroll-Driven Fine Zig-Zag Trail + Hero Portrait Origin + Topography Footer Handoff
 * - Exact 1:1 scroll tracking (zero rubber-band lerp lag, single rAF coalesced per scroll)
 * - Originates from the Hero portrait's bottom rim orbital socket (#zz-start-anchor)
 * - Pre-sampled 240-point LUT Float32Array replaces costly repeated DOM getPointAtLength() calls
 * - Heavy SVG Gaussian blurs disabled automatically on coarse-pointer / narrow / low-core devices
 *   (falling back to crisp layered vector opacity strokes with 0 software blur cost!)
 * - Lands dead-center on #terrain-dock-anchor and fires a real 3D WebGL2 Topography pulse wave
 */

import { getPerfProfile } from './perf';

interface Point {
  x: number;
  y: number;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

const LUT_SAMPLES = 240;

function buildRoundedZigZagPath(pts: Point[], cornerRadius: number): string {
  if (pts.length < 2) return '';
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;

  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const next = pts[i + 1];

    const v1x = prev.x - curr.x;
    const v1y = prev.y - curr.y;
    const len1 = Math.hypot(v1x, v1y);

    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const len2 = Math.hypot(v2x, v2y);

    if (len1 < 2 || len2 < 2) {
      d += ` L ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
      continue;
    }

    const r = Math.min(cornerRadius, len1 * 0.44, len2 * 0.44);
    const inX = curr.x + (v1x / len1) * r;
    const inY = curr.y + (v1y / len1) * r;
    const outX = curr.x + (v2x / len2) * r;
    const outY = curr.y + (v2y / len2) * r;

    d += ` L ${inX.toFixed(1)} ${inY.toFixed(1)} Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} ${outX.toFixed(1)} ${outY.toFixed(1)}`;
  }

  const last = pts[pts.length - 1];
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
}

export function initScrollZigZag(): void {
  const shell = document.getElementById('page-shell');
  const svg = document.getElementById('scroll-zigzag-svg') as SVGSVGElement | null;
  const pathOuter = document.getElementById('zz-path-outer') as SVGPathElement | null;
  const pathMid = document.getElementById('zz-path-mid') as SVGPathElement | null;
  const pathMain = document.getElementById('zz-path-main') as SVGPathElement | null;
  const pathCore = document.getElementById('zz-path-core') as SVGPathElement | null;
  const dotGroup = document.getElementById('zz-dot-group') as SVGGElement | null;
  const dotHaloMid = dotGroup?.querySelector<SVGCircleElement>('.zz-dot-halo-mid') || null;
  const rippleGroup = document.getElementById('zz-dock-ripple-group') as SVGGElement | null;
  const ripple1 = document.getElementById('zz-dock-ripple-1') as SVGCircleElement | null;
  const ripple2 = document.getElementById('zz-dock-ripple-2') as SVGCircleElement | null;
  const glowWide = document.getElementById('zz-glow-wide');
  const glowMid = document.getElementById('zz-glow-mid');
  const dotGlow = document.getElementById('zz-dot-glow');
  const startAnchor = document.getElementById('zz-start-anchor');
  const dockAnchor = document.getElementById('terrain-dock-anchor');

  if (!shell || !svg || !pathOuter || !pathMid || !pathMain || !pathCore || !dotGroup) {
    return;
  }

  const perf = getPerfProfile();
  const reduce = perf.reducedMotion;
  const coarse = perf.isCoarsePointer;
  const lowPower = perf.isLowPower || perf.isConstrained;
  const trailPaths = [pathOuter, pathMid, pathMain, pathCore];
  const ac = new AbortController();
  const { signal } = ac;

  // Disable expensive full-page Gaussian blur filters on mobile / touch / low-end / save-data hardware
  const syncFilterMode = (width: number) => {
    const useBlur = !coarse && !lowPower && width >= 768;
    if (useBlur) {
      pathOuter.setAttribute('filter', 'url(#zz-glow-wide)');
      pathMid.setAttribute('filter', 'url(#zz-glow-mid)');
      dotHaloMid?.setAttribute('filter', 'url(#zz-dot-glow)');
      svg.dataset.blur = 'on';
    } else {
      pathOuter.removeAttribute('filter');
      pathMid.removeAttribute('filter');
      dotHaloMid?.removeAttribute('filter');
      svg.dataset.blur = 'off';
    }
  };

  // Pre-sampled Lookup Table (LUT) for O(log N) allocation-free scroll updates
  const lutLen = new Float32Array(LUT_SAMPLES + 1);
  const lutX = new Float32Array(LUT_SAMPLES + 1);
  const lutY = new Float32Array(LUT_SAMPLES + 1);

  // Generate a fresh, unique procedural zig-zag route on EVERY page load
  // (stored as normalized ratios so resizing scales this visit's route smoothly)
  interface RouteStop {
    yRatio: number; // 0..1 within [zigStart, zigEnd]
    side: -1 | 1;
    reach: number; // 0.34..1.0 fraction of max amplitude
  }

  const rand = (min: number, max: number) => min + Math.random() * (max - min);
  const isInitMobile = window.innerWidth < 640;
  const routeSwings = Math.floor(rand(isInitMobile ? 5 : 6, isInitMobile ? 8.9 : 10.5));
  const startSide: -1 | 1 = Math.random() < 0.5 ? -1 : 1;
  const cornerRatio = rand(0.7, 1.32);
  const dropFactor = rand(0.025, 0.048);
  const tailFactor = rand(0.026, 0.048);

  const routeStops: RouteStop[] = [];
  let prevSide: -1 | 1 = startSide;
  const rawWeights: number[] = [];
  let weightSum = 0;
  for (let i = 0; i < routeSwings; i++) {
    const w = rand(0.68, 1.38);
    rawWeights.push(w);
    weightSum += w;
  }
  let accum = 0;
  for (let i = 0; i < routeSwings; i++) {
    const w = rawWeights[i];
    const center = (accum + w * 0.5) / weightSum;
    accum += w;
    // Alternate mostly, with ~18% chance of an organic same-side stepped curve
    let side: -1 | 1 = i === 0 ? startSide : Math.random() < 0.18 ? prevSide : (-prevSide as -1 | 1);
    prevSide = side;
    const isOuter = i % 2 === 0 || Math.random() < 0.55;
    const reach = isOuter ? rand(0.74, 1.0) : rand(0.36, 0.72);
    routeStops.push({ yRatio: clamp(center, 0.05, 0.95), side, reach });
  }

  let totalLength = 0;
  let startX = 0;
  let startY = 120;
  let endX = 0;
  let endY = 1000;
  let scrollRaf = 0;
  let rippleRaf = 0;
  let resizeRaf = 0;
  let pulseArmed = true;
  let lastDocked = false;
  let rippleStart = -1;

  const setFilterBounds = (w: number, h: number) => {
    const pad = 28;
    const vals: [string, string][] = [
      ['x', String(-pad)],
      ['y', String(-pad)],
      ['width', String(Math.ceil(w + pad * 2))],
      ['height', String(Math.ceil(h + pad * 2))]
    ];
    [glowWide, glowMid, dotGlow].forEach((f) => {
      if (!f) return;
      vals.forEach(([k, v]) => f.setAttribute(k, v));
    });
  };

  const getScrollProgress = () => {
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    return clamp(window.scrollY / maxScroll, 0, 1);
  };

  // Fast binary search + linear interpolation directly over cached Float32Array LUT
  const sampleAtY = (targetY: number): { len: number; x: number; y: number } => {
    if (totalLength <= 0 || targetY <= startY) {
      return { len: 0, x: startX, y: startY };
    }
    if (targetY >= endY) {
      return { len: totalLength, x: endX, y: endY };
    }

    let lo = 0;
    let hi = LUT_SAMPLES;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (lutY[mid] < targetY) lo = mid;
      else hi = mid;
    }

    const y0 = lutY[lo];
    const y1 = lutY[hi];
    const denom = y1 - y0;
    const t = denom > 0.001 ? clamp((targetY - y0) / denom, 0, 1) : 0;

    return {
      len: lutLen[lo] + (lutLen[hi] - lutLen[lo]) * t,
      x: lutX[lo] + (lutX[hi] - lutX[lo]) * t,
      y: y0 + (y1 - y0) * t
    };
  };

  const tickRipple = (now: number) => {
    rippleRaf = 0;
    if (!rippleGroup || !ripple1 || !ripple2 || rippleStart < 0) return;

    const elapsed = (now - rippleStart) / 1000;
    if (elapsed >= 0 && elapsed < 1.15) {
      const t1 = clamp(elapsed / 0.9, 0, 1);
      const e1 = 1 - Math.pow(1 - t1, 3);
      const t2 = clamp((elapsed - 0.14) / 0.9, 0, 1);
      const e2 = 1 - Math.pow(1 - t2, 3);

      rippleGroup.setAttribute('opacity', '1');
      ripple1.setAttribute('cx', endX.toFixed(1));
      ripple1.setAttribute('cy', endY.toFixed(1));
      ripple1.setAttribute('r', (3 + e1 * 38).toFixed(1));
      ripple1.setAttribute('stroke-opacity', ((1 - t1) * 0.72).toFixed(3));
      ripple1.setAttribute('stroke-width', (1.3 * (1 - t1 * 0.5)).toFixed(2));

      ripple2.setAttribute('cx', endX.toFixed(1));
      ripple2.setAttribute('cy', endY.toFixed(1));
      ripple2.setAttribute('r', (3 + e2 * 56).toFixed(1));
      ripple2.setAttribute('stroke-opacity', (t2 > 0 ? (1 - t2) * 0.42 : 0).toFixed(3));
      ripple2.setAttribute('stroke-width', (0.9 * (1 - t2 * 0.4)).toFixed(2));

      rippleRaf = requestAnimationFrame(tickRipple);
    } else {
      rippleStart = -1;
      rippleGroup.setAttribute('opacity', '0');
    }
  };

  // Exact 1:1 scroll render (zero lag, zero lerp drift, zero idle CPU)
  const renderProgress = (progress: number) => {
    if (totalLength <= 0) return;

    const detached = window.scrollY > 3;
    if (startAnchor) {
      startAnchor.dataset.detached = String(detached);
    }

    const targetY = startY + progress * (endY - startY);
    const sample = progress <= 0.0005
      ? { len: 0, x: startX, y: startY }
      : progress >= 0.9995
        ? { len: totalLength, x: endX, y: endY }
        : sampleAtY(targetY);

    const offset = Math.max(0, totalLength - sample.len);
    const offsetStr = offset.toFixed(1);
    for (let i = 0; i < trailPaths.length; i++) {
      trailPaths[i].style.strokeDashoffset = offsetStr;
    }

    dotGroup.setAttribute('transform', `translate(${sample.x.toFixed(1)}, ${sample.y.toFixed(1)})`);
    dotGroup.setAttribute('opacity', detached ? '1' : '0');
    svg.dataset.dotVisible = String(detached);

    // Creative footer arrival handoff: pulse the white WebGL2 Topography ridge & expand concentric rings
    const docked = progress >= 0.975;
    if (docked !== lastDocked) {
      lastDocked = docked;
      window.dispatchEvent(new CustomEvent('portfolio:terrain-dock', { detail: { docked } }));
    }

    if (progress >= 0.985 && pulseArmed) {
      pulseArmed = false;
      rippleStart = performance.now();
      window.dispatchEvent(new CustomEvent('portfolio:terrain-pulse'));
      if (!rippleRaf) rippleRaf = requestAnimationFrame(tickRipple);
    } else if (progress < 0.89) {
      pulseArmed = true;
    }
  };

  const recomputeGeometry = () => {
    const shellRect = shell.getBoundingClientRect();
    const width = Math.max(1, Math.round(shellRect.width));
    const height = Math.max(1, Math.round(shell.scrollHeight));

    svg.setAttribute('width', String(width));
    svg.setAttribute('height', String(height));
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.style.width = `${width}px`;
    svg.style.height = `${height}px`;
    setFilterBounds(width, height);
    syncFilterMode(width);

    const cx = width * 0.5;

    // Originate directly from the Hero circular portrait's bottom-rim socket
    if (startAnchor) {
      const sRect = startAnchor.getBoundingClientRect();
      startX = sRect.left + sRect.width * 0.5 - shellRect.left;
      startY = sRect.top + sRect.height * 0.5 - shellRect.top;
    } else {
      startX = cx;
      startY = width < 640 ? 140 : 210;
    }

    // Terminate dead-center on #terrain-dock-anchor inside the Topography footer
    if (dockAnchor) {
      const aRect = dockAnchor.getBoundingClientRect();
      endX = aRect.left + aRect.width * 0.5 - shellRect.left;
      endY = aRect.top + aRect.height * 0.5 - shellRect.top;
    } else {
      endX = cx;
      endY = height - 160;
    }
    endY = Math.max(startY + 240, endY);

    const span = endY - startY;
    const isDesktopWide = width >= 1280;
    const isTablet = width >= 640 && width < 1280;

    // Keep wide-desktop zig-zag swings cleanly in the outer gutters outside the 672px column
    const colHalf = 336;
    const gutterMin = colHalf + 26;
    const gutterMax = Math.max(gutterMin + 24, width * 0.5 - 24);
    let amplitude: number;
    if (isDesktopWide) {
      amplitude = gutterMax - gutterMin;
    } else if (isTablet) {
      amplitude = Math.min(width * 0.44, 310);
    } else {
      amplitude = Math.max(40, Math.min(width * 0.36, 146));
    }

    // Graceful peel-off straight downward from portrait rim before unique randomized swings
    const dropLen = clamp(span * dropFactor, 42, 108);
    const tailLen = clamp(span * tailFactor, 46, 106);
    const zigStart = startY + dropLen;
    const zigEnd = endY - tailLen;
    const zigSpan = Math.max(180, zigEnd - zigStart);

    const pts: Point[] = [
      { x: startX, y: startY },
      { x: startX, y: zigStart }
    ];

    for (let i = 0; i < routeStops.length; i++) {
      const stop = routeStops[i];
      const y = zigStart + stop.yRatio * zigSpan;
      const x = isDesktopWide
        ? cx + stop.side * (gutterMin + amplitude * stop.reach)
        : cx + stop.side * amplitude * stop.reach;
      pts.push({ x, y });
    }

    pts.push({ x: endX, y: zigEnd });
    pts.push({ x: endX, y: endY });

    const cornerRadius = (width < 640 ? 44 : 84) * cornerRatio;
    const d = buildRoundedZigZagPath(pts, cornerRadius);

    trailPaths.forEach((p) => p.setAttribute('d', d));
    totalLength = pathMain.getTotalLength();

    // Populate Float32Array LUT once per resize
    for (let i = 0; i <= LUT_SAMPLES; i++) {
      const len = (i / LUT_SAMPLES) * totalLength;
      const pt = pathMain.getPointAtLength(len);
      lutLen[i] = len;
      lutX[i] = pt.x;
      lutY[i] = pt.y;
    }

    const dashStr = `${totalLength.toFixed(1)} ${totalLength.toFixed(1)}`;
    trailPaths.forEach((p) => {
      p.style.strokeDasharray = dashStr;
    });

    if (reduce) {
      if (startAnchor) startAnchor.dataset.detached = 'false';
      dotGroup.setAttribute('opacity', '0');
      svg.dataset.dotVisible = 'false';
      trailPaths.forEach((p) => {
        p.style.strokeDashoffset = `${totalLength.toFixed(1)}`;
      });
      return;
    }

    renderProgress(getScrollProgress());
  };

  // Strict 1:1 scroll listener coalesced to 1 frame per paint — zero idle CPU!
  const onScroll = () => {
    if (reduce || scrollRaf) return;
    scrollRaf = requestAnimationFrame(() => {
      scrollRaf = 0;
      renderProgress(getScrollProgress());
    });
  };

  const scheduleRecompute = () => {
    if (resizeRaf) cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = 0;
      recomputeGeometry();
    });
  };

  const ro = new ResizeObserver(scheduleRecompute);
  ro.observe(shell);
  window.addEventListener('resize', scheduleRecompute, { passive: true, signal });
  window.addEventListener('scroll', onScroll, { passive: true, signal });
  window.addEventListener('load', scheduleRecompute, { once: true, signal });

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      if (!signal.aborted) scheduleRecompute();
    }).catch(() => {});
  }

  window.addEventListener('pagehide', () => {
    if (scrollRaf) cancelAnimationFrame(scrollRaf);
    if (rippleRaf) cancelAnimationFrame(rippleRaf);
    if (resizeRaf) cancelAnimationFrame(resizeRaf);
    scrollRaf = 0;
    rippleRaf = 0;
    resizeRaf = 0;
    ro.disconnect();
    ac.abort();
  }, { once: true });

  recomputeGeometry();
}
