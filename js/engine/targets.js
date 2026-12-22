// targets.js - engine, stage 6 (Targeting): self, it, filter, all, any, pick, target and the engine checks canBeTargeted /
// affects (Docs/CARD_DATA.md "Sets & targets", "Engine functions"). Targets are declared when the spell is put on the stack
// (Targets.declare, Yu-Gi-Oh way) and checked again at resolution against their "from" set and canBeTargeted (owner 2026-12-05):
// illegal ones are dropped; a step left with nothing does nothing. Whether the rest runs is the card's flow (Then / combine / if).
const Targets = (function () {
  const R = Dict.register;
  const set = (ctx, x) => {
    const v = ctx.ev(x);
    return Array.isArray(v) ? v : v == null || v === '' ? [] : [v];
  };
  const who = (ctx, w) => (w === 'me' ? ctx.controller : w === 'foe' ? 1 - ctx.controller : null);
  // pick n of the options; asked only on a real choice (ctx.choose: the UI, the bot or a test). min: the fewest that may be picked
  // (n by default). The answer command checks an answer against options / min / n; here anything else is dropped
  // cfg.askForced (owner 2026-12-15): also asked when there is no real choice (no more options than picks): the player sees and
  // picks it; the client may answer those by itself (a setting per kind). Every new game sets it (EngineMatch, the fuzz host);
  // without it (replays recorded before, a bare test state) such a question is settled by itself, as before
  const asksForced = ctx => !!(ctx.state && ctx.state.cfg && ctx.state.cfg.askForced === true);
  function choose(ctx, chooser, options, n, about, min) {
    options = [...new Set(options)];
    if (ctx.secret) {
      // a secret pick (secretly): its options are what the other player cannot rule out; the answer is not told (Board.newSecret)
      ctx.secret.cands = options.slice();
      about = Object.assign({}, about, { secret: 1 });
    }
    if (n <= 0 || !options.length) return [];
    if (!ctx.choose || (options.length <= n && !asksForced(ctx))) return options.slice(0, n);
    const k = Math.min(n, options.length),
      lo = Math.min(min == null ? n : min, k);
    return [...new Set(ctx.choose(chooser, options, k, about, lo) || [])].filter(x => options.includes(x)).slice(0, k);
  }
  // canBeTargeted / canBeAffected(x, source, running, player) (owner 2026-12-17: mappable, x first so a passiveMap on x changes only the
  // checks about it): source = the object whose spell it is (ctx.self), running = the stack object resolving now (none while it
  // is put on the stack, for a passive or a rule), player = who plays the spell
  const check = (ctx, name, x) =>
    Engine.truthy(
      Dict.need(ctx.dict, name)(ctx, [
        ['$v', x],
        ['$v', ctx.self == null ? [] : ctx.self],
        ['$v', ctx.resolving == null ? [] : ctx.resolving],
        ['$v', ctx.controller == null ? [] : [ctx.controller]],
      ])
    );
  const legal = (ctx, xs) => xs.filter(x => check(ctx, 'canBeTargeted', x));
  // ---- engine checks: base = 1 (shields come later, owner); maps change them (taunt, "can't be targeted", "unaffected")
  R('canBeTargeted', () => 1);
  R('canBeAffected', () => 1);
  // targetsOf(what) (owner 2026-12-17, Underworld Goddess / Spirit of the Sand): the targets the stack objects declared (each once)
  R('targetsOf', (ctx, a) => {
    const st = ctx.state,
      out = [];
    for (const x of set(ctx, a[0])) {
      const o = Board.obj(st, x);
      for (const t of (o && o.stackObj && o.stackObj.decl ? o.stackObj.decl : []).flat())
        if (!out.includes(t)) out.push(t);
    }
    return out;
  });
  // ---- hidden zones (King Eye, owner 2026-12-06): visibleTo(what) = the players who can see it (base: both). A summon or zone a
  // player cannot see is a cloud to them: when they target, each hidden zone is offered in place of what stands there (every
  // hidden zone, so nothing leaks), and at resolution targetStandsFor(cloud, from) passes the effect to what lies underneath
  const SEEN_BY_ALL = () => [0, 1];
  R('visibleTo', SEEN_BY_ALL);
  // nothing maps visibleTo: everyone sees everything (the usual case, checked first: it is cheap)
  const noClouds = ctx => Dict.need(ctx.dict, 'visibleTo') === SEEN_BY_ALL;
  // a player always sees a summon they control, and the zone it stands in (owner 2026-12-22: a unit taken from under the foe's
  // cloud was hidden from its new controller, who could attack with it but not find it)
  const ownThere = (st, x, p) => {
    const o = Board.isZone(st, x) ? null : Board.obj(st, x),
      z = st.zones && st.zones[o ? (o.place || {}).zone : x];
    return (!!o && Board.onBoard(o) && Board.ctl(st, o.id) === p) || (!!z && !!z.main && Board.ctl(st, z.main) === p);
  };
  const sees = (ctx, x, p) => {
    if (ownThere(ctx.state, x, p)) return true;
    const v = Engine.call({ state: ctx.state, dict: ctx.dict }, 'visibleTo', [x]);
    return (Array.isArray(v) ? v : [v]).includes(p);
  };
  // the options a chooser gets for a target: board things they cannot see become the hidden zones (clouds), only when the
  // set holds something on the board or a zone (a target among cards in hand never shows clouds), or could (board: the set takes in
  // hidden zones, js/engine/known.js)
  function cloudOptions(ctx, p, from, board) {
    if ((p !== 0 && p !== 1) || noClouds(ctx)) return from;
    const st = ctx.state,
      boardish = x => Board.isZone(st, x) || Board.onBoard(Board.obj(st, x));
    if (!st || !st.zones || (!board && !from.some(boardish))) return from;
    const hidden = Object.keys(st.zones).filter(k => !sees(ctx, k, p));
    if (!hidden.length) return from;
    const shown = from.filter(x => !boardish(x) || sees(ctx, x, p));
    return shown.concat(hidden.filter(k => !shown.includes(k)));
  }
  // targetStandsFor(x, from): what a declared target stands for now. A declared zone that is not itself in "from" (a cloud) passes
  // the effect down: the main summon there if it is in "from", else its first support in "from", else nothing (fizzles)
  R('targetStandsFor', (ctx, a) => {
    const st = ctx.state,
      x = ctx.ev(a[0]),
      from = set(ctx, a[1]);
    if (from.includes(x)) return [x];
    if (!st || !Board.isZone(st, x)) return [];
    const z = st.zones[x],
      under = [z.main].concat(z.supports).filter(id => id && from.includes(id));
    return under.slice(0, 1);
  });
  const resolve = (ctx, ids, from) => {
    const out = [];
    for (const x of ids)
      for (const y of set(ctx, ['targetStandsFor', ['$v', x], ['$v', from]])) if (!out.includes(y)) out.push(y);
    return out;
  };
  // the objects / players of a set an effect may touch (every action that changes something uses it)
  // While a stack object resolves, a summon or card it may not touch is named in the log, once (owner 2026-12-22: a shielded unit
  // was skipped in silence)
  const touch = (ctx, xs) =>
    xs.filter(x => {
      if (check(ctx, 'canBeAffected', x)) return true;
      const key = 'unaffected:' + x;
      if (typeof x === 'string' && ctx.nothing && ctx.state && !ctx.nothing.has(key)) {
        ctx.nothing.add(key);
        Board.note(ctx.state, { type: 'unaffected', source: ctx.resolving || null, on: x });
      }
      return false;
    });
  // ---- sets
  R('self', ctx => (ctx.self == null ? [] : [ctx.self]));
  R('it', ctx => (ctx.it == null ? [] : [ctx.it]));
  // it = the current object; outer = the it of the all / filter / any around this one (Patch70)
  const each = (ctx, x) =>
    Engine.withFields(ctx, { it: x, outers: (ctx.outers || []).concat([ctx.it == null ? null : ctx.it]) });
  R('outerIt', ctx => {
    const o = ctx.outers && ctx.outers[ctx.outers.length - 1];
    return o == null ? [] : [o];
  });
  // union(set ..): every object of the sets, each once, in order (Patch70)
  R('union', (ctx, a) => [...new Set(a.flatMap(x => set(ctx, x)))]);
  // shuffled(set): the same objects in a random order (seeded rng; owner 2026-12-14: with move(.., deckBottom), the Tearlaments
  // fusion's random deck-bottom order)
  R('shuffled', (ctx, a) => {
    const out = set(ctx, a[0]).slice();
    if (!ctx.state) return out;
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Board.random(ctx.state) * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  });
  // randomOf(set, n) (owner 2026-12-22): n random objects of the set, seeded like shuffled
  R('randomOf', (ctx, a) => {
    const from = set(ctx, a[0]).slice(),
      n = Math.max(0, Math.floor(Engine.num(ctx.ev(a[1])))),
      out = [];
    while (ctx.state && out.length < n && from.length)
      out.push(from.splice(Math.floor(Board.random(ctx.state) * from.length), 1)[0]);
    return out;
  });
  // rollDie(sides) (owner 2026-12-22, Number 7: Lucky Straight): 1 .. sides, seeded; both players read the roll in the log
  R('rollDie', (ctx, a) => {
    const st = ctx.state,
      sides = Math.floor(Engine.num(ctx.ev(a[0])));
    if (!st || sides < 1) return 0;
    const n = Math.floor(Board.random(st) * sides) + 1;
    Board.note(st, { type: 'roll', player: ctx.controller == null ? null : ctx.controller, n, sides });
    return n;
  });
  // remember(name, value) (owner 2026-12-22): the value worked out now, read with param(name) by the rest of this effect and by the
  // maps it leaves (an addMap keeps the parameters it was made with). Always 1, so a then goes on
  R('remember', (ctx, a) => {
    const v = ctx.ev(a[1]);
    ctx.params[ctx.ev(a[0])] = Array.isArray(v) ? v.slice() : v;
    return 1;
  });
  // noObjects: the empty set (owner 2026-12-15, Tearlaments Sulliek: a spellsOf map to it takes every spell away)
  R('noObjects', () => []);
  // except(a, b): the objects of a that are not in b (The Vine)
  R('except', (ctx, a) => {
    const b = set(ctx, a[1]);
    return set(ctx, a[0]).filter(x => !b.includes(x));
  });
  // intersect(a, b): the objects of a that are also in b (Widow Maker)
  R('intersect', (ctx, a) => {
    const b = set(ctx, a[1]);
    return set(ctx, a[0]).filter(x => b.includes(x));
  });
  R('filter', (ctx, a) =>
    set(ctx, a[0]).filter(x =>
      ctx.watch ? Known.each(ctx, c => each(c, x).ev(a[1])) : Engine.truthy(each(ctx, x).ev(a[1]))
    )
  );
  // all: "do" once per object; 1 if any run was truthy
  R('forEach', (ctx, a) => set(ctx, a[0]).reduce((k, x) => (Engine.truthy(each(ctx, x).ev(a[1])) ? 1 : k), 0));
  // ---- what a question says (owner 2026-12-12): pick, target, any and mode take an optional last text (never run), shown to the
  // chooser as it is. Without one the statement asking is worded (js/engine/text.js) for the chooser: when the foe of the controller
  // chooses, me / foe are swapped first, so "your GY" is the chooser's own
  const written = t => (typeof t === 'string' && t.trim() ? t.trim() : null);
  function swapped(t) {
    if (!Array.isArray(t) || typeof t[0] !== 'string') return t;
    const d = NodeCatalog.byId[t[0]];
    return t.map((x, i) => {
      if (!i) return x;
      const a = d && NodeCatalog.argAt(d, i);
      if (a && a.kind === 'enum') return x === 'me' ? 'foe' : x === 'foe' ? 'me' : x;
      return a && a.kind === 'lit' ? x : swapped(x);
    });
  }
  const contains = (t, node) => t === node || (Array.isArray(t) && t.some(x => contains(x, node)));
  function worded(ctx, p, tree) {
    if (typeof EngineText === 'undefined' || tree == null) return null;
    try {
      const flip = (p === 0 || p === 1) && (ctx.controller === 0 || ctx.controller === 1) && p !== ctx.controller;
      return EngineText.expr(flip ? swapped(tree) : tree, {
        pool: ctx.state && ctx.state.pool ? Object.values(ctx.state.pool) : [],
      });
    } catch (e) {
      return null;
    }
  }
  // the about of a pick / target question: its text, else the statement holding the node (the node alone when none holds it)
  const askAbout = (ctx, kind, node, text, p) => ({
    kind,
    prompt: written(text) || worded(ctx, p, ctx.stmt && contains(ctx.stmt, node) ? ctx.stmt : node) || null,
  });
  // nothing to work with at resolution (owner 2026-12-16: Scream Echoes found no Tearlaments Trap and the log said nothing): a pick /
  // any with no option, or declared targets that are all gone, leave an event for the log. ctx.nothing is set while a stack object
  // resolves (Stack.runCtx), shared by the whole spell: each node once
  // whether x's latest move was a cost paid while the stack object `so` was being put on the stack (its putting frame)
  function paidBy(st, x, so) {
    if (!st || so == null) return false;
    const ev = st.events;
    for (let i = ev.length - 1; i >= 0; i--) {
      const e = ev[i];
      if (e.type !== 'move' || e.what !== x) continue;
      if (e.by !== 'cost' || e.parent == null) return false;
      for (let j = i - 1; j >= 0; j--) if (ev[j].seq === e.parent) return ev[j].type === 'putting' && ev[j].what === so;
      return false;
    }
    return false;
  }
  function nothing(ctx, kind, node, more) {
    if (!ctx.nothing || ctx.nothing.has(node) || !ctx.state) return;
    ctx.nothing.add(node);
    Board.note(ctx.state, Object.assign({ type: 'foundNothing', kind, what: ctx.resolving || null }, more));
  }
  // need 'optional' (owner 2026-12-22, "up to 2"): the chooser may pick fewer than n, or none
  const pick = (ctx, w, from, n, node, text, need) => {
    const p = who(ctx, ctx.ev(w)),
      k = Math.floor(Engine.num(ctx.ev(n))),
      real = set(ctx, from),
      opts = ctx.secret ? offer(ctx, p, from, real) : real; // zones under a cloud are offered too: no option tells what one hides
    if (k > 0 && !opts.length) {
      // a written text is card text, public: both seats get it, in quotes (written from its owner's side, owner 2026-12-17);
      // generated wording is worded from each seat's side
      const wr = written(text),
        about = ctx.stmt && contains(ctx.stmt, node) ? ctx.stmt : node;
      nothing(ctx, 'pick', node, {
        player: p,
        quoted: !!wr,
        prompt: wr || worded(ctx, p, about) || null,
        prompt1: wr || worded(ctx, 1 - p, about) || null,
      });
    }
    return choose(ctx, p, opts, k, askAbout(ctx, 'pick', node, text, p), minOf(need));
  };
  // secretly(who, do) (owner 2026-12-22): the maps "do" puts on something are known to that player only, and what they pick in it is
  // not told to the other one, until the map is used
  R('secretly', (ctx, a) => {
    const by = who(ctx, ctx.ev(a[0]));
    return by === 0 || by === 1 ? Engine.withFields(ctx, { secret: { by, cands: [] } }).ev(a[1]) : 0;
  });
  R('pick', (ctx, a) => pick(ctx, a[0], a[1], a[2], ctx.node, a[3], a[4]));
  R('forPicked', (ctx, a) => {
    const node = ctx.node;
    return pick(ctx, a[0], a[1], a[2], node, a[4]).reduce((k, x) => (Engine.truthy(each(ctx, x).ev(a[3])) ? 1 : k), 0);
  });
  // ---- pickTotal(chooser, from, worth, atLeast, names, text) (owner 2026-12-22, Amduat Zenet): objects whose worth adds up to atLeast
  // or more while none of them could be left out (the total without the smallest one is below atLeast). Asked one object at a time,
  // each time only the objects that can still lead to such a pick; stopping early = nothing. An object worth 0 or less never counts.
  // canFinish: with total s and smallest worth m picked so far, is there a choice among the groups (one of each) that ends well?
  // For each smallest worth v the end may have: only objects worth v or more, a total of need .. need + v - 1
  function canFinish(s, m, need, groups) {
    if (s >= need) return s - m < need;
    const lows = [...new Set(groups.flat().filter(w => w < m))].concat(m === Infinity ? [] : [m]);
    return lows.some(v => {
      const top = need + v - 1;
      let sums = new Set([s]);
      for (const g of groups) {
        const next = new Set(sums);
        for (const t of sums) for (const w of g) if (w >= v && t + w <= top) next.add(t + w);
        sums = next;
      }
      return [...sums].some(t => t >= need);
    });
  }
  R('pickTotal', (ctx, a) => {
    const node = ctx.node,
      p = who(ctx, ctx.ev(a[0])),
      need = Math.ceil(Engine.num(ctx.ev(a[3]))),
      apart = ctx.ev(a[4]) === 'different',
      worth = new Map(),
      names = new Map();
    for (const x of new Set(set(ctx, a[1]))) {
      const w = Math.floor(Engine.num(each(ctx, x).ev(a[2])));
      if (w > 0) worth.set(x, w);
      if (apart) names.set(x, String(Engine.run(['name', ['$v', [x]]], { state: ctx.state })));
    }
    const out = [];
    let sum = 0,
      low = Infinity;
    while (sum < need) {
      const free = [...worth.keys()].filter(
          x => !out.includes(x) && !(apart && out.some(y => names.get(y) === names.get(x)))
        ),
        known = new Map(), // the answer is the same for the same name and worth
        opts = free.filter(x => {
          const key = worth.get(x) + (apart ? ':' + names.get(x) : '');
          if (!known.has(key)) {
            const by = new Map();
            for (const y of free)
              if (y !== x && !(apart && names.get(y) === names.get(x)))
                by.set(apart ? names.get(y) : y, (by.get(apart ? names.get(y) : y) || []).concat(worth.get(y)));
            known.set(key, canFinish(sum + worth.get(x), Math.min(low, worth.get(x)), need, [...by.values()]));
          }
          return known.get(key);
        });
      if (!opts.length) {
        nothing(ctx, 'pick', node, {
          player: p,
          quoted: !!written(a[5]),
          prompt: written(a[5]),
          prompt1: written(a[5]),
        });
        return [];
      }
      const about = askAbout(ctx, 'pick', node, a[5], p);
      about.prompt = (about.prompt || 'Choose') + ' (' + sum + ' of ' + need + ')';
      const [x] = choose(ctx, p, opts, 1, about, 0);
      if (x == null) return [];
      out.push(x);
      sum += worth.get(x);
      low = Math.min(low, worth.get(x));
    }
    return out;
  });
  const minOf = need => (need === 'optional' ? 0 : undefined);
  // target: declared on the stack = those still in "from" and legal; not declared (a test, a run without the stack) = chosen now
  R('target', (ctx, a) => {
    const node = ctx.node,
      from = legal(ctx, set(ctx, a[1]));
    if (ctx.targets && ctx.targets.has(node)) {
      const ids = ctx.targets.get(node),
        out = resolve(ctx, ids, from);
      if (ids.length && !out.length) {
        // a target this same spell's cost moved is not "gone" (owner 2026-12-17 playtest, Herald of Orange Light: the Fairy it sends
        // as its cost read "no longer there or no longer legal")
        const gone = ids.filter(id => !paidBy(ctx.state, id, ctx.resolving));
        if (gone.length) nothing(ctx, 'target', node, { gone });
      }
      return out;
    }
    const p = who(ctx, ctx.ev(a[0]));
    return resolve(
      ctx,
      choose(
        ctx,
        p,
        cloudOptions(ctx, p, from),
        Math.floor(Engine.num(ctx.ev(a[2]))),
        askAbout(ctx, 'target', node, a[4], p),
        minOf(a[3])
      ),
      from
    );
  });
  // ---- declare: every target node of the spell (params, condition, cost, effect; every branch), in tree order. Returns
  // {targets: Map(node -> ids), list: [{node, ids}]} for runSpell's ctx.targets, or null when a required target has no legal option
  // (the spell cannot be put on the stack). Dependent targets (owner 2026-12-10, Widow Maker): a parameter that is a target is set as
  // soon as it is chosen, so a later "from" (and the costs) can read it; the other params are run at resolution.
  // the target nodes of a spell, once each, in tree order (params, condition, cost, effect; every branch). modes (Map choose node
  // -> mode index): only the chosen mode of a decided choose is walked (an unchosen mode's targets are never asked)
  function nodesOf(spell, modes) {
    const nodes = [];
    const walk = t => {
      if (!Array.isArray(t)) return;
      if (t[0] === 'target' && !nodes.includes(t)) nodes.push(t);
      if (t[0] === 'choose' && modes && modes.has(t)) return walk(t[2 + modes.get(t)]);
      t.slice(1).forEach(walk);
    };
    for (const p of spell.params || []) walk(p.value);
    for (const k of ['cond', 'when']) walk(spell[k]);
    for (const k of ['cost', 'effect']) (spell[k] || []).forEach(walk);
    return nodes;
  }
  // the statement of a spell that holds a node (a param's value, the condition, a cost or an effect statement)
  const holder = (spell, node) =>
    [
      ...(spell.params || []).map(p => p.value),
      spell.cond,
      spell.when,
      ...(spell.cost || []),
      ...(spell.effect || []),
    ].find(t => contains(t, node)) || node;
  function declare(spell, opts) {
    const ctx = Object.assign({ params: {} }, opts);
    const c = Engine.ctx(ctx),
      targets = new Map(),
      list = [],
      named = new Map(
        (spell.params || []).filter(p => Array.isArray(p.value) && p.value[0] === 'target').map(p => [p.value, p.name])
      );
    c.params = Object.assign({}, c.params);
    c.targets = targets;
    for (const t of nodesOf(spell, ctx.modes)) {
      const p = who(c, c.ev(t[1])),
        // a spell never targets itself (owner 2026-12-17, Baronne de Fleur): the object being put on the stack is left out
        real = legal(c, set(c, t[2])).filter(x => x !== ctx.putting),
        from = offer(c, p, t[2], real),
        n = Math.floor(Engine.num(c.ev(t[3])));
      if (t[4] !== 'optional' && n > 0 && !from.length) return null;
      c.stmt = holder(spell, t);
      const ids = choose(c, p, from, n, askAbout(c, 'target', t, t[5], p), minOf(t[4]));
      targets.set(t, ids);
      list.push({ node: t, ids });
      if (named.has(t)) c.params[named.get(t)] = resolve(c, ids, real);
    }
    return { targets, list, params: c.params };
  }
  // what a chooser may target: the real options; with clouds about, everything they cannot rule out from what they see, so the
  // options never tell what a cloud hides (Infinity Wall's full column). A wrong guess is dropped at resolution
  function offer(c, p, tree, real) {
    if ((p !== 0 && p !== 1) || noClouds(c)) return real;
    const w = Known.watch(c, p, true),
      maybe = legal(c, set(w.ctx, tree));
    return cloudOptions(c, p, w.seen.any ? maybe : real, w.seen.board);
  }
  // ---- modes (gap decision 2, owner 2026-12-05): choose(who, mode ..) is settled when the spell is put on the stack. A mode is
  // mode(cond, do) (offered only when cond is truthy then) or a bare statement (always offered). Options are 'mode1' ..
  const modeOk = (ctx, m) => !(Array.isArray(m) && m[0] === 'mode') || Engine.truthy(ctx.ev(m[1]));
  // a mode whose condition fails only because of something its chooser cannot see is offered too, and does nothing (a dud)
  const modeOpen = (ctx, m, p) => modeOk(ctx, m) || ((p === 0 || p === 1) && Known.hidden(m[1], ctx, p));
  const modeDo = m => (Array.isArray(m) && m[0] === 'mode' ? m[2] : m);
  // ask the chooser one mode of a choose node now; -1 if none can be chosen
  function askMode(ctx, t) {
    const p = who(ctx, ctx.ev(t[1])),
      opts = t
        .slice(2)
        .map((m, i) => (modeOpen(ctx, m, p) ? 'mode' + (i + 1) : null))
        .filter(Boolean);
    if (!opts.length) return -1;
    // each offered mode as words: its written text (mode(cond, do, text)), else what it does, worded for the chooser
    const labels = {};
    for (const o of opts) {
      const m = t[1 + +o.slice(4)];
      labels[o] = (Array.isArray(m) && m[0] === 'mode' && written(m[3])) || worded(ctx, p, modeDo(m)) || o;
    }
    const [ans] = choose(ctx, p, opts, 1, { kind: 'mode', labels });
    return ans ? +ans.slice(4) - 1 : -1;
  }
  // the choose nodes of a spell decided in tree order (a choose inside an unchosen mode is skipped). given: stored indexes (the
  // stack object) = rebuild the map; none = ask. Returns {modes: Map, list: [index], duds: [node]} (givenDuds: their places in list) or null when a choose has no mode to offer
  function modes(spell, opts, given, givenDuds) {
    const c = Engine.ctx(Object.assign({ params: {} }, opts)),
      map = new Map(),
      list = [],
      duds = [];
    let bad = false;
    const walk = t => {
      if (bad || !Array.isArray(t)) return;
      if (t[0] === 'choose') {
        const i = given ? (given[list.length] == null ? -1 : given[list.length]) : askMode(c, t);
        list.push(i);
        if (i < 0) return (bad = !given);
        map.set(t, i);
        if (given ? (givenDuds || []).includes(list.length - 1) : !modeOk(c, t[2 + i]))
          duds.push({ node: t, at: list.length - 1 });
        return walk(t[2 + i]);
      }
      t.slice(1).forEach(walk);
    };
    for (const p of spell.params || []) walk(p.value);
    walk(spell.cond);
    for (const k of ['cost', 'effect']) (spell[k] || []).forEach(walk);
    return bad ? null : { modes: map, list, duds };
  }
  R('mode', (ctx, a) => ctx.ev(a[1])); // run on its own (outside a choose): just its statement
  R('choose', (ctx, a) => {
    const t = ctx.node,
      i = ctx.modes && ctx.modes.has(t) ? ctx.modes.get(t) : askMode(ctx, t); // not from the stack (a test): ask now
    const dud =
      ctx.modes && ctx.modes.has(t) ? (ctx.duds || []).some(d => d.node === t) : i >= 0 && !modeOk(ctx, a[1 + i]);
    return dud || i < 0 || i >= a.length - 1 ? 0 : ctx.ev(modeDo(a[1 + i]));
  });
  // chooseNow(chooser, mode ..) (owner 2026-12-22, Number 7: Lucky Straight): the same choice made when the effect gets there, so it
  // may depend on what happened before (a roll). Its modes must not hold a target (declared on the stack): pick instead
  R('chooseNow', (ctx, a) => {
    const i = askMode(ctx, ctx.node);
    return i < 0 || !modeOk(ctx, a[1 + i]) ? 0 : ctx.ev(modeDo(a[1 + i]));
  });
  // can p see x (a zone or a summon on the board; anything else: yes)
  const seen = (st, x, p) => noClouds(Engine.ctx({ state: st })) || sees(Engine.ctx({ state: st }), x, p);
  return { noClouds, sees: seen, declare, nodesOf, touch, choose, modes, worded, nothing };
})();
