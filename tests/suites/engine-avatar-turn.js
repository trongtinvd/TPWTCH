// engine-avatar-turn.js - the avatar update, part 2 (owner 2026-12-18, RULES "Turn and action points", "Combat" [avatar update]):
// a game whose two players have avatars plays the new turn. Turn start -> the Value spell is the first spell put on the stack ->
// main phase (the only phase) -> the Passing spell resolves -> the turn ends at once (triggers it set off are dropped). No point per
// turn by rule, no draw step, no combat phase, no End turn / Draw (debug options only); attacks at the speed attackSpeed gives;
// strike back on by default (canStrikeBack); until values passingPut / turnEnd; counters with an until.
Tests.add('engine-avatar-turn', () => {
  const { eq, check } = Tests.ctx;
  const C = NodeCatalog;
  const card = (id, frame, more) => Object.assign(C.setFrame(C.emptyCard(), frame), { id, name: id }, more);
  const me = ['player', 'me'],
    num = x => ['value', x],
    v = x => ['$v', x],
    mine = ['summons', 'me', 'main'];
  const role = (kind, r, effect, more) =>
    Object.assign(C.newSpell(kind, 'character'), { name: r, role: r, effect, hp: 0 }, more);
  const passive = effect => Object.assign(C.newSpell('passive', 'character'), { effect });
  const hero = (id, speed, extra) =>
    card(id, 'character', {
      life: 20,
      race: { distance: 0, speed: 1, acceleration: 0 },
      trigger: [role('trigger', 'value', [['gainAP', me, num(1)]], { when: ['onTurnStart', me], may: false })],
      activate: [
        role('activate', 'combat', [['addCounter', mine, ['string', 'attack'], num(1), 'turnEnd']], {
          cost: [['spendAP', me, num(1)]],
        }),
        role('activate', 'passing', [
          ['draw', me, num(1)],
          ['endTurn', me],
        ]),
      ],
      passive: speed
        ? [passive([['passiveMap', ['players', 'me'], 'attackSpeed', ['string', speed]]])].concat(extra || [])
        : [],
    });
  const filler = card('filler', 'spell', { spellHp: 0 });
  Object.assign(filler.defaultSpell, { speed: 'Slow', effect: [['gainLife', me, num(0)]] });
  const unit = (id, power, hp, more) =>
    card(id, 'summonUnit', Object.assign({ summonPower: power, summonHp: hp }, more));
  const trig = (when, effect) => Object.assign(C.newSpell('trigger', 'summonUnit'), { when, effect, may: false });
  const drawWatch = unit('drawwatch', 1, 5, { trigger: [trig(['onDraw', me], [['gainLife', me, num(5)]])] });
  // a trigger on its player's Value spell being put on the stack (turn start itself is only for the Value spell)
  const oldStart = unit('oldstart', 1, 5, {
    trigger: [trig(['onRoleSpell', me, 'value', 'put'], [['gainLife', me, num(2)]])],
  });
  const timer = card('timer', 'spell', { spellHp: 0 });
  Object.assign(timer.defaultSpell, {
    speed: 'Quick',
    effect: [
      ['addMap', ['players', 'me'], 'canActivate', num(1), 'passingPut'],
      ['addMap', ['players', 'me'], 'canStrikeBack', num(1), 'turnEnd'],
    ],
  });
  const nostrike = card('nostrike', 'spell', { spellHp: 0 });
  Object.assign(nostrike.defaultSpell, {
    speed: 'Quick',
    effect: [['addMap', ['summons', 'foe', 'main'], 'canStrikeBack', num(0), 'never']],
  });
  const quick = card('quick', 'spell', { spellHp: 0 });
  Object.assign(quick.defaultSpell, { speed: 'Quick', effect: [['gainLife', me, num(0)]] });
  const pool = EngineLoader.load([
    hero('slowpoke', 'slow'),
    hero('fastone', 'fast'),
    hero('pacifist', null),
    filler,
    unit('u3', 3, 4),
    unit('u2', 2, 9),
    drawWatch,
    oldStart,
    timer,
    nostrike,
    quick,
  ]);
  eq('turn fixture: loads', pool.errors, []);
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
  const life = (st, p) => run(st, ['life', v(p)]);
  const put = (st, id, p, col) => {
    const s = Board.summon(Engine.ctx({ state: st, controller: p }), id, p, p, Board.zoneKey(p, 'front', col), 'main');
    Turn.flow(st);
    passAll(st);
    return s;
  };
  const counters = (st, id) => run(st, ['counters', v([id]), ['string', 'attack']]);
  const roleOf = (st, id) => st.objs[id] && st.objs[id].role;

  // ---- turn start: the Value spell first, no point by rule, no draw step
  let st = game(['slowpoke', 'slowpoke']);
  eq('start: turn 1, player 1, the start step', [st.turn.n, st.turn.player, st.turn.step], [1, 0, 'start']);
  eq('start: the Value spell is on the stack, alone', [st.stack.length, roleOf(st, st.stack[0])], [1, 'value']);
  eq('start: no action point by rule, no card drawn', [Turn.ap(st, 0), st.hand[0].length], [0, 5]);
  eq('start: the turn player keeps priority (a trigger)', st.turn.priority, 0);
  check('start: a Slow card waits (the Value spell first)', go(st, 0, 'cast', { card: st.hand[0][0] }) !== null);
  passAll(st);
  eq('start: the Value spell resolved: 1 point, main phase', [Turn.ap(st, 0), st.turn.step], [1, 'main']);
  eq(
    'start: the old commands are gone (no combat, endCombat, endTurn; draw only with the debug Draw action)',
    ['combat', 'endCombat', 'endTurn', 'draw'].map(t => go(st, 0, t)),
    ['command', 'command', 'command', 'step']
  );

  // ---- the Value spell goes on the stack first, a trigger on it being put goes above it (before anyone gets priority)
  st = game(['slowpoke', 'slowpoke']);
  passAll(st);
  put(st, 'oldstart', 1, 0);
  go(st, 0, 'activate', { obj: 'player', i: 1 }); // Passing
  for (let i = 0; i < 10 && st.turn.n === 1; i++) go(st, st.turn.priority, 'pass');
  eq('order: turn 2 is player 2’s', [st.turn.n, st.turn.player], [2, 1]);
  eq(
    'order: the Value spell is the first on the stack (bottom), the other trigger above it',
    [st.stack.length, roleOf(st, st.stack[st.stack.length - 1])],
    [2, 'value']
  );

  // ---- the Passing spell: passingPut ends when it is put on the stack, the turn ends when it resolves, triggers it sets off are
  // dropped, turnEnd statuses end
  st = game(['slowpoke', 'slowpoke']);
  passAll(st);
  put(st, 'drawwatch', 0, 0);
  const t1 = Board.addCard(st, 'timer', 0, 'hand');
  go(st, 0, 'cast', { card: t1 });
  passAll(st);
  const maps = () => st.players[0].statuses.filter(s => s.kind === 'map' && s.name !== 'spellsOf').map(s => s.until);
  check('passing: both maps are on', maps().includes('passingPut') && maps().includes('turnEnd'));
  eq(
    'passing: the Passing spell is a Slow activate of the player',
    go(st, 0, 'activate', { obj: 'player', i: 1 }),
    null
  );
  eq('passing: put on the stack, the passingPut map ended', maps().includes('passingPut'), false);
  eq('passing: the foe gets priority (they may answer it)', st.turn.priority, 1);
  const q = Board.addCard(st, 'quick', 1, 'hand');
  eq('passing: the foe answers with a Quick card', go(st, 1, 'cast', { card: q }), null);
  const l0 = life(st, 0),
    h0 = st.hand[0].length;
  passAll(st);
  eq(
    'passing: it resolved (drew 1) and the turn ended',
    [st.hand[0].length, st.turn.n, st.turn.player],
    [h0 + 1, 2, 1]
  );
  eq('passing: the draw trigger it set off was dropped (too late)', life(st, 0), l0);
  check(
    'passing: ... and logged',
    st.events.some(e => e.type === 'triggerFailed' && e.why === 'tooLate')
  );
  eq('passing: the turnEnd map ended with the turn', maps(), []);

  // ---- attacks: no speed = no attack; slow = own main phase, empty stack; counters from the Combat spell
  st = game(['pacifist', 'pacifist']);
  passAll(st);
  let a = put(st, 'u3', 0, 0);
  go(st, 0, 'activate', { obj: 'player', i: 0 });
  passAll(st);
  eq('attack: a counter from the Combat spell', counters(st, a), 1);
  eq('attack: no Combat rules, no attack', go(st, 0, 'attack', { obj: a }), 'cannot');
  st = game(['slowpoke', 'slowpoke']);
  passAll(st);
  a = put(st, 'u3', 0, 0);
  eq('attack: no counter, no attack', go(st, 0, 'attack', { obj: a }), 'counter');
  go(st, 0, 'activate', { obj: 'player', i: 0 });
  passAll(st);
  eq('attack: the Combat spell cost a point', Turn.ap(st, 0), 0);
  eq('attack: slow: legal in your main phase with an empty stack', go(st, 0, 'attack', { obj: a }), null);
  passAll(st);
  eq('attack: it hit the foe', life(st, 1), 17);
  eq('attack: the counter is spent', counters(st, a), 0);
  go(st, 0, 'activate', { obj: 'player', i: 1 });
  passAll(st);
  eq(
    'attack: player 2’s Combat spell this turn (their own once per turn)',
    go(st, 1, 'activate', { obj: 'player', i: 0 }),
    null
  );
  // fast: on the foe's turn too, whenever you hold priority
  st = game(['fastone', 'fastone']);
  passAll(st);
  a = put(st, 'u3', 0, 0);
  go(st, 0, 'activate', { obj: 'player', i: 0 });
  passAll(st);
  const q2 = Board.addCard(st, 'quick', 0, 'hand');
  go(st, 0, 'cast', { card: q2 });
  eq(
    'attack: slow speed would wait, fast attacks over a spell when you hold priority',
    [go(st, 1, 'pass'), go(st, 0, 'attack', { obj: a })],
    [null, null]
  );
  // the counters given "until the Passing spell resolves" end with the turn
  st = game(['slowpoke', 'slowpoke']);
  passAll(st);
  a = put(st, 'u3', 0, 0);
  go(st, 0, 'activate', { obj: 'player', i: 0 });
  passAll(st);
  go(st, 0, 'activate', { obj: 'player', i: 1 });
  passAll(st);
  eq('counters: an until counter ended with the turn', counters(st, a), 0);

  // ---- strike back: on by default, canStrikeBack 0 stops it, debug noStrikeBack turns it off
  const strike = (cfg, mapIt) => {
    const s = game(['slowpoke', 'slowpoke'], cfg);
    passAll(s);
    const x = put(s, 'u3', 0, 0),
      y = put(s, 'u2', 1, 0);
    if (mapIt) {
      const n = Board.addCard(s, 'nostrike', 0, 'hand');
      go(s, 0, 'cast', { card: n });
      passAll(s);
    }
    go(s, 0, 'activate', { obj: 'player', i: 0 });
    passAll(s);
    go(s, 0, 'attack', { obj: x });
    passAll(s);
    return s.objs[x].statuses.filter(z => z.kind === 'damage').reduce((t, z) => t + z.amount, 0);
  };
  eq('strike back: on by default (2 power back)', strike({}), 2);
  eq('strike back: canStrikeBack 0 stops it', strike({}, true), 0);
  eq('strike back: debug noStrikeBack', strike({ noStrikeBack: true }), 0);

  // ---- debug options: a rule draw at turn start, a Draw action for 0 points
  st = game(['slowpoke', 'slowpoke'], { drawPhase: 1, drawAction: 2 });
  eq('debug: drew 1 by rule before the Value spell', st.hand[0].length, 6);
  passAll(st);
  eq(
    'debug: the Draw action draws 2 for 0 points',
    [go(st, 0, 'draw'), st.hand[0].length, Turn.ap(st, 0)],
    [null, 8, 1]
  );

  // ---- endTurn outside a Passing spell does nothing
  st = game(['slowpoke', 'slowpoke']);
  passAll(st);
  eq('endTurn: run by hand (no Passing spell resolving) = 0', run(st, ['endTurn', me]), 0);
});
// the real test avatars (cards/92_prisoner.json, 93_village_maiden.json; owner 2026-12-18, RULES "Avatars")
Tests.add('engine-avatar-chars', () => {
  const { eq, check } = Tests.ctx;
  const pool = EngineLoader.load(EngineCards.all()).cards;
  check('chars: both load with the pool', !!pool['92_prisoner'] && !!pool['93_village_maiden']);
  const none = { opp: {}, own: {} };
  const game = avatars => {
    const st = Board.newState(pool, { stops: [none, none], avatars, first: 0, noRace: true, askForced: false });
    for (const p of [0, 1]) for (let i = 0; i < 12; i++) Board.addCard(st, i < 6 ? '2_heal' : '3_zap', p, 'deck');
    Turn.begin(st);
    return st;
  };
  const go = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));
  // every question answered with its first options; passes until the stack is empty (or the turn changes when asked)
  const settle = (st, turn) => {
    for (let i = 0; i < 80; i++) {
      if (st.choice) go(st, st.choice.player, 'answer', { ids: st.choice.options.slice(0, st.choice.n || 1) });
      else if (st.stack.length && (turn == null || st.turn.n === turn)) go(st, st.turn.priority, 'pass');
      else break;
    }
  };
  const run = (st, n, p) => Engine.run(n, { state: st, controller: p || 0 });
  const counters = (st, id) => run(st, ['counters', ['$v', [id]], ['string', 'attack']]);
  const put = (st, id, p, col) => {
    const s = Board.summon(Engine.ctx({ state: st, controller: p }), id, p, p, Board.zoneKey(p, 'front', col), 'main');
    Turn.flow(st);
    settle(st);
    return s;
  };
  // Prisoner (player 1) vs Village Maiden (player 2)
  const st = game(['92_prisoner', '93_village_maiden']);
  // the inspector's map blocks (owner 2026-12-19): the foe's canActivate from Prisoner's Combat rules, with its written text
  const mb = EngineClient.mapLines(EngineView.see(st, 1), EngineView.see(st, 1).players[1].maps).find(
    m => m.name === 'Activate spells usable'
  );
  eq(
    'Prisoner: map block: source, how long, written description',
    mb && [mb.source, mb.tag, /^Summoned units you control/.test(mb.desc || ''), !!mb.text],
    ['Prisoner · Combat rules', 'passive', true, true]
  );
  const h0 = st.hand[0].length;
  settle(st);
  eq('Prisoner: Value spell: drew 1, gained 1 AP', [st.hand[0].length - h0, Turn.ap(st, 0)], [1, 1]);
  const a = put(st, '4_archer', 0, 0),
    b = put(st, '9_shield_army', 1, 0);
  eq('Prisoner: Combat spell (1 AP)', go(st, 0, 'activate', { obj: 'player', i: 0 }), null);
  settle(st);
  eq('Prisoner: a counter on each summoned unit, the point spent', [counters(st, a), Turn.ap(st, 0)], [1, 0]);
  eq('Prisoner: attacks at Slow speed', go(st, 0, 'attack', { obj: a }), null);
  // the lock: Maiden cannot activate while Prisoner's attack is on the stack
  eq(
    'Prisoner: the foe cannot activate while the attack is on the stack',
    go(st, 1, 'activate', { obj: 'player', i: 1 }),
    'ability'
  );
  const hit = st.objs[a].statuses.filter(s => s.kind === 'damage').length;
  settle(st);
  eq(
    'Prisoner: the foe’s summon did not strike back',
    st.objs[a].statuses.filter(s => s.kind === 'damage').length,
    hit
  );
  check(
    'Prisoner: (the attack hit the foe’s Shield Army)',
    st.objs[b].statuses.some(s => s.kind === 'damage')
  );
  const deck0 = st.deck[0].length;
  eq('Prisoner: Passing spell', go(st, 0, 'activate', { obj: 'player', i: 1 }), null);
  // the arrange question (owner 2026-12-19): the top 2 and the deck; cards above the deck go on top, below it to the bottom
  for (let i = 0; i < 20 && !st.choice && st.stack.length; i++) go(st, st.turn.priority, 'pass');
  const top2 = st.deck[0].slice(0, 2),
    third = st.deck[0][2];
  eq(
    'Prisoner: Passing: asks to arrange the top 2 and the deck, top or bottom',
    st.choice && [st.choice.player, st.choice.about.kind, st.choice.about.bottom, st.choice.options, st.choice.n],
    [0, 'arrange', true, top2.concat(['deck']), 3]
  );
  check('Prisoner: Passing: no yes / no question any more', !st.choice.options.includes('yes'));
  go(st, 0, 'answer', { ids: [top2[1], 'deck', top2[0]] });
  eq(
    'Prisoner: Passing: the second card on top, the first one at the very bottom',
    [st.deck[0][0], st.deck[0][1], st.deck[0][st.deck[0].length - 1]],
    [top2[1], third, top2[0]]
  );
  check(
    'Prisoner: Passing: the log says it in words',
    EngineNarrate.events(st, 0, 0).some(l => /on top of your deck and .* at the bottom of your deck/.test(l))
  );
  settle(st, 1);
  eq('Prisoner: the turn ended, Maiden’s turn', [st.turn.n, st.turn.player], [2, 1]);
  eq(
    'Prisoner: the deck kept its cards (top / bottom), the counters ended',
    [st.deck[0].length, counters(st, a)],
    [deck0, 0]
  );
  // Village Maiden
  settle(st);
  eq('Maiden: Value spell: 2 AP, no draw', Turn.ap(st, 1), 2);
  go(st, 1, 'activate', { obj: 'player', i: 0 });
  settle(st);
  eq('Maiden: counters', counters(st, b), 1);
  const h1 = st.hand[1].length;
  go(st, 1, 'activate', { obj: 'player', i: 1 });
  settle(st, 2);
  eq('Maiden: Passing spell drew 2 and ended the turn', [st.hand[1].length - h1, st.turn.n], [2, 3]);
  eq('Maiden: her counters stay', counters(st, b), 1);
  // Shielded Action: a role spell on the stack cannot be targeted
  settle(st);
  go(st, 0, 'activate', { obj: 'player', i: 1 });
  const role = st.stack[0];
  eq(
    'Shielded Action: the Passing spell is not a legal target',
    Engine.call({ state: st, controller: 1 }, 'canBeTargeted', [role, null, null, 1]),
    0
  );
});
Tests.add('engine-avatar-decks', () => {
  const { eq, check } = Tests.ctx;
  eq(
    'decks: the avatars of the pool',
    EngineDecks.avatars().map(a => a.id),
    ['92_prisoner', '93_village_maiden']
  );
  check('decks: a character is never a deck card', !EngineDecks.defs().some(d => d.id === '92_prisoner'));
  // enough cards to draw from: an empty deck loses
  const deck = av =>
    Object.assign(
      {
        cards: ['2_heal', '3_zap'].concat(
          EngineDecks.defs()
            .filter(d => d.type === 'spell' && !['2_heal', '3_zap'].includes(d.id))
            .map(d => d.id)
            .slice(0, 30)
        ),
        extra: [],
      },
      av ? { avatar: av } : {}
    );
  const h = EngineMatch.create({ mode: 'self', seed: 3, decks: [deck('92_prisoner'), deck('93_village_maiden')] });
  eq(
    'decks: a game from two decks gets their avatars (their Value spells start the turn)',
    [h.rep.cfg.avatars, h.state.objs[h.state.stack[0]].role],
    [['92_prisoner', '93_village_maiden'], 'value']
  );
  const old = EngineMatch.create({ mode: 'self', seed: 3, decks: [deck(), deck('93_village_maiden')] });
  eq('decks: a deck without an avatar plays Prisoner (owner 2026-12-18)', old.rep.cfg.avatars, [
    '92_prisoner',
    '93_village_maiden',
  ]);
  eq(
    'decks: avatarOf: a deck’s own, else Prisoner',
    [
      EngineDecks.avatarOf(deck('93_village_maiden')),
      EngineDecks.avatarOf(deck()),
      EngineDecks.avatarOf({ avatar: '2_heal' }),
    ],
    ['93_village_maiden', '92_prisoner', '92_prisoner']
  );
  // the random bot can play an avatar game: its Passing spell ends its turns (Fuzz.candidates offers the player's spells)
  const bots = EngineMatch.create({ mode: 'botbot', seed: 5, decks: [deck(), deck()] }),
    run = EngineMatch.runBots(bots, Fuzz.rng(9), 400);
  check('decks: two random bots play an avatar game past turn 4', !run.stuck && bots.state.turn.n >= 4);
  eq(
    'decks: the seat view lists the player’s Combat / Passing spells',
    bots.view(0).players[0].abilities.map(a => a.role),
    ['combat', 'passing']
  );
  const g = EngineMatch.create({ mode: 'self', seed: 3, decks: [deck(), deck()] });
  for (let i = 0; i < 10 && (g.state.stack.length || g.waitingFor() !== g.state.turn.player); i++)
    g.send(g.waitingFor(), { t: 'pass' });
  eq(
    'decks: the turn player’s legal commands include their Combat and Passing spells',
    EngineView.actions(g.state, g.state.turn.player)
      .filter(c => c.obj === 'player')
      .map(c => c.i),
    [0, 1]
  );
});
