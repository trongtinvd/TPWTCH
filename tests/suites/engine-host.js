// engine-host.js - js/game/engine-host.js: the new-engine game host. Commands in, seat views out, every accepted command recorded
// (the game is always a replay); random-card games from the fuzz pool.
Tests.add('engine-host', () => {
  const { check, eq } = Tests.ctx;
  const h = EngineHost.fuzz(4),
    r = Fuzz.rng(99);
  eq('host: starts with no commands', h.rep.cmds.length, 0);
  check('host: someone is waiting at the start', h.waitingFor() === 0 || h.waitingFor() === 1);
  eq('host: a refused command is not recorded', [!!h.send(h.waitingFor(), { t: 'nonsense' }), h.rep.cmds.length], [true, 0]);
  eq('host: a throwing command is refused, not thrown', /^threw|command|card/.test(h.send(0, { t: 'cast', card: {} }) || 'x'), true);
  let sent = 0,
    heard = 0,
    stuck = [];
  h.onSend(() => heard++);
  for (let i = 0; i < 150 && h.waitingFor() != null; i++) {
    const p = h.waitingFor();
    if (h.randomStep(p, r)) sent++;
    else if (!h.randomStep(1 - p, r)) stuck.push(i);
    else sent++;
  }
  eq('host: random steps never stuck', stuck, []);
  eq('host: every accepted command recorded and heard', [h.rep.cmds.length, heard], [sent, sent]);
  const rep = h.replay();
  eq('host: the game so far replays to the same end', Replay.check(JSON.parse(JSON.stringify(rep))), null);
  eq('host: the replay is a copy (the game goes on)', h.rep.end, undefined);
  const v = h.view(0);
  eq('host: view is the seat view', [v.seat, v.ver], [0, h.state.ver]);
  check('host: actions of the waiting player are legal', h.actions(h.waitingFor() || 0).every(c => !Turn.why(h.state, h.waitingFor() || 0, c)));
  eq('host: same seed, same cards and decks', JSON.stringify(EngineHost.fuzz(4).rep.decks), JSON.stringify(EngineHost.fuzz(4).rep.decks));
});
