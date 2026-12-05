// meta.js - card engine v2: param, fallback, map, fix. capsule / arg never reach the engine: the loader inlines them.
(function () {
  const R = Dict.register;
  // a parameter that was not passed is empty (falsy)
  R('param', (ctx, a) =>
    ctx.params && Object.prototype.hasOwnProperty.call(ctx.params, a[0]) ? ctx.params[a[0]] : null
  );
  R('fallback', (ctx, a) => {
    const x = ctx.ev(a[0]);
    return Engine.truthy(x) ? x : ctx.ev(a[1]);
  });
  // map(name, to, do): runs "do" with name pointing to "to"; "to" is looked up in the dictionary where the map is (rule 2)
  R('map', (ctx, a) => Engine.withDict(ctx, Dict.extend(ctx.dict, { name: a[0], to: a[1] })).ev(a[2]));
  R('fix', (ctx, a) => ctx.ev(a[0])); // TODO stack step: read when the spell is put on the stack
  const inlined = id => () => {
    throw new Error(id + ' must be inlined by the loader (js/engine/loader.js)');
  };
  R('capsule', inlined('capsule'));
  R('arg', inlined('arg'));
})();
