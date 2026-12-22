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
      'forPicked',
      'me',
      ['filter', ['cards', me, 'deck'], ['hasType', ['it'], 'Trap']],
      num(1),
      ['move', ['it'], 'hand'],
      'Add a Trap card from your deck to your hand',
    ],
  ]);
  const plain = spell('plain', 'Plain', [
    [
      'forPicked',
      'me',
      ['filter', ['cards', me, 'deck'], ['hasType', ['it'], 'Trap']],
      num(1),
      ['move', ['it'], 'hand'],
    ],
  ]);
  const aimer = spell('aimer', 'Aimer', [
    ['dealDamage', ['target', 'me', ['summons', 'foe', 'main'], num(1), 'required'], num(5), 'normal'],
  ]);
  const miller = spell('miller', 'Miller', [['mill', me, num(3)]]);
  const shuffler = spell('shuffler', 'Shuffler', [['shuffle', foe]]);
  // a then that stops at a pure check (Merrli's fusion: "this card is in a GY" after Merrli was used as a material elsewhere)
  const gate = spell('gate', 'Gate', [['then', ['isIn', ['self'], 'gy'], ['draw', me, num(1)]]]);
  const bar = spell('bar', 'Bar', [
    ['then', ['greaterThan', ['count', ['cards', me, 'gy']], num(99)], ['draw', me, num(1)]],
  ]);
  const looper = spell('looper', 'Looper', [
    ['loop', ['then', ['greaterThan', ['count', ['cards', me, 'gy']], num(99)], ['draw', me, num(1)]]],
  ]);
  const dump = spell('dump', 'Dump', [['move', ['cards', me, 'hand'], 'gy']]);
  const act = spell('act', 'Act', [['then', ['move', ['cards', me, 'exile'], 'gy'], ['draw', me, num(1)]]]);
  const pup = card('pup', 'summonUnit', { name: 'Pup', summonPower: 1, summonHp: 1 });
  const able = (name, effect, more) =>
    Object.assign(C.newSpell('activate', 'summonUnit'), { name, effect, speed: 'Fast' }, more);
  const keeper = card('keeper', 'summonUnit', {
    name: 'Keeper',
    summonPower: 1,
    summonHp: 1,
    activate: [able('Hold', [['draw', me, num(1)]]), able('', [['draw', me, num(2)]])],
  });
  const spellpicker = spell('spellpicker', 'Spell Picker', [
    [
      'forPicked',
      'me',
      ['spellsOfKind', ['cards', foe, 'gy'], 'activate'],
      num(1),
      ['gainLife', me, num(1)],
      'Pick a spell',
    ],
  ]);
  const pusher = card('pusher', 'summonUnit', {
    name: 'Pusher',
    summonPower: 1,
    summonHp: 1,
    activate: [
      able('Push', [['gainLife', me, num(1)]], {
        cost: [['forPicked', 'me', ['stackObjects', 'any'], num(1), ['gainLife', me, num(1)], 'Pick from the stack']],
      }),
    ],
  });
  const pool = EngineLoader.load(
    Kit.pool(
      EngineCards.all().concat([
        filler,
        seeker,
        plain,
        aimer,
        miller,
        shuffler,
        gate,
        bar,
        act,
        dump,
        looper,
        pup,
        keeper,
        spellpicker,
        pusher,
      ])
    )
  );
  eq('log notes: the fixture loads', pool.errors, []);
  const none = { opp: {}, own: {} };
  // the test hero (tests/avatar-kit.js); cfg: the debug draw options (a rule draw at turn start, the Draw action)
  const game = (n = 10, cfg) => {
    const st = Board.newState(pool.cards, Kit.cfg(Object.assign({ stops: [none, none] }, cfg)));
    for (const p of [0, 1]) for (let i = 0; i < n; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    Kit.toMain(st);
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

  // ---- how the cards were drawn (owner: the bot drew 3 times in one turn): the debug rule draw at turn start and the debug Draw
  // action (owner 2026-12-18 R8: no draw step or Draw action in a real game), and a spell's draw
  const DEBUG = { drawPhase: 1, drawAction: 2 };
  st = game(10, DEBUG);
  Kit.endTurn(st, 0);
  from = st.events.length;
  Kit.endTurn(st, 1); // P1's turn 3: the rule draw draws 1
  let l = lines(st, from, 0);
  check('draw: the rule draw says so', l.includes('You draw 1 card (draw step)'), JSON.stringify(l));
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

  // ---- an empty deck: the Draw action and the rule draw say nothing came; a mill says it ran short
  st = game(10, DEBUG);
  for (const id of st.deck[0].slice()) Board.move({ state: st, controller: 0 }, id, 'exile');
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
    lines(st, from, 0).includes('Seeker finds nothing ("Add a Trap card from your deck to your hand")'),
    JSON.stringify(lines(st, from, 0))
  );
  check(
    'found nothing: a written text: the foe gets the same card text, in quotes (owner 2026-12-17)',
    lines(st, from, 1).includes('Seeker finds nothing ("Add a Trap card from your deck to your hand")'),
    JSON.stringify(lines(st, from, 1))
  );
  eq('found nothing: once per node', st.events.slice(from).filter(e => e.type === 'foundNothing').length, 1);
  // no written text: generated wording, from each seat's side, no quotes
  st = game();
  from = st.events.length;
  go(st, 0, 'cast', { card: add(st, 'plain', 0, 'hand') });
  settle(st);
  check(
    'found nothing: generated wording from each side',
    has(lines(st, from, 0), /^Plain finds nothing \([^"].* your deck/) &&
      has(lines(st, from, 1), /^Plain finds nothing \([^"].* your foe's deck/),
    JSON.stringify([lines(st, from, 0), lines(st, from, 1)])
  );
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
  Engine.run(['castCards', v([k]), 'both'], { state: st, controller: 0, choose: (w, o, n) => o.slice(0, n) });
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
  Engine.run(['castCards', v([k2]), 'both'], { state: st, controller: 0, choose: (w, o, n) => o.slice(0, n) });
  asked = false;
  Turn.flow(st);
  for (let i = 0; i < 40 && (st.choice || st.stack.length); i++)
    if (st.choice) {
      if ((st.choice.about || {}).kind === 'may') asked = true;
      go(st, st.choice.player, 'answer', { ids: st.choice.options.slice(0, Math.max(st.choice.min || 0, 1)) });
    } else go(st, st.turn.priority, 'pass');
  eq('may + a target: the "may" question is still asked', asked, true);

  // ---- a then stopped by a pure check says so (owner 2026-12-17), with where "this card" is when the check reads it
  st = game();
  from = st.events.length;
  go(st, 0, 'cast', { card: add(st, 'bar', 0, 'hand') });
  settle(st);
  check(
    'check: a failed pure check is logged, worded from the controller’s side',
    lines(st, from, 0).includes('Bar does nothing (not met: the number of cards in your GY is greater than 99)'),
    JSON.stringify(lines(st, from, 0))
  );
  check(
    'check: the foe gets it from their side',
    lines(st, from, 1).includes("Bar does nothing (not met: the number of cards in your foe's GY is greater than 99)"),
    JSON.stringify(lines(st, from, 1))
  );
  st = game();
  from = st.events.length;
  go(st, 0, 'cast', { card: add(st, 'gate', 0, 'hand') });
  settle(st);
  check(
    'check: one reading this card says where it is',
    has(lines(st, from, 0), /^Gate does nothing \(not met: this card is in a GY\); this card is on the stack now$/),
    JSON.stringify(lines(st, from, 0))
  );
  st = game();
  from = st.events.length;
  go(st, 0, 'cast', { card: add(st, 'act', 0, 'hand') });
  settle(st);
  eq(
    'check: a failed action step stays silent ("if you do")',
    st.events.slice(from).filter(e => e.type === 'foundNothing').length,
    0
  );

  st = game();
  from = st.events.length;
  go(st, 0, 'cast', { card: add(st, 'looper', 0, 'hand') });
  settle(st);
  eq(
    'check: inside a loop a failed check is how the loop ends (L4): no note',
    st.events.slice(from).filter(e => e.type === 'foundNothing').length,
    0
  );
  // the playtest case: Merrli's fusion trigger waits on the stack, Merrli leaves the GY (used as a material elsewhere), the trigger
  // resolves: the log says why nothing happened and where Merrli is
  st = game();
  for (const id of st.hand[0].slice()) Board.move({ state: st, controller: 0 }, id, 'gy');
  const merrli = add(st, '52_tearlaments_merrli', 0, 'hand');
  add(st, '79_predaplant_dragostapelia', 0, 'extra');
  go(st, 0, 'cast', { card: add(st, 'dump', 0, 'hand') });
  go(st, 1, 'pass');
  go(st, 0, 'pass'); // Dump resolves: Merrli hand -> GY by a spell, its fusion trigger goes on the stack
  for (let i = 0; i < 5 && st.choice; i++)
    go(st, st.choice.player, 'answer', {
      ids: st.choice.options.includes('yes') ? ['yes'] : st.choice.options.slice(0, 1),
    });
  eq('merrli: its fusion trigger is on the stack', st.stack.length, 1);
  Board.move({ state: st, controller: 0 }, merrli, 'deck'); // used as a material by another fusion
  from = st.events.length;
  settle(st);
  check(
    'merrli: the log says the fusion did nothing and where Merrli went',
    lines(st, from, 0).includes(
      'Tearlaments Merrli: Tearlaments Fusion does nothing (not met: this card is in a GY); this card is in your deck now'
    ),
    JSON.stringify(lines(st, from, 0))
  );

  // ---- whose deck is shuffled (every shuffle read "your foe's deck")
  st = game();
  from = st.events.length;
  go(st, 0, 'cast', { card: add(st, 'shuffler', 0, 'hand') });
  settle(st);
  check('shuffle: the foe’s deck, as P1 sees it', lines(st, from, 0).includes("your foe's deck is shuffled"));
  check('shuffle: the same shuffle, as P2 sees it', lines(st, from, 1).includes('your deck is shuffled'));

  // ---- picks without an object of their own (fuzz seeds 7306 / 7319, owner 2026-12-22): a spell reads by its name, not by its place
  // in the card's file; something this same step put on the stack (it is gone again while the question waits) by its own name
  st = game();
  Board.addCard(st, 'keeper', 1, 'gy');
  const toAsk = () => {
    for (let i = 0; i < 20 && st.stack.length && !st.choice; i++) go(st, st.turn.priority, 'pass');
  };
  const sayAll = () => st.events.filter(e => e.type === 'answer').slice(-1)[0].say;
  go(st, 0, 'cast', { card: add(st, 'spellpicker', 0, 'hand') });
  toAsk();
  eq('spell pick: asked', st.choice && st.choice.options, ['keeper:activate:0', 'keeper:activate:1']);
  go(st, 0, 'answer', { ids: ['keeper:activate:0'] });
  eq('spell pick: by its name', sayAll()[0], 'You pick Keeper: Hold for Spell Picker');
  st = game();
  Board.addCard(st, 'keeper', 1, 'gy');
  go(st, 0, 'cast', { card: add(st, 'spellpicker', 0, 'hand') });
  toAsk();
  go(st, 0, 'answer', { ids: ['keeper:activate:1'] });
  eq('spell pick: one without a name', sayAll()[0], 'You pick Keeper: ability for Spell Picker');
  st = game();
  const c0 = Board.summon(
    Engine.ctx({ state: st, controller: 0 }),
    'pusher',
    0,
    0,
    Board.zoneKey(0, 'front', 0),
    'main'
  );
  Turn.flow(st);
  go(st, 0, 'cast', { card: add(st, 'filler', 0, 'hand') }); // something else to pick, so the question is asked
  go(st, 1, 'pass');
  eq('stack pick: the activation asks', [go(st, 0, 'activate', { obj: c0, i: 0 }), !!st.choice], [null, true]);
  const gone = ((st.choice || {}).options || []).filter(x => !st.objs[x]);
  eq('stack pick: the ability is on the stack only while the step runs', gone.length, 1);
  go(st, 0, 'answer', { ids: gone });
  eq('stack pick: by its name', sayAll().slice(0, 2), [
    'You pick Pusher: Push for Pusher',
    'Your foe picks Pusher: Push for Pusher',
  ]);
});
