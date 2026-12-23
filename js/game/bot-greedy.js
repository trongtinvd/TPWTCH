// bot-greedy.js - B1, the greedy bot (owner 2026-12-22, project doc claude/BOT_B1_DESIGN.md). One step deep: every legal move is
// tried on a copy of the game, played until the stack is empty again (a play-out), and the result scored with a weight vector
// (config/bots/greedy.json); the best move wins only when it scores more than doing nothing. No engine changes: it reads the state
// like the host does and plays commands on copies (Stack.copy).
//   What the bot knows (G1): public information of both players and its own private information (its hand, its extra deck, deck
//   cards revealed to it). Every decision starts from a bot's-eye copy: its own deck order shuffled (cards it may see keep their
//   places), the foe's hidden hand and deck cards dealt again (same hand size), the seeded random generator replaced by the bot's
//   own (a play-out must not foresee a random result). Known leak, accepted (K1): the redeal reuses the foe's real cards, so the bot
//   knows which cards the foe has left, not where. Guessing hidden cards waits for later bots.
//   One step (G2): the bot's move plus its own answers to that move's questions (each answer set its own sequence, G6: all of them
//   up to 24, else 24 seeded random ones), then both players pass until the stack is empty, the turn ends or the game ends. In a
//   play-out the foe never responds and takes the first option of its questions (G3).
//   The bot's own questions in a play-out (owner 2026-12-22, replaces N2's "first option": it only ever saw Kaleido-Heart, listed
//   first, never Rulkallos): each move is played out once with the first options (or the answers the bot expected when it chose its
//   last move), then up to LIMITS.endings more endings per decision are tried, shared evenly by the moves, one other answer at a
//   time, from the best endings so far, zone picks last. A move scores as its best ending.
//   Thinking time (N1): a 10 s deadline per decision, then the best move found so far; thinking runs in slices (think() gives a job
//   the page steps) so the page stays responsive. Ties: the bot's seeded random generator (G10). Never cancel / back (G11).
const GreedyBot = (function () {
  // the score's weights (G4, owner 2026-12-22); config/bots/greedy.json holds the same numbers (the page loads it, setWeights)
  const WEIGHTS = Object.freeze({
    win: 1000, // the bot won (a loss counts -win)
    foeLifeLost: 3, // per point of life the foe has lost
    ownLife: 2, // per point of the bot's life
    summon: 1, // each main summon on the board (the foe's count against)
    power: 1, // per point of a main unit's power
    hp: 0.5, // per point of a main summon's HP
    hand: 1, // per card in the bot's hand
    ap: 0.5, // per action point held (the foe's count against)
    attack: 0.8, // per point of power of units holding an attack counter that could attack (the foe's count against)
    lasting: 1, // each lasting thing (G5 option c): a map a player put, a working passive of a main summon (the foe's count against)
  });
  const LIMITS = Object.freeze({
    deadlineMs: 10000, // a decision stops trying moves after this (N1)
    endings: 200, // more endings tried per decision, past the first one of each move (owner 2026-12-22)
    answerSets: 24, // answer sets tried per question and sequences per move (G6)
    playout: 200, // commands per play-out (a loop guard: loops are card bugs)
    depth: 6, // questions of one cast / activation expanded into sequences
    sliceMs: 40, // one slice of thinking (think().step)
  });
  let weights = Object.assign({}, WEIGHTS);
  // the weights from the config file (page start): unknown keys and non-numbers are left out; the defaults fill the rest
  function setWeights(w) {
    const out = Object.assign({}, WEIGHTS);
    for (const k of Object.keys(WEIGHTS)) if (w && typeof w[k] === 'number' && isFinite(w[k])) out[k] = w[k];
    weights = out;
    return out;
  }
  const load = url =>
    typeof fetch === 'function'
      ? fetch(url || 'godot/config/bots/greedy.json', { cache: 'no-cache' })
          .then(r => (r.ok ? r.json() : null))
          .then(j => j && setWeights(j))
          .catch(() => null)
      : Promise.resolve(null);

  // ---- running commands on copies: an engine error is a refusal (the move is left out), and one command may run cmdMs
  function act(s, p, cmd) {
    try {
      return Engine.timed(Engine.LIMITS.cmdMs, () => Turn.act(s, p, cmd));
    } catch (e) {
      return 'threw: ' + ((e && e.message) || e);
    }
  }

  // ---- the bot's-eye copy (G1, K1)
  function eyeCopy(st, p, rng) {
    const s = Stack.copy(st),
      q = 1 - p;
    const hiddenSlots = (pile, who) =>
      s[pile][who].map((id, i) => [i, id]).filter(([, id]) => !EngineView.visible(s.objs[id], p, false));
    // own deck: the cards the bot may not see change places among themselves
    const mine = hiddenSlots('deck', p),
      mixed = rng.shuffle(mine.map(([, id]) => id));
    mine.forEach(([i], k) => (s.deck[p][i] = mixed[k]));
    // the foe's hidden hand, deck and face-down exiled cards: pooled and dealt again into the same slots
    const slots = hiddenSlots('hand', q)
        .map(x => ['hand', x[0], x[1]])
        .concat(
          hiddenSlots('deck', q).map(x => ['deck', x[0], x[1]]),
          hiddenSlots('exile', q).map(x => ['exile', x[0], x[1]])
        ),
      dealt = rng.shuffle(slots.map(x => x[2]));
    slots.forEach(([pile, i], k) => {
      s[pile][q][i] = dealt[k];
      s.objs[dealt[k]].place = pile === 'exile' ? { at: pile, down: true } : { at: pile };
    });
    // the foe's secrets (owner 2026-12-22): the bot may not know where they are, so its copy has none
    if (s.secrets)
      for (const h of [...Object.values(s.objs), ...Object.values(s.zones), ...s.players])
        h.statuses = h.statuses.filter(x => Board.knows(st, x, p));
    s.rng = Math.floor(rng() * 4294967296) >>> 0; // the bot's own random numbers, not the game's future ones
    return s;
  }

  // ---- the score (G4): public facts of both players and the bot's own hand
  const run = (s, node) => {
    try {
      return Engine.num(Engine.run(node, { state: s }));
    } catch (e) {
      return 0;
    }
  };
  const canAttack = (s, id) => {
    try {
      return (
        Stats.hasStat(s, id, 'power') &&
        Engine.truthy(Dict.need(Stats.live(s), 'canAttack')(Engine.ctx({ state: s }), [['$v', id]]))
      );
    } catch (e) {
      return false;
    }
  };
  // the features, each "bot minus foe" unless the name says whose: {result, ownLife, foeLife, summons, hand, ap, attack, lasting}
  function features(s, p) {
    const q = 1 - p,
      f = { result: 0, ownLife: 0, foeLife: 0, summons: 0, hand: s.hand[p].length, ap: 0, attack: 0, lasting: 0 };
    const w = weights;
    if (s.result) f.result = s.result.winner === p ? 1 : s.result.winner === q ? -1 : 0;
    f.ownLife = Damage.life(s, p);
    f.foeLife = Damage.life(s, q);
    f.ap = Turn.ap(s, p) - Turn.ap(s, q);
    const sign = id => {
      let c;
      try {
        c = Board.ctl(s, id);
      } catch (e) {
        c = s.objs[id].owner;
      }
      return c === p ? 1 : -1;
    };
    for (const z of Object.values(s.zones)) {
      const id = z.main,
        o = id && s.objs[id];
      if (!o) continue;
      const k = sign(id);
      let v = w.summon;
      if (k > 0 || Targets.sees(s, id, p)) {
        const unit = Stats.hasStat(s, id, 'power'),
          power = unit ? run(s, ['power', ['$v', id]]) : 0;
        v += w.power * power + w.hp * Math.max(0, run(s, ['hp', ['$v', id]]));
        if (unit && power > 0 && run(s, ['counters', ['$v', [id]], ['string', 'attack']]) > 0 && canAttack(s, id))
          f.attack += k * power;
        f.lasting += k * Stats.workingPassives(s, o).length;
      }
      f.summons += k * v;
    }
    // maps a player put (on players, zones, and things the bot can see), counted for that player
    const maps = list => {
      for (const x of list || [])
        if (x.kind === 'map' && (x.controller === 0 || x.controller === 1)) f.lasting += x.controller === p ? 1 : -1;
    };
    s.players.forEach(pl => maps(pl.statuses));
    Object.values(s.zones).forEach(z => maps(z.statuses));
    for (const o of Object.values(s.objs))
      if (o.place.at === 'board' || o.place.at === 'stack' || (o.statuses && EngineView.visible(o, p, false)))
        if (o.place.at !== 'none') maps(o.statuses);
    return f;
  }
  function score(s, p) {
    const w = weights,
      f = features(s, p);
    return (
      w.win * f.result +
      w.ownLife * f.ownLife -
      w.foeLifeLost * f.foeLife +
      f.summons +
      w.hand * f.hand +
      w.ap * f.ap +
      w.attack * f.attack +
      w.lasting * f.lasting
    );
  }

  // ---- answer sets for a question (G6): every one up to cap, else cap distinct random ones. Ordered questions (the order of
  // triggers, arranging cards on the deck) answer with a sequence, the others with a set
  const ORDERED = ['order', 'arrange'];
  const ordered = c => !!(c.about && ORDERED.includes(c.about.kind));
  const choose = (m, k) => {
    let r = 1;
    for (let i = 0; i < k; i++) r = (r * (m - i)) / (i + 1);
    return r;
  };
  function answerSets(c, rng, cap) {
    cap = cap || LIMITS.answerSets;
    const opts = c.options || [],
      m = opts.length,
      hi = Math.min(c.n == null ? m : c.n, m),
      lo = Math.max(0, Math.min(c.min == null ? hi : c.min, hi)),
      ord = ordered(c);
    let total = 0;
    for (let k = lo; k <= hi; k++) total += ord ? choose(m, k) * fact(k) : choose(m, k);
    const out = [];
    if (total <= cap) {
      const walk = (start, used, acc, k) => {
        if (acc.length === k) return void out.push(acc.slice());
        for (let i = ord ? 0 : start; i < m; i++) {
          if (used[i]) continue;
          used[i] = true;
          acc.push(opts[i]);
          walk(i + 1, used, acc, k);
          acc.pop();
          used[i] = false;
        }
      };
      for (let k = lo; k <= hi; k++) walk(0, [], [], k);
      return out;
    }
    const seen = new Set();
    for (let tries = 0; out.length < cap && tries < cap * 20; tries++) {
      const k = rng.int(lo, hi);
      let pick = rng.shuffle(opts).slice(0, k);
      if (!ord) pick = pick.sort((a, b) => opts.indexOf(a) - opts.indexOf(b));
      const key = JSON.stringify(pick);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(pick);
    }
    return out;
  }
  function fact(k) {
    let r = 1;
    for (let i = 2; i <= k; i++) r *= i;
    return r;
  }
  // the first option (G3, N2): an ordered question keeps the given order with everything in it, the others take the fewest picks
  // (at least one). Then single options, then none, for a first one the engine refuses
  function defaults(c) {
    const opts = c.options || [],
      hi = Math.min(c.n == null ? opts.length : c.n, opts.length),
      lo = Math.max(0, Math.min(c.min == null ? hi : c.min, hi));
    const out = [ordered(c) ? opts.slice(0, hi) : opts.slice(0, Math.min(hi, Math.max(lo, 1)))];
    if (lo <= 1) opts.forEach(x => out.push([x]));
    if (lo === 0) out.push([]);
    return out;
  }

  // ---- words for the reasoning notes (owner 2026-12-22): names as the players know them, never ids
  const said = (s, c, ids) => EngineNarrate.answerWords(s, c, ids, c.player, null).replace(/^P\d /, '');
  function told(s, p, cmd) {
    const W = EngineNarrate.words(s, null);
    if (cmd.t === 'answer') return said(s, s.choice, cmd.ids);
    if (cmd.t === 'cast') return 'cast ' + W.name(cmd.card);
    if (cmd.t === 'attack') return 'attack with ' + W.name(cmd.obj);
    if (cmd.t !== 'activate') return cmd.t;
    const own = cmd.obj === 'player',
      a = Stats.spellsOf(s, own ? s.players[p] : s.objs[cmd.obj], 'activate')[cmd.i],
      n = (a && a.sp.name) || 'ability';
    return own ? 'use the ' + n : 'activate ' + W.name(cmd.obj) + ': ' + n;
  }
  // the main summons of a board as text, [player 1's, player 2's]: "Tearlaments Rulkallos 5/4"
  const boardOf = s =>
    [0, 1].map(p =>
      Object.values(s.zones)
        .filter(z => z.main && s.objs[z.main] && Board.ctl(s, z.main) === p)
        .map(z => {
          const id = z.main,
            hp = run(s, ['hp', ['$v', id]]);
          return (
            EngineNarrate.words(s, null).name(id) +
            ' ' +
            (Stats.hasStat(s, id, 'power') ? run(s, ['power', ['$v', id]]) + '/' : 'HP ') +
            hp
          );
        })
    );
  // an expected answer without the spell that asks it (the note lists them in order): "picks Havnis for Merrli: Fusion" -> "picks Havnis"
  const brief = t => (/^picks material/.test(t) || !t.includes(' for ') ? t : t.slice(0, t.lastIndexOf(' for ')));
  const NOTED = 5; // options kept in a note (plus the chosen one when it is not among them)
  // a decision as plain data for the replay: {base: the score of doing nothing (null at a question), ms, moves, endings, capped, cut,
  // top: [{do, v, then: the answers it expects to give later, life, hand, board, chosen?}], best first}. null: nothing to decide
  function note(out, chosen, base, p, ms) {
    if (out.moves.length < 2 || !chosen) return null;
    const round = x => Math.round(x * 10) / 10,
      all = out.moves.slice().sort((a, b) => b.end.v - a.end.v || (b === chosen) - (a === chosen)),
      top = all.filter((m, i) => i < NOTED || m === chosen);
    return {
      base: base == null ? null : round(base),
      ms,
      moves: out.moves.length,
      endings: out.endings,
      capped: out.capped,
      cut: out.cut,
      top: top.map(m =>
        Object.assign(
          {
            do: m.seq.map(x => x.text).join(', '),
            v: round(m.end.v),
            then: m.end.line.map(x => brief(x.text)),
            life: [0, 1].map(q => Damage.life(m.end.s, q)),
            hand: m.end.s.hand[p].length,
            board: boardOf(m.end.s),
          },
          m === chosen ? { chosen: true } : null
        )
      ),
    };
  }

  // ---- a play-out: both players pass until the stack is empty again, the turn ends or the game ends. The foe's questions take the
  // first option; the bot's own take the expected answer (hint: sig -> ids) or the first option, and every other answer is kept on
  // m.open to be tried later. A generator (it yields after each command); changes s; returns {v, s, line: the bot's answers}
  const ZONE = /^z[01][fb]\d$/;
  function* playout(s, m, line, from, search) {
    const { p, turn, rng, hint } = search,
      opened = [];
    let i = from;
    for (; i < LIMITS.playout; i++) {
      if (s.result || s.turn.n !== turn) break;
      if (s.choice) {
        const c = s.choice,
          own = c.player === p,
          key = own ? sig(c) : null,
          tries = (own && hint && hint.has(key) ? [hint.get(key)] : []).concat(defaults(c)),
          sets = own ? answerSets(c, rng) : [],
          base = sets.length > 1 ? Stack.copy(s) : null;
        const ids = tries.find(x => !act(s, c.player, { t: 'answer', ids: x }));
        yield;
        if (!ids) break; // nothing answers: leave it
        if (base) {
          const took = JSON.stringify(ids),
            zone = c.options.every(x => ZONE.test(x));
          for (const x of sets)
            if (JSON.stringify(x) !== took) opened.push({ s: base, ids: x, key, line, i: i + 1, zone, v: 0 });
        }
        if (own) line = line.concat([{ key, ids, text: said(s, c, ids) }]);
      } else if (s.stack.length || s.turn.window) {
        const why = act(s, s.turn.priority, { t: 'pass' });
        yield;
        if (why) break;
      } else break;
    }
    const v = score(s, p);
    for (const o of opened) {
      o.v = v;
      m.open.push(o);
    }
    if (!m.end || v > m.end.v) m.end = { v, line, s };
  }
  // the next answer to try for a move: zone picks last, then the one branching off the best ending, then the oldest
  function nextOpen(m) {
    let k = 0;
    const better = (a, b) => (a.zone !== b.zone ? b.zone : a.v > b.v);
    for (let j = 1; j < m.open.length; j++) if (better(m.open[j], m.open[k])) k = j;
    return m.open.splice(k, 1)[0];
  }
  // the other endings (LIMITS.endings), one more per move in turn until none is left; a refused answer costs nothing
  function* deepen(search, out) {
    if (out.moves.length < 2) return; // one legal move: nothing to compare, so no reason to think longer
    let left = LIMITS.endings;
    for (let live = out.moves; left > 0 && (live = live.filter(m => m.open.length)).length;)
      for (const m of live) {
        while (left > 0 && m.open.length) {
          const o = nextOpen(m),
            s = Stack.copy(o.s);
          const why = act(s, search.p, { t: 'answer', ids: o.ids });
          yield;
          if (why) continue;
          left--;
          out.endings++;
          yield* playout(
            s,
            m,
            o.line.concat([{ key: o.key, ids: o.ids, text: said(o.s, o.s.choice, o.ids) }]),
            o.i,
            search
          );
          break;
        }
      }
    out.capped = out.moves.some(m => m.open.length);
  }
  // a question about the bot's own move (a cast / activation still being put on the stack: its targets, costs, modes)
  const ownStep = (s, p) => !!s.choice && s.choice.player === p && Stack.canCancel(s);
  // what a question looks like (the plan matches the real game's question against the one it expected)
  const sig = c =>
    JSON.stringify([c.player, (c.options || []).slice().sort(), c.n, c.min, (c.about && c.about.kind) || null]);

  // ---- the moves at priority (the random bot's list, Fuzz.candidates; the commands an engine refuses are left out later), in the
  // order they are tried when the deadline cuts a decision: pass, the Passing spell, attacks, casts, activates
  function moves(s, p, rng) {
    const role = cmd => {
      if (cmd.t !== 'activate' || cmd.obj !== 'player') return null;
      const a = Stats.spellsOf(s, s.players[p], 'activate')[cmd.i];
      return (a && a.sp.role) || null;
    };
    const rank = cmd =>
      cmd.t === 'pass' ? 0 : role(cmd) === 'passing' ? 1 : cmd.t === 'attack' ? 2 : cmd.t === 'activate' ? 4 : 3;
    return Fuzz.candidates(s, p, rng)
      .map((cmd, i) => ({ cmd, i, r: rank(cmd), role: role(cmd) }))
      .sort((a, b) => a.r - b.r || a.i - b.i);
  }

  // ---- one decision as a generator: it yields after each command tried on a copy (the job steps it in slices and may stop it at
  // the deadline). out.moves is filled as it goes: {seq: the move and its own answers, kind, end: its best ending {v, line}, open:
  // the answers not tried yet}. First every move once, then the other endings (deepen)
  function* search(st, p, rng, hint, out) {
    const eye = eyeCopy(st, p, rng),
      ctx = { p, turn: eye.turn.n, rng, hint };
    out.base = eye.choice ? null : score(eye, p);
    function* first(seq, s, kind) {
      const m = { seq, kind, end: null, open: [] };
      yield* playout(s, m, [], 0, ctx);
      out.moves.push(m);
      out.endings++;
      yield;
    }
    // a question asked of the bot now (case B): each answer set, played out
    if (eye.choice) {
      if (eye.choice.player !== p) return;
      for (const ids of answerSets(eye.choice, rng)) {
        const s = Stack.copy(eye),
          cmd = { t: 'answer', ids };
        const why = act(s, p, cmd);
        yield;
        if (!why) yield* first([{ cmd, text: told(eye, p, cmd) }], s, 'answer');
      }
      yield* deepen(ctx, out);
      return;
    }
    // doing nothing: a pass played out when the bot may pass, else the game as it is (its own main phase, empty stack: out.base)
    for (const m of moves(eye, p, rng)) {
      // the move and its own questions: one sequence per answer set (at most answerSets per move), each step tried on a copy
      let front = [{ s: eye, seq: [] }],
        start = true;
      for (let d = 0; d <= LIMITS.depth && front.length; d++) {
        const next = [],
          done = [];
        for (const f of front) {
          if (!start && !ownStep(f.s, p)) {
            done.push(f);
            continue;
          }
          const steps = start ? [m.cmd] : answerSets(f.s.choice, rng).map(ids => ({ t: 'answer', ids }));
          for (const cmd of steps) {
            const s = Stack.copy(f.s),
              asked = start ? null : sig(f.s.choice);
            const why = act(s, p, cmd);
            yield;
            if (!why) next.push({ s, seq: f.seq.concat([{ cmd, asked, text: told(f.s, p, cmd) }]) });
          }
        }
        start = false;
        front = done.concat(next.length > LIMITS.answerSets ? rng.shuffle(next).slice(0, LIMITS.answerSets) : next);
        if (!next.length) break;
      }
      for (const f of front) if (f.seq.length) yield* first(f.seq, f.s, m.role || m.cmd.t);
    }
    yield* deepen(ctx, out);
  }

  // ---- a bot: think(st, p) gives a job ({step(ms), done, result}); choose(st, p) thinks to the end (tests, headless games).
  // result = {cmd, ranked: commands best first (the host tries the next one when the engine refuses), ms, tried: moves, endings:
  // play-outs, capped: endings left untried, cut: stopped at the deadline}
  // o: {seed, weights?, now?: the clock (tests), deadlineMs?}
  function create(o) {
    o = o || {};
    const rng = Fuzz.rng(Math.imul((o.seed == null ? 1 : o.seed) | 0, 2654435761 | 0) >>> 0),
      now = o.now || (() => Date.now()),
      deadline = o.deadlineMs == null ? LIMITS.deadlineMs : o.deadlineMs;
    let hint = null; // the answers the bot expects to give later for its last move (sig -> ids), tried first by the next decision
    let plan = null; // {at: the command count, rest: [{cmd, asked}]} the answers still to give for the move being made
    function fromPlan(st, p) {
      if (!plan || !st.choice || st.choice.player !== p || plan.at !== (st.cmds || 0) || !plan.rest.length) return null;
      const next = plan.rest[0];
      if (next.asked !== sig(st.choice)) return (plan = null);
      plan = { at: (st.cmds || 0) + 1, rest: plan.rest.slice(1) };
      return next.cmd;
    }
    function finish(st, p, out, t0) {
      const ms = now() - t0;
      // the best move by its best ending (doing nothing, a pass, is not one of them); equal scores: the seeded generator picks
      const pass = out.moves.find(m => m.kind === 'pass'),
        passing = out.moves.find(m => m.kind === 'passing'),
        others = out.moves.filter(m => m !== pass),
        base = pass ? pass.end.v : out.base,
        top = Math.max(...others.map(m => m.end.v)),
        ties = others.filter(m => m.end.v === top),
        best = ties.length > 1 ? ties[rng.int(0, ties.length - 1)] : ties[0];
      const chosen = st.choice ? best : best && best.end.v > base ? best : pass || passing || best,
        seq = chosen && chosen.seq;
      hint = chosen ? new Map(chosen.end.line.map(x => [x.key, x.ids])) : null;
      // the fallbacks after the chosen one: the other sequences by score (their first command), then pass / the Passing spell
      const ranked = [];
      const add = c => c && !ranked.some(x => JSON.stringify(x) === JSON.stringify(c)) && ranked.push(c);
      if (seq) add(seq[0].cmd);
      others
        .slice()
        .sort((a, b) => b.end.v - a.end.v)
        .forEach(m => add(m.seq[0].cmd));
      if (pass) add(pass.seq[0].cmd);
      if (passing) add(passing.seq[0].cmd);
      plan = seq && seq.length > 1 ? { at: (st.cmds || 0) + 1, rest: seq.slice(1) } : null;
      return {
        cmd: ranked[0] || null,
        ranked,
        ms,
        tried: out.moves.length,
        endings: out.endings,
        capped: out.capped,
        cut: out.cut,
        score: best ? best.end.v : null,
        base,
        note: note(out, chosen, base, p, ms),
      };
    }
    function think(st, p) {
      const t0 = now(),
        planned = fromPlan(st, p);
      const job = { done: false, result: null };
      if (planned) {
        job.done = true;
        job.result = {
          cmd: planned,
          ranked: [planned],
          ms: 0,
          tried: 0,
          endings: 0,
          capped: false,
          cut: false,
          planned: true,
        };
        job.step = () => true;
        return job;
      }
      plan = null;
      const out = { moves: [], endings: 0, capped: false, cut: false, base: null },
        gen = search(st, p, rng, hint, out);
      // runs up to ms of thinking; true when the decision is made (the deadline ends it with the best found so far)
      job.step = ms => {
        if (job.done) return true;
        const t = now();
        for (;;) {
          // the deadline cuts only once there is something to play (pass and the Passing spell are tried first)
          if (out.moves.length && now() - t0 >= deadline) {
            out.cut = true;
            gen.return();
            break;
          }
          if (gen.next().done) break;
          if (ms != null && now() - t >= ms) return false;
        }
        job.done = true;
        job.result = finish(st, p, out, t0);
        return true;
      };
      return job;
    }
    function choose(st, p) {
      const job = think(st, p);
      job.step(null);
      return job.result;
    }
    return { kind: 'greedy', think, choose, forget: () => (plan = hint = null) };
  }

  return {
    WEIGHTS,
    LIMITS,
    create,
    setWeights,
    load,
    weights: () => Object.assign({}, weights),
    score,
    features,
    answerSets,
    eyeCopy,
  };
})();
