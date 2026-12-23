// engine-pool.js - the cards ported from the old system (cards/*.json): each card played
// through real commands (cast, activate, attack, answer) in a begun game: both players the test hero (tests/avatar-kit.js: Value
// spell 1 point, Combat spell 1 point for attack counters that last the turn, Passing spell ends the turn), or Village Maidens.
Tests.add('engine-pool', () => {
  const { eq, check } = Tests.ctx;
  const num = x => ['value', x];
  const filler = Object.assign(NodeCatalog.setFrame(NodeCatalog.emptyCard(), 'spell'), {
    id: 'filler',
    name: 'filler',
    spellHp: 1,
  });
  filler.defaultSpell.effect = [['draw', ['player', 'me'], num(1)]];
  const pool = EngineLoader.load(Kit.pool(EngineCards.all().concat([filler])));
  eq('pool: every card loads', pool.errors, []);
  eq('pool: ids are unique', new Set(EngineCards.ids()).size, EngineCards.ids().length);
  const all = Object.values(pool.cards);
  check(
    'pool: every card has its text',
    EngineCards.ids().every(id => EngineText.card(pool.cards[id], { pool: all }).text.length > 0)
  );

  // ---- action points (owner 2026-12-12, the old rule the port left out): a Slow card costs 1 AP to cast (spendAP first in its
  // cost); Quick cards, extra deck units and tokens cost none. Creeping Parasite (old Flash) is Quick; War Drum pays 1 + its extra
  const paysAP = c =>
    JSON.stringify((c.defaultSpell.cost || [])[0]) === JSON.stringify(['spendAP', ['player', 'me'], num(1)]);
  eq(
    'AP: every Slow card from a hand costs 1 action point, nothing else does',
    EngineCards.all()
      .filter(
        c =>
          !c.capsule &&
          c.id !== '101_secret_twin' && // Slow, 0 AP as the owner wrote it
          c.frame !== 'character' && // a character has no default spell (owner 2026-12-18: its spells print their own costs)
          !(c.packs || []).some(p => p === 'MTG: Reality Fracture' || p.startsWith('YGO:'))
      ) // those print their own costs (owner 2026-12-12; YGO pack: a "1 AP" cost only where the owner writes it, 2026-12-14)
      .filter(c => paysAP(c) !== (c.defaultSpell.speed === 'Slow' && c.frame !== 'extraDeckUnit' && !c.token))
      .map(c => c.id),
    []
  );
  eq(
    'AP: Creeping Parasite is Quick (no AP), War Drum Slow; Depth Sea Fusion Recover is a Slow ability',
    (() => {
      const c = id => EngineCards.all().find(x => x.id === id);
      return [
        c('21_creeping_parasite').defaultSpell.speed,
        c('18_war_drum').defaultSpell.speed,
        c('30_depth_sea_fusion').activate.find(a => a.name === 'Recover').speed,
      ];
    })(),
    ['Quick', 'Slow', 'Slow']
  );
  eq(
    'shift: Hummingbird and Avatar shift left or right only (owner 2026-12-12)',
    ['1_red_hummingbird', '32_avatar_of_rabies'].map(id =>
      JSON.stringify(EngineCards.all().find(x => x.id === id)).includes('["shift",["self"],null,"horizontal"]')
    ),
    [true, true]
  );

  const none = { opp: {}, own: {} };
  // a begun game: decks of fillers, no stops; hands hold only the cards given (the opening hand goes to the GY)
  const game = (hand0, hand1) => {
    const st = Board.newState(pool.cards, Kit.cfg({ stops: [none, none] }));
    for (const p of [0, 1]) for (let i = 0; i < 12; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    Kit.toMain(st); // the test hero's Value spell (1 point)
    for (const p of [0, 1]) for (const id of st.hand[p].slice()) Board.move({ state: st, controller: p }, id, 'gy');
    const ids = [hand0 || [], hand1 || []].map((h, p) => h.map(id => Board.addCard(st, id, p, 'hand')));
    // Slow cards cost 1 action point (owner 2026-12-12: the port had left it out): 4 more each, so a test can cast and fight
    for (const p of [0, 1]) Engine.run(['gainAP', ['player', 'me'], ['value', 4]], { state: st, controller: p });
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
  const mains = (st, p) => run(st, ['summons', 'me', 'main'], p);
  // a summon of a pool card put by the rules (no stack), in a zone
  const put = (st, cardId, p, zone) => {
    const s = Board.summon(Engine.ctx({ state: st, controller: p }), cardId, p, p, zone, 'main');
    Turn.flow(st);
    return s;
  };

  // the avatar turn (owner 2026-12-19: the cards changed by the avatar update are tested in avatar games): both players are Village
  // Maidens (Value: gain 2 AP; Combat, 1 AP: an attack counter on each summoned unit; Passing: draw 2, end the turn; Fast attacks)
  const MAIDEN = '93_village_maiden';
  const agame = (hand0, hand1) => {
    const st = Board.newState(pool.cards, { stops: [none, none], avatars: [MAIDEN, MAIDEN], noRace: true, first: 0 });
    for (const p of [0, 1]) for (let i = 0; i < 12; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    settle(st); // the Value spell
    for (const p of [0, 1]) for (const id of st.hand[p].slice()) Board.move({ state: st, controller: p }, id, 'gy');
    const ids = [hand0 || [], hand1 || []].map((h, p) => h.map(id => Board.addCard(st, id, p, 'hand')));
    for (const p of [0, 1]) Engine.run(['gainAP', ['player', 'me'], ['value', 4]], { state: st, controller: p });
    return [st, ids];
  };
  const combatSpell = (st, p) => go(st, p, 'activate', { obj: 'player', i: 0 });
  // the turn player's Passing spell: the turn ends, the next player's Value spell resolves
  const passTurn = (st, p, pick) => {
    go(st, p, 'activate', { obj: 'player', i: 1 });
    return settle(st, pick);
  };
  const atkOn = (st, id) => run(st, ['counters', ['$v', [id]], ['string', 'attack']]);

  // ---- Heal: Quick. Gain 3 life.
  let [st, ids] = game(['2_heal']);
  eq(
    'Heal: cast, both pass: you gain 3',
    [cast(st, 0, ids[0][0]), life(settle(st), 0), at(st, ids[0][0])],
    [null, 23, 'gy']
  );

  // ---- Zap: Quick, spell HP 0 (still resolves). 1 damage to the foe.
  [st, ids] = game(['3_zap']);
  eq('Zap: Quick, spell HP 0 resolves: the foe takes 1', [cast(st, 0, ids[0][0]), life(settle(st), 1)], [null, 19]);

  // ---- Archer 3/2: Slow, front row: pay 1 life; 2 damage to the foe
  [st, ids] = game(['4_archer']);
  cast(st, 0, ids[0][0]);
  settle(st);
  const [archer] = mains(st, 0);
  eq(
    'Archer: the card resolves into a 3/2 main summon in a front zone: the card itself (owner 2026-12-13)',
    [power(st, archer), hp(st, archer), st.zones[st.objs[archer].place.zone].row, archer, st.gy[0].includes(archer)],
    [3, 2, 'front', ids[0][0], false]
  );
  eq(
    'Archer: Volley pays 1 life on the stack, the foe takes 2',
    [go(st, 0, 'activate', { obj: archer, i: 0 }), life(st, 0), life(settle(st), 1)],
    [null, 19, 18]
  );
  [st] = game();
  const backArcher = put(st, '4_archer', 0, 'z0f0');
  Board.place(st, backArcher, 'z0b0', 'main');
  check('Archer: not from the back row (cond)', go(st, 0, 'activate', { obj: backArcher, i: 0 }) !== null);

  // ---- Throwing Bandages: Quick. Remove 7 damage from target main summon.
  [st, ids] = game(['5_throwing_bandages']);
  const hurt = put(st, '9_shield_army', 1, 'z1f0');
  settle(st);
  run(st, ['dealDamage', ['$v', [hurt]], num(9), 'normal']);
  eq(
    'Bandages: 7 of the 9 damage removed from the target',
    [hp(st, hurt), cast(st, 0, ids[0][0]), hp(settle(st), hurt)],
    [1, null, 8]
  );
  [st, ids] = game(['5_throwing_bandages']);
  check('Bandages: no main summon on the board = no target, cannot be cast', cast(st, 0, ids[0][0]) !== null);

  // ---- Charm (enchantment, HP 5): Slow: exile your oldest GY card; draw 1
  [st, ids] = game(['6_charm']);
  st.gy[0].slice().forEach(id => Board.move({ state: st, controller: 0 }, id, 'exile'));
  cast(st, 0, ids[0][0]);
  settle(st);
  const [charm] = mains(st, 0);
  Board.addCard(st, 'filler', 0, 'gy'); // (the Charm card is on the board itself now: something else to exile)
  eq(
    'Charm: an enchantment summon in a back zone, HP 5',
    [st.zones[st.objs[charm].place.zone].row, hp(st, charm)],
    ['back', 5]
  );
  const oldest = st.gy[0][0],
    hand0 = st.hand[0].length;
  eq(
    'Charm: Recall exiles the oldest GY card (the cost) and draws 1',
    [go(st, 0, 'activate', { obj: charm, i: 0 }), at(st, oldest), settle(st).hand[0].length - hand0],
    [null, 'exile', 1]
  );
  st.gy[0].slice().forEach(id => Board.move({ state: st, controller: 0 }, id, 'exile'));
  eq(
    'Charm: an empty GY cannot pay the cost (refused)',
    [go(st, 0, 'activate', { obj: charm, i: 0 }), st.stack],
    ['cost', []]
  );

  // ---- Bolt: Quick, only with something below it: 3 damage to the stack object right below it
  [st, ids] = game(['filler'], ['7_bolt', '7_bolt']);
  go(st, 0, 'pass');
  check('Bolt: nothing below it on the stack = cannot be cast (cond)', cast(st, 1, ids[1][0]) !== null);
  [st, ids] = game(['filler'], ['7_bolt']);
  const h0 = st.hand[0].length;
  eq(
    'Bolt: 3 damage to the spell below (HP 1 -> -2): countered, it does nothing',
    [cast(st, 0, ids[0][0]), cast(st, 1, ids[1][0]), settle(st).hand[0].length - h0, at(st, ids[0][0])],
    [null, null, -1, 'gy']
  );

  // ---- action points in play: a Slow cast spends one; none left = refused (cost)
  [st, ids] = game(['4_archer', '4_archer']);
  const apA = Turn.ap(st, 0);
  eq('AP: casting Archer spends 1 action point', [cast(st, 0, ids[0][0]), apA - Turn.ap(settle(st), 0)], [null, 1]);
  run(st, ['spendAP', ['player', 'me'], num(Turn.ap(st, 0))], 0);
  eq('AP: no action point left = Archer cannot be cast', cast(st, 0, ids[0][1]), 'cost');
  // Depth Sea Fusion's Recover is Slow: only in its controller's own main step with the stack empty
  [st, ids] = game([], ['30_depth_sea_fusion']);
  Board.move({ state: st, controller: 1 }, ids[1][0], 'gy');
  eq("Recover: Slow, refused in the foe's turn", go(st, 1, 'activate', { obj: ids[1][0], i: 0 }), 'turn');

  // ---- a cost that cannot be paid is refused by the server before any question (owner 2026-12-12, replay seed 42601183: Vanguard
  // with no attack counter was offered and failed after its target, King Eye's clouds having turned the check off)
  [st, ids] = game(['filler']);
  put(st, '28_king_eye', 0, 'z0f1');
  const noCounterVan = put(st, '25_vanguard', 1, 'z1f2');
  settle(st);
  cast(st, 0, ids[0][0]);
  eq(
    'Vanguard: no attack counter = Spearpoint refused at once (cost), even with clouds among its targets',
    [st.turn.priority, go(st, 1, 'activate', { obj: noCounterVan, i: 0 }), !!st.choice],
    [1, 'cost', false]
  );
  check(
    'Vanguard: and not among the legal actions sent to the client',
    !EngineView.actions(st, 1).some(c => c.t === 'activate' && c.obj === noCounterVan)
  );
  settle(st);

  // ---- Red Hummingbird 2/1
  [st, ids] = game(['1_red_hummingbird']);
  let hand = st.hand[0].length;
  cast(st, 0, ids[0][0]);
  settle(st);
  const [bird] = mains(st, 0);
  eq('Hummingbird: enters, draws 1 (trigger)', st.hand[0].length - hand, 0); // -1 cast, +1 drawn
  const from = st.objs[bird].place.zone;
  Kit.combat(st, 0);
  go(st, 0, 'attack', { obj: bird });
  settle(st, o => (o.includes('yes') ? ['yes'] : o));
  check('Hummingbird: when it attacks you may shift it to an adjacent zone', st.objs[bird].place.zone !== from);
  [st] = game();
  const bird2 = put(st, '1_red_hummingbird', 0, 'z0f2');
  settle(st);
  const foeUnit = put(st, '9_shield_army', 1, 'z1f0');
  settle(st);
  Kit.endTurn(st, 0);
  const before = st.objs[bird2].place.zone;
  Kit.combat(st, 1);
  go(st, 1, 'attack', { obj: foeUnit });
  settle(st, o => (o.includes('yes') ? ['yes'] : o));
  check('Hummingbird: also when a foe summon attacks', st.objs[bird2].place.zone !== before);
  [st] = game();
  const bird3 = put(st, '1_red_hummingbird', 0, 'z0f2');
  settle(st);
  Board.move({ state: st, controller: 0 }, bird3, 'gy');
  const l0 = life(st, 0);
  eq(
    'Hummingbird: in the GY (the summon), Fast: exile it; gain 3',
    [go(st, 0, 'activate', { obj: bird3, i: 0 }), at(st, bird3), life(settle(st), 0) - l0],
    [null, 'exile', 3]
  );

  // ---- Black Hawk 1/0: when your Combat spell resolves: double its power 5 times, until end of turn (the avatar update)
  [st] = agame();
  const hawk = put(st, '8_black_hawk', 0, 'z0f1');
  eq('Black Hawk: alive at 0 HP', [st.objs[hawk].place.at, hp(st, hawk)], ['board', 0]);
  eq('Black Hawk: the Combat spell on the stack: power still 1', [combatSpell(st, 0), power(st, hawk)], [null, 1]);
  eq('Black Hawk: the Combat spell resolved: power 1 x 2^5 = 32', power(settle(st), hawk), 32);
  go(st, 0, 'attack', { obj: hawk });
  eq('Black Hawk: the attack hits for 32', life(settle(st), 1), -12);
  [st] = agame();
  const hawk2 = put(st, '8_black_hawk', 0, 'z0f1');
  combatSpell(st, 0);
  settle(st);
  eq('Black Hawk: back to 1 when the Passing spell resolves', power(passTurn(st, 0), hawk2), 1);

  // ---- Shield Army 0/10: enters: 2 Lesser copies (not again from the copies)
  [st, ids] = game(['9_shield_army']);
  cast(st, 0, ids[0][0]);
  settle(st);
  const army = mains(st, 0);
  eq(
    'Shield Army: three on the board, two of them Lesser copies; the copies do not copy again',
    [army.length, army.filter(s => st.objs[s].lesser).length],
    [3, 2]
  );
  eq(
    'Shield Army: the copies are 0/10 Shield Armies',
    army.map(s => [st.objs[s].source.cardId, power(st, s), hp(st, s)]),
    [
      ['9_shield_army', 0, 10],
      ['9_shield_army', 0, 10],
      ['9_shield_army', 0, 10],
    ]
  );
  const copy = army.find(s => st.objs[s].lesser);
  Board.move({ state: st, controller: 0 }, copy, 'gy');
  eq('Shield Army: a copy leaving the board vanishes', [at(st, copy), mains(st, 0).length], ['none', 2]);
  // ---- Superbolt: Slow. 20 damage to any target (a main summon or a player)
  [st, ids] = game(['10_superbolt', '10_superbolt']);
  const big = put(st, '9_shield_army', 1, 'z1f0');
  settle(st);
  eq(
    'Superbolt: a main summon (the first option): 20 damage kills a 0/10',
    [cast(st, 0, ids[0][0]), at(settle(st), big)],
    [null, 'gy']
  );
  eq(
    'Superbolt: a player (the only target left): the foe takes 20',
    [cast(st, 0, ids[0][1]), go(st, 0, 'answer', { ids: [1] }), life(settle(st), 1)],
    [null, null, 0]
  );

  // ---- GrainFall: Slow. Target player mills 10
  [st, ids] = game(['11_grainfall']);
  const deckFoe = st.deck[1].length;
  cast(st, 0, ids[0][0]);
  settle(st);
  eq('GrainFall: the first option is you: your deck mills 10', st.deck[0].length, Math.max(0, deckFoe - 10));
  [st, ids] = game(['11_grainfall']);
  cast(st, 0, ids[0][0]);
  go(st, 0, 'answer', { ids: [1] });
  eq(
    'GrainFall: target your foe: their deck mills 10',
    [st.choice, settle(st).deck[1].length],
    [null, Math.max(0, deckFoe - 10)]
  );

  // ---- Quick Intuition
  [st, ids] = game(['12_quick_intuition']);
  const guard = put(st, '9_shield_army', 0, 'z0f0');
  settle(st);
  for (let i = 0; i < 5; i++) Board.addCard(st, 'filler', 0, 'deck');
  eq('Quick Intuition: draws up to 7 in hand', [cast(st, 0, ids[0][0]), settle(st).hand[0].length], [null, 7]);
  run(st, ['dealDamage', ['$v', [guard]], num(5), 'normal']);
  eq('Quick Intuition: the target takes no damage this turn', hp(st, guard), 10);
  Kit.endTurn(st, 0);
  run(st, ['dealDamage', ['$v', [guard]], num(5), 'normal']);
  eq('Quick Intuition: damage again after the turn', hp(st, guard), 5);
  // GY ability: cancel a foe attack
  [st, ids] = game([], ['filler']);
  const qi = Board.addCard(st, '12_quick_intuition', 0, 'gy');
  Kit.endTurn(st, 0);
  const raider = put(st, '4_archer', 1, 'z1f2');
  Kit.combat(st, 1);
  go(st, 1, 'attack', { obj: raider });
  const l1 = life(st, 0);
  eq(
    'Quick Intuition: from the GY, Fast: exile it, cancel the foe attack',
    [go(st, 0, 'activate', { obj: qi, i: 0 }), at(st, qi), life(settle(st), 0)],
    [null, 'exile', l1]
  );

  // ---- Bolt Master: enters: a Superbolt from your deck into your hand
  [st, ids] = game(['13_bolt_master']);
  const sb = Board.addCard(st, '10_superbolt', 0, 'deck');
  cast(st, 0, ids[0][0]);
  eq('Bolt Master: the Superbolt goes from the deck to the hand', at(settle(st), sb), 'hand');

  // ---- Scout: Fast, a foe unit faces it: sacrifice; 3 damage to the foe units in its column (read when activated)
  [st] = game();
  const scout = put(st, '14_scout', 0, 'z0f2');
  const facing = put(st, '9_shield_army', 1, 'z1f2');
  settle(st);
  const side = put(st, '4_archer', 1, 'z1f3');
  eq(
    'Scout: sacrifice on the stack, 3 damage to the facing unit only',
    [go(st, 0, 'activate', { obj: scout, i: 0 }), at(st, scout), hp(settle(st), facing), hp(st, side)],
    [null, 'gy', 7, 2]
  );
  [st] = game();
  const lone = put(st, '14_scout', 0, 'z0f2');
  put(st, '9_shield_army', 1, 'z1f3');
  settle(st);
  eq('Scout: nobody facing it = cannot activate', go(st, 0, 'activate', { obj: lone, i: 0 }), 'cond');

  // ---- Infinity Wall: a full column: exile all, unusable for the rest of the game, back to hand
  [st, ids] = game(['15_infinity_wall']);
  const col = [
    put(st, '4_archer', 0, 'z0f1'),
    put(st, '6_charm', 0, 'z0b1'),
    put(st, '4_archer', 1, 'z1f1'),
    put(st, '6_charm', 1, 'z1b1'),
  ];
  settle(st);
  const keep = put(st, '4_archer', 0, 'z0f0');
  settle(st);
  eq(
    'Infinity Wall: exiles the column, comes back to hand',
    [cast(st, 0, ids[0][0]), col.map(x => at(settle(st), x)), st.objs[keep].place.at, at(st, ids[0][0])],
    [null, ['exile', 'exile', 'exile', 'exile'], 'board', 'hand']
  );
  eq(
    "Infinity Wall: the column's zones are unusable",
    ['z0f1', 'z0b1', 'z1f1', 'z1b1', 'z0f0'].map(k =>
      Board.rule(Engine.ctx({ state: st, controller: 0 }), 'canUseZone', k) ? 1 : 0
    ),
    [0, 0, 0, 0, 1]
  );
  check('Infinity Wall: no full column = cannot be cast', cast(st, 0, ids[0][0]) !== null);
  // ---- Ward: Fast, if you lost life: sacrifice it; gain 3
  [st] = game();
  const ward = put(st, '16_ward', 0, 'z0b0');
  settle(st);
  eq('Ward: no life lost = cannot', go(st, 0, 'activate', { obj: ward, i: 0 }), 'cond');
  run(st, ['dealDamage', ['$v', 0], num(4), 'normal']);
  eq(
    'Ward: after damage: into the GY (cost), gain 3',
    [go(st, 0, 'activate', { obj: ward, i: 0 }), at(st, ward), life(settle(st), 0)],
    [null, 'gy', 19]
  );
  [st] = game();
  const ward2 = put(st, '16_ward', 0, 'z0b0');
  settle(st);
  run(st, ['payLife', ['$v', 0], num(1)]);
  eq('Ward: paid life is lost life too (P6)', go(st, 0, 'activate', { obj: ward2, i: 0 }), null);

  // ---- War Drum + Drummer
  [st, ids] = game(['18_war_drum']);
  const foeNear = put(st, '9_shield_army', 1, 'z1f1'),
    foeFar = put(st, '4_archer', 1, 'z1f4');
  settle(st);
  const dead = put(st, '4_archer', 0, 'z0f4');
  settle(st);
  Board.move({ state: st, controller: 0 }, dead, 'gy');
  const apDrum = Turn.ap(st, 0);
  cast(st, 0, ids[0][0]);
  settle(st, o => (o.includes('no') ? ['no'] : o.includes('z0b1') ? ['z0b1'] : o));
  const [drum] = run(st, ['summons', ['player', 'me'], 'main']).filter(x => st.objs[x].source.cardId === '18_war_drum');
  const drummer = mains(st, 0).find(x => st.objs[x].source.cardId === '19_drummer');
  eq(
    'War Drum: in the back row, a Lesser Drummer in front; "no" = nothing more (only the cast\'s 1 AP spent, the GY unit stays)',
    [st.objs[drum].place.zone, st.objs[drummer].lesser, at(st, dead), apDrum - Turn.ap(st, 0)],
    ['z0b1', true, 'gy', 1]
  );
  eq(
    'War Drum: foe summons in its column and the adjacent ones get -1/-1 (power can go below 0), the far one does not',
    [power(st, foeNear), hp(st, foeNear), power(st, foeFar), hp(st, foeFar)],
    [-1, 9, 3, 2]
  );
  const drz = st.objs[drummer].place.zone,
    drCol = st.zones[drz].column;
  eq(
    'Drummer: your summons in its column and the adjacent ones get +1/+1 (itself too)',
    [power(st, drummer), hp(st, drummer)],
    [4, 4]
  );
  check('Drummer: placed in a front zone of yours', st.zones[drz].row === 'front' && drCol >= 0);
  [st, ids] = game(['18_war_drum']);
  const fallen = put(st, '4_archer', 0, 'z0f4');
  settle(st);
  Board.move({ state: st, controller: 0 }, fallen, 'gy');
  const foeLife = life(st, 1),
    apDrum2 = Turn.ap(st, 0);
  cast(st, 0, ids[0][0]);
  settle(st, o => (o.includes('yes') ? ['yes'] : o));
  eq(
    'War Drum: "yes": 1 more action point spent (2 with the cast), the unit returns and attacks (no counter, outside combat)',
    [apDrum2 - Turn.ap(st, 0), st.objs[fallen].place.at, foeLife - life(st, 1) > 0],
    [2, 'board', true]
  );

  // ---- Heaven and Sun: exile 5 with counters; each turn the foe gives one back
  [st, ids] = agame(['20_heaven_and_sun']);
  const exiled = st.deck[0].slice(0, 5);
  cast(st, 0, ids[0][0]);
  settle(st);
  const [hs] = mains(st, 0);
  eq(
    'Heaven and Sun: 5 deck cards exiled',
    exiled.map(x => at(st, x)),
    ['exile', 'exile', 'exile', 'exile', 'exile']
  );
  eq(
    'Heaven and Sun: a counter per name (all fillers: 5 "filler")',
    run(st, ['counters', ['$v', [hs]], ['string', 'filler']]),
    5
  );
  passTurn(st, 0);
  passTurn(st, 1);
  eq(
    'Heaven and Sun: your Value spell resolved: one returns to hand, its counter removed',
    [exiled.filter(x => at(st, x) === 'hand').length, run(st, ['counters', ['$v', [hs]], ['string', 'filler']])],
    [1, 4]
  );
  // ---- Creeping Parasite: modes unlocked by the foe's unit count, chosen when the trigger goes on the stack
  const parasiteGame = foeUnits => {
    const [g, gi] = game(['21_creeping_parasite']);
    const units = foeUnits.map((cid, i) => put(g, cid, 1, 'z1f' + i));
    settle(g);
    cast(g, 0, gi[0][0]);
    return [g, units];
  };
  // resolve the cast, stop when the mode choice comes
  const toMode = g => {
    for (
      let i = 0;
      i < 20 && !(g.choice && g.choice.about && g.choice.about.kind === 'mode') && (g.choice || g.stack.length);
      i++
    ) {
      if (g.choice) go(g, g.choice.player, 'answer', { ids: g.choice.options.slice(0, g.choice.n) });
      else go(g, g.turn.priority, 'pass');
    }
    return g.choice;
  };
  let [pg, pu] = parasiteGame(['4_archer']);
  eq('Parasite: 1 foe unit = modes 0+ and 1+ offered', toMode(pg).options, ['mode1', 'mode2']);
  [pg, pu] = parasiteGame(['4_archer', '4_archer', '8_black_hawk']);
  const ch = toMode(pg);
  eq('Parasite: 3 foe units = modes up to 3+', ch.options, ['mode1', 'mode2', 'mode3', 'mode4']);
  eq(
    'Parasite: each mode is shown by its written line (owner 2026-12-12: not "Mode 1")',
    ch.options.map(x => ch.about.labels[x]),
    [
      '0+: look at your foe’s hand and put a card from it into the GY.',
      '1+: deal 4 damage to any target (a main summon or a player).',
      '2+: take control of target foe unit.',
      '3+: cast a card from your hand, ignoring its condition.',
    ]
  );
  go(pg, 0, 'answer', { ids: ['mode3'] });
  settle(pg);
  eq(
    'Parasite: 2+ takes control of the target foe unit (it stays in its zone)',
    [Board.ctl(pg, pu[0]), pg.objs[pu[0]].place.zone],
    [0, 'z1f0']
  );
  [pg, pu] = parasiteGame(['4_archer', '4_archer', '8_black_hawk']);
  const ph = Board.addCard(pg, '2_heal', 0, 'hand');
  toMode(pg);
  go(pg, 0, 'answer', { ids: ['mode4'] });
  const lifeBefore = life(pg, 0);
  settle(pg);
  eq(
    'Parasite: 3+ casts a card from your hand for free (on the stack, then it resolves)',
    [at(pg, ph), life(pg, 0) - lifeBefore],
    ['gy', 3]
  );
  check(
    'Parasite: the free cast is logged as a cast (free)',
    pg.events.some(e => e.type === 'cast' && e.what === ph && e.free)
  );

  // ---- Double Summon: pay 3; cast 2 summon cards from your hand for free
  [st, ids] = game(['23_double_summon', '4_archer', '6_charm', '2_heal']);
  eq('Double Summon: pays 3 on the stack', [cast(st, 0, ids[0][0]), life(st, 0)], [null, 17]);
  settle(st);
  eq(
    'Double Summon: Archer and Charm are summoned, Heal (a spell) stays in hand',
    [
      mains(st, 0)
        .map(x => st.objs[x].source.cardId)
        .sort(),
      at(st, ids[0][3]),
    ],
    [['4_archer', '6_charm'], 'hand']
  );

  // ---- Ambush of the Night
  [st, ids] = game(['22_ambush_of_the_night', '4_archer']);
  const myGy = st.gy[0].slice(0, 2),
    foeGy = Board.addCard(st, '6_charm', 1, 'gy'),
    foeHand = st.hand[1].length;
  cast(st, 0, ids[0][0]);
  settle(st);
  eq(
    'Ambush: you draw 2 and return 2 GY cards; your Archer is cast for free',
    [myGy.map(x => at(st, x)), mains(st, 0).map(x => st.objs[x].source.cardId)],
    [['hand', 'hand'], ['4_archer']]
  );
  eq(
    'Ambush: your foe casts Charm from their GY for free (the card lands on their board) and draws 2 (+2 returned from their GY)',
    [mains(st, 1), st.hand[1].length - foeHand],
    [[foeGy], 4]
  );

  // ---- Deep Sea Shark 6/4 (the avatar update, owner 2026-12-19): enters: may pay 3: the foe's next Combat spell is countered (a
  // map on the foe player that ends itself; its point stays spent, it counts as their Combat spell); when your Combat spell
  // resolves for the first time this turn: may have the foe draw 5: activate your Combat spell again for free
  const yes = o => (o.includes('yes') ? ['yes'] : o),
    no = o => (o.includes('no') ? ['no'] : o);
  const maps = (st, p) => st.players[p].statuses.filter(x => x.kind === 'map').length;
  const sharkMaps = (st, p) => st.players[p].statuses.filter(x => x.kind === 'map' && x.name === 'canResolve').length;
  [st, ids] = agame(['24_deep_sea_shark']);
  cast(st, 0, ids[0][0]);
  settle(st, yes);
  const shark = ids[0][0];
  eq('Shark: "yes": pays 3, a map on the foe', [life(st, 0), sharkMaps(st, 1)], [17, 1]);
  passTurn(st, 0);
  const sharkFoe = put(st, '4_archer', 1, 'z1f0');
  settle(st);
  const ap1 = Turn.ap(st, 1);
  eq('Shark: the foe activates their Combat spell', [st.turn.player, combatSpell(st, 1)], [1, null]);
  settle(st);
  eq(
    'Shark: it is countered: no attack counter, its point spent, the map is gone, it counts as their Combat spell',
    [atkOn(st, sharkFoe), Turn.ap(st, 1), sharkMaps(st, 1), combatSpell(st, 1)],
    [0, ap1 - 1, 0, 'once']
  );
  passTurn(st, 1);
  passTurn(st, 0);
  combatSpell(st, 1);
  settle(st);
  eq('Shark: the foe’s next Combat spell resolves', atkOn(st, sharkFoe), 1);
  passTurn(st, 1);
  for (let i = 0; i < 10; i++) Board.addCard(st, 'filler', 1, 'deck');
  const deck1 = st.deck[1].length,
    ap0 = Turn.ap(st, 0);
  eq('Shark: your Combat spell', [st.turn.player, combatSpell(st, 0)], [0, null]);
  settle(st, yes);
  eq(
    'Shark: it resolved, "yes": the foe draws 5, your Combat spell again for free (2 counters, 1 point spent), no third',
    [st.deck[1].length, atkOn(st, shark), Turn.ap(st, 0), st.stack.length],
    [deck1 - 5, 2, ap0 - 1, 0]
  );
  [st, ids] = agame(['24_deep_sea_shark']);
  cast(st, 0, ids[0][0]);
  settle(st, no);
  eq('Shark: "no": no life paid, no map', [life(st, 0), sharkMaps(st, 1)], [20, 0]);
  const deck1b = st.deck[1].length;
  combatSpell(st, 0);
  settle(st, no);
  eq(
    'Shark: "no" after the Combat spell: no draw, one counter',
    [st.deck[1].length, atkOn(st, ids[0][0])],
    [deck1b, 1]
  );
  // ---- maps on players; a map that never reads prev replaces the call (lazy prev)
  [st, ids] = game([]);
  run(st, ['addMap', ['player', 'foe'], 'gainLife', num(0), 'turnEnd'], 0);
  run(st, ['gainLife', ['player', 'foe'], num(3)], 0);
  eq('maps: on a player; "to" without prev replaces the call (no life gained)', life(st, 1), 20);
  run(st, ['addMap', ['player', 'me'], 'gainLife', ['previousValue'], 'turnEnd'], 0);
  run(st, ['gainLife', ['player', 'me'], num(3)], 0);
  eq('maps: "to" = prev runs the older meaning', life(st, 0), 23);
  eq(
    'the old combat nodes are gone (owner 2026-12-19: the Combat spells give attack counters)',
    ['combatCost', 'enterCombat', 'combats', 'turnStep', 'onCombatStart', 'onCombatEnd', 'onTurnEnd'].filter(n =>
      NodeCatalog.NODES.some(x => x.id === n)
    ),
    []
  );
  // ---- Vanguard 2/3: Fast: spend an attack counter on this: 3 temporary non-lethal damage to target main summon
  [st, ids] = game([]);
  const van = put(st, '25_vanguard', 0, 'z0f0'),
    arch = put(st, '4_archer', 1, 'z1f2');
  const atk = (st, id) => run(st, ['counters', ['$v', [id]], ['string', 'attack']]);
  go(st, 0, 'activate', { obj: van, i: 0 });
  settle(st, o => (o.includes(arch) ? [arch] : o));
  eq('Vanguard: no attack counter: the cost fails, nothing happens', [st.stack.length, hp(st, arch)], [0, 2]);
  Kit.combat(st, 0);
  eq('Vanguard: the Combat spell adds an attack counter', atk(st, van), 1);
  go(st, 0, 'activate', { obj: van, i: 0 });
  go(st, 0, 'answer', { ids: [arch] });
  eq('Vanguard: activate: the counter is spent', atk(st, van), 0);
  settle(st);
  eq('Vanguard: the Archer (HP 2) takes 3 and lives (non-lethal)', [at(st, arch), hp(st, arch)], ['z1f2 main', -1]);
  eq('Vanguard: no counter left: cannot attack', go(st, 0, 'attack', { obj: van }), 'counter');
  Kit.endTurn(st, 0);
  eq('Vanguard: the damage was temporary', hp(st, arch), 2);
  Kit.combat(st, 1);
  eq('attack counters: the foe’s Combat spell gives the Archer one', atk(st, arch), 1);
  Kit.endTurn(st, 1);
  eq('attack counters: the test hero’s end when the turn ends (until the Passing spell resolves)', atk(st, arch), 0);
  // ---- The Vine 1/1: enters / your Value spell resolves: 4 times the closest zone without it or a Vine: its main to the GY, a
  // Vine there
  [st, ids] = agame([]);
  const foeArcher = put(st, '4_archer', 1, 'z1f2');
  const vine = put(st, '26_the_vine', 0, 'z0f2');
  settle(st);
  const vineZones = st =>
    Object.values(st.objs)
      .filter(o => Board.onBoard(o) && o.source.cardId === '27_vine_token')
      .map(o => o.place.zone)
      .sort();
  const vz = vineZones(st);
  eq(
    'The Vine: enters: 4 Vines, each 1 zone from it',
    [vz.length, vz.every(k => Board.distance(st, 'z0f2', k) === 1)],
    [4, true]
  );
  eq(
    'The Vine: the foe Archer facing it is replaced by a Vine you control',
    [at(st, foeArcher), vz.includes('z1f2')],
    ['gy', true]
  );
  check('The Vine: a back zone took a Vine', vz.includes('z0b2'));
  check('The Vine: the Vines are yours', mains(st, 0).length === 5);
  passTurn(st, 0);
  passTurn(st, 1);
  eq(
    'The Vine: your next Value spell resolved: 4 more',
    [st.turn.player, vineZones(st).length, at(st, vine)],
    [0, 8, 'z0f2 main']
  );
  // ---- King Eye 6/10: clouds over your other zones: your foe can't see them; targeting there picks a cloud, passed down
  [st, ids] = game([], ['10_superbolt', '10_superbolt']);
  const eye = put(st, '28_king_eye', 0, 'z0f0'),
    hidden = put(st, '4_archer', 0, 'z0f2');
  const v1 = EngineView.see(st, 1),
    v0 = EngineView.see(st, 0);
  eq(
    'King Eye: the foe sees a cloud, no summon; King Eye itself is seen',
    [v1.zones.z0f2.cloud, v1.zones.z0f2.main, !!v1.objs[hidden], v1.zones.z0f0.main],
    [true, null, false, eye]
  );
  eq('King Eye: you see your own zones', [!!v0.zones.z0f2.cloud, v0.zones.z0f2.main], [false, hidden]);
  go(st, 0, 'activate', { obj: hidden, i: 0 });
  eq(
    'King Eye: an ability from under a cloud seems to come from King Eye',
    EngineView.see(st, 1).objs[st.stack[0]].name,
    'King Eye'
  );
  settle(st);
  Kit.endTurn(st, 0);
  go(st, 1, 'cast', { card: ids[1][0] });
  const opts = st.choice.options;
  eq(
    'King Eye: the foe targets: every cloud (9 zones) instead of the hidden Archer; King Eye and players stay',
    [opts.includes(hidden), opts.filter(x => /^z0/.test(x)).length, opts.includes(eye)],
    [false, 9, true]
  );
  go(st, 1, 'answer', { ids: ['z0f2'] });
  settle(st);
  eq('King Eye: a cloud picked: the effect passes to the Archer underneath', at(st, hidden), 'gy');
  go(st, 1, 'cast', { card: ids[1][1] });
  go(st, 1, 'answer', { ids: ['z0f3'] });
  settle(st);
  eq(
    'King Eye: an empty cloud: nothing underneath, it fizzles',
    [life(st, 0), life(st, 1), at(st, eye)],
    [19, 18, 'z0f0 main']
  );
  // ---- Vanguard without an attack counter: its ability is not offered, however many targets there are
  [st] = game();
  const vg = put(st, '25_vanguard', 0, 'z0f1');
  put(st, '4_archer', 1, 'z1f1');
  put(st, '4_archer', 1, 'z1f2');
  const spear = () => EngineView.actions(st, 0).filter(a => a.t === 'activate' && a.obj === vg).length;
  eq(
    'Vanguard: no attack counter: refused when sent',
    [go(st, 0, 'activate', { obj: vg, i: 0 }), spear()],
    ['cost', 0]
  );
  Kit.combat(st, 0);
  eq('Vanguard: with its counter (the Combat spell): offered', spear(), 1);
  // a cloud could hide anything: what the foe of King Eye may try never depends on what is under the clouds
  const probe = Object.assign(NodeCatalog.setFrame(NodeCatalog.emptyCard(), 'spell'), { id: 'probe', name: 'probe' });
  Object.assign(probe.defaultSpell, {
    speed: 'Quick',
    params: [{ name: 't', value: ['target', 'me', ['summons', 'foe', 'main'], num(1), 'required'] }],
    cost: [
      ['payLife', ['player', 'me'], ['count', ['filter', ['param', 't'], ['greaterThan', ['power', ['it']], num(7)]]]],
    ],
    effect: [['draw', ['player', 'me'], num(1)]],
  });
  const probes = EngineLoader.load(EngineCards.all().concat([filler, probe]));
  const offered = under => {
    const g = Board.newState(probes.cards, { stops: [none, none] });
    for (const p of [0, 1]) for (let i = 0; i < 12; i++) Board.addCard(g, 'filler', p, 'deck');
    Turn.begin(g);
    put(g, '28_king_eye', 1, 'z1f0');
    if (under) put(g, under, 1, 'z1f2');
    const id = Board.addCard(g, 'probe', 0, 'hand');
    return EngineView.actions(g, 0).some(a => a.card === id);
  };
  eq('clouds: a cast is offered the same whatever they hide', [offered(null), offered('4_archer')], [true, true]);
  // ---- packs (owner 2026-12-13): every card that had no pack went into "beta"
  eq(
    'packs: the cards made before packs are all in "beta", and only those (91: Spirit of the Sand, an old card rebuilt 2026-12-17; 92 / 93: the test avatars Prisoner and Village Maiden, owner 2026-12-18; 94-103: 2026-12-22; 116 / 117: the test stage, 2026-12-23)',
    EngineCards.all()
      .filter(c => (c.packs || []).includes('beta'))
      .map(c => Number(c.id.split('_')[0]))
      .sort((a, b) => a - b),
    Array.from({ length: 34 }, (_, i) => i + 1).concat([
      91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101, 102, 103, 116, 117,
    ])
  );
});
