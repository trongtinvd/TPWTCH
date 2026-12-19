// engine-client.js - js/game/engine-client.js (the 3D board's pure part) on real games: card faces, how each option is answered,
// buttons, menus, automatic pass, what changed between two views.
Tests.add('engine-client', () => {
  const { check, eq } = Tests.ctx;
  const C = EngineClient,
    none = { opp: {}, own: {} };
  const pool = EngineLoader.load(Kit.pool(EngineCards.all()));
  // the test hero (tests/avatar-kit.js): its Value spell resolved, 1 point, the main phase
  const game = () => {
    const st = Board.newState(pool.cards, Kit.cfg({ stops: [none, none] }));
    for (const p of [0, 1]) for (let i = 0; i < 12; i++) Board.addCard(st, '2_heal', p, 'deck');
    Turn.begin(st);
    return Kit.toMain(st);
  };
  const put = (st, id, p, zone) => Board.summon(Engine.ctx({ state: st, controller: p }), id, p, p, zone, 'main');
  const see = (st, p) => EngineView.see(st, p);
  let st = game();
  const archer = put(st, '4_archer', 0, 'z0f1'),
    foe = put(st, '4_archer', 1, 'z1f1'),
    ward = put(st, '16_ward', 0, 'z0b2'),
    inHand = Board.addCard(st, '10_superbolt', 0, 'hand'),
    unitCard = Board.addCard(st, '4_archer', 0, 'hand'),
    extra = Board.addCard(st, '34_widow_maker', 0, 'extra');
  st.pending = [];
  let v = see(st, 0);
  const acts = () => EngineView.actions(st, 0);

  // ---- faces and badges
  eq(
    'client: a unit is a creature face, with its printed name (no numbering since owner 2026-12-13)',
    [C.face(v.objs[foe]).type, C.face(v.objs[foe]).name, v.objs[foe].name],
    ['creature', 'Archer', 'Archer']
  );
  eq(
    'client: enchantment, Slow spell, extra deck',
    [C.face(v.objs[ward]).type, C.face(v.objs[inHand]).timing, C.face(v.objs[extra]).extra],
    ['enchantment', 'Slow', true]
  );
  eq(
    'client: a hidden card has no face and no badges',
    [C.face(v.objs[v.piles.hand[1][0]]), C.badges(v.objs[v.piles.hand[1][0]])],
    [null, null]
  );
  eq(
    'client: badges: now and printed',
    [C.badges(v.objs[archer]), C.badges(v.objs[unitCard])],
    [
      { pw: [3, 3], hp: [2, 2] },
      { pw: [3, 3], hp: [2, 2] },
    ]
  );
  eq(
    'client: an enchantment and a spell show no power',
    [C.badges(v.objs[ward]).pw, C.badges(v.objs[inHand]).pw],
    [null, null]
  );

  // ---- menu and buttons
  eq(
    'client: a hand card: Play',
    C.menu(v, acts(), inHand).map(x => x.text),
    ['Play']
  );
  eq(
    'client: an ability by its speed and name',
    C.menu(v, acts(), archer).map(x => x.text),
    [v.objs[archer].abilities[0].speed + ': ' + v.objs[archer].abilities[0].name]
  );
  eq("client: nothing on a foe's summon", C.menu(v, acts(), foe), []);
  eq(
    'client: the action buttons: Pass (not legal in your open main phase); Draw only with the debug Draw action',
    C.buttons(acts()).map(b => [b.id, !!b.cmd]),
    [['pass', false]]
  );
  eq(
    'client: the middle strip: your Combat and Passing spells, both usable',
    C.roleButtons(v, acts()).map(b => [b.id, !!b.cmd]),
    [
      ['combat', true],
      ['passing', true],
    ]
  );
  // (the Passing warning with attack counters that end with the turn: engine-avatar-client)
  // ---- what it does by itself (the old board's Actions, Auto turn and mute counters)
  const ROLES = [{ role: 'combat' }, { role: 'passing' }];
  const auto = (list, o, w) => {
    const r = C.auto(
      Object.assign(
        {
          choice: null,
          result: null,
          seat: 0,
          turn: { player: 0 },
          stack: [],
          players: [
            { ap: 1, abilities: ROLES },
            { ap: 0, abilities: ROLES },
          ],
        },
        w
      ),
      list,
      Object.assign({ actions: 'normal', autoTurn: true, muted: new Set() }, o)
    );
    return r && (r.obj === 'player' ? 'passing' : r.t);
  };
  const pass = { t: 'pass' },
    quick = { t: 'cast', card: 'c1' },
    end = { t: 'activate', obj: 'player', i: 1 },
    fight = { t: 'activate', obj: 'player', i: 0 };
  eq(
    'client: auto: passes when that is all, waits when a card could be used',
    [auto([pass]), auto([pass, quick])],
    ['pass', null]
  );
  eq(
    'client: auto: off passes anyway, always never',
    [auto([pass, quick], { actions: 'off' }), auto([pass], { actions: 'always' })],
    ['pass', null]
  );
  eq('client: auto: a muted card does not stop it', auto([pass, quick], { muted: new Set(['c1']) }), 'pass');
  eq(
    'client: auto: the turn ends with the Passing spell when nothing else is left, or never by itself',
    [auto([end]), auto([end, fight]), auto([end], { autoTurn: false })],
    ['passing', null, null]
  );
  eq(
    'client: auto: actions off: the turn ends once no point is left',
    [
      auto([end, fight], { actions: 'off' }),
      auto([end, fight], { actions: 'off' }, { players: [{ ap: 0, abilities: ROLES }, { ap: 0 }] }),
    ],
    [null, 'passing']
  );
  eq(
    'client: auto: never while a question waits or after the end',
    [auto([pass], {}, { choice: {} }), auto([pass], {}, { result: {} }), auto([])],
    [null, null, null]
  );

  // ---- a target question: clicked on the table, the players on their life bars
  eq('client: cast Superbolt', Turn.act(st, 0, { t: 'cast', card: inHand }), null);
  v = see(st, 0);
  eq('client: summons on the table, players on the bars', [C.how(v, foe), C.how(v, 1)], ['table', 'player']);
  const q = C.ask(v, 'Superbolt');
  eq(
    'client: nothing in the panel; one click answers; can be cancelled',
    [q.list, q.quick, q.cancel],
    [[], true, true]
  );
  // the engine words what the question is for (owner 2026-12-12); the title is that text
  const said = (v.choice.about || {}).prompt || '';
  check('client: the engine says what the target is for', /damage/i.test(said), said);
  eq(
    'client: the title names who asks and what for',
    q.title,
    'Superbolt: ' + said[0].toLowerCase() + said.slice(1) + '.'
  );
  const qv = (about, options) => ({
    seat: 0,
    objs: {},
    zones: {},
    stack: [],
    piles: { hand: [[], []] },
    choice: { options, n: 1, min: 1, about },
  });
  eq(
    'client: a written text is the title as it is (a full stop added)',
    C.ask(qv({ kind: 'pick', prompt: 'Select two cards to return to hand' }, ['x', 'y']), 'Ambush').title,
    'Ambush: select two cards to return to hand.'
  );
  eq('client: no text = the old title', C.ask(qv({ kind: 'pick' }, ['x', 'y']), null).title, 'Choose an option.');
  const mv = qv({ kind: 'mode', labels: { mode1: '0+: look at your foe’s hand', mode2: '1+: deal 4 damage' } }, [
    'mode1',
    'mode2',
  ]);
  eq(
    'client: modes are shown by their text, not "Mode 1"',
    ['mode1', 'mode2'].map(x => C.option(mv, x).text),
    ['0+: look at your foe’s hand', '1+: deal 4 damage']
  );
  eq(
    'client: a mode without a text (an old engine)',
    C.option(qv({ kind: 'mode' }, ['mode1']), 'mode1').text,
    'Mode 1'
  );
  eq('client: a one-click table question opens no panel', q.panel, false);
  eq(
    'client: the panel opens for a list, and for any question that needs Confirm (its button lives there, owner 2026-12-12)',
    [
      C.ask(qv({ kind: 'mode' }, ['mode1', 'mode2']), null).panel,
      C.ask(Object.assign(qv({}, [0, 1]), { choice: { options: [0, 1], n: 2, min: 2, about: {} } }), null).panel,
    ],
    [true, true]
  );
  eq(
    'client: a click on the summon or its zone',
    [C.optionAt(v, foe, 'z1f1'), C.optionAt(v, ward, 'z0b2') === ward, C.optionAt(v, null, 'z0f4')],
    [foe, true, null]
  );
  eq('client: the foe is only told to wait', C.ask(see(st, 1), 'x'), null);
  Turn.act(st, 0, { t: 'answer', ids: [foe] });
  // ---- what changed
  const before = see(st, 0);
  Turn.act(st, 1, { t: 'pass' });
  Turn.act(st, 0, { t: 'pass' });
  eq('client: diff: resolved, nothing new on the stack', C.diff(before, see(st, 0)).stack, []);
  Engine.run(['dealDamage', ['union', ['$v', [archer]], ['$v', [1]]], ['value', 1], 'normal'], {
    state: st,
    controller: 1,
  });
  eq(
    'client: diff: the damage of a summon and a player',
    C.diff(before, see(st, 0)).hits.filter(h => h.n === -1).length,
    2
  );
  eq('client: diff: another seat = no animation', C.diff(see(st, 1), see(st, 0)), { stack: [], hits: [] });
  check(
    'client: a damage status as words',
    see(st, 0).objs[archer].statuses.some(s => /^1 damage/.test(C.status(v, s) || ''))
  );

  // ---- a zone question at resolution
  Engine.run(['gainAP', ['player', 'me'], ['value', 1]], { state: st, controller: 0 }); // a Slow card costs 1 AP (owner 2026-12-12)
  eq('client: cast a unit', Turn.act(st, 0, { t: 'cast', card: unitCard }), null);
  Turn.act(st, 1, { t: 'pass' });
  Turn.act(st, 0, { t: 'pass' });
  v = see(st, 0);
  eq('client: the title says what to choose', C.ask(v, 'Archer').title, 'Archer: choose a zone.');
  check(
    'client: the zones are clicked',
    v.choice.options.length > 1 && v.choice.options.every(x => C.how(v, x) === 'zone')
  );

  // ---- picks
  const c = { options: ['a', 'b', 'c'], n: 2, min: 0 };
  eq(
    'client: picks: add, undo, full, unknown',
    [C.toggle(c, ['a'], 'b'), C.toggle(c, ['a', 'b'], 'a'), C.toggle(c, ['a', 'b'], 'c'), C.toggle(c, [], 'z')],
    [['a', 'b'], ['b'], ['a', 'b'], []]
  );
  eq('client: one pick is replaced', C.toggle({ options: ['a', 'b'], n: 1, min: 1 }, ['a'], 'b'), ['b']);
  // the order question: once per turn siblings (same once number) grey each other out (owner 2026-12-15)
  const sib = {
    options: ['t0', 't1', 't2'],
    n: 3,
    min: 0,
    about: { kind: 'order', triggers: [{ once: 0 }, { once: 0 }, {}] },
  };
  eq(
    'client: order: a sibling of a picked trigger is greyed out and cannot be picked; the others can; undo works',
    [
      C.blocked(sib, ['t0'], 't1'),
      C.blocked(sib, ['t0'], 't2'),
      C.toggle(sib, ['t0'], 't1'),
      C.toggle(sib, ['t0'], 't2'),
      C.toggle(sib, ['t0'], 't0'),
    ],
    [true, false, ['t0'], ['t0', 't2'], []]
  );
  const ov = {
    objs: { s: { name: 'Perlereino' } },
    choice: { about: { kind: 'order', triggers: [{ self: 's', by: [{ id: 'x', name: 'Merrli' }] }] } },
  };
  eq('client: order: a trigger row says what set it off', C.option(ov, 't0').sub, 'Set off by Merrli');
  // the fusion panel (owner 2026-12-15): the extra deck unit pick and each material, with what was picked and what must be used
  const fv = {
    seat: 0,
    objs: { u: { name: 'Kit', cardId: 'kit' }, m1: { name: 'Merrli' }, e2: { name: 'Other' } },
    cards: {
      kit: {
        boxes: [
          {
            kind: 'materials',
            lines: [
              { k: 'mat', t: 'a: a Tearlaments' },
              { k: 'mat', t: 'b: an Aqua' },
            ],
          },
        ],
      },
    },
    piles: { extra: [['u', 'e2'], []] },
    choice: {
      options: ['m1'],
      n: 1,
      min: 0,
      about: { kind: 'material', card: 'u', i: 2, of: 2, picked: ['x'], included: ['m1'] },
    },
  };
  eq(
    'client: fusion: a material question = the panel, with its rows',
    [C.fusion(fv), C.ask(fv).title, C.ask(fv).quick],
    [
      {
        step: 'material',
        unit: 'u',
        slot: 2,
        of: 2,
        picked: ['x'],
        included: ['m1'],
        slots: ['a: a Tearlaments', 'b: an Aqua'],
      },
      'Fusion summon: Kit · material 2 of 2.',
      false,
    ]
  );
  fv.choice = { options: ['u', 'e2'], n: 1, min: 1, about: { kind: 'pick' } };
  eq('client: fusion: a pick among your extra deck units = the unit step', C.fusion(fv), { step: 'unit' });
  fv.choice.options = ['u', 'm1'];
  eq('client: fusion: a pick that is not all extra deck units = no panel', C.fusion(fv), null);
  // questions with only one answer (owner 2026-12-15): answered by themselves only where the setting for their kind says so
  const one = (kind, opts, n) => ({ options: opts, n: n || 1, min: 1, about: kind ? { kind } : null });
  eq(
    'client: auto answer: by kind, off by default, never with a real choice, an order or a yes / no',
    [
      C.autoAnswer(one('target', ['a']), {}),
      C.autoAnswer(one('target', ['a']), { target: true }),
      C.autoAnswer(one('target', ['a', 'b']), { target: true }),
      C.autoAnswer(one('pick', ['a', 'b'], 2), { pick: true }),
      C.autoAnswer(one('zone', ['z0f1']), { target: true }),
      C.autoAnswer(one('order', ['t0']), { other: true }),
      C.autoAnswer(one('may', ['yes']), { other: true }),
      C.autoAnswer(one(null, ['x']), { other: true }),
    ],
    [null, ['a'], null, ['a', 'b'], null, null, null, ['x']]
  );

  // ---- every question of real games can be answered: each option has a place; the view carries the turn order
  // (seed 3: a game with both an order and a may question since Slow cards cost an action point, owner 2026-12-12)
  const full = EngineDecks.builtins()[0],
    h = EngineMatch.create({ mode: 'bot', seed: 3, decks: [full, full], shuffle: true }),
    r = Fuzz.rng(3);
  let bad = null,
    orders = 0,
    mays = 0,
    asked = 0;
  for (let i = 0; i < 250 && h.waitingFor() != null && !bad; i++) {
    const p = h.waitingFor(),
      w = h.view(p);
    if (w.choice && !w.choice.waiting) {
      asked++;
      for (const x of w.choice.options) {
        const k = C.how(w, x);
        if (!['player', 'zone', 'table', 'stack', 'list'].includes(k)) bad = x;
        if (k === 'list' && !C.option(w, x).text) bad = 'no label ' + x;
      }
      const a = w.choice.about || {};
      if (a.kind === 'order') {
        // each trigger by its name and text, not t0 / t1
        orders++;
        if (!w.choice.options.every(x => C.option(w, x).obj && C.option(w, x).boxes.length) || C.source(w, null))
          bad = 'order ' + JSON.stringify(a);
      }
      if (a.kind === 'may') {
        mays++;
        if (!w.objs[C.source(w, 'c1')] || !a.trigger.text) bad = 'may ' + JSON.stringify(a);
      }
    }
    if (w.order[0].player !== w.turn.player || w.order.length !== 8) bad = 'order';
    h.randomStep(p, r);
  }
  check('client: a full-pool game: every option has a place and a name', !bad && asked > 5, bad + ' / ' + asked);
  check('client: ... and its trigger questions say which trigger', orders > 0 && mays > 0, orders + ' / ' + mays);
});

// the order question as the stack reads (owner 2026-12-16): top row goes on the stack first (resolves last), the bottom row resolves
// first; ▲ / ▼ and dragging move rows; of once per turn siblings only the bottom one counts; "Targeted by" from the stack's targets
Tests.add('engine-client-order', () => {
  const { eq } = Tests.ctx;
  const C = EngineClient;
  const c = {
    options: ['t0', 't1', 't2', 't3'],
    about: { kind: 'order', triggers: [{ may: false }, { may: true, once: 1 }, { may: true, once: 1 }, { may: true }] },
  };
  let list = C.orderStart(c);
  eq('order: the engine order reversed (t0 resolves first = the bottom row)', list, ['t3', 't2', 't1', 't0']);
  eq('order: the answer reads the rows bottom up', C.orderAnswer(list, []), ['t0', 't1', 't2', 't3']);
  eq('order: a binned row is left out', C.orderAnswer(list, ['t3']), ['t0', 't1', 't2']);
  list = C.orderMove(list, 't0', -1);
  eq('order: ▲ moves a row up', list, ['t3', 't2', 't0', 't1']);
  eq('order: ▲ on the top row does nothing', C.orderMove(list, 't3', -1), list);
  eq('order: ▼ on the bottom row does nothing', C.orderMove(list, 't1', 1), list);
  eq('order: a drag puts a row at a place', C.orderMove(list, 't3', 3 - 0, true), ['t2', 't0', 't1', 't3']);
  eq('order: siblings: only the bottom one counts, the ones above are greyed', [...C.orderGreyed(c, list, [])], ['t2']);
  eq('order: a binned sibling does not count', [...C.orderGreyed(c, list, ['t1'])], []);
  eq(
    'order: no siblings, nothing greyed',
    [...C.orderGreyed({ options: ['t0'], about: { kind: 'order', triggers: [{}] } }, ['t0'], [])],
    []
  );
  // targeted by: every stack object (not an attack) that declared the object as a target
  const v = {
    seat: 0,
    stack: ['k', 'm', 'a'],
    objs: {
      m: { id: 'm', type: 'ability', name: 'Mudora the Sword Oracle', controller: 0, targets: [['g1', 'g2', 'g3']] },
      k: { id: 'k', type: 'ability', name: 'Keldo the Sacred Protector', controller: 1, targets: [['g2'], ['g4']] },
      a: { id: 'a', type: 'attack', name: 'Pup', controller: 1, targets: [['g1']] },
    },
  };
  const t = C.targetedBy(v);
  eq(
    'targeted by: each target lists the stack objects aiming at it, oldest first, with whose they are',
    [t.get('g1'), t.get('g2'), t.get('g4')],
    [
      [{ id: 'm', name: 'Mudora the Sword Oracle', mine: true }],
      [
        { id: 'm', name: 'Mudora the Sword Oracle', mine: true },
        { id: 'k', name: 'Keldo the Sacred Protector', mine: false },
      ],
      [{ id: 'k', name: 'Keldo the Sacred Protector', mine: false }],
    ]
  );
  eq('targeted by: an attack is not targeting', t.has('a'), false);
});
Tests.add('engine-client-extra-colour', () => {
  const { eq } = Tests.ctx;
  // an extra deck unit is white wherever it is, on the board too (owner 2026-12-16: extra deck units shared the Slow spells' colour)
  const pool = EngineLoader.load(EngineCards.all());
  const none = { opp: {}, own: {} };
  const st = Board.newState(pool.cards, { stops: [none, none] });
  Turn.begin(st);
  const s = Board.summon(Engine.ctx({ state: st, controller: 0 }), '79_predaplant_dragostapelia', 0, 0, 'z0f1', 'main'),
    x = Board.addCard(st, '56_tearlaments_rulkallos', 0, 'extra'),
    v = EngineView.see(st, 0);
  eq(
    'colour: an extra deck unit summoned on the board and one in the extra deck are both extra deck faces',
    [EngineClient.face(v.objs[s]).extra, EngineClient.face(v.objs[x]).extra, EngineClient.face(v.objs[s]).type],
    [true, true, 'creature']
  );
});
