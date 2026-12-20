/*
 * View-model helpers for Fairslot: turn engine output into the plain data the page renders.
 * Pure functions only — the page (app.mjs) and the tests (tests/view.test.mjs) both use them.
 */

import {
  DEFAULT_POLICY, WEEK, WEEKDAY_NAMES, MINUTE,
  offsetMinutesAt, evaluateSlot, listCandidates, rankByBurden, rankByTotal, rankByOverlap,
  planFair, planMinTotal, planOverlapBaseline, explainSlot, parseHM, formatHM, zonedParts,
} from './engine.mjs';

const pad2 = (n) => String(n).padStart(2, '0');

export function formatUtcSlot(ms) {
  const d = new Date(ms);
  const wd = WEEKDAY_NAMES[(d.getUTCDay() + 6) % 7];
  return `${wd} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())} UTC`;
}

export function formatUtcDate(ms) {
  const d = new Date(ms);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${WEEKDAY_NAMES[(d.getUTCDay() + 6) % 7]} ${d.getUTCDate()} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** "UTC+9", "UTC+5:30", "UTC−5", "UTC" */
export function tzLabel(timeZone, atMs) {
  const off = offsetMinutesAt(atMs, timeZone);
  if (off === 0) return 'UTC';
  const sign = off < 0 ? '−' : '+';
  const abs = Math.abs(off);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return m ? `UTC${sign}${h}:${pad2(m)}` : `UTC${sign}${h}`;
}

/** Penalty class used for colours and legend. */
export function penaltyClass(p, policy = DEFAULT_POLICY) {
  if (p <= policy.weights.comfort) return 'comfort';
  if (p <= policy.weights.shoulder) return 'shoulder';
  if (p <= policy.weights.late) return 'late';
  return 'night';
}

export function penaltyWords(p, policy = DEFAULT_POLICY) {
  const cls = penaltyClass(p, policy);
  return { comfort: 'comfortable', shoulder: 'shoulder', late: 'late night', night: 'sleep hours' }[cls];
}

function dayRange(days) {
  if (days.length >= 2 && days[days.length - 1] - days[0] === days.length - 1) {
    return `${WEEKDAY_NAMES[days[0] - 1]}–${WEEKDAY_NAMES[days[days.length - 1] - 1]}`;
  }
  return days.map((d) => WEEKDAY_NAMES[d - 1]).join(', ');
}

/** Compress a member's blocks into "Mon–Fri 05:00–24:00 · Sat–Sun 07:00–24:00". */
export function summarizeFreeBlocks(blocks) {
  const byWindow = new Map();
  for (const b of blocks) {
    const key = `${b.start}-${b.end}`;
    if (!byWindow.has(key)) byWindow.set(key, []);
    byWindow.get(key).push(b.day);
  }
  const parts = [];
  for (const [key, list] of byWindow) {
    const days = [...new Set(list)].sort((a, b) => a - b);
    const [start, end] = key.split('-');
    parts.push(`${dayRange(days)} ${start}–${end}`);
  }
  return parts.join(' · ');
}

/** 7×24 grid of how many members are free for a 60-min slot starting at each UTC hour. */
export function attendanceGrid(members, weekStartMs, durationMin = 60) {
  const grid = [];
  for (let d = 0; d < 7; d += 1) {
    const row = [];
    for (let h = 0; h < 24; h += 1) {
      const ev = evaluateSlot(members, weekStartMs + (d * 24 + h) * 60 * MINUTE, durationMin);
      row.push(ev.availableCount);
    }
    grid.push(row);
  }
  return grid;
}

function decoratePlan(plan, members) {
  return {
    ...plan,
    worstNames: plan.perMember.filter((p) => p.total === plan.max && plan.max > 0).map((p) => p.name),
    meetings: plan.meetings.map((mt, i) => ({
      ...mt,
      week: i + 1,
      label: formatUtcSlot(mt.slot.startMs),
    })),
  };
}

/** Everything the page needs for one team, computed once. */
export function buildViewModel(team, policy = DEFAULT_POLICY) {
  const weekStartMs = Date.parse(team.weekStart);
  const weekStarts = Array.from({ length: team.weeks }, (_, i) => weekStartMs + i * WEEK);
  const opts = { stepMin: team.stepMin, durationMin: team.durationMin, policy };
  const members = team.members.map((m) => ({
    ...m,
    tzLabel: tzLabel(m.timeZone, weekStartMs),
    freeSummary: summarizeFreeBlocks(m.free),
  }));

  const weekCandidates = listCandidates(team.members, { fromMs: weekStartMs, toMs: weekStartMs + WEEK, ...opts });
  const full = weekCandidates.filter((c) => c.allAvailable);
  const bestAttendance = weekCandidates.reduce((a, c) => Math.max(a, c.availableCount), 0);
  const pool = full.length ? full : weekCandidates.filter((c) => c.availableCount === bestAttendance);

  const ranked = rankByBurden(pool);
  const pick = ranked[0];
  const cheapest = rankByTotal(pool)[0];
  const earliest = rankByOverlap(pool)[0];

  const fairPlan = decoratePlan(planFair(team.members, weekStarts, opts), members);
  const minTotalPlan = decoratePlan(planMinTotal(team.members, weekStarts, opts), members);
  const overlapPlan = decoratePlan(planOverlapBaseline(team.members, weekStarts, opts), members);

  return {
    team,
    policy,
    weekStartMs,
    weekLabel: `Week of ${formatUtcDate(weekStartMs)}`,
    members,
    fullAttendanceExists: full.length > 0,
    fullAttendanceCount: full.length,
    bestAttendance,
    pick: {
      slot: pick,
      label: formatUtcSlot(pick.startMs),
      reasons: explainSlot(pick, policy),
    },
    cheapest: {
      slot: cheapest,
      label: formatUtcSlot(cheapest.startMs),
      reasons: explainSlot(cheapest, policy),
    },
    earliest: { slot: earliest, label: formatUtcSlot(earliest.startMs) },
    candidates: ranked.slice(0, 8),
    plans: { fair: fairPlan, minTotal: minTotalPlan, overlap: overlapPlan },
    grid: attendanceGrid(team.members, weekStartMs, team.durationMin),
  };
}

/** Short rule descriptions used in the comparison table. */
export const RULES = [
  {
    key: 'overlap',
    name: 'Overlap grid, first free slot',
    how: 'Every free cell is equal — pick the earliest one everyone shares.',
  },
  {
    key: 'minTotal',
    name: 'Lowest total cost',
    how: 'Add up everyone\'s penalty, pick the smallest sum.',
  },
  {
    key: 'fair',
    name: 'Fairslot (min worst)',
    how: 'Minimise the worst-hit person\'s total, then the sum.',
  },
];

export function planFromKey(vm, key) {
  return vm.plans[key];
}

export { evaluateSlot, zonedParts, parseHM, formatHM };
