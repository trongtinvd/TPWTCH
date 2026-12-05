// board.js (nodes) - card engine v2: Summon nodes, move, board sets (summons, zones, adjacent) and board values (Docs/CARD_DATA.md
// "Nodes"). Places change only through Board (js/engine/board.js). Sets are arrays of ids: zones 'z0f2', summons 's1'.
(function () {
  const R = Dict.register;
  const set = (ctx, x) => {
    const v = ctx.ev(x);
    return Array.isArray(v) ? v : v == null || v === '' ? [] : [v];
  };
  const who = (ctx, w) => (w === 'me' ? ctx.controller : w === 'foe' ? 1 - ctx.controller : null);
  // pick n of the options; the chooser is asked only when there is a real choice (ctx.choose: the UI, the bot or a test)
  const choose = (ctx, chooser, options, n) =>
    options.length <= n || !ctx.choose ? options.slice(0, n) : ctx.choose(chooser, options, n);
  const card = ctx => ctx.state.pool[ctx.card && ctx.card.cardId];
  // one summon into a zone of the set (empty set = any zone of the controller that can take it); the new id, or 0
  function summonInto(ctx, cardId, zones, role, lesser) {
    const st = ctx.state,
      p = ctx.controller,
      c = st.pool[cardId];
    if (!c) return 0;
    const kind = c.frame === 'summonEnchantment' ? 'enchantment' : 'unit',
      row = Board.rule(ctx, 'rowFor', kind);
    const fits = k => {
      const z = st.zones[k];
      return !!z && z.owner === p && (role === 'support' ? !!z.main : z.row === row && !z.main) && Board.rule(ctx, 'zoneUsable', k);
    };
    const options = (zones.length ? zones : Object.keys(st.zones)).filter(fits);
    if (!options.length) return 0;
    const [zone] = choose(ctx, p, options, 1);
    return Board.summon(ctx, cardId, ctx.card ? ctx.card.owner : p, p, zone, role, lesser) || 0;
  }
  const own = (ctx, frames) => {
    const c = card(ctx);
    return c && frames.includes(c.frame) && !c.token ? c.id : null;
  };
  R('SummonUnit', (ctx, a) => {
    const id = own(ctx, ['summonUnit', 'extraDeckUnit']);
    return id ? summonInto(ctx, id, set(ctx, a[0]), a[1] || 'main', false) : 0;
  });
  R('SummonEnchantment', (ctx, a) => {
    const id = own(ctx, ['summonEnchantment']);
    return id ? summonInto(ctx, id, set(ctx, a[0]), a[1] || 'main', false) : 0;
  });
  const lesser = frame => (ctx, a) => {
    const id = ctx.ev(a[0]),
      c = ctx.state.pool[id];
    return c && c.token && c.frame === frame ? summonInto(ctx, id, set(ctx, a[1]), 'main', true) : 0;
  };
  R('SummonLesserUnit', lesser('summonUnit'));
  R('SummonLesserEnchantment', lesser('summonEnchantment'));
  // move: 1 if anything moved. Cards (hand, deck, stack) come with the card zones (later step)
  R('move', (ctx, a) => {
    const to = ctx.ev(a[1]);
    let n = 0;
    for (const id of set(ctx, a[0])) n += Board.move(ctx, id, to, 'effect');
    return n ? 1 : 0;
  });
  // ---- sets
  const zonesInOrder = st => Object.keys(st.zones); // P0 front 0-4, P0 back, P1 front, P1 back
  const summonsIn = (st, k) => {
    const z = st.zones[k];
    return (z.main ? [z.main] : []).concat(z.supports);
  };
  R('summons', (ctx, a) => {
    const st = ctx.state,
      p = who(ctx, ctx.ev(a[0])),
      at = ctx.ev(a[1]),
      role = ctx.ev(a[2]);
    const board = zonesInOrder(st).flatMap(k => summonsIn(st, k));
    const off = [0, 1].flatMap(o => st.gy[o].concat(st.exile[o]));
    return (at === 'board' ? board : at === 'any' ? board.concat(off) : [0, 1].flatMap(o => st[at][o])).filter(id => {
      const o = st.objs[id];
      if (p != null && (Board.onBoard(o) ? o.controller : o.owner) !== p) return false;
      if (role === 'main' || role === 'support') return Board.onBoard(o) && o.place.role === role;
      return role === 'lesser' ? o.lesser : true;
    });
  });
  R('zones', (ctx, a) => {
    const st = ctx.state,
      p = who(ctx, ctx.ev(a[0])),
      row = ctx.ev(a[1]),
      state = ctx.ev(a[2]);
    return zonesInOrder(st).filter(k => {
      const z = st.zones[k];
      return (p == null || z.owner === p) && (row === 'any' || z.row === row) && (state === 'any' || !z.main === (state === 'empty'));
    });
  });
  // zones next to the zones, or summons standing next to the summons (both players), without the objects themselves
  R('adjacent', (ctx, a) => {
    const st = ctx.state,
      xs = set(ctx, a[0]),
      out = [];
    for (const x of xs) {
      const o = Board.obj(st, x);
      if (Board.isZone(st, x)) out.push(...Board.neighbours(st, x));
      else if (Board.onBoard(o)) for (const k of Board.neighbours(st, o.place.zone)) out.push(...summonsIn(st, k));
    }
    return [...new Set(out)].filter(x => !xs.includes(x));
  });
  // ---- values (of a set: every object; of one object: the first)
  const every = test => (ctx, a) => {
    const xs = set(ctx, a[0]);
    return xs.length && xs.every(x => test(ctx.state, Board.obj(ctx.state, x), x, ctx, a)) ? 1 : 0;
  };
  R('isSummon', every((st, o) => !!o));
  R('isLesser', every((st, o) => !!o && o.lesser));
  R('isUnit', every((st, o) => !!o && o.printed.kind === 'unit'));
  R('isEnchantment', every((st, o) => !!o && o.printed.kind === 'enchantment'));
  R('isIn', every((st, o, x, ctx, a) => !!o && o.place.at === ctx.ev(a[1])));
  const zoneOf = (ctx, a) => {
    const st = ctx.state,
      x = set(ctx, a[0])[0];
    if (Board.isZone(st, x)) return st.zones[x];
    const o = Board.obj(st, x);
    return Board.onBoard(o) ? st.zones[o.place.zone] : null;
  };
  R('row', (ctx, a) => {
    const z = zoneOf(ctx, a);
    return z && z.row === 'back' ? 1 : 0;
  });
  R('column', (ctx, a) => {
    const z = zoneOf(ctx, a);
    return z ? z.column : 0;
  });
  const player = field => (ctx, a) => {
    const st = ctx.state,
      x = set(ctx, a[0])[0];
    if (Board.isZone(st, x)) return st.zones[x].owner;
    const o = Board.obj(st, x);
    return o ? o[field] : null;
  };
  R('owner', player('owner'));
  R('controller', player('controller'));
})();
