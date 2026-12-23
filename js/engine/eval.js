// eval.js - engine: runs one expression tree (prefix order, nested arrays) by looking every node up in the dictionary.
// Docs/ARCHITECTURE.md "Card engine". Nodes evaluate their arguments only when they ask (ctx.ev), so Then / if / and stay lazy.
const Engine = (function () {
  // owner ruling 2026-12-05: capsule inlining and nested grants stop at 200 MB or 10 s, whichever comes first (configurable)
  // cmdMs (owner 2026-12-18): one command may run this long (EngineHost.send, a replay's limits.cmdMs overrides it); past it the
  // command is stopped as an engine error (refused, the game put back) instead of freezing the page
  const LIMITS = { bytes: 200 * 1024 * 1024, ms: 10000, cmdMs: 10000 };
  // the running timed command (timed): its end time; once past it every node throws the same error, so an error swallowed by a
  // value read does not let the run go on. The clock is read every 256 nodes
  let deadline = 0,
    ticks = 0,
    expired = null,
    limitMs = 0;
  function timed(ms, fn) {
    const was = { deadline, ticks, expired, limitMs };
    deadline = Date.now() + ms;
    ticks = 0;
    expired = null;
    limitMs = ms;
    try {
      return fn();
    } finally {
      ({ deadline, ticks, expired, limitMs } = was);
    }
  }
  // 0, empty, '' and an empty set are falsy
  const truthy = v => (Array.isArray(v) ? v.length > 0 : !!v);
  // a value as a number: a set counts its objects; anything else that is not a finite number is 0
  const num = v => (Array.isArray(v) ? v.length : typeof v === 'number' && isFinite(v) ? v : 0);
  // types compare in small letters: A to Z only, so every language the engine is written in gives the same (owner 2026-12-23, C++)
  const lower = x => String(x).replace(/[A-Z]/g, c => c.toLowerCase());
  function ev(ctx, tree) {
    if (deadline && (expired || ((++ticks & 255) === 0 && Date.now() > deadline)))
      throw (expired = expired || new Error('time limit: the command ran longer than ' + limitMs / 1000 + ' s'));
    if (tree == null) return null;
    if (!Array.isArray(tree)) return tree; // an inline enum / literal argument
    const f = Dict.need(ctx.dict, tree[0]),
      outer = ctx.node;
    ctx.node = tree; // the node being run (target looks up its declared choice by it)
    try {
      const out = f(ctx, tree.slice(1));
      if (ctx.watch) ctx.watch.note(tree, out, ctx); // does it read something hidden? (js/engine/known.js)
      return out;
    } finally {
      ctx.node = outer;
    }
  }
  function bind(ctx) {
    ctx.ev = t => ev(ctx, t);
    return ctx;
  }
  // no dict given: the game dictionary of the state (board passives and map statuses, js/engine/stats.js), else the base
  const makeCtx = ctx => {
    const c = Object.assign({ params: {}, state: null }, ctx, { ev: null });
    if (!c.dict) c.dict = c.state && typeof Stats !== 'undefined' ? Stats.live(c.state) : Dict.BASE;
    return bind(c);
  };
  // the same run with another dictionary (a map node)
  const withDict = (ctx, dict) => bind(Object.assign({}, ctx, { dict }));
  // the same run with other fields (all / filter: it = the current object)
  const withFields = (ctx, fields) => bind(Object.assign({}, ctx, fields));
  // ctx.stmt: the statement being run (a question words it when its node has no written text, js/engine/targets.js)
  const run = (tree, ctx) => {
    const c = makeCtx(ctx);
    if (c.stmt === undefined) c.stmt = tree;
    return ev(c, tree);
  };
  // a spell: its parameters in order (a later one may read an earlier one), then each statement top to bottom
  function runSpell(spell, ctx) {
    const c = makeCtx(ctx);
    c.params = Object.assign({}, c.params);
    // one run of a spell: what its nodes tell each other (materials -> move -> castCards, js/engine/nodes/fusion.js)
    if (!c.job) c.job = { id: c.state && c.state.seq, materials: {} };
    for (const p of spell.params || [])
      c.params[p.name] = p.value == null ? null : ((c.stmt = p.value), ev(c, p.value));
    return { results: (spell.effect || []).map(t => ((c.stmt = t), ev(c, t))), params: c.params };
  }
  // Engine.call: how combat, targeting, the UI and the bot ask a value (values as arguments, not trees).
  // Cached per state version (rule 8); a value asked again while it is being worked out returns the base meaning (rule 7).
  const caches = new WeakMap(),
    working = [];
  function call(ctx, name, values) {
    const c = makeCtx(ctx),
      key = name + JSON.stringify(values || []),
      args = (values || []).map(v => ['$v', v]);
    if (working.some(w => w.dict === c.dict && w.key === key)) {
      const base = Dict.baseLookup(c.dict, name);
      if (!base) throw new Error('unknown node ' + name);
      return base(c, args);
    }
    let byDict = null;
    if (c.state) {
      let cache = caches.get(c.state);
      if (!cache || cache.ver !== c.state.ver) caches.set(c.state, (cache = { ver: c.state.ver, byDict: new Map() }));
      if (!cache.byDict.has(c.dict)) cache.byDict.set(c.dict, new Map());
      byDict = cache.byDict.get(c.dict);
      if (byDict.has(key)) return byDict.get(key);
    }
    working.push({ dict: c.dict, key });
    try {
      const out = Dict.need(c.dict, name)(c, args);
      if (byDict) byDict.set(key, out);
      return out;
    } finally {
      working.pop();
    }
  }
  return { LIMITS, timed, truthy, num, lower, run, runSpell, call, value: ev, withDict, withFields, ctx: makeCtx };
})();
Dict.register('$v', (ctx, a) => a[0]); // internal: a value passed by Engine.call
