// extra.js (nodes) - engine: nodes added for the old cards: action points (gainAP, spendAP),
// sayYes, counters (addCounter, removeCounter, counters; a counter's kind is any text, e.g. a card name), hasStatus.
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
  R('actionPoints', (ctx, a) => {
    const st = ctx.state;
    return st.ap && st.turn ? players(ctx, a[0]).reduce((n, p) => n + Turn.ap(st, p), 0) : 0;
  });
  // spendAP: each player spends n (the oldest first); a player with fewer than n spends none, and the node is 0 (a cost not paid)
  R('spendAP', (ctx, a) => {
    const st = ctx.state,
      n = count(ctx, a[1]),
      ps = st.ap && st.turn ? players(ctx, a[0]) : [];
    if (n <= 0 || !ps.length || ps.some(p => Turn.ap(st, p) < n)) return 0;
    for (const p of ps) for (let i = 0; i < n; i++) Turn.spendAP(st, p, ctx.self == null ? 'effect' : ctx.self);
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
  // ---- sayYes(player, text): the player answers yes (1) or no (0); nobody to ask = yes
  R('sayYes', (ctx, a) => {
    const p = players(ctx, a[0])[0];
    if (p == null) return 0;
    const [ans] = Targets.choose(
      ctx,
      p,
      ['yes', 'no'],
      1,
      Object.assign(
        { kind: 'sayYes' },
        ctx.it == null ? null : { it: ctx.it }, // it: what it is about
        typeof a[1] === 'string' && a[1].trim() ? { prompt: a[1].trim() } : null // what the yes is for (owner 2026-12-22)
      )
    );
    return ans === 'yes' ? 1 : 0;
  });
  // ---- counters: a status {kind: counter, name, amount} per object (summons on the board, players, cards); it ends like any status
  const holderOf = (st, x) => (x === 0 || x === 1 ? st.players[x] : Board.obj(st, x));
  R('addCounter', (ctx, a) => {
    const st = ctx.state,
      name = String(ctx.ev(a[1]) || ''),
      n = count(ctx, a[2]),
      // until (optional, owner 2026-12-18): counters that end then are their own status (counted with the others)
      u = a[3] != null ? ctx.ev(a[3]) : null,
      until = u && u !== 'never' ? Board.untilOf(ctx, u) : null;
    if (!name || n <= 0) return 0;
    let k = 0;
    for (const x of Targets.touch(ctx, set(ctx, a[0]))) {
      const h = holderOf(st, x);
      if (!h || (h.place && h.place.at === 'none')) continue;
      const s = h.statuses.find(y => y.kind === 'counter' && y.name === name && (y.until || null) === until);
      if (s) s.amount += n;
      else
        h.statuses.push(Object.assign({ kind: 'counter', name, amount: n, seq: ++st.seq }, until ? { until } : null));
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
      const h = holderOf(st, x);
      if (!h) continue;
      // the ones that end soonest (with an until) are spent first
      const list = h.statuses
        .filter(y => y.kind === 'counter' && y.name === name)
        .sort((p, q) => !!q.until - !!p.until);
      let left = n;
      for (const s of list) {
        if (!left) break;
        const m = Math.min(left, s.amount);
        s.amount -= m;
        left -= m;
        if (!s.amount) h.statuses.splice(h.statuses.indexOf(s), 1);
      }
      if (left === n) continue;
      st.ver++;
      Board.note(st, { type: 'counter', what: x, name, n: left - n, source: ctx.self == null ? null : ctx.self }); // for the log only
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
  // ---- hasStatus(what, kind): 1 if any of the objects / players holds a status of that kind (damage, paid, life, map, counter)
  R('hasStatus', (ctx, a) => {
    const st = ctx.state,
      kind = ctx.ev(a[1]);
    return set(ctx, a[0]).some(x => {
      const h = holderOf(st, x);
      return !!h && h.statuses.some(s => s.kind === kind && (s.amount == null || s.amount > 0));
    })
      ? 1
      : 0;
  });
  // ---- spellUses(what, node) (owner 2026-12-14, Tearlaments Rulkallos): 1 if a spell of the objects uses that node anywhere
  // (condition, event, cost, effect, parameters). Capsules are already inlined by the loader, so the spells they call count too.
  // Reads the trees only, runs nothing. A card on the stack: the spell it was cast with; an activate / trigger on the stack: its
  // own spell; any other card or summon: all its spells (default, activate, trigger, passive, granted ones included)
  // a node named `name` anywhere in the tree; with `arg`: only one that has that literal among its own arguments (move to 'board')
  const uses = (tree, name, arg) =>
    Array.isArray(tree) &&
    ((tree[0] === name && (arg == null || tree.slice(1).includes(arg))) ||
      tree.some(x => Array.isArray(x) && uses(x, name, arg)));
  const spellUses = (sp, name, arg) =>
    !!sp &&
    [sp.cond, sp.when, sp.effect, sp.cost, (sp.params || []).map(p => p.value)].some(
      t => t != null && uses(t, name, arg)
    );
  function spellsIn(st, o) {
    if (o.type === 'ability' || o.type === 'trigger') return [Stats.spellAt(st, o.spell)];
    const c = o.cardId && st.pool[o.cardId];
    if (!c) return [];
    if (o.place.at === 'stack') return [c.defaultSpell];
    return [c.defaultSpell].concat(
      ...['activate', 'trigger', 'passive'].map(k => Stats.spellsOf(st, o, k).map(e => e.sp))
    );
  }
  // spellUses(what, node, with?): with = a word that must be one of that node's own arguments (owner 2026-12-14:
  // spellUses(x, "move", "board") = a move onto the board, not any move)
  R('spellUses', (ctx, a) => {
    const st = ctx.state,
      name = ctx.ev(a[1]),
      arg = a[2] == null ? null : ctx.ev(a[2]);
    if (typeof name !== 'string' || !name) return 0;
    return set(ctx, a[0]).some(x => {
      const o = Board.obj(st, x);
      return !!o && spellsIn(st, o).some(sp => spellUses(sp, name, arg || null));
    })
      ? 1
      : 0;
  });
  // ---- wouldCastSummon(what) (owner 2026-12-14, Tearlaments Rulkallos): 1 if a castCards in a spell of the objects (as for
  // spellUses) would cast a card that summons (a unit, enchantment or extra deck unit card), its cards read now: in the
  // state as it is, as its controller, `it` inside all / any / filter read as each object of that node's set. Reads only: no
  // question is asked (a pick gives nothing), the random generator is left as it was. Parameters are not known yet (empty)
  const SUMMONS = ['summonUnit', 'summonEnchantment', 'extraDeckUnit'];
  const LOOP = { forEach: [0, 1], forPicked: [1, 3], filter: [0, 1] }; // node: [its set, the part that reads it]
  function castFrees(tree, ctxs, out) {
    if (!Array.isArray(tree) || out.hit || out.n > 2000) return;
    out.n++;
    if (typeof tree[0] !== 'string') return void tree.forEach(x => castFrees(x, ctxs, out)); // a list of statements
    if (tree[0] === 'castCards')
      for (const c of ctxs)
        if (
          set(c, tree[1]).some(id =>
            SUMMONS.includes((c.state.pool[(Board.obj(c.state, id) || {}).cardId] || {}).frame)
          )
        )
          return void (out.hit = true);
    const loop = LOOP[tree[0]];
    tree.slice(1).forEach((x, i) => {
      if (!Array.isArray(x)) return;
      if (loop && i === loop[1])
        castFrees(
          x,
          ctxs
            .flatMap(c =>
              set(c, tree[1 + loop[0]])
                .slice(0, 60)
                .map(y => each(c, y))
            )
            .slice(0, 200),
          out
        );
      else castFrees(x, ctxs, out);
    });
  }
  const each = (ctx, x) =>
    Engine.withFields(ctx, { it: x, outers: (ctx.outers || []).concat([ctx.it == null ? null : ctx.it]) });
  R('wouldCastSummon', (ctx, a) => {
    const st = ctx.state,
      rng = st.rng;
    try {
      return set(ctx, a[0]).some(x => {
        const o = Board.obj(st, x);
        if (!o) return false;
        const self = o.type === 'ability' || o.type === 'trigger' ? o.source : o.id,
          base = Engine.ctx({ state: st, controller: Board.ctl(st, o.id), self, choose: () => [] }),
          out = { hit: false, n: 0 };
        for (const sp of spellsIn(st, o)) if (sp) castFrees(sp.effect, [base], out);
        return out.hit;
      })
        ? 1
        : 0;
    } catch (e) {
      return 0;
    } finally {
      st.rng = rng;
    }
  });
  // ---- damageOn(what, from, whose) (owner 2026-12-14, Rulkallos / Winda): the damage on the objects now (removed damage
  // gone), counted by where it came from (combat = an attack's damage and strike back, spell = any other) and by who dealt it
  // (me / foe: seen from the player asking)
  R('damageOn', (ctx, a) => {
    const st = ctx.state,
      from = ctx.ev(a[1]),
      whose = ctx.ev(a[2]);
    return set(ctx, a[0]).reduce((sum, x) => {
      const h = holderOf(st, x);
      if (!h) return sum;
      return (
        sum +
        h.statuses.reduce((t, s) => {
          if (s.kind !== 'damage') return t;
          const combat = (s.flags || []).includes('combat');
          if ((from === 'combat' && !combat) || (from === 'spell' && combat)) return t;
          if ((whose === 'me' && s.player !== ctx.controller) || (whose === 'foe' && s.player !== 1 - ctx.controller))
            return t;
          return t + s.amount;
        }, 0)
      );
    }, 0);
  });
})();
