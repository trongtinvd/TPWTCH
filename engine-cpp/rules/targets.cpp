// targets.cpp - who may touch, target and see what, and the questions to a player (js/engine/targets.js).
#include <algorithm>

#include "rules/rules.hpp"

namespace tpw {
namespace {

Value orNone(const Value& v) { return v.isNull() ? Value(List{}) : v; }
// x, whose spell it is, the stack object resolving now, the player who plays it
bool allowed(Ctx& c, Text rule, const Value& x) {
  return truthy(c.call(rule, {x, orNone(c.self), orNone(Value::of(c.run->resolving)),
                              c.controller < 0 ? Value(List{}) : Value(List{c.controller})}));
}

}  // namespace

List Rules::touch(Ctx& c, const List& xs) {
  List out;
  for (const Value& x : xs) {
    if (allowed(c, w::canBeAffected, x)) {
      out.push_back(x);
      continue;
    }
    // while a stack object resolves, a thing it may not touch is named in the log, once
    if (x.ref() && c.run->hasNothing && !c.quiet && c.run->nothing.insert(keyOf(*x.ref())).second)
      note({{w::type, w::unaffected}, {w::source, Value::of(c.run->resolving)}, {w::on, x}});
  }
  return out;
}

bool Rules::sees(int p, Ref x) {
  Ctx c = context();
  if (!mapped(live_, w::visibleTo)) return true;
  // a player always sees a summon they control, and the zone it stands in
  const Object* o = st.find(x);
  if (o && o->place.at == At::board && controllerOf(o->id) == p) return true;
  const Ref z = o ? o->place.zone : x;
  if (z.kind() == Ref::Kind::zone)
    if (const Ref main = st.zone(z.number()).main; main && controllerOf(main) == p) return true;
  return includes(asSet(ask(c, w::visibleTo, {Value::of(x)})), p);
}

List Rules::legal(Ctx& c, const List& xs) {
  List out;
  for (const Value& x : xs)
    if (allowed(c, w::canBeTargeted, x)) out.push_back(x);
  return out;
}

List Rules::choose(Ctx& c, int player, const List& given, int n, Record about, int min) {
  List options = unique(given);
  if (n <= 0 || options.empty()) return {};
  const auto forced = [&] {
    const Record* cfg = st.config().record();
    const Value* v = cfg ? get(*cfg, w::askForced) : nullptr;
    return v && truthy(*v);
  };
  if (!c.chooser || (std::ssize(options) <= n && !forced())) {
    if (std::ssize(options) > n) options.resize(static_cast<std::size_t>(n));
    return options;
  }
  Question q;
  q.player = player;
  q.n = std::min(n, static_cast<int>(options.size()));
  q.min = std::min(min < 0 ? n : min, q.n);
  q.about = std::move(about);
  q.options = options;
  List out;
  for (Value& x : unique(c.chooser->ask(q)))
    if (includes(options, x) && std::ssize(out) < q.n) out.push_back(std::move(x));
  return out;
}

List Rules::cloudOptions(Ctx& c, int p, const List& from, bool board) {
  if (p < 0 || !mapped(c.dict, w::visibleTo)) return from;
  const auto boardish = [&](const Value& x) {
    const Ref r = x.ref() ? *x.ref() : Ref();
    const Object* o = st.find(r);
    return r.kind() == Ref::Kind::zone || (o && o->place.at == At::board);
  };
  if (!board && std::none_of(from.begin(), from.end(), boardish)) return from;
  List hidden;
  for (int z = 0; z < 20; ++z)
    if (!sees(p, Ref::zone(z))) hidden.push_back(Ref::zone(z));
  if (hidden.empty()) return from;
  List out;
  for (const Value& x : from)
    if (!boardish(x) || sees(p, *x.ref())) out.push_back(x);
  for (const Value& x : hidden) out.push_back(x);
  return unique(std::move(out));
}

List Rules::resolve(Ctx& c, const List& declared, const List& from) {
  List out;
  for (const Value& x : declared)
    for (const Value& y : asSet(c.call(w::targetStandsFor, {x, from}))) out.push_back(y);
  return unique(std::move(out));
}

// a pick with no option, or targets that are all gone, while a stack object resolves: said in the log, once for each node
void Rules::foundNothing(Ctx& c, Text kind, Node node, Record more) {
  if (!c.run->hasNothing || c.quiet || !c.run->nothing.insert(reinterpret_cast<std::uintptr_t>(node)).second) return;
  Record e{{w::type, w::foundNothing}, {w::kind, kind}, {w::what, Value::of(c.run->resolving)}};
  for (auto& x : more) e.push_back(std::move(x));
  note(std::move(e));
}

}  // namespace tpw
