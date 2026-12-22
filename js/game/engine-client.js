// engine-client.js - the board's pure part (no DOM, tested): what a seat view means for the 3D board
// (js/screens/engine-board.js). Everything is read from the view and the legal actions the host sends; no rules here.
const EngineClient = (function () {
  const L = EngineTableLogic;
  // the stop kinds a seat can set (setStop), in the order of the stop buttons: part of the requests, the client loads no rules
  // (suite engine-manager checks them against Turn.STOPS)
  const STOPS = ['value', 'combat', 'passing', 'stackEmpty'];
  const TYPE = { spell: 'spell', summonUnit: 'creature', extraDeckUnit: 'creature', summonEnchantment: 'enchantment' };
  // a seen card or summon as the old card face's definition (drawCardFace, cardColor, artURL); null = face down
  function face(o) {
    if (!o || o.hidden || !o.cardId) return null;
    const type = o.type === 'summon' ? (o.kind === 'unit' ? 'creature' : 'enchantment') : TYPE[o.frame] || 'spell';
    return {
      id: o.cardId,
      art: o.art || '',
      name: String(o.name).replace(/ #\d+$/, ''), // the number is shown in the inspector, not on the face
      type,
      timing: o.speed || null,
      extra: o.frame === 'extraDeckUnit',
    };
  }
  // the two badges: [now, printed]; a card shows the stats it will have, a spell its stack HP, a support none
  function badges(o) {
    if (!o || o.hidden || o.suppressed) return null;
    const pr = o.printed;
    if (o.type === 'summon') return { pw: o.power == null ? null : [o.power, pr.power], hp: [o.hp, pr.hp] };
    if (pr) return { pw: pr.power == null ? null : [pr.power, pr.power], hp: [pr.hp, pr.hp] };
    return o.type === 'card' ? { pw: null, hp: [o.spellHp, o.spellHp] } : null;
  }
  // how one option of a question is answered: 'player' (a life bar), 'zone', 'table' (a card or summon lying on the table or in a
  // hand), 'stack' (a stack row), 'list' (the panel). Orders are always made in the panel
  function how(v, x) {
    const k = ((v.choice || {}).about || {}).kind;
    if (k === 'order' || k === 'arrange') return 'list';
    if (typeof x === 'number') return 'player';
    if (v.zones[x]) return 'zone';
    if (v.stack.includes(x)) return 'stack';
    const onTable =
      Object.values(v.zones).some(z => z.main === x || z.supports.includes(x)) || v.piles.hand.some(h => h.includes(x));
    return onTable ? 'table' : 'list';
  }
  // which object asks: the trigger being put on the stack, the card being cast or used (asker), else the top of the stack
  function source(v, asker) {
    const a = (v.choice || {}).about || {};
    return a.trigger ? a.trigger.self : a.kind === 'order' ? null : asker || v.stack[0] || null;
  }
  // an option in the panel: {text, sub (small print), boxes (a trigger's text), obj (the card it shows)}
  function option(v, x) {
    const a = (v.choice || {}).about || {},
      t = a.kind === 'order' && /^t\d+$/.test(x) ? a.triggers[+x.slice(1)] : null,
      mode = /^mode(\d+)$/.exec(x),
      o = v.objs[x];
    if (t)
      return {
        text: (v.objs[t.self] || {}).name || 'Trigger',
        sub: t.by && t.by.length ? 'Set off by ' + t.by.map(b => b.name).join(', ') : '', // owner 2026-12-15
        boxes: t.boxes || [],
        obj: v.objs[t.self] || null,
      };
    if (x === 'yes' || x === 'no') return { text: x === 'yes' ? 'Yes' : 'No', sub: '', obj: null };
    // the deck in an arrange question (owner 2026-12-19): cards above it go on top, cards below it to the bottom
    if (a.kind === 'arrange' && x === 'deck')
      return { text: a.whose === v.seat ? 'Your deck' : "Your foe's deck", sub: '', obj: null, deck: true };
    // a mode by the words the engine sent (owner 2026-12-12: "Mode 1" told nothing, and was the 0+ mode)
    if (mode) return { text: (a.labels && a.labels[x]) || 'Mode ' + mode[1], sub: '', obj: null };
    // a card off the board says whose pile it is in, in the log's words (owner 2026-12-16: Keldo's targets mixed both GYs and two
    // King of the Swamp rows looked the same)
    const pile =
        o &&
        o.place &&
        a.kind !== 'arrange' &&
        { gy: 'GY', exile: 'exile', deck: 'deck', extra: 'extra deck', hand: 'hand' }[o.place.at],
      at = pile ? ' (' + (o.owner === v.seat ? 'your ' : "your foe's ") + pile + ')' : '';
    return { text: L.optionLabel(v, x) + at, sub: '', obj: o || null };
  }
  // a list of options with the seat's own cards first, then the foe's, each in the engine's order (owner 2026-12-16)
  function mineFirst(v, list) {
    const rank = x => {
      const o = v.objs[x];
      return o && o.owner != null ? (o.owner === v.seat ? 0 : 1) : 0;
    };
    return list
      .map((x, i) => [x, i])
      .sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1])
      .map(p => p[0]);
  }
  // the question of this seat as {title, list, quick, confirm, cancel, panel}: list = the options picked in the panel; quick = one
  // click answers it; confirm = it needs the Confirm button (several picks, or "none" is an answer); panel = the question panel is
  // open: a list, or a Confirm, which always sits in the panel under its search box (owner 2026-12-12). null = nothing asked
  // the fusion panel (owner 2026-12-15): a question that picks an extra deck unit of this seat (step 'unit'), or a fusion material
  // (step 'material'): {step, unit (the unit's id), slot (1..of), of, picked, included, slots (each material's words)}; else null
  function fusion(v) {
    const c = v.choice,
      a = (c && c.about) || {};
    if (!c || c.waiting || !c.options.length) return null;
    if (a.kind === 'material') {
      const u = v.objs[a.card],
        boxes = (u && v.cards && v.cards[u.cardId] && v.cards[u.cardId].boxes) || [],
        mats = boxes.find(b => b.kind === 'materials'),
        lines = mats ? mats.lines.filter(l => l.k === 'mat').map(l => l.t) : [];
      return {
        step: 'material',
        unit: a.card,
        slot: a.i,
        of: a.of,
        picked: a.picked || [],
        included: a.included || [],
        slots: Array.from({ length: a.of }, (_, i) => lines[i] || 'Material ' + (i + 1)),
      };
    }
    const extra = ((v.piles && v.piles.extra) || [])[v.seat] || [];
    if (a.kind === 'pick' && c.n === 1 && c.options.every(x => extra.includes(x))) return { step: 'unit' };
    return null;
  }
  function ask(v, asker) {
    const c = v.choice;
    if (!c || c.waiting) return null;
    const fu = fusion(v);
    if (fu) {
      // picked with a click, sent with the panel's own button (Next / Fuse): the player sees the step before it goes
      const u = fu.step === 'material' ? v.objs[fu.unit] : null,
        title =
          fu.step === 'unit'
            ? 'Fusion summon: choose the extra deck unit.'
            : 'Fusion summon' + (u && u.name ? ': ' + u.name : '') + ' · material ' + fu.slot + ' of ' + fu.of + '.';
      return {
        title,
        list: c.options.slice(),
        quick: false,
        confirm: true,
        cancel: !!c.cancel,
        panel: true,
        fusion: fu,
      };
    }
    const quick = c.n === 1 && c.min === 1,
      hows = new Set(c.options.map(x => how(v, x))),
      what = hows.has('list')
        ? 'option'
        : hows.size > 1
          ? 'target'
          : hows.has('zone')
            ? 'zone'
            : hows.has('player')
              ? 'player'
              : 'target',
      a = c.about || {},
      // what the question is for, as the engine words it (a pick / target: the card's text or its statement, owner 2026-12-12)
      t = (
        a.prompt
          ? a.prompt
          : a.kind && a.kind !== 'pick' && a.kind !== 'target' && a.kind !== 'zone'
            ? L.choiceTitle(v, c, L.wants(c)).replace(/:$/, '')
            : 'Choose ' + (quick ? 'a' + (what === 'option' ? 'n ' : ' ') + what : L.wants(c) + ' ' + what + 's')
      ).replace(/([^.?!])$/, '$1.');
    const list = c.options.filter(x => how(v, x) === 'list');
    return {
      title: asker ? asker + ': ' + t[0].toLowerCase() + t.slice(1) : t,
      list,
      quick,
      confirm: !quick,
      cancel: !!c.cancel,
      panel: list.length > 0 || !quick,
    };
  }
  // the Cancel button's words: what it takes back (owner 2026-12-19)
  const cancelLabel = c => (c && c.cancelName ? 'Cancel ' + c.cancelName : 'Cancel');
  // the picks after a click on option x: again = undone, one pick = replaced, full = unchanged
  // the order question: a once per turn sibling of a picked trigger (same `once` number) is greyed out, it cannot be picked: only
  // one of them can go on the stack (owner 2026-12-15)
  function blocked(c, picks, x) {
    const a = (c && c.about) || {},
      t = a.kind === 'order' && /^t\d+$/.test(x) ? (a.triggers || [])[+x.slice(1)] : null;
    if (!t || t.once == null || picks.includes(x)) return false;
    return picks.some(y => y !== x && /^t\d+$/.test(y) && ((a.triggers || [])[+y.slice(1)] || {}).once === t.once);
  }
  // ---- the order question as the stack reads (owner 2026-12-16): the rows top to bottom are the triggers as they go on the stack
  // (top = first on = resolves last, like the stack panel, oldest on top); the bottom row resolves first. The engine's answer lists
  // the first to resolve first, so it is the rows read bottom up. orderStart: the engine's order as rows (no change if untouched)
  // the arrange question (owner 2026-12-19): rows top to bottom as the cards will lie: the engine's order as it is (no reverse)
  const orderStart = c =>
    c.about && c.about.kind === 'arrange' ? (c.options || []).slice() : (c.options || []).slice().reverse();
  // a row moved by one (d = -1 up, 1 down), or to the row index d when at (a drag); the list unchanged when it cannot move
  function orderMove(list, x, d, at) {
    const i = list.indexOf(x),
      j = at ? Math.max(0, Math.min(list.length - 1, d)) : i + d;
    if (i < 0 || j < 0 || j >= list.length || j === i) return list;
    const out = list.slice();
    out.splice(i, 1);
    out.splice(j, 0, x);
    return out;
  }
  const orderAnswer = (list, binned, kind) =>
    kind === 'arrange' ? list.slice() : list.filter(x => !binned.includes(x)).reverse();
  // the arrange question: a row of the list moved (orderMove); when the cards may not go to the bottom (L4) the deck stays last
  function arrangeMove(c, list, x, d, at) {
    const out = orderMove(list, x, d, at);
    return c && c.about && !c.about.bottom ? out.filter(y => y !== 'deck').concat(['deck']) : out;
  }
  // the once per turn siblings that will not go on the stack: of each group only the bottom row (not binned) counts
  function orderGreyed(c, list, binned) {
    const tr = ((c && c.about) || {}).triggers || [],
      seen = new Set(),
      out = new Set();
    for (let i = list.length - 1; i >= 0; i--) {
      const x = list[i],
        t = /^t\d+$/.test(x) ? tr[+x.slice(1)] : null;
      if (!t || t.once == null || binned.includes(x)) continue;
      if (seen.has(t.once)) out.add(x);
      else seen.add(t.once);
    }
    return out;
  }
  // "Targeted by" (owner 2026-12-16: Mudora's targets in the GY could not be told apart when Keldo picked its own): id -> the stack
  // objects (not attacks) that declared it as a target, oldest first, mine = the seat on screen controls it
  function targetedBy(v) {
    const out = new Map();
    for (const id of (v.stack || []).slice().reverse()) {
      const o = v.objs[id];
      if (!o || o.type === 'attack') continue;
      for (const x of new Set((o.targets || []).flat())) {
        if (!out.has(x)) out.set(x, []);
        out.get(x).push({ id, name: o.name, mine: o.controller === v.seat });
      }
    }
    return out;
  }
  // the secrets this seat reads on a card, summon or zone (owner 2026-12-22): id -> [{name, sure, mine}]. Its own: where it is (sure);
  // the other player's: every card or zone it may still be on. One line per name (n = how many of them it may be)
  function secretsBy(v) {
    const out = new Map();
    for (const r of v.secrets || [])
      for (const x of r.on != null ? [r.on] : r.cands) {
        if (!out.has(x)) out.set(x, []);
        const list = out.get(x),
          had = list.find(t => t.name === r.name && t.sure === (r.on != null));
        if (had) had.n++;
        else list.push({ name: r.name || 'an effect', sure: r.on != null, mine: r.by === v.seat, n: 1 });
      }
    return out;
  }
  const secretWords = t =>
    t.sure
      ? 'Secret: ' + t.name + (t.n > 1 ? ' ×' + t.n : '')
      : 'Might have ' + (t.n > 1 ? 'up to ' + t.n + ' ' : '') + t.name;
  // questions with only one answer (owner 2026-12-15): the engine asks them; the client may answer them by itself, a setting per
  // kind (Settings 'engineAutoOne': {target, pick, material, zone, mode, other}; off = the player answers). Never an order (the
  // order is the answer) or a yes / no
  const AUTO_KINDS = ['target', 'pick', 'material', 'zone', 'mode', 'other'];
  const autoKind = c => {
    const k = (c && c.about && c.about.kind) || 'other';
    if (['order', 'arrange', 'may', 'sayYes'].includes(k)) return null;
    return AUTO_KINDS.includes(k) ? k : 'other';
  };
  // the answer to give by itself, or null
  function autoAnswer(c, prefs) {
    const k = autoKind(c);
    if (!k || !prefs || !prefs[k] || !c.options.length || c.options.length > c.n) return null;
    return c.options.slice(0, c.n);
  }
  function toggle(c, picks, x) {
    if (!c.options.includes(x) || blocked(c, picks, x)) return picks;
    if (picks.includes(x)) return picks.filter(y => y !== x);
    if (c.n === 1) return [x];
    return picks.length < c.n ? picks.concat([x]) : picks;
  }
  // a click on the table: the option it stands for (the summon itself, else its zone), or null
  function optionAt(v, obj, zone) {
    const c = v.choice;
    if (!c || c.waiting) return null;
    return [obj, zone].find(x => x != null && c.options.includes(x) && how(v, x) !== 'list') ?? null;
  }
  // the player's own spell of a role as a command: {t: 'activate', obj: 'player', i} when legal now, else null
  const roleCmd = (v, acts, role) => {
    const i = ((v.players[v.seat] || {}).abilities || []).findIndex(a => a.role === role);
    return i < 0 ? null : acts.find(c => c.t === 'activate' && c.obj === 'player' && c.i === i) || null;
  };
  // the middle strip's buttons (owner 2026-12-18 A4): the viewing player's Combat and Passing spells, by their names; cmd null =
  // not legal now; none outside the avatar turn or for a role the avatar lacks
  function roleButtons(v, acts) {
    if (!v || !v.players || !v.players[v.seat]) return [];
    const abs = (v.players[v.seat] || {}).abilities || [];
    return ['combat', 'passing'].flatMap(role => {
      const a = abs.find(x => x.role === role);
      return a
        ? [{ id: role, text: a.name || (role === 'combat' ? 'Combat' : 'Passing'), cmd: roleCmd(v, acts, role) }]
        : [];
    });
  }
  // the action buttons; cmd null = not legal now: Pass, and Draw only while the debug Draw action is on (the Combat / Passing
  // spells are the middle strip's, roleButtons)
  function buttons(acts) {
    const has = t => acts.find(c => c.t === t) || null;
    return (has('draw') ? [{ id: 'draw', text: 'Draw', cls: 'c-go', cmd: has('draw') }] : []).concat([
      { id: 'pass', text: 'Pass', cls: 'c-pass', cmd: has('pass') },
    ]);
  }
  // what the client does by itself; null = wait for the player. o.actions: 'off' passes everything, 'normal' stops when a card (not
  // a muted one) could be used, 'always' never passes; a stop on the Value / Combat / Passing spell on top of the stack waits
  // (owner 2026-12-18 T6). o.autoTurn: a turn with nothing left to do ends by itself with the Passing spell (the only command left,
  // or with actions off no point left). o.muted: a Set of object ids (a marker of the client, no rule)
  function auto(v, acts, o) {
    const pass = acts.find(c => c.t === 'pass') || null;
    if (v.choice || v.result || o.actions === 'always') return null;
    if (pass && roleStop(v)) return null;
    if (pass)
      return o.actions === 'off' || !acts.some(c => (c.card || c.obj) && !o.muted.has(c.card || c.obj)) ? pass : null;
    if (!o.autoTurn || v.turn.player !== v.seat) return null;
    const end = roleCmd(v, acts, 'passing');
    return end && (o.actions === 'off' ? !v.players[v.seat].ap : acts.length === 1) ? end : null;
  }
  // the stop the seat set for the spell on top of the stack (a Value / Combat / Passing spell: always the turn player's): own on
  // your own turn, opp on the other player's
  function roleStop(v) {
    const top = v.stack && v.stack.length ? v.objs[v.stack[0]] : null,
      stops = (v.players[v.seat] || {}).stops;
    if (!top || !top.role || !stops) return false;
    return !!(stops[v.turn.player === v.seat ? 'own' : 'opp'] || {})[top.role];
  }
  // the attack counters an object holds (public: its statuses), 0 for none or a missing object
  function attackCounters(o) {
    return ((o && o.statuses) || []).reduce(
      (n, s) => n + (s.kind === 'counter' && s.name === 'attack' && s.amount > 0 ? s.amount : 0),
      0
    );
  }
  // the summons that carry an attack sword (owner 2026-12-19): every main summon on the table holding an attack counter, either
  // side, whether or not it can attack right now; and an attacker whose attack is on the stack (its counter is spent)
  function swordIds(v) {
    const out = new Set();
    for (const z of Object.values(v.zones || {})) if (z.main && attackCounters(v.objs[z.main]) > 0) out.add(z.main);
    for (const id of v.stack || []) {
      const o = v.objs[id];
      if (o && o.type === 'attack' && o.source) out.add(o.source);
    }
    return out;
  }
  // the Passing spell (owner 2026-12-18): a summon that can still attack whose attack counters end with the turn (counters
  // "until" the Passing spell is put on the stack or resolves; Village Maiden's stay). The text of the warning, or null
  function passingWarning(v, acts, cmd) {
    if (!cmd || cmd.t !== 'activate' || cmd.obj !== 'player') return null;
    const a = ((v.players[v.seat] || {}).abilities || [])[cmd.i];
    if (!a || a.role !== 'passing') return null;
    const n = acts.filter(c => {
      if (c.t !== 'attack') return false;
      const o = v.objs[c.obj];
      return (
        !!o &&
        (o.statuses || []).some(
          s =>
            s.kind === 'counter' &&
            s.name === 'attack' &&
            s.amount > 0 &&
            (s.until === 'passingPut' || s.until === 'turnEnd' || s.until === 'turnEnd:' + v.seat)
        )
      );
    }).length;
    if (!n) return null;
    return n === 1
      ? 'A summon of yours can still attack, and its attack counters end with the turn. End your turn?'
      : n + ' summons of yours can still attack, and their attack counters end with the turn. End your turn?';
  }
  // casting a unit / enchantment with no free zone in its row (owner 2026-12-22: only warn, going on the stack may be worth it)
  function roomWarning(v, cmd) {
    const o = cmd && cmd.t === 'cast' ? v.objs[cmd.card] : null;
    return o && o.noRoom
      ? 'You have no free ' +
          o.noRoom +
          ' zone: ' +
          o.name +
          ' will not be summoned and goes to the GY. Cast it anyway?'
      : null;
  }
  // a command the player should confirm first: the Passing spell while a summon could still attack with counters that end with the
  // turn (passingWarning; owner 2026-12-12, then the avatar update), a summon with no free zone (roomWarning). The text, or null
  const endWarning = (v, acts, cmd) => passingWarning(v, acts, cmd) || roomWarning(v, cmd);
  // the two buttons of that warning: [go on, do not]
  const warningButtons = cmd => (cmd.t === 'cast' ? ['Cast it', 'Keep it'] : ['End turn', 'Keep attacking']);
  // an object's own commands as menu entries
  function menu(v, acts, id) {
    const o = v.objs[id] || {};
    return acts
      .filter(c => c.card === id || c.obj === id)
      .map(cmd => {
        const a = cmd.t === 'activate' ? (o.abilities || [])[cmd.i] || {} : null;
        return {
          cmd,
          text:
            cmd.t === 'cast'
              ? 'Play'
              : cmd.t === 'attack'
                ? 'Attack'
                : (a.speed || 'Activate') + ': ' + (a.name || 'ability ' + (cmd.i + 1)),
        };
      });
  }
  // until a player's turn ends (turnEnd:0 / turnEnd:1), as this seat reads it; '' for any other until
  const turnOf = (v, u) =>
    /^turnEnd:[01]$/.test(u || '') ? 'until ' + (+u.slice(8) === v.seat ? 'your' : "your foe's") + ' turn ends' : '';
  // a status as words; null = nothing a player needs to read
  function status(v, s) {
    const until =
        s.until === 'turnEnd'
          ? ' (until end of turn)'
          : s.until === 'passingPut'
            ? ' (until the Passing spell is put on the stack)'
            : turnOf(v, s.until)
              ? ' (' + turnOf(v, s.until) + ')'
              : '',
      src = s.source && v.objs[s.source] && v.objs[s.source].name ? ' from ' + v.objs[s.source].name : '';
    switch (s.kind) {
      case 'damage':
        return s.amount + ' damage' + ((s.flags || []).includes('nonLethal') ? ', non-lethal' : '') + src + until;
      case 'paid':
        return 'Paid ' + s.amount + ' life' + src;
      case 'stackDamage':
        return s.amount + ' damage on the stack' + src;
      case 'counter':
        return s.amount + ' ' + s.name + ' counter' + (s.amount === 1 ? '' : 's');
      case 'revealed':
        return 'Revealed';
      case 'map': // the Maps section shows it (owner 2026-12-16)
      default:
        return null;
    }
  }
  // ---- the inspector's Maps section (owner 2026-12-16; one block per map since 2026-12-19): a view's maps, newest first, as
  // {key, name (what it changes, in words), tag (how long), source ("Prisoner · Combat rules"), desc (the source spell's written
  // description), text (the generated text, behind Details)}
  const MAP_FN = { power: 'Power', maxHp: 'Max HP' };
  const MAP_NAMES = {
    power: 'Power',
    maxHp: 'Max HP',
    canBeAffected: 'Affected by effects',
    attackSpeed: 'Attack speed',
    canActivate: 'Activate spells usable',
    canArrive: 'Can arrive on the board',
    canCast: 'Can cast',
    canMove: 'Can move',
    canStrikeBack: 'Can strike back',
    whereCardGoes: 'Where cards go',
    damageTo: 'Damage taken',
    damageGoesTo: 'Damage goes to',
    spellEffect: 'Spell replaced',
    whenDamageDealt: 'Damage dealt',
    diesAtLethal: 'Dies at lethal damage',
    gainLife: 'Life gain',
    whenLifeGained: 'Life gained',
    whenCannotDraw: 'Empty deck',
    canBeTargeted: 'Can be targeted',
    whenMainLeaves: 'Main summon left',
    canFillSlot: 'Fits as material',
    canResolve: 'Resolves',
    spellsOf: 'Spells',
    controllerAfterCast: 'Controller once cast',
    canUseSpells: 'Spells usable',
    stackHp: 'HP on the stack',
    summonAs: 'Summoned as',
    typesOf: 'Types',
    visibleTo: 'Seen by',
    canUseZone: 'Zone usable',
  };
  // a map without a name of its own: its words split ("someMap" -> "Some map")
  const mapName = m =>
    MAP_NAMES[m] ||
    String(m)
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .replace(/^./, c => c.toUpperCase());
  const UNTIL = {
    turnEnd: 'until end of turn',
    passingPut: 'until the Passing spell is put on the stack',
    leaves: 'until it leaves',
    never: 'permanent', // owner 2026-12-19: "for good" read as nothing
  };
  const mapSource = (v, r) =>
    r.hidden
      ? 'a hidden source'
      : r.source === 0 || r.source === 1
        ? avatarName(v, r.source) || (r.source === v.seat ? 'you' : 'your foe') // a player's spell: their avatar (owner 2026-12-19)
        : r.sourceName || 'an effect';
  function avatarName(v, p) {
    const a = ((v.players || [])[p] || {}).avatar;
    return a && a.name ? a.name : null;
  }
  function mapLines(v, maps) {
    return (maps || []).map(r => ({
      key: r.seq + ':' + r.map,
      name: mapName(r.map),
      tag: r.kind === 'status' ? UNTIL[r.until] || turnOf(v, r.until) || 'status' : 'passive',
      source: mapSource(v, r) + (r.spell && !r.hidden ? ' · ' + r.spell : ''),
      desc: r.hidden ? null : r.desc || null,
      text: r.hidden || !r.text ? null : r.kind === 'status' ? 'becomes: ' + r.text : r.text,
    }));
  }
  // power / max HP step by step, oldest first: "Power 3 → 4 (War Drum) → 8 (a hidden source)"; only stats some map changes
  function statSteps(v, x) {
    const base = (x && x.base) || {};
    return ['power', 'maxHp']
      .map(k => {
        const steps = (x.maps || []).filter(r => r.map === k && r.after != null).reverse();
        if (!steps.length || base[k] == null) return null;
        return [MAP_FN[k] + ' ' + base[k]].concat(steps.map(r => r.after + ' (' + mapSource(v, r) + ')')).join(' → ');
      })
      .filter(Boolean);
  }
  // what the inspector shows of an object: its type line, and a box per spell (EngineText.boxes): its own when its spells changed or
  // it is an ability on the stack, else its card's
  const cardOf = (v, o) => ((v && v.cards) || {})[o && o.cardId] || { typeLine: '', boxes: [] },
    typeLine = (v, o) => cardOf(v, o).typeLine,
    boxes = (v, o) => (o && o.boxes) || cardOf(v, o).boxes;
  // what changed between two views of one seat, for the animations: new stack objects, life and HP lost or gained
  function diff(a, b) {
    if (!a || a.seat !== b.seat) return { stack: [], hits: [] };
    const hits = [];
    [0, 1].forEach(
      p => b.players[p].life !== a.players[p].life && hits.push({ player: p, n: b.players[p].life - a.players[p].life })
    );
    for (const id in b.objs) {
      const x = a.objs[id],
        y = b.objs[id];
      if (x && y.type === 'summon' && x.hp != null && y.hp != null && x.hp !== y.hp) hits.push({ id, n: y.hp - x.hp });
    }
    return { stack: b.stack.filter(id => !a.stack.includes(id)), hits };
  }
  // the cards milled between two views (owner 2026-12-16: a mill needs an animation): the cards new in a GY that came there from
  // a deck, as [{id, p}] in the order they arrived (the GY pile lists its oldest card first)
  function mills(a, b) {
    if (!a || !b || a.seat !== b.seat) return [];
    const out = [];
    for (const p of [0, 1]) {
      const was = new Set(a.piles.gy[p]);
      for (const id of b.piles.gy[p]) if (!was.has(id) && (b.objs[id] || {}).from === 'deck') out.push({ id, p });
    }
    return out;
  }
  return {
    STOPS,
    roleCmd,
    roleButtons,
    roleStop,
    attackCounters,
    swordIds,
    mills,
    face,
    badges,
    how,
    source,
    option,
    mineFirst,
    ask,
    toggle,
    blocked,
    fusion,
    AUTO_KINDS,
    autoKind,
    autoAnswer,
    optionAt,
    buttons,
    auto,
    endWarning,
    warningButtons,
    menu,
    status,
    mapLines,
    statSteps,
    typeLine,
    boxes,
    diff,
    cancelLabel,
    orderStart,
    orderMove,
    arrangeMove,
    orderAnswer,
    orderGreyed,
    targetedBy,
    secretsBy,
    secretWords,
  };
})();
