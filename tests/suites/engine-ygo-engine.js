// engine-ygo-engine.js - the engine work for the "YGO: Tearlaments Ishizu" pack (owner 2026-12-14): moves made while paying a
// cost are logged as costs; movedBy / arrivedFrom read history; once per turn on triggers (and activates) read from history;
// an activate / trigger moved off the stack vanishes; spellContains; shuffled; materialFits / namedSlot / include; damageOn.
Tests.add('engine-ygo-engine', () => {
  const { eq } = Tests.ctx;
  const num = x => ['value', x],
    me = ['player', 'me'],
    str = s => ['string', s];
  const C = NodeCatalog;
  const card = (id, frame, more) => Object.assign(C.setFrame(C.emptyCard(), frame), { id, name: id, spellHp: 1 }, more);
  const spell = (kind, more) => Object.assign(C.newSpell(kind, 'spell'), more);
  const filler = card('filler', 'spell');
  filler.defaultSpell.effect = [['draw', me, num(1)]];
  const pup = card('pup', 'summonUnit', { name: 'Pup', summonPower: 1, summonHp: 1 });
  const brute = card('brute', 'summonUnit', { name: 'Brute', summonPower: 6, summonHp: 20 });
  // payer: cost discard a card; effect mill 1
  const payer = card('payer', 'spell', { name: 'Payer' });
  Object.assign(payer.defaultSpell, { cost: [['discard', me, num(1)]], effect: [['mill', me, num(1)]] });
  // echo: a unit whose GY trigger is once per turn (gain 1 life when it is put into the GY)
  const echo = card('echo', 'summonUnit', { name: 'Echo', summonPower: 1, summonHp: 1 });
  echo.trigger = [
    spell('trigger', {
      name: 'Echo',
      when: ['onMove', ['self'], 'any', 'gy'],
      oncePerTurn: true,
      may: false,
      in: ['gy'],
      effect: [['gainLife', me, num(1)]],
    }),
  ];
  // twice: an activate (once per turn) that works in hand and on the board
  const twice = card('twice', 'summonUnit', { name: 'Twice', summonPower: 1, summonHp: 1 });
  twice.activate = [
    spell('activate', {
      name: 'Twice',
      speed: 'Fast',
      oncePerTurn: true,
      in: ['hand', 'board'],
      effect: [['gainLife', me, num(1)]],
    }),
  ];
  // spellContains fixtures: a capsule-only card that mills, a spell that capsules it
  const millcap = card('millcap', 'spell', { name: 'Millcap', capsule: true });
  millcap.defaultSpell.effect = [['mill', me, num(1)]];
  const wrap = card('wrap', 'spell', { name: 'Wrap' });
  wrap.defaultSpell.effect = [['capsule', 'millcap']];
  // the extra deck card "duo": slot 1 names Pup, slot 2 is any unit card or summon
  const duo = card('duo', 'extraDeckUnit', { name: 'Duo', summonPower: 3, summonHp: 3 });
  duo.summonRule = {
    kind: 'rule',
    condition: null,
    materials: [
      { name: 'm1', where: ['sameText', ['name', ['param', 'm1']], str('Pup')] },
      { name: 'm2', where: ['isFrame', ['param', 'm2'], 'summonUnit'] },
    ],
  };
  // king: counts for any slot that names a card; aloof: can never be a material (both: passives that work everywhere)
  const everywhere = ['hand', 'board', 'gy', 'exile', 'deck'];
  const king = card('king', 'summonUnit', { name: 'King', summonPower: 1, summonHp: 2 });
  king.passive = [
    spell('passive', {
      name: 'Substitute',
      in: everywhere,
      effect: [
        ['passiveMap', ['self'], 'materialFits', ['or', ['prev'], ['namedSlot', ['callArg', 2], ['callArg', 3]]]],
      ],
    }),
  ];
  const aloof = card('aloof', 'summonUnit', { name: 'Aloof', summonPower: 5, summonHp: 5 });
  aloof.passive = [
    spell('passive', { name: 'Aloof', in: everywhere, effect: [['passiveMap', ['self'], 'materialFits', num(0)]] }),
  ];
  // grave: gains 1 life when it dies, if a spell killed it (its event's condition reads the move being matched, the look before)
  const grave = card('grave', 'summonUnit', { name: 'Grave', summonPower: 1, summonHp: 1 });
  grave.trigger = [
    spell('trigger', {
      name: 'Grave',
      when: ['onDies', ['self'], ['sameText', ['movedBy', ['self']], str('effect')]],
      may: false,
      in: ['board'],
      effect: [['gainLife', me, num(1)]],
    }),
  ];
  // spellContains with a word, castsSummon: a spell that moves a card to the hand, one that moves one onto the board, one that
  // casts the spell cards of its hand for free, one that casts the unit cards of its hand for free (owner 2026-12-14, Rulkallos)
  const mk = (id, eff) => {
    const c = card(id, 'spell', { name: id });
    c.defaultSpell.effect = [eff];
    return c;
  };
  const toHand = mk('toHand', ['move', ['cards', me, 'gy'], 'hand']),
    // a spell moving summons from the board to the GY: "board" is in its set, not an argument of the move (owner 2026-12-15)
    offBoard = mk('offBoard', ['move', ['summons', 'any', 'board', 'main'], 'gy']),
    toBoard = mk('toBoard', ['move', ['cards', me, 'gy'], 'board']),
    freeSpells = mk('freeSpells', [
      'all',
      ['filter', ['cards', me, 'hand'], ['isFrame', ['it'], 'spell']],
      ['castFree', ['it'], 'both'],
    ]),
    freeUnits = mk('freeUnits', [
      'any',
      'me',
      ['filter', ['cards', me, 'hand'], ['isFrame', ['it'], 'summonUnit']],
      num(1),
      ['castFree', ['it'], 'both'],
    ]);
  // shy: never a material, but only while it is in a GY (its passive's "in" names the GY only)
  const shy = card('shy', 'summonUnit', { name: 'Shy', summonPower: 2, summonHp: 2 });
  shy.passive = [
    spell('passive', { name: 'Shy', in: ['gy'], effect: [['passiveMap', ['self'], 'materialFits', num(0)]] }),
  ];
  // watchers (owner 2026-12-15, Perlereino): a once per turn trigger set off by each of your GY cards going into your deck; it
  // gains life equal to the printed power of the card that set it off. One optional, one mandatory
  const watcher = (id, may) => {
    const c = card(id, 'summonUnit', { name: id, summonPower: 1, summonHp: 9 });
    c.trigger = [
      spell('trigger', {
        name: id,
        when: ['onMove', ['cards', me, 'gy'], 'gy', 'deck'],
        oncePerTurn: true,
        may,
        in: ['board'],
        effect: [['gainLife', me, ['printedPower', ['eventObj', 'subject']]]],
      }),
    ];
    return c;
  };
  const watchMay = watcher('watchMay', true),
    watchMust = watcher('watchMust', false);
  // homing: a trigger set off by its own card going from the board into the deck (look-back)
  const homing = card('homing', 'summonUnit', { name: 'Homing', summonPower: 1, summonHp: 1 });
  homing.trigger = [
    spell('trigger', {
      name: 'Homing',
      when: ['onMove', ['self'], 'board', 'deck'],
      in: ['board'],
      effect: [['gainLife', me, num(1)]],
    }),
  ];
  // a check (owner 2026-12-15): power 4+; used in a filter (x = it) and in a trigger event's condition (x = what entered)
  const isBig = card('isBig', 'spell', { name: 'Is Big', capsule: true });
  isBig.defaultSpell.params = [{ name: 'x', value: ['self'] }];
  isBig.defaultSpell.effect = [['greaterThan', ['power', ['param', 'x']], num(3)]];
  const bigCount = card('bigCount', 'spell', { name: 'Big Count' });
  bigCount.defaultSpell.effect = [
    [
      'gainLife',
      me,
      ['count', ['filter', ['summons', 'any', 'board', 'all'], ['check', 'isBig', ['arg', 'x', ['it']]]]],
    ],
  ];
  const bigWatch = card('bigWatch', 'summonUnit', { name: 'Big Watch', summonPower: 0, summonHp: 5 });
  bigWatch.trigger = [
    spell('trigger', {
      name: 'Big Watch',
      in: ['board'],
      when: ['onEnter', ['summons', 'any', 'board', 'all'], ['check', 'isBig', ['arg', 'x', ['eventObj', 'subject']]]],
      effect: [['gainLife', me, num(10)]],
    }),
  ];
  const pool = EngineLoader.load(
    Kit.pool([
      isBig,
      bigCount,
      bigWatch,
      homing,
      watchMay,
      watchMust,
      filler,
      pup,
      brute,
      payer,
      echo,
      twice,
      millcap,
      wrap,
      duo,
      king,
      aloof,
      shy,
      grave,
      toHand,
      toBoard,
      offBoard,
      freeSpells,
      freeUnits,
    ])
  );
  eq('ygo engine: fixture cards load', pool.errors, []);

  const none = { opp: {}, own: {} };
  const game = () => {
    const st = Board.newState(pool.cards, Kit.cfg({ stops: [none, none] }));
    for (const p of [0, 1]) for (let i = 0; i < 12; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    Kit.toMain(st); // the test hero's Value spell (1 point)
    return st;
  };
  const go = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));
  const settle = st => {
    Turn.flow(st);
    for (let i = 0; i < 80 && (st.choice || st.stack.length); i++) {
      if (st.choice) go(st, st.choice.player, 'answer', { ids: st.choice.options.slice(0, st.choice.n) });
      else go(st, st.turn.priority, 'pass');
    }
    return st;
  };
  const first = (w, o, n) => o.slice(0, n);
  const run = (st, n, p, extra) =>
    Engine.run(n, Object.assign({ state: st, controller: p || 0, choose: first }, extra));
  const v = x => ['$v', x];
  const add = (st, id, p, where) => Board.addCard(st, id, p, where);
  const put = (st, id, p, zone) => {
    const s = Board.summon(Engine.ctx({ state: st, controller: p }), id, p, p, zone, 'main');
    Turn.flow(st);
    return s;
  };
  const movedBy = (st, id) => run(st, ['movedBy', v([id])]);
  const arrivedFrom = (st, id) => run(st, ['arrivedFrom', v([id])]);
  const life = (st, p) => run(st, ['life', v(p)]);
  const at = (st, id) => st.objs[id].place.at;

  // ======== E1 + E2: costs are logged as costs; movedBy reads the cause of the latest move ========
  let st = game();
  const pay = add(st, 'payer', 0, 'hand');
  const toss = add(st, 'pup', 0, 'hand');
  const hand0 = st.hand[0].slice();
  go(st, 0, 'cast', { card: pay });
  if (st.choice) go(st, 0, 'answer', { ids: [toss] }); // the discard asks which card
  settle(st);
  const milled = st.events.filter(e => e.type === 'move' && e.as === 'mill').map(e => e.what);
  eq('cost: the discarded card went to the GY', st.objs[toss].place.at, 'gy');
  eq(
    'cost: a move made while paying a cost is logged as a cost, one made by the effect as an effect',
    [
      st.events.find(e => e.type === 'move' && e.what === toss && e.to.at === 'gy').by,
      milled.length,
      movedBy(st, milled[0]),
    ],
    ['cost', 1, 'effect']
  );
  eq('movedBy: the cost move reads "cost"', movedBy(st, toss), 'cost');
  eq('movedBy: a card that never moved reads ""', movedBy(st, st.deck[1][0]), '');
  eq('movedBy: the spell itself went to the GY by rule after resolving', movedBy(st, pay), 'rule');
  eq('cost: the hand had the card first (fixture)', hand0.includes(toss), true);

  // deaths: one step back to the damage that killed it
  st = game();
  const a = put(st, 'pup', 1, 'z1f0'),
    b = put(st, 'pup', 1, 'z1f1'),
    c = put(st, 'pup', 1, 'z1f2');
  run(st, ['dealDamage', v([a]), num(3), 'normal']);
  run(st, ['dealDamage', v([b]), num(3), 'combat']);
  Damage.check(st);
  eq('movedBy: a summon killed by a spell’s damage reads "effect"', movedBy(st, a), 'effect');
  eq('movedBy: a summon killed by combat damage reads "combat"', movedBy(st, b), 'combat');
  run(st, ['move', v([c]), 'gy']);
  eq('movedBy: a summon moved to the GY by a spell reads "effect"', movedBy(st, c), 'effect');
  {
    // the seat view says how a card in a GY died lately, for the client's death animations (owner 2026-12-14)
    const sv = EngineView.see(st, 0);
    eq(
      'view: died = spell / combat / plain',
      [sv.objs[a].died, sv.objs[b].died, sv.objs[c].died],
      ['spell', 'combat', 'plain']
    );
  }
  // the latest damage since it last entered the board: older damage from before does not count
  run(st, ['move', v([a]), 'board']);
  run(st, ['dealDamage', v([a]), num(3), 'combat']);
  Damage.check(st);
  eq('movedBy: only damage since it last entered the board counts', movedBy(st, a), 'combat');
  // a support dying with its main: by rule
  st = game();
  const top = put(st, 'brute', 0, 'z0f0');
  const under = Board.summon(Engine.ctx({ state: st, controller: 0 }), 'pup', 0, 0, 'z0f0', 'support');
  run(st, ['move', v([top]), 'gy']);
  eq(
    'movedBy: a support that died with its main reads "rule"',
    [st.objs[under].place.at, movedBy(st, under)],
    ['gy', 'rule']
  );
  eq(
    'movedBy: several objects = the first one; none = ""',
    [run(st, ['movedBy', v([top, under])]), run(st, ['movedBy', v([])])],
    ['effect', '']
  );

  // a cardDest map (Reinoheart: exiled when it leaves the board) also holds when it dies or dies with its main
  st = game();
  const ex = put(st, 'pup', 1, 'z1f0'),
    exTop = put(st, 'brute', 1, 'z1f1'),
    exSup = Board.summon(Engine.ctx({ state: st, controller: 1 }), 'pup', 1, 1, 'z1f1', 'support');
  for (const x of [ex, exSup]) run(st, ['addMap', v([x]), 'cardDest', str('exile'), 'leaves'], 1);
  run(st, ['dealDamage', v([ex]), num(3), 'normal']);
  Damage.check(st);
  run(st, ['move', v([exTop]), 'gy']);
  eq(
    'cardDest map: a summon that dies or dies with its main goes where the map says (exile), not counted as a death',
    [st.objs[ex].place.at, st.objs[exSup].place.at, run(st, ['history', ['players', 'any'], 'deaths', 'game'])],
    ['exile', 'exile', 1]
  );

  // an event's condition at the look before a death: movedBy sees the death being matched (owner 2026-12-14)
  st = game();
  const g1 = put(st, 'grave', 0, 'z0f0'),
    g2 = put(st, 'grave', 0, 'z0f1');
  const gl = life(st, 0);
  run(st, ['dealDamage', v([g1]), num(3), 'normal'], 1);
  run(st, ['dealDamage', v([g2]), num(3), 'combat'], 1);
  Damage.check(st);
  settle(st);
  eq(
    'event if: dies by a spell = triggers; dies in combat = no trigger',
    [at(st, g1), at(st, g2), life(st, 0)],
    ['gy', 'gy', gl + 1]
  );
  {
    const ln = EngineNarrate.events(st, 0, 0).find(l => /^Trigger: Grave: Grave goes on the stack/.test(l)) || '';
    eq(
      'log: a trigger with no written text shows its generated sentence without the kind / name / HP head',
      [ln !== '', /\(Trigger, /.test(ln), /HP/.test(ln), /gain 1 life/.test(ln)],
      [true, false, false, true]
    );
  }

  // ======== E3: arrivedFrom ========
  st = game();
  const cub = add(st, 'pup', 0, 'hand');
  go(st, 0, 'cast', { card: cub });
  settle(st);
  if (st.choice) settle(st);
  eq(
    'arrivedFrom: a unit cast from the hand entered from the stack',
    [st.objs[cub].place.at, arrivedFrom(st, cub)],
    ['board', 'stack']
  );
  run(st, ['move', v([cub]), 'gy']);
  eq('arrivedFrom: still the stack after it left the board (its latest arrival)', arrivedFrom(st, cub), 'stack');
  run(st, ['move', v([cub]), 'board']);
  eq('arrivedFrom: moved GY -> board reads "gy"', arrivedFrom(st, cub), 'gy');
  eq('arrivedFrom: a card never on the board reads ""', arrivedFrom(st, st.deck[0][0]), '');

  // ======== E4: once per turn, read from history ========
  st = game();
  const e1 = add(st, 'echo', 0, 'hand');
  const l0 = life(st, 0);
  run(st, ['move', v([e1]), 'gy']);
  settle(st);
  eq('once per turn (trigger): the first time it triggers', life(st, 0), l0 + 1);
  run(st, ['move', v([e1]), 'hand']);
  run(st, ['move', v([e1]), 'gy']);
  settle(st);
  eq('once per turn (trigger): not a second time this turn, even after leaving the GY', life(st, 0), l0 + 1);
  eq(
    'once per turn (trigger): the skipped trigger is logged',
    st.events.some(e => e.type === 'triggerFailed' && e.why === 'once'),
    true
  );
  Kit.endTurn(st, 0);
  settle(st);
  Kit.endTurn(st, 1);
  settle(st);
  run(st, ['move', v([e1]), 'hand']);
  run(st, ['move', v([e1]), 'gy']);
  settle(st);
  eq('once per turn (trigger): again on a later turn', life(st, 0), l0 + 2);
  // activates: the limit follows the card across the board (history, not a status that ends when it enters)
  st = game();
  const tw = add(st, 'twice', 0, 'hand');
  const t0 = life(st, 0);
  go(st, 0, 'activate', { obj: tw, i: 0 });
  settle(st);
  put(st, 'twice', 0, 'z0f0'); // (a second Twice card, its own limit)
  run(st, ['move', v([tw]), 'board']);
  eq('once per turn (activate): fixture, the used card is on the board now', st.objs[tw].place.at, 'board');
  eq(
    'once per turn (activate): used in hand, refused on the board the same turn',
    go(st, 0, 'activate', { obj: tw, i: 0 }),
    'once'
  );
  eq('once per turn (activate): it resolved once', life(st, 0), t0 + 1);

  // ======== E5: an activate or trigger moved off the stack vanishes ========
  st = game();
  const tw2 = add(st, 'twice', 0, 'hand');
  go(st, 0, 'activate', { obj: tw2, i: 0 });
  const ab = st.stack[0];
  eq('stack move: fixture, an activate on the stack', st.objs[ab].type, 'ability');
  eq('stack move: moving it to a deck returns 1', run(st, ['move', v([ab]), 'deckTop']), 1);
  eq(
    'stack move: it vanished, no card moved, the source stays in hand',
    [st.stack.includes(ab), st.objs[ab].place.at, st.objs[tw2].place.at],
    [false, 'none', 'hand']
  );

  eq('sourceCard: an activate that vanished still names its card (history object)', run(st, ['sourceCard', v([ab])]), [
    tw2,
  ]);
  st = game();
  const tw4 = put(st, 'twice', 0, 'z0f0');
  go(st, 0, 'activate', { obj: tw4, i: 0 });
  eq(
    'sourceCard: an activate on the stack = the card of its source summon',
    run(st, ['sourceCard', ['stackObjects', 'ability']]),
    [tw4]
  );
  settle(st);

  // ======== E6: spellContains ========
  st = game();
  const pc = add(st, 'pup', 0, 'hand'),
    fl = add(st, 'filler', 0, 'hand'),
    wr = add(st, 'wrap', 0, 'hand');
  eq(
    'spellContains: a unit card’s spells use SummonUnit; a draw spell does not',
    [run(st, ['spellContains', v([pc]), str('SummonUnit')]), run(st, ['spellContains', v([fl]), str('SummonUnit')])],
    [1, 0]
  );
  eq('spellContains: the draw spell uses draw', run(st, ['spellContains', v([fl]), str('draw')]), 1);
  eq('spellContains: looks inside the capsules a spell calls', run(st, ['spellContains', v([wr]), str('mill')]), 1);
  go(st, 0, 'cast', { card: wr });
  eq(
    'spellContains: a card on the stack = the spell it was cast with',
    [
      run(st, ['spellContains', ['stackObjects', 'spell'], str('mill')]),
      run(st, ['spellContains', ['stackObjects', 'spell'], str('draw')]),
    ],
    [1, 0]
  );
  settle(st);
  const tw3 = add(st, 'twice', 0, 'hand');
  go(st, 0, 'activate', { obj: tw3, i: 0 });
  eq(
    'spellContains: an activate on the stack = its own spell only (not the card’s default spell)',
    [
      run(st, ['spellContains', ['stackObjects', 'ability'], str('gainLife')]),
      run(st, ['spellContains', ['stackObjects', 'ability'], str('SummonUnit')]),
    ],
    [1, 0]
  );
  eq(
    'spellContains: an unknown node name or nothing = 0',
    [run(st, ['spellContains', v([pc]), str('nope')]), run(st, ['spellContains', v([]), str('draw')])],
    [0, 0]
  );

  // a word that must be among the node's own arguments; castsSummon reads what a castFree would cast, now
  st = game();
  const th = add(st, 'toHand', 0, 'hand'),
    tb = add(st, 'toBoard', 0, 'hand'),
    fs = add(st, 'freeSpells', 0, 'hand'),
    fu = add(st, 'freeUnits', 0, 'hand');
  const sc = (x, ...w) => run(st, ['spellContains', v([x])].concat(w.map(str)));
  eq(
    'spellContains with: move onto the board, not any move',
    [sc(th, 'move'), sc(th, 'move', 'board'), sc(tb, 'move', 'board')],
    [1, 0, 1]
  );
  const ob = add(st, 'offBoard', 0, 'hand');
  eq(
    'spellContains with: a move from the board to the GY is no move onto the board (owner 2026-12-15)',
    [sc(ob, 'move'), sc(ob, 'move', 'board')],
    [1, 0]
  );
  const cs = x => run(st, ['castsSummon', v([x])]);
  eq('castsSummon: no unit card in the hand to cast = 0', cs(fu), 0);
  add(st, 'pup', 0, 'hand');
  const rngAt = st.rng;
  eq(
    'castsSummon: a unit card it would cast = 1; one that casts spell cards = 0; no castFree = 0',
    [cs(fu), cs(fs), cs(th)],
    [1, 0, 0]
  );
  eq('castsSummon: asks nothing and uses no randomness', [st.choice, st.rng], [null, rngAt]);

  // ======== E7: shuffled ========
  st = game();
  const deck = st.deck[0].slice();
  const sh = run(st, ['shuffled', ['cards', me, 'deck']]);
  eq('shuffled: the same objects', sh.slice().sort(), deck.slice().sort());
  eq('shuffled: in another order (seeded)', sh.join() !== deck.join(), true);
  eq('shuffled: empty stays empty', run(st, ['shuffled', v([])]), []);
  const three = st.hand[0].slice(0, 3);
  run(st, ['move', ['shuffled', v(three)], 'deckBottom']);
  eq(
    'shuffled: with move to the deck bottom, the cards end at the bottom',
    st.deck[0].slice(-3).slice().sort(),
    three.slice().sort()
  );

  // ======== E8: materialFits, namedSlot, include ========
  st = game();
  const dx = add(st, 'duo', 0, 'extra');
  const gp = add(st, 'pup', 0, 'gy'),
    gb = add(st, 'brute', 0, 'gy'),
    gk = add(st, 'king', 0, 'gy'),
    ga = add(st, 'aloof', 0, 'gy'),
    gf = add(st, 'filler', 0, 'gy');
  const rule = (from, inc) => run(st, ['extraDeckRule', v([dx]), v(from)].concat(inc ? [v(inc)] : []));
  eq(
    'namedSlot: slot 1 names a card, slot 2 does not, no slot 3',
    [
      run(st, ['namedSlot', v([dx]), num(1)]),
      run(st, ['namedSlot', v([dx]), num(2)]),
      run(st, ['namedSlot', v([dx]), num(3)]),
    ],
    [1, 0, 0]
  );
  eq(
    'materialFits: the base meaning is the slot’s own check',
    [
      run(st, ['materialFits', v([gp]), v([dx]), num(1)]),
      run(st, ['materialFits', v([gb]), v([dx]), num(1)]),
      run(st, ['materialFits', v([gb]), v([dx]), num(2)]),
    ],
    [1, 0, 1]
  );
  eq('materials: Pup + Brute meet the rule; Brute alone does not', [rule([gp, gb]), rule([gb])], [1, 0]);
  eq(
    'materialFits map (King): counts for the slot that names a card',
    [rule([gk, gb]), run(st, ['materialFits', v([gk]), v([dx]), num(1)])],
    [1, 1]
  );
  eq(
    'materialFits map (King): still fits a slot it fits anyway (a unit)',
    run(st, ['materialFits', v([gk]), v([dx]), num(2)]),
    1
  );
  eq(
    'materialFits map (Aloof): never a material',
    [rule([gp, ga]), run(st, ['materialFits', v([ga]), v([dx]), num(2)])],
    [0, 0]
  );
  eq(
    'include: met only when the included object is one of the materials',
    [rule([gp, gb, gk], [gb]), rule([gp, gb], [gf]), rule([gp, gb], [ga])],
    [1, 0, 0]
  );
  eq('include: two objects included', [rule([gp, gb, gk], [gk, gb]), rule([gp, gb, gk], [gp, gk])], [1, 1]);
  const hs = add(st, 'shy', 0, 'hand');
  eq('passive off the board: not in a place its "in" does not name (Shy in hand is a material)', rule([gp, hs]), 1);
  run(st, ['move', v([hs]), 'gy']);
  eq('passive off the board: works where its "in" names the place (Shy in the GY is not)', rule([gp, hs]), 0);
  const picked = run(st, ['materials', 'me', v([dx]), v([gp, gb, gk]), v([gk])]);
  eq('materials with include: the included one is among the picks', [picked.length, picked.includes(gk)], [2, true]);

  // ======== E9: damageOn ========
  st = game();
  const d1 = put(st, 'brute', 1, 'z1f0');
  run(st, ['dealDamage', v([d1]), num(2), 'combat'], 0);
  run(st, ['dealDamage', v([d1]), num(3), 'normal'], 0);
  run(st, ['dealDamage', v([d1]), num(4), 'normal'], 1);
  const dmg = (from, whose, p) => run(st, ['damageOn', v([d1]), from, whose], p);
  eq('damageOn: all / combat / spells', [dmg('any', 'any'), dmg('combat', 'any'), dmg('spell', 'any')], [9, 2, 7]);
  eq(
    'damageOn: whose = the player who dealt it, read from the asking player’s side',
    [dmg('spell', 'foe', 1), dmg('spell', 'me', 1), dmg('any', 'foe', 0), dmg('combat', 'me', 1)],
    [3, 4, 4, 0]
  );
  run(st, ['removeDamage', v([d1]), num(4)]);
  eq('damageOn: removed damage no longer counts', dmg('any', 'any'), 5);
  // a diesAtLethal map that ignores combat damage (Rulkallos-like)
  const p2 = put(st, 'pup', 1, 'z1f1'),
    p3 = put(st, 'pup', 1, 'z1f2');
  const tough = x =>
    run(
      st,
      [
        'addMap',
        v([x]),
        'diesAtLethal',
        ['lessThan', ['add', ['hp', ['callArg', 1]], ['damageOn', ['callArg', 1], 'combat', 'any']], num(0)],
        'passingResolved',
      ],
      1
    );
  tough(p2);
  tough(p3);
  run(st, ['dealDamage', v([p2]), num(5), 'combat'], 0);
  run(st, ['dealDamage', v([p3]), num(5), 'normal'], 0);
  Damage.check(st);
  eq(
    'damageOn + diesAtLethal: lethal combat damage ignored, lethal spell damage kills',
    [st.objs[p2].place.at, st.objs[p3].place.at],
    ['board', 'gy']
  );

  // ======== once per turn siblings in the order question (owner 2026-12-15): one card's once per turn trigger set off by three
  // cards at once: the question marks them as siblings and says what set each off; the first one listed goes on, the others drop
  for (const [w, may] of [
    ['watchMay', true],
    ['watchMust', false],
  ]) {
    st = game();
    put(st, w, 0, 'z0f0');
    const g3 = [add(st, 'pup', 0, 'gy'), add(st, 'echo', 0, 'gy'), add(st, 'brute', 0, 'gy')]; // powers 1, 1, 6
    run(st, ['move', v(g3), 'deckBottom']);
    Turn.flow(st);
    const ab = (st.choice && st.choice.about) || {};
    eq(
      w +
        ': one order question, the three triggers are siblings (same once number), each says which card set it off; mandatory siblings count once',
      [ab.kind, (ab.triggers || []).map(t => t.once), (ab.triggers || []).map(t => t.by && t.by.ids[0]), st.choice.min],
      ['order', [0, 0, 0], g3, may ? 0 : 1]
    );
    const seen = EngineView.see(st, 0);
    eq(
      w + ': the seat view names what set each off (seen moving from the GY, though it is in the deck now)',
      seen.choice.about.triggers.map(t => t.by.map(b => b.name)),
      [['Pup'], ['Echo'], ['Brute']]
    );
    const life0 = life(st, 0),
      pick = 't' + g3.indexOf(g3[2]);
    eq(w + ': listing the brute one first', go(st, 0, 'answer', { ids: [pick] }), null);
    eq(
      w + ': the log says which trigger was put first, by name, and which were left out (owner 2026-12-15)',
      st.events.filter(e => e.type === 'answer').pop().say[0],
      'You order the triggers: ' +
        w +
        ': ' +
        w +
        ' (set off by Brute) (left out: ' +
        w +
        ': ' +
        w +
        ' (set off by Pup), ' +
        w +
        ': ' +
        w +
        ' (set off by Echo))'
    );
    eq(w + ': only one trigger went on the stack', st.stack.length, 1);
    eq(
      w + ': the stack view says what set it off',
      EngineView.see(st, 0).objs[st.stack[0]].by.map(b => b.name),
      ['Brute']
    );
    settle(st);
    eq(w + ': the picked one resolved (6 life from the brute)', life(st, 0) - life0, 6);
    eq(
      w + ': the two others were dropped (left out = declined; mandatory ones by the once per turn rule)',
      st.events.filter(e => e.type === 'triggerFailed').map(e => e.why),
      may ? ['may', 'may'] : ['once', 'once']
    );
  }

  // ======== noObjects (owner 2026-12-15, Tearlaments Sulliek): the empty set; a spellsOf map to it takes every spell away ========
  st = game();
  const wm = put(st, 'watchMust', 0, 'z0f0');
  eq('noObjects: the empty set', run(st, ['noObjects']), []);
  run(st, ['addMap', v([wm]), 'spellsOf', ['noObjects'], 'leaves']);
  const gy3 = add(st, 'pup', 0, 'gy');
  run(st, ['move', v([gy3]), 'deckBottom']);
  Turn.flow(st);
  eq('noObjects: the watcher lost its trigger: nothing went on the stack', [st.stack.length, st.choice], [0, null]);

  // ======== the chooser sees the card of the trigger asking, even in a hidden place (owner 2026-12-15: Perlereino shuffled into
  // its deck set off its own trigger, and the question had no card to show) ========
  st = game();
  const hm = put(st, 'homing', 0, 'z0f0');
  run(st, ['move', v([hm]), 'deckTop']);
  Turn.flow(st);
  const hv = EngineView.see(st, 0);
  eq(
    'view: a may question of a card now in the deck: the chooser sees that card',
    [hv.choice.about.kind, (hv.objs[hv.choice.about.trigger.self] || {}).name],
    ['may', 'Homing']
  );
  eq('view: the foe does not', EngineView.see(st, 1).choice.waiting, true);

  // ======== check (owner 2026-12-15): a value capsule in a filter (x = it, read for each object) and in a trigger event ========
  st = game();
  put(st, 'bigWatch', 0, 'z0f0');
  put(st, 'brute', 0, 'z0f1');
  put(st, 'pup', 1, 'z1f0');
  put(st, 'brute', 1, 'z1f1');
  let lc = life(st, 0);
  run(st, pool.cards.bigCount.defaultSpell.effect[0]);
  eq('check: in a filter, x = it: the two brutes counted', life(st, 0) - lc, 2);
  lc = life(st, 0);
  Board.summon(Engine.ctx({ state: st, controller: 0 }), 'pup', 0, 0, 'z0f2', 'main');
  settle(st);
  eq('check: in a trigger event, a small one entering sets nothing off', life(st, 0) - lc, 0);
  Board.summon(Engine.ctx({ state: st, controller: 0 }), 'brute', 0, 0, 'z0f3', 'main');
  settle(st);
  eq('check: ... a big one does', life(st, 0) - lc, 10);
});
