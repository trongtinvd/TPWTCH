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
  function choose(ctx, chooser, options, n) {
    if (n <= 0) return [];
    if (options.length <= n || !ctx.choose) return options.slice(0, n);
    return [...new Set(ctx.choose(chooser, options, n) || [])].filter(x => options.includes(x)).slice(0, n);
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
  // the target nodes of a spell, once each, in tree order (params, condition, cost, effect; every branch)
  function nodesOf(spell) {
    const nodes = [];
    const walk = t => {
      if (!Array.isArray(t)) return;
      if (t[0] === 'target' && !nodes.includes(t)) nodes.push(t);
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
    for (const t of nodesOf(spell)) {
      const from = legal(c, set(c, t[2])),
        n = Math.floor(Engine.num(c.ev(t[3])));
      if (t[4] !== 'optional' && n > 0 && !from.length) return null;
      const ids = choose(c, who(c, c.ev(t[1])), from, n);
      targets.set(t, ids);
      list.push({ node: t, ids });
    }
    return { targets, list };
  }
  return { declare, nodesOf, touch, choose };
})();
