// engine-view.js - js/engine/view.js: what one seat may see (plain JSON for the UI). Hidden cards are stubs with ids that
// say nothing; decks are counts; a choice is shown only to its chooser. Checked on every step of fuzz games.
Tests.add('engine-view', () => {
  const { check, eq } = Tests.ctx;
  const g = Fuzz.game(5, { steps: 120 });
  check('view: fuzz game runs', g.ok, g.problem);
  const rep = g.replay,
    st = Replay.setup(rep);
  const STUB = ['hidden', 'id', 'owner', 'place', 'type'];
  // hidden = not visible to the seat in the board the view shows: at a question mid-resolution that is the preview (the spell's
  // steps so far, Stack.preview), where a look (Prisoner's Passing spell: its owner's top 2) has revealed cards to the seat
  const hiddenIds = (st, seat) =>
    Object.values(((st.choice && Stack.preview(st)) || st).objs)
      .filter(o => o.type === 'card' && !EngineView.visible(o, seat))
      .map(o => o.id);
  let leaks = [],
    stubs = [],
    counts = [],
    choices = [],
    plain = [],
    stable = [];
  const seen = [new Map(), new Map()]; // real id -> stub id, per seat
  for (let i = 0; i <= rep.cmds.length; i++) {
    for (const seat of [0, 1]) {
      const v = EngineView.see(st, seat),
        json = JSON.stringify(v);
      if (JSON.stringify(JSON.parse(json)) !== json) plain.push(i);
      for (const id of hiddenIds(st, seat)) if (json.includes('"' + id + '"')) leaks.push(i + ':' + seat + ':' + id);
      for (const o of Object.values(v.objs))
        if (o.hidden && Object.keys(o).sort().join() !== STUB.join()) stubs.push(i + ':' + o.id);
      for (const p of [0, 1])
        if (v.piles.hand[p].length !== st.hand[p].length || v.players[p].counts.deck !== st.deck[p].length)
          counts.push(i);
      if (st.choice && (st.choice.player === seat) === !!v.choice.waiting) choices.push(i + ':' + seat);
      st.hand[1 - seat].forEach((id, k) => {
        const s = v.piles.hand[1 - seat][k];
        if (seen[seat].has(id) && seen[seat].get(id) !== s) stable.push(i + ':' + id);
        seen[seat].set(id, s);
      });
    }
    if (i < rep.cmds.length) Turn.act(st, rep.cmds[i].p, rep.cmds[i].cmd);
  }
  eq('view: no hidden card id anywhere in a seat view', leaks.slice(0, 5), []);
  eq('view: hidden cards are bare stubs', stubs.slice(0, 5), []);
  eq('view: pile counts match the state', counts.slice(0, 5), []);
  eq('view: a choice in full only for its chooser', choices.slice(0, 5), []);
  eq('view: plain JSON', plain.slice(0, 5), []);
  eq('view: a hidden card keeps its stub id while hidden', stable.slice(0, 5), []);

  // ---- the start of a game: own hand with names and text, the foe's hand as stubs, seat-dependent stub ids
  const s0 = Replay.setup(rep),
    a = EngineView.see(s0, 0),
    b = EngineView.see(s0, 1);
  const own = a.piles.hand[0].map(id => a.objs[id]);
  check(
    'view: own hand has names and card text',
    own.length > 0 && own.every(o => o.name && typeof o.text === 'string' && !o.hidden)
  );
  check(
    'view: foe hand as stubs',
    a.piles.hand[1].every(id => a.objs[id].hidden)
  );
  check(
    'view: stub ids differ per seat',
    a.piles.hand[1].every(id => !b.piles.hand[1].includes(id))
  );
  eq('view: decks are counts, no deck list', [a.piles.deck, a.players[0].counts.deck], [undefined, s0.deck[0].length]);
  eq('view: other seat stops not shown', [!!a.players[0].stops, a.players[1].stops], [true, null]);
  const all = EngineView.see(s0, 0, { all: true });
  check(
    'view: all shows both hands and decks',
    all.piles.hand[1].every(id => !all.objs[id].hidden) && all.piles.deck[1].length === s0.deck[1].length
  );
  eq('view: turn and life', [a.turn.n, a.turn.step, a.players[0].life], [s0.turn.n, s0.turn.step, Damage.life(s0, 0)]);

  // ---- summons: live stats for mains, none when suppressed; stack objects with stack HP and targets
  const end = Replay.play(rep).state,
    ve = EngineView.see(end, 0, { all: true }),
    sums = Object.values(ve.objs).filter(o => o.type === 'summon');
  check(
    'view: main summons have hp, suppressed ones none',
    sums.every(o => (o.suppressed ? o.hp === null && o.power === null : typeof o.hp === 'number'))
  );

  // ---- actions: every listed command is legal; on a game where someone can act, someone has one
  let bad = [],
    none = [];
  const s2 = Replay.setup(rep);
  for (let i = 0; i < Math.min(40, rep.cmds.length); i++) {
    const both = [0, 1].map(p => EngineView.actions(s2, p));
    both.forEach((list, p) => list.forEach(cmd => Turn.why(s2, p, cmd) && bad.push(i + ':' + JSON.stringify(cmd))));
    if (!s2.choice && !s2.result && !both[0].length && !both[1].length) none.push(i);
    if (s2.choice && (both[0].length || both[1].length)) bad.push(i + ': actions during a choice');
    Turn.act(s2, rep.cmds[i].p, rep.cmds[i].cmd);
  }
  eq('view: actions are all legal', bad.slice(0, 5), []);
  eq('view: someone always has an action (no choice pending)', none, []);
});
