// stats.js - card engine v2, stage 4 (Stats): the game dictionary and stats (Docs/CARD_DATA.md "Engine functions and maps").
// The game dictionary = the base, then every map in game-clock order (newest wins, B(A(base))): board passives (time = when the
// summon entered) and map statuses (time = the status's seq). Rebuilt when the state changes (rule 8).
// A map's own sets, numbers and "to" expression are read in the dictionary below it (rules 2 and 7: it never reads itself).
const Stats = (function () {
  const R = Dict.register;
  const STATS = ['power', 'hp'];
  // the dictionary name a stat change maps: HP changes map maxHp; current hp = maxHp - damage (js/engine/damage.js)
  const mapName = stat => (stat === 'hp' ? 'maxHp' : stat);
  const set = (ctx, x) => {
    const v = ctx.ev(x);
    return Array.isArray(v) ? v : v == null || v === '' ? [] : [v];
  };
  const one = (c, id) => [['$v', id]];
  // an object has the stat: a main summon (Q58: a suppressed summon has no stats); power only on units. A zone has hp only
  // (zone HP: base 0 = no bar until an effect maps it, owner 2026-12-05)
  function hasStat(st, id, stat) {
    if (Board.isZone(st, id)) return stat === 'hp';
    const o = Board.obj(st, id);
    return Board.isSummon(o) && !Board.suppressed(st, id) && (stat === 'hp' || o.printed.kind === 'unit');
  }
  // a stat map works per object: held(ctx) = the objects it changes, f(prev value, id) = the new value
  const perObject = (stat, held, f) => (c, args, prev) => {
    const ids = set(c, args[0]),
      h = held();
    return ids.reduce((s, id) => {
      const before = prev(c, one(c, id));
      return s + (h.includes(id) && hasStat(c.state, id, stat) ? Math.floor(Engine.num(f(before, id))) : before);
    }, 0);
  };
  // ---- base stats (the sum for a set). maxHp = printed hp; hp (current) is in damage.js
  const base = stat => (ctx, a) =>
    set(ctx, a[0]).reduce(
      (s, id) => s + (hasStat(ctx.state, id, stat) && !Board.isZone(ctx.state, id) ? ctx.state.objs[id].printed[stat] || 0 : 0),
      0
    );
  R('power', base('power'));
  R('maxHp', base('hp'));
  // ---- passive nodes: in a passive spell they return a map entry {map, fn}; the game dictionary adds it
  const statPassive = f => (ctx, a) => {
    const stat = ctx.ev(a[1]);
    if (!STATS.includes(stat)) return 0;
    return { map: mapName(stat), fn: perObject(stat, () => set(ctx, a[0]), prevV => f(prevV, Engine.num(ctx.ev(a[2])))) };
  };
  // passiveMap(what, name, to): while the passive works, the function "name" gives "to" for the objects / zones of "what" (read
  // live); prev inside "to" = the older meaning (King Eye: visibleTo). A call is changed when its first argument holds one of them
  R('passiveMap', (ctx, a) => {
    const name = ctx.ev(a[1]);
    if (typeof name !== 'string' || !name || name[0] === '$') return 0;
    const memo = { ver: -1, xs: null }; // "what" read once per game state version (the view asks every zone)
    return {
      map: name,
      fn: (c, args, prev) => {
        if (!args.length) return prev(c, args);
        const st = ctx.state;
        if (!st || memo.ver !== st.ver) Object.assign(memo, { ver: st ? st.ver : -1, xs: set(ctx, a[0]) });
        const xs = memo.xs;
        if (!set(c, args[0]).some(x => xs.includes(x))) return prev(c, args);
        let got = false,
          v;
        const prevGet = () => (got ? v : ((got = true), (v = prev(c, args))));
        return Engine.withFields(ctx, { prevGet }).ev(a[2]);
      },
    };
  });
  R('buff', statPassive((p, n) => p + n));
  R('setBase', statPassive((p, n) => n));
  const holderOf = (st, x) =>
    x === 0 || x === 1 ? st.players && st.players[x] : Board.isZone(st, x) ? st.zones[x] : Board.obj(st, x);
  // ---- addMap(what, name, to, until): a map status on each object / zone. "to" is an expression; prev = the value before it
  const UNTIL = ['endOfTurn', 'leaves', 'never'];
  R('addMap', (ctx, a) => {
    const st = ctx.state,
      name = ctx.ev(a[1]),
      until = ctx.ev(a[3]);
    if (typeof name !== 'string' || !name || name[0] === '$' || !UNTIL.includes(until)) return 0;
    let n = 0;
    for (const x of Targets.touch(ctx, set(ctx, a[0]))) {
      const s = { kind: 'map', name, to: a[2], params: Object.assign({}, ctx.params), controller: ctx.controller, until };
      if (until === 'never') s.keep = true;
      if (Board.isZone(st, x)) Board.addZoneStatus(st, x, s);
      else if ((x === 0 || x === 1) && st.players) {
        st.players[x].statuses.push(Object.assign({ seq: ++st.seq }, s)); // a map on a player (Deep Sea Shark: enterCombat)
        st.ver++;
      } else if (Board.obj(st, x) && Board.obj(st, x).place.at !== 'none') Board.addStatus(st, x, s);
      else continue;
      n++;
    }
    return n ? 1 : 0;
  });
  // prev = the older meaning, worked out only when the map reads it: a map that never reads prev replaces the call (a rule map
  // like Deep Sea Shark's skips the combat, owner 2026-12-06)
  R('prev', ctx => (ctx.prevGet ? ctx.prevGet() : ctx.prevValue === undefined ? null : ctx.prevValue));
  // unmap(): inside a map's "to": removes that map status (it ends itself); 1 if removed
  R('unmap', ctx => {
    const m = ctx.mapStatus,
      st = ctx.state;
    if (!m || !st) return 0;
    const h = holderOf(st, m.holder),
      i = h ? h.statuses.indexOf(m.s) : -1;
    if (i < 0) return 0;
    h.statuses.splice(i, 1);
    st.ver++;
    return 1;
  });
  // a map status as a dictionary entry, declared in dict d
  function statusEntry(st, holder, s, d) {
    const to = v => Engine.run(s.to, { state: st, dict: d, controller: s.controller, params: s.params, prevValue: v });
    if (STATS.includes(s.name)) return { map: mapName(s.name), fn: perObject(s.name, () => [holder], to) };
    return {
      map: s.name,
      fn: (c, args, prev) => {
        if (!args.length || !set(c, args[0]).includes(holder)) return prev(c, args);
        let got = false,
          v;
        const prevGet = () => (got ? v : ((got = true), (v = prev(c, args))));
        return Engine.run(s.to, {
          state: st,
          dict: d,
          controller: s.controller,
          params: s.params,
          prevGet,
          mapStatus: { holder, s },
        });
      },
    };
  }
  // the passive spells that work now: main summons' passives that work on the board (Q58)
  const works = sp => !sp.in || !sp.in.length || sp.in.includes('board');
  const cache = new WeakMap();
  let building = null;
  function dict(st) {
    if (!st || !st.zones) return Dict.BASE;
    if (building === st) return Dict.BASE; // never while it is being built (a passive reading the board through Board)
    const c = cache.get(st);
    if (c && c.ver === st.ver) return c.dict;
    const layers = [];
    for (const z of Object.values(st.zones)) {
      if (z.main) {
        const o = st.objs[z.main];
        for (const sp of o.spells.passive || []) if (works(sp)) layers.push({ seq: o.seq, o, sp });
      }
      for (const s of z.statuses) if (s.kind === 'map') layers.push({ seq: s.seq, holder: z.key, s });
    }
    for (const o of Object.values(st.objs))
      if (o.place.at !== 'none') for (const s of o.statuses) if (s.kind === 'map') layers.push({ seq: s.seq, holder: o.id, s });
    if (st.players)
      st.players.forEach((pl, p) => {
        for (const s of pl.statuses) if (s.kind === 'map') layers.push({ seq: s.seq, holder: p, s });
      });
    layers.sort((x, y) => x.seq - y.seq);
    let d = Dict.BASE;
    building = st;
    try {
      for (const L of layers) {
        let entries;
        if (L.s) entries = [statusEntry(st, L.holder, L.s, d)];
        else
          entries = Engine.runSpell(L.sp, {
            state: st,
            dict: d,
            controller: Board.ctl(Engine.ctx({ state: st, dict: d }), L.o.id), // read below it (pure maps, owner 2026-12-05)
            self: L.o.id,
            card: { cardId: L.o.source.cardId, owner: L.o.owner },
          }).results;
        for (const e of entries) if (e && typeof e === 'object' && e.map && e.fn) d = Dict.extend(d, { name: e.map, fn: e.fn });
      }
    } finally {
      building = null;
    }
    cache.set(st, { ver: st.ver, dict: d });
    return d;
  }
  // the live game dictionary: always the dictionary of the state as it is now, so a spell that changes the board mid-way reads
  // the new passives and statuses (inline maps and capsule maps sit on top of it)
  const lives = new WeakMap();
  function live(st) {
    if (!st || !st.zones) return Dict.BASE;
    if (!lives.has(st)) lives.set(st, Object.freeze({ live: () => dict(st), parent: null }));
    return lives.get(st);
  }
  return { STATS, mapName, dict, live, hasStat };
})();
