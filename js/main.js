// main.js - console hook, bootstrap and render loop
window.cardGame = {
  Sim,
  send,
  undo,
  eventLog,
  history: undoStack,
  selfTest,
  get game() {
    return sim;
  },
}; // console/testing hook
if (Sim.loadErrors && Sim.loadErrors.length) {
  // the browser ran old and new game files together (a cached file after an update): say so, the game would break on those cards
  const b = document.createElement('div');
  b.id = 'loadErr';
  b.textContent =
    'Some game files are out of date (' +
    Sim.loadErrors.length +
    ' card error(s), see the console). Reload with Ctrl+F5 (phone: clear the site cache).';
  document.body.appendChild(b);
}
// the card descriptions database (written texts) and the camera config load in the background; the game starts with the
// generated card texts and the default cameras, and shows the loaded ones as soon as they arrive
CardText.setMode(Settings.get('cardText') === 'written' ? 'written' : 'generated');
fetch(CardText.URL, { cache: 'no-cache' })
  .then(r => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))))
  .then(j => CardText.load(j))
  .catch(e => {
    CardText.load(null);
    console.warn(
      '[text] ' + CardText.URL + ' not loaded: the written descriptions are not available (' + e.message + ')'
    );
  });
CameraCfg.onChange(c => {
  ortho.near = c.top.near;
  ortho.far = c.top.far;
  camera.fov = c.classic.fov;
  camera.near = c.classic.near;
  camera.far = c.classic.far;
  camera.updateProjectionMatrix();
  controls.maxPolarAngle = (c.classic.maxPolarDeg * Math.PI) / 180;
  fitOrtho();
  if (tv.on) placeTop();
  else if (typeof View3D === 'undefined' || !View3D.placeSeatCamera(ui.camAngle)) {
    const pose = CameraCfg.classicPose(c, ui.camAngle);
    camera.position.fromArray(pose.position);
    controls.target.fromArray(pose.target);
  }
  ui.dirty = true;
});
CameraCfg.load();
setTopView(true); // default camera: top view
sync();
// the cards are files (cards/*.json): the menu opens once they are read
EngineCards.load()
  .then(() => CardArt.preload(EngineCards.all().map(c => c.art))) // the art files (card-view.js): at most 8 s, then the placeholders
  .then(() => {
    MenuUI.show();
    const bad = EngineCards.errors.concat(EngineDecks.pool().errors);
    if (!bad.length) return;
    console.error('[cards] ' + bad.join('\n'));
    confirmBox(
      location.protocol === 'file:'
        ? 'The cards could not be read: a page opened by double-click may not read files. Open the game through a web server (python -m http.server in the project folder).'
        : 'Cards that could not be read (the others still work): ' + bad.slice(0, 6).join('; '),
      'OK',
      'Close'
    );
  });
function frame() {
  // a hidden tab: no rendering, and the animations are fast-forwarded (the camera arrives, cards land) so the game logic never waits for them
  let busy;
  if (document.hidden) {
    busy = false;
    for (let i = 0; i < 70 && animate(); i++);
  } else busy = animate();
  if (typeof View3D === 'undefined' || !View3D.ownsCamera()) controls.update(); // a camera animation drives the camera
  if (ui.hoverDirty && !ui.drag) {
    ui.hoverDirty = false;
    updateHover();
  }
  const now = performance.now();
  if (!document.hidden && (busy || ui.dirty || (ui.pulse && now - ui.lastPulse > 33))) {
    ui.dirty = false;
    ui.lastPulse = now;
    if (typeof View3D === 'undefined' || !View3D.render(renderer, scene, cam)) renderer.render(scene, cam); // the 3D hands are drawn over the board
  }
}
(function loop() {
  // idle = no rendering, no raycasts
  requestAnimationFrame(loop);
  frame();
})();
setInterval(() => {
  if (document.hidden && Settings.get('runHidden')) frame(); // animation frames stop in a hidden tab: a timer drives the frame instead
}, 250);
