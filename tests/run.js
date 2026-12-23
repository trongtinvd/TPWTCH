// run.js - headless rules tests (no THREE, no DOM).
// Usage: node tests/run.js [--json] [--only name,name] [--list] [path/to/extra-suite.js]
//   --only  run just the suites whose name equals / starts with one of the words (e.g. --only combat,stack)
//   --list  print the suite names and exit
//   --fuzz=N [--seed=S]  run N fuzz games from seed S (default 1) instead of the few in every run (only the engine-fuzz suite)
//   --export=DIR  with --fuzz: write each game as a replay file DIR/fuzz-seed<S>.json (a failed game up to the command that failed)
//   --replay=FILE  play a replay file again (js/engine/replay.js) and check it ends the same; no suites run
//   --trace=FILE  print a replay as a debug trace: each command with turn, step, priority, AP and stack, then every event it made
//                 ([#step seq<frame] line {ids}, indented under the frame it happened in: a spell being put on the stack / resolving)
//   --golden=DIR [--fuzz=N]  make the golden set in DIR (tests/golden.js: about 200 games with the hash after every command; minutes)
//   --golden-check=DIR  play every golden game again and compare every hash
//   --cpp-states=FILE   write states of every golden game for the C++ engine's tests (a line of JSON each)
//   --cpp-suites=FILE [--step=N]   write what every suite does (each command and spell node, the state before, the hash after; what the
//                 seats see after every Nth command, 5) for the C++ engine
//   --cpp-views=FILE [--step=N]   the hashes of what the seats see in every golden game, every N commands (150), for the C++ engine
//   --cpp-bots=FILE [--step=N] [--games=N]   what the greedy bot decides every N commands (100) of every Nth golden game (1)
//   --cpp-games=FILE   whole games as clients play them: every message to both seats, for the C++ engine
//   --cpp-check=FILE [--cards=N] [--seed=S]   cards, most of them with mistakes, and what the card check says of them
//   --cpp-fuzz=DIR [--fuzz=N] [--seed=S]   N new fuzz games in DIR as golden files, for tpwtch-cli play
//   --cpp-files   write what the C++ engine takes from the JS side (tests/cpp-files.js): do it after a change to a node or the golden set
//   --bot-game[=seed] [--max=N] [--export=DIR]  one full greedy-vs-greedy game (the bot-game suite, minutes; owner 2026-12-22 G12),
//                 its replay written to DIR/bot-game-seed<S>.json with --export
//   a file path: load that file (after the harness) instead of the suites listed in index.html
const vm = require('vm');
const fs = require('fs');
const path = require('path');

const root = process.env.REPO_ROOT || path.join(__dirname, '..');
const args = process.argv.slice(2);
const flag = a => args.some(x => x === a || x.startsWith(a + '='));
const opt = a => {
  const i = args.findIndex(x => x === a || x.startsWith(a + '='));
  if (i < 0) return '';
  return args[i].includes('=') ? args[i].slice(a.length + 1) : args[i + 1] || '';
};
const only = opt('--only');
const skip = new Set(); // the value of --only / --fuzz / --seed is not a file
for (const a of [
  '--only',
  '--fuzz',
  '--seed',
  '--export',
  '--replay',
  '--trace',
  '--max',
  '--golden',
  '--golden-check',
  '--cpp-states',
  '--cpp-suites',
  '--cpp-views',
  '--cpp-bots',
  '--cpp-games',
  '--cpp-check',
  '--cards',
  '--show',
  '--games',
  '--step',
  '--cpp-fuzz',
])
  if (flag(a) && !args.find(x => x.startsWith(a + '='))) skip.add(args[args.indexOf(a) + 1]);
const testFile = args.find(a => !a.startsWith('--') && !skip.has(a));

// Every script shares one global scope, exactly like the browser.
const sandbox = {
  console: { log() {}, error: (...a) => console.error(...a), warn: (...a) => console.error(...a) },
  structuredClone,
  TextDecoder,
  TextEncoder,
  readRepoFile: f => fs.readFileSync(path.join(root, f), 'utf8'), // the shipped config files are tested too
  readRepoBytes: f => (fs.existsSync(path.join(root, f)) ? new Uint8Array(fs.readFileSync(path.join(root, f))) : null), // null = no such file
};
vm.createContext(sandbox);
// The engine and the test files load in the order index.html lists them (single source of truth).
const listed = re => [...fs.readFileSync(path.join(root, 'index.html'), 'utf8').matchAll(re)].map(m => m[1]);
const testFiles = testFile
  ? ['tests/harness.js', 'tests/avatar-kit.js', 'tests/fuzz.js', testFile, 'tests/selftest.js']
  : listed(/<script src="(tests\/[^"]+)">/g);
if (!testFiles.length) throw new Error('no tests/*.js scripts found in index.html');
const scripts = [
  'js/core/storage.js',
  'js/dev/node-catalog.js', // the node catalog (pure data; the engine and the Card Builder read it)
  'js/dev/type-vocab.js', // the type vocabularies (the loader's type tree, the Card Builder's suggestions; no DOM)
  'js/content/engine-cards.js', // the card pool (cards/*.json)
  'js/content/engine-stages.js', // the stages (stages/*.json)
  'js/content/decks.js',
  'js/content/engine-decks.js', // the cards as a deck pool
  ...listed(/<script src="(js\/engine\/[^"]+)">/g), // the engine (Docs/ARCHITECTURE.md)
  'js/game/log-words.js', // the log's words, from seat events alone (the client's)
  'js/game/engine-host.js', // the game host (no DOM)
  'js/game/engine-table-logic.js', // the dev table's pure part
  'js/game/engine-client.js', // the 3D board's pure part
  'js/game/bot-greedy.js', // the greedy bot (B1)
  'js/game/engine-match.js', // the menu's games
  'js/game/engine-manager.js', // the game manager (JSON to and from the clients)
  'js/game/engine-link.js', // a client's end of the line to the manager
  ...testFiles,
].map(f => (path.isAbsolute(f) ? f : path.join(root, f)));
// the greedy-vs-greedy game (set before the scripts load: its suite is only added then)
if (flag('--bot-game')) {
  const seed = args.find(x => x.startsWith('--bot-game='));
  sandbox.BOT_GAME = { seed: seed ? +seed.slice(11) || 29 : 29, max: +opt('--max') || 1500 };
  if (flag('--export')) {
    const dir = opt('--export');
    fs.mkdirSync(dir, { recursive: true });
    sandbox.BOT_GAME.save = rep =>
      fs.writeFileSync(path.join(dir, 'bot-game-seed' + sandbox.BOT_GAME.seed + '.json'), JSON.stringify(rep) + '\n');
  }
}
for (const f of scripts) vm.runInContext(fs.readFileSync(f, 'utf8'), sandbox, { filename: f });
// the card files, as the page loads them (cards/index.json lists them)
const cardDir = path.join(root, 'godot/cards');
sandbox.CARD_FILES = JSON.parse(fs.readFileSync(path.join(cardDir, 'index.json'), 'utf8')).cards.map(file => ({
  file,
  text: fs.readFileSync(path.join(cardDir, file + '.json'), 'utf8'),
}));
// the stage files, the same way
const stageDir = path.join(root, 'godot/stages');
sandbox.STAGE_FILES = JSON.parse(fs.readFileSync(path.join(stageDir, 'index.json'), 'utf8')).stages.map(file => ({
  file,
  stage: JSON.parse(fs.readFileSync(path.join(stageDir, file + '.json'), 'utf8')),
}));
sandbox.CARD_DIR = fs.readdirSync(cardDir).sort();
vm.runInContext('EngineCards.set(CARD_FILES.map(f => ({ file: f.file, card: JSON.parse(f.text) })))', sandbox);
vm.runInContext('EngineStages.set(STAGE_FILES)', sandbox);

if (flag('--list')) {
  console.log(JSON.parse(vm.runInContext('JSON.stringify(Tests.names())', sandbox)).join('\n'));
  process.exit(0);
}
if (flag('--trace')) {
  sandbox.REPLAY = JSON.parse(fs.readFileSync(opt('--trace'), 'utf8'));
  const r = JSON.parse(
    vm.runInContext(
      `(() => { const bad = Replay.bad(REPLAY); if (bad) return JSON.stringify({ lines: ['not a replay: ' + bad] });
         const by = new Map((REPLAY.think || []).map(t => [t.n, t]));
         const t = Replay.trace(REPLAY, { note: i => EngineMatch.thinkLines(by.get(i)) }); return JSON.stringify({ lines: t.lines, problem: t.problem }); })()`,
      sandbox
    )
  );
  console.log(r.lines.join('\n'));
  process.exit(r.problem ? 1 : 0);
}
if (flag('--replay')) {
  const file = opt('--replay');
  sandbox.REPLAY = JSON.parse(fs.readFileSync(file, 'utf8'));
  const r = JSON.parse(
    vm.runInContext(
      `(() => { const bad = Replay.bad(REPLAY); if (bad) return JSON.stringify({ why: bad });
         const t = Date.now(), why = Replay.check(REPLAY); return JSON.stringify({ why, ms: Date.now() - t, end: REPLAY.end, meta: REPLAY.meta }); })()`,
      sandbox
    )
  );
  const e = r.end || {};
  console.log(
    (r.why
      ? 'MISMATCH ' + file + ': ' + r.why
      : 'replay ok: ' +
        file +
        ', ' +
        e.steps +
        ' commands in ' +
        r.ms +
        ' ms, end ' +
        e.hash +
        (e.form ? '' : ' (an older hash: not compared)')) +
      (e.result ? '\nresult: ' + JSON.stringify(e.result) : '') +
      (r.meta && r.meta.problem ? '\nrecorded problem: ' + r.meta.problem : '')
  );
  process.exit(r.why ? 1 : 0);
}
// what the C++ engine takes from here (tests/cpp-files.js)
if (flag('--cpp-files')) {
  vm.runInContext(fs.readFileSync(path.join(root, 'tests/cpp-files.js'), 'utf8'), sandbox, {
    filename: 'tests/cpp-files.js',
  });
  const cpp = path.join(root, 'engine-cpp'),
    dir = path.join(cpp, 'tests/golden'),
    read = f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')),
    pool = read('pool.json');
  sandbox.CPP_TYPES = fs
    .readdirSync(path.join(root, 'godot/config/types'))
    .filter(f => f !== 'index.json')
    .map(f => ({ file: f, data: JSON.parse(fs.readFileSync(path.join(root, 'godot/config/types', f), 'utf8')) }));
  vm.runInContext('TypeVocab.set(CPP_TYPES)', sandbox);
  sandbox.CPP_GOLDEN = [{ file: 'pool.json', cards: pool.cards, types: pool.types }].concat(
    read('index.json')
      .games.map(g => ({ file: g.file, rep: read(g.file).replay }))
      .filter(g => g.rep.cards !== 'pool')
      .map(g => ({ file: g.file, cards: g.rep.cards, types: g.rep.types }))
  );
  const write = (f, x) => fs.writeFileSync(path.join(cpp, f), JSON.stringify(x) + '\n');
  write('cards/catalog.json', vm.runInContext('CppFiles.catalog()', sandbox));
  write('tests/vectors.json', vm.runInContext('CppFiles.vectors(CPP_GOLDEN)', sandbox));
  console.log('written: engine-cpp/cards/catalog.json, engine-cpp/tests/vectors.json');
  process.exit(0);
}
// cards with mistakes, and what the card check says of them (engine-cpp/cards/check.cpp)
if (flag('--cpp-check')) {
  vm.runInContext(fs.readFileSync(path.join(root, 'tests/cpp-files.js'), 'utf8'), sandbox, {
    filename: 'tests/cpp-files.js',
  });
  const godot = path.join(root, 'godot'),
    read = f => JSON.parse(fs.readFileSync(path.join(godot, f), 'utf8')),
    out = fs.openSync(opt('--cpp-check'), 'w');
  let n = 0;
  sandbox.CPP_CARDS = read('cards/index.json').cards.map(id => read('cards/' + id + '.json'));
  sandbox.CPP_STAGES = read('stages/index.json').stages.map(id => read('stages/' + id + '.json'));
  sandbox.CPP_WRITE = line => (fs.writeSync(out, line + '\n'), n++);
  sandbox.CPP_N = +opt('--cards') || 4000;
  sandbox.CPP_SEED = +opt('--seed') || 1;
  vm.runInContext('CppFiles.checks(CPP_CARDS, CPP_STAGES, CPP_N, CPP_SEED, CPP_WRITE)', sandbox);
  fs.closeSync(out);
  console.log(n + ' cards written');
  process.exit(0);
}
// states of the golden games (engine-cpp/cli/states.cpp)
if (flag('--cpp-states')) {
  vm.runInContext(fs.readFileSync(path.join(root, 'tests/cpp-files.js'), 'utf8'), sandbox, {
    filename: 'tests/cpp-files.js',
  });
  const dir = path.join(root, 'engine-cpp/tests/golden'),
    read = f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')),
    out = fs.openSync(opt('--cpp-states'), 'w'),
    pool = read('pool.json');
  let n = 0;
  sandbox.CPP_POOL = pool;
  pool.loaded = vm.runInContext('EngineLoader.load(CPP_POOL.cards, { types: CPP_POOL.types }).cards', sandbox);
  const states = vm.runInContext('CppFiles.states', sandbox);
  for (const g of read('index.json').games)
    states(read(g.file), g.file, pool, line => (fs.writeSync(out, line + '\n'), n++));
  fs.closeSync(out);
  console.log(n + ' states written');
  process.exit(0);
}
// what the seats see in the golden games (engine-cpp/cli/views.cpp), what the greedy bot decides in them (cli/bots.cpp)
if (flag('--cpp-views') || flag('--cpp-bots')) {
  vm.runInContext(fs.readFileSync(path.join(root, 'tests/cpp-files.js'), 'utf8'), sandbox, {
    filename: 'tests/cpp-files.js',
  });
  const dir = path.join(root, 'engine-cpp/tests/golden'),
    read = f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')),
    pool = read('pool.json'),
    views = flag('--cpp-views'),
    out = fs.openSync(opt(views ? '--cpp-views' : '--cpp-bots'), 'w'),
    F = vm.runInContext('CppFiles', sandbox),
    load = x => vm.runInContext('EngineLoader', sandbox).load(x.cards, { types: x.types }).cards,
    real = load(pool),
    every = +opt('--games') || 1;
  let n = 0;
  read('index.json').games.forEach((g, i) => {
    if (i % every) return;
    const own = read(g.file).replay,
      rep = own.cards === 'pool' ? Object.assign({}, own, pool) : own,
      cards = own.cards === 'pool' ? real : load(own);
    const at = views ? F.views(rep, cards, +opt('--step') || 150) : F.bots(rep, cards, +opt('--step') || 100, 4);
    fs.writeSync(out, JSON.stringify({ game: g.file, what: Object.keys(F.seen), at }) + '\n');
    n += at.length;
  });
  fs.closeSync(out);
  console.log(n + ' moments of the golden games written');
  process.exit(0);
}
// whole games through the game manager (engine-cpp/cli/games.cpp)
if (flag('--cpp-games')) {
  vm.runInContext(fs.readFileSync(path.join(root, 'tests/cpp-files.js'), 'utf8'), sandbox, {
    filename: 'tests/cpp-files.js',
  });
  const dir = (d, key) => {
    const ids = JSON.parse(fs.readFileSync(path.join(root, d, 'index.json'), 'utf8'))[key];
    return ids.map(id => JSON.parse(fs.readFileSync(path.join(root, d, id + '.json'), 'utf8')));
  };
  const out = fs.openSync(opt('--cpp-games'), 'w'),
    files = {
      cards: dir('godot/cards', 'cards'),
      stages: dir('godot/stages', 'stages'),
      types: vm.runInContext('TypeVocab.raw()', sandbox),
    };
  vm.runInContext('CppFiles', sandbox).games(files, x => fs.writeSync(out, JSON.stringify(x) + '\n'), opt('--show'));
  fs.closeSync(out);
  process.exit(0);
}
// new random games for both engines, with the hash after every command (engine-cpp/cli/play.cpp)
if (flag('--cpp-fuzz')) {
  vm.runInContext(fs.readFileSync(path.join(root, 'tests/golden.js'), 'utf8'), sandbox, {
    filename: 'tests/golden.js',
  });
  const dir = opt('--cpp-fuzz'),
    n = +opt('--fuzz') || 40,
    seed = +opt('--seed') || 1;
  fs.mkdirSync(dir, { recursive: true });
  for (const f of fs.readdirSync(dir)) if (/^golden-\d+\.json$/.test(f)) fs.unlinkSync(path.join(dir, f));
  let bad = 0;
  for (let i = seed; i < seed + n; i++) {
    const g = vm.runInContext('Golden', sandbox).fuzzGame(i);
    if (g.problem) (console.log('fuzz seed ' + i + ': ' + g.problem), bad++);
    else fs.writeFileSync(path.join(dir, 'golden-' + String(i).padStart(6, '0') + '.json'), JSON.stringify(g) + '\n');
  }
  console.log(n - bad + ' fuzz games from seed ' + seed + ' written');
  process.exit(bad ? 1 : 0);
}
// what the suites do (engine-cpp/cli/suites.cpp)
if (flag('--cpp-suites')) {
  vm.runInContext(fs.readFileSync(path.join(root, 'tests/cpp-files.js'), 'utf8'), sandbox, {
    filename: 'tests/cpp-files.js',
  });
  const out = fs.openSync(opt('--cpp-suites'), 'w');
  sandbox.CPP_WRITE = line => fs.writeSync(out, line + '\n');
  vm.runInContext('globalThis.CPP_RECORD = CppFiles.record(CPP_WRITE, ' + (+opt('--step') || 5) + ')', sandbox);
  const LONG = ['engine-fuzz', 'engine-match', 'bot-game', 'bot-greedy-think', 'bot-greedy-wiring'];
  sandbox.CPP_LONG = LONG;
  const res = JSON.parse(
    vm.runInContext(
      `(() => {
        for (const s of Tests.suites) {
          const fn = s.fn;
          s.fn = CPP_LONG.includes(s.name) ? () => {} : () => (CPP_RECORD.suite(s.name), fn());
        }
        const lines = Tests.run('');
        return JSON.stringify({ bad: lines.filter(l => l.startsWith('FAIL')), count: CPP_RECORD.count });
      })()`,
      sandbox
    )
  );
  fs.closeSync(out);
  if (res.bad.length) console.log(res.bad.slice(0, 10).join('\n'));
  console.log(
    res.count.acts + ' commands and ' + res.count.runs + ' spell nodes written, ' + res.count.left + ' left out'
  );
  process.exit(res.bad.length ? 1 : 0);
}
// the golden set (tests/golden.js)
if (flag('--golden') || flag('--golden-check')) {
  vm.runInContext(fs.readFileSync(path.join(root, 'tests/golden.js'), 'utf8'), sandbox, {
    filename: 'tests/golden.js',
  });
  const G = x => vm.runInContext(x, sandbox),
    dir = opt(flag('--golden') ? '--golden' : '--golden-check'),
    t0 = Date.now(),
    secs = () => Math.round((Date.now() - t0) / 1000) + ' s';
  if (flag('--golden')) {
    fs.mkdirSync(dir, { recursive: true });
    for (const f of fs.readdirSync(dir))
      if (/^(golden-\d+|index|pool)\.json$/.test(f)) fs.unlinkSync(path.join(dir, f));
    const write = (f, x) => fs.writeFileSync(path.join(dir, f), JSON.stringify(x) + '\n'),
      list = [];
    const pl = G('EngineDecks.pool()');
    write('pool.json', { cards: pl.source, types: pl.types || [] });
    const res = G('Golden').make({
      fuzz: +opt('--fuzz') || 100,
      random: 80,
      greedy: 20,
      each: (g, i) => {
        const file = 'golden-' + String(i).padStart(3, '0') + '.json';
        write(file, g);
        list.push({ file, name: g.name, steps: g.steps, end: g.end });
      },
    });
    write('index.json', { version: G('Replay.VERSION'), games: list, ran: res.ran, never: res.never });
    console.log(list.length + ' games, ' + list.reduce((s, g) => s + g.steps, 0) + ' commands, ' + secs());
    console.log(res.ran.length + ' engine functions ran, never: ' + (res.never.join(', ') || 'none'));
    process.exit(0);
  }
  const read = f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')),
    pool = read('pool.json'),
    index = read('index.json');
  sandbox.GOLDEN_POOL = pool;
  const loaded = G('EngineLoader.load(GOLDEN_POOL.cards, { types: GOLDEN_POOL.types })');
  if (loaded.errors.length) throw new Error('the golden cards do not load: ' + loaded.errors.slice(0, 3).join('; '));
  pool.loaded = loaded.cards;
  let bad = 0;
  for (const g of index.games) {
    const why = G('Golden').check(read(g.file), pool);
    if (why) (console.log('DIFFERS ' + g.file + ' (' + g.name + '): ' + why), bad++);
  }
  console.log(index.games.length + ' golden games, ' + bad + ' differ, ' + secs());
  process.exit(bad ? 1 : 0);
}
if (flag('--fuzz')) sandbox.FUZZ = { games: +opt('--fuzz') || 100, seed: +opt('--seed') || 1 };
if (flag('--export') && !flag('--bot-game')) {
  if (!sandbox.FUZZ) throw new Error('--export needs --fuzz=N');
  const dir = opt('--export');
  fs.mkdirSync(dir, { recursive: true });
  // replay files are written outside the vm (the vm has no fs)
  sandbox.FUZZ.each = g => {
    if (g.replay) fs.writeFileSync(path.join(dir, 'fuzz-seed' + g.seed + '.json'), JSON.stringify(g.replay) + '\n');
  };
}
sandbox.TEST_FILTER = only || (flag('--bot-game') ? 'bot-game' : flag('--fuzz') ? 'engine-fuzz' : '');
const out = JSON.parse(vm.runInContext('JSON.stringify(selfTest(TEST_FILTER))', sandbox));
console.log(flag('--json') ? JSON.stringify(out) : out.filter(str => !str.startsWith('PASS')).join('\n'));
// descriptions whose nodes changed after they were written: a warning only (owner 2026-12-11), the cards work
const late = JSON.parse(
  vm.runInContext(
    "JSON.stringify(CARD_FILES.flatMap(f => NodeCatalog.outdated(NodeCatalog.importCard(f.text)).map(p => f.file + ': ' + p.join('.'))))",
    sandbox
  )
);
if (!flag('--json'))
  late.forEach(x =>
    console.log('WARN description outdated, ' + x + ' (Card Builder: rewrite it or press "Still right")')
  );
process.exit(out.some(l => l.startsWith('FAIL')) ? 1 : 0);
