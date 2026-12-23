// menu.js - Main menu scene (title, buttons, two dancing card models), the Vs Self / Vs Bot start dialog and small modal helpers
// (Bot vs Bot and the replays list: js/screens/engine-menu.js)
// ---- two dancing card models (3D model only, no card frame), swapped every 10 seconds ----
const MenuScene = (function () {
  let R = null,
    S = null,
    cam = null,
    canvas = null,
    raf = 0,
    timer = 0,
    t0 = 0,
    slots = [];
  const FOV = 35,
    DIST = 10;
  const free = () => {}; // the models share the cached files' geometry (card-view.js CardArt)
  function makeModel(def) {
    const inner = CardArt.model(CardArt.pathOf(def.id));
    const bb = new THREE.Box3().setFromObject(inner),
      r = bb.getSize(new THREE.Vector3()).length() / 2;
    inner.position.sub(bb.getCenter(new THREE.Vector3()));
    const pivot = new THREE.Group();
    pivot.add(inner);
    pivot.scale.setScalar(1.5 / r);
    const root = new THREE.Group();
    root.add(pivot);
    return { root, pivot, def, born: performance.now(), base: 1 };
  }
  function layout() {
    if (!R) return;
    const a = innerWidth / innerHeight,
      hw = Math.tan((FOV * Math.PI) / 360) * DIST * a,
      sc = Math.max(0.45, Math.min(1, a / 1.2));
    slots.forEach((m, i) => {
      m.root.position.x = (i ? 1 : -1) * hw * 0.72;
      m.base = sc;
    });
  }
  function setSlot(i, def) {
    if (slots[i]) {
      S.remove(slots[i].root);
      free(slots[i]);
    }
    slots[i] = makeModel(def);
    S.add(slots[i].root);
    layout();
  }
  function rotateCards() {
    const shown = slots.map(m => m.def.id),
      L = EngineCards.ids()
        .filter(
          id => CardArt.pathOf(id) && !shown.includes(id) && !EngineCards.get(id).token && !EngineCards.get(id).capsule
        )
        .map(id => ({ id, name: EngineCards.get(id).name })),
      pick = () => L.splice(Math.floor(Math.random() * L.length), 1)[0] || { id: 'none', name: '' }; // no cards (redesign): a plain placeholder model
    const a = pick(),
      b = pick();
    setSlot(0, a);
    setSlot(1, b);
  }
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const t = (now - t0) / 1000;
    slots.forEach((m, i) => {
      const ph = (i * Math.PI) / 2,
        dir = i ? -1 : 1,
        age = Math.min(1, (now - m.born) / 450),
        k = 1 + 1.7 * Math.pow(age - 1, 3) + 0.7 * Math.pow(age - 1, 2); // pop in with a small overshoot
      m.root.position.y = Math.abs(Math.sin(t * 3 + ph)) * 0.6 - 0.3; // hop
      m.pivot.rotation.y = dir * Math.sin(t * 1.6 + ph) * 0.9; // sway
      m.pivot.rotation.z = dir * Math.sin(t * 3 + ph) * 0.14; // tilt
      const sq = 1 + 0.07 * Math.sin(t * 6 + ph),
        s = m.base * Math.max(0, k);
      m.root.scale.set(s / Math.sqrt(sq), s * sq, s / Math.sqrt(sq)); // squash and stretch
    });
    R.render(S, cam);
  }
  return {
    start(host) {
      if (R) return;
      canvas = mkEl('canvas');
      canvas.id = 'menuCanvas';
      host.prepend(canvas); // a fresh canvas each time: a context-lost canvas cannot be reused
      R = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
      R.setPixelRatio(Math.min(devicePixelRatio, 2));
      R.setClearColor(0, 0);
      S = new THREE.Scene();
      S.add(new THREE.AmbientLight(0xffffff, 0.8));
      const L = new THREE.DirectionalLight(0xffffff, 0.9);
      L.position.set(3, 5, 6);
      S.add(L);
      cam = new THREE.PerspectiveCamera(FOV, 1, 0.1, 50);
      cam.position.set(0, 0, DIST);
      slots = [];
      this.resize();
      rotateCards();
      t0 = performance.now();
      raf = requestAnimationFrame(frame);
      timer = setInterval(rotateCards, 10000);
    },
    stop() {
      if (!R) return;
      cancelAnimationFrame(raf);
      clearInterval(timer);
      slots.forEach(free);
      slots = [];
      R.dispose();
      R.forceContextLoss();
      R = null;
      S = null;
      canvas.remove();
      canvas = null;
    },
    resize() {
      if (!R) return;
      R.setSize(innerWidth, innerHeight, false);
      cam.aspect = innerWidth / innerHeight;
      cam.updateProjectionMatrix();
      layout();
    },
  };
})();

function startDialog(mode) {
  // mode: 'self' | 'bot'
  const decks = DeckStore.list(),
    names = decks.map(d => d.name);
  modal((box, close, cancel) => {
    box.appendChild(mkEl('h2')).textContent = mode === 'bot' ? 'Vs Bot' : 'Vs Self';
    const sel = (label, def) => {
      const w = mkEl('label', 'mfield');
      w.appendChild(mkEl('span')).textContent = label;
      const s = mkEl('select', 'dctl');
      decks.forEach(d => {
        const o = mkEl('option');
        o.value = d.name;
        o.textContent = d.name + ' (' + d.cards.length + ')';
        s.appendChild(o);
      });
      s.value = names.includes(def) ? def : names[0];
      w.appendChild(s);
      box.appendChild(w);
      return s;
    };
    const s1 = sel('Player 1 deck', MenuUI.last.p1),
      s2 = sel(mode === 'bot' ? 'Bot deck (Player 2)' : 'Player 2 deck', MenuUI.last.p2);
    // Vs Bot: which bot plays (owner 2026-12-22, G8: Greedy by default, Random kept), and the stage: extra spells for the bot's
    // avatar (owner 2026-12-23, js/content/engine-stages.js)
    let sb = null,
      st = null;
    if (mode === 'bot') {
      const w = mkEl('label', 'mfield');
      w.appendChild(mkEl('span')).textContent = 'Bot';
      sb = mkEl('select', 'dctl');
      for (const [k, label] of [
        ['greedy', 'Greedy'],
        ['random', 'Random'],
      ]) {
        const o = mkEl('option');
        o.value = k;
        o.textContent = label;
        sb.appendChild(o);
      }
      sb.value = MenuUI.last.bot === 'random' ? 'random' : 'greedy';
      w.appendChild(sb);
      box.appendChild(w);
      const sw = mkEl('label', 'mfield');
      sw.appendChild(mkEl('span')).textContent = 'Stage';
      sw.title = 'A stage gives the bot’s avatar extra spells';
      st = mkEl('select', 'dctl');
      for (const s of [{ id: '', name: 'None' }].concat(EngineStages.list())) {
        const o = mkEl('option');
        o.value = s.id;
        o.textContent = s.name;
        st.appendChild(o);
      }
      st.value = EngineStages.get(MenuUI.last.stage) ? MenuUI.last.stage : '';
      sw.appendChild(st);
      box.appendChild(sw);
    }
    // player names and the game options (cards in the opening hand, starting life: blank = each avatar's), then the Debug section
    const txt = (label, def) => {
      const w = mkEl('label', 'mfield');
      w.appendChild(mkEl('span')).textContent = label;
      const i = mkEl('input', 'dctl');
      i.type = 'text';
      i.maxLength = 24;
      i.value = def;
      w.appendChild(i);
      box.appendChild(w);
      return i;
    };
    const num = (label, def, min, max, into) => {
      const w = mkEl('label', 'mfield'),
        i = mkEl('input', 'dctl');
      w.appendChild(mkEl('span')).textContent = label;
      i.type = 'number';
      i.min = min;
      i.max = max;
      i.step = 1;
      i.value = def;
      w.appendChild(i);
      (into || grid).appendChild(w);
      return i;
    };
    const L = MenuUI.last,
      n1 = txt(mode === 'bot' ? 'Player name' : 'Player 1 name', L.name1 || 'Player'),
      n2 = mode === 'bot' ? null : txt('Player 2 name', L.name2 || 'Player 2'),
      grid = box.appendChild(mkEl('div', 'mgrid')), // the numbers, two per row
      gh = num('Cards at the start', L.startHand != null ? L.startHand : 5, 0, 40),
      gl = num('Starting HP', L.life != null ? L.life : '', 0, 999);
    gl.placeholder = 'the avatar’s';
    gl.title = 'Blank: each player starts with their avatar’s life';
    const int = (el, d, min, max) => {
      const v = Math.floor(+el.value);
      return isFinite(v) && el.value !== '' ? Math.max(min, Math.min(max, v)) : d;
    };
    const cw = mkEl('label', 'mcheck'),
      cb = mkEl('input');
    cb.type = 'checkbox';
    cb.checked = MenuUI.last.shuffle;
    cw.append(cb, document.createTextNode(' Shuffle the decks at the start'));
    box.appendChild(cw);
    // the Debug section (owner 2026-12-18 R8, all off by default): a rule draw before the Value spell, a Draw action for 0 AP, no
    // strike back (strike back is on in the avatar turn)
    const dbg = box.appendChild(mkEl('details', 'mdebug'));
    dbg.appendChild(mkEl('summary')).textContent = 'Debug';
    const dgrid = dbg.appendChild(mkEl('div', 'mgrid')),
      gd = num('Rule draw before the Value spell', L.dbgDraw || 0, 0, 10, dgrid),
      ga = num('Cards per Draw action (0 AP)', L.dbgDrawAction || 0, 0, 10, dgrid);
    gd.title = 'Cards drawn by rule at the start of each turn, before the Value spell (0 = none)';
    ga.title = 'A Draw action costing 0 action points draws this many cards (0 = no Draw action)';
    const kw = mkEl('label', 'mcheck'),
      kb = mkEl('input');
    kb.type = 'checkbox';
    kb.checked = !!L.noStrikeBack;
    kw.title = 'Summons hit by an attack do not deal their power back to the attacker';
    kw.append(kb, document.createTextNode(' No strike back'));
    dbg.appendChild(kw);
    dbg.open = !!(L.dbgDraw || L.dbgDrawAction || L.noStrikeBack);
    // every change is kept at once (localStorage, through Settings), not only when Start is pressed
    const save = () => {
      MenuUI.last = {
        p1: s1.value,
        p2: s2.value,
        shuffle: cb.checked,
        name1: n1.value.trim() || 'Player',
        name2: n2 ? n2.value.trim() || 'Player 2' : MenuUI.last.name2,
        startHand: int(gh, 5, 0, 40),
        life: gl.value === '' ? '' : int(gl, 20, 0, 999),
        dbgDraw: int(gd, 0, 0, 10),
        dbgDrawAction: int(ga, 0, 0, 10),
        noStrikeBack: kb.checked,
        bot: sb ? sb.value : MenuUI.last.bot || 'greedy',
        stage: st ? st.value : MenuUI.last.stage || '',
      };
      Settings.set('lastGame', MenuUI.last);
    };
    box.addEventListener('change', save);
    const row = mkEl('div', 'mrow');
    row.append(
      mkBtn(
        'Start',
        () => {
          save();
          close();
          EngineMenu.play(mode, MenuUI.last); // js/screens/engine-menu.js
        },
        'c-go'
      ),
      mkBtn('Cancel', cancel, 'c-pass')
    );
    box.appendChild(row);
  });
}
const MenuUI = {
  root: null,
  last: Object.assign(
    { p1: 'Full Pool', p2: 'Full Pool', shuffle: true, botEnd: 'random', bot: 'greedy' },
    Settings.get('lastGame') || {}
  ),
  build() {
    const r = (this.root = mkEl('div', 'screen'));
    r.id = 'mainMenu';
    r.hidden = true;
    const c = mkEl('div', 'menu-center'),
      h = mkEl('h1'),
      bs = mkEl('div', 'menu-btns');
    h.textContent = 'The Places Where They Call Home';
    [
      ['Vs Self', () => startDialog('self')],
      ['Vs Bot', () => startDialog('bot')],
      ['Bot vs Bot', () => EngineMenu.botDialog()],
      [
        'Edit Decks',
        () => {
          MenuUI.hide();
          DeckEditor.open();
        },
      ],
      ['Replays', () => EngineMenu.replays()],
      // dev only (localhost, a file: page or ?dev): the Card Builder
      ...(typeof CardBuilder !== 'undefined' && CardBuilder.enabled()
        ? [
            ['Card Builder', () => CardBuilder.open()],
            ['Dev Table', () => EngineTable.open({ mode: 'bot' })], // the dev table (js/screens/engine-table.js)
          ]
        : []),
    ].forEach(([t, f]) => {
      const b = mkBtn(t, f, 'mbtn');
      bs.appendChild(b);
    });
    c.append(h, bs);
    r.appendChild(c);
    document.body.appendChild(r);
  },
  show() {
    if (typeof CardBuilder !== 'undefined') CardBuilder.detach(); // the game left the Card Builder (Exit, Leave, a result dialog)
    if (!this.root) this.build();
    this.root.hidden = false;
    const bc = document.getElementById('bootCover');
    if (bc) bc.remove();
    MenuScene.start(this.root);
  },
  hide() {
    this.root.hidden = true;
    MenuScene.stop();
  },
};
addEventListener('resize', () => MenuScene.resize());
