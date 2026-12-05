// board.js - card engine v2, step 2: zones, Summon objects, places and onMove (Docs/RULES.md "Board model"). The only writer of
// places: every place change goes through moveTo and records one move event. Rules a card may change (zoneUsable, rowFor, mainLeft,
// adjacent) are dictionary functions, asked through rule(); the base meanings are registered here.
const Board = (function () {
  const ROWS = ['front', 'back'];
  const zoneKey = (owner, row, column) => 'z' + owner + row[0] + column;
  // pool = the loader's frozen cards (id -> card): the printed values of summons and the token frames of Lesser Summons
  function newState(pool) {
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
    return { ver: 0, seq: 0, nextId: 1, pool: pool || {}, zones, objs: {}, gy: [[], []], exile: [[], []], events: [] };
  }
  const touch = st => st.ver++;
  const isZone = (st, x) => typeof x === 'string' && !!st.zones[x];
  const obj = (st, x) => (typeof x === 'string' && st.objs[x]) || null;
  const onBoard = o => !!o && o.place.at === 'board';
  const suppressed = (st, id) => {
    const o = obj(st, id);
    return !o || o.place.at !== 'board' || o.place.role !== 'main';
  };
  const placeName = pl => (pl.at === 'board' ? pl.zone + ' ' + pl.role : pl.at);
  // a rule a map can change: the current dictionary's meaning, values passed as they are (not cached: some rules act)
  const rule = (ctx, name, ...values) => Dict.need(ctx.dict || Dict.BASE, name)(ctx, values.map(v => ['$v', v]));
  const baseCtx = (st, dict) => Engine.withDict({ state: st, params: {} }, dict || Dict.BASE);

  // take the object out of where it is now (no event)
  function lift(st, o) {
    const pl = o.place;
    if (pl.at === 'board') {
      const z = st.zones[pl.zone];
      if (pl.role === 'main') z.main = null;
      else z.supports = z.supports.filter(x => x !== o.id);
    } else if (pl.at === 'gy' || pl.at === 'exile') st[pl.at][o.owner] = st[pl.at][o.owner].filter(x => x !== o.id);
  }
  // the one place change. to: {at: board, zone, role} | {at: gy} | {at: exile} | {at: none} (vanished). by: rule / effect / cost
  function moveTo(ctx, o, to, by) {
    const st = ctx.state,
      from = o.place,
      wasMain = from.at === 'board' && from.role === 'main';
    if (o.lesser && to.at !== 'board') to = { at: 'none' }; // a Lesser Summon only exists on the board
    lift(st, o);
    if (from.at === 'board' && to.at !== 'board') o.statuses = []; // leaving the board ends every status
    if (to.at === 'board') {
      const z = st.zones[to.zone];
      if (to.role === 'main') z.main = o.id;
      else z.supports.unshift(o.id);
    } else if (to.at === 'gy' || to.at === 'exile') st[to.at][o.owner].push(o.id);
    o.place = to;
    touch(st);
    st.events.push({ type: 'move', what: o.id, from, to, by, seq: ++st.seq });
    if (wasMain && !(to.at === 'board' && to.zone === from.zone)) rule(ctx, 'mainLeft', from.zone);
    return 1;
  }
  // a summon somewhere on the board. Role main: the zone has no main. Role support: the zone has a main (goes on top of the supports).
  function canStand(ctx, o, zoneKey, role) {
    const z = ctx.state.zones[zoneKey];
    if (!z || !rule(ctx, 'zoneUsable', zoneKey)) return false;
    if (role === 'main' ? z.main : !z.main || z.main === o.id) return false;
    return true;
  }
  function place(st, id, zone, role, by, dict) {
    const ctx = st.zones ? baseCtx(st, dict) : st; // (st, ..) from outside, or a node's ctx
    const o = obj(ctx.state, id);
    if (!o || o.place.at === 'none' || !canStand(ctx, o, zone, role)) return 0;
    return moveTo(ctx, o, { at: 'board', zone, role }, by || 'effect');
  }
  // move(what, to): gy / exile; hand and deck do nothing to a Summon (owner ruling 2026-12-05: the move did not happen)
  function move(ctx, id, to, by) {
    const o = obj(ctx.state, id);
    if (!o || o.place.at === 'none' || (to !== 'gy' && to !== 'exile')) return 0;
    if (o.place.at === to) return 0;
    return moveTo(ctx, o, { at: to }, by || 'effect');
  }
  // a new Summon object from a pool card; enters with one move from nowhere. null if the zone cannot take it
  function summon(ctx, cardId, owner, controller, zone, role, lesser) {
    const st = ctx.state,
      c = st.pool[cardId];
    if (!c) return null;
    const kind = c.frame === 'summonEnchantment' ? 'enchantment' : 'unit',
      o = {
        id: 's' + st.nextId,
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
        spells: { activate: c.activate || [], trigger: c.trigger || [], passive: c.passive || [] },
        place: { at: 'none' },
        lesser: !!lesser,
        seq: 0,
      };
    if (st.zones[zone] && st.zones[zone].owner !== controller) return null;
    if (role === 'main' && st.zones[zone] && st.zones[zone].row !== rule(ctx, 'rowFor', kind)) return null;
    if (!canStand(ctx, o, zone, role)) return null;
    st.nextId++;
    st.objs[o.id] = o;
    moveTo(ctx, o, { at: 'board', zone, role }, 'effect');
    o.seq = st.seq;
    return o.id;
  }
  function addStatus(st, id, s) {
    st.objs[id].statuses.push(s);
    touch(st);
  }
  function addZoneStatus(st, key, s) {
    st.zones[key].statuses.push(s);
    touch(st);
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
  R('zoneUsable', (ctx, a) => !ctx.state.zones[ctx.ev(a[0])].statuses.some(s => s.kind === 'unusable'));
  R('rowFor', (ctx, a) => (ctx.ev(a[0]) === 'enchantment' ? 'back' : 'front'));
  // the zone's main left (Q57): its supports die, top first (summons to the GY, Lesser Summons vanish)
  R('mainLeft', (ctx, a) => {
    const st = ctx.state,
      z = st.zones[ctx.ev(a[0])];
    let n = 0;
    for (const id of z.supports.slice()) n += moveTo(ctx, st.objs[id], { at: 'gy' }, 'rule');
    return n;
  });
  return { newState, zoneKey, isZone, obj, onBoard, suppressed, placeName, rule, place, move, summon, addStatus, addZoneStatus, neighbours };
})();
