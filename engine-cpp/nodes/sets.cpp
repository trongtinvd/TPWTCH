// sets.cpp - the nodes that give things: objects, zones, players (js/engine/nodes/board.js, targets.js, fusion.js).
#include <algorithm>
#include <cmath>
#include <optional>

#include "rules/rules.hpp"

namespace tpw {
namespace {

int who(const Ctx& c, const Value& word) {
  if (c.controller < 0) return -1;
  return word.is(w::me) ? c.controller : word.is(w::foe) ? 1 - c.controller : -1;
}
const Object* object(Ctx& c, const Value& x) { return x.ref() ? c.st().find(*x.ref()) : nullptr; }
bool onBoard(const Object* o) { return o && o->place.at == At::board; }
bool isSummon(const Object* o) { return o && o->type == Type::summon; }
bool isCard(const Object* o) { return o && o->type == Type::card; }
int zoneNumber(const Value& x) { return x.ref() && x.ref()->kind() == Ref::Kind::zone ? x.ref()->number() : -1; }

void standing(const State& st, int zone, const Value& role, List& out) {
  const Zone& z = st.zone(zone);
  if (z.main && !role.is(w::support)) out.push_back(z.main);
  if (!role.is(w::main))
    for (const Ref r : z.supports) out.push_back(r);
}
std::vector<int> playersIn(const List& l) {
  std::vector<int> out;
  for (const Value& x : l)
    if (const int p = playerOf(x); p >= 0 && std::find(out.begin(), out.end(), p) == out.end()) out.push_back(p);
  return out;
}
std::optional<At> pileOf(const Value& word) {
  if (word.is(w::hand)) return At::hand;
  if (word.is(w::deck)) return At::deck;
  if (word.is(w::extra)) return At::extra;
  if (word.is(w::gy)) return At::gy;
  if (word.is(w::exile)) return At::exile;
  return {};
}
const Value* field(const Event& e, Text k) { return get(*e, k); }
bool isMove(const Event& e) {
  const Value* t = field(e, w::type);
  return t && t->is(w::move);
}
const Event* bySeq(const State& st, int seq) {
  const auto& ev = st.events();  // almost in order: moves made together get their seqs first
  for (std::size_t i = ev.size(); i-- > 0;)
    if (num(*get(*ev[i], w::seq)) == seq) return &ev[i];
  return nullptr;
}

}  // namespace

void setNodes(const Adder& add) {
  add("self", [](Ctx& c, const Args&) { return Value(c.self.isNull() ? List{} : List{c.self}); });
  add("it", [](Ctx& c, const Args&) { return Value(c.it.isNull() ? List{} : List{c.it}); });
  // the "it" of the filter / forEach around this one
  add("outerIt", [](Ctx& c, const Args&) {
    if (!c.outers || c.outers->empty() || c.outers->back().isNull()) return Value(List{});
    return Value(List{c.outers->back()});
  });
  add("noObjects", [](Ctx&, const Args&) { return Value(List{}); });
  add("union", [](Ctx& c, const Args& a) {
    List out;
    for (std::size_t i = 0; i < a.size(); ++i)
      for (Value& x : c.set(a, i)) out.push_back(std::move(x));
    return Value(unique(std::move(out)));
  });
  add("except", [](Ctx& c, const Args& a) {
    const List b = c.set(a, 1);
    List out;
    for (Value& x : c.set(a, 0))
      if (!includes(b, x)) out.push_back(std::move(x));
    return Value(std::move(out));
  });
  add("intersect", [](Ctx& c, const Args& a) {
    const List b = c.set(a, 1);
    List out;
    for (Value& x : c.set(a, 0))
      if (includes(b, x)) out.push_back(std::move(x));
    return Value(std::move(out));
  });
  add("filter", [](Ctx& c, const Args& a) {
    List out;
    for (Value& x : c.set(a, 0)) {
      if (c.watch && !a.quoted()) {
        if (c.rules->watchedTest(c, x, a.raw(1))) out.push_back(std::move(x));
        continue;
      }
      Ctx in = c.each(x);
      if (in.truthy(a, 1)) out.push_back(std::move(x));
    }
    return Value(std::move(out));
  });
  add("forEach", [](Ctx& c, const Args& a) {
    int k = 0;
    for (const Value& x : c.set(a, 0)) {
      Ctx in = c.each(x);
      if (in.truthy(a, 1)) k = 1;
    }
    return Value(k);
  });

  add("player", [](Ctx& c, const Args& a) {
    const Value x = c.arg(a, 0);
    if (x.is(w::active) || x.is(w::nonActive)) {
      const auto& t = c.st().turn();
      if (!t || !t->player) return Value();
      return Value(x.is(w::active) ? *t->player : 1 - *t->player);
    }
    const int p = who(c, x);
    return p < 0 ? Value() : Value(p);
  });
  add("players", [](Ctx& c, const Args& a) {
    const Value x = c.arg(a, 0);
    if (c.controller < 0) return Value(List{});
    if (x.is(w::any)) return Value(List{c.controller, 1 - c.controller});
    const int p = who(c, x);
    return Value(p < 0 ? List{} : List{p});
  });
  add("summons", [](Ctx& c, const Args& a) {
    const State& st = c.st();
    const Value whose = c.arg(a, 0), role = c.arg(a, 1);
    const int p = who(c, whose);
    List all, out;
    for (int z = 0; z < 20; ++z) standing(st, z, Value(), all);
    for (Value& x : all) {
      const Object* o = object(c, x);
      if (!isSummon(o)) continue;  // a plain card put beneath a summon
      if (p >= 0 && c.rules->controllerOf(c, o->id) != p) continue;
      if (role.is(w::main) ? o->place.role != Role::main
          : role.is(w::support) ? o->place.role != Role::support
                                : role.is(w::lesser) && !(o->lesser && *o->lesser))
        continue;
      out.push_back(std::move(x));
    }
    return Value(std::move(out));
  });
  add("cards", [](Ctx& c, const Args& a) {
    const auto at = pileOf(c.arg(a, 1));
    List out;
    if (at)
      for (const int p : playersIn(c.set(a, 0)))
        for (const Ref r : c.st().pile(*at, p))
          if (isCard(c.st().find(r))) out.push_back(r);
    return Value(std::move(out));
  });
  add("zones", [](Ctx& c, const Args& a) {
    const int p = who(c, c.arg(a, 0));
    const Value row = c.arg(a, 1), state = c.arg(a, 2);
    List out;
    for (int z = 0; z < 20; ++z) {
      if (p >= 0 && z / 10 != p) continue;
      if (!row.is(w::any) && !row.is(z % 10 >= 5 ? w::back : w::front)) continue;
      if (!state.is(w::any) && !c.st().zone(z).main != state.is(w::empty_)) continue;
      out.push_back(Ref::zone(z));
    }
    return Value(std::move(out));
  });
  add("adjacent", [](Ctx& c, const Args& a) {
    const List xs = c.set(a, 0);
    List all, out;
    for (const Value& x : xs) {
      const Object* o = object(c, x);
      if (const int z = zoneNumber(x); z >= 0)
        for (const int k : c.rules->neighbours(z)) all.push_back(Ref::zone(k));
      else if (onBoard(o))
        for (const int k : c.rules->neighbours(o->place.zone.number())) standing(c.st(), k, Value(), all);
    }
    for (Value& x : unique(std::move(all)))
      if (!includes(xs, x)) out.push_back(std::move(x));
    return Value(std::move(out));
  });
  add("zoneOf", [](Ctx& c, const Args& a) {
    List out;
    for (const Value& x : c.set(a, 0)) {
      const Object* o = object(c, x);
      if (zoneNumber(x) >= 0)
        out.push_back(x);
      else if (onBoard(o))
        out.push_back(o->place.zone);
    }
    return Value(unique(std::move(out)));
  });
  add("summonsIn", [](Ctx& c, const Args& a) {
    const Value role = c.arg(a, 1);
    List out;
    for (const Value& x : c.set(a, 0))
      if (const int z = zoneNumber(x); z >= 0) standing(c.st(), z, role, out);
    return Value(std::move(out));
  });
  add("summonedOnTopOf", [](Ctx& c, const Args& a) {
    List out;
    for (const Value& x : c.set(a, 0)) {
      if (!x.ref()) continue;
      const Event* e = c.rules->lastMove(*x.ref(), [](const Record& m) {
        const auto place = [&](Text k) { return get(*get(m, k)->record(), w::at)->is(w::board); };
        return !place(w::from) && place(w::to);
      });
      if (const Value* over = e ? field(*e, w::over) : nullptr; over && truthy(*over)) out.push_back(*over);
    }
    return Value(std::move(out));
  });
  add("closestZones", [](Ctx& c, const Args& a) {
    const List from = c.set(a, 0);
    const Value x = from.empty() ? Value() : from[0];
    const Object* o = object(c, x);
    const int z = zoneNumber(x) >= 0 ? zoneNumber(x) : onBoard(o) ? o->place.zone.number() : -1;
    if (z < 0) return Value(List{});
    List out;
    int best = 99;
    for (const Value& y : c.set(a, 1)) {
      const int k = zoneNumber(y);
      if (k < 0) continue;
      const int d = Rules::distance(z, k);
      if (d < best) out.clear();
      best = std::min(best, d);
      if (d == best) out.push_back(y);
    }
    return Value(std::move(out));
  });
  add("nthOldest", [](Ctx& c, const Args& a) {
    const List xs = c.rules->byAge(unique(c.set(a, 0)));
    const double n = std::floor(c.num(a, 1));
    return Value(n >= 1 && n <= static_cast<double>(xs.size()) ? List{xs[static_cast<std::size_t>(n) - 1]} : List{});
  });
  add("stackObjects", [](Ctx& c, const Args& a) {
    const Value kind = c.arg(a, 0);
    List out;
    for (const Ref r : c.st().stack()) {
      const Object& o = c.st().object(r);
      const Text is = o.type == Type::card || o.copy  ? w::spell
                      : o.type == Type::ability       ? w::ability
                      : o.type == Type::trigger       ? w::trigger
                                                      : w::attack;
      if (kind.is(w::any) || kind.is(is)) out.push_back(r);
    }
    return Value(std::move(out));
  });
  add("targetsOf", [](Ctx& c, const Args& a) {
    List out;
    for (const Value& x : c.set(a, 0)) {
      const Object* o = object(c, x);
      if (!o || !o->stackInfo || !o->stackInfo->decl) continue;
      for (const Value& l : *o->stackInfo->decl->list())
        for (const Value& t : asSet(l)) out.push_back(t);
    }
    return Value(unique(std::move(out)));
  });
  // ---- the event a trigger matched
  add("eventObj", [](Ctx& c, const Args& a) {
    const Text k = c.arg(a, 0).is(w::source) ? w::source : w::what;
    List out;
    const auto one = [&](const Event& e) {
      if (const Value* x = e ? field(e, k) : nullptr; x && !x->isNull()) out.push_back(*x);
    };
    if (c.run->events.empty())
      one(c.run->event);
    else
      for (const Event& e : c.run->events) one(e);
    return Value(unique(std::move(out)));
  });
  add("eventSpell", [](Ctx& c, const Args&) {
    const Value* p = c.run->event ? field(c.run->event, w::parent) : nullptr;
    while (p && !p->isNull()) {
      const Event* f = bySeq(c.st(), static_cast<int>(num(*p)));
      if (!f) break;
      if (field(*f, w::type)->is(w::resolving)) {
        const Value* x = field(*f, w::what);
        return Value(object(c, *x) ? List{*x} : List{});
      }
      p = field(*f, w::parent);
    }
    return Value(List{});
  });
  add("drawnByThis", [](Ctx& c, const Args&) { return Value(c.job ? c.job->drawn : List{}); });

  // ---- fusions: the objects moved as materials for the cast that made each summon; the card of a summon, ability or trigger
  add("materialsOf", [](Ctx& c, const Args& a) {
    List out;
    for (const Value& x : c.set(a, 0)) {
      const Object* o = object(c, x);
      const Event* cast = o && o->cast ? bySeq(c.st(), *o->cast) : nullptr;
      if (!cast || !isMove(*cast)) continue;
      const Value* j = field(*cast, w::job);
      const Value job = j && !j->isNull() ? *j : o->castJob ? Value(*o->castJob) : Value();
      if (job.isNull()) continue;
      for (const Event& e : c.st().events()) {
        const Value *as = field(e, w::as), *of = field(e, w::job), *pays = field(e, w::pays);
        if (isMove(e) && as && as->is(w::material) && of && same(*of, job) && pays && same(*pays, *field(*cast, w::what)))
          out.push_back(*field(e, w::what));
      }
    }
    return Value(std::move(out));
  });
  add("cardOf", [](Ctx& c, const Args& a) {
    List out;
    for (const Value& x : c.set(a, 0)) {
      const Object* ab = object(c, x);
      const Value id = ab && (ab->type == Type::ability || ab->type == Type::trigger)
                           ? (ab->source ? Value::of(*ab->source) : Value())
                           : x;
      const Object* o = object(c, id);
      if (!o) continue;
      if (o->cardId && (isCard(o) || (isSummon(o) && !(o->lesser && *o->lesser)))) {
        out.push_back(o->id);
        continue;
      }
      const Event* cast = isSummon(o) && o->cast ? bySeq(c.st(), *o->cast) : nullptr;
      if (cast && isMove(*cast) && isCard(object(c, *field(*cast, w::what)))) out.push_back(*field(*cast, w::what));
    }
    return Value(unique(std::move(out)));
  });
}

}  // namespace tpw
