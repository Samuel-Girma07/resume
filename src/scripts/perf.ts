/**
 * Lightweight adaptive performance & network capability detector.
 * Evaluates reduced-motion, data-saver, slow connection, CPU cores, and device RAM
 * with safe fallbacks for browsers that omit Navigator hints (e.g., Safari/Firefox).
 */

interface NetworkInformationLike {
  saveData?: boolean;
  effectiveType?: string;
}

interface NavigatorPerfLike extends Navigator {
  connection?: NetworkInformationLike;
  mozConnection?: NetworkInformationLike;
  webkitConnection?: NetworkInformationLike;
  deviceMemory?: number;
}

export interface PerfProfile {
  reducedMotion: boolean;
  saveData: boolean;
  slowNetwork: boolean;
  lowCores: boolean;
  lowMemory: boolean;
  isSmallScreen: boolean;
  isCoarsePointer: boolean;
  /** True on low-end mobile/desktop hardware or narrow touch devices */
  isLowPower: boolean;
  /** True when continuous heavy effects should degrade to static/lightweight equivalents */
  isConstrained: boolean;
  /** Capped DPR for 2D/WebGL canvases */
  dprCap: number;
}

let cached: PerfProfile | null = null;

export function getPerfProfile(): PerfProfile {
  if (cached) return cached;

  const nav = navigator as NavigatorPerfLike;
  const conn = nav.connection || nav.mozConnection || nav.webkitConnection;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isCoarsePointer = window.matchMedia('(pointer: coarse)').matches;
  const isSmallScreen = window.innerWidth < 640;

  const saveData = Boolean(conn?.saveData);
  const effType = conn?.effectiveType || '';
  const slowNetwork = effType === 'slow-2g' || effType === '2g' || effType === '3g';

  const cores = typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : 8;
  const lowCores = cores <= 4;

  const memory = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : 8;
  const lowMemory = memory <= 4;
  const veryLowMemory = memory <= 2;

  const isLowPower = isSmallScreen || isCoarsePointer || lowCores || lowMemory;
  const isConstrained = reducedMotion || saveData || veryLowMemory || effType === 'slow-2g' || effType === '2g';

  cached = {
    reducedMotion,
    saveData,
    slowNetwork,
    lowCores,
    lowMemory,
    isSmallScreen,
    isCoarsePointer,
    isLowPower,
    isConstrained,
    dprCap: isConstrained || isLowPower ? 1 : 1.5
  };

  return cached;
}

export function applyPerfDataset(): PerfProfile {
  const profile = getPerfProfile();
  const root = document.documentElement;
  root.dataset.perf = profile.isConstrained || (profile.lowMemory && profile.lowCores) ? 'low' : 'full';
  if (profile.saveData || profile.slowNetwork) {
    root.dataset.net = 'slow';
  }
  return profile;
}
