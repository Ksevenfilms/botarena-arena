# BotArena — build spec (bounty: u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b, $28, deadline Dec 28 2026 00:00 UTC)

Work dir: `~/workspace/project-100k/makefun/botarena-arena/`
Repo layout (what main.ts must produce under /output, and what the repo holds):
- `main.ts` (repo root, Node 22, builtins only) — copies `game/` -> `/output/game/`, `screenshots/` -> `/output/screenshots/`, writes `/output/dossier.json`
- `vendor/makefun-game.ts` — PLACEHOLDER for the kit's library (see "Kit gap" below). main.ts imports buildDossier from it if present.
- `game/index.html` (+ `game/engine.js`, `game/bots.js`, `game/app.js`, `game/style.css`) — static app, relative paths only, NO network requests, must open from file:// in desktop Chrome
- `screenshots/` — 4 PNGs, real captures of the game running (captured later in a real browser; do NOT fake them)
- `README.md`, `LICENSE` (MIT)

## The discipline (exact rules — do not deviate)
- A duel = 30 delivery orders, played as TWO legs with seats swapped (60 order-moments total).
- Order: size 1–5 capacity units, price ceiling 8–28 points. Generated deterministically from the seed.
- Each bot starts with 24 capacity units. Cost = 3 points per capacity unit.
- Per order both bots see: order size, price ceiling, their own remaining capacity. Each submits one hidden integer bid, or passes.
- A bid is VALID only if: integer, > cost (3*size), <= ceiling, and size <= bot's remaining capacity. Invalid bid = treated as pass (record the reason).
- Lowest valid bid wins the order. Equal bids: fixed seat priority decides (seat A wins ties).
- Winner spends `size` capacity and earns `bid - cost`. Loser earns 0, spends 0. Both pass/invalid: no winner.
- Higher total score (sum of both legs) wins the duel; equal totals = draw.
- Determinism: same seed + same two bots = byte-identical duel log. Show seed + short log hash on replay screen.

## Engine API (game/engine.js) — exact contract, UI depends on it
Expose as `window.BotArena` (browser) and also usable in Node (UMD-style: `typeof module !== 'undefined'` export):
- `mulberry32(seed)` -> function returning [0,1)
- `generateOrders(seed)` -> Array(30) of `{size, ceiling}`; size = 1+floor(rng()*5); ceiling = 8+floor(rng()*21)
- `hashLog(log)` -> 8-hex-char FNV-1a 32-bit hash of canonical JSON (stable key order) of the duel log (excluding the hash field itself)
- `runDuel(botA, botB, seed)` -> log object:
  `{seed, botA: id, botB: id, legs: [{seatA: id, seatB: id, orders: [OrderResult]}], totals: {A, B}, winner: 'A'|'B'|'draw', hash}`
  OrderResult: `{n (0-29 within leg), leg (0|1), size, ceiling, bidA, bidB (int or null), validA, validB, winner: 'A'|'B'|null, reason (short string, e.g. 'A lower bid', 'tie — seat A priority', 'B passed', 'both passed', 'A bid invalid'), capA, capB (after), scoreA, scoreB (running totals within the duel)}`
  Bot call: `bot.bid(state, rng)` where state = `{size, ceiling, myCapacity, ordersLeft, orderIndex, leg, seed, myScore}` and rng is a per-(seed,bot,orderIndex) mulberry32 so seeded-random bots are deterministic. Bot returns integer or null. Any exception/invalid return = pass (record reason 'bot error — treated as pass').
- `roundRobin(bots, seeds)` -> rows: `{id, name, w, d, l, points (3/win, 1/draw), avgScore (mean total score per duel), played}` — each pair, both seat orders, one duel per seed in `seeds` (default [7, 42, 99])
- `compareVersions(botX, botY, opponents, seeds)` -> `{rows: per opponent per seed {opponent, seed, totalX, totalY, winnerX, winnerY, changed}, changedOrders: [{opponent, seed, leg, n, size, ceiling, bidX, bidY, winnerX, winnerY}]}` — run X and Y vs each opponent on the same seeds; an order "changed" when its winner differs between X's duel and Y's duel (compare the same leg/order index).

## Bots (game/bots.js) — at least 4, deterministic, registered as `window.BOTARENA_BOTS` (array of {id, name, version, desc, bid})
- `sprint` "Sprint" v1 — bids cost+1 whenever valid (volume). Desc: bids low to win volume.
- `marge` "Marge" v1 — bids midpoint: cost + ceil((ceiling-cost)/2), when valid (margin).
- `taktik` "Taktik" v1 — adaptive: if myCapacity is scarce vs orders left (myCapacity < ordersLeft*2) bid cost+1; else bid cost + ceil(0.6*(ceiling-cost)); pass when size > myCapacity or ceiling <= cost. Deterministic, no RNG.
- `taktik2` "Taktik" v2 — same adaptive shape as v1 but different aggression: scarce (myCapacity < ordersLeft*3) → bid cost+2 (not cost+1); non-scarce → margin 0.4 (not 0.6). v1 and v2 MUST differ in the branch that is actually reached (scarce), so the version comparison shows changed orders. (Revision 2026-12-26: the original v2 differed only in the non-scarce branch, which is structurally unreachable with 24 capacity / 30 orders — 0 changed orders on seeds 0–199. The scarce-branch difference fixes this.)
- `zufall` "Zufall-fix" v1 — seeded pseudo-random: bid = cost + 1 + floor(rng() * (ceiling - cost)) when a valid bid exists, else pass. Uses the rng passed in (already seeded per order).

## UI (game/index.html + game/app.js + game/style.css)
- Single-page app, top nav with 5 tabs, URL hash routing (#arena, #replay, #leaderboard, #compare, #dev). No external resources (no CDN/fonts). Clean dark "arena" theme, readable tables.
- Arena: selects for bot A / bot B (default Sprint vs Marge), seed input (default 42), Run button. Order-by-order table (order #, size, ceiling, bid A, bid B, winner, capacity A/B, running score A/B). Controls: Play (auto-advance ~450ms), Pause, Step forward, Step back, Restart. Duel summary (totals, winner) + seed + log hash visible. Auto-run the default duel on load (so a screenshot is one click away).
- Replay: seed + bot A/B selects, "Load duel" (recomputes the log from the seed — deterministic). Step through every order with prev/next + slider; per-order panel explaining WHY the order was won/lost (bid validity, lower bid, tie priority, pass). Seed + log hash shown prominently.
- Leaderboard: "Run round-robin" (also auto-run on first show) — table with bot, W/D/L, league points, avg score; highlight leader.
- Version compare: X select (default Taktik v1), Y select (default Taktik v2), fixed opponents Sprint/Marge/Zufall-fix, seeds [7,42,99], Run (auto-run on first show). Summary table (per opponent: totals X vs Y, wins) + list of changed orders (opponent, seed, order, what changed).
- Developer: the bot interface (function signature, state fields, return contract, validity rules), a code sample for adding a bot, "Export duel log (JSON)" download button for the current/last duel, "Import duel log (JSON)" via file input + textarea paste (loads it into the Replay view).
- All screens must work from file:// with no server.

## Tests (tests/)
Node test script (plain node, no deps) that: checks order generation determinism (same seed twice = identical), duel determinism (same duel twice byte-identical incl. hash), rules (valid/invalid bids, tie priority, seat swap, capacity spend, scoring), all bots return valid-or-null on 100 random states, leaderboard points math, version-compare changed-order detection. Must exit 0 with a PASS summary.

## Kit gap (read before writing main.ts)
The bounty gate rebuilds dossier.json with the kit's own library copy and compares byte-for-byte. The kit library (`vendor/makefun-game.ts`, exports `buildDossier`) is NOT on this machine — it ships in the arena bounty's kit, which has to be fetched (parent-side). So: `vendor/makefun-game.ts` is a clearly-marked PLACEHOLDER implementing a best-effort `buildDossier` (writes a dossier.json with title, description, files, screenshots list, seeds/hashes). main.ts must import buildDossier from it and write dossier.json with it, so swapping in the real kit file changes nothing else. Document this prominently in README + final report: replacing vendor/makefun-game.ts with the kit's byte-identical copy is the one remaining step for a gate-valid dossier.

## Screenshots (do NOT fabricate)
screenshots/ must hold 4 real captures: (1) live duel in progress, (2) replay stepped to a specific order, (3) leaderboard, (4) version comparison. Seed + log hash must be readable in 1 and 2. No headless browser exists on this VM — captures are a parent-side step in a real browser (the app auto-runs defaults to make this one click per screen). Leave screenshots/ with a CAPTURE.md note if no PNGs can be produced here.
