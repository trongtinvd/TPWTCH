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
//     must act; log holds the seat's entries it was not sent yet ({n, p, cmd, ev: [lines of what happened, js/engine/narrate.js]});
//     game = {names, life, kind}.
//   {t: 'history', for, log}
const EngineManager = (function () {
  const BOT_MS = 650; // how long a bot "thinks" (the page waits this long before botStep)
  // o: {host, bots?: [seats the manager plays], rng?: the bots' random numbers, watch?: a replay shown (owner 2026-12-12): no client
  // may send a command (refused 'watch'), the page plays the replay's commands with play()}
  function create(o) {
    const host = o.host,
      bots = new Set(o.bots || []),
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
    let evAt = 0; // the engine events already written into the logs
    const waiting = () => host.waitingFor();
    // every accepted command goes into both logs, with the ids each seat may name now (the state after it); a stop is a seat's
    // own setting: the other seat never hears of it
    host.onSend((p, cmd) => {
      const n = rev() - 1,
        st = host.state,
        from = evAt;
      evAt = st.events.length;
      for (const s of [0, 1]) {
        if (s !== p && cmd.t === 'setStop') continue;
        const c = JSON.parse(JSON.stringify(cmd)),
          id = x => EngineView.idFor(host.state, s, x);
        if (c.card != null) c.card = id(c.card);
        if (c.obj != null) c.obj = id(c.obj);
        if (Array.isArray(c.ids)) c.ids = c.ids.map(id);
        if (c.t === 'devAdd') {
          // a hand is private: the owner's log names the card, the other seat only hears that a card was added
          if (s === p) c.name = (host.state.pool[c.cardId] || {}).name || c.cardId;
          else delete c.cardId;
        }
        // ev: what the command made happen, as lines in this seat's words, only what it may see (js/engine/narrate.js, owner
        // 2026-12-12); the first command's entry also holds the game's start
        logs[s].push({ n, p, cmd: c, ev: EngineNarrate.events(st, from, s) });
      }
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
      botDue: () => waiting() != null && bots.has(waiting()),
      botStep() {
        if (!mgr.botDue()) return false;
        if (!EngineMatch.step(host, rng)) return false;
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
  return { create, BOT_MS };
})();
