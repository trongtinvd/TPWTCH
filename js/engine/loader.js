// loader.js - engine: loads a card pool. Validates every card (js/dev/node-catalog.js), refuses duplicate ids, and inlines
// every capsule (Docs/CARD_DATA.md "Capsules"), so the engine and the log only see flat spells. The result is frozen.
// A capsule copies the capsuled card's default spell: its parameters become parameters of the outer spell, renamed
// "<id>#<n>.<name>" (n counts the capsules of the outer spell), so each copy has its own; an arg sets one, an unpassed one keeps
// the capsuled spell's own value (or stays empty). One statement is inlined as itself, several as one combine. The capsuled
// spell's condition and cost are not part of it (only its effect runs).
const EngineLoader = (function () {
  const COMBINE_MAX = NodeCatalog.COMBINE_MAX;
  // does a tree use one of these nodes
  const reads = (t, ids) => Array.isArray(t) && (ids.includes(t[0]) || t.some((x, i) => i > 0 && reads(x, ids)));
  const asks = t => reads(t, ['target', 'pick', 'pickTotal', 'choose', 'chooseNow', 'mode', 'sayYes', 'readWhenPut']);
  function loadError(msg) {
    const e = new Error(msg);
    e.loadError = true;
    throw e;
  }
  const clone = x => JSON.parse(JSON.stringify(x));
  function deepFreeze(o) {
    if (o && typeof o === 'object' && !Object.isFrozen(o)) {
      Object.freeze(o);
      for (const k in o) deepFreeze(o[k]);
    }
    return o;
  }
  // every param(name) of a declared name becomes param(prefix + name), and so does the remember(name) that makes one
  function rename(tree, names, prefix) {
    if (!Array.isArray(tree)) return tree;
    if (tree[0] === 'param' && names.includes(tree[1])) return ['param', prefix + tree[1]];
    if (tree[0] === 'remember') return ['remember', prefix + tree[1], rename(tree[2], names, prefix)];
    return tree.map((x, i) => (i === 0 ? x : rename(x, names, prefix)));
  }
  // the type vocabularies (config/types/*.json, Docs/CARD_DATA.md "Type vocabularies") -> types => the words they answer to: a
  // type counts as itself, every other name of its entry (aliases) and every group above it (owner 2026-12-12: a Dog is a Mammal),
  // in each vocabulary that has it; all lowercase (hasType ignores case). A type in no vocabulary is only itself.
  function typeIndex(vocabs, errors) {
    const byWord = new Map(); // word -> [entry]; entry: {words, up: entry | null}
    for (const j of vocabs || []) {
      let v;
      try {
        v = TypeVocab.parse(j, (j && j.format) || 'vocabulary');
      } catch (e) {
        errors.push('types: ' + e.message);
        continue;
      }
      const at = new Map();
      for (const e of v.entries) {
        const entry = {
          words: [e.name].concat(e.aliases).map(w => w.toLowerCase()),
          up: e.parent ? at.get(e.parent) : null,
        };
        at.set(e.name, entry);
        for (const w of entry.words) byWord.set(w, (byWord.get(w) || []).concat([entry]));
      }
    }
    return types => {
      const out = new Set();
      for (const t of types || []) {
        out.add(t.toLowerCase());
        for (let e of byWord.get(t.toLowerCase()) || []) for (; e; e = e.up) e.words.forEach(w => out.add(w));
      }
      return [...out].sort();
    };
  }
  // cards: v2 card objects. opts.limits: {bytes, ms} (default Engine.LIMITS); opts.types: the type vocabularies (JSON objects as in
  // the files). Returns {cards: id -> frozen card (with typeKeys: the words its types answer to), errors: [text]}
  function load(cards, opts) {
    const limits = Object.assign({}, Engine.LIMITS, opts && opts.limits),
      deadline = Date.now() + limits.ms,
      errors = [],
      valid = {},
      seen = new Set();
    for (const c of cards) {
      const id = c && c.id;
      if (seen.has(id)) {
        errors.push(id + ': two cards have this id');
        continue;
      }
      seen.add(id);
      const bad = NodeCatalog.notReady(c); // a draft may have empty slots, a playable card may not
      if (bad.length) bad.forEach(e => errors.push(id + ': ' + e.msg));
      else valid[id] = c;
    }
    const limitCheck = tree => {
      if (Date.now() > deadline || JSON.stringify(tree).length > limits.bytes)
        loadError('capsule inlining past the limit (' + limits.bytes + ' bytes or ' + limits.ms + ' ms)');
      return tree;
    };
    // inline the capsules of one tree; path = the capsule ids above (cycle check); st = the outer spell ({n, extra params})
    function inl(tree, path, st) {
      if (!Array.isArray(tree)) return tree;
      if (tree[0] === 'check') return inlCheck(tree, path, st);
      if (tree[0] !== 'capsule') return tree.map((x, i) => (i === 0 ? x : inl(x, path, st)));
      const id = tree[1];
      if (path.includes(id)) loadError('capsule cycle ' + path.concat(id).join(' -> '));
      const target = valid[id];
      if (!target) loadError('capsule of unknown card ' + id);
      const spell = target.defaultSpell,
        declared = (spell.params || []).map(p => p.name),
        own = declared.concat(NodeCatalog.remembered(spell.effect)),
        passed = {};
      for (const a of tree.slice(2)) {
        if (!declared.includes(a[1])) loadError('capsule ' + id + ' has no parameter ' + a[1]);
        passed[a[1]] = inl(a[2], path, st); // an arg is read in the outer spell's scope
      }
      const prefix = id + '#' + ++st.n + '.',
        inner = path.concat(id);
      for (const p of spell.params || [])
        st.extra.push({
          name: prefix + p.name,
          value: p.name in passed ? passed[p.name] : inl(rename(clone(p.value), own, prefix), inner, st),
        });
      const body = (spell.effect || []).map(x => inl(rename(clone(x), own, prefix), inner, st));
      if (body.length > COMBINE_MAX) loadError('capsule ' + id + ' has more than ' + COMBINE_MAX + ' statements');
      return limitCheck(body.length === 1 ? body[0] : ['combine'].concat(body));
    }
    // check(id, args): a value capsule (owner 2026-12-15): the one statement of that card's default spell, a value that never changes
    // the game, put in place of the node. A parameter is replaced by the tree passed for it (read in the outer spell, where the
    // check stands: check("..", x = it) inside a filter reads each object), else by its own default value. No spell parameters are
    // made, so a check works anywhere a value does: conditions, trigger events, filters. Cycles are refused like capsules
    function inlCheck(tree, path, st) {
      const id = tree[1];
      if (path.includes(id)) loadError('capsule cycle ' + path.concat(id).join(' -> '));
      const target = valid[id];
      if (!target) loadError('check of unknown card ' + id);
      const spell = target.defaultSpell,
        params = spell.params || [],
        declared = params.map(p => p.name),
        body = spell.effect || [];
      if (body.length !== 1) loadError('check ' + id + ' must be one statement (a value)');
      const passed = {};
      for (const a of tree.slice(2)) {
        if (!declared.includes(a[1])) loadError('check ' + id + ' has no parameter ' + a[1]);
        passed[a[1]] = inl(a[2], path, st);
      }
      const impure = []
        .concat(NodeCatalog.checkPure(body[0], [], [], 'a check'))
        .concat(...params.map(p => NodeCatalog.checkPure(p.value, [], [], 'a check')));
      if (impure.length || [body[0]].concat(params.map(p => p.value)).some(t => asks(t)))
        loadError('check ' + id + ' must only read the game (no actions, no questions)');
      // a passed tree reading it / outer must not land inside a filter / all / any of the check (it would read the wrong object)
      const sub = (t, seen, inside) => {
        if (!Array.isArray(t)) return t;
        if (t[0] === 'param' && declared.includes(t[1])) {
          if (seen.includes(t[1])) loadError('check ' + id + ': parameter ' + t[1] + ' reads itself');
          if (t[1] in passed) {
            if (inside && reads(passed[t[1]], ['it', 'outerIt']))
              loadError('check ' + id + ': parameter ' + t[1] + ' is read inside a filter, pass it without it / outer');
            return clone(passed[t[1]]);
          }
          const p = params.find(x => x.name === t[1]);
          return p.value == null ? t : sub(clone(p.value), seen.concat(t[1]), inside);
        }
        const binds = ['filter', 'forEach', 'forPicked'].includes(t[0]);
        return t.map((x, i) => (i === 0 ? x : sub(x, seen, inside || (binds && i > 1))));
      };
      return limitCheck(inl(sub(clone(body[0]), [], false), path.concat(id), st));
    }
    function inlineSpell(s, id) {
      // one ordered parameter list: a parameter comes after every parameter its value reads (own ones first, in order, each
      // after the capsule parameters of its own value; then the capsule parameters of the condition, cost and effect)
      // a card's other spells may capsule its own default spell (owner 2026-12-12, Lightning Bolt's GY ability): only the
      // default spell is on the cycle path
      const st = { n: 0, extra: [] },
        path = s.kind === 'default' || !s.kind ? [id] : [];
      for (const p of s.params || []) {
        const value = inl(p.value, path, st);
        st.extra.push({ name: p.name, value });
      }
      for (const k of ['cond', 'when']) if (s[k] != null) s[k] = inl(s[k], path, st);
      for (const k of ['cost', 'effect']) if (Array.isArray(s[k])) s[k] = s[k].map(x => inl(x, path, st));
      if (Array.isArray(s.params) || st.extra.length) s.params = st.extra;
      limitCheck(s);
    }
    const out = {},
      keysOf = typeIndex(opts && opts.types, errors);
    for (const id in valid) {
      try {
        const c = clone(valid[id]);
        c.typeKeys = keysOf(c.types);
        for (const s of [c.defaultSpell].concat(c.activate || [], c.trigger || [], c.passive || [])) inlineSpell(s, id);
        out[id] = deepFreeze(c);
      } catch (e) {
        if (!e.loadError) throw e;
        errors.push(id + ': ' + e.message);
      }
    }
    return { cards: out, errors };
  }
  return { load };
})();
