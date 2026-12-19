// engine-pool2.js - more ported cards (cards/*.json): Shieldguard, Avatar of Rabies, the fusions, Biology
// Cultivator, Widow Maker, L4: The Librarian (owner rulings 2026-12-09/10), played through real commands.
Tests.add('engine-pool2', () => {
  const { eq, check } = Tests.ctx;
  const num = x => ['value', x];
  const filler = Object.assign(NodeCatalog.setFrame(NodeCatalog.emptyCard(), 'spell'), {
    id: 'filler',
    name: 'filler',
    spellHp: 1,
  });
  filler.defaultSpell.effect = [['draw', ['player', 'me'], num(1)]];
  // a plain unit (no spells), to attack with and be hit
  const brute = Object.assign(NodeCatalog.setFrame(NodeCatalog.emptyCard(), 'summonUnit'), {
    id: 'brute',
    name: 'Brute',
    summonPower: 6,
    summonHp: 20,
  });
  // an extra deck unit: from life 15 or less; two units with the same printed power
  const mat = x => ['param', x],
    aUnit = x => ['or', ['isUnit', mat(x)], ['isFrame', mat(x), 'summonUnit']];
  const hydra = Object.assign(NodeCatalog.setFrame(NodeCatalog.emptyCard(), 'extraDeckUnit'), {
    id: 'hydra',
    name: 'Hydra',
    summonPower: 8,
    summonHp: 8,
    spellHp: 1,
    summonRule: {
      kind: 'rule',
      condition: ['lessThan', ['life', ['player', 'me']], num(16)],
      materials: [
        { name: 'a', where: aUnit('a') },
        { name: 'b', where: ['and', aUnit('b'), ['equal', ['printedPower', mat('b')], ['printedPower', mat('a')]]] },
      ],
    },
  });
  const pool = EngineLoader.load(Kit.pool(EngineCards.all().concat([filler, brute, hydra])));
  eq('pool 2: every card loads', pool.errors, []);

  const none = { opp: {}, own: {} };
  // a begun game: decks of fillers, no stops; hands hold only the cards given (the opening hand goes to the GY)
  const game = (hand0, hand1) => {
    // both players the test hero (tests/avatar-kit.js): its Value spell gives the turn's point
    const st = Board.newState(pool.cards, Kit.cfg({ stops: [none, none] }));
    for (const p of [0, 1]) for (let i = 0; i < 12; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    Kit.toMain(st);
    for (const p of [0, 1]) for (const id of st.hand[p].slice()) Board.move({ state: st, controller: p }, id, 'gy');
    const ids = [hand0 || [], hand1 || []].map((h, p) => h.map(id => Board.addCard(st, id, p, 'hand')));
    return [st, ids];
  };
  const go = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));
  // answer every pending choice (pick: options -> ids, default the first ones), then both players pass until the stack is empty
  const settle = (st, pick) => {
    for (let i = 0; i < 50 && (st.choice || st.stack.length); i++) {
      if (st.choice)
        go(st, st.choice.player, 'answer', { ids: (pick || (o => o))(st.choice.options).slice(0, st.choice.n) });
      else go(st, st.turn.priority, 'pass');
    }
    return st;
  };
  const cast = (st, p, id) => go(st, p, 'cast', { card: id });
  const run = (st, n, p) => Engine.run(n, { state: st, controller: p || 0 });
  const life = (st, p) => run(st, ['life', ['$v', p]]);
  const hp = (st, id) => run(st, ['hp', ['$v', id]]);
  const power = (st, id) => run(st, ['power', ['$v', id]]);
  const at = (st, id) => Board.placeName(st.objs[id].place);
  const mains = (st, p) => run(st, ['summons', 'me', 'board', 'main'], p);
  // a summon of a pool card put by the rules (no stack), in a zone
  const put = (st, cardId, p, zone) => {
    const s = Board.summon(Engine.ctx({ state: st, controller: p }), cardId, p, p, zone, 'main');
    Turn.flow(st);
    return s;
  };

  // ---- Shieldguard 5/15 (owner 2026-12-09/10). Swap In: Fast, from hand, only while a foe attack is on the stack in a column where
  // you have a main summon: summoned on top of it. Leaves: the summon it covered becomes the main. Retaliate: a trigger
  const yes = o => (o.includes('yes') ? ['yes'] : o),
    no = o => (o.includes('no') ? ['no'] : o);
  let st, ids;
  const attackCtr = (st, id) => run(st, ['counters', ['$v', [id]], ['string', 'attack']]);
  const pass2 = st => (go(st, st.turn.priority, 'pass'), go(st, st.turn.priority, 'pass'));
  // player 1's Brute (6/20) attacks player 0's column 2, where an Archer stands
  const attacked = (hand, atkId) => {
    const [g, h] = game(hand || ['33_shieldguard']);
    const mine = put(g, '4_archer', 0, 'z0f2'),
      other = put(g, '4_archer', 0, 'z0f0');
    Kit.endTurn(g, 0);
    const a = put(g, atkId || 'brute', 1, 'z1f2');
    settle(g, no);
    Kit.combat(g, 1); // the foe's Combat spell: the Brute gets its attack counter
    return { g, h: h[0], mine, other, a, hit: () => go(g, 1, 'attack', { obj: a }) };
  };
  let w = attacked();
  check('Shieldguard: no attack on the stack: Swap In refused', go(w.g, 0, 'activate', { obj: w.h[0], i: 0 }) !== null);
  w.hit();
  eq(
    'Shieldguard: the attack is on the stack: Swap In (the only legal target: the main in that column)',
    [go(w.g, 0, 'activate', { obj: w.h[0], i: 0 }), w.g.choice, at(w.g, w.h[0])],
    [null, null, 'hand']
  );
  eq(
    'Shieldguard: the ability of a card in hand is public on the stack',
    EngineView.see(w.g, 1).objs[w.g.stack[0]].name,
    'Shieldguard'
  );
  const evs0 = w.g.events.length;
  pass2(w.g);
  const guard = w.g.zones.z0f2.main;
  eq(
    'Shieldguard: the card itself summoned on top (owner 2026-12-13): the Archer is beneath',
    [guard, w.g.zones.z0f2.supports, at(w.g, w.mine), w.g.gy[0].includes(w.h[0])],
    [w.h[0], [w.mine], 'z0f2 support', false]
  );
  check(
    'Shieldguard: the covered summon did not leave the board',
    !w.g.events.slice(evs0).some(e => e.type === 'move' && e.what === w.mine && e.to.at !== 'board')
  );
  eq('Shieldguard: covered = the summon it was put on', run(w.g, ['covered', ['$v', [guard]]]), [w.mine]);
  eq('Shieldguard: enters mid-combat with no attack counter', attackCtr(w.g, guard), 0);
  const hp0 = hp(w.g, w.a);
  pass2(w.g); // the attack resolves
  eq(
    'Shieldguard: takes the 6; Retaliate is a trigger on the stack, nothing dealt yet',
    [hp(w.g, guard), w.g.stack.length, w.g.objs[w.g.stack[0]].type, hp(w.g, w.a)],
    [9, 1, 'trigger', hp0]
  );
  settle(w.g);
  eq('Shieldguard: Retaliate deals its power (5) to the attacker', hp(w.g, w.a), hp0 - 5);
  // the cover: Shieldguard leaves, the Archer rises with its damage and statuses, and does not enter
  run(w.g, ['addCounter', ['$v', [w.mine]], ['string', 'mark'], num(1)]);
  const low = run(w.g, ['SummonLesserUnit', '19_drummer', null], 0); // (an unrelated summon: the board goes on)
  check('Shieldguard fixture: a Drummer', !!low);
  const evs1 = w.g.events.length;
  run(w.g, ['move', ['$v', [guard]], 'gy']);
  const since = w.g.events.slice(evs1);
  eq(
    'Shieldguard leaves: the covered summon becomes the main, keeps its statuses, gets no attack counter',
    [
      w.g.zones.z0f2.main,
      w.g.zones.z0f2.supports,
      run(w.g, ['counters', ['$v', [w.mine]], ['string', 'mark']]),
      attackCtr(w.g, w.mine),
    ],
    [w.mine, [], 1, 0]
  );
  check(
    'Shieldguard: rising is no enter (board to board, as: rise)',
    since.some(e => e.what === w.mine && e.as === 'rise' && e.from.at === 'board') &&
      !since.some(e => e.what === w.mine && e.from.at !== 'board')
  );
  // rising keeps damage; other supports stay beneath; a second support is not chosen instead
  w = attacked(['33_shieldguard']);
  run(w.g, ['dealDamage', ['$v', [w.mine]], num(1), 'normal']);
  w.hit();
  go(w.g, 0, 'activate', { obj: w.h[0], i: 0 });
  pass2(w.g);
  const g3 = w.g.zones.z0f2.main,
    sup = Board.summon(Engine.ctx({ state: w.g, controller: 0 }), '4_archer', 0, 0, 'z0f2', 'support');
  eq('Shieldguard: a later support lies above the Archer', w.g.zones.z0f2.supports, [sup, w.mine]);
  run(w.g, ['dealDamage', ['$v', [g3]], num(16), 'normal']);
  Damage.check(w.g);
  eq(
    'Shieldguard dies: the tracked summon rises with its damage, the other support stays beneath',
    [at(w.g, g3), w.g.zones.z0f2.main, w.g.zones.z0f2.supports, hp(w.g, w.mine)],
    ['gy', w.mine, [sup], 1]
  );
  // the tracked summon is gone: the default rule (Q57)
  w = attacked();
  w.hit();
  go(w.g, 0, 'activate', { obj: w.h[0], i: 0 });
  pass2(w.g);
  const g4 = w.g.zones.z0f2.main,
    sup4 = Board.summon(Engine.ctx({ state: w.g, controller: 0 }), '4_archer', 0, 0, 'z0f2', 'support');
  run(w.g, ['move', ['$v', [w.mine]], 'gy']);
  run(w.g, ['move', ['$v', [g4]], 'gy']);
  eq(
    'Shieldguard: the tracked summon is gone: its other supports die',
    [w.g.zones.z0f2.main, at(w.g, sup4)],
    [null, 'gy']
  );
  // killed by the attack: Retaliate still works with its last power (Q24)
  w = attacked();
  run(w.g, ['addMap', ['$v', [w.a]], 'power', num(16), 'never']);
  w.hit();
  go(w.g, 0, 'activate', { obj: w.h[0], i: 0 });
  pass2(w.g);
  const g5 = w.g.zones.z0f2.main,
    hp5 = hp(w.g, w.a);
  pass2(w.g);
  eq('Shieldguard: 16 damage kills it, the Archer is the main', [at(w.g, g5), w.g.zones.z0f2.main], ['gy', w.mine]);
  settle(w.g);
  eq('Shieldguard: Retaliate after its death: its last power', hp(w.g, w.a), hp5 - 5);
  // the attack is gone before Swap In resolves: the target is illegal, the card stays in hand
  w = attacked();
  w.hit();
  go(w.g, 0, 'activate', { obj: w.h[0], i: 0 });
  run(w.g, ['cancelAttack', ['stackObjects', 'attack']]);
  settle(w.g);
  eq(
    'Shieldguard: the attack was cancelled: nothing happens, the card stays in hand',
    [w.g.zones.z0f2.main, at(w.g, w.h[0])],
    [w.mine, 'hand']
  );
  // used twice on the stack: only one Shieldguard
  w = attacked();
  w.hit();
  go(w.g, 0, 'activate', { obj: w.h[0], i: 0 });
  go(w.g, 1, 'pass');
  go(w.g, 0, 'activate', { obj: w.h[0], i: 0 });
  settle(w.g);
  eq(
    'Shieldguard: activated twice from hand: one summon',
    Object.values(w.g.objs).filter(o => o.type === 'summon' && o.source.cardId === '33_shieldguard').length,
    1
  );
  // Retaliate only when attacked: not by effects, not by strike back
  [st] = game();
  const g6 = put(st, '33_shieldguard', 0, 'z0f1'),
    e6 = put(st, 'brute', 1, 'z1f1');
  run(st, ['dealDamage', ['$v', [g6]], num(2), 'normal'], 1);
  eq('Shieldguard: effect damage: no Retaliate', st.pending.length, 0);
  st.cfg.noStrikeBack = false; // strike back on (the kit turns it off)
  Kit.combat(st, 0);
  go(st, 0, 'attack', { obj: g6 });
  pass2(st);
  eq(
    'Shieldguard attacks, the strike back hits it: no Retaliate',
    [hp(st, g6), hp(st, e6), st.stack.length],
    [7, 15, 0]
  );
  // cast normally: an ordinary 5/15 with nothing beneath
  [st, ids] = game(['33_shieldguard']);
  cast(st, 0, ids[0][0]);
  settle(st);
  eq(
    'Shieldguard: cast: a 5/15 covering nothing',
    mains(st, 0).map(x => [power(st, x), hp(st, x), run(st, ['covered', ['$v', [x]]])]),
    [[5, 15, []]]
  );

  // ---- Avatar of Rabies 3/7 (owner 2026-12-10)
  const spellNames = (g, id) =>
    ['activate', 'trigger', 'passive'].flatMap(k => Stats.spellsOf(g, g.objs[id], k).map(e => e.sp.name));
  const AVATAR = ['Prowl', 'Bite Back', 'Infect'];
  const fight = (atkId, defId, cfg) => {
    const [g] = game();
    Object.assign(g.cfg, cfg);
    const a = put(g, atkId, 0, 'z0f2'),
      d = put(g, defId, 1, 'z1f2');
    settle(g, no);
    Kit.combat(g, 0);
    settle(g, no);
    return { g, a, d, hit: pick => (go(g, 0, 'attack', { obj: a }), settle(g, pick || no)) };
  };
  let f = fight('32_avatar_of_rabies', '4_archer');
  run(f.g, ['addMap', ['$v', [f.d]], 'hp', num(9), 'never']);
  f.hit();
  eq(
    'Avatar: hits an Archer: it loses its spells, has Avatar’s, keeps its power and takes the 3',
    [spellNames(f.g, f.d), power(f.g, f.d), hp(f.g, f.d)],
    [AVATAR, 3, 6]
  );
  eq('Avatar: the infected Archer has no Volley to use', Stack.activates(f.g, f.g.objs[f.d]).length, 0);
  check(
    'Avatar: the view shows the spells it has now',
    /Infect/.test(EngineView.see(f.g, 1).objs[f.d].text) && !/Volley/.test(EngineView.see(f.g, 1).objs[f.d].text)
  );
  // it spreads: the infected summon's own damage infects
  const third = put(f.g, '6_charm', 0, 'z0b4');
  run(f.g, ['dealDamage', ['$v', [third]], num(1), 'normal'], 1);
  eq('Avatar: damage with no source object infects nothing', spellNames(f.g, third), ['Recall']);
  Engine.run(['dealDamage', ['$v', [third]], num(1), 'normal'], { state: f.g, controller: 1, self: f.d });
  eq('Avatar: an infected summon infects what it damages', spellNames(f.g, third), AVATAR);
  // spells granted after the infection work (newest map wins); another infection wipes them
  run(f.g, ['addMap', ['$v', [third]], 'spellsOf', ['union', ['prev'], ['printedSpells', '4_archer']], 'leaves']);
  eq('Avatar: a spell granted after it is kept', spellNames(f.g, third), ['Volley'].concat(AVATAR));
  Engine.run(['dealDamage', ['$v', [third]], num(0), 'normal'], { state: f.g, controller: 1, self: f.d });
  eq(
    'Avatar: 0 damage infects, and wipes what it had at that moment',
    [spellNames(f.g, third), hp(f.g, third)],
    [AVATAR, 3]
  );
  // until it leaves the board
  run(f.g, ['move', ['$v', [third]], 'gy']);
  eq('Avatar: the infection ends when the summon leaves the board', spellNames(f.g, third), ['Recall']);
  // 0 power, denied damage, players
  f = fight('32_avatar_of_rabies', 'brute');
  run(f.g, ['addMap', ['$v', [f.a]], 'power', num(0), 'never']);
  f.hit();
  eq('Avatar: an attack of 0 infects', [spellNames(f.g, f.d), hp(f.g, f.d)], [AVATAR, 20]);
  f = fight('32_avatar_of_rabies', 'brute');
  run(f.g, ['addMap', ['$v', [f.d]], 'damageTo', num(0), 'passingResolved']);
  f.hit();
  eq('Avatar: denied damage (0 dealt) infects', [spellNames(f.g, f.d), hp(f.g, f.d)], [AVATAR, 20]);
  [st] = game();
  const solo = put(st, '32_avatar_of_rabies', 0, 'z0f0');
  Kit.combat(st, 0);
  go(st, 0, 'attack', { obj: solo });
  settle(st, no);
  eq(
    'Avatar: a player is hit, never infected (its only map: its avatar’s spells)',
    [life(st, 1), st.players[1].statuses.filter(x => x.kind === 'map').map(x => x.name)],
    [17, ['spellsOf']]
  );
  // a passive is lost at once: War Drum's -1/-1
  f = fight('32_avatar_of_rabies', 'brute');
  const drum = put(f.g, '18_war_drum', 1, 'z1b2');
  eq('Avatar fixture: War Drum: -1 power', power(f.g, f.a), 2);
  Engine.run(['dealDamage', ['$v', [drum]], num(0), 'normal'], { state: f.g, controller: 0, self: f.a });
  eq('Avatar: an infected War Drum’s passive stops', power(f.g, f.a), 3);
  // RULES: the infecting hit triggers neither the lost nor the gained "damaged" triggers
  f = fight('32_avatar_of_rabies', '33_shieldguard');
  f.hit();
  eq(
    'Avatar hits Shieldguard: no Retaliate, no Bite Back from that hit',
    [hp(f.g, f.a), hp(f.g, f.d), spellNames(f.g, f.d)],
    [7, 12, AVATAR]
  );
  // Bite Back: combat damage to it: 1 to another main summon (which is infected too)
  f = fight('brute', '32_avatar_of_rabies');
  const near = put(f.g, '4_archer', 0, 'z0f4');
  go(f.g, 0, 'attack', { obj: f.a });
  settle(f.g, o => (o.includes('no') ? ['no'] : o.includes(near) ? [near] : o));
  eq(
    'Avatar: Bite Back: 1 damage to the target, infected',
    [hp(f.g, f.d), hp(f.g, near), spellNames(f.g, near)],
    [1, 1, AVATAR]
  );
  // strike back by Avatar infects the attacker
  f = fight('brute', '32_avatar_of_rabies', { strikeBack: true });
  f.hit();
  eq('Avatar: its strike back infects the attacker', spellNames(f.g, f.a), AVATAR);
  // Prowl: any summon attacks: you may shift it out of the way
  f = fight('brute', '32_avatar_of_rabies');
  go(f.g, 0, 'attack', { obj: f.a });
  eq('Avatar: Prowl asks its controller', [f.g.choice.player, f.g.choice.options], [1, ['yes', 'no']]);
  settle(f.g, o => (o.includes('yes') ? ['yes'] : o));
  eq(
    'Avatar: Prowl: it shifted, the attack hits the player',
    [f.g.objs[f.d].place.zone !== 'z1f2', hp(f.g, f.d), life(f.g, 1)],
    [true, 7, 14]
  );
  // an ability on the stack keeps its spell when its source is infected in response; an infected Shieldguard no longer covers
  [st] = game();
  const av = put(st, '32_avatar_of_rabies', 1, 'z1f0'),
    ar = put(st, '4_archer', 0, 'z0f0');
  go(st, 0, 'activate', { obj: ar, i: 0 });
  Engine.run(['dealDamage', ['$v', [ar]], num(1), 'normal'], { state: st, controller: 1, self: av });
  settle(st, no);
  eq(
    'Avatar: Volley on the stack still resolves after the Archer was infected',
    [life(st, 1), spellNames(st, ar)],
    [18, AVATAR]
  );
  w = attacked(['33_shieldguard']);
  w.hit();
  go(w.g, 0, 'activate', { obj: w.h[0], i: 0 });
  pass2(w.g);
  const g7 = w.g.zones.z0f2.main,
    av7 = put(w.g, '32_avatar_of_rabies', 1, 'z1f4');
  Engine.run(['dealDamage', ['$v', [g7]], num(0), 'normal'], { state: w.g, controller: 1, self: av7 });
  run(w.g, ['move', ['$v', [g7]], 'gy']);
  eq(
    'Avatar: an infected Shieldguard lost Cover: the summon beneath dies',
    [w.g.zones.z0f2.main, at(w.g, w.mine)],
    [null, 'gy']
  );
  check(
    'validator: a passive may not map spellsOf; a map on a value may not act',
    ['spellsOf', 'visibleTo'].every(fn =>
      NodeCatalog.validateCard(
        Object.assign(NodeCatalog.setFrame(NodeCatalog.emptyCard(), 'summonUnit'), {
          id: 'x',
          name: 'x',
          passive: [
            Object.assign(NodeCatalog.newSpell('passive', 'summonUnit'), {
              effect: [
                [
                  'passiveMap',
                  ['self'],
                  fn,
                  fn === 'spellsOf' ? ['printedSpells', 'x'] : ['draw', ['player', 'me'], num(1)],
                ],
              ],
            }),
          ],
        })
      ).some(e => e.level === 'error')
    )
  );

  // ---- fusions (owner 2026-12-10). Hydra: life 15 or less; two units with the same printed power
  const die = (g, id, p) => {
    const free = Object.values(g.zones).find(z => z.owner === p && z.row === 'front' && !z.main);
    const s = put(g, id, p, free.key);
    g.pending = [];
    run(g, ['move', ['$v', [s]], 'gy']);
    return s;
  };
  const pay5 = g => run(g, ['payLife', ['player', 'me'], num(5)], 0);
  const fuGame = hand => {
    const [g, h] = game(hand),
      hy = Board.addCard(g, 'hydra', 0, 'extra');
    return { g, h: h[0], hy };
  };
  const ruleMet = (g, hy, from) => run(g, ['extraDeckRule', ['$v', [hy]], from], 0);
  const myGY = ['cards', ['player', 'me'], 'gy']; // (owner 2026-12-13: Underworld Fusion takes its materials from the GY's cards)
  let u = fuGame(['29_underworld_fusion']);
  const a1 = die(u.g, '4_archer', 0),
    s1 = die(u.g, '14_scout', 0);
  eq('rule: the condition fails (life 20)', [ruleMet(u.g, u.hy, myGY), cast(u.g, 0, u.h[0])], [0, 'target']);
  pay5(u.g);
  eq('rule: no second unit of the same power', [ruleMet(u.g, u.hy, myGY), cast(u.g, 0, u.h[0])], [0, 'target']);
  const a2 = die(u.g, '4_archer', 0),
    s2 = die(u.g, '14_scout', 0);
  eq(
    'rule: one object never fills two slots, two Archers do',
    [ruleMet(u.g, u.hy, ['$v', [a1]]), ruleMet(u.g, u.hy, ['$v', [a1, a2]])],
    [0, 1]
  );
  eq('rule: the foe’s extra deck card is judged by the same rule, a spell never', ruleMet(u.g, u.h[0], myGY), 0);
  check(
    'fusion: before the cast the foe does not know the extra deck card',
    EngineView.see(u.g, 1).piles.extra[0].every(x => EngineView.see(u.g, 1).objs[x].hidden)
  );
  eq(
    'Underworld: cast: the extra deck card is the target, revealed to both, nothing paid yet',
    [cast(u.g, 0, u.h[0]), EngineView.see(u.g, 1).objs[u.hy].name, at(u.g, a1)],
    [null, 'Hydra', 'gy']
  );
  go(u.g, 1, 'pass');
  go(u.g, 0, 'pass');
  eq(
    'Underworld: at resolution the caster picks material 1',
    [u.g.choice.player, u.g.choice.about, u.g.choice.options],
    [0, { kind: 'material', card: u.hy, i: 1, of: 2, picked: [], included: [] }, [a1, s1, a2, s2]]
  );
  // back (owner 2026-12-15, the fusion panel): with the question of only one answer asked too (askForced), the second material
  // is asked; Back takes material 1 back and asks it again
  u.g.cfg.askForced = true;
  go(u.g, 0, 'answer', { ids: [s1] });
  eq(
    'back: material 2 is asked (one option), it knows the first pick, Back is offered',
    [u.g.choice.about.i, u.g.choice.options, u.g.choice.about.picked, EngineView.see(u.g, 0).choice.back],
    [2, [s2], [s1], true]
  );
  eq('back: taken back', go(u.g, 0, 'back'), null);
  eq(
    'back: material 1 again, nothing picked, no Back left; the log says so',
    [
      u.g.choice.about.i,
      u.g.choice.options,
      EngineView.see(u.g, 0).choice.back,
      EngineNarrate.line(u.g, u.g.events.filter(e => e.type === 'back').pop(), 1),
    ],
    [1, [a1, s1, a2, s2], false, 'Your foe takes the last answer back']
  );
  eq('back: none left to take back', go(u.g, 0, 'back'), 'back');
  eq('back: only the chooser', go(u.g, 1, 'back'), 'choice');
  go(u.g, 0, 'answer', { ids: [s1] });
  go(u.g, 0, 'answer', { ids: [s2] });
  delete u.g.cfg.askForced;
  eq(
    'Underworld: the only fitting second material is taken: both exiled, Hydra is cast',
    [at(u.g, s1), at(u.g, s2), at(u.g, a1), at(u.g, u.hy)],
    ['exile', 'exile', 'gy', 'stack']
  );
  settle(u.g);
  const [hyd] = mains(u.g, 0);
  eq(
    'Underworld: Hydra 8/8: the Hydra card itself on the board; the fusion in the GY',
    [power(u.g, hyd), hp(u.g, hyd), hyd, at(u.g, u.h[0])],
    [8, 8, u.hy, 'gy']
  );
  eq('materialsOf: the two Scouts', run(u.g, ['materialsOf', ['$v', [hyd]]]), [s1, s2]);
  // Undo Fusion (owner 2026-12-12): cost = exile this; target a fusion summon you control: at resolution it is sacrificed, then its
  // card goes from the GY back to the extra deck and its materials to the hand (sacrificed at resolution: a target the cost moved
  // would be illegal when rechecked). Since owner 2026-12-13 the materials are cards: the Scouts come back from exile to the hand
  eq('sourceCard: a summoned card is its own card', run(u.g, ['sourceCard', ['$v', [hyd]]]), [u.hy]);
  eq(
    'Undo Fusion: activated (Hydra the only target): this exiled, Hydra still there',
    [go(u.g, 0, 'activate', { obj: u.h[0], i: 0 }), at(u.g, u.h[0]), at(u.g, hyd)],
    [null, 'exile', 'z0f0 main']
  );
  settle(u.g);
  eq(
    'Undo Fusion: Hydra sacrificed (to the GY), then back to the extra deck, hidden again; the Scout materials to the hand',
    [
      Board.lastMove(u.g, hyd, e => e.from.at === 'board').to.at,
      at(u.g, u.hy),
      !!EngineView.see(u.g, 1).objs[u.hy],
      at(u.g, s1),
      at(u.g, s2),
    ],
    ['gy', 'extra', false, 'hand', 'hand']
  );
  // the Hydra card summoned again (owner 2026-12-13: no numbering; materialsOf reads the latest summon of the card)
  const uf2 = Board.addCard(u.g, '29_underworld_fusion', 0, 'hand');
  cast(u.g, 0, uf2);
  settle(u.g);
  const [hyd2] = mains(u.g, 0);
  eq('summoned again: the same card, the same name', [hyd2, EngineView.see(u.g, 1).objs[hyd2].name], [hyd, 'Hydra']);
  eq('materialsOf: the latest summon’s materials only', run(u.g, ['materialsOf', ['$v', [hyd2]]]), [a1, a2]);
  eq('the name node reads the printed name', run(u.g, ['name', ['$v', [hyd2]]]), 'Hydra');
  // the rule is lost before it resolves: nothing is paid
  u = fuGame(['29_underworld_fusion']);
  pay5(u.g);
  const b1 = die(u.g, '4_archer', 0),
    b2 = die(u.g, '4_archer', 0);
  cast(u.g, 0, u.h[0]);
  run(u.g, ['gainLife', ['player', 'me'], num(5)], 0);
  settle(u.g);
  eq(
    'Underworld: the condition is lost in response: nothing paid, no Hydra',
    [at(u.g, b1), at(u.g, b2), at(u.g, u.hy), at(u.g, u.h[0])],
    ['gy', 'gy', 'extra', 'gy']
  );
  // the cards of dead summons do not count in the GY (only the summons): one Archer is one material
  u = fuGame(['29_underworld_fusion', '4_archer']);
  pay5(u.g);
  cast(u.g, 0, u.h[1]);
  settle(u.g);
  run(u.g, ['move', ['$v', mains(u.g, 0)], 'gy']);
  eq(
    'Underworld: the Archer card and its dead summon are one material',
    [at(u.g, u.h[1]), ruleMet(u.g, u.hy, myGY), cast(u.g, 0, u.h[0])],
    ['gy', 0, 'target']
  );
  // Undo Fusion with card materials: Depth Sea Fusion takes two Archer cards from the hand; Undo Fusion gives them back
  u = fuGame(['30_depth_sea_fusion', '4_archer', '4_archer', '29_underworld_fusion']);
  run(u.g, ['gainAP', ['player', 'me'], num(3)], 0);
  pay5(u.g);
  eq(
    'Undo Fusion: no fusion summon of yours = refused (target)',
    (Board.move({ state: u.g, controller: 0 }, u.h[3], 'gy'), go(u.g, 0, 'activate', { obj: u.h[3], i: 0 })),
    'target'
  );
  cast(u.g, 0, u.h[0]);
  settle(u.g, o => (o.includes(u.h[1]) ? [u.h[1]] : o.includes(u.h[2]) ? [u.h[2]] : o));
  const hy3 = mains(u.g, 0)[0];
  eq(
    'Depth Sea: the Archer cards paid to the GY, Hydra on the board',
    [at(u.g, u.h[1]), at(u.g, u.h[2]), !!hy3],
    ['gy', 'gy', true]
  );
  go(u.g, 0, 'activate', { obj: u.h[3], i: 0 });
  settle(u.g);
  eq(
    'Undo Fusion: the Hydra card (the summon itself) back in the extra deck, the Archer cards back in the hand',
    [hy3, at(u.g, u.hy), at(u.g, u.h[1]), at(u.g, u.h[2])],
    [u.hy, 'extra', 'hand', 'hand']
  );
  // the fusion summon leaves in response: the target is illegal, nothing comes back (Then)
  u = fuGame(['30_depth_sea_fusion', '4_archer', '4_archer', '29_underworld_fusion']);
  run(u.g, ['gainAP', ['player', 'me'], num(3)], 0);
  pay5(u.g);
  Board.move({ state: u.g, controller: 0 }, u.h[3], 'gy');
  cast(u.g, 0, u.h[0]);
  settle(u.g, o => (o.includes(u.h[1]) ? [u.h[1]] : o.includes(u.h[2]) ? [u.h[2]] : o));
  const hy4 = mains(u.g, 0)[0];
  go(u.g, 0, 'activate', { obj: u.h[3], i: 0 });
  run(u.g, ['move', ['$v', [hy4]], 'exile']);
  settle(u.g);
  eq(
    'Undo Fusion: the target left in response: the Hydra card stays in exile, the Archers in the GY',
    [hy4, at(u.g, u.hy), at(u.g, u.h[1])],
    [u.hy, 'exile', 'gy']
  );
  // ---- Depth Sea Fusion: hand + board + deck, to the GY
  u = fuGame(['30_depth_sea_fusion', '4_archer', '2_heal']);
  pay5(u.g);
  eq('Depth Sea: one unit card in hand is not enough', cast(u.g, 0, u.h[0]), 'target');
  const onB = put(u.g, '4_archer', 0, 'z0f0'),
    inD = Board.addCard(u.g, '4_archer', 0, 'deck');
  eq('Depth Sea: cast', cast(u.g, 0, u.h[0]), null);
  go(u.g, 1, 'pass');
  go(u.g, 0, 'pass');
  const dv = EngineView.see(u.g, 0);
  eq(
    'Depth Sea: a card in hand, a summon and a card in the deck are offered, all named to the chooser',
    [u.g.choice.options, dv.choice.options.map(x => dv.objs[x].name)],
    [
      [u.h[1], onB, inD],
      ['Archer', 'Archer', 'Archer'],
    ]
  );
  check('Depth Sea: the deck card is shown under a stub id', !JSON.stringify(dv).includes('"' + inD + '"'));
  go(u.g, 0, 'answer', { ids: [onB] });
  go(u.g, 0, 'answer', { ids: [inD] });
  eq('Depth Sea: the materials go to the GY', [at(u.g, onB), at(u.g, inD), at(u.g, u.h[1])], ['gy', 'gy', 'hand']);
  settle(u.g);
  eq('Depth Sea: Hydra; its materials: the card, then the summon', run(u.g, ['materialsOf', ['$v', mains(u.g, 0)]]), [
    inD,
    onB, // a main moves last
  ]);
  // a main and its own support as materials: both count
  u = fuGame(['30_depth_sea_fusion']);
  pay5(u.g);
  const top8 = put(u.g, '4_archer', 0, 'z0f0'),
    sup8 = Board.summon(Engine.ctx({ state: u.g, controller: 0 }), '4_archer', 0, 0, 'z0f0', 'support');
  cast(u.g, 0, u.h[0]);
  settle(u.g);
  eq(
    'Depth Sea: a main and its support: both are its materials',
    run(u.g, ['materialsOf', ['$v', mains(u.g, 0)]]).sort(),
    [top8, sup8].sort()
  );
  // Recover: from the GY, and from the deck (its owner sees it there, the foe does not)
  const ap8 = Turn.ap(u.g, 0);
  eq(
    'Recover: from the GY, 1 action point',
    [go(u.g, 0, 'activate', { obj: u.h[0], i: 0 }), Turn.ap(u.g, 0)],
    [null, ap8 - 1]
  );
  settle(u.g);
  eq('Recover: back in hand', at(u.g, u.h[0]), 'hand');
  [st] = game();
  const inDeck = Board.addCard(st, '30_depth_sea_fusion', 0, 'deck');
  eq(
    'Recover: the owner knows it is in the deck (not where), the foe does not',
    [EngineView.see(st, 0).known[0], EngineView.see(st, 1).known[0]],
    [[{ id: inDeck, pos: null }], []]
  );
  check(
    'Recover: offered from the deck',
    EngineView.actions(st, 0).some(c => c.t === 'activate' && c.obj === inDeck)
  );
  go(st, 0, 'activate', { obj: inDeck, i: 0 });
  settle(st);
  eq('Recover: from the deck to hand', at(st, inDeck), 'hand');
  // ---- Biology Cultivator 4/9: enters: the materials from your deck to your hand, no summon
  u = fuGame(['31_biology_cultivator']);
  pay5(u.g);
  const d1 = Board.addCard(u.g, '4_archer', 0, 'deck'),
    d2 = Board.addCard(u.g, '4_archer', 0, 'deck');
  cast(u.g, 0, u.h[0]);
  settle(u.g);
  eq(
    'Cultivator: both Archers to hand, Hydra stays (revealed), only the Cultivator is on the board',
    [at(u.g, d1), at(u.g, d2), at(u.g, u.hy), EngineView.see(u.g, 1).objs[u.hy].name, mains(u.g, 0).length],
    ['hand', 'hand', 'extra', 'Hydra', 1]
  );
  // what the Cultivator fetched is no material of a later Hydra
  const df = Board.addCard(u.g, '30_depth_sea_fusion', 0, 'hand'),
    x1 = put(u.g, '14_scout', 0, 'z0f3'),
    x2 = put(u.g, '14_scout', 0, 'z0f4');
  cast(u.g, 0, df);
  settle(u.g, o => (o.includes(x1) ? [x1] : o.includes(x2) ? [x2] : o));
  const hydC = mains(u.g, 0).find(x => u.g.objs[x].source.cardId === 'hydra');
  eq(
    'materialsOf: not the cards a Cultivator fetched for the same extra deck card',
    run(u.g, ['materialsOf', ['$v', [hydC]]]),
    [x1, x2]
  );
  u = fuGame(['31_biology_cultivator']);
  cast(u.g, 0, u.h[0]);
  settle(u.g);
  eq(
    'Cultivator: nothing can be made: the trigger is not put on the stack',
    [mains(u.g, 0).length, u.g.events.some(e => e.type === 'triggerFailed' && e.why === 'target')],
    [1, true]
  );
  [st] = game();
  put(st, '9_shield_army', 0, 'z0f0');
  settle(st);
  put(st, '9_shield_army', 1, 'z1f0');
  settle(st);
  const nv = EngineView.see(st, 0);
  eq(
    'no numbering (owner 2026-12-13): Shield Army and its Lesser copies all show the printed name',
    Object.values(nv.objs)
      .filter(o => o.type === 'summon')
      .map(o => o.name),
    Array(6).fill('Shield Army')
  );

  // ---- history(who, kind, scope)
  [st] = game();
  const hist = (g, w, kind, scope) => run(g, ['history', ['players', w], kind, scope || 'game'], 0);
  eq(
    'history: nothing lost; the opening hand is not drawn (no draw step)',
    [hist(st, 'any', 'lifeLost'), hist(st, 'me', 'draws'), hist(st, 'foe', 'draws')],
    [0, 0, 0]
  );
  run(st, ['payLife', ['player', 'me'], num(2)], 0);
  run(st, ['dealDamage', ['player', 'foe'], num(3), 'normal'], 0);
  run(st, ['removeDamage', ['player', 'foe'], num(3)], 0);
  eq(
    'history: lifeLost = damage + paid, removed damage still counts, several players = the sum',
    [hist(st, 'me', 'lifeLost'), hist(st, 'foe', 'lifeLost'), hist(st, 'any', 'lifeLost')],
    [2, 3, 5]
  );
  eq(
    'history: damageDealt, damageTaken, lifePaid, lifeGained',
    [
      hist(st, 'me', 'damageDealt'),
      hist(st, 'foe', 'damageTaken'),
      hist(st, 'me', 'lifePaid'),
      hist(st, 'me', 'lifeGained'),
    ],
    [3, 3, 2, 0]
  );
  const hA = put(st, '4_archer', 0, 'z0f0');
  Kit.combat(st, 0);
  go(st, 0, 'attack', { obj: hA });
  settle(st);
  run(st, ['mill', ['player', 'me'], num(2)], 0);
  run(st, ['move', ['$v', [hA]], 'gy'], 0);
  eq(
    'history: summons, attacks, deaths, mills',
    ['summons', 'attacks', 'deaths', 'mills'].map(k => hist(st, 'me', k)),
    [1, 1, 1, 2]
  );
  Kit.endTurn(st, 0);
  run(st, ['draw', ['player', 'me'], num(1)], 1);
  eq(
    'history: turn scope starts again each turn',
    [hist(st, 'me', 'lifeLost', 'turn'), hist(st, 'me', 'lifeLost'), hist(st, 'foe', 'draws', 'turn')],
    [0, 2, 1]
  );
  // ---- Widow Maker 6/7 (owner 2026-12-10)
  [st] = game();
  const wm = Board.addCard(st, '34_widow_maker', 0, 'extra'),
    mats = (g, ...ids) => ruleMet(g, wm, ['$v', ids]);
  const ww = ['4_archer', '25_vanguard', '14_scout', '1_red_hummingbird', '6_charm'].map(id =>
    Board.addCard(st, id, 0, 'deck')
  ); // 3/2, 2/3, 1/1, 2/1
  eq('Widow Maker: nobody lost life: no', mats(st, ww[1], ww[3]), 0);
  run(st, ['payLife', ['player', 'me'], num(1)], 1);
  eq(
    'Widow Maker: the foe paid life: yes (Vanguard and Hummingbird: power 2; Scout and Hummingbird: HP 1)',
    [mats(st, ww[1], ww[3]), mats(st, ww[2], ww[3])],
    [1, 1]
  );
  eq(
    'Widow Maker: Archer 3/2 and Vanguard 2/3: no; an enchantment: no',
    [mats(st, ww[0], ww[1]), mats(st, ww[3], ww[4])],
    [0, 0]
  );
  // enters: two adjacent foe mains, the second depends on the first
  const widow = foes => {
    const [g] = game(),
      f = foes.map(k => put(g, k[2] === 'b' ? '6_charm' : 'brute', 1, k));
    const w = put(g, '34_widow_maker', 0, 'z0f0');
    return { g, f, w };
  };
  let k = widow(['z1f1', 'z1f2', 'z1b2', 'z1f4']);
  eq(
    'Widow Maker: enters: the first target is any foe main next to another (not the lone one)',
    [k.g.choice.player, k.g.choice.options],
    [0, [k.f[0], k.f[1], k.f[2]]]
  );
  go(k.g, 0, 'answer', { ids: [k.f[1]] });
  eq('Widow Maker: the second target is offered among those next to the first', k.g.choice.options, [k.f[0], k.f[2]]);
  go(k.g, 0, 'answer', { ids: [k.f[2]] });
  eq(
    'Widow Maker: one trigger with both targets, HP 1',
    [k.g.stack.length, k.g.objs[k.g.stack[0]].stackObj.decl, run(k.g, ['stackHp', ['$v', k.g.stack]])],
    [1, [[k.f[1]], [k.f[2]]], 1]
  );
  pass2(k.g);
  eq(
    'Widow Maker: at resolution the FOE picks one of the two',
    [k.g.choice.player, k.g.choice.options],
    [1, [k.f[1], k.f[2]]]
  );
  go(k.g, 1, 'answer', { ids: [k.f[2]] });
  eq(
    'Widow Maker: only that one goes to the GY',
    k.f.map(x => at(k.g, x)),
    ['z1f1 main', 'z1f2 main', 'gy', 'z1f4 main']
  );
  // attacks: the same
  Kit.combat(k.g, 0);
  go(k.g, 0, 'attack', { obj: k.w });
  eq('Widow Maker: attacks: the only pair: first target asked', k.g.choice.options, [k.f[0], k.f[1]]);
  settle(k.g);
  eq(
    'Widow Maker: attack: one of the pair is gone, the attack hit the player',
    [k.f.slice(0, 2).filter(x => at(k.g, x) === 'gy').length, life(k.g, 1)],
    [1, 14]
  );
  k = widow(['z1f1', 'z1f3']);
  eq('Widow Maker: no two adjacent foe summons: no trigger', [k.g.stack.length, k.g.choice], [0, null]);
  // a target gone in response: the pair is checked again in full (owner 2026-12-05)
  k = widow(['z1f1', 'z1f2']);
  go(k.g, 0, 'answer', { ids: [k.f[0]] });
  run(k.g, ['move', ['$v', [k.f[0]]], 'exile']);
  settle(k.g);
  eq('Widow Maker: one of the pair left: they are no pair any more, nothing happens', at(k.g, k.f[1]), 'z1f2 main');
  // Web: a foe summon enters next to another one, on the foe's side only
  k = widow(['z1f2']);
  const l0 = life(k.g, 1);
  put(k.g, 'brute', 1, 'z1f4');
  eq('Web: not adjacent: nothing', k.g.stack.length, 0);
  const b9 = put(k.g, '6_charm', 1, 'z1b2');
  eq(
    'Web: the other row of the same column counts: a trigger with HP 0',
    [k.g.stack.length, k.g.objs[k.g.stack[0]].type, run(k.g, ['stackHp', ['$v', k.g.stack]])],
    [1, 'trigger', 0]
  );
  go(k.g, k.g.turn.priority, 'pass');
  go(k.g, k.g.turn.priority, 'pass');
  eq(
    'Web: Widow Maker (the only unit) attacks outside combat, no counter',
    [k.g.turn.step, k.g.objs[k.g.stack[k.g.stack.length - 1]].type],
    ['main', 'attack']
  );
  settle(k.g);
  eq('Web: the attack went down the empty thumb column', [life(k.g, 1), !!b9], [l0 - 6, true]);
  k = widow(['z1f2']);
  put(k.g, '4_archer', 0, 'z0f2');
  eq('Web: your own summon facing it: nothing', k.g.stack.length, 0);
  Board.summon(Engine.ctx({ state: k.g, controller: 1 }), 'brute', 1, 1, 'z0f3', 'main', false, true);
  Board.summon(Engine.ctx({ state: k.g, controller: 1 }), 'brute', 1, 1, 'z0b3', 'main', false, true);
  Turn.flow(k.g);
  eq('Web: foe summons next to each other on YOUR side: nothing', k.g.stack.length, 0);
  // the whole way: Underworld Fusion makes it
  [st, ids] = game(['29_underworld_fusion']);
  Board.addCard(st, '34_widow_maker', 0, 'extra');
  die(st, '4_archer', 0);
  die(st, '4_archer', 0);
  eq('Widow Maker: Underworld refused while nobody lost life', cast(st, 0, ids[0][0]), 'target');
  run(st, ['payLife', ['player', 'me'], num(1)], 0);
  cast(st, 0, ids[0][0]);
  settle(st);
  eq(
    'Widow Maker: made by Underworld Fusion',
    mains(st, 0).map(x => [st.objs[x].printed.name, power(st, x), hp(st, x)]),
    [['Widow Maker', 6, 7]]
  );

  // ---- L4: The Librarian 10/10 (owner 2026-12-10)
  [st] = game();
  const l4c = Board.addCard(st, '17_l4_the_librarian', 0, 'extra'),
    lm = ['4_archer', '6_charm', '2_heal'].map(id => Board.addCard(st, id, 0, 'hand')),
    l4rule = () => ruleMet(st, l4c, ['$v', lm]);
  for (const p of [0, 1]) for (let i = 0; i < 6; i++) Board.addCard(st, 'filler', p, 'deck');
  run(st, ['draw', ['player', 'me'], num(8)], 0); // (no draw step: every draw is a spell's)
  run(st, ['draw', ['player', 'foe'], num(7)], 0);
  eq('L4: 8 and 7 cards drawn: no', [hist(st, 'me', 'draws'), hist(st, 'foe', 'draws'), l4rule()], [8, 7, 0]);
  run(st, ['draw', ['player', 'foe'], num(1)], 0);
  eq('L4: each drew 8, the opening hand not counted: yes', l4rule(), 1);
  eq(
    'L4: needs a unit and an enchantment',
    [ruleMet(st, l4c, ['$v', [lm[0], lm[2]]]), ruleMet(st, l4c, ['$v', [lm[1], lm[2]]])],
    [0, 0]
  );
  // a foe deck with these cards on top (the first = the top), L4 put on the board by a run of Depth Sea Fusion
  const library = (tops, enchId) => {
    const [g, h] = game(['30_depth_sea_fusion']);
    Board.addCard(g, '17_l4_the_librarian', 0, 'extra');
    const mine = [put(g, '4_archer', 0, 'z0f4')];
    g.pending = [];
    mine.push(Board.summon(Engine.ctx({ state: g, controller: 0 }), enchId || '6_charm', 0, 0, 'z0b4', 'main'));
    g.pending = [];
    for (const p of [0, 1]) {
      for (let i = 0; i < 12; i++) Board.addCard(g, 'filler', p, 'deck');
      run(g, ['draw', ['player', 'me'], num(8)], p);
    }
    const ids = tops.map(id => Board.addCard(g, id, 1, 'deck'));
    g.deck[1] = ids.concat(g.deck[1].filter(x => !ids.includes(x)));
    g.ver++;
    cast(g, 0, h[0][0]);
    pass2(g);
    while (g.choice && g.choice.about.kind === 'material')
      go(g, 0, 'answer', { ids: [mine.find(x => g.choice.options.includes(x))] });
    return { g, ids, mine, l4: () => mains(g, 0).find(x => g.objs[x].source.cardId === '17_l4_the_librarian') };
  };
  // plays on until L4 asks something ("order" answered in the printed order), or the stack is empty
  const until = (g, kind) => {
    for (let i = 0; i < 40 && (g.choice || g.stack.length); i++) {
      const a = g.choice && g.choice.about;
      if (a && a.kind === kind) return true;
      if (g.choice) go(g, g.choice.player, 'answer', { ids: g.choice.options.slice(0, g.choice.n) });
      else go(g, g.turn.priority, 'pass');
    }
    return false;
  };

  const name = x => ['name:' + x];
  let q = library(['4_archer', '2_heal', '3_zap', '14_scout']);
  check('L4: its enter trigger asks for a name', until(q.g, 'name'));
  const l4 = q.l4();
  eq(
    'L4: made from a unit and an enchantment, 10/10',
    [power(q.g, l4), hp(q.g, l4), run(q.g, ['materialsOf', ['$v', [l4]]]).sort()],
    [10, 10, q.mine.slice().sort()]
  );
  check('L4: no Heaven and Sun: nothing to reorder', !q.g.events.some(e => e.type === 'reorder'));
  const nameView = EngineView.see(q.g, 0);
  eq(
    'L4: the table: title and labels of the names',
    [EngineTableLogic.choiceTitle(nameView, nameView.choice, 1), EngineTableLogic.optionLabel(nameView, 'name:Archer')],
    ['Declare a card name:', 'Archer']
  );
  const nameOpts = q.g.choice.options;
  eq(
    'L4: any card of the pool can be named, no tokens, each name once',
    [
      q.g.choice.player,
      nameOpts.includes('name:L4: The Librarian'),
      nameOpts.includes('name:Drummer'),
      new Set(nameOpts).size,
    ],
    [0, true, false, nameOpts.length]
  );
  go(q.g, 0, 'answer', { ids: name('Archer') });
  const qv = EngineView.see(q.g, 0);
  eq(
    'L4: a hit: "cast it?", and the card looked at is shown with the question',
    [q.g.choice.about.kind, qv.choice.shown.map(x => qv.objs[x].name)],
    ['sayYes', ['Archer']]
  );
  eq('L4: the table asks about that card', EngineTableLogic.choiceTitle(qv, qv.choice, 1), 'Archer: yes or no?');
  check('L4: the foe is not shown it', !JSON.stringify(EngineView.see(q.g, 1)).includes('"shown"'));
  go(q.g, 0, 'answer', { ids: ['yes'] });
  eq('L4: again: the next name', q.g.choice.about.kind, 'name');
  go(q.g, 0, 'answer', { ids: name('Scout') });
  eq(
    'L4: a miss ends it: the Archer is cast, Heal stays on top, revealed to you only',
    [at(q.g, q.ids[0]), q.g.deck[1][0], EngineView.see(q.g, 0).known[1], EngineView.see(q.g, 1).known[1]],
    ['stack', q.ids[1], [{ id: q.ids[1], pos: 1 }], []]
  );
  eq('L4: the foe’s Archer is cast by you', [q.g.objs[q.ids[0]].owner, q.g.objs[q.ids[0]].controller], [1, 0]);
  settle(q.g);
  const stolen = mains(q.g, 0).find(x => q.g.objs[x].source.cardId === '4_archer');
  eq(
    'L4: the foe’s Archer card is summoned on your side, yours, owned by the foe',
    [q.g.objs[stolen].owner, Board.ctl(q.g, stolen), q.g.zones[q.g.objs[stolen].place.zone].owner, stolen],
    [1, 0, 0, q.ids[0]]
  );
  run(q.g, ['move', ['$v', [stolen]], 'gy']);
  check('L4: that summon dies into the foe’s GY', q.g.gy[1].includes(stolen));
  run(q.g, ['shuffle', ['player', 'foe']], 0);
  eq('L4: a shuffle ends what you knew', EngineView.see(q.g, 0).known[1], []);
  // "no" ends it; a card that cannot be cast ends it and stays
  q = library(['4_archer', '2_heal']);
  until(q.g, 'name');
  go(q.g, 0, 'answer', { ids: name('Archer') });
  go(q.g, 0, 'answer', { ids: ['no'] });
  eq('L4: "no": the card stays on top, no further question', [q.g.deck[1][0], q.g.choice], [q.ids[0], null]);
  q = library(['15_infinity_wall', '2_heal']);
  until(q.g, 'name');
  go(q.g, 0, 'answer', { ids: name('Infinity Wall') });
  go(q.g, 0, 'answer', { ids: ['yes'] });
  eq(
    'L4: no legal target: it cannot be cast, stays on top, the loop ends',
    [q.g.deck[1][0], q.g.choice],
    [q.ids[0], null]
  );
  // a spell cast this way works for you
  q = library(['3_zap', '2_heal']);
  const foeLife = life(q.g, 1);
  until(q.g, 'name');
  go(q.g, 0, 'answer', { ids: name('Zap') });
  go(q.g, 0, 'answer', { ids: ['yes'] });
  go(q.g, 0, 'answer', { ids: name('Zap') });
  settle(q.g);
  eq('L4: the foe’s Zap hits the foe', [life(q.g, 1), life(q.g, 0)], [foeLife - 1, 20]);
  // with Heaven and Sun: look at 3 and put them back in any order, then name them
  q = library(['2_heal', '3_zap', '4_archer', '14_scout'], '20_heaven_and_sun');
  check('L4: with Heaven and Sun: the arrange question is asked', until(q.g, 'arrange'));
  const rv = EngineView.see(q.g, 0);
  eq(
    'L4: you see the top 3, then the deck; on top only',
    [q.g.choice.player, rv.choice.options.map(x => (rv.objs[x] ? rv.objs[x].name : x)), rv.choice.about.bottom],
    [0, ['Heal', 'Zap', 'Archer', 'deck'], false]
  );
  eq(
    'L4: the table words',
    [EngineTableLogic.choiceTitle(rv, rv.choice, 4), EngineTableLogic.optionLabel(rv, 'deck')],
    ["Put them back on top of your foe's deck in any order:", 'the deck']
  );
  eq('L4: the whole order, nothing left out', go(q.g, 0, 'answer', { ids: [q.ids[2], q.ids[0]] }), 'answerCount');
  // on top only: a card put under the deck still goes back on top (after the others)
  go(q.g, 0, 'answer', { ids: [q.ids[2], q.ids[0], 'deck', q.ids[1]] });
  const order = [q.ids[2], q.ids[0], q.ids[1], q.ids[3]];
  eq('L4: the order given (first = the top)', q.g.deck[1].slice(0, 4), order);
  eq(
    'L4: they stay revealed to you in the deck, with their places',
    EngineView.see(q.g, 0).known[1],
    order.slice(0, 3).map((id, i) => ({ id, pos: i + 1 }))
  );
  eq('L4: the foe knows nothing', EngineView.see(q.g, 1).known[1], []);
  until(q.g, 'name');
  go(q.g, 0, 'answer', { ids: name('Archer') });
  eq('L4: a card you already knew can be named and cast', q.g.choice.about.kind, 'sayYes');
  go(q.g, 0, 'answer', { ids: ['no'] });
  settle(q.g);
  // when your Value spell resolves: draw 1 (the avatar update, owner 2026-12-19: Village Maidens, whose Value spell draws nothing)
  {
    const MAIDEN = '93_village_maiden';
    const g = Board.newState(pool.cards, { stops: [none, none], avatars: [MAIDEN, MAIDEN], noRace: true, first: 0 });
    for (const p of [0, 1]) for (let i = 0; i < 12; i++) Board.addCard(g, 'filler', p, 'deck');
    Turn.begin(g);
    settle(g);
    put(g, '17_l4_the_librarian', 0, 'z0f0');
    settle(g);
    const passTurn = p => (go(g, p, 'activate', { obj: 'player', i: 1 }), settle(g));
    passTurn(0);
    const h0 = g.hand[0].length;
    passTurn(1);
    eq('L4: your Value spell resolved: draws 1', [g.turn.player, g.hand[0].length - h0], [0, 1]);
  }
  // L4 reads the latest time it was summoned (owner 2026-12-13): bounced (to the extra deck) and summoned again without Heaven
  // and Sun, the old materials no longer count
  const lib = mains(q.g, 0).find(x => q.g.objs[x].cardId === '17_l4_the_librarian'),
    hs = run(q.g, ['materialsOf', ['$v', [lib]]]).find(x => q.g.objs[x].cardId === '20_heaven_and_sun');
  check('L4: summoned with Heaven and Sun (its materials)', !!hs);
  run(q.g, ['move', ['$v', [lib]], 'hand']);
  eq(
    'L4: bounced: the card goes to the extra deck, still remembers its last summon',
    [at(q.g, lib), !!run(q.g, ['materialsOf', ['$v', [lib]]]).length],
    ['extra', true]
  );
  run(q.g, ['move', ['$v', [lib]], 'board']);
  eq('L4: summoned again without a cast: no materials any more', run(q.g, ['materialsOf', ['$v', [lib]]]), []);
  // ---- a status never names a card the seat cannot see (found by the fuzz views)
  [st] = game();
  const src = Board.addCard(st, '2_heal', 1, 'hand');
  Engine.run(['dealDamage', ['player', 'foe'], num(1), 'normal'], { state: st, controller: 1, self: src });
  eq(
    'view: the source of a status is a stub id when the card is hidden',
    [0, 1].map(p => JSON.stringify(EngineView.see(st, p)).includes('"' + src + '"')),
    [false, true]
  );
  // ---- loop, reveal, lookReorder on their own
  [st] = game();
  eq('loop: at most 100 runs', run(st, ['loop', ['note', '']]), 100);
  // 7 cards left (12 - the opening 5): 3, 3, 1, then nothing
  eq('loop: ends at the first falsy run', run(st, ['loop', ['mill', ['player', 'me'], num(3)]], 0), 3);
  eq(
    'lookReorder: an empty deck = nothing',
    run(st, ['lookReorder', ['player', 'foe'], ['player', 'me'], num(3)], 0),
    0
  );
  const rh = Board.addCard(st, '2_heal', 1, 'hand');
  run(st, ['reveal', ['$v', [rh]]], 0);
  eq('reveal: a card in hand is known to both until it moves', EngineView.see(st, 0).objs[rh].name, 'Heal');
  run(st, ['move', ['$v', [rh]], 'deckTop'], 0);
  eq('reveal: ends with the move', EngineView.see(st, 0).known[1], []);
});
