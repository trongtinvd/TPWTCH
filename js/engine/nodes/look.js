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
  // lookReorder(who, whose, n, where): who sees the top n cards of the deck and arranges them (owner 2026-12-19: one question for
  // every manual deck reorder). The question (kind arrange) lists the cards, top first, and "deck"; the answer is their order: the
  // cards above "deck" go back on top in that order, the cards below it go to the bottom in that order (the last one is the very
  // bottom). where: top (default: everything back on top, "deck" stays last: L4) or topOrBottom (Prisoner's Passing spell). A
  // missing card goes back on top. 1 if there was a card
  R('lookReorder', (ctx, a) => {
    const st = ctx.state,
      p = players(ctx, a[0])[0],
      q = players(ctx, a[1])[0],
      n = Math.floor(Engine.num(ctx.ev(a[2]))),
      bottom = a[3] != null && ctx.ev(a[3]) === 'topOrBottom';
    if (p == null || q == null || n < 1) return 0;
    const ids = st.deck[q].slice(0, n);
    if (!show(ctx, ids, [p])) return 0;
    const opts = ids.concat(['deck']),
      about = { kind: 'arrange', whose: q, bottom },
      ask = ctx.choose && (ids.length > 1 || bottom),
      ans = [...new Set(ask ? ctx.choose(p, opts, opts.length, about) || [] : [])].filter(x => opts.includes(x)),
      cut = bottom && ans.includes('deck') ? ans.indexOf('deck') : ans.length,
      top = ans.slice(0, cut).filter(x => x !== 'deck'),
      under = ans.slice(cut + 1).filter(x => x !== 'deck'),
      rest = ids.filter(x => !top.includes(x) && !under.includes(x));
    st.deck[q].splice(0, ids.length, ...top, ...rest);
    st.deck[q].push(...under);
    Triggers.emit(st, { type: 'reorder', player: p, whose: q, n: ids.length, bottom: under.length });
    st.ver++;
    return 1;
  });
  // declareName(who): the player names any card of the game a deck can hold (no tokens, no capsule-only cards, no avatars, owner
  // 2026-12-22); declaredName() = the last one named by this spell
  const names = st =>
    [
      ...new Set(
        Object.values(st.pool)
          .filter(c => !c.token && !c.capsule && c.frame !== 'character')
          .map(c => c.name)
      ),
    ].sort();
  // declareName(who, kind) (owner 2026-12-17, Mudragon: kind type): a type of the pool's cards instead, as printed, with the groups
  // above it in the type vocabularies (lowercase there), each once whatever its case; never "summoned"
  const types = st => {
    const seen = new Map();
    for (const c of Object.values(st.pool))
      for (const t of (c.types || []).concat(c.typeKeys || []))
        if (t && !seen.has(String(t).toLowerCase())) seen.set(String(t).toLowerCase(), String(t));
    seen.delete('summoned');
    // by their characters, not by a language's rules: the C++ engine must offer the same order
    return [...seen.keys()].sort().map(k => seen.get(k));
  };
  R('declareName', (ctx, a) => {
    const st = ctx.state,
      p = players(ctx, a[0])[0],
      kind = a.length > 1 && ctx.ev(a[1]) === 'type' ? 'type' : 'name';
    if (p == null) return 0;
    const [x] = Targets.choose(
      ctx,
      p,
      (kind === 'type' ? types(st) : names(st)).map(s => kind + ':' + s),
      1,
      { kind }
    );
    if (!x) return 0;
    const said = x.slice(kind.length + 1);
    if (ctx.job) ctx.job.name = said;
    // source: whose spell declared it (declaredThisTurn reads it, owner 2026-12-16)
    Triggers.emit(st, {
      type: 'declared',
      player: p,
      name: said,
      source: ctx.self == null ? null : ctx.self,
      ...(kind === 'type' ? { kind } : {}),
    });
    st.ver++;
    return 1;
  });
  R('declaredName', ctx => (ctx.job && ctx.job.name) || '');
  // declaredThisTurn(what) (owner 2026-12-16, Gravekeeper's Trap): the card name the spells of these objects declared last this turn,
  // read from the history; none this turn = ""
  R('declaredThisTurn', (ctx, a) => {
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
