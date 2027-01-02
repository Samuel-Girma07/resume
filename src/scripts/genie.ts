/**
 * Shared macOS Dock Scale / Glide controller for modal windows & Spotlight popups.
 * - 100% GPU compositor-thread `transform` + `opacity` ONLY (zero `clip-path`, zero layout thrash).
 * - Computes exact 1:1 pixel vector & proportional collapsed scale from dialog rest box to trigger
 *   center so the intact rounded window physically glides out of and straight back into the trigger.
 * - Keeps the window solid (`opacity: 1`) across ~85%+ of its physical travel and only tucks opacity
 *   down right at trigger entry/exit.
 * - Smoothly mid-flight interruptible via Web Animations API (`Element.animate`) live-state sampling.
 */

export interface GenieAnimator {
  open: (triggerEl?: HTMLElement | null) => void;
  close: (triggerEl?: HTMLElement | null, onClosed?: () => void) => void;
  updateVector: (triggerEl?: HTMLElement | null) => void;
  cancel: () => void;
}

interface GenieVector {
  dx: number;
  dy: number;
  scale: number;
}

type AnimState = 'closed' | 'opening' | 'open' | 'closing';

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

const OPEN_EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';
const OPEN_EASE_LOW = 'cubic-bezier(0.22, 1, 0.36, 1)';
const CLOSE_EASE = 'cubic-bezier(0.4, 0, 0.2, 1)';
const IDENTITY_TRANSFORM = 'translate3d(0px, 0px, 0px) scale(1)';

export function createGenieAnimator(
  backdrop: HTMLElement,
  dialog: HTMLElement,
  options?: {
    openMs?: number;
    closeMs?: number;
    restCenterY?: () => number;
  }
): GenieAnimator {
  const openMs = options?.openMs ?? 340;
  const closeMs = options?.closeMs ?? 300;
  let state: AnimState = 'closed';
  let activeAnim: Animation | null = null;
  let fallbackTimer = 0;
  let activeToken = 0;

  const isReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isLowPerf = () => document.documentElement.dataset.perf === 'low';

  const clearTimer = () => {
    if (fallbackTimer) {
      window.clearTimeout(fallbackTimer);
      fallbackTimer = 0;
    }
  };

  const stopActiveAnim = () => {
    if (activeAnim) {
      activeAnim.onfinish = null;
      try {
        activeAnim.cancel();
      } catch {
        /* best-effort WAAPI cleanup */
      }
      activeAnim = null;
    }
  };

  const cancel = () => {
    activeToken += 1;
    clearTimer();
    stopActiveAnim();
  };

  const computeVector = (triggerEl?: HTMLElement | null): GenieVector => {
    const sameParent = dialog.offsetParent === backdrop;
    const restW = dialog.offsetWidth || Math.min(window.innerWidth * 0.9, 640);
    const restH = dialog.offsetHeight || Math.min(window.innerHeight * 0.7, 480);
    const restCx = sameParent ? dialog.offsetLeft + restW * 0.5 : window.innerWidth * 0.5;
    const restCy =
      sameParent && dialog.offsetHeight > 0
        ? dialog.offsetTop + restH * 0.5
        : options?.restCenterY
          ? options.restCenterY()
          : window.innerHeight * 0.5;

    if (!triggerEl) {
      return { dx: 0, dy: 28, scale: 0.9 };
    }

    const tr = triggerEl.getBoundingClientRect();
    if (tr.width === 0 && tr.height === 0) {
      return { dx: 0, dy: 28, scale: 0.9 };
    }

    // If trigger is scrolled far outside the viewport (e.g. Cmd/Ctrl+K from footer),
    // glide smoothly near center instead of shooting thousands of pixels off-screen.
    if (tr.bottom < -80 || tr.top > window.innerHeight + 80) {
      return { dx: 0, dy: tr.bottom < 0 ? -44 : 44, scale: 0.88 };
    }

    const tcx = tr.left + tr.width * 0.5;
    const tcy = tr.top + tr.height * 0.5;
    const dx = Math.round(tcx - restCx);
    const dy = Math.round(tcy - restCy);

    const rw = tr.width / Math.max(1, restW);
    const rh = tr.height / Math.max(1, restH);
    const scale = Number(clamp(Math.min(rw, rh * 1.35), 0.08, 0.2).toFixed(3));

    return { dx, dy, scale };
  };

  const applyVectorVars = (v: GenieVector): GenieVector => {
    dialog.style.setProperty('--genie-tx', `${v.dx}px`);
    dialog.style.setProperty('--genie-ty', `${v.dy}px`);
    dialog.style.setProperty('--genie-scale', String(v.scale));
    dialog.dataset.genieDir = v.dy >= -12 ? 'down' : 'up';
    return v;
  };

  const updateVector = (triggerEl?: HTMLElement | null) => {
    applyVectorVars(computeVector(triggerEl));
  };

  const sampleLiveState = (): { transform: string; opacity: number; progress: number } | null => {
    if (!activeAnim) return null;
    const cs = window.getComputedStyle(dialog);
    const transform =
      cs.transform && cs.transform !== 'none' ? cs.transform : IDENTITY_TRANSFORM;
    const rawOpacity = Number.parseFloat(cs.opacity);
    const opacity = Number.isFinite(rawOpacity) ? clamp(rawOpacity, 0, 1) : 1;
    const rawProgress = activeAnim.effect?.getComputedTiming().progress;
    const progress =
      typeof rawProgress === 'number' && Number.isFinite(rawProgress)
        ? clamp(rawProgress, 0, 1)
        : 0.5;
    return { transform, opacity, progress };
  };

  const open = (triggerEl?: HTMLElement | null) => {
    if (state === 'open' && !activeAnim) {
      backdrop.setAttribute('aria-hidden', 'false');
      backdrop.dataset.open = 'true';
      backdrop.dataset.anim = 'open';
      return;
    }

    const prevState = state;
    const live = prevState === 'closing' || prevState === 'opening' ? sampleLiveState() : null;
    cancel();

    const vec = applyVectorVars(computeVector(triggerEl));
    backdrop.setAttribute('aria-hidden', 'false');
    backdrop.dataset.open = 'true';

    if (isReducedMotion() || typeof dialog.animate !== 'function') {
      state = 'open';
      backdrop.style.removeProperty('--genie-backdrop-ms');
      backdrop.dataset.anim = 'open';
      return;
    }

    const lowPerf = isLowPerf();
    const fullMs = lowPerf ? Math.min(openMs, 210) : openMs;
    const duration = live
      ? Math.round(
          fullMs * clamp(prevState === 'closing' ? live.progress : 1 - live.progress, 0.42, 1)
        )
      : fullMs;

    const collapsedTransform = `translate3d(${vec.dx}px, ${vec.dy}px, 0px) scale(${vec.scale})`;
    const fromTransform = live ? live.transform : collapsedTransform;
    const fromOpacity = live ? live.opacity : 0;
    const ease = lowPerf ? OPEN_EASE_LOW : OPEN_EASE;

    // Reach full solid opacity in the first ~12% as the window emerges from the trigger
    const keyframes: Keyframe[] =
      fromOpacity >= 0.98
        ? [
            { transform: fromTransform, opacity: fromOpacity, offset: 0, easing: ease },
            { transform: IDENTITY_TRANSFORM, opacity: 1, offset: 1 }
          ]
        : [
            { transform: fromTransform, opacity: fromOpacity, offset: 0, easing: ease },
            { opacity: 1, offset: 0.12, easing: 'linear' },
            { transform: IDENTITY_TRANSFORM, opacity: 1, offset: 1 }
          ];

    state = 'opening';
    const token = activeToken;
    backdrop.style.setProperty('--genie-backdrop-ms', `${Math.max(120, Math.round(duration * 0.68))}ms`);
    backdrop.dataset.anim = 'opening';

    const anim = dialog.animate(keyframes, {
      duration,
      fill: 'both'
    });
    activeAnim = anim;

    const finishOpen = () => {
      if (token !== activeToken) return;
      clearTimer();
      state = 'open';
      backdrop.dataset.anim = 'open';
      if (activeAnim === anim) {
        anim.onfinish = null;
        try {
          anim.cancel();
        } catch {
          /* best-effort cleanup */
        }
        activeAnim = null;
      }
    };

    anim.onfinish = finishOpen;
    fallbackTimer = window.setTimeout(finishOpen, duration + 200);
  };

  const close = (triggerEl?: HTMLElement | null, onClosed?: () => void) => {
    if (state === 'closed' && !activeAnim) {
      backdrop.dataset.open = 'false';
      backdrop.setAttribute('aria-hidden', 'true');
      backdrop.dataset.anim = 'closed';
      onClosed?.();
      return;
    }

    const prevState = state;
    const live = prevState === 'opening' || prevState === 'closing' ? sampleLiveState() : null;
    cancel();

    const vec = applyVectorVars(computeVector(triggerEl));
    backdrop.dataset.open = 'false';
    backdrop.setAttribute('aria-hidden', 'true');

    if (isReducedMotion() || typeof dialog.animate !== 'function') {
      state = 'closed';
      backdrop.style.removeProperty('--genie-backdrop-ms');
      backdrop.dataset.anim = 'closed';
      onClosed?.();
      return;
    }

    const lowPerf = isLowPerf();
    const fullMs = lowPerf ? Math.min(closeMs, 190) : closeMs;
    const duration = live
      ? Math.round(
          fullMs * clamp(prevState === 'opening' ? live.progress : 1 - live.progress, 0.42, 1)
        )
      : fullMs;

    const collapsedTransform = `translate3d(${vec.dx}px, ${vec.dy}px, 0px) scale(${vec.scale})`;
    const fromTransform = live ? live.transform : IDENTITY_TRANSFORM;
    const fromOpacity = live ? live.opacity : 1;

    // Stay solid through 85% of the travel into the trigger; tuck opacity down only on entry
    const keyframes: Keyframe[] =
      fromOpacity >= 0.98
        ? [
            { transform: fromTransform, opacity: fromOpacity, offset: 0, easing: CLOSE_EASE },
            { opacity: 1, offset: 0.85, easing: 'ease-out' },
            { transform: collapsedTransform, opacity: 0, offset: 1 }
          ]
        : [
            { transform: fromTransform, opacity: fromOpacity, offset: 0, easing: CLOSE_EASE },
            { transform: collapsedTransform, opacity: 0, offset: 1 }
          ];

    state = 'closing';
    const token = activeToken;
    backdrop.style.setProperty('--genie-backdrop-ms', `${Math.max(110, Math.round(duration * 0.72))}ms`);
    backdrop.dataset.anim = 'closing';

    const anim = dialog.animate(keyframes, {
      duration,
      fill: 'both'
    });
    activeAnim = anim;

    const finishClose = () => {
      if (token !== activeToken) return;
      clearTimer();
      state = 'closed';
      backdrop.dataset.anim = 'closed';
      if (activeAnim === anim) {
        anim.onfinish = null;
        try {
          anim.cancel();
        } catch {
          /* best-effort cleanup */
        }
        activeAnim = null;
      }
      onClosed?.();
    };

    anim.onfinish = finishClose;
    fallbackTimer = window.setTimeout(finishClose, duration + 200);
  };

  backdrop.dataset.anim = 'closed';

  return {
    open,
    close,
    updateVector,
    cancel
  };
}
