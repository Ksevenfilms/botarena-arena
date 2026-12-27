# Screenshots — capture instructions (DO NOT fabricate)

`screenshots/` must hold 4 **real captures of the game running in a desktop
browser**. No PNGs exist yet: there is no headless browser on this VM, so
capturing is a **parent-side step** — open the app in desktop Chrome on a
real machine and screenshot it. Do not generate, draw, or mock these images.

The app auto-runs its defaults, so each capture is roughly one click per
screen. Use a desktop Chrome window at least 1280×800, with the browser
chrome hidden if possible (full-screen / F11), so the tables are fully
readable.

## The 4 captures

| # | File | Screen | What must be visible |
|---|---|---|---|
| 1 | `01-arena-duel.png` | Live duel in progress | Arena table mid-duel, duel summary showing "in progress", **seed + log hash readable** |
| 2 | `02-replay-order.png` | Replay stepped to a specific order | Replay view on one order-moment, the per-order "why" explanation, **seed + log hash readable** |
| 3 | `03-leaderboard.png` | Leaderboard | Round-robin table with W/D/L, points, avg score, leader highlighted |
| 4 | `04-compare.png` | Version comparison | Compare summary + changed-orders list (Taktik v1 vs v2, changed orders > 0) |

## Exact steps

All URLs are `file://` paths to `game/index.html` in this repo, plus the
hash route. (On macOS: `open game/index.html`; on Windows: double-click
`game/index.html`; or drag the file into a Chrome window.)

### 1 — Live duel in progress (`01-arena-duel.png`)

1. Open `game/index.html#arena` (the default duel — Sprint vs Marge,
   seed 42 — auto-runs on load and shows all 60 orders).
2. Click **Restart**, then **Step forward** about 20 times — or press
   **Play** and capture while it is advancing. The summary must read
   "in progress — N of 60 orders" (not the final result).
3. Check the line under the table reads `Seed 42 · Log hash ea5a781f`
   (or the hash for the seed you used) — seed + log hash must be
   readable in the shot.
4. Capture the full window.

### 2 — Replay stepped to a specific order (`02-replay-order.png`)

1. Open `game/index.html#replay`. The view auto-loads the default duel
   (Sprint vs Marge, seed 42) stepped to **moment 12 of 60 — Leg 1,
   Order 12**. Keep that default, or step with **Prev / Next** (or the
   slider) to any single order-moment you prefer — note which one in the
   file name if you change it.
2. Check the position line ("Leg 1 · Order 12 of 30 — moment 12 of 60"),
   the per-order explanation list ("why this order was won/lost"), and
   the `Seed 42 · Log hash ea5a781f` line are all readable.
3. Capture the full window.

### 3 — Leaderboard (`03-leaderboard.png`)

1. Open `game/index.html#leaderboard`. The round-robin (all pairs, both
   seat orders, seeds 7, 42, 99) auto-runs on first show.
2. Wait for the status line to read "Round-robin complete" and the table
   to show all 5 bots with W/D/L, points and avg score, the leader row
   highlighted.
3. Capture the full window.

### 4 — Version comparison (`04-compare.png`)

1. Open `game/index.html#compare`. The comparison (Taktik v1 vs Taktik
   v2 against Sprint, Marge, Zufall-fix on seeds 7, 42, 99) auto-runs on
   first show.
2. Wait for the status line to read "… — 113 changed orders." and check
   the summary table shows changed orders > 0 for every opponent and the
   changed-orders list below it is populated.
3. Capture the full window (scroll if needed so at least the summary and
   the first rows of changed orders are visible).

## After capturing

1. Save the 4 PNGs in this directory with the exact file names above.
2. Re-run `node main.ts` from the repo root so `/output/dossier.json`
   lists the screenshots (with sizes + sha256).
3. Verify the seed + log hash are legible in shots 1 and 2 — zoom in if
   needed; a shot where they cannot be read does not count.
