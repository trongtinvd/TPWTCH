// card-files.js - the card files (cards/<id>.json, cards/index.json) and the pool made from them (js/content/engine-cards.js)
Tests.add('card-files', () => {
  const { eq, check } = Tests.ctx;
  const C = NodeCatalog,
    E = EngineCards;
  if (typeof CARD_FILES === 'undefined') return; // in the browser: the files are read by the page itself
  eq('files: every card loads', [E.errors, EngineDecks.pool().errors], [[], []]);
  eq(
    'files: index.json lists exactly the files of the folder',
    CARD_FILES.map(f => f.file + '.json')
      .concat('index.json')
      .sort(),
    CARD_DIR.slice().sort()
  );
  eq(
    'files: the file name is the card id',
    CARD_FILES.filter(f => JSON.parse(f.text).id !== f.file).map(f => f.file),
    []
  );
  // ids: a number used once, then a readable name
  eq(
    'files: ids are number_name',
    E.ids().filter(id => !/^[1-9]\d*_[a-z][a-z0-9_]*$/.test(id)),
    []
  );
  const nums = E.ids().map(id => parseInt(id, 10));
  eq('files: no number is used twice', new Set(nums).size, nums.length);
  eq(
    'files: in the order of their numbers',
    nums,
    nums.slice().sort((a, b) => a - b)
  );
  // what the builder writes is what is there: loading and saving a card unchanged leaves its file unchanged
  eq(
    'files: written as the builder writes them',
    CARD_FILES.filter(f => C.cardJson(JSON.parse(f.text)) !== f.text.replace(/\r\n/g, '\n')).map(f => f.file),
    []
  );
  const tricky = Object.assign(C.emptyCard(), { id: 'x', name: 'a [ b ] { c }, "d"  e' });
  eq('cardJson: texts survive', JSON.parse(C.cardJson(tricky)).name, tricky.name);

  // ---- the pool
  const before = E.all();
  let calls = 0;
  E.onChange(() => calls++);
  const bolt = E.get('7_bolt');
  bolt.spellHp = 9;
  check('pool: copies, the pool itself does not change', E.get('7_bolt').spellHp !== 9);
  E.put(bolt);
  eq(
    'pool: a saved card replaces the old one, in place',
    [E.get('7_bolt').spellHp, E.ids(), calls],
    [9, before.map(c => c.id), 1]
  );
  eq('pool: the decks use it at once', EngineDecks.byId('7_bolt').spellHp, 9);
  E.put(Object.assign(E.get('7_bolt'), { packs: ['Core Set', 'Alpha'], types: ['Mage'] }));
  E.put(Object.assign(E.get('2_heal'), { packs: ['Core Set'] }));
  E.put(Object.assign(E.get('3_zap'), { packs: [] })); // a card with no pack (every built-in card has one since 2026-12-13)
  eq(
    'pool: a deck entry carries the packs and types (deck editor sort / filter, owner 2026-12-12)',
    [EngineDecks.byId('7_bolt').packs, EngineDecks.byId('7_bolt').types, EngineDecks.byId('3_zap').packs],
    [['Core Set', 'Alpha'], ['Mage'], []]
  );
  eq('pool: the packs in use, each once, sorted', EngineDecks.packs(), [
    'Alpha',
    'beta',
    'Core Set',
    'MTG: Reality Fracture',
    'YGO: Raise Moon Rift Zenet',
    'YGO: Tearlaments Ishizu',
  ]);
  const next = Math.max(...E.ids().map(id => parseInt(id, 10))) + 1; // the number after the highest
  eq('pool: the id of a new card', [E.newId('Fire Ball!'), E.newId('')], [next + '_fire_ball', next + '_card']);
  E.put(Object.assign(E.get('2_heal'), { id: next + '_fire_ball', name: 'Fire Ball' }));
  check('pool: a new card is in the default deck', builtinDecks()[0].cards.includes(next + '_fire_ball'));
  eq('pool: ... and the next number follows', E.newId('x'), next + 1 + '_x');
  eq('index.json: by number, each once', JSON.parse(E.indexJson(['10_b', '2_a', '10_b'])).cards, ['2_a', '10_b']);
  // a broken file costs that card only
  const good = before.slice(0, 2);
  E.set([
    { file: good[0].id, card: good[0] },
    { file: '3_zap', error: 'bad JSON' },
    { file: 'other', card: good[1] },
  ]);
  eq(
    'pool: a broken or misnamed file is named, the others stay',
    [E.ids(), E.errors.length, /3_zap/.test(E.errors[0])],
    [[good[0].id], 2, true]
  );
  // a card with an error in its nodes stays out of the games
  E.set(
    before.concat([
      Object.assign(E.get(good[0].id), { id: '99_broken', defaultSpell: { kind: 'default', effect: [['nope']] } }),
    ])
  );
  eq(
    'pool: a card that does not load stays out of the decks',
    [!!EngineDecks.byId('99_broken'), EngineDecks.pool().errors.length > 0, EngineDecks.defs().length],
    [false, true, before.filter(c => !c.token && !c.capsule && c.frame !== 'character').length] // capsule-only cards are never in decks (owner 2026-12-12)
  );
  E.set(before);

  // ---- decks saved with the ids from before 2026-12-11
  const name = 'old ids',
    k = 'tpw_deck_' + encodeURIComponent(name);
  Store.set(k, encodeURIComponent('hummingbird,zap,librarian_x|librarian'));
  const d = DeckStore.find(name);
  eq('decks: old ids are converted', [d.cards, d.extra], [['1_red_hummingbird', '3_zap'], ['17_l4_the_librarian']]);
  Store.del(k);
  eq(
    'ids: before / current',
    [E.current('kingeye'), E.before('28_king_eye'), E.current('toString')],
    ['28_king_eye', 'kingeye', 'toString']
  );
});
