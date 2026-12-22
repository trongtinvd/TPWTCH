// events.js - engine: one game event as one seat may know it (owner 2026-12-17, the logging rework). The engine is the only
// part that knows hidden things, so it turns every object, zone and player an event names into a reference that seat may hold:
//   {player: 0 | 1}                                      a player
//   {zone: key, owner, column, row}                      a zone
//   {id, kind, owner, name} / {id, kind, owner, hidden}  an object (id = the id that seat knows: a stub for a hidden card;
//                                                        name = how that seat saw it; hidden = it may not know which card)
//   {text}                                               a declared name or type
// Places become {at, owner, zone, role}. Everything else is copied. The words come later, from these alone (js/game/log-words.js:
// the client words its own log; the debug trace words seat null = everything, real ids).
const EngineEvents = (function () {
  const clone = x => (x == null ? x : JSON.parse(JSON.stringify(x)));
  const OBJ_KEYS = ['what', 'source', 'self', 'card', 'about', 'on'];
  function refOf(st, W, seat, x, name) {
    if (x == null) return null;
    if (x === 0 || x === 1) return { player: x };
    if (typeof x === 'string' && st.zones && st.zones[x]) {
      const z = st.zones[x];
      return { zone: x, owner: z.owner, column: z.column, row: z.row };
    }
    if (typeof x === 'string' && (x.startsWith('name:') || x.startsWith('type:'))) return { text: x.slice(5) };
    const o = st.objs && st.objs[x];
    if (!o) return { raw: String(x) }; // never in a player line (the fuzz guard looks for it)
    const r = { id: seat == null ? x : EngineView.idFor(st, seat, x), kind: o.type, owner: o.owner };
    const n = name != null ? name : W.name(x);
    if (n === 'a hidden card') r.hidden = 1;
    else r.name = n;
    return r;
  }
  function placeOf(st, W, seat, pl, owner) {
    if (!pl) return null;
    const p = { at: pl.at };
    if (owner === 0 || owner === 1) p.owner = owner;
    if (pl.zone != null) p.zone = refOf(st, W, seat, pl.zone);
    if (pl.role) p.role = pl.role;
    if (pl.down) p.down = true;
    return p;
  }
  // what a trigger does, after its name: its written description, else the generated text
  function does(st, id) {
    const o = st.objs[id],
      sp = o && o.spell && Stats.spellAt(st, o.spell);
    if (!sp) return null;
    let t = sp.desc && sp.desc.text;
    if (!t)
      try {
        t = EngineText.spell(sp, Stats.spellCard(st, o.spell), { pool: Object.values(st.pool) }).body;
      } catch (e) {
        t = null;
      }
    return t ? String(t).replace(/\s+/g, ' ').trim() : null;
  }
  function spellName(st, ev) {
    if (ev.spell && typeof ev.spell === 'string') {
      const sp = Stats.spellAt(st, ev.spell);
      if (sp && sp.name) return sp.name;
    }
    const o = st.objs[ev.self],
      c = o && st.pool[o.cardId || (o.source && o.source.cardId)],
      sp = c && (c[ev.kind || 'trigger'] || [])[ev.index];
    return (sp && sp.name) || 'trigger ' + ((ev.index || 0) + 1);
  }
  // one event for one seat (null = everything, a debug trace)
  function forSeat(st, ev, seat) {
    // a secret (owner 2026-12-22): the other player reads only that it was made, never what or where
    if (ev.secret != null && (seat === 0 || seat === 1) && ev.secret !== seat)
      return ev.type === 'answer'
        ? { type: 'answer', seq: ev.seq, cmdN: ev.cmdN, parent: ev.parent, player: ev.player, secret: ev.secret }
        : { type: 'unknown', seq: ev.seq, cmdN: ev.cmdN, parent: ev.parent };
    const s = seat === 0 || seat === 1 ? seat : null,
      W = EngineNarrate.words(st, s),
      out = clone(ev),
      ref = (x, name) => refOf(st, W, s, x, name);
    // the object a move is about is named when this seat saw it at either end (a fusion material from a GY into a deck)
    if (ev.type === 'move') {
      const o = st.objs[ev.what],
        own = o ? o.owner : null;
      out.what = ref(ev.what, W.moved(ev));
      out.from = placeOf(st, W, s, ev.from, own);
      out.to = placeOf(st, W, s, ev.to, own);
      const ended = (ev.mapsEnded || []).filter(m => m.secret == null || s == null || m.secret === s);
      delete out.mapsEnded;
      if (ended.length) out.mapsEnded = ended.map(m => ({ map: m.map, source: ref(m.source) }));
      return out;
    }
    for (const k of OBJ_KEYS) if (k in ev && ev[k] != null && typeof ev[k] !== 'object') out[k] = ref(ev[k]);
    if (ev.insteadOf != null) out.insteadOf = ref(ev.insteadOf);
    switch (ev.type) {
      case 'apSpent':
        // a player's own spell (the Combat spell): self is the player, so the spell is the frame the point was spent in
        // (owner 2026-12-22: it read "(1)" or "(effect)")
        if (ev.why === 0 || ev.why === 1) {
          const f = ev.parent == null ? null : st.events.findLast(e => e.seq === ev.parent);
          out.why = f && f.what != null ? ref(f.what) : 'effect';
        } else if (st.objs[ev.why]) out.why = ref(ev.why);
        break;
      case 'trigger':
        out.does = does(st, ev.what);
        break;
      case 'triggerFailed':
        out.spellName = spellName(st, ev);
        break;
      case 'foundNothing':
        if (ev.gone) out.gone = ev.gone.map(x => ref(x));
        if (ev.selfAt) out.selfAt = placeOf(st, W, s, ev.selfAt, ev.selfOwner);
        // the written prompt is public; the generated one is worded per seat (owner 2026-12-17: one prompt for this seat)
        out.prompt = s == null || s === ev.player ? ev.prompt : ev.prompt1;
        delete out.prompt1;
        break;
      case 'cancel':
        if (Array.isArray(ev.stack)) out.stack = ev.stack.map(x => ref(x));
        break;
      case 'noRoom':
      case 'arrivalRefused':
        out.cardName = (st.pool[ev.cardId] || {}).name || null;
        break;
      case 'answer':
        // worded when it was answered, as each seat saw it then (owner 2026-12-15)
        if (ev.say) out.say = ev.say[s == null ? 2 : s];
        if (Array.isArray(ev.ids)) out.ids = ev.ids.map(x => ref(x));
        break;
    }
    return out;
  }
  return { forSeat, refOf };
})();
