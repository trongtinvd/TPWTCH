// engine-ygo-phase3.js - pack "YGO: Tearlaments Ishizu" (owner 2026-12-15), phase 3: Foolish Burial, Terraforming, Primeval
// Planet Perlereino, Tearlaments Scream (+ Scream's Chill), Tearlaments Heartbeat, Tearlaments Sulliek, Tearlaments Cryme, Instant
// Fusion (+ Instant Fusion Limit), played through commands.
Tests.add('engine-ygo-phase3', () => {
  const { eq } = Tests.ctx;
  const num = x => ['value', x],
    me = ['player', 'me'],
    v = x => ['$v', x];
  const C = NodeCatalog;
  const card = (id, frame, more) => Object.assign(C.setFrame(C.emptyCard(), frame), { id, name: id, spellHp: 1 }, more);
  const filler = card('filler', 'spell', { name: 'Filler' });
  filler.defaultSpell.effect = [['draw', me, num(1)]];
  // plain fixtures: Tearlaments units (power 2 and 4), a unit, a big unit, an enchantment
  const tear = card('tear', 'summonUnit', { name: 'Tear', types: ['Tearlaments'], summonPower: 2, summonHp: 3 }),
    tear4 = card('tear4', 'summonUnit', { name: 'Tear Four', types: ['Tearlaments'], summonPower: 4, summonHp: 3 }),
    pup = card('pup', 'summonUnit', { name: 'Pup', summonPower: 1, summonHp: 1 }),
    brute = card('brute', 'summonUnit', { name: 'Brute', summonPower: 6, summonHp: 20 }),
    ench = card('ench', 'summonEnchantment', { name: 'Ench', summonHp: 2 }),
    meadow = card('meadow', 'summonEnchantment', { name: 'Meadow', types: ['Field'], summonHp: 2 }),
    marsh = card('marsh', 'summonEnchantment', { name: 'Marsh', types: ['Field'], summonHp: 2 }),
    ttrap = card('ttrap', 'spell', { name: 'Tear Trap', types: ['Tearlaments', 'Trap'] });
  ttrap.defaultSpell.effect = [['draw', me, num(1)]];
  const pool = EngineLoader.load(
    EngineCards.all().concat([filler, tear, tear4, pup, brute, ench, meadow, marsh, ttrap])
  );
  eq('ygo phase 3: every card loads', pool.errors, []);
  const ID = {
    burial: '57_foolish_burial',
    terra: '58_terraforming',
    perle: '59_primeval_planet_perlereino',
    scream: '60_tearlaments_scream',
    chill: '61_screams_chill',
    heart: '62_tearlaments_heartbeat',
    sulliek: '63_tearlaments_sulliek',
    cryme: '64_tearlaments_cryme',
    instant: '65_instant_fusion',
    limit: '66_instant_fusion_limit',
    kit: '54_tearlaments_kitkallos',
  };
  const none = { opp: {}, own: {} };
  const game = () => {
    const st = Board.newState(pool.cards, { stops: [none, none] });
    for (const p of [0, 1]) for (let i = 0; i < 15; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    for (const p of [0, 1]) for (const id of st.hand[p].slice()) Board.move({ state: st, controller: p }, id, 'gy');
    return st;
  };
  const go = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));
  // answers: the picker's ids, else "yes" to a may, else the first options
  const settle = (st, pick) => {
    Turn.flow(st);
    for (let i = 0; i < 120 && (st.choice || st.stack.length); i++) {
      if (st.choice) {
        const o = st.choice.options,
          mine = pick && pick(st.choice);
        const ids = mine || (o.includes('yes') ? ['yes'] : o.slice(0, Math.max(st.choice.min || 0, 1)));
        go(st, st.choice.player, 'answer', { ids });
      } else go(st, st.turn.priority, 'pass');
    }
    return st;
  };
  // the choice now, answered by the picker (one step, no passing)
  const answer = (st, pick) => {
    Turn.flow(st);
    while (st.choice) {
      const o = st.choice.options,
        mine = pick && pick(st.choice);
      go(st, st.choice.player, 'answer', {
        ids: mine || (o.includes('yes') ? ['yes'] : o.slice(0, Math.max(st.choice.min || 0, 1))),
      });
    }
  };
  const run = (st, n, p, extra) => Engine.run(n, Object.assign({ state: st, controller: p || 0 }, extra));
  const add = (st, id, p, where) => {
    const cid = ID[id] || id;
    if (pool.cards[cid].frame !== 'extraDeckUnit' || where === 'extra') return Board.addCard(st, cid, p, where);
    const x = Board.addCard(st, cid, p, 'extra');
    run(st, ['move', v([x]), where], p);
    return x;
  };
  const put = (st, id, p, zone) => {
    const s = Board.summon(Engine.ctx({ state: st, controller: p }), ID[id] || id, p, p, zone, 'main');
    st.pending = [];
    return s;
  };
  const at = (st, id) => st.objs[id].place.at;
  const from = (st, id) => run(st, ['arrivedFrom', v([id])]);
  const movedBy = (st, id) => run(st, ['movedBy', v([id])]);
  const power = (st, id) => run(st, ['power', v([id])]);
  const life = (st, p) => run(st, ['life', v(p)]);
  const hpOf = (st, id) => run(st, ['hp', v([id])]);
  const has = (ids, id) => (Array.isArray(ids) ? ids.includes(id) : false);
  const toTurn = (st, p) => {
    for (
      let i = 0;
      i < 6 && !(st.turn.player === p && st.turn.step === 'main' && !st.stack.length && !st.choice);
      i++
    ) {
      if (st.choice || st.stack.length) settle(st);
      else go(st, st.turn.player, 'endTurn');
      settle(st);
    }
  };
  const failedOnce = st => st.events.filter(e => e.type === 'triggerFailed' && e.why === 'once').length;
  let st;

  // ======== Foolish Burial: a unit card from the deck to the GY ========
  st = game();
  const fb = add(st, 'burial', 0, 'hand'),
    fbUnit = add(st, 'tear', 0, 'deck');
  add(st, 'pup', 0, 'deck');
  let offered = null;
  eq('Foolish Burial: cast', go(st, 0, 'cast', { card: fb }), null);
  settle(st, ch => {
    if (!ch.options.includes(fbUnit)) return null;
    offered = ch.options;
    return [fbUnit];
  });
  eq(
    'Foolish Burial: only unit cards offered; the picked one went to the GY, sent by a spell',
    [offered && offered.every(id => st.objs[id].printed.frame === 'summonUnit'), at(st, fbUnit), movedBy(st, fbUnit)],
    [true, 'gy', 'effect']
  );
  eq('Foolish Burial: costs no action point', st.ap[0].filter(x => x.spent).length, 0);

  // ======== Terraforming: a Field card from the deck to the hand ========
  st = game();
  const tf = add(st, 'terra', 0, 'hand'),
    field = add(st, 'marsh', 0, 'deck');
  add(st, 'meadow', 0, 'deck');
  offered = null;
  eq('Terraforming: cast', go(st, 0, 'cast', { card: tf }), null);
  settle(st, ch => (ch.options.includes(field) ? ((offered = ch.options), [field]) : null));
  eq(
    'Terraforming: only Field cards offered; the picked one went to the hand',
    [offered && offered.every(id => st.objs[id].printed.types.includes('Field')), at(st, field)],
    [true, 'hand']
  );

  eq('ygo phase 3: no question went unanswered', st.choice || null, null);
});
