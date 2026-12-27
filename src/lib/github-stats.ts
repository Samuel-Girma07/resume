export interface GitHubDay {
  date: string;
  level: number;
  count?: number;
}

export interface GitHubActivityPayload {
  username: string;
  total: number;
  days: GitHubDay[];
  updatedAt?: string;
}

export interface MonthLabel {
  col: number;
  label: string;
}

export interface GitHubDerivedStats {
  weeks: Array<Array<GitHubDay | null>>;
  monthLabels: MonthLabel[];
  activeDays: number;
  longestStreak: number;
  weekdayScores: number[];
  maxWeekdayScore: number;
  peakWeekdayIdx: number;
  peakMonthLabel: string;
  peakMonthActiveDays: number;
  recentWeeks: number[];
}

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
export const WEEKDAY_FULL = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday'
] as const;

export function computeGitHubStats(days: GitHubDay[]): GitHubDerivedStats {
  const weeks: Array<Array<GitHubDay | null>> = [];
  if (days.length > 0) {
    const firstDow = new Date(`${days[0].date}T00:00:00Z`).getUTCDay();
    let currentWeek: Array<GitHubDay | null> = Array(firstDow).fill(null);

    for (const day of days) {
      currentWeek.push(day);
      if (currentWeek.length === 7) {
        weeks.push(currentWeek);
        currentWeek = [];
      }
    }
    if (currentWeek.length > 0) {
      while (currentWeek.length < 7) currentWeek.push(null);
      weeks.push(currentWeek);
    }
  }

  const monthLabels: MonthLabel[] = [];
  let lastMonth = -1;
  weeks.forEach((week, colIdx) => {
    const firstReal = week.find((d) => d !== null);
    if (!firstReal) return;
    const m = new Date(`${firstReal.date}T00:00:00Z`).getUTCMonth();
    if (m !== lastMonth) {
      if (monthLabels.length === 0 || colIdx - monthLabels[monthLabels.length - 1].col >= 3) {
        monthLabels.push({ col: colIdx, label: MONTHS[m] });
      }
      lastMonth = m;
    }
  });

  let activeDays = 0;
  let longestStreak = 0;
  let runningStreak = 0;
  const weekdayScores = [0, 0, 0, 0, 0, 0, 0];
  const monthScores: Record<string, { sum: number; active: number }> = {};

  for (const day of days) {
    const lvl = Math.max(0, Math.min(4, day.level));
    if (lvl > 0) {
      activeDays++;
      runningStreak++;
      if (runningStreak > longestStreak) longestStreak = runningStreak;
      const dt = new Date(`${day.date}T00:00:00Z`);
      weekdayScores[dt.getUTCDay()] += lvl;
      const ym = day.date.slice(0, 7);
      if (!monthScores[ym]) monthScores[ym] = { sum: 0, active: 0 };
      monthScores[ym].sum += lvl;
      monthScores[ym].active++;
    } else {
      runningStreak = 0;
    }
  }

  const maxWeekdayScore = Math.max(1, ...weekdayScores);
  const peakWeekdayIdx = weekdayScores.indexOf(maxWeekdayScore);
  const peakMonthEntry = Object.entries(monthScores).sort(
    (a, b) => b[1].sum - a[1].sum || b[1].active - a[1].active
  )[0];
  const peakMonthLabel = peakMonthEntry
    ? `${MONTHS[Number(peakMonthEntry[0].slice(5, 7)) - 1]} ${peakMonthEntry[0].slice(0, 4)}`
    : '—';
  const peakMonthActiveDays = peakMonthEntry ? peakMonthEntry[1].active : 0;

  const recentWeeks = Array.from({ length: 16 }, (_, idx) => {
    const start = Math.max(0, days.length - (16 - idx) * 7);
    const slice = days.slice(start, start + 7);
    return slice.reduce((max, d) => Math.max(max, Math.max(0, Math.min(4, d.level))), 0);
  });

  return {
    weeks,
    monthLabels,
    activeDays,
    longestStreak,
    weekdayScores,
    maxWeekdayScore,
    peakWeekdayIdx,
    peakMonthLabel,
    peakMonthActiveDays,
    recentWeeks
  };
}
