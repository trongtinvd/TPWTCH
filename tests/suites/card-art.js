// card-art.js - every card names its art file (owner 2026-12-11: the `art` field is the only source of a card's model) and the file
// is a model the game can read: a GLB 2.0 with at least one mesh, or a PNG. Node only (it reads the files); the browser skips it.
Tests.add('card-art', () => {
  const { check, eq } = Tests.ctx;
  if (typeof readRepoBytes !== 'function') return;
  const text = u => new TextDecoder().decode(u),
    u32 = (u, i) => u[i] | (u[i + 1] << 8) | (u[i + 2] << 16) | (u[i + 3] * 2 ** 24);
  // what is wrong with a GLB file, or ''
  function glbProblem(u) {
    if (text(u.subarray(0, 4)) !== 'glTF') return 'not a GLB';
    if (u32(u, 4) !== 2) return 'not glTF 2.0';
    if (u32(u, 8) !== u.length) return 'its length field is wrong';
    const n = u32(u, 12);
    if (text(u.subarray(16, 20)) !== 'JSON') return 'no JSON chunk';
    let j;
    try {
      j = JSON.parse(text(u.subarray(20, 20 + n)));
    } catch (e) {
      return 'its JSON does not parse';
    }
    if (!(j.meshes || []).length) return 'no mesh';
    const bin = 20 + n,
      size = bin < u.length ? u32(u, bin) : 0;
    if ((j.buffers || []).some(b => !b.uri && b.byteLength > size)) return 'its binary chunk is too short';
    return '';
  }
  const bad = [],
    used = {};
  for (const c of EngineCards.all()) {
    const a = c.art || '';
    if (!a && c.frame === 'character') continue; // an avatar's model is the owner's own (owner 2026-12-18): none yet
    if (!a) {
      bad.push(c.id + ': no art');
      continue;
    }
    if (!/\.(glb|png)$/i.test(a)) {
      bad.push(c.id + ': ' + a + ' is not a .glb or .png');
      continue;
    }
    const u = readRepoBytes('godot/' + a);
    if (!u) bad.push(c.id + ': ' + a + ' does not exist');
    else if (/\.glb$/i.test(a) && glbProblem(u)) bad.push(c.id + ': ' + a + ' ' + glbProblem(u));
    else if (/\.png$/i.test(a) && !(u[1] === 0x50 && u[2] === 0x4e && u[3] === 0x47))
      bad.push(c.id + ': ' + a + ' is not a PNG');
    (used[a] = used[a] || []).push(c.id);
  }
  eq('card art: every card has a readable model', bad, []);
  check(
    'card art: a card made from its id uses assets/3dModels/cards/<id>.glb',
    EngineCards.all().filter(c => c.art === 'assets/3dModels/cards/' + c.id + '.glb').length >= 30
  );
  eq(
    "card art: Shield Army uses the owner's model",
    EngineCards.get('9_shield_army').art,
    'assets/models/ShieldArmy/ShieldArmy.glb'
  );
  // the test of the checker itself
  const fake = j => {
    const js = new TextEncoder().encode(JSON.stringify(j)),
      n = js.length,
      u = new Uint8Array(20 + n),
      put = (i, v) => [0, 1, 2, 3].forEach(k => (u[i + k] = (v >>> (8 * k)) & 255));
    u.set(new TextEncoder().encode('glTF'), 0);
    put(4, 2);
    put(8, u.length);
    put(12, n);
    u.set(new TextEncoder().encode('JSON'), 16);
    u.set(js, 20);
    return u;
  };
  eq(
    'card art: the checker: a GLB without a mesh, a good one, garbage',
    [
      glbProblem(fake({ asset: { version: '2.0' } })),
      glbProblem(fake({ meshes: [{}] })),
      glbProblem(new Uint8Array(30)),
    ],
    ['no mesh', '', 'not a GLB']
  );
});
