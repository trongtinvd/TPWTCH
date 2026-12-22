// engine-avatar-client.js - the client side of the avatar update (owner 2026-12-18, step 2 of the hand-off): the seat view's
// avatar facts (avatarTurn, players[p].avatar / abilities / boxes, a stack object's role), the middle strip's Combat / Passing
// buttons (EngineClient.roleButtons), the action buttons of the avatar turn, the stop buttons it shows (stopKinds), auto-pass on
// a stop on a Value / Combat / Passing spell (roleStop), the turn ending by itself with the Passing spell, and the warning before a
// Passing spell while attack counters that end with the turn are left.
Tests.add('engine-avatar-client', () => {
  const { eq, check } = Tests.ctx;
  const C = EngineClient;
  // enough cards to draw from: an empty deck loses
  const deck = av => ({
    cards: ['2_heal', '3_zap', '4_archer'].concat(
      EngineDecks.defs()
        .filter(d => d.type === 'spell' && !['2_heal', '3_zap'].includes(d.id))
        .map(d => d.id)
        .slice(0, 30)
    ),
    extra: [],
    avatar: av,
  });
  const game = (a0, a1) => EngineMatch.create({ mode: 'self', seed: 3, decks: [deck(a0), deck(a1)], shuffle: false });
  const view = (h, p) => h.view(p);
  const acts = (h, p) => h.actions(p);
  const passUntilMain = h => {
    for (let i = 0; i < 10 && (h.state.stack.length || h.waitingFor() !== h.state.turn.player); i++)
      h.send(h.waitingFor(), { t: 'pass' });
  };

  // ---- the seat view
  let h = game('92_prisoner', '93_village_maiden');
  const tp = h.state.turn.player;
  let v = view(h, tp);
  eq('view: avatarTurn', v.avatarTurn, true);
  eq(
    'view: each player’s avatar (public)',
    v.players.map(p => p.avatar && p.avatar.cardId),
    h.rep.cfg.avatars
  );
  eq(
    'view: the players’ activate spells with their roles',
    v.players.map(p => p.abilities.map(a => a.role)),
    [
      ['combat', 'passing'],
      ['combat', 'passing'],
    ]
  );
  check(
    'view: the avatar’s spells as boxes (the inspector)',
    v.players.every(p => p.boxes.length >= 4)
  );
  eq('view: the Value spell on the stack carries its role', v.objs[v.stack[0]].role, 'value');
  eq(
    'view: a game without avatars (bare engine tests): no avatar, no player spells',
    (() => {
      const o = EngineHost.create({ cards: EngineDecks.pool().source, decks: [[], []], cfg: { seed: 1 } }).view(0);
      return [o.players[0].avatar, o.players[0].abilities];
    })(),
    [null, []]
  );

  // ---- stop buttons
  eq('stops: the buttons: Value / Combat / Passing spell and stack emptied', C.STOPS, [
    'value',
    'combat',
    'passing',
    'stackEmpty',
  ]);
  check(
    'stops: every stop button is a kind the engine knows',
    C.STOPS.every(k => Turn.STOPS.includes(k))
  );

  // ---- the buttons
  passUntilMain(h);
  const me = h.state.turn.player;
  v = view(h, me);
  let a = acts(h, me),
    rb = C.roleButtons(v, a);
  eq(
    'middle strip: the Combat and Passing spells by name',
    rb.map(b => [b.id, b.text]),
    [
      ['combat', v.players[me].abilities[0].name],
      ['passing', v.players[me].abilities[1].name],
    ]
  );
  eq(
    'middle strip: both legal in your own main phase',
    rb.map(b => !!b.cmd),
    [true, true]
  );
  eq(
    'middle strip: the commands',
    rb.map(b => b.cmd),
    [
      { t: 'activate', obj: 'player', i: 0 },
      { t: 'activate', obj: 'player', i: 1 },
    ]
  );
  const foe = 1 - me,
    fv = view(h, foe),
    frb = C.roleButtons(fv, acts(h, foe));
  eq(
    'middle strip: the foe sees their own spells, not legal on your turn',
    frb.map(b => !!b.cmd),
    [false, false]
  );
  eq('middle strip: none without a seat view', C.roleButtons({ players: [] }, []), []);
  eq(
    'buttons: only Pass (the debug Draw action off)',
    C.buttons(a, v).map(b => b.id),
    ['pass']
  );
  eq(
    'buttons: Draw too with the debug Draw action',
    C.buttons([{ t: 'draw' }, { t: 'pass' }]).map(b => b.id),
    ['draw', 'pass']
  );

  // ---- the turn ends by itself with the Passing spell when nothing else is left (auto turn)
  const o = { actions: 'normal', autoTurn: true, muted: new Set() };
  const only = [{ t: 'activate', obj: 'player', i: 1 }];
  eq('auto: only the Passing spell left: it is sent', C.auto(v, only, o), only[0]);
  eq('auto: the Combat spell still possible: wait', C.auto(v, a, o), null);
  eq('auto: auto turn off: wait', C.auto(v, only, Object.assign({}, o, { autoTurn: false })), null);

  // ---- stops on the Value / Combat / Passing spells: the client waits when that stop is on
  h.send(me, { t: 'activate', obj: 'player', i: 0 }); // the Combat spell
  const pf = h.waitingFor();
  v = view(h, pf);
  a = acts(h, pf);
  eq('roleStop: the Combat spell on top, the foe has priority', [v.objs[v.stack[0]].role, pf], ['combat', foe]);
  const withStops = (vv, stops) =>
    Object.assign({}, vv, {
      players: vv.players.map((p, i) => (i === vv.seat ? Object.assign({}, p, { stops }) : p)),
    });
  const off = { actions: 'off', autoTurn: true, muted: new Set() };
  eq('roleStop: no combat stop: passed', C.auto(withStops(v, { opp: {}, own: {} }), a, off).t, 'pass');
  eq(
    'roleStop: a stop on the foe’s Combat spell: wait',
    C.auto(withStops(v, { opp: { combat: true }, own: {} }), a, off),
    null
  );
  eq(
    'roleStop: an own-turn stop does not count on the foe’s turn',
    C.roleStop(withStops(v, { opp: {}, own: { combat: true } })),
    false
  );

  // ---- the Passing warning: attack counters that end with the turn
  passUntilMain(h);
  h = game('92_prisoner', '92_prisoner');
  passUntilMain(h);
  const p = h.state.turn.player;
  const unit = Board.summon(
    Engine.ctx({ state: h.state, controller: p }),
    '4_archer',
    p,
    p,
    Board.zoneKey(p, 'front', 0),
    'main'
  );
  h.state.pending = [];
  h.send(p, { t: 'activate', obj: 'player', i: 0 }); // Prisoner's Combat spell: counters until end of turn
  passUntilMain(h);
  v = view(h, p);
  a = acts(h, p);
  check(
    'passing warning: the unit can attack',
    a.some(c => c.t === 'attack' && c.obj === unit)
  );
  const passingCmd = C.roleCmd(v, a, 'passing');
  check(
    'passing warning: Prisoner’s counters end with the turn: warned',
    /can still attack/.test(C.endWarning(v, a, passingCmd) || '')
  );
  eq('passing warning: not for the Combat spell', C.endWarning(v, a, C.roleCmd(v, a, 'combat')), null);
  const noAttacks = a.filter(c => c.t !== 'attack');
  eq('passing warning: nothing can attack: none', C.endWarning(v, noAttacks, passingCmd), null);
  const kept = JSON.parse(JSON.stringify(v));
  for (const s of kept.objs[unit].statuses) if (s.kind === 'counter') delete s.until;
  eq('passing warning: counters that stay (Village Maiden): none', C.endWarning(kept, a, passingCmd), null);

  // ---- the attack sword (owner 2026-12-19): on every unit holding an attack counter, on both sides, whether or not it can
  // attack right now (not only while its controller holds priority)
  eq('sword: the unit holds 1 attack counter', C.attackCounters(v.objs[unit]), 1);
  check('sword: its controller sees the sword', C.swordIds(v).has(unit));
  const fv2 = view(h, 1 - p);
  check('sword: the foe sees it too', C.swordIds(fv2).has(unit));
  h.send(p, { t: 'activate', obj: 'player', i: 1 }); // the Passing spell on the stack: the foe holds priority, the counters stay
  check('sword: kept while the foe holds priority', h.waitingFor() !== p && C.swordIds(view(h, p)).has(unit));
  const none = JSON.parse(JSON.stringify(v));
  none.objs[unit].statuses = none.objs[unit].statuses.filter(s => s.kind !== 'counter');
  eq('sword: no counter, no sword', [C.attackCounters(none.objs[unit]), C.swordIds(none).has(unit)], [0, false]);
  eq('sword: nothing for a missing object', C.attackCounters(null), 0);
});

// the deck's avatar in the deck store (owner 2026-12-18, C9): saved as a third part ('main|extra|avatar'); a deck saved without one,
// or before the picker, plays Prisoner
Tests.add('engine-avatar-deckstore', () => {
  const { eq } = Tests.ctx;
  const n = 'zz avatar test deck';
  DeckStore.save(n, ['2_heal', '3_zap'], [], '93_village_maiden');
  const d = DeckStore.find(n);
  eq('deck store: the avatar is kept', [d.cards, d.extra, d.avatar], [['2_heal', '3_zap'], [], '93_village_maiden']);
  eq('deck store: ... and the game plays it', EngineDecks.avatarOf(d), '93_village_maiden');
  DeckStore.save(n, ['2_heal'], []);
  eq(
    'deck store: no avatar picked: none saved, it plays Prisoner',
    [DeckStore.find(n).avatar, EngineDecks.avatarOf(DeckStore.find(n))],
    [undefined, '92_prisoner']
  );
  DeckStore.save(n, ['2_heal'], [], '2_heal');
  eq('deck store: a card that is no character is not saved as the avatar', DeckStore.find(n).avatar, undefined);
  DeckStore.save(n, ['2_heal'], ['17_l4_the_librarian'], '93_village_maiden');
  eq(
    'deck store: with an extra deck too',
    [DeckStore.find(n).extra, DeckStore.find(n).avatar],
    [['17_l4_the_librarian'], '93_village_maiden']
  );
  DeckStore.remove(n);
  eq('deck store: removed', DeckStore.find(n), null);
});
// the arrange question's panel (owner 2026-12-19: one panel for every manual deck reorder): rows top to bottom as the cards will
// lie, the deck among them; with on-top-only (L4) the deck stays the last row
Tests.add('engine-arrange-client', () => {
  const { eq } = Tests.ctx;
  const C = EngineClient;
  const both = { options: ['a', 'b', 'deck'], about: { kind: 'arrange', bottom: true } },
    top = { options: ['a', 'b', 'c', 'deck'], about: { kind: 'arrange', bottom: false } };
  eq('arrange: the rows start as the engine sent them (no reverse)', C.orderStart(both), ['a', 'b', 'deck']);
  eq('arrange: a card dragged under the deck', C.arrangeMove(both, ['a', 'b', 'deck'], 'a', 2, true), [
    'b',
    'deck',
    'a',
  ]);
  eq('arrange: the answer = the rows as they are', C.orderAnswer(['b', 'deck', 'a'], [], 'arrange'), [
    'b',
    'deck',
    'a',
  ]);
  eq('arrange: on top only: the deck stays last', C.arrangeMove(top, ['a', 'b', 'c'], 'c', -2), [
    'c',
    'a',
    'b',
    'deck',
  ]);
  eq('arrange: the order question still reverses', C.orderAnswer(['t0', 't1'], []), ['t1', 't0']);
  const v = {
    seat: 0,
    objs: {},
    zones: {},
    stack: [],
    piles: { hand: [[], []] },
    choice: { about: { kind: 'arrange', whose: 0 } },
  };
  eq('arrange: the deck row', [C.option(v, 'deck').text, C.option(v, 'deck').deck], ['Your deck', true]);
});
