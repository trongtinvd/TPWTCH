// card-desc.js - written descriptions (one per spell), the parts of the generated text and the boxes the inspector draws
// (owner 2026-12-11): NodeCatalog.setDesc / outdated / treeLines, EngineText.boxes, the boxes in a seat view
Tests.add('card-desc', () => {
  const { eq, check } = Tests.ctx;
  const C = NodeCatalog,
    T = EngineText,
    v = n => ['value', n],
    me = ['player', 'me'],
    sp = (kind, effect, o) => Object.assign(C.newSpell(kind, 'spell'), { effect }, o),
    card = (frame, o) => Object.assign(C.setFrame(C.emptyCard(), frame), { id: 'x', name: 'X' }, o),
    lines = b => b.lines.map(l => [l.k, l.t]);

  // ---- the data field
  const s = sp('activate', [['draw', me, v(1)]], { cost: [['payLife', me, v(2)]] });
  C.setDesc(s, 'desc', 'Pay 2 life.\nDraw a card.  \n');
  eq('desc: the line breaks are kept, the end is trimmed', s.desc.text, 'Pay 2 life.\nDraw a card.');
  const c = card('spell', { defaultSpell: sp('default', [['draw', me, v(1)]]), activate: [s] });
  eq(
    'desc: valid, not outdated, survives the file',
    [C.notReady(c), C.outdated(c), JSON.parse(C.cardJson(c)).activate[0].desc],
    [[], [], s.desc]
  );
  const now = () => C.outdated(c).map(p => p.join('.'));
  s.cost[0][2] = v(3);
  eq('desc: outdated when a node changed', now(), ['activate.0.desc']);
  check('desc: ... which does not keep the card out of a game', !C.notReady(c).length);
  s.cost[0][2] = v(2);
  eq('desc: ... and right again when it is changed back', now(), []);
  Object.assign(s, { hp: 5, speed: 'Fast', name: 'Other', oncePerTurn: true });
  eq('desc: HP, speed, name, once per turn are shown beside it, not part of it', now(), []);
  // live capsule references (owner 2026-12-15): a description reading a capsule / check / printedSpells card notes that card's
  // spells (caps); when that card changes, the description is outdated too, and says which capsule
  const capC = card('spell', {
      id: 'capC',
      name: 'Cap C',
      capsule: true,
      defaultSpell: sp('default', [['draw', me, v(1)]]),
    }),
    chkC = card('spell', { id: 'chkC', name: 'Chk C', capsule: true, defaultSpell: sp('default', [['life', me]]) }),
    lib = { capC, chkC },
    find = id => lib[id];
  const user = sp('activate', [['capsule', 'capC']], { cond: ['check', 'chkC'] });
  C.setDesc(user, 'desc', 'Do the capsule.', find);
  const uc = card('spell', { id: 'uc', defaultSpell: sp('default', [['draw', me, v(1)]]), activate: [user] });
  eq(
    'desc: the capsule cards it reads are noted; valid; kept in the file; not outdated',
    [
      Object.keys(user.desc.caps),
      C.notReady(uc),
      JSON.parse(C.cardJson(uc)).activate[0].desc.caps,
      C.outdated(uc, find),
    ],
    [['chkC', 'capC'], [], user.desc.caps, []]
  );
  capC.defaultSpell.effect[0][2] = v(2);
  eq(
    'desc: the capsule changed: outdated, and why',
    C.outdatedWhy(uc, find).map(x => [x.path.join('.'), x.nodes, x.caps]),
    [['activate.0.desc', false, ['capC']]]
  );
  C.setDesc(user, 'desc', user.desc.text, find);
  eq('desc: written again ("still right"): up to date', C.outdated(uc, find), []);
  chkC.defaultSpell.effect[0] = ['life', ['player', 'foe']];
  eq(
    'desc: a check changed too',
    C.outdatedWhy(uc, find).map(x => x.caps),
    [['chkC']]
  );
  eq('desc: without a way to find cards, only its own nodes count', C.outdated(uc, null), []);
  s.params.push({ name: 'p', value: null });
  eq('desc: a parameter is part of it', now(), ['activate.0.desc']);
  C.setDesc(s, 'desc', s.desc.text);
  eq('desc: written again = up to date', now(), []);
  // a question text (owner 2026-12-12) is not part of it: writing one never outdates the description
  s.effect = [['move', ['pick', 'me', ['cards', me, 'gy'], v(1)], 'hand']];
  C.setDesc(s, 'desc', s.desc.text);
  s.effect[0][1].push('Select a card to return to your hand');
  eq('desc: a pick text is not part of it', now(), []);
  s.effect[0][1][4] = 'Another wording';
  eq('desc: ... nor a change of it', now(), []);
  s.effect[0][1][3] = v(2);
  eq('desc: the pick itself still is', now(), ['activate.0.desc']);
  s.effect[0][1][3] = v(1);
  C.setDesc(s, 'desc', '  ');
  check('desc: an empty text is no description', !('desc' in s));
  s.desc = 'just a text';
  check(
    'desc: a wrong shape is an error',
    C.notReady(c).some(e => e.path.join('.') === 'activate.0.desc')
  );
  delete s.desc;
  // the summon rule has two boxes, so two texts, each with its own nodes
  const fus = card('extraDeckUnit', {
    defaultSpell: sp('default', C.defaultEffect('extraDeckUnit')),
    summonRule: {
      kind: 'rule',
      condition: ['greaterThan', ['life', me], v(7)],
      materials: [{ name: 'a', where: ['isSummon', ['param', 'a']] }],
    },
  });
  C.setDesc(fus.summonRule, 'desc', 'You have 8 or more life.');
  C.setDesc(fus.summonRule, 'matDesc', 'A summon.');
  fus.summonRule.condition[2] = v(8);
  eq(
    'desc: rule, only the condition changed',
    C.outdated(fus).map(p => p.join('.')),
    ['summonRule.desc']
  );

  // ---- the generated text in parts
  const trig = sp('trigger', [['draw', me, v(1)]], {
    when: ['onDies', ['self']],
    cond: ['lessThan', ['life', me], v(10)],
    cost: [['payLife', me, v(3)]],
    may: true,
    hp: 2,
    in: ['board'],
  });
  const unit = card('summonUnit', { trigger: [trig] }),
    ub = T.boxes(unit);
  eq(
    'boxes: a plain summon',
    [ub[0].kind, ub[0].label, lines(ub[0])],
    ['default', 'Spell', [['effect', 'Summon the described unit.']]]
  );
  eq('boxes: ... an enchantment', lines(T.boxes(card('summonEnchantment'))[0]), [
    ['effect', 'Summon the described enchantment.'],
  ]);
  eq('boxes: When / If / Cost / Effect on their own lines', lines(ub[1]), [
    ['when', 'When this card dies'],
    ['if', 'If your life is less than 10'],
    ['cost', 'Cost: pay 3 life'],
    ['effect', 'Effect: you may draw 1 card.'],
  ]);
  eq('boxes: the head', [ub[1].kind, ub[1].label, ub[1].head], ['trigger', 'Trigger', ['HP 2']]);
  const act = sp('activate', [['gainLife', me, v(1)]], {
    name: 'Rise',
    speed: 'Fast',
    oncePerTurn: true,
    in: ['gy'],
  });
  const ab = T.boxes(card('summonUnit', { activate: [act] }))[1];
  eq(
    'boxes: name, speed, HP, once per turn, where',
    [ab.name, ab.head, lines(ab)],
    ['Rise', ['Fast', 'HP 1', 'once per turn', 'in the GY'], [['effect', 'Gain 1 life.']]]
  );
  const fb = T.boxes(fus);
  eq(
    'boxes: an extra deck unit starts with its condition and materials',
    fb.map(b => [b.kind, b.written, lines(b)]),
    [
      ['condition', 'You have 8 or more life.', [['if', 'Your life is greater than 8']]],
      ['materials', 'A summon.', [['mat', 'a: it is a Summon']]],
      ['default', null, [['effect', 'Summon the described unit.']]],
    ]
  );
  eq(
    'boxes: no condition = no condition box',
    T.boxes(Object.assign({}, fus, { summonRule: C.newSpell('rule') })).map(b => b.kind),
    ['default']
  );
  eq('boxes: a token is never cast', T.boxes(card('summonUnit', { token: true })), []);

  // ---- the nodes as an indented tree
  eq(
    'nodes: one line per node, values and choices in place',
    ub[1].nodes.map(l => ' '.repeat(l.d) + l.t),
    C.treeLines(trig).map(l => ' '.repeat(l.d) + l.t)
  );
  eq(
    'nodes: the parts are the headings',
    C.treeLines(trig)
      .filter(l => l.d === 0)
      .map(l => l.t),
    ['when', 'if', 'cost', 'do']
  );
  check(
    'nodes: a number stands in its slot',
    C.treeLines(trig).some(l => / 3$/.test(l.t)),
    JSON.stringify(C.treeLines(trig))
  );

  // ---- the real cards
  const all = EngineCards.all();
  let bad = null;
  for (const x of all)
    for (const b of T.boxes(x, { pool: all }))
      if (
        !b.lines.length ||
        !b.nodes.length ||
        /undefined|null|NaN|object Object/.test(JSON.stringify([b.lines, b.nodes, b.head]))
      )
        bad = bad || x.id + ' ' + JSON.stringify(b);
  check('cards: every box has clean lines and nodes', !bad, bad);

  // ---- the seat view: the texts of the cards this seat sees, once per card
  const st = Board.newState(EngineLoader.load(all).cards, {});
  for (const p of [0, 1]) for (let i = 0; i < 12; i++) Board.addCard(st, '2_heal', p, 'deck');
  Turn.begin(st);
  const put = (id, p, zone) => Board.summon(Engine.ctx({ state: st, controller: p }), id, p, p, zone, 'main'),
    archer = put('4_archer', 0, 'z0f1'),
    mine = Board.addCard(st, '10_superbolt', 0, 'hand'),
    theirs = Board.addCard(st, '3_zap', 1, 'hand');
  st.pending = [];
  let w = EngineView.see(st, 0);
  eq('view: the texts of the cards this seat sees, no others', Object.keys(w.cards).sort(), [
    '10_superbolt',
    '2_heal',
    '4_archer',
  ]);
  check('view: ... the other seat sees its own', EngineView.see(st, 1).cards['3_zap'] && !!st.objs[theirs]);
  eq(
    'client: the boxes of a card and of a summon',
    [mine, archer].map(id => EngineClient.boxes(w, w.objs[id]).map(b => b.kind)),
    [['default'], ['default', 'activate']]
  );
  eq('client: the type line', EngineClient.typeLine(w, w.objs[archer]), 'Summon Unit · Spell HP 0 · Power 3 · HP 2');
  // an infected summon shows the spells it has now
  const av = put('32_avatar_of_rabies', 1, 'z1f1');
  Engine.run(['dealDamage', ['$v', [archer]], v(0), 'normal'], { state: st, controller: 1, self: av });
  w = EngineView.see(st, 0);
  if (Stats.spellMaps(st.objs[archer]).length)
    eq(
      'client: an infected summon shows the spells it has now',
      EngineClient.boxes(w, w.objs[archer]).map(b => b.name),
      ['Prowl', 'Bite Back', 'Infect']
    );
  else check('client: the Archer was infected', false);
  // an ability on the stack: its own box
  const st2 = Board.newState(EngineLoader.load(all).cards, {});
  for (const p of [0, 1]) for (let i = 0; i < 12; i++) Board.addCard(st2, '2_heal', p, 'deck');
  Turn.begin(st2);
  const hum = Board.summon(Engine.ctx({ state: st2, controller: 0 }), '1_red_hummingbird', 0, 0, 'z0f1', 'main');
  Turn.flow(st2); // its enter trigger goes on the stack
  const x = EngineView.see(st2, 0),
    top = x.objs[x.stack[0]];
  check('view: the enter trigger is on the stack', !!top && top.source === hum, JSON.stringify(x.stack));
  eq('client: an ability on the stack has its own box', top && EngineClient.boxes(x, top).map(b => b.name), ['Arrive']);
  eq('client: an attack or a hidden card has none', EngineClient.boxes(w, { type: 'attack' }), []);
  // every shipped card: no description written for nodes that changed since (owner 2026-12-11 warns in the builder; here it fails)
  eq(
    'desc: no shipped card has an outdated description',
    EngineCards.all()
      .filter(c => C.outdated(c).length)
      .map(c => c.id + ' ' + JSON.stringify(C.outdated(c))),
    []
  );
});
