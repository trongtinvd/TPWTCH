// turn.js - engine (Turn): the avatar turn (Docs/RULES.md "Turn and action points" [avatar update]), action points, priority and
// passes, stops (windows) and the turn order race. The only writer of st.turn, st.ap, st.stops and st.race.
// Steps: start -> main. The turn starts with the turn player's Value spell (a trigger on turnStart, put on the stack first), the main
// phase is the only phase, the Passing spell ends the turn (endTurn while it resolves). Action points come from spells; attacks are
// timed by attackSpeed (combat.js). A window (the stack-emptied stop) opens once the stack is empty, non-turn player first.
const Turn = (function () {
  // the stops (owner 2026-12-18 T6): the stack emptied (a window the engine opens) and the Value / Combat / Passing spell put on
  // the stack (the client stops when that spell is on the stack); default as the non-turn player: stack emptied and the Passing spell
  const STOPS = ['stackEmpty', 'value', 'combat', 'passing'];
  const STOPS_DEFAULT = [0, 1].map(() => ({ opp: { stackEmpty: true, passing: true }, own: {} }));
  // every game plays the avatar turn (owner 2026-12-19: the old turn with its draw step, combat phase and End turn is deleted). A
  // game whose cfg names no avatars (bare engine tests) gives its players no Value / Combat / Passing spell
  const RACE = ['distance', 'speed', 'acceleration'];
  const other = p => 1 - p;
  const clone = x => JSON.parse(JSON.stringify(x));
  function log(st, ev) {
    ev.seq = ++st.seq;
    st.events.push(Board.stamp(st, ev));
    st.ver++;
    return ev;
  }
  const emit = (st, ev) => Triggers.emit(st, ev); // events a trigger can see (turnStart: the Value spell's)

  // ---- action points: {id, turn, spent: null | {why, turn}}; spells give them (the Value spells), no cap, unspent ones stay
  const ap = (st, p) => st.ap[p].filter(x => !x.spent).length;
  function gainAP(st, p) {
    const x = { id: 'ap' + (st.ap[0].length + st.ap[1].length + 1), turn: st.turn.n, spent: null };
    st.ap[p].push(x);
    log(st, { type: 'apGained', player: p, ap: x.id });
  }
  // spends the oldest unspent point; 0 if none (cards may spend one on any turn, e.g. War Drum)
  function spendAP(st, p, why) {
    const x = st.ap[p].find(y => !y.spent);
    if (!x) return 0;
    x.spent = { why, turn: st.turn.n };
    log(st, { type: 'apSpent', player: p, ap: x.id, why });
    return 1;
  }

  // ---- the race (cfg.race = [{distance, speed, acceleration}, ..] base values; null = turns alternate). A player's stat folds
  // their `race` statuses in list order: {kind:'race', stat, amount} adds, {..., set} replaces
  function raceStat(st, race, p, k) {
    let v = race[p][k];
    for (const s of st.players[p].statuses)
      if (s.kind === 'race' && s.stat === k) v = s.set != null ? s.set : v + (s.amount || 0);
    return v;
  }
  const raceOf = (st, p) => (st.race ? Object.fromEntries(RACE.map(k => [k, raceStat(st, st.race, p, k)])) : null);
  // farthest ahead takes the turn; ties: greater speed, greater acceleration, the player who did not have the last turn, then
  // (only at the start, last = null) a seeded coin toss. The other player advances: distance += speed; speed += acceleration
  function pick(st, race, last, out) {
    let p = null;
    for (const k of RACE) {
      const a = raceStat(st, race, 0, k),
        b = raceStat(st, race, 1, k);
      if (a !== b) {
        p = a > b ? 0 : 1;
        break;
      }
    }
    if (p == null && last != null) p = other(last);
    else if (p == null) {
      p = Board.random(st) < 0.5 ? 0 : 1;
      if (out) log(st, { type: 'coinToss', winner: p });
    }
    const q = other(p),
      sp = raceStat(st, race, q, 'speed');
    race[q].distance += sp;
    race[q].speed += raceStat(st, race, q, 'acceleration');
    if (out)
      log(st, {
        type: 'raceAdvanced',
        player: q,
        by: sp,
        distance: raceStat(st, race, q, 'distance'),
        speed: raceStat(st, race, q, 'speed'),
      });
    return p;
  }
  const nextPlayer = (st, last) =>
    st.race ? pick(st, st.race, last, true) : last == null ? st.cfg.first : other(last);
  // the next n turns, the current one first: a projection on a copy of the race (no state change)
  function order(st, n) {
    const out = [{ turn: st.turn.n, player: st.turn.player }],
      race = st.race && clone(st.race);
    for (let i = 1, p = st.turn.player; i < n; i++)
      out.push({ turn: st.turn.n + i, player: (p = race ? pick(st, race, p, false) : other(p)) });
    return out;
  }

  // ---- steps and windows
  function step(st, s) {
    st.turn.step = s;
    log(st, { type: 'step', step: s, player: st.turn.player });
  }
  const due = (st, kind) => (st.turn.due = kind);
  function draw(st, p, n, as, how) {
    Board.fromTop({ state: st, controller: p }, p, n, 'hand', as, 'rule', how);
    if (as === 'draw') Damage.check(st); // an empty deck loses (whenCannotDraw)
  }
  // opens the due window if a player wants it: the non-turn player's opp stop first, else the turn player's own stop
  function openDue(st) {
    const t = st.turn,
      kind = t.due;
    t.due = null;
    if (!kind) return false;
    const foe = other(t.player),
      stage = st.stops[foe].opp[kind] ? 'foe' : st.stops[t.player].own[kind] ? 'turn' : null;
    if (!stage) return false;
    t.window = { kind, stage };
    t.priority = stage === 'foe' ? foe : t.player;
    t.passes = 0;
    log(st, { type: 'window', kind, stage });
    return true;
  }
  function closeWindow(st) {
    const w = st.turn.window;
    st.turn.window = null;
    st.turn.priority = st.turn.player;
    log(st, { type: 'windowClosed', kind: w.kind });
  }
  function startTurn(st, p) {
    const t = st.turn;
    Object.assign(t, { n: t.n + 1, player: p, priority: p, passes: 0 });
    step(st, 'start');
    // no point by rule: points come from spells; a debug rule draw first (cfg.drawPhase), then the turn start event (the Value
    // spell triggers on it and goes on the stack first: Stack.triggers)
    if (st.cfg.drawPhase > 0) draw(st, p, st.cfg.drawPhase, 'draw', 'step');
    emit(st, { type: 'turnStart', player: p });
  }
  // the avatar update: the Passing spell resolved with endTurn: the turn ends at once. Triggers it set off are dropped (too late),
  // statuses that end with the turn end, the next turn starts
  function endNow(st) {
    const t = st.turn;
    t.endNow = false;
    for (const x of st.pending || [])
      log(st, { type: 'triggerFailed', why: 'tooLate', self: x.self, index: x.index, spell: x.spell });
    st.pending = [];
    Board.expire(st, 'turnEnd');
    Board.expire(st, 'turnEnd:' + t.player); // until the end of that player's (next) turn
    log(st, { type: 'turnEnded', player: t.player });
    t.window = null;
    startTurn(st, nextPlayer(st, t.player));
  }
  // endTurn(who): only while that player's Passing spell resolves in their own turn (owner 2026-12-18); 1 if it will end the turn
  Dict.register('endTurn', (ctx, a) => {
    const st = ctx.state,
      t = st && st.turn,
      v = ctx.ev(a[0]),
      p = Array.isArray(v) ? v[0] : v,
      o = st && ctx.resolving != null ? st.objs[ctx.resolving] : null;
    if (!t || !o || o.role !== 'passing' || o.controller !== p || t.player !== p) return 0;
    t.endNow = true;
    return 1;
  });
  // runs steps that need nobody until a player must act. Waits while the stack has objects or a window is open. Pending triggers
  // go on the stack first, every time (a player would get priority, owner 2026-12-05; Stack.triggers may wait for a choice)
  const putTriggers = st => typeof Stack !== 'undefined' && Stack.triggers(st);
  function flow(st) {
    for (let guard = 0; guard < 1000; guard++) {
      if (st.choice || putTriggers(st)) return;
      const t = st.turn; // (read after the triggers: a choice step restores the state object by object)
      if (t.window || st.stack.length) return;
      if (openDue(st)) return;
      if (t.step === 'start')
        step(st, 'main'); // the main phase is the only phase (the Value spell resolved or none)
      else {
        t.priority = t.player; // main: the turn player acts
        return;
      }
    }
    throw new Error('Turn.flow: no player to act after 1000 steps');
  }

  // ---- begin: the defaults, opening hands (moved as deal: not drawn), the first player, turn 1
  function begin(st) {
    // the debug options (a rule draw per turn, the Draw action, owner 2026-12-18 R8) are off unless the game sets them
    const c = (st.cfg = Object.assign({ hand: 5, drawPhase: 0, drawAction: 0, first: 0, race: null }, st.cfg));
    st.stops = clone(c.stops || STOPS_DEFAULT);
    st.race = c.race ? clone(c.race) : null;
    // the avatars (owner 2026-12-18, cfg.avatars = [character id, character id]): each character's spells become its player's
    // (a spellsOf map that never ends), its life is the player's starting life unless the game gives one, its race stats are the
    // race unless the game turns it off (noRace) or gives its own
    const av = Array.isArray(c.avatars)
      ? c.avatars.map(id => st.pool[id]).filter(x => x && x.frame === 'character')
      : [];
    if (av.length === 2) {
      av.forEach((ch, p) => {
        Engine.run(
          ['addMap', ['$v', [p]], 'spellsOf', ['union', ['previousValue'], ['printedSpells', ch.id]], 'never'],
          {
            state: st,
            controller: p,
          }
        );
        if (c.life == null) st.players[p].life = ch.life;
      });
      if (!c.race && !c.noRace) st.race = av.map(ch => clone(ch.race));
    }
    st.ap = [[], []];
    st.turn = { n: 0, player: null, step: null, window: null, due: null, priority: null, passes: 0 };
    for (const p of [0, 1]) draw(st, p, c.hand, 'deal');
    startTurn(st, nextPlayer(st, null));
    flow(st);
    return st;
  }

  // ---- the stack (js/engine/stack.js): an object added = its controller's opponent gets priority (owner 2026-12-05); after a
  // resolve the turn player, or in an open window the player whose stage it is (the window stays open, owner 2026-12-05)
  function added(st, p) {
    st.turn.priority = other(p);
    st.turn.passes = 0;
  }
  function afterResolve(st) {
    const t = st.turn;
    if (t.endNow) return endNow(st);
    t.priority = t.window && t.window.stage === 'foe' ? other(t.player) : t.player;
    t.passes = 0;
    if (!st.stack.length && !t.window && !(st.pending && st.pending.length)) due(st, 'stackEmpty');
  }

  // ---- commands: why(st, p, cmd) = null when legal, else a reason; act does it (null) or changes nothing (the reason)
  // open game state for the turn player's own actions: no window, empty stack, their priority
  function openFor(st, p) {
    const t = st.turn;
    if (p !== t.player) return 'turn';
    if (t.window) return 'open';
    if (st.stack.length || t.priority !== p) return 'priority';
    return null;
  }
  // canCastSlow(player): could the player cast a Slow spell now (owner 2026-12-16, Gravekeeper's Trap: Fast for 1 AP, else 0 AP)?
  // Their main step, no window, their priority, an empty stack; the spell being cast (self, already on the stack) is not counted
  Dict.register('canCastSlow', (ctx, a) => {
    const st = ctx.state,
      t = st && st.turn,
      v = ctx.ev(a[0]),
      p = Array.isArray(v) ? v[0] : v;
    if (!t || p !== t.player || t.step !== 'main' || t.window || t.priority !== p) return 0;
    return st.stack.every(id => id === ctx.self) ? 1 : 0;
  });
  const CMD = {
    pass: {
      why: (st, p) => (p === st.turn.priority && (st.turn.window || st.stack.length) ? null : 'priority'),
      run(st, p) {
        const t = st.turn;
        log(st, { type: 'pass', player: p });
        if (st.stack.length) {
          t.passes++;
          if (t.passes < 2) return (t.priority = other(p));
          t.passes = 0;
          (Turn.resolver || (typeof Stack !== 'undefined' ? Stack.resolve : () => {}))(st); // resolve the top object (stack.js)
          if (!st.choice) afterResolve(st); // a pending choice: afterResolve runs once it is answered
          return;
        }
        // a window: foe stage -> turn stage when the turn player wants the same stop, else it closes
        if (t.window.stage === 'foe' && st.stops[t.player].own[t.window.kind]) {
          t.window.stage = 'turn';
          t.priority = t.player;
          log(st, { type: 'window', kind: t.window.kind, stage: 'turn' });
        } else closeWindow(st);
      },
    },
    // the Draw action: only a debug option (cfg.drawAction > 0), for 0 points (owner 2026-12-18 R8)
    draw: {
      why: (st, p) => (!(st.cfg.drawAction > 0) ? 'step' : openFor(st, p) || (st.turn.step !== 'main' ? 'step' : null)),
      run: (st, p) => draw(st, p, st.cfg.drawAction, 'draw', 'action'),
    },
    // a player's own stop, any time: role opp (as the non-turn player) / own (as the turn player)
    setStop: {
      fields: { role: 'string', kind: 'string', on: 'boolean' },
      why: (st, p, c) => (STOPS.includes(c.kind) && (c.role === 'opp' || c.role === 'own') ? null : 'stop'),
      run(st, p, c) {
        st.stops[p][c.role][c.kind] = c.on;
        st.ver++;
      },
    },
    // the end (RULES "Victory"): surrender / leave any time, the other player wins
    surrender: {
      why: st => (st.result ? 'over' : null),
      run: (st, p) => Board.decide(st, { winner: other(p), why: 'surrender' }),
    },
    leave: {
      why: st => (st.result ? 'over' : null),
      run: (st, p) => Board.decide(st, { winner: other(p), why: 'left' }),
    },
    // DEV ONLY (Card Builder, owner 2026-12-11 "Add to hand"): a card of the game's cards into player p's hand (an extra deck unit:
    // the extra deck), at any time, no event and no trigger; only in a game made with cfg.dev. The Builder's card joins the cards
    // first (EngineHost.addCard), so a replay of the game has it
    devAdd: {
      fields: { cardId: 'string' },
      why: (st, p, c) => (!st.cfg.dev ? 'dev' : !st.pool[c.cardId] || st.pool[c.cardId].token ? 'card' : null),
      run(st, p, c) {
        const x = st.pool[c.cardId],
          id = Board.addCard(st, c.cardId, p, x.frame === 'extraDeckUnit' ? 'extra' : 'hand');
        log(st, { type: 'devAdd', player: p, card: id });
      },
    },
    // both players continue = the same game goes on, the result stays what it is
    continue: {
      why: (st, p) => (!st.result ? 'result' : (st.goOn || []).includes(p) ? 'over' : null),
      run(st, p) {
        st.goOn = (st.goOn || []).concat(p);
        log(st, { type: 'continue', player: p });
      },
    },
  };
  // the game is decided and not continued by both players: nothing but continue is legal
  const over = st => !!st.result && (st.goOn || []).length < 2;
  // a request says everything it means (owner 2026-12-10): t, every field of its command, no other field, the right types
  const TYPES = {
    string: x => typeof x === 'string',
    boolean: x => typeof x === 'boolean',
    int: Number.isInteger,
    list: Array.isArray,
  };
  function shape(c, cmd) {
    const f = c.fields || {};
    return Object.keys(f).every(k => TYPES[f[k]](cmd[k])) && Object.keys(cmd).every(k => k === 't' || k in f);
  }
  const ANY_TIME = ['answer', 'cancel', 'back', 'setStop', 'surrender', 'leave', 'devAdd']; // legal kinds while a choice is pending
  function why(st, p, cmd) {
    if (!cmd || typeof cmd !== 'object' || !Object.prototype.hasOwnProperty.call(CMD, cmd.t)) return 'command';
    if (p !== 0 && p !== 1) return 'player';
    const c = CMD[cmd.t];
    if (!shape(c, cmd)) return 'shape';
    if (cmd.t !== 'continue' && over(st)) return 'over';
    if (st.choice && cmd.t !== 'continue' && !ANY_TIME.includes(cmd.t)) return 'choice'; // a pending choice first
    // asking changes nothing: working out targets and costs may use the seeded random generator (shuffled(..)), which would make
    // the game differ from its replay (fuzz seed 5, 2026-12-19). What is read again and again can't use it (NodeCatalog, RANDOM)
    const rng = st.rng;
    try {
      return c.why(st, p, cmd);
    } finally {
      st.rng = rng;
    }
  }
  function act(st, p, cmd) {
    const w = why(st, p, cmd);
    if (w) return w;
    // the replay step this command is (owner 2026-12-17: every event says which command it came from)
    const n = st.cmds || 0;
    st.cmdAt = n;
    try {
      CMD[cmd.t].run(st, p, cmd);
      if (!['surrender', 'leave', 'continue'].includes(cmd.t)) flow(st);
    } finally {
      st.cmdAt = null;
    }
    st.cmds = n + 1;
    return null;
  }
  // more commands (stack.js: cast, activate, answer, cancel): {fields: {name: type}, why, run}
  const command = (name, def) => (CMD[name] = def);
  return {
    STOPS,
    STOPS_DEFAULT,
    begin,
    act,
    why,
    over,
    ap,
    spendAP,
    gainAP,
    raceOf,
    order,
    flow,
    openFor,
    added,
    afterResolve,
    command,
    resolver: null,
  };
})();
