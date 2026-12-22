// engine.js - engine, stage 1 (Core): the interpreter core (js/engine/). Spec: Docs/CARD_DATA.md, Docs/ARCHITECTURE.md "Card engine".
// No game state yet: math / logic / values, Then / combine / if / repeat, param / fallback, maps and the dictionary, Engine.call
// (cache, self-reading). The loader: tests/suites/engine-loader.js.
Tests.add('engine-math', () => {
  const { eq } = Tests.ctx;
  const run = t => Engine.run(t);
  const v = n => ['value', n];
  eq('math: add', run(['add', v(2), v(3), v(4)]), 9);
  eq('math: add of nothing', run(['add']), 0);
  eq('math: subtract a - b - c', run(['subtract', v(9), v(2), v(3)]), 4);
  eq('math: subtract one', run(['subtract', v(9)]), 9);
  eq('math: subtract of nothing', run(['subtract']), 0);
  eq('math: multiply', run(['multiply', v(2), v(3), v(4)]), 24);
  eq('math: multiply of nothing', run(['multiply']), 0);
  eq('math: divide rounds down', run(['divide', v(7), v(2)]), 3);
  eq('math: divide rounds toward minus infinity (-7 / 2 = -4)', run(['divide', v(-7), v(2)]), -4);
  eq('math: divide 7 / -2 = -4', run(['divide', v(7), v(-2)]), -4);
  eq('math: divide by 0 gives 0', run(['divide', v(7), v(0)]), 0);
  eq('math: pow', run(['pow', v(2), v(10)]), 1024);
  eq('math: pow negative exponent rounds down', run(['pow', v(2), v(-1)]), 0);
  eq('math: pow 0 ^ -1 is bad input', run(['pow', v(0), v(-1)]), 0);
  eq('math: pow overflow is bad input', run(['pow', v(10), v(400)]), 0);
  eq('math: pow (-8) ^ 0.5 is bad input', run(['pow', v(-8), v(0.5)]), 0);
  eq('math: sqrt rounds down', run(['sqrt', v(10)]), 3);
  eq('math: sqrt of negative gives 0', run(['sqrt', v(-4)]), 0);
  eq('math: log exact power (no float error)', run(['log', v(1000), v(10)]), 3);
  eq('math: log 8 base 2', run(['log', v(8), v(2)]), 3);
  eq('math: log rounds down', run(['log', v(9), v(2)]), 3);
  eq('math: log of 0 gives 0', run(['log', v(0), v(2)]), 0);
  eq('math: log base 1 gives 0', run(['log', v(8), v(1)]), 0);
  eq('math: log negative base gives 0', run(['log', v(8), v(-2)]), 0);
  eq('math: min', run(['min', v(4), v(-2), v(7)]), -2);
  eq('math: max', run(['max', v(4), v(-2), v(7)]), 7);
  eq('math: min / max of nothing', [run(['min']), run(['max'])], [0, 0]);
  eq('logic: equal', [run(['equal', v(3), v(3)]), run(['equal', v(3), v(4)])], [1, 0]);
  eq('logic: greaterThan', [run(['greaterThan', v(4), v(3)]), run(['greaterThan', v(3), v(3)])], [1, 0]);
  eq('logic: lessThan', [run(['lessThan', v(2), v(3)]), run(['lessThan', v(3), v(3)])], [1, 0]);
  eq('logic: and', [run(['and', v(1), v(5)]), run(['and', v(1), v(0)]), run(['and'])], [1, 0, 1]);
  eq('logic: or', [run(['or', v(0), v(5)]), run(['or', v(0), v(0)]), run(['or'])], [1, 0, 0]);
  eq('logic: not', [run(['not', v(0)]), run(['not', v(-3)])], [1, 0]);
  eq(
    'logic: sameText',
    [
      run(['sameText', ['string', 'Wolf'], ['string', 'Wolf']]),
      run(['sameText', ['string', 'Wolf'], ['string', 'wolf']]),
    ],
    [1, 0]
  );
  eq('values: value / string', [run(v(-5)), run(['string', 'x'])], [-5, 'x']);
  eq('values: truthy', [0, 1, -1, null, [], [3], ''].map(Engine.truthy), [
    false,
    true,
    true,
    false,
    false,
    true,
    false,
  ]);
  let threw = false;
  try {
    run(['nope']);
  } catch (e) {
    threw = /unknown node nope/.test(e.message);
  }
  eq('engine: an unknown node is a programming error (the loader refuses it first)', threw, true);
});

Tests.add('engine-flow', () => {
  const { eq } = Tests.ctx;
  const v = n => ['value', n];
  // 'note' logs its text and returns 1, so the order steps ran in is visible
  const traced = () => {
    const log = [];
    const dict = Dict.extend(Dict.BASE, { name: 'note', fn: (ctx, args) => (log.push(args[0]), 1) });
    return { log, run: t => Engine.run(t, { dict }) };
  };
  let t = traced();
  eq('Then: runs every step while truthy, returns 1', t.run(['then', ['note', 'a'], ['note', 'b']]), 1);
  eq('Then: the order', t.log, ['a', 'b']);
  t = traced();
  eq('Then: stops at a falsy step, returns 0', t.run(['then', ['note', 'a'], v(0), ['note', 'b']]), 0);
  eq('Then: later steps do not run', t.log, ['a']);
  t = traced();
  eq(
    'Then: a forced step runs after a falsy step; the chain stays failed',
    t.run(['then', v(0), ['force', ['note', 'f']]]),
    0
  );
  eq('Then: the forced step ran', t.log, ['f']);
  t = traced();
  t.run(['then', v(0), ['force', ['note', 'f']], ['note', 'g']]);
  eq('Then: an unforced step after the forced one still does not run', t.log, ['f']);
  eq('force: outside Then it returns its step', Engine.run(['force', v(7)]), 7);
  eq('note: does nothing and returns 1 (a then chain goes on)', Engine.run(['then', ['note', 'x'], v(5)]), 1);
  eq('combine: bitmask, first step = highest bit', Engine.run(['combine', v(1), v(0), v(1)]), 5);
  eq('combine: only the first of two = 0b01', Engine.run(['combine', v(3), v(0)]), 1);
  t = traced();
  t.run(['combine', ['note', 'a'], v(0), ['note', 'b']]);
  eq('combine: runs every step', t.log, ['a', 'b']);
  eq('stepWorked: 1 = the first step', Engine.run(['stepWorked', ['combine', v(1), v(0)], v(1)]), 1);
  eq('stepWorked: 2 = the second step', Engine.run(['stepWorked', ['combine', v(1), v(0)], v(2)]), 0);
  eq(
    'stepWorked: out of range gives 0',
    [Engine.run(['stepWorked', v(5), v(40)]), Engine.run(['stepWorked', v(5), v(-1)])],
    [0, 0]
  );
  eq('stepsWorked', Engine.run(['stepsWorked', ['combine', v(1), v(0), v(1)]]), 2);
  eq('all succeeded = equal(stepsWorked, n)', Engine.run(['equal', ['stepsWorked', ['combine', v(1), v(1)]], v(2)]), 1);
  eq('if: then branch', Engine.run(['if', v(1), v(5), v(7)]), 5);
  eq('if: else branch', Engine.run(['if', v(0), v(5), v(7)]), 7);
  eq('if: no else gives 0', Engine.run(['if', v(0), v(5), null]), 0);
  t = traced();
  t.run(['if', v(1), ['note', 'yes'], ['note', 'no']]);
  eq('if: only the branch taken runs', t.log, ['yes']);
  t = traced();
  eq('repeat: returns how many runs were truthy', t.run(['repeat', v(3), ['note', 'r']]), 3);
  eq('repeat: runs n times', t.log, ['r', 'r', 'r']);
  eq(
    'repeat: 0 or negative runs nothing',
    [Engine.run(['repeat', v(0), v(1)]), Engine.run(['repeat', v(-2), v(1)])],
    [0, 0]
  );
  t = traced();
  t.run(['and', v(0), ['note', 'x']]);
  t.run(['or', v(1), ['note', 'y']]);
  eq('and / or stop early (lazy)', t.log, []);
});

Tests.add('engine-params', () => {
  const { eq } = Tests.ctx;
  const v = n => ['value', n];
  eq('param: reads a passed value', Engine.run(['param', 'x'], { params: { x: 5 } }), 5);
  eq('param: not passed = empty (falsy)', Engine.truthy(Engine.run(['param', 'x'])), false);
  eq('fallback: a when truthy', Engine.run(['orElse', ['param', 'x'], v(9)], { params: { x: 5 } }), 5);
  eq('fallback: b when not passed', Engine.run(['orElse', ['param', 'x'], v(9)]), 9);
  eq(
    'fallback: 0 passed falls back too (fixed per card)',
    Engine.run(['orElse', ['param', 'x'], v(9)], { params: { x: 0 } }),
    9
  );
  eq('fallback: an empty set falls back', Engine.run(['orElse', ['param', 'x'], v(9)], { params: { x: [] } }), 9);
  const spell = {
    params: [
      { name: 'a', value: v(4) },
      { name: 'b', value: ['add', ['param', 'a'], v(1)] },
      { name: 'c', value: null },
    ],
    effect: [
      ['param', 'b'],
      ['orElse', ['param', 'c'], v(-1)],
    ],
  };
  eq(
    'runSpell: params in order (a later one reads an earlier one), then each statement',
    Engine.runSpell(spell).results,
    [5, -1]
  );
});

Tests.add('engine-maps', () => {
  const { eq } = Tests.ctx;
  const v = n => ['value', n];
  const run = t => Engine.run(t);
  eq('map: add -> subtract', run(['map', 'add', 'subtract', ['add', v(9), v(2), v(3)]]), 4);
  eq('map: reaches nested nodes', run(['map', 'add', 'subtract', ['add', v(5), ['add', v(1), v(1)]]]), 5);
  eq('map: only inside it', run(['add', ['map', 'add', 'subtract', ['add', v(5), v(1)]], ['add', v(1), v(1)]]), 6);
  eq(
    'map: the newest (innermost) wins',
    run(['map', 'add', 'subtract', ['map', 'add', 'multiply', ['add', v(3), v(4)]]]),
    12
  );
  eq(
    'map: the target is looked up where the map is (rule 2)',
    run(['map', 'multiply', 'subtract', ['map', 'add', 'multiply', ['add', v(9), v(4)]]]),
    5
  );
  eq('map: no self-loop (add -> add is the old add)', run(['map', 'add', 'add', ['add', v(2), v(3)]]), 5);
  // dictionary entries with a function get prev = the older meaning (rule 1: newer wraps older, B(A(base)))
  const base = Dict.make({ stat: () => 3 });
  const plus1 = { name: 'stat', fn: (ctx, args, prev) => prev(ctx, args) + 1 },
    times2 = { name: 'stat', fn: (ctx, args, prev) => prev(ctx, args) * 2 };
  eq(
    'dict: +1 then x2 = (3 + 1) x 2',
    Engine.run(['stat'], { dict: Dict.extend(Dict.extend(base, plus1), times2) }),
    8
  );
  eq('dict: x2 then +1 = 3 x 2 + 1', Engine.run(['stat'], { dict: Dict.extend(Dict.extend(base, times2), plus1) }), 7);
  eq(
    'dict: other names pass through',
    Engine.run(['stat'], { dict: Dict.extend(base, { name: 'other', fn: () => 0 }) }),
    3
  );
  // Engine.call: what combat, targeting, the UI and the bot use
  let ran = 0;
  const counted = Dict.make({ stat: (ctx, args) => (ran++, Engine.value(ctx, args[0]) * 10) });
  const state = { ver: 0 };
  eq('call: values as arguments', Engine.call({ state, dict: counted }, 'stat', [4]), 40);
  Engine.call({ state, dict: counted }, 'stat', [4]);
  eq('call: cached for the same state version', ran, 1);
  Engine.call({ state, dict: counted }, 'stat', [5]);
  eq('call: other arguments are not the cached ones', ran, 2);
  state.ver++;
  Engine.call({ state, dict: counted }, 'stat', [4]);
  eq('call: a new state version clears the cache', ran, 3);
  const selfReading = Dict.extend(base, {
    name: 'stat',
    fn: (ctx, args, prev) => prev(ctx, args) + Engine.call(ctx, 'stat', []),
  });
  eq(
    'call: a value read while it is being worked out returns the base (rule 7)',
    Engine.call({ state, dict: selfReading }, 'stat', []),
    6
  );
});
