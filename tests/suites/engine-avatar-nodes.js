// engine-avatar-nodes.js - the engine pieces for the cards changed by the avatar update (owner 2026-12-19): the engine rule
// resolves(x, object) (asked of the stack object, then of its controller; 0 = countered: Deep Sea Shark), roleOf(what),
// roleSpells(who, role, when), activateRole(who, role) (a free Combat / Passing spell: cost not paid, once per turn ignored) and
// eventSource() (the stack object an event happened in: Gravekeeper's Trap). Also: asking whether a command is legal never moves
// the seeded random generator (a passive read on the way may shuffle).
Tests.add('engine-avatar-nodes', () => {
  const { eq, check } = Tests.ctx;
  const C = NodeCatalog;
  const card = (id, frame, more) => Object.assign(C.setFrame(C.emptyCard(), frame), { id, name: id }, more);
  const me = ['player', 'me'],
    num = x => ['value', x],
    str = x => ['string', x],
    v = x => ['$v', x],
    mine = ['summons', 'me', 'board', 'main'];
  const role = (kind, r, effect, more) =>
    Object.assign(C.newSpell(kind, 'character'), { name: r, role: r, effect, hp: 0 }, more);
  const passive = effect => Object.assign(C.newSpell('passive', 'character'), { effect });
  const hero = (id, valueEffect) =>
    card(id, 'character', {
      life: 20,
      race: { distance: 0, speed: 1, acceleration: 0 },
      trigger: [role('trigger', 'value', valueEffect, { when: ['onTurnStart', me], may: false })],
      activate: [
        role('activate', 'combat', [['addCounter', mine, str('attack'), num(1), 'passingResolved']], {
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
    'resolves',
    ['and', ['not', ['and', ['sameText', ['roleOf', ['callArg', 2]], str('combat')], ['unmap']]], ['prev']],
    'never',
  ];
  const watcher = unit('watcher', 1, 5, {
    trigger: [
      trig(['onDraw', me, ['sameText', ['roleOf', ['eventSource']], str('value')]], [['gainLife', me, num(5)]]),
    ],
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
    unit('shuffler', 1, 9, {
      passive: [
        Object.assign(C.newSpell('passive', 'summonUnit'), {
          effect: [['passiveMap', ['shuffled', mine], 'power', ['prev']]],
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
  const sharkMaps = (st, p) => st.players[p].statuses.filter(s => s.kind === 'map' && s.name === 'resolves').length;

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
    'shark map: roleSpells: put once, resolved never',
    [
      run(st, ['roleSpells', ['player', 'me'], 'combat', 'put'], 1),
      run(st, ['roleSpells', ['player', 'me'], 'combat', 'resolved'], 1),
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

  // ---- roleOf / roleSpells
  st = game(['plain', 'plain']);
  eq('roleOf: the Value spell on the stack', run(st, ['roleOf', v([st.stack[0]])]), 'value');
  eq('roleOf: a player is no role spell', run(st, ['roleOf', ['players', 'me']]), '');
  passAll(st);
  eq(
    'roleSpells: the Value spell resolved once this turn',
    run(st, ['roleSpells', ['player', 'me'], 'value', 'resolved']),
    1
  );
  combat(st, 0);
  passAll(st);
  eq('roleSpells: one Combat spell resolved', run(st, ['roleSpells', ['player', 'me'], 'combat', 'resolved']), 1);
  passing(st, 0);
  eq(
    'roleSpells: counted per turn and per player',
    [
      run(st, ['roleSpells', ['player', 'me'], 'combat', 'resolved'], 0),
      run(st, ['roleSpells', ['player', 'me'], 'passing', 'put'], 0),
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
  eq('activateRole: counted', run(st, ['roleSpells', ['player', 'me'], 'combat', 'resolved']), 2);
  eq('activateRole: a player without that spell: 0', run(st, ['activateRole', ['player', 'me'], 'value']), 0);

  // ---- eventSource: only the cards the Value spell draws
  st = game(['drawer', 'plain']);
  passAll(st);
  put(st, 'watcher', 0, 0);
  const life0 = () => run(st, ['life', v(0)]);
  let l = life0();
  cast(st, 0, 'drawone');
  eq('eventSource: a draw by another spell: no trigger', life0(), l);
  passing(st, 0);
  passing(st, 1);
  eq('eventSource: the draw of the Value spell sets it off', life0(), l + 5);
  eq('eventSource: outside any resolution: nothing', run(st, ['count', ['eventSource']]), 0);

  // ---- asking changes nothing: a passive that shuffles does not move the random generator during Turn.why
  st = game(['plain', 'plain']);
  passAll(st);
  a = put(st, 'shuffler', 0, 0);
  combat(st, 0);
  passAll(st);
  const before = st.rng;
  Turn.why(st, 0, { t: 'attack', obj: a });
  eq('why: the random generator is unchanged', st.rng, before);
});
