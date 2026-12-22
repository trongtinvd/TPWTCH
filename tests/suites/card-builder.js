// card-builder.js - the dev Card Builder's data: the node catalog, the type checks and the card frames (js/dev/node-catalog.js)
Tests.add('cardbuilder', () => {
  const { check, eq } = Tests.ctx;
  const C = NodeCatalog,
    errs = list => list.filter(e => e.level === 'error').map(e => e.msg),
    nErr = c => errs(C.validateCard(c)).length,
    card = (frame, more) => Object.assign(C.setFrame(C.emptyCard(), frame), more || {});
  // ---- the catalog itself
  const ids = C.NODES.map(n => n.id);
  eq('cb: node ids are unique', ids.length, new Set(ids).size);
  const cats = C.CATS.map(c => c.id);
  eq('cb: the categories', cats, ['summon', 'effect', 'passive', 'event', 'function', 'set', 'value', 'math', 'meta']);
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
    if (errs(C.check(C.make(n.id), null, [], [])).filter(m => !/can’t run/.test(m)).length)
      bad.push(n.id + ': a new node is not valid');
  }
  eq('cb: every node is well formed and a new one validates', bad, []);
  const retOf = cat => [...new Set(C.NODES.filter(n => n.cat === cat).map(n => n.ret))].sort();
  eq(
    'cb: categories return their kind',
    [retOf('summon'), retOf('effect'), retOf('function'), retOf('passive'), retOf('event'), retOf('math')],
    [['action'], ['action'], ['action'], ['passive'], ['event'], ['num']]
  );
  eq('cb: sets and targets return objects', retOf('set'), ['obj', 'player', 'set']);
  // the agreed node set (HANDOFF_summons_redesign.md, 2026-12-05)
  const agreed = [
    'summonUnit',
    'summonEnchantment',
    'summonLesserUnit',
    'summonLesserEnchantment',
    'draw',
    'mill',
    'gainLife',
    'removeDamage',
    'dealDamage',
    'move',
    'then',
    'combine',
    'and',
    'greaterThan',
    'lessThan',
    'equal',
    'stepWorked',
    'stepsWorked',
    'history',
    'life',
    'power',
    'pow',
    'sqrt',
    'log',
    'value',
    'string',
    'isUnit',
    'isSummon',
    'row',
    'column',
    'target',
    'pick',
    'summons',
    'cards',
    'zones',
    'filter',
    'count',
    'it',
    'self',
    'capsule',
    'param',
    'buff',
    'forPicked',
    'forEach',
  ];
  eq(
    'cb: the agreed nodes exist',
    agreed.filter(id => !C.byId[id]),
    []
  );
  eq(
    'cb: the old nodes are gone (one move, generic history, no booleans)',
    ['toGY', 'toHand', 'exile', 'cardsDrawThisGame', 'bool', 'compare', 'power ', 'summonSupport', 'copyTarget'].filter(
      id => C.byId[id]
    ),
    []
  );
  eq('cb: make fills enums, literals and empty slots', C.make('dealDamage'), ['dealDamage', null, null, 'normal']);
  eq('cb: make starts a rest list empty', C.make('then'), ['then']);
  eq(
    'cb: onMove(what, from, to) covers shifts and support moves',
    errs(C.check(['onMove', ['self'], 'main', 'support'], 'event', [], [])),
    []
  );
  eq(
    'cb: onMove refuses an unknown place',
    errs(C.check(['onMove', ['self'], 'board', 'nowhere'], 'event', [], [])).length,
    1
  );
  eq('cb: history counts moves', C.byId.history.args[1].opts.includes('moves'), true);
  eq('cb: a summon zone is optional', C.check(['summonUnit', null, 'main'], 'action', [], []), []);
  // question texts (owner 2026-12-12): an optional last text on pick / target / any / mode
  eq(
    'cb: pick / target / any / mode take an optional text',
    [
      ['pick', 'me', ['summons', 'foe', 'all'], ['value', 2], 'Select two'],
      ['pick', 'me', ['summons', 'foe', 'all'], ['value', 2]],
      ['target', 'me', ['summons', 'foe', 'all'], ['value', 1], 'required', 'Choose one'],
      ['forPicked', 'me', ['summons', 'foe', 'all'], ['value', 1], ['draw', ['player', 'me'], ['value', 1]], 'x'],
      ['choose', 'me', ['mode', ['value', 1], ['draw', ['player', 'me'], ['value', 1]], '0+: draw']],
    ].map(n => errs(C.check(n, null, [], [])).length),
    [0, 0, 0, 0, 0]
  );
  eq(
    'cb: the text must be a text',
    errs(C.check(['pick', 'me', ['summons', 'foe', 'all'], ['value', 2], 3], null, [], [])).length,
    1
  );
  eq('cb: a new node leaves the text out', [C.make('pick').length, C.make('mode').length], [4, 3]);
  // ---- type checks
  const ok = [
    'dealDamage',
    ['target', 'me', ['summons', 'foe', 'all'], ['value', 1], 'required'],
    ['add', ['value', 2], ['count', ['summons', 'foe', 'main']]],
    'normal',
  ];
  eq('cb: a typed tree validates', errs(C.check(ok, 'action', [], [])), []);
  eq(
    'cb: a player fits a set slot',
    errs(C.check(['dealDamage', ['player', 'foe'], ['value', 2], 'normal'], 'action', [], [])),
    []
  );
  eq(
    'cb: a number fits a then step (a falsy one stops the chain)',
    errs(
      C.check(
        ['then', ['greaterThan', ['life', ['player', 'me']], ['value', 5]], ['draw', ['player', 'me'], ['value', 1]]],
        'action',
        [],
        []
      )
    ),
    []
  );
  eq(
    'cb: an action does not fit a number slot',
    errs(C.check(['add', ['draw', ['player', 'me'], ['value', 1]]], 'num', [], [])),
    ['draw returns action, the slot wants num']
  );
  eq(
    'cb: a combine mask is read with stepsWorked',
    errs(
      C.check(
        [
          'equal',
          [
            'stepsWorked',
            ['combine', ['draw', ['player', 'me'], ['value', 1]], ['mill', ['player', 'me'], ['value', 1]]],
          ],
          ['value', 2],
        ],
        'num',
        [],
        []
      )
    ),
    []
  );
  const many = ['combine'];
  for (let i = 0; i < 32; i++) many.push(['value', 1]);
  eq('cb: combine takes at most 31 steps', errs(C.check(many, 'action', [], [])), ['combine takes at most 31 steps']);
  eq(
    'cb: an empty slot is "empty", not an error',
    C.check(['draw', null, null], 'action', [], []).map(e => e.level),
    ['empty', 'empty']
  );
  eq('cb: unknown node', errs(C.check(['explode'], 'action', [], [])), ['unknown node "explode"']);
  eq('cb: objects do not fit a player slot', errs(C.check(['draw', ['self'], ['value', 1]], 'action', [], [])), [
    'self returns obj, the slot wants player',
  ]);
  eq('cb: a set does not fit a single-object slot', errs(C.check(['row', ['summons', 'me', 'all']], 'num', [], [])), [
    'summons returns set, the slot wants obj',
  ]);
  check(
    'cb: too many arguments',
    errs(C.check(['draw', ['player', 'me'], ['value', 1], 5], 'action', [], [])).length === 1
  );
  check('cb: too few arguments', errs(C.check(['draw', ['player', 'me']], 'action', [], [])).length === 1);
  check('cb: bad enum', errs(C.check(['move', ['self'], 'nowhere'], 'action', [], [])).length === 1);
  check('cb: bad literal', errs(C.check(['value', 'three'], 'num', [], [])).length === 1);
  eq(
    'cb: an optional slot may stay empty',
    C.check(['if', ['value', 1], ['draw', ['player', 'me'], ['value', 1]], null], 'action', [], []),
    []
  );
  eq(
    'cb: an error has the path of the bad node',
    C.check(['then', ['draw', ['self'], ['value', 1]]], 'action', ['effect', 0], [])[0].path,
    ['effect', 0, 1, 1]
  );
  eq(
    'cb: a param fits any slot',
    errs(C.check(['dealDamage', ['param', 't'], ['param', 'n'], 'normal'], 'action', [], [])),
    []
  );
  eq(
    'cb: a capsule takes named arguments',
    errs(C.check(['capsule', 'fireBall', ['arg', 'target', ['self']]], 'action', [], [])),
    []
  );
  eq(
    'cb: a condition can not change the game',
    errs(C.checkPure(['then', ['draw', ['player', 'me'], ['value', 1]]], [], [])).length,
    2
  );
  // ---- spells: each kind takes its own statements
  const sp = (kind, effect, frame) => Object.assign(C.newSpell(kind, frame), { effect });
  const draw1 = ['draw', ['player', 'me'], ['value', 1]];
  eq('cb: an effect in a default spell', errs(C.checkSpell(sp('default', [draw1]), [], [])), []);
  eq(
    'cb: a passive is refused in an activate spell',
    errs(C.checkSpell(sp('activate', [['cantAttack', ['self']]]), [], [])).length,
    1
  );
  eq('cb: an effect is refused in a passive spell', errs(C.checkSpell(sp('passive', [draw1]), [], [])).length, 1);
  eq(
    'cb: a passive spell takes buffs',
    errs(C.checkSpell(sp('passive', [['buff', ['summons', 'me', 'all'], 'power', ['value', 1]]]), [], [])),
    []
  );
  eq(
    'cb: a trigger needs an event',
    C.checkSpell(sp('trigger', [draw1]), [], [])
      .filter(e => e.level !== 'warn')
      .map(e => e.msg),
    ['empty event slot']
  );
  // a spell used from a hidden place should reveal its card in its cost: a warning, never an error (owner 2026-12-14)
  const hid = Object.assign(sp('activate', [draw1]), { in: ['hand'] }),
    warns = s2 => C.checkSpell(s2, [], [], { frame: 'summonUnit' }).filter(e => e.level === 'warn').length;
  eq(
    'cb: from the hand without reveal(self) in the cost = a warning; with it, or on the board only = none',
    [
      warns(hid),
      warns(Object.assign({}, hid, { cost: [['combine', ['reveal', ['self']], ['value', 1]]] })),
      warns(Object.assign({}, hid, { in: ['board'] })),
      errs(C.checkSpell(hid, [], [], { frame: 'summonUnit' })),
    ],
    [1, 0, 0, []]
  );
  eq('cb: a passive spell has no stack parts', Object.keys(C.newSpell('passive')), ['name', 'kind', 'effect', 'in']);
  eq(
    'cb: an activate spell: HP 1, Slow, not once per turn, no params, works in hand, no "on" (owner 2026-12-13)',
    (s => [s.hp, s.speed, s.oncePerTurn, s.params, 'on' in s, s.in])(C.newSpell('activate')),
    [1, 'Slow', false, [], false, ['hand']]
  );
  eq('cb: a summon frame spell works on the board', (s => s.in)(C.newSpell('trigger', 'summonUnit')), ['board']);
  eq('cb: a trigger is optional by default (owner 2026-12-14)', C.newSpell('trigger').may, true);
  check(
    'cb: the speeds of the default spell are Slow / Quick',
    errs(C.checkSpell(Object.assign(sp('default', [draw1]), { speed: 'Fast' }), [], [])).length === 1
  );
  eq(
    'cb: a condition with an action is refused',
    errs(C.checkSpell(Object.assign(sp('default', [draw1]), { cond: ['then', draw1] }), [], [])),
    [
      'then returns action, the slot wants num',
      'a condition can’t change the game: then',
      'a condition can’t change the game: draw',
    ]
  );
  // passives and trigger events are read again and again: they can't change the game either (owner 2026-12-05, fuzz seed 53:
  // a passive's set summoned a token on every stat read)
  const sneaky = ['orElse', ['removeDamage', ['it'], ['value', 1]], ['summonLesserUnit', 'tokU', null]];
  eq(
    'cb: a passive with an action inside is refused',
    errs(
      C.checkSpell(sp('passive', [['buff', sneaky, 'power', ['value', 1]]], 'summonUnit'), [], [], {
        frame: 'summonUnit',
      })
    ),
    ['a passive can’t change the game: removeDamage', 'a passive can’t change the game: summonLesserUnit']
  );
  eq(
    'cb: a trigger event with an action inside is refused',
    errs(
      C.checkSpell(Object.assign(sp('trigger', [draw1], 'summonUnit'), { when: ['onEnter', sneaky] }), [], [], {
        frame: 'summonUnit',
      })
    ),
    ['a trigger event can’t change the game: removeDamage', 'a trigger event can’t change the game: summonLesserUnit']
  );
  eq(
    'cb: a passive may hold actions that run later (replaceSpell "with")',
    errs(
      C.checkSpell(sp('passive', [['replaceSpell', ['self'], 'Hold', draw1]], 'summonUnit'), [], [], {
        frame: 'summonUnit',
      })
    ).filter(m => !/can’t run/.test(m)),
    []
  );
  // parameters
  const fb = Object.assign(sp('default', [['dealDamage', ['param', 'target'], ['value', 3], 'normal']]), {
    params: [{ name: 'target', value: ['target', 'me', ['summons', 'foe', 'all'], ['value', 1], 'required'] }],
  });
  eq('cb: a declared parameter is read with param', errs(C.checkSpell(fb, [], [])), []);
  eq(
    'cb: an unknown parameter is an error',
    errs(C.checkSpell(Object.assign(sp('default', [['dealDamage', ['param', 'x'], ['value', 3], 'normal']])), [], [])),
    ['unknown parameter "x"']
  );
  eq(
    'cb: two parameters with one name',
    errs(C.checkSpell(Object.assign({}, fb, { params: fb.params.concat(fb.params) }), [], [])),
    ['two parameters named target']
  );
  // where a spell works (owner 2026-12-13: a summoned card is the card itself, so "in" alone says where; no "on")
  const at = (inZ, frame, more) =>
    errs(C.checkSpell(Object.assign(sp('activate', [draw1], frame), { in: inZ }, more), [], [], { frame }));
  eq('cb: Scheiren: in hand', at(['hand'], 'summonUnit'), []);
  eq('cb: a unit card spell in hand and on the board', at(['hand', 'board', 'gy'], 'summonUnit'), []);
  eq('cb: a spell card is never on the board', at(['board'], 'spell'), [
    'a spell card is never summoned: never on the board',
  ]);
  eq('cb: an old "on" field is an error', at(['gy'], 'summonUnit', { on: 'both' }), [
    'there is no "on" any more: "in" alone says where a spell works',
  ]);
  eq('cb: in must name zones', at([], 'spell'), [
    'in must list some of hand / board / support / gy / exile / deck / extra / stack',
  ]);
  // ---- the frames
  for (const f of C.FRAMES) eq('cb: an empty ' + f + ' card has no error', errs(C.validateCard(card(f))), []);
  eq('cb: the frames', C.FRAMES, ['spell', 'summonEnchantment', 'summonUnit', 'extraDeckUnit', 'character']);
  eq('cb: a spell card starts with an empty default spell', C.emptyCard().defaultSpell.effect, []);
  eq('cb: the unit default spell is summonUnit', card('summonUnit').defaultSpell.effect, [
    ['summonUnit', null, 'main'],
  ]);
  eq('cb: the enchantment default spell is summonEnchantment', card('summonEnchantment').defaultSpell.effect, [
    ['summonEnchantment', null, 'main'],
  ]);
  eq(
    'cb: the unit default spell starts with summonUnit',
    errs(C.validateCard(card('summonUnit', { defaultSpell: sp('default', [draw1]) }))),
    ['the default spell of this frame starts with summonUnit (more statements may follow)']
  );
  eq(
    'cb: a spell card is never a support (it is never summoned)',
    errs(C.validateCard(card('spell', { activate: [Object.assign(sp('activate', [draw1]), { in: ['support'] })] }))),
    ['a spell card is never summoned: never on the board']
  );
  eq(
    'cb: statements may follow the locked summonUnit (War Drum style)',
    errs(C.validateCard(card('summonUnit', { defaultSpell: sp('default', [['summonUnit', null, 'main'], draw1]) }))),
    []
  );
  eq(
    'cb: the locked node must come first',
    errs(C.validateCard(card('summonUnit', { defaultSpell: sp('default', [draw1, ['summonUnit', null, 'main']]) }))),
    ['the default spell of this frame starts with summonUnit (more statements may follow)']
  );
  const slots = [
    { name: 'a', where: ['isUnit', ['param', 'a']] },
    { name: 'b', where: ['equal', ['printedHp', ['param', 'b']], ['printedHp', ['param', 'a']]] },
  ];
  eq(
    'cb: the summon rule says what the materials are; a slot reads the one before it',
    nErr(card('extraDeckUnit', { summonRule: Object.assign(C.newSpell('rule'), { materials: slots }) })),
    0
  );
  eq(
    'cb: the extra deck default spell starts with the summon (owner 2026-12-10; 2026-12-17: or then(a pure check, summonUnit))',
    errs(
      C.validateCard(
        card('extraDeckUnit', {
          defaultSpell: sp('default', [['move', ['param', 'a'], 'exile']]),
          summonRule: Object.assign(C.newSpell('rule'), { materials: slots }),
        })
      )
    ),
    [
      'the default spell of this frame starts with summonUnit or then(a pure check, summonUnit ..) (more statements may follow)',
      'unknown parameter "a"',
    ]
  );
  // owner 2026-12-17: an extra deck unit cast on its own (default spell in: ['extra']) pays / picks its own materials
  {
    const ed = more =>
      card(
        'extraDeckUnit',
        Object.assign({ summonRule: Object.assign(C.newSpell('rule'), { materials: slots }) }, more)
      );
    const dflt = (effect, more) => Object.assign(sp('default', effect), more);
    const sum = ['summonUnit', null, 'main'];
    eq(
      'cb: extra deck default: then(a pure check, summonUnit ..) is allowed',
      errs(C.validateCard(ed({ defaultSpell: dflt([['then', ['value', 1], sum]]) }))),
      []
    );
    eq(
      'cb: extra deck default: the check must not change the game',
      errs(C.validateCard(ed({ defaultSpell: dflt([['then', draw1, sum]]) }))),
      [
        'the default spell of this frame starts with summonUnit or then(a pure check, summonUnit ..) (more statements may follow)',
      ]
    );
    eq(
      'cb: a unit card has no guarded form',
      errs(C.validateCard(card('summonUnit', { defaultSpell: dflt([['then', ['value', 1], sum]]) }))),
      ['the default spell of this frame starts with summonUnit (more statements may follow)']
    );
    eq(
      'cb: extra deck default cast from the extra deck',
      errs(C.validateCard(ed({ defaultSpell: dflt([sum], { in: ['extra'] }) }))),
      []
    );
    eq(
      'cb: a default spell is cast from a pile only',
      errs(C.validateCard(ed({ defaultSpell: dflt([sum], { in: ['board'] }) }))),
      ['a default spell is cast from some of hand / deck / gy / exile / extra']
    );
    eq(
      'cb: only an extra deck unit is cast from an extra deck',
      errs(C.validateCard(card('summonUnit', { defaultSpell: dflt([sum], { in: ['extra'] }) }))),
      ['only an Extra Deck Unit card is in an extra deck']
    );
    const tgt = { name: 'm', value: ['target', 'me', ['summons', 'me', 'main'], ['value', 1], 'required'] };
    eq(
      'cb: an extra deck default spell with a target param: warned (castCards asks it again)',
      C.validateCard(ed({ defaultSpell: dflt([sum], { params: [tgt] }) }))
        .filter(e => e.level === 'warn')
        .map(e => e.msg),
      ['a fusion spell that casts this card free asks these targets again: put materials in the cost']
    );
  }
  eq(
    'cb: summonUnit needs a unit frame',
    errs(C.validateCard(card('spell', { defaultSpell: sp('default', [['summonUnit', null, 'main']]) }))),
    ['summonUnit needs a Summon Unit or Extra Deck Unit frame']
  );
  eq(
    'cb: a lesser summon works from any frame',
    nErr(card('spell', { defaultSpell: sp('default', [['summonLesserUnit', 'acid', null]]) })),
    0
  );
  eq(
    'cb: a unit may summon itself from hand by an activate spell (Scheiren)',
    nErr(
      card('summonUnit', {
        activate: [
          Object.assign(
            sp('activate', [['then', ['summonUnit', null, 'main'], ['mill', ['player', 'me'], ['value', 1]]]]),
            { in: ['hand'] }
          ),
        ],
      })
    ),
    0
  );
  eq(
    'cb: the summon rule: condition must be pure, materials named',
    errs(
      C.validateCard(
        card('extraDeckUnit', {
          summonRule: { kind: 'rule', condition: draw1, materials: [{ name: '', where: ['value', 1] }] },
        })
      )
    ),
    [
      'draw returns action, the slot wants num',
      'a condition can’t change the game: draw',
      'a material slot needs a name (letters, digits, _)',
    ]
  );
  eq(
    'cb: the condition reads history and life',
    nErr(
      card('extraDeckUnit', {
        summonRule: {
          kind: 'rule',
          condition: [
            'and',
            ['greaterThan', ['history', ['player', 'me'], 'draws', 'game'], ['value', 7]],
            ['lessThan', ['life', ['player', 'me']], ['value', 10]],
          ],
          materials: [],
        },
      })
    ),
    0
  );
  // frame changes
  const u = card('summonUnit');
  u.trigger.push(C.newSpell('trigger', 'summonUnit'));
  C.setFrame(u, 'spell');
  eq('cb: back to a spell frame: the untouched parts follow', [u.defaultSpell.effect, u.trigger[0].in], [[], ['hand']]);
  const s = card('spell', { defaultSpell: sp('default', [draw1]) });
  C.setFrame(s, 'summonUnit');
  eq('cb: to a locked frame: the default spell is reset', s.defaultSpell.effect, [['summonUnit', null, 'main']]);
  // ids, art, stats
  eq(
    'cb: no id is "empty"',
    C.validateCard(C.emptyCard())
      .filter(e => e.path[0] === 'id')
      .map(e => e.level),
    ['empty']
  );
  eq('cb: a bad id', errs(C.validateCard(card('spell', { id: '1 fire' }))), [
    'id: letters, digits and _ only, with a letter (17_fire_ball)',
  ]);
  eq(
    'cb: art is a png or glb path',
    [
      nErr(card('spell', { art: 'assets/cardArt/a.png' })),
      nErr(card('spell', { art: 'a.glb' })),
      nErr(card('spell', { art: 'a.jpg' })),
    ],
    [0, 0, 1]
  );
  eq('cb: a negative power is an error', nErr(card('summonUnit', { summonPower: -1 })), 1);
  eq('cb: power is not checked on an enchantment', nErr(card('summonEnchantment', { summonPower: -1 })), 0);
  // ---- export / import
  const w = card('summonUnit', { id: 'wolf', name: 'Wolf', types: ['Beast'], spellHp: 1, summonPower: 3, summonHp: 3 });
  w.trigger.push(Object.assign(C.newSpell('trigger', 'summonUnit'), { when: ['onEnter', ['self']], effect: [draw1] }));
  eq(
    'cb: the spells of a unit, with their paths',
    C.spellsOf(w).map(x => x[0]),
    [['defaultSpell'], ['trigger', 0]]
  );
  const ex = C.exportCard(w);
  eq('cb: a unit exports its unit parts only', Object.keys(ex), [
    'v',
    'frame',
    'id',
    'name',
    'types',
    'art',
    'spellHp',
    'summonHp',
    'summonPower',
    'token',
    'defaultSpell',
    'activate',
    'trigger',
    'passive',
  ]);
  eq('cb: a spell card exports no summon parts', Object.keys(C.exportCard(C.emptyCard())), [
    'v',
    'frame',
    'id',
    'name',
    'art',
    'spellHp',
    'defaultSpell',
    'activate',
    'trigger',
    'passive',
  ]);
  check(
    'cb: an extra deck unit exports its summon rule, no token',
    (k => k.includes('summonRule') && !k.includes('token'))(Object.keys(C.exportCard(card('extraDeckUnit'))))
  );
  eq('cb: export then import gives the same card', C.exportCard(C.importCard(JSON.stringify(ex))), ex);
  eq('cb: the imported card is valid', errs(C.validateCard(C.importCard(ex))), []);
  const threw = j => {
    try {
      C.importCard(j);
    } catch (e) {
      return e.message;
    }
    return '';
  };
  eq('cb: importing a non-card fails loudly', threw('[1,2]'), 'a card is a JSON object');
  eq(
    'cb: an old (v1) card is refused',
    threw('{"v":1,"frame":"unit"}'),
    'old card format (v1): rebuild it on the new frames'
  );
  eq('cb: a bad frame is an error', nErr(Object.assign(C.emptyCard(), { frame: 'creature' })), 1);
  // ---- packs and types (owner 2026-12-12): both optional lists of texts. packs = the card's collections (like MTG sets; a card
  // can be in several; the deck editor sorts and filters by them), types = species, jobs, titles .. Empty ones are left out of
  // the file; each text non-empty and given once.
  eq('cb: a new card has no packs and no types', [C.emptyCard().packs, C.emptyCard().types], [[], []]);
  const bare = C.exportCard(C.emptyCard());
  delete bare.types;
  delete bare.packs;
  eq(
    'cb: a card file without packs / types imports with the defaults',
    [C.importCard(bare).packs, C.importCard(bare).types],
    [[], []]
  );
  eq(
    'cb: a card object without packs / types is valid',
    nErr(Object.assign(C.emptyCard(), { packs: undefined, types: undefined })),
    0
  );
  for (const k of ['packs', 'types']) {
    eq('cb: ' + k + ' must be a list', nErr(Object.assign(C.emptyCard(), { [k]: 'Beast' })), 1);
    eq('cb: ' + k + ': each a text', nErr(Object.assign(C.emptyCard(), { [k]: [3] })), 1);
    eq('cb: ' + k + ': an empty one is an error', nErr(Object.assign(C.emptyCard(), { [k]: ['Beast', ' '] })), 1);
    eq(
      'cb: ' + k + ': one given twice is an error',
      nErr(Object.assign(C.emptyCard(), { [k]: ['Beast', 'Beast'] })),
      1
    );
  }
  const packed = C.exportCard(Object.assign(C.emptyCard(), { packs: ['Core Set', 'Promo'], types: ['Dog', 'Knight'] }));
  eq('cb: packs and types export after the name', Object.keys(packed).slice(0, 7), [
    'v',
    'frame',
    'id',
    'name',
    'packs',
    'types',
    'art',
  ]);
  eq(
    'cb: packs and types survive export / import',
    [C.importCard(packed).packs, C.importCard(packed).types],
    [
      ['Core Set', 'Promo'],
      ['Dog', 'Knight'],
    ]
  );
  check('cb: no packs are left out of the file', !('packs' in C.exportCard(C.emptyCard())));
  check('cb: no types are left out of the file', !('types' in C.exportCard(C.emptyCard())));
  eq(
    'cb: an unknown node inside a spell is an error',
    errs(C.validateCard(Object.assign(C.emptyCard(), { defaultSpell: sp('default', [['nope']]) }))),
    ['unknown node "nope"']
  );
  eq(
    'cb: text form',
    C.toText(['dealDamage', ['self'], ['value', 3], 'normal']),
    '(dealDamage (self) (value 3) normal)'
  );
  // ---- map / fallback / variadic subtract (2026-12-05, engine stage 1, Core)
  const errOf = n => errs(C.check(n, 'num', [], []));
  eq('cb: subtract is variadic', errOf(['subtract', ['value', 9], ['value', 2], ['value', 3]]), []);
  eq('cb: fallback takes two of any type', errOf(['orElse', ['param', 'x'], ['value', 1]]), []);
  eq('cb: map add -> subtract is legal', errOf(['map', 'add', 'subtract', ['add', ['value', 1], ['value', 2]]]), []);
  eq('cb: map add -> multiply is legal', C.mapProblem('add', 'multiply'), '');
  eq(
    'cb: map to another signature is refused',
    C.mapProblem('add', 'divide'),
    'add and divide have different signatures'
  );
  eq('cb: map from an unknown node', C.mapProblem('nope', 'add'), 'unknown node "nope"');
  eq('cb: map to an unknown node', C.mapProblem('add', 'nope'), 'unknown node "nope"');
  eq('cb: map with a bad signature is a validation error', errOf(['map', 'not', 'add', ['value', 1]]), [
    'map: not and add have different signatures',
  ]);
  eq(
    'cb: map wrapping an action is legal',
    errs(C.check(['map', 'add', 'subtract', ['note', 'x']], 'action', [], [])),
    []
  );

  // ---- the renamed nodes (owner 2026-12-22): a card saved before that day opens with today's names, a new one stays as it is
  const oldCard = Object.assign(C.emptyCard(), {
    defaultSpell: sp('default', [
      [
        'Then',
        ['any', 'me', ['summons', 'any', 'board', 'main'], ['fix', ['value', 1]], ['hitStack', ['it'], ['value', 1]]],
      ],
      ['addMap', ['self'], 'legalTarget', ['and', ['prev'], ['count', ['callArg', 4]]], 'passingResolved'],
      ['castFree', ['nth', ['cards', ['player', 'me'], 'hand'], ['value', 1]], 'both'],
      ['draw', ['player', 'me'], ['spellContains', ['self'], ['string', 'castFree']]],
    ]),
  });
  const now = C.importCard(oldCard);
  eq('modern: an old card in today’s names', now.defaultSpell.effect, [
    [
      'then',
      [
        'forPicked',
        'me',
        ['summons', 'any', 'main'],
        ['readWhenPut', ['value', 1]],
        ['damageStack', ['it'], ['value', 1]],
      ],
    ],
    ['addMap', ['self'], 'canBeTargeted', ['and', ['previousValue'], ['count', ['callArg', 'player']]], 'turnEnd'],
    ['castCards', ['nthOldest', ['cards', ['player', 'me'], 'hand'], ['value', 1]], 'both'],
    ['draw', ['player', 'me'], ['spellUses', ['self'], ['string', 'castCards']]],
  ]);
  eq('modern: it has no error', errs(C.validateCard(now)), []);
  eq('modern: again changes nothing', C.importCard(now).defaultSpell, now.defaultSpell);
  // callArg by name: only the arguments of the mapped function
  const argCheck = (fn, name) => errs(C.check(['addMap', ['self'], fn, ['callArg', name], 'leaves'], 'action', [], []));
  eq('callArg: an argument of the rule', argCheck('canMove', 'to'), []);
  eq('callArg: an argument of a mapped node', argCheck('gainLife', 'n'), []);
  eq('callArg: another name is refused', argCheck('canMove', 'zone'), [
    'callArg: canMove has no argument "zone" (it has what, to, source, running, player, how)',
  ]);
  // a node of the catalog the engine has no code for
  C.byId.notBuilt = { id: 'notBuilt', ret: 'action', cat: 'effect', args: [] };
  eq('a node without engine code is refused', errs(C.check(['notBuilt'], 'action', [], [])), [
    'the engine can’t run notBuilt yet',
  ]);
  delete C.byId.notBuilt;
  eq(
    'every engine rule has its argument names',
    C.ENGINE_FNS.filter(f => !C.argNames(f).length),
    []
  );
});
