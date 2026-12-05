// engine-table.js - DEV: the new-engine table (owner choice 2026-12-06: a plain HTML table first, the 3D sync later). One
// EngineHost game of seeded random cards (EngineHost.fuzz); draws only the seat view (EngineView), sends only legal commands.
// Vs Bot: seat 0 plays, seat 1 is the random bot (host.randomStep). Vs Self: the seat follows whoever must act, everything shown.
// Labels, grouping and the board layout live in js/game/engine-table-logic.js (tested); this file is DOM only.
const EngineTable = (function () {
  const L = EngineTableLogic;
  let root = null,
    host = null,
    mode = 'bot',
    seed = 1,
    bot = null,
    timer = null,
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
    mode === 'self' ? (host.waitingFor() == null ? host.state.turn.player : host.waitingFor()) : 0;
  const viewNow = () => host.view(seatNow(), { all: mode === 'self' });

  function open(o) {
    o = o || {};
    mode = o.mode || mode;
    seed = o.seed != null ? o.seed : seed;
    if (typeof MenuUI !== 'undefined' && MenuUI.root) MenuUI.root.hidden = true;
    if (!root) {
      root = el('div', 'screen et-root');
      root.id = 'engineTable';
      document.body.appendChild(root);
    }
    root.hidden = false;
    start();
  }
  function start() {
    clearTimeout(timer);
    host = EngineHost.fuzz(seed);
    bot = Fuzz.rng(seed * 7919 + 1);
    pick = [];
    lines = [];
    info = null;
    note = '';
    host.onSend((p, cmd) => {
      const v = host.view(mode === 'self' ? p : 0, { all: mode === 'self' });
      lines.push(
        (p === v.seat ? 'You' : 'Foe') + (mode === 'self' ? ' (P' + (p + 1) + ')' : '') + ': ' + L.label(v, cmd)
      );
    });
    render();
    botTurn();
  }
  function close() {
    clearTimeout(timer);
    if (root) root.hidden = true;
    if (typeof MenuUI !== 'undefined') MenuUI.show();
  }
  function send(cmd) {
    const why = host.send(seatNow(), cmd);
    note = why ? 'Refused: ' + why : '';
    if (!why) pick = [];
    render();
    botTurn();
  }
  // the random bot acts while it is waited for
  function botTurn() {
    clearTimeout(timer);
    if (mode !== 'bot' || host.waitingFor() !== 1) return;
    timer = setTimeout(() => {
      if (!host.randomStep(1, bot)) note = 'The bot has no legal command (stuck).';
      render();
      botTurn();
    }, 350);
  }
  function exportReplay() {
    const a = el('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(host.replay())], { type: 'application/json' }));
    a.download = 'engine-seed' + seed + '-' + host.rep.cmds.length + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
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
      (p === v.seat ? 'You' : 'Foe') +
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
    const order = c.about && c.about.kind === 'order',
      n = order ? c.options.length : Math.min(c.n, c.options.length);
    box.appendChild(
      el(
        'b',
        null,
        (order
          ? 'Order the triggers (first picked resolves first)'
          : c.about && c.about.kind === 'may'
            ? 'Use this trigger?'
            : 'Choose ' + n) + (c.about && c.about.kind ? '' : ':')
      )
    );
    const opts = el('div', 'et-opts');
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
    });
    box.appendChild(opts);
    box.appendChild(
      btn('Send (' + pick.length + '/' + n + ')', () => send({ t: 'answer', ids: pick.slice() }), 'et-go')
    );
    return box;
  }
  function render() {
    if (!root || root.hidden) return;
    const v = viewNow(),
      mine = host.waitingFor() === v.seat,
      acts = L.group(mine ? host.actions(v.seat) : []);
    root.textContent = '';
    // top bar
    const top = el('div', 'et-top');
    top.append(
      el(
        'b',
        null,
        'New engine (dev) · seed ' + seed + ' · ' + (mode === 'bot' ? 'Vs random bot' : 'Vs self, P' + (v.seat + 1))
      )
    );
    top.append(
      btn('Exit', close),
      btn('New game', () => ((seed += 1), start())),
      btn('Vs ' + (mode === 'bot' ? 'self' : 'bot'), () => ((mode = mode === 'bot' ? 'self' : 'bot'), start())),
      btn('Export replay', exportReplay)
    );
    root.appendChild(top);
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
    if (!mine && !v.result) gen.appendChild(el('span', 'et-wait', 'Waiting for the foe…'));
    acts.general.forEach(cmd => gen.appendChild(btn(L.label(v, cmd), () => send(cmd), 'et-go')));
    left.appendChild(gen);
    // hand
    const hand = el('div', 'et-panel');
    hand.appendChild(el('b', null, 'Your hand'));
    v.piles.hand[v.seat].forEach(id => {
      const d = objLine(v, id, acts);
      d.appendChild(el('div', 'et-text', v.objs[id].text || ''));
      hand.appendChild(d);
    });
    left.appendChild(hand);
    // right: stack, inspector, piles, log
    const stack = el('div', 'et-panel');
    stack.appendChild(el('b', null, 'Stack (top first)'));
    if (!v.stack.length) stack.appendChild(el('div', 'et-dim', 'empty'));
    v.stack
      .slice()
      .reverse()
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
    get host() {
      return host;
    },
  };
})();
