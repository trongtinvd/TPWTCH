// engine-client-pick.js - the player's window (owner 2026-12-16): a pick / target list says whose pile a card is in (log words),
// puts the seat's own cards first.
Tests.add('engine-client-pick', () => {
  const { eq } = Tests.ctx;
  const n = x => ['value', x],
    me = ['player', 'me'];
  const filler = Object.assign(NodeCatalog.setFrame(NodeCatalog.emptyCard(), 'spell'), {
    id: 'filler',
    name: 'Filler',
    spellHp: 1,
  });
  filler.defaultSpell.effect = [['draw', me, n(1)]];
  const pool = EngineLoader.load([filler]);
  const none = { opp: {}, own: {} };
  const st = Board.newState(pool.cards, { stops: [none, none] });
  for (const p of [0, 1]) for (let i = 0; i < 12; i++) Board.addCard(st, 'filler', p, 'deck');
  Turn.begin(st);
  const C = EngineClient;

  // ---- whose pile, in the log's words; own cards first ----
  const mine = Board.addCard(st, 'filler', 0, 'gy'),
    theirs = Board.addCard(st, 'filler', 1, 'gy'),
    ex = Board.addCard(st, 'filler', 1, 'exile');
  const w = EngineView.see(st, 0);
  w.choice = { options: [theirs, mine, ex], about: {} };
  eq(
    'pick list: whose pile each card is in',
    [theirs, mine, ex].map(x => C.option(w, x).text),
    ["Filler (your foe's GY)", 'Filler (your GY)', "Filler (your foe's exile)"]
  );
  eq('pick list: the seat’s own cards first, the others in their order', C.mineFirst(w, [theirs, mine, ex]), [
    mine,
    theirs,
    ex,
  ]);
  const w1 = EngineView.see(st, 1);
  w1.choice = { options: [theirs, mine], about: {} };
  eq('pick list: the other seat sees it the other way', C.option(w1, theirs).text, 'Filler (your GY)');
  eq('pick list: options that are no cards go with the seat’s own (top)', C.mineFirst(w, ['yes', theirs, 'no']), [
    'yes',
    'no',
    theirs,
  ]);
});
