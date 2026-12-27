/**
 * Scroll-Triggered Reveals & Continuous Scroll-Scrubbed Depth Motion
 * - Keeps #hero immediate on load; defers below-the-fold sections until scroll entry
 * - Caches layout boxes via offsetParent (zero getBoundingClientRect / scrollHeight layout thrash during scroll!)
 * - Single rAF-coalesced passive scroll listener, dirty-checked style writes, zero idle CPU
 * - Respects prefers-reduced-motion: reduce and getPerfProfile() (html[data-perf="low"])
 */

import { getPerfProfile } from './perf';

interface RevealTarget {
  el: HTMLElement;
  group: string;
  onReveal?: () => void;
}

interface BoxMetric {
  top: number;
  height: number;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

const STAGGER_STEP_MS: Record<string, number> = {
  heading: 0,
  exp: 85,
  project: 80,
  ach: 90,
  edu: 85,
  gh: 0,
  skills: 0,
  contact: 0
};

/** Transform-immune document Y & height via offsetParent accumulation. */
function measureDocBox(el: HTMLElement): BoxMetric {
  let top = 0;
  let cur: HTMLElement | null = el;
  let guard = 0;
  while (cur && guard < 24) {
    top += cur.offsetTop;
    cur = cur.offsetParent as HTMLElement | null;
    guard++;
  }
  return { top, height: el.offsetHeight };
}

export function initScrollAnimations(): void {
  const root = document.documentElement;
  root.dataset.scrollFxReady = 'true';

  const perf = getPerfProfile();
  const isLowPerf = root.dataset.perf === 'low' || perf.isConstrained;
  const disableMotion = perf.reducedMotion || perf.isConstrained;

  const headings = [...document.querySelectorAll<HTMLElement>('#main-content > section:not(#hero) h2')];
  const expRows = [...document.querySelectorAll<HTMLElement>('#work [data-exp-id]')];
  const projectCards = [
    ...document.querySelectorAll<HTMLElement>('#projects [data-dynamic-card]:not([data-project-extra="true"])')
  ];
  const achCards = [...document.querySelectorAll<HTMLElement>('#achievements [data-ach-id]')];
  const ghSection = document.getElementById('github-activity');
  const ghCard = ghSection?.querySelector<HTMLElement>(':scope > div') ?? null;
  const skillGrid = document.getElementById('skill-grid');
  const eduRows = [...document.querySelectorAll<HTMLElement>('#education > div > div')];
  const eduLangLine = document.querySelector<HTMLElement>('#education > div > p');
  const contactSection = document.getElementById('contact');
  const contactCard = contactSection?.querySelector<HTMLElement>(':scope > div') ?? null;

  if (ghSection) {
    const bars = ghSection.querySelectorAll<HTMLElement>(
      '[data-gh-weekday-bar], [aria-label*="Weekday"] > div > span > span, [data-gh-rhythm-bar]'
    );
    bars.forEach((bar, i) => {
      bar.style.setProperty('--bar-idx', String(i));
    });
  }

  if (skillGrid) {
    const pills = skillGrid.querySelectorAll<HTMLElement>('.skill-pill');
    pills.forEach((pill, i) => {
      pill.style.setProperty('--fx-delay', `${Math.min(480, i * 18)}ms`);
    });
  }

  const revealAllImmediately = (): void => {
    const all: Array<HTMLElement | null> = [
      ...headings,
      ...expRows,
      ...projectCards,
      ...achCards,
      ghCard,
      skillGrid,
      ...eduRows,
      eduLangLine,
      contactCard
    ];
    all.forEach((el) => {
      if (el) el.dataset.fxRevealed = 'true';
    });
    if (ghSection) ghSection.dataset.fxGhRevealed = 'true';
  };

  if (disableMotion) {
    root.classList.remove('has-scroll-fx');
    revealAllImmediately();
    return;
  }

  const ac = new AbortController();
  const { signal } = ac;

  const targets: RevealTarget[] = [];
  const targetByEl = new Map<HTMLElement, RevealTarget>();
  const pendingSet = new Set<HTMLElement>();

  const registerTarget = (el: HTMLElement | null, group: string, onReveal?: () => void) => {
    if (!el || targetByEl.has(el)) return;
    const t: RevealTarget = { el, group, onReveal };
    targets.push(t);
    targetByEl.set(el, t);
    pendingSet.add(el);
  };

  headings.forEach((h) => registerTarget(h, 'heading'));
  expRows.forEach((row) => registerTarget(row, 'exp'));
  projectCards.forEach((card) => registerTarget(card, 'project'));
  achCards.forEach((ach) => registerTarget(ach, 'ach'));
  registerTarget(ghCard, 'gh', () => {
    if (ghSection) ghSection.dataset.fxGhRevealed = 'true';
  });
  registerTarget(skillGrid, 'skills', () => {
    if (skillGrid) skillGrid.dataset.fxRevealed = 'true';
  });
  eduRows.forEach((row) => registerTarget(row, 'edu'));
  registerTarget(eduLangLine, 'edu');
  registerTarget(contactCard, 'contact', () => {
    const contactHeading = contactSection?.querySelector<HTMLElement>('h2');
    if (contactHeading) contactHeading.dataset.fxRevealed = 'true';
  });

  let io: IntersectionObserver | null = null;

  const commitRevealBatch = (entries: Array<{ el: HTMLElement; bottom: number }>, immediateNoStagger = false) => {
    if (!entries.length) return;
    const groupCounts: Record<string, number> = {};

    for (let i = 0; i < entries.length; i++) {
      const { el, bottom } = entries[i];
      if (!pendingSet.has(el)) continue;
      pendingSet.delete(el);
      io?.unobserve(el);

      const meta = targetByEl.get(el);
      const group = meta?.group || 'heading';
      const isAboveViewport = bottom <= 24;

      if (immediateNoStagger || isAboveViewport || isLowPerf) {
        el.style.setProperty('--fx-delay', '0ms');
      } else {
        const idx = groupCounts[group] ?? 0;
        groupCounts[group] = idx + 1;
        const step = STAGGER_STEP_MS[group] ?? 0;
        el.style.setProperty('--fx-delay', step > 0 && idx > 0 ? `${Math.min(320, idx * step)}ms` : '0ms');
      }

      if (group === 'skills' && (immediateNoStagger || isAboveViewport) && skillGrid) {
        skillGrid.querySelectorAll<HTMLElement>('.skill-pill').forEach((pill, pi) => {
          pill.style.setProperty('--fx-delay', isAboveViewport ? '0ms' : `${Math.min(320, pi * 14)}ms`);
        });
      }

      el.dataset.fxRevealed = 'true';
      meta?.onReveal?.();
    }
  };

  // Cached layout boxes (refreshed only on resize / layout changes, NEVER during scroll!)
  let cachedVh = window.innerHeight || 900;
  let cachedScrollHeight = document.documentElement.scrollHeight;
  let cachedMaxScroll = Math.max(1, cachedScrollHeight - cachedVh);
  const pendingBoxes = new Map<HTMLElement, BoxMetric>();

  const heroEl = document.getElementById('hero');
  const sections = [...document.querySelectorAll<HTMLElement>('#main-content > section:not(#hero)')];
  const headingEls = sections.map((s) => s.querySelector<HTMLElement>(':scope > h2'));
  const contactCanvas = document.querySelector<HTMLElement>('#contact canvas[data-flickering-grid]');
  const heroLayers = [
    document.querySelector<HTMLElement>('#hero-flicker-band > canvas[data-flickering-grid]'),
    document.querySelector<HTMLElement>('#hero-portrait > div:first-child'),
    document.querySelector<HTMLElement>('#hero .order-2')
  ].filter((el): el is HTMLElement => Boolean(el));
  const cardCanvasEls = projectCards.map((c) => c.querySelector<HTMLElement>('canvas[data-halftone]'));
  const cardFrameEls = projectCards.map((c) => c.querySelector<HTMLElement>('.project-frame > div'));
  const achStubEls = achCards.map((c) => c.querySelector<HTMLElement>('.ticket-stub'));
  const supportsScrollTimeline =
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    CSS.supports('animation-timeline: scroll(root)');
  const progressFills = supportsScrollTimeline
    ? []
    : [...document.querySelectorAll<HTMLElement>('.scroll-progress-rail-fill, .scroll-progress-top-fill')];

  let heroBox: BoxMetric | null = null;
  let cardBoxes: BoxMetric[] = [];
  let secBoxes: BoxMetric[] = [];
  let achBoxes: BoxMetric[] = [];

  const refreshMetrics = () => {
    cachedVh = window.innerHeight || 900;
    cachedScrollHeight = document.documentElement.scrollHeight;
    cachedMaxScroll = Math.max(1, cachedScrollHeight - cachedVh);
    heroBox = heroEl ? measureDocBox(heroEl) : null;
    cardBoxes = projectCards.map(measureDocBox);
    secBoxes = sections.map(measureDocBox);
    achBoxes = achCards.map(measureDocBox);
    pendingSet.forEach((el) => {
      pendingBoxes.set(el, measureDocBox(el));
    });
  };

  const revealVisibleAndAbove = () => {
    if (pendingSet.size === 0) return;
    const scrollY = window.scrollY;
    const atBottom = scrollY + cachedVh >= cachedScrollHeight - 24;
    const toReveal: Array<{ el: HTMLElement; bottom: number }> = [];

    pendingSet.forEach((el) => {
      const box = pendingBoxes.get(el) || measureDocBox(el);
      const top = box.top - scrollY;
      const bottom = top + box.height;
      if (atBottom || top < cachedVh * 0.96) {
        toReveal.push({ el, bottom });
      }
    });

    commitRevealBatch(toReveal);
  };

  if ('IntersectionObserver' in window) {
    io = new IntersectionObserver(
      (entries) => {
        const toReveal: Array<{ el: HTMLElement; bottom: number }> = [];
        for (let i = 0; i < entries.length; i++) {
          const entry = entries[i];
          const el = entry.target as HTMLElement;
          if (!pendingSet.has(el)) continue;
          if (entry.isIntersecting || entry.boundingClientRect.top < cachedVh * 0.96) {
            toReveal.push({ el, bottom: entry.boundingClientRect.bottom });
          }
        }
        if (toReveal.length) commitRevealBatch(toReveal);
      },
      {
        rootMargin: '0px 0px -24px 0px',
        threshold: 0.01
      }
    );

    targets.forEach((t) => io!.observe(t.el));
  } else {
    revealAllImmediately();
    return;
  }

  let lastScrollProgress = -1;
  let lastHeroAway = -1;
  const lastCardP = new Float32Array(projectCards.length).fill(-99);
  const lastSecP = new Float32Array(sections.length).fill(-99);
  const lastSecFocus = new Float32Array(sections.length).fill(-99);
  const lastAchTilt = new Float32Array(achCards.length).fill(-99);

  let scrollRaf = 0;
  let metricRaf = 0;

  // ZERO layout reads during scroll — 100% cached arithmetic + dirty-checked leaf writes
  const updateScrollMotion = () => {
    scrollRaf = 0;
    const scrollY = window.scrollY;
    const vh = cachedVh;
    const scrollProgress = clamp(scrollY / cachedMaxScroll, 0, 1);

    if (progressFills.length && Math.abs(scrollProgress - lastScrollProgress) >= 0.001) {
      lastScrollProgress = scrollProgress;
      const pv = scrollProgress.toFixed(4);
      for (let i = 0; i < progressFills.length; i++) {
        progressFills[i].style.setProperty('--scroll-progress', pv);
      }
    }

    if (pendingSet.size > 0) {
      revealVisibleAndAbove();
    }

    if (isLowPerf) return;

    if (heroBox) {
      const heroRange = Math.max(240, heroBox.height + 110);
      const heroAway = clamp(scrollY / heroRange, 0, 1);
      if (Math.abs(heroAway - lastHeroAway) >= 0.002) {
        lastHeroAway = heroAway;
        const hv = heroAway.toFixed(4);
        for (let i = 0; i < heroLayers.length; i++) {
          heroLayers[i].style.setProperty('--hero-away', hv);
        }
      }
    }

    const vpCenter = vh * 0.5;
    for (let i = 0; i < cardBoxes.length; i++) {
      const b = cardBoxes[i];
      const top = b.top - scrollY;
      const bottom = top + b.height;
      const isNear = bottom > -80 && top < vh + 80;
      const p = clamp((vpCenter - (top + b.height * 0.5)) / (vh * 0.6 + b.height * 0.5), -1, 1);
      if (isNear || Math.abs(p - lastCardP[i]) >= 0.02) {
        if (Math.abs(p - lastCardP[i]) >= 0.002) {
          lastCardP[i] = p;
          const pv = p.toFixed(4);
          cardCanvasEls[i]?.style.setProperty('--card-parallax', pv);
          const frame = cardFrameEls[i];
          if (frame) {
            frame.style.setProperty('--card-parallax', pv);
            frame.style.setProperty('--card-depth', (1 - Math.abs(p)).toFixed(4));
          }
        }
      }
    }

    for (let i = 0; i < secBoxes.length; i++) {
      const b = secBoxes[i];
      const top = b.top - scrollY;
      const bottom = top + b.height;
      const isNear = bottom > -80 && top < vh + 80;
      const span = Math.max(160, b.height + vh * 0.32);
      const secP = clamp((vh * 0.82 - top) / span, 0, 1);

      const bandTop = vh * 0.14;
      const bandBottom = vh * 0.76;
      let focus = 0;
      if (bottom > bandTop && top < bandBottom) {
        const overlap = Math.min(bottom, bandBottom) - Math.max(top, bandTop);
        focus = clamp(overlap / Math.min(b.height, bandBottom - bandTop), 0, 1);
      }

      const heading = headingEls[i];
      if (isNear || Math.abs(secP - lastSecP[i]) >= 0.02) {
        if (Math.abs(secP - lastSecP[i]) >= 0.002) {
          lastSecP[i] = secP;
          const pv = secP.toFixed(4);
          heading?.style.setProperty('--sec-p', pv);
          if (sections[i].id === 'contact') contactCanvas?.style.setProperty('--sec-p', pv);
        }
      }
      if (isNear || Math.abs(focus - lastSecFocus[i]) >= 0.02) {
        if (Math.abs(focus - lastSecFocus[i]) >= 0.005) {
          lastSecFocus[i] = focus;
          heading?.style.setProperty('--sec-focus', focus.toFixed(3));
        }
      }
    }

    for (let i = 0; i < achBoxes.length; i++) {
      const b = achBoxes[i];
      const top = b.top - scrollY;
      const bottom = top + b.height;
      const isNear = bottom > -80 && top < vh + 80;
      const tilt = clamp((vpCenter - (top + b.height * 0.5)) / (vh * 0.72), -1, 1) * 2.0;
      if (isNear || Math.abs(tilt - lastAchTilt[i]) >= 0.05) {
        if (Math.abs(tilt - lastAchTilt[i]) >= 0.015) {
          lastAchTilt[i] = tilt;
          achStubEls[i]?.style.setProperty('--ach-tilt', tilt.toFixed(2));
        }
      }
    }
  };

  const scheduleScrollSync = () => {
    if (scrollRaf) return;
    scrollRaf = requestAnimationFrame(updateScrollMotion);
  };

  const scheduleMetricRefresh = () => {
    if (metricRaf) return;
    metricRaf = requestAnimationFrame(() => {
      metricRaf = 0;
      refreshMetrics();
      scheduleScrollSync();
    });
  };

  const shell = document.getElementById('page-shell');
  const ro = shell ? new ResizeObserver(scheduleMetricRefresh) : null;
  if (ro && shell) ro.observe(shell);

  window.addEventListener('scroll', scheduleScrollSync, { passive: true, signal });
  window.addEventListener('resize', scheduleMetricRefresh, { passive: true, signal });
  window.addEventListener('hashchange', scheduleScrollSync, { passive: true, signal });
  window.addEventListener('load', scheduleMetricRefresh, { once: true, signal });
  window.addEventListener('pageshow', scheduleMetricRefresh, { signal });

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready
      .then(() => {
        if (!signal.aborted) scheduleMetricRefresh();
      })
      .catch(() => {});
  }

  window.addEventListener(
    'portfolio:exp-toggle',
    () => {
      scheduleMetricRefresh();
      window.setTimeout(() => {
        if (!signal.aborted) scheduleMetricRefresh();
      }, 540);
    },
    { signal }
  );
  window.addEventListener(
    'portfolio:contact-toggle',
    () => {
      scheduleMetricRefresh();
      window.setTimeout(() => {
        if (!signal.aborted) scheduleMetricRefresh();
      }, 540);
    },
    { signal }
  );
  window.addEventListener(
    'portfolio:projects-toggle',
    (ev) => {
      const expanded = Boolean((ev as CustomEvent<{ expanded?: boolean }>).detail?.expanded);
      if (expanded && !isLowPerf) {
        const extraItems = document.querySelectorAll<HTMLElement>('#projects [data-project-extra="true"]');
        extraItems.forEach((item, idx) => {
          item.style.setProperty('--fx-delay', `${Math.min(280, idx * 42)}ms`);
          item.dataset.fxExtraPop = 'true';
        });
      }
      scheduleMetricRefresh();
      window.setTimeout(() => {
        if (!signal.aborted) scheduleMetricRefresh();
      }, 540);
    },
    { signal }
  );

  window.addEventListener(
    'pagehide',
    (e) => {
      if (e.persisted) return;
      if (scrollRaf) cancelAnimationFrame(scrollRaf);
      if (metricRaf) cancelAnimationFrame(metricRaf);
      scrollRaf = 0;
      metricRaf = 0;
      ro?.disconnect();
      io?.disconnect();
      ac.abort();
    },
    { once: true }
  );

  refreshMetrics();
  revealVisibleAndAbove();
  updateScrollMotion();
  requestAnimationFrame(() => {
    if (!signal.aborted) {
      refreshMetrics();
      revealVisibleAndAbove();
      updateScrollMotion();
    }
  });
}
