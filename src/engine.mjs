/*
 * Fairslot engine — deterministic meeting-slot planner for student teams across time zones.
 *
 * No dependencies, no network, no clock: every function is pure and takes explicit UTC
 * timestamps. The same file runs in the browser (index.html imports it as an ES module)
 * and in the test runner (node --test).
 */

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
export const WEEK = 7 * DAY;

/** Default "student week" policy. Penalty is scored per minute of local clock time. */
export const DEFAULT_POLICY = Object.freeze({
  comfortStart: 9 * 60,   // 09:00
  comfortEnd: 18 * 60,    // 18:00
  shoulderStart: 7 * 60,  // 07:00
  shoulderEnd: 22 * 60,   // 22:00
  weights: Object.freeze({ comfort: 0, shoulder: 2, late: 5, night: 8 }),
  weekendSurcharge: 2,
});

export const WEEKDAY_NAMES = Object.freeze(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);

const formatterCache = new Map();

function formatterFor(timeZone) {
  let f = formatterCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    formatterCache.set(timeZone, f);
  }
  return f;
}

/** Local calendar parts of a UTC instant in a time zone.  weekday: ISO 1=Mon .. 7=Sun. */
export function zonedParts(utcMs, timeZone) {
  const parts = formatterFor(timeZone).formatToParts(new Date(utcMs));
  let year = 0, month = 0, day = 0, hour = 0, minute = 0;
  for (const p of parts) {
    if (p.type === 'year') year = Number(p.value);
    else if (p.type === 'month') month = Number(p.value);
    else if (p.type === 'day') day = Number(p.value);
    else if (p.type === 'hour') hour = Number(p.value);
    else if (p.type === 'minute') minute = Number(p.value);
  }
  if (hour === 24) hour = 0;
  const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const weekday = dow === 0 ? 7 : dow;
  return { year, month, day, weekday, hour, minute, minuteOfDay: hour * 60 + minute };
}

/** Minutes that local time is ahead of UTC at an instant (e.g. Seoul +540, Kolkata +330). */
export function offsetMinutesAt(utcMs, timeZone) {
  const p = zonedParts(utcMs, timeZone);
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(utcMs / MINUTE) * MINUTE) / MINUTE);
}

/** UTC instant for a local wall-clock time. Handles DST offsets (valid local times). */
export function localToUtcMs(timeZone, year, month, day, hour = 0, minute = 0) {
  const naive = Date.UTC(year, month - 1, day, hour, minute);
  let ts = naive;
  for (let i = 0; i < 4; i += 1) {
    const off = offsetMinutesAt(ts, timeZone);
    const next = naive - off * MINUTE;
    if (next === ts) break;
    ts = next;
  }
  return ts;
}

export function parseHM(text) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(text).trim());
  if (!m) throw new Error(`bad time: ${text}`);
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h < 0 || h > 24 || mi < 0 || mi > 59 || (h === 24 && mi !== 0)) throw new Error(`bad time: ${text}`);
  return h * 60 + mi;
}

export function formatHM(minuteOfDay) {
  const m = ((minuteOfDay % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/**
 * Penalty per minute of a local clock time.
 *   weekday 09:00–18:00 ................ 0  comfortable
 *   weekday 07:00–09:00, 18:00–22:00 ... 2  shoulder
 *   weekday 22:00–24:00 ................ 5  late night
 *   00:00–07:00 ........................ 8  sleep hours
 *   weekends add weekendSurcharge (+2) to whatever class the hour is in.
 */
export function minutePenalty(weekday, minuteOfDay, policy = DEFAULT_POLICY) {
  const t = ((minuteOfDay % 1440) + 1440) % 1440;
  let base;
  if (t >= policy.comfortStart && t < policy.comfortEnd) base = policy.weights.comfort;
  else if (t >= policy.shoulderStart && t < policy.shoulderEnd) base = policy.weights.shoulder;
  else if (t >= policy.shoulderEnd) base = policy.weights.late;
  else base = policy.weights.night;
  const weekend = weekday === 6 || weekday === 7;
  return base + (weekend ? policy.weekendSurcharge : 0);
}

/** Average per-minute penalty over a slot that starts at a local weekday + minuteOfDay. */
export function slotPenalty(weekday, minuteOfDay, durationMin = 60, policy = DEFAULT_POLICY) {
  let sum = 0;
  for (let i = 0; i < durationMin; i += 1) {
    const total = minuteOfDay + i;
    const wd = ((weekday - 1 + Math.floor(total / 1440)) % 7 + 7) % 7 + 1;
    sum += minutePenalty(wd, total % 1440, policy);
  }
  return Math.round((sum / durationMin) * 100) / 100;
}

function weekMinuteOfDay(parts) {
  return (parts.weekday - 1) * 1440 + parts.minuteOfDay;
}

/** Is the member free for the whole slot? Availability blocks are in the member's own local time. */
export function isFree(member, startMs, durationMin = 60) {
  const p0 = zonedParts(startMs, member.timeZone);
  const p1 = zonedParts(startMs + (durationMin - 1) * MINUTE, member.timeZone);
  const w0 = weekMinuteOfDay(p0);
  let w1 = weekMinuteOfDay(p1);
  if (w1 < w0) w1 += 7 * 1440;
  const blocks = member.free || [];
  for (const b of blocks) {
    const s = (b.day - 1) * 1440 + parseHM(b.start);
    const e = (b.day - 1) * 1440 + parseHM(b.end);
    for (const shift of [-7 * 1440, 0, 7 * 1440]) {
      if (s + shift <= w0 && w1 + 1 <= e + shift) return true;
    }
  }
  return false;
}

/** Evaluate one candidate slot for every member. */
export function evaluateSlot(members, startMs, durationMin = 60, policy = DEFAULT_POLICY) {
  const rows = members.map((member) => {
    const p = zonedParts(startMs, member.timeZone);
    return {
      id: member.id,
      name: member.name,
      timeZone: member.timeZone,
      weekday: p.weekday,
      weekdayName: WEEKDAY_NAMES[p.weekday - 1],
      minuteOfDay: p.minuteOfDay,
      time: formatHM(p.minuteOfDay),
      penalty: slotPenalty(p.weekday, p.minuteOfDay, durationMin, policy),
      available: isFree(member, startMs, durationMin),
    };
  });
  const attendees = rows.filter((r) => r.available);
  const availableCount = attendees.length;
  const totalPenalty = Math.round(attendees.reduce((a, r) => a + r.penalty, 0) * 100) / 100;
  const maxPenalty = attendees.reduce((a, r) => Math.max(a, r.penalty), 0);
  return {
    startMs,
    durationMin,
    rows,
    availableCount,
    allAvailable: availableCount === members.length,
    totalPenalty,
    maxPenalty,
  };
}

/** All candidate slot start instants in [fromMs, toMs), stepping every stepMin minutes. */
export function generateSlotStarts(fromMs, toMs, stepMin = 30, durationMin = 60) {
  const starts = [];
  const last = toMs - durationMin * MINUTE;
  for (let t = fromMs; t <= last; t += stepMin * MINUTE) starts.push(t);
  return starts;
}

export function listCandidates(members, { fromMs, toMs, stepMin = 30, durationMin = 60, policy = DEFAULT_POLICY, minAvailable = 1 }) {
  const out = [];
  for (const start of generateSlotStarts(fromMs, toMs, stepMin, durationMin)) {
    const ev = evaluateSlot(members, start, durationMin, policy);
    if (ev.availableCount >= minAvailable) out.push(ev);
  }
  return out;
}

/** Overlap-only ordering: who can attend, then the clock (earliest) — what a plain overlap grid gives you. */
export function rankByOverlap(candidates) {
  return [...candidates].sort((a, b) => (
    b.availableCount - a.availableCount
    || a.startMs - b.startMs
  ));
}

/** Total-cost ordering: cheapest sum first — ignores who carries the cost. */
export function rankByTotal(candidates) {
  return [...candidates].sort((a, b) => (
    b.availableCount - a.availableCount
    || a.totalPenalty - b.totalPenalty
    || a.maxPenalty - b.maxPenalty
    || a.startMs - b.startMs
  ));
}

/** Fairslot ordering: coverage first, then the lowest worst-hit person (min-max), then the total. */
export function rankByBurden(candidates) {
  return [...candidates].sort((a, b) => (
    b.availableCount - a.availableCount
    || a.maxPenalty - b.maxPenalty
    || a.totalPenalty - b.totalPenalty
    || a.startMs - b.startMs
  ));
}

function fullAttendancePool(candidates) {
  const full = candidates.filter((c) => c.allAvailable);
  if (full.length) return full;
  const best = Math.max(...candidates.map((c) => c.availableCount));
  return candidates.filter((c) => c.availableCount === best);
}

function penaltyVector(slot, members) {
  return members.map((m) => {
    const r = slot.rows.find((x) => x.id === m.id);
    return r && r.available ? r.penalty : 0;
  });
}

function finalizePlan(mode, meetings, members) {
  const totals = members.map(() => 0);
  for (const mt of meetings) {
    const vec = penaltyVector(mt.slot, members);
    vec.forEach((v, i) => { totals[i] += v; });
  }
  const perMember = members.map((m, i) => ({
    id: m.id,
    name: m.name,
    timeZone: m.timeZone,
    total: Math.round(totals[i] * 100) / 100,
  }));
  const values = perMember.map((p) => p.total);
  const total = Math.round(values.reduce((a, b) => a + b, 0) * 100) / 100;
  const max = Math.max(...values);
  const min = Math.min(...values);
  return {
    mode,
    meetings,
    perMember,
    total,
    max,
    min,
    spread: Math.round((max - min) * 100) / 100,
  };
}

/** Build the per-week candidate pools from an array of week-start UTC instants. */
export function weeklyPools(members, weekStarts, { stepMin = 30, durationMin = 60, policy = DEFAULT_POLICY } = {}) {
  return weekStarts.map((fromMs) => {
    const cands = listCandidates(members, {
      fromMs,
      toMs: fromMs + WEEK,
      stepMin,
      durationMin,
      policy,
      minAvailable: 1,
    });
    return fullAttendancePool(cands);
  });
}

/** Baseline: pick the earliest slot where everyone is free (an overlap grid), every week. */
export function planOverlapBaseline(members, weekStarts, opts = {}) {
  const { stepMin = 30, durationMin = 60, policy = DEFAULT_POLICY } = opts;
  const meetings = weekStarts.map((fromMs) => {
    const cands = listCandidates(members, { fromMs, toMs: fromMs + WEEK, stepMin, durationMin, policy });
    const ranked = rankByOverlap(fullAttendancePool(cands));
    return { weekStartMs: fromMs, slot: ranked[0] };
  });
  return finalizePlan('overlap', meetings, members);
}

/** Baseline #2: every week, take the slot with the lowest total cost (a plain sum over everyone). */
export function planMinTotal(members, weekStarts, opts = {}) {
  const { stepMin = 30, durationMin = 60, policy = DEFAULT_POLICY } = opts;
  const meetings = weekStarts.map((fromMs) => {
    const cands = listCandidates(members, { fromMs, toMs: fromMs + WEEK, stepMin, durationMin, policy });
    const ranked = rankByTotal(fullAttendancePool(cands));
    return { weekStartMs: fromMs, slot: ranked[0] };
  });
  return finalizePlan('total', meetings, members);
}

/** Fairslot: choose one slot per week so the worst-hit member's total burden is as small as possible. */
export function planFair(members, weekStarts, opts = {}) {
  const { stepMin = 30, durationMin = 60, policy = DEFAULT_POLICY, topPerWeek = 8 } = opts;
  if (!weekStarts.length) throw new Error('no weeks');
  const pools = weeklyPools(members, weekStarts, { stepMin, durationMin, policy });
  if (pools.some((p) => p.length === 0)) throw new Error('no candidate slot in some week');

  const shortlist = pools.map((pool) => {
    const ranked = rankByBurden(pool);
    const picked = [];
    const seen = new Set();
    for (const c of ranked) {
      const key = c.startMs;
      if (seen.has(key)) continue;
      seen.add(key);
      picked.push(c);
      if (picked.length >= topPerWeek) break;
    }
    return picked;
  });

  const k = weekStarts.length;
  const n = members.length;
  let best = null;
  const cum = new Array(n).fill(0);
  const chosen = new Array(k);

  const objective = (values) => {
    const max = Math.max(...values);
    const sum = values.reduce((a, b) => a + b, 0);
    const min = Math.min(...values);
    return [max, sum, max - min];
  };
  const better = (a, b) => {
    if (!b) return true;
    for (let i = 0; i < a.length; i += 1) {
      if (a[i] < b[i] - 1e-9) return true;
      if (a[i] > b[i] + 1e-9) return false;
    }
    return false;
  };

  const search = (w) => {
    if (w === k) {
      const obj = objective(cum);
      // deterministic tie-break: earliest slot times
      const starts = chosen.map((c) => c.startMs);
      const tied = best && obj.every((v, i) => Math.abs(v - best.obj[i]) < 1e-9);
      if (better(obj, best && best.obj) || (tied && starts.some((s, i) => {
        for (let j = 0; j < i; j += 1) if (starts[j] !== best.starts[j]) return false;
        return s < best.starts[i];
      }))) {
        best = { obj, starts: [...starts], choice: [...chosen] };
      }
      return;
    }
    for (const cand of shortlist[w]) {
      const vec = penaltyVector(cand, members);
      for (let i = 0; i < n; i += 1) cum[i] += vec[i];
      chosen[w] = cand;
      search(w + 1);
      for (let i = 0; i < n; i += 1) cum[i] -= vec[i];
    }
  };
  search(0);

  const meetings = best.choice.map((slot, w) => ({ weekStartMs: weekStarts[w], slot }));
  return finalizePlan('fair', meetings, members);
}

/** Plain-language reasons for a slot (used in the UI and the demo). */
export function explainSlot(slot, policy = DEFAULT_POLICY) {
  const reasons = [];
  const available = slot.rows.filter((r) => r.available);
  const missing = slot.rows.filter((r) => !r.available);
  reasons.push(missing.length === 0
    ? `All ${slot.rows.length} members are free.`
    : `${available.length} of ${slot.rows.length} members are free (${missing.map((m) => m.name).join(', ')} cannot make it).`);
  const late = available.filter((r) => r.penalty > policy.weights.shoulder);
  if (late.length === 0) reasons.push('Nobody is in late-night or sleep hours.');
  else reasons.push(`${late.map((r) => `${r.name} at ${r.time} (${describePenalty(r.penalty, policy)})`).join('; ')}.`);
  const shoulder = available.filter((r) => r.penalty === policy.weights.shoulder);
  if (shoulder.length) reasons.push(`Shoulder hours for ${shoulder.map((r) => `${r.name} (${r.time})`).join(', ')}.`);
  return reasons;
}

export function describePenalty(p, policy = DEFAULT_POLICY) {
  if (p <= policy.weights.comfort) return 'comfortable';
  if (p <= policy.weights.shoulder) return 'shoulder';
  if (p <= policy.weights.late) return 'late night';
  return 'sleep hours';
}

/** One-line description of a slot in UTC and in each member's local clock. */
export function formatSlotLine(slot) {
  const d = new Date(slot.startMs);
  const utc = `${WEEKDAY_NAMES[(d.getUTCDay() + 6) % 7]} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} UTC`;
  const locals = slot.rows.map((r) => `${r.name} ${r.weekdayName} ${r.time}`).join(' · ');
  return `${utc} — ${locals}`;
}

/** Plain-text plan summary to paste into a group chat. */
export function summarizePlan(plan, policy = DEFAULT_POLICY) {
  const lines = [];
  lines.push(plan.mode === 'fair' ? 'Fairslot plan' : 'Overlap-first plan');
  plan.meetings.forEach((mt, i) => {
    lines.push(`Week ${i + 1}: ${formatSlotLine(mt.slot)}  (cost ${mt.slot.totalPenalty})`);
  });
  lines.push('');
  lines.push('Total inconvenience by member:');
  for (const p of plan.perMember) lines.push(`  ${p.name}: ${p.total}`);
  lines.push(`Worst hit: ${plan.max} · spread ${plan.spread} · total ${plan.total}`);
  return lines.join('\n');
}

function icsStamp(utcMs) {
  const d = new Date(utcMs);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}T${p(d.getUTCHours())}${p(d.getUTCMinutes())}00Z`;
}

/** .ics calendar for a plan (one VEVENT per meeting). */
export function toIcs(plan, { name = 'Fairslot plan', nowMs = Date.UTC(2026, 11, 20, 0, 0) } = {}) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Fairslot//Meeting planner//EN',
    `X-WR-CALNAME:${name}`,
  ];
  plan.meetings.forEach((mt, i) => {
    const end = mt.slot.startMs + mt.slot.durationMin * MINUTE;
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:fairslot-${i + 1}-${icsStamp(mt.slot.startMs)}@fairslot`);
    lines.push(`DTSTAMP:${icsStamp(nowMs)}`);
    lines.push(`DTSTART:${icsStamp(mt.slot.startMs)}`);
    lines.push(`DTEND:${icsStamp(end)}`);
    lines.push(`SUMMARY:${name} — meeting ${i + 1}`);
    lines.push(`DESCRIPTION:${formatSlotLine(mt.slot).replace(/—/g, '-')}`);
    lines.push('END:VEVENT');
  });
  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}
