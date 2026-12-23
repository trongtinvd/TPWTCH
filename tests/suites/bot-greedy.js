// bot-greedy.js - B1, the greedy bot (owner 2026-12-22, project doc claude/BOT_B1_DESIGN.md, G1-G12, N1, N2, K1): set positions
// with the test hero (tests/avatar-kit.js) where one move is clearly best, what the bot may know (the foe's hidden cards and the
// game's random numbers never change a decision), determinism, answer sets, the weights file, the deadline, and a capped
// greedy-vs-random game that never gets stuck. The full greedy-vs-greedy game is its own command (node tests/run.js --bot-game).
Tests.add('bot-greedy', () => {
  const { eq, check } = Tests.ctx;
  const C = NodeCatalog;
  const me = ['player', 'me'],
    num = x => ['value', x];
  const card = (id, frame, more) => Object.assign(C.setFrame(C.emptyCard(), frame), { id, name: id }, more);
  const spell = (id, effect, cost) => {
    const c = card(id, 'spell', { spellHp: 0 });
    Object.assign(c.defaultSpell, { speed: 'Slow', effect, cost: cost || [] });
    return c;
  };
  const unit = (id, power, hp) => card(id, 'summonUnit', { summonPower: power, summonHp: hp });
  const pool = EngineLoader.load(
    Kit.pool([
      spell('filler', [['gainLife', me, num(0)]]),
      spell('heal', [['gainLife', me, num(6)]]),
      spell('finish', [['dealDamage', ['players', 'foe'], num(5), 'normal']], [['spendAP', me, num(1)]]),
      spell('zap', [
        ['dealDamage', ['target', 'me', ['summons', 'foe', 'main'], num(1), 'required'], num(3), 'normal'],
      ]),
      spell('shock', [['dealDamage', ['players', 'foe'], num(2), 'normal']]),
      unit('big', 4, 2),
      unit('small', 1, 2),
      unit('u3', 3, 3),
    ])
  );
  eq('fixture: loads', pool.errors, []);
  const none = { opp: {}, own: {} };
  // a game in player 1's main phase (the Value spell resolved: 1 action point), empty hands unless given
  function game(o) {
    o = o || {};
    const st = Board.newState(pool.cards, Kit.cfg(Object.assign({ stops: [none, none], hand: 0, seed: 3 }, o.cfg)));
    for (const p of [0, 1])
      for (const id of (o.decks && o.decks[p]) || Array(8).fill('filler')) Board.addCard(st, id, p, 'deck');
    Turn.begin(st);
    Kit.toMain(st);
    for (const p of [0, 1]) for (const id of (o.hands && o.hands[p]) || []) Board.addCard(st, id, p, 'hand');
    const ids = {};
    for (const [p, id, col] of o.board || []) {
      ids[id] = Board.summon(
        Engine.ctx({ state: st, controller: p }),
        id,
        p,
        p,
        Board.zoneKey(p, 'front', col),
        'main'
      );
      Kit.settle(st);
    }
    return { st, ids };
  }
  const bot = seed => GreedyBot.create({ seed: seed == null ? 5 : seed });
  const name = (st, id) => st.objs[id] && st.objs[id].cardId;
  const J = x => JSON.stringify(x);
  // the card count Fuzz.problems checks against (cards + summons that are cards)
  const count = st =>
    Object.values(st.objs).filter(o => o.type === 'card' || (o.type === 'summon' && !o.lesser)).length;
  // commands by card name (another deck or hand gives other object ids)
  const named = (st, list) => list.map(c => Object.assign({}, c, c.card ? { card: name(st, c.card) } : null));
  const decide = (seed, gm) => J(named(gm.st, bot(seed).choose(gm.st, 0).ranked));

  // ---- takes lethal (G4: a win beats everything)
  let g = game({ cfg: { life: 4 }, hands: [['heal', 'finish']] });
  let r = bot().choose(g.st, 0);
  eq('lethal: casts the finishing spell, not the heal', [r.cmd.t, name(g.st, r.cmd.card)], ['cast', 'finish']);
  eq('lethal: legal', Turn.why(g.st, 0, r.cmd), null);

  // ---- picks the better target, and answers its own target question from the plan
  g = game({
    hands: [['zap']],
    board: [
      [1, 'small', 0],
      [1, 'big', 1],
    ],
  });
  let b = bot();
  r = b.choose(g.st, 0);
  eq('target: casts the damage spell', [r.cmd.t, name(g.st, r.cmd.card)], ['cast', 'zap']);
  eq('target: sent', Turn.act(g.st, 0, r.cmd), null);
  check('target: the target question is the bot’s', !!g.st.choice && g.st.choice.player === 0);
  r = b.choose(g.st, 0);
  eq(
    'target: the bigger unit, from the plan (no new search)',
    [r.cmd.t, r.cmd.ids, !!r.planned],
    ['answer', [g.ids.big], true]
  );

  // ---- the Combat spell, then the attack (attack potential, G4)
  g = game({ board: [[0, 'u3', 2]] });
  b = bot();
  r = b.choose(g.st, 0);
  eq('combat: casts its Combat spell first', r.cmd, { t: 'activate', obj: 'player', i: 0 });
  Turn.act(g.st, 0, r.cmd);
  Kit.settle(g.st);
  r = b.choose(g.st, 0);
  eq('combat: then attacks with the unit', r.cmd, { t: 'attack', obj: g.ids.u3 });
  const before = Damage.life(g.st, 1);
  Turn.act(g.st, 0, r.cmd);
  Kit.settle(g.st);
  eq('combat: the foe lost 3 life', before - Damage.life(g.st, 1), 3);
  r = b.choose(g.st, 0);
  eq('combat: nothing left that helps: the Passing spell', r.cmd, { t: 'activate', obj: 'player', i: 1 });

  // ---- nothing helps: the Passing spell (a move is taken only if it beats doing nothing, G10)
  g = game({ hands: [['filler']] });
  r = bot().choose(g.st, 0);
  eq('passing: ends its turn when nothing beats doing nothing', r.cmd, { t: 'activate', obj: 'player', i: 1 });
  check('passing: legal', Turn.why(g.st, 0, r.cmd) === null);
  // with something on the stack it passes (doing nothing = a pass played out)
  g = game({ hands: [[], ['shock']] });
  Kit.endTurn(g.st, 0);
  const sh = g.st.hand[1][0];
  eq('respond: the foe casts a spell', Turn.act(g.st, 1, { t: 'cast', card: sh }), null);
  eq('respond: the bot holds priority with nothing to answer: it passes', bot().choose(g.st, 0).cmd, { t: 'pass' });

  // ---- what the bot may know (G1, K1): the foe's hidden cards, its own deck order and the game's random numbers change nothing
  const pos = o =>
    game(
      Object.assign(
        {
          hands: [
            ['zap', 'heal'],
            ['heal', 'shock', 'filler'],
          ],
          board: [
            [1, 'small', 0],
            [1, 'big', 1],
          ],
        },
        o
      )
    );
  const ref = decide(9, pos());
  eq(
    'hidden: other cards in the foe’s hand',
    decide(
      9,
      pos({
        hands: [
          ['zap', 'heal'],
          ['finish', 'filler', 'zap'],
        ],
      })
    ),
    ref
  );
  eq(
    'hidden: another foe deck and another own deck',
    decide(
      9,
      pos({
        decks: [
          ['shock', 'zap', 'filler', 'finish', 'heal'],
          ['zap', 'zap', 'finish', 'u3'],
        ],
      })
    ),
    ref
  );
  const other = pos();
  other.st.rng = (other.st.rng + 12345) >>> 0;
  eq('hidden: another random number state', decide(9, other), ref);
  g = pos();
  const eye = GreedyBot.eyeCopy(g.st, 0, Fuzz.rng(4));
  eq(
    'eye copy: same hand sizes, the bot’s own hand kept, every object in one place',
    [eye.hand[1].length, eye.hand[0], Fuzz.problems(eye, count(g.st))],
    [g.st.hand[1].length, g.st.hand[0], []]
  );
  // cards exiled face down (owner 2026-12-22): the foe's are hidden like its hand; they stay in exile, face down
  const down = pos().st;
  for (const p of [0, 1]) Board.move({ state: down, controller: p }, down.deck[p][0], 'exileFaceDown');
  const faces = new Set();
  for (let i = 0; i < 12; i++) {
    const e = GreedyBot.eyeCopy(down, 0, Fuzz.rng(i));
    eq(
      'eye copy: face-down exile keeps its place',
      e.exile.flat().map(x => e.objs[x].place),
      [
        { at: 'exile', down: true },
        { at: 'exile', down: true },
      ]
    );
    eq('eye copy: its own face-down card is the real one', e.exile[0], down.exile[0]);
    faces.add(e.exile[1][0]);
  }
  check('eye copy: the foe’s face-down card may be any hidden one', faces.size > 1);
  eq('eye copy: the real game is untouched', Fuzz.problems(g.st, count(g.st)), []);

  // ---- deterministic (G10): same game, same seed, same choices
  const keep = r => J([r.ranked, r.score, r.base, r.tried]);
  eq('determinism: two bots of one seed', keep(bot(2).choose(pos().st, 0)), keep(bot(2).choose(pos().st, 0)));

  // ---- answer sets (G6)
  const R = Fuzz.rng(1);
  eq('answers: 2 of 4 = 6 sets', GreedyBot.answerSets({ options: ['a', 'b', 'c', 'd'], n: 2, min: 2 }, R).length, 6);
  eq('answers: 0 to 1 of 2 = 3 sets (none, a, b)', GreedyBot.answerSets({ options: ['a', 'b'], n: 1, min: 0 }, R), [
    [],
    ['a'],
    ['b'],
  ]);
  eq(
    'answers: arranging 3 = 6 orders',
    GreedyBot.answerSets({ options: ['x', 'y', 'deck'], n: 3, min: 3, about: { kind: 'arrange' } }, R).length,
    6
  );
  const many = GreedyBot.answerSets({ options: 'abcdefghij'.split(''), n: 3, min: 3 }, R);
  eq('answers: 3 of 10 = 24 distinct random sets', [many.length, new Set(many.map(J)).size], [24, 24]);

  // ---- the weights file (G9): every weight, numbers only
  const file = JSON.parse(readRepoFile('godot/config/bots/greedy.json'));
  eq(
    'weights: the file holds the default weights',
    Object.keys(GreedyBot.WEIGHTS).map(k => file[k]),
    Object.values(GreedyBot.WEIGHTS)
  );
  eq('weights: setWeights keeps known numbers only', GreedyBot.setWeights({ win: 7, x: 1, hp: 'a' }).win, 7);
  eq('weights: back to the defaults', GreedyBot.setWeights(GreedyBot.WEIGHTS), Object.assign({}, GreedyBot.WEIGHTS));

  // ---- the deadline (N1): past it the best move so far, marked cut
  let clock = 0;
  const hasty = GreedyBot.create({ seed: 1, now: () => (clock += 4000) });
  g = pos();
  r = hasty.choose(g.st, 0);
  check('deadline: the decision was cut', r.cut === true);
  eq('deadline: still a legal command', r.cmd && Turn.why(g.st, 0, r.cmd), null);
  // thinking in slices gives the same decision as thinking at once
  const job = bot(2).think(pos().st, 0);
  let slices = 0;
  while (!job.step(0) && slices < 10000) slices++;
  eq('slices: same decision as at once', J(job.result.ranked), J(bot(2).choose(pos().st, 0).ranked));
  check('slices: it took several', slices > 1);

  // ---- a capped greedy-vs-random game never gets stuck
  const deck = ['u3', 'big', 'small', 'zap', 'shock', 'heal', 'finish', 'filler', 'u3', 'zap', 'big', 'shock'];
  const st = Board.newState(pool.cards, Kit.cfg({ hand: 3, seed: 11 }));
  for (const p of [0, 1]) for (const id of deck) Board.addCard(st, id, p, 'deck');
  Turn.begin(st);
  Turn.flow(st);
  const cards0 = count(st);
  const greedy = bot(3),
    rr = Fuzz.rng(8);
  let n = 0,
    stuck = null;
  for (; n < 150 && !st.result; n++) {
    const p = st.choice ? st.choice.player : st.turn.priority;
    if (p === 0) {
      const res = greedy.choose(st, 0);
      if (!res.ranked.some(cmd => !Turn.act(st, 0, cmd))) {
        stuck = 'greedy at ' + n;
        break;
      }
    } else {
      const list = rr.shuffle(Fuzz.candidates(st, 1, rr));
      if (!list.some(cmd => !Turn.act(st, 1, cmd))) {
        stuck = 'random at ' + n;
        break;
      }
    }
  }
  eq('game: greedy vs random never stuck (150 commands or the end)', stuck, null);
  eq('game: the state is sound', Fuzz.problems(st, cards0), []);
});

// ---- the bot's own later questions are searched, not answered with the first option (owner 2026-12-22, his replay seed 913295812:
// the bot refused every line that made Rulkallos because Kaleido-Heart is listed first)
Tests.add('bot-greedy-search', () => {
  const { eq, check } = Tests.ctx;
  const C = NodeCatalog,
    num = x => ['value', x],
    foes = ['summons', 'foe', 'main'],
    pick = ['pick', 'me', foes, num(1)];
  const card = (id, frame, more) => Object.assign(C.setFrame(C.emptyCard(), frame), { id, name: id }, more);
  const AP = [['spendAP', ['player', 'me'], num(1)]];
  const spell = (id, effect, cost) => {
    const c = card(id, 'spell', { spellHp: 0 });
    Object.assign(c.defaultSpell, { speed: 'Slow', effect, cost: cost || [] });
    return c;
  };
  const unit = (id, power, hp) => card(id, 'summonUnit', { summonPower: power, summonHp: hp });
  const none = { opp: {}, own: {} };
  const sum = (st, id, p, col) => {
    const x = Board.summon(Engine.ctx({ state: st, controller: p }), id, p, p, Board.zoneKey(p, 'front', col), 'main');
    Kit.settle(st);
    return x;
  };
  const start = (cards, decks) => {
    const st = Board.newState(cards, Kit.cfg({ stops: [none, none], hand: 0, seed: 3 }));
    for (const p of [0, 1])
      for (const id of (decks && decks[p]) || Array(6).fill('filler')) Board.addCard(st, id, p, 'deck');
    Turn.begin(st);
    Kit.toMain(st);
    return st;
  };
  // plays the bot's commands (the foe passes) until its turn's stack is empty again
  const settle = (st, b) => {
    for (let i = 0; i < 80 && (st.choice || st.stack.length || st.turn.window); i++) {
      const p = st.choice ? st.choice.player : st.turn.priority;
      const why = Turn.act(st, p, p === 0 ? b.choose(st, 0).cmd : { t: 'pass' });
      if (why) return why;
    }
    return null;
  };
  const pool = EngineLoader.load(
    Kit.pool([
      spell('filler', [['gainLife', ['player', 'me'], num(0)]]),
      // hitting the first unit listed (9 HP) is not worth the card and the action point, killing the others is
      spell('strike', [['dealDamage', pick, num(3), 'normal']], AP),
      spell(
        'volley',
        [
          ['dealDamage', ['players', 'me'], num(2), 'normal'],
          ['dealDamage', pick, num(3), 'normal'],
          ['dealDamage', pick, num(3), 'normal'],
        ],
        AP
      ),
      unit('tiny', 1, 9),
      unit('tiny2', 1, 9),
      unit('mid', 3, 2),
      unit('big', 5, 2),
    ])
  );
  eq('fixture: loads', pool.errors, []);
  // one question at resolution, the good answer listed second: casting is worth it only when the bot sees that answer
  let st = start(pool.cards);
  sum(st, 'tiny', 1, 0);
  const big = sum(st, 'big', 1, 1);
  Board.addCard(st, 'strike', 0, 'hand');
  let b = GreedyBot.create({ seed: 5 }),
    r = b.choose(st, 0);
  eq('one question: casts it for the answer listed second', r.cmd, { t: 'cast', card: st.hand[0][0] });
  eq('one question: plays on', [Turn.act(st, 0, r.cmd), settle(st, b)], [null, null]);
  check('one question: the big unit left the board', st.objs[big].place.at !== 'board');
  // two questions in a row, both good answers listed last
  st = start(pool.cards);
  sum(st, 'tiny', 1, 0);
  sum(st, 'tiny2', 1, 1);
  const two = [sum(st, 'mid', 1, 2), sum(st, 'big', 1, 3)];
  Board.addCard(st, 'volley', 0, 'hand');
  b = GreedyBot.create({ seed: 5 });
  r = b.choose(st, 0);
  eq('two questions: casts it', r.cmd.t, 'cast');
  eq('two questions: plays on', [Turn.act(st, 0, r.cmd), settle(st, b)], [null, null]);
  eq(
    'two questions: both good targets hit',
    two.map(x => st.objs[x].place.at !== 'board'),
    [true, true]
  );
  // the cap: never more endings than LIMITS.endings beyond one per move; same seed, same decision
  check('cap: endings counted', r.endings > r.tried && r.endings <= r.tried + GreedyBot.LIMITS.endings + 1);

  // the owner's case with the real cards: Reinoheart enters with Kitkallos on the board; Kaleido-Heart is first in the extra deck
  const real = EngineLoader.load(
    Kit.pool(EngineDecks.pool().source.concat([spell('filler', [['gainLife', ['player', 'me'], num(0)]])])),
    {
      types: EngineDecks.pool().types || [],
    }
  );
  eq('real cards: load', real.errors, []);
  st = start(real.cards, [['51_tearlaments_havnis', 'filler', 'filler', 'filler'], null]);
  const no = q => (q.options.includes('no') ? ['no'] : null); // the fixture's own enter triggers stay unused
  for (const id of ['55_tearlaments_kaleido_heart', '56_tearlaments_rulkallos']) Board.addCard(st, id, 0, 'extra');
  for (const [id, col] of [
    ['50_tearlaments_scheiren', 1],
    ['54_tearlaments_kitkallos', 2],
  ]) {
    Board.summon(Engine.ctx({ state: st, controller: 0 }), id, 0, 0, Board.zoneKey(0, 'front', col), 'main');
    Kit.settle(st, no);
  }
  Board.summon(
    Engine.ctx({ state: st, controller: 0 }),
    '53_tearlaments_reinoheart',
    0,
    0,
    Board.zoneKey(0, 'front', 0),
    'main'
  );
  Turn.flow(st);
  eq('Rulkallos: Reinoheart Calls asks', st.choice && [st.choice.player, st.choice.options], [0, ['yes', 'no']]);
  b = GreedyBot.create({ seed: 5 });
  eq('Rulkallos: the bot says yes', b.choose(st, 0).cmd, { t: 'answer', ids: ['yes'] });
  eq('Rulkallos: plays on', settle(st, b), null);
  const board = Object.values(st.zones)
    .filter(z => z.main)
    .map(z => st.objs[z.main].cardId)
    .sort();
  eq('Rulkallos: made with Kitkallos and Havnis, the others stay', board, [
    '50_tearlaments_scheiren',
    '53_tearlaments_reinoheart',
    '56_tearlaments_rulkallos',
  ]);
});

// ---- the bot's reasoning in the replay (owner 2026-12-22): rep.think, one note per bot decision
Tests.add('bot-greedy-think', () => {
  const { eq, check } = Tests.ctx;
  const full = EngineDecks.builtins()[0];
  const make = () =>
    EngineMatch.create({ mode: 'botbot', seed: 4, decks: [full, full], shuffle: true, bots: ['greedy', 'random'] });
  const h = make();
  EngineMatch.runBots(h, Fuzz.rng(1), 30, [EngineMatch.bot('greedy', 9), EngineMatch.bot('random', 10)]);
  const rep = h.replay(),
    T = rep.think || [];
  check('notes: the replay holds some', T.length > 0);
  eq('notes: only on the greedy seat’s commands', T.filter(t => rep.cmds[t.n].p !== 0 || t.p !== 0).length, 0);
  eq('notes: at most one per command', new Set(T.map(t => t.n)).size, T.length);
  const real = T.filter(t => t.top);
  check('notes: a decision between moves lists them', real.length > 0);
  eq(
    'notes: 2 to 6 options (the top 5 and the chosen one)',
    real.filter(t => t.top.length < 2 || t.top.length > 6).length,
    0
  );
  eq('notes: exactly one is the chosen one', real.filter(t => t.top.filter(o => o.chosen).length !== 1).length, 0);
  eq('notes: best first', real.filter(t => t.top.some((o, i) => i && o.v > t.top[i - 1].v)).length, 0);
  check(
    'notes: words, scores and the board',
    real.every(t => t.top.every(o => o.do && typeof o.v === 'number' && Array.isArray(o.then) && o.board.length === 2))
  );
  check('notes: no raw object ids', !/\b[ca]\d+\b|\bz[01][fb]\d\b|\bmode\d/.test(JSON.stringify(real)));
  // the game itself is the same with or without the notes
  eq('replay: checks', Replay.check(rep), null);
  const bare = JSON.parse(JSON.stringify(rep));
  delete bare.think;
  eq('replay: an older one without notes checks too', Replay.check(bare), null);
  // Take over / the viewer: a host at step k keeps the notes of the commands before k
  const k = T[Math.min(2, T.length - 1)].n;
  eq(
    'at(k): the notes before k',
    (EngineMatch.at(rep, k).rep.think || []).map(t => t.n),
    T.map(t => t.n).filter(n => n < k)
  );
  // the words of a note, for the viewer and --trace
  const lines = EngineMatch.thinkLines(real[0]);
  check('lines: a header and a line per option', lines.length > real[0].top.length && /^BOT/.test(lines[0]));
  check(
    'lines: the chosen one is marked',
    lines.some(l => l.startsWith('>'))
  );
  eq('lines: none for no note', EngineMatch.thinkLines(null), []);
  check(
    'trace: prints them',
    Replay.trace(rep, { note: i => EngineMatch.thinkLines(T.find(t => t.n === i)) })
      .lines.join('\n')
      .includes(lines[0])
  );
  // storage: a replay too big with its notes is saved without them rather than lost
  const set = Store.set;
  Store.set = (key, v) => (key.startsWith('tpw_erp_') && v.includes('"think"') ? false : set.call(Store, key, v));
  let e;
  try {
    e = EngineMatch.store.save(rep);
  } finally {
    Store.set = set;
  }
  check('store: saved without the notes when they do not fit', !!e && !EngineMatch.store.load(e.id).think);
  if (e) EngineMatch.store.remove(e.id);
  const e2 = EngineMatch.store.save(rep);
  eq('store: normally kept', EngineMatch.store.load(e2.id).think.length, T.length);
  EngineMatch.store.remove(e2.id);
});

// ---- the full greedy-vs-greedy game (G12): only with node tests/run.js --bot-game[=seed] (minutes, not in the normal run)
if (typeof BOT_GAME !== 'undefined')
  Tests.add('bot-game', () => {
    const { eq } = Tests.ctx;
    const d = EngineDecks.builtins()[0]; // Full Pool (the Bot vs Bot default)
    const seed = BOT_GAME.seed || 29;
    const host = EngineMatch.create({ mode: 'botbot', seed, decks: [d, d], shuffle: true, bots: ['greedy', 'greedy'] });
    const bots = [0, 1].map(p => EngineMatch.bot('greedy', seed * 2 + p + 1)); // as in the menu's games (notes in the replay)
    const t0 = Date.now(),
      stats = { decisions: 0, cut: 0, slowest: 0, planned: 0 };
    let stuck = null;
    while (host.waitingFor() != null && host.rep.cmds.length < (BOT_GAME.max || 1500)) {
      const p = host.waitingFor();
      if (!bots[p].send(host)) {
        stuck = 'seat ' + p + ' at command ' + host.rep.cmds.length;
        break;
      }
      const res = bots[p].last;
      stats.decisions++;
      if (res.cut) stats.cut++;
      if (res.planned) stats.planned++;
      stats.slowest = Math.max(stats.slowest, res.ms);
    }
    const st = host.state,
      ms = Date.now() - t0;
    console.error(
      'bot-game seed ' +
        seed +
        ': ' +
        host.rep.cmds.length +
        ' commands, turn ' +
        st.turn.n +
        ', result ' +
        JSON.stringify(st.result) +
        ', life ' +
        [0, 1].map(p => Damage.life(st, p)).join('/') +
        ', ' +
        Math.round(ms / 1000) +
        ' s (' +
        Math.round(ms / Math.max(1, stats.decisions)) +
        ' ms a decision, slowest ' +
        stats.slowest +
        ' ms, ' +
        stats.cut +
        ' cut by the deadline, ' +
        stats.planned +
        ' from plans), engine errors ' +
        host.errors.length
    );
    if (BOT_GAME.save) BOT_GAME.save(host.replay());
    eq('bot-game: never stuck', stuck, null);
    eq(
      'bot-game: no engine errors',
      host.errors.map(e => e.why),
      []
    );
  });

// ---- the greedy bot in the games (owner 2026-12-22, G8): EngineMatch.bot, the manager's greedy seat (slices, BOT_MS, the log),
// the replay records which bot played
Tests.add('bot-greedy-wiring', () => {
  const { eq, check } = Tests.ctx;
  const full = EngineDecks.builtins()[0];
  const host = EngineMatch.create({ mode: 'bot', seed: 4, decks: [full, full], shuffle: true, bots: [null, 'greedy'] });
  eq('match: the replay meta says which bot plays each seat', host.rep.meta.bots, [null, 'greedy']);
  const m = EngineManager.create({ host, bots: { 1: 'greedy' } }),
    rr = Fuzz.rng(3);
  let seen = 0;
  const logs = [];
  m.attach(1, text => logs.push(JSON.parse(text)));
  // seat 0 plays random commands until the bot is due, then the bot plays (several decisions)
  let numbers = 0,
    sent = 0,
    refused = 0;
  for (let i = 0; i < 400 && sent < 4 && !m.over(); i++) {
    if (!m.botDue()) {
      host.randomStep(host.waitingFor(), rr);
      continue;
    }
    seen++;
    eq('manager: a greedy seat starts at once (it thinks during BOT_MS)', m.botDelay(), 0);
    let r;
    for (let k = 0; k < 10000 && typeof (r = m.botStep()) === 'number'; k++) numbers++;
    if (r === true) sent++;
    else refused++;
  }
  check('manager: the bot was due', seen > 0);
  eq('manager: every greedy decision was sent', [sent > 0, refused], [true, 0]);
  check('manager: it answered "call again" while thinking / waiting', numbers > 0);
  const entries = logs.flatMap(x => x.log || []).filter(e => e.p === 1 && e.bot);
  check('log: the bot’s commands carry its decision', entries.length > 0);
  const words = LogWords.entry(entries[0], 1);
  check('log: worded at the debug level', /^BOT \(greedy\)/.test(words.debug[0]));
  // a random seat keeps the old delay
  const r2 = EngineManager.create({
    host: EngineMatch.create({ mode: 'bot', seed: 4, decks: [full, full] }),
    bots: [0, 1],
  });
  eq('manager: a random seat waits BOT_MS', r2.botDelay(), EngineManager.BOT_MS);
  // EngineMatch.bot / runBots with seats: a short greedy-vs-random game
  const h2 = EngineMatch.create({
    mode: 'botbot',
    seed: 6,
    decks: [full, full],
    shuffle: true,
    bots: ['greedy', 'random'],
  });
  const run = EngineMatch.runBots(h2, Fuzz.rng(1), 40, [EngineMatch.bot('greedy', 13), EngineMatch.bot('random', 14)]);
  eq(
    'runBots: greedy vs random plays on (40 commands or the end)',
    [run.stuck, run.steps >= 40 || run.done],
    [false, true]
  );
  const saved = EngineMatch.store.save(h2.replay());
  eq('store: the list entry keeps the bots', saved.bots, ['greedy', 'random']);
  EngineMatch.store.remove(saved.id);
});
