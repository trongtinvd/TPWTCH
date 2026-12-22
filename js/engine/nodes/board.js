// board.js (nodes) - engine: Summon nodes, move, draw, mill, sets (summons, cards, zones, adjacent, player) and board values
// (Docs/CARD_DATA.md "Nodes"). Places change only through Board (js/engine/board.js). Sets are arrays of ids: zones 'z0f2',
// summons 's1', cards 'c1'; players are 0 / 1.
(function () {
  const R = Dict.register;
  const set = (ctx, x) => {
    const v = ctx.ev(x);
    return Array.isArray(v) ? v : v == null || v === '' ? [] : [v];
  };
  const who = (ctx, w) => (w === 'me' ? ctx.controller : w === 'foe' ? 1 - ctx.controller : null);
  // a player argument (a player node or a players set): the players 0 / 1 it names, in order, once each
  const playersOf = (ctx, x) => [...new Set(set(ctx, x))].filter(p => p === 0 || p === 1);
  const touched = (ctx, x) => Targets.touch(ctx, playersOf(ctx, x)); // the players an action may touch (affects)
  // pick n of the options; the chooser is asked only when there is a real choice (ctx.choose: the UI, the bot or a test)
  // a zone to pick: asked even with one zone (cfg.askForced, owner 2026-12-15); kind 'zone' (the client's setting per kind)
  const choose = (ctx, chooser, options, n) => Targets.choose(ctx, chooser, options, n, { kind: 'zone' });
  const card = ctx => ctx.state.pool[ctx.card && ctx.card.cardId];
  // nothing in silence (owner 2026-12-22, playtest: a unit cast with a full front row went to the GY and the log only said it
  // resolved): a summon with no zone to go to leaves a noRoom note. how: row (no free zone in the player's row), zone (the zones the
  // card names are not free), support (no summon to go beneath)
  const noRoom = (ctx, id, cardId, row, how) => {
    Board.note(ctx.state, { type: 'noRoom', player: ctx.controller, what: id == null ? null : id, cardId, row, how });
    return 0;
  };
  // one summon into a zone of the set; the new id, or 0. Empty set = a zone of the controller in the summon's row (rowFor).
  // A zone set given by the card may name any zone, the foe's side and either row included (owner 2026-12-06, The Vine);
  // the summon is still controlled by the spell's controller
  function summonInto(ctx, cardId, zones, role, lesser) {
    const st = ctx.state,
      p = ctx.controller,
      c = st.pool[cardId];
    if (!c) return 0;
    const kind = c.frame === 'summonEnchantment' ? 'enchantment' : 'unit',
      row = Board.rule(ctx, 'rowFor', kind),
      named = zones.length > 0;
    const fits = k => {
      const z = st.zones[k];
      if (!z || !Board.rule(ctx, 'canUseZone', k)) return false;
      if (role === 'support') return !!z.main && (named || z.owner === p);
      if (role === 'top') return named || (z.owner === p && z.row === row); // on top of the main there, if any
      return !z.main && (named || (z.owner === p && z.row === row));
    };
    // a refused arrival asks no zone question (canArrive, owner 2026-12-16)
    if (role !== 'support' && !Board.mayArrive(ctx, p, lesser ? null : ctx.self, cardId)) return 0;
    const options = (named ? zones : Object.keys(st.zones)).filter(fits);
    if (!options.length)
      return noRoom(
        ctx,
        lesser ? null : ctx.self,
        cardId,
        row,
        role === 'support' ? 'support' : named ? 'zone' : 'row'
      );
    const [zone] = choose(ctx, p, options, 1);
    // not lesser: the card whose spell runs (ctx.self) goes onto the board itself (the summon rule, owner 2026-12-13)
    return (
      Board.summon(
        ctx,
        cardId,
        ctx.card ? ctx.card.owner : p,
        p,
        zone,
        role,
        lesser,
        named,
        lesser ? null : ctx.self
      ) || 0
    );
  }
  const own = (ctx, frames) => {
    const c = card(ctx);
    return c && frames.includes(c.frame) && !c.token ? c.id : null;
  };
  // summonAs(player, cardId): what a unit summon of that player makes; base = the card itself. A passiveMap gives another
  // card id (Draconic Visitor: a Dragon). Any other id is summoned as a Lesser Summon of it (a token frame, owner 2026-12-12)
  R('summonAs', (ctx, a) => ctx.ev(a[1]));
  const unitInto = (ctx, id, zones, role, lesser) => {
    const as = Board.rule(ctx, 'summonAs', [ctx.controller], id),
      c = typeof as === 'string' && as !== id ? ctx.state.pool[as] : null;
    return c && c.frame === 'summonUnit'
      ? summonInto(ctx, as, zones, role, true)
      : summonInto(ctx, id, zones, role, lesser);
  };
  R('summonUnit', (ctx, a) => {
    const id = own(ctx, ['summonUnit', 'extraDeckUnit']);
    return id ? unitInto(ctx, id, set(ctx, a[0]), a[1] || 'main', false) : 0;
  });
  R('summonEnchantment', (ctx, a) => {
    const id = own(ctx, ['summonEnchantment']);
    return id ? summonInto(ctx, id, set(ctx, a[0]), a[1] || 'main', false) : 0;
  });
  // a token frame, or a non-token card of the same frame (a Lesser copy of it: P4, owner 2026-12-05)
  const lesser = frame => (ctx, a) => {
    const id = ctx.ev(a[0]),
      c = ctx.state.pool[id];
    return c && c.frame === frame ? summonInto(ctx, id, set(ctx, a[1]), 'main', true) : 0;
  };
  // name (optional, owner 2026-12-12: amass X): the new Lesser Summon is printed with this name instead of its card's. Not when
  // summonAs made something else instead (that one keeps its own name)
  R('summonLesserUnit', (ctx, a) => {
    const id = ctx.ev(a[0]),
      st = ctx.state,
      c = st.pool[id],
      given = a[2] == null ? '' : ctx.ev(a[2]),
      name = given && !Array.isArray(given) ? String(given) : ''; // a set of objects is no name
    if (!c || c.frame !== 'summonUnit') return 0;
    const s = unitInto(ctx, id, set(ctx, a[1]), 'main', true),
      o = s && st.objs[s];
    if (o && name && o.source.cardId === id) {
      o.printed.name = name;
      st.ver++;
    }
    return s;
  });
  R('summonLesserEnchantment', lesser('summonEnchantment'));
  // summonLesserCopy(what) (owner 2026-12-22, Duplicate): a Lesser Summon of each object's card (a unit, enchantment or extra deck
  // unit), as printed, in an empty zone of its row the controller picks. 1 if any was made
  R('summonLesserCopy', (ctx, a) => {
    const st = ctx.state;
    let k = 0;
    for (const x of set(ctx, a[0])) {
      const o = Board.obj(st, x),
        id = o && (o.cardId || (o.source && o.source.cardId)),
        c = id && st.pool[id];
      if (!c || c.frame === 'spell' || c.frame === 'character') continue;
      if (c.frame === 'summonEnchantment' ? summonInto(ctx, id, [], 'main', true) : unitInto(ctx, id, [], 'main', true))
        k = 1;
    }
    return k;
  });
  // move: 1 if anything moved (summons and cards; the stack is not a move target of a card text; extra: extra deck units only)
  const MOVE_TO = ['gy', 'hand', 'deckTop', 'deckBottom', 'exile', 'exileFaceDown', 'board', 'extra'];
  // to board: a unit, enchantment or extra deck unit card from any pile (not the stack) is summoned (owner 2026-12-13: any arrival
  // on the board is a summon) as a main summon of the spell's controller, in an empty usable zone of its row (rowFor) the
  // controller picks; summons already on the board and spell cards do nothing
  function revive(ctx, id) {
    const st = ctx.state,
      o = Board.obj(st, id),
      p = ctx.controller;
    if (!Board.summonable(st, o) || o.place.at === 'stack' || (p !== 0 && p !== 1)) return 0;
    if (!Board.mayArrive(ctx, p, id)) return 0; // canArrive: no zone question first
    const kind = st.pool[o.cardId].frame === 'summonEnchantment' ? 'enchantment' : 'unit',
      row = Board.rule(ctx, 'rowFor', kind),
      options = Object.keys(st.zones).filter(k => {
        const z = st.zones[k];
        return z.owner === p && z.row === row && !z.main && Board.rule(ctx, 'canUseZone', k);
      });
    if (!options.length) return noRoom(ctx, id, o.cardId, row, 'row');
    const [zone] = choose(ctx, p, options, 1);
    if (!options.includes(zone)) return 0;
    const was = o.controller;
    o.controller = p;
    delete o.cast; // not summoned by a cast: no materials (materialsOf reads the latest summon)
    if (!Board.place(ctx, id, zone, 'main', 'effect')) return ((o.controller = was), 0);
    o.controller = p;
    return 1;
  }
  R('move', (ctx, a) => {
    const to = ctx.ev(a[1]);
    if (!MOVE_TO.includes(to)) return 0;
    if (to === 'board') {
      let k = 0;
      for (const id of Targets.touch(ctx, set(ctx, a[0]))) k += revive(ctx, id);
      return k ? 1 : 0;
    }
    // materials picked by this spell: their move is marked (fusion.js); the supports first (a main takes its supports along)
    const mats = (ctx.job && ctx.job.materials) || {},
      late = id => +(mats[id] != null && (Board.obj(ctx.state, id) || { place: {} }).place.role === 'main');
    let n = 0;
    for (const id of Targets.touch(ctx, set(ctx, a[0])).sort((x, y) => late(x) - late(y))) {
      n += Board.move(
        ctx,
        id,
        to,
        'effect',
        mats[id] != null ? { as: 'material', pays: mats[id], job: ctx.job.id } : undefined
      );
      delete mats[id];
    }
    return n ? 1 : 0;
  });
  // draw / mill: the top n cards of each player's deck, one move each (as: draw / mill); 1 if any card moved, fewer if the deck runs short
  const fromTop = (to, as) => (ctx, a) => {
    const n = Math.floor(Engine.num(ctx.ev(a[1])));
    let k = 0;
    for (const p of touched(ctx, a[0])) k += Board.fromTop(ctx, p, n, to, as);
    return k ? 1 : 0;
  };
  R('draw', fromTop('hand', 'draw'));
  // discard: each player picks n cards of their hand (all of them if fewer) and puts them in the GY together, one move each
  // (as: discard). 1 if any card moved
  R('discard', (ctx, a) => {
    const st = ctx.state,
      n = Math.floor(Engine.num(ctx.ev(a[1])));
    let k = 0;
    for (const p of touched(ctx, a[0])) {
      if (n < 1) continue;
      const ids = Targets.choose(
        ctx,
        p,
        st.hand[p].filter(id => Board.isCard(st.objs[id])),
        n,
        // owner 2026-12-17 (playtest, Tearlaments Heartbeat): the question said nothing about what it was for
        { kind: 'pick', prompt: 'Discard ' + n + ' card' + (n === 1 ? '' : 's') + ' from your hand' }
      );
      for (const id of ids) k += Board.move(ctx, id, 'gy', 'effect', 'discard');
    }
    return k ? 1 : 0;
  });
  R('shuffle', (ctx, a) => {
    let k = 0;
    for (const p of touched(ctx, a[0])) k += Board.shuffle(ctx, p);
    return k ? 1 : 0;
  });
  // nthOldest(set, n): the object at position n, oldest = 1 (Board.byAge); out of range = empty
  R('nthOldest', (ctx, a) => {
    const xs = Board.byAge(ctx.state, [...new Set(set(ctx, a[0]))]),
      n = Math.floor(Engine.num(ctx.ev(a[1])));
    return n >= 1 && n <= xs.length ? [xs[n - 1]] : [];
  });
  // isFaceDown(what) (owner 2026-12-22): every object is a card exiled face down
  R('isFaceDown', (ctx, a) => {
    const xs = set(ctx, a[0]);
    return xs.length && xs.every(x => ((Board.obj(ctx.state, x) || {}).place || {}).down) ? 1 : 0;
  });
  // stackPos(what): the first object's position on the stack, bottom = 1; -1 if it is not there
  R('stackPos', (ctx, a) => {
    const [x] = set(ctx, a[0]),
      o = Board.obj(ctx.state, x);
    return o && o.place.at === 'stack' ? Board.age(ctx.state, x) : -1;
  });
  // stackObjects(kind): what is on the stack (top first): spell = cards, ability = activated abilities (10b), trigger (10c), attack (10d)
  R('stackObjects', (ctx, a) => {
    const kind = ctx.ev(a[0]),
      st = ctx.state,
      kindOf = id => (Board.isCard(st.objs[id]) || st.objs[id].copy ? 'spell' : st.objs[id].type);
    return st.stack.filter(id => kind === 'any' || kindOf(id) === kind);
  });
  R('mill', fromTop('gy', 'mill'));
  R('player', (ctx, a) => {
    const w = ctx.ev(a[0]),
      t = ctx.state && ctx.state.turn; // active / nonActive need the turn (later step): null until then
    if (w === 'active' || w === 'nonActive') return t ? (w === 'active' ? t.player : 1 - t.player) : null;
    return who(ctx, w);
  });
  // players(who): me / foe / any (you first) as a set of players (Patch70)
  R('players', (ctx, a) => {
    const w = ctx.ev(a[0]);
    return w === 'any' ? [ctx.controller, 1 - ctx.controller] : [who(ctx, w)].filter(p => p === 0 || p === 1);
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
      role = ctx.ev(a[1]);
    return zonesInOrder(st)
      .flatMap(k => summonsIn(st, k))
      .filter(id => {
        const o = st.objs[id];
        if (!Board.isSummon(o)) return false; // a plain card put beneath a summon
        if (p != null && Board.ctl(ctx, id) !== p) return false;
        if (role === 'main' || role === 'support') return o.place.role === role;
        return role === 'lesser' ? o.lesser : true;
      });
  });
  // the cards in the players' pile (hand, deck top first, gy, exile, extra); never summons
  R('cards', (ctx, a) => {
    const st = ctx.state,
      pile = ctx.ev(a[1]);
    if (!Board.PILES.includes(pile)) return [];
    return playersOf(ctx, a[0]).flatMap(p => st[pile][p].filter(id => Board.isCard(st.objs[id])));
  });
  // count(set): how many objects (each once)
  R('count', (ctx, a) => new Set(set(ctx, a[0])).size);
  R('zones', (ctx, a) => {
    const st = ctx.state,
      p = who(ctx, ctx.ev(a[0])),
      row = ctx.ev(a[1]),
      state = ctx.ev(a[2]);
    return zonesInOrder(st).filter(k => {
      const z = st.zones[k];
      return (
        (p == null || z.owner === p) &&
        (row === 'any' || z.row === row) &&
        (state === 'any' || !z.main === (state === 'empty'))
      );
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
  R(
    'isSummon',
    every((st, o) => Board.isSummon(o))
  );
  R(
    'isLesser',
    every((st, o) => Board.isSummon(o) && o.lesser)
  );
  R(
    'isUnit',
    every((st, o) => Board.isSummon(o) && o.printed.kind === 'unit')
  );
  // isFrame(what, frame): every object is a card of that frame (spell, summonUnit, summonEnchantment, extraDeckUnit); a summoned
  // card is still that card (the summon rule, owner 2026-12-13), a Lesser Summon is no card
  R(
    'isFrame',
    every(
      (st, o, x, ctx, a) => (Board.isCard(o) || (Board.isSummon(o) && !o.lesser)) && o.printed.frame === ctx.ev(a[1])
    )
  );
  R(
    'isEnchantment',
    every((st, o) => Board.isSummon(o) && o.printed.kind === 'enchantment')
  );
  R(
    'isIn',
    every((st, o, x, ctx, a) => !!o && o.place.at === ctx.ev(a[1]))
  );
  const zoneOf = (ctx, a) => {
    const st = ctx.state,
      x = set(ctx, a[0])[0];
    if (Board.isZone(st, x)) return st.zones[x];
    let o = Board.obj(st, x);
    // an attack on the stack: where its attacker stands, or stood (Shieldguard: the column under attack)
    if (o && o.type === 'attack') {
      const src = st.objs[o.source];
      if (Board.onBoard(src) && src.place.role === 'main') o = src;
      else return (o.stackObj && st.zones[o.stackObj.zone]) || null;
    }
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
  // ---- stage 8, control and shift (owner 2026-12-05)
  // shift(what, zone, mode): the first main summon of "what" (and its supports) to an adjacent zone (Board.shiftOptions: mode
  // horizontal / vertical / all, default all; any row; no main; usable); zone = the allowed zones (empty = any). The spell's
  // controller picks. 1 / 0 (an unknown mode: 0)
  R('shift', (ctx, a) => {
    const st = ctx.state,
      o = Targets.touch(ctx, set(ctx, a[0]))
        .map(x => Board.obj(st, x))
        .find(x => Board.isSummon(x) && Board.onBoard(x));
    if (!o || o.place.role !== 'main') return 0;
    const options = Board.shiftOptions(ctx, o.id, set(ctx, a[1]), a.length > 2 ? ctx.ev(a[2]) : null);
    if (!options || !options.length) return 0;
    const [zone] = choose(ctx, ctx.controller, options, 1);
    return options.includes(zone) ? Board.shiftPile(ctx, o.id, zone) : 0;
  });
  // gainControl(what, who, until): a `controller` map status on each summon on the board not already controlled by that player
  // (pure map: newest wins; it ends when the summon leaves the board, or at until). The summon stays in its zone. 1 / 0
  R('gainControl', (ctx, a) => {
    const st = ctx.state,
      p = playersOf(ctx, a[1])[0],
      until = ctx.ev(a[2]) || 'leaves';
    if (p == null) return 0;
    const ids = set(ctx, a[0]).filter(
      x => Board.isSummon(Board.obj(st, x)) && Board.onBoard(Board.obj(st, x)) && Board.ctl(ctx, x) !== p
    );
    if (!ids.length) return 0;
    return Dict.need(Dict.BASE, 'addMap')(ctx, [['$v', ids], 'controller', ['$v', p], until]);
  });
  // zoneOf(what): the zones the objects stand in (summons on the board; zones are their own zone), each once
  R('zoneOf', (ctx, a) => {
    const st = ctx.state,
      out = [];
    for (const x of set(ctx, a[0])) {
      const o = Board.obj(st, x),
        k = Board.isZone(st, x) ? x : Board.onBoard(o) ? o.place.zone : null;
      if (k && !out.includes(k)) out.push(k);
    }
    return out;
  });
  // summonsIn(zones, role): the summons standing in those zones (main / support / all: the main first, then its supports)
  R('summonsIn', (ctx, a) => {
    const st = ctx.state,
      role = ctx.ev(a[1]) || 'all',
      out = [];
    for (const k of set(ctx, a[0]).filter(x => Board.isZone(st, x))) {
      const z = st.zones[k];
      if (z.main && role !== 'support') out.push(z.main);
      if (role !== 'main') out.push(...z.supports);
    }
    return out;
  });
  // summonedOnTopOf(what): the summon each one was summoned on top of when it last entered (role top), from the game's events
  R('summonedOnTopOf', (ctx, a) => {
    const st = ctx.state;
    return set(ctx, a[0]).flatMap(x => {
      const e = Board.lastMove(st, x, m => m.from.at !== 'board' && m.to.at === 'board');
      return e && e.over ? [e.over] : [];
    });
  });
  // putBeneath(what, summon) (owner 2026-12-17, Time Thief / AA-ZEUS): each object goes beneath that main summon (Board.beneath). The
  // count that went there
  R('putBeneath', (ctx, a) => {
    const st = ctx.state,
      m = set(ctx, a[1]).find(x => {
        const o = Board.obj(st, x);
        return Board.isSummon(o) && Board.onBoard(o) && o.place.role === 'main';
      });
    if (!m) return 0;
    // materials picked by this spell (Time Thief, Bagooska: picked at resolution): their move is marked, and the card's cast gets
    // the job, so materialsOf reads them (owner 2026-12-17)
    const mats = (ctx.job && ctx.job.materials) || {};
    const k = Targets.touch(ctx, set(ctx, a[0])).reduce(
      (n, x) =>
        n + Board.beneath(ctx, x, m, mats[x] != null ? { as: 'material', pays: mats[x], job: ctx.job.id } : null),
      0
    );
    const o = Board.obj(st, m);
    if (o && ctx.job && st.events.some(e => e.as === 'material' && e.job === ctx.job.id && e.pays === m))
      o.castJob = ctx.job.id;
    return k;
  });
  // riseToMain(what): supports become the main of their zone, if it has none. 1 / 0
  R('riseToMain', (ctx, a) => Targets.touch(ctx, set(ctx, a[0])).reduce((k, x) => (Board.rise(ctx, x) ? 1 : k), 0));
  // lastPower(what): power now; off the board, the power each one had when it left it (the sum)
  R('lastPower', (ctx, a) => {
    const st = ctx.state;
    return set(ctx, a[0]).reduce((s, x) => {
      const o = Board.obj(st, x);
      if (!o || (!Board.isSummon(o) && !Board.isCard(o))) return s; // a summoned card that left is a card again (owner 2026-12-13)
      if (Board.onBoard(o)) return s + ctx.ev(['power', ['$v', x]]);
      const e = Board.lastMove(st, x, m => m.from.at === 'board' && m.to.at !== 'board');
      return s + ((e && e.power) || 0);
    }, 0);
  });
  // closestZones(from, set): the zones of the set nearest to "from" (a zone, or a summon's zone) on the grid; ties: all, in set order
  R('closestZones', (ctx, a) => {
    const st = ctx.state,
      x = set(ctx, a[0])[0],
      o = Board.obj(st, x),
      from = Board.isZone(st, x) ? x : Board.onBoard(o) ? o.place.zone : null;
    if (!from) return [];
    const zs = set(ctx, a[1]).filter(k => Board.isZone(st, k));
    const best = Math.min(...zs.map(k => Board.distance(st, from, k)));
    return zs.filter(k => Board.distance(st, from, k) === best);
  });
  // name(what): the first object's printed name ('' for none); a map (rename) changes it
  R('name', (ctx, a) => {
    const o = Board.obj(ctx.state, set(ctx, a[0])[0]);
    return (o && o.printed && o.printed.name) || '';
  });
  // mentions(what, name): 1 if one of the objects' cards has that text written in its spells (owner 2026-12-16, Keldo: "a card that
  // mentions Exchange of the Spirit" looks inside the spell nodes, not at types). The pool cards have their capsules and checks
  // inlined, so the texts they pass count too; the card's own name and the written descriptions do not
  const SKIP_KEYS = ['name', 'desc', 'matDesc', 'kind', 'speed', 'in'];
  function hasText(x, t) {
    if (x === t) return true;
    if (Array.isArray(x)) return x.some(y => hasText(y, t));
    if (x && typeof x === 'object') return Object.keys(x).some(k => !SKIP_KEYS.includes(k) && hasText(x[k], t));
    return false;
  }
  const mentionCache = new WeakMap(); // pool card -> {text: 0 / 1}
  R('mentions', (ctx, a) => {
    const t = String(ctx.ev(a[1]));
    for (const id of set(ctx, a[0])) {
      const o = Board.obj(ctx.state, id),
        c = o && ctx.state.pool[o.cardId || (o.source && o.source.cardId)];
      if (!c) continue;
      if (!mentionCache.has(c)) mentionCache.set(c, {});
      const m = mentionCache.get(c);
      if (!(t in m))
        m[t] = [c.defaultSpell, c.summonRule]
          .concat(c.activate || [], c.trigger || [], c.passive || [])
          .some(sp => sp && hasText(sp, t));
      if (m[t]) return 1;
    }
    return 0;
  });
  // hasType(what, type): 1 if every object has the type (none = 0). Any case; with the type tree (the loader's typeKeys, from the
  // type vocabularies) a type also counts as its other names and every group above it: a Dog has type "Mammal" (owner 2026-12-12)
  R('hasType', (ctx, a) => {
    const ids = set(ctx, a[0]),
      type = String(ctx.ev(a[1])).toLowerCase(),
      has = x => {
        const o = Board.obj(ctx.state, x),
          c = o && o.printed && ctx.state.pool[o.cardId || (o.source && o.source.cardId)];
        if (!o || !o.printed) return false;
        if (type === 'summoned' && Board.isSummon(o)) return true; // the summon rule (owner 2026-12-13)
        if ((c && c.typeKeys ? c.typeKeys : o.printed.types.map(t => t.toLowerCase())).includes(type)) return true;
        return Dict.mapped(ctx.dict, 'typesOf') && typesNow(ctx, x).includes(type); // a type gained through a typesOf map (Mudragon)
      };
    return ids.length && ids.every(has) ? 1 : 0;
  });
  // typesOf(what) (owner 2026-12-17, Mudragon): the printed types of the objects, each once, as written; a mappable function (a
  // map gives a type: union(previousValue(), "Aqua")). typesNow = the types now through the dictionary, lowercase, never "summoned"
  R('typesOf', (ctx, a) => {
    const out = [];
    for (const x of set(ctx, a[0])) {
      const o = Board.obj(ctx.state, x);
      for (const t of (o && o.printed && o.printed.types) || []) if (!out.includes(t)) out.push(t);
    }
    return out;
  });
  const typesNow = (ctx, x) =>
    []
      .concat(ctx.ev(['typesOf', ['$v', [x]]]) || [])
      .map(t => String(t).toLowerCase())
      .filter(t => t && t !== 'summoned');
  // sharesType(what, with): 1 if every object of "what" has a type now in common with some object of "with" (exact names, any
  // case; no type tree, never "summoned"); none = 0. sharesType(x, x) = x has a type
  R('sharesType', (ctx, a) => {
    const ids = set(ctx, a[0]),
      other = new Set(set(ctx, a[1]).flatMap(y => typesNow(ctx, y)));
    return ids.length && ids.every(x => typesNow(ctx, x).some(t => other.has(t))) ? 1 : 0;
  });
  R('owner', player('owner'));
  R('controller', player('controller'));
})();
