// passives.cpp - the passive nodes (js/engine/stats.js): each gives a map; the game dictionary folds it in while the passive works.
#include <algorithm>
#include <cmath>

#include "rules/rules.hpp"

namespace tpw {
namespace {

// The context and arguments of a passive statement, kept as long as its map lives
struct Kept {
  mutable Ctx ctx;
  std::vector<Value> args;
  Kept(const Ctx& c, const Args& a) : ctx(c) {
    for (std::size_t i = 0; i < a.size(); ++i) args.push_back(a.raw(i));
  }
  List set(std::size_t i) const { return i < args.size() ? asSet(ctx.eval(args[i])) : List{}; }
  Value value(std::size_t i) const { return i < args.size() ? ctx.eval(args[i]) : Value(); }
};
using KeptPtr = std::shared_ptr<const Kept>;

Value entry(Text name, std::shared_ptr<const MapFunction> fn, std::function<List()> held) {
  auto e = std::make_shared<MapEntry>();
  e->name = name;
  e->fn = std::move(fn);
  e->held = std::move(held);
  return std::shared_ptr<const Boxed>(std::move(e));
}

// buff, setStat: per object, like a map on power or HP
struct StatPassive : MapFunction {
  KeptPtr k;
  bool power, set;
  StatPassive(KeptPtr k_, bool power_, bool set_) : k(std::move(k_)), power(power_), set(set_) {}
  Value call(Ctx& c, const Args& a, const Previous& previous) const override {
    const List xs = c.set(a, 0), held = k->set(0);
    double sum = 0;
    for (const Value& x : xs) {
      const Value before = previous(c, Args(&x, 1, true));
      if (includes(held, x) && c.rules->hasStat(x.asRef(), power))
        sum += std::floor((set ? 0 : num(before)) + num(k->value(2)));
      else
        sum += num(before);
    }
    return sum;
  }
};
template <bool Set>
Value statPassive(Ctx& c, const Args& a) {
  const Value stat = c.arg(a, 1);
  if (!stat.is(w::power) && !stat.is(w::hp)) return 0;
  const bool power = stat.is(w::power);
  auto k = std::make_shared<const Kept>(c, a);
  return entry(power ? w::power : w::maxHp, std::make_shared<StatPassive>(k, power, Set), [k] { return k->set(0); });
}

// passiveMap(what, name, to)
// is one of these things what the call is about (its first argument)? held may change while an argument is worked out: a copy then
bool touches(const List& held, Ctx& c, const Args& a) {
  const auto in = [](const List& xs, const Value& v) {
    const List* l = v.list();
    return l ? std::any_of(l->begin(), l->end(), [&](const Value& x) { return includes(xs, x); }) : !v.isNull() && !v.is(Text{}) && includes(xs, v);
  };
  if (a.quoted()) return in(held, a.raw(0));
  const List xs = held;
  return in(xs, c.arg(a, 0));
}

struct PassiveMap : MapFunction {
  KeptPtr k;
  Text name;
  mutable bool read = false;  // "what" is read once per version of the state
  mutable std::uint64_t version = 0;
  mutable List what;
  PassiveMap(KeptPtr k_, Text n) : k(std::move(k_)), name(n) {}
  const List& held() const {
    const std::uint64_t now = k->ctx.st().version();
    if (!read || version != now) {
      read = true;
      version = now;
      List l = k->set(0);
      what = std::move(l);
    }
    return what;
  }
  Value call(Ctx& c, const Args& a, const Previous& previous) const override {
    if (!a.size()) return previous(c, a);
    if (!touches(held(), c, a)) return previous(c, a);
    Ctx in = k->ctx;
    Thunk before{&c, &a, previous, false, {}};
    const CallArgs args{&c, &a, &c.rules->pool.argNames(name)};
    in.previous = &before;
    in.callArgs = &args;
    in.chooser = c.chooser;
    return in.eval(k->args.size() > 2 ? k->args[2] : Value());
  }
};

// rename, cantAttack, survivesLethal, attacksDirectly: one answer for the things it is about
struct OnePassive : MapFunction {
  KeptPtr k;
  bool renames;
  Value answer;
  OnePassive(KeptPtr k_, bool r, Value v) : k(std::move(k_)), renames(r), answer(std::move(v)) {}
  Value call(Ctx& c, const Args& a, const Previous& previous) const override {
    const List xs = c.set(a, 0);
    if (xs.empty() || !includes(k->set(0), xs[0])) return previous(c, a);
    return renames ? k->value(1) : answer;
  }
};
Value onePassive(Ctx& c, const Args& a, Text name, bool renames, Value answer) {
  auto k = std::make_shared<const Kept>(c, a);
  return entry(name, std::make_shared<OnePassive>(k, renames, std::move(answer)), [k] { return k->set(0); });
}

// replaceSpell(what, spell, with ..)
struct ReplacePassive : MapFunction {
  KeptPtr k;
  Value spell;
  ReplacePassive(KeptPtr k_, Value s) : k(std::move(k_)), spell(std::move(s)) {}
  Value call(Ctx& c, const Args& a, const Previous& previous) const override {
    if (!same(c.arg(a, 1), spell)) return previous(c, a);
    const List xs = c.set(a, 0);
    if (xs.empty() || !includes(k->set(0), xs[0])) return previous(c, a);
    auto r = std::make_shared<Replacement>();
    r->effect.assign(k->args.begin() + std::min<std::ptrdiff_t>(2, std::ssize(k->args)), k->args.end());
    return std::shared_ptr<const Boxed>(std::move(r));
  }
};

}  // namespace

void passiveNodes(const Adder& add) {
  add("buff", statPassive<false>);
  add("setStat", statPassive<true>);
  add("passiveMap", [](Ctx& c, const Args& a) {
    const Value name = c.arg(a, 1);
    if (!name.text() || !name.text()->n || *name.text() == w::v) return Value(0);
    auto k = std::make_shared<const Kept>(c, a);
    auto fn = std::make_shared<PassiveMap>(k, *name.text());
    return entry(*name.text(), fn, [fn] { return fn->held(); });
  });
  add("rename", [](Ctx& c, const Args& a) { return onePassive(c, a, w::name, true, {}); });
  add("cantAttack", [](Ctx& c, const Args& a) { return onePassive(c, a, w::canAttack, false, 0); });
  add("survivesLethal", [](Ctx& c, const Args& a) { return onePassive(c, a, w::diesAtLethal, false, 0); });
  add("attacksDirectly", [](Ctx& c, const Args& a) { return onePassive(c, a, w::attackIsDirect, false, 1); });
  add("replaceSpell", [](Ctx& c, const Args& a) {
    auto k = std::make_shared<const Kept>(c, a);
    return entry(w::spellEffect, std::make_shared<ReplacePassive>(k, c.arg(a, 1)), [k] { return k->set(0); });
  });
}

}  // namespace tpw
