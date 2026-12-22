// engine-cards.js - engine, stage 3 (Cards): card objects, piles (hand, deck, extra, GY, exile, stack) and card moves through the
// one writer Board.moveTo (Docs/RULES.md "Board model"); draw, mill, cards, player. Summons: tests/suites/engine-board.js.
Tests.add('engine-cards', () => {
  const { eq, check } = Tests.ctx;
  const card = (id, frame, more) => {
    const c = NodeCatalog.setFrame(NodeCatalog.emptyCard(), frame);
    c.id = id;
    c.name = id;
    return Object.assign(c, more);
  };
  const bolt = card('bolt', 'spell');
  bolt.defaultSpell.effect = [['draw', ['player', 'me'], ['value', 1]]];
  const pool = EngineLoader.load([
    bolt,
    card('wolf', 'summonUnit', { summonPower: 3, summonHp: 2 }),
    card('wall', 'summonEnchantment', { summonHp: 5 }),
    card('vine', 'summonUnit', { token: true, summonPower: 1, summonHp: 1 }),
    card('seed', 'summonEnchantment', { token: true, summonHp: 1 }),
    card('hydra', 'extraDeckUnit', { summonPower: 6, summonHp: 6 }),
  ]);
  eq('cards fixture: loads', pool.errors, []);
  const fresh = () => Board.newState(pool.cards);
  const run = (st, tree, p, extra) =>
    Engine.run(
      tree,
      Object.assign({ state: st, controller: p == null ? 0 : p, choose: (w, o, n) => o.slice(0, n) }, extra)
    );
  const v = x => ['$v', x];
  const me = ['player', 'me'],
    foe = ['player', 'foe'];
  const moves = st =>
    st.events
      .filter(e => e.type === 'move')
      .map(e => [e.what, Board.placeName(e.from), Board.placeName(e.to), e.by, e.as || '']);
  // a deck of n cards for player p (top first), from the fixture's deckable non-extra cards
  const deck = (st, p, ids) => ids.map(id => Board.addCard(st, id, p, 'deck'));

  // ---- piles and card objects
  let st = fresh();
  eq(
    'piles: hand, deck, extra, gy, exile per player, one shared stack',
    [st.hand, st.deck, st.extra, st.gy, st.exile, st.stack],
    [[[], []], [[], []], [[], []], [[], []], [[], []], []]
  );
  const c1 = Board.addCard(st, 'bolt', 0, 'deck');
  eq('card: an object with an id, owner, controller, printed values and a place', st.objs[c1], {
    id: 'c1',
    type: 'card',
    owner: 0,
    controller: 0,
    cardId: 'bolt',
    printed: { name: 'bolt', types: [], art: '', frame: 'spell' },
    statuses: [],
    place: { at: 'deck' },
  });
  eq('card: setup adds it to the pile without a move event', [st.deck[0], st.events], [[c1], []]);
  check('card: setup moves the state version on', st.ver > 0);
  eq(
    'card: a summon frame card is a card too (it is cast, not placed)',
    st.objs[Board.addCard(st, 'wolf', 0, 'deck')].type,
    'card'
  );
  eq(
    'setup: a token frame is not deckable',
    [Board.addCard(st, 'vine', 0, 'deck'), Board.addCard(st, 'seed', 0, 'hand')],
    [null, null]
  );
  eq(
    'setup: an extra deck unit only in the extra deck',
    [Board.addCard(st, 'hydra', 0, 'deck'), !!Board.addCard(st, 'hydra', 1, 'extra')],
    [null, true]
  );
  eq('setup: nothing else in the extra deck', Board.addCard(st, 'bolt', 0, 'extra'), null);
  eq(
    'setup: an unknown card or pile is refused',
    [Board.addCard(st, 'nope', 0, 'deck'), Board.addCard(st, 'bolt', 0, 'board')],
    [null, null]
  );
  check(
    'ids: cards c1.., summons s1.. never clash',
    Object.keys(st.objs).every(k => k[0] === 'c')
  );

  // ---- draw
  st = fresh();
  const d = deck(st, 0, ['bolt', 'wolf', 'wall']);
  deck(st, 1, ['bolt']);
  eq('draw: 1 when it drew', run(st, ['draw', me, ['value', 2]]), 1);
  eq('draw: the top cards, in order, into the hand', [st.hand[0], st.deck[0]], [[d[0], d[1]], [d[2]]]);
  eq('draw: one move per card, deck top -> hand, by effect, as draw', moves(st), [
    [d[0], 'deck', 'hand', 'effect', 'draw'],
    [d[1], 'deck', 'hand', 'effect', 'draw'],
  ]);
  eq('draw: the card’s place', st.objs[d[0]].place, { at: 'hand' });
  st.events.length = 0;
  eq(
    'draw: a short deck gives what it has',
    [run(st, ['draw', me, ['value', 5]]), st.hand[0].length, st.deck[0]],
    [1, 3, []]
  );
  const ver = st.ver;
  eq(
    'draw: an empty deck draws nothing (0), no move, only the log note (owner 2026-12-16); the state changed: this loses the game (engine-empty-deck.js)',
    [run(st, ['draw', me, ['value', 1]]), st.events.length, st.events[st.events.length - 1].type, st.ver],
    [0, 3, 'deckTop', ver + 1]
  );
  eq('draw: the foe draws from its own deck', [run(st, ['draw', foe, ['value', 1]]), st.hand[1].length], [1, 1]);
  eq(
    'draw: 0 or a negative number draws nothing',
    [run(st, ['draw', me, ['value', 0]]), run(st, ['draw', me, ['value', -2]])],
    [0, 0]
  );
  st = fresh();
  deck(st, 0, ['bolt']);
  deck(st, 1, ['bolt']);
  eq(
    'draw: a set of players, each draws (player order)',
    [run(st, ['draw', v([1, 0, 1]), ['value', 1]]), st.hand[0].length, st.hand[1].length, moves(st).map(m => m[0])],
    [1, 1, 1, ['c2', 'c1']]
  );
  eq('draw: of no player = 0', run(st, ['draw', v([]), ['value', 1]]), 0);

  // ---- mill
  st = fresh();
  const m = deck(st, 0, ['bolt', 'wolf', 'wall']);
  eq(
    'mill: the top n go to the GY, in order (oldest first)',
    [run(st, ['mill', me, ['value', 2]]), st.gy[0], st.deck[0]],
    [1, [m[0], m[1]], [m[2]]]
  );
  eq('mill: recorded as mill', moves(st)[0], [m[0], 'deck', 'gy', 'effect', 'mill']);
  eq(
    'mill: fewer cards than n mills what exists',
    [run(st, ['mill', me, ['value', 10]]), st.gy[0].length, st.deck[0].length],
    [1, 3, 0]
  );

  // ---- move (cards)
  st = fresh();
  const [k1, k2, k3] = deck(st, 0, ['bolt', 'wolf', 'wall']);
  run(st, ['draw', me, ['value', 1]]);
  st.events.length = 0;
  eq(
    'move: hand -> GY',
    [run(st, ['move', v([k1]), 'gy']), st.hand[0], st.gy[0], st.objs[k1].place],
    [1, [], [k1], { at: 'gy' }]
  );
  eq('move: GY -> deck top', [run(st, ['move', v([k1]), 'deckTop']), st.deck[0]], [1, [k1, k2, k3]]);
  eq(
    'move: a deck card to the other end of its deck',
    [run(st, ['move', v([k1]), 'deckBottom']), st.deck[0]],
    [1, [k2, k3, k1]]
  );
  run(st, ['move', v([k1]), 'exile']);
  eq('move: exile -> deck bottom', [run(st, ['move', v([k1]), 'deckBottom']), st.deck[0]], [1, [k2, k3, k1]]);
  eq('move: the event keeps the deck end', moves(st).slice(-1)[0], [k1, 'exile', 'deck bottom', 'effect', '']);
  eq('move: deck -> hand (tutor) is a move, not a draw', (run(st, ['move', v([k3]), 'hand']), moves(st).slice(-1)[0]), [
    k3,
    'deck',
    'hand',
    'effect',
    '',
  ]);
  eq('move: the same card to the same pile = 0', run(st, ['move', v([k3]), 'hand']), 0);
  eq(
    'move: to the extra deck or the stack is not a card text move',
    [run(st, ['move', v([k3]), 'extra']), run(st, ['move', v([k3]), 'stack'])],
    [0, 0]
  );
  st = fresh();
  const theirs = Board.addCard(st, 'bolt', 1, 'hand');
  run(st, ['move', v([theirs]), 'gy'], 0);
  eq('move: a card goes to its owner’s pile, whoever moves it', [st.gy[0], st.gy[1]], [[], [theirs]]);
  st = fresh();
  const kept = Board.addCard(st, 'bolt', 0, 'hand'),
    lost = Board.addCard(st, 'wolf', 0, 'hand');
  Board.addStatus(st, kept, { kind: 'revealed', keep: true });
  Board.addStatus(st, lost, { kind: 'revealed' });
  run(st, ['move', v([kept, lost]), 'deckTop']);
  eq(
    'move: a card’s statuses end when it changes place, unless keep',
    [st.objs[kept].statuses, st.objs[lost].statuses].map(l => l.map(x => ({ kind: x.kind, keep: x.keep }))),
    [[{ kind: 'revealed', keep: true }], []]
  );
  eq('move: several cards in set order, each onto the deck top', st.deck[0], [lost, kept]);

  // ---- the stack (engine only: casting comes later)
  st = fresh();
  const s1 = Board.addCard(st, 'bolt', 1, 'hand'),
    s2 = Board.addCard(st, 'wall', 0, 'hand');
  eq(
    'stack: Board.move puts a card on the stack, controlled by the caster',
    [Board.move({ state: st, controller: 1 }, s1, 'stack', 'effect', 'cast'), st.stack, st.objs[s1].controller],
    [1, [s1], 1]
  );
  Board.move({ state: st, controller: 0 }, s2, 'stack', 'effect', 'cast');
  eq('stack: newest on top (top first), shared by both players', st.stack, [s2, s1]);
  eq('stack: recorded as cast', moves(st)[0], [s1, 'hand', 'stack', 'effect', 'cast']);
  run(st, ['move', v([s1]), 'gy'], 0);
  eq(
    'stack: resolved to the owner’s GY, controller back to the owner',
    [st.stack, st.gy[1], st.objs[s1].controller],
    [[s2], [s1], 1]
  );

  // ---- extra deck cards (whereCardGoes rule)
  st = fresh();
  const h = Board.addCard(st, 'hydra', 0, 'extra');
  Board.move({ state: st, controller: 0 }, h, 'stack', 'effect', 'cast');
  run(st, ['move', v([h]), 'gy']);
  eq(
    'extra: an extra deck unit sent to hand goes back to the extra deck instead',
    [run(st, ['move', v([h]), 'hand']), st.extra[0], st.hand[0]],
    [1, [h], []]
  );
  run(st, ['move', v([h]), 'exile']);
  eq('extra: and to the deck too', [run(st, ['move', v([h]), 'deckTop']), st.extra[0], st.deck[0]], [1, [h], []]);
  eq('extra: already in the extra deck = 0', run(st, ['move', v([h]), 'hand']), 0);
  const noExtra = Dict.extend(Dict.BASE, {
    name: 'whereCardGoes',
    fn: (c, args) => (c.ev(args[1]) === 'hand' ? 0 : c.ev(args[1])),
  });
  eq(
    'extra: whereCardGoes is a dictionary rule (a map can forbid a move)',
    run(st, ['move', v([h]), 'gy'], 0, { dict: noExtra }) && run(st, ['move', v([h]), 'hand'], 0, { dict: noExtra }),
    0
  );

  // ---- sets and values with cards
  st = fresh();
  const [a1, a2, a3] = deck(st, 0, ['bolt', 'wolf', 'wall']);
  deck(st, 1, ['bolt']);
  run(st, ['draw', me, ['value', 1]]);
  run(st, ['mill', me, ['value', 1]]);
  const sm = Engine.runSpell(pool.cards.wolf.defaultSpell, {
    state: st,
    controller: 0,
    card: { cardId: 'wolf', owner: 0 },
  }).results[0];
  run(st, ['move', v([sm]), 'gy']);
  // the summon rule (owner 2026-12-13): the summon made without a card object (no self) is a new card; in the GY a card again
  eq(
    'cards: my hand / deck / gy (a summon that died is a card in the GY)',
    [run(st, ['cards', me, 'hand']), run(st, ['cards', me, 'deck']), run(st, ['cards', me, 'gy'])],
    [[a1], [a3], [a2, sm]]
  );
  eq('summons: none in the GY', [st.gy[0], run(st, ['summons', 'me', 'all']).includes(sm)], [[a2, sm], false]);
  eq('cards: the foe’s deck', run(st, ['cards', foe, 'deck']), ['c4']);
  eq('cards: an unknown pile = empty', run(st, ['cards', me, 'board']), []);
  eq(
    'isIn: a card in hand / deck / gy',
    [run(st, ['isIn', v([a1]), 'hand']), run(st, ['isIn', v([a3]), 'deck']), run(st, ['isIn', v([a1, a2]), 'hand'])],
    [1, 1, 0]
  );
  eq(
    'isSummon / isUnit / isLesser of a card = 0',
    [run(st, ['isSummon', v([a1])]), run(st, ['isUnit', v([a2])]), run(st, ['isLesser', v([a1])])],
    [0, 0, 0]
  );
  eq('owner / controller of a card', [run(st, ['owner', v(['c4'])]), run(st, ['controller', v([a1])])], [1, 0]);
  eq(
    'row / column / adjacent of a card: off the board',
    [run(st, ['row', v([a1])]), run(st, ['column', v([a1])]), run(st, ['adjacent', v([a1])])],
    [0, 0, []]
  );
  eq('player: me / foe seen from the controller', [run(st, me, 1), run(st, foe, 1)], [1, 0]);
  eq('player: active / nonActive need a turn (none yet)', run(st, ['player', 'active']), null);
  eq(
    'player: active / nonActive with a turn',
    ((st.turn = { player: 1 }), [run(st, ['player', 'active']), run(st, ['player', 'nonActive'])]),
    [1, 0]
  );

  // ---- token flag (owner ruling 2026-12-05: Lesser Summons come only from the token flag)
  st = fresh();
  eq(
    'token: summonUnit refuses a token card',
    run(st, ['summonUnit', null, 'main'], 0, { card: { cardId: 'vine', owner: 0 } }),
    0
  );
  eq(
    'token: summonEnchantment refuses a token card',
    run(st, ['summonEnchantment', null, 'main'], 0, { card: { cardId: 'seed', owner: 0 } }),
    0
  );
  eq(
    'token: summonLesserUnit refuses a lesser enchantment, and the other way round',
    [run(st, ['summonLesserUnit', 'seed', null]), run(st, ['summonLesserEnchantment', 'vine', null])],
    [0, 0]
  );
  eq(
    'token: summonLesserEnchantment makes a lesser enchantment (back row)',
    st.objs[run(st, ['summonLesserEnchantment', 'seed', null])].place.zone,
    'z0b0'
  );
});
