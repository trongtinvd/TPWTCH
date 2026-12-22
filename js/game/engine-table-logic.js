// engine-table-logic.js - the dev table's pure part (no DOM, tested): labels for commands and choice options, legal commands
// grouped by the object they belong to, the layout of a seat's board. The screen (js/screens/engine-table.js) only draws these.
const EngineTableLogic = (function () {
  const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'];
  const STEPS = { start: 'Start', main: 'Main' }; // the avatar turn's steps (owner 2026-12-18)
  // a name for an id: a hidden card (a stub, or a real id this seat cannot see: the log of the other seat's answers) says so
  const nameOf = (v, id) =>
    v.objs[id] ? v.objs[id].name || 'a hidden card' : /^c\d+$/.test(id) ? 'a hidden card' : id;
  // a zone key as words: "your middle front" / "foe's index back"
  function zoneName(v, key) {
    const z = v.zones[key];
    if (!z) return String(key);
    return (z.owner === v.seat ? 'your ' : "foe's ") + FINGERS[z.column] + ' ' + z.row;
  }
  // a choice option as words: an object's name, a zone, a player, yes / no
  function optionLabel(v, x) {
    if (typeof x === 'number') return x === v.seat ? 'you' : 'foe';
    if (String(x).startsWith('name:')) return x.slice(5); // a declared card name
    if (String(x).startsWith('type:')) return x.slice(5); // a declared type (owner 2026-12-17)
    if (x === 'deck' && ((v.choice || {}).about || {}).kind === 'arrange') return 'the deck'; // owner 2026-12-19
    const labels = ((v.choice || {}).about || {}).labels;
    if (labels && labels[x]) return labels[x]; // a mode, by the words the engine sent
    if (v.objs[x]) return nameOf(v, x);
    if (v.zones[x]) return zoneName(v, x);
    return nameOf(v, String(x));
  }
  // what a pending choice asks for
  function choiceTitle(v, c, n) {
    const a = c.about || {};
    switch (a.kind) {
      case 'order':
        return 'Order the triggers'; // the 3D board says how its rows read (owner 2026-12-16)
      case 'may':
        return 'Use this trigger?';
      case 'sayYes':
        // the written text says what the yes is for (owner 2026-12-22, War Drum)
        return a.prompt
          ? (v.objs[a.it] && v.objs[a.it].name ? v.objs[a.it].name + ': ' : '') + a.prompt
          : (v.objs[a.it] && v.objs[a.it].name ? v.objs[a.it].name + ': yes' : 'Yes') + ' or no?';
      case 'mode':
        return 'Choose a mode';
      case 'pick':
      case 'target':
        return a.prompt ? a.prompt + ':' : 'Choose ' + n + ':';
      case 'name':
        return 'Declare a card name:';
      case 'type':
        return 'Declare a type:';
      case 'arrange':
        return a.bottom
          ? 'Put each card on top of ' + (a.whose === v.seat ? 'your' : "your foe's") + ' deck or at its bottom:'
          : 'Put them back on top of ' + (a.whose === v.seat ? 'your' : "your foe's") + ' deck in any order:';
      case 'material':
        return 'Material ' + a.i + ' of ' + a.of + ' for ' + nameOf(v, a.card) + ':';
      default:
        return 'Choose ' + n + ':';
    }
  }
  // an engine error code as words (the engine only sends codes; the wording is the client's)
  const REASONS = {
    over: 'the game is over',
    choice: 'a question must be answered first',
    cancel: 'this can no longer be taken back',
    answerCount: 'pick the number asked for',
    answerOption: 'that is not one of the options',
    answerTwice: 'each option only once',
    turn: 'not your turn',
    open: 'a response window is open',
    priority: 'you do not have priority',
    step: 'not in this step',
    ap: 'not enough action points',
    target: 'no legal target',
    cost: 'the cost cannot be paid',
    cond: 'its condition is not met',
    once: 'already used this turn',
    forbidden: 'an effect forbids casting it',
    back: 'that answer can no longer be taken back',
    botError: 'the bot hit an engine error on every action it tried and stopped; export the log to report it',
  };
  // an engine error (owner 2026-12-18): the command threw and was refused, the game put back; the message is in the debug log
  const reason = code =>
    REASONS[code] ||
    (/^threw\b/.test(String(code)) ? 'an engine error (the game was put back; export the log to report it)' : code);
  // can the picks be sent as the answer? how many the choice wants, as words
  const ready = (c, k) => k >= c.min && k <= c.n;
  const wants = c => (c.min === c.n ? '' + c.n : c.min + ' to ' + c.n);
  // the count on a Confirm button (owner 2026-12-17: "Confirm (3/0 to 3)" read badly): picked / at most, and the least when above 0
  // and not the same as the most: "1/1", "3/3" (up to 3), "2/3, at least 1"
  const counter = (c, k) => k + '/' + c.n + (c.min > 0 && c.min < c.n ? ', at least ' + c.min : '');
  // a command as a button label
  function label(v, cmd) {
    switch (cmd.t) {
      case 'pass':
        return 'Pass';
      case 'draw':
        return 'Draw';
      case 'cast':
        return 'Cast ' + (cmd.cardName || nameOf(v, cmd.card));
      case 'activate':
        if (cmd.obj === 'player') {
          // the player's own spell (the avatar update: the Combat / Passing spells), by its name
          const a = (((v.players || [])[v.seat] || {}).abilities || [])[cmd.i];
          return a && a.name ? a.name : 'Player spell #' + (cmd.i + 1);
        }
        return 'Activate ' + (cmd.objName || nameOf(v, cmd.obj)) + ' #' + (cmd.i + 1);
      case 'attack':
        return 'Attack with ' + (cmd.objName || nameOf(v, cmd.obj));
      case 'cancel':
        return 'Cancel';
      case 'back':
        return 'Back';
      case 'surrender':
        return 'Surrender';
      case 'devAdd':
        return cmd.cardId
          ? 'Card Builder: added ' + (cmd.name || cmd.cardId) + ' to the hand'
          : 'Card Builder: added a card';
      case 'answer':
        return 'Answer: ' + ((cmd.ids || []).map(x => optionLabel(v, x)).join(', ') || 'nothing');
      default:
        return cmd.t;
    }
  }
  // a button on its object: Cast / Activate #2 / Attack
  const short = cmd =>
    cmd.t === 'cast'
      ? 'Cast'
      : cmd.t === 'attack'
        ? 'Attack'
        : cmd.t === 'activate'
          ? 'Activate #' + (cmd.i + 1)
          : cmd.t;
  // actions -> {general: [cmd], by: {objId: [cmd]}} (cast / activate / attack sit on their object)
  function group(actions) {
    const out = { general: [], by: {} };
    for (const cmd of actions) {
      const id = cmd.card || cmd.obj;
      if (id) (out.by[id] = out.by[id] || []).push(cmd);
      else out.general.push(cmd);
    }
    return out;
  }
  // a seat's board, top to bottom as that seat sees it: foe back, foe front, own front, own back; columns thumb..pinky for both
  // (the presentation flips the foe's hand so facing zones line up, owner 2026-12-05)
  function rows(v) {
    const me = v.seat,
      foe = 1 - me,
      key = (o, row, c) => Object.values(v.zones).find(z => z.owner === o && z.row === row && z.column === c);
    return [
      [foe, 'back'],
      [foe, 'front'],
      [me, 'front'],
      [me, 'back'],
    ].map(([o, row]) => ({ owner: o, row, zones: [0, 1, 2, 3, 4].map(c => key(o, row, c)) }));
  }
  // one line about the turn
  function turnLine(v) {
    const t = v.turn,
      who = p => (p === v.seat ? 'you' : 'foe');
    if (v.result)
      return (
        'Game over: ' +
        (v.result.winner == null ? 'draw' : who(v.result.winner) + ' won') +
        (v.result.why ? ' (' + (v.result.why === 'deck' ? 'empty deck' : v.result.why) + ')' : '')
      );
    return (
      'Turn ' +
      t.n +
      ' (' +
      who(t.player) +
      ') · ' +
      (STEPS[t.step] || t.step) +
      ' · priority: ' +
      who(t.priority) +
      (t.window ? ' · window' : '')
    );
  }
  return {
    FINGERS,
    zoneName,
    optionLabel,
    choiceTitle,
    label,
    short,
    group,
    rows,
    turnLine,
    reason,
    ready,
    wants,
    counter,
  };
})();
