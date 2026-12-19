// engine-match.js - js/content/engine-decks.js (the new cards as a deck pool: editor entries, built-in decks, deck checks, deck
// lists for a game) and js/game/engine-match.js (the menu's games: Vs Self / Vs Bot / Bot vs Bot / replays).
Tests.add('engine-match', () => {
  const { check, eq } = Tests.ctx;
  const D = EngineDecks,
    M = EngineMatch;
  // ---- the pool
  const defs = D.defs(),
    ids = defs.map(d => d.id);
  eq(
    'decks: every built card is in the pool, tokens, capsules and characters are not',
    ids.length,
    EngineCards.ids().filter(id => {
      const c = D.pool().cards[id];
      return !c.token && !c.capsule && c.frame !== 'character'; // characters are avatars, never deck cards (2026-12-18)
    }).length
  );
  check('decks: no token in the pool (Drummer)', !ids.includes('19_drummer'));
  const archer = D.byId('4_archer'),
    zap = D.byId('3_zap'),
    charm = D.byId('6_charm');
  eq('decks: a unit entry', [archer.type, archer.atk, archer.hp, archer.timing], ['creature', 3, 2, 'Slow']);
  eq('decks: a spell entry', [zap.type, zap.hp, zap.timing], ['spell', 0, 'Quick']);
  eq('decks: an enchantment entry', [charm.type, charm.hp], ['enchantment', 5]);
  check(
    'decks: every entry has card text',
    defs.every(d => typeof d.text === 'string' && d.text.length > 0)
  );
  // ---- built-in decks and checks
  const full = D.builtins()[0];
  eq(
    'decks: Full Pool holds the whole pool (extra deck units in the extra deck)',
    [full.name, full.builtin, full.cards.length + full.extra.length],
    ['Full Pool', true, ids.length]
  );
  eq('decks: Full Pool is a legal deck', D.problem(full.cards, full.extra), null);
  eq(
    'decks: any size, even empty (owner 2026-12-14)',
    [D.problem(ids.slice(0, 3), []), D.problem([], [])],
    [null, null]
  );
  check('decks: singleton', /singleton/.test(D.problem(ids.slice(0, 10).concat(ids[0]), [])));
  check('decks: unknown card', /Unknown/.test(D.problem(ids.slice(0, 10).concat('nope'), [])));
  check('decks: a token cannot be put in a deck', /Unknown/.test(D.problem(ids.slice(0, 10).concat('19_drummer'), [])));
  check('decks: only extra deck units in the extra deck', /extra deck/.test(D.problem(ids.slice(0, 10), ['3_zap'])));
  // ---- deck lists for a game: in editor order (position 1 = the top: a draw takes deck[0])
  const deck = { cards: ['3_zap', '2_heal', '4_archer'], extra: [] };
  eq('decks: unshuffled list keeps the editor order', D.listFor(deck, null), ['3_zap', '2_heal', '4_archer']);
  const a = D.listFor({ cards: ids, extra: [] }, Fuzz.rng(5)),
    b = D.listFor({ cards: ids, extra: [] }, Fuzz.rng(5));
  eq('decks: a shuffle keeps the cards', a.slice().sort(), ids.slice().sort());
  eq('decks: same seed, same shuffle', a, b);
  check('decks: a shuffle changes the order', a.join() !== ids.join());
  // ---- a game from two decks
  const g = M.create({
    mode: 'bot',
    seed: 3,
    decks: [full, deck],
    names: ['Ann', 'Bob'],
    shuffle: false,
    cfg: { life: 15, hand: 2 },
  });
  eq(
    'match: settings reach the game; a new game asks questions with only one answer (owner 2026-12-15)',
    [g.state.cfg.life, g.state.cfg.hand, g.state.cfg.seed, g.state.cfg.askForced],
    [15, 2, 3, true]
  );
  const foe = 1 - g.state.turn.player; // the turn player has drawn in its draw phase too
  eq('match: opening hand of the player not on turn', g.state.hand[foe].length, 2);
  eq(
    'match: top of the deck drawn first (Zap, Heal)',
    g.state.hand[1].slice(0, 2).map(id => g.state.objs[id].cardId),
    ['3_zap', '2_heal']
  );
  eq('match: meta keeps mode and names', [g.rep.meta.kind, g.rep.meta.names], ['bot', ['Ann', 'Bob']]);
  eq('match: life', g.view(0).players[0].life, 15);
  eq('match: strike back on by default (no debug noStrikeBack)', !!g.state.cfg.noStrikeBack, false);
  // ---- bots play a whole game; the replay plays again to the same end
  // seed 29: a short game (2026-12-19, the avatar turn: bot games run about 18 ms a command and most take 250+ commands)
  const bb = M.create({ mode: 'botbot', seed: 29, decks: [full, full], shuffle: true });
  const run = M.runBots(bb, Fuzz.rng(29), 600);
  check('match: bot vs bot ends or hits the cap, never stuck', !run.stuck);
  eq('match: commands recorded', bb.rep.cmds.length, run.steps);
  const rep = bb.replay();
  eq('match: bot game replays to the same end', Replay.check(JSON.parse(JSON.stringify(rep))), null);
  eq(
    'match: same seed, same bot game',
    M.runBots(M.create({ mode: 'botbot', seed: 29, decks: [full, full], shuffle: true }), Fuzz.rng(29), 600).steps,
    run.steps
  );
  // ---- replay viewer: a host at any step of a replay
  const k = Math.min(25, rep.cmds.length),
    at = M.at(rep, k);
  eq('match: host at step k has k commands', at.rep.cmds.length, k);
  eq(
    'match: same state as playing k commands',
    Replay.hash(at.state),
    Replay.hash(Replay.play(rep, { upTo: k }).state)
  );
  eq('match: at keeps the meta', at.rep.meta.kind, 'botbot');
  // ---- replay store: newest kept, oldest dropped, read back whole
  M.store.clear();
  for (let i = 0; i < M.store.MAX + 2; i++)
    M.store.save(Object.assign({}, rep, { meta: Object.assign({}, rep.meta, { date: 1000 + i }) }));
  const list = M.store.list();
  eq('store: keeps the newest MAX', list.length, M.store.MAX);
  eq('store: newest first', list[0].date, 1000 + M.store.MAX + 1);
  eq('store: reads a replay back', Replay.check(M.store.load(list[0].id)), null);
  eq('store: the entry keeps the replay version (2: the avatar turn)', [list[0].version, Replay.VERSION], [2, 2]);
  M.store.remove(list[0].id);
  eq('store: remove', M.store.list().length, M.store.MAX - 1);
  // a replay of the old rules (version 1, owner 2026-12-19: the old turn is deleted) is refused with the reason
  const oldRep = Object.assign({}, rep, { version: 1 });
  check('replay: a version 1 replay is refused (made with the old rules)', /old rules/.test(Replay.bad(oldRep) || ''));
  check('replay: ... and does not play', /old rules/.test(Replay.check(oldRep) || ''));
  M.store.clear();
  eq(
    'store: an empty game is not saved',
    M.store.save(M.create({ mode: 'self', seed: 1, decks: [full, full] }).replay()),
    null
  );
});
