// engine-fuzz.js - card engine v2 fuzz harness (tests/fuzz.js, Docs/CARD_DATA.md "Fuzz test"): random cards from the implemented
// catalog nodes, seeded games of random legal commands. After every command: no throw, a legal command is never refused and always
// changes the game, every object is in exactly one place that matches its place field, card count kept, Summons only on the board /
// GY / exile, Lesser Summons only on the board, abilities / triggers / attacks only on the stack, integer life / HP / power / stack
// HP, a valid turn, nobody stuck (someone always has a legal command), no command slower than 2 s. At the end: plain JSON state,
// the same commands replay to the same game. Every run plays a few games; more: node tests/run.js --fuzz=500 [--seed=1].
// A failing seed replays alone: node tests/run.js --fuzz=1 --seed=N ; --export=DIR writes each game as a replay file (js/engine/replay.js)
Tests.add('engine-fuzz', () => {
  const { check } = Tests.ctx;
  const f = typeof FUZZ !== 'undefined' ? FUZZ : { games: 4, seed: 1 };
  // the generator: most random cards load (a generator that mostly makes broken cards tests nothing)
  const r = Fuzz.rng(f.seed),
    p = Fuzz.pool(r, 20);
  check('fuzz: a random pool loads', !p.errors.length, p.errors.slice(0, 3).join('; '));
  check(
    'fuzz: the validator refuses under half the random cards',
    p.stats.refused < 22,
    p.stats.refused + ' refused for 22 kept'
  );
  const out = Fuzz.run(f.games, f.seed, undefined, f.each);
  for (const g of out.failed) check('fuzz seed ' + g.seed + ' (step ' + g.steps + ')', false, g.problem.slice(0, 400));
  check(
    'fuzz: ' +
      out.games +
      ' games from seed ' +
      f.seed +
      ', ' +
      out.steps +
      ' commands, ' +
      out.ended +
      ' ended, ' +
      out.failed.length +
      ' failed',
    !out.failed.length
  );
});
