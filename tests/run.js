// run.js - headless rules tests (no THREE, no DOM).
// Usage: node tests/run.js [--json] [--only name,name] [--list] [path/to/extra-suite.js]
//   --only  run just the suites whose name equals / starts with one of the words (e.g. --only combat,stack)
//   --list  print the suite names and exit
//   --record-golden  re-record tests/golden/replays.json (after an intended rules or bot change; review the diff)
//   --fuzz=N [--seed=S]  run N fuzz games from seed S (default 1) instead of the few in every run (only the engine-fuzz suite)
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
for (const a of ['--only', '--fuzz', '--seed'])
  if (flag(a) && !args.find(x => x.startsWith(a + '='))) skip.add(args[args.indexOf(a) + 1]);
const testFile = args.find(a => !a.startsWith('--') && !skip.has(a));

// Every script shares one global scope, exactly like the browser.
const sandbox = {
  console: { log() {}, error: (...a) => console.error(...a), warn: (...a) => console.error(...a) },
  structuredClone,
  readRepoFile: f => fs.readFileSync(path.join(root, f), 'utf8'), // the shipped config files are tested too
};
if (flag('--record-golden')) sandbox.GOLDEN_RECORD = {};
vm.createContext(sandbox);
// The Sim modules and the test files load in the order index.html lists them (single source of truth).
const listed = re => [...fs.readFileSync(path.join(root, 'index.html'), 'utf8').matchAll(re)].map(m => m[1]);
const simFiles = listed(/<script src="(js\/sim\/[^"]+)">/g);
if (!simFiles.length) throw new Error('no js/sim/*.js scripts found in index.html');
const testFiles = testFile ? ['tests/harness.js', 'tests/fuzz.js', testFile, 'tests/selftest.js'] : listed(/<script src="(tests\/[^"]+)">/g);
if (!testFiles.length) throw new Error('no tests/*.js scripts found in index.html');
const scripts = [
  'js/core/camera-config.js', // the camera config (pure normalize)
  'js/content/card-api.js',
  ...simFiles,
  ...listed(/<script src="(js\/anim\/anim-logic\.js)">/g), // the pure 3D side view logic
  ...listed(/<script src="(js\/avatar\/avatar-logic\.js)">/g), // the pure avatar logic
  'js/log/narrate.js',
  'js/core/storage.js',
  'js/content/decks.js',
  'js/game/bot.js',
  'js/game/bot-match.js',
  'js/log/debuglog.js',
  'js/dev/node-catalog.js', // the dev Card Builder's catalog (pure data)
  ...listed(/<script src="(js\/engine\/[^"]+)">/g), // card engine v2 (Docs/ARCHITECTURE.md)
  ...testFiles,
].map(f => (path.isAbsolute(f) ? f : path.join(root, f)));
for (const f of scripts) vm.runInContext(fs.readFileSync(f, 'utf8'), sandbox, { filename: f });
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
if (flag('--fuzz')) sandbox.FUZZ = { games: +opt('--fuzz') || 100, seed: +opt('--seed') || 1 };
sandbox.TEST_FILTER = only || (flag('--fuzz') ? 'engine-fuzz' : '');
const out = JSON.parse(vm.runInContext('JSON.stringify(selfTest(TEST_FILTER))', sandbox));
console.log(flag('--json') ? JSON.stringify(out) : out.filter(str => !str.startsWith('PASS')).join('\n'));
process.exit(out.some(l => l.startsWith('FAIL')) ? 1 : 0);
