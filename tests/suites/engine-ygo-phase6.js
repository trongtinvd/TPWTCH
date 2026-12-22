// engine-ygo-phase6.js - the engine work for phase 6 of the "YGO: Tearlaments Ishizu" pack (owner 2026-12-17): casts from the
// place a default spell's "in" lists (an extra deck unit cast from the extra deck), the guarded extra deck default spell
// then(check, summonUnit ..), castWithoutCost
Tests.add('engine-ygo-phase6', () => {
  const { eq } = Tests.ctx;
  const num = x => ['value', x],
    me = ['player', 'me'];
  const C = NodeCatalog;
  const card = (id, frame, more) => Object.assign(C.setFrame(C.emptyCard(), frame), { id, name: id, spellHp: 1 }, more);
  const filler = card('filler', 'spell');
  filler.defaultSpell.effect = [['draw', me, num(1)]];
  const pup = card('pup', 'summonUnit', { name: 'Pup', summonPower: 1, summonHp: 1 });
  const unitRule = names => ({
    kind: 'rule',
    condition: null,
    materials: names.map(n => ({ name: n, where: ['isUnit', ['param', n]] })),
  });
  // titan: cast from the extra deck, 1 AP; its summon only when a unit of yours is on the board at resolution
  const titan = card('titan', 'extraDeckUnit', {
    name: 'Titan',
    summonPower: 3,
    summonHp: 3,
    summonRule: unitRule(['a']),
  });
  Object.assign(titan.defaultSpell, {
    in: ['extra'],
    cost: [['spendAP', me, num(1)]],
    effect: [['then', ['count', ['summons', 'me', 'main']], ['summonUnit', null, 'main']]],
  });
  // old: an extra deck unit as before (no in): only other spells summon it
  const old = card('old', 'extraDeckUnit', { name: 'Old', summonPower: 1, summonHp: 1, summonRule: unitRule(['a']) });
  // free: casts free (cost skipped) the extra deck units of its controller
  const free = card('free', 'spell', { name: 'Free' });
  free.defaultSpell.effect = [['castCards', ['cards', me, 'extra'], 'both']];
  // asker: reads castWithoutCost of itself on resolution: gains that much life
  const asker = card('asker', 'summonUnit', { name: 'Asker', summonPower: 1, summonHp: 1 });
  // (a param runs at resolution before the effect, while the card is still on the stack: the Time Thief pattern)
  asker.defaultSpell.params = [{ name: 'w', value: ['castWithoutCost', ['self']] }];
  asker.defaultSpell.effect = [
    ['summonUnit', null, 'main'],
    ['gainLife', me, ['param', 'w']],
  ];
  const freeAsker = card('freeAsker', 'spell', { name: 'Free asker' });
  freeAsker.defaultSpell.effect = [['castCards', ['cards', me, 'hand'], 'cost']];
  // ---- putBeneath, canBeTargeted / affects / canMove maps, targetsOf, declareName type
  const pass = (name, effect) =>
    Object.assign(C.newSpell('passive', 'summonUnit'), { name, in: ['board'], effect: [effect] });
  const foeP = ['players', 'foe'];
  const byFoe = ['count', ['intersect', ['callArg', 'player'], foeP]];
  // shell: the foe's spells cannot target it
  const shell = card('shell', 'summonUnit', { name: 'Shell', summonPower: 1, summonHp: 5, types: ['Rock'] });
  shell.passive = [pass('Hard', ['passiveMap', ['self'], 'canBeTargeted', ['and', ['previousValue'], ['not', byFoe]]])];
  // ghost: the foe's stack spells that do not target it do not touch it
  const ghost = card('ghost', 'summonUnit', { name: 'Ghost', summonPower: 1, summonHp: 5, types: ['Spirit'] });
  ghost.passive = [
    pass('Faint', [
      'passiveMap',
      ['self'],
      'canBeAffected',
      [
        'and',
        ['previousValue'],
        [
          'not',
          [
            'and',
            ['count', ['callArg', 'running']],
            byFoe,
            ['not', ['count', ['intersect', ['targetsOf', ['callArg', 'running']], ['self']]]],
          ],
        ],
      ],
    ]),
  ];
  // rock: the foe's effects cannot move it to the GY
  const rock = card('rock', 'summonUnit', { name: 'Rock', summonPower: 1, summonHp: 5 });
  rock.passive = [
    pass('Heavy', [
      'passiveMap',
      ['self'],
      'canMove',
      ['and', ['previousValue'], ['not', ['and', ['sameText', ['callArg', 'to'], ['string', 'gy']], byFoe]]],
    ]),
  ];
  // zap: 1 damage to every foe main summon (no target); snipe: 1 damage to a targeted foe main summon
  const zap = card('zap', 'spell', { name: 'Zap' });
  zap.defaultSpell.effect = [['dealDamage', ['summons', 'foe', 'main'], num(1), 'normal']];
  const snipe = card('snipe', 'spell', { name: 'Snipe' });
  snipe.defaultSpell.params = [{ name: 't', value: ['target', 'me', ['summons', 'foe', 'main'], num(1), 'required'] }];
  snipe.defaultSpell.effect = [['dealDamage', ['param', 't'], num(1), 'normal']];
  // gate: no main arrival for the foe while it is in its owner's hand (a hidden source) / on the board
  const gate = card('gate', 'summonUnit', { name: 'Gate', summonPower: 1, summonHp: 5 });
  gate.passive = [
    Object.assign(pass('Closed', ['passiveMap', ['players', 'foe'], 'canArrive', num(0)]), { in: ['board', 'hand'] }),
  ];
  // ward (a capsule): the zone trigger: a summon enters this zone -> its granter gains 1 life; bless grants it to the foe's front zones
  const ward = card('ward', 'spell', { name: 'Ward', capsule: true });
  ward.defaultSpell.effect = [['note', 'never cast']];
  ward.trigger = [
    Object.assign(C.newSpell('trigger', 'spell'), {
      name: 'Watch',
      hp: 1,
      when: ['onMove', ['summonsIn', ['self'], 'main'], 'any', 'board'],
      effect: [['gainLife', me, num(1)]],
    }),
  ];
  const bless = card('bless', 'spell', { name: 'Bless' });
  bless.defaultSpell.effect = [
    [
      'addMap',
      ['zones', 'foe', 'front', 'any'],
      'spellsOf',
      ['union', ['previousValue'], ['printedSpells', 'ward']],
      'turnEnd',
    ],
  ];
  // owner 2026-12-17 (playtest, Baronne de Fleur): a spell never targets itself. mirror (Quick spell) and glass's Fast activate
  // target any stack object
  const anyStack = ['target', 'me', ['stackObjects', 'any'], num(1), 'required'];
  const mirror = card('mirror', 'spell', { name: 'Mirror' });
  Object.assign(mirror.defaultSpell, { speed: 'Quick', effect: [['damageStack', anyStack, num(1)]] });
  const glass = card('glass', 'summonUnit', { name: 'Glass', summonPower: 1, summonHp: 1 });
  glass.activate = [
    Object.assign(C.newSpell('activate', 'spell'), {
      name: 'Crack',
      speed: 'Fast',
      in: ['board'],
      effect: [['damageStack', anyStack, num(1)]],
    }),
  ];
  const pool = EngineLoader.load(
    Kit.pool([
      mirror,
      glass,
      filler,
      pup,
      titan,
      old,
      free,
      asker,
      freeAsker,
      shell,
      ghost,
      rock,
      zap,
      snipe,
      gate,
      ward,
      bless,
    ])
  );
  eq('ygo phase 6 engine: fixture cards load', pool.errors, []);
  eq(
    'validator: the fixture cards are valid',
    [titan, old, free, asker, freeAsker, shell, ghost, rock, zap, snipe, gate, ward, bless].flatMap(c =>
      C.validateCard(c).filter(e => e.level === 'error')
    ),
    []
  );

  const none = { opp: {}, own: {} };
  const game = () => {
    const st = Board.newState(pool.cards, Kit.cfg({ stops: [none, none] }));
    for (const p of [0, 1]) for (let i = 0; i < 12; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    Kit.toMain(st); // the test hero's Value spell (1 point)
    return st;
  };
  const go = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));
  const answer = (st, ids) => go(st, st.choice.player, 'answer', { ids });
  const passAll = st => {
    for (let i = 0; i < 40 && (st.stack.length || st.choice); i++)
      if (st.choice) answer(st, st.choice.options.slice(0, st.choice.n));
      else go(st, st.turn.priority, 'pass');
  };
  const add = (st, id, p, where) => Board.addCard(st, id, p, where);
  const put = (st, id, p, zone, role) => {
    const s = Board.summon(Engine.ctx({ state: st, controller: p }), id, p, p, zone, role || 'main');
    st.pending = [];
    return s;
  };
  const apOf = st => st.ap[0].filter(x => !x.spent).length;
  const life = st => Engine.run(['life', ['$v', 0]], { state: st, controller: 0 });
  const casts = (st, p) =>
    EngineView.actions(st, p)
      .filter(c => c.t === 'cast')
      .map(c => c.card);

  // ======== casts from the extra deck ========
  {
    const st = game();
    const t = add(st, 'titan', 0, 'extra'),
      o = add(st, 'old', 0, 'extra');
    eq(
      'cast from extra: listed for a default spell with in: extra, not for an old extra deck unit',
      [casts(st, 0).includes(t), casts(st, 0).includes(o)],
      [true, false]
    );
    eq('cast from extra: an old extra deck unit is refused', go(st, 0, 'cast', { card: o }), 'card');
    eq('cast from extra: the foe cannot cast it', go(st, 1, 'cast', { card: t }), 'card');
    put(st, 'pup', 0, 'z0f0');
    const ap = apOf(st);
    eq('cast from extra: allowed', go(st, 0, 'cast', { card: t }), null);
    eq('cast from extra: on the stack, its cost paid', [st.objs[t].place.at, apOf(st)], ['stack', ap - 1]);
    passAll(st);
    eq('cast from extra: resolves onto the board', st.objs[t].place.at, 'board');
  }
  {
    // the guard: no unit of yours at resolution = no summon, the card goes to the GY (a failed summoning cast)
    const st = game();
    const t = add(st, 'titan', 0, 'extra');
    eq(
      'guarded default: cast with no unit on the board is allowed (the check is in the effect)',
      go(st, 0, 'cast', { card: t }),
      null
    );
    passAll(st);
    eq('guarded default: the check fails: no summon, the card is in the GY', st.objs[t].place.at, 'gy');
  }
  {
    // a hand card's default spell still needs the hand
    const st = game();
    const p = add(st, 'pup', 0, 'gy');
    eq('cast: a card in the GY whose default spell names no GY is refused', go(st, 0, 'cast', { card: p }), 'card');
  }

  // ======== castWithoutCost ========
  {
    const st = game();
    const a = add(st, 'asker', 0, 'hand');
    const was = life(st);
    go(st, 0, 'cast', { card: a });
    passAll(st);
    eq('castWithoutCost: a plain cast = 0', life(st), was);
  }
  {
    const st = game();
    add(st, 'asker', 0, 'hand');
    const f = add(st, 'freeAsker', 0, 'hand');
    const was = life(st);
    go(st, 0, 'cast', { card: f });
    passAll(st);
    eq('castWithoutCost: cast free with its cost skipped = 1', life(st), was + 1);
  }
  {
    const st = game();
    const t = add(st, 'titan', 0, 'extra'),
      f = add(st, 'free', 0, 'hand');
    put(st, 'pup', 0, 'z0f0');
    const ap = apOf(st);
    go(st, 0, 'cast', { card: f });
    passAll(st);
    eq(
      'castCards of an extra deck unit with in: extra: no AP paid, it arrives',
      [st.objs[t].place.at, apOf(st)],
      ['board', ap]
    );
  }
  // ======== putBeneath ========
  const runAs = (st, n, p, self) =>
    Engine.run(n, { state: st, controller: p, self, choose: (w, o, k) => o.slice(0, k) });
  const v = x => ['$v', x];
  const zoneOf = (st, id) => st.objs[id].place;
  {
    const st = game();
    const m = put(st, 'pup', 0, 'z0f0'),
      u = add(st, 'pup', 1, 'deck'), // a foe's unit card
      sp = add(st, 'filler', 1, 'deck'); // a foe's spell card
    eq(
      'putBeneath: a unit card and a spell card from the foe’s deck',
      runAs(st, ['putBeneath', v([u, sp]), v([m])], 0),
      2
    );
    eq(
      'putBeneath: the unit card is summoned there as a support',
      [st.objs[u].type, zoneOf(st, u).role, zoneOf(st, u).zone],
      ['summon', 'support', 'z0f0']
    );
    eq(
      'putBeneath: the spell card lies there as a plain card',
      [st.objs[sp].type, zoneOf(st, sp).role],
      ['card', 'support']
    );
    eq('putBeneath: the newest on top', st.zones.z0f0.supports, [sp, u]);
    eq('putBeneath: no main arrival counted', runAs(st, ['history', v(0), 'mainSummons', 'turn'], 0), 1);
    eq('summons: the plain card is no summon', runAs(st, ['summons', 'any', 'support'], 0), [u]);
    eq('summonsIn: the plain card counts as a support', runAs(st, ['summonsIn', v(['z0f0']), 'support'], 0), [sp, u]);
    eq('isFrame: reads the plain card’s frame', runAs(st, ['isFrame', v([sp]), 'spell'], 0), 1);
    eq('rise: a plain card never rises', runAs(st, ['riseToMain', v([sp])], 0), 0);
    eq('putBeneath: already beneath it = 0', runAs(st, ['putBeneath', v([u]), v([m])], 0), 0);
    eq('putBeneath: the main itself = 0', runAs(st, ['putBeneath', v([m]), v([m])], 0), 0);
    // a shift takes the plain card along
    eq(
      'shift: the plain card goes along',
      [runAs(st, ['shift', v(m), v(['z0f1'])], 0), zoneOf(st, sp).zone],
      [1, 'z0f1']
    );
    // a main from another zone brings its supports
    const m2 = put(st, 'pup', 0, 'z0f3'),
      s2 = put(st, 'pup', 0, 'z0f3', 'support');
    eq('putBeneath: a main with its support', runAs(st, ['putBeneath', v([m2]), v([m])], 0), 1);
    eq(
      'putBeneath: both beneath, the main above its support, nothing died',
      [st.zones.z0f1.supports, st.zones.z0f3.main, st.objs[s2].place.at],
      [[m2, s2, sp, u], null, 'board']
    );
    // the main leaves: the summoned supports and the plain card go to their owners' GYs
    eq('main leaves: moved', runAs(st, ['move', v([m]), 'gy'], 0), 1);
    eq(
      'main leaves: everything beneath went to its owner’s GY',
      [u, sp, m2, s2].map(x => [st.objs[x].place.at, st.objs[x].type]),
      [
        ['gy', 'card'],
        ['gy', 'card'],
        ['gy', 'card'],
        ['gy', 'card'],
      ]
    );
    eq('main leaves: the foe’s cards in the foe’s GY', [st.gy[1].includes(u), st.gy[1].includes(sp)], [true, true]);
  }
  {
    // a spell card can not be moved onto the board any other way
    const st = game();
    const sp = add(st, 'filler', 0, 'gy');
    eq('move: a spell card to the board is still refused', runAs(st, ['move', v([sp]), 'board'], 0), 0);
  }

  // ======== canBeTargeted / affects / canMove: maps on the object ========
  {
    const st = game();
    const sh = put(st, 'shell', 1, 'z1f0'),
      pu = put(st, 'pup', 1, 'z1f1');
    eq(
      'canBeTargeted map: the foe cannot target Shell',
      runAs(st, ['target', 'me', ['summons', 'foe', 'main'], num(2)], 0),
      [pu]
    );
    eq('canBeTargeted map: its controller can', runAs(st, ['target', 'me', v([sh, pu]), num(2)], 1).length, 2);
  }
  {
    const st = game();
    const g = put(st, 'ghost', 1, 'z1f0'),
      pu = put(st, 'pup', 1, 'z1f1');
    const hp = x => runAs(st, ['hp', v(x)], 0);
    go(st, 0, 'cast', { card: add(st, 'zap', 0, 'hand') });
    passAll(st);
    eq('affects map: an untargeted foe spell skips Ghost, hits the other', [hp(g), hp(pu)], [5, 0]);
    go(st, 0, 'cast', { card: add(st, 'snipe', 0, 'hand') });
    passAll(st);
    eq('affects map: a foe spell that targets Ghost touches it', hp(g), 4);
    eq(
      'affects map: a passive or rule (no stack object) still touches it',
      runAs(st, ['dealDamage', v([g]), num(1), 'normal'], 0),
      1
    );
    eq(
      'affects map: its controller’s spells touch it',
      [runAs(st, ['dealDamage', v([g]), num(1), 'normal'], 1), hp(g)],
      [1, 2]
    );
  }
  {
    const st = game();
    const r = put(st, 'rock', 1, 'z1f0');
    eq(
      'canMove map: a foe effect cannot move Rock to the GY',
      [runAs(st, ['move', v([r]), 'gy'], 0), st.objs[r].place.at],
      [0, 'board']
    );
    eq('canMove map: to the hand is allowed', runAs(st, ['move', v([r]), 'hand'], 0), 1);
    const r2 = put(st, 'rock', 1, 'z1f1');
    eq('canMove map: its controller’s effect moves it', runAs(st, ['move', v([r2]), 'gy'], 1), 1);
    const r3 = put(st, 'rock', 1, 'z1f2');
    eq(
      'canMove map: a rule move (a death) is not asked',
      Board.moveAll(Engine.ctx({ state: st, controller: 0 }), [r3], 'gy', 'rule'),
      1
    );
    eq('canMove: 1 by default', runAs(st, ['canMove', v([r3]), v('gy'), v([]), v([]), v([0])], 0), 1);
  }

  // ======== targetsOf ========
  {
    const st = game();
    const pu = put(st, 'pup', 1, 'z1f0');
    go(st, 0, 'cast', { card: add(st, 'snipe', 0, 'hand') });
    const sn = st.stack[0];
    eq('targetsOf: a stack object’s declared targets', runAs(st, ['targetsOf', v([sn])], 0), [pu]);
    eq('targetsOf: anything else = empty', runAs(st, ['targetsOf', v([pu])], 0), []);
  }

  // ======== declareName type ========
  {
    const st = game();
    let opts = null;
    const n = Engine.run(['declareName', me, 'type'], {
      state: st,
      controller: 0,
      self: null,
      choose: (w, o, k, about) => ((opts = { o, about }), ['type:Spirit']),
    });
    eq(
      'declareName type: offers the pool’s types, never summoned',
      [n, opts.o, opts.about.kind],
      [1, ['type:Rock', 'type:Spirit'], 'type']
    );
    const e = st.events[st.events.length - 1];
    eq('declareName type: the event says the kind', [e.type, e.name, e.kind], ['declared', 'Spirit', 'type']);
  }
  // ======== a refused arrival names what refused it ========
  {
    const st = game();
    const g = put(st, 'gate', 1, 'z1f0');
    const c = add(st, 'pup', 0, 'hand');
    eq('refused: the cast is allowed', go(st, 0, 'cast', { card: c }), null);
    passAll(st);
    const e = st.events.filter(x => x.type === 'arrivalRefused').pop();
    eq(
      'refused: an arrivalRefused note with the card and the map’s owner',
      [e.player, e.what, e.cardId, e.source, e.spell],
      [0, c, 'pup', g, 'Closed']
    );
    eq('refused: the card went to the GY', st.objs[c].place.at, 'gy');
    eq(
      'refused: the log names Gate',
      EngineNarrate.line(st, e, 0),
      'Pup can’t arrive on the board for you: Gate (Closed) stops it'
    );
    const v0 = EngineView.see(st, 0);
    eq(
      'refused: the seat view lists it',
      v0.refused.map(r => [r.name, r.source, r.spell]),
      [['Pup', g, 'Closed']]
    );
    eq('refused: a Lesser Summon refused too', runAs(st, ['summonLesserUnit', 'pup', v([])], 0), 0);
    eq(
      'refused: its note has no object, the card id',
      [st.refusals.length, st.refusals[1].what, st.refusals[1].cardId],
      [2, null, 'pup']
    );
  }
  {
    // a source in its owner's hand: hidden from the other seat
    const st = game();
    const g = add(st, 'gate', 1, 'hand');
    eq('refused (hidden): refused', runAs(st, ['summonLesserUnit', 'pup', v([])], 0), 0);
    const e = st.refusals[0];
    eq('refused (hidden): the note has the real source', e.source, g);
    eq(
      'refused (hidden): seat 0 does not see the card',
      EngineView.see(st, 0).objs[EngineView.see(st, 0).refused[0].source].hidden,
      true
    );
    eq(
      'refused (hidden): its log says a hidden source',
      EngineNarrate.line(st, e, 0),
      'Pup can’t arrive on the board for you: a hidden source (Closed) stops it'
    );
    eq('refused (hidden): the owner sees it', EngineView.see(st, 1).refused[0].source, g);
  }
  // ======== a spell never targets itself (owner 2026-12-17) ========
  {
    const st = game();
    const m = add(st, 'mirror', 0, 'hand'),
      g = put(st, 'glass', 0, 'z0f0');
    eq('self target: a cast with only itself to target is refused', go(st, 0, 'cast', { card: m }), 'target');
    eq(
      'self target: an activation with only itself to target is refused',
      go(st, 0, 'activate', { obj: g, i: 0 }),
      'target'
    );
    eq('self target: the refused card stays in hand', st.objs[m].place.at, 'hand');
    go(st, 0, 'cast', { card: add(st, 'filler', 0, 'hand') });
    const f = st.stack[0];
    go(st, 1, 'pass');
    eq('self target: with another object on the stack the cast is allowed', go(st, 0, 'cast', { card: m }), null);
    eq('self target: it targets the other object', st.objs[m].stackObj.decl, [[f]]);
    go(st, 1, 'pass');
    const before = st.stack.slice();
    eq('self target: the activation is allowed too', go(st, 0, 'activate', { obj: g, i: 0 }), null);
    if (st.choice)
      eq(
        'self target: the question leaves the activation out',
        st.choice.options.every(x => before.includes(x)),
        true
      );
    if (st.choice) answer(st, st.choice.options.slice(0, st.choice.n));
    const a = st.stack.find(x => !before.includes(x));
    eq('self target: the activation is on the stack', !!a, true);
    if (a)
      eq(
        'self target: the activation targets one of the others',
        before.includes(st.objs[a].stackObj.decl[0][0]),
        true
      );
  }
  // ======== zones' granted triggers ========
  {
    const st = game();
    go(st, 0, 'cast', { card: add(st, 'bless', 0, 'hand') });
    passAll(st);
    eq(
      'zone trigger: the foe’s front zones hold it',
      Stats.spellsOf(st, st.zones.z1f2, 'trigger').map(x => x.ref),
      ['ward:trigger:0']
    );
    eq('zone trigger: not the back zones', Stats.spellsOf(st, st.zones.z1b2, 'trigger').length, 0);
    const was = life(st);
    Board.summon(Engine.ctx({ state: st, controller: 1 }), 'pup', 1, 1, 'z1f2', 'main');
    eq(
      'zone trigger: a summon entering that zone sets it off, for its granter',
      st.pending.map(t => [t.self, t.controller]),
      [['z1f2', 0]]
    );
    Turn.flow(st);
    for (let i = 0; i < 5 && st.choice; i++) answer(st, st.choice.options.slice(0, st.choice.n));
    const tr = st.stack[0];
    eq(
      'zone trigger: on the stack, its source = the zone',
      [st.objs[tr].type, st.objs[tr].source],
      ['trigger', 'z1f2']
    );
    const v0 = EngineView.see(st, 0),
      lines = st.events.slice(-6).map(e => EngineNarrate.line(st, e, 1));
    eq('zone trigger: the seat view shows it', !!v0.objs[tr], true);
    // owner 2026-12-17 (playtest): it read "Hidden card" with no text; a zone is public, so both seats see its spell
    const v1 = EngineView.see(st, 1);
    eq(
      'zone trigger: named by its zone and spell, for each seat',
      [v0.objs[tr].name, v1.objs[tr].name],
      ["Your foe's middle front: Watch", 'Your middle front: Watch']
    );
    eq(
      'zone trigger: its text and box are shown',
      [!!v0.objs[tr].text, v0.objs[tr].boxes.length > 0, !!v1.objs[tr].text],
      [true, true, true]
    );
    eq('zone trigger: its source is the zone', v0.objs[tr].source, 'z1f2');
    eq('zone trigger: the log names the zone', lines.filter(l => l && /Watch/.test(l)).length > 0, true);
    passAll(st);
    eq('zone trigger: it resolves (its granter gains 1 life)', life(st), was + 1);
    put(st, 'pup', 1, 'z1b2');
    eq('zone trigger: another zone: nothing', life(st), was + 1);
    Kit.endTurn(st, 0);
    passAll(st);
    eq('zone trigger: gone at the end of the turn', Stats.spellsOf(st, st.zones.z1f2, 'trigger').length, 0);
  }
  // ======== typesOf / sharesType ========
  {
    const st = game();
    const sh = put(st, 'shell', 0, 'z0f0'),
      gh = put(st, 'ghost', 0, 'z0f1'),
      pu = put(st, 'pup', 0, 'z0f2');
    eq('typesOf: the printed types', runAs(st, ['typesOf', v([sh, gh])], 0), ['Rock', 'Spirit']);
    eq(
      'sharesType: none in common; a summon with types shares with itself; none has no type',
      [
        runAs(st, ['sharesType', v([sh]), v([gh])], 0),
        runAs(st, ['sharesType', v([sh]), v([sh])], 0),
        runAs(st, ['sharesType', v([pu]), v([pu])], 0),
      ],
      [0, 1, 0]
    );
    eq(
      'typesOf map: gains a type',
      runAs(st, ['addMap', v([sh]), 'typesOf', ['union', ['previousValue'], ['string', 'Spirit']], 'turnEnd'], 0),
      1
    );
    eq(
      'typesOf map: shares a type now, has the type (any case), keeps its own',
      [
        runAs(st, ['sharesType', v([sh]), v([gh])], 0),
        runAs(st, ['hasType', v([sh]), 'spirit'], 0),
        runAs(st, ['hasType', v([sh]), 'Rock'], 0),
      ],
      [1, 1, 1]
    );
    eq('sharesType: "summoned" never counts', runAs(st, ['sharesType', v([pu]), v([sh])], 0), 0);
    Board.expire(st, 'turnEnd');
    eq('typesOf map: gone at the end of the turn', runAs(st, ['sharesType', v([sh]), v([gh])], 0), 0);
  }
});
