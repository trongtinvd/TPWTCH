// statuses.cpp - the nodes that put things on a card, a zone or a player: maps, counters, action points, control
// (js/engine/stats.js, nodes/extra.js, nodes/board.js).
#include "rules/common.hpp"

namespace tpw {
namespace {

// a map lies on each thing until its time comes. "to" is kept as written, with the parameters it may read
Value addMap(Ctx& c, const Args& a) {
  Rules& r = *c.rules;
  const Value name = c.arg(a, 1), until = c.arg(a, 3);
  if (!name.text() || !name.text()->n || name.is(w::v)) return 0;
  bool known = false;
  for (const Text t : {w::leaves, w::never, w::passingPut, w::turnEnd, w::myTurnEnd, w::foeTurnEnd}) known |= until.is(t);
  if (!known) return 0;
  const Object* runs = r.st.find(c.run->resolving);
  const Spell* s = runs ? r.spellOf(*runs) : nullptr;
  int n = 0;
  for (const Value& x : r.touch(c, c.set(a, 0))) {
    const Ref on = x.asRef();
    if (!on || !r.statusesOf(on)) continue;
    if (const Object* o = r.st.find(on); o && o->place.at == At::none) continue;
    MapInfo m;
    m.name = *name.text();
    m.to = a.raw(2);
    m.params = c.params ? *c.params : Record{};
    if (c.controller >= 0) m.controller = c.controller;
    if (s && s->name.n) m.spell = s->name;
    if (s && s->desc.n) m.desc = s->desc;
    m.keep = until.is(w::never);
    Status y;
    y.kind = StatusKind::map;
    y.source = asMaybe(c.self);
    y.until = r.untilOf(c, *until.text());
    if (c.secret) y.secret = r.newSecret(c, on, m.name, c.self.asRef(), s ? s->name : Text{});
    y.map = std::make_shared<const MapInfo>(std::move(m));
    y.seq = r.nextSeq();
    Record e{{w::type, w::map}, {w::on, x}, {w::map, name}, {w::until, *y.until}, {w::source, c.self}};
    if (y.secret) e.emplace_back(w::secret, c.secret->by);
    // the name of the spell, or of the card whose spell it is
    Value called;
    if (runs) {
      const Card* k = runs->spell ? nullptr : r.cardOf(*runs);
      if (s && s->name.n)
        called = s->name;
      else if (k && k->name.n)
        called = k->name;
    }
    e.emplace_back(w::spell, called);
    if (r.wording) e.emplace_back(w::text_, r.wording->expr(c.node, false, false));
    r.editStatuses(on).push_back(std::move(y));
    r.note(std::move(e));
    ++n;
  }
  return n ? 1 : 0;
}

// who has counters: players and objects
bool holdsCounters(Rules& r, const Value& x) {
  const Ref h = x.asRef();
  return h && h.kind() != Ref::Kind::zone && r.statusesOf(h);
}
Text counterName(Ctx& c, const Args& a) {
  const Value v = c.arg(a, 1);
  return truthy(v) ? c.rules->texts.of(jsText(v, c.rules->texts)) : Text{};
}
// the players of an argument an action may touch; none before the game has turns
List withPoints(Ctx& c, const Args& a) {
  if (!c.st().actionPoints() || !c.st().turn()) return {};
  return c.rules->touch(c, playersIn(c.set(a, 0)));
}

}  // namespace

void statusNodes(const Adder& add) {
  add("addMap", addMap);
  // a map on "controller"; the summon stays in its zone
  add("gainControl", [](Ctx& c, const Args& a) {
    Rules& r = *c.rules;
    const List ps = playersIn(c.set(a, 1));
    const Value until = c.arg(a, 2);
    if (ps.empty()) return Value(0);
    List ids;
    for (const Value& x : c.set(a, 0))
      if (const Object* o = objectOf(c, x);
          Rules::isSummon(o) && Rules::onBoard(o) && r.controllerOf(c, o->id) != playerOf(ps[0]))
        ids.push_back(x);
    if (ids.empty()) return Value(0);
    const std::vector<Value> args{ids, w::controller, List{w::v, ps[0]}, truthy(until) ? until : Value(w::leaves)};
    return addMap(c, Args(args.data(), args.size(), true));
  });
  add("loseThisSpell", [](Ctx& c, const Args&) { return Value(c.rules->loseThisSpell(c)); });

  add("addCounter", [](Ctx& c, const Args& a) {
    Rules& r = *c.rules;
    const Text name = counterName(c, a);
    const int n = wholeArg(c, a, 2);
    const Value u = a.has(3) ? c.arg(a, 3) : Value();
    const Text until =
        u.text() && !u.is(w::never) ? r.untilOf(c, *u.text()) : Text{};  // counters that end then are a status of their own
    if (!name.n || n <= 0) return Value(0);
    int k = 0;
    for (const Value& x : r.touch(c, c.set(a, 0))) {
      if (!holdsCounters(r, x)) continue;
      if (const Object* o = objectOf(c, x); o && o->place.at == At::none) continue;
      auto& l = r.editStatuses(x.asRef());
      const auto it = std::find_if(l.begin(), l.end(), [&](const Status& s) {
        return s.kind == StatusKind::counter && *s.name == name && (s.until ? *s.until : Text{}) == until;
      });
      if (it != l.end()) {
        it->amount.value += n;
      } else {
        Status s;
        s.kind = StatusKind::counter;
        s.name = name;
        s.amount = static_cast<double>(n);
        s.seq = r.nextSeq();
        if (until.n) s.until = until;
        l.push_back(std::move(s));
      }
      r.emit({{w::type, w::counter}, {w::what, x}, {w::name, name}, {w::n, n}, {w::source, sourceOf(c)}});
      k = 1;
    }
    return Value(k);
  });
  // the ones that end soonest are spent first
  add("removeCounter", [](Ctx& c, const Args& a) {
    Rules& r = *c.rules;
    const Text name = counterName(c, a);
    const int n = wholeArg(c, a, 2);
    if (n <= 0) return Value(0);
    int k = 0;
    for (const Value& x : r.touch(c, c.set(a, 0))) {
      if (!holdsCounters(r, x)) continue;
      const auto mine = [&](const Status& s) { return s.kind == StatusKind::counter && *s.name == name; };
      const auto& now = *r.statusesOf(x.asRef());
      if (std::none_of(now.begin(), now.end(), mine)) continue;
      auto& l = r.editStatuses(x.asRef());
      double left = n;
      for (const bool ends : {true, false})
        for (Status& s : l) {
          if (!mine(s) || (s.until && s.until->n) != ends) continue;
          const double cut = std::min(left, *s.amount);
          s.amount.value -= cut;
          left -= cut;
        }
      std::erase_if(l, [&](const Status& s) { return mine(s) && *s.amount == 0; });
      if (left == n) continue;
      r.note({{w::type, w::counter}, {w::what, x}, {w::name, name}, {w::n, left - n}, {w::source, c.self}});
      k = 1;
    }
    return Value(k);
  });

  add("gainAP", [](Ctx& c, const Args& a) {
    const int n = wholeArg(c, a, 1);
    const List ps = withPoints(c, a);
    if (n <= 0 || ps.empty()) return Value(0);
    for (const Value& p : ps)
      for (int i = 0; i < n; ++i) c.rules->gainAP(playerOf(p));
    return Value(1);
  });
  // a player with fewer than n spends none, and the cost is not paid
  add("spendAP", [](Ctx& c, const Args& a) {
    const int n = wholeArg(c, a, 1);
    const List ps = withPoints(c, a);
    if (n <= 0 || ps.empty()) return Value(0);
    for (const Value& p : ps)
      if (c.rules->unspentAP(playerOf(p)) < n) return Value(0);
    for (const Value& p : ps)
      for (int i = 0; i < n; ++i) c.rules->spendAP(playerOf(p), c.self.isNull() ? Value(w::effect) : c.self);
    return Value(1);
  });
  // the game is decided at once (the rest of the spell still runs); both players = a draw
  add("win", [](Ctx& c, const Args& a) {
    const List ps = c.rules->touch(c, playersIn(c.set(a, 0)));
    if (ps.empty() || c.st().game().result) return Value(0);
    c.rules->decide(ps.size() == 2 ? Maybe<int>::null() : Maybe<int>(playerOf(ps[0])), w::effect);
    return Value(1);
  });
}

}  // namespace tpw
