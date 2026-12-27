/* BotArena UI — app.js
 *
 * Single-page app for the BotArena duel arena.
 * Depends on game/engine.js (window.BotArena) and game/bots.js
 * (window.BOTARENA_BOTS). See SPEC.md for the exact engine contract.
 * Works from file:// with no server and no network requests.
 */
(function () {
  'use strict';

  var TABS = ['arena', 'replay', 'leaderboard', 'compare', 'dev'];
  var DEFAULT_SEEDS = [7, 42, 99];
  var PLAY_MS = 450;          // auto-advance interval for Arena playback
  var DUEL_MOMENTS = 60;      // 2 legs x 30 orders
  var REPLAY_DEFAULT_INDEX = 11; // 12th order-moment, shown on first Replay visit

  var state = {
    duel: null,            // last runDuel log (or imported log)
    arenaVisible: 0,       // rows revealed in the arena table
    playTimer: null,
    replayIndex: 0,        // 0..59 flattened order-moment
    replayLoaded: false,
    leaderboardRan: false,
    compareRan: false
  };

  function $(id) { return document.getElementById(id); }

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* ---------- engine / bots ---------- */

  function bots() { return window.BOTARENA_BOTS || []; }

  function botById(id) {
    var list = bots();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i];
    }
    return null;
  }

  function engineReady() {
    return !!(window.BotArena &&
              typeof window.BotArena.runDuel === 'function' &&
              bots().length);
  }

  function botLabel(b) { return b.name + ' v' + b.version; }

  function displayBot(id) {
    var b = botById(id);
    return b ? botLabel(b) : String(id);
  }

  function flattenDuel(log) {
    var rows = [];
    if (!log || !log.legs) return rows;
    log.legs.forEach(function (leg) {
      (leg.orders || []).forEach(function (o) { rows.push(o); });
    });
    return rows;
  }

  function fmtBid(bid) {
    return (bid === null || bid === undefined) ? '—' : String(bid);
  }

  function readSeed(inputEl, fallback) {
    var v = parseInt(inputEl.value, 10);
    return isNaN(v) ? fallback : v;
  }

  /* ---------- shared rendering helpers ---------- */

  function orderRowCells(o, globalIndex) {
    var cells = '';
    if (globalIndex !== null && globalIndex !== undefined) {
      cells += '<td>' + (globalIndex + 1) + '</td>';
    }
    cells += '<td>' + (o.leg + 1) + '</td>' +
      '<td>' + (o.n + 1) + '</td>' +
      '<td>' + o.size + '</td>' +
      '<td>' + o.ceiling + '</td>' +
      '<td>' + fmtBid(o.bidA) + '</td>' +
      '<td>' + fmtBid(o.bidB) + '</td>' +
      '<td class="winner-' + (o.winner || 'none') + '">' + (o.winner || '—') + '</td>' +
      '<td>' + o.capA + ' / ' + o.capB + '</td>' +
      '<td>' + o.scoreA + ' / ' + o.scoreB + '</td>';
    return cells;
  }

  function summaryHtml(log, visibleCount) {
    var nameA = escapeHtml(displayBot(log.botA)) + ' (A)';
    var nameB = escapeHtml(displayBot(log.botB)) + ' (B)';
    var rows = flattenDuel(log);
    var shown = clamp(visibleCount, 0, rows.length);
    var html = '';
    if (shown >= rows.length && rows.length) {
      var last = rows[rows.length - 1];
      var outcome = log.winner === 'draw'
        ? 'Draw'
        : (log.winner === 'A' ? 'A wins' : 'B wins');
      html += '<div class="duel-result"><span class="bot-a">' + nameA + '</span>' +
        ' <strong>' + log.totals.A + ' — ' + log.totals.B + '</strong> ' +
        '<span class="bot-b">' + nameB + '</span>' +
        ' <span class="winner-badge">' + outcome + '</span></div>';
    } else if (shown > 0) {
      var cur = rows[shown - 1];
      html += '<div class="duel-result"><span class="bot-a">' + nameA + '</span>' +
        ' <strong>' + cur.scoreA + ' — ' + cur.scoreB + '</strong> ' +
        '<span class="bot-b">' + nameB + '</span>' +
        ' <span class="winner-badge progress">in progress — ' + shown + ' of ' + rows.length + ' orders</span></div>';
    } else {
      html += '<div class="duel-result"><span class="bot-a">' + nameA + '</span> vs ' +
        '<span class="bot-b">' + nameB + '</span>' +
        ' <span class="winner-badge progress">ready — press Play or Step forward</span></div>';
    }
    return html;
  }

  function metaHtml(log) {
    return 'Seed <code>' + log.seed + '</code> &middot; Log hash <code>' +
      escapeHtml(log.hash || 'n/a') + '</code> &middot; ' +
      escapeHtml(displayBot(log.botA)) + ' vs ' + escapeHtml(displayBot(log.botB)) +
      ' &middot; 60 order-moments &middot; deterministic: same seed + same bots = identical log';
  }

  /* ---------- Arena ---------- */

  function runArenaDuel() {
    if (!engineReady()) { showEngineWarning(); renderArenaEmpty(); return; }
    var botA = botById($('arena-bot-a').value) || bots()[0];
    var botB = botById($('arena-bot-b').value) || bots()[1];
    var seed = readSeed($('arena-seed'), 42);
    stopPlay();
    state.duel = window.BotArena.runDuel(botA, botB, seed);
    state.arenaVisible = DUEL_MOMENTS;
    renderArena();
  }

  function renderArenaEmpty() {
    var tbody = $('arena-rows');
    if (tbody) tbody.innerHTML = '';
    var summary = $('arena-summary');
    if (summary) summary.innerHTML = '<p>No duel loaded — engine or bots are missing.</p>';
    var meta = $('arena-meta');
    if (meta) meta.textContent = '';
    var progress = $('arena-progress');
    if (progress) progress.textContent = '';
  }

  function renderArena() {
    var log = state.duel;
    if (!log) { renderArenaEmpty(); return; }
    var rows = flattenDuel(log);
    var shown = Math.min(state.arenaVisible, rows.length);
    var html = '';
    for (var i = 0; i < shown; i++) {
      html += '<tr>' + orderRowCells(rows[i], i) + '</tr>';
    }
    $('arena-rows').innerHTML = html;
    $('arena-summary').innerHTML = summaryHtml(log, shown);
    $('arena-meta').innerHTML = metaHtml(log);
    $('arena-progress').textContent = 'Showing ' + shown + ' of ' + rows.length + ' orders';
  }

  function stopPlay() {
    if (state.playTimer) {
      clearInterval(state.playTimer);
      state.playTimer = null;
    }
  }

  function startPlay() {
    if (!state.duel) return;
    if (state.arenaVisible >= DUEL_MOMENTS) state.arenaVisible = 0;
    stopPlay();
    state.playTimer = setInterval(function () {
      state.arenaVisible++;
      renderArena();
      if (state.arenaVisible >= DUEL_MOMENTS) stopPlay();
    }, PLAY_MS);
  }

  function stepArena(delta) {
    if (!state.duel) return;
    stopPlay();
    state.arenaVisible = clamp(state.arenaVisible + delta, 0, DUEL_MOMENTS);
    renderArena();
  }

  /* ---------- Replay ---------- */

  function loadReplayDuel(seed, idA, idB, startIndex) {
    if (!engineReady()) { showEngineWarning(); setReplayStatus('Engine or bots are missing — cannot load a duel.'); return; }
    var botA = botById(idA) || bots()[0];
    var botB = botById(idB) || bots()[1];
    state.duel = window.BotArena.runDuel(botA, botB, seed);
    state.replayIndex = clamp(startIndex || 0, 0, DUEL_MOMENTS - 1);
    state.replayLoaded = true;
    renderReplay();
  }

  function setReplayStatus(msg) {
    var el = $('replay-status');
    if (el) el.textContent = msg;
  }

  function bidText(side, bid, valid, cost, ceiling, size, capBefore) {
    var label = side === 'A' ? 'Bot A' : 'Bot B';
    if (bid === null || bid === undefined) {
      return label + ' passed (submitted no bid).';
    }
    if (!valid) {
      var why = '';
      if (typeof bid !== 'number' || Math.floor(bid) !== bid) {
        why = 'the bid was not an integer';
      } else if (bid <= cost) {
        why = 'the bid (' + bid + ') was not above the cost (' + cost + ')';
      } else if (bid > ceiling) {
        why = 'the bid (' + bid + ') was above the price ceiling (' + ceiling + ')';
      } else if (size > capBefore) {
        why = 'the order size (' + size + ') exceeds remaining capacity (' + capBefore + ')';
      } else {
        why = 'the bid failed a validity check';
      }
      return label + ' bid ' + bid + ' — INVALID: ' + why + '. An invalid bid is treated as a pass.';
    }
    return label + ' bid ' + bid + ' (valid: above cost ' + cost + ', within ceiling ' + ceiling + ').';
  }

  function explainOrder(o) {
    var cost = 3 * o.size;
    var capBeforeA = o.capA + (o.winner === 'A' ? o.size : 0);
    var capBeforeB = o.capB + (o.winner === 'B' ? o.size : 0);
    var lines = [];
    lines.push('Order ' + (o.n + 1) + ' of leg ' + (o.leg + 1) + ': size ' + o.size +
      ' capacity units, cost ' + cost + ' points (3 per unit), price ceiling ' + o.ceiling +
      '. Capacity before this order — A: ' + capBeforeA + ', B: ' + capBeforeB + '.');
    lines.push(bidText('A', o.bidA, o.validA, cost, o.ceiling, o.size, capBeforeA));
    lines.push(bidText('B', o.bidB, o.validB, cost, o.ceiling, o.size, capBeforeB));
    if (o.winner === 'A') {
      var whyA;
      if (o.bidB === null || o.bidB === undefined || !o.validB) {
        whyA = 'B submitted no valid bid, so A wins by default.';
      } else if (o.bidA === o.bidB) {
        whyA = 'Tie at ' + o.bidA + ' — seat A wins ties.';
      } else {
        whyA = 'A bid lower than B (' + o.bidA + ' vs ' + o.bidB + ').';
      }
      lines.push('A wins the order. ' + whyA +
        ' A earns ' + o.bidA + ' − ' + cost + ' = ' + (o.bidA - cost) +
        ' points and spends ' + o.size + ' capacity. B earns 0, spends 0.');
    } else if (o.winner === 'B') {
      var whyB;
      if (o.bidA === null || o.bidA === undefined || !o.validA) {
        whyB = 'A submitted no valid bid, so B wins by default.';
      } else {
        whyB = 'B bid lower than A (' + o.bidB + ' vs ' + o.bidA + ').';
      }
      lines.push('B wins the order. ' + whyB +
        ' B earns ' + o.bidB + ' − ' + cost + ' = ' + (o.bidB - cost) +
        ' points and spends ' + o.size + ' capacity. A earns 0, spends 0.');
    } else {
      lines.push('No winner: ' +
        ((o.bidA === null || o.bidA === undefined) && (o.bidB === null || o.bidB === undefined)
          ? 'both bots passed.'
          : 'no valid bid was submitted.') +
        ' Nobody earns or spends anything.');
    }
    lines.push('Engine note: "' + o.reason + '".');
    lines.push('Capacity after this order — A: ' + o.capA + ', B: ' + o.capB +
      '. Running score — A: ' + o.scoreA + ', B: ' + o.scoreB + '.');
    return lines;
  }

  function renderReplay() {
    var log = state.duel;
    if (!log) {
      setReplayStatus('No duel loaded yet.');
      return;
    }
    var rows = flattenDuel(log);
    if (!rows.length) {
      setReplayStatus('Loaded log has no orders.');
      return;
    }
    var idx = clamp(state.replayIndex, 0, rows.length - 1);
    state.replayIndex = idx;
    var o = rows[idx];

    var slider = $('replay-slider');
    slider.max = rows.length - 1;
    slider.value = idx;

    $('replay-position').textContent =
      'Leg ' + (o.leg + 1) + ' · Order ' + (o.n + 1) + ' of 30 — moment ' +
      (idx + 1) + ' of ' + rows.length;
    $('replay-detail').innerHTML = '<tr>' + orderRowCells(o, null) + '</tr>';
    $('replay-why').innerHTML = explainOrder(o).map(function (line) {
      return '<li>' + escapeHtml(line) + '</li>';
    }).join('');
    $('replay-meta').innerHTML = metaHtml(log);
    setReplayStatus('');
  }

  function stepReplay(delta) {
    if (!state.duel) return;
    state.replayIndex = clamp(state.replayIndex + delta, 0, DUEL_MOMENTS - 1);
    renderReplay();
  }

  /* ---------- Leaderboard ---------- */

  function runLeaderboard() {
    if (!engineReady()) {
      showEngineWarning();
      $('leaderboard-status').textContent = 'Engine or bots are missing — cannot run the round-robin.';
      return;
    }
    $('leaderboard-status').textContent = 'Running round-robin…';
    var rows = window.BotArena.roundRobin(bots(), DEFAULT_SEEDS);
    rows.sort(function (a, b) {
      return (b.points - a.points) || (b.avgScore - a.avgScore);
    });
    var html = '';
    rows.forEach(function (r, i) {
      var isLeader = i === 0;
      html += '<tr' + (isLeader ? ' class="leader"' : '') + '>' +
        '<td>' + (i + 1) + (isLeader ? ' <span class="leader-badge">LEADER</span>' : '') + '</td>' +
        '<td>' + escapeHtml(r.name) + '</td>' +
        '<td>' + r.w + '</td>' +
        '<td>' + r.d + '</td>' +
        '<td>' + r.l + '</td>' +
        '<td><strong>' + r.points + '</strong></td>' +
        '<td>' + Number(r.avgScore).toFixed(2) + '</td>' +
        '<td>' + r.played + '</td>' +
        '</tr>';
    });
    $('leaderboard-rows').innerHTML = html;
    $('leaderboard-status').textContent =
      'Round-robin complete: ' + rows.length + ' bots, seeds ' + DEFAULT_SEEDS.join(', ') + '.';
    state.leaderboardRan = true;
  }

  /* ---------- Version compare ---------- */

  // Per-order winners in compareVersions are 'self' (the version bot) /
  // 'opponent' / null. Legacy 'A'/'B' spellings are accepted too.
  function orderWinnerLabel(w, versionName) {
    if (w === 'A' || w === 'self') return versionName;
    if (w === 'B' || w === 'opponent') return 'Opp';
    return '—';
  }

  // Per-duel winners in compareVersions are 'self' | 'opponent' | 'draw'
  // (from the version bot's point of view). Legacy 'A'/'B'/'X'/'Y'
  // spellings are accepted too.
  function duelWinnerLabel(winner, versionName, opponentName) {
    if (winner === 'A' || winner === 'X' || winner === 'Y' || winner === 'self') return versionName;
    if (winner === 'B' || winner === 'opponent') return opponentName;
    if (winner === 'draw') return 'Draw';
    return String(winner);
  }

  function runCompare() {
    if (!engineReady()) {
      showEngineWarning();
      $('compare-status').textContent = 'Engine or bots are missing — cannot run the comparison.';
      return;
    }
    var botX = botById($('compare-x').value);
    var botY = botById($('compare-y').value);
    if (!botX || !botY) {
      $('compare-status').textContent = 'Pick two bot versions to compare.';
      return;
    }
    var opponentIds = ['sprint', 'marge', 'zufall'];
    var opponents = opponentIds.map(botById).filter(function (b) { return !!b; });
    if (!opponents.length) {
      $('compare-status').textContent = 'No opponents found (need Sprint, Marge or Zufall-fix).';
      return;
    }
    $('compare-status').textContent = 'Running comparison…';
    var result = window.BotArena.compareVersions(botX, botY, opponents, DEFAULT_SEEDS);

    var nameX = botLabel(botX);
    var nameY = botLabel(botY);
    var changed = result.changedOrders || [];

    // Engine rows carry `changed` as a boolean (any order changed in that
    // opponent+seed pair). Count real changed orders per pair so the tables
    // show order counts, not true/false.
    var changedCount = {};
    changed.forEach(function (c) {
      var key = c.opponent + '|' + c.seed;
      changedCount[key] = (changedCount[key] || 0) + 1;
    });

    // Aggregate per opponent: per seed, X "wins" the seed when its total
    // score beats Y's total on the same opponent and seed.
    var agg = {};
    (result.rows || []).forEach(function (r) {
      var key = r.opponent;
      if (!agg[key]) {
        agg[key] = { opponent: key, duels: 0, xWins: 0, yWins: 0, draws: 0, changed: 0 };
      }
      var a = agg[key];
      a.duels++;
      if (r.totalX > r.totalY) a.xWins++;
      else if (r.totalY > r.totalX) a.yWins++;
      else a.draws++;
      a.changed += changedCount[key + '|' + r.seed] || 0;
    });

    var summaryHtml = '';
    Object.keys(agg).forEach(function (k) {
      var a = agg[k];
      summaryHtml += '<tr>' +
        '<td>' + escapeHtml(displayBot(a.opponent)) + '</td>' +
        '<td>' + a.duels + '</td>' +
        '<td>' + a.xWins + '</td>' +
        '<td>' + a.yWins + '</td>' +
        '<td>' + a.draws + '</td>' +
        '<td>' + a.changed + '</td>' +
        '</tr>';
    });
    $('compare-summary').innerHTML = summaryHtml;

    var detailHtml = '';
    (result.rows || []).forEach(function (r) {
      detailHtml += '<tr>' +
        '<td>' + escapeHtml(displayBot(r.opponent)) + '</td>' +
        '<td>' + r.seed + '</td>' +
        '<td>' + r.totalX + '</td>' +
        '<td>' + r.totalY + '</td>' +
        '<td>' + escapeHtml(duelWinnerLabel(r.winnerX, 'X', displayBot(r.opponent))) + '</td>' +
        '<td>' + escapeHtml(duelWinnerLabel(r.winnerY, 'Y', displayBot(r.opponent))) + '</td>' +
        '<td>' + (changedCount[r.opponent + '|' + r.seed] || 0) + '</td>' +
        '</tr>';
    });
    $('compare-detail').innerHTML = detailHtml;

    var changedHtml = '';
    changed.forEach(function (c) {
      changedHtml += '<tr>' +
        '<td>' + escapeHtml(displayBot(c.opponent)) + '</td>' +
        '<td>' + c.seed + '</td>' +
        '<td>' + (c.leg + 1) + '</td>' +
        '<td>' + (c.n + 1) + '</td>' +
        '<td>' + c.size + '</td>' +
        '<td>' + c.ceiling + '</td>' +
        '<td>' + fmtBid(c.bidX) + '</td>' +
        '<td>' + fmtBid(c.bidY) + '</td>' +
        '<td>' + escapeHtml(orderWinnerLabel(c.winnerX, 'X')) + '</td>' +
        '<td>' + escapeHtml(orderWinnerLabel(c.winnerY, 'Y')) + '</td>' +
        '</tr>';
    });
    $('compare-changed').innerHTML = changedHtml ||
      '<tr><td colspan="10">No orders changed — X and Y played identically on these seeds.</td></tr>';

    $('compare-status').textContent =
      'Compared ' + escapeHtml(nameX) + ' (X) vs ' + escapeHtml(nameY) +
      ' (Y) against ' + opponents.length + ' opponents on seeds ' + DEFAULT_SEEDS.join(', ') +
      ' — ' + changed.length + ' changed order' + (changed.length === 1 ? '' : 's') + '.';
    state.compareRan = true;
  }

  /* ---------- Developer: export / import ---------- */

  function setDevStatus(msg) {
    var el = $('dev-status');
    if (el) el.textContent = msg;
  }

  function exportDuelLog() {
    if (!state.duel) {
      setDevStatus('No duel loaded yet — run a duel in the Arena first.');
      return;
    }
    var json = JSON.stringify(state.duel, null, 2);
    var blob = new Blob([json], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'botarena-duel-seed-' + state.duel.seed + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    setDevStatus('Exported duel log (seed ' + state.duel.seed +
      ', hash ' + (state.duel.hash || 'n/a') + ').');
  }

  function importDuelLogText(text) {
    var parsed;
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      setDevStatus('Import failed: not valid JSON (' + e.message + ').');
      return;
    }
    if (!parsed || !Array.isArray(parsed.legs) || parsed.legs.length !== 2 ||
        !parsed.legs[0] || !Array.isArray(parsed.legs[0].orders) ||
        parsed.legs[0].orders.length !== 30 ||
        !parsed.legs[1] || !Array.isArray(parsed.legs[1].orders) ||
        parsed.legs[1].orders.length !== 30 ||
        !parsed.totals) {
      setDevStatus('Import failed: JSON is not a BotArena duel log (needs 2 legs x 30 orders + totals).');
      return;
    }
    if (!parsed.hash && window.BotArena && typeof window.BotArena.hashLog === 'function') {
      try { parsed.hash = window.BotArena.hashLog(parsed); } catch (e) { /* keep hash missing */ }
    }
    state.duel = parsed;
    state.replayIndex = 0;
    state.replayLoaded = true;
    if (botById(parsed.botA)) $('replay-bot-a').value = parsed.botA;
    if (botById(parsed.botB)) $('replay-bot-b').value = parsed.botB;
    if (typeof parsed.seed === 'number') $('replay-seed').value = parsed.seed;
    setDevStatus('Imported duel log: seed ' + parsed.seed + ', ' +
      displayBot(parsed.botA) + ' vs ' + displayBot(parsed.botB) +
      ', hash ' + (parsed.hash || 'n/a') + '. Opened in Replay.');
    location.hash = '#replay';
    renderReplay();
  }

  function importDuelLogFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () { importDuelLogText(String(reader.result)); };
    reader.onerror = function () { setDevStatus('Import failed: could not read the file.'); };
    reader.readAsText(file);
  }

  /* ---------- routing ---------- */

  function currentTab() {
    var h = (location.hash || '').replace('#', '');
    return TABS.indexOf(h) >= 0 ? h : 'arena';
  }

  function route() {
    var tab = currentTab();
    TABS.forEach(function (t) {
      var view = $('view-' + t);
      if (view) view.hidden = (t !== tab);
      var link = document.querySelector('[data-tab="' + t + '"]');
      if (link) link.classList.toggle('active', t === tab);
    });
    if (tab === 'replay' && !state.replayLoaded) {
      // Auto-load the default duel stepped to order 12, so a screenshot is one click away.
      loadReplayDuel(42, 'sprint', 'marge', REPLAY_DEFAULT_INDEX);
    }
    if (tab === 'leaderboard' && !state.leaderboardRan) runLeaderboard();
    if (tab === 'compare' && !state.compareRan) runCompare();
  }

  /* ---------- init ---------- */

  function fillSelect(selectEl, defaultId) {
    var html = '';
    bots().forEach(function (b) {
      html += '<option value="' + escapeHtml(b.id) + '">' +
        escapeHtml(botLabel(b)) + '</option>';
    });
    selectEl.innerHTML = html;
    if (defaultId && botById(defaultId)) selectEl.value = defaultId;
  }

  function showEngineWarning() {
    var el = $('engine-warning');
    if (el) el.hidden = false;
  }

  function init() {
    fillSelect($('arena-bot-a'), 'sprint');
    fillSelect($('arena-bot-b'), 'marge');
    fillSelect($('replay-bot-a'), 'sprint');
    fillSelect($('replay-bot-b'), 'marge');
    fillSelect($('compare-x'), 'taktik');
    fillSelect($('compare-y'), 'taktik2');

    var warning = $('engine-warning');
    if (warning) warning.hidden = engineReady();

    $('arena-run').addEventListener('click', runArenaDuel);
    $('arena-play').addEventListener('click', startPlay);
    $('arena-pause').addEventListener('click', stopPlay);
    $('arena-step-fwd').addEventListener('click', function () { stepArena(1); });
    $('arena-step-back').addEventListener('click', function () { stepArena(-1); });
    $('arena-restart').addEventListener('click', function () {
      stopPlay();
      state.arenaVisible = 0;
      renderArena();
    });

    $('replay-load').addEventListener('click', function () {
      loadReplayDuel(
        readSeed($('replay-seed'), 42),
        $('replay-bot-a').value,
        $('replay-bot-b').value,
        0
      );
    });
    $('replay-prev').addEventListener('click', function () { stepReplay(-1); });
    $('replay-next').addEventListener('click', function () { stepReplay(1); });
    $('replay-slider').addEventListener('input', function () {
      state.replayIndex = parseInt($('replay-slider').value, 10) || 0;
      renderReplay();
    });

    $('leaderboard-run').addEventListener('click', runLeaderboard);
    $('compare-run').addEventListener('click', runCompare);

    $('dev-export').addEventListener('click', exportDuelLog);
    $('dev-import-file').addEventListener('change', function () {
      var file = $('dev-import-file').files && $('dev-import-file').files[0];
      importDuelLogFile(file);
    });
    $('dev-import-paste').addEventListener('click', function () {
      importDuelLogText($('dev-import-text').value);
    });

    // Auto-run the default duel on load, so a screenshot is one click away.
    runArenaDuel();

    window.addEventListener('hashchange', route);
    route();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
