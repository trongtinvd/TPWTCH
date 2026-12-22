// engine-board.js - engine, stage 2 (Board): zones, Summon objects, places, onMove (Docs/RULES.md "Board model", js/engine/board.js)
// and the board nodes (js/engine/nodes/board.js), on v2 fixture cards (plain Summon frames).
Tests.add('engine-board', () => {
  const { eq, check } = Tests.ctx;
  const card = (id, frame, more) => {
    const c = NodeCatalog.setFrame(NodeCatalog.emptyCard(), frame);
    c.id = id;
    c.name = id;
    return Object.assign(c, more);
  };
  const pool = EngineLoader.load([
    card('wolf', 'summonUnit', { summonPower: 3, summonHp: 2 }),
    card('wall', 'summonEnchantment', { summonHp: 5 }),
    card('vine', 'summonUnit', { token: true, summonPower: 1, summonHp: 1 }),
    card('seed', 'summonEnchantment', { token: true, summonHp: 1 }),
  ]);
  eq('board fixture: loads', pool.errors, []);
  const fresh = () => Board.newState(pool.cards);
  // cast a card's default spell for player p (picks: the chooser takes the first options unless told)
  const cast = (st, id, p, picks) =>
    Engine.runSpell(pool.cards[id].defaultSpell, {
      state: st,
      controller: p,
      card: { cardId: id, owner: p },
      choose: (who, options, n) => (picks ? picks.filter(x => options.includes(x)) : options.slice(0, n)),
    }).results[0];
  const run = (st, tree, p, extra) =>
    Engine.run(
      tree,
      Object.assign({ state: st, controller: p == null ? 0 : p, choose: (w, o, n) => o.slice(0, n) }, extra)
    );
  const moves = st =>
    st.events.filter(e => e.type === 'move').map(e => [e.what, Board.placeName(e.from), Board.placeName(e.to), e.by]);

  // ---- zones
  let st = fresh();
  eq('zones: 20, keyed owner/row/column', Object.keys(st.zones).length, 20);
  eq('zones: a zone object', st.zones.z0f2, {
    key: 'z0f2',
    owner: 0,
    row: 'front',
    column: 2,
    main: null,
    supports: [],
    statuses: [],
    spells: [],
  });
  eq(
    'adjacent: neighbouring fingers, the zone behind and the facing zone (both players)',
    run(st, ['adjacent', ['$v', ['z0f0']]]).sort(),
    ['z0b0', 'z0f1', 'z1f0']
  );
  eq('adjacent: back row middle', run(st, ['adjacent', ['$v', ['z1b2']]]).sort(), ['z1b1', 'z1b3', 'z1f2']);

  // ---- summoning (default spell = SummonUnit(empty, main))
  st = fresh();
  const w = cast(st, 'wolf', 0);
  check('summon: SummonUnit returns the new summon', typeof w === 'string' && !!st.objs[w]);
  const wo = st.objs[w];
  eq(
    'summon: a unit goes to its controller’s first empty front zone',
    [wo.place, st.zones.z0f0.main],
    [{ at: 'board', zone: 'z0f0', role: 'main' }, w]
  );
  eq(
    'summon: the object',
    [wo.owner, wo.controller, wo.source.cardId, wo.lesser, wo.printed.kind, wo.printed.power, wo.printed.hp],
    [0, 0, 'wolf', false, 'unit', 3, 2]
  );
  eq('summon: entering is a move from nowhere, by effect', moves(st), [[w, 'none', 'z0f0 main', 'effect']]);
  const e = cast(st, 'wall', 0);
  eq('summon: an enchantment goes to the back row', st.objs[e].place.zone, 'z0b0');
  check('summon: newer summons enter later (seq)', st.objs[e].seq > wo.seq);
  const p1 = cast(st, 'wolf', 1);
  eq('summon: player 1 fills its own side', st.objs[p1].place.zone, 'z1f0');
  st = fresh();
  eq('summon: the player picks among the usable zones', st.objs[cast(st, 'wolf', 0, ['z0f3'])].place.zone, 'z0f3');
  st = fresh();
  for (let i = 0; i < 5; i++) cast(st, 'wolf', 0);
  const all = () => JSON.stringify(Object.assign({}, st, { events: 0, seq: 0 })); // a note for the log is left (owner 2026-12-22)
  const before = all(),
    logged = st.events.length;
  eq('summon: full front row -> role main fails (0), nothing created or moved', cast(st, 'wolf', 0), 0);
  check('summon: a failed summon changes nothing', all() === before);
  eq(
    'summon: a failed summon is noted in the log',
    st.events.slice(logged).map(e => e.type),
    ['noRoom']
  );
  check('summon: back row still usable', !!cast(st, 'wall', 0));
  st = fresh();
  Board.addZoneStatus(st, 'z0f0', { kind: 'unusable' });
  eq('summon: an unusable zone is skipped', st.objs[cast(st, 'wolf', 0)].place.zone, 'z0f1');
  eq(
    'summon: an unusable zone picked by set fails',
    run(st, ['SummonUnit', ['$v', ['z0f0']], 'main'], 0, { card: { cardId: 'wolf', owner: 0 } }),
    0
  );
  // a zone named by the card: any row, either side (owner 2026-12-06, The Vine); the spell's controller controls it
  const sum = (node, cardId, zone) => run(st, [node, ['$v', [zone]], 'main'], 0, { card: { cardId, owner: 0 } });
  const zoneOf = id => id && st.objs[id].place.zone;
  eq('summon: a named back zone takes a unit', zoneOf(sum('SummonUnit', 'wolf', 'z0b4')), 'z0b4');
  eq('summon: a named front zone takes an enchantment', zoneOf(sum('SummonEnchantment', 'wall', 'z0f4')), 'z0f4');
  const onFoe = sum('SummonUnit', 'wolf', 'z1f4');
  eq('summon: a named zone on the foe side, still yours', [zoneOf(onFoe), Board.ctl(st, onFoe)], ['z1f4', 0]);
  eq('summon: a named occupied zone fails', sum('SummonUnit', 'wolf', 'z1f4'), 0);

  // ---- supports
  st = fresh();
  const top = cast(st, 'wolf', 0);
  const ctxW = { card: { cardId: 'wolf', owner: 0 } };
  eq('support: needs a main in the zone', run(st, ['SummonUnit', ['$v', ['z0f1']], 'support'], 0, ctxW), 0);
  const s1 = run(st, ['SummonUnit', ['$v', ['z0f0']], 'support'], 0, ctxW);
  const s2 = run(st, ['SummonUnit', ['$v', ['z0f0']], 'support'], 0, ctxW);
  eq('support: newest support on top (supports top first)', st.zones.z0f0.supports, [s2, s1]);
  eq('support: place', st.objs[s1].place, { at: 'board', zone: 'z0f0', role: 'support' });
  eq(
    'suppressed: a support is suppressed, the main is not',
    [Board.suppressed(st, s1), Board.suppressed(st, top)],
    [true, false]
  );
  eq(
    'support: an empty-set support picks an occupied own zone',
    run(st, ['SummonUnit', null, 'support'], 0, ctxW) && st.zones.z0f0.supports.length,
    3
  );

  // ---- moves
  st = fresh();
  const a = cast(st, 'wolf', 0),
    b = run(st, ['SummonUnit', ['$v', ['z0f0']], 'support'], 0, ctxW),
    lv = run(st, ['SummonLesserUnit', 'vine', null], 0);
  eq(
    'lesser: SummonLesserUnit makes a lesser unit in the front row',
    [st.objs[lv].lesser, st.objs[lv].place.zone, st.objs[lv].source.cardId],
    [true, 'z0f1', 'vine']
  );
  {
    const s2 = fresh(),
      lw = run(s2, ['SummonLesserUnit', 'wolf', null], 0);
    eq(
      'lesser: a non-token Summon Unit card makes a Lesser copy of it (P4, owner 2026-12-05)',
      [s2.objs[lw].lesser, s2.objs[lw].source.cardId],
      [true, 'wolf']
    );
  }
  eq('lesser: an unknown id fails', run(st, ['SummonLesserUnit', 'nope', null], 0), 0);
  run(st, ['SummonUnit', ['$v', ['z0f1']], 'support'], 0, ctxW);
  st.events.length = 0;
  Board.addStatus(st, a, { kind: 'buff' });
  eq('move: main to GY = 1', run(st, ['move', ['$v', [a]], 'gy']), 1);
  eq(
    'move: in the GY, zone freed, statuses ended',
    [st.objs[a].place, st.zones.z0f0.main, st.objs[a].statuses],
    [{ at: 'gy' }, null, []]
  );
  eq('move: the GY pile lists it', st.gy[0], [a, b]);
  eq('main leaves: its supports die after it (by rule)', moves(st), [
    [a, 'z0f0 main', 'gy', 'effect'],
    [b, 'z0f0 support', 'gy', 'rule'],
  ]);
  eq('suppressed: a summon in the GY', Board.suppressed(st, a), true);
  st.events.length = 0;
  const under = st.zones.z0f1.supports[0];
  eq(
    'move: a Lesser Summon leaving the board vanishes',
    [run(st, ['move', ['$v', [lv]], 'exile']), st.objs[lv].place, st.exile[0]],
    [1, { at: 'none' }, []]
  );
  eq('main leaves: a normal support of a lesser main still goes to the GY', st.objs[under].place, { at: 'gy' });
  eq('move: vanish recorded as a move to none', moves(st)[0], [lv, 'z0f1 main', 'none', 'effect']);
  st.events.length = 0;
  // the summon rule (owner 2026-12-13): a summoned card that left the board is a plain card again, it can go anywhere
  eq('move: in the GY it is a card again', [Board.isCard(st.objs[a]), Board.isSummon(st.objs[a])], [true, false]);
  eq('move: so it can go to the hand', [run(st, ['move', ['$v', [a]], 'hand']), st.objs[a].place], [1, { at: 'hand' }]);
  eq('move: and to the deck', [run(st, ['move', ['$v', [a]], 'deckTop']), st.objs[a].place], [1, { at: 'deck' }]);
  run(st, ['move', ['$v', [a]], 'gy']);
  eq(
    'move: GY -> exile',
    [run(st, ['move', ['$v', [a]], 'exile']), st.gy[0].includes(a), st.exile[0]],
    [1, false, [a]]
  );
  eq('move: already there = 0', run(st, ['move', ['$v', [a]], 'exile']), 0);
  eq('move: a gone Lesser Summon cannot move', run(st, ['move', ['$v', [lv]], 'gy']), 0);
  eq('move: of nothing = 0', run(st, ['move', ['$v', []], 'gy']), 0);
  st = fresh();
  const x = cast(st, 'wolf', 0),
    y = cast(st, 'wolf', 0);
  eq('move: several objects, 1 if any moved', run(st, ['move', ['$v', [x, y]], 'gy']), 1);
  eq('move: in set order', st.gy[0], [x, y]);
  st = fresh();
  const o1 = cast(st, 'wolf', 1);
  run(st, ['move', ['$v', [o1]], 'gy']);
  eq('move: to its owner’s GY', [st.gy[0], st.gy[1]], [[], [o1]]);

  // ---- board-to-board (Board.place: shift, main <-> support)
  st = fresh();
  const m = cast(st, 'wolf', 0),
    sp = run(st, ['SummonUnit', ['$v', ['z0f0']], 'support'], 0, ctxW);
  st.events.length = 0;
  eq(
    'place: shift the main to an empty zone takes its supports? no: supports die',
    [Board.place(st, m, 'z0f1', 'main', 'effect'), st.objs[sp].place],
    [1, { at: 'gy' }]
  );
  eq('place: shift = one move board -> board', moves(st)[0], [m, 'z0f0 main', 'z0f1 main', 'effect']);
  eq('place: onto an occupied main fails', Board.place(st, cast(st, 'wolf', 0), 'z0f1', 'main', 'effect'), 0);
  st = fresh();
  const m2 = cast(st, 'wolf', 0),
    s3 = run(st, ['SummonUnit', ['$v', ['z0f0']], 'support'], 0, ctxW);
  eq(
    'place: a support becomes the main once the main left (Shieldguard style)',
    [Board.place(st, s3, 'z0f2', 'main', 'effect'), st.zones.z0f0.supports, st.objs[s3].place.zone],
    [1, [], 'z0f2']
  );
  eq(
    'place: a summon in the GY back to the board (revive)',
    [Board.place(st, (run(st, ['move', ['$v', [m2]], 'gy']), m2), 'z0f0', 'main', 'effect'), st.gy[0]],
    [1, []]
  );

  // ---- the main-leaves rule is a dictionary function (an "instead" map can change it)
  st = fresh();
  const g = cast(st, 'wolf', 0),
    g1 = run(st, ['SummonUnit', ['$v', ['z0f0']], 'support'], 0, ctxW),
    g2 = run(st, ['SummonUnit', ['$v', ['z0f0']], 'support'], 0, ctxW);
  const shieldguard = Dict.extend(Dict.BASE, {
    name: 'mainLeft',
    fn: (c, args) => {
      const z = c.state.zones[c.ev(args[0])[1]]; // [the main that left, its zone]
      return z.supports.length ? Board.place(c.state, z.supports[0], z.key, 'main', 'rule') : 0;
    },
  });
  run(st, ['move', ['$v', [g]], 'gy'], 0, { dict: shieldguard });
  eq(
    'mainLeft map: the top support becomes the main, the other stays beneath',
    [st.zones.z0f0.main, st.zones.z0f0.supports, st.objs[g2].place.role],
    [g2, [g1], 'main']
  );

  // ---- sets and values
  st = fresh();
  const q = cast(st, 'wolf', 0),
    qs = run(st, ['SummonUnit', ['$v', ['z0f0']], 'support'], 0, ctxW),
    qe = cast(st, 'wall', 0),
    ql = run(st, ['SummonLesserEnchantment', 'seed', null], 0),
    qf = cast(st, 'wolf', 1);
  run(st, ['move', ['$v', [qe]], 'gy']);
  eq('summons: mine on the board, all roles', run(st, ['summons', 'me', 'board', 'all']), [q, qs, ql]);
  eq(
    'summons: main / support / lesser',
    [
      run(st, ['summons', 'me', 'board', 'main']),
      run(st, ['summons', 'me', 'board', 'support']),
      run(st, ['summons', 'any', 'any', 'lesser']),
    ],
    [[q, ql], [qs], [ql]]
  );
  eq('summons: the foe’s, any place', run(st, ['summons', 'foe', 'any', 'all']), [qf]);
  eq(
    'summons: none in the GY (a summon that left the board is a card again, owner 2026-12-13)',
    run(st, ['summons', 'me', 'gy', 'all']),
    []
  );
  eq('summons: seen from player 1', run(st, ['summons', 'me', 'board', 'all'], 1), [qf]);
  eq('zones: my empty front', run(st, ['zones', 'me', 'front', 'empty']), ['z0f1', 'z0f2', 'z0f3', 'z0f4']);
  eq('zones: occupied, any side', run(st, ['zones', 'any', 'any', 'occupied']), ['z0f0', 'z0b1', 'z1f0']);
  eq(
    'zones: an unusable zone still counts as a zone',
    (Board.addZoneStatus(st, 'z0f4', { kind: 'unusable' }), run(st, ['zones', 'me', 'front', 'empty']).length),
    4
  );
  eq('adjacent: summons next to a summon (zone neighbours’ mains and supports)', run(st, ['adjacent', ['$v', [q]]]), [
    qf,
  ]);
  eq(
    'isSummon / isLesser',
    [
      run(st, ['isSummon', ['$v', [q, ql]]]),
      run(st, ['isLesser', ['$v', [q, ql]]]),
      run(st, ['isLesser', ['$v', [ql]]]),
    ],
    [1, 0, 1]
  );
  eq(
    'isUnit / isEnchantment (summons only: the card in the GY is neither)',
    [
      run(st, ['isUnit', ['$v', [q]]]),
      run(st, ['isUnit', ['$v', [qe]]]),
      run(st, ['isEnchantment', ['$v', [qe]]]),
      run(st, ['isEnchantment', ['$v', [ql]]]),
    ],
    [1, 0, 0, 1]
  );
  eq('isSummon of nothing is 0', run(st, ['isSummon', ['$v', []]]), 0);
  eq(
    'isIn board / gy',
    [
      run(st, ['isIn', ['$v', [q, qs]], 'board']),
      run(st, ['isIn', ['$v', [qe]], 'gy']),
      run(st, ['isIn', ['$v', [q, qe]], 'board']),
    ],
    [1, 1, 0]
  );
  eq(
    'row / column of a summon and a zone',
    [
      run(st, ['row', ['$v', [ql]]]),
      run(st, ['column', ['$v', [ql]]]),
      run(st, ['row', ['$v', ['z1f3']]]),
      run(st, ['column', ['$v', ['z1f3']]]),
    ],
    [1, 1, 0, 3]
  );
  eq(
    'row / column off the board = 0 (empty)',
    [run(st, ['row', ['$v', [qe]]]), run(st, ['column', ['$v', []]])],
    [0, 0]
  );
  eq(
    'owner / controller',
    [run(st, ['owner', ['$v', [qf]]]), run(st, ['controller', ['$v', [q]]]), run(st, ['owner', ['$v', ['z1b0']]])],
    [1, 0, 1]
  );
  check('values: the state version moves on every change (Engine.call cache)', st.ver > 0);
  const v0 = st.ver;
  run(st, ['move', ['$v', [q]], 'stack']);
  eq('values: a move that did not happen keeps the version (a summon never goes to the stack)', st.ver, v0);
});
