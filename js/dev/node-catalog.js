// node-catalog.js - DEV ONLY: the node catalog of the Card Builder (js/dev/card-builder.js), plus the card data shape and its validator
// (no THREE, no DOM: headless tested). Agreed 2026-12-05 (project doc HANDOFF_summons_redesign.md): cards are one-use wands (frames)
// holding spells; a spell is a list of statements read top to bottom; every statement is an expression tree in prefix order:
// ["dealDamage", ["target", "me", ["summons", "foe", "board", "all"], ["value", 1], "required"], ["value", 3], "normal"].
// Everything returns a number at run time (0 / empty set = falsy), but the validator keeps real types and rejects wrong ones.
// The catalog is DATA: the node engine (not built yet) will get one handler per node id. Nothing here runs a card.
const NodeCatalog = (function () {
  // ---- value types. A slot of type T accepts a node whose return type is in ACCEPTS[T]. 'any' = a spell parameter (its real type
  // is known when the card loads)
  const ACCEPTS = {
    action: ['action', 'num', 'any'], // a statement; a number works too (Then: a falsy step stops the chain)
    num: ['num', 'player', 'any'], // a player is the number 0 / 1 (compare players: equal(controller(it), player(foe)))
    str: ['str', 'any'],
    obj: ['obj', 'player', 'any'], // one game object
    set: ['set', 'obj', 'player', 'any'], // a set of game objects (summons, cards, zones, stack objects, players)
    player: ['player', 'set', 'any'], // a set of players works too (players(any), a target among players)
    passive: ['passive'],
    event: ['event'],
    arg: ['arg'],
    any: ['action', 'num', 'str', 'obj', 'set', 'player', 'any'],
  };
  const CATS = [
    {
      id: 'summon',
      label: 'Summon',
      doc: 'Make Summons (persistent) and Lesser Summons (vanish when they leave the board).',
    },
    { id: 'effect', label: 'Effect', doc: 'Change the game: draw, damage, life, move, counters...' },
    { id: 'passive', label: 'Passive', doc: 'Continuous effects. Only in passive spells.' },
    { id: 'event', label: 'Trigger event', doc: 'What a trigger spell waits for (its "when" slot).' },
    { id: 'function', label: 'Flow', doc: 'then, combine, if, forEach, forPicked, repeat: combine simple spells.' },
    { id: 'set', label: 'Sets & targets', doc: 'Targets, picks and sets of game objects.' },
    { id: 'value', label: 'Values', doc: 'Read a number or a text from the game.' },
    { id: 'math', label: 'Math', doc: 'Arithmetic and logic. Bad input (÷0, sqrt of negative, log of 0) gives 0.' },
    { id: 'meta', label: 'Meta', doc: 'Capsule, parameters, force execute, read early, notes.' },
  ];
  // ---- argument shorthands. kind 'slot' = a child node of a type; 'enum' = an inline choice; 'lit' = an inline literal; rest = the
  // last argument repeats (a list of children)
  const S = (n, t, o) => Object.assign({ n, kind: 'slot', t }, o);
  const E = (n, opts, o) => Object.assign({ n, kind: 'enum', opts }, o); // o.tail: a last argument that may be left out
  const L = (n, t, def) => ({ n, kind: 'lit', t, def }); // t: 'num' | 'str'; def: the value of a new node
  // the text a question shows its chooser (owner 2026-12-12): an optional last literal of pick / target / any / mode, never run, and
  // not part of a written description's hash (descOf); a new node leaves it out. Empty = the engine words the statement
  const ASK = () => Object.assign(L('text', 'str'), { tail: true, ask: true });
  const R = (n, t) => ({ n, kind: 'slot', t, rest: true });
  const WHO = ['me', 'foe', 'any'],
    PILES = ['hand', 'deck', 'gy', 'exile', 'extra'],
    MOVE_TO = ['gy', 'hand', 'deckTop', 'deckBottom', 'exile', 'exileFaceDown', 'board', 'extra'],
    STATS = ['power', 'hp'];
  const NODES = [
    // ---- Summon. The card is never the summon: these make a new Summon object
    N(
      'summonUnit',
      'summon',
      'action',
      'Summon unit',
      [S('zone', 'set', { opt: true }), E('role', ['main', 'support', 'top'])],
      'Summons this card’s unit in a zone picked from the set (empty = an empty front zone). Role top: on top of the main there, which goes beneath it. Summon Unit / Extra Deck Unit frames only.'
    ),
    N(
      'summonEnchantment',
      'summon',
      'action',
      'Summon enchantment',
      [S('zone', 'set', { opt: true }), E('role', ['main', 'support', 'top'])],
      'Summons this card’s enchantment in a zone picked from the set (empty = an empty back zone). Summon Enchantment frame only.'
    ),
    N(
      'summonLesserUnit',
      'summon',
      'action',
      'Summon lesser unit',
      [L('cardId', 'str'), S('zone', 'set', { opt: true }), S('name', 'str', { opt: true, tail: true })],
      'Creates the Lesser Summon of the token frame with this id (looked up like a capsule). Vanishes when it leaves the board. name (optional): it is printed with this name instead (amass X).'
    ),
    N(
      'summonLesserEnchantment',
      'summon',
      'action',
      'Summon lesser enchantment',
      [L('cardId', 'str'), S('zone', 'set', { opt: true })],
      'Creates the lesser enchantment of the token frame with this id, in the back row. Vanishes when it leaves the board.'
    ),
    // ---- Effects
    N('draw', 'effect', 'action', 'Draw', [S('who', 'player'), S('n', 'num')], 'The player draws n cards.'),
    N(
      'mill',
      'effect',
      'action',
      'Mill',
      [S('who', 'player'), S('n', 'num')],
      'The top n cards of the deck go to the GY.'
    ),
    N(
      'discard',
      'effect',
      'action',
      'Discard',
      [S('who', 'player'), S('n', 'num')],
      'The player discards n cards of their choice.'
    ),
    N(
      'dealDamage',
      'effect',
      'action',
      'Deal damage',
      [S('to', 'set'), S('n', 'num'), E('mode', ['normal', 'nonLethal', 'temporary', 'temporaryNonLethal', 'combat'])],
      'Deals n damage to each object.'
    ),
    N(
      'removeDamage',
      'effect',
      'action',
      'Remove damage',
      [S('from', 'set'), S('n', 'num')],
      'Removes n damage from each object.'
    ),
    N('gainLife', 'effect', 'action', 'Gain life', [S('who', 'player'), S('n', 'num')], 'The player gains n life.'),
    N(
      'payLife',
      'effect',
      'action',
      'Pay life',
      [S('who', 'player'), S('n', 'num')],
      'The player pays n life. Paying to -1 loses the game.'
    ),
    N(
      'move',
      'effect',
      'action',
      'Move',
      [S('what', 'set'), E('to', MOVE_TO)],
      'The only zone change (destroy / bounce / spin / exile are words for it). A summon sent to a pile is a card again there. A Lesser Summon that leaves the board vanishes. exileFaceDown: only its owner sees which card it is, and its spells do not work there. deckTop / deckBottom also moves a card that is in that deck already.'
    ),
    N(
      'shift',
      'effect',
      'action',
      'Shift',
      [S('what', 'obj'), S('zone', 'set', { opt: true }), E('mode', ['all', 'horizontal', 'vertical'], { tail: true })],
      'Moves a main summon and its supports (same order) to an adjacent zone with no main (owner 2026-12-12): horizontal = left / right on its own side, vertical = up / down (its other row, or the facing zone of the other side), all = the four (default). Any row. zone = allowed zones (empty = any). Nothing dies.'
    ),
    N(
      'putBeneath',
      'effect',
      'action',
      'Put beneath',
      [S('what', 'set'), S('summon', 'set')],
      'Each object goes beneath the main summon, on top of its supports: a unit, enchantment or extra deck unit card is summoned there as a support, any other card lies there as a plain card (it never rises; to its owner\u2019s pile when the main leaves). A main summon from the board brings its supports along. Returns how many went there.'
    ),
    N(
      'riseToMain',
      'effect',
      'action',
      'Rise to main',
      [S('what', 'set')],
      'A support becomes the main summon of its zone if the zone has none. It keeps its damage and statuses and does not enter.'
    ),
    N(
      'gainControl',
      'effect',
      'action',
      'Gain control',
      [S('what', 'set'), S('who', 'player'), E('until', ['leaves', 'turnEnd', 'never'])],
      'A `controller` map on each summon on the board (newest wins; older maps still read the old controller). It stays in its zone; ends when it leaves the board or at "until".'
    ),
    N(
      'addCounter',
      'effect',
      'action',
      'Add counter',
      [
        S('to', 'set'),
        S('kind', 'str'),
        S('n', 'num'),
        E('until', ['never', 'passingPut', 'turnEnd', 'myTurnEnd', 'foeTurnEnd'], { tail: true }),
      ],
      'Puts n counters of a kind on each object; with until (optional) they end then (Prisoner’s attack counters, owner 2026-12-18).'
    ),
    N(
      'removeCounter',
      'effect',
      'action',
      'Remove counter',
      [S('from', 'set'), S('kind', 'str'), S('n', 'num')],
      'Removes up to n counters of a kind.'
    ),
    N(
      'damageStack',
      'effect',
      'action',
      'Damage stack object',
      [S('what', 'set'), S('n', 'num')],
      'Damages a stack object (HP 0 resolves, -1 countered). No effect on an Attack.'
    ),
    N(
      'attack',
      'effect',
      'action',
      'Attack',
      [S('attacker', 'set')],
      'Each summon makes an extra attack down its column (an Attack stack object, no attack counter needed).'
    ),
    N('cancelAttack', 'effect', 'action', 'Cancel attack', [S('what', 'set')], 'Removes the Attack from the stack.'),
    N(
      'gainAP',
      'effect',
      'action',
      'Gain action point',
      [S('who', 'player'), S('n', 'num')],
      'The player gains n action points.'
    ),
    N(
      'spendAP',
      'effect',
      'action',
      'Spend action point',
      [S('who', 'player'), S('n', 'num')],
      'The player spends n action points (a cost).'
    ),
    N(
      'endTurn',
      'effect',
      'action',
      'End turn',
      [S('who', 'player')],
      'Ends the player’s turn when this Passing spell resolves (only in a Passing spell): nothing happens after it.'
    ),
    // owner 2026-12-19 (Deep Sea Shark)
    N(
      'activateRole',
      'effect',
      'action',
      'Activate role spell for free',
      [S('who', 'player'), E('role', ['combat', 'passing'])],
      'Puts the player’s Combat or Passing spell on the stack for free: cost not paid, once per turn ignored, no timing.'
    ),
    N(
      'revealTo',
      'effect',
      'action',
      'Look at',
      [S('who', 'player'), S('what', 'set')],
      'Reveals the cards to that player only, while they stay where they are (a shuffle ends it in a deck).'
    ),
    N(
      'lookReorder',
      'effect',
      'action',
      'Look and reorder',
      [S('who', 'player'), S('whose', 'player'), S('n', 'num'), E('where', ['top', 'topOrBottom'], { tail: true })],
      'The player looks at the top n cards of a deck and puts them back in any order: on top (top), or each on top or at the bottom (topOrBottom). One question: the cards and the deck, dragged into order (owner 2026-12-19). They stay revealed to that player.'
    ),
    N(
      'declareName',
      'effect',
      'action',
      'Declare a card name',
      [S('who', 'player'), E('kind', ['name', 'type'], { tail: true })],
      'The player names any card of the game (kind type: a type of the game\u2019s cards). Read it with "declared name" / "last declared".'
    ),
    N('reveal', 'effect', 'action', 'Reveal', [S('what', 'set')], 'Reveals the cards to both players.'),
    N('shuffle', 'effect', 'action', 'Shuffle deck', [S('who', 'player')], 'Shuffles the player’s deck.'),
    N(
      'addMap',
      'effect',
      'action',
      'Map a function',
      [
        S('what', 'set'),
        L('name', 'str', 'power'),
        S('to', 'any'),
        E('until', ['turnEnd', 'leaves', 'never', 'passingPut', 'myTurnEnd', 'foeTurnEnd']),
      ],
      'A status on each object or zone: the function "name" gives "to" for it ("previous value" = the value before). Newest wins.'
    ),
    N('win', 'effect', 'action', 'Win the game', [S('who', 'player')], 'The player wins.'),
    N(
      'passiveMap',
      'passive',
      'passive',
      'Map a function (passive)',
      [S('what', 'set'), L('name', 'str', 'visibleTo'), S('to', 'any')],
      'While this works, the function "name" gives "to" for the objects or zones of the set (King Eye).'
    ),
    // ---- Passive (only in passive spells). Buffs are their own semantic nodes: transforms touch them, never raw math
    N(
      'buff',
      'passive',
      'passive',
      'Buff',
      [S('what', 'set'), E('stat', STATS), S('n', 'num')],
      'The objects get +n to the stat while this applies (added to the value it has).'
    ),
    N(
      'setStat',
      'passive',
      'passive',
      'set stat',
      [S('what', 'set'), E('stat', STATS), S('n', 'num')],
      'The objects have the stat equal to n, whatever changed it before; later changes still apply.'
    ),
    N(
      'replaceSpell',
      'passive',
      'passive',
      'Replace spell',
      [S('what', 'set'), L('spell', 'str'), R('with', 'action')],
      'While this works, the activate or trigger spell of that name does these statements when it resolves, instead of its own (Darkness: your Value spell becomes "gain 3 AP"). me = the player who controls that spell.'
    ),
    N(
      'rename',
      'passive',
      'passive',
      'Rename',
      [S('what', 'set'), L('name', 'str')],
      'The objects’ name is this name.'
    ),
    N(
      'survivesLethal',
      'passive',
      'passive',
      'survives lethal',
      [S('what', 'set')],
      'The objects don’t die for having HP -1 or less (a spell can still move them to the GY).'
    ),
    N(
      'attacksDirectly',
      'passive',
      'passive',
      'Attacks directly',
      [S('what', 'set')],
      'The objects’ attacks skip both rows and hit the foe.'
    ),
    N(
      'cantAttack',
      'passive',
      'passive',
      'Can’t attack',
      [S('what', 'set')],
      'The objects can’t attack, by an effect neither.'
    ),
    // ---- Trigger events
    N('onEnter', 'event', 'event', 'enters the board', [S('what', 'set')], 'When one of the objects enters the board.'),
    N('onLeave', 'event', 'event', 'leaves the board', [S('what', 'set')], 'When one of the objects leaves the board.'),
    N('onDies', 'event', 'event', 'dies', [S('what', 'set')], 'When one of the objects goes from the board to the GY.'),
    N('onAttack', 'event', 'event', 'attacks', [S('what', 'set')], 'When one of the objects attacks.'),
    N(
      'onDamaged',
      'event',
      'event',
      'is damaged',
      [S('what', 'set'), E('by', ['any', 'combat', 'effect', 'attack'])],
      'When one of the objects takes damage (attack = combat damage from an attack, not a strike back).'
    ),
    N('anyEvent', 'event', 'event', 'any of', [R('events', 'event')], 'When any one of the events happens.'),
    N(
      'onGainLife',
      'event',
      'event',
      'gains life',
      [S('who', 'player')],
      'When the player gains life (event amount = how much).'
    ),
    N(
      'onTurnStart',
      'event',
      'event',
      'turn starts',
      [S('whose', 'player')],
      'At the start of the player’s turn: only in a Value spell (other cards use onRoleSpell(whose, value, resolved)).'
    ),
    // the avatar update (owner 2026-12-18): a player's Value / Combat / Passing spell put on the stack or resolved
    N(
      'onRoleSpell',
      'event',
      'event',
      'role spell',
      [S('whose', 'player'), E('role', ['value', 'combat', 'passing']), E('when', ['put', 'resolved'])],
      'When the player’s Value / Combat / Passing spell is put on the stack (put) or resolves (resolved).'
    ),
    N('onDraw', 'event', 'event', 'draws', [S('who', 'player')], 'When the player draws a card.'),
    N('onCast', 'event', 'event', 'casts a spell', [S('who', 'player')], 'When the player puts a spell on the stack.'),
    N(
      'onMove',
      'event',
      'event',
      'moves',
      [
        S('what', 'set'),
        E('from', ['any', 'board', 'main', 'support', 'hand', 'deck', 'extra', 'gy', 'exile', 'stack']),
        E('to', ['any', 'board', 'main', 'support', 'hand', 'deck', 'extra', 'gy', 'exile', 'stack', 'vanish']),
      ],
      'When one of the objects changes place (shift and main ↔ support included). onEnter / onLeave / onDies are shorthands of it.'
    ),
    // ---- Flow
    N(
      'then',
      'function',
      'action',
      'then',
      [R('do', 'action')],
      'Runs a; if truthy runs the next, and so on. Returns 1 if the last step ran truthy, else 0.'
    ),
    N(
      'combine',
      'function',
      'action',
      'combine',
      [R('do', 'action')],
      'Runs all; returns a bitmask of the ones that succeeded (first = highest bit, max 31). Read it with bit / stepsWorked.'
    ),
    N(
      'if',
      'function',
      'action',
      'if',
      [S('cond', 'num'), S('do', 'action'), S('else', 'action', { opt: true })],
      'Branch on a number (non-zero = true), read when it runs.'
    ),
    N(
      'forEach',
      'function',
      'action',
      'for each',
      [S('in', 'set'), S('do', 'action')],
      'Runs "do" once per object of the set ("it" = that object).'
    ),
    N(
      'forPicked',
      'function',
      'action',
      'for picked',
      [E('who', ['me', 'foe']), S('from', 'set'), S('n', 'num'), S('do', 'action'), ASK()],
      'forEach(pick(who, from, n), do). text (optional): what the question says.'
    ),
    N(
      'repeat',
      'function',
      'action',
      'repeat',
      [S('times', 'num'), S('do', 'action')],
      'Runs "do" n times (values read again each time).'
    ),
    N(
      'loop',
      'function',
      'action',
      'loop',
      [S('do', 'action')],
      'Runs "do" again and again until it is falsy (at most 100 runs in one spell).'
    ),
    // ---- Sets & targets
    N('self', 'set', 'obj', 'self', [], 'The card or summon this spell is on.'),
    N('it', 'set', 'obj', 'it', [], 'The current object of all / any / filter.'),
    // owner 2026-12-15 (Tearlaments Sulliek): the empty set; addMap(x, spellsOf, noObjects, ..) takes every spell of x away
    N('noObjects', 'set', 'set', 'nothing', [], 'The empty set: no objects at all (a spellsOf map to it = no spells).'),
    N(
      'isFrame',
      'value',
      'num',
      'is a card of frame',
      [S('what', 'set'), E('frame', ['spell', 'summonUnit', 'summonEnchantment', 'extraDeckUnit'])],
      '1 if every object is a card of that frame.'
    ),
    N(
      'choose',
      'function',
      'action',
      'choose a mode',
      [E('chooser', ['me', 'foe']), R('modes', 'action')],
      'The chooser picks one mode when the spell is put on the stack; only that mode runs (and only its targets are asked).'
    ),
    N(
      'chooseNow',
      'function',
      'action',
      'choose a mode now',
      [E('chooser', ['me', 'foe']), R('modes', 'action')],
      'Like choose, but the mode is picked while the effect resolves, when it gets there (it may depend on a roll or on what was drawn). Use pick in its modes, not target.'
    ),
    N(
      'mode',
      'function',
      'action',
      'mode',
      [S('cond', 'num'), S('do', 'action'), ASK()],
      'A mode of choose, offered only when cond is non-zero when the spell is put on the stack. text (optional): how the mode is shown when it is chosen, e.g. "0+: draw a card" (else what it does).'
    ),
    N(
      'castCards',
      'effect',
      'action',
      'cast cards',
      [S('cards', 'set'), E('ignore', ['none', 'cost', 'cond', 'both'])],
      'Each card is cast by its owner from where it is, on top of the stack (it can be answered), ignoring its cost and / or condition.'
    ),
    N(
      'secretly',
      'function',
      'action',
      'secretly',
      [E('who', ['me', 'foe']), S('do', 'action')],
      'Does "do" in secret: a map it puts on a card, summon or zone is known only to that player (who should be the one picking), and what they pick is not told to the other one, who sees only which cards or zones it may be on. It is revealed when it is used.'
    ),
    N(
      'loseThisSpell',
      'effect',
      'action',
      'lose this spell',
      [],
      'The object loses the granted spell that is running now (a spell an addMap on spellsOf gave it): a trap that works once. As a cost it cannot be paid twice.'
    ),
    N(
      'copySpell',
      'effect',
      'action',
      'copy spell',
      [S('what', 'set')],
      'For each card on the stack: a copy of its spell goes on the stack above it, under this spell’s controller. Nothing is paid, its targets are chosen anew. The copy was not cast and vanishes when it leaves the stack.'
    ),
    N(
      'summonLesserCopy',
      'summon',
      'action',
      'summon a Lesser copy of',
      [S('what', 'set')],
      'A Lesser Summon of each object’s card, as printed, in an empty zone of its row that you pick.'
    ),
    N(
      'castCardsAs',
      'effect',
      'action',
      'cast cards as',
      [S('who', 'player'), S('cards', 'set'), E('ignore', ['none', 'cost', 'cond', 'both'])],
      'Like cast free, but that player casts and controls the cards, whoever owns them.'
    ),
    N(
      'outerIt',
      'set',
      'obj',
      'outer it',
      [],
      'The current object of the all / any / filter around this one (its "it").'
    ),
    N('union', 'set', 'set', 'union', [R('sets', 'set')], 'Every object of the sets, each once.'),
    N(
      'except',
      'set',
      'set',
      'except',
      [S('set', 'set'), S('remove', 'set')],
      'The objects of the set that are not in "remove".'
    ),
    N('intersect', 'set', 'set', 'intersect', [S('a', 'set'), S('b', 'set')], 'The objects that are in both sets.'),
    N(
      'zoneOf',
      'set',
      'set',
      'zone of',
      [S('what', 'set')],
      'The zones the objects stand in (a zone is its own zone).'
    ),
    N(
      'summonsIn',
      'set',
      'set',
      'summons in',
      [S('zones', 'set'), E('role', ['all', 'main', 'support'])],
      'The summons standing in those zones (the main first, then its supports; plain cards put beneath count as supports).'
    ),
    N(
      'summonedOnTopOf',
      'set',
      'set',
      'summoned on top of',
      [S('what', 'set')],
      'The summon each object was summoned on top of (role top) when it last entered.'
    ),
    N(
      'printedSpells',
      'set',
      'set',
      'printed spells of',
      [L('cardId', 'str')],
      'The printed activate, trigger and passive spells of the card with this id (for a map on spellsOf; union with the previous value = add them).'
    ),
    N(
      'spellsOfKind',
      'set',
      'set',
      'spells of',
      [
        S('what', 'set'),
        E('kind', ['all', 'activate', 'trigger', 'passive']),
        S('name', 'str', { opt: true, tail: true }),
      ],
      'The activate, trigger or passive spells the objects have now (name, optional: only the spell with that name), for a map on spellsOf: passiveMap(x, spellsOf, union(previousValue(), spellsOfKind(y, trigger))) = x also has the triggers of y while the passive works.'
    ),
    N(
      'pickMaterials',
      'set',
      'set',
      'pick materials',
      [E('chooser', ['me', 'foe']), S('card', 'set'), S('from', 'set'), S('include', 'set', { tail: true })],
      'The chooser picks one object of "from" per material slot of the extra deck card (at resolution). Empty if its summon rule is not met. Include (optional): objects that must be among the materials (a Tearlaments card fusing with itself).'
    ),
    N(
      'shuffled',
      'set',
      'set',
      'shuffled',
      [S('set', 'set')],
      'The same objects in a random order. With move(.., deckBottom): put cards on the bottom of the deck in random order. Only where it runs once: not in a condition, a trigger event, a passive or the "to" of a map.'
    ),
    N(
      'randomOf',
      'set',
      'set',
      'random of',
      [S('set', 'set'), S('n', 'num')],
      'n random objects of the set (all of them if there are fewer), e.g. discard a random card. Only where it runs once, like shuffled.'
    ),
    N(
      'pickTotal',
      'set',
      'set',
      'pick a total',
      [
        E('chooser', ['me', 'foe']),
        S('from', 'set'),
        S('worth', 'num'),
        S('atLeast', 'num'),
        E('names', ['any', 'different']),
        ASK(),
      ],
      'The chooser picks objects one by one until their worth ("it" = the object) adds up to atLeast or more, so that none of them could be left out. names different: no two with the same name. Nothing if that total can not be reached, or if they stop. text (optional): what the question says.'
    ),
    N(
      'drawnByThis',
      'set',
      'set',
      'drawn by this',
      [],
      'The cards this spell has drawn so far while it resolves, wherever they are now.'
    ),
    N(
      'materialsOf',
      'set',
      'set',
      'materials of',
      [S('what', 'set')],
      'The objects that were the materials of the cast that made the summon (read from the game’s history).'
    ),
    N(
      'cardOf',
      'set',
      'set',
      'card of',
      [S('what', 'set')],
      'The card whose cast made each summon (read from the game’s history), wherever it is now. An activate or trigger spell on the stack: the card of the summon or card it came from (none for a player’s spell).'
    ),
    N(
      'players',
      'set',
      'set',
      'players',
      [E('who', ['me', 'foe', 'any'])],
      'The players as a set (any = you and your foe).'
    ),
    N(
      'player',
      'set',
      'player',
      'player',
      [E('who', ['me', 'foe', 'active', 'nonActive'])],
      'One player, seen from this spell’s controller.'
    ),
    N(
      'target',
      'set',
      'set',
      'target',
      [E('chooser', ['me', 'foe']), S('from', 'set'), S('n', 'num'), E('need', ['required', 'optional']), ASK()],
      'Chosen when put on the stack (Yu-Gi-Oh way). At resolution: those still in "from" and legal; never asked again. text (optional): what the question says, e.g. "Choose a foe unit to destroy".'
    ),
    N(
      'pick',
      'set',
      'set',
      'pick',
      [
        E('chooser', ['me', 'foe']),
        S('from', 'set'),
        S('n', 'num'),
        ASK(),
        E('need', ['required', 'optional'], { tail: true }),
      ],
      'Chosen at resolution (the UI or bot answers). text (optional): what the question says, e.g. "Select two cards to return to your hand". need optional: fewer than n, or none, may be picked ("up to 2").'
    ),
    N(
      'summons',
      'set',
      'set',
      'summons',
      [E('of', WHO), E('role', ['all', 'main', 'support', 'lesser'])],
      'The summons on the board (mains, supports, Lesser Summons). Off the board a summoned card is a card again (use cards for a pile).'
    ),
    N(
      'cards',
      'set',
      'set',
      'cards',
      [S('whose', 'player'), E('pile', PILES)],
      'The cards in a player’s pile. A summoned card that left the board is one of them; one on the board is not.'
    ),
    N(
      'zones',
      'set',
      'set',
      'zones',
      [E('of', WHO), E('row', ['front', 'back', 'any']), E('state', ['empty', 'occupied', 'any'])],
      'Board zones.'
    ),
    // owner 2026-12-19 (Gravekeeper's Trap: the cards drawn by the foe's Value spell)
    N(
      'eventSpell',
      'set',
      'set',
      'event spell',
      [],
      'Inside a trigger: the stack object whose resolution the event happened in; nothing if it happened outside one.'
    ),
    N(
      'stackObjects',
      'set',
      'set',
      'stack objects',
      [E('kind', ['any', 'spell', 'ability', 'trigger', 'attack'])],
      'Objects on the stack.'
    ),
    N(
      'filter',
      'set',
      'set',
      'filter',
      [S('set', 'set'), S('where', 'num')],
      'The objects of the set for which "where" is non-zero ("it" = the object).'
    ),
    N(
      'adjacent',
      'set',
      'set',
      'adjacent to',
      [S('what', 'set')],
      'Zones / summons next to the objects (both players).'
    ),
    N(
      'nthOldest',
      'set',
      'set',
      'nth oldest',
      [S('set', 'set'), S('n', 'num')],
      'The object at position n of the set: 1 = the oldest (deck and stack: the bottom), count(set) = the newest (deck: the top); out of range = empty.'
    ),
    N(
      'closestZones',
      'set',
      'set',
      'closest zones',
      [S('from', 'obj'), S('set', 'set')],
      'The zones of the set nearest to "from" (a zone or a summon’s zone) on the grid; ties: all of them.'
    ),
    N(
      'eventObj',
      'set',
      'set',
      'event object',
      [E('part', ['subject', 'source'])],
      'In a trigger: the object of the event, or what caused it.'
    ),
    // ---- Values
    N('value', 'value', 'num', 'value', [L('n', 'num')], 'A constant number.'),
    N('string', 'value', 'str', 'string', [L('text', 'str')], 'A constant text.'),
    N('isUnit', 'value', 'num', 'is unit', [S('what', 'set')], '1 if every object is a unit summon, else 0.'),
    // the avatar update (owner 2026-12-18): a player's Value / Combat / Passing spell on the stack (Shielded Action)
    N(
      'isRoleSpell',
      'value',
      'num',
      'is a role spell',
      [S('what', 'set')],
      '1 if every object is a Value, Combat or Passing spell on the stack, else 0.'
    ),
    N(
      'isEnchantment',
      'value',
      'num',
      'is enchantment',
      [S('what', 'set')],
      '1 if every object is an enchantment summon.'
    ),
    N('isSummon', 'value', 'num', 'is summon', [S('what', 'set')], '1 if every object is a Summon (not a card).'),
    N('isLesser', 'value', 'num', 'is lesser', [S('what', 'set')], '1 if every object is a Lesser Summon.'),
    N(
      'isIn',
      'value',
      'num',
      'is in',
      [S('what', 'set'), E('place', ['board', 'hand', 'deck', 'gy', 'exile', 'extra', 'stack'])],
      '1 if every object is there.'
    ),
    N(
      'isFaceDown',
      'value',
      'num',
      'is face down',
      [S('what', 'set')],
      '1 if every object is a card exiled face down (move to exileFaceDown); none = 0.'
    ),
    N(
      'wasDrawn',
      'value',
      'num',
      'was drawn',
      [S('what', 'set')],
      '1 if the latest move of every object was a draw (the opening hand is not drawn; any other way from the deck to the hand is no draw); none = 0. In a trigger on a move to the hand it reads that move.'
    ),
    N(
      'rollDie',
      'value',
      'num',
      'roll a die',
      [S('sides', 'num')],
      'A random whole number from 1 to sides. Only where it runs once, like shuffled. Keep it with remember to read it more than once.'
    ),
    N(
      'hasType',
      'value',
      'num',
      'has type',
      [S('what', 'set'), L('type', 'str')],
      '1 if every object has the type (any case; a type also counts as every group above it in the type vocabularies, and by their aliases: a Dog is a Mammal).'
    ),
    N(
      'typesOf',
      'value',
      'set',
      'types of',
      [S('what', 'set')],
      'The printed types of the objects, each once. Map it to give types: addMap(x, typesOf, union(previousValue(), "Aqua"), turnEnd); has type and shares type read the gained ones.'
    ),
    N(
      'sharesType',
      'value',
      'num',
      'shares a type',
      [S('what', 'set'), S('with', 'set')],
      '1 if every object of the first set has a type in common with some object of the second (exact names, any case, gained types included, never "summoned"); none = 0. shares type(x, x) = x has a type.'
    ),
    N('row', 'value', 'num', 'row of', [S('what', 'obj')], 'Front 0, back 1.'),
    N(
      'column',
      'value',
      'num',
      'column of',
      [S('what', 'obj')],
      'Column 0-4: thumb, index, middle, ring, pinky (each player’s right hand). The same for both players: same column = facing.'
    ),
    N(
      'history',
      'value',
      'num',
      'history',
      [
        S('who', 'player'),
        E('kind', [
          'draws',
          'casts',
          'summons',
          'mainSummons',
          'deaths',
          'unitDeaths',
          'toGy',
          'damageDealt',
          'damageTaken',
          'lifeGained',
          'lifePaid',
          'lifeLost',
          'mills',
          'discards',
          'attacks',
          'moves',
          'addedFromDeck',
        ]),
        E('scope', ['game', 'turn']),
      ],
      'How much of it happened to the player this game / turn (several players: the sum). lifeLost = damage taken + life paid; the opening hand is not drawn.'
    ),
    N('life', 'value', 'num', 'life of', [S('who', 'player')], 'The player’s life.'),
    N(
      'actionPoints',
      'value',
      'num',
      'action points of',
      [S('who', 'player')],
      'How many unspent action points the player has now. War Drum asks its yes / no only when there is one to spend.'
    ),
    N('power', 'value', 'num', 'power of', [S('what', 'set')], 'Power (the sum for several), rounded down.'),
    N(
      'lastPower',
      'value',
      'num',
      'last power of',
      [S('what', 'set')],
      'Power; for a summon that left the board, the power it had when it left.'
    ),
    N(
      'printedPower',
      'value',
      'num',
      'printed power of',
      [S('what', 'set')],
      'The printed power of summons and summon cards, anywhere.'
    ),
    N(
      'printedHp',
      'value',
      'num',
      'printed HP of',
      [S('what', 'set')],
      'The printed HP of summons and summon cards, anywhere.'
    ),
    N(
      'summonRuleMet',
      'value',
      'num',
      'summon rule met',
      [S('card', 'set'), S('from', 'set'), S('include', 'set', { tail: true })],
      '1 if the extra deck card’s condition holds and every material slot can be filled with a different object of "from". Include (optional): objects that must be among the materials.'
    ),
    N(
      'slotNeedsName',
      'value',
      'num',
      'slot needs a name',
      [S('card', 'set'), S('slot', 'num')],
      '1 if material slot n (1 = the first) of the extra deck card asks for a card by its name (its check reads the name). For a map on canFillSlot (King of the Swamp).'
    ),
    N(
      'howMoved',
      'value',
      'str',
      'how it last moved',
      [S('what', 'set')],
      'How the object’s latest move was made, read from the history: "effect" (by a spell’s effect), "cost" (paying a spell’s cost), "rule" or "setup". A death looks one step back, at the damage that killed it: "combat" for an attack’s damage, "effect" for a spell’s. Never moved: "". Compare with sameText.'
    ),
    N(
      'enteredFrom',
      'value',
      'str',
      'entered from',
      [S('what', 'set')],
      'Where the object came from the last time it entered the board, read from the history: "stack" (cast), "hand", "gy", "exile", "deck", "extra", "none" (a Lesser Summon). Never on the board: "". Compare with sameText.'
    ),
    N(
      'castAsTrigger',
      'value',
      'num',
      'cast as a trigger',
      [S('what', 'set')],
      '1 if every object is a card on the stack that was cast as a trigger (a default spell with a "when": Kelbek, Agido), not by a plain cast; none = 0.'
    ),
    N(
      'targetsOf',
      'set',
      'set',
      'targets of',
      [S('what', 'set')],
      'The targets the stack objects declared, each once (empty for anything else).'
    ),
    N(
      'castWithoutCost',
      'value',
      'num',
      'cast without its cost',
      [S('what', 'set')],
      '1 if every object is a card on the stack that a cast free cast with its cost skipped (a fusion casting an extra deck unit); none = 0. An extra deck unit that picks its own materials picks none then.'
    ),
    N(
      'spellUses',
      'value',
      'num',
      'spell uses',
      [S('what', 'set'), S('node', 'str'), S('with', 'str', { tail: true })],
      '1 if a spell of the objects uses that node anywhere (capsules it calls included). A card on the stack: the spell it was cast with; an activate or trigger on the stack: its own spell; anything else: all its spells. With (optional): only a node that has this word among its own arguments (move with "board" = a move onto the board). Reads only, runs nothing.'
    ),
    N(
      'wouldCastSummon',
      'value',
      'num',
      'would cast a summon',
      [S('what', 'set')],
      '1 if a castCards in a spell of the objects would cast a unit, enchantment or extra deck unit card, its cards read now (as its controller; "it" inside all / any / filter = each object of their set). Reads only: no question, no randomness used. Parameters are not known yet.'
    ),
    N(
      'damageOn',
      'value',
      'num',
      'damage on',
      [S('what', 'set'), E('from', ['any', 'combat', 'spell']), E('whose', ['any', 'me', 'foe'])],
      'The damage on the objects now (the sum), by where it came from (combat = attacks and strike back, spell = any other) and by who dealt it.'
    ),
    N('hp', 'value', 'num', 'HP of', [S('what', 'set')], 'Current HP (the sum for several).'),
    N(
      'stackPos',
      'value',
      'num',
      'stack position',
      [S('what', 'set')],
      'Position on the stack, bottom = 1; -1 if not on the stack.'
    ),
    N('stackHp', 'value', 'num', 'stack HP of', [S('what', 'set')], 'The stack HP of stack objects.'),
    N('counters', 'value', 'num', 'counters on', [S('what', 'set'), S('kind', 'str')], 'Counters of a kind (the sum).'),
    N('count', 'value', 'num', 'count', [S('set', 'set')], 'How many objects are in the set.'),
    N('name', 'value', 'str', 'name of', [S('what', 'obj')], 'The object’s name (after renames).'),
    N('declaredName', 'value', 'str', 'declared name', [], 'The card name declared last in this spell.'),
    N(
      'declaredThisTurn',
      'value',
      'str',
      'declared this turn',
      [S('what', 'set')],
      'The card name the spells of the object declared last this turn, read from the history; none this turn = "". Gravekeeper’s Trap: one trigger declares, another reads it.'
    ),
    // owner 2026-12-19 (the cards changed by the avatar update)
    N(
      'roleOf',
      'value',
      'str',
      'role of',
      [S('what', 'set')],
      'The role of a Value / Combat / Passing spell: "value", "combat" or "passing"; "" for anything else.'
    ),
    N(
      'roleSpellCount',
      'value',
      'num',
      'role spell count this turn',
      [S('who', 'player'), E('role', ['value', 'combat', 'passing']), E('when', ['put', 'resolved'])],
      'How many times this turn the player’s spell of that role was put on the stack (put) or resolved (resolved), read from the history. Deep Sea Shark: "for the first time this turn".'
    ),
    N(
      'canCastSlow',
      'value',
      'num',
      'can cast a Slow spell',
      [S('who', 'player')],
      '1 if the player could cast a Slow spell now: their own main step, no stop window, they hold priority and the stack is empty (the spell being cast is not counted). For a cost that differs with the timing (Gravekeeper’s Trap: Fast for 1 AP).'
    ),
    N(
      'mentions',
      'value',
      'num',
      'mentions',
      [S('what', 'set'), L('name', 'str')],
      '1 if one of the objects’ cards has the text in its spells (a value written in a node, capsules and checks included; its own name and descriptions do not count). "A card that mentions Exchange of the Spirit" (Keldo).'
    ),
    N(
      'sayYes',
      'value',
      'num',
      'says yes',
      [S('who', 'player'), ASK()],
      'The player answers yes (1) or no (0), when it is read. text (optional): what the question says, e.g. "Return it to the board?".'
    ),
    N(
      'hasStatus',
      'value',
      'num',
      'has status',
      [S('what', 'set'), E('kind', ['damage', 'paid', 'life', 'map', 'counter', 'revealed'])],
      '1 if one of the objects or players holds a status of that kind (damage = was dealt damage, paid = paid life).'
    ),
    N('owner', 'value', 'player', 'owner of', [S('what', 'obj')], 'The object’s owner.'),
    N('controller', 'value', 'player', 'controller of', [S('what', 'obj')], 'The object’s controller.'),
    N(
      'eventAmount',
      'value',
      'num',
      'event amount',
      [],
      'In a trigger: the event’s number (damage dealt, life gained; 1 for each card moved).'
    ),
    // ---- Math
    N('add', 'math', 'num', 'add', [R('n', 'num')], 'Sum.'),
    N(
      'subtract',
      'math',
      'num',
      'subtract',
      [R('n', 'num')],
      'a - b - c ... (variadic, so add and subtract can map to each other).'
    ),
    N('multiply', 'math', 'num', 'multiply', [R('n', 'num')], 'Product.'),
    N('divide', 'math', 'num', 'divide', [S('a', 'num'), S('b', 'num')], 'a / b, rounded down; ÷0 gives 0.'),
    N('pow', 'math', 'num', 'pow', [S('a', 'num'), S('b', 'num')], 'a to the power b, rounded down.'),
    N('sqrt', 'math', 'num', 'sqrt', [S('a', 'num')], 'Square root, rounded down; negative gives 0.'),
    N(
      'log',
      'math',
      'num',
      'log',
      [S('a', 'num'), S('base', 'num')],
      'Logarithm, rounded down; a <= 0 or a bad base gives 0.'
    ),
    N('min', 'math', 'num', 'min', [R('n', 'num')], 'The smallest.'),
    N('max', 'math', 'num', 'max', [R('n', 'num')], 'The largest.'),
    N('equal', 'math', 'num', 'equal', [S('a', 'num'), S('b', 'num')], '1 if a = b, else 0.'),
    N('greaterThan', 'math', 'num', 'greater than', [S('a', 'num'), S('b', 'num')], '1 if a > b, else 0.'),
    N('lessThan', 'math', 'num', 'less than', [S('a', 'num'), S('b', 'num')], '1 if a < b, else 0.'),
    N('and', 'math', 'num', 'and', [R('c', 'num')], '1 if every one is non-zero, else 0.'),
    N('or', 'math', 'num', 'or', [R('c', 'num')], '1 if at least one is non-zero, else 0.'),
    N('not', 'math', 'num', 'not', [S('c', 'num')], '1 if c is 0, else 0.'),
    N('sameText', 'math', 'num', 'same text', [S('a', 'str'), S('b', 'str')], '1 if the texts are equal (card names).'),
    N(
      'stepWorked',
      'math',
      'num',
      'step worked',
      [S('mask', 'action'), S('i', 'num')],
      '1 if step i of a combine succeeded (1 = the first).'
    ),
    N('stepsWorked', 'math', 'num', 'steps worked', [S('mask', 'action')], 'How many steps of a combine succeeded.'),
    // ---- Meta
    N(
      'capsule',
      'meta',
      'action',
      'capsule',
      [L('spellId', 'str'), R('args', 'arg')],
      'Runs the default spell of the card with this id, with these parameters (Noita void egg). Inlined at load; cycles are refused.'
    ),
    // owner 2026-12-15: a capsule for checks (its own node: a capsule runs a spell, a check reads a value)
    N(
      'check',
      'meta',
      'any',
      'check',
      [L('spellId', 'str'), R('args', 'arg')],
      'Reads the value of the check card with this id (its default spell: one statement that only reads the game), with these parameters. Works in conditions and trigger events. Inlined at load; cycles are refused.'
    ),
    N(
      'arg',
      'meta',
      'arg',
      'parameter =',
      [L('name', 'str'), S('value', 'any')],
      'A parameter passed to a capsule or a check.'
    ),
    N(
      'param',
      'meta',
      'any',
      'param',
      [L('name', 'str')],
      'A parameter of this spell (or a material slot of an extra deck unit).'
    ),
    N(
      'force',
      'meta',
      'action',
      'force execute',
      [S('do', 'action')],
      'Runs even if an earlier then step did not happen or the targets became illegal.'
    ),
    N(
      'remember',
      'meta',
      'action',
      'remember',
      [L('name', 'str', 'x'), S('value', 'any')],
      'Works the value out now and keeps it under that name for the rest of this effect: param(name) reads it, also in a map this effect leaves behind.'
    ),
    N(
      'orElse',
      'meta',
      'any',
      'or else',
      [S('a', 'any'), S('b', 'any')],
      'a if it is truthy, else b (a parameter not passed is empty).'
    ),
    N(
      'map',
      'meta',
      'any',
      'map',
      [L('name', 'str', 'add'), L('to', 'str', 'subtract'), S('do', 'any')],
      'Runs "do" with the node "name" pointing to the node "to" (same signature). Newest map wins; "to" is looked up where the map is.'
    ),
    N('previousValue', 'meta', 'any', 'previous value', [], 'Inside an addMap "to": the value before this map.'),
    N(
      'callArg',
      'meta',
      'any',
      'call argument',
      [L('name', 'str', 'what')],
      'Inside a map "to": an argument of the call being changed, by its name, e.g. callArg(n) in a map on whenDamageDealt(source, to, n).'
    ),
    // returns a number (1 if the map was removed) so a rule map can end itself and give a value (Deep Sea Shark, owner 2026-12-19)
    N(
      'endThisMap',
      'meta',
      'num',
      'end this map',
      [],
      'Inside an addMap "to": removes that map (it ends itself); 1 if it was removed.'
    ),
    N(
      'readWhenPut',
      'meta',
      'num',
      'read when put',
      [S('value', 'num')],
      'Reads the number when the spell is put on the stack.'
    ),
    N('note', 'meta', 'action', 'note', [L('text', 'str')], 'A comment for the designer. Does nothing.'),
  ];
  function N(id, cat, ret, label, args, doc) {
    return { id, cat, ret, label, args, doc };
  }
  // every trigger event but anyEvent ends with an optional condition (owner 2026-12-14): checked when the event happens, so a
  // trigger whose condition is false does not happen at all (no question to its controller). A trigger has no other condition
  for (const n of NODES)
    if (n.cat === 'event' && n.id !== 'anyEvent') {
      n.args.push(S('if', 'num', { tail: true }));
      n.doc += ' If (optional): a condition checked when the event happens; false = the trigger does not happen.';
    }
  const byId = Object.fromEntries(NODES.map(n => [n.id, n]));
  // ---- card text templates (js/engine/text.js reads them; structural nodes such as sets, flow and meta are written in text.js).
  // {arg} = an argument; {arg:mode|text if empty}; modes: each (a set as an object: "each foe summon"), one ("one of the ..."),
  // poss, pl, in / to ("in an empty zone"), among, s (plural s of a number), signed (+1), bare / op (no brackets / brackets
  // around math), name (a card id as its name). [a|b|w] = verb form for a plural or "you" subject | a single one | after
  // "would". A sentence whose subject is "you" becomes an order ("Draw 1 card"). words = text of enum values. Events: lead + t.
  const DMG = {
      normal: '',
      nonLethal: 'non-lethal ',
      temporary: 'temporary ',
      temporaryNonLethal: 'temporary non-lethal ',
      combat: 'combat ',
    },
    STAT = { power: 'power', hp: 'HP' },
    UNTIL = {
      leaves: '',
      turnEnd: ' until end of turn',
      myTurnEnd: ' until the end of your next turn',
      foeTurnEnd: " until the end of your foe's next turn",
      passingPut: ' until the Passing spell is put on the stack',
      never: '',
    },
    PLACE = {
      board: 'on the board',
      hand: 'in a hand',
      deck: 'in a deck',
      gy: 'in a GY',
      exile: 'in exile',
      extra: 'in an extra deck',
      stack: 'on the stack',
    },
    FROM = {
      any: '',
      board: ' from the board',
      main: ' from a main place',
      support: ' from beneath a main summon',
      hand: ' from a hand',
      deck: ' from a deck',
      extra: ' from an extra deck',
      gy: ' from a GY',
      exile: ' from exile',
      stack: ' from the stack',
    },
    TO = {
      any: '',
      board: ' to the board',
      main: ' to a main place',
      support: ' beneath a main summon',
      hand: ' to a hand',
      deck: ' to a deck',
      extra: ' to an extra deck',
      gy: ' to a GY',
      exile: ' to exile',
      stack: ' to the stack',
      vanish: ' and vanishes',
    };
  const TEXT = {
    summonUnit: {
      t: 'Summon this unit{role} {zone:in|in an empty front zone}',
      words: { role: { main: '', support: ' as a support summon', top: ' on top' } },
    },
    summonEnchantment: {
      t: 'Summon this enchantment{role} {zone:in|in an empty back zone}',
      words: { role: { main: '', support: ' as a support summon', top: ' on top' } },
    },
    summonLesserUnit: 'Summon a Lesser {cardId:name} {zone:in|in an empty front zone}',
    summonLesserEnchantment: 'Summon a Lesser {cardId:name} {zone:in|in an empty back zone}',
    draw: '{who} [draw|draws] {n} card{n:s}',
    mill: '{who} [mill|mills] {n} card{n:s}',
    discard: '{who} [discard|discards] {n} card{n:s}',
    dealDamage: { t: 'Deal {n} {mode}damage to {to:each}', words: { mode: DMG } },
    removeDamage: 'Remove {n} damage from {from:each}',
    gainLife: '{who} [gain|gains] {n} life',
    payLife: '{who} [pay|pays] {n} life',
    move: {
      by: 'to',
      cases: {
        gy: "Put {what:each} into [their|its] owner's GY",
        hand: "Return {what:each} to [their|its] owner's hand",
        deckTop: "Put {what:each} on top of [their|its] owner's deck",
        deckBottom: "Put {what:each} on the bottom of [their|its] owner's deck",
        exile: 'Exile {what:each}',
        exileFaceDown: 'Exile {what:each} face down',
        board: 'Return {what:each} to the board under your control',
        extra: "Return {what:each} to [their|its] owner's extra deck",
      },
    },
    summonRuleMet: '{card:poss} summon rule is met with {from:pl}{include:incl|}',
    slotNeedsName: 'material {slot} of {card} names a card',
    howMoved: 'how {what} last moved',
    enteredFrom: 'where {what} last entered the board from',
    castAsTrigger: '{what} [were|was] cast as a trigger',
    castWithoutCost: '{what} [were|was] cast without paying [their|its] cost',
    targetsOf: 'the targets of {what}',
    spellUses: 'a spell of {what} uses {node}{with:with|}',
    wouldCastSummon: 'a spell of {what} casts a unit or enchantment for free',
    damageOn: {
      t: 'the {from}damage {whose}on {what}',
      words: {
        from: { any: '', combat: 'combat ', spell: 'spell ' },
        whose: { any: '', me: 'you dealt ', foe: 'your foe dealt ' },
      },
    },
    putBeneath: 'Put {what:each} beneath {summon}',
    riseToMain: 'Make {what:each} the main summon of its zone',
    shift: {
      t: 'Shift {what} to {mode}{zone:among|}',
      words: {
        mode: {
          all: 'an adjacent zone',
          horizontal: 'the zone left or right of it',
          vertical: 'the zone above or below it',
          undefined: 'an adjacent zone',
        },
      },
    },
    gainControl: { t: '{who} [gain|gains] control of {what:each}{until}', words: { until: UNTIL } },
    addCounter: {
      t: 'Put {n} {kind} counter{n:s} on {to:each}{until}',
      words: {
        until: {
          never: '',
          passingPut: ' until the Passing spell is put on the stack',
          turnEnd: ' until end of turn',
        },
      },
    },
    removeCounter: 'Remove {n} {kind} counter{n:s} from {from:each}',
    sayYes: '{who} [say|says] yes',
    castCards: {
      t: 'Cast {cards:each} for free{ignore}',
      words: {
        ignore: {
          none: '',
          cost: ', ignoring its cost',
          cond: ', ignoring its condition',
          both: ', ignoring its cost and condition',
        },
      },
    },
    castCardsAs: {
      t: '{who} [cast|casts] {cards:each} for free{ignore}',
      words: {
        ignore: {
          none: '',
          cost: ', ignoring its cost',
          cond: ', ignoring its condition',
          both: ', ignoring its cost and condition',
        },
      },
    },
    revealTo: '{who} [look|looks] at {what:each}',
    lookReorder: {
      t: '{who} [look|looks] at the top {n} card{n:s} of {whose:poss} deck and [put|puts] them back {where} in any order',
      words: { where: { top: 'on top', topOrBottom: 'on top or at the bottom' } },
    },
    declareName: { t: '{who} [declare|declares] {kind}', words: { kind: { name: 'a card name', type: 'a type' } } },
    declaredName: 'the declared name',
    declaredThisTurn: 'the card name {what} declared this turn',
    isFrame: {
      t: '{what} [are|is] {frame} card',
      words: {
        frame: {
          spell: 'a spell',
          summonUnit: 'a Summon Unit',
          summonEnchantment: 'a Summon Enchantment',
          extraDeckUnit: 'an Extra Deck Unit',
        },
      },
    },
    hasStatus: {
      t: '{what} [have|has] {kind}',
      words: {
        kind: {
          damage: 'damage',
          paid: 'paid life',
          life: 'gained life',
          map: 'a map',
          counter: 'a counter',
          revealed: 'been revealed',
        },
      },
    },
    loseThisSpell: 'Lose this spell',
    copySpell: 'Put a copy of {what:each} on the stack',
    summonLesserCopy: 'Summon a Lesser copy of {what:each}',
    damageStack: 'Reduce the stack HP of {what:each} by {n}',
    attack: 'Make {attacker:each} attack',
    cancelAttack: 'Cancel {what:each}',
    gainAP: '{who} [gain|gains] {n} action point{n:s}',
    spendAP: '{who} [spend|spends] {n} action point{n:s}',
    endTurn: '{who} [end|ends] [your|their] turn',
    reveal: 'Reveal {what:each}',
    shuffle: '{who} [shuffle your|shuffles their] deck',
    addMap: {
      t: '{until}the {name} of {what:each} becomes {to:bare}',
      words: {
        until: {
          leaves: '',
          never: '',
          passingPut: 'Until the Passing spell is put on the stack, ',
          turnEnd: 'Until end of turn, ',
          myTurnEnd: 'Until the end of your next turn, ',
          foeTurnEnd: "Until the end of your foe's next turn, ",
        },
        name: { visibleTo: 'visibility', controllerAfterCast: 'controller (once cast)' },
      },
    },
    win: '{who} [win|wins] the game',
    passiveMap: {
      t: 'For {what:each}, {name} becomes {to:bare}',
      words: {
        name: {
          visibleTo: 'who can see it',
          canUseSpells: 'whether its activate and trigger spells can be used',
          canArrive: 'whether a main summon can arrive on the board for them',
          canActivate: 'whether their activate spells can be used',
          attackSpeed: 'the speed their units attack at',
          canStrikeBack: 'whether it can strike back',
          resolves: 'whether their spells on the stack resolve',
          controllerAfterCast: 'who controls it once it is cast',
        },
      },
    },
    buff: { t: '{what} [get|gets] {n:signed} {stat}', words: { stat: STAT } },
    setStat: { t: '{what} [have|has] {stat} {n:bare}', words: { stat: STAT } },
    replaceSpell: 'The "{spell}" of {what} does this instead: {with}',
    rename: '{what} [are|is] named "{name}"',
    cantAttack: "{what} can't attack",
    survivesLethal: "{what} [don't|doesn't] die for having HP below 0",
    attacksDirectly: '{what} [attack|attacks] the foe directly (skipping both rows)',
    onGainLife: { lead: 'Whenever', t: '{who} [gain|gains] life' },
    onEnter: { lead: 'When', t: '{what:one} [enter|enters] the board' },
    onLeave: { lead: 'When', t: '{what:one} [leave|leaves] the board' },
    onDies: { lead: 'When', t: '{what:one} [die|dies]' },
    onAttack: { lead: 'When', t: '{what:one} [attack|attacks]' },
    onDamaged: {
      lead: 'When',
      t: '{what:one} [are|is|be] dealt {by}damage',
      words: { by: { any: '', combat: 'combat ', effect: 'effect ', attack: 'attack ' } },
    },
    onTurnStart: { lead: 'At', t: 'the start of {whose:poss} turn' },
    onRoleSpell: {
      lead: 'When',
      t: '{whose:poss} {role} spell {when}',
      words: {
        role: { value: 'Value', combat: 'Combat', passing: 'Passing' },
        when: { put: 'is put on the stack', resolved: 'resolves' },
      },
    },
    onDraw: { lead: 'When', t: '{who} [draw|draws] a card' },
    onCast: { lead: 'When', t: '{who} [cast|casts] a spell' },
    onMove: { lead: 'When', t: '{what:one} [move|moves]{from}{to}', words: { from: FROM, to: TO } },
    isUnit: '{what} [are units|is a unit]',
    isRoleSpell: '{what} [are Value, Combat or Passing spells|is a Value, Combat or Passing spell]',
    isEnchantment: '{what} [are enchantments|is an enchantment]',
    isSummon: '{what} [are Summons|is a Summon]',
    isLesser: '{what} [are Lesser Summons|is a Lesser Summon]',
    isIn: { t: '{what} [are|is] {place}', words: { place: PLACE } },
    hasType: '{what} [have|has] type "{type}"',
    typesOf: 'the types of {what}',
    sharesType: '{what} [share|shares] a type with {with}',
    row: '{what:poss} row',
    column: '{what:poss} column',
    history: {
      t: '{kind} by {who} this {scope}',
      words: {
        kind: {
          draws: 'the number of cards drawn',
          casts: 'the number of spells cast',
          summons: 'the number of summons made',
          mainSummons: 'the number of main summons made',
          deaths: 'the number of deaths',
          unitDeaths: 'the number of unit deaths',
          toGy: 'the number of cards put into a GY',
          damageDealt: 'the damage dealt',
          damageTaken: 'the damage taken',
          lifeGained: 'the life gained',
          lifePaid: 'the life paid',
          lifeLost: 'the life lost',
          mills: 'the number of cards milled',
          discards: 'the number of cards discarded',
          attacks: 'the number of attacks',
          moves: 'the number of moves',
          addedFromDeck: 'the number of cards put from the deck into the hand without a draw',
        },
      },
    },
    life: '{who:poss} life',
    actionPoints: 'the number of {who:poss} unspent action points',
    stackPos: '{what:poss} stack position',
    counters: 'the number of {kind} counters on {what}',
    roleOf: 'the role of {what}',
    roleSpellCount: {
      t: 'the number of times {who:poss} {role} spell {when} this turn',
      words: {
        role: { value: 'Value', combat: 'Combat', passing: 'Passing' },
        when: { put: 'was put on the stack', resolved: 'resolved' },
      },
    },
    activateRole: {
      t: '{who} [activate|activates] {who:poss} {role} spell for free',
      words: { role: { combat: 'Combat', passing: 'Passing' } },
    },
    canCastSlow: '{who} could cast a Slow spell now',
    isFaceDown: '{what} [are|is] exiled face down',
    wasDrawn: '{what} [were|was] just drawn',
    remember: 'Note {value:bare} as {name}',
    rollDie: 'the roll of a die with {sides} sides',
    mentions: '{what} [mention|mentions] "{name}"',
    count: 'the number of {set:pl}',
    name: '{what:poss} name',
    divide: { t: '{a:op} ÷ {b:op}', op: true },
    pow: { t: '{a:op}^{b:op}', op: true },
    sqrt: { t: '√{a:op}', op: true },
    log: { t: 'log base {base:op} of {a:op}', op: true },
    equal: '{a:bare} equals {b:bare}',
    greaterThan: '{a:bare} is greater than {b:bare}',
    lessThan: '{a:bare} is less than {b:bare}',
    not: 'not ({c:bare})',
    sameText: '{a} is the same as {b}',
    stepWorked: 'step {i:bare} of ({mask}) happened',
    stepsWorked: 'the number of steps of ({mask}) that happened',
  };
  for (const id in TEXT) if (byId[id]) byId[id].text = TEXT[id];
  // an event's condition: ", if ..." after the event (owner 2026-12-14)
  for (const n of NODES)
    if (n.cat === 'event' && n.id !== 'anyEvent' && n.text) {
      if (typeof n.text === 'string') n.text += '{if:ifc|}';
      else if (n.text.t) n.text = Object.assign({}, n.text, { t: n.text.t + '{if:ifc|}' });
    }
  const accepts = (slotType, ret) => (ACCEPTS[slotType] || []).includes(ret);
  // a new node: enums take their first option, literals 0 / '', slots are empty (null), a rest list starts empty
  function make(id) {
    const d = byId[id];
    if (!d) throw new Error('unknown node ' + id);
    const out = [id];
    for (const a of d.args) {
      if (a.rest || a.ask) break;
      out.push(
        a.kind === 'enum' ? a.opts[0] : a.kind === 'lit' ? (a.def != null ? a.def : a.t === 'num' ? 0 : '') : null
      );
    }
    return out;
  }
  // the argument description of child index i (1-based in the node array)
  const argAt = (d, i) =>
    i - 1 < d.args.length
      ? d.args[i - 1]
      : d.args.length && d.args[d.args.length - 1].rest
        ? d.args[d.args.length - 1]
        : null;
  // every child node (slots only) with its path, depth first
  function walk(node, path, fn) {
    if (!Array.isArray(node) || typeof node[0] !== 'string') return;
    fn(node, path);
    const d = byId[node[0]];
    if (!d) return;
    for (let i = 1; i < node.length; i++) {
      const a = argAt(d, i);
      if (a && a.kind === 'slot') walk(node[i], path.concat(i), fn);
    }
  }
  // a map may only point a node to a node with the same signature: same return type, same arguments (a variadic node only to a
  // variadic one). Returns the reason it may not, or ''.
  function mapProblem(name, to) {
    const a = byId[name],
      b = byId[to];
    if (!a) return 'unknown node "' + name + '"';
    if (!b) return 'unknown node "' + to + '"';
    const sig = d => JSON.stringify([d.ret, d.args.map(x => [x.kind, x.t || x.opts || '', !!x.rest, !!x.opt])]);
    return sig(a) === sig(b) ? '' : name + ' and ' + to + ' have different signatures';
  }
  const COMBINE_MAX = 31; // a JS 32-bit bitmask
  // engine rules a map may change besides the nodes (js/engine/board.js); outside maps never remap Math, Flow or Meta nodes
  // each with the names of its arguments, in order (callArg(name) reads one)
  const ENGINE_RULES = {
    whereCardGoes: ['what', 'to'],
    canUseZone: ['zone'],
    rowFor: ['kind'],
    whenMainLeaves: ['what'],
    damageTo: ['what', 'n', 'mode'],
    visibleTo: ['what', 'player'],
    targetStandsFor: ['what', 'from'],
    whenDamageDealt: ['source', 'to', 'n'],
    spellsOf: ['what'],
    controllerAfterCast: ['card', 'player'], // owner 2026-12-22: (card, player) who controls a card once it was cast (Unexpected Betrayal)
    whenCannotDraw: ['player', 'n'], // owner 2026-12-22: n cards to draw are missing, the deck is empty (the player loses)
    whenLifeGained: ['player', 'n'], // owner 2026-12-12: called after a player gains life (Ajani Resolute)
    summonAs: ['player', 'card'], // what a unit summon of a player makes (Draconic Visitor)
    diesAtLethal: ['what'], // indestructible maps it
    attackIsDirect: ['what'], // attacksDirectly maps it
    canFillSlot: ['what', 'card', 'slot'], // owner 2026-12-14: can this object fill this material slot (Kaleido-Heart, King of the Swamp)
    canUseSpells: ['what'], // owner 2026-12-16: can this object's activates / triggers be used (Gravekeeper's Trap)
    canArrive: ['player', 'card'], // owner 2026-12-16: can a main summon arrive on the board for this player (El Shaddoll Winda)
    canBeTargeted: ['what', 'source', 'running', 'player'], // owner 2026-12-17: (x, source, running, player) may x be targeted (Mudragon, Bagooska, Spirit of the Sand)
    canBeAffected: ['what', 'source', 'running', 'player'], // owner 2026-12-17: (x, source, running, player) may an action touch x (Underworld Goddess, Spirit of the Sand)
    canMove: ['what', 'to', 'source', 'running', 'player', 'how'], // owner 2026-12-17: (x, to, source, running, player) may an effect move x there (Bagooska)
    // the avatar update (owner 2026-12-18)
    canCast: ['player', 'card'], // owner 2026-12-22: may that player cast that card now (Trirealm Rift Hollows)
    damageGoesTo: ['what', 'n'], // owner 2026-12-22: who takes damage dealt to it (Squeeze, the Full Moon)
    canActivate: ['what'], // (object): may its controller activate its activate spells now (Prisoner's lock while it attacks)
    attackSpeed: ['player'], // (player): none / slow / fast: when that player's summoned units may attack (the Combat rules passive)
    canStrikeBack: ['what', 'attacker'], // (summon, attacker): may a summon hit by an attack strike back (Prisoner's Combat rules: not the foe's)
    canResolve: ['what', 'object'], // owner 2026-12-19: (x, object): x = the stack object, then its controller; 0 = countered now (Deep Sea Shark)
  };
  const ENGINE_FNS = Object.keys(ENGINE_RULES);
  // the names of the arguments of a function a map can change: an engine rule's, or a node's
  const argNames = fn => ENGINE_RULES[fn] || ((byId[fn] || {}).args || []).map(a => a.n);
  // ---- the names before 2026-12-22 (the owner had them renamed: claude/NODE_NAMES.md), known only here, so a card saved in a browser or
  // exported before that day still opens in the Card Builder. modern(tree, fn): the tree in today's names (fn = the function whose
  // map's "to" it is in: callArg took a number)
  const OLD_NODES = {
    any: 'forPicked',
    all: 'forEach',
    fix: 'readWhenPut',
    castFree: 'castCards',
    castFreeBy: 'castCardsAs',
    setBase: 'setStat',
    indestructible: 'survivesLethal',
    covered: 'summonedOnTopOf',
    roleSpells: 'roleSpellCount',
    materials: 'pickMaterials',
    eventSource: 'eventSpell',
    movedBy: 'howMoved',
    nth: 'nthOldest',
    closestZone: 'closestZones',
    hasWrapper: 'hasStatus',
    hitStack: 'damageStack',
    rise: 'riseToMain',
    loseThis: 'loseThisSpell',
    outer: 'outerIt',
    sourceCard: 'cardOf',
    extraDeckRule: 'summonRuleMet',
    namedSlot: 'slotNeedsName',
    spellContains: 'spellUses',
    castsSummon: 'wouldCastSummon',
    slowTiming: 'canCastSlow',
    lastDeclared: 'declaredThisTurn',
    arrivedFrom: 'enteredFrom',
    fallback: 'orElse',
    prev: 'previousValue',
    unmap: 'endThisMap',
    bit: 'stepWorked',
    countBits: 'stepsWorked',
    Then: 'then',
    Combine: 'combine',
    SummonUnit: 'summonUnit',
    SummonEnchantment: 'summonEnchantment',
    SummonLesserUnit: 'summonLesserUnit',
    SummonLesserEnchantment: 'summonLesserEnchantment',
  };
  const OLD_RULES = {
    legalTarget: 'canBeTargeted',
    affects: 'canBeAffected',
    resolves: 'canResolve',
    zoneUsable: 'canUseZone',
    spellsUsable: 'canUseSpells',
    materialFits: 'canFillSlot',
    mainLeft: 'whenMainLeaves',
    dealtDamage: 'whenDamageDealt',
    gainedLife: 'whenLifeGained',
    castControl: 'controllerAfterCast',
    cardDest: 'whereCardGoes',
    resolveTarget: 'targetStandsFor',
  };
  const OLD_PLACES = ['board', 'gy', 'exile', 'any'];
  function modern(t, fn) {
    if (!Array.isArray(t)) return t;
    const own = (o, k) => (typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : k),
      id = own(OLD_NODES, t[0]),
      out = [id].concat(t.slice(1));
    if (['addMap', 'passiveMap', 'map'].includes(id))
      out[2 - (id === 'map')] = own(OLD_RULES, own(OLD_NODES, out[2 - (id === 'map')]));
    if (id === 'map') out[2] = own(OLD_RULES, own(OLD_NODES, out[2]));
    if (id === 'summons' && OLD_PLACES.includes(out[2])) out.splice(2, 1);
    if (id === 'callArg' && typeof out[1] === 'number') out[1] = argNames(fn)[out[1] - 1] || 'what';
    if (id === 'spellUses')
      for (const i of [2, 3])
        if (Array.isArray(out[i]) && out[i][0] === 'string') out[i] = ['string', own(OLD_NODES, out[i][1])];
    return out.map((x, i) =>
      i === 0
        ? x
        : x === 'passingResolved'
          ? 'turnEnd'
          : modern(x, i === 3 && (id === 'addMap' || id === 'passiveMap') ? out[2] : fn)
    );
  }
  // the same for every spell of a card
  function modernCard(c) {
    const spell = sp => {
      if (!sp || typeof sp !== 'object') return sp;
      for (const k of ['cond', 'when', 'condition']) if (sp[k] != null) sp[k] = modern(sp[k]);
      for (const k of ['cost', 'effect']) if (Array.isArray(sp[k])) sp[k] = sp[k].map(x => modern(x));
      for (const x of Array.isArray(sp.params) ? sp.params : []) if (x) x.value = modern(x.value);
      for (const x of Array.isArray(sp.materials) ? sp.materials : []) if (x) x.where = modern(x.where);
      return sp;
    };
    [c.defaultSpell, c.summonRule].forEach(spell);
    for (const k of ['activate', 'trigger', 'passive']) if (Array.isArray(c[k])) c[k].forEach(spell);
    return c;
  }
  const INSIDE_ONLY = ['math', 'function', 'meta'];
  // ---- validation: a list of {path, msg}; level 'error' (broken data) or 'empty' (an unfilled slot: a draft is allowed to have them)
  function check(node, slotType, path, out) {
    if (node == null) return (out.push({ path, level: 'empty', msg: 'empty ' + slotType + ' slot' }), out);
    if (!Array.isArray(node) || typeof node[0] !== 'string')
      return (out.push({ path, level: 'error', msg: 'not a node: ' + JSON.stringify(node) }), out);
    const d = byId[node[0]];
    if (!d) return (out.push({ path, level: 'error', msg: 'unknown node "' + node[0] + '"' }), out);
    // a node the engine has no code for would stop the game the first time it is read (owner 2026-12-22)
    if (typeof Dict !== 'undefined' && !Dict.lookup(Dict.BASE, d.id))
      out.push({ path, level: 'error', msg: 'the engine can’t run ' + d.id + ' yet' });
    if (slotType && !accepts(slotType, d.ret))
      out.push({ path, level: 'error', msg: d.id + ' returns ' + d.ret + ', the slot wants ' + slotType });
    const fixed = d.args.filter(a => !a.rest).length,
      hasRest = d.args.some(a => a.rest),
      tail = d.args.length - d.args.findIndex((a, i) => d.args.slice(i).every(x => x.tail)), // trailing args that may be left out
      least = fixed - (tail <= d.args.length ? tail : 0);
    if (node.length - 1 < least || (!hasRest && node.length - 1 > fixed))
      out.push({
        path,
        level: 'error',
        msg: d.id + ' takes ' + (hasRest ? 'at least ' : '') + fixed + ' argument(s), got ' + (node.length - 1),
      });
    if (d.id === 'combine' && node.length - 1 > COMBINE_MAX)
      out.push({ path, level: 'error', msg: 'combine takes at most ' + COMBINE_MAX + ' steps' });
    if ((d.id === 'addMap' || d.id === 'passiveMap') && typeof node[2] === 'string') {
      const t = byId[node[2]];
      if (!t && !ENGINE_FNS.includes(node[2]))
        out.push({ path, level: 'error', msg: d.id + ': unknown function "' + node[2] + '"' });
      else if (t && INSIDE_ONLY.includes(t.cat))
        out.push({
          path,
          level: 'error',
          msg: d.id + ': an outside map cannot remap ' + node[2] + ' (Math, Flow and Meta only inside map)',
        });
    }
    if (d.id === 'addMap' && !mapActs(node[2]))
      walk(node[3], path.concat(3), (x, xp) => {
        if (RANDOM.includes(x[0])) notRandom(xp, x[0], 'the "to" of a map', out);
      });
    // callArg: the name of an argument of the function that is mapped (the nearest map around it)
    if ((d.id === 'addMap' || d.id === 'passiveMap') && typeof node[2] === 'string')
      argsOf(node[3], path.concat(3), node[2], out);
    if (d.id === 'map') {
      const why = mapProblem(node[1], node[2]);
      if (why) out.push({ path, level: 'error', msg: 'map: ' + why });
    }
    for (let i = 1; i < node.length; i++) {
      const a = argAt(d, i),
        v = node[i],
        p = path.concat(i);
      if (!a) continue;
      if (a.kind === 'enum') {
        if (!a.opts.includes(v))
          out.push({
            path: p,
            level: 'error',
            msg: d.id + '.' + a.n + ': "' + v + '" is not one of ' + a.opts.join('/'),
          });
      } else if (a.kind === 'lit') {
        if (a.t === 'num' ? typeof v !== 'number' || !isFinite(v) : typeof v !== 'string')
          out.push({
            path: p,
            level: 'error',
            msg: d.id + '.' + a.n + ' must be a ' + (a.t === 'num' ? 'number' : 'text'),
          });
      } else if (v == null && a.opt) continue;
      else check(v, a.t, p, out);
    }
    return out;
  }
  // a condition reads the game, it never changes it: no action node anywhere inside. Passives and trigger events neither (owner
  // 2026-12-05: they are read again and again; fuzz seed 53), except in the slots that hold statements run later (LATER)
  const LATER = { replaceSpell: ['with'] };
  // ... and the "to" of a passiveMap on a function that acts itself (an action node, or an engine function that does something):
  // it runs when the game calls that function, not when the passive is read (Shieldguard, Avatar of Rabies, owner 2026-12-10)
  const ACTS = ['whenMainLeaves', 'whenDamageDealt', 'whenLifeGained', 'whenCannotDraw'];
  const runsLater = (n, d, a) =>
    (LATER[d.id] || []).includes(a.n) || (d.id === 'passiveMap' && a.n === 'to' && mapActs(n[2]));
  // a random order is made once, by a spell that runs (owner 2026-12-22, fuzz seeds 4038 / 5177): what the game reads again and
  // again would get another one each time, and reading would move the seeded generator. So none of these nodes in a condition, a
  // trigger event, a passive or the "to" of a map, unless the map is on a function that acts (it runs when the game calls it)
  const RANDOM = ['shuffled', 'randomOf', 'rollDie'];
  const notRandom = (path, id, what, out) =>
    out.push({ path, level: 'error', msg: what + ' is read again and again, so it can’t use a random order: ' + id });
  const mapActs = name => ACTS.includes(name) || (byId[name] || {}).ret === 'action';
  const remembered = x =>
    !Array.isArray(x)
      ? []
      : (x[0] === 'remember' && typeof x[1] === 'string' ? [x[1]] : []).concat(...x.map(remembered));
  function argsOf(x, path, fn, out) {
    if (!Array.isArray(x)) return;
    if (x[0] === 'callArg' && typeof x[1] === 'string' && !argNames(fn).includes(x[1]))
      out.push({
        path,
        level: 'error',
        msg: 'callArg: ' + fn + ' has no argument "' + x[1] + '" (it has ' + argNames(fn).join(', ') + ')',
      });
    const inner = x[0] === 'addMap' || x[0] === 'passiveMap';
    x.forEach((y, i) => i > 0 && !(inner && i === 3) && argsOf(y, path.concat(i), fn, out));
  }
  function checkPure(node, path, out, what) {
    const visit = (n, p) => {
      if (!Array.isArray(n) || typeof n[0] !== 'string') return;
      const d = byId[n[0]];
      if (!d) return;
      if (d.ret === 'action')
        out.push({ path: p, level: 'error', msg: (what || 'a condition') + ' can’t change the game: ' + d.id });
      if (RANDOM.includes(d.id)) notRandom(p, d.id, what || 'a condition', out);
      for (let i = 1; i < n.length; i++) {
        const a = argAt(d, i);
        if (a && a.kind === 'slot' && !runsLater(n, d, a)) visit(n[i], p.concat(i));
      }
    };
    visit(node, path);
    return out;
  }
  // ---- the card. Frames are one-use wands: layout + semantic weight
  // character (owner 2026-12-18, the avatar update): an avatar, never in a deck; its spells are its player's (no default spell)
  const FRAMES = ['spell', 'summonEnchantment', 'summonUnit', 'extraDeckUnit', 'character'];
  const FRAME_LABELS = {
    spell: 'Spell',
    summonEnchantment: 'Summon Enchantment',
    summonUnit: 'Summon Unit',
    extraDeckUnit: 'Extra Deck Unit',
    character: 'Character',
  };
  // role spells (owner 2026-12-18): each character has one of each; the same names on every avatar so cards can refer to them
  const ROLES = { value: 'trigger', combat: 'activate', passing: 'activate' }; // role -> its spell kind
  const SUMMON_FRAMES = ['summonEnchantment', 'summonUnit', 'extraDeckUnit'],
    POWER_FRAMES = ['summonUnit', 'extraDeckUnit'],
    TOKEN_FRAMES = ['summonEnchantment', 'summonUnit'], // a token frame = a Lesser Summon, not deckable
    LOCKED = { summonEnchantment: 'summonEnchantment', summonUnit: 'summonUnit', extraDeckUnit: 'summonUnit' }, // the default spell is locked to this node
    IN = ['hand', 'board', 'support', 'gy', 'exile', 'deck', 'extra', 'stack']; // support = under a zone's main summon (suspended there)
  // where a frame's array spells work by default (summon frame: on the board; spell frame: in hand). Every spell is the card's: a
  // summoned card is the card itself (the summon rule, owner 2026-12-13), so "in" alone says where a spell works (no "on")
  const whereFor = frame =>
    SUMMON_FRAMES.includes(frame) ? { in: ['board'] } : frame === 'character' ? {} : { in: ['hand'] }; // a character's spells are its player's: no place
  // a spell: {name, kind, speed, hp, oncePerTurn (activate, trigger), when, may, cond, cost:[], params:[{name, value}], effect:[], in:[]}
  const SPELL_KINDS = {
    default: { label: 'Default spell', stmt: 'action', speeds: ['Slow', 'Quick'], params: true }, // runs when the card resolves
    activate: {
      label: 'Activate spell',
      stmt: 'action',
      speeds: ['Slow', 'Fast'],
      hp: true,
      once: true,
      params: true,
      where: true,
    },
    // once per turn on triggers too (owner 2026-12-14); optional there, so older trigger files without the field stay valid
    trigger: {
      label: 'Trigger spell',
      stmt: 'action',
      when: true,
      hp: true,
      may: true,
      once: 'optional',
      params: true,
      where: true,
    },
    passive: { label: 'Passive spell', stmt: 'passive', noStack: true, where: true },
    // extra deck unit: condition + one predicate per material slot: WHAT it is (the fusion card says from where and what happens to it)
    rule: { label: 'Summon rule', rule: true },
  };
  const LISTS = { activate: 'activate', trigger: 'trigger', passive: 'passive' }; // card field -> label
  function newSpell(kind, frame) {
    const k = SPELL_KINDS[kind];
    if (k.rule) return { kind, condition: null, materials: [] };
    const s = { name: '', kind };
    if (k.speeds) s.speed = k.speeds[0];
    if (k.hp) s.hp = 1; // the default spell uses the card's spell HP
    if (k.once) s.oncePerTurn = false;
    if (k.when) s.when = null;
    if (k.may) s.may = true; // triggers are optional by default; may: false makes one mandatory (owner 2026-12-14)
    if (!k.noStack) {
      s.cond = null;
      s.cost = [];
    }
    if (k.params) s.params = [];
    s.effect = [];
    if (k.where) Object.assign(s, whereFor(frame || 'spell'));
    return s;
  }
  // a default spell cast as a trigger (owner 2026-12-16, Kelbek / Agido): it has a "when" (null = an empty slot). The card is cast
  // only when that event happens (optional, the card itself goes on the stack), never the usual way
  const castsAsTrigger = s => !!s && s.kind === 'default' && s.when !== undefined;
  const lockedEffect = f => (LOCKED[f] ? [[LOCKED[f], null, 'main']] : null);
  const defaultEffect = f => lockedEffect(f) || [];
  const emptyCard = () => ({
    v: 2,
    frame: 'spell',
    id: '', // hand-typed, unique: the capsule lookup key
    name: '',
    packs: [], // optional: the card's collections (like MTG / Yu-Gi-Oh sets, several allowed); the deck editor sorts / filters by them
    types: [], // optional: species, jobs, titles .. (texts); hasType reads them
    art: '', // a .png or .glb path / link
    spellHp: 0, // the stack HP of the default spell
    summonHp: 1,
    summonPower: 0,
    token: false,
    defaultSpell: newSpell('default'),
    activate: [],
    trigger: [],
    passive: [],
    summonRule: newSpell('rule'),
    life: 20, // character: starting life
    race: { distance: 0, speed: 1, acceleration: 0 }, // character: the turn order race stats
  });
  // a character's three fixed spells (owner 2026-12-19, the Card Builder's Character frame): Value = a trigger on onTurnStart(me),
  // Combat = a Slow activate, Passing = a Slow activate that ends the turn. Their names are the same on every avatar
  const ROLE_NAMES = { value: 'Value spell', combat: 'Combat spell', passing: 'Passing spell' };
  function roleSpell(role) {
    const s = Object.assign(newSpell(ROLES[role], 'character'), { name: ROLE_NAMES[role], hp: 0, role });
    if (role === 'value') Object.assign(s, { when: ['onTurnStart', ['player', 'me']], may: false });
    if (role === 'passing') s.effect = [['endTurn', ['player', 'me']]];
    return s;
  }
  // change the frame: an untouched default spell and untouched spell places follow it; the locked default spell is reset. To a
  // character: its missing Value / Combat / Passing spells are added; away from one: they go (a role is only on a character)
  function setFrame(c, f) {
    if (f === 'character')
      for (const role in ROLES) {
        const l = ROLES[role];
        c[l] = c[l] || [];
        if (!c[l].some(x => x && x.role === role)) c[l].push(roleSpell(role));
      }
    else for (const l of ['activate', 'trigger']) if (c[l]) c[l] = c[l].filter(x => !x || x.role === undefined);
    const was = c.frame,
      d = c.defaultSpell,
      now = JSON.stringify(d.effect);
    if (LOCKED[f] || now === JSON.stringify(defaultEffect(was))) d.effect = defaultEffect(f);
    const oldW = JSON.stringify(whereFor(was)),
      newW = whereFor(f);
    for (const l in LISTS)
      for (const s of c[l] || [])
        if (JSON.stringify({ in: s.in }) === oldW) Object.assign(s, JSON.parse(JSON.stringify(newW)));
    c.frame = f;
    return c;
  }
  // a saved card, or why it cannot be one: the errors and empty slots a playable card may not have (a parameter may be empty)
  const notReady = c =>
    validateCard(c).filter(e => e.level !== 'warn' && (e.level === 'error' || !e.path.includes('params'))); // a warning never keeps a card out
  // ---- written descriptions (owner 2026-12-11): an optional text per spell, desc: {text, of}; a summon rule has two, desc (the
  // condition) and matDesc (the materials). Data only, never run. "of" = the nodes it was written for (a hash): when they change the
  // text is outdated until it is written again. Name, HP, speed, once per turn and place are shown beside the text, not part of it
  const descKeys = s => (s && s.kind === 'rule' ? ['desc', 'matDesc'] : ['desc']);
  // a tree without the question texts (pick / target / any / mode): writing one never outdates a description
  function noAsk(t) {
    if (!Array.isArray(t)) return t;
    const d = typeof t[0] === 'string' ? byId[t[0]] : null;
    if (!d) return t.map(noAsk);
    const i = d.args.findIndex(a => a.ask) + 1;
    return (i > 0 && t.length > i ? t.slice(0, i) : t).map((x, j) => (j ? noAsk(x) : x));
  }
  // the nodes a description is written for
  function descPart(s, k) {
    const named = (l, f) => (l || []).map(x => [x.name, x[f]]);
    const x =
      k === 'matDesc'
        ? named(s.materials, 'where')
        : s.kind === 'rule'
          ? s.condition
          : [s.when || null, !!s.may, s.cond || null, s.cost || [], named(s.params, 'value'), s.effect || []].concat(
              s.oneOrMore ? ['oneOrMore'] : []
            );
    return noAsk(x === undefined ? null : x);
  }
  const hash = text => {
    let h = 0x811c9dc5;
    for (const c of text) h = Math.imul(h ^ c.codePointAt(0), 0x01000193);
    return (h >>> 0).toString(16).padStart(8, '0');
  };
  const descOf = (s, k) => hash(JSON.stringify(descPart(s, k)));
  // live capsule references (owner 2026-12-15): a card keeps capsule / check / printedSpells nodes as references to other cards, so
  // a change there changes every card using it, and leaves their written descriptions outdated. caps: {card id: hash of that card's
  // spells, the cards it reads in turn included}, kept beside "of". find(id) = the source card (default: EngineCards.get)
  const REF_NODES = ['capsule', 'check', 'printedSpells'];
  function capRefs(x) {
    const out = [];
    const visit = n => {
      if (!Array.isArray(n)) return;
      if (REF_NODES.includes(n[0]) && typeof n[1] === 'string' && n[1] && !out.includes(n[1])) out.push(n[1]);
      n.forEach(visit);
    };
    visit(x);
    return out;
  }
  const defaultFind = () => (typeof EngineCards !== 'undefined' && EngineCards.get ? EngineCards.get : null);
  function capHash(id, find, seen) {
    const c = find && find(id);
    if (!c) return 'missing';
    if (seen.includes(id)) return 'cycle';
    const parts = spellsOf(c).flatMap(([, sp]) => (sp ? descKeys(sp).map(k => descPart(sp, k)) : []));
    return hash(JSON.stringify([parts, capRefs(parts).map(r => [r, capHash(r, find, seen.concat(id))])]));
  }
  function setDesc(s, k, text, find) {
    const t = String(text || '')
      .replace(/\r\n?/g, '\n')
      .trim()
      .replace(/[ \t]+\n/g, '\n');
    if (!t) return void delete s[k];
    s[k] = { text: t, of: descOf(s, k) };
    const f = find === undefined ? defaultFind() : find,
      ids = capRefs(descPart(s, k));
    if (f && ids.length) s[k].caps = Object.fromEntries(ids.map(id => [id, capHash(id, f, [])]));
  }
  // the capsule cards changed since a description was written (none known when it was written without them)
  const changedCaps = (d, find) =>
    d && d.caps && find ? Object.keys(d.caps).filter(id => d.caps[id] !== capHash(id, find, [])) : [];
  // the descriptions whose nodes, or the capsule cards they read, changed since they were written, as paths. Source cards only
  const outdated = (c, find) => outdatedWhy(c, find).map(x => x.path);
  // ... with why: {path, nodes: its own nodes changed, caps: [capsule card ids that changed]}
  function outdatedWhy(c, find) {
    const f = find === undefined ? defaultFind() : find;
    return spellsOf(c).flatMap(([p, s]) =>
      descKeys(s)
        .filter(k => s && s[k])
        .map(k => ({ path: p.concat(k), nodes: s[k].of !== descOf(s, k), caps: changedCaps(s[k], f) }))
        .filter(x => x.nodes || x.caps.length)
    );
  }
  const ID_RE = /^[A-Za-z_]\w*$/,
    CARD_ID = /^(?=.*[A-Za-z])\w+$/; // a card id: its number and name, 17_l4_the_librarian (owner 2026-12-11)
  // the parameter names a spell can read with param(name): its own; in a summon rule, the material slots
  function paramNames(c, s) {
    const out = (s.params || []).map(p => p.name);
    if (c && c.frame === 'extraDeckUnit' && s.kind === 'rule')
      for (const m of (c.summonRule && c.summonRule.materials) || []) out.push(m.name);
    return out;
  }
  function checkSpell(s, path, out, c) {
    const k = SPELL_KINDS[s && s.kind];
    if (!k) return (out.push({ path, level: 'error', msg: 'unknown spell kind ' + (s && s.kind) }), out);
    for (const d of descKeys(s))
      if (
        d in s &&
        !(
          s[d] &&
          typeof s[d].text === 'string' &&
          s[d].text &&
          typeof s[d].of === 'string' &&
          (s[d].caps == null ||
            (typeof s[d].caps === 'object' && Object.values(s[d].caps).every(v => typeof v === 'string')))
        )
      )
        out.push({ path: path.concat(d), level: 'error', msg: 'a description is {text, of, caps?}' });
    const frame = (c && c.frame) || 'spell';
    const names = paramNames(c, s),
      // the names the effect keeps with remember are parameters from there on
      kept = remembered(s.effect),
      refs = (node, p) =>
        walk(node, p, (n, np) => {
          if (n[0] === 'param' && typeof n[1] === 'string' && n[1] && !names.includes(n[1]) && !kept.includes(n[1]))
            out.push({ path: np, level: 'error', msg: 'unknown parameter "' + n[1] + '"' });
        });
    if (k.rule) {
      if (s.condition != null) {
        check(s.condition, 'num', path.concat('condition'), out);
        checkPure(s.condition, path.concat('condition'), out);
        refs(s.condition, path.concat('condition'));
      }
      if (!Array.isArray(s.materials)) {
        out.push({ path: path.concat('materials'), level: 'error', msg: 'materials must be a list' });
        return out;
      }
      const seen = new Set();
      s.materials.forEach((m, i) => {
        const p = path.concat('materials', i);
        if (!m || typeof m.name !== 'string' || !ID_RE.test(m.name))
          out.push({
            path: p.concat('name'),
            level: 'error',
            msg: 'a material slot needs a name (letters, digits, _)',
          });
        else if (seen.has(m.name))
          out.push({ path: p.concat('name'), level: 'error', msg: 'two material slots named ' + m.name });
        else seen.add(m.name);
        check(m && m.where, 'num', p.concat('where'), out);
        if (m && m.where) {
          checkPure(m.where, p.concat('where'), out);
          refs(m.where, p.concat('where'));
        }
      });
      return out;
    }
    if (k.speeds && !k.speeds.includes(s.speed))
      out.push({ path: path.concat('speed'), level: 'error', msg: 'speed must be ' + k.speeds.join(' or ') });
    if (k.hp && !(Number.isInteger(s.hp) && s.hp >= 0))
      out.push({ path: path.concat('hp'), level: 'error', msg: 'HP must be a whole number >= 0' });
    if (k.once && typeof s.oncePerTurn !== 'boolean' && !(k.once === 'optional' && s.oncePerTurn === undefined))
      out.push({ path: path.concat('oncePerTurn'), level: 'error', msg: 'once per turn must be true / false' });
    if (k.may && typeof s.may !== 'boolean')
      out.push({ path: path.concat('may'), level: 'error', msg: 'may must be true / false' });
    if (k.when || castsAsTrigger(s)) {
      check(s.when, 'event', path.concat('when'), out);
      if (s.when != null) checkPure(s.when, path.concat('when'), out, 'a trigger event');
    }
    // "one or more" (owner 2026-12-16): a trigger, or a default spell cast as one
    if (s.oneOrMore !== undefined && (typeof s.oneOrMore !== 'boolean' || !(k.when || castsAsTrigger(s))))
      out.push({
        path: path.concat('oneOrMore'),
        level: 'error',
        msg: 'one or more is true / false, on a trigger or a default spell cast as one',
      });
    if (k.when && s.cond != null)
      out.push({
        path: path.concat('cond'),
        level: 'error',
        msg: 'a trigger has no condition of its own: put it in its event’s "if" (checked when the event happens)',
      });
    else if (!k.noStack && s.cond != null) {
      check(s.cond, 'num', path.concat('cond'), out);
      checkPure(s.cond, path.concat('cond'), out);
    }
    if (k.params) {
      if (!Array.isArray(s.params))
        out.push({ path: path.concat('params'), level: 'error', msg: 'params must be a list' });
      else {
        const seen = new Set();
        s.params.forEach((p, i) => {
          const pp = path.concat('params', i);
          if (!p || typeof p.name !== 'string' || !ID_RE.test(p.name))
            out.push({ path: pp.concat('name'), level: 'error', msg: 'a parameter needs a name (letters, digits, _)' });
          else if (seen.has(p.name))
            out.push({ path: pp.concat('name'), level: 'error', msg: 'two parameters named ' + p.name });
          else seen.add(p.name);
          check(p && p.value, 'any', pp.concat('value'), out);
          if (p && p.value) refs(p.value, pp.concat('value'));
        });
      }
    }
    // role spells (owner 2026-12-18): only on a character; value = a trigger, combat / passing = activates. endTurn only in a
    // Passing spell
    if (s.role !== undefined) {
      if (frame !== 'character')
        out.push({
          path: path.concat('role'),
          level: 'error',
          msg: 'a role (Value / Combat / Passing) is only on a character',
        });
      else if (!ROLES[s.role] || ROLES[s.role] !== s.kind)
        out.push({
          path: path.concat('role'),
          level: 'error',
          msg: 'role: the value spell is a trigger, the combat and passing spells are activates',
        });
    }
    // the turn starts only for the Value spell (owner 2026-12-18 / 2026-12-19): other cards react to the Value spell instead
    if (Array.isArray(s.when) && s.role !== 'value')
      walk(s.when, path.concat('when'), (x, xp) => {
        if (x[0] === 'onTurnStart')
          out.push({
            path: xp,
            level: 'error',
            msg: 'onTurnStart is only in a Value spell: use onRoleSpell(whose, value, resolved)',
          });
      });
    for (const f of ['cost', 'effect'])
      (Array.isArray(s[f]) ? s[f] : []).forEach((n, i) =>
        walk(n, path.concat(f, i), (x, xp) => {
          if (x[0] === 'endTurn' && s.role !== 'passing')
            out.push({ path: xp, level: 'error', msg: 'endTurn is only in a Passing spell' });
        })
      );
    if (k.where && frame !== 'character') {
      if (s.on !== undefined)
        out.push({
          path: path.concat('on'),
          level: 'error',
          msg: 'there is no "on" any more: "in" alone says where a spell works',
        });
      if (!Array.isArray(s.in) || !s.in.length || s.in.some(z => !IN.includes(z)))
        out.push({ path: path.concat('in'), level: 'error', msg: 'in must list some of ' + IN.join(' / ') });
      // a spell used from a hidden place gives its card away by its name: its cost should reveal the card (owner 2026-12-14)
      else if (
        (s.kind === 'activate' || s.kind === 'trigger') &&
        !(c && c.capsule) &&
        s.in.some(z => z === 'hand' || z === 'deck' || z === 'extra') &&
        !JSON.stringify(s.cost || []).includes('["reveal",["self"]]')
      )
        out.push({
          path: path.concat('cost'),
          level: 'warn',
          msg:
            'it works from a hidden place (' +
            s.in.filter(z => z === 'hand' || z === 'deck' || z === 'extra').join(' / ') +
            '): its cost should reveal this card (reveal(self))',
        });
      else if (frame === 'spell' && (s.in.includes('board') || s.in.includes('support')))
        out.push({
          path: path.concat('in'),
          level: 'error',
          msg: 'a spell card is never summoned: never on the board',
        });
    }
    // a default spell may say where its card is cast from (owner 2026-12-17; default the hand): a pile, never the board
    if (s.kind === 'default' && s.in !== undefined) {
      const piles = ['hand', 'deck', 'gy', 'exile', 'extra'];
      if (!Array.isArray(s.in) || !s.in.length || s.in.some(z => !piles.includes(z)))
        out.push({
          path: path.concat('in'),
          level: 'error',
          msg: 'a default spell is cast from some of ' + piles.join(' / '),
        });
      else if (s.in.includes('extra') && frame !== 'extraDeckUnit')
        out.push({ path: path.concat('in'), level: 'error', msg: 'only an Extra Deck Unit card is in an extra deck' });
    }
    if (s.cond != null) refs(s.cond, path.concat('cond'));
    if (s.when != null) refs(s.when, path.concat('when'));
    for (const f of k.noStack ? ['effect'] : ['cost', 'effect']) {
      if (!Array.isArray(s[f])) {
        out.push({ path: path.concat(f), level: 'error', msg: f + ' must be a list' });
        continue;
      }
      s[f].forEach((n, i) => {
        check(n, f === 'cost' ? 'action' : k.stmt, path.concat(f, i), out);
        // (a statement that is no passive at all already has its type error)
        if (k.stmt === 'passive' && Array.isArray(n) && byId[n[0]] && byId[n[0]].ret === 'passive')
          checkPure(n, path.concat(f, i), out, 'a passive');
        refs(n, path.concat(f, i));
        // the frame-bound summon nodes
        walk(n, path.concat(f, i), (x, xp) => {
          if (x[0] === 'summonUnit' && !POWER_FRAMES.includes(frame))
            out.push({ path: xp, level: 'error', msg: 'summonUnit needs a Summon Unit or Extra Deck Unit frame' });
          if (x[0] === 'summonEnchantment' && frame !== 'summonEnchantment')
            out.push({ path: xp, level: 'error', msg: 'summonEnchantment needs a Summon Enchantment frame' });
        });
      });
    }
    if (!s.effect || !s.effect.length)
      out.push({ path: path.concat('effect'), level: 'empty', msg: 'the spell does nothing yet' });
    return out;
  }
  // the spells a frame has, as [path, spell] (path = keys into the card)
  function spellsOf(c) {
    const out = c.frame === 'character' ? [] : [[['defaultSpell'], c.defaultSpell]];
    if (c.frame === 'extraDeckUnit') out.push([['summonRule'], c.summonRule]);
    for (const f in LISTS) (c[f] || []).forEach((s, i) => out.push([[f, i], s]));
    return out;
  }
  function validateCard(c) {
    const out = [];
    if (!c || typeof c !== 'object') return [{ path: [], level: 'error', msg: 'not a card object' }];
    if (!FRAMES.includes(c.frame))
      out.push({ path: ['frame'], level: 'error', msg: 'frame must be ' + FRAMES.join(' / ') });
    if (typeof c.id !== 'string' || !c.id) out.push({ path: ['id'], level: 'empty', msg: 'no id' });
    else if (!CARD_ID.test(c.id))
      out.push({ path: ['id'], level: 'error', msg: 'id: letters, digits and _ only, with a letter (17_fire_ball)' });
    if (typeof c.name !== 'string' || !c.name.trim()) out.push({ path: ['name'], level: 'empty', msg: 'no name' });
    // pack and types are optional (owner 2026-12-12): missing = no pack / no types
    for (const [k, one] of [
      ['packs', 'pack'],
      ['types', 'type'],
    ]) {
      const l = c[k];
      if (l != null && (!Array.isArray(l) || l.some(t => typeof t !== 'string')))
        out.push({ path: [k], level: 'error', msg: k + ' must be a list of texts' });
      else if ((l || []).some(t => !t.trim())) out.push({ path: [k], level: 'error', msg: 'a ' + one + ' is empty' });
      else if (new Set(l || []).size !== (l || []).length)
        out.push({ path: [k], level: 'error', msg: 'a ' + one + ' is given twice' });
    }
    if (typeof c.art !== 'string' || (c.art && !/\.(png|glb|gltf|js)(\?.*)?$/i.test(c.art)))
      out.push({ path: ['art'], level: 'error', msg: 'art must be a .png or .glb path (or empty)' });
    const whole = (k, min) => {
      if (!(Number.isInteger(c[k]) && c[k] >= min))
        out.push({ path: [k], level: 'error', msg: k + ' must be a whole number >= ' + min });
    };
    whole('spellHp', 0);
    if (c.frame === 'character') {
      whole('life', 0);
      const r = c.race;
      if (!r || typeof r !== 'object' || !['distance', 'speed', 'acceleration'].every(k => Number.isInteger(r[k])))
        out.push({ path: ['race'], level: 'error', msg: 'race needs whole numbers distance, speed, acceleration' });
      for (const role in ROLES) {
        const n = (c[ROLES[role]] || []).filter(x => x && x.role === role).length,
          elsewhere = ['activate', 'trigger'].some(
            l => l !== ROLES[role] && (c[l] || []).some(x => x && x.role === role)
          );
        if (n !== 1 && !elsewhere)
          out.push({
            path: [ROLES[role]],
            level: n ? 'error' : 'empty', // a draft may still lack one; two is broken
            msg:
              'a character has exactly one ' +
              role +
              ' spell (' +
              (ROLES[role] === 'trigger' ? 'a trigger' : 'an activate') +
              ')',
          });
      }
    }
    if (SUMMON_FRAMES.includes(c.frame)) whole('summonHp', 0);
    if (POWER_FRAMES.includes(c.frame)) whole('summonPower', 0);
    if (TOKEN_FRAMES.includes(c.frame) && typeof c.token !== 'boolean')
      out.push({ path: ['token'], level: 'error', msg: 'token must be true / false' });
    if (c.capsule != null && typeof c.capsule !== 'boolean')
      out.push({ path: ['capsule'], level: 'error', msg: 'capsule must be true / false' });
    for (const f in LISTS)
      if (!Array.isArray(c[f])) out.push({ path: [f], level: 'error', msg: f + ' must be a list' });
    if (c.frame !== 'character' && (!c.defaultSpell || c.defaultSpell.kind !== 'default'))
      out.push({ path: ['defaultSpell'], level: 'error', msg: 'the default spell is missing' });
    if (LOCKED[c.frame] && c.defaultSpell) {
      const e = c.defaultSpell.effect,
        n = LOCKED[c.frame],
        first = Array.isArray(e) && Array.isArray(e[0]) ? e[0] : null,
        // an extra deck unit cast on its own may first check its materials (owner 2026-12-17): then(a pure check, summonUnit ..)
        guarded =
          c.frame === 'extraDeckUnit' &&
          first &&
          first[0] === 'then' &&
          first.length >= 3 &&
          Array.isArray(first[2]) &&
          first[2][0] === n &&
          !checkPure(first[1], [], []).length;
      if (!(first && (first[0] === n || guarded)))
        out.push({
          path: ['defaultSpell', 'effect'],
          level: 'error',
          msg:
            'the default spell of this frame starts with ' +
            n +
            (c.frame === 'extraDeckUnit' ? ' or then(a pure check, ' + n + ' ..)' : '') +
            ' (more statements may follow)',
        });
      // castCards runs the params of an extra deck unit's default spell again, only its cost and condition are skipped
      else if (
        c.frame === 'extraDeckUnit' &&
        (c.defaultSpell.params || []).some(p => JSON.stringify(p.value).includes('"target"'))
      )
        out.push({
          path: ['defaultSpell', 'params'],
          level: 'warn',
          msg: 'a fusion spell that casts this card free asks these targets again: put materials in the cost',
        });
    }
    if (FRAMES.includes(c.frame))
      for (const [p, s] of spellsOf(c)) if (s && (Array.isArray(s) || typeof s === 'object')) checkSpell(s, p, out, c);
    return out;
  }
  // the exported card: only what its frame uses
  function exportCard(c) {
    const o = { v: 2, frame: c.frame, id: c.id, name: c.name };
    if (c.packs && c.packs.length) o.packs = c.packs; // optional fields: left out when empty
    if (c.types && c.types.length) o.types = c.types;
    Object.assign(o, { art: c.art, spellHp: c.spellHp });
    if (SUMMON_FRAMES.includes(c.frame)) o.summonHp = c.summonHp;
    if (POWER_FRAMES.includes(c.frame)) o.summonPower = c.summonPower;
    if (TOKEN_FRAMES.includes(c.frame)) o.token = c.token;
    if (c.capsule) o.capsule = true; // optional: only capsules use it (never in a deck, owner 2026-12-12)
    if (c.frame === 'extraDeckUnit') o.summonRule = c.summonRule;
    if (c.frame === 'character')
      return Object.assign(o, {
        life: c.life,
        race: c.race,
        activate: c.activate,
        trigger: c.trigger,
        passive: c.passive,
      });
    return Object.assign(o, {
      defaultSpell: c.defaultSpell,
      activate: c.activate,
      trigger: c.trigger,
      passive: c.passive,
    });
  }
  // an imported card: missing fields get their defaults; validate it afterwards. v1 cards (the old frames) are refused
  function importCard(json) {
    const j = typeof json === 'string' ? JSON.parse(json) : json;
    if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('a card is a JSON object');
    if (j.v !== 2) throw new Error('old card format (v' + j.v + '): rebuild it on the new frames');
    return modernCard(Object.assign(emptyCard(), JSON.parse(JSON.stringify(j))));
  }
  // the text of a card file (cards/<id>.json): what fits on a line stays on one line, so a node tree reads like code
  function cardJson(x, width = 120) {
    const put = (v, pad, used) => {
      const flat = JSON.stringify(v, null, 1)
          .replace(/\n\s*/g, ' ')
          .replace(/([[{]) /g, '$1')
          .replace(/ ([\]}])/g, '$1'),
        safe = JSON.stringify(v) === JSON.stringify(JSON.parse(flat)) ? flat : JSON.stringify(v); // a text with such a shape in it
      if (v == null || typeof v !== 'object' || (pad && pad.length + used + safe.length < width)) return safe;
      const arr = Array.isArray(v),
        next = pad + '  ',
        rows = arr
          ? v.map(y => next + put(y, next, 1))
          : Object.entries(v).map(([k, y]) => next + JSON.stringify(k) + ': ' + put(y, next, k.length + 5));
      return rows.length ? (arr ? '[' : '{') + '\n' + rows.join(',\n') + '\n' + pad + (arr ? ']' : '}') : safe;
    };
    return put(exportCard(importCard(x)), '', 0) + '\n';
  }
  // text form for docs and logs: (dealDamage (target me (summons foe board all) (value 1) required) (value 3) normal)
  const toText = n =>
    n == null
      ? '_'
      : Array.isArray(n)
        ? '(' + n.map(toText).join(' ') + ')'
        : typeof n === 'string'
          ? /^[\w.+-]+$/.test(n)
            ? n
            : JSON.stringify(n)
          : String(n);
  // a spell as an indented tree, read-only: [{d: depth, t: text}], the parts at depth 0. Choices, texts and numbers stand on the line
  // of their node. part: 'condition' | 'materials' of a summon rule
  function treeLines(s, part) {
    const out = [];
    const node = (n, d, label) => {
      const pre = label ? label + ': ' : '';
      if (n == null) return;
      const def = Array.isArray(n) && byId[n[0]];
      if (!def) return out.push({ d, t: pre + toText(n) });
      if (n[0] === 'value') return out.push({ d, t: pre + n[1] });
      const inline = [],
        kids = [];
      for (let i = 1; i < n.length; i++) {
        const a = argAt(def, i);
        if (!a || a.kind === 'slot') kids.push([n[i], a ? a.n : '']);
        else if (n[i] != null && n[i] !== '') inline.push(a.kind === 'lit' && a.t !== 'num' ? '"' + n[i] + '"' : n[i]);
      }
      out.push({ d, t: pre + def.label + (inline.length ? ' (' + inline.join(', ') + ')' : '') });
      kids.forEach(([k, l]) => node(k, d + 1, l));
    };
    const block = (title, list) => {
      if (!list.length) return;
      out.push({ d: 0, t: title });
      list.forEach(([n, l]) => node(n, 1, l));
    };
    const one = n => (n == null ? [] : [[n]]),
      many = l => (l || []).map(n => [n]),
      named = (l, f) => (l || []).map(x => [x[f], x.name]);
    if (part === 'condition') block('condition', one(s.condition));
    else if (part === 'materials') block('materials', named(s.materials, 'where'));
    else {
      block('when', one(s.when));
      block('if', one(s.cond));
      block('cost', many(s.cost));
      block(
        'params',
        named(s.params, 'value').filter(x => x[0] != null)
      );
      block(s.kind === 'passive' ? 'passive' : 'do', many(s.effect));
    }
    return out;
  }
  return {
    CATS,
    NODES,
    byId,
    ACCEPTS,
    accepts,
    make,
    argAt,
    walk,
    check,
    checkPure,
    argNames,
    remembered,
    ENGINE_FNS,
    mapProblem,
    COMBINE_MAX,
    ACTS,
    RANDOM,
    ENGINE_RULES,
    FRAMES,
    FRAME_LABELS,
    ROLES,
    ROLE_NAMES,
    roleSpell,
    SUMMON_FRAMES,
    POWER_FRAMES,
    TOKEN_FRAMES,
    LOCKED,
    IN,
    whereFor,
    SPELL_KINDS,
    LISTS,
    newSpell,
    defaultEffect,
    castsAsTrigger,
    emptyCard,
    setFrame,
    paramNames,
    spellsOf,
    validateCard,
    notReady,
    checkSpell,
    exportCard,
    importCard,
    cardJson,
    descKeys,
    setDesc,
    outdated,
    outdatedWhy,
    capRefs,
    treeLines,
    toText,
  };
})();
