// fuzz.js - engine fuzz harness (Docs/CARD_DATA.md "Fuzz test"): random cards built from the catalog nodes the engine
// implements (js/dev/node-catalog.js, Dict.BASE), seeded games of random legal commands, and invariants checked after every
// command. A failure reports its seed, so `node tests/run.js --fuzz=1 --seed=N` replays exactly that game. No THREE, no DOM.
// Suite engine-fuzz runs a few games in every test run; a longer run: node tests/run.js --fuzz=500 [--seed=1]
const Fuzz = (function () {
  // ---- seeded random numbers (mulberry32), separate from the game's own rng (st.rng)
  function rng(seed) {
    let a = seed >>> 0;
    const f = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    f.int = (lo, hi) => lo + Math.floor(f() * (hi - lo + 1));
    f.pick = xs => xs[Math.floor(f() * xs.length)];
    f.chance = p => f() < p;
    f.shuffle = xs => {
      const a = xs.slice();
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(f() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    };
    return f;
  }

  // ---- random cards. Only nodes with an engine implementation are used (new nodes join the fuzz by themselves).
  // Left out: arg (the loader's own), note (does nothing); param / previousValue / callArg are made where they mean something: after a
  // remember, inside a map's "to" (fromMap).
  // endTurn: only in a character's Passing spell; onTurnStart: only in its Value spell (owner 2026-12-19)
  const SKIP = ['param', 'arg', 'previousValue', 'callArg', 'note', 'endTurn', 'onTurnStart'];
  const nodes = () => NodeCatalog.NODES.filter(n => Dict.BASE.table[n.id] && !SKIP.includes(n.id));
  // leaves: nodes with no required slot (what a slot gets once the tree is deep enough)
  // shallow: every required slot takes a type that has leaves (deep slots: actions, passives, events, args)
  const isLeaf = d => d.args.every(a => a.kind !== 'slot' || a.opt || (a.rest && a.t === 'arg')); // a list slot of a deep type always adds one more node (anyEvent in anyEvent .., seed 52)
  const shallow = d =>
    d.args.every(a => a.kind !== 'slot' || a.opt || !['action', 'passive', 'event', 'arg'].includes(a.t));
  const WEIGHT = { effect: 6, summon: 2, function: 3, set: 3, value: 3, math: 2, meta: 1, passive: 4, event: 4 };
  const MAX_DEPTH = 3;

  // ---- maps (owner 2026-12-23: until then every random card with a map was refused, so the fuzz never tested one). What a map may
  // change: a value node of the objects (power, hp ..), an engine rule that says yes / no or a number, a function that acts.
  // Left out: rules whose answer is no number (whereCardGoes, spellsOf ..: the cards' tests), and those that can leave a player without
  // their Passing spell (a card that does that is a bug of the card, owner 2026-12-18 R6)
  const YES_NO = [
    'canUseZone',
    'diesAtLethal',
    'attackIsDirect',
    'canArrive',
    'canBeTargeted',
    'canBeAffected',
    'canMove',
    'canCast',
    'canStrikeBack',
    'canResolve',
    'damageTo',
  ];
  const ACTING = ['whenMainLeaves', 'whenDamageDealt', 'whenLifeGained', 'whenCannotDraw'];
  const valueNodes = () =>
    nodes()
      .filter(d => d.ret === 'num' && d.args.length === 1 && d.args[0].t === 'set' && d.args[0].n === 'what')
      .map(d => d.id);
  function mapOf(r, d, depth, ctx) {
    const x = r(),
      name = x < 0.55 ? r.pick(['power'].concat(valueNodes())) : x < 0.85 ? r.pick(YES_NO) : r.pick(ACTING),
      acts = ACTING.includes(name),
      inner = Object.assign({}, ctx, { map: name }),
      to = acts ? gen(r, 'action', depth + 1, inner) : gen(r, 'num', depth + 1, inner);
    const out = [d.id, gen(r, 'set', depth + 1, ctx), name, to];
    if (d.id === 'addMap') out.push(r.pick(d.args[3].opts));
    return out;
  }
  // inside a map's "to": the value before the map, a number the function was called with
  function fromMap(r, ctx) {
    const num = NodeCatalog.argNames(ctx.map).filter(a => a === 'n');
    return num.length && r.chance(0.5) ? ['callArg', r.pick(num)] : ['previousValue'];
  }

  function gen(r, type, depth, ctx) {
    if (type === 'num' && ctx.map && r.chance(0.3)) return fromMap(r, ctx);
    if (type === 'num' && ctx.kept && r.chance(0.5)) return ['param', ctx.kept];
    if (type === 'set' && ctx.map && r.chance(0.3)) {
      const a = NodeCatalog.argNames(ctx.map).filter(n => ['what', 'player', 'source', 'attacker', 'to'].includes(n));
      if (a.length) return ['callArg', r.pick(a)];
    }
    // simple, common shapes first: a small number, a player
    if (type === 'num' && (depth >= MAX_DEPTH || r.chance(0.5))) return ['value', r.int(-1, 4)];
    if (type === 'player' && (depth >= MAX_DEPTH || r.chance(0.7)))
      return ['player', r.pick(['me', 'foe', 'active', 'nonActive'])];
    // one action node of about 60: too rare for what the engine is built on
    if (type === 'action' && r.chance(0.12))
      return build(r, NodeCatalog.byId[r.chance(0.75) ? 'addMap' : 'remember'], depth, ctx);
    let cands = nodes().filter(d => NodeCatalog.accepts(type, d.ret));
    if (type === 'action') cands = cands.filter(d => d.ret === 'action'); // statements are actions (a bare number is legal, dull)
    if (ctx.gainsAP) cands = cands.filter(d => d.id !== 'actionPoints'); // it would double at every use (seed 22096: 2 million)
    if (!ctx.trigger) cands = cands.filter(d => d.id !== 'eventObj' && d.id !== 'eventAmount');
    if (!ctx.summons) cands = cands.filter(d => d.id !== 'summonUnit' && d.id !== 'summonEnchantment');
    if (!ctx.tokens.unit) cands = cands.filter(d => d.id !== 'summonLesserUnit');
    if (!ctx.tokens.ench) cands = cands.filter(d => d.id !== 'summonLesserEnchantment');
    if (!ctx.spellIds.length) cands = cands.filter(d => d.id !== 'capsule');
    if (!(ctx.checkIds || []).length) cands = cands.filter(d => d.id !== 'check');
    if (depth >= MAX_DEPTH) {
      const leaves = cands.filter(isLeaf);
      cands = leaves.length ? leaves : cands.filter(shallow);
    }
    if (!cands.length) return type === 'num' ? ['value', 0] : null;
    const total = cands.reduce((s, d) => s + (WEIGHT[d.cat] || 1), 0);
    let x = r() * total,
      d = cands[0];
    for (const c of cands)
      if ((x -= WEIGHT[c.cat] || 1) < 0) {
        d = c;
        break;
      }
    return build(r, d, depth, ctx);
  }
  function lit(r, d, a, ctx) {
    if (a.t === 'num') return r.int(-1, 4);
    if (a.n === 'cardId') return r.pick(d.id === 'summonLesserUnit' ? ctx.tokens.unit : ctx.tokens.ench);
    if (a.n === 'spellId') return r.pick(d.id === 'check' ? ctx.checkIds : ctx.spellIds);
    if (d.id === 'map') return null; // a pair, set by build
    if (a.n === 'name') return a.opt ? null : r.pick(['f0', 'f3', 'Beast']);
    if (a.n === 'kind') return 'charge';
    if (a.n === 'type') return 'Beast';
    return r.pick(['x', 'Beast', 'fuzz']);
  }
  function build(r, d, depth, ctx) {
    if (d.id === 'addMap' || d.id === 'passiveMap') return mapOf(r, d, depth, ctx);
    if (d.id === 'remember') return [d.id, 'r1', gen(r, 'num', depth + 1, ctx)];
    const out = [d.id];
    if (d.id === 'gainAP') ctx = Object.assign({}, ctx, { gainsAP: true });
    for (const a of d.args) {
      if (a.ask) break; // a question text (always last) is never run: left out, so a seed makes the same cards as before
      if (a.rest) {
        const n = a.t === 'arg' ? 0 : depth >= MAX_DEPTH ? 1 : r.int(1, d.id === 'combine' || d.id === 'then' ? 3 : 2);
        for (let i = 0; i < n; i++) out.push(gen(r, a.t, depth + 1, ctx));
        break;
      }
      if (a.kind === 'enum') out.push(r.pick(a.opts));
      else if (a.kind === 'lit') out.push(lit(r, d, a, ctx));
      else if (a.opt && r.chance(0.5)) out.push(null);
      else if (d.id === 'repeat' && a.n === 'times')
        out.push(['value', r.int(0, 3)]); // no huge loops from math
      else out.push(gen(r, a.t, depth + 1, ctx));
    }
    if (d.id === 'map') {
      // a pair of implemented nodes with the same signature (the validator's rule), else a harmless add -> subtract
      const ids = nodes().map(n => n.id),
        pairs = [];
      for (const a of ids) for (const b of ids) if (a !== b && !NodeCatalog.mapProblem(a, b)) pairs.push([a, b]);
      const [a, b] = pairs.length ? r.pick(pairs) : ['add', 'subtract'];
      out[d.args.findIndex(x => x.n === 'name') + 1] = a;
      out[d.args.findIndex(x => x.n === 'to') + 1] = b;
    }
    return out;
  }
  const stmts = (r, type, ctx, lo, hi) => {
    const out = [],
      n = r.int(lo, hi);
    for (let i = 0; i < n; i++) {
      const s = gen(r, type, 1, ctx);
      if (s) out.push(s);
      if (s && s[0] === 'remember') ctx = Object.assign({}, ctx, { kept: s[1] }); // the statements after it may read it
    }
    return out;
  };
  function card(r, id, frame, ctx, token) {
    const c = NodeCatalog.setFrame(NodeCatalog.emptyCard(), frame);
    Object.assign(c, { id, name: id, types: r.chance(0.3) ? ['Beast'] : [], token: !!token, spellHp: r.int(0, 2) });
    const sctx = Object.assign({}, ctx, { summons: false });
    if (frame === 'spell') {
      c.defaultSpell.speed = r.pick(['Slow', 'Quick']);
      c.defaultSpell.effect = stmts(r, 'action', sctx, 1, 3);
      if (r.chance(0.3)) c.defaultSpell.cond = gen(r, 'num', 1, sctx);
      if (r.chance(0.3)) c.defaultSpell.cost = stmts(r, 'action', sctx, 1, 1);
    } else {
      c.summonHp = r.int(1, 5);
      if (frame === 'summonUnit') c.summonPower = r.int(0, 4);
      if (r.chance(0.3)) c.defaultSpell.effect[0][1] = ['zones', 'me', 'any', 'empty'];
    }
    if (r.chance(0.35)) {
      const s = NodeCatalog.newSpell('trigger', frame);
      s.when = gen(r, 'event', 1, sctx);
      s.may = r.chance(0.3);
      if (r.chance(0.3)) s.oneOrMore = true; // "one or more" (owner 2026-12-16)
      s.effect = stmts(r, 'action', Object.assign({}, sctx, { trigger: true }), 1, 2);
      if (s.when) c.trigger.push(s);
    }
    // a unit cast as a trigger (owner 2026-12-16, Kelbek / Agido): only when its event happens
    if (frame === 'summonUnit' && !token && r.chance(0.15)) {
      const when = gen(r, 'event', 1, sctx);
      if (when) Object.assign(c.defaultSpell, { when }, r.chance(0.5) ? { oneOrMore: true } : null);
    }
    if (r.chance(0.3)) {
      const s = NodeCatalog.newSpell('activate', frame);
      s.speed = r.pick(['Slow', 'Fast']);
      s.oncePerTurn = r.chance(0.5);
      s.effect = stmts(r, 'action', sctx, 1, 2);
      if (r.chance(0.4)) s.cost = stmts(r, 'action', sctx, 1, 1);
      c.activate.push(s);
    }
    if (frame !== 'spell' && r.chance(0.3)) {
      const s = NodeCatalog.newSpell('passive', frame);
      s.effect = stmts(r, 'passive', sctx, 1, 1);
      if (s.effect.length) c.passive.push(s);
    }
    return c;
  }
  const playable = c =>
    !NodeCatalog.validateCard(c).some(e => e.level === 'error' || (e.level === 'empty' && !e.path.includes('params')));
  // a pool: 2 token cards, then deck cards (spells, units, enchantments); a card the validator or loader refuses is made again
  // (the refusal count is kept: a generator that mostly makes broken cards is itself a finding)
  const AVATARS = ['92_prisoner', '93_village_maiden'];
  function pool(r, n) {
    const ctx = { tokens: { unit: [], ench: [] }, spellIds: [], checkIds: [] },
      cards = [],
      stats = { refused: 0 };
    const add = (id, frame, token) => {
      for (let i = 0; i < 20; i++) {
        const c = card(r, id, frame, ctx, token);
        if (playable(c)) return (cards.push(c), c);
        stats.refused++;
      }
      return null;
    };
    if (add('tokU', 'summonUnit', true)) ctx.tokens.unit.push('tokU');
    if (add('tokE', 'summonEnchantment', true)) ctx.tokens.ench.push('tokE');
    // a check card (owner 2026-12-15): one value statement, never in a deck; the cards after it may read it
    for (let i = 0; i < 20; i++) {
      const c = NodeCatalog.setFrame(NodeCatalog.emptyCard(), 'spell'),
        v = gen(r, 'num', 1, ctx);
      Object.assign(c, { id: 'chk', name: 'chk', capsule: true, spellHp: 0 });
      c.defaultSpell.effect = [v];
      if (v && playable(c)) {
        cards.push(c);
        ctx.checkIds.push('chk');
        break;
      }
    }
    for (let i = 0; i < n; i++) {
      const frame = r.pick(['spell', 'spell', 'summonUnit', 'summonUnit', 'summonEnchantment']),
        c = add('f' + i, frame);
      if (c && frame === 'spell') ctx.spellIds.push(c.id);
    }
    // the avatars (owner 2026-12-19: the premade ones, Prisoner and Village Maiden): every game has two; never deck cards
    for (const id of AVATARS) cards.push(JSON.parse(JSON.stringify(EngineCards.get(id))));
    // the loader inlines capsules (a cycle or the limit refuses the card): drop refused cards until it loads clean
    const limits = { bytes: 1 << 20, ms: 500 };
    let source = cards,
      res = EngineLoader.load(source, { limits });
    for (let k = 0; k < 10 && res.errors.length; k++) {
      const bad = new Set(res.errors.map(e => e.split(':')[0]));
      stats.refused += bad.size;
      source = source.filter(c => !bad.has(c.id));
      res = EngineLoader.load(source, { limits });
    }
    return { cards: res.cards, source, limits, errors: res.errors, stats }; // source: the cards as written (a replay loads them again)
  }

  // ---- the commands a player could send now (Turn.why decides which are legal)
  function candidates(st, p, r) {
    const out = [];
    if (st.choice) {
      if (st.choice.player !== p) return out;
      const c = st.choice;
      // n options in a random order. Several tries (one wrong pick must not look like a dead end), and now and then fewer where allowed
      for (let i = 0; i < 8; i++) out.push({ t: 'answer', ids: r.shuffle(c.options).slice(0, c.n) });
      if (c.min < c.n && r.chance(0.2))
        out.push({ t: 'answer', ids: r.shuffle(c.options).slice(0, r.int(c.min, c.n - 1)) });
      return out;
    }
    for (const t of ['pass', 'draw']) out.push({ t }); // (draw: only the debug Draw action)
    for (const id of st.hand[p]) out.push({ t: 'cast', card: id });
    for (const o of Object.values(st.objs)) {
      if (o.type !== 'card' && o.type !== 'summon') continue;
      Stack.activates(st, o).forEach((_, i) => out.push({ t: 'activate', obj: o.id, i })); // the spells it has now (a summon's too)
      if (o.type === 'summon' && o.place.at === 'board') out.push({ t: 'attack', obj: o.id });
    }
    // the player's own activate spells (the avatar update, owner 2026-12-18: the Combat / Passing spells; the random bot needs the
    // Passing spell to end its turn)
    if (st.players[p])
      Stats.spellsOf(st, st.players[p], 'activate').forEach((_, i) => out.push({ t: 'activate', obj: 'player', i }));
    return out;
  }
  const W = {
    pass: 4,
    passing: 1, // the Passing spell ends the turn (weight)
    draw: 1,
    cast: 3,
    activate: 2,
    attack: 3,
    answer: 1,
    cancel: 0.5,
    back: 0.3,
  };
  // a player's Passing spell ends the turn: weighted W.passing, not like any other activate
  const weight = (st, m) => {
    const c = m.cmd;
    if (c.t !== 'activate' || c.obj !== 'player') return W[c.t];
    const a = Stats.spellsOf(st, st.players[m.p], 'activate')[c.i];
    return a && a.sp.role === 'passing' ? W.passing : W.activate;
  };
  // a random legal command: candidates tried in a weighted random order until one is legal (null = nobody can act)
  function next(st, r) {
    let left = [];
    for (const p of [0, 1]) for (const cmd of candidates(st, p, r)) left.push({ p, cmd });
    if (st.choice) left.push({ p: st.choice.player, cmd: { t: 'cancel' } }); // only here: the bot (candidates) never takes a cast back
    if (st.choice && st.choice.answers && st.choice.answers.length)
      left.push({ p: st.choice.player, cmd: { t: 'back' } }); // nor an answer (owner 2026-12-15)
    while (left.length) {
      const total = left.reduce((s, m) => s + weight(st, m), 0);
      let x = r() * total,
        i = left.length - 1;
      for (let k = 0; k < left.length; k++)
        if ((x -= weight(st, left[k])) < 0) {
          i = k;
          break;
        }
      const m = left[i];
      if (!Turn.why(st, m.p, m.cmd)) return m;
      left.splice(i, 1);
    }
    return null;
  }

  // ---- invariants: a list of problems (empty = fine)
  const PILES = ['hand', 'deck', 'extra', 'gy', 'exile'];
  const STEPS = ['start', 'main'];
  function problems(st, cards0) {
    const bad = [],
      seen = {};
    const note = (id, where) => {
      if (seen[id]) bad.push(id + ' in two places: ' + seen[id] + ', ' + where);
      seen[id] = where;
      if (!st.objs[id]) bad.push(where + ' holds unknown object ' + id);
    };
    for (const pile of PILES)
      for (const p of [0, 1])
        for (const id of st[pile][p]) {
          note(id, pile + p);
          const o = st.objs[id];
          if (o && (o.place.at !== pile || o.owner !== p))
            bad.push(id + ' listed in ' + pile + p + ' but placed ' + JSON.stringify(o.place) + ' owner ' + o.owner);
        }
    for (const id of st.stack) {
      note(id, 'stack');
      const o = st.objs[id];
      if (o && o.place.at !== 'stack') bad.push(id + ' on the stack but placed ' + JSON.stringify(o.place));
    }
    for (const z of Object.values(st.zones)) {
      for (const [id, role] of [[z.main, 'main']].concat(z.supports.map(s => [s, 'support']))) {
        if (!id) continue;
        note(id, z.key + ' ' + role);
        const o = st.objs[id];
        if (o && (o.place.at !== 'board' || o.place.zone !== z.key || o.place.role !== role))
          bad.push(id + ' in ' + z.key + ' ' + role + ' but placed ' + JSON.stringify(o.place));
      }
      if (!z.main && z.supports.length) bad.push(z.key + ' has supports and no main summon (Q57)');
    }
    let cards = 0;
    for (const o of Object.values(st.objs)) {
      const at = o.place.at;
      if (at !== 'none' && !seen[o.id]) bad.push(o.id + ' placed ' + JSON.stringify(o.place) + ' but in no list');
      // the summon rule (owner 2026-12-13): a card on the board is a summon (same object); summons are only on the board
      if (o.type === 'card') {
        cards++;
        // put beneath a unit (putBeneath, owner 2026-12-17) it lies there as a plain card
        if ((at === 'board' && o.place.role !== 'support') || at === 'none') bad.push('card ' + o.id + ' at ' + at);
      } else if (o.type === 'summon') {
        if (!o.lesser) cards++;
        if (!o.lesser && at !== 'board')
          bad.push('summoned card ' + o.id + ' at ' + at + ' (a summon is only on the board)');
        if (o.lesser && at !== 'board' && at !== 'none') bad.push('Lesser Summon ' + o.id + ' at ' + at);
      } else if (at !== 'stack' && at !== 'none') bad.push(o.type + ' ' + o.id + ' at ' + at + ' (stack only)');
    }
    if (cards !== cards0) bad.push('card count ' + cards + ', was ' + cards0);
    const ctx = { state: st, controller: 0 },
      int = (what, v) => Number.isInteger(v) || bad.push(what + ' is ' + v + ', not an integer');
    for (const p of [0, 1]) int('life of player ' + p, Engine.call(ctx, 'life', [p]));
    for (const o of Object.values(st.objs))
      if (o.type === 'summon' && o.place.at === 'board' && o.place.role === 'main') {
        int('hp of ' + o.id, Engine.call(ctx, 'hp', [o.id]));
        int('power of ' + o.id, Engine.call(ctx, 'power', [o.id]));
      }
    for (const id of st.stack) int('stackHp of ' + id, Engine.call(ctx, 'stackHp', [id]));
    const t = st.turn;
    if (![0, 1].includes(t.player)) bad.push('turn player ' + t.player);
    if (![0, 1].includes(t.priority)) bad.push('priority ' + t.priority);
    if (!STEPS.includes(t.step)) bad.push('step ' + t.step);
    if (st.choice && (![0, 1].includes(st.choice.player) || !Array.isArray(st.choice.options)))
      bad.push('bad choice ' + JSON.stringify(st.choice));
    for (const p of [0, 1])
      if (st.ap[p].some(x => x.spent && x.spent.why == null)) bad.push('action point spent with no reason');
    return bad;
  }
  // ---- the log (owner 2026-12-17, L6): every new event worded for each seat must read as plain words (no engine ids, zone keys,
  // mode ids, card ids, node words, missing values, unworded events), and the debug level must word it too
  function logProblem(st, from) {
    for (const e of st.events.slice(from))
      for (const seat of [0, 1, null]) {
        let t;
        try {
          const se = EngineEvents.forSeat(st, e, seat);
          t = seat == null ? LogWords.debug(se, null) : LogWords.line(se, seat);
        } catch (x) {
          return 'wording ' + e.type + ' threw: ' + ((x && x.message) || x);
        }
        if (seat != null && t != null && !LogWords.plain(t))
          return 'seat ' + seat + ' reads "' + t + '" (' + JSON.stringify(e).slice(0, 300) + ')';
      }
    return null;
  }
  // the state as JSON without the pool; the event log (append-only) only by its length, so the cost stays flat as the game grows
  const snap = (st, full) => {
    const pool = st.pool,
      events = st.events;
    st.pool = null;
    if (!full) st.events = events.length;
    try {
      return JSON.stringify(st);
    } finally {
      st.pool = pool;
      st.events = events;
    }
  };

  // ---- one game: {seed, ok, ended, steps, cmds, problem, refused}. opts: {cards: deck cards per pool, steps: command cap, ms}
  function game(seed, opts) {
    const o = Object.assign({ cards: 10, steps: 300, ms: 2000, deck: 15 }, opts),
      r = rng(seed),
      pl = pool(r, o.cards),
      res = { seed, ok: true, ended: false, steps: 0, cmds: [], problem: null, refused: pl.stats.refused };
    let st, rep;
    // res.replay (not enumerable, built on first read): the game as a replay (js/engine/replay.js), a failed game up to the command
    // that failed. Played and sealed when read, so a run that exports nothing pays nothing.
    let sealed = null;
    Object.defineProperty(res, 'replay', {
      enumerable: false,
      get: () => sealed || (rep ? (sealed = Replay.seal(rep, { loaded: pl.cards })) : null),
    });
    const fail = (why, detail) => {
      Object.defineProperty(res, 'state', { value: st, enumerable: false }); // the state at the failure (for a closer look)
      if (rep) rep.meta.problem = why + (detail ? ': ' + detail : '');
      return Object.assign(res, { ok: false, problem: why + (detail ? ': ' + detail : '') });
    };
    if (pl.errors.length) return fail('pool did not load', pl.errors.slice(0, 3).join('; '));
    const deckIds = Object.keys(pl.cards).filter(
      id => !pl.cards[id].token && !pl.cards[id].capsule && pl.cards[id].frame !== 'character'
    );
    if (AVATARS.some(id => !pl.cards[id])) return fail('the avatars did not load');
    if (!deckIds.length) return fail('no deck cards');
    const none = { opp: {}, own: {} },
      cfg = {
        seed,
        stops: r.chance(0.5) ? [none, none] : undefined,
        noStrikeBack: r.chance(0.3),
        askForced: r.chance(0.7), // both ways (owner 2026-12-15)
        avatars: [r.pick(AVATARS), r.pick(AVATARS)], // a premade avatar per seat, at random (owner 2026-12-19)
      };
    const decks = [0, 1].map(p =>
      Array.from({ length: o.deck }, (_, i) => deckIds[(i * 7 + p * 3 + seed) % deckIds.length])
    );
    rep = Replay.make({
      cards: pl.source,
      limits: pl.limits,
      cfg,
      decks,
      cmds: res.cmds,
      meta: { kind: 'fuzz', seed, opts: o },
    });
    const setup = () => Replay.setup(rep, pl.cards);
    try {
      st = setup();
    } catch (e) {
      return fail('setup threw', e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : String(e));
    }
    const cards0 = Object.values(st.objs).filter(x => x.type === 'card').length;
    let bad = problems(st, cards0);
    if (bad.length) return fail('after setup', bad.join('; '));
    while (res.steps < o.steps && !st.result) {
      let m;
      try {
        m = next(st, r);
      } catch (e) {
        return fail(
          'threw while checking commands',
          e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : String(e)
        );
      }
      if (!m)
        return fail(
          'stuck: no legal command for either player',
          JSON.stringify({ turn: st.turn, choice: st.choice, stack: st.stack, pending: st.pending })
        );
      const before = snap(st),
        evFrom = st.events.length,
        t0 = Date.now();
      res.cmds.push(m);
      res.steps++;
      try {
        const why = Turn.act(st, m.p, m.cmd);
        if (why) return fail('legal command refused', JSON.stringify(m) + ' -> ' + why);
      } catch (e) {
        return fail(
          'threw on ' + JSON.stringify(m),
          e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : String(e)
        );
      }
      // a made-up trigger can put a thousand spells on the stack (seed 60213): that many take their time
      if (Date.now() - t0 > o.ms && st.stack.length < 500)
        return fail('slow command', JSON.stringify(m) + ' took ' + (Date.now() - t0) + ' ms');
      if (snap(st) === before && m.cmd.t !== 'setStop') return fail('legal command changed nothing', JSON.stringify(m));
      bad = problems(st, cards0);
      if (bad.length) return fail('after ' + JSON.stringify(m), bad.slice(0, 4).join('; '));
      const log = logProblem(st, evFrom);
      if (log) return fail('log after ' + JSON.stringify(m), log);
    }
    res.ended = !!st.result;
    // the state stays JSON, and the same commands give the same game (the rng lives in the state)
    const end = snap(st, true);
    if (JSON.stringify(JSON.parse(end)) !== end) return fail('state is not plain JSON');
    try {
      const again = Replay.play(rep, { loaded: pl.cards });
      if (again.problem) return fail('replay refused command ' + again.problem.step, again.problem.why);
      if (snap(again.state, true) !== end) return fail('replay differs (not deterministic)');
    } catch (e) {
      return fail('replay threw', String(e));
    }
    return res;
  }
  // several games from seed on: {games, failed: [res], ended, steps, refused}
  // each (optional): called with every game's result (e.g. to export g.replay)
  function run(n, seed, opts, each) {
    const out = { games: n, failed: [], ended: 0, steps: 0, refused: 0 };
    for (let i = 0; i < n; i++) {
      const g = game(seed + i, opts);
      if (each) each(g);
      out.steps += g.steps;
      out.refused += g.refused;
      if (g.ended) out.ended++;
      if (!g.ok) out.failed.push(g);
    }
    return out;
  }
  return { AVATARS, rng, gen, card, pool, candidates, next, problems, game, run };
})();
