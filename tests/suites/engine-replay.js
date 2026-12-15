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
});
