// engine-host.js - the game host (no DOM): one game state, commands in (send), seat views out (EngineView). Every
// accepted command is recorded, so a game is always a replay (js/engine/replay.js). The screen (and later the bot) only call
// send / view / actions / waitingFor; they never touch the state. First games: seeded random cards from the fuzz harness
// (owner choice 2026-12-06), EngineHost.fuzz(seed).
const EngineHost = (function () {
  const clone = x => JSON.parse(JSON.stringify(x));
  // o: {cards: source cards, types?: the type vocabularies they load with, loaded?: loaded cards (skips the loader), decks: [[ids],
  // [ids]], cfg, limits?, meta?}
  function create(o) {
    const rep = Replay.make({
      cards: o.cards,
      types: o.types || [],
      limits: o.limits || null,
      cfg: o.cfg || {},
      decks: o.decks,
      cmds: [],
      meta: o.meta || {},
    });
    let loaded = o.loaded || null;
    let st = Replay.setup(rep, loaded);
    const listeners = [],
      errorListeners = [];
    // the game before the command that threw (owner 2026-12-18, R1): the recorded commands played again on a new state (no copy
    // of the state is kept per command: an error is rare, the replay is deterministic). A new state object, so no cache of the
    // broken run (kept per state object) is read again. The reason when the replay does not play (the broken state stays)
    function rebuild() {
      const fresh = Replay.setup(rep, st.pool);
      for (let i = 0; i < rep.cmds.length; i++) {
        const m = rep.cmds[i];
        let why;
        try {
          why = Turn.act(fresh, m.p, m.cmd);
        } catch (e) {
          why = 'threw: ' + ((e && e.message) || e);
        }
        if (why) return 'command ' + i + ' ' + why;
      }
      st = fresh;
      return null;
    }
    const host = {
      // read-only for tests and dev tools; the screen reads view(). Read it again after a command: a rollback replaces it
      get state() {
        return st;
      },
      rep,
      // engine errors (commands that threw, the game put back): {n: the command's place, p, cmd, why}
      errors: [],
      // a command from player p: null when done, else the reason (nothing changed, nothing recorded). Stub ids (a seat view's
      // hidden cards) are turned back into real ids first, so the screen can send what its view shows. A command that throws in
      // the middle is refused 'threw: <message>' and the game is put back as it was (rebuild)
      send(p, cmd) {
        let why,
          threw = false;
        if (cmd && Array.isArray(cmd.ids))
          cmd = Object.assign({}, cmd, { ids: cmd.ids.map(x => EngineView.real(st, p, x)) });
        // one command may run cmdMs (owner 2026-12-18): past it, it is stopped as an engine error (refused, the game put back)
        const ms = (rep.limits && rep.limits.cmdMs) || Engine.LIMITS.cmdMs;
        try {
          why = Engine.timed(ms, () => Turn.act(st, p, cmd));
        } catch (e) {
          why = 'threw: ' + ((e && e.message) || e);
          threw = true;
        }
        if (threw) {
          const failed = rebuild();
          if (failed) why += ' (the game could not be put back: ' + failed + ')';
          const err = { n: rep.cmds.length, p, cmd: cmd == null ? null : clone(cmd), why };
          host.errors.push(err);
          errorListeners.forEach(f => f(err));
        } else if (!why) {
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
      // an engine error (a command that threw, the game put back): f({n, p, cmd, why})
      onError: f => errorListeners.push(f),
      // the game so far as a sealed replay (a copy: the game goes on)
      replay: () => Replay.seal(clone(rep), loaded ? { loaded } : undefined),
      // DEV ONLY (Card Builder "Add to hand", a game with cfg.dev): a builder card (its source JSON) joins the game's cards and goes
      // to p's hand (devAdd). An unchanged card of the game keeps its id; a changed one (or one with no id) gets an id of its own,
      // so the cards already in the game stay as they are. {id, why}: why = null, or the reason nothing happened
      addCard(p, src) {
        if (!st.cfg.dev) return { id: null, why: 'dev' };
        const id = idFor(rep.cards, src);
        let cards = rep.cards;
        if (!rep.cards.some(c => c.id === id)) {
          cards = rep.cards.concat([Object.assign(clone(src), { id })]);
          const res = Replay.load({ cards, limits: rep.limits });
          if (res.errors.length) return { id: null, why: 'does not load: ' + res.errors.slice(0, 3).join('; ') };
          if (res.cards[id].token) return { id: null, why: 'card' };
          // the game reads the new pool from now on (the other cards load the same as before) and the replay holds the card
          rep.cards = cards;
          loaded = res.cards;
          st.pool = res.cards;
        } else if (st.pool[id].token) return { id: null, why: 'card' };
        const why = host.send(p, { t: 'devAdd', cardId: id });
        return why ? { id: null, why } : { id, why: null };
      },
      // a random legal command for p (the fuzz candidates, seeded by r): sent, returned; null if p has none. A command that throws
      // (an engine error: refused, the game put back, kept in errors) is left out and the next one tried (owner 2026-12-18, R3):
      // null when every legal one threw
      randomStep(p, r) {
        const list = r.shuffle(Fuzz.candidates(st, p, r));
        for (const cmd of list) {
          let why;
          try {
            why = Turn.why(st, p, cmd);
          } catch (e) {
            why = 'threw';
          }
          if (why) continue;
          if (!host.send(p, cmd)) return cmd;
        }
        return null;
      },
    };
    return host;
  }
  // the id a builder card plays under: its own when the game has no card of that id or the very same card; else <id>_v2, _v3 ..
  // (the first that is free or is this card); a card with no id: a new one (EngineCards.newId) from its name
  const canon = x =>
    Array.isArray(x)
      ? x.map(canon)
      : x && typeof x === 'object'
        ? Object.fromEntries(
            Object.keys(x)
              .sort()
              .map(k => [k, canon(x[k])])
          )
        : x;
  const same = (a, b) =>
    JSON.stringify(canon(Object.assign({}, a, { id: '' }))) === JSON.stringify(canon(Object.assign({}, b, { id: '' })));
  function idFor(cards, src) {
    const byId = id => cards.find(c => c.id === id),
      base =
        src.id ||
        (typeof EngineCards !== 'undefined' ? EngineCards.newId(src.name || 'card') : 'builder_' + (cards.length + 1));
    for (let k = 1; ; k++) {
      const id = k === 1 ? base : base + '_v' + k,
        c = byId(id);
      if (!c || same(c, src)) return id;
    }
  }
  // a game of seeded random cards (the fuzz pool): deck lists as the fuzz harness makes them. opts: {cards, deck, cfg}
  function fuzz(seed, opts) {
    const o = Object.assign({ cards: 10, deck: 15 }, opts),
      r = Fuzz.rng(seed),
      pl = Fuzz.pool(r, o.cards);
    if (pl.errors.length) throw new Error('random cards did not load: ' + pl.errors.slice(0, 3).join('; '));
    const ids = Object.keys(pl.cards).filter(
      id => !pl.cards[id].token && !pl.cards[id].capsule && pl.cards[id].frame !== 'character'
    );
    const decks = [0, 1].map(p => Array.from({ length: o.deck }, (_, i) => ids[(i * 7 + p * 3 + seed) % ids.length]));
    // the premade avatars (owner 2026-12-19), one per seat by the seed
    const av = Fuzz.AVATARS,
      avatars = [av[seed % av.length], av[Math.floor(seed / av.length) % av.length]];
    return create({
      cards: pl.source,
      loaded: pl.cards,
      limits: pl.limits,
      decks,
      cfg: Object.assign({ seed, askForced: true, avatars }, o.cfg), // asks questions with no real choice too (owner 2026-12-15)
      meta: { kind: 'random', seed },
    });
  }
  return { create, fuzz, idFor };
})();
