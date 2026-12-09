// targets.js - card engine v2, stage 6 (Targeting): self, it, filter, all, any, pick, target and the engine checks legalTarget /
// affects (Docs/CARD_DATA.md "Sets & targets", "Engine functions"). Targets are declared when the spell is put on the stack
// (Targets.declare, Yu-Gi-Oh way) and checked again at resolution against their "from" set and legalTarget (owner 2026-12-05):
// illegal ones are dropped; a step left with nothing does nothing. Whether the rest runs is the card's flow (Then / Combine / if).
const Targets = (function () {
  const R = Dict.register;
  const set = (ctx, x) => {
    const v = ctx.ev(x);
    return Array.isArray(v) ? v : v == null || v === '' ? [] : [v];
  };
  const who = (ctx, w) => (w === 'me' ? ctx.controller : w === 'foe' ? 1 - ctx.controller : null);
  // pick n of the options; asked only on a real choice (ctx.choose: the UI, the bot or a test); answers outside the options dropped
  function choose(ctx, chooser, options, n, about) {
    if (n <= 0) return [];
    if (options.length <= n || !ctx.choose) return options.slice(0, n);
    return [...new Set(ctx.choose(chooser, options, n, about) || [])].filter(x => options.includes(x)).slice(0, n);
  }
  const check = (ctx, name, x) => Engine.truthy(Dict.need(ctx.dict, name)(ctx, [['$v', ctx.self || null], ['$v', x]]));
  const legal = (ctx, xs) => xs.filter(x => check(ctx, 'legalTarget', x));
  // ---- engine checks: base = 1 (shields come later, owner); maps change them (taunt, "can't be targeted", "unaffected")
  R('legalTarget', () => 1);
  R('affects', () => 1);
  // the objects / players of a set an effect may touch (every action that changes something uses it)
  const touch = (ctx, xs) => xs.filter(x => check(ctx, 'affects', x));
  // ---- sets
  R('self', ctx => (ctx.self == null ? [] : [ctx.self]));
  R('it', ctx => (ctx.it == null ? [] : [ctx.it]));
  // it = the current object; outer = the it of the all / filter / any around this one (Patch70)
  const each = (ctx, x) => Engine.withFields(ctx, { it: x, outers: (ctx.outers || []).concat([ctx.it == null ? null : ctx.it]) });
  R('outer', ctx => {
    const o = ctx.outers && ctx.outers[ctx.outers.length - 1];
    return o == null ? [] : [o];
  });
  // union(set ..): every object of the sets, each once, in order (Patch70)
  R('union', (ctx, a) => [...new Set(a.flatMap(x => set(ctx, x)))]);
  // except(a, b): the objects of a that are not in b (The Vine)
  R('except', (ctx, a) => {
    const b = set(ctx, a[1]);
    return set(ctx, a[0]).filter(x => !b.includes(x));
  });
  R('filter', (ctx, a) => set(ctx, a[0]).filter(x => Engine.truthy(each(ctx, x).ev(a[1]))));
  // all: "do" once per object; 1 if any run was truthy
  R('all', (ctx, a) => set(ctx, a[0]).reduce((k, x) => (Engine.truthy(each(ctx, x).ev(a[1])) ? 1 : k), 0));
  const pick = (ctx, w, from, n) => choose(ctx, who(ctx, ctx.ev(w)), set(ctx, from), Math.floor(Engine.num(ctx.ev(n))));
  R('pick', (ctx, a) => pick(ctx, a[0], a[1], a[2]));
  R('any', (ctx, a) => pick(ctx, a[0], a[1], a[2]).reduce((k, x) => (Engine.truthy(each(ctx, x).ev(a[3])) ? 1 : k), 0));
  // target: declared on the stack = those still in "from" and legal; not declared (a test, a run without the stack) = chosen now
  R('target', (ctx, a) => {
    const node = ctx.node,
      from = legal(ctx, set(ctx, a[1]));
    if (ctx.targets && ctx.targets.has(node)) return ctx.targets.get(node).filter(x => from.includes(x));
    return choose(ctx, who(ctx, ctx.ev(a[0])), from, Math.floor(Engine.num(ctx.ev(a[2]))));
  });
  // ---- declare: every target node of the spell (params, condition, cost, effect; every branch), in tree order. Returns
  // {targets: Map(node -> ids), list: [{node, ids}]} for runSpell's ctx.targets, or null when a required target has no legal option
  // (the spell cannot be put on the stack). A "from" is read before any param is set (params are run at resolution).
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
  function declare(spell, opts) {
    const ctx = Object.assign({ params: {} }, opts);
    const c = Engine.ctx(ctx),
      targets = new Map(),
      list = [];
    c.targets = targets;
    for (const t of nodesOf(spell, ctx.modes)) {
      const from = legal(c, set(c, t[2])),
        n = Math.floor(Engine.num(c.ev(t[3])));
      if (t[4] !== 'optional' && n > 0 && !from.length) return null;
      const ids = choose(c, who(c, c.ev(t[1])), from, n);
      targets.set(t, ids);
      list.push({ node: t, ids });
    }
    return { targets, list };
  }
  // ---- modes (gap decision 2, owner 2026-12-05): choose(who, mode ..) is settled when the spell is put on the stack. A mode is
  // mode(cond, do) (offered only when cond is truthy then) or a bare statement (always offered). Options are 'mode1' ..
  const modeOk = (ctx, m) => !(Array.isArray(m) && m[0] === 'mode') || Engine.truthy(ctx.ev(m[1]));
  const modeDo = m => (Array.isArray(m) && m[0] === 'mode' ? m[2] : m);
  // ask the chooser one mode of a choose node now; -1 if none can be chosen
  function askMode(ctx, t) {
    const opts = t.slice(2).map((m, i) => (modeOk(ctx, m) ? 'mode' + (i + 1) : null)).filter(Boolean);
    if (!opts.length) return -1;
    const [ans] = choose(ctx, who(ctx, ctx.ev(t[1])), opts, 1, { kind: 'mode' });
    return ans ? +ans.slice(4) - 1 : -1;
  }
  // the choose nodes of a spell decided in tree order (a choose inside an unchosen mode is skipped). given: stored indexes (the
  // stack object) = rebuild the map; none = ask. Returns {modes: Map, list: [index]} or null when a choose has no mode to offer
  function modes(spell, opts, given) {
    const c = Engine.ctx(Object.assign({ params: {} }, opts)),
      map = new Map(),
      list = [];
    let bad = false;
    const walk = t => {
      if (bad || !Array.isArray(t)) return;
      if (t[0] === 'choose') {
        const i = given ? (given[list.length] == null ? -1 : given[list.length]) : askMode(c, t);
        list.push(i);
        if (i < 0) return (bad = !given);
        map.set(t, i);
        return walk(t[2 + i]);
      }
      t.slice(1).forEach(walk);
    };
    for (const p of spell.params || []) walk(p.value);
    walk(spell.cond);
    for (const k of ['cost', 'effect']) (spell[k] || []).forEach(walk);
    return bad ? null : { modes: map, list };
  }
  R('mode', (ctx, a) => ctx.ev(a[1])); // run on its own (outside a choose): just its statement
  R('choose', (ctx, a) => {
    const t = ctx.node,
      i = ctx.modes && ctx.modes.has(t) ? ctx.modes.get(t) : askMode(ctx, t); // not from the stack (a test): ask now
    return i < 0 || i >= a.length - 1 ? 0 : ctx.ev(modeDo(a[1 + i]));
  });
  return { declare, nodesOf, touch, choose, modes };
})();
