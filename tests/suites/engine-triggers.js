// engine-triggers.js - engine, stage 7 (Triggers): event nodes, matching trigger spells to events, look-back, the
// pending queue (Docs/RULES.md "Triggers"; js/engine/triggers.js). Putting them on the stack is stage 10.
Tests.add('engine-triggers', () => {
  const { eq } = Tests.ctx;
  const card = (id, frame, more) => {
    const c = NodeCatalog.setFrame(NodeCatalog.emptyCard(), frame);
    c.id = id;
    c.name = id;
    return Object.assign(c, more);
  };
  const trig = (frame, when, more) =>
    Object.assign(NodeCatalog.newSpell('trigger', frame), { when, effect: [['value', 1]], may: false }, more);
  const U = (when, more) => [trig('summonUnit', when, more)];
  const anyMain = ['summons', 'any', 'board', 'main'];
  const play = () => Object.assign(NodeCatalog.newSpell('default'), { effect: [['value', 1]] });
  const pool = EngineLoader.load([
    card('wolf', 'summonUnit', { summonPower: 3, summonHp: 2 }),
    card('herald', 'summonUnit', { summonPower: 1, summonHp: 1, trigger: U(['onEnter', ['self']]) }),
    card('watcher', 'summonUnit', { summonPower: 1, summonHp: 3, trigger: U(['onEnter', anyMain]) }),
    card('phoenix', 'summonUnit', { summonPower: 1, summonHp: 1, trigger: U(['onDies', ['self']]) }),
    card('mourner', 'summonUnit', { summonPower: 1, summonHp: 1, trigger: U(['onDies', anyMain]) }),
    card('thorn', 'summonUnit', { summonPower: 1, summonHp: 1, trigger: U(['onDamaged', ['self'], 'any']) }),
    card('brute', 'summonUnit', { summonPower: 1, summonHp: 9, trigger: U(['onDamaged', ['self'], 'combat']) }),
    card('cellar', 'summonUnit', {
      summonPower: 1,
      summonHp: 1,
      trigger: U(['onEnter', anyMain]).concat(U(['onEnter', anyMain], { in: ['support'] })),
    }),
    card('imp', 'summonUnit', {
      summonPower: 1,
      summonHp: 1,
      token: true,
      trigger: U(['onMove', ['self'], 'board', 'vanish']),
    }),
    // the avatar update: a summon reacts to its player's Value spell (turn start is only for the Value spell itself)
    card('dawn', 'summonUnit', {
      summonPower: 1,
      summonHp: 1,
      trigger: U(['onRoleSpell', ['player', 'me'], 'value', 'resolved']),
    }),
    card('scroll', 'spell', { defaultSpell: play(), trigger: [trig('spell', ['onDraw', ['player', 'me']])] }),
    card('echo', 'spell', { defaultSpell: play(), trigger: [trig('spell', ['onCast', ['player', 'foe']])] }),
  ]);
  eq('triggers fixture: loads', pool.errors, []);
  const fresh = () => Board.newState(pool.cards);
  const first = (w, o, n) => o.slice(0, n);
  const opts = (st, p, id) => ({ state: st, controller: p, card: { cardId: id, owner: p }, choose: first });
  const unit = (st, id, p, zone, role) =>
    Engine.run(['SummonUnit', zone ? ['$v', [zone]] : null, role || 'main'], opts(st, p || 0, id));
  const run = (st, tree, p) => Engine.run(tree, { state: st, controller: p || 0, choose: first });
  const v = x => ['$v', x];
  // the pending triggers as [self, spell index, event type, event subject], then cleared
  const take = st => Triggers.take(st).map(t => [t.self, t.index, t.event.type, t.event.what]);
  const kill = (st, id) => (run(st, ['dealDamage', v(id), ['value', 99], 'normal']), Damage.check(st));

  // ---- entering
  let st = fresh();
  const h = unit(st, 'herald');
  eq('onEnter(self): the summon entering triggers its own spell (looks at the board after)', take(st), [
    [h, 0, 'move', h],
  ]);
  eq('pending: taken = cleared', take(st), []);
  const wt = unit(st, 'watcher', 0, 'z0f1');
  eq('a spell matched in both looks (before and after) is pending once per event', take(st), [[wt, 0, 'move', wt]]);
  const w = unit(st, 'wolf', 1, 'z1f1');
  eq('onEnter(any main): another summon entering, either side', take(st), [[wt, 0, 'move', w]]);
  eq('pending: records the controller of the trigger', (unit(st, 'wolf'), Triggers.take(st)[0].controller), 0);

  // ---- leaving: look-back (owner 2026-12-05, option A)
  st = fresh();
  const ph = unit(st, 'phoenix');
  take(st);
  kill(st, ph);
  eq('onDies(self): look-back, fires though it is in the GY now', take(st), [[ph, 0, 'move', ph]]);
  st = fresh();
  const mo = unit(st, 'mourner', 0, 'z0f0'),
    w1 = unit(st, 'wolf', 0, 'z0f1');
  take(st);
  run(st, ['dealDamage', v([mo, w1]), ['value', 9], 'normal']);
  take(st);
  eq('Damage.check: both die together', Damage.check(st), 2);
  eq('dying together: the mourner sees the other death and its own (the board just before the batch)', take(st), [
    [mo, 0, 'move', mo],
    [mo, 0, 'move', w1],
  ]);
  run(st, ['move', v(unit(st, 'wolf')), 'gy']);
  eq(
    'a trigger in the GY (in: board) no longer fires',
    take(st).filter(t => t[0] === mo),
    []
  );
  st = fresh();
  const im = run(st, ['SummonLesserUnit', 'imp', null], 0);
  take(st);
  run(st, ['move', v(im), 'gy']);
  eq('onMove(self, board, vanish): a Lesser Summon vanishing', take(st), [[im, 0, 'move', im]]);

  // ---- damage
  st = fresh();
  const th = unit(st, 'thorn'),
    br = unit(st, 'brute', 0, 'z0f1');
  take(st);
  run(st, ['dealDamage', v(th), ['value', 1], 'normal']);
  eq('onDamaged(self, any): fires', take(st), [[th, 0, 'damage', th]]);
  run(st, ['dealDamage', v(th), ['value', 5], 'normal']);
  Damage.check(st);
  eq('onDamaged: the lethal damage fires it too (the death adds nothing for it)', take(st), [[th, 0, 'damage', th]]);
  run(st, ['dealDamage', v(br), ['value', 1], 'normal']);
  run(st, ['dealDamage', v(br), ['value', 1], 'combat']);
  eq('onDamaged(self, combat): only combat damage', take(st), [[br, 0, 'damage', br]]);

  // ---- where a spell works: supports (Q58), cards by pile
  st = fresh();
  unit(st, 'wolf', 0, 'z0f2');
  const ce = unit(st, 'cellar', 0, 'z0f2', 'support');
  take(st);
  unit(st, 'wolf', 1);
  eq('a support: only its spells naming "support" work (Q58)', take(st), [[ce, 1, 'move', 'c3']]);
  st = fresh();
  const sc = Board.addCard(st, 'scroll', 0, 'hand'),
    d1 = Board.addCard(st, 'wolf', 0, 'deck');
  run(st, ['draw', ['player', 'me'], ['value', 1]]);
  eq('a card in hand (in: hand): onDraw(me) fires on a draw', take(st), [[sc, 0, 'move', d1]]);
  run(st, ['draw', ['player', 'foe'], ['value', 1]]);
  eq('onDraw(me): not the opponent', take(st), []);
  st = fresh();
  const sc2 = Board.addCard(st, 'scroll', 0, 'deck');
  run(st, ['draw', ['player', 'me'], ['value', 1]]);
  eq('a card drawn: its in-hand spell sees its own draw (looks after)', take(st), [[sc2, 0, 'move', sc2]]);
  st = fresh();
  const ec = Board.addCard(st, 'echo', 0, 'hand'),
    fs = Board.addCard(st, 'wolf', 1, 'hand');
  Board.move({ state: st, controller: 1 }, fs, 'stack', 'effect', 'cast');
  eq('onCast(foe): a card put on the stack by the opponent', take(st), [[ec, 0, 'move', fs]]);

  // ---- other events (stage 10 emits them; Triggers.emit is the one way in)
  st = fresh();
  const dn = unit(st, 'dawn');
  take(st);
  Triggers.emit(st, { type: 'roleSpell', player: 1, role: 'value', when: 'resolved' });
  Triggers.emit(st, { type: 'roleSpell', player: 0, role: 'combat', when: 'resolved' });
  Triggers.emit(st, { type: 'roleSpell', player: 0, role: 'value', when: 'put' });
  Triggers.emit(st, { type: 'roleSpell', player: 0, role: 'value', when: 'resolved' });
  eq('onRoleSpell(me, value, resolved): only its controller’s Value spell, only when it resolves', take(st), [
    [dn, 0, 'roleSpell', undefined],
  ]);
  eq('emit: the event gets the next game clock seq', st.events[st.events.length - 1].seq, st.seq);

  // ---- eventObj / eventAmount: read the event the trigger matched
  const e1 = { type: 'damage', what: 's1', source: 's2', n: 3 };
  eq(
    'eventObj(subject / source), eventAmount',
    [
      Engine.run(['eventObj', 'subject'], { state: st, event: e1 }),
      Engine.run(['eventObj', 'source'], { state: st, event: e1 }),
      Engine.run(['eventAmount'], { state: st, event: e1 }),
    ],
    [['s1'], ['s2'], 3]
  );
  eq(
    'eventObj / eventAmount outside a trigger: empty, 0',
    [run(st, ['eventObj', 'subject']), run(st, ['eventAmount'])],
    [[], 0]
  );
});
