import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_POLICY, MINUTE, HOUR, DAY, WEEK,
  zonedParts, offsetMinutesAt, localToUtcMs, parseHM, formatHM,
  minutePenalty, slotPenalty, isFree, evaluateSlot, generateSlotStarts,
  listCandidates, rankByOverlap, rankByTotal, rankByBurden,
  weeklyPools, planOverlapBaseline, planMinTotal, planFair,
  explainSlot, describePenalty, formatSlotLine, summarizePlan, toIcs,
} from '../src/engine.mjs';
import { TEAMS, teamById } from '../data/teams.mjs';

const capstone = teamById('capstone');
const reading = teamById('reading');
const capWeekStarts = [0, 1, 2, 3].map((i) => Date.parse(capstone.weekStart) + i * WEEK);

function capOpts(extra = {}) {
  return { stepMin: capstone.stepMin, durationMin: capstone.durationMin, ...extra };
}

// ---------------------------------------------------------------- time zones

test('Seoul is UTC+9 in January', () => {
  assert.equal(offsetMinutesAt(Date.UTC(2027, 0, 11, 12, 0), 'Asia/Seoul'), 540);
});

test('Kolkata is UTC+5:30 (half-hour offset)', () => {
  assert.equal(offsetMinutesAt(Date.UTC(2027, 0, 11, 12, 0), 'Asia/Kolkata'), 330);
});

test('Berlin is UTC+1 in January and UTC+2 in July', () => {
  assert.equal(offsetMinutesAt(Date.UTC(2027, 0, 11, 12, 0), 'Europe/Berlin'), 60);
  assert.equal(offsetMinutesAt(Date.UTC(2027, 6, 11, 12, 0), 'Europe/Berlin'), 120);
});

test('Toronto is UTC-5 in January and UTC-4 in July', () => {
  assert.equal(offsetMinutesAt(Date.UTC(2027, 0, 11, 12, 0), 'America/Toronto'), -300);
  assert.equal(offsetMinutesAt(Date.UTC(2027, 6, 11, 12, 0), 'America/Toronto'), -240);
});

test('US DST 2027: Toronto flips on 14 March', () => {
  assert.equal(offsetMinutesAt(Date.UTC(2027, 2, 14, 6, 59), 'America/Toronto'), -300);
  assert.equal(offsetMinutesAt(Date.UTC(2027, 2, 14, 7, 0), 'America/Toronto'), -240);
});

test('EU DST 2027: Berlin flips on 28 March', () => {
  assert.equal(offsetMinutesAt(Date.UTC(2027, 2, 28, 0, 59), 'Europe/Berlin'), 60);
  assert.equal(offsetMinutesAt(Date.UTC(2027, 2, 28, 1, 0), 'Europe/Berlin'), 120);
});

test('zonedParts rolls over the date in Seoul', () => {
  const p = zonedParts(Date.UTC(2027, 0, 11, 16, 30), 'Asia/Seoul');
  assert.equal(p.weekday, 2);
  assert.equal(p.hour, 1);
  assert.equal(p.minute, 30);
  assert.equal(p.minuteOfDay, 90);
});

test('zonedParts keeps the half hour for Kolkata', () => {
  const p = zonedParts(Date.UTC(2027, 0, 11, 12, 0), 'Asia/Kolkata');
  assert.equal(p.weekday, 1);
  assert.equal(p.minuteOfDay, 17 * 60 + 30);
});

test('zonedParts maps Sunday to weekday 7', () => {
  assert.equal(zonedParts(Date.UTC(2027, 0, 17, 12, 0), 'UTC').weekday, 7);
});

test('zonedParts maps Saturday to weekday 6', () => {
  assert.equal(zonedParts(Date.UTC(2027, 0, 16, 12, 0), 'UTC').weekday, 6);
});

test('localToUtcMs round-trips a local wall clock', () => {
  for (const [tz, y, mo, d, h, mi] of [
    ['Asia/Seoul', 2027, 1, 11, 21, 0],
    ['Europe/Berlin', 2027, 1, 11, 13, 0],
    ['America/Toronto', 2027, 1, 11, 7, 0],
    ['America/Halifax', 2027, 1, 11, 8, 0],
    ['Asia/Kolkata', 2027, 1, 11, 17, 30],
  ]) {
    const ms = localToUtcMs(tz, y, mo, d, h, mi);
    const p = zonedParts(ms, tz);
    assert.deepEqual([p.year, p.month, p.day, p.hour, p.minute], [y, mo, d, h, mi], tz);
  }
});

test('localToUtcMs lands on the right side of a DST change', () => {
  // Berlin, after the 28 March 2027 spring-forward: 12:00 local is 10:00 UTC
  assert.equal(localToUtcMs('Europe/Berlin', 2027, 3, 28, 12, 0), Date.UTC(2027, 2, 28, 10, 0));
  // and before it: 12:00 local is 11:00 UTC
  assert.equal(localToUtcMs('Europe/Berlin', 2027, 3, 27, 12, 0), Date.UTC(2027, 2, 27, 11, 0));
});

test('one UTC instant shows the right local clock in four cities', () => {
  const t = Date.UTC(2027, 0, 11, 12, 0);
  assert.equal(zonedParts(t, 'Asia/Seoul').minuteOfDay, 21 * 60);
  assert.equal(zonedParts(t, 'Europe/Berlin').minuteOfDay, 13 * 60);
  assert.equal(zonedParts(t, 'America/Toronto').minuteOfDay, 7 * 60);
  assert.equal(zonedParts(t, 'America/Halifax').minuteOfDay, 8 * 60);
});

test('parseHM and formatHM agree', () => {
  assert.equal(parseHM('09:30'), 570);
  assert.equal(parseHM('24:00'), 1440);
  assert.equal(formatHM(570), '09:30');
  assert.equal(formatHM(1440), '00:00');
});

test('parseHM rejects malformed input', () => {
  assert.throws(() => parseHM('9.30'));
  assert.throws(() => parseHM('25:00'));
  assert.throws(() => parseHM('24:01'));
});

// ---------------------------------------------------------------- penalty model

test('weekday 10:00 is comfortable (0)', () => {
  assert.equal(minutePenalty(1, 10 * 60), 0);
});

test('weekday 09:00 starts the comfort window (0)', () => {
  assert.equal(minutePenalty(1, 9 * 60), 0);
});

test('weekday 18:00 is shoulder (2)', () => {
  assert.equal(minutePenalty(1, 18 * 60), 2);
});

test('weekday 07:00 is shoulder (2)', () => {
  assert.equal(minutePenalty(1, 7 * 60), 2);
});

test('weekday 06:59 is still sleep hours (8)', () => {
  assert.equal(minutePenalty(1, 7 * 60 - 1), 8);
});

test('weekday 22:00 is late night (5)', () => {
  assert.equal(minutePenalty(1, 22 * 60), 5);
});

test('weekday 23:59 is late night (5)', () => {
  assert.equal(minutePenalty(1, 23 * 60 + 59), 5);
});

test('weekday 00:00 is sleep hours (8)', () => {
  assert.equal(minutePenalty(1, 0), 8);
});

test('weekend adds +2: Saturday 10:00 is 2', () => {
  assert.equal(minutePenalty(6, 10 * 60), 2);
});

test('weekend adds +2: Sunday 14:00 is 2', () => {
  assert.equal(minutePenalty(7, 14 * 60), 2);
});

test('weekend adds +2: Saturday 23:00 is 7', () => {
  assert.equal(minutePenalty(6, 23 * 60), 7);
});

test('weekend adds +2: Saturday 03:00 is 10', () => {
  assert.equal(minutePenalty(6, 3 * 60), 10);
});

test('slotPenalty averages across the 09:00 boundary', () => {
  // 08:30–09:30: 30 minutes at 2 and 30 minutes at 0
  assert.equal(slotPenalty(1, 8 * 60 + 30, 60), 1);
});

test('slotPenalty of a 14:00 slot is 0', () => {
  assert.equal(slotPenalty(1, 14 * 60, 60), 0);
});

test('slotPenalty crosses local midnight', () => {
  // 23:30–00:30: 30 min late (5) + 30 min night (8)
  assert.equal(slotPenalty(1, 23 * 60 + 30, 60), 6.5);
});

test('slotPenalty of a weekend slot carries the surcharge', () => {
  assert.equal(slotPenalty(6, 10 * 60, 60), 2);
});

test('a custom policy is respected', () => {
  const custom = { ...DEFAULT_POLICY, weights: { comfort: 1, shoulder: 1, late: 1, night: 1 }, weekendSurcharge: 0 };
  assert.equal(minutePenalty(1, 10 * 60, custom), 1);
  assert.equal(minutePenalty(6, 10 * 60, custom), 1);
});

// ---------------------------------------------------------------- availability

const mina = capstone.members[0];
const capWeek = Date.UTC(2027, 0, 11, 0, 0);

test('isFree is true inside a block', () => {
  // Mina is free 05:00–24:00 KST on Monday → Monday 20:00 KST = 11:00 UTC
  assert.equal(isFree(mina, Date.UTC(2027, 0, 11, 11, 0), 60), true);
});

test('isFree is false when the slot ends after the block', () => {
  // Mina Monday block ends 24:00 KST = 15:00 UTC; a slot 14:30–15:30 UTC spills past it
  assert.equal(isFree(mina, Date.UTC(2027, 0, 11, 14, 30), 60), false);
});

test('isFree is true when the slot ends exactly at the block end', () => {
  assert.equal(isFree(mina, Date.UTC(2027, 0, 11, 14, 0), 60), true);
});

test('isFree understands a 24:00 end', () => {
  // 23:00–24:00 KST Monday = 14:00–15:00 UTC
  assert.equal(isFree(mina, Date.UTC(2027, 0, 11, 14, 0), 60), true);
});

test('isFree is false when a slot bridges two blocks with a gap', () => {
  const member = { id: 'x', name: 'X', timeZone: 'UTC', free: [
    { day: 1, start: '18:00', end: '24:00' },
    { day: 2, start: '00:00', end: '02:00' },
  ] };
  // Monday 23:30 – Tuesday 00:30 is not covered by either block
  assert.equal(isFree(member, Date.UTC(2027, 0, 11, 23, 30), 60), false);
});

test('isFree checks the end-of-week wrap', () => {
  const member = { id: 'x', name: 'X', timeZone: 'UTC', free: [{ day: 7, start: '22:00', end: '24:00' }] };
  assert.equal(isFree(member, Date.UTC(2027, 0, 17, 23, 0), 60), true);
  assert.equal(isFree(member, Date.UTC(2027, 0, 17, 23, 30), 60), false);
});

test('isFree uses the member local day, not the UTC day', () => {
  // Monday 06:00 KST = Sunday 21:00 UTC — Mina is free (Monday block), even though UTC says Sunday
  assert.equal(isFree(mina, Date.UTC(2027, 0, 10, 21, 0), 60), true);
});

// ---------------------------------------------------------------- slot evaluation

test('evaluateSlot at 12:00 UTC has the expected local clocks', () => {
  const ev = evaluateSlot(capstone.members, Date.UTC(2027, 0, 11, 12, 0), 60);
  const byId = Object.fromEntries(ev.rows.map((r) => [r.id, r]));
  assert.equal(byId.mina.time, '21:00');
  assert.equal(byId.mina.weekdayName, 'Mon');
  assert.equal(byId.jonas.time, '13:00');
  assert.equal(byId.alex.time, '07:00');
  assert.equal(byId.camila.time, '08:00');
});

test('evaluateSlot at 12:00 UTC scores max 2 and total 6', () => {
  const ev = evaluateSlot(capstone.members, Date.UTC(2027, 0, 11, 12, 0), 60);
  assert.equal(ev.allAvailable, true);
  assert.equal(ev.maxPenalty, 2);
  assert.equal(ev.totalPenalty, 6);
});

test('evaluateSlot at 14:00 UTC scores max 5 and total 5', () => {
  const ev = evaluateSlot(capstone.members, Date.UTC(2027, 0, 11, 14, 0), 60);
  assert.equal(ev.maxPenalty, 5);
  assert.equal(ev.totalPenalty, 5);
  const minaRow = ev.rows.find((r) => r.id === 'mina');
  assert.equal(minaRow.penalty, 5);
});

test('evaluateSlot at 10:00 UTC scores max 8 (Toronto and Halifax before 07:00)', () => {
  const ev = evaluateSlot(capstone.members, Date.UTC(2027, 0, 11, 10, 0), 60);
  assert.equal(ev.maxPenalty, 8);
  assert.equal(ev.rows.find((r) => r.id === 'alex').penalty, 8);
  assert.equal(ev.rows.find((r) => r.id === 'camila').penalty, 8);
});

test('evaluateSlot counts unavailable members separately', () => {
  // Saturday 05:00 UTC is 00:00 in Toronto — free (until 24:00), but let's check Friday 03:00 UTC
  const ev = evaluateSlot(capstone.members, Date.UTC(2027, 0, 12, 3, 0), 60); // Tue 03:00 UTC = Mon 22:00 Toronto
  assert.equal(ev.allAvailable, false);
  assert.ok(ev.availableCount < 4);
});

test('generateSlotStarts covers the window at the step', () => {
  const starts = generateSlotStarts(Date.UTC(2027, 0, 11, 0, 0), Date.UTC(2027, 0, 12, 0, 0), 30, 60);
  assert.equal(starts.length, 47);
  assert.equal(starts[0], Date.UTC(2027, 0, 11, 0, 0));
  assert.equal(starts.at(-1), Date.UTC(2027, 0, 11, 23, 0));
});

test('capstone week 1 has 66 full-attendance candidate slots', () => {
  const cands = listCandidates(capstone.members, { fromMs: capWeek, toMs: capWeek + WEEK, ...capOpts() });
  assert.equal(cands.filter((c) => c.allAvailable).length, 66);
});

test('listCandidates drops slots where nobody is free', () => {
  const cands = listCandidates(capstone.members, { fromMs: capWeek, toMs: capWeek + WEEK, ...capOpts() });
  assert.ok(cands.every((c) => c.availableCount >= 1));
  assert.ok(cands.length < 7 * 48);
});

test('rankByBurden puts the min-max slot first', () => {
  const cands = listCandidates(capstone.members, { fromMs: capWeek, toMs: capWeek + WEEK, ...capOpts() });
  const ranked = rankByBurden(cands.filter((c) => c.allAvailable));
  assert.equal(ranked[0].maxPenalty, 2);
  assert.equal(ranked[0].totalPenalty, 6);
  assert.equal(new Date(ranked[0].startMs).toISOString().slice(0, 16), '2027-01-11T12:00');
});

test('rankByTotal puts the cheapest sum first (14:00 UTC)', () => {
  const cands = listCandidates(capstone.members, { fromMs: capWeek, toMs: capWeek + WEEK, ...capOpts() });
  const ranked = rankByTotal(cands.filter((c) => c.allAvailable));
  assert.equal(ranked[0].totalPenalty, 5);
  assert.equal(new Date(ranked[0].startMs).toISOString().slice(0, 16), '2027-01-11T14:00');
});

test('rankByOverlap picks the earliest all-free slot (10:00 UTC)', () => {
  const cands = listCandidates(capstone.members, { fromMs: capWeek, toMs: capWeek + WEEK, ...capOpts() });
  const ranked = rankByOverlap(cands.filter((c) => c.allAvailable));
  assert.equal(new Date(ranked[0].startMs).toISOString().slice(0, 16), '2027-01-11T10:00');
});

// ---------------------------------------------------------------- plans

test('overlap baseline repeats the earliest all-free slot and burdens Alex/Camila with 32', () => {
  const plan = planOverlapBaseline(capstone.members, capWeekStarts, capOpts());
  assert.equal(plan.meetings.length, 4);
  plan.meetings.forEach((mt, i) => {
    const iso = new Date(mt.slot.startMs).toISOString();
    assert.equal(iso.slice(11, 16), '10:00');
    assert.ok(mt.slot.startMs >= capWeekStarts[i] && mt.slot.startMs < capWeekStarts[i] + WEEK);
  });
  assert.deepEqual(plan.perMember.map((p) => p.total), [8, 0, 32, 32]);
  assert.equal(plan.max, 32);
  assert.equal(plan.total, 72);
});

test('min-total baseline repeats 14:00 UTC and puts 20 on Mina alone', () => {
  const plan = planMinTotal(capstone.members, capWeekStarts, capOpts());
  assert.deepEqual(plan.perMember.map((p) => p.total), [20, 0, 0, 0]);
  assert.equal(plan.max, 20);
  assert.equal(plan.total, 20);
});

test('Fairslot plan repeats 12:00 UTC and caps every member at 8', () => {
  const plan = planFair(capstone.members, capWeekStarts, capOpts());
  assert.equal(plan.mode, 'fair');
  assert.equal(plan.meetings.length, 4);
  for (const mt of plan.meetings) {
    assert.equal(new Date(mt.slot.startMs).toISOString().slice(0, 16).endsWith('T12:00'), true);
    assert.equal(mt.slot.allAvailable, true);
  }
  assert.deepEqual(plan.perMember.map((p) => p.total), [8, 0, 8, 8]);
  assert.equal(plan.max, 8);
  assert.equal(plan.spread, 8);
  assert.equal(plan.total, 24);
});

test('Fairslot is deterministic', () => {
  const a = planFair(capstone.members, capWeekStarts, capOpts());
  const b = planFair(capstone.members, capWeekStarts, capOpts());
  assert.deepEqual(a, b);
});

test('Fairslot beats both baselines on the worst-hit member', () => {
  const fair = planFair(capstone.members, capWeekStarts, capOpts());
  const baseline = planOverlapBaseline(capstone.members, capWeekStarts, capOpts());
  const minTotal = planMinTotal(capstone.members, capWeekStarts, capOpts());
  assert.ok(fair.max < baseline.max);
  assert.ok(fair.max < minTotal.max);
});

test('Fairslot meetings fall inside their own week windows', () => {
  const plan = planFair(capstone.members, capWeekStarts, capOpts());
  plan.meetings.forEach((mt, i) => {
    assert.ok(mt.slot.startMs >= capWeekStarts[i]);
    assert.ok(mt.slot.startMs < capWeekStarts[i] + WEEK);
  });
});

test('per-member totals add up to the plan total', () => {
  const plan = planFair(capstone.members, capWeekStarts, capOpts());
  const sum = plan.perMember.reduce((a, p) => a + p.total, 0);
  assert.equal(sum, plan.total);
});

test('spread is max minus min', () => {
  const plan = planFair(capstone.members, capWeekStarts, capOpts());
  assert.equal(plan.spread, plan.max - plan.min);
});

test('Fairslot falls back to best-effort attendance when nobody can make it together', () => {
  const weekStarts = [0, 1, 2].map((i) => Date.parse(reading.weekStart) + i * WEEK);
  const plan = planFair(reading.members, weekStarts, { stepMin: reading.stepMin, durationMin: reading.durationMin });
  assert.equal(plan.meetings.length, 3);
  for (const mt of plan.meetings) assert.equal(mt.slot.availableCount, 2);
});

test('reading circle has no full-attendance slot at all', () => {
  const start = Date.parse(reading.weekStart);
  const cands = listCandidates(reading.members, { fromMs: start, toMs: start + WEEK, stepMin: 30, durationMin: 60 });
  assert.equal(cands.filter((c) => c.allAvailable).length, 0);
});

test('weeklyPools falls back to the highest attendance when no week has full attendance', () => {
  const start = Date.parse(reading.weekStart);
  const pools = weeklyPools(reading.members, [start], { stepMin: 30, durationMin: 60 });
  assert.ok(pools[0].length > 0);
  assert.ok(pools[0].every((c) => c.availableCount === 2));
});

test('a one-week Fairslot plan is simply the min-max slot', () => {
  const plan = planFair(capstone.members, [capWeek], capOpts());
  assert.equal(new Date(plan.meetings[0].slot.startMs).toISOString().slice(0, 16), '2027-01-11T12:00');
  assert.equal(plan.max, 2);
});

test('planFair rejects an empty week list', () => {
  assert.throws(() => planFair(capstone.members, [], capOpts()));
});

test('planFair works with a tiny shortlist (topPerWeek = 2)', () => {
  const plan = planFair(capstone.members, capWeekStarts, capOpts({ topPerWeek: 2 }));
  assert.equal(plan.max, 8);
});

test('a two-person team with one shared slot picks it', () => {
  const team = [
    { id: 'a', name: 'A', timeZone: 'UTC', free: [{ day: 1, start: '10:00', end: '12:00' }] },
    { id: 'b', name: 'B', timeZone: 'UTC', free: [{ day: 1, start: '11:00', end: '13:00' }] },
  ];
  const plan = planFair(team, [Date.UTC(2027, 0, 11, 0, 0)], { stepMin: 30, durationMin: 60 });
  assert.equal(plan.meetings[0].slot.availableCount, 2);
  assert.equal(new Date(plan.meetings[0].slot.startMs).toISOString().slice(0, 16), '2027-01-11T11:00');
});

test('unavailable members contribute 0 to the plan totals', () => {
  const weekStarts = [0, 1, 2].map((i) => Date.parse(reading.weekStart) + i * WEEK);
  const plan = planFair(reading.members, weekStarts, { stepMin: 30, durationMin: 60 });
  const drew = plan.perMember.find((p) => p.id === 'drew');
  assert.equal(drew.total, 0);
});

test('DST week: Toronto local time shifts after 14 March', () => {
  const before = evaluateSlot(capstone.members, Date.UTC(2027, 2, 8, 12, 0), 60).rows.find((r) => r.id === 'alex');
  const after = evaluateSlot(capstone.members, Date.UTC(2027, 2, 15, 12, 0), 60).rows.find((r) => r.id === 'alex');
  assert.equal(before.time, '07:00');
  assert.equal(after.time, '08:00');
});

test('the same slot costs the same on every weekday of the capstone week', () => {
  const costs = [0, 1, 2, 3, 4].map((d) => evaluateSlot(capstone.members, Date.UTC(2027, 0, 11 + d, 12, 0), 60).totalPenalty);
  assert.deepEqual(costs, [6, 6, 6, 6, 6]);
});

// ---------------------------------------------------------------- explanations, summary, ics

test('explainSlot says everyone is free for a full slot', () => {
  const ev = evaluateSlot(capstone.members, Date.UTC(2027, 0, 11, 12, 0), 60);
  const reasons = explainSlot(ev);
  assert.equal(reasons[0], 'All 4 members are free.');
});

test('explainSlot names the late-night member for 14:00 UTC', () => {
  const ev = evaluateSlot(capstone.members, Date.UTC(2027, 0, 11, 14, 0), 60);
  const text = explainSlot(ev).join(' ');
  assert.match(text, /Mina at 23:00 \(late night\)/);
});

test('explainSlot reports who cannot make a partial slot', () => {
  const start = Date.parse(reading.weekStart);
  const cands = listCandidates(reading.members, { fromMs: start, toMs: start + WEEK, stepMin: 30, durationMin: 60 });
  const ev = cands.find((c) => c.availableCount === 2 && c.rows.some((r) => r.id === 'drew' && !r.available));
  const reasons = explainSlot(ev);
  assert.match(reasons[0], /2 of 3 members are free \(Drew cannot make it\)/);
});

test('describePenalty names the four classes', () => {
  assert.equal(describePenalty(0), 'comfortable');
  assert.equal(describePenalty(2), 'shoulder');
  assert.equal(describePenalty(5), 'late night');
  assert.equal(describePenalty(8), 'sleep hours');
});

test('formatSlotLine reads in UTC and in each local clock', () => {
  const ev = evaluateSlot(capstone.members, Date.UTC(2027, 0, 11, 12, 0), 60);
  const line = formatSlotLine(ev);
  assert.match(line, /^Mon 12:00 UTC/);
  assert.match(line, /Mina Mon 21:00/);
  assert.match(line, /Jonas Mon 13:00/);
  assert.match(line, /Alex Mon 07:00/);
  assert.match(line, /Camila Mon 08:00/);
});

test('summarizePlan includes weeks, totals and the worst hit', () => {
  const plan = planFair(capstone.members, capWeekStarts, capOpts());
  const text = summarizePlan(plan);
  assert.match(text, /^Fairslot plan/);
  assert.match(text, /Week 1: Mon 12:00 UTC/);
  assert.match(text, /Week 4: /);
  assert.match(text, /Mina: 8/);
  assert.match(text, /Worst hit: 8/);
});

test('toIcs writes one VEVENT per meeting with UTC timestamps', () => {
  const plan = planFair(capstone.members, capWeekStarts, capOpts());
  const ics = toIcs(plan);
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 4);
  assert.match(ics, /DTSTART:20270111T120000Z/);
  assert.match(ics, /DTEND:20270111T130000Z/);
  assert.match(ics, /DTSTART:20270201T120000Z/);
});

test('toIcs UIDs are unique', () => {
  const plan = planFair(capstone.members, capWeekStarts, capOpts());
  const uids = [...toIcs(plan).matchAll(/UID:(.+)/g)].map((m) => m[1]);
  assert.equal(new Set(uids).size, uids.length);
});

test('toIcs has no bare newlines inside a line', () => {
  const plan = planFair(capstone.members, capWeekStarts, capOpts());
  const ics = toIcs(plan);
  for (const line of ics.split('\r\n')) assert.ok(!line.includes('\n'));
});

// ---------------------------------------------------------------- sample data integrity

test('every sample team has a valid time zone for each member', () => {
  for (const team of TEAMS) {
    for (const m of team.members) {
      assert.doesNotThrow(() => new Intl.DateTimeFormat('en-US', { timeZone: m.timeZone }));
    }
  }
});

test('every availability block parses and has start before end', () => {
  for (const team of TEAMS) {
    for (const m of team.members) {
      for (const b of m.free) {
        assert.ok(b.day >= 1 && b.day <= 7, `${team.id}/${m.id}`);
        assert.ok(parseHM(b.start) < parseHM(b.end), `${team.id}/${m.id} ${b.start}-${b.end}`);
      }
    }
  }
});

test('capstone has four members and four weeks as the story says', () => {
  assert.equal(capstone.members.length, 4);
  assert.equal(capstone.weeks, 4);
  assert.equal(capstone.durationMin, 60);
});
