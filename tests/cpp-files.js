// cpp-files.js - what the C++ engine (engine-cpp/) takes from the JS side (owner 2026-12-22). node tests/run.js --cpp-files writes:
//   engine-cpp/cards/catalog.json   the node catalog (js/dev/node-catalog.js) as data: a node is described once, in JS
//   engine-cpp/tests/vectors.json   inputs with the JS engine's answers: hash, canonical text, random numbers, the card loader, and
//                                   the hash of every loaded card of the golden set (engine-cpp/tests/golden)
const CppFiles = (function () {
  const C = NodeCatalog,
    num = x => ['value', x],
    me = ['player', 'me'];
  function catalog() {
    return {
      combineMax: C.COMBINE_MAX,
      acting: C.ACTS,
      random: C.RANDOM,
      engineRules: C.ENGINE_RULES,
      nodes: C.NODES.map(n => ({
        id: n.id,
        cat: n.cat,
        ret: n.ret,
        args: n.args.map(a => {
          const o = {};
          for (const k of ['n', 'kind', 't', 'opts', 'opt', 'tail', 'rest']) if (a[k] !== undefined) o[k] = a[k];
          return o;
        }),
      })),
    };
  }
  // ---- cards that try the loader: capsules in capsules, parameters, checks, and every mistake it names
  function loaderCases() {
    const card = (id, effect, params, more) => {
      const c = Object.assign(C.setFrame(C.emptyCard(), 'spell'), { id, name: id, spellHp: 1 }, more);
      Object.assign(c.defaultSpell, { effect, params: params || [] });
      return c;
    };
    const cap = (id, ...a) => ['capsule', id].concat(a.map(([n, v]) => ['arg', n, v])),
      chk = (id, ...a) => ['check', id].concat(a.map(([n, v]) => ['arg', n, v])),
      p = (name, value) => ({ name, value }),
      P = n => ['param', n],
      units = ['summons', 'any', 'main'];
    const heal = card('heal', [['gainLife', me, P('n')]], [p('n', num(2))]),
      two = card('two', [['draw', me, num(1)], cap('heal'), cap('heal', ['n', num(5)])]),
      keeps = card('keeps', [
        ['remember', 'x', ['actionPoints', me]],
        ['draw', me, P('x')],
      ]),
      big = card('big', [['greaterThan', ['power', P('u')], P('least')]], [p('u', ['self']), p('least', num(3))]);
    const cases = {
      'a capsule and its parameters': [heal, card('a', [cap('heal', ['n', P('m')])], [p('m', num(4))])],
      'capsules in capsules': [heal, two, card('a', [cap('two'), cap('two')])],
      'a remembered value gets the prefix too': [keeps, card('a', [cap('keeps'), cap('keeps')])],
      'a check in a filter': [
        big,
        card('a', [['dealDamage', ['filter', units, chk('big', ['u', ['it']])], num(1), 'normal']]),
      ],
      'a passed "it" read inside a filter of the check': [
        card('n', [['count', ['filter', units, ['equal', ['power', ['it']], P('v')]]]], [p('v', num(1))]),
        card('a', [['dealDamage', ['filter', units, chk('n', ['v', ['power', ['it']]])], num(1), 'normal']]),
      ],
      'a cycle': [card('a', [cap('b')]), card('b', [cap('a')])],
      'an unknown card': [card('a', [cap('nobody')]), card('b', [['draw', me, chk('nobody')]])],
      'no such parameter': [heal, card('a', [cap('heal', ['x', num(1)])])],
      'a check that acts': [heal, card('a', [['draw', me, chk('heal')]])],
      'two cards with one id': [heal, heal],
      'types without a vocabulary': [card('a', [['draw', me, num(1)]], [], { types: ['Dog', 'Robot'] })],
    };
    const out = Object.keys(cases).map(name => ({ name, cards: cases[name] }));
    out.push({ name: 'types of the vocabularies', types: TypeVocab.raw(), cards: cases['types without a vocabulary'] });
    out.push({ name: 'past the limit', bytes: 300, cards: cases['capsules in capsules'] });
    return out.map(x => {
      const r = EngineLoader.load(x.cards, {
        types: x.types || [],
        limits: x.bytes ? { bytes: x.bytes } : {},
      });
      return Object.assign({}, x, {
        // the time limit is JS only: a clock may not decide a result
        errors: r.errors.map(e => e.replace(/ bytes or \d+ ms\)/, ' bytes)')),
        hash: Replay.hash(r.cards),
      });
    });
  }
  // golden: [{file, cards, types}]
  function vectors(golden) {
    const texts = ['', 'a', 'ab', '{"a":1}', 'é', '\u2019', '\u{1F409}', 'line\nfeed'],
      values = [
        null,
        true,
        0,
        -1,
        0.5,
        1234567890123,
        'q"\\\n\u0001\u007f\u2028é',
        [],
        {},
        { b: 1, a: [1, null], ver: 3, text: 'x' },
        { x: { desc: 1, B: 1, a: 2, '\u00e9': 3 } },
      ];
    return {
      fnv: texts.map(t => [t, Replay.fnv(t)]),
      canon: values.map(x => [x, Replay.canon(x)]),
      random: [0, 1, 7029, 4294967295].map(seed => {
        const st = { rng: seed };
        return [seed, Array.from({ length: 8 }, () => Board.random(st) * 4294967296), st.rng];
      }),
      loader: loaderCases(),
      golden: Object.fromEntries(
        golden.map(g => {
          const r = EngineLoader.load(g.cards, { types: g.types });
          if (r.errors.length) throw new Error(g.file + ': ' + r.errors[0]);
          return [g.file, Object.fromEntries(Object.keys(r.cards).map(id => [id, Replay.hash(r.cards[id])]))];
        })
      ),
    };
  }
  // ---- questions to a state and the JS engine's answers: [tree, controller, self, answer]. Every object is asked for its values,
  // then 12 random trees that only read (the fuzz's card maker), for a random player and "this card"
  const LEFT_OUT = ['wouldCastSummon']; // not in C++ yet
  const WAITS = ['target', 'pick', 'pickTotal', 'pickMaterials', 'forPicked', 'choose', 'chooseNow', 'mode', 'sayYes'];
  const holds = (t, ids) => Array.isArray(t) && (ids.includes(t[0]) || t.some(x => holds(x, ids)));
  function asks(st, seed) {
    const r = Fuzz.rng(seed),
      out = [],
      ids = Object.keys(st.objs),
      cards = Object.keys(st.pool);
    const ask = (tree, p, self) => {
      const o = st.objs[self],
        card = o && (o.cardId || (o.source && o.source.cardId));
      let v = Engine.run(tree, {
        state: st,
        controller: p,
        self,
        ...(card ? { card: { cardId: card, owner: o.owner } } : null),
      });
      v = JSON.parse(JSON.stringify(v === undefined ? null : v)); // no number (NaN) = null
      out.push([tree, p, self == null ? null : self, v]);
    };
    for (const id of ids) {
      const o = st.objs[id],
        x = ['$v', [id]];
      if (o.place.at === 'none') continue;
      const on = o.place.at === 'board' || o.place.at === 'stack';
      if (!r.chance(on ? 0.4 : 0.1)) continue;
      const list = ['spellsOf', 'typesOf', 'name', 'controller', 'canUseSpells', 'canAttack', 'diesAtLethal'];
      if (on)
        list.push(
          'power',
          'hp',
          'maxHp',
          'stackHp',
          'attackIsDirect',
          'visibleTo',
          'materialsOf',
          'targetsOf',
          'howMoved'
        );
      for (const f of list) ask([f, x], 0, null);
      for (const k of ['activate', 'trigger', 'passive']) ask(['spellsOfKind', x, k], 0, null);
      ask(['canBeTargeted', x, ['self'], ['noObjects'], ['players', 'me']], r.int(0, 1), r.pick(ids));
      ask(['damageTo', x, ['value', 3], ['string', 'spell']], 0, null);
      ask(['canMove', x, ['string', 'gy'], ['self'], ['noObjects'], ['players', 'me'], ['string', '']], 1, r.pick(ids));
    }
    for (const p of [0, 1]) {
      const x = ['$v', [p]];
      for (const f of ['canActivate', 'attackSpeed', 'canResolve', 'canArrive', 'canCastSlow']) ask([f, x], p, null);
      for (const k of ['activate', 'trigger', 'passive']) ask(['spellsOfKind', x, k], p, null);
    }
    for (const k in st.zones) for (const f of ['hp', 'canUseZone', 'visibleTo']) ask([f, ['$v', k]], 0, null);
    for (let i = 0, tries = 0; i < 12 && tries < 200; tries++) {
      const tree = Fuzz.gen(r, r.pick(['num', 'set', 'num', 'set', 'str']), 0, {
        tokens: { unit: [], ench: [] },
        spellIds: cards,
        checkIds: [],
      });
      if (!Array.isArray(tree) || holds(tree, WAITS.concat(LEFT_OUT, ['check', 'capsule']))) continue;
      if (
        NodeCatalog.checkPure(tree, [], [], 'x').length ||
        NodeCatalog.check(tree, 'any', [], []).some(e => e.level === 'error')
      )
        continue;
      ask(tree, r.int(0, 1), r.chance(0.9) ? r.pick(ids) : null);
      i++;
    }
    return out;
  }
  // states of one golden game: {game, step, hash: the golden one, keep: how many events of the line before stay, events: the new
  // ones, state: all the rest, objs as a list (their order counts)}. The first 3, then every 25th, every 10th question, the last
  function states(entry, file, pool, write) {
    const real = entry.replay.cards === 'pool',
      rep = Object.assign({}, entry.replay, real ? { cards: pool.cards, types: pool.types } : null);
    let i = 0,
      asked = 0,
      had = [];
    Replay.play(rep, {
      loaded: real ? pool.loaded : undefined,
      each: st => {
        const k = i++;
        if (!(k < 3 || k % 25 === 0 || k === rep.cmds.length || (st.choice && asked++ % 10 === 0))) return;
        let keep = 0;
        while (keep < had.length && keep < st.events.length && had[keep] === st.events[keep]) keep++;
        const rest = Object.assign({}, st, { objs: Object.values(st.objs) });
        delete rest.pool;
        delete rest.events;
        had = st.events.slice();
        write(
          JSON.stringify({
            game: file,
            step: k,
            hash: entry.hashes[k],
            keep,
            events: had.slice(keep),
            state: rest,
            asks: asks(st, k * 7919 + had.length),
          })
        );
      },
    });
  }
  return { catalog, vectors, states };
})();
