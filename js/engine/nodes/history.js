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
    mills: moved('mill'),
    discards: moved('discard'),
    casts: (st, e, p) => (e.type === 'cast' && e.player === p ? 1 : 0),
    // any arrival on the board is a summon (owner 2026-12-13): from a pile, the stack or nowhere (a Lesser Summon)
    summons: (st, e, p) =>
      e.type === 'move' && e.from.at !== 'board' && e.to.at === 'board' && e.player === p ? 1 : 0,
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
