// engine-match.js - the main menu's games (no DOM): a game from two decks and the start dialog's settings
// (Vs Self / Vs Bot / Bot vs Bot), the bots playing (the random bot: EngineHost.randomStep), a host at any step of a replay (the
// replay viewer, Take over) and the saved replays (the newest MAX, through Store). Screens: js/screens/engine-table.js,
// js/screens/engine-menu.js.
const EngineMatch = (function () {
  // o: {mode: 'self' | 'bot' | 'botbot', seed, decks: [deck, deck] ({name?, cards, extra}), names?, shuffle?,
  //     cfg?: {life, hand, drawPhase, drawAction, strikeBack, stops, dev}, date?, bots?: [seat 0, seat 1] the bot kind playing each
  //     seat ('greedy' / 'random', null = a person), kept in the replay's meta (shown only), stage?: a stage's id (seat 1 = the boss)}
  function create(o) {
    const pl = EngineDecks.pool(),
      seed = o.seed != null ? o.seed : 1,
      r = o.shuffle ? Fuzz.rng(seed * 31 + 7) : null;
    const decks = o.decks.map(d => EngineDecks.listFor(d, r));
    const c = o.cfg || {},
      cfg = { seed };
    for (const k of ['life', 'hand', 'drawPhase', 'drawAction']) if (c[k] != null && c[k] !== '') cfg[k] = c[k];
    cfg.askForced = true; // questions with no real choice are asked too (owner 2026-12-15; a replay keeps its own cfg)
    if (c.strikeBack) cfg.strikeBack = true;
    if (c.noStrikeBack) cfg.noStrikeBack = true; // the avatar turn's debug option (strike back is on by default there)
    if (c.dev) cfg.dev = true; // the Card Builder's game: devAdd works (js/engine/turn.js)
    if (c.stops) cfg.stops = JSON.parse(JSON.stringify(c.stops)); // [seat 0, seat 1]: {opp: {kind: true}, own: {..}}
    // the avatars (owner 2026-12-18): each deck's (a deck without one: Prisoner, EngineDecks.avatarOf), so every menu game plays the
    // avatar turn; a pool without characters plays the old turn
    const avs = o.decks.map(d => EngineDecks.avatarOf(d));
    // the Card Builder's "Use as P1's / P2's avatar" (owner 2026-12-19): o.avatarCard = {seat, card}: the draft character joins the
    // game's cards (an id of its own when the pool has a different card with its id, like Add to hand) and is that seat's avatar.
    // Throws when it does not load
    let cards = pl.source,
      loaded = pl.cards;
    const playAs = (seat, src) => {
      const card = NodeCatalog.importCard(src), // the pool's shape (a card file leaves out empty parts)
        id = EngineHost.idFor(cards, card);
      if (!cards.some(x => x.id === id)) {
        cards = cards.concat([Object.assign(card, { id })]);
        const res = EngineLoader.load(cards, { types: pl.types || [] });
        if (res.errors.length) throw new Error('the card does not load: ' + res.errors.slice(0, 3).join('; '));
        loaded = res.cards;
      }
      if (!loaded[id] || loaded[id].frame !== 'character') throw new Error('the card is not a character');
      avs[seat] = id;
    };
    if (o.avatarCard) playAs(o.avatarCard.seat, o.avatarCard.card);
    // a stage (owner 2026-12-23): its spells join the boss's own (seat 1's avatar), as a character of this game (EngineStages.join)
    const stage = o.stage ? EngineStages.get(o.stage) : null;
    if (o.stage && !stage) throw new Error('no stage "' + o.stage + '"');
    if (stage)
      playAs(
        1,
        EngineStages.join(
          cards.find(c => c.id === avs[1]),
          stage
        )
      );
    if (avs.every(Boolean)) cfg.avatars = avs;
    return EngineHost.create({
      cards,
      types: pl.types,
      loaded,
      decks,
      cfg,
      meta: Object.assign(
        {
          kind: o.mode || 'self',
          seed,
          names: o.names || ['Player 1', 'Player 2'],
          decks: o.decks.map(d => d.name || ''),
          date: o.date || 0,
        },
        o.bots ? { bots: o.bots.slice(0, 2).map(b => b || null) } : null,
        stage ? { stage: stage.name } : null
      ),
    });
  }
  // ---- a bot playing a seat (owner 2026-12-22, G8): kind 'greedy' (GreedyBot, js/game/bot-greedy.js) or 'random'
  // (EngineHost.randomStep). think(host, ms): thinks up to ms (null = to the end) about the waiting seat's next command, true once
  // decided (the random bot decides at once); send(host): sends it, true when the engine took one (the greedy bot tries its ranked
  // commands in order: a refused or throwing one is left out, owner 2026-12-18 R3). last = the latest greedy decision
  // ({cmd, ms, tried, cut, planned?}), for the log
  const BOT_KINDS = ['greedy', 'random'];
  function bot(kind, seed) {
    if (kind !== 'greedy') {
      const rng = Fuzz.rng(seed >>> 0);
      return {
        kind: 'random',
        last: null,
        think: () => true,
        send(host) {
          const p = host.waitingFor();
          return p != null && !!host.randomStep(p, rng);
        },
      };
    }
    const g = GreedyBot.create({ seed });
    let job = null,
      at = null;
    const b = {
      kind: 'greedy',
      last: null,
      think(host, ms) {
        const p = host.waitingFor();
        if (p == null) return true;
        const key = host.rep.cmds.length + ':' + p + ':' + host.errors.length;
        if (!job || at !== key) {
          job = g.think(host.state, p);
          at = key;
        }
        return job.step(ms);
      },
      send(host) {
        const p = host.waitingFor();
        if (p == null) return false;
        b.think(host, null);
        const res = job.result;
        job = null;
        const n = host.rep.cmds.length;
        for (const cmd of res.ranked)
          if (!host.send(p, cmd)) {
            // the reasoning goes into the replay (owner 2026-12-22): rep.think, by the command's place. Only decisions between moves
            // and planned answers get a note; refused: the chosen command was refused and the next best one was sent
            if (res.note || res.planned)
              (host.rep.think = host.rep.think || []).push(
                Object.assign({ n, p }, res.note || { planned: true }, cmd !== res.cmd ? { refused: true } : null)
              );
            b.last = { cmd, ms: res.ms, tried: res.tried, cut: res.cut, planned: !!res.planned };
            return true;
          }
        g.forget();
        return false;
      },
    };
    return b;
  }
  // the waiting seat plays one command: its bot from seats ([seat 0, seat 1], bot()), else the random bot on rng; true when sent
  const step = (host, rng, seats) => {
    const p = host.waitingFor();
    if (p == null) return false;
    const b = seats && seats[p];
    if (b) {
      b.think(host, null);
      return b.send(host);
    }
    return !!host.randomStep(p, rng);
  };
  // bots on both seats until the game ends, max commands or nobody can act: {steps, done, stuck} (seats as in step)
  function runBots(host, rng, max, seats) {
    let stuck = false;
    while (host.waitingFor() != null && host.rep.cmds.length < (max || 4000))
      if (!step(host, rng, seats)) {
        stuck = true;
        break;
      }
    return { steps: host.rep.cmds.length, done: host.waitingFor() == null, stuck };
  }
  // a live host at step k of a replay (the first k commands sent again): the viewer steps it, Take over plays on from it
  function at(rep, k) {
    const h = EngineHost.create({
      cards: rep.cards,
      types: rep.types,
      limits: rep.limits,
      decks: rep.decks,
      cfg: rep.cfg,
      meta: rep.meta,
    });
    const n = Math.min(k, rep.cmds.length);
    for (let i = 0; i < n; i++) {
      const why = h.send(rep.cmds[i].p, rep.cmds[i].cmd);
      if (why) throw new Error('replay command ' + i + ' refused: ' + why);
    }
    if (rep.think) h.rep.think = rep.think.filter(t => t.n < n);
    return h;
  }
  // a bot's note (rep.think) as lines, for the replay viewer and --trace: a header, then the options best first ('>' = chosen)
  function thinkLines(t) {
    if (!t) return [];
    if (!t.top) return ['BOT: answered as planned with its last move'];
    const out = [
      'BOT: ' +
        t.moves +
        ' options, ' +
        t.endings +
        ' endings tried in ' +
        t.ms +
        ' ms' +
        (t.capped ? ', search limit reached' : '') +
        (t.cut ? ', STOPPED AT THE DEADLINE' : '') +
        (t.base != null ? '; doing nothing scores ' + t.base : '') +
        (t.refused ? '; the chosen command was refused, the next best was sent' : ''),
    ];
    for (const o of t.top) {
      out.push((o.chosen ? '> ' : '  ') + o.v + '  ' + o.do);
      if (o.then.length) out.push('      then: ' + o.then.join('; '));
      out.push(
        '      ends with: P1 (' +
          o.life[0] +
          ' life) ' +
          (o.board[0].join(', ') || 'no summons') +
          ' | P2 (' +
          o.life[1] +
          ' life) ' +
          (o.board[1].join(', ') || 'no summons') +
          ' | ' +
          o.hand +
          ' cards in its hand'
      );
    }
    return out;
  }
  // ---- saved replays: one entry per replay (tpw_erp_<id>, plain JSON) and a small list entry (tpw_erpm_<id>)
  const store = (function () {
    const MAX = 10,
      PD = 'tpw_erp_',
      PM = 'tpw_erpm_';
    function list() {
      const out = [];
      for (const k of Store.keys(PM))
        try {
          out.push(JSON.parse(Store.get(k)));
        } catch (e) {}
      return out.sort((a, b) => b.date - a.date || (b.id < a.id ? -1 : 1));
    }
    function remove(id) {
      Store.del(PD + id);
      Store.del(PM + id);
    }
    // a sealed replay (host.replay()): saved and the oldest dropped past MAX; the list entry, or null (no commands, storage full)
    function save(rep) {
      if (!rep || !rep.cmds || !rep.cmds.length) return null;
      const m = rep.meta || {},
        date = m.date || 0,
        id = date.toString(36) + '-' + (Replay.hash ? (rep.end && rep.end.hash) || '0' : '0');
      const entry = {
        id,
        date,
        kind: m.kind || 'self',
        names: m.names || [],
        decks: m.decks || [],
        seed: m.seed,
        cmds: rep.cmds.length,
        result: rep.end ? rep.end.result : null,
        bots: m.bots || null, // which bot played each seat (owner 2026-12-22, G8; shown only; older replays: none)
        version: rep.version, // an entry without it (or 1) is a replay of the old rules (Replay.VERSION, owner 2026-12-19)
      };
      // storage full: tried again without the bots' reasoning (the game matters more)
      if (
        !Store.set(PD + id, JSON.stringify(rep)) &&
        !(rep.think && Store.set(PD + id, JSON.stringify(Object.assign({}, rep, { think: undefined }))))
      )
        return null;
      Store.set(PM + id, JSON.stringify(entry));
      list()
        .slice(MAX)
        .forEach(e => remove(e.id));
      return entry;
    }
    function load(id) {
      try {
        return JSON.parse(Store.get(PD + id));
      } catch (e) {
        return null;
      }
    }
    const clear = () => list().forEach(e => remove(e.id));
    return { MAX, list, save, load, remove, clear };
  })();
  return { create, BOT_KINDS, bot, step, runBots, at, thinkLines, store };
})();
