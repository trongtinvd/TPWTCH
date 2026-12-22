// narrate.js - engine: names objects as a seat saw them (words) and the answers to questions (answerWords); a line of the log =
// js/engine/events.js (what that seat may know) + js/game/log-words.js (the words). Was: the game's events as plain English lines, for logs and debugging (owner 2026-12-12: the log only
// showed commands; failures, damage, moves and what a question was about never reached it). Pure (no DOM), so the manager writes
// each seat's event log with it and `node tests/run.js --trace=FILE` prints a replay with it.
// seat 0 / 1: that seat's words ("you", "your foe") and only what it may see (a hidden card is "a hidden card", a cloud hides its
// summon: EngineView.idFor); seat null: everything, players named P1 / P2 (a debug trace).
const EngineNarrate = (function () {
  const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'];
  const SPELL_REF = /^\w+:(activate|trigger|passive|default)(?::\d+)?$/; // a spell by its place in its card's file (Stats.spellAt)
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
        return Targets.sees(st, zone, seat);
      } catch (e) {
        return false;
      }
    };
    // own: the owner of the card; this seat's own hand counts as seen by this seat (owner 2026-12-15: a material from your hand
    // going into your deck read "a hidden card" in your own log)
    const seen = (p, own) =>
      !!p &&
      ((SEEN.includes(p.at) && !p.down) ||
        (p.down && seat != null && own === seat) ||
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
  // one event as a line for one seat (null = a debug trace; nothing worth a line = null). The words live in js/game/log-words.js
  // (owner 2026-12-17, the logging rework): the engine only turns the event into what that seat may know (js/engine/events.js)
  const line = (st, ev, seat) => LogWords.line(EngineEvents.forSeat(st, ev, seat), seat == null ? null : seat);
  // the same at the debug level (every event, its step, seq, frame and ids)
  const debug = (st, ev, seat) => LogWords.debug(EngineEvents.forSeat(st, ev, seat), seat == null ? null : seat);
  // an answer in words, for one seat (null = all), from the state it was asked in (owner 2026-12-15): what it answers (the
  // question's kind and the object asking) and the picks as that seat saw them then: a card by name where it could see it, else
  // where it was ("a card in your foe's hand"); zones, yes / no, modes by their labels, the order question by the triggers' names
  // asked: the state at the question, when a pick is something the step made (it is put back while the question waits: Stack.preview)
  function answerWords(st, c, ids, p, seat, asked) {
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
    const PILE = { hand: 'hand', deck: 'deck', extra: 'extra deck', exile: 'exile' },
      SEEN_PILE = { gy: 'GY', exile: 'exile' };
    const pick = id => {
      if (st.zones[id]) return W.zone(id);
      if (id === 'yes' || id === 'no') return id;
      // a mode by its label (keyed by its option id; owner 2026-12-17: the log read "mode1"), else "option 1"
      if (/^mode\d+$/.test(id)) {
        const l = ab.labels && ab.labels[id];
        return l && l !== id ? '"' + String(l).replace(/\s+/g, ' ').trim() + '"' : 'option ' + id.slice(4);
      }
      if (/^t\d+$/.test(id) && ab.triggers) {
        const t = ab.triggers[+id.slice(1)];
        const sp = t && Stats.spellAt(st, t.spell);
        const by = t && t.by && (t.by.ev && t.by.ev.type === 'move' ? W.moved(t.by.ev) : W.name(t.by.ids[0]));
        return t ? W.name(t.self) + ': ' + ((sp && sp.name) || 'trigger') + (by ? ' (set off by ' + by + ')' : '') : id;
      }
      const o = st.objs[id];
      if (!o) {
        const [, kind] = SPELL_REF.exec(id) || [],
          sp = kind && Stats.spellAt(st, id);
        if (sp) {
          const word = { activate: 'ability', default: 'spell' }[kind] || kind;
          return (Stats.spellCard(st, id) || {}).name + ': ' + (sp.name || word);
        }
        return asked && asked.objs[id] ? words(asked, seat).name(id) : W.name(id);
      }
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
      case 'arrange': {
        // the cards above "deck" back on top, the ones below it to the bottom (owner 2026-12-19)
        const cut = ids.indexOf('deck'),
          top = (cut < 0 ? ids : ids.slice(0, cut)).filter(x => x !== 'deck'),
          under = cut < 0 ? [] : ids.slice(cut + 1);
        const deck = ab.whose === seat ? 'your deck' : W.poss(ab.whose) + ' deck';
        return (
          who +
          ' put' +
          es +
          (top.length ? ' ' + top.map(pick).join(', ') + ' on top of ' + deck : '') +
          (top.length && under.length ? ' and' : '') +
          (under.length ? ' ' + under.map(pick).join(', ') + ' at the bottom of ' + deck : '') +
          (!top.length && !under.length ? ' nothing back' : '')
        );
      }
      default:
        if (ids.length && ids.every(id => st.zones[id])) return who + ' choose' + es + ' ' + list + forWhat;
        return who + ' pick' + es + ' ' + list + forWhat;
    }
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
  return { line, debug, events, tagged, words, answerWords };
})();
