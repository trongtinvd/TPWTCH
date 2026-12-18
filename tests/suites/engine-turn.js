// engine-turn.js - engine, stage 10a (Turn): turn steps, action points, priority and passes, stops (windows), the turn
// order race (Docs/RULES.md "Turn and action points", owner rulings 2026-12-05).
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
    ids.map(id => {
      const c = card(id, 'spell');
      c.defaultSpell.effect = [['draw', ['player', 'me'], ['value', 1]]];
      return c;
    })
  );
  eq('turn fixture: loads', pool.errors, []);
  // a game with n cards in each deck (no stops unless given), begun
  const game = (cfg, n) => {
    const st = Board.newState(
      pool.cards,
      Object.assign(
        {
          stops: [
            { opp: {}, own: {} },
            { opp: {}, own: {} },
          ],
        },
        cfg
      )
    );
    for (const p of [0, 1]) for (const id of ids.slice(0, n == null ? 12 : n)) Board.addCard(st, id, p, 'deck');
    return Turn.begin(st);
  };
  const T = st => [st.turn.n, st.turn.player, st.turn.step];
  const act = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));
  const types = (st, from) => st.events.slice(from || 0).map(e => e.type);

  // ---- begin: opening hands (not drawn), first player, turn 1 runs to its main phase
  let st = game();
  eq('begin: opening hands of 5 (cfg.hand), turn 1 drew 1 more', [st.hand[0].length, st.hand[1].length], [6, 5]);
  eq('begin: opening hands move as deal, not draw', st.events.filter(e => e.as === 'deal').length, 10);
  eq('begin: player 0 starts without a race; nothing open = the main phase', T(st), [1, 0, 'main']);
  eq(
    'begin: steps in order start -> draw -> main',
    st.events.filter(e => e.type === 'step').map(e => e.step),
    ['start', 'draw', 'main']
  );
  eq('begin: one action point at the start of your own turn', [Turn.ap(st, 0), Turn.ap(st, 1)], [1, 0]);
  eq('begin: the turn player holds priority in the main phase', st.turn.priority, 0);
  check(
    'begin: turnStart event for the turn player',
    st.events.some(e => e.type === 'turnStart' && e.player === 0)
  );
  st = game({ hand: 3, drawPhase: 2, first: 1 });
  eq('begin: cfg hand / drawPhase / first', [st.hand[0].length, st.hand[1].length, st.turn.player], [3, 5, 1]);

  // ---- the Draw action
  st = game();
  eq(
    'draw: costs 1 action point, draws cfg.drawAction (2)',
    [act(st, 0, 'draw'), st.hand[0].length, Turn.ap(st, 0)],
    [null, 8, 0]
  );
  eq('draw: no action point = illegal, nothing changes', [act(st, 0, 'draw'), st.hand[0].length], ['ap', 8]);
  eq('draw: not your turn = illegal', act(st, 1, 'draw'), 'turn');
  const spent = st.ap[0][0];
  eq(
    'draw: the spent point stays in the list with why and turn',
    [spent.turn, spent.spent],
    [1, { why: 'draw', turn: 1 }]
  );
  st = game({}, 6);
  eq(
    'draw: an empty deck is still legal (draws what is left, no loss)',
    [act(st, 0, 'draw'), st.deck[0].length, st.result],
    [null, 0, null]
  );
  st.ap[0].push({ id: 'x', turn: 1, spent: null });
  eq('draw: again with nothing left = legal, draws 0', [act(st, 0, 'draw'), st.hand[0].length], [null, 6]);

  // ---- combat
  st = game();
  st.ap[0].push({ id: 'x', turn: 1, spent: null });
  eq(
    'combat: costs 1 point, step = combat',
    [act(st, 0, 'combat'), st.turn.step, Turn.ap(st, 0), st.turn.combats],
    [null, 'combat', 1, 1]
  );
  check(
    'combat: combatStart event',
    st.events.some(e => e.type === 'combatStart' && e.player === 0)
  );
  eq('combat: Draw action illegal in combat', act(st, 0, 'draw'), 'step');
  eq('combat: entering again from combat is illegal', act(st, 0, 'combat'), 'step');
  eq('combat: endCombat -> back to the main phase', [act(st, 0, 'endCombat'), st.turn.step], [null, 'main']);
  check(
    'combat: combatEnd event',
    st.events.some(e => e.type === 'combatEnd' && e.player === 0)
  );
  eq(
    'combat: another combat costs another point',
    [act(st, 0, 'combat'), st.turn.combats, Turn.ap(st, 0)],
    [null, 2, 0]
  );
  eq('combat: endCombat only in combat', [act(st, 0, 'endCombat'), act(st, 0, 'endCombat')], [null, 'step']);
  eq('combat: no point = illegal', act(st, 0, 'combat'), 'ap');

  // ---- end of turn
  st = game();
  Board.addStatus(st, st.hand[0][0], { kind: 'mark', until: 'endOfTurn', keep: true });
  let from = st.events.length;
  eq(
    "endTurn: legal in main; the next player's turn runs to main",
    [act(st, 0, 'endTurn'), T(st)],
    [null, [2, 1, 'main']]
  );
  eq(
    'endTurn: turnEnd then the next turnStart',
    types(st, from).filter(t => t === 'turnEnd' || t === 'turnStart'),
    ['turnEnd', 'turnStart']
  );
  eq('endTurn: endOfTurn statuses expire', Board.obj(st, st.hand[0][0]).statuses, []);
  eq(
    'endTurn: the new turn player drew 1 (draw phase) and gained a point',
    [st.hand[1].length, Turn.ap(st, 1), Turn.ap(st, 0)],
    [6, 1, 1]
  );
  eq('endTurn: unspent points stay (no cap)', [act(st, 1, 'endTurn'), Turn.ap(st, 0)], [null, 2]);
  st = game();
  st.ap[0].push({ id: 'x', turn: 1, spent: null });
  act(st, 0, 'combat');
  from = st.events.length;
  eq('endTurn in combat: ends combat, then the turn', [act(st, 0, 'endTurn'), T(st)], [null, [2, 1, 'main']]);
  eq(
    'endTurn in combat: combatEnd before turnEnd',
    types(st, from).filter(t => /^(combatEnd|turnEnd)$/.test(t)),
    ['combatEnd', 'turnEnd']
  );
  eq('endTurn: not your turn = illegal', act(st, 0, 'endTurn'), 'turn');
  eq('unknown command = illegal', act(st, 1, 'dance'), 'command');

  // ---- stops (windows): non-turn player first, then the turn player; per player
  const stops = (a, b) => ({ stops: [a, b] });
  st = game(stops({ opp: {}, own: {} }, { opp: { mainStart: true }, own: {} }));
  eq(
    "stop: the non-turn player's mainStart stop opens a window, priority to them",
    [st.turn.window, st.turn.priority],
    [{ kind: 'mainStart', stage: 'foe' }, 1]
  );
  eq(
    'stop: commands of the turn player wait while it is open',
    [act(st, 0, 'endTurn'), act(st, 0, 'pass')],
    ['open', 'priority']
  );
  eq(
    'stop: the holder passes, the window closes, main phase open',
    [act(st, 1, 'pass'), st.turn.window, st.turn.priority, act(st, 1, 'pass')],
    [null, null, 0, 'priority']
  );
  st = game(stops({ opp: {}, own: { mainStart: true } }, { opp: { mainStart: true }, own: {} }));
  act(st, 1, 'pass');
  eq(
    'stop: then the turn player, when their own stop is on',
    [st.turn.window, st.turn.priority],
    [{ kind: 'mainStart', stage: 'turn' }, 0]
  );
  act(st, 0, 'pass');
  eq('stop: closed after both', st.turn.window, null);
  st = game(stops({ opp: {}, own: { mainStart: true } }, { opp: {}, own: {} }));
  eq('stop: only the turn player wants it = opens at the turn stage', st.turn.window, {
    kind: 'mainStart',
    stage: 'turn',
  });
  st = game(stops({ opp: {}, own: {} }, { opp: { turnStart: true, drawn: true }, own: {} }));
  eq(
    'stop: turnStart opens in the start step, before the draw phase',
    [st.turn.window.kind, st.turn.step, st.hand[0].length],
    ['turnStart', 'start', 5]
  );
  act(st, 1, 'pass');
  eq(
    'stop: drawn opens after the draw phase',
    [st.turn.window.kind, st.turn.step, st.hand[0].length],
    ['drawn', 'draw', 6]
  );
  act(st, 1, 'pass');
  eq('stop: then main', [st.turn.window, st.turn.step], [null, 'main']);
  st = game(stops({ opp: {}, own: {} }, { opp: { combatStart: true, combatEnd: true, end: true }, own: {} }));
  st.ap[0].push({ id: 'x', turn: 1, spent: null });
  act(st, 0, 'combat');
  eq(
    'stop: combatStart (the point is already spent)',
    [st.turn.window.kind, st.turn.step, Turn.ap(st, 0)],
    ['combatStart', 'combat', 1]
  );
  act(st, 1, 'pass');
  act(st, 0, 'endTurn');
  eq(
    'stop: endTurn in combat: combatEnd window first',
    [st.turn.window.kind, st.turn.step],
    ['combatEnd', 'combatEnded']
  );
  act(st, 1, 'pass');
  eq('stop: then the end window, in the end step', [st.turn.window.kind, st.turn.step, st.turn.n], ['end', 'end', 1]);
  act(st, 1, 'pass');
  eq('stop: closing end = next turn', T(st), [2, 1, 'main']);
  eq(
    'stop: defaults: stack emptied and end on as the non-turn player, nothing as the turn player',
    Turn.STOPS_DEFAULT,
    [
      { opp: { stackEmpty: true, end: true }, own: {} },
      { opp: { stackEmpty: true, end: true }, own: {} },
    ]
  );
  st = game({ stops: null });
  act(st, 0, 'endTurn');
  eq(
    "stop: by default, End turn opens the opponent's end window",
    [st.turn.window, st.turn.priority],
    [{ kind: 'end', stage: 'foe' }, 1]
  );
  eq(
    'setStop: a player sets their own stop any time',
    [act(st, 1, 'setStop', { role: 'opp', kind: 'end', on: false }), st.stops[1].opp.end],
    [null, false]
  );
  eq(
    'setStop: unknown kind or role = illegal',
    [
      act(st, 1, 'setStop', { role: 'opp', kind: 'enter', on: true }),
      act(st, 1, 'setStop', { role: 'x', kind: 'end', on: true }),
    ],
    ['stop', 'stop']
  );
  eq('stop kinds', Turn.STOPS, [
    'turnStart',
    'drawn',
    'mainStart',
    'combatStart',
    'combatEnd',
    'stackEmpty',
    'end',
    'value',
    'combat',
    'passing',
  ]);

  // ---- priority on a non-empty stack: two passes in a row resolve the top (the resolver is stage 10b; a stub here)
  st = game();
  const c = st.hand[0][0];
  Board.move({ state: st, controller: 0 }, c, 'stack');
  st.turn.priority = 1;
  const resolved = [];
  Turn.resolver = s => {
    resolved.push(s.stack[0]);
    Board.move({ state: s, controller: 0 }, s.stack[0], 'gy');
  };
  eq('stack: commands need an empty stack', act(st, 0, 'endTurn'), 'priority');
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

  // ---- the turn order race (cfg.race; absent = turns alternate)
  const race = (a, b) => ({ race: [a, b] });
  st = game(race({ distance: 10, speed: 3, acceleration: 2 }, { distance: 12, speed: 1, acceleration: 0 }));
  eq(
    'race: the farthest ahead takes the first turn; the other advances (D += S; S += A)',
    [st.turn.player, st.race[0]],
    [1, { distance: 13, speed: 5, acceleration: 2 }]
  );
  act(st, 1, 'endTurn');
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
  st = game(race(Object.assign({}, tie), Object.assign({}, tie)));
  const first = st.turn.player;
  act(st, first, 'endTurn');
  eq('race: a later full tie: the player who did not have the last turn', st.turn.player, 1 - first);
  st = game(race({ distance: 10, speed: 3, acceleration: 2 }, { distance: 12, speed: 1, acceleration: 0 }));
  st.players[0].statuses.push({ kind: 'race', stat: 'distance', amount: 5, seq: ++st.seq });
  eq('race: race statuses fold on top (adds)', Turn.raceOf(st, 0), { distance: 18, speed: 5, acceleration: 2 });
  st.players[0].statuses.push({ kind: 'race', stat: 'speed', set: 0, seq: ++st.seq });
  eq('race: a set status replaces', Turn.raceOf(st, 0).speed, 0);
  eq('race: none = null', Turn.raceOf(game(), 0), null);

  // ---- the state stays JSON (replay with answers clones it)
  st = game(race({ distance: 10, speed: 3, acceleration: 2 }, { distance: 12, speed: 1, acceleration: 0 }));
  eq('state: JSON-clonable', JSON.parse(JSON.stringify(st.turn)), st.turn);
});
