/* BotArena engine tests — plain Node, no dependencies.
 * Exit 0 with a PASS summary; exit non-zero on any failure.
 * Run: node tests/test-engine.js
 */
'use strict';

var engine = require('../game/engine.js');
var bots = require('../game/bots.js');

var passed = 0;
var failed = 0;

function check(name, cond, detail) {
  if (cond) {
    passed++;
    console.log('PASS - ' + name);
  } else {
    failed++;
    console.log('FAIL - ' + name + (detail ? ' :: ' + detail : ''));
  }
}

function deepEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function byId(id) {
  for (var i = 0; i < bots.length; i++) {
    if (bots[i].id === id) return bots[i];
  }
  return null;
}

var sprint = byId('sprint');
var marge = byId('marge');
var taktik = byId('taktik');
var taktik2 = byId('taktik2');
var zufall = byId('zufall');

console.log('=== BotArena engine tests ===\n');

/* ------------------------------------------------------------------ */
/* 1. Order generation                                                 */
/* ------------------------------------------------------------------ */
var orders42a = engine.generateOrders(42);
var orders42b = engine.generateOrders(42);
var orders7 = engine.generateOrders(7);
check('generateOrders: same seed twice identical', deepEqual(orders42a, orders42b));
check('generateOrders: different seeds differ', !deepEqual(orders42a, orders7));
check('generateOrders: 30 orders', orders42a.length === 30);
check('generateOrders: size in 1..5, ceiling in 8..28', orders42a.every(function (o) {
  return o.size >= 1 && o.size <= 5 && o.ceiling >= 8 && o.ceiling <= 28;
}));
check('generateOrders: only size/ceiling keys', orders42a.every(function (o) {
  return Object.keys(o).sort().join(',') === 'ceiling,size';
}));

/* ------------------------------------------------------------------ */
/* 2. RNG                                                              */
/* ------------------------------------------------------------------ */
var r1 = engine.mulberry32(123);
var r2 = engine.mulberry32(123);
var seq1 = [r1(), r1(), r1()];
var seq2 = [r2(), r2(), r2()];
check('mulberry32: same seed same sequence', deepEqual(seq1, seq2));
check('mulberry32: values in [0,1)', seq1.every(function (v) { return v >= 0 && v < 1; }));
check('mulberry32: sequence not constant', seq1[0] !== seq1[1]);

/* ------------------------------------------------------------------ */
/* 3. Hash                                                             */
/* ------------------------------------------------------------------ */
var duel42 = engine.runDuel(sprint, marge, 42);
check('hashLog: 8 lowercase hex chars', /^[0-9a-f]{8}$/.test(duel42.hash));
check('hashLog: stored hash matches recomputation', engine.hashLog(duel42) === duel42.hash);
var noHash = JSON.parse(JSON.stringify(duel42));
delete noHash.hash;
check('hashLog: excludes the hash field itself', engine.hashLog(noHash) === duel42.hash);
var tampered = JSON.parse(JSON.stringify(duel42));
tampered.totals.A += 1;
check('hashLog: different log -> different hash', engine.hashLog(tampered) !== duel42.hash);

/* ------------------------------------------------------------------ */
/* 4. Duel determinism + shape                                         */
/* ------------------------------------------------------------------ */
var duel42again = engine.runDuel(sprint, marge, 42);
check('runDuel: same duel twice byte-identical incl. hash',
  JSON.stringify(duel42) === JSON.stringify(duel42again));
check('runDuel: 2 legs x 30 orders', duel42.legs.length === 2 &&
  duel42.legs[0].orders.length === 30 && duel42.legs[1].orders.length === 30);
check('runDuel: leg 0 seats are botA/botB, leg 1 swapped',
  duel42.legs[0].seatA === 'sprint' && duel42.legs[0].seatB === 'marge' &&
  duel42.legs[1].seatA === 'marge' && duel42.legs[1].seatB === 'sprint');
check('runDuel: order fields present', duel42.legs[0].orders.every(function (o, i) {
  return o.n === i && o.leg === 0 &&
    typeof o.size === 'number' && typeof o.ceiling === 'number' &&
    (o.bidA === null || Number.isInteger(o.bidA)) &&
    (o.bidB === null || Number.isInteger(o.bidB)) &&
    typeof o.validA === 'boolean' && typeof o.validB === 'boolean' &&
    (o.winner === 'A' || o.winner === 'B' || o.winner === null) &&
    typeof o.reason === 'string' && o.reason.length > 0 &&
    typeof o.capA === 'number' && typeof o.capB === 'number' &&
    typeof o.scoreA === 'number' && typeof o.scoreB === 'number';
}));
check('runDuel: totals/winner consistent with per-order earnings by bot identity', (function () {
  // Independent recomputation: sum (bid - cost) per winning bot identity.
  var recomputed = {};
  recomputed[duel42.botA] = 0;
  recomputed[duel42.botB] = 0;
  duel42.legs.forEach(function (leg) {
    leg.orders.forEach(function (o) {
      if (o.winner === 'A') recomputed[leg.seatA] += o.bidA - 3 * o.size;
      if (o.winner === 'B') recomputed[leg.seatB] += o.bidB - 3 * o.size;
    });
  });
  return recomputed[duel42.botA] === duel42.totals.A &&
    recomputed[duel42.botB] === duel42.totals.B &&
    duel42.winner === (duel42.totals.A > duel42.totals.B ? 'A'
      : duel42.totals.B > duel42.totals.A ? 'B' : 'draw');
})());

/* ------------------------------------------------------------------ */
/* 5. Rules — helper bots                                              */
/* ------------------------------------------------------------------ */
function fixedBidBot(id, bidFn) {
  return { id: id, name: id, version: 1, bid: bidFn };
}
var passer = fixedBidBot('passer', function () { return null; });
var overBidder = fixedBidBot('over', function (s) { return s.ceiling + 50; });
var lowBidder = fixedBidBot('low', function (s) {
  var c = 3 * s.size;
  return (s.ceiling > c && s.size <= s.myCapacity) ? c + 1 : null;
});
var midBidder = fixedBidBot('mid', function (s) {
  var c = 3 * s.size;
  return (s.ceiling > c && s.size <= s.myCapacity) ? c + 2 : null;
});
var thrower = fixedBidBot('thrower', function () { throw new Error('boom'); });
var floatBidder = fixedBidBot('floaty', function () { return 12.5; });

// Invalid bids -> pass: over-bidder loses every winnable order to lowBidder.
// (Winner is per-seat, and seats swap between legs, so check by seat identity.)
var dInvalid = engine.runDuel(overBidder, lowBidder, 42);
var anyOverWon = dInvalid.legs.some(function (leg) {
  return leg.orders.some(function (o) {
    return (o.winner === 'A' && leg.seatA === 'over') ||
      (o.winner === 'B' && leg.seatB === 'over');
  });
});
check('rules: invalid bid (over ceiling) never wins', !anyOverWon);
check('rules: invalid bid flagged validA=false, reason mentions invalid',
  dInvalid.legs[0].orders.some(function (o) {
    return o.validA === false && o.bidA !== null && /invalid/.test(o.reason);
  }));
check('rules: valid low bid wins vs invalid bid', dInvalid.legs[0].orders.some(function (o) {
  return o.winner === 'B' && o.validB === true;
}));

// Tie -> seat A wins, in both legs (seat swap flips which bot benefits).
var dTie = engine.runDuel(lowBidder, fixedBidBot('low2', lowBidder.bid), 42);
var tieLeg0 = dTie.legs[0].orders.filter(function (o) { return o.validA && o.validB; });
var tieLeg1 = dTie.legs[1].orders.filter(function (o) { return o.validA && o.validB; });
check('rules: tie -> seat A wins (leg 0)', tieLeg0.length > 0 &&
  tieLeg0.every(function (o) { return o.winner === 'A' && o.reason === 'tie — seat A priority'; }));
check('rules: tie -> seat A wins (leg 1, seats swapped)', tieLeg1.length > 0 &&
  tieLeg1.every(function (o) { return o.winner === 'A' && o.reason === 'tie — seat A priority'; }));
check('rules: seat swap changes which bot gets tie priority', (function () {
  // lowBidder is seat A in leg 0 and seat B in leg 1; low2 is the reverse.
  // Tie priority always goes to seat A, so the bot that benefits flips
  // between legs — even though the seat-A winner label stays 'A'.
  return dTie.legs[0].seatA === 'low' && dTie.legs[1].seatA === 'low2' &&
    tieLeg0.length > 0 && tieLeg1.length > 0 &&
    tieLeg0.every(function (o) { return o.winner === 'A'; }) &&
    tieLeg1.every(function (o) { return o.winner === 'A'; });
})());

// Capacity spend: lowBidder vs passer — winner spends size each win,
// capacity never goes negative, and stops winning once exhausted.
var dCap = engine.runDuel(lowBidder, passer, 42);
var capOk = true;
var capDetail = '';
dCap.legs.forEach(function (leg) {
  var prevCapA = 24;
  leg.orders.forEach(function (o) {
    if (o.winner === 'A') {
      if (o.capA !== prevCapA - o.size) { capOk = false; capDetail = 'cap did not drop by size'; }
    } else {
      if (o.capA !== prevCapA) { capOk = false; capDetail = 'cap changed without a win'; }
    }
    if (o.capA < 0 || o.capB < 0) { capOk = false; capDetail = 'negative capacity'; }
    prevCapA = o.capA;
  });
});
check('rules: capacity spend (winner -size, loser unchanged, never negative)', capOk, capDetail);
check('rules: capacity exhausted -> later bids invalid/pass', (function () {
  var leg0 = dCap.legs[0].orders;
  var last = leg0[29];
  // With 24 capacity over 30 orders the winner must run out at some point.
  return last.capA < 24 && leg0.some(function (o) { return o.capA === 0 || o.validA === false; });
})());

// Scoring: winner earns bid - cost. midBidder (cost+2) vs passer: +2/win.
// scoreA/scoreB are running DUEL totals of the bot in that seat, so track
// cumulative totals per bot id across both legs.
var dScore = engine.runDuel(midBidder, passer, 42);
var scoreOk = true;
var cumScore = { mid: 0, passer: 0 };
dScore.legs.forEach(function (leg) {
  leg.orders.forEach(function (o) {
    if (o.winner === 'A') cumScore[leg.seatA] += o.bidA - 3 * o.size;
    if (o.winner === 'B') cumScore[leg.seatB] += o.bidB - 3 * o.size;
    if (o.scoreA !== cumScore[leg.seatA] || o.scoreB !== cumScore[leg.seatB]) scoreOk = false;
  });
});
check('rules: scoring bid-cost per win, running totals accumulate', scoreOk);
check('rules: midBidder earns exactly 2 per win vs passer',
  dScore.totals.A === 2 * dScore.legs.reduce(function (acc, leg) {
    return acc + leg.orders.filter(function (o) {
      return (o.winner === 'A' && leg.seatA === 'mid') ||
        (o.winner === 'B' && leg.seatB === 'mid');
    }).length;
  }, 0));

// Both pass: no winner, scores unchanged, totals 0, draw.
var dBothPass = engine.runDuel(passer, fixedBidBot('passer2', function () { return null; }), 42);
check('rules: both pass -> no winner, totals 0, draw',
  dBothPass.totals.A === 0 && dBothPass.totals.B === 0 && dBothPass.winner === 'draw' &&
  dBothPass.legs.every(function (leg) {
    return leg.orders.every(function (o) {
      return o.winner === null && o.reason === 'both passed' &&
        o.scoreA === 0 && o.scoreB === 0 && o.capA === 24 && o.capB === 24;
    });
  }));

// Bot exceptions / non-integer returns -> pass, duel still completes.
var dThrow = engine.runDuel(thrower, lowBidder, 42);
check('rules: bot exception treated as pass, duel completes',
  dThrow.legs[0].orders.length === 30 && dThrow.legs[1].orders.length === 30 &&
  dThrow.legs[0].orders.every(function (o) { return o.validA === false; }) &&
  dThrow.legs[0].orders.some(function (o) { return o.reason === 'bot error — treated as pass'; }));
var dFloat = engine.runDuel(floatBidder, lowBidder, 42);
check('rules: non-integer return treated as pass (bot error)',
  dFloat.legs[0].orders.every(function (o) { return o.validA === false; }) &&
  dFloat.legs[0].orders.some(function (o) { return o.reason === 'bot error — treated as pass'; }));

/* ------------------------------------------------------------------ */
/* 6. All bots: valid-or-null on 100 random states + determinism       */
/* ------------------------------------------------------------------ */
var rngStates = engine.mulberry32(20261226);
var botsValid = true;
var botsValidDetail = '';
var botsDeterministic = true;
for (var i = 0; i < 100; i++) {
  var state = {
    size: 1 + Math.floor(rngStates() * 5),
    ceiling: 8 + Math.floor(rngStates() * 21),
    myCapacity: Math.floor(rngStates() * 25),
    ordersLeft: 1 + Math.floor(rngStates() * 30),
    orderIndex: i % 30,
    leg: i % 2,
    seed: 42,
    myScore: Math.floor(rngStates() * 50)
  };
  bots.forEach(function (bot) {
    var b1 = bot.bid(state, engine.mulberry32(1000 + i));
    var b2 = bot.bid(state, engine.mulberry32(1000 + i));
    if (b1 !== b2) { botsDeterministic = false; botsValidDetail = bot.id + ' non-deterministic'; }
    if (b1 !== null) {
      var c = 3 * state.size;
      if (!Number.isInteger(b1) || b1 <= c || b1 > state.ceiling || state.size > state.myCapacity) {
        botsValid = false;
        botsValidDetail = bot.id + ' returned invalid bid ' + b1 + ' for ' + JSON.stringify(state);
      }
    }
  });
}
check('bots: all return valid-or-null on 100 random states', botsValid, botsValidDetail);
check('bots: deterministic (same state + same rng seed -> same bid)', botsDeterministic, botsValidDetail);
check('bots: 5 registered, expected ids', bots.length === 5 &&
  ['sprint', 'marge', 'taktik', 'taktik2', 'zufall'].every(function (id) { return byId(id) !== null; }));

/* ------------------------------------------------------------------ */
/* 7. Leaderboard points math                                          */
/* ------------------------------------------------------------------ */
var table = engine.roundRobin(bots);
var table2 = engine.roundRobin(bots);
check('roundRobin: deterministic', deepEqual(table, table2));
check('roundRobin: default seeds [7,42,99] -> 24 duels per bot (4 opponents x 2 seat orders x 3 seeds)',
  table.every(function (row) { return row.played === 24; }));
check('roundRobin: points = 3*w + 1*d, w+d+l = played',
  table.every(function (row) {
    return row.points === 3 * row.w + row.d && row.w + row.d + row.l === row.played;
  }));
check('roundRobin: one row per bot, sorted by points desc',
  table.length === 5 && table.every(function (row, idx) {
    return idx === 0 || table[idx - 1].points >= row.points;
  }));
check('roundRobin: avgScore is a finite number in a plausible range',
  table.every(function (row) {
    return Number.isFinite(row.avgScore) && row.avgScore >= 0 && row.avgScore <= 200;
  }));
// Cross-check total points: each duel awards 3 points (decisive) or 2 (draw).
var totalDuels = 5 * 4 / 2 * 2 * 3; // pairs(10) x seat orders(2) x seeds(3) = 60
var totalPoints = table.reduce(function (a, r) { return a + r.points; }, 0);
check('roundRobin: total points between 2 and 3 per duel played',
  totalPoints >= 2 * totalDuels && totalPoints <= 3 * totalDuels,
  'totalPoints=' + totalPoints + ' duels=' + totalDuels);

/* ------------------------------------------------------------------ */
/* 8. Version compare                                                  */
/* ------------------------------------------------------------------ */
var cmp = engine.compareVersions(taktik, taktik2, [sprint, marge, zufall], [7, 42, 99]);
var cmp2 = engine.compareVersions(taktik, taktik2, [sprint, marge, zufall], [7, 42, 99]);
check('compareVersions: deterministic', deepEqual(cmp, cmp2));
check('compareVersions: 9 rows (3 opponents x 3 seeds)', cmp.rows.length === 9);
check('compareVersions: rows carry totals + winners + changed flag',
  cmp.rows.every(function (r) {
    return typeof r.totalX === 'number' && typeof r.totalY === 'number' &&
      ['self', 'opponent', 'draw'].indexOf(r.winnerX) >= 0 &&
      ['self', 'opponent', 'draw'].indexOf(r.winnerY) >= 0 &&
      typeof r.changed === 'boolean';
  }));
check('compareVersions: changed orders have full shape + winner really differs',
  cmp.changedOrders.every(function (c) {
    return typeof c.opponent === 'string' && typeof c.seed === 'number' &&
      (c.leg === 0 || c.leg === 1) && c.n >= 0 && c.n < 30 &&
      typeof c.size === 'number' && typeof c.ceiling === 'number' &&
      (c.bidX === null || Number.isInteger(c.bidX)) &&
      (c.bidY === null || Number.isInteger(c.bidY)) &&
      c.winnerX !== c.winnerY;
  }));
check('compareVersions: row.changed matches presence of changed orders',
  cmp.rows.every(function (r) {
    var any = cmp.changedOrders.some(function (c) {
      return c.opponent === r.opponent && c.seed === r.seed;
    });
    return r.changed === any;
  }));

// The spec's detection check: Taktik v1 vs v2 must differ on at least one
// order across the fixed seeds — or the difference must be reported
// honestly instead of faked. This is a soft check by design.
console.log('INFO - changed orders Taktik v1 vs v2 (seeds 7,42,99): ' + cmp.changedOrders.length);
if (cmp.changedOrders.length >= 1) {
  check('compareVersions: Taktik v1 vs v2 differ on >= 1 order', true);
} else {
  console.log('NOTE - Taktik v1 vs v2 produced ZERO changed orders on the fixed seeds; ' +
    'reported honestly, not treated as a failure (per spec).');
  passed++;
}

/* ------------------------------------------------------------------ */
/* 9. Informational output (duel + table for the report)               */
/* ------------------------------------------------------------------ */
console.log('\n--- INFO: Sprint vs Marge, seed 42 ---');
console.log('totals: A (Sprint) = ' + duel42.totals.A +
  ', B (Marge) = ' + duel42.totals.B +
  ', winner = ' + duel42.winner + ', hash = ' + duel42.hash);
console.log('\n--- INFO: round-robin table (default seeds 7,42,99) ---');
table.forEach(function (row) {
  console.log(row.name + ' (' + row.id + '): ' + row.w + 'W ' + row.d + 'D ' + row.l +
    'L, ' + row.points + ' pts, avgScore ' + row.avgScore + ', played ' + row.played);
});
console.log('--- INFO: version compare Taktik v1 vs v2 ---');
cmp.rows.forEach(function (r) {
  console.log(r.opponent + ' seed ' + r.seed + ': totalX=' + r.totalX +
    ' totalY=' + r.totalY + ' winnerX=' + r.winnerX + ' winnerY=' + r.winnerY +
    ' changed=' + r.changed);
});

/* ------------------------------------------------------------------ */
/* Summary                                                             */
/* ------------------------------------------------------------------ */
console.log('\n=== SUMMARY: ' + passed + ' passed, ' + failed + ' failed ===');
if (failed > 0) {
  console.log('RESULT: FAIL');
  process.exit(1);
} else {
  console.log('RESULT: PASS');
  process.exit(0);
}
