// engine-table.js - the dev table (owner choice 2026-12-06: a plain HTML table first, the 3D sync later). Draws only a seat
// view (EngineView) and sends only legal commands. Modes: 'bot' (seat 0 plays, seat 1 is the random bot), 'self' (hot seat: the
// seat follows whoever must act, everything shown), 'watch' (a replay: step / play / jump, Take over). Games come from the main
// menu (js/screens/engine-menu.js, EngineMatch) or, opened with no host (the dev menu), from seeded random cards (EngineHost.fuzz).
// Labels, grouping and the board layout live in js/game/engine-table-logic.js (tested); this file is DOM only.
const EngineTable = (function () {
  const L = EngineTableLogic,
    SPEEDS = [1200, 600, 250, 60]; // replay / bot delay per command (ms)
  let root = null,
    host = null,
    mode = 'bot',
    seed = 1,
    bot = null,
    timer = null,
    opts = {}, // the open() options: {host, mode, names, remake, rep, seat}
    names = ['Player 1', 'Player 2'],
    rp = null, // watch: {rep, k (commands shown), playing, speed, seat}
    saved = false, // this game's replay is saved
    query = '', // the search text of a long choice (declare a card name)
    pick = [], // the options picked so far for the pending choice, in click order
    lines = [], // the log: what each accepted command did, as words
    info = null, // the inspected object's id
    note = '';
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const btn = (text, fn, cls) => {
    const b = el('button', 'et-btn' + (cls ? ' ' + cls : ''), text);
    b.onclick = fn;
    return b;
  };
  const seatNow = () =>
    mode === 'watch'
      ? rp.seat
      : mode === 'self'
        ? host.waitingFor() == null
          ? host.state.turn.player
          : host.waitingFor()
        : 0;
  const allShown = () => mode !== 'bot';
  const viewNow = () => host.view(seatNow(), { all: allShown() });

  // o: {host?, mode?: 'bot' | 'self' | 'watch', names?, remake?: () => host (Rematch), rep? (watch: a sealed replay), seed? (dev)}
  function open(o) {
    o = o || {};
    opts = o;
    mode = o.mode || (o.host ? 'self' : mode);
    seed = o.seed != null ? o.seed : seed;
    if (typeof MenuUI !== 'undefined' && MenuUI.root) MenuUI.hide();
    if (!root) {
      root = el('div', 'screen et-root');
      root.id = 'engineTable';
      document.body.appendChild(root);
    }
    root.hidden = false;
    if (mode === 'watch') return watch(o.rep, o.at != null ? o.at : 0);
    start(o.host || null);
  }
  const nameOf = p => names[p] || 'Player ' + (p + 1);
  function listen() {
    host.onSend((p, cmd) => {
      const v = host.view(p, { all: allShown() });
      lines.push(nameOf(p) + ': ' + L.label(v, cmd));
      if (host.state.result)
        lines.push(
          L.turnLine(host.view(0, { all: true }))
            .replace(/\byou\b/, nameOf(0))
            .replace(/\bfoe\b/, nameOf(1))
        );
    });
  }
  // a live game: the given host, or a dev game of seeded random cards
  function start(h) {
    clearTimeout(timer);
    rp = null;
    host = h || EngineHost.fuzz(seed);
    const m = host.rep.meta || {};
    names = (m.names && m.names.slice()) || ['You', 'Bot'];
    if (!h) names = mode === 'bot' ? ['You', 'Bot'] : ['P1', 'P2'];
    bot = Fuzz.rng((m.seed != null ? m.seed : seed) * 7919 + 1);
    saved = false;
    pick = [];
    lines = [];
    info = null;
    note = '';
    listen();
    render();
    botTurn();
  }
  // the replay viewer at step k
  function watch(rep, k) {
    clearTimeout(timer);
    mode = 'watch';
    names = (rep.meta && rep.meta.names) || ['Player 1', 'Player 2'];
    rp = { rep, k: 0, playing: false, speed: 1, seat: rp ? rp.seat : 0 };
    pick = [];
    info = null;
    note = '';
    goTo(k);
  }
  function goTo(k) {
    k = Math.max(0, Math.min(rp.rep.cmds.length, k));
    lines = [];
    host = EngineMatch.at(rp.rep, 0);
    listen();
    for (let i = 0; i < k; i++) host.send(rp.rep.cmds[i].p, rp.rep.cmds[i].cmd);
    rp.k = k;
    render();
  }
  function stepFwd() {
    if (rp.k >= rp.rep.cmds.length) return false;
    const m = rp.rep.cmds[rp.k];
    host.send(m.p, m.cmd);
    rp.k++;
    render();
    return true;
  }
  function tick() {
    clearTimeout(timer);
    if (!rp || !rp.playing) return;
    timer = setTimeout(() => {
      if (!stepFwd()) ((rp.playing = false), render());
      else tick();
    }, SPEEDS[rp.speed]);
  }
  // play on from the shown step: as player 1 vs the bot, or both seats (hot seat)
  function takeOver(as) {
    const k = rp.k,
      h = EngineMatch.at(rp.rep, k),
      ls = lines;
    h.rep.meta = Object.assign({}, h.rep.meta, { kind: 'over', date: Date.now() });
    if (as === 'bot') h.rep.meta.names = [nameOf(0), 'Bot'];
    mode = as;
    opts = { host: h, mode: as };
    start(h);
    lines = ls.concat(['— taken over at command ' + k + ' —']);
    render();
  }
  // the game's replay saved once (game over, or left with commands played); not for replays or dev games
  function save() {
    if (saved || mode === 'watch' || !opts.host || !host.rep.cmds.length) return;
    saved = true;
    try {
      EngineMatch.store.save(host.replay());
    } catch (e) {
      note = 'Replay not saved: ' + ((e && e.message) || e);
    }
  }
  function close() {
    clearTimeout(timer);
    save();
    if (rp) rp.playing = false;
    if (root) root.hidden = true;
    if (typeof MenuUI !== 'undefined') MenuUI.show();
  }
  function send(cmd) {
    if (mode === 'watch') return; // a replay only views
    const why = host.send(seatNow(), cmd);
    note = why ? 'Refused: ' + L.reason(why) : '';
    if (!why) ((pick = []), (query = ''));
    if (host.state.result) save();
    render();
    botTurn();
  }
  // the random bot acts while it is waited for
  function botTurn() {
    clearTimeout(timer);
    if (mode !== 'bot' || host.waitingFor() !== 1) return;
    timer = setTimeout(() => {
      if (!EngineMatch.step(host, bot)) note = 'The bot has no legal command (stuck).';
      if (host.state.result) save();
      render();
      botTurn();
    }, 350);
  }
  function exportReplay() {
    const a = el('a'),
      m = host.rep.meta || {};
    const rep = mode === 'watch' ? rp.rep : host.replay();
    a.href = URL.createObjectURL(new Blob([JSON.stringify(rep)], { type: 'application/json' }));
    a.download =
      'tpwtch-' + (m.kind || 'game') + '-seed' + (m.seed != null ? m.seed : seed) + '-' + rep.cmds.length + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  // the top bar: title and the buttons of the mode
  function topBar(v) {
    const top = el('div', 'et-top'),
      kinds = { bot: 'Vs Bot', self: 'Vs Self', botbot: 'Bot vs Bot', over: 'Take over', random: 'Random cards' },
      m = host.rep.meta || {};
    if (mode === 'watch') {
      top.append(
        el(
          'b',
          null,
          'Replay · ' +
            (kinds[m.kind] || m.kind || '') +
            ' · ' +
            nameOf(0) +
            ' vs ' +
            nameOf(1) +
            ' · ' +
            rp.k +
            '/' +
            rp.rep.cmds.length
        )
      );
      const toggle = () => {
        rp.playing = !rp.playing;
        if (rp.playing && rp.k >= rp.rep.cmds.length) goTo(0);
        render();
        tick();
      };
      top.append(
        btn('Exit', close),
        btn('⏮', () => ((rp.playing = false), goTo(0))),
        btn('◀', () => ((rp.playing = false), goTo(rp.k - 1))),
        btn(rp.playing ? '⏸' : '▶', toggle, 'et-go'),
        btn('▶|', () => ((rp.playing = false), stepFwd())),
        btn('⏭', () => ((rp.playing = false), goTo(rp.rep.cmds.length))),
        btn(
          'Speed ' + ['½', '1', '2', '8'][rp.speed] + '×',
          () => ((rp.speed = (rp.speed + 1) % SPEEDS.length), render(), tick())
        ),
        btn('Seen as ' + nameOf(rp.seat), () => ((rp.seat = 1 - rp.seat), render())),
        btn('Take over vs Bot', () => takeOver('bot')),
        btn('Take over vs Self', () => takeOver('self')),
        btn('Export replay', exportReplay)
      );
      return top;
    }
    const title = opts.host
      ? (kinds[m.kind] || 'Game') +
        ' · ' +
        nameOf(0) +
        ' vs ' +
        nameOf(1) +
        (mode === 'self' && !v.result ? ' · ' + nameOf(v.seat) + ' to act' : '')
      : 'New engine (dev) · seed ' + seed + ' · ' + (mode === 'bot' ? 'Vs random bot' : 'Vs self, P' + (v.seat + 1));
    top.append(el('b', null, title), btn(opts.host ? 'Leave' : 'Exit', close));
    if (!v.result) top.append(btn('Surrender', () => confirm('Surrender this game?') && send({ t: 'surrender' })));
    if (opts.host) {
      if (v.result && opts.remake) top.append(btn('Rematch', () => (save(), start(opts.remake())), 'et-go'));
      if (host.rep.cmds.length) top.append(btn('Watch replay', () => (save(), watch(host.replay(), 0))));
    } else
      top.append(
        btn('New game', () => ((seed += 1), start())),
        btn('Vs ' + (mode === 'bot' ? 'self' : 'bot'), () => ((mode = mode === 'bot' ? 'self' : 'bot'), start()))
      );
    top.append(btn('Export replay', exportReplay));
    return top;
  }

  // ---- drawing
  function objLine(v, id, acts) {
    const o = v.objs[id],
      d = el('div', 'et-obj' + (info === id ? ' et-sel' : '') + (o && o.controller !== o.owner ? ' et-stolen' : ''));
    if (!o) return d;
    let t = o.name || 'a hidden card';
    if (o.type === 'summon')
      t += o.suppressed
        ? ' (beneath)'
        : (o.power != null ? ' ' + o.power + '/' : ' HP ') + o.hp + (o.lesser ? ' · lesser' : '');
    if (o.stackHp != null) t += ' · stack HP ' + o.stackHp;
    const name = el('span', 'et-name ' + (o.owner === v.seat ? 'et-own' : 'et-foe'), t);
    if (!o.hidden) name.onclick = () => ((info = info === id ? null : id), render());
    d.appendChild(name);
    (acts.by[id] || []).forEach(cmd => d.appendChild(btn(L.short(cmd), () => send(cmd), 'et-small')));
    return d;
  }
  function playerLine(v, p) {
    const x = v.players[p],
      c = x.counts;
    return el(
      'div',
      'et-player',
      nameOf(p) +
        (p === v.seat ? ' (you)' : '') +
        ': life ' +
        x.life +
        ' · AP ' +
        x.ap +
        ' · hand ' +
        c.hand +
        ' · deck ' +
        c.deck +
        ' · extra ' +
        c.extra +
        ' · GY ' +
        c.gy +
        ' · exile ' +
        c.exile
    );
  }
  function choicePanel(v) {
    const c = v.choice,
      box = el('div', 'et-panel et-choice');
    if (c.waiting) return (box.appendChild(el('div', null, 'Waiting for the foe to choose…')), box);
    const n = c.n;
    box.appendChild(el('b', null, L.choiceTitle(v, c, L.wants(c))));
    // the cards the effect showed before asking (L4: The Librarian)
    (c.shown || []).forEach(id => {
      const o = v.objs[id];
      if (!o) return;
      box.append(el('div', 'et-name', 'You see: ' + o.name), el('div', 'et-text', o.text || ''));
    });
    const opts = el('div', 'et-opts'),
      list = []; // [button, label] for the search box
    c.options.forEach(x => {
      const i = pick.indexOf(x),
        b = btn(
          (i >= 0 ? i + 1 + '. ' : '') + L.optionLabel(v, x),
          () => {
            if (i >= 0) pick.splice(i, 1);
            else if (n === 1) pick = [x];
            else if (pick.length < n) pick.push(x);
            render();
          },
          i >= 0 ? 'et-on' : ''
        );
      opts.appendChild(b);
      list.push([b, L.optionLabel(v, x).toLowerCase()]);
    });
    if (c.options.length > 12) {
      const s = el('input', 'et-search'),
        show = () => list.forEach(([b, t]) => (b.hidden = !t.includes(query.trim().toLowerCase())));
      Object.assign(s, { type: 'search', placeholder: 'Search…', value: query });
      s.oninput = () => ((query = s.value), show());
      box.appendChild(s);
      show();
    }
    box.appendChild(opts);
    const go = btn(
      'Send (' + pick.length + '/' + L.wants(c) + ')',
      () => send({ t: 'answer', ids: pick.slice() }),
      'et-go'
    );
    go.disabled = !L.ready(c, pick.length);
    box.appendChild(go);
    if (c.cancel) box.appendChild(btn('Cancel', () => send({ t: 'cancel' })));
    return box;
  }
  function render() {
    if (!root || root.hidden) return;
    const v = viewNow(),
      mine = mode !== 'watch' && host.waitingFor() === v.seat,
      acts = L.group(mine ? host.actions(v.seat) : []);
    root.textContent = '';
    root.appendChild(topBar(v));
    const main = el('div', 'et-main'),
      left = el('div', 'et-left'),
      right = el('div', 'et-right');
    main.append(left, right);
    root.appendChild(main);
    // turn, players, actions, choice
    left.append(el('div', 'et-turn', L.turnLine(v)), playerLine(v, 1 - v.seat));
    // board
    const grid = el('div', 'et-board');
    L.rows(v).forEach((r, ri) => {
      if (ri === 2) grid.appendChild(el('div', 'et-mid'));
      r.zones.forEach(z => {
        const cell = el('div', 'et-zone ' + (r.owner === v.seat ? 'et-zown' : 'et-zfoe'));
        cell.appendChild(
          el(
            'div',
            'et-zlabel',
            L.FINGERS[z.column] +
              ' ' +
              z.row +
              (z.spells ? ' · ' + z.spells + ' spell(s)' : '') +
              (z.statuses.length ? ' · ' + z.statuses.length + ' status' : '')
          )
        );
        if (z.main) cell.appendChild(objLine(v, z.main, acts));
        z.supports.forEach(id => cell.appendChild(objLine(v, id, acts)));
        grid.appendChild(cell);
      });
    });
    left.append(grid, playerLine(v, v.seat));
    if (note) left.appendChild(el('div', 'et-note', note));
    if (v.choice) left.appendChild(choicePanel(v));
    const gen = el('div', 'et-acts');
    if (!mine && !v.result && host.waitingFor() != null)
      gen.appendChild(el('span', 'et-wait', 'Waiting for ' + nameOf(host.waitingFor()) + '…'));
    acts.general.forEach(cmd => gen.appendChild(btn(L.label(v, cmd), () => send(cmd), 'et-go')));
    left.appendChild(gen);
    // hands: the seat's own; every hand when all is shown (Vs Self, replays)
    for (const p of allShown() ? [v.seat, 1 - v.seat] : [v.seat]) {
      const hand = el('div', 'et-panel');
      hand.appendChild(el('b', null, nameOf(p) + "'s hand"));
      (v.piles.hand[p] || []).forEach(id => {
        const d = objLine(v, id, acts);
        if (v.objs[id]) d.appendChild(el('div', 'et-text', v.objs[id].text || ''));
        hand.appendChild(d);
      });
      left.appendChild(hand);
    }
    // right: stack, inspector, piles, log
    const stack = el('div', 'et-panel');
    stack.appendChild(el('b', null, 'Stack (top first)'));
    if (!v.stack.length) stack.appendChild(el('div', 'et-dim', 'empty'));
    v.stack // the newest first
      .forEach(id => {
        const o = v.objs[id],
          d = objLine(v, id, acts);
        if (o.text) d.appendChild(el('div', 'et-text', o.text));
        if (o.targets && o.targets.length)
          d.appendChild(
            el(
              'div',
              'et-dim',
              'Targets: ' + o.targets.map(g => g.map(x => L.optionLabel(v, x)).join(', ')).join(' / ')
            )
          );
        if (o.by && o.by.length) d.appendChild(el('div', 'et-dim', 'Set off by: ' + o.by.map(b => b.name).join(', ')));
        stack.appendChild(d);
      });
    right.appendChild(stack);
    if (info && v.objs[info]) {
      const o = v.objs[info],
        ins = el('div', 'et-panel');
      ins.append(
        el('b', null, o.name),
        el(
          'div',
          'et-dim',
          o.type +
            (o.types && o.types.length ? ' · ' + o.types.join(', ') : '') +
            ' · owner ' +
            (o.owner === v.seat ? 'you' : 'foe') +
            (o.controller !== o.owner ? ' · controlled by ' + (o.controller === v.seat ? 'you' : 'foe') : '')
        )
      );
      if (o.text) ins.appendChild(el('div', 'et-text', o.text));
      if (o.statuses && o.statuses.length) ins.appendChild(el('pre', 'et-pre', JSON.stringify(o.statuses, null, 1)));
      right.appendChild(ins);
    }
    for (const [k, title] of [
      ['gy', 'GY'],
      ['exile', 'Exile'],
      ['extra', 'Extra deck'],
    ])
      for (const p of [v.seat, 1 - v.seat]) {
        const ids = v.piles[k][p];
        if (!ids.length) continue;
        const det = el('details', 'et-panel');
        det.appendChild(el('summary', null, (p === v.seat ? 'Your ' : "Foe's ") + title + ' (' + ids.length + ')'));
        ids.forEach(id => det.appendChild(objLine(v, id, acts)));
        right.appendChild(det);
      }
    // deck cards this seat knows (looked at, or with a spell that works in the deck)
    for (const p of [v.seat, 1 - v.seat]) {
      if (!v.known[p].length) continue;
      const det = el('details', 'et-panel');
      det.open = true;
      det.appendChild(
        el('summary', null, (p === v.seat ? 'Your' : "Foe's") + ' deck: known cards (' + v.known[p].length + ')')
      );
      v.known[p].forEach(k => {
        const d = objLine(v, k.id, acts);
        if (k.pos) d.appendChild(el('span', 'et-dim', ' #' + k.pos + ' from the top'));
        det.appendChild(d);
      });
      right.appendChild(det);
    }
    const log = el('div', 'et-panel et-log');
    log.appendChild(el('b', null, 'Log (' + host.rep.cmds.length + ' commands)'));
    lines
      .slice(-40)
      .reverse()
      .forEach(t => log.appendChild(el('div', null, t)));
    right.appendChild(log);
  }
  return {
    open,
    close,
    render, // redraw (dev tools that send to the host directly)
    get host() {
      return host;
    },
  };
})();
