// dict.js - card engine v2: the function dictionary and the map chain (Docs/ARCHITECTURE.md "Card engine v2", Docs/CARD_DATA.md
// "Engine functions and maps" rules 1-2). Every node id and every engine check is a name in a dictionary. A dictionary is never
// changed: a map makes a new one over the old (newest wins, B(A(base))).
const Dict = (function () {
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  // a base: {table: name -> (ctx, args) => value}. args are the raw subtrees; ctx.ev(arg) evaluates one
  const make = (table, parent) => Object.freeze({ table: Object.assign({}, table), parent: parent || null });
  // one map over an older dictionary. entry: {name, to} (point name to another node, looked up where the map is declared: rule 2)
  // or {name, fn(ctx, args, prev)} (prev = the older meaning of the name: rule 1)
  const extend = (dict, entry) =>
    Object.freeze({ parent: dict, entry: Object.freeze(Object.assign({ declaredIn: dict }, entry)) });
  // the implementation of a name in a dictionary, or null
  function lookup(dict, name) {
    for (let d = dict; d; d = d.parent) {
      if (d.live) return lookup(d.live(), name); // the game dictionary as it is now (js/engine/stats.js)
      if (d.table) {
        if (has(d.table, name)) return d.table[name];
        continue;
      }
      const e = d.entry;
      if (e.name !== name) continue;
      if (e.fn) {
        const older = d.parent;
        return (ctx, args) => e.fn(ctx, args, (c, a) => need(older, name)(c, a));
      }
      return lookup(e.declaredIn, e.to);
    }
    return name[0] === '$' && has(BASE_TABLE, name) ? BASE_TABLE[name] : null; // engine internals ($v) are in every dictionary
  }
  function need(dict, name) {
    const f = lookup(dict, name);
    if (!f) throw new Error('unknown node ' + name);
    return f;
  }
  // the meaning before any map (the base tables only): what a self-reading value returns (rule 7)
  function baseLookup(dict, name) {
    for (let d = dict; d; d = d.parent) {
      if (d.live) return baseLookup(d.live(), name);
      if (d.table && has(d.table, name)) return d.table[name];
    }
    return null;
  }
  const BASE_TABLE = {};
  const BASE = Object.freeze({ table: BASE_TABLE, parent: null });
  // the node files (js/engine/nodes/*.js) fill the base dictionary when they load
  const register = (name, fn) => {
    if (has(BASE_TABLE, name)) throw new Error('node registered twice: ' + name);
    BASE_TABLE[name] = fn;
  };
  return { make, extend, lookup, need, baseLookup, register, BASE };
})();
