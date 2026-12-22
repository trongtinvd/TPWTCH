// engine-avatar-nodes.js - the engine pieces for the cards changed by the avatar update (owner 2026-12-19): the engine rule
// canResolve(x, object) (asked of the stack object, then of its controller; 0 = countered: Deep Sea Shark), roleOf(what),
// roleSpellCount(who, role, when), activateRole(who, role) (a free Combat / Passing spell: cost not paid, once per turn ignored) and
// eventSpell() (the stack object an event happened in: Gravekeeper's Trap). Also: asking whether a command is legal never moves
// the seeded random generator (a cost may shuffle), and nothing the game reads again and again may use a random order.
Tests.add('engine-avatar-nodes', () => {
  const { eq, check } = Tests.ctx;
  const C = NodeCatalog;
  const card = (id, frame, more) => Object.assign(C.setFrame(C.emptyCard(), frame), { id, name: id }, more);
  const me = ['player', 'me'],
    num = x => ['value', x],
    str = x => ['string', x],
    v = x => ['$v', x],
    mine = ['summons', 'me', 'main'];
  const role = (kind, r, effect, more) =>
    Object.assign(C.newSpell(kind, 'character'), { name: r, role: r, effect, hp: 0 }, more);
  const passive = effect => Object.assign(C.newSpell('passive', 'character'), { effect });
  const hero = (id, valueEffect) =>
    card(id, 'character', {
      life: 20,
      race: { distance: 0, speed: 1, acceleration: 0 },
      trigger: [role('trigger', 'value', valueEffect, { when: ['onTurnStart', me], may: false })],
      activate: [
        role('activate', 'combat', [['addCounter', mine, str('attack'), num(1), 'turnEnd']], {
          cost: [['spendAP', me, num(1)]],
        }),
        role('activate', 'passing', [['endTurn', me]]),
      ],
      passive: [passive([['passiveMap', ['players', 'me'], 'attackSpeed', str('fast')]])],
    });
  const quickSpell = (id, effect) => {
    const c = card(id, 'spell', { spellHp: 0 });
    Object.assign(c.defaultSpell, { speed: 'Quick', effect });
    return c;
  };
  const unit = (id, power, hp, more) =>
    card(id, 'summonUnit', Object.assign({ summonPower: power, summonHp: hp }, more));
  const trig = (when, effect) => Object.assign(C.newSpell('trigger', 'summonUnit'), { when, effect, may: false });
  // the old Deep Sea Shark's way (owner 2026-12-19): a map on the foe player that counters their next Combat spell and ends itself
  const sharkMap = [
    'addMap',
    ['players', 'foe'],
    'canResolve',
    [
      'and',
      ['not', ['and', ['sameText', ['roleOf', ['callArg', 'object']], str('combat')], ['endThisMap']]],
      ['previousValue'],
    ],
    'never',
  ];
  const watcher = unit('watcher', 1, 5, {
    trigger: [trig(['onDraw', me, ['sameText', ['roleOf', ['eventSpell']], str('value')]], [['gainLife', me, num(5)]])],
  });
  const pool = EngineLoader.load([
    hero('plain', [['gainAP', me, num(1)]]),
    hero('drawer', [
      ['draw', me, num(1)],
      ['gainAP', me, num(1)],
    ]),
    quickSpell('net', [sharkMap]),
    quickSpell('again', [['activateRole', me, 'combat']]),
    quickSpell('drawone', [['draw', me, num(1)]]),
    quickSpell('filler', [['gainLife', me, num(0)]]),
    unit('u3', 3, 4),
    // its cost reads your units in a random order: working out whether it can be paid shuffles
    unit('shuffler', 1, 9, {
      activate: [
        Object.assign(C.newSpell('activate', 'summonUnit'), {
          speed: 'Fast',
          cost: [['dealDamage', ['shuffled', mine], num(1), 'normal']],
          effect: [['gainLife', me, num(1)]],
        }),
      ],
    }),
    watcher,
  ]);
  eq('nodes fixture: loads', pool.errors, []);
  const none = { opp: {}, own: {} };
  const game = (avatars, cfg) => {
    const st = Board.newState(pool.cards, Object.assign({ stops: [none, none], avatars, first: 0, noRace: true }, cfg));
    for (const p of [0, 1]) for (let i = 0; i < 10; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    return st;
  };
  const go = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));
  const passAll = st => {
    for (let i = 0; i < 40 && st.stack.length && !st.choice; i++) go(st, st.turn.priority, 'pass');
  };
  const run = (st, n, p) => Engine.run(n, { state: st, controller: p || 0 });
  const put = (st, id, p, col) => {
    const s = Board.summon(Engine.ctx({ state: st, controller: p }), id, p, p, Board.zoneKey(p, 'front', col), 'main');
    Turn.flow(st);
    passAll(st);
    return s;
  };
  const counters = (st, id) => run(st, ['counters', v([id]), str('attack')]);
  const combat = (st, p) => go(st, p, 'activate', { obj: 'player', i: 0 });
  const passing = (st, p) => {
    go(st, p, 'activate', { obj: 'player', i: 1 });
    const n = st.turn.n;
    for (let i = 0; i < 20 && st.turn.n === n; i++) go(st, st.turn.priority, 'pass');
    passAll(st); // the next player's Value spell
  };
  const cast = (st, p, id) => {
    const c = Board.addCard(st, id, p, 'hand');
    const r = go(st, p, 'cast', { card: c });
    passAll(st);
    return r;
  };
  const sharkMaps = (st, p) => st.players[p].statuses.filter(s => s.kind === 'map' && s.name === 'canResolve').length;

  // ---- resolves: by default every stack object resolves
  let st = game(['plain', 'plain']);
  passAll(st);
  let a = put(st, 'u3', 0, 0);
  combat(st, 0);
  passAll(st);
  eq('resolves: by default the Combat spell resolves', counters(st, a), 1);

  // ---- the Shark map: the foe's next Combat spell is countered (the AP stays spent, it counts as their Combat spell), the map
  // ends itself; the one after resolves
  st = game(['plain', 'plain']);
  passAll(st);
  eq('shark map: cast', cast(st, 0, 'net'), null);
  eq('shark map: on the foe player', sharkMaps(st, 1), 1);
  passing(st, 0);
  const b = put(st, 'u3', 1, 0);
  eq('shark map: player 2’s turn, 1 point', [st.turn.player, Turn.ap(st, 1)], [1, 1]);
  eq('shark map: the Combat spell goes on the stack', combat(st, 1), null);
  passAll(st);
  eq('shark map: countered: no counter, its point spent', [counters(st, b), Turn.ap(st, 1)], [0, 0]);
  check(
    'shark map: logged as countered by a rule',
    st.events.some(e => e.type === 'countered' && e.why === 'rule')
  );
  eq('shark map: the map ended itself', sharkMaps(st, 1), 0);
  eq('shark map: it still counts as their Combat spell this turn', combat(st, 1), 'once');
  eq(
    'shark map: roleSpellCount: put once, resolved never',
    [
      run(st, ['roleSpellCount', ['player', 'me'], 'combat', 'put'], 1),
      run(st, ['roleSpellCount', ['player', 'me'], 'combat', 'resolved'], 1),
    ],
    [1, 0]
  );
  passing(st, 1);
  passing(st, 0);
  combat(st, 1);
  passAll(st);
  eq('shark map: the next Combat spell resolves', counters(st, b), 1);

  // ---- two maps: the next two Combat spells are countered, one each (owner 2026-12-19)
  st = game(['plain', 'plain']);
  passAll(st);
  cast(st, 0, 'net');
  cast(st, 0, 'net');
  eq('two maps: on the foe player', sharkMaps(st, 1), 2);
  passing(st, 0);
  combat(st, 1);
  passAll(st);
  eq('two maps: the first Combat spell used one map', sharkMaps(st, 1), 1);
  passing(st, 1);
  passing(st, 0);
  const b2 = put(st, 'u3', 1, 1);
  combat(st, 1);
  passAll(st);
  eq('two maps: the second Combat spell is countered too, no map left', [counters(st, b2), sharkMaps(st, 1)], [0, 0]);

  // ---- the map lets other stack objects through (a Passing spell, a card)
  st = game(['plain', 'plain']);
  passAll(st);
  cast(st, 0, 'net');
  passing(st, 0);
  eq('shark map: a card of the foe resolves, the map stays', [cast(st, 1, 'filler'), sharkMaps(st, 1)], [null, 1]);

  // ---- roleOf / roleSpellCount
  st = game(['plain', 'plain']);
  eq('roleOf: the Value spell on the stack', run(st, ['roleOf', v([st.stack[0]])]), 'value');
  eq('roleOf: a player is no role spell', run(st, ['roleOf', ['players', 'me']]), '');
  passAll(st);
  eq(
    'roleSpellCount: the Value spell resolved once this turn',
    run(st, ['roleSpellCount', ['player', 'me'], 'value', 'resolved']),
    1
  );
  combat(st, 0);
  passAll(st);
  eq(
    'roleSpellCount: one Combat spell resolved',
    run(st, ['roleSpellCount', ['player', 'me'], 'combat', 'resolved']),
    1
  );
  passing(st, 0);
  eq(
    'roleSpellCount: counted per turn and per player',
    [
      run(st, ['roleSpellCount', ['player', 'me'], 'combat', 'resolved'], 0),
      run(st, ['roleSpellCount', ['player', 'me'], 'passing', 'put'], 0),
    ],
    [0, 0]
  );

  // ---- activateRole: a free Combat spell (no cost, once per turn ignored)
  st = game(['plain', 'plain']);
  passAll(st);
  a = put(st, 'u3', 0, 0);
  combat(st, 0);
  passAll(st);
  eq('activateRole: the Combat spell used, its point spent', [counters(st, a), Turn.ap(st, 0)], [1, 0]);
  const g = Board.addCard(st, 'again', 0, 'hand');
  go(st, 0, 'cast', { card: g });
  for (let i = 0; i < 4 && st.stack.length && st.objs[st.stack[0]].cardId === 'again'; i++)
    go(st, st.turn.priority, 'pass');
  eq(
    'activateRole: the Combat spell is on the stack again (a free one)',
    [st.stack.length, st.objs[st.stack[0]] && st.objs[st.stack[0]].role],
    [1, 'combat']
  );
  passAll(st);
  eq('activateRole: it resolved: a second counter, no point spent', [counters(st, a), Turn.ap(st, 0)], [2, 0]);
  eq('activateRole: counted', run(st, ['roleSpellCount', ['player', 'me'], 'combat', 'resolved']), 2);
  eq('activateRole: a player without that spell: 0', run(st, ['activateRole', ['player', 'me'], 'value']), 0);

  // ---- eventSpell: only the cards the Value spell draws
  st = game(['drawer', 'plain']);
  passAll(st);
  put(st, 'watcher', 0, 0);
  const life0 = () => run(st, ['life', v(0)]);
  let l = life0();
  cast(st, 0, 'drawone');
  eq('eventSpell: a draw by another spell: no trigger', life0(), l);
  passing(st, 0);
  passing(st, 1);
  eq('eventSpell: the draw of the Value spell sets it off', life0(), l + 5);
  eq('eventSpell: outside any resolution: nothing', run(st, ['count', ['eventSpell']]), 0);

  // ---- asking changes nothing: a cost that shuffles does not move the random generator during Turn.why, paying it does
  st = game(['plain', 'plain']);
  passAll(st);
  a = put(st, 'shuffler', 0, 0);
  put(st, 'u3', 0, 1);
  const before = st.rng;
  eq('why: the ability may be activated', Turn.why(st, 0, { t: 'activate', obj: a, i: 0 }), null);
  eq('why: the random generator is unchanged', st.rng, before);
  eq('... activating it', go(st, 0, 'activate', { obj: a, i: 0 }), null);
  check('... moves the generator', st.rng !== before);

  // ---- a random order is made once, by a spell that runs (owner 2026-12-22, fuzz seeds 4038 / 5177): what the game reads again and
  // again (a passive, a condition, a trigger's event, a map's "to") would get another order each time, and reading would change the
  // game. The card check refuses it there
  const errs = c => C.validateCard(c).filter(e => e.level === 'error' && /shuffled/.test(e.msg));
  const rnd = ['shuffled', mine],
    countRnd = ['count', rnd];
  const passiveOf = effect =>
    unit('x', 1, 1, { passive: [Object.assign(C.newSpell('passive', 'summonUnit'), { effect })] });
  eq(
    'shuffled: refused in a passive (what)',
    errs(passiveOf([['passiveMap', rnd, 'power', ['previousValue']]])).length,
    1
  );
  eq('shuffled: refused in a passive (to)', errs(passiveOf([['passiveMap', mine, 'power', countRnd]])).length, 1);
  eq(
    'shuffled: refused in a trigger event',
    errs(unit('x', 1, 1, { trigger: [trig(['onDraw', me, countRnd], [['gainLife', me, num(1)]])] })).length,
    1
  );
  const cond = quickSpell('x', [['gainLife', me, num(1)]]);
  cond.defaultSpell.cond = countRnd;
  eq('shuffled: refused in a condition', errs(cond).length, 1);
  eq(
    'shuffled: refused in the "to" of a map on a value',
    errs(quickSpell('x', [['addMap', mine, 'power', countRnd, 'never']])).length,
    1
  );
  // allowed where it runs once: an effect, the objects a map is put on, a map on a function that acts itself
  eq('shuffled: fine in an effect', errs(quickSpell('x', [['move', rnd, 'deckBottom']])).length, 0);
  eq(
    'shuffled: fine as what a map is put on',
    errs(quickSpell('x', [['addMap', rnd, 'power', ['previousValue'], 'never']])).length,
    0
  );
  eq(
    'shuffled: fine in a map on a function that acts',
    [
      errs(quickSpell('x', [['addMap', me, 'draw', ['move', rnd, 'deckBottom'], 'never']])).length,
      errs(passiveOf([['passiveMap', me, 'draw', ['move', rnd, 'deckBottom']]])).length,
    ],
    [0, 0]
  );
});
