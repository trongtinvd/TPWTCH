// engine-stack-triggers.js - engine, stage 10c: pending triggers onto the stack (Docs/RULES.md "Triggers", "Stack").
// Owner 2026-12-05: pending triggers go on the stack whenever a player would get priority; the turn player's go on first (the
// other player's resolve first); each player orders their own; `may` is answered by the trigger's controller; cond once.
Tests.add('engine-stack-triggers', () => {
  const { eq, check } = Tests.ctx;
  const card = (id, frame, more) => {
    const c = NodeCatalog.setFrame(NodeCatalog.emptyCard(), frame);
    c.id = id;
    c.name = id;
    return Object.assign(c, more);
  };
  const me = ['player', 'me'],
    foe = ['player', 'foe'],
    num = x => ['value', x],
    self = ['self'],
    anyMain = ['summons', 'any', 'board', 'main'];
  const trig = (when, effect, more) =>
    Object.assign(NodeCatalog.newSpell('trigger', 'summonUnit'), { when, effect, may: false }, more);
  const unitCard = (id, trigger, hp) => card(id, 'summonUnit', { summonPower: 1, summonHp: hp || 3, trigger });
  const spell = (id, speed, effect) => {
    const c = card(id, 'spell', { spellHp: 0 });
    Object.assign(c.defaultSpell, { speed, effect });
    return c;
  };
  const cards = [
    spell('filler', 'Slow', [['draw', me, num(1)]]),
    spell('ping', 'Quick', [['dealDamage', ['summons', 'foe', 'board', 'main'], num(1), 'normal']]),
    spell('blast', 'Quick', [
      ['hitStack', ['nth', ['stackObjects', 'any'], ['subtract', ['stackPos', self], num(1)]], num(2)],
    ]),
    unitCard('herald', [trig(['onEnter', self], [['gainLife', me, num(1)]])]),
    unitCard('watcher', [trig(['onEnter', anyMain], [['gainLife', me, num(2)]])]),
    unitCard('thorn', [trig(['onDamaged', self, 'any'], [['gainLife', me, ['eventAmount']]])]),
    unitCard('phoenix', [trig(['onDies', self], [['gainLife', me, num(3)]])], 1),
    unitCard('seer', [trig(['onEnter', self], [['draw', me, num(1)]], { may: true })]),
    // a trigger's condition is its event's "if" (owner 2026-12-14)
    unitCard('picky', [
      trig(['onEnter', self, ['equal', ['count', ['cards', me, 'hand']], num(0)]], [['gainLife', me, num(5)]], {
        may: true,
      }),
    ]),
    unitCard('aimer', [
      trig(
        ['onEnter', self],
        [['dealDamage', ['target', 'me', ['summons', 'foe', 'board', 'main'], num(1), 'required'], num(2), 'normal']]
      ),
    ]),
    unitCard('payer', [trig(['onEnter', self], [['draw', me, num(1)]], { cost: [['payLife', me, num(2)]] })]),
    unitCard('broke', [trig(['onEnter', self], [['draw', me, num(1)]], { cost: [num(0)] })]),
    // the avatar update: summons react to their player's Value spell (turn start is only for the Value spell itself)
    unitCard('dawn', [trig(['onRoleSpell', me, 'value', 'resolved'], [['gainLife', me, num(1)]])]),
    unitCard('herald2', [trig(['onRoleSpell', me, 'value', 'put'], [['gainLife', me, num(2)]])]),
  ];
  const pool = EngineLoader.load(Kit.pool(cards));
  eq('stack triggers fixture: loads', pool.errors, []);
  const none = { opp: {}, own: {} };
  const game = (hand0, hand1, cfg) => {
    const st = Board.newState(pool.cards, Kit.cfg(Object.assign({ stops: [none, none] }, cfg)));
    for (const p of [0, 1]) for (let i = 0; i < 12; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    Kit.toMain(st); // the test hero's Value spell resolved
    for (const p of [0, 1]) for (const id of st.hand[p].slice()) Board.move({ state: st, controller: p }, id, 'gy');
    const ids = [hand0 || [], hand1 || []].map((h, p) => h.map(id => Board.addCard(st, id, p, 'hand')));
    return [st, ids];
  };
  const go = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));
  const pass2 = st => [go(st, st.turn.priority, 'pass'), go(st, st.turn.priority, 'pass')];
  const life = (st, p) => Engine.run(['life', ['$v', p]], { state: st });
  const hp = (st, id) => Engine.run(['stackHp', ['$v', id]], { state: st });
  // a summon put on the board by the rules (no stack), then the game goes on (Turn.flow = a player would get priority)
  const put = (st, id, p, zone) => {
    const s = Board.summon(Engine.ctx({ state: st, controller: p }), id, p, p, zone, 'main');
    Turn.flow(st);
    return s;
  };
  const src = (st, id) => st.objs[id].source;
  const kinds = st => Engine.run(['stackObjects', 'trigger'], { state: st });

  // ---- a trigger goes on the stack when a player would get priority
  let [st] = game();
  const h = put(st, 'herald', 0, 'z0f1');
  eq(
    'trigger: on the stack as soon as a player would get priority; pending is empty',
    [st.stack.length, st.pending.length],
    [1, 0]
  );
  const t1 = st.stack[0];
  eq(
    "trigger: a stack object of type trigger, source = the summon, controlled by the trigger's controller",
    [st.objs[t1].type, src(st, t1), st.objs[t1].controller],
    ['trigger', h, 0]
  );
  eq(
    'trigger: stackObjects(trigger) lists it, stackObjects(ability) does not',
    [kinds(st), Engine.run(['stackObjects', 'ability'], { state: st })],
    [[t1], []]
  );
  eq("trigger: stack HP = its spell's hp", hp(st, t1), 1);
  eq(
    'trigger: priority stays with the player who would get it, passes reset',
    [st.turn.priority, st.turn.passes],
    [0, 0]
  );
  check(
    'trigger: a trigger event is logged',
    st.events.some(e => e.type === 'trigger' && e.what === t1)
  );
  eq(
    'trigger: the turn player cannot take Slow actions while it waits (the Passing spell)',
    go(st, 0, 'activate', { obj: 'player', i: 1 }),
    'priority'
  );
  pass2(st);
  eq(
    'trigger: resolves after two passes; the object vanishes',
    [life(st, 0), st.stack, st.objs[t1].place.at],
    [21, [], 'none']
  );
  eq('trigger: back to the main phase, turn player acting', [st.turn.step, st.turn.priority], ['main', 0]);

  // ---- triggers from a resolving spell go on before anyone gets priority again (owner 2026-12-05)
  let ids;
  [st, ids] = game(['ping']);
  const th = put(st, 'thorn', 1, 'z1f1');
  pass2(st); // (nothing: thorn has no enter trigger)
  eq('from a resolve: the turn player casts ping', go(st, 0, 'cast', { card: ids[0][0] }), null);
  pass2(st);
  eq(
    "from a resolve: thorn's trigger is on the stack right after ping resolved",
    [kinds(st).length, src(st, st.stack[0])],
    [1, th]
  );
  pass2(st);
  eq('from a resolve: the event is read at resolution (eventAmount = damage dealt)', life(st, 1), 21);

  // ---- order: the turn player's go on first, the other player's on top (resolve first)
  [st] = game();
  const w1 = put(st, 'watcher', 1, 'z1f1');
  pass2(st); // watcher saw itself enter: +2 for player 1
  const hh = put(st, 'herald', 0, 'z0f1');
  eq(
    "order: the foe's trigger is on top, the turn player's below",
    st.stack.map(id => [st.objs[id].controller, src(st, id)]),
    [
      [1, w1],
      [0, hh],
    ]
  );
  pass2(st);
  eq("order: the foe's resolves first", [life(st, 1), life(st, 0)], [24, 20]);

  // ---- each player orders their own (a choice when they have two or more)
  [st] = game();
  put(st, 'watcher', 0, 'z0f2');
  pass2(st);
  Board.summon(Engine.ctx({ state: st, controller: 0 }), 'herald', 0, 0, 'z0f1', 'main');
  Turn.flow(st);
  eq(
    'reorder: two triggers of one player = a choice for that player',
    [!!st.choice, st.choice && st.choice.player, st.choice && st.choice.n],
    [true, 0, 2]
  );
  eq('reorder: nothing else is legal meanwhile', go(st, 0, 'activate', { obj: 'player', i: 1 }), 'choice');
  const opts = st.choice.options,
    about = st.choice.about;
  eq(
    'reorder: the choice says what it is about (order) and which triggers',
    [about.kind, about.triggers.length],
    ['order', 2]
  );
  eq('reorder: answer = resolve order, first resolves first', go(st, 0, 'answer', { ids: [opts[1], opts[0]] }), null);
  eq(
    'reorder: the second pending is on top, the first below',
    st.stack.map(id => src(st, id)),
    [about.triggers[1].self, about.triggers[0].self]
  );

  // ---- the order question and optional triggers (owner 2026-12-14): one left out = declined, one listed = yes (no second question)
  const both = () => {
    const [g] = game();
    put(g, 'watcher', 0, 'z0f2');
    pass2(g);
    Board.summon(Engine.ctx({ state: g, controller: 0 }), 'seer', 0, 0, 'z0f1', 'main');
    Turn.flow(g);
    return g;
  };
  st = both();
  const oa = st.choice.about,
    seerAt = oa.triggers.findIndex(t => t.may),
    watcherAt = oa.triggers.findIndex(t => !t.may);
  eq(
    'order + may: the question marks the optional trigger; at least the mandatory ones must be listed',
    [oa.kind, oa.triggers.map(t => t.may).sort(), st.choice.min, st.choice.n],
    ['order', [false, true], 1, 2]
  );
  eq('order + may: leaving the optional one out', go(st, 0, 'answer', { ids: ['t' + watcherAt] }), null);
  eq(
    'order + may: it is declined (logged), only the mandatory one on the stack, no yes / no question',
    [st.stack.length, st.choice, st.events.some(e => e.type === 'triggerFailed' && e.why === 'may')],
    [1, null, true]
  );
  st = both();
  go(st, 0, 'answer', { ids: ['t' + seerAt, 't' + watcherAt] });
  eq('order + may: listing it = yes: both on the stack, no second question', [st.stack.length, st.choice], [2, null]);
  st = both();
  eq('order + may: the mandatory one cannot be left out alone', go(st, 0, 'answer', { ids: [] }), 'answerCount');
  go(st, 0, 'answer', { ids: ['t' + seerAt] });
  eq('order + may: a mandatory one left out goes on anyway (last to resolve)', st.stack.length, 2);

  // ---- the game is over: triggers wait, nothing goes on the stack (owner 2026-12-14)
  [st] = game();
  st.result = { winner: 0, why: 'life' };
  put(st, 'seer', 0, 'z0f1');
  eq(
    'game over: the enter trigger waits, the stack stays empty, no question',
    [st.stack.length, st.choice, st.pending.length],
    [0, null, 1]
  );

  // ---- may: the trigger's controller says yes / no when it goes on the stack
  [st] = game();
  put(st, 'seer', 0, 'z0f1');
  eq(
    "may: a yes / no choice for the trigger's controller",
    [st.choice && st.choice.player, st.choice && st.choice.options],
    [0, ['yes', 'no']]
  );
  go(st, 0, 'answer', { ids: ['no'] });
  eq('may: no = it does not go on the stack', [st.stack, st.choice], [[], null]);
  put(st, 'seer', 0, 'z0f2');
  go(st, 0, 'answer', { ids: ['yes'] });
  eq('may: yes = on the stack', kinds(st).length, 1);

  // ---- the event's condition (owner 2026-12-14): checked when the event happens; false = no trigger at all (no may question)
  [st] = game(['filler']);
  put(st, 'picky', 0, 'z0f1');
  eq('event if: false = nothing on the stack and no question', [st.stack, st.choice], [[], null]);
  check('event if: not even a failed trigger in the log', !st.events.some(e => e.type === 'triggerFailed'));
  [st] = game();
  put(st, 'picky', 0, 'z0f1');
  eq('event if: true = its may question', (st.choice || {}).options, ['yes', 'no']);
  go(st, 0, 'answer', { ids: ['yes'] });
  eq('event if: true = on the stack', kinds(st).length, 1);
  Board.addCard(st, 'filler', 0, 'hand');
  pass2(st);
  eq('cond: not checked again at resolution (owner: once)', life(st, 0), 25);

  // ---- targets declared when it goes on the stack
  [st] = game();
  put(st, 'aimer', 0, 'z0f1');
  eq(
    'targets: no legal target = dropped',
    [st.stack, st.events.some(e => e.type === 'triggerFailed' && e.why === 'target')],
    [[], true]
  );
  [st] = game();
  const v1 = put(st, 'herald', 1, 'z1f1');
  pass2(st);
  const v2 = put(st, 'herald', 1, 'z1f2');
  pass2(st);
  put(st, 'aimer', 0, 'z0f1');
  eq(
    'targets: two options = a choice for the controller',
    [st.choice && st.choice.player, st.choice && st.choice.options],
    [0, [v1, v2]]
  );
  go(st, 0, 'answer', { ids: [v2] });
  eq('targets: declared on the stack object', st.objs[st.stack[0]].stackObj.decl, [[v2]]);
  pass2(st);
  eq(
    'targets: dealt to the declared target',
    [Engine.run(['hp', ['$v', v2]], { state: st }), Engine.run(['hp', ['$v', v1]], { state: st })],
    [1, 3]
  );

  // ---- costs paid when it goes on the stack; an unpaid cost drops it
  [st] = game();
  put(st, 'payer', 0, 'z0f1');
  eq('cost: paid when it goes on the stack', [life(st, 0), kinds(st).length], [18, 1]);
  [st] = game();
  put(st, 'broke', 0, 'z0f1');
  eq(
    'cost: falsy = dropped, nothing kept',
    [st.stack, st.events.some(e => e.type === 'triggerFailed' && e.why === 'cost')],
    [[], true]
  );

  // ---- look-back: a summon that died still puts its trigger on the stack
  [st, ids] = game([], ['blast']);
  const ph = put(st, 'phoenix', 0, 'z0f1');
  Engine.run(['dealDamage', ['$v', ph], num(9), 'normal'], { state: st, controller: 1 });
  Damage.check(st);
  Turn.flow(st);
  eq(
    'dies: its onDies trigger is on the stack, the source in the GY',
    [kinds(st).length, st.objs[ph].place.at],
    [1, 'gy']
  );
  pass2(st);
  eq('dies: resolves', life(st, 0), 23);

  // ---- stack HP: a trigger can be countered
  [st, ids] = game([], ['blast']);
  put(st, 'herald', 0, 'z0f1');
  const tr = st.stack[0];
  go(st, 0, 'pass');
  eq('counter: the foe answers with a Quick spell', go(st, 1, 'cast', { card: ids[1][0] }), null);
  pass2(st);
  pass2(st); // the trigger at -1 would resolve: countered
  eq(
    'counter: the trigger at -1 is countered and vanishes',
    [st.stack, st.objs[tr].place.at, life(st, 0)],
    [[], 'none', 20]
  );

  // ---- the Value spell (the avatar update): it goes on the stack first at turn start; a trigger on it being put goes above it and
  // resolves first, a trigger on it resolving goes on the stack after it
  [st] = game();
  put(st, 'dawn', 0, 'z0f1');
  put(st, 'herald2', 0, 'z0f2');
  Kit.endTurn(st, 0);
  eq('Value spell: the foe’s turn: no trigger of mine', [st.turn.player, life(st, 0)], [1, 20]);
  go(st, 1, 'activate', { obj: 'player', i: 1 });
  pass2(st); // the foe's Passing spell resolves: my turn starts
  eq(
    'Value spell: on the stack in the start step, my put-trigger above it',
    [st.turn.player, st.turn.step, st.stack.map(x => st.objs[x].role || st.objs[x].type)],
    [0, 'start', ['trigger', 'value']]
  );
  pass2(st);
  eq('Value spell: the put-trigger resolved first', [life(st, 0), st.stack.map(x => st.objs[x].role)], [22, ['value']]);
  pass2(st);
  eq(
    'Value spell: it resolved (1 point); my resolved-trigger on the stack, still the start step',
    [Turn.ap(st, 0), kinds(st).length, st.turn.step],
    [2, 1, 'start']
  );
  pass2(st);
  eq('Value spell: then the main phase', [life(st, 0), st.turn.step], [23, 'main']);
});
