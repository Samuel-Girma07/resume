import { applyPerfDataset, getPerfProfile } from './perf';
import { initFlickeringGrids, initHalftoneFields } from './canvases';
import { initSocialPopover } from './popover';
import { initSkillsTracer } from './skills';
import { initCredentialDialog } from './credential';
import { initSeizureModal } from './seizure-modal';
import { initCvModal } from './cv-modal';
import { createGenieAnimator } from './genie';
import {
  buildLocalFallbackReply,
  createInChatComposer,
  detectUserMessageIntent,
  mergeDrafts,
  parseAssistantAction,
  sendPortfolioEmail,
  type ComposeDraft
} from './ai-concierge';
import { initScrollZigZag } from './zigzag';
import { initScrollAnimations } from './scroll-animations';
import { initLiveGitHubActivity } from './github-live';
import {
  initMagnetButtons,
  initDynamicCards,
  initCountUps,
  initHeatmapTooltips
} from './cards';

/* ==========================================================================
   0. SHARED SCROLL-IDLE SCHEDULER (keeps WebGL/3D mounts off active scroll!)
   ========================================================================== */
let scrollIdleTimer = 0;
let userScrolling = false;
let lastScrollEventTs = 0;
let lastObservedScrollY = 0;
const SCROLL_IDLE_MS = 380;
const scrollIdleQueue: Array<() => void> = [];

function initScrollActivityCoordinator() {
  const ac = new AbortController();
  const checkSettled = () => {
    const now = performance.now();
    const curY = window.scrollY;
    const gap = now - lastScrollEventTs;
    // Confirm BOTH timer gap AND zero scrollY movement across a frame before declaring idle
    if (gap < SCROLL_IDLE_MS - 16 || Math.abs(curY - lastObservedScrollY) > 0.5) {
      lastObservedScrollY = curY;
      scrollIdleTimer = window.setTimeout(checkSettled, SCROLL_IDLE_MS);
      return;
    }
    requestAnimationFrame(() => {
      if (Math.abs(window.scrollY - curY) > 0.5 || performance.now() - lastScrollEventTs < SCROLL_IDLE_MS - 16) {
        lastObservedScrollY = window.scrollY;
        scrollIdleTimer = window.setTimeout(checkSettled, SCROLL_IDLE_MS);
        return;
      }
      scrollIdleTimer = 0;
      userScrolling = false;
      window.dispatchEvent(new CustomEvent('portfolio:scroll-state', { detail: { scrolling: false } }));
      // Drain at most one heavy queued job per idle slice so queued WebGL mounts don't stack
      const drainNext = () => {
        if (userScrolling || !scrollIdleQueue.length) return;
        const fn = scrollIdleQueue.shift();
        fn?.();
        if (scrollIdleQueue.length && !userScrolling) {
          window.setTimeout(drainNext, 160);
        }
      };
      drainNext();
    });
  };

  window.addEventListener(
    'scroll',
    () => {
      lastScrollEventTs = performance.now();
      lastObservedScrollY = window.scrollY;
      if (!userScrolling) {
        userScrolling = true;
        window.dispatchEvent(new CustomEvent('portfolio:scroll-state', { detail: { scrolling: true } }));
      }
      if (scrollIdleTimer) window.clearTimeout(scrollIdleTimer);
      scrollIdleTimer = window.setTimeout(checkSettled, SCROLL_IDLE_MS);
    },
    { passive: true, signal: ac.signal }
  );
  window.addEventListener(
    'pagehide',
    (e) => {
      if (e.persisted) return;
      if (scrollIdleTimer) window.clearTimeout(scrollIdleTimer);
      scrollIdleQueue.length = 0;
      ac.abort();
    },
    { once: true }
  );
}

function runWhenScrollIdle(cb: () => void) {
  if (!userScrolling) {
    cb();
  } else {
    scrollIdleQueue.push(cb);
  }
}

/* ==========================================================================
   1. RIGHT-RAIL SECTION SPY (cached offsetTop — zero layout reads on scroll)
   ========================================================================== */
function initSectionIndex() {
  const links = [...document.querySelectorAll<HTMLAnchorElement>('[data-rail-link]')];
  if (!links.length) return;

  const sectionIds = links.map((l) => l.dataset.railLink!).filter(Boolean);
  const sections = sectionIds
    .map((id) => document.getElementById(id))
    .filter((el): el is HTMLElement => Boolean(el));

  let cachedTops: number[] = [];
  let cachedScrollHeight = 0;
  let cachedVh = window.innerHeight || 900;
  let lastActiveId = '';
  let ticking = false;

  const measureOffsetTop = (el: HTMLElement): number => {
    let top = 0;
    let cur: HTMLElement | null = el;
    let guard = 0;
    while (cur && guard < 24) {
      top += cur.offsetTop;
      cur = cur.offsetParent as HTMLElement | null;
      guard++;
    }
    return top;
  };

  const refreshOffsets = () => {
    cachedVh = window.innerHeight || 900;
    cachedScrollHeight = document.documentElement.scrollHeight;
    cachedTops = sections.map(measureOffsetTop);
  };

  const update = () => {
    ticking = false;
    const scrollY = window.scrollY;
    const nearBottom = scrollY + cachedVh >= cachedScrollHeight - 4;
    let activeId = sectionIds[0];

    if (nearBottom) {
      activeId = sectionIds[sectionIds.length - 1];
    } else {
      const thresholdY = scrollY + cachedVh * 0.35;
      for (let i = 0; i < cachedTops.length; i++) {
        if (cachedTops[i] <= thresholdY) {
          activeId = sections[i].id;
        }
      }
    }

    if (activeId !== lastActiveId) {
      lastActiveId = activeId;
      for (let i = 0; i < links.length; i++) {
        links[i].dataset.active = links[i].dataset.railLink === activeId ? 'true' : 'false';
      }
    }
  };

  const schedule = () => {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(update);
    }
  };

  const ac = new AbortController();
  const { signal } = ac;
  const shell = document.getElementById('page-shell');
  const ro = shell
    ? new ResizeObserver(() => {
        refreshOffsets();
        schedule();
      })
    : null;
  if (ro && shell) ro.observe(shell);

  window.addEventListener('scroll', schedule, { passive: true, signal });
  window.addEventListener(
    'resize',
    () => {
      refreshOffsets();
      schedule();
    },
    { passive: true, signal }
  );
  window.addEventListener('pagehide', () => {
    ro?.disconnect();
    ac.abort();
  }, { once: true });

  refreshOffsets();
  update();
}

/* ==========================================================================
   3. COPY EMAIL BUTTONS
   ========================================================================== */
function initCopyEmail() {
  document.querySelectorAll<HTMLButtonElement>('[data-copy-email]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const email = btn.dataset.copyEmail || '';
      if (!email) return;
      try {
        await navigator.clipboard.writeText(email);
      } catch {
        const ta = document.createElement('textarea');
        ta.value = email;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }

      const copyIcon = btn.querySelector('.copy-icon');
      const checkIcon = btn.querySelector('.check-icon');
      const label = btn.querySelector('.copy-label');
      if (label && !btn.dataset.origLabel) {
        btn.dataset.origLabel = label.textContent || 'Copy Email';
      }
      copyIcon?.classList.add('hidden');
      checkIcon?.classList.remove('hidden');
      if (label) label.textContent = 'Copied!';

      window.setTimeout(() => {
        copyIcon?.classList.remove('hidden');
        checkIcon?.classList.add('hidden');
        if (label) label.textContent = btn.dataset.origLabel || 'Copy Email';
      }, 2000);
    });
  });
}

/* ==========================================================================
   4. EXPERIENCE ACCORDION + PROJECTS "SHOW MORE" + CONTACT FORM TOGGLE
   ========================================================================== */
function initAccordions() {
  // Experience rows
  document.querySelectorAll<HTMLButtonElement>('[data-exp-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.expToggle;
      const panel = document.getElementById(`exp-panel-${id}`);
      const row = btn.closest('[data-exp-id]');
      const chevron = row?.querySelector('[data-exp-chevron]');
      if (!panel) return;
      const next = panel.dataset.open !== 'true';
      panel.dataset.open = String(next);
      btn.setAttribute('aria-expanded', String(next));
      chevron?.classList.toggle('rotate-180', next);
      window.dispatchEvent(new CustomEvent('portfolio:exp-toggle', { detail: { id, open: next } }));
    });
  });

  // Projects Show More curtain
  const showBtn = document.getElementById('projects-show-more');
  const extraGrid = document.getElementById('projects-extra-grid');
  const veil = document.getElementById('projects-fade-veil');
  const toggleRow = document.getElementById('projects-toggle-row');
  const labelEl = document.getElementById('projects-show-more-label');
  const iconEl = document.getElementById('projects-show-more-icon');

  if (showBtn && extraGrid && veil && toggleRow && labelEl && iconEl) {
    const initialLabel = labelEl.textContent || 'Show more projects';
    let expanded = false;
    showBtn.addEventListener('click', () => {
      expanded = !expanded;
      showBtn.setAttribute('aria-expanded', String(expanded));
      if (expanded) {
        extraGrid.style.maxHeight = `${extraGrid.scrollHeight + 48}px`;
        veil.style.opacity = '0';
        toggleRow.classList.remove('-mt-12');
        toggleRow.classList.add('mt-4');
        labelEl.textContent = 'Show fewer projects';
        iconEl.classList.add('rotate-180');
        iconEl.classList.remove('animate-nudge');
      } else {
        extraGrid.style.maxHeight = '120px';
        veil.style.opacity = '1';
        toggleRow.classList.add('-mt-12');
        toggleRow.classList.remove('mt-4');
        labelEl.textContent = initialLabel;
        iconEl.classList.remove('rotate-180');
        iconEl.classList.add('animate-nudge');
      }
      window.dispatchEvent(new CustomEvent('portfolio:projects-toggle', { detail: { expanded } }));
    });
  }

  // Contact form toggle
  const cfToggle = document.getElementById('toggle-contact-form');
  const cfPanel = document.getElementById('contact-form-panel');
  const cfChevron = document.getElementById('contact-form-chevron');
  if (cfToggle && cfPanel) {
    cfToggle.addEventListener('click', () => {
      const next = cfPanel.dataset.open !== 'true';
      cfPanel.dataset.open = String(next);
      cfToggle.setAttribute('aria-expanded', String(next));
      cfChevron?.classList.toggle('rotate-180', next);
      if (next) {
        window.setTimeout(() => document.getElementById('cf-name')?.focus(), 220);
      }
      window.dispatchEvent(new CustomEvent('portfolio:contact-toggle', { detail: { open: next } }));
    });
  }
}

/* ==========================================================================
   5. INTERACTIVE CASE-STUDY DRAWERS (EMEBET 4-WAY RBAC + HUKM 7-STEP RAG)
   ========================================================================== */
function initProjectDrawers() {
  const backdrop = document.getElementById('drawer-backdrop');
  const closeBtn = document.getElementById('drawer-close');
  const backToPaletteBtn = document.getElementById('drawer-back-to-palette');
  const kickerEl = document.getElementById('drawer-kicker');
  const titleEl = document.getElementById('drawer-title');
  const emebetPanel = document.getElementById('drawer-panel-emebet');
  const intakePanel = document.getElementById('drawer-panel-hiring-intake');
  const hukmPanel = document.getElementById('drawer-panel-hukm');
  if (!backdrop || !closeBtn || !kickerEl || !titleEl || !emebetPanel || !intakePanel || !hukmPanel) return;

  let lastTrigger: HTMLElement | null = null;
  let openedFromPalette = false;

  const TAB_ACTIVE =
    'cursor-pointer rounded-[8px] border border-border border-b-2 border-b-amber-400 bg-white/[0.08] px-3 py-1.5 text-xs font-medium text-foreground';
  const TAB_IDLE =
    'cursor-pointer rounded-[8px] border border-border bg-secondary/40 px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground';

  const closeDrawer = (restorePalette = false) => {
    backdrop.hidden = true;
    const returnToPalette = restorePalette && openedFromPalette;
    openedFromPalette = false;
    if (backToPaletteBtn) backToPaletteBtn.hidden = true;

    if (returnToPalette) {
      window.dispatchEvent(new CustomEvent('portfolio:open-palette'));
      return;
    }

    document.body.style.overflow = '';
    lastTrigger?.focus();
    lastTrigger = null;
  };

  const setPanelStep = (panel: HTMLElement, showTech: boolean) => {
    const overview = panel.querySelector<HTMLElement>('[data-drawer-overview]');
    const tech = panel.querySelector<HTMLElement>('[data-drawer-tech]');
    if (overview) overview.hidden = showTech;
    if (tech) tech.hidden = !showTech;
    const scroller = backdrop.querySelector<HTMLElement>('.overflow-y-auto');
    if (scroller) scroller.scrollTop = 0;
  };

  [emebetPanel, intakePanel, hukmPanel].forEach((panel) => {
    panel.querySelector<HTMLButtonElement>('[data-open-tech]')?.addEventListener('click', () => {
      setPanelStep(panel, true);
    });
    panel.querySelector<HTMLButtonElement>('[data-back-overview]')?.addEventListener('click', () => {
      setPanelStep(panel, false);
    });
  });

  const openDrawer = (which: string, trigger?: HTMLElement | null) => {
    window.dispatchEvent(new CustomEvent('portfolio:close-popover'));
    const paletteBackdrop = document.getElementById('palette-backdrop');
    openedFromPalette = Boolean(paletteBackdrop && paletteBackdrop.dataset.open === 'true');
    window.dispatchEvent(new CustomEvent('portfolio:close-overlays', { detail: { except: 'drawer' } }));
    if (backToPaletteBtn) backToPaletteBtn.hidden = !openedFromPalette;

    lastTrigger = trigger || (document.activeElement as HTMLElement | null);
    emebetPanel.hidden = which !== 'emebet';
    intakePanel.hidden = which !== 'hiring-intake';
    hukmPanel.hidden = which !== 'hukm';

    [emebetPanel, intakePanel, hukmPanel].forEach((panel) => setPanelStep(panel, false));

    if (which === 'emebet') {
      kickerEl.textContent = 'PROJECT 01 · LEARNING PLATFORM';
      titleEl.textContent = 'Emebet Academy';
    } else if (which === 'hiring-intake') {
      kickerEl.textContent = 'PROJECT 02 · HIRING TOOL';
      titleEl.textContent = 'Hiring Intake';
    } else {
      kickerEl.textContent = 'PROJECT 03 · LEGAL ASSISTANT';
      titleEl.textContent = 'HUKM';
    }

    backdrop.hidden = false;
    document.body.style.overflow = 'hidden';
    if (openedFromPalette && backToPaletteBtn) backToPaletteBtn.focus();
    else closeBtn.focus();
  };

  document.querySelectorAll<HTMLElement>('[data-open-drawer]').forEach((el) => {
    el.addEventListener('click', (e) => {
      if ((e.target as HTMLElement | null)?.closest('[data-slide-seg]')) return;
      const target = el.dataset.openDrawer;
      if (target) openDrawer(target, el);
    });
    if (el.tagName !== 'BUTTON' && el.tagName !== 'A') {
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          if ((e.target as HTMLElement | null)?.closest('[data-slide-seg]')) return;
          e.preventDefault();
          const target = el.dataset.openDrawer;
          if (target) openDrawer(target, el);
        }
      });
    }
  });

  window.addEventListener('portfolio:open-drawer', (ev) => {
    const detail = (ev as CustomEvent<{ id?: string }>).detail;
    if (detail?.id) openDrawer(detail.id);
  });

  backToPaletteBtn?.addEventListener('click', () => closeDrawer(true));
  closeBtn.addEventListener('click', () => closeDrawer(false));
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeDrawer(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !backdrop.hidden) closeDrawer(openedFromPalette);
  });

  /* --- Emebet Academy Tabs --- */
  const tabs = document.querySelectorAll<HTMLButtonElement>('[data-emebet-tab]');
  const panes = document.querySelectorAll<HTMLElement>('[data-emebet-pane]');
  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const id = tab.dataset.emebetTab;
      tabs.forEach((t) => {
        const active = t.dataset.emebetTab === id;
        t.setAttribute('aria-selected', String(active));
        t.className = active ? `emebet-tab ${TAB_ACTIVE}` : `emebet-tab ${TAB_IDLE}`;
      });
      panes.forEach((p) => {
        p.hidden = p.dataset.emebetPane !== id;
      });
    });
  });

  /* --- Emebet Academy 4-Way RBAC Diff Explorer --- */
  type RoleKey = 'instructor' | 'student' | 'admin';
  const ROLE_DEFAULTS: Record<RoleKey, Record<string, boolean>> = {
    instructor: { 'Extra quiz retries': true, 'Issue certificates': true, 'Approve payouts': false },
    student: { 'Extra quiz retries': false, 'Issue certificates': false, 'Approve payouts': false },
    admin: { 'Extra quiz retries': true, 'Issue certificates': true, 'Approve payouts': true }
  };
  const CAPS = [
    { key: 'Extra quiz retries', desc: 'Allow a student to retake a quiz beyond the normal limit' },
    { key: 'Issue certificates', desc: 'Publish a verifiable completion certificate for a student' },
    { key: 'Approve payouts', desc: 'Approve revenue payments for instructors' }
  ];

  let role: RoleKey = 'instructor';
  let version = 3;
  let grants: Record<string, boolean> = {};
  let denies: Record<string, boolean> = {};

  const rowsHost = document.getElementById('rbac-rows');
  const keyBadge = document.getElementById('rbac-redis-key');
  const logLine = document.getElementById('rbac-redis-log');
  const roleBtns = document.querySelectorAll<HTMLButtonElement>('[data-rbac-role]');
  const resetBtn = document.getElementById('rbac-reset');

  const renderRbac = (reason?: string) => {
    if (!rowsHost) return;
    rowsHost.textContent = '';

    CAPS.forEach((cap) => {
      const def = ROLE_DEFAULTS[role][cap.key];
      const grant = !!grants[cap.key];
      const deny = !!denies[cap.key];
      const effective = !deny && (def || grant);

      const card = document.createElement('div');
      card.className = 'rounded-xl border border-border bg-card p-3 space-y-2';

      const top = document.createElement('div');
      top.className = 'flex flex-wrap items-center justify-between gap-2';

      const info = document.createElement('div');
      const code = document.createElement('div');
      code.className = 'font-mono text-xs font-semibold text-foreground';
      code.textContent = cap.key;
      const sub = document.createElement('div');
      sub.className = 'text-[11px] text-muted-foreground';
      sub.textContent = cap.desc;
      info.append(code, sub);

      const badge = document.createElement('span');
      badge.className = effective
        ? 'rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-500'
        : 'rounded-full bg-rose-500/15 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-rose-500';
      badge.textContent = effective ? 'ALLOWED' : deny ? 'BLOCKED' : 'OFF';

      top.append(info, badge);

      const controls = document.createElement('div');
      controls.className = 'grid grid-cols-3 gap-1.5 text-[11px] font-mono';

      const defPill = document.createElement('div');
      defPill.className =
        'flex items-center justify-center rounded-md border border-border bg-secondary/40 px-2 py-1.5 text-muted-foreground';
      defPill.textContent = `Default: ${def ? 'On' : 'Off'}`;

      const grantBtn = document.createElement('button');
      grantBtn.type = 'button';
      grantBtn.className = grant
        ? 'cursor-pointer rounded-md border border-emerald-500/50 bg-emerald-500/15 px-2 py-1.5 font-medium text-emerald-500'
        : 'cursor-pointer rounded-md border border-border bg-background px-2 py-1.5 text-muted-foreground hover:bg-accent';
      grantBtn.textContent = grant ? 'Extra Allow: On' : 'Extra Allow: Off';
      grantBtn.addEventListener('click', () => {
        grants[cap.key] = !grants[cap.key];
        version++;
        renderRbac(`Updated to v${version} — extra permission toggled`);
      });

      const denyBtn = document.createElement('button');
      denyBtn.type = 'button';
      denyBtn.className = deny
        ? 'cursor-pointer rounded-md border border-rose-500/60 bg-rose-500/15 px-2 py-1.5 font-medium text-rose-500'
        : 'cursor-pointer rounded-md border border-border bg-background px-2 py-1.5 text-muted-foreground hover:bg-accent';
      denyBtn.textContent = deny ? 'Block: On' : 'Block: Off';
      denyBtn.addEventListener('click', () => {
        denies[cap.key] = !denies[cap.key];
        version++;
        renderRbac(`Updated to v${version} — blocking always wins`);
      });

      controls.append(defPill, grantBtn, denyBtn);
      card.append(top, controls);
      rowsHost.appendChild(card);
    });

    if (keyBadge) keyBadge.textContent = `Version ${version}`;
    if (logLine && reason) logLine.textContent = reason;
  };

  roleBtns.forEach((b) => {
    b.addEventListener('click', () => {
      role = (b.dataset.rbacRole as RoleKey) || 'instructor';
      grants = {};
      denies = {};
      version++;
      roleBtns.forEach((rb) => {
        const active = rb.dataset.rbacRole === role;
        rb.className = active
          ? 'rbac-role-btn cursor-pointer rounded-md border border-border border-b-2 border-b-amber-400 bg-white/[0.08] px-2.5 py-1 text-xs font-medium text-foreground'
          : 'rbac-role-btn cursor-pointer rounded-md border border-border bg-secondary/40 px-2.5 py-1 text-xs font-medium text-muted-foreground';
      });
      renderRbac(`Switched to ${role} · cache refreshed to v${version}`);
    });
  });

  resetBtn?.addEventListener('click', () => {
    grants = {};
    denies = {};
    version = 3;
    if (logLine) logLine.textContent = 'Pick a role or toggle an override to see who gets access.';
    renderRbac();
  });

  renderRbac();

  /* --- Enterprise Hiring Intake Tabs + Synthetic Formula v2.0 Sandbox --- */
  const intakeTabs = document.querySelectorAll<HTMLButtonElement>('[data-intake-tab]');
  const intakePanes = document.querySelectorAll<HTMLElement>('[data-intake-pane]');
  intakeTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const id = tab.dataset.intakeTab;
      intakeTabs.forEach((t) => {
        const active = t.dataset.intakeTab === id;
        t.setAttribute('aria-selected', String(active));
        t.className = active ? `intake-tab ${TAB_ACTIVE}` : `intake-tab ${TAB_IDLE}`;
      });
      intakePanes.forEach((p) => {
        p.hidden = p.dataset.intakePane !== id;
      });
    });
  });

  const SAMPLE_PROFILES = [
    { id: 'Profile A', role: 'Strong required skills, exact years', structured: 90, semantic: 66 },
    { id: 'Profile B', role: 'Balanced credentials + domain fit', structured: 78, semantic: 88 },
    { id: 'Profile C', role: 'Adjacent background, strong semantic match', structured: 62, semantic: 94 }
  ];
  const slider = document.getElementById('intake-weight-slider') as HTMLInputElement | null;
  const wStructEl = document.getElementById('intake-w-struct');
  const wSemEl = document.getElementById('intake-w-sem');
  const rankHost = document.getElementById('intake-rank-rows');
  const formulaReset = document.getElementById('intake-formula-reset');

  const renderIntakeRanks = () => {
    if (!slider || !rankHost) return;
    const ws = Number(slider.value);
    const wm = 100 - ws;
    if (wStructEl) wStructEl.textContent = `${ws}%`;
    if (wSemEl) wSemEl.textContent = `${wm}%`;

    const ranked = SAMPLE_PROFILES
      .map((p) => ({
        ...p,
        final: (p.structured * ws + p.semantic * wm) / 100
      }))
      .sort((a, b) => b.final - a.final || b.structured - a.structured);

    rankHost.textContent = '';
    ranked.forEach((p, idx) => {
      const row = document.createElement('div');
      row.className =
        'flex items-center justify-between gap-2 rounded-[8px] border border-border bg-card px-3 py-2 text-xs';

      const left = document.createElement('div');
      left.className = 'min-w-0';
      const title = document.createElement('div');
      title.className = 'font-medium text-foreground';
      title.textContent = `#${idx + 1} · ${p.id}`;
      const sub = document.createElement('div');
      sub.className = 'truncate text-[11px] text-muted-foreground';
      sub.textContent = `${p.role} (${p.structured} skills / ${p.semantic} fit)`;
      left.append(title, sub);

      const score = document.createElement('span');
      score.className =
        idx === 0
          ? 'shrink-0 rounded bg-amber-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-300 tabular-nums'
          : 'shrink-0 rounded bg-secondary px-2 py-0.5 font-mono text-[11px] text-muted-foreground tabular-nums';
      score.textContent = p.final.toFixed(1);

      row.append(left, score);
      rankHost.appendChild(row);
    });
  };

  slider?.addEventListener('input', renderIntakeRanks);
  formulaReset?.addEventListener('click', () => {
    if (slider) slider.value = '75';
    renderIntakeRanks();
  });
  renderIntakeRanks();

  /* --- HUKM Slide Switcher + 7-Step RAG Pipeline --- */
  const HUKM_SLIDES = [
    { src: '/projects/hukm-slide2.webp', caption: 'Bilingual Legal Resources (EN · አማ)' },
    { src: '/projects/hukm-slide1.webp', caption: 'Ask a Legal Question in Plain Language' }
  ];
  const hukmImg = document.getElementById('hukm-drawer-img') as HTMLImageElement | null;
  const hukmCap = document.getElementById('hukm-drawer-caption');
  const hukmSlideBtns = document.querySelectorAll<HTMLButtonElement>('[data-hukm-slide]');

  hukmSlideBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.hukmSlide || 0);
      const slide = HUKM_SLIDES[idx] || HUKM_SLIDES[0];
      if (hukmImg) hukmImg.src = slide.src;
      if (hukmCap) hukmCap.textContent = slide.caption;
      hukmSlideBtns.forEach((sb, i) => {
        sb.className =
          i === idx
            ? 'hukm-slide-btn cursor-pointer rounded-[6px] border border-border border-b-2 border-b-amber-400 bg-white/[0.08] px-2.5 py-1 text-xs font-medium text-foreground'
            : 'hukm-slide-btn cursor-pointer rounded-[6px] border border-border bg-secondary px-2.5 py-1 text-xs font-medium text-muted-foreground';
      });
    });
  });

  const RAG_STEPS = [
    { n: '01', label: 'Question', title: 'Read the Situation', detail: 'Accepts a plain-language legal scenario, removes personal details, and protects against spam.' },
    { n: '02', label: 'Understand', title: 'Grasp the Meaning', detail: 'Turns the question into a searchable meaning so similar legal terms are matched accurately.' },
    { n: '03', label: 'Search', title: 'Search the Law', detail: 'Finds the most relevant articles inside Ethiopia’s Criminal Code.' },
    { n: '04', label: 'Filter', title: 'Pick the Best Articles', detail: 'Removes duplicates and selects the clearest, most relevant laws to reference.' },
    { n: '05', label: 'Analyze', title: 'Structured Reasoning', detail: 'Breaks down what happened, possible defenses, and relevant penalties step by step.' },
    { n: '06', label: 'Cite', title: 'Cite Real Sources', detail: 'Links every statement back to the exact Criminal Code article with a confidence rating.' },
    { n: '07', label: 'Follow-Up', title: 'Continue the Chat', detail: 'Lets you ask follow-up questions while keeping track of the laws already found.' }
  ];

  const rail = document.getElementById('hukm-steps-rail');
  const detail = document.getElementById('hukm-step-detail');
  let activeStep = 0;

  const renderRag = () => {
    if (!rail || !detail) return;
    rail.textContent = '';
    RAG_STEPS.forEach((s, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className =
        i === activeStep
          ? 'cursor-pointer rounded-[8px] border border-border border-b-2 border-b-amber-400 bg-white/[0.08] py-1.5 text-center font-mono text-[11px] font-semibold text-foreground'
          : 'cursor-pointer rounded-[8px] border border-border bg-secondary/40 py-1.5 text-center font-mono text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground';
      b.textContent = s.n;
      b.title = s.title;
      b.addEventListener('click', () => {
        activeStep = i;
        renderRag();
      });
      rail.appendChild(b);
    });

    const cur = RAG_STEPS[activeStep];
    detail.textContent = '';
    const h = document.createElement('div');
    h.className = 'font-semibold text-foreground';
    h.textContent = `Step ${cur.n} · ${cur.title}`;
    const p = document.createElement('p');
    p.className = 'leading-relaxed text-muted-foreground';
    p.textContent = cur.detail;
    detail.append(h, p);
  };
  renderRag();
}

/* ==========================================================================
   6. CONTACT FORM VALIDATION & SUBMISSION
   ========================================================================== */
function initContactForm() {
  const form = document.getElementById('contact-form') as HTMLFormElement | null;
  if (!form) return;

  const endpoint = form.dataset.endpoint || '';
  const accessKey = form.dataset.accessKey || '';
  const fallbackEmail = form.dataset.fallbackEmail || 'samuelgirmakebenessa@gmail.com';
  const nameIn = document.getElementById('cf-name') as HTMLInputElement;
  const emailIn = document.getElementById('cf-email') as HTMLInputElement;
  const msgIn = document.getElementById('cf-message') as HTMLTextAreaElement;
  const submitBtn = document.getElementById('cf-submit') as HTMLButtonElement;
  const statusEl = document.getElementById('cf-status') as HTMLElement;

  const setErr = (input: HTMLElement, errId: string, msg: string) => {
    const errEl = document.getElementById(errId);
    if (!errEl) return;
    if (msg) {
      input.setAttribute('aria-invalid', 'true');
      errEl.textContent = msg;
      errEl.classList.remove('hidden');
    } else {
      input.removeAttribute('aria-invalid');
      errEl.textContent = '';
      errEl.classList.add('hidden');
    }
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const hp = (form.querySelector('input[name="website"]') as HTMLInputElement | null)?.value;
    if (hp) return;

    const name = nameIn.value.trim();
    const email = emailIn.value.trim();
    const message = msgIn.value.trim();
    const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

    setErr(nameIn, 'cf-name-err', name ? '' : 'Please enter your name.');
    setErr(emailIn, 'cf-email-err', emailValid ? '' : 'Please enter a valid email address.');
    setErr(msgIn, 'cf-message-err', message.length >= 4 ? '' : 'Please write a short message.');

    if (!name || !emailValid || message.length < 4) {
      statusEl.textContent = 'Please fix the highlighted fields.';
      return;
    }

    const submitLabel = submitBtn.querySelector('.send-label');
    submitBtn.disabled = true;
    submitBtn.dataset.state = 'sending';
    if (submitLabel) submitLabel.textContent = 'Sending…';
    statusEl.textContent = '';

    let sentOk = false;
    try {
      await sendPortfolioEmail({
        endpoint,
        accessKey,
        name,
        email,
        message,
        source: window.location.href
      });
      sentOk = true;
      form.reset();
      statusEl.textContent = 'Message sent! Thank you — Samuel will reply soon.';
    } catch (err) {
      console.warn('[Portfolio Contact]', err);
      statusEl.textContent = '';
      const span = document.createElement('span');
      span.textContent = 'Could not submit online. Email directly: ';
      const link = document.createElement('a');
      link.href = `mailto:${fallbackEmail}?subject=${encodeURIComponent(`Portfolio inquiry from ${name}`)}&body=${encodeURIComponent(`${message}\n\nFrom: ${email}`)}`;
      link.className = 'text-foreground underline decoration-white/30 underline-offset-4 hover:decoration-amber-400';
      link.textContent = fallbackEmail;
      statusEl.append(span, link);
    } finally {
      if (sentOk) {
        submitBtn.dataset.state = 'sent';
        if (submitLabel) submitLabel.textContent = 'Sent';
        window.setTimeout(() => {
          submitBtn.disabled = false;
          submitBtn.dataset.state = 'idle';
          if (submitLabel) submitLabel.textContent = 'Send Message';
        }, 2200);
      } else {
        submitBtn.disabled = false;
        submitBtn.dataset.state = 'idle';
        if (submitLabel) submitLabel.textContent = 'Send Message';
      }
    }
  });
}

/* Animate mailto / anchor send buttons on click (paper-plane flight) */
function initSendButtonLinks() {
  document.querySelectorAll<HTMLElement>('a[data-send-btn]').forEach((el) => {
    el.addEventListener('click', () => {
      if (el.dataset.state === 'sending') return;
      el.dataset.state = 'sending';
      window.setTimeout(() => {
        el.dataset.state = 'sent';
        window.setTimeout(() => {
          el.dataset.state = 'idle';
        }, 900);
      }, 420);
    });
  });
}

/* ==========================================================================
   7. BOTTOM-LEFT TOAST + ⌘K AI CONCIERGE PALETTE (XSS-SAFE DOM ONLY)
   ========================================================================== */
function initToastAndPalette() {
  const toast = document.getElementById('launch-toast');
  const toastDismiss = document.getElementById('launch-toast-dismiss');

  if (toast) {
    let dismissed = false;
    try {
      dismissed = sessionStorage.getItem('ai-toast-dismissed') === '1';
    } catch (_) {}

    if (!dismissed) {
      window.setTimeout(() => {
        toast.dataset.visible = 'true';
      }, 900);
    }

    toastDismiss?.addEventListener('click', (e) => {
      e.stopPropagation();
      toast.dataset.closing = 'true';
      toast.dataset.visible = 'false';
      try {
        sessionStorage.setItem('ai-toast-dismissed', '1');
      } catch (_) {}
    });
  }

  const backdrop = document.getElementById('palette-backdrop');
  const dialog = document.getElementById('palette-dialog');
  const closeBtn = document.getElementById('palette-close');
  const form = document.getElementById('palette-form') as HTMLFormElement | null;
  const input = document.getElementById('palette-input') as HTMLInputElement | null;
  const sendBtn = document.getElementById('palette-send') as HTMLButtonElement | null;
  const messagesEl = document.getElementById('palette-messages');
  const spotlightTrigger = document.querySelector<HTMLElement>('[data-spotlight-trigger]');
  if (!backdrop || !dialog || !closeBtn || !form || !input || !sendBtn || !messagesEl) return;

  const history: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  let lastFocused: HTMLElement | null = null;
  let busy = false;
  let isOpen = false;
  let spotlightLocked = false;
  let hoverTimer = 0;
  let closeTimer = 0;
  let pointerInDialog = false;
  let hasEnteredDialog = false;
  let pointerInTrigger = false;
  let openedAt = 0;
  let cooldownUntil = 0;
  let isScrolling = false;

  const isTouchLike = () => window.matchMedia('(hover: none), (pointer: coarse)').matches;

  const cancelHover = () => {
    if (hoverTimer) {
      window.clearTimeout(hoverTimer);
      hoverTimer = 0;
    }
  };

  const cancelClose = () => {
    if (closeTimer) {
      window.clearTimeout(closeTimer);
      closeTimer = 0;
    }
  };

  let activeTriggerEl: HTMLElement | null = spotlightTrigger;

  const genie = createGenieAnimator(backdrop, dialog, {
    openMs: 340,
    closeMs: 300,
    restCenterY: () =>
      backdrop.dataset.mode === 'spotlight'
        ? Math.min(window.innerHeight * 0.19, 148) + 34
        : window.innerHeight * 0.5
  });

  const beamWrap = document.getElementById('palette-input-beam');

  const openPalette = (mode: 'chat' | 'spotlight' = 'chat', lock = true, originEl?: HTMLElement | null) => {
    cancelHover();
    cancelClose();
    window.dispatchEvent(new CustomEvent('portfolio:close-overlays', { detail: { except: 'palette' } }));
    window.dispatchEvent(new CustomEvent('portfolio:close-popover'));

    const effectiveMode = history.length > 0 ? 'chat' : mode;
    if (originEl) activeTriggerEl = originEl;
    if (!isOpen) {
      lastFocused = document.activeElement as HTMLElement | null;
    }
    isOpen = true;
    openedAt = performance.now();
    hasEnteredDialog = false;
    spotlightLocked = lock || effectiveMode === 'chat';
    backdrop.dataset.mode = effectiveMode;
    genie.open(activeTriggerEl);
    window.setTimeout(() => {
      if (isOpen) input.focus({ preventScroll: true });
    }, 35);
  };

  const promoteToChat = () => {
    if (!isOpen) return;
    spotlightLocked = true;
    backdrop.dataset.mode = 'chat';
  };

  const closePalette = (restoreFocus = true, fromExplicitDismiss = false) => {
    cancelHover();
    cancelClose();
    if (!isOpen) return;
    isOpen = false;
    spotlightLocked = false;
    pointerInDialog = false;
    hasEnteredDialog = false;
    if (fromExplicitDismiss) cooldownUntil = performance.now() + 750;
    if (beamWrap) beamWrap.dataset.active = 'false';
    genie.close(activeTriggerEl);
    if (restoreFocus && lastFocused && typeof lastFocused.focus === 'function') {
      lastFocused.focus({ preventScroll: true });
    }
    lastFocused = null;
  };

  const scheduleSpotlightClose = (delay = 180) => {
    cancelClose();
    if (!isOpen || spotlightLocked || backdrop.dataset.mode !== 'spotlight') return;
    closeTimer = window.setTimeout(() => {
      closeTimer = 0;
      if (
        isOpen &&
        !spotlightLocked &&
        backdrop.dataset.mode === 'spotlight' &&
        !pointerInDialog &&
        input.value.trim().length === 0
      ) {
        closePalette(false, false);
      }
    }, delay);
  };

  document.querySelectorAll<HTMLElement>('[data-open-palette]').forEach((el) => {
    el.addEventListener('click', () => openPalette('chat', true, el));
  });

  const armSpotlightHover = () => {
    if (!spotlightTrigger || isOpen || isScrolling || hoverTimer) return;
    if (performance.now() < cooldownUntil) return;
    hoverTimer = window.setTimeout(() => {
      hoverTimer = 0;
      if (pointerInTrigger && !isScrolling && !isOpen && performance.now() >= cooldownUntil) {
        openPalette('spotlight', false, spotlightTrigger);
      }
    }, 110);
  };

  // Snappy 110ms hover-intent blurred macOS Spotlight input on Hero "Ask about me" button
  if (spotlightTrigger) {
    spotlightTrigger.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'touch' || isTouchLike()) return;
      pointerInTrigger = true;
      cancelClose();
      armSpotlightHover();
    });

    spotlightTrigger.addEventListener('pointerleave', () => {
      pointerInTrigger = false;
      cancelHover();
    });
  }

  dialog.addEventListener('pointerenter', () => {
    pointerInDialog = true;
    hasEnteredDialog = true;
    cancelClose();
  });

  dialog.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'touch' || isTouchLike()) return;
    pointerInDialog = false;
    if (isOpen && backdrop.dataset.mode === 'spotlight' && !spotlightLocked && hasEnteredDialog) {
      scheduleSpotlightClose(180);
    }
  });

  // If user hovered open and moves cursor away on the backdrop without entering the input bar, close gently
  backdrop.addEventListener('pointermove', (e) => {
    if (!isOpen || spotlightLocked || backdrop.dataset.mode !== 'spotlight') return;
    if (e.pointerType === 'touch' || isTouchLike() || pointerInDialog) return;
    if (performance.now() - openedAt < 280) return;
    if (spotlightTrigger) {
      const tr = spotlightTrigger.getBoundingClientRect();
      const pad = 28;
      const nearTrigger =
        e.clientX >= tr.left - pad &&
        e.clientX <= tr.right + pad &&
        e.clientY >= tr.top - pad &&
        e.clientY <= tr.bottom + pad;
      if (nearTrigger) {
        cancelClose();
        return;
      }
    }
    const dr = dialog.getBoundingClientRect();
    const nearDialog =
      e.clientX >= dr.left - 24 &&
      e.clientX <= dr.right + 24 &&
      e.clientY >= dr.top - 24 &&
      e.clientY <= dr.bottom + 24;
    if (nearDialog) {
      cancelClose();
      return;
    }
    if (!closeTimer) scheduleSpotlightClose(180);
  });

  // Prevent background page scroll when wheeling over the blurred backdrop (zero layout reflow!)
  backdrop.addEventListener(
    'wheel',
    (e) => {
      if (isOpen && e.target === backdrop) e.preventDefault();
    },
    { passive: false }
  );

  // Lock Spotlight open the instant user clicks inside or types a character
  dialog.addEventListener('pointerdown', () => {
    if (isOpen) spotlightLocked = true;
  });
  input.addEventListener('input', () => {
    if (isOpen && input.value.length > 0) spotlightLocked = true;
  });

  window.addEventListener('portfolio:open-palette', () => openPalette('chat', true));
  window.addEventListener('portfolio:close-overlays', (ev) => {
    const except = (ev as CustomEvent<{ except?: string }>).detail?.except;
    if (except !== 'palette' && isOpen) closePalette(false, false);
  });
  window.addEventListener('portfolio:scroll-state', (ev) => {
    isScrolling = Boolean((ev as CustomEvent<{ scrolling?: boolean }>).detail?.scrolling);
    if (isScrolling) {
      cancelHover();
    } else if (pointerInTrigger && !isOpen) {
      armSpotlightHover();
    }
  });

  closeBtn.addEventListener('click', () => closePalette(true, true));
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closePalette(true, true);
  });

  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (!isOpen) openPalette('chat', true);
      else closePalette(true, true);
    } else if (e.key === 'Escape' && isOpen) {
      e.preventDefault();
      closePalette(true, true);
    }
  });

  document.querySelectorAll<HTMLButtonElement>('[data-quick-jump]').forEach((b) => {
    b.addEventListener('click', () => {
      const target = b.dataset.quickJump;
      closePalette(false);
      if (target) document.querySelector(target)?.scrollIntoView({ behavior: 'smooth' });
    });
  });

  const appendBubble = (role: 'user' | 'assistant', text: string) => {
    const div = document.createElement('div');
    div.className =
      role === 'user'
        ? 'ml-auto w-fit max-w-[85%] rounded-xl bg-primary px-3.5 py-2 text-xs leading-relaxed text-primary-foreground whitespace-pre-wrap'
        : 'mr-auto w-fit max-w-[90%] rounded-xl border border-border bg-secondary/50 px-3.5 py-2.5 text-xs leading-relaxed text-foreground whitespace-pre-wrap';
    div.textContent = text;
    messagesEl.appendChild(div);
    messagesEl.scrollTop = messagesEl.scrollHeight;
    return div;
  };

  const contactEndpoint = backdrop.dataset.contactEndpoint || '';
  const contactKey = backdrop.dataset.contactKey || '';
  const fallbackEmail = backdrop.dataset.fallbackEmail || 'samuelgirmakebenessa@gmail.com';
  let assistantReplyCount = 0;

  const mountComposerIfNeeded = (draft: ComposeDraft | null) => {
    if (!draft || !contactEndpoint) return;
    messagesEl.querySelectorAll('[data-ai-composer="true"]').forEach((el) => el.remove());
    const composer = createInChatComposer({
      draft,
      endpoint: contactEndpoint,
      accessKey: contactKey,
      fallbackEmail,
      onSent: (summary) => {
        history.push({ role: 'assistant', content: summary });
        messagesEl.scrollTop = messagesEl.scrollHeight;
      }
    });
    messagesEl.appendChild(composer);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  };

  const ask = async (question: string) => {
    const trimmed = question.trim();
    if (!trimmed || busy) return;
    promoteToChat();
    busy = true;
    if (beamWrap) beamWrap.dataset.active = 'true';
    sendBtn.disabled = true;
    sendBtn.dataset.state = 'sending';
    input.value = '';
    document.getElementById('palette-starters')?.classList.add('hidden');

    appendBubble('user', trimmed);
    history.push({ role: 'user', content: trimmed });

    const userIntentDraft = detectUserMessageIntent(trimmed);

    // Lazy-load ThinkingOrb chunk only when user submits a question (keeps FCP bundle tiny)
    const pending = document.createElement('div');
    pending.className =
      'mr-auto w-fit max-w-[90%] rounded-xl border border-border bg-secondary/50 px-3.5 py-2.5 text-xs leading-relaxed text-foreground whitespace-pre-wrap';
    pending.setAttribute('role', 'status');
    pending.setAttribute('aria-live', 'polite');

    const thinkingRow = document.createElement('div');
    thinkingRow.className = 'inline-flex items-center gap-2 text-muted-foreground';
    const label = document.createElement('span');
    label.textContent = 'Thinking…';
    thinkingRow.append(label);
    pending.appendChild(thinkingRow);
    messagesEl.appendChild(pending);
    messagesEl.scrollTop = messagesEl.scrollHeight;

    const orbState: { stop: (() => void) | null; done: boolean } = {
      stop: null,
      done: false
    };
    import('./thinking-orb')
      .then(({ mountThinkingOrb }) => {
        if (orbState.done || !thinkingRow.isConnected) return;
        const orb = mountThinkingOrb('searching', 20);
        orbState.stop = orb.stop;
        thinkingRow.prepend(orb.canvas);
      })
      .catch(() => {});

    let finalReplyText = '';
    let finalComposeDraft: ComposeDraft | null = null;

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: history.slice(-8) })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (typeof data?.content === 'string' && data.content.trim()) {
        const parsed = parseAssistantAction(data.content);
        finalReplyText = parsed.text;
        finalComposeDraft = mergeDrafts(parsed.composeDraft, userIntentDraft);
      } else {
        const fallback = buildLocalFallbackReply(trimmed, assistantReplyCount);
        finalReplyText = fallback.text;
        finalComposeDraft = mergeDrafts(fallback.composeDraft, userIntentDraft);
      }
    } catch {
      const fallback = buildLocalFallbackReply(trimmed, assistantReplyCount);
      finalReplyText = fallback.text;
      finalComposeDraft = mergeDrafts(fallback.composeDraft, userIntentDraft);
    } finally {
      orbState.done = true;
      orbState.stop?.();
      pending.textContent = finalReplyText;
      history.push({ role: 'assistant', content: finalReplyText });
      assistantReplyCount += 1;
      mountComposerIfNeeded(finalComposeDraft);
      busy = false;
      if (beamWrap) beamWrap.dataset.active = 'false';
      sendBtn.disabled = false;
      sendBtn.dataset.state = 'idle';
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    ask(input.value);
  });

  document.querySelectorAll<HTMLButtonElement>('[data-starter]').forEach((b) => {
    b.addEventListener('click', () => {
      if (b.dataset.starter) ask(b.dataset.starter);
    });
  });
}

function lazyInitFooterTopography() {
  const footer = document.getElementById('footer-topography');
  if (!footer) return;

  const perf = getPerfProfile();
  if (perf.isConstrained || perf.saveData) {
    footer.dataset.fallback = 'true';
    return;
  }

  let loaded = false;
  let modPromise: Promise<typeof import('./topography')> | null = null;
  const preload = () => {
    if (!modPromise) modPromise = import('./topography');
    return modPromise;
  };

  const mount = () => {
    if (loaded) return;
    loaded = true;
    preload()
      .then(({ initFooterTopography }) => {
        runWhenScrollIdle(() => initFooterTopography());
      })
      .catch(() => {
        footer.dataset.fallback = 'true';
      });
  };

  const load = (immediate = false) => {
    if (loaded) return;
    preload();
    if (immediate) {
      mount();
      return;
    }
    runWhenScrollIdle(() => {
      const ric = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
      if (typeof ric === 'function') {
        ric(mount, { timeout: 600 });
      } else {
        window.setTimeout(mount, 0);
      }
    });
  };

  if (!('IntersectionObserver' in window)) {
    load(true);
    return;
  }

  const io = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        io.disconnect();
        const dist = footer.getBoundingClientRect().top - window.innerHeight;
        load(dist < 180);
      }
    },
    { rootMargin: '420px 0px' }
  );
  io.observe(footer);

  // Preload the tiny Topography JS chunk while idle, and compile WebGL2 shaders
  // ONLY after genuine idle so scrolling never hitches.
  let idleTimer = 0;
  if (!perf.slowNetwork && !perf.isLowPower) {
    const warm = () => {
      if (loaded || userScrolling) return;
      preload();
      runWhenScrollIdle(() => {
        if (loaded) return;
        io.disconnect();
        load(false);
      });
    };
    const scheduleWarm = () => {
      idleTimer = window.setTimeout(warm, 2600);
    };
    if (document.readyState === 'complete') scheduleWarm();
    else window.addEventListener('load', scheduleWarm, { once: true });
  }

  window.addEventListener(
    'pagehide',
    () => {
      if (idleTimer) window.clearTimeout(idleTimer);
      io.disconnect();
    },
    { once: true }
  );
}

/* ==========================================================================
   LAZY 3D: Seizure Safety System procedural exploded armband preview
   ========================================================================== */
function lazyInitSeizureArmband() {
  const root = document.querySelector<HTMLElement>('[data-seizure-preview]');
  if (!root) return;

  const fallback = () => {
    root.dataset.mode = 'fallback';
  };

  const perf = getPerfProfile();
  const isLowEnd = perf.lowCores && perf.lowMemory;
  if (
    perf.reducedMotion ||
    perf.isConstrained ||
    perf.saveData ||
    perf.slowNetwork ||
    isLowEnd ||
    typeof WebGL2RenderingContext === 'undefined'
  ) {
    fallback();
    return;
  }

  let started = false;
  let mounted = false;
  let disposedPage = false;
  let handleRef: import('./seizure/scene').ArmbandSceneHandle | null = null;
  let sceneMod: typeof import('./seizure/scene') | null = null;

  const tryMountIfNear = () => {
    if (disposedPage || mounted || !sceneMod) return;
    const rect = root.getBoundingClientRect();
    const nearViewport = rect.bottom > -240 && rect.top < window.innerHeight + 240;
    if (!nearViewport) return;
    mounted = true;
    io.disconnect();
    try {
      handleRef = sceneMod.mountSeizureArmband(root, () => {
        handleRef = null;
      });
    } catch {
      fallback();
    }
  };

  window.addEventListener('portfolio:seizure-modal', (ev) => {
    const modalOpen = Boolean((ev as CustomEvent<{ open?: boolean }>).detail?.open);
    handleRef?.setExternalPause(modalOpen);
  });

  const load = () => {
    if (mounted) return;
    if (sceneMod) {
      runWhenScrollIdle(tryMountIfNear);
      return;
    }
    if (started) return;
    started = true;
    // Fetch Three.js chunk only once scroll pauses (avoiding synchronous 618 KB JS parse mid-scroll!)
    runWhenScrollIdle(() => {
      if (disposedPage || mounted) return;
      import('./seizure/scene')
        .then((mod) => {
          sceneMod = mod;
          if (!disposedPage) runWhenScrollIdle(tryMountIfNear);
        })
        .catch(() => {
          fallback();
        });
    });
  };

  if (!('IntersectionObserver' in window)) {
    load();
    return;
  }

  const io = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        load();
      }
    },
    { rootMargin: '220px 0px' }
  );
  io.observe(root);
  window.addEventListener(
    'pagehide',
    (e) => {
      if (e.persisted) return; // keep the 3D scene alive for bfcache restores
      disposedPage = true;
      io.disconnect();
      handleRef?.dispose();
      handleRef = null;
    },
    { once: true }
  );
}

document.addEventListener('DOMContentLoaded', () => {
  // Unregister any legacy Service Worker that could pin stale HTML/JS on mobile browsers
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => regs.forEach((r) => r.unregister()))
      .catch(() => {});
  }
  applyPerfDataset();
  initScrollActivityCoordinator();
  initSectionIndex();
  initCopyEmail();
  initAccordions();
  initProjectDrawers();
  initContactForm();
  initSendButtonLinks();
  initToastAndPalette();
  initSocialPopover();
  initSkillsTracer();
  initMagnetButtons();
  initDynamicCards();
  initCountUps();
  initHeatmapTooltips();
  initLiveGitHubActivity();
  initCredentialDialog();
  initSeizureModal();
  initCvModal();
  initFlickeringGrids();
  initHalftoneFields();
  lazyInitFooterTopography();
  lazyInitSeizureArmband();
  initScrollAnimations();
  initScrollZigZag();
});
