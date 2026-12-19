// engine-ygo-phase5-cards.js - pack "YGO: Tearlaments Ishizu" (owner 2026-12-16), phase 5: Diviner of the Herald, Herald of
// Orange Light, King of the Swamp, Predaplant Dragostapelia, El Shaddoll Winda, played through commands.
Tests.add('engine-ygo-phase5-cards', () => {
  const { eq } = Tests.ctx;
  const num = x => ['value', x],
    me = ['player', 'me'],
    v = x => ['$v', x];
  const C = NodeCatalog;
  const card = (id, frame, more) => Object.assign(C.setFrame(C.emptyCard(), frame), { id, name: id, spellHp: 1 }, more);
  const filler = card('filler', 'spell', { name: 'Filler' });
  filler.defaultSpell.effect = [['draw', me, num(1)]];
  const pup = card('pup', 'summonUnit', { name: 'Pup', summonPower: 1, summonHp: 1 });
  // a foe unit with a Fast activate on the board (stack HP 0)
  const buzzer = card('buzzer', 'summonUnit', { name: 'Buzzer', summonPower: 1, summonHp: 2 });
  buzzer.activate = [
    Object.assign(C.newSpell('activate', 'summonUnit'), {
      name: 'Buzz',
      speed: 'Fast',
      hp: 0,
      in: ['board'],
      effect: [['gainLife', me, num(1)]],
    }),
  ];
  const shade = card('shade', 'spell', { name: 'Shade', types: ['Shaddoll'] });
  shade.defaultSpell.effect = [['draw', me, num(1)]];
  const pool = EngineLoader.load(Kit.pool(EngineCards.all().concat([filler, pup, buzzer, shade])));
  eq('ygo phase 5: every card loads', pool.errors, []);
  const ID = {
    diviner: '76_diviner_of_the_herald',
    herald: '77_herald_of_orange_light',
    king: '78_king_of_the_swamp',
    drago: '79_predaplant_dragostapelia',
    winda: '80_el_shaddoll_winda',
    agido: '71_agido_the_ancient_sentinel',
    kelbek: '70_kelbek_the_ancient_vanguard',
    rul: '56_tearlaments_rulkallos',
    scheiren: '50_tearlaments_scheiren',
    instant: '65_instant_fusion',
  };
  eq(
    'ygo phase 5: no card has a Card Builder problem',
    ['diviner', 'herald', 'king', 'drago', 'winda'].flatMap(k =>
      C.validateCard(EngineCards.get(ID[k])).filter(e => e.level !== 'empty')
    ),
    []
  );
  const none = { opp: {}, own: {} };
  const game = (n = 15) => {
    const st = Board.newState(pool.cards, Kit.cfg({ stops: [none, none] }));
    for (const p of [0, 1]) for (let i = 0; i < n; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    Kit.toMain(st); // the test hero's Value spell (1 point)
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
  const pick = id => ch => (ch.options.includes(id) ? [id] : null);
  let st;

  // ======== Diviner of the Herald ========
  st = game();
  let dv = add(st, 'diviner', 0, 'hand'),
    ag = add(st, 'agido', 0, 'deck');
  eq('Diviner: cast from the hand (Slow, 0 AP)', !go(st, 0, 'cast', { card: dv }), true);
  settle(st, pick(ag));
  eq(
    'Diviner: summoned; it enters: a Fairy unit card from the deck to the GY',
    [at(st, dv), at(st, ag)],
    ['board', 'gy']
  );
  st = game();
  dv = add(st, 'diviner', 0, 'hand');
  ag = add(st, 'agido', 0, 'deck');
  go(st, 0, 'cast', { card: dv });
  settle(st, ch => (ch.options.includes('no') ? ['no'] : null));
  eq('Diviner: the enter trigger is optional', at(st, ag), 'deck');
  // sent from the board to the GY to pay a cost: a Fairy unit card from the deck to the hand
  st = game();
  dv = put(st, 'diviner', 0, 'z0f0');
  ag = add(st, 'agido', 0, 'deck');
  Board.move(Engine.ctx({ state: st, controller: 0 }), dv, 'gy', 'cost');
  settle(st, pick(ag));
  eq('Diviner: sent to the GY as a cost = a Fairy unit card to the hand', at(st, ag), 'hand');
  st = game();
  dv = put(st, 'diviner', 0, 'z0f0');
  ag = add(st, 'agido', 0, 'deck');
  run(st, ['move', v([dv]), 'gy'], 1);
  Turn.flow(st);
  eq('Diviner: moved to the GY by a spell: nothing', [at(st, ag), st.pending.length, !!st.choice], ['deck', 0, false]);

  // ======== Herald of Orange Light ========
  const heraldGame = () => {
    const s = game(),
      h = add(s, 'herald', 0, 'hand'),
      a = add(s, 'agido', 0, 'hand'),
      b = put(s, 'buzzer', 1, 'z1f0');
    go(s, 0, 'cast', { card: add(s, 'filler', 0, 'hand') }); // the foe gets priority
    return { s, h, a, b };
  };
  {
    const { s, h, a, b } = heraldGame();
    eq('Herald: the foe activates Buzz', !go(s, 1, 'activate', { obj: b, i: 0 }), true);
    const buzz = s.stack.find(x => s.objs[x].type === 'ability');
    const lifeFoe = life(s, 1);
    eq('Herald: activated from the hand at Fast speed', !go(s, 0, 'activate', { obj: h, i: 0 }), true);
    settle(s, ch => (ch.options.includes(buzz) ? [buzz] : ch.options.includes(a) ? [a] : null));
    eq('Herald: Herald and the other Fairy went to the GY as the cost', [at(s, h), at(s, a)], ['gy', 'gy']);
    eq('Herald: Buzz was countered (1 damage at stack HP 0)', life(s, 1), lifeFoe);
    eq('Herald: the summon Buzz came from took the sent Fairy’s printed power (3 ≥ its HP 2) and died', at(s, b), 'gy');
  }
  {
    // a foe unit card cast as a trigger (Kelbek) can be targeted; a plain cast of a foe unit card cannot
    const s = game(),
      h = add(s, 'herald', 0, 'hand');
    add(s, 'agido', 0, 'hand');
    const kel = add(s, 'kelbek', 1, 'hand');
    put(s, 'pup', 0, 'z0f0');
    run(s, ['mill', me, num(1)], 0); // my deck card to the GY sets Kelbek off
    Turn.flow(s);
    if (s.choice && s.choice.options.includes('yes')) go(s, s.choice.player, 'answer', { ids: ['yes'] });
    for (let i = 0; i < 4 && s.choice; i++) go(s, s.choice.player, 'answer', { ids: s.choice.options.slice(0, 1) });
    eq('Herald: Kelbek is on the stack, cast as a trigger', at(s, kel), 'stack');
    eq('Herald: can be activated against it', !go(s, 0, 'activate', { obj: h, i: 0 }), true);
    settle(s, ch => (ch.options.includes(kel) ? [kel] : null));
    eq('Herald: Kelbek was countered (to the GY)', at(s, kel), 'gy');
  }
  {
    const s = game(),
      h = add(s, 'herald', 0, 'hand');
    add(s, 'agido', 0, 'hand');
    Kit.endTurn(s, 0);
    settle(s);
    const p1 = add(s, 'pup', 1, 'hand');
    eq(
      'Herald: (the foe casts a unit card the plain way)',
      [!go(s, 1, 'cast', { card: p1 }), at(s, p1)],
      [true, 'stack']
    );
    eq('Herald: a plain cast of a unit card is not a target: refused', !!go(s, 0, 'activate', { obj: h, i: 0 }), true);
  }

  // ======== King of the Swamp ========
  st = game();
  const king = add(st, 'king', 0, 'hand');
  eq('King of the Swamp: never cast', !!go(st, 0, 'cast', { card: king }), true);
  const rul = add(st, 'rul', 0, 'extra'),
    sch = add(st, 'scheiren', 0, 'hand');
  eq(
    'King of the Swamp: stands in for a named material (Kitkallos) in hand',
    run(st, ['extraDeckRule', v([rul]), ['cards', me, 'hand']]),
    1
  );
  run(st, ['move', v([sch]), 'gy'], 0);
  add(st, 'pup', 0, 'hand');
  eq(
    'King of the Swamp: never for a slot that does not name a card (King + Pup)',
    run(st, ['extraDeckRule', v([rul]), ['cards', me, 'hand']]),
    0
  );
  st = game();
  const k2 = add(st, 'king', 0, 'hand'),
    inst = add(st, 'instant', 0, 'deck');
  eq('King of the Swamp: Swamp Call activated from the hand', !go(st, 0, 'activate', { obj: k2, i: 0 }), true);
  settle(st, pick(inst));
  eq(
    'King of the Swamp: discarded; a Fusion card from the deck to the hand',
    [at(st, k2), at(st, inst)],
    ['gy', 'hand']
  );

  // ======== Predaplant Dragostapelia ========
  {
    const s = game(),
      d = put(s, 'drago', 0, 'z0f0'),
      b = put(s, 'buzzer', 1, 'z1f0');
    eq('Dragostapelia: Predator Seed', !go(s, 0, 'activate', { obj: d, i: 0 }), true);
    settle(s, pick(b));
    eq('Dragostapelia: a predator counter on the foe unit', run(s, ['counters', v([b]), ['string', 'predator']]), 1);
    eq('Dragostapelia: once per turn', !!go(s, 0, 'activate', { obj: d, i: 0 }), true);
    go(s, 0, 'cast', { card: add(s, 'filler', 0, 'hand') });
    const lifeFoe = life(s, 1);
    go(s, 1, 'activate', { obj: b, i: 0 });
    const buzz = s.stack[0];
    eq(
      'Dragostapelia: Buzz from a summon with a counter waits on the stack at -2 (countered only when it would resolve)',
      [s.objs[buzz].place.at, run(s, ['stackHp', v(buzz)])],
      ['stack', -2]
    );
    settle(s);
    eq('Dragostapelia: ...then countered (stack HP 0 - 2)', life(s, 1), lifeFoe);
  }
  {
    // the regression the owner hit (2026-12-16): stack HP is read when it would resolve, so Dragostapelia leaving first saves it
    const s = game(),
      d = put(s, 'drago', 0, 'z0f0'),
      b = put(s, 'buzzer', 1, 'z1f0');
    go(s, 0, 'activate', { obj: d, i: 0 });
    settle(s, pick(b));
    go(s, 0, 'cast', { card: add(s, 'filler', 0, 'hand') });
    const lifeFoe = life(s, 1);
    go(s, 1, 'activate', { obj: b, i: 0 });
    run(s, ['move', v([d]), 'gy'], 1);
    settle(s);
    eq('Dragostapelia: gone before Buzz resolves: Buzz is back at 0 and resolves', life(s, 1), lifeFoe + 1);
  }
  {
    const s = game();
    put(s, 'drago', 0, 'z0f0');
    const b = put(s, 'buzzer', 1, 'z1f0');
    go(s, 0, 'cast', { card: add(s, 'filler', 0, 'hand') });
    const lifeFoe = life(s, 1);
    go(s, 1, 'activate', { obj: b, i: 0 });
    settle(s);
    eq('Dragostapelia: no counter = Buzz resolves', life(s, 1), lifeFoe + 1);
  }

  // ======== El Shaddoll Winda ========
  {
    const s = game(),
      w = put(s, 'winda', 0, 'z0f0'),
      p = add(s, 'pup', 0, 'hand');
    go(s, 0, 'cast', { card: p });
    settle(s);
    eq('Winda: its own arrival counted: my next summon is refused, the card goes to the GY', at(s, p), 'gy');
    eq('Winda: the foe’s first main summon arrives', !!run(s, ['SummonLesserUnit', 'pup', v([])], 1), true);
    eq('Winda: the foe’s second is refused', run(s, ['SummonLesserUnit', 'pup', v([])], 1), 0);
    run(s, ['dealDamage', v([w]), num(9), 'normal'], 1);
    Damage.check(s);
    eq('Winda: the foe’s spell damage does not kill it', at(s, w), 'board');
    run(s, ['dealDamage', v([w]), num(3), 'normal'], 0);
    Damage.check(s);
    eq('Winda: my own spell damage does (2 HP, 3 damage without the foe’s)', at(s, w), 'gy');
  }
  {
    const s = game(),
      w = put(s, 'winda', 0, 'z0f0'),
      sh = add(s, 'shade', 0, 'gy');
    run(s, ['move', v([w]), 'gy'], 1);
    settle(s, pick(sh));
    eq('Winda: sent to the GY by a spell: a non-unit Shaddoll card from the GY to the hand', at(s, sh), 'hand');
  }
  {
    const s = game(),
      w = put(s, 'winda', 0, 'z0f0');
    add(s, 'shade', 0, 'gy');
    Board.move(Engine.ctx({ state: s, controller: 0 }), w, 'gy', 'cost');
    Turn.flow(s);
    eq('Winda: sent to the GY as a cost: nothing', [s.pending.length, !!s.choice], [0, false]);
  }
});
