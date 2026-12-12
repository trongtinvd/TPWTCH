// type-vocab.js - the type vocabularies (config/types/*.json, js/dev/type-vocab.js): the names the Card Builder suggests for a
// card's types, and the matcher it uses for packs too (owner 2026-12-12)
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
  const index = JSON.parse(readRepoFile('config/types/index.json'));
  check('vocab: the index lists the species file', index.files.includes('species.json'));
  const all = index.files.map(f => V.parse(JSON.parse(readRepoFile('config/types/' + f)), f));
  eq('vocab: every listed file reads', all.length, index.files.length);
  const sp = all[index.files.indexOf('species.json')];
  eq('vocab: the species file: its label and size', [sp.label, sp.entries.length], ['species', 428]);
  const dog = sp.entries.find(e => e.name === 'Canis lupus familiaris');
  eq(
    'vocab: an entry keeps its aliases and its parent',
    [dog.aliases.includes('dog'), dog.parent],
    [true, 'Canis lupus']
  );
  eq('vocab: the root has no parent', sp.entries[0].parent, null);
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
  // ---- suggestions
  V.set(all);
  const first = (q, o) => (V.suggest(q, o)[0] || {}).value;
  eq('vocab: a common name finds the species', first('dog'), 'Canis lupus familiaris');
  eq('vocab: the matched alias is shown', V.suggest('dog')[0].alias, 'dog');
  eq('vocab: an exact name first', first('Homo'), 'Homo');
  eq('vocab: any case', first('FELIS CATUS'), 'Felis catus');
  eq('vocab: a word inside the name', first('sapiens'), 'Homo sapiens');
  check(
    'vocab: a prefix of an alias',
    V.suggest('kang').some(s => s.value === 'Macropus rufus')
  );
  eq('vocab: types the cards use come first', first('k', { used: ['Knight'] }), 'Knight');
  eq('vocab: a used type is marked', V.suggest('kni', { used: ['Knight'] })[0].from, 'in use');
  check(
    "vocab: the card's own types are not suggested",
    !V.suggest('dog', { have: ['Canis lupus familiaris'] }).some(s => s.value === 'Canis lupus familiaris')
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
