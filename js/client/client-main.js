// client-main.js - starts one client (client.html): reads the card files (names, art), connects to the game manager of the page
// that holds this frame and opens the board on the seat the manager gives it. Messages, both ways JSON text (postMessage):
//   frame -> page  {tpw: 'client', msg}            a message for the manager (engine-manager.js)
//                  {tpw: 'ui', t: 'ready'}          loaded, waiting for 'start'
//                  {tpw: 'ui', t: 'exit', to}       'menu' | 'watch' | 'rematch' (the page closes or restarts the game)
//                  {tpw: 'ui', t: 'status', wants, anim}  waits for its player? how long its animations run (ms)
//   page -> frame  {tpw: 'manager', msg}           a message from the manager
//                  {tpw: 'ui', t: 'start', mode}    a game is ready: say hello and play (also after a rematch)
//                  {tpw: 'ui', t: 'show', on}       shown or hidden (hidden: automatic steps still run, no animations)
//                  {tpw: 'ui', t: 'back'}           the browser Back button: leave or surrender (asks first)
(function () {
  if (typeof scene !== 'undefined' && typeof renderer !== 'undefined') {
    // view/scene.js builds the old board's scene for its sizes; this page draws only its own: give the old renderer back
    try {
      renderer.forceContextLoss();
      renderer.domElement.remove();
    } catch (e) {}
  }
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
    if (d.t === 'start') start(d.mode);
    else if (d.t === 'show') {
      shown = !!d.on;
      EngineBoard.show(shown);
    } else if (d.t === 'back' && EngineBoard.isOpen()) EngineBoard.back();
  });
  EngineCards.load()
    .then(() => CardArt.preload(EngineCards.all().map(c => c.art)))
    .then(() => up({ tpw: 'ui', t: 'ready' }));
})();
