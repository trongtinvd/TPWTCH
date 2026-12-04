// node-catalog.js - DEV ONLY: the node catalog of the Card Builder (js/dev/card-builder.js), plus the card data shape and its validator
// (no THREE, no DOM: headless tested). A spell is a list of statements read top to bottom like code; every statement is an expression tree
// in prefix order (Docs/CARD_DATA.md): ["damage", ["target", "me", ["summons", "foe", "all"], 1, "required"], ["number", 3], "normal"].
// The catalog is DATA: the node engine (not built yet) will get one handler per node id. Nothing here runs a card.
const NodeCatalog = (function () {
  // ---- value types. A slot of type T accepts a node whose return type is in ACCEPTS[T]
  const ACCEPTS = {
    action: ['action'],
    summon: ['summon'],
    passive: ['passive'],
    event: ['event'],
    num: ['num'],
    bool: ['bool'],
    str: ['str'],
    player: ['player'],
    objs: ['objs', 'player'], // one or several game objects (summons, cards, zones, stack objects, players)
  };
  const CATS = [
    { id: 'summon', label: 'Summon', doc: 'Top level of a unit / enchantment summon spell.' },
    { id: 'effect', label: 'Pure effect', doc: 'Change the game: draw, summon, damage, life, move cards, counters...' },
    {
      id: 'passive',
      label: 'Passive',
      doc: 'Continuous effects. Only in the passive spells of a unit or enchantment.',
    },
    { id: 'event', label: 'Trigger event', doc: 'What a trigger spell waits for (its "when" slot).' },
    { id: 'function', label: 'Function', doc: 'then, and, if, any, all: combine simple nodes into a complex effect.' },
    { id: 'info', label: 'Target & info', doc: 'Get information from other game objects: targets, sets, attributes.' },
    { id: 'math', label: 'Math', doc: 'Constants, arithmetic and logic on the gathered information.' },
    { id: 'meta', label: 'Meta', doc: 'Capsule, force execute, read early, notes.' },
  ];
  // ---- argument shorthands. kind 'slot' = a child node of a type; 'enum' = an inline choice; 'lit' = an inline literal; rest = the
  // last argument repeats (a list of children)
  const S = (n, t, o) => Object.assign({ n, kind: 'slot', t }, o);
  const E = (n, opts) => ({ n, kind: 'enum', opts });
  const L = (n, t, def) => ({ n, kind: 'lit', t, def }); // t: 'num' | 'str'; def: the value of a new node
  const R = (n, t) => ({ n, kind: 'slot', t, rest: true });
  const WHO = ['me', 'foe', 'any'],
    PILES = ['hand', 'deck', 'gy', 'exile', 'extra'],
    MOVE_TO = ['gy', 'hand', 'deck-top', 'deck-bottom', 'exile'];
  const NODES = [
    // ---- Summon: the top level of a summon spell (the card itself becomes the summon)
    N(
      'summonUnit',
      'summon',
      'summon',
      'Summon unit',
      [S('zone', 'objs')],
      'Summon this card as the main summon of a zone you pick from the set (front row by default).'
    ),
    N(
      'summonSupport',
      'summon',
      'summon',
      'Summon as support',
      [S('zone', 'objs')],
      'Summon this card as a support summon on a zone that has a main summon.'
    ),
    N(
      'summonEnchantment',
      'summon',
      'summon',
      'Summon enchantment',
      [S('zone', 'objs')],
      'Summon this card in a back row zone you pick from the set.'
    ),
    // ---- Pure effects
    N('draw', 'effect', 'action', 'Draw', [S('who', 'player'), S('n', 'num')], 'The player draws n cards.'),
    N(
      'mill',
      'effect',
      'action',
      'Mill',
      [S('who', 'player'), S('n', 'num')],
      'The top n cards of the player’s deck go to the GY.'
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
      'damage',
      'effect',
      'action',
      'Deal damage',
      [S('to', 'objs'), S('n', 'num'), E('mode', ['normal', 'nonLethal', 'temporary', 'combat'])],
      'Deals n damage to each object.'
    ),
    N('heal', 'effect', 'action', 'Heal', [S('to', 'objs'), S('n', 'num')], 'Removes n damage from each object.'),
    N('gainLife', 'effect', 'action', 'Gain life', [S('who', 'player'), S('n', 'num')], 'The player gains n life.'),
    N(
      'payLife',
      'effect',
      'action',
      'Pay life',
      [S('who', 'player'), S('n', 'num')],
      'The player pays n life (a cost: the paid status).'
    ),
    N(
      'move',
      'effect',
      'action',
      'Move',
      [S('what', 'objs'), E('to', MOVE_TO)],
      'The only zone change. Destroy / bounce / spin / exile are words for it. A lesser summon that moves vanishes.'
    ),
    N(
      'summon',
      'effect',
      'action',
      'Summon card',
      [S('what', 'objs'), S('zone', 'objs'), E('role', ['main', 'support'])],
      'Summons the cards (from any pile) to a zone picked from the set.'
    ),
    N(
      'summonLesser',
      'effect',
      'action',
      'Summon lesser',
      [L('name', 'str'), S('power', 'num'), S('hp', 'num'), S('zone', 'objs')],
      'Creates a lesser summon (vanishes when it leaves the board).'
    ),
    N(
      'addCounter',
      'effect',
      'action',
      'Add counter',
      [S('to', 'objs'), L('kind', 'str'), S('n', 'num')],
      'Puts n counters of a kind on each object.'
    ),
    N(
      'removeCounter',
      'effect',
      'action',
      'Remove counter',
      [S('from', 'objs'), L('kind', 'str'), S('n', 'num')],
      'Removes up to n counters of a kind.'
    ),
    N(
      'shield',
      'effect',
      'action',
      'Shield',
      [S('what', 'objs'), E('color', ['blue', 'red']), E('until', ['endOfTurn', 'leaves', 'never'])],
      'Blue: unaffected by non-targeting effects. Red: untargetable.'
    ),
    N(
      'hitStack',
      'effect',
      'action',
      'Hit stack object',
      [S('what', 'objs'), S('n', 'num')],
      'Damages a stack object (HP 0 resolves, -1 countered). No effect on an Attack.'
    ),
    N(
      'attack',
      'effect',
      'action',
      'Attack',
      [S('attacker', 'objs'), S('target', 'objs')],
      'The summon attacks the target (an Attack stack object).'
    ),
    N('cancelAttack', 'effect', 'action', 'Cancel attack', [S('what', 'objs')], 'Removes the Attack from the stack.'),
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
    N('reveal', 'effect', 'action', 'Reveal', [S('what', 'objs')], 'Reveals the cards to both players.'),
    N('shuffle', 'effect', 'action', 'Shuffle deck', [S('who', 'player')], 'Shuffles the player’s deck.'),
    N('win', 'effect', 'action', 'Win the game', [S('who', 'player')], 'The player wins.'),
    // ---- Passive (only in passive spells)
    N(
      'statBoost',
      'passive',
      'passive',
      'Stat boost',
      [S('what', 'objs'), S('power', 'num'), S('hp', 'num')],
      'The objects get +power / +hp while this applies.'
    ),
    N(
      'setStats',
      'passive',
      'passive',
      'Set stats',
      [S('what', 'objs'), S('power', 'num'), S('hp', 'num')],
      'The objects have base power / hp equal to these.'
    ),
    N(
      'grantKeyword',
      'passive',
      'passive',
      'Grant keyword',
      [S('what', 'objs'), E('keyword', ['Flash', 'Retaliate', 'Duplicate'])],
      'The objects have the keyword.'
    ),
    N(
      'disableSpells',
      'passive',
      'passive',
      'Disable spells',
      [S('what', 'objs'), E('which', ['all', 'activated', 'trigger', 'passive'])],
      'The objects’ spells of that kind do nothing (crossed out).'
    ),
    N(
      'replaceSpell',
      'passive',
      'passive',
      'Replace spell',
      [S('what', 'objs'), L('spell', 'str'), R('with', 'action')],
      'The named spell of the objects does these statements instead.'
    ),
    N(
      'extendSpell',
      'passive',
      'passive',
      'Extend spell',
      [S('what', 'objs'), L('spell', 'str'), R('also', 'action')],
      'The named spell of the objects also does these statements after its own.'
    ),
    N(
      'replacement',
      'passive',
      'passive',
      'Replacement',
      [S('if', 'event'), R('instead', 'action')],
      'If the event would happen, these statements happen instead.'
    ),
    N(
      'rename',
      'passive',
      'passive',
      'Replace name',
      [S('what', 'objs'), L('name', 'str')],
      'The objects’ name is this name.'
    ),
    N('cantAttack', 'passive', 'passive', 'Can’t attack', [S('what', 'objs')], 'The objects can’t attack.'),
    N(
      'passiveShield',
      'passive',
      'passive',
      'Shielded',
      [S('what', 'objs'), E('color', ['blue', 'red'])],
      'The objects have the shield while this applies.'
    ),
    // ---- Trigger events
    N(
      'onEnter',
      'event',
      'event',
      'enters the board',
      [S('what', 'objs')],
      'When one of the objects enters the board.'
    ),
    N(
      'onLeave',
      'event',
      'event',
      'leaves the board',
      [S('what', 'objs')],
      'When one of the objects leaves the board.'
    ),
    N(
      'onDies',
      'event',
      'event',
      'dies',
      [S('what', 'objs')],
      'When one of the objects goes from the board to the GY.'
    ),
    N('onAttack', 'event', 'event', 'attacks', [S('what', 'objs')], 'When one of the objects attacks.'),
    N(
      'onDamaged',
      'event',
      'event',
      'is damaged',
      [S('what', 'objs'), E('by', ['any', 'combat', 'effect'])],
      'When one of the objects takes damage.'
    ),
    N('onTurnStart', 'event', 'event', 'turn starts', [S('whose', 'player')], 'At the start of the player’s turn.'),
    N('onTurnEnd', 'event', 'event', 'turn ends', [S('whose', 'player')], 'At the end of the player’s turn.'),
    N('onDraw', 'event', 'event', 'draws', [S('who', 'player')], 'When the player draws a card.'),
    N('onCast', 'event', 'event', 'casts a spell', [S('who', 'player')], 'When the player puts a spell on the stack.'),
    // ---- Function
    N(
      'then',
      'function',
      'action',
      'then',
      [R('do', 'action')],
      'Runs in order; each step only if the step before it happened.'
    ),
    N('and', 'function', 'action', 'and', [R('do', 'action')], 'Runs all of them at the same time.'),
    N(
      'if',
      'function',
      'action',
      'if',
      [S('cond', 'bool'), S('do', 'action'), S('else', 'action', { opt: true })],
      'Branch on a condition (read when it runs).'
    ),
    N(
      'any',
      'function',
      'action',
      'any',
      [S('who', 'player'), S('from', 'objs'), S('n', 'num'), S('do', 'action')],
      'The player picks n of the set; "do" runs on each pick ("it").'
    ),
    N(
      'all',
      'function',
      'action',
      'all',
      [S('in', 'objs'), S('do', 'action')],
      'Runs "do" once per object of the set ("it" = that object).'
    ),
    N(
      'repeat',
      'function',
      'action',
      'repeat',
      [S('times', 'num'), S('do', 'action')],
      'Runs "do" n times (values read again each time).'
    ),
    // ---- Target & information gathering
    N('self', 'info', 'objs', 'this card', [], 'The card or summon this spell is on.'),
    N('it', 'info', 'objs', 'it', [], 'The current object of any / all / a filter.'),
    N(
      'player',
      'info',
      'player',
      'player',
      [E('who', ['me', 'foe', 'active', 'nonActive'])],
      'One player, seen from this spell’s controller.'
    ),
    N(
      'target',
      'info',
      'objs',
      'target',
      [E('chooser', ['me', 'foe']), S('from', 'objs'), S('n', 'num'), E('need', ['required', 'optional'])],
      'Chosen when put on the stack (Yu-Gi-Oh way), re-checked at resolution.'
    ),
    N(
      'copyTarget',
      'info',
      'objs',
      'copy target',
      [L('index', 'num', 1)],
      'The same objects as the spell’s nth target node (1 = first, top to bottom).'
    ),
    N(
      'summons',
      'info',
      'objs',
      'summons',
      [E('of', WHO), E('role', ['all', 'main', 'support', 'lesser'])],
      'Summons on the board.'
    ),
    N(
      'zones',
      'info',
      'objs',
      'zones',
      [E('of', WHO), E('row', ['front', 'back', 'any']), E('state', ['empty', 'occupied', 'any'])],
      'Board zones.'
    ),
    N('cards', 'info', 'objs', 'cards in', [S('whose', 'player'), E('pile', PILES)], 'The cards in a player’s pile.'),
    N(
      'stackObjects',
      'info',
      'objs',
      'stack objects',
      [E('kind', ['any', 'spell', 'ability', 'attack'])],
      'Objects on the stack.'
    ),
    N(
      'filter',
      'info',
      'objs',
      'filter',
      [S('set', 'objs'), S('where', 'bool')],
      'The objects of the set for which "where" is true ("it" = the object).'
    ),
    N(
      'adjacent',
      'info',
      'objs',
      'adjacent to',
      [S('what', 'objs')],
      'Zones / summons next to the objects (both players).'
    ),
    N('column', 'info', 'objs', 'column of', [S('what', 'objs')], 'Everything in the same column.'),
    N(
      'attr',
      'info',
      'num',
      'attribute',
      [S('of', 'objs'), E('attr', ['power', 'hp', 'maxHp', 'stackHp', 'counters', 'damage'])],
      'Extract a number from one object (the sum for several).'
    ),
    N('lifeOf', 'info', 'num', 'life of', [S('who', 'player')], 'The player’s life.'),
    N('nameOf', 'info', 'str', 'name of', [S('what', 'objs')], 'The object’s name.'),
    N('owner', 'info', 'player', 'owner of', [S('what', 'objs')], 'The object’s owner.'),
    N('controller', 'info', 'player', 'controller of', [S('what', 'objs')], 'The object’s controller.'),
    N('count', 'info', 'num', 'count', [S('set', 'objs')], 'How many objects are in the set.'),
    N(
      'eventObj',
      'info',
      'objs',
      'event object',
      [E('part', ['subject', 'source'])],
      'In a trigger: the object of the event, or what caused it.'
    ),
    N(
      'eventAmount',
      'info',
      'num',
      'event amount',
      [],
      'In a trigger: the event’s number (damage dealt, cards drawn...).'
    ),
    // ---- Math
    N('number', 'math', 'num', 'number', [L('value', 'num')], 'A constant number.'),
    N('string', 'math', 'str', 'string', [L('value', 'str')], 'A constant text.'),
    N('bool', 'math', 'bool', 'true / false', [E('value', ['true', 'false'])], 'A constant condition.'),
    N('add', 'math', 'num', 'add', [R('n', 'num')], 'Sum.'),
    N('sub', 'math', 'num', 'subtract', [S('a', 'num'), S('b', 'num')], 'a - b.'),
    N('mul', 'math', 'num', 'multiply', [R('n', 'num')], 'Product.'),
    N('div', 'math', 'num', 'divide', [S('a', 'num'), S('b', 'num')], 'a / b, rounded down.'),
    N('min', 'math', 'num', 'min', [R('n', 'num')], 'The smallest.'),
    N('max', 'math', 'num', 'max', [R('n', 'num')], 'The largest.'),
    N(
      'compare',
      'math',
      'bool',
      'compare',
      [S('a', 'num'), E('op', ['>', '>=', '=', '!=', '<', '<=']), S('b', 'num')],
      'Compares two numbers.'
    ),
    N('sameText', 'math', 'bool', 'same text', [S('a', 'str'), S('b', 'str')], 'Two texts are equal (card names).'),
    N('allOf', 'math', 'bool', 'and', [R('c', 'bool')], 'True if every condition is true.'),
    N('anyOf', 'math', 'bool', 'or', [R('c', 'bool')], 'True if at least one condition is true.'),
    N('not', 'math', 'bool', 'not', [S('c', 'bool')], 'The opposite.'),
    N('isEmpty', 'math', 'bool', 'is empty', [S('set', 'objs')], 'The set has no object.'),
    // ---- Meta
    N(
      'capsule',
      'meta',
      'action',
      'capsule',
      [L('label', 'str'), R('do', 'action')],
      'Groups statements under a label (collapsible); runs them in order.'
    ),
    N(
      'force',
      'meta',
      'action',
      'force execute',
      [S('do', 'action')],
      'Runs even if an earlier "then" step did not happen or the targets became illegal.'
    ),
    N(
      'fix',
      'meta',
      'num',
      'read early',
      [S('value', 'num')],
      'Reads the number when the spell is put on the stack, not at resolution.'
    ),
    N('note', 'meta', 'action', 'note', [L('text', 'str')], 'A comment for the designer. Does nothing.'),
  ];
  function N(id, cat, ret, label, args, doc) {
    return { id, cat, ret, label, args, doc };
  }
  const byId = Object.fromEntries(NODES.map(n => [n.id, n]));
  const accepts = (slotType, ret) => (ACCEPTS[slotType] || []).includes(ret);
  // a new node: enums take their first option, literals 0 / '', slots are empty (null), a rest list starts empty
  function make(id) {
    const d = byId[id];
    if (!d) throw new Error('unknown node ' + id);
    const out = [id];
    for (const a of d.args) {
      if (a.rest) break;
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
  // ---- validation: a list of {path, msg}; level 'error' (broken data) or 'empty' (an unfilled slot: a draft is allowed to have them)
  function check(node, slotType, path, out) {
    if (node == null) return (out.push({ path, level: 'empty', msg: 'empty ' + slotType + ' slot' }), out);
    if (!Array.isArray(node) || typeof node[0] !== 'string')
      return (out.push({ path, level: 'error', msg: 'not a node: ' + JSON.stringify(node) }), out);
    const d = byId[node[0]];
    if (!d) return (out.push({ path, level: 'error', msg: 'unknown node "' + node[0] + '"' }), out);
    if (slotType && !accepts(slotType, d.ret))
      out.push({ path, level: 'error', msg: d.id + ' returns ' + d.ret + ', the slot wants ' + slotType });
    const fixed = d.args.filter(a => !a.rest).length,
      hasRest = d.args.some(a => a.rest);
    if (node.length - 1 < fixed || (!hasRest && node.length - 1 > fixed))
      out.push({
        path,
        level: 'error',
        msg: d.id + ' takes ' + (hasRest ? 'at least ' : '') + fixed + ' argument(s), got ' + (node.length - 1),
      });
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
  // ---- the card. frame: spell | unit | enchantment. A spell (the card's own spell, a summon spell or an ability) is
  // {name, kind, speed, hp, when, cond, cost:[statements], effect:[statements]}
  const FRAMES = ['spell', 'unit', 'enchantment'];
  const SPELL_KINDS = {
    spell: { label: 'Spell', stmt: 'action', speeds: ['Slow', 'Quick'] }, // the card's own spell (Slow costs 1 AP)
    summon: { label: 'Summon spell', stmt: 'summon', speeds: ['Slow', 'Quick'] },
    activated: { label: 'Activate spell', stmt: 'action', speeds: ['Slow', 'Fast'] },
    trigger: { label: 'Trigger spell', stmt: 'action', when: true },
    passive: { label: 'Passive spell', stmt: 'passive', noStack: true },
  };
  const LISTS = { activated: 'activate', trigger: 'trigger', passive: 'passive' }; // card field -> label
  const newSpell = kind => {
    const k = SPELL_KINDS[kind],
      s = { name: '', kind };
    if (k.speeds) s.speed = k.speeds[0];
    if (!k.noStack && kind !== 'spell' && kind !== 'summon') s.hp = 1; // the card's spell / summon spell use the card's spell HP
    if (k.when) s.when = null;
    if (!k.noStack) {
      s.cond = null;
      s.cost = [];
    }
    s.effect = [];
    return s;
  };
  const emptyCard = () => ({
    v: 1,
    frame: 'spell',
    name: '',
    art: { type: 'none', path: '' },
    types: [],
    hp: 0, // the spell HP (stack HP of the card's spell / summon spell)
    spell: newSpell('spell'),
    power: 0,
    unitHp: 1,
    summon: Object.assign(newSpell('summon'), { effect: [['summonUnit', ['zones', 'me', 'front', 'empty']]] }),
    activated: [],
    trigger: [],
    passive: [],
  });
  function checkSpell(s, path, out) {
    const k = SPELL_KINDS[s && s.kind];
    if (!k) return (out.push({ path, level: 'error', msg: 'unknown spell kind ' + (s && s.kind) }), out);
    if (k.speeds && !k.speeds.includes(s.speed))
      out.push({ path: path.concat('speed'), level: 'error', msg: 'speed must be ' + k.speeds.join(' or ') });
    if ('hp' in s && !(Number.isInteger(s.hp) && s.hp >= 0))
      out.push({ path: path.concat('hp'), level: 'error', msg: 'HP must be a whole number >= 0' });
    if (k.when) check(s.when, 'event', path.concat('when'), out);
    if (!k.noStack && s.cond != null) check(s.cond, 'bool', path.concat('cond'), out);
    for (const f of k.noStack ? ['effect'] : ['cost', 'effect']) {
      if (!Array.isArray(s[f])) {
        out.push({ path: path.concat(f), level: 'error', msg: f + ' must be a list' });
        continue;
      }
      // the cost part holds actions (life, action points, picks); the effect part holds the kind's statements
      s[f].forEach((n, i) => check(n, f === 'cost' ? 'action' : k.stmt, path.concat(f, i), out));
    }
    if (!s.effect || !s.effect.length)
      out.push({ path: path.concat('effect'), level: 'empty', msg: 'the spell does nothing yet' });
    return out;
  }
  // the spells a frame has, as [path, spell] (path = keys into the card)
  function spellsOf(c) {
    if (c.frame === 'spell') return [[['spell'], c.spell]];
    const out = [[['summon'], c.summon]];
    for (const f in LISTS) (c[f] || []).forEach((s, i) => out.push([[f, i], s]));
    return out;
  }
  function validateCard(c) {
    const out = [];
    if (!c || typeof c !== 'object') return [{ path: [], level: 'error', msg: 'not a card object' }];
    if (!FRAMES.includes(c.frame))
      out.push({ path: ['frame'], level: 'error', msg: 'frame must be ' + FRAMES.join(' / ') });
    if (typeof c.name !== 'string' || !c.name.trim()) out.push({ path: ['name'], level: 'empty', msg: 'no name' });
    if (!Array.isArray(c.types) || c.types.some(t => typeof t !== 'string'))
      out.push({ path: ['types'], level: 'error', msg: 'types must be a list of texts' });
    if (!c.art || !['none', 'model', 'png'].includes(c.art.type))
      out.push({ path: ['art'], level: 'error', msg: 'art type must be none / model / png' });
    const whole = (k, min) => {
      if (!(Number.isInteger(c[k]) && c[k] >= min))
        out.push({ path: [k], level: 'error', msg: k + ' must be a whole number >= ' + min });
    };
    whole('hp', 0);
    if (c.frame !== 'spell') {
      whole('power', 0);
      whole('unitHp', 0);
      for (const f in LISTS)
        if (!Array.isArray(c[f])) out.push({ path: [f], level: 'error', msg: f + ' must be a list' });
    }
    if (FRAMES.includes(c.frame)) for (const [p, s] of spellsOf(c)) checkSpell(s, p, out);
    return out;
  }
  // the exported card: only what its frame uses
  function exportCard(c) {
    const base = { v: 1, frame: c.frame, name: c.name, art: c.art, types: c.types, hp: c.hp };
    if (c.frame === 'spell') return Object.assign(base, { spell: c.spell });
    return Object.assign(base, {
      power: c.power,
      unitHp: c.unitHp,
      summon: c.summon,
      activated: c.activated,
      trigger: c.trigger,
      passive: c.passive,
    });
  }
  // an imported card: missing fields get their defaults (so a spell card export opens as a unit too); validate it afterwards
  function importCard(json) {
    const j = typeof json === 'string' ? JSON.parse(json) : json;
    if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('a card is a JSON object');
    const c = Object.assign(emptyCard(), JSON.parse(JSON.stringify(j)));
    if (j.frame !== 'spell' && !j.spell) c.spell = newSpell('spell');
    return c;
  }
  // text form for docs and logs: (damage (target me (summons foe all) (number 1) required) (number 3) normal)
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
  return {
    CATS,
    NODES,
    byId,
    ACCEPTS,
    accepts,
    make,
    argAt,
    check,
    FRAMES,
    SPELL_KINDS,
    LISTS,
    newSpell,
    emptyCard,
    spellsOf,
    validateCard,
    checkSpell,
    exportCard,
    importCard,
    toText,
  };
})();
