// engine-step-hash.js - Replay.hasher: the hash of the state after every command (owner 2026-12-22, the golden set: tests/golden.js,
// node tests/run.js --golden=DIR). The C++ engine makes the same, so its recipe is written out here a second time.
Tests.add('engine-step-hash', () => {
  const { eq, check } = Tests.ctx;
  // by hand: every event's canonical text and a line feed, all in one text; then the state with that hash as its events
  const byHand = st =>
    Replay.fnv(
      Replay.canon(Object.assign({}, st, { events: Replay.fnv(st.events.map(e => Replay.canon(e) + '\n').join('')) }))
    );
  const g = Fuzz.game(3, { steps: 60 }),
    rep = g.replay;
  check('the game is worth hashing', rep.cmds.length > 20, rep.cmds.length);
  const h = Replay.hasher(),
    got = [],
    want = [];
  Replay.play(rep, { each: st => (got.push(h.step(st)), want.push(byHand(st))) });
  eq('one hash after the setup and one after every command', got.length, rep.cmds.length + 1);
  eq('the running value = the whole history hashed at once', got, want);
  eq('no history at all', Replay.hasher().step({ events: [], a: 1 }), Replay.fnv('{"a":1,"events":"811c9dc5"}'));
  eq(
    'fnv goes on from an earlier text',
    Replay.fnv('b', Replay.fnv('a', 0x811c9dc5)) >>> 0,
    parseInt(Replay.fnv('ab'), 16)
  );

  // ---- the history made anew (a step back): whatever is not the same event is hashed again
  const ev = n => ({ type: 'x', n }),
    a = ev(1),
    b = ev(2),
    s = { events: [a, b] },
    k = Replay.hasher();
  k.step(s);
  s.events = [a];
  eq('a shorter history', k.step(s), byHand(s));
  s.events = [a, ev(3)];
  eq('another event in the same place', k.step(s), byHand(s));
  s.events = [ev(1), ev(3), ev(4)];
  eq('all of it copied', k.step(s), byHand(s));

  // ---- a difference shows at its command and not before
  const other = JSON.parse(JSON.stringify(rep)),
    h2 = Replay.hasher(),
    out = [];
  let i = 0;
  Replay.play(other, {
    each: st => {
      if (i++ === 10) st.players[1].life++;
      out.push(h2.step(st));
    },
  });
  eq(
    'one life more after command 9: the first difference is there',
    got.findIndex((x, n) => x !== out[n]),
    10
  );
});
