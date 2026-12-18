// engine-ygo-phase6-cards.js - pack "YGO: Tearlaments Ishizu" (owner 2026-12-17), phase 6: Mudragon of the Swamp, Baronne de
// Fleur, Divine Arsenal AA-ZEUS - Sky Thunder, Time Thief Redoer, Number 41: Bagooska, Underworld Goddess of the Closed World,
// Infinite Impermanence; and Spirit of the Sand (beta, rebuilt), played through commands.
Tests.add('engine-ygo-phase6-cards', () => {
  const { eq } = Tests.ctx;
  const num = x => ['value', x],
    me = ['player', 'me'],
    v = x => ['$v', x];
  const C = NodeCatalog;
  const card = (id, frame, more) => Object.assign(C.setFrame(C.emptyCard(), frame), { id, name: id, spellHp: 1 }, more);
  const filler = card('filler', 'spell', { name: 'Filler' });
  filler.defaultSpell.effect = [['draw', me, num(1)]];
  const pup = card('pup', 'summonUnit', { name: 'Pup', summonPower: 1, summonHp: 2 });
  const wyrmling = card('wyrmling', 'summonUnit', { name: 'Wyrmling', summonPower: 1, summonHp: 2, types: ['Wyrm'] });
  const act = (name, effect, more) =>
    Object.assign(C.newSpell('activate', 'summonUnit'), { name, speed: 'Fast', hp: 0, in: ['board'], effect }, more);
  // a foe unit with a Fast activate (stack HP 0)
  const buzzer = card('buzzer', 'summonUnit', { name: 'Buzzer', summonPower: 1, summonHp: 5 });
  buzzer.activate = [act('Buzz', [['gainLife', me, num(1)]])];
  // an enchantment with a Fast activate
  const bell = card('bell', 'summonEnchantment', { name: 'Bell', summonHp: 3 });
  bell.activate = [
    Object.assign(C.newSpell('activate', 'summonEnchantment'), {
      name: 'Ring',
      speed: 'Fast',
      hp: 0,
      in: ['board'],
      effect: [['gainLife', me, num(1)]],
    }),
  ];
  // a unit whose activate summons a unit card from its controller's GY
  const raiser = card('raiser', 'summonUnit', { name: 'Raiser', summonPower: 1, summonHp: 3 });
  raiser.activate = [
    act('Raise', [['move', ['param', 't'], 'board']], {
      params: [
        {
          name: 't',
          value: [
            'target',
            'me',
            ['filter', ['cards', me, 'gy'], ['isFrame', ['it'], 'summonUnit']],
            num(1),
            'required',
          ],
        },
      ],
    }),
  ];
  const zap = card('zap', 'spell', { name: 'Zap', defaultSpell: undefined });
  zap.defaultSpell = Object.assign(C.newSpell('default', 'spell'), {
    speed: 'Quick',
    effect: [['dealDamage', ['summons', 'foe', 'board', 'main'], num(1), 'normal']],
  });
  const snipe = card('snipe', 'spell', { name: 'Snipe' });
  snipe.defaultSpell = Object.assign(C.newSpell('default', 'spell'), {
    speed: 'Quick',
    params: [{ name: 't', value: ['target', 'me', ['summons', 'foe', 'board', 'main'], num(1), 'required'] }],
    effect: [['dealDamage', ['param', 't'], num(1), 'normal']],
  });
  // free: casts free (cost skipped) the extra deck units of its controller
  const free = card('free', 'spell', { name: 'Free' });
  free.defaultSpell.effect = [['castFree', ['cards', me, 'extra'], 'both']];
  const heal = card('heal', 'spell', { name: 'Heal' });
  heal.defaultSpell.effect = [['gainLife', me, num(3)]];
  const pool = EngineLoader.load(
    EngineCards.all().concat([filler, pup, wyrmling, buzzer, bell, raiser, zap, snipe, free, heal])
  );
  eq('ygo phase 6: every card loads', pool.errors, []);
  const ID = {
    gyCheck: '81_spell_summons_from_a_gy',
    mud: '84_mudragon_of_the_swamp',
    baronne: '85_baronne_de_fleur',
    zeus: '86_divine_arsenal_aa_zeus_sky_thunder',
    thief: '87_time_thief_redoer',
    tapir: '88_number_41_bagooska_the_terribly_tired_tapir',
    goddess: '89_underworld_goddess_of_the_closed_world',
    imp: '90_infinite_impermanence',
    sand: '91_spirit_of_the_sand',
    diviner: '76_diviner_of_the_herald',
    herald: '77_herald_of_orange_light',
    winda: '80_el_shaddoll_winda',
  };
  eq(
    'ygo phase 6: no card has a Card Builder problem',
    Object.values(ID).flatMap(id => C.validateCard(EngineCards.get(id)).filter(e => e.level !== 'empty')),
    []
  );
  eq(
    'Tuner: Diviner and Herald are Tuners',
    [ID.diviner, ID.herald].map(id => EngineCards.get(id).types),
    [
      ['Fairy', 'Tuner'],
      ['Fairy', 'Tuner'],
    ]
  );
  const none = { opp: {}, own: {} };
  // avatars: two Village Maidens, the avatar turn (owner 2026-12-19: the cards changed by the avatar update are tested there)
  const game = (n = 15, avatars) => {
    const st = Board.newState(
      pool.cards,
      Object.assign(
        { stops: [none, none] },
        avatars ? { avatars: ['93_village_maiden', '93_village_maiden'], noRace: true, first: 0 } : null
      )
    );
    for (const p of [0, 1]) for (let i = 0; i < n; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    if (avatars) settle(st); // the Value spell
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
  const put = (st, id, p, zone, role) => {
    const s = Board.summon(Engine.ctx({ state: st, controller: p }), ID[id] || id, p, p, zone, role || 'main');
    st.pending = [];
    return s;
  };
  const at = (st, id) => st.objs[id].place.at;
  const life = (st, p) => run(st, ['life', v(p)]);
  const hp = (st, id) => run(st, ['hp', v([id])]);
  const ap = (st, p) => st.ap[p].filter(x => !x.spent).length;
  const picks =
    (...ids) =>
    ch => {
      const got = ids.filter(x => ch.options.includes(x));
      return got.length ? got.slice(0, ch.n) : null;
    };
  const targetsFor = (st, p, from) => run(st, ['target', 'me', from, num(9), 'optional'], p);
  const casts = (st, p) =>
    EngineView.actions(st, p)
      .filter(c => c.t === 'cast')
      .map(c => c.card);
  const acts = (st, o) => Stack.activates(st, st.objs[o]).length;
  // the foe gets priority with my filler on the stack
  const passing = (st, p) => go(st, p, 'activate', { obj: 'player', i: 1 }); // the Passing spell
  const opening = st => go(st, 0, 'cast', { card: add(st, 'filler', 0, 'hand') });
  let st;

  // ======== Mudragon of the Swamp ========
  {
    st = game();
    const md = put(st, 'mud', 0, 'z0f0'),
      wy = put(st, 'wyrmling', 0, 'z0f1'),
      pu = put(st, 'pup', 0, 'z0f2'),
      dv = put(st, 'diviner', 0, 'z0f3');
    eq(
      'Mudragon: the foe cannot target it or a Wyrm of yours; a summon with no type or another type, yes',
      targetsFor(st, 1, ['summons', 'foe', 'board', 'main']).sort(),
      [pu, dv].sort()
    );
    eq('Mudragon: you can still target them', targetsFor(st, 0, ['summons', 'me', 'board', 'main']).length, 4);
    eq('Mudragon: Mud Shift (Fast, once per turn)', go(st, 0, 'activate', { obj: md, i: 0 }), null);
    settle(st, ch => (ch.options.includes('type:Fairy') ? ['type:Fairy'] : null));
    eq(
      'Mudragon: gained Fairy, kept Wyrm',
      [run(st, ['hasType', v([md]), 'Fairy']), run(st, ['hasType', v([md]), 'Wyrm'])],
      [1, 1]
    );
    eq('Mudragon: now the Fairy Diviner is protected too', targetsFor(st, 1, ['summons', 'foe', 'board', 'main']), [
      pu,
    ]);
    eq('Mudragon: Mud Shift once per turn', go(st, 0, 'activate', { obj: md, i: 0 }) !== null, true);
    go(st, 0, 'endTurn');
    settle(st);
    eq('Mudragon: the type lasts until the end of the turn', run(st, ['hasType', v([md]), 'Fairy']), 0);
    // its materials: two units that share no type (each with a type)
    const s2 = game(),
      m2 = add(s2, 'mud', 0, 'extra');
    put(s2, 'wyrmling', 0, 'z0f0');
    put(s2, 'pup', 0, 'z0f1');
    eq(
      'Mudragon rule: a Wyrm + a unit with no type: not met',
      run(s2, ['extraDeckRule', v([m2]), ['summons', 'me', 'board', 'main']]),
      0
    );
    put(s2, 'diviner', 0, 'z0f2');
    eq(
      'Mudragon rule: a Wyrm + a Fairy: met',
      run(s2, ['extraDeckRule', v([m2]), ['summons', 'me', 'board', 'main']]),
      1
    );
    eq('Mudragon: cannot cast itself', casts(s2, 0).includes(m2), false);
  }

  // ======== Baronne de Fleur ========
  {
    st = game();
    const b = add(st, 'baronne', 0, 'extra');
    const pu = put(st, 'pup', 0, 'z0f0');
    eq('Baronne: no Tuner: not castable', casts(st, 0).includes(b), false);
    const dv = put(st, 'diviner', 0, 'z0f1');
    eq('Baronne: a Tuner + a non-Tuner: cast from the extra deck', go(st, 0, 'cast', { card: b }), null);
    eq('Baronne: the materials went to the GY as the cost', [at(st, dv), at(st, pu)], ['gy', 'gy']);
    settle(st);
    eq('Baronne: summoned', at(st, b), 'board');
    eq('Baronne: its materials are recorded (materialsOf)', run(st, ['materialsOf', v([b])]).sort(), [dv, pu].sort());
    // Petal Storm: destroy a main summon
    const fz = put(st, 'pup', 1, 'z1f0');
    eq('Baronne: Petal Storm (Slow, once per turn)', go(st, 0, 'activate', { obj: b, i: 0 }), null);
    settle(st, picks(fz));
    eq('Baronne: the target went to the GY', at(st, fz), 'gy');
    // Fleur Guard: a foe unit's activate on the stack
    const bz = put(st, 'buzzer', 1, 'z1f1');
    opening(st);
    go(st, 1, 'activate', { obj: bz, i: 0 });
    const buzz = st.stack[0];
    const lifeFoe = life(st, 1);
    eq('Baronne: Fleur Guard at Fast speed', go(st, 0, 'activate', { obj: b, i: 1 }), null);
    settle(st, picks(buzz));
    eq('Baronne: Buzz countered (3 damage), Buzzer took 3', [life(st, 1), hp(st, bz)], [lifeFoe, 2]);
    eq('Baronne: it lost Fleur Guard (two activates left)', acts(st, b), 2);
    // Fleur Return: 1 AP, back to the extra deck, a unit card from the GY onto the board
    go(st, 0, 'endTurn');
    settle(st);
    go(st, 1, 'endTurn');
    settle(st);
    eq('Baronne: Fleur Guard is back? no: maps stay while it stays on the board', acts(st, b), 2);
    eq('Baronne: Fleur Return', go(st, 0, 'activate', { obj: b, i: 1 }), null);
    settle(st, picks(pu));
    eq(
      'Baronne: it went back to the extra deck, the Pup card is summoned',
      [at(st, b), at(st, pu)],
      ['extra', 'board']
    );
  }

  // ======== Divine Arsenal AA-ZEUS - Sky Thunder ========
  {
    st = game();
    const z = add(st, 'zeus', 0, 'extra');
    const pu = put(st, 'pup', 0, 'z0f0');
    eq('ZEUS: no unit with a support: not castable', casts(st, 0).includes(z), false);
    const sp = put(st, 'wyrmling', 0, 'z0f0', 'support');
    const was = ap(st, 0);
    eq('ZEUS: cast from the extra deck', go(st, 0, 'cast', { card: z }), null);
    settle(st);
    eq(
      'ZEUS: on top of the Pup: the Pup and its support beneath it, 1 AP paid',
      [st.zones.z0f0.main, st.zones.z0f0.supports, ap(st, 0)],
      [z, [pu, sp], was - 1]
    );
    // Arsenal Reload: another main summon of mine dies
    const other = put(st, 'pup', 0, 'z0f1');
    run(st, ['move', v([other]), 'gy'], 1);
    settle(st);
    eq('ZEUS: a main summon of mine died: its card beneath ZEUS', st.zones.z0f0.supports[0], other);
    // Sky Thunder: 2 supports to the GY, every other main summon to the GY
    const f1 = put(st, 'pup', 1, 'z1f0'),
      m1 = put(st, 'pup', 0, 'z0f2');
    eq('ZEUS: Sky Thunder', go(st, 0, 'activate', { obj: z, i: 0 }), null);
    settle(st, ch => (ch.options.includes('no') ? ['no'] : null)); // the deaths set off Reload: declined
    eq('ZEUS: 2 supports were sent as the cost', st.zones.z0f0.supports.length, 1);
    eq(
      'ZEUS: the other main summons went to the GY, ZEUS stays',
      [at(st, f1), at(st, m1), at(st, z)],
      ['gy', 'gy', 'board']
    );
  }

  // ======== Time Thief Redoer (the avatar update: Time Steal when my Value spell resolves; Time Thief's Return when a Passing spell
  // is put on the stack) ========
  {
    st = game(15, true);
    const t = add(st, 'thief', 0, 'extra'),
      a = put(st, 'pup', 0, 'z0f0'),
      b = put(st, 'wyrmling', 0, 'z0f1');
    const was = ap(st, 0);
    eq('Time Thief: cast from the extra deck (0 AP)', go(st, 0, 'cast', { card: t }), null);
    settle(st, ch => (ch.about && ch.about.kind === 'zone' ? (ch.options.includes('z0f1') ? ['z0f1'] : null) : null));
    eq(
      'Time Thief: in the zone of a material, both materials beneath',
      [st.objs[t].place.zone, st.zones.z0f1.supports.sort()],
      ['z0f1', [a, b].sort()]
    );
    eq('Time Thief: no AP', ap(st, 0), was);
    eq('Time Thief: its materials are recorded (materialsOf)', run(st, ['materialsOf', v([t])]).sort(), [a, b].sort());
    // Time Steal when my Value spell resolves
    passing(st, 0);
    settle(st);
    passing(st, 1);
    settle(st);
    const top = st.zones.z0f1.supports[0];
    eq(
      'Time Thief: Time Steal put a card of the foe’s deck beneath it (their top card)',
      [st.turn.player, st.objs[top].owner, st.objs[top].cardId],
      [0, 1, 'filler']
    );
    eq('Time Thief: a spell card lies there as a plain card', st.objs[top].type, 'card');
    // Time Redo: the spell support -> draw 1; the unit support -> exiled until the end of the turn
    const hand = st.hand[0].length;
    eq('Time Thief: Time Redo', go(st, 0, 'activate', { obj: t, i: 0 }), null);
    settle(st, picks(a, top));
    eq('Time Thief: the supports went to the GY as the cost', [at(st, a), at(st, top)], ['gy', 'gy']);
    eq('Time Thief: drew 1; exiled', [st.hand[0].length - hand, at(st, t)], [1, 'exile']);
    passing(st, 0);
    settle(st);
    eq('Time Thief: back on the board when the Passing spell was put on the stack', at(st, t), 'board');
    eq('Time Thief: its other material died with it when it left', at(st, b), 'gy');
  }
  {
    // the Enchantment branch: a foe main summon to the top of its owner's deck
    st = game();
    const t = put(st, 'thief', 0, 'z0f0'),
      e = put(st, 'bell', 0, 'z0f0', 'support'),
      fz = put(st, 'pup', 1, 'z1f0');
    go(st, 0, 'activate', { obj: t, i: 0 });
    settle(st, picks(e, fz));
    eq(
      'Time Thief: Enchantment: a foe main summon on top of its owner’s deck',
      [at(st, fz), st.deck[1][0]],
      ['deck', fz]
    );
  }
  {
    // cast free by a spell: no materials asked
    st = game();
    const t = add(st, 'thief', 0, 'extra');
    put(st, 'pup', 0, 'z0f0');
    put(st, 'pup', 0, 'z0f1');
    go(st, 0, 'cast', { card: add(st, 'free', 0, 'hand') });
    const asked = [];
    settle(st, ch => (asked.push(ch.about && ch.about.kind), null));
    eq(
      'Time Thief: cast free: summoned, nothing beneath, no material asked',
      [at(st, t), st.zones[st.objs[t].place.zone].supports, asked.includes('material')],
      ['board', [], false]
    );
  }
  {
    // a material gone at resolution: no summon, the card goes to the GY
    st = game();
    const t = add(st, 'thief', 0, 'extra'),
      a = put(st, 'pup', 0, 'z0f0');
    put(st, 'pup', 0, 'z0f1');
    go(st, 0, 'cast', { card: t });
    run(st, ['move', v([a]), 'gy'], 1);
    settle(st);
    eq('Time Thief: a material gone at resolution: not summoned, in the GY', at(st, t), 'gy');
  }

  // ======== Number 41: Bagooska ========
  {
    st = game();
    const g = add(st, 'tapir', 0, 'extra'),
      a = put(st, 'pup', 0, 'z0f0'),
      b = put(st, 'pup', 0, 'z0f1');
    const was = ap(st, 0);
    go(st, 0, 'cast', { card: g });
    settle(st);
    eq(
      'Bagooska: summoned with both materials beneath, 1 AP',
      [at(st, g), st.zones[st.objs[g].place.zone].supports.length, ap(st, 0)],
      ['board', 2, was - 1]
    );
    eq('Bagooska: the foe cannot target it', targetsFor(st, 1, ['summons', 'foe', 'board', 'main']), []);
    eq('Bagooska: the foe cannot send it to the GY', [run(st, ['move', v([g]), 'gy'], 1), at(st, g)], [0, 'board']);
    eq('Bagooska: the foe can return it to the hand (extra deck)', run(st, ['move', v([g]), 'hand'], 1), 1);
  }
  {
    st = game(15, true);
    const g = put(st, 'tapir', 0, 'z0f0'),
      s1 = put(st, 'pup', 0, 'z0f0', 'support'),
      bz = put(st, 'buzzer', 1, 'z1f0');
    // the foe's Buzz: stack HP -1, countered
    opening(st);
    go(st, 1, 'activate', { obj: bz, i: 0 });
    const lifeFoe = life(st, 1);
    settle(st);
    eq('Bagooska: a foe summon’s activate has stack HP -1: countered', life(st, 1), lifeFoe);
    // its own controller's activates are not touched
    const mine = put(st, 'buzzer', 0, 'z0f1');
    go(st, 0, 'activate', { obj: mine, i: 0 });
    const myLife = life(st, 0);
    settle(st);
    eq('Bagooska: my own summons’ activates resolve', life(st, 0), myLife + 1);
    // Terribly Tired: when my next Value spell resolves: send it or a support to the GY
    passing(st, 0);
    settle(st);
    passing(st, 1);
    settle(st, picks(s1));
    eq('Bagooska: my Value spell resolved: a support went to the GY', [at(st, s1), at(st, g)], ['gy', 'board']);
    passing(st, 0);
    settle(st);
    passing(st, 1);
    settle(st);
    eq('Bagooska: no support left: it sent itself', at(st, g), 'gy');
  }

  // ======== Underworld Goddess of the Closed World ========
  {
    st = game();
    const gd = add(st, 'goddess', 0, 'extra'),
      m = [put(st, 'pup', 0, 'z0f1'), put(st, 'pup', 0, 'z0f2')],
      f = [put(st, 'buzzer', 1, 'z1f0'), put(st, 'buzzer', 1, 'z1f1')],
      fz = put(st, 'pup', 1, 'z1f2'),
      w = put(st, 'winda', 0, 'z0f0'); // Winda arrives last: no other main arrival for me this turn while she stays
    eq('Goddess: (Winda stops a later arrival)', put(st, 'pup', 0, 'z0f3'), null);
    eq('Goddess: three of mine + one foe unit: castable', casts(st, 0).includes(gd), true);
    go(st, 0, 'cast', { card: gd });
    const asked = [];
    settle(st, ch => (asked.push(ch.options.slice()), picks(w, m[0], m[1], f[0])(ch)));
    eq(
      'Goddess: never offered a second foe unit for the last slot',
      asked.some(o => o.includes(f[0]) && o.includes(f[1]) && o.includes(m[0])),
      true
    );
    eq(
      'Goddess: with Winda among the materials she resolves normally (only the test’s own refusal)',
      [at(st, gd), (st.refusals || []).length],
      ['board', 1]
    );
    eq(
      'Goddess: the materials went to their owners’ GYs',
      [at(st, w), at(st, f[0]), st.gy[1].includes(f[0])],
      ['gy', 'gy', true]
    );
    eq('Goddess: Closed World: the foe’s main summons lost their spells', acts(st, f[1]), 0);
    // unaffected by the foe's stack spells that do not target her
    const z = add(st, 'zap', 1, 'hand'),
      sn = add(st, 'snipe', 1, 'hand');
    opening(st);
    go(st, 1, 'cast', { card: z });
    settle(st);
    eq('Goddess: an untargeted foe spell does not touch her', hp(st, gd), 5);
    opening(st);
    go(st, 1, 'cast', { card: sn });
    settle(st, picks(gd));
    eq('Goddess: a foe spell that targets her does', hp(st, gd), 4);
    eq('Goddess: (the foe pup was there all along)', at(st, fz), 'board');
  }
  {
    // Closed Gate: a foe spell that summons from a GY
    st = game();
    const gd = put(st, 'goddess', 0, 'z0f0'),
      r = put(st, 'raiser', 1, 'z1f0'),
      dead = add(st, 'pup', 1, 'gy'),
      bz = put(st, 'buzzer', 1, 'z1f1');
    const chk = x =>
      Engine.run(pool.cards[ID.gyCheck].defaultSpell.effect[0], { state: st, controller: 1, params: { x: [x] } });
    eq('check 81: Raise summons from a GY; Buzz does not', [chk(r), chk(bz)], [1, 0]);
    opening(st);
    go(st, 1, 'activate', { obj: r, i: 0 });
    settle(st, ch => (ch.player === 1 ? picks(dead)(ch) : null));
    // (it resolved: the foe's Raise summoned the Pup) - now again with Closed Gate
    const dead2 = add(st, 'pup', 1, 'gy');
    run(st, ['move', v([st.objs[dead].id]), 'gy'], 1);
    opening(st);
    go(st, 1, 'activate', { obj: r, i: 0 });
    if (st.choice) go(st, 1, 'answer', { ids: [dead2] });
    const raise = st.stack.find(x => st.objs[x].type === 'ability');
    eq('Goddess: Closed Gate on it', go(st, 0, 'activate', { obj: gd, i: 0 }), null);
    settle(st, picks(raise));
    eq('Goddess: Raise countered: the Pup card stays in the GY', at(st, dead2), 'gy');
  }

  // ======== Infinite Impermanence ========
  {
    st = game();
    const bz = put(st, 'buzzer', 1, 'z1f2'),
      be = put(st, 'bell', 1, 'z1b2'),
      other = put(st, 'bell', 1, 'z1b3'),
      imp = add(st, 'imp', 0, 'hand');
    opening(st);
    go(st, 1, 'activate', { obj: bz, i: 0 });
    const lifeFoe = life(st, 1);
    eq('Impermanence: cast (Quick) at a foe main summon', go(st, 0, 'cast', { card: imp }), null);
    settle(st, picks(bz));
    eq('Impermanence: Buzz on the stack took 5: countered', life(st, 1), lifeFoe);
    eq(
      'Impermanence: Buzzer lost its spells, the Bell in its column too, not the other Bell',
      [acts(st, bz), acts(st, be), acts(st, other)],
      [0, 0, 1]
    );
    // an enchantment entering a zone of that column this turn loses its spells too
    Board.summon(Engine.ctx({ state: st, controller: 0 }), 'bell', 0, 0, 'z0b2', 'main');
    settle(st);
    const lateBell = st.zones.z0b2.main;
    eq(
      'Impermanence: a Bell entering a zone of that column (mine too): the zone’s trigger strips it',
      acts(st, lateBell),
      0
    );
    Board.summon(Engine.ctx({ state: st, controller: 0 }), 'bell', 0, 0, 'z0b3', 'main');
    settle(st);
    eq('Impermanence: another column: nothing', acts(st, st.zones.z0b3.main), 1);
    go(st, 0, 'endTurn');
    settle(st);
    eq('Impermanence: all back at the end of the turn', [acts(st, bz), acts(st, be), acts(st, lateBell)], [1, 1, 1]);
  }

  // ======== Spirit of the Sand ========
  {
    st = game();
    const pu = put(st, 'pup', 0, 'z0f0');
    const s = add(st, 'sand', 0, 'hand');
    go(st, 0, 'cast', { card: s });
    settle(st, ch => (ch.about && ch.about.kind === 'mode' ? [ch.options[0]] : null));
    eq(
      'Spirit: red: nobody can target my main summons',
      [targetsFor(st, 1, ['summons', 'foe', 'board', 'main']), targetsFor(st, 0, ['summons', 'me', 'board', 'main'])],
      [[], []]
    );
    const was = life(st, 0);
    go(st, 0, 'cast', { card: add(st, 'heal', 0, 'hand') });
    settle(st);
    eq('Spirit: I cannot gain life any more', life(st, 0), was);
    eq('Spirit: (the Pup stays)', at(st, pu), 'board');
  }
  {
    st = game();
    const pu = put(st, 'pup', 0, 'z0f0');
    go(st, 0, 'cast', { card: add(st, 'sand', 0, 'hand') });
    settle(st, ch => (ch.about && ch.about.kind === 'mode' ? [ch.options[1]] : null));
    opening(st);
    go(st, 1, 'cast', { card: add(st, 'zap', 1, 'hand') });
    settle(st);
    eq('Spirit: blue: an untargeted spell does not touch it', hp(st, pu), 2);
    opening(st);
    go(st, 1, 'cast', { card: add(st, 'snipe', 1, 'hand') });
    settle(st, picks(pu));
    eq('Spirit: blue: a targeted spell does', hp(st, pu), 1);
  }
});
