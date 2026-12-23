// damage.cpp - damage, life and who dies (js/engine/damage.js). Damage is a status on a main summon, a zone with a bar or a
// player; deaths and losses are checked after a spell, not by the nodes.
#include "rules/common.hpp"

namespace tpw {

// a player, a main summon, or a zone while something gives it an HP bar
bool Rules::canTakeDamage(Ctx& c, const Value& x) {
  if (playerOf(x) >= 0) return true;
  if (!x.ref()) return false;
  if (zoneNumber(x) >= 0) return num(c.call(w::maxHp, {x})) > 0;
  return hasStat(*x.ref(), false);
}
int Rules::damageTo(Ctx& c, const Value& x, double n, Text mode) { return whole(num(c.call(w::damageTo, {List{x}, n, mode}))); }

// the HP of a thing now, for the log
Value Rules::hpLeft(const Ctx& c, const Value& x) {
  Ctx in = c;
  in.dict = live_;
  return playerOf(x) >= 0 ? in.call(w::life, {x}) : in.call(w::hp, {List{x}});
}

// non-lethal holds while the newest thing that changed its HP is non-lethal damage
bool Rules::held(const std::vector<Status>& l) const {
  const Status* top = nullptr;
  for (const Status& s : l)
    if (s.kind == StatusKind::damage || s.kind == StatusKind::life || s.kind == StatusKind::paid ||
        (s.kind == StatusKind::map && s.map->name == w::hp))
      if (!top || s.seq > top->seq) top = &s;
  return top && top->kind == StatusKind::damage && flagged(*top, w::nonLethal);
}

// main summons at HP -1 or less die together, again until none does; then who has lost: life -1 or less, or a draw from an empty
// deck
void Rules::check() {
  for (;;) {
    std::vector<Ref> dying;
    for (int z = 0; z < 20; ++z) {
      const Ref id = st.zone(z).main;
      if (!id) continue;
      Ctx c = context();
      if (num(c.call(w::hp, {id})) <= -1 && !held(st.object(id).statuses) && truthy(c.call(w::diesAtLethal, {id})))
        dying.push_back(id);
    }
    if (dying.empty()) break;
    Ctx c = context();
    moveAll(c, dying, w::gy, w::rule, w::dies);
  }
  if (!st.game().result) {
    bool dead[2], lost[2];
    for (int p = 0; p < 2; ++p) {
      dead[p] = life(p) <= -1 && !held(st.player(p).statuses);
      lost[p] = dead[p] || st.player(p).deckOut;
    }
    if (lost[0] || lost[1])
      decide(lost[0] && lost[1] ? Maybe<int>::null() : Maybe<int>(lost[0] ? 1 : 0),
             (!lost[0] || dead[0]) && (!lost[1] || dead[1]) ? w::life : w::deck);
  }
  for (int p = 0; p < 2; ++p)
    if (st.player(p).deckOut) st.editPlayer(p).deckOut = false;
}

namespace {

// called right after each damage a thing deals, also when it was 0
void dealt(Ctx& c, const Value& x, double n) {
  if (!c.self.isNull()) c.call(w::whenDamageDealt, {List{c.self}, List{x}, n});
}

Value dealDamage(Ctx& c, const Args& a) {
  Rules& r = *c.rules;
  const Node node = c.node.list();
  const double n = std::max(0.0, std::floor(c.num(a, 1)));
  const Value mode = c.arg(a, 2);
  std::vector<Text> flags;
  for (const Value& x : mode.list()                      ? *mode.list()
                        : mode.is(w::temporaryNonLethal) ? List{w::temporary, w::nonLethal}
                                                         : List{mode})
    if (x.is(w::nonLethal) || x.is(w::temporary) || x.is(w::combat) || x.is(w::strikeBack)) flags.push_back(*x.text());
  const auto has = [&](Text f) { return std::find(flags.begin(), flags.end(), f) != flags.end(); };
  const List to = r.touch(c, c.set(a, 0));
  if (!to.empty() && std::none_of(to.begin(), to.end(), [&](const Value& x) { return r.canTakeDamage(c, x); }))
    r.foundNothing(c, w::damage, node, {});
  int k = 0;
  for (const Value& was : to) {
    Value x = was;
    if (n > 0 && r.canTakeDamage(c, was)) {  // something else may take it: asked once, so two such maps cannot send it to and fro
      const Value v = c.call(w::damageGoesTo, {List{was}, n});
      const Value y = v.list() ? (v.list()->empty() ? Value() : (*v.list())[0]) : v;
      if (!y.isNull() && !same(y, was) && r.canTakeDamage(c, y)) x = y;
    }
    if (!r.canTakeDamage(c, x)) continue;
    const int d = n > 0 ? std::max(0, r.damageTo(c, x, n, has(w::combat) ? w::combat : w::spell)) : 0;
    if (d <= 0) {
      dealt(c, x, 0);
      continue;
    }
    Status s;
    s.kind = StatusKind::damage;
    s.seq = r.nextSeq();
    s.amount = s.orig = static_cast<double>(d);
    s.flags = flags;
    s.source = asMaybe(sourceOf(c));
    s.player = c.controller;
    if (has(w::temporary)) s.until = w::turnEnd;
    r.editStatuses(x.asRef()).push_back(std::move(s));
    Record e{{w::type, w::damage},
             {w::what, x},
             {w::n, d},
             {w::source, sourceOf(c)},
             {w::player, c.controller},
             {w::flags, List(flags.begin(), flags.end())},
             {w::left, r.hpLeft(c, x)}};
    if (!same(x, was)) e.emplace_back(w::insteadOf, was);
    const Event done = r.emit(std::move(e));
    dealt(c, x, d);
    r.lost(done);
    k = 1;
  }
  return k;
}

// the newest damage goes first; one that is removed in part keeps what it was
Value removeDamage(Ctx& c, const Args& a) {
  Rules& r = *c.rules;
  const double n = std::floor(c.num(a, 1));
  if (n <= 0) return 0;
  int k = 0;
  for (const Value& x : r.touch(c, c.set(a, 0))) {
    if (!r.canTakeDamage(c, x)) continue;
    const auto& now = *r.statusesOf(x.asRef());
    if (std::none_of(now.begin(), now.end(), [](const Status& s) { return s.kind == StatusKind::damage; })) continue;
    auto& l = r.editStatuses(x.asRef());
    double left = n;
    for (std::size_t i = l.size(); i-- > 0 && left > 0;) {
      if (l[i].kind != StatusKind::damage) continue;
      const double cut = std::min(left, *l[i].amount);
      l[i].amount.value -= cut;
      left -= cut;
      if (*l[i].amount == 0) l.erase(l.begin() + static_cast<std::ptrdiff_t>(i));
    }
    r.emit({{w::type, w::healed}, {w::what, x}, {w::n, n - left}, {w::source, sourceOf(c)}});
    k = 1;
  }
  return k;
}

template <bool Gain>
Value lifeAction(Ctx& c, const Args& a) {
  Rules& r = *c.rules;
  const double n = std::floor(c.num(a, 1));
  if (n <= 0) return 0;
  const List ps = r.touch(c, playersIn(c.set(a, 0)));
  for (const Value& p : ps) {
    Status s;
    s.kind = Gain ? StatusKind::life : StatusKind::paid;
    s.seq = r.nextSeq();
    s.amount = n;
    s.source = asMaybe(sourceOf(c));
    r.editStatuses(p.asRef()).push_back(std::move(s));
    r.emit({{w::type, Gain ? w::life : w::paid}, {w::what, p}, {w::n, n}, {w::source, sourceOf(c)}, {w::left, r.hpLeft(c, p)}});
    if (Gain) c.call(w::whenLifeGained, {List{p}, n});
  }
  return ps.empty() ? 0 : 1;
}

}  // namespace

void damageNodes(const Adder& add) {
  add("dealDamage", dealDamage);
  add("removeDamage", removeDamage);
  add("gainLife", lifeAction<true>);
  add("payLife", lifeAction<false>);
  // damage to stack objects: attacks and role spells have no HP
  add("damageStack", [](Ctx& c, const Args& a) {
    Rules& r = *c.rules;
    const double n = std::floor(c.num(a, 1));
    if (n <= 0) return Value(0);
    List xs;
    for (const Value& x : c.set(a, 0))
      if (const Object* o = objectOf(c, x); o && o->place.at == At::stack && !Rules::noStackHp(*o)) xs.push_back(x);
    int k = 0;
    for (const Value& x : r.touch(c, xs)) {
      const int d = r.damageTo(c, x, n, w::spell);
      if (d <= 0) continue;
      Status s;
      s.kind = StatusKind::stackDamage;
      s.seq = r.nextSeq();
      s.amount = static_cast<double>(d);
      s.source = asMaybe(sourceOf(c));
      r.editStatuses(*x.ref()).push_back(std::move(s));
      r.emit({{w::type, w::stackHit}, {w::what, x}, {w::n, d}, {w::source, sourceOf(c)}});
      k = 1;
    }
    return Value(k);
  });
}

}  // namespace tpw
