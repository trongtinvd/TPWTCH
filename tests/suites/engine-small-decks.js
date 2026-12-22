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

  // ---- the types to declare: by their characters (lower case), the same in every language
  const card = (id, types) =>
    Object.assign(NodeCatalog.setFrame(NodeCatalog.emptyCard(), 'summonUnit'), { id, name: id, types, summonHp: 1 });
  const pool = EngineLoader.load([card('a', ['Émile', 'Zed']), card('b', ['a-b', 'ab', 'Aa', 'a b'])]);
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
});
