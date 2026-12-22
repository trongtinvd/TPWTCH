// engine-secrets.js - secrets (owner 2026-12-22): secretly(who, ..), what each seat may know, and the cards made with it: Zapping
// Ground, Secret Twin (Duplicate: copySpell, summonLesserCopy), Unexpected Betrayal (controllerAfterCast); also The Seven Steves and Iron
// Spike Porcupine. Played through commands.
Tests.add('engine-secrets', () => {
  const { eq, check } = Tests.ctx;
  const C = NodeCatalog,
    num = x => ['value', x],
    me = ['player', 'me'],
    foe = ['player', 'foe'];
  const ZG = '99_zapping_ground',
    TW = '101_secret_twin',
    UB = '103_unexpected_betrayal',
    PO = '98_iron_spike_porcupine',
    ST = '97_the_seven_steves';
  const card = (id, frame, more) => Object.assign(C.setFrame(C.emptyCard(), frame), { id, name: id, spellHp: 1 }, more);
  const quick = (id, more, spellHp) => {
    const c = card(id, 'spell', { spellHp: spellHp || 0 });
    c.defaultSpell = Object.assign(C.newSpell('default', 'spell'), { speed: 'Quick' }, more);
    return c;
  };
  const filler = quick('filler', { effect: [['gainLife', me, num(0)]] });
  const pup = card('pup', 'summonUnit', { summonPower: 1, summonHp: 3 });
  const big = card('big', 'summonUnit', { summonPower: 4, summonHp: 30 });
  const bell = card('bell', 'summonEnchantment', { summonHp: 3 });
  const drain = quick('drain', { cost: [['payLife', me, num(2)]], effect: [['dealDamage', foe, num(3), 'normal']] }, 2);
  const snipe = quick('snipe', {
    params: [{ name: 't', value: ['target', 'me', ['summons', 'foe', 'main'], num(1), 'required'] }],
    effect: [['dealDamage', ['param', 't'], num(2), 'normal']],
  });
  const pool = EngineLoader.load(Kit.pool(EngineCards.all().concat([filler, pup, big, bell, drain, snipe])));
  eq('secrets: every card loads', pool.errors, []);
  eq(
    'secrets: no card has a Card Builder problem',
    [ZG, TW, UB, PO, ST, '100_zapping_ground_trap', '102_duplicate'].flatMap(id => C.validateCard(EngineCards.get(id))),
    []
  );
  const none = { opp: {}, own: {} };
  const game = () => {
    const st = Board.newState(pool.cards, Object.assign({ stops: [none, none], askForced: true }, Kit.cfg()));
    for (const p of [0, 1]) for (let i = 0; i < 8; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    Kit.settle(st);
    for (const p of [0, 1]) for (const id of st.hand[p].slice()) Board.move({ state: st, controller: p }, id, 'exile');
    for (const p of [0, 1]) run(st, ['gainAP', me, num(4)], p);
    st.pending = [];
    return st;
  };
  const run = (st, n, p, self) =>
    Engine.run(n, { state: st, controller: p || 0, self: self || null, choose: (w, o, k) => o.slice(0, k) });
  const put = (st, id, p, zone, role) => {
    const s = Board.summon(Engine.ctx({ state: st, controller: p }), id, p, p, zone, role || 'main');
    st.pending = [];
    return s;
  };
  const go = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));
  const add = (st, id, p, where) => Board.addCard(st, id, p, where || 'hand');
  const at = (st, id) => (st.objs[id].place.at === 'board' ? st.objs[id].place.zone : st.objs[id].place.at);
  const life = (st, p) => run(st, ['life', me], p);
  const hp = (st, id) => run(st, ['hp', ['$v', [id]]]);
  // casts and lets it all resolve
  const cast = (st, p, id, pick) => {
    const r = go(st, p, 'cast', { card: id });
    if (r) return r;
    Kit.settle(st, pick);
    return null;
  };
  const want =
    (...ids) =>
    c => {
      const x = ids.filter(i => c.options.includes(i));
      return x.length ? x.slice(0, c.n) : null;
    };
  const seat = (st, p) => EngineView.see(st, p);
  const lines = (st, p, from) =>
    st.events
      .slice(from || 0)
      .map(e => LogWords.line(EngineEvents.forSeat(st, e, p), p))
      .filter(Boolean);
  // everything a seat gets: its view and its events
  const all = (st, p, from) =>
    JSON.stringify(seat(st, p)) + JSON.stringify(st.events.slice(from || 0).map(e => EngineEvents.forSeat(st, e, p)));

  // ======== Zapping Ground
  let st = game();
  let from = st.events.length;
  let asked = null;
  const zg = add(st, ZG, 0);
  cast(st, 0, zg, c => {
    if (c.options.includes('z1f2')) {
      asked = [c.player, c.options.length];
      return ['z1f2'];
    }
    return null;
  });
  eq('Zapping Ground: you choose among the empty zones of both sides', asked, [0, 19]);
  eq(
    'Zapping Ground: you know where the trap is, the foe only where it may be',
    [seat(st, 0).secrets.map(s => [s.name, s.on]), seat(st, 1).secrets.map(s => [s.name, s.on, s.cands.length])],
    [[['Zapping Ground', 'z1f2']], [['Zapping Ground', null, 19]]]
  );
  eq(
    'Zapping Ground: the trap shows only in your view of the zone',
    [
      seat(st, 0).zones.z1f2.statuses.length,
      seat(st, 1).zones.z1f2.statuses.length,
      seat(st, 0).zones.z1f2.maps.length,
      seat(st, 1).zones.z1f2.maps.length,
    ],
    [1, 0, 1, 0]
  );
  const other = EngineEvents.forSeat(
    st,
    st.events.find(e => e.type === 'answer' && e.secret === 0),
    1
  );
  eq('Zapping Ground: the foe is not told the answer', [other.ids, other.say], [undefined, undefined]);
  check(
    'Zapping Ground: no log line of the foe names the zone',
    !lines(st, 1, from).join('|').includes('middle front')
  );
  check(
    'Zapping Ground: the foe reads that a secret was made',
    lines(st, 1, from).join('|').includes('makes a secret choice with Zapping Ground')
  );
  // a foe unit enters another zone: that zone is ruled out; then the trapped one
  const p1 = add(st, 'pup', 1, 'gy'),
    p2 = add(st, 'pup', 1, 'gy');
  Engine.run(['move', ['$v', [p1]], 'board'], { state: st, controller: 1, choose: () => ['z1f1'] });
  Kit.settle(st);
  eq(
    'Zapping Ground: another zone does nothing and is ruled out',
    [hp(st, p1), seat(st, 1).secrets[0].cands.length],
    [3, 18]
  );
  Engine.run(['move', ['$v', [p2]], 'board'], { state: st, controller: 1, choose: () => ['z1f2'] });
  Kit.settle(st);
  eq(
    'Zapping Ground: entering the trapped zone: 1 damage, once, the secret is out',
    [hp(st, p2), st.zones.z1f2.statuses.length, seat(st, 1).secrets],
    [2, 0, []]
  );
  // shifting in counts; two traps on one zone both work; a trap stays when Zapping Ground leaves
  const trap = (s, k) =>
    Engine.run(
      [
        'secretly',
        'me',
        [
          'addMap',
          ['$v', [k]],
          'spellsOf',
          ['union', ['previousValue'], ['printedSpells', '100_zapping_ground_trap']],
          'never',
        ],
      ],
      { state: s, controller: 0, self: zg }
    );
  run(st, ['move', ['$v', [zg]], 'gy']);
  trap(st, 'z1f0');
  trap(st, 'z1f0');
  Engine.run(['shift', ['$v', [p1]], ['$v', ['z1f0']]], { state: st, controller: 1, choose: (w, o) => [o[0]] });
  Kit.settle(st);
  eq(
    'Zapping Ground: shifting in sets off both traps',
    [at(st, p1), hp(st, p1), st.zones.z1f0.statuses.length],
    ['z1f0', 1, 0]
  );
  st = game();
  const zg2 = put(st, ZG, 0, 'z0b0');
  Kit.endTurn(st, 0);
  Kit.endTurn(st, 1);
  eq('Zapping Ground: another trap when your Value spell resolves', (st.secrets || []).length, 1);
  // the bot does not see the foe's trap
  const eye = GreedyBot.eyeCopy(
      st,
      1,
      Object.assign(() => 0.5, { shuffle: x => x.slice() })
    ),
    mine = GreedyBot.eyeCopy(
      st,
      0,
      Object.assign(() => 0.5, { shuffle: x => x.slice() })
    ),
    traps = s => Object.values(s.zones).reduce((n, z) => n + z.statuses.length, 0);
  eq(
    'bot: its copy of the game has no trap of the foe, its own stay',
    [traps(eye), traps(mine), zg2 != null],
    [0, 1, true]
  );

  // ======== Secret Twin: Duplicate
  st = game();
  const tw = add(st, TW, 0),
    dr = add(st, 'drain', 0),
    pu = add(st, 'pup', 0);
  const ap0 = Turn.ap(st, 0);
  asked = null;
  from = st.events.length;
  cast(st, 0, tw, c => {
    if (!c.options.includes(dr)) return null;
    asked = [c.player, c.options.slice().sort()];
    return [dr];
  });
  eq('Twin: 0 AP; the foe chooses one of the revealed cards', [asked, ap0 - Turn.ap(st, 0)], [[1, [dr, pu].sort()], 0]);
  eq(
    'Twin: the foe knows which, you know only the candidates',
    [seat(st, 1).secrets.map(s => s.on), seat(st, 0).secrets.map(s => [s.on, s.cands.slice().sort()])],
    [[dr], [[null, [dr, pu].sort()]]]
  );
  eq(
    'Twin: nothing on your card tells you',
    [seat(st, 0).objs[dr].statuses.filter(s => s.kind === 'map'), seat(st, 0).objs[dr].maps],
    [[], []]
  );
  const lf = [life(st, 0), life(st, 1)];
  let stackSeen = 0;
  go(st, 0, 'cast', { card: dr });
  for (let i = 0; i < 20 && st.stack.length; i++) {
    stackSeen = Math.max(stackSeen, run(st, ['count', ['stackObjects', 'spell']]));
    go(st, st.turn.priority, 'pass');
  }
  eq(
    'Twin: a spell is copied: the effect twice, the cost once',
    [lf[0] - life(st, 0), lf[1] - life(st, 1), stackSeen],
    [2, 6, 2]
  );
  eq('Twin: the secret is out', seat(st, 0).secrets, []);
  // a targeting spell: the copy chooses its own target
  const dup = (s, id) =>
    Engine.run(
      [
        'secretly',
        'foe',
        ['addMap', ['$v', [id]], 'spellsOf', ['union', ['previousValue'], ['printedSpells', '102_duplicate']], 'never'],
      ],
      { state: s, controller: 0, self: tw }
    );
  st = game();
  const t1 = put(st, 'big', 1, 'z1f0'),
    t2 = put(st, 'big', 1, 'z1f1'),
    sn = add(st, 'snipe', 0);
  dup(st, sn);
  let k = 0;
  cast(st, 0, sn, c => (c.options.includes(t1) ? [k++ ? t2 : t1] : null));
  eq('Duplicate: the copy chooses its own target', [hp(st, t1), hp(st, t2)], [28, 28]);
  // a unit: a Lesser copy, however it enters, without Duplicate itself
  const pc = add(st, 'pup', 0);
  dup(st, pc);
  cast(st, 0, pc);
  const own = Object.values(st.zones)
    .filter(z => z.owner === 0 && z.main)
    .map(z => [st.objs[z.main].printed.name, !!st.objs[z.main].lesser]);
  eq('Duplicate: a unit gets one Lesser copy', own, [
    ['pup', false],
    ['pup', true],
  ]);
  const be = add(st, 'bell', 0, 'gy');
  dup(st, be);
  run(st, ['move', ['$v', [be]], 'board']);
  Kit.settle(st);
  eq(
    'Duplicate: an enchantment too, moved from the GY',
    Object.values(st.zones).filter(z => z.owner === 0 && z.row === 'back' && z.main).length,
    2
  );
  // countered before the trigger resolves: no copy
  const dr2 = add(st, 'drain', 0),
    l1 = life(st, 1);
  dup(st, dr2);
  go(st, 0, 'cast', { card: dr2 });
  run(st, ['move', ['$v', [dr2]], 'gy'], 1);
  Kit.settle(st);
  eq('Duplicate: the spell is no longer on the stack: no copy', l1 - life(st, 1), 0);

  // ======== Unexpected Betrayal
  st = game();
  const ub = add(st, UB, 0),
    fd = add(st, 'drain', 1),
    fs = add(st, 'snipe', 1),
    fp = add(st, 'pup', 1);
  asked = null;
  cast(st, 0, ub, c => {
    if (!c.options.includes(fd)) return null;
    asked = [c.player, c.options.length];
    return [fd];
  });
  eq(
    'Betrayal: you choose a card of the foe’s hand; it stays revealed',
    [asked, EngineView.visible(st.objs[fs], 0)],
    [[0, 3], true]
  );
  eq(
    'Betrayal: the foe knows only the candidates',
    seat(st, 1).secrets.map(s => [s.on, s.cands.length]),
    [[null, 3]]
  );
  check(
    'Betrayal: the foe’s view and events do not tell',
    !/"(map|name)":"controllerAfterCast"/.test(all(st, 1)) && !seat(st, 1).objs[fd].maps.length
  );
  Kit.endTurn(st, 0);
  const l0 = [life(st, 0), life(st, 1)];
  eq('Betrayal: cast', cast(st, 1, fd), null);
  eq(
    'Betrayal: the foe paid 2 life and takes the 3 damage; the card goes to its owner’s GY',
    [l0[0] - life(st, 0), l0[1] - life(st, 1), st.gy[1].includes(fd), st.objs[fd].controller],
    [0, 5, true, 1]
  );
  eq('Betrayal: the secret is out', seat(st, 1).secrets, []);
  const betray = (s, id) =>
    Engine.run(['secretly', 'me', ['addMap', ['$v', [id]], 'controllerAfterCast', me, 'never']], {
      state: s,
      controller: 0,
      self: ub,
    });
  // a target: the caster chooses, then the new controller anew
  st = game();
  Kit.endTurn(st, 0);
  const a = put(st, 'big', 0, 'z0f0'),
    b = put(st, 'big', 1, 'z1f0'),
    s2 = add(st, 'snipe', 1);
  betray(st, s2);
  const who = [];
  cast(st, 1, s2, c => {
    if (c.options.includes(a) || c.options.includes(b)) who.push([c.player, c.options.slice()]);
    return null;
  });
  eq('Betrayal: the foe chose its target, then you chose yours', who, [
    [1, [a]],
    [0, [b]],
  ]);
  eq('Betrayal: only your target is hit', [hp(st, a), hp(st, b)], [30, 28]);
  // no legal target for the new controller: it does nothing
  st = game();
  Kit.endTurn(st, 0);
  const a2 = put(st, 'big', 0, 'z0f0'),
    s3 = add(st, 'snipe', 1);
  betray(st, s3);
  eq(
    'Betrayal: no target for you: it is cast and does nothing',
    [cast(st, 1, s3), hp(st, a2), at(st, s3)],
    [null, 30, 'gy']
  );
  // a unit: summoned under your control
  st = game();
  Kit.endTurn(st, 0);
  const u = add(st, 'pup', 1);
  betray(st, u);
  cast(st, 1, u);
  eq(
    'Betrayal: a unit is summoned on your side under your control, the foe stays the owner',
    [st.zones[at(st, u)].owner, Board.ctl(st, u), st.objs[u].owner],
    [0, 0, 1]
  );
  run(st, ['move', ['$v', [u]], 'gy']);
  eq('Betrayal: it goes to its owner’s GY', st.gy[1].includes(u), true);

  // ======== Iron Spike Porcupine (2/6)
  st = game();
  const po = put(st, PO, 0, 'z0f0'),
    sh = put(st, 'big', 1, 'z1f0');
  Engine.run(['dealDamage', ['$v', [po]], num(1), 'normal'], { state: st, controller: 1, self: sh });
  Kit.settle(st);
  eq('Porcupine: a spell of a summon damages it: its power back to that summon', [hp(st, po), hp(st, sh)], [5, 28]);
  Engine.run(['dealDamage', ['$v', [po]], num(1), 'combat'], { state: st, controller: 1, self: sh });
  Kit.settle(st);
  eq('Porcupine: not for combat damage', [hp(st, po), hp(st, sh)], [4, 28]);
  Engine.run(['dealDamage', ['$v', [po]], num(50), 'normal'], { state: st, controller: 1, self: sh });
  Damage.check(st);
  Kit.settle(st);
  eq('Porcupine: also when that damage kills it', [at(st, po), hp(st, sh)], ['gy', 26]);
  st = game();
  Kit.endTurn(st, 0);
  put(st, PO, 0, 'z0f0');
  const l3 = life(st, 1),
    s4 = add(st, 'snipe', 1);
  cast(st, 1, s4);
  eq('Porcupine: a spell card has no HP: nothing is damaged', [life(st, 1), at(st, s4)], [l3, 'gy']);

  // ======== The Seven Steves
  st = game();
  const wall = put(st, 'big', 1, 'z1f0'),
    w2 = put(st, 'big', 1, 'z1f1'),
    f1 = put(st, 'pup', 0, 'z0f0');
  run(st, ['addCounter', ['$v', [f1]], ['string', '+1/+1'], num(2)]);
  const gy = Array.from({ length: 5 }, () => add(st, 'pup', 0, 'gy'));
  const ste = add(st, ST, 0);
  eq('Steves: six units: refused', go(st, 0, 'cast', { card: ste }), 'cond');
  gy.push(add(st, 'big', 0, 'gy'));
  k = 0;
  let min = null;
  cast(st, 0, ste, c => {
    if (c.options.includes(f1) && c.n === 7) {
      min = [c.min, c.options.length];
      return c.options.slice();
    }
    return c.options.includes(wall) ? [k++ ? w2 : wall] : null;
  });
  eq('Steves: exactly 7', min, [7, 7]);
  eq(
    'Steves: they are exiled',
    [f1, ...gy].map(x => at(st, x)),
    Array(7).fill('exile')
  );
  eq(
    'Steves: power on the board (3) to the first target, printed power from the GY (5 x 1 + 4) to the others',
    [hp(st, wall), hp(st, w2), k],
    [27, 21, 7]
  );
});
