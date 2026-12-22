// damage.js - engine, stage 5 (Damage and life): damage statuses, current HP, life, pay life, death and the loss check
// (Docs/RULES.md "HP and damage", "Life", "Victory"). Damage is a status {kind: damage, amount, orig, flags, source} on a main summon
// or a player; life = start + gained - damage - paid. Deaths and losses are checked by Damage.check (state-based), not by the nodes.
const Damage = (function () {
  const R = Dict.register;
  const FLAGS = ['nonLethal', 'temporary', 'combat', 'strikeBack']; // strikeBack: combat damage dealt back by the rule
  const HP_KINDS = ['damage', 'life', 'paid'];
  const set = (ctx, x) => {
    const v = ctx.ev(x);
    return Array.isArray(v) ? v : v == null || v === '' ? [] : [v];
  };
  const isPlayer = x => x === 0 || x === 1;
  const playersOf = (ctx, x) => Targets.touch(ctx, [...new Set(set(ctx, x))].filter(isPlayer));
  const amount = (list, kind) => list.reduce((s, x) => s + (x.kind === kind ? x.amount : 0), 0);
  // the statuses of a player, an object with HP (a main summon) or a zone with a bar (maxHp > 0: zone HP is none until an
  // effect maps it, owner 2026-12-05); null when it cannot take damage. A bar running out does nothing (no rule)
  function holder(ctx, x) {
    const st = ctx.state;
    if (isPlayer(x)) return st.players[x];
    if (Board.isZone(st, x)) return Dict.need(ctx.dict, 'maxHp')(ctx, [['$v', x]]) > 0 ? st.zones[x] : null;
    return Stats.hasStat(st, x, 'hp') ? st.objs[x] : null;
  }
  function add(st, h, s) {
    h.statuses.push(Object.assign({ seq: ++st.seq }, s));
    st.ver++;
  }
  // non-lethal holds while the newest status that changes HP is non-lethal damage (RULES "Non-lethal and temporary damage")
  function held(h) {
    let top = null;
    for (const s of h.statuses)
      if (HP_KINDS.includes(s.kind) || (s.kind === 'map' && s.name === 'hp')) if (!top || s.seq > top.seq) top = s;
    return !!top && top.kind === 'damage' && top.flags.includes('nonLethal');
  }
  // a player's starting life: their avatar's (st.players[p].life, the avatar update) unless the game gives one (cfg.life)
  const startLife = (st, p) =>
    st.players[p].life != null ? st.players[p].life : st.cfg.life != null ? st.cfg.life : 20;
  const life = (st, p) =>
    startLife(st, p) +
    amount(st.players[p].statuses, 'life') -
    amount(st.players[p].statuses, 'damage') -
    amount(st.players[p].statuses, 'paid');
  // a mode: one flag name ('normal' = none) or a list of flags (any mix)
  // temporaryNonLethal = both (Vanguard)
  const flagsOf = m => {
    const list = Array.isArray(m) ? m : m === 'temporaryNonLethal' ? ['temporary', 'nonLethal'] : [m];
    return list.filter(f => FLAGS.includes(f));
  };
  const event = (st, e) => Triggers.emit(st, e);

  // ---- values
  R('hp', (ctx, a) =>
    set(ctx, a[0]).reduce((s, id) => {
      const h = holder(ctx, id);
      return h && !isPlayer(id)
        ? s + Dict.need(ctx.dict, 'maxHp')(ctx, [['$v', id]]) - amount(h.statuses, 'damage')
        : s;
    }, 0)
  );
  R('life', (ctx, a) => {
    const p = playersOf(ctx, a[0])[0];
    return p === undefined ? 0 : life(ctx.state, p);
  });
  // damageTo(what, n, mode) (mode, owner 2026-12-22: 'combat' = an attack's damage or a strike back, else 'spell'): how much of n damage (or stack damage) the object / player takes; a map changes it (Quick Intuition: 0)
  R('damageTo', (ctx, a) => Engine.num(ctx.ev(a[1])));
  const damageTo = (ctx, x, n, mode) =>
    Math.floor(
      Engine.num(
        Dict.need(ctx.dict, 'damageTo')(ctx, [
          ['$v', [x]],
          ['$v', n],
          ['$v', mode || 'spell'],
        ])
      )
    );
  // damageGoesTo(what, n) (owner 2026-12-22, Squeeze, the Full Moon): who takes n damage dealt to it, itself by default; a map gives
  // another object with HP or a player. Asked once for each damage, so two such maps cannot send it back and forth. The attack goes on
  // down the column as if the summon in its way had taken it
  R('damageGoesTo', (ctx, a) => ctx.ev(a[0]));
  function takerOf(ctx, x, n) {
    const y = [].concat(
      Dict.need(ctx.dict, 'damageGoesTo')(ctx, [
        ['$v', [x]],
        ['$v', n],
      ])
    )[0];
    return y != null && y !== x && holder(ctx, y) ? y : x;
  }
  // whenDamageDealt(source, to, n): called right after each damage an object deals (nodes, attacks, strike backs), also when it was 0
  // (owner 2026-12-10); base = nothing. A passive maps it (Avatar of Rabies: Infect)
  R('whenDamageDealt', () => 0);
  const dealt = (ctx, x, n) =>
    ctx.self == null
      ? 0
      : Dict.need(ctx.dict, 'whenDamageDealt')(ctx, [
          ['$v', [ctx.self]],
          ['$v', [x]],
          ['$v', n],
        ]);
  // ---- actions: 1 if anything happened
  R('dealDamage', (ctx, a) => {
    const st = ctx.state,
      n = Math.max(0, Math.floor(Engine.num(ctx.ev(a[1])))),
      flags = flagsOf(ctx.ev(a[2])),
      to = Targets.touch(ctx, set(ctx, a[0]));
    let k = 0;
    // nothing here can take damage (a zone without an HP bar, a spell card): the log says so (owner 2026-12-22, Porcupine)
    if (to.length && !to.some(x => holder(ctx, x))) Targets.nothing(ctx, 'damage', ctx.node);
    for (const was of to) {
      const x = n > 0 && holder(ctx, was) ? takerOf(ctx, was, n) : was,
        h = holder(ctx, x),
        d = h && n > 0 ? Math.max(0, damageTo(ctx, x, n, flags.includes('combat') ? 'combat' : 'spell')) : 0;
      if (!h) continue;
      if (d <= 0) {
        dealt(ctx, x, 0); // 0 damage: nothing is damaged, but it was dealt
        continue;
      }
      const s = { kind: 'damage', amount: d, orig: d, flags, source: ctx.self || null, player: ctx.controller }; // player: who dealt it (damageOn)
      if (flags.includes('temporary')) s.until = 'turnEnd'; // ends with the turn (the avatar update)
      add(st, h, s);
      const ev = event(st, {
        type: 'damage',
        what: x,
        n: d,
        source: ctx.self || null,
        player: ctx.controller,
        flags,
        left: leftOf(ctx, x), // its HP after (the log: "20 → 15 HP", owner 2026-12-15)
        ...(x === was ? null : { insteadOf: was }), // dealt to another object (damageGoesTo)
      });
      dealt(ctx, x, d);
      Triggers.lost(st, ev);
      k++;
    }
    return k ? 1 : 0;
  });
  // removes n damage from each, the newest damage first; a partly removed one keeps its orig
  R('removeDamage', (ctx, a) => {
    const st = ctx.state,
      n = Math.floor(Engine.num(ctx.ev(a[1])));
    if (n <= 0) return 0;
    let k = 0;
    for (const x of Targets.touch(ctx, set(ctx, a[0]))) {
      const h = holder(ctx, x);
      if (!h) continue;
      let left = n;
      for (let i = h.statuses.length - 1; i >= 0 && left > 0; i--) {
        const s = h.statuses[i];
        if (s.kind !== 'damage') continue;
        const cut = Math.min(left, s.amount);
        s.amount -= cut;
        left -= cut;
        if (!s.amount) h.statuses.splice(i, 1);
      }
      if (left < n) {
        st.ver++;
        event(st, { type: 'healed', what: x, n: n - left, source: ctx.self || null });
        k++;
      }
    }
    return k ? 1 : 0;
  });
  // the HP of a player / summon / stack object now (for the log); null when it has none
  function leftOf(ctx, x) {
    try {
      const o = typeof x === 'number' ? null : Board.obj(ctx.state, x),
        node =
          typeof x === 'number'
            ? ['life', ['$v', x]]
            : o && o.place.at === 'stack'
              ? ['stackHp', ['$v', [x]]]
              : ['hp', ['$v', [x]]];
      const v = Engine.run(node, Object.assign({}, ctx, { ev: undefined, dict: undefined }));
      return typeof v === 'number' && isFinite(v) ? v : null;
    } catch (e) {
      return null;
    }
  }
  // gain / pay life: a status on each player named (pay can go below 0: P6, paid life is lost life)
  const lifeAction = kind => (ctx, a) => {
    const st = ctx.state,
      n = Math.floor(Engine.num(ctx.ev(a[1])));
    if (n <= 0) return 0;
    const ps = playersOf(ctx, a[0]);
    for (const p of ps) {
      add(st, st.players[p], { kind, amount: n, source: ctx.self || null });
      event(st, { type: kind, what: p, n, source: ctx.self || null, left: leftOf(ctx, p) });
      if (kind === 'life')
        Dict.need(ctx.dict, 'whenLifeGained')(ctx, [
          ['$v', [p]],
          ['$v', n],
        ]);
    }
    return ps.length ? 1 : 0;
  };
  // whenLifeGained(player, n): called right after a player gains life; base = nothing. A passive maps it (Ajani Resolute: instant,
  // not on the stack, owner 2026-12-12). onGainLife is the trigger that does go on the stack
  R('whenLifeGained', () => 0);
  R('gainLife', lifeAction('life'));
  R('payLife', lifeAction('paid'));

  // diesAtLethal(summon): 1 = it dies at HP -1 or less (the rule); the indestructible passive maps it to 0 (Avacyn: hope). Only this
  // rule: a spell can still move it to the GY
  R('diesAtLethal', () => 1);
  // ---- the state-based check: main summons at HP -1 or less die together (to the GY, Lesser Summons vanish), again until none
  // dies; then a player at life -1 or less, or who had to draw from an empty deck (whenCannotDraw), loses (both = a draw). The
  // result is set once. Returns how many died.
  function check(st) {
    let died = 0;
    for (;;) {
      const dying = Object.values(st.zones)
        .map(z => z.main)
        .filter(
          id =>
            id &&
            Engine.run(['hp', ['$v', id]], { state: st }) <= -1 &&
            !held(st.objs[id]) &&
            Engine.truthy(Engine.run(['diesAtLethal', ['$v', id]], { state: st }))
        );
      if (!dying.length) break;
      died += Board.moveAll({ state: st }, dying, 'gy', 'rule', 'dies'); // together: triggers look at the board before them all
    }
    if (!st.result) {
      const dead = p => life(st, p) <= -1 && !held(st.players[p]),
        lost = [0, 1].filter(p => dead(p) || st.players[p].deckOut);
      if (lost.length)
        Board.decide(st, {
          winner: lost.length === 2 ? null : 1 - lost[0],
          why: lost.every(dead) ? 'life' : 'deck',
        });
    }
    for (const pl of st.players) delete pl.deckOut;
    return died;
  }
  return { damageTo, FLAGS, check, life, startLife };
})();
