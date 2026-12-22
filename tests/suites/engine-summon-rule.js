// engine-summon-rule.js - the summon rule (owner 2026-12-13, Docs/RULES.md "Summons"): summoning puts the card itself onto the
// board; it gains the type "summoned" and keeps its id. Leaving the board it loses "summoned" and every damage, status and map,
// and is a plain card again wherever it goes. Lesser Summons are not cards: "summoned" too, they vanish when they leave. Any arrival
// of a card on the board is a summon (a summon node, a cast resolving, a move to the board). Maps given to a card on the stack
// stay when it lands; if it is countered they end. No summon numbering.
Tests.add('engine-summon-rule', () => {
  const { eq, check } = Tests.ctx;
  const num = x => ['value', x],
    me = ['player', 'me'];
  const card = (id, frame, more) => {
    const c = NodeCatalog.setFrame(NodeCatalog.emptyCard(), frame);
    c.id = id;
    c.name = id;
    return Object.assign(c, more);
  };
  const bolt = card('bolt', 'spell', { spellHp: 0 });
  bolt.defaultSpell.effect = [['draw', me, num(1)]];
  const filler = card('filler', 'spell', { spellHp: 1 });
  filler.defaultSpell.effect = [['draw', me, num(1)]];
  // a unit whose enter trigger gains 1 life (a move to the board is an arrival too)
  const healer = card('healer', 'summonUnit', { summonPower: 1, summonHp: 1, spellHp: 0 });
  healer.trigger = [
    {
      name: 'Hello',
      kind: 'trigger',
      hp: 0,
      cond: null,
      cost: [],
      params: [],
      when: ['onEnter', ['self']],
      may: false,
      in: ['board'],
      effect: [['gainLife', me, num(1)]],
    },
  ];
  const pool = EngineLoader.load([
    bolt,
    filler,
    healer,
    card('wolf', 'summonUnit', { summonPower: 3, summonHp: 2, spellHp: 0 }),
    card('wall', 'summonEnchantment', { summonHp: 3, spellHp: 0 }),
    card('hydra', 'extraDeckUnit', { summonPower: 6, summonHp: 6, spellHp: 0 }),
    card('shard', 'summonUnit', { token: true, summonPower: 1, summonHp: 1 }),
  ]);
  eq('summon rule fixture: loads', pool.errors, []);

  const none = { opp: {}, own: {} };
  const game = (hand0, hand1) => {
    const st = Board.newState(pool.cards, { stops: [none, none] });
    for (const p of [0, 1]) for (let i = 0; i < 12; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    for (const p of [0, 1]) for (const id of st.hand[p].slice()) Board.move({ state: st, controller: p }, id, 'gy');
    const ids = [hand0 || [], hand1 || []].map((h, p) => h.map(id => Board.addCard(st, id, p, 'hand')));
    return [st, ids];
  };
  const go = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));
  const settle = st => {
    for (let i = 0; i < 50 && (st.choice || st.stack.length); i++) {
      if (st.choice) go(st, st.choice.player, 'answer', { ids: st.choice.options.slice(0, st.choice.n) });
      else go(st, st.turn.priority, 'pass');
    }
    return st;
  };
  const cast = (st, p, id) => go(st, p, 'cast', { card: id });
  const run = (st, n, p) => Engine.run(n, { state: st, controller: p || 0, choose: (w, o, k) => o.slice(0, k) });
  const v = x => ['$v', [x]];
  const at = (st, id) => (st.objs[id].place.at === 'board' ? 'board' : st.objs[id].place.at);
  const summoned = (st, id) => run(st, ['hasType', v(id), ['string', 'summoned']]);
  const life = (st, p) => run(st, ['life', ['$v', p]]);

  // ---- a cast summon card lands on the board itself
  let [st, ids] = game(['wolf', 'bolt']);
  const wolf = ids[0][0];
  cast(st, 0, wolf);
  settle(st);
  eq(
    'cast: the card itself is on the board (same id), not in the GY',
    [at(st, wolf), st.gy[0].includes(wolf), st.objs[wolf].place.role],
    ['board', false, 'main']
  );
  eq(
    'cast: it is a summon now and has the type "summoned"',
    [Board.isSummon(st.objs[wolf]), summoned(st, wolf)],
    [true, 1]
  );
  eq('cast: it has its printed power and HP', [run(st, ['power', v(wolf)]), run(st, ['hp', v(wolf)])], [3, 2]);
  eq('cast: its owner and controller are the caster', [st.objs[wolf].owner, Board.ctl(st, wolf)], [0, 0]);
  eq('no numbering: the name shown is the printed name', Board.label(st.objs[wolf]), 'wolf');
  eq('history: a cast summon card counts as a summon made', run(st, ['history', me, 'summons', 'game']), 1);
  const boltId = ids[0][1];
  cast(st, 0, boltId);
  settle(st);
  eq('a spell card that summons nothing goes to the GY after it resolves', at(st, boltId), 'gy');
  eq('a spell card is never "summoned"', summoned(st, boltId), 0);

  // ---- leaving the board
  run(st, ['addMap', v(wolf), 'power', ['add', ['previousValue'], num(2)], 'never']);
  run(st, ['addCounter', v(wolf), ['string', 'mark'], num(1)]);
  eq('a map and a counter on the summon work', run(st, ['power', v(wolf)]), 5);
  run(st, ['dealDamage', v(wolf), num(5), 'normal']);
  Damage.check(st);
  eq('it dies: the card goes to its owner’s GY', [at(st, wolf), st.gy[0].includes(wolf)], ['gy', true]);
  eq(
    'in the GY it is a plain card: not "summoned", no damage, no map, no counter',
    [Board.isCard(st.objs[wolf]), summoned(st, wolf), st.objs[wolf].statuses],
    [true, 0, []]
  );
  eq('a summoned unit dying counts as a unit death (history)', run(st, ['history', me, 'unitDeaths', 'game']), 1);

  // ---- any arrival on the board is a summon: a move from the GY (revive), from the hand
  const before = life(st, 0);
  eq('move to the board: from the GY', run(st, ['move', v(wolf), 'board']), 1);
  eq(
    'revived: on the board, summoned again, fresh',
    [at(st, wolf), summoned(st, wolf), run(st, ['power', v(wolf)])],
    ['board', 1, 3]
  );
  eq('history: a revive (a move to the board) counts as a summon made', run(st, ['history', me, 'summons', 'game']), 2);
  const h = Board.addCard(st, 'healer', 0, 'hand');
  run(st, ['move', v(h), 'board']);
  Turn.flow(st);
  settle(st);
  eq('move to the board: from the hand; its enter trigger fires', [at(st, h), life(st, 0)], ['board', before + 1]);
  eq(
    'a spell card can not be moved onto the board',
    run(st, ['move', v(Board.addCard(st, 'bolt', 0, 'gy')), 'board']),
    0
  );

  // ---- only unit, enchantment and extra deck unit cards can ever be summoned, whichever way they would reach the board
  const sp = Board.addCard(st, 'bolt', 0, 'hand'),
    freeZone = Object.keys(st.zones).find(
      k => st.zones[k].owner === 0 && st.zones[k].row === 'front' && !st.zones[k].main
    );
  eq(
    'a spell card can not be placed onto the board (Board.place)',
    [Board.place(st, sp, freeZone, 'main'), at(st, sp)],
    [0, 'hand']
  );
  eq(
    'a spell card can not summon itself (Board.summon with the card itself)',
    [
      Board.summon(Engine.ctx({ state: st, controller: 0 }), 'bolt', 0, 0, freeZone, 'main', false, false, sp),
      at(st, sp),
    ],
    [null, 'hand']
  );
  eq(
    'nothing became a summon: no spell card is "summoned", the zone is still empty',
    [summoned(st, sp), Board.isCard(st.objs[sp]), st.zones[freeZone].main],
    [0, true, null]
  );
  eq(
    'a summonable card: unit, enchantment, extra deck unit yes; spell and token frame no',
    ['wolf', 'wall', 'hydra', 'bolt', 'shard'].map(id => Board.summonable(st, { type: 'card', cardId: id })),
    [true, true, true, false, false]
  );

  // ---- a summoned card can go anywhere a card can
  eq(
    'bounce: the summoned card goes to its owner’s hand',
    [run(st, ['move', v(wolf), 'hand']), at(st, wolf)],
    [1, 'hand']
  );
  eq('back in the hand it is a card again', [Board.isCard(st.objs[wolf]), summoned(st, wolf)], [true, 0]);
  eq(
    'a bounce is not a death (owner 2026-12-13: board -> GY only): deaths and unitDeaths unchanged',
    [run(st, ['history', me, 'deaths', 'game']), run(st, ['history', me, 'unitDeaths', 'game'])],
    [1, 1]
  );
  run(st, ['move', v(h), 'deckBottom']);
  eq('to the deck: the bottom of its owner’s deck', [at(st, h), st.deck[0][st.deck[0].length - 1]], ['deck', h]);
  const hy = Board.addCard(st, 'hydra', 0, 'extra');
  run(st, ['move', v(hy), 'board']);
  eq('an extra deck unit is moved onto the board from the extra deck', at(st, hy), 'board');
  run(st, ['move', v(hy), 'hand']);
  eq('an extra deck unit sent to the hand goes to the extra deck', at(st, hy), 'extra');

  // ---- hidden information (owner 2026-12-13): a card going into a deck gets a new stub id for the seats that can not see it
  const stub = (g, seat, id) => EngineView.idFor(g, seat, id);
  const inHand1 = stub(st, 1, wolf);
  eq('the foe sees the bounced card in the hand as a stub', [inHand1[0], inHand1 !== wolf], ['h', true]);
  eq('the stub stays the same while the card stays hidden', stub(st, 1, wolf), inHand1);
  run(st, ['move', v(wolf), 'deckTop']);
  run(st, ['draw', me, num(1)]);
  const inHand2 = stub(st, 1, wolf);
  eq(
    'drawn again after going into the deck: a new stub id',
    [at(st, wolf), inHand2[0], inHand2 !== inHand1],
    ['hand', 'h', true]
  );
  eq('the new stub still names the card for the engine (real)', EngineView.real(st, 1, inHand2), wolf);
  eq('the owner sees the real id', stub(st, 0, wolf), wolf);

  // ---- control: a stolen summon goes back to its owner when it leaves
  [st, ids] = game([], ['wolf']);
  const theirs = ids[1][0];
  run(st, ['move', v(theirs), 'board'], 1);
  run(st, ['gainControl', v(theirs), me, 'never'], 0);
  eq('stolen: controlled by the thief', Board.ctl(st, theirs), 0);
  run(st, ['move', v(theirs), 'gy'], 0);
  eq(
    'leaving the board: in its owner’s GY, controlled by its owner',
    [st.gy[1].includes(theirs), st.objs[theirs].controller],
    [true, 1]
  );

  // ---- a card enters the board fresh (owner 2026-12-13, after review): maps given on the stack or in a pile end when it enters;
  // countered, the maps it got on the stack end too
  [st, ids] = game(['wolf', 'wolf']);
  const [w1, w2] = ids[0];
  cast(st, 0, w1);
  run(st, ['addMap', v(w1), 'power', ['add', ['previousValue'], num(4)], 'never']);
  settle(st);
  eq(
    'a map given while it was on the stack ends when it lands',
    [at(st, w1), run(st, ['power', v(w1)]), st.objs[w1].statuses],
    ['board', 3, []]
  );
  // (the first wolf is in the front zone it picked; the second one is countered)
  cast(st, 0, w2);
  run(st, ['addMap', v(w2), 'power', ['add', ['previousValue'], num(4)], 'never']);
  run(st, ['damageStack', v(w2), num(1)]);
  Stack.check(st); // (as after a spell that dealt it resolves)
  settle(st);
  eq('countered: the card goes to the GY by rule, not summoned', [at(st, w2), summoned(st, w2)], ['gy', 0]);
  eq(
    'countered: its map ended',
    st.objs[w2].statuses.filter(s => s.kind === 'map'),
    []
  );
  eq('countered: it went to the GY by rule', Board.lastMove(st, w2, e => e.to.at === 'gy').by, 'rule');

  [st, ids] = game(['wolf', 'wolf']);
  const [w3, w4] = ids[0];
  run(st, ['addMap', v(w3), 'power', ['add', ['previousValue'], num(4)], 'never']);
  run(st, ['addCounter', v(w3), ['string', 'mark'], num(1)]);
  run(st, ['move', v(w3), 'board']);
  eq(
    'a map and a counter given in the hand end when the card is moved onto the board',
    [run(st, ['power', v(w3)]), st.objs[w3].statuses],
    [3, []]
  );
  run(st, ['move', v(w4), 'gy']);
  run(st, ['addMap', v(w4), 'power', ['add', ['previousValue'], num(4)], 'never']);
  run(st, ['move', v(w4), 'board']);
  eq('a map given in the GY ends when the card is revived', [run(st, ['power', v(w4)]), st.objs[w4].statuses], [3, []]);

  // ---- Lesser Summons
  let h0;
  [st, ids] = game([]);
  const s = run(st, ['summonLesserUnit', ['string', 'shard']]);
  check('a Lesser Summon is made', !!s && at(st, s) === 'board');
  eq('a Lesser Summon is "summoned" and is not a card', [summoned(st, s), Board.isCard(st.objs[s])], [1, false]);
  eq('history: a Lesser Summon counts as a summon made', run(st, ['history', me, 'summons', 'game']), 1);
  eq('a Lesser Summon sent to the hand vanishes', [run(st, ['move', v(s), 'hand']), st.objs[s].place.at], [1, 'none']);
  const s2 = run(st, ['summonLesserUnit', ['string', 'shard']]);
  run(st, ['move', v(s2), 'exile']);
  run(st, ['move', v((h0 = Board.addCard(st, 'wolf', 0, 'hand'))), 'board']);
  run(st, ['move', v(h0), 'deckTop']);
  run(st, ['move', v(h0), 'board']);
  run(st, ['move', v(h0), 'exile']);
  eq(
    'not deaths: Lesser Summons vanishing (hand, exile), a summon to the deck or to exile',
    [run(st, ['history', me, 'deaths', 'game']), run(st, ['history', me, 'unitDeaths', 'game'])],
    [0, 0]
  );

  // ---- an enchantment card lands in the back row
  [st, ids] = game(['wall']);
  cast(st, 0, ids[0][0]);
  settle(st);
  const wl = ids[0][0];
  eq(
    'an enchantment card lands in the back row, summoned',
    [at(st, wl), st.zones[st.objs[wl].place.zone].row, summoned(st, wl)],
    ['board', 'back', 1]
  );
});
