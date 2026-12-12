// run.js - headless rules tests (no THREE, no DOM).
// Usage: node tests/run.js [--json] [--only name,name] [--list] [path/to/extra-suite.js]
//   --only  run just the suites whose name equals / starts with one of the words (e.g. --only combat,stack)
//   --list  print the suite names and exit
//   --record-golden  re-record tests/golden/replays.json (after an intended rules or bot change; review the diff)
//   --fuzz=N [--seed=S]  run N fuzz games from seed S (default 1) instead of the few in every run (only the engine-fuzz suite)
//   --export=DIR  with --fuzz: write each game as a replay file DIR/fuzz-seed<S>.json (a failed game up to the command that failed)
//   --replay=FILE  play a replay file again (js/engine/replay.js) and check it ends the same; no suites run
//   --trace=FILE  print a replay as a debug trace: each command with turn, step, priority, AP and stack, then every event it made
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
for (const a of ['--only', '--fuzz', '--seed', '--export', '--replay', '--trace'])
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
if (flag('--record-golden')) sandbox.GOLDEN_RECORD = {};
vm.createContext(sandbox);
// The Sim modules and the test files load in the order index.html lists them (single source of truth).
const listed = re => [...fs.readFileSync(path.join(root, 'index.html'), 'utf8').matchAll(re)].map(m => m[1]);
const simFiles = listed(/<script src="(js\/sim\/[^"]+)">/g);
if (!simFiles.length) throw new Error('no js/sim/*.js scripts found in index.html');
const testFiles = testFile
  ? ['tests/harness.js', 'tests/fuzz.js', testFile, 'tests/selftest.js']
  : listed(/<script src="(tests\/[^"]+)">/g);
if (!testFiles.length) throw new Error('no tests/*.js scripts found in index.html');
const scripts = [
  'js/core/camera-config.js', // the camera config (pure normalize)
  'js/content/card-api.js',
  ...simFiles,
  ...listed(/<script src="(js\/anim\/anim-logic\.js)">/g), // the pure 3D side view logic
  ...listed(/<script src="(js\/avatar\/avatar-logic\.js)">/g), // the pure avatar logic
  'js/log/narrate.js',
  'js/core/storage.js',
  'js/dev/node-catalog.js', // the dev Card Builder's catalog (pure data)
  'js/content/engine-cards.js', // the card pool (cards/*.json)
  'js/content/decks.js',
  'js/game/bot.js',
  'js/game/bot-match.js',
  'js/log/debuglog.js',
  'js/content/engine-decks.js', // the new cards as a deck pool
  ...listed(/<script src="(js\/engine\/[^"]+)">/g), // card engine v2 (Docs/ARCHITECTURE.md)
  'js/game/engine-host.js', // the new-engine game host (no DOM)
  'js/game/engine-table-logic.js', // the new-engine dev table's pure part
  'js/game/engine-client.js', // the new-engine 3D board's pure part
  'js/game/engine-match.js', // the menu's games on the new engine
  'js/game/engine-manager.js', // the game manager (JSON to and from the clients)
  'js/game/engine-link.js', // a client's end of the line to the manager
  ...testFiles,
].map(f => (path.isAbsolute(f) ? f : path.join(root, f)));
for (const f of scripts) vm.runInContext(fs.readFileSync(f, 'utf8'), sandbox, { filename: f });
// the card files, as the page loads them (cards/index.json lists them)
const cardDir = path.join(root, 'cards');
sandbox.CARD_FILES = JSON.parse(fs.readFileSync(path.join(cardDir, 'index.json'), 'utf8')).cards.map(file => ({
  file,
  text: fs.readFileSync(path.join(cardDir, file + '.json'), 'utf8'),
}));
sandbox.CARD_DIR = fs.readdirSync(cardDir).sort();
vm.runInContext('EngineCards.set(CARD_FILES.map(f => ({ file: f.file, card: JSON.parse(f.text) })))', sandbox);
vm.runInContext('Sim.RULES.strictTurn = true', sandbox); // an impossible turn transition throws in the tests (js/sim/turn.js)

if (flag('--list')) {
  console.log(JSON.parse(vm.runInContext('JSON.stringify(Tests.names())', sandbox)).join('\n'));
  process.exit(0);
}
if (sandbox.GOLDEN_RECORD) {
  const res = JSON.parse(vm.runInContext("JSON.stringify(selfTest(['golden-record']))", sandbox));
  if (res.some(l => l.startsWith('FAIL')) || !sandbox.GOLDEN_RECORD.games) {
    console.log(res.join('\n'));
    process.exit(1);
  }
  const file = path.join(root, 'tests/golden/replays.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const games = sandbox.GOLDEN_RECORD.games;
  const lines = a => '[\n' + a.map(x => '      ' + JSON.stringify(x)).join(',\n') + '\n    ]'; // one command per line: readable diffs
  const game = g =>
    '  {\n' +
    Object.entries(g)
      .map(([k, v]) => '    ' + JSON.stringify(k) + ': ' + (k === 'cmds' || k === 'ev' ? lines(v) : JSON.stringify(v)))
      .join(',\n') +
    '\n  }';
  fs.writeFileSync(file, '{"format": 1, "games": [\n' + games.map(game).join(',\n') + '\n]}\n');
  const pri = sandbox.GOLDEN_RECORD.priority; // {priority, passes, respond} after each command (one hash each, one game per line)
  fs.writeFileSync(
    path.join(root, 'tests/golden/priority.json'),
    '{"format": 1, "games": [\n' + pri.map(p => '  ' + JSON.stringify(p)).join(',\n') + '\n]}\n'
  );
  console.log(
    'recorded ' + games.length + ' games, ' + games.reduce((n, g) => n + g.cmds.length, 0) + ' commands -> ' + file
  );
  process.exit(0);
}
if (flag('--trace')) {
  sandbox.REPLAY = JSON.parse(fs.readFileSync(opt('--trace'), 'utf8'));
  const r = JSON.parse(
    vm.runInContext(
      `(() => { const bad = Replay.bad(REPLAY); if (bad) return JSON.stringify({ lines: ['not a replay: ' + bad] });
         const t = Replay.trace(REPLAY); return JSON.stringify({ lines: t.lines, problem: t.problem }); })()`,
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
      : 'replay ok: ' + file + ', ' + e.steps + ' commands in ' + r.ms + ' ms, end ' + e.hash) +
      (e.result ? '\nresult: ' + JSON.stringify(e.result) : '') +
      (r.meta && r.meta.problem ? '\nrecorded problem: ' + r.meta.problem : '')
  );
  process.exit(r.why ? 1 : 0);
}
if (flag('--fuzz')) sandbox.FUZZ = { games: +opt('--fuzz') || 100, seed: +opt('--seed') || 1 };
if (flag('--export')) {
  if (!sandbox.FUZZ) throw new Error('--export needs --fuzz=N');
  const dir = opt('--export');
  fs.mkdirSync(dir, { recursive: true });
  // replay files are written outside the vm (the vm has no fs)
  sandbox.FUZZ.each = g => {
    if (g.replay) fs.writeFileSync(path.join(dir, 'fuzz-seed' + g.seed + '.json'), JSON.stringify(g.replay) + '\n');
  };
}
sandbox.TEST_FILTER = only || (flag('--fuzz') ? 'engine-fuzz' : '');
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
