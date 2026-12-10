// engine-known.js - js/engine/known.js: what a player may try never tells them something they cannot see (owner 2026-12-11). A
// condition that fails only because of hidden things does not refuse the action: it is paid for and fizzles at resolution.
Tests.add('engine-known', () => {
  const { eq } = Tests.ctx;
  const n = x => ['value', x],
    me = ['player', 'me'],
    foe = ['player', 'foe'];
  const spell = (id, o) => {
    const c = Object.assign(NodeCatalog.setFrame(NodeCatalog.emptyCard(), 'spell'), { id, name: id, spellHp: 1 });
    Object.assign(c.defaultSpell, { speed: 'Quick', effect: [['draw', me, n(1)]] }, o);
    return c;
  };
  const foeHand = t => ['count', ['filter', ['cards', foe, 'hand'], t]];
  const pool = EngineLoader.load(
    EngineCards.all().concat([
      spell('filler'),
      spell('handSize', { cond: ['greaterThan', ['count', ['cards', foe, 'hand']], n(5)] }),
      spell('handUnit', { cond: foeHand(['isFrame', ['it'], 'summonUnit']), cost: [['payLife', me, n(2)]] }),
      spell('topName', {
        cond: ['count', ['filter', ['nth', ['cards', me, 'deck'], n(1)], ['isFrame', ['it'], 'summonUnit']]],
      }),
      spell('myDeck', { cond: ['count', ['filter', ['cards', me, 'deck'], ['isFrame', ['it'], 'summonUnit']]] }),
      spell('myBoard', { cond: ['count', ['summons', 'me', 'board', 'main']] }),
      spell('onlyEnch', {
        params: [
          {
            name: 't',
            value: [
              'target',
              'me',
              ['filter', ['summons', 'foe', 'board', 'main'], ['isEnchantment', ['it']]],
              n(1),
              'required',
            ],
          },
        ],
        effect: [['move', ['param', 't'], 'gy']],
      }),
    ])
  );
  eq('known: the cards load', pool.errors, []);
  const none = { opp: {}, own: {} };
  const ID = Object.fromEntries(EngineCards.all().map(c => [c.name, c.id]));
  const game = () => {
    const st = Board.newState(pool.cards, { stops: [none, none] });
    for (const p of [0, 1]) for (let i = 0; i < 12; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    return st;
  };
  const put = (st, name, p, zone) => {
    const s = Board.summon(Engine.ctx({ state: st, controller: p }), ID[name], p, p, zone, 'main');
    Turn.flow(st);
    return s;
  };
  const go = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));
  const settle = st => {
    for (let i = 0; i < 50 && (st.choice || st.stack.length); i++)
      if (st.choice) go(st, st.choice.player, 'answer', { ids: st.choice.options.slice(0, st.choice.n) });
      else go(st, st.turn.priority, 'pass');
    return st;
  };
  const life = (st, p) => Engine.run(['life', ['$v', p]], { state: st });
  const offers = (st, id) => EngineView.actions(st, 0).some(a => a.card === id || a.obj === id);

  // ---- Scout (activate, "a foe unit in its column") against a cloud
  const scout = (eye, under) => {
    const st = game();
    if (eye) put(st, 'King Eye', 1, 'z1f0');
    if (under) put(st, under, 1, 'z1f2');
    return [st, put(st, 'Scout', 0, 'z0f2')];
  };
  eq(
    'Scout: no clouds: offered only with a unit in its column',
    [offers(...scout(false, null)), offers(...scout(false, 'Archer'))],
    [false, true]
  );
  eq(
    'Scout: a cloud in its column: offered whatever it hides',
    [offers(...scout(true, null)), offers(...scout(true, 'Archer'))],
    [true, true]
  );
  let [st, sc] = scout(true, null);
  eq(
    'Scout: nothing under the cloud: accepted, its cost is paid',
    [go(st, 0, 'activate', { obj: sc, i: 0 }), st.objs[sc].place.at, st.stack.length],
    [null, 'gy', 1]
  );
  settle(st);
  const last = st.events.filter(e => e.type === 'resolve').pop();
  eq(
    'Scout: it fizzles at resolution, the cost stays paid',
    [last.fizzled, st.objs[sc].place.at, st.stack.length],
    [true, 'gy', 0]
  );
  [st, sc] = scout(true, 'Archer');
  go(st, 0, 'activate', { obj: sc, i: 0 });
  settle(st);
  eq(
    'Scout: a unit under the cloud: it works',
    [st.zones.z1f2.main, !!st.events.filter(e => e.type === 'resolve').pop().fizzled],
    [null, false]
  );

  // ---- what is known stays a refusal
  const cast = (id, f) => {
    const g = game();
    if (f) f(g);
    const c = Board.addCard(g, id, 0, 'hand');
    return [go(g, 0, 'cast', { card: c }), g, c];
  };
  const eye = g => put(g, 'King Eye', 1, 'z1f0');
  eq('known: how many cards the foe holds', cast('handSize')[0], 'cond');
  eq('known: which cards are in your own deck', cast('myDeck')[0], 'cond');
  eq('known: your own summons, clouds or not', cast('myBoard', eye)[0], 'cond');
  const [why, g1, c1] = cast('handUnit');
  eq('hidden: which cards the foe holds: accepted and paid', [why, life(g1, 0)], [null, 18]);
  const hand = g1.hand[0].length;
  settle(g1);
  eq('hidden: ... and nothing is drawn', [g1.hand[0].length, g1.objs[c1].place.at], [hand, 'gy']);
  eq('hidden: the place of a card in your deck', cast('topName')[0], null);
  const free = game(),
    fc = Board.addCard(free, 'handUnit', 0, 'hand');
  eq(
    'castFree: no player tried it: its condition still refuses',
    Engine.run(['castFree', ['$v', [fc]], 'cost'], { state: free, controller: 0 }),
    0
  );

  // ---- targets: the options do not depend on what a cloud hides
  const opts = (id, f) => {
    const [w, g] = cast(id, f);
    return w || (g.choice ? g.choice.options : g.stack.length ? g.objs[g.stack[0]].stackObj.decl[0] : null);
  };
  const under = (name, zone) => g => {
    eye(g);
    if (name) put(g, name, 1, zone);
  };
  const a = opts('onlyEnch', under(null)),
    b = opts('onlyEnch', under('Ward', 'z1b3'));
  eq(
    'targets: a foe enchantment: every cloud is offered, one hidden there or not',
    [a.length, a.slice().sort()],
    [9, b.slice().sort()]
  );
  eq('targets: no clouds and none there: refused', cast('onlyEnch')[0], 'target');
  // Infinity Wall: a front zone of yours whose column is full
  const wall = (more, withEye) => {
    const g = game();
    put(g, 'Archer', 0, 'z0f2');
    put(g, 'Charm', 0, 'z0b2');
    if (withEye) eye(g);
    if (more) {
      put(g, 'Archer', 1, 'z1f2');
      put(g, 'Charm', 1, 'z1b2');
    }
    const c = Board.addCard(g, ID['Infinity Wall'], 0, 'hand'),
      r = go(g, 0, 'cast', { card: c });
    return r || (g.choice ? g.choice.options.slice().sort().join() : g.objs[c].stackObj.decl[0].join());
  };
  eq('Infinity Wall: no clouds: needs the full column', [wall(false), wall(true)], ['target', 'z0f2']);
  eq(
    'Infinity Wall: clouds: the same options, full or not',
    wall(false, true) === wall(true, true) && wall(true, true).includes('z0f2'),
    true
  );

  // ---- modes (Creeping Parasite counts the foe's units)
  const modes = (withEye, k) => {
    const g = game();
    if (withEye) eye(g);
    else put(g, 'Archer', 1, 'z1f0');
    for (let i = 1; i <= k; i++) put(g, 'Archer', 1, 'z1f' + i);
    put(g, 'Creeping Parasite', 0, 'z0f0');
    return g;
  };
  eq('modes: no clouds: those whose count is met', modes(false, 1).choice.options, ['mode1', 'mode2', 'mode3']);
  eq(
    'modes: clouds: all of them, whatever is there',
    [modes(true, 0).choice.options.length, modes(true, 2).choice.options.length],
    [6, 6]
  );
  const g = modes(true, 0);
  go(g, 0, 'answer', { ids: ['mode5'] });
  const h = g.hand[0].length;
  settle(g);
  eq('modes: a mode that was not met does nothing', g.hand[0].length, h);
  const g2 = modes(true, 4);
  go(g2, 0, 'answer', { ids: ['mode5'] });
  const h2 = g2.hand[0].length;
  settle(g2);
  eq('modes: one that was met works (5 units: draw 5)', g2.hand[0].length, h2 + 5);
});
