// golden.js - the golden set (owner 2026-12-22): recorded games with the hash of the state after every command. The C++ engine must
// give the same hashes; the first one that differs names the game and the command. Made and checked by tests/run.js:
//   node tests/run.js --golden=DIR         makes the set in DIR (about 200 games; the old files there are replaced)
//   node tests/run.js --golden-check=DIR   plays every game of DIR again and compares every hash
// The set lives in engine-cpp/tests/golden (3.6 MB). A wanted rule change makes it anew; a check that fails without one is a bug.
// Files: pool.json {cards, types, commit?}: the real cards, once; golden-NNN.json: {name, replay, hashes, end}; index.json: the list.
// A game played with the real cards has no cards of its own: replay.cards = 'pool' (and types = 'pool').
const Golden = (function () {
  // ---- which engine functions ran (nodes and rules, by name): a set that never runs a node proves nothing about it
  const names = () => Object.keys(Dict.BASE.table);
  function watch(run) {
    const table = Dict.BASE.table,
      was = Object.assign({}, table),
      ran = new Set();
    for (const k of Object.keys(table))
      table[k] = Object.assign(function (...a) {
        ran.add(k);
        return was[k].apply(this, a);
      }, was[k]);
    try {
      run();
    } finally {
      Object.assign(table, was);
    }
    return ran;
  }

  // ---- the hash after the setup and after every command
  function hashes(rep, loaded) {
    const h = Replay.hasher(),
      out = [];
    const res = Replay.play(rep, { loaded, each: st => out.push(h.step(st)) });
    if (res.problem) throw new Error('command ' + res.problem.step + ': ' + res.problem.why);
    // an event changed after it was written would be missed by the running value: the whole history once more
    const all = Replay.hasher().step(res.state);
    if (all !== out[out.length - 1]) throw new Error('the history was changed after it was written');
    return {
      hashes: out,
      end: { result: res.state.result || null, turn: res.state.turn.n, hash: Replay.hash(res.state) },
    };
  }

  // ---- the games. Real cards: decks of 20 to 60 cards, every deck card in some deck, all four avatar pairs
  const AV = Fuzz.AVATARS;
  function realGame(i, bot) {
    const pl = EngineDecks.pool(),
      r = Fuzz.rng(7000 + i),
      size = [20, 30, 45, 60][i % 4];
    const main = pl.defs.filter(d => !d.extra).map(d => d.id),
      extra = pl.defs.filter(d => d.extra).map(d => d.id);
    // the cards in turn (i shifts the window), so none is left to luck
    const deck = p => ({
      cards: Array.from(
        { length: Math.min(size, main.length) },
        (_, k) => main[(k * 7 + i * 11 + p * 29) % main.length]
      ).filter((x, k, a) => a.indexOf(x) === k),
      extra: r.shuffle(extra).slice(0, EngineDecks.EXTRA),
      avatar: AV[(i >> p) & 1],
    });
    const h = EngineMatch.create({ mode: 'botbot', seed: 7000 + i, decks: [deck(0), deck(1)], shuffle: true });
    if (bot === 'greedy') {
      const seats = [EngineMatch.bot('greedy', i), EngineMatch.bot('greedy', i + 1)];
      EngineMatch.runBots(h, null, 120, seats);
    } else EngineMatch.runBots(h, Fuzz.rng(i), 400);
    const rep = h.replay();
    delete rep.think;
    return rep;
  }
  // random bots with the given cards on top of both decks (the opening hand), then others
  function leadGame(lead, i) {
    const pl = EngineDecks.pool(),
      r = Fuzz.rng(9000 + i),
      ids = r.shuffle(lead.map(c => c.id)),
      main = pl.defs.filter(d => !d.extra).map(d => d.id),
      extra = pl.defs.filter(d => d.extra).map(d => d.id),
      first = ids.filter(id => main.includes(id)).slice(0, 3);
    const deck = () => ({
      cards: first.concat(r.shuffle(main.filter(id => !first.includes(id))).slice(0, 40)),
      extra: ids
        .filter(id => extra.includes(id))
        .concat(extra.filter(id => !ids.includes(id)))
        .slice(0, EngineDecks.EXTRA),
      avatar: r.pick(AV),
    });
    const h = EngineMatch.create({ mode: 'botbot', seed: 9000 + i, decks: [deck(), deck()] });
    EngineMatch.runBots(h, Fuzz.rng(i), 300);
    const rep = h.replay();
    delete rep.think;
    return rep;
  }
  // make(o): o = {fuzz, random, greedy: how many games of each kind, each(entry, i)}: {games, ran, never}
  function make(o) {
    const pl = EngineDecks.pool(),
      ran = new Set();
    let n = 0;
    const add = (name, rep, real) => {
      let res;
      const loaded = real ? pl.cards : undefined;
      watch(() => (res = hashes(rep, loaded))).forEach(k => ran.add(k));
      const replay = Object.assign({}, rep, real ? { cards: 'pool', types: 'pool' } : null);
      o.each(Object.assign({ name, steps: rep.cmds.length, replay }, res), n++);
    };
    for (let i = 0; i < o.random; i++) add('real cards, random bots, ' + i, realGame(i, 'random'), true);
    for (let i = 0; i < o.greedy; i++) add('real cards, greedy bots, ' + i, realGame(1000 + i, 'greedy'), true);
    for (let i = 0; i < o.fuzz; i++) {
      const g = Fuzz.game(50000 + i);
      if (!g.ok) throw new Error('fuzz seed ' + g.seed + ': ' + g.problem);
      add('made-up cards, fuzz seed ' + g.seed, g.replay, false);
    }
    // the functions no game ran: games made for them, kept when they run one that is still missing. arg and capsule never run
    // (the loader writes them out), nor does attackSpeed (every avatar maps it)
    const uses = (cards, k) => cards.filter(c => JSON.stringify(c).includes('["' + k + '"'));
    const attempt = (name, k, build, real) => {
      let rep = null,
        got = new Set();
      try {
        rep = build();
        if (rep) got = watch(() => Replay.play(rep, { loaded: real ? pl.cards : undefined }));
      } catch (e) {
        return false; // a game that breaks is the fuzz's business
      }
      if (!got.has(k)) return false;
      add(name, rep, real);
      return true;
    };
    for (const k of names()) {
      if (ran.has(k)) continue;
      const by = uses(pl.source, k).filter(c => c.frame !== 'character' && !c.token);
      let done = false;
      for (let i = 0; i < 12 && by.length && !done; i++)
        done = attempt('real cards for ' + k + ', ' + i, k, () => leadGame(by, i), true);
      for (let i = 0, tries = 0; i < 1500 && tries < 15 && !done; i++) {
        const seed = 70000 + i;
        if (!uses(Fuzz.pool(Fuzz.rng(seed), 10).source || [], k).length) continue;
        tries++;
        done = attempt('made-up cards for ' + k + ', fuzz seed ' + seed, k, () => {
          const g = Fuzz.game(seed);
          return g.ok ? g.replay : null;
        });
      }
    }
    return {
      games: n,
      ran: [...ran].sort(),
      never: names()
        .filter(k => !ran.has(k))
        .sort(),
    };
  }
  // a fuzz game as an entry (--cpp-fuzz)
  function fuzzGame(seed) {
    const g = Fuzz.game(seed);
    if (!g.ok) return { problem: g.problem };
    return Object.assign({ name: 'made-up cards, fuzz seed ' + seed, replay: g.replay }, hashes(g.replay));
  }
  // check(entry, pool): null = every hash the same, else where it went wrong first
  function check(entry, pool) {
    const real = entry.replay.cards === 'pool',
      rep = Object.assign({}, entry.replay, real ? { cards: pool.cards, types: pool.types } : null);
    let out = [];
    const h = Replay.hasher();
    const res = Replay.play(rep, { loaded: real ? pool.loaded : undefined, each: st => out.push(h.step(st)) });
    const k = entry.hashes.findIndex((x, i) => x !== out[i]);
    const at = i => (i ? 'command ' + (i - 1) + ' ' + JSON.stringify(rep.cmds[i - 1]) : 'the setup');
    if (res.problem && (k < 0 || k > res.problem.step))
      return 'command ' + res.problem.step + ' ' + JSON.stringify(res.problem.cmd) + ' refused: ' + res.problem.why;
    if (k >= 0) return 'differs after ' + at(k);
    return Replay.hash(res.state) === entry.end.hash ? null : 'the end differs';
  }
  return { names, watch, hashes, make, check, fuzzGame };
})();
