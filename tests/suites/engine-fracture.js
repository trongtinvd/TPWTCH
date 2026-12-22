// engine-fracture.js - the nodes added for the MTG: Reality Fracture test cards (owner 2026-12-12) and those cards, played
// through real commands: player spells, whenLifeGained / onGainLife, history unitDeaths / toGy, indestructible, attacksDirectly,
// summonAs, +1/+1 counters, a card's ability capsuling its own default spell, capsule-only cards.
Tests.add('engine-fracture', () => {
  const { eq, check } = Tests.ctx;
  const num = x => ['value', x],
    me = ['player', 'me'];
  const C = NodeCatalog;
  const card = (id, frame, more) => Object.assign(C.setFrame(C.emptyCard(), frame), { id, name: id, spellHp: 1 }, more);
  const filler = card('filler', 'spell');
  filler.defaultSpell.effect = [['draw', me, num(1)]];
  const brute = card('brute', 'summonUnit', { name: 'Brute', summonPower: 6, summonHp: 20 });
  const pup = card('pup', 'summonUnit', { name: 'Pup', summonPower: 1, summonHp: 1 });
  const wisp = card('wisp', 'summonEnchantment', { name: 'Wisp', summonHp: 2 });
  // a capsule card that holds a player trigger and a player passive (granted by a spellsOf map)
  const boon = card('boon', 'spell', { name: 'Boon', capsule: true });
  boon.defaultSpell.effect = [['note', 'holder']];
  boon.trigger = [
    Object.assign(C.newSpell('trigger', 'spell'), {
      may: false,
      name: 'Boon Draw',
      when: ['onDraw', me],
      effect: [['gainLife', me, num(1)]],
    }),
  ];
  boon.passive = [
    Object.assign(C.newSpell('passive', 'spell'), {
      name: 'Boon Might',
      effect: [['buff', ['summons', 'me', 'main'], 'power', num(1)]],
    }),
  ];
  // amass X Y with any name (owner 2026-12-12): a spell that amasses Goblin 3
  const goblins = card('goblins', 'spell', { name: 'Goblins' });
  goblins.defaultSpell.effect = [['capsule', '47_amass', ['arg', 'name', ['string', 'Goblin']], ['arg', 'n', num(3)]]];
  const pool = EngineLoader.load(Kit.pool(EngineCards.all().concat([filler, brute, pup, wisp, boon, goblins])));
  eq('fracture: every card loads', pool.errors, []);

  const none = { opp: {}, own: {} };
  // both players the test hero (tests/avatar-kit.js: Value spell 1 point, Combat spell attack counters, Passing spell ends the turn)
  const game = (hand0, hand1) => {
    const st = Board.newState(pool.cards, Kit.cfg({ stops: [none, none] }));
    for (const p of [0, 1]) for (let i = 0; i < 12; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    Kit.toMain(st);
    for (const p of [0, 1]) for (const id of st.hand[p].slice()) Board.move({ state: st, controller: p }, id, 'gy');
    const ids = [hand0 || [], hand1 || []].map((h, p) => h.map(id => Board.addCard(st, id, p, 'hand')));
    return [st, ids];
  };
  // the avatar turn (owner 2026-12-19: the cards changed by the avatar update are tested in avatar games): two Village Maidens
  // (Value: gain 2 AP; Combat, Slow, 1 AP: an attack counter on each summoned unit; Passing: draw 2, end the turn)
  const MAIDEN = '93_village_maiden';
  const agame = (hand0, hand1, deck) => {
    const st = Board.newState(pool.cards, { stops: [none, none], avatars: [MAIDEN, MAIDEN], noRace: true, first: 0 });
    for (const p of [0, 1]) for (let i = 0; i < (deck || 12); i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    settle(st); // the Value spell
    for (const p of [0, 1]) for (const id of st.hand[p].slice()) Board.move({ state: st, controller: p }, id, 'gy');
    const ids = [hand0 || [], hand1 || []].map((h, p) => h.map(id => Board.addCard(st, id, p, 'hand')));
    return [st, ids];
  };
  const go = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));
  const combatSpell = (st, p) => go(st, p, 'activate', { obj: 'player', i: 0 });
  const yes = o => (o.includes('yes') ? ['yes'] : o),
    no = o => (o.includes('no') ? ['no'] : o);
  const settle = (st, pick) => {
    Turn.flow(st); // pending triggers go on the stack (a rule or test move made them)
    for (let i = 0; i < 80 && (st.choice || st.stack.length); i++) {
      if (st.choice)
        go(st, st.choice.player, 'answer', { ids: (pick || (o => o))(st.choice.options).slice(0, st.choice.n) });
      else go(st, st.turn.priority, 'pass');
    }
    return st;
  };
  const cast = (st, p, id, pick) => {
    const r = go(st, p, 'cast', { card: id });
    while (st.choice && st.choice.player === p && !st.stack.includes(id))
      go(st, p, 'answer', { ids: (pick || (o => o))(st.choice.options).slice(0, st.choice.n) });
    return r;
  };
  const run = (st, n, p, extra) => Engine.run(n, Object.assign({ state: st, controller: p || 0 }, extra));
  const life = (st, p) => run(st, ['life', ['$v', p]]);
  const hp = (st, id) => run(st, ['hp', ['$v', id]]);
  const power = (st, id) => run(st, ['power', ['$v', id]]);
  const at = (st, id) => Board.placeName(st.objs[id].place);
  const ctr = (st, id, k) => run(st, ['counters', ['$v', [id]], ['string', k]]);
  const put = (st, cardId, p, zone) => {
    const s = Board.summon(Engine.ctx({ state: st, controller: p }), cardId, p, p, zone, 'main');
    Turn.flow(st);
    return s;
  };
  const giveAP = (st, p, n) => run(st, ['gainAP', ['$v', p], num(n)], p);
  const mains = (st, p) => run(st, ['summons', 'me', 'main'], p);
  const nameOf = (st, id) => st.objs[id].printed.name;
  // the next turn of p: end turns until p's main step
  const toTurn = (st, p, pick) => {
    for (
      let i = 0;
      i < 6 && !(st.turn.player === p && st.turn.step === 'main' && !st.stack.length && !st.choice);
      i++
    ) {
      if (st.choice || st.stack.length) settle(st, pick);
      else go(st, st.turn.player, 'activate', { obj: 'player', i: 1 }); // the Passing spell
      settle(st, pick);
    }
  };

  // ======== engine: player spells (owner 2026-12-12) ========
  let [st] = game();
  const grant = (st, p, id) =>
    run(st, ['addMap', ['$v', p], 'spellsOf', ['union', ['previousValue'], ['printedSpells', id]], 'never'], p);
  const u0 = put(st, 'pup', 0, 'z0f0');
  // (every player starts with its avatar's spells: the test hero's Value spell and Combat rules)
  const names = (p, k) => Stats.spellsOf(st, st.players[p], k).map(e => e.sp.name);
  eq(
    'player spells: at first only its avatar’s',
    [names(0, 'trigger'), names(0, 'passive')],
    [['Value spell'], ['Combat rules']]
  );
  grant(st, 0, 'boon');
  eq(
    'player spells: a spellsOf map gives the player the trigger and the passive, after its avatar’s',
    [names(0, 'trigger'), names(0, 'passive'), names(1, 'trigger')],
    [['Value spell', 'Boon Draw'], ['Combat rules', 'Boon Might'], ['Value spell']]
  );
  eq('player spells: the passive works (Pup 1 -> 2 power)', power(st, u0), 2);
  grant(st, 0, 'boon');
  eq('player spells: granted twice is still one spell', names(0, 'trigger'), ['Value spell', 'Boon Draw']);
  const l0 = life(st, 0);
  run(st, ['draw', me, num(2)]); // two cards drawn: two triggers, the player orders them
  Turn.flow(st);
  eq('player spells: two triggers to order', st.choice && (st.choice.about || st.choice).kind, 'order');
  go(st, 0, 'answer', { ids: st.choice.options });
  eq(
    'player spells: the triggers go on the stack with the player as their source',
    [st.stack.length, st.objs[st.stack[0]].type, st.objs[st.stack[0]].source],
    [2, 'trigger', 0]
  );
  eq(
    'player spells: the stack shows it as the player’s trigger',
    EngineView.see(st, 0).objs[st.stack[0]].name,
    'You: Boon Draw'
  );
  eq('player spells: ... to the foe too', EngineView.see(st, 1).objs[st.stack[0]].name, 'Your foe: Boon Draw');
  settle(st);
  eq('player spells: they resolve (gain 1 life each)', life(st, 0), l0 + 2);
  check(
    'player spells: the log names it',
    EngineNarrate.events(st, 0).some(l => /Boon Draw/.test(l))
  );

  // ======== engine: whenLifeGained (instant) and onGainLife (trigger) ========
  [st] = game();
  const ajaniR = put(st, '36_ajani_resolute', 0, 'z0f1');
  run(st, ['gainLife', ['$v', 0], num(3)]);
  eq(
    'whenLifeGained: Ajani Resolute counts the life at once (no stack)',
    [ctr(st, ajaniR, 'life'), st.stack.length],
    [3, 0]
  );
  run(st, ['gainLife', ['$v', 1], num(5)]);
  eq('whenLifeGained: the foe’s life does not count', ctr(st, ajaniR, 'life'), 3);
  eq(
    'onGainLife: matches the player, eventAmount = the life gained',
    [
      run(st, ['onGainLife', me], 0, { event: { type: 'life', what: 0, n: 4 } }),
      run(st, ['onGainLife', ['player', 'foe']], 0, { event: { type: 'life', what: 0, n: 4 } }),
      run(st, ['eventAmount'], 0, { event: { type: 'life', what: 0, n: 4 } }),
    ],
    [1, 0, 4]
  );

  // ======== engine: history unitDeaths / toGy ========
  [st] = game();
  const ench = put(st, 'wisp', 1, 'z1b0'),
    toGy0 = run(st, ['history', ['players', 'any'], 'toGy', 'turn']); // (the opening hands went to the GYs)
  run(st, ['move', ['$v', [ench]], 'gy']);
  eq(
    'history: an enchantment dying is no unit death; it did go to a GY',
    [
      run(st, ['history', ['players', 'any'], 'unitDeaths', 'turn']),
      run(st, ['history', ['players', 'any'], 'toGy', 'turn']),
    ],
    [0, toGy0 + 1]
  );
  const dog = put(st, 'pup', 1, 'z1f0');
  run(st, ['dealDamage', ['$v', [dog]], num(5), 'normal']);
  Damage.check(st);
  eq(
    'history: a unit dying counts for its owner',
    [run(st, ['history', ['player', 'foe'], 'unitDeaths', 'turn']), run(st, ['history', me, 'unitDeaths', 'turn'])],
    [1, 0]
  );

  // ======== engine: indestructible, attacksDirectly, summonAs, +1/+1 counters ========
  [st] = game();
  const tough = put(st, 'pup', 0, 'z0f2');
  run(st, ['addCounter', ['$v', [tough]], ['string', '+1/+1'], num(2)]);
  eq('+1/+1 counters: each adds 1 power and 1 HP', [power(st, tough), hp(st, tough)], [3, 3]);
  run(st, ['addMap', ['$v', [tough]], 'power', num(7), 'turnEnd']);
  eq('+1/+1 counters: they are base stats, a later map still wins', power(st, tough), 7);

  // ======== the cards ========
  // ---- Aerid Konstrari: AP back on enter and on death; Rally: +X/+0 (X = your units) on attack
  let ids;
  [st, ids] = game(['35_aerid_konstrari']);
  giveAP(st, 0, 1);
  const apBefore = Turn.ap(st, 0);
  cast(st, 0, ids[0][0]);
  settle(st);
  const aerid = mains(st, 0)[0];
  eq('Aerid: one trigger for entering or dying, one for attacking', pool.cards['35_aerid_konstrari'].trigger.length, 2);
  eq(
    'Aerid: costs 1 AP and gives it back on entering',
    [nameOf(st, aerid), Turn.ap(st, 0)],
    ['Aerid Konstrari', apBefore]
  );
  check(
    'Aerid: the log says what its trigger does (its written text, owner 2026-12-14)',
    EngineNarrate.events(st, 0, 1).some(l =>
      /^Trigger: Aerid Konstrari: Surge goes on the stack \(when this card enter or die: you gain 1 AP\)$/.test(l)
    )
  );
  put(st, 'pup', 0, 'z0f4');
  Kit.combat(st, 0);
  go(st, 0, 'attack', { obj: aerid });
  eq('Aerid: Rally goes on the stack above the attack', st.objs[st.stack[0]].type, 'trigger');
  go(st, 1, 'pass');
  go(st, 0, 'pass');
  eq('Aerid: Rally resolved first: 2 + 2 units = 4 power', power(st, aerid), 4);
  const foeLife = life(st, 1);
  settle(st);
  eq('Aerid: the attack deals 4', life(st, 1), foeLife - 4);
  const ap2 = Turn.ap(st, 0);
  run(st, ['move', ['$v', [aerid]], 'gy']);
  settle(st);
  eq('Aerid: dying gives 1 AP', Turn.ap(st, 0), ap2 + 1);

  // ---- Ajani Resolute: life when your Value spell resolves; +2/+2 to your summons per 4 life counters
  [st] = agame();
  const aj = put(st, '36_ajani_resolute', 0, 'z0f0'),
    mate = put(st, 'pup', 0, 'z0f1');
  toTurn(st, 1);
  toTurn(st, 0);
  eq('Ajani Resolute: gained 1 life when your Value spell resolved (a counter at once)', ctr(st, aj, 'life'), 1);
  run(st, ['gainLife', ['$v', 0], num(2)]);
  eq('Ajani Resolute: 3 counters: no bonus yet', [power(st, aj), power(st, mate)], [2, 1]);
  run(st, ['gainLife', ['$v', 0], num(5)]);
  eq(
    'Ajani Resolute: 8 counters = +4/+4 to every summon you control',
    [power(st, aj), hp(st, aj), power(st, mate)],
    [6, 8, 5]
  );

  // ---- Ajani Unrelenting: amass Cadet 2 on each Summon Unit cast; your units attack on entering; Sacrifice
  [st, ids] = game(['37_ajani_unrelenting', '4_archer', '2_heal']);
  giveAP(st, 0, 5);
  cast(st, 0, ids[0][0]);
  settle(st);
  const aU = mains(st, 0)[0];
  eq('Ajani Unrelenting: on the board', nameOf(st, aU), 'Ajani Unrelenting');
  cast(st, 0, ids[0][2]); // Heal: a spell, not a Summon Unit
  settle(st);
  eq('Ajani Unrelenting: a plain spell does not amass', mains(st, 0).length, 1);
  const fl = life(st, 1);
  cast(st, 0, ids[0][1]); // Archer: a Summon Unit
  settle(st);
  const cadet = mains(st, 0).find(id => nameOf(st, id) === 'Cadet');
  const archer = mains(st, 0).find(id => nameOf(st, id) === 'Archer');
  eq(
    'Ajani Unrelenting: a Lesser Cadet with two +1/+1 counters (2/2)',
    [!!cadet && st.objs[cadet].lesser, power(st, cadet), hp(st, cadet), ctr(st, cadet, '+1/+1')],
    [true, 2, 2, 2]
  );
  check('Ajani Unrelenting: the Archer and the Cadet attacked on entering', life(st, 1) < fl);
  const handN = st.hand[0].length;
  go(st, 0, 'activate', { obj: aU, i: 0 });
  if (st.choice) go(st, 0, 'answer', { ids: [archer] });
  eq('Sacrifice: the unit goes as the cost', at(st, archer), 'gy');
  settle(st);
  eq('Sacrifice: draw cards equal to its power (Archer 3)', st.hand[0].length, handN + 3);
  // a second Summon Unit: the Cadet grows instead of a new one
  [st, ids] = game(['37_ajani_unrelenting', '4_archer', '14_scout']);
  giveAP(st, 0, 5);
  cast(st, 0, ids[0][0]);
  settle(st);
  cast(st, 0, ids[0][1]);
  settle(st);
  cast(st, 0, ids[0][2]);
  settle(st);
  const cadets = mains(st, 0).filter(id => nameOf(st, id) === 'Cadet');
  eq('Amass: the Cadet you have gets the counters (one Cadet, 4/4)', [cadets.length, power(st, cadets[0])], [1, 4]);

  // ---- Amass with any name: no Goblin: a Lesser 0/0 named Goblin, then the counters; a second time: the same Goblin grows
  [st, ids] = game(['goblins']);
  cast(st, 0, ids[0][0]);
  settle(st);
  let gob = mains(st, 0).filter(id => nameOf(st, id) === 'Goblin');
  eq(
    'Amass Goblin 3: a Lesser 0/0 named Goblin with three +1/+1 counters',
    [gob.length, st.objs[gob[0]].lesser, power(st, gob[0]), hp(st, gob[0])],
    [1, true, 3, 3]
  );
  eq('Amass: the board shows the name', EngineView.see(st, 0).objs[gob[0]].name, 'Goblin');
  cast(st, 0, Board.addCard(st, 'goblins', 0, 'hand'));
  settle(st);
  gob = mains(st, 0).filter(id => nameOf(st, id) === 'Goblin');
  eq('Amass Goblin 3 again: the same Goblin, now 6/6', [gob.length, power(st, gob[0])], [1, 6]);

  // ---- Bloodline Recollector: 1 AP, free once a unit died this turn
  [st, ids] = game(['38_bloodline_recollector', '38_bloodline_recollector']);
  const ap0 = Turn.ap(st, 0),
    h0 = st.hand[0].length;
  cast(st, 0, ids[0][0]);
  settle(st);
  eq('Bloodline Recollector: draws 3 for 1 AP', [st.hand[0].length, Turn.ap(st, 0)], [h0 - 1 + 3, ap0 - 1]);
  const v = put(st, 'pup', 1, 'z1f0');
  run(st, ['move', ['$v', [v]], 'gy']);
  const ap1 = Turn.ap(st, 0);
  // (a second copy: singleton decks, but a test may hold two)
  const second = Board.addCard(st, '38_bloodline_recollector', 0, 'hand');
  eq('Bloodline Recollector: a unit died: cast free', [cast(st, 0, second), Turn.ap(st, 0)], [null, ap1]);
  settle(st);

  // ---- Darklight Phoenix: back from the GY when you put your Combat spell on the stack, if something went to a GY this turn
  [st, ids] = agame(['2_heal']);
  const ph = put(st, '39_darklight_phoenix', 0, 'z0f3');
  run(st, ['move', ['$v', [ph]], 'gy']);
  settle(st);
  toTurn(st, 1);
  toTurn(st, 0);
  giveAP(st, 0, 2);
  combatSpell(st, 0);
  settle(st);
  eq('Darklight Phoenix: nothing went to a GY this turn: it stays', at(st, ph), 'gy');
  toTurn(st, 1);
  toTurn(st, 0);
  cast(st, 0, ids[0][0]); // Heal goes to the GY
  settle(st);
  eq('Darklight Phoenix: the Combat spell goes on the stack', combatSpell(st, 0), null);
  Turn.flow(st);
  eq(
    'Darklight Phoenix: its trigger asks (may) while the Combat spell waits on the stack',
    [st.choice && st.choice.about.kind, st.stack.length],
    ['may', 1]
  );
  settle(st, yes);
  eq(
    'Darklight Phoenix: a card went to the GY: it returned when the Combat spell was put on the stack',
    at(st, ph).split(' ')[1],
    'main'
  );

  // ---- Emrakul: exile from hand, 5 of your turns (each time your Value spell resolves), then cast free from exile
  [st, ids] = agame(['40_emrakul_the_exigent_doom'], [], 40);
  const em = ids[0][0];
  eq('Emrakul: Exigent Exile', go(st, 0, 'activate', { obj: em, i: 0 }), null);
  eq('Emrakul: exiled as the cost', at(st, em), 'exile');
  settle(st);
  eq('Emrakul: 5 time counters', ctr(st, em, 'time'), 5);
  check('Emrakul: Awaken refused while counters remain', go(st, 0, 'activate', { obj: em, i: 1 }) !== null);
  for (let t = 0; t < 5; t++) {
    toTurn(st, 1);
    eq('Emrakul: the foe’s turn does not count (' + (t + 1) + ')', ctr(st, em, 'time'), 5 - t);
    toTurn(st, 0);
  }
  eq('Emrakul: after 5 of your turns: no time counter', ctr(st, em, 'time'), 0);
  const apE = Turn.ap(st, 0);
  eq('Emrakul: Awaken', go(st, 0, 'activate', { obj: em, i: 1 }), null);
  settle(st);
  const emS = mains(st, 0).find(id => nameOf(st, id) === 'Emrakul, the Exigent Doom');
  eq('Emrakul: cast free from exile (no AP), a 12/12', [!!emS, Turn.ap(st, 0), emS && power(st, emS)], [true, apE, 12]);

  // ---- Tarmogoyf: 0 AP, +X/+X (X = the unit cards in both GYs, owner 2026-12-13), attacks on entering
  [st, ids] = game(['41_tarmogoyf']);
  const d1 = put(st, 'pup', 0, 'z0f0'),
    d2 = put(st, 'wisp', 1, 'z1b0');
  run(st, ['move', ['$v', [d1, d2]], 'gy']);
  settle(st);
  const apT = Turn.ap(st, 0),
    lT = life(st, 1);
  cast(st, 0, ids[0][0]);
  settle(st);
  const goyf = mains(st, 0).find(id => nameOf(st, id) === 'Tarmogoyf');
  eq(
    'Tarmogoyf: free, 0/1 + 1 unit card in the GYs (the pup; the wisp is an enchantment) = 1/2',
    [Turn.ap(st, 0), power(st, goyf), hp(st, goyf)],
    [apT, 1, 2]
  );
  eq('Tarmogoyf: attacked on entering (1 to the empty column)', life(st, 1), lT - 1);
  Board.addCard(st, '29_underworld_fusion', 1, 'gy');
  Board.move({ state: st, controller: 1 }, Board.addCard(st, '34_widow_maker', 1, 'extra'), 'gy');
  eq('Tarmogoyf: an extra deck unit card counts, a spell card does not', power(st, goyf), 2);

  // ---- Lightning Bolt: 3 damage to anything with HP, a spell on the stack too; Flashback from the GY
  [st, ids] = game(['42_lightning_bolt'], ['3_zap']); // Zap: spell HP 0
  const target = put(st, 'pup', 1, 'z1f0');
  const pickT = o => (o.includes(target) ? [target] : o);
  cast(st, 0, ids[0][0], pickT);
  settle(st);
  eq('Lightning Bolt: 3 damage to a summon (dies)', at(st, target), 'gy');
  const lb = ids[0][0];
  eq('Lightning Bolt: in the GY', at(st, lb), 'gy');
  toTurn(st, 1);
  const heal = ids[1][0];
  cast(st, 1, heal);
  giveAP(st, 0, 1);
  const pickH = o => (o.includes(heal) ? [heal] : o);
  eq('Flashback: from the GY at Fast speed, 1 AP, exiled', go(st, 0, 'activate', { obj: lb, i: 0 }), null);
  while (st.choice) go(st, 0, 'answer', { ids: pickH(st.choice.options).slice(0, st.choice.n) });
  eq('Flashback: the card is exiled as the cost', at(st, lb), 'exile');
  settle(st);
  check(
    'Flashback: the bolt hit the spell on the stack (countered)',
    st.events.some(e => e.type === 'countered' && e.what === heal) &&
      !st.events.some(e => e.type === 'resolve' && e.what === heal)
  );

  // ---- Draconic Visitor: every unit summon of yours makes a Lesser Dragon; Dragons attack directly
  [st, ids] = game(['4_archer']);
  put(st, '43_draconic_visitor', 0, 'z0f0');
  put(st, 'brute', 1, 'z1f1');
  giveAP(st, 0, 3);
  cast(st, 0, ids[0][0]);
  settle(st);
  const dragon = mains(st, 0).find(id => nameOf(st, id) === 'Dragon');
  eq(
    'Draconic Visitor: the Archer’s summon made a Lesser Dragon instead',
    [!!dragon && st.objs[dragon].lesser, mains(st, 0).some(id => nameOf(st, id) === 'Archer'), at(st, ids[0][0])],
    [true, false, 'gy']
  );
  // stand it in front of the Brute's column, then attack: it skips the Brute
  run(st, ['shift', ['$v', [dragon]], ['$v', ['z0f1']]]);
  eq('Draconic Visitor fixture: the Dragon faces the Brute', st.objs[dragon].place.zone, 'z0f1');
  Kit.combat(st, 0);
  const lD = life(st, 1),
    bruteId = st.zones.z1f1.main,
    bHp = hp(st, bruteId);
  go(st, 0, 'attack', { obj: dragon });
  settle(st);
  eq(
    'Draconic Visitor: the Dragon attacks directly (4 to the foe, the Brute untouched)',
    [life(st, 1), hp(st, bruteId)],
    [lD - 4, bHp]
  );
  run(st, ['summonLesserUnit', '45_amass_token', null], 1);
  check(
    'Draconic Visitor: the foe’s summons are their own',
    run(st, ['summons', 'foe', 'main'], 0).some(id => nameOf(st, id) === 'Army')
  );

  // ---- Avacyn: hope = your summons do not die at HP -1; horror = the player gets "Back in 1 turn"
  const avacyn = (mode, avatars) => {
    const [g, h] = (avatars ? agame : game)(['44_avacyn_angel_of_hope_horror']);
    giveAP(g, 0, 3);
    cast(g, 0, h[0][0]);
    settle(g, o => (o.length === 2 && o.every(x => typeof x === 'string' && !x.startsWith('z')) ? [o[mode]] : o));
    return [g, mains(g, 0)[0]];
  };
  let av;
  [st, av] = avacyn(0);
  eq('Avacyn: hope chosen', [ctr(st, av, 'hope'), ctr(st, av, 'horror')], [1, 0]);
  const hurt = put(st, 'pup', 0, 'z0f0');
  run(st, ['dealDamage', ['$v', [hurt]], num(5), 'normal']);
  Damage.check(st);
  eq('Avacyn (hope): a summon at HP -4 stays', [at(st, hurt), hp(st, hurt)], ['z0f0 main', -4]);
  run(st, ['move', ['$v', [av]], 'gy']);
  Damage.check(st);
  eq('Avacyn (hope): gone: it dies at once', at(st, hurt), 'gy');

  [st, av] = avacyn(1, true); // Back in 1 turn: when your Value spell resolves (the avatar update)
  eq('Avacyn: horror chosen', ctr(st, av, 'horror'), 1);
  const fallen = put(st, 'pup', 0, 'z0f0'),
    gone = put(st, '45_amass_token', 0, 'z0f1');
  run(st, ['dealDamage', ['$v', [fallen, gone]], num(9), 'normal']);
  Damage.check(st);
  settle(st);
  eq(
    'Avacyn (horror): the dead summon is marked, the player has Back in 1 turn (a Lesser one vanished)',
    [
      at(st, fallen),
      ctr(st, fallen, 'back in 1 turn'),
      Stats.spellsOf(st, st.players[0], 'trigger').map(e => e.sp.name),
    ],
    ['gy', 1, ['Value spell', 'Back in 1 turn']]
  );
  run(st, ['move', ['$v', [av]], 'gy']); // Avacyn leaves: the player keeps the trigger
  settle(st);
  toTurn(st, 1);
  eq('Back in 1 turn: not on the foe’s turn', at(st, fallen), 'gy');
  toTurn(st, 0, yes);
  eq(
    'Back in 1 turn: your Value spell resolved, yes: back on the board',
    [at(st, fallen).split(' ')[1], ctr(st, fallen, 'back in 1 turn')],
    ['main', 0]
  );
  check('Back in 1 turn: Avacyn itself had horror and died: it came back too', at(st, av).split(' ')[1] === 'main');
  // only once: dying again without Avacyn's horror stays dead
  run(st, ['move', ['$v', [fallen]], 'gy']);
  toTurn(st, 1);
  toTurn(st, 0, yes);
  eq('Back in 1 turn: once only', at(st, fallen), 'gy');

  // ---- capsule-only cards and tokens
  check(
    'capsules: Amass and Back in 1 turn are never in decks; the tokens neither',
    !EngineDecks.defs().some(d => ['45_amass_token', '46_dragon', '47_amass', '48_back_in_1_turn'].includes(d.id))
  );
  [st] = game();
  eq('capsules: cannot be put in a pile', Board.addCard(st, '47_amass', 0, 'deck'), null);
  eq(
    'validator: capsule must be true / false',
    C.validateCard(Object.assign(C.emptyCard(), { capsule: 'yes' })).some(e => e.path[0] === 'capsule'),
    true
  );
  eq(
    'texts: the written descriptions are the owner’s words, up to date (Emrakul’s Countdown has none: generated)',
    [
      pool.cards['43_draconic_visitor'].passive[0].desc.text,
      pool.cards['35_aerid_konstrari'].trigger[0].desc.text,
      pool.cards['40_emrakul_the_exigent_doom'].trigger[0].desc,
      EngineCards.all()
        .filter(c => parseInt(c.id, 10) >= 35)
        .flatMap(c => NodeCatalog.outdated(c)),
    ],
    [
      'If you world summon a unit from a spell, you summon a dragon instead',
      'when this card enter or die: you gain 1 AP',
      undefined,
      [],
    ]
  );
  eq(
    'texts: anyEvent reads as one trigger',
    EngineText.card(pool.cards['35_aerid_konstrari'], { pool: [] }).text.includes('enters the board or this card dies'),
    true
  );
  check(
    'texts: the new cards have generated texts',
    ['36_ajani_resolute', '43_draconic_visitor', '44_avacyn_angel_of_hope_horror', '41_tarmogoyf'].every(id => {
      const t = EngineText.card(pool.cards[id], { pool: Object.values(pool.cards) }).text;
      return t && !/undefined|\(call argument\)/.test(t);
    })
  );
});
