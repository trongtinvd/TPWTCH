// card-view.js - card meshes, card art (GLB / PNG, CardArt), card faces and materials, badges, sword, mute mark, glow
// ---- Card meshes ------------------------------------------------------------
const CW = cssNum('--card-w', 1.6),
  CD = cssNum('--card-d', 2.3),
  cardGeo = new THREE.BoxGeometry(CW, 0.08, CD);
const matCache = {},
  sideMat = new THREE.MeshStandardMaterial({ color: 0x1b1d24 });
// ---- Card art: each card's `art` field (cards/<id>.json) names a GLB (or a PNG), owner 2026-12-11: the file is the only source,
// he replaces it whenever he wants and any size fits (scaled to its bounding box). Every file is fetched once (Assets3D caches it)
// before the menu opens (CardArt.preload in main.js); a card whose file is missing or still loading shows the "no art" placeholder,
// and its pictures are redrawn when the file arrives (CardArt.onLoad).
const CardArt = (function () {
  const files = new Map(), // path -> {scene | img, bad, wait}
    listeners = [],
    again = {}, // path -> how often it was written again (forget): the url changes so no cache keeps the old file
    OLD_TOKENS = { 'drummer-token': 'drummer', 'vine-token': 'vinetoken' }; // token ids older saves may still use
  const isImg = p => /\.png(\?.*)?$/i.test(p);
  // the art path of a card id: a new id, an id from before 2026-12-11, or an ability token "tok-<id>-<n>" (its card's art)
  function pathOf(id) {
    const raw = String(id || '').replace(/^tok-(.+)-\d+$/, '$1'),
      c = typeof EngineCards !== 'undefined' ? EngineCards.get(EngineCards.current(OLD_TOKENS[raw] || raw)) : null;
    return (c && c.art) || '';
  }
  // starts loading a file once; the promise settles when it is there or failed (never rejects)
  function load(path) {
    if (!path) return Promise.resolve(null);
    if (files.has(path)) return files.get(path).wait;
    const f = { scene: null, img: null, bad: false, wait: null },
      at = /^(\w+:|\/)/.test(path) ? path : 'godot/' + path, // the files are in the Godot project
      url = again[path] ? at + (at.includes('?') ? '&' : '?') + 'v=' + again[path] : at;
    files.set(path, f);
    const done = () => {
      listeners.forEach(fn => fn(path));
      return f;
    };
    f.wait = isImg(path)
      ? new Promise(ok => {
          const i = new Image();
          i.onload = () => ((f.img = i), ok(done()));
          i.onerror = () => ((f.bad = true), console.warn('[art] ' + path + ' could not be loaded'), ok(done()));
          i.src = url;
        })
      : typeof Assets3D === 'undefined'
        ? Promise.resolve(((f.bad = true), f))
        : Assets3D.loadModel(url).then(m => {
            if (m && m.scene) f.scene = m.scene;
            else f.bad = true; // Assets3D already warned
            return done();
          });
    return f.wait;
  }
  // every file at once; resolves when all are there or failed, at the latest after ms
  const preload = (paths, ms) =>
    Promise.race([
      Promise.all([...new Set(paths.filter(Boolean))].map(load)),
      new Promise(ok => setTimeout(ok, ms || 8000)),
    ]);
  const state = path => {
    const f = files.get(path);
    return !path ? 'none' : !f ? 'new' : f.bad ? 'bad' : f.scene || f.img ? 'ok' : 'loading';
  };
  // the placeholder: a grey block with a question mark cut out of light, so a missing file is never mistaken for a model
  function placeholder() {
    const g = new THREE.Group(),
      m = c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 });
    const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), m(0x6b7280));
    box.rotation.set(0.35, 0.6, 0);
    const q = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.07, 8, 20, Math.PI * 1.4), m(0xffb347));
    q.position.set(0, 0.95, 0);
    q.rotation.z = -0.6;
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 8), m(0xffb347));
    dot.position.set(0, 0.55, 0);
    g.add(box, q, dot);
    g.userData.placeholder = true;
    return g;
  }
  // a fresh copy of the model of a path (shared geometry and materials: never dispose them), or the placeholder
  const model = path =>
    state(path) === 'ok' && files.get(path).scene ? Assets3D.cloneScene(files.get(path).scene) : placeholder();
  return {
    pathOf,
    load,
    preload,
    state,
    model,
    image: path => (state(path) === 'ok' ? files.get(path).img : null),
    onLoad: f => listeners.push(f),
    // a file that failed is fetched again the next time it is asked for (owner 2026-12-16: one failed request, e.g. GitHub
    // Pages dropping one of many, must not leave the placeholder for the rest of the session: the player windows are kept)
    retry: path => {
      if (state(path) === 'bad') files.delete(path);
    },
    forget: path => {
      files.delete(path); // the file was written again: fetch it anew
      again[path] = (again[path] || 0) + 1;
    },
  };
})();
const artCache = {},
  artURLs = {};
let artR = null,
  artScene = null,
  artCam = null;
// the 2D picture of a card's art (lists, inspector, card faces): the model rendered once to a canvas, or the PNG itself
function artCanvas(def) {
  if (artCache[def.id]) return artCache[def.id];
  const path = def.art || CardArt.pathOf(def.id),
    st = CardArt.state(path),
    c = document.createElement('canvas');
  c.width = c.height = 256;
  if (st === 'new') CardArt.load(path);
  const img = CardArt.image(path);
  if (img) {
    const k = Math.min(256 / img.width, 256 / img.height);
    c.getContext('2d').drawImage(
      img,
      (256 - img.width * k) / 2,
      (256 - img.height * k) / 2,
      img.width * k,
      img.height * k
    );
  } else {
    if (!artR) {
      artR = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
      artR.setPixelRatio(1);
      artR.setSize(256, 256);
      artScene = new THREE.Scene();
      artScene.add(new THREE.AmbientLight(0xffffff, 0.75));
      const L = new THREE.DirectionalLight(0xffffff, 0.9);
      L.position.set(2, 3, 4);
      artScene.add(L);
      artCam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
      artCam.position.set(0, 1.2, 5.4);
      artCam.lookAt(0, 0, 0);
    }
    const inner = CardArt.model(path),
      bb = new THREE.Box3().setFromObject(inner),
      r = bb.getSize(new THREE.Vector3()).length() / 2 || 1;
    inner.position.sub(bb.getCenter(new THREE.Vector3()));
    const pivot = new THREE.Group();
    pivot.add(inner);
    pivot.scale.setScalar(1.15 / r);
    pivot.rotation.y = inner.userData.placeholder ? 0 : -0.55;
    artScene.add(pivot);
    artR.render(artScene, artCam);
    artScene.remove(pivot);
    c.getContext('2d').drawImage(artR.domElement, 0, 0);
  }
  if (st === 'ok' || st === 'bad' || st === 'none') artCache[def.id] = c; // still loading: drawn again once it is there
  return c;
}
const artURL = def =>
  artURLs[def.id] || (artCache[def.id] ? (artURLs[def.id] = artCanvas(def).toDataURL()) : artCanvas(def).toDataURL());
// a file arrived: the pictures and card faces drawn without it (the placeholder) are drawn again. A card face is redrawn on its
// own canvas, so every mesh wearing it shows the art at the next frame (owner 2026-12-16: Avacyn's face in hand kept the
// placeholder: its texture was made while the file was loading and never drawn again)
const artPathOf = def => def.art || CardArt.pathOf(def.id);
CardArt.onLoad(path => {
  for (const k in matCache) {
    const m = matCache[k][2],
      f = m && m.userData.face;
    if (!f || artPathOf(f.def) !== path) continue;
    delete artCache[f.def.id];
    delete artURLs[f.def.id];
    drawCardFace(f.canvas.getContext('2d'), f.def, f.canvas.width, f.canvas.height);
    m.map.needsUpdate = true;
  }
  for (const k in artCache) if (CardArt.pathOf(k) === path) (delete artCache[k], delete artURLs[k]);
});
// a card got another art file (Card Builder): its pictures and card faces are drawn again
function forgetArt(id) {
  delete artCache[id];
  delete artURLs[id];
  for (const k in matCache) if (k.startsWith(id + '|')) delete matCache[k];
}
// the Card Builder saved a card with other art: draw it again
if (typeof EngineCards !== 'undefined') {
  const arts = {};
  EngineCards.onChange(() =>
    EngineCards.ids().forEach(id => {
      const a = CardArt.pathOf(id);
      if (arts[id] !== undefined && arts[id] !== a) CardArt.load(a).then(() => forgetArt(id));
      arts[id] = a;
    })
  );
}
// the card's 3D art standing on its card in the board's side view (feet on the card, `size` m at its largest, the front facing +z). A file
// still loading: the placeholder now, the model as soon as it arrives
function artModel3D(def, size) {
  const g = new THREE.Group(),
    path = def.art || CardArt.pathOf(def.id);
  g.name = '__cardArt';
  const fill = () => {
    g.children.slice().forEach(x => g.remove(x));
    const inner = CardArt.model(path),
      bb = new THREE.Box3().setFromObject(inner),
      sz = bb.getSize(new THREE.Vector3()),
      c = bb.getCenter(new THREE.Vector3()),
      k = (size || 0.9) / Math.max(sz.x, sz.y, sz.z, 1e-6);
    inner.position.set(-c.x * k, -bb.min.y * k, -c.z * k);
    inner.scale.multiplyScalar(k);
    g.add(inner);
  };
  fill();
  if (CardArt.state(path) === 'new' || CardArt.state(path) === 'loading') CardArt.load(path).then(fill);
  g.userData.dispose = () => {}; // the geometry and materials belong to the cached file
  return g;
}
// ---- the card back (face-down cards, the bottom face of every card, decks): a framed emblem of a small house under a sky of rays ----
function drawCardBack(g, w, h) {
  const css = (n, d) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || d,
    A = css('--card-back-a', '#1d2550'),
    B = css('--card-back-b', '#0b0f26'),
    L = css('--card-back-line', '#c9a54a'),
    cx = w / 2,
    cy = h / 2;
  const bg = g.createRadialGradient(cx, cy, 8, cx, cy, h * 0.7);
  bg.addColorStop(0, A);
  bg.addColorStop(1, B);
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.save(); // a fine diamond lattice
  g.globalAlpha = 0.13;
  g.strokeStyle = L;
  g.lineWidth = 1;
  for (let i = -h; i < w + h; i += 14) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + h, h);
    g.moveTo(i, h);
    g.lineTo(i + h, 0);
    g.stroke();
  }
  g.restore();
  g.strokeStyle = L; // double frame
  g.lineWidth = 5;
  g.strokeRect(6, 6, w - 12, h - 12);
  g.lineWidth = 1.5;
  g.strokeRect(13, 13, w - 26, h - 26);
  g.save(); // rays behind the emblem
  g.translate(cx, cy);
  g.globalAlpha = 0.35;
  g.lineWidth = 2;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    g.beginPath();
    g.moveTo(Math.cos(a) * 30, Math.sin(a) * 30);
    g.lineTo(Math.cos(a) * 52, Math.sin(a) * 52);
    g.stroke();
  }
  g.restore();
  g.beginPath(); // emblem: a ring with a house inside
  g.arc(cx, cy, 27, 0, Math.PI * 2);
  g.fillStyle = B;
  g.fill();
  g.lineWidth = 3;
  g.stroke();
  g.beginPath();
  g.moveTo(cx - 13, cy + 12);
  g.lineTo(cx - 13, cy - 1);
  g.lineTo(cx, cy - 13);
  g.lineTo(cx + 13, cy - 1);
  g.lineTo(cx + 13, cy + 12);
  g.closePath();
  g.fillStyle = L;
  g.fill();
  g.fillStyle = B;
  g.fillRect(cx - 3.5, cy + 2, 7, 10);
  [-1, 1].forEach(s => {
    // corner diamonds
    [-1, 1].forEach(t => {
      const x = cx + s * (w / 2 - 26),
        y = cy + t * (h / 2 - 26);
      g.beginPath();
      g.moveTo(x, y - 7);
      g.lineTo(x + 5, y);
      g.lineTo(x, y + 7);
      g.lineTo(x - 5, y);
      g.closePath();
      g.fillStyle = L;
      g.fill();
    });
  });
}
// ---- the card face in the style of the card back: the type colour fades into navy, a gold double frame, a name banner,
// a framed art window and the type line. Colours: --card-back-* and --card-gold-text (theme.css); the type colour comes from cardColor()
function drawCardFace(g, def, w, h) {
  const css = (n, d) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || d,
    B = css('--card-back-b', '#0b0f26'),
    L = css('--card-back-line', '#c9a54a'),
    TXT = css('--card-gold-text', '#f3e6c0'),
    T = cardColor(def),
    cx = w / 2,
    serif = "Georgia, 'Times New Roman', serif";
  const bg = g.createLinearGradient(0, 0, 0, h); // the type colour at the top, navy below
  bg.addColorStop(0, T);
  bg.addColorStop(0.55, B);
  bg.addColorStop(1, B);
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.save(); // the same fine lattice as the back, fainter
  g.globalAlpha = 0.08;
  g.strokeStyle = L;
  g.lineWidth = 2;
  for (let i = -h; i < w + h; i += 28) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + h, h);
    g.moveTo(i, h);
    g.lineTo(i + h, 0);
    g.stroke();
  }
  g.restore();
  g.strokeStyle = L; // double frame
  g.lineWidth = 10;
  g.strokeRect(12, 12, w - 24, h - 24);
  g.lineWidth = 3;
  g.strokeRect(26, 26, w - 52, h - 52);
  g.fillStyle = 'rgba(5,8,22,0.72)'; // name banner
  g.fillRect(26, 26, w - 52, 64);
  g.fillStyle = L;
  g.fillRect(26, 88, w - 52, 3);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = TXT;
  let sz = 40;
  do {
    g.font = 'bold ' + sz + 'px ' + serif;
    sz--;
  } while (g.measureText(def.name).width > w - 72 && sz > 16);
  g.fillText(def.name, cx, 59);
  const ax = 46, // art window: a glow of the type colour behind the model, framed in gold
    ay = 108,
    aw = w - 92,
    ah = w - 92;
  const glow = g.createRadialGradient(cx, ay + ah / 2, 10, cx, ay + ah / 2, aw * 0.75);
  glow.addColorStop(0, T);
  glow.addColorStop(1, B);
  g.fillStyle = glow;
  g.fillRect(ax, ay, aw, ah);
  g.drawImage(artCanvas(def), ax + 4, ay + 4, aw - 8, ah - 8);
  g.lineWidth = 4;
  g.strokeStyle = L;
  g.strokeRect(ax, ay, aw, ah);
  const ty = ay + ah + 34, // the type line between two gold rules, a diamond in the type colour
    T0 = TYPES[def.type] || { label: def.type },
    label = ((def.extra ? 'Extra ' : '') + T0.label).toUpperCase();
  g.font = 'bold 20px ' + serif;
  const tw = Math.min(g.measureText(label).width, w - 120);
  g.fillStyle = TXT;
  g.fillText(label, cx, ty, w - 120);
  g.fillStyle = L;
  g.fillRect(40, ty - 1, cx - tw / 2 - 52, 2);
  g.fillRect(cx + tw / 2 + 12, ty - 1, cx - tw / 2 - 52, 2);
  [-1, 1].forEach(s => {
    // corner diamonds, as on the back
    [-1, 1].forEach(t => {
      const x = cx + s * (w / 2 - 44),
        y = h / 2 + t * (h / 2 - 44);
      if (t < 0) return; // the top corners sit under the name banner
      g.beginPath();
      g.moveTo(x, y - 12);
      g.lineTo(x + 8, y);
      g.lineTo(x, y + 12);
      g.lineTo(x - 8, y);
      g.closePath();
      g.fillStyle = L;
      g.fill();
    });
  });
}
const backMat = (() => {
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 230;
  drawCardBack(c.getContext('2d'), c.width, c.height);
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  return new THREE.MeshBasicMaterial({ map: tex });
})();
function cardMat(def, faceDown, rot, hp, atk) {
  // on the table a card shows only: name, power, effective HP
  const key = (faceDown ? 'fd' : def.id) + '|' + rot;
  if (matCache[key]) return matCache[key];
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 230;
  const g = c.getContext('2d');
  if (faceDown)
    drawCardBack(g, c.width, c.height); // a proper card back
  else {
    c.width = 320; // the card face matches the card back (navy, gold frame); drawn at 2x so the name stays sharp
    c.height = 460;
    drawCardFace(g, def, c.width, c.height);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.center.set(0.5, 0.5);
  tex.rotation = rot;
  tex.anisotropy = 4;
  const face = new THREE.MeshBasicMaterial({ map: tex });
  if (!faceDown) face.userData.face = { def, canvas: c }; // drawn again when its art file arrives (CardArt.onLoad above)
  return (matCache[key] = [sideMat, sideMat, face, backMat, sideMat, sideMat]); // bottom face: the card back
}
// ---- Pulsing border glow on cards the viewer can play or use right now ----
const glowTex = (() => {
  const c = document.createElement('canvas');
  c.width = 168;
  c.height = 224;
  const g = c.getContext('2d');
  g.shadowColor = cssStr('--glow-shadow', '#ffe27a');
  g.shadowBlur = 16;
  g.strokeStyle = cssStr('--glow-line', '#fff1a8');
  g.lineWidth = 4;
  for (let i = 0; i < 3; i++) g.strokeRect(20, 20, 128, 184);
  return new THREE.CanvasTexture(c);
})();
const glowMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    opacity: 0,
  }),
  glowGeo = new THREE.PlaneGeometry(CW + 0.5, CD + 0.5);
const PW_PAL = [
    cssPair('--pw-low', ['#cd7f32', '#5e3410']),
    cssPair('--pw-same', ['#cfd3da', '#4b505b']),
    cssPair('--pw-high', ['#ffd34d', '#7a5a00']),
  ],
  HP_PAL = [
    cssPair('--hp-low', ['#e04848', '#6e1212']),
    cssPair('--hp-same', ['#3f7fd8', '#143672']),
    cssPair('--hp-high', ['#3fb26a', '#12522b']),
  ],
  badgeTex = {},
  badgeGeo = new THREE.PlaneGeometry(cssNum('--badge-size', 0.62), cssNum('--badge-size', 0.62));
function badgeTexture(text, fill, line) {
  const k = text + fill;
  if (badgeTex[k]) return badgeTex[k];
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d'),
    t = String(text);
  g.beginPath();
  g.arc(64, 64, 57, 0, 7);
  g.fillStyle = fill;
  g.fill();
  g.lineWidth = 11;
  g.strokeStyle = line;
  g.stroke();
  g.beginPath();
  g.arc(64, 64, 62, 0, 7);
  g.lineWidth = 3;
  g.strokeStyle = '#fff';
  g.stroke();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'bold ' + (t.length > 3 ? 40 : t.length > 2 ? 52 : 70) + 'px sans-serif';
  g.lineWidth = 9;
  g.strokeStyle = 'rgba(0,0,0,.8)';
  g.strokeText(t, 64, 68);
  g.fillStyle = '#fff';
  g.fillText(t, 64, 68);
  return (badgeTex[k] = new THREE.CanvasTexture(c));
}
// the stat and pile badges are sprites on their own layer (BADGE_LAYER), so the board can draw them last, over the 3D art
const BADGE_LAYER = 2;
function badgeSprite(map) {
  const B = cssNum('--badge-size', 0.62),
    sp = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthTest: false, depthWrite: false }));
  sp.layers.set(BADGE_LAYER);
  sp.renderOrder = 900;
  sp.scale.set(B, B, 1);
  sp.userData.b0 = B; // view3d.js keeps it square on a scaled card
  sp.userData.badge = true; // view3d.js onTop leaves its layer alone (badges are always drawn last, over the hands too)
  sp.raycast = () => {};
  return sp;
}
function setBadges(m, spec) {
  // power (bottom left): bronze/silver/gold = below/equal/above printed; HP (bottom right): red/blue/green
  const u = m.userData,
    key = spec ? JSON.stringify(spec) : '';
  if (u.bkey === key) return;
  u.bkey = key;
  (u.bm || []).forEach(b => m.remove(b));
  u.bm = [];
  if (!spec) return;
  const sg = spec.opp ? -1 : 1,
    add = (v, base, left, pal) => {
      const [fill, line] = pal[v < base ? 0 : v === base ? 1 : 2];
      if (spec.bill) {
        const sp = badgeSprite(badgeTexture(v, fill, line));
        sp.position.set(sg * (left ? -1 : 1) * (CW / 2 - 0.3), 0.3, sg * (CD / 2 - 0.3));
        sp.userData.y0 = 0.3; // lifted off a board card; a hand card keeps it on its face (view3d.js postFrame)
        m.add(sp);
        u.bm.push(sp);
        return;
      }
      const b = new THREE.Mesh(
        badgeGeo,
        new THREE.MeshBasicMaterial({ map: badgeTexture(v, fill, line), transparent: true, depthWrite: false })
      );
      b.rotation.set(-Math.PI / 2, 0, spec.opp ? Math.PI : 0);
      b.position.set(sg * (left ? -1 : 1) * (CW / 2 - 0.3), 0.07, sg * (CD / 2 - 0.3));
      b.raycast = () => {};
      m.add(b);
      u.bm.push(b);
    };
  if (spec.pw) add(spec.pw[0], spec.pw[1], true, PW_PAL);
  add(spec.hp[0], spec.hp[1], false, HP_PAL);
}
// the attack sword over a summon that can attack
function makeSword() {
  const g = new THREE.Group(),
    steel = new THREE.MeshStandardMaterial({ color: 0xdfe6f0, metalness: 0.6, roughness: 0.25 }),
    gold = new THREE.MeshStandardMaterial({ color: 0xd9a93a, metalness: 0.4, roughness: 0.4 });
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 1.2), steel),
    tip = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.35, 4), steel),
    guard = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.08, 0.1), gold),
    grip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.4), gold);
  tip.rotation.x = Math.PI / 2;
  tip.position.z = 0.77;
  guard.position.z = -0.62;
  grip.position.z = -0.85;
  g.add(blade, tip, guard, grip);
  return g;
}
let swordProto = null;
function setSword(m, on, opp) {
  // a sword on top of every summon holding an attack counter (either side, EngineClient.swordIds); the tip points at its controller's foe
  const u = m.userData,
    cur = u.sword;
  if (on && !cur) {
    swordProto = swordProto || makeSword();
    const g = swordProto.clone();
    g.scale.setScalar(cssNum('--sword-scale', 0.85));
    g.position.set(0, cssNum('--sword-height', 0.45), 0);
    g.rotation.y = opp ? 0 : Math.PI;
    g.traverse(x => {
      x.raycast = () => {};
    });
    m.add(g);
    u.sword = g;
  } else if (!on && cur) {
    m.remove(cur);
    u.sword = null;
  }
}
// the mute counter (a UI marker of the viewing seat, not a game status): a crossed speaker in the top left corner of the card
let muteTex = null;
function setMute(m, on) {
  const u = m.userData;
  if (on && !u.mute) {
    if (!muteTex) {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d');
      g.fillStyle = 'rgba(16,24,48,0.9)';
      g.beginPath();
      g.arc(32, 32, 30, 0, 7);
      g.fill();
      g.strokeStyle = '#d9b44a';
      g.lineWidth = 3;
      g.stroke();
      g.fillStyle = '#d9b44a';
      g.beginPath();
      g.moveTo(14, 26);
      g.lineTo(22, 26);
      g.lineTo(32, 16);
      g.lineTo(32, 48);
      g.lineTo(22, 38);
      g.lineTo(14, 38);
      g.closePath();
      g.fill();
      g.strokeStyle = '#e0433a';
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(38, 24);
      g.lineTo(52, 40);
      g.moveTo(52, 24);
      g.lineTo(38, 40);
      g.stroke();
      muteTex = new THREE.CanvasTexture(c);
    }
    const p = new THREE.Mesh(
      new THREE.PlaneGeometry(0.5, 0.5),
      new THREE.MeshBasicMaterial({ map: muteTex, transparent: true, depthWrite: false })
    );
    p.rotation.x = -Math.PI / 2;
    p.position.set(-CW / 2 + 0.3, 0.07, -CD / 2 + 0.3);
    p.raycast = () => {};
    m.add(p);
    u.mute = p;
  } else if (!on && u.mute) {
    m.remove(u.mute);
    u.mute = null;
  }
}
function setGlow(m, on) {
  const g = m.userData.glow;
  if (on && !g) {
    const p = new THREE.Mesh(glowGeo, glowMat);
    p.rotation.x = -Math.PI / 2;
    p.position.y = 0.05;
    p.raycast = () => {};
    m.add(p);
    m.userData.glow = p;
  } else if (!on && g) {
    m.remove(g);
    m.userData.glow = null;
  }
}
