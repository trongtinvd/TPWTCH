// client-main.js - starts one client (client.html): reads the card files (names, art), connects to the game manager of the page
// that holds this frame and opens the board on the seat the manager gives it. Messages, both ways JSON text (postMessage):
//   frame -> page  {tpw: 'client', msg}            a message for the manager (engine-manager.js)
//                  {tpw: 'ui', t: 'ready'}          loaded, waiting for 'start'
//                  {tpw: 'ui', t: 'exit', to}       'menu' | 'watch' | 'rematch' (the page closes or restarts the game)
//                  {tpw: 'ui', t: 'status', wants, anim}  waits for its player? how long its animations run (ms)
//   page -> frame  {tpw: 'manager', msg}           a message from the manager
//                  {tpw: 'ui', t: 'cards', list}    the game's cards (sent before each start: the frame is kept between games)
//                  {tpw: 'ui', t: 'start', mode, art}  a game is ready: say hello and play (also after a rematch); art: the
//                                                   files of the game's cards, loaded first, without waiting (placeholders)
//                  {tpw: 'ui', t: 'stop'}           the game closed: close the board (the frame stays for the next game)
//                  {tpw: 'ui', t: 'show', on}       shown or hidden (hidden: automatic steps still run, no animations)
//                  {tpw: 'ui', t: 'back'}           the browser Back button: leave or surrender (asks first)
(function () {
  const up = (o, msg) => parent.postMessage(JSON.stringify(Object.assign({}, o, msg ? { msg } : {})), location.origin);
  let link = null,
    shown = true;
  function start(mode) {
    if (link) EngineBoard.close();
    link = EngineLink.create(text => up({ tpw: 'client' }, text));
    link.hello(first =>
      EngineBoard.open({
        link,
        first,
        mode,
        exit: to => up({ tpw: 'ui', t: 'exit', to }),
        status: s => up({ tpw: 'ui', t: 'status', wants: s.wants, anim: s.anim }),
      })
    );
    EngineBoard.show(shown);
  }
  addEventListener('message', e => {
    if (e.source !== parent || e.origin !== location.origin || typeof e.data !== 'string') return;
    let d;
    try {
      d = JSON.parse(e.data);
    } catch (err) {
      return;
    }
    if (d.tpw === 'manager') return void (link && link.receive(d.msg));
    if (d.tpw !== 'ui') return;
    if (d.t === 'cards') EngineCards.set(d.list || []);
    else if (d.t === 'start') {
      artFirst(d.art || []);
      start(d.mode);
    } else if (d.t === 'stop') {
      if (link) EngineBoard.close();
      link = null;
    } else if (d.t === 'show') {
      shown = !!d.on;
      EngineBoard.show(shown);
    } else if (d.t === 'back' && EngineBoard.isOpen()) EngineBoard.back();
  });
  CameraCfg.load(); // config/camera.json (the defaults until it arrives)
  // the art: the game's files first, then every other card's, a few at a time; nothing waits for them (a card shows the
  // placeholder until its file is there, then it is drawn again: CardArt.onLoad). Owner 2026-12-15: the frame used to read every
  // card file and wait up to 8 s for every model before the game showed
  let queue = [],
    busy = 0;
  const ART_AT_ONCE = 6;
  function pump() {
    while (busy < ART_AT_ONCE && queue.length) {
      const path = queue.shift();
      if (CardArt.state(path) !== 'new') continue;
      busy++;
      CardArt.load(path).then(() => (busy--, pump()));
    }
  }
  function artFirst(paths) {
    const rest = EngineCards.all().map(c => c.art);
    queue = [...new Set(paths.concat(rest).filter(Boolean))];
    queue.forEach(CardArt.retry); // a file that failed in an earlier game is tried again
    pump();
  }
  // the page sends the cards with each game; a frame opened alone (no page around it) reads the files itself
  if (parent === window) EngineCards.load().then(() => up({ tpw: 'ui', t: 'ready' }));
  else up({ tpw: 'ui', t: 'ready' });
})();
