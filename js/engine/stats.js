// stats.js - engine, stage 4 (Stats): the game dictionary and stats (Docs/CARD_DATA.md "Engine functions and maps").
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
  // +1/+1 counters (owner 2026-12-12, a game rule): each one on a summon adds 1 to its base power and HP, so a setStat replaces them
  const PLUS = '+1/+1';
  const plus = o => o.statuses.reduce((s, x) => s + (x.kind === 'counter' && x.name === PLUS ? x.amount : 0), 0);
  const base = stat => (ctx, a) =>
    set(ctx, a[0]).reduce(
      (s, id) =>
        s +
        (hasStat(ctx.state, id, stat) && !Board.isZone(ctx.state, id)
          ? (ctx.state.objs[id].printed[stat] || 0) + plus(ctx.state.objs[id])
          : 0),
      0
    );
  R('power', base('power'));
  R('maxHp', base('hp'));
  // ---- passive nodes: in a passive spell they return a map entry {map, fn}; the game dictionary adds it
  const statPassive = f => (ctx, a) => {
    const stat = ctx.ev(a[1]);
    if (!STATS.includes(stat)) return 0;
    return {
      map: mapName(stat),
      fn: perObject(
        stat,
        () => set(ctx, a[0]),
        prevV => f(prevV, Engine.num(ctx.ev(a[2])))
      ),
      held: () => set(ctx, a[0]),
    };
  };
  // passiveMap(what, name, to): while the passive works, the function "name" gives "to" for the objects / zones of "what" (read
  // live); prev inside "to" = the older meaning (King Eye: visibleTo). A call is changed when its first argument holds one of them
  R('passiveMap', (ctx, a) => {
    const name = ctx.ev(a[1]);
    if (typeof name !== 'string' || !name || name[0] === '$') return 0;
    const memo = { ver: -1, xs: null }; // "what" read once per game state version (the view asks every zone)
    const what = () => {
      const st = ctx.state;
      if (!st || memo.ver !== st.ver) Object.assign(memo, { ver: st ? st.ver : -1, xs: set(ctx, a[0]) });
      return memo.xs;
    };
    return {
      map: name,
      held: what,
      fn: (c, args, prev) => {
        if (!args.length) return prev(c, args);
        const xs = what();
        if (!set(c, args[0]).some(x => xs.includes(x))) return prev(c, args);
        let got = false,
          v;
        const prevGet = () => (got ? v : ((got = true), (v = prev(c, args))));
        return Engine.withFields(ctx, { prevGet, callArg: callArg(c, args, name), choose: c.choose }).ev(a[2]);
      },
    };
  });
  R(
    'buff',
    statPassive((p, n) => p + n)
  );
  R(
    'setStat',
    statPassive((p, n) => n)
  );
  // rename(what, name) / cantAttack(what): the name / canAttack of one of the objects (read live) while the passive works
  const onePassive = (name, value) => (ctx, a) => ({
    map: name,
    held: () => set(ctx, a[0]),
    fn: (c, args, prev) => {
      const x = set(c, args[0])[0];
      return x != null && set(ctx, a[0]).includes(x) ? value(ctx, a) : prev(c, args);
    },
  });
  R(
    'rename',
    onePassive('name', (ctx, a) => ctx.ev(a[1]))
  );
  R(
    'cantAttack',
    onePassive('canAttack', () => 0)
  );
  // replaceSpell(what, spell, with ..) (owner 2026-12-22, Trirealm Rift Darkness): while the passive works, the activate or trigger
  // spell of that name of those objects / players does "with" when it resolves, instead of its own effect. The newest one wins. It is
  // still that spell: its controller, cost, targets and role stay. Read through a map of its own (spellEffect), so the inspector lists it
  R('spellEffect', () => 0);
  R('replaceSpell', (ctx, a) => {
    const name = ctx.ev(a[1]);
    return {
      map: 'spellEffect',
      held: () => set(ctx, a[0]),
      fn: (c, args, prev) =>
        c.ev(args[1]) === name && set(ctx, a[0]).includes(set(c, args[0])[0]) ? { with: a.slice(2) } : prev(c, args),
    };
  });
  // the spell a stack object runs when it resolves: its own, or with the statements a replaceSpell gives it
  function replaced(st, o, sp) {
    if (!sp || !sp.name || !['ability', 'trigger'].includes(o.type)) return sp;
    const d = live(st);
    if (!Dict.mapped(d, 'spellEffect')) return sp;
    const r = Dict.need(d, 'spellEffect')(Engine.ctx({ state: st }), [
      ['$v', [o.source]],
      ['$v', sp.name],
    ]);
    return r && r.with ? Object.assign({}, sp, { effect: r.with }) : sp;
  }
  // survivesLethal(what): they do not die for having HP -1 or less (owner 2026-12-12, Avacyn: hope); attacksDirectly(what): their
  // attacks skip both rows and hit the foe (Draconic Visitor)
  R(
    'survivesLethal',
    onePassive('diesAtLethal', () => 0)
  );
  R(
    'attacksDirectly',
    onePassive('attackIsDirect', () => 1)
  );
  // ---- the spells of an object (Avatar of Rabies, owner 2026-12-10): named by references "cardId:activate|trigger|passive:index"
  // into the frozen pool, so a trigger or ability on the stack keeps its spell whatever happens to its source.
  // spellsOf(x) = the references x has now: its card's printed spells, changed by the spellsOf map statuses on x (addMap: newest
  // wins; a "to" without prev wipes everything x had). printedSpells(cardId) = the printed spells of a card
  const LISTS = ['activate', 'trigger', 'passive'];
  const lists = new WeakMap(); // pool card -> {activate: [{ref, sp}], ..}
  const NONE = { activate: [], trigger: [], passive: [] };
  function printedOf(st, cardId) {
    const c = st.pool[cardId];
    if (!c) return NONE;
    if (!lists.has(c))
      lists.set(
        c,
        Object.fromEntries(LISTS.map(k => [k, (c[k] || []).map((sp, i) => ({ ref: cardId + ':' + k + ':' + i, sp }))]))
      );
    return lists.get(c);
  }
  const refsOf = p => LISTS.flatMap(k => p[k].map(e => e.ref));
  const cardIdOf = o => (Board.isSummon(o) ? o.source.cardId : Board.isCard(o) ? o.cardId : null);
  R('printedSpells', (ctx, a) => (ctx.state ? refsOf(printedOf(ctx.state, ctx.ev(a[0]))) : []));
  R('spellsOf', (ctx, a) =>
    set(ctx, a[0]).flatMap(x => refsOf(printedOf(ctx.state, cardIdOf(Board.obj(ctx.state, x)))))
  );
  // a reference -> its spell / its card; null for anything else
  // "cardId:default" = the card's default spell (a default spell cast as a trigger, owner 2026-12-16: its pending entry names it so)
  function spellAt(st, ref) {
    const [cardId, kind, i] = String(ref).split(':');
    if (kind === 'default') return (st.pool[cardId] && st.pool[cardId].defaultSpell) || null;
    return (LISTS.includes(kind) && st.pool[cardId] && (st.pool[cardId][kind] || [])[i]) || null;
  }
  const spellCard = (st, ref) => st.pool[String(ref).split(':')[0]] || null;
  const spellMaps = o => o.statuses.filter(s => s.kind === 'map' && s.name === 'spellsOf');
  const mapped = new WeakMap(); // state -> {ver, by: id -> {activate, trigger, passive}}
  // the spells of one kind an object has now: [{ref, sp, seq?}]: its own (the maps on the object itself), and what passives grant it
  // (granted, below; seq = since when it has a granted one)
  // a player has spells too (owner 2026-12-12): none printed, only the ones a spellsOf map gives it (Avacyn: Back in 1 turn)
  // a zone has spells too (owner 2026-12-17, Infinite Impermanence): only the ones a spellsOf map gives it; its key names it
  const keyOf = (st, o) => (o.id != null ? o.id : o.key != null ? o.key : st.players ? st.players.indexOf(o) : -1);
  function spellsOf(st, o, kind) {
    const by = granted(st),
      now = by && by.get(keyOf(st, o));
    return now ? now[kind] : ownSpells(st, o)[kind];
  }
  function ownSpells(st, o) {
    const maps = spellMaps(o);
    if (!maps.length) return printedOf(st, cardIdOf(o));
    let c = mapped.get(st);
    if (!c || c.ver !== st.ver) mapped.set(st, (c = { ver: st.ver, by: {} }));
    const key = keyOf(st, o);
    if (!c.by[key]) {
      let d = Dict.BASE;
      for (const s of maps) {
        const e = statusEntry(st, key, s, d);
        d = Dict.extend(d, { name: e.map, fn: e.fn });
      }
      const refs = [].concat(Engine.run(['spellsOf', ['$v', [key]]], { state: st, dict: d }) || []),
        out = { activate: [], trigger: [], passive: [] };
      for (const ref of new Set(refs)) {
        const sp = spellAt(st, ref);
        if (sp && out[String(ref).split(':')[1]]) out[String(ref).split(':')[1]].push({ ref, sp });
      }
      c.by[key] = out;
    }
    return c.by[key];
  }
  // ---- spells granted by passives (owner 2026-12-22, Vigorous Champion / Machine Replica / Blood Axe):
  // passiveMap(what, spellsOf, to) = while the passive works, those objects have the spells "to" gives (union(previousValue(), more) = theirs
  // and more). Which passives work depends on which spells an object has, so this is worked out before the game dictionary, in
  // rounds: each round reads the spells of the round before (the first: every object's own), until nothing changes (ROUNDS at
  // most, so two passives that undo each other cannot hang the game). These passives are read with the base dictionary: board
  // places and printed values, no other map. On one object the maps and the granting passives fold in time order, newest wins
  const ROUNDS = 8;
  const granters = new WeakMap(); // pool -> Set of the passive spells that hold such a map
  function grantersOf(pool) {
    if (!granters.has(pool)) {
      const has = t => Array.isArray(t) && ((t[0] === 'passiveMap' && t[2] === 'spellsOf') || t.some(has));
      granters.set(pool, new Set(Object.values(pool).flatMap(c => (c.passive || []).filter(sp => has(sp.effect)))));
    }
    return granters.get(pool);
  }
  const grants = new WeakMap(); // state -> {ver, by: null | Map holder -> {activate, trigger, passive}}
  function granted(st) {
    if (!st || !st.zones || !st.pool) return null;
    const G = grantersOf(st.pool);
    if (!G.size) return null;
    let c = grants.get(st);
    if (c && c.ver === st.ver) return c.by; // also while it is being worked out: the round before
    grants.set(st, (c = { ver: st.ver, by: null }));
    const was = building;
    building = st; // nothing here may ask for the game dictionary: it needs this first
    try {
      let sign = '';
      for (let r = 0; r < ROUNDS; r++) {
        const by = grantRound(st, G),
          s = by ? JSON.stringify([...by].map(([k, v]) => [k, LISTS.map(l => v[l].map(e => [e.ref, e.seq]))])) : '';
        if (s === sign) break;
        sign = s;
        c.by = by;
      }
    } catch (e) {
      grants.delete(st); // never a half worked out answer
      throw e;
    } finally {
      building = was;
    }
    return c.by;
  }
  function grantRound(st, G) {
    const layers = [];
    for (const o of Object.values(st.objs)) {
      const w = Triggers.where(o.place);
      if (!w || !(Board.isCard(o) || Board.isSummon(o))) continue;
      for (const { sp, seq } of spellsOf(st, o, 'passive')) {
        if (!G.has(sp) || !(w === 'board' ? works(sp) : sp.in && sp.in.includes(w))) continue;
        const move = Board.lastMove(st, o.id, () => true);
        layers.push({ seq: seq || (move && move.seq) || o.seq || 0, o, sp });
      }
    }
    if (!layers.length) return null;
    layers.sort((x, y) => x.seq - y.seq);
    const of = new Map(); // holder -> its granting maps, oldest first
    for (const L of layers)
      for (const e of Engine.runSpell(L.sp, {
        state: st,
        dict: Dict.BASE,
        controller: L.o.controller,
        self: L.o.id,
        card: { cardId: cardIdOf(L.o), owner: L.o.owner },
      }).results)
        if (e && e.map === 'spellsOf' && e.fn)
          for (const x of new Set([].concat(e.held() || []))) {
            if (!of.has(x)) of.set(x, []);
            of.get(x).push({ seq: L.seq, fn: e.fn });
          }
    const by = new Map();
    for (const [x, list] of of) {
      const h = holderOf(st, x);
      if (h) by.set(x, foldSpells(st, x, h, list));
    }
    return by;
  }
  // an object's spells with the maps on it and the granting passives folded in time order
  function foldSpells(st, x, h, list) {
    const all = spellMaps(h)
      .map(s => ({ seq: s.seq, s }))
      .concat(list)
      .sort((a, b) => a.seq - b.seq);
    let d = Dict.BASE,
      since = new Map(); // reference -> when a passive granted it (undefined: its own)
    const read = () => new Set([].concat(Engine.run(['spellsOf', ['$v', [x]]], { state: st, dict: d }) || []));
    for (const ref of read()) since.set(ref, undefined);
    for (const L of all) {
      const e = L.s ? statusEntry(st, x, L.s, d) : { map: 'spellsOf', fn: L.fn };
      d = Dict.extend(d, { name: e.map, fn: e.fn });
      const old = since;
      since = new Map();
      for (const ref of read()) since.set(ref, old.has(ref) ? old.get(ref) : L.s ? undefined : L.seq);
    }
    const out = { activate: [], trigger: [], passive: [] };
    for (const [ref, seq] of since) {
      const sp = spellAt(st, ref),
        k = String(ref).split(':')[1];
      if (sp && out[k]) out[k].push(seq === undefined ? { ref, sp } : { ref, sp, seq });
    }
    return out;
  }
  // does the object have other spells than its printed ones (a map on it, or a passive that grants some)?
  function spellsChanged(st, o) {
    const by = granted(st);
    return spellMaps(o).length > 0 || !!(by && by.has(keyOf(st, o)));
  }
  // spellsOfKind(what, kind, name?) (owner 2026-12-22): the spells the objects have now, of one kind (all = every kind), only those
  // with that name when one is given: references, for a map on spellsOf
  R('spellsOfKind', (ctx, a) => {
    const st = ctx.state,
      kind = ctx.ev(a[1]),
      name = a[2] == null ? '' : String(ctx.ev(a[2]) || ''),
      out = new Set();
    for (const x of set(ctx, a[0])) {
      const o = holderOf(st, x);
      if (!o) continue;
      for (const k of LISTS)
        if (kind === 'all' || kind === k)
          for (const { ref, sp } of spellsOf(st, o, k)) if (!name || sp.name === name) out.add(ref);
    }
    return [...out];
  });
  const holderOf = (st, x) =>
    x === 0 || x === 1 ? st.players && st.players[x] : Board.isZone(st, x) ? st.zones[x] : Board.obj(st, x);
  // ---- addMap(what, name, to, until): a map status on each object / zone. "to" is an expression; prev = the value before it
  const UNTIL = ['leaves', 'never', 'passingPut', 'turnEnd', 'myTurnEnd', 'foeTurnEnd']; // the avatar update (owner 2026-12-18)
  R('addMap', (ctx, a) => {
    const st = ctx.state,
      name = ctx.ev(a[1]),
      until = ctx.ev(a[3]);
    if (typeof name !== 'string' || !name || name[0] === '$' || !UNTIL.includes(until)) return 0;
    let n = 0;
    for (const x of Targets.touch(ctx, set(ctx, a[0]))) {
      const s = {
        kind: 'map',
        name,
        to: a[2],
        params: Object.assign({}, ctx.params),
        controller: ctx.controller,
        source: ctx.self == null ? null : ctx.self, // what put it there (the inspector's Maps section, owner 2026-12-16)
        until: Board.untilOf(ctx, until),
      };
      // the spell that put it there and its written description (the inspector's map blocks, owner 2026-12-19)
      const sp = spellOfObj(st, ctx.resolving);
      if (sp && sp.name) s.spell = sp.name;
      if (sp && sp.desc && sp.desc.text) s.desc = sp.desc.text;
      if (until === 'never') s.keep = true;
      if (!Board.isZone(st, x) && !((x === 0 || x === 1) && st.players)) {
        const o = Board.obj(st, x);
        if (!o || o.place.at === 'none') continue;
      }
      if (ctx.secret) s.secret = Board.newSecret(ctx, x, s, s.spell); // secretly(who, ..), owner 2026-12-22
      if (Board.isZone(st, x)) Board.addZoneStatus(st, x, s);
      else if ((x === 0 || x === 1) && st.players) {
        st.players[x].statuses.push(Object.assign({ seq: ++st.seq }, s)); // a map on a player (Deep Sea Shark: resolves)
        st.ver++;
      } else Board.addStatus(st, x, s);
      n++;
      // logged (owner 2026-12-17: a map changed the game without a line): on what, which map, from what, and the statement in words
      Board.note(st, {
        type: 'map',
        ...(s.secret ? { secret: ctx.secret.by } : null),
        on: x,
        map: name,
        until: s.until,
        source: s.source,
        spell: spellNameOf(st, ctx.resolving),
        text: statementText(ctx.node),
      });
    }
    return n ? 1 : 0;
  });
  // the maps on something that grant it that spell (their "to" names its card)
  const grantedBy = (h, ref) => {
    const id = JSON.stringify(String(ref).split(':')[0]);
    return spellMaps(h).filter(s => JSON.stringify(s.to).includes(id));
  };
  // loseThisSpell() (owner 2026-12-22, Zapping Ground's trap): the object loses the granted spell that is running (the map that gave
  // it, the one that set this trigger off when a zone holds several); 0 when it has no such map (any more)
  R('loseThisSpell', ctx => {
    const st = ctx.state,
      run = st.objs[ctx.putting != null ? ctx.putting : ctx.resolving],
      h = holderOf(st, ctx.self);
    if (!run || !run.spell || !h) return 0;
    const list = grantedBy(h, run.spell),
      s = ctx.grant != null ? list.find(x => x.seq === ctx.grant) : list[list.length - 1];
    if (!s) return 0;
    Board.openSecrets(st, [s]);
    h.statuses.splice(h.statuses.indexOf(s), 1);
    st.ver++;
    Board.note(st, { type: 'mapEnded', on: ctx.self, map: s.name, source: s.source, why: 'used' });
    return 1;
  });
  // the spell a stack object runs (an ability / trigger: its spell; a card: its default spell), or null
  function spellOfObj(st, id) {
    const o = id == null ? null : st.objs[id];
    if (!o) return null;
    if (o.spell) return spellAt(st, o.spell) || null;
    const c = o.cardId && st.pool[o.cardId];
    return (c && c.defaultSpell) || null;
  }
  // the name of the spell a stack object runs (an ability / trigger: its spell; a card: its default spell or the card)
  function spellNameOf(st, id) {
    const o = id == null ? null : st.objs[id];
    if (!o) return null;
    if (o.spell) return (spellAt(st, o.spell) || {}).name || null;
    const c = o.cardId && st.pool[o.cardId];
    return c ? (c.defaultSpell && c.defaultSpell.name) || c.name || null : null;
  }
  // the words of a statement (its card text), cached per tree; null when it cannot be worded
  const stmtWords = new WeakMap();
  function statementText(tree) {
    if (!Array.isArray(tree) || typeof EngineText === 'undefined') return null;
    if (!stmtWords.has(tree)) {
      let t = null;
      try {
        t = EngineText.expr(tree) || null;
      } catch (e) {
        t = null;
      }
      stmtWords.set(tree, t);
    }
    return stmtWords.get(tree);
  }
  // the names of an object's passive spells that work where it is now (the board: a main summon's; elsewhere: those whose "in"
  // names the place). A move logs the ones that start or stop (owner 2026-12-17)
  function workingPassives(st, o) {
    if (!o || !(Board.isCard(o) || Board.isSummon(o))) return [];
    const w = Triggers.where(o.place);
    if (!w || w === 'support') return [];
    return spellsOf(st, o, 'passive')
      .filter(({ sp }) => (w === 'board' ? works(sp) : sp.in && sp.in.includes(w)))
      .map(({ sp }) => sp.name || 'passive');
  }
  // prev = the older meaning, worked out only when the map reads it: a map that never reads prev replaces the call (a rule map
  // like Deep Sea Shark's skips the combat, owner 2026-12-06)
  R('previousValue', ctx => (ctx.prevGet ? ctx.prevGet() : ctx.prevValue === undefined ? null : ctx.prevValue));
  // callArg(name): inside a map's "to": an argument of the call being changed, by its name (NodeCatalog.argNames)
  const callArg = (c, args, fn) => name => {
    const i = NodeCatalog.argNames(fn).indexOf(name);
    return i < 0 || args[i] === undefined ? null : c.ev(args[i]);
  };
  R('callArg', (ctx, a) => (ctx.callArg ? ctx.callArg(ctx.ev(a[0])) : null));
  // endThisMap(): inside a map's "to": removes that map status (it ends itself); 1 if removed
  R('endThisMap', ctx => {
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
    const held = () => [holder];
    if (STATS.includes(s.name)) return { map: mapName(s.name), fn: perObject(s.name, held, to), held };
    return {
      map: s.name,
      held,
      fn: (c, args, prev) => {
        if (!args.length || !set(c, args[0]).includes(holder)) return prev(c, args);
        let got = false,
          v;
        const prevGet = () => (got ? v : ((got = true), (v = prev(c, args))));
        return Engine.run(s.to, {
          state: st,
          dict: d,
          controller: s.controller,
          params: Object.assign({}, s.params), // its own copy: remember in a map that acts writes to it
          prevGet,
          callArg: callArg(c, args, s.name),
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
        const maps = spellMaps(o),
          seq = maps.length ? maps[maps.length - 1].seq : o.seq; // spells gained later are newer
        for (const { sp, seq: since } of spellsOf(st, o, 'passive'))
          if (works(sp)) layers.push({ seq: since || seq, o, sp });
      }
      for (const s of z.statuses) if (s.kind === 'map') layers.push({ seq: s.seq, holder: z.key, s });
    }
    for (const o of Object.values(st.objs))
      if (o.place.at !== 'none')
        for (const s of o.statuses) if (s.kind === 'map') layers.push({ seq: s.seq, holder: o.id, s });
    // a passive works off the board too where its "in" names the place (owner 2026-12-14: King of the Swamp / Kaleido-Heart
    // in a hand or GY); its time = the object's latest move (it arrived there then)
    let arrived = null;
    for (const o of Object.values(st.objs)) {
      const w = Triggers.where(o.place);
      if (!w || w === 'board' || !(Board.isCard(o) || Board.isSummon(o))) continue;
      for (const { sp, seq } of spellsOf(st, o, 'passive')) {
        if (!sp.in || !sp.in.includes(w)) continue;
        if (!arrived) {
          arrived = {};
          for (const e of st.events) if (e.type === 'move') arrived[e.what] = e.seq;
        }
        layers.push({ seq: seq || arrived[o.id] || 0, o, sp });
      }
    }
    if (st.players)
      st.players.forEach((pl, p) => {
        for (const s of pl.statuses) if (s.kind === 'map') layers.push({ seq: s.seq, holder: p, s });
        const maps = spellMaps(pl); // a player's passives (granted): their time = the newest spellsOf map
        if (maps.length)
          for (const { sp } of spellsOf(st, pl, 'passive')) layers.push({ seq: maps[maps.length - 1].seq, p, sp });
      });
    layers.sort((x, y) => x.seq - y.seq);
    let d = Dict.BASE;
    const records = []; // one per map, oldest first: what the inspector shows (maps(st, x))
    building = st;
    try {
      for (const L of layers) {
        let entries;
        if (L.s) entries = [statusEntry(st, L.holder, L.s, d)];
        else if (L.o)
          entries = Engine.runSpell(L.sp, {
            state: st,
            dict: d,
            controller: Board.ctl(Engine.ctx({ state: st, dict: d }), L.o.id), // read below it (pure maps, owner 2026-12-05)
            self: L.o.id,
            card: { cardId: L.o.source ? L.o.source.cardId : L.o.cardId, owner: L.o.owner },
          }).results;
        else entries = Engine.runSpell(L.sp, { state: st, dict: d, controller: L.p, self: L.p }).results; // a player's passive
        entries.forEach((e, i) => {
          if (!e || typeof e !== 'object' || !e.map || !e.fn) return;
          d = Dict.extend(d, { name: e.map, fn: e.fn });
          records.push({
            seq: L.seq,
            kind: L.s ? 'status' : 'passive',
            map: e.map,
            source: L.s ? (L.s.source == null ? null : L.s.source) : L.o ? L.o.id : L.p,
            status: L.s || null, // who may know it (a secret, Board.knows)
            spell: L.sp ? L.sp.name || null : L.s.spell || null,
            desc: L.sp ? (L.sp.desc && L.sp.desc.text) || null : L.s.desc || null, // owner 2026-12-19
            until: L.s ? L.s.until || null : null,
            tree: L.s ? L.s.to : (L.sp.effect || [])[i],
            held: e.held || (() => []),
            dict: d, // the dictionary once this map is folded in ("after")
          });
        });
      }
    } finally {
      building = null;
    }
    cache.set(st, { ver: st.ver, dict: d, records });
    return d;
  }
  // ---- what the inspector shows (owner 2026-12-16): maps(st, x) = the maps of the game dictionary that hold x (an object id, a
  // zone key or a player 0 / 1), newest first: {seq, kind: passive | status, map, source, spell, until, tree, after}. tree = the
  // passive statement or the status's "to"; after = the stat once this map is folded in (power / maxHp of something that has the
  // stat), else null. A stat map on something without that stat changes nothing and is not listed. Read once per state version
  const held = new WeakMap(); // state -> {ver, by: Map x -> records}
  const STAT_OF = { power: 'power', maxHp: 'hp' };
  function maps(st, x) {
    if (!st || !st.zones) return [];
    dict(st);
    let h = held.get(st);
    if (!h || h.ver !== st.ver) {
      h = { ver: st.ver, by: new Map() };
      for (const r of cache.get(st).records) {
        let xs;
        try {
          xs = [...new Set([].concat(r.held() || []))];
        } catch (e) {
          xs = [];
        }
        for (const y of xs) {
          const stat = STAT_OF[r.map];
          if (stat && !hasStat(st, y, stat)) continue;
          const after = stat ? Engine.num(Engine.run([r.map, ['$v', [y]]], { state: st, dict: r.dict })) : null,
            out = {
              seq: r.seq,
              kind: r.kind,
              map: r.map,
              source: r.source,
              status: r.status,
              spell: r.spell,
              desc: r.desc,
              until: r.until,
              tree: r.tree,
              after,
            };
          if (!h.by.has(y)) h.by.set(y, []);
          h.by.get(y).unshift(out);
        }
      }
      held.set(st, h);
    }
    return h.by.get(x) || [];
  }
  // blame(st, name, holder, values) (owner 2026-12-17: a refused arrival names what refused it): the source (object id or player)
  // of the newest map of the game dictionary on "name" that holds "holder" and turned the answer from yes to no, folding the maps
  // in order; null when none did (the rule itself, or a map from a spell's own dictionary)
  function blame(st, name, holder, values) {
    if (!st || !st.zones) return null;
    dict(st);
    const c = cache.get(st);
    if (!c) return null;
    const call = d => Engine.truthy(Engine.run([name].concat(values.map(x => ['$v', x])), { state: st, dict: d }));
    let before = call(Dict.BASE),
      who = null;
    for (const r of c.records) {
      if (r.map !== name) continue;
      let xs;
      try {
        xs = [].concat(r.held() || []);
      } catch (e) {
        xs = [];
      }
      if (!xs.includes(holder)) continue;
      const now = call(r.dict);
      if (before && !now) who = { source: r.source, spell: r.spell };
      before = now;
    }
    return who;
  }
  // a function's value for x before any map (power / maxHp: printed + counters)
  const baseValue = (st, x, name) => Engine.num(Engine.run([name, ['$v', [x]]], { state: st, dict: Dict.BASE }));
  // the live game dictionary: always the dictionary of the state as it is now, so a spell that changes the board mid-way reads
  // the new passives and statuses (inline maps and capsule maps sit on top of it)
  const lives = new WeakMap();
  // canUseSpells(object) (owner 2026-12-16, Gravekeeper's Trap: "cards in your foe's GY cannot be used"): a mappable engine rule,
  // 1 by default; 0 = the object's activate spells cannot be activated and its trigger spells (and a default spell cast as a
  // trigger) do not trigger. Its passives still work (a passive deciding which passives work would read itself)
  const USABLE = () => 1,
    usableFn = new WeakMap(); // state -> {ver, f}: the rule as the game dictionary has it now
  R('canUseSpells', USABLE);
  function usable(st, o) {
    if (!st || !st.zones || !o || o.id == null) return true;
    let m = usableFn.get(st);
    if (!m || m.ver !== st.ver) usableFn.set(st, (m = { ver: st.ver, f: Dict.need(dict(st), 'canUseSpells') }));
    const f = m.f;
    if (f === USABLE) return true; // no map on it: the usual case, nothing to run
    return Engine.truthy(f(Engine.ctx({ state: st }), [['$v', [o.id]]]));
  }
  function live(st) {
    if (!st || !st.zones) return Dict.BASE;
    if (!lives.has(st)) lives.set(st, Object.freeze({ live: () => dict(st), parent: null }));
    return lives.get(st);
  }
  return {
    STATS,
    mapName,
    dict,
    maps,
    blame,
    baseValue,
    live,
    hasStat,
    spellsOf,
    workingPassives,
    spellAt,
    spellCard,
    replaced,
    spellMaps,
    grantedBy,
    spellsChanged,
    keyOf,
    usable,
  };
})();
