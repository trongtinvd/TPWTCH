// combat.js - engine, stage 10d (Combat): attack counters, the attack command, attack stack objects and combat damage
// (Docs/RULES.md "Combat", "Attack counters"; owner 2026-12-05). An attack is a stack object with no HP (hitStack does not hit
// it, it is never countered); the defender gets priority first. It resolves down the attacker's column: the foe's front zone,
// back zone (an attacker on the foe's side hits only what lies beyond it), then the foe. Only main summons take damage (the
// summons beneath are suspended), zone HP is never hit. Q20 trample: a main summon with more coming than its HP takes HP + 1 and
// the rest minus its HP goes on. Strike back (cfg.strikeBack): every main summon hit deals its power back at once, no stack.
const Combat = (function () {
  const R = Dict.register;
  const set = (ctx, x) => {
    const v = ctx.ev(x);
    return Array.isArray(v) ? v : v == null || v === '' ? [] : [v];
  };
  function log(st, ev) {
    ev.seq = ++st.seq;
    st.events.push(Board.stamp(st, ev));
    st.ver++;
    return ev;
  }
  const run = (st, node, more) => Engine.run(node, Object.assign({ state: st }, more));
  const isMain = o => Board.isSummon(o) && Board.onBoard(o) && o.place.role === 'main';
  const power = (st, id) => run(st, ['power', ['$v', id]]);
  const hp = (st, id) => run(st, ['hp', ['$v', id]]);
  // a summon with no power (an enchantment) never attacks (owner 2026-12-12: it still gets its counter); power 0 can
  const can = (st, id) =>
    Stats.hasStat(st, id, 'power') &&
    Engine.truthy(Dict.need(Stats.live(st), 'canAttack')(Engine.ctx({ state: st }), [['$v', id]]));
  R('canAttack', () => 1); // a dictionary check: a map can forbid it (cantAttack)
  R('attackIsDirect', () => 0); // the attacksDirectly passive maps it to 1 (owner 2026-12-12, Draconic Visitor)

  // ---- attack counters: ordinary counters named "attack" (owner 2026-12-06: the game casts a spell that adds them, Vanguard
  // spends one with removeCounter): one per main summon the turn player controls when a combat starts; the game removes them
  // all when the combat ends
  const COUNTER = ['string', 'attack'];
  const attackCounters = (st, id) => run(st, ['counters', ['$v', [id]], COUNTER]);
  function start(st, p) {
    const mains = Object.values(st.zones)
      .filter(z => z.main && Board.ctl(st, z.main) === p)
      .map(z => z.main);
    if (mains.length) run(st, ['addCounter', ['$v', mains], COUNTER, ['value', 1]], { controller: p });
  }
  function end(st) {
    for (const o of Object.values(st.objs)) {
      const k = attackCounters(st, o.id);
      if (k) run(st, ['removeCounter', ['$v', [o.id]], COUNTER, ['value', k]], { controller: Board.ctl(st, o.id) });
    }
  }
  // ---- declare: an attack object on the stack (top), the attack event. The command gives the defender priority
  function declare(st, id) {
    const p = Board.ctl(st, id),
      src = st.objs[id],
      k = Board.addAbility(Engine.ctx({ state: st, controller: p }), id, null, p, 'attack');
    st.objs[k].stackObj = { zone: src.place.zone };
    // one event: emit logs it and matches the triggers (it was logged twice, "X attacks" twice, owner 2026-12-14)
    st.ver++;
    Triggers.emit(st, { type: 'attack', what: id, attack: k, player: p });
    return k;
  }
  // attack(attacker): extra attacks made by an effect, no counter needed (1 if any was declared); cantAttack stops these too
  R('attack', (ctx, a) => {
    const st = ctx.state,
      ids = set(ctx, a[0]).filter(x => isMain(Board.obj(st, x)) && can(st, x));
    for (const id of ids) declare(st, id);
    return ids.length ? 1 : 0;
  });
  // cancelAttack(what): removes attacks from the stack (no damage); their triggers stay
  R('cancelAttack', (ctx, a) => {
    const st = ctx.state;
    let k = 0;
    for (const id of set(ctx, a[0])) {
      const o = Board.obj(st, id);
      if (!o || o.type !== 'attack' || o.place.at !== 'stack') continue;
      delete o.stackObj;
      Board.vanish(Engine.ctx({ state: st, controller: o.controller }), id);
      log(st, { type: 'attackCancelled', what: id });
      k = 1;
    }
    return k;
  });

  // ---- resolve: power (0 if the attacker left the board) + bonus statuses, down the column it stands (or stood) in
  function resolve(st, o) {
    const src = st.objs[o.source],
      here = isMain(src);
    if (here) o.stackObj.zone = src.place.zone;
    const z = st.zones[o.stackObj.zone],
      foe = 1 - o.controller,
      direct = here && Engine.truthy(Engine.run(['attackIsDirect', ['$v', src.id]], { state: st })), // Draconic Visitor
      path = direct ? [] : z.owner === foe ? (z.row === 'front' ? ['back'] : []) : ['front', 'back'];
    // an attack of 0 still hits the first thing in its way for 0 (dealtDamage, owner 2026-12-10); the attacker gone and no bonus: nothing
    let hit = false;
    let left = (here ? power(st, src.id) : 0) + o.statuses.reduce((s, x) => s + (x.kind === 'bonus' ? x.amount : 0), 0);
    left = Math.max(0, left);
    if (!here && !left) return;
    for (const row of path) {
      if (hit && !left) return;
      const m = st.zones[Board.zoneKey(foe, row, z.column)].main;
      if (!m || !Stats.hasStat(st, m, 'hp')) continue;
      const h = Math.max(hp(st, m), 0),
        deal = left > h ? h + 1 : left,
        // strike back: on by default in the avatar turn (debug noStrikeBack turns it off) unless canStrikeBack says no (Prisoner);
        // the old turn: the game option strikeBack
        strikes = Turn.avatarTurn(st)
          ? !st.cfg.noStrikeBack &&
            Engine.truthy(Engine.call({ state: st, controller: o.controller }, 'canStrikeBack', [m, o.source]))
          : st.cfg.strikeBack,
        unit = strikes && st.objs[m].printed.kind === 'unit',
        back = unit ? power(st, m) : 0; // read before it may die
      hit = true;
      run(st, ['dealDamage', ['$v', m], ['value', deal], 'combat'], { controller: o.controller, self: o.source });
      if (deal > 0 && unit && isMain(st.objs[o.source]))
        run(st, ['dealDamage', ['$v', o.source], ['value', back], ['$v', ['combat', 'strikeBack']]], {
          controller: Board.ctl(st, m),
          self: m,
        });
      left = left > h ? left - h : 0;
    }
    if (left > 0 || !hit)
      run(st, ['dealDamage', ['$v', foe], ['value', left], 'combat'], { controller: o.controller, self: o.source });
  }

  // ---- the attack command: turn player, combat step, open game state (empty stack), a main summon they control with a counter
  // the avatar update (owner 2026-12-18): no combat step; the player's attackSpeed (their Combat rules) says when: slow = their own
  // main phase, empty stack, no window; fast = whenever they hold priority; none = never
  const speedOf = (st, p) => Engine.call({ state: st, controller: p }, 'attackSpeed', [p]);
  function timing(st, p) {
    if (!Turn.avatarTurn(st)) {
      const w = Turn.openFor(st, p);
      return w || (st.turn.step !== 'combat' ? 'step' : null);
    }
    const sp = speedOf(st, p);
    if (sp === 'fast') return st.turn.priority === p ? null : 'priority';
    if (sp !== 'slow') return 'cannot';
    return Turn.openFor(st, p) || (st.turn.step !== 'main' ? 'step' : null);
  }
  function why(st, p, cmd) {
    const w = timing(st, p);
    if (w) return w;
    const o = Board.obj(st, cmd.obj);
    if (!isMain(o) || Board.ctl(st, o.id) !== p) return 'attacker';
    if (!can(st, o.id)) return 'cannot';
    return attackCounters(st, o.id) > 0 ? null : 'counter';
  }
  Turn.command('attack', {
    fields: { obj: 'string' },
    why,
    run(st, p, cmd) {
      const o = st.objs[cmd.obj];
      run(st, ['removeCounter', ['$v', [o.id]], COUNTER, ['value', 1]], { controller: p });
      declare(st, o.id);
      Turn.added(st, p);
    },
  });
  return { start, end, resolve, declare };
})();
