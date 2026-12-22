// engine-stack.js - engine, stage 10b (Stack): cast and activate, stack objects, stack HP (damageStack), resolve, choices
// mid-spell (replay with answers) (Docs/RULES.md "Stack", owner rulings 2026-12-05). Played with the test hero (tests/avatar-kit.js:
// its Value spell gives 1 point, its Passing spell ends the turn).
Tests.add('engine-stack', () => {
  const { eq, check } = Tests.ctx;
  const card = (id, frame, more) => {
    const c = NodeCatalog.setFrame(NodeCatalog.emptyCard(), frame);
    c.id = id;
    c.name = id;
    return Object.assign(c, more);
  };
  const me = ['player', 'me'],
    foe = ['player', 'foe'],
    num = x => ['value', x];
  const spell = (id, speed, hp, effect, more) => {
    const c = card(id, 'spell', { spellHp: hp });
    Object.assign(c.defaultSpell, { speed, effect }, more);
    return c;
  };
  const under = ['nthOldest', ['stackObjects', 'any'], ['subtract', ['stackPos', ['self']], num(1)]]; // the object right below this one
  const act = (speed, hp, effect, more) =>
    Object.assign(
      {
        name: '',
        kind: 'activate',
        speed,
        hp,
        oncePerTurn: false,
        cond: null,
        cost: [],
        params: [],
        effect,
        in: ['board'],
      },
      more
    );
  const grunt = card('grunt', 'summonUnit', { summonPower: 1, summonHp: 2 });
  grunt.activate = [
    act('Slow', 1, [['dealDamage', foe, num(2), 'normal']], { oncePerTurn: true }),
    act('Fast', 0, [['gainLife', me, num(1)]]),
  ];
  const cards = [
    spell('filler', 'Slow', 1, [['draw', me, num(1)]]),
    spell('slow', 'Slow', 1, [['draw', me, num(1)]]),
    spell('zap', 'Quick', 0, [['dealDamage', foe, num(1), 'normal']]),
    spell('bolt', 'Quick', 0, [['damageStack', under, num(3)]]),
    spell('tap', 'Quick', 0, [['damageStack', under, num(1)]]),
    spell('last', 'Quick', 0, [['draw', me, num(1)]], { cond: ['equal', ['count', ['cards', me, 'hand']], num(0)] }),
    spell('pay', 'Slow', 1, [['draw', me, num(2)]], { cost: [['payLife', me, num(3)]] }),
    spell('aim', 'Quick', 0, [
      ['dealDamage', ['target', 'me', ['summons', 'foe', 'main'], num(1), 'required'], num(5), 'normal'],
    ]),
    spell('pick', 'Quick', 0, [['move', ['pick', 'me', ['cards', me, 'hand'], num(1)], 'gy']]),
    spell('back', 'Quick', 0, [['move', ['self'], 'hand']]),
    // fuzz seed 7: a choice first, then a cost that cannot be paid (discard 9)
    spell(
      'greedy',
      'Quick',
      0,
      [['dealDamage', ['target', 'me', ['summons', 'foe', 'main'], num(1), 'required'], num(1), 'normal']],
      {
        cost: [['discard', me, num(9)]],
      }
    ),
    // its cost works for a target in column 2, not in column 1 (paying 0 is not paying)
    spell('picky', 'Quick', 0, [['dealDamage', ['param', 't'], num(1), 'normal']], {
      params: [{ name: 't', value: ['target', 'me', ['summons', 'foe', 'main'], num(1), 'required'] }],
      cost: [['payLife', me, ['subtract', ['column', ['param', 't']], num(1)]]],
    }),
    grunt,
  ];
  const pool = EngineLoader.load(Kit.pool(cards));
  eq('stack fixture: loads', pool.errors, []);
  const none = { opp: {}, own: {} };
  // a begun game (decks of fillers, no stops unless given); hands hold only the cards given (the opening hand goes to the GY)
  const game = (hand0, hand1, cfg) => {
    const st = Board.newState(pool.cards, Kit.cfg(Object.assign({ stops: [none, none] }, cfg)));
    for (const p of [0, 1]) for (let i = 0; i < 12; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    Kit.toMain(st); // the Value spell resolved: 1 point, the main phase
    for (const p of [0, 1]) for (const id of st.hand[p].slice()) Board.move({ state: st, controller: p }, id, 'gy');
    const ids = [hand0 || [], hand1 || []].map((h, p) => h.map(id => Board.addCard(st, id, p, 'hand')));
    return [st, ids];
  };
  const go = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));
  const cast = (st, p, id) => go(st, p, 'cast', { card: id });
  const pass2 = st => [go(st, st.turn.priority, 'pass'), go(st, st.turn.priority, 'pass')];
  const life = (st, p) => Engine.run(['life', ['$v', p]], { state: st });
  const hp = (st, id) => Engine.run(['stackHp', ['$v', id]], { state: st });
  const at = (st, id) => Board.placeName(st.objs[id].place);
  const unit = (st, p, zone) => Board.summon(Engine.ctx({ state: st, controller: p }), 'grunt', p, p, zone, 'main');
  const types = (st, from) => st.events.slice(from).map(e => e.type);
  const passing = (st, p) => go(st, p, 'activate', { obj: 'player', i: 1 }); // the player's Passing spell (Slow)

  // ---- cast a Slow spell
  let [st, [[slow, zap], [zap1, zap2]]] = game(['slow', 'zap'], ['zap', 'zap']);
  let from = st.events.length;
  eq('cast: a Slow spell in your main phase', cast(st, 0, slow), null);
  eq(
    'cast: the card is on the stack, controlled by the caster',
    [st.stack, at(st, slow), Board.ctl(st, slow)],
    [[slow], 'stack', 0]
  );
  eq(
    "cast: its controller's opponent gets priority first (owner 2026-12-05)",
    [st.turn.priority, st.turn.passes],
    [1, 0]
  );
  eq('cast: no action point spent (owner 2026-12-05: casting costs 0)', Turn.ap(st, 0), 1);
  check(
    'cast: moved as cast, then a cast event',
    st.events.slice(from).some(e => e.type === 'move' && e.as === 'cast') && types(st, from).includes('cast')
  );
  eq('cast: a Slow spell (here the Passing spell) needs an empty stack', passing(st, 0), 'priority');
  eq('cast: a Quick spell by the player holding priority', cast(st, 1, zap1), null);
  eq(
    "cast: the newest object is on top; priority to its controller's opponent",
    [st.stack, st.turn.priority],
    [[zap1, slow], 0]
  );
  eq('cast: a Quick spell without priority = illegal', cast(st, 1, zap2), 'priority');
  // ---- resolve
  eq('resolve: two passes in a row resolve the top', [pass2(st), life(st, 0), at(st, zap1)], [[null, null], 19, 'gy']);
  eq(
    'resolve: the turn player holds priority again, passes reset',
    [st.stack, st.turn.priority, st.turn.passes],
    [[slow], 0, 0]
  );
  from = st.events.length;
  pass2(st);
  eq(
    'resolve: the Slow spell drew, went to the GY, the stack is empty',
    [st.hand[0].length, at(st, slow), st.stack],
    [2, 'gy', []]
  );
  check('resolve: a resolve event', types(st, from).includes('resolve'));
  eq('resolve: back in the main phase, turn player acting', [st.turn.step, st.turn.priority], ['main', 0]);

  // ---- Slow spell timing
  [st, [[slow, zap], [zap1]]] = game(['slow', 'zap'], ['slow']);
  eq('Slow: not your turn = illegal', cast(st, 1, zap1), 'turn');
  eq('Slow: a card not in your hand = illegal', [cast(st, 0, zap1), cast(st, 0, 'c999')], ['card', 'card']);
  go(st, 0, 'activate', { obj: 'player', i: 0 }); // the Combat spell on the stack
  eq(
    'Slow: illegal while the stack holds something; Quick is fine',
    [cast(st, 0, slow), go(st, 1, 'pass'), cast(st, 0, zap)],
    ['priority', null, null]
  );
  Kit.settle(st);
  st = Board.newState(pool.cards, Kit.cfg({ stops: [none, none] }));
  for (const p of [0, 1]) for (let i = 0; i < 12; i++) Board.addCard(st, 'filler', p, 'deck');
  Turn.begin(st);
  eq(
    'Slow: illegal in the start step (the Value spell on the stack)',
    [st.turn.step, cast(st, 0, st.hand[0][0])],
    ['start', 'priority']
  );

  // ---- condition: checked once, on cast, with the spell already on the stack (it does not count itself in hand)
  [st, [[last, slow]]] = game(['last', 'slow']);
  from = st.events.length;
  eq('cond: false on cast = illegal', cast(st, 0, last), 'cond');
  eq('cond: an illegal cast changes nothing', [st.hand[0], st.stack, st.events.length], [[last, slow], [], from]);
  cast(st, 0, slow);
  go(st, 1, 'pass');
  eq('cond: the last card in hand counts the hand without itself', cast(st, 0, last), null);
  eq('cond: not checked again at resolution', [pass2(st), at(st, last), st.hand[0].length], [[null, null], 'gy', 1]);

  // ---- cost: paid on cast, kept if countered; paying life can kill you
  let pay, bolt, tap;
  [st, [[pay], [bolt]]] = game(['pay'], ['bolt']);
  eq('cost: paid when cast', [cast(st, 0, pay), life(st, 0)], [null, 17]);
  eq(
    'cost: the bolt hits it (stack HP 1 - 3 = -2); countered when it would resolve',
    [cast(st, 1, bolt), pass2(st)[1], pass2(st)[1], at(st, pay), st.stack],
    [null, null, null, 'gy', []]
  );
  eq('cost: kept when countered; the effect never ran', [life(st, 0), st.hand[0].length], [17, 0]);
  check(
    'cost: a countered event',
    st.events.some(e => e.type === 'countered' && e.what === pay)
  );
  [st, [[pay]]] = game(['pay'], [], { life: 2 });
  eq('cost: paying to -1 is legal and loses', [cast(st, 0, pay), st.result && st.result.winner], [null, 1]);

  // ---- stack HP: 0 resolves, -1 countered; stackHp reads it
  [st, [[slow], [tap, bolt]]] = game(['slow'], ['tap', 'bolt']);
  cast(st, 0, slow);
  eq('stackHp: the spell HP of the card', hp(st, slow), 1);
  cast(st, 1, tap);
  pass2(st);
  eq('damageStack: 1 damage leaves it at 0, still on the stack', [hp(st, slow), st.stack], [0, [slow]]);
  check(
    'damageStack: a stackHit event',
    st.events.some(e => e.type === 'stackHit' && e.what === slow && e.n === 1)
  );
  eq('damageStack: HP 0 resolves', [pass2(st), at(st, slow), st.hand[0].length], [[null, null], 'gy', 1]);
  [st, [[slow], [tap, bolt]]] = game(['slow'], ['tap', 'bolt']);
  cast(st, 0, slow);
  cast(st, 1, tap);
  pass2(st);
  go(st, 0, 'pass');
  cast(st, 1, bolt);
  // REGRESSION GUARD (owner 2026-12-16, came back with engine v2 stage 10b; the old engine had it right): a stack object at HP -1 or
  // less stays on the stack and is countered only when it would resolve, never as soon as it is hit
  eq(
    'damageStack: 3 more on HP 0 = -3: it stays on the stack after the bolt resolves (not countered yet)',
    [pass2(st), at(st, slow), st.stack, hp(st, slow), st.events.some(e => e.type === 'countered')],
    [[null, null], 'stack', [slow], -3, false]
  );
  from = st.events.length;
  eq(
    '...countered only when it would resolve: GY, its effect never ran (no card drawn)',
    [pass2(st), at(st, slow), st.stack, st.hand[0].length],
    [[null, null], 'gy', [], 0]
  );
  check(
    '...a countered event and no resolve event for it',
    types(st, from).includes('countered') && !st.events.slice(from).some(e => e.type === 'resolve' && e.what === slow)
  );
  // the log gives the stack HP it had when it would resolve, read before it leaves the stack (owner 2026-12-17: it said "stack HP 0")
  eq(
    '...the countered event carries its stack HP then (-3)',
    (st.events.slice(from).find(e => e.type === 'countered') || {}).hp,
    -3
  );
  check(
    '...and the log line says so',
    EngineNarrate.events(st, from, 0).some(l => / is countered \(stack HP -3 when it would resolve\)$/.test(l)),
    JSON.stringify(EngineNarrate.events(st, from, 0))
  );
  [st, [[zap], [tap]]] = game(['zap'], ['tap']);
  cast(st, 0, zap);
  cast(st, 1, tap);
  eq(
    'damageStack: a stack HP 0 spell hit by 1 waits at -1',
    [pass2(st), at(st, zap), hp(st, zap)],
    [[null, null], 'stack', -1]
  );
  eq('...then is countered when it would resolve', [pass2(st), at(st, zap), life(st, 1)], [[null, null], 'gy', 20]);
  // stack HP is read when it would resolve: brought back above -1 by then, it resolves
  [st, [[slow], [tap, bolt]]] = game(['slow'], ['tap', 'bolt']);
  cast(st, 0, slow);
  cast(st, 1, bolt);
  pass2(st);
  eq('damageStack: -2, still on the stack', [hp(st, slow), st.stack], [-2, [slow]]);
  Board.addStatus(st, slow, { kind: 'stackDamage', amount: -2, source: null }); // healed back to 0 (a map would do the same)
  eq(
    '...back at 0 when it would resolve: it resolves',
    [pass2(st), at(st, slow), st.hand[0].length],
    [[null, null], 'gy', 1]
  );
  // put on the stack already at -1 (a map lowers it): not countered at once, the foe gets priority with it on the stack
  [st, [[zap]]] = game(['zap']);
  Board.addStatus(st, zap, { kind: 'stackDamage', amount: 1, source: null, keep: true });
  eq(
    'cast at -1: it goes on the stack and stays',
    [cast(st, 0, zap), at(st, zap), st.turn.priority],
    [null, 'stack', 1]
  );
  eq('...countered when it would resolve', [pass2(st), at(st, zap), life(st, 1)], [[null, null], 'gy', 20]);
  [st, [[bolt]]] = game(['bolt']);
  eq(
    'damageStack: alone on the stack it hits nothing',
    [cast(st, 0, bolt), pass2(st), at(st, bolt)],
    [null, [null, null], 'gy']
  );
  eq(
    'damageStack: 0 when nothing was hit',
    Engine.run(['damageStack', ['$v', []], num(2)], { state: st, controller: 0 }),
    0
  );

  // ---- targets: declared on cast (Yu-Gi-Oh way); a missing answer = a pending choice (owner option A, replay with answers)
  let aim;
  [st, [[aim]]] = game(['aim']);
  eq('target: no legal target = illegal', cast(st, 0, aim), 'target');
  const u1 = unit(st, 1, 'z1f1'),
    u2 = unit(st, 1, 'z1f3');
  from = st.events.length;
  eq('choice: two options, no answer = the cast waits for a choice', cast(st, 0, aim), null);
  eq('choice: the state is back as before the cast', [st.stack, st.hand[0], at(st, aim)], [[], [aim], 'hand']);
  eq('choice: recorded for the caster', [st.choice.player, st.choice.options, st.choice.n], [0, [u1, u2], 1]);
  eq('choice: other commands wait', [passing(st, 0), go(st, 1, 'pass')], ['choice', 'choice']);
  eq('choice: only the chooser answers', go(st, 1, 'answer', { ids: [u2] }), 'choice');
  check('choice: JSON-clonable state', JSON.stringify(Object.assign({}, st, { pool: null })).length > 0);
  eq(
    'choice: the answer reruns the cast',
    [go(st, 0, 'answer', { ids: [u2] }), st.choice, st.stack],
    [null, null, [aim]]
  );
  eq('target: kept on the stack object', st.objs[aim].stackObj.decl, [[u2]]);
  pass2(st);
  eq(
    'target: the declared one is hit at resolution (dies), the other untouched',
    [at(st, u2), at(st, u1)],
    ['gy', 'z1f1 main']
  );
  [st, [[aim]]] = game(['aim']);
  const u3 = unit(st, 1, 'z1f1');
  unit(st, 1, 'z1f2');
  eq('target: cast, then the answer', [cast(st, 0, aim), go(st, 0, 'answer', { ids: [u3] })], [null, null]);
  Board.move(Engine.ctx({ state: st, controller: 1 }), u3, 'gy');
  eq(
    'target: gone at resolution = dropped, the step does nothing',
    [pass2(st), at(st, aim), st.result],
    [[null, null], 'gy', null]
  );

  // ---- a choice at resolution (pick): asked of the controller, replayed from before the resolve
  let pick, f1, f2;
  [st, [[pick, f1, f2]]] = game(['pick', 'filler', 'filler']);
  cast(st, 0, pick);
  go(st, 1, 'pass');
  eq(
    'choice at resolution: the second pass waits for the pick',
    [go(st, 0, 'pass'), st.stack, st.choice.player, st.choice.options],
    [null, [pick], 0, [f1, f2]]
  );
  eq(
    'choice at resolution: the answer finishes the resolve',
    [go(st, 0, 'answer', { ids: [f2] }), at(st, f2), at(st, f1), at(st, pick), st.stack],
    [null, 'gy', 'hand', 'gy', []]
  );
  eq('choice at resolution: then priority as usual', [st.turn.priority, st.turn.passes, st.choice], [0, 0, null]);

  // ---- a spell that moves itself stays where it went
  let back;
  [st, [[back]]] = game(['back']);
  cast(st, 0, back);
  eq('resolve: a spell that moved itself is not sent to the GY', [pass2(st), at(st, back)], [[null, null], 'hand']);

  // ---- activate
  [st, [[slow], [bolt]]] = game(['slow'], ['bolt']);
  const g = unit(st, 0, 'z0f2');
  from = st.events.length;
  eq('activate: a Slow ability of your main summon', go(st, 0, 'activate', { obj: g, i: 0 }), null);
  const a1 = st.stack[0];
  eq(
    'activate: an ability object on the stack',
    [st.objs[a1].type, st.objs[a1].source, Board.ctl(st, a1), st.turn.priority],
    ['ability', g, 0, 1]
  );
  eq(
    'activate: stackObjects(ability) / (spell)',
    [Engine.run(['stackObjects', 'ability'], { state: st }), Engine.run(['stackObjects', 'spell'], { state: st })],
    [[a1], []]
  );
  eq("activate: its stack HP is the spell's hp", hp(st, a1), 1);
  eq('activate: not a cast (no cast event)', types(st, from).includes('cast'), false);
  eq(
    'activate: resolves with self = the summon, then vanishes',
    [pass2(st), life(st, 1), st.objs[a1].place.at, st.stack],
    [[null, null], 18, 'none', []]
  );
  eq('activate: once per turn', go(st, 0, 'activate', { obj: g, i: 0 }), 'once');
  eq('activate: not your summon = illegal', go(st, 1, 'activate', { obj: g, i: 1 }), 'control');
  eq('activate: no such ability = illegal', go(st, 0, 'activate', { obj: g, i: 5 }), 'ability');
  cast(st, 0, slow);
  go(st, 1, 'pass');
  eq(
    'activate: Slow needs an empty stack; Fast only priority',
    [go(st, 0, 'activate', { obj: g, i: 0 }), go(st, 0, 'activate', { obj: g, i: 1 })],
    ['priority', null]
  );
  cast(st, 1, bolt);
  const a2 = st.stack[1];
  pass2(st);
  pass2(st); // the ability at -3 would resolve: countered
  eq(
    'activate: a countered ability vanishes (no GY)',
    [st.objs[a2].place.at, st.stack, life(st, 0)],
    ['none', [slow], 20]
  );
  pass2(st);
  Kit.endTurn(st, 0);
  Kit.endTurn(st, 1);
  eq('activate: once per turn resets next turn', go(st, 0, 'activate', { obj: g, i: 0 }), null);

  // ---- a window stays open when a spell is cast in it (owner 2026-12-05)
  // (the stack-emptied window: opened after the hero's Combat spell resolves and the stack empties)
  [st, [[slow], [zap1]]] = game(['slow'], ['zap'], { stops: [none, { opp: { stackEmpty: true }, own: {} }] });
  go(st, 0, 'activate', { obj: 'player', i: 0 });
  pass2(st);
  eq(
    'window: the stack-emptied window, the non-turn player first',
    [st.turn.window, st.turn.priority],
    [{ kind: 'stackEmpty', stage: 'foe' }, 1]
  );
  eq('window: Slow cards stay illegal in a window', cast(st, 0, slow), 'open');
  eq('window: a Quick spell in it', [cast(st, 1, zap1), st.turn.priority], [null, 0]);
  pass2(st);
  eq(
    'window: still open after the resolve; priority back to the stage player',
    [st.turn.window, st.turn.priority, st.turn.passes, life(st, 0)],
    [{ kind: 'stackEmpty', stage: 'foe' }, 1, 0, 19]
  );
  eq(
    'window: passing closes it, the turn player acts again',
    [go(st, 1, 'pass'), st.turn.window, st.turn.player, st.turn.priority],
    [null, null, 0, 0]
  );

  // ---- a cast that fails after its choice is undone (owner 2026-12-05, fuzz seed 7: every answer was refused, the game was stuck)
  // only when some answer can work: a cast every answer of which fails is refused when sent (owner 2026-12-10: illegal = an error)
  let greedy;
  [st, [[greedy]]] = game(['greedy']);
  unit(st, 1, 'z1f1');
  unit(st, 1, 'z1f2');
  from = JSON.stringify(st.stack.concat(st.hand[0])) + st.events.length;
  eq(
    'dead cast: no target makes the cost payable: refused at once with the reason',
    [cast(st, 0, greedy), st.choice || null],
    ['cost', null]
  );
  eq('dead cast: nothing changed', JSON.stringify(st.stack.concat(st.hand[0])) + st.events.length, from);
  check('dead cast: not among the legal actions', !EngineView.actions(st, 0).some(c => c.card === greedy));
  [st, [[greedy]]] = game(['picky']); // its cost works for one of the two targets only
  unit(st, 1, 'z1f1');
  unit(st, 1, 'z1f2');
  eq('failed cast: waits for its target first', [cast(st, 0, greedy), st.choice && st.choice.player], [null, 0]);
  from = st.events.length;
  const gy0 = st.gy[0].length,
    hand0 = st.hand[0].length;
  eq(
    'failed cast: the answer is accepted',
    go(st, 0, 'answer', { ids: [st.choice.options.find(x => st.objs[x].place.zone === 'z1f1')] }),
    null
  );
  eq(
    'failed cast: undone (card in hand, nothing paid, no choice)',
    [st.choice, st.stack, at(st, greedy), st.gy[0].length - gy0, st.hand[0].length - hand0],
    [null, [], 'hand', 0, 0]
  );
  eq(
    'failed cast: logged with its reason',
    st.events
      .slice(from)
      .filter(e => e.type === 'castFailed')
      .map(e => [e.player, e.why]),
    [[0, 'cost']]
  );
  eq('failed cast: the game goes on', [st.turn.priority, passing(st, 0)], [0, null]);

  // ---- an ability on the stack has no card (fuzz seed 120: move threw); moved off the stack it vanishes and counts as moved
  // (owner 2026-12-14, replaces "not moved (0)")
  [st] = game([]);
  const gr = unit(st, 0, 'z0f1');
  go(st, 0, 'activate', { obj: gr, i: 1 });
  const ab = st.stack[0];
  eq(
    'move: an ability moved off the stack vanishes (1)',
    [Engine.run(['move', ['stackObjects', 'ability'], 'gy'], { state: st, controller: 0 }), st.stack, at(st, ab)],
    [1, [], 'none']
  );
});
