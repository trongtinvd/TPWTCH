// engine-manager.js - the game manager (no DOM, Docs/ARCHITECTURE.md "Engine, manager, client"): it keeps one game (an EngineHost)
// and talks to its clients in JSON text only, as if they ran on other machines. A client is attached to one seat and never names
// it: whose seat a message comes from is the manager's to know. It keeps the version (rev = accepted commands), each seat's log
// (every command written with the ids that seat may name, after it happened), and runs the bot seats one step at a time (the page
// decides when). Messages in (client -> manager):
//   {t: 'hello', id}                 the whole seat state and the whole log of that seat
//   {t: 'cmd', id, rev, cmd}         a command made on version rev; another version = refused 'stale' (the click is not sent again)
//   {t: 'history', id}               the seat's whole log
// Messages out (manager -> client):
//   {t: 'state', for?, error?, full?, seat, rev, waiting, view, actions, log, game}
//     sent to every attached seat after an accepted command (for = the id of the request that caused it, only to its sender);
//     a refused request is answered to its sender only, with error and the unchanged state. actions are [] unless the seat
//     must act; log holds the seat's entries it was not sent yet ({n, p, cmd, events: [seat events], turn, step, tp}; an engine
//     error, a command that threw and was refused with the game put back, is an entry with bug: the message and no events; a greedy
//     bot's command carries bot: {kind, ms, tried, cut, planned}, worded at the debug level only);
//     game = {names, life, kind}.
//   {t: 'history', for, log}
const EngineManager = (function () {
  const BOT_MS = 650; // how long a bot "thinks" (the page waits this long before botStep; a greedy bot's thinking counts in it)
  const SLICE_MS = 40; // one slice of a greedy bot's thinking (botStep), so the page stays responsive (owner 2026-12-22, follow-up 4)
  // o: {host, bots?: the seats the manager plays: [seats] (random bots) or {seat: 'greedy' | 'random'}, rng?: the random bots'
  // random numbers, watch?: a replay shown (owner 2026-12-12): no client may send a command (refused 'watch'), the page plays the
  // replay's commands with play()}
  function create(o) {
    const host = o.host,
      kinds = Array.isArray(o.bots)
        ? Object.fromEntries(o.bots.map(s => [s, 'random']))
        : Object.assign({}, o.bots || {}),
      bots = new Set(Object.keys(kinds).map(Number)),
      rng = o.rng || Fuzz.rng(((host.rep.meta || {}).seed || 1) * 7919 + 1),
      logs = [[], []], // per seat: {n, p, cmd}
      sent = [0, 0], // how much of each log its client has
      out = [null, null], // per seat: deliver(json text)
      listeners = [],
      m = host.rep.meta || {};
    const game = {
      names: (m.names && m.names.slice(0, 2)) || ['Player 1', 'Player 2'],
      life: (host.rep.cfg || {}).life || 20,
      kind: m.kind || 'self',
    };
    const rev = () => host.rep.cmds.length;
    let botStopped = false; // a bot seat hit an engine error on every command it tried (botStep)
    // the greedy bot seats (EngineMatch.bot): random seats play EngineMatch.step on rng, as before
    const seed = ((host.rep.meta || {}).seed || 1) >>> 0,
      greedy = {};
    for (const s of bots) if (kinds[s] === 'greedy') greedy[s] = EngineMatch.bot('greedy', seed * 2 + s + 1);
    let thinking = null; // {key, t0, waited}: the decision the greedy bot is making
    let evAt = 0; // the engine events already written into the logs
    // the game's start (setup, the first turn's start up to the first command) is its own part of the first entry, and every
    // entry says the turn and step it was sent in (owner 2026-12-14: the exported log reads turn by turn, like the replay)
    const startAt = rev() === 0 ? host.state.events.length : 0;
    const when = () => ({ turn: host.state.turn.n, step: host.state.turn.step, tp: host.state.turn.player });
    let at = when();
    const waiting = () => host.waitingFor();
    // every accepted command goes into both logs, with the ids each seat may name now (the state after it); a stop is a seat's
    // own setting: the other seat never hears of it
    host.onSend((p, cmd) => {
      const n = rev() - 1,
        st = host.state,
        sent = at,
        start = n === 0 && startAt > 0 ? startAt : 0,
        from = Math.max(evAt, start);
      evAt = st.events.length;
      at = when();
      for (const s of [0, 1]) {
        if (s !== p && cmd.t === 'setStop') continue;
        const c = seatCmd(cmd, p, s, st);
        // events: what the command made happen, as this seat may know it (js/engine/events.js; owner 2026-12-17, the logging
        // rework: the client words them, js/game/log-words.js LogWords.entry); the first command's entry also holds the game's start
        const entry = {
          n,
          p,
          cmd: c,
          events: st.events.slice(from).map(e => EngineEvents.forSeat(st, e, s)),
          turn: sent.turn,
          step: sent.step,
          tp: sent.tp,
        };
        if (start) entry.start = st.events.slice(0, start).map(e => EngineEvents.forSeat(st, e, s));
        logs[s].push(entry);
      }
    });
    // a command as seat s may read it (the ids that seat may name now, with the names it may see); p = the seat that sent it
    function seatCmd(cmd, p, s, st) {
      const c = JSON.parse(JSON.stringify(cmd)),
        id = x => EngineView.idFor(st, s, x);
      // the names a seat may see, kept with the command (a Lesser Summon that is gone later still reads "Cadet", not "s1")
      const seenName = x => {
        const o = st.objs[x];
        return o && id(x) === x ? Board.label(o) || null : null;
      };
      if (c.card != null) ((c.cardName = seenName(c.card)), (c.card = id(c.card)));
      if (c.obj != null) ((c.objName = seenName(c.obj)), (c.obj = id(c.obj)));
      if (c.cardName == null) delete c.cardName;
      if (c.objName == null) delete c.objName;
      if (Array.isArray(c.ids)) c.ids = c.ids.map(id);
      if (c.t === 'devAdd') {
        // a hand is private: the owner's log names the card, the other seat only hears that a card was added
        if (s === p) c.name = (st.pool[c.cardId] || {}).name || c.cardId;
        else delete c.cardId;
      }
      return c;
    }
    // an engine error (owner 2026-12-18, R2: a command that threw, the game put back by the host): an entry in both logs with the
    // command (as each seat may read it), the seat that sent it and the message, so an exported log holds what to report
    const safeCmd = (cmd, p, s, st) => {
      if (!cmd || typeof cmd !== 'object') return { t: String(cmd) };
      try {
        return seatCmd(cmd, p, s, st);
      } catch (e) {
        return { t: String(cmd.t) }; // a command too broken to read: its kind only (no id the seat may not see)
      }
    };
    host.onError(err => {
      const st = host.state,
        w = when();
      for (const s of [0, 1])
        logs[s].push({
          n: err.n,
          p: err.p,
          cmd: safeCmd(err.cmd, err.p, s, st),
          bug: err.why,
          events: [],
          turn: w.turn,
          step: w.step,
          tp: w.tp,
        });
    });
    function stateOf(s, extra) {
      const msg = Object.assign({ t: 'state' }, extra, {
        seat: s,
        rev: rev(),
        waiting: waiting(),
        view: host.view(s),
        actions: waiting() === s ? host.actions(s) : [],
        log: logs[s].slice(sent[s]),
        game,
      });
      sent[s] = logs[s].length;
      return msg;
    }
    const deliver = (s, msg) => out[s] && out[s](JSON.stringify(msg));
    function changed(by, id) {
      for (const s of [0, 1]) if (out[s]) deliver(s, stateOf(s, s === by && id != null ? { for: id } : {}));
      listeners.forEach(f => f());
    }
    const mgr = {
      host, // the page's (replays, tests); clients never see it
      game,
      rev,
      waiting,
      over: () => waiting() == null,
      // a client on seat s: everything it is sent goes through deliver (one JSON text per message)
      attach(s, fn) {
        out[s] = fn;
        sent[s] = 0;
      },
      detach(s) {
        out[s] = null;
      },
      // a message (JSON text) from the client on seat s
      receive(s, text) {
        let q;
        try {
          q = typeof text === 'string' ? JSON.parse(text) : text;
        } catch (e) {
          return deliver(s, stateOf(s, { error: 'json' }));
        }
        if (!q || typeof q !== 'object') return deliver(s, stateOf(s, { error: 'json' }));
        if (q.t === 'hello') {
          sent[s] = 0;
          return deliver(s, stateOf(s, { for: q.id, full: true }));
        }
        if (q.t === 'history') return deliver(s, { t: 'history', for: q.id, log: logs[s].slice() });
        if (q.t !== 'cmd') return deliver(s, stateOf(s, { for: q.id, error: 'request' }));
        if (o.watch) return deliver(s, stateOf(s, { for: q.id, error: 'watch' })); // a replay only views
        if (bots.has(s)) return deliver(s, stateOf(s, { for: q.id, error: 'bot' })); // the manager plays this seat
        if (q.rev !== rev()) return deliver(s, stateOf(s, { for: q.id, error: 'stale' }));
        const why = host.send(s, q.cmd);
        if (why) return deliver(s, stateOf(s, { for: q.id, error: why }));
        changed(s, q.id);
      },
      // the bot whose turn it is to act plays one random legal command: true when it did
      // a bot that hit an engine error on every command it tried stops (owner 2026-12-18, R3): not due again, every seat is sent
      // the state with error botError (the engine error entries are in the logs)
      botDue: () => !botStopped && waiting() != null && bots.has(waiting()),
      // how long the page waits before the first botStep: BOT_MS for a random bot; 0 for a greedy bot (it thinks in that time)
      botDelay: () => (greedy[waiting()] ? 0 : BOT_MS),
      // true when the bot sent a command, false when it could not, a number = call again in that many ms (a greedy bot still
      // thinking, or done before BOT_MS: it waits the rest so its moves do not flash by)
      botStep() {
        if (!mgr.botDue()) return false;
        const errs = host.errors.length,
          g = greedy[waiting()];
        if (g) {
          const key = rev() + ':' + waiting() + ':' + errs;
          if (!thinking || thinking.key !== key) thinking = { key, t0: Date.now(), waited: false };
          if (!g.think(host, SLICE_MS)) return 0;
          const wait = BOT_MS - (Date.now() - thinking.t0);
          if (wait > 0 && !thinking.waited) {
            thinking.waited = true;
            return wait;
          }
          thinking = null;
        }
        const n = rev();
        if (!(g ? g.send(host) : EngineMatch.step(host, rng))) {
          if (host.errors.length > errs) {
            botStopped = true;
            for (const s of [0, 1]) if (out[s]) deliver(s, stateOf(s, { error: 'botError' }));
            listeners.forEach(f => f());
          }
          return false;
        }
        // the greedy bot's decision on its command's log entries (the debug level: time, moves tried, cut by the deadline)
        if (g && g.last && rev() === n + 1)
          for (const s of [0, 1]) {
            const e = logs[s][logs[s].length - 1];
            if (e && e.n === n)
              e.bot = { kind: 'greedy', ms: g.last.ms, tried: g.last.tried, cut: g.last.cut, planned: g.last.planned };
          }
        changed(null);
        return true;
      },
      // a replay viewer (o.watch): the page plays the next command of the replay for seat p; null or the engine's reason
      play(p, cmd) {
        const why = host.send(p, cmd);
        if (!why) changed(null);
        return why;
      },
      // DEV ONLY (the Card Builder, a game with cfg.dev): a builder card (source JSON) into seat s's hand, from the page, not from a
      // client: {id, why} (EngineHost.addCard); both clients are sent the new state
      dev(s, src) {
        const r = host.addCard(s, src);
        if (!r.why) changed(null);
        return r;
      },
      // the page hears of every change (a bot to run, a game that ended)
      onChange: f => listeners.push(f),
      replay: () => host.replay(),
    };
    return mgr;
  }
  return { create, BOT_MS, SLICE_MS };
})();
