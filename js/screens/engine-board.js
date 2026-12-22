// engine-board.js - the 3D board: Vs Bot, Vs Self and replays (owner 2026-12-10). A client only: it
// runs in its own page (client.html, one per seat, owner 2026-12-11 "as from two different machines"), draws the seat view the game
// manager sent (js/game/engine-link.js), sends only explicit commands to it and works out no rules (what a click means comes from
// js/game/engine-client.js, tested). It has its own scene and renderer and uses the drawing helpers of js/view (card faces, art,
// badges, glow, sword, zone sizes and labels, icons). Its DOM lives in a shadow root that loads the stylesheets (#hp, #stack, #inspect,
// #fn ..).
// The player may act while things still move: meshes always glide to the newest view, flying cards are only decoration.
const EngineBoard = (function () {
  const C = EngineClient,
    L = EngineTableLogic,
    P = ['Player', 'Opponent'], // css names of the two owners
    KINDS = { stackEmpty: 'stack' }, // the stop icons' names in js/view/icons.js
    STOP_TEXT = {
      stackEmpty: 'stack empty',
      value: 'the Value spell put on the stack',
      combat: 'the Combat spell put on the stack',
      passing: 'the Passing spell put on the stack',
    },
    STEPS = { start: 'Start step', main: 'Main phase' }, // the avatar turn's steps
    FLY_MS = 1100;
  const CSS = `
    :host { position: fixed; inset: 0; z-index: 39; background: var(--scene-bg); }
    :host([hidden]) { display: none; }
    .wrap.pileOpen #turnStrip { opacity: 0; pointer-events: none; }
    #inspect .avbox { margin-top: 6px; font-size: 12px; }
    .ask { border-color: var(--accent); }
    #pick .note { margin: 0; line-height: 1.4; }
    #pick .tnm small { display: block; font-weight: 400; opacity: 0.8; line-height: 1.35; }
    #pick .trow .ord { min-width: 18px; font-weight: 700; color: var(--gold); }
    #pick .trow.mine { background: rgba(141, 184, 245, 0.32); } #pick .trow.foe { background: rgba(240, 160, 156, 0.32); }
    .tby { font-size: 11px; font-weight: 600; line-height: 1.3; margin-top: 2px; }
    .tby .mine { color: #8db8f5; } .tby .foe { color: #f0a09c; }
    .tby.small { font-size: 10px; }
    .tby .sec { color: #d9b3ff; }
    #tbyTags { position: fixed; inset: 0; pointer-events: none; z-index: 5; }
    .tby.board { position: fixed; left: 0; top: 0; white-space: nowrap; padding: 2px 6px; border-radius: 6px;
      background: rgba(5, 8, 22, 0.82); box-shadow: 0 0 0 1px rgba(201, 165, 74, 0.5); }
    .tby.board[hidden] { display: none; }
    #inspect .tgts .tgrow { font-size: 12px; }
    #pick .ohint { font-size: 11px; opacity: 0.75; line-height: 1.35; }
    #pick .tlist.olist { max-height: none; flex: 1 1 auto; }
    #pick .orow { cursor: grab; touch-action: none; user-select: none; }
    #pick .orow.dragging { opacity: 0.35; }
    #pick .orow.off { opacity: 0.5; }
    #pick .orow .onote { color: #f0c26a; }
    #pick .orow.dropAbove { box-shadow: 0 -3px 0 var(--gold); } #pick .orow.dropBelow { box-shadow: 0 3px 0 var(--gold); }
    #pick .octl { display: flex; flex-direction: column; gap: 2px; margin-left: auto; flex: none; }
    #pick .octl .xbtn { width: 26px; height: 22px; font-size: 11px; }
    #pick .ostk { opacity: 0.45; cursor: default; }
    #pick .otag { margin-left: auto; font-size: 10px; opacity: 0.8; white-space: nowrap; }
    #pick .odeck { background: #1d2733; border-style: dashed; font-weight: 600; } #pick .ostk.odeck { opacity: 0.7; }
    @media (pointer: fine) { #pick.order { max-height: min(78vh, 900px); width: min(420px, 60vw); } }
    #pick .sboxes { margin: 0 0 4px; font-size: 12px; font-weight: 400; }
    #stack .ll { font-size: 11px; line-height: 1.4; overflow-wrap: anywhere; }
    #stack .ll.ev { padding-left: 12px; font-size: 10px; opacity: .75; } #stack .ll.dbg { white-space: pre-wrap; font-family: monospace; } #stack .xbtn.on { color: var(--gold, #e8c66a); }
    #stack .ll.p { color: #8db8f5; } #stack .ll.o { color: #f0a09c; } #stack .ll.hit { padding-left: 8px; color: var(--fg); opacity: .8; }
    .float { position: fixed; left: 0; top: 0; z-index: 8; pointer-events: none; font: 700 30px var(--title-font); text-shadow: 0 0 5px #000, 0 2px 2px #000; }
    .float.bad { color: #ff6a5c; } .float.good { color: #6fe69a; }
    @media (orientation: landscape) {
      .wrap #status { top: calc(12px + env(safe-area-inset-top, 0px)); left: var(--stC, 50%); right: auto; transform: translateX(-50%);
        max-width: var(--stW, 34vw); width: max-content; box-sizing: border-box; }
      .wrap.narrow #status { top: calc(54px + env(safe-area-inset-top, 0px)); left: auto; right: 130px; transform: none; max-width: 300px; }
      .wrap.watching #status { top: calc(76px + env(safe-area-inset-top, 0px)); } /* below the replay controls of the page */
    }`;
  let root = null, // the shadow host
    $ = {}, // its elements
    link = null, // the line to the game manager: the last state it sent (js/game/engine-link.js)
    opts = {},
    mode = 'bot', // 'bot': Vs Bot (the manager plays the other seat), 'self': Vs Self (another client plays it)
    shown = true, // false: the page that holds this client hides it (it still plays its automatic steps, without animations)
    names = ['Player', 'Bot'],
    v = null, // the view on screen
    acts = [], // the legal commands of the seat on screen ([] while it does not have to act)
    timer = null,
    over = false,
    endBox = null, // closes the result dialog (a rematch started from the other client) // the result dialog was shown
    picks = [],
    binned = [], // the order question: the optional triggers dragged onto the bin (owner 2026-12-14)
    orderKey = null, // which order question orderRows belongs to
    orderRows = null, // the order question's rows, top to bottom as they go on the stack (owner 2026-12-16; EngineClient.orderStart)
    query = '',
    asker = null, // the id of the card whose cast / activation is asking (null: the top of the stack)
    wish = null, // {card, zone}: a unit dropped on a zone goes there when it resolves, if it can
    sel = null, // what the inspector shows: {obj} | {player}, pinned by a click
    hover = null, // ... while the mouse is over something
    allSpells = null, // the id of a card on the stack whose inspector shows all its spells, not only the one cast (owner 2026-12-16)
    openPile = null, // {p, k}
    showLog = false,
    lines = [],
    muted = new Set(), // cards that no longer stop the game (double click; a marker of this screen, no rule)
    lastCard = null, // the last clicked card, for the double click
    note = '';
  const open_ = () => !!root && !root.hidden;
  const myTurnToAct = () => link.waiting === v.seat;
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };

  // =============================================================== scene
  const S = {
    zones: {},
    piles: {},
    cards: new Map(),
    clouds: {},
    models: new Map(),
    pads: [],
    lift: [0, 0],
    dirty: true,
  };
  let R = null,
    scene3 = null,
    persp = null,
    ortho3 = null,
    orbit = null,
    raf = 0,
    top_ = { on: true, cx: 0, cz: 0, zoom: 1 },
    yaw = 0,
    cardsG = null,
    handAt = [0, 0],
    handMax = [0, 0];
  const cam3 = () => (top_.on ? ortho3 : persp);
  const rc = new THREE.Raycaster(),
    v2 = new THREE.Vector2(),
    t3 = new THREE.Vector3();
  const rect = () => R.domElement.getBoundingClientRect();
  function zoneMesh(label, sub, color, x, z, w, d, owner, data) {
    const rot = owner ? Math.PI : 0,
      m = new THREE.Mesh(
        new THREE.BoxGeometry(w, 0.12, d),
        new THREE.MeshStandardMaterial({ color, roughness: 0.7, emissive: 0 })
      ),
      pl = new THREE.Mesh(
        new THREE.PlaneGeometry(w * 0.96, d * 0.96),
        new THREE.MeshBasicMaterial({ map: labelTexture(label, sub, w, d), transparent: true })
      );
    m.position.set(x, 0, z);
    pl.rotation.set(-Math.PI / 2, 0, rot);
    pl.position.y = 0.065;
    pl.raycast = () => {};
    m.add(pl);
    Object.assign(m.userData, data, { owner, plane: pl, base: 0 });
    scene3.add(m);
    return m;
  }
  function buildScene() {
    R = new THREE.WebGLRenderer({ antialias: true });
    R.setPixelRatio(Math.min(devicePixelRatio, 2));
    $.wrap.prepend(R.domElement);
    R.domElement.style.touchAction = 'none';
    scene3 = new THREE.Scene();
    scene3.background = new THREE.Color(cssHex('--scene-bg', 0x14161c));
    scene3.add(new THREE.AmbientLight(0xffffff, cssNum('--light-ambient', 0.75)));
    const sunL = new THREE.DirectionalLight(0xffffff, cssNum('--light-sun', 0.6));
    sunL.position.set(6, 14, 8);
    scene3.add(sunL);
    const c = CameraCfg.get();
    persp = new THREE.PerspectiveCamera(c.classic.fov, 1, c.classic.near, c.classic.far);
    ortho3 = new THREE.OrthographicCamera(-1, 1, 1, -1, c.top.near, c.top.far);
    orbit = new THREE.OrbitControls(persp, R.domElement);
    orbit.maxPolarAngle = (c.classic.maxPolarDeg * Math.PI) / 180;
    orbit.enabled = false;
    orbit.addEventListener('change', () => (S.dirty = true));
    const tableM = new THREE.Mesh(
      new THREE.BoxGeometry(21, 0.3, 25),
      new THREE.MeshStandardMaterial({ color: cssHex('--table-color', 0x353c4f), roughness: 0.9 })
    );
    tableM.position.y = -0.25;
    scene3.add(tableM);
    S.pads = [0, 1].map(p => {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(21, 0.02, 12.5),
        new THREE.MeshStandardMaterial({ color: GROUND_DIM.getHex(), roughness: 0.9 })
      );
      m.position.set(0, -0.09, p ? -6.25 : 6.25);
      scene3.add(m);
      return m;
    });
    const look = [
      { front: PLY, back: PLY_D, side: cssHex('--side-p1', 0x2f4466), hand: cssHex('--hand-p1', 0x2a3b57) },
      { front: OPP, back: OPP_D, side: cssHex('--side-p2', 0x5e3239), hand: cssHex('--hand-p2', 0x4a2a30) },
    ];
    const rowZ = { front: zRow(2), back: zRow(3) };
    S.hands = [];
    for (const p of [0, 1]) {
      const sg = p ? -1 : 1;
      // facing zones share a column: both halves run thumb to pinky from left to right (owner 2026-12-05)
      for (const row of ['front', 'back'])
        for (let col = 0; col < 5; col++) {
          const key = 'z' + p + row[0] + col,
            x = (col - 2) * PX,
            z = sg * rowZ[row];
          S.zones[key] = zoneMesh(
            row === 'front' ? 'Front' : 'Back',
            'Col ' + (col + 1),
            look[p][row],
            x,
            z,
            TILE_W,
            TILE_D,
            p,
            { zone: key }
          );
          const m = new THREE.Mesh(cloudGeo, cloudHide);
          m.position.set(x, 0.2, z);
          m.raycast = () => {};
          m.visible = false;
          scene3.add(m);
          S.clouds[key] = m;
        }
      for (const [k, label, x, row] of [
        ['deck', 'Deck', SX, 'back'],
        ['gy', 'Graveyard', SX, 'front'],
        ['extra', 'Extra Deck', -SX, 'back'],
        ['exile', 'Exile', -SX, 'front'],
      ]) {
        const zm = zoneMesh(label, null, look[p].side, sg * x, sg * rowZ[row], TILE_W, TILE_D, p, { pile: { p, k } }),
          card = new THREE.Mesh(cardGeo, cardMat(null, true, p ? Math.PI : 0)),
          badge = new THREE.Mesh(badgeGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
        card.raycast = badge.raycast = () => {};
        zm.add(card, badge);
        S.piles[p + k] = { zm, card, badge, n: -1 };
      }
      S.hands[p] = zoneMesh('', null, look[p].hand, 0, sg * HZ, HAND_W, HAND_D, p, { hand: p });
    }
    cardsG = new THREE.Group();
    scene3.add(cardsG);
  }
  function fit() {
    if (!open_()) return;
    R.setSize(innerWidth, innerHeight, false); // css sizes the canvas (portrait: a band of the window, drawn sharper)
    const r = rect(),
      a = r.width / Math.max(1, r.height);
    persp.aspect = a;
    persp.updateProjectionMatrix();
    const T = CameraCfg.get().top,
      h = Math.max(T.minHalfHeight, T.halfHeightAspect / a) / top_.zoom;
    Object.assign(ortho3, { left: -h * a, right: h * a, top: h, bottom: -h });
    ortho3.updateProjectionMatrix();
    placeCam();
    measure();
  }
  function placeCam() {
    const s = Math.sin(yaw),
      c = Math.cos(yaw);
    ortho3.up.set(-s, 0, -c);
    ortho3.position.set(top_.cx, CameraCfg.get().top.height, top_.cz);
    ortho3.lookAt(top_.cx, 0, top_.cz);
    ortho3.updateMatrixWorld();
    S.dirty = true;
  }
  // the side view: behind the seat, low enough to see the models stand
  function placeSide() {
    const sg = v && v.seat ? -1 : 1,
      a = rect().width / Math.max(1, rect().height),
      far = Math.max(1, 1.25 / a); // a narrow screen stands further back
    persp.position.set(sg * 3 * far, 17 * far, sg * 21 * far);
    orbit.target.set(0, 0, sg * 1.5);
    orbit.update();
    S.dirty = true;
  }
  function setTop(on) {
    top_.on = on;
    orbit.enabled = !on;
    if (on) Object.assign(top_, { cx: 0, cz: 0, zoom: 1 });
    else placeSide();
    $.viewBtn.textContent = on ? 'Side view' : 'Top view';
    $.help.textContent = on
      ? 'Drag: pan · Wheel: zoom · Right click: pass'
      : 'Drag: orbit · Wheel: zoom · Right-drag: pan';
    fit();
    syncModels();
  }
  const project = (x, y, z) => {
    const r = rect();
    cam3().updateMatrixWorld();
    t3.set(x, y, z).project(cam3());
    return { x: r.left + ((t3.x + 1) / 2) * r.width, y: r.top + ((1 - t3.y) / 2) * r.height };
  };
  // where something is on screen: a card or summon, a zone, a player's bar, a stack row, else its pile
  function at(x) {
    const box = e => {
      const b = e.getBoundingClientRect();
      return { x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 };
    };
    if (typeof x === 'number') return box($.hpr[x]);
    const m = S.cards.get(x) || S.zones[x];
    if (m) return project(m.position.x, m.position.y + 0.1, m.position.z);
    const row = $.stack.querySelector('[data-id="' + x + '"]');
    if (row) return box(row);
    const o = v && v.objs[x],
      pl = o && o.place && S.piles[o.owner + o.place.at];
    return pl ? project(pl.zm.position.x, 0.1, pl.zm.position.z) : null;
  }

  // ---- the view -> meshes (they glide to their place in frame())
  let deaths = 0; // death animations started by the last syncScene (render waits for them)
  function syncScene() {
    deaths = 0;
    const want = new Map(),
      swords = C.swordIds(v), // every unit holding an attack counter, both sides (owner 2026-12-19), not only while you can act
      canAct = new Set(acts.map(c => c.card || c.obj).filter(Boolean)),
      attackers = new Set(
        acts
          .filter(c => c.t === 'attack')
          .map(c => c.obj)
          .concat(
            v.stack
              .map(id => v.objs[id])
              .filter(o => o.type === 'attack')
              .map(o => o.source)
          )
      );
    for (const p of [0, 1]) {
      const ids = v.piles.hand[p],
        r = scrollSpread(ids.length, HAND_W - CW - 0.4, 1.75, CW * 0.42, handAt[p]);
      handAt[p] = r.s;
      handMax[p] = r.max;
      ids.forEach((id, i) =>
        want.set(id, {
          x: r.xs[i] * (p ? -1 : 1),
          z: p ? -HZ : HZ,
          y: 0.1 + i * 0.02,
          side: p,
          rot: p ? Math.PI : 0,
          from: 'deck',
        })
      );
    }
    for (const z of Object.values(v.zones)) {
      const zm = S.zones[z.key],
        n = z.supports.length,
        put = (id, up, back) => {
          const sg = v.objs[id].controller ? 1 : -1; // supports peek out at the top edge of the card, where the name is
          want.set(id, {
            x: zm.position.x,
            z: zm.position.z + sg * back,
            y: 0.11 + up,
            side: z.owner,
            rot: v.objs[id].controller ? Math.PI : 0,
            zone: z.key,
          });
        };
      z.supports.forEach((id, i) => put(id, (n - 1 - i) * 0.085, Math.min(0.3, 0.9 / n) * (i + 1)));
      if (z.main) put(z.main, n * 0.085 + (attackers.has(z.main) ? ATTACK_RAISE : 0), 0);
    }
    for (const [id, w] of want) {
      const o = v.objs[id],
        def = C.face(o),
        mat = cardMat(def, !def, w.rot);
      let m = S.cards.get(id);
      if (!m) {
        m = new THREE.Mesh(cardGeo, mat);
        const d = S.piles[o.owner + 'deck'].zm.position;
        if (w.from === 'deck') m.position.set(d.x, w.y, d.z);
        else m.position.set(w.x, w.y + 2.5, w.z); // a summon lands from above
        m.userData.by = m.position.y;
        cardsG.add(m);
        S.cards.set(id, m);
      } else if (m.material !== mat) m.material = mat;
      Object.assign(m.userData, { id, tx: w.x, ty: w.y, tz: w.z, side: w.side, zoneKey: w.zone || null, dying: false });
      const b = C.badges(o);
      setBadges(m, b ? Object.assign(b, { opp: v.seat === 1 }) : null);
      setGlow(m, canAct.has(id));
      setSword(m, swords.has(id), !!w.rot); // the tip points at the controller's foe
      setMute(m, muted.has(id));
    }
    for (const [id, m] of S.cards)
      if (!want.has(id) && !m.userData.dying) {
        // left the table: glide to its pile. A card on the stack is carried there by its flight
        const o = v.objs[id],
          pl = o && o.place && S.piles[o.owner + o.place.at];
        setGlow(m, false);
        setSword(m, false);
        if (!pl) {
          cardsG.remove(m);
          S.cards.delete(id);
          continue;
        }
        Object.assign(m.userData, { tx: pl.zm.position.x, ty: 0.2, tz: pl.zm.position.z, dying: true });
        // a summon that died plays its death first, then glides to the GY (owner 2026-12-14): combat, spell damage or plain
        if (o.place.at === 'gy' && o.died && m.userData.zoneKey && DEATH[o.died]) {
          m.userData.anim = { kind: o.died, t0: performance.now(), x: m.position.x, y: m.userData.by, z: m.position.z };
          deaths++;
        }
      }
    for (const p of [0, 1])
      for (const k of ['deck', 'extra', 'gy', 'exile']) {
        const pl = S.piles[p + k],
          n = v.players[p].counts[k],
          list = pileIds(p, k),
          topO = k === 'deck' ? (v.known[p].find(x => x.pos === 1) || {}).id : list[0],
          // exiled face down: a card back on the table for its owner too (the pile's list names it for them)
          def = ((v.objs[topO] || {}).place || {}).down ? null : C.face(v.objs[topO]),
          mat = cardMat(def, !def, p ? Math.PI : 0);
        const held = pl.hold > performance.now(); // a mill animation shows the cards landing one by one (mill below)
        pl.badge.visible = n > 0;
        if (!held) {
          pl.card.visible = n > 0;
          pl.zm.userData.plane.visible = !n;
          if (pl.card.material !== mat) pl.card.material = mat;
        }
        const h = 0.02 + 0.01 * Math.min(n, 40),
          sg = v.seat ? -1 : 1;
        pl.card.scale.y = h / 0.08;
        pl.card.position.y = 0.06 + h / 2;
        pl.badge.position.set(sg * (CW / 2 - 0.25), 0.08 + h, sg * (CD / 2 - 0.25));
        pl.badge.rotation.set(-Math.PI / 2, 0, v.seat ? Math.PI : 0);
        if (pl.n !== n) {
          pl.n = n;
          pl.badge.material.map = badgeTexture(n, '#1d2230', '#5a6378');
          pl.badge.material.needsUpdate = true;
        }
        // something in this pile can be used or picked now
        const hot =
          p === v.seat && (list.some(id => canAct.has(id)) || (k === 'deck' && v.known[p].some(x => canAct.has(x.id))));
        pl.zm.userData.base = hot ? ZONE_FX.action : 0;
      }
    const c = v.choice && !v.choice.waiting ? v.choice : null;
    for (const z of Object.values(v.zones)) {
      const zm = S.zones[z.key],
        cl = S.clouds[z.key],
        ok = !!c && c.options.includes(z.key);
      zm.visible = z.usable !== false; // an unusable zone vanishes from the board
      zm.userData.base = ok ? (picks.includes(z.key) ? ZONE_FX.current : ZONE_FX.valid) : 0;
      cl.visible = !!(z.cloud || z.covered);
      cl.material = z.cloud ? (ok ? cloudHot : cloudHide) : cloudOwn;
    }
    paintZones();
    syncModels();
    const goal = v.seat ? Math.PI : 0;
    if (goal !== S.yawGoal) {
      S.yawGoal = goal;
      if (!top_.on) placeSide();
    }
    S.dirty = true;
  }
  // the side view: each main summon's art stands on its card
  function syncModels() {
    const want = new Set();
    if (!top_.on && v)
      for (const z of Object.values(v.zones)) {
        const o = z.main && v.objs[z.main],
          def = C.face(o);
        if (!def) continue;
        want.add(z.main);
        if (S.models.has(z.main)) continue;
        const g = artModel3D(def, 1.5);
        g.traverse(x => (x.raycast = () => {}));
        scene3.add(g);
        S.models.set(z.main, g);
      }
    for (const [id, g] of S.models)
      if (!want.has(id) && !((S.cards.get(id) || {}).userData || {}).anim) {
        scene3.remove(g);
        g.userData.dispose();
        S.models.delete(id);
      }
    S.dirty = true;
  }
  // an art file arrived (owner 2026-12-16): the card faces were drawn again on their own canvases (card-view.js), so the board only
  // needs a frame; a model still showing the placeholder for that file is built again
  if (typeof CardArt !== 'undefined')
    CardArt.onLoad(path => {
      if (!scene3) return; // the board was never opened
      let again = false;
      for (const [id, g] of S.models) {
        const o = v && v.objs[id],
          def = C.face(o);
        if (!def || (def.art || CardArt.pathOf(def.id)) !== path) continue;
        if (!g.children.some(x => x.userData.placeholder)) continue;
        scene3.remove(g);
        g.userData.dispose();
        S.models.delete(id);
        again = true;
      }
      if (again) syncModels();
      S.dirty = true;
    });
  let hot = null; // the mesh under the mouse
  function paintZones() {
    for (const m of Object.values(S.zones).concat(
      Object.values(S.piles).map(x => x.zm),
      S.hands
    ))
      m.material.emissive.setHex(m === hot ? (m.userData.base ? ZONE_FX.hover : ZONE_FX.plain) : m.userData.base);
    S.dirty = true;
  }
  // ---- death animations (owner 2026-12-14): the card and its model on the board, DEATH_MS long, then the card glides to the GY.
  // combat: knocked back, tumbling over; spell: burns up, spinning while it rises and shrinks; plain (sacrificed, moved by a
  // spell, died with its main): sinks into the ground
  const DEATH_MS = 850,
    DEATH_RING = { combat: 0xff3b3b, spell: 0xffa020, plain: 0x9aa4b8 }; // a ring spreading on the board: what killed it, at a glance
  const DEATH = {
    combat: (t, s) => ({ dy: Math.sin(Math.PI * t) * 1.1, dz: s * 1.3 * t, rx: s * 2.2 * t, ry: 0, k: 1, ky: 1 }),
    spell: t => ({ dy: 0.7 * t, dz: 0, rx: 0, ry: 4 * Math.PI * t * t, k: 1 - 0.85 * t, ky: 1 - 0.85 * t }),
    plain: t => ({ dy: -0.45 * t, dz: 0, rx: 0, ry: 0, k: 1 - 0.3 * t, ky: Math.max(0.03, 1 - t) }),
  };
  // one frame of a death; false = it is over (the card is back to normal and glides on, its model goes)
  function deathFrame(id, m, u) {
    const a = u.anim,
      t = Math.min(1, (performance.now() - a.t0) / DEATH_MS),
      g = S.models.get(id),
      side = u.side ? -1 : 1, // knocked back towards its own side
      f = DEATH[a.kind](t, side);
    if (!a.ring) {
      a.ring = new THREE.Mesh(
        new THREE.RingGeometry(0.35, 0.5, 40),
        new THREE.MeshBasicMaterial({
          color: DEATH_RING[a.kind],
          transparent: true,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      a.ring.rotation.x = -Math.PI / 2;
      scene3.add(a.ring);
    }
    a.ring.position.set(a.x, a.y + 0.05 + (S.lift[u.side] || 0), a.z);
    a.ring.scale.setScalar(1 + 2.2 * t);
    a.ring.material.opacity = 0.9 * (1 - t);
    if (t >= 1) {
      scene3.remove(a.ring);
      a.ring.geometry.dispose();
      a.ring.material.dispose();
      delete u.anim;
      m.rotation.set(0, 0, 0);
      m.scale.set(1, 1, 1);
      if (g && !(v && Object.values(v.zones).some(z => z.main === id))) {
        scene3.remove(g);
        g.userData.dispose();
        S.models.delete(id);
      }
      S.dirty = true;
      return false;
    }
    m.position.set(a.x, a.y + f.dy + (S.lift[u.side] || 0), a.z + f.dz);
    m.rotation.set(f.rx, f.ry, 0);
    m.scale.set(f.k, 1, f.k);
    if (g) {
      if (!g.userData.base) g.userData.base = g.scale.clone();
      const b = g.userData.base;
      g.position.set(m.position.x, m.position.y + 0.06, m.position.z);
      g.rotation.set(f.rx, (u.side ? 0 : Math.PI) + f.ry, 0);
      g.scale.set(b.x * f.k, b.y * f.ky, b.z * f.k);
    }
    return true;
  }
  function frame() {
    raf = requestAnimationFrame(frame);
    if (!shown) return; // hidden: nothing drawn; the meshes glide to the newest view when it is shown again
    let busy = false;
    const step = (from, to, k) => {
      if (Math.abs(to - from) < 0.002) return to;
      busy = true;
      return from + (to - from) * k;
    };
    if (yaw !== S.yawGoal) {
      yaw = step(yaw, S.yawGoal, CameraCfg.get().seat.turnSpeed);
      placeCam();
    }
    for (const p of [0, 1]) {
      S.lift[p] = step(S.lift[p], !v.result && link.waiting === p ? BOARD_RISE : 0, 0.15); // the half of the player who must act rises
      S.pads[p].material.color.lerpColors(GROUND_DIM, GROUND_LIT, S.lift[p] / BOARD_RISE || 0);
    }
    for (const k in S.zones) {
      S.zones[k].position.y = S.lift[S.zones[k].userData.owner];
      S.clouds[k].position.y = 0.2 + S.lift[S.zones[k].userData.owner];
    }
    for (const k in S.piles) S.piles[k].zm.position.y = S.lift[S.piles[k].zm.userData.owner];
    S.hands.forEach((m, p) => (m.position.y = S.lift[p]));
    let glow = false;
    for (const [id, m] of S.cards) {
      const u = m.userData;
      glow = glow || !!u.glow;
      if (drag && drag.on && drag.id === id) {
        busy = true;
        continue;
      }
      if (u.anim && deathFrame(id, m, u)) {
        busy = true;
        continue;
      }
      m.position.x = step(m.position.x, u.tx, 0.2);
      m.position.z = step(m.position.z, u.tz, 0.2);
      u.by = step(u.by, u.ty, 0.2);
      m.position.y = u.by + (S.lift[u.side] || 0);
      const s = step(m.scale.x, u === (hot && hot.userData) && !u.zoneKey ? 1.12 : 1, 0.3);
      m.scale.set(s, 1, s);
      if (u.dying && m.position.x === u.tx && m.position.z === u.tz) {
        cardsG.remove(m);
        S.cards.delete(id);
      }
      const g = S.models.get(id);
      if (g) {
        g.position.set(m.position.x, m.position.y + 0.06, m.position.z);
        g.rotation.y = (v.objs[id] || {}).controller ? 0 : Math.PI;
      }
    }
    if (glow) {
      glowMat.opacity = 0.3 + 0.7 * Math.pow(0.5 + 0.5 * Math.sin((performance.now() / 1000) * 2.6), 2);
      if (performance.now() - (S.pulse || 0) > 33) ((S.pulse = performance.now()), (busy = true));
    }
    if (orbit.enabled) orbit.update();
    drawMarks();
    placeRoles();
    if (busy || S.dirty) {
      S.dirty = false;
      R.render(scene3, cam3());
    }
  }

  // the middle strip (owner 2026-12-18 A4; owner 2026-12-19: part of the board): the viewing seat's Combat / Passing spells as
  // plaques lying flat on the board's centre line, between the two front rows. They zoom and tilt with the camera like the zones,
  // are clicked through the raycast (userData.role), stay while a pile panel or a question is open (greyed when not usable now)
  // and are never drawn for the other seat (each client draws its own). S.roleBtns: [{id, text, cmd}] as last drawn
  const PLAQUE_W = 2.4,
    PLAQUE_D = 0.8,
    PLAQUE_GAP = 0.5;
  let rolesG = null;
  function plaqueTexture(text, on, kind) {
    const c = document.createElement('canvas'),
      k = 128; // pixels per world unit, like the zone labels
    c.width = Math.round(PLAQUE_W * k);
    c.height = Math.round(PLAQUE_D * k);
    const g = c.getContext('2d');
    g.fillStyle = on ? cssStr(kind === 'passing' ? '--btn-pass' : '--btn-atk', '#6a2a30') : '#4a4a4a';
    g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = on ? 'rgba(201,165,74,0.9)' : 'rgba(201,165,74,0.35)'; // the gold frame of the cards
    g.lineWidth = 6;
    g.strokeRect(5, 5, c.width - 10, c.height - 10);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    let size = 46;
    for (; size > 10; size--) {
      g.font = 'bold ' + size + 'px sans-serif';
      if (g.measureText(text).width <= c.width * 0.86) break;
    }
    g.fillStyle = on ? '#ffffff' : '#b8b8b8';
    g.fillText(text, c.width / 2, c.height / 2 + 2);
    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 8;
    return tex;
  }
  function syncRoles(rb) {
    S.roleBtns = rb;
    if (!rolesG) {
      rolesG = new THREE.Group();
      scene3.add(rolesG);
    }
    while (rolesG.children.length < rb.length) {
      const m = new THREE.Mesh(
          new THREE.BoxGeometry(PLAQUE_W, 0.08, PLAQUE_D),
          new THREE.MeshStandardMaterial({ color: 0x2a2f3d, roughness: 0.8 })
        ),
        top = new THREE.Mesh(new THREE.PlaneGeometry(PLAQUE_W, PLAQUE_D), new THREE.MeshBasicMaterial());
      top.rotation.x = -Math.PI / 2;
      top.position.y = 0.041;
      top.raycast = () => {};
      m.add(top);
      m.userData.top = top;
      rolesG.add(m);
    }
    rolesG.children.forEach((m, i) => {
      const b = rb[i];
      m.visible = !!b;
      if (!b) return;
      m.position.set((i - (rb.length - 1) / 2) * (PLAQUE_W + PLAQUE_GAP), 0, 0);
      m.userData.role = b.id;
      const key = b.id + '|' + b.text + '|' + !!b.cmd;
      if (m.userData.key !== key) {
        m.userData.key = key;
        const mat = m.userData.top.material;
        if (mat.map) mat.map.dispose();
        mat.map = plaqueTexture(b.text, !!b.cmd, b.id);
        mat.needsUpdate = true;
      }
    });
    rolesG.rotation.y = v.seat ? Math.PI : 0; // read from the viewing seat's side, the Combat spell on its left
    placeRoles();
    S.dirty = true;
  }
  // between the two halves: half the higher lift (the half of the player who must act rises)
  function placeRoles() {
    if (rolesG) rolesG.position.y = -0.04 + Math.max(S.lift[0], S.lift[1]) / 2;
  }
  const roleTip = id =>
    id === 'passing'
      ? 'Your Passing spell: it ends your turn'
      : 'Your Combat spell: attack counters for your summoned units';

  // =============================================================== marks, arrows, flights
  const NS = 'http://www.w3.org/2000/svg',
    MARK =
      '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="14"/><circle cx="20" cy="20" r="5"/><path d="M20 1v9M20 30v9M1 20h9M30 20h9"/></svg>';
  const ptr = { x: -1, y: -1, mouse: false };
  const marks = new Map(),
    paths = [];
  function drawMarks() {
    const c = v.choice && !v.choice.waiting ? v.choice : null,
      on = new Set(c ? c.options.filter(x => ['table', 'stack', 'player'].includes(C.how(v, x))) : []);
    for (const [x, d] of marks)
      if (!on.has(x)) {
        d.remove();
        marks.delete(x);
      }
    for (const x of on) {
      const p = at(x);
      let d = marks.get(x);
      if (!d) {
        d = el('span', 'tmark board');
        d.innerHTML = MARK;
        $.marks.appendChild(d);
        marks.set(x, d);
      }
      d.hidden = !p;
      d.classList.toggle('sel', picks.includes(x));
      if (p) d.style.transform = 'translate(' + p.x + 'px,' + p.y + 'px)';
    }
    drawTags();
    // arrows: from what asks to the picks (and the mouse while picks are missing); else what the top of the stack aims at
    const A = [],
      from = c && C.source(v, asker),
      src = from ? at(from) : null;
    if (src && C.ask(v).list.length < c.options.length) {
      picks.forEach(x => A.push([src, at(x)]));
      if (ptr.mouse && picks.length < c.n) A.push([src, ptr]);
    } else if (!c) {
      const id = S.linkId || v.stack[0],
        o = id && v.objs[id];
      if (o && o.type === 'attack') {
        const z = v.zones[(S.cards.get(o.source) || { userData: {} }).userData.zoneKey];
        if (z) A.push([at(o.source), at('z' + (1 - o.controller) + 'f' + z.column)]);
      } else if (o) (o.targets || []).flat().forEach(x => A.push([at(id), at(x)]));
    }
    const ok = A.filter(([a, b]) => a && b);
    while (paths.length < ok.length) {
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('marker-end', 'url(#ebHead)');
      $.arrows.appendChild(p);
      paths.push(p);
    }
    paths.forEach((p, i) => {
      if (!ok[i]) return void (p.getAttribute('d') && p.setAttribute('d', ''));
      const [a, b] = ok[i],
        bend = Math.min(90, Math.hypot(b.x - a.x, b.y - a.y) * 0.25);
      p.setAttribute(
        'd',
        'M' + a.x + ' ' + a.y + ' Q' + (a.x + b.x) / 2 + ' ' + ((a.y + b.y) / 2 - bend) + ' ' + b.x + ' ' + b.y
      );
    });
  }
  // "Targeted by" under the summons and hand cards that a stack object targets (owner 2026-12-16); piles list it in their panel
  const tags = new Map();
  function drawTags() {
    const want = new Map();
    if (v) tbyOf(null); // refreshes the cache for this view
    if (v) {
      for (const id of new Set([...tbyCache.map.keys(), ...tbyCache.sec.keys()])) {
        const o = v.objs[id];
        if (
          v.zones[id]
            ? !secOf(id).length
            : !o || !o.place || !['board', 'hand'].includes(o.place.at) || !S.cards.get(id)
        )
          continue;
        want.set(id, tbyOf(id));
      }
    }
    for (const [id, d] of tags)
      if (!want.has(id)) {
        d.remove();
        tags.delete(id);
      }
    for (const [id, list] of want) {
      let d = tags.get(id);
      const key =
        list.map(t => t.id).join(',') +
        '|' +
        secOf(id)
          .map(t => C.secretWords(t))
          .join(',');
      if (!d || d.dataset.k !== key) {
        if (d) d.remove();
        d = tbyBlock(id, 'board');
        d.dataset.k = key;
        $.tags.appendChild(d);
        tags.set(id, d);
      }
      const p = at(id);
      d.hidden = !p;
      if (p)
        d.style.transform =
          'translate(' + Math.round(p.x) + 'px,' + Math.round(p.y + (v.zones[id] ? 0 : 26)) + 'px) translateX(-50%)';
    }
  }
  // a card flies from where it was to the stack panel (decoration: nothing waits for it but the bot and the automatic pass)
  function fly(o, from) {
    const def = C.face(v.objs[o.source] || o) || { id: '?', name: o.name, type: 'ability' },
      g = el('div', 'ghost'),
      b = $.stack.getBoundingClientRect(),
      img = new Image(),
      to = {
        x: b.left + b.width * (o.controller ? 0.6 : 0.4),
        y: Math.min(b.bottom - 40, b.top + 60 + v.stack.length * 44),
      },
      mid = { x: innerWidth / 2, y: innerHeight / 2 },
      pos = (p, s) => 'translate(' + (p.x - 70) + 'px,' + (p.y - 98) + 'px) scale(' + s + ')';
    g.style.setProperty('--tc', cardColor(def));
    if (def.id !== '?') img.src = artURL(def);
    g.append(
      img,
      el('b', '', def.name),
      el('i', '', { card: 'Spell', ability: 'Ability', trigger: 'Trigger' }[o.type] || '')
    );
    $.wrap.appendChild(g);
    const a = g.animate(
      [
        { transform: pos(from || to, 0.45), opacity: 0.9, easing: 'ease-out' },
        { transform: pos(mid, 1.4), offset: 0.35 },
        { transform: pos(mid, 1.4), offset: 0.7, easing: 'ease-in' },
        { transform: pos(to, 0.32), opacity: 0.7 },
      ],
      { duration: FLY_MS, fill: 'forwards' }
    );
    a.onfinish = a.oncancel = () => g.remove();
  }
  // milled cards fly one by one from their deck to their GY (owner 2026-12-16: "the cards were milled while my eye still focus on
  // where the popup was"); the GY pile shows each card as it lands. old = the view before, for the GY's top card until then
  const MILL_MS = 520,
    MILL_GAP = 240;
  function mill(list, old) {
    if (!list.length) return 0;
    const spot = (p, k) => {
      const z = S.piles[p + k].zm.position;
      return project(z.x, 0.1, z.z);
    };
    const pos = (q, sc) => 'translate(' + (q.x - 70) + 'px,' + (q.y - 98) + 'px) scale(' + sc + ')';
    const total = (list.length - 1) * MILL_GAP + MILL_MS;
    for (const p of new Set(list.map(m => m.p))) {
      const pl = S.piles[p + 'gy'],
        before = old.piles.gy[p],
        top = before.length ? C.face(old.objs[before[before.length - 1]]) : null;
      pl.hold = performance.now() + total + 50;
      pl.card.visible = !!top;
      pl.zm.userData.plane.visible = !top;
      if (top) pl.card.material = cardMat(top, false, p ? Math.PI : 0);
    }
    list.forEach(({ id, p }, i) => {
      const def = C.face(v.objs[id]);
      if (!def) return;
      const a = spot(p, 'deck'),
        b = spot(p, 'gy'),
        up = { x: (a.x + b.x) / 2, y: Math.min(a.y, b.y) - 70 },
        g = el('div', 'ghost'),
        img = new Image();
      g.style.setProperty('--tc', cardColor(def));
      img.src = artURL(def);
      g.append(img, el('b', '', def.name), el('i', '', 'Milled'));
      $.wrap.appendChild(g);
      const an = g.animate(
        [
          { transform: pos(a, 0.3), opacity: 0 },
          { transform: pos(a, 0.34), opacity: 1, offset: 0.1 },
          { transform: pos(up, 0.5), offset: 0.5 },
          { transform: pos(b, 0.32), opacity: 1 },
        ],
        { duration: MILL_MS, delay: i * MILL_GAP, easing: 'ease-in-out', fill: 'backwards' }
      );
      an.onfinish = an.oncancel = () => {
        g.remove();
        const pl = S.piles[p + 'gy'];
        pl.card.visible = true;
        pl.zm.userData.plane.visible = false;
        pl.card.material = cardMat(def, false, p ? Math.PI : 0);
        S.dirty = true;
      };
    });
    return total;
  }
  // a refused arrival (owner 2026-12-17, El Shaddoll Winda): the card whose map stopped it flies to the middle for a moment, so the
  // player sees why their spell did not summon; a source this seat cannot see shows as a card back, "hidden source"
  const FLASH_MS = 1300;
  function flashRefused(old) {
    if (!old || old.seat !== v.seat) return 0; // a game just shown, or the other seat: nothing new happened
    const seen = new Set(((old && old.refused) || []).map(r => r.seq)),
      list = (v.refused || []).filter(r => !seen.has(r.seq));
    list.forEach((r, i) => {
      const o = typeof r.source === 'string' ? v.objs[r.source] : null,
        def = o && !o.hidden ? C.face(o) : null,
        g = el('div', 'ghost'),
        img = new Image(),
        mid = { x: innerWidth / 2, y: innerHeight / 2 },
        pos = sc => 'translate(' + (mid.x - 70) + 'px,' + (mid.y - 98) + 'px) scale(' + sc + ')';
      g.style.setProperty('--tc', def ? cardColor(def) : '#8a7a4a');
      if (def) img.src = artURL(def);
      g.append(
        img,
        el('b', '', def ? def.name : typeof r.source === 'number' ? nameOf(r.source) : 'hidden source'),
        el('i', '', (r.name ? r.name + ' can’t arrive' : 'Arrival stopped') + (r.spell ? ' · ' + r.spell : ''))
      );
      $.wrap.appendChild(g);
      const an = g.animate(
        [
          { transform: pos(0.5), opacity: 0 },
          { transform: pos(1.4), opacity: 1, offset: 0.2 },
          { transform: pos(1.4), opacity: 1, offset: 0.8 },
          { transform: pos(1.2), opacity: 0 },
        ],
        { duration: FLASH_MS, delay: i * FLASH_MS, easing: 'ease-out', fill: 'backwards' }
      );
      an.onfinish = an.oncancel = () => g.remove();
    });
    return list.length ? list.length * FLASH_MS : 0;
  }
  function float(h) {
    const p = at(h.player != null ? h.player : h.id);
    if (!p) return;
    const d = el('div', 'float ' + (h.n < 0 ? 'bad' : 'good'), (h.n > 0 ? '+' : '') + h.n);
    $.wrap.appendChild(d);
    const a = d.animate(
      [
        { transform: 'translate(' + (p.x - 16) + 'px,' + (p.y - 20) + 'px) scale(1.5)', opacity: 1 },
        { transform: 'translate(' + (p.x - 16) + 'px,' + (p.y - 70) + 'px) scale(1)', opacity: 0 },
      ],
      { duration: 1300, easing: 'ease-out' }
    );
    a.onfinish = a.oncancel = () => d.remove();
  }

  // =============================================================== panels
  function build() {
    root = el('div');
    root.id = 'engineBoard';
    root.hidden = true;
    const sh = root.attachShadow({ mode: 'open' });
    for (const f of ['index', 'screens', 'skin', 'avatar']) {
      const l = el('link');
      l.rel = 'stylesheet';
      l.href = 'css/' + f + '.css';
      l.onload = fit;
      sh.appendChild(l);
    }
    sh.appendChild(el('style', '', CSS));
    const w = ($.wrap = el('div', 'wrap'));
    const hpr = (p, c) =>
      '<div class="hpr ' +
      c +
      '" data-p="' +
      p +
      '"><span></span><div class="av"></div><div class="bar"><i></i></div><b></b><div class="aps"></div></div>';
    w.innerHTML =
      '<div id="hud"><b></b></div><div id="status" role="status"></div><div id="menu" class="panel" hidden></div><div id="pick" class="panel" hidden></div><div id="setPanel" class="panel" hidden></div>' +
      '<div id="deckPanel" class="panel" hidden></div><div id="inspect" class="panel" hidden></div><div id="hp">' +
      hpr('Player', 'me') +
      hpr('Opponent', 'foe') +
      '</div><div id="stack"></div><button id="viewBtn" class="abtn">Side view</button><div id="help"></div><div id="fn"></div><div id="dbg"></div>' +
      '<div id="turnStrip" aria-label="Turn order"><div class="tshead"><span class="tsorn"></span>Turns<span class="tsorn"></span></div><div class="tslist"></div></div>' +
      '<svg id="tgtArrows"><defs><marker id="ebHead" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#ff3b3b"/></marker></defs></svg><div id="tgtMarks"></div><div id="tbyTags"></div>';
    sh.appendChild(w);
    document.body.appendChild(root);
    for (const id of [
      'hud',
      'status',
      'menu',
      'pick',
      'setPanel',
      'deckPanel',
      'inspect',
      'hp',
      'stack',
      'viewBtn',
      'help',
      'fn',
      'dbg',
      'turnStrip',
    ])
      $[id] = w.querySelector('#' + id);
    $.arrows = w.querySelector('#tgtArrows');
    $.marks = w.querySelector('#tgtMarks');
    $.tags = w.querySelector('#tbyTags');
    $.hpr = P.map(p => w.querySelector('.hpr[data-p="' + p + '"]'));
    $.viewBtn.onclick = () => setTop(!top_.on);
    $.hpr.forEach((r, p) => {
      r.onclick = () => (v.choice && pickOption(C.optionAt(v, p, null))) || pin({ player: p });
      r.onpointerenter = e => e.pointerType === 'mouse' && setHover({ player: p });
      r.onpointerleave = () => setHover(null);
    });
    buildStops();
    Layout.handles(w);
    buildScene();
    input();
    addEventListener('resize', fit);
    addEventListener('keydown', e => open_() && e.key === 'Escape' && !document.querySelector('.modal-bd') && escape());
  }
  // the positions some css rules read (--hpB, --dbgT, --fnB)
  function measure() {
    const set = (k, px) => root.style.setProperty(k, Math.ceil(px) + 'px'),
      box = e => e.getBoundingClientRect(),
      foe = box($.wrap.querySelector('.hpr.foe')),
      me = box($.wrap.querySelector('.hpr.me')),
      fn = box($.fn);
    set('--hpB', Math.max(box($.hp).bottom, 0) || foe.bottom);
    set('--foeB', foe.bottom);
    set('--meT', me.top);
    set('--fnB', fn.bottom);
    set('--dbgT', box($.dbg).top);
    const room = fn.left - foe.right - 24;
    $.wrap.classList.toggle('narrow', room < 260);
    set('--stC', foe.right + 12 + room / 2);
    set('--stW', room);
  }
  const nameOf = p => names[p] || 'Player ' + (p + 1);
  const artImg = def => {
    const i = new Image();
    i.alt = '';
    i.src = artURL(def);
    return i;
  };
  function button(text, cls, fn) {
    const b = el('button', 'abtn' + (cls ? ' ' + cls : ''), text);
    if (fn) b.onclick = fn;
    else b.disabled = true;
    return b;
  }
  function drawHp() {
    [0, 1].forEach(p => {
      const r = $.hpr[p],
        x = v.players[p],
        max = Math.max(1, x.startLife || link.game.life || 20);
      r.classList.toggle('me', p === v.seat);
      r.classList.toggle('foe', p !== v.seat);
      r.querySelector('span').textContent = nameOf(p);
      r.querySelector('b').textContent = x.life;
      r.querySelector('i').style.width = Math.max(0, Math.min(100, (x.life / max) * 100)) + '%';
      AvatarIcons.render(r.querySelector('.av'), {
        label: nameOf(p)[0].toUpperCase(),
        background: p ? '#5a1517' : '#13306e',
        color: p ? '#e7a09a' : '#a9c8f5',
        ring: '#c9a54a',
        title: nameOf(p),
      });
      r.querySelector('.aps').innerHTML =
        '<span class="apstar" title="Action point"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0L10 6L16 8L10 10L8 16L6 10L0 8L6 6Z"/></svg></span>'.repeat(
          Math.max(0, x.ap)
        );
      r.classList.toggle('tgt', !!v.choice && !v.choice.waiting && C.optionAt(v, p, null) === p);
      // whose turn it is (owner 2026-12-16): the turn player's avatar glows gold
      r.classList.toggle('turn', !v.result && v.turn.player === p);
    });
  }
  function askerName() {
    const id = C.source(v, asker);
    return id && v.objs[id] ? v.objs[id].name : null;
  }
  function drawStatus(q) {
    const t = v.turn,
      n = v.players[t.player].ap;
    $.status.classList.toggle('ask', !!q);
    $.status.textContent = note
      ? note
      : v.result
        ? L.turnLine(v)
        : q
          ? (v.resolving ? '(Resolving: the board shows the spell so far) ' : '') +
            q.title +
            (q.list.length
              ? ' Pick in the list.'
              : ' Click ' +
                (v.choice.options.every(x => C.how(v, x) === 'zone') ? 'a green zone.' : 'a marked target.'))
          : v.choice
            ? nameOf(v.choice.player) +
              ' is choosing…' +
              (v.resolving ? ' (resolving: the board shows the spell so far)' : '')
            : nameOf(t.player) +
              '’s turn · ' +
              (STEPS[t.step] || t.step) +
              ' (' +
              n +
              ' action point' +
              (n === 1 ? '' : 's') +
              ') · ' +
              (v.stack.length ? 'Stack: ' + v.stack.length : 'Stack empty') +
              (t.window ? ' · Stop: ' + (STOP_TEXT[t.window.kind] || t.window.kind) : '') +
              ' · ' +
              nameOf(link.waiting) +
              ' has priority';
  }
  // ---- the fusion panel (owner 2026-12-15): first the extra deck unit (its card and summon rule), then one row per material: the
  // ones picked, the one to pick now (its candidates, where they are; one that must be used is locked), the ones to come. A click
  // picks, Next / Fuse sends; Back takes the last answer back; Cancel fusion answers "none" (the engine's cancel)
  function drawFusion(q) {
    const c = v.choice,
      f = q.fusion,
      only = c.options.length === 1;
    if (only && !picks.length) picks = c.options.slice(); // the one answer, already in place: the player still confirms it
    const card = (id, cls, sub, fn) => {
      const o = v.objs[id] || {},
        def = C.face(o),
        b = el(fn ? 'button' : 'div', 'fuCard' + (cls ? ' ' + cls : ''));
      if (def) {
        b.style.setProperty('--tc', cardColor(def));
        b.appendChild(artImg(def));
      }
      const t = el('span', 'fuName', C.option(v, id).text || o.name || '?'),
        where = !o.place ? '' : o.place.at === 'hand' ? 'from your hand' : o.place.at === 'board' ? 'on the board' : '';
      if (sub || where) t.appendChild(el('small', '', [sub, where].filter(Boolean).join(' · ')));
      b.appendChild(t);
      if (fn) b.onclick = fn;
      b.onpointerenter = e => e.pointerType === 'mouse' && setHover({ obj: id });
      b.onpointerleave = () => setHover(null);
      return b;
    };
    const rule = id => {
      const o = v.objs[id],
        x = o && v.cards && v.cards[o.cardId];
      const boxes = ((x && x.boxes) || []).filter(b => b.kind === 'condition' || b.kind === 'materials');
      return boxes.length ? SpellBoxes.draw(boxes) : el('div', 'fuHint', 'No summon rule shown');
    };
    const choose = x => () => ((picks = picks[0] === x && !only ? [] : [x]), render());
    $.pick.replaceChildren(el('div', 'mt', q.title));
    if (f.step === 'unit') {
      const grid = el('div', 'fuGrid');
      for (const x of c.options) {
        const tile = el('div', 'fuTile' + (picks.includes(x) ? ' sel' : ''));
        tile.append(card(x, '', '', choose(x)), rule(x));
        grid.appendChild(tile);
      }
      $.pick.appendChild(grid);
    } else {
      const body = el('div', 'fuBody'),
        left = el('div', 'fuUnit'),
        slots = el('div', 'fuSlots');
      left.append(card(f.unit, 'big', ''), rule(f.unit));
      for (let i = 1; i <= f.of; i++) {
        const row = el('div', 'fuSlot' + (i < f.slot ? ' done' : i === f.slot ? ' now' : ' later'));
        row.appendChild(el('div', 'fuHead', 'Material ' + i + ': ' + f.slots[i - 1].replace(/^[^:]{1,20}: /, '')));
        if (i < f.slot) {
          const id = f.picked[i - 1];
          row.appendChild(card(id, 'mini', f.included.includes(id) ? '🔒 must be used' : '✓ picked'));
        } else if (i === f.slot) {
          const list = el('div', 'fuList');
          for (const x of c.options) {
            const lock = f.included.includes(x),
              b = card(x, picks.includes(x) ? 'sel' : '', lock ? '🔒 must be used' : '', choose(x));
            list.appendChild(b);
          }
          row.appendChild(list);
        } else row.appendChild(el('div', 'fuHint', 'Picked after material ' + (i - 1)));
        slots.appendChild(row);
      }
      body.append(left, slots);
      $.pick.appendChild(body);
    }
    const last = f.step === 'material' && f.slot === f.of,
      go = button(f.step === 'unit' ? 'Next: materials' : last ? 'Fuse' : 'Next material', 'c-go', () => answer(picks));
    go.disabled = picks.length !== 1;
    const r = el('div', 'pbtns');
    if (c.back) r.appendChild(button('Back', 'c-pass', () => send({ t: 'back' })));
    if (f.step === 'material' && c.min === 0) r.appendChild(button('Cancel fusion', 'c-pass', () => answer([])));
    else if (c.cancel) r.appendChild(button(cancelLabel(), 'c-pass', () => send({ t: 'cancel' })));
    r.appendChild(go);
    $.pick.appendChild(r);
  }
  // Cancel names what it takes back (owner 2026-12-19: "Cancel" read as cancelling the whole stack)
  const cancelLabel = () => C.cancelLabel(v.choice);
  // the buttons of a question: Confirm (with the picks made) and Cancel
  function askButtons(q) {
    const out = [];
    if (q.confirm && (v.choice.about || {}).kind === 'arrange') {
      // the arrange question: the rows top to bottom, the deck among them (EngineClient.orderAnswer)
      out.push(
        button('Confirm', 'c-go', () => answer(C.orderAnswer(orderRows || C.orderStart(v.choice), [], 'arrange')))
      );
    } else if (q.confirm && (v.choice.about || {}).kind === 'order') {
      // the order: the rows bottom up (the bottom one resolves first); the binned ones are left out (declined)
      out.push(button('Confirm', 'c-go', () => answer(C.orderAnswer(orderRows || C.orderStart(v.choice), binned))));
    } else if (q.confirm) {
      const b = button('Confirm (' + L.counter(v.choice, picks.length) + ')', 'c-go', () => answer(picks));
      b.disabled = !L.ready(v.choice, picks.length);
      out.push(b);
    }
    if (q.cancel) out.push(button(cancelLabel(), 'c-pass', () => send({ t: 'cancel' })));
    return out;
  }
  function drawButtons(q) {
    const kids = [];
    // the plaques (the avatar turn): kept during questions, pile panels, replays and after the game, greyed when not usable now
    syncRoles(C.roleButtons(v, q || v.result || mode === 'watch' ? [] : acts));
    if (mode === 'watch') return $.fn.replaceChildren(); // a replay only views (engine-vs.js)
    if (q && !q.panel) kids.push(...askButtons(q)); // an open panel holds them (under its search box)
    if (!q) C.buttons(acts, v).forEach(b => kids.push(button(b.text, b.cls, b.cmd && (() => sendChecked(b.cmd)))));
    if (!v.result) kids.push(button('Surrender', 'c-atk', surrender));
    else {
      kids.push(button('Rematch', 'c-go', rematch));
    }
    $.fn.replaceChildren(...kids);
  }
  const allEvents = () => Settings.get('engineLogEvents') === true;
  // questions with only one answer, per kind: true = answered by itself (the in-game Settings panel, owner 2026-12-15)
  const autoOne = () => Object.assign({}, Settings.get('engineAutoOne') || {});
  const AUTO_TEXT = {
    target: 'Targets',
    pick: 'Picks (cards to choose, discard ..)',
    material: 'Fusion materials',
    zone: 'Zones (where a summon goes)',
    mode: 'Modes',
    other: 'Other questions',
  };
  // the in-game Settings panel: which questions with only one answer are answered by themselves
  function openSettings() {
    const p = $.setPanel;
    if (!p.hidden) return void (p.hidden = true);
    const prefs = autoOne(),
      box = el('div', 'setList');
    for (const k of C.AUTO_KINDS) {
      const row = el('label', 'setRow'),
        cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = !!prefs[k];
      cb.onchange = () => {
        const now = autoOne();
        now[k] = cb.checked;
        Settings.set('engineAutoOne', now);
        next();
      };
      row.append(cb, el('span', '', AUTO_TEXT[k]));
      box.appendChild(row);
    }
    p.replaceChildren(
      el('b', '', 'Settings'),
      el('div', 'setHint', 'Answer by itself when a question has only one possible answer:'),
      box,
      button('Close', 'c-pass', () => (p.hidden = true))
    );
    p.hidden = false;
  }
  // the seat's whole log (the manager's history: every command and the events it made) as a text file
  function exportLog() {
    if (!link) return;
    link.history(msg => {
      const out = [
        'TPWTCH game log, seat ' + (v.seat + 1) + ' (' + names.join(' vs ') + '), ' + new Date().toISOString(),
        '',
      ];
      // turn by turn (owner 2026-12-14): a header at each turn's start step, a line at each step, each command with the step it
      // was sent in and as sent (JSON); the lines are this seat's (hidden information stays hidden), at the debug level (owner
      // 2026-12-17: the log is first for finding and reproducing bugs): [#step seq<frame] line {ids}, indented under its frame
      let turn = 0;
      const lines = list => {
        for (const d of list || []) {
          const t = d.replace(/^\s*\[[^\]]*\] /, ''),
            m = /^· (.+) (\S+) step(?: \{.*\})?$/.exec(t);
          if (m && m[2] === 'start') {
            turn++;
            out.push('', '══════ Turn ' + turn + ' · ' + m[1] + ' turn ══════');
          }
          if (m) out.push('── ' + m[1] + ' ' + m[2] + ' step ──');
          else if (!/^— .* turn starts —/.test(t)) out.push('    ' + d);
        }
      };
      for (const e of (msg && msg.log) || []) {
        const w = LogWords.entry(e, v.seat);
        if (e.start) {
          out.push('══════ Game start ══════');
          lines(w.startDebug);
        }
        out.push(
          '#' +
            e.n +
            (e.step ? ' [' + e.step + ']' : '') +
            (e.bug ? ' REFUSED (engine error)' : '') +
            ' ' +
            cmdText(e, v) +
            '   ' +
            JSON.stringify(e.cmd)
        );
        lines(w.debug);
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([out.join('\n') + '\n'], { type: 'text/plain' }));
      a.download = 'tpwtch-log-seat' + (v.seat + 1) + '-' + Date.now() + '.txt';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => (URL.revokeObjectURL(a.href), a.remove()), 1000);
    });
  }
  function drawStack() {
    const keep = $.stack.scrollTop,
      end = $.stack.scrollHeight - $.stack.clientHeight - keep < 40,
      head = el('div', 'sh'),
      flip = el('button', 'xbtn', '⇄');
    flip.title = flip.ariaLabel = 'Flip the panel: stack / game log';
    flip.onclick = () => ((showLog = !showLog), drawStack());
    head.append(el('span', '', showLog ? 'Log' : 'Stack · ' + (v.stack.length ? 'bottom resolves first' : 'empty')));
    if (showLog) {
      // All events: every engine event under its command, in this seat's words (owner 2026-12-12); Export: the whole log as a file
      const all = el('button', 'xbtn' + (allEvents() ? ' on' : ''), '≡'),
        exp = el('button', 'xbtn', '⤓');
      all.title = all.ariaLabel = allEvents() ? 'Commands only' : 'All events';
      all.onclick = () => (Settings.set('engineLogEvents', !allEvents()), drawStack());
      exp.title = exp.ariaLabel = 'Export the log';
      exp.onclick = exportLog;
      head.append(all, exp);
    }
    head.append(flip);
    $.stack.replaceChildren(head);
    if (showLog) {
      const full = allEvents();
      // the same lines as the exported log (owner 2026-12-15): the command, then what it did; the small lines (moves, passes,
      // questions, stops) only with All events
      lines.slice(-(full ? 400 : 200)).forEach(l => {
        if (l.t) $.stack.appendChild(el('div', 'll ' + l.c, l.t));
        if (full) (l.debug || []).forEach(t => $.stack.appendChild(el('div', 'll ev dbg', t)));
        else
          (l.ev || []).forEach((t, i) => {
            if (!(l.minor || []).includes(i)) $.stack.appendChild(el('div', 'll ev', t));
          });
      });
      $.stack.scrollTop = end ? $.stack.scrollHeight : keep;
      return;
    }
    v.stack
      .slice()
      .reverse() // the newest at the bottom
      .forEach(id => {
        const o = v.objs[id],
          d = el('div', 'sc ' + (o.controller ? 'o' : 'p') + (id === v.stack[0] ? ' top' : '')),
          sm = el('div', 'sm'),
          def = C.face(v.objs[o.source] || o);
        d.dataset.id = id;
        d.style.setProperty('--tc', def ? cardColor(def) : TYPES.ability.color);
        sm.append(
          el(
            'span',
            '',
            o.type === 'attack'
              ? 'Attack (no HP)'
              : o.role
                ? (o.role === 'value' ? 'Value' : o.role === 'combat' ? 'Combat' : 'Passing') + ' spell (no HP)'
                : (o.type === 'card' ? 'Spell' : o.type === 'trigger' ? 'Trigger' : 'Ability') +
                  ' · HP ' +
                  o.stackHp +
                  (o.stackHp <= -1 ? ' ✖ countered when it would resolve' : '')
          ),
          el('span', '', nameOf(o.controller))
        );
        d.append(el('b', '', o.name), sm);
        if ((o.by || []).length) d.append(el('div', 'sby', 'Set off by ' + o.by.map(b => b.name).join(', '))); // owner 2026-12-15
        d.onclick = () => (v.choice && pickOption(C.optionAt(v, id, null))) || pin({ obj: id });
        d.onpointerenter = e => e.pointerType === 'mouse' && ((S.linkId = id), setHover({ obj: id }));
        d.onpointerleave = () => ((S.linkId = null), setHover(null));
        $.stack.appendChild(d);
      });
  }
  // ---- the question panel: what cannot be clicked on the table, and the Confirm / Cancel of any question that needs Confirm (owner
  // 2026-12-12: under the search box, not in the corner; a question answered on the table opens the panel for them too)
  function drawPick(q) {
    $.pick.hidden = !q || !q.panel;
    $.pick.classList.toggle('fusion', !!(q && q.fusion));
    $.pick.classList.toggle('order', !!(q && ['order', 'arrange'].includes(((v.choice || {}).about || {}).kind)));
    if ($.pick.hidden) return;
    if (q.fusion) return drawFusion(q);
    if ((v.choice.about || {}).kind === 'order') return drawOrder(q);
    if ((v.choice.about || {}).kind === 'arrange') return drawArrange(q);
    const c = v.choice,
      box = el('div', 'tlist'),
      rows = [],
      keep = ($.pick.querySelector('.tlist') || {}).scrollTop || 0;
    $.pick.replaceChildren(el('div', 'mt', q.title));
    // the asking trigger's text scrolls on its own, so a long text (the node view) never pushes the answers out (owner 2026-12-14)
    if ((c.about || {}).trigger) {
      $.pick.appendChild(el('div', 'ptext')).appendChild(SpellBoxes.draw(c.about.trigger.boxes));
      const by = c.about.trigger.by || [];
      if (by.length) $.pick.appendChild(el('div', 'pby', 'Set off by ' + by.map(b => b.name).join(', ')));
    }
    (c.shown || []).forEach(id => {
      const o = v.objs[id];
      if (!o) return;
      const b = row(o, 'You see: ' + o.name, () => pin({ obj: id }));
      $.pick.appendChild(b);
    });
    function row(o, text, fn) {
      const def = C.face(o),
        b = el('button', 'abtn' + (def ? ' trow' : ''));
      if (def) {
        b.style.setProperty('--tc', cardColor(def));
        b.appendChild(artImg(def));
        b.onpointerenter = e => e.pointerType === 'mouse' && setHover({ obj: o.id });
        b.onpointerleave = () => setHover(null);
      }
      b.appendChild(el('span', 'tnm', text));
      b.onclick = fn;
      return b;
    }
    C.mineFirst(v, q.list).forEach(x => {
      const i = picks.indexOf(x),
        op = C.option(v, x),
        label = op.text,
        b = row(op.obj, label, () => pickOption(x));
      // the row's background in the log's colour of its owner (owner 2026-12-16)
      if (op.obj && op.obj.owner != null) b.classList.add(op.obj.owner === v.seat ? 'mine' : 'foe');
      if (op.sub) b.querySelector('.tnm').appendChild(el('small', '', op.sub));
      if (op.boxes) b.querySelector('.tnm').appendChild(SpellBoxes.draw(op.boxes));
      if (op.obj) b.querySelector('.tnm').append(tbyBlock(op.obj.id, 'small'));
      if (i >= 0) {
        b.classList.add('sel');
        if (c.n > 1) b.prepend(el('span', 'ord', i + 1));
      }
      rows.push([b, label.toLowerCase()]);
      box.appendChild(b);
    });
    if (q.list.length > 12) {
      const s = el('input', 'dctl'),
        show = () => rows.forEach(([b, t]) => (b.style.display = t.includes(query.trim().toLowerCase()) ? '' : 'none'));
      Object.assign(s, { type: 'search', placeholder: 'Type a name…', value: query });
      s.oninput = () => ((query = s.value), show());
      $.pick.appendChild(s);
      show();
    }
    const btns = askButtons(q);
    if (btns.length) {
      const r = el('div', 'pbtns');
      r.append(...btns);
      $.pick.appendChild(r);
    }
    if (q.list.length) $.pick.appendChild(box);
    box.scrollTop = keep;
  }
  // ---- the order question (owner 2026-12-16): the rows read like the stack panel, top to bottom as they go on the stack (the top one
  // goes on first and resolves last, the bottom one resolves first), under the objects already on the stack (greyed). ▲ / ▼ or a drag
  // moves a row; an optional trigger dragged onto the bin is skipped (a click on a binned one takes it back). Of once per turn siblings
  // only the bottom row counts, the ones above are greyed. No spell text on the rows: a click (or the mouse over it) shows the trigger
  // in the inspector. Confirm sends the rows bottom up (EngineClient.orderAnswer)
  function drawOrder(q) {
    const c = v.choice,
      tr = c.about.triggers || [],
      optional = x => !!(tr[+String(x).slice(1)] || {}).may;
    // a new order question (another one can follow at once, with the same option names): its own rows, nothing binned
    const key = JSON.stringify(tr.map(t => [t.self, t.spell, t.index]));
    if (key !== orderKey || !orderRows || orderRows.length !== c.options.length) {
      if (orderKey !== null && key !== orderKey) binned = [];
      orderKey = key;
      orderRows = C.orderStart(c);
    }
    const shown = orderRows.filter(x => !binned.includes(x)),
      grey = C.orderGreyed(c, orderRows, binned),
      keep = ($.pick.querySelector('.tlist') || {}).scrollTop || 0,
      box = el('div', 'tlist olist'),
      bin = c.options.some(optional) ? el('div', 'tbin') : null;
    $.pick.replaceChildren(
      el('div', 'mt', q.title),
      el(
        'div',
        'ohint',
        'Read like the stack: the top one goes on first and resolves last; the bottom one resolves first.'
      )
    );
    // the objects already on the stack, oldest on top, greyed: the new triggers go on below them
    v.stack
      .slice()
      .reverse()
      .forEach(id => {
        const o = v.objs[id];
        if (!o) return;
        const def = C.face(v.objs[o.source] || o),
          r = el('div', 'abtn trow ostk');
        if (def) {
          r.style.setProperty('--tc', cardColor(def));
          r.appendChild(artImg(def));
        }
        r.appendChild(el('span', 'tnm', o.name));
        r.appendChild(el('span', 'otag', 'on the stack'));
        box.appendChild(r);
      });
    shown.forEach((x, i) => {
      const op = C.option(v, x),
        b = el('div', 'abtn trow orow' + (grey.has(x) ? ' off' : '')),
        def = op.obj && C.face(op.obj),
        nm = el('span', 'tnm', op.text),
        ctl = el('span', 'octl'),
        up = el('button', 'xbtn', '▲'),
        dn = el('button', 'xbtn', '▼');
      b.dataset.x = x;
      if (def) {
        b.style.setProperty('--tc', cardColor(def));
        b.appendChild(artImg(def));
      }
      const spell = (((tr[+x.slice(1)] || {}).boxes || [])[0] || {}).name;
      if (spell) nm.textContent = op.text + ': ' + spell;
      if (op.sub) nm.appendChild(el('small', '', op.sub));
      if (grey.has(x))
        nm.appendChild(el('small', 'onote', 'Once per turn: the one lower down goes on the stack instead'));
      b.appendChild(nm);
      up.title = up.ariaLabel = 'Move up (goes on the stack earlier, resolves later)';
      dn.title = dn.ariaLabel = 'Move down (resolves earlier)';
      up.onclick = e => (e.stopPropagation(), moveRow(x, -1));
      dn.onclick = e => (e.stopPropagation(), moveRow(x, 1));
      if (i > 0) ctl.appendChild(up);
      if (i < shown.length - 1) ctl.appendChild(dn);
      b.appendChild(ctl);
      b.onpointerenter = e => e.pointerType === 'mouse' && setHover({ trig: x });
      b.onpointerleave = () => setHover(null);
      dragRow(b, x, box, bin && optional(x) ? bin : null);
      box.appendChild(b);
    });
    if (bin) {
      bin.appendChild(el('div', 'tbhd', '🗑 Drag optional triggers here to skip them'));
      binned.forEach(x => {
        const op = C.option(v, x),
          b = el('button', 'abtn trow binned');
        const def = op.obj && C.face(op.obj);
        if (def) {
          b.style.setProperty('--tc', cardColor(def));
          b.appendChild(artImg(def));
        }
        b.appendChild(el('span', 'tnm', op.text));
        b.onclick = () => ((binned = binned.filter(y => y !== x)), render());
        bin.appendChild(b);
      });
    }
    const r = el('div', 'pbtns');
    r.append(...askButtons(q));
    $.pick.append(r, box);
    if (bin) $.pick.appendChild(bin);
    box.scrollTop = keep;
  }
  // ---- the arrange question (owner 2026-12-19: one panel for every manual deck reorder): the cards looked at and the deck, top to
  // bottom; ▲ / ▼ or a drag moves a row. The cards above the deck go back on top in that order, the cards below it go to the bottom
  // in that order. When the cards may only go back on top (L4) the deck stays the last row
  function drawArrange(q) {
    const c = v.choice,
      key = 'arrange:' + c.options.join(',');
    if (key !== orderKey || !orderRows || orderRows.length !== c.options.length) {
      orderKey = key;
      orderRows = C.orderStart(c);
    }
    const keep = ($.pick.querySelector('.tlist') || {}).scrollTop || 0,
      box = el('div', 'tlist olist'),
      fixed = !c.about.bottom;
    $.pick.replaceChildren(
      el('div', 'mt', q.title),
      el(
        'div',
        'ohint',
        fixed
          ? 'Top to bottom: the first row goes back as the top card.'
          : 'Top to bottom: cards above the deck go back on top, cards below it go to the bottom, in this order.'
      )
    );
    const rows = fixed ? orderRows.filter(x => x !== 'deck') : orderRows;
    rows.forEach((x, i) => {
      const op = C.option(v, x),
        b = el('div', 'abtn trow orow' + (op.deck ? ' odeck' : '')),
        def = op.obj && C.face(op.obj),
        ctl = el('span', 'octl'),
        up = el('button', 'xbtn', '▲'),
        dn = el('button', 'xbtn', '▼');
      b.dataset.x = x;
      if (def) {
        b.style.setProperty('--tc', cardColor(def));
        b.appendChild(artImg(def));
      }
      b.appendChild(el('span', 'tnm', (op.deck ? '▤ ' : '') + op.text));
      up.title = up.ariaLabel = 'Move up';
      dn.title = dn.ariaLabel = 'Move down';
      up.onclick = e => (e.stopPropagation(), moveRow(x, -1));
      dn.onclick = e => (e.stopPropagation(), moveRow(x, 1));
      if (i > 0) ctl.appendChild(up);
      if (i < rows.length - 1) ctl.appendChild(dn);
      b.appendChild(ctl);
      if (op.obj) {
        b.onpointerenter = e => e.pointerType === 'mouse' && setHover({ obj: x });
        b.onpointerleave = () => setHover(null);
      }
      dragRow(b, x, box, null, op.obj ? { obj: x } : null);
      box.appendChild(b);
    });
    if (fixed) {
      const d = el('div', 'abtn trow ostk odeck');
      d.appendChild(el('span', 'tnm', '▤ ' + C.option(v, 'deck').text));
      box.appendChild(d);
    }
    const r = el('div', 'pbtns');
    r.append(...askButtons(q));
    $.pick.append(r, box);
    box.scrollTop = keep;
  }
  // a row of the order moved among the rows shown (binned ones keep their place in orderRows)
  function moveRow(x, d, at) {
    if (((v.choice || {}).about || {}).kind === 'arrange') {
      const fixed = !v.choice.about.bottom,
        shown = fixed ? orderRows.filter(y => y !== 'deck') : orderRows;
      orderRows = C.arrangeMove(v.choice, shown, x, d, at);
      return render();
    }
    const shown = orderRows.filter(y => !binned.includes(y)),
      moved = C.orderMove(shown, x, d, at);
    let k = 0;
    orderRows = orderRows.map(y => (binned.includes(y) ? y : moved[k++]));
    render();
  }
  // a row of the order question: a short press shows the trigger in the inspector; a drag (mouse or touch) moves it among the rows,
  // or, let go over the bin (optional triggers only), skips it
  function dragRow(b, x, box, bin, inspect) {
    b.onpointerdown = e => {
      if (e.button !== 0 || e.target.closest('button')) return;
      e.stopPropagation(); // not a drag of the whole panel
      const x0 = e.clientX,
        y0 = e.clientY,
        inside = (r, ev) =>
          ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
      let ghost = null;
      // where the row would go: the index among the rows shown, by the pointer's height
      const slot = ev => {
        const rows = [...box.querySelectorAll('.orow')];
        let j = rows.findIndex(r => ev.clientY < r.getBoundingClientRect().top + r.getBoundingClientRect().height / 2);
        if (j < 0) j = rows.length;
        const i = rows.indexOf(b);
        return j > i ? j - 1 : j;
      };
      const mark = ev => {
        const rows = [...box.querySelectorAll('.orow')],
          j = slot(ev),
          i = rows.indexOf(b),
          overBox = inside(box.getBoundingClientRect(), ev);
        rows.forEach(r => r.classList.remove('dropAbove', 'dropBelow'));
        if (overBox && j !== i && rows[j]) rows[j].classList.add(j < i ? 'dropAbove' : 'dropBelow');
        if (bin) bin.classList.toggle('over', inside(bin.getBoundingClientRect(), ev));
      };
      const move = ev => {
          if (!ghost && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 8) return;
          if (!ghost) {
            ghost = b.cloneNode(true);
            ghost.classList.add('tghost');
            document.body.appendChild(ghost);
            b.classList.add('dragging');
          }
          Object.assign(ghost.style, { left: ev.clientX + 'px', top: ev.clientY + 'px' });
          mark(ev);
        },
        up = ev => {
          removeEventListener('pointermove', move);
          removeEventListener('pointerup', up);
          removeEventListener('pointercancel', up);
          if (!ghost) {
            if (ev.type === 'pointerup') pin(inspect === undefined ? { trig: x } : inspect); // a short press: it in the inspector
            return;
          }
          ghost.remove();
          b.classList.remove('dragging');
          if (ev.type !== 'pointerup') return render();
          if (bin && inside(bin.getBoundingClientRect(), ev)) {
            binned = binned.concat([x]);
            return render();
          }
          if (inside(box.getBoundingClientRect(), ev)) return moveRow(x, slot(ev), true);
          render();
        };
      addEventListener('pointermove', move);
      addEventListener('pointerup', up);
      addEventListener('pointercancel', up);
    };
  }
  // ---- the inspector
  function setHover(h) {
    hover = h;
    drawInspect();
  }
  function pin(s) {
    sel = s;
    drawInspect();
    return true;
  }
  function head(title, close) {
    const h = el('div', 'phead'),
      x = el('button', 'xbtn', '×');
    x.ariaLabel = 'Close';
    x.onclick = close;
    h.append(el('b', '', title), x);
    return h;
  }
  // the text mode changed: the inspector and an open question show card text
  function redrawText() {
    drawInspect();
    if (!$.pick.hidden) drawPick(C.ask(v, askerName()));
  }
  // ---- the inspector's Maps section (owner 2026-12-16, always shown): what maps the function of x, newest first, and power / max HP
  // step by step (EngineClient.mapLines / statSteps)
  const mapsOpen = new Set(); // the map blocks whose Details are open
  function mapsBlock(x) {
    const lines = C.mapLines(v, x && x.maps),
      steps = C.statSteps(v, x || {});
    if (!lines.length) return '';
    const d = el('div', 'dmg maps');
    d.append(el('b', '', 'Maps'), ...steps.map(t => el('div', 'msteps', t)));
    // one block per map (owner 2026-12-19): what it changes + how long, where from, the source spell's written description; the
    // generated text behind Details (kept open across redraws)
    for (const m of lines) {
      const blk = el('div', 'mblk'),
        top = el('div', 'mtop');
      top.append(el('span', 'mname', m.name), el('span', 'mtag', m.tag));
      blk.append(top, el('div', 'msrc', m.source));
      if (m.desc) blk.appendChild(el('div', 'mdesc', m.desc));
      if (m.text) {
        const open = mapsOpen.has(m.key),
          t = el('button', 'mdet', (open ? '▾ ' : '▸ ') + 'Details');
        t.onclick = e => (e.stopPropagation(), mapsOpen[open ? 'delete' : 'add'](m.key), drawInspect());
        blk.appendChild(t);
        if (open) blk.appendChild(el('div', 'mtext', m.text));
      }
      d.appendChild(blk);
    }
    return d;
  }
  // what a click or hover on a zone shows: the summon standing there (its zone comes under it), else the zone alone
  function zoneSel(key) {
    const m = v.zones[key] && v.zones[key].main;
    return m && v.objs[m] && !v.objs[m].hidden ? { obj: m } : { zone: key };
  }
  // a zone of the board (owner 2026-12-16): alone for an empty zone, under the summon's own panel when one stands there
  function zoneBlock(key) {
    const z = v.zones[key];
    if (!z) return [];
    const name = L.zoneName(v, key),
      title = name[0].toUpperCase() + name.slice(1),
      out = [el('h3', 'zhead', title), el('div', 'meta', 'Zone')];
    if (z.cloud) return out.concat(el('div', 'where', 'Hidden from you (under a cloud)'));
    const stats = el('div', 'stats'),
      label = id => (v.objs[id] && !v.objs[id].hidden && v.objs[id].name) || 'a hidden summon';
    if (z.hp) stats.appendChild(el('span', 'stat', 'HP ' + z.hp.now + ' / ' + z.hp.max));
    if (z.usable === false) stats.appendChild(el('span', 'stat', 'Unusable'));
    out.push(
      stats,
      el(
        'div',
        'where',
        (z.main ? 'Main summon: ' + label(z.main) : 'Empty') +
          (z.supports.length ? ' · beneath: ' + z.supports.map(label).join(', ') : '')
      )
    );
    const t = (z.statuses || []).map(x => C.status(v, x)).filter(Boolean);
    if (t.length) {
      const d = el('div', 'dmg');
      d.append(el('b', '', 'Statuses'), ...t.reverse().map(x => el('div', '', '• ' + x)));
      out.push(d);
    }
    const sec = tbyBlock(z.key);
    if (sec) out.push(sec);
    const m = mapsBlock(z);
    if (m) out.push(m);
    return out;
  }
  function drawInspect() {
    const s = hover || sel,
      o = s && s.obj ? v.objs[s.obj] : null,
      // a trigger waiting in the order question (owner 2026-12-16): not on the stack yet, shown with its own spell only
      tq =
        s && s.trig && v.choice && (v.choice.about || {}).kind === 'order' && /^t\d+$/.test(s.trig)
          ? (v.choice.about.triggers || [])[+s.trig.slice(1)]
          : null;
    $.inspect.hidden = !s || (s.player == null && s.zone == null && !tq && (!o || o.hidden));
    if ($.inspect.hidden) return;
    if (tq) return drawTrigger(tq);
    const art = el('div', 'art'),
      body = el('div', 'pbody'),
      stats = el('div', 'stats'),
      stat = (t, pal) => {
        const x = el('span', 'stat', t);
        if (pal) x.style.cssText = 'background:' + pal[0] + ';box-shadow:inset 0 0 0 2px ' + pal[1] + ';color:#fff';
        stats.appendChild(x);
      },
      st = el('div', 'dmg'),
      statuses = list => {
        const t = (list || []).map(x => C.status(v, x)).filter(Boolean);
        if (t.length) st.append(el('b', '', 'Statuses'), ...t.reverse().map(x => el('div', '', '• ' + x)));
      },
      kids = [head('Inspect', () => ((sel = hover = null), drawInspect()))];
    if (!o && s.zone != null) {
      const z = v.zones[s.zone];
      $.inspect.style.setProperty('--tc', z && z.owner ? 'var(--p2-color)' : 'var(--p1-color)');
      art.textContent = L.zoneName(v, s.zone);
      body.append(...zoneBlock(s.zone));
    } else if (!o) {
      const p = s.player,
        x = v.players[p];
      art.textContent = nameOf(p);
      $.inspect.style.setProperty('--tc', p ? 'var(--p2-color)' : 'var(--p1-color)');
      [
        'Life ' + x.life,
        'Action points ' + x.ap,
        'Hand ' + x.counts.hand,
        'Deck ' + x.counts.deck,
        'GY ' + x.counts.gy,
        'Exile ' + x.counts.exile,
      ].forEach(t => stat(t));
      statuses(x.statuses);
      // the avatar (owner 2026-12-18): its character and every spell the player has now
      const av = [];
      if (x.avatar) {
        const box = el('div', 'avbox');
        box.appendChild(SpellBoxes.draw(x.boxes || []));
        av.push(box);
      }
      body.append(
        el('h3', '', nameOf(p)),
        el('div', 'meta', x.avatar ? 'Player · Avatar: ' + x.avatar.name : 'Player'),
        stats,
        st,
        ...av,
        mapsBlock(x)
      );
    } else {
      const def = C.face(o) || C.face(v.objs[o.source]),
        b = C.badges(o),
        pal = (PAL, [now, base]) => PAL[now < base ? 0 : now === base ? 1 : 2],
        isCard = o.type === 'card' || o.type === 'summon';
      $.inspect.style.setProperty('--tc', def ? cardColor(def) : TYPES.ability.color);
      if (def) art.appendChild(artImg(def));
      if (b && b.pw) stat('Power ' + b.pw[0], pal(PW_PAL, b.pw));
      if (b) stat((o.type === 'card' && !o.printed ? 'Spell HP ' : 'HP ') + b.hp[0], pal(HP_PAL, b.hp));
      if (o.type === 'card' && o.printed) stat('Spell HP ' + o.spellHp);
      if (o.stackHp != null) stat('Stack HP ' + o.stackHp);
      if ((o.by || []).length) stat('Set off by ' + o.by.map(x => x.name).join(', ')); // owner 2026-12-15
      // a card on the stack shows only the spell that is on the stack, its default spell (owner 2026-12-16: Kelbek and Agido cast as a
      // trigger showed every spell), like a trigger or an activate; "Show all spells" shows the others too
      const every = C.boxes(v, o),
        onStack = o.type === 'card' && o.place && o.place.at === 'stack',
        keepAt = every
          .map((x, i) => (!onStack || allSpells === o.id || x.kind === 'default' ? i : -1))
          .filter(i => i >= 0),
        cast = onStack ? every.filter(x => x.kind === 'default') : every,
        list = keepAt.map(i => every[i]),
        track = o.track ? keepAt.map(i => o.track[i]) : o.track,
        changed = o.type === 'summon' && !!o.boxes; // infected: the spells it has now
      if (list.length) kids[0].insertBefore(SpellBoxes.button(redrawText), kids[0].lastChild);
      const at_ = o.place ? o.place.at : '',
        where =
          {
            hand: 'In ' + nameOf(o.owner) + '’s hand',
            gy: 'In the graveyard',
            exile: o.place && o.place.down ? 'In exile, face down' : 'In exile',
            extra: 'In the extra deck',
            deck: 'In the deck',
            stack: 'On the stack',
            board: o.suppressed ? 'On the board, beneath another summon' : 'On the board',
          }[at_] || '';
      statuses(o.statuses);
      body.append(
        el('h3', '', o.name),
        el(
          'div',
          'meta',
          isCard
            ? C.typeLine(v, o) + (o.lesser ? ' · Lesser' : '')
            : { attack: 'Attack', trigger: 'Trigger', ability: 'Ability' }[o.type] || ''
        ),
        stats,
        changed ? el('div', 'meta', 'Its spells were changed. It has now' + (list.length ? ':' : ' no spells.')) : '',
        SpellBoxes.draw(list, track), // the engine's marks: If met, cost payable (its own objects only)
        onStack && every.length > cast.length
          ? button(
              allSpells === o.id ? 'Show only the spell cast' : 'Show all spells (' + every.length + ')',
              'c-pass allsp',
              () => {
                allSpells = allSpells === o.id ? null : o.id;
                drawInspect();
              }
            )
          : '',
        el(
          'div',
          'where',
          where +
            ' · ' +
            nameOf(o.owner) +
            (o.controller != null && o.controller !== o.owner ? ', controlled by ' + nameOf(o.controller) : '')
        ),
        targetsBlock(o),
        tbyBlock(o.id),
        st,
        mapsBlock(o)
      );
      // a summon on the board: its zone under it (scroll down)
      if (o.place && o.place.at === 'board' && o.place.zone) body.append(el('hr', 'zsep'), ...zoneBlock(o.place.zone));
    }
    kids.push(art, body);
    // a card in a pile has no place on the table to click: its abilities are here
    if (o && !hover && o.place && !['board', 'hand', 'stack'].includes(o.place.at)) {
      const a = C.menu(v, acts, o.id);
      if (a.length) {
        const bar = el('div', 'acts');
        a.forEach(m => bar.appendChild(button(m.text, 'c-go', () => sendChecked(m.cmd))));
        kids.push(bar);
      }
    }
    $.inspect.replaceChildren(...kids);
  }
  // the inspector of a trigger in the order question: its source's art and name, its spell, what set it off
  function drawTrigger(t) {
    const src = v.objs[t.self],
      def = src && C.face(src),
      art = el('div', 'art'),
      body = el('div', 'pbody'),
      spell = ((t.boxes || [])[0] || {}).name;
    $.inspect.style.setProperty('--tc', def ? cardColor(def) : TYPES.ability.color);
    if (def) art.appendChild(artImg(def));
    const kids = [head('Inspect', () => ((sel = hover = null), drawInspect()))];
    if ((t.boxes || []).length) kids[0].insertBefore(SpellBoxes.button(redrawText), kids[0].lastChild);
    body.append(
      el('h3', '', (src ? src.name : 'Trigger') + (spell ? ': ' + spell : '')),
      el('div', 'meta', 'Trigger · waiting to go on the stack' + (t.may ? ' · optional' : '')),
      (t.by || []).length ? el('div', 'stats', 'Set off by ' + t.by.map(b => b.name).join(', ')) : '',
      SpellBoxes.draw(t.boxes || [])
    );
    kids.push(art, body);
    $.inspect.replaceChildren(...kids);
  }
  // ---- "Targeted by" (owner 2026-12-16): under a card in the piles, the pick lists, the inspector and on the table, each stack object
  // that targets it, in the log colour of its controller (mine blue, the foe's red). Cached per view
  let tbyCache = { v: null, map: new Map(), sec: new Map() };
  const tbyOf = id => {
    if (tbyCache.v !== v) tbyCache = { v, map: v ? C.targetedBy(v) : new Map(), sec: v ? C.secretsBy(v) : new Map() };
    return tbyCache.map.get(id) || [];
  };
  // the secrets on it, or that may be on it (owner 2026-12-22)
  const secOf = id => (tbyOf(id), tbyCache.sec.get(id) || []);
  function tbyBlock(id, cls) {
    const list = tbyOf(id),
      secs = secOf(id);
    if (!list.length && !secs.length) return '';
    const d = el('div', 'tby' + (cls ? ' ' + cls : ''));
    list.forEach(t => d.appendChild(el('div', t.mine ? 'mine' : 'foe', '◎ Targeted by ' + t.name)));
    // on the table a "might have" is only a question mark (it may be on every zone); the inspector says it in full
    const maybe = cls === 'board' ? secs.filter(t => !t.sure) : [];
    if (maybe.length) d.appendChild(el('div', 'sec', '?'));
    for (const t of secs) if (!maybe.includes(t)) d.appendChild(el('div', 'sec', C.secretWords(t)));
    return d;
  }
  // a stack object's declared targets, with where each one is (owner 2026-12-16: a click on Mudora shows what it targets)
  function targetsBlock(o) {
    const ids = [...new Set((o.targets || []).flat())];
    if (!ids.length || o.type === 'attack') return '';
    const d = el('div', 'dmg tgts');
    d.appendChild(el('b', '', 'Targets'));
    ids.forEach(id => {
      const t = v.objs[id],
        r = el(
          'div',
          'tgrow',
          '• ' + (typeof id === 'number' ? nameOf(id) : C.option(v, id).text || (t && t.name) || 'a hidden card')
        );
      if (t && !t.hidden) {
        r.onpointerenter = e => e.pointerType === 'mouse' && setHover({ obj: id });
        r.onpointerleave = () => setHover(null);
      }
      d.appendChild(r);
    });
    return d;
  }
  // ---- piles: newest first; the deck lists only the cards this seat knows
  // a row's tint by its position in the pile, newest strongest
  const posColor = (i, n, hue) =>
    'hsla(' + hue + ',90%,58%,' + (0.12 + 0.5 * (n > 1 ? 1 - i / (n - 1) : 1)).toFixed(3) + ')';
  const pileIds = (p, k) =>
    k === 'deck' ? v.known[p].map(x => x.id) : k === 'extra' ? v.piles.extra[p] : v.piles[k][p].slice().reverse();
  function drawPile() {
    $.deckPanel.hidden = !openPile;
    $.wrap.classList.toggle('pileOpen', !!openPile);
    if (!openPile) return;
    const { p, k } = openPile,
      ids = pileIds(p, k),
      n = v.players[p].counts[k],
      can = new Set(acts.map(c => c.card || c.obj));
    $.deckPanel.replaceChildren(
      head(
        nameOf(p) + ' · ' + { deck: 'Deck', gy: 'Graveyard', exile: 'Exile', extra: 'Extra deck' }[k] + ' (' + n + ')',
        () => ((openPile = null), drawPile())
      )
    );
    if (k === 'deck')
      $.deckPanel.appendChild(el('div', 'note', ids.length ? 'The cards you know in it:' : 'No known cards.'));
    else if (!ids.length) $.deckPanel.appendChild(el('div', 'note', 'Empty'));
    ids.forEach((id, i) => {
      const o = v.objs[id],
        def = C.face(o),
        r = el('div', 'row' + (can.has(id) ? ' act' : '')),
        ra = el('span', 'rart' + (def ? '' : ' back')),
        pos = k === 'deck' ? v.known[p][i].pos || '?' : i + 1;
      r.tabIndex = 0;
      r.style.setProperty('--tc', def ? cardColor(def) : '#666');
      r.style.background = posColor(i, ids.length, k === 'gy' || k === 'exile' ? 275 : 42);
      if (def) ra.appendChild(artImg(def));
      const nmw = el('span', 'nmw');
      nmw.append(el('span', 'nm', def ? o.name : 'Hidden card'), tbyBlock(id, 'small'));
      r.append(
        el('span', 'pos', pos),
        ra,
        nmw,
        el(
          'span',
          'ty',
          def ? (o.place && o.place.down ? 'face down' : o.type === 'summon' ? 'Summon' : TYPES[def.type].label) : ''
        )
      );
      // an extra deck card whose condition is met is lit, its numbers beside it (the engine judges: o.ready, o.track)
      if (k === 'extra' && def && o.ready != null) {
        r.classList.add(o.ready === true ? 'ready' : 'locked');
        const ci = C.boxes(v, o).findIndex(b => b.kind === 'condition'),
          j = ci >= 0 && o.track && o.track[ci] ? o.track[ci].if : null,
          pr = j && SpellBoxes.nums(j);
        if (pr) {
          // the numbers on a second line under the name ("You 5/8 · Foe 0/8")
          pr.className = 'cprog';
          pr.title = pr.textContent;
          r.querySelector('.nm').after(pr);
        }
      }
      if (def)
        r.onclick = e => {
          pin({ obj: id });
          openMenu(id, e.clientX, e.clientY);
        };
      $.deckPanel.appendChild(r);
    });
    $.deckPanel.appendChild(el('div', 'rowspace'));
  }
  // ---- the little action menu next to the clicked card
  let menuAt = null;
  function closeMenu_() {
    menuAt = null;
    $.menu.hidden = true;
  }
  function openMenu(id, x, y) {
    const list = C.menu(v, acts, id);
    if (!list.length) return closeMenu_();
    menuAt = { id, x, y };
    $.menu.replaceChildren(
      el('div', 'mt', v.objs[id].name),
      ...list.map(m => button(m.text, '', () => (closeMenu_(), sendChecked(m.cmd))))
    );
    $.menu.hidden = false;
    const b = $.menu.getBoundingClientRect();
    $.menu.style.left = Math.max(8, Math.min(x + 10, innerWidth - b.width - 8)) + 'px';
    $.menu.style.top = Math.max(8, Math.min(y + 10, innerHeight - b.height - 8)) + 'px';
  }
  // ---- stops, side buttons, turn order
  const MODES = { off: 'normal', normal: 'always', always: 'off' },
    actionsMode = () => (MODES[Settings.get('engineActions')] ? Settings.get('engineActions') : 'normal'),
    autoTurn = () => Settings.get('engineAutoTurn') !== false;
  function buildStops() {
    const s = ($.stops = el('div'));
    s.id = 'stops';
    for (const [role, title] of [
      ['opp', 'Their turn'],
      ['own', 'Your turn'],
    ]) {
      const r = el('div', 'strow');
      r.appendChild(el('span', 'stt', title));
      for (const k of C.STOPS) {
        const b = el('button', 'stb');
        Object.assign(b.dataset, { role, kind: k });
        b.innerHTML =
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
          ICONS.stop[KINDS[k] || k] +
          '</svg>';
        b.onclick = () => {
          const st = v.players[v.seat].stops || {};
          send({ t: 'setStop', role, kind: k, on: !(st[role] || {})[k] }); // Vs Bot: kept for the next game when it is done (update)
        };
        r.appendChild(b);
      }
      s.appendChild(r);
    }
  }
  function drawSide() {
    const st = v.players[v.seat].stops || {};
    $.stops.querySelectorAll('.stb').forEach(b => {
      const on = !!(st[b.dataset.role] || {})[b.dataset.kind];
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on);
      b.title =
        'Stop at: ' +
        STOP_TEXT[b.dataset.kind] +
        ', on ' +
        (b.dataset.role === 'own' ? 'your own' : 'the other player’s') +
        ' turn: ' +
        (on ? 'on' : 'off');
    });
    $.stops.classList.toggle('pfold', Settings.get('stopsPortrait') !== true);
    $.stops.hidden = mode === 'watch'; // a replay: no stops to set
    $.wrap.classList.toggle('watching', mode === 'watch');
    const texts = () => {
      $.autoT.textContent = 'Auto turn: ' + (autoTurn() ? 'on' : 'off');
      $.actM.textContent = 'Actions: ' + actionsMode();
    };
    if ($.dbg.children.length) return texts();
    const set = (k, f) => () => (Settings.set(k, f()), drawSide(), next());
    $.autoT = button(
      '',
      '',
      set('engineAutoTurn', () => !autoTurn())
    );
    $.actM = button(
      '',
      '',
      set('engineActions', () => MODES[actionsMode()])
    );
    $.autoT.title = 'End a combat without attackers and a turn with nothing left to do by itself';
    $.actM.title = 'off: pass everything · normal: stop when you could use a card · always: never pass by itself';
    texts();
    $.dbg.append(
      $.autoT,
      $.actM,
      button(
        'Stops',
        'pOnly',
        () => (Settings.set('stopsPortrait', Settings.get('stopsPortrait') !== true), drawSide(), measure())
      ),
      button('Settings', '', openSettings),
      button('Exit', 'c-exit', exit),
      $.stops
    );
  }
  const tiles = new Map();
  function drawTurns() {
    const list = $.turnStrip.querySelector('.tslist'),
      css = getComputedStyle($.turnStrip),
      pitch = parseFloat(css.getPropertyValue('--ts-pitch')) || 46,
      n = Math.min(v.order.length, Math.round(parseFloat(css.getPropertyValue('--ts-count')) || 8)),
      seat = v.seat;
    const keep = new Set(v.order.slice(0, n).map(t => t.turn));
    for (const [k, d] of tiles)
      if (!keep.has(k)) {
        tiles.delete(k);
        d.classList.add('gone');
        setTimeout(() => d.remove(), 450);
      }
    v.order.slice(0, n).forEach((t, i) => {
      let d = tiles.get(t.turn);
      const mine = t.player === seat;
      if (!d) {
        d = el('div', 'ts enter');
        d.innerHTML =
          '<span class="tsgem"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"></svg></span><span class="tsname"></span><span class="tsno"></span><span class="tscorner tl"></span><span class="tscorner br"></span>';
        d.querySelector('.tsno').textContent = t.turn;
        list.appendChild(d);
        tiles.set(t.turn, d);
        const x = d;
        requestAnimationFrame(() => requestAnimationFrame(() => x.classList.remove('enter')));
      }
      d.querySelector('svg').innerHTML = ICONS.turn[mine ? 'mine' : 'foe'];
      d.classList.toggle('mine', mine);
      d.classList.toggle('foe', !mine);
      d.classList.toggle('now', i === 0);
      d.querySelector('.tsname').textContent =
        i === 0 && mode === 'bot' ? (mine ? 'Your turn' : 'Their turn') : nameOf(t.player);
      d.style.transform = 'translateY(' + i * pitch + 'px)' + (i === 0 ? ' scale(1.06)' : '');
      d.style.opacity = i === 0 ? 1 : Math.max(0.12, 1 - (i / Math.max(1, n - 1)) * 0.88);
    });
    list.style.height = n * pitch + 'px';
  }

  // =============================================================== the game loop: view in, commands out
  // the newest view on screen; returns how long its animations run (ms)
  function render() {
    if (!open_()) return 0;
    const old = v;
    const spots = new Map(); // where the new stack objects come from, before the meshes move
    const nv = link.view,
      d = C.diff(old, nv);
    d.stack.forEach(id => {
      const o = nv.objs[id],
        src = o.type === 'card' ? id : o.source;
      const hid = o.type === 'card' && !S.cards.has(id) ? S.hands[o.owner].position : null; // out of a hidden hand: its card had another id
      spots.set(id, (src && old && at(src)) || (hid && project(hid.x, hid.y, hid.z)));
    });
    v = nv;
    acts = myTurnToAct() && !v.result ? link.actions : [];
    if (v.choice && !v.choice.waiting) {
      picks = picks.filter(x => v.choice.options.includes(x));
      binned = binned.filter(x => v.choice.options.includes(x));
    } else {
      picks = [];
      binned = [];
      orderRows = null;
      query = '';
    }
    // a trigger of the order question in the inspector goes when the question does
    if (!(v.choice && (v.choice.about || {}).kind === 'order')) {
      if (sel && sel.trig) sel = null;
      if (hover && hover.trig) hover = null;
    }
    const q = C.ask(v, askerName());
    // a new question answered on the table: a pinned inspector would cover it (portrait has its own place for it)
    if (q && !(old && old.choice && !old.choice.waiting)) {
      if (!q.list.length) sel = innerWidth > innerHeight ? null : sel;
      else if (C.source(v, asker)) sel = { obj: C.source(v, asker) }; // a question in the panel: the card that asks is there to read
    }
    if (sel && sel.obj && !v.objs[sel.obj]) sel = null;
    drawHp();
    drawStatus(q);
    drawButtons(q);
    drawStack();
    drawPick(q);
    drawPile();
    drawInspect();
    drawSide();
    drawTurns();
    if (menuAt) openMenu(menuAt.id, menuAt.x, menuAt.y);
    syncScene();
    measure();
    if (!shown) return 0; // hidden: no floating numbers, no flights
    d.hits.forEach(float);
    const flights = d.stack.filter(id => v.objs[id].type !== 'attack');
    flights.forEach(id => fly(v.objs[id], spots.get(id)));
    const milled = mill(C.mills(old, v), old),
      flashed = flashRefused(old);
    return Math.max(flights.length ? FLY_MS : d.hits.length ? 700 : 0, deaths ? DEATH_MS + 150 : 0, milled, flashed);
  }
  // a new turn (the HP changes are the engine's damage / life lines now, with their cause, owner 2026-12-15)
  function logTurn(a, b) {
    if (b.turn.n !== a.turn.n) lines.push({ c: 'hit', t: '— Turn ' + b.turn.n + ': ' + nameOf(b.turn.player) + ' —' });
  }
  // one entry of the manager's log as a line: the command (an answer in the engine's words, as said when answered), the lines it
  // made, which of them are small (shown with All events). A pass or a stop has no command line
  // owner 2026-12-17 (the logging rework): the entry holds seat events, worded here (LogWords); "All events" = the debug level
  function logLine(e, view) {
    const w = LogWords.entry(e, view.seat),
      start = w.start || [],
      ev = start.concat(w.ev),
      minor = start.map((_, i) => i).concat(w.minor.map(i => i + start.length));
    const quiet = e.cmd.t === 'pass' || e.cmd.t === 'setStop';
    return {
      c: quiet ? 'q' : e.p === view.seat ? 'p' : 'o',
      t: quiet ? '' : cmdText(e, view),
      ev,
      minor,
      debug: (w.startDebug || []).concat(w.debug),
    };
  }
  const cmdText = (e, view) => {
    const w = LogWords.entry(e, view.seat);
    return w.say ? w.say : nameOf(e.p) + ': ' + L.label(view, e.cmd);
  };
  // a note stays in the status line for a moment
  const fade = () => {
    const t = note;
    setTimeout(() => note === t && ((note = ''), open_() && drawStatus(C.ask(v, askerName()))), 2500);
  };
  // a command to the manager; its answer (and every other change) comes back through update. One at a time: a click while the
  // last one is still out is dropped, and a click on something that already changed is refused 'stale' and not sent again
  function send(cmd) {
    if (mode === 'watch') return false; // a replay only views (the manager would refuse it too)
    if (!link || !link.send(cmd)) return false;
    if (cmd.t === 'cast' || cmd.t === 'activate') asker = cmd.card || cmd.obj;
    return true;
  }
  // a command from the player's own hand (a button, a card's menu, a card dropped on the table, a pass on empty space): ending the
  // turn with attacks left (owner 2026-12-12) or casting a summon with no free zone (owner 2026-12-22) asks first
  function sendChecked(cmd) {
    const warn = C.endWarning(v, acts, cmd);
    if (!warn) return send(cmd);
    const same = c => c.t === cmd.t && c.obj === cmd.obj && c.i === cmd.i && c.card === cmd.card;
    confirmBox(warn, ...C.warningButtons(cmd)).then(ok => ok && open_() && acts.some(same) && send(cmd));
    return true;
  }
  // every state the manager sends: mine = {cmd} when it answers this client's command
  function update(msg, mine) {
    if (msg.t !== 'state' || !open_()) return;
    const before = v,
      nv = msg.view;
    if (msg.full) lines = [];
    if (mine) {
      const why = msg.error,
        cmd = mine.cmd;
      note = why && why !== 'stale' ? 'Not possible: ' + L.reason(why) : '';
      if (why) {
        if (cmd.t === 'cast' || cmd.t === 'activate') asker = null;
      } else {
        if (!nv.choice || (cmd.t !== 'answer' && cmd.t !== 'cast' && cmd.t !== 'activate' && cmd.t !== 'setStop'))
          asker = null; // asked at resolution: the top of the stack asks
        if (cmd.t !== 'setStop') ((picks = []), (binned = []), (orderRows = null));
        if (cmd.t === 'setStop' && mode === 'bot') Settings.set('engineStopsAvatar', nv.players[nv.seat].stops); // the next game's default
      }
    } else if (msg.error === 'botError')
      note = 'Stopped: ' + L.reason(msg.error); // the bot hit an engine error on every action (owner 2026-12-18, R3)
    else if (!msg.error && !msg.full) asker = null; // the other player acted: our cast no longer asks
    for (const e of msg.log || []) lines.push(logLine(e, nv));
    if (before && !msg.full) logTurn(before, nv);
    const ms = render();
    if (note) fade();
    next(ms);
  }
  const answer = ids => send({ t: 'answer', ids: ids.slice() });
  // a click on option x of the question on screen; false = it was no option
  function pickOption(x) {
    const c = v.choice;
    if (x == null || !c || c.waiting || !c.options.includes(x)) return false;
    closeMenu_();
    if (C.ask(v).quick) answer([x]);
    else {
      picks = C.toggle(c, picks, x);
      render();
    }
    return true;
  }
  // what happens without the player: a unit going to the zone it was dropped on, the automatic pass, the end. The other seat (the
  // bot or the other client) is the manager's business: its moves arrive as updates
  function next(ms) {
    clearTimeout(timer);
    if (!open_()) return;
    if (mode === 'watch') return status(false, ms); // nothing by itself, no end dialog: the page plays the replay
    if (v.result) return (status(false, ms), finish(ms));
    const who = link.waiting,
      later = (f, t) => (timer = setTimeout(() => open_() && f(), t));
    if (v.seat !== who) return status(false, ms);
    const c = v.choice;
    if (c) {
      const w = wish;
      if (w && !asker && v.stack[0] === w.card) {
        wish = null;
        if (c.n === 1 && c.options.includes(w.zone))
          return (status(false, ms), later(() => v.choice && answer([w.zone]), 150));
      }
      // only one answer and the setting for its kind says answer it by itself (owner 2026-12-15; off by default: the player picks)
      const auto = C.autoAnswer(c, autoOne());
      if (auto) return (status(false, ms), later(() => v.choice === c && answer(auto), shown ? 250 + (ms || 0) : 60));
      return status(true, ms);
    }
    const cmd = () => C.auto(v, acts, { actions: actionsMode(), autoTurn: autoTurn(), muted });
    if (cmd()) return (status(false, ms), later(() => cmd() && send(cmd()), shown ? 350 + (ms || 0) : 60));
    status(true, ms);
  }
  // tells the page that holds this client whether it waits for its player (the page flashes the swap button) and how long its
  // animations run (a bot waits for them)
  const status = (wants, ms) => opts.status && opts.status({ wants: !!wants, anim: shown ? ms || 0 : 0 });

  // =============================================================== pointer input
  let drag = null, // {id, on}: a playable hand card held by the pointer
    down = null,
    pan = null,
    lastTap = 0;
  const fingers = new Map();
  function hitAt(x, y, zonesOnly) {
    const r = rect();
    v2.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    rc.setFromCamera(v2, cam3());
    const list = Object.values(S.zones)
      .concat(
        Object.values(S.piles).map(p => p.zm),
        S.hands,
        rolesG ? rolesG.children : []
      )
      .filter(m => m.visible);
    const cards = zonesOnly ? [] : [...S.cards.values()].filter(m => !m.userData.dying);
    const h = rc.intersectObjects(cards.concat(list), false)[0];
    return h ? h.object : null;
  }
  function input() {
    const cv = R.domElement;
    cv.addEventListener('contextmenu', e => e.preventDefault());
    cv.addEventListener('pointerdown', e => {
      closeMenu_();
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size > 1) {
        drag = down = pan = null;
        return;
      }
      down = { x: e.clientX, y: e.clientY };
      ptr.mouse = e.pointerType === 'mouse';
      const m = hitAt(e.clientX, e.clientY),
        id = m && m.userData.id;
      drag = id && e.button === 0 && acts.some(c => c.t === 'cast' && c.card === id) ? { id, on: false } : null;
      if (drag) orbit.enabled = false;
      else if (top_.on) pan = { x: e.clientX, y: e.clientY };
      cv.setPointerCapture(e.pointerId);
    });
    cv.addEventListener('pointermove', e => {
      ptr.x = e.clientX;
      ptr.y = e.clientY;
      if (fingers.has(e.pointerId)) {
        const d0 = spread();
        fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (fingers.size === 2 && top_.on) return zoom(spread() / Math.max(1, d0));
      }
      const far = down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6;
      if (drag && far && !drag.on) {
        drag.on = true;
        $.stack.classList.add('drop');
      }
      if (drag && drag.on) {
        const r = rect(),
          m = S.cards.get(drag.id);
        v2.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
        rc.setFromCamera(v2, cam3());
        const k = (1.2 - rc.ray.origin.y) / rc.ray.direction.y;
        if (m) m.position.copy(rc.ray.origin).addScaledVector(rc.ray.direction, k);
        S.dirty = true;
      } else if (pan && far && top_.on) {
        const k = (2 * ortho3.top) / rect().height,
          dx = e.clientX - pan.x,
          dy = e.clientY - pan.y,
          s = Math.sin(yaw),
          c = Math.cos(yaw),
          lim = CameraCfg.get().top.panLimit,
          cl = n => Math.max(-lim, Math.min(lim, n));
        pan = { x: e.clientX, y: e.clientY };
        top_.cx = cl(top_.cx + (-c * dx - s * dy) * k);
        top_.cz = cl(top_.cz + (s * dx - c * dy) * k);
        placeCam();
      }
      if (e.pointerType === 'mouse')
        setHot(drag && drag.on ? hitAt(e.clientX, e.clientY, true) : hitAt(e.clientX, e.clientY));
    });
    cv.addEventListener('pointerleave', () => setHot(null));
    const up = (e, ok) => {
      const one = fingers.size === 1,
        d = drag,
        from = down;
      fingers.delete(e.pointerId);
      drag = down = pan = null;
      orbit.enabled = !top_.on;
      $.stack.classList.remove('drop');
      if (!ok || !one || !from) return void (S.dirty = true);
      if (d && d.on) return drop(d.id, e.clientX, e.clientY);
      if (Math.hypot(e.clientX - from.x, e.clientY - from.y) <= 6) click(e);
    };
    cv.addEventListener('pointerup', e => up(e, true));
    cv.addEventListener('pointercancel', e => up(e, false));
    cv.addEventListener(
      'wheel',
      e => {
        const m = hitAt(e.clientX, e.clientY),
          o = m && m.userData.id && v.objs[m.userData.id],
          p = m && m.userData.hand != null ? m.userData.hand : o && !m.userData.zoneKey ? m.userData.side : null;
        if (p != null && handMax[p] > 0) {
          e.stopImmediatePropagation(); // a big hand scrolls instead of the camera
          handAt[p] = Math.max(0, Math.min(handMax[p], handAt[p] + Math.sign(e.deltaY) * 1.5));
          syncScene();
        } else if (top_.on) zoom(Math.exp(-e.deltaY * CameraCfg.get().top.zoomSpeed));
        e.preventDefault();
      },
      { passive: false, capture: true }
    );
  }
  function spread() {
    const [a, b] = [...fingers.values()];
    return b ? Math.hypot(a.x - b.x, a.y - b.y) : 1;
  }
  function zoom(k) {
    const T = CameraCfg.get().top;
    top_.zoom = Math.min(T.zoomMax, Math.max(T.zoomMin, top_.zoom * k));
    fit();
  }
  function setHot(m) {
    if (m === hot) return;
    hot = m;
    const u = m ? m.userData : {},
      o = u.id && v.objs[u.id],
      z = u.zone && v.zones[u.zone];
    $.hud.firstChild.textContent = o
      ? o.name || 'Face-down card'
      : z
        ? L.zoneName(v, z.key) + (z.cloud ? ' (under a cloud)' : '')
        : u.pile
          ? nameOf(u.pile.p) + ' ' + u.pile.k
          : u.role
            ? roleTip(u.role)
            : 'Hover a zone';
    const plaqueOn = u.role && ((S.roleBtns || []).find(x => x.id === u.role) || {}).cmd;
    R.domElement.style.cursor = (o && !o.hidden) || z || u.pile || u.base || plaqueOn ? 'pointer' : '';
    paintZones();
    setHover(o && !o.hidden ? { obj: u.id } : z ? zoneSel(z.key) : null);
  }
  function drop(id, x, y) {
    const r = $.stack.getBoundingClientRect(),
      m = hitAt(x, y, true),
      onStack = x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    S.dirty = true;
    if (!onStack && (!m || !(m.userData.zone || m.userData.pile))) return; // back to the hand
    wish = m && m.userData.zone && v.objs[id].frame !== 'spell' ? { card: id, zone: m.userData.zone } : null;
    sendChecked({ t: 'cast', card: id }); // no free zone: asks first (owner 2026-12-22)
  }
  function click(e) {
    const m = hitAt(e.clientX, e.clientY),
      u = m ? m.userData : {};
    if (u.role) {
      // a Combat / Passing plaque: its command when usable now, else nothing (greyed)
      const b = (S.roleBtns || []).find(x => x.id === u.role);
      if (b && b.cmd && e.button === 0) sendChecked(b.cmd);
      return;
    }
    const zone = u.zone || u.zoneKey;
    if (v.choice && e.button === 0) {
      const main = !u.id && zone ? v.zones[zone].main : null; // a click on the rim of a zone counts for the summon on it
      if (pickOption(C.optionAt(v, u.id || main, zone))) return;
    }
    if (u.id) {
      const o = v.objs[u.id],
        t = performance.now();
      if (o && !o.hidden) pin({ obj: u.id });
      if (o && o.controller === v.seat && lastCard && lastCard.id === u.id && t - lastCard.t < 400) {
        lastCard = null;
        closeMenu_();
        muted.has(u.id) ? muted.delete(u.id) : muted.add(u.id);
        note = o.name + (muted.has(u.id) ? ': muted, it no longer stops the game' : ': no longer muted');
        fade();
        return next(render());
      }
      lastCard = { id: u.id, t };
      if (e.button === 0) openMenu(u.id, e.clientX, e.clientY);
      return;
    }
    if (u.pile) {
      openPile = u.pile;
      const t = pileIds(u.pile.p, u.pile.k)[0];
      if (t && u.pile.k !== 'deck' && C.face(v.objs[t])) pin({ obj: t });
      return drawPile();
    }
    // empty space: right click, or a double tap, passes
    const now = performance.now(),
      twice = e.pointerType === 'touch' && now - lastTap < 400;
    lastTap = twice ? 0 : now;
    const pass = acts.find(c => c.t === 'pass') || (!v.players[v.seat].ap && C.roleCmd(v, acts, 'passing'));
    if ((e.button === 2 || twice) && pass) return void sendChecked(pass);
    if (zone && v.zones[zone] && e.button === 0) return void pin(zoneSel(zone)); // owner 2026-12-16
    escape();
  }
  function escape() {
    closeMenu_();
    if (openPile) openPile = null;
    else if (sel) sel = null;
    drawPile();
    drawInspect();
  }

  // =============================================================== start, end
  function surrender() {
    confirmBox('Surrender this game?', 'Surrender', 'Play on').then(
      ok => ok && open_() && !v.result && send({ t: 'surrender' })
    );
  }
  function finish(ms) {
    if (over) return;
    over = true;
    const l = link;
    setTimeout(
      () => {
        if (!open_() || l !== link || !v.result) return;
        const r = v.result,
          why =
            {
              life: 'no life left',
              deck: 'a draw from an empty deck',
              surrender: 'surrender',
              left: 'the other player left',
              effect: 'a card effect',
            }[r.why] || r.why;
        endBox = modal((box, close) => {
          const row_ = el('div', 'mrow');
          box.append(
            el(
              'h2',
              '',
              r.winner == null
                ? 'Draw'
                : mode === 'bot'
                  ? r.winner === v.seat
                    ? 'Victory'
                    : 'Defeat'
                  : nameOf(r.winner) + ' wins'
            ),
            el(
              'p',
              'mmsg',
              (r.winner == null ? 'Nobody wins' : nameOf(r.winner) + ' wins') +
                ' (' +
                why +
                ') on turn ' +
                v.turn.n +
                '. The replay is saved.'
            ),
            row_
          );
          row_.append(
            button('Rematch', 'c-go', () => (close(), rematch())),
            button('Watch replay', '', () => (close(), leave('watch'))),
            button('Board', '', close),
            button('Leave', 'c-exit', () => (close(), leave(true)))
          );
        });
      },
      (ms || 0) + 500
    );
  }
  // the page that holds this client starts the next game (it tells both clients)
  const rematch = () => opts.exit && opts.exit('rematch');
  function exit() {
    if (mode === 'watch' || v.result || !link.rev) return leave('menu');
    confirmBox('Leave this game and return to the main menu? The replay so far is saved.', 'Leave', 'Stay').then(
      ok => ok && open_() && leave('menu')
    );
  }
  // where to: 'menu' | 'watch' (the replay); the page that holds this client closes the game (it saves the replay)
  function leave(to) {
    stop();
    if (opts.exit) opts.exit(to);
  }
  function stop() {
    clearTimeout(timer);
    cancelAnimationFrame(raf);
    closeMenu_();
    if (link) link.off(update);
    if (root) root.hidden = true;
  }
  // a game on this line: the manager's first state is on it (hello answered)
  function start(l) {
    clearTimeout(timer);
    if (link) link.off(update);
    if (endBox) endBox();
    endBox = null;
    link = l;
    names = link.game.names.slice();
    over = false;
    v = sel = hover = openPile = asker = wish = drag = hot = null;
    picks = [];
    binned = [];
    orderRows = null;
    lines = [];
    muted = new Set();
    note = query = '';
    handAt = [0, 0];
    for (const x of S.cards.values()) cardsG.remove(x);
    S.cards.clear();
    for (const d of tiles.values()) d.remove();
    tiles.clear();
    $.hud.firstChild.textContent = 'Hover a zone';
    v = link.view;
    S.yawGoal = yaw = v.seat ? Math.PI : 0;
    link.onMessage(update);
    for (const e of (opts.first && opts.first.log) || []) lines.push(logLine(e, v)); // the hello: the game so far
    render();
    next(600);
  }
  // o: {link (hello answered), first: the hello's answer, mode: 'bot' | 'self' | 'watch' (a replay: views only), exit: to => .. ('menu' | 'watch' | 'rematch'), status: ({wants, anim}) => ..}
  function open(o) {
    opts = o;
    mode = o.mode;
    if (!root) build();
    root.hidden = false;
    start(o.link);
    setTop(true);
    cancelAnimationFrame(raf);
    frame();
  }
  // the page shows or hides this client (Vs Self on a phone, or the other one enlarged)
  function show(on) {
    if (shown === !!on) return;
    shown = !!on;
    S.dirty = true;
    if (shown && open_()) {
      fit();
      render();
    }
    if (v) next(0);
  }
  return {
    open,
    show,
    close: stop,
    isOpen: open_,
    back: () => (v.result ? leave(true) : exit()), // the browser Back button (back-nav.js)
    // console / browser tests
    get link() {
      return link;
    },
    get log() {
      return lines.map(x => x.t);
    },
    get view() {
      return v;
    },
    at,
    send,
    pickOption,
  };
})();
