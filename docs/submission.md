## Inspiration

Student teams stopped being local a long time ago. A capstone group can be four people in Seoul, Berlin, Toronto and Halifax, and the usual way to pick a weekly meeting is a green overlap grid: find the block where everyone is free, take the first one, done.

That answer is wrong in a quiet way. The grid treats every hour as equal, so the same person keeps paying. In our demo team the earliest all-free block is Monday 10:00 UTC — 05:00 in Toronto and 06:00 in Halifax. Every week. The grid says everyone can make it; it does not say that two people are setting an alarm for 05:00 four weeks in a row.

We wanted a planner that asks the question the grid skips: **whose 2 a.m. is it?** Once every candidate slot has a cost per person, the next question is what fairness means for a series of meetings — and the honest answer is not "lowest total", because a cheap total can sit on one person's back. It is "keep the worst-hit person's total as low as possible".

## What it does

Fairslot takes a team — each member's time zone and the blocks when they are free, written in their own local time — and:

1. **Scores every all-free slot by local clock.** Each minute of a member's local time is in one of four classes: comfortable (weekday 09:00–18:00, 0), shoulder (07:00–09:00 and 18:00–22:00, 2), late night (22:00–24:00, 5) or sleep hours (00:00–07:00, 8). Weekends add +2. A slot's penalty is the average over its minutes, so a slot crossing 09:00 or midnight gets its true average.
2. **Ranks the candidates by who pays.** Coverage first, then the worst single hit (min-max), then the total. For the demo team it recommends **Monday 12:00 UTC**: Mina 21:00, Jonas 13:00, Alex 07:00, Camila 08:00 — nobody in late-night or sleep hours.
3. **Plans the weekly series.** For four weekly meetings it searches combinations of the top slots per week to minimise the worst member's cumulative total, then the total, then the spread, with the earliest slot as a deterministic tie-break.
4. **Shows the alternatives.** The page compares three rules on the same team: the overlap grid's first free slot (worst-hit 32 after four weeks), the lowest total cost (worst-hit 20, all on Mina at 23:00), and Fairslot (worst-hit 8, spread 8). Burden bars per member make the difference visible at a glance.
5. **Explains everything.** Each pick lists who is free, who is not, and why the cost is what it is. A 7×24 UTC availability heat map shows the trap directly: "everyone is free" looks all green while someone is asleep. The plan copies to the clipboard as text and downloads as an `.ics` calendar file with one event per meeting.
6. **Handles the awkward case.** When nobody shares a slot (the "Reading circle" sample: Seoul, Chicago, Auckland), it falls back to the slots with the best attendance and still minimises the worst hit, saying so on the page.

## How we built it

**Engine first, UI second.** `src/engine.mjs` is a dependency-free ES module with no clock and no network: time-zone conversion, penalties, availability, slot evaluation, ranking, series planning, explanations and `.ics` output. The page (`index.html`, `src/app.mjs`, `src/view.mjs`) imports exactly the same file the tests import, so what the demo shows is what the suite checks.

**Time zones from the platform.** Local clocks come from the browser's IANA database through `Intl.DateTimeFormat`, never from hand-written offsets. That makes half-hour zones (Kolkata +5:30) and DST transitions (Berlin 28 March 2027, Toronto 14 March 2027) correct by construction — the test suite pins both DST dates and the half-hour offset.

**Availability in local time.** Each member lists free blocks per weekday in their own clock (`HH:MM`–`HH:MM`, `24:00` allowed). A slot is attendable when a block covers its first and last local minute; the checks handle blocks that run to midnight and the Sunday→Monday wrap.

**Series planning as a small exact search.** For each week the top 8 slots by min-max are kept (`topPerWeek`), and a depth-first search over the combinations minimises (worst cumulative total, sum, spread, earliest times). 8⁴ = 4,096 combinations takes well under a second and makes the answer reproducible and provable — the README records why 8 is optimal for the demo team: every all-free slot has a worst hit of at least 2, so 4 weeks × 2 = 8 cannot be beaten.

**Tests.** `node --test` runs 112 tests with no dependencies: penalty boundaries (08:30–09:30 → 1.0, 23:30–00:30 → 6.5), DST offsets on both sides of a transition, availability edge cases, the three plans and their numbering, explanations, `.ics` structure, view-model numbers, and wiring checks that `index.html` and `app.mjs` agree and that neither the page nor the stylesheet makes an external request. GitHub Actions runs the suite on every push. A Playwright script (`tools/shots.py`) serves the folder and captures the real screenshots in `screenshots/`, checks the 390 px phone viewport has zero horizontal overflow and that the console stays clean.

**Tools and technologies.** JavaScript (ES modules), Node 22 built-in test runner, GitHub Actions, Playwright + Chromium for screenshots, Python + Pillow for the thumbnail and video frames, `Intl.DateTimeFormat` for time zones. No frameworks, no build step, no server, no database, no network at runtime.

**Team.** KIM JUNGHYUN — solo, College/University division. The project's own data (`data/teams.mjs`) is invented: names and free blocks are fictional demo data, not real people.

**AI disclosure.** I used an AI coding assistant (Pickle) to help draft code, tests and this write-up. I reviewed the logic, ran every test and regenerated every number from the code before submitting. The cost model is not a learned model — it is an explicit table of weights in `DEFAULT_POLICY`, so anyone can check it.

## Challenges

- **"Everyone is free" is not "everyone is fine".** The first version ranked by the fewest people in uncomfortable hours; that picked 14:00 UTC because three of the four were in daytime, and quietly left Mina at 23:00 every week. Looking at the worst-hit person instead (min-max) changed the pick to 12:00 UTC and dropped the worst cumulative cost from 20 to 8.
- **"Lowest total" can be worse than it looks.** The sum at 14:00 UTC is 5 against 6 at 12:00 UTC — cheaper! — but all five points are Mina's. Making the comparison three-way in the UI (overlap grid vs lowest total vs Fairslot) was what made the fairness argument legible instead of abstract.
- **Boundaries are where time-zone code goes wrong.** A 60-minute slot starting at 08:30 is half shoulder (2) and half comfortable (0). Averaging penalty minute-by-minute, and letting `slotPenalty` roll the weekday over local midnight, fixed both the arithmetic and the edge cases at week ends.
- **A slot that ends at 24:00 kills the naive check.** Treating the end as `minute 1440` and comparing the first and last local minutes — with blocks shifted ±7 days for the week wrap — made availability honest for night-owl blocks.
- **The fallback state had to be a feature, not an error.** With the reading circle no slot has everyone. Instead of throwing, planning drops to the best-attendance slots (2 of 3) and the page says so in a notice; the person who cannot make it is shown as "not free" and contributes 0.
- **No network at runtime.** ES modules need HTTP, so the Playwright script starts a throwaway localhost server inside the test process. The deployed page itself makes no external requests at all — no fonts, no analytics, no CDN.

## Accomplishments

- A working, deployed page at https://kim006z.github.io/fairslot/ with two playable teams, three compared rules, burden bars, a ranked 66-slot table, a 24×7 UTC heat map, copy-to-clipboard and `.ics` download.
- **112 automated tests passing** locally and in CI, including DST on both sides of both transitions and a half-hour time zone.
- A headline result that is easy to re-derive by hand: 66 all-free slots; overlap grid 32 / cheapest sum 20 / Fairslot **8** as the worst-hit total over four weeks; 8 is provably the floor.
- Time zones, availability and penalties all handled with pure functions — the same engine runs in the browser and in `node --test`.
- Everything in the page is explained in words: every pick has reasons, and the comparison names the person each rule hurts.

## What we learned

Fairness needs a definition before it can be computed, and the definition is a product decision: minimising the total is not the same as minimising the worst hit, and choosing the second changed every recommendation in the demo. Once the definition is written down as `(worst cumulative total, sum, spread, earliest)`, an exhaustive search over a short list is enough, and the result can be checked by hand.

The second lesson is that time zones are data, not arithmetic. Leaning on the platform's IANA database and pinning DST days in tests removed a whole class of bugs we would never have caught by eyeballing the page.

## What's next

- Per-date exceptions (a Thursday exam) on top of the weekly blocks, and a shareable link that encodes a team so a group can open the same page without an account.
- A "what if" toggle: drop a member, change a shift, or add a 15-minute buffer between back-to-back meetings.
- Weight the classes per person (someone who genuinely prefers mornings can say so) instead of one global student-week table.
- A "swap this meeting" suggestion when one week's slot is no longer available.

## Links

- Live: https://kim006z.github.io/fairslot/
- Source: https://github.com/kim006z/fairslot
- Demo video: https://youtu.be/PLACEHOLDER
- Team: KIM JUNGHYUN (solo, College/University division) — Seoul, South Korea
