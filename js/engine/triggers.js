// triggers.js - engine, stage 7 (Triggers): event nodes (a trigger spell's "when"), matching trigger spells to events, and
// the pending queue (Docs/RULES.md "Triggers"). Look-back (owner 2026-12-05): a move is matched twice, against the board just
// before it and just after it, so a summon leaving with the event still triggers (onDies(self)) and one entering sees itself
// (onEnter(self)). A spell is pending at most once per event. Putting pending triggers on the stack is stage 10.
const Triggers = (function () {
  const R = Dict.register;
  const set = (ctx, x) => {
    const v = ctx.ev(x);
    return Array.isArray(v) ? v : v == null || v === '' ? [] : [v];
  };
  // ---- where an object is, as a spell's "in" word: board (main), support, a pile, stack; null = nowhere (vanished)
  function where(place) {
    if (!place || place.at === 'none' || place.down) return null; // exiled face down: its spells work nowhere
    if (place.at === 'board') return place.role === 'main' ? 'board' : 'support';
    return place.at;
  }
  // a move place against an onMove word: any, board, main, support, a pile, stack, vanish
  function placeIs(place, word) {
    if (word === 'any' || word == null) return true;
    if (word === 'vanish') return place.at === 'none';
    if (word === 'board') return place.at === 'board';
    if (word === 'main' || word === 'support') return place.at === 'board' && place.role === word;
    return place.at === word;
  }
  // the trigger spells of an object and the default "in" of each (summon: board, card: hand)
  function spellsOf(st, o) {
    if (!Board.isSummon(o) && !Board.isCard(o)) return [];
    const dflt = Board.isSummon(o) ? 'board' : 'hand'; // one object: its "in" says where a spell works (owner 2026-12-13)
    return Stats.spellsOf(st, o, 'trigger').map(({ ref, sp }) => ({ ref, sp, ok: true, dflt }));
  }
  const works = (sp, dflt, w) => !!w && (sp.in && sp.in.length ? sp.in : [dflt]).includes(w);
  const matched = new WeakMap(); // event -> Set of "object#index" already pending
  // a card whose default spell has a "when" (cast as a trigger): {ref, sp}, else null
  function castSpell(st, o) {
    if (!Board.isCard(o)) return null;
    const c = st.pool[o.cardId],
      sp = c && c.defaultSpell;
    return sp && sp.when ? { ref: o.cardId + ':default', sp } : null;
  }
  // a pending trigger. "One or more" (oneOrMore, owner 2026-12-16): a spell already pending for that source joins the new event to
  // it (t.events) instead of a second trigger, until the pending triggers go on the stack (one trigger for a mill of 5)
  function add(st, sp, t) {
    if (sp.oneOrMore) {
      const had = st.pending.find(x => x.self === t.self && x.spell === t.spell);
      if (had) {
        if (!had.events) had.events = [had.event];
        if (!had.events.includes(t.event)) had.events.push(t.event);
        return;
      }
    }
    st.pending.push(t);
  }
  // match every trigger spell against one event, with each object at the place placeOf(o) gives (the look)
  function match(st, ev, placeOf) {
    if (!st.pending) st.pending = [];
    if (!matched.has(ev)) matched.set(ev, new Set());
    const done = matched.get(ev);
    for (const o of Object.values(st.objs)) {
      const w = where(placeOf(o));
      spellsOf(st, o).forEach(({ ref, sp, ok, dflt }, index) => {
        const key = o.id + '#' + ref;
        if (!ok || !sp.when || done.has(key) || !works(sp, dflt, w)) return;
        const c = Board.ctl(st, o.id), // the controller now, in the game dictionary (a `controller` map changes it)
          ctx = { state: st, controller: c, self: o.id, event: ev };
        if (!Board.isSummon(o)) ctx.card = { cardId: o.cardId, owner: o.owner };
        if (!Engine.truthy(Engine.run(sp.when, ctx))) return;
        if (!Stats.usable(st, o)) return; // canUseSpells (Gravekeeper's Trap): read only once the event matched (it is costly)
        done.add(key);
        if (st.secrets) Board.openSecrets(st, Stats.grantedBy(o, ref)); // a secret spell that triggers is no secret any more
        add(st, sp, { kind: 'trigger', self: o.id, index, spell: ref, controller: c, event: ev });
      });
      // a default spell cast as a trigger (owner 2026-12-16, Kelbek / Agido): its "when" works where its "in" says (default: the
      // hand); kept = the card itself is cast (Stack.putTrigger), never a trigger object
      const cast = castSpell(st, o);
      if (cast && !done.has(o.id + '#default') && works(cast.sp, 'hand', w)) {
        const c = Board.ctl(st, o.id),
          ctx = { state: st, controller: c, self: o.id, event: ev, card: { cardId: o.cardId, owner: o.owner } };
        if (Engine.truthy(Engine.run(cast.sp.when, ctx)) && Stats.usable(st, o)) {
          done.add(o.id + '#default');
          add(st, cast.sp, { kind: 'cast', self: o.id, index: -1, spell: cast.ref, controller: c, event: ev });
        }
      }
    }
    // a zone's triggers (granted by spellsOf maps, owner 2026-12-17, Infinite Impermanence): self = the zone, controlled by the
    // player who granted them. One trigger per map that grants it (owner 2026-12-22: two Zapping Ground traps on a zone both work),
    // grant = that map (its seq)
    for (const z of Object.values(st.zones || {})) {
      const maps = Stats.spellMaps(z);
      if (!maps.length) continue;
      const c = maps[maps.length - 1].controller;
      if (c !== 0 && c !== 1) continue;
      Stats.spellsOf(st, z, 'trigger').forEach(({ ref, sp }, index) => {
        const by = Stats.grantedBy(z, ref);
        for (const m of by.length ? by : [{ controller: c }]) {
          const key = z.key + '#' + ref + (m.seq ? '#' + m.seq : ''),
            who = m.controller === 0 || m.controller === 1 ? m.controller : c;
          if (!sp.when || done.has(key)) continue;
          if (!Engine.truthy(Engine.run(sp.when, { state: st, controller: who, self: z.key, event: ev }))) continue;
          done.add(key);
          if (st.secrets && m.seq) Board.openSecrets(st, [m]);
          const t = { kind: 'trigger', self: z.key, index, spell: ref, controller: who, event: ev };
          add(st, sp, m.seq ? Object.assign(t, { grant: m.seq }) : t);
        }
      });
    }
    // a player's triggers (granted by spellsOf maps, owner 2026-12-12): they work wherever its cards are; self = the player
    (st.players || []).forEach((pl, p) => {
      if (!Stats.spellMaps(pl).length) return;
      Stats.spellsOf(st, pl, 'trigger').forEach(({ ref, sp }, index) => {
        const key = p + '#' + ref;
        if (!sp.when || done.has(key)) return;
        if (!Engine.truthy(Engine.run(sp.when, { state: st, controller: p, self: p, event: ev }))) return;
        done.add(key);
        add(st, sp, { kind: 'trigger', self: p, index, spell: ref, controller: p, event: ev });
      });
    });
  }
  const now = o => o.place;
  // a move about to happen: the look before. lookBack (Damage.check batches): the places before the whole batch
  function before(st, ev, lookBack) {
    match(st, ev, o => (lookBack && lookBack.has(o.id) ? lookBack.get(o.id) : o.id === ev.what ? ev.from : o.place));
  }
  // a move that happened: the look after
  const after = (st, ev) => match(st, ev, now);
  // any other event (damage, healed, life, paid, turnStart, attack ...): pushed with the next seq, matched now
  function emit(st, ev) {
    ev.seq = ++st.seq;
    st.events.push(Board.stamp(st, ev));
    match(st, ev, now);
    return ev;
  }
  // a damage and what it did at once (whenDamageDealt: infection) are one moment: the damaged object's triggers on that damage are
  // dropped when it no longer has their spell (RULES: neither the lost nor the gained ones trigger)
  function lost(st, ev) {
    const o = Board.obj(st, ev.what);
    if (!o || !(st.pending || []).some(t => t.event === ev && t.self === ev.what)) return;
    const has = spellsOf(st, o).map(e => e.ref);
    st.pending = st.pending.filter(
      t => t.kind === 'cast' || t.event !== ev || t.self !== ev.what || has.includes(t.spell)
    );
  }
  // the pending triggers, oldest first; taking them clears the queue (stage 10 orders them and puts them on the stack)
  function take(st) {
    const out = st.pending || [];
    st.pending = [];
    return out;
  }
  // the spell of a pending trigger
  // (a default spell cast as a trigger is always optional: "you may cast it")
  const spellOf = (st, t) => {
    const sp = Stats.spellAt(st, t.spell);
    return t.kind === 'cast' && sp ? Object.assign({}, sp, { may: true }) : sp;
  };

  // ---- event nodes: truthy when ctx.event matches
  const evt = ctx => ctx.event || {};
  const isMove = (ctx, a, from, to) => {
    const e = evt(ctx);
    return e.type === 'move' && placeIs(e.from, from) && placeIs(e.to, to) && set(ctx, a[0]).includes(e.what) ? 1 : 0;
  };
  // every event node but anyEvent takes an optional last argument, its condition ("if", owner 2026-12-14): checked when the event
  // matches, so a trigger whose condition is false does not happen at all (no question, nothing logged). n = the node's own
  // arguments before it
  const E = (name, n, fn) =>
    R(name, (ctx, a) => {
      const r = fn(ctx, a);
      return r && a[n] != null && !Engine.truthy(ctx.ev(a[n])) ? 0 : r;
    });
  E('onMove', 3, (ctx, a) => isMove(ctx, a, ctx.ev(a[1]), ctx.ev(a[2])));
  E('onEnter', 1, (ctx, a) => {
    const e = evt(ctx);
    return e.type === 'move' && e.from.at !== 'board' ? isMove(ctx, a, 'any', 'board') : 0;
  });
  E('onLeave', 1, (ctx, a) => {
    const e = evt(ctx);
    return e.type === 'move' && e.to.at !== 'board' ? isMove(ctx, a, 'board', 'any') : 0;
  });
  E('onDies', 1, (ctx, a) => isMove(ctx, a, 'board', 'gy'));
  E('onDamaged', 2, (ctx, a) => {
    const e = evt(ctx),
      by = ctx.ev(a[1]);
    if (e.type !== 'damage' || !set(ctx, a[0]).includes(e.what)) return 0;
    const combat = (e.flags || []).includes('combat');
    if (by === 'attack') return +(combat && !e.flags.includes('strikeBack')); // an attack hit it (not a strike back)
    return by === 'combat' ? +combat : by === 'effect' ? +!combat : 1;
  });
  E('onAttack', 1, (ctx, a) => (evt(ctx).type === 'attack' && set(ctx, a[0]).includes(evt(ctx).what) ? 1 : 0));
  // player events: the event's player is one of the players named
  const playerEvent = type => (ctx, a) => (evt(ctx).type === type && set(ctx, a[0]).includes(evt(ctx).player) ? 1 : 0);
  // a player gains life: eventAmount = how much (owner 2026-12-12)
  E('onGainLife', 1, (ctx, a) => (evt(ctx).type === 'life' && set(ctx, a[0]).includes(evt(ctx).what) ? 1 : 0));
  E('onTurnStart', 1, playerEvent('turnStart'));
  // anyEvent(events ..): any one of them (owner 2026-12-12: "when this enters or dies" is one trigger, Aerid Konstrari)
  R('anyEvent', (ctx, a) => (a.some(x => Engine.truthy(ctx.ev(x))) ? 1 : 0));
  // a player's Value / Combat / Passing spell put on the stack or resolved (the avatar update, owner 2026-12-18)
  E('onRoleSpell', 3, (ctx, a) => {
    const e = evt(ctx);
    return e.type === 'roleSpell' &&
      set(ctx, a[0]).includes(e.player) &&
      e.role === ctx.ev(a[1]) &&
      e.when === ctx.ev(a[2])
      ? 1
      : 0;
  });
  // a draw: a card moved as "draw"; the drawer = the card's owner
  E('onDraw', 1, (ctx, a) => {
    const e = evt(ctx),
      o = e.type === 'move' && e.as === 'draw' ? Board.obj(ctx.state, e.what) : null;
    return o && set(ctx, a[0]).includes(o.owner) ? 1 : 0;
  });
  // a cast: a card put on the stack; the caster = its controller there
  E('onCast', 1, (ctx, a) => {
    const e = evt(ctx),
      o = e.type === 'move' && e.to.at === 'stack' ? Board.obj(ctx.state, e.what) : null;
    if (!Board.isCard(o)) return 0; // an activated ability is not a cast
    return o && set(ctx, a[0]).includes(Board.ctl(ctx, o.id)) ? 1 : 0;
  });
  // ---- reading the event
  // a "one or more" trigger (ctx.events): the objects of all its events
  R('eventObj', (ctx, a) => {
    const k = ctx.ev(a[0]) === 'source' ? 'source' : 'what',
      out = [];
    for (const e of ctx.events || [evt(ctx)]) if (e[k] != null && !out.includes(e[k])) out.push(e[k]);
    return out;
  });
  R('eventAmount', ctx => {
    const e = evt(ctx);
    return e.type === 'move' ? 1 : typeof e.n === 'number' ? e.n : 0;
  });
  return { emit, lost, before, after, take, spellOf, where };
})();
