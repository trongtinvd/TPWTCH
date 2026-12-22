// engine-ygo-gap-cards.js - the pack "YGO: Raise Moon Rift Zenet" (cards 104-115, owner 2026-12-22: his texts and answers, project doc
// claude/YGO_GAP_PACK.md): each card in a game of two test heroes.
Tests.add('engine-ygo-gap-cards', () => {
  const { eq, check } = Tests.ctx;
  const C = NodeCatalog,
    num = x => ['value', x],
    v = x => ['$v', x],
    me = ['player', 'me'];
  const HOLLOWS = '104_trirealm_rift_hollows',
    DARK = '105_trirealm_rift_darkness',
    CIELO = '106_cielo_the_veil_of_raise_moon',
    NEW = '107_squeeze_the_new_moon_of_raise_moon',
    STARS = '108_stars_of_raise_moon',
    FULL = '109_squeeze_the_full_moon_jackpot',
    AMDUAT = '110_amduat_zenet',
    TAU = '111_tau_zenet_adjat',
    LUCKY = '112_number_7_lucky_straight';
  const card = (id, frame, more) => Object.assign(C.setFrame(C.emptyCard(), frame), { id, name: id, spellHp: 1 }, more);
  const unit = (id, power, hp) => card(id, 'summonUnit', { summonPower: power, summonHp: hp });
  const spell = (id, effect) => {
    const c = card(id, 'spell');
    Object.assign(c.defaultSpell, { speed: 'Quick', effect });
    return c;
  };
  const altar = card('altar', 'summonEnchantment', { summonHp: 3 });
  altar.activate = [
    Object.assign(C.newSpell('activate', 'summonEnchantment'), {
      name: 'Pray',
      speed: 'Fast',
      effect: [['gainLife', me, num(1)]],
    }),
  ];
  const top = ['nthOldest', ['cards', me, 'deck'], ['count', ['cards', me, 'deck']]];
  const pool = EngineLoader.load(
    Kit.pool(
      EngineCards.all().concat([
        spell('filler', [['gainLife', me, num(1)]]),
        spell('search', [['move', top, 'hand']]),
        spell('two', [['draw', me, num(2)]]),
        unit('p1', 1, 3),
        unit('p2', 2, 3),
        unit('p2b', 2, 3),
        unit('p3', 3, 3),
        unit('p5', 5, 9),
        altar,
      ])
    )
  );
  eq('gap cards: the pool loads', pool.errors, []);
  const none = { opp: {}, own: {} };
  const go = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));
  const run = (st, n, p) => Engine.run(n, { state: st, controller: p || 0 });
  const add = (st, id, p, where) => Board.addCard(st, id, p, where || 'hand');
  const game = (cfg, n = 30) => {
    const st = Board.newState(
      pool.cards,
      Kit.cfg(Object.assign({ stops: [none, none], askForced: true, hand: 0 }, cfg))
    );
    for (const p of [0, 1]) for (let i = 0; i < n; i++) add(st, 'filler', p, 'deck');
    Turn.begin(st);
    Kit.toMain(st);
    for (const p of [0, 1])
      for (const id of st.hand[p].slice()) Board.move({ state: st, controller: p }, id, 'deckBottom');
    return st;
  };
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
  // passes until something asks or all is quiet
  const toAsk = st => {
    Turn.flow(st);
    for (let i = 0; i < 60 && st.stack.length && !st.choice; i++) go(st, st.turn.priority, 'pass');
  };
  const ans = (st, ...ids) => {
    const r = go(st, st.choice.player, 'answer', { ids });
    toAsk(st);
    return r;
  };
  const cast = (st, p, c) => {
    const r = go(st, p, 'cast', { card: c });
    if (!r) toAsk(st);
    return r;
  };
  const use = (st, p, obj, i) => {
    const r = go(st, p, 'activate', { obj, i: i || 0 });
    if (!r) toAsk(st);
    return r;
  };
  const why = (st, p, c) => Turn.why(st, p, { t: 'cast', card: c });
  const whyUse = (st, p, obj, i) => Turn.why(st, p, { t: 'activate', obj, i: i || 0 });
  const ap = (st, p, n) => run(st, ['gainAP', me, num(n)], p);
  const pick =
    (...want) =>
    c => {
      const x = want.filter(w => c.options.includes(w));
      return x.length ? x.slice(0, c.n) : null;
    };
  const at = (st, id) => st.objs[id].place.at;
  const hp = (st, id) => run(st, ['hp', v([id])]);
  const pow = (st, id) => run(st, ['power', v([id])]);
  const exile = (st, p, n, down) => {
    for (let i = 0; i < n; i++)
      Board.move({ state: st, controller: p }, add(st, 'filler', p, 'gy'), down ? 'exileFaceDown' : 'exile');
  };
  let st;

  // ======== Trirealm Rift Hollows
  st = game();
  ap(st, 0, 3);
  const h = add(st, HOLLOWS, 0),
    dug = add(st, 'p2', 0, 'gy'),
    dugSpell = add(st, 'filler', 0, 'gy'),
    deckTop = add(st, 'p1', 0, 'gy');
  for (const x of [dug, dugSpell]) Board.move({ state: st, controller: 0 }, x, 'exileFaceDown');
  Board.move({ state: st, controller: 0 }, deckTop, 'deckTop');
  const inHand = add(st, 'filler', 0),
    al = put(st, 'altar', 0, 2, 'back');
  eq('Hollows: is cast', cast(st, 0, h), null);
  while (st.choice && st.choice.options.every(x => st.zones[x])) ans(st, st.choice.options[0]);
  eq(
    'Hollows: asks for up to 2 face-down units, the one just exiled too',
    [st.choice.min, st.choice.n, st.choice.options.slice().sort()],
    [0, 2, [dug, deckTop].sort()]
  );
  ans(st, dug, deckTop);
  eq(
    'Hollows: both in the hand, the spell stays exiled',
    [at(st, dug), at(st, deckTop), at(st, dugSpell)],
    ['hand', 'hand', 'exile']
  );
  eq('Hollows: no spell can be cast', why(st, 0, inHand), 'forbidden');
  eq('Hollows: no enchantment', why(st, 0, add(st, 'altar', 0)), 'forbidden');
  eq('Hollows: a unit can', why(st, 0, dug), null);
  eq('Hollows: an enchantment’s activate is off', whyUse(st, 0, al), 'ability');
  eq('Hollows: avatar spells are free', whyUse(st, 0, 'player', 1), null);
  Kit.endTurn(st, 0);
  Kit.endTurn(st, 1);
  eq('Hollows: over with the turn', [why(st, 0, inHand), whyUse(st, 0, al)], [null, null]);

  // ======== Trirealm Rift Darkness
  st = game();
  const d = add(st, DARK, 0);
  check('Darkness: 1 point and no units: refused', !!why(st, 0, d), why(st, 0, d));
  const a1 = put(st, 'p1', 0, 0),
    a2 = put(st, 'p2', 0, 1);
  cast(st, 0, d);
  eq('Darkness: only the units can pay', Object.values(st.choice.about.labels), ['Send 2 units you control to the GY']);
  Kit.settle(st, pick('mode2', a1, a2));
  eq('Darkness: they are gone, it is there', [at(st, a1), at(st, a2), at(st, d)], ['gy', 'gy', 'board']);
  eq(
    'Darkness: 8 cards exiled face down',
    [st.exile[0].length, st.exile[0].every(x => st.objs[x].place.down)],
    [8, true]
  );
  const lethal = () => run(st, ['diesAtLethal', v(d)]);
  eq('Darkness: 8 cards: nothing yet', [lethal(), whyUse(st, 0, d)], [1, 'cond']);
  exile(st, 1, 2); // the foe's count too
  run(st, ['dealDamage', v([d]), num(9), 'combat'], 1);
  Damage.check(st);
  eq('Darkness 10+: combat damage does not kill it', [hp(st, d), at(st, d)], [-5, 'board']);
  exile(st, 0, 10, true);
  const big = put(st, 'p5', 1, 0);
  use(st, 0, d);
  check(
    'Darkness 20+: any summon, no player',
    st.choice.options.includes(big) && !st.choice.options.includes(1),
    st.choice.options
  );
  Kit.settle(st, pick(big));
  eq('Darkness 20+: 20 damage', at(st, big), 'gy');
  eq('Darkness 20+: once per turn', whyUse(st, 0, d), 'once');
  Kit.endTurn(st, 0);
  Kit.endTurn(st, 1);
  // 10+: the Value spell gives 3 AP
  eq(
    'Darkness 10+: the Value spell gives 3 action points',
    st.events.slice(-60).filter(e => e.type === 'apGained' && e.player === 0).length,
    3
  );
  exile(st, 0, 10);
  const hand0 = st.hand[0].length;
  Kit.settle(st);
  Kit.endTurn(st, 0, c => (c.options.includes('yes') ? ['yes'] : null));
  eq('Darkness 30+: a card of the exile at the Passing spell', st.hand[0].length, hand0 + 1);
  run(st, ['dealDamage', v([d]), num(5), 'normal'], 1);
  Damage.check(st);
  eq('Darkness: spell damage kills it', at(st, d), 'gy');
  // its target may be a spell on the stack: the foe's Tau-Zenet answers with a Fast activate, but a Slow activate needs an empty stack,
  // so the options are read as if one were there
  st = game();
  const d2 = put(st, DARK, 0, 0);
  Kit.settle(st);
  go(st, 0, 'cast', { card: add(st, 'filler', 0) });
  const onStack = st.stack[0],
    aim = st.pool[DARK].activate[0].params[0].value[2];
  check('Darkness: a spell on the stack can be hit', run(st, aim).includes(onStack), run(st, aim));
  check('Darkness: a summon too', run(st, aim).includes(d2));
  Kit.settle(st);
  Kit.endTurn(st, 0);
  Kit.toMain(st);

  // ======== Cielo
  st = game();
  const c1 = add(st, CIELO, 0, 'gy');
  Board.move({ state: st, controller: 0 }, c1, 'deckTop');
  run(st, ['draw', me, num(1)]);
  toAsk(st);
  eq('Cielo: drawn: asked', st.choice && st.choice.options, ['yes', 'no']);
  Kit.settle(st);
  eq('Cielo: summoned', at(st, c1), 'board');
  const n0 = st.hand[0].length;
  use(st, 0, c1);
  eq('Cielo: draws a card', st.hand[0].length, n0 + 1);
  eq('Cielo: once per turn', whyUse(st, 0, c1), 'once');
  run(st, ['move', top, 'hand']);
  eq('Cielo: no card is added from your deck', st.hand[0].length, n0 + 1);
  run(st, ['move', top, 'hand'], 1);
  eq('Cielo: the foe’s cards are', st.hand[1].length, 1);
  eq('Cielo: cannot be cast by hand', why(st, 0, add(st, CIELO, 0)), 'trigger');
  st = game();
  const c2 = add(st, CIELO, 0, 'gy');
  Board.move({ state: st, controller: 0 }, c2, 'deckTop');
  run(st, ['move', v([c2]), 'hand']);
  toAsk(st);
  eq('Cielo: added without a draw: nothing', [st.choice, at(st, c2)], [null, 'hand']);

  // ======== Squeeze, the New Moon
  st = game();
  const m1 = add(st, NEW, 0);
  eq('New Moon: cannot be cast', why(st, 0, m1), 'cond');
  go(st, 0, 'cast', { card: add(st, 'filler', 0) });
  Kit.settle(st);
  use(st, 0, m1);
  Kit.settle(st, pick('mode2'));
  eq('New Moon: discarded', at(st, m1), 'gy');
  let k = st.hand[0].length;
  run(st, ['draw', me, num(3)], 1);
  Kit.settle(st);
  eq('New Moon b: the foe’s draws give nothing', st.hand[0].length, k);
  run(
    st,
    ['move', ['filter', ['cards', me, 'deck'], ['greaterThan', num(3), ['count', ['cards', me, 'gy']]]], 'gy'],
    1
  );
  const two = st.gy[1].slice(0, 2);
  for (const x of two) Board.move({ state: st, controller: 1 }, x, 'deckTop');
  run(st, ['move', v(two), 'hand'], 1);
  Kit.settle(st);
  eq('New Moon b: 2 cards added: draw 2', st.hand[0].length, k + 2);
  run(st, ['move', top, 'hand']);
  eq('New Moon: from now on only draws', st.hand[0].length, k + 2);
  Kit.endTurn(st, 0);
  Kit.endTurn(st, 1);
  k = st.hand[0].length;
  run(st, ['move', top, 'hand']);
  eq('New Moon: also in later turns', st.hand[0].length, k);
  run(st, ['draw', me, num(1)]);
  eq('New Moon: draws work', st.hand[0].length, k + 1);
  st = game();
  run(st, ['move', top, 'hand']);
  eq('New Moon: not after an add this game', whyUse(st, 0, add(st, NEW, 0)), 'cond');

  // ======== Stars of Raise Moon
  st = game();
  const goal = add(st, 'p3', 0, 'deck'),
    s1 = add(st, STARS, 0);
  cast(st, 0, s1);
  eq('Stars: only units', st.choice.options, [goal]);
  ans(st, goal);
  eq('Stars: on top, known to both', [st.deck[0][0], EngineView.see(st, 1).known[0].map(x => x.pos)], [goal, [1]]);
  for (const p of [0, 1]) run(st, ['move', top, 'hand'], p);
  eq(
    'Stars: neither player can add',
    st.hand.map(x => x.length),
    [0, 0]
  );
  use(st, 0, s1);
  eq('Stars in the GY: only the first choice without an extra deck unit', Object.values(st.choice.about.labels), [
    'Each player draws a card',
  ]);
  Kit.settle(st);
  eq('Stars: each draws, it is exiled', [st.hand.map(x => x.length), at(st, s1)], [[1, 1], 'exile']);
  Kit.endTurn(st, 0);
  const nh = st.hand[1].length;
  run(st, ['move', top, 'hand'], 1);
  eq('Stars: over with the turn', st.hand[1].length, nh + 1);

  // ======== Squeeze, the Full Moon - JACKPOT!
  st = game();
  const fm = add(st, FULL, 0, 'extra'),
    f1 = put(st, 'p5', 1, 1),
    mine = put(st, 'p3', 0, 1),
    fe = put(st, 'altar', 1, 1, 'back');
  run(st, ['draw', me, num(2)]);
  eq('Full Moon: 2 draws are not enough', why(st, 0, fm), 'cond');
  run(st, ['draw', me, num(1)]);
  eq('Full Moon: 3 are', why(st, 0, fm), null);
  const theirs = st.deck[1].slice(0, 3);
  cast(st, 0, fm);
  Kit.settle(st);
  eq(
    'Full Moon: the 3 cards drawn lie beneath it',
    st.zones[st.objs[fm].place.zone].supports.slice().sort(),
    theirs.slice().sort()
  );
  eq('Full Moon: 3 damage to each unit of the foe, no enchantment', [hp(st, f1), hp(st, fe)], [6, 3]);
  run(st, ['dealDamage', v([mine]), num(2), 'normal'], 1);
  eq('Full Moon: takes the damage of your units', [hp(st, mine), hp(st, fm)], [3, 3]);
  st = game();
  run(st, ['move', top, 'hand']);
  Kit.endTurn(st, 0);
  Kit.endTurn(st, 1);
  run(st, ['draw', me, num(3)]);
  eq('Full Moon: an add earlier this game stops it', why(st, 0, add(st, FULL, 0, 'extra')), 'cond');

  // ======== Amduat Zenet + Tau-Zenet Adjat
  st = game({}, 5);
  const am = add(st, AMDUAT, 0),
    tau = add(st, TAU, 0, 'extra'),
    x3 = add(st, 'p3', 0, 'deck'),
    x2 = add(st, 'p2', 0),
    x2b = add(st, 'p2', 0, 'deck'),
    x1 = put(st, 'p1', 0, 0),
    old = add(st, 'p5', 0, 'gy');
  add(st, '85_baronne_de_fleur', 0, 'extra');
  cast(st, 0, am);
  eq('Amduat: only the Zenet unit', st.choice.options, [tau]);
  ans(st, tau);
  eq('Amduat: units of the hand, the deck and the board', st.choice.options.slice().sort(), [x3, x2, x2b, x1].sort());
  ans(st, x3);
  ans(st, x2);
  eq('Amduat: 5 of 6, no second p2', st.choice.options, [x1]);
  ans(st, x1);
  while (st.choice && st.choice.options.every(x => st.zones[x])) ans(st, st.choice.options[0]);
  check(
    'Amduat: may put a unit of the GY beneath',
    st.choice && st.choice.min === 0 && st.choice.options.includes(old),
    st.choice
  );
  ans(st, old);
  eq(
    'Amduat: the materials are in the GY, Tau-Zenet on the board',
    [x3, x2, x1, tau].map(x => at(st, x)),
    ['gy', 'gy', 'gy', 'board']
  );
  eq('Amduat: beneath it', st.zones[st.objs[tau].place.zone].supports, [old]);
  run(st, ['dealDamage', v([tau]), num(4), 'normal'], 1);
  eq('Tau-Zenet: with a support no spell damage', hp(st, tau), 5);
  run(st, ['dealDamage', v([tau]), num(4), 'combat'], 1);
  eq('Tau-Zenet: combat damage counts', hp(st, tau), 1);
  use(st, 0, am);
  Kit.settle(st, pick(tau));
  eq('Amduat in the GY: 3 damage removed, exiled', [hp(st, tau), at(st, am)], [4, 'exile']);
  // Tau-Zenet's activate: itself and another for two of the foe's
  const y = put(st, 'p1', 0, 4),
    e1 = put(st, 'p1', 1, 0),
    e2 = put(st, 'altar', 1, 0, 'back');
  eq('Tau-Zenet: its activate', go(st, 0, 'activate', { obj: tau, i: 0 }), null);
  go(st, 0, 'answer', { ids: [tau, y] });
  eq('Tau-Zenet: that many targets', [st.choice.min, st.choice.n], [2, 2]);
  go(st, 0, 'answer', { ids: [e1, e2] });
  toAsk(st);
  check(
    'Tau-Zenet: then a unit of your GY, itself too',
    st.choice && st.choice.options.includes(tau) && st.choice.min === 0
  );
  Kit.settle(st, pick(tau));
  eq('Tau-Zenet: returned to the hand', [at(st, e1), at(st, e2)], ['hand', 'hand']);
  eq('Tau-Zenet: back, once per turn holds', [at(st, tau), whyUse(st, 0, tau)], ['board', 'once']);
  eq('Tau-Zenet: cannot be cast from the extra deck', why(st, 0, add(st, TAU, 0, 'extra')), 'cond');

  // ======== Number 7: Lucky Straight
  let seven = 0,
    other = 0;
  for (let seed = 1; seed < 60 && (!seven || !other); seed++) {
    st = game({ seed });
    const lu = add(st, LUCKY, 0, 'extra'),
      u1 = put(st, 'p2', 0, 0),
      u2 = put(st, 'p2b', 0, 1),
      u3 = put(st, 'p3', 0, 2),
      f2 = put(st, 'p5', 1, 1);
    if (seed === 1) {
      const b = game();
      put(b, 'p2', 0, 0);
      put(b, 'p3', 0, 1);
      eq('Lucky Straight: units of different power are no materials', why(b, 0, add(b, LUCKY, 0, 'extra')), 'cond');
    }
    cast(st, 0, lu);
    if (st.choice) eq('Lucky Straight: not the 3-power unit', st.choice.options.includes(u3), false);
    Kit.settle(st, pick(u1, u2));
    eq('Lucky Straight: both beneath', st.zones[st.objs[lu].place.zone].supports.slice().sort(), [u1, u2].sort());
    eq('Lucky Straight: its activate', use(st, 0, lu), null);
    ans(st, u1);
    const asked = !!st.choice;
    if (asked) {
      eq('Lucky Straight 7: three effects', Object.keys(st.choice.about.labels).length, 3);
      ans(st, 'mode1');
    }
    const rolls = st.events.filter(e => e.type === 'roll').map(e => e.n);
    eq('Lucky Straight: two rolls, a choice only at 7', [rolls.length, asked], [2, rolls[0] + rolls[1] === 7]);
    eq('Lucky Straight: power = the higher roll', pow(st, lu), Math.max(...rolls));
    if (asked) {
      seven++;
      eq(
        'Lucky Straight 7: everything else is gone, its material stays',
        [u3, f2, u2, lu].map(x => at(st, x)),
        ['gy', 'gy', 'board', 'board']
      );
    } else {
      other++;
      Kit.endTurn(st, 0);
      eq('Lucky Straight: still in the foe’s turn', pow(st, lu), Math.max(...rolls));
      Kit.endTurn(st, 1);
      eq('Lucky Straight: over after it', pow(st, lu), 1);
    }
  }
  check('Lucky Straight: a 7 and another total were seen', seven > 0 && other > 0);
});
