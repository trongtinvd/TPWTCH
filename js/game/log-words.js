// log-words.js - the log in words, from seat events alone (owner 2026-12-17, the logging rework: the engine records the facts,
// js/engine/events.js gives each seat what it may know, the client words them). No game state is read here, so a client (or a
// Godot port) can word its own log. Two levels (L5): line() = the player log; debug() = every event, with its replay step, seq,
// frame (parent) and ids, for finding and reproducing bugs.
// seat 0 / 1: that seat's words ("you", "your foe"); seat null: a debug trace (players P1 / P2).
const LogWords = (function () {
  const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'];
  const STEPS = { start: 'start', main: 'main' }; // the avatar turn's steps (owner 2026-12-18)
  const REASONS = {
    cost: 'its cost cannot be paid',
    cond: 'its condition is not met',
    target: 'no legal target',
    mode: 'no mode can be chosen',
    may: 'its controller said no',
    once: 'already used this turn',
    forbidden: 'an effect forbids it',
  };
  // until a player's turn ends (owner 2026-12-22): turnEnd:0 / turnEnd:1 (Board.untilOf)
  const untilWords = (u, seat) =>
    /^turnEnd:[01]$/.test(u || '')
      ? ' until ' +
        (seat == null ? 'P' + (+u.slice(8) + 1) + "'s" : +u.slice(8) === seat ? 'your' : "your foe's") +
        ' turn ends'
      : UNTIL[u] || '';
  const PILES = { gy: 'GY', deck: 'deck', hand: 'hand', exile: 'exile', extra: 'extra deck' };
  const UNTIL = {
    turnEnd: ' until the end of the turn',
    passingPut: ' until the Passing spell is put on the stack',
    leaves: ' until it leaves the board',
    never: '',
  };
  // words a player should never read in a log line (owner 2026-12-17, L6): engine ids (c17, a20, t0, s3), zone keys (z1f2), stub ids
  // (h5d7286b2), mode ids, card ids (83_impermanences_watch), node words (parameter), missing values, an unworded event (JSON)
  const NODE_WORDS =
    /\b(?:[acst]\d+|z[01][fb]\d|h[0-9a-f]{8}|mode\d+|\d+_[a-z0-9]+(?:_[a-z0-9]+)*)\b|\bparameters?\b|\bundefined\b|\bNaN\b|\bnull\b|\[object|\{"|^\w+ \{/;
  const plain = t => t != null && !NODE_WORDS.test(String(t));
  // generated card text in a player line only when it reads as plain words (the debug line always has it)
  const said = t => (t != null && plain(t) ? flat(t) : null);
  const up = t => (t ? t[0].toUpperCase() + t.slice(1) : t);
  const flat = t => String(t).replace(/\s+/g, ' ').trim();
  const hpLeft = (ev, sign) =>
    typeof ev.left === 'number' ? ': ' + (ev.left - sign * ev.n) + ' → ' + ev.left + ' HP' : '';
  function words(seat) {
    const player = p =>
      p !== 0 && p !== 1 ? String(p) : seat == null ? 'P' + (p + 1) : p === seat ? 'you' : 'your foe';
    const Player = p => up(player(p));
    const poss = p => (seat == null ? player(p) + "'s" : p === seat ? 'your' : "your foe's");
    const s = p => (seat === p ? '' : 's'); // "you draw" / "your foe draws"
    const zone = r => poss(r.owner) + ' ' + FINGERS[r.column] + ' ' + r.row;
    function name(r) {
      if (r == null) return '?';
      if (typeof r !== 'object') return String(r);
      if (r.player != null) return player(r.player);
      if (r.zone != null) return zone(r);
      if (r.text != null) return r.text;
      if (r.hidden) return 'a hidden card';
      if (r.name != null) return r.name;
      return r.raw != null ? r.raw : '?';
    }
    function place(pl) {
      if (!pl) return '?';
      if (pl.at === 'board')
        return (pl.zone ? zone(pl.zone) : 'the board') + (pl.role && pl.role !== 'main' ? ' (' + pl.role + ')' : '');
      if (PILES[pl.at] && (pl.owner === 0 || pl.owner === 1))
        return poss(pl.owner) + ' ' + PILES[pl.at] + (pl.down ? ' face down' : '');
      return { none: 'nowhere', stack: 'the stack' }[pl.at] || pl.at;
    }
    const list = rs => (rs && rs.length ? rs.map(name).join(', ') : 'nothing');
    return { player, Player, poss, s, zone, name, place, list };
  }
  // what a move started or ended: passives that start / stop working, effects on it that end
  function moveEffects(W, ev) {
    const out = [];
    if (ev.passivesOn) out.push('its passives start: ' + ev.passivesOn.join(', '));
    if (ev.passivesOff) out.push('its passives stop: ' + ev.passivesOff.join(', '));
    if (ev.mapsEnded)
      out.push('effects on it end: ' + ev.mapsEnded.map(m => (m.source ? W.name(m.source) : m.map)).join(', '));
    return out.length ? ' — ' + out.join('; ') : '';
  }
  // one seat event as a player line (null = nothing worth a line)
  function line(ev, seat) {
    const W = words(seat),
      n = W.name;
    switch (ev.type) {
      case 'step':
        return '· ' + W.poss(ev.player) + ' ' + (STEPS[ev.step] || ev.step) + ' step';
      case 'turnStart':
        return '— ' + W.poss(ev.player) + ' turn starts —';
      case 'turnEnded':
        return W.poss(ev.player) + ' turn ends';
      case 'raceAdvanced':
        return (
          W.Player(ev.player) +
          ' advance' +
          W.s(ev.player) +
          ' ' +
          ev.by +
          ' in the turn race (distance ' +
          ev.distance +
          ', speed ' +
          ev.speed +
          ')'
        );
      case 'roleSpell':
        return null; // the activate / trigger and resolve lines say it (the debug level shows the event)
      case 'apGained':
        return W.Player(ev.player) + ' gain' + W.s(ev.player) + ' an action point';
      case 'apSpent':
        return W.Player(ev.player) + ' spend' + W.s(ev.player) + ' an action point (' + n(ev.why) + ')';
      case 'move': {
        const how = ev.as || ev.by || '',
          what = ev.what || {};
        if (ev.to && ev.to.at === 'stack' && (ev.from.at === 'none' || how === 'cast')) return null; // the cast / trigger line says it
        if (ev.to && ev.to.at === 'none' && what.kind && what.kind !== 'summon') return null; // left the stack
        const fx = moveEffects(W, ev);
        // an arrival on the board is a summon: where it came from, unless from nowhere (a Lesser Summon)
        if (ev.from && ev.from.at !== 'board' && ev.to.at === 'board')
          return (
            n(what) + ' enters ' + W.place(ev.to) + (ev.from.at === 'none' ? '' : ' from ' + W.place(ev.from)) + fx
          );
        if (ev.to && ev.to.at === 'none') return n(what) + ' vanishes (' + W.place(ev.from) + ')' + fx;
        return n(what) + ': ' + W.place(ev.from) + ' → ' + W.place(ev.to) + (how ? ' (' + how + ')' : '') + fx;
      }
      case 'map': {
        const src = ev.source ? n(ev.source) : null;
        return (
          up(n(ev.on)) +
          ' is affected by ' +
          (src || 'an effect') +
          (ev.spell && ev.spell !== src ? ' (' + ev.spell + ')' : '') +
          untilWords(ev.until, seat)
        );
      }
      case 'secret':
        return (
          W.Player(ev.player) +
          ' make' +
          W.s(ev.player) +
          ' a secret choice with ' +
          (ev.name || 'an effect') +
          (ev.cands > 1 ? ' (one of ' + ev.cands + ')' : '')
        );
      case 'secretRevealed':
        return (
          'The secret of ' +
          (ev.name || 'an effect') +
          ' is revealed' +
          (ev.on != null ? ': it was on ' + n(ev.on) : '')
        );
      case 'unknown': // something the other player did in secret: the "secret" line says what this seat may know
        return null;
      case 'controllerAfterCast':
        return W.Player(ev.player) + ' control' + W.s(ev.player) + ' ' + n(ev.what) + ' now';
      case 'copy':
        return (
          'A copy of ' +
          n(ev.card) +
          ' goes on the stack (' +
          W.player(ev.player) +
          ' control' +
          W.s(ev.player) +
          ' it)'
        );
      case 'mapEnded':
        return (
          (ev.source ? 'The effect of ' + n(ev.source) : 'An effect') + ' on ' + n(ev.on) + ' ends' // the map: the debug level
        );
      case 'cast':
        return W.Player(ev.player) + ' cast' + W.s(ev.player) + ' ' + n(ev.what) + (ev.free ? ' for free' : '');
      case 'activate':
        return W.Player(ev.player) + ' activate' + W.s(ev.player) + ' ' + n(ev.what) + (ev.free ? ' for free' : '');
      case 'trigger':
        return 'Trigger: ' + n(ev.what) + ' goes on the stack' + (said(ev.does) ? ' (' + said(ev.does) + ')' : '');
      case 'triggerFailed':
        return 'Trigger of ' + n(ev.self) + ' (' + ev.spellName + ') not used: ' + (REASONS[ev.why] || ev.why);
      case 'castFailed':
        return (
          W.poss(ev.player) +
          ' ' +
          ev.kind +
          ' of ' +
          n(ev.card) +
          ' failed and was undone: ' +
          (REASONS[ev.why] || ev.why)
        );
      case 'resolve':
        return n(ev.what) + (ev.fizzled ? ' fizzles' : ' resolves');
      case 'countered':
        return (
          n(ev.what) +
          ' is countered' +
          (ev.hp != null
            ? ' (stack HP ' + ev.hp + ' when it would resolve)'
            : ev.why === 'rule'
              ? ' (an effect stops it from resolving)'
              : '')
        );
      case 'stackHit':
        return n(ev.what) + ' takes ' + ev.n + ' stack damage' + (ev.source ? ' from ' + n(ev.source) : '');
      case 'attack':
        return n(ev.what) + ' attacks';
      case 'attackCancelled':
        return n(ev.what) + ' is cancelled';
      case 'damage': {
        const w = ev.what || {};
        return (
          (w.player != null ? W.Player(w.player) : n(w)) +
          ' take' +
          (w.player != null ? W.s(w.player) : 's') +
          ' ' +
          ev.n +
          ' damage' +
          (ev.insteadOf ? ' instead of ' + n(ev.insteadOf) : '') +
          (ev.source ? ' from ' + n(ev.source) : '') +
          (ev.flags && ev.flags.length ? ' (' + ev.flags.join(', ') + ')' : '') +
          hpLeft(ev, -1)
        );
      }
      case 'healed':
        return n(ev.what) + ' heals ' + ev.n;
      case 'paid': {
        const w = ev.what || {};
        return (
          (w.player != null ? W.Player(w.player) : n(w)) +
          ' pay' +
          (w.player != null ? W.s(w.player) : 's') +
          ' ' +
          ev.n +
          ' life' +
          hpLeft(ev, -1)
        );
      }
      case 'life': {
        const p = (ev.what || {}).player;
        return W.Player(p) + ' gain' + W.s(p) + ' ' + ev.n + ' life' + hpLeft(ev, 1);
      }
      case 'counter':
        return (
          n(ev.what) +
          (ev.n < 0 ? ' loses ' + -ev.n : ' gets ' + ev.n) +
          ' ' +
          ev.name +
          ' counter' +
          (Math.abs(ev.n) === 1 ? '' : 's')
        );
      case 'choice':
        return (
          W.Player(ev.player) +
          ' ' +
          (seat === ev.player ? 'are' : 'is') +
          ' asked' +
          (ev.kind ? ' (' + ev.kind + ')' : '') +
          (ev.about ? ' for ' + n(ev.about) : '') +
          // the prompt is worded for the chooser: the other seat reads only how many
          (said(ev.prompt) && (seat == null || seat === ev.player) ? ': ' + said(ev.prompt) : ': pick ' + ev.n)
        );
      case 'answer':
        if (ev.say) return ev.say;
        if (ev.secret != null && !ev.ids) return null; // the "secret" line says it
        return W.Player(ev.player) + ' answer' + W.s(ev.player) + ': ' + W.list(ev.ids);
      case 'back':
        return W.Player(ev.player) + ' take' + W.s(ev.player) + ' the last answer back';
      case 'cancel': {
        // the player's own spell by its name; what is still on the stack still resolves (owner 2026-12-19)
        const what =
            ev.card && ev.card.player != null
              ? (seat === ev.player ? 'your ' : 'their ') + (said(ev.name) || 'spell')
              : n(ev.card),
          left = (ev.stack || []).map(n);
        return (
          W.Player(ev.player) +
          ' cancel' +
          W.s(ev.player) +
          ' ' +
          what +
          (ev.stack ? (left.length ? '; still on the stack: ' + left.join(', ') : '; the stack is empty') : '')
        );
      }
      case 'pass':
        return W.Player(ev.player) + ' pass' + (seat === ev.player ? '' : 'es');
      case 'window':
        return '· stop: ' + ev.kind + ' (' + ev.stage + ')';
      case 'windowClosed':
      case 'putting': // frames: the cast / resolve lines say it (the debug log shows them)
      case 'resolving':
        return null;
      case 'reveal':
        return n(ev.what) + ' revealed to ' + (ev.to.length > 1 ? 'both players' : W.player(ev.to[0]));
      case 'arrivalRefused': {
        const what = ev.what ? n(ev.what) : ev.cardName || 'a Lesser Summon',
          by = ev.source ? n(ev.source) : 'a rule',
          src = by === 'a hidden card' ? 'a hidden source' : by;
        return (
          up(what) +
          ' can’t arrive on the board for ' +
          W.player(ev.player) +
          ': ' +
          src +
          (ev.spell ? ' (' + ev.spell + ')' : '') +
          ' stops it'
        );
      }
      case 'noRoom':
        return (
          up(ev.what ? n(ev.what) : ev.cardName || 'a Lesser Summon') +
          ' is not summoned: ' +
          (ev.how === 'support'
            ? 'there is no summon to go beneath'
            : ev.how === 'zone'
              ? 'the zone is not free'
              : W.player(ev.player) + (seat === ev.player ? ' have' : ' has') + ' no free ' + ev.row + ' zone')
        );
      case 'unaffected':
        return (ev.source ? n(ev.source) : 'The effect') + ' does not affect ' + n(ev.on);
      case 'declared':
        return W.Player(ev.player) + ' declare' + W.s(ev.player) + (ev.kind === 'type' ? ' the type ' : ' ') + ev.name;
      case 'reorder':
        return (
          W.Player(ev.player) +
          ' reorder' +
          W.s(ev.player) +
          ' the top ' +
          ev.n +
          ' of ' +
          W.poss(ev.whose) +
          ' deck' +
          (ev.bottom ? ' (' + ev.bottom + ' to the bottom)' : '')
        );
      case 'restacked':
        return (
          up(n(ev.what)) +
          ' is put ' +
          (ev.end === 'top' ? 'on top' : 'at the bottom') +
          ' of ' +
          W.poss(ev.whose) +
          ' deck'
        );
      case 'roll':
        return (
          (ev.player == null ? 'A die is rolled: ' : W.Player(ev.player) + ' roll' + W.s(ev.player) + ' ') +
          ev.n +
          (ev.sides === 6 ? '' : ' (die with ' + ev.sides + ' sides)')
        );
      case 'castRefused':
        return up(n(ev.what)) + ' can not be cast: an effect forbids it';
      case 'shuffle':
        return W.poss(ev.who != null ? ev.who : ev.player != null ? ev.player : ev.whose) + ' deck is shuffled';
      case 'deckTop': {
        const verb = (ev.as === 'mill' ? 'mill' : 'draw') + W.s(ev.who),
          how =
            ev.how === 'step'
              ? 'draw step'
              : ev.how === 'action'
                ? 'Draw action'
                : ev.source && ev.source.kind
                  ? 'by ' + n(ev.source)
                  : 'by an effect',
          cards = k => k + ' card' + (k === 1 ? '' : 's'),
          short = !ev.got
            ? ': ' + W.poss(ev.who) + ' deck is empty'
            : ev.got < ev.want
              ? ': ' + W.poss(ev.who) + ' deck ran out'
              : '';
        return (
          W.Player(ev.who) +
          ' ' +
          verb +
          ' ' +
          (!ev.got ? 'nothing' : ev.got < ev.want ? cards(ev.got) + ' of ' + ev.want : cards(ev.got)) +
          ' (' +
          how +
          ')' +
          short
        );
      }
      case 'foundNothing': {
        const who = ev.what && ev.what.kind ? n(ev.what) : 'A spell';
        if (ev.kind === 'target')
          return (
            who +
            ': ' +
            (ev.gone.length > 1 ? 'its targets are' : 'its target is') +
            ' no longer there or no longer legal (' +
            ev.gone.map(n).join(', ') +
            ')'
          );
        if (ev.kind === 'damage') return who + ' finds nothing to damage';
        if (ev.kind === 'check')
          return (
            who +
            // owner 2026-12-17 (playtest, Time Thief Redoer): the condition's generated words held node words
            (said(ev.prompt)
              ? ' does nothing (not met: ' + said(ev.prompt) + ')'
              : ' does nothing (a condition in it was not met)') +
            (ev.selfAt
              ? '; this card' +
                (ev.selfAt.at === 'stack'
                  ? ' is on the stack now'
                  : ev.selfAt.at === 'board'
                    ? ' is on the board now (' + W.place(ev.selfAt) + ')'
                    : ' is in ' + W.place(ev.selfAt) + ' now')
              : '')
          );
        const txt = said(ev.prompt);
        return who + ' finds nothing' + (!txt ? ' to pick' : ev.quoted ? ' ("' + txt + '")' : ' (' + txt + ')');
      }
      case 'coinToss':
        return W.Player(ev.winner) + ' win' + W.s(ev.winner) + ' the coin toss';
      case 'gameOver':
        return (
          'Game over: ' +
          (ev.winner == null ? 'a draw' : W.player(ev.winner) + ' won') +
          (ev.why ? ' (' + (ev.why === 'deck' ? 'empty deck' : ev.why) + ')' : '')
        );
      case 'devAdd': // the Card Builder
        return W.Player(ev.player) + ' add' + W.s(ev.player) + ' a card to the hand (Card Builder)';
      case 'continue': // playing on after the end
        return W.Player(ev.player) + ' play' + W.s(ev.player) + ' on';
      default: {
        const c = Object.assign({}, ev);
        delete c.seq;
        return ev.type + ' ' + JSON.stringify(c);
      }
    }
  }
  // the debug level (L5): every event, frames included, with "#step seq<parent" before it, the ids of what it names and the
  // statement of a map after it. Seat null = real ids (a trace); a seat = the ids it knows
  function debug(ev, seat) {
    const W = words(seat);
    let t = line(ev, seat);
    if (ev.type === 'putting')
      t =
        'putting ' +
        W.name(ev.what) +
        ' on the stack (' +
        ev.kind +
        (ev.free ? ', free' : '') +
        ', ' +
        W.player(ev.player) +
        ')';
    else if (ev.type === 'resolving') t = W.name(ev.what) + ' resolving';
    else if (t == null && ev.type === 'move')
      t =
        W.name(ev.what) +
        ': ' +
        W.place(ev.from) +
        ' → ' +
        W.place(ev.to) +
        (ev.as || ev.by ? ' (' + (ev.as || ev.by) + ')' : '');
    else if (t == null) t = ev.type;
    const ids = [];
    const see = r => r && typeof r === 'object' && r.id != null && !ids.includes(r.id) && ids.push(r.id);
    for (const k of ['what', 'source', 'self', 'card', 'about', 'on']) see(ev[k]);
    (ev.gone || []).forEach(see);
    const head = (ev.cmdN != null ? '#' + ev.cmdN + ' ' : '') + ev.seq + (ev.parent != null ? '<' + ev.parent : '');
    return (
      '[' +
      head +
      '] ' +
      t +
      (ids.length ? ' {' + ids.join(', ') + '}' : '') +
      (ev.type === 'mapEnded' ? ' [' + ev.map + ']' : '') +
      (ev.type === 'map' && ev.text ? ' [' + ev.map + ': ' + flat(ev.text) + ']' : '') +
      (ev.prompt && !plain(ev.prompt) ? ' [text: ' + flat(ev.prompt) + ']' : '') +
      (ev.does && !plain(ev.does) ? ' [text: ' + flat(ev.does) + ']' : '')
    );
  }
  // the small lines (owner 2026-12-15: the in-game log shows them only with "All events"): plain moves between piles (draws, mills,
  // materials; an arrival on or departure from the board is not small), shuffles, questions asked, passes, stops, action points,
  // steps, effects ending at the end of the turn
  const MINOR = [
    'move',
    'shuffle',
    'choice',
    'pass',
    'window',
    'apGained',
    'apSpent',
    'step',
    'turnStart',
    'reorder',
    'mapEnded',
  ];
  const minor = e =>
    (e.type === 'counter' && e.name === 'attack' && e.n < 0) || // spent by an attack: the attack's line says it
    (MINOR.includes(e.type) &&
      !(e.type === 'move' && ((e.to && e.to.at === 'board') || (e.from && e.from.at === 'board'))));
  // one entry of the manager's log (a command and the seat events it made) in words for that seat:
  // {say: the answer in words (an answer command's own line), ev: the player lines, minor: which of them are small, debug: every
  // event at the debug level, indented under its frame, start / startDebug: the game's start (the first entry only)}
  function entry(e, seat) {
    // an engine error (owner 2026-12-18): the command threw, was refused and the game was put back; the debug line keeps the message
    if (e.bug)
      return {
        say: null,
        ev: ['Engine error: this action was refused and the game was put back. Export the log to report it.'],
        minor: [],
        debug: ['ENGINE ERROR (refused, game put back): ' + e.bug],
      };
    const depth = new Map(),
      dbg = list =>
        (list || []).map(x => {
          const d = x.parent != null && depth.has(x.parent) ? depth.get(x.parent) + 1 : 0;
          depth.set(x.seq, d);
          return '  '.repeat(d) + debug(x, seat);
        });
    const evs = e.events || [],
      said = evs.find(x => x.type === 'answer' && x.say),
      out = { say: said ? said.say : null, ev: [], minor: [], debug: dbg(evs.filter(x => x !== said)) }; // the answer = the command's line
    for (const x of evs) {
      if (x === said) continue;
      const t = line(x, seat);
      if (!t) continue;
      if (minor(x)) out.minor.push(out.ev.length);
      out.ev.push(t);
    }
    // the greedy bot's decision (owner 2026-12-22, N1: the deadline cutting a decision is written in the debug log)
    if (e.bot)
      out.debug.unshift(
        'BOT (' +
          e.bot.kind +
          '): ' +
          (e.bot.planned
            ? 'answered from its plan'
            : e.bot.ms +
              ' ms, ' +
              e.bot.tried +
              ' moves tried' +
              (e.bot.cut ? ', STOPPED AT THE DEADLINE (best found so far)' : ''))
      );
    if (e.start) {
      out.start = e.start.map(x => line(x, seat)).filter(Boolean);
      out.startDebug = dbg(e.start);
    }
    return out;
  }
  return { line, debug, words, minor, entry, plain };
})();
