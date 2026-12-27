/**
 * Curated React Bits + UIverse Dynamic Interactions (Vanilla TS, zero React bloat)
 * - Magnet buttons (±3px tactile pull on fine pointers)
 * - Dynamic project cards: Spotlight + Neutral Border Glow + Multi-slide scrubbing (no tilt skew/glare)
 * - Live mini-dashboard hover animations (Emebet Academy role pulse & Inclusive Access language cycle)
 * - Count Up counter & GitHub heatmap floating tooltip (hover + touch tap)
 */

import { getPerfProfile } from './perf';

const isFinePointer = () =>
  window.matchMedia('(hover: hover) and (pointer: fine)').matches;

const isReducedMotion = () => {
  const perf = getPerfProfile();
  return perf.reducedMotion || perf.isConstrained;
};

export function initMagnetButtons(): void {
  if (!isFinePointer() || isReducedMotion()) return;

  document.querySelectorAll<HTMLElement>('[data-magnet]').forEach((el) => {
    const strength = 3.2;
    let raf = 0;
    let lastX = 0;
    let lastY = 0;

    el.addEventListener('pointermove', (ev) => {
      const e = ev as PointerEvent;
      if (e.pointerType === 'touch') return;
      lastX = e.clientX;
      lastY = e.clientY;
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const rect = el.getBoundingClientRect();
        const nx = ((lastX - rect.left) / rect.width - 0.5) * 2;
        const ny = ((lastY - rect.top) / rect.height - 0.5) * 2;
        el.dataset.magnetActive = 'true';
        el.style.transform = `translate3d(${(nx * strength).toFixed(2)}px, ${(ny * strength).toFixed(2)}px, 0)`;
      });
    }, { passive: true });

    el.addEventListener('pointerleave', () => {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      el.dataset.magnetActive = 'false';
      el.style.transform = '';
    }, { passive: true });
  });
}

export function initDynamicCards(): void {
  const cards = document.querySelectorAll<HTMLElement>('[data-dynamic-card]');
  if (!cards.length) return;

  const perf = getPerfProfile();
  const allowTilt = isFinePointer() && !isReducedMotion();
  const skipHoverPreload = perf.saveData || perf.slowNetwork;

  cards.forEach((card) => {
    // 1. Pointer spotlight + neutral border glow (rAF-coalesced, zero layout thrash)
    if (allowTilt) {
      let spotRaf = 0;
      let spotX = 0;
      let spotY = 0;
      card.addEventListener('pointermove', (ev) => {
        const e = ev as PointerEvent;
        if (e.pointerType === 'touch') return;
        spotX = e.clientX;
        spotY = e.clientY;
        if (spotRaf) return;
        spotRaf = requestAnimationFrame(() => {
          spotRaf = 0;
          const rect = card.getBoundingClientRect();
          card.style.setProperty('--mx', `${(spotX - rect.left).toFixed(1)}px`);
          card.style.setProperty('--my', `${(spotY - rect.top).toFixed(1)}px`);
        });
      }, { passive: true });
    }

    // 2. Multi-Screenshot Hover Scrubbing & Clickable Slide Tabs
    const mediaZone = card.querySelector<HTMLElement>('[data-slide-zone]');
    const slideImg = card.querySelector<HTMLImageElement>('[data-slide-img]');
    const segBtns = [...card.querySelectorAll<HTMLButtonElement>('[data-slide-seg]')];

    if (mediaZone && slideImg && segBtns.length > 1) {
      const srcs = segBtns.map((b) => b.dataset.slideSrc || '').filter(Boolean);
      let activeIdx = 0;
      let preloaded = false;
      let pinned = false;

      const preloadSlides = () => {
        if (preloaded) return;
        preloaded = true;
        srcs.slice(1).forEach((src) => {
          const im = new Image();
          im.decoding = 'async';
          im.src = src;
        });
      };

      const setSlide = (idx: number) => {
        const clamped = Math.max(0, Math.min(srcs.length - 1, idx));
        if (clamped === activeIdx) return;
        activeIdx = clamped;
        slideImg.style.opacity = '0.65';
        slideImg.src = srcs[clamped];
        window.requestAnimationFrame(() => {
          slideImg.style.opacity = '1';
        });
        segBtns.forEach((b, i) => {
          b.dataset.active = String(i === clamped);
          b.setAttribute('aria-pressed', String(i === clamped));
        });
      };

      if (!skipHoverPreload) {
        card.addEventListener('pointerenter', preloadSlides, { once: true, passive: true });
      }

      mediaZone.addEventListener('pointermove', (ev) => {
        const e = ev as PointerEvent;
        if (e.pointerType === 'touch' || pinned) return;
        const rect = mediaZone.getBoundingClientRect();
        const relX = Math.max(0, Math.min(0.999, (e.clientX - rect.left) / rect.width));
        const idx = Math.floor(relX * srcs.length);
        card.dataset.scrubbing = 'true';
        setSlide(idx);
      }, { passive: true });

      mediaZone.addEventListener('pointerleave', () => {
        card.dataset.scrubbing = 'false';
        pinned = false;
      }, { passive: true });

      segBtns.forEach((btn, i) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          preloadSlides();
          pinned = true;
          setSlide(i);
        });
      });
    }

    // 3. Live Cycling Micro-States on Emebet Academy & Inclusive Access cards
    const cycleHost = card.querySelector<HTMLElement>('[data-hover-cycle]');
    if (cycleHost && !isReducedMotion()) {
      const items = [...cycleHost.querySelectorAll<HTMLElement>('[data-cycle-item]')];
      const statusOut = card.querySelector<HTMLElement>('[data-cycle-status]');
      const statuses = (cycleHost.dataset.cycleStatuses || '').split('|').filter(Boolean);
      let idx = 0;
      let timer = 0;

      const applyIdx = (next: number) => {
        idx = next % items.length;
        items.forEach((el, i) => {
          el.dataset.active = String(i === idx);
        });
        if (statusOut && statuses[idx]) statusOut.textContent = statuses[idx];
      };

      const stopCycle = () => {
        if (timer) {
          window.clearInterval(timer);
          timer = 0;
        }
      };

      card.addEventListener('pointerenter', () => {
        if (timer || items.length < 2) return;
        applyIdx(idx + 1);
        timer = window.setInterval(() => applyIdx(idx + 1), 1300);
      }, { passive: true });

      card.addEventListener('pointerleave', () => {
        stopCycle();
        applyIdx(0);
      }, { passive: true });

      window.addEventListener('pagehide', stopCycle, { once: true });
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) stopCycle();
      });
    }
  });
}

export function initCountUps(): void {
  const els = document.querySelectorAll<HTMLElement>('[data-count-up]');
  if (!els.length) return;

  const reduced = isReducedMotion();

  const run = (el: HTMLElement) => {
    const readTarget = () => Number(el.dataset.countUp || 0);
    const initialTarget = readTarget();
    if (!Number.isFinite(initialTarget) || reduced) {
      el.dataset.countUpState = 'done';
      el.textContent = initialTarget.toLocaleString();
      return;
    }
    el.dataset.countUpState = 'running';
    const duration = 750;
    const start = performance.now();
    const tick = (now: number) => {
      const target = readTarget();
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = Math.round(target * eased).toLocaleString();
      if (t < 1) {
        requestAnimationFrame(tick);
      } else {
        el.dataset.countUpState = 'done';
        el.textContent = target.toLocaleString();
      }
    };
    requestAnimationFrame(tick);
  };

  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          const el = entry.target as HTMLElement;
          io.unobserve(el);
          run(el);
        }
      });
    },
    { threshold: 0.3 }
  );

  els.forEach((el) => io.observe(el));
}

export function initHeatmapTooltips(): void {
  const grid = document.getElementById('gh-heatmap-grid');
  const tip = document.getElementById('gh-heatmap-tooltip');
  if (!grid || !tip) return;

  const LABELS = ['No contributions', 'Light activity', 'Moderate activity', 'High activity', 'Peak activity'];

  const showTip = (ev: Event) => {
    const cell = (ev.target as HTMLElement).closest<HTMLElement>('[data-gh-date]');
    if (!cell) return;
    const date = cell.dataset.ghDate || '';
    const lvl = Number(cell.dataset.ghLevel || 0);
    const rawCount = cell.dataset.ghCount;
    const hasCount = rawCount !== undefined && rawCount !== '' && Number.isFinite(Number(rawCount));
    const detail = hasCount
      ? Number(rawCount) === 0
        ? 'No contributions'
        : `${Number(rawCount)} ${Number(rawCount) === 1 ? 'contribution' : 'contributions'}`
      : LABELS[lvl] || LABELS[0];
    if (!cell.title) cell.title = `${date} · ${detail}`;
    tip.textContent = `${date} · ${detail}`;
    tip.dataset.visible = 'true';
  };

  grid.addEventListener('pointerover', showTip);
  grid.addEventListener('pointerdown', showTip, { passive: true });

  grid.addEventListener('pointerleave', () => {
    tip.dataset.visible = 'false';
  });
}
