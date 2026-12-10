// engine-host.js - the new-engine game host (no DOM): one game state, commands in (send), seat views out (EngineView). Every
// accepted command is recorded, so a game is always a replay (js/engine/replay.js). The screen (and later the bot) only call
// send / view / actions / waitingFor; they never touch the state. First games: seeded random cards from the fuzz harness
// (owner choice 2026-12-06), EngineHost.fuzz(seed).
const EngineHost = (function () {
  const clone = x => JSON.parse(JSON.stringify(x));
  // o: {cards: source cards, loaded?: loaded cards (skips the loader), decks: [[ids], [ids]], cfg, limits?, meta?}
  function create(o) {
    const rep = Replay.make({
      cards: o.cards,
      limits: o.limits || null,
      cfg: o.cfg || {},
      decks: o.decks,
      cmds: [],
      meta: o.meta || {},
    });
    const loaded = o.loaded || null,
      st = Replay.setup(rep, loaded),
      listeners = [];
    const host = {
      state: st, // read-only for tests and dev tools; the screen reads view()
      rep,
      // a command from player p: null when done, else the reason (nothing changed, nothing recorded). Stub ids (a seat view's
      // hidden cards) are turned back into real ids first, so the screen can send what its view shows
      send(p, cmd) {
        let why;
        if (cmd && Array.isArray(cmd.ids))
          cmd = Object.assign({}, cmd, { ids: cmd.ids.map(x => EngineView.real(st, p, x)) });
        try {
          why = Turn.act(st, p, cmd);
        } catch (e) {
          why = 'threw: ' + ((e && e.message) || e);
        }
        if (!why) {
          rep.cmds.push({ p, cmd: clone(cmd) });
          listeners.forEach(f => f(p, cmd));
        }
        return why;
      },
      view: (seat, opts) => EngineView.see(st, seat, opts),
      actions: p => EngineView.actions(st, p),
      // who must act now: the chooser of a pending choice, else the priority holder; null once the game is over
      waitingFor: () => (Turn.over(st) ? null : st.choice ? st.choice.player : st.turn.priority),
      onSend: f => listeners.push(f),
      // the game so far as a sealed replay (a copy: the game goes on)
      replay: () => Replay.seal(clone(rep), loaded ? { loaded } : undefined),
      // a random legal command for p (the fuzz candidates, seeded by r): sent, returned; null if p has none
      randomStep(p, r) {
        const list = r.shuffle(Fuzz.candidates(st, p, r));
        for (const cmd of list) if (!Turn.why(st, p, cmd)) return host.send(p, cmd) ? null : cmd;
        return null;
      },
    };
    return host;
  }
  // a game of seeded random cards (the fuzz pool): deck lists as the fuzz harness makes them. opts: {cards, deck, cfg}
  function fuzz(seed, opts) {
    const o = Object.assign({ cards: 10, deck: 15 }, opts),
      r = Fuzz.rng(seed),
      pl = Fuzz.pool(r, o.cards);
    if (pl.errors.length) throw new Error('random cards did not load: ' + pl.errors.slice(0, 3).join('; '));
    const ids = Object.keys(pl.cards).filter(id => !pl.cards[id].token);
    const decks = [0, 1].map(p => Array.from({ length: o.deck }, (_, i) => ids[(i * 7 + p * 3 + seed) % ids.length]));
    return create({
      cards: pl.source,
      loaded: pl.cards,
      limits: pl.limits,
      decks,
      cfg: Object.assign({ seed }, o.cfg),
      meta: { kind: 'random', seed },
    });
  }
  return { create, fuzz };
})();
