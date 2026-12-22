// engine-empty-deck.js - a player who has to draw from an empty deck loses the game (owner 2026-12-22), as a rule a map can change:
// whenCannotDraw(player, n).
Tests.add('engine-empty-deck', () => {
  const { eq, check } = Tests.ctx;
  const C = NodeCatalog,
    num = x => ['value', x],
    me = ['player', 'me'],
    foe = ['player', 'foe'],
    any = ['players', 'any'];
  const spell = (id, effect) => {
    const c = Object.assign(C.setFrame(C.emptyCard(), 'spell'), { id, name: id, spellHp: 1 });
    Object.assign(c.defaultSpell, { speed: 'Quick', effect });
    return c;
  };
  const keeper = (id, to) =>
    Object.assign(C.setFrame(C.emptyCard(), 'summonUnit'), {
      id,
      name: id,
      summonPower: 1,
      summonHp: 3,
      passive: [
        Object.assign(C.newSpell('passive', 'summonUnit'), { effect: [['passiveMap', me, 'whenCannotDraw', to]] }),
      ],
    });
  const pool = EngineLoader.load(
    Kit.pool([
      spell('filler', [['gainLife', me, num(1)]]),
      spell('two', [
        ['draw', me, num(2)],
        ['gainLife', me, num(3)],
      ]),
      spell('all2', [['draw', any, num(2)]]),
      spell('gift', [['draw', foe, num(2)]]),
      spell('mill2', [['mill', me, num(2)]]),
      spell('burn', [
        ['draw', me, num(2)],
        ['dealDamage', ['players', 'foe'], num(50), 'normal'],
      ]),
      keeper('sage', ['win', me]),
      keeper('monk', num(0)),
      keeper('miser', ['payLife', me, ['callArg', 'n']]),
    ])
  );
  eq('empty deck: the fixture loads', pool.errors, []);
  const none = { opp: {}, own: {} };
  // left: the cards in each deck once the game has begun
  const game = (left, cfg) => {
    const st = Board.newState(pool.cards, Kit.cfg(Object.assign({ stops: [none, none] }, cfg)));
    for (const p of [0, 1]) for (let i = 0; i < 12; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    Kit.toMain(st);
    for (const p of [0, 1])
      while (st.deck[p].length > left[p]) Board.move({ state: st, controller: p }, st.deck[p][0], 'exile');
    return st;
  };
  const cast = (st, id, p) => {
    const r = Turn.act(st, p || 0, { t: 'cast', card: Board.addCard(st, id, p || 0, 'hand') });
    Kit.settle(st);
    return r;
  };
  const put = (st, id, p) => {
    Board.summon(Engine.ctx({ state: st, controller: p }), id, p, p, Board.zoneKey(p, 'front', 0), 'main');
    Turn.flow(st);
  };
  let st = game([2, 5]);
  cast(st, 'two');
  eq('the last cards drawn: nobody loses', [st.deck[0].length, st.result], [0, null]);
  cast(st, 'two');
  eq('a draw from an empty deck loses', st.result, { winner: 1, why: 'deck' });
  const said = p => EngineNarrate.events(st, 0, p);
  check(
    'the log says why',
    said(0).some(l => /^Game over: your foe won \(empty deck\)/.test(l)),
    said(0).slice(-3)
  );

  st = game([1, 5]);
  const l0 = Damage.life(st, 0);
  cast(st, 'two');
  eq(
    'one card short is enough; the rest of the spell still runs',
    [st.result, Damage.life(st, 0)],
    [{ winner: 1, why: 'deck' }, l0 + 3]
  );

  st = game([5, 1]);
  cast(st, 'gift');
  eq('the player who draws loses, whoever makes them draw', st.result, { winner: 0, why: 'deck' });

  st = game([1, 0]);
  cast(st, 'all2');
  eq('both at once: a draw', st.result, { winner: null, why: 'deck' });

  st = game([0, 5]);
  cast(st, 'burn');
  eq('one by the deck, the other by life at once: a draw', st.result.winner, null);

  st = game([1, 5]);
  cast(st, 'mill2');
  eq('a mill from a short deck does not lose', st.result, null);
  Kit.endTurn(st, 0);
  Kit.endTurn(st, 1);
  eq('an empty deck alone does not lose', st.result, null);

  st = game([5, 5]);
  Engine.run(['addMap', ['cards', me, 'deck'], 'canMove', num(0), 'turnEnd'], { state: st, controller: 0 });
  cast(st, 'two');
  eq('cards that may not be drawn are no empty deck', [st.result, st.deck[0].length], [null, 5]);

  // ---- maps on the rule
  st = game([0, 5]);
  put(st, 'monk', 0);
  cast(st, 'two');
  eq('a map to 0: no loss', st.result, null);
  st = game([0, 5]);
  put(st, 'sage', 0);
  cast(st, 'two');
  eq('a map that wins instead', st.result, { winner: 0, why: 'effect' });
  st = game([0, 0]);
  put(st, 'monk', 0);
  cast(st, 'all2');
  eq('a map covers its player only', st.result, { winner: 0, why: 'deck' });
  st = game([1, 5]);
  put(st, 'miser', 0);
  const l1 = Damage.life(st, 0);
  cast(st, 'two');
  eq('callArg n = the cards missing', [Damage.life(st, 0), st.result], [l1 - 1 + 3, null]);

  const says = to =>
    EngineText.spell(
      Object.assign(C.newSpell('passive', 'summonUnit'), { effect: [['passiveMap', me, 'whenCannotDraw', to]] })
    ).body;
  eq(
    'the card text',
    [says(num(0)), says(['win', me])],
    [
      "You don't lose by drawing from an empty deck.",
      'If you would draw from an empty deck, instead of losing: win the game.',
    ]
  );

  // ---- the debug draws, the opening hand
  st = game([0, 5], { drawAction: 1 });
  eq('the debug Draw action counts', [Turn.act(st, 0, { t: 'draw' }), st.result], [null, { winner: 1, why: 'deck' }]);
  st = game([5, 0], { drawPhase: 1 });
  Kit.endTurn(st, 0);
  eq('the debug draw step counts', st.result, { winner: 0, why: 'deck' });
  st = Board.newState(pool.cards, Kit.cfg({ hand: 5, stops: [none, none] }));
  Turn.begin(st);
  Kit.toMain(st);
  eq('the opening hand is dealt, not drawn: an empty deck starts the game', st.result, null);

  // ---- playing on after the game is decided: an old loss is not kept
  st = game([0, 5]);
  cast(st, 'two');
  check(
    'nothing about it stays in the state',
    st.players.every(x => !('deckOut' in x))
  );
  eq('a refused look leaves no trace', (Turn.why(st, 0, { t: 'pass' }), st.result), { winner: 1, why: 'deck' });
});
