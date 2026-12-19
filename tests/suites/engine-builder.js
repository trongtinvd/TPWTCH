// engine-builder.js - the Card Builder's game (step 7 of claude/HANDOFF_card_ui.md): the dev command devAdd
// (js/engine/turn.js, only in a game made with cfg.dev), EngineHost.addCard (a builder card joins the game's cards and a hand, the
// game stays a replay), EngineManager.dev (both clients hear of it, the other seat without the card) and EngineMatch's cfg.dev.
Tests.add('engine-builder', () => {
  const { check, eq } = Tests.ctx;
  const src = id => JSON.parse(JSON.stringify(EngineCards.get(id)));
  const game = dev =>
    EngineMatch.create({
      mode: 'self',
      decks: [EngineDecks.builtins()[0], EngineDecks.builtins()[0]],
      shuffle: false,
      cfg: dev ? { dev: true } : {},
    });
  const handIds = (h, p) => h.state.hand[p].map(x => h.state.objs[x].cardId);
  // ---- the command
  const plain = game(false);
  eq('devAdd: refused outside a dev game', plain.send(0, { t: 'devAdd', cardId: '10_superbolt' }), 'dev');
  const h = game(true);
  eq('match: cfg.dev reaches the game', h.state.cfg.dev, true);
  eq('devAdd: an unknown card is refused', h.send(0, { t: 'devAdd', cardId: 'nope' }), 'card');
  eq('devAdd: a token is refused (never in a pile)', h.send(0, { t: 'devAdd', cardId: '27_vine_token' }), 'card');
  eq('devAdd: a missing field is refused', h.send(0, { t: 'devAdd' }), 'shape');
  const before = h.state.hand[1].length;
  eq('devAdd: either seat, not only the one with priority', h.send(1, { t: 'devAdd', cardId: '10_superbolt' }), null);
  eq(
    'devAdd: the card lands in that hand, last',
    [h.state.hand[1].length, handIds(h, 1).pop()],
    [before + 1, '10_superbolt']
  );
  const ex = h.state.extra[0].length;
  eq('devAdd: an extra deck unit goes to the extra deck', h.send(0, { t: 'devAdd', cardId: '34_widow_maker' }), null);
  eq('devAdd: ... and not to the hand', h.state.extra[0].length, ex + 1);
  // ---- the host: a builder card joins the cards
  const g = game(true),
    n0 = g.rep.cards.length;
  let r = g.addCard(0, src('4_archer'));
  eq(
    'host.addCard: an unchanged pool card keeps its id, no new card',
    [r.why, r.id, g.rep.cards.length],
    [null, '4_archer', n0]
  );
  const changed = Object.assign(src('4_archer'), { name: 'Archer Prime', summonPower: 9 });
  r = g.addCard(0, changed);
  eq('host.addCard: a changed pool card gets an id of its own', [r.why, r.id], [null, '4_archer_v2']);
  eq('host.addCard: ... the original stays as it was', g.state.pool['4_archer'].name, 'Archer');
  eq('host.addCard: ... and is in the hand', handIds(g, 0).pop(), '4_archer_v2');
  r = g.addCard(1, Object.assign(src('4_archer'), { name: 'Archer Prime', summonPower: 9 }));
  eq('host.addCard: the same changed card again reuses its id', r.id, '4_archer_v2');
  r = g.addCard(1, Object.assign(src('4_archer'), { name: 'Archer Max', summonPower: 8 }));
  eq('host.addCard: another change, the next id', r.id, '4_archer_v3');
  r = g.addCard(0, Object.assign(src('10_superbolt'), { id: '' }));
  check('host.addCard: a card without an id gets one', !r.why && /^\d+_superbolt$/.test(r.id) && !!g.state.pool[r.id]);
  const cmds = g.rep.cmds.length,
    bad = Object.assign(src('10_superbolt'), {
      id: 'x_bad',
      defaultSpell: { kind: 'default', effect: [['noSuchNode']] },
    });
  r = g.addCard(0, bad);
  check('host.addCard: a card that does not load is refused with the reason', !!r.why && !r.id);
  eq('host.addCard: ... nothing recorded, no card added', [g.rep.cmds.length, !!g.state.pool.x_bad], [cmds, false]);
  eq('host.addCard: a token card is refused', !!g.addCard(0, src('27_vine_token')).why, true);
  // seat views (before anything is played): the owner sees the card in hand, the other seat only stubs
  const v0 = g.view(0),
    v1 = g.view(1),
    sees = v => v.piles.hand[0].some(x => v.objs[x] && v.objs[x].cardId === '4_archer_v2');
  eq('view: the owner sees the builder card in hand, the other seat does not', [sees(v0), sees(v1)], [true, false]);
  eq('view: its text comes with the view', !!(v0.cards['4_archer_v2'] && v0.cards['4_archer_v2'].boxes.length), true);
  const fresh = game(true);
  // a menu game plays the avatar turn (decks without an avatar: Prisoner): the Value spell resolves first
  for (let i = 0; i < 10 && (fresh.state.stack.length || fresh.waitingFor() !== fresh.state.turn.player); i++)
    fresh.send(fresh.waitingFor(), { t: 'pass' });
  fresh.addCard(fresh.waitingFor(), Object.assign(src('10_superbolt'), { name: 'Megabolt' }));
  const mb = fresh.state.hand[fresh.waitingFor()].find(x => fresh.state.objs[x].cardId === '10_superbolt_v2');
  check(
    'host.addCard: the added card can be cast like any other',
    !!mb && fresh.actions(fresh.waitingFor()).some(c => c.t === 'cast' && c.card === mb)
  );
  // the game goes on and is still a replay (the builder cards are in it)
  const rng = Fuzz.rng(5);
  for (let i = 0; i < 60 && g.waitingFor() != null; i++) g.randomStep(g.waitingFor(), rng);
  const rep = JSON.parse(JSON.stringify(g.replay()));
  check(
    'host.addCard: the replay holds the builder cards',
    rep.cards.some(c => c.id === '4_archer_v2')
  );
  eq('host.addCard: the game replays to the same end', Replay.check(rep), null);
  // ---- the manager: both clients hear of it, the other seat without the card
  const m = EngineManager.create({ host: game(true) }),
    got = [[], []];
  [0, 1].forEach(s => m.attach(s, t => got[s].push(JSON.parse(t))));
  const w = m.dev(1, src('10_superbolt'));
  eq('manager.dev: done', w.why, null);
  eq('manager.dev: both seats are sent the new state', [got[0].length, got[1].length], [1, 1]);
  const own = got[1][0].log.pop().cmd,
    foe = got[0][0].log.pop().cmd;
  eq(
    'manager.dev: the owner log names the card',
    [own.t, own.cardId, own.name],
    ['devAdd', '10_superbolt', 'Superbolt']
  );
  eq('manager.dev: the other log does not', [foe.t, foe.cardId, foe.name], ['devAdd', undefined, undefined]);
  eq(
    'manager.dev: a refused add sends nothing',
    [m.dev(0, src('27_vine_token')).why != null, got[0].length],
    [true, 1]
  );
  eq(
    'client label: the log line',
    [EngineTableLogic.label({}, own), EngineTableLogic.label({}, foe)],
    ['Card Builder: added Superbolt to the hand', 'Card Builder: added a card']
  );
});
// the Character frame and "Use as P1's / P2's avatar" (owner 2026-12-19): the three fixed spells, the role spells going when the
// frame changes, and a builder game with the draft character as one seat's avatar (EngineMatch.create avatarCard)
Tests.add('engine-builder-character', () => {
  const { check, eq } = Tests.ctx;
  const C = NodeCatalog;
  const c = C.setFrame(C.emptyCard(), 'character');
  eq(
    'character: the three fixed spells',
    [c.trigger.map(s => [s.role, s.name, s.when, s.may]), c.activate.map(s => [s.role, s.name, s.speed, s.effect])],
    [
      [['value', 'Value spell', ['onTurnStart', ['player', 'me']], false]],
      [
        ['combat', 'Combat spell', 'Slow', []],
        ['passing', 'Passing spell', 'Slow', [['endTurn', ['player', 'me']]]],
      ],
    ]
  );
  C.setFrame(c, 'character');
  eq('character: setting it again adds none', [c.trigger.length, c.activate.length], [1, 2]);
  check(
    'character: a new one is not ready (empty Value and Combat effects)',
    C.notReady(C.exportCard(Object.assign(c, { id: 'x_hero', name: 'Hero' }))).length > 0
  );
  const away = C.setFrame(JSON.parse(JSON.stringify(c)), 'spell');
  eq('character: another frame drops the role spells', [away.trigger.length, away.activate.length], [0, 0]);
  // a complete character: Prisoner's spells under another name
  const hero = Object.assign(JSON.parse(JSON.stringify(EngineCards.get('92_prisoner'))), {
    id: 'cb_hero',
    name: 'Builder Hero',
    life: 13,
  });
  eq('character: a complete one is ready', C.notReady(C.exportCard(C.importCard(JSON.stringify(hero)))), []);
  const fp = EngineDecks.builtins()[0],
    make = av =>
      EngineMatch.create({ mode: 'self', decks: [fp, fp], shuffle: false, cfg: { dev: true }, avatarCard: av });
  const h = make({ seat: 1, card: hero });
  eq(
    'use as avatar: P2 plays the draft, P1 the deck’s avatar; the draft joined the game’s cards',
    [h.state.cfg.avatars, h.view(0).players[1].life, h.rep.cards.some(x => x.id === 'cb_hero')],
    [['92_prisoner', 'cb_hero'], 13, true]
  );
  eq(
    'use as avatar: the view names it, its life bar is its own life',
    [h.view(0).players[1].avatar.name, h.view(0).players[1].startLife],
    ['Builder Hero', 13]
  );
  const same = make({ seat: 0, card: JSON.parse(JSON.stringify(EngineCards.get('93_village_maiden'))) });
  eq('use as avatar: an unchanged card keeps its id', same.state.cfg.avatars[0], '93_village_maiden');
  const changed = make({
    seat: 0,
    card: Object.assign(JSON.parse(JSON.stringify(EngineCards.get('93_village_maiden'))), { life: 5 }),
  });
  eq(
    'use as avatar: a changed card plays under an id of its own',
    changed.state.cfg.avatars[0],
    '93_village_maiden_v2'
  );
  let why = null;
  try {
    make({ seat: 0, card: JSON.parse(JSON.stringify(EngineCards.get('3_zap'))) });
  } catch (e) {
    why = e.message;
  }
  eq('use as avatar: not a character: refused', why, 'the card is not a character');
});
