// board.js - board sizes shared by the 3D board (js/screens/engine-board.js): zone, row and pile positions, zone colours,
// the zone label texture and the cloud slab (King Eye). Sizes come from css/theme.css; nothing here is drawn or added to a scene.
function labelTexture(title, sub, w, d) {
  const c = document.createElement('canvas');
  const S = 128; // pixels per world unit
  c.width = Math.round(S * w * 0.96);
  c.height = Math.round(S * d * 0.96);
  const g = c.getContext('2d');
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const maxW = c.width * 0.88;
  // shrink font until the text fits inside the zone
  function fit(text, weight, size) {
    for (; size > 8; size--) {
      g.font = weight + ' ' + size + 'px sans-serif';
      if (g.measureText(text).width <= maxW) break;
    }
    return size;
  }
  const tSize = fit(title, 'bold', 52);
  g.strokeStyle = cssStr('--zone-line', 'rgba(201,165,74,0.45)'); // a thin gold frame, like the cards
  g.lineWidth = 3;
  g.strokeRect(6, 6, c.width - 12, c.height - 12);
  g.fillStyle = cssStr('--zone-text', 'rgba(255,255,255,0.92)');
  g.font = 'bold ' + tSize + 'px sans-serif';
  g.fillText(title, c.width / 2, sub ? c.height / 2 - tSize * 0.3 : c.height / 2);
  if (sub) {
    const sSize = fit(sub, 'normal', Math.round(tSize * 0.7));
    g.font = sSize + 'px sans-serif';
    g.fillStyle = cssStr('--zone-sub', 'rgba(255,255,255,0.6)');
    g.fillText(sub, c.width / 2, c.height / 2 + tSize * 0.6);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 8;
  return tex;
}

// 5 columns x 4 rows (opponent at top, player at bottom)
const TILE_W = cssNum('--tile-w', 2),
  TILE_D = cssNum('--tile-d', 2.8),
  PX = cssNum('--col-pitch', 2.3),
  PZ = cssNum('--row-pitch', 3.05);
const OPP = cssHex('--zone-opp', 0x8a4650),
  OPP_D = cssHex('--zone-opp-back', 0x6b3a42),
  PLY = cssHex('--zone-p1', 0x3f5f8f),
  PLY_D = cssHex('--zone-p1-back', 0x34507a);
const GAP = cssNum('--half-gap', 1.7); // opponent half moves up, player half moves down: room for the button row
const zRow = r => (r - 1.5) * PZ + (r < 2 ? -GAP / 2 : GAP / 2);
const SX = cssNum('--side-x', 7.4); // the piles (deck, GY, extra deck, exile) left and right of the rows
// hands: wide strips behind each back row (mirrored)
const HAND_W = 4 * PX + TILE_W,
  HAND_D = 2.8,
  HZ = zRow(3) + TILE_D / 2 + 0.6 + HAND_D / 2;
// clouds (King Eye): one dark slab per zone; the zone beneath stays targetable
const cloudGeo = new THREE.BoxGeometry(TILE_W, 0.34, TILE_D),
  cloudHide = new THREE.MeshBasicMaterial({ color: cssHex('--cloud-hidden', 0x07070c) }),
  cloudOwn = new THREE.MeshBasicMaterial({
    color: cssHex('--cloud-own', 0x07070c),
    transparent: true,
    opacity: 0.4,
    depthWrite: false,
  }),
  cloudHot = new THREE.MeshBasicMaterial({ color: cssHex('--cloud-hot', 0x16402a) }); // a foe's cloud over a legal target glows green
// the ground under each half brightens while that player must act (with the board lift)
const GROUND_DIM = new THREE.Color(cssHex('--pad-dim', 0x353c4f)),
  GROUND_LIT = new THREE.Color(cssHex('--pad-lit', 0x707c9c));
// a hand of n cards in `room` world units: spread up to maxSp apart while they fit; past that minSp apart, scrolled by s cards
// (returns the x of each card, the largest scroll and the scroll used)
function scrollSpread(n, room, maxSp, minSp, s) {
  if (n <= 0) return { xs: [], max: 0, s: 0 };
  room = Math.max(0, room);
  const fit = n > 1 ? room / (n - 1) : 0;
  if (n < 2 || fit >= minSp) {
    const sp = n > 1 ? Math.min(maxSp, fit) : 0;
    return { xs: Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * sp || 0), max: 0, s: 0 };
  }
  const max = n - 1 - room / minSp,
    k = Math.min(max, Math.max(0, typeof s === 'number' && isFinite(s) ? s : 0));
  return { xs: Array.from({ length: n }, (_, i) => -room / 2 + (i - k) * minSp), max, s: k };
}
