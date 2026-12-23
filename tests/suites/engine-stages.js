// engine-stages.js - stages (owner 2026-12-23): a stage is extra spells for the boss. A boss with the spells a, b, c fought on a stage
// has a, b, c, x, y, z. stages/<id>.json = {id, name, activate, trigger, passive}, joined to the boss's avatar before the game
// starts (EngineStages.join): the rules engine knows no stages.
Tests.add('engine-stages', () => {
  const { eq, check } = Tests.ctx;
  const none = { opp: {}, own: {} },
    fp = EngineDecks.builtins()[0],
    withAv = avatar => Object.assign({}, fp, { avatar });
  eq('the stage files load', [EngineStages.errors, EngineStages.list().map(s => s.id)], [[], ['1_test_stage']]);

  const num = (st, f, id) => Engine.ctx({ state: st, controller: 0 }).ev([f, ['$v', [id]]]);

  // ---- joining
  const stage = EngineStages.get('1_test_stage'),
    boss = EngineCards.get('92_prisoner'),
    both = EngineStages.join(boss, stage),
    names = c => ['activate', 'trigger', 'passive'].flatMap(l => (c[l] || []).map(s => s.name));
  eq('the boss has its own spells and the stage’s', names(both).sort(), names(boss).concat(names(stage)).sort());
  eq('still the same boss', [both.name, both.life, both.race], [boss.name, boss.life, boss.race]);
  check('an id of its own', both.id !== boss.id, both.id);
  eq('the boss itself is unchanged', EngineCards.get('92_prisoner'), boss);
  eq('it is a complete avatar', NodeCatalog.notReady(both), []);
  const refused = s => {
    EngineStages.set([{ file: s.id || 'x', stage: s }]);
    const out = EngineStages.errors;
    EngineStages.set([{ file: '1_test_stage', stage }]);
    return out;
  };
  check(
    'a stage with a Value spell is refused',
    /role/.test(refused({ id: 'x', name: 'X', trigger: boss.trigger })[0])
  );
  check('a stage without a name is refused', /name/.test(refused({ id: 'x', passive: [] })[0]));
  check(
    'a stage with a broken spell is refused',
    refused({ id: 'x', name: 'X', passive: [{ name: 'p', kind: 'passive', effect: [['nothingLikeThis']] }] }).length > 0
  );
  eq('... and the good one is back', EngineStages.list().length, 1);

  // ---- a game on it: the bot's seat gets the spells, the player's does not
  const game = (a0, a1, cfg) =>
    EngineMatch.create({
      mode: 'bot',
      seed: 3,
      decks: [withAv(a0), withAv(a1)],
      cfg: Object.assign({ stops: [none, none] }, cfg),
      stage: '1_test_stage',
    });
  for (const [a0, a1] of [
    ['93_village_maiden', '92_prisoner'],
    ['92_prisoner', '93_village_maiden'],
    ['92_prisoner', '92_prisoner'],
  ]) {
    const h = game(a0, a1),
      ids = h.state.cfg.avatars,
      tag = a1 + ' against ' + a0;
    eq(tag + ': only the boss changed', [ids[0], ids[1] === a1], [a0, false]);
    const st = h.state;
    Kit.settle(st);
    const mine = p => Object.values(st.objs).filter(o => o.place.at === 'board' && o.controller === p);
    eq(
      tag + ': x: two 0/3 walls in the boss’s front row once the first Value spell is on the stack',
      mine(1).map(o => [o.printed.name, st.objs[o.id].place.zone, num(st, 'power', o.id), num(st, 'hp', o.id)]),
      [
        ['Stone Wall', 'z1f1', 0, 3],
        ['Stone Wall', 'z1f3', 0, 3],
      ]
    );
    eq(tag + ': nothing for the player', mine(0).length, 0);
    eq(tag + ': the replay plays the same', Replay.play(JSON.parse(JSON.stringify(h.replay()))).problem || null, null);
  }
  const h = game('93_village_maiden', '92_prisoner'),
    st = h.state;
  Kit.toMain(st);
  const put = (id, p, row, col) =>
    Board.summon(Engine.ctx({ state: st, controller: p }), id, p, p, Board.zoneKey(p, row, col), 'main');
  // y
  const power = id => num(st, 'power', id),
    front = put('4_archer', 0, 'front', 0),
    foes = put('4_archer', 1, 'front', 0),
    printed = EngineCards.get('4_archer').summonPower;
  // (units stand in the front row only: RULES "Board")
  eq('y: -1 power for the player’s units, not for the boss’s', [front, foes].map(power), [printed - 1, printed]);
  // z
  const giants = () => Object.values(st.objs).filter(o => o.place.at === 'board' && o.printed.name === 'Stone Giant'),
    hit = n => {
      Engine.run(['dealDamage', ['player', 'foe'], ['value', n], 'normal'], { state: st, controller: 0 });
      Turn.flow(st);
      Kit.settle(st);
    };
  hit(9);
  eq('z: at 11 life: nothing yet', [Damage.life(st, 1), giants().length], [11, 0]);
  hit(1);
  eq(
    'z: at 10 life: a 5/5',
    giants().map(o => [o.controller, power(o.id), num(st, 'hp', o.id)]),
    [[1, 5, 5]]
  );
  hit(1);
  eq('z: only the first time', giants().length, 1);
  Kit.endTurn(st, st.turn.player);
  Kit.toMain(st);
  eq(
    'x: not again on a later turn',
    Object.values(st.objs).filter(o => o.printed && o.printed.name === 'Stone Wall').length,
    2
  );

  // ---- no stage: as before
  const plain = EngineMatch.create({ mode: 'bot', seed: 3, decks: [fp, fp], cfg: { stops: [none, none] } });
  eq(
    'without a stage nothing joins',
    [plain.state.cfg.avatars, plain.rep.meta.stage],
    [['92_prisoner', '92_prisoner'], undefined]
  );
  eq('the replay says which stage', h.rep.meta.stage, 'Test stage');
  let why = null;
  try {
    EngineMatch.create({ mode: 'bot', seed: 3, decks: [fp, fp], stage: 'no_such' });
  } catch (e) {
    why = e.message;
  }
  eq('an unknown stage is refused', why, 'no stage "no_such"');

  // ---- bots play it to the end
  const g = EngineMatch.create({
    mode: 'botbot',
    seed: 8,
    shuffle: true,
    decks: [withAv('93_village_maiden'), withAv('92_prisoner')],
    stage: '1_test_stage',
  });
  const r = EngineMatch.runBots(g, Fuzz.rng(8), 600);
  eq('random bots: no engine error, never stuck', [g.errors.length, !!r.stuck], [0, false]);
});
