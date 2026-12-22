// engine-ygo-phase4-cards.js - pack "YGO: Tearlaments Ishizu" (owner 2026-12-16), phase 4: Gravekeeper's Return (capsule), Kelbek
// the Ancient Vanguard, Agido the Ancient Sentinel, Mudora the Sword Oracle, Keldo the Sacred Protector, Gravekeeper's Trap,
// Exchange of the Spirit, played through commands.
Tests.add('engine-ygo-phase4-cards', () => {
  const { eq } = Tests.ctx;
  const num = x => ['value', x],
    me = ['player', 'me'],
    v = x => ['$v', x];
  const C = NodeCatalog;
  const card = (id, frame, more) => Object.assign(C.setFrame(C.emptyCard(), frame), { id, name: id, spellHp: 1 }, more);
  const filler = card('filler', 'spell', { name: 'Filler' });
  filler.defaultSpell.effect = [['draw', me, num(1)]];
  const pup = card('pup', 'summonUnit', { name: 'Pup', summonPower: 1, summonHp: 1 }),
    fairy = card('fairy', 'summonUnit', { name: 'Fairy', types: ['Fairy'], summonPower: 1, summonHp: 1 }),
    // a card with a GY trigger (sent to the GY: gain 1 life) and a GY activate (gain 2 life)
    ghost = card('ghost', 'summonUnit', { name: 'Ghost', summonPower: 1, summonHp: 1 });
  ghost.trigger = [
    Object.assign(C.newSpell('trigger', 'summonUnit'), {
      name: 'Wail',
      when: ['onMove', ['self'], 'any', 'gy'],
      may: false,
      in: ['gy'],
      effect: [['gainLife', me, num(1)]],
    }),
  ];
  ghost.activate = [
    Object.assign(C.newSpell('activate', 'summonUnit'), {
      name: 'Haunt',
      speed: 'Fast',
      in: ['gy'],
      effect: [['gainLife', me, num(2)]],
    }),
  ];
  const pool = EngineLoader.load(Kit.pool(EngineCards.all().concat([filler, pup, fairy, ghost])));
  eq('ygo phase 4: every card loads', pool.errors, []);
  const ID = {
    ret: '69_gravekeepers_return',
    kelbek: '70_kelbek_the_ancient_vanguard',
    agido: '71_agido_the_ancient_sentinel',
    mudora: '72_mudora_the_sword_oracle',
    keldo: '73_keldo_the_sacred_protector',
    trap: '74_gravekeepers_trap',
    ex: '75_exchange_of_the_spirit',
  };
  const none = { opp: {}, own: {} };
  // avatars: the avatar turn with these two characters (owner 2026-12-19: the cards changed by the avatar update)
  const game = (n = 15, avatars) => {
    const st = Board.newState(
      pool.cards,
      Object.assign({ stops: [none, none] }, avatars ? { avatars, noRace: true, first: 0 } : Kit.cfg())
    );
    for (const p of [0, 1]) for (let i = 0; i < n; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    settle(st); // the Value spell
    for (const p of [0, 1]) for (const id of st.hand[p].slice()) Board.move({ state: st, controller: p }, id, 'gy');
    return st;
  };
  const go = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));
  // answers: the picker's ids, else "yes" to a may, else the first options; passes until the stack is empty
  const settle = (st, pick) => {
    Turn.flow(st);
    for (let i = 0; i < 160 && (st.choice || st.stack.length); i++) {
      if (st.choice) {
        const o = st.choice.options,
          mine = pick && pick(st.choice);
        const ids = mine || (o.includes('yes') ? ['yes'] : o.slice(0, Math.max(st.choice.min || 0, 1)));
        go(st, st.choice.player, 'answer', { ids });
      } else go(st, st.turn.priority, 'pass');
    }
    return st;
  };
  const run = (st, n, p) => Engine.run(n, { state: st, controller: p || 0, choose: (w, o, k) => o.slice(0, k) });
  const add = (st, id, p, where) => Board.addCard(st, ID[id] || id, p, where);
  const put = (st, id, p, zone) => {
    const s = Board.summon(Engine.ctx({ state: st, controller: p }), ID[id] || id, p, p, zone, 'main');
    st.pending = [];
    return s;
  };
  const at = (st, id) => st.objs[id].place.at;
  const life = (st, p) => run(st, ['life', v(p)]);
  const apOf = (st, p) => st.ap[p].filter(x => !x.spent).length;
  const n = (st, p, pile) => st[pile][p].length;
  let st;

  // ======== Kelbek: cast only when foe cards go from their deck / hand to the GY ========
  st = game();
  let kel = add(st, 'kelbek', 0, 'hand');
  const foePup = put(st, 'pup', 1, 'z1f0');
  eq('Kelbek: never cast the usual way', go(st, 0, 'cast', { card: kel }), 'trigger');
  run(st, ['mill', ['player', 'foe'], num(3)], 0);
  eq('Kelbek: one pending cast for three foe cards milled', st.pending.length, 1);
  settle(st);
  eq(
    'Kelbek: summoned, the targeted foe unit returned to its owner’s hand',
    [at(st, kel), at(st, foePup)],
    ['board', 'hand']
  );
  st = game();
  kel = add(st, 'kelbek', 0, 'hand');
  run(st, ['mill', ['player', 'foe'], num(1)], 0);
  settle(st);
  eq('Kelbek: no foe unit to target = not cast', at(st, kel), 'hand');
  // a foe card discarded from the hand sets it off too
  st = game();
  kel = add(st, 'kelbek', 0, 'hand');
  put(st, 'pup', 1, 'z1f0');
  const foeCard = add(st, 'filler', 1, 'hand');
  run(st, ['move', v([foeCard]), 'gy'], 1);
  eq('Kelbek: a foe card going from hand to the GY sets it off', st.pending.length, 1);
  // ======== Kelbek: sent from the deck to the GY ========
  st = game();
  kel = add(st, 'kelbek', 0, 'deck');
  st.deck[0].splice(st.deck[0].indexOf(kel), 1);
  st.deck[0].unshift(kel); // the top
  const tr = add(st, 'trap', 0, 'gy');
  let before = [n(st, 0, 'gy'), n(st, 1, 'gy')];
  run(st, ['mill', me, num(1)], 0);
  settle(st);
  eq(
    'Kelbek falls: each player mills 5; no Exchange in the GY = no Trap back',
    [n(st, 0, 'gy') - before[0], n(st, 1, 'gy') - before[1], at(st, tr)],
    [6, 5, 'gy']
  );
  st = game();
  kel = add(st, 'kelbek', 0, 'deck');
  st.deck[0].splice(st.deck[0].indexOf(kel), 1);
  st.deck[0].unshift(kel);
  const tr2 = add(st, 'trap', 0, 'gy');
  add(st, 'ex', 0, 'gy');
  run(st, ['mill', me, num(1)], 0);
  settle(st, ch => (ch.options.includes(tr2) ? [tr2] : null));
  eq('Kelbek falls: Exchange in your GY = a Trap card returns to your hand', at(st, tr2), 'hand');

  // ======== Agido: summon itself, then a Fairy unit card from the GY ========
  st = game();
  const ag = add(st, 'agido', 0, 'hand'),
    fy = add(st, 'fairy', 0, 'gy');
  run(st, ['mill', ['player', 'foe'], num(2)], 0);
  settle(st);
  eq('Agido: summoned, then a Fairy unit card from your GY summoned', [at(st, ag), at(st, fy)], ['board', 'board']);
  st = game(30);
  const ag2 = add(st, 'agido', 0, 'deck');
  st.deck[0].splice(st.deck[0].indexOf(ag2), 1);
  st.deck[0].unshift(ag2);
  add(st, 'ex', 0, 'gy');
  before = [n(st, 0, 'gy'), n(st, 1, 'gy')];
  run(st, ['mill', me, num(1)], 0);
  settle(st, ch => (ch.options.includes(1) && ch.options.includes(0) ? [1] : null));
  eq(
    'Agido falls: each player mills 5, then (Exchange in your GY) the picked player mills 5 more',
    [n(st, 0, 'gy') - before[0], n(st, 1, 'gy') - before[1]],
    [6, 10]
  );

  // ======== Mudora / Keldo: discard another Fairy card, summon, search ========
  st = game();
  let mu = add(st, 'mudora', 0, 'hand');
  eq('Mudora: no other Fairy card to discard = cannot be cast', go(st, 0, 'cast', { card: mu }) !== null, true);
  const fodder = add(st, 'fairy', 0, 'hand'),
    gt = add(st, 'trap', 0, 'deck');
  eq('Mudora: cast with a Fairy card to discard', go(st, 0, 'cast', { card: mu }), null);
  settle(st);
  eq(
    'Mudora: the Fairy card discarded as a cost, summoned, Gravekeeper’s Trap added from the deck',
    [at(st, fodder), at(st, mu), at(st, gt)],
    ['gy', 'board', 'hand']
  );
  st = game();
  const ke = add(st, 'keldo', 0, 'hand');
  add(st, 'fairy', 0, 'hand');
  const deckIds = ['kelbek', 'agido', 'mudora', 'trap', 'ex', 'pup', 'filler'].map(id => add(st, id, 0, 'deck'));
  let offered = null;
  go(st, 0, 'cast', { card: ke });
  settle(st, ch => {
    if (!ch.options.includes(deckIds[0])) return null;
    offered = ch.options;
    return [deckIds[4]];
  });
  eq(
    'Keldo: offers Exchange and the cards that mention it (not a card that only has a name, not others)',
    deckIds.map(id => (offered || []).includes(id)),
    [true, true, true, true, true, false, false]
  );
  eq('Keldo: summoned, Exchange of the Spirit added', [at(st, ke), at(st, deckIds[4])], ['board', 'hand']);

  // ======== Mudora's GY activate: exile it, up to 3 GY cards (5 with Exchange) into the deck ========
  st = game();
  mu = add(st, 'mudora', 0, 'gy');
  const gys = [0, 1, 2, 3].map(i => add(st, 'filler', i % 2, 'gy'));
  let asked = null;
  eq('Mudora’s Return: activated from the GY', go(st, 0, 'activate', { obj: mu, i: 0 }), null);
  // the target question was asked on activation
  settle(st);
  eq('Mudora’s Return: this card was exiled as the cost', at(st, mu), 'exile');
  st = game();
  mu = add(st, 'mudora', 0, 'gy');
  add(st, 'ex', 0, 'gy');
  const six = [0, 1, 2, 3, 4, 5].map(i => add(st, 'filler', i % 2, 'gy'));
  Turn.flow(st);
  go(st, 0, 'activate', { obj: mu, i: 0 });
  asked = st.choice && { n: st.choice.n, min: st.choice.min };
  go(st, 0, 'answer', { ids: six.slice(0, 5) });
  settle(st);
  eq('Mudora’s Return: up to 5 with Exchange in your GY (none required)', asked, { n: 5, min: 0 });
  eq(
    'Mudora’s Return: the five targets went into their owners’ decks',
    six.map(id => at(st, id)),
    ['deck', 'deck', 'deck', 'deck', 'deck', 'gy']
  );
  void gys;

  // ======== Gravekeeper's Trap ========
  st = game();
  const t1 = add(st, 'trap', 0, 'hand');
  let ap0 = apOf(st, 0);
  eq('Trap: cast at Slow timing', go(st, 0, 'cast', { card: t1 }), null);
  settle(st);
  eq('Trap: summoned for 0 AP', [at(st, t1), apOf(st, 0)], ['board', ap0]);
  // the Seal: with Exchange in your GY, the foe's GY cards' trigger and activate spells cannot be used
  add(st, 'ex', 0, 'gy');
  const g1 = add(st, 'ghost', 1, 'hand');
  const lifeFoe = life(st, 1);
  run(st, ['move', v([g1]), 'gy'], 1);
  eq('Trap Seal: the foe’s card going to the GY does not trigger', (st.pending || []).length, 0);
  settle(st);
  eq('Trap Seal: no life gained by the foe', life(st, 1), lifeFoe);
  const p1 = add(st, 'ex', 0, 'hand');
  void p1;
  // the Call: once per turn, discard a card, a Gravekeeper unit card from the deck to the hand
  const gk = add(st, 'agido', 0, 'deck'),
    toss = add(st, 'filler', 0, 'hand');
  eq('Trap Call: activated', go(st, 0, 'activate', { obj: t1, i: 0 }), null);
  settle(st, ch => (ch.options.includes(toss) ? [toss] : null));
  eq('Trap Call: a card discarded, a Gravekeeper unit card added', [at(st, toss), at(st, gk)], ['gy', 'hand']);
  eq('Trap Call: once per turn', go(st, 0, 'activate', { obj: t1, i: 0 }), 'once');
  // Fast for 1 AP: in response
  st = game();
  const t2 = add(st, 'trap', 0, 'hand'),
    t3 = add(st, 'filler', 0, 'hand');
  go(st, 0, 'cast', { card: t3 });
  go(st, 1, 'pass');
  ap0 = apOf(st, 0);
  eq('Trap: cast in response (Fast)', go(st, 0, 'cast', { card: t2 }), null);
  eq('Trap: in response it costs 1 AP', apOf(st, 0), ap0 - 1);

  // the Omen and the Curse (the avatar update): a name declared when the foe's Value spell is put on the stack; the cards their Value
  // spell draws with that name are discarded. The foe is a Prisoner (Value spell: draw 1, gain 1 AP)
  {
    const st = game(15, ['93_village_maiden', '92_prisoner']);
    const tp = put(st, 'trap', 0, 'z0b0');
    let declared = null;
    const named = name => ch => {
      if (!ch.options.some(o => String(o).startsWith('name:'))) return null;
      declared = ch.player;
      return ['name:' + name];
    };
    const foeHand = n(st, 1, 'hand'),
      foeGy = n(st, 1, 'gy');
    go(st, 0, 'activate', { obj: 'player', i: 1 }); // my Passing spell
    settle(st, named('Filler'));
    eq(
      'Trap Omen: I declared a name when the foe’s Value spell was put on the stack',
      [declared, run(st, ['declaredThisTurn', v([tp])])],
      [0, 'Filler']
    );
    eq(
      'Trap Curse: the card the foe’s Value spell drew (named Filler) was discarded',
      [n(st, 1, 'hand') - foeHand, n(st, 1, 'gy') - foeGy, st.turn.player],
      [0, 1, 1]
    );
    eq(
      'Trap Curse: the drawn card was revealed',
      st.events.some(e => e.type === 'reveal' || e.type === 'revealed'),
      true
    );
    // a draw by anything else is not the Value spell's
    const before2 = n(st, 1, 'hand');
    run(st, ['draw', me, num(2)], 1);
    settle(st);
    eq('Trap Curse: a draw outside the Value spell discards nothing', n(st, 1, 'hand') - before2, 2);
  }
  // against a Village Maiden (her Value spell draws nothing): the Omen declares, the Curse has nothing to discard
  {
    const st = game(15, ['93_village_maiden', '93_village_maiden']);
    put(st, 'trap', 0, 'z0b0');
    const foeHand = n(st, 1, 'hand'),
      foeGy = n(st, 1, 'gy');
    go(st, 0, 'activate', { obj: 'player', i: 1 });
    settle(st, ch => (ch.options.some(o => String(o).startsWith('name:')) ? ['name:Filler'] : null));
    eq(
      'Trap Curse: a Village Maiden foe: nothing drawn, nothing discarded',
      [st.turn.player, n(st, 1, 'hand') - foeHand, n(st, 1, 'gy') - foeGy],
      [1, 0, 0]
    );
  }

  // ======== Exchange of the Spirit ========
  st = game(30);
  const x1 = add(st, 'ex', 0, 'hand');
  eq('Exchange: refused when a GY has 10 cards or fewer', go(st, 0, 'cast', { card: x1 }) !== null, true);
  run(st, ['mill', me, num(11)], 0);
  run(st, ['mill', ['player', 'foe'], num(12)], 0);
  st.pending = [];
  const sizes = [n(st, 0, 'deck'), n(st, 0, 'gy'), n(st, 1, 'deck'), n(st, 1, 'gy')];
  ap0 = apOf(st, 0);
  eq('Exchange: cast with 11+ cards in each GY', go(st, 0, 'cast', { card: x1 }), null);
  settle(st);
  eq(
    'Exchange: each player’s deck and GY swapped (Exchange itself then in the GY), 1 AP spent',
    [n(st, 0, 'deck'), n(st, 0, 'gy'), n(st, 1, 'deck'), n(st, 1, 'gy'), at(st, x1), apOf(st, 0)],
    [sizes[1], sizes[0] + 1, sizes[3], sizes[2], 'gy', ap0 - 1]
  );
});
