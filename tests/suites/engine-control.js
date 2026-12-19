// engine-control.js - engine, stage 8 (Control and shift): gainControl (a pure `controller` map), shift (the pile moves
// together), closestZone. Owner rulings 2026-12-05: control is a pure map (an older map still reads the old controller), a stolen
// summon stays in its zone, a shift takes the supports along.
Tests.add('engine-control', () => {
  const { eq } = Tests.ctx;
  const card = (id, frame, more) => {
    const c = NodeCatalog.setFrame(NodeCatalog.emptyCard(), frame);
    c.id = id;
    c.name = id;
    return Object.assign(c, more);
  };
  const trig = (frame, when, more) =>
    Object.assign(NodeCatalog.newSpell('trigger', frame), { when, effect: [['value', 1]], may: false }, more);
  const pas = (frame, effect) => Object.assign(NodeCatalog.newSpell('passive', frame), { effect });
  const play = () => Object.assign(NodeCatalog.newSpell('default'), { effect: [['value', 1]] });
  const pool = EngineLoader.load([
    card('wolf', 'summonUnit', { summonPower: 3, summonHp: 2 }),
    // War Drum's shape: foe units get -1 power
    card('drum', 'summonUnit', {
      summonPower: 1,
      summonHp: 3,
      passive: [pas('summonUnit', [['buff', ['summons', 'foe', 'board', 'main'], 'power', ['value', -1]]])],
    }),
    card('dawn', 'summonUnit', {
      summonPower: 1,
      summonHp: 1,
      trigger: [trig('summonUnit', ['onRoleSpell', ['player', 'me'], 'value', 'resolved'])], // its player's Value spell
    }),
    card('hare', 'summonUnit', {
      summonPower: 1,
      summonHp: 1,
      trigger: [
        trig('summonUnit', ['onMove', ['self'], 'board', 'board']),
        trig('summonUnit', ['onEnter', ['self']]),
        trig('summonUnit', ['onLeave', ['self']]),
      ],
    }),
    card('totem', 'summonEnchantment', { summonHp: 2 }),
    card('echo', 'spell', { defaultSpell: play(), trigger: [trig('spell', ['onCast', ['player', 'foe']])] }),
    card('bolt', 'spell', { defaultSpell: play() }),
  ]);
  eq('control fixture: loads', pool.errors, []);
  const fresh = () => Board.newState(pool.cards);
  const first = (w, o, n) => o.slice(0, n);
  const opts = (st, p, id) => ({ state: st, controller: p, card: { cardId: id, owner: p }, choose: first });
  const unit = (st, id, p, zone, role) => Engine.run(['SummonUnit', ['$v', [zone]], role || 'main'], opts(st, p, id));
  const ench = (st, id, p, zone) => Engine.run(['SummonEnchantment', ['$v', [zone]], 'main'], opts(st, p, id));
  const run = (st, tree, p) => Engine.run(tree, { state: st, controller: p || 0, choose: first });
  const v = x => ['$v', x];
  const ctl = (st, id) => run(st, ['controller', v(id)]);
  const power = (st, id) => run(st, ['power', v(id)]);
  const mine = (st, p) => run(st, ['summons', 'me', 'board', 'any'], p);
  const steal = (st, id, p, until) => run(st, ['gainControl', v(id), ['player', 'me'], until || null], p);
  const take = st => Triggers.take(st).map(t => [t.self, t.index, t.controller]);

  // ---- gainControl
  {
    const st = fresh(),
      w = unit(st, 'wolf', 0, 'z0f2');
    eq('control: a summon starts controlled by its owner', ctl(st, w), 0);
    eq('control: gainControl returns 1', steal(st, w, 1), 1);
    eq('control: the new controller', ctl(st, w), 1);
    eq('control: the owner stays', run(st, ['owner', v(w)]), 0);
    eq('control: it stays in its zone (owner 2026-12-05)', st.objs[w].place, {
      at: 'board',
      zone: 'z0f2',
      role: 'main',
    });
    eq('control: summons(me) of the new controller has it', mine(st, 1), [w]);
    eq('control: summons(me) of the owner lost it', mine(st, 0), []);
    eq('control: already controlled by that player = 0', steal(st, w, 1), 0);
    eq(
      'control: it is a `controller` map status',
      st.objs[w].statuses.map(s => [s.kind, s.name, s.until]),
      [['map', 'controller', 'leaves']]
    );
    run(st, ['move', v(w), 'gy']);
    eq('control: leaving the board ends it', ctl(st, w), 0);
    eq('control: the statuses are gone', st.objs[w].statuses, []);
    eq('control: a summon in the GY cannot be taken', steal(st, w, 1), 0);
  }
  {
    const st = fresh(),
      w = unit(st, 'wolf', 0, 'z0f2');
    steal(st, w, 1, 'passingResolved');
    eq('control until end of turn: taken', ctl(st, w), 1);
    Board.expire(st, 'passingResolved');
    eq('control until end of turn: back to the owner', ctl(st, w), 0);
  }
  {
    const st = fresh(),
      w = unit(st, 'wolf', 0, 'z0f2');
    steal(st, w, 1);
    steal(st, w, 0, 'passingResolved');
    eq('control: newest wins', ctl(st, w), 0);
    Board.expire(st, 'passingResolved');
    eq('control: the newer one ends, the older one is back', ctl(st, w), 1);
  }
  // pure map (owner 2026-12-05): the stolen drum's passive is older than the control map, so it still reads the old controller
  {
    const st = fresh(),
      d = unit(st, 'drum', 0, 'z0f2'),
      a = unit(st, 'wolf', 0, 'z0f1'),
      b = unit(st, 'wolf', 1, 'z1f1');
    eq('pure map: before, the foe unit gets -1', [power(st, a), power(st, b)], [3, 2]);
    steal(st, d, 1);
    eq('pure map: after the steal the drum still hits the old foe', [power(st, a), power(st, b)], [3, 2]);
  }
  // triggers and cast read the controller now
  {
    const st = fresh(),
      s = unit(st, 'dawn', 0, 'z0f2');
    steal(st, s, 1);
    Triggers.take(st);
    Triggers.emit(st, { type: 'roleSpell', player: 0, role: 'value', when: 'resolved' });
    eq('control: onRoleSpell(me, value) no longer fires on the owner’s Value spell', take(st), []);
    Triggers.emit(st, { type: 'roleSpell', player: 1, role: 'value', when: 'resolved' });
    eq('control: it fires on the new controller’s Value spell, pending for them', take(st), [[s, 0, 1]]);
  }
  {
    const st = fresh(),
      e = Board.addCard(st, 'echo', 0, 'hand'),
      c = Board.addCard(st, 'bolt', 0, 'hand');
    run(st, ['addMap', v(c), 'controller', ['player', 'foe'], 'never']); // Betrayal's shape: the card is cast under the foe's control
    Board.move({ state: st, controller: 0 }, c, 'stack', 'effect', 'cast'); // the owner casts it
    eq('controller map on a card: kept when cast, the foe controls it', ctl(st, c), 1);
    eq('controller map on a card: onCast(foe) sees the foe as caster', take(st), [[e, 0, 0]]);
  }

  // ---- shift
  {
    const st = fresh(),
      h = unit(st, 'hare', 0, 'z0f2'),
      s1 = unit(st, 'wolf', 0, 'z0f2', 'support'),
      s2 = unit(st, 'wolf', 0, 'z0f2', 'support');
    run(st, ['dealDamage', v(h), ['value', 1], 'normal']);
    Triggers.take(st);
    const evs = st.events.length;
    eq('shift: returns 1', run(st, ['shift', v(h), v(['z0f3'])]), 1);
    eq('shift: the main is in the new zone', [st.zones.z0f3.main, st.objs[h].place.role], [h, 'main']);
    eq('shift: the supports came along, same order (owner 2026-12-05)', st.zones.z0f3.supports, [s2, s1]);
    eq('shift: the old zone is empty', [st.zones.z0f2.main, st.zones.z0f2.supports], [null, []]);
    eq('shift: nothing died', st.gy[0], []);
    // the main first, then the supports bottom first (each goes on top of the new pile, so the order is kept)
    eq(
      'shift: one board -> board move each, as shift',
      st.events.slice(evs).map(e => [e.what, e.from.zone, e.to.zone, e.as]),
      [
        [h, 'z0f2', 'z0f3', 'shift'],
        [s1, 'z0f2', 'z0f3', 'shift'],
        [s2, 'z0f2', 'z0f3', 'shift'],
      ]
    );
    eq('shift: statuses stay (still on the board)', run(st, ['hp', v(h)]), 0);
    eq('shift: onMove(self, board, board) fires; onEnter / onLeave do not', take(st), [[h, 0, 0]]);
  }
  {
    const st = fresh(),
      w = unit(st, 'wolf', 0, 'z0f2');
    unit(st, 'wolf', 0, 'z0f3');
    eq('shift: not adjacent = 0', run(st, ['shift', v(w), v(['z0f4'])]), 0);
    eq('shift: a zone with a main = 0', run(st, ['shift', v(w), v(['z0f3'])]), 0);
    // owner 2026-12-12: adjacent = the four zones up, down, left and right; a mode picks which of them (no mode = all)
    eq('shift horizontal: not to the back row', run(st, ['shift', v(w), v(['z0b2']), 'horizontal']), 0);
    eq('shift horizontal: not to the facing zone', run(st, ['shift', v(w), v(['z1f2']), 'horizontal']), 0);
    eq('shift vertical: not along the row', run(st, ['shift', v(w), v(['z0f1']), 'vertical']), 0);
    Board.addZoneStatus(st, 'z0f1', { kind: 'unusable' });
    eq('shift: an unusable zone = 0', run(st, ['shift', v(w), v(['z0f1'])]), 0);
    eq('shift: to the facing zone of the other side', run(st, ['shift', v(w), v(['z1f2'])]), 1);
    eq('shift: there, still its controller', [st.objs[w].place.zone, ctl(st, w)], ['z1f2', 0]);
  }
  {
    const st = fresh(),
      w = unit(st, 'wolf', 0, 'z0f2'),
      w2 = unit(st, 'wolf', 0, 'z0f0');
    eq(
      'shift vertical: a unit to its own back row (any row, owner 2026-12-12)',
      run(st, ['shift', v(w), v(['z0b2']), 'vertical']),
      1
    );
    eq('shift all (no mode): a unit to the back row too', run(st, ['shift', v(w2), v(['z0b0'])]), 1);
    eq('shift all: and back up', run(st, ['shift', v(w2), v(['z0f0']), 'all']), 1);
    const opts = mode => {
      const s2 = fresh(),
        x = unit(s2, 'wolf', 0, 'z0f2');
      return Board.shiftOptions(Engine.ctx({ state: s2, controller: 0 }), x, [], mode).sort();
    };
    eq('shift horizontal options: left and right, own side', opts('horizontal'), ['z0f1', 'z0f3']);
    eq('shift vertical options: own back and the facing zone', opts('vertical'), ['z0b2', 'z1f2']);
    eq('shift all options: the four', opts('all'), ['z0b2', 'z0f1', 'z0f3', 'z1f2']);
    {
      const s3 = fresh(),
        x = unit(s3, 'wolf', 0, 'z0f2');
      eq('shift: an unknown mode = 0', run(s3, ['shift', v(x), v([]), 'diagonal']), 0);
    }
    // the mode may be left out (cards and replays made before it: all)
    eq(
      'shift: the 2-argument shift (cards and replays made before the mode) is valid; a wrong mode is not',
      [
        NodeCatalog.check(['shift', ['self'], null], 'action', [], []).filter(e => e.level === 'error').length,
        NodeCatalog.check(['shift', ['self'], null, 'up'], 'action', [], []).filter(e => e.level === 'error').length >
          0,
      ],
      [0, true]
    );
  }
  {
    const st = fresh(),
      w = unit(st, 'wolf', 0, 'z0f2'),
      s = unit(st, 'wolf', 0, 'z0f2', 'support'),
      t = ench(st, 'totem', 0, 'z0b0');
    eq('shift: a support cannot shift', run(st, ['shift', v(s), v([])]), 0);
    eq('shift: zone empty = any legal zone (the controller picks)', run(st, ['shift', v(w), v([])]), 1);
    eq('shift: picked among the legal ones', ['z0f1', 'z0f3', 'z1f2', 'z0b2'].includes(st.objs[w].place.zone), true);
    eq('shift: an enchantment moves along the back row', run(st, ['shift', v(t), v(['z0b1'])]), 1);
    eq('shift: a summon in the GY = 0', (run(st, ['move', v(w), 'gy']), run(st, ['shift', v(w), v([])])), 0);
  }

  // ---- closestZone
  {
    const st = fresh(),
      w = unit(st, 'wolf', 0, 'z0f2');
    eq(
      'closestZone: the nearest, ties all in set order',
      run(st, ['closestZone', v('z0f0'), v(['z0f4', 'z0f2', 'z0b1'])]),
      ['z0f2', 'z0b1']
    );
    eq('closestZone: from a summon = from its zone', run(st, ['closestZone', v(w), v(['z0f0', 'z1f2', 'z0b2'])]), [
      'z1f2',
      'z0b2',
    ]);
    eq('closestZone: an empty set = empty', run(st, ['closestZone', v(w), v([])]), []);
    run(st, ['move', v(w), 'gy']);
    eq('closestZone: from a summon off the board = empty', run(st, ['closestZone', v(w), v(['z0f0'])]), []);
  }
});
