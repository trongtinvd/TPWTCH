// engine-table.js - js/game/engine-table-logic.js (the dev table's labels, grouping, board layout) and the stub ids
// a seat view sends back (EngineView.real, EngineHost.send).
Tests.add('engine-table', () => {
  const { check, eq } = Tests.ctx;
  const L = EngineTableLogic,
    h = EngineHost.fuzz(4),
    v = h.view(0);
  // board layout: foe back, foe front, own front, own back; thumb..pinky in both halves
  const rows = L.rows(v);
  eq(
    'table: four rows of five zones',
    rows.map(r => r.zones.filter(Boolean).length),
    [5, 5, 5, 5]
  );
  eq(
    'table: foe back, foe front, own front, own back',
    rows.map(r => [r.owner, r.row]),
    [
      [1, 'back'],
      [1, 'front'],
      [0, 'front'],
      [0, 'back'],
    ]
  );
  eq(
    'table: columns thumb to pinky on both sides',
    rows.map(r => r.zones.map(z => z.column).join('')),
    ['01234', '01234', '01234', '01234']
  );
  eq('table: facing zones share a column', rows[1].zones[2].column, rows[2].zones[2].column);
  // labels
  const own = rows[2].zones[2].key,
    foe = rows[1].zones[0].key;
  eq('table: zone names', [L.zoneName(v, own), L.zoneName(v, foe)], ['your middle front', "foe's thumb front"]);
  eq(
    'table: players and yes / no',
    [L.optionLabel(v, 0), L.optionLabel(v, 1), L.optionLabel(v, 'yes')],
    ['you', 'foe', 'yes']
  );
  const mine = v.piles.hand[0][0],
    theirs = v.piles.hand[1][0];
  eq('table: an own card by name', L.optionLabel(v, mine), v.objs[mine].name);
  eq(
    'table: a hidden card (stub or real id) says so',
    [L.optionLabel(v, theirs), L.optionLabel(v, h.state.hand[1][0])],
    ['a hidden card', 'a hidden card']
  );
  eq(
    'table: command labels',
    ['pass', 'endTurn', 'combat'].map(t => L.label(v, { t })),
    ['Pass', 'End turn', 'Combat']
  );
  eq(
    'table: cast / activate / attack labels',
    [
      L.label(v, { t: 'cast', card: mine }),
      L.short({ t: 'activate', obj: 's1', i: 1 }),
      L.short({ t: 'attack', obj: 's1' }),
    ],
    ['Cast ' + v.objs[mine].name, 'Activate #2', 'Attack']
  );
  check('table: turn line names the step', /^Turn \d+ \((you|foe)\) · /.test(L.turnLine(v)));
  eq('table: game over line', L.turnLine({ seat: 0, result: { winner: 1, why: 'life' } }), 'Game over: foe won (life)');
  // an answer is sent only when it is complete; error codes as words
  eq(
    'table: answer complete',
    [0, 1, 2, 3].map(k => [L.ready({ min: 2, n: 2 }, k), L.ready({ min: 0, n: 2 }, k)].map(Number).join('')),
    ['01', '01', '11', '00']
  );
  eq('table: how many', [L.wants({ min: 1, n: 1 }), L.wants({ min: 0, n: 2 })], ['1', '0 to 2']);
  eq(
    'confirm count (owner 2026-12-17): picked / at most, the least only when above 0 and below the most',
    [
      L.counter({ min: 1, n: 1 }, 0),
      L.counter({ min: 0, n: 3 }, 3),
      L.counter({ min: 1, n: 3 }, 2),
      L.counter({ min: 3, n: 3 }, 2),
    ],
    ['0/1', '3/3', '2/3, at least 1', '2/3']
  );
  eq('table: reasons', [L.reason('ap'), L.reason('zzz')], ['not enough action points', 'zzz']);
  // grouping: object commands sit on their object
  const g = L.group([
    { t: 'pass' },
    { t: 'cast', card: 'c1' },
    { t: 'activate', obj: 's2', i: 0 },
    { t: 'attack', obj: 's2' },
  ]);
  eq('table: grouped actions', [g.general.length, g.by.c1.length, g.by.s2.length], [1, 1, 2]);
  // stub ids: a seat names hidden cards by stub; the host turns them back into real ids
  eq('real: a stub becomes its card', EngineView.real(h.state, 0, theirs), h.state.hand[1][0]);
  eq(
    'real: other ids stay',
    [EngineView.real(h.state, 0, mine), EngineView.real(h.state, 0, 'yes'), EngineView.real(h.state, 0, 'hzz')],
    [mine, 'yes', 'hzz']
  );
  eq('real: own cards are no stubs for the owner', EngineView.real(h.state, 1, theirs), theirs);
  // a random game where every answer is sent through the seat's view (stub ids included) is never refused for it
  const r = Fuzz.rng(5),
    hh = EngineHost.fuzz(6),
    bad = [];
  for (let i = 0; i < 200 && hh.waitingFor() != null; i++) {
    const p = hh.waitingFor(),
      sv = hh.view(p);
    if (sv.choice && !sv.choice.waiting) {
      const c = sv.choice,
        ids = c.options.slice(0, c.n),
        why = hh.send(p, { t: 'answer', ids });
      if (why) bad.push(why);
    } else if (!hh.randomStep(p, r)) hh.randomStep(1 - p, r);
  }
  eq('table: answers from the seat view are accepted', bad, []);
});
