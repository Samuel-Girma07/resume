/**
 * Scroll-Driven Element-Aware Zig-Zag Trail + Hero Portrait Origin + Topography Footer Handoff
 * - Exact 1:1 scroll tracking (single rAF coalesced per scroll, zero idle CPU)
 * - Originates from the Hero portrait's bottom rim orbital socket (#zz-start-anchor)
 * - Fresh route on every page load AND every new downward pass after returning to top
 * - Route vertices anchor to real section headings; organic fillers keep each visit unique
 * - As the dot passes a section waypoint, its bead pings and softly warms the heading;
 *   project cards receive a subtle warm border glow while the dot travels through them
 * - Pre-sampled 240-point LUT Float32Array replaces costly repeated DOM getPointAtLength() calls
 * - Heavy SVG Gaussian blurs disabled automatically on coarse-pointer / narrow / low-core devices
 * - Lands dead-center on #terrain-dock-anchor and fires a real 3D WebGL2 Topography pulse wave
 */

import { getPerfProfile } from './perf';

interface Point {
  x: number;
  y: number;
}

interface FillerStop {
  bias: number;
  side: -1 | 1;
  reach: number;
}

interface AnchorStop {
  el: HTMLElement;
  side: -1 | 1;
  reach: number;
  fillerBefore: FillerStop | null;
}

interface EffectiveStop {
  yRatio: number;
  side: -1 | 1;
  reach: number;
  anchor?: HTMLElement;
}

interface Waypoint {
  y: number;
  el: HTMLElement;
  halo: SVGCircleElement;
  core: SVGCircleElement;
  passed: boolean;
  hotTimer: number;
}

interface CardRange {
  el: HTMLElement;
  top: number;
  bottom: number;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const rand = (min: number, max: number) => min + Math.random() * (max - min);

const LUT_SAMPLES = 240;
const SVG_NS = 'http://www.w3.org/2000/svg';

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
  const waypointGroup = document.getElementById('zz-waypoints') as SVGGElement | null;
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
  const mainContent = document.getElementById('main-content');
  const footerEl = document.getElementById('footer-topography');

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

  let sectionAnchors: AnchorStop[] = [];
  let tailFiller: FillerStop | null = null;
  let fallbackStops: EffectiveStop[] = [];
  let waypoints: Waypoint[] = [];
  let cardRanges: CardRange[] = [];
  let routeSeed = 0;
  let cornerRatio = 1;
  let dropFactor = 0.034;
  let tailFactor = 0.034;
  let routeArmed = false;
  let justReturnedToTop = false;
  let routeRefreshTimer = 0;
  let lastRenderedProgress = 0;
  const kissTimers = new Map<HTMLElement, number>();

  /* ------------------------- dynamic route builder ------------------------- */
  // Each call creates a brand-new route. Anchor vertices lock onto real section
  // headings; filler vertices add organic, randomly-sided swings in each gap.
  const buildRoute = () => {
    routeSeed += 1;
    svg.dataset.route = String(routeSeed);
    cornerRatio = rand(0.76, 1.28);
    dropFactor = rand(0.025, 0.044);
    tailFactor = rand(0.024, 0.044);

    const anchors = [
      ...document.querySelectorAll<HTMLElement>('#main-content > section[id]:not(#hero)')
    ];
    sectionAnchors = [];
    tailFiller = null;
    fallbackStops = [];

    if (anchors.length) {
      let prevSide: -1 | 1 = Math.random() < 0.5 ? -1 : 1;
      for (let i = 0; i < anchors.length; i++) {
        const side: -1 | 1 =
          i === 0
            ? Math.random() < 0.5
              ? -1
              : 1
            : Math.random() < 0.2
              ? prevSide
              : (-prevSide as -1 | 1);
        const reach = rand(0.9, 1.0);

        let fillerBefore: FillerStop | null = null;
        if (Math.random() < (i === 0 ? 0.85 : 0.62)) {
          const oppositeCurrent = (-side) as -1 | 1;
          const previousSide: -1 | 1 = i === 0 ? oppositeCurrent : sectionAnchors[i - 1].side;
          // Prefer a swing opposite the upcoming anchor; if the previous anchor
          // already sits there, keep it there as a stepped "landing" bend.
          const fillerSide: -1 | 1 =
            previousSide === oppositeCurrent
              ? oppositeCurrent
              : Math.random() < 0.75
                ? oppositeCurrent
                : previousSide;
          fillerBefore = { bias: Math.random(), side: fillerSide, reach: rand(0.34, 0.72) };
        }

        sectionAnchors.push({ el: anchors[i], side, reach, fillerBefore });
        prevSide = side;
      }

      if (Math.random() < 0.85) {
        const lastSide = sectionAnchors[sectionAnchors.length - 1].side;
        tailFiller = {
          bias: 0.5,
          side: Math.random() < 0.75 ? ((-lastSide) as -1 | 1) : lastSide,
          reach: rand(0.28, 0.62)
        };
      }
    } else {
      // Fallback when the page structure changes: free-form random zig-zag.
      const swings = 6 + Math.floor(Math.random() * 4);
      let side: -1 | 1 = Math.random() < 0.5 ? -1 : 1;
      for (let i = 0; i < swings; i++) {
        const s: -1 | 1 = i === 0 ? side : Math.random() < 0.18 ? side : ((-side) as -1 | 1);
        side = s;
        fallbackStops.push({
          yRatio: clamp((i + 0.5 + rand(-0.22, 0.22)) / swings, 0.04, 0.96),
          side: s,
          reach: rand(0.36, 1.0)
        });
      }
    }
  };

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

  /* ------------------------- element notification -------------------------- */
  const clearKissStates = () => {
    kissTimers.forEach((timer) => window.clearTimeout(timer));
    kissTimers.clear();
    const marked = document.querySelectorAll<HTMLElement>('[data-zz-kiss]');
    marked.forEach((el) => el.removeAttribute('data-zz-kiss'));
  };

  const kissElement = (el: HTMLElement, duration: number) => {
    if (el.hasAttribute('data-zz-kiss') && !kissTimers.has(el)) return; // card range is managing it
    el.setAttribute('data-zz-kiss', 'true');
    const prev = kissTimers.get(el);
    if (prev) window.clearTimeout(prev);
    const timer = window.setTimeout(() => {
      el.removeAttribute('data-zz-kiss');
      kissTimers.delete(el);
    }, duration);
    kissTimers.set(el, timer);
  };

  const clearWaypoints = () => {
    waypoints.forEach((w) => {
      if (w.hotTimer) window.clearTimeout(w.hotTimer);
    });
    waypoints = [];
    waypointGroup?.replaceChildren();
  };

  const rebuildWaypoints = (anchors: Array<{ el: HTMLElement; y: number }>) => {
    clearWaypoints();
    if (!waypointGroup || reduce) return;

    anchors.forEach(({ el, y }) => {
      const sample = sampleAtY(y);
      const halo = document.createElementNS(SVG_NS, 'circle');
      halo.setAttribute('class', 'zz-waypoint-halo');
      halo.setAttribute('cx', sample.x.toFixed(1));
      halo.setAttribute('cy', y.toFixed(1));
      halo.setAttribute('r', '4.5');

      const core = document.createElementNS(SVG_NS, 'circle');
      core.setAttribute('class', 'zz-waypoint-core');
      core.setAttribute('cx', sample.x.toFixed(1));
      core.setAttribute('cy', y.toFixed(1));
      core.setAttribute('r', '1.9');
      core.setAttribute('opacity', '0');

      waypointGroup.append(halo, core);
      waypoints.push({ y, el, halo, core, passed: false, hotTimer: 0 });
    });
  };

  const updateWaypoints = (dotY: number) => {
    for (let i = 0; i < waypoints.length; i++) {
      const w = waypoints[i];
      const ahead = w.y - dotY;
      if (ahead > 0) {
        if (w.passed) {
          w.passed = false;
          w.core.classList.remove('is-hot');
          if (w.hotTimer) {
            window.clearTimeout(w.hotTimer);
            w.hotTimer = 0;
          }
        }
        const lead = 1 - clamp(ahead / 110, 0, 1);
        w.core.setAttribute('opacity', lead > 0 ? (lead * 0.38).toFixed(2) : '0');
        continue;
      }

      const behind = -ahead;
      w.core.setAttribute('opacity', behind > 420 ? '0.42' : '0.9');
      if (w.passed) continue;

      w.passed = true;
      // Large keyboard/nav jumps skip the ping so off-screen headings do not
      // all light up at once; normal scrolling passes within this window.
      if (behind > 180) {
        w.core.setAttribute('opacity', '0.42');
        continue;
      }
      w.core.classList.add('is-hot');
      kissElement(w.el, 950);
      if (typeof w.halo.animate === 'function') {
        w.halo.animate(
          [
            { opacity: 0.85, transform: 'scale(0.35)' },
            { opacity: 0.35, transform: 'scale(1.6)', offset: 0.55 },
            { opacity: 0, transform: 'scale(3)' }
          ],
          { duration: 820, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
        );
      }
      if (w.hotTimer) window.clearTimeout(w.hotTimer);
      w.hotTimer = window.setTimeout(() => {
        w.core.classList.remove('is-hot');
        w.hotTimer = 0;
      }, 760);
    }
  };

  const syncCardKiss = (dotY: number) => {
    for (let i = 0; i < cardRanges.length; i++) {
      const c = cardRanges[i];
      const near = dotY >= c.top - 4 && dotY <= c.bottom + 4;
      if (near) c.el.setAttribute('data-zz-kiss', 'true');
      else if (c.el.hasAttribute('data-zz-kiss') && !kissTimers.has(c.el)) {
        c.el.removeAttribute('data-zz-kiss');
      }
    }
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
    const sample =
      progress <= 0.0005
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

    // Element interactions: waypoint beads/pulses + card glow while passing through
    if (!reduce) {
      updateWaypoints(sample.y);
      syncCardKiss(sample.y);
    }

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

  const computeAnchorRatios = (zigStart: number, zigSpan: number, shellRect: DOMRect): number[] => {
    const ratios: number[] = [];
    let prevRatio = 0.015;
    sectionAnchors.forEach((anchor) => {
      const heading = anchor.el.querySelector<HTMLElement>('h2');
      let y: number;
      if (heading) {
        const hr = heading.getBoundingClientRect();
        y = hr.top + Math.min(hr.height * 0.55, 24) - shellRect.top;
      } else {
        y = anchor.el.getBoundingClientRect().top + 40 - shellRect.top;
      }
      const ratio = clamp((y - zigStart) / zigSpan, prevRatio + 0.02, 0.985);
      ratios.push(ratio);
      prevRatio = ratio;
    });
    return ratios;
  };

  const recomputeGeometry = () => {
    clearKissStates();
    clearWaypoints();

    const shellRect = shell.getBoundingClientRect();
    const width = Math.max(1, Math.round(shellRect.width));
    // Measure real content height from the footer (or collapse SVG during fallback measure)
    // so #scroll-zigzag-svg can never ratchet shell.scrollHeight upward after content shrinks.
    let height: number;
    if (footerEl) {
      height = Math.max(1, Math.ceil(footerEl.getBoundingClientRect().bottom - shellRect.top));
    } else {
      const prevHeight = svg.style.height;
      svg.style.height = '0px';
      height = Math.max(1, Math.round(shell.scrollHeight));
      svg.style.height = prevHeight;
    }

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

    // Desktop/tablet: weave wholly in the gutters beside the 672px content column.
    // Phones: outer anchor swings reach the page margins; fillers cross behind content.
    let useGutter = false;
    let gutterMin = 0;
    let amplitude = 0;
    if (width >= 768 && mainContent) {
      const mainRect = mainContent.getBoundingClientRect();
      const contentLeft = mainRect.left - shellRect.left;
      const contentRight = mainRect.right - shellRect.left;
      const contentHalf = Math.max(cx - contentLeft, contentRight - cx);
      const gMin = contentHalf + 16;
      const gMax = cx - 14;
      if (gMax - gMin >= 14) {
        useGutter = true;
        gutterMin = gMin;
        amplitude = gMax - gMin;
      }
    }
    if (!useGutter) {
      if (width >= 768) {
        const isDesktopWide = width >= 1280;
        if (isDesktopWide) {
          const gMin = 362;
          const gMax = Math.max(gMin + 24, width * 0.5 - 24);
          useGutter = true;
          gutterMin = gMin;
          amplitude = gMax - gMin;
        } else {
          amplitude = Math.min(width * 0.44, 310);
        }
      } else {
        // Phones: swing out to the page margins so the path stays visible around cards.
        amplitude = Math.max(40, cx - 14);
      }
    }

    // Graceful peel-off straight downward from portrait rim before the unique swings
    const dropLen = clamp(span * dropFactor, 42, 108);
    const tailLen = clamp(span * tailFactor, 46, 106);
    const zigStart = startY + dropLen;
    const zigEnd = endY - tailLen;
    const zigSpan = Math.max(180, zigEnd - zigStart);

    // Resolve the route: anchor stops follow their real section headings; fillers
    // sit between anchors so expanding/collapsing content keeps the path attached.
    const anchorRatios = computeAnchorRatios(zigStart, zigSpan, shellRect);
    const effectiveStops: EffectiveStop[] = [];
    const waypointAnchors: Array<{ el: HTMLElement; y: number }> = [];

    if (sectionAnchors.length) {
      let prevRatio = 0;
      sectionAnchors.forEach((anchor, i) => {
        const ratio = anchorRatios[i];
        if (anchor.fillerBefore && ratio - prevRatio > 0.035) {
          const fy = prevRatio + (ratio - prevRatio) * (0.32 + anchor.fillerBefore.bias * 0.36);
          effectiveStops.push({
            yRatio: clamp(fy, prevRatio + 0.012, ratio - 0.012),
            side: anchor.fillerBefore.side,
            reach: anchor.fillerBefore.reach
          });
        }
        effectiveStops.push({ yRatio: ratio, side: anchor.side, reach: anchor.reach, anchor: anchor.el });
        waypointAnchors.push({ el: anchor.el, y: zigStart + ratio * zigSpan });
        prevRatio = ratio;
      });
      if (tailFiller && 1 - prevRatio > 0.035) {
        const fy = prevRatio + (1 - prevRatio) * 0.42;
        effectiveStops.push({
          yRatio: clamp(fy, prevRatio + 0.012, 0.985),
          side: tailFiller.side,
          reach: tailFiller.reach
        });
      }
    } else {
      effectiveStops.push(...fallbackStops);
    }

    const pts: Point[] = [
      { x: startX, y: startY },
      { x: startX, y: zigStart }
    ];

    for (let i = 0; i < effectiveStops.length; i++) {
      const stop = effectiveStops[i];
      const y = zigStart + stop.yRatio * zigSpan;
      const x = useGutter
        ? cx + stop.side * (gutterMin + amplitude * stop.reach)
        : cx + stop.side * amplitude * stop.reach;
      pts.push({ x, y });
    }

    pts.push({ x: endX, y: zigEnd });
    pts.push({ x: endX, y: endY });

    const cornerRadius = (width < 640 ? 40 : 78) * cornerRatio;
    const d = buildRoundedZigZagPath(pts, cornerRadius);

    trailPaths.forEach((p) => p.setAttribute('d', d));
    totalLength = pathMain.getTotalLength();

    // Populate Float32Array LUT once per recompute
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

    // Primary project cards light up softly while the dot travels through them
    cardRanges = [...document.querySelectorAll<HTMLElement>('#projects [data-dynamic-card]:not([data-project-extra="true"])')]
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { el, top: r.top - shellRect.top, bottom: r.bottom - shellRect.top };
      })
      .filter((c) => c.bottom > startY && c.top < endY);

    rebuildWaypoints(waypointAnchors);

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
      const progress = getScrollProgress();

      // Returning to the top arms a fresh route for the next downward pass.
      // Regeneration runs while the trail is fully retracted, so it is invisible.
      if (progress <= 0.0008 && lastRenderedProgress > 0.002) {
        routeArmed = true;
        justReturnedToTop = true;
        if (routeRefreshTimer) window.clearTimeout(routeRefreshTimer);
        routeRefreshTimer = window.setTimeout(() => {
          routeRefreshTimer = 0;
          if (!routeArmed || getScrollProgress() > 0.0008) return;
          routeArmed = false;
          justReturnedToTop = false;
          buildRoute();
          recomputeGeometry();
        }, 140);
      } else if (progress > 0.002) {
        if (justReturnedToTop) {
          justReturnedToTop = false;
          if (routeRefreshTimer) {
            window.clearTimeout(routeRefreshTimer);
            routeRefreshTimer = 0;
          }
          routeArmed = false;
        }
      }

      lastRenderedProgress = progress;
      renderProgress(progress);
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
  if (mainContent) ro.observe(mainContent);
  if (footerEl) ro.observe(footerEl);
  window.addEventListener('resize', scheduleRecompute, { passive: true, signal });
  window.addEventListener('scroll', onScroll, { passive: true, signal });
  window.addEventListener('load', scheduleRecompute, { once: true, signal });

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready
      .then(() => {
        if (!signal.aborted) scheduleRecompute();
      })
      .catch(() => {});
  }

  window.addEventListener(
    'pagehide',
    (e) => {
      if (e.persisted) return; // keep the trail alive for bfcache restores
      if (scrollRaf) cancelAnimationFrame(scrollRaf);
      if (rippleRaf) cancelAnimationFrame(rippleRaf);
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      if (routeRefreshTimer) window.clearTimeout(routeRefreshTimer);
      clearKissStates();
      clearWaypoints();
      scrollRaf = 0;
      rippleRaf = 0;
      resizeRaf = 0;
      routeRefreshTimer = 0;
      ro.disconnect();
      ac.abort();
    },
    { once: true }
  );

  buildRoute();
  lastRenderedProgress = getScrollProgress();
  recomputeGeometry();
}
