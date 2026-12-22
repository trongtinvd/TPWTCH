// engine-vs.js - Vs Bot and Vs Self: this page keeps the game manager (js/game/engine-manager.js) and opens one
// client page per human seat (client.html in a frame, owner 2026-12-11 "as from two different machines"). Everything between a
// client and the manager is JSON text (postMessage); this page only carries it, runs the bot's steps, saves the replay and lays
// the frames out. Vs Self on a wide screen: side by side, one button enlarges one of them, the other swaps; on a phone (narrow or
// portrait): one at a time, the swap button changes seat. Nothing switches by itself unless "Auto switch" is on: the swap button
// flashes while the client out of sight waits for its player. The hidden client keeps playing its automatic steps, without
// animations.
const EngineVs = (function () {
  const PHONE_W = 900; // narrower (or portrait): one client at a time
  // the bar's icons (24 x 24, filled with currentColor): drawn, not text, because the media symbols (⏮ ⏸ ⏭ ..) come out in
  // different sizes per font and as colour emoji on Windows, which made the buttons uneven (owner bug report 2026-12-12)
  const ICON = {
    first: '<path d="M5 5h3v14H5zM19 5v14l-10-7z"/>',
    back: '<path d="M16 5h3v14h-3zM14 5v14L4 12z"/>',
    play: '<path d="M7 4.5v15L19.5 12z"/>',
    pause: '<path d="M6 5h4.5v14H6zM13.5 5H18v14h-4.5z"/>',
    step: '<path d="M5 5h3v14H5zM10 5v14l10-7z"/>',
    last: '<path d="M16 5h3v14h-3zM5 5v14l10-7z"/>',
    swap: '<path d="M4 8h13l-3.5-3.5L15 3l6 6-6 6-1.5-1.5L17 10H4zM20 16H7l3.5 3.5L9 21l-6-6 6-6 1.5 1.5L7 14h13z"/>',
    split: '<path d="M3 4h18v16H3zm2 2v12h6V6zm8 0v12h6V6z"/>',
    one: '<path d="M3 4h18v16H3zm2 2v12h14V6z"/>',
  };
  // a bar button's content: an icon, then a text (either may be missing)
  function face(x, icon, text) {
    x.replaceChildren();
    if (icon) {
      const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      s.setAttribute('viewBox', '0 0 24 24');
      s.setAttribute('aria-hidden', 'true');
      s.innerHTML = ICON[icon];
      x.appendChild(s);
    }
    if (text) x.appendChild(document.createTextNode(text));
    x.classList.toggle('ic', !text);
  }
  // the client frames are made once and kept, hidden, between games and replays (owner 2026-12-15: each new frame loaded every
  // script, card file and model again, ~10 s of empty scene on GitHub Pages); ready stays true for a kept frame
  let root = null,
    bar = null,
    think = null, // the bots' reasoning panel (watch mode)
    live = false, // a game or replay is shown (root and bar are kept, hidden, when it closes)
    pool = [null, null], // the kept frames, seat 0 and 1
    frames = [null, null], // per seat: the frame of its client in this game (null: a bot, or not used)
    ready = [false, false], // per kept frame: loaded, waiting for 'start'
    wants = [false, false],
    mgr = null,
    opts = {},
    mode = 'bot',
    front = 0, // the seat in front (enlarged, or alone on a phone)
    big = false, // Vs Self on a wide screen: one client enlarged
    botTimer = null,
    rp = null, // watch: {rep, k (commands played), playing, speed, seat, timer, anim}
    saved = false,
    closing = false;
  const open_ = () => live;
  // the frames' own box (the Card Builder's panel takes part of the window), else the window
  const phone = () => {
    const w = (root && root.clientWidth) || innerWidth,
      h = (root && root.clientHeight) || innerHeight;
    return w < PHONE_W || h > w;
  };
  const autoSwitch = () => Settings.get('engineAutoSwitch') === true;
  const mkDiv = (cls, text) => {
    const d = document.createElement('div');
    if (cls) d.className = cls;
    if (text != null) d.textContent = text;
    return d;
  };
  const post2 = (f, o) => f && f.contentWindow && f.contentWindow.postMessage(JSON.stringify(o), location.origin);
  const post = (s, o) => post2(frames[s], o);
  const humans = () => [0, 1].filter(s => frames[s]);
  // ---------------------------------------------------------------- the manager
  // a client starts a game: first the game's cards (the host's own source cards: the Card Builder's or a replay's included, so a
  // kept frame never shows an old card), with the art to load first (the cards in the game), then 'start'
  function startFrame(s, m) {
    const host = mgr.host,
      st = host.state,
      ids = [...new Set(Object.values(st.objs).map(o => o.cardId))].filter(Boolean),
      byId = Object.fromEntries(host.rep.cards.map(c => [c.id, c]));
    post(s, { tpw: 'ui', t: 'cards', list: host.rep.cards });
    post(s, { tpw: 'ui', t: 'start', mode: m, art: ids.map(id => (byId[id] || {}).art).filter(Boolean) });
  }
  function newGame() {
    clearTimeout(botTimer);
    saved = false;
    // Vs Bot: seat 1 is the bot chosen in the start dialog (owner 2026-12-22, G8: Greedy by default)
    mgr = EngineManager.create({ host: opts.make(), bots: mode === 'bot' ? { 1: opts.bot || 'greedy' } : [] });
    for (const s of humans()) mgr.attach(s, text => post(s, { tpw: 'manager', msg: text }));
    mgr.onChange(changed);
    wants = [false, false];
    for (const s of humans()) if (ready[s]) startFrame(s, mode);
    changed();
  }
  function changed() {
    if (mgr.over()) save();
    if (mgr.botDue()) botLater(mgr.botDelay());
  }
  function botLater(ms) {
    clearTimeout(botTimer);
    const m = mgr;
    // a number back = call again then (a greedy bot thinking in slices, or waiting out the rest of BOT_MS)
    botTimer = setTimeout(() => {
      if (!open_() || m !== mgr) return;
      const r = mgr.botStep();
      if (typeof r === 'number') botLater(r);
    }, ms);
  }
  function save() {
    if (mode === 'watch' || saved || !mgr || !mgr.rev()) return;
    saved = true;
    try {
      EngineMatch.store.save(mgr.replay());
    } catch (e) {
      console.warn('[vs] replay not saved', e);
    }
  }
  // ---------------------------------------------------------------- messages from the clients
  function onMessage(e) {
    if (e.origin !== location.origin || typeof e.data !== 'string') return;
    const k = pool.findIndex(f => f && f.contentWindow === e.source);
    if (k < 0) return;
    if (/"t":"ready"/.test(e.data)) ready[k] = true; // a kept frame is ready for every later game, shown or not
    const s = frames.indexOf(pool[k]);
    if (!open_() || s < 0) return;
    let d;
    try {
      d = JSON.parse(e.data);
    } catch (err) {
      return;
    }
    if (d.tpw === 'client') return void mgr.receive(mode === 'watch' ? rp.seat : s, d.msg); // watch: the one frame shows rp.seat
    if (d.tpw !== 'ui') return;
    if (d.t === 'ready') {
      ready[s] = true;
      if (mgr) startFrame(s, mode);
      layout();
    } else if (d.t === 'status' && mode === 'watch') {
      rp.anim = d.anim || 0; // the next step waits until the cards have landed
    } else if (d.t === 'status') {
      wants[s] = !!d.wants;
      if (d.anim && mgr.botDue()) botLater(mgr.botDelay() + d.anim); // the bot waits until the cards have landed
      if (wants[s] && mode === 'self' && autoSwitch() && !visible(s)) {
        front = s;
        layout();
      }
      drawBar();
    } else if (d.t === 'exit') {
      if (d.to === 'rematch') return void (save(), newGame());
      const rep = mgr && mgr.rev() ? mgr.replay() : null;
      close();
      if (d.to === 'watch' && rep) open({ mode: 'watch', rep, at: 0 });
      else MenuUI.show();
    }
  }
  // ---------------------------------------------------------------- layout
  const visible = s => mode === 'bot' || !(phone() || big) || s === front;
  function layout() {
    if (!open_()) return;
    const both = mode === 'self' && !phone() && !big;
    root.classList.toggle('both', both);
    for (const s of humans()) {
      const f = frames[s],
        on = visible(s);
      f.classList.toggle('off', !on);
      f.style.order = both ? (s === front ? 0 : 1) : 0;
      if (ready[s]) post(s, { tpw: 'ui', t: 'show', on });
    }
    drawBar();
  }
  function drawBar() {
    if (!bar) return;
    if (mode === 'watch') return drawWatchBar();
    bar.hidden = mode !== 'self';
    if (bar.hidden) return;
    const [swap, size, auto] = bar.children,
      other = 1 - front,
      hiddenWaits = [0, 1].some(s => wants[s] && !visible(s));
    face(swap, 'swap', phone() || big ? mgr.game.names[other] : 'Swap');
    swap.classList.toggle('flash', hiddenWaits);
    size.hidden = phone();
    face(size, big ? 'split' : 'one', big ? 'Side by side' : 'Enlarge ' + mgr.game.names[front]);
    auto.classList.toggle('on', autoSwitch());
  }
  function swap() {
    front = 1 - front;
    layout();
  }
  // ---------------------------------------------------------------- watch: a replay on the 3D board (owner 2026-12-12)
  // The page keeps a manager in watch mode (clients cannot act) and plays the replay's commands into it; one client page shows
  // one seat's view ("Seen as" swaps). Going back rebuilds the game up to that command, then the client says hello again.
  const SPEEDS = [1400, 700, 350, 90]; // ms between commands (½×, 1×, 2×, 8×), plus the client's animations
  function watchAt(k) {
    clearTimeout(rp.timer);
    const rep = rp.rep;
    k = Math.max(0, Math.min(rep.cmds.length, k));
    mgr = EngineManager.create({ host: EngineMatch.at(rep, 0), watch: true });
    for (let i = 0; i < k; i++) {
      const why = mgr.play(rep.cmds[i].p, rep.cmds[i].cmd);
      if (why) {
        k = i; // a replay the engine no longer plays the same way stops at the refused command
        rp.note = 'command ' + i + ' refused: ' + why;
        break;
      }
    }
    rp.k = k;
    mgr.attach(rp.seat, text => post(0, { tpw: 'manager', msg: text }));
    if (ready[0]) startFrame(0, 'watch');
    drawBar();
  }
  function watchStep() {
    const m = rp.rep.cmds[rp.k];
    if (!m) return false;
    const why = mgr.play(m.p, m.cmd);
    if (why) {
      rp.playing = false;
      rp.note = 'command ' + rp.k + ' refused: ' + why;
      drawBar();
      return false;
    }
    rp.k++;
    drawBar();
    return true;
  }
  function watchTick() {
    clearTimeout(rp.timer);
    if (!rp.playing) return;
    rp.timer = setTimeout(
      () => {
        if (!open_() || !rp.playing) return;
        if (!watchStep()) ((rp.playing = false), drawBar());
        else watchTick();
      },
      SPEEDS[rp.speed] + Math.min(rp.anim || 0, 2000) / (rp.speed === 3 ? 4 : 1)
    );
  }
  function watchSeat() {
    mgr.detach(rp.seat);
    rp.seat = 1 - rp.seat;
    mgr.attach(rp.seat, text => post(0, { tpw: 'manager', msg: text }));
    if (ready[0]) startFrame(0, 'watch');
    drawBar();
  }
  // play on from the shown command: as player 1 vs the bot, or both seats
  function takeOver(as) {
    const rep = rp.rep,
      k = rp.k,
      names = ((rep.meta && rep.meta.names) || ['Player 1', 'Player 2']).slice();
    const kind = (MenuUI.last && MenuUI.last.bot) || 'greedy'; // the bot last chosen in the start dialog
    close();
    open({
      mode: as,
      bot: kind,
      make: () => {
        const h = EngineMatch.at(rep, k);
        h.rep.meta = Object.assign({}, h.rep.meta, {
          kind: 'over',
          date: Date.now(),
          names: as === 'bot' ? [names[0], 'Bot'] : names,
          bots: as === 'bot' ? [null, kind] : null,
        });
        return h;
      },
    });
  }
  function exportReplay() {
    const rep = rp.rep,
      m = rep.meta || {},
      a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(rep)], { type: 'application/json' }));
    a.download =
      'tpwtch-' + (m.kind || 'game') + '-seed' + (m.seed != null ? m.seed : 0) + '-' + rep.cmds.length + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function drawWatchBar() {
    bar.hidden = false;
    const names = mgr.game.names,
      n = rp.rep.cmds.length,
      b = (text, fn, title, cls) => {
        const x = document.createElement('button');
        x.type = 'button';
        if (ICON[text]) face(x, text);
        else x.textContent = text;
        x.title = title || text;
        x.setAttribute('aria-label', x.title);
        x.onclick = fn;
        if (cls) x.className += ' ' + cls;
        return x;
      },
      stop = () => (rp.playing = false),
      info = mkDiv(
        'vsInfo',
        'Replay · ' + names[0] + ' vs ' + names[1] + ' · ' + rp.k + '/' + n + (rp.note ? ' · ' + rp.note : '')
      );
    const group = (...xs) => {
      const g = mkDiv('vsGroup');
      g.append(...xs);
      return g;
    };
    bar.replaceChildren(
      info,
      group(
        b('first', () => (stop(), (rp.note = ''), watchAt(0)), 'To the start'),
        b('back', () => (stop(), (rp.note = ''), watchAt(rp.k - 1)), 'One command back'),
        b(
          rp.playing ? 'pause' : 'play',
          () => {
            rp.playing = !rp.playing;
            if (rp.playing && rp.k >= n) watchAt(0);
            drawBar();
            watchTick();
          },
          rp.playing ? 'Pause' : 'Play',
          'on'
        ),
        b('step', () => (stop(), watchStep()), 'One command forward'),
        b('last', () => (stop(), watchAt(n)), 'To the end')
      ),
      b(
        'Speed ' + ['½', '1', '2', '8'][rp.speed] + '×',
        () => ((rp.speed = (rp.speed + 1) % SPEEDS.length), drawBar(), watchTick())
      ),
      b('Seen as ' + names[rp.seat], watchSeat, 'Show the other player’s view'),
      ...(rp.rep.think
        ? [
            b(
              'Bot reasoning',
              () => (Settings.set('replayThink', !Settings.get('replayThink')), drawBar()),
              'What the bot weighed for the command just played',
              Settings.get('replayThink') ? 'on' : ''
            ),
          ]
        : []),
      more(
        b('Take over vs Bot', () => takeOver('bot')),
        b('Take over vs Self', () => takeOver('self')),
        b('Export', exportReplay, 'Download the replay file'),
        b(
          'Plain table',
          () => {
            const rep = rp.rep,
              k = rp.k;
            close();
            EngineTable.open({ mode: 'watch', rep, at: k });
          },
          'The replay on the dev table'
        )
      ),
      b('Exit', () => (close(), MenuUI.show()))
    );
    drawThink();
  }
  // the bots' reasoning (owner 2026-12-22): the note of the command just played (rep.think, EngineMatch.thinkLines)
  function drawThink() {
    const on = !!(rp && mode === 'watch' && rp.rep.think && Settings.get('replayThink'));
    think.hidden = !on;
    if (!on) return;
    const n = rp.k - 1,
      note = rp.rep.think.find(t => t.n === n),
      names = mgr.game.names,
      line = (text, cls) => {
        const d = mkDiv(cls);
        d.textContent = text;
        return d;
      };
    think.replaceChildren(
      line(
        n < 0 ? 'Step forward to see the bot’s reasoning' : 'Command ' + rp.k + ' · ' + names[rp.rep.cmds[n].p],
        'vsThinkHead'
      )
    );
    if (n < 0) return;
    const lines = EngineMatch.thinkLines(note);
    if (!lines.length)
      return void think.append(line('No choice to make here: one legal move, or not a Greedy bot.', ''));
    lines.forEach(l =>
      think.append(line(l.trim(), l[0] === '>' ? 'vsThinkPick' : /^ {6}/.test(l) ? 'vsThinkSub' : ''))
    );
    think.scrollTop = 0;
  }
  // the less used buttons behind "More ▾" (owner 2026-12-12: on a phone the bar wrapped to four rows over the board); the bar is
  // redrawn at every replay step, so whether the menu is open lives in rp.more
  function more(...items) {
    const w = mkDiv('vsMore'),
      t = document.createElement('button'),
      list = mkDiv('vsMoreList');
    t.type = 'button';
    t.textContent = 'More ▾';
    t.title = 'Take over, export, plain table';
    t.setAttribute('aria-expanded', String(!!rp.more));
    t.onclick = e => {
      e.stopPropagation();
      rp.more = !rp.more;
      drawBar();
    };
    for (const x of items) {
      const run = x.onclick;
      x.onclick = e => ((rp.more = false), run(e), rp && bar.contains(x) && drawBar());
    }
    list.append(...items);
    list.hidden = !rp.more;
    w.append(t, list);
    return w;
  }
  // a click anywhere else closes the More menu
  document.addEventListener('pointerdown', e => {
    if (rp && rp.more && !e.target.closest('.vsMore')) ((rp.more = false), drawBar());
  });
  const CSS = `
    #engineVs { position: fixed; inset: 0; z-index: 39; display: flex; background: var(--scene-bg); }
    #engineVs iframe { flex: 1 1 0; min-width: 0; height: 100%; border: 0; display: block; }
    #engineVs.both iframe + iframe { border-left: 2px solid var(--gold, #c9a24a); }
    #engineVs[hidden], #engineVs iframe.unused { display: none; }
    #engineVs iframe.off { position: absolute; left: 0; top: 0; width: 100%; height: 100%; visibility: hidden; pointer-events: none; }
    #engineVsBar { position: fixed; z-index: 40; top: calc(4px + env(safe-area-inset-top, 0px)); left: 2vw; right: 2vw;
      display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; pointer-events: none; }
    /* the bar spans the screen (left: 50% gave it only half the width, so it wrapped early); its empty parts let clicks through */
    #engineVsBar > * { pointer-events: auto; }
    #engineVsBar[hidden] { display: none; }
    #engineVsBar button { box-sizing: border-box; height: 28px; min-width: 0; margin: 0; display: inline-flex; align-items: center;
      justify-content: center; gap: 5px; white-space: nowrap; line-height: 1; font: 600 12px var(--ui-font, sans-serif);
      padding: 0 10px; border-radius: 6px; cursor: pointer; color: var(--fg, #eee); background: rgba(20, 24, 36, .85);
      border: 1px solid var(--gold, #c9a24a); }
    #engineVsBar button svg { width: 14px; height: 14px; flex: none; fill: currentColor; }
    #engineVsBar button.ic { width: 32px; padding: 0; }
    #engineVsBar .vsGroup { display: flex; gap: 2px; }
    #engineVsBar .vsMore { position: relative; display: flex; }
    #engineVsBar .vsMoreList { position: absolute; top: calc(100% + 4px); right: 0; display: flex; flex-direction: column; gap: 4px;
      padding: 6px; border-radius: 8px; background: rgba(12, 16, 28, .96); border: 1px solid var(--gold, #c9a24a); z-index: 1; }
    #engineVsBar .vsMoreList[hidden] { display: none; }
    #engineVsBar .vsMoreList button { justify-content: flex-start; width: 100%; }
    #engineVsBar .vsGroup button { border-radius: 0; }
    #engineVsBar .vsGroup button:first-child { border-radius: 6px 0 0 6px; }
    #engineVsBar .vsGroup button:last-child { border-radius: 0 6px 6px 0; }
    #engineVsBar button[hidden] { display: none; }

    #engineVsBar .vsInfo { box-sizing: border-box; height: 28px; display: inline-flex; align-items: center; white-space: nowrap;
      font: 600 12px var(--ui-font, sans-serif); color: var(--fg, #eee); padding: 0 8px; border-radius: 6px;
      background: rgba(20, 24, 36, .85); }
    /* the bots' reasoning beside a replay */
    #engineVsThink { position: fixed; z-index: 40; left: calc(8px + env(safe-area-inset-left, 0px)); bottom: calc(8px + env(safe-area-inset-bottom, 0px));
      box-sizing: border-box; width: min(420px, calc(100vw - 16px)); max-height: 42vh; overflow: auto; padding: 8px 10px; border-radius: 8px;
      background: rgba(12, 16, 28, .94); border: 1px solid var(--gold, #c9a24a); color: var(--fg, #eee); font: 12px/1.45 var(--ui-font, sans-serif); }
    #engineVsThink[hidden] { display: none; }
    #engineVsThink > div { margin-top: 4px; overflow-wrap: anywhere; }
    #engineVsThink .vsThinkHead { margin-top: 0; font-weight: 600; color: var(--gold, #c9a24a); }
    #engineVsThink .vsThinkPick { font-weight: 600; color: #f0c85a; }
    #engineVsThink .vsThinkSub { margin-top: 0; padding-left: 14px; opacity: .85; }
    #engineVsBar button.on { background: rgba(201, 162, 74, .35); }
    #engineVsBar button.flash { animation: vsFlash .8s ease-in-out infinite alternate; }
    @keyframes vsFlash { from { background: rgba(20, 24, 36, .85); } to { background: rgba(240, 200, 90, .75); color: #111; } }`;
  function build() {
    if (!document.getElementById('engineVsCss')) {
      const st = document.createElement('style');
      st.id = 'engineVsCss';
      st.textContent = CSS;
      document.head.appendChild(st);
    }
    if (root) return;
    root = mkDiv();
    root.id = 'engineVs';
    bar = mkDiv();
    bar.id = 'engineVsBar';
    addEventListener('message', onMessage); // once: the kept frames speak through it
    const b = (text, fn, title) => {
      const x = document.createElement('button');
      x.textContent = text;
      x.title = title;
      x.onclick = fn;
      bar.appendChild(x);
      return x;
    };
    b('', swap, 'Show the other player (side by side: swap their places)');
    b('', () => ((big = !big), layout()), 'One player large, or both side by side');
    b(
      'Auto switch',
      () => {
        Settings.set('engineAutoSwitch', !autoSwitch());
        drawBar();
      },
      'Show by itself the player who must act'
    );
    think = mkDiv(); // the bots' reasoning (watch mode only)
    think.id = 'engineVsThink';
    think.hidden = true;
    document.body.append(root, bar, think);
  }
  // o: {mode: 'bot' | 'self', make: () => EngineHost (a new game: the first one and every rematch), bot?: 'greedy' | 'random' (Vs Bot,
  //    default greedy), onClose?: () => .. (closed, any way)}
  //    or {mode: 'watch', rep: a replay, at?: the command to start at}
  function open(o) {
    if (open_()) close();
    opts = o;
    mode = o.mode;
    if (mode === 'watch') {
      const why = Replay.bad(o.rep);
      if (why) return why;
    }
    front = 0;
    big = false;
    if (MenuUI.root) MenuUI.hide();
    build();
    live = true;
    root.hidden = false;
    frames = [0, 1].map(s => {
      const used = !((mode === 'bot' || mode === 'watch') && s === 1);
      if (used && !pool[s]) {
        const f = document.createElement('iframe');
        f.src = 'client.html?seat=' + s;
        f.title = 'Player ' + (s + 1);
        f.allow = 'fullscreen';
        root.appendChild(f);
        pool[s] = f;
      }
      if (pool[s]) pool[s].classList.toggle('unused', !used);
      return used ? pool[s] : null;
    });
    addEventListener('resize', layout);
    if (mode === 'watch') {
      rp = { rep: o.rep, k: 0, playing: false, speed: 1, seat: 0, timer: null, anim: 0, note: '' };
      watchAt(o.at || 0);
    } else newGame();
    layout();
    return null;
  }
  function close() {
    if (!open_() || closing) return;
    closing = true;
    clearTimeout(botTimer);
    if (rp) clearTimeout(rp.timer);
    save();
    rp = null;
    removeEventListener('resize', layout);
    // the frames stay (loaded) for the next game: their boards close, the page part hides
    for (const s of [0, 1]) if (pool[s] && ready[s]) post2(pool[s], { tpw: 'ui', t: 'stop' });
    live = false;
    root.hidden = true;
    bar.hidden = think.hidden = true;
    mgr = null;
    frames = [null, null];
    closing = false;
    if (opts.onClose) opts.onClose();
  }
  return {
    open,
    close,
    isOpen: open_,
    // the browser Back button: the client in front asks (leave or surrender)
    back: () => post(frames[front] ? front : humans()[0], { tpw: 'ui', t: 'back' }),
    // console / browser tests
    get manager() {
      return mgr;
    },
    frame: s => frames[s],
    swap,
    get watching() {
      return rp && { k: rp.k, n: rp.rep.cmds.length, seat: rp.seat, playing: rp.playing };
    },
  };
})();
