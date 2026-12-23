// flow.cpp - if, orElse, map, force, note and the parameters (js/engine/nodes/flow.js, meta.js). then, combine, repeat and loop come
// with the actions.
#include <algorithm>

#include "rules/rules.hpp"

namespace tpw {

void flowNodes(const Adder& add) {
  add("if", [](Ctx& c, const Args& a) {
    if (c.truthy(a, 0)) return c.arg(a, 1);
    return a.has(2) ? c.arg(a, 2) : Value(0);
  });
  add("force", [](Ctx& c, const Args& a) { return c.arg(a, 0); });
  add("note", [](Ctx&, const Args&) { return Value(1); });
  add("param", [](Ctx& c, const Args& a) {
    const Text* name = a.raw(0).text();
    if (name && c.params)
      for (const auto& [k, v] : *c.params)
        if (k == *name) return v;
    return Value();
  });
  add("orElse", [](Ctx& c, const Args& a) {
    Value x = c.arg(a, 0);
    return truthy(x) ? x : c.arg(a, 1);
  });
  // map(name, to, do): runs "do" with name pointing to "to", looked up in the dictionary where the map stands
  add("map", [](Ctx& c, const Args& a) {
    Ctx in = c;
    in.dict = extendAlias(c.dict, *a.raw(0).text(), *a.raw(1).text());
    return in.eval(a.raw(2));
  });
  // inside a map's "to": the older meaning, worked out only when it is read; an argument of the call, by its name
  add("previousValue", [](Ctx& c, const Args&) { return c.previous ? c.previous->get() : c.previousValue; });
  add("callArg", [](Ctx& c, const Args& a) {
    if (!c.callArgs) return Value();
    const Value name = c.arg(a, 0);
    const auto& names = *c.callArgs->names;
    for (std::size_t i = 0; i < names.size(); ++i)
      if (name.is(names[i])) return i < c.callArgs->args->size() ? c.callArgs->ctx->arg(*c.callArgs->args, i) : Value();
    return Value();
  });
}

}  // namespace tpw
