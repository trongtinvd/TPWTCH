// replay.js - engine: a game as data. A replay holds everything needed to play the game again without the code that made it
// (the fuzz harness, a bot, the UI): the source cards (loaded again through the loader), the load limits, the game config (the seed
// lives here: the rng is in the state), each player's deck list (in add order: deck[0] is drawn first) and the commands in order. The hash of the state
// at the end checks that the same commands still give the same game (an engine change that alters it shows as a mismatch).
// Plain JSON: write it to a file, read it back, play it in Node (node tests/run.js --replay=file.json) or, later, the replay viewer.
const Replay = (function () {
  // rep.think (optional, owner 2026-12-22): the bots' reasoning by command (EngineMatch.bot), shown only: no play or check reads it
  // version 2 (owner 2026-12-19): the avatar turn. A version 1 replay was played with the old turn (draw step, combat phase, End
  // turn), which is deleted: it cannot be played any more (the replay list marks it and refuses it)
  const FORMAT = 'tpwtch-replay',
    VERSION = 2;
  // FNV-1a 32-bit over the state as JSON (without the pool: the frozen card data), as 8 hex digits
  const SKIP = new Set(['cmdN', 'parent', 'frames', 'cmds', 'cmdAt']);
  function hash(st) {
    const pool = st.pool;
    st.pool = null;
    let s;
    try {
      // the log's bookkeeping (owner 2026-12-17: cmdN / parent on events, frames, the command count) is left out: it changes no play,
      // so older replays still match
      s = JSON.stringify(st, (k, v) => (SKIP.has(k) ? undefined : v));
    } finally {
      st.pool = pool;
    }
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
    return (h >>> 0).toString(16).padStart(8, '0');
  }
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
  // refused or throwing (a fuzz failure replays up to the command that failed).
  function play(rep, opts) {
    const st = setup(rep, opts && opts.loaded),
      n = Math.min(rep.cmds.length, opts && opts.upTo != null ? opts.upTo : Infinity);
    for (let i = 0; i < n; i++) {
      const m = rep.cmds[i];
      let why;
      try {
        why = Turn.act(st, m.p, m.cmd);
      } catch (e) {
        why = 'threw: ' + ((e && e.message) || e);
      }
      if (why) return { state: st, steps: i, problem: { step: i, cmd: m, why } };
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
    rep.end = { steps: r.steps, hash: hash(r.state), problem: r.problem, result: r.state.result || null };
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
    const h = hash(r.state);
    return h === rep.end.hash ? null : 'end state differs (hash ' + h + ', recorded ' + rep.end.hash + ')';
  }
  return { FORMAT, VERSION, hash, make, bad, load, setup, play, seal, check, trace };
})();
