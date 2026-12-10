// flow.js - card engine v2: Then, Combine, if, repeat, loop, force, note. A statement's value says whether it happened (truthy).
(function () {
  const R = Dict.register,
    t = Engine.truthy,
    n = Engine.num;
  const forced = x => Array.isArray(x) && x[0] === 'force';
  // Then: runs a; if truthy the next, and so on. 1 if every step ran truthy, else 0. After a falsy step only force steps run
  // (the chain stays failed).
  R('Then', (ctx, a) => {
    let failed = false;
    for (const x of a) {
      if (failed) {
        if (forced(x)) ctx.ev(x);
        continue;
      }
      if (!t(ctx.ev(x))) failed = true;
    }
    return failed || !a.length ? 0 : 1;
  });
  // Combine: runs every step; a bitmask of the steps that succeeded, the first step = the highest bit (max 31 steps)
  R('Combine', (ctx, a) => a.reduce((mask, x) => (mask << 1) | (t(ctx.ev(x)) ? 1 : 0), 0));
  R('if', (ctx, a) => (t(ctx.ev(a[0])) ? ctx.ev(a[1]) : a[2] == null ? 0 : ctx.ev(a[2])));
  // repeat: runs "do" n times (values read again each time); returns how many runs were truthy
  R('repeat', (ctx, a) => {
    const times = Math.floor(n(ctx.ev(a[0])));
    let ok = 0;
    for (let i = 0; i < times; i++) if (t(ctx.ev(a[1]))) ok++;
    return ok;
  });
  // loop: runs "do" again and again until it is falsy; returns how many runs were truthy. At most LOOP_MAX runs in one spell,
  // loops inside loops together (a deck holds at most 100 cards)
  const LOOP_MAX = 100;
  R('loop', (ctx, a) => {
    const job = ctx.job || {};
    let ok = 0;
    while ((job.loops = (job.loops || 0) + 1) <= LOOP_MAX && t(ctx.ev(a[0]))) ok++;
    return ok;
  });
  R('force', (ctx, a) => ctx.ev(a[0]));
  R('note', () => 1); // does nothing; 1 so a Then chain goes on
})();
