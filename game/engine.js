/* BotArena engine — deterministic duel engine.
 * UMD-style: works in the browser as window.BotArena and in Node via
 * module.exports. No dependencies, no Date, no Math.random.
 *
 * Rules (see SPEC.md "The discipline"):
 * - A duel = 30 orders, played as TWO legs with seats swapped.
 * - Order: size 1-5 capacity units, price ceiling 8-28 points.
 * - Each bot starts each leg with 24 capacity units. Cost = 3 per unit.
 * - A bid is VALID only if: integer, > cost (3*size), <= ceiling, and
 *   size <= bot's remaining capacity. Invalid bid = treated as pass.
 * - Lowest valid bid wins; equal bids: seat A wins ties.
 * - Winner spends `size` capacity and earns `bid - cost`. Loser: 0 / 0.
 * - Higher total score (sum of both legs) wins the duel; equal = draw.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.BotArena = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var ORDERS_PER_LEG = 30;
  var START_CAPACITY = 24;
  var COST_PER_UNIT = 3;
  var DEFAULT_SEEDS = [7, 42, 99];

  /* ------------------------------------------------------------------ */
  /* RNG                                                                 */
  /* ------------------------------------------------------------------ */

  // mulberry32: small deterministic PRNG. Returns a function -> [0, 1).
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Deterministic per-(seed, bot, leg, order) rng seed, so a seeded-random
  // bot sees the same rng stream for the same order in every replay.
  function deriveRngSeed(seed, botId, leg, n) {
    var h = (seed >>> 0) ^ 0x9e3779b9;
    var i;
    for (i = 0; i < botId.length; i++) {
      h = Math.imul(h ^ botId.charCodeAt(i), 2654435761);
      h ^= h >>> 13;
    }
    h = Math.imul(h ^ (leg + 1), 2654435761);
    h ^= h >>> 13;
    h = Math.imul(h ^ (n + 1), 2654435761);
    h ^= h >>> 13;
    return h >>> 0;
  }

  /* ------------------------------------------------------------------ */
  /* Orders                                                              */
  /* ------------------------------------------------------------------ */

  // generateOrders(seed) -> Array(30) of {size, ceiling}.
  // size = 1 + floor(rng()*5)  (1-5); ceiling = 8 + floor(rng()*21) (8-28).
  function generateOrders(seed) {
    var rng = mulberry32(seed);
    var orders = [];
    var i;
    for (i = 0; i < ORDERS_PER_LEG; i++) {
      orders.push({
        size: 1 + Math.floor(rng() * 5),
        ceiling: 8 + Math.floor(rng() * 21)
      });
    }
    return orders;
  }

  /* ------------------------------------------------------------------ */
  /* Hashing                                                             */
  /* ------------------------------------------------------------------ */

  // Canonical JSON: object keys in stable (sorted) order, recursively.
  function canonicalStringify(value) {
    if (value === null || typeof value !== 'object') {
      return JSON.stringify(value);
    }
    if (Array.isArray(value)) {
      var parts = [];
      var i;
      for (i = 0; i < value.length; i++) {
        parts.push(canonicalStringify(value[i]));
      }
      return '[' + parts.join(',') + ']';
    }
    var keys = Object.keys(value).sort();
    var out = [];
    var j;
    for (j = 0; j < keys.length; j++) {
      out.push(JSON.stringify(keys[j]) + ':' + canonicalStringify(value[keys[j]]));
    }
    return '{' + out.join(',') + '}';
  }

  // UTF-8 encode without relying on TextEncoder, so the hash is identical
  // in Node, in a real browser, and in any other JS host.
  function utf8Encode(str) {
    var bytes = [];
    var i, code;
    for (i = 0; i < str.length; i++) {
      code = str.charCodeAt(i);
      if (code < 0x80) {
        bytes.push(code);
      } else if (code < 0x800) {
        bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
      } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
        // Surrogate pair -> code point -> 4-byte sequence.
        var lo = str.charCodeAt(i + 1);
        if (lo >= 0xdc00 && lo <= 0xdfff) {
          var cp = 0x10000 + ((code - 0xd800) << 10) + (lo - 0xdc00);
          bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f),
            0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
          i++;
        } else {
          bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
        }
      } else {
        bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
      }
    }
    return bytes;
  }

  // FNV-1a 32-bit over the canonical JSON of the log, excluding the hash
  // field itself. Returns 8 lowercase hex chars.
  function hashLog(log) {
    var copy = {};
    var k;
    for (k in log) {
      if (Object.prototype.hasOwnProperty.call(log, k) && k !== 'hash') {
        copy[k] = log[k];
      }
    }
    var bytes = utf8Encode(canonicalStringify(copy));
    var h = 0x811c9dc5;
    var i;
    for (i = 0; i < bytes.length; i++) {
      h ^= bytes[i];
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  }

  /* ------------------------------------------------------------------ */
  /* Duel                                                                */
  /* ------------------------------------------------------------------ */

  // Call one bot for one order. Returns {bid, valid, status} where status
  // is 'valid' | 'pass' (returned null) | 'invalid' (integer bid failing
  // the validity rules) | 'error' (exception or non-integer return).
  // bid is the raw integer bid when one was submitted (even if invalid),
  // otherwise null.
  function callBot(bot, state, seed, leg, n) {
    var rng = mulberry32(deriveRngSeed(seed, bot.id, leg, n));
    var raw;
    try {
      raw = bot.bid(state, rng);
    } catch (e) {
      return { bid: null, valid: false, status: 'error' };
    }
    if (raw === null || raw === undefined) {
      return { bid: null, valid: false, status: 'pass' };
    }
    if (typeof raw !== 'number' || !Number.isInteger(raw)) {
      return { bid: null, valid: false, status: 'error' };
    }
    var cost = COST_PER_UNIT * state.size;
    if (raw <= cost || raw > state.ceiling || state.size > state.myCapacity) {
      return { bid: raw, valid: false, status: 'invalid' };
    }
    return { bid: raw, valid: true, status: 'valid' };
  }

  function reasonForLoser(res) {
    // Reason string when the other side won the order.
    if (res.status === 'pass') return 'passed';
    if (res.status === 'invalid') return 'bid invalid';
    return 'bot error — treated as pass';
  }

  // runDuel(botA, botB, seed) -> duel log.
  // totals.A / totals.B are the TOTAL scores of botA / botB (by identity,
  // summed over both legs). winner 'A' | 'B' | 'draw' refers to botA/botB.
  // In each OrderResult, A/B refer to the SEATS of that leg; capA/capB are
  // the seats' remaining capacity after the order; scoreA/scoreB are the
  // running duel totals of the bot sitting in that seat.
  function runDuel(botA, botB, seed) {
    var orders = generateOrders(seed);
    var totalsById = {};
    totalsById[botA.id] = 0;
    totalsById[botB.id] = 0;
    var legs = [];
    var leg, n;

    for (leg = 0; leg < 2; leg++) {
      var seatA = leg === 0 ? botA : botB;
      var seatB = leg === 0 ? botB : botA;
      var capA = START_CAPACITY;
      var capB = START_CAPACITY;
      var legOrders = [];

      for (n = 0; n < ORDERS_PER_LEG; n++) {
        var order = orders[n];
        var size = order.size;
        var ceiling = order.ceiling;
        var cost = COST_PER_UNIT * size;
        // ordersLeft counts the current order and all remaining ones.
        var ordersLeft = ORDERS_PER_LEG - n;

        var resA = callBot(seatA, {
          size: size,
          ceiling: ceiling,
          myCapacity: capA,
          ordersLeft: ordersLeft,
          orderIndex: n,
          leg: leg,
          seed: seed,
          myScore: totalsById[seatA.id]
        }, seed, leg, n);

        var resB = callBot(seatB, {
          size: size,
          ceiling: ceiling,
          myCapacity: capB,
          ordersLeft: ordersLeft,
          orderIndex: n,
          leg: leg,
          seed: seed,
          myScore: totalsById[seatB.id]
        }, seed, leg, n);

        var winner = null;
        var reason;
        if (resA.valid && resB.valid) {
          if (resA.bid < resB.bid) {
            winner = 'A';
            reason = 'A lower bid';
          } else if (resB.bid < resA.bid) {
            winner = 'B';
            reason = 'B lower bid';
          } else {
            winner = 'A';
            reason = 'tie — seat A priority';
          }
        } else if (resA.valid) {
          winner = 'A';
          reason = 'B ' + reasonForLoser(resB);
        } else if (resB.valid) {
          winner = 'B';
          reason = 'A ' + reasonForLoser(resA);
        } else {
          winner = null;
          if (resA.status === 'error' || resB.status === 'error') {
            reason = 'bot error — treated as pass';
          } else if (resA.status === 'pass' && resB.status === 'pass') {
            reason = 'both passed';
          } else if (resA.status === 'invalid' && resB.status === 'invalid') {
            reason = 'both bids invalid';
          } else if (resA.status === 'invalid') {
            reason = 'A bid invalid';
          } else {
            reason = 'B bid invalid';
          }
        }

        if (winner === 'A') {
          capA -= size;
          totalsById[seatA.id] += resA.bid - cost;
        } else if (winner === 'B') {
          capB -= size;
          totalsById[seatB.id] += resB.bid - cost;
        }

        legOrders.push({
          n: n,
          leg: leg,
          size: size,
          ceiling: ceiling,
          bidA: resA.bid,
          bidB: resB.bid,
          validA: resA.valid,
          validB: resB.valid,
          winner: winner,
          reason: reason,
          capA: capA,
          capB: capB,
          scoreA: totalsById[seatA.id],
          scoreB: totalsById[seatB.id]
        });
      }

      legs.push({ seatA: seatA.id, seatB: seatB.id, orders: legOrders });
    }

    var totals = { A: totalsById[botA.id], B: totalsById[botB.id] };
    var winnerOverall = totals.A > totals.B ? 'A'
      : totals.B > totals.A ? 'B' : 'draw';

    var log = {
      seed: seed,
      botA: botA.id,
      botB: botB.id,
      legs: legs,
      totals: totals,
      winner: winnerOverall
    };
    log.hash = hashLog(log);
    return log;
  }

  /* ------------------------------------------------------------------ */
  /* Round robin                                                         */
  /* ------------------------------------------------------------------ */

  // roundRobin(bots, seeds) -> rows sorted by points desc, then avgScore
  // desc, then name. Each pair plays both seat orders, one duel per seed
  // (default seeds [7, 42, 99]). Points: 3/win, 1/draw.
  function roundRobin(bots, seeds) {
    seeds = seeds || DEFAULT_SEEDS;
    var stats = {};
    var i, j, s;
    for (i = 0; i < bots.length; i++) {
      stats[bots[i].id] = {
        id: bots[i].id,
        name: bots[i].name,
        w: 0, d: 0, l: 0,
        points: 0,
        scoreSum: 0,
        played: 0
      };
    }

    function record(first, second, duel) {
      var a = stats[first.id];
      var b = stats[second.id];
      a.scoreSum += duel.totals.A;
      b.scoreSum += duel.totals.B;
      a.played += 1;
      b.played += 1;
      if (duel.winner === 'A') {
        a.w += 1; a.points += 3;
        b.l += 1;
      } else if (duel.winner === 'B') {
        b.w += 1; b.points += 3;
        a.l += 1;
      } else {
        a.d += 1; a.points += 1;
        b.d += 1; b.points += 1;
      }
    }

    for (i = 0; i < bots.length; i++) {
      for (j = i + 1; j < bots.length; j++) {
        for (s = 0; s < seeds.length; s++) {
          record(bots[i], bots[j], runDuel(bots[i], bots[j], seeds[s]));
          record(bots[j], bots[i], runDuel(bots[j], bots[i], seeds[s]));
        }
      }
    }

    var rows = [];
    for (i = 0; i < bots.length; i++) {
      var st = stats[bots[i].id];
      rows.push({
        id: st.id,
        name: st.name,
        w: st.w,
        d: st.d,
        l: st.l,
        points: st.points,
        avgScore: st.played > 0
          ? Math.round((st.scoreSum / st.played) * 100) / 100
          : 0,
        played: st.played
      });
    }
    rows.sort(function (x, y) {
      if (y.points !== x.points) return y.points - x.points;
      if (y.avgScore !== x.avgScore) return y.avgScore - x.avgScore;
      return x.name < y.name ? -1 : x.name > y.name ? 1 : 0;
    });
    return rows;
  }

  /* ------------------------------------------------------------------ */
  /* Version comparison                                                  */
  /* ------------------------------------------------------------------ */

  // Map a seat winner ('A' | 'B' | null) in a duel leg to the identity of
  // the winning bot relative to the version bot (the bot passed as botA to
  // runDuel): 'self' | 'opponent' | null. `selfIsSeatA` is true when the
  // version bot sits in seat A for this leg.
  // NOTE: both duels use the SAME labels ('self'/'opponent'), so a winner
  // comparison across the two duels is meaningful. (Labelling X's wins
  // 'X' and Y's wins 'Y' would make every self-win look "changed".)
  function winnerIdentity(order, selfIsSeatA) {
    if (order.winner === null) return null;
    var seatAWon = order.winner === 'A';
    var selfWon = seatAWon === selfIsSeatA;
    return selfWon ? 'self' : 'opponent';
  }

  // compareVersions(botX, botY, opponents, seeds) — run X and Y vs each
  // opponent on the same seeds. An order "changed" when its winner differs
  // between X's duel and Y's duel (same leg / same order index, compared by
  // bot identity: 'self' vs 'opponent' vs null).
  // Row `changed` = true when at least one order changed in that
  // (opponent, seed) pair. winnerX/winnerY are the duel outcomes from X's
  // / Y's point of view: 'self' | 'opponent' | 'draw' — same vocabulary in
  // both fields, so they can be compared directly. changedOrders entries
  // use the same vocabulary for winnerX/winnerY ('self' = the version bot
  // in that duel, 'opponent', or null for no winner).
  function compareVersions(botX, botY, opponents, seeds) {
    seeds = seeds || DEFAULT_SEEDS;
    var rows = [];
    var changedOrders = [];
    var o, s, leg, n;

    for (o = 0; o < opponents.length; o++) {
      var opponent = opponents[o];
      for (s = 0; s < seeds.length; s++) {
        var seed = seeds[s];
        var dx = runDuel(botX, opponent, seed);
        var dy = runDuel(botY, opponent, seed);
        var totalX = dx.totals.A;
        var totalY = dy.totals.A;
        var winnerX = dx.winner === 'A' ? 'self'
          : dx.winner === 'B' ? 'opponent' : 'draw';
        var winnerY = dy.winner === 'A' ? 'self'
          : dy.winner === 'B' ? 'opponent' : 'draw';
        var changed = false;

        for (leg = 0; leg < 2; leg++) {
          for (n = 0; n < ORDERS_PER_LEG; n++) {
            var ox = dx.legs[leg].orders[n];
            var oy = dy.legs[leg].orders[n];
            // In both duels the version bot (X or Y) is botA: seat A in
            // leg 0, seat B in leg 1.
            var bidX = leg === 0 ? ox.bidA : ox.bidB;
            var bidY = leg === 0 ? oy.bidA : oy.bidB;
            var wx = winnerIdentity(ox, leg === 0);
            var wy = winnerIdentity(oy, leg === 0);
            if (wx !== wy) {
              changed = true;
              changedOrders.push({
                opponent: opponent.id,
                seed: seed,
                leg: leg,
                n: n,
                size: ox.size,
                ceiling: ox.ceiling,
                bidX: bidX,
                bidY: bidY,
                winnerX: wx,
                winnerY: wy
              });
            }
          }
        }

        rows.push({
          opponent: opponent.id,
          seed: seed,
          totalX: totalX,
          totalY: totalY,
          winnerX: winnerX,
          winnerY: winnerY,
          changed: changed
        });
      }
    }

    return { rows: rows, changedOrders: changedOrders };
  }

  return {
    mulberry32: mulberry32,
    generateOrders: generateOrders,
    hashLog: hashLog,
    runDuel: runDuel,
    roundRobin: roundRobin,
    compareVersions: compareVersions
  };
});
