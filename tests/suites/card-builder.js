// card-builder.js - the dev Card Builder's data: the node catalog, the type checks and the card shape (js/dev/node-catalog.js)
Tests.add('cardbuilder', () => {
  const { check, eq } = Tests.ctx;
  const C = NodeCatalog,
    errs = list => list.filter(e => e.level === 'error').map(e => e.msg);
  // ---- the catalog itself
  const ids = C.NODES.map(n => n.id);
  eq('cb: node ids are unique', ids.length, new Set(ids).size);
  const cats = C.CATS.map(c => c.id);
  eq('cb: the categories', cats, ['summon', 'effect', 'passive', 'event', 'function', 'info', 'math', 'meta']);
  for (const c of cats)
    check(
      'cb: category ' + c + ' has nodes',
      C.NODES.some(n => n.cat === c)
    );
  const bad = [];
  for (const n of C.NODES) {
    if (!cats.includes(n.cat)) bad.push(n.id + ': category');
    if (!C.ACCEPTS[n.ret]) bad.push(n.id + ': return type ' + n.ret);
    if (!n.label || !n.doc) bad.push(n.id + ': label / doc');
    n.args.forEach((a, i) => {
      if (!['slot', 'enum', 'lit'].includes(a.kind)) bad.push(n.id + '.' + a.n + ': kind');
      if (a.kind === 'slot' && !C.ACCEPTS[a.t]) bad.push(n.id + '.' + a.n + ': slot type ' + a.t);
      if (a.kind === 'enum' && !(a.opts && a.opts.length)) bad.push(n.id + '.' + a.n + ': no options');
      if (a.rest && i !== n.args.length - 1) bad.push(n.id + '.' + a.n + ': rest not last');
    });
    if (errs(C.check(C.make(n.id), null, [], [])).length) bad.push(n.id + ': a new node is not valid');
  }
  eq('cb: every node is well formed and a new one validates', bad, []);
  eq(
    'cb: categories return their kind',
    [
      C.NODES.filter(n => n.cat === 'summon').every(n => n.ret === 'summon'),
      C.NODES.filter(n => n.cat === 'passive').every(n => n.ret === 'passive'),
      C.NODES.filter(n => n.cat === 'event').every(n => n.ret === 'event'),
      C.NODES.filter(n => ['effect', 'function'].includes(n.cat)).every(n => n.ret === 'action'),
    ],
    [true, true, true, true]
  );
  eq('cb: make fills enums, literals and empty slots', C.make('damage'), ['damage', null, null, 'normal']);
  eq('cb: make starts a rest list empty', C.make('then'), ['then']);
  eq('cb: copy target starts at the first target', C.make('copyTarget'), ['copyTarget', 1]);
  // ---- type checks
  const ok = [
    'damage',
    ['target', 'me', ['summons', 'foe', 'all'], ['number', 1], 'required'],
    ['add', ['number', 2], ['count', ['summons', 'foe', 'main']]],
    'normal',
  ];
  eq('cb: a typed tree validates', errs(C.check(ok, 'action', [], [])), []);
  eq(
    'cb: a player fits an objects slot',
    errs(C.check(['damage', ['player', 'foe'], ['number', 2], 'normal'], 'action', [], [])),
    []
  );
  eq(
    'cb: an empty slot is "empty", not an error',
    C.check(['draw', null, null], 'action', [], []).map(e => e.level),
    ['empty', 'empty']
  );
  eq('cb: unknown node', errs(C.check(['explode'], 'action', [], [])), ['unknown node "explode"']);
  eq(
    'cb: wrong slot type',
    errs(C.check(['draw', ['player', 'me'], ['draw', null, null]], 'action', [], [])).length,
    1
  );
  eq('cb: objects do not fit a player slot', errs(C.check(['draw', ['self'], ['number', 1]], 'action', [], [])), [
    'self returns objs, the slot wants player',
  ]);
  check(
    'cb: too many arguments',
    errs(C.check(['draw', ['player', 'me'], ['number', 1], 5], 'action', [], [])).length === 1
  );
  check('cb: too few arguments', errs(C.check(['draw', ['player', 'me']], 'action', [], [])).length === 1);
  check('cb: bad enum', errs(C.check(['damage', ['self'], ['number', 1], 'huge'], 'action', [], [])).length === 1);
  check('cb: bad literal', errs(C.check(['number', 'three'], 'num', [], [])).length === 1);
  eq(
    'cb: a rest list takes any count',
    errs(C.check(['add', ['number', 1], ['number', 2], ['number', 3]], 'num', [], [])),
    []
  );
  eq(
    'cb: an optional slot may stay empty',
    C.check(['if', ['bool', 'true'], ['draw', ['player', 'me'], ['number', 1]], null], 'action', [], []),
    []
  );
  eq(
    'cb: an error has the path of the bad node',
    C.check(['then', ['draw', ['self'], ['number', 1]]], 'action', ['effect', 0], [])[0].path,
    ['effect', 0, 1, 1]
  );
  // ---- spells: each kind takes its own statements
  const sp = (kind, effect) => Object.assign(C.newSpell(kind), { effect });
  const draw1 = ['draw', ['player', 'me'], ['number', 1]];
  eq('cb: an effect in a spell', errs(C.checkSpell(sp('spell', [draw1]), [], [])), []);
  eq(
    'cb: a passive is refused in a spell',
    errs(C.checkSpell(sp('activated', [['cantAttack', ['self']]]), [], [])).length,
    1
  );
  eq(
    'cb: a summon node is refused outside the summon spell',
    errs(C.checkSpell(sp('spell', [['summonUnit', ['zones', 'me', 'front', 'empty']]]), [], [])).length,
    1
  );
  eq('cb: an effect is refused in a summon spell', errs(C.checkSpell(sp('summon', [draw1]), [], [])).length, 1);
  eq('cb: an effect is refused in a passive spell', errs(C.checkSpell(sp('passive', [draw1]), [], [])).length, 1);
  eq(
    'cb: a passive spell takes passives',
    errs(C.checkSpell(sp('passive', [['statBoost', ['summons', 'me', 'all'], ['number', 1], ['number', 1]]]), [], [])),
    []
  );
  eq(
    'cb: a trigger needs an event',
    C.checkSpell(sp('trigger', [draw1]), [], []).map(e => e.msg),
    ['empty event slot']
  );
  eq('cb: a passive spell has no stack parts', Object.keys(C.newSpell('passive')), ['name', 'kind', 'effect']);
  eq(
    'cb: an activate spell has its HP, Slow first',
    [C.newSpell('activated').hp, C.newSpell('activated').speed],
    [1, 'Slow']
  );
  check(
    'cb: the speeds of the card spell are Slow / Quick',
    C.checkSpell(Object.assign(sp('spell', [draw1]), { speed: 'Fast' }), [], []).length === 1
  );
  // ---- the card
  for (const f of C.FRAMES) {
    const c = Object.assign(C.emptyCard(), { frame: f });
    eq('cb: an empty ' + f + ' card has no error', errs(C.validateCard(c)), []);
  }
  eq('cb: the empty unit summons itself to an empty front zone', C.emptyCard().summon.effect, [
    ['summonUnit', ['zones', 'me', 'front', 'empty']],
  ]);
  const u = Object.assign(C.emptyCard(), { frame: 'unit', name: 'Wolf', types: ['Beast'], hp: 1, power: 3, unitHp: 3 });
  u.trigger.push(Object.assign(C.newSpell('trigger'), { when: ['onEnter', ['self']], effect: [draw1] }));
  eq(
    'cb: the spells of a unit, with their paths',
    C.spellsOf(u).map(x => x[0]),
    [['summon'], ['trigger', 0]]
  );
  const ex = C.exportCard(u);
  eq('cb: a unit exports its unit parts only', Object.keys(ex), [
    'v',
    'frame',
    'name',
    'art',
    'types',
    'hp',
    'power',
    'unitHp',
    'summon',
    'activated',
    'trigger',
    'passive',
  ]);
  eq('cb: a spell card exports no unit parts', Object.keys(C.exportCard(C.emptyCard())), [
    'v',
    'frame',
    'name',
    'art',
    'types',
    'hp',
    'spell',
  ]);
  eq('cb: export then import gives the same card', C.exportCard(C.importCard(JSON.stringify(ex))), ex);
  eq('cb: the imported card is valid', errs(C.validateCard(C.importCard(ex))), []);
  let threw = '';
  try {
    C.importCard('[1,2]');
  } catch (e) {
    threw = e.message;
  }
  eq('cb: importing a non-card fails loudly', threw, 'a card is a JSON object');
  eq(
    'cb: a bad frame is an error',
    errs(C.validateCard(Object.assign(C.emptyCard(), { frame: 'creature' }))).length,
    1
  );
  eq(
    'cb: a negative stat is an error',
    errs(C.validateCard(Object.assign(C.emptyCard(), { frame: 'unit', power: -1 }))).length,
    1
  );
  eq(
    'cb: an unknown node inside a spell is an error',
    errs(C.validateCard(Object.assign(C.emptyCard(), { spell: sp('spell', [['nope']]) }))),
    ['unknown node "nope"']
  );
  eq('cb: text form', C.toText(['damage', ['self'], ['number', 3], 'normal']), '(damage (self) (number 3) normal)');
});
