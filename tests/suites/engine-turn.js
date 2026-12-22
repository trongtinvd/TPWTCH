// engine-turn.js - engine (Turn): the turn's frame in the avatar turn (owner 2026-12-18 / 2026-12-19: the old draw step, combat
// phase, End turn and Draw action are gone): opening hands, the first player, the Value spell first, action points from spells, the
// debug Draw action and rule draw, priority and passes, the stack-emptied window (non-turn player first), setStop, the turn order
// race, the state as JSON. The Value / Combat / Passing spells themselves: engine-avatar, engine-avatar-turn.
Tests.add('engine-turn', () => {
  const { eq, check } = Tests.ctx;
  const card = (id, frame, more) => {
    const c = NodeCatalog.setFrame(NodeCatalog.emptyCard(), frame);
    c.id = id;
    c.name = id;
    return Object.assign(c, more);
  };
  const ids = Array.from({ length: 12 }, (_, i) => 'c' + i);
  const pool = EngineLoader.load(
    Kit.pool(
      ids.map(id => {
        const c = card(id, 'spell');
        c.defaultSpell.effect = [['draw', ['player', 'me'], ['value', 1]]];
        return c;
      })
    )
  );
  eq('turn fixture: loads', pool.errors, []);
  const none = { opp: {}, own: {} };
  // a game with n cards in each deck (both players the test hero, no stops unless given), begun
  const game = (cfg, n) => {
    const st = Board.newState(pool.cards, Kit.cfg(Object.assign({ stops: [none, none] }, cfg)));
    for (const p of [0, 1]) for (const id of ids.slice(0, n == null ? 12 : n)) Board.addCard(st, id, p, 'deck');
    return Turn.begin(st);
  };
  const T = st => [st.turn.n, st.turn.player, st.turn.step];
  const act = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));
  const pass = st => act(st, st.turn.priority, 'pass');
  const role = (st, id) => (st.objs[id] || {}).role;

  // ---- begin: opening hands (dealt, not drawn), the first player, turn 1 starts with the turn player's Value spell
  let st = game();
  eq('begin: opening hands of 5 (cfg.hand), no draw step', [st.hand[0].length, st.hand[1].length], [5, 5]);
  eq('begin: opening hands move as deal, not draw', st.events.filter(e => e.as === 'deal').length, 10);
  eq('begin: player 1 starts without a race (cfg.first 0)', [st.turn.n, st.turn.player], [1, 0]);
  eq(
    'begin: the Value spell waits on the stack in the start step',
    [st.stack.map(x => role(st, x)), st.turn.step],
    [['value'], 'start']
  );
  eq('begin: no action point by rule', [Turn.ap(st, 0), Turn.ap(st, 1)], [0, 0]);
  check(
    'begin: the turnStart event for the turn player',
    st.events.some(e => e.type === 'turnStart' && e.player === 0)
  );
  eq('begin: the turn player holds priority over their Value spell', st.turn.priority, 0);
  pass(st);
  eq('priority: one pass, the other player holds priority', [st.turn.priority, st.stack.length], [1, 1]);
  pass(st);
  eq(
    'begin: two passes resolve the Value spell: 1 point (the test hero), the main phase',
    [T(st), Turn.ap(st, 0)],
    [[1, 0, 'main'], 1]
  );
  eq(
    'begin: the steps in order: start -> main (the only phase)',
    st.events.filter(e => e.type === 'step').map(e => e.step),
    ['start', 'main']
  );
  st = game({ hand: 3, first: 1 });
  eq('begin: cfg hand / first', [st.hand[0].length, st.hand[1].length, st.turn.player], [3, 3, 1]);
  const bare = Board.newState(pool.cards, { stops: [none, none] });
  Turn.begin(bare);
  eq(
    'begin: a game without avatars: no Value spell, straight to the main phase, no point (bare engine tests)',
    [T(bare), bare.stack.length, Turn.ap(bare, 0)],
    [[1, 0, 'main'], 0, 0]
  );

  // ---- old commands are gone
  st = Kit.toMain(game());
  eq(
    'commands: combat, endCombat and endTurn are no commands any more (the Combat / Passing spells)',
    ['combat', 'endCombat', 'endTurn'].map(t => act(st, 0, t)),
    ['command', 'command', 'command']
  );

  // ---- action points: given by spells, spent oldest first, unspent ones stay
  eq('ap: spendAP spends one (1 = done)', [Turn.spendAP(st, 0, 'test'), Turn.ap(st, 0)], [1, 0]);
  eq('ap: none left: 0, nothing changes', [Turn.spendAP(st, 0, 'test'), Turn.ap(st, 0)], [0, 0]);
  eq('ap: the spent point stays in the list with why and turn', st.ap[0][0].spent, { why: 'test', turn: 1 });
  Turn.gainAP(st, 0);
  Turn.gainAP(st, 0);
  Kit.endTurn(st, 0);
  Kit.endTurn(st, 1);
  eq('ap: unspent points stay across turns (2 kept + 1 from the Value spell)', Turn.ap(st, 0), 3);

  // ---- the Draw action: only the debug option (cfg.drawAction > 0), for 0 points
  st = Kit.toMain(game());
  eq('draw: off by default (refused)', act(st, 0, 'draw'), 'step');
  st = Kit.toMain(game({ drawAction: 2 }));
  eq(
    'draw: debug drawAction 2: draws 2, no point spent',
    [act(st, 0, 'draw'), st.hand[0].length, Turn.ap(st, 0)],
    [null, 7, 1]
  );
  eq('draw: not your turn = illegal', act(st, 1, 'draw'), 'turn');
  st = Kit.toMain(game({ drawAction: 2 }, 5));
  eq(
    'draw: an empty deck is still legal, and loses the game (owner 2026-12-22)',
    [act(st, 0, 'draw'), st.deck[0].length, st.result],
    [null, 0, { winner: 1, why: 'deck' }]
  );
  st = game({ drawPhase: 2 });
  eq(
    'draw: debug drawPhase: a rule draw before the Value spell, as a draw',
    [st.hand[0].length, st.stack.length],
    [7, 1]
  );
  check(
    'draw: ... logged as a draw of the step',
    st.events.some(e => e.type === 'move' && e.as === 'draw')
  );

  // ---- the stack-emptied window (owner 2026-12-05): the non-turn player's opp stop first, then the turn player's own stop
  const stops = (a, b) => ({ stops: [a, b] });
  st = game(stops(none, { opp: { stackEmpty: true }, own: {} }));
  pass(st);
  pass(st); // the Value spell resolves: the stack is empty
  eq(
    "window: the non-turn player's stack-emptied stop opens a window (still the start step), priority to them",
    [st.turn.window, st.turn.priority, st.turn.step],
    [{ kind: 'stackEmpty', stage: 'foe' }, 1, 'start']
  );
  eq(
    'window: the turn player waits while it is open (no Combat spell, no pass)',
    [act(st, 0, 'activate', { obj: 'player', i: 0 }), act(st, 0, 'pass')],
    ['open', 'priority']
  );
  eq(
    'window: the holder passes, the window closes, the main phase is open',
    [act(st, 1, 'pass'), st.turn.window, st.turn.priority],
    [null, null, 0]
  );
  eq('window: no window open, empty stack: pass is not legal', act(st, 0, 'pass'), 'priority');
  st = game(stops({ opp: {}, own: { stackEmpty: true } }, { opp: { stackEmpty: true }, own: {} }));
  pass(st);
  pass(st);
  act(st, 1, 'pass');
  eq(
    'window: then the turn player, when their own stop is on',
    [st.turn.window, st.turn.priority],
    [{ kind: 'stackEmpty', stage: 'turn' }, 0]
  );
  act(st, 0, 'pass');
  eq('window: closed after both', st.turn.window, null);
  st = game(stops({ opp: {}, own: { stackEmpty: true } }, none));
  pass(st);
  pass(st);
  eq('window: only the turn player wants it: it opens at the turn stage', st.turn.window, {
    kind: 'stackEmpty',
    stage: 'turn',
  });
  const cast0 = Kit.toMain(game(stops(none, { opp: { stackEmpty: true }, own: {} })));
  act(cast0, 0, 'cast', { card: cast0.hand[0][0] });
  pass(cast0);
  pass(cast0);
  eq('window: a cast that resolves empties the stack: the window again', cast0.turn.window, {
    kind: 'stackEmpty',
    stage: 'foe',
  });

  // ---- stops: kinds, defaults, setStop
  eq('stop kinds: the stack emptied and the Value / Combat / Passing spells', Turn.STOPS, [
    'stackEmpty',
    'value',
    'combat',
    'passing',
  ]);
  eq(
    'stop: defaults: stack emptied and the Passing spell as the non-turn player, nothing as the turn player',
    Turn.STOPS_DEFAULT,
    [
      { opp: { stackEmpty: true, passing: true }, own: {} },
      { opp: { stackEmpty: true, passing: true }, own: {} },
    ]
  );
  st = game({ stops: null });
  eq('stop: a game without stops gets the defaults', st.stops, Turn.STOPS_DEFAULT);
  eq(
    'setStop: a player sets their own stop any time',
    [act(st, 1, 'setStop', { role: 'opp', kind: 'combat', on: true }), st.stops[1].opp.combat],
    [null, true]
  );
  eq(
    'setStop: an unknown kind (an old step) or role = illegal',
    [
      act(st, 1, 'setStop', { role: 'opp', kind: 'end', on: true }),
      act(st, 1, 'setStop', { role: 'x', kind: 'value', on: true }),
    ],
    ['stop', 'stop']
  );

  // ---- priority on a non-empty stack: two passes in a row resolve the top (the resolver stubbed)
  st = Kit.toMain(game());
  const c = st.hand[0][0];
  Board.move({ state: st, controller: 0 }, c, 'stack');
  st.turn.priority = 1;
  const resolved = [];
  Turn.resolver = s => {
    resolved.push(s.stack[0]);
    Board.move({ state: s, controller: 0 }, s.stack[0], 'gy');
  };
  eq(
    'stack: the turn player’s Slow actions need an empty stack',
    act(st, 0, 'activate', { obj: 'player', i: 1 }),
    'priority'
  );
  eq(
    'stack: one pass gives priority to the other player',
    [act(st, 1, 'pass'), st.turn.priority, st.turn.passes, resolved],
    [null, 0, 1, []]
  );
  eq(
    'stack: the second pass in a row resolves the top',
    [act(st, 0, 'pass'), resolved, st.stack, st.turn.passes],
    [null, [c], [], 0]
  );
  eq('stack: after resolving, the turn player holds priority', st.turn.priority, 0);
  Turn.resolver = null;

  // ---- the turn order race (the avatars' race stats; cfg.race overrides; noRace = turns alternate)
  const race = (a, b) => ({ noRace: false, race: [a, b] });
  st = game(race({ distance: 10, speed: 3, acceleration: 2 }, { distance: 12, speed: 1, acceleration: 0 }));
  eq(
    'race: the farthest ahead takes the first turn; the other advances (D += S; S += A)',
    [st.turn.player, st.race[0]],
    [1, { distance: 13, speed: 5, acceleration: 2 }]
  );
  Kit.toMain(st);
  Kit.endTurn(st, 1);
  eq(
    'race: overtaking takes the next turn',
    [st.turn.player, st.race[1]],
    [0, { distance: 13, speed: 1, acceleration: 0 }]
  );
  eq(
    'race: projection of the next turns, current first, no change to the state',
    [Turn.order(st, 4).map(x => x.player), st.race[1].distance],
    [[0, 0, 1, 0], 13]
  );
  st = game(race({ distance: 10, speed: 3, acceleration: 0 }, { distance: 10, speed: 2, acceleration: 9 }));
  eq('race: tie on distance: greater speed', st.turn.player, 0);
  st = game(race({ distance: 5, speed: 2, acceleration: 1 }, { distance: 5, speed: 2, acceleration: 3 }));
  eq('race: then greater acceleration', st.turn.player, 1);
  const tie = { distance: 5, speed: 0, acceleration: 0 };
  const coin = seed => game(Object.assign({ seed }, race(Object.assign({}, tie), Object.assign({}, tie)))).turn.player;
  eq('race: a full tie at the start = a seeded coin toss (same seed, same result)', coin(7), coin(7));
  check(
    'race: the coin toss is logged',
    game(race(Object.assign({}, tie), Object.assign({}, tie))).events.some(e => e.type === 'coinToss')
  );
  st = Kit.toMain(game(race(Object.assign({}, tie), Object.assign({}, tie))));
  const first = st.turn.player;
  Kit.endTurn(st, first);
  eq('race: a later full tie: the player who did not have the last turn', st.turn.player, 1 - first);
  st = game(race({ distance: 10, speed: 3, acceleration: 2 }, { distance: 12, speed: 1, acceleration: 0 }));
  st.players[0].statuses.push({ kind: 'race', stat: 'distance', amount: 5, seq: ++st.seq });
  eq('race: race statuses fold on top (adds)', Turn.raceOf(st, 0), { distance: 18, speed: 5, acceleration: 2 });
  st.players[0].statuses.push({ kind: 'race', stat: 'speed', set: 0, seq: ++st.seq });
  eq('race: a set status replaces', Turn.raceOf(st, 0).speed, 0);
  eq('race: none (noRace) = null', Turn.raceOf(game(), 0), null);
  const own = game({ noRace: false });
  eq(
    'race: without cfg.race the avatars’ race stats (the test hero: speed 1; equal = a coin toss, the other one advanced 1)',
    [own.race.map(r => r.speed), own.race[0].distance + own.race[1].distance, own.race[1 - own.turn.player].distance],
    [[1, 1], 1, 1]
  );

  // ---- the state stays JSON (replay with answers clones it)
  st = game(race({ distance: 10, speed: 3, acceleration: 2 }, { distance: 12, speed: 1, acceleration: 0 }));
  eq('state: JSON-clonable', JSON.parse(JSON.stringify(st.turn)), st.turn);
});
