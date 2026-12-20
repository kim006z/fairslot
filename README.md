# Fairslot — whose 2 a.m. is it?

A meeting-time planner for student teams that span time zones. Overlap grids treat every hour as
equal, so the same person ends up taking the 23:00 or 05:00 slot week after week. Fairslot scores
every all-free slot by **who actually pays** (comfortable, shoulder, late night, sleep hours —
plus a weekend surcharge), then plans the weekly series that keeps the **worst-hit person's total as
low as possible**.

Live: https://kim006z.github.io/fairslot/ · Source: https://github.com/kim006z/fairslot · Demo: https://youtu.be/qggGi3OFn-g

## The problem, in one table

The demo team: four members (Seoul, Berlin, Toronto, Halifax), each free 05:00–24:00 on weekdays,
meeting once a week for four weeks. There are **66 all-free 60-minute slots** in the first week.

| Rule | Picks | Worst-hit member after 4 weeks | Total | Spread |
| --- | --- | --- | --- | --- |
| Overlap grid, first free slot | Mon 10:00 UTC × 4 | Alex, Camila — **32** | 72 | 32 |
| Lowest total cost | Mon 14:00 UTC × 4 | Mina — **20** | 20 | 20 |
| **Fairslot (min worst)** | **Mon 12:00 UTC × 4** | **Mina, Alex, Camila — 8** | 24 | 8 |

- The **overlap grid** picks the earliest all-green cell. 10:00 UTC is 05:00 in Toronto and 06:00 in
  Halifax: sleep hours (8 each per meeting).
- **Lowest total cost** adds everyone's penalty and takes the smallest sum. 14:00 UTC costs only 5
  points — but all of it lands on Mina: 23:00 in Seoul, every single week.
- **Fairslot** accepts a total of 6 instead of 5 so nobody is past 22:00 or before 07:00 local
  (Mina 21:00, Jonas 13:00, Alex 07:00, Camila 08:00). Any other slot where everyone is free has a
  worst hit of at least 2, so 4 weeks × 2 = **8 is optimal** — the engine searches the combinations
  rather than guessing.

## How the engine works

Everything is deterministic, dependency-free JavaScript in `src/engine.mjs`; the page
(`index.html` + `src/app.mjs` + `src/view.mjs`) imports the same file the tests do.

**Time zones.** Local clocks come from the browser's IANA database (`Intl.DateTimeFormat`), never
from hand-written offsets, so half-hour zones (Kolkata +5:30) and DST changes (Berlin 28 March 2027,
Toronto 14 March 2027) are right by construction.

**Penalty per minute of local clock** (`DEFAULT_POLICY`):

| Local time | Class | Penalty |
| --- | --- | --- |
| weekday 09:00–18:00 | comfortable | 0 |
| weekday 07:00–09:00, 18:00–22:00 | shoulder | 2 |
| weekday 22:00–24:00 | late night | 5 |
| any day 00:00–07:00 | sleep hours | 8 |
| Sat/Sun | +2 on whatever class the hour is in | |

A slot's penalty is the average over its minutes, so a slot that crosses 09:00 or midnight gets its
true average (e.g. 08:30–09:30 → 1.0; 23:30–00:30 → 6.5).

**Availability.** Each member lists free blocks in their own local time (day 1=Mon … 7=Sun,
`HH:MM`–`HH:MM`, `24:00` allowed). A slot is attendable if a block covers its first and last local
minute — including blocks that run past midnight or wrap the end of the week.

**Choosing slots.**

1. Enumerate every `stepMin`-minute candidate slot in the week, evaluate it for every member, keep
   the slots with the highest attendance (all members, or the best available when nobody shares a
   slot — shown as the "reading circle" scenario).
2. `rankByBurden` orders by **worst-hit person (min-max)**, then total, then the clock.
   `rankByTotal` orders by total only; `rankByOverlap` by attendance then earliest.
3. For a weekly series, `planFair` takes the top `topPerWeek` slots of each week (8) and searches
   the combinations to minimise the worst member's cumulative total, then the sum, then the spread,
   with the earliest slot times as the deterministic tie-break.

**Outputs.** Every result is explainable: `explainSlot` says *who is free, who is not, and why the
slot costs what it costs*. `summarizePlan` produces the group-chat text and `toIcs` writes a
calendar file with one `VEVENT` per meeting (UTC timestamps, unique UIDs).

## What is in the app

- Two sample teams: **CS capstone stand-up** (the headline scenario above) and **Reading circle**,
  three members who never line up — the fallback to best-effort attendance.
- The Fairslot pick with each member's local clock and penalty chip, and a "why not the cheapest
  total?" box.
- Three-rule comparison (overlap grid / lowest total / Fairslot) with per-member burden bars.
- The ranked slot table (top 8 of 66), the team cards, and a 7×24 UTC availability heat map that
  shows the trap: "everyone is free" looks all green while someone is asleep.
- Copy-the-plan and download-`.ics` buttons. No accounts, no server, no network: switching teams
  re-computes everything in the page.

## Run it, test it

```bash
# tests (Node 22, built-in test runner) — 112 tests
node --test

# serve the page locally
python3 -m http.server 8000    # then open http://localhost:8000/
```

- `tests/engine.test.mjs` — time zones and DST, penalty boundaries, availability rules, slot
  evaluation, all three plans, explanations, `.ics`. 80 tests.
- `tests/view.test.mjs` — view-model helpers and the headline numbers. 23 tests.
- `tests/wiring.test.mjs` — `index.html` ↔ `app.mjs` wiring, no external requests, footer test
  count. 9 tests.
- `tools/shots.py` — Playwright script that serves the folder and captures the real screenshots in
  `screenshots/` (also checks the phone viewport has no horizontal overflow and the console is
  clean).
- GitHub Actions runs `node --test` on every push (`.github/workflows/ci.yml`).

## Files

```
index.html            page shell
src/engine.mjs        pure engine: time zones, penalties, candidates, plans, ics
src/view.mjs          pure view-model helpers for the page
src/app.mjs           DOM rendering for one team at a time
src/style.css         all styles (system fonts, responsive down to 390 px)
data/teams.mjs        the two invented sample teams
tests/*.test.mjs      node --test suites
tools/shots.py        real-browser screenshots
tools/make_thumb.py   1350×900 Devpost thumbnail from screenshot 01
tools/build_video.py  2–3 minute demo video from screenshots + narration
screenshots/          captured from the running page
media/                demo video, narration audio, exported .ics
docs/                 Devpost story, thumbnail
```

## Limits and honest notes

- The cost model is a simple, explicit **student-week clock policy**; a team with unusual schedules
  can see the exact weights in `DEFAULT_POLICY` and `minutePenalty` — it is not a learning model.
- Availability is entered per weekday (recurring), not per calendar date. A one-off exception
  (an exam on a Thursday) is modelled by editing that day's block.
- The series search looks at the top 8 slots per week (`topPerWeek`) — a deliberate cap that keeps
  the page instant and makes the result deterministic; a wider search only matters for pathological
  inputs.
- All names, time zones and free blocks in `data/teams.mjs` are invented for the demo.

## Licence

MIT — see `LICENSE`.
