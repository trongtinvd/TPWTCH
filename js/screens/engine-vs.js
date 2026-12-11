// engine-vs.js - Vs Bot and Vs Self on the new engine: this page keeps the game manager (js/game/engine-manager.js) and opens one
// client page per human seat (client.html in a frame, owner 2026-12-11 "as from two different machines"). Everything between a
// client and the manager is JSON text (postMessage); this page only carries it, runs the bot's steps, saves the replay and lays
// the frames out. Vs Self on a wide screen: side by side, one button enlarges one of them, the other swaps; on a phone (narrow or
// portrait): one at a time, the swap button changes seat. Nothing switches by itself unless "Auto switch" is on: the swap button
// flashes while the client out of sight waits for its player. The hidden client keeps playing its automatic steps, without
// animations.
const EngineVs = (function () {
  const PHONE_W = 900; // narrower (or portrait): one client at a time
  let root = null,
    bar = null,
    frames = [null, null], // per seat: the frame of its client (null: a bot)
    ready = [false, false],
    wants = [false, false],
    mgr = null,
    opts = {},
    mode = 'bot',
    front = 0, // the seat in front (enlarged, or alone on a phone)
    big = false, // Vs Self on a wide screen: one client enlarged
    botTimer = null,
    saved = false,
    closing = false;
  const open_ = () => !!root;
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
  const post = (s, o) => frames[s] && frames[s].contentWindow.postMessage(JSON.stringify(o), location.origin);
  const humans = () => [0, 1].filter(s => frames[s]);
  // ---------------------------------------------------------------- the manager
  function newGame() {
    clearTimeout(botTimer);
    saved = false;
    mgr = EngineManager.create({ host: opts.make(), bots: mode === 'bot' ? [1] : [] });
    for (const s of humans()) mgr.attach(s, text => post(s, { tpw: 'manager', msg: text }));
    mgr.onChange(changed);
    wants = [false, false];
    for (const s of humans()) if (ready[s]) post(s, { tpw: 'ui', t: 'start', mode });
    changed();
  }
  function changed() {
    if (mgr.over()) save();
    if (mgr.botDue()) botLater(EngineManager.BOT_MS);
  }
  function botLater(ms) {
    clearTimeout(botTimer);
    const m = mgr;
    botTimer = setTimeout(() => open_() && m === mgr && mgr.botStep(), ms);
  }
  function save() {
    if (saved || !mgr || !mgr.rev()) return;
    saved = true;
    try {
      EngineMatch.store.save(mgr.replay());
    } catch (e) {
      console.warn('[vs] replay not saved', e);
    }
  }
  // ---------------------------------------------------------------- messages from the clients
  function onMessage(e) {
    if (!open_() || e.origin !== location.origin || typeof e.data !== 'string') return;
    const s = frames.findIndex(f => f && f.contentWindow === e.source);
    if (s < 0) return;
    let d;
    try {
      d = JSON.parse(e.data);
    } catch (err) {
      return;
    }
    if (d.tpw === 'client') return void mgr.receive(s, d.msg);
    if (d.tpw !== 'ui') return;
    if (d.t === 'ready') {
      ready[s] = true;
      post(s, { tpw: 'ui', t: 'start', mode });
      layout();
    } else if (d.t === 'status') {
      wants[s] = !!d.wants;
      if (d.anim && mgr.botDue()) botLater(EngineManager.BOT_MS + d.anim); // the bot waits until the cards have landed
      if (wants[s] && mode === 'self' && autoSwitch() && !visible(s)) {
        front = s;
        layout();
      }
      drawBar();
    } else if (d.t === 'exit') {
      if (d.to === 'rematch') return void (save(), newGame());
      const rep = mgr && mgr.rev() ? mgr.replay() : null;
      close();
      if (d.to === 'watch' && rep) EngineTable.open({ mode: 'watch', rep, at: 0 });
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
    bar.hidden = mode !== 'self';
    if (bar.hidden) return;
    const [swap, size, auto] = bar.children,
      other = 1 - front,
      hiddenWaits = [0, 1].some(s => wants[s] && !visible(s));
    swap.textContent = phone() || big ? '⇆ ' + mgr.game.names[other] : '⇆ Swap';
    swap.classList.toggle('flash', hiddenWaits);
    size.hidden = phone();
    size.textContent = big ? '▣ Side by side' : '▢ Enlarge ' + mgr.game.names[front];
    auto.classList.toggle('on', autoSwitch());
  }
  function swap() {
    front = 1 - front;
    layout();
  }
  const CSS = `
    #engineVs { position: fixed; inset: 0; z-index: 39; display: flex; background: var(--scene-bg); }
    #engineVs iframe { flex: 1 1 0; min-width: 0; height: 100%; border: 0; display: block; }
    #engineVs.both iframe + iframe { border-left: 2px solid var(--gold, #c9a24a); }
    #engineVs iframe.off { position: absolute; left: 0; top: 0; width: 100%; height: 100%; visibility: hidden; pointer-events: none; }
    #engineVsBar { position: fixed; z-index: 40; top: calc(4px + env(safe-area-inset-top, 0px)); left: 50%; transform: translateX(-50%);
      display: flex; gap: 6px; }
    #engineVsBar[hidden] { display: none; }
    #engineVsBar button { font: 600 12px var(--ui-font, sans-serif); padding: 4px 10px; border-radius: 6px; cursor: pointer;
      color: var(--fg, #eee); background: rgba(20, 24, 36, .85); border: 1px solid var(--gold, #c9a24a); }
    #engineVsBar button[hidden] { display: none; }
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
    root = mkDiv();
    root.id = 'engineVs';
    bar = mkDiv();
    bar.id = 'engineVsBar';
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
    document.body.append(root, bar);
  }
  // o: {mode: 'bot' | 'self', make: () => EngineHost (a new game: the first one and every rematch), onClose?: () => .. (closed, any way)}
  function open(o) {
    if (open_()) close();
    opts = o;
    mode = o.mode;
    front = 0;
    big = false;
    ready = [false, false];
    if (MenuUI.root) MenuUI.hide();
    build();
    frames = [0, 1].map(s => {
      if (mode === 'bot' && s === 1) return null;
      const f = document.createElement('iframe');
      f.src = 'client.html?seat=' + s;
      f.title = 'Player ' + (s + 1);
      f.allow = 'fullscreen';
      root.appendChild(f);
      return f;
    });
    addEventListener('message', onMessage);
    addEventListener('resize', layout);
    newGame();
    layout();
  }
  function close() {
    if (!open_() || closing) return;
    closing = true;
    clearTimeout(botTimer);
    save();
    removeEventListener('message', onMessage);
    removeEventListener('resize', layout);
    root.remove();
    bar.remove();
    root = bar = mgr = null;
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
  };
})();
