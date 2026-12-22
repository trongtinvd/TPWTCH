// engine-ygo-cards.js - pack "YGO: Tearlaments Ishizu" (owner 2026-12-14), phase 2: the Tearlaments fusion capsule and the
// Tearlaments core cards (Scheiren, Havnis, Merrli, Reinoheart, Kitkallos, Kaleido-Heart, Rulkallos), played through commands.
Tests.add('engine-ygo-cards', () => {
  const { eq } = Tests.ctx;
  const num = x => ['value', x],
    me = ['player', 'me'],
    v = x => ['$v', x];
  const C = NodeCatalog;
  const filler = Object.assign(C.setFrame(C.emptyCard(), 'spell'), { id: 'filler', name: 'Filler', spellHp: 1 });
  filler.defaultSpell.effect = [['draw', me, num(1)]];
  const seek = Object.assign(C.setFrame(C.emptyCard(), 'spell'), { id: 'seek', name: 'Seek', spellHp: 1 });
  seek.defaultSpell.effect = [['move', ['cards', me, 'deck'], 'hand']];
  const pool = EngineLoader.load(Kit.pool(EngineCards.all().concat([filler, seek])));
  eq('ygo cards: every card loads', pool.errors, []);
  const ID = {
    fusion: '49_tearlaments_fusion',
    scheiren: '50_tearlaments_scheiren',
    havnis: '51_tearlaments_havnis',
    merrli: '52_tearlaments_merrli',
    reino: '53_tearlaments_reinoheart',
    kit: '54_tearlaments_kitkallos',
    kaleido: '55_tearlaments_kaleido_heart',
    rul: '56_tearlaments_rulkallos',
  };
  const none = { opp: {}, own: {} };
  const game = () => {
    const st = Board.newState(pool.cards, Kit.cfg({ stops: [none, none] }));
    for (const p of [0, 1]) for (let i = 0; i < 15; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    Kit.toMain(st); // the test hero's Value spell (1 point)
    for (const p of [0, 1]) for (const id of st.hand[p].slice()) Board.move({ state: st, controller: p }, id, 'gy');
    return st;
  };
  const go = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));
  const asked = [];
  // answers: "yes" to a may, else the first options (or a picker)
  const settle = (st, pick) => {
    Turn.flow(st);
    for (let i = 0; i < 120 && (st.choice || st.stack.length); i++) {
      if (st.choice) {
        const o = st.choice.options;
        asked.push(st.choice.about && st.choice.about.kind);
        const ids = o.includes('yes') ? ['yes'] : (pick && pick(st.choice)) || o.slice(0, st.choice.n);
        go(st, st.choice.player, 'answer', { ids });
      } else go(st, st.turn.priority, 'pass');
    }
    return st;
  };
  const run = (st, n, p, extra) => Engine.run(n, Object.assign({ state: st, controller: p || 0 }, extra));
  // an extra deck unit card can only be added to the extra deck: moved from there
  const add = (st, id, p, where) => {
    const cid = ID[id] || id;
    if (pool.cards[cid].frame !== 'extraDeckUnit' || where === 'extra') return Board.addCard(st, cid, p, where);
    const x = Board.addCard(st, cid, p, 'extra');
    run(st, ['move', v([x]), where], p);
    return x;
  };
  const top = (st, id, p) => {
    const x = add(st, id, p, 'deck');
    st.deck[p].splice(st.deck[p].indexOf(x), 1);
    st.deck[p].unshift(x);
    return x;
  };
  const put = (st, id, p, zone) => {
    const s = Board.summon(Engine.ctx({ state: st, controller: p }), ID[id] || id, p, p, zone, 'main');
    return s;
  };
  const at = (st, id) => st.objs[id].place.at;
  const from = (st, id) => run(st, ['enteredFrom', v([id])]);
  const nameAt = (st, p, z) => (st.zones[z].main ? st.objs[st.zones[z].main].printed.name : null);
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

  // ======== Scheiren: summons itself from the hand, sends a unit from the hand, mills 3 ========
  let st = game();
  const sch = add(st, 'scheiren', 0, 'hand'),
    mer = add(st, 'merrli', 0, 'hand');
  const deck0 = st.deck[0].length;
  eq('Scheiren: activate from the hand', go(st, 0, 'activate', { obj: sch, i: 0 }), null);
  settle(st);
  eq(
    'Scheiren: on the board from the hand; Merrli sent to the GY; 3 cards milled',
    [at(st, sch), from(st, sch), at(st, mer), deck0 - st.deck[0].length],
    ['board', 'hand', 'gy', 3]
  );
  const alone = add(st, 'scheiren', 1, 'hand');
  eq(
    'Scheiren: refused with no other unit card in the hand',
    go(st, 1, 'activate', { obj: alone, i: 0 }) != null,
    true
  );

  // ======== the fusion capsule: Scheiren milled by a spell fuses with Merrli on the board into Kitkallos ========
  st = game();
  const kit = add(st, 'kit', 0, 'extra'),
    m2 = put(st, 'merrli', 0, 'z0f0'),
    s2 = top(st, 'scheiren', 0);
  settle(st); // Merrli's enter trigger mills 3: Scheiren among them
  eq(
    'fusion: Kitkallos entered from the stack; Merrli went to the deck bottom',
    [at(st, kit), from(st, kit), st.deck[0].slice(-2).includes(m2)],
    ['board', 'stack', true]
  );
  eq(
    'fusion: Scheiren went to the deck too, then Kitkallos took it from the deck to the hand (its first mode)',
    [st.events.some(e => e.type === 'move' && e.what === s2 && e.to.at === 'deck' && e.as === 'material'), at(st, s2)],
    [true, 'hand']
  );
  eq('fusion: the materials are remembered', run(st, ['materialsOf', v([kit])]).sort(), [m2, s2].sort());
  // sent as a cost: no fusion
  st = game();
  const k3 = add(st, 'kit', 0, 'extra'),
    s3 = add(st, 'scheiren', 0, 'hand');
  put(st, 'merrli', 0, 'z0f0');
  st.pending = [];
  run(st, ['move', v([s3]), 'gy'], 0, { paying: true });
  settle(st);
  eq('fusion: Scheiren sent to the GY as a cost does not fuse', [at(st, s3), at(st, k3)], ['gy', 'extra']);

  // ======== Reinoheart: back from the GY, sends a revealed Tearlaments, exiled when it leaves ========
  st = game();
  const r1 = add(st, 'reino', 0, 'hand'),
    s4 = add(st, 'scheiren', 0, 'hand');
  run(st, ['move', v([r1]), 'gy']);
  settle(st);
  eq(
    'Reinoheart: back on the board from the GY; the revealed Scheiren in the GY',
    [at(st, r1), from(st, r1), at(st, s4)],
    ['board', 'gy', 'gy']
  );
  run(st, ['dealDamage', v([r1]), num(9), 'normal'], 1);
  Damage.check(st);
  eq('Reinoheart: killed after that, it is exiled', at(st, r1), 'exile');
  // owner 2026-12-17 (playtest): the cost reveals any Tearlaments card from your hand or board (a spell too); at resolution the
  // revealed card is sent, or if it left, another Tearlaments from your hand or board: Reinoheart itself when nothing else is left
  {
    const st = game();
    const r = add(st, 'reino', 0, 'hand'),
      hb = add(st, '62_tearlaments_heartbeat', 0, 'hand');
    run(st, ['move', v([r]), 'gy']);
    settle(st);
    eq('Reinoheart: a Tearlaments spell in hand can be revealed and is sent', [at(st, r), at(st, hb)], ['board', 'gy']);
  }
  {
    const st = game();
    const r = add(st, 'reino', 0, 'hand'),
      s = add(st, 'scheiren', 0, 'hand');
    run(st, ['move', v([r]), 'gy']);
    Turn.flow(st);
    while (st.choice)
      go(st, st.choice.player, 'answer', {
        ids: st.choice.options.includes('yes') ? ['yes'] : st.choice.options.slice(0, st.choice.n),
      });
    eq('Reinoheart: on the stack, Scheiren revealed', [st.stack.length, at(st, s)], [1, 'hand']);
    run(st, ['move', v([s]), 'exile']);
    const seen = [];
    settle(st, c => (seen.push(c.options.slice()), null));
    eq('Reinoheart: the revealed card left, nothing else: it is back, then sends itself (exiled)', at(st, r), 'exile');
    eq('Reinoheart: the revealed card stays where it went', at(st, s), 'exile');
    eq(
      'Reinoheart: it sent itself (its only option; a bare test state settles it alone)',
      EngineNarrate.events(st, 0, 1).filter(l => /Reinoheart: your foe's thumb front → your foe's exile/.test(l))
        .length,
      1
    );
  }
  {
    const st = game();
    const r = add(st, 'reino', 0, 'hand'),
      s = add(st, 'scheiren', 0, 'hand');
    run(st, ['move', v([r]), 'gy']);
    Turn.flow(st);
    while (st.choice)
      go(st, st.choice.player, 'answer', {
        ids: st.choice.options.includes('yes') ? ['yes'] : st.choice.options.slice(0, st.choice.n),
      });
    run(st, ['move', v([s]), 'exile']);
    const hb = add(st, '62_tearlaments_heartbeat', 0, 'hand');
    const seen = [];
    settle(st, c => (c.options.includes(r) ? (seen.push(c.options.slice()), [hb]) : null));
    eq('Reinoheart: revealed card gone, another Tearlaments in hand: pick it or Reinoheart', seen, [[hb, r]]);
    eq('Reinoheart: the picked card is sent, Reinoheart stays', [at(st, hb), at(st, r)], ['gy', 'board']);
  }
  // its trigger checks the card is still in the GY (owner 2026-12-14: a fusion put it in the deck first, it came back from there)
  st = game();
  const r3 = add(st, 'reino', 0, 'hand');
  add(st, 'scheiren', 0, 'hand');
  run(st, ['move', v([r3]), 'gy']);
  Turn.flow(st);
  while (st.choice)
    go(st, st.choice.player, 'answer', {
      ids: st.choice.options.includes('yes') ? ['yes'] : st.choice.options.slice(0, st.choice.n),
    });
  eq('Reinoheart: its trigger is on the stack', st.stack.length, 1);
  run(st, ['move', v([r3]), 'deckBottom']);
  settle(st);
  eq('Reinoheart: it left the GY before the trigger resolved: it stays in the deck', at(st, r3), 'deck');
  eq(
    'log: the trigger is named by its card as seen when it went on the stack (the card is in a deck now)',
    EngineNarrate.events(st, 0, 1).filter(l => /resolves$/.test(l) && /Reinoheart Returns/.test(l)),
    ['Tearlaments Reinoheart: Reinoheart Returns resolves']
  );
  st = game();
  const r2 = put(st, 'reino', 0, 'z0f0');
  const deckTears = () => st.deck[0].filter(id => st.objs[id].printed.types.includes('Tearlaments'));
  top(st, 'merrli', 0);
  settle(st);
  eq(
    'Reinoheart: entering sends a Tearlaments unit from the deck to the GY',
    [deckTears().length, at(st, r2)],
    [0, 'board']
  );

  // ======== Kitkallos and Rulkallos materials; Kaleido-Heart is never a material ========
  st = game();
  const rul = add(st, 'rul', 0, 'extra'),
    kc = add(st, 'kit', 0, 'gy'),
    kal = add(st, 'kaleido', 0, 'gy'),
    mc = add(st, 'merrli', 0, 'gy');
  eq(
    'materials: Rulkallos = Kitkallos + a Tearlaments unit; Kaleido-Heart (a Tearlaments) is never one',
    [run(st, ['summonRuleMet', v([rul]), v([kc, mc])]), run(st, ['summonRuleMet', v([rul]), v([kc, kal])])],
    [1, 0]
  );

  // ======== Rulkallos: shelters other Aqua units from combat, refuses a foe summon spell, returns if fusion summoned ========
  st = game();
  const R = put(st, 'rul', 0, 'z0f0'),
    aq = put(st, 'merrli', 0, 'z0f1'),
    aq2 = put(st, 'merrli', 0, 'z0f2');
  st.pending = [];
  run(st, ['dealDamage', v([aq]), num(9), 'combat'], 1);
  run(st, ['dealDamage', v([aq2]), num(9), 'normal'], 1);
  Damage.check(st);
  eq(
    'Rulkallos: an Aqua unit survives lethal combat damage, not lethal spell damage',
    [at(st, aq), at(st, aq2)],
    ['board', 'gy']
  );
  settle(st);
  toTurn(st, 1);
  const foeUnit = add(st, 'havnis', 1, 'hand'),
    tear = add(st, 'merrli', 0, 'hand');
  const sk = add(st, 'seek', 1, 'hand');
  eq('Rulkallos: the foe casts a spell that moves cards to its hand', go(st, 1, 'cast', { card: sk }), null);
  eq('Rulkallos: not a summon: nothing to refuse', go(st, 0, 'activate', { obj: R, i: 0 }) != null, true);
  settle(st);
  toTurn(st, 1);
  eq('Rulkallos: the foe casts a unit', go(st, 1, 'cast', { card: foeUnit }), null);
  eq(
    'Rulkallos: the foe unit spell is on the stack, Rulkallos’ controller holds priority',
    [st.stack.includes(foeUnit), st.turn.priority],
    [true, 0]
  );
  eq('Rulkallos: activates against it', go(st, 0, 'activate', { obj: R, i: 0 }), null);
  settle(st, ch => (ch.options.includes(foeUnit) ? [foeUnit] : ch.options.includes(tear) ? [tear] : null));
  eq(
    'Rulkallos: the foe unit spell was countered; a Tearlaments card sent from the hand',
    [at(st, foeUnit), at(st, tear)],
    ['gy', 'gy']
  );
  // returns only when it came from the stack
  st = game();
  const rx = add(st, 'rul', 0, 'extra');
  run(st, ['castCards', v([rx]), 'both']);
  settle(st);
  eq('Rulkallos: cast for free, it entered from the stack', [at(st, rx), from(st, rx)], ['board', 'stack']);
  run(st, ['dealDamage', v([rx]), num(9), 'normal'], 1);
  Damage.check(st);
  settle(st);
  eq('Rulkallos: killed by a spell, it returns from the GY', [at(st, rx), from(st, rx)], ['board', 'gy']);
  run(st, ['dealDamage', v([rx]), num(9), 'normal'], 1);
  Damage.check(st);
  settle(st);
  eq('Rulkallos: not again (it did not enter from the stack this time)', at(st, rx), 'gy');

  // ======== Havnis: answers a spell from a foe summon on the board ========
  st = game();
  const fk = put(st, 'kit', 1, 'z1f0');
  put(st, 'merrli', 1, 'z1f1');
  settle(st);
  toTurn(st, 1);
  const hv = add(st, 'havnis', 0, 'hand');
  add(st, 'merrli', 1, 'hand');
  eq('Havnis: the foe activates Kitkallos on the board', go(st, 1, 'activate', { obj: fk, i: 0 }), null);
  settle(st);
  eq('Havnis: on the board from the hand', [at(st, hv), from(st, hv)], ['board', 'hand']);

  // ======== Kaleido-Heart: entering shuffles a foe summon into its deck ========
  st = game();
  const victim = put(st, 'merrli', 1, 'z1f0');
  st.pending = [];
  const kh = add(st, 'kaleido', 0, 'extra');
  run(st, ['castCards', v([kh]), 'both']);
  settle(st);
  eq('Kaleido-Heart: the foe summon went into its owner’s deck', [at(st, kh), at(st, victim)], ['board', 'deck']);
  eq('ygo cards: no question went unanswered', st.choice, null);
  eq('ygo cards: a name check', nameAt(st, 0, st.objs[kh].place.zone), 'Tearlaments Kaleido-Heart');
});
