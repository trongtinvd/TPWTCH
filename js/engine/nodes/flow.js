// flow.js - engine: Then, combine, if, repeat, loop, force, note. A statement's value says whether it happened (truthy).
(function () {
  const R = Dict.register,
    t = Engine.truthy,
    n = Engine.num;
  const forced = x => Array.isArray(x) && x[0] === 'force';
  // Then: runs a; if truthy the next, and so on. 1 if every step ran truthy, else 0. After a falsy step only force steps run
  // (the chain stays failed).
  R('then', (ctx, a) => {
    let failed = false;
    for (const x of a) {
      if (failed) {
        if (forced(x)) ctx.ev(x);
        continue;
      }
      if (!t(ctx.ev(x))) {
        failed = true;
        unmet(ctx, x);
      }
    }
    return failed || !a.length ? 0 : 1;
  });
  // a then step that is a pure check (reads the game only: no action, no question) and came out false while a stack object
  // resolves leaves a log note (owner 2026-12-17: Merrli's fusion stopped at "this card is in a GY" without a word). A failed
  // action step stays silent (often meant: "if you do"). Each node once per resolution (ctx.nothing, Stack.runCtx)
  const QUESTIONS = [
    'target',
    'pick',
    'forPicked',
    'pickTotal',
    'choose',
    'chooseNow',
    'mode',
    'sayYes',
    'readWhenPut',
    'capsule',
  ];
  const pureMemo = new WeakMap();
  function pure(x) {
    if (!Array.isArray(x)) return true;
    if (pureMemo.has(x)) return pureMemo.get(x);
    let ok = typeof NodeCatalog !== 'undefined' && NodeCatalog.checkPure(x, [], [], 'a check').length === 0;
    const walk = n => {
      if (!ok || !Array.isArray(n)) return;
      if (typeof n[0] === 'string' && QUESTIONS.includes(n[0])) ok = false;
      n.forEach(walk);
    };
    walk(x);
    pureMemo.set(x, ok);
    return ok;
  }
  const mentionsSelf = x => Array.isArray(x) && ((x[0] === 'self' && x.length === 1) || x.some(mentionsSelf));
  function unmet(ctx, x) {
    if (!ctx.nothing || !ctx.state || ctx.nothing.has(x) || !Array.isArray(x) || !pure(x)) return;
    ctx.nothing.add(x);
    const st = ctx.state,
      me = ctx.controller,
      self = mentionsSelf(x) && ctx.self != null ? st.objs[ctx.self] : null;
    Board.note(st, {
      type: 'foundNothing',
      kind: 'check',
      what: ctx.resolving || null,
      player: me,
      prompt: Targets.worded(ctx, me, x),
      prompt1: me === 0 || me === 1 ? Targets.worded(ctx, 1 - me, x) : null,
      // where "this card" is now, when the check reads it (the place is kept: the log is read later)
      self: self ? self.id : null,
      selfAt: self && self.place ? Object.assign({}, self.place) : null,
      selfOwner: self ? self.owner : null,
    });
  }
  // combine: runs every step; a bitmask of the steps that succeeded, the first step = the highest bit (max 31 steps)
  R('combine', (ctx, a) => a.reduce((mask, x, i) => mask | (t(ctx.ev(x)) ? 1 << i : 0), 0));
  R('if', (ctx, a) => (t(ctx.ev(a[0])) ? ctx.ev(a[1]) : a[2] == null ? 0 : ctx.ev(a[2])));
  // repeat: runs "do" n times (values read again each time); returns how many runs were truthy
  // inside repeat / loop a failed check is how the run ends (L4: a miss stops the loop): no "does nothing" note there
  const quiet = ctx => (ctx.nothing ? Engine.withFields(ctx, { nothing: null }) : ctx);
  R('repeat', (ctx, a) => {
    const times = Math.floor(n(ctx.ev(a[0])));
    const q = quiet(ctx);
    let ok = 0;
    for (let i = 0; i < times; i++) if (t(q.ev(a[1]))) ok++;
    return ok;
  });
  // loop: runs "do" again and again until it is falsy; returns how many runs were truthy. At most LOOP_MAX runs in one spell,
  // loops inside loops together (a deck holds at most 100 cards)
  const LOOP_MAX = 100;
  R('loop', (ctx, a) => {
    const job = ctx.job || {};
    let ok = 0;
    const q = quiet(ctx);
    while ((job.loops = (job.loops || 0) + 1) <= LOOP_MAX && t(q.ev(a[0]))) ok++;
    return ok;
  });
  R('force', (ctx, a) => ctx.ev(a[0]));
  R('note', () => 1); // does nothing; 1 so a then chain goes on
})();
