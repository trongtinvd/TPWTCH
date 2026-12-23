// history.cpp - what happened, read from the events: never kept on the objects.
#include <algorithm>

#include "rules/rules.hpp"

namespace tpw {
namespace {

const Value kNull;
const Value& field(const Record& e, Text k) {
  const Value* v = get(e, k);
  return v ? *v : kNull;
}
bool at(const Record& e, Text side, Text place) {  // side: from / to
  const Record* p = field(e, side).record();
  return p && field(*p, w::at).is(place);
}
bool isMove(const Record& e) { return field(e, w::type).is(w::move); }
bool arrival(const Record& e, const Value& id) {
  return isMove(e) && same(field(e, w::what), id) && at(e, w::to, w::board) && !at(e, w::from, w::board);
}
bool turnStart(const Record& e) { return field(e, w::type).is(w::step) && field(e, w::step).is(w::start); }

// how much one event adds for player p
double amount(const State& st, const Record& e, Text kind, int p) {
  const Value& type = field(e, w::type);
  const auto mine = [&] {  // the thing the event is about is owned by p
    const Object* o = st.find(field(e, w::what).asRef());
    return o && o->owner == p;
  };
  const auto thing = [&] {
    const Object* o = st.find(field(e, w::what).asRef());
    return o && (o->type == Type::card || o->type == Type::summon);
  };
  const auto by = [&](Text t) { return type.is(t) && playerOf(field(e, w::what)) == p ? num(field(e, w::n)) : 0.0; };
  const bool move = type.is(w::move);
  const auto moved = [&](Text as) { return move && field(e, w::as).is(as) && mine() ? 1.0 : 0.0; };
  const bool here = playerOf(field(e, w::player)) == p;
  switch (kind.n) {
    case w::n_draws:
      return moved(w::draw);
    case w::n_mills:
      return moved(w::mill);
    case w::n_discards:
      return moved(w::discard);
    case w::n_attacks:
      return moved(w::attack);
    case w::n_addedFromDeck:
      return move && at(e, w::from, w::deck) && at(e, w::to, w::hand) && !field(e, w::as).is(w::draw) &&
             !field(e, w::as).is(w::deal) && mine();
    case w::n_casts:
      return type.is(w::cast) && here;
    case w::n_summons:
      return move && !at(e, w::from, w::board) && at(e, w::to, w::board) && here;
    case w::n_mainSummons:
      return move && !at(e, w::from, w::board) && at(e, w::to, w::board) &&
             field(*field(e, w::to).record(), w::role).is(w::main) && here;
    case w::n_deaths:
      return move && at(e, w::from, w::board) && at(e, w::to, w::gy) && mine();
    case w::n_unitDeaths:
      return move && at(e, w::from, w::board) && at(e, w::to, w::gy) && mine() && truthy(field(e, w::summon)) &&
             field(e, w::kind).is(w::unit);
    case w::n_toGy:
      return move && at(e, w::to, w::gy) && !at(e, w::from, w::gy) && thing() && mine();
    case w::n_moves:
      return move && thing() && mine();
    case w::n_damageDealt:
      return type.is(w::damage) && here ? num(field(e, w::n)) : 0;
    case w::n_damageTaken:
      return by(w::damage);
    case w::n_lifeGained:
      return by(w::life);
    case w::n_lifePaid:
      return by(w::paid);
    case w::n_lifeLost:
      return by(w::damage) + by(w::paid);
    default:
      return 0;
  }
}

// the events to read, newest first: the history, and before it the move a trigger is matched against when it is not in there yet
template <class F>
void newestFirst(Ctx& c, F f) {
  const auto& ev = c.st().events();
  const Event& now = c.run->event;
  if (now && isMove(*now) &&
      std::none_of(ev.rbegin(), ev.rend(), [&](const Event& e) { return same(field(*e, w::seq), field(*now, w::seq)); }))
    if (f(*now, ev.size())) return;
  for (std::size_t i = ev.size(); i-- > 0;)
    if (f(*ev[i], i)) return;
}
Value firstOf(Ctx& c, const Args& a) {
  const Value v = c.arg(a, 0);
  if (const List* l = v.list()) return l->empty() ? Value() : (*l)[0];
  return v;
}
// every object is a card on the stack whose latest move there says so
Value castHow(Ctx& c, const Args& a, Text how) {
  const List xs = c.set(a, 0);
  if (xs.empty()) return 0;
  for (const Value& x : xs) {
    const Object* o = x.ref() ? c.st().find(*x.ref()) : nullptr;
    if (!o || o->type != Type::card || o->place.at != At::stack) return 0;
    const Event* e = c.rules->lastMove(o->id, [](const Record& m) { return at(m, w::to, w::stack); });
    if (!e || !truthy(field(**e, how))) return 0;
  }
  return 1;
}

}  // namespace

void historyNodes(const Adder& add) {
  add("history", [](Ctx& c, const Args& a) {
    const List xs = c.set(a, 0);
    std::vector<int> ps;
    for (const Value& x : xs)
      if (const int p = playerOf(x); p >= 0 && std::find(ps.begin(), ps.end(), p) == ps.end()) ps.push_back(p);
    const Value kind = c.arg(a, 1);
    const bool turn = c.arg(a, 2).is(w::turn);
    if (!kind.text() || ps.empty()) return Value(0);
    double n = 0;
    const auto& ev = c.st().events();
    for (std::size_t i = ev.size(); i-- > 0;) {
      for (const int p : ps) n += amount(c.st(), *ev[i], *kind.text(), p);
      if (turn && turnStart(*ev[i])) break;
    }
    return Value(n);
  });
  // how the latest move was made; a death by the rule: by what dealt the damage it died of
  add("howMoved", [](Ctx& c, const Args& a) {
    const Value id = firstOf(c, a);
    Value out = Text{};
    if (id.isNull()) return out;
    bool dead = false;
    newestFirst(c, [&](const Record& e, std::size_t) {
      if (!dead) {
        if (!isMove(e) || !same(field(e, w::what), id)) return false;
        if (const Value& by = field(e, w::by); truthy(by)) out = by;
        dead = field(e, w::as).is(w::dies);
        return !dead;
      }
      if (arrival(e, id)) return true;
      if (!field(e, w::type).is(w::damage) || !same(field(e, w::what), id)) return false;
      out = includes(asSet(field(e, w::flags)), w::combat) ? w::combat : w::effect;
      return true;
    });
    return out;
  });
  add("wasDrawn", [](Ctx& c, const Args& a) {
    const List xs = c.set(a, 0);
    if (xs.empty()) return Value(0);
    for (const Value& x : xs) {
      bool drawn = false;
      newestFirst(c, [&](const Record& e, std::size_t) {
        if (!isMove(e) || !same(field(e, w::what), x)) return false;
        drawn = field(e, w::as).is(w::draw);
        return true;
      });
      if (!drawn) return Value(0);
    }
    return Value(1);
  });
  add("enteredFrom", [](Ctx& c, const Args& a) {
    const Value id = firstOf(c, a);
    Value out = Text{};
    if (!id.isNull())
      newestFirst(c, [&](const Record& e, std::size_t) {
        if (!arrival(e, id)) return false;
        out = field(*field(e, w::from).record(), w::at);
        return true;
      });
    return out;
  });
  add("castAsTrigger", [](Ctx& c, const Args& a) { return castHow(c, a, w::trigger); });
  add("castWithoutCost", [](Ctx& c, const Args& a) { return castHow(c, a, w::noCost); });
  add("declaredThisTurn", [](Ctx& c, const Args& a) {
    const Value v = c.arg(a, 0);
    const List ids = v.list() ? *v.list() : List{v};
    const auto& ev = c.st().events();
    for (std::size_t i = ev.size(); i-- > 0;) {
      if (turnStart(*ev[i])) break;
      if (field(*ev[i], w::type).is(w::declared) && includes(ids, field(*ev[i], w::source))) return field(*ev[i], w::name);
    }
    return Value(Text{});
  });
  add("roleSpellCount", [](Ctx& c, const Args& a) {
    const List ps = c.set(a, 0);
    const Value role = c.arg(a, 1), when = c.arg(a, 2);
    int n = 0;
    const auto& ev = c.st().events();
    for (std::size_t i = ev.size(); i-- > 0;) {
      const Record& e = *ev[i];
      if (turnStart(e)) break;
      n += field(e, w::type).is(w::roleSpell) && includes(ps, field(e, w::player)) && same(field(e, w::role), role) &&
           same(field(e, w::when), when);
    }
    return Value(n);
  });
}

}  // namespace tpw
