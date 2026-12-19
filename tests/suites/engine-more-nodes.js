// engine-more-nodes.js - nodes added for the old cards (Patch70+): union, players, outer, name, fix,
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
  const at2 = (g, id) => g.objs[id].place.at;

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
  run(st, ['addMap', ['$v', [w]], 'damageTo', num(0), 'passingResolved']);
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
  run(st, ['addMap', ['$v', [b2]], 'damageTo', ['subtract', ['prev'], num(1)], 'passingResolved']);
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
  // ---- action points: gainAP, spendAP (all or nothing)
  const t = Board.newState(pool.cards, { stops: [none, none] });
  for (const p of [0, 1]) for (let i = 0; i < 10; i++) Board.addCard(t, 'filler', p, 'deck');
  Turn.begin(t);
  const ap0 = Turn.ap(t, 0);
  eq('gainAP: the player gains n', [run(t, ['gainAP', me, num(2)]), Turn.ap(t, 0) - ap0], [1, 2]);
  eq('spendAP: spends n', [run(t, ['spendAP', me, num(2)]), Turn.ap(t, 0) - ap0], [1, 0]);
  eq(
    'spendAP: fewer than n = spends none, 0 (a cost not paid)',
    [run(t, ['spendAP', me, num(ap0 + 1)]), Turn.ap(t, 0)],
    [0, ap0]
  );
  eq('gainAP / spendAP: before the game begins = 0', run(st, ['gainAP', me, num(1)]), 0);

  // ---- sayYes
  eq(
    'sayYes: the player answers',
    [run(st, ['sayYes', me], 0, { choose: () => ['yes'] }), run(st, ['sayYes', me], 0, { choose: () => ['no'] })],
    [1, 0]
  );
  eq(
    'sayYes: the foe is asked when it names the foe',
    run(st, ['sayYes', ['player', 'foe']], 0, { choose: (p, o) => (p === 1 ? ['yes'] : ['no']) }),
    1
  );

  // ---- counters (a kind is any text, e.g. a card name)
  eq(
    'addCounter: n counters of a kind on each',
    [
      run(st, ['addCounter', ['$v', [b, b2]], ['string', 'Wolf'], num(2)]),
      run(st, ['counters', ['$v', [b, b2]], ['string', 'Wolf']]),
    ],
    [1, 4]
  );
  eq(
    'addCounter: the kind can be read from the game (a name)',
    [
      run(st, ['addCounter', ['$v', [b]], ['name', ['$v', [w]]], num(1)]),
      run(st, ['counters', ['$v', [b]], ['string', 'Wolf']]),
    ],
    [1, 3]
  );
  eq(
    'removeCounter: up to n; none left = the status goes',
    [
      run(st, ['removeCounter', ['$v', [b]], ['string', 'Wolf'], num(5)]),
      run(st, ['counters', ['$v', [b]], ['string', 'Wolf']]),
      st.objs[b].statuses.some(x => x.kind === 'counter'),
    ],
    [1, 0, false]
  );
  eq('removeCounter: none of that kind = 0', run(st, ['removeCounter', ['$v', [b]], ['string', 'Wolf'], num(1)]), 0);

  // ---- hasWrapper
  eq(
    'hasWrapper: a summon dealt damage, one whose damage was denied, a player who has not paid',
    [
      run(st, ['hasWrapper', ['$v', [b2]], 'damage']),
      run(st, ['hasWrapper', ['$v', [w]], 'damage']),
      run(st, ['hasWrapper', me, 'paid']),
    ],
    [1, 0, 0]
  );
  run(st, ['payLife', me, num(1)]);
  eq('hasWrapper: after paying life', run(st, ['hasWrapper', me, 'paid']), 1);

  // ---- move to the board: a Summon in a GY / exile returns as a main summon of the spell's controller
  Board.move({ state: st, controller: 1 }, b2, 'gy');
  eq(
    "move to board: from the GY into an empty zone of its row, under the spell's controller",
    [
      run(st, ['move', ['$v', [b2]], 'board'], 0),
      st.objs[b2].place.at,
      st.zones[st.objs[b2].place.zone].owner,
      Board.ctl(st, b2),
    ],
    [1, 'board', 0, 0]
  );
  eq('move to board: fresh (no statuses kept)', st.objs[b2].statuses, []);
  eq(
    'move to board: one already on the board or a card = 0',
    [run(st, ['move', ['$v', [w]], 'board']), run(st, ['move', ['cards', me, 'deck'], 'board'])],
    [0, 0]
  );
  // ---- choose / mode outside the stack: asked now; a mode whose cond is 0 is not offered
  const asked = [];
  const pickSecond = (p, o) => (asked.push(o), [o[o.length - 1]]);
  eq(
    'choose: the chosen mode runs (asked now outside the stack)',
    [
      run(
        st,
        [
          'choose',
          'me',
          ['mode', num(1), ['gainLife', me, num(1)]],
          ['mode', num(0), ['gainLife', me, num(5)]],
          ['gainLife', me, num(2)],
        ],
        0,
        { choose: pickSecond }
      ),
      asked[0],
    ],
    [1, ['mode1', 'mode3']]
  );
  eq('mode: on its own, just its statement', run(st, ['mode', num(0), ['value', 7]]), 7);
  eq('choose: no mode offered = 0', run(st, ['choose', 'me', ['mode', num(0), ['gainLife', me, num(1)]]]), 0);

  // ---- isFrame, castFree
  const g2 = Board.newState(pool.cards, { stops: [none, none] });
  for (const p of [0, 1]) for (let i = 0; i < 10; i++) Board.addCard(g2, 'filler', p, 'deck');
  Turn.begin(g2);
  const fl = Board.addCard(g2, 'filler', 1, 'gy'),
    wc = Board.addCard(g2, 'wolf', 1, 'gy'),
    ws = Board.summon(Engine.ctx({ state: g2, controller: 0 }), 'wolf', 0, 0, 'z0f0', 'main');
  eq(
    'isFrame: a card of that frame',
    [
      run(g2, ['isFrame', ['$v', [wc]], 'summonUnit']),
      run(g2, ['isFrame', ['$v', [fl]], 'summonUnit']),
      run(g2, ['isFrame', ['$v', [ws]], 'summonUnit']),
    ],
    [1, 0, 1] // a summoned card is that card (owner 2026-12-13)
  );
  eq(
    'castFree: cast by its owner from its GY, on top of the stack, a free cast event',
    [
      run(g2, ['castFree', ['$v', [wc]], 'both'], 0),
      at2(g2, wc),
      g2.objs[wc].controller,
      g2.events.some(e => e.type === 'cast' && e.what === wc && e.free),
    ],
    [1, 'stack', 1, true]
  );
  eq(
    'castFree: a card on the stack already / a summon = 0',
    [run(g2, ['castFree', ['$v', [wc]], 'both']), run(g2, ['castFree', ['$v', [ws]], 'both'])],
    [0, 0]
  );

  // ---- nodes of the catalog that had no engine meaning (Patch88): hasType, rename, cantAttack, win
  const pas = (id, effect, more) =>
    card(
      id,
      'summonUnit',
      Object.assign(
        {
          summonPower: 1,
          summonHp: 5,
          passive: [Object.assign(NodeCatalog.newSpell('passive', 'summonUnit'), { effect })],
        },
        more
      )
    );
  const all2 = ['summons', 'any', 'board', 'main'],
    P = EngineLoader.load(
      Kit.pool([
        card('beast', 'summonUnit', { name: 'Beast', types: ['Beast', 'Cat'], summonPower: 2, summonHp: 2 }),
        card('rock', 'summonUnit', { name: 'Rock', summonPower: 2, summonHp: 2 }),
        card('filler', 'spell', {
          spellHp: 1,
          defaultSpell: Object.assign(NodeCatalog.newSpell('default'), { effect: [['draw', me, num(1)]] }),
        }),
        pas('namer', [['rename', foes, 'Nobody']]),
        pas('namer2', [['rename', ['filter', all2, ['sameText', ['name', ['it']], ['string', 'Nobody']]], 'Somebody']]),
        pas('calm', [['cantAttack', foes]]),
      ])
    );
  eq('missing nodes fixture: loads', P.errors, []);
  const fresh = () => {
    const gm = Board.newState(P.cards, Kit.cfg({ stops: [none, none] })); // the test hero (tests/avatar-kit.js)
    for (const p of [0, 1]) for (let i = 0; i < 12; i++) Board.addCard(gm, 'filler', p, 'deck');
    Turn.begin(gm);
    return Kit.toMain(gm);
  };
  let gm = fresh();
  const cat = unit(gm, 'beast', 0, 'z0f0'),
    rock = unit(gm, 'rock', 0, 'z0f1');
  const type = (ids, t) => run(gm, ['hasType', ['$v', ids], t]);
  eq(
    'hasType: one object, any of its types',
    [type([cat], 'Beast'), type([cat], 'Cat'), type([rock], 'Beast')],
    [1, 1, 0]
  );
  eq('hasType: every object must have it; none = 0', [type([cat, rock], 'Beast'), type([], 'Beast')], [0, 0]);
  const cc = Board.addCard(gm, 'beast', 0, 'hand');
  eq(
    'hasType: a card too; a player or a zone has none',
    [type([cc], 'Cat'), type([0], 'Cat'), type(['z0f0'], 'Cat')],
    [1, 0, 0]
  );
  eq('hasType: any case', [type([cat], 'beast'), type([cat], 'CAT')], [1, 1]);
  // ---- the type tree (owner 2026-12-12): the loader takes the type vocabularies (config/types/); a type counts as itself, as
  // every other name of its entry (aliases) and as every group above it: a Dog is a Mammal. A type in no vocabulary is only itself.
  {
    const vocab = {
        format: 'species',
        version: 1,
        nodes: [
          ['Animal', ['animals'], -1],
          ['Mammal', ['mammals', 'Mammalia'], 0],
          ['Canis', [], 1],
          ['Dog', ['domestic dog', 'Canis lupus familiaris'], 2],
          ['Gray Wolf', ['wolf'], 2],
          ['Bird', [], 0],
        ],
      },
      jobs = {
        format: 'jobs',
        version: 1,
        nodes: [
          ['Fighter', [], -1],
          ['Knight', ['knights'], 0],
        ],
      },
      T = EngineLoader.load(
        [
          card('dog', 'summonUnit', { name: 'Rex', types: ['Dog', 'Knight'], summonPower: 1, summonHp: 1 }),
          card('pup', 'summonUnit', { name: 'Pup', types: ['domestic dog'], summonPower: 1, summonHp: 1 }),
          card('odd', 'summonUnit', { name: 'Odd', types: ['Ghost'], summonPower: 1, summonHp: 1 }),
          card('mam', 'summonUnit', { name: 'Mam', types: ['Mammal'], summonPower: 1, summonHp: 1 }),
          card('filler', 'spell', {
            spellHp: 1,
            defaultSpell: Object.assign(NodeCatalog.newSpell('default'), { effect: [['draw', me, num(1)]] }),
          }),
        ],
        { types: [vocab, jobs] }
      );
    eq('type tree: loads', T.errors, []);
    const g = Board.newState(T.cards, { stops: [none, none] });
    for (const p of [0, 1]) for (let i = 0; i < 12; i++) Board.addCard(g, 'filler', p, 'deck');
    Turn.begin(g);
    const rex = unit(g, 'dog', 0, 'z0f0'),
      pup = unit(g, 'pup', 0, 'z0f1'),
      odd = unit(g, 'odd', 0, 'z0f2'),
      is = (id, t) => run(g, ['hasType', ['$v', [id]], t]);
    eq(
      'type tree: a Dog is a Dog, a Canis, a Mammal, an Animal',
      ['Dog', 'Canis', 'Mammal', 'Animal'].map(t => is(rex, t)),
      [1, 1, 1, 1]
    );
    eq(
      'type tree: ... by any of their names (aliases), any case',
      ['domestic dog', 'canis lupus familiaris', 'mammals', 'MAMMALIA', 'animals'].map(t => is(rex, t)),
      [1, 1, 1, 1, 1]
    );
    eq(
      'type tree: not a sibling or a cousin',
      ['Gray Wolf', 'wolf', 'Bird'].map(t => is(rex, t)),
      [0, 0, 0]
    );
    const mam = unit(g, 'mam', 1, 'z1f0');
    eq(
      'type tree: a group is not one of its members',
      ['Dog', 'Mammal', 'Animal'].map(t => is(mam, t)),
      [0, 1, 1]
    );
    eq(
      'type tree: a type printed by its alias is the same entry',
      ['Dog', 'Mammal', 'domestic dog'].map(t => is(pup, t)),
      [1, 1, 1]
    );
    eq(
      'type tree: each vocabulary counts (jobs)',
      ['Knight', 'knights', 'Fighter'].map(t => is(rex, t)),
      [1, 1, 1]
    );
    eq(
      'type tree: a type in no vocabulary is only itself',
      ['Ghost', 'ghost', 'Animal'].map(t => is(odd, t)),
      [1, 1, 0]
    );
    eq('type tree: a card in the hand too', is(Board.addCard(g, 'pup', 0, 'hand'), 'Animal'), 1);
    const broken = EngineLoader.load([], { types: [{ format: 'x', version: 1, nodes: [['A', [], 3]] }] });
    eq('type tree: a broken vocabulary is a load error', broken.errors, ['types: x: node 0 (A): bad parent 3']);
    // the replay keeps the vocabularies it was played with, so it plays again the same after the files change
    const rp = Replay.make({ cards: [], cfg: {}, decks: [[], []], cmds: [], types: [vocab] });
    eq('type tree: a replay holds its vocabularies', rp.types, [vocab]);
    eq('type tree: an old replay has none', Replay.make({ cards: [], cfg: {}, decks: [[], []], cmds: [] }).types, []);
  }

  // rename: a map on name, newest wins; the view shows it
  const nm = id => run(gm, ['name', ['$v', [id]]]);
  const namer = unit(gm, 'namer', 1, 'z1f0');
  eq('rename: its foes are named that, nobody else', [nm(cat), nm(rock), nm(namer)], ['Nobody', 'Nobody', 'namer']);
  eq(
    'rename: both seats see the new name',
    [0, 1].map(p => EngineView.see(gm, p).objs[cat].name),
    ['Nobody', 'Nobody']
  );
  unit(gm, 'namer2', 1, 'z1f1');
  eq('rename: a newer one reads the older one', nm(cat), 'Somebody');
  run(gm, ['move', ['$v', [namer]], 'gy']);
  eq('rename: ends with its source', [nm(cat), EngineView.see(gm, 1).objs[cat].name], ['Beast', 'Beast']);
  const cat2 = unit(gm, 'beast', 0, 'z0f2');
  eq(
    'rename: none = the printed name (no numbering since owner 2026-12-13)',
    EngineView.see(gm, 0).objs[cat2].name,
    'Beast'
  );

  // cantAttack: neither the attack command nor an effect's attack
  gm = fresh();
  const a1 = unit(gm, 'rock', 0, 'z0f1'),
    calm = unit(gm, 'calm', 1, 'z1f4');
  Kit.combat(gm, 0); // the Combat spell: attack counters
  eq('cantAttack: the attack command is refused', Turn.act(gm, 0, { t: 'attack', obj: a1 }), 'cannot');
  eq('cantAttack: an effect cannot make it attack', [run(gm, ['attack', ['$v', [a1]]]), gm.stack], [0, []]);
  eq('cantAttack: others can', run(gm, ['attack', ['$v', [calm]]], 1), 1);
  gm = fresh();
  const a2 = unit(gm, 'rock', 0, 'z0f1'),
    calm2 = unit(gm, 'calm', 1, 'z1f4');
  Kit.combat(gm, 0); // the Combat spell: attack counters
  run(gm, ['move', ['$v', [calm2]], 'gy']);
  eq('cantAttack: ends with its source', Turn.act(gm, 0, { t: 'attack', obj: a2 }), null);

  // win: at once; the first result stays; both = a draw
  gm = fresh();
  eq('win: the player wins', [run(gm, ['win', me], 1), gm.result], [1, { winner: 1, why: 'effect' }]);
  eq('win: a decided game stays decided', [run(gm, ['win', me], 0), gm.result.winner], [0, 1]);
  eq('win: no more commands', Turn.act(gm, 0, { t: 'activate', obj: 'player', i: 1 }), 'over');
  gm = fresh();
  run(gm, ['win', ['players', 'any']]);
  eq('win: both at once = a draw', gm.result, { winner: null, why: 'effect' });
  gm = fresh();
  run(gm, ['payLife', me, num(30)]);
  run(gm, ['win', me]);
  Damage.check(gm);
  eq('win: before the life check of the same spell: the win stands', gm.result.winner, 0);
});
