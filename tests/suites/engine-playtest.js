// engine-playtest.js - what the three games played by hand found (owner 2026-12-22, project doc PLAYTEST_CLAUDE_2026-12-22): what a
// seat may see (King Eye, the order of a deck), things that did nothing in silence, the words of questions, and the rulings after it.
Tests.add('engine-playtest', () => {
  const { eq, check } = Tests.ctx;
  const C = NodeCatalog,
    num = x => ['value', x],
    me = ['player', 'me'],
    foe = ['player', 'foe'];
  const card = (id, frame, more) => Object.assign(C.setFrame(C.emptyCard(), frame), { id, name: id, spellHp: 0 }, more);
  const quick = (id, more) => {
    const c = card(id, 'spell');
    c.defaultSpell = Object.assign(C.newSpell('default', 'spell'), { speed: 'Quick' }, more);
    return c;
  };
  const filler = quick('filler', { effect: [['gainLife', me, num(0)]] });
  const pup = card('pup', 'summonUnit', { summonPower: 1, summonHp: 3 });
  const bell = card('bell', 'summonEnchantment', { summonHp: 3 });
  const search = quick('search', {
    effect: [['move', ['pick', 'me', ['cards', me, 'deck'], num(1), 'Take a card'], 'hand']],
  });
  const wave = quick('wave', { effect: [['dealDamage', ['summons', 'any', 'board', 'main'], num(1), 'normal']] });
  const pool = EngineLoader.load(Kit.pool(EngineCards.all().concat([filler, pup, bell, search, wave])));
  eq('playtest: every card loads', pool.errors, []);
  const none = { opp: {}, own: {} };
  const game = extra => {
    const st = Board.newState(pool.cards, Object.assign({ stops: [none, none], askForced: true }, Kit.cfg(extra)));
    for (const p of [0, 1]) for (let i = 0; i < 6; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    Kit.settle(st);
    for (const p of [0, 1]) for (const id of st.hand[p].slice()) Board.move({ state: st, controller: p }, id, 'exile');
    st.pending = [];
    return st;
  };
  const run = (st, n, p, self) =>
    Engine.run(n, { state: st, controller: p || 0, self: self || null, choose: (w, o, k) => o.slice(0, k) });
  const put = (st, id, p, zone, role) => {
    const s = Board.summon(Engine.ctx({ state: st, controller: p }), id, p, p, zone, role || 'main');
    st.pending = [];
    return s;
  };
  const add = (st, id, p, at) => Board.addCard(st, id, p, at);
  const go = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));
  const lines = (st, seat, from) =>
    st.events
      .slice(from || 0)
      .map(e => LogWords.line(EngineEvents.forSeat(st, e, seat), seat))
      .filter(Boolean);

  // ======== King Eye: a unit you control under the foe's cloud is yours to see ========
  {
    const st = game();
    put(st, '28_king_eye', 1, 'z1f2');
    const mine = put(st, 'pup', 1, 'z1f1'),
      under = put(st, 'bell', 1, 'z1f1', 'support'),
      other = put(st, 'pup', 1, 'z1f3');
    eq(
      'King Eye: the foe’s unit is hidden',
      [EngineView.see(st, 0).zones.z1f1.main, !!EngineView.see(st, 0).objs[mine]],
      [null, false]
    );
    run(st, ['gainControl', ['$v', [mine]], me, 'leaves'], 0);
    const v = EngineView.see(st, 0),
      z = v.zones.z1f1;
    eq('King Eye: a unit you took is seen in its zone', [z.main, !!z.cloud, z.supports], [mine, false, [under]]);
    eq(
      'King Eye: with its name and stats',
      [v.objs[mine].name, v.objs[mine].power, v.objs[mine].controller],
      ['pup', 1, 0]
    );
    eq(
      'King Eye: the other zones stay hidden',
      [v.zones.z1f3.main, !!v.zones.z1f3.cloud, !!v.objs[other]],
      [null, true, false]
    );
    eq('King Eye: its owner sees everything', EngineView.see(st, 1).zones.z1f1.main, mine);
    eq('King Eye: your log names it', EngineNarrate.words(st, 0).name(mine), 'pup');
    run(st, ['addCounter', ['$v', [mine]], ['string', 'attack'], num(1)], 0);
    const acts = EngineView.actions(st, 0).filter(c => c.t === 'attack');
    eq(
      'King Eye: every attack offered is on something the view shows',
      acts.map(c => [c.obj, !!v.objs[c.obj]]),
      [[mine, true]]
    );
  }
  // ======== a question never shows the order of a deck ========
  {
    const ask = order => {
      const st = game();
      for (const id of st.deck[0].slice()) Board.move({ state: st, controller: 0 }, id, 'exile');
      for (const id of order) add(st, id, 0, 'deck');
      const s = add(st, 'search', 0, 'hand');
      go(st, 0, 'cast', { card: s });
      while (!st.choice && st.stack.length) go(st, st.turn.priority, 'pass');
      const v = EngineView.see(st, 0);
      return { st, v, names: v.choice.options.map(x => v.objs[x].name) };
    };
    const a = ask(['3_zap', '1_red_hummingbird', '2_heal', '7_bolt']),
      b = ask(['7_bolt', '2_heal', '3_zap', '1_red_hummingbird']);
    eq('deck order: a search lists the cards by name', a.names, ['Bolt', 'Heal', 'Red Hummingbird', 'Zap']);
    eq('deck order: the same list whatever the order', b.names, a.names);
    eq(
      'deck order: the cards of the view are listed that way too',
      a.names.join(),
      Object.values(a.v.objs)
        .filter(o => a.v.choice.options.includes(o.id))
        .map(o => o.name)
        .join()
    );
    const pick = a.v.choice.options[2];
    eq(
      'deck order: the answer takes the card shown',
      go(a.st, 0, 'answer', { ids: [EngineView.real(a.st, 0, pick)] }),
      null
    );
    eq(
      'deck order: Red Hummingbird is in your hand',
      a.st.hand[0].some(x => a.st.objs[x].cardId === '1_red_hummingbird'),
      true
    );
    // the cards of your deck you always know (a spell that works in the deck) are not listed in deck order either
    const k = order => {
      const st = game();
      for (const id of order) add(st, id, 0, 'deck');
      const v = EngineView.see(st, 0);
      return v.known[0].map(x => v.objs[x.id].name);
    };
    eq('deck order: known deck cards', k(['30_depth_sea_fusion', 'filler']), ['Depth Sea Fusion']);
    const st = game();
    for (const id of ['filler', 'filler', '30_depth_sea_fusion']) add(st, id, 0, 'deck');
    run(st, ['revealTo', me, ['$v', st.deck[0].slice(0, 2)]], 0);
    eq(
      'deck order: cards with a known place first, in order',
      EngineView.see(st, 0).known[0].map(x => x.pos),
      [1, 2, null]
    );
  }
  // ======== the log: the action point's spell, and nothing fails in silence ========
  {
    const st = game();
    st.ap[0].forEach(x => (x.spent = null));
    run(st, ['gainAP', ['players', 'any'], num(3)], 0);
    let from = st.events.length;
    go(st, 0, 'activate', { obj: 'player', i: 0 });
    eq(
      'log: an action point says which spell it paid',
      lines(st, 0, from).filter(t => /action point/.test(t)),
      ['You spend an action point (you: Combat spell)']
    );
    eq(
      'log: the same for the other seat',
      lines(st, 1, from).filter(t => /action point/.test(t)),
      ['Your foe spends an action point (your foe: Combat spell)']
    );
    Kit.settle(st);
    Kit.endTurn(st, 0);
    from = st.events.length;
    go(st, 1, 'activate', { obj: 'player', i: 0 });
    eq(
      'log: seat 2’s own spell too',
      lines(st, 1, from).filter(t => /action point/.test(t)),
      ['You spend an action point (you: Combat spell)']
    );
  }
  {
    const st = game();
    for (let i = 0; i < 5; i++) put(st, 'pup', 0, 'z0f' + i);
    const p = add(st, 'pup', 0, 'hand');
    let from = st.events.length;
    eq('log: a unit can be cast with a full front row (owner 2026-12-22)', go(st, 0, 'cast', { card: p }), null);
    Kit.settle(st);
    eq('log: it goes to the GY', st.objs[p].place.at, 'gy');
    eq(
      'log: no free zone is said',
      [0, 1].map(s => lines(st, s, from).filter(t => /zone/.test(t))),
      [['Pup is not summoned: you have no free front zone'], ['Pup is not summoned: your foe has no free front zone']]
    );
    from = st.events.length;
    run(st, ['move', ['$v', [p]], 'board'], 0);
    eq('log: the same for a card moved to the board', lines(st, 0, from), [
      'Pup is not summoned: you have no free front zone',
    ]);
    from = st.events.length;
    run(st, ['SummonLesserUnit', '19_drummer', null], 0);
    eq('log: and for a Lesser Summon', lines(st, 0, from), ['Drummer is not summoned: you have no free front zone']);
  }
  {
    const st = game(),
      a = put(st, 'pup', 1, 'z1f0');
    put(st, 'pup', 1, 'z1f1');
    run(st, ['addMap', ['$v', [a]], 'affects', num(0), 'leaves'], 1);
    const from = st.events.length;
    go(st, 0, 'cast', { card: add(st, 'wave', 0, 'hand') });
    Kit.settle(st);
    const said = lines(st, 0, from);
    eq(
      'log: a summon a spell does not affect is named',
      said.filter(t => /affect/.test(t)),
      ['wave does not affect pup']
    );
    eq('log: the other one is hit', said.filter(t => /takes 1 damage/.test(t)).length, 1);
  }
  {
    const st = game(),
      a = put(st, 'pup', 0, 'z0f0');
    run(st, ['addCounter', ['$v', [a]], ['string', 'time'], num(3)], 0);
    const from = st.events.length;
    run(st, ['removeCounter', ['$v', [a]], ['string', 'time'], num(2)], 0);
    eq('log: counters taken away are said', lines(st, 1, from), ['pup loses 2 time counters']);
    run(st, ['addCounter', ['$v', [a]], ['string', 'attack'], num(1)], 0);
    run(st, ['removeCounter', ['$v', [a]], ['string', 'attack'], num(1)], 0);
    eq('log: an attack counter spent is a small line', LogWords.minor(st.events[st.events.length - 1]), true);
  }
  {
    // the owner's ruling (2026-12-22): the zone is the source of Zapping Ground's trap; Porcupine has nothing to hit, and says so
    const st = game(),
      po = put(st, '98_iron_spike_porcupine', 1, 'z1f0');
    run(
      st,
      [
        'addMap',
        ['$v', ['z1f1']],
        'spellsOf',
        ['union', ['prev'], ['printedSpells', '100_zapping_ground_trap']],
        'never',
      ],
      0
    );
    const from = st.events.length;
    run(st, ['shift', ['$v', [po]], ['$v', ['z1f1']], 'horizontal'], 1);
    Kit.settle(st);
    eq('Porcupine: hit by the trap', run(st, ['hp', ['$v', [po]]]), 5);
    eq(
      'Porcupine: the zone takes no damage, and the log says so',
      lines(st, 1, from).filter(t => /finds nothing/.test(t)),
      ['Iron Spike Porcupine: Iron Spikes finds nothing to damage']
    );
  }
  {
    const st = game(),
      a = put(st, 'pup', 0, 'z0f0');
    run(st, ['addMap', ['$v', [a]], 'spellsOf', ['noObjects'], 'passingResolved'], 0, put(st, 'bell', 0, 'z0b0'));
    const from = st.events.length;
    Kit.endTurn(st, 0);
    const e = st.events.slice(from).find(x => x.type === 'mapEnded'),
      s = EngineEvents.forSeat(st, e, 0);
    eq('log: an effect that ends has no engine word', LogWords.line(s, 0), 'The effect of bell on pup ends');
    check('log: the debug level still names the map', /spellsOf/.test(LogWords.debug(s, 0)));
  }
  //#next
});
