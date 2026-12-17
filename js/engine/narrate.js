// narrate.js - engine: the game's events as plain English lines, for logs and debugging (owner 2026-12-12: the log only
// showed commands; failures, damage, moves and what a question was about never reached it). Pure (no DOM), so the manager writes
// each seat's event log with it and `node tests/run.js --trace=FILE` prints a replay with it.
// seat 0 / 1: that seat's words ("you", "your foe") and only what it may see (a hidden card is "a hidden card", a cloud hides its
// summon: EngineView.idFor); seat null: everything, players named P1 / P2 (a debug trace).
const EngineNarrate = (function () {
  const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'];
  const STEPS = {
    start: 'start',
    draw: 'draw',
    main: 'main',
    combat: 'combat',
    combatEnded: 'combat ended',
    end: 'end',
  };
  const REASONS = {
    cost: 'its cost cannot be paid',
    cond: 'its condition is not met',
    target: 'no legal target',
    mode: 'no mode can be chosen',
    may: 'its controller said no',
    once: 'already used this turn',
  };
  function words(st, seat) {
    const player = p =>
      p !== 0 && p !== 1 ? String(p) : seat == null ? 'P' + (p + 1) : p === seat ? 'you' : 'your foe';
    const Player = p => {
      const s = player(p);
      return s[0].toUpperCase() + s.slice(1);
    };
    const poss = p => (seat == null ? player(p) + "'s" : p === seat ? 'your' : "your foe's");
    const hidden = id => seat != null && EngineView.idFor(st, seat, id) !== id;
    function name(id) {
      if (typeof id === 'number') return player(id);
      const o = st.objs[id];
      if (!o) {
        if (st.zones[id]) return zone(id);
        if (typeof id === 'string' && (id.startsWith('name:') || id.startsWith('type:'))) return id.slice(5);
        return String(id);
      }
      if (o.type === 'attack') return name(o.source) + "'s attack";
      if (o.type === 'ability' || o.type === 'trigger') {
        const sp = o.spell && Stats.spellAt(st, o.spell),
          so = st.objs[o.source],
          src = so && o.srcAt && seen(o.srcAt) ? Board.label(so) || so.id : name(o.source); // as seen when it went on
        return src + ': ' + ((sp && sp.name) || (o.type === 'trigger' ? 'trigger' : 'ability'));
      }
      if (hidden(id)) return 'a hidden card';
      return Board.label(o) || o.id;
    }
    const zone = k => {
      const z = st.zones[k];
      return z ? poss(z.owner) + ' ' + FINGERS[z.column] + ' ' + z.row : String(k);
    };
    const list = ids => (ids && ids.length ? ids.map(name).join(', ') : 'nothing');
    // a card in a move: named when both seats saw it at either end (a GY, exile, the stack, or a zone of the board no King Eye
    // cloud hides from this seat now), even if it is hidden now (owner 2026-12-14: fusion materials from a GY or the board into a
    // deck read "a hidden card")
    const SEEN = ['gy', 'exile', 'stack'];
    const inSight = zone => {
      if (seat == null || Targets.noClouds(Engine.ctx({ state: st }))) return true;
      try {
        const v = Engine.call({ state: st }, 'visibleTo', [zone]);
        return (Array.isArray(v) ? v : [v]).includes(seat);
      } catch (e) {
        return false;
      }
    };
    // own: the owner of the card; this seat's own hand counts as seen by this seat (owner 2026-12-15: a material from your hand
    // going into your deck read "a hidden card" in your own log)
    const seen = (p, own) =>
      !!p &&
      (SEEN.includes(p.at) ||
        (p.at === 'board' && inSight(p.zone)) ||
        (p.at === 'hand' && seat != null && own === seat));
    const moved = ev => {
      const o = st.objs[ev.what];
      if (o && (Board.isCard(o) || Board.isSummon(o)) && (seen(ev.from, o.owner) || seen(ev.to, o.owner)))
        return Board.label(o) || o.id;
      return name(ev.what);
    };
    return { player, Player, poss, name, zone, list, moved };
  }
  // what a trigger does, after its name (owner 2026-12-14: "Surge" alone did not say it gains an action point): its written
  // description, else the generated text
  function what(st, id) {
    const o = st.objs[id],
      sp = o && o.spell && Stats.spellAt(st, o.spell);
    if (!sp) return '';
    let t = sp.desc && sp.desc.text;
    if (!t)
      try {
        t = EngineText.spell(sp, Stats.spellCard(st, o.spell), { pool: Object.values(st.pool) }).body; // no kind / name / HP head
      } catch (e) {
        t = '';
      }
    return t ? ' (' + String(t).replace(/\s+/g, ' ').trim() + ')' : '';
  }
  // a place in words; a pile is its owner's ("your hand", "P2's GY")
  function place(W, pl, owner) {
    if (!pl) return '?';
    if (pl.at === 'board') return W.zone(pl.zone) + (pl.role && pl.role !== 'main' ? ' (' + pl.role + ')' : '');
    const pile = { gy: 'GY', deck: 'deck', hand: 'hand', exile: 'exile', extra: 'extra deck' }[pl.at];
    if (pile && (owner === 0 || owner === 1)) return W.poss(owner) + ' ' + pile;
    return { none: 'nowhere', stack: 'the stack' }[pl.at] || pl.at;
  }
  // one event as a line (null = nothing worth a line)
  function line(st, ev, seat) {
    const W = words(st, seat),
      n = W.name;
    switch (ev.type) {
      case 'step':
        return '· ' + W.poss(ev.player) + ' ' + (STEPS[ev.step] || ev.step) + ' step';
      case 'turnStart':
        return '— ' + W.poss(ev.player) + ' turn starts —';
      case 'turnEnd':
        return W.poss(ev.player) + ' turn ends';
      case 'combatStart':
        return W.Player(ev.player) + ' enter' + (seat === ev.player ? '' : 's') + ' combat';
      case 'combatEnd':
        return 'Combat ends';
      case 'apGained':
        return W.Player(ev.player) + ' gain' + (seat === ev.player ? '' : 's') + ' an action point';
      case 'apSpent':
        return (
          W.Player(ev.player) +
          ' spend' +
          (seat === ev.player ? '' : 's') +
          ' an action point (' +
          (st.objs[ev.why] ? n(ev.why) : ev.why) +
          ')'
        );
      case 'move': {
        const how = ev.as || ev.by || '';
        if (ev.to && ev.to.at === 'stack' && (ev.from.at === 'none' || how === 'cast')) return null; // the cast / activate / trigger line says it
        if (ev.to && ev.to.at === 'none' && st.objs[ev.what] && st.objs[ev.what].type !== 'summon') return null; // left the stack
        const own = st.objs[ev.what] ? st.objs[ev.what].owner : null,
          n = () => W.moved(ev);
        // an arrival on the board is a summon (owner 2026-12-13): where it came from, unless from nowhere (a Lesser Summon)
        const fx = moveEffects(W, ev);
        if (ev.from && ev.from.at !== 'board' && ev.to.at === 'board')
          return (
            n() +
            ' enters ' +
            place(W, ev.to, own) +
            (ev.from.at === 'none' ? '' : ' from ' + place(W, ev.from, own)) +
            fx
          );
        if (ev.to && ev.to.at === 'none') return n() + ' vanishes (' + place(W, ev.from, own) + ')' + fx;
        return n() + ': ' + place(W, ev.from, own) + ' → ' + place(W, ev.to, own) + (how ? ' (' + how + ')' : '') + fx;
      }
      case 'map': {
        // owner 2026-12-17: a map changed the game without a line. The player line names what did it; the statement's own words
        // (card text, may hold node words) are for the debug log (ev.text)
        const src = ev.source != null ? n(ev.source) : null,
          until =
            { endOfTurn: ' until the end of the turn', leaves: ' until it leaves the board', never: '' }[ev.until] ||
            '';
        return (
          up(n(ev.on)) +
          ' is affected by ' +
          (src || 'an effect') +
          (ev.spell && ev.spell !== src ? ' (' + ev.spell + ')' : '') +
          until
        );
      }
      case 'mapEnded':
        return (
          (ev.source != null ? 'The effect of ' + n(ev.source) : 'An effect') +
          ' on ' +
          n(ev.on) +
          ' ends (' +
          ev.map +
          ')'
        );
      case 'cast':
        return (
          W.Player(ev.player) +
          ' cast' +
          (seat === ev.player ? '' : 's') +
          ' ' +
          n(ev.what) +
          (ev.free ? ' for free' : '')
        );
      case 'activate':
        return W.Player(ev.player) + ' activate' + (seat === ev.player ? '' : 's') + ' ' + n(ev.what);
      case 'trigger':
        return 'Trigger: ' + n(ev.what) + ' goes on the stack' + what(st, ev.what);
      case 'triggerFailed':
        return (
          'Trigger of ' +
          n(ev.self) +
          ' (' +
          ((ev.spell && (Stats.spellAt(st, ev.spell) || {}).name) || spellName(st, ev.self, 'trigger', ev.index)) +
          ') not used: ' +
          (REASONS[ev.why] || ev.why)
        );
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
        return n(ev.what) + ' is countered' + (ev.hp != null ? ' (stack HP ' + ev.hp + ' when it would resolve)' : '');
      case 'stackHit':
        return n(ev.what) + ' takes ' + ev.n + ' stack damage' + (ev.source ? ' from ' + n(ev.source) : '');
      case 'attack':
        return n(ev.what) + ' attacks';
      case 'attackCancelled':
        return n(ev.what) + ' is cancelled';
      case 'damage': {
        const who = typeof ev.what === 'number' ? W.Player(ev.what) : n(ev.what);
        return (
          who +
          ' take' +
          (ev.what === seat ? '' : 's') +
          ' ' +
          ev.n +
          ' damage' +
          (ev.source != null ? ' from ' + n(ev.source) : '') +
          (ev.flags && ev.flags.length ? ' (' + ev.flags.join(', ') + ')' : '') +
          hpLeft(ev, -1)
        );
      }
      case 'healed':
        return n(ev.what) + ' heals ' + ev.n;
      case 'paid':
        return (
          (typeof ev.what === 'number' ? W.Player(ev.what) : n(ev.what)) +
          ' pay' +
          (ev.what === seat ? '' : 's') +
          ' ' +
          ev.n +
          ' life' +
          hpLeft(ev, -1)
        );
      case 'life':
        return W.Player(ev.what) + ' gain' + (ev.what === seat ? '' : 's') + ' ' + ev.n + ' life' + hpLeft(ev, 1);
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
          (ev.about != null ? ' for ' + n(ev.about) : '') +
          ': pick ' +
          ev.n
        );
      case 'answer':
        // worded when it was answered, as each seat saw it then (owner 2026-12-15: "h5d7286b2", "t1, t0" meant nothing)
        if (ev.say) return ev.say[seat === 0 || seat === 1 ? seat : 2];
        return W.Player(ev.player) + ' answer' + (seat === ev.player ? '' : 's') + ': ' + W.list(ev.ids);
      case 'back':
        return W.Player(ev.player) + ' take' + (seat === ev.player ? '' : 's') + ' the last answer back';
      case 'cancel':
        return W.Player(ev.player) + ' cancel' + (seat === ev.player ? '' : 's') + ' ' + n(ev.card);
      case 'pass':
        return W.Player(ev.player) + ' pass' + (seat === ev.player ? '' : 'es');
      case 'window':
        return '· stop: ' + ev.kind + ' (' + ev.stage + ')';
      case 'windowClosed':
      case 'putting': // frames (owner 2026-12-17): the cast / resolve lines say it; the debug log shows them
      case 'resolving':
        return null;
      case 'reveal':
        return n(ev.what) + ' revealed to ' + (ev.to.length > 1 ? 'both players' : W.player(ev.to[0]));
      case 'arrivalRefused': {
        // a main arrival that canArrive refused (owner 2026-12-17: not a silent failure), with the card whose map refused it
        const what =
            ev.what != null && st.objs[ev.what] ? n(ev.what) : (st.pool[ev.cardId] || {}).name || 'a Lesser Summon',
          by = ev.source == null ? 'a rule' : n(ev.source),
          src = by === 'a hidden card' ? 'a hidden source' : by;
        return (
          what[0].toUpperCase() +
          what.slice(1) +
          ' can’t arrive on the board for ' +
          W.player(ev.player) +
          ': ' +
          src +
          (ev.spell ? ' (' + ev.spell + ')' : '') +
          ' stops it'
        );
      }
      case 'declared':
        return (
          W.Player(ev.player) +
          ' declare' +
          (seat === ev.player ? '' : 's') +
          (ev.kind === 'type' ? ' the type ' : ' ') +
          ev.name
        );
      case 'reorder':
        return (
          W.Player(ev.player) +
          ' reorder' +
          (seat === ev.player ? '' : 's') +
          ' the top ' +
          ev.n +
          ' of ' +
          W.poss(ev.whose) +
          ' deck'
        );
      case 'shuffle': // owner 2026-12-16: every shuffle read "your foe's deck" (the event names the player as who)
        return W.poss(ev.who != null ? ev.who : ev.player != null ? ev.player : ev.whose) + ' deck is shuffled';
      case 'deckTop': {
        // a draw (always) or a mill that ran short (owner 2026-12-16): how many, and why the cards came
        const verb = (ev.as === 'mill' ? 'mill' : 'draw') + (seat === ev.who ? '' : 's'),
          how =
            ev.how === 'step'
              ? 'draw step'
              : ev.how === 'action'
                ? 'Draw action'
                : ev.source != null && st.objs[ev.source]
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
        // a spell resolved with nothing to work with (owner 2026-12-16)
        const who = ev.what && st.objs[ev.what] ? n(ev.what) : 'A spell';
        if (ev.kind === 'target')
          return (
            who +
            ': ' +
            (ev.gone.length > 1 ? 'its targets are' : 'its target is') +
            ' no longer there or no longer legal (' +
            ev.gone.map(n).join(', ') +
            ')'
          );
        const said = seat == null || seat === ev.player ? ev.prompt : ev.prompt1;
        if (ev.kind === 'check')
          return (
            who +
            ' does nothing (not met: ' +
            String(said || 'its condition')
              .replace(/\s+/g, ' ')
              .trim() +
            ')' +
            (ev.self != null && ev.selfAt
              ? '; this card' + // the spell's own card: named at the start of the line (in a deck its name is hidden)
                (ev.selfAt.at === 'stack'
                  ? ' is on the stack now'
                  : ev.selfAt.at === 'board'
                    ? ' is on the board now (' + place(W, ev.selfAt, ev.selfOwner) + ')'
                    : ' is in ' + place(W, ev.selfAt, ev.selfOwner) + ' now')
              : '')
          );
        const txt = said && String(said).replace(/\s+/g, ' ').trim();
        return who + ' finds nothing' + (!txt ? ' to pick' : ev.quoted ? ' ("' + txt + '")' : ' (' + txt + ')');
      }
      case 'coinToss':
        return W.Player(ev.winner) + ' win' + (seat === ev.winner ? '' : 's') + ' the coin toss';
      case 'gameOver':
        return (
          'Game over: ' +
          (ev.winner == null ? 'a draw' : W.player(ev.winner) + ' won') +
          (ev.why ? ' (' + ev.why + ')' : '')
        );
      default: {
        const c = Object.assign({}, ev);
        delete c.seq;
        return ev.type + ' ' + JSON.stringify(c);
      }
    }
  }
  const up = t => (t ? t[0].toUpperCase() + t.slice(1) : t);
  // what a move started or ended (owner 2026-12-17): its maps that ended, passives that started / stopped working
  function moveEffects(W, ev) {
    const out = [];
    if (ev.passivesOn) out.push('its passives start: ' + ev.passivesOn.join(', '));
    if (ev.passivesOff) out.push('its passives stop: ' + ev.passivesOff.join(', '));
    if (ev.mapsEnded)
      out.push('effects on it end: ' + ev.mapsEnded.map(m => (m.source != null ? W.name(m.source) : m.map)).join(', '));
    return out.length ? ' — ' + out.join('; ') : '';
  }
  // ": 20 → 15 HP" after a damage / life line (owner 2026-12-15); sign: -1 lost, 1 gained
  const hpLeft = (ev, sign) =>
    typeof ev.left === 'number' ? ': ' + (ev.left - sign * ev.n) + ' → ' + ev.left + ' HP' : '';
  // an answer in words, for one seat (null = all), from the state it was asked in (owner 2026-12-15): what it answers (the
  // question's kind and the object asking) and the picks as that seat saw them then: a card by name where it could see it, else
  // where it was ("a card in your foe's hand"); zones, yes / no, modes by their labels, the order question by the triggers' names
  function answerWords(st, c, ids, p, seat) {
    const W = words(st, seat),
      ab = c.about || {},
      s = c.step || {},
      asker = ab.trigger
        ? ab.trigger.self
        : s.kind === 'resolve'
          ? st.stack[0]
          : s.cmd
            ? s.cmd.card || s.cmd.obj
            : null,
      who = W.Player(p),
      es = seat === p ? '' : 's';
    const PILE = { hand: 'hand', deck: 'deck', extra: 'extra deck' },
      SEEN_PILE = { gy: 'GY', exile: 'exile' };
    const pick = id => {
      if (st.zones[id]) return W.zone(id);
      if (id === 'yes' || id === 'no') return id;
      if (/^mode\d+$/.test(id) && ab.labels) return '"' + (ab.labels[+id.slice(4)] || id) + '"';
      if (/^t\d+$/.test(id) && ab.triggers) {
        const t = ab.triggers[+id.slice(1)];
        const sp = t && Stats.spellAt(st, t.spell);
        const by = t && t.by && (t.by.ev && t.by.ev.type === 'move' ? W.moved(t.by.ev) : W.name(t.by.ids[0]));
        return t ? W.name(t.self) + ': ' + ((sp && sp.name) || 'trigger') + (by ? ' (set off by ' + by + ')' : '') : id;
      }
      const o = st.objs[id];
      if (!o) return W.name(id);
      const name = W.name(id);
      if (name !== 'a hidden card') {
        const pile = o.place && ((o.owner === seat && PILE[o.place.at]) || SEEN_PILE[o.place.at]);
        return name + (pile ? ' (' + W.poss(o.owner) + ' ' + pile + ')' : '');
      }
      return o.place && PILE[o.place.at] ? 'a card from ' + W.poss(o.owner) + ' ' + PILE[o.place.at] : name;
    };
    const what = asker != null && st.objs[asker] ? W.name(asker) : null,
      list = ids.length ? ids.map(pick).join(', ') : 'nothing',
      forWhat = what ? ' for ' + what : '';
    switch (ab.kind) {
      case 'order': {
        const left = c.options.filter(x => !ids.includes(x));
        return (
          who +
          ' order' +
          es +
          ' the triggers: ' +
          list +
          (left.length ? ' (left out: ' + left.map(pick).join(', ') + ')' : '')
        );
      }
      case 'may':
        return who + ' say' + es + ' ' + list + ' to ' + (what || 'a trigger');
      case 'mode':
        return who + ' choose' + es + ' ' + list + forWhat;
      case 'material':
        return (
          who +
          ' pick' +
          es +
          ' material ' +
          ab.i +
          ' of ' +
          ab.of +
          (st.objs[ab.card] ? ' for ' + W.name(ab.card) : forWhat) +
          ': ' +
          list
        );
      case 'target':
        return who + ' target' + es + ' ' + list + forWhat;
      case 'reorder':
        return who + ' put' + es + ' them back in this order: ' + list;
      default:
        if (ids.length && ids.every(id => st.zones[id])) return who + ' choose' + es + ' ' + list + forWhat;
        return who + ' pick' + es + ' ' + list + forWhat;
    }
  }
  function spellName(st, self, kind, i) {
    const o = st.objs[self],
      c = o && st.pool[o.cardId || (o.source && o.source.cardId)],
      sp = c && (c[kind] || [])[i];
    return (sp && sp.name) || kind + ' ' + (i + 1);
  }
  // the lines of st.events from index `from` on
  const events = (st, from, seat) =>
    st.events
      .slice(from || 0)
      .map(e => line(st, e, seat == null ? null : seat))
      .filter(Boolean);
  // the small lines (owner 2026-12-15: the in-game log shows them only with "All events"): plain moves between piles (draws,
  // mills, materials; an arrival on or departure from the board is not small), shuffles, questions asked, passes, stops, action
  // points, steps
  const MINOR = ['move', 'shuffle', 'choice', 'pass', 'window', 'apGained', 'apSpent', 'step', 'turnStart', 'reorder'];
  const minor = e =>
    MINOR.includes(e.type) &&
    !(e.type === 'move' && ((e.to && e.to.at === 'board') || (e.from && e.from.at === 'board')));
  // the same lines with that tag: [{t, minor}]
  const tagged = (st, from, seat) =>
    st.events
      .slice(from || 0)
      .map(e => ({ t: line(st, e, seat == null ? null : seat), minor: minor(e), answer: e.type === 'answer' }))
      .filter(x => x.t);
  return { line, events, tagged, words, answerWords };
})();
