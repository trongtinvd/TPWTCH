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
  // a game in the middle (a random game that ended early is tried again on the next seed: the fuzz cards change with the nodes)
  const mid = seed => {
    for (let k = seed; ; k++) {
      const h = EngineHost.fuzz(k),
        r = Fuzz.rng(k + 11);
      for (let i = 0; i < 40 && h.waitingFor() != null; i++) h.randomStep(h.waitingFor(), r);
      if (h.waitingFor() != null && h.actions(h.waitingFor()).length) return { h, r };
    }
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
// R3 (owner 2026-12-18): a bot command that throws is left out for another legal one; every one throwing = the bot stops with an
// error instead of freezing
Tests.add('engine-rollback-bot', () => {
  const { check, eq } = Tests.ctx;
  // Turn.act throws on the live game (not on the rebuild's new state): n times, or always (n = Infinity)
  const breakLive = (h, n) => {
    const real = Turn.act;
    let left = n;
    Turn.act = (st, p, cmd) => {
      if (st === h.state && left > 0) {
        left--;
        throw new Error('bot boom');
      }
      return real(st, p, cmd);
    };
    return () => (Turn.act = real);
  };
  const h = EngineHost.fuzz(5),
    r = Fuzz.rng(3);
  // on to a step where the waiting seat has two legal commands or more (one to throw, another to play)
  const legal = () =>
    Fuzz.candidates(h.state, h.waitingFor(), Fuzz.rng(1)).filter(c => !Turn.why(h.state, h.waitingFor(), c)).length;
  for (let i = 0; i < 25 || (i < 200 && legal() < 2); i++) h.randomStep(h.waitingFor(), r);
  eq('bot: (a step with a choice of commands)', legal() >= 2, true);
  const cmds = h.rep.cmds.length,
    hash = Replay.hash(h.state);
  let undo = breakLive(h, 1);
  const got = h.randomStep(h.waitingFor(), r);
  undo();
  check('bot: a command that threw is left out, another one is played', !!got);
  eq('bot: ... one command recorded, one error kept', [h.rep.cmds.length, h.errors.length], [cmds + 1, 1]);
  eq('bot: ... the game still replays to the same end', Replay.check(h.replay()), null);
  const cmds2 = h.rep.cmds.length,
    hash2 = Replay.hash(h.state),
    errs = h.errors.length;
  undo = breakLive(h, Infinity);
  const none = h.randomStep(h.waitingFor(), r);
  undo();
  eq('bot: every command throwing = no command played', [none, h.rep.cmds.length], [null, cmds2]);
  check('bot: ... each try is kept as an error', h.errors.length > errs);
  eq('bot: ... and the game is as it was', Replay.hash(h.state), hash2);
  check('bot: (the first rollback left the game playable)', hash !== hash2);

  // the manager: a bot seat whose every command throws stops; the human seat is told
  const hm = EngineHost.fuzz(11);
  const g = EngineManager.create({ host: hm, bots: [hm.waitingFor()], rng: Fuzz.rng(2) }),
    human = 1 - hm.waitingFor(),
    out = [];
  g.attach(human, t => out.push(JSON.parse(t)));
  g.receive(human, { t: 'hello', id: 1 });
  out.length = 0;
  undo = breakLive(hm, Infinity);
  const stepped = g.botStep();
  undo();
  eq('bot: the manager bot step fails', stepped, false);
  eq('bot: ... the bot is no longer due (it does not try again)', g.botDue(), false);
  const msg = out.slice(-1)[0];
  eq('bot: ... the human seat is sent the state with the error botError', msg && msg.error, 'botError');
  check('bot: ... with the engine error entries in its log', msg && msg.log.some(e => e.bug === 'threw: bot boom'));
  eq(
    'bot: the client words it',
    EngineTableLogic.reason('botError'),
    'the bot hit an engine error on every action it tried and stopped; export the log to report it'
  );
});
// item 1 (owner 2026-12-18): a command that runs past the time limit (a loop inside one resolution would freeze the page, so the
// player could not report it) is stopped as an engine error, refused and the game put back. Engine.LIMITS.cmdMs (10 s), a replay's
// limits.cmdMs overrides it; replays and the fuzz harness play without it
Tests.add('engine-rollback-time', () => {
  const { check, eq } = Tests.ctx;
  const spin = () => {
    for (;;) Engine.run(['add', 1, 2], {});
  };
  eq('time: the default limit of a command is 10 s', Engine.LIMITS.cmdMs, 10000);
  let msg = null;
  try {
    Engine.timed(20, spin);
  } catch (e) {
    msg = e.message;
  }
  eq('time: a run past its limit is stopped', msg, 'time limit: the command ran longer than 0.02 s');
  eq('time: outside a timed run nothing is limited', Engine.run(['add', 1, 2], {}), 3);
  eq(
    'time: a run inside its limit returns its value',
    Engine.timed(1000, () => Engine.run(['add', 2, 2], {})),
    4
  );
  // an error swallowed inside the run does not let it go on: the next node throws again
  let again = null;
  try {
    Engine.timed(20, () => {
      try {
        spin();
      } catch (e) {
        /* swallowed, as some value reads do */
      }
      Engine.run(['add', 1, 1], {});
    });
  } catch (e) {
    again = e.message;
  }
  check('time: an expired run keeps throwing after a swallowed error', /^time limit/.test(again || ''));

  // the host: the command is refused as an engine error, the game put back
  // (a random game may be over or at a question by then: the first seed with a command to play)
  let h = null;
  for (let seed = 7; !h || h.waitingFor() == null || !h.actions(h.waitingFor()).length; seed++) {
    h = EngineHost.fuzz(seed);
    const r = Fuzz.rng(4);
    for (let i = 0; i < 20 && h.waitingFor() != null; i++) h.randomStep(h.waitingFor(), r);
  }
  const hash = Replay.hash(h.state),
    cmds = h.rep.cmds.length,
    p = h.waitingFor(),
    cmd = h.actions(p)[0],
    real = Turn.act,
    was = Engine.LIMITS.cmdMs;
  Engine.LIMITS.cmdMs = 30;
  Turn.act = st => {
    Turn.act = real;
    st.turn.n += 50;
    spin();
  };
  let why;
  try {
    why = h.send(p, cmd);
  } finally {
    Turn.act = real;
    Engine.LIMITS.cmdMs = was;
  }
  eq('time: the host refuses it as an engine error', why, 'threw: time limit: the command ran longer than 0.03 s');
  eq('time: ... the game put back, nothing recorded', [Replay.hash(h.state), h.rep.cmds.length], [hash, cmds]);
  eq('time: ... the same command then plays', h.send(p, cmd), null);
  const h2 = EngineHost.fuzz(7, {});
  h2.rep.limits = Object.assign({}, h2.rep.limits, { cmdMs: 25 });
  Turn.act = () => {
    Turn.act = real;
    spin();
  };
  try {
    why = h2.send(h2.waitingFor(), h2.actions(h2.waitingFor())[0]);
  } finally {
    Turn.act = real;
  }
  eq(
    'time: a replay limits.cmdMs overrides the default',
    why,
    'threw: time limit: the command ran longer than 0.025 s'
  );
});
