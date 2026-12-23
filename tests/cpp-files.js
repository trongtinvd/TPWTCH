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
      frames: Object.fromEntries(
        C.FRAMES.map(f => [
          f,
          {
            label: C.FRAME_LABELS[f],
            where: C.whereFor(f).in || null,
            effect: C.defaultEffect(f),
            power: C.POWER_FRAMES.includes(f),
            summon: C.SUMMON_FRAMES.includes(f),
          },
        ])
      ),
      // for the card check (engine-cpp/cards/check.cpp) and the makers in Godot
      accepts: C.ACCEPTS,
      cats: C.CATS,
      nodes: C.NODES.map(n => ({
        id: n.id,
        cat: n.cat,
        ret: n.ret,
        label: n.label,
        doc: n.doc,
        ...(Dict.lookup(Dict.BASE, n.id) ? {} : { missing: true }), // the engine has no code for it yet
        text: n.text, // its words (js/engine/text.js)
        args: n.args.map(a => {
          const o = {};
          for (const k of ['n', 'kind', 't', 'opts', 'opt', 'tail', 'rest', 'ask', 'def'])
            if (a[k] !== undefined) o[k] = a[k];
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
  // ---- card text (engine-cpp/view/text.cpp): the hash of every card's text, type line and boxes, as loaded and as written (capsules
  // still in it); random trees with their words, as their player reads them and as the other one does
  const words = cards =>
    Object.fromEntries(
      cards.map(c => {
        const o = { pool: cards },
          t = EngineText.card(c, o);
        return [c.id, Replay.fnv(JSON.stringify([t.text, t.typeLine]) + Replay.canon(EngineText.boxes(c, o)))];
      })
    );
  function trees(cards, n) {
    const r = Fuzz.rng(77),
      pool = Object.fromEntries(cards.map(c => [c.id, c])),
      ids = cards.map(c => c.id),
      by = f => cards.filter(c => c.token && c.frame === f).map(c => c.id),
      out = [];
    while (out.length < n) {
      let tree = Fuzz.gen(r, r.pick(['action', 'num', 'set', 'action', 'str']), 0, {
        tokens: { unit: by('summonUnit'), ench: by('summonEnchantment') },
        spellIds: ids,
        checkIds: [],
      });
      if (!Array.isArray(tree)) continue;
      tree = JSON.parse(JSON.stringify(tree)); // a missing card id is null there too
      const as = p => Targets.worded({ controller: 0, state: { pool } }, p, tree);
      out.push([tree, as(0), as(1)]);
    }
    return out;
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
      texts: Object.fromEntries(
        golden.map(g => {
          const r = EngineLoader.load(g.cards, { types: g.types });
          return [g.file, { loaded: words(Object.values(r.cards)), source: words(g.cards) }];
        })
      ),
      trees: trees(golden[0].cards, 800),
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

  // ---- what the seats see (engine-cpp/cli/views.cpp): the hash of each seat's view, of the view with nothing hidden, of the events since
  // the last time as each seat and a full log read them, and of the commands each player could send. After the setup, every "step"
  // commands, at every third question and at the end. "ver" is left out: it counts changes, and C++ counts others
  const whole = x => {
    if (Array.isArray(x)) return '[' + x.map(y => (y === undefined ? 'null' : whole(y))).join(',') + ']';
    if (!x || typeof x !== 'object') return JSON.stringify(x);
    const keys = Object.keys(x).filter(k => x[k] !== undefined && k !== 'ver');
    return (
      '{' +
      keys
        .sort()
        .map(k => JSON.stringify(k) + ':' + whole(x[k]))
        .join(',') +
      '}'
    );
  };
  // every object by the id a seat names it with, and what such an id in an answer stands for
  const ids = (st, seat) =>
    Object.fromEntries(
      Object.keys(st.objs)
        .map(id => EngineView.idFor(st, seat, id))
        .map(id => [id, EngineView.real(st, seat, id)])
    );
  // the words of the log for the events
  const told = (st, from, seat) =>
    st.events.slice(from).map(e => {
      const x = EngineEvents.forSeat(st, e, seat);
      return [LogWords.line(x, seat), LogWords.debug(x, seat), !!LogWords.minor(x)];
    });
  const seen = {
    'seat 0': st => EngineView.see(st, 0),
    'seat 1': st => EngineView.see(st, 1),
    all: st => EngineView.see(st, 0, { all: true }),
    'events 0': (st, from) => st.events.slice(from).map(e => EngineEvents.forSeat(st, e, 0)),
    'events 1': (st, from) => st.events.slice(from).map(e => EngineEvents.forSeat(st, e, 1)),
    'events all': (st, from) => st.events.slice(from).map(e => EngineEvents.forSeat(st, e, null)),
    'commands 0': st => EngineView.actions(st, 0),
    'commands 1': st => EngineView.actions(st, 1),
    'ids 0': st => ids(st, 0),
    'ids 1': st => ids(st, 1),
    'log 0': (st, from) => told(st, from, 0),
    'log 1': (st, from) => told(st, from, 1),
    'log all': (st, from) => told(st, from, null),
  };
  const look = (st, from) => Object.keys(seen).map(k => Replay.fnv(whole(seen[k](st, from))));
  function views(rep, loaded, step) {
    const out = [];
    let i = 0,
      asked = 0,
      from = 0;
    Replay.play(rep, {
      loaded,
      each: st => {
        const k = i++;
        from = Math.min(from, st.events.length);
        if (!(k % step === 0 || k === rep.cmds.length || (st.choice && asked++ % 3 === 0))) return;
        out.push([k, from].concat(look(st, from)));
        from = st.events.length;
      },
    });
    return out;
  }

  // ---- whole games as clients play them (engine-cpp/cli/games.cpp): the messages of the game manager to both seats, the log in words
  function games(files, write, show) {
    const D = EngineDecks,
      full = D.builtins()[0],
      part = (from, avatar) => ({
        name: 'Part ' + from,
        cards: full.cards.filter((x, i) => i % 3 === from),
        extra: full.extra.filter((x, i) => i % 2 === from % 2),
        avatar,
      });
    write({
      files,
      list: D.defs().map(d => Object.assign({ frame: D.pool().cards[d.id].frame, art: D.pool().cards[d.id].art }, d)),
      avatars: D.avatars(),
    });
    const plan = [
      {
        name: 'a',
        seed: 5,
        decks: [part(0, '93_village_maiden'), part(1, '92_prisoner')],
        bots: ['greedy', 'greedy'],
        max: 60,
      },
      {
        name: 'b',
        seed: 17,
        decks: [part(2, '92_prisoner'), part(0, '93_village_maiden')],
        bots: [null, 'greedy'],
        max: 80,
      },
      {
        name: 'c',
        seed: 23,
        decks: [part(1, '93_village_maiden'), part(2, '92_prisoner')],
        stage: '1_test_stage',
        max: 160,
      },
      { name: 'd', seed: 31, decks: [part(0), part(1)], max: 160, cfg: { life: 9, noStrikeBack: true, drawPhase: 2 } },
    ];
    for (const g of plan) {
      const o = {
          seed: g.seed,
          decks: g.decks,
          shuffle: true,
          mode: 'self',
          bots: g.bots || [null, null],
          stage: g.stage || null,
          cfg: g.cfg || {},
          names: ['Ann', 'Bo'],
        },
        host = EngineMatch.create(o),
        rng = Fuzz.rng(g.seed + 99),
        two = o.bots.map(
          (b, s) => b && GreedyBot.create({ seed: g.seed * 2 + s + 1, deadlineMs: Infinity, now: () => 0 })
        ),
        got = [null, null],
        steps = [];
      const mgr = EngineManager.create({ host });
      for (const s of [0, 1]) mgr.attach(s, t => (got[s] = JSON.parse(t)));
      const seen = () =>
        [0, 1].map(s => {
          const m = got[s] || {};
          delete m.t;
          delete m.for;
          delete m.full;
          m.log = m.log.map(e => {
            const x = { n: e.n, p: e.p, cmd: e.cmd, turn: e.turn, step: e.step, tp: e.tp, words: LogWords.entry(e, s) };
            return x;
          });
          const t = whole(m);
          if (show === 'game ' + g.name + ' ' + steps.length + ' ' + s) console.log(t);
          return Replay.fnv(t);
        });
      for (const s of [0, 1]) mgr.receive(s, { t: 'hello' });
      steps.push({ p: null, seen: seen() });
      while (steps.length <= g.max && host.waitingFor() != null) {
        const p = host.waitingFor();
        let cmd;
        if (two[p]) {
          const d = two[p].choose(host.state, p);
          cmd = d.ranked[0];
          // the note the manager would put on the log's entry
          host.nextBot = { kind: 'greedy', ms: 0, tried: d.tried, cut: d.cut, planned: !!d.planned };
        } else cmd = rng.shuffle(Fuzz.candidates(host.state, p, rng)).find(c => !Turn.why(host.state, p, c));
        if (!cmd) break;
        mgr.play(p, cmd);
        for (const s of [0, 1]) if (two[p]) got[s].log.forEach(e => (e.bot = host.nextBot));
        steps.push({ p, cmd, seen: seen() });
      }
      const end = host.replay().end;
      write({ name: g.name, game: o, steps, end });
    }
  }

  // ---- what the greedy bot decides (engine-cpp/cli/bots.cpp): every "step" commands of a game two bots take over a copy of it and play
  // "turns" commands, with all the time they want. Each decision whole: the ranked commands, the counts, the scores and the reasoning
  function bots(rep, loaded, step, turns) {
    const out = [];
    let i = 0;
    Replay.play(rep, {
      loaded,
      each: st => {
        const k = i++;
        if (k % step !== step - 1 || st.result) return;
        const s = Stack.copy(st),
          two = [0, 1].map(p => GreedyBot.create({ seed: k * 2 + p, deadlineMs: Infinity, now: () => 0 })),
          said = [];
        for (let n = 0; n < turns && !s.result; n++) {
          const p = s.choice ? s.choice.player : s.turn.priority,
            d = two[p].choose(s, p);
          if (d.note) delete d.note.ms;
          said.push({
            p,
            ranked: d.ranked,
            planned: !!d.planned,
            capped: d.capped,
            tried: d.tried,
            endings: d.endings,
            score: d.score == null ? null : d.score,
            base: d.base == null ? null : d.base,
            note: d.note || null,
          });
          if (!d.cmd || Turn.act(s, p, d.cmd)) break;
        }
        out.push({ at: k, said });
      },
    });
    return out;
  }

  // ---- what the test suites do, for the C++ engine to do again (engine-cpp/cli/suites.cpp): every command (Turn.act) and every spell
  // tree a suite runs (Engine.run), with the state before it, what it gave and the hash after it. The suites reach the rare cases no
  // random game does. Lines: {pool: number, cards: [the loaded cards]} once for each pool, then {name, pool, state, events, .., hash}.
  // seen: what the seats see after a command (views above; every so many commands, --step=N), from = the events before it.
  // The questions of a run are written with the answers the test gave. Left out: runs inside other runs, the long games of bots and fuzz
  // (the golden set and --cpp-fuzz are for those), and a tree that only reads after its third time
  const BIG = 1500; // events: a state later than that says nothing new
  function record(write, every = 1) {
    const pools = new Map(),
      seen = new Map(),
      count = { acts: 0, runs: 0, left: 0 },
      act = Turn.act,
      run = Engine.run;
    let suite = '',
      busy = 0;
    const poolOf = pool => {
      if (!pools.has(pool)) {
        pools.set(pool, pools.size);
        write(JSON.stringify({ pool: pools.size - 1, cards: Object.values(pool) }));
      }
      return pools.get(pool);
    };
    const before = st => {
      const rest = Object.assign({}, st, { objs: Object.values(st.objs) });
      delete rest.pool;
      delete rest.events;
      return JSON.stringify(rest) + ',"events":' + JSON.stringify(st.events);
    };
    const line = (st, was, more) =>
      write(
        JSON.stringify(
          Object.assign({ name: suite, pool: poolOf(st.pool) }, more, { hash: Replay.hasher().step(st) })
        ).slice(0, -1) +
          ',"state":' +
          was +
          '}'
      );
    // nor what only a test makes: a kind of status the engine has not got, a status but a map that keeps, another resolver
    const KINDS = ['map', 'damage', 'counter', 'life', 'paid', 'revealed', 'stackDamage', 'bonus'],
      real = x => x.statuses.every(s => KINDS.includes(s.kind) && (s.kind === 'map' || !s.keep));
    const whole = st =>
      st &&
      st.zones &&
      st.objs &&
      st.events &&
      st.pool &&
      st.cfg &&
      st.events.length < BIG &&
      !Turn.resolver &&
      (!st.turn || st.turn.n != null) &&
      [st.objs, st.zones, st.players].every(l => Object.values(l).every(real));
    const actionIn = new WeakMap();
    const acts = t => {
      if (!Array.isArray(t)) return false;
      if (!actionIn.has(t)) {
        const d = NodeCatalog.byId[t[0]];
        actionIn.set(t, (!!d && d.ret === 'action') || t.some(acts));
      }
      return actionIn.get(t);
    };
    const plain = x => {
      try {
        return JSON.stringify(JSON.parse(JSON.stringify(x))) === JSON.stringify(x);
      } catch (e) {
        return false;
      }
    };
    const FIELDS = ['state', 'controller', 'self', 'card', 'event', 'it', 'choose', 'params'];
    Turn.act = function (st, p, cmd) {
      if (busy || !whole(st)) return act(st, p, cmd);
      busy++;
      try {
        const was = before(st),
          from = st.events.length,
          why = act(st, p, cmd);
        line(
          st,
          was,
          Object.assign(
            { act: [p, cmd === undefined ? null : cmd], out: why },
            count.acts % every ? {} : { from, seen: look(st, Math.min(from, st.events.length)) }
          )
        );
        count.acts++;
        return why;
      } finally {
        busy--;
      }
    };
    Engine.run = function (tree, ctx) {
      const st = ctx && ctx.state;
      const ok =
        !busy &&
        whole(st) &&
        Array.isArray(tree) &&
        Object.keys(ctx).every(k => FIELDS.includes(k) || ctx[k] === undefined) &&
        (acts(tree) || (seen.get(JSON.stringify(tree)) || 0) < 3);
      if (!ok) return run(tree, ctx);
      busy++;
      try {
        if (!acts(tree)) seen.set(JSON.stringify(tree), (seen.get(JSON.stringify(tree)) || 0) + 1);
        const was = before(st),
          cx = { controller: ctx.controller, self: ctx.self, card: ctx.card, event: ctx.event, it: ctx.it },
          asked = [];
        if (ctx.params) cx.params = ctx.params;
        const text = plain([tree, ctx.event, ctx.params]) && JSON.stringify([tree, cx]);
        // who, the options, the most, the fewest, the answer
        const choose =
          ctx.choose &&
          ((who, options, n, about, min) => {
            const q = [who == null ? null : who, options.slice(), n, min == null ? n : min];
            const a = ctx.choose(who, options, n, about, min);
            asked.push(JSON.parse(JSON.stringify(q.concat([a || []]))));
            return a;
          });
        const out = run(tree, choose ? Object.assign({}, ctx, { choose }) : ctx);
        if (!text || (out !== undefined && !plain(out))) return (count.left++, out);
        const [t, c] = JSON.parse(text);
        line(st, was, { run: t, ctx: c, asked: choose ? asked : null, out: out === undefined ? null : out });
        count.runs++;
        return out;
      } finally {
        busy--;
      }
    };
    return { suite: name => (suite = name), count };
  }
  // ---- the card check: cards, and what NodeCatalog.validateCard says of them and which nodes their descriptions are written for.
  // The real cards, a boss on every stage, then n random changes to them
  function checks(cards, stages, n, seed, write) {
    let g = seed >>> 0;
    const rnd = k => ((g = (Math.imul(g, 1664525) + 1013904223) >>> 0), Math.floor((g / 4294967296) * k)),
      pick = l => l[rnd(l.length)],
      clone = x => JSON.parse(JSON.stringify(x)),
      byId = new Map(cards.map(c => [c.id, c])),
      find = id => byId.get(id) || null;
    const all = cards.map(c => C.importCard(c));
    for (const s of stages)
      for (const c of cards.filter(c => c.frame === 'character')) {
        const x = clone(c);
        for (const l of ['activate', 'trigger', 'passive']) x[l] = x[l].concat(clone(s[l] || []));
        all.push(C.importCard(x));
      }
    const one = c => {
      const of = {};
      for (const [p, s] of C.spellsOf(c))
        for (const k of C.descKeys(s)) {
          const x = clone(s);
          C.setDesc(x, k, 'x', find);
          of[p.concat(k).join('.')] = [x[k].of, x[k].caps || null];
        }
      write(JSON.stringify({ card: c, problems: C.validateCard(c), of }));
    };
    all.forEach(one);
    // every tree of a card: [the list or object it is in, its key]
    const trees = c => {
      const out = [],
        visit = (o, k) => {
          out.push([o, k]);
          if (Array.isArray(o[k])) o[k].forEach((_, i) => i && visit(o[k], i));
        };
      for (const [, s] of C.spellsOf(c)) {
        for (const k of ['when', 'cond', 'condition']) if (s[k]) visit(s, k);
        for (const k of ['cost', 'effect']) (s[k] || []).forEach((_, i) => visit(s[k], i));
        (s.params || []).forEach(p => visit(p, 'value'));
        (s.materials || []).forEach(p => visit(p, 'where'));
      }
      return out;
    };
    const pool = all.flatMap(c => trees(c).map(([o, k]) => o[k]));
    const spellOf = c => pick(C.spellsOf(c))[1];
    const changes = [
      c => (([o, k]) => (o[k] = clone(pick(pool))))(pick(trees(c))),
      c => (([o, k]) => (o[k] = clone(pick(pool))))(pick(trees(c))),
      c => (([o, k]) => (o[k] = null))(pick(trees(c))),
      c => (([o, k]) => (o[k] = C.make(pick(C.NODES).id)))(pick(trees(c))),
      c => (([o, k]) => Array.isArray(o[k]) && o[k].push(clone(pick(pool))))(pick(trees(c))),
      c => (([o, k]) => Array.isArray(o[k]) && o[k].pop())(pick(trees(c))),
      c => (([o, k]) => (o[k] = pick([0, -1, 2.5, 'x', '', 'main', 'me', true])))(pick(trees(c))),
      c => (c.frame = pick(C.FRAMES.concat('wand'))),
      c => C.setFrame(c, pick(C.FRAMES)),
      c => (c[pick(['id', 'name', 'art'])] = pick(['', 'a b', '17', 'x_1', 'a.glb', 'a.txt', 3])),
      c => (c[pick(['packs', 'types'])] = pick([null, ['a', 'a'], [''], ['b'], 'x'])),
      c =>
        (c[pick(['spellHp', 'summonHp', 'summonPower', 'life', 'token', 'capsule'])] = pick([-1, 0, 2.5, 'x', true])),
      c => (c.race = pick([null, {}, { distance: 0, speed: 1, acceleration: 0.5 }])),
      c => (spellOf(c).in = pick([null, [], ['hand'], ['board', 'gy'], ['extra'], ['deck'], ['nowhere']])),
      c => (spellOf(c).role = pick(['value', 'combat', 'passing', 'x'])),
      c =>
        delete spellOf(c)[
          pick(['role', 'may', 'hp', 'speed', 'params', 'cost', 'effect', 'when', 'oncePerTurn', 'in'])
        ],
      c =>
        (spellOf(c)[pick(['hp', 'speed', 'may', 'oncePerTurn', 'oneOrMore', 'on'])] = pick([
          0,
          -1,
          'Slow',
          'Fast',
          'Quick',
          true,
        ])),
      c => (spellOf(c).desc = pick([{ text: 'x', of: 'y' }, { text: '' }, { text: 'x', of: 'y', caps: { a: 1 } }])),
      c => {
        const s = spellOf(c);
        if (s.params) s.params.push({ name: pick(['n', 'x', '1a', '']), value: clone(pick(pool)) });
        if (s.materials) s.materials.push({ name: pick(['a', 'b', '1a', '']), where: clone(pick(pool)) });
      },
      c => c[pick(['activate', 'trigger'])].push(clone(spellOf(pick(all)))),
      c => (c[pick(['activate', 'trigger', 'passive'])] = []),
    ];
    for (let i = 0; i < n; i++) {
      const c = clone(pick(all));
      let ok = true;
      for (let k = rnd(3) + 1; k > 0 && ok; k--)
        try {
          pick(changes)(c);
        } catch (e) {
          ok = false; // the change needs a part this card has not
        }
      if (!ok) continue;
      try {
        C.validateCard(c);
      } catch (e) {
        continue; // so broken that the JS check cannot read it
      }
      one(c);
    }
  }
  return { catalog, checks, vectors, states, record, views, bots, games, seen, whole };
})();
