// engine-avatar.js - the avatar update (owner 2026-12-18, Docs/RULES.md "Avatars" [avatar update]), part 1: the character frame,
// role spells (Value / Combat / Passing: no HP, Value and Combat once per turn), the avatar's spells on its player (cfg.avatars),
// player activates, the onRoleSpell event, the engine rules canActivate / attackSpeed / canStrikeBack, the endTurn node (only in a
// Passing spell) and the until values passingPut / passingResolved. The new turn itself is part 2.
Tests.add('engine-avatar', () => {
  const { eq, check } = Tests.ctx;
  const C = NodeCatalog;
  const card = (id, frame, more) => Object.assign(C.setFrame(C.emptyCard(), frame), { id, name: id }, more);
  const me = ['player', 'me'],
    foe = ['player', 'foe'],
    num = x => ['value', x],
    v = x => ['$v', x];
  const role = (kind, r, effect, more) =>
    Object.assign(C.newSpell(kind, 'character'), { name: r, role: r, effect, hp: 0 }, more);
  const hero = (id, extra) =>
    card(id, 'character', {
      life: 17,
      race: { distance: 0, speed: 2, acceleration: 1 },
      trigger: [role('trigger', 'value', [['gainAP', me, num(1)]], { when: ['onTurnStart', me], may: false })],
      activate: [
        role('activate', 'combat', [['gainLife', me, num(1)]]),
        role('activate', 'passing', [['endTurn', me]]),
      ].concat((extra && extra.activate) || []),
      passive: (extra && extra.passive) || [],
    });
  const errs = c =>
    C.validateCard(c)
      .filter(e => e.level === 'error')
      .map(e => e.msg);

  // ---- the character frame (validator)
  eq('frame: a character with one spell of each role is valid', errs(hero('h1')), []);
  const noPass = hero('h2');
  noPass.activate = noPass.activate.slice(0, 1);
  check(
    'frame: a character needs a Passing spell (an unfilled slot of a draft)',
    C.validateCard(noPass).some(e => e.level === 'empty' && /passing/i.test(e.msg)) && C.notReady(noPass).length > 0
  );
  const twoCombat = hero('h3');
  twoCombat.activate.push(role('activate', 'combat', [['gainLife', me, num(1)]]));
  check(
    'frame: only one spell of each role',
    errs(twoCombat).some(m => /combat/i.test(m))
  );
  const badLife = hero('h4', {});
  badLife.life = -1;
  check(
    'frame: life is a whole number >= 0',
    errs(badLife).some(m => /life/i.test(m))
  );
  const badRace = hero('h5');
  badRace.race = { distance: 0 };
  check(
    'frame: race has distance, speed, acceleration',
    errs(badRace).some(m => /race/i.test(m))
  );
  const wrongKind = hero('h6');
  wrongKind.trigger[0].role = 'combat';
  wrongKind.activate[0].role = 'value';
  check(
    'frame: the Value spell is a trigger, Combat and Passing are activates',
    errs(wrongKind).some(m => /value/i.test(m))
  );
  const onCard = card('c1', 'spell');
  onCard.activate.push(role('activate', 'combat', [['gainLife', me, num(1)]]));
  check(
    'frame: a role only on a character',
    errs(onCard).some(m => /role/i.test(m))
  );
  const ender = card('c2', 'spell');
  ender.defaultSpell.effect = [['endTurn', me]];
  check(
    'frame: endTurn only in a Passing spell',
    errs(ender).some(m => /endTurn/.test(m))
  );
  const json = JSON.parse(C.cardJson(hero('h7')));
  eq(
    'frame: the export keeps life, race and roles',
    [json.life, json.race.speed, json.activate[1].role],
    [17, 2, 'passing']
  );

  // ---- a game with avatars: the spells are the player's, life from the avatar
  const filler = card('filler', 'spell', { spellHp: 0 });
  Object.assign(filler.defaultSpell, { speed: 'Slow', effect: [['gainLife', me, num(0)]] });
  const zap = card('zap', 'spell', { spellHp: 0 });
  Object.assign(zap.defaultSpell, { speed: 'Quick', effect: [['hitStack', ['stackObjects', 'any'], num(5)]] });
  const watcher = card('watcher', 'summonEnchantment', { summonHp: 3 });
  const watch = (when, n) =>
    Object.assign(C.newSpell('trigger', 'summonEnchantment'), {
      when: ['onRoleSpell', foe, 'combat', when],
      may: false,
      effect: [['gainLife', me, num(n)]],
    });
  watcher.trigger = [watch('put', 1), watch('resolved', 10)];
  const locker = card('locker', 'summonEnchantment', { summonHp: 3 });
  locker.passive = [
    Object.assign(C.newSpell('passive', 'summonEnchantment'), {
      effect: [['passiveMap', ['players', 'foe'], 'canActivate', num(0)]],
    }),
  ];
  const timer = card('timer', 'spell', { spellHp: 0 });
  Object.assign(timer.defaultSpell, {
    speed: 'Quick',
    effect: [
      ['addMap', ['players', 'me'], 'canActivate', ['value', 1], 'passingPut'],
      ['addMap', ['players', 'me'], 'canActivate', ['value', 1], 'passingResolved'],
    ],
  });
  const pool = EngineLoader.load([hero('hero'), filler, zap, watcher, locker, timer]);
  eq('game fixture: loads', pool.errors, []);
  const none = { opp: {}, own: {} };
  const game = cfg => {
    const st = Board.newState(pool.cards, Object.assign({ stops: [none, none], avatars: ['hero', 'hero'] }, cfg));
    for (const p of [0, 1]) for (let i = 0; i < 10; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    return st;
  };
  const go = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));
  const passAll = st => {
    for (let i = 0; i < 20 && st.stack.length && !st.choice; i++) go(st, st.turn.priority, 'pass');
  };
  const run = (st, n, p) => Engine.run(n, { state: st, controller: p || 0 });
  const life = (st, p) => run(st, ['life', v(p)]);
  const acts = (st, p) => Stats.spellsOf(st, st.players[p], 'activate').map(x => x.sp.role);
  const put = (st, id, p, zone) => {
    const s = Board.summon(Engine.ctx({ state: st, controller: p }), id, p, p, zone, 'main');
    Turn.flow(st);
    return s;
  };

  let st = game({ life: null });
  eq(
    'avatar: its activate spells are the player’s',
    [acts(st, 0), acts(st, 1)],
    [
      ['combat', 'passing'],
      ['combat', 'passing'],
    ]
  );
  eq('avatar: life from the avatar when the game gives none', [life(st, 0), life(st, 1)], [17, 17]);
  eq('avatar: a life the game gives wins', life(game({ life: 12 }), 0), 12);
  const raced = game();
  eq('avatar: the race from the avatars (the turn player has not moved)', Turn.raceOf(raced, raced.turn.player), {
    distance: 0,
    speed: 2,
    acceleration: 1,
  });
  eq('avatar: no race when the game turns it off', Turn.raceOf(game({ noRace: true }), 0), null);

  // ---- player activates (obj "player": the sender's own player)
  st = game();
  passAll(st);
  const p = st.turn.player;
  eq('activate: the Combat spell of your player', go(st, p, 'activate', { obj: 'player', i: 0 }), null);
  const ab = st.stack[0];
  eq('activate: its source is the player, it is a role spell', [st.objs[ab].source, st.objs[ab].role], [p, 'combat']);
  eq('activate: a role spell has no HP', Stack.noHp(st.objs[ab]), true);
  Board.addCard(st, 'zap', 1 - p, 'hand');
  const zapId = st.hand[1 - p][st.hand[1 - p].length - 1];
  eq('activate: the foe answers with damage to the stack', go(st, 1 - p, 'cast', { card: zapId }), null);
  while (st.choice) go(st, st.choice.player, 'answer', { ids: st.choice.options.slice(0, st.choice.n || 1) });
  const before = life(st, p);
  passAll(st);
  eq('activate: damage did not counter it (it resolved)', life(st, p), before + 1);
  eq('activate: the Combat spell is once per turn', go(st, p, 'activate', { obj: 'player', i: 0 }), 'once');
  eq(
    'activate: a spell the player does not have is refused',
    go(st, p, 'activate', { obj: 'player', i: 5 }),
    'ability'
  );

  // ---- onRoleSpell: put / resolved
  st = game();
  passAll(st);
  const q = st.turn.player;
  put(st, 'watcher', 1 - q, Board.zoneKey(1 - q, 'back', 0));
  const l0 = life(st, 1 - q);
  go(st, q, 'activate', { obj: 'player', i: 0 });
  passAll(st);
  eq('event: onRoleSpell put and resolved both fire', life(st, 1 - q) - l0, 11);

  // ---- canActivate: a map to 0 stops activates (not casts)
  st = game();
  passAll(st);
  const r = st.turn.player;
  put(st, 'locker', 1 - r, Board.zoneKey(1 - r, 'back', 0));
  eq(
    'canActivate: mapped to 0, the Combat spell is refused',
    go(st, r, 'activate', { obj: 'player', i: 0 }),
    'ability'
  );

  // ---- engine rules with their defaults
  const call = (st, name, args) => Engine.call({ state: st, controller: 0 }, name, args);
  eq(
    'rules: attackSpeed none, canStrikeBack 1, canActivate 1 by default',
    [call(st, 'attackSpeed', [0]), call(st, 'canStrikeBack', ['x', 'y']), call(st, 'canActivate', ['x'])],
    ['none', 1, 1]
  );

  // ---- the until values
  st = game();
  const ok = Engine.run(['addMap', ['players', 'me'], 'canActivate', ['value', 1], 'passingPut'], {
    state: st,
    controller: 0,
  });
  eq(
    'until: passingPut and passingResolved are accepted',
    [ok, Engine.run(timer.defaultSpell.effect[1], { state: st, controller: 0 })],
    [1, 1]
  );
});
