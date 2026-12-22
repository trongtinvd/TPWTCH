// engine-narrate.js - js/engine/narrate.js: events as lines, per seat (only what that seat may see) or all (a debug trace); the
// choice event says what it is about (owner 2026-12-12: the log was inadequate for debugging)
Tests.add('engine-narrate', () => {
  const { eq, check } = Tests.ctx;
  const pool = EngineLoader.load(Kit.pool(EngineCards.all()));
  const none = { opp: {}, own: {} };
  const game = (hand0, hand1) => {
    const st = Board.newState(pool.cards, Kit.cfg({ stops: [none, none] })); // the test hero (tests/avatar-kit.js)
    for (const p of [0, 1]) for (let i = 0; i < 8; i++) Board.addCard(st, '2_heal', p, 'deck');
    Turn.begin(st);
    Kit.toMain(st);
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

  // a summon entering the board says where it came from (owner 2026-12-13); a Lesser Summon comes from nowhere
  [st, ids] = game(['4_archer']);
  const caster = ids[0][0];
  from = st.events.length;
  go(st, 0, 'cast', { card: caster });
  for (let i = 0; i < 20 && (st.choice || st.stack.length); i++)
    if (st.choice) go(st, st.choice.player, 'answer', { ids: st.choice.options.slice(0, st.choice.n) });
    else go(st, st.turn.priority, 'pass');
  const ent = N.events(st, from, 1).filter(l => /enters/.test(l));
  check(
    'narrate: a cast summon enters from the stack',
    ent.length === 1 && / enters .* from the stack$/.test(ent[0]),
    JSON.stringify(ent)
  );
  Board.move({ state: st, controller: 0 }, caster, 'gy');
  from = st.events.length;
  Engine.run(['move', ['$v', [caster]], 'board'], { state: st, controller: 0, choose: (w, o, k) => o.slice(0, k) });
  const rev = N.events(st, from, 0).filter(l => /enters/.test(l));
  check(
    'narrate: a revived summon enters from your GY',
    rev.length === 1 && / enters .* from your GY$/.test(rev[0]),
    JSON.stringify(rev)
  );

  // a draw (a spell's: there is no draw step or Draw action any more): the owner sees the card, the foe a hidden card
  [st, ids] = game();
  from = st.events.length;
  Engine.run(['draw', ['player', 'me'], ['value', 1]], { state: st, controller: 0 });
  Engine.run(['spendAP', ['player', 'me'], ['value', 1]], { state: st, controller: 0 });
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
  const spent = N.events(st, from, 0);
  check(
    'narrate: the action point spent',
    spent.some(l => /^You spend an action point/.test(l)),
    JSON.stringify(spent)
  );
  // a card both seats saw (in a GY) going into a deck is named for the foe too (owner 2026-12-14)
  const seenId = st.hand[0][0];
  Engine.run(['move', ['$v', [seenId]], 'gy'], { state: st, controller: 0 });
  from = st.events.length;
  Engine.run(['move', ['$v', [seenId]], 'deckBottom'], { state: st, controller: 0 });
  const back = N.events(st, from, 1);
  check(
    'narrate: a card from a GY into a deck is named for the foe',
    back.length === 1 && !/hidden/.test(back[0]) && /your foe's GY → your foe's deck/.test(back[0]),
    JSON.stringify(back)
  );

  // a choice says what it is about; an ability by its card and name; a failed activation says why
  [st, ids] = game(['5_throwing_bandages']);
  const arch = Board.summon(Engine.ctx({ state: st, controller: 1 }), '4_archer', 1, 1, 'z1f2', 'main');
  Board.summon(Engine.ctx({ state: st, controller: 1 }), '4_archer', 1, 1, 'z1f3', 'main');
  Turn.flow(st);
  from = st.events.length;
  go(st, 0, 'cast', { card: ids[0][0] });
  const asked = N.events(st, from, 0).find(l => / asked/.test(l));
  check(
    'narrate: a question names what asks (the card being cast) and what it is for (owner 2026-12-17: its prompt)',
    /^You are asked \(target\) for Throwing Bandages: Choose a main summon to remove 7 damage from$/.test(asked || ''),
    asked
  );
  check(
    'narrate: the other seat reads only how many (the prompt is in the chooser’s words)',
    N.events(st, from, 1).some(l => /^Your foe is asked \(target\).*: pick 1$/.test(l)),
    N.events(st, from, 1).join(' / ')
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

  // ======== owner 2026-12-15: answers worded when answered (what they answer, the picks as each seat saw them then); damage and
  // life with the HP left; a card from your own hand is named in your own log ========
  [st, ids] = game(['5_throwing_bandages']);
  const a1 = Board.summon(Engine.ctx({ state: st, controller: 1 }), '4_archer', 1, 1, 'z1f2', 'main');
  Board.summon(Engine.ctx({ state: st, controller: 1 }), '4_archer', 1, 1, 'z1f3', 'main');
  Turn.flow(st);
  go(st, 0, 'cast', { card: ids[0][0] });
  from = st.events.length;
  go(st, 0, 'answer', { ids: [a1] });
  eq(
    'narrate: a target answer says what it targets and for what; the foe does not learn the card in the hand',
    [N.events(st, from, 0)[0], N.events(st, from, 1)[0]],
    ['You target Archer for Throwing Bandages', 'Your foe targets Archer for a hidden card']
  );
  // picks from a hand: yours by name (and where), the foe's as "a card from your foe's hand"
  const toss = Object.assign(NodeCatalog.setFrame(NodeCatalog.emptyCard(), 'spell'), {
    id: 'toss',
    name: 'Toss',
    spellHp: 0,
  });
  toss.defaultSpell.effect = [['discard', ['player', 'me'], ['value', 1]]];
  const pool2 = EngineLoader.load(EngineCards.all().concat([toss]));
  st = Board.newState(pool2.cards, { stops: [none, none] });
  for (const p of [0, 1]) for (let i = 0; i < 8; i++) Board.addCard(st, '2_heal', p, 'deck');
  Turn.begin(st);
  for (const p of [0, 1]) for (const id of st.hand[p].slice()) Board.move({ state: st, controller: p }, id, 'gy');
  const tc = Board.addCard(st, 'toss', 0, 'hand'),
    h1 = Board.addCard(st, '4_archer', 0, 'hand');
  Board.addCard(st, '2_heal', 0, 'hand');
  go(st, 0, 'cast', { card: tc });
  go(st, 1, 'pass');
  go(st, 0, 'pass');
  from = st.events.length;
  go(st, 0, 'answer', { ids: [h1] });
  eq(
    'narrate: a pick from your hand: named, with where it was; the foe: a card from your hand',
    [N.events(st, from, 0)[0], N.events(st, from, 1)[0]],
    ['You pick Archer (your hand) for Toss', "Your foe picks a card from your foe's hand for Toss"]
  );
  const own = Board.addCard(st, '4_archer', 0, 'hand');
  from = st.events.length;
  Engine.run(['move', ['$v', [own]], 'deckBottom'], { state: st, controller: 0 });
  eq(
    'narrate: your own hand card going into your deck is named for you, hidden for the foe',
    [N.events(st, from, 0)[0], N.events(st, from, 1)[0]],
    ['Archer: your hand → your deck (effect)', "a hidden card: your foe's hand → your foe's deck (effect)"]
  );
  from = st.events.length;
  Engine.run(['dealDamage', ['player', 'foe'], ['value', 3], 'normal'], { state: st, controller: 0 });
  Engine.run(['payLife', ['player', 'me'], ['value', 2]], { state: st, controller: 0 });
  Engine.run(['gainLife', ['player', 'me'], ['value', 1]], { state: st, controller: 0 });
  eq('narrate: damage, paid and gained life with the HP before and after', N.events(st, from, 0), [
    'Your foe takes 3 damage: 20 → 17 HP',
    'You pay 2 life: 20 → 18 HP',
    'You gain 1 life: 18 → 19 HP',
  ]);
});
