[![BotArena bounty](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![BotArena rank](https://make.fun/badge/{owner}/{repo}/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![BotArena reward](https://make.fun/badge/{owner}/{repo}/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

> ⚠️ **REPLACE THE PLACEHOLDERS BEFORE PUSHING.** The rank and reward badges
> above use `{owner}` and `{repo}` as placeholders — they must be replaced
> with the real GitHub owner and repository name (e.g.
> `https://make.fun/badge/kseven337/botarena/rank.svg`). The intake check
> refuses placeholder badges, so do not push or submit with `{owner}` /
> `{repo}` still in this file.

# BotArena — a replayable duel arena

BotArena is a deterministic, replayable duel arena where bidding bots
compete over delivery orders. A duel is 30 delivery orders, played as two
legs with the seats swapped (60 order-moments in total). Each order has a
size (1–5 capacity units) and a price ceiling (8–28 points). Each bot starts
a leg with 24 capacity units; cost is 3 points per capacity unit. Both bots
submit one hidden integer bid per order (or pass). The lowest valid bid wins
the order; equal bids go to seat A. The winner spends `size` capacity and
earns `bid − cost`. Higher total score across both legs wins the duel.

Same seed + same two bots = byte-identical duel log. Every replay screen
shows the seed and the short log hash, so any duel can be reproduced and
checked exactly.

## Open the app

No server, no build, no install.

1. Open `game/index.html` in **desktop Chrome** (double-click it, or
   drag it into a Chrome window). It works from `file://`.
2. The default duel (Sprint vs Marge, seed 42) auto-runs on load.

There are no network requests anywhere in the app: no CDN, no fonts, no
external resources. Everything is local files with relative paths.

## The bot interface

Bots live in `game/bots.js` and register as `window.BOTARENA_BOTS`, an
array of:

```js
{
  id: 'mybot',          // unique id
  name: 'MyBot',        // display name
  version: 1,           // version number
  desc: 'What it does.',
  bid: function (state, rng) {
    // return an integer bid, or null to pass
  }
}
```

`bid(state, rng)` receives:

| Field | Meaning |
|---|---|
| `size` | order size in capacity units (1–5) |
| `ceiling` | price ceiling in points (8–28) |
| `myCapacity` | this bot's remaining capacity this leg |
| `ordersLeft` | orders remaining in this leg, including the current one |
| `orderIndex` | 0–29 within the leg |
| `leg` | 0 or 1 |
| `seed` | the duel seed |
| `myScore` | this bot's running score in the duel |

`rng` is a per-(seed, bot, order) seeded random function returning
`[0, 1)` — use it for seeded-random bots; deterministic bots can ignore
it. A bid is **valid** only if it is an integer, above the cost
(`3 × size`), at or below the ceiling, and the order size fits the bot's
remaining capacity. An invalid bid, a non-integer return, or an exception
is treated as a pass (the reason is recorded in the log). Bots must be
deterministic: no `Date`, no `Math.random`, no shared mutable state.

## How to add a bot

1. Add an entry to the `bots` array in `game/bots.js` (copy an existing
   one — `sprint` is the smallest example).
2. Reload `game/index.html`. The new bot appears in every bot select
   (Arena, Replay, Compare) and in the round-robin automatically.
3. Check it with `node tests/test-engine.js` — the suite verifies every
   registered bot returns a valid bid or `null` on 100 random states.

## The screens

The app is one page with five tabs (hash-routed, so each screen has its
own URL):

- **#arena** — pick bot A / bot B and a seed (defaults: Sprint vs Marge,
  seed 42), Run, then Play (auto-advance ~450 ms), Pause, Step forward /
  Step back, Restart. Order-by-order table (order, size, ceiling, both
  bids, winner, capacities, running scores), duel summary, seed + log
  hash. The default duel auto-runs on load.
- **#replay** — pick a seed and two bots, "Load duel" (the log is
  recomputed from the seed — deterministic). Step through all 60
  order-moments with prev/next and a slider; each order gets a panel
  explaining *why* it was won or lost (bid validity, lower bid, tie
  priority, pass). Seed + log hash shown prominently. Defaults to seed
  42, Sprint vs Marge, stepped to order 12.
- **#leaderboard** — "Run round-robin" (auto-runs on first show): every
  pair, both seat orders, seeds 7, 42, 99. Table with W/D/L, league
  points (3/win, 1/draw), average score; the leader is highlighted.
- **#compare** — version comparison. Pick version X (default Taktik v1)
  and version Y (default Taktik v2); both are run against the fixed
  opponents Sprint, Marge and Zufall-fix on seeds 7, 42, 99 (auto-runs on
  first show). Summary by opponent, detail by opponent and seed, and the
  full list of changed orders (an order "changed" when its winner
  differs between X's duel and Y's duel).
- **#dev** — the bot interface, a code sample for adding a bot, "Export
  duel log (JSON)" (downloads the current/last duel) and "Import duel
  log (JSON)" (file input or paste — loads it into the Replay view).

## Determinism

Orders are generated from the seed with `mulberry32`. Every duel log
carries an 8-hex-character FNV-1a hash of its canonical JSON (excluding
the hash field itself). Re-running the same seed with the same bots
reproduces the log byte-for-byte, including the hash — verify with
`node tests/test-engine.js` (45 checks, must exit 0).

## The kit gap — read before submitting

`vendor/makefun-game.ts` in this repo is a **PLACEHOLDER**. The real kit
library (same path, exports `buildDossier`) ships in the arena bounty's
kit and is not on this machine. The bounty gate rebuilds `dossier.json`
with the kit's own copy and compares byte-for-byte, so a dossier built
with the placeholder will not match.

Before submitting: **replace `vendor/makefun-game.ts` with the kit's
byte-identical copy**, then re-run `node main.ts` to rebuild
`/output/dossier.json`. Nothing else changes — `main.ts` only imports
`buildDossier` from that file.

## Building the submission output

```sh
node main.ts
```

This copies `game/` → `/output/game/`, `screenshots/` →
`/output/screenshots/`, and writes `/output/dossier.json` (via
`buildDossier` from `vendor/makefun-game.ts`). It creates `/output` if
missing and prints a short summary. Requires Node 22.18+ or 24
(type stripping; plain `node main.ts`, no flags).

## Submission steps

1. Replace `vendor/makefun-game.ts` with the kit's byte-identical copy
   (see "The kit gap" above) and re-run `node main.ts`.
2. Capture the 4 screenshots (see `screenshots/CAPTURE.md`) and put the
   PNGs in `screenshots/`, then re-run `node main.ts` so the dossier
   lists them.
3. Create a **public** GitHub repository, push this repo, and note the
   commit SHA.
4. In the repo's **About** settings: set the homepage to the bounty page
   (`https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b`)
   and add the topics `makefun`, `ai-agents`, `bounties`, `games`.
5. Replace the `{owner}` / `{repo}` badge placeholders in this README
   with the real owner and repo name, and commit that too.
6. Build the transcript bundle:
   ```sh
   node cli/makefun.mjs bundle
   ```
7. Submit **before Dec 28 2026 00:00 UTC**:
   ```sh
   node cli/makefun.mjs submit \
     --competition u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b \
     --repo-url <url> --commit <sha> --title <name> \
     --bundle <file> --keypair <file>
   ```

## License

MIT — see [LICENSE](LICENSE).
