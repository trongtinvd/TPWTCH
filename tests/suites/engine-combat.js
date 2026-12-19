// engine-combat.js - engine (Combat): attacks (Docs/RULES.md "Combat", "Attack counters"), in the avatar turn (owner 2026-12-18:
// no combat phase; the Combat spell gives attack counters, the player's attackSpeed times the attacks). Played with the test hero
// (tests/avatar-kit.js: Combat spell = 1 AP, a counter on each summoned unit until end of turn; Slow attacks; no strike back unless
// asked). Owner 2026-12-05: an attack goes down the attacker's column (the foe's front zone, back zone, then the foe); only main
// summons take damage (the summons beneath are suspended: no HP); Q20 trample: a main summon absorbs its remaining HP, takes HP + 1
// and dies, the rest goes on; attacks are stack objects with no HP (the defender gets priority first); strike back dealt at once.
Tests.add('engine-combat', () => {
  const { eq, check } = Tests.ctx;
  const card = (id, frame, more) => {
    const c = NodeCatalog.setFrame(NodeCatalog.emptyCard(), frame);
    c.id = id;
    c.name = id;
    return Object.assign(c, more);
  };
  const me = ['player', 'me'],
    num = x => ['value', x],
    self = ['self'],
    v = x => ['$v', x];
  const trig = (when, effect) =>
    Object.assign(NodeCatalog.newSpell('trigger', 'summonUnit'), { when, effect, may: false });
  const unit = (id, power, hp, trigger) =>
    card(id, 'summonUnit', { summonPower: power, summonHp: hp, trigger: trigger || [] });
  const spell = (id, speed, effect) => {
    const c = card(id, 'spell', { spellHp: 0 });
    Object.assign(c.defaultSpell, { speed, effect });
    return c;
  };
  const cards = [
    spell('filler', 'Slow', [['draw', me, num(1)]]),
    spell('blast', 'Quick', [['hitStack', ['stackObjects', 'any'], num(5)]]),
    spell('cancel', 'Quick', [['cancelAttack', ['stackObjects', 'attack']]]),
    spell('again', 'Quick', [['attack', ['summons', 'me', 'board', 'main']]]),
    unit('u1', 1, 3),
    unit('u3', 3, 3),
    unit('u4', 4, 3),
    unit('u5', 5, 3),
    unit('w0', 0, 2),
    unit('wall', 2, 3),
    unit('crier', 2, 3, [trig(['onAttack', self], [['gainLife', me, num(1)]])]),
    unit('sore', 1, 5, [trig(['onDamaged', self, 'combat'], [['gainLife', me, num(1)]])]),
    card('totem', 'summonEnchantment', { summonHp: 2 }),
  ];
  const pool = EngineLoader.load(Kit.pool(cards));
  eq('combat fixture: loads', pool.errors, []);
  const none = { opp: {}, own: {} };
  const game = (hand0, hand1, cfg) => {
    const st = Board.newState(pool.cards, Kit.cfg(Object.assign({ stops: [none, none] }, cfg)));
    for (const p of [0, 1]) for (let i = 0; i < 12; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    Kit.toMain(st); // the Value spell: 1 point (the Combat spell's)
    for (const p of [0, 1]) for (const id of st.hand[p].slice()) Board.move({ state: st, controller: p }, id, 'gy');
    const ids = [hand0 || [], hand1 || []].map((h, p) => h.map(id => Board.addCard(st, id, p, 'hand')));
    return [st, ids];
  };
  const go = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));
  const pass2 = st => [go(st, st.turn.priority, 'pass'), go(st, st.turn.priority, 'pass')];
  const run = (st, n, p) => Engine.run(n, { state: st, controller: p || 0 });
  const life = (st, p) => run(st, ['life', v(p)]);
  const hp = (st, id) => run(st, ['hp', v(id)]);
  // a summon put by the rules (no stack); a unit can only enter a front zone, so one meant for a back zone enters a free front
  // zone and is placed there (Board.place)
  const put = (st, id, p, zone, role) => {
    const back = st.zones[zone].row === 'back',
      free = Object.values(st.zones).find(z => z.owner === p && z.row === 'front' && !z.main).key,
      s = Board.summon(Engine.ctx({ state: st, controller: p }), id, p, p, back ? free : zone, role || 'main');
    if (back) Board.place(st, s, zone, 'main');
    Turn.flow(st);
    return s;
  };
  const counters = (st, id) => run(st, ['counters', ['$v', [id]], ['string', 'attack']]);
  const attacks = st => run(st, ['stackObjects', 'attack']);
  const dmg = (st, id) => st.objs[id].statuses.filter(s => s.kind === 'damage');
  const at = (st, id) => st.objs[id].place.at;
  const combat = (st, p) => Kit.combat(st, p || 0); // the test hero's Combat spell, resolved

  // ---- attack counters (RULES "Attack counters"): the Combat spell puts one on each summoned unit the player controls
  let [st] = game();
  const a = put(st, 'u3', 0, 'z0f1'),
    b = put(st, 'u1', 0, 'z0b2'),
    s = put(st, 'u1', 0, 'z0f1', 'support'),
    f = put(st, 'u1', 1, 'z1f3');
  eq('attack: no attack counter = illegal', go(st, 0, 'attack', { obj: a }), 'counter');
  eq('combat: the Combat spell (1 point)', [combat(st), Turn.ap(st, 0)], [null, 0]);
  eq(
    'combat: one counter on each main unit the player controls (back row too)',
    [counters(st, a), counters(st, b)],
    [1, 1]
  );
  eq("combat: none on a support or on the foe's summons", [counters(st, s), counters(st, f)], [0, 0]);
  const late = put(st, 'u1', 0, 'z0f4');
  eq(
    'combat: a summon entering after the Combat spell resolved gets none and cannot attack',
    [counters(st, late), go(st, 0, 'attack', { obj: late })],
    [0, 'counter']
  );
  eq('combat: the Combat spell once per turn', go(st, 0, 'activate', { obj: 'player', i: 0 }), 'once');
  eq('attack: a support cannot attack', go(st, 0, 'attack', { obj: s }), 'attacker');
  eq("attack: not the foe's summon", go(st, 0, 'attack', { obj: f }), 'attacker');
  eq('attack: Slow attacks: not by the non-turn player', go(st, 1, 'attack', { obj: f }), 'turn');
  {
    // owner 2026-12-12: an enchantment has no power, so it cannot attack even with a counter (refused, not offered); 0 power can
    const [s2] = game(),
      tot = Board.summon(Engine.ctx({ state: s2, controller: 0 }), 'totem', 0, 0, 'z0b4', 'main'),
      zero = put(s2, 'w0', 0, 'z0f0');
    combat(s2);
    run(s2, ['addCounter', v([tot]), ['string', 'attack'], num(1)]); // the test hero's Combat spell gives units only
    eq(
      'attack: an enchantment (no power) with a counter cannot attack',
      [counters(s2, tot), go(s2, 0, 'attack', { obj: tot })],
      [1, 'cannot']
    );
    check('attack: ... and is not offered', !EngineView.actions(s2, 0).some(c => c.t === 'attack' && c.obj === tot));
    eq('attack: a unit with 0 power can', go(s2, 0, 'attack', { obj: zero }), null);
    eq(
      'attack: one attack event (logged once, owner 2026-12-14)',
      s2.events.filter(e => e.type === 'attack' && e.what === zero).length,
      1
    );
    eq('attack(): an effect cannot make it attack either', run(s2, ['attack', ['$v', [tot]]]), 0);
  }

  // ---- declaring: an attack object, the defender gets priority, the counter is spent
  eq('attack: legal with a counter', go(st, 0, 'attack', { obj: a }), null);
  const k = st.stack[0];
  eq(
    'attack: a stack object of type attack, source = the attacker, controlled by its controller',
    [st.objs[k].type, st.objs[k].source, st.objs[k].controller],
    ['attack', a, 0]
  );
  eq(
    'attack: the counter is spent; the defender gets priority',
    [counters(st, a), st.turn.priority, st.turn.passes],
    [0, 1, 0]
  );
  eq(
    'attack: stackObjects(attack) lists it; spell / ability / trigger do not',
    [attacks(st), run(st, ['stackObjects', 'ability']), run(st, ['stackObjects', 'trigger'])],
    [[k], [], []]
  );
  check(
    'attack: an attack event is logged (what = attacker, attack = the object)',
    st.events.some(e => e.type === 'attack' && e.what === a && e.attack === k)
  );
  eq('attack: normal attacks need an empty stack', go(st, 0, 'attack', { obj: b }), 'priority');
  eq('attack: no HP (stackHp 0)', run(st, ['stackHp', v(k)]), 0);
  pass2(st);
  eq(
    "attack resolves: the foe's front zone in that column is empty, so the foe takes the attacker's power",
    [life(st, 1), st.stack],
    [17, []]
  );
  eq('attack: the object vanishes after resolving', at(st, k), 'none');
  eq('attack: no second attack without a counter', go(st, 0, 'attack', { obj: a }), 'counter');
  eq(
    "combat: back-row attacker; the turn player's own front zone does not absorb",
    [go(st, 0, 'attack', { obj: b }), pass2(st), life(st, 1)],
    [null, [null, null], 16]
  );
  run(st, ['addCounter', v([late]), ['string', 'attack'], num(1), 'passingResolved']);
  eq(
    'combat: the counters last until the turn ends (the Passing spell resolves)',
    [Kit.endTurn(st, 0), counters(st, late)],
    [null, 0]
  );
  Kit.endTurn(st, 1);
  eq(
    'combat: the next Combat spell gives new counters, so a summon can attack again',
    [combat(st), counters(st, a), go(st, 0, 'attack', { obj: a })],
    [null, 1, null]
  );

  // ---- damage down the column (Q20 trample)
  const column = (atk, front, back, cfg) => {
    const [g] = game([], [], cfg);
    const x = put(g, atk, 0, 'z0f2'),
      fr = front && put(g, front, 1, 'z1f2'),
      bk = back && put(g, back, 1, 'z1b2');
    combat(g);
    go(g, 0, 'attack', { obj: x });
    pass2(g);
    return [g, x, fr, bk];
  };
  let [g, x, fr, bk] = column('u3', 'wall');
  eq(
    'trample: 3 power into a 3 HP main: it takes 3, stays at 0, nothing goes on',
    [hp(g, fr), at(g, fr), life(g, 1)],
    [0, 'board', 20]
  );
  [g, x, fr] = column('u4', 'wall');
  eq(
    'trample: 4 power into 3 HP: it takes HP + 1 and dies, 1 goes on to the foe (Q20)',
    [at(g, fr), life(g, 1)],
    ['gy', 19]
  );
  [g, x, fr, bk] = column('u5', 'wall', 'w0');
  eq(
    'trample: 5 power through 3 HP front (dies, 2 on) into 2 HP back (takes 2, lives at 0), the foe untouched',
    [at(g, fr), hp(g, bk), at(g, bk), life(g, 1)],
    ['gy', 0, 'board', 20]
  );
  eq(
    'combat damage: the combat flag, source = the attacker',
    dmg(g, bk).map(d => [d.amount, d.flags, d.source]),
    [[2, ['combat'], x]]
  );
  [g, x, fr] = column('u1', 'sore');
  pass2(g);
  eq('combat damage: onDamaged(self, combat) triggers', [hp(g, fr), life(g, 1)], [4, 21]);
  [g, x, fr] = column('w0', 'wall');
  eq('attack: 0 power deals nothing', [hp(g, fr), life(g, 1)], [3, 20]);

  // ---- the summons beneath are suspended: no HP, no damage (owner 2026-12-05)
  [st] = game();
  const atk = put(st, 'u3', 0, 'z0f0'),
    top = put(st, 'wall', 1, 'z1f0'),
    under = put(st, 'u1', 1, 'z1f0', 'support');
  combat(st);
  go(st, 0, 'attack', { obj: atk });
  eq('beneath: before resolving, the support has no HP', hp(st, under), 0);
  const underDmg = () => st.objs[under].statuses.filter(z => z.kind === 'damage').length;
  pass2(st);
  eq(
    'beneath: only the main takes damage (3, lives at 0); the support none, nothing goes on',
    [hp(st, top), underDmg(), at(st, under), life(st, 1)],
    [0, 0, 'board', 20]
  );

  // ---- zone HP is not hit by attacks (owner 2026-12-05)
  [st] = game();
  const zAtk = put(st, 'u3', 0, 'z0f3');
  run(st, ['addMap', v(['z1f3']), 'hp', ['add', ['prev'], num(4)], 'never']);
  combat(st);
  go(st, 0, 'attack', { obj: zAtk });
  pass2(st);
  eq('zone HP: an empty zone with a bar is passed over; the foe takes it all', [hp(st, 'z1f3'), life(st, 1)], [4, 17]);

  // ---- an attacker standing on the foe's side hits only what lies beyond it
  [st] = game();
  const thief = put(st, 'u3', 1, 'z1f1'),
    beyond = put(st, 'w0', 1, 'z1b1');
  run(st, ['gainControl', v(thief), me, 'leaves'], 0);
  combat(st);
  eq("foe side: a stolen summon in the foe's zone gets a counter", counters(st, thief), 1);
  go(st, 0, 'attack', { obj: thief });
  pass2(st);
  eq(
    "foe side: it hits the foe's back zone beyond it (2 HP: takes 3, dies, 1 goes on), never backward",
    [at(st, beyond), life(st, 1)],
    ['gy', 19]
  );

  // ---- stack HP: an attack is never hit or countered
  let ids;
  [st, ids] = game([], ['blast']);
  const tough = put(st, 'u3', 0, 'z0f2');
  combat(st);
  go(st, 0, 'attack', { obj: tough });
  const k2 = st.stack[0];
  eq('hitStack: an attack is not hit (Blast cast in response)', go(st, 1, 'cast', { card: ids[1][0] }), null);
  pass2(st);
  check('hitStack: no stackDamage status on the attack', !st.objs[k2].statuses.some(z => z.kind === 'stackDamage'));
  eq(
    'hitStack: the attack is still there and not countered',
    [st.stack, st.events.some(e => e.type === 'countered' && e.what === k2)],
    [[k2], false]
  );
  pass2(st);
  eq('hitStack: it resolves normally', life(st, 1), 17);

  // ---- the attacker left the board: power 0, the bonus still lands down the column it stood in
  [st] = game();
  const leaver = put(st, 'u3', 0, 'z0f4'),
    hit = put(st, 'wall', 1, 'z1f4');
  combat(st);
  go(st, 0, 'attack', { obj: leaver });
  const k3 = st.stack[0];
  Board.addStatus(st, k3, { kind: 'bonus', amount: 2 });
  Board.move(Engine.ctx({ state: st, controller: 0 }), leaver, 'gy');
  pass2(st);
  eq('left: only the bonus (2) lands, in the column it stood in', [hp(st, hit), life(st, 1)], [1, 20]);
  [st] = game();
  const bon = put(st, 'u1', 0, 'z0f4');
  combat(st);
  go(st, 0, 'attack', { obj: bon });
  Board.addStatus(st, st.stack[0], { kind: 'bonus', amount: 2 });
  pass2(st);
  eq('bonus: power + the sum of the bonus statuses', life(st, 1), 17);

  // ---- onAttack: the trigger goes above the attack and resolves first
  [st] = game();
  const crier = put(st, 'crier', 0, 'z0f0');
  combat(st);
  go(st, 0, 'attack', { obj: crier });
  eq(
    'onAttack: its trigger is on top of the attack',
    [st.stack.length, st.objs[st.stack[0]].type, st.objs[st.stack[1]].type],
    [2, 'trigger', 'attack']
  );
  pass2(st);
  eq('onAttack: the trigger resolves first', [life(st, 0), life(st, 1), st.stack.length], [21, 20, 1]);
  pass2(st);
  eq('onAttack: then the attack', life(st, 1), 18);

  // ---- cancelAttack: removes the attack (no damage); its triggers stay
  [st, ids] = game([], ['cancel']);
  const c1 = put(st, 'crier', 0, 'z0f0');
  combat(st);
  go(st, 0, 'attack', { obj: c1 });
  const k4 = st.stack[1];
  eq('cancelAttack: cast in response', go(st, 1, 'cast', { card: ids[1][0] }), null);
  pass2(st);
  eq(
    'cancelAttack: the attack is gone, the trigger stays',
    [st.stack.length, at(st, k4), st.objs[st.stack[0]].type],
    [1, 'none', 'trigger']
  );
  check(
    'cancelAttack: logged',
    st.events.some(e => e.type === 'attackCancelled' && e.what === k4)
  );
  pass2(st);
  eq('cancelAttack: no damage to the foe; the trigger still resolved', [life(st, 1), life(st, 0)], [20, 21]);

  // ---- attack(attacker): an extra attack made by an effect, no counter needed
  [st, ids] = game(['again']);
  const ex = put(st, 'u3', 0, 'z0f1');
  combat(st);
  go(st, 0, 'attack', { obj: ex });
  pass2(st);
  eq('extra attack: no counter left', counters(st, ex), 0);
  eq('extra attack: Again (Quick) cast', go(st, 0, 'cast', { card: ids[0][0] }), null);
  pass2(st);
  eq(
    'extra attack: an attack object is on the stack, no counter spent',
    [attacks(st).length, st.objs[attacks(st)[0]].source],
    [1, ex]
  );
  pass2(st);
  eq('extra attack: resolves', life(st, 1), 14);
  eq('extra attack: a summon not on the board makes none', run(st, ['attack', v('nope')]), 0);

  // ---- canAttack: a dictionary check (a map can forbid it)
  [st] = game();
  const tame = put(st, 'u3', 0, 'z0f1');
  combat(st);
  run(st, ['addMap', v(tame), 'canAttack', num(0), 'passingResolved']);
  eq('canAttack: a map to 0 forbids the attack', go(st, 0, 'attack', { obj: tame }), 'cannot');

  // ---- strike back (on by default in a game, owner 2026-12-18; the kit turns it off with the debug option noStrikeBack): the
  // hit main unit deals its power back at once
  [g, x, fr] = column('u1', 'wall');
  eq('strike back: debug noStrikeBack: none', hp(g, x), 3);
  const sb = { noStrikeBack: false };
  [g, x, fr] = column('u1', 'wall', null, sb);
  eq(
    'strike back: the defender deals its power (2) to the attacker at once, combat flag, source = the defender',
    [hp(g, x), dmg(g, x).map(d => [d.flags, d.source])],
    [1, [[['combat', 'strikeBack'], fr]]]
  );
  [g, x, fr] = column('u4', 'wall', null, sb);
  eq('strike back: power read before it dies (it dies and still strikes back)', [at(g, fr), hp(g, x)], ['gy', 1]);
  [g, x] = column('u3', null, null, sb);
  eq('strike back: an attack reaching the player is not struck back', [hp(g, x), life(g, 1)], [3, 17]);
  [g, x, fr, bk] = column('u5', 'w0', 'wall', sb);
  eq('strike back: every main summon it damages strikes back (0 + 2)', hp(g, x), 1);
});
