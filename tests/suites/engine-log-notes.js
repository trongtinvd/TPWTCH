// engine-log-notes.js - what the log must say when nothing (or less) happens (owner 2026-12-16, playtest log seat 1): how cards were
// drawn (draw step / Draw action / an effect), a draw or mill from an empty deck, a pick that finds nothing, targets gone at
// resolution, an optional trigger with no legal target (dropped before its "may" question), and whose deck is shuffled.
Tests.add('engine-log-notes', () => {
  const { eq, check } = Tests.ctx;
  const num = x => ['value', x],
    me = ['player', 'me'],
    foe = ['player', 'foe'],
    v = x => ['$v', x];
  const C = NodeCatalog;
  const card = (id, frame, more) => Object.assign(C.setFrame(C.emptyCard(), frame), { id, name: id, spellHp: 1 }, more);
  const spell = (id, name, effect, more) => {
    const c = card(id, 'spell', { name });
    Object.assign(c.defaultSpell, { speed: 'Quick', effect }, more);
    return c;
  };
  const filler = spell('filler', 'Filler', [['draw', me, num(1)]]);
  const seeker = spell('seeker', 'Seeker', [
    [
      'any',
      'me',
      ['filter', ['cards', me, 'deck'], ['hasType', ['it'], 'Trap']],
      num(1),
      ['move', ['it'], 'hand'],
      'Add a Trap card from your deck to your hand',
    ],
  ]);
  const aimer = spell('aimer', 'Aimer', [
    ['dealDamage', ['target', 'me', ['summons', 'foe', 'board', 'main'], num(1), 'required'], num(5), 'normal'],
  ]);
  const miller = spell('miller', 'Miller', [['mill', me, num(3)]]);
  const shuffler = spell('shuffler', 'Shuffler', [['shuffle', foe]]);
  const pup = card('pup', 'summonUnit', { name: 'Pup', summonPower: 1, summonHp: 1 });
  const pool = EngineLoader.load(EngineCards.all().concat([filler, seeker, aimer, miller, shuffler, pup]));
  eq('log notes: the fixture loads', pool.errors, []);
  const none = { opp: {}, own: {} };
  const game = (n = 10) => {
    const st = Board.newState(pool.cards, { stops: [none, none] });
    for (const p of [0, 1]) for (let i = 0; i < n; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    for (const p of [0, 1]) for (const id of st.hand[p].slice()) Board.move({ state: st, controller: p }, id, 'gy');
    return st;
  };
  const go = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));
  const settle = st => {
    Turn.flow(st);
    for (let i = 0; i < 80 && (st.choice || st.stack.length); i++)
      if (st.choice) {
        const o = st.choice.options;
        go(st, st.choice.player, 'answer', {
          ids: o.includes('yes') ? ['yes'] : o.slice(0, Math.max(st.choice.min || 0, 1)),
        });
      } else go(st, st.turn.priority, 'pass');
  };
  const add = (st, id, p, where) => Board.addCard(st, id, p, where);
  const lines = (st, from, seat) => EngineNarrate.events(st, from, seat);
  const has = (ls, re) => ls.some(l => re.test(l));
  let st, from;

  // ---- how the cards were drawn: the draw step, then the Draw action (owner: the bot drew 3 times in one turn, a draw step and two
  // Draw actions with its saved action points)
  st = game();
  go(st, 0, 'endTurn');
  from = st.events.length;
  go(st, 1, 'endTurn'); // P1's turn 3: the draw step draws 1
  let l = lines(st, from, 0);
  check('draw: the draw step says so', l.includes('You draw 1 card (draw step)'), JSON.stringify(l));
  check('draw: the foe sees it too', lines(st, from, 1).includes('Your foe draws 1 card (draw step)'));
  from = st.events.length;
  eq('draw: the Draw action', go(st, 0, 'draw'), null);
  l = lines(st, from, 1);
  check('draw: the Draw action says so', l.includes('Your foe draws 2 cards (Draw action)'), JSON.stringify(l));
  // an effect's draw names the spell
  from = st.events.length;
  go(st, 0, 'cast', { card: add(st, 'filler', 0, 'hand') });
  settle(st);
  check(
    'draw: by a spell',
    lines(st, from, 0).includes('You draw 1 card (by Filler)'),
    JSON.stringify(lines(st, from, 0))
  );

  // ---- an empty deck: the Draw action and the draw step say nothing came; a mill says it ran short
  st = game(1);
  go(st, 0, 'endTurn');
  go(st, 1, 'endTurn'); // P1 draws its last card in the draw step
  Engine.run(['gainAP', me, num(1)], { state: st, controller: 0 });
  from = st.events.length;
  go(st, 0, 'draw');
  check(
    'draw: an empty deck: the Draw action draws nothing and says why',
    lines(st, from, 0).includes('You draw nothing (Draw action): your deck is empty'),
    JSON.stringify(lines(st, from, 0))
  );
  st = game();
  for (const id of st.deck[0].slice(2)) Board.move({ state: st, controller: 0 }, id, 'exile'); // 2 cards left
  from = st.events.length;
  go(st, 0, 'cast', { card: add(st, 'miller', 0, 'hand') });
  settle(st);
  check(
    'mill: a deck that runs short',
    lines(st, from, 1).includes("Your foe mills 2 cards of 3 (by Miller): your foe's deck ran out"),
    JSON.stringify(lines(st, from, 1))
  );
  from = st.events.length;
  go(st, 0, 'cast', { card: add(st, 'miller', 0, 'hand') });
  settle(st);
  check('mill: an empty deck', has(lines(st, from, 0), /^You mill nothing \(by Miller\): your deck is empty$/));

  // ---- a pick that finds nothing (Scream Echoes found no Tearlaments Trap)
  st = game();
  from = st.events.length;
  go(st, 0, 'cast', { card: add(st, 'seeker', 0, 'hand') });
  settle(st);
  check(
    'found nothing: the controller is told what was looked for',
    lines(st, from, 0).includes('Seeker finds nothing (Add a Trap card from your deck to your hand)'),
    JSON.stringify(lines(st, from, 0))
  );
  check('found nothing: the foe sees it too', has(lines(st, from, 1), /^Seeker finds nothing/));
  eq('found nothing: once per node', st.events.slice(from).filter(e => e.type === 'foundNothing').length, 1);
  // a pick that found something: no note
  st = game();
  Board.addCard(st, '64_tearlaments_cryme', 0, 'deck');
  from = st.events.length;
  go(st, 0, 'cast', { card: add(st, 'seeker', 0, 'hand') });
  settle(st);
  eq(
    'found nothing: none when a card was found',
    st.events.slice(from).filter(e => e.type === 'foundNothing').length,
    0
  );

  // ---- a declared target gone at resolution
  st = game();
  const u = Board.summon(Engine.ctx({ state: st, controller: 1 }), 'pup', 1, 1, 'z1f1', 'main');
  st.pending = [];
  from = st.events.length;
  go(st, 0, 'cast', { card: add(st, 'aimer', 0, 'hand') });
  go(st, 1, 'pass');
  Board.move(Engine.ctx({ state: st, controller: 1 }), u, 'gy');
  go(st, 0, 'pass');
  settle(st);
  check(
    'target gone: the log says so',
    has(lines(st, from, 0), /^Aimer: its target is no longer there or no longer legal \(Pup\)$/),
    JSON.stringify(lines(st, from, 0))
  );

  // ---- an optional trigger with no legal target: dropped before its "may" question (Kaleido-Heart, no foe main summon)
  st = game();
  const k = add(st, '55_tearlaments_kaleido_heart', 0, 'extra');
  from = st.events.length;
  Engine.run(['castFree', v([k]), 'both'], { state: st, controller: 0, choose: (w, o, n) => o.slice(0, n) });
  let asked = false;
  Turn.flow(st);
  for (let i = 0; i < 40 && (st.choice || st.stack.length); i++)
    if (st.choice) {
      if ((st.choice.about || {}).kind === 'may') asked = true;
      go(st, st.choice.player, 'answer', { ids: st.choice.options.slice(0, Math.max(st.choice.min || 0, 1)) });
    } else go(st, st.turn.priority, 'pass');
  eq('may + no target: Kaleido-Heart entered', st.objs[k].place.at, 'board');
  eq('may + no target: no "may" question', asked, false);
  check(
    'may + no target: dropped, the log says why',
    has(lines(st, from, 0), /^Trigger of Tearlaments Kaleido-Heart \(Kaleido Tide\) not used: no legal target$/),
    JSON.stringify(lines(st, from, 0))
  );
  // with a target it still asks
  st = game();
  Board.summon(Engine.ctx({ state: st, controller: 1 }), 'pup', 1, 1, 'z1f1', 'main');
  st.pending = [];
  const k2 = add(st, '55_tearlaments_kaleido_heart', 0, 'extra');
  Engine.run(['castFree', v([k2]), 'both'], { state: st, controller: 0, choose: (w, o, n) => o.slice(0, n) });
  asked = false;
  Turn.flow(st);
  for (let i = 0; i < 40 && (st.choice || st.stack.length); i++)
    if (st.choice) {
      if ((st.choice.about || {}).kind === 'may') asked = true;
      go(st, st.choice.player, 'answer', { ids: st.choice.options.slice(0, Math.max(st.choice.min || 0, 1)) });
    } else go(st, st.turn.priority, 'pass');
  eq('may + a target: the "may" question is still asked', asked, true);

  // ---- whose deck is shuffled (every shuffle read "your foe's deck")
  st = game();
  from = st.events.length;
  go(st, 0, 'cast', { card: add(st, 'shuffler', 0, 'hand') });
  settle(st);
  check('shuffle: the foe’s deck, as P1 sees it', lines(st, from, 0).includes("your foe's deck is shuffled"));
  check('shuffle: the same shuffle, as P2 sees it', lines(st, from, 1).includes('your deck is shuffled'));
});
