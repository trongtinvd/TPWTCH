// engine-ygo-phase6.js - the engine work for phase 6 of the "YGO: Tearlaments Ishizu" pack (owner 2026-12-17): casts from the
// place a default spell's "in" lists (an extra deck unit cast from the extra deck), the guarded extra deck default spell
// Then(check, SummonUnit ..), castWithoutCost
Tests.add('engine-ygo-phase6', () => {
  const { eq } = Tests.ctx;
  const num = x => ['value', x],
    me = ['player', 'me'];
  const C = NodeCatalog;
  const card = (id, frame, more) => Object.assign(C.setFrame(C.emptyCard(), frame), { id, name: id, spellHp: 1 }, more);
  const filler = card('filler', 'spell');
  filler.defaultSpell.effect = [['draw', me, num(1)]];
  const pup = card('pup', 'summonUnit', { name: 'Pup', summonPower: 1, summonHp: 1 });
  const unitRule = names => ({
    kind: 'rule',
    condition: null,
    materials: names.map(n => ({ name: n, where: ['isUnit', ['param', n]] })),
  });
  // titan: cast from the extra deck, 1 AP; its summon only when a unit of yours is on the board at resolution
  const titan = card('titan', 'extraDeckUnit', {
    name: 'Titan',
    summonPower: 3,
    summonHp: 3,
    summonRule: unitRule(['a']),
  });
  Object.assign(titan.defaultSpell, {
    in: ['extra'],
    cost: [['spendAP', me, num(1)]],
    effect: [['Then', ['count', ['summons', 'me', 'board', 'main']], ['SummonUnit', null, 'main']]],
  });
  // old: an extra deck unit as before (no in): only other spells summon it
  const old = card('old', 'extraDeckUnit', { name: 'Old', summonPower: 1, summonHp: 1, summonRule: unitRule(['a']) });
  // free: casts free (cost skipped) the extra deck units of its controller
  const free = card('free', 'spell', { name: 'Free' });
  free.defaultSpell.effect = [['castFree', ['cards', me, 'extra'], 'both']];
  // asker: reads castWithoutCost of itself on resolution: gains that much life
  const asker = card('asker', 'summonUnit', { name: 'Asker', summonPower: 1, summonHp: 1 });
  // (a param runs at resolution before the effect, while the card is still on the stack: the Time Thief pattern)
  asker.defaultSpell.params = [{ name: 'w', value: ['castWithoutCost', ['self']] }];
  asker.defaultSpell.effect = [
    ['SummonUnit', null, 'main'],
    ['gainLife', me, ['param', 'w']],
  ];
  const freeAsker = card('freeAsker', 'spell', { name: 'Free asker' });
  freeAsker.defaultSpell.effect = [['castFree', ['cards', me, 'hand'], 'cost']];
  const pool = EngineLoader.load([filler, pup, titan, old, free, asker, freeAsker]);
  eq('ygo phase 6 engine: fixture cards load', pool.errors, []);
  eq(
    'validator: the fixture cards are valid',
    [titan, old, free, asker, freeAsker].flatMap(c => C.validateCard(c).filter(e => e.level === 'error')),
    []
  );

  const none = { opp: {}, own: {} };
  const game = () => {
    const st = Board.newState(pool.cards, { stops: [none, none] });
    for (const p of [0, 1]) for (let i = 0; i < 12; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    return st;
  };
  const go = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));
  const answer = (st, ids) => go(st, st.choice.player, 'answer', { ids });
  const passAll = st => {
    for (let i = 0; i < 40 && (st.stack.length || st.choice); i++)
      if (st.choice) answer(st, st.choice.options.slice(0, st.choice.n));
      else go(st, st.turn.priority, 'pass');
  };
  const add = (st, id, p, where) => Board.addCard(st, id, p, where);
  const put = (st, id, p, zone, role) => {
    const s = Board.summon(Engine.ctx({ state: st, controller: p }), id, p, p, zone, role || 'main');
    st.pending = [];
    return s;
  };
  const apOf = st => st.ap[0].filter(x => !x.spent).length;
  const life = st => Engine.run(['life', ['$v', 0]], { state: st, controller: 0 });
  const casts = (st, p) =>
    EngineView.actions(st, p)
      .filter(c => c.t === 'cast')
      .map(c => c.card);

  // ======== casts from the extra deck ========
  {
    const st = game();
    const t = add(st, 'titan', 0, 'extra'),
      o = add(st, 'old', 0, 'extra');
    eq(
      'cast from extra: listed for a default spell with in: extra, not for an old extra deck unit',
      [casts(st, 0).includes(t), casts(st, 0).includes(o)],
      [true, false]
    );
    eq('cast from extra: an old extra deck unit is refused', go(st, 0, 'cast', { card: o }), 'card');
    eq('cast from extra: the foe cannot cast it', go(st, 1, 'cast', { card: t }), 'card');
    put(st, 'pup', 0, 'z0f0');
    const ap = apOf(st);
    eq('cast from extra: allowed', go(st, 0, 'cast', { card: t }), null);
    eq('cast from extra: on the stack, its cost paid', [st.objs[t].place.at, apOf(st)], ['stack', ap - 1]);
    passAll(st);
    eq('cast from extra: resolves onto the board', st.objs[t].place.at, 'board');
  }
  {
    // the guard: no unit of yours at resolution = no summon, the card goes to the GY (a failed summoning cast)
    const st = game();
    const t = add(st, 'titan', 0, 'extra');
    eq(
      'guarded default: cast with no unit on the board is allowed (the check is in the effect)',
      go(st, 0, 'cast', { card: t }),
      null
    );
    passAll(st);
    eq('guarded default: the check fails: no summon, the card is in the GY', st.objs[t].place.at, 'gy');
  }
  {
    // a hand card's default spell still needs the hand
    const st = game();
    const p = add(st, 'pup', 0, 'gy');
    eq('cast: a card in the GY whose default spell names no GY is refused', go(st, 0, 'cast', { card: p }), 'card');
  }

  // ======== castWithoutCost ========
  {
    const st = game();
    const a = add(st, 'asker', 0, 'hand');
    const was = life(st);
    go(st, 0, 'cast', { card: a });
    passAll(st);
    eq('castWithoutCost: a plain cast = 0', life(st), was);
  }
  {
    const st = game();
    add(st, 'asker', 0, 'hand');
    const f = add(st, 'freeAsker', 0, 'hand');
    const was = life(st);
    go(st, 0, 'cast', { card: f });
    passAll(st);
    eq('castWithoutCost: cast free with its cost skipped = 1', life(st), was + 1);
  }
  {
    const st = game();
    const t = add(st, 'titan', 0, 'extra'),
      f = add(st, 'free', 0, 'hand');
    put(st, 'pup', 0, 'z0f0');
    const ap = apOf(st);
    go(st, 0, 'cast', { card: f });
    passAll(st);
    eq(
      'castFree of an extra deck unit with in: extra: no AP paid, it arrives',
      [st.objs[t].place.at, apOf(st)],
      ['board', ap]
    );
  }
});
