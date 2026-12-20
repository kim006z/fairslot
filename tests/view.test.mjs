import test from 'node:test';
import assert from 'node:assert/strict';

import {
  formatUtcSlot, formatUtcDate, tzLabel, penaltyClass, penaltyWords,
  summarizeFreeBlocks, attendanceGrid, buildViewModel, RULES,
} from '../src/view.mjs';
import { teamById } from '../data/teams.mjs';

const capstone = teamById('capstone');
const reading = teamById('reading');
const WEEK_START = Date.UTC(2027, 0, 11, 0, 0);

test('formatUtcSlot renders a weekday and UTC clock', () => {
  assert.equal(formatUtcSlot(Date.UTC(2027, 0, 11, 12, 0)), 'Mon 12:00 UTC');
  assert.equal(formatUtcSlot(Date.UTC(2027, 0, 17, 23, 30)), 'Sun 23:30 UTC');
});

test('formatUtcDate renders a readable date', () => {
  assert.equal(formatUtcDate(WEEK_START), 'Mon 11 Jan 2027');
});

test('tzLabel shows whole-hour offsets', () => {
  assert.equal(tzLabel('Asia/Seoul', WEEK_START), 'UTC+9');
  assert.equal(tzLabel('Europe/Berlin', WEEK_START), 'UTC+1');
  assert.equal(tzLabel('America/Toronto', WEEK_START), 'UTC−5');
});

test('tzLabel shows half-hour offsets', () => {
  assert.equal(tzLabel('Asia/Kolkata', WEEK_START), 'UTC+5:30');
});

test('tzLabel handles UTC itself', () => {
  assert.equal(tzLabel('UTC', WEEK_START), 'UTC');
});

test('tzLabel follows DST in summer', () => {
  assert.equal(tzLabel('Europe/Berlin', Date.UTC(2027, 6, 11, 12, 0)), 'UTC+2');
  assert.equal(tzLabel('America/Toronto', Date.UTC(2027, 6, 11, 12, 0)), 'UTC−4');
});

test('penaltyClass buckets the four penalty levels', () => {
  assert.equal(penaltyClass(0), 'comfort');
  assert.equal(penaltyClass(2), 'shoulder');
  assert.equal(penaltyClass(3.5), 'late');
  assert.equal(penaltyClass(5), 'late');
  assert.equal(penaltyClass(8), 'night');
});

test('penaltyWords names the four penalty levels', () => {
  assert.equal(penaltyWords(0), 'comfortable');
  assert.equal(penaltyWords(2), 'shoulder');
  assert.equal(penaltyWords(5), 'late night');
  assert.equal(penaltyWords(8), 'sleep hours');
});

test('summarizeFreeBlocks compresses consecutive weekdays', () => {
  assert.equal(summarizeFreeBlocks(capstone.members[0].free), 'Mon–Fri 05:00–24:00 · Sat–Sun 07:00–24:00');
});

test('summarizeFreeBlocks lists non-consecutive days separately', () => {
  const blocks = [
    { day: 1, start: '09:00', end: '10:00' },
    { day: 3, start: '09:00', end: '10:00' },
    { day: 5, start: '09:00', end: '10:00' },
  ];
  assert.equal(summarizeFreeBlocks(blocks), 'Mon, Wed, Fri 09:00–10:00');
});

test('summarizeFreeBlocks handles two different windows', () => {
  const blocks = [
    { day: 1, start: '07:00', end: '10:00' },
    { day: 2, start: '07:00', end: '10:00' },
    { day: 1, start: '18:00', end: '23:00' },
    { day: 2, start: '18:00', end: '23:00' },
  ];
  assert.equal(summarizeFreeBlocks(blocks), 'Mon–Tue 07:00–10:00 · Mon–Tue 18:00–23:00');
});

test('attendanceGrid is 7 rows by 24 columns', () => {
  const grid = attendanceGrid(capstone.members, WEEK_START, 60);
  assert.equal(grid.length, 7);
  assert.ok(grid.every((row) => row.length === 24));
});

test('attendanceGrid peaks at all four members at Monday 12:00 UTC', () => {
  const grid = attendanceGrid(capstone.members, WEEK_START, 60);
  assert.equal(grid[0][12], 4);
  assert.equal(Math.max(...grid.flat()), 4);
});

test('attendanceGrid never drops below one free member and is not always full', () => {
  const grid = attendanceGrid(capstone.members, WEEK_START, 60);
  assert.equal(Math.min(...grid.flat()), 1);
  assert.ok(grid.flat().some((n) => n < 4));
});

test('RULES lists the three compared rules with the fair one last', () => {
  assert.deepEqual(RULES.map((r) => r.key), ['overlap', 'minTotal', 'fair']);
});

test('buildViewModel: capstone has 66 all-free slots and picks Mon 12:00 UTC', () => {
  const vm = buildViewModel(capstone);
  assert.equal(vm.fullAttendanceExists, true);
  assert.equal(vm.fullAttendanceCount, 66);
  assert.equal(vm.pick.label, 'Mon 12:00 UTC');
});

test('buildViewModel: capstone cheapest-sum slot is Mon 14:00 UTC and earliest is Mon 10:00 UTC', () => {
  const vm = buildViewModel(capstone);
  assert.equal(vm.cheapest.label, 'Mon 14:00 UTC');
  assert.equal(vm.earliest.label, 'Mon 10:00 UTC');
  assert.notEqual(vm.pick.slot.startMs, vm.cheapest.slot.startMs);
});

test('buildViewModel: the three plans disagree in the story numbers', () => {
  const vm = buildViewModel(capstone);
  assert.equal(vm.plans.fair.max, 8);
  assert.equal(vm.plans.minTotal.max, 20);
  assert.equal(vm.plans.overlap.max, 32);
  assert.equal(vm.plans.fair.total, 24);
  assert.equal(vm.plans.minTotal.total, 20);
  assert.equal(vm.plans.overlap.total, 72);
});

test('buildViewModel: worst-hit names per plan', () => {
  const vm = buildViewModel(capstone);
  assert.deepEqual(vm.plans.fair.worstNames, ['Mina', 'Alex', 'Camila']);
  assert.deepEqual(vm.plans.minTotal.worstNames, ['Mina']);
  assert.deepEqual(vm.plans.overlap.worstNames, ['Alex', 'Camila']);
});

test('buildViewModel: candidate list starts with the pick and has 8 rows', () => {
  const vm = buildViewModel(capstone);
  assert.equal(vm.candidates.length, 8);
  assert.equal(vm.candidates[0].startMs, vm.pick.slot.startMs);
  assert.ok(vm.candidates.every((c) => c.allAvailable));
});

test('buildViewModel: members carry tz labels and free summaries', () => {
  const vm = buildViewModel(capstone);
  assert.equal(vm.members[0].tzLabel, 'UTC+9');
  assert.equal(vm.members[0].freeSummary, 'Mon–Fri 05:00–24:00 · Sat–Sun 07:00–24:00');
  assert.equal(vm.members[1].tzLabel, 'UTC+1');
});

test('buildViewModel: reading circle reports no full attendance and falls back to 2 of 3', () => {
  const vm = buildViewModel(reading);
  assert.equal(vm.fullAttendanceExists, false);
  assert.equal(vm.bestAttendance, 2);
  assert.equal(vm.pick.slot.availableCount, 2);
  assert.equal(vm.plans.fair.meetings.length, 3);
  assert.equal(vm.plans.fair.meetings.every((m) => m.slot.availableCount === 2), true);
});

test('buildViewModel: week label is the Monday of the plan', () => {
  const vm = buildViewModel(capstone);
  assert.equal(vm.weekLabel, 'Week of Mon 11 Jan 2027');
});
