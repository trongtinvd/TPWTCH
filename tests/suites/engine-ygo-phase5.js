// engine-ygo-phase5.js - the engine work for phase 5 of the "YGO: Tearlaments Ishizu" pack (owner 2026-12-16): the engine rule
// canArrive(player, object) and history kind mainSummons (El Shaddoll Winda); a passiveMap on stackHp (Predaplant Dragostapelia).
Tests.add('engine-ygo-phase5', () => {
  const { eq } = Tests.ctx;
  const num = x => ['value', x],
    me = ['player', 'me'];
  const C = NodeCatalog;
  const card = (id, frame, more) => Object.assign(C.setFrame(C.emptyCard(), frame), { id, name: id, spellHp: 1 }, more);
  const spell = (kind, more) => Object.assign(C.newSpell(kind, 'spell'), more);
  const filler = card('filler', 'spell');
  filler.defaultSpell.effect = [['draw', me, num(1)]];
  const pup = card('pup', 'summonUnit', { name: 'Pup', summonPower: 1, summonHp: 1 });
  // gate: while it is on the board, a player who already had a main summon arrive this turn gets no other one
  const gate = card('gate', 'summonUnit', { name: 'Gate', summonPower: 1, summonHp: 5 });
  gate.passive = [
    spell('passive', {
      name: 'Once',
      in: ['board'],
      effect: [
        [
          'passiveMap',
          ['players', 'any'],
          'canArrive',
          [
            'and',
            ['previousValue'],
            ['not', ['greaterThan', ['history', ['callArg', 'player'], 'mainSummons', 'turn'], num(0)]],
          ],
        ],
      ],
    }),
  ];
  // hunter: stack objects whose source card has a prey counter get -2 stack HP
  const hunter = card('hunter', 'summonUnit', { name: 'Hunter', summonPower: 1, summonHp: 5 });
  hunter.passive = [
    spell('passive', {
      name: 'Prey',
      in: ['board'],
      effect: [
        [
          'passiveMap',
          [
            'filter',
            ['stackObjects', 'any'],
            ['greaterThan', ['counters', ['cardOf', ['it']], ['string', 'prey']], num(0)],
          ],
          'stackHp',
          ['subtract', ['previousValue'], num(2)],
        ],
      ],
    }),
  ];
  // buzzer: an activate spell with stack HP 1
  const buzzer = card('buzzer', 'summonUnit', { name: 'Buzzer', summonPower: 1, summonHp: 3 });
  buzzer.activate = [
    spell('activate', { name: 'Buzz', speed: 'Fast', hp: 1, in: ['board'], effect: [['gainLife', me, num(1)]] }),
  ];
  const pool = EngineLoader.load(Kit.pool([filler, pup, gate, hunter, buzzer]));
  eq('ygo phase 5 engine: fixture cards load', pool.errors, []);
  eq(
    'validator: a passiveMap on canArrive and on stackHp is valid',
    [gate, hunter].flatMap(c => C.validateCard(c).filter(e => e.level === 'error')),
    []
  );

  const none = { opp: {}, own: {} };
  const game = () => {
    const st = Board.newState(pool.cards, Kit.cfg({ stops: [none, none] }));
    for (const p of [0, 1]) for (let i = 0; i < 12; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    Kit.toMain(st); // the test hero's Value spell (1 point)
    return st;
  };
  const go = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));
  const answer = (st, ids) => go(st, st.choice.player, 'answer', { ids });
  const passAll = st => {
    for (let i = 0; i < 40 && (st.stack.length || st.choice); i++)
      if (st.choice) answer(st, st.choice.options.slice(0, st.choice.n));
      else go(st, st.turn.priority, 'pass');
  };
  let asked = 0;
  const run = (st, n, p, self) =>
    Engine.run(n, { state: st, controller: p || 0, self, choose: (w, o, k) => (asked++, o.slice(0, k)) });
  const add = (st, id, p, where) => Board.addCard(st, id, p, where);
  const put = (st, id, p, zone, role) => {
    const s = Board.summon(Engine.ctx({ state: st, controller: p }), id, p, p, zone, role || 'main');
    st.pending = [];
    return s;
  };
  const mains = (st, p) => run(st, ['history', ['$v', p], 'mainSummons', 'turn']);
  const summons = (st, p) => run(st, ['history', ['$v', p], 'summons', 'turn']);

  // ======== history mainSummons ========
  {
    const st = game();
    put(st, 'pup', 0, 'z0f0');
    eq('mainSummons: a main arrival counts', mains(st, 0), 1);
    eq('mainSummons: a Lesser Summon put under a main', !!put(st, 'pup', 0, 'z0f0', 'support'), true);
    eq('mainSummons: a support does not count (summons counts it)', [mains(st, 0), summons(st, 0)], [1, 2]);
    eq('mainSummons: the foe has none', mains(st, 1), 0);
    eq('canArrive: 1 by default', run(st, ['canArrive', ['$v', [0]], ['$v', []]]), 1);
  }

  // ======== canArrive: Gate ========
  {
    const st = game();
    put(st, 'gate', 0, 'z0f0'); // Gate's own arrival counts for its controller
    eq(
      'canArrive: after one main arrival this turn, 0 for that player',
      run(st, ['canArrive', ['$v', [0]], ['$v', []]]),
      0
    );
    eq('canArrive: the foe had none: 1', run(st, ['canArrive', ['$v', [1]], ['$v', []]]), 1);
    const n0 = Object.keys(st.objs).length;
    asked = 0;
    eq('canArrive: a Lesser Summon is refused', run(st, ['summonLesserUnit', 'pup', ['$v', []]], 0), 0);
    eq('canArrive: no object was made, no question asked', [Object.keys(st.objs).length, asked], [n0, 0]);
    const inGy = add(st, 'pup', 0, 'gy');
    eq('canArrive: a move to the board is refused', run(st, ['move', ['$v', [inGy]], 'board'], 0), 0);
    eq('canArrive: the card stays in the GY, no question asked', [st.objs[inGy].place.at, asked], ['gy', 0]);
    eq('canArrive: Board.summon is refused too', put(st, 'pup', 0, 'z0f1'), null);
    eq('canArrive: a support is not asked', !!put(st, 'pup', 0, 'z0f0', 'support'), true);
    // the foe: the first arrival is allowed, the second refused
    eq('canArrive: the foe’s first main summon arrives', !!run(st, ['summonLesserUnit', 'pup', ['$v', []]], 1), true);
    eq('canArrive: the foe’s second is refused', run(st, ['summonLesserUnit', 'pup', ['$v', []]], 1), 0);
    // a cast whose summon is refused: the card goes to the GY
    const c = add(st, 'pup', 0, 'hand');
    eq('canArrive: the cast itself is allowed', !go(st, 0, 'cast', { card: c }), true);
    passAll(st);
    eq('canArrive: the refused summoning cast ends in the GY', st.objs[c].place.at, 'gy');
    // a new turn: counted again from 0
    Kit.endTurn(st, 0);
    passAll(st);
    eq('canArrive: a new turn starts the count again', run(st, ['canArrive', ['$v', [0]], ['$v', []]]), 1);
    eq('canArrive: so a summon arrives', !!run(st, ['summonLesserUnit', 'pup', ['$v', []]], 0), true);
  }
  {
    // without Gate: as many as wanted
    const st = game();
    put(st, 'pup', 0, 'z0f0');
    eq('canArrive: without the passive a second summon arrives', !!put(st, 'pup', 0, 'z0f1'), true);
  }

  // ======== a passiveMap on stackHp ========
  {
    const st = game();
    put(st, 'hunter', 0, 'z0f0');
    const b = put(st, 'buzzer', 1, 'z1f0');
    go(st, 0, 'cast', { card: add(st, 'filler', 0, 'hand') }); // the foe gets priority
    eq('stackHp map: the foe activates Buzz', !go(st, 1, 'activate', { obj: b, i: 0 }), true);
    const ab = st.stack.find(x => st.objs[x].type === 'ability');
    eq('stackHp map: no prey counter: its stack HP is 1', run(st, ['stackHp', ['$v', [ab]]]), 1);
    run(st, ['addCounter', ['$v', [b]], ['string', 'prey'], num(1)], 0);
    eq('stackHp map: a prey counter on its source: -1', run(st, ['stackHp', ['$v', [ab]]]), -1);
    Stack.check(st);
    eq('stackHp map: the state check leaves it on the stack (owner 2026-12-16)', st.stack.includes(ab), true);
    go(st, 0, 'pass');
    go(st, 1, 'pass');
    eq('stackHp map: countered when it would resolve', st.stack.includes(ab), false);
  }
});
