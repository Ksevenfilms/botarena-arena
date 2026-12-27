// BotArena build script — main.ts
//
// Node 22, builtins only. Erasable TypeScript ONLY (no enums, no parameter
// properties) so `node main.ts` runs under Node 22.18+/24 type stripping.
//
// What it does:
//   1. Copies game/        -> /output/game/
//   2. Copies screenshots/ -> /output/screenshots/
//   3. Writes /output/dossier.json via buildDossier() imported from
//      ./vendor/makefun-game.ts (the kit's byte-identical copy, swapped in
//      2026-12-26; the gate rebuilds dossier.json with its own copy of
//      this file and compares byte-for-byte).
//
// game/ and screenshots/ are resolved relative to this file, so main.ts
// works from any working directory. /output is created if missing.
//
// Usage: node main.ts

import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot: string = dirname(fileURLToPath(import.meta.url));
const OUT_DIR: string = '/output';
const GAME_DIR: string = join(repoRoot, 'game');
const SCREENSHOTS_DIR: string = join(repoRoot, 'screenshots');
const SEEDS: number[] = [7, 42, 99];

function listFilesRecursive(dir: string): string[] {
  let out: string[] = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  )) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out = out.concat(listFilesRecursive(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

function main(): void {
  mkdirSync(OUT_DIR, { recursive: true });

  // 1 + 2. Copy the app and the screenshots into /output.
  cpSync(GAME_DIR, join(OUT_DIR, 'game'), { recursive: true });
  if (existsSync(SCREENSHOTS_DIR)) {
    cpSync(SCREENSHOTS_DIR, join(OUT_DIR, 'screenshots'), { recursive: true });
  } else {
    mkdirSync(join(OUT_DIR, 'screenshots'), { recursive: true });
  }

  // 3. Real sample-duel hashes: run the actual engine (UMD module, loaded
  // via createRequire) for the default Sprint-vs-Marge duel on each seed.
  const require = createRequire(import.meta.url);
  const engine = require(join(GAME_DIR, 'engine.js'));
  const bots = require(join(GAME_DIR, 'bots.js'));
  const byId = (id: string): any => bots.find((b: any) => b.id === id);
  const sampleDuels = SEEDS.map((seed: number) => {
    const log = engine.runDuel(byId('sprint'), byId('marge'), seed);
    return {
      seed,
      botA: log.botA,
      botB: log.botB,
      hash: log.hash,
      totals: log.totals,
      winner: log.winner,
    };
  });

  // 3. Write /output/dossier.json with the kit library's real API:
  //    buildDossier(dir, caps) returns canonical JSON bytes, derived
  //    entirely from /output/game/ and /output/screenshots/.
  const dossierBytes = buildDossier(OUT_DIR, {
    text_max_bytes: 163840,
    screenshots: { max: 4, max_bytes: 262144 },
    game_max_files: 993,
    game_max_bytes: 50331648,
  });
  const dossierPath = join(OUT_DIR, 'dossier.json');
  writeFileSync(dossierPath, dossierBytes);

  const gameFiles = listFilesRecursive(join(OUT_DIR, 'game'));
  const shotFiles = listFilesRecursive(join(OUT_DIR, 'screenshots'));

  console.log('BotArena build complete.');
  console.log('  game/:       ' + gameFiles.length + ' files -> /output/game/');
  console.log('  screenshots/: ' + shotFiles.length + ' files -> /output/screenshots/');
  console.log('  dossier:     ' + dossierPath);
  console.log('  sample duels: ' + sampleDuels.map((d: any) => 'seed ' + d.seed + ' hash ' + d.hash).join(', '));
}

main();
