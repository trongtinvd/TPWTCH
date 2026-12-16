// engine-ygo-phase4.js - the engine work for phase 4 of the "YGO: Tearlaments Ishizu" pack (owner 2026-12-16): a default spell
// cast as a trigger (Kelbek, Agido); "one or more" triggers; turnStep; slowTiming; mentions.
Tests.add('engine-ygo-phase4', () => {
  const { eq } = Tests.ctx;
  const num = x => ['value', x],
    me = ['player', 'me'],
    foe = ['player', 'foe'];
  const C = NodeCatalog;
  const card = (id, frame, more) => Object.assign(C.setFrame(C.emptyCard(), frame), { id, name: id, spellHp: 1 }, more);
  const spell = (kind, more) => Object.assign(C.newSpell(kind, 'spell'), more);
  const filler = card('filler', 'spell');
  filler.defaultSpell.effect = [['draw', me, num(1)]];
  const pup = card('pup', 'summonUnit', { name: 'Pup', summonPower: 1, summonHp: 1 });
  // lurker: cast only when one or more of the foe's deck cards go to the GY (once for all of them); summons itself, then gains
  // 1 life per card that set it off
  const foeMill = ['onMove', ['cards', foe, 'deck'], 'deck', 'gy'];
  const lurker = card('lurker', 'summonUnit', { name: 'Lurker', summonPower: 2, summonHp: 2 });
  Object.assign(lurker.defaultSpell, { when: foeMill, oneOrMore: true });
  lurker.defaultSpell.effect.push(['gainLife', me, ['count', ['eventObj', 'subject']]]);
  // stalker: the same without "one or more", and a target (a foe main summon) moved to its owner's hand
  const stalker = card('stalker', 'summonUnit', { name: 'Stalker', summonPower: 2, summonHp: 2 });
  Object.assign(stalker.defaultSpell, { when: foeMill });
  stalker.defaultSpell.effect.push([
    'move',
    ['target', 'me', ['summons', 'foe', 'board', 'main'], num(1), 'required'],
    'hand',
  ]);
  // counter: a board trigger, one or more, gains life equal to the number of cards that set it off
  const counter = card('counter', 'summonUnit', { name: 'Counter', summonPower: 0, summonHp: 5 });
  counter.trigger = [
    spell('trigger', {
      name: 'Count',
      when: foeMill,
      oneOrMore: true,
      may: false,
      in: ['board'],
      effect: [['gainLife', me, ['count', ['eventObj', 'subject']]]],
    }),
  ];
  // a capsule naming "Old Lamp", a card passing it the text, a card checking a name, a card only named so
  const lampCap = card('lampCap', 'spell', { name: 'Lamp Cap', capsule: true });
  lampCap.defaultSpell.params = [{ name: 'n', value: ['string', ''] }];
  lampCap.defaultSpell.effect = [
    ['gainLife', me, ['count', ['filter', ['cards', me, 'gy'], ['sameText', ['name', ['it']], ['param', 'n']]]]],
  ];
  const lampUser = card('lampUser', 'spell', { name: 'Lamp User' });
  lampUser.defaultSpell.effect = [['capsule', 'lampCap', ['arg', 'n', ['string', 'Old Lamp']]]];
  const lampCheck = card('lampCheck', 'summonUnit', { name: 'Lamp Check', summonPower: 1, summonHp: 1 });
  lampCheck.activate = [
    spell('activate', {
      name: 'Rub',
      effect: [['if', ['sameText', ['name', ['self']], ['string', 'Old Lamp']], ['draw', me, num(1)], num(0)]],
    }),
  ];
  const lamp = card('lamp', 'spell', { name: 'Old Lamp' });
  lamp.defaultSpell.effect = [['draw', me, num(1)]];
  // pricey: Fast, free when cast at Slow timing, else 1 action point (Gravekeeper's Trap)
  const pricey = card('pricey', 'spell', { name: 'Pricey' });
  Object.assign(pricey.defaultSpell, {
    speed: 'Quick',
    cost: [['if', ['slowTiming', me], ['note', 'free at Slow timing'], ['spendAP', me, num(1)]]],
    effect: [['gainLife', me, num(1)]],
  });
  // warden: the foe's GY cards cannot use their activates / triggers; ghost: a GY activate and a "sent to the GY" trigger
  const warden = card('warden', 'summonUnit', { name: 'Warden', summonPower: 1, summonHp: 5 });
  warden.passive = [
    spell('passive', {
      name: 'Seal',
      in: ['board'],
      effect: [['passiveMap', ['cards', foe, 'gy'], 'spellsUsable', num(0)]],
    }),
  ];
  const ghost = card('ghost', 'summonUnit', { name: 'Ghost', summonPower: 1, summonHp: 1 });
  ghost.activate = [
    spell('activate', { name: 'Haunt', speed: 'Fast', in: ['gy'], effect: [['gainLife', me, num(2)]] }),
  ];
  ghost.trigger = [
    spell('trigger', {
      name: 'Wail',
      when: ['onMove', ['self'], 'any', 'gy'],
      may: false,
      in: ['gy'],
      effect: [['gainLife', me, num(1)]],
    }),
  ];
  const pool = EngineLoader.load([
    warden,
    ghost,
    filler,
    pup,
    lurker,
    stalker,
    counter,
    lampCap,
    lampUser,
    lampCheck,
    lamp,
    pricey,
  ]);
  eq('ygo phase 4 engine: fixture cards load', pool.errors, []);
  eq(
    'validator: a default spell cast as a trigger and "one or more" are valid',
    [lurker, stalker, counter].flatMap(c => C.validateCard(c).filter(e => e.level === 'error')),
    []
  );
  const bad = card('bad', 'spell');
  Object.assign(bad.defaultSpell, { oneOrMore: true, effect: [['draw', me, num(1)]] });
  eq(
    'validator: "one or more" on a default spell that is not cast as a trigger is an error',
    C.validateCard(bad).some(e => e.level === 'error' && e.path.includes('oneOrMore')),
    true
  );

  const none = { opp: {}, own: {} };
  const game = () => {
    const st = Board.newState(pool.cards, { stops: [none, none] });
    for (const p of [0, 1]) for (let i = 0; i < 12; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    return st;
  };
  const go = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));
  const answer = (st, ids) => go(st, st.choice.player, 'answer', { ids });
  // pass until the stack is empty; a question on the way gets its first options
  const passAll = st => {
    for (let i = 0; i < 40 && (st.stack.length || st.choice); i++)
      if (st.choice) answer(st, st.choice.options.slice(0, st.choice.n));
      else go(st, st.turn.priority, 'pass');
  };
  const run = (st, n, p) => Engine.run(n, { state: st, controller: p || 0, choose: (w, o, k) => o.slice(0, k) });
  const add = (st, id, p, where) => Board.addCard(st, id, p, where);
  const put = (st, id, p, zone) => {
    const s = Board.summon(Engine.ctx({ state: st, controller: p }), id, p, p, zone, 'main');
    st.pending = [];
    return s;
  };
  const apOf = (st, p) => st.ap[p].filter(x => !x.spent).length;
  const life = (st, p) => run(st, ['life', ['player', p ? 'foe' : 'me']], 0);

  // ======== a default spell cast as a trigger ========
  {
    const st = game(),
      lk = add(st, 'lurker', 0, 'hand');
    eq('cast as a trigger: never cast the usual way', go(st, 0, 'cast', { card: lk }), 'trigger');
    eq(
      'cast as a trigger: not offered as a cast',
      EngineView.actions(st, 0).some(c => c.t === 'cast' && c.card === lk),
      false
    );
    const lifeBefore = life(st, 0);
    run(st, ['mill', foe, num(3)], 0);
    eq('one or more: three foe cards milled = one pending entry', st.pending.length, 1);
    eq('one or more: the entry holds the three events', (st.pending[0].events || []).length, 3);
    Turn.flow(st);
    eq('cast as a trigger: it asks (always optional)', st.choice && st.choice.about.kind, 'may');
    answer(st, ['yes']);
    eq('cast as a trigger: the card itself is on the stack', st.objs[lk].place.at, 'stack');
    eq('castAsTrigger: 1 for it on the stack', run(st, ['castAsTrigger', ['$v', [lk]]]), 1);
    const pl = add(st, 'pup', 0, 'hand');
    go(st, st.turn.priority, 'pass');
    passAll(st);
    eq('castAsTrigger: 0 once it left the stack', run(st, ['castAsTrigger', ['$v', [lk]]]), 0);
    go(st, 0, 'cast', { card: pl });
    eq(
      'castAsTrigger: 0 for a plain cast',
      [st.objs[pl].place.at, run(st, ['castAsTrigger', ['$v', [pl]]])],
      ['stack', 0]
    );
    eq('castAsTrigger: 0 for none', run(st, ['castAsTrigger', ['$v', []]]), 0);
    passAll(st);
    eq('cast as a trigger: it resolves as its default spell (summoned)', st.objs[lk].place.at, 'board');
    eq('one or more: eventObj gives all three cards that set it off', life(st, 0) - lifeBefore, 3);
  }
  {
    const st = game(),
      lk = add(st, 'lurker', 0, 'hand');
    run(st, ['mill', foe, num(2)], 0);
    Turn.flow(st);
    answer(st, ['no']);
    eq('cast as a trigger: declined = the card stays in hand', st.objs[lk].place.at, 'hand');
    run(st, ['mill', me, num(2)], 0);
    eq('cast as a trigger: its own deck going to the GY does not set it off', (st.pending || []).length, 0);
  }
  {
    // without "one or more": one entry per card; a target chosen when it is cast
    const st = game(),
      sk = add(st, 'stalker', 0, 'hand'),
      foePup = put(st, 'pup', 1, 'z1f0');
    run(st, ['mill', foe, num(2)], 0);
    eq('without one or more: two foe cards milled = two pending entries', st.pending.length, 2);
    Turn.flow(st);
    eq('without one or more: the order question first', st.choice && st.choice.about.kind, 'order');
    answer(st, ['t0']);
    eq('cast as a trigger: the target is declared when it is cast', st.objs[sk].place.at, 'stack');
    passAll(st);
    eq('cast as a trigger: the second entry fails (the card is no longer in hand)', st.objs[sk].place.at, 'board');
    eq('stalker: its target went to its owner’s hand', (Board.obj(st, foePup) || { place: {} }).place.at, 'hand');
  }
  {
    // no legal target: nothing happens, the card stays in hand
    const st = game(),
      sk = add(st, 'stalker', 0, 'hand');
    run(st, ['mill', foe, num(1)], 0);
    Turn.flow(st);
    if (st.choice) answer(st, ['yes']);
    eq('cast as a trigger: no legal target = not cast, stays in hand', st.objs[sk].place.at, 'hand');
    eq('cast as a trigger: nothing left on the stack', st.stack.length, 0);
  }
  {
    // a board trigger with one or more
    const st = game();
    put(st, 'counter', 0, 'z0f0');
    const lifeBefore = life(st, 0);
    run(st, ['mill', foe, num(4)], 0);
    eq('one or more (board trigger): one pending entry for four cards', st.pending.length, 1);
    Turn.flow(st);
    passAll(st);
    eq('one or more (board trigger): eventObj counts the four cards', life(st, 0) - lifeBefore, 4);
  }
  // ======== turnStep, slowTiming, mentions ========
  {
    const st = game();
    eq('turnStep: the main step after the game begins', run(st, ['turnStep']), 'main');
    eq('slowTiming: the turn player in the main step, empty stack', run(st, ['slowTiming', me], 0), 1);
    eq('slowTiming: not the foe (not their turn)', run(st, ['slowTiming', foe], 0), 0);
    const p1 = add(st, 'pricey', 0, 'hand'),
      p2 = add(st, 'pricey', 0, 'hand'),
      apBefore = apOf(st, 0);
    eq('slowTiming: cast at Slow timing, the cost is free', go(st, 0, 'cast', { card: p1 }), null);
    eq('slowTiming: no action point spent', apOf(st, 0), apBefore);
    eq('slowTiming: with a spell on the stack it is 0', run(st, ['slowTiming', me], 0), 0);
    eq('slowTiming: in response it costs 1 action point', (go(st, 1, 'pass'), go(st, 0, 'cast', { card: p2 })), null);
    eq('slowTiming: one action point spent', apOf(st, 0), apBefore - 1);
  }
  {
    const st = game(),
      ids = ['lampUser', 'lampCheck', 'lamp', 'filler'].map(id => add(st, id, 0, 'hand'));
    eq(
      'mentions: a capsule passed the text, a name check, not the card named so, not an unrelated card',
      ids.map(id => run(st, ['mentions', ['$v', [id]], 'Old Lamp'])),
      [1, 1, 0, 0]
    );
    eq('mentions: exact text only', run(st, ['mentions', ['$v', [ids[1]]], 'old lamp']), 0);
  }
  // ======== lastDeclared ========
  {
    const st = game(),
      a = add(st, 'pup', 0, 'hand'),
      b = add(st, 'pup', 0, 'hand'),
      pick = name => (w, o) => [o.find(x => x === 'name:' + name)];
    eq('lastDeclared: nothing declared = ""', run(st, ['lastDeclared', ['$v', [a]]]), '');
    Engine.run(['declareName', me], { state: st, controller: 0, self: a, choose: pick('Pup') });
    Engine.run(['declareName', me], { state: st, controller: 0, self: a, choose: pick('Lurker') });
    eq('lastDeclared: the latest name this source declared', run(st, ['lastDeclared', ['$v', [a]]]), 'Lurker');
    eq('lastDeclared: another source declared nothing', run(st, ['lastDeclared', ['$v', [b]]]), '');
    go(st, 0, 'endTurn');
    passAll(st);
    eq('lastDeclared: a new turn forgets it', run(st, ['lastDeclared', ['$v', [a]]]), '');
  }
  // ======== spellsUsable ========
  {
    const st = game(),
      g1 = add(st, 'ghost', 1, 'hand'),
      g0 = add(st, 'ghost', 0, 'hand');
    run(st, ['move', ['$v', [g1]], 'gy'], 0);
    eq('spellsUsable: without the passive, the GY trigger is pending', st.pending.length, 1);
    st.pending = [];
    put(st, 'warden', 0, 'z0f0');
    run(st, ['move', ['$v', [g0]], 'gy'], 0);
    const g2 = add(st, 'ghost', 1, 'hand');
    run(st, ['move', ['$v', [g2]], 'gy'], 0);
    eq(
      'spellsUsable: with the passive, only my own card’s trigger is pending',
      st.pending.map(t => t.self),
      [g0]
    );
    st.pending = [];
    go(st, 0, 'cast', { card: add(st, 'pricey', 0, 'hand') }); // the foe gets priority
    eq('spellsUsable: the foe’s GY activate is refused', go(st, 1, 'activate', { obj: g1, i: 0 }), 'ability');
    eq(
      'spellsUsable: not offered to the foe',
      EngineView.actions(st, 1).some(c => c.t === 'activate' && c.obj === g1),
      false
    );
  }
  {
    // the same without Warden: it can be used
    const st = game(),
      g1 = add(st, 'ghost', 1, 'hand');
    run(st, ['move', ['$v', [g1]], 'gy'], 0);
    st.pending = [];
    go(st, 0, 'cast', { card: add(st, 'pricey', 0, 'hand') });
    eq('spellsUsable: without the passive the foe’s GY activate works', go(st, 1, 'activate', { obj: g1, i: 0 }), null);
  }
  // ======== text ========
  {
    const t = EngineText.spell(lurker.defaultSpell, lurker, { pool: Object.values(pool.cards) }).text;
    eq('text: a default spell cast as a trigger says so', /you may cast this card/.test(t), true);
    eq('text: "one or more" is in the head', /one or more/.test(t), true);
  }
});
