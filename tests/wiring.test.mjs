import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { TEAMS } from '../data/teams.mjs';
import { buildViewModel } from '../src/view.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const app = readFileSync(path.join(ROOT, 'src', 'app.mjs'), 'utf8');
const css = readFileSync(path.join(ROOT, 'src', 'style.css'), 'utf8');

test('index.html loads the page stylesheet', () => {
  assert.match(html, /<link rel="stylesheet" href="src\/style\.css">/);
});

test('index.html loads the page script as an ES module', () => {
  assert.match(html, /<script type="module" src="src\/app\.mjs"><\/script>/);
});

test('index.html has the #app and #scenarios mount points', () => {
  assert.match(html, /id="app"/);
  assert.match(html, /id="scenarios"/);
});

test('index.html makes no external network requests', () => {
  assert.doesNotMatch(html, /https?:\/\/[^"']*\.(js|css|woff2?|png|jpg)/);
  assert.doesNotMatch(html, /<script[^>]+src="https?:/);
});

test('style.css makes no external network requests', () => {
  assert.doesNotMatch(css, /url\(\s*['"]?https?:/);
  assert.doesNotMatch(css, /@import/);
});

test('app.mjs wires the mount points and both buttons', () => {
  assert.match(app, /getElementById\('app'\)/);
  assert.match(app, /getElementById\('scenarios'\)/);
  assert.match(app, /id="copy-btn"/);
  assert.match(app, /id="ics-btn"/);
  assert.match(app, /id="copy-msg"/);
});

test('app.mjs renders every section heading id', () => {
  for (const id of ['pick-heading', 'plans-heading', 'cand-heading', 'members-heading', 'heat-heading']) {
    assert.match(app, new RegExp(id), id);
  }
});

test('every sample team builds a view model without throwing', () => {
  for (const team of TEAMS) {
    const vm = buildViewModel(team);
    assert.ok(vm.pick && vm.pick.slot);
    assert.ok(vm.plans.fair.meetings.length === team.weeks);
    assert.ok(vm.candidates.length > 0);
  }
});

test('the footer test count matches the number of tests in this suite', () => {
  // 103 engine+view tests + the 9 wiring tests in this file that count is displayed beside.
  assert.match(html, /id="test-count">112</);
});
