// turn.js - engine, stage 10a (Turn): turn steps, action points, priority and passes, stops (windows) and the turn order race
// (Docs/RULES.md "Turn and action points", owner rulings 2026-12-05). The only writer of st.turn, st.ap, st.stops and st.race.
// Steps: start -> draw -> main, then combat (optional, 1 action point, back to main) and end. A step that needs nobody runs on by
// itself (flow). A window (stop) is due when a step begins and opens once the stack is empty, non-turn player first. No deferred
// commands (owner 2026-12-05: the "main phase ended" stop is gone; combatStart and end cover it).
const Turn = (function () {
  const STOPS = [
    'turnStart',
    'drawn',
    'mainStart',
    'combatStart',
    'combatEnd',
    'stackEmpty',
    'end',
    'value',
    'combat',
    'passing',
  ];
  const STOPS_DEFAULT = [0, 1].map(() => ({ opp: { stackEmpty: true, end: true }, own: {} }));
  // the avatar update (owner 2026-12-18): stops on the Value / Combat / Passing spell (the client stops when that spell is on the
  // stack) and stack emptied; default as the non-turn player: stack emptied and the Passing spell
  const STOPS_AVATAR = [0, 1].map(() => ({ opp: { stackEmpty: true, passing: true }, own: {} }));
  // a game whose players both have avatars plays the new turn (st.avatarTurn); others play the old turn until they are moved over
  const avatarTurn = st => !!st.avatarTurn;
  const RACE = ['distance', 'speed', 'acceleration'];
  const other = p => 1 - p;
  const clone = x => JSON.parse(JSON.stringify(x));
  function log(st, ev) {
    ev.seq = ++st.seq;
    st.events.push(Board.stamp(st, ev));
    st.ver++;
    return ev;
  }
  const emit = (st, ev) => Triggers.emit(st, ev); // events a trigger can see (turnStart, turnEnd, combatStart, combatEnd)

  // ---- action points: {id, turn, spent: null | {why, turn}}; one at the start of your own turn, no cap, unspent ones stay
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
    Object.assign(t, { n: t.n + 1, player: p, combats: 0, ending: false, priority: p, passes: 0 });
    step(st, 'start');
    if (avatarTurn(st)) {
      // no point by rule: points come from spells; a debug rule draw first (cfg.drawPhase), then the turn start event (the Value
      // spell triggers on it and goes on the stack first: Stack.triggers)
      if (st.cfg.drawPhase > 0) draw(st, p, st.cfg.drawPhase, 'draw', 'step');
      emit(st, { type: 'turnStart', player: p });
      return;
    }
    gainAP(st, p);
    emit(st, { type: 'turnStart', player: p });
    due(st, 'turnStart');
  }
  // the avatar update: the Passing spell resolved with endTurn: the turn ends at once. Triggers it set off are dropped (too late),
  // statuses that end with the turn end, the next turn starts
  function endNow(st) {
    const t = st.turn;
    t.endNow = false;
    for (const x of st.pending || [])
      log(st, { type: 'triggerFailed', why: 'tooLate', self: x.self, index: x.index, spell: x.spell });
    st.pending = [];
    Board.expire(st, 'passingResolved');
    Board.expire(st, 'endOfTurn');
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
    if (!t || !avatarTurn(st) || !o || o.role !== 'passing' || o.controller !== p || t.player !== p) return 0;
    t.endNow = true;
    return 1;
  });
  function enterEnd(st) {
    step(st, 'end');
    emit(st, { type: 'turnEnd', player: st.turn.player });
    due(st, 'end');
  }
  function endCombat(st, ending) {
    st.turn.ending = ending;
    if (typeof Combat !== 'undefined') Combat.end(st); // attack counters (combat.js)
    Board.expire(st, 'combatEnd');
    step(st, 'combatEnded');
    emit(st, { type: 'combatEnd', player: st.turn.player });
    due(st, 'combatEnd');
  }
  // runs steps that need nobody until a player must act. Waits while the stack has objects or a window is open. Pending triggers
  // go on the stack first, every time (a player would get priority, owner 2026-12-05; Stack.triggers may wait for a choice)
  const putTriggers = st => typeof Stack !== 'undefined' && Stack.triggers(st);
  function flow(st) {
    for (let guard = 0; guard < 1000; guard++) {
      if (st.choice || putTriggers(st)) return;
      const t = st.turn; // (read after the triggers: a choice step restores the state object by object)
      if (t.window || st.stack.length) return;
      if (openDue(st)) return;
      if (t.step === 'start' && avatarTurn(st)) {
        step(st, 'main'); // no draw step: the main phase is the only phase
      } else if (t.step === 'start') {
        step(st, 'draw');
        draw(st, t.player, st.cfg.drawPhase, 'draw', 'step');
        due(st, 'drawn');
      } else if (t.step === 'draw') {
        step(st, 'main');
        due(st, 'mainStart');
      } else if (t.step === 'combatEnded') {
        if (t.ending) enterEnd(st);
        else {
          step(st, 'main');
          due(st, 'mainStart');
        }
      } else if (t.step === 'end') {
        // the old turn (games without avatars, until it is deleted) ends the avatar turn's until values here too (owner 2026-12-19)
        Board.expire(st, 'passingPut');
        Board.expire(st, 'passingResolved');
        Board.expire(st, 'endOfTurn');
        startTurn(st, nextPlayer(st, t.player));
      } else {
        t.priority = t.player; // main or combat: the turn player acts
        return;
      }
    }
    throw new Error('Turn.flow: no player to act after 1000 steps');
  }

  // ---- begin: the defaults, opening hands (moved as deal: not drawn), the first player, turn 1
  function begin(st) {
    const raw = Object.assign({}, st.cfg), // what the game itself set (the avatar turn has other defaults)
      c = (st.cfg = Object.assign({ hand: 5, drawPhase: 1, drawAction: 2, first: 0, race: null }, st.cfg));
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
        Engine.run(['addMap', ['$v', [p]], 'spellsOf', ['union', ['prev'], ['printedSpells', ch.id]], 'never'], {
          state: st,
          controller: p,
        });
        if (c.life == null) st.players[p].life = ch.life;
      });
      if (!c.race && !c.noRace) st.race = av.map(ch => clone(ch.race));
      st.avatarTurn = true;
      if (!c.stops) st.stops = clone(STOPS_AVATAR);
      // the debug options (a rule draw per turn, the Draw action) are off unless the game sets them (real games do not use them)
      c.drawPhase = raw.drawPhase != null ? raw.drawPhase : 0;
      c.drawAction = raw.drawAction != null ? raw.drawAction : 0;
    }
    st.ap = [[], []];
    st.turn = {
      n: 0,
      player: null,
      step: null,
      combats: 0,
      ending: false,
      window: null,
      due: null,
      priority: null,
      passes: 0,
    };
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
  // ---- combat rules (owner 2026-12-06): combatCost(player) = the action points the combat button costs (default 1);
  // enterCombat(player) = the player's turn enters a combat now, no cost (the button after paying, or an effect: Deep Sea Shark).
  // Only in that player's own turn, from main or right after a combat ended; 1 if a combat started
  const combatCost = (st, p) =>
    Math.max(0, Math.floor(Engine.num(Engine.call({ state: st, controller: p }, 'combatCost', [p]))));
  Dict.register('combatCost', () => 1);
  Dict.register('enterCombat', (ctx, a) => {
    const st = ctx.state,
      v = ctx.ev(a[0]),
      p = Array.isArray(v) ? v[0] : v,
      t = st && st.turn;
    if (!t || t.player !== p || (t.step !== 'main' && t.step !== 'combatEnded')) return 0;
    t.ending = false;
    t.combats++;
    step(st, 'combat');
    if (typeof Combat !== 'undefined') Combat.start(st, p); // attack counters (combat.js)
    emit(st, { type: 'combatStart', player: p });
    due(st, 'combatStart');
    return 1;
  });
  // combats(player): how many combats the player entered this turn (0 when it is not their turn)
  // turnStep(): the step the turn is in now (owner 2026-12-16, Gravekeeper's Trap: the normal draw = a draw in the draw step)
  Dict.register('turnStep', ctx => (ctx.state && ctx.state.turn && ctx.state.turn.step) || '');
  // slowTiming(player): could the player cast a Slow spell now (owner 2026-12-16, Gravekeeper's Trap: Fast for 1 AP, else 0 AP)?
  // Their main step, no window, their priority, an empty stack; the spell being cast (self, already on the stack) is not counted
  Dict.register('slowTiming', (ctx, a) => {
    const st = ctx.state,
      t = st && st.turn,
      v = ctx.ev(a[0]),
      p = Array.isArray(v) ? v[0] : v;
    if (!t || p !== t.player || t.step !== 'main' || t.window || t.priority !== p) return 0;
    return st.stack.every(id => id === ctx.self) ? 1 : 0;
  });
  Dict.register('combats', (ctx, a) => {
    const t = ctx.state && ctx.state.turn,
      v = ctx.ev(a[0]),
      p = Array.isArray(v) ? v[0] : v;
    return t && t.player === p ? t.combats : 0;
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
    // the avatar update: only a debug option (cfg.drawAction > 0), for 0 points
    draw: {
      why: (st, p) =>
        avatarTurn(st) && !(st.cfg.drawAction > 0)
          ? 'step'
          : openFor(st, p) || (st.turn.step !== 'main' ? 'step' : avatarTurn(st) || ap(st, p) ? null : 'ap'),
      run(st, p) {
        if (!avatarTurn(st)) spendAP(st, p, 'draw');
        draw(st, p, st.cfg.drawAction, 'draw', 'action');
      },
    },
    // the combat button: pay combatCost action points, then enterCombat (both rules a map can change; Deep Sea Shark maps the
    // foe's enterCombat to end the map itself: the points are spent, no combat, owner 2026-12-06)
    combat: {
      why: (st, p) =>
        avatarTurn(st)
          ? 'step'
          : openFor(st, p) || (st.turn.step !== 'main' ? 'step' : ap(st, p) >= combatCost(st, p) ? null : 'ap'),
      run(st, p) {
        for (let i = combatCost(st, p); i > 0; i--) spendAP(st, p, 'combat');
        const ctx = Engine.ctx({ state: st, controller: p });
        Dict.need(ctx.dict, 'enterCombat')(ctx, [['$v', p]]);
      },
    },
    endCombat: {
      why: (st, p) => (avatarTurn(st) ? 'step' : openFor(st, p) || (st.turn.step === 'combat' ? null : 'step')),
      run: st => endCombat(st, false),
    },
    endTurn: {
      why: (st, p) =>
        avatarTurn(st)
          ? 'step' // the Passing spell ends the turn (owner 2026-12-18)
          : openFor(st, p) || (st.turn.step === 'main' || st.turn.step === 'combat' ? null : 'step'),
      run: st => (st.turn.step === 'combat' ? endCombat(st, true) : enterEnd(st)),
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
    // asking changes nothing: a passive read on the way may use the seeded random generator (a power map whose set is
    // shuffled(..)), which would make the game differ from its replay (fuzz seed 5, 2026-12-19)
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
    STOPS_AVATAR,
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
    avatarTurn,
  };
})();
