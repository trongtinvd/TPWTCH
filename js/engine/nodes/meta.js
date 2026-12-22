// meta.js - engine: param, fallback, map, fix. capsule / arg never reach the engine: the loader inlines them.
(function () {
  const R = Dict.register;
  // a parameter that was not passed is empty (falsy)
  R('param', (ctx, a) =>
    ctx.params && Object.prototype.hasOwnProperty.call(ctx.params, a[0]) ? ctx.params[a[0]] : null
  );
  R('orElse', (ctx, a) => {
    const x = ctx.ev(a[0]);
    return Engine.truthy(x) ? x : ctx.ev(a[1]);
  });
  // map(name, to, do): runs "do" with name pointing to "to"; "to" is looked up in the dictionary where the map is (rule 2)
  R('map', (ctx, a) => Engine.withDict(ctx, Dict.extend(ctx.dict, { name: a[0], to: a[1] })).ev(a[2]));
  // readWhenPut(value): the number read when the spell was put on the stack (Stack stores it, ctx.fixed); outside the stack: read now
  R('readWhenPut', (ctx, a) =>
    ctx.fixed && ctx.fixed.has(ctx.node) ? ctx.fixed.get(ctx.node) : Engine.num(ctx.ev(a[0]))
  );
  const inlined = id => () => {
    throw new Error(id + ' must be inlined by the loader (js/engine/loader.js)');
  };
  R('capsule', inlined('capsule'));
  R('check', inlined('check'));
  R('arg', inlined('arg'));
})();
