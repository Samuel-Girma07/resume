/**
 * Hero Resume Button — Fast macOS-Zoom Windowed CV Preview Modal
 * - Instant inline CV sheet (zero iframe, zero network fetch, zero loading spinner!)
 * - Crisp 110ms hover-intent opens smoothly out of the Resume button coordinates
 * - Zero body overflow reflow (uses overscroll-contain + backdrop wheel guard) for locked 60fps
 * - Clicking the Resume button still downloads Samuel_Girma_CV.pdf directly
 */

import { createGenieAnimator } from './genie';

export function initCvModal(): void {
  const trigger = document.querySelector<HTMLElement>('[data-cv-preview-trigger]');
  const backdrop = document.getElementById('cv-modal-backdrop');
  const dialog = document.getElementById('cv-modal-dialog');
  const closeBtn = document.getElementById('cv-modal-close');
  const printBtn = document.getElementById('cv-modal-print');
  const scrollArea = document.getElementById('cv-modal-scroll');

  if (!trigger || !backdrop || !dialog) return;

  let isOpen = false;
  let hoverTimer = 0;
  let closeTimer = 0;
  let isScrolling = false;
  let pointerInDialog = false;
  let hasEnteredDialog = false;
  let pointerInTrigger = false;
  let openedAt = 0;
  let cooldownUntil = 0;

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

  const genie = createGenieAnimator(backdrop, dialog, { openMs: 340, closeMs: 300 });

  const openModal = () => {
    cancelHover();
    cancelClose();
    if (isOpen) return;

    window.dispatchEvent(new CustomEvent('portfolio:close-overlays', { detail: { except: 'cv' } }));
    window.dispatchEvent(new CustomEvent('portfolio:close-popover'));

    isOpen = true;
    openedAt = performance.now();
    hasEnteredDialog = false;
    if (scrollArea) scrollArea.scrollTop = 0;
    genie.open(trigger);
  };

  const closeModal = (restoreFocus = false, fromExplicitDismiss = false) => {
    cancelHover();
    cancelClose();
    if (!isOpen) return;

    isOpen = false;
    pointerInDialog = false;
    hasEnteredDialog = false;
    if (fromExplicitDismiss) cooldownUntil = performance.now() + 750;
    genie.close(trigger);

    if (restoreFocus) {
      trigger.focus({ preventScroll: true });
    }
  };

  const scheduleIdleClose = (delay = 180) => {
    cancelClose();
    if (!isOpen) return;
    closeTimer = window.setTimeout(() => {
      closeTimer = 0;
      if (isOpen && !pointerInDialog && !pointerInTrigger) {
        closeModal(false, false);
      }
    }, delay);
  };

  const armHoverOpen = () => {
    if (isOpen || isScrolling || hoverTimer) return;
    if (performance.now() < cooldownUntil) return;
    hoverTimer = window.setTimeout(() => {
      hoverTimer = 0;
      if (pointerInTrigger && !isScrolling && !isOpen && performance.now() >= cooldownUntil) {
        openModal();
      }
    }, 110);
  };

  // Snappy 110ms hover-intent on Hero Resume button (desktop fine pointer only)
  trigger.addEventListener('pointerenter', (e) => {
    if (e.pointerType === 'touch' || isTouchLike()) return;
    pointerInTrigger = true;
    cancelClose();
    armHoverOpen();
  });

  trigger.addEventListener('pointerleave', () => {
    pointerInTrigger = false;
    cancelHover();
  });

  // Clicking Resume downloads the PDF directly without opening the preview modal
  trigger.addEventListener('click', () => {
    cancelHover();
    if (isOpen) closeModal(false, true);
  });

  dialog.addEventListener('pointerenter', () => {
    pointerInDialog = true;
    hasEnteredDialog = true;
    cancelClose();
  });

  dialog.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'touch' || isTouchLike()) return;
    pointerInDialog = false;
    if (hasEnteredDialog) scheduleIdleClose(180);
  });

  backdrop.addEventListener('pointermove', (e) => {
    if (!isOpen || e.pointerType === 'touch' || isTouchLike() || pointerInDialog) return;
    if (performance.now() - openedAt < 280) return;
    const dr = dialog.getBoundingClientRect();
    const nearDialog =
      e.clientX >= dr.left - 16 &&
      e.clientX <= dr.right + 16 &&
      e.clientY >= dr.top - 16 &&
      e.clientY <= dr.bottom + 16;
    if (nearDialog) {
      cancelClose();
      return;
    }
    if (!closeTimer) scheduleIdleClose(180);
  });

  // Prevent background page scroll when wheeling over the blurred backdrop (zero layout reflow!)
  backdrop.addEventListener(
    'wheel',
    (e) => {
      if (isOpen && e.target === backdrop) e.preventDefault();
    },
    { passive: false }
  );

  // Print the inline CV sheet cleanly using dedicated @media print isolation
  printBtn?.addEventListener('click', () => {
    document.documentElement.dataset.printCv = 'true';
    const cleanup = () => {
      delete document.documentElement.dataset.printCv;
    };
    window.addEventListener('afterprint', cleanup, { once: true });
    window.print();
    window.setTimeout(cleanup, 1200);
  });

  closeBtn?.addEventListener('click', () => closeModal(true, true));
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeModal(true, true);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen) {
      e.preventDefault();
      closeModal(true, true);
    }
  });

  window.addEventListener('portfolio:scroll-state', (ev) => {
    isScrolling = Boolean((ev as CustomEvent<{ scrolling?: boolean }>).detail?.scrolling);
    if (isScrolling) {
      cancelHover();
    } else if (pointerInTrigger && !isOpen) {
      armHoverOpen();
    }
  });

  window.addEventListener('portfolio:close-overlays', (ev) => {
    const except = (ev as CustomEvent<{ except?: string }>).detail?.except;
    if (except !== 'cv' && isOpen) closeModal(false, false);
  });
}
