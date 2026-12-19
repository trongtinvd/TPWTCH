// engine-track.js - condition and cost tracking in the seat view (owner 2026-12-11, claude/HANDOFF_card_ui.md step 4). The ENGINE
// checks and sends, the client only shows: per object of the seat, obj.track = one mark per box (the order the inspector draws them),
// {if: {ok: true | false | '?', nums: [{who, a, need, op}]}, cost: true | false} or null; an extra deck card also gets obj.ready.
// '?' = something the seat cannot see decides. Seeing never changes the game.
Tests.add('engine-track', () => {
  const { eq } = Tests.ctx;
  const n = x => ['value', x],
    me = ['player', 'me'];
  const filler = Object.assign(NodeCatalog.setFrame(NodeCatalog.emptyCard(), 'spell'), {
    id: 'filler',
    name: 'filler',
    spellHp: 1,
  });
  Object.assign(filler.defaultSpell, { speed: 'Quick', effect: [['draw', me, n(1)]] });
  const pool = EngineLoader.load(Kit.pool(EngineCards.all().concat([filler])));
  eq('track: the cards load', pool.errors, []);
  const none = { opp: {}, own: {} };
  const ID = Object.fromEntries(EngineCards.all().map(c => [c.name, c.id]));
  const game = () => {
    const st = Board.newState(pool.cards, Kit.cfg({ stops: [none, none] })); // the test hero: 1 point from its Value spell
    for (const p of [0, 1]) for (let i = 0; i < 20; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    return Kit.toMain(st);
  };
  const card = (st, name, p, where) => Board.addCard(st, ID[name] || name, p, where);
  const put = (st, name, p, zone) => {
    const s = Board.summon(Engine.ctx({ state: st, controller: p }), ID[name], p, p, zone, 'main', false, true);
    Turn.flow(st);
    return s;
  };
  const see = (st, seat) => EngineView.see(st, seat || 0);
  const ifOf = (v, id, i) => {
    const m = (v.objs[id].track || [])[i || 0];
    return m && m.if ? m.if.ok : null;
  };
  // the box of a kind (the inspector's order: EngineClient.boxes) and its mark
  const markOf = (v, id, kind) => {
    const o = v.objs[id],
      boxes = o.boxes || v.cards[o.cardId].boxes,
      i = boxes.findIndex(b => b.kind === kind);
    return i < 0 ? undefined : (o.track || [])[i] || null; // no track at all = no mark on any box
  };
  const run = (st, t, p) => Engine.run(t, { state: st, controller: p || 0 });

  // ---- an extra deck condition, with its numbers (L4: both players drew 8 or more this game)
  {
    const st = game(),
      l4 = card(st, 'L4: The Librarian', 0, 'extra'),
      drew = p => run(st, ['history', ['player', p ? 'foe' : 'me'], 'draws', 'game'], 0);
    let v = see(st);
    const m = markOf(v, l4, 'condition');
    eq('L4: not ready at the start', [v.objs[l4].ready, m.if.ok], [false, false]);
    eq(
      'L4: the numbers of each player (the opening hand is not drawn)',
      m.if.nums.map(x => [x.who, x.a, x.need]),
      [
        ['me', drew(0), 8],
        ['foe', drew(1), 8],
      ]
    );
    const d0 = drew(0);
    run(st, ['draw', me, n(8)], 0);
    v = see(st);
    eq(
      'L4: I drew 8 more, the foe none: still not ready',
      [v.objs[l4].ready, markOf(v, l4, 'condition').if.nums[0].a],
      [false, d0 + 8]
    );
    run(st, ['draw', ['player', 'foe'], n(8)], 0);
    v = see(st);
    eq('L4: both drew 8: ready, lit', [v.objs[l4].ready, markOf(v, l4, 'condition').if.ok], [true, true]);
    eq('L4: the materials box has no mark', markOf(v, l4, 'materials'), null);
    eq('L4: the foe does not see my extra deck: no track', see(st, 1).objs[l4], undefined);
  }
  // ---- Widow Maker: any player lost life (paid life counts)
  {
    const st = game(),
      w = card(st, 'Widow Maker', 0, 'extra');
    eq('Widow: nobody lost life', see(st).objs[w].ready, false);
    run(st, ['payLife', ['player', 'foe'], n(1)], 1);
    eq('Widow: the foe paid life: ready', see(st).objs[w].ready, true);
  }
  // ---- a cast from hand: the condition is judged with the card already on the stack (Bolt: something under it)
  {
    const st = game(),
      bolt = card(st, 'Bolt', 0, 'hand'),
      f = card(st, 'filler', 0, 'hand');
    eq('Bolt: empty stack: its If is not met', markOf(see(st), bolt, 'default').if.ok, false);
    eq('Bolt: no cost line, no cost mark', markOf(see(st), bolt, 'default').cost, undefined);
    Turn.act(st, 0, { t: 'cast', card: f });
    eq('Bolt: a spell on the stack: met', markOf(see(st), bolt, 'default').if.ok, true);
  }
  // ---- costs: Double Summon pays 3 life (paying life can kill you: always payable)
  {
    const st = game(),
      ds = card(st, 'Double Summon', 0, 'hand');
    eq('Double Summon: its cost can be paid', markOf(see(st), ds, 'default').cost, true);
    run(st, ['payLife', me, n(19)], 0);
    eq('Double Summon: at 1 life: still payable', markOf(see(st), ds, 'default').cost, true);
  }
  // ---- a summon's activate: Vanguard spends an attack counter; Archer: front row, pay 1 life
  {
    const st = game(),
      van = put(st, 'Vanguard', 0, 'z0f1'),
      arch = put(st, 'Archer', 0, 'z0f2'),
      back = put(st, 'Archer', 0, 'z0b3');
    let v = see(st);
    eq('Vanguard: no attack counter: cost not payable', markOf(v, van, 'activate'), { cost: false });
    run(st, ['addCounter', ['$v', van], ['string', 'attack'], n(1)], 0);
    eq('Vanguard: with a counter: payable', markOf(see(st), van, 'activate'), { cost: true });
    v = see(st);
    eq(
      'Archer: front row met, back row not; the cost payable',
      [markOf(v, arch, 'activate').if.ok, markOf(v, back, 'activate').if.ok, markOf(v, arch, 'activate').cost],
      [true, false, true]
    );
    eq('Archer: the summon spell box has no mark', markOf(v, arch, 'default'), null);
    eq('the foe sees my summons but gets no track of them', see(st, 1).objs[arch].track, undefined);
  }
  // ---- a card in the GY: Quick Intuition (exile itself) works there; in hand its GY activate gets no mark
  {
    const st = game(),
      qi = card(st, 'Quick Intuition', 0, 'gy'),
      qh = card(st, 'Quick Intuition', 0, 'hand');
    eq('Quick Intuition in the GY: its cost is payable', markOf(see(st), qi, 'activate'), { cost: true });
    eq('Quick Intuition in hand: its GY ability has no mark', markOf(see(st), qh, 'activate'), null);
  }
  // ---- something hidden decides: Scout ("a foe unit in its column") facing King Eye's cloud
  {
    const st = game(),
      scout = put(st, 'Scout', 0, 'z0f2');
    eq('Scout: no foe unit in its column', markOf(see(st), scout, 'activate').if.ok, false);
    put(st, 'King Eye', 1, 'z1f0');
    put(st, 'Archer', 1, 'z1f2');
    eq('Scout: the column is under a cloud: ?', markOf(see(st), scout, 'activate').if.ok, '?');
    eq('Scout: the cloud’s owner sees no track of my Scout', see(st, 1).objs[scout].track, undefined);
  }
  // ---- marks line up with the boxes the inspector draws; seeing never changes the game
  {
    const st = game();
    put(st, 'Shield Army', 0, 'z0f1');
    put(st, 'Deep Sea Shark', 0, 'z0f2');
    card(st, 'Charm', 0, 'hand');
    card(st, 'Underworld Fusion', 0, 'hand');
    card(st, 'Widow Maker', 0, 'extra');
    const before = JSON.stringify(Object.assign({}, st, { pool: null, events: null })),
      ver = st.ver,
      nEv = st.events.length,
      v = see(st),
      bad = Object.values(v.objs)
        .filter(o => o.track)
        .filter(o => o.track.length !== (o.boxes || v.cards[o.cardId].boxes).length)
        .map(o => o.name);
    eq('every track has one mark per box', bad, []);
    eq(
      'tracked: only what has a mark (Charm: its action point cost; Underworld Fusion in hand has nothing to judge there; Shield Army: its trigger’s condition is in its event since 2026-12-14, judged only when the event happens)',
      Object.values(v.objs)
        .filter(o => o.track)
        .map(o => o.name)
        .sort(),
      ['Charm', 'Deep Sea Shark', 'Widow Maker']
    );
    eq(
      'the game is unchanged (state, version, log)',
      [JSON.stringify(Object.assign({}, st, { pool: null, events: null })) === before, st.ver, st.events.length],
      [true, ver, nEv]
    );
    const shark = Object.values(v.objs).find(o => o.name === 'Deep Sea Shark'),
      sb = v.cards[shark.cardId].boxes;
    eq(
      'Shark: its two triggers: the 3 life cost payable; the second combat: its cost (the foe draws 5) payable (its condition is in its event)',
      sb
        .map((b, i) => [b.kind, shark.track[i]])
        .filter(x => x[0] === 'trigger')
        .map(x => x[1]),
      [{ cost: true }, { cost: true }]
    );
  }
});
