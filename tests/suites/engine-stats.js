// engine-stats.js - engine, stage 4 (Stats): the game dictionary (board passives and map statuses, newest wins), stats
// (power, hp), buff / setBase, addMap / prev, status expiry (Docs/CARD_DATA.md "Engine functions and maps", js/engine/stats.js).
Tests.add('engine-stats', () => {
  const { eq, check } = Tests.ctx;
  const card = (id, frame, more) => {
    const c = NodeCatalog.setFrame(NodeCatalog.emptyCard(), frame);
    c.id = id;
    c.name = id;
    return Object.assign(c, more);
  };
  const passive = (...effect) => Object.assign(NodeCatalog.newSpell('passive', 'summonEnchantment'), { effect });
  const mine = ['summons', 'me', 'board', 'main'];
  const pool = EngineLoader.load([
    card('wolf', 'summonUnit', { summonPower: 3, summonHp: 2 }),
    card('wall', 'summonEnchantment', { summonHp: 5 }),
    card('bolt', 'spell', {
      defaultSpell: Object.assign(NodeCatalog.newSpell('default'), { effect: [['note', 'x']] }),
    }),
    // +1 power to every own main summon
    card('drum', 'summonEnchantment', { summonHp: 1, passive: [passive(['buff', mine, 'power', ['value', 1]])] }),
    // own main summons have 5 power
    card('crown', 'summonEnchantment', { summonHp: 1, passive: [passive(['setBase', mine, 'power', ['value', 5]])] }),
    // +2 hp to own main summons
    card('oak', 'summonEnchantment', { summonHp: 1, passive: [passive(['buff', mine, 'hp', ['value', 2]])] }),
  ]);
  eq('stats fixture: loads', pool.errors, []);
  const fresh = () => Board.newState(pool.cards);
  const cast = (st, id, p, zones, role) =>
    Engine.run(['SummonUnit', zones ? ['$v', zones] : null, role || 'main'], {
      state: st,
      controller: p,
      card: { cardId: id, owner: p },
      choose: (w, o, n) => o.slice(0, n),
    });
  const ench = (st, id, p) =>
    Engine.run(['SummonEnchantment', null, 'main'], {
      state: st,
      controller: p,
      card: { cardId: id, owner: p },
      choose: (w, o, n) => o.slice(0, n),
    });
  const run = (st, tree, p, extra) =>
    Engine.run(tree, Object.assign({ state: st, controller: p == null ? 0 : p }, extra));
  const v = x => ['$v', x];
  const pw = (st, id) => run(st, ['power', v(id)]);
  const hp = (st, id) => run(st, ['hp', v(id)]);

  // ---- printed stats
  let st = fresh();
  const w = cast(st, 'wolf', 0),
    e = ench(st, 'wall', 0);
  eq('power / hp: a unit reads its printed values', [pw(st, w), hp(st, w)], [3, 2]);
  eq('power / hp: an enchantment has hp, no power (0)', [pw(st, e), hp(st, e)], [0, 5]);
  eq('power / hp: a set sums', [pw(st, [w, e]), hp(st, [w, e])], [3, 7]);
  const c = Board.addCard(st, 'bolt', 0, 'hand');
  eq('power / hp: a card has none (0)', [pw(st, c), hp(st, c)], [0, 0]);
  const sup = cast(st, 'wolf', 0, [st.objs[w].place.zone], 'support');
  eq('power / hp: a support is suppressed (Q58): 0', [pw(st, sup), hp(st, sup)], [0, 0]);
  eq('power: Engine.call asks one object', Engine.call({ state: st }, 'power', [w]), 3);

  // ---- board passives
  st = fresh();
  const a = cast(st, 'wolf', 0),
    foe = cast(st, 'wolf', 1);
  const d = ench(st, 'drum', 0);
  eq('buff: +1 power to own main summons', [pw(st, a), pw(st, foe)], [4, 3]);
  eq('buff: an object without that stat is skipped (enchantment power)', pw(st, d), 0);
  const b = cast(st, 'wolf', 0);
  eq('buff: applies to a summon that entered later (sets read at call time)', pw(st, b), 4);
  Board.move({ state: st, controller: 0 }, d, 'gy');
  eq('buff: ends when the source leaves (a GY summon’s passive does nothing)', pw(st, a), 3);

  st = fresh();
  const x = cast(st, 'wolf', 0);
  ench(st, 'drum', 0);
  ench(st, 'crown', 0);
  eq('order: buff then setBase -> setBase wins (newest wraps older)', pw(st, x), 5);
  st = fresh();
  const y = cast(st, 'wolf', 0);
  ench(st, 'crown', 0);
  ench(st, 'drum', 0);
  eq('order: setBase then buff -> 5 + 1', pw(st, y), 6);
  ench(st, 'oak', 0);
  eq('buff: hp', hp(st, y), 4);

  // a passive of a suppressed summon does nothing (Q58)
  st = fresh();
  const z = cast(st, 'wolf', 0);
  const main = ench(st, 'wall', 0);
  run(st, ['SummonEnchantment', v([st.objs[main].place.zone]), 'support'], 0, {
    card: { cardId: 'drum', owner: 0 },
    choose: (w2, o, n) => o.slice(0, n),
  });
  eq('passive: a support’s passive is suppressed', pw(st, z), 3);

  // ---- addMap / prev (statuses that map a function, newest wins with the passives)
  st = fresh();
  const m = cast(st, 'wolf', 0);
  const dbl = ['addMap', v([m]), 'power', ['multiply', ['prev'], ['value', 2]], 'passingResolved'];
  eq('addMap: returns 1', run(st, dbl), 1);
  eq('addMap: power x2', pw(st, m), 6);
  eq(
    'addMap: the status',
    [st.objs[m].statuses[0].kind, st.objs[m].statuses[0].name, st.objs[m].statuses[0].until],
    ['map', 'power', 'passingResolved']
  );
  ench(st, 'drum', 0);
  eq('order: x2 then +1 = 3 x 2 + 1', pw(st, m), 7);
  st = fresh();
  const m2 = cast(st, 'wolf', 0);
  ench(st, 'drum', 0);
  run(st, ['addMap', v([m2]), 'power', ['multiply', ['prev'], ['value', 2]], 'passingResolved']);
  eq('order: +1 then x2 = (3 + 1) x 2', pw(st, m2), 8);
  const other = cast(st, 'wolf', 0);
  eq('addMap: only the objects it was put on', pw(st, other), 4);
  eq('expire: passingResolved statuses end', Board.expire(st, 'passingResolved'), 1);
  eq('expire: back to the passive alone', pw(st, m2), 4);
  eq('expire: nothing left', Board.expire(st, 'passingResolved'), 0);

  st = fresh();
  const r = cast(st, 'wolf', 0);
  run(st, ['addMap', v([r]), 'power', ['add', ['power', v([r])], ['value', 1]], 'leaves']);
  eq('addMap: "to" reads the dictionary where the map is (no self-loop): 3 + 1', pw(st, r), 4);
  run(st, ['addMap', v([r]), 'power', ['add', ['prev'], ['value', 10]], 'leaves']);
  eq('addMap: a newer one wraps the older', pw(st, r), 14);
  Board.move({ state: st, controller: 0 }, r, 'gy');
  eq('addMap: leaving the board ends it', st.objs[r].statuses, []);

  st = fresh();
  run(st, ['addMap', v(['z0f0']), 'zoneUsable', ['value', 0], 'never']);
  eq('addMap: on a zone, an engine rule (zoneUsable)', Engine.call({ state: st }, 'zoneUsable', ['z0f0']), 0);
  eq('addMap: summoning sees it (skips the zone)', st.objs[cast(st, 'wolf', 0)].place.zone, 'z0f1');
  eq('addMap: other zones untouched', Engine.call({ state: st }, 'zoneUsable', ['z0f2']), true);
  eq('addMap: an empty set does nothing (0)', run(st, ['addMap', v([]), 'power', ['prev'], 'never']), 0);
  eq(
    'addMap: an engine internal ($v) cannot be mapped (0)',
    run(st, ['addMap', v(['z0f1']), '$v', ['value', 0], 'never']),
    0
  );

  st = fresh();
  const k = Board.addCard(st, 'bolt', 0, 'hand'),
    l = Board.addCard(st, 'bolt', 0, 'hand');
  run(st, ['addMap', v([k]), 'cardDest', ['value', 'exile'], 'never']);
  run(st, ['addMap', v([l]), 'cardDest', ['value', 'exile'], 'leaves']);
  run(st, ['move', v([k, l]), 'gy']);
  eq(
    'addMap: cardDest per card ("never" keeps it, it follows the card)',
    [st.objs[k].place.at, st.objs[l].place.at, st.objs[k].statuses.length],
    ['exile', 'exile', 1]
  );
  run(st, ['move', v([k, l]), 'hand']);
  eq(
    'addMap: "leaves" ended with the first move, "never" still sends to exile',
    [st.objs[k].place.at, st.objs[l].place.at],
    ['exile', 'hand']
  );

  // ---- the game dictionary
  st = fresh();
  const g = cast(st, 'wolf', 0);
  const d1 = Stats.dict(st);
  check('dict: cached while the state does not change', Stats.dict(st) === d1);
  run(st, ['addMap', v([g]), 'power', ['prev'], 'never']);
  check('dict: rebuilt after a change', Stats.dict(st) !== d1);
  eq('dict: Engine.run without a dict uses the game dictionary', run(st, ['power', v([g])]), 3);
  eq(
    'dict: an explicit dict is kept (base: no statuses)',
    run(st, ['addMap', v([g]), 'power', ['value', 9], 'never']) && run(st, ['power', v([g])], 0, { dict: Dict.BASE }),
    3
  );
  eq('dict: and with the game dictionary', pw(st, g), 9);
  const seqs = st.objs[g].statuses.map(s => s.seq);
  check('statuses: each gets the next game clock seq', seqs[1] > seqs[0] && seqs[0] > st.objs[g].seq);
  eq('inline map still works over the game dictionary', run(st, ['map', 'power', 'hp', ['power', v([g])]]), 2);

  // ---- validation (builder): what an outside map may remap
  const bad = (name, to) => {
    const c2 = card('t', 'spell');
    c2.defaultSpell.effect = [['addMap', ['summons', 'me', 'board', 'main'], name, to || ['prev'], 'passingResolved']];
    return NodeCatalog.validateCard(c2)
      .filter(p => p.level === 'error')
      .map(p => p.msg);
  };
  eq('validate: addMap on a value node', bad('power'), []);
  eq('validate: addMap on an engine rule', bad('zoneUsable'), []);
  eq('validate: addMap never remaps Math', bad('add'), [
    'addMap: an outside map cannot remap add (Math, Flow and Meta only inside map)',
  ]);
  eq('validate: nor Flow / Meta', [bad('Then').length, bad('param').length], [1, 1]);
  eq('validate: an unknown name', bad('nope'), ['addMap: unknown function "nope"']);
});
