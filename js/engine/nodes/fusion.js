// fusion.js (nodes) - engine: the summon rule of Extra Deck Units (owner 2026-12-10, Docs/CARD_DATA.md "Fusions"). The rule
// says only WHAT the materials are: {condition, materials: [{name, where}]}, where = a predicate on param(name) (it may read the
// slots before it). The fusion card says where they come from, who picks and what happens to them.
// History: a move of materials is marked {as: material, pays: the extra deck card, job: the resolving spell}; a cast made by the
// same job carries the same mark; a summon remembers its cast. So materialsOf(summon) = that summon's own materials.
(function () {
  const R = Dict.register,
    truthy = Engine.truthy;
  const set = (ctx, x) => {
    const v = ctx.ev(x);
    return Array.isArray(v) ? v : v == null || v === '' ? [] : [v];
  };
  // the extra deck card of a set (the first one) and its rule
  function ruleOf(ctx, x) {
    const st = ctx.state,
      id = set(ctx, x)[0],
      o = Board.obj(st, id),
      c = Board.isCard(o) && st.pool[o.cardId];
    return c && c.frame === 'extraDeckUnit' && c.summonRule ? { id, rule: c.summonRule } : null;
  }
  const bind = (ctx, r, bound) => Engine.withFields(ctx, { self: r.id, params: bound });
  const fits = (ctx, r, slot, bound, x) =>
    truthy(bind(ctx, r, Object.assign({}, bound, { [slot.name]: [x] })).ev(slot.where));
  // can slots i.. be filled with distinct objects of "from", given the ones bound so far?
  function fillable(ctx, r, from, i, bound) {
    const slot = r.rule.materials[i];
    if (!slot) return true;
    const used = Object.values(bound).flat();
    return from.some(
      x =>
        !used.includes(x) &&
        fits(ctx, r, slot, bound, x) &&
        fillable(ctx, r, from, i + 1, Object.assign({}, bound, { [slot.name]: [x] }))
    );
  }
  const met = (ctx, r, from) =>
    (r.rule.condition == null || truthy(bind(ctx, r, {}).ev(r.rule.condition))) && fillable(ctx, r, from, 0, {});
  // extraDeckRule(card, from): 1 when its condition holds and every slot can be filled from "from"
  R('extraDeckRule', (ctx, a) => {
    const r = ruleOf(ctx, a[0]);
    return r && met(ctx, r, [...new Set(set(ctx, a[1]))]) ? 1 : 0;
  });
  // materials(chooser, card, from): the chooser picks one object per slot, in order (only picks that can still be completed);
  // empty when the rule is not met or a slot is left unanswered
  R('materials', (ctx, a) => {
    const w = ctx.ev(a[0]),
      p = w === 'foe' ? 1 - ctx.controller : ctx.controller,
      r = ruleOf(ctx, a[1]);
    if (!r) return [];
    const from = [...new Set(set(ctx, a[2]))],
      slots = r.rule.materials;
    if (!met(ctx, r, from)) return [];
    let bound = {};
    const out = [];
    for (let i = 0; i < slots.length; i++) {
      const m = slots[i],
        options = from.filter(
          x =>
            !out.includes(x) &&
            fits(ctx, r, m, bound, x) &&
            fillable(ctx, r, from, i + 1, Object.assign({}, bound, { [m.name]: [x] }))
        ),
        about = { kind: 'material', card: r.id, i: i + 1, of: slots.length },
        [x] = Targets.choose(ctx, p, options, 1, about, 0); // none = the fusion is cancelled
      if (x == null) return [];
      out.push(x);
      bound = Object.assign({}, bound, { [m.name]: [x] });
    }
    if (ctx.job) for (const x of out) ctx.job.materials[x] = r.id; // the move node marks their move
    return out;
  });
  // materialsOf(what): the objects moved as materials for the cast that made each summon
  R('materialsOf', (ctx, a) => {
    const st = ctx.state;
    return set(ctx, a[0]).flatMap(id => {
      // the latest summon of a card (owner 2026-12-13: L4 reads the latest time it was summoned), also after it left the board
      const o = Board.obj(st, id),
        cast = o && o.cast ? st.events.find(e => e.type === 'move' && e.seq === o.cast) : null;
      if (!cast || cast.job == null) return [];
      return st.events
        .filter(e => e.type === 'move' && e.as === 'material' && e.job === cast.job && e.pays === cast.what)
        .map(e => e.what);
    });
  });
  // sourceCard(what): the card of each summon: a summoned card is its own card (the summon rule, owner 2026-12-13); a Lesser
  // Summon: the card whose cast made it (its cast move), wherever that card is now
  R('sourceCard', (ctx, a) => {
    const st = ctx.state,
      out = [];
    for (const id of set(ctx, a[0])) {
      const o = Board.obj(st, id);
      if (o && o.cardId && (Board.isCard(o) || (Board.isSummon(o) && !o.lesser))) {
        if (!out.includes(o.id)) out.push(o.id);
        continue;
      }
      const cast = Board.isSummon(o) && o.cast ? st.events.find(e => e.type === 'move' && e.seq === o.cast) : null;
      if (cast && Board.isCard(Board.obj(st, cast.what)) && !out.includes(cast.what)) out.push(cast.what);
    }
    return out;
  });
  // printedPower / printedHp(what): the printed stats of summons and summon cards, wherever they are (the sum)
  const printed = (stat, field) => (ctx, a) =>
    set(ctx, a[0]).reduce((s, x) => {
      const o = Board.obj(ctx.state, x),
        c = Board.isCard(o) && ctx.state.pool[o.cardId];
      if (Board.isSummon(o)) return s + (o.printed[stat] || 0);
      return c && c.frame !== 'spell' && !(stat === 'power' && c.frame === 'summonEnchantment')
        ? s + (c[field] || 0)
        : s;
    }, 0);
  R('printedPower', printed('power', 'summonPower'));
  R('printedHp', printed('hp', 'summonHp'));
})();
