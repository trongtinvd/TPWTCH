// loader.js - engine: loads a card pool. Validates every card (js/dev/node-catalog.js), refuses duplicate ids, and inlines
// every capsule (Docs/CARD_DATA.md "Capsules"), so the engine and the log only see flat spells. The result is frozen.
// A capsule copies the capsuled card's default spell: its parameters become parameters of the outer spell, renamed
// "<id>#<n>.<name>" (n counts the capsules of the outer spell), so each copy has its own; an arg sets one, an unpassed one keeps
// the capsuled spell's own value (or stays empty). One statement is inlined as itself, several as one Combine. The capsuled
// spell's condition and cost are not part of it (only its effect runs).
const EngineLoader = (function () {
  const COMBINE_MAX = NodeCatalog.COMBINE_MAX;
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
  // every param(name) of a declared name becomes param(prefix + name)
  function rename(tree, names, prefix) {
    if (!Array.isArray(tree)) return tree;
    if (tree[0] === 'param' && names.includes(tree[1])) return ['param', prefix + tree[1]];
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
      if (tree[0] !== 'capsule') return tree.map((x, i) => (i === 0 ? x : inl(x, path, st)));
      const id = tree[1];
      if (path.includes(id)) loadError('capsule cycle ' + path.concat(id).join(' -> '));
      const target = valid[id];
      if (!target) loadError('capsule of unknown card ' + id);
      const spell = target.defaultSpell,
        declared = (spell.params || []).map(p => p.name),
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
          value: p.name in passed ? passed[p.name] : inl(rename(clone(p.value), declared, prefix), inner, st),
        });
      const body = (spell.effect || []).map(x => inl(rename(clone(x), declared, prefix), inner, st));
      if (body.length > COMBINE_MAX) loadError('capsule ' + id + ' has more than ' + COMBINE_MAX + ' statements');
      return limitCheck(body.length === 1 ? body[0] : ['Combine'].concat(body));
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
