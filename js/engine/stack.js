// stack.js - card engine v2, stage 10b (Stack): cast (a card's default spell from hand) and activate (an activate spell of a summon
// or card), stack objects, stack HP (hitStack: -1 or less countered, 0 resolves), resolve, and choices mid-spell (Docs/RULES.md
// "Stack", owner rulings 2026-12-05). Casting costs no action point. Cast: the card goes on the stack, the condition is checked once
// (the spell is already there), targets are declared, costs are paid; any of them failing undoes the whole cast. Choices (owner
// option A): a step that needs an answer it does not have restores the state from before the step and records st.choice; the answer
// reruns the step from there with every answer so far (nodes stay synchronous, the seeded rng is in the state).
const Stack = (function () {
  const R = Dict.register;
  const set = (ctx, x) => {
    const v = ctx.ev(x);
    return Array.isArray(v) ? v : v == null || v === '' ? [] : [v];
  };
  function log(st, ev) {
    ev.seq = ++st.seq;
    st.events.push(ev);
    st.ver++;
    return ev;
  }
  // ---- snapshots: the state as JSON without the pool (the frozen card data is shared and never changes) and without the event log
  // (append-only: an undo only trims it back to its length). Keeping the log out keeps a snapshot's cost flat as the game grows.
  function snap(st) {
    const pool = st.pool,
      events = st.events;
    st.pool = st.events = null;
    try {
      return { json: JSON.stringify(st), n: events.length };
    } finally {
      st.pool = pool;
      st.events = events;
    }
  }
  function restore(st, s) {
    const pool = st.pool,
      events = st.events,
      ver = st.ver;
    for (const k of Object.keys(st)) delete st[k];
    Object.assign(st, JSON.parse(s.json));
    st.pool = pool;
    st.events = events;
    events.length = s.n;
    st.ver = ver + 1; // never reuse a version: cached values of the undone attempt must not come back
  }
  const copy = st => Object.assign(JSON.parse(snap(st).json), { pool: st.pool, events: st.events.slice() });
  // answers in order; one missing = throw the need (who, options, n)
  // about (optional): what the choice is for, e.g. {kind: 'order', triggers} / {kind: 'may', trigger}
  function chooser(answers, fallback) {
    let i = 0;
    return (w, options, n, about) => {
      if (i < answers.length) return answers[i++];
      throw { need: Object.assign({ player: w == null ? fallback : w, options: options.slice(), n }, about ? { about } : {}) };
    };
  }
  // run a step on st; a reason (string) or a need restores st. Returns null, a reason, or {need}
  function attempt(st, fn) {
    const s = snap(st);
    try {
      const r = fn();
      if (r) restore(st, s);
      return r || null;
    } catch (e) {
      if (e && e.need) {
        restore(st, s);
        return e;
      }
      throw e;
    }
  }

  // ---- the spell of a stack object or a source
  const cardOf = (st, o) => st.pool[o.cardId] || null;
  function activates(st, o) {
    if (Board.isSummon(o)) return (o.spells.activate || []).map(sp => ({ sp, ok: sp.on !== 'card', dflt: 'board' }));
    const c = Board.isCard(o) && cardOf(st, o);
    return ((c && c.activate) || []).map(sp => ({ sp, ok: sp.on !== 'summon', dflt: 'hand' }));
  }
  function spellOf(st, o) {
    if (Board.isCard(o)) return cardOf(st, o).defaultSpell;
    if (o.type === 'trigger') return Triggers.spellOf(st, { self: o.source, index: o.index });
    const src = st.objs[o.source];
    return activates(st, src)[o.index].sp;
  }
  // the run context of a stack object: self = the card (a spell) or the source (an ability)
  function runCtx(st, o, choose) {
    const self = Board.isCard(o) ? o : st.objs[o.source],
      ctx = { state: st, controller: o.controller, self: self.id, choose };
    if (Board.isCard(self)) ctx.card = { cardId: self.cardId, owner: self.owner };
    if (o.stackObj && o.stackObj.event) ctx.event = o.stackObj.event; // a trigger reads the event it matched
    return ctx;
  }
  const targetsOf = (sp, decl) => new Map(Targets.nodesOf(sp).map((t, i) => [t, (decl && decl[i]) || []]));
  // fix nodes of a spell (cond, cost, effect, params), in tree order: read once when it is put on the stack (after the targets,
  // before the costs), stored as numbers in stackObj.fixed; ctx.fixed maps each node to its number at resolution (Patch70)
  function fixNodes(sp) {
    const out = [];
    const walk = t => {
      if (!Array.isArray(t)) return;
      if (t[0] === 'fix' && !out.includes(t)) out.push(t);
      t.slice(1).forEach(walk);
    };
    for (const p of sp.params || []) walk(p.value);
    walk(sp.cond);
    for (const k of ['cost', 'effect']) (sp[k] || []).forEach(walk);
    return out;
  }
  const fixedOf = (sp, vals) => new Map(fixNodes(sp).map((t, i) => [t, (vals && vals[i]) || 0]));
  // speedOf(spell): a map can change it (Flash)
  R('speedOf', (ctx, a) => {
    const sp = ctx.ev(a[0]);
    return (sp && sp.speed) || 'Slow';
  });
  const speed = (st, sp) => Dict.need(Stats.live(st), 'speedOf')(Engine.ctx({ state: st }), [['$v', sp]]);
  // timing: Slow = the turn player's open game state in the main phase; Quick / Fast = holding priority
  function timing(st, p, sp) {
    if (speed(st, sp) === 'Slow') return Turn.openFor(st, p) || (st.turn.step !== 'main' ? 'step' : null);
    return st.turn.priority === p ? null : 'priority';
  }

  // ---- stack HP: the printed HP (card: spellHp, ability: its spell's hp) minus stackDamage statuses
  const noHp = o => o.type === 'attack'; // an attack has no HP: never hit, never countered (stage 10d)
  function baseHp(st, o) {
    if (noHp(o)) return 0;
    if (Board.isCard(o)) return cardOf(st, o).spellHp || 0;
    return spellOf(st, o).hp || 0;
  }
  const onStack = o => !!o && o.place.at === 'stack';
  R('stackHp', (ctx, a) =>
    set(ctx, a[0]).reduce((k, id) => {
      const o = Board.obj(ctx.state, id);
      return onStack(o) ? k + baseHp(ctx.state, o) - o.statuses.reduce((d, s) => d + (s.kind === 'stackDamage' ? s.amount : 0), 0) : k;
    }, 0)
  );
  // hitStack(what, n): damage to stack objects (1 if any was hit). Attacks are not hit
  R('hitStack', (ctx, a) => {
    const st = ctx.state,
      n = Math.floor(Engine.num(ctx.ev(a[1])));
    if (n <= 0) return 0;
    let k = 0;
    for (const id of Targets.touch(ctx, set(ctx, a[0]).filter(x => onStack(Board.obj(st, x)) && !noHp(Board.obj(st, x))))) {
      const d = Damage.damageTo(ctx, id, n);
      if (d <= 0) continue;
      Board.addStatus(st, id, { kind: 'stackDamage', amount: d, source: ctx.self || null });
      Triggers.emit(st, { type: 'stackHit', what: id, n: d, source: ctx.self || null });
      k = 1;
    }
    return k;
  });
  const hpNow = (st, id) => Engine.run(['stackHp', ['$v', id]], { state: st });
  // leaving the stack: a card to its owner's GY (cardDest decides), an ability vanishes
  function leave(st, o, as) {
    delete o.stackObj;
    const ctx = Engine.ctx({ state: st, controller: o.controller });
    return Board.isCard(o) ? Board.move(ctx, o.id, 'gy', 'rule', as) : Board.vanish(ctx, o.id);
  }
  // the state-based check: stack objects at HP -1 or less are countered (top first); then deaths and life
  function check(st) {
    for (const id of st.stack.slice()) {
      const o = st.objs[id];
      if (noHp(o) || hpNow(st, id) > -1) continue;
      leave(st, o, 'counter');
      log(st, { type: 'countered', what: id });
    }
    Damage.check(st);
  }

  // ---- cast: a card's default spell from its owner's hand
  function cast(st, p, cmd, choose) {
    const o = Board.obj(st, cmd.card),
      c = o && Board.isCard(o) && cardOf(st, o),
      sp = c && c.defaultSpell;
    if (!sp || o.place.at !== 'hand' || o.owner !== p) return 'card';
    const t = timing(st, p, sp);
    if (t) return t;
    const ctx = { state: st, controller: p, self: o.id, card: { cardId: o.cardId, owner: o.owner }, choose };
    if (!Board.move(ctx, o.id, 'stack', 'rule', 'cast') || o.place.at !== 'stack') return 'card';
    return onto(st, p, o, sp, ctx, 'cast');
  }
  // condition (once, the object already on the stack), targets, costs; then the checks, the event and priority
  function onto(st, p, o, sp, ctx, type) {
    if (sp.cond != null && !Engine.truthy(Engine.run(sp.cond, ctx))) return 'cond';
    const d = Targets.declare(sp, ctx);
    if (!d) return 'target';
    const decl = Targets.nodesOf(sp).map(t => d.targets.get(t) || []);
    ctx.targets = targetsOf(sp, decl);
    const fixed = fixNodes(sp).map(t => Engine.num(Engine.run(t[1], ctx)));
    ctx.fixed = fixedOf(sp, fixed);
    for (const t of sp.cost || []) if (!Engine.truthy(Engine.run(t, ctx))) return 'cost';
    o.stackObj = { decl };
    if (fixed.length) o.stackObj.fixed = fixed;
    if (ctx.event) o.stackObj.event = ctx.event;
    log(st, { type, what: o.id, player: p });
    check(st);
    if (type !== 'trigger') Turn.added(st, p); // a trigger: the player who would get priority keeps it (Turn.flow)
    return null;
  }
  // ---- triggers (stage 10c, owner 2026-12-05): the pending ones go on the stack whenever a player would get priority. The turn
  // player's go on first, then the other player's (they resolve first); a player with two or more orders them (answer = resolve
  // order, first resolves first; missing ones follow in pending order). Each one: may (yes / no by its controller), then like an
  // activate: cond once, targets, costs; a failure drops that trigger only (its own partial costs undone)
  function putTrigger(st, t, choose) {
    const sp = Triggers.spellOf(st, t),
      src = st.objs[t.self],
      about = { self: t.self, index: t.index };
    if (sp.may) {
      const a = choose(t.controller, ['yes', 'no'], 1, { kind: 'may', trigger: about });
      if (!a || a[0] !== 'yes') return log(st, Object.assign({ type: 'triggerFailed', why: 'may' }, about));
    }
    const s = snap(st),
      ctx = { state: st, controller: t.controller, self: t.self, event: t.event, choose };
    if (Board.isCard(src)) ctx.card = { cardId: src.cardId, owner: src.owner };
    const id = Board.addAbility(Engine.ctx({ state: st, controller: t.controller }), t.self, t.index, t.controller, 'trigger'),
      r = onto(st, t.controller, st.objs[id], sp, ctx, 'trigger');
    if (!r) return;
    restore(st, s);
    log(st, Object.assign({ type: 'triggerFailed', why: r }, about));
  }
  function putTriggers(st, choose) {
    const list = Triggers.take(st),
      tp = st.turn.player;
    for (const p of [tp, 1 - tp]) {
      const g = list.filter(t => t.controller === p);
      let order = g;
      if (g.length > 1) {
        const opts = g.map((_, i) => 't' + i),
          ans = choose(p, opts, g.length, { kind: 'order', triggers: g.map(t => ({ self: t.self, index: t.index })) }) || [],
          picked = [...new Set(ans)].filter(x => opts.includes(x));
        order = picked.concat(opts.filter(x => !picked.includes(x))).map(x => g[+x.slice(1)]);
      }
      for (const t of order.slice().reverse()) putTrigger(st, t, choose); // the last to resolve goes on first
    }
    st.turn.passes = 0;
    return null;
  }
  // called by Turn.flow before a player gets priority: true when it waits for a choice
  function triggers(st) {
    if (!st.pending || !st.pending.length || st.choice) return !!st.choice;
    run(st, { kind: 'triggers', p: st.turn.player }, []);
    return !!st.choice;
  }
  // ---- activate: an activate spell of a summon (main, on the board) or a card (in its "in" places), by its controller
  function activate(st, p, cmd, choose) {
    const src = Board.obj(st, cmd.obj);
    if (!src || !(Board.isSummon(src) || Board.isCard(src))) return 'ability';
    const a = activates(st, src)[cmd.i];
    if (!a || !a.ok) return 'ability';
    const w = Triggers.where(src.place);
    if (!w || !(a.sp.in && a.sp.in.length ? a.sp.in : [a.dflt]).includes(w)) return 'place';
    if (Board.ctl(st, src.id) !== p) return 'control';
    const t = timing(st, p, a.sp);
    if (t) return t;
    if (a.sp.oncePerTurn && src.statuses.some(s => s.kind === 'used' && s.index === cmd.i)) return 'once';
    if (a.sp.oncePerTurn) Board.addStatus(st, src.id, { kind: 'used', index: cmd.i, until: 'endOfTurn', keep: true });
    const ctx = { state: st, controller: p, self: src.id, choose };
    if (Board.isCard(src)) ctx.card = { cardId: src.cardId, owner: src.owner };
    const id = Board.addAbility(Engine.ctx({ state: st, controller: p }), src.id, cmd.i, p);
    return onto(st, p, st.objs[id], a.sp, ctx, 'activate');
  }
  // ---- resolve the top object: its spell with the declared targets, then it leaves (unless the spell moved it), then the checks
  function resolveTop(st, choose) {
    const id = st.stack[0],
      o = st.objs[id];
    if (o.type === 'attack') Combat.resolve(st, o); // combat.js
    else {
      const sp = spellOf(st, o),
        ctx = runCtx(st, o, choose);
      ctx.targets = targetsOf(sp, o.stackObj && o.stackObj.decl);
      ctx.fixed = fixedOf(sp, o.stackObj && o.stackObj.fixed);
      Engine.runSpell(sp, ctx);
    }
    if (onStack(o)) leave(st, o, 'resolve');
    else delete o.stackObj;
    log(st, { type: 'resolve', what: id });
    check(st);
    return null;
  }
  // ---- steps that may wait for a choice
  const STEPS = {
    cast: (st, s, choose) => cast(st, s.p, s.cmd, choose),
    activate: (st, s, choose) => activate(st, s.p, s.cmd, choose),
    resolve: (st, s, choose) => resolveTop(st, choose),
    triggers: (st, s, choose) => putTriggers(st, choose),
  };
  // run a step with answers; a need records st.choice (the state is as before the step). Returns null or a reason
  function run(st, s, answers) {
    const r = attempt(st, () => STEPS[s.kind](st, s, chooser(answers, s.p)));
    if (r && r.need) {
      st.choice = Object.assign({}, r.need, { step: s, answers });
      log(st, { type: 'choice', player: r.need.player, n: r.need.n });
      return null;
    }
    return r;
  }
  // would the step work (on a copy)? null (a choice to come counts as fine) or the reason
  const why = (st, s, answers) => run(copy(st), s, answers);
  function resolve(st) {
    const top = st.objs[st.stack[0]];
    run(st, { kind: 'resolve', p: top ? top.controller : st.turn.player }, []);
  }
  // ---- commands
  const stepOf = (t, p, cmd) => ({ kind: t, p, cmd: { t, card: cmd.card, obj: cmd.obj, i: cmd.i } });
  for (const t of ['cast', 'activate'])
    Turn.command(t, {
      why: (st, p, cmd) => why(st, stepOf(t, p, cmd), cmd.answers || []),
      run: (st, p, cmd) => run(st, stepOf(t, p, cmd), cmd.answers || []),
    });
  // an answer that makes a cast / activation fail is accepted: the step is undone (the state stays as before it, owner 2026-12-05,
  // fuzz seed 7: a choice, then a cost that cannot be paid, left every answer refused and the game stuck)
  const undoable = s => s.kind === 'cast' || s.kind === 'activate';
  Turn.command('answer', {
    why(st, p, cmd) {
      const c = st.choice;
      if (!c || c.player !== p) return 'choice';
      const s = copy(st);
      s.choice = null;
      const r = run(s, c.step, c.answers.concat([cmd.ids || []]));
      return r && undoable(c.step) ? null : r;
    },
    run(st, p, cmd) {
      const c = st.choice;
      st.choice = null;
      log(st, { type: 'answer', player: p, ids: cmd.ids || [] });
      const r = run(st, c.step, c.answers.concat([cmd.ids || []]));
      if (r) log(st, { type: 'castFailed', player: c.step.p, kind: c.step.kind, card: c.step.cmd.card || c.step.cmd.obj, why: r });
      if (c.step.kind === 'resolve' && !st.choice) Turn.afterResolve(st);
    },
  });
  return { resolve, check, spellOf, baseHp, triggers };
})();
