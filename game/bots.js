/* BotArena bots — deterministic, no Date, no Math.random, no shared
 * mutable state. Each bot: {id, name, version, desc, bid(state, rng)}.
 * bid returns an integer bid or null (pass).
 *
 * state: {size, ceiling, myCapacity, ordersLeft, orderIndex, leg, seed,
 *   myScore}
 *   - size: order size in capacity units (1-5)
 *   - ceiling: price ceiling in points (8-28)
 *   - myCapacity: this bot's remaining capacity this leg
 *   - ordersLeft: orders remaining in this leg, including the current one
 *   - rng: per-(seed, bot, leg, order) mulberry32, for seeded-random bots
 *
 * Validity (enforced by the engine): integer, > cost (3*size), <= ceiling,
 * and size <= myCapacity. Every bot below only ever returns a valid bid
 * or null.
 */
(function () {
  'use strict';

  var COST_PER_UNIT = 3;

  function cost(size) {
    return COST_PER_UNIT * size;
  }

  // True when no valid bid exists for this state at all.
  function cannotBid(state) {
    return state.size > state.myCapacity || state.ceiling <= cost(state.size);
  }

  var bots = [
    {
      id: 'sprint',
      name: 'Sprint',
      version: 1,
      desc: 'Bids low to win volume: always cost+1 when a valid bid exists.',
      bid: function (state, rng) {
        if (cannotBid(state)) return null;
        return cost(state.size) + 1;
      }
    },
    {
      id: 'marge',
      name: 'Marge',
      version: 1,
      desc: 'Bids for margin: cost + half the headroom to the ceiling.',
      bid: function (state, rng) {
        if (cannotBid(state)) return null;
        return cost(state.size) + Math.ceil((state.ceiling - cost(state.size)) / 2);
      }
    },
    {
      id: 'taktik',
      name: 'Taktik',
      version: 1,
      desc: 'Adaptive: scarce capacity (myCapacity < ordersLeft*2) bids cost+1, else cost + 60% of headroom.',
      bid: function (state, rng) {
        if (cannotBid(state)) return null;
        var headroom = state.ceiling - cost(state.size);
        if (state.myCapacity < state.ordersLeft * 2) {
          return cost(state.size) + 1;
        }
        return cost(state.size) + Math.ceil(0.6 * headroom);
      }
    },
    {
      id: 'taktik2',
      name: 'Taktik',
      version: 2,
      desc: 'Adaptive v2: scarce capacity (myCapacity < ordersLeft*3) bids cost+2 (capped at the ceiling), else cost + 40% of headroom.',
      bid: function (state, rng) {
        if (cannotBid(state)) return null;
        var headroom = state.ceiling - cost(state.size);
        if (state.myCapacity < state.ordersLeft * 3) {
          // cost+2 when it fits under the ceiling; otherwise cost+1, which
          // is always valid here (cannotBid guarantees ceiling > cost).
          return Math.min(cost(state.size) + 2, state.ceiling);
        }
        return cost(state.size) + Math.ceil(0.4 * headroom);
      }
    },
    {
      id: 'zufall',
      name: 'Zufall-fix',
      version: 1,
      desc: 'Seeded pseudo-random bid between cost+1 and the ceiling (uses the rng passed in).',
      bid: function (state, rng) {
        if (cannotBid(state)) return null;
        var headroom = state.ceiling - cost(state.size);
        return cost(state.size) + 1 + Math.floor(rng() * headroom);
      }
    }
  ];

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = bots;
  }
  if (typeof window !== 'undefined') {
    window.BOTARENA_BOTS = bots;
  }
})();
