// engine-hand.js - engine, stage 9 (Hand and randomness): discard, seeded shuffle, positions (nth, stackPos, oldest = 1,
// owner 2026-12-05) and stackObjects (spells only until stage 10).
Tests.add('engine-hand', () => {
  const { eq, check } = Tests.ctx;
  const card = (id, frame, more) => {
    const c = NodeCatalog.setFrame(NodeCatalog.emptyCard(), frame);
    c.id = id;
    c.name = id;
    return Object.assign(c, more);
  };
  const bolt = card('bolt', 'spell');
  bolt.defaultSpell.effect = [['draw', ['player', 'me'], ['value', 1]]];
  const pool = EngineLoader.load([
    bolt,
    card('wolf', 'summonUnit', { summonPower: 3, summonHp: 2 }),
    card('wall', 'summonEnchantment', { summonHp: 5 }),
  ]);
  eq('hand fixture: loads', pool.errors, []);
  const fresh = cfg => Board.newState(pool.cards, cfg);
  const asked = [];
  const run = (st, tree, extra) =>
    Engine.run(
      tree,
      Object.assign(
        { state: st, controller: 0, choose: (w, o, n) => (asked.push([w, o.slice(), n]), o.slice(-n)) },
        extra
      )
    );
  const v = x => ['$v', x];
  const me = ['player', 'me'],
    foe = ['player', 'foe'],
    num = x => ['value', x];
  const add = (st, p, pile, ids) => ids.map(id => Board.addCard(st, id, p, pile));
  const moves = st =>
    st.events
      .filter(e => e.type === 'move')
      .map(e => [e.what, Board.placeName(e.from), Board.placeName(e.to), e.by, e.as || '']);

  // ---- discard
  let st = fresh();
  const h = add(st, 0, 'hand', ['bolt', 'wolf', 'wall']);
  asked.length = 0;
  eq('discard: 1 when a card went', run(st, ['discard', me, num(2)]), 1);
  eq('discard: the discarding player picks, from the hand', asked, [[0, h, 2]]);
  eq('discard: picked cards go to the GY, one move each, as discard', moves(st), [
    [h[1], 'hand', 'gy', 'effect', 'discard'],
    [h[2], 'hand', 'gy', 'effect', 'discard'],
  ]);
  asked.length = 0;
  eq(
    'discard: fewer cards than n discards them all, nobody asked',
    [run(st, ['discard', me, num(5)]), st.hand[0], asked],
    [1, [], []]
  );
  eq(
    'discard: an empty hand or n < 1 = 0',
    [run(st, ['discard', me, num(1)]), run(fresh(), ['discard', me, num(0)])],
    [0, 0]
  );
  st = fresh();
  const h1 = add(st, 1, 'hand', ['bolt', 'wolf']);
  asked.length = 0;
  run(st, ['discard', foe, num(1)]);
  eq('discard: the foe picks its own cards', [asked[0][0], st.gy[1]], [1, [h1[1]]]);
  st = fresh();
  add(st, 0, 'hand', ['bolt']);
  add(st, 1, 'hand', ['bolt']);
  eq(
    'discard: a set of players, each discards',
    [run(st, ['discard', v([0, 1]), num(1)]), st.gy[0].length, st.gy[1].length],
    [1, 1, 1]
  );
  st = fresh();
  const h2 = add(st, 0, 'hand', ['bolt', 'wolf']);
  run(st, ['discard', me, num(1)], { choose: () => ['c99', 'z0f0'] });
  eq('discard: answers outside the hand are dropped (nothing discarded)', st.hand[0], h2);

  // ---- shuffle (seeded)
  const order = seed => {
    const s = fresh({ seed });
    add(s, 0, 'deck', ['bolt', 'wolf', 'wall', 'bolt', 'wolf', 'wall', 'bolt', 'wolf']);
    run(s, ['shuffle', me]);
    return s.deck[0].slice();
  };
  eq('shuffle: the same seed gives the same order', order(7), order(7));
  check('shuffle: another seed gives another order', JSON.stringify(order(7)) !== JSON.stringify(order(8)));
  eq('shuffle: the same cards', order(7).slice().sort(), order(1).slice().sort());
  st = fresh({ seed: 3 });
  add(st, 0, 'deck', ['bolt', 'wolf', 'wall', 'bolt']);
  const r0 = st.rng;
  eq(
    'shuffle: 1, no move events, one shuffle event',
    [run(st, ['shuffle', me]), moves(st), st.events.map(e => [e.type, e.who])],
    [1, [], [['shuffle', 0]]]
  );
  check('shuffle: the generator moved on (a second shuffle differs)', st.rng !== r0);
  eq(
    'shuffle: places unchanged',
    st.deck[0].every(id => st.objs[id].place.at === 'deck'),
    true
  );
  eq('shuffle: an empty deck = 0, no event', [run(fresh(), ['shuffle', me]), fresh().events], [0, []]);
  check(
    'shuffle: the state stays JSON (rng is a number)',
    typeof st.rng === 'number' && JSON.parse(JSON.stringify(st)).rng === st.rng
  );
  const rs = fresh({ seed: 5 }),
    xs = [0, 1, 2, 3, 4].map(() => Board.random(rs));
  check(
    'random: in [0, 1)',
    xs.every(x => x >= 0 && x < 1)
  );
  eq('random: repeats with the seed', [0, 1, 2, 3, 4].map(() => Board.random(fresh({ seed: 5 }))).length, 5);
  const ra = fresh({ seed: 5 }),
    rb = fresh({ seed: 5 });
  eq('random: same seed, same sequence', [Board.random(ra), Board.random(ra)], [Board.random(rb), Board.random(rb)]);

  // ---- nth: 1 = the oldest, least likely to change
  st = fresh();
  const d = add(st, 0, 'deck', ['bolt', 'wolf', 'wall']); // d[0] is the top
  eq('nth deck: 1 = the bottom', run(st, ['nthOldest', ['cards', me, ['string', 'deck']], num(1)]), [d[2]]);
  eq('nth deck: count = the top', run(st, ['nthOldest', ['cards', me, ['string', 'deck']], num(3)]), [d[0]]);
  const g = add(st, 0, 'gy', ['bolt', 'wolf']);
  eq('nth GY: 1 = the first one in', run(st, ['nthOldest', ['cards', me, ['string', 'gy']], num(1)]), [g[0]]);
  eq(
    'nth: out of range = empty',
    [0, -1, 4].map(n => run(st, ['nthOldest', ['cards', me, ['string', 'deck']], num(n)])),
    [[], [], []]
  );
  eq('nth: of an empty set = empty', run(st, ['nthOldest', v([]), num(1)]), []);
  eq('nth: the set order does not matter', run(st, ['nthOldest', v([d[0], d[2], d[1]]), num(1)]), [d[2]]);
  run(st, ['draw', me, num(1)]);
  run(st, ['move', v([g[0]]), ['value', 'hand']]);
  const hd = st.hand[0];
  eq('nth hand: by the order cards came in', run(st, ['nthOldest', ['cards', me, ['string', 'hand']], num(1)]), [
    hd[0],
  ]);
  eq(
    'nth mixed places: by the move that put each there (setup first)',
    run(st, ['nthOldest', v([g[0], d[1], g[1]]), num(1)]),
    [d[1]]
  );

  // ---- stack: stackPos (bottom = 1, not there = -1), stackObjects, Bolt's shape
  st = fresh();
  const [a1, a2, a3, a4] = add(st, 0, 'hand', ['bolt', 'wolf', 'wall', 'bolt']);
  for (const x of [a1, a2, a3]) Board.move({ state: st, controller: 0 }, x, 'stack', 'effect', 'cast');
  eq('stack: top first in the state', st.stack, [a3, a2, a1]);
  eq(
    'stackPos: bottom = 1, top = count',
    [a1, a2, a3].map(x => run(st, ['stackPos', v([x])])),
    [1, 2, 3]
  );
  eq(
    'stackPos: not on the stack = -1, nothing = -1',
    [run(st, ['stackPos', v([a4])]), run(st, ['stackPos', v([])])],
    [-1, -1]
  );
  eq(
    'stackObjects: spells on the stack (any / spell), abilities and attacks wait for stage 10',
    [run(st, ['stackObjects', ['value', 'any']]).length, run(st, ['stackObjects', ['value', 'attack']])],
    [3, []]
  );
  const under = ['nthOldest', ['stackObjects', ['value', 'any']], ['subtract', ['stackPos', ['self']], num(1)]];
  eq('Bolt shape: the spell right under itself', run(st, under, { self: a3 }), [a2]);
  eq('Bolt shape: at the bottom = nothing', run(st, under, { self: a1 }), []);
  eq('Bolt shape: not on the stack (-1 - 1) = nothing', run(st, under, { self: 'c99' }), []);
});
