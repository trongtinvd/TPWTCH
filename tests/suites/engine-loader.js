// engine-loader.js - engine: the loader (js/engine/loader.js): validation, duplicate ids, capsule inlining, cycles and the
// 200 MB / 10 s limit (owner ruling 2026-12-05). Spec: Docs/CARD_DATA.md "Capsules".
Tests.add('engine-capsule', () => {
  const { eq, check } = Tests.ctx;
  const v = n => ['value', n];
  const card = (id, effect, params) => {
    const c = NodeCatalog.setFrame(NodeCatalog.emptyCard(), 'spell');
    c.id = id;
    c.name = id;
    c.defaultSpell.effect = effect;
    c.defaultSpell.params = params || [];
    return c;
  };
  const fireBall = card('fireBall', [['fallback', ['param', 'target'], v(3)]], [{ name: 'target', value: null }]);
  const runId = (pool, id) => Engine.runSpell(pool.cards[id].defaultSpell).results;
  let pool = EngineLoader.load([fireBall, card('passTen', [['capsule', 'fireBall', ['arg', 'target', v(10)]]])]);
  eq('loader: no errors', pool.errors, []);
  eq('capsule: alone the card falls back', runId(pool, 'fireBall'), [3]);
  eq('capsule: a passed arg reaches the capsuled spell', runId(pool, 'passTen'), [10]);
  check('capsule: inlined, no capsule node left', !JSON.stringify(pool.cards.passTen).includes('"capsule"'));
  check('loader: the cards are frozen', Object.isFrozen(pool.cards.passTen.defaultSpell.effect[0]));
  pool = EngineLoader.load([fireBall, card('noArg', [['capsule', 'fireBall']])]);
  eq('capsule: no arg = the capsuled spell falls back', runId(pool, 'noArg'), [3]);
  pool = EngineLoader.load([
    fireBall,
    card('twice', [
      ['capsule', 'fireBall', ['arg', 'target', v(1)]],
      ['capsule', 'fireBall', ['arg', 'target', v(2)]],
    ]),
  ]);
  eq('capsule: the same spell twice = two copies with their own params', runId(pool, 'twice'), [1, 2]);
  pool = EngineLoader.load([
    fireBall,
    card('relay', [['capsule', 'fireBall', ['arg', 'target', ['param', 't']]]], [{ name: 't', value: null }]),
    card('outer', [['capsule', 'relay', ['arg', 't', v(7)]]]),
  ]);
  eq('capsule: nested, an arg passed through a param', runId(pool, 'outer'), [7]);
  pool = EngineLoader.load([card('two', [v(1), v(0)]), card('useTwo', [['capsule', 'two']])]);
  eq('capsule: several statements become one Combine', pool.cards.useTwo.defaultSpell.effect[0][0], 'Combine');
  eq('capsule: its result is the Combine mask', runId(pool, 'useTwo'), [2]);
  const errsOf = cards => EngineLoader.load(cards).errors;
  eq('loader: a cycle is refused', errsOf([card('a', [['capsule', 'b']]), card('b', [['capsule', 'a']])]), [
    'a: capsule cycle a -> b -> a',
    'b: capsule cycle b -> a -> b',
  ]);
  eq('loader: a capsule of itself is refused', errsOf([card('a', [['capsule', 'a']])]), ['a: capsule cycle a -> a']);
  // a card's other spell may capsule its own default spell (owner 2026-12-12, Lightning Bolt's Flashback): only the default
  // spell is on the cycle path, so a real loop through it is still refused
  const withAbility = (id, dflt, ability) =>
    Object.assign(card(id, dflt), {
      activate: [Object.assign(NodeCatalog.newSpell('activate', 'spell'), { name: 'again', effect: ability })],
    });
  pool = EngineLoader.load([withAbility('bolt', [v(3)], [['capsule', 'bolt']])]);
  eq(
    'loader: an ability capsuling its own default spell is fine (inlined once)',
    [pool.errors, pool.cards.bolt.activate[0].effect],
    [[], [v(3)]]
  );
  eq(
    'loader: ... but a default spell that capsules its own card is still a loop',
    errsOf([withAbility('loop', [['capsule', 'loop']], [['capsule', 'loop']])]),
    ['loop: capsule cycle loop -> loop']
  );
  eq(
    'loader: ... and so is a loop through another card',
    errsOf([withAbility('x', [['capsule', 'y']], [['capsule', 'x']]), card('y', [['capsule', 'x']])]),
    ['x: capsule cycle x -> y -> x', 'y: capsule cycle y -> x -> y']
  );
  eq('loader: an unknown capsule id', errsOf([card('a', [['capsule', 'zzz']])]), ['a: capsule of unknown card zzz']);
  eq(
    'loader: an arg the capsuled spell has no param for',
    errsOf([fireBall, card('a', [['capsule', 'fireBall', ['arg', 'oops', v(1)]]])]),
    ['a: capsule fireBall has no parameter oops']
  );
  eq('loader: two cards with one id', errsOf([fireBall, fireBall]), ['fireBall: two cards have this id']);
  eq('loader: a broken card is refused', errsOf([card('a', [['nope']])]), ['a: unknown node "nope"']);
  eq('loader: an empty slot is refused (a playable card has none)', errsOf([card('a', [['if', v(1), null, null]])]), [
    'a: empty action slot',
  ]);
  // the limit (owner ruling 2026-12-05: 200 MB or 10 s, configurable)
  eq('loader: the default limit', Engine.LIMITS, { bytes: 200 * 1024 * 1024, ms: 10000, cmdMs: 10000 });
  const chain = [card('c0', [v(1)])];
  for (let i = 1; i < 8; i++)
    chain.push(
      card('c' + i, [
        ['capsule', 'c' + (i - 1)],
        ['capsule', 'c' + (i - 1)],
      ])
    );
  eq('loader: a chain within the limit loads', EngineLoader.load(chain).errors, []);
  const size = id => JSON.stringify(EngineLoader.load(chain).cards[id].defaultSpell.effect).length;
  check('loader: each level doubles the inlined size', size('c7') > 1.9 * size('c6'));
  eq('loader: c7 runs (two Combines of every step)', runId(EngineLoader.load(chain), 'c7'), [3, 3]);
  check(
    'loader: past the size limit = load error',
    EngineLoader.load(chain, { limits: { bytes: 2000 } }).errors.some(e => /past the limit/.test(e))
  );
  check(
    'loader: past the time limit = load error',
    EngineLoader.load(chain, { limits: { ms: -1 } }).errors.some(e => /past the limit/.test(e))
  );
});

// check(id, args): a capsule for values (owner 2026-12-15): one statement that only reads the game, put in place of the node
// (passed trees replace its parameters, else their own default), usable in conditions, trigger events and filters
Tests.add('engine-check', () => {
  const { eq, check } = Tests.ctx;
  const v = n => ['value', n];
  const card = (id, effect, params, more) => {
    const c = NodeCatalog.setFrame(NodeCatalog.emptyCard(), 'spell');
    Object.assign(c, { id, name: id }, more);
    c.defaultSpell.effect = effect;
    c.defaultSpell.params = params || [];
    return c;
  };
  const runId = (pool, id) => Engine.runSpell(pool.cards[id].defaultSpell).results;
  const big = card('big', [['greaterThan', ['param', 'x'], v(5)]], [{ name: 'x', value: v(9) }], { capsule: true });
  let pool = EngineLoader.load([
    big,
    card('passed', [['check', 'big', ['arg', 'x', v(3)]]]),
    card('own', [['check', 'big']]),
    card('inCond', [v(1)], [], {}),
  ]);
  eq('check: loads', pool.errors, []);
  eq(
    'check: a passed value replaces the parameter; else its own default',
    [runId(pool, 'passed'), runId(pool, 'own')],
    [[0], [1]]
  );
  eq(
    'check: put in place, no spell parameter made',
    [pool.cards.passed.defaultSpell.effect[0], pool.cards.passed.defaultSpell.params],
    [['greaterThan', v(3), v(5)], []]
  );
  const cond = card('cond', [v(1)]);
  cond.defaultSpell.cond = ['check', 'big', ['arg', 'x', v(7)]];
  eq('check: the validator takes it in a condition (it only reads)', NodeCatalog.notReady(cond), []);
  pool = EngineLoader.load([big, cond]);
  eq('check: in a condition, inlined', pool.cards.cond.defaultSpell.cond, ['greaterThan', v(7), v(5)]);
  // refused: a check that acts, asks, has two statements, an unknown parameter, a cycle, or a passed it read inside its filter
  const refused = (cards, re) => EngineLoader.load(cards).errors.some(e => re.test(e));
  check(
    'check: one that changes the game is refused',
    refused([card('acts', [['draw', ['player', 'me'], v(1)]]), card('u1', [['check', 'acts']])], /only read the game/)
  );
  check(
    'check: one that asks a question is refused',
    refused(
      [
        card(
          'asks',
          [['count', ['param', 't']]],
          [{ name: 't', value: ['target', 'me', ['summons', 'any', 'board', 'all'], v(1), 'required'] }]
        ),
        card('u2', [['check', 'asks']]),
      ],
      /only read the game/
    )
  );
  check(
    'check: two statements are refused',
    refused([card('two', [v(1), v(2)]), card('u3', [['check', 'two']])], /one statement/)
  );
  check(
    'check: an unknown parameter is refused',
    refused([big, card('u4', [['check', 'big', ['arg', 'y', v(1)]]])], /no parameter y/)
  );
  check(
    'check: a cycle is refused',
    refused([card('loopA', [['check', 'loopB']]), card('loopB', [['check', 'loopA']])], /cycle/)
  );
  const inner = card(
    'inner',
    [['count', ['filter', ['summons', 'any', 'board', 'all'], ['count', ['intersect', ['it'], ['param', 'x']]]]]],
    [{ name: 'x', value: ['self'] }]
  );
  check(
    'check: a passed tree reading it inside the check’s own filter is refused',
    refused(
      [
        inner,
        card('u5', [
          ['count', ['filter', ['summons', 'any', 'board', 'all'], ['check', 'inner', ['arg', 'x', ['it']]]]],
        ]),
      ],
      /inside a filter/
    )
  );
  eq(
    'check: ... its own default (self) is fine there',
    EngineLoader.load([inner, card('u6', [['check', 'inner']])]).errors,
    []
  );
  // text: worded in place
  eq(
    'check: text worded in place (with the pool), by name without',
    [
      EngineText.card(card('t1', [['check', 'big', ['arg', 'x', v(3)]]]), { pool: [big] })
        .text.split('\n')
        .pop(),
      EngineText.card(card('t2', [['check', 'big']]))
        .text.split('\n')
        .pop(),
    ],
    ['3 is greater than 5.', 'The check "big".']
  );
});
