// type-vocab.js - the type vocabularies (owner 2026-12-12): lists of names a card's types can take (species, jobs, titles ..),
// one file each in config/types/, listed in config/types/index.json (a web page cannot list a folder). The Card Builder suggests
// them while the dev types a card's type, together with the types the cards already use; a typed text in no list is fine too.
// A vocabulary is a tree: {format: label, version: 1, nodes: [[name, [aliases], parent index (-1: the root)], ..]}, a parent
// before its children (config/types/species.json). Aliases are other names to search by ("dog" finds Canis lupus familiaris);
// the name is what goes on the card. The engine does not read these files: a card's types are only its texts.
// rank() is the matcher, also used for the builder's pack suggestions. No DOM (load() fetches).
const TypeVocab = (function () {
  const DIR = 'godot/config/types/';
  let vocabs = [], // parsed files: {label, file, entries: [{name, aliases, parent}]}
    raws = [], // the same files as read (JSON): what the engine's loader and the replays take (js/engine/loader.js)
    problems = []; // 'file: reason' of the files that could not be read
  const listeners = [];
  // one file's JSON -> {label, file, entries}; a mistake throws 'file: reason'
  function parse(j, file) {
    const bad = why => {
      throw new Error(file + ': ' + why);
    };
    if (!j || typeof j !== 'object' || Array.isArray(j)) bad('not a vocabulary object');
    if (typeof j.format !== 'string' || !j.format.trim()) bad('no format');
    if (j.version !== 1) bad('unknown version ' + j.version);
    if (!Array.isArray(j.nodes)) bad('nodes must be a list');
    const seen = new Set(),
      entries = j.nodes.map((n, i) => {
        if (!Array.isArray(n) || typeof n[0] !== 'string' || !n[0].trim()) bad('node ' + i + ': no name');
        const [name, aliases, parent] = n,
          at = 'node ' + i + ' (' + name + '): ';
        if (!Array.isArray(aliases) || aliases.some(a => typeof a !== 'string'))
          bad(at + 'aliases must be a list of texts');
        if (!(Number.isInteger(parent) && parent >= -1 && parent < i)) bad(at + 'bad parent ' + parent);
        if (seen.has(name.toLowerCase())) bad('node ' + i + ': "' + name + '" is already a name');
        seen.add(name.toLowerCase());
        return { name, aliases: aliases.slice(), parent: parent < 0 ? null : j.nodes[parent][0] };
      });
    return { label: j.format, file, entries };
  }
  // the vocabularies to use: [{file?, data: the file's JSON}]; a broken one is skipped and named in problems()
  function set(files) {
    vocabs = [];
    raws = [];
    for (const f of files) {
      const name = f.file || (f.data && f.data.format) || 'vocabulary';
      try {
        vocabs.push(parse(f.data, name));
        raws.push(f.data);
      } catch (e) {
        problems.push(e.message);
      }
    }
    listeners.forEach(fn => fn());
  }
  // fetch every listed file once; a broken file is skipped (named in problems()), the others still count
  let loading = null;
  function load() {
    if (!loading)
      loading = fetch(DIR + 'index.json', { cache: 'no-cache' })
        .then(r => (r.ok ? r.json() : Promise.reject(new Error('index.json: ' + r.status))))
        .then(ix =>
          Promise.all(
            (ix.files || []).map(f =>
              fetch(DIR + f, { cache: 'no-cache' })
                .then(r => (r.ok ? r.json() : Promise.reject(new Error(r.status + ''))))
                .then(data => ({ file: f, data }))
                .catch(e => (problems.push(f + ': ' + ((e && e.message) || e)), null))
            )
          )
        )
        .then(list => set(list.filter(Boolean)))
        .catch(e => problems.push(String((e && e.message) || e)))
        .then(() => {
          if (problems.length) console.warn('[types] ' + problems.join('; '));
          return vocabs;
        });
    return loading;
  }
  // how well a query matches a text: 0 exact, 1 starts with it, 2 a word starts with it, 3 contains it; -1 no match
  function tier(q, text) {
    const t = text.toLowerCase();
    if (t === q) return 0;
    if (t.startsWith(q)) return 1;
    if (t.split(/[\s\-_,'()]+/).some(w => w.startsWith(q))) return 2;
    return t.includes(q) ? 3 : -1;
  }
  // items: texts or {value, aliases?, from?, parent?} -> the matches, best first: [{value, alias?, from?, parent?}]
  // the name counts a little more than an alias at the same tier; an empty query lists every item, sorted
  function rank(query, items, limit = Infinity) {
    const q = String(query || '')
        .trim()
        .toLowerCase(),
      out = [];
    for (const it of items) {
      const o = typeof it === 'string' ? { value: it } : it;
      if (!q) {
        out.push({ score: 0, o: { value: o.value, from: o.from, parent: o.parent } });
        continue;
      }
      let best = tier(q, o.value) * 2,
        alias = '';
      if (best < 0) best = Infinity;
      for (const a of o.aliases || []) {
        const t = tier(q, a);
        if (t >= 0 && t * 2 + 1 < best) ((best = t * 2 + 1), (alias = a));
      }
      if (best === Infinity) continue;
      const r = { value: o.value, from: o.from, parent: o.parent };
      if (alias) r.alias = alias;
      out.push({ score: best, o: r });
    }
    out.sort((a, b) => a.score - b.score || a.o.value.localeCompare(b.o.value));
    return out.slice(0, limit).map(x => {
      for (const k of ['from', 'parent']) if (x.o[k] == null) delete x.o[k];
      return x.o;
    });
  }
  // a card's type suggestions: o.used = the types the cards use (ranked first and marked 'in use'), o.have = the card's own
  // types (left out); an empty query lists the used types only (a vocabulary is too long to list)
  function suggest(query, o = {}) {
    const have = new Set((o.have || []).map(x => x.toLowerCase())),
      used = [...new Set(o.used || [])].filter(t => !have.has(t.toLowerCase())),
      limit = o.limit || 30,
      first = rank(
        query,
        used.map(t => ({ value: t, from: 'in use' })),
        limit
      );
    if (!String(query || '').trim()) return first;
    const taken = new Set(first.map(x => x.value.toLowerCase()));
    for (const t of have) taken.add(t);
    const rest = rank(
      query,
      vocabs.flatMap(v => v.entries.map(e => ({ value: e.name, aliases: e.aliases, from: v.label, parent: e.parent }))),
      limit + taken.size
    ).filter(x => !taken.has(x.value.toLowerCase()));
    return first.concat(rest).slice(0, limit);
  }
  return {
    DIR,
    parse,
    set,
    load,
    rank,
    suggest,
    all: () => vocabs,
    raw: () => raws.slice(),
    onChange: fn => listeners.push(fn),
    problems: () => problems.slice(),
  };
})();
