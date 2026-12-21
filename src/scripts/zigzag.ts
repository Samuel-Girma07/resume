/**
 * Scroll-Driven Element-Aware Zig-Zag Trail + Station Rails + Topography Footer Handoff
 * - Exact 1:1 scroll tracking (single rAF coalesced per scroll, zero idle CPU)
 * - Originates from the Hero portrait's bottom rim orbital socket (#zz-start-anchor)
 * - Fresh randomized route on every page load AND every new downward pass after returning to top
 * - Inside Experience (#work): threads from company logo → open bullet squares → next logo
 *   (reacts live as Experience accordions open/close)
 * - Inside Achievements (#achievements): locks onto the left logo rail (ALX → QA → Huawei)
 * - Inside Education (#education): locks onto the left emblem rail (ACT → Falcon Academy)
 * - On phones (< 640px): keeps a clean left-margin rail beside both stations so cards/text stay
 *   unobstructed while still lighting each logo & visible bullet node as the dot passes
 * - Pre-sampled 380-point LUT Float32Array keeps tight rail corners dead-center without DOM thrash
 * - Zero SVG Gaussian blur filters — 4-layer pure-vector glow + radial dot run smooth at 60fps
 * - Lands dead-center on #terrain-dock-anchor and fires a real 3D WebGL2 Topography pulse wave
 */

import { getPerfProfile } from './perf';

interface Point {
  x: number;
  y: number;
  r?: number;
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
  op: number;
}

type StationNodeKind = 'exp-logo' | 'exp-bullet' | 'ach-logo' | 'edu-logo';

interface StationNodeSpec {
  el: HTMLElement;
  kind: StationNodeKind;
  x: number;
  y: number;
  railBead: boolean;
  compact: boolean;
}

interface StationNode {
  el: HTMLElement;
  kind: StationNodeKind;
  y: number;
  halo: SVGCircleElement;
  bead: SVGCircleElement | null;
  compact: boolean;
  state: 'idle' | 'hot' | 'passed';
  hotTimer: number;
  beadOp: number;
}

interface StationBuildResult {
  id: 'work' | 'achievements' | 'education';
  entryY: number;
  exitY: number;
  pts: Point[];
  nodes: StationNodeSpec[];
}

interface CardRange {
  el: HTMLElement;
  top: number;
  bottom: number;
}

interface TrailAsset {
  el: HTMLElement;
  y: number;
  width: number;
  state: 'idle' | 'passed';
  touchTimer: number;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const rand = (min: number, max: number) => min + Math.random() * (max - min);

const LUT_SAMPLES = 380;
const SVG_NS = 'http://www.w3.org/2000/svg';

const TOUCH_ASSET_SELECTOR = [
  '#hero [data-magnet]',
  '#hero [data-open-palette]',
  '#hero [data-popover-trigger]',
  '#work [data-exp-toggle]',
  '#work a[href]',
  '#work .exp-accordion[data-open="true"] .flex.flex-wrap > span',
  '#projects [data-dynamic-card]',
  '#projects article[data-project-extra="true"]',
  '#projects [data-open-drawer]',
  '#projects [data-seizure-toggle]',
  '#projects [data-slide-seg]',
  '#projects #projects-show-more',
  '#projects article a[href]',
  '#achievements [data-ach-id]',
  '#achievements [data-certificate-open]',
  '#github-activity [data-count-up]',
  '#github-activity a[href]',
  '#github-activity #gh-heatmap-grid',
  '#github-activity [role="img"][aria-label*="Weekday"] > div',
  '#skills [data-skill-pill]',
  '#skills #skill-evidence-clear',
  '#skills #skill-evidence-links button',
  '#education .flex.items-start',
  '#education a[href]',
  '#contact [data-copy-email]',
  '#contact #toggle-contact-form',
  '#contact #cf-submit',
  '#contact a[href]',
  '#footer-topography a[href]'
].join(', ');

function sanitizeMonotonicPoints(pts: Point[]): Point[] {
  if (pts.length <= 2) return pts.slice();
  const out: Point[] = [pts[0]];
  const last = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const prev = out[out.length - 1];
    if (p.y >= last.y - 1) continue;
    if (p.y - prev.y < 1) {
      if (Math.hypot(p.x - prev.x, p.y - prev.y) < 1) continue;
      continue;
    }
    out.push(p);
  }
  out.push(last);
  return out;
}

function buildRoundedZigZagPath(rawPts: Point[], cornerRadius: number): string {
  const pts = sanitizeMonotonicPoints(rawPts);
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

    const r = Math.min(curr.r ?? cornerRadius, len1 * 0.44, len2 * 0.44);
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
  const touchGlow = document.getElementById('zz-path-touch') as SVGPathElement | null;
  const touchBead = document.getElementById('zz-touch-bead') as SVGCircleElement | null;
  const waypointGroup = document.getElementById('zz-waypoints') as SVGGElement | null;
  const dotGroup = document.getElementById('zz-dot-group') as SVGGElement | null;
  const rippleGroup = document.getElementById('zz-dock-ripple-group') as SVGGElement | null;
  const ripple1 = document.getElementById('zz-dock-ripple-1') as SVGCircleElement | null;
  const ripple2 = document.getElementById('zz-dock-ripple-2') as SVGCircleElement | null;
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
  const touchDisabled = () =>
    perf.isConstrained || document.documentElement.dataset.perf === 'low';
  const trailPaths = [pathOuter, pathMid, pathMain, pathCore];
  const ac = new AbortController();
  const { signal } = ac;

  // Pre-sampled Lookup Table (LUT) for O(log N) allocation-free scroll updates
  const lutLen = new Float32Array(LUT_SAMPLES + 1);
  const lutX = new Float32Array(LUT_SAMPLES + 1);
  const lutY = new Float32Array(LUT_SAMPLES + 1);

  let sectionAnchors: AnchorStop[] = [];
  let tailFiller: FillerStop | null = null;
  let fallbackStops: EffectiveStop[] = [];
  let waypoints: Waypoint[] = [];
  let stationNodes: StationNode[] = [];
  let cardRanges: CardRange[] = [];
  let assets: TrailAsset[] = [];
  let touchGlowAnim: Animation | null = null;
  let touchBeadAnim: Animation | null = null;
  let routeSeed = 0;
  let cornerRatio = 1;
  let dropFactor = 0.034;
  let tailFactor = 0.034;
  let routeArmed = false;
  let justReturnedToTop = false;
  let routeRefreshTimer = 0;
  let revealSettleTimer = 0;
  let lastRenderedProgress = 0;
  let expAnimRaf = 0;
  let expAnimUntil = 0;
  let expSettleTimer = 0;
  let expAnimating = false;
  const kissTimers = new Map<HTMLElement, number>();
  let lastDetached = false;
  let lastDotVisible = false;

  const isStationId = (id: string): id is 'work' | 'achievements' | 'education' =>
    id === 'work' || id === 'achievements' || id === 'education';

  /* ------------------------- dynamic route builder ------------------------- */
  // Each call creates a brand-new route. Experience (#work), Achievements
  // (#achievements), and Education (#education) always anchor cleanly on the left rail;
  // every other section and every gap swing gets fresh randomized sides, reaches, and bends.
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
        const id = anchors[i].id;
        const station = isStationId(id);
        const side: -1 | 1 = station
          ? -1
          : i === 0
            ? Math.random() < 0.5
              ? -1
              : 1
            : isStationId(anchors[i - 1].id)
              ? Math.random() < 0.8
                ? 1
                : -1
              : Math.random() < 0.2
                ? prevSide
                : (-prevSide as -1 | 1);
        const reach = station ? rand(0.42, 0.78) : rand(0.9, 1.0);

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

  const clearStationNodes = () => {
    stationNodes.forEach((n) => {
      if (n.hotTimer) window.clearTimeout(n.hotTimer);
      n.el.removeAttribute('data-zz-lit');
      n.halo.remove();
      n.bead?.remove();
    });
    stationNodes = [];
  };

  const clearWaypoints = () => {
    waypoints.forEach((w) => {
      if (w.hotTimer) window.clearTimeout(w.hotTimer);
    });
    waypoints = [];
    clearStationNodes();
    waypointGroup?.replaceChildren();
  };

  /* ------------------------- subtle asset touch response ------------------ */
  const clearAssetTouches = () => {
    assets.forEach((a) => {
      if (a.touchTimer) window.clearTimeout(a.touchTimer);
      a.touchTimer = 0;
      a.state = 'idle';
    });
    assets = [];
    document.querySelectorAll<HTMLElement>('[data-zz-touch]').forEach((el) => {
      el.removeAttribute('data-zz-touch');
    });
    touchGlowAnim?.cancel();
    touchBeadAnim?.cancel();
    touchGlowAnim = null;
    touchBeadAnim = null;
    touchGlow?.style.setProperty('opacity', '0');
    touchBead?.style.setProperty('opacity', '0');
  };

  const collectTrailAssets = (shellRect: DOMRect): TrailAsset[] => {
    const out: TrailAsset[] = [];
    const seen = new Set<HTMLElement>();
    const projectsExpanded =
      document.getElementById('projects-show-more')?.getAttribute('aria-expanded') === 'true';
    const nodes = document.querySelectorAll<HTMLElement>(TOUCH_ASSET_SELECTOR);
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      if (seen.has(el)) continue;
      seen.add(el);
      if (!projectsExpanded && el.closest('[data-project-extra="true"]')) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      const y = r.top + r.height * 0.5 - shellRect.top;
      if (y <= startY + 20 || y >= endY - 12) continue;
      out.push({
        el,
        y,
        width: r.width,
        state: 'idle',
        touchTimer: 0
      });
    }
    out.sort((a, b) => a.y - b.y);
    return out;
  };

  const echoAsset = (a: TrailAsset) => {
    if (a.touchTimer) window.clearTimeout(a.touchTimer);
    a.el.setAttribute('data-zz-touch', 'true');
    a.touchTimer = window.setTimeout(() => {
      a.el.removeAttribute('data-zz-touch');
      a.touchTimer = 0;
    }, 680);
  };

  const pulseTrailTouch = (a: TrailAsset) => {
    if (!touchGlow || !touchBead || totalLength <= 0 || touchDisabled()) return;
    const sample = sampleAtY(a.y);
    const pulseLen = clamp(a.width * 0.34, 28, 92);
    const start = clamp(sample.len - pulseLen * 0.5, 0, Math.max(0, totalLength - pulseLen));

    touchGlow.setAttribute('d', trailPaths[0].getAttribute('d') || '');
    touchGlow.style.strokeDasharray = `${pulseLen.toFixed(1)} ${(totalLength + pulseLen).toFixed(1)}`;
    touchGlow.style.strokeDashoffset = `${(-start).toFixed(1)}`;

    if (typeof touchGlow.animate === 'function') {
      touchGlowAnim?.cancel();
      touchGlowAnim = touchGlow.animate(
        [
          { opacity: 0 },
          { opacity: 0.9, offset: 0.22 },
          { opacity: 0 }
        ],
        { duration: 700, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
      );
      const glowAnim = touchGlowAnim;
      glowAnim.onfinish = () => {
        if (touchGlowAnim === glowAnim) touchGlowAnim = null;
      };
    }

    touchBead.setAttribute('cx', sample.x.toFixed(1));
    touchBead.setAttribute('cy', sample.y.toFixed(1));
    if (typeof touchBead.animate === 'function') {
      touchBeadAnim?.cancel();
      const maxScale = clamp(1.3 + a.width / 520, 1.4, 2.6);
      touchBeadAnim = touchBead.animate(
        [
          { opacity: 0, transform: 'scale(0.4)' },
          { opacity: 0.82, transform: 'scale(0.9)', offset: 0.2 },
          { opacity: 0, transform: `scale(${maxScale.toFixed(2)})` }
        ],
        { duration: 620, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
      );
      const beadAnim = touchBeadAnim;
      beadAnim.onfinish = () => {
        if (touchBeadAnim === beadAnim) touchBeadAnim = null;
      };
    }
  };

  const updateAssetTouches = (dotY: number) => {
    if (!assets.length) return;
    let primary: TrailAsset | null = null;
    for (let i = 0; i < assets.length; i++) {
      const a = assets[i];
      if (dotY < a.y - 30) {
        if (a.state !== 'idle') a.state = 'idle';
        continue;
      }
      if (a.state === 'idle' && dotY >= a.y) {
        a.state = 'passed';
        if (dotY - a.y <= 140) {
          echoAsset(a);
          if (!primary || a.width > primary.width) primary = a;
        }
      }
    }
    if (primary) pulseTrailTouch(primary);
  };

  const rebuildWaypoints = (
    anchors: Array<{ el: HTMLElement; y: number }>,
    nodes: StationNodeSpec[]
  ) => {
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
      waypoints.push({ y, el, halo, core, passed: false, hotTimer: 0, op: -1 });
    });

    nodes.forEach((spec) => {
      const halo = document.createElementNS(SVG_NS, 'circle');
      const r = spec.compact
        ? '3'
        : spec.kind === 'exp-logo' || spec.kind === 'edu-logo'
          ? '5.5'
          : spec.kind === 'ach-logo'
            ? '4.8'
            : '3.6';
      halo.setAttribute('class', spec.compact ? 'zz-waypoint-halo zz-waypoint-halo--compact' : 'zz-waypoint-halo');
      halo.setAttribute('cx', spec.x.toFixed(1));
      halo.setAttribute('cy', spec.y.toFixed(1));
      halo.setAttribute('r', r);

      let bead: SVGCircleElement | null = null;
      if (spec.railBead) {
        bead = document.createElementNS(SVG_NS, 'circle');
        bead.setAttribute('class', 'zz-waypoint-core');
        bead.setAttribute('cx', spec.x.toFixed(1));
        bead.setAttribute('cy', spec.y.toFixed(1));
        bead.setAttribute('r', spec.kind === 'exp-bullet' ? '1.35' : '1.7');
        bead.setAttribute('opacity', '0.28');
        waypointGroup.append(bead);
      }

      waypointGroup.append(halo);
      stationNodes.push({
        el: spec.el,
        kind: spec.kind,
        y: spec.y,
        halo,
        bead,
        compact: spec.compact,
        state: 'idle',
        hotTimer: 0,
        beadOp: -1
      });
    });
  };

  const updateStationNodes = (dotY: number, suppressBurst: boolean) => {
    for (let i = 0; i < stationNodes.length; i++) {
      const n = stationNodes[i];
      const ahead = n.y - dotY;
      if (ahead > 0) {
        if (n.state !== 'idle') {
          n.state = 'idle';
          n.el.removeAttribute('data-zz-lit');
          if (n.hotTimer) {
            window.clearTimeout(n.hotTimer);
            n.hotTimer = 0;
          }
        }
        if (n.bead) {
          const lead = 1 - clamp(ahead / 80, 0, 1);
          const op = Math.round(24 + lead * 34);
          if (n.beadOp !== op) {
            n.beadOp = op;
            n.bead.classList.remove('is-hot');
            n.bead.setAttribute('opacity', (op / 100).toFixed(2));
          }
        }
        continue;
      }

      const behind = -ahead;
      if (n.state === 'idle') {
        const shouldBurst = !suppressBurst && behind <= 180;
        if (shouldBurst) {
          n.state = 'hot';
          n.el.setAttribute('data-zz-lit', 'hot');
          if (n.bead) {
            n.bead.classList.add('is-hot');
            n.bead.setAttribute('opacity', '0.95');
            n.beadOp = 95;
          }
          if (typeof n.halo.animate === 'function') {
            const maxScale = n.compact ? 1.85 : n.kind === 'exp-bullet' ? 2.4 : 2.8;
            n.halo.animate(
              [
                { opacity: n.compact ? 0.65 : 0.8, transform: 'scale(0.4)' },
                { opacity: n.compact ? 0.28 : 0.32, transform: `scale(${(maxScale * 0.58).toFixed(2)})`, offset: 0.55 },
                { opacity: 0, transform: `scale(${maxScale})` }
              ],
              { duration: 640, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
            );
          }
          if (n.hotTimer) window.clearTimeout(n.hotTimer);
          n.hotTimer = window.setTimeout(() => {
            if (n.state === 'hot') {
              n.state = 'passed';
              n.el.setAttribute('data-zz-lit', 'passed');
              if (n.bead) {
                n.bead.classList.remove('is-hot');
                n.bead.setAttribute('opacity', '0.58');
                n.beadOp = 58;
              }
            }
            n.hotTimer = 0;
          }, 680);
        } else {
          n.state = 'passed';
          n.el.setAttribute('data-zz-lit', 'passed');
          if (n.bead) {
            n.bead.classList.remove('is-hot');
            n.bead.setAttribute('opacity', '0.55');
            n.beadOp = 55;
          }
        }
      } else if (n.state === 'passed' && n.bead) {
        const op = behind > 360 ? 42 : 62;
        if (n.beadOp !== op) {
          n.beadOp = op;
          n.bead.setAttribute('opacity', (op / 100).toFixed(2));
        }
      }
    }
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
        const op = lead > 0 ? Math.round(lead * 38) : 0;
        if (op !== w.op) {
          w.op = op;
          w.core.setAttribute('opacity', op > 0 ? (op / 100).toFixed(2) : '0');
        }
        continue;
      }

      const behind = -ahead;
      const passedOp = behind > 420 ? 42 : 90;
      if (w.op !== passedOp) {
        w.op = passedOp;
        w.core.setAttribute('opacity', passedOp === 42 ? '0.42' : '0.9');
      }
      if (w.passed) continue;

      w.passed = true;
      // Large keyboard/nav jumps skip the ping so off-screen headings do not
      // all light up at once; normal scrolling passes within this window.
      if (behind > 180) {
        w.op = 42;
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
  const renderProgress = (progress: number, suppressStationBurst = false) => {
    if (totalLength <= 0) return;

    const detached = window.scrollY > 3;
    if (startAnchor && detached !== lastDetached) {
      lastDetached = detached;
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
    if (detached !== lastDotVisible) {
      lastDotVisible = detached;
      dotGroup.setAttribute('opacity', detached ? '1' : '0');
      svg.dataset.dotVisible = String(detached);
    }

    // Element interactions: waypoint beads/pulses + station nodes + subtle asset touches + card glow
    if (!reduce) {
      updateWaypoints(sample.y);
      updateStationNodes(sample.y, suppressStationBurst);
      updateAssetTouches(sample.y);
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

  const buildWorkStation = (
    section: HTMLElement,
    shellRect: DOMRect,
    isMobileRail: boolean,
    mobileRailX: number,
    entryRailX: number
  ): StationBuildResult | null => {
    const rows = [...section.querySelectorAll<HTMLElement>('[data-exp-id]')];
    if (!rows.length) return null;

    const pts: Point[] = [];
    const nodes: StationNodeSpec[] = [];
    const secRect = section.getBoundingClientRect();
    const secBottom = secRect.bottom - shellRect.top;

    if (isMobileRail) {
      const heading = section.querySelector<HTMLElement>('h2');
      const headY = heading
        ? heading.getBoundingClientRect().top - 4 - shellRect.top
        : secRect.top - 4 - shellRect.top;
      pts.push({ x: mobileRailX, y: headY, r: 10 });

      rows.forEach((row) => {
        const logoEl = row.querySelector<HTMLElement>('[data-zz-node="exp-logo"]');
        if (logoEl) {
          const lr = logoEl.getBoundingClientRect();
          nodes.push({
            el: logoEl,
            kind: 'exp-logo',
            x: mobileRailX,
            y: lr.top + lr.height * 0.5 - shellRect.top,
            railBead: true,
            compact: true
          });
        }
        const panel = row.querySelector<HTMLElement>('.exp-accordion');
        if (panel && panel.dataset.open === 'true') {
          const pr = panel.getBoundingClientRect();
          if (pr.height > 12) {
            const pBottom = pr.bottom - shellRect.top;
            panel.querySelectorAll<HTMLElement>('[data-zz-node="exp-bullet"]').forEach((b) => {
              const br = b.getBoundingClientRect();
              const by = br.top + br.height * 0.5 - shellRect.top;
              if (by <= pBottom - 3) {
                nodes.push({
                  el: b,
                  kind: 'exp-bullet',
                  x: mobileRailX,
                  y: by,
                  railBead: true,
                  compact: true
                });
              }
            });
          }
        }
      });

      const exitY = Math.max(headY + 24, secBottom - 6);
      pts.push({ x: mobileRailX, y: exitY, r: 16 });
      return { id: 'work', entryY: headY, exitY, pts, nodes };
    }

    // sm+ / desktop: logo -> open bullet squares -> curve back before topics/tech -> next logo
    const firstLogo = rows[0].querySelector<HTMLElement>('[data-zz-node="exp-logo"]');
    if (!firstLogo) return null;
    const firstLogoRect = firstLogo.getBoundingClientRect();
    const logoRailX = firstLogoRect.left + firstLogoRect.width * 0.5 - shellRect.left;
    const firstLogoY = firstLogoRect.top + firstLogoRect.height * 0.5 - shellRect.top;
    const heading = section.querySelector<HTMLElement>('h2');
    const headingY = heading
      ? heading.getBoundingClientRect().top + 14 - shellRect.top
      : firstLogoY - 40;
    const entryLeadY = Math.max(headingY + 12, firstLogoY - 28);

    pts.push({ x: entryRailX, y: headingY, r: 30 });
    if (firstLogoY - entryLeadY >= 14) {
      pts.push({ x: logoRailX, y: entryLeadY, r: 22 });
    }

    let lastY = entryLeadY;
    rows.forEach((row, idx) => {
      const logoEl = row.querySelector<HTMLElement>('[data-zz-node="exp-logo"]');
      if (!logoEl) return;
      const lr = logoEl.getBoundingClientRect();
      const lx = lr.left + lr.width * 0.5 - shellRect.left;
      const ly = lr.top + lr.height * 0.5 - shellRect.top;
      const logoBottom = lr.bottom - shellRect.top;

      pts.push({ x: lx, y: ly, r: 14 });
      nodes.push({ el: logoEl, kind: 'exp-logo', x: lx, y: ly, railBead: false, compact: false });
      lastY = ly;

      const panel = row.querySelector<HTMLElement>('.exp-accordion');
      if (!panel || panel.dataset.open !== 'true') return;
      const pr = panel.getBoundingClientRect();
      if (pr.height <= 12) return;

      const pBottom = pr.bottom - shellRect.top;
      const visibleBullets = [...panel.querySelectorAll<HTMLElement>('[data-zz-node="exp-bullet"]')]
        .map((el) => {
          const br = el.getBoundingClientRect();
          return {
            el,
            x: br.left + br.width * 0.5 - shellRect.left,
            y: br.top + br.height * 0.5 - shellRect.top
          };
        })
        .filter((b) => b.y >= logoBottom + 4 && b.y <= pBottom - 3);

      if (!visibleBullets.length) return;

      const bulletX = visibleBullets[0].x;
      const firstBY = visibleBullets[0].y;
      const lastBY = visibleBullets[visibleBullets.length - 1].y;
      const turnOutY = clamp(logoBottom + 8, ly + 12, firstBY - 12);
      const railTopY = Math.max(turnOutY + 8, firstBY - 12);

      pts.push({ x: lx, y: turnOutY, r: 11 });
      pts.push({ x: bulletX, y: railTopY, r: 10 });

      visibleBullets.forEach((b) => {
        pts.push({ x: bulletX, y: b.y, r: 5 });
        nodes.push({ el: b.el, kind: 'exp-bullet', x: bulletX, y: b.y, railBead: false, compact: false });
      });

      // Kick back left to logoRailX before the topics row & tech badges (also at sm:pl-[54px])
      const nextRowLogo = rows[idx + 1]?.querySelector<HTMLElement>('[data-zz-node="exp-logo"]');
      const nextBoundaryY = nextRowLogo
        ? nextRowLogo.getBoundingClientRect().top + nextRowLogo.getBoundingClientRect().height * 0.5 - shellRect.top - 18
        : secBottom + 8;
      const afterBlock = panel.querySelector<HTMLElement>('ul')?.nextElementSibling as HTMLElement | null;
      const afterTop = afterBlock ? afterBlock.getBoundingClientRect().top - shellRect.top : lastBY + 28;
      const returnStartY = lastBY + 4;
      const returnEndY = Math.min(nextBoundaryY, Math.max(returnStartY + 12, Math.min(pBottom - 2, afterTop - 4)));

      if (returnEndY > returnStartY + 4) {
        pts.push({ x: bulletX, y: returnStartY, r: 9 });
        pts.push({ x: lx, y: returnEndY, r: 12 });
        lastY = returnEndY;
      } else {
        lastY = lastBY;
      }
    });

    const exitY = Math.max(lastY + 20, secBottom - 4);
    pts.push({ x: logoRailX, y: Math.max(lastY + 6, exitY - 14), r: 16 });
    pts.push({ x: entryRailX, y: exitY, r: 30 });

    return { id: 'work', entryY: headingY, exitY, pts, nodes };
  };

  const buildLogoRailStation = (
    id: 'achievements' | 'education',
    section: HTMLElement,
    selector: string,
    kind: 'ach-logo' | 'edu-logo',
    shellRect: DOMRect,
    isMobileRail: boolean,
    mobileRailX: number,
    entryRailX: number
  ): StationBuildResult | null => {
    const logoEls = [...section.querySelectorAll<HTMLElement>(selector)];
    if (!logoEls.length) return null;

    const pts: Point[] = [];
    const nodes: StationNodeSpec[] = [];
    const secRect = section.getBoundingClientRect();
    const secBottom = secRect.bottom - shellRect.top;
    const heading = section.querySelector<HTMLElement>('h2');
    const headingY = heading
      ? heading.getBoundingClientRect().top + 14 - shellRect.top
      : secRect.top + 18 - shellRect.top;

    if (isMobileRail) {
      const entryTopY = heading
        ? heading.getBoundingClientRect().top - 6 - shellRect.top
        : secRect.top - 6 - shellRect.top;
      pts.push({ x: mobileRailX, y: entryTopY, r: 10 });
      pts.push({ x: mobileRailX, y: headingY + 8, r: 10 });
      logoEls.forEach((el) => {
        const lr = el.getBoundingClientRect();
        nodes.push({
          el,
          kind,
          x: mobileRailX,
          y: lr.top + lr.height * 0.5 - shellRect.top,
          railBead: true,
          compact: true
        });
      });
      const exitY = Math.max(headingY + 24, secBottom - 6);
      pts.push({ x: mobileRailX, y: exitY, r: 16 });
      return { id, entryY: entryTopY, exitY, pts, nodes };
    }

    const firstRect = logoEls[0].getBoundingClientRect();
    const railX = firstRect.left + firstRect.width * 0.5 - shellRect.left;
    const firstLogoY = firstRect.top + firstRect.height * 0.5 - shellRect.top;
    const entryLeadY = Math.max(headingY + 12, firstLogoY - 24);

    pts.push({ x: entryRailX, y: headingY, r: 28 });
    if (firstLogoY - entryLeadY >= 12) {
      pts.push({ x: railX, y: entryLeadY, r: 18 });
    }

    let lastY = entryLeadY;
    logoEls.forEach((el) => {
      const lr = el.getBoundingClientRect();
      const ly = lr.top + lr.height * 0.5 - shellRect.top;
      pts.push({ x: railX, y: ly, r: kind === 'edu-logo' ? 12 : 8 });
      nodes.push({ el, kind, x: railX, y: ly, railBead: false, compact: false });
      lastY = ly;
    });

    // Drop straight down past the final entry's prose before peeling left into the gutter
    const tailDropY = Math.max(lastY + 24, secBottom - 14);
    const exitY = Math.max(tailDropY + 16, secBottom + 6);
    pts.push({ x: railX, y: tailDropY, r: 14 });
    pts.push({ x: entryRailX, y: exitY, r: 28 });

    return { id, entryY: headingY, exitY, pts, nodes };
  };

  const recomputeGeometry = (suppressStationBurst = false) => {
    clearKissStates();
    clearWaypoints();
    clearAssetTouches();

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

    const cx = width * 0.5;
    let contentLeft = cx - 336;
    if (mainContent) {
      contentLeft = mainContent.getBoundingClientRect().left - shellRect.left;
    }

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
        // Phones/narrow tablets: swing out to the page margins so the path stays visible around cards.
        amplitude = Math.max(40, cx - 14);
      }
    }

    const isMobileRail = width < 640;
    const mobileRailX = Math.max(10, Math.round(contentLeft - 11));
    const sideToX = (side: -1 | 1, reach: number) =>
      useGutter
        ? cx + side * (gutterMin + amplitude * reach)
        : cx + side * amplitude * reach;

    // Graceful peel-off straight downward from portrait rim before the unique swings
    const dropLen = clamp(span * dropFactor, 42, 108);
    const tailLen = clamp(span * tailFactor, 46, 106);
    const zigStart = startY + dropLen;
    const zigEnd = endY - tailLen;
    const zigSpan = Math.max(180, zigEnd - zigStart);

    // Resolve the route: Experience, Achievements & Education build deterministic rails;
    // every other section and gap swings randomly.
    const anchorRatios = computeAnchorRatios(zigStart, zigSpan, shellRect);
    const waypointAnchors: Array<{ el: HTMLElement; y: number }> = [];
    const collectedNodes: StationNodeSpec[] = [];
    const pts: Point[] = [
      { x: startX, y: startY },
      { x: startX, y: zigStart }
    ];

    if (sectionAnchors.length) {
      let prevRatio = 0;
      let prevY = zigStart;
      sectionAnchors.forEach((anchor, i) => {
        const ratio = anchorRatios[i];
        const yAnchor = zigStart + ratio * zigSpan;
        const id = anchor.el.id;
        const station = isStationId(id);

        if (anchor.fillerBefore && ratio - prevRatio > 0.035) {
          const fy = prevRatio + (ratio - prevRatio) * (0.32 + anchor.fillerBefore.bias * 0.36);
          const fillerY = zigStart + clamp(fy, prevRatio + 0.012, ratio - 0.012) * zigSpan;
          // Skip cramped filler right before a station so entry curves stay clean
          const minClear = station ? 52 : 16;
          if (fillerY - prevY > 24 && yAnchor - fillerY > minClear) {
            pts.push({ x: sideToX(anchor.fillerBefore.side, anchor.fillerBefore.reach), y: fillerY });
            prevY = fillerY;
          }
        }

        if (station) {
          const entryRailX = useGutter
            ? sideToX(-1, anchor.reach)
            : mobileRailX;
          const built =
            id === 'work'
              ? buildWorkStation(anchor.el, shellRect, isMobileRail, mobileRailX, entryRailX)
              : id === 'achievements'
                ? buildLogoRailStation(
                    'achievements',
                    anchor.el,
                    '[data-zz-node="ach-logo"]',
                    'ach-logo',
                    shellRect,
                    isMobileRail,
                    mobileRailX,
                    entryRailX
                  )
                : buildLogoRailStation(
                    'education',
                    anchor.el,
                    '[data-zz-node="edu-logo"]',
                    'edu-logo',
                    shellRect,
                    isMobileRail,
                    mobileRailX,
                    entryRailX
                  );

          if (built) {
            built.pts.forEach((p) => {
              if (p.y > prevY + 2 && p.y < zigEnd - 8) {
                pts.push(p);
                prevY = p.y;
              }
            });
            collectedNodes.push(...built.nodes);
            waypointAnchors.push({ el: anchor.el, y: yAnchor });
            prevRatio = clamp((prevY - zigStart) / zigSpan, ratio, 0.985);
            return;
          }
        }

        const x = sideToX(anchor.side, anchor.reach);
        pts.push({ x, y: yAnchor });
        waypointAnchors.push({ el: anchor.el, y: yAnchor });
        prevRatio = ratio;
        prevY = yAnchor;
      });

      if (tailFiller && 1 - prevRatio > 0.035) {
        const fy = prevRatio + (1 - prevRatio) * 0.42;
        const tailY = zigStart + clamp(fy, prevRatio + 0.012, 0.985) * zigSpan;
        if (tailY > prevY + 22 && zigEnd - tailY > 20) {
          pts.push({ x: sideToX(tailFiller.side, tailFiller.reach), y: tailY });
        }
      }
    } else {
      for (let i = 0; i < fallbackStops.length; i++) {
        const stop = fallbackStops[i];
        const y = zigStart + stop.yRatio * zigSpan;
        pts.push({ x: sideToX(stop.side, stop.reach), y });
      }
    }

    pts.push({ x: endX, y: zigEnd });
    pts.push({ x: endX, y: endY });

    const cornerRadius = (width < 640 ? 34 : 78) * cornerRatio;
    const d = buildRoundedZigZagPath(pts, cornerRadius);

    trailPaths.forEach((p) => p.setAttribute('d', d));
    touchGlow?.setAttribute('d', d);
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

    assets = reduce ? [] : collectTrailAssets(shellRect);

    rebuildWaypoints(waypointAnchors, collectedNodes);

    if (reduce) {
      if (startAnchor) startAnchor.dataset.detached = 'false';
      dotGroup.setAttribute('opacity', '0');
      svg.dataset.dotVisible = 'false';
      lastDetached = false;
      lastDotVisible = false;
      trailPaths.forEach((p) => {
        p.style.strokeDashoffset = `${totalLength.toFixed(1)}`;
      });
      return;
    }

    renderProgress(getScrollProgress(), suppressStationBurst);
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

  const scheduleRecompute = (suppressStationBurst = false) => {
    if (resizeRaf) cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = 0;
      recomputeGeometry(suppressStationBurst);
    });
  };

  const stopExpTracking = (settle = true) => {
    if (expAnimRaf) {
      cancelAnimationFrame(expAnimRaf);
      expAnimRaf = 0;
    }
    if (expSettleTimer) {
      window.clearTimeout(expSettleTimer);
      expSettleTimer = 0;
    }
    expAnimating = false;
    if (settle) scheduleRecompute(true);
  };

  const tickExpTracking = (now: number) => {
    expAnimRaf = 0;
    recomputeGeometry(true);
    if (now < expAnimUntil) {
      expAnimRaf = requestAnimationFrame(tickExpTracking);
    } else {
      expAnimating = false;
      recomputeGeometry(true);
    }
  };

  const onExpToggle = () => {
    if (reduce) return;
    if (expAnimRaf) {
      cancelAnimationFrame(expAnimRaf);
      expAnimRaf = 0;
    }
    if (expSettleTimer) {
      window.clearTimeout(expSettleTimer);
      expSettleTimer = 0;
    }
    expAnimating = true;
    expAnimUntil = performance.now() + 560;

    const reallyConstrained = coarse || perf.isConstrained || (perf.lowCores && perf.lowMemory);
    if (reallyConstrained) {
      // Avoid per-frame SVG getTotalLength() thrash on touch / constrained hardware;
      // snap once at click and once when the 500ms accordion settles.
      scheduleRecompute(true);
      expSettleTimer = window.setTimeout(() => {
        expSettleTimer = 0;
        expAnimating = false;
        recomputeGeometry(true);
      }, 560);
      return;
    }

    expAnimRaf = requestAnimationFrame(tickExpTracking);
  };

  const ro = new ResizeObserver(() => {
    if (expAnimating) return;
    scheduleRecompute(false);
  });
  ro.observe(shell);
  if (mainContent) ro.observe(mainContent);
  if (footerEl) ro.observe(footerEl);
  window.addEventListener('resize', () => scheduleRecompute(false), { passive: true, signal });
  window.addEventListener('scroll', onScroll, { passive: true, signal });
  window.addEventListener('load', () => scheduleRecompute(false), { once: true, signal });
  window.addEventListener('portfolio:exp-toggle', onExpToggle, { signal });
  // Re-measure after scroll-reveal transforms settle so the trail stays aligned with anchors.
  window.addEventListener(
    'portfolio:fx-reveal',
    () => {
      if (reduce) return;
      if (revealSettleTimer) window.clearTimeout(revealSettleTimer);
      revealSettleTimer = window.setTimeout(() => {
        revealSettleTimer = 0;
        scheduleRecompute(true);
      }, 720);
    },
    { signal }
  );
  document.getElementById('work')?.addEventListener(
    'transitionend',
    (e) => {
      if ((e.target as HTMLElement | null)?.classList.contains('exp-accordion') && e.propertyName === 'grid-template-rows') {
        stopExpTracking(true);
      }
    },
    { signal }
  );

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready
      .then(() => {
        if (!signal.aborted) scheduleRecompute(false);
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
      if (expAnimRaf) cancelAnimationFrame(expAnimRaf);
      if (expSettleTimer) window.clearTimeout(expSettleTimer);
      if (routeRefreshTimer) window.clearTimeout(routeRefreshTimer);
      if (revealSettleTimer) window.clearTimeout(revealSettleTimer);
      clearKissStates();
      clearWaypoints();
      clearAssetTouches();
      scrollRaf = 0;
      rippleRaf = 0;
      resizeRaf = 0;
      expAnimRaf = 0;
      expSettleTimer = 0;
      expAnimating = false;
      routeRefreshTimer = 0;
      revealSettleTimer = 0;
      ro.disconnect();
      ac.abort();
    },
    { once: true }
  );

  buildRoute();
  lastRenderedProgress = getScrollProgress();
  recomputeGeometry();
}
