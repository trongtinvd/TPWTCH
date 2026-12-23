// engine-small-decks.js - three small things of 2026-12-22: the deck editor's warning for a small deck, the fuzz never makes an
// action point gain that reads action points, the names to declare in the order of their characters.
Tests.add('engine-small-decks', () => {
  const { eq, check } = Tests.ctx;
  const ids = EngineDecks.defs()
    .filter(d => !d.extra)
    .map(d => d.id);
  eq(
    'small deck: a warning, not a refusal',
    [EngineDecks.problem(ids.slice(0, 19), []), EngineDecks.warning(ids.slice(0, 19))],
    [null, 'Only 19 cards: drawing from an empty deck loses the game']
  );
  eq(
    'small deck: one card',
    EngineDecks.warning(ids.slice(0, 1)),
    'Only 1 card: drawing from an empty deck loses the game'
  );
  eq('small deck: an empty one too', EngineDecks.warning([]), 'No cards: drawing from an empty deck loses the game');
  eq('small deck: 20 cards: none', EngineDecks.warning(ids.slice(0, 20)), null);

  // ---- the fuzz (owner 2026-12-22): seed 22096 made a card that doubled its action points, 2 million of them
  const inside = (n, name) => Array.isArray(n) && (n[0] === name || n.some(x => inside(x, name)));
  const gains = n => (Array.isArray(n) ? (n[0] === 'gainAP' ? [n] : []).concat(...n.map(gains)) : []);
  let seen = 0,
    bad = 0;
  for (let s = 1; s <= 3000; s++) {
    const r = Fuzz.rng(s),
      n = Fuzz.gen(r, 'action', 0, { tokens: { unit: [], ench: [] }, spellIds: [], checkIds: [] });
    for (const g of gains(n)) {
      seen++;
      if (inside(g, 'actionPoints')) bad++;
    }
  }
  check('fuzz: action point gains are made (' + seen + ')', seen > 20);
  eq('fuzz: none reads the action points', bad, 0);

  // ---- and it makes every node a random card can use (owner 2026-12-23: cards with a map were all refused, so none was ever tested)
  const kept = {};
  for (let s = 1; s <= 400; s++)
    for (const m of JSON.stringify(Fuzz.pool(Fuzz.rng(s), 10).source).matchAll(/\["(\w+)"/g))
      kept[m[1]] = (kept[m[1]] || 0) + 1;
  // not made: only on an avatar (endTurn, onTurnStart), written out by the loader (arg), does nothing (note)
  const NOT = ['endTurn', 'onTurnStart', 'arg', 'note'];
  eq(
    'fuzz: every node is on some random card',
    NodeCatalog.NODES.filter(n => Dict.BASE.table[n.id] && !NOT.includes(n.id) && !kept[n.id]).map(n => n.id),
    []
  );
  check('fuzz: maps are common', kept.addMap > 400 && kept.passiveMap > 400, [kept.addMap, kept.passiveMap]);
  eq(
    'text: a remembered value is no "parameter"',
    EngineText.spell(
      Object.assign(NodeCatalog.newSpell('default', 'spell'), {
        effect: [
          ['remember', 'x', ['actionPoints', ['player', 'me']]],
          ['draw', ['player', 'me'], ['param', 'x']],
        ],
      })
    ).body.includes('parameter'),
    false
  );

  // ---- the types to declare: by their characters (lower case), the same in every language
  const card = (id, types) =>
    Object.assign(NodeCatalog.setFrame(NodeCatalog.emptyCard(), 'summonUnit'), { id, name: id, types, summonHp: 1 });
  const pool = EngineLoader.load([card('a', ['Émile', 'Zed']), card('b', ['a-b', 'ab', 'Aa', 'a b'])]);
  // ---- a trigger's event after a question (2026-12-23): the state was put back as a copy, so the event it remembers is no longer the
  // same object as the one in the history. It must not be read as a newer move
  {
    const P = EngineLoader.load([card('a', []), card('b', [])]).cards,
      s2 = Board.newState(P, { seed: 1 }),
      ctx = Engine.ctx({ state: s2, controller: 0 }),
      id = Board.addCard(s2, 'a', 0, 'hand');
    Board.move(ctx, id, 'gy', 'effect', 'discard');
    const first = s2.events[s2.events.length - 1];
    Board.move(ctx, id, 'hand', 'cost', 'draw');
    const read = event =>
      ['howMoved', 'wasDrawn'].map(f => Engine.run([f, ['$v', [id]]], { state: s2, controller: 0, event }));
    eq('the event itself', read(first), ['cost', 1]);
    eq('a copy of it', read(JSON.parse(JSON.stringify(first))), ['cost', 1]);
    eq('a move not in the history yet is the newest', read(Object.assign({}, first, { seq: 999 })), ['effect', 0]);
  }

  const st = Board.newState(pool.cards, { seed: 1 });
  let got = null;
  Engine.run(['declareName', ['player', 'me'], 'type'], {
    state: st,
    controller: 0,
    choose: (p, opts) => ((got = opts), [opts[0]]),
  });
  eq(
    'declareName type: in the order of the characters',
    got.map(x => x.slice(5)),
    ['a b', 'a-b', 'Aa', 'ab', 'Zed', 'Émile']
  );
  // small letters are A to Z only: É and é are two letters in every engine
  const typed = Board.addCard(st, 'a', 0, 'hand');
  eq(
    'hasType: A to Z in any case, other letters as written',
    ['zED', 'Émile', 'émile', 'ÉMILE'].map(t =>
      Engine.run(['hasType', ['$v', [typed]], t], { state: st, controller: 0 })
    ),
    [1, 1, 0, 1]
  );
});
