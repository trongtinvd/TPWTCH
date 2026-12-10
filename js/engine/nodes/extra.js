// extra.js (nodes) - card engine v2: nodes added for the old cards (Docs/CARD_REVIEW.md "Built"): action points (gainAP, spendAP),
// sayYes, counters (addCounter, removeCounter, counters; a counter's kind is any text, e.g. a card name), hasWrapper.
(function () {
  const R = Dict.register;
  const set = (ctx, x) => {
    const v = ctx.ev(x);
    return Array.isArray(v) ? v : v == null || v === '' ? [] : [v];
  };
  const players = (ctx, x) =>
    Targets.touch(
      ctx,
      [...new Set(set(ctx, x))].filter(p => p === 0 || p === 1)
    );
  const count = (ctx, x) => Math.floor(Engine.num(ctx.ev(x)));
  // ---- action points (js/engine/turn.js keeps them): no turn yet = nothing happens
  R('gainAP', (ctx, a) => {
    const st = ctx.state,
      n = count(ctx, a[1]),
      ps = st.ap && st.turn ? players(ctx, a[0]) : [];
    if (n <= 0 || !ps.length) return 0;
    for (const p of ps) for (let i = 0; i < n; i++) Turn.gainAP(st, p);
    return 1;
  });
  // spendAP: each player spends n (the oldest first); a player with fewer than n spends none, and the node is 0 (a cost not paid)
  R('spendAP', (ctx, a) => {
    const st = ctx.state,
      n = count(ctx, a[1]),
      ps = st.ap && st.turn ? players(ctx, a[0]) : [];
    if (n <= 0 || !ps.length || ps.some(p => Turn.ap(st, p) < n)) return 0;
    for (const p of ps) for (let i = 0; i < n; i++) Turn.spendAP(st, p, ctx.self || 'effect');
    return 1;
  });
  // ---- win(who): the game is decided at once (the rest of the spell still runs); already decided = 0; both players = a draw
  R('win', (ctx, a) => {
    const st = ctx.state,
      ps = players(ctx, a[0]);
    if (!ps.length || st.result) return 0;
    Board.decide(st, { winner: ps.length === 2 ? null : ps[0], why: 'effect' });
    return 1;
  });
  // ---- sayYes(player): the player answers yes (1) or no (0); nobody to ask = yes
  R('sayYes', (ctx, a) => {
    const p = players(ctx, a[0])[0];
    if (p == null) return 0;
    const [ans] = Targets.choose(
      ctx,
      p,
      ['yes', 'no'],
      1,
      ctx.it == null ? { kind: 'sayYes' } : { kind: 'sayYes', it: ctx.it }
    ); // it: what it is about
    return ans === 'yes' ? 1 : 0;
  });
  // ---- counters: a status {kind: counter, name, amount} per object (summons on the board, players, cards); it ends like any status
  const holderOf = (st, x) => (x === 0 || x === 1 ? st.players[x] : Board.obj(st, x));
  R('addCounter', (ctx, a) => {
    const st = ctx.state,
      name = String(ctx.ev(a[1]) || ''),
      n = count(ctx, a[2]);
    if (!name || n <= 0) return 0;
    let k = 0;
    for (const x of Targets.touch(ctx, set(ctx, a[0]))) {
      const h = holderOf(st, x);
      if (!h || (h.place && h.place.at === 'none')) continue;
      const s = h.statuses.find(y => y.kind === 'counter' && y.name === name);
      if (s) s.amount += n;
      else h.statuses.push({ kind: 'counter', name, amount: n, seq: ++st.seq });
      st.ver++;
      Triggers.emit(st, { type: 'counter', what: x, name, n, source: ctx.self || null });
      k = 1;
    }
    return k;
  });
  R('removeCounter', (ctx, a) => {
    const st = ctx.state,
      name = String(ctx.ev(a[1]) || ''),
      n = count(ctx, a[2]);
    if (n <= 0) return 0;
    let k = 0;
    for (const x of Targets.touch(ctx, set(ctx, a[0]))) {
      const h = holderOf(st, x),
        i = h ? h.statuses.findIndex(y => y.kind === 'counter' && y.name === name) : -1;
      if (i < 0) continue;
      const s = h.statuses[i];
      s.amount -= Math.min(n, s.amount);
      if (!s.amount) h.statuses.splice(i, 1);
      st.ver++;
      k = 1;
    }
    return k;
  });
  R('counters', (ctx, a) => {
    const st = ctx.state,
      name = String(ctx.ev(a[1]) || '');
    return set(ctx, a[0]).reduce((sum, x) => {
      const h = holderOf(st, x);
      return (
        sum + (h ? h.statuses.reduce((t, s) => t + (s.kind === 'counter' && s.name === name ? s.amount : 0), 0) : 0)
      );
    }, 0);
  });
  // ---- hasWrapper(what, kind): 1 if any of the objects / players holds a status of that kind (damage, paid, life, map, counter)
  R('hasWrapper', (ctx, a) => {
    const st = ctx.state,
      kind = ctx.ev(a[1]);
    return set(ctx, a[0]).some(x => {
      const h = holderOf(st, x);
      return !!h && h.statuses.some(s => s.kind === kind && (s.amount == null || s.amount > 0));
    })
      ? 1
      : 0;
  });
})();
