/**
 * Silent live GitHub activity hydration & refresh.
 * - Keeps the build-time snapshot immediately visible with zero layout shift or new visuals.
 * - Fetches `/api/github-activity` quietly on load, when the tab regains focus (>= 60s),
 *   and on a gentle 5-minute cadence only while the page is visible.
 * - Updates the heatmap, total count, streaks, active days, peak month, weekday rhythm,
 *   and the GitHub hover popover in sync. Silently preserves static fallback if offline.
 */

import {
  computeGitHubStats,
  WEEKDAY_FULL,
  type GitHubActivityPayload,
  type GitHubDay
} from '../lib/github-stats';

const ENDPOINT = '/api/github-activity';
const MIN_REFETCH_MS = 60_000;
const VISIBLE_POLL_MS = 5 * 60_000;

function isValidPayload(raw: unknown): raw is GitHubActivityPayload {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.total !== 'number' || !Number.isFinite(obj.total)) return false;
  if (!Array.isArray(obj.days) || obj.days.length < 300) return false;
  const first = obj.days[0] as Record<string, unknown> | undefined;
  return Boolean(first && typeof first.date === 'string' && typeof first.level === 'number');
}

function buildSignature(total: number, days: GitHubDay[]): string {
  const first = days[0];
  const last = days[days.length - 1];
  let levelHash = 0;
  for (let i = 0; i < days.length; i++) {
    const d = days[i];
    levelHash = ((levelHash * 31) ^ (d.level + ((d.count ?? 0) << 3))) | 0;
  }
  return `${total}|${days.length}|${first?.date ?? ''}|${last?.date ?? ''}|${levelHash}`;
}

export function initLiveGitHubActivity(): void {
  const grid = document.getElementById('gh-heatmap-grid');
  const totalEl = document.querySelector<HTMLElement>('[data-gh-total]');
  if (!grid || !totalEl) return;

  const monthsEl = document.querySelector<HTMLElement>('[data-gh-months]');
  const streakEl = document.querySelector<HTMLElement>('[data-gh-longest-streak]');
  const activeDaysEl = document.querySelector<HTMLElement>('[data-gh-active-days]');
  const totalDaysEl = document.querySelector<HTMLElement>('[data-gh-total-days]');
  const peakMonthEl = document.querySelector<HTMLElement>('[data-gh-peak-month]');
  const peakWeekdayEl = document.querySelector<HTMLElement>('[data-gh-peak-weekday]');
  const weekdayBarsEl = document.querySelector<HTMLElement>('[data-gh-weekday-bars]');
  const popoverTotalEl = document.querySelector<HTMLElement>('[data-gh-popover-total]');
  const popoverSparkEl = document.querySelector<HTMLElement>('[data-gh-popover-sparkline]');

  let lastSig = '';
  let lastFetchAt = 0;
  let inFlight = false;
  let pollTimer = 0;

  // Capture initial SSR signature so identical responses do zero DOM writes
  const initialCells = grid.querySelectorAll<HTMLElement>('[data-gh-date]');
  if (initialCells.length > 0) {
    const initialDays: GitHubDay[] = [];
    for (let i = 0; i < initialCells.length; i++) {
      const c = initialCells[i];
      initialDays.push({
        date: c.dataset.ghDate || '',
        level: Number(c.dataset.ghLevel || 0)
      });
    }
    lastSig = buildSignature(Number(totalEl.dataset.countUp || 0), initialDays);
  }

  const applyPayload = (data: GitHubActivityPayload): void => {
    const sig = buildSignature(data.total, data.days);
    if (sig === lastSig) return;
    lastSig = sig;

    const stats = computeGitHubStats(data.days);

    // 1. Update total contribution counter (coordinates with initCountUps via data attribute + event)
    const formattedTotal = data.total.toLocaleString();
    totalEl.dataset.countUp = String(data.total);
    if (totalEl.dataset.countUpState !== 'running') {
      totalEl.textContent = formattedTotal;
    }
    window.dispatchEvent(new CustomEvent('portfolio:gh-total-update', { detail: { total: data.total } }));

    grid.setAttribute(
      'aria-label',
      `GitHub contribution graph showing ${data.total} contributions over the past year`
    );

    // 2. Patch heatmap grid in place if date range matches; rebuild cleanly if date window shifted
    const existingDayEls = grid.querySelectorAll<HTMLElement>('[data-gh-date]');
    const sameWindow =
      existingDayEls.length === data.days.length &&
      existingDayEls[0]?.dataset.ghDate === data.days[0]?.date &&
      existingDayEls[existingDayEls.length - 1]?.dataset.ghDate ===
        data.days[data.days.length - 1]?.date;

    if (sameWindow) {
      for (let i = 0; i < data.days.length; i++) {
        const day = data.days[i];
        const cell = existingDayEls[i];
        const lvl = String(Math.max(0, Math.min(4, day.level)));
        if (cell.dataset.ghLevel !== lvl) {
          cell.dataset.ghLevel = lvl;
        }
        if (typeof day.count === 'number') {
          cell.dataset.ghCount = String(day.count);
        }
        if (cell.title) cell.removeAttribute('title');
      }
    } else {
      const frag = document.createDocumentFragment();
      for (let w = 0; w < stats.weeks.length; w++) {
        const week = stats.weeks[w];
        for (let r = 0; r < week.length; r++) {
          const day = week[r];
          const span = document.createElement('span');
          if (day) {
            span.className = 'gh-cell';
            span.dataset.ghDate = day.date;
            span.dataset.ghLevel = String(Math.max(0, Math.min(4, day.level)));
            if (typeof day.count === 'number') {
              span.dataset.ghCount = String(day.count);
            }
          } else {
            span.className = 'gh-cell gh-cell-empty';
            span.setAttribute('aria-hidden', 'true');
          }
          frag.appendChild(span);
        }
      }
      grid.replaceChildren(frag);

      if (monthsEl) {
        monthsEl.style.width = `${stats.weeks.length * 11 - 2}px`;
        const mFrag = document.createDocumentFragment();
        for (let i = 0; i < stats.monthLabels.length; i++) {
          const m = stats.monthLabels[i];
          const s = document.createElement('span');
          s.className = 'absolute top-0';
          s.style.left = `${m.col * 11}px`;
          s.textContent = m.label;
          mFrag.appendChild(s);
        }
        monthsEl.replaceChildren(mFrag);
      }
    }

    // 3. Update derived stats (streaks, active days, peak month, weekday rhythm)
    if (streakEl) streakEl.textContent = `${stats.longestStreak} days`;
    if (activeDaysEl) activeDaysEl.textContent = String(stats.activeDays);
    if (totalDaysEl) totalDaysEl.textContent = `/${data.days.length}`;
    if (peakMonthEl) {
      peakMonthEl.textContent = stats.peakMonthLabel;
      peakMonthEl.title = `${stats.peakMonthActiveDays} active days`;
    }
    if (peakWeekdayEl) {
      peakWeekdayEl.textContent = `Peak: ${WEEKDAY_FULL[stats.peakWeekdayIdx]}`;
    }
    if (weekdayBarsEl) {
      weekdayBarsEl.setAttribute(
        'aria-label',
        `Weekday coding rhythm, peaking on ${WEEKDAY_FULL[stats.peakWeekdayIdx]}`
      );
      const cols = weekdayBarsEl.children;
      for (let i = 0; i < Math.min(cols.length, stats.weekdayScores.length); i++) {
        const col = cols[i] as HTMLElement;
        const pct = Math.max(8, Math.round((stats.weekdayScores[i] / stats.maxWeekdayScore) * 100));
        const isPeak = i === stats.peakWeekdayIdx;
        col.title = `${WEEKDAY_FULL[i]} · Relative intensity ${pct}%`;
        const bar = col.querySelector<HTMLElement>('[data-gh-rhythm-bar]');
        if (bar) {
          bar.style.height = `${pct}%`;
          bar.style.backgroundColor = isPeak ? 'var(--gh-4)' : 'var(--gh-2)';
        }
      }
    }

    // 4. Sync GitHub SocialPopover total & 16-week mini sparkline
    if (popoverTotalEl) {
      popoverTotalEl.textContent = formattedTotal;
    }
    if (popoverSparkEl) {
      const bars = popoverSparkEl.children;
      for (let i = 0; i < Math.min(bars.length, stats.recentWeeks.length); i++) {
        const bar = bars[i] as HTMLElement;
        const lvl = stats.recentWeeks[i];
        bar.style.height = `${Math.max(25, (lvl + 1) * 20)}%`;
        bar.style.backgroundColor = `var(--gh-${lvl})`;
      }
    }
  };

  const refresh = async (force = false): Promise<void> => {
    if (inFlight) return;
    const now = Date.now();
    if (!force && now - lastFetchAt < MIN_REFETCH_MS) return;
    inFlight = true;
    try {
      const res = await fetch(ENDPOINT, {
        cache: 'no-store',
        headers: { Accept: 'application/json' }
      });
      if (!res.ok) return;
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) return;
      const json: unknown = await res.json();
      if (!isValidPayload(json)) return;
      lastFetchAt = Date.now();
      applyPayload(json);
    } catch {
      // Silently keep static build-time snapshot when offline or outside Vercel runtime
    } finally {
      inFlight = false;
    }
  };

  const ac = new AbortController();
  const { signal } = ac;

  const stopPolling = () => {
    if (pollTimer) {
      window.clearInterval(pollTimer);
      pollTimer = 0;
    }
  };

  const startPolling = () => {
    if (pollTimer || document.hidden) return;
    pollTimer = window.setInterval(() => {
      if (!document.hidden) void refresh(false);
    }, VISIBLE_POLL_MS);
  };

  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) {
        stopPolling();
      } else {
        void refresh(false);
        startPolling();
      }
    },
    { signal }
  );

  window.addEventListener(
    'pagehide',
    (e) => {
      stopPolling();
      if (!e.persisted) ac.abort();
    },
    { signal }
  );

  window.addEventListener(
    'pageshow',
    (e) => {
      if (!e.persisted) return;
      void refresh(false);
      startPolling();
    },
    { signal }
  );

  void refresh(true);
  startPolling();
}
