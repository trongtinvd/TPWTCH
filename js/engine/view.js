// view.js - engine: what one seat may see, as plain JSON (the UI draws this, never the state). Hidden cards
// (the other hand and extra deck, every deck) are stubs {id: 'h..', hidden: true, owner, place}: a stub id is a hash of the seed,
// the seat and the real id (stable while the card stays hidden, says nothing about which card it is). Decks are counts only.
// A pending choice is shown in full only to its chooser. opts.all: everything visible (Vs self, dev tools).
// actions(st, p): the commands p could send now (Turn.why), for highlights; a pending choice is answered by the UI itself.
const EngineView = (function () {
  const clone = x => (x == null ? x : JSON.parse(JSON.stringify(x)));
  function fnv(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
    return (h >>> 0).toString(16).padStart(8, '0');
  }
  // a hidden card's place: no deck end, nothing else
  // the stub id: the same while the card stays hidden; a new one each time it goes into a deck (o.deckIn, owner 2026-12-13)
  const stubOf = (st, seat, o) => ({
    id: 'h' + fnv(st.cfg.seed + ':' + seat + ':' + o.id + (o.deckIn ? '#' + o.deckIn : '')),
    type: 'card',
    hidden: true,
    owner: o.owner,
    place: o.place.down ? { at: o.place.at, down: true } : { at: o.place.at },
  });
  // can seat see this object? Board, stack, GY, exile: yes. Hand, extra: the owner. Deck: nobody (counts only), except its owner
  // a card with a spell that works in the deck. A card revealed to the seat: yes, while it stays there
  function visible(o, seat, all) {
    if (all) return true;
    const at = o.place.at;
    if (
      (at === 'deck' || at === 'hand' || at === 'extra' || o.place.down) &&
      o.statuses.some(s => s.kind === 'revealed' && s.to.includes(seat))
    )
      return true;
    if (at === 'deck') return !!o.fromDeck && o.owner === seat;
    if (at === 'hand' || at === 'extra' || o.place.down) return o.owner === seat; // down: exiled face down
    return true;
  }
  // a summon or zone on the board seat cannot see (visibleTo, King Eye's clouds, owner 2026-12-06)
  function clouded(st, seat, all, x) {
    if (all || !st.zones || Targets.noClouds(Engine.ctx({ state: st }))) return false;
    try {
      return !Targets.sees(st, x, seat);
    } catch (e) {
      return false;
    }
  }
  const cloudStub = (st, seat, o) => ({
    id: 'h' + fnv(st.cfg.seed + ':' + seat + ':' + o.id),
    type: 'summon',
    hidden: true,
    cloud: true,
    owner: o.owner,
    place: { at: 'board' },
  });
  // a list of ids with its deck cards sorted by name (ties by their stub-like hash, never by their place), everything else where it is
  function byName(st, ids) {
    const inDeck = x =>
        typeof x === 'string' && !!st.objs[x] && st.objs[x].type === 'card' && st.objs[x].place.at === 'deck',
      key = x => [Board.label(st.objs[x]), fnv(st.cfg.seed + ':name:' + x)],
      sorted = ids
        .filter(inDeck)
        .map(x => [key(x), x])
        .sort(([a], [b]) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0))
        .map(([, x]) => x);
    let i = 0;
    return ids.map(x => (inDeck(x) ? sorted[i++] : x));
  }
  // card text, once per pool card (the pool is frozen): {text, typeLine, boxes (EngineText.boxes)}
  const texts = new WeakMap();
  function infoOf(st, cardId) {
    const c = st.pool[cardId];
    if (!c || typeof EngineText === 'undefined') return null;
    if (!texts.has(c)) {
      const opts = { pool: Object.values(st.pool) };
      let x;
      try {
        const t = EngineText.card(c, opts);
        x = { text: t.text, typeLine: t.typeLine, boxes: EngineText.boxes(c, opts) };
      } catch (e) {
        x = { text: '(no text: ' + ((e && e.message) || e) + ')', typeLine: '', boxes: [] };
      }
      texts.set(c, x);
    }
    return texts.get(c);
  }
  const textOf = (st, cardId) => (infoOf(st, cardId) || { text: null }).text;
  const spellText = (st, ref) =>
    EngineText.spell(Stats.spellAt(st, ref), Stats.spellCard(st, ref), { pool: Object.values(st.pool) }).text;
  // the box of one spell, once per spell
  const spellBoxes = new WeakMap();
  function boxesOf(st, ref) {
    const s = Stats.spellAt(st, ref);
    if (!s) return [];
    if (!spellBoxes.has(s))
      try {
        spellBoxes.set(s, EngineText.spellBoxes(s, Stats.spellCard(st, ref), { pool: Object.values(st.pool) }));
      } catch (e) {
        spellBoxes.set(s, []);
      }
    return spellBoxes.get(s);
  }
  // a summon whose spells changed (infected): the spells it has now
  const spellsNow = (st, o) =>
    ['activate', 'trigger', 'passive'].flatMap(k => Stats.spellsOf(st, o, k).map(e => e.ref));
  function changedText(st, o) {
    const refs = spellsNow(st, o);
    try {
      return [Board.label(o), 'Its spells were changed. It has now:']
        .concat(refs.length ? refs.map(r => spellText(st, r)) : ['no spells'])
        .join('\n');
    } catch (e) {
      return '(no text: ' + ((e && e.message) || e) + ')';
    }
  }
  const run = (st, node) => {
    try {
      return Engine.run(node, { state: st });
    } catch (e) {
      return null;
    }
  };
  // the name shown: the numbered label (Board.label), or the new name while a map changes it (rename)
  function nameOf(st, o) {
    const n = run(st, ['name', ['$v', [o.id]]]);
    return n == null || n === o.printed.name ? Board.label(o) : n;
  }
  // data with object ids in it (a status's source and parameters, what a choice is about) as this seat may see it: the id of an
  // object it cannot see is the stub id
  function scrub(st, seat, all, x) {
    if (typeof x === 'string') return st.objs[x] ? ref(st, seat, all, x) : x;
    if (Array.isArray(x)) return x.map(y => scrub(st, seat, all, y));
    if (x && typeof x === 'object')
      return Object.fromEntries(Object.entries(x).map(([k, y]) => [k, scrub(st, seat, all, y)]));
    return x;
  }
  const statusesOf = (st, seat, all, o) =>
    scrub(st, seat, all, clone((o.statuses || []).filter(s => all || Board.knows(st, s, seat))));
  // the secrets still unused (owner 2026-12-22), as this seat may know them: {id, by, name, cands, on}. on = where it is, only for the
  // player who made it. cands: what the other player cannot rule out: a zone something entered since, or a card played or put on
  // the board since, without the secret being used, is ruled out
  function secretsOf(st, seat, all) {
    return (st.secrets || [])
      .filter(r => r.open)
      .map(r => {
        const mine = all || seat === r.by,
          out = new Set();
        if (!mine)
          for (let i = st.events.length - 1; i >= 0 && st.events[i].seq > r.seq; i--) {
            const e = st.events[i];
            if (e.type !== 'move') continue;
            if (e.to.at === 'board' && e.to.zone !== e.from.zone && !clouded(st, seat, false, e.to.zone))
              out.add(e.to.zone);
            if (e.to.at === 'board' || (e.to.at === 'stack' && e.as === 'cast')) out.add(e.what);
          }
        const id = x => (typeof x === 'string' && st.objs[x] ? ref(st, seat, all, x) : x);
        return {
          id: r.id,
          by: r.by,
          name: r.name,
          on: mine ? id(r.on) : null,
          cands: mine ? [] : r.cands.filter(x => !out.has(x)).map(id),
        };
      });
  }
  // the declared targets of a stack object, with hidden ids as stubs
  const targetsOf = (st, seat, all, o) =>
    o.stackObj && o.stackObj.decl ? o.stackObj.decl.map(ids => ids.map(x => ref(st, seat, all, x))) : [];
  // an id as this seat may name it: a hidden object's stub id, anything else as it is
  function ref(st, seat, all, x) {
    const o = typeof x === 'string' ? st.objs[x] : null;
    const hid = o && o.type === 'summon' && o.place.at === 'board' && clouded(st, seat, all, o.id);
    if (hid) return cloudStub(st, seat, o).id;
    return o && o.type === 'card' && !visible(o, seat, all) ? stubOf(st, seat, o).id : x;
  }
  // how a card in a GY got there, if it died lately (owner 2026-12-14: the client animates combat deaths, spell damage deaths and
  // deaths without damage differently): its latest move was board -> GY; a death by the rule = the latest damage since it entered
  // (combat or spell); moved there by a spell, a cost or with its main = plain. Only the recent history is read (LOOK events)
  const LOOK = 400;
  // where a card last moved from (the place kind), when that move is recent; null = not known
  function cameFrom(st, id) {
    const ev = st.events;
    for (let i = ev.length - 1, stop = Math.max(0, ev.length - LOOK); i >= stop; i--) {
      const e = ev[i];
      if (e.type === 'move' && e.what === id) return (e.from && e.from.at) || null;
    }
    return null;
  }
  function diedHow(st, id) {
    const ev = st.events,
      stop = Math.max(0, ev.length - LOOK);
    for (let i = ev.length - 1; i >= stop; i--) {
      const e = ev[i];
      if (e.type !== 'move' || e.what !== id) continue;
      if (!e.from || e.from.at !== 'board' || e.to.at !== 'gy') return null;
      if (e.as !== 'dies') return 'plain';
      for (let j = i - 1; j >= stop; j--) {
        const d = ev[j];
        if (d.type === 'move' && d.what === id && d.to.at === 'board') break;
        if (d.type === 'damage' && d.what === id) return (d.flags || []).includes('combat') ? 'combat' : 'spell';
      }
      return 'plain';
    }
    return null;
  }
  // ---- the maps that change something (owner 2026-12-16, the inspector's Maps section): Stats.maps, newest first. A map whose
  // source this seat cannot see (a passive working from the foe's hand, a summon under a cloud) says only which function it maps
  const exprText = new WeakMap(); // tree -> its words
  function treeText(st, tree) {
    if (!Array.isArray(tree) || typeof EngineText === 'undefined') return null;
    if (!exprText.has(tree)) {
      let t = null;
      try {
        t = EngineText.expr(tree, { pool: Object.values(st.pool) }) || null;
      } catch (e) {
        t = null;
      }
      exprText.set(tree, t);
    }
    return exprText.get(tree);
  }
  function sourceHidden(st, seat, all, x) {
    const o = typeof x === 'string' ? st.objs[x] : null;
    if (!o) return false; // nothing, a player, a zone
    if (o.type === 'summon' && o.place.at === 'board') return clouded(st, seat, all, o.id);
    return o.type === 'card' && !visible(o, seat, all);
  }
  function sourceName(st, x) {
    if (x === 0 || x === 1) return null; // a player: the client names it
    const o = st.objs[x];
    if (!o) return null;
    try {
      return o.printed ? nameOf(st, o) : Board.label(o);
    } catch (e) {
      return null;
    }
  }
  function mapsOf(st, seat, all, x) {
    const list = Stats.maps(st, x).filter(r => all || !r.status || Board.knows(st, r.status, seat));
    return list.map(r =>
      sourceHidden(st, seat, all, r.source)
        ? { seq: r.seq, kind: r.kind, map: r.map, hidden: true, after: r.after }
        : {
            seq: r.seq,
            kind: r.kind,
            map: r.map,
            source: r.source == null ? null : ref(st, seat, all, r.source),
            sourceName: sourceName(st, r.source),
            spell: r.spell,
            desc: r.desc || null, // the source spell's written description (owner 2026-12-19)
            until: r.until,
            text: treeText(st, r.tree),
            after: r.after,
          }
    );
  }
  // the stats before any map (printed + counters), for the steps power / HP took; null when it has neither
  function baseOf(st, x) {
    const b = {};
    if (Stats.hasStat(st, x, 'power')) b.power = Stats.baseValue(st, x, 'power');
    if (Stats.hasStat(st, x, 'hp')) b.maxHp = Stats.baseValue(st, x, 'maxHp');
    return Object.keys(b).length ? b : null;
  }
  function objView(st, seat, all, o) {
    const v = objView_(st, seat, all, o);
    if (!v.hidden) Object.assign(v, { maps: mapsOf(st, seat, all, o.id), base: baseOf(st, o.id) });
    return v;
  }
  function objView_(st, seat, all, o) {
    const place = clone(o.place),
      ctl = Board.ctl(st, o.id);
    if (o.type === 'card') {
      if (!visible(o, seat, all)) return stubOf(st, seat, o);
      const c = st.pool[o.cardId] || {},
        v = {
          id: o.id,
          type: 'card',
          owner: o.owner,
          controller: ctl,
          cardId: o.cardId,
          name: nameOf(st, o),
          frame: o.printed.frame,
        };
      Object.assign(v, {
        types: o.printed.types.slice(),
        art: o.printed.art,
        place,
        statuses: statusesOf(st, seat, all, o),
        text: textOf(st, o.cardId),
      });
      v.spellHp = c.spellHp || 0;
      v.speed = (c.defaultSpell || {}).speed || null;
      v.abilities = abilitiesOf(st, o);
      if (o.printed.frame !== 'spell')
        v.printed = { power: o.printed.frame === 'summonEnchantment' ? null : c.summonPower, hp: c.summonHp };
      if (o.place.at === 'stack')
        Object.assign(v, { stackHp: run(st, ['stackHp', ['$v', o.id]]), targets: targetsOf(st, seat, all, o) });
      if (o.place.at === 'gy') {
        const d = diedHow(st, o.id);
        if (d) v.died = d;
        const f = cameFrom(st, o.id);
        if (f) v.from = f; // the client's mill animation (owner 2026-12-16): a card that came from the deck flies from it
      }
      return v;
    }
    if (o.type === 'summon' && o.place.at === 'board' && clouded(st, seat, all, o.id)) return cloudStub(st, seat, o);
    if (o.type === 'summon') {
      const main = o.place.at === 'board' && o.place.role === 'main',
        v = {
          id: o.id,
          type: 'summon',
          owner: o.owner,
          controller: ctl,
          cardId: o.source.cardId,
          name: nameOf(st, o),
          kind: o.printed.kind,
          frame: o.printed.frame || null, // an extra deck unit on the board keeps its white colour (owner 2026-12-16)
        };
      Object.assign(v, {
        types: o.printed.types.slice(),
        art: o.printed.art,
        lesser: o.lesser,
        place,
        statuses: statusesOf(st, seat, all, o),
      });
      v.printed = { power: o.printed.power, hp: o.printed.hp };
      v.suppressed = !main; // no stats (Q58)
      v.abilities = abilitiesOf(st, o);
      v.power = main && o.printed.kind === 'unit' ? run(st, ['power', ['$v', o.id]]) : null;
      v.hp = main ? run(st, ['hp', ['$v', o.id]]) : null;
      const changed = Stats.spellsChanged(st, o);
      v.text = changed ? changedText(st, o) : textOf(st, o.source.cardId);
      if (changed) v.boxes = spellsNow(st, o).flatMap(r => boxesOf(st, r)); // else its card's (view.cards)
      return v;
    }
    // stack objects: ability / trigger / attack (their source is on the board, in a public pile, or a card its owner sees)
    const src = st.objs[o.source],
      byPlayer = o.source === 0 || o.source === 1, // a player's own spell (owner 2026-12-12): public
      // a zone's granted spell (Impermanence's Watch): zones are public, so is its spell (owner 2026-12-17: it read "Hidden card")
      byZone = !src && typeof o.source === 'string' && !!(st.zones && st.zones[o.source]),
      sv = src ? ref(st, seat, all, src.id) : byPlayer || byZone ? o.source : null,
      hid = src && src.type === 'summon' && src.place.at === 'board' && clouded(st, seat, all, src.id),
      shown = byPlayer || byZone || (src && !hid), // the stack is public: an ability used from hand or deck says which card it is
      v = { id: o.id, type: o.type, owner: o.owner, controller: o.controller, source: sv, index: o.index, place };
    if (o.copy) v.copy = o.copy;
    const zoneWords = () => {
      const s = EngineNarrate.words(st, seat === 0 || seat === 1 ? seat : null).name(o.source);
      return s[0].toUpperCase() + s.slice(1);
    };
    v.name =
      byPlayer || byZone
        ? (byZone ? zoneWords() : seat == null ? 'P' + (o.source + 1) : o.source === seat ? 'You' : 'Your foe') +
          ': ' +
          ((Stats.spellAt(st, o.spell) || {}).name || o.type)
        : shown
          ? nameOf(st, src)
          : hid
            ? cloudSource(st, seat, src)
            : 'Hidden card';
    if (o.type === 'attack') return Object.assign(v, { zone: o.stackObj ? o.stackObj.zone : null });
    let text = null;
    if (shown) {
      try {
        text = spellText(st, o.spell);
      } catch (e) {
        text = null;
      }
    }
    return Object.assign(v, {
      text,
      role: o.role || null, // a Value / Combat / Passing spell (the client's stops on them, owner 2026-12-18 T6)
      boxes: shown ? boxesOf(st, o.spell) : [],
      stackHp: Stack.noHp(o) ? null : run(st, ['stackHp', ['$v', o.id]]), // a Value / Combat / Passing spell has no HP
      targets: targetsOf(st, seat, all, o),
      by: trigBy(st, seat, all, o),
    });
  }
  // a trigger on the stack: what set it off (its event's object), [] for anything else
  function trigBy(st, seat, all, o) {
    const ev = o.type === 'trigger' && o.stackObj && o.stackObj.event;
    if (!ev || typeof ev.what !== 'string' || !st.objs[ev.what]) return [];
    return scrub(st, seat, all, byView(st, seat, { ids: [ev.what], ev }));
  }
  // an ability from under a cloud seems to come from what made the cloud: the visible main summons of that player whose passive
  // maps visibleTo (King Eye), else "a cloud"
  function cloudSource(st, seat, src) {
    const ctl = Board.ctl(st, src.id);
    for (const z of Object.values(st.zones)) {
      const m = z.main && st.objs[z.main];
      if (!m || Board.ctl(st, m.id) !== ctl || clouded(st, seat, false, m.id)) continue;
      const maps = sp => JSON.stringify(sp.effect || []).includes('"visibleTo"');
      if (Stats.spellsOf(st, m, 'passive').some(e => maps(e.sp))) return Board.label(m);
    }
    return 'Cloud';
  }
  // its activate spells, in the order the activate command counts them
  const abilitiesOf = (st, o) => Stack.activates(st, o).map(({ sp }) => ({ name: sp.name || '', speed: sp.speed }));
  const playerSpells = (st, p) =>
    Stats.spellsOf(st, st.players[p], 'activate').map(({ sp }) => ({
      name: sp.name || '',
      speed: sp.speed,
      role: sp.role || null,
    }));
  // can summons stand on the zone (Infinity Wall: no)
  const usable = (st, key) => Engine.truthy(Engine.call({ state: st }, 'canUseZone', [key]));
  // what a question is about, with the text of the triggers it names
  // what set a trigger off (owner 2026-12-15), named as this seat saw the move (a fusion material from a GY into a deck keeps its
  // name; a card drawn from a deck stays hidden): [{id, name}], ids made safe by scrub
  function byView(st, seat, by) {
    if (!by || !by.ids) return null;
    const w = EngineNarrate.words(st, seat === 0 || seat === 1 ? seat : null);
    return by.ids.map(id => ({ id, name: by.ev && by.ev.type === 'move' ? w.moved(by.ev) : w.name(id) }));
  }
  function aboutOf(st, c, seat) {
    const a = clone(c.about || null),
      put = t => {
        if (t.by) t.by = byView(st, seat, t.by);
        try {
          t.text = spellText(st, t.spell);
        } catch (e) {
          t.text = '';
        }
        t.boxes = boxesOf(st, t.spell);
      };
    if (a && a.trigger) put(a.trigger);
    if (a && a.triggers) a.triggers.forEach(put);
    return a;
  }
  const PILES = ['hand', 'extra', 'gy', 'exile'];
  // a zone's HP bar ({now, max}), null when it has none (zone HP: base 0, an effect maps it)
  function zoneHp(st, key) {
    const max = Engine.num(run(st, ['maxHp', ['$v', [key]]]));
    return max > 0 ? { now: Engine.num(run(st, ['hp', ['$v', [key]]])), max } : null;
  }
  function see(st, seat, opts) {
    // a question in the middle of a resolution (L4, owner 2026-12-17): the board as it is at the question, marked resolving
    const pv = st.choice && typeof Stack !== 'undefined' && Stack.preview ? Stack.preview(st) : null;
    if (pv) return Object.assign(see_(pv, seat, opts), { resolving: true });
    return see_(st, seat, opts);
  }
  function see_(st, seat, opts) {
    const all = !!(opts && opts.all),
      objs = {},
      add = id => {
        const o = st.objs[id];
        if (!o) return id;
        const v = objView(st, seat, all, o);
        objs[v.id] = v;
        return v.id;
      };
    const piles = {};
    for (const k of PILES) piles[k] = [0, 1].map(p => st[k][p].map(add));
    // deck cards this seat knows: pos = the place from the top (1 = the next draw), null when it only knows the card is in there
    // The ones with a known place come first, in deck order; the others by name (their order here told the deck's, owner 2026-12-22)
    const known = [0, 1].map(p => {
      const seen = st.deck[p]
        .map((id, i) => ({ id, o: st.objs[id], pos: i + 1 }))
        .filter(x => visible(x.o, seat, false))
        .map(x => ({
          id: x.id,
          pos: x.o.statuses.some(s => s.kind === 'revealed' && s.to.includes(seat)) ? x.pos : null,
        }));
      const loose = byName(
        st,
        seen.filter(x => x.pos == null).map(x => x.id)
      ).map(id => ({ id, pos: null }));
      return seen
        .filter(x => x.pos != null)
        .concat(loose)
        .map(x => ({ id: add(x.id), pos: x.pos }));
    });
    if (all) piles.deck = [0, 1].map(p => st.deck[p].map(add));
    const zones = {};
    for (const z of Object.values(st.zones))
      if (clouded(st, seat, all, z.key))
        zones[z.key] = {
          key: z.key,
          owner: z.owner,
          row: z.row,
          column: z.column,
          cloud: true,
          main: null,
          supports: [],
          statuses: [],
          spells: 0,
        };
      else
        zones[z.key] = {
          key: z.key,
          owner: z.owner,
          row: z.row,
          column: z.column,
          main: z.main ? add(z.main) : null,
          supports: z.supports.map(add),
          statuses: statusesOf(st, seat, all, z),
          maps: mapsOf(st, seat, all, z.key),
          hp: zoneHp(st, z.key),
          spells: z.spells.length,
          usable: usable(st, z.key),
          covered: clouded(st, 1 - seat, false, z.key), // hidden from the other seat only
        };
    const stack = st.stack.map(add),
      t = st.turn || {};
    const view = {
      seat,
      secrets: secretsOf(st, seat, all),
      ver: st.ver,
      turn: {
        n: t.n,
        player: t.player,
        step: t.step,
        priority: t.priority,
        window: clone(t.window || null),
      },
      order: st.turn ? Turn.order(st, 8) : [], // the turns to come, the current one first
      avatarTurn: true, // (every game plays the avatar turn since 2026-12-19; kept for older clients)
      result: clone(st.result),
      players: [0, 1].map(p => ({
        life: Damage.life(st, p),
        startLife: Damage.startLife(st, p), // the life bar's full length (an avatar's own life, owner 2026-12-19)
        ap: st.ap ? Turn.ap(st, p) : 0,
        counts: {
          hand: st.hand[p].length,
          deck: st.deck[p].length,
          extra: st.extra[p].length,
          gy: st.gy[p].length,
          exile: st.exile[p].length,
        },
        stops: all || p === seat ? clone(st.stops ? st.stops[p] : null) : null,
        statuses: statusesOf(st, seat, all, st.players[p]),
        maps: mapsOf(st, seat, all, p),
        // the avatar (public): its character card id and name; the player's activate spells now ({name, speed, role}: the client's
        // Combat / Passing buttons, owner 2026-12-18 A4) and every spell it has now as spell boxes (the avatar inspector)
        avatar: st.cfg.avatars
          ? { cardId: st.cfg.avatars[p], name: (st.pool[st.cfg.avatars[p]] || {}).name || '' }
          : null,
        abilities: st.players[p] ? playerSpells(st, p) : [],
        boxes: st.cfg.avatars ? spellsNow(st, st.players[p]).flatMap(r => boxesOf(st, r)) : [],
      })),
      piles,
      known,
      zones,
      stack,
      objs,
      // the latest main arrivals canArrive refused (owner 2026-12-17: the board flashes the card that stopped it): seq, the card's
      // name, source = the refusing map's owner (an object id as this seat may see it, hidden if it cannot; a player 0 / 1; null =
      // a rule), spell = the spell that holds the map
      refused: (st.refusals || []).map(e => ({
        seq: e.seq,
        player: e.player,
        name: (st.pool[e.cardId] || {}).name || '',
        source: typeof e.source === 'string' && st.objs[e.source] ? add(e.source) : e.source == null ? null : e.source,
        spell: e.spell || null,
      })),
      choice: null,
    };
    const c = st.choice;
    // the chooser sees the cards they choose from (their own deck, the foe's hand), under the ids this seat may use
    const peek = x => {
      const r = ref(st, seat, all, x),
        o = typeof x === 'string' ? st.objs[x] : null;
      // a card exiled face down stays unknown to the other player, also when they pick it (owner 2026-12-22)
      if (o && o.type === 'card' && (!objs[r] || objs[r].hidden) && !(o.place.down && o.owner !== seat))
        objs[r] = Object.assign(objView(st, seat, true, o), { id: r });
      return r;
    };
    // the card of a trigger the question is about: the chooser sees it, even if it went somewhere hidden with the event that set it
    // off (Perlereino shuffled into its deck sets off its own trigger, owner 2026-12-15); it goes on the public stack anyway
    if (c && (all || c.player === seat) && c.about) {
      if (c.about.trigger) peek(c.about.trigger.self);
      (c.about.triggers || []).forEach(t => peek(t.self));
    }
    if (c && (all || c.player === seat))
      view.choice = {
        player: c.player,
        min: c.min,
        n: c.n,
        cancel: Stack.canCancel(st),
        cancelName: Stack.cancelName(st), // what Cancel takes back (owner 2026-12-19)
        back: Stack.canBack(st), // the last answer of this step can be taken back (owner 2026-12-15)
        // a deck's order is known to nobody: the deck cards among the options are listed by name, whatever kind of question it is
        // (owner 2026-12-22: a search listed the deck in its order, top first). An arrange question shows cards looked at in order
        options: ((c.about || {}).kind === 'arrange' ? c.options : byName(st, c.options)).map(peek),
        about: scrub(st, seat, all, aboutOf(st, c, seat)),
        shown: (c.shown || []).map(peek),
      };
    else if (c) view.choice = { player: c.player, waiting: true };
    // the texts of the cards seen, once per card: cardId -> {typeLine, boxes}
    view.cards = {};
    for (const o of Object.values(objs)) {
      const x = o.cardId && !view.cards[o.cardId] && infoOf(st, o.cardId);
      if (x) view.cards[o.cardId] = { typeLine: x.typeLine, boxes: x.boxes };
    }
    // the seat's own tracking (never the other seat's: what they could pay is theirs to know)
    if (seat === 0 || seat === 1)
      for (const o of Object.values(objs)) {
        const t = st.objs[o.id] && trackFor(st, seat, o.id);
        if (!t) continue;
        if (t.marks) o.track = t.marks;
        if ('ready' in t) o.ready = t.ready;
        if (t.noRoom) o.noRoom = t.noRoom;
      }
    return view;
  }
  // ---- tracking (owner 2026-12-11): the engine judges, the client only shows. For the seat's own objects (cards in its hand,
  // extra deck, GY and exile; summons it controls), one mark per box, in the order the inspector draws them (EngineText.spellList; a
  // summon whose spells changed: spellsNow): null, or {if: Known.judge (true / false / '?' + numbers), cost: can every cost be paid
  // now}. Judged where the spell would be used: a cast from hand with the card already on the stack (the rule), all on a copy of the
  // state (costs are actions), so seeing never changes the game. Only what the seat could use there is marked (a hand card's GY
  // ability: null). An extra deck card's condition also gives obj.ready (lit in its pile, as in the old UI: materials not counted).
  const TRACKED = ['hand', 'extra', 'gy', 'exile'];
  const auto = (w, options, n) => options.slice(0, n); // a question while paying: the first options (can it be paid at all)
  function trial(st, seat, o, cast) {
    const t = Stack.copy(st),
      ctx = { state: t, controller: seat, self: o.id, choose: auto };
    if (Board.isCard(o)) ctx.card = { cardId: o.cardId, owner: o.owner };
    if (cast && (!Board.move(ctx, o.id, 'stack', 'rule', 'cast') || t.objs[o.id].place.at !== 'stack')) return null;
    return ctx;
  }
  function pays(sp, ctx) {
    try {
      return sp.cost.every(c => Engine.truthy(Engine.run(c, ctx)));
    } catch (e) {
      return null;
    }
  }
  function spellMark(st, seat, o, sp) {
    if (sp.cond == null && !(sp.cost || []).length) return null;
    const summon = Board.isSummon(o),
      cast = sp.kind === 'default';
    if (cast && !(Board.isCard(o) && o.place.at === 'hand')) return null;
    if (!cast) {
      const w = Triggers.where(o.place),
        where = sp.in && sp.in.length ? sp.in : [summon ? 'board' : 'hand'];
      if (!w || !where.includes(w)) return null;
    }
    const ctx = trial(st, seat, o, cast);
    if (!ctx) return null;
    const m = {};
    if (sp.cond != null) m.if = Known.judge(sp.cond, ctx, seat);
    if ((sp.cost || []).length) m.cost = pays(sp, ctx);
    return m;
  }
  function ruleMarks(st, seat, o, rule) {
    const out = [];
    if (rule.condition != null) {
      const ok = o.place.at === 'extra',
        ctx = { state: st, controller: seat, self: o.id, params: {}, card: { cardId: o.cardId, owner: o.owner } };
      out.push(ok ? { if: Known.judge(rule.condition, ctx, seat) } : null);
    }
    if ((rule.materials || []).length) out.push(null);
    return out;
  }
  // a unit / enchantment card that would find no free zone if it resolved now: 'front' / 'back' (the row), else null. The cast stays
  // legal (going on the stack may be worth it); the client warns first (owner 2026-12-22). Only a plain summon into the player's row,
  // and not when its cost takes summons away (materials, a sacrifice free a zone)
  function noRoomFor(st, seat, o, c) {
    const sp = c.defaultSpell;
    if (!sp || !['hand', 'extra'].includes(o.place.at)) return null;
    const node = (sp.effect || []).find(x => Array.isArray(x) && /^summon(Unit|Enchantment)$/.test(x[0])),
      pays = JSON.stringify([sp.cost || [], sp.params || []]);
    if (!node || node[1] != null || (node[2] || 'main') !== 'main' || /"(pickMaterials|summons)"/.test(pays))
      return null;
    const ctx = Engine.ctx({ state: st, controller: seat }),
      row = Board.rule(ctx, 'rowFor', node[0] === 'summonEnchantment' ? 'enchantment' : 'unit');
    return Object.values(st.zones).some(
      z => z.owner === seat && z.row === row && !z.main && Board.rule(ctx, 'canUseZone', z.key)
    )
      ? null
      : row;
  }
  function trackOf(st, seat, o) {
    if (
      Board.isCard(o) ? o.owner !== seat || !TRACKED.includes(o.place.at) : !Board.isSummon(o) || o.place.at !== 'board'
    )
      return null;
    if (Board.isSummon(o) && Board.ctl(st, o.id) !== seat) return null;
    const c = st.pool[Board.isCard(o) ? o.cardId : o.source.cardId];
    if (!c) return null;
    const list =
      Board.isSummon(o) && Stats.spellsChanged(st, o)
        ? spellsNow(st, o).map(r => Stats.spellAt(st, r))
        : EngineText.spellList(c);
    const marks = list.flatMap(sp =>
      !sp ? [null] : sp.kind === 'rule' ? ruleMarks(st, seat, o, sp) : [spellMark(st, seat, o, sp)]
    );
    const out = { marks: marks.some(Boolean) ? marks : null };
    if (Board.isCard(o)) out.noRoom = noRoomFor(st, seat, o, c);
    if (Board.isCard(o) && o.place.at === 'extra') {
      const r = c.summonRule,
        cond = r && r.condition != null ? marks[0] && marks[0].if : { ok: true };
      out.ready = cond ? cond.ok : null;
    }
    return out;
  }
  const tracked = new WeakMap(); // state -> {ver, seats: [id -> trackOf]}
  function trackFor(st, seat, id) {
    let c = tracked.get(st);
    if (!c || c.ver !== st.ver) tracked.set(st, (c = { ver: st.ver, seats: [{}, {}] }));
    const s = c.seats[seat];
    if (!(id in s)) s[id] = st.objs[id] ? trackOf(st, seat, st.objs[id]) : null;
    return s[id];
  }
  // ---- the commands p could send now (legal by Turn.why). A pending choice: none here (answers come from the UI)
  function actions(st, p) {
    const out = [],
      ok = cmd => !Turn.why(st, p, cmd) && out.push(cmd);
    if (Turn.over(st) || st.choice) return out;
    for (const t of ['pass', 'draw']) ok({ t }); // (draw: only the debug Draw action)
    for (const id of st.hand[p]) ok({ t: 'cast', card: id });
    // casts from another place the default spell's "in" lists (owner 2026-12-17: an extra deck unit from the extra deck)
    for (const o of Object.values(st.objs)) {
      const c = o.type === 'card' && o.owner === p && o.place.at !== 'hand' && st.pool[o.cardId],
        w = c && c.defaultSpell && c.defaultSpell.in;
      if (w && w.includes(o.place.at)) ok({ t: 'cast', card: o.id });
    }
    for (const o of Object.values(st.objs)) {
      if ((o.type !== 'card' && o.type !== 'summon') || o.place.at === 'none' || (o.place.at === 'deck' && !o.fromDeck))
        continue;
      if (o.type === 'card' && o.owner !== p) continue;
      const list = Stack.activates(st, o);
      for (let i = 0; i < list.length; i++) ok({ t: 'activate', obj: o.id, i });
      if (o.type === 'summon' && o.place.at === 'board') ok({ t: 'attack', obj: o.id });
    }
    // the player's own activate spells (the avatar update: the Combat / Passing spells)
    if (st.players[p])
      Stats.spellsOf(st, st.players[p], 'activate').forEach((_, i) => ok({ t: 'activate', obj: 'player', i }));
    return out;
  }
  // the real id behind an id seat may name (a stub of a hidden card, else the id itself): answers sent from a seat view
  function real(st, seat, x) {
    if (typeof x !== 'string' || x[0] !== 'h' || st.objs[x]) return x;
    for (const o of Object.values(st.objs)) {
      if (o.type === 'card' && !visible(o, seat, false) && stubOf(st, seat, o).id === x) return o.id;
      if (o.type === 'summon' && cloudStub(st, seat, o).id === x) return o.id;
    }
    return x;
  }
  // an id as seat may name it (the other way round from real): a hidden card's stub id, else the id itself. The manager writes
  // each seat's log with it, so a command never names a card that seat cannot see
  const idFor = (st, seat, x) => ref(st, seat, false, x);
  return { see, actions, visible, real, idFor };
})();
