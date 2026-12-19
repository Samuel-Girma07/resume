/**
 * Shared Morphing Social Hover Popover (dvinci.tech GitHub / LinkedIn / Email cards)
 * - Single top-level fixed container eliminates stacking-context clipping from .blur-fade
 * - Smooth directional horizontal slide when moving across GitHub <-> LinkedIn <-> Email
 * - 160ms close grace + top hover bridge prevents accidental closes while moving into card
 * - Keyboard focus & mobile touch tap support
 */

const ORDER: Record<string, number> = {
  github: 0,
  linkedin: 1,
  email: 2
};

export function initSocialPopover(): void {
  const popover = document.getElementById('social-popover');
  const closeBtn = document.getElementById('social-popover-close');
  const triggers = [...document.querySelectorAll<HTMLElement>('[data-popover-trigger]')];
  if (!popover || !triggers.length) return;

  const panels = new Map<string, HTMLElement>();
  popover.querySelectorAll<HTMLElement>('[data-popover-panel]').forEach((p) => {
    const key = p.dataset.popoverPanel;
    if (key) panels.set(key, p);
  });

  const isTouch = () => window.matchMedia('(hover: none), (pointer: coarse)').matches;
  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let activeKey: string | null = null;
  let activeTrigger: HTMLElement | null = null;
  let closeTimer = 0;

  const cancelClose = () => {
    if (closeTimer) {
      window.clearTimeout(closeTimer);
      closeTimer = 0;
    }
  };

  const positionTo = (trigger: HTMLElement) => {
    const rect = trigger.getBoundingClientRect();
    const popW = Math.min(308, window.innerWidth - 24);
    const idealX = rect.left + rect.width / 2 - popW / 2;
    const clampedX = Math.max(12, Math.min(window.innerWidth - popW - 12, idealX));
    const y = Math.min(window.innerHeight - 360, rect.bottom + 10);
    popover.style.setProperty('--pop-x', `${Math.round(clampedX)}px`);
    popover.style.setProperty('--pop-y', `${Math.max(12, Math.round(y))}px`);
  };

  const syncAria = (currentKey: string | null) => {
    triggers.forEach((t) => {
      const match = t.dataset.popoverTrigger === currentKey;
      t.setAttribute('aria-expanded', String(match));
      t.dataset.popoverActive = String(match);
    });
  };

  const show = (key: string, trigger: HTMLElement) => {
    cancelClose();
    const panel = panels.get(key);
    if (!panel) return;

    const prevKey = activeKey;
    const prevIdx = prevKey ? ORDER[prevKey] ?? 0 : -1;
    const nextIdx = ORDER[key] ?? 0;

    panels.forEach((p, k) => {
      p.hidden = k !== key;
      p.classList.remove('pop-slide-right', 'pop-slide-left');
    });

    if (prevKey && prevKey !== key && !reducedMotion()) {
      panel.classList.add(nextIdx > prevIdx ? 'pop-slide-right' : 'pop-slide-left');
    }

    positionTo(trigger);
    activeKey = key;
    activeTrigger = trigger;
    popover.dataset.open = 'true';
    syncAria(key);

    if (closeBtn) {
      closeBtn.classList.toggle('hidden', !isTouch());
      closeBtn.classList.toggle('inline-flex', isTouch());
    }
  };

  const hide = () => {
    cancelClose();
    activeKey = null;
    activeTrigger = null;
    popover.dataset.open = 'false';
    syncAria(null);
  };

  const scheduleClose = (delay = 170) => {
    cancelClose();
    closeTimer = window.setTimeout(hide, delay);
  };

  triggers.forEach((trigger) => {
    const key = trigger.dataset.popoverTrigger;
    if (!key) return;

    trigger.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'touch') return;
      show(key, trigger);
    });

    trigger.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'touch') return;
      scheduleClose(170);
    });

    trigger.addEventListener('focus', () => {
      if (!isTouch()) show(key, trigger);
    });

    trigger.addEventListener('blur', () => {
      scheduleClose(170);
    });

    // Mobile/touch: first tap previews the rich card; second tap / card CTA follows link
    trigger.addEventListener('click', (e) => {
      if (isTouch() && activeKey !== key) {
        e.preventDefault();
        show(key, trigger);
      }
    });
  });

  popover.addEventListener('pointerenter', cancelClose);
  popover.addEventListener('pointerleave', () => scheduleClose(150));
  popover.addEventListener('focusin', cancelClose);
  popover.addEventListener('focusout', () => scheduleClose(170));

  closeBtn?.addEventListener('click', hide);

  const ac = new AbortController();
  const { signal } = ac;

  document.addEventListener('click', (e) => {
    if (!activeKey) return;
    const target = e.target as Node;
    if (popover.contains(target)) return;
    if (triggers.some((t) => t.contains(target))) return;
    hide();
  }, { signal });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && activeKey) {
      const prev = activeTrigger;
      hide();
      prev?.focus();
    }
  }, { signal });

  window.addEventListener(
    'scroll',
    () => {
      if (activeKey && activeTrigger) {
        const rect = activeTrigger.getBoundingClientRect();
        if (rect.bottom < 0 || rect.top > window.innerHeight) hide();
        else positionTo(activeTrigger);
      }
    },
    { passive: true, signal }
  );

  window.addEventListener(
    'resize',
    () => {
      if (activeKey && activeTrigger) positionTo(activeTrigger);
    },
    { passive: true, signal }
  );

  window.addEventListener('portfolio:close-popover', hide, { signal });
  window.addEventListener('pagehide', () => {
    cancelClose();
    ac.abort();
  }, { once: true });
}
