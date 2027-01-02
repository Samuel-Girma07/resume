/**
 * Viewport-Fixed Canvas Scroll-Driven Trail + Subtle Element Interactivity + Topography Handoff
 * - Renders strictly inside a viewport-sized fixed <canvas> (never a 5,000px full-page SVG)
 * - Pure-JS analytical quadratic Bézier tessellation: zero SVG DOM getPointAtLength() calls
 * - Transform-immune layout measurement via offsetParent chain: zero mid-scroll recompute storms
 * - Tight framerate-independent kinematic follow smooths mouse-wheel notches and stops rAF at rest (0% idle CPU)
 * - Directional passing-light rim & sheen on Project, GitHub, and Contact cards (--zz-x / --zz-y / --zz-prox)
 * - Subtle canvas-drawn hairline tethers & contact glints as the dot grazes cards and section headings
 * - 2D spatial ripple across nearest Skills pills, gentle Achievement ticket-stub brush, and left-rail stations
 * - Fresh randomized route on every load and every return to top; docks dead-center into Footer Topography
 */

import { getPerfProfile } from './perf';

interface Point {
  x: number;
  y: number;
  r?: number;
}

interface DocRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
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
}

interface Waypoint {
  x: number;
  y: number;
  el: HTMLElement;
  passed: boolean;
  hotUntil: number;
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
  x: number;
  y: number;
  railBead: boolean;
  compact: boolean;
  state: 'idle' | 'hot' | 'passed';
  hotTimer: number;
}

interface StationBuildResult {
  id: 'work' | 'achievements' | 'education';
  entryY: number;
  exitY: number;
  pts: Point[];
  nodes: StationNodeSpec[];
}

interface SurfaceCard {
  el: HTMLElement;
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
  isProject: boolean;
  kissActive: boolean;
}

interface CardRimGlow {
  left: number;
  top: number;
  width: number;
  height: number;
  gx: number;
  gy: number;
  prox: number;
}

interface SkillPillNode {
  el: HTMLElement;
  cx: number;
  cy: number;
  lit: boolean;
}

interface AchTicketNode {
  row: HTMLElement;
  ticket: HTMLElement;
  y: number;
  passed: boolean;
  timer: number;
}

interface TrailAsset {
  el: HTMLElement;
  x: number;
  y: number;
  width: number;
  state: 'idle' | 'passed';
  touchTimer: number;
}

interface PulseRing {
  x: number;
  y: number;
  start: number;
  dur: number;
  startR: number;
  endR: number;
  lineWidth: number;
  maxAlpha: number;
  amber: boolean;
}

interface PathShimmer {
  centerLen: number;
  halfLen: number;
  start: number;
  dur: number;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const rand = (min: number, max: number) => min + Math.random() * (max - min);
const smoothstep = (edge0: number, edge1: number, x: number) => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

const TWO_PI = Math.PI * 2;

const TOUCH_ASSET_SELECTOR = [
  '#hero [data-magnet]',
  '#hero [data-open-palette]',
  '#hero [data-popover-trigger]',
  '#work [data-exp-toggle]',
  '#work a[href]',
  '#work .exp-accordion[data-open="true"] .flex.flex-wrap > span',
  '#projects [data-open-drawer]',
  '#projects [data-seizure-toggle]',
  '#projects #projects-show-more',
  '#projects article a[href]',
  '#achievements [data-certificate-open]',
  '#github-activity [data-count-up]',
  '#github-activity a[href]',
  '#education .flex.items-start',
  '#education a[href]',
  '#contact [data-zz-pill]',
  '#contact [data-copy-email]',
  '#contact #toggle-contact-form',
  '#contact #cf-submit',
  '#contact a[href]',
  '#footer-topography a[href]'
].join(', ');

/**
 * Transform-immune document rect relative to `shell`.
 * Uses offsetParent accumulation so pre-reveal CSS translate3d / scale never skew measurements.
 */
function getLayoutRect(el: HTMLElement, shell: HTMLElement, fallbackShellRect: DOMRect): DocRect {
  let x = 0;
  let y = 0;
  let cur: HTMLElement | null = el;
  let guard = 0;
  while (cur && cur !== shell && guard < 24) {
    x += cur.offsetLeft;
    y += cur.offsetTop;
    const parent = cur.offsetParent as HTMLElement | null;
    if (parent && parent !== shell && parent !== document.body && parent !== document.documentElement) {
      x -= parent.scrollLeft;
      y -= parent.scrollTop;
    }
    cur = parent;
    guard++;
  }
  if (cur === shell) {
    const width = el.offsetWidth;
    const height = el.offsetHeight;
    return { left: x, top: y, right: x + width, bottom: y + height, width, height };
  }
  const r = el.getBoundingClientRect();
  const left = r.left - fallbackShellRect.left;
  const top = r.top - fallbackShellRect.top;
  return { left, top, right: left + r.width, bottom: top + r.height, width: r.width, height: r.height };
}

function sanitizeMonotonicPoints(pts: Point[]): Point[] {
  if (pts.length <= 2) return pts.slice();
  const out: Point[] = [pts[0]];
  const last = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const prev = out[out.length - 1];
    if (p.y >= last.y - 1) continue;
    if (p.y - prev.y < 1) continue;
    out.push(p);
  }
  out.push(last);
  return out;
}

interface PolylineData {
  x: Float32Array;
  y: Float32Array;
  len: Float32Array;
  count: number;
  totalLength: number;
}

/**
 * Pure-JS analytical tessellation of straight lines + rounded quadratic Bézier corners.
 * Runs in <0.15ms with zero SVG DOM calls and guarantees strictly monotonic Y.
 */
function tessellateRoundedPath(rawPts: Point[], cornerRadius: number): PolylineData {
  const pts = sanitizeMonotonicPoints(rawPts);
  const xs: number[] = [];
  const ys: number[] = [];

  const pushPt = (px: number, py: number) => {
    const n = xs.length;
    if (n > 0) {
      const dx = px - xs[n - 1];
      const dy = py - ys[n - 1];
      if (dx * dx + dy * dy < 0.25) return;
      // Preserve strict Y monotonicity for binary search
      if (py <= ys[n - 1]) py = ys[n - 1] + 0.001;
    }
    xs.push(px);
    ys.push(py);
  };

  const pushSegment = (ax: number, ay: number, bx: number, by: number) => {
    const dist = Math.hypot(bx - ax, by - ay);
    const steps = Math.max(1, Math.min(24, Math.ceil(dist / 28)));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      pushPt(ax + (bx - ax) * t, ay + (by - ay) * t);
    }
  };

  if (pts.length < 2) {
    return {
      x: new Float32Array(0),
      y: new Float32Array(0),
      len: new Float32Array(0),
      count: 0,
      totalLength: 0
    };
  }

  let curX = pts[0].x;
  let curY = pts[0].y;
  pushPt(curX, curY);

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
      pushSegment(curX, curY, curr.x, curr.y);
      curX = curr.x;
      curY = curr.y;
      continue;
    }

    const r = Math.min(curr.r ?? cornerRadius, len1 * 0.44, len2 * 0.44);
    const inX = curr.x + (v1x / len1) * r;
    const inY = curr.y + (v1y / len1) * r;
    const outX = curr.x + (v2x / len2) * r;
    const outY = curr.y + (v2y / len2) * r;

    pushSegment(curX, curY, inX, inY);

    const chord = Math.hypot(outX - inX, outY - inY);
    const curveSteps = clamp(Math.ceil((chord + r * 0.6) / 6), 5, 14);
    for (let s = 1; s <= curveSteps; s++) {
      const t = s / curveSteps;
      const omt = 1 - t;
      const qx = omt * omt * inX + 2 * omt * t * curr.x + t * t * outX;
      const qy = omt * omt * inY + 2 * omt * t * curr.y + t * t * outY;
      pushPt(qx, qy);
    }

    curX = outX;
    curY = outY;
  }

  const last = pts[pts.length - 1];
  pushSegment(curX, curY, last.x, last.y);

  const count = xs.length;
  const x = new Float32Array(count);
  const y = new Float32Array(count);
  const len = new Float32Array(count);
  let total = 0;
  for (let i = 0; i < count; i++) {
    x[i] = xs[i];
    y[i] = ys[i];
    if (i > 0) {
      total += Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1]);
    }
    len[i] = total;
  }

  return { x, y, len, count, totalLength: total };
}

/** Pre-rendered soft radial aura sprite so per-frame leading dot draw needs zero gradient creation. */
function buildDotSprite(dpr: number): HTMLCanvasElement {
  const size = Math.ceil(36 * dpr);
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  const half = size * 0.5;

  // Outer warm-white falloff
  const gOuter = ctx.createRadialGradient(half, half, 0, half, half, 15.5 * dpr);
  gOuter.addColorStop(0, 'rgba(255, 248, 238, 0.56)');
  gOuter.addColorStop(0.28, 'rgba(255, 244, 224, 0.26)');
  gOuter.addColorStop(0.6, 'rgba(255, 240, 212, 0.085)');
  gOuter.addColorStop(1, 'rgba(255, 240, 212, 0)');
  ctx.fillStyle = gOuter;
  ctx.beginPath();
  ctx.arc(half, half, 15.5 * dpr, 0, TWO_PI);
  ctx.fill();

  // Mid pearl glow
  const gMid = ctx.createRadialGradient(half, half, 0, half, half, 6.8 * dpr);
  gMid.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
  gMid.addColorStop(0.45, 'rgba(255, 252, 244, 0.48)');
  gMid.addColorStop(1, 'rgba(255, 248, 238, 0)');
  ctx.fillStyle = gMid;
  ctx.beginPath();
  ctx.arc(half, half, 6.8 * dpr, 0, TWO_PI);
  ctx.fill();

  // Crisp pure white core
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(half, half, 2.45 * dpr, 0, TWO_PI);
  ctx.fill();

  return c;
}

export function initScrollZigZag(): void {
  const shell = document.getElementById('page-shell');
  const canvas = document.getElementById('scroll-zigzag-canvas') as HTMLCanvasElement | null;
  const startAnchor = document.getElementById('zz-start-anchor');
  const heroPortrait = document.getElementById('hero-portrait');
  const mainContent = document.getElementById('main-content');
  const footerEl = document.getElementById('footer-topography');

  if (!shell || !canvas) return;
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return;

  const perf = getPerfProfile();
  const reduce = perf.reducedMotion;
  const coarse = perf.isCoarsePointer;
  const isLowMode = () =>
    perf.isConstrained || document.documentElement.dataset.perf === 'low';

  if (reduce) {
    canvas.style.display = 'none';
    if (startAnchor) startAnchor.dataset.detached = 'false';
    return;
  }

  const ac = new AbortController();
  const { signal } = ac;

  let poly: PolylineData = {
    x: new Float32Array(0),
    y: new Float32Array(0),
    len: new Float32Array(0),
    count: 0,
    totalLength: 0
  };

  let sectionAnchors: AnchorStop[] = [];
  let tailFiller: FillerStop | null = null;
  let fallbackStops: EffectiveStop[] = [];
  let waypoints: Waypoint[] = [];
  let stationNodes: StationNode[] = [];
  let surfaceCards: SurfaceCard[] = [];
  let skillPills: SkillPillNode[] = [];
  let achTickets: AchTicketNode[] = [];
  let assets: TrailAsset[] = [];
  let pulses: PulseRing[] = [];
  let shimmers: PathShimmer[] = [];

  let routeSeed = 0;
  let cornerRatio = 1;
  let dropFactor = 0.032;
  let tailFactor = 0.032;
  let routeArmed = false;
  let justReturnedToTop = false;
  let routeRefreshTimer = 0;
  let projectsWeaveMode: 'seam' | 'left' | 'right' = 'seam';

  let startX = 0;
  let startY = 120;
  let endX = 0;
  let endY = 1000;
  let shellDocLeft = 0;
  let shellDocTop = 0;
  let cachedShellW = 0;
  let cachedDocH = 0;
  let cachedMaxScroll = 1;
  let viewW = window.innerWidth;
  let viewH = window.innerHeight;
  let canvasDpr = 1;
  let dotSprite = buildDotSprite(1);

  let rafId = 0;
  let resizeRaf = 0;
  let expAnimRaf = 0;
  let expAnimUntil = 0;
  let expSettleTimer = 0;
  let expAnimating = false;
  let extraSettleTimer = 0;

  let targetProgress = 0;
  let smoothProgress = 0;
  let lastFrameTs = 0;
  let smoothSpeed = 0;
  let prevDotY = 0;
  let pulseArmed = true;
  let lastDocked = false;
  let dockRippleStart = -1;
  let lastDetached = false;
  let lastDotVisible = false;
  let skillsSectionBounds: { top: number; bottom: number } | null = null;

  const kissTimers = new Map<HTMLElement, number>();

  const isStationId = (id: string): id is 'work' | 'achievements' | 'education' =>
    id === 'work' || id === 'achievements' || id === 'education';

  /* ------------------------------ canvas sizing ---------------------------- */
  const syncCanvasViewport = () => {
    const rect = canvas.getBoundingClientRect();
    const nextW = Math.max(
      1,
      Math.round(rect.width || document.documentElement.clientWidth || window.innerWidth)
    );
    const nextH = Math.max(
      1,
      Math.round(rect.height || document.documentElement.clientHeight || window.innerHeight)
    );
    const maxDpr = perf.isLowPower || isLowMode() ? 1.25 : 1.75;
    const nextDpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    const dprChanged = Math.abs(nextDpr - canvasDpr) > 0.01;

    viewW = nextW;
    viewH = nextH;
    canvasDpr = nextDpr;

    const targetPW = Math.max(1, Math.round(viewW * canvasDpr));
    const targetPH = Math.max(1, Math.round(viewH * canvasDpr));
    if (canvas.width !== targetPW || canvas.height !== targetPH) {
      canvas.width = targetPW;
      canvas.height = targetPH;
    }
    if (dprChanged) {
      dotSprite = buildDotSprite(canvasDpr);
    }
    cachedMaxScroll = Math.max(1, document.documentElement.scrollHeight - viewH);
  };

  /* ------------------------- dynamic route builder ------------------------- */
  const buildRoute = () => {
    routeSeed += 1;
    canvas.dataset.route = String(routeSeed);
    cornerRatio = rand(0.78, 1.22);
    dropFactor = rand(0.025, 0.042);
    tailFactor = rand(0.024, 0.042);
    const roll = Math.random();
    projectsWeaveMode = roll < 0.56 ? 'seam' : roll < 0.78 ? 'left' : 'right';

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
              : Math.random() < 0.22
                ? prevSide
                : (-prevSide as -1 | 1);
        const reach = station ? rand(0.28, 0.55) : rand(0.32, 0.72);

        let fillerBefore: FillerStop | null = null;
        if (Math.random() < (i === 0 ? 0.82 : 0.62)) {
          const oppositeCurrent = (-side) as -1 | 1;
          const previousSide: -1 | 1 = i === 0 ? oppositeCurrent : sectionAnchors[i - 1].side;
          const fillerSide: -1 | 1 =
            previousSide === oppositeCurrent
              ? oppositeCurrent
              : Math.random() < 0.75
                ? oppositeCurrent
                : previousSide;
          fillerBefore = { bias: Math.random(), side: fillerSide, reach: rand(0.22, 0.58) };
        }

        sectionAnchors.push({ el: anchors[i], side, reach, fillerBefore });
        prevSide = side;
      }

      if (Math.random() < 0.85) {
        const lastSide = sectionAnchors[sectionAnchors.length - 1].side;
        tailFiller = {
          bias: 0.5,
          side: Math.random() < 0.75 ? ((-lastSide) as -1 | 1) : lastSide,
          reach: rand(0.22, 0.55)
        };
      }
    } else {
      const swings = 6 + Math.floor(Math.random() * 4);
      let side: -1 | 1 = Math.random() < 0.5 ? -1 : 1;
      for (let i = 0; i < swings; i++) {
        const s: -1 | 1 = i === 0 ? side : Math.random() < 0.18 ? side : ((-side) as -1 | 1);
        side = s;
        fallbackStops.push({
          yRatio: clamp((i + 0.5 + rand(-0.22, 0.22)) / swings, 0.04, 0.96),
          side: s,
          reach: rand(0.32, 0.88)
        });
      }
    }
  };

  /* --------------------------- fast LUT sampling --------------------------- */
  const readProgress = () => clamp(window.scrollY / cachedMaxScroll, 0, 1);

  const sampleAtY = (targetY: number): { len: number; x: number; y: number; idx: number } => {
    const n = poly.count;
    if (n < 2 || targetY <= startY) {
      return { len: 0, x: startX, y: startY, idx: 0 };
    }
    if (targetY >= endY) {
      return { len: poly.totalLength, x: endX, y: endY, idx: n - 1 };
    }

    let lo = 0;
    let hi = n - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (poly.y[mid] < targetY) lo = mid;
      else hi = mid;
    }

    const y0 = poly.y[lo];
    const y1 = poly.y[hi];
    const denom = y1 - y0;
    const t = denom > 0.0005 ? clamp((targetY - y0) / denom, 0, 1) : 0;

    return {
      len: poly.len[lo] + (poly.len[hi] - poly.len[lo]) * t,
      x: poly.x[lo] + (poly.x[hi] - poly.x[lo]) * t,
      y: y0 + (y1 - y0) * t,
      idx: lo
    };
  };

  /* -------------------------- element state reset -------------------------- */
  const clearKissStates = () => {
    kissTimers.forEach((timer) => window.clearTimeout(timer));
    kissTimers.clear();
    document.querySelectorAll<HTMLElement>('[data-zz-kiss]').forEach((el) => {
      el.removeAttribute('data-zz-kiss');
    });
    for (let i = 0; i < surfaceCards.length; i++) {
      surfaceCards[i].kissActive = false;
    }
  };

  const kissHeading = (el: HTMLElement, duration: number) => {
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
    for (let i = 0; i < stationNodes.length; i++) {
      const n = stationNodes[i];
      if (n.hotTimer) window.clearTimeout(n.hotTimer);
      n.el.removeAttribute('data-zz-lit');
    }
    stationNodes = [];
  };

  const clearSkillPills = () => {
    for (let i = 0; i < skillPills.length; i++) {
      if (skillPills[i].lit) {
        skillPills[i].el.removeAttribute('data-zz-touch');
        skillPills[i].lit = false;
      }
    }
    skillPills = [];
  };

  const clearAchTickets = () => {
    for (let i = 0; i < achTickets.length; i++) {
      if (achTickets[i].timer) window.clearTimeout(achTickets[i].timer);
      achTickets[i].ticket.removeAttribute('data-zz-ticket');
    }
    achTickets = [];
  };

  const clearAssetTouches = () => {
    for (let i = 0; i < assets.length; i++) {
      const a = assets[i];
      if (a.touchTimer) window.clearTimeout(a.touchTimer);
      a.touchTimer = 0;
      a.state = 'idle';
    }
    assets = [];
    document.querySelectorAll<HTMLElement>('[data-zz-touch]').forEach((el) => {
      el.removeAttribute('data-zz-touch');
    });
  };

  const pushPulse = (
    now: number,
    x: number,
    y: number,
    startR: number,
    endR: number,
    dur: number,
    lineWidth: number,
    maxAlpha: number,
    amber: boolean
  ) => {
    if (isLowMode()) return;
    if (pulses.length > 18) pulses.shift();
    pulses.push({ x, y, start: now, dur, startR, endR, lineWidth, maxAlpha, amber });
  };

  const pushShimmer = (now: number, y: number, width: number) => {
    if (isLowMode() || poly.totalLength <= 0) return;
    const s = sampleAtY(y);
    const halfLen = clamp(width * 0.22, 18, 54);
    if (shimmers.length > 6) shimmers.shift();
    shimmers.push({ centerLen: s.len, halfLen, start: now, dur: 640 });
    pushPulse(now, s.x, s.y, 1.8, clamp(7 + width / 95, 7, 13), 560, 1.0, 0.55, true);
  };

  /* ------------------------- station rail builders ------------------------- */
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
    const secRect = getLayoutRect(section, shell, shellRect);

    if (isMobileRail) {
      const heading = section.querySelector<HTMLElement>('h2');
      const headY = heading
        ? getLayoutRect(heading, shell, shellRect).top - 4
        : secRect.top - 4;
      pts.push({ x: mobileRailX, y: headY, r: 10 });

      rows.forEach((row) => {
        const logoEl = row.querySelector<HTMLElement>('[data-zz-node="exp-logo"]');
        if (logoEl) {
          const lr = getLayoutRect(logoEl, shell, shellRect);
          nodes.push({
            el: logoEl,
            kind: 'exp-logo',
            x: mobileRailX,
            y: lr.top + lr.height * 0.5,
            railBead: true,
            compact: true
          });
        }
        const panel = row.querySelector<HTMLElement>('.exp-accordion');
        if (panel && panel.dataset.open === 'true') {
          const pr = getLayoutRect(panel, shell, shellRect);
          if (pr.height > 12) {
            panel.querySelectorAll<HTMLElement>('[data-zz-node="exp-bullet"]').forEach((b) => {
              const br = getLayoutRect(b, shell, shellRect);
              const by = br.top + br.height * 0.5;
              if (by <= pr.bottom - 3) {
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

      const exitY = Math.max(headY + 24, secRect.bottom - 6);
      pts.push({ x: mobileRailX, y: exitY, r: 16 });
      return { id: 'work', entryY: headY, exitY, pts, nodes };
    }

    const firstLogo = rows[0].querySelector<HTMLElement>('[data-zz-node="exp-logo"]');
    if (!firstLogo) return null;
    const firstLogoRect = getLayoutRect(firstLogo, shell, shellRect);
    const logoRailX = firstLogoRect.left + firstLogoRect.width * 0.5;
    const firstLogoY = firstLogoRect.top + firstLogoRect.height * 0.5;
    const heading = section.querySelector<HTMLElement>('h2');
    const headingY = heading
      ? getLayoutRect(heading, shell, shellRect).top + 14
      : firstLogoY - 40;
    const entryLeadY = Math.max(headingY + 12, firstLogoY - 28);

    pts.push({ x: entryRailX, y: headingY, r: 28 });
    if (firstLogoY - entryLeadY >= 14) {
      pts.push({ x: logoRailX, y: entryLeadY, r: 22 });
    }

    let lastY = entryLeadY;
    rows.forEach((row, idx) => {
      const logoEl = row.querySelector<HTMLElement>('[data-zz-node="exp-logo"]');
      if (!logoEl) return;
      const lr = getLayoutRect(logoEl, shell, shellRect);
      const lx = lr.left + lr.width * 0.5;
      const ly = lr.top + lr.height * 0.5;

      pts.push({ x: lx, y: ly, r: 14 });
      nodes.push({ el: logoEl, kind: 'exp-logo', x: lx, y: ly, railBead: false, compact: false });
      lastY = ly;

      const panel = row.querySelector<HTMLElement>('.exp-accordion');
      if (!panel || panel.dataset.open !== 'true') return;
      const pr = getLayoutRect(panel, shell, shellRect);
      if (pr.height <= 12) return;

      const visibleBullets = [...panel.querySelectorAll<HTMLElement>('[data-zz-node="exp-bullet"]')]
        .map((el) => {
          const br = getLayoutRect(el, shell, shellRect);
          return {
            el,
            x: br.left + br.width * 0.5,
            y: br.top + br.height * 0.5
          };
        })
        .filter((b) => b.y >= lr.bottom + 4 && b.y <= pr.bottom - 3);

      if (!visibleBullets.length) return;

      const bulletX = visibleBullets[0].x;
      const firstBY = visibleBullets[0].y;
      const lastBY = visibleBullets[visibleBullets.length - 1].y;
      const turnOutY = clamp(lr.bottom + 8, ly + 12, firstBY - 12);
      const railTopY = Math.max(turnOutY + 8, firstBY - 12);

      pts.push({ x: lx, y: turnOutY, r: 11 });
      pts.push({ x: bulletX, y: railTopY, r: 10 });

      visibleBullets.forEach((b) => {
        pts.push({ x: bulletX, y: b.y, r: 5 });
        nodes.push({ el: b.el, kind: 'exp-bullet', x: bulletX, y: b.y, railBead: false, compact: false });
      });

      const nextRowLogo = rows[idx + 1]?.querySelector<HTMLElement>('[data-zz-node="exp-logo"]');
      const nextBoundaryY = nextRowLogo
        ? getLayoutRect(nextRowLogo, shell, shellRect).top + 20 - 18
        : secRect.bottom + 8;
      const afterBlock = panel.querySelector<HTMLElement>('ul')?.nextElementSibling as HTMLElement | null;
      const afterTop = afterBlock ? getLayoutRect(afterBlock, shell, shellRect).top : lastBY + 28;
      const returnStartY = lastBY + 4;
      const returnEndY = Math.min(nextBoundaryY, Math.max(returnStartY + 12, Math.min(pr.bottom - 2, afterTop - 4)));

      if (returnEndY > returnStartY + 4) {
        pts.push({ x: bulletX, y: returnStartY, r: 9 });
        pts.push({ x: lx, y: returnEndY, r: 12 });
        lastY = returnEndY;
      } else {
        lastY = lastBY;
      }
    });

    const exitY = Math.max(lastY + 20, secRect.bottom - 4);
    pts.push({ x: logoRailX, y: Math.max(lastY + 6, exitY - 14), r: 16 });
    pts.push({ x: entryRailX, y: exitY, r: 28 });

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
    const secRect = getLayoutRect(section, shell, shellRect);
    const heading = section.querySelector<HTMLElement>('h2');
    const headingY = heading
      ? getLayoutRect(heading, shell, shellRect).top + 14
      : secRect.top + 18;

    if (isMobileRail) {
      const entryTopY = heading
        ? getLayoutRect(heading, shell, shellRect).top - 6
        : secRect.top - 6;
      pts.push({ x: mobileRailX, y: entryTopY, r: 10 });
      pts.push({ x: mobileRailX, y: headingY + 8, r: 10 });
      logoEls.forEach((el) => {
        const lr = getLayoutRect(el, shell, shellRect);
        nodes.push({
          el,
          kind,
          x: mobileRailX,
          y: lr.top + lr.height * 0.5,
          railBead: true,
          compact: true
        });
      });
      const exitY = Math.max(headingY + 24, secRect.bottom - 6);
      pts.push({ x: mobileRailX, y: exitY, r: 16 });
      return { id, entryY: entryTopY, exitY, pts, nodes };
    }

    const firstRect = getLayoutRect(logoEls[0], shell, shellRect);
    const railX = firstRect.left + firstRect.width * 0.5;
    const firstLogoY = firstRect.top + firstRect.height * 0.5;
    const entryLeadY = Math.max(headingY + 12, firstLogoY - 24);

    pts.push({ x: entryRailX, y: headingY, r: 26 });
    if (firstLogoY - entryLeadY >= 12) {
      pts.push({ x: railX, y: entryLeadY, r: 18 });
    }

    let lastY = entryLeadY;
    logoEls.forEach((el) => {
      const lr = getLayoutRect(el, shell, shellRect);
      const ly = lr.top + lr.height * 0.5;
      pts.push({ x: railX, y: ly, r: kind === 'edu-logo' ? 12 : 8 });
      nodes.push({ el, kind, x: railX, y: ly, railBead: false, compact: false });
      lastY = ly;
    });

    const tailDropY = Math.max(lastY + 24, secRect.bottom - 14);
    const exitY = Math.max(tailDropY + 16, secRect.bottom + 6);
    pts.push({ x: railX, y: tailDropY, r: 14 });
    pts.push({ x: entryRailX, y: exitY, r: 26 });

    return { id, entryY: headingY, exitY, pts, nodes };
  };

  /* ---------------------- projects card-aware weaving ---------------------- */
  const buildProjectsWaypoints = (
    section: HTMLElement,
    shellRect: DOMRect,
    cx: number,
    leftEdgeX: number,
    rightEdgeX: number,
    isTwoCol: boolean
  ): Point[] => {
    const cards = [
      ...section.querySelectorAll<HTMLElement>('[data-dynamic-card]:not([data-project-extra="true"])')
    ];
    if (!cards.length) return [];

    const rects = cards.map((c) => getLayoutRect(c, shell, shellRect));
    const pts: Point[] = [];
    const heading = section.querySelector<HTMLElement>('h2');
    const headY = heading
      ? getLayoutRect(heading, shell, shellRect).top + 14
      : rects[0].top - 22;

    if (isTwoCol && projectsWeaveMode === 'seam') {
      // Enter near the outer rim, slip cleanly down the center seam between 2-col cards,
      // then peel gracefully around the trailing full-width card rim!
      const entrySide = Math.random() < 0.5 ? rightEdgeX : leftEdgeX;
      pts.push({ x: entrySide, y: headY, r: 30 });

      const firstPair = rects.slice(0, Math.min(4, rects.length));
      const topPairY = firstPair[0].top + 18;
      const midPairY =
        firstPair.length >= 3
          ? (firstPair[0].bottom + firstPair[2].top) * 0.5
          : firstPair[0].top + firstPair[0].height * 0.55;
      const bottomPairY = firstPair[firstPair.length - 1].bottom - 16;

      pts.push({ x: cx, y: topPairY, r: 34 });
      if (midPairY > topPairY + 28) {
        pts.push({ x: cx + (entrySide > cx ? -8 : 8), y: midPairY, r: 26 });
      }
      if (bottomPairY > midPairY + 28) {
        pts.push({ x: cx, y: bottomPairY, r: 28 });
      }

      if (rects.length > 4) {
        const lastCard = rects[rects.length - 1];
        const peelX = entrySide > cx ? rightEdgeX : leftEdgeX;
        pts.push({ x: peelX, y: lastCard.top + lastCard.height * 0.45, r: 34 });
      }
    } else {
      // Rim-graze sweep: hug alternating outer edges of project rows closely so cards catch light
      let side: -1 | 1 = projectsWeaveMode === 'left' ? -1 : 1;
      pts.push({ x: side < 0 ? leftEdgeX : rightEdgeX, y: headY, r: 28 });

      const rowBottoms: number[] = [];
      let curBottom = -1;
      for (let i = 0; i < rects.length; i++) {
        if (rects[i].top > curBottom - 8) {
          rowBottoms.push(rects[i].top + rects[i].height * 0.52);
          curBottom = rects[i].bottom;
        } else {
          curBottom = Math.max(curBottom, rects[i].bottom);
        }
      }
      rowBottoms.forEach((ry) => {
        pts.push({ x: side < 0 ? leftEdgeX : rightEdgeX, y: ry, r: 36 });
        side = (-side) as -1 | 1;
      });
    }

    return pts;
  };

  /* --------------------------- geometry recompute -------------------------- */
  const recomputeGeometry = (suppressBurst = false) => {
    syncCanvasViewport();

    const prevY = poly.count > 0 ? startY + smoothProgress * (endY - startY) : 0;

    clearKissStates();
    clearStationNodes();
    clearSkillPills();
    clearAchTickets();
    clearAssetTouches();
    waypoints = [];

    const shellRect = shell.getBoundingClientRect();
    shellDocLeft = shellRect.left + window.scrollX;
    shellDocTop = shellRect.top + window.scrollY;
    const width = Math.max(1, Math.round(shell.offsetWidth));
    const docH = footerEl
      ? Math.max(1, Math.ceil(getLayoutRect(footerEl, shell, shellRect).bottom))
      : Math.max(1, shell.scrollHeight);

    cachedShellW = width;
    cachedDocH = docH;
    cachedMaxScroll = Math.max(1, document.documentElement.scrollHeight - viewH);

    const cx = width * 0.5;
    let contentLeft = cx - 336;
    let contentRight = cx + 336;
    if (mainContent) {
      const mr = getLayoutRect(mainContent, shell, shellRect);
      contentLeft = mr.left;
      contentRight = mr.right;
    }

    if (heroPortrait) {
      const pr = getLayoutRect(heroPortrait, shell, shellRect);
      if (startAnchor) {
        const ar = startAnchor.getBoundingClientRect();
        startX = ar.left + ar.width * 0.5 - shellRect.left;
      } else {
        const hr = heroPortrait.getBoundingClientRect();
        startX = hr.left + hr.width * 0.5 - shellRect.left;
      }
      startY = pr.bottom;
    } else {
      startX = cx;
      startY = width < 640 ? 140 : 210;
    }

    if (footerEl) {
      const fr = getLayoutRect(footerEl, shell, shellRect);
      endX = fr.left + fr.width * 0.5;
      endY = fr.top + fr.height * 0.3;
    } else {
      endX = cx;
      endY = docH - 160;
    }
    endY = Math.max(startY + 240, endY);

    const span = endY - startY;

    // Desktop/tablet: keep swings intentionally close to card rims so cards catch the passing light
    let useGutter = false;
    let gutterMin = 0;
    let gutterReach = 0;
    if (width >= 768 && mainContent) {
      const contentHalf = Math.max(cx - contentLeft, contentRight - cx);
      const gMin = contentHalf + 12;
      const gMax = cx - 18;
      if (gMax - gMin >= 14) {
        useGutter = true;
        gutterMin = gMin;
        // Keep the line hugging within ~18..86px of card rims rather than drifting far off-margin
        gutterReach = Math.min(gMax - gMin, 78);
      }
    }
    const mobileAmp = Math.max(40, cx - 14);
    const isMobileRail = width < 640;
    const mobileRailX = Math.max(10, Math.round(contentLeft - 11));
    const leftRimX = useGutter ? cx - (gutterMin + 8) : Math.max(14, contentLeft - 8);
    const rightRimX = useGutter ? cx + (gutterMin + 8) : Math.min(width - 14, contentRight + 8);

    const sideToX = (side: -1 | 1, reach: number) =>
      useGutter
        ? cx + side * (gutterMin + gutterReach * reach)
        : cx + side * mobileAmp * reach;

    const dropLen = clamp(span * dropFactor, 40, 102);
    const tailLen = clamp(span * tailFactor, 44, 102);
    const zigStart = startY + dropLen;
    const zigEnd = endY - tailLen;
    const zigSpan = Math.max(180, zigEnd - zigStart);

    // Compute section anchor ratios from transform-immune layout positions
    const anchorRatios: number[] = [];
    let prevRatio = 0.015;
    sectionAnchors.forEach((anchor) => {
      const heading = anchor.el.querySelector<HTMLElement>('h2');
      const rect = getLayoutRect(heading || anchor.el, shell, shellRect);
      const y = heading ? rect.top + Math.min(rect.height * 0.55, 24) : rect.top + 40;
      const ratio = clamp((y - zigStart) / zigSpan, prevRatio + 0.02, 0.985);
      anchorRatios.push(ratio);
      prevRatio = ratio;
    });

    const waypointAnchors: Array<{ el: HTMLElement; y: number }> = [];
    const collectedNodes: StationNodeSpec[] = [];
    const pts: Point[] = [
      { x: startX, y: startY },
      { x: startX, y: zigStart }
    ];

    if (sectionAnchors.length) {
      let pRatio = 0;
      let pY = zigStart;
      sectionAnchors.forEach((anchor, i) => {
        const ratio = anchorRatios[i];
        const yAnchor = zigStart + ratio * zigSpan;
        const id = anchor.el.id;
        const station = isStationId(id);

        if (anchor.fillerBefore && ratio - pRatio > 0.035) {
          const fy = pRatio + (ratio - pRatio) * (0.32 + anchor.fillerBefore.bias * 0.36);
          const fillerY = zigStart + clamp(fy, pRatio + 0.012, ratio - 0.012) * zigSpan;
          const minClear = station || id === 'projects' ? 48 : 16;
          if (fillerY - pY > 24 && yAnchor - fillerY > minClear) {
            pts.push({ x: sideToX(anchor.fillerBefore.side, anchor.fillerBefore.reach), y: fillerY });
            pY = fillerY;
          }
        }

        if (station) {
          const entryRailX = useGutter ? sideToX(-1, anchor.reach) : mobileRailX;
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
              if (p.y > pY + 2 && p.y < zigEnd - 8) {
                pts.push(p);
                pY = p.y;
              }
            });
            collectedNodes.push(...built.nodes);
            waypointAnchors.push({ el: anchor.el, y: yAnchor });
            pRatio = clamp((pY - zigStart) / zigSpan, ratio, 0.985);
            return;
          }
        }

        if (id === 'projects') {
          const projPts = buildProjectsWaypoints(
            anchor.el,
            shellRect,
            cx,
            leftRimX,
            rightRimX,
            width >= 640
          );
          if (projPts.length) {
            projPts.forEach((p) => {
              if (p.y > pY + 4 && p.y < zigEnd - 12) {
                pts.push(p);
                pY = p.y;
              }
            });
            waypointAnchors.push({ el: anchor.el, y: yAnchor });
            pRatio = clamp((pY - zigStart) / zigSpan, ratio, 0.985);
            return;
          }
        }

        if (id === 'skills') {
          // Gently sweep diagonally across the skill pill cloud so pills catch a 2D spatial wave
          const sRect = getLayoutRect(anchor.el, shell, shellRect);
          const enterX = anchor.side < 0 ? leftRimX : rightRimX;
          const exitX = anchor.side < 0 ? rightRimX : leftRimX;
          if (yAnchor > pY + 4 && yAnchor < zigEnd - 24) {
            pts.push({ x: enterX, y: yAnchor, r: 28 });
            pY = yAnchor;
          }
          const midY = sRect.top + sRect.height * 0.65;
          if (midY > pY + 18 && midY < zigEnd - 16) {
            pts.push({ x: exitX, y: midY, r: 30 });
            pY = midY;
          }
          waypointAnchors.push({ el: anchor.el, y: yAnchor });
          pRatio = clamp((pY - zigStart) / zigSpan, ratio, 0.985);
          return;
        }

        const x = sideToX(anchor.side, anchor.reach);
        pts.push({ x, y: yAnchor });
        waypointAnchors.push({ el: anchor.el, y: yAnchor });
        pRatio = ratio;
        pY = yAnchor;
      });

      if (tailFiller && 1 - pRatio > 0.035) {
        const fy = pRatio + (1 - pRatio) * 0.42;
        const tailY = zigStart + clamp(fy, pRatio + 0.012, 0.985) * zigSpan;
        if (tailY > pY + 22 && zigEnd - tailY > 20) {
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

    const cornerRadius = (width < 640 ? 32 : 70) * cornerRatio;
    poly = tessellateRoundedPath(pts, cornerRadius);

    // Collect interactive card surfaces (primary + expanded projects, GitHub Activity card, Contact card)
    const projectsExpanded =
      document.getElementById('projects-show-more')?.getAttribute('aria-expanded') === 'true';

    const cardEls = [
      ...document.querySelectorAll<HTMLElement>(
        '#projects [data-dynamic-card], [data-zz-surface]'
      )
    ];
    surfaceCards = [];
    for (let i = 0; i < cardEls.length; i++) {
      const el = cardEls[i];
      if (!projectsExpanded && el.dataset.projectExtra === 'true') continue;
      const r = getLayoutRect(el, shell, shellRect);
      if (r.width <= 0 || r.height <= 0) continue;
      if (r.bottom <= startY || r.top >= endY) continue;
      surfaceCards.push({
        el,
        left: r.left,
        top: r.top,
        right: r.right,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
        isProject: el.hasAttribute('data-dynamic-card'),
        kissActive: false
      });
    }

    // Collect 2D Skills pill centers
    const skillGrid = document.getElementById('skill-grid');
    if (skillGrid) {
      const gr = getLayoutRect(skillGrid, shell, shellRect);
      skillsSectionBounds = { top: gr.top - 120, bottom: gr.bottom + 120 };
      const pills = skillGrid.querySelectorAll<HTMLElement>('[data-skill-pill]');
      for (let i = 0; i < pills.length; i++) {
        const pr = getLayoutRect(pills[i], shell, shellRect);
        if (pr.width <= 0 || pr.height <= 0) continue;
        skillPills.push({
          el: pills[i],
          cx: pr.left + pr.width * 0.5,
          cy: pr.top + pr.height * 0.5,
          lit: false
        });
      }
    } else {
      skillsSectionBounds = null;
    }

    // Collect Achievement ticket-stubs for subtle passing brush
    document.querySelectorAll<HTMLElement>('#achievements [data-ach-id]').forEach((row) => {
      const ticket = row.querySelector<HTMLElement>('.ticket-stub');
      if (!ticket) return;
      const rr = getLayoutRect(row, shell, shellRect);
      achTickets.push({
        row,
        ticket,
        y: rr.top + rr.height * 0.38,
        passed: suppressBurst && prevY >= rr.top + rr.height * 0.38,
        timer: 0
      });
    });

    // Collect subtle touch assets
    const seenAssets = new Set<HTMLElement>();
    const rawAssets = document.querySelectorAll<HTMLElement>(TOUCH_ASSET_SELECTOR);
    const collectedAssets: TrailAsset[] = [];
    for (let i = 0; i < rawAssets.length; i++) {
      const el = rawAssets[i];
      if (seenAssets.has(el)) continue;
      seenAssets.add(el);
      if (!projectsExpanded && el.closest('[data-project-extra="true"]')) continue;
      const r = getLayoutRect(el, shell, shellRect);
      if (r.width <= 0 || r.height <= 0) continue;
      const ay = r.top + r.height * 0.5;
      if (ay <= startY + 20 || ay >= endY - 12) continue;
      collectedAssets.push({
        el,
        x: r.left + r.width * 0.5,
        y: ay,
        width: r.width,
        state: suppressBurst && prevY >= ay ? 'passed' : 'idle',
        touchTimer: 0
      });
    }
    collectedAssets.sort((a, b) => a.y - b.y);
    assets = collectedAssets;

    // Build section waypoints & station nodes
    waypoints = waypointAnchors.map(({ el, y }) => {
      const s = sampleAtY(y);
      return {
        x: s.x,
        y,
        el,
        passed: suppressBurst && prevY >= y,
        hotUntil: 0
      };
    });

    stationNodes = collectedNodes.map((spec) => {
      const alreadyPassed = suppressBurst && prevY >= spec.y;
      if (alreadyPassed) spec.el.setAttribute('data-zz-lit', 'passed');
      return {
        el: spec.el,
        kind: spec.kind,
        x: spec.x,
        y: spec.y,
        railBead: spec.railBead,
        compact: spec.compact,
        state: alreadyPassed ? 'passed' : 'idle',
        hotTimer: 0
      };
    });

    targetProgress = readProgress();
    smoothProgress = targetProgress;
    prevDotY = startY + smoothProgress * (endY - startY);
    renderFrame(performance.now(), suppressBurst);
  };

  /* -------------------- subtle DOM element interactions -------------------- */
  const updateSurfaceCards = (
    dotX: number,
    dotY: number,
    tethers: Array<{ x1: number; y1: number; x2: number; y2: number; alpha: number }>,
    rimGlows: CardRimGlow[]
  ) => {
    const low = isLowMode();
    for (let i = 0; i < surfaceCards.length; i++) {
      const c = surfaceCards[i];
      const inVertBand = dotY >= c.top - 105 && dotY <= c.bottom + 105;

      if (!inVertBand) {
        if (c.kissActive) {
          c.kissActive = false;
          c.el.removeAttribute('data-zz-kiss');
        }
        continue;
      }

      const kiss = dotY >= c.top - 4 && dotY <= c.bottom + 4;
      if (kiss !== c.kissActive) {
        c.kissActive = kiss;
        if (kiss) c.el.setAttribute('data-zz-kiss', 'true');
        else c.el.removeAttribute('data-zz-kiss');
      }

      if (low) continue;

      const clampedX = clamp(dotX, c.left, c.right);
      const clampedY = clamp(dotY, c.top, c.bottom);
      const dist = Math.hypot(dotX - clampedX, dotY - clampedY);
      const prox = smoothstep(135, 0, dist);

      if (prox > 0.03) {
        // Draw directional passing-light rim right on the GPU canvas (zero DOM mask repaint!)
        rimGlows.push({
          left: c.left,
          top: c.top,
          width: c.width,
          height: c.height,
          gx: dotX,
          gy: dotY,
          prox
        });

        // Subtle capillary hairline tether when dot glides closely alongside card rim
        if (dist > 3 && dist < 84 && tethers.length < 3) {
          const edgeAlpha = smoothstep(84, 10, dist) * 0.36;
          if (edgeAlpha > 0.03) {
            tethers.push({ x1: dotX, y1: dotY, x2: clampedX, y2: clampedY, alpha: edgeAlpha });
          }
        }
      }
    }
  };

  const updateSkillRipple = (dotX: number, dotY: number) => {
    if (!skillPills.length || !skillsSectionBounds || isLowMode()) return;

    if (dotY < skillsSectionBounds.top || dotY > skillsSectionBounds.bottom) {
      for (let i = 0; i < skillPills.length; i++) {
        if (skillPills[i].lit) {
          skillPills[i].lit = false;
          skillPills[i].el.removeAttribute('data-zz-touch');
        }
      }
      return;
    }

    // Find up to 3 closest pills within 98px 2D radius
    const maxDistSq = 98 * 98;
    let best1 = -1, d1 = maxDistSq;
    let best2 = -1, d2 = maxDistSq;
    let best3 = -1, d3 = maxDistSq;

    for (let i = 0; i < skillPills.length; i++) {
      const p = skillPills[i];
      const dx = p.cx - dotX;
      const dy = p.cy - dotY;
      const dSq = dx * dx + dy * dy;
      if (dSq >= maxDistSq) continue;
      if (dSq < d1) {
        best3 = best2; d3 = d2;
        best2 = best1; d2 = d1;
        best1 = i; d1 = dSq;
      } else if (dSq < d2) {
        best3 = best2; d3 = d2;
        best2 = i; d2 = dSq;
      } else if (dSq < d3) {
        best3 = i; d3 = dSq;
      }
    }

    for (let i = 0; i < skillPills.length; i++) {
      const shouldLit = i === best1 || i === best2 || i === best3;
      if (shouldLit !== skillPills[i].lit) {
        skillPills[i].lit = shouldLit;
        if (shouldLit) skillPills[i].el.setAttribute('data-zz-touch', 'true');
        else skillPills[i].el.removeAttribute('data-zz-touch');
      }
    }
  };

  const updateAchTickets = (dotY: number, suppressBurst: boolean) => {
    if (!achTickets.length || isLowMode()) return;
    for (let i = 0; i < achTickets.length; i++) {
      const t = achTickets[i];
      if (dotY < t.y - 36) {
        t.passed = false;
        continue;
      }
      if (!t.passed && dotY >= t.y) {
        t.passed = true;
        if (!suppressBurst && dotY - t.y <= 150) {
          t.ticket.setAttribute('data-zz-ticket', 'true');
          if (t.timer) window.clearTimeout(t.timer);
          t.timer = window.setTimeout(() => {
            t.ticket.removeAttribute('data-zz-ticket');
            t.timer = 0;
          }, 720);
        }
      }
    }
  };

  const updateStationNodes = (dotY: number, now: number, suppressBurst: boolean) => {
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
        continue;
      }

      const behind = -ahead;
      if (n.state === 'idle') {
        const shouldBurst = !suppressBurst && behind <= 180;
        if (shouldBurst) {
          n.state = 'hot';
          n.el.setAttribute('data-zz-lit', 'hot');
          const baseR = n.compact
            ? 3
            : n.kind === 'exp-logo' || n.kind === 'edu-logo'
              ? 5.5
              : n.kind === 'ach-logo'
                ? 4.8
                : 3.6;
          const endR = baseR * (n.compact ? 1.85 : n.kind === 'exp-bullet' ? 2.4 : 2.8);
          pushPulse(now, n.x, n.y, baseR * 0.4, endR, 620, n.compact ? 1.0 : 1.15, n.compact ? 0.6 : 0.78, true);

          if (n.hotTimer) window.clearTimeout(n.hotTimer);
          n.hotTimer = window.setTimeout(() => {
            if (n.state === 'hot') {
              n.state = 'passed';
              n.el.setAttribute('data-zz-lit', 'passed');
            }
            n.hotTimer = 0;
          }, 680);
        } else {
          n.state = 'passed';
          n.el.setAttribute('data-zz-lit', 'passed');
        }
      }
    }
  };

  const updateWaypoints = (dotY: number, now: number, suppressBurst: boolean) => {
    for (let i = 0; i < waypoints.length; i++) {
      const w = waypoints[i];
      const ahead = w.y - dotY;
      if (ahead > 0) {
        if (w.passed) {
          w.passed = false;
          w.hotUntil = 0;
        }
        continue;
      }

      if (w.passed) continue;
      w.passed = true;
      const behind = -ahead;
      if (suppressBurst || behind > 180) continue;

      w.hotUntil = now + 760;
      kissHeading(w.el, 950);
      pushPulse(now, w.x, w.y, 1.8, 13.5, 780, 1.15, 0.82, true);
    }
  };

  const updateAssetTouches = (dotY: number, now: number, suppressBurst: boolean) => {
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
        if (!suppressBurst && dotY - a.y <= 140) {
          if (a.touchTimer) window.clearTimeout(a.touchTimer);
          a.el.setAttribute('data-zz-touch', 'true');
          a.touchTimer = window.setTimeout(() => {
            a.el.removeAttribute('data-zz-touch');
            a.touchTimer = 0;
          }, 680);
          if (!primary || a.width > primary.width) primary = a;
        }
      }
    }
    if (primary) pushShimmer(now, primary.y, primary.width);
  };

  /* --------------------------- viewport canvas draw ------------------------ */
  const strokePolylineSlice = (
    startLen: number,
    endLen: number,
    scrollX: number,
    scrollY: number,
    minVisY: number,
    maxVisY: number
  ): boolean => {
    const n = poly.count;
    if (n < 2 || endLen <= startLen) return false;

    // Binary search first vertex where poly.len >= startLen
    let lo = 0;
    let hi = n - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (poly.len[mid] < startLen) lo = mid;
      else hi = mid;
    }

    let started = false;
    ctx.beginPath();

    for (let i = lo; i < n - 1; i++) {
      const l0 = poly.len[i];
      const l1 = poly.len[i + 1];
      if (l0 >= endLen) break;
      if (l1 <= startLen) continue;

      const y0 = poly.y[i];
      const y1 = poly.y[i + 1];
      if (y1 < minVisY) continue;
      if (y0 > maxVisY) break;

      const segLen = l1 - l0;
      let ax = poly.x[i];
      let ay = y0;
      if (startLen > l0 && segLen > 0.0001) {
        const t = (startLen - l0) / segLen;
        ax += (poly.x[i + 1] - ax) * t;
        ay += (y1 - ay) * t;
      }

      let bx = poly.x[i + 1];
      let by = y1;
      if (endLen < l1 && segLen > 0.0001) {
        const t = (endLen - l0) / segLen;
        bx = poly.x[i] + (bx - poly.x[i]) * t;
        by = y0 + (by - y0) * t;
      }

      const sax = shellDocLeft + ax - scrollX;
      const say = shellDocTop + ay - scrollY;
      const sbx = shellDocLeft + bx - scrollX;
      const sby = shellDocTop + by - scrollY;

      if (!started) {
        ctx.moveTo(sax, say);
        started = true;
      }
      ctx.lineTo(sbx, sby);
    }

    return started;
  };

  const renderFrame = (now: number, suppressBurst = false): boolean => {
    const scrollX = window.scrollX;
    const scrollY = window.scrollY;
    const isNarrow = viewW < 768;

    ctx.setTransform(canvasDpr, 0, 0, canvasDpr, 0, 0);
    ctx.clearRect(0, 0, viewW, viewH);

    if (poly.count < 2 || poly.totalLength <= 0) return false;

    const detached = scrollY > 3 || smoothProgress > 0.0008;
    if (startAnchor && detached !== lastDetached) {
      lastDetached = detached;
      startAnchor.dataset.detached = String(detached);
    }
    if (detached !== lastDotVisible) {
      lastDotVisible = detached;
      canvas.dataset.dotVisible = String(detached);
    }

    const targetY = startY + smoothProgress * (endY - startY);
    const sample =
      smoothProgress <= 0.0005
        ? { len: 0, x: startX, y: startY, idx: 0 }
        : smoothProgress >= 0.9995
          ? { len: poly.totalLength, x: endX, y: endY, idx: poly.count - 1 }
          : sampleAtY(targetY);

    // Update subtle DOM element interactivity
    const tethers: Array<{ x1: number; y1: number; x2: number; y2: number; alpha: number }> = [];
    const rimGlows: CardRimGlow[] = [];
    updateWaypoints(sample.y, now, suppressBurst);
    updateStationNodes(sample.y, now, suppressBurst);
    updateAssetTouches(sample.y, now, suppressBurst);
    updateSurfaceCards(sample.x, sample.y, tethers, rimGlows);
    updateSkillRipple(sample.x, sample.y);
    updateAchTickets(sample.y, suppressBurst);

    // Footer Topography handoff events
    const docked = smoothProgress >= 0.975;
    if (docked !== lastDocked) {
      lastDocked = docked;
      window.dispatchEvent(new CustomEvent('portfolio:terrain-dock', { detail: { docked } }));
    }
    if (smoothProgress >= 0.985 && pulseArmed) {
      pulseArmed = false;
      dockRippleStart = now;
      window.dispatchEvent(new CustomEvent('portfolio:terrain-pulse'));
    } else if (smoothProgress < 0.89) {
      pulseArmed = true;
    }

    const baseOpacity = isNarrow ? 0.56 : 0.92;
    const minVisY = scrollY - shellDocTop - 90;
    const maxVisY = scrollY - shellDocTop + viewH + 90;

    ctx.save();
    ctx.globalAlpha = baseOpacity;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 1. Draw viewport-culled 4-layer luminous trail (builds path once, strokes 4 layers!)
    if (sample.len > 0.5 && strokePolylineSlice(0, sample.len, scrollX, scrollY, minVisY, maxVisY)) {
      ctx.strokeStyle = isNarrow ? 'rgba(255, 248, 238, 0.07)' : 'rgba(255, 248, 238, 0.085)';
      ctx.lineWidth = isNarrow ? 6.2 : 8.5;
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 248, 235, 0.2)';
      ctx.lineWidth = 3.8;
      ctx.stroke();

      ctx.strokeStyle = '#f5f5f5';
      ctx.lineWidth = isNarrow ? 1.4 : 1.3;
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 0.58;
      ctx.stroke();

      // Velocity-aware warm luminous comet head near the active dot
      if (detached && !isLowMode()) {
        const cometLen = clamp(24 + smoothSpeed * 0.045, 24, 96);
        const cometStart = Math.max(0, sample.len - cometLen);
        if (strokePolylineSlice(cometStart, sample.len, scrollX, scrollY, minVisY, maxVisY)) {
          ctx.strokeStyle = 'rgba(255, 236, 194, 0.42)';
          ctx.lineWidth = 2.4;
          ctx.stroke();
        }
      }
    }

    // 2. Active touch shimmer slices along the trail
    let hasActiveFX = false;
    for (let i = shimmers.length - 1; i >= 0; i--) {
      const sh = shimmers[i];
      const elapsed = now - sh.start;
      if (elapsed >= sh.dur) {
        shimmers.splice(i, 1);
        continue;
      }
      hasActiveFX = true;
      const t = clamp(elapsed / sh.dur, 0, 1);
      const alpha = t < 0.22 ? t / 0.22 : 1 - (t - 0.22) / 0.78;
      const s0 = Math.max(0, sh.centerLen - sh.halfLen);
      const s1 = Math.min(sample.len, sh.centerLen + sh.halfLen);
      if (s1 > s0 && strokePolylineSlice(s0, s1, scrollX, scrollY, minVisY, maxVisY)) {
        ctx.strokeStyle = `rgba(255, 243, 218, ${(alpha * 0.85).toFixed(3)})`;
        ctx.lineWidth = 2.1;
        ctx.stroke();
      }
    }

    // 2.5 Directional passing-light rim glow along nearby card perimeters (100% canvas, zero DOM repaint!)
    if (detached && rimGlows.length > 0) {
      for (let i = 0; i < rimGlows.length; i++) {
        const rg = rimGlows[i];
        const rx = shellDocLeft + rg.left - scrollX - 0.75;
        const ry = shellDocTop + rg.top - scrollY - 0.75;
        const rw = rg.width + 1.5;
        const rh = rg.height + 1.5;
        const gx = shellDocLeft + rg.gx - scrollX;
        const gy = shellDocTop + rg.gy - scrollY;
        const rad = 210;
        const grad = ctx.createRadialGradient(gx, gy, 0, gx, gy, rad);
        grad.addColorStop(0, `rgba(245, 185, 66, ${(rg.prox * 0.62).toFixed(3)})`);
        grad.addColorStop(0.45, `rgba(255, 244, 218, ${(rg.prox * 0.2).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(245, 185, 66, 0)');

        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(rx, ry, rw, rh, 12.75);
        } else {
          ctx.rect(rx, ry, rw, rh);
        }
        ctx.strokeStyle = grad;
        ctx.lineWidth = 4.2;
        ctx.stroke();

        ctx.lineWidth = 1.35;
        ctx.stroke();
      }
    }

    // 3. Subtle hairline capillary tethers + contact glints to nearby card rims
    if (detached && tethers.length > 0) {
      for (let i = 0; i < tethers.length; i++) {
        const th = tethers[i];
        const sx1 = shellDocLeft + th.x1 - scrollX;
        const sy1 = shellDocTop + th.y1 - scrollY;
        const sx2 = shellDocLeft + th.x2 - scrollX;
        const sy2 = shellDocTop + th.y2 - scrollY;
        const grad = ctx.createLinearGradient(sx1, sy1, sx2, sy2);
        grad.addColorStop(0, `rgba(255, 248, 232, ${(th.alpha * 0.45).toFixed(3)})`);
        grad.addColorStop(1, `rgba(245, 185, 66, ${(th.alpha * 1.15).toFixed(3)})`);
        ctx.strokeStyle = grad;
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(sx1, sy1);
        ctx.lineTo(sx2, sy2);
        ctx.stroke();

        // Crisp rim contact glint right on the card edge
        ctx.fillStyle = `rgba(245, 198, 102, ${(th.alpha * 1.7).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx2, sy2, 1.8, 0, TWO_PI);
        ctx.fill();
      }
    }

    // 4. Section waypoint beads (viewport-culled)
    for (let i = 0; i < waypoints.length; i++) {
      const w = waypoints[i];
      if (w.y < minVisY || w.y > maxVisY) continue;
      const ahead = w.y - sample.y;
      let op = 0;
      if (ahead > 0) {
        const lead = 1 - clamp(ahead / 110, 0, 1);
        op = lead * 0.38;
      } else {
        op = -ahead > 420 ? 0.42 : 0.9;
      }
      if (op <= 0.01) continue;
      const isHot = now < w.hotUntil;
      if (isHot) hasActiveFX = true;
      ctx.fillStyle = isHot
        ? `rgba(245, 185, 66, ${op.toFixed(3)})`
        : `rgba(255, 255, 255, ${op.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(shellDocLeft + w.x - scrollX, shellDocTop + w.y - scrollY, 1.9, 0, TWO_PI);
      ctx.fill();
    }

    // 5. Mobile station rail beads (viewport-culled)
    for (let i = 0; i < stationNodes.length; i++) {
      const n = stationNodes[i];
      if (!n.railBead || n.y < minVisY || n.y > maxVisY) continue;
      const ahead = n.y - sample.y;
      let op = 0.26;
      if (ahead > 0) {
        op = 0.24 + (1 - clamp(ahead / 80, 0, 1)) * 0.34;
      } else if (n.state === 'hot') {
        op = 0.95;
      } else {
        op = -ahead > 360 ? 0.42 : 0.62;
      }
      ctx.fillStyle =
        n.state === 'hot'
          ? `rgba(245, 185, 66, ${op.toFixed(3)})`
          : `rgba(255, 255, 255, ${op.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(
        shellDocLeft + n.x - scrollX,
        shellDocTop + n.y - scrollY,
        n.kind === 'exp-bullet' ? 1.35 : 1.7,
        0,
        TWO_PI
      );
      ctx.fill();
    }

    // 6. Expanding waypoint / station / touch pulse rings
    for (let i = pulses.length - 1; i >= 0; i--) {
      const p = pulses[i];
      const elapsed = now - p.start;
      if (elapsed >= p.dur) {
        pulses.splice(i, 1);
        continue;
      }
      hasActiveFX = true;
      if (p.y < minVisY || p.y > maxVisY) continue;
      const t = clamp(elapsed / p.dur, 0, 1);
      const ease = 1 - Math.pow(1 - t, 3);
      const r = Math.max(0.2, p.startR + (p.endR - p.startR) * ease);
      const alpha = (1 - t) * p.maxAlpha;
      ctx.strokeStyle = p.amber
        ? `rgba(245, 185, 66, ${alpha.toFixed(3)})`
        : `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
      ctx.lineWidth = p.lineWidth;
      ctx.beginPath();
      ctx.arc(shellDocLeft + p.x - scrollX, shellDocTop + p.y - scrollY, r, 0, TWO_PI);
      ctx.stroke();
    }

    // 7. Footer docking concentric arrival ripples
    if (dockRippleStart >= 0) {
      const elapsed = (now - dockRippleStart) / 1000;
      if (elapsed < 1.15) {
        hasActiveFX = true;
        const sx = shellDocLeft + endX - scrollX;
        const sy = shellDocTop + endY - scrollY;
        const t1 = clamp(elapsed / 0.9, 0, 1);
        const e1 = 1 - Math.pow(1 - t1, 3);
        ctx.strokeStyle = `rgba(255, 255, 255, ${((1 - t1) * 0.72).toFixed(3)})`;
        ctx.lineWidth = 1.3 * (1 - t1 * 0.5);
        ctx.beginPath();
        ctx.arc(sx, sy, 3 + e1 * 38, 0, TWO_PI);
        ctx.stroke();

        const t2 = clamp((elapsed - 0.14) / 0.9, 0, 1);
        if (t2 > 0) {
          const e2 = 1 - Math.pow(1 - t2, 3);
          ctx.strokeStyle = `rgba(255, 255, 255, ${((1 - t2) * 0.42).toFixed(3)})`;
          ctx.lineWidth = 0.9 * (1 - t2 * 0.4);
          ctx.beginPath();
          ctx.arc(sx, sy, 3 + e2 * 56, 0, TWO_PI);
          ctx.stroke();
        }
      } else {
        dockRippleStart = -1;
      }
    }

    // 8. Leading luminous dot (pre-rendered aura sprite, zero gradient allocation)
    if (detached) {
      const sx = shellDocLeft + sample.x - scrollX;
      const sy = shellDocTop + sample.y - scrollY;
      if (sy >= -36 && sy <= viewH + 36) {
        const spriteCss = dotSprite.width / canvasDpr;
        ctx.drawImage(dotSprite, sx - spriteCss * 0.5, sy - spriteCss * 0.5, spriteCss, spriteCss);
      }
    }

    ctx.restore();
    return hasActiveFX;
  };

  /* -------------------- self-stopping smooth rAF driver -------------------- */
  const tick = (now: number) => {
    rafId = 0;
    const dt = lastFrameTs ? Math.min(0.05, (now - lastFrameTs) / 1000) : 0.016;
    lastFrameTs = now;

    targetProgress = readProgress();
    const diff = targetProgress - smoothProgress;
    const span = Math.max(1, endY - startY);
    const diffPx = Math.abs(diff) * span;

    // Large anchor jumps snap fast; normal wheel/trackpad scroll gets silky micro-damping
    if (diffPx > viewH * 1.45 || diffPx < 0.35 || isLowMode()) {
      smoothProgress = targetProgress;
    } else {
      const k = 1 - Math.exp(-32 * dt);
      smoothProgress += diff * k;
    }

    const curY = startY + smoothProgress * span;
    const instSpeed = dt > 0.001 ? Math.abs(curY - prevDotY) / dt : 0;
    smoothSpeed += (instSpeed - smoothSpeed) * (1 - Math.exp(-14 * dt));
    prevDotY = curY;

    // Arm fresh randomized route whenever user returns cleanly to the top
    if (targetProgress <= 0.0008 && smoothProgress <= 0.0012 && justReturnedToTop === false && routeArmed) {
      justReturnedToTop = true;
      if (routeRefreshTimer) window.clearTimeout(routeRefreshTimer);
      routeRefreshTimer = window.setTimeout(() => {
        routeRefreshTimer = 0;
        if (!routeArmed || readProgress() > 0.0008) return;
        routeArmed = false;
        justReturnedToTop = false;
        buildRoute();
        recomputeGeometry(true);
      }, 140);
    } else if (targetProgress > 0.004) {
      routeArmed = true;
      if (justReturnedToTop) {
        justReturnedToTop = false;
        if (routeRefreshTimer) {
          window.clearTimeout(routeRefreshTimer);
          routeRefreshTimer = 0;
        }
      }
    }

    const hasActiveFX = renderFrame(now, false);
    const stillMoving = Math.abs(targetProgress - smoothProgress) * span >= 0.35 || smoothSpeed > 8;

    if (stillMoving || hasActiveFX) {
      rafId = requestAnimationFrame(tick);
    } else {
      smoothSpeed = 0;
      lastFrameTs = 0;
    }
  };

  const wake = () => {
    if (!rafId) {
      lastFrameTs = 0;
      rafId = requestAnimationFrame(tick);
    }
  };

  /* --------------------------- layout & lifecycle -------------------------- */
  const scheduleRecompute = (suppressBurst = false) => {
    if (resizeRaf) cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = 0;
      recomputeGeometry(suppressBurst);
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

    if (coarse || perf.isConstrained || (perf.lowCores && perf.lowMemory)) {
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

  const onLayoutToggle = () => {
    if (extraSettleTimer) window.clearTimeout(extraSettleTimer);
    scheduleRecompute(true);
    extraSettleTimer = window.setTimeout(() => {
      extraSettleTimer = 0;
      scheduleRecompute(true);
    }, 540);
  };

  // Only recompute on real structural width/height shifts (>= 2px), ignoring subpixel noise
  const ro = new ResizeObserver(() => {
    if (expAnimating) return;
    const w = Math.round(shell.offsetWidth);
    const sRect = shell.getBoundingClientRect();
    const h = footerEl
      ? Math.ceil(getLayoutRect(footerEl, shell, sRect).bottom)
      : Math.round(shell.scrollHeight);
    if (Math.abs(w - cachedShellW) < 2 && Math.abs(h - cachedDocH) < 2) return;
    scheduleRecompute(true);
  });
  ro.observe(shell);
  if (mainContent) ro.observe(mainContent);
  if (footerEl) ro.observe(footerEl);

  window.addEventListener(
    'resize',
    () => {
      syncCanvasViewport();
      scheduleRecompute(true);
    },
    { passive: true, signal }
  );
  window.addEventListener('scroll', wake, { passive: true, signal });
  window.addEventListener('load', () => scheduleRecompute(true), { once: true, signal });
  window.addEventListener('portfolio:exp-toggle', onExpToggle, { signal });
  window.addEventListener('portfolio:projects-toggle', onLayoutToggle, { signal });
  window.addEventListener('portfolio:contact-toggle', onLayoutToggle, { signal });

  document.getElementById('work')?.addEventListener(
    'transitionend',
    (e) => {
      if (
        (e.target as HTMLElement | null)?.classList.contains('exp-accordion') &&
        e.propertyName === 'grid-template-rows'
      ) {
        stopExpTracking(true);
      }
    },
    { signal }
  );

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready
      .then(() => {
        if (!signal.aborted) scheduleRecompute(true);
      })
      .catch(() => {});
  }

  window.addEventListener(
    'pagehide',
    (e) => {
      if (e.persisted) return;
      if (rafId) cancelAnimationFrame(rafId);
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      if (expAnimRaf) cancelAnimationFrame(expAnimRaf);
      if (expSettleTimer) window.clearTimeout(expSettleTimer);
      if (extraSettleTimer) window.clearTimeout(extraSettleTimer);
      if (routeRefreshTimer) window.clearTimeout(routeRefreshTimer);
      clearKissStates();
      clearStationNodes();
      clearSkillPills();
      clearAchTickets();
      clearAssetTouches();
      pulses = [];
      shimmers = [];
      rafId = 0;
      resizeRaf = 0;
      expAnimRaf = 0;
      ro.disconnect();
      ac.abort();
    },
    { once: true }
  );

  buildRoute();
  recomputeGeometry(true);
}
