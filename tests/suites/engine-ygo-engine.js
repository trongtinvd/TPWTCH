// engine-ygo-engine.js - the engine work for the "YGO: Tearlaments Ishizu" pack (owner 2026-12-14): moves made while paying a
// cost are logged as costs; movedBy / arrivedFrom read history; once per turn on triggers (and activates) read from history;
// an activate / trigger moved off the stack vanishes; spellContains; shuffled; materialFits / namedSlot / include; damageOn.
Tests.add('engine-ygo-engine', () => {
  const { eq } = Tests.ctx;
  const num = x => ['value', x],
    me = ['player', 'me'],
    str = s => ['string', s];
  const C = NodeCatalog;
  const card = (id, frame, more) => Object.assign(C.setFrame(C.emptyCard(), frame), { id, name: id, spellHp: 1 }, more);
  const spell = (kind, more) => Object.assign(C.newSpell(kind, 'spell'), more);
  const filler = card('filler', 'spell');
  filler.defaultSpell.effect = [['draw', me, num(1)]];
  const pup = card('pup', 'summonUnit', { name: 'Pup', summonPower: 1, summonHp: 1 });
  const brute = card('brute', 'summonUnit', { name: 'Brute', summonPower: 6, summonHp: 20 });
  // payer: cost discard a card; effect mill 1
  const payer = card('payer', 'spell', { name: 'Payer' });
  Object.assign(payer.defaultSpell, { cost: [['discard', me, num(1)]], effect: [['mill', me, num(1)]] });
  // echo: a unit whose GY trigger is once per turn (gain 1 life when it is put into the GY)
  const pool = EngineLoader.load([filler, pup, brute, payer]);
  eq('ygo engine: fixture cards load', pool.errors, []);

  const none = { opp: {}, own: {} };
  const game = () => {
    const st = Board.newState(pool.cards, { stops: [none, none] });
    for (const p of [0, 1]) for (let i = 0; i < 12; i++) Board.addCard(st, 'filler', p, 'deck');
    Turn.begin(st);
    return st;
  };
  const go = (st, p, t, more) => Turn.act(st, p, Object.assign({ t }, more));
  const settle = st => {
    Turn.flow(st);
    for (let i = 0; i < 80 && (st.choice || st.stack.length); i++) {
      if (st.choice) go(st, st.choice.player, 'answer', { ids: st.choice.options.slice(0, st.choice.n) });
      else go(st, st.turn.priority, 'pass');
    }
    return st;
  };
  const first = (w, o, n) => o.slice(0, n);
  const run = (st, n, p, extra) =>
    Engine.run(n, Object.assign({ state: st, controller: p || 0, choose: first }, extra));
  const v = x => ['$v', x];
  const add = (st, id, p, where) => Board.addCard(st, id, p, where);
  const put = (st, id, p, zone) => {
    const s = Board.summon(Engine.ctx({ state: st, controller: p }), id, p, p, zone, 'main');
    Turn.flow(st);
    return s;
  };
  const movedBy = (st, id) => run(st, ['movedBy', v([id])]);
  const arrivedFrom = (st, id) => run(st, ['arrivedFrom', v([id])]);
  const life = (st, p) => run(st, ['life', v(p)]);

  // ======== E1 + E2: costs are logged as costs; movedBy reads the cause of the latest move ========
  let st = game();
  const pay = add(st, 'payer', 0, 'hand');
  const toss = add(st, 'pup', 0, 'hand');
  const hand0 = st.hand[0].slice();
  go(st, 0, 'cast', { card: pay });
  if (st.choice) go(st, 0, 'answer', { ids: [toss] }); // the discard asks which card
  settle(st);
  const milled = st.events.filter(e => e.type === 'move' && e.as === 'mill').map(e => e.what);
  eq('cost: the discarded card went to the GY', st.objs[toss].place.at, 'gy');
  eq(
    'cost: a move made while paying a cost is logged as a cost, one made by the effect as an effect',
    [
      st.events.find(e => e.type === 'move' && e.what === toss && e.to.at === 'gy').by,
      milled.length,
      movedBy(st, milled[0]),
    ],
    ['cost', 1, 'effect']
  );
  eq('movedBy: the cost move reads "cost"', movedBy(st, toss), 'cost');
  eq('movedBy: a card that never moved reads ""', movedBy(st, st.deck[1][0]), '');
  eq('movedBy: the spell itself went to the GY by rule after resolving', movedBy(st, pay), 'rule');
  eq('cost: the hand had the card first (fixture)', hand0.includes(toss), true);

  // deaths: one step back to the damage that killed it
  st = game();
  const a = put(st, 'pup', 1, 'z1f0'),
    b = put(st, 'pup', 1, 'z1f1'),
    c = put(st, 'pup', 1, 'z1f2');
  run(st, ['dealDamage', v([a]), num(3), 'normal']);
  run(st, ['dealDamage', v([b]), num(3), 'combat']);
  Damage.check(st);
  eq('movedBy: a summon killed by a spell’s damage reads "effect"', movedBy(st, a), 'effect');
  eq('movedBy: a summon killed by combat damage reads "combat"', movedBy(st, b), 'combat');
  run(st, ['move', v([c]), 'gy']);
  eq('movedBy: a summon moved to the GY by a spell reads "effect"', movedBy(st, c), 'effect');
  // the latest damage since it last entered the board: older damage from before does not count
  run(st, ['move', v([a]), 'board']);
  run(st, ['dealDamage', v([a]), num(3), 'combat']);
  Damage.check(st);
  eq('movedBy: only damage since it last entered the board counts', movedBy(st, a), 'combat');
  // a support dying with its main: by rule
  st = game();
  const top = put(st, 'brute', 0, 'z0f0');
  const under = Board.summon(Engine.ctx({ state: st, controller: 0 }), 'pup', 0, 0, 'z0f0', 'support');
  run(st, ['move', v([top]), 'gy']);
  eq(
    'movedBy: a support that died with its main reads "rule"',
    [st.objs[under].place.at, movedBy(st, under)],
    ['gy', 'rule']
  );
  eq(
    'movedBy: several objects = the first one; none = ""',
    [run(st, ['movedBy', v([top, under])]), run(st, ['movedBy', v([])])],
    ['effect', '']
  );

  // ======== E3: arrivedFrom ========
  st = game();
  const cub = add(st, 'pup', 0, 'hand');
  go(st, 0, 'cast', { card: cub });
  settle(st);
  if (st.choice) settle(st);
  eq(
    'arrivedFrom: a unit cast from the hand entered from the stack',
    [st.objs[cub].place.at, arrivedFrom(st, cub)],
    ['board', 'stack']
  );
  run(st, ['move', v([cub]), 'gy']);
  eq('arrivedFrom: still the stack after it left the board (its latest arrival)', arrivedFrom(st, cub), 'stack');
  run(st, ['move', v([cub]), 'board']);
  eq('arrivedFrom: moved GY -> board reads "gy"', arrivedFrom(st, cub), 'gy');
  eq('arrivedFrom: a card never on the board reads ""', arrivedFrom(st, st.deck[0][0]), '');
});
