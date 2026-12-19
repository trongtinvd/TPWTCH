// engine-log.js - the log as a debugging record (owner 2026-12-17: "the log's most important role is debugging and reproducing
// bugs"): every event says which command (replay step) it came from and which frame it happened inside (a spell being put on the
// stack, a spell resolving); maps added / ended and passives starting / stopping are logged; a target that the spell's own cost
// moved is not reported as gone (playtest 2026-12-17, Herald of Orange Light)
Tests.add('engine-log', () => {
  const { eq } = Tests.ctx;
  const C = NodeCatalog;
  const num = x => ['value', x],
    me = ['player', 'me'];
  const card = (id, frame, more) => Object.assign(C.setFrame(C.emptyCard(), frame), { id, name: id, spellHp: 1 }, more);
  // fetch: pick a card in your hand as a target, discard it as the cost, draw 1
  const fetch = card('fetch', 'spell', { name: 'Fetch' });
  Object.assign(fetch.defaultSpell, {
    params: [{ name: 'f', value: ['target', 'me', ['cards', me, 'hand'], num(1), 'required'] }],
    cost: [['move', ['param', 'f'], 'gy']],
    effect: [['draw', me, ['fix', ['count', ['param', 'f']]]]],
  });
  // hush: target a foe summon, it loses its spells until the end of the turn
  const hush = card('hush', 'spell', { name: 'Hush' });
  hush.defaultSpell.effect = [
    [
      'addMap',
      ['target', 'me', ['summons', 'foe', 'board', 'main'], num(1), 'required'],
      'spellsOf',
      ['noObjects'],
      'passingResolved',
    ],
  ];
  // grab: target a card in your foe's hand, put it into their GY
  const grab = card('grab', 'spell', { name: 'Grab' });
  grab.defaultSpell.effect = [
    ['move', ['target', 'me', ['cards', ['player', 'foe'], 'hand'], num(1), 'required'], 'gy'],
  ];
  // toss: discard a card (playtest 2026-12-17, Tearlaments Heartbeat: the question had no prompt)
  const toss = card('toss', 'spell', { name: 'Toss' });
  toss.defaultSpell.effect = [['discard', me, num(1)]];
  // pickOne: choose one of two modes (playtest 2026-12-17: the log read "mode1")
  const pickOne = card('pickOne', 'spell', { name: 'Pick One' });
  pickOne.defaultSpell.effect = [
    ['choose', 'me', ['mode', num(1), ['draw', me, num(1)]], ['mode', num(1), ['gainLife', me, num(2)]]],
  ];
  // dig: mill 2, then pick a card in your GY to put into your hand (playtest 2026-12-17, Kelbek: the question showed the board from
  // before the mill)
  const dig = card('dig', 'spell', { name: 'Dig' });
  dig.defaultSpell.effect = [
    ['mill', me, num(2)],
    ['move', ['pick', 'me', ['cards', me, 'gy'], num(1)], 'hand'],
  ];
  const pool = EngineLoader.load(Kit.pool(EngineCards.all().concat([fetch, hush, grab, toss, pickOne, dig])));
  eq('log: fixture cards load', pool.errors, []);
  const none = { opp: {}, own: {} };
  const game = () => {
    const st = Board.newState(pool.cards, Kit.cfg({ stops: [none, none] })); // the test hero (tests/avatar-kit.js)
    for (const p of [0, 1]) for (let i = 0; i < 8; i++) Board.addCard(st, '2_heal', p, 'deck');
    Turn.begin(st);
    Kit.toMain(st);
    for (const p of [0, 1]) for (const id of st.hand[p].slice()) Board.move({ state: st, controller: p }, id, 'gy');
    return st;
  };
  const go = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));
  const passAll = st => {
    for (let i = 0; i < 40 && (st.stack.length || st.choice); i++)
      if (st.choice) go(st, st.choice.player, 'answer', { ids: st.choice.options.slice(0, st.choice.n) });
      else go(st, st.turn.priority, 'pass');
  };
  const since = (st, n) => st.events.slice(n);
  const bySeq = (st, seq) => st.events.find(e => e.seq === seq);

  // ======== replay step and frames ========
  {
    const st = game();
    const f = Board.addCard(st, 'fetch', 0, 'hand'),
      h = Board.addCard(st, '2_heal', 0, 'hand');
    const n0 = st.events.length,
      k = st.cmds; // the commands so far (the two passes that resolved the Value spell)
    const setup = st.events.filter(e => e.type === 'move' && e.as === 'deal');
    eq(
      'log: setup events (the opening hands) have no step',
      setup.length > 0 && setup.some(e => e.cmdN != null),
      false
    );
    eq('log: the Value spell took two commands (passes)', k, 2);
    go(st, 0, 'cast', { card: f });
    const cast = since(st, n0);
    eq('log: every event of the next command is its step', [...new Set(cast.map(e => e.cmdN))], [k]);
    const putting = cast.find(e => e.type === 'putting');
    eq('log: a putting frame for the card', [putting && putting.what, putting && putting.kind], [f, 'cast']);
    const cost = cast.find(e => e.type === 'move' && e.what === h);
    eq('log: the cost move happens inside the putting frame', [cost.by, cost.parent], ['cost', putting.seq]);
    eq('log: the cast line itself is not inside its own frame', cast.find(e => e.type === 'cast').parent, undefined);
    const n1 = st.events.length;
    passAll(st);
    const res = since(st, n1);
    eq('log: later commands have later steps', Math.min(...res.map(e => e.cmdN)), k + 1);
    const frame = res.find(e => e.type === 'resolving');
    eq('log: a resolving frame for the card', frame && frame.what, f);
    const draw = res.find(e => e.type === 'move' && e.from.at === 'deck');
    eq('log: the draw happens inside the resolving frame', draw.parent, frame.seq);
    // Herald (playtest 2026-12-17): its own cost moved the target: not "no longer there"
    eq(
      'log: a target moved by the same spell’s own cost is not reported as gone',
      res.filter(e => e.type === 'foundNothing'),
      []
    );
  }
  {
    // a target that left for another reason still is
    const st = game();
    const g = Board.addCard(st, 'grab', 0, 'hand'),
      x = Board.addCard(st, '2_heal', 1, 'hand');
    go(st, 0, 'cast', { card: g });
    Board.move({ state: st, controller: 1 }, x, 'deck');
    const n = st.events.length;
    passAll(st);
    eq(
      'log: a target that left by another cause is reported',
      since(st, n)
        .filter(e => e.type === 'foundNothing')
        .map(e => e.gone),
      [[x]]
    );
  }

  // ======== maps and passives ========
  {
    const st = game();
    const w = Board.summon(Engine.ctx({ state: st, controller: 1 }), '80_el_shaddoll_winda', 1, 1, 'z1f2', 'main');
    st.pending = [];
    const enter = st.events.filter(e => e.type === 'move' && e.what === w).pop();
    eq('log: a summon entering: the passives that start', enter.passivesOn, ['One Arrival', 'Shadow Veil']);
    const h = Board.addCard(st, 'hush', 0, 'hand');
    go(st, 0, 'cast', { card: h });
    const n = st.events.length;
    passAll(st);
    const map = since(st, n).find(e => e.type === 'map');
    eq(
      'log: a map added: on what, which map, until, from what, the spell, its words',
      map && [map.on, map.map, map.until, map.source, map.spell, !!map.text],
      [w, 'spellsOf', 'passingResolved', h, 'Hush', true]
    );
    eq(
      'log: the map line names what did it',
      EngineNarrate.line(st, map, 1),
      'El Shaddoll Winda is affected by Hush until the end of the turn'
    );
    const n2 = st.events.length;
    Kit.endTurn(st, 0);
    const ended = since(st, n2).filter(e => e.type === 'mapEnded');
    eq(
      'log: the map ends at the end of the turn',
      ended.map(e => [e.on, e.map, e.why]),
      [[w, 'spellsOf', 'passingResolved']]
    );
    eq(
      'log: the map-ended line',
      EngineNarrate.line(st, ended[0], 0),
      'The effect of Hush on El Shaddoll Winda ends (spellsOf)'
    );
    const n3 = st.events.length;
    Board.move({ state: st, controller: 1 }, w, 'gy');
    const leave = since(st, n3).find(e => e.type === 'move' && e.what === w);
    eq('log: leaving the board: the passives that stop', leave.passivesOff, ['One Arrival', 'Shadow Veil']);
  }
  {
    // a map that ends because its holder leaves the board
    const st = game();
    const w = Board.summon(Engine.ctx({ state: st, controller: 1 }), '80_el_shaddoll_winda', 1, 1, 'z1f2', 'main');
    st.pending = [];
    const h = Board.addCard(st, 'hush', 0, 'hand');
    go(st, 0, 'cast', { card: h });
    passAll(st);
    const n = st.events.length;
    Board.move({ state: st, controller: 1 }, w, 'gy');
    const leave = since(st, n).find(e => e.type === 'move' && e.what === w);
    eq('log: leaving the board: the maps on it that end', leave.mapsEnded, [{ map: 'spellsOf', source: h }]);
    eq('log: frames are closed after each command', st.frames || [], []);
    eq('log: a frame event is an event', !!bySeq(st, st.events.find(e => e.parent != null).parent), true);
  }
  {
    const st = game();
    const t = Board.addCard(st, 'toss', 0, 'hand');
    Board.addCard(st, '2_heal', 0, 'hand');
    Board.addCard(st, '2_heal', 0, 'hand');
    go(st, 0, 'cast', { card: t });
    go(st, 1, 'pass');
    const n = st.events.length;
    go(st, 0, 'pass');
    const q = since(st, n).find(e => e.type === 'choice');
    eq('log: a discard question says what it is for', q && q.prompt, 'Discard 1 card from your hand');
    eq(
      'log: its line, for the chooser and the other seat',
      [EngineNarrate.line(st, q, 0), EngineNarrate.line(st, q, 1)],
      ['You are asked (pick) for Toss: Discard 1 card from your hand', 'Your foe is asked (pick) for Toss: pick 1']
    );
  }
  // ======== plain words (L6) ========
  {
    const st = game();
    const c = Board.addCard(st, 'pickOne', 0, 'hand');
    st.cfg = Object.assign({}, st.cfg, { askForced: true });
    go(st, 0, 'cast', { card: c });
    if (st.choice) go(st, 0, 'answer', { ids: ['mode2'] });
    const a = st.events.filter(e => e.type === 'answer').pop();
    eq('log: a mode answer reads its words, not its id', a && a.say[0], 'You choose "Gain 2 life" for Pick One');
  }
  eq(
    'log: plain words: engine ids, zone keys, stub ids, mode ids, card ids and node words are not',
    [
      'c17 dies',
      'z1f2',
      'h5d7286b2',
      'mode1',
      '83_impermanences_watch',
      'the "m" parameter',
      'x undefined',
      'move {"a":1}',
    ].map(LogWords.plain),
    [false, false, false, false, false, false, false, false]
  );
  eq(
    'log: plain words: names and numbers are',
    [
      'Number 41: Bagooska takes 3 damage: 5 → 2 HP',
      'L4: The Librarian enters your thumb front',
      'P1 draws 2 cards',
    ].map(LogWords.plain),
    [true, true, true]
  );
  eq(
    'log: a check whose words are not plain says so generically (playtest: Time Thief Redoer); the debug line keeps them',
    (e => [LogWords.line(e, 0), / \[text: the "m" parameter equals 2\]$/.test(LogWords.debug(e, null))])({
      type: 'foundNothing',
      kind: 'check',
      what: { id: 'c9', kind: 'card', owner: 0, name: 'Time Thief Redoer' },
      prompt: 'the "m" parameter equals 2',
      seq: 9,
    }),
    ['Time Thief Redoer does nothing (a condition in it was not met)', true]
  );
  // ======== L4: a question in the middle of a resolution shows the board as it is then ========
  {
    const st = game();
    const d = Board.addCard(st, 'dig', 0, 'hand');
    go(st, 0, 'cast', { card: d });
    go(st, 1, 'pass');
    const deck0 = st.deck[0].length,
      top2 = st.deck[0].slice(0, 2);
    go(st, 0, 'pass');
    eq('L4: the pick is asked', !!st.choice && st.choice.about && st.choice.about.kind, 'pick');
    eq(
      'L4: the real state is still from before the resolution (it runs again with the answer)',
      st.deck[0].length,
      deck0
    );
    const [v0, v1] = [0, 1].map(s => EngineView.see(st, s));
    eq('L4: both seats see the board at the question, marked resolving', [v0.resolving, v1.resolving], [true, true]);
    eq(
      'L4: the deck is 2 cards smaller in the view',
      [v0.players[0].counts.deck, v1.players[0].counts.deck],
      [deck0 - 2, deck0 - 2]
    );
    eq(
      'L4: the milled cards are in the GY the question picks from',
      top2.every(id => v0.piles.gy[0].includes(id)),
      true
    );
    eq(
      'L4: the options are in the GY the seat sees',
      st.choice.options.every(id => v0.piles.gy[0].includes(id)),
      true
    );
    eq('L4: the question is in that view', !!v0.choice, true);
    go(st, 0, 'answer', { ids: [top2[0]] });
    const after = EngineView.see(st, 0);
    eq(
      'L4: answered: the real board, no longer marked',
      [after.resolving, after.piles.hand[0].includes(top2[0])],
      [undefined, true]
    );
  }
});
