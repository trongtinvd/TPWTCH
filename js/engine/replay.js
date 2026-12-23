// replay.js - engine: a game as data. A replay holds everything needed to play the game again without the code that made it
// (the fuzz harness, a bot, the UI): the source cards (loaded again through the loader), the load limits, the game config (the seed
// lives here: the rng is in the state), each player's deck list (in add order: deck[0] is drawn first) and the commands in order. The hash of the state
// at the end checks that the same commands still give the same game (an engine change that alters it shows as a mismatch).
// Plain JSON: write it to a file, read it back, play it in Node (node tests/run.js --replay=file.json) or, later, the replay viewer.
const Replay = (function () {
  // rep.think (optional, owner 2026-12-22): the bots' reasoning by command (EngineMatch.bot), shown only: no play or check reads it
  // version 2 (owner 2026-12-19): the avatar turn. A version 1 replay was played with the old turn (draw step, combat phase, End
  // turn), which is deleted: it cannot be played any more (the replay list marks it and refuses it)
  // version 3 (owner 2026-12-22): the nodes were renamed; the cards inside an older replay use the old names
  const FORMAT = 'tpwtch-replay',
    VERSION = 3;
  // ---- the hash of a state (owner 2026-12-22, before the C++ engine: another language must give the same digits). FNV-1a, 32 bits,
  // over the UTF-8 bytes of the state's canonical text, as 8 hex digits. Canonical text = JSON without spaces, the keys of every
  // object in the order of their characters (it was the order they were made in), a key without a value left out.
  // SKIP: what changes no play is not in it, at any depth: the frozen card data, the log's bookkeeping, the state version (it counts
  // changes, to know when a cached value is old) and the words of the log (a better wording is still the same game)
  const SKIP = new Set(
    ['pool', 'ver', 'cmdN', 'parent', 'frames', 'cmds', 'cmdAt'].concat([
      'text',
      'say',
      'prompt',
      'prompt1',
      'desc',
      'labels',
    ])
  );
  function canon(x) {
    if (Array.isArray(x)) return '[' + x.map(y => (y === undefined ? 'null' : canon(y))).join(',') + ']';
    if (!x || typeof x !== 'object') return JSON.stringify(x);
    const out = [];
    for (const k of Object.keys(x).sort())
      if (x[k] !== undefined && !SKIP.has(k)) out.push(JSON.stringify(k) + ':' + canon(x[k]));
    return '{' + out.join(',') + '}';
  }
  const FNV_START = 0x811c9dc5,
    hex = h => (h >>> 0).toString(16).padStart(8, '0');
  // fnv(text) = the 8 digits; fnv(text, from) goes on from the number of an earlier text and returns the number
  function fnv(text, from) {
    let h = from == null ? FNV_START : from;
    const byte = b => (h = Math.imul(h ^ b, 0x01000193));
    for (const ch of text) {
      const c = ch.codePointAt(0);
      if (c < 0x80) byte(c);
      else {
        const more = c < 0x800 ? 1 : c < 0x10000 ? 2 : 3; // the bytes after the first
        byte([0, 0xc0, 0xe0, 0xf0][more] | (c >> (6 * more)));
        for (let i = more - 1; i >= 0; i--) byte(0x80 | ((c >> (6 * i)) & 63));
      }
    }
    return from == null ? hex(h) : h;
  }
  const hash = st => fnv(canon(st));
  // ---- the hash after every command (the golden set, tests/golden.js; the C++ engine makes the same). The history only grows, so it is
  // hashed as a running value: fnv over the canonical text of each event followed by a line feed, continued from the event before.
  // The step hash = fnv over the canonical text of the state with that value (8 hex digits) in the place of the events.
  // A step back (cancel, back, a question that puts the state back) makes the events anew: whatever is not the same event is hashed again
  function hasher() {
    const seen = [], // the events hashed so far
      run = []; // the running value after each
    return {
      step(st) {
        const ev = st.events;
        let n = 0;
        while (n < seen.length && n < ev.length && seen[n] === ev[n]) n++;
        seen.length = run.length = n;
        for (; n < ev.length; n++) {
          seen.push(ev[n]);
          run.push(fnv(canon(ev[n]) + '\n', n ? run[n - 1] : FNV_START));
        }
        return hex(fnv(canon(Object.assign({}, st, { events: hex(n ? run[n - 1] : FNV_START) })), FNV_START));
      },
    };
  }
  // which kind of hash a sealed replay has (end.form); one without it was sealed with the old hash, which is not compared
  const FORM = 2;
  // o: {cards: source cards, cfg, decks: [[ids], [ids]], cmds: [{p, cmd}], limits?, meta?, types?: the type vocabularies the
  // cards were loaded with (kept so the replay plays the same after the files change; an old replay has none)}
  const make = o => ({
    format: FORMAT,
    version: VERSION,
    meta: o.meta || {},
    limits: o.limits || null,
    cfg: o.cfg || {},
    decks: o.decks,
    cards: o.cards,
    types: o.types || [],
    cmds: o.cmds || [],
  });
  function bad(rep) {
    if (!rep || rep.format !== FORMAT) return 'not a replay (format ' + (rep && rep.format) + ')';
    if (rep.version === 1)
      return 'made with the old rules (before the avatar update of 2026-12-19): it cannot be played any more';
    if (rep.version === 2) return 'made before the nodes were renamed (2026-12-22): it cannot be played any more';
    if (rep.version !== VERSION) return 'replay version ' + rep.version + ', this engine reads ' + VERSION;
    if (!Array.isArray(rep.cards) || !Array.isArray(rep.decks) || !Array.isArray(rep.cmds))
      return 'replay without cards, decks or cmds';
    return null;
  }
  const load = rep =>
    EngineLoader.load(rep.cards, Object.assign(rep.limits ? { limits: rep.limits } : {}, { types: rep.types || [] }));
  // the state before the first command. loaded: the loaded cards when the caller has them already (skips the loader)
  function setup(rep, loaded) {
    const why = bad(rep);
    if (why) throw new Error(why);
    if (!loaded) {
      const res = load(rep);
      if (res.errors.length) throw new Error('replay cards did not load: ' + res.errors.slice(0, 3).join('; '));
      loaded = res.cards;
    }
    const st = Board.newState(loaded, JSON.parse(JSON.stringify(rep.cfg)));
    // an Extra Deck Unit goes to the extra deck, everything else to the deck (bottom first)
    rep.decks.forEach((ids, p) =>
      ids.forEach(id =>
        Board.addCard(st, id, p, st.pool[id] && st.pool[id].frame === 'extraDeckUnit' ? 'extra' : 'deck')
      )
    );
    Turn.begin(st);
    return st;
  }
  // play the commands (all, or the first opts.upTo): {state, steps, problem: null | {step, cmd, why}}. Stops at the first command
  // refused or throwing (a fuzz failure replays up to the command that failed). opts.each(state): called after the setup and after
  // every command
  function play(rep, opts) {
    const st = setup(rep, opts && opts.loaded),
      n = Math.min(rep.cmds.length, opts && opts.upTo != null ? opts.upTo : Infinity),
      each = (opts && opts.each) || (() => {});
    each(st);
    for (let i = 0; i < n; i++) {
      const m = rep.cmds[i];
      let why;
      try {
        why = Turn.act(st, m.p, m.cmd);
      } catch (e) {
        why = 'threw: ' + ((e && e.message) || e);
      }
      if (why) return { state: st, steps: i, problem: { step: i, cmd: m, why } };
      each(st);
    }
    return { state: st, steps: n, problem: null };
  }
  // a debug trace (owner 2026-12-12): every command with the turn, step, priority and stack before it, then the events it made as
  // lines (js/engine/narrate.js, everything visible). node tests/run.js --trace=FILE prints it. {lines, problem}
  function trace(rep, opts) {
    const st = setup(rep, opts && opts.loaded),
      names = (rep.meta && rep.meta.names) || [],
      who = p => 'P' + (p + 1) + (names[p] ? ' ' + names[p] : ''),
      name = id => EngineNarrate.line(st, { type: 'resolve', what: id }, null).replace(/ resolves$/, ''),
      depth = new Map(), // seq -> how deep its frame is (owner 2026-12-17: the trace shows causes, each event under its frame)
      dbg = from =>
        st.events.slice(from).map(e => {
          const d = e.parent != null && depth.has(e.parent) ? depth.get(e.parent) + 1 : 0;
          depth.set(e.seq, d);
          return '    ' + '  '.repeat(d) + EngineNarrate.debug(st, e, null);
        }),
      lines = ['== setup', ...dbg(0)];
    let problem = null;
    for (let i = 0; i < rep.cmds.length; i++) {
      const m = rep.cmds[i],
        t = st.turn,
        from = st.events.length;
      lines.push(
        '#' +
          i +
          ' T' +
          t.n +
          ' ' +
          who(t.player) +
          ' ' +
          t.step +
          (t.window ? ' [stop ' + t.window.kind + ']' : '') +
          ' prio ' +
          who(t.priority) +
          ' | AP ' +
          Turn.ap(st, 0) +
          '/' +
          Turn.ap(st, 1) +
          (st.stack.length ? ' | stack (top first): ' + st.stack.map(name).join(', ') : '') +
          '\n  > ' +
          who(m.p) +
          ' ' +
          JSON.stringify(m.cmd)
      );
      // extra lines for this command (opts.note(i) -> lines): the bots' reasoning, worded outside the engine
      if (opts && opts.note) for (const l of opts.note(i)) lines.push('    ' + l);
      let why;
      try {
        why = Turn.act(st, m.p, m.cmd);
      } catch (e) {
        why = 'threw: ' + ((e && e.message) || e);
      }
      if (why) {
        lines.push('  REFUSED: ' + why);
        problem = { step: i, cmd: m, why };
        break;
      }
      for (const l of dbg(from)) lines.push(l);
    }
    return { lines, problem, state: st };
  }
  // play it and record the end on the replay (hash of the state, commands played, the first problem, the result); returns the replay
  function seal(rep, opts) {
    const r = play(rep, opts);
    rep.end = { steps: r.steps, form: FORM, hash: hash(r.state), problem: r.problem, result: r.state.result || null };
    return rep;
  }
  // play it again and compare with rep.end: null when it matches, else the reason
  function check(rep) {
    const why = bad(rep);
    if (why) return why;
    if (!rep.end) return 'replay has no end to compare';
    const r = play(rep),
      was = rep.end.problem;
    if (!!r.problem !== !!was || (was && r.problem.step !== was.step))
      return r.problem
        ? 'command ' + r.problem.step + ' ' + JSON.stringify(r.problem.cmd) + ': ' + r.problem.why
        : 'recorded problem at command ' + was.step + ' is gone';
    const won = canon(r.state.result || null),
      then = canon(rep.end.result || null);
    if (won !== then) return 'the result differs (' + won + ', recorded ' + then + ')';
    if (rep.end.form !== FORM) return null;
    const h = hash(r.state);
    return h === rep.end.hash ? null : 'end state differs (hash ' + h + ', recorded ' + rep.end.hash + ')';
  }
  return { FORMAT, VERSION, hash, hasher, canon, fnv, make, bad, load, setup, play, seal, check, trace };
})();
