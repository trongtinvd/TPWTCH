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
    Kit.pool(EngineCards.all().concat([filler, tear, tear4, pup, brute, ench, meadow, marsh, ttrap]))
  );
  eq('ygo phase 3: every card loads', pool.errors, []);
  // the checks (owner 2026-12-15): "sent to the GY by a spell" and "its spell summons something" are check cards, read by reference
  const uses = id =>
    EngineCards.all()
      .filter(c => JSON.stringify(c).includes('["check","' + id + '"'))
      .map(c => c.id.split('_')[0])
      .join(' ');
  eq(
    'checks: the cards reading them, and no copy of their nodes left in any card',
    [
      uses('67_sent_to_the_gy_by_a_spell'),
      uses('68_spell_summons_something'),
      EngineCards.all()
        .filter(
          c => !c.capsule && /"howMoved",\["self"\]\],\["string","effect"\]|"wouldCastSummon"/.test(JSON.stringify(c))
        )
        .map(c => c.id),
    ],
    ['50 51 52 53 54 55 56 60 62 63 64 80', '56 81', []]
  );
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
  // avatars: two Village Maidens, the avatar turn (owner 2026-12-19: the cards changed by the avatar update are tested there)
  const game = avatars => {
    const st = Board.newState(
      pool.cards,
      Object.assign(
        { stops: [none, none] },
        avatars ? { avatars: ['93_village_maiden', '93_village_maiden'], noRace: true, first: 0 } : Kit.cfg()
      )
    );
    for (const p of [0, 1]) for (let i = 0; i < 15; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    settle(st); // the Value spell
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
  const from = (st, id) => run(st, ['enteredFrom', v([id])]);
  const howMoved = (st, id) => run(st, ['howMoved', v([id])]);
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
      else go(st, st.turn.player, 'activate', { obj: 'player', i: 1 }); // the Passing spell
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
    [offered && offered.every(id => st.objs[id].printed.frame === 'summonUnit'), at(st, fbUnit), howMoved(st, fbUnit)],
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

  // ======== Primeval Planet Perlereino ========
  // cast: 1 AP; entering from the stack adds a Tearlaments unit card from the deck
  st = game();
  const pl = add(st, 'perle', 0, 'hand'),
    plFetch = add(st, 'tear', 0, 'deck');
  eq('Perlereino: cast', go(st, 0, 'cast', { card: pl }), null);
  settle(st, ch => (ch.options.includes(plFetch) ? [plFetch] : null));
  eq(
    'Perlereino: on the board from the stack, 1 AP spent; a Tearlaments unit card added from the deck',
    [at(st, pl), from(st, pl), st.ap[0].filter(x => x.spent).length, at(st, plFetch)],
    ['board', 'stack', 1, 'hand']
  );
  // moved onto the board directly: no search
  st = game();
  const pl2 = add(st, 'perle', 0, 'hand'),
    plKeep = add(st, 'tear', 0, 'deck');
  run(st, ['move', v([pl2]), 'board']);
  settle(st);
  eq('Perlereino: moved onto the board from the hand: no search', [at(st, pl2), at(st, plKeep)], ['board', 'deck']);
  // passive: your extra deck units and Tearlaments main summons get +1 power; not other units, not the foe's
  st = game();
  put(st, 'perle', 0, 'z0b0');
  const bt = put(st, 'tear', 0, 'z0f0'),
    bk = put(st, 'kit', 0, 'z0f1'),
    bp = put(st, 'pup', 0, 'z0f2'),
    ft = put(st, 'tear', 1, 'z1f0');
  eq(
    'Perlereino: +1 power to your Tearlaments and extra deck units only',
    [power(st, bt), power(st, bk), power(st, bp), power(st, ft)],
    [3, st.objs[bk].printed.power + 1, 1, 2]
  );
  // Rains: two of your Tearlaments GY cards go into the deck at once: one trigger (once per turn), the damage = the printed power
  // of the card picked in the order question
  st = game();
  put(st, 'perle', 0, 'z0b0');
  const foeBig = put(st, 'brute', 1, 'z1f0'),
    g2 = add(st, 'tear', 0, 'gy'),
    g4 = add(st, 'tear4', 0, 'gy');
  run(st, ['move', v([g2, g4]), 'deckBottom']);
  Turn.flow(st);
  const ab = (st.choice && st.choice.about) || {};
  eq(
    'Perlereino: one order question for both, siblings, each set off by its card',
    [ab.kind, (ab.triggers || []).map(t => t.once), (ab.triggers || []).map(t => t.by && t.by.ids[0])],
    ['order', [0, 0], [g2, g4]]
  );
  const hp0 = hpOf(st, foeBig);
  settle(st, ch => ((ch.about || {}).kind === 'order' ? ['t1'] : ch.options.includes(foeBig) ? [foeBig] : null));
  eq(
    'Perlereino: the Tear Four one went on: 4 damage to the foe brute; the other dropped',
    [
      hp0 - hpOf(st, foeBig),
      failedOnce(st) + st.events.filter(e => e.type === 'triggerFailed' && e.why === 'may').length,
    ],
    [4, 1]
  );
  const g5 = add(st, 'tear', 0, 'gy');
  run(st, ['move', v([g5]), 'deckBottom']);
  settle(st, ch => (ch.options.includes(foeBig) ? [foeBig] : null));
  eq('Perlereino: once per turn: a third one later this turn does nothing', hpOf(st, foeBig), hp0 - 4);
  // board -> extra deck: Kitkallos on the board sent back to the extra deck sets it off too; a foe card does not
  st = game();
  put(st, 'perle', 0, 'z0b0');
  const fb2 = put(st, 'brute', 1, 'z1f0'),
    kb = put(st, 'kit', 0, 'z0f0'),
    foeT = add(st, 'tear', 1, 'gy');
  run(st, ['move', v([foeT]), 'deckBottom'], 1);
  Turn.flow(st);
  eq(
    'Perlereino: a foe Tearlaments card going into its deck sets nothing off',
    [st.choice, st.stack.length],
    [null, 0]
  );
  const hp1 = hpOf(st, fb2);
  run(st, ['move', v([kb]), 'deckTop']);
  settle(st, ch => (ch.options.includes(fb2) ? [fb2] : null));
  eq(
    'Perlereino: Kitkallos went from the board to the extra deck: damage = its printed power',
    [at(st, kb), hp1 - hpOf(st, fb2)],
    ['extra', pool.cards[ID.kit].summonPower]
  );

  // ======== Tearlaments Scream (+ Scream's Chill) ========
  st = game();
  const sc = add(st, 'scream', 0, 'hand');
  eq('Scream: cast (a Slow summon spell, 0 AP)', go(st, 0, 'cast', { card: sc }), null);
  settle(st);
  eq('Scream: on the board, no AP spent', [at(st, sc), st.ap[0].filter(x => x.spent).length], ['board', 0]);
  // no Tearlaments unit: a unit entering sets nothing off
  put(st, 'pup', 1, 'z1f1');
  st.pending = [];
  Board.summon(Engine.ctx({ state: st, controller: 1 }), 'pup', 1, 1, 'z1f2', 'main');
  Turn.flow(st);
  eq('Scream: without a Tearlaments unit nothing happens', [st.choice, st.stack.length], [null, 0]);
  // with one: a foe unit enters: mill 3, then the foe's units get -1 power until end of turn
  const myT = put(st, 'tear', 0, 'z0f0'),
    fbr = put(st, 'brute', 1, 'z1f3');
  const deck0 = st.deck[0].length;
  Board.summon(Engine.ctx({ state: st, controller: 1 }), 'pup', 1, 1, 'z1f4', 'main');
  settle(st);
  eq(
    'Scream: a foe unit entered: 3 milled; foe units -1 power, yours not',
    [deck0 - st.deck[0].length, power(st, fbr), power(st, myT)],
    [3, 5, 2]
  );
  const deck1 = st.deck[0].length;
  Board.summon(Engine.ctx({ state: st, controller: 0 }), 'pup', 0, 0, 'z0f1', 'main');
  settle(st);
  eq('Scream: once per turn: another unit entering mills nothing', st.deck[0].length, deck1);
  toTurn(st, 1);
  eq('Scream: the chill ended with the turn', power(st, fbr), 6);
  // sent to the GY by a spell: a Tearlaments Trap card from the deck to the hand; as a cost: nothing
  st = game();
  const sc2 = add(st, 'scream', 0, 'hand'),
    trap = add(st, 'ttrap', 0, 'deck');
  run(st, ['move', v([sc2]), 'gy']);
  settle(st, ch => (ch.options.includes(trap) ? [trap] : null));
  eq(
    'Scream: sent to the GY by a spell: a Tearlaments Trap card added from the deck',
    [at(st, sc2), at(st, trap)],
    ['gy', 'hand']
  );
  st = game();
  const sc3 = add(st, 'scream', 0, 'hand'),
    trap2 = add(st, 'ttrap', 0, 'deck');
  run(st, ['move', v([sc3]), 'gy'], 0, { paying: true });
  settle(st);
  eq('Scream: sent to the GY as a cost: nothing', at(st, trap2), 'deck');

  // ======== Tearlaments Heartbeat ========
  st = game();
  const fe = put(st, 'ench', 1, 'z1b0'),
    ownSc = put(st, 'scream', 0, 'z0b0'),
    hb = add(st, 'heart', 0, 'hand'),
    toss = add(st, 'pup', 0, 'hand');
  let hbOpts = null;
  eq('Heartbeat: cast', go(st, 0, 'cast', { card: hb }), null);
  settle(st, ch =>
    ch.options.includes(fe) ? ((hbOpts = ch.options), [fe]) : ch.options.includes(toss) ? [toss] : null
  );
  eq(
    'Heartbeat: both sides’ enchantment main summons can be targeted; the foe’s went into its deck; a card discarded',
    [has(hbOpts, ownSc), at(st, fe), st.deck[1].includes(fe), at(st, toss), at(st, hb)],
    [true, 'deck', true, 'gy', 'gy']
  );
  eq('Heartbeat: its types', st.objs[hb].printed.types, ['Tearlaments']);
  // sent to the GY by a spell: a Tearlaments Trap card in your GY back to the hand (once per turn)
  st = game();
  const hb2 = add(st, 'heart', 0, 'hand'),
    gTrap = add(st, 'scream', 0, 'gy');
  run(st, ['move', v([hb2]), 'gy']);
  settle(st, ch => (ch.options.includes(gTrap) ? [gTrap] : null));
  eq('Heartbeat: sent to the GY by a spell: Scream back to the hand', at(st, gTrap), 'hand');
  run(st, ['move', v([gTrap]), 'gy']);
  settle(st);
  run(st, ['move', v([hb2]), 'hand']);
  run(st, ['move', v([hb2]), 'gy']);
  settle(st);
  eq('Heartbeat: once per turn', at(st, gTrap), 'gy');

  // ======== Tearlaments Sulliek ========
  st = game();
  const sl = add(st, 'sulliek', 0, 'hand');
  eq('Sulliek: cast (Quick, 1 AP)', go(st, 0, 'cast', { card: sl }), null);
  settle(st);
  eq('Sulliek: on the board, 1 AP spent', [at(st, sl), st.ap[0].filter(x => x.spent).length], ['board', 1]);
  const fk = put(st, 'kit', 1, 'z1f0');
  eq('Sulliek: refused without a Tearlaments unit', go(st, 0, 'activate', { obj: sl, i: 0 }) != null, true);
  const slT = put(st, 'tear', 0, 'z0f0');
  eq('Sulliek: activates', go(st, 0, 'activate', { obj: sl, i: 0 }), null);
  settle(st, ch => (ch.options.includes(fk) ? [fk] : ch.options.includes(slT) ? [slT] : null));
  eq(
    'Sulliek: the foe Kitkallos lost all its spells; your Tearlaments unit sent to the GY by a spell',
    [Stats.spellsOf(st, st.objs[fk], 'activate').length, at(st, slT), howMoved(st, slT)],
    [0, 'gy', 'effect']
  );
  toTurn(st, 1);
  add(st, 'tear', 1, 'hand');
  eq('Sulliek: the foe cannot activate Kitkallos any more', go(st, 1, 'activate', { obj: fk, i: 0 }) != null, true);
  // sent to the GY by a spell: a Tearlaments unit card from the deck to the hand
  st = game();
  const sl2 = add(st, 'sulliek', 0, 'hand'),
    slFetch = add(st, 'tear4', 0, 'deck');
  run(st, ['move', v([sl2]), 'gy']);
  settle(st, ch => (ch.options.includes(slFetch) ? [slFetch] : null));
  eq('Sulliek: sent to the GY by a spell: a Tearlaments unit card added', at(st, slFetch), 'hand');

  // ======== Tearlaments Cryme ========
  // a foe spell on the stack: into its owner's deck; a unit card from your hand to the GY
  st = game();
  put(st, 'tear', 0, 'z0f0');
  toTurn(st, 1);
  const fs = add(st, 'filler', 1, 'hand'),
    cr = add(st, 'cryme', 0, 'hand'),
    crToss = add(st, 'pup', 0, 'hand');
  eq('Cryme: the foe casts a spell', go(st, 1, 'cast', { card: fs }), null);
  eq('Cryme: cast in answer', go(st, 0, 'cast', { card: cr }), null);
  let crOpts = null;
  answer(st, ch => (ch.options.includes(fs) ? ((crOpts = ch.options), [fs]) : null));
  eq('Cryme: it cannot target itself', has(crOpts, cr), false);
  settle(st, ch => (ch.options.includes(crToss) ? [crToss] : null));
  eq(
    'Cryme: the foe spell went into its owner’s deck; the pup sent from the hand; Cryme in the GY',
    [at(st, fs), st.deck[1].includes(fs), at(st, crToss), at(st, cr)],
    ['deck', true, 'gy', 'gy']
  );
  // an activate on the stack: it vanishes by the game rule (the card only moves it)
  st = game();
  put(st, 'tear', 0, 'z0f0');
  const kf = put(st, 'kit', 1, 'z1f0');
  put(st, 'pup', 1, 'z1f1');
  toTurn(st, 1);
  add(st, 'tear', 1, 'hand');
  const cr2 = add(st, 'cryme', 0, 'hand');
  add(st, 'pup', 0, 'hand');
  eq('Cryme: the foe activates Kitkallos', go(st, 1, 'activate', { obj: kf, i: 0 }), null);
  answer(st);
  const ability = st.stack[0],
    deckBefore = [st.deck[0].length, st.deck[1].length];
  eq('Cryme: cast against the activate', go(st, 0, 'cast', { card: cr2 }), null);
  answer(st, ch => (ch.options.includes(ability) ? [ability] : null));
  settle(st);
  eq(
    'Cryme: the activate is gone from the stack and went into no deck; Kitkallos stays',
    [st.stack.includes(ability), [st.deck[0].length, st.deck[1].length], at(st, kf)],
    [false, deckBefore, 'board']
  );
  eq(
    'Cryme: the card moves it into a deck, the game rule makes it vanish instead (an activate exists only on the stack)',
    st.events.some(e => e.type === 'move' && e.what === ability && e.to && e.to.at === 'none'),
    true
  );
  // no Tearlaments unit: refused
  st = game();
  toTurn(st, 1);
  const fs3 = add(st, 'filler', 1, 'hand'),
    cr3 = add(st, 'cryme', 0, 'hand');
  go(st, 1, 'cast', { card: fs3 });
  eq('Cryme: refused without a Tearlaments unit', go(st, 0, 'cast', { card: cr3 }) != null, true);
  // sent to the GY by a spell: one of your exiled Tearlaments unit cards back to the hand
  st = game();
  const cr4 = add(st, 'cryme', 0, 'hand'),
    ex = add(st, 'tear', 0, 'exile');
  run(st, ['move', v([cr4]), 'gy']);
  settle(st, ch => (ch.options.includes(ex) ? [ex] : null));
  eq('Cryme: sent to the GY by a spell: the exiled Tear back to the hand', at(st, ex), 'hand');

  // ======== Instant Fusion (+ Instant Fusion Limit: when your Passing spell is put on the stack) ========
  st = game(true);
  run(st, ['gainAP', me, num(1)]);
  const inf = add(st, 'instant', 0, 'hand'),
    ik = add(st, 'kit', 0, 'extra');
  eq('Instant Fusion: cast (2 AP)', go(st, 0, 'cast', { card: inf }), null);
  settle(st, ch => (ch.options.includes(ik) ? [ik] : null));
  const canAttack = id =>
    Engine.truthy(Dict.need(Stats.live(st), 'canAttack')(Engine.ctx({ state: st }), [['$v', id]]));
  eq(
    'Instant Fusion: Kitkallos moved onto the board from the extra deck, 2 AP spent; it cannot attack',
    [at(st, ik), from(st, ik), st.ap[0].filter(x => x.spent).length, canAttack(ik)],
    ['board', 'extra', 2, false]
  );
  go(st, 0, 'activate', { obj: 'player', i: 1 }); // the Passing spell
  Turn.flow(st);
  eq(
    'Instant Fusion: the Passing spell put on the stack: Fades goes on the stack above it',
    st.stack.map(x => st.objs[x].role || 'trigger'),
    ['trigger', 'passing']
  );
  settle(st);
  eq(
    'Instant Fusion: it went to the GY, by a spell, before the turn ended',
    [at(st, ik), howMoved(st, ik)],
    ['gy', 'effect']
  );
  eq(
    'Instant Fusion: refused with one action point',
    (() => {
      const s2 = game(),
        c = add(s2, 'instant', 0, 'hand');
      add(s2, 'kit', 0, 'extra');
      return go(s2, 0, 'cast', { card: c }) != null;
    })(),
    true
  );
  eq('ygo phase 3: no question went unanswered', st.choice || null, null);
});
