// engine-link.js - a client's end of the line to the game manager (no DOM; js/game/engine-manager.js has the messages). It holds
// what the manager sent last (rev, view, legal actions, who must act, the game's names and life) and nothing else: the client
// never reads a game state. post(text) carries a message to the manager however the page connects them (postMessage between
// frames, a direct call in the tests); receive(text) is called with every message back.
const EngineLink = (function () {
  function create(post) {
    let nextId = 1;
    const waits = new Map(), // request id -> callback(reply)
      listeners = [];
    const link = {
      rev: -1,
      seat: null,
      view: null,
      actions: [],
      waiting: null,
      game: { names: ['Player 1', 'Player 2'], life: 20, kind: 'self' },
      pending: null, // the command sent and not answered yet: {id, cmd}
      request(msg, cb, before) {
        const id = nextId++;
        if (cb) waits.set(id, cb);
        if (before) before(id); // marked before it leaves: a direct link answers inside post
        post(JSON.stringify(Object.assign({}, msg, { id })));
        return id;
      },
      hello: cb => link.request({ t: 'hello' }, cb),
      history: cb => link.request({ t: 'history' }, cb),
      // a command made on the version on screen; false while another one is still out (one at a time, as a click is one)
      send(cmd, cb) {
        if (link.pending) return false;
        link.request({ t: 'cmd', rev: link.rev, cmd }, cb, id => (link.pending = { id, cmd }));
        return true;
      },
      // a message from the manager (JSON text or an object): listeners get (msg, mine), mine = {cmd} when it answers our command
      receive(text) {
        const msg = typeof text === 'string' ? JSON.parse(text) : text;
        let mine = null;
        if (msg.for != null && link.pending && link.pending.id === msg.for) {
          mine = link.pending;
          link.pending = null;
        }
        if (msg.t === 'state') {
          link.rev = msg.rev;
          link.seat = msg.seat;
          link.view = msg.view;
          link.actions = msg.actions || [];
          link.waiting = msg.waiting;
          if (msg.game) link.game = msg.game;
        }
        listeners.forEach(f => f(msg, mine));
        const cb = msg.for != null && waits.get(msg.for);
        if (cb) {
          waits.delete(msg.for);
          cb(msg);
        }
      },
      onMessage: f => listeners.push(f),
      off: f => {
        const i = listeners.indexOf(f);
        if (i >= 0) listeners.splice(i, 1);
      },
    };
    return link;
  }
  // two links joined to a manager in the same page (tests, a page without frames): messages still travel as JSON text
  function direct(mgr, seat) {
    const link = create(text => mgr.receive(seat, text));
    mgr.attach(seat, text => link.receive(text));
    return link;
  }
  return { create, direct };
})();
