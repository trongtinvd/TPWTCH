// engine-rollback.js - js/game/engine-host.js send (owner 2026-12-18, Phase 1 cleanup): a command that throws in the middle is
// refused and the game is put back by playing the recorded commands again (R1: no copy of the state per command); the manager
// logs it as an engine error with the command, the seat and the message (R2).
Tests.add('engine-rollback', () => {
  const { check, eq } = Tests.ctx;
  // Turn.act changes the game, then throws, once; the next call (the rebuild, later commands) is the real one
  const breakOnce = (msg, also) => {
    const real = Turn.act;
    Turn.act = (st, p, cmd) => {
      Turn.act = real;
      st.turn.n += 100;
      st.events.push({ type: 'fake', seq: -1 });
      st.brokenByTest = true;
      if (also) also(st);
      throw new Error(msg);
    };
    return () => (Turn.act = real);
  };
  const mid = seed => {
    const h = EngineHost.fuzz(seed),
      r = Fuzz.rng(seed + 11);
    for (let i = 0; i < 40 && h.waitingFor() != null; i++) h.randomStep(h.waitingFor(), r);
    return { h, r };
  };
  const replayed = h => Replay.hash(Replay.play(JSON.parse(JSON.stringify(h.rep)), { loaded: h.state.pool }).state);

  // ---- the host
  const { h, r } = mid(6);
  const cmds = h.rep.cmds.length,
    hashBefore = Replay.hash(h.state),
    evBefore = h.state.events.length,
    turnBefore = h.state.turn.n,
    p = h.waitingFor(),
    cmd = h.actions(p)[0];
  let heard = 0;
  h.onSend(() => heard++);
  const undo = breakOnce('boom');
  const why = h.send(p, cmd);
  undo();
  eq('rollback: the throwing command is refused with its message', why, 'threw: boom');
  eq('rollback: ... not recorded, nobody told it was played', [h.rep.cmds.length, heard], [cmds, 0]);
  eq(
    'rollback: the game is as it was before the command',
    [Replay.hash(h.state), h.state.events.length, h.state.turn.n, h.state.brokenByTest],
    [hashBefore, evBefore, turnBefore, undefined]
  );
  eq('rollback: the game matches its replay again', Replay.hash(h.state), replayed(h));
  eq('rollback: the same seat still waits with the same actions', [h.waitingFor(), h.actions(p)[0]], [p, cmd]);
  eq('rollback: the same command now plays', h.send(p, cmd), null);
  for (let i = 0; i < 20 && h.waitingFor() != null; i++) h.randomStep(h.waitingFor(), r);
  eq('rollback: the game plays on and still replays to the same end', Replay.check(h.replay()), null);
  eq('rollback: the error is kept for the log', h.errors.slice(-1)[0], { n: cmds, p, cmd, why: 'threw: boom' });

  // ---- the manager: the sender is refused with the error, both logs keep an engine error entry
  const g = EngineManager.create({ host: mid(9).h, bots: [] }),
    out = [[], []];
  g.attach(0, t => out[0].push(JSON.parse(t)));
  g.attach(1, t => out[1].push(JSON.parse(t)));
  g.receive(0, { t: 'hello', id: 1 });
  g.receive(1, { t: 'hello', id: 1 });
  const w = g.waiting(),
    rev = g.rev(),
    c2 = g.host.actions(w)[0];
  out[0].length = out[1].length = 0;
  const undo2 = breakOnce('kaput');
  g.receive(w, { t: 'cmd', id: 7, rev, cmd: c2 });
  undo2();
  const ans = out[w][0];
  eq(
    'rollback: the sender is answered with the error, same version, and nobody else is sent a state',
    [out[w].length, ans.for, ans.error, ans.rev, out[1 - w].length],
    [1, 7, 'threw: kaput', rev, 0]
  );
  const bug = ans.log.slice(-1)[0];
  eq(
    'rollback: the sender log gets an engine error entry',
    [bug.bug, bug.p, bug.n, bug.cmd.t],
    ['threw: kaput', w, rev, c2.t]
  );
  const words = LogWords.entry(bug, w);
  check('rollback: ... its player line says it was refused and put back', /engine error/i.test(words.ev[0] || ''));
  check(
    'rollback: ... its debug line holds the message',
    words.debug.some(x => x.includes('threw: kaput'))
  );
  let hist = null;
  g.receive(1 - w, { t: 'history', id: 2 });
  hist = out[1 - w].slice(-1)[0].log;
  check(
    'rollback: the other seat log has it too (with the ids that seat may name)',
    hist.some(e => e.bug === 'threw: kaput')
  );
  g.receive(w, { t: 'cmd', id: 8, rev, cmd: c2 });
  const ok = out[w].slice(-1)[0];
  eq('rollback: the same command then plays', [ok.error, ok.rev], [undefined, rev + 1]);
  const after = ok.log.slice(-1)[0];
  check('rollback: its entry holds no event of the broken run', !after.events.some(e => e.type === 'fake'));
});
Tests.add('engine-rollback-words', () => {
  const { eq } = Tests.ctx;
  eq(
    'rollback: the client words an engine error refusal',
    EngineTableLogic.reason('threw: boom'),
    'an engine error (the game was put back; export the log to report it)'
  );
  eq('rollback: other codes are unchanged', EngineTableLogic.reason('ap'), 'not enough action points');
});
