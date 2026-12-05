// engine-damage.js - card engine v2, stage 5 (Damage and life): damage statuses, current HP, death, life, pay life, the loss check
// (Docs/RULES.md "HP and damage", "Life", "Victory"; js/engine/damage.js).
Tests.add('engine-damage', () => {
  const { eq } = Tests.ctx;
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
    card('oak', 'summonEnchantment', { summonHp: 1, passive: [passive(['buff', mine, 'hp', ['value', 2]])] }),
    card('crown', 'summonEnchantment', { summonHp: 1, passive: [passive(['setBase', mine, 'hp', ['value', 5]])] }),
  ]);
  eq('damage fixture: loads', pool.errors, []);
  const fresh = cfg => Board.newState(pool.cards, cfg);
  const opts = (st, p, id) => ({
    state: st,
    controller: p,
    card: { cardId: id, owner: p },
    choose: (w, o, n) => o.slice(0, n),
  });
  const unit = (st, id, p, zone, role) =>
    Engine.run(['SummonUnit', zone ? ['$v', [zone]] : null, role || 'main'], opts(st, p || 0, id));
  const ench = (st, id, p) => Engine.run(['SummonEnchantment', null, 'main'], opts(st, p || 0, id));
  const run = (st, tree, p, extra) => Engine.run(tree, Object.assign({ state: st, controller: p || 0 }, extra));
  const v = x => ['$v', x];
  const hp = (st, id) => run(st, ['hp', v(id)]);
  const dmg = (st, id, n, mode) => run(st, ['dealDamage', v(id), ['value', n], mode || 'normal']);
  const life = (st, p) => run(st, ['life', v(p)]);
  const at = (st, id) => Board.placeName(st.objs[id].place);

  // ---- damage and current HP
  let st = fresh();
  const w = unit(st, 'wolf');
  eq('dealDamage: 1 if it dealt damage', dmg(st, w, 1), 1);
  eq('hp: current HP = HP - damage', hp(st, w), 1);
  eq(
    'dealDamage: one damage event (what, n, source, flags)',
    st.events.filter(e => e.type === 'damage').map(e => [e.what, e.n, e.flags]),
    [[w, 1, []]]
  );
  dmg(st, w, 1);
  eq(
    'death: HP 0 lives (Damage.check moves nothing)',
    [hp(st, w), Damage.check(st), at(st, w)],
    [0, 0, st.objs[w].place.zone + ' main']
  );
  dmg(st, w, 1);
  eq('death: HP -1 dies at the check (damage > HP)', [hp(st, w), at(st, w)], [-1, st.objs[w].place.zone + ' main']);
  eq('death: Damage.check returns how many died', Damage.check(st), 1);
  const died = st.events[st.events.length - 1];
  eq('death: to the GY, by rule, as dies', [at(st, w), died.by, died.as], ['gy', 'rule', 'dies']);
  eq('death: leaving the board ended the damage statuses', st.objs[w].statuses, []);
  eq('dealDamage: 0 or less does nothing', [dmg(st, unit(st, 'wolf'), 0), dmg(st, unit(st, 'wolf'), -2)], [0, 0]);

  // things without HP take no damage: cards, supports (Q58), a summon in the GY
  st = fresh();
  const m = unit(st, 'wolf'),
    sup = unit(st, 'wolf');
  const s2 = unit(st, 'wolf', 0, st.objs[m].place.zone, 'support');
  const c = Board.addCard(st, 'wolf', 0, 'hand');
  eq('dealDamage: a support and a card take none', [dmg(st, s2, 3), dmg(st, c, 3)], [0, 0]);
  eq(
    'dealDamage: a set damages each object with HP',
    [run(st, ['dealDamage', v([m, sup, s2]), ['value', 1], 'normal']), hp(st, m), hp(st, sup)],
    [1, 1, 1]
  );

  // ---- HP changes after damage: damage stays on top of the maps
  st = fresh();
  const a = unit(st, 'wolf');
  dmg(st, a, 2);
  ench(st, 'oak');
  eq('hp: +2 HP after 2 damage: 2 + 2 - 2', hp(st, a), 2);
  ench(st, 'crown');
  eq('hp: setBase 5 keeps the damage: 5 - 2', hp(st, a), 3);
  eq('Engine.call hp is current HP', Engine.call({ state: st }, 'hp', [a]), 3);

  // simultaneous deaths, then the next pass: the oak dies, so a wolf it kept alive dies too
  st = fresh();
  const o = ench(st, 'oak'),
    b = unit(st, 'wolf');
  dmg(st, b, 3);
  dmg(st, o, 4); // the oak buffs itself too: 1 + 2 - 4
  eq('check: before, the wolf lives on the oak (2 + 2 - 3)', hp(st, b), 1);
  eq('check: the oak dies, then the wolf (2 deaths)', [Damage.check(st), at(st, o), at(st, b)], [2, 'gy', 'gy']);

  // ---- non-lethal and temporary damage
  st = fresh();
  const n = unit(st, 'wolf');
  dmg(st, n, 5, 'nonLethal');
  eq('nonLethal: -3 HP does not kill', [hp(st, n), Damage.check(st)], [-3, 0]);
  dmg(st, n, 1);
  eq('nonLethal: a newer normal damage takes over and kills', Damage.check(st), 1);
  st = fresh();
  const n2 = unit(st, 'wolf');
  dmg(st, n2, 1);
  dmg(st, n2, 5, 'nonLethal');
  eq('nonLethal: the newest HP status decides (older normal damage)', Damage.check(st), 0);
  st = fresh();
  const t = unit(st, 'wolf');
  dmg(st, t, 1, 'temporary');
  eq('temporary: damage until end of turn', [hp(st, t), Board.expire(st, 'endOfTurn'), hp(st, t)], [1, 1, 2]);
  st = fresh();
  const f = unit(st, 'wolf');
  eq(
    'flags: a mix as a list',
    [
      run(st, ['dealDamage', v(f), ['value', 9], v(['temporary', 'nonLethal'])]),
      Damage.check(st),
      Board.expire(st, 'endOfTurn'),
      hp(st, f),
    ],
    [1, 0, 1, 2]
  );
  dmg(st, f, 1, 'combat');
  eq('flags: combat is recorded on the event', st.events[st.events.length - 1].flags, ['combat']);

  // ---- removeDamage: the newest damage first, a partly removed one keeps its orig
  st = fresh();
  const r = unit(st, 'wolf');
  dmg(st, r, 1);
  dmg(st, r, 2);
  eq('removeDamage: 2 of 3', [run(st, ['removeDamage', v(r), ['value', 2]]), hp(st, r)], [1, 1]);
  eq(
    'removeDamage: the newest went first',
    st.objs[r].statuses.map(s => s.amount),
    [1]
  );
  dmg(st, r, 3);
  run(st, ['removeDamage', v(r), ['value', 1]]);
  eq(
    'removeDamage: partly removed keeps orig',
    st.objs[r].statuses.map(s => [s.amount, s.orig]),
    [
      [1, 1],
      [2, 3],
    ]
  );
  eq('removeDamage: no damage = 0', run(st, ['removeDamage', v(unit(st, 'wolf')), ['value', 1]]), 0);

  // ---- life
  st = fresh();
  eq('life: 20 each by default', [life(st, 0), life(st, 1)], [20, 20]);
  eq('life: the start can be set', life(fresh({ life: 7 }), 1), 7);
  run(st, ['dealDamage', ['player', 'foe'], ['value', 3], 'normal']);
  eq('dealDamage: a player loses life', life(st, 1), 17);
  eq(
    'dealDamage: fallback(#target, player(me)) hits me without a target',
    [run(st, ['dealDamage', ['fallback', ['param', 'target'], ['player', 'me']], ['value', 2], 'normal']), life(st, 0)],
    [1, 18]
  );
  eq('gainLife: no cap (18 + 5)', [run(st, ['gainLife', ['player', 'me'], ['value', 5]]), life(st, 0)], [1, 23]);
  eq('gainLife: 0 does nothing', run(st, ['gainLife', ['player', 'me'], ['value', 0]]), 0);
  eq('payLife: below 0 is allowed', [run(st, ['payLife', ['player', 'me'], ['value', 23]]), life(st, 0)], [1, 0]);
  eq('life 0 is still alive: no result', [Damage.check(st), st.result], [0, null]);
  eq(
    'life: fold of the player statuses, in order',
    st.players[0].statuses.map(s => [s.kind, s.amount]),
    [
      ['damage', 2],
      ['life', 5],
      ['paid', 23],
    ]
  );
  run(st, ['payLife', ['player', 'me'], ['value', 1]]);
  Damage.check(st);
  eq('life -1 loses: the other player wins by life', st.result, { winner: 1, why: 'life' });
  run(st, ['dealDamage', ['player', 'foe'], ['value', 99], 'normal']);
  Damage.check(st);
  eq('result: recorded once, never changes', st.result, { winner: 1, why: 'life' });
  st = fresh({ life: 1 });
  run(st, ['dealDamage', v([0, 1]), ['value', 2], 'normal']);
  Damage.check(st);
  eq('both players at -1 or less at once: a draw', st.result, { winner: null, why: 'life' });
  st = fresh({ life: 1 });
  run(st, ['dealDamage', ['player', 'me'], ['value', 5], 'nonLethal']);
  eq('nonLethal on a player: holds at -4', [life(st, 0), Damage.check(st), st.result], [-4, 0, null]);
  st = fresh();
  run(st, ['dealDamage', ['player', 'me'], ['value', 4], 'temporary']);
  eq(
    'temporary on a player: ends at end of turn',
    [life(st, 0), Board.expire(st, 'endOfTurn'), life(st, 0)],
    [16, 1, 20]
  );
  run(st, ['dealDamage', ['player', 'me'], ['value', 4], 'normal']);
  eq(
    'removeDamage: a player gets the life back',
    [run(st, ['removeDamage', ['player', 'me'], ['value', 3]]), life(st, 0)],
    [1, 19]
  );
  eq(
    'gainLife: an inline map can deny it (Spirit of the Sand)',
    [run(st, ['map', 'gainLife', 'note', ['gainLife', ['player', 'me'], ['value', 5]]]), life(st, 0)],
    [1, 19]
  );
});
