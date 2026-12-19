// engine-maps.js - which maps change an object, zone or player (owner 2026-12-16: the inspector's Maps section, for debugging).
// Stats.maps(state, x): the layers of the game dictionary that hold x, newest first; EngineView.see sends them per object, zone and
// player, a source the seat cannot see as "hidden" (Docs/CARD_DATA.md "Engine functions and maps", js/engine/stats.js).
Tests.add('engine-maps', () => {
  const { eq, check } = Tests.ctx;
  const card = (id, frame, more) => {
    const c = NodeCatalog.setFrame(NodeCatalog.emptyCard(), frame);
    c.id = id;
    c.name = id;
    return Object.assign(c, more);
  };
  const passive = (name, ...effect) =>
    Object.assign(NodeCatalog.newSpell('passive', 'summonEnchantment'), { name, effect });
  const mine = ['summons', 'me', 'board', 'main'];
  const all = ['summons', 'any', 'board', 'main'];
  const pool = EngineLoader.load([
    card('wolf', 'summonUnit', { summonPower: 3, summonHp: 2 }),
    card('wall', 'summonEnchantment', { summonHp: 5 }),
    card('drum', 'summonEnchantment', {
      summonHp: 1,
      passive: [passive('Beat', ['buff', mine, 'power', ['value', 1]])],
    }),
    card('oak', 'summonEnchantment', { summonHp: 1, passive: [passive('Roots', ['buff', mine, 'hp', ['value', 2]])] }),
    card('chain', 'summonEnchantment', {
      summonHp: 1,
      passive: [passive('Bind', ['passiveMap', all, 'diesAtLethal', ['value', 0]])],
    }),
    // works from its owner's hand: every main summon gets +5 power
    card('ghost', 'summonUnit', {
      summonPower: 1,
      summonHp: 1,
      passive: [Object.assign(passive('Haunt', ['buff', all, 'power', ['value', 5]]), { in: ['hand'] })],
    }),
  ]);
  eq('maps fixture: loads', pool.errors, []);
  const fresh = () => Board.newState(pool.cards);
  const summon = (st, id, p, node) =>
    Engine.run([node || 'SummonUnit', null, 'main'], {
      state: st,
      controller: p,
      card: { cardId: id, owner: p },
      choose: (w, o, n) => o.slice(0, n),
    });
  const ench = (st, id, p) => summon(st, id, p, 'SummonEnchantment');
  const v = x => ['$v', x];
  const run = (st, tree, p, extra) =>
    Engine.run(tree, Object.assign({ state: st, controller: p == null ? 0 : p }, extra));
  const brief = list => list.map(r => [r.kind, r.map, r.source, r.spell, r.until, r.after]);

  // ---- a board passive
  let st = fresh();
  const w = summon(st, 'wolf', 0),
    foe = summon(st, 'wolf', 1),
    drum = ench(st, 'drum', 0);
  eq('maps: a passive that holds the summon', brief(Stats.maps(st, w)), [['passive', 'power', drum, 'Beat', null, 4]]);
  eq('maps: not held, not listed (the foe’s summon)', Stats.maps(st, foe), []);
  eq(
    'maps: a stat map on something without that stat is not listed (an enchantment has no power)',
    Stats.maps(st, drum),
    []
  );
  check('maps: a passive record keeps its statement', Array.isArray(Stats.maps(st, w)[0].tree));

  // ---- statuses join in time order, newest first; "after" = the value once that layer is folded in
  run(st, ['addMap', v([w]), 'power', ['multiply', ['prev'], ['value', 2]], 'passingResolved'], 0, { self: foe });
  eq('maps: newest first, each with the value after it', brief(Stats.maps(st, w)), [
    ['status', 'power', foe, null, 'passingResolved', 8],
    ['passive', 'power', drum, 'Beat', null, 4],
  ]);
  eq('maps: the base value', Stats.baseValue(st, w, 'power'), 3);
  eq('maps: a status keeps its source', st.objs[w].statuses[0].source, foe);
  ench(st, 'oak', 0);
  eq('maps: hp maps are maxHp, with the max HP after', brief(Stats.maps(st, w)).slice(0, 1), [
    ['passive', 'maxHp', Stats.maps(st, w)[0].source, 'Roots', null, 4],
  ]);
  Board.move({ state: st, controller: 0 }, drum, 'gy');
  eq(
    'maps: a passive whose source left is gone',
    Stats.maps(st, w).filter(r => r.spell === 'Beat'),
    []
  );

  // ---- passiveMap (no stat: no "after"), maps on players and zones
  st = fresh();
  const u = summon(st, 'wolf', 0),
    ch = ench(st, 'chain', 1);
  eq('maps: passiveMap on another function', brief(Stats.maps(st, u)), [
    ['passive', 'diesAtLethal', ch, 'Bind', null, null],
  ]);
  run(st, ['addMap', v([1]), 'canActivate', ['value', 0], 'passingResolved']);
  eq('maps: on a player', brief(Stats.maps(st, 1)), [['status', 'canActivate', null, null, 'passingResolved', null]]);
  eq('maps: the other player has none', Stats.maps(st, 0), []);
  run(st, ['addMap', v(['z0b4']), 'maxHp', ['value', 3], 'never']);
  eq('maps: on a zone (its HP)', brief(Stats.maps(st, 'z0b4')), [['status', 'maxHp', null, null, 'never', 3]]);

  // ---- the seat view
  st = fresh();
  const a = summon(st, 'wolf', 0),
    dr = ench(st, 'drum', 0);
  run(st, ['addMap', v(['z0b4']), 'maxHp', ['value', 3], 'never']);
  run(st, ['addMap', v([1]), 'canActivate', ['value', 0], 'passingResolved']);
  Board.addCard(st, 'ghost', 1, 'hand');
  const s0 = EngineView.see(st, 0),
    s1 = EngineView.see(st, 1),
    m0 = s0.objs[a].maps;
  eq(
    'view: an object’s maps, newest first (a card added to a hand without a move works from the start: oldest)',
    m0.map(r => [r.hidden || false, r.map, r.sourceName || null, r.spell || null, r.after]),
    [
      [false, 'power', 'drum', 'Beat', 9],
      [true, 'power', null, null, 8],
    ]
  );
  eq('view: a hidden source sends nothing else', Object.keys(m0[1]).sort(), ['after', 'hidden', 'kind', 'map', 'seq']);
  check('view: a visible passive has its text', typeof m0[0].text === 'string' && m0[0].text.length > 0);
  eq('view: the base value of a stat', s0.objs[a].base, { power: 3, maxHp: 2 });
  eq('view: the owner of the hand sees its own passive', s1.objs[a].maps[1].sourceName, 'ghost');
  eq(
    'view: a player’s maps',
    s0.players[1].maps.map(r => [r.map, r.until]),
    [['canActivate', 'passingResolved']]
  );
  eq(
    'view: a zone’s maps',
    s0.zones.z0b4.maps.map(r => [r.map, r.after]),
    [['maxHp', 3]]
  );
  eq('view: a zone with an HP bar', s0.zones.z0b4.hp, { now: 3, max: 3 });
  eq('view: a zone without one', s0.zones.z0b3.hp, null);
  check('view: maps are plain JSON', JSON.stringify(s0) === JSON.stringify(JSON.parse(JSON.stringify(s0))));
  const ghostId = st.hand[1][0];
  check('view: the hidden source’s id is nowhere in the foe’s view', !JSON.stringify(s0).includes('"' + ghostId + '"'));
  // ---- the client: the Maps section's words (EngineClient.mapLines / statSteps); map statuses are not repeated under Statuses
  const C = EngineClient;
  eq('client: a map status has no Statuses line', C.status(s0, { kind: 'map', name: 'power' }), null);
  // one block per map (owner 2026-12-19): what it changes, how long, where from, the written description, the generated text
  eq(
    'client: an object’s maps as blocks, newest first',
    C.mapLines(s0, s0.objs[a].maps).map(m => [m.name, m.tag, m.source, m.desc, m.text]),
    [
      ['Power', 'passive', 'drum · Beat', null, 'Main summons you control get +1 power'],
      ['Power', 'passive', 'a hidden source', null, null],
    ]
  );
  eq(
    'client: a status says how long it lasts and what the function becomes',
    C.mapLines(s0, s0.players[1].maps).map(m => [m.name, m.tag, m.source, m.text]),
    [['Activate spells usable', 'until end of turn', 'an effect', 'becomes: 0']]
  );
  eq(
    'client: "permanent", not "for good"; an unknown map by its words',
    C.mapLines(s0, [{ seq: 1, kind: 'status', map: 'someNewMap', until: 'never' }]).map(m => [m.name, m.tag]),
    [['Some new map', 'permanent']]
  );
  eq('client: power / max HP step by step, oldest first', C.statSteps(s0, s0.objs[a]), [
    'Power 3 → 8 (a hidden source) → 9 (drum)',
  ]);
  eq('client: no steps without maps on that stat', C.statSteps(s0, s0.objs[dr]), []);
  eq('client: a zone has no steps (its HP bar shows the total)', C.statSteps(s0, s0.zones.z0b4), []);
});
