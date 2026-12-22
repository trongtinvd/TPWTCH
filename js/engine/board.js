// board.js - engine, stage 2 (Board): zones, Summon objects, card objects, piles, places and onMove (Docs/RULES.md "Board model").
// The only writer of places: every place change (summons and cards) goes through moveTo and records one move event. Rules a card may change (canUseZone, rowFor, whenMainLeaves,
// adjacent) are dictionary functions, asked through rule(); the base meanings are registered here.
const Board = (function () {
  const ROWS = ['front', 'back'];
  const zoneKey = (owner, row, column) => 'z' + owner + row[0] + column;
  // piles per player (top first for the deck, oldest first for the others); the stack is shared, top first
  const PILES = ['hand', 'deck', 'extra', 'gy', 'exile'];
  // pool = the loader's frozen cards (id -> card): the printed values of summons and the token frames of Lesser Summons
  // cfg: {life, seed} (the starting life, 20 by default; the seed of every random result, 1 by default)
  function newState(pool, cfg) {
    const zones = {};
    for (const owner of [0, 1])
      for (const row of ROWS)
        for (let column = 0; column < 5; column++)
          zones[zoneKey(owner, row, column)] = {
            key: zoneKey(owner, row, column),
            owner,
            row,
            column,
            main: null,
            supports: [], // top first
            statuses: [],
            spells: [], // spells granted to the zone by other spells
          };
    const st = {
      ver: 0,
      seq: 0,
      nextId: 1,
      nextCard: 1,
      pool: pool || {},
      zones,
      objs: {},
      stack: [],
      events: [],
      pending: [],
    };
    // no life default here (owner 2026-12-19 fix): a game that gives none plays its avatars' life (js/engine/turn.js), else 20
    st.cfg = Object.assign({ seed: 1 }, cfg);
    st.rng = st.cfg.seed >>> 0; // the seeded random generator's state (a plain number, so the state stays JSON)
    st.players = [{ statuses: [] }, { statuses: [] }]; // life, damage and paid statuses (js/engine/damage.js)
    st.result = null; // {winner: 0 / 1 / null (draw), why}, set once
    for (const p of PILES) st[p] = [[], []];
    return st;
  }
  const touch = st => st.ver++;
  const isZone = (st, x) => typeof x === 'string' && !!st.zones[x];
  const obj = (st, x) => (typeof x === 'string' && st.objs[x]) || null;
  const onBoard = o => !!o && o.place.at === 'board';
  const suppressed = (st, id) => {
    const o = obj(st, id);
    return !o || o.place.at !== 'board' || o.place.role !== 'main';
  };
  const isCard = o => !!o && o.type === 'card';
  const isSummon = o => !!o && o.type === 'summon';
  const placeName = pl => (pl.at === 'board' ? pl.zone + ' ' + pl.role : pl.end ? pl.at + ' ' + pl.end : pl.at);
  const pileOf = (st, o, at) => (at === 'stack' ? st.stack : PILES.includes(at) ? st[at][o.owner] : null);
  // a rule a map can change: the current dictionary's meaning, values passed as they are (not cached: some rules act)
  const rule = (ctx, name, ...values) =>
    Dict.need(ctx.dict || Dict.BASE, name)(
      ctx,
      values.map(v => ['$v', v])
    );
  const gameDict = st => (typeof Stats !== 'undefined' ? Stats.live(st) : Dict.BASE); // board passives and map statuses
  const baseCtx = (st, dict) => Engine.withDict({ state: st, params: {} }, dict || gameDict(st));

  // take the object out of where it is now (no event)
  function lift(st, o) {
    const pl = o.place;
    if (pl.at === 'board') {
      const z = st.zones[pl.zone];
      if (pl.role === 'main') z.main = null;
      else z.supports = z.supports.filter(x => x !== o.id);
    } else {
      const pile = pileOf(st, o, pl.at);
      const i = pile ? pile.indexOf(o.id) : -1;
      if (i >= 0) pile.splice(i, 1);
    }
  }
  // put the object into a pile: the deck by its end (top = first), the stack on top, the others at the end (newest last)
  function drop(st, o, to) {
    const pile = pileOf(st, o, to.at);
    if (to.at === 'stack' || (to.at === 'deck' && to.end !== 'bottom')) pile.unshift(o.id);
    else pile.push(o.id);
  }
  // the one place change. to: {at: board, zone, role} | {at: gy / exile / hand / extra / stack} | {at: deck, end: top / bottom} |
  // {at: none} (vanished). by: rule / effect / cost / setup. as: what the move was (draw, mill, cast), kept on the event;
  // an object = several fields to keep on it ({as, over})
  // Triggers (stage 7) match each move twice: before it (look-back) and after it. pre = an event made by prepare whose
  // "before" look is already done (a batch, moveAll)
  const T = () => (typeof Triggers !== 'undefined' ? Triggers : null);
  function prepare(st, o, to, by, as) {
    if (o.lesser && to.at !== 'board') to = { at: 'none' }; // a Lesser Summon only exists on the board
    const ev = { type: 'move', what: o.id, from: o.place, to, by, seq: ++st.seq };
    if (as) Object.assign(ev, typeof as === 'string' ? { as } : as);
    // what it was when it moved (a summoned card turns back into a card when it leaves the board: history reads the event)
    if (isSummon(o)) Object.assign(ev, { summon: 1, kind: o.printed.kind });
    // an arrival on the board (a summon, owner 2026-12-13): the player it arrives for (history summons)
    if (to.at === 'board' && o.place.at !== 'board' && ev.player == null) ev.player = o.controller;
    // a main unit leaving the board: its power as it last was (lastPower: Retaliate after its death, Q24)
    if (isSummon(o) && o.printed.kind === 'unit' && o.place.role === 'main' && to.at !== 'board')
      ev.power = Engine.run(['power', ['$v', o.id]], { state: st });
    return ev;
  }
  function moveTo(ctx, o, to, by, as, pre) {
    // a move made while a spell's cost is being paid is logged as a cost (owner 2026-12-14: history tells a cost from an effect)
    if (by === 'effect' && ctx.paying) by = 'cost';
    // only a unit, enchantment or extra deck unit card can be summoned, whichever way it would reach the board (owner 2026-12-13);
    // any other card can only be put beneath a main summon, as a plain card (owner 2026-12-17, Time Thief: putBeneath)
    if (to.at === 'board' && isCard(o) && !summonable(ctx.state, o) && !(to.role === 'support' && from0(o) !== null))
      return 0;
    const st = ctx.state,
      ev = pre || prepare(st, o, to, by, as),
      from = o.place,
      wasMain = from.at === 'board' && from.role === 'main';
    to = ev.to;
    // look-back: what "the main left" means is looked up while the main is still there, so its own passive counts (Shieldguard)
    const whenMainLeaves =
      wasMain && ev.as !== 'shift' && !(to.at === 'board' && to.zone === from.zone)
        ? Dict.need(ctx.dict || Dict.BASE, 'whenMainLeaves')
        : null; // a shift takes its supports along
    if (!pre && T()) T().before(st, ev);
    const passivesBefore = Stats.workingPassives(st, o),
      mapsBefore = o.statuses.filter(s => s.kind === 'map');
    lift(st, o);
    // leaving the board ends every status; so does entering it: a card enters the board fresh, without the maps and counters it
    // got on the stack or in a pile (owner 2026-12-13, after review)
    if ((from.at === 'board') !== (to.at === 'board')) o.statuses = [];
    else if (isCard(o)) {
      // a card's status lives in its place, unless it keeps (RULES Statuses); what it got on the stack ends when it leaves the
      // stack (countered: owner 2026-12-13)
      const since = from.at === 'stack' ? o.stackSince : null;
      o.statuses = o.statuses.filter(s => s.keep && !(since != null && s.seq > since));
    }
    if (to.at === 'stack') o.stackSince = ev.seq;
    else delete o.stackSince;
    // each time a card goes into a deck it is shuffled in anew (owner 2026-12-13): the seats that cannot see it get a new stub id
    // for it (js/engine/view.js), so a card known before can not be followed through the deck
    if (to.at === 'deck' && from.at !== 'deck') o.deckIn = (o.deckIn || 0) + 1;
    // the summon rule (owner 2026-12-13): a card arriving on the board is summoned (same object, same id); a summoned card
    // leaving it is a plain card again, under its owner's control
    if (isCard(o) && to.at === 'board' && summonable(st, o)) becomeSummon(st, o);
    else if (isSummon(o) && !o.lesser && from.at === 'board' && to.at !== 'board') becomeCard(st, o);
    if (to.at === 'board') {
      const z = st.zones[to.zone];
      if (to.role === 'main') z.main = o.id;
      else z.supports.unshift(o.id);
    } else if (to.at !== 'none') drop(st, o, to);
    o.place = to.at === 'deck' ? { at: 'deck' } : to;
    touch(st);
    // what the move started or ended (owner 2026-12-17: the log shows every change): maps that ended with it, passives that
    // started or stopped working
    const kept = new Set(o.statuses),
      dropped = mapsBefore
        .filter(s => !kept.has(s))
        .map(s => {
          const r = secretOf(st, s);
          return Object.assign({ map: s.name, source: s.source }, r && r.open ? { secret: r.by } : null);
        });
    if (dropped.length) ev.mapsEnded = dropped;
    const passivesAfter = Stats.workingPassives(st, o),
      on = passivesAfter.filter(x => !passivesBefore.includes(x)),
      off = passivesBefore.filter(x => !passivesAfter.includes(x));
    if (on.length) ev.passivesOn = on;
    if (off.length) ev.passivesOff = off;
    st.events.push(stamp(st, ev));
    if (T()) T().after(st, ev);
    if (whenMainLeaves) whenMainLeaves(ctx, [['$v', [o.id, from.zone]]]);
    return 1;
  }
  const from0 = o => (o.place.at === 'stack' || o.place.at === 'none' ? null : o.place.at);
  // the main a summon on top covers: a material picked by this spell (Time Thief on a material's zone) is marked as one
  const coverAs = (ctx, id) => {
    const m = ctx.job && ctx.job.materials && ctx.job.materials[id];
    return m != null ? { as: 'material', pays: m, job: ctx.job.id, cover: 1 } : 'cover';
  };
  // putBeneath (owner 2026-12-17, Time Thief / AA-ZEUS): an object goes beneath a main summon as a support, on top of its supports.
  // A card from a pile: a unit / enchantment / extra deck unit card is summoned there (not asked canArrive: a support), any other card
  // lies there as a plain card (no stats, no HP, never rises; to its owner's pile when the main leaves). A summon from the board
  // brings its own supports along (they go first, so they stay beneath it). Not the main itself, not what already lies beneath it,
  // nothing on the stack. 1 if it went there
  function beneath(ctx, id, mainId, as) {
    const st = ctx.state,
      o = obj(st, id),
      m = obj(st, mainId);
    if (!o || !m || o === m || !isSummon(m) || !onBoard(m) || m.place.role !== 'main' || from0(o) === null) return 0;
    if (!isCard(o) && !isSummon(o)) return 0;
    const zone = m.place.zone,
      to = () => ({ at: 'board', zone, role: 'support' });
    if (onBoard(o) && o.place.zone === zone) return 0;
    if (onBoard(o) && o.place.role === 'main')
      for (const s of st.zones[o.place.zone].supports.slice().reverse())
        moveTo(ctx, st.objs[s], to(), 'effect', 'beneath');
    return moveTo(ctx, o, to(), 'effect', as || 'beneath');
  }
  // the summon side of a card: its printed stats (kind, power, HP) and the "summoned" type; the card side: its card values only
  function becomeSummon(st, o) {
    const c = st.pool[o.cardId] || {},
      kind = c.frame === 'summonEnchantment' ? 'enchantment' : 'unit';
    o.type = 'summon';
    o.source = { cardId: o.cardId };
    o.lesser = false;
    o.printed = Object.assign({}, o.printed, {
      kind,
      power: kind === 'unit' ? c.summonPower : null,
      hp: c.summonHp,
    });
    o.seq = st.seq;
  }
  function becomeCard(st, o) {
    const c = st.pool[o.cardId] || {};
    o.type = 'card';
    delete o.source;
    delete o.lesser;
    delete o.seq;
    o.controller = o.owner;
    o.printed = { name: c.name, types: c.types || [], art: c.art || '', frame: c.frame };
  }
  // a card that can be summoned (a unit, an enchantment, an extra deck unit; not a token frame)
  const summonable = (st, o) => {
    const c = isCard(o) && st.pool[o.cardId];
    return !!c && !c.token && ['summonUnit', 'summonEnchantment', 'extraDeckUnit'].includes(c.frame);
  };
  // a summon somewhere on the board. Role main: the zone has no main. Role support: the zone has a main (goes on top of the supports).
  function canStand(ctx, o, zoneKey, role) {
    const z = ctx.state.zones[zoneKey];
    if (!z || !rule(ctx, 'canUseZone', zoneKey)) return false;
    if (role === 'main' ? z.main : !z.main || z.main === o.id) return false;
    return true;
  }
  // canArrive(player, object) (owner 2026-12-16, El Shaddoll Winda): can a main summon arrive on the board for that player (1 by
  // default; a passiveMap on the player changes it). Asked by every arrival as a main summon (summons, Lesser Summons, a move to the
  // board, a summon on top); supports and cards put beneath are not asked. The object is none for a Lesser Summon not made yet
  // a refusal leaves an arrivalRefused note naming the card whose map refused it (owner 2026-12-17: not a silent failure; the
  // board flashes that card): what = the card (none for a Lesser Summon not made yet), source / spell = the map's owner
  const mayArrive = (ctx, player, id, cardId) => {
    if (Engine.truthy(rule(ctx, 'canArrive', [player], id == null ? [] : [id]))) return true;
    const st = ctx.state,
      by =
        typeof Stats !== 'undefined' ? Stats.blame(st, 'canArrive', player, [[player], id == null ? [] : [id]]) : null;
    const ev = note(st, {
      type: 'arrivalRefused',
      player,
      what: id == null ? null : id,
      cardId: cardId || (id != null && st.objs[id] ? st.objs[id].cardId || (st.objs[id].source || {}).cardId : null),
      source: by ? by.source : null,
      spell: by ? by.spell : null,
    });
    st.refusals = (st.refusals || []).concat([ev]).slice(-6); // the seat views show the latest (EngineView)
    return false;
  };
  function place(st, id, zone, role, by, dict) {
    const ctx = st.zones ? baseCtx(st, dict) : st; // (st, ..) from outside, or a node's ctx
    const o = obj(ctx.state, id);
    if (!o || o.place.at === 'none' || !canStand(ctx, o, zone, role)) return 0;
    if (role === 'main' && !mayArrive(ctx, o.controller, o.id)) return 0;
    return moveTo(ctx, o, { at: 'board', zone, role }, by || 'effect');
  }
  // a move destination by name: gy, exile, hand, extra, stack, deckTop, deckBottom
  const dest = to =>
    ({
      deckTop: { at: 'deck', end: 'top' },
      deckBottom: { at: 'deck', end: 'bottom' },
      exileFaceDown: { at: 'exile', down: true }, // owner 2026-12-22: only its owner sees which card it is, its spells do not work
    })[to] || { at: to };
  const DESTS = PILES.concat('deckTop', 'deckBottom', 'exileFaceDown');
  // move(what, to). A summoned card: any pile of its owner (owner 2026-12-13: it is a card; whereCardGoes decides), never the stack.
  // A Lesser Summon: any pile, it vanishes. A card: any pile of its owner, or the stack; where it really goes is the whereCardGoes
  // rule. Already there = 0. The board: the move node (js/engine/nodes/board.js)
  // canMove(x, to, source, running, player) (owner 2026-12-17, Bagooska): may an effect move x there (1 by default; a passiveMap on x
  // changes it). Asked by effect moves only (not costs, not rules such as deaths); to = the place asked for (gy, hand, deckTop ..)
  // how (owner 2026-12-22) = what the move is: 'draw', 'mill', 'discard' .., '' for a plain move
  const mayMove = (ctx, id, to, how) =>
    Engine.truthy(
      rule(
        ctx,
        'canMove',
        [id],
        to,
        ctx.self == null ? [] : ctx.self,
        ctx.resolving == null ? [] : ctx.resolving,
        ctx.controller == null ? [] : [ctx.controller],
        typeof how === 'string' ? how : (how && how.as) || ''
      )
    );
  // a card of a deck put on top or at the bottom of it (owner 2026-12-22, Stars of Raise Moon): it changes no place, so it is no move
  // (no onMove trigger, not in the history of moves); a card a seat could not follow gets a new stub id, as when it enters a deck
  function restack(ctx, o, end) {
    const st = ctx.state,
      d = st.deck[o.owner];
    d.splice(d.indexOf(o.id), 1);
    if (end === 'top') d.unshift(o.id);
    else d.push(o.id);
    o.deckIn = (o.deckIn || 0) + 1;
    touch(st);
    note(st, { type: 'restacked', what: o.id, whose: o.owner, end });
    return 1;
  }
  function move(ctx, id, to, by, as) {
    if (!ctx.ev) ctx = Engine.withDict(ctx, ctx.dict || gameDict(ctx.state)); // called from outside with a plain {state, controller}
    const o = obj(ctx.state, id);
    if (!o || o.place.at === 'none') return 0;
    if ((by || 'effect') === 'effect' && !ctx.paying && Dict.mapped(ctx.dict, 'canMove') && !mayMove(ctx, id, to, as))
      return 0;
    if (isSummon(o)) {
      if (to === 'stack' || to === 'board' || !DESTS.includes(to)) return 0;
      if (o.lesser) return moveTo(ctx, o, { at: 'none' }, by || 'effect', as);
      const d = rule(ctx, 'whereCardGoes', id, to);
      if (!d || !DESTS.includes(d)) return 0;
      return moveTo(ctx, o, dest(d), by || 'effect', as);
    }
    // an activate or trigger moved off the stack vanishes, and that counts as moved (owner 2026-12-14, Tearlaments Cryme); attacks
    // and anything else without a card: nothing to move (fuzz seed 120)
    if ((o.type === 'ability' || o.type === 'trigger') && o.place.at === 'stack' && to !== 'stack')
      return moveTo(ctx, o, { at: 'none' }, by || 'effect', as) ? 1 : 0;
    if (!isCard(o)) return 0;
    const d = rule(ctx, 'whereCardGoes', id, to);
    if (!d || !(DESTS.includes(d) || d === 'stack')) return 0;
    const t = dest(d);
    if (o.place.at === 'deck' && t.end) return restack(ctx, o, t.end);
    if (o.place.at === t.at) return 0;
    if (t.at === 'stack') o.controller = ctx.controller == null ? o.owner : ctx.controller;
    else o.controller = o.owner;
    return moveTo(ctx, o, t, by || 'effect', as);
  }
  // summons moved together (Damage.check: deaths at once): every "before" look sees the board before the whole batch
  // where a summon moved by a rule really goes (a death, a support dying with its main): whereCardGoes decides, as for any move to a
  // pile (owner 2026-12-14: Reinoheart's "exile it when it leaves the board" map holds when it dies too)
  function ruleDest(ctx, o, to) {
    const d = o.lesser ? to : rule(ctx, 'whereCardGoes', o.id, to);
    return d && d !== 'stack' && d !== 'board' ? dest(d) : { at: to };
  }
  function moveAll(ctx, ids, to, by, as) {
    if (!ctx.ev) ctx = Engine.withDict(ctx, ctx.dict || gameDict(ctx.state));
    const st = ctx.state,
      list = ids.map(id => obj(st, id)).filter(o => isSummon(o) && onBoard(o)),
      lookBack = new Map(list.map(o => [o.id, o.place])),
      evs = list.map(o => prepare(st, o, ruleDest(ctx, o, to), by, as));
    if (T()) evs.forEach(ev => T().before(st, ev, lookBack));
    let n = 0;
    list.forEach((o, i) => {
      if (o.place === evs[i].from) n += moveTo(ctx, o, evs[i].to, by, as, evs[i]); // still where it was
    });
    return n;
  }
  // shift (owner 2026-12-05): a main summon and its supports move together to another zone, same order, each with its own
  // board -> board move event (as: shift); nothing dies. Every "before" look sees the whole pile at its old place
  function shiftPile(ctx, id, zone) {
    if (!ctx.ev) ctx = Engine.withDict(ctx, ctx.dict || gameDict(ctx.state));
    const st = ctx.state,
      o = obj(st, id);
    if (!isSummon(o) || !onBoard(o) || o.place.role !== 'main' || !st.zones[zone] || zone === o.place.zone) return 0;
    const list = [o].concat(
        st.zones[o.place.zone].supports
          .slice()
          .reverse()
          .map(x => st.objs[x])
      ), // bottom support first: unshift keeps the order
      lookBack = new Map(list.map(x => [x.id, x.place])),
      evs = list.map((x, i) => prepare(st, x, { at: 'board', zone, role: i ? 'support' : 'main' }, 'effect', 'shift'));
    if (T()) evs.forEach(ev => T().before(st, ev, lookBack));
    list.forEach((x, i) => moveTo(ctx, x, evs[i].to, 'effect', 'shift', evs[i]));
    return 1;
  }
  // the zones a main summon may shift to (owner 2026-12-12): adjacent = the four zones up, down, left and right of it (Board model);
  // mode horizontal = left / right (its own row, its own side), vertical = up / down (the other row of its side, or the facing zone
  // of the other side), all (default) = the four. Any row (a unit may shift to a back zone); no main there, usable, among allowed
  // (empty = any). null = an unknown mode
  const SHIFT_MODES = ['horizontal', 'vertical', 'all'];
  function shiftOptions(ctx, id, allowed, mode) {
    if (!ctx.ev) ctx = Engine.withDict(ctx, ctx.dict || gameDict(ctx.state));
    const st = ctx.state,
      o = obj(st, id),
      m = mode == null || mode === '' ? 'all' : mode;
    if (!SHIFT_MODES.includes(m)) return null;
    if (!isSummon(o) || !onBoard(o) || o.place.role !== 'main') return [];
    const here = st.zones[o.place.zone];
    return neighbours(st, here.key).filter(k => {
      const z = st.zones[k],
        flat = gridRow(z) === gridRow(here);
      return (
        (m === 'all' || (m === 'horizontal') === flat) &&
        !z.main &&
        rule(ctx, 'canUseZone', k) &&
        (!allowed || !allowed.length || allowed.includes(k))
      );
    });
  }
  // the controller of an object, read in the dictionary of ctx (pure maps, owner 2026-12-05: a `controller` map changes it; a
  // map older than it still reads the old one). A zone: its owner. x = a ctx or a state (the game dictionary)
  function ctl(x, id) {
    const ctx = x.zones ? baseCtx(x) : x.ev ? x : Engine.ctx(x);
    return Dict.need(ctx.dict, 'controller')(ctx, [['$v', id]]);
  }
  // the grid distance of two zones (adjacent = 1, Board model)
  const distance = (st, a, b) =>
    Math.abs(gridRow(st.zones[a]) - gridRow(st.zones[b])) + Math.abs(st.zones[a].column - st.zones[b].column);
  // a card object of a pool card, put in a pile at game setup (no event). Refused (null): unknown, a token (not deckable),
  // an extra deck unit outside the extra deck, or any other frame in it
  function addCard(st, cardId, owner, pile) {
    const c = st.pool[cardId];
    if (!c || c.token || c.capsule || !PILES.includes(pile) || (pile === 'extra') !== (c.frame === 'extraDeckUnit'))
      return null;
    const o = {
      id: 'c' + st.nextCard++,
      type: 'card',
      owner,
      controller: owner,
      cardId,
      printed: { name: c.name, types: c.types || [], art: c.art || '', frame: c.frame },
      statuses: [],
      place: { at: pile },
    };
    // a spell of it works in the deck (Depth Sea Fusion): its owner always knows about it (js/engine/view.js)
    if ([].concat(c.activate || [], c.trigger || []).some(sp => (sp.in || []).includes('deck'))) o.fromDeck = true;
    st.objs[o.id] = o;
    st[pile][owner].push(o.id);
    touch(st);
    return o.id;
  }
  // the top n deck cards of a player go to a pile, one move each (draw: hand, mill: gy). The number moved
  // how (owner 2026-12-16, a log that says how the cards were drawn): 'step' (the draw step), 'action' (the Draw action) or 'effect'
  // (a spell: source = its object). A draw always leaves a summary event (deckTop), a mill only when the deck ran short (nothing
  // moved silently); the opening hand (as: deal) none
  // a draw with cards missing (the deck is empty before all n were drawn) asks the rule whenCannotDraw (owner 2026-12-22)
  function fromTop(ctx, p, n, to, as, by, how) {
    if (!ctx.ev) ctx = Engine.withDict(ctx, ctx.dict || gameDict(ctx.state)); // the debug draws
    const st = ctx.state;
    let k = 0,
      i = 0;
    for (; i < n && st.deck[p] && st.deck[p].length; i++) {
      const id = st.deck[p][0];
      if (!move(ctx, id, to, by || 'effect', as)) continue;
      k++;
      if (as === 'draw' && ctx.job) (ctx.job.drawn || (ctx.job.drawn = [])).push(id); // drawnByThis
    }
    if (n > 0 && as !== 'deal' && (as === 'draw' || k < n))
      note(st, {
        type: 'deckTop',
        who: p,
        as,
        want: n,
        got: k,
        how: how || 'effect',
        source: ctx.self == null ? null : ctx.self,
      });
    if (as === 'draw' && i < n) rule(ctx, 'whenCannotDraw', [p], n - i);
    return k;
  }
  // an event for the log only (no trigger reads it)
  function note(st, ev) {
    ev.seq = ++st.seq;
    st.events.push(stamp(st, ev));
    return ev;
  }
  // ---- the log as a debugging record (owner 2026-12-17: the log's first job is finding and reproducing bugs). Every event gets
  // cmdN = the replay step (0-based index of the accepted command) it happened in (none during setup), and parent = the seq of the
  // frame it happened inside (a spell being put on the stack, a spell resolving: Board.frame), so a log can show causes
  function stamp(st, ev) {
    if (st.cmdAt != null && ev.cmdN == null) ev.cmdN = st.cmdAt;
    if (st.frames && st.frames.length && ev.parent == null && ev.seq !== st.frames[st.frames.length - 1])
      ev.parent = st.frames[st.frames.length - 1];
    return ev;
  }
  // run fn inside a frame: ev is logged first (it gets a seq), and every event logged while fn runs has parent = that seq. A frame left
  // open by a throw (a question that must be asked first) is closed here too
  function frame(st, ev, fn) {
    note(st, ev);
    if (!st.frames) st.frames = [];
    const depth = st.frames.length;
    st.frames.push(ev.seq);
    try {
      return fn();
    } finally {
      if (st.frames) st.frames.length = Math.min(st.frames.length, depth);
    }
  }
  // a new Summon object from a pool card; enters with one move from nowhere. null if the zone cannot take it
  // anyRow: a zone named by the card (summon nodes) may be in either row (owner 2026-12-06, The Vine)
  // role top (Shieldguard, owner 2026-12-09): the new summon is the main; a main already there goes beneath it, on top of the
  // supports (as: cover; it does not leave the board, whenMainLeaves is not run). The enter event keeps it as "over"
  // Not lesser (the summon rule, owner 2026-12-13): the card itself goes onto the board: the card object `self` (the card whose
  // spell runs) when it is that card, else a new card object of that card (put by the rules: tests, setups)
  function summon(ctx, cardId, owner, controller, zone, role, lesser, anyRow, self) {
    const st = ctx.state,
      c = st.pool[cardId];
    if (!c) return null;
    if (!lesser) return summonCard(ctx, cardId, owner, controller, zone, role, anyRow, self);
    const kind = c.frame === 'summonEnchantment' ? 'enchantment' : 'unit',
      o = {
        id: 's' + st.nextId,
        type: 'summon',
        owner,
        controller,
        source: { cardId },
        printed: {
          name: c.name,
          types: c.types || [],
          art: c.art || '',
          kind,
          power: kind === 'unit' ? c.summonPower : null,
          hp: c.summonHp,
        },
        statuses: [],
        place: { at: 'none' },
        lesser: true,
        seq: 0,
      };
    if (ctx.cast) o.cast = ctx.cast; // the cast that made it (materialsOf)
    const top = role === 'top';
    if (top) role = 'main';
    if (!anyRow && role === 'main' && st.zones[zone] && st.zones[zone].row !== rule(ctx, 'rowFor', kind)) return null;
    const under = top && st.zones[zone] ? st.zones[zone].main : null;
    if (under ? !rule(ctx, 'canUseZone', zone) : !canStand(ctx, o, zone, role)) return null;
    if (role === 'main' && !mayArrive(ctx, controller, null, cardId)) return null;
    st.nextId++;
    st.objs[o.id] = o;
    if (under) moveTo(ctx, st.objs[under], { at: 'board', zone, role: 'support' }, 'effect', coverAs(ctx, under));
    moveTo(
      ctx,
      o,
      { at: 'board', zone, role },
      'effect',
      Object.assign({ player: controller }, under ? { over: under } : {})
    );
    o.seq = st.seq;
    return o.id;
  }
  // the card side of summon(): the card object lands on the board (role top: it covers the main there, Shieldguard)
  function summonCard(ctx, cardId, owner, controller, zone, role, anyRow, self) {
    const st = ctx.state,
      c = st.pool[cardId];
    if (!summonable(st, { type: 'card', cardId })) return null; // a spell or a token frame is never summoned as a card
    let o = obj(st, self);
    if (!o || !isCard(o) || o.cardId !== cardId || o.place.at === 'none') {
      if (self != null) return null; // that card is not there any more (or is on the board already)
      o = {
        id: 'c' + st.nextCard,
        type: 'card',
        owner,
        controller: owner,
        cardId,
        statuses: [],
        place: { at: 'none' },
      };
      o.printed = { name: c.name, types: c.types || [], art: c.art || '', frame: c.frame };
    }
    const kind = c.frame === 'summonEnchantment' ? 'enchantment' : 'unit',
      top = role === 'top';
    if (top) role = 'main';
    if (!anyRow && role === 'main' && st.zones[zone] && st.zones[zone].row !== rule(ctx, 'rowFor', kind)) return null;
    const under = top && st.zones[zone] ? st.zones[zone].main : null;
    if (under ? !rule(ctx, 'canUseZone', zone) : !canStand(ctx, o, zone, role)) return null;
    if (role === 'main' && !mayArrive(ctx, controller, st.objs[o.id] ? o.id : null, cardId)) return null;
    if (!st.objs[o.id]) {
      st.nextCard++;
      st.objs[o.id] = o;
    }
    o.controller = controller;
    if (ctx.cast)
      o.cast = ctx.cast; // the cast that made it (materialsOf): the latest summon of this card
    else delete o.cast;
    if (ctx.cast && ctx.castJob != null)
      o.castJob = ctx.castJob; // materials paid in that cast's own cost (owner 2026-12-17)
    else delete o.castJob;
    if (under) moveTo(ctx, st.objs[under], { at: 'board', zone, role: 'support' }, 'effect', coverAs(ctx, under));
    moveTo(
      ctx,
      o,
      { at: 'board', zone, role },
      'effect',
      Object.assign({ player: controller }, under ? { over: under } : {})
    );
    o.controller = controller;
    return o.id;
  }
  // the name shown for an object: its printed name (no numbering since owner 2026-12-13). The name node reads it too
  const label = o => (o && o.printed ? o.printed.name : '');
  // cards in a hand, a deck or an extra deck revealed to players while they stay there (a status: it ends with any move)
  function reveal(st, ids, players) {
    let k = 0;
    for (const id of ids) {
      const o = obj(st, id);
      if (!isCard(o) || !['hand', 'deck', 'extra'].includes(o.place.at)) continue;
      const to = players.filter(p => !o.statuses.some(s => s.kind === 'revealed' && s.to.includes(p)));
      if (!to.length) continue;
      addStatus(st, id, { kind: 'revealed', to });
      st.events.push(stamp(st, { type: 'reveal', what: id, to, seq: ++st.seq }));
      k = 1;
    }
    return k;
  }
  // the end of the game: recorded once, never changed (RULES "Victory"). Turn.over: no more commands until both players continue
  function decide(st, result) {
    if (st.result) return;
    st.result = result;
    st.events.push(stamp(st, Object.assign({ type: 'gameOver', seq: ++st.seq }, result)));
    st.ver++;
  }
  // a support becomes the main of its zone, which has none (Shieldguard, owner 2026-12-09): it keeps its statuses and does not
  // enter (board to board, as: rise); the other supports stay beneath it
  function rise(ctx, id) {
    const st = ctx.state,
      o = obj(st, id);
    if (!isSummon(o) || !onBoard(o) || o.place.role !== 'support' || st.zones[o.place.zone].main) return 0;
    return moveTo(ctx, o, { at: 'board', zone: o.place.zone, role: 'main' }, 'effect', 'rise');
  }
  // the last move of an object that passes the test, or null
  function lastMove(st, id, test) {
    for (let i = st.events.length - 1; i >= 0; i--) {
      const e = st.events[i];
      if (e.type === 'move' && e.what === id && test(e)) return e;
    }
    return null;
  }
  // stage 10b: an activated ability as a stack object (ids a1..); it exists only on the stack and vanishes when it leaves
  // an activated ability (type ability) or a trigger (type trigger, stage 10c) as a stack object a1, a2 ...
  // spell = the reference of its spell (Stats.spellsOf)
  // as: what the move is called in the history (default: activate / trigger / attack; copySpell: copy)
  function addAbility(ctx, source, index, controller, type, spell, as) {
    const st = ctx.state,
      t = type || 'ability',
      o = {
        id: 'a' + (st.nextAbility = (st.nextAbility || 0) + 1),
        type: t,
        owner: controller,
        controller,
        source,
        index,
        statuses: [],
        place: { at: 'none' },
      };
    if (spell) o.spell = spell;
    // where its source was when it went on the stack (the log names it by that, owner 2026-12-14: a trigger whose card went into
    // a deck before it resolved read "a hidden card")
    const so = st.objs[source];
    if (so && so.place) o.srcAt = Object.assign({}, so.place);
    st.objs[o.id] = o;
    moveTo(ctx, o, { at: 'stack' }, 'rule', as || (t === 'ability' ? 'activate' : t));
    return o.id;
  }
  const vanish = (ctx, id) => {
    const o = obj(ctx.state, id);
    return o && o.place.at !== 'none' ? moveTo(ctx, o, { at: 'none' }, 'rule') : 0;
  };
  // a status gets the next game clock seq (shared with events): maps fold in this order, newest wins
  function addStatus(st, id, s) {
    st.objs[id].statuses.push(Object.assign({ seq: ++st.seq }, s));
    touch(st);
  }
  function addZoneStatus(st, key, s) {
    st.zones[key].statuses.push(Object.assign({ seq: ++st.seq }, s));
    touch(st);
  }
  // until myTurnEnd / foeTurnEnd (owner 2026-12-22): kept on the status as the turn of which player it ends with (turnEnd:0)
  const untilOf = (ctx, until) =>
    until === 'myTurnEnd'
      ? 'turnEnd:' + ctx.controller
      : until === 'foeTurnEnd'
        ? 'turnEnd:' + (1 - ctx.controller)
        : until;
  // statuses with until = when (turnEnd) end on every object, zone and player; the number ended (the turn step calls it later)
  function expire(st, when) {
    let n = 0;
    const ended = [];
    const cut = (list, on) =>
      list.filter(s => {
        if (s.until !== when) return true;
        n++;
        if (s.kind === 'map' && knows(st, s, -1))
          ended.push({ type: 'mapEnded', on, map: s.name, source: s.source, why: when });
        return false;
      });
    for (const o of Object.values(st.objs)) o.statuses = cut(o.statuses, o.id);
    for (const z of Object.values(st.zones)) z.statuses = cut(z.statuses, z.key);
    if (st.players) st.players.forEach((pl, p) => (pl.statuses = cut(pl.statuses, p)));
    for (const e of ended) note(st, e); // owner 2026-12-17: an effect ending is logged too
    if (n) touch(st);
    return n;
  }
  // ---- secrets (owner 2026-12-22: Zapping Ground, Secret Twin, Unexpected Betrayal). A map put on something by secretly(who, ..)
  // is known to that player only: the status has secret = the id of its record in st.secrets, {id, by, source, name, spell, what:
  // the function mapped, on, cands: what it may have been put on (the options of the secret pick), seq, open}. The other player
  // is told that a secret was made and its candidates (EngineView.secretsOf), never which one, until it is used (reveal)
  function newSecret(ctx, x, s, spell) {
    const st = ctx.state,
      list = st.secrets || (st.secrets = []),
      cands = ctx.secret.cands.includes(x) ? ctx.secret.cands.slice() : [x],
      rec = {
        id: list.length + 1,
        by: ctx.secret.by,
        source: s.source,
        name: label(st.objs[s.source]) || null,
        spell: spell || null,
        what: s.name,
        on: x,
        cands,
        seq: st.seq,
        open: true,
      };
    list.push(rec);
    note(st, { type: 'secret', player: rec.by, name: rec.name, source: rec.source, cands: cands.length });
    return rec.id;
  }
  const secretOf = (st, s) => (s && s.secret != null && st.secrets ? st.secrets[s.secret - 1] || null : null);
  // may this seat know the status? seat null = everything
  const knows = (st, s, seat) => {
    const r = seat == null ? null : secretOf(st, s);
    return !r || !r.open || r.by === seat;
  };
  // a secret that is used is public from now on
  function openSecrets(st, statuses) {
    for (const s of statuses) {
      const r = secretOf(st, s);
      if (!r || !r.open) continue;
      r.open = false;
      st.ver++;
      note(st, { type: 'secretRevealed', player: r.by, name: r.name, on: r.on });
    }
  }
  // the grid the old rules used: rows top to bottom = P1 back, P1 front, P0 front, P0 back; adjacent = distance 1 (both players)
  const gridRow = z => (z.owner === 0 ? (z.row === 'front' ? 2 : 3) : z.row === 'front' ? 1 : 0);
  const neighbours = (st, key) => {
    const a = st.zones[key];
    return Object.values(st.zones)
      .filter(z => Math.abs(gridRow(z) - gridRow(a)) + Math.abs(z.column - a.column) === 1)
      .map(z => z.key);
  };
  // ---- base meanings of the rules
  const R = Dict.register;
  // where a card sent to a pile really goes (owner ruling 2026-12-05): an extra deck unit sent to hand or deck goes to
  // the extra deck instead (Yu-Gi-Oh way); a card never goes to the extra deck unless it is an extra deck unit (0 = no move)
  R('whereCardGoes', (ctx, a) => {
    const o = obj(ctx.state, ctx.ev(a[0])),
      to = ctx.ev(a[1]),
      extra = o && o.printed.frame === 'extraDeckUnit';
    if (to === 'extra') return extra ? 'extra' : 0;
    return extra && (to === 'hand' || to === 'deckTop' || to === 'deckBottom') ? 'extra' : to;
  });
  R('canArrive', () => 1);
  // whenCannotDraw(player, n) (owner 2026-12-22): a player has to draw n more cards than their deck holds. Base: they lose the game at
  // the next check (Damage.check: after the spell, so two players at once = a draw). A map gives another meaning (nothing, win instead)
  R('whenCannotDraw', (ctx, a) => {
    const p = [].concat(ctx.ev(a[0]))[0];
    ctx.state.players[p].deckOut = true;
    touch(ctx.state);
    return 1;
  });
  // the avatar update (owner 2026-12-18): when a player's summoned units may attack (the Combat rules passive maps it: slow / fast)
  // and whether a summon hit by an attack may strike back (Prisoner's Combat rules: not the foe's summons)
  R('attackSpeed', () => 'none');
  R('canStrikeBack', () => 1);
  R('canUseZone', (ctx, a) => !ctx.state.zones[ctx.ev(a[0])].statuses.some(s => s.kind === 'unusable'));
  R('rowFor', (ctx, a) => (ctx.ev(a[0]) === 'enchantment' ? 'back' : 'front'));
  // the zone's main left (Q57): its supports die, top first (summons to the GY, Lesser Summons vanish). Called with one set: the
  // main that left and its zone, so a map on either changes it
  R('canMove', () => 1);
  R('whenMainLeaves', (ctx, a) => {
    const st = ctx.state,
      z = st.zones[[].concat(ctx.ev(a[0])).find(x => isZone(st, x))];
    let n = 0;
    for (const id of z.supports.slice()) n += moveTo(ctx, st.objs[id], ruleDest(ctx, st.objs[id], 'gy'), 'rule');
    return n;
  });
  // ---- randomness (stage 9): mulberry32 on st.rng; the same seed gives the same game
  function random(st) {
    let t = (st.rng = (st.rng + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  // shuffles player p's deck (Fisher-Yates); no place changes, one shuffle event. 1 if the deck has a card
  function shuffle(ctx, p) {
    const st = ctx.state,
      d = st.deck[p];
    if (!d || !d.length) return 0;
    for (const id of d) st.objs[id].statuses = st.objs[id].statuses.filter(s => s.kind !== 'revealed'); // nobody knows where they are now
    for (let i = d.length - 1; i > 0; i--) {
      const j = Math.floor(random(st) * (i + 1));
      [d[i], d[j]] = [d[j], d[i]];
    }
    touch(st);
    const ev = { type: 'shuffle', who: p };
    if (T()) T().emit(st, ev);
    else st.events.push(stamp(st, Object.assign(ev, { seq: ++st.seq })));
    return 1;
  }
  // ---- positions (stage 9, owner 2026-12-05): 1 = the oldest, least likely to change (deck and stack: the bottom; other piles:
  // the first one in). age(st, id) = the position in its pile or the stack, null elsewhere (board, vanished)
  function age(st, id) {
    const o = obj(st, id);
    if (!o || !o.place) return null;
    const at = o.place.at,
      pile = at === 'stack' ? st.stack : PILES.includes(at) ? st[at][o.owner] : null;
    if (!pile) return null;
    const i = pile.indexOf(id);
    if (i < 0) return null;
    return at === 'stack' || at === 'deck' ? pile.length - i : i + 1;
  }
  // a set oldest first: objects in one pile (or the stack) by position; anything else by the move that put it there (setup = 0),
  // ties keep the set order
  function byAge(st, ids) {
    const places = new Set(
      ids.map(id => {
        const o = obj(st, id);
        return o && o.place ? o.place.at + (o.place.at === 'stack' ? '' : '/' + o.owner) : '?';
      })
    );
    let key;
    if (places.size === 1 && ids.every(id => age(st, id) != null)) key = id => age(st, id);
    else {
      const last = {};
      for (const e of st.events) if (e.type === 'move') last[e.what] = e.seq;
      key = id => last[id] || 0;
    }
    return ids
      .map((id, i) => [key(id), i, id])
      .sort((a, b) => a[0] - b[0] || a[1] - b[1])
      .map(x => x[2]);
  }
  return {
    beneath,
    decide,
    random,
    shuffle,
    note,
    stamp,
    frame,
    age,
    byAge,
    PILES,
    newState,
    zoneKey,
    isZone,
    obj,
    isCard,
    isSummon,
    onBoard,
    suppressed,
    placeName,
    rule,
    place,
    move,
    moveAll,
    addAbility,
    vanish,
    shiftPile,
    shiftOptions,
    SHIFT_MODES,
    ctl,
    distance,
    summon,
    summonable,
    mayArrive,
    rise,
    label,
    reveal,
    lastMove,
    newSecret,
    knows,
    openSecrets,
    addCard,
    fromTop,
    addStatus,
    addZoneStatus,
    expire,
    untilOf,
    neighbours,
  };
})();
