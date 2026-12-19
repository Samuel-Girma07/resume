/**
 * Vanilla TS wrapper around the MIT-licensed Libraries.dev `thinking-orbs` engine
 * (`src/lib/thinking-orbs/orb-core.js` — zero React runtime).
 * Renders the exact hand-tuned `searching` / `working` / etc. dotted orb on a 2D canvas,
 * auto-syncing with `.dark` / light mode and pausing under `prefers-reduced-motion`.
 */
import {
  M as MODE_FRAMES,
  p as paintFrame,
  r as resolvePreset,
  type OrbFrame
} from '../lib/thinking-orbs/orb-core.js';
import { getPerfProfile } from './perf';

export type OrbState =
  | 'working'
  | 'searching'
  | 'solving'
  | 'listening'
  | 'connecting'
  | 'weaving'
  | 'composing'
  | 'breathing'
  | 'shaping';

export interface OrbHandle {
  canvas: HTMLCanvasElement;
  stop: () => void;
}

export function mountThinkingOrb(
  state: OrbState = 'searching',
  size: 20 | 32 | 64 = 20,
  speed = 1
): OrbHandle {
  const perf = getPerfProfile();
  const canvas = document.createElement('canvas');
  const dpr = Math.min(window.devicePixelRatio || 1, perf.dprCap);
  canvas.width = Math.round(size * dpr);
  canvas.height = Math.round(size * dpr);
  canvas.style.width = `${size}px`;
  canvas.style.height = `${size}px`;
  canvas.setAttribute('aria-hidden', 'true');
  canvas.className = 'shrink-0 block';

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { canvas, stop: () => {} };
  }

  const preset = resolvePreset(state, size) as {
    mode: keyof typeof MODE_FRAMES;
    speed: number;
    opts: unknown;
  };
  const frameFn = (MODE_FRAMES as Record<string, (sz: number, t: number, o: unknown) => OrbFrame>)[
    preset.mode
  ];
  const reduce = perf.reducedMotion || perf.isConstrained;
  const minFrameMs = perf.isLowPower ? 33 : 0;

  let raf = 0;
  let last = 0;
  let stopped = false;
  const start = performance.now();

  const drawFrame = (tSec: number) => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    const frame = frameFn(size, tSec, preset.opts);
    paintFrame(ctx, frame, true);
  };

  if (reduce) {
    drawFrame(0.35);
    return { canvas, stop: () => {} };
  }

  const loop = (now: number) => {
    if (stopped || !canvas.isConnected) {
      raf = 0;
      return;
    }
    if (minFrameMs > 0 && last > 0 && now - last < minFrameMs) {
      raf = requestAnimationFrame(loop);
      return;
    }
    last = now;
    const elapsed = (now - start) / 1000;
    drawFrame(elapsed * preset.speed * speed);
    raf = requestAnimationFrame(loop);
  };

  drawFrame(0);
  raf = requestAnimationFrame(loop);

  return {
    canvas,
    stop: () => {
      stopped = true;
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    }
  };
}
