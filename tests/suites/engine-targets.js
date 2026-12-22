// engine-targets.js - engine, stage 6 (Targeting): self, it, filter, all, any, pick, target, canBeTargeted, affects, and
// declaring targets when a spell is put on the stack (Docs/CARD_DATA.md "Sets & targets"; js/engine/targets.js).
Tests.add('engine-targets', () => {
  const { eq } = Tests.ctx;
  const card = (id, frame, more) => {
    const c = NodeCatalog.setFrame(NodeCatalog.emptyCard(), frame);
    c.id = id;
    c.name = id;
    return Object.assign(c, more);
  };
  const pool = EngineLoader.load([
    card('wolf', 'summonUnit', { summonPower: 3, summonHp: 2 }),
    card('bear', 'summonUnit', { summonPower: 1, summonHp: 5 }),
    card('fox', 'summonUnit', { summonPower: 2, summonHp: 1 }),
  ]);
  eq('targets fixture: loads', pool.errors, []);
  const fresh = () => Board.newState(pool.cards);
  const first = (w, o, n) => o.slice(0, n);
  const opts = (st, p, id) => ({ state: st, controller: p, card: { cardId: id, owner: p }, choose: first });
  const unit = (st, id, p, zone) => Engine.run(['summonUnit', zone ? ['$v', [zone]] : null, 'main'], opts(st, p, id));
  const run = (st, tree, p, extra) =>
    Engine.run(tree, Object.assign({ state: st, controller: p || 0, choose: first }, extra));
  const v = x => ['$v', x];
  const foes = ['summons', 'foe', 'main'];
  const tgt = (from, n, need) => ['target', 'me', from, ['value', n], need || 'required'];
  const at = (st, id) => st.objs[id].place.at;
  // a board: P0 wolf c1 (z0f0); P1 bear c2 (z1f0), fox c3 (z1f1): summoned cards keep their card ids
  function board() {
    const st = fresh();
    unit(st, 'wolf', 0, 'z0f0');
    unit(st, 'bear', 1, 'z1f0');
    unit(st, 'fox', 1, 'z1f1');
    return st;
  }

  // ---- self, it, filter, all, any, pick
  let st = board();
  eq('self: the object the spell is on', run(st, ['self'], 0, { self: 'c2' }), ['c2']);
  eq('self: none = empty set', run(st, ['self']), []);
  eq('filter: "it" is each object', run(st, ['filter', foes, ['greaterThan', ['power', ['it']], ['value', 1]]]), [
    'c3',
  ]);
  eq('filter: empty set = empty', run(st, ['filter', ['zones', 'me', 'front', 'occupied'], ['value', 0]]), []);
  eq(
    'all: runs per object, 1 if any ran truthy',
    run(st, ['forEach', foes, ['dealDamage', ['it'], ['value', 1], 'normal']]),
    1
  );
  eq('all: each took 1 damage', [run(st, ['hp', v('c2')]), run(st, ['hp', v('c3')])], [4, 0]);
  eq('all: empty set = 0', run(st, ['forEach', ['noObjects'], ['note']]), 0);
  st = board();
  let asked = null;
  eq(
    'pick: chooser asked at resolution, real choice only',
    run(st, ['pick', 'foe', foes, ['value', 1]], 0, { choose: (w, o, n) => ((asked = [w, o, n]), [o[1]]) }),
    ['c3']
  );
  eq('pick: asks the named player (foe = 1)', asked, [1, ['c2', 'c3'], 1]);
  asked = null;
  // owner 2026-12-15: asked even with no real choice in a game with cfg.askForced (every new game; the client may answer those by
  // itself, a setting per kind)
  st.cfg.askForced = true;
  eq(
    'pick: no real choice is still asked (2 of 2)',
    run(st, ['pick', 'me', foes, ['value', 2]], 0, { choose: (w, o, n, ab, min) => ((asked = [o, n, min]), o) }),
    ['c2', 'c3']
  );
  eq('pick: ... the whole set, as many as there are', asked, [['c2', 'c3'], 2, 2]);
  asked = null;
  eq(
    'pick: more asked than there are: n and the fewest become what there is',
    run(st, ['pick', 'me', foes, ['value', 5]], 0, { choose: (w, o, n, ab, min) => ((asked = [n, min]), o) }),
    ['c2', 'c3']
  );
  eq('pick: ... 2 of 2', asked, [2, 2]);
  asked = null;
  delete st.cfg.askForced;
  eq(
    'pick: a game without askForced (replays recorded before) settles it by itself',
    run(st, ['pick', 'me', foes, ['value', 2]], 0, { choose: () => (asked = 1) }),
    ['c2', 'c3']
  );
  eq('pick: nothing asked', asked, null);
  eq('any: forEach(pick(..), do)', run(st, ['forPicked', 'me', foes, ['value', 1], ['move', ['it'], 'gy']]), 1);
  eq('any: the picked one moved', [at(st, 'c2'), at(st, 'c3')], ['gy', 'board']);

  // ---- target: undeclared = chosen when reached (tests and stage 10 before the stack exists)
  st = board();
  eq('target undeclared: chosen now', run(st, tgt(foes, 1)), ['c2']);
  eq('target: n = 0 = empty', run(st, tgt(foes, 0)), []);

  // ---- declaring when put on the stack
  const spell = (...effect) => ({ params: [], effect });
  st = board();
  let sp = spell(['dealDamage', tgt(foes, 1), ['value', 3], 'normal']);
  let d = Targets.declare(sp, Object.assign(opts(st, 0, 'wolf'), { choose: (w, o) => [o[1]] }));
  eq('declare: legal targets, chosen once', d && d.list.map(x => x.ids), [['c3']]);
  let r = Engine.runSpell(sp, Object.assign(opts(st, 0, 'wolf'), { targets: d.targets, choose: () => ['c2'] }));
  eq(
    'resolve: the declared target is used, not asked again',
    [r.results, at(st, 'c3'), run(st, ['hp', v('c2')])],
    [[1], 'board', 5]
  );
  eq('resolve: the declared target took the damage', Damage.check(st), 1);
  // a required target with no legal option: the spell cannot be put on the stack
  st = fresh();
  eq('declare: required with none = null', Targets.declare(sp, opts(st, 0, 'wolf')), null);
  sp = spell([
    'then',
    ['dealDamage', tgt(foes, 1, 'optional'), ['value', 3], 'normal'],
    ['draw', ['player', 'me'], ['value', 1]],
  ]);
  d = Targets.declare(sp, opts(st, 0, 'wolf'));
  eq('declare: optional with none = declared empty', d && d.list.map(x => x.ids), [[]]);
  // targets in params are declared too (CARD_DATA: params: target = target(..))
  st = board();
  sp = {
    params: [{ name: 'target', value: tgt(foes, 1) }],
    effect: [['dealDamage', ['param', 'target'], ['value', 1], 'normal']],
  };
  d = Targets.declare(sp, Object.assign(opts(st, 0, 'wolf'), { choose: (w, o) => [o[1]] }));
  r = Engine.runSpell(sp, Object.assign(opts(st, 0, 'wolf'), { targets: d.targets }));
  eq('declare: a target in params', [r.params.target, run(st, ['hp', v('c3')])], [['c3'], 0]);
  // targets in a branch that does not run are still declared (Yu-Gi-Oh: chosen when put on the stack)
  sp = spell(['if', ['value', 0], ['move', tgt(foes, 1), 'gy'], 0]);
  d = Targets.declare(sp, opts(st, 0, 'wolf'));
  eq('declare: every branch', d.list.length, 1);

  // ---- illegal at resolution (owner rulings 2026-12-05): checked again against "from" and canBeTargeted, per step
  st = board();
  sp = spell([
    'then',
    ['dealDamage', tgt(foes, 2), ['value', 1], 'normal'],
    ['draw', ['player', 'me'], ['value', 1]],
    ['force', ['gainLife', ['player', 'me'], ['value', 2]]],
  ]);
  const putOn = (s, x) => Targets.declare(s, opts(x, 0, 'wolf'));
  d = putOn(sp, st);
  eq('illegal: both declared', d.list[0].ids, ['c2', 'c3']);
  Engine.run(['move', v('c2'), 'gy'], { state: st, controller: 1 });
  Engine.runSpell(sp, Object.assign(opts(st, 0, 'wolf'), { targets: d.targets }));
  eq('illegal: one left = dropped, the other still hit', run(st, ['hp', v('c3')]), 0);
  st = board();
  st.deck[0] = [];
  d = putOn(sp, st);
  Engine.run(['move', ['$v', ['c2', 'c3']], 'gy'], { state: st, controller: 1 });
  r = Engine.runSpell(sp, Object.assign(opts(st, 0, 'wolf'), { targets: d.targets }));
  eq('illegal: all gone = the step did nothing, Then stops, force runs', [r.results, Damage.life(st, 0)], [[0], 22]);
  // still on the board but no longer matching "from" (control switched): illegal (full check, owner 2026-12-05)
  st = board();
  sp = spell(['move', tgt(foes, 1), 'gy']);
  d = putOn(sp, st);
  st.objs.c2.controller = 0;
  st.ver++;
  r = Engine.runSpell(sp, Object.assign(opts(st, 0, 'wolf'), { targets: d.targets }));
  eq(
    'illegal: control switched = no longer in "from", nothing moved',
    [r.results, at(st, 'c2'), at(st, 'c3')],
    [[0], 'board', 'board']
  );
  // fallback with an illegal passed target is the card's problem: if(setParam(target(..)), capsule(..), 0) (owner 2026-12-05)
  st = board();
  sp = {
    params: [{ name: 't', value: tgt(foes, 1) }],
    effect: [['dealDamage', ['orElse', ['param', 't'], ['player', 'me']], ['value', 3], 'normal']],
  };
  d = putOn(sp, st);
  Engine.run(['move', v('c2'), 'gy'], { state: st, controller: 1 });
  Engine.runSpell(sp, Object.assign(opts(st, 0, 'wolf'), { targets: d.targets }));
  eq('fallback: an emptied target falls back (guard it with if)', Damage.life(st, 0), 17);

  // ---- canBeTargeted(x, source, running, player) and canBeAffected(x, source, running, player): dictionary checks a map can change
  // (owner 2026-12-17: x first, so a passiveMap on x changes only the checks about it)
  const noFox = (name, off) => ({ name, fn: (c, a, prev) => (Engine.value(c, a[0]) === off ? 0 : prev(c, a)) });
  st = board();
  const dict = Dict.extend(Stats.live(st), noFox('canBeTargeted', 'c3'));
  eq('canBeTargeted: base = 1 for anything', run(st, ['canBeTargeted', v('c3'), v('c1')]), 1);
  eq('canBeTargeted: a map removes an option', run(st, tgt(foes, 2), 0, { dict }), ['c2']);
  eq('canBeTargeted: pick is not a target', run(st, ['pick', 'me', foes, ['value', 2]], 0, { dict }), ['c2', 'c3']);
  d = Targets.declare(
    spell(['move', tgt(['filter', foes, ['equal', ['power', ['it']], ['value', 2]]], 1), 'gy']),
    Object.assign(opts(st, 0, 'wolf'), { dict })
  );
  eq('canBeTargeted: only an illegal option = cannot be put on the stack', d, null);
  const dictA = Dict.extend(Stats.live(st), noFox('canBeAffected', 'c3'));
  eq(
    'affects: dealDamage skips what it may not touch',
    run(st, ['dealDamage', foes, ['value', 1], 'normal'], 0, { dict: dictA }),
    1
  );
  eq('affects: fox untouched, bear hit', [run(st, ['hp', v('c3')]), run(st, ['hp', v('c2')])], [1, 4]);
  eq('affects: only untouchable = did not happen', run(st, ['move', v('c3'), 'gy'], 0, { dict: dictA }), 0);
  eq('affects: still on the board', at(st, 'c3'), 'board');
  eq('affects: a target it may not touch is still legal', run(st, tgt(foes, 2), 0, { dict: dictA }), ['c2', 'c3']);
  const dictP = Dict.extend(Stats.live(st), noFox('canBeAffected', 1));
  eq(
    'affects: players too',
    [run(st, ['gainLife', ['player', 'foe'], ['value', 3]], 0, { dict: dictP }), Damage.life(st, 1)],
    [0, 20]
  );
  const fromWolf = Dict.extend(Stats.live(st), {
    name: 'canBeAffected',
    fn: (c, a, prev) => ([].concat(Engine.value(c, a[1])).includes('c1') ? 0 : prev(c, a)),
  });
  eq(
    'affects: source = self',
    run(st, ['dealDamage', v('c2'), ['value', 1], 'normal'], 0, { dict: fromWolf, self: 'c1' }),
    0
  );

  // ---- what a question says (owner 2026-12-12, bug batch: "pick two" said nothing, modes said "Mode 1"): pick, target, any and
  // mode take an optional last text, never run; without it the engine words the statement, for the chooser (me / foe swapped)
  const asks = [],
    tell = (w, o, n, about) => (asks.push(about || null), o.slice(0, n)),
    last = () => asks[asks.length - 1] || {};
  st = board();
  run(st, ['move', ['pick', 'me', foes, ['value', 1], 'Select a foe to bounce'], 'hand'], 0, { choose: tell });
  eq('text: pick says its written text', [last().kind, last().prompt], ['pick', 'Select a foe to bounce']);
  st = board(); // (the first pick bounced a foe: since 2026-12-13 a summoned card goes back to the hand)
  run(st, ['move', ['pick', 'me', foes, ['value', 1]], 'gy'], 0, { choose: tell });
  eq(
    'text: no text = the statement worded',
    last().prompt,
    EngineText.expr(['move', ['pick', 'me', foes, ['value', 1]], 'gy'], {})
  );
  run(st, ['move', ['pick', 'me', foes, ['value', 1], ''], 'gy'], 0, { choose: tell });
  eq(
    'text: an empty text = none',
    last().prompt,
    EngineText.expr(['move', ['pick', 'me', foes, ['value', 1]], 'gy'], {})
  );
  st = board();
  run(st, ['move', ['pick', 'foe', ['summons', 'foe', 'main'], ['value', 1]], 'gy'], 0, { choose: tell });
  eq(
    "text: the foe chooses = worded for the foe (your / foe's swapped)",
    last().prompt,
    EngineText.expr(['move', ['pick', 'me', ['summons', 'me', 'main'], ['value', 1]], 'gy'], {})
  );
  st = board();
  run(st, ['move', ['pick', 'foe', foes, ['value', 1], 'Pick one of yours'], 'gy'], 0, { choose: tell });
  eq('text: a written text is never swapped', last().prompt, 'Pick one of yours');
  st = board();
  run(st, ['forPicked', 'me', foes, ['value', 1], ['move', ['it'], 'gy'], 'Kill one'], 0, { choose: tell });
  eq('text: any too', [last().kind, last().prompt], ['pick', 'Kill one']);
  st = board();
  eq('text: never run (pick still picks)', run(st, ['pick', 'me', foes, ['value', 1], 'x'], 0), ['c2']);
  run(st, tgt(foes, 1).concat(['Choose a foe to hit']), 0, { choose: tell });
  eq('text: target undeclared', [last().kind, last().prompt], ['target', 'Choose a foe to hit']);
  sp = spell(['dealDamage', ['target', 'me', foes, ['value', 1], 'required', 'Hit one'], ['value', 3], 'normal']);
  Targets.declare(sp, Object.assign(opts(st, 0, 'wolf'), { choose: tell }));
  eq('text: target declared on the stack', [last().kind, last().prompt], ['target', 'Hit one']);
  sp = spell(['dealDamage', tgt(foes, 1), ['value', 3], 'normal']);
  Targets.declare(sp, Object.assign(opts(st, 0, 'wolf'), { choose: tell }));
  eq('text: declared, no text = its statement worded', last().prompt, EngineText.expr(sp.effect[0], {}));
  const two = [
    'choose',
    'me',
    ['mode', ['value', 1], ['gainLife', ['player', 'me'], ['value', 1]], '0+: gain 1 life'],
    ['mode', ['value', 1], ['gainLife', ['player', 'foe'], ['value', 2]]],
    ['mode', ['value', 0], ['gainLife', ['player', 'me'], ['value', 3]], 'never offered'],
  ];
  run(st, two, 0, { choose: tell });
  eq(
    'text: modes: written label, else the mode worded; only the offered ones',
    [last().kind, last().labels],
    ['mode', { mode1: '0+: gain 1 life', mode2: EngineText.expr(['gainLife', ['player', 'foe'], ['value', 2]], {}) }]
  );
  run(st, ['choose', 'foe', two[3], two[2]], 0, { choose: tell });
  eq(
    'text: modes chosen by the foe are worded for the foe',
    last().labels.mode1,
    EngineText.expr(['gainLife', ['player', 'me'], ['value', 2]], {})
  );
  Targets.modes(spell(two), Object.assign(opts(st, 0, 'wolf'), { choose: tell }));
  eq('text: modes settled on the stack say it too', last().labels.mode1, '0+: gain 1 life');
  eq('text: a mode run on its own ignores its text', run(st, ['mode', ['value', 0], ['value', 7], 'x']), 7);
});
