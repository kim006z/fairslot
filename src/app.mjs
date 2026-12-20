/*
 * Fairslot page script. Imports the pure engine + view model and renders one team at a time.
 * No framework, no network, no dependencies.
 */
import {
  WEEKDAY_NAMES, summarizePlan, toIcs, evaluateSlot, formatSlotLine,
} from './engine.mjs';
import { TEAMS, teamById } from '../data/teams.mjs';
import {
  buildViewModel, penaltyClass, penaltyWords, formatUtcSlot, RULES,
} from './view.mjs';

const state = { teamId: TEAMS[0].id, copied: '' };
const app = document.getElementById('app');
const scenariosEl = document.getElementById('scenarios');

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function chip(penalty) {
  const cls = penaltyClass(penalty);
  const label = penaltyWords(penalty);
  const num = Number.isInteger(penalty) ? penalty : penalty.toFixed(1);
  return `<span class="chip ${cls}">${esc(label)} · ${num}</span>`;
}

function renderScenarios() {
  scenariosEl.innerHTML = TEAMS.map((t) => (
    `<button class="scenario-btn" type="button" data-team="${esc(t.id)}" aria-pressed="${t.id === state.teamId}">${esc(t.name)}</button>`
  )).join('');
  scenariosEl.querySelectorAll('button').forEach((b) => {
    b.addEventListener('click', () => {
      state.teamId = b.dataset.team;
      state.copied = '';
      render();
    });
  });
}

function localRows(slot) {
  return slot.rows.map((r) => {
    const tz = slot.tzById ? slot.tzById[r.id] : '';
    const value = r.available ? chip(r.penalty) : '<span class="chip zero">not free</span>';
    return `<li>
      <span class="who">${esc(r.name)}</span>
      <span class="tz">${esc(tz)}</span>
      <span class="clock">${esc(r.weekdayName)} ${esc(r.time)}</span>
      ${value}
    </li>`;
  }).join('');
}

function withTz(slot, members) {
  const tzById = Object.fromEntries(members.map((m) => [m.id, `${m.tzLabel} · ${m.timeZone.split('/').pop().replace(/_/g, ' ')}`]));
  return { ...slot, tzById };
}

function renderPick(vm) {
  const pick = withTz(vm.pick.slot, vm.members);
  const fallback = !vm.fullAttendanceExists;
  const weeks = vm.team.weeks;
  const sameAllWeeks = vm.plans.fair.meetings.every((m) => m.slot.startMs % (7 * 24 * 3600 * 1000) === vm.plans.fair.meetings[0].slot.startMs % (7 * 24 * 3600 * 1000));
  const repeat = sameAllWeeks ? `Repeats every ${WEEKDAY_NAMES[((new Date(vm.plans.fair.meetings[0].slot.startMs).getUTCDay() + 6) % 7)]} for ${weeks} weeks` : `${weeks} weekly meetings, planned together`;

  const cheapDiffers = vm.cheapest.slot.startMs !== vm.pick.slot.startMs;
  const cheapBox = cheapDiffers
    ? `<div class="compare-box">
        <h3>Why not the cheapest total?</h3>
        <p><span class="slot-big">${esc(vm.cheapest.label)}</span> has a lower total cost (${vm.cheapest.slot.totalPenalty} vs ${vm.pick.slot.totalPenalty}) — but the whole saving sits on one person.</p>
        <ul class="reasons">${vm.cheapest.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
        <p>Fairslot pays ${vm.pick.slot.totalPenalty - vm.cheapest.slot.totalPenalty} point${vm.pick.slot.totalPenalty - vm.cheapest.slot.totalPenalty === 1 ? '' : 's'} more in total so nobody lands in late-night or sleep hours.</p>
      </div>`
    : `<div class="compare-box">
        <h3>The cheapest total agrees here</h3>
        <p>On this team, the lowest-sum slot and the min-worst slot are the same: <span class="slot-big">${esc(vm.cheapest.label)}</span>. Both keep the worst-hit member at ${vm.cheapest.slot.maxPenalty}.</p>
      </div>`;

  return `
  <section class="panel" aria-labelledby="pick-heading">
    <div class="pick-grid">
      <div>
        <p class="eyebrow">Fairslot pick · ${esc(vm.weekLabel)}</p>
        <h2 class="pick-time" id="pick-heading">${esc(vm.pick.label)}</h2>
        <p class="pick-meta">${esc(repeat)} · ${vm.team.durationMin} min${fallback ? ' · best-effort attendance' : ''}</p>
        <ul class="local-list">
          ${localRows(pick)}
        </ul>
        <ul class="reasons">
          ${vm.pick.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}
          <li><strong>${fallback ? `${vm.bestAttendance} of ${vm.members.length}` : `All ${vm.members.length}`} can attend</strong>, total cost ${vm.pick.slot.totalPenalty}, worst hit ${vm.pick.slot.maxPenalty}.</li>
        </ul>
        <div class="actions">
          <button class="btn" type="button" id="copy-btn">Copy the plan</button>
          <button class="btn ghost" type="button" id="ics-btn">Download .ics</button>
          <span class="copy-msg" id="copy-msg" role="status">${esc(state.copied)}</span>
        </div>
      </div>
      <div>${cheapBox}</div>
    </div>
  </section>`;
}

function bars(plan, members) {
  const scale = Math.max(1, ...plan.perMember.map((p) => p.total));
  return `<div class="bars" aria-hidden="false">${plan.perMember.map((p) => {
    const pct = Math.round((p.total / scale) * 100);
    const worst = p.total === plan.max && plan.max > 0;
    return `<div class="bar-row${worst ? ' worst' : ''}">
      <span class="who">${esc(p.name)}</span>
      <span class="bar-track"><span class="bar-fill${worst ? ' hot' : ''}" style="display:block;width:${pct}%"></span></span>
      <span class="val">${p.total}</span>
    </div>`;
  }).join('')}</div>`;
}

function renderPlans(vm) {
  const rows = RULES.map((rule) => {
    const plan = vm.plans[rule.key];
    const first = plan.meetings[0];
    const allSame = plan.meetings.every((m) => m.slot.startMs % (24 * 3600 * 1000) === first.slot.startMs % (24 * 3600 * 1000));
    const slotCell = allSame ? `${esc(first.label)} × ${plan.meetings.length}` : `${esc(first.label)} →`;
    const worst = plan.max > 0 ? `${plan.worstNames.join(', ')} · ${plan.max}` : 'nobody pays';
    return `<tr class="${rule.key === 'fair' ? 'fair-row' : ''}">
      <th scope="row"><span class="rule-name">${esc(rule.name)}</span><span class="rule-how">${esc(rule.how)}</span></th>
      <td><span class="utc">${slotCell}</span></td>
      <td>${esc(worst)}</td>
      <td class="num">${plan.total}</td>
      <td class="num">${plan.spread}</td>
    </tr>`;
  }).join('');

  const fairBars = bars(vm.plans.fair, vm.members);
  const totalBars = bars(vm.plans.minTotal, vm.members);
  const overlapBars = bars(vm.plans.overlap, vm.members);

  return `
  <section class="panel" aria-labelledby="plans-heading">
    <h2 id="plans-heading">${vm.team.weeks} weekly meetings, three rules</h2>
    <p class="sub">One slot per week, chosen from every slot where the most people are free (${vm.bestAttendance} of ${vm.members.length}). Lower is better for every number except attendance.</p>
    <div class="table-scroll">
      <table class="plan-table">
        <thead>
          <tr><th scope="col">Rule</th><th scope="col">Week 1 slot</th><th scope="col">Worst-hit member</th><th scope="col" class="num">Total</th><th scope="col" class="num">Spread</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <div class="pick-grid" style="margin-top:18px">
      <div>
        <h3>Fairslot burden per member</h3>
        ${fairBars}
      </div>
      <div>
        <h3>Lowest total cost</h3>
        ${totalBars}
        <h3 style="margin-top:14px">Overlap grid, first free slot</h3>
        ${overlapBars}
      </div>
    </div>
  </section>`;
}

function renderCandidates(vm) {
  const members = vm.members;
  const head = members.map((m) => `<th scope="col">${esc(m.name)}<br><span style="font-weight:400;text-transform:none;letter-spacing:0">${esc(m.tzLabel)}</span></th>`).join('');
  const rows = vm.candidates.map((c, i) => {
    const isPick = c.startMs === vm.pick.slot.startMs;
    const cells = c.rows.map((r) => {
      const cls = penaltyClass(r.penalty);
      if (!r.available) return `<td class="timecell"><span class="miss">not free</span></td>`;
      return `<td class="timecell c-${cls}"><span class="t">${esc(r.time)}</span><span class="p">${r.penalty}</span></td>`;
    }).join('');
    return `<tr class="${isPick ? 'pick-row' : ''}">
      <th scope="row">${esc(formatUtcSlot(c.startMs).replace(' UTC', ''))}${isPick ? '<span class="pick-badge">Fairslot</span>' : ''}</th>
      ${cells}
      <td class="num">${c.totalPenalty}</td>
      <td class="num">${c.maxPenalty}</td>
    </tr>`;
  }).join('');
  return `
  <section class="panel" aria-labelledby="cand-heading">
    <h2 id="cand-heading">Every free slot, ranked by who pays</h2>
    <p class="sub">Top ${vm.candidates.length} of ${vm.fullAttendanceCount} ${vm.fullAttendanceExists ? 'slots where everyone is free' : 'best-attendance slots'} in ${esc(vm.weekLabel)}. Each cell is that member’s local clock time and penalty; the last two columns are the total and the worst single hit. UTC day and time in the first column.</p>
    <div class="table-scroll">
      <table class="cand-table">
        <thead><tr><th scope="col">Slot (UTC)</th>${head}<th scope="col" class="num">Total</th><th scope="col" class="num">Worst</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  </section>`;
}

function renderMembers(vm) {
  return `
  <section class="panel" aria-labelledby="members-heading">
    <h2 id="members-heading">The team</h2>
    <p class="sub">Free blocks are written in each member’s own local time, exactly as they would type them.</p>
    <div class="member-grid">
      ${vm.members.map((m) => `<article class="member-card">
        <h3>${esc(m.name)}</h3>
        <p class="role">${esc(m.role)}</p>
        <p class="tzline">${esc(m.tzLabel)} · ${esc(m.timeZone)}</p>
        <p class="free">${esc(m.freeSummary)}</p>
      </article>`).join('')}
    </div>
  </section>`;
}

function renderHeatmap(vm) {
  const hours = Array.from({ length: 24 }, (_, h) => `<th scope="col">${h % 3 === 0 ? String(h).padStart(2, '0') : ''}</th>`).join('');
  const rows = vm.grid.map((row, d) => {
    const cells = row.map((n, h) => `<td class="c${n}" title="${WEEKDAY_NAMES[d]} ${String(h).padStart(2, '0')}:00 UTC — ${n} of ${vm.members.length} free">${n || ''}</td>`).join('');
    return `<tr><th scope="row">${WEEKDAY_NAMES[d]}</th>${cells}</tr>`;
  }).join('');
  return `
  <section class="panel" aria-labelledby="heat-heading">
    <h2 id="heat-heading">Who is free when (UTC)</h2>
    <p class="sub">How many members are free for a ${vm.team.durationMin}-minute slot starting at each hour of the week, in UTC. The all-green-looking cells are exactly the trap: “everyone is free” is not the same as “nobody is asleep”.</p>
    <div class="heatmap-wrap">
      <table class="heatmap">
        <thead><tr><th scope="col"></th>${hours}</tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <div class="heatmap-legend">
      <span>free members:</span>
      ${[0, 1, 2, 3, 4].map((n) => `<span class="sw" style="background:${['#ede7d8', '#cde6dd', '#8ecfc0', '#3d9f8d', '#0c6b5e'][n]}"></span><span>${n}</span>`).join(' ')}
      <span>· columns are UTC hours</span>
    </div>
  </section>`;
}

function bindActions(vm) {
  const copyBtn = document.getElementById('copy-btn');
  const icsBtn = document.getElementById('ics-btn');
  const msg = document.getElementById('copy-msg');
  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      const text = summarizePlan(vm.plans.fair);
      try {
        await navigator.clipboard.writeText(text);
        state.copied = 'Copied to clipboard.';
      } catch {
        state.copied = 'Copy was blocked — select the plan text from the page instead.';
      }
      if (msg) msg.textContent = state.copied;
    });
  }
  if (icsBtn) {
    icsBtn.addEventListener('click', () => {
      const ics = toIcs(vm.plans.fair, { name: `Fairslot — ${vm.team.name}` });
      const blob = new Blob([ics], { type: 'text/calendar' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'fairslot-plan.ics';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    });
  }
}

function render() {
  const team = teamById(state.teamId);
  const vm = buildViewModel(team);
  const lede = `<p class="lede-strip"><strong>${esc(team.name)}</strong><span>${esc(team.lede)}</span><span>${vm.fullAttendanceExists ? `${vm.fullAttendanceCount} all-free slots in week 1` : `no all-free slot — best effort ${vm.bestAttendance} of ${vm.members.length}`}</span></p>`;
  const notice = vm.fullAttendanceExists ? '' : `<p class="notice">No ${team.durationMin}-minute slot works for all ${vm.members.length} members this week. Fairslot falls back to the slots with the best attendance (${vm.bestAttendance} of ${vm.members.length}) and still minimises the worst hit.</p>`;
  app.innerHTML = `${lede}${notice}${renderPick(vm)}${renderPlans(vm)}${renderCandidates(vm)}${renderMembers(vm)}${renderHeatmap(vm)}`;
  bindActions(vm);
  renderScenarios();
}

render();
