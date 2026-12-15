// look.js (nodes) - engine: revealing cards, looking at a deck, declaring a card name (L4: The Librarian, owner 2026-12-10).
// A card revealed to a player stays known to them while it stays where it is (Board.reveal). A choice asked after a look carries the
// cards seen (Stack: choice.shown), because the game waits in the state from before the spell.
(function () {
  const R = Dict.register;
  const set = (ctx, x) => {
    const v = ctx.ev(x);
    return Array.isArray(v) ? v : v == null || v === '' ? [] : [v];
  };
  const players = (ctx, x) => [...new Set(set(ctx, x))].filter(p => p === 0 || p === 1);
  const hidden = (ctx, x) =>
    set(ctx, x).filter(id => {
      const o = Board.obj(ctx.state, id);
      return Board.isCard(o) && ['hand', 'deck', 'extra'].includes(o.place.at);
    });
  const show = (ctx, ids, ps) => {
    if (!ids.length || !ps.length) return 0;
    Board.reveal(ctx.state, ids, ps);
    return 1; // a card they already knew counts: it was looked at
  };
  R('reveal', (ctx, a) => show(ctx, hidden(ctx, a[0]), [0, 1]));
  R('revealTo', (ctx, a) => show(ctx, hidden(ctx, a[1]), players(ctx, a[0])));
  // lookReorder(who, whose, n): who sees the top n cards of the deck and puts them back in an order they pick (first = the top;
  // an answer names all of them). 1 if there was a card
  R('lookReorder', (ctx, a) => {
    const st = ctx.state,
      p = players(ctx, a[0])[0],
      q = players(ctx, a[1])[0],
      n = Math.floor(Engine.num(ctx.ev(a[2])));
    if (p == null || q == null || n < 1) return 0;
    const ids = st.deck[q].slice(0, n);
    if (!show(ctx, ids, [p])) return 0;
    const about = { kind: 'reorder', whose: q },
      ans = ids.length > 1 && ctx.choose ? ctx.choose(p, ids, ids.length, about) || [] : [],
      first = [...new Set(ans)].filter(x => ids.includes(x));
    st.deck[q].splice(0, ids.length, ...first, ...ids.filter(x => !first.includes(x)));
    Triggers.emit(st, { type: 'reorder', player: p, whose: q, n: ids.length });
    st.ver++;
    return 1;
  });
  // declareName(who): the player names any card of the pool (tokens are no cards); declaredName() = the last one named by this spell
  const names = st =>
    [
      ...new Set(
        Object.values(st.pool)
          .filter(c => !c.token)
          .map(c => c.name)
      ),
    ].sort();
  R('declareName', (ctx, a) => {
    const st = ctx.state,
      p = players(ctx, a[0])[0];
    if (p == null) return 0;
    const [x] = Targets.choose(
      ctx,
      p,
      names(st).map(s => 'name:' + s),
      1,
      { kind: 'name' }
    );
    if (!x) return 0;
    if (ctx.job) ctx.job.name = x.slice(5);
    // source: whose spell declared it (lastDeclared reads it, owner 2026-12-16)
    Triggers.emit(st, { type: 'declared', player: p, name: x.slice(5), source: ctx.self == null ? null : ctx.self });
    st.ver++;
    return 1;
  });
  R('declaredName', ctx => (ctx.job && ctx.job.name) || '');
  // lastDeclared(what) (owner 2026-12-16, Gravekeeper's Trap): the card name the spells of these objects declared last this turn,
  // read from the history; none this turn = ""
  R('lastDeclared', (ctx, a) => {
    const st = ctx.state,
      v = ctx.ev(a[0]),
      ids = Array.isArray(v) ? v : [v];
    if (!st) return '';
    for (let i = st.events.length - 1; i >= 0; i--) {
      const e = st.events[i];
      if (e.type === 'step' && e.step === 'start') return '';
      if (e.type === 'declared' && ids.includes(e.source)) return e.name;
    }
    return '';
  });
})();
