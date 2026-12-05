// engine-more-nodes.js - nodes added for the old cards (Patch70+, Docs/CARD_REVIEW.md "Built"): union, players, outer, name, fix,
// damageTo (an engine function: how much damage an object takes).
Tests.add('engine-more-nodes', () => {
  const { eq } = Tests.ctx;
  const card = (id, frame, more) =>
    Object.assign(NodeCatalog.setFrame(NodeCatalog.emptyCard(), frame), { id, name: id }, more);
  const num = x => ['value', x];
  const me = ['player', 'me'];
  const peek = card('peek', 'spell', { spellHp: 1 });
  peek.defaultSpell.effect = [['gainLife', me, ['fix', ['count', ['cards', me, 'hand']]]]];
  const pool = EngineLoader.load([
    card('wolf', 'summonUnit', { summonPower: 3, summonHp: 2, name: 'Wolf' }),
    card('bear', 'summonUnit', { summonPower: 1, summonHp: 5 }),
    card('filler', 'spell', {
      spellHp: 1,
      defaultSpell: Object.assign(NodeCatalog.newSpell('default'), { effect: [['draw', me, num(1)]] }),
    }),
    peek,
  ]);
  eq('more nodes fixture: loads', pool.errors, []);
  const first = (w, o, n) => o.slice(0, n);
  const run = (st, tree, p, extra) =>
    Engine.run(tree, Object.assign({ state: st, controller: p || 0, choose: first }, extra));
  const unit = (st, id, p, zone) =>
    Engine.run(['SummonUnit', ['$v', [zone]], 'main'], {
      state: st,
      controller: p,
      card: { cardId: id, owner: p },
      choose: first,
    });
  const st = Board.newState(pool.cards);
  const w = unit(st, 'wolf', 0, 'z0f0'),
    b = unit(st, 'bear', 1, 'z1f0'),
    b2 = unit(st, 'bear', 1, 'z1f3');
  const foes = ['summons', 'foe', 'board', 'main'];

  // ---- union, players
  eq(
    'union: every object of the sets, each once, in order',
    run(st, ['union', ['summons', 'me', 'board', 'main'], foes, ['summons', 'any', 'board', 'main']]),
    [w, b, b2]
  );
  eq('union: of empty sets = empty', run(st, ['union', ['self'], ['self']]), []);
  eq(
    'players: any = you, then your foe',
    [run(st, ['players', 'any'], 1), run(st, ['players', 'me'], 1), run(st, ['players', 'foe'], 1)],
    [[1, 0], [1], [0]]
  );
  eq(
    'players: a set of players works in a player slot (draw)',
    NodeCatalog.validateCard(
      Object.assign(card('x', 'spell'), {
        defaultSpell: Object.assign(NodeCatalog.newSpell('default'), {
          effect: [['draw', ['players', 'any'], num(1)]],
        }),
      })
    ).filter(e => e.level === 'error'),
    []
  );
  eq('union: summons and players as one target set', run(st, ['union', foes, ['players', 'foe']]), [b, b2, 1]);

  // ---- outer: the it of the filter around this one
  eq(
    'outer: the foe bears in the same column as one of my summons',
    run(st, [
      'filter',
      foes,
      ['count', ['filter', ['summons', 'me', 'board', 'main'], ['equal', ['column', ['it']], ['column', ['outer']]]]],
    ]),
    [b]
  );
  eq('outer: none around = empty', run(st, ['outer']), []);

  // ---- name
  eq(
    'name: the printed name of the first object; none = ""',
    [run(st, ['name', ['$v', [w]]]), run(st, ['name', ['$v', [b]]]), run(st, ['name', ['self']])],
    ['Wolf', 'bear', '']
  );
  eq('name: compared with sameText', run(st, ['sameText', ['name', ['$v', [w]]], ['string', 'Wolf']]), 1);

  // ---- damageTo: an engine function; a map to 0 denies damage (dealDamage, combat, hitStack)
  run(st, ['addMap', ['$v', [w]], 'damageTo', num(0), 'endOfTurn']);
  eq(
    'damageTo: mapped to 0, the summon takes no damage (and no damage event)',
    [
      run(st, ['dealDamage', ['$v', [w, b]], num(2), 'normal']),
      run(st, ['hp', ['$v', [w]]]),
      run(st, ['hp', ['$v', [b]]]),
    ],
    [1, 2, 3]
  );
  eq('damageTo: unmapped = the damage as dealt', run(st, ['damageTo', ['$v', [b]], num(4)]), 4);
  run(st, ['addMap', ['$v', [b2]], 'damageTo', ['subtract', ['prev'], num(1)], 'endOfTurn']);
  eq(
    'damageTo: a map can lower it (prev - 1)',
    [run(st, ['dealDamage', ['$v', [b2]], num(3), 'normal']), run(st, ['hp', ['$v', [b2]]])],
    [1, 3]
  );

  // ---- fix: read when put on the stack
  const none = { opp: {}, own: {} };
  const g = Board.newState(pool.cards, { stops: [none, none] });
  for (const p of [0, 1]) for (let i = 0; i < 10; i++) Board.addCard(g, 'filler', p, 'deck');
  Turn.begin(g);
  const pk = Board.addCard(g, 'peek', 0, 'hand'),
    hand = g.hand[0].length - 1; // peek leaves the hand when cast
  Turn.act(g, 0, { t: 'cast', card: pk });
  eq('fix: stored on the stack object', g.objs[pk].stackObj.fixed, [hand]);
  Board.fromTop(Engine.ctx({ state: g, controller: 0 }), 0, 3, 'hand', 'draw');
  Turn.act(g, g.turn.priority, { t: 'pass' });
  Turn.act(g, g.turn.priority, { t: 'pass' });
  eq(
    'fix: the number read when cast, not at resolution (3 more cards drawn in between)',
    run(g, ['life', ['$v', 0]]),
    20 + hand
  );
  eq('fix: outside the stack, read now', run(g, ['fix', num(7)]), 7);
});
