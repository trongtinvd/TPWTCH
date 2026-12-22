// engine-replay.js - js/engine/replay.js: a game as data (source cards, limits, config, decks, commands) that plays again in Node
// without the code that made it, checked by the hash of the end state. Export from the fuzz harness:
// node tests/run.js --fuzz=1 --seed=N --export=DIR ; play one again: node tests/run.js --replay=FILE
Tests.add('engine-replay', () => {
  const { check, eq } = Tests.ctx;
  const g = Fuzz.game(4, { steps: 60 }); // seed 4 since the check node joined the fuzz (seed 3 ends after 6 commands)
  check('replay: a fuzz game runs', g.ok, g.problem);
  const rep = JSON.parse(JSON.stringify(g.replay)); // through a file: plain JSON
  eq('replay: format and version', [rep.format, rep.version], [Replay.FORMAT, Replay.VERSION]);
  eq('replay: holds every command', rep.cmds.length, g.steps);
  eq(
    'replay: two decks',
    rep.decks.map(d => d.length),
    [15, 15]
  );
  eq('replay: seed and kind in meta', [rep.meta.kind, rep.meta.seed], ['fuzz', 4]);
  eq('replay: sealed end', [rep.end.steps, rep.end.problem], [g.steps, null]);
  eq('replay: plays again from its own cards (loader, no fuzz code)', Replay.check(rep), null);
  const r = Replay.play(rep, { upTo: 10 });
  eq('replay: upTo stops after that many commands', [r.steps, r.problem], [10, null]);
  const cut = JSON.parse(JSON.stringify(rep));
  cut.cmds.pop();
  check('replay: a changed command list no longer matches', /differs/.test(Replay.check(cut) || ''), Replay.check(cut));
  const other = JSON.parse(JSON.stringify(rep));
  other.cfg.seed = (other.cfg.seed || 0) + 1;
  check('replay: another seed no longer matches', !!Replay.check(other));
  const wrong = JSON.parse(JSON.stringify(rep));
  wrong.cmds.push({ p: 1 - rep.cmds[rep.cmds.length - 1].p, cmd: { t: 'nonsense' } });
  check(
    'replay: a refused command is reported with its index',
    /^command \d+/.test(Replay.check(wrong) || ''),
    Replay.check(wrong)
  );
  const tr = Replay.trace(rep);
  check(
    'trace: one header per command with turn, step, priority and AP, then its event lines (owner 2026-12-12)',
    !tr.problem &&
      tr.lines.filter(l => /^#\d+ T\d+ P\d .* prio P\d \| AP \d+\/\d+/.test(l)).length === rep.cmds.length &&
      tr.lines.some(l => /^    /.test(l)),
    tr.lines.slice(0, 4).join(' / ')
  );
  eq('replay: not a replay', Replay.bad({ format: 'x' }), 'not a replay (format x)');
  eq(
    'replay: newer version refused',
    Replay.bad(Object.assign({}, rep, { version: 99 })),
    'replay version 99, this engine reads ' + Replay.VERSION
  );
  eq(
    'replay: hash is 8 hex digits and stable',
    [/^[0-9a-f]{8}$/.test(rep.end.hash), Replay.hash(Replay.play(rep).state)],
    [true, rep.end.hash]
  );

  // ---- the hash reads what the game is, not how it was made (before the C++ engine, owner 2026-12-22)
  const st = Replay.play(rep).state;
  const turned = x => {
    if (Array.isArray(x)) return x.map(turned);
    if (!x || typeof x !== 'object') return x;
    return Object.fromEntries(
      Object.keys(x)
        .reverse()
        .map(k => [k, turned(x[k])])
    );
  };
  const same = turned(Object.assign({}, st, { pool: null })),
    h0 = Replay.hash(st);
  check(
    'hash: the copy really has another key order',
    JSON.stringify(same) !== JSON.stringify(Object.assign({}, st, { pool: null }))
  );
  eq('hash: the order of the keys does not matter', Replay.hash(same), h0);
  const but = f => {
    const c = JSON.parse(JSON.stringify(same));
    f(c);
    return Replay.hash(c);
  };
  eq(
    'hash: the state version counter is left out',
    but(c => (c.ver += 5)),
    h0
  );
  eq(
    'hash: the words of the log are left out',
    but(c => Object.assign(c.events[0], { text: 'a', say: ['b'], prompt: 'c', prompt1: 'd', desc: 'e' })),
    h0
  );
  eq('hash: a key without a value is no key', Replay.hash(Object.assign({}, same, { none: undefined })), h0);
  check('hash: a change of life counts', but(c => (c.players[0].life -= 1)) !== h0);
  check('hash: the order of a deck counts', st.deck[0].length > 1 && but(c => c.deck[0].reverse()) !== h0);
  check('hash: the random generator counts', but(c => (c.rng += 1)) !== h0);
  // the written form, so another language can give the same digits: keys in order, no spaces, FNV-1a over the UTF-8 bytes
  eq(
    'hash: the form',
    Replay.canon({ b: [1, null, true], a: { d: 'é"', c: -2 }, ver: 3 }),
    '{"a":{"c":-2,"d":"é\\""},"b":[1,null,true]}'
  );
  eq('hash: known digits', [Replay.fnv(''), Replay.fnv('a'), Replay.fnv('é')], ['811c9dc5', 'e40c292c', '1e9de8c1']);
  // a replay sealed before this has a hash of the old kind: its commands, problem and result are compared, the hash is not
  const old = JSON.parse(JSON.stringify(rep));
  delete old.end.form;
  old.end.hash = '00000000';
  eq('replay: an older hash is not compared', Replay.check(old), null);
  old.end.result = { winner: 1, why: 'life' };
  check('replay: ... but the result is', /result/.test(Replay.check(old) || ''), Replay.check(old));
});
