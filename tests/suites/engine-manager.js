// engine-manager.js - js/game/engine-manager.js (the game manager: one game, JSON text to and from its clients, a log per seat,
// the bot seats) and js/game/engine-link.js (a client's end: the last state it was sent, one command out at a time).
Tests.add('engine-manager', () => {
  const W = (e, seat) => LogWords.entry(e, seat); // an entry's seat events in words (owner 2026-12-17: the client words its log)
  const { check, eq } = Tests.ctx;
  const make = (seed, bots) =>
    EngineManager.create({ host: EngineHost.fuzz(seed, { cfg: { life: 17 } }), bots, rng: Fuzz.rng(seed + 5) });
  // ---- hello, JSON text only
  const m = make(3, []),
    texts = [];
  m.attach(0, t => texts.push(t));
  m.receive(0, JSON.stringify({ t: 'hello', id: 1 }));
  eq('manager: a hello is answered once, as JSON text', [texts.length, typeof texts[0]], [1, 'string']);
  const h0 = JSON.parse(texts[0]);
  eq(
    'manager: the hello holds the seat, the version, the view and the game',
    [h0.t, h0.for, h0.full, h0.seat, h0.rev, h0.view.seat, h0.game.life, h0.game.names.length],
    ['state', 1, true, 0, 0, 0, 17, 2]
  );
  check('manager: a seat view, not the whole game (the other hand is stubs)', !h0.view.all);
  eq('manager: not JSON = error json', JSON.parse((m.receive(0, '{oops'), texts[texts.length - 1])).error, 'json');
  eq(
    'manager: an unknown request = error request',
    JSON.parse((m.receive(0, { t: 'what', id: 9 }), texts[texts.length - 1])).error,
    'request'
  );
  // ---- two links, commands
  const g = make(8, []),
    a = EngineLink.direct(g, 0),
    b = EngineLink.direct(g, 1),
    heard = [[], []];
  a.onMessage((msg, mine) => heard[0].push({ msg, mine }));
  b.onMessage((msg, mine) => heard[1].push({ msg, mine }));
  a.hello();
  b.hello();
  eq('link: the hello fills the link', [a.seat, b.seat, a.rev, a.waiting === g.waiting()], [0, 1, 0, true]);
  const w = g.waiting(),
    me = [a, b][w],
    foe = [a, b][1 - w];
  check('link: the seat that must act has its legal actions', me.actions.length > 0);
  eq('link: the other seat has none', foe.actions, []);
  heard[0].length = heard[1].length = 0;
  eq('link: a refused command answers its sender only', [me.send({ t: 'nonsense' }), heard[1 - w].length], [true, 0]);
  const ref = heard[w][0];
  check('link: ... with the error and the same version', ref.msg.error && ref.msg.rev === 0 && !!ref.mine);
  eq('link: ... and nothing is pending any more', me.pending, null);
  heard[0].length = heard[1].length = 0;
  const cmd = me.actions[0];
  me.send(cmd);
  eq('manager: an accepted command reaches both seats', [heard[0].length, heard[1].length, a.rev, b.rev], [1, 1, 1, 1]);
  check('manager: only its sender is told it was its request', !!heard[w][0].mine && !heard[1 - w][0].mine);
  eq('manager: both logs got it', [heard[0][0].msg.log.length, heard[1][0].msg.log.length], [1, 1]);
  eq('manager: the log names the player', heard[w][0].msg.log[0].p, w);
  // a command made on an old version is not sent again
  const stale = [a, b][g.waiting()],
    was = stale.rev;
  stale.rev = was - 1;
  heard[0].length = heard[1].length = 0;
  stale.send(stale.actions[0]);
  eq(
    'manager: an old version is refused (stale), nothing changes',
    [heard[stale.seat][0].msg.error, g.rev()],
    ['stale', was]
  );
  eq('link: ... and the link has the newest version again', stale.rev, was);
  // one command at a time
  const slow = EngineLink.create(() => {});
  eq(
    'link: a second command waits for the answer to the first',
    [slow.send({ t: 'pass' }), slow.send({ t: 'pass' })],
    [true, false]
  );
  // stops are a seat's own
  const sp = [a, b][g.waiting()];
  heard[0].length = heard[1].length = 0;
  sp.send({ t: 'setStop', role: 'own', kind: 'passing', on: true });
  eq(
    'manager: a stop is logged for its seat only',
    [heard[sp.seat][0].msg.log.length, heard[1 - sp.seat][0].msg.log.length],
    [1, 0]
  );
  let hist = null;
  sp.history(msg => (hist = msg));
  eq('manager: history = the seat’s whole log', hist.log.length, g.host.rep.cmds.length);
  // the game's start is its own part of the first entry; every entry says the turn and step it was sent in (owner 2026-12-14)
  const e0 = hist.log[0];
  eq(
    'manager: the first entry holds the game start (the deal) apart from what its command made',
    (w => [Array.isArray(w.start) && w.start.some(l => /\(deal\)$/.test(l)), w.ev.some(l => /\(deal\)$/.test(l))])(
      LogWords.entry(e0, sp.seat)
    ),
    [true, false]
  );
  eq(
    'manager: entries say the turn and step they were sent in',
    [typeof e0.turn, typeof e0.step, hist.log[1].start],
    ['number', 'string', undefined]
  );
  eq(
    'manager: a command keeps the name the seat saw (a Lesser Summon gone later is not an id)',
    EngineTableLogic.label({ objs: {} }, { t: 'attack', obj: 's9', objName: 'Cadet' }),
    'Attack with Cadet'
  );
  // ---- bots, and each seat's log names only what it may see
  const bg = make(13, [0, 1]), // a seed whose random cards give a full bot game (the random cards change when the catalog grows: seed 12 stopped early once wouldCastSummon joined)
    links = [EngineLink.direct(bg, 0), EngineLink.direct(bg, 1)],
    leaks = [],
    seen = [0, 0];
  links.forEach((L, s) =>
    L.onMessage(msg => {
      for (const e of msg.log || []) {
        seen[s]++;
        const ids = [e.cmd.card, e.cmd.obj].concat(e.cmd.ids || []).filter(x => typeof x === 'string');
        for (const x of ids) {
          const o = bg.host.state.objs[x];
          if (o && o.type === 'card' && !EngineView.visible(o, s, false)) leaks.push(s + ':' + e.n + ':' + x);
        }
      }
    })
  );
  links.forEach(L => L.hello());
  let changes = 0;
  bg.onChange(() => changes++);
  eq('manager: a client on a bot seat may not play it', (links[0].send({ t: 'pass' }), links[0].pending), null);
  let steps = 0;
  while (bg.botDue() && steps < 400) if (bg.botStep()) steps++;
  check('manager: the bots play (steps, changes heard)', steps > 20 && changes === steps);
  eq('manager: no log entry names a card its seat cannot see', leaks.slice(0, 3), []);
  check('manager: both seats heard the game', seen[0] > 10 && seen[1] > 10);
  eq('manager: the links follow (version)', [links[0].rev, links[1].rev], [bg.rev(), bg.rev()]);
  const human = make(2, [1]);
  if (human.waiting() === 0) eq('manager: no bot step while a human must act', human.botStep(), false);
  check('manager: a replay of the game so far', Array.isArray(bg.replay().cmds));
  eq(
    'client: the stop kinds are the engine\u2019s (the client page loads no rules; its buttons in their own order)',
    EngineClient.STOPS.slice().sort(),
    Turn.STOPS.slice().sort()
  );
  // ---- each log entry carries what happened, per seat (owner 2026-12-12): the drawing seat names its cards, the other does not
  {
    const d = make(12, []),
      x = EngineLink.direct(d, 0),
      y = EngineLink.direct(d, 1),
      got = [[], []];
    x.onMessage(msg => got[0].push(...(msg.log || [])));
    y.onMessage(msg => got[1].push(...(msg.log || [])));
    x.hello();
    y.hello();
    const t = d.waiting(),
      L = [x, y][t];
    const drawCmd = L.actions.find(c => c.t === 'draw') || L.actions[0];
    L.send(drawCmd);
    const last = s => got[s][got[s].length - 1];
    check(
      'manager log: an entry has its event lines',
      Array.isArray(last(t).events) && W(last(t), t).ev.length > 0,
      JSON.stringify(last(t))
    );
    check(
      'manager log: the first entry holds the game start (the opening draws)',
      (w => w.start.concat(w.ev).some(l => /deck → your hand/.test(l)))(W(got[t][0], t)),
      JSON.stringify(W(got[t][0], t).start.slice(0, 3))
    );
    if (drawCmd.t === 'draw')
      check(
        'manager log: the foe hears of hidden cards only',
        W(last(1 - t), 1 - t)
          .ev.filter(l => /your foe's deck → your foe's hand/.test(l))
          .every(l => /^a hidden card/.test(l)) &&
          W(last(1 - t), 1 - t).ev.some(l => /your foe's deck → your foe's hand/.test(l)),
        JSON.stringify(W(last(1 - t), 1 - t).ev)
      );
  }
  // ---- an answer is its own line, in words, as said when answered; the small lines are marked (owner 2026-12-15)
  {
    // the first fuzz seed from 4 whose random bot game has an answer and a draw in 300 steps (every new catalog node changes the
    // random cards, owner 2026-12-17: a fixed seed had to be moved again and again)
    let heard;
    for (let seed = 4; seed < 16; seed++) {
      const g = make(seed, [0, 1]);
      heard = [[], []];
      [0, 1].forEach(s => g.attach(s, t => heard[s].push(...(JSON.parse(t).log || []))));
      for (let i = 0; i < 300 && g.botDue(); i++) g.botStep();
      if (
        heard[0].some(e => e.cmd.t === 'answer') &&
        heard[0].some(e => W(e, 0).ev.some(l => /deck → your hand/.test(l)))
      )
        break;
    }
    const ans = heard[0].filter(e => e.cmd.t === 'answer');
    check(
      'manager log: an answer has its words (say), not repeated in its lines, no raw ids',
      ans.length > 0 &&
        ans.every(e =>
          (w => typeof w.say === 'string' && !w.ev.includes(w.say) && !/: [a-z]\d+$/.test(w.say))(W(e, 0))
        ),
      JSON.stringify(ans.slice(0, 2))
    );
    const draws = heard[0].filter(e => W(e, 0).ev.some(l => /deck → your hand/.test(l)));
    check(
      'manager log: the moves of a draw are small lines (All events)',
      draws.length > 0 &&
        draws.every(e => (w => w.ev.every((l, i) => !/deck → your hand/.test(l) || w.minor.includes(i)))(W(e, 0))),
      JSON.stringify(draws.slice(0, 1))
    );
  }
  // ---- a replay shown (watch): clients may not act, the page plays the commands
  {
    const src = make(4, [0, 1]);
    for (let i = 0; i < 12 && src.botDue(); i++) src.botStep();
    const rep = src.replay(),
      w = EngineManager.create({ host: EngineMatch.at(rep, 0), watch: true }),
      seen = [];
    w.attach(0, t => seen.push(JSON.parse(t)));
    w.receive(0, { t: 'hello', id: 1 });
    const c0 = rep.cmds[0];
    w.receive(0, { t: 'cmd', id: 2, rev: 0, cmd: c0.cmd });
    eq('watch: a client command is refused', [seen[seen.length - 1].error, w.rev()], ['watch', 0]);
    eq(
      "watch: play() plays the replay's next command and tells the clients",
      [w.play(c0.p, c0.cmd), w.rev(), seen[seen.length - 1].rev],
      [null, 1, 1]
    );
  }
});
