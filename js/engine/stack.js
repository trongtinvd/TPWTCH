// stack.js - engine, stage 10b (Stack): cast (a card's default spell from hand) and activate (an activate spell of a summon
// or card), stack objects, stack HP (damageStack: -1 or less countered when it would resolve, 0 resolves), resolve, and choices mid-spell (Docs/RULES.md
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
    st.events.push(Board.stamp(st, ev));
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
  // answers in order; one missing = throw the need (who, options, n = the most, min = the fewest)
  // about (optional): what the choice is for, e.g. {kind: 'order', triggers} / {kind: 'may', trigger}
  function chooser(answers, fallback) {
    let i = 0;
    return (w, options, n, about, min) => {
      if (i < answers.length) return answers[i++];
      throw {
        need: Object.assign(
          { player: w == null ? fallback : w, options: options.slice(), n, min: min == null ? n : min },
          about ? { about } : {}
        ),
      };
    };
  }
  // ---- the game in the middle of a resolution, while its question waits (L4, owner 2026-12-17): a state to show, never to play on.
  // null when no such question is open. Kept outside the state (a WeakMap), so it changes no replay
  const PREVIEW = new WeakMap();
  // any: at a cast's or activation's question too (only to name what it put on the stack: the board shows it without)
  function preview(st, any) {
    const p = PREVIEW.get(st);
    if (!p || !st.choice || p.choice !== st.choice || (!any && st.choice.step.kind !== 'resolve')) return null;
    if (!p.state) {
      p.state = JSON.parse(p.json);
      p.state.pool = st.pool;
      p.state.events = st.events.concat(p.events);
    }
    p.state.choice = st.choice;
    return p.state;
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
        // the game as it was when the question came (owner 2026-12-17, L4: the board showed the state from before the resolution):
        // kept outside the state for the seat views (Stack.preview); the step still runs again from the start with the answers
        e.preview = { json: snap(st).json, events: st.events.slice(s.n) };
        // the cards this step revealed to the chooser go with the question: the state goes back to before the step
        const rng = st.rng,
          drew = st.events.slice(s.n).some(x => x.type === 'move' && x.from && x.from.at === 'deck');
        const known = () =>
            Object.values(st.objs)
              .filter(o => o.statuses.some(x => x.kind === 'revealed' && x.to.includes(e.need.player)))
              .map(o => o.id),
          seen = known();
        restore(st, s);
        const before = known(),
          shown = seen.filter(id => !before.includes(id));
        if (shown.length) e.need.shown = shown;
        // the question tells its chooser something they could not know: a cast cannot be taken back after it (cancel)
        const secret = id =>
          !!st.objs[id] && Board.isCard(st.objs[id]) && !EngineView.visible(st.objs[id], e.need.player);
        e.need.told = rng !== st.rng || drew || shown.concat(e.need.options).some(secret);
        return e;
      }
      throw e;
    }
  }

  // ---- the spell of a stack object or a source
  const cardOf = (st, o) => st.pool[o.cardId] || null;
  function activates(st, o) {
    if (!Board.isSummon(o) && !Board.isCard(o)) return [];
    // one object (the summon rule, owner 2026-12-13): every spell is the card's; its "in" says where it works
    const dflt = Board.isSummon(o) ? 'board' : 'hand';
    const list = Stats.spellsOf(st, o, 'activate');
    if (!list.length) return [];
    const ok = Stats.usable(st, o); // canUseSpells (Gravekeeper's Trap)
    return list.map(({ ref, sp }) => ({ ref, sp, ok, dflt }));
  }
  function spellOf(st, o) {
    if (Board.isCard(o)) return cardOf(st, o).defaultSpell;
    return Stats.spellAt(st, o.spell); // an ability or trigger keeps its spell, whatever its source has now
  }
  // the run context of a stack object: self = the card (a spell) or the source (an ability)
  function runCtx(st, o, choose) {
    const self = Board.isCard(o) ? o : st.objs[o.source],
      ctx = { state: st, controller: o.controller, self: self ? self.id : o.source, choose }; // no object: a player's spell
    // what it resolves with nothing to work with is logged (Targets: foundNothing, owner 2026-12-16)
    Object.assign(ctx, { resolving: o.id, nothing: new Set() });
    if (Board.isCard(self)) ctx.card = { cardId: self.cardId, owner: self.owner };
    if (o.copy) Object.assign(ctx, { self: o.id, card: { cardId: o.copy, owner: o.owner } }); // a copy is not the card it copies
    if (o.stackObj && o.stackObj.cast) ctx.cast = o.stackObj.cast; // its summons remember it (materialsOf)
    if (o.stackObj && o.stackObj.matJob != null) ctx.castJob = o.stackObj.matJob; // materials paid in its own cost
    if (o.stackObj && o.stackObj.event) ctx.event = o.stackObj.event; // a trigger reads the event it matched
    if (o.stackObj && o.stackObj.events) ctx.events = o.stackObj.events; // a "one or more" trigger: all of them
    return ctx;
  }
  const targetsOf = (sp, decl, modes) =>
    new Map(Targets.nodesOf(sp, modes).map((t, i) => [t, (decl && decl[i]) || []]));
  // fix nodes of a spell (cond, cost, effect, params), in tree order: read once when it is put on the stack (after the targets,
  // before the costs), stored as numbers in stackObj.fixed; ctx.fixed maps each node to its number at resolution (Patch70)
  function fixNodes(sp) {
    const out = [];
    const walk = t => {
      if (!Array.isArray(t)) return;
      if (t[0] === 'readWhenPut' && !out.includes(t)) out.push(t);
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
  // an attack has no HP: never hit, never countered (stage 10d); nor has a role spell (Value / Combat / Passing, owner 2026-12-18)
  const noHp = o => o.type === 'attack' || !!o.role;
  function baseHp(st, o) {
    if (noHp(o)) return 0;
    if (Board.isCard(o)) return cardOf(st, o).spellHp || 0;
    if (o.copy) return (Stats.spellCard(st, o.spell) || {}).spellHp || 0; // a copy of a card's spell (copySpell)
    return spellOf(st, o).hp || 0;
  }
  const onStack = o => !!o && o.place.at === 'stack';
  R('stackHp', (ctx, a) =>
    set(ctx, a[0]).reduce((k, id) => {
      const o = Board.obj(ctx.state, id);
      return onStack(o)
        ? k + baseHp(ctx.state, o) - o.statuses.reduce((d, s) => d + (s.kind === 'stackDamage' ? s.amount : 0), 0)
        : k;
    }, 0)
  );
  // damageStack(what, n): damage to stack objects (1 if any was hit). Attacks are not hit
  R('damageStack', (ctx, a) => {
    const st = ctx.state,
      n = Math.floor(Engine.num(ctx.ev(a[1])));
    if (n <= 0) return 0;
    let k = 0;
    for (const id of Targets.touch(
      ctx,
      set(ctx, a[0]).filter(x => onStack(Board.obj(st, x)) && !noHp(Board.obj(st, x)))
    )) {
      const d = Damage.damageTo(ctx, id, n, 'spell');
      if (d <= 0) continue;
      Board.addStatus(st, id, { kind: 'stackDamage', amount: d, source: ctx.self || null });
      Triggers.emit(st, { type: 'stackHit', what: id, n: d, source: ctx.self || null });
      k = 1;
    }
    return k;
  });
  const hpNow = (st, id) => Engine.run(['stackHp', ['$v', id]], { state: st });
  // leaving the stack: a card to its owner's GY (whereCardGoes decides), an ability vanishes
  function leave(st, o, as) {
    delete o.stackObj;
    const ctx = Engine.ctx({ state: st, controller: o.controller });
    return Board.isCard(o) ? Board.move(ctx, o.id, 'gy', 'rule', as) : Board.vanish(ctx, o.id);
  }
  // the state-based check: deaths and life. Stack HP is NOT checked here (owner 2026-12-16, a regression of engine v2 stage 10b): a
  // stack object at HP -1 or less stays on the stack and is countered only when it would resolve (resolveTop)
  function check(st) {
    Damage.check(st);
  }

  // ---- cast: a card's default spell by its owner, from a place its "in" lists (default the hand; owner 2026-12-17: an extra deck
  // unit with in: ['extra'] is cast from the extra deck, the same rule as a default spell cast as a trigger)
  const castFrom = sp => (sp.in && sp.in.length ? sp.in : ['hand']);
  // canCast(player, card) (owner 2026-12-22, Trirealm Rift Hollows): an engine rule asked before a card is cast by that player: from a
  // command, as a trigger, or by a spell (castCards: the card stays where it is, castRefused in the log). A copy is not cast
  R('canCast', () => 1);
  const mayCast = (st, p, id) => Engine.truthy(Engine.call({ state: st, controller: p }, 'canCast', [[p], [id]]));
  function cast(st, p, cmd, choose) {
    const o = Board.obj(st, cmd.card),
      c = o && Board.isCard(o) && cardOf(st, o),
      sp = c && c.defaultSpell,
      w = o && Triggers.where(o.place);
    if (!sp || !w || w === 'board' || w === 'support' || !castFrom(sp).includes(w) || o.owner !== p) return 'card';
    if (sp.when) return 'trigger'; // cast only through its event (owner 2026-12-16, Kelbek / Agido): Stack.putTrigger
    const t = timing(st, p, sp);
    if (t) return t;
    if (!mayCast(st, p, o.id)) return 'forbidden';
    const ctx = { state: st, controller: p, self: o.id, card: { cardId: o.cardId, owner: o.owner }, choose };
    if (!Board.move(ctx, o.id, 'stack', 'rule', 'cast') || o.place.at !== 'stack') return 'card';
    return onto(st, p, o, sp, ctx, 'cast');
  }
  // settle a spell for the stack: condition (once), modes, targets, fixed numbers, costs. A stackObj, or a reason.
  // skip: {cond, cost} (castCards's ignore)
  // tried (a player's own cast / activation): a condition that fails only because of something that player cannot see does not
  // refuse it, else the refusal would tell them (Scout facing a cloud). It is paid for and fizzles at resolution (owner 2026-12-11)
  function settle(sp, ctx, skip, tried) {
    const fails = !(skip && skip.cond) && sp.cond != null && !Engine.truthy(Engine.run(sp.cond, ctx));
    if (fails && !(tried && Known.hidden(sp.cond, ctx, ctx.controller))) return 'cond';
    if (!(skip && skip.cost) && !costsPayable(sp, ctx)) return 'cost';
    const m = Targets.modes(sp, ctx);
    if (!m) return 'mode';
    ctx.modes = m.modes;
    const d = Targets.declare(sp, ctx);
    if (!d) return 'target';
    const decl = Targets.nodesOf(sp, m.modes).map(t => d.targets.get(t) || []);
    // targeting a card in an extra deck reveals it to both players (owner 2026-12-10)
    Board.reveal(
      ctx.state,
      decl.flat().filter(x => (Board.obj(ctx.state, x) || { place: {} }).place.at === 'extra'),
      [0, 1]
    );
    ctx.targets = targetsOf(sp, decl, m.modes);
    ctx.params = d.params;
    const fixed = fixNodes(sp).map(t => Engine.num(Engine.run(t[1], ctx)));
    ctx.fixed = fixedOf(sp, fixed);
    if (!(skip && skip.cost)) {
      // moves made here are logged as costs (Board moveTo reads ctx.paying; owner 2026-12-14)
      ctx.paying = true;
      // materials paid in a cast's own cost (owner 2026-12-17, Baronne / Underworld Goddess): their moves are marked by this job
      // and the cast's move gets the same job, so materialsOf(summon) reads them like a fusion's
      if (!ctx.job) ctx.job = { id: ctx.state.seq, materials: {} };
      try {
        for (const t of sp.cost || []) if (!Engine.truthy(Engine.run(t, ctx))) return 'cost';
      } finally {
        delete ctx.paying;
      }
    }
    const so = { decl },
      mj = skip && skip.cost ? null : matJob(ctx);
    if (mj != null) so.matJob = mj;
    if (fixed.length) so.fixed = fixed;
    if (m.list.length) so.modes = m.list;
    if (m.duds.length) so.duds = m.duds.map(d => d.at);
    if (fails) so.fizzles = true;
    if (ctx.event) so.event = ctx.event;
    if (ctx.events) so.events = ctx.events;
    return so;
  }
  // materials paid in a cast's own cost: the job that marked them (none marked: null). The stack object keeps it, the summon the
  // cast makes gets it (castJob: materialsOf reads it like a fusion's cast job). No event is changed: copies of the state share them
  function matJob(ctx) {
    const st = ctx.state,
      j = ctx.job;
    return j && ctx.self != null && st.events.some(e => e.as === 'material' && e.job === j.id && e.pays === ctx.self)
      ? j.id
      : null;
  }
  // can the costs that need no answer be paid (owner 2026-12-12: a cost that cannot be paid is refused by the server before any
  // question, so it never reaches a client)? The costs that read no target, param, fixed number, mode or "it" are tried on the
  // copy of the state. A cost that asks something is not judged here (it is judged with its answers)
  const ASKS = ['target', 'param', 'readWhenPut', 'mode', 'it', 'pick', 'pickTotal', 'choose', 'chooseNow', 'sayYes'],
    ASKED = {};
  const reads = (t, names) => Array.isArray(t) && (names.includes(t[0]) || t.slice(1).some(x => reads(x, names)));
  function costsPayable(sp, ctx) {
    const free = (sp.cost || []).filter(t => !reads(t, ASKS));
    if (!free.length) return true;
    // on a copy of the state (the caller holds objects of the real one)
    const cx = Object.assign({}, ctx, {
      state: copy(ctx.state),
      choose: () => {
        throw ASKED;
      },
    });
    delete cx.dict;
    delete cx.ev;
    try {
      return free.every(t => Engine.truthy(Engine.run(t, cx)));
    } catch (e) {
      if (e === ASKED) return true;
      throw e;
    }
  }
  // the clock of the move that put a card on the stack = its cast
  const castSeq = (st, id) => Board.lastMove(st, id, e => e.to.at === 'stack').seq;
  // condition (once, the object already on the stack), modes, targets, costs; then the checks, the event and priority
  function onto(st, p, o, sp, ctx, type) {
    ctx.putting = o.id; // the object going on the stack: never one of its own targets (owner 2026-12-17)
    // a frame: its targets, questions and costs are logged inside it (owner 2026-12-17, the log shows causes)
    const so = Board.frame(st, { type: 'putting', what: o.id, kind: type, player: p }, () =>
      settle(sp, ctx, null, type !== 'trigger')
    );
    if (typeof so === 'string') return so;
    o.stackObj = so;
    if (type === 'cast') so.cast = castSeq(st, o.id);
    if (sp.role) o.role = sp.role; // a role spell (the avatar update): no HP, its events
    log(st, { type, what: o.id, player: p });
    if (type === 'cast') switchControl(st, p, o, sp, ctx);
    if (o.role === 'passing') Board.expire(st, 'passingPut'); // statuses until the Passing spell is put on the stack end now
    if (o.role) Triggers.emit(st, { type: 'roleSpell', player: p, role: o.role, when: 'put', what: o.id });
    check(st);
    // a trigger (or a card cast as one): the player who would get priority keeps it (Turn.flow)
    if (type !== 'trigger' && !ctx.event) Turn.added(st, p);
    return null;
  }
  // controllerAfterCast(card, player) (owner 2026-12-22, Unexpected Betrayal): an engine rule asked once a card was cast and everything about it
  // was chosen and paid: who controls it (the caster by default). Another player: they control it from now on and choose its modes
  // and targets anew (nothing is paid again); with no legal target it stays on the stack and does nothing. The caster's own
  // choices come first, so nothing tells them before that. The map that did it is no secret any more
  R('controllerAfterCast', (ctx, a) => ctx.ev(a[1]));
  function switchControl(st, p, o, sp, ctx) {
    const q = [].concat(Engine.call({ state: st, controller: p }, 'controllerAfterCast', [o.id, p]))[0];
    if ((q !== 0 && q !== 1) || q === p) return;
    o.controller = q;
    st.ver++;
    Board.openSecrets(
      st,
      o.statuses.filter(s => s.kind === 'map' && s.name === 'controllerAfterCast')
    );
    log(st, { type: 'controllerAfterCast', what: o.id, player: q });
    const was = o.stackObj,
      cx = {
        state: st,
        controller: q,
        self: o.id,
        putting: o.id,
        card: { cardId: o.cardId, owner: o.owner },
        choose: ctx.choose,
      };
    if (ctx.event) cx.event = ctx.event;
    if (ctx.events) cx.events = ctx.events;
    const so = Board.frame(st, { type: 'putting', what: o.id, kind: 'cast', player: q, free: 1 }, () =>
      settle(sp, cx, IGNORE.both)
    );
    if (typeof so === 'string') return void (was.fizzles = true);
    for (const k of ['cast', 'matJob', 'fizzles']) if (was[k] != null) so[k] = was[k];
    o.stackObj = so;
  }
  // copySpell(what) (owner 2026-12-22, Duplicate): for each card on the stack, a copy of the spell it was cast with goes on top of the
  // stack, controlled by the player whose spell this is: nothing paid, no condition, its own modes and targets chosen now. A copy
  // is a spell but no card: it was not cast and it vanishes when it leaves the stack. 1 if any copy was made
  R('copySpell', (ctx, a) => {
    const st = ctx.state,
      p = ctx.controller;
    let k = 0;
    for (const x of Targets.touch(ctx, set(ctx, a[0]))) {
      const o = Board.obj(st, x);
      if (!onStack(o) || !Board.isCard(o) || !cardOf(st, o).defaultSpell || (p !== 0 && p !== 1)) continue;
      const id = Board.addAbility(
          Engine.ctx({ state: st, controller: p }),
          x,
          -1,
          p,
          'ability',
          o.cardId + ':default',
          'copy'
        ),
        c = st.objs[id];
      c.copy = o.cardId;
      const cx = {
          state: st,
          controller: p,
          self: id,
          putting: id,
          card: { cardId: o.cardId, owner: p },
          choose: ctx.choose,
        },
        so = Board.frame(st, { type: 'putting', what: id, kind: 'copy', player: p, free: 1 }, () =>
          settle(cardOf(st, o).defaultSpell, cx, IGNORE.both)
        );
      if (typeof so === 'string') {
        Board.vanish(Engine.ctx({ state: st, controller: p }), id);
        continue;
      }
      c.stackObj = so;
      log(st, { type: 'copy', what: id, card: x, player: p });
      k = 1;
    }
    return k;
  });
  // castCards(cards, ignore): each card is cast by its owner from where it is (no timing, no action point), its condition and / or
  // costs ignored; it goes on top of the stack and counts as a cast (owner P7). Settled before the card moves (a resolving spell
  // cannot be undone mid-way): a card whose cond / mode / target / cost fails stays where it was (costs paid before the failing
  // one stay paid). Priority is not moved: after the resolving spell the turn player gets it as usual. 1 if any card was cast
  const IGNORE = { none: {}, cost: { cost: true }, cond: { cond: true }, both: { cost: true, cond: true } };
  // castCardsAs(who, cards, ignore): the same, cast by that player whoever owns the card (L4: The Librarian, owner 2026-12-10): they
  // control the spell and its summons; the owner stays the owner (its card and summons go to the owner's GY)
  R('castCards', (ctx, a) => freeCast(ctx, a[0], a[1], null));
  R('castCardsAs', (ctx, a) => {
    const p = set(ctx, a[0])[0];
    return p === 0 || p === 1 ? freeCast(ctx, a[1], a[2], p) : 0;
  });
  function freeCast(ctx, cards, ignore, by) {
    const st = ctx.state,
      skip = IGNORE[ctx.ev(ignore)] || {};
    let k = 0;
    for (const id of Targets.touch(ctx, set(ctx, cards))) {
      const o = Board.obj(st, id),
        c = o && Board.isCard(o) && cardOf(st, o);
      if (!c || o.place.at === 'stack' || o.place.at === 'none') continue;
      const p = by == null ? o.owner : by;
      if (!mayCast(st, p, id)) {
        log(st, { type: 'castRefused', what: id, player: p });
        continue;
      }
      const cx = {
          state: st,
          controller: p,
          self: id,
          putting: id,
          card: { cardId: o.cardId, owner: o.owner },
          choose: ctx.choose,
        },
        so = Board.frame(st, { type: 'putting', what: id, kind: 'cast', player: p, free: 1 }, () =>
          settle(c.defaultSpell, cx, skip)
        );
      if (typeof so === 'string') continue;
      if (
        // noCost: 1 = its cost was skipped (castWithoutCost; owner 2026-12-17: an extra deck unit picks no materials then)
        !Board.move(
          cx,
          id,
          'stack',
          'effect',
          Object.assign({ as: 'cast' }, ctx.job ? { job: ctx.job.id } : null, skip.cost ? { noCost: 1 } : null)
        ) ||
        o.place.at !== 'stack'
      )
        continue;
      o.stackObj = so;
      so.cast = castSeq(st, id);
      log(st, { type: 'cast', what: id, player: p, free: true });
      switchControl(st, p, o, c.defaultSpell, cx);
      k = 1;
    }
    return k;
  }
  // ---- triggers (stage 10c, owner 2026-12-05): the pending ones go on the stack whenever a player would get priority. The turn
  // player's go on first, then the other player's (they resolve first); a player with two or more orders them (answer = resolve
  // order, first resolves first; an optional one left out is declined). Each one: may (yes / no by its controller, unless it was
  // ordered), then like an
  // activate: cond once, targets, costs; a failure drops that trigger only (its own partial costs undone)
  function putTrigger(st, t, choose, said) {
    const sp = Triggers.spellOf(st, t),
      about = { self: t.self, index: t.index, spell: t.spell },
      by = byOf(st, t.event),
      ask = choose;
    choose = (w, opts, n, ab, min) =>
      ask(
        w,
        opts,
        n,
        Object.assign({ trigger: Object.assign({ spell: t.spell }, about, by ? { by } : null) }, ab),
        min
      ); // every question says which trigger asks
    if (sp.oncePerTurn && usedThisTurn(st, t.self, t.spell))
      return log(st, Object.assign({ type: 'triggerFailed', why: 'once' }, about));
    if (sp.may && !said) {
      const a = choose(t.controller, ['yes', 'no'], 1, { kind: 'may' });
      if (!a || a[0] !== 'yes') return log(st, Object.assign({ type: 'triggerFailed', why: 'may' }, about));
    }
    const r = place(st, t, sp, choose);
    if (r) log(st, Object.assign({ type: 'triggerFailed', why: r }, about));
  }
  // puts the trigger on the stack: null, or why it could not (the state is then as before)
  function place(st, t, sp, choose) {
    const src = st.objs[t.self],
      s = snap(st),
      ctx = { state: st, controller: t.controller, self: t.self, event: t.event, choose };
    if (t.events) ctx.events = t.events;
    if (t.grant != null) ctx.grant = t.grant; // the map that gave the zone this trigger (loseThisSpell)
    if (Board.isCard(src)) ctx.card = { cardId: src.cardId, owner: src.owner };
    if (t.kind === 'cast') {
      // a default spell cast as a trigger (owner 2026-12-16): the card itself goes on the stack from where it is (its "in"), as a
      // cast: condition, targets and costs now, like any cast but with no timing
      const w = Triggers.where(src.place);
      let r = !w || !castFrom(sp).includes(w) ? 'place' : mayCast(st, t.controller, src.id) ? null : 'forbidden';
      if (!r && (!Board.move(ctx, src.id, 'stack', 'rule', { as: 'cast', trigger: 1 }) || src.place.at !== 'stack'))
        r = 'card'; // trigger: 1 = cast as a trigger (castAsTrigger)
      if (!r) r = onto(st, t.controller, src, sp, ctx, 'cast');
      if (!r) return null;
      restore(st, s);
      return r;
    }
    const id = Board.addAbility(
        Engine.ctx({ state: st, controller: t.controller }),
        t.self,
        t.index,
        t.controller,
        'trigger',
        t.spell
      ),
      r = onto(st, t.controller, st.objs[id], sp, ctx, 'trigger');
    if (!r) return null;
    restore(st, s);
    return r;
  }
  // could this optional trigger go on the stack now (owner 2026-12-16: Kaleido-Heart asked "may" and then found no legal target)?
  // Tried on the state with every question answered by its first options, then undone: null, or why not. A question that cannot
  // be answered that way counts as "can"
  function canPlace(st, t) {
    const s = snap(st);
    let r = null;
    try {
      r = place(st, t, Triggers.spellOf(st, t), (w, opts, n) => opts.slice(0, Math.max(0, n)));
    } catch (e) {
      if (e !== ASKED) {
        restore(st, s);
        throw e;
      }
    }
    restore(st, s);
    return r;
  }
  // once per turn (activates and triggers, owner 2026-12-14): read from history, so the limit stays with the card wherever it goes
  // this turn: did this spell of this source go on the stack this turn (resolved, countered or not)?
  // what set a trigger off, for the client (owner 2026-12-15): its event's object (a card, summon, stack object), with the event's
  // places so each seat names it as it saw the move (EngineView); none for player events
  function byOf(st, ev) {
    if (!ev || typeof ev.what !== 'string' || !st.objs[ev.what]) return null;
    return { ids: [ev.what], ev: { type: ev.type, what: ev.what, from: ev.from || null, to: ev.to || null } };
  }
  function usedThisTurn(st, src, ref) {
    for (let i = st.events.length - 1; i >= 0; i--) {
      const e = st.events[i];
      if (e.type === 'step' && e.step === 'start') return false;
      if (e.type !== 'move' || e.to.at !== 'stack' || (e.as !== 'activate' && e.as !== 'trigger')) continue;
      const o = st.objs[e.what];
      if (o && o.source === src && o.spell === ref) return true;
    }
    return false;
  }
  function putTriggers(st, choose) {
    // the game is over (and not both players chose to go on): the triggers wait, nothing goes on the stack (owner 2026-12-14:
    // Aerid's Surge went on the stack after "Game over"); they go on if the game goes on
    if (st.result && (st.goOn || []).length < 2) return;
    let list = Triggers.take(st);
    const tp = st.turn.player;
    // the Value spell is always the first spell of the turn (owner 2026-12-18): it goes on the stack before any other pending
    // trigger, outside the order question
    const values = list.filter(t => Triggers.spellOf(st, t).role === 'value');
    if (values.length) {
      list = list.filter(t => !values.includes(t));
      for (const t of values) putTrigger(st, t, choose, false);
    }
    for (const p of [tp, 1 - tp]) {
      // past its once-per-turn limit: dropped before the order question (it would not go on the stack anyway)
      const g = list.filter(t => {
        if (t.controller !== p) return false;
        const sp = Triggers.spellOf(st, t);
        if (sp.oncePerTurn && usedThisTurn(st, t.self, t.spell)) {
          log(st, { type: 'triggerFailed', why: 'once', self: t.self, index: t.index, spell: t.spell });
          return false;
        }
        // an optional trigger that could not go on the stack is dropped before any question (no "may", no order row)
        const why = sp.may ? canPlace(st, t) : null;
        if (!why) return true;
        log(st, { type: 'triggerFailed', why, self: t.self, index: t.index, spell: t.spell });
        return false;
      });
      let order = g,
        said = false;
      if (g.length > 1) {
        // the order question (owner 2026-12-14): the answer lists the triggers to put on the stack, first resolves first. An
        // optional (may) trigger left out = "no", one listed = "yes" (no second question); a mandatory one left out goes last
        const may = g.map(t => !!Triggers.spellOf(st, t).may),
          opts = g.map((_, i) => 't' + i),
          // once: the triggers sharing a number are once per turn siblings (only one of them can go on the stack: the client greys
          // out the others once one is picked); by: what set each one off (its event's object, shown by the client)
          key = t => (Triggers.spellOf(st, t).oncePerTurn ? t.self + '#' + t.spell : null),
          keys = g.map(key),
          once = keys.map(k => (k && keys.filter(x => x === k).length > 1 ? keys.indexOf(k) : null)),
          ans =
            choose(
              p,
              opts,
              g.length,
              {
                kind: 'order',
                triggers: g.map((t, i) =>
                  Object.assign(
                    { self: t.self, index: t.index, spell: t.spell, may: may[i] },
                    once[i] != null ? { once: once[i] } : null,
                    byOf(st, t.event) ? { by: byOf(st, t.event) } : null
                  )
                ),
              },
              // the mandatory ones must be listed, once per turn siblings counted once (only one of them can go on)
              new Set(g.map((t, i) => (may[i] ? null : once[i] != null ? 'o' + once[i] : 't' + i)).filter(Boolean)).size
            ) || [],
          picked = [...new Set(ans)].filter(x => opts.includes(x));
        for (const x of opts)
          if (!picked.includes(x) && may[+x.slice(1)]) {
            const t = g[+x.slice(1)];
            log(st, { type: 'triggerFailed', why: 'may', self: t.self, index: t.index, spell: t.spell });
          }
        order = picked.concat(opts.filter(x => !picked.includes(x) && !may[+x.slice(1)])).map(x => g[+x.slice(1)]);
        said = true;
      }
      // once per turn siblings (one spell of one card set off by several events at once, owner 2026-12-15: Perlereino and three
      // fusion materials): the first in the order goes on the stack, the others are dropped (before, the last one put on won)
      const used = new Set();
      order = order.filter(t => {
        if (!Triggers.spellOf(st, t).oncePerTurn) return true;
        const k = t.self + '#' + t.spell;
        if (!used.has(k)) return used.add(k);
        log(st, { type: 'triggerFailed', why: 'once', self: t.self, index: t.index, spell: t.spell });
        return false;
      });
      for (const t of order.slice().reverse()) putTrigger(st, t, choose, said); // the last to resolve goes on first
    }
    st.turn.passes = 0;
    return null;
  }
  // called by Turn.flow before a player gets priority: true when it waits for a choice
  // putting triggers can set off more (the Value spell put on the stack sets off triggers on it, 2026-12-19): those go on too,
  // before anyone gets priority
  function triggers(st) {
    for (let i = 0; i < 100 && st.pending && st.pending.length && !st.choice; i++)
      run(st, { kind: 'triggers', p: st.turn.player }, []);
    return !!st.choice;
  }
  // ---- activate: an activate spell of a summon (main, on the board) or a card (in its "in" places), by its controller
  function activate(st, p, cmd, choose) {
    if (cmd.obj === 'player') return activatePlayer(st, p, cmd, choose);
    const src = Board.obj(st, cmd.obj);
    if (!src || !(Board.isSummon(src) || Board.isCard(src))) return 'ability';
    const a = activates(st, src)[cmd.i];
    if (!a || !a.ok) return 'ability';
    const w = Triggers.where(src.place);
    if (!w || !(a.sp.in && a.sp.in.length ? a.sp.in : [a.dflt]).includes(w)) return 'place';
    if (Board.ctl(st, src.id) !== p) return 'control';
    const t = timing(st, p, a.sp);
    if (t) return t;
    if (a.sp.oncePerTurn && usedThisTurn(st, src.id, a.ref)) return 'once';
    if (!canActivate(st, p, src.id)) return 'ability';
    const ctx = { state: st, controller: p, self: src.id, choose };
    if (Board.isCard(src)) ctx.card = { cardId: src.cardId, owner: src.owner };
    const id = Board.addAbility(Engine.ctx({ state: st, controller: p }), src.id, cmd.i, p, 'ability', a.ref);
    return onto(st, p, st.objs[id], a.sp, ctx, 'activate');
  }
  // canActivate(object) (owner 2026-12-18, Prisoner's lock): an engine rule asked before every activation; a player = its index
  const canActivate = (st, p, x) => Engine.truthy(Engine.call({ state: st, controller: p }, 'canActivate', [x]));
  R('canActivate', () => 1);
  // canResolve(x, object) (owner 2026-12-19): an engine rule asked when a stack object would resolve (after its stack HP), first with
  // x = the object, then with x = its controller (a map on a player covers its stack objects to come: Deep Sea Shark). 1 by
  // default; 0 = countered (it leaves the stack and does nothing; a card goes to the GY by rule). Asked once per resolution
  R('canResolve', () => 1);
  const resolves = (st, o) => {
    const c = { state: st, controller: o.controller };
    return (
      Engine.truthy(Engine.call(c, 'canResolve', [o.id, o.id])) &&
      Engine.truthy(Engine.call(c, 'canResolve', [o.controller, o.id]))
    );
  };
  // roleOf(what): the role of a Value / Combat / Passing spell ("value", "combat", "passing"), "" for anything else
  R('roleOf', (ctx, a) => {
    const x = [].concat(ctx.ev(a[0]) == null ? [] : ctx.ev(a[0]))[0],
      o = x == null ? null : ctx.state.objs[x];
    return (o && o.role) || '';
  });
  // roleSpellCount(who, role, when): how many times this turn the player's spell of that role was put on the stack ("put") or resolved
  // ("resolved"), from the history (owner 2026-12-19, Deep Sea Shark: "for the first time this turn")
  R('roleSpellCount', (ctx, a) => {
    const st = ctx.state,
      ps = set(ctx, a[0]),
      role = ctx.ev(a[1]),
      when = ctx.ev(a[2]);
    let k = 0;
    for (let i = st.events.length - 1; i >= 0; i--) {
      const e = st.events[i];
      if (e.type === 'step' && e.step === 'start') break;
      if (e.type === 'roleSpell' && ps.includes(e.player) && e.role === role && e.when === when) k++;
    }
    return k;
  });
  // activateRole(who, role): puts that player's Combat or Passing spell on the stack for free: cost not paid, once per turn ignored,
  // no timing (owner 2026-12-19, Deep Sea Shark). Its condition and targets as usual. 1 if one went on the stack
  R('activateRole', (ctx, a) => {
    const st = ctx.state,
      role = ctx.ev(a[1]);
    let k = 0;
    for (const p of set(ctx, a[0])) {
      if (p !== 0 && p !== 1) continue;
      const all = Stats.spellsOf(st, st.players[p], 'activate'),
        i = all.findIndex(x => x.sp.role === role);
      if (i < 0) continue;
      const sp = all[i].sp,
        id = Board.addAbility(Engine.ctx({ state: st, controller: p }), p, i, p, 'ability', all[i].ref),
        o = st.objs[id],
        cx = { state: st, controller: p, self: p, putting: id, choose: ctx.choose },
        so = Board.frame(st, { type: 'putting', what: id, kind: 'activate', player: p, free: 1 }, () =>
          settle(sp, cx, IGNORE.cost)
        );
      if (typeof so === 'string') {
        Board.vanish(Engine.ctx({ state: st, controller: p }), id);
        continue;
      }
      o.stackObj = so;
      o.role = sp.role;
      log(st, { type: 'activate', what: id, player: p, free: true });
      if (o.role === 'passing') Board.expire(st, 'passingPut');
      Triggers.emit(st, { type: 'roleSpell', player: p, role: o.role, when: 'put', what: id });
      k = 1;
    }
    return k;
  });
  // eventSpell(): the stack object whose resolution the event happened in (the nearest resolving frame around it), or nothing
  // (owner 2026-12-19, Gravekeeper's Trap: the cards drawn by the foe's Value spell)
  R('eventSpell', ctx => {
    const st = ctx.state;
    let p = ctx.event ? ctx.event.parent : null;
    while (p != null) {
      const f = st.events.find(e => e.seq === p);
      if (!f) break;
      if (f.type === 'resolving') return st.objs[f.what] ? [f.what] : [];
      p = f.parent;
    }
    return [];
  });
  // isRoleSpell(what): every object is a role spell on the stack (Shielded Action, owner 2026-12-18)
  R('isRoleSpell', (ctx, a) => {
    const xs = [].concat(ctx.ev(a[0]) || []);
    return xs.length && xs.every(x => !!(ctx.state.objs[x] && ctx.state.objs[x].role)) ? 1 : 0;
  });
  // a player's own activate spell (obj "player", the avatar update): its avatar's Combat / Passing spells or any granted one. No
  // place; Value and Combat spells are once per turn (a countered one counts)
  function activatePlayer(st, p, cmd, choose) {
    const a = Stats.spellsOf(st, st.players[p], 'activate')[cmd.i];
    if (!a || !Stats.usable(st, st.players[p]) || !canActivate(st, p, p)) return 'ability';
    const t = timing(st, p, a.sp);
    if (t) return t;
    if ((a.sp.oncePerTurn || a.sp.role === 'combat' || a.sp.role === 'value') && usedThisTurn(st, p, a.ref))
      return 'once';
    const id = Board.addAbility(Engine.ctx({ state: st, controller: p }), p, cmd.i, p, 'ability', a.ref);
    return onto(st, p, st.objs[id], a.sp, { state: st, controller: p, self: p, choose }, 'activate');
  }
  // ---- resolve the top object: its spell with the declared targets, then it leaves (unless the spell moved it), then the checks
  function resolveTop(st, choose) {
    const id = st.stack[0],
      o = st.objs[id];
    // countered when it would resolve: its stack HP is read now (maps included), so one brought back above -1 resolves
    const hpThen = noHp(o) ? null : hpNow(st, id); // read before it leaves the stack (off the stack it reads 0)
    if (hpThen != null && hpThen <= -1) {
      leave(st, o, 'counter');
      log(st, { type: 'countered', what: id, hp: hpThen });
      check(st);
      return null;
    }
    // the engine rule resolves (owner 2026-12-19, Deep Sea Shark): asked of the object, then of its controller; 0 = countered now
    if (!resolves(st, o)) {
      leave(st, o, 'counter');
      log(st, { type: 'countered', what: id, why: 'rule' });
      check(st);
      return null;
    }
    const fizzled = !!(o.stackObj && o.stackObj.fizzles);
    // a frame: everything the spell does is logged inside it (owner 2026-12-17)
    Board.frame(st, { type: 'resolving', what: id }, () => {
      if (o.type === 'attack')
        Combat.resolve(st, o); // combat.js
      else if (!fizzled) {
        const own = spellOf(st, o),
          ctx = runCtx(st, o, choose),
          sp = Stats.replaced(st, o, own); // replaceSpell: other statements, the same parameters
        const m = Targets.modes(sp, ctx, (o.stackObj && o.stackObj.modes) || [], (o.stackObj && o.stackObj.duds) || []);
        ctx.duds = m ? m.duds : [];
        ctx.modes = m ? m.modes : new Map();
        ctx.targets = targetsOf(sp, o.stackObj && o.stackObj.decl, ctx.modes);
        ctx.fixed = fixedOf(sp, o.stackObj && o.stackObj.fixed);
        Engine.runSpell(sp, ctx);
      }
    });
    if (onStack(o)) leave(st, o, 'resolve');
    else delete o.stackObj;
    log(st, Object.assign({ type: 'resolve', what: id }, fizzled ? { fizzled } : null));
    if (o.role)
      Triggers.emit(st, { type: 'roleSpell', player: o.controller, role: o.role, when: 'resolved', what: id });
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
  // run a step with answers; a need records st.choice (the state is as before the step). Returns null or a reason. fixed: an earlier
  // question of this step told the chooser something hidden or was the foe's, so the step can no longer be cancelled
  function run(st, s, answers, fixed) {
    const r = attempt(st, () => STEPS[s.kind](st, s, chooser(answers, s.p)));
    if (r && r.need) {
      const { told, ...need } = r.need;
      st.choice = Object.assign(need, { step: s, answers });
      // a question in the middle of a resolution: the seat views show the board as it is at the question (L4)
      if (r.preview) PREVIEW.set(st, { choice: st.choice, json: r.preview.json, events: r.preview.events });
      if (fixed || told || need.player !== s.p) st.choice.fixed = true; // no cancel from here on
      if (told) st.choice.told = true; // this question shows something its chooser could not know before the step (no back)
      // what the question is about (owner 2026-12-12: logs said only "a choice"): its kind and the object asking
      const ab = need.about || {},
        about = ab.trigger
          ? ab.trigger.self
          : s.kind === 'resolve'
            ? st.stack[0]
            : s.cmd
              ? s.cmd.card || s.cmd.obj
              : null;
      log(
        st,
        Object.assign(
          { type: 'choice', player: r.need.player, n: r.need.n },
          ab.kind ? { kind: ab.kind } : null,
          about ? { about } : null,
          ab.prompt ? { prompt: ab.prompt } : null // in the chooser's words (owner 2026-12-17)
        )
      );
      return null;
    }
    return r;
  }
  // would a cast / activation work (on a copy)? null or the reason. A question to come: each single pick is tried, and when every one
  // fails the command is refused now instead of after the answer (Vanguard without an attack counter). Not looked into (= fine):
  // a question to the foe, one that shows something hidden, one with clouds to pick, several picks at once, past TRIES runs
  const TRIES = 24; // all 20 zones and both players
  function why(st, s) {
    let left = TRIES;
    const look = answers => {
      const c = copy(st),
        r = run(c, s, answers);
      if (r || !c.choice) return r;
      const q = c.choice;
      if (q.fixed || q.n !== 1 || q.options.some(x => !Targets.sees(st, x, s.p))) return null;
      let bad = null;
      for (const ids of q.options.map(x => [x]).concat(q.min ? [] : [[]])) {
        if (--left < 0) return null;
        const w = look(answers.concat([ids]));
        if (!w) return null;
        bad = bad || w;
      }
      return bad;
    };
    return look([]);
  }
  function resolve(st) {
    const top = st.objs[st.stack[0]];
    run(st, { kind: 'resolve', p: top ? top.controller : st.turn.player }, []);
  }
  // ---- commands
  const stepOf = (t, p, cmd) => ({ kind: t, p, cmd: { t, card: cmd.card, obj: cmd.obj, i: cmd.i } });
  for (const t of ['cast', 'activate'])
    Turn.command(t, {
      fields: t === 'cast' ? { card: 'string' } : { obj: 'string', i: 'int' },
      why: (st, p, cmd) => why(st, stepOf(t, p, cmd)),
      run: (st, p, cmd) => run(st, stepOf(t, p, cmd), []),
    });
  // an answer that makes a cast / activation fail is accepted: the step is undone (the state stays as before it, owner 2026-12-05,
  // fuzz seed 7: a choice, then a cost that cannot be paid, left every answer refused and the game stuck)
  const undoable = s => s.kind === 'cast' || s.kind === 'activate';
  // an answer is options of the pending choice, each once, min to n of them
  function badAnswer(c, ids) {
    if (!ids.every(x => c.options.includes(x))) return 'answerOption';
    if (new Set(ids).size < ids.length) return 'answerTwice';
    return ids.length < c.min || ids.length > c.n ? 'answerCount' : null;
  }
  Turn.command('answer', {
    fields: { ids: 'list' },
    why(st, p, cmd) {
      const c = st.choice;
      if (!c || c.player !== p) return 'choice';
      const bad = badAnswer(c, cmd.ids);
      if (bad) return bad;
      const s = copy(st);
      s.choice = null;
      const r = run(s, c.step, c.answers.concat([cmd.ids]));
      return r && undoable(c.step) ? null : r;
    },
    run(st, p, cmd) {
      const c = st.choice,
        asked = cmd.ids.some(id => typeof id === 'string' && !st.objs[id]) ? preview(st, true) : null;
      st.choice = null;
      // worded now, in the state it was asked in (the picks may move or hide with the answer): one text per seat, and one for all
      const say = [0, 1, null].map(seat => EngineNarrate.answerWords(st, c, cmd.ids, p, seat, asked));
      const hid = c.about && c.about.secret ? { secret: p } : null; // a secret pick: the other seat reads only that it was made
      log(st, Object.assign({ type: 'answer', player: p, ids: cmd.ids, say }, hid));
      const r = run(st, c.step, c.answers.concat([cmd.ids]), c.fixed);
      if (r)
        log(st, {
          type: 'castFailed',
          player: c.step.p,
          kind: c.step.kind,
          card: c.step.cmd.card || c.step.cmd.obj,
          why: r,
        });
      if (c.step.kind === 'resolve' && !st.choice) Turn.afterResolve(st);
    },
  });
  // the caster takes a cast / activation back while it still asks them (the state is already as before it: nothing was paid)
  const canCancel = st => !!st.choice && undoable(st.choice.step) && !st.choice.fixed;
  // what a cancel takes back, in words (owner 2026-12-19: the button read "Cancel" and the player thought the whole chain went):
  // the cast card's name, a summon's name, or the player's spell ("Passing spell"); null when nothing can be cancelled
  function cancelName(st) {
    if (!canCancel(st)) return null;
    const cmd = st.choice.step.cmd || {};
    if (cmd.obj === 'player') {
      const a = Stats.spellsOf(st, st.players[st.choice.player], 'activate')[cmd.i];
      return (a && a.sp.name) || 'spell';
    }
    const o = st.objs[cmd.card || cmd.obj];
    return o ? Board.label(o) || null : null;
  }
  // back (owner 2026-12-15, the fusion panel): take the last answer of this step back and be asked that question again. Only while
  // this question shows nothing its chooser could not know before the step (no new card seen, no random result) and the question
  // before it was the same player's (checked on a copy). The step runs again with one answer fewer: exact, as every rerun
  const canBack = st => !!st.choice && st.choice.answers.length > 0 && !st.choice.told;
  function backTo(st) {
    const c = st.choice;
    return { s: c.step, answers: c.answers.slice(0, -1), fixed: c.fixed };
  }
  Turn.command('back', {
    why(st, p) {
      if (!st.choice || st.choice.player !== p) return 'choice';
      if (!canBack(st)) return 'back';
      const b = backTo(st),
        c = copy(st);
      c.choice = null;
      const r = run(c, b.s, b.answers, b.fixed);
      return r ? r : c.choice && c.choice.player === p ? null : 'back';
    },
    run(st, p) {
      const b = backTo(st);
      st.choice = null;
      log(st, { type: 'back', player: p });
      run(st, b.s, b.answers, b.fixed);
    },
  });
  Turn.command('cancel', {
    why: (st, p) => (!st.choice || st.choice.player !== p ? 'choice' : canCancel(st) ? null : 'cancel'),
    run(st, p) {
      const s = st.choice.step,
        name = cancelName(st);
      st.choice = null;
      // what is still on the stack (owner 2026-12-19: a trigger waiting under the cancelled cast still resolves)
      log(st, {
        type: 'cancel',
        player: p,
        kind: s.kind,
        card: s.cmd.obj === 'player' ? p : s.cmd.card || s.cmd.obj,
        name,
        stack: st.stack.slice(),
      });
    },
  });
  return {
    canCancel,
    cancelName,
    canBack,
    resolve,
    check,
    spellOf,
    activates,
    baseHp,
    triggers,
    copy,
    preview,
    hpNow,
    noHp,
  };
})();
