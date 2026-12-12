// engine-narrate.js - js/engine/narrate.js: events as lines, per seat (only what that seat may see) or all (a debug trace); the
// choice event says what it is about (owner 2026-12-12: the log was inadequate for debugging)
Tests.add('engine-narrate', () => {
  const { eq, check } = Tests.ctx;
  const pool = EngineLoader.load(EngineCards.all());
  const none = { opp: {}, own: {} };
  const game = (hand0, hand1) => {
    const st = Board.newState(pool.cards, { stops: [none, none] });
    for (const p of [0, 1]) for (let i = 0; i < 8; i++) Board.addCard(st, '2_heal', p, 'deck');
    Turn.begin(st);
    for (const p of [0, 1]) for (const id of st.hand[p].slice()) Board.move({ state: st, controller: p }, id, 'gy');
    for (const p of [0, 1]) Engine.run(['gainAP', ['player', 'me'], ['value', 4]], { state: st, controller: p });
    const ids = [hand0 || [], hand1 || []].map((h, p) => h.map(id => Board.addCard(st, id, p, 'hand')));
    return [st, ids];
  };
  const go = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));
  const N = EngineNarrate;

  let [st, ids] = game(['2_heal']);
  let from = st.events.length;
  go(st, 0, 'cast', { card: ids[0][0] });
  eq(
    "narrate: a cast, in each seat's words and for a trace",
    [N.events(st, from, 0), N.events(st, from, 1), N.events(st, from)],
    [['You cast Heal'], ['Your foe casts Heal'], ['P1 casts Heal']]
  );
  from = st.events.length;
  go(st, 1, 'pass');
  go(st, 0, 'pass');
  const res = N.events(st, from, 1);
  check(
    'narrate: passes and the resolution',
    res.includes('You pass') && res.includes('Heal resolves'),
    JSON.stringify(res)
  );
  check(
    'narrate: the card goes to the GY',
    res.includes("Heal: the stack → your foe's GY (resolve)"),
    JSON.stringify(res)
  );

  // a draw: the owner sees the card, the foe a hidden card
  [st, ids] = game();
  from = st.events.length;
  go(st, 0, 'draw');
  const mine = N.events(st, from, 0),
    theirs = N.events(st, from, 1);
  check(
    'narrate: your draw names the card',
    mine.some(l => /^Heal: your deck → your hand/.test(l)),
    JSON.stringify(mine)
  );
  check(
    "narrate: the foe's draw is a hidden card",
    theirs.some(l => /^a hidden card: your foe's deck → your foe's hand/.test(l)),
    JSON.stringify(theirs)
  );
  check('narrate: the action point spent', mine.includes('You spend an action point (draw)'), JSON.stringify(mine));

  // a choice says what it is about; an ability by its card and name; a failed activation says why
  [st, ids] = game(['5_throwing_bandages']);
  const arch = Board.summon(Engine.ctx({ state: st, controller: 1 }), '4_archer', 1, 1, 'z1f2', 'main');
  Board.summon(Engine.ctx({ state: st, controller: 1 }), '4_archer', 1, 1, 'z1f3', 'main');
  Turn.flow(st);
  from = st.events.length;
  go(st, 0, 'cast', { card: ids[0][0] });
  const asked = N.events(st, from, 0).find(l => / asked/.test(l));
  check(
    'narrate: a question names what asks (the card being cast)',
    /^You are asked .*for Throwing Bandages: pick 1$/.test(asked || ''),
    asked
  );
  check(
    'narrate: the foe does not see the card in the question while it is still in the hand',
    !N.events(st, from, 1).some(l => /Throwing/.test(l)),
    JSON.stringify(N.events(st, from, 1))
  );
  eq(
    'narrate: an ability on the stack is "card: spell name"',
    (() => {
      const a = Board.addAbility(
        Engine.ctx({ state: st, controller: 1 }),
        arch,
        0,
        1,
        'ability',
        '4_archer:activate:0'
      );
      return N.line(st, { type: 'activate', what: a, player: 1 }, null);
    })(),
    'P2 activates Archer: ' + pool.cards['4_archer'].activate[0].name
  );
  eq(
    'narrate: a failed activation says why',
    N.line(st, { type: 'castFailed', player: 1, kind: 'activate', card: arch, why: 'cost' }, 0),
    "your foe's activate of Archer failed and was undone: its cost cannot be paid"
  );
});
