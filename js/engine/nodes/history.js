// history.js (nodes) - engine: history(who, kind, scope): what happened to the players this game / turn, read from the event
// log (never stored on objects, owner 2026-12-10). Several players = the sum. Removed damage and life gained back still count.
(function () {
  const moved = as => (st, e, p) => (e.type === 'move' && e.as === as && st.objs[e.what].owner === p ? 1 : 0);
  const amount = type => (st, e, p) => (e.type === type && e.what === p ? e.n : 0);
  const taken = amount('damage'),
    paid = amount('paid');
  // kind -> how much one event adds for player p
  const KINDS = {
    draws: moved('draw'), // the opening hand is dealt, not drawn
    // owner 2026-12-22 (Raise Moon): cards of p put from a deck into a hand in any way that is no draw
    addedFromDeck: (st, e, p) =>
      e.type === 'move' &&
      e.from.at === 'deck' &&
      e.to.at === 'hand' &&
      e.as !== 'draw' &&
      e.as !== 'deal' &&
      st.objs[e.what].owner === p
        ? 1
        : 0,
    mills: moved('mill'),
    discards: moved('discard'),
    casts: (st, e, p) => (e.type === 'cast' && e.player === p ? 1 : 0),
    // any arrival on the board is a summon (owner 2026-12-13): from a pile, the stack or nowhere (a Lesser Summon)
    summons: (st, e, p) =>
      e.type === 'move' && e.from.at !== 'board' && e.to.at === 'board' && e.player === p ? 1 : 0,
    // main summons (owner 2026-12-16, El Shaddoll Winda): arrivals as a main summon only (no supports, no cards put beneath;
    // a support rising to main is not an arrival)
    mainSummons: (st, e, p) =>
      e.type === 'move' && e.from.at !== 'board' && e.to.at === 'board' && e.to.role === 'main' && e.player === p
        ? 1
        : 0,
    // a death = a move from the board to a GY, nothing else (owner 2026-12-13, like onDies): not a bounce, a move to the deck,
    // an exile, nor a Lesser Summon vanishing
    deaths: (st, e, p) =>
      e.type === 'move' && e.from.at === 'board' && e.to.at === 'gy' && st.objs[e.what].owner === p ? 1 : 0,
    damageDealt: (st, e, p) => (e.type === 'damage' && e.player === p ? e.n : 0),
    damageTaken: taken,
    lifeGained: amount('life'),
    lifePaid: paid,
    lifeLost: (st, e, p) => taken(st, e, p) + paid(st, e, p), // paid life is lost life (P6)
    attacks: (st, e, p) => (e.type === 'move' && e.as === 'attack' && st.objs[e.what].owner === p ? 1 : 0),
    // owner 2026-12-12: a unit summon of p's dying, board -> GY (Bloodline Recollector); a card of p's put
    // into a GY from anywhere (Darklight Phoenix)
    unitDeaths: (st, e, p) =>
      e.type === 'move' &&
      e.from.at === 'board' &&
      e.to.at === 'gy' &&
      st.objs[e.what].owner === p &&
      e.summon &&
      e.kind === 'unit'
        ? 1
        : 0,
    toGy: (st, e, p) =>
      e.type === 'move' &&
      e.to.at === 'gy' &&
      e.from.at !== 'gy' &&
      ['card', 'summon'].includes(st.objs[e.what].type) &&
      st.objs[e.what].owner === p
        ? 1
        : 0,
    moves: (st, e, p) =>
      e.type === 'move' && ['card', 'summon'].includes(st.objs[e.what].type) && st.objs[e.what].owner === p ? 1 : 0,
  };
  // ---- one object's own moves (owner 2026-12-14, the Yu-Gi-Oh pack: "sent by a spell", "summoned from the stack"), read from
  // the event log. The first object of the set; none = ''
  const firstOf = (ctx, x) => {
    const v = ctx.ev(x);
    return Array.isArray(v) ? v[0] : v;
  };
  const arrival = (e, id) => e.type === 'move' && e.what === id && e.to.at === 'board' && e.from.at !== 'board';
  // the events to read: the history, plus the move a trigger is being matched against when it is not in the history yet (the
  // look before a move: an event's condition reads it as the latest move, owner 2026-12-14)
  const eventsOf = ctx => {
    const st = ctx.state,
      e = ctx.event;
    // found by its seq: after a question the event a trigger remembers is a copy (Stack: the state is put back from JSON)
    return e && e.type === 'move' && !st.events.findLast(x => x.seq === e.seq) ? st.events.concat([e]) : st.events;
  };
  // howMoved(what): how its latest move was made: effect (a spell's effect), cost (paying a spell's cost), rule, setup. A death
  // (moved by the rule at HP -1 or less) looks one step back, to the latest damage dealt to it since it last entered the board:
  // combat damage = combat, else effect (dying from a spell's damage counts as sent by a spell, owner 2026-12-14)
  Dict.register('howMoved', (ctx, a) => {
    const st = ctx.state,
      id = firstOf(ctx, a[0]);
    if (!st || id == null) return '';
    const evs = eventsOf(ctx);
    for (let i = evs.length - 1; i >= 0; i--) {
      const e = evs[i];
      if (e.type !== 'move' || e.what !== id) continue;
      if (e.as !== 'dies') return e.by || '';
      for (let j = i - 1; j >= 0 && !arrival(evs[j], id); j--) {
        const d = evs[j];
        if (d.type === 'damage' && d.what === id) return (d.flags || []).includes('combat') ? 'combat' : 'effect';
      }
      return e.by || '';
    }
    return '';
  });
  // wasDrawn(what) (owner 2026-12-22, Cielo): 1 if the latest move of every object was a draw (the draw node or the debug draw)
  Dict.register('wasDrawn', (ctx, a) => {
    const v = ctx.ev(a[0]),
      ids = Array.isArray(v) ? v : v == null || v === '' ? [] : [v],
      evs = ctx.state ? eventsOf(ctx) : [];
    return ids.length &&
      ids.every(id => {
        const e = evs.findLast(x => x.type === 'move' && x.what === id);
        return !!e && e.as === 'draw';
      })
      ? 1
      : 0;
  });
  // drawnByThis() (owner 2026-12-22, Squeeze, the Full Moon): the cards the running spell has drawn so far, wherever they are now
  Dict.register('drawnByThis', ctx => ((ctx.job && ctx.job.drawn) || []).slice());
  // enteredFrom(what): where it came from the last time it entered the board (stack, hand, gy, exile, deck, extra; none = a
  // Lesser Summon made from nothing); never on the board = ''
  Dict.register('enteredFrom', (ctx, a) => {
    const st = ctx.state,
      id = firstOf(ctx, a[0]);
    if (!st || id == null) return '';
    const evs = eventsOf(ctx);
    for (let i = evs.length - 1; i >= 0; i--) if (arrival(evs[i], id)) return evs[i].from.at;
    return '';
  });
  // castAsTrigger(what) (owner 2026-12-16, Herald of Orange Light): 1 if every object is a card on the stack that went there cast
  // as a trigger (a default spell with a "when": Kelbek, Agido), not by a plain cast; an empty set = 0
  Dict.register('castAsTrigger', (ctx, a) => {
    const st = ctx.state,
      v = ctx.ev(a[0]),
      xs = Array.isArray(v) ? v : v == null || v === '' ? [] : [v];
    if (!st || !xs.length) return 0;
    return xs.every(x => {
      const o = Board.obj(st, x),
        e = o && Board.isCard(o) && o.place.at === 'stack' && Board.lastMove(st, x, m => m.to.at === 'stack');
      return !!(e && e.trigger);
    })
      ? 1
      : 0;
  });
  // castWithoutCost(what) (owner 2026-12-17, Time Thief / Bagooska): 1 if every object is a card on the stack that a castCards / castCardsAs
  // cast with its cost skipped (an extra deck unit whose own cast picks its materials picks none then); an empty set = 0
  Dict.register('castWithoutCost', (ctx, a) => {
    const st = ctx.state,
      v = ctx.ev(a[0]),
      xs = Array.isArray(v) ? v : v == null || v === '' ? [] : [v];
    if (!st || !xs.length) return 0;
    return xs.every(x => {
      const o = Board.obj(st, x),
        e = o && Board.isCard(o) && o.place.at === 'stack' && Board.lastMove(st, x, m => m.to.at === 'stack');
      return !!(e && e.noCost);
    })
      ? 1
      : 0;
  });
  // read once per game state version (a condition may ask it for every card)
  const cache = new WeakMap();
  Dict.register('history', (ctx, a) => {
    const st = ctx.state,
      v = ctx.ev(a[0]),
      ps = [...new Set(Array.isArray(v) ? v : [v])].filter(p => p === 0 || p === 1),
      add = KINDS[ctx.ev(a[1])],
      turn = ctx.ev(a[2]) === 'turn';
    if (!st || !add || !ps.length) return 0;
    const key = a[1] + '/' + turn + '/' + ps.join();
    let c = cache.get(st);
    if (!c || c.ver !== st.ver || c.n !== st.events.length)
      cache.set(st, (c = { ver: st.ver, n: st.events.length, by: {} }));
    if (!(key in c.by)) {
      let sum = 0;
      for (let i = st.events.length - 1; i >= 0; i--) {
        const e = st.events[i];
        for (const p of ps) sum += add(st, e, p);
        if (turn && e.type === 'step' && e.step === 'start') break;
      }
      c.by[key] = sum;
    }
    return c.by[key];
  });
})();
