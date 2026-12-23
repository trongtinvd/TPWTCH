// engine-corners.js - rare cases no recorded game reaches (2026-12-23). The C++ engine does every suite again (tests/run.js
// --cpp-suites): what stands here is mostly for it, so both engines are known to agree in these corners too.
Tests.add('engine-corners', () => {
  const { eq } = Tests.ctx;
  const C = NodeCatalog,
    n = x => ['value', x],
    str = x => ['string', x],
    v = x => ['$v', x],
    me = ['player', 'me'],
    foe = ['player', 'foe'];
  const card = (id, frame, more) => Object.assign(C.setFrame(C.emptyCard(), frame), { id, name: id }, more);
  const quick = (id, more) => {
    const c = card(id, 'spell', { spellHp: 1 });
    Object.assign(c.defaultSpell, { speed: 'Quick' }, more);
    return c;
  };
  const target = (from, need) => ['target', 'me', from, n(1), need || 'required'];
  const watch = (id, spells) => Object.assign(card(id, 'summonUnit', { summonPower: 1, summonHp: 9 }), spells);
  const trigger = (when, effect, more) =>
    Object.assign(C.newSpell('trigger', 'summonUnit'), { name: 'T', when, effect, may: false, in: ['board'] }, more);
  const fuse = card('fuse', 'extraDeckUnit', { summonPower: 5, summonHp: 5 });
  fuse.summonRule = {
    kind: 'rule',
    condition: null,
    materials: [{ name: 'a', where: ['hasType', ['param', 'a'], 'Dragon'] }],
  };
  const king = watch('king', {
    passive: [
      Object.assign(C.newSpell('passive', 'summonUnit'), {
        name: 'Clouds',
        effect: [
          [
            'passiveMap',
            ['union', ['summonsIn', ['zoneOf', ['self']], 'all'], ['zones', 'me', 'any', 'any']],
            'visibleTo',
            ['players', 'me'],
          ],
        ],
      }),
    ],
  });
  const asker = Kit.hero('asker', { combat: [['dealDamage', target(['summons', 'foe', 'main']), n(1), 'normal']] });
  const pool = EngineLoader.load(
    Kit.pool(
      [
        quick('filler', { effect: [['gainLife', me, n(0)]] }),
        card('pup', 'summonUnit', { summonPower: 1, summonHp: 3 }),
        card('bell', 'summonEnchantment', { summonHp: 3 }),
        quick('snipe', {
          params: [{ name: 't', value: target(['summons', 'foe', 'main']) }],
          effect: [['dealDamage', ['param', 't'], n(2), 'normal']],
        }),
        quick('copier', { effect: [['copySpell', ['stackObjects', 'spell']]] }),
        quick('roleless', { effect: [['activateRole', me, 'combat']] }),
        quick('nearby', { effect: [['draw', me, n(1)]], cond: ['count', ['adjacent', ['summons', 'foe', 'main']]] }),
        quick('inFront', {
          effect: [['draw', me, n(1)]],
          cond: ['count', ['summonsIn', ['zones', 'foe', 'front', 'any'], 'main']],
        }),
        quick('nextTo', {
          effect: [['draw', me, n(1)]],
          cond: ['count', ['filter', ['adjacent', ['summons', 'me', 'main']], ['isUnit', ['it']]]],
        }),
        fuse,
        king,
        watch('twice', {
          trigger: [trigger(['onGainLife', me], [['draw', me, n(1)]], { oncePerTurn: true })],
        }),
        // its damage kills it, and the drawing goes on
        quick('twoGains', {
          effect: [
            ['gainLife', me, n(1)],
            ['gainLife', me, n(1)],
          ],
        }),
      ],
      [Kit.hero(), asker]
    )
  );
  eq('corners: the cards load', pool.errors, []);
  const none = { opp: {}, own: {} };
  const game = cfg => {
    const st = Board.newState(
      pool.cards,
      Kit.cfg(Object.assign({ stops: [none, none], askForced: true, hand: 0 }, cfg))
    );
    for (const p of [0, 1]) for (let i = 0; i < 10; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    return Kit.settle(st);
  };
  const first = (w, o, k) => o.slice(0, k);
  const run = (st, tree, p, more) =>
    Engine.run(tree, Object.assign({ state: st, controller: p || 0, choose: first }, more));
  const put = (st, id, p, zone, role) =>
    Board.summon(Engine.ctx({ state: st, controller: p }), id, p, p, zone, role || 'main', false, true);
  const count = (st, id, name) => run(st, ['counters', v([id]), str(name)]);
  const go = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));

  // ---- counters that end soon are spent before the lasting ones, whatever order they came in
  {
    const st = game(),
      a = put(st, 'pup', 0, 'z0f0');
    run(st, ['addCounter', v([a]), str('x'), n(2)]);
    run(st, ['addCounter', v([a]), str('x'), n(2), 'turnEnd']);
    eq(
      'removeCounter: 3 of 2 lasting and 2 ending',
      [run(st, ['removeCounter', v([a]), str('x'), n(3)]), count(st, a, 'x')],
      [1, 1]
    );
    run(st, ['removeCounter', v([a]), str('nothing'), n(1)]);
    Board.expire(st, 'turnEnd');
    eq('removeCounter: the ending ones went first', count(st, a, 'x'), 1);
  }

  // ---- a cast taken over: a condition its caster could not see was false. It still does nothing for its new controller
  {
    const st = game(),
      c = Board.addCard(st, 'inFront', 0, 'hand');
    put(st, 'king', 1, 'z1b0'); // in the back row: nothing stands in front, but the clouds hide that
    Turn.flow(st);
    run(st, ['addMap', v([c]), 'controllerAfterCast', n(1), 'never']);
    const draws = st.hand[1].length;
    eq('taken over: the cast is not refused', go(st, 0, 'cast', { card: c }), null);
    eq('taken over: it is known to do nothing', [st.objs[c].controller, st.objs[c].stackObj.fizzles], [1, true]);
    Kit.settle(st);
    eq('taken over: nothing happens', [st.hand[1].length, st.objs[c].place.at], [draws, 'gy']);
  }

  // ---- what a player cannot see: conditions about zones next to something, and in a row
  for (const id of ['nearby', 'nextTo']) {
    const st = game();
    put(st, 'pup', 0, 'z0f0');
    put(st, 'king', 1, 'z1f4');
    const c = Board.addCard(st, id, 0, 'hand');
    Turn.flow(st);
    eq('clouds: ' + id + ' is not refused', go(st, 0, 'cast', { card: c }), null);
    Kit.settle(st);
  }

  // ---- a copy with no legal target, and a role spell its player has not got: they never stay on the stack
  {
    const st = game(),
      b = put(st, 'pup', 1, 'z1f0'),
      s = Board.addCard(st, 'snipe', 0, 'hand'),
      k = Board.addCard(st, 'copier', 1, 'hand');
    Turn.flow(st);
    go(st, 0, 'cast', { card: s });
    go(st, 0, 'answer', { ids: [b] });
    eq('a copy without a target: cast', go(st, 1, 'cast', { card: k }), null);
    Kit.settle(st);
    eq(
      'a copy without a target: it vanished, the spell itself resolved',
      [st.stack.length, run(st, ['hp', v([b])])],
      [0, 1]
    );
    eq('activateRole: no point to pay needed', run(st, ['activateRole', me, 'combat']), 1);
    eq('activateRole: a role nobody has', run(st, ['activateRole', me, 'other']), 0);
    Kit.settle(st);
  }

  // ---- once per turn, set off twice at once: the second one is dropped
  {
    const st = game();
    put(st, 'twice', 0, 'z0f0');
    Turn.flow(st);
    const c = Board.addCard(st, 'twoGains', 0, 'hand'),
      had = st.hand[0].length - 1;
    go(st, 0, 'cast', { card: c });
    Kit.settle(st);
    eq('once per turn, twice at once: one card drawn', st.hand[0].length, had + 1);
  }

  // ---- beneath: a main brings its own supports; the main leaves: they die; a support takes its place
  {
    const st = game(),
      a = put(st, 'pup', 0, 'z0f0'),
      s = put(st, 'pup', 0, 'z0f0', 'support'),
      b = put(st, 'pup', 0, 'z0f1');
    eq('putBeneath: a main and its support', run(st, ['putBeneath', v([a]), v([b])]), 1);
    eq('putBeneath: both lie there, the support beneath', st.zones.z0f1.supports, [a, s]);
    eq('targetStandsFor: a zone stands for a support in the set', run(st, ['targetStandsFor', v('z0f1'), v([s])]), [s]);
    eq('riseToMain: not while there is a main', run(st, ['riseToMain', v([a])]), 0);
    run(st, ['move', v([b]), 'hand']);
    eq('beneath: they die with the main', [st.objs[a].place.at, st.objs[s].place.at], ['gy', 'gy']);
  }
  // ---- shift: a word that is no direction
  {
    const st = game(),
      a = put(st, 'pup', 0, 'z0f0');
    eq(
      'shift: an unknown direction',
      [run(st, ['shift', v([a]), v([]), 'around']), st.objs[a].place.zone],
      [0, 'z0f0']
    );
  }

  // ---- reading cards and the history
  {
    const st = game(),
      f = Board.addCard(st, 'fuse', 0, 'extra'),
      s = put(st, 'pup', 0, 'z0f0'),
      c = Board.addCard(st, 'filler', 0, 'hand');
    Turn.flow(st);
    go(st, 0, 'cast', { card: c });
    Kit.settle(st);
    eq(
      'mentions: a text only a material names',
      [run(st, ['mentions', v([f]), 'Dragon']), run(st, ['mentions', v([s]), 'Dragon'])],
      [1, 0]
    );
    eq('history: spells cast', run(st, ['history', ['players', 'any'], 'casts', 'turn']), 1);
    const l = run(st, ['summonLesserUnit', str('pup'), v([])]);
    eq('cardOf: a Lesser Summon made by no cast has no card', run(st, ['cardOf', v([l])]), []);
    eq('the text of nothing, a yes and a set', run(st, ['sameText', v(null), v('null')]), 1);
  }

  // ---- a Lesser Summon made by a cast: the card of that cast
  {
    const st = game();
    eq('summonUnit: with no card of its own, a new card', !!put(st, 'pup', 0, 'z0f2'), true);
    const x = Engine.run(['summonUnit', v([]), 'main'], {
      state: st,
      controller: 0,
      card: { cardId: 'pup', owner: 0 },
    });
    eq('summonUnit: run for a card that is nowhere, it is made', st.objs[x].type, 'summon');
  }

  // ---- a card that is on the board already is not summoned again
  {
    const st = game(),
      a = put(st, 'pup', 0, 'z0f0'),
      again = { self: a, card: { cardId: 'pup', owner: 0 } };
    eq(
      'summonUnit: already on the board',
      [run(st, ['summonUnit', v(['z0f2']), 'main'], 0, again), st.objs[a].place.zone],
      [0, 'z0f0']
    );
  }

  // ---- taking back a player's own spell while it asks: the cancel names that spell
  {
    const st = game({ avatars: ['asker', 'kit_hero'] });
    put(st, 'pup', 1, 'z1f0');
    put(st, 'pup', 1, 'z1f1');
    Turn.flow(st);
    eq('cancel: the Combat spell asks', [go(st, 0, 'activate', { obj: 'player', i: 0 }), !!st.choice], [null, true]);
    eq(
      'a stop can be set while a question waits',
      go(st, 1, 'setStop', { role: 'opp', kind: 'value', on: true }),
      null
    );
    eq('cancel: taken back', [go(st, 0, 'cancel'), st.stack.length, Turn.ap(st, 0)], [null, 0, 1]);
    eq('cancel: the log names it', st.events[st.events.length - 1].name, 'Combat spell');
  }
});
