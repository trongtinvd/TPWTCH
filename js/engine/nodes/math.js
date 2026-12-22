// math.js - engine: Math and Values literals. Bad input (÷0, sqrt of negative, log of 0, overflow) gives 0.
// Division and stats round down, toward minus infinity: -7 / 2 = -4 (owner ruling 2026-12-05).
(function () {
  const R = Dict.register,
    n = Engine.num,
    t = Engine.truthy;
  const fin = x => (isFinite(x) ? x : 0);
  const nums = (ctx, a) => a.map(x => n(ctx.ev(x)));
  R('value', (ctx, a) => a[0]);
  R('string', (ctx, a) => a[0]);
  R('add', (ctx, a) => fin(nums(ctx, a).reduce((s, x) => s + x, 0)));
  R('subtract', (ctx, a) => {
    const v = nums(ctx, a);
    return v.length ? fin(v.slice(1).reduce((s, x) => s - x, v[0])) : 0;
  });
  R('multiply', (ctx, a) => {
    const v = nums(ctx, a);
    return v.length ? fin(v.reduce((s, x) => s * x, 1)) : 0;
  });
  R('divide', (ctx, a) => {
    const x = n(ctx.ev(a[0])),
      y = n(ctx.ev(a[1]));
    return y === 0 ? 0 : fin(Math.floor(x / y));
  });
  R('pow', (ctx, a) => fin(Math.floor(Math.pow(n(ctx.ev(a[0])), n(ctx.ev(a[1]))))));
  R('sqrt', (ctx, a) => {
    const x = n(ctx.ev(a[0]));
    return x < 0 ? 0 : Math.floor(Math.sqrt(x));
  });
  R('log', (ctx, a) => {
    const x = n(ctx.ev(a[0])),
      b = n(ctx.ev(a[1]));
    if (x <= 0 || b <= 0 || b === 1) return 0;
    return fin(Math.floor(Math.log(x) / Math.log(b) + 1e-9)); // 1e-9: log(1000, 10) is 2.9999999999999996 in floats
  });
  R('min', (ctx, a) => (a.length ? Math.min(...nums(ctx, a)) : 0));
  R('max', (ctx, a) => (a.length ? Math.max(...nums(ctx, a)) : 0));
  R('equal', (ctx, a) => +(n(ctx.ev(a[0])) === n(ctx.ev(a[1]))));
  R('greaterThan', (ctx, a) => +(n(ctx.ev(a[0])) > n(ctx.ev(a[1]))));
  R('lessThan', (ctx, a) => +(n(ctx.ev(a[0])) < n(ctx.ev(a[1]))));
  R('and', (ctx, a) => +a.every(x => t(ctx.ev(x)))); // stops at the first falsy one
  R('or', (ctx, a) => +a.some(x => t(ctx.ev(x)))); // stops at the first truthy one
  R('not', (ctx, a) => +!t(ctx.ev(a[0])));
  R('sameText', (ctx, a) => +(String(ctx.ev(a[0])) === String(ctx.ev(a[1]))));
  R('stepWorked', (ctx, a) => {
    const i = n(ctx.ev(a[1])) - 1;
    return i < 0 || i > 30 ? 0 : (n(ctx.ev(a[0])) >> i) & 1;
  });
  R('stepsWorked', (ctx, a) => {
    let m = n(ctx.ev(a[0])) >>> 0,
      c = 0;
    for (; m; m >>>= 1) c += m & 1;
    return c;
  });
})();
