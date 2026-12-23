// type-vocab.js - the type vocabularies (config/types/*.json, js/dev/type-vocab.js): the type tree the loader builds hasType from
// (js/engine/loader.js, tested in engine-more-nodes), the names the Card Builder suggests for a card's types, and the matcher it
// uses for packs too (owner 2026-12-12)
Tests.add('typevocab', () => {
  const { check, eq } = Tests.ctx;
  const V = TypeVocab,
    threw = (j, file) => {
      try {
        V.parse(j, file);
      } catch (e) {
        return e.message;
      }
      return '';
    };
  // ---- the shipped files
  const index = JSON.parse(readRepoFile('godot/config/types/index.json'));
  check('vocab: the index lists the species file', index.files.includes('species.json'));
  const files = index.files.map(f => ({ file: f, data: JSON.parse(readRepoFile('godot/config/types/' + f)) })),
    all = files.map(f => V.parse(f.data, f.file));
  eq('vocab: every listed file reads', all.length, index.files.length);
  const sp = all[index.files.indexOf('species.json')];
  eq('vocab: the species file: its label and size', [sp.label, sp.entries.length], ['species', 429]);
  // friendly names first (owner 2026-12-12): the scientific name is an alias
  const dog = sp.entries.find(e => e.name === 'Dog');
  eq(
    'vocab: an entry keeps its aliases and its parent',
    [dog.aliases.includes('Canis lupus familiaris'), dog.parent],
    [true, 'Canis']
  );
  eq('vocab: the root has no parent', [sp.entries[0].name, sp.entries[0].parent], ['LUCA', null]);
  const up = name => {
    const out = [];
    for (let e = sp.entries.find(x => x.name === name); e; e = sp.entries.find(x => x.name === e.parent))
      out.push(e.name);
    return out;
  };
  // the tree fixes of 2026-12-12 (Docs/CARD_DATA.md "Type vocabularies")
  check('vocab: a dog is a mammal', up('Dog').includes('Mammal'));
  check('vocab: a dog is not a wolf, nor a fish', !up('Dog').includes('Gray Wolf') && !up('Dog').includes('Bony Fish'));
  check('vocab: a great white is a Shark', up('Great White Shark').includes('Shark'));
  check('vocab: a whale is not an ungulate', !up('Blue Whale').includes('Even-toed Ungulate'));
  check(
    'vocab: a pine is a conifer, a ginkgo is not',
    up('Scots Pine').includes('Conifer') && !up('Ginkgo').includes('Conifer')
  );
  const words = sp.entries.flatMap(e => [e.name].concat(e.aliases).map(w => w.toLowerCase()));
  eq('vocab: every name and alias once in the file', words.length, new Set(words).size);
  // ---- reading a file: mistakes are refused with a reason
  const one = nodes => ({ format: 'jobs', version: 1, nodes });
  eq(
    'vocab: a small file',
    V.parse(
      one([
        ['Knight', ['knights'], -1],
        ['Paladin', [], 0],
      ]),
      'jobs.json'
    ).entries[1].parent,
    'Knight'
  );
  eq(
    'vocab: a parent must come first',
    threw(
      one([
        ['A', [], 1],
        ['B', [], -1],
      ]),
      'x.json'
    ),
    'x.json: node 0 (A): bad parent 1'
  );
  eq(
    'vocab: a name only once',
    threw(
      one([
        ['A', [], -1],
        ['a', [], 0],
      ]),
      'x.json'
    ),
    'x.json: node 1: "a" is already a name'
  );
  eq('vocab: a name is a text', threw(one([['', [], -1]]), 'x.json'), 'x.json: node 0: no name');
  eq(
    'vocab: aliases are texts',
    threw(one([['A', 'a', -1]]), 'x.json'),
    'x.json: node 0 (A): aliases must be a list of texts'
  );
  eq(
    'vocab: a version it knows',
    threw({ format: 'jobs', version: 2, nodes: [] }, 'x.json'),
    'x.json: unknown version 2'
  );
  eq('vocab: a format name', threw({ version: 1, nodes: [] }, 'x.json'), 'x.json: no format');
  // ---- set: the files as read; a broken one is skipped, the others kept
  let changed = 0;
  V.onChange(() => changed++);
  V.set(files.concat([{ file: 'bad.json', data: { format: 'bad', version: 1, nodes: [['A', [], 5]] } }]));
  eq(
    'vocab: set keeps the good files as read (the loader takes them)',
    V.raw(),
    files.map(f => f.data)
  );
  check('vocab: a broken file is named', V.problems().includes('bad.json: node 0 (A): bad parent 5'));
  eq('vocab: set tells its listeners (the deck pool loads again)', changed, 1);
  eq('vocab: the deck pool loads its cards with them (the games and their replays)', EngineDecks.pool().types, V.raw());
  // ---- suggestions: the friendly name goes on the card
  const first = (q, o) => (V.suggest(q, o)[0] || {}).value;
  eq('vocab: the friendly name is suggested', first('dog'), 'Dog');
  eq('vocab: a scientific name finds its friendly name', first('canis lupus familiaris'), 'Dog');
  eq('vocab: the matched alias is shown', V.suggest('canis lupus fam')[0].alias, 'Canis lupus familiaris');
  eq('vocab: an exact name first', first('Homo'), 'Homo');
  eq('vocab: any case', first('FELIS CATUS'), 'Cat');
  eq('vocab: a word inside an alias', first('sapiens'), 'Human');
  check(
    'vocab: a prefix of a name',
    V.suggest('kang').some(s => s.value === 'Red Kangaroo')
  );
  eq('vocab: types the cards use come first', first('k', { used: ['Knight'] }), 'Knight');
  eq('vocab: a used type is marked', V.suggest('kni', { used: ['Knight'] })[0].from, 'in use');
  check(
    "vocab: the card's own types are not suggested",
    !V.suggest('dog', { have: ['Dog'] }).some(s => s.value === 'Dog')
  );
  eq(
    'vocab: an empty query lists the used types only',
    V.suggest('', { used: ['Wolf', 'Bear'] }).map(s => s.value),
    ['Bear', 'Wolf']
  );
  eq('vocab: at most limit', V.suggest('a', { limit: 5 }).length, 5);
  eq('vocab: nothing matches', V.suggest('zzqx').length, 0);
  // ---- the plain matcher (packs)
  eq(
    'vocab: rank a plain list',
    V.rank('co', ['Core Set', 'Alpha', 'Second Coming']).map(s => s.value),
    ['Core Set', 'Second Coming']
  );
  eq(
    'vocab: rank with no query lists all, sorted',
    V.rank('', ['b', 'a']).map(s => s.value),
    ['a', 'b']
  );
  V.set([]);
});
