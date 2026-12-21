/**
 * Scroll-Triggered Reveals & Continuous Scroll-Scrubbed Depth Motion
 * - Keeps #hero immediate on load; defers below-the-fold sections until scroll entry
 * - Single rAF-coalesced passive scroll listener (read-then-write batched, zero idle CPU)
 * - Safe against deep-linked #hash navigation, fast scroll jumps, & resize/accordion shifts
 * - Respects prefers-reduced-motion: reduce and getPerfProfile() (html[data-perf="low"])
 */

import { getPerfProfile } from './perf';

interface RevealTarget {
  el: HTMLElement;
  group: string;
  onReveal?: () => void;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

const STAGGER_STEP_MS: Record<string, number> = {
  heading: 0,
  exp: 90,
  project: 85,
  ach: 95,
  edu: 90,
  gh: 0,
  skills: 0,
  contact: 0
};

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

  const indexGitHubActivity = (): void => {
    const grid = document.getElementById('gh-heatmap-grid');
    if (grid) {
      const children = grid.children;
      for (let i = 0; i < children.length; i++) {
        const cell = children[i] as HTMLElement;
        if (cell.classList.contains('gh-cell-empty')) continue;
        const col = Math.floor(i / 7);
        const row = i % 7;
        const delay = Math.min(460, col * 7 + row * 12);
        cell.style.setProperty('--gh-wave-delay', `${delay}ms`);
      }
    }

    if (ghSection) {
      const bars = ghSection.querySelectorAll<HTMLElement>(
        '[data-gh-weekday-bar], [aria-label*="Weekday"] > div > span > span, [data-gh-rhythm-bar]'
      );
      bars.forEach((bar, i) => {
        bar.style.setProperty('--bar-idx', String(i));
      });
    }
  };

  const indexSkillPills = (): void => {
    if (!skillGrid) return;
    const pills = skillGrid.querySelectorAll<HTMLElement>('.skill-pill');
    pills.forEach((pill, i) => {
      pill.style.setProperty('--fx-delay', `${Math.min(580, i * 22)}ms`);
    });
  };

  indexGitHubActivity();
  indexSkillPills();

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

  const commitRevealBatch = (entries: Array<{ el: HTMLElement; rect: DOMRect }>, immediateNoStagger = false) => {
    if (!entries.length) return;
    const groupCounts: Record<string, number> = {};
    let revealedAny = false;

    for (let i = 0; i < entries.length; i++) {
      const { el, rect } = entries[i];
      if (!pendingSet.has(el)) continue;
      pendingSet.delete(el);
      io?.unobserve(el);
      revealedAny = true;

      const meta = targetByEl.get(el);
      const group = meta?.group || 'heading';
      const isAboveViewport = rect.bottom <= 24;

      if (immediateNoStagger || isAboveViewport || isLowPerf) {
        el.style.setProperty('--fx-delay', '0ms');
      } else {
        const idx = groupCounts[group] ?? 0;
        groupCounts[group] = idx + 1;
        const step = STAGGER_STEP_MS[group] ?? 0;
        if (step > 0 && idx > 0) {
          el.style.setProperty('--fx-delay', `${Math.min(360, idx * step)}ms`);
        } else {
          el.style.setProperty('--fx-delay', '0ms');
        }
      }

      if (group === 'skills' && (immediateNoStagger || isAboveViewport) && skillGrid) {
        skillGrid.querySelectorAll<HTMLElement>('.skill-pill').forEach((pill, pi) => {
          pill.style.setProperty('--fx-delay', isAboveViewport ? '0ms' : `${Math.min(360, pi * 14)}ms`);
        });
      }

      el.dataset.fxRevealed = 'true';
      meta?.onReveal?.();
    }

    // Let the trail engine re-measure once the reveal transitions settle.
    if (revealedAny) {
      window.dispatchEvent(new CustomEvent('portfolio:fx-reveal'));
    }
  };

  const revealVisibleAndAbove = () => {
    if (pendingSet.size === 0) return;
    const vh = window.innerHeight || 900;
    const docEl = document.documentElement;
    const atBottom = window.scrollY + vh >= docEl.scrollHeight - 24;
    const toReveal: Array<{ el: HTMLElement; rect: DOMRect }> = [];

    pendingSet.forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (atBottom || rect.top < vh * 0.96) {
        toReveal.push({ el, rect });
      }
    });

    commitRevealBatch(toReveal);
  };

  if ('IntersectionObserver' in window) {
    io = new IntersectionObserver(
      (entries) => {
        const vh = window.innerHeight || 900;
        const toReveal: Array<{ el: HTMLElement; rect: DOMRect }> = [];
        for (let i = 0; i < entries.length; i++) {
          const entry = entries[i];
          const el = entry.target as HTMLElement;
          if (!pendingSet.has(el)) continue;
          if (entry.isIntersecting || entry.boundingClientRect.top < vh * 0.96) {
            toReveal.push({ el, rect: entry.boundingClientRect });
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

  // Continuous scroll-scrubbed motion state (dirty-checked for zero redundant style writes)
  // CSS variables are written only to the leaf elements that read them, so scrolling
  // never invalidates styles for whole sections or the entire page subtree.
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

  let lastScrollProgress = -1;
  let lastHeroAway = -1;
  const lastCardP = new Float32Array(projectCards.length).fill(-99);
  const lastSecP = new Float32Array(sections.length).fill(-99);
  const lastSecFocus = new Float32Array(sections.length).fill(-99);
  const lastAchTilt = new Float32Array(achCards.length).fill(-99);
  const cardRects: DOMRect[] = new Array(projectCards.length);
  const secRects: DOMRect[] = new Array(sections.length);
  const achRects: DOMRect[] = new Array(achCards.length);

  let scrollRaf = 0;

  const updateScrollMotion = () => {
    scrollRaf = 0;
    const scrollY = window.scrollY;
    const vh = window.innerHeight || 900;
    const docEl = document.documentElement;
    const scrollHeight = docEl.scrollHeight;
    const maxScroll = Math.max(1, scrollHeight - vh);
    const scrollProgress = clamp(scrollY / maxScroll, 0, 1);

    // PHASE 1: Batched DOM reads (reuses rect arrays, zero per-frame allocation)
    let heroRect: DOMRect | null = null;
    if (!isLowPerf) {
      if (heroEl) heroRect = heroEl.getBoundingClientRect();
      for (let i = 0; i < projectCards.length; i++) cardRects[i] = projectCards[i].getBoundingClientRect();
      for (let i = 0; i < sections.length; i++) secRects[i] = sections[i].getBoundingClientRect();
      for (let i = 0; i < achCards.length; i++) achRects[i] = achCards[i].getBoundingClientRect();
    }

    const pendingReads: Array<{ el: HTMLElement; rect: DOMRect }> = [];
    if (pendingSet.size > 0) {
      const atBottom = scrollY + vh >= scrollHeight - 24;
      pendingSet.forEach((el) => {
        const rect = el.getBoundingClientRect();
        if (atBottom || rect.top < vh * 0.96) {
          pendingReads.push({ el, rect });
        }
      });
    }

    // PHASE 2: Pure math & batched DOM writes
    if (progressFills.length && Math.abs(scrollProgress - lastScrollProgress) >= 0.001) {
      lastScrollProgress = scrollProgress;
      const pv = scrollProgress.toFixed(4);
      for (let i = 0; i < progressFills.length; i++) {
        progressFills[i].style.setProperty('--scroll-progress', pv);
      }
    }

    if (pendingReads.length) {
      commitRevealBatch(pendingReads);
    }

    if (isLowPerf) return;

    if (heroRect) {
      const heroRange = Math.max(240, heroRect.height + 110);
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
    for (let i = 0; i < projectCards.length; i++) {
      const r = cardRects[i];
      const isNear = r.bottom > -80 && r.top < vh + 80;
      const p = clamp((vpCenter - (r.top + r.height * 0.5)) / (vh * 0.6 + r.height * 0.5), -1, 1);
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

    for (let i = 0; i < sections.length; i++) {
      const r = secRects[i];
      const isNear = r.bottom > -80 && r.top < vh + 80;
      const span = Math.max(160, r.height + vh * 0.32);
      const secP = clamp((vh * 0.82 - r.top) / span, 0, 1);

      const bandTop = vh * 0.14;
      const bandBottom = vh * 0.76;
      let focus = 0;
      if (r.bottom > bandTop && r.top < bandBottom) {
        const overlap = Math.min(r.bottom, bandBottom) - Math.max(r.top, bandTop);
        focus = clamp(overlap / Math.min(r.height, bandBottom - bandTop), 0, 1);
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

    for (let i = 0; i < achCards.length; i++) {
      const r = achRects[i];
      const isNear = r.bottom > -80 && r.top < vh + 80;
      const tilt = clamp((vpCenter - (r.top + r.height * 0.5)) / (vh * 0.72), -1, 1) * 2.0;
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

  window.addEventListener('scroll', scheduleScrollSync, { passive: true, signal });
  window.addEventListener('resize', scheduleScrollSync, { passive: true, signal });
  window.addEventListener('hashchange', scheduleScrollSync, { passive: true, signal });
  window.addEventListener('load', scheduleScrollSync, { once: true, signal });
  window.addEventListener('pageshow', scheduleScrollSync, { signal });

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready
      .then(() => {
        if (!signal.aborted) scheduleScrollSync();
      })
      .catch(() => {});
  }

  // Sync on dynamic layout expansions (Experience, Projects Show More, Contact form)
  window.addEventListener('portfolio:exp-toggle', scheduleScrollSync, { signal });
  window.addEventListener('portfolio:contact-toggle', scheduleScrollSync, { signal });
  window.addEventListener(
    'portfolio:projects-toggle',
    (ev) => {
      const expanded = Boolean((ev as CustomEvent<{ expanded?: boolean }>).detail?.expanded);
      if (expanded && !isLowPerf) {
        const extraItems = document.querySelectorAll<HTMLElement>('#projects [data-project-extra="true"]');
        extraItems.forEach((item, idx) => {
          item.style.setProperty('--fx-delay', `${Math.min(300, idx * 45)}ms`);
          item.dataset.fxExtraPop = 'true';
        });
      }
      scheduleScrollSync();
      window.setTimeout(() => {
        if (!signal.aborted) scheduleScrollSync();
      }, 520);
    },
    { signal }
  );

  window.addEventListener(
    'pagehide',
    (e) => {
      if (e.persisted) return;
      if (scrollRaf) {
        cancelAnimationFrame(scrollRaf);
        scrollRaf = 0;
      }
      io?.disconnect();
      ac.abort();
    },
    { once: true }
  );

  // Initial synchronous reveal for above-the-fold / deep-linked elements + initial scrubbed sync
  revealVisibleAndAbove();
  updateScrollMotion();
  requestAnimationFrame(() => {
    if (!signal.aborted) {
      revealVisibleAndAbove();
      updateScrollMotion();
    }
  });
}
