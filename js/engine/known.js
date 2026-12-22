// known.js - engine: does a value depend on something a player cannot see? (owner 2026-12-11: what a player may try must never
// tell them what lies under King Eye's clouds or in a hidden hand.) A watched run marks every read of hidden information: a set that
// takes in a hidden zone (an empty one too, else the mark itself would tell), a printed value of a card they cannot see, a place in a
// deck. Passives and maps run in their own context, so a visible summon's power stays known whatever changes it.
// seen: {any: something hidden was read, board: the set itself takes in hidden zones}.
const Known = (function () {
  const list = v => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]);
  const hiddenZones = (st, p) => (st && st.zones ? Object.keys(st.zones).filter(k => !Targets.sees(st, k, p)) : []);
  // an object whose values p does not know. Their own deck: they know which cards are in it, not where (nth)
  function secret(st, p, x) {
    const o = typeof x === 'string' ? Board.obj(st, x) : null;
    if (!o) return false;
    if (Board.isCard(o)) return !EngineView.visible(o, p) && !(o.place.at === 'deck' && o.owner === p);
    return Board.onBoard(o) && !Targets.sees(st, o.id, p);
  }
  const READS =
    /^(name|hasType|typesOf|sharesType|isFrame|printedPower|printedHp|spellsOf|spellsOfKind|power|lastPower|hp|maxHp|isUnit|isEnchantment|isLesser|counters|hasWrapper|row|column)$/;
  function note(w, tree, out, ctx) {
    const st = ctx.state,
      p = w.player,
      arg = i => list(Engine.withFields(ctx, { watch: null }).ev(tree[i])),
      mark = board => {
        w.seen.any = true;
        if (board) w.seen.board = true;
      };
    if (!st || (w.seen.any && w.seen.board)) return;
    const who = x => (x === 'me' ? ctx.controller : x === 'foe' ? 1 - ctx.controller : null);
    switch (tree[0]) {
      case 'summons': // a player knows where their own summons are
        if ((tree[2] === 'board' || tree[2] === 'any') && who(tree[1]) !== p && w.zones().length) mark(true);
        break;
      case 'zones':
        if (
          tree[3] !== 'any' &&
          w
            .zones()
            .some(
              k =>
                (who(tree[1]) == null || st.zones[k].owner === who(tree[1])) &&
                (tree[2] === 'any' || st.zones[k].row === tree[2])
            )
        )
          mark(true);
        break;
      case 'summonsIn':
        if (w.zones().length && arg(1).some(k => w.zones().includes(k))) mark(true);
        break;
      case 'adjacent':
        if (
          w.zones().length &&
          arg(1).some(
            x =>
              Board.onBoard(Board.obj(st, x)) &&
              Board.neighbours(st, Board.obj(st, x).place.zone).some(k => w.zones().includes(k))
          )
        )
          mark(true);
        break;
      case 'nth':
        if (
          list(out).some(
            x =>
              Board.isCard(Board.obj(st, x)) &&
              Board.obj(st, x).place.at === 'deck' &&
              !EngineView.visible(Board.obj(st, x), p)
          )
        )
          mark();
        break;
      default:
        if (READS.test(tree[0]) && arg(1).some(x => secret(st, p, x))) mark();
    }
  }
  // a watched copy of a context. open: a filter keeps what it cannot rule out (the targets a player may try)
  function watch(ctx, player, open) {
    let zones = null;
    const w = {
      player,
      open: !!open,
      seen: { any: false, board: false },
      zones: () => zones || (zones = hiddenZones(ctx.state, player)),
    };
    w.note = (tree, out, c) => note(w, tree, out, c);
    return { ctx: Engine.withFields(ctx, { watch: w }), seen: w.seen };
  }
  // one object of a watched filter: its test has its own marks (the set's own stay apart)
  function each(ctx, test) {
    const w = ctx.watch,
      seen = { any: false, board: false },
      sub = Object.assign({}, w, { open: false, seen });
    sub.note = (tree, out, c) => note(sub, tree, out, c);
    const ok = Engine.truthy(test(Engine.withFields(ctx, { watch: sub })));
    if (seen.any) w.seen.any = true;
    return ok || (w.open && seen.any);
  }
  // does the value of the tree depend on something the player cannot see?
  function hidden(tree, ctx, player) {
    const w = watch(Engine.ctx(ctx), player);
    w.ctx.ev(tree);
    return w.seen.any;
  }
  // ---- an If line as a player sees it (condition tracking, owner 2026-12-11): ok = true / false / '?' (something hidden was read),
  // nums = its thresholds, one per comparison with a fixed number under and / or / not ("You 6/8"): {who: me | foe | '', a: the
  // value now or '?', need, op: '>=' | '<='}. null when the tree cannot be judged now (a trigger's event, a missing param)
  const CMP = { greaterThan: ['>=', 1], lessThan: ['<=', -1] };
  function whoOf(t) {
    const s = JSON.stringify(t);
    return s.includes('["player","me"]') ? 'me' : s.includes('["player","foe"]') ? 'foe' : '';
  }
  function judge(tree, ctx, player) {
    const base = Engine.ctx(ctx),
      look = t => {
        const w = watch(base, player),
          v = w.ctx.ev(t);
        return { v, hidden: w.seen.any };
      };
    try {
      const all = look(tree),
        nums = [];
      const walk = t => {
        if (!Array.isArray(t)) return;
        if (t[0] === 'and' || t[0] === 'or') return t.slice(1).forEach(walk);
        if (t[0] === 'not') return walk(t[1]);
        const c = CMP[t[0]],
          fixed = Array.isArray(t[2]) && t[2][0] === 'value' && typeof t[2][1] === 'number';
        if (!c || !fixed) return;
        const a = look(t[1]);
        nums.push({ who: whoOf(t[1]), a: a.hidden ? '?' : Engine.num(a.v), need: t[2][1] + c[1], op: c[0] });
      };
      walk(tree);
      return { ok: all.hidden ? '?' : Engine.truthy(all.v), nums };
    } catch (e) {
      return null;
    }
  }
  return { watch, each, hidden, judge };
})();
