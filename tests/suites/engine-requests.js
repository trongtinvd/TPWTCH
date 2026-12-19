// engine-requests.js - engine: strict requests (owner 2026-12-10, Docs/ARCHITECTURE.md "Engine, manager, client"). A request
// says everything it means (no missing, extra or wrong-typed field); an illegal one is refused with a code and changes nothing; a
// cast goes in steps (cast, then one answer per question); cancel, surrender, leave, the end of the game.
Tests.add('engine-requests', () => {
  const { eq } = Tests.ctx;
  const card = (id, frame, more) => {
    const c = NodeCatalog.setFrame(NodeCatalog.emptyCard(), frame);
    c.id = id;
    c.name = id;
    return Object.assign(c, more);
  };
  const me = ['player', 'me'],
    foe = ['player', 'foe'],
    num = x => ['value', x];
  const spell = (id, effect, more) => {
    const c = card(id, 'spell', { spellHp: 0 });
    Object.assign(c.defaultSpell, { speed: 'Quick', effect }, more);
    return c;
  };
  const aimAt = (n, need) => ['target', 'me', ['summons', 'foe', 'board', 'main'], num(n), need];
  const hit = t => [['dealDamage', t, num(5), 'normal']];
  const fromHand = who => [['move', ['pick', who, ['cards', ['player', who], 'hand'], num(1)], 'gy']];
  const cards = [
    spell('filler', [['draw', me, num(1)]]),
    spell('aim', hit(aimAt(1, 'required'))),
    spell('aim2', hit(aimAt(2, 'required'))),
    spell('maybe', hit(aimAt(2, 'optional'))),
    spell('toss', [['draw', me, num(1)]], { cost: [['discard', me, num(1)]] }), // a question for the cost
    spell('both', hit(aimAt(1, 'required')), { cost: [['discard', me, num(1)]] }), // a target, then a cost
    spell('loot', [['draw', me, num(1)]], {
      cost: [
        ['draw', me, num(1)],
        ['discard', me, num(1)],
      ],
    }), // the cost draws first
    spell('spy', [['move', ['target', 'me', ['cards', foe, 'hand'], num(1), 'required'], 'gy']]), // shows the foe's hand
    spell('tax', [['draw', me, num(1)]], {
      cost: [
        ['discard', foe, num(1)],
        ['discard', me, num(1)],
      ],
    }), // the foe answers first
    spell('two', fromHand('me').concat(fromHand('me'))), // two questions at resolution
    spell('hurt', [['payLife', me, num(99)]]),
    card('grunt', 'summonUnit', { summonPower: 1, summonHp: 2 }),
  ];
  const pool = EngineLoader.load(cards);
  eq('requests fixture: loads', pool.errors, []);
  const none = { opp: {}, own: {} };
  const game = (hand0, hand1, units) => {
    const st = Board.newState(pool.cards, { stops: [none, none] });
    for (const p of [0, 1]) for (let i = 0; i < 12; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    for (const p of [0, 1]) for (const id of st.hand[p].slice()) Board.move({ state: st, controller: p }, id, 'gy');
    const ids = [hand0, hand1 || []].map((h, p) => h.map(id => Board.addCard(st, id, p, 'hand')));
    const us = Array.from({ length: units || 0 }, (_, i) =>
      Board.summon(Engine.ctx({ state: st, controller: 1 }), 'grunt', 1, 1, 'z1f' + i, 'main')
    );
    return [st, ids, us];
  };
  const go = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));
  const hash = st => Replay.hash(st);
  const at = (st, id) => Board.placeName(st.objs[id].place);
  // every request refused with that code, the state untouched
  const refused = (name, st, p, list) => {
    const h = hash(st);
    eq(
      name,
      list.map(([cmd]) => Turn.act(st, p, cmd)),
      list.map(x => x[1])
    );
    eq(name + ': nothing changed', hash(st), h);
  };

  // ---- the shape: every field given, no other field, the right type
  let [st, ids, u] = game(['aim', 'filler'], [], 2);
  const [aim, fill] = ids[0];
  refused('shape', st, 0, [
    [null, 'command'],
    ['pass', 'command'],
    [{ t: 'fly' }, 'command'],
    [{ t: 'toString' }, 'command'],
    [{ t: 'cast' }, 'shape'],
    [{ t: 'cast', card: 5 }, 'shape'],
    [{ t: 'cast', card: aim, answers: [[u[0]]] }, 'shape'], // answers are requests of their own (owner 2026-12-10)
    [{ t: 'pass', card: aim }, 'shape'],
    [{ t: 'activate', obj: u[0] }, 'shape'],
    [{ t: 'activate', obj: u[0], i: 0.5 }, 'shape'],
    [{ t: 'attack' }, 'shape'],
    [{ t: 'setStop', role: 'opp', kind: 'end' }, 'shape'],
    [{ t: 'answer' }, 'shape'],
    [{ t: 'cast', card: 'c999' }, 'card'],
    [{ t: 'cancel' }, 'choice'],
  ]);
  refused('player: only 0 and 1', st, 2, [[{ t: 'surrender' }, 'player']]);

  // ---- answers: exactly what was asked
  eq(
    'answer: the cast is approved and asks for its target',
    [go(st, 0, 'cast', { card: aim }), st.choice.min, st.choice.n],
    [null, 1, 1]
  );
  refused('answer', st, 0, [
    [{ t: 'answer', ids: 'x' }, 'shape'],
    [{ t: 'answer', ids: [] }, 'answerCount'],
    [{ t: 'answer', ids: u }, 'answerCount'],
    [{ t: 'answer', ids: ['garbage'] }, 'answerOption'],
    [{ t: 'answer', ids: [fill] }, 'answerOption'],
  ]);
  eq(
    'answer: a legal one goes through',
    [go(st, 0, 'answer', { ids: [u[1]] }), st.objs[aim].stackObj.decl],
    [null, [[u[1]]]]
  );
  [st, ids, u] = game(['aim2'], [], 3);
  go(st, 0, 'cast', { card: ids[0][0] });
  refused('answer: two targets', st, 0, [
    [{ t: 'answer', ids: [u[0]] }, 'answerCount'],
    [{ t: 'answer', ids: [u[0], u[0]] }, 'answerTwice'],
  ]);
  [st, ids, u] = game(['maybe'], [], 3);
  go(st, 0, 'cast', { card: ids[0][0] });
  eq('answer: optional targets, 0 up to n', [st.choice.min, st.choice.n], [0, 2]);
  eq('answer: none of the optional targets', [go(st, 0, 'answer', { ids: [] }), at(st, ids[0][0])], [null, 'stack']);

  // ---- the steps of a cast: cast, target, cost, then the questions at resolution, one request each
  [st, ids, u] = game(['both', 'filler', 'filler'], [], 2);
  eq('steps: cast', [go(st, 0, 'cast', { card: ids[0][0] }), st.choice.options], [null, u]);
  eq('steps: target', [go(st, 0, 'answer', { ids: [u[0]] }), st.choice.options], [null, ids[0].slice(1)]);
  eq(
    'steps: cost, then it is on the stack',
    [go(st, 0, 'answer', { ids: [ids[0][1]] }), st.choice, st.stack, at(st, ids[0][1])],
    [null, null, [ids[0][0]], 'gy']
  );
  [st, ids] = game(['two', 'filler', 'filler', 'filler']);
  go(st, 0, 'cast', { card: ids[0][0] });
  go(st, 1, 'pass');
  go(st, 0, 'pass');
  eq('steps: the first question at resolution', st.choice.options.length, 3);
  eq('steps: no cancel at resolution', go(st, 0, 'cancel'), 'cancel');
  go(st, 0, 'answer', { ids: [ids[0][1]] });
  eq('steps: the second question', st.choice.options, ids[0].slice(2));
  eq(
    'steps: done',
    [go(st, 0, 'answer', { ids: [ids[0][2]] }), st.choice, st.stack, st.hand[0]],
    [null, null, [], [ids[0][3]]]
  );

  // ---- cancel: the caster takes the cast back while it still asks, nothing paid
  [st, ids, u] = game(['both', 'filler', 'filler'], [], 2);
  const turn0 = JSON.stringify(st.turn);
  go(st, 0, 'cast', { card: ids[0][0] });
  go(st, 0, 'answer', { ids: [u[0]] });
  eq(
    'cancel: shown to the caster',
    [EngineView.see(st, 0).choice.cancel, EngineView.see(st, 1).choice],
    [true, { player: 0, waiting: true }]
  );
  eq('cancel: not by the foe', go(st, 1, 'cancel'), 'choice');
  const cv = EngineView.see(st, 0);
  eq(
    'cancel: the button names what it takes back (owner 2026-12-19)',
    [cv.choice.cancelName, EngineClient.cancelLabel(cv.choice)],
    [Board.label(st.objs[ids[0][0]]), 'Cancel ' + Board.label(st.objs[ids[0][0]])]
  );
  eq(
    'cancel: as before the cast',
    [go(st, 0, 'cancel'), st.choice, st.stack, st.hand[0], JSON.stringify(st.turn)],
    [null, null, [], ids[0], turn0]
  );
  const cl = LogWords.line(EngineEvents.forSeat(st, st.events[st.events.length - 1], 0), 0);
  eq(
    'cancel: the log says what is still on the stack',
    cl,
    'You cancel ' + Board.label(st.objs[ids[0][0]]) + '; the stack is empty'
  );
  eq('cancel: it can be cast again', [go(st, 0, 'cast', { card: ids[0][0] }), !!st.choice], [null, true]);
  // not once the cast showed something hidden (a free look) or the foe answered for it
  const locked = (name, hand0, hand1) => {
    const [s, i] = game(hand0, hand1);
    go(s, 0, 'cast', { card: i[0][0] });
    if (s.choice.player === 1) {
      eq(name + ': not while the foe answers', go(s, 0, 'cancel'), 'choice');
      go(s, 1, 'answer', { ids: [s.choice.options[0]] });
    }
    eq(
      name + ': no cancel',
      [s.choice.player, go(s, 0, 'cancel'), EngineView.see(s, 0).choice.cancel],
      [0, 'cancel', false]
    );
  };
  locked('cancel after a draw', ['loot', 'filler']);
  locked("cancel after seeing the foe's hand", ['spy'], ['filler', 'filler']);
  locked('cancel after the foe answered', ['tax', 'filler', 'filler'], ['filler', 'filler']);

  // ---- the end: surrender and leave any time; then every command is refused until both continue
  [st, ids, u] = game(['aim'], [], 2);
  go(st, 0, 'cast', { card: ids[0][0] });
  eq(
    'surrender: during a choice, by either player',
    [go(st, 1, 'surrender'), st.result],
    [null, { winner: 0, why: 'surrender' }]
  );
  eq('end: an event says so', st.events[st.events.length - 1].type, 'gameOver');
  refused('end: over', st, 0, [
    [{ t: 'answer', ids: [u[0]] }, 'over'],
    [{ t: 'surrender' }, 'over'],
    [{ t: 'cancel' }, 'over'],
  ]);
  eq(
    'continue: one player is not enough',
    [go(st, 0, 'continue'), go(st, 0, 'answer', { ids: [u[0]] }), go(st, 0, 'continue')],
    [null, 'over', 'over']
  );
  eq(
    'continue: both = the same game goes on, the result stays',
    [go(st, 1, 'continue'), go(st, 0, 'answer', { ids: [u[0]] }), st.result.why],
    [null, null, 'surrender']
  );
  eq('continue: the decided game is not decided again', [go(st, 1, 'surrender'), st.result.winner], ['over', 0]);
  [st] = game([]);
  eq('continue: only after the end', go(st, 0, 'continue'), 'result');
  eq('leave', [go(st, 0, 'leave'), st.result], [null, { winner: 1, why: 'left' }]);
  [st, ids] = game(['hurt']);
  go(st, 0, 'cast', { card: ids[0][0] });
  go(st, 1, 'pass');
  go(st, 0, 'pass');
  eq(
    'life: the end by life says so too',
    [st.result, st.events.filter(e => e.type === 'gameOver').length, go(st, 0, 'activate', { obj: 'player', i: 1 })],
    [{ winner: 1, why: 'life' }, 1, 'over']
  );
});
