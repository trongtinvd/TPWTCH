// engine-gap-nodes.js - the engine pieces for the second Yu-Gi-Oh pack (owner 2026-12-22, claude/YGO_GAP_PACK.md): exile face down,
// canCast, draws told from other ways into the hand (wasDrawn, canMove's how, history addedFromDeck, drawnByThis), remember / rollDie /
// randomOf, until the end of a player's turn, pickTotal, replaceSpell, damageGoesTo, damageTo's mode, a deck card put on top of its deck.
Tests.add('engine-gap-nodes', () => {
  const { eq, check } = Tests.ctx;
  const C = NodeCatalog,
    num = x => ['value', x],
    str = x => ['string', x],
    v = x => ['$v', x],
    me = ['player', 'me'],
    foe = ['player', 'foe'],
    self = ['self'],
    mine = ['summons', 'me', 'main'];
  const card = (id, frame, more) => Object.assign(C.setFrame(C.emptyCard(), frame), { id, name: id, spellHp: 1 }, more);
  const spell = (id, effect, more) => {
    const c = card(id, 'spell');
    Object.assign(c.defaultSpell, { speed: 'Quick', effect }, more);
    return c;
  };
  const unit = (id, power, hp, more) =>
    card(id, 'summonUnit', Object.assign({ summonPower: power, summonHp: hp }, more));
  const sp = (kind, more) => Object.assign(C.newSpell(kind, 'summonUnit'), more);
  const noAdd = who => [
    'passiveMap',
    ['cards', who, 'deck'],
    'canMove',
    [
      'and',
      ['previousValue'],
      ['or', ['not', ['sameText', ['callArg', 'to'], str('hand')]], ['sameText', ['callArg', 'how'], str('draw')]],
    ],
  ];
  const drawn = unit('drawn', 2, 2);
  Object.assign(drawn.defaultSpell, { when: ['onMove', self, 'deck', 'hand', ['wasDrawn', self]], in: ['hand'] });
  const cards = [
    unit('pup', 1, 3),
    unit('ox', 3, 3),
    unit('elk', 2, 2),
    unit('ant', 1, 1),
    card('altar', 'summonEnchantment', { summonHp: 3 }),
    drawn,
    spell('filler', [['gainLife', me, num(1)]]),
    spell('bury', [['move', ['nthOldest', ['cards', me, 'deck'], ['count', ['cards', me, 'deck']]], 'exileFaceDown']]),
    spell('dig', [
      ['move', ['pick', 'me', ['filter', ['cards', me, 'exile'], ['isFaceDown', ['it']]], num(1), 'Pick one'], 'hand'],
    ]),
    spell('peek', [['move', ['pick', 'me', ['cards', foe, 'exile'], num(1), 'Pick one'], 'gy']]),
    spell('lock', [['addMap', me, 'canCast', ['isFrame', ['callArg', 'card'], 'summonUnit'], 'turnEnd']]),
    spell('freebie', [['castCards', ['cards', me, 'gy'], 'both']]),
    unit('sleeper', 1, 1, {
      trigger: [
        sp('trigger', {
          name: 'Wake',
          in: ['exile'],
          may: false,
          when: ['onDraw', me],
          effect: [['gainLife', me, num(5)]],
        }),
      ],
      activate: [sp('activate', { name: 'Rise', in: ['exile'], speed: 'Fast', effect: [['gainLife', me, num(1)]] })],
    }),
    unit('warden', 1, 9, { passive: [sp('passive', { effect: [noAdd(me)] })] }),
    spell('search', [['move', ['nthOldest', ['cards', me, 'deck'], num(1)], 'hand']]),
    spell('gift', [
      ['draw', foe, num(2)],
      ['putBeneath', ['drawnByThis'], mine],
    ]),
    spell('dice', [
      ['remember', 'a', ['rollDie', num(6)]],
      ['remember', 'b', ['rollDie', num(6)]],
      ['addMap', mine, 'power', ['max', ['param', 'a'], ['param', 'b']], 'foeTurnEnd'],
      ['addMap', mine, 'canStrikeBack', num(0), 'myTurnEnd'],
    ]),
    spell('chance', [['move', ['randomOf', ['cards', me, 'hand'], num(1)], 'gy']]),
    spell('total', [
      [
        'move',
        ['pickTotal', 'me', ['cards', me, 'hand'], ['printedPower', ['it']], num(5), 'different', 'Choose units'],
        'gy',
      ],
    ]),
    spell('totalAny', [
      ['move', ['pickTotal', 'me', ['cards', me, 'hand'], ['printedPower', ['it']], num(4), 'any'], 'gy'],
    ]),
    unit('usurper', 1, 5, {
      passive: [sp('passive', { effect: [['replaceSpell', me, 'Combat spell', ['gainLife', me, num(7)]]] })],
    }),
    unit('shield', 1, 9, {
      passive: [
        sp('passive', {
          effect: [['passiveMap', ['except', ['filter', mine, ['isUnit', ['it']]], self], 'damageGoesTo', self]],
        }),
      ],
    }),
    unit('calm', 1, 5, {
      passive: [
        sp('passive', {
          effect: [
            [
              'passiveMap',
              self,
              'damageTo',
              ['multiply', ['previousValue'], ['sameText', ['callArg', 'mode'], str('combat')]],
            ],
          ],
        }),
      ],
    }),
    spell('upto', [['move', ['pick', 'me', ['cards', me, 'hand'], num(2), 'Up to two', 'optional'], 'gy']]),
    spell('fork', [
      ['remember', 'n', ['rollDie', num(2)]],
      [
        'chooseNow',
        'me',
        ['mode', ['equal', ['param', 'n'], num(1)], ['gainLife', me, num(1)], 'one'],
        ['mode', ['equal', ['param', 'n'], num(2)], ['gainLife', me, num(2)], 'two'],
        ['mode', num(1), ['gainLife', me, num(9)], 'always'],
      ],
    ]),
    spell('stack', [['move', ['filter', ['cards', me, 'deck'], ['sameText', ['name', ['it']], str('ox')]], 'deckTop']]),
  ];
  const pool = EngineLoader.load(Kit.pool(cards));
  eq('gap nodes: the fixture loads', pool.errors, []);
  const none = { opp: {}, own: {} };
  const game = (deck = [], cfg) => {
    const st = Board.newState(pool.cards, Kit.cfg(Object.assign({ stops: [none, none], askForced: true }, cfg)));
    for (const id of deck) Board.addCard(st, id, 0, 'deck');
    for (const p of [0, 1]) for (let i = 0; i < 8; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    Kit.toMain(st);
    return st;
  };
  const go = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));
  const clear = (st, p) => st.hand[p].slice().forEach(id => Board.move({ state: st, controller: p }, id, 'gy'));
  const toAsk = st => {
    for (let i = 0; i < 40 && (st.stack.length || (st.pending || []).length) && !st.choice; i++)
      go(st, st.turn.priority, 'pass');
  };
  const cast = (st, p, id) => {
    const c = Board.addCard(st, id, p, 'hand'),
      r = go(st, p, 'cast', { card: c });
    toAsk(st);
    return r;
  };
  const run = (st, n, p) => Engine.run(n, { state: st, controller: p || 0 });
  const put = (st, id, p, col, row) => {
    const s = Board.summon(
      Engine.ctx({ state: st, controller: p }),
      id,
      p,
      p,
      Board.zoneKey(p, row || 'front', col),
      'main'
    );
    Turn.flow(st);
    return s;
  };
  const nameOf = (st, id) => st.objs[id].printed.name;
  const life = (st, p) => Damage.life(st, p);
  const lines = (st, from, seat) => EngineNarrate.events(st, from, seat);
  let st, from;

  // ---- exile face down
  st = game();
  const top = Board.addCard(st, 'pup', 0, 'gy');
  Board.move({ state: st, controller: 0 }, top, 'deckTop');
  from = st.events.length;
  cast(st, 0, 'bury');
  eq('face down: in exile', [st.objs[top].place, st.exile[0]], [{ at: 'exile', down: true }, [top]]);
  eq(
    'face down: isFaceDown',
    [run(st, ['isFaceDown', v([top])]), run(st, ['isFaceDown', v([])]), run(st, ['isFaceDown', v([st.gy[0][0]])])],
    [1, 0, 0]
  );
  const seen = p => EngineView.see(st, p),
    inExile = p => Object.values(seen(p).objs).filter(o => o.place && o.place.at === 'exile');
  eq(
    'face down: the owner sees it, marked',
    inExile(0).map(o => [o.name, o.place.down]),
    [['pup', true]]
  );
  eq(
    'face down: the foe sees a hidden card',
    inExile(1).map(o => [o.hidden, o.name, o.place.down]),
    [[true, undefined, true]]
  );
  eq(
    'face down: the count is public',
    [0, 1].map(p => seen(p).players[0].counts.exile),
    [1, 1]
  );
  check(
    'face down: the owner reads its name in the log',
    lines(st, from, 0).some(l => /^pup: your deck → your exile face down/.test(l)),
    lines(st, from, 0)
  );
  check('face down: the foe does not', !lines(st, from, 1).some(l => /pup/.test(l)), lines(st, from, 1));
  // the foe picks it: still unknown
  go(st, 0, 'cast', { card: Board.addCard(st, 'filler', 0, 'hand') }); // something to respond to
  const pk = Board.addCard(st, 'peek', 1, 'hand');
  eq('face down: the foe may choose it', go(st, 1, 'cast', { card: pk }), null);
  toAsk(st);
  const q = EngineView.see(st, 1);
  check(
    'face down: ... without seeing it',
    !!q.choice && q.choice.options.length === 1 && q.objs[q.choice.options[0]].hidden,
    q.choice
  );
  go(st, 1, 'answer', { ids: [top] });
  eq('face down: moved on, it is an ordinary card again', st.objs[top].place, { at: 'gy' });
  // back to the hand
  st = game();
  const own = st.deck[0][0];
  cast(st, 0, 'bury');
  cast(st, 0, 'dig');
  if (st.choice) go(st, 0, 'answer', { ids: [own] });
  eq('face down: back to the hand', st.objs[own].place, { at: 'hand' });
  // its spells do not work there; face up they do
  st = game();
  const sl = Board.addCard(st, 'sleeper', 0, 'gy');
  Board.move({ state: st, controller: 0 }, sl, 'exileFaceDown');
  let l0 = life(st, 0);
  run(st, ['draw', me, num(1)]);
  Turn.flow(st);
  toAsk(st);
  eq('face down: its trigger does not work', life(st, 0), l0);
  eq('face down: nor its activate', go(st, 0, 'activate', { obj: sl, i: 0 }), 'place');
  Board.move({ state: st, controller: 0 }, sl, 'gy');
  Board.move({ state: st, controller: 0 }, sl, 'exile');
  run(st, ['draw', me, num(1)]);
  Turn.flow(st);
  toAsk(st);
  eq('face up in exile: its trigger works', life(st, 0), l0 + 5);

  // ---- canCast
  st = game();
  cast(st, 0, 'lock');
  const f = Board.addCard(st, 'filler', 0, 'hand');
  eq('canCast: a spell is refused', Turn.why(st, 0, { t: 'cast', card: f }), 'forbidden');
  eq('canCast: a unit is not', Turn.why(st, 0, { t: 'cast', card: Board.addCard(st, 'pup', 0, 'hand') }), null);
  go(st, 0, 'pass');
  eq(
    'canCast: the foe casts as usual',
    Turn.why(st, 1, { t: 'cast', card: Board.addCard(st, 'filler', 1, 'hand') }),
    st.turn.priority === 1 ? null : 'priority'
  );
  st = game();
  clear(st, 0);
  st.gy[0].slice().forEach(id => Board.move({ state: st, controller: 0 }, id, 'exile'));
  const inGy = Board.addCard(st, 'filler', 0, 'gy');
  run(st, ['addMap', me, 'canCast', num(0), 'turnEnd']);
  from = st.events.length;
  eq(
    'canCast: a spell that casts it is refused too',
    [run(st, ['castCards', v([inGy]), 'both']), st.objs[inGy].place.at],
    [0, 'gy']
  );
  check(
    'canCast: the log says so',
    lines(st, from, 0).includes('Filler can not be cast: an effect forbids it') ||
      lines(st, from, 0).some(l => /can not be cast/.test(l)),
    lines(st, from, 0)
  );

  // ---- a draw or another way into the hand
  st = game(['drawn']);
  clear(st, 0);
  const dr = Object.values(st.objs).find(o => o.printed.name === 'drawn').id;
  Board.move({ state: st, controller: 0 }, dr, 'gy');
  Board.move({ state: st, controller: 0 }, dr, 'deckTop');
  run(st, ['draw', me, num(1)]);
  Turn.flow(st);
  Kit.settle(st);
  eq('wasDrawn: drawn, it is summoned', st.objs[dr].place.at, 'board');
  Board.move({ state: st, controller: 0 }, dr, 'deckTop');
  eq('addedFromDeck: none so far', run(st, ['history', me, 'addedFromDeck', 'game']), 0);
  run(st, ['move', v([dr]), 'hand']);
  Turn.flow(st);
  eq(
    'wasDrawn: put into the hand by a move, nothing happens',
    [st.objs[dr].place.at, !!st.choice, st.stack.length],
    ['hand', false, 0]
  );
  eq('wasDrawn: 0 for it', run(st, ['wasDrawn', v([dr])]), 0);
  eq(
    'addedFromDeck: that one counts, draws do not',
    [
      run(st, ['history', me, 'addedFromDeck', 'game']),
      run(st, ['history', me, 'addedFromDeck', 'turn']),
      run(st, ['history', foe, 'addedFromDeck', 'game']),
    ],
    [1, 1, 0]
  );
  st = game();
  put(st, 'warden', 0, 0);
  let d0 = st.deck[0].length;
  run(st, ['move', ['nthOldest', ['cards', me, 'deck'], num(1)], 'hand']);
  eq('canMove how: a search is stopped', st.deck[0].length, d0);
  run(st, ['draw', me, num(2)]);
  eq('canMove how: draws are not', st.deck[0].length, d0 - 2);
  d0 = st.deck[1].length;
  run(st, ['move', ['nthOldest', ['cards', foe, 'deck'], num(1)], 'hand'], 0);
  eq('canMove how: the foe’s deck is free', st.deck[1].length, d0 - 1);
  st = game();
  const pup = put(st, 'pup', 0, 0),
    two = st.deck[1].slice(0, 2);
  cast(st, 0, 'gift');
  eq('drawnByThis: the two cards drawn lie beneath', st.zones.z0f0.supports.slice().sort(), two.slice().sort());
  eq('drawnByThis: outside a spell nothing', run(st, ['count', ['drawnByThis']]), 0);

  // ---- rollDie, remember, until the end of a player's turn
  st = game();
  const p1 = put(st, 'pup', 0, 0);
  from = st.events.length;
  cast(st, 0, 'dice');
  const rolls = st.events
      .slice(from)
      .filter(e => e.type === 'roll')
      .map(e => e.n),
    pow = () => run(st, ['power', v([p1])]);
  check('rollDie: two rolls from 1 to 6', rolls.length === 2 && rolls.every(n => n >= 1 && n <= 6), rolls);
  check(
    'rollDie: both players read it',
    [0, 1].every(s => lines(st, from, s).some(l => / rolls? \d$/.test(l))),
    lines(st, from, 1)
  );
  eq('remember: the map keeps the higher roll', [pow(), pow()], [Math.max(...rolls), Math.max(...rolls)]);
  const strikes = () => run(st, ['canStrikeBack', v([p1]), v([p1])]);
  eq('until myTurnEnd: during my turn', strikes(), 0);
  Kit.endTurn(st, 0);
  eq(
    'until myTurnEnd: gone after my turn; foeTurnEnd: still there',
    [run(st, ['hp', v([p1])]), pow()],
    [3, Math.max(...rolls)]
  );
  Kit.endTurn(st, 1);
  eq('until foeTurnEnd: gone after the foe’s turn', pow(), 1);
  const all = new Set();
  for (let i = 0; i < 200; i++) all.add(run(st, ['rollDie', num(6)]));
  eq('rollDie: every side comes', [...all].sort(), [1, 2, 3, 4, 5, 6]);
  eq('rollDie: no sides, no roll', run(st, ['rollDie', num(0)]), 0);

  // ---- randomOf
  const xs = ['a', 'b', 'c', 'd'],
    got = new Set();
  for (let i = 0; i < 100; i++) got.add(run(st, ['randomOf', v(xs), num(1)])[0]);
  eq('randomOf: any of them', [...got].sort(), xs);
  eq(
    'randomOf: no more than there are, each once',
    run(st, ['randomOf', v(xs), num(9)])
      .slice()
      .sort(),
    xs
  );
  const errs = c =>
    C.validateCard(c)
      .filter(e => e.level === 'error')
      .map(e => e.msg);
  check(
    'randomOf / rollDie: refused where the game reads again and again',
    ['randomOf', 'rollDie'].every(id =>
      errs(
        unit('x', 1, 1, {
          passive: [
            sp('passive', {
              effect: [
                ['buff', self, 'power', id === 'rollDie' ? ['rollDie', num(6)] : ['count', ['randomOf', mine, num(1)]]],
              ],
            }),
          ],
        })
      ).some(m => /random order/.test(m) && m.includes(id))
    )
  );
  eq('remember: a name nobody keeps is an unknown parameter', errs(spell('x', [['draw', me, ['param', 'n']]])), [
    'unknown parameter "n"',
  ]);

  // ---- pickTotal: ox 3, elk 2, elk 2, ant 1, pup 1; 5 needed, names different
  const hand = (...ids) => {
    st = game();
    clear(st, 0);
    return ids.map(id => Board.addCard(st, id, 0, 'hand'));
  };
  let h = hand('ox', 'elk', 'elk', 'ant', 'pup');
  cast(st, 0, 'total');
  eq('pickTotal: every unit that can lead to 5', st.choice.options.slice().sort(), h.slice().sort());
  check('pickTotal: the question counts', /Choose units \(0 of 5\)/.test(st.choice.about.prompt), st.choice.about);
  go(st, 0, 'answer', { ids: [h[1]] });
  eq('pickTotal: after an Elk no second Elk', st.choice.options.includes(h[2]), false);
  // elk 2 + ant 1 + pup 1 = 4: the ox alone finishes it; elk + ant + ox = 6 where the ant could be left out
  go(st, 0, 'answer', { ids: [h[0]] });
  eq(
    'pickTotal: 3 + 2 = 5 ends it',
    [st.choice, st.objs[h[0]].place.at, st.objs[h[1]].place.at, st.hand[0].length],
    [null, 'gy', 'gy', 3]
  );
  h = hand('ox', 'elk', 'ant', 'pup');
  cast(st, 0, 'total');
  go(st, 0, 'answer', { ids: [h[2]] });
  eq(
    'pickTotal: after an Ant only what keeps it needed (3 + 1 + 1, not 3 + 2 + 1)',
    st.choice.options.slice().sort(),
    [h[0], h[3]].sort()
  );
  go(st, 0, 'answer', { ids: [] });
  eq('pickTotal: stopping = nothing', st.hand[0].length, 4);
  h = hand('elk', 'elk', 'ant', 'pup');
  cast(st, 0, 'total');
  eq('pickTotal: 2 + 1 + 1 never makes 5 with different names: no question', [st.choice, st.hand[0].length], [null, 4]);
  h = hand('elk', 'elk');
  cast(st, 0, 'totalAny');
  go(st, 0, 'answer', { ids: [h[0]] });
  if (st.choice) go(st, 0, 'answer', { ids: [h[1]] });
  eq('pickTotal: any names: two Elks make 4', st.hand[0].length, 0);

  // ---- pick optional ("up to 2"), chooseNow
  h = hand('ox', 'elk', 'ant');
  cast(st, 0, 'upto');
  eq('pick optional: none to 2', [st.choice.min, st.choice.n], [0, 2]);
  go(st, 0, 'answer', { ids: [h[1]] });
  eq('pick optional: one is enough', st.hand[0].length, 2);
  st = game();
  l0 = life(st, 0);
  from = st.events.length;
  cast(st, 0, 'fork');
  const modesNow = Object.values(st.choice.about.labels),
    rolled = modesNow[0] === 'one' ? 1 : 2;
  eq('chooseNow: only the modes open after the roll', modesNow, [rolled === 1 ? 'one' : 'two', 'always']);
  go(st, 0, 'answer', { ids: ['mode' + rolled] });
  eq(
    'chooseNow: that mode runs, the roll stays',
    [
      life(st, 0),
      st.events
        .slice(from)
        .filter(e => e.type === 'roll')
        .map(e => e.n),
    ],
    [l0 + rolled, [rolled]]
  );

  // ---- replaceSpell
  st = game();
  const us = put(st, 'usurper', 0, 0);
  l0 = life(st, 0);
  Kit.toMain(st);
  run(st, ['gainAP', me, num(1)]);
  const combat = Object.values(EngineView.see(st, 0).players[0].abilities || []).length;
  check('replaceSpell: the Combat spell is there', combat >= 1);
  eq('replaceSpell: it is activated as usual', go(st, 0, 'activate', { obj: 'player', i: 0 }), null);
  toAsk(st);
  eq(
    'replaceSpell: ... and does the other thing',
    [life(st, 0), run(st, ['counters', v([us]), str('attack')])],
    [l0 + 7, 0]
  );
  check(
    'replaceSpell: the inspector lists it',
    EngineView.see(st, 0).players[0].maps.some(m => m.map === 'spellEffect')
  );
  st = game();
  put(st, 'usurper', 1, 0);
  const mineU = put(st, 'pup', 0, 0);
  run(st, ['gainAP', me, num(1)]);
  go(st, 0, 'activate', { obj: 'player', i: 0 });
  toAsk(st);
  eq('replaceSpell: only its player’s', run(st, ['counters', v([mineU]), str('attack')]), 1);

  // ---- damageGoesTo
  st = game();
  const sh = put(st, 'shield', 0, 0),
    ox = put(st, 'ox', 0, 1),
    al = put(st, 'altar', 0, 1, 'back'),
    hp = id => run(st, ['hp', v([id])]);
  from = st.events.length;
  run(st, ['dealDamage', v([ox]), num(2), 'normal'], 1);
  eq('damageGoesTo: the shield takes it', [hp(ox), hp(sh)], [3, 7]);
  check(
    'damageGoesTo: the log says instead of whom',
    lines(st, from, 0).some(l => /^shield takes 2 damage instead of ox/.test(l)),
    lines(st, from, 0)
  );
  run(st, ['dealDamage', v([al]), num(1), 'normal'], 1);
  run(st, ['dealDamage', v([sh]), num(1), 'normal'], 1);
  eq('damageGoesTo: not an enchantment’s, its own as usual', [hp(al), hp(sh)], [2, 6]);
  // an attack: the ox in the way has 3 HP, 5 power: 4 to the ox (lethal), 2 go on
  const big = put(st, 'pup', 1, 1);
  run(st, ['addMap', v([big]), 'power', num(5), 'never'], 1);
  l0 = life(st, 0);
  run(st, ['attack', v([big])], 1);
  toAsk(st);
  eq('damageGoesTo: an attack goes on as if the ox had taken it', [hp(ox), hp(sh), hp(al)], [3, 2, 0]);

  // ---- damageTo's mode
  st = game();
  const ca = put(st, 'calm', 0, 0);
  run(st, ['dealDamage', v([ca]), num(2), 'normal'], 1);
  eq('damageTo mode: no spell damage', run(st, ['hp', v([ca])]), 5);
  run(st, ['dealDamage', v([ca]), num(2), 'combat'], 1);
  eq('damageTo mode: combat damage as usual', run(st, ['hp', v([ca])]), 3);

  // ---- a deck card put on top of its deck
  st = game(['ox']);
  const o1 = Object.values(st.objs).find(o => o.printed.name === 'ox').id;
  if (st.objs[o1].place.at !== 'deck') Board.move({ state: st, controller: 0 }, o1, 'deckBottom');
  run(st, ['move', v([o1]), 'deckBottom']);
  const n0 = st.deck[0].length,
    m0 = run(st, ['history', me, 'moves', 'game']);
  from = st.events.length;
  eq('restack: it happened', run(st, ['move', v([o1]), 'deckTop']), 1);
  eq(
    'restack: on top, nothing lost, no move',
    [st.deck[0][0], st.deck[0].length, run(st, ['history', me, 'moves', 'game'])],
    [o1, n0, m0]
  );
  check(
    'restack: the log names it only for who knows it',
    lines(st, from, 1).includes("A hidden card is put on top of your foe's deck"),
    lines(st, from, 1)
  );
  run(st, ['reveal', v([o1])]);
  eq(
    'restack: revealed first, both know the top card',
    EngineView.see(st, 1).known[0].map(x => x.pos),
    [1]
  );
});
