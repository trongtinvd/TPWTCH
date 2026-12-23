// values.cpp - the nodes that say something about things (js/engine/nodes/board.js, extra.js, fusion.js, damage.js, stack.js), and
// the base meaning of the rules that only answer.
#include <algorithm>
#include <cmath>

#include "rules/rules.hpp"

namespace tpw {
namespace {

const Object* object(Ctx& c, const Value& x) { return x.ref() ? c.st().find(*x.ref()) : nullptr; }
bool isSummon(const Object* o) { return o && o->type == Type::summon; }
bool isCard(const Object* o) { return o && o->type == Type::card; }
bool onBoard(const Object* o) { return o && o->place.at == At::board; }
bool isKind(const Object* o, Text k) { return isSummon(o) && o->printed && o->printed->kind && *o->printed->kind == k; }
double total(const std::vector<Status>& list, StatusKind k) {
  double n = 0;
  for (const Status& s : list)
    if (s.kind == k && s.amount) n += *s.amount;
  return n;
}
Text wordOf(At at) {
  constexpr Text words[] = {w::none, w::board, w::stack, w::hand, w::deck, w::extra, w::gy, w::exile};
  return words[static_cast<int>(at)];
}
bool flagged(const Status& s, Text f) {
  return s.flags && std::find(s.flags->begin(), s.flags->end(), f) != s.flags->end();
}
// 1 when there are some and the test holds for every one
template <class F>
Value every(Ctx& c, const Args& a, F test) {
  const List xs = c.set(a, 0);
  if (xs.empty()) return 0;
  for (const Value& x : xs)
    if (!test(object(c, x), x)) return 0;
  return 1;
}
template <class F>
Value sum(Ctx& c, const Args& a, F f) {
  double n = 0;
  for (const Value& x : c.set(a, 0)) n += f(x);
  return n;
}
// the statuses of a player or an object; a zone has no counters
const std::vector<Status>* holder(Ctx& c, const Value& x) {
  const Ref r = x.asRef();
  return r.kind() == Ref::Kind::zone ? nullptr : c.rules->statusesOf(r);
}
const std::vector<Status> kNone;

// base power / HP: as printed, plus the +1/+1 counters on it
Value baseStat(Ctx& c, const Args& a, bool power) {
  return sum(c, a, [&](const Value& x) {
    const Object* o = object(c, x);
    if (!o || !c.rules->hasStat(o->id, power)) return 0.0;
    const Maybe<double>& p = power ? o->printed->power : o->printed->hp;
    double n = p ? *p : 0;
    for (const Status& s : o->statuses)
      if (s.kind == StatusKind::counter && s.name && *s.name == w::plusOne) n += *s.amount;
    return n;
  });
}
// the zone a thing stands in; an attack on the stack: where its attacker stands, or stood
int zoneOf(Ctx& c, const Args& a) {
  const List xs = c.set(a, 0);
  if (xs.empty()) return -1;
  if (const Ref* r = xs[0].ref(); r && r->kind() == Ref::Kind::zone) return r->number();
  const Object* o = object(c, xs[0]);
  if (o && o->type == Type::attack) {
    const Object* src = o->source ? c.st().find(*o->source) : nullptr;
    if (!onBoard(src) || src->place.role != Role::main)
      return o->stackInfo && o->stackInfo->zone && *o->stackInfo->zone ? o->stackInfo->zone->number() : -1;
    o = src;
  }
  return onBoard(o) ? o->place.zone.number() : -1;
}
std::string lower(std::string s) {
  for (char& ch : s)
    if (ch >= 'A' && ch <= 'Z') ch = static_cast<char>(ch - 'A' + 'a');
  return s;
}
// the types of a thing now, through the maps, in small letters, never "summoned"
std::vector<std::string> typesNow(Ctx& c, const Value& x) {
  std::vector<std::string> out;
  const Value v = c.call(w::typesOf, {List{x}});
  if (!truthy(v)) return out;
  const List l = v.list() ? *v.list() : List{v};
  for (const Value& t : l)
    if (std::string s = lower(jsText(t, c.rules->texts)); !s.empty() && s != "summoned") out.push_back(std::move(s));
  return out;
}
template <class T>
bool has(const std::vector<T>& l, const T& x) {
  return std::find(l.begin(), l.end(), x) != l.end();
}
double baseStackHp(Ctx& c, const Object& o) {
  if (o.type == Type::attack || (o.role && o.role->n)) return 0;
  if (o.type == Type::card) return c.rules->cardOf(o)->spellHp;
  const Spell* s = o.spell ? c.rules->pool.spell(*o.spell) : nullptr;
  if (o.copy) return s ? s->card->spellHp : 0;  // a copy of a card's spell
  return s ? s->hp : 0;
}
bool holdsText(const Value& v, Text t) {
  if (v.is(t)) return true;
  const List* l = v.list();
  return l && std::any_of(l->begin(), l->end(), [&](const Value& x) { return holdsText(x, t); });
}
bool mentions(const Spell& s, Text t) {
  const auto in = [&](const Value& v) { return holdsText(v, t); };
  return s.role == t || in(s.cond) || in(s.when) || std::any_of(s.cost.begin(), s.cost.end(), in) ||
         std::any_of(s.effect.begin(), s.effect.end(), in) ||
         std::any_of(s.params.begin(), s.params.end(), [&](const Param& p) { return in(p.value); });
}
Value fixed1(Ctx&, const Args&) { return 1; }
Value fixed0(Ctx&, const Args&) { return 0; }
Value first(Ctx& c, const Args& a) { return c.arg(a, 0); }

}  // namespace

void valueNodes(const Adder& add) {
  add("power", [](Ctx& c, const Args& a) { return baseStat(c, a, true); });
  add("maxHp", [](Ctx& c, const Args& a) { return baseStat(c, a, false); });
  add("hp", [](Ctx& c, const Args& a) {
    return sum(c, a, [&](const Value& x) {
      const Ref r = x.ref() ? *x.ref() : Ref();
      if (!r || !c.rules->hasStat(r, false)) return 0.0;
      const double most = num(c.call(w::maxHp, {x}));
      if (r.kind() == Ref::Kind::zone && !(most > 0)) return 0.0;  // no bar until something gives it one
      return most - total(*c.rules->statusesOf(r), StatusKind::damage);
    });
  });
  add("life", [](Ctx& c, const Args& a) {
    List ps;
    for (const Value& x : unique(c.set(a, 0)))
      if (playerOf(x) >= 0) ps.push_back(x);
    ps = c.rules->touch(c, ps);
    return ps.empty() ? Value(0) : Value(c.rules->life(playerOf(ps[0])));
  });
  add("actionPoints", [](Ctx& c, const Args& a) {
    const auto& ap = c.st().actionPoints();
    if (!ap || !c.st().turn()) return Value(0);
    List ps;
    for (const Value& x : unique(c.set(a, 0)))
      if (playerOf(x) >= 0) ps.push_back(x);
    int n = 0;
    for (const Value& p : c.rules->touch(c, ps))
      for (const ActionPoint& x : (*ap)[static_cast<std::size_t>(playerOf(p))]) n += !x.spent;
    return Value(n);
  });
  add("count", [](Ctx& c, const Args& a) { return Value(static_cast<double>(unique(c.set(a, 0)).size())); });
  add("isSummon", [](Ctx& c, const Args& a) { return every(c, a, [](const Object* o, auto&) { return isSummon(o); }); });
  add("isLesser", [](Ctx& c, const Args& a) {
    return every(c, a, [](const Object* o, auto&) { return isSummon(o) && o->lesser && *o->lesser; });
  });
  add("isUnit", [](Ctx& c, const Args& a) { return every(c, a, [](const Object* o, auto&) { return isKind(o, w::unit); }); });
  add("isEnchantment",
      [](Ctx& c, const Args& a) { return every(c, a, [](const Object* o, auto&) { return isKind(o, w::enchantment); }); });
  add("isFrame", [](Ctx& c, const Args& a) {
    return every(c, a, [&](const Object* o, auto&) {
      return (isCard(o) || (isSummon(o) && !(o->lesser && *o->lesser))) && o->printed->frame && c.arg(a, 1).is(*o->printed->frame);
    });
  });
  add("isIn", [](Ctx& c, const Args& a) {
    return every(c, a, [&](const Object* o, auto&) { return o && c.arg(a, 1).is(wordOf(o->place.at)); });
  });
  add("isFaceDown", [](Ctx& c, const Args& a) { return every(c, a, [](const Object* o, auto&) { return o && o->place.down; }); });
  add("isRoleSpell",
      [](Ctx& c, const Args& a) { return every(c, a, [](const Object* o, auto&) { return o && o->role && o->role->n; }); });
  add("roleOf", [](Ctx& c, const Args& a) {
    const List xs = c.set(a, 0);
    const Object* o = xs.empty() ? nullptr : object(c, xs[0]);
    return Value(o && o->role ? *o->role : Text{});
  });
  add("row", [](Ctx& c, const Args& a) {
    const int z = zoneOf(c, a);
    return Value(z >= 0 && z % 10 >= 5 ? 1 : 0);
  });
  add("column", [](Ctx& c, const Args& a) {
    const int z = zoneOf(c, a);
    return Value(z >= 0 ? z % 5 : 0);
  });
  add("owner", [](Ctx& c, const Args& a) {
    const List xs = c.set(a, 0);
    if (xs.empty()) return Value();
    if (const Ref* r = xs[0].ref(); r && r->kind() == Ref::Kind::zone) return Value(r->number() / 10);
    const Object* o = object(c, xs[0]);
    return o ? Value(o->owner) : Value();
  });
  add("controller", [](Ctx& c, const Args& a) {
    const List xs = c.set(a, 0);
    if (xs.empty()) return Value();
    if (const Ref* r = xs[0].ref(); r && r->kind() == Ref::Kind::zone) return Value(r->number() / 10);
    const Object* o = object(c, xs[0]);
    return o ? Value(o->controller) : Value();
  });
  add("name", [](Ctx& c, const Args& a) {
    const List xs = c.set(a, 0);
    const Object* o = xs.empty() ? nullptr : object(c, xs[0]);
    return Value(o && o->printed ? o->printed->name : Text{});
  });
  add("lastPower", [](Ctx& c, const Args& a) {
    return sum(c, a, [&](const Value& x) {
      const Object* o = object(c, x);
      if (!isSummon(o) && !isCard(o)) return 0.0;
      if (onBoard(o)) return num(c.call(w::power, {x}));
      const Event* e = c.rules->lastMove(o->id, [](const Record& m) {
        const auto there = [&](Text k) { return get(*get(m, k)->record(), w::at)->is(w::board); };
        return there(w::from) && !there(w::to);
      });
      const Value* p = e ? get(**e, w::power) : nullptr;
      return p ? num(*p) : 0.0;
    });
  });
  // the printed stats of summons and of summon cards, wherever they are
  add("printedPower", [](Ctx& c, const Args& a) {
    return sum(c, a, [&](const Value& x) {
      const Object* o = object(c, x);
      if (isSummon(o)) return o->printed->power ? *o->printed->power : 0.0;
      const Card* k = isCard(o) ? c.rules->cardOf(*o) : nullptr;
      return k && !(k->frame == w::spell) && !(k->frame == w::summonEnchantment) ? k->summonPower : 0.0;
    });
  });
  add("printedHp", [](Ctx& c, const Args& a) {
    return sum(c, a, [&](const Value& x) {
      const Object* o = object(c, x);
      if (isSummon(o)) return o->printed->hp ? *o->printed->hp : 0.0;
      const Card* k = isCard(o) ? c.rules->cardOf(*o) : nullptr;
      return k && !(k->frame == w::spell) ? k->summonHp : 0.0;
    });
  });

  // ---- statuses
  add("counters", [](Ctx& c, const Args& a) {
    const Value k = c.arg(a, 1);
    const Text kind = truthy(k) ? c.rules->texts.of(jsText(k, c.rules->texts)) : Text{};
    return sum(c, a, [&](const Value& x) {
      double n = 0;
      if (const auto* l = holder(c, x))
        for (const Status& s : *l)
          if (s.kind == StatusKind::counter && s.name && *s.name == kind) n += *s.amount;
      return n;
    });
  });
  add("hasStatus", [](Ctx& c, const Args& a) {
    const Value k = c.arg(a, 1);
    constexpr Text words[] = {w::map, w::damage, w::counter, w::life, w::paid, w::revealed, w::stackDamage, w::bonus};
    for (const Value& x : c.set(a, 0))
      if (const auto* l = holder(c, x))
        for (const Status& s : *l)
          if (k.is(words[static_cast<int>(s.kind)]) && (!s.amount || *s.amount > 0)) return Value(1);
    return Value(0);
  });
  add("damageOn", [](Ctx& c, const Args& a) {
    const Value from = c.arg(a, 1), whose = c.arg(a, 2);
    return sum(c, a, [&](const Value& x) {
      double n = 0;
      const auto* l = holder(c, x);
      for (const Status& s : l ? *l : kNone) {
        if (s.kind != StatusKind::damage) continue;
        const bool combat = flagged(s, w::combat);
        if ((from.is(w::combat) && !combat) || (from.is(w::spell) && combat)) continue;
        const int by = s.player ? *s.player : -1;
        if ((whose.is(w::me) && by != c.controller) || (whose.is(w::foe) && by != 1 - c.controller)) continue;
        n += *s.amount;
      }
      return n;
    });
  });
  add("stackHp", [](Ctx& c, const Args& a) {
    return sum(c, a, [&](const Value& x) {
      const Object* o = object(c, x);
      if (!o || o->place.at != At::stack) return 0.0;
      return baseStackHp(c, *o) - total(o->statuses, StatusKind::stackDamage);
    });
  });
  add("stackPos", [](Ctx& c, const Args& a) {
    const List xs = c.set(a, 0);
    const Object* o = xs.empty() ? nullptr : object(c, xs[0]);
    return Value(o && o->place.at == At::stack ? c.rules->age(o->id) : -1);
  });
  add("canCastSlow", [](Ctx& c, const Args& a) {
    const auto& t = c.st().turn();
    const Value v = c.arg(a, 0);
    const Value p = v.list() ? (v.list()->empty() ? Value() : (*v.list())[0]) : v;
    if (!t || playerOf(p) < 0 || !t->player || playerOf(p) != *t->player || !t->step || !(*t->step == w::main) || t->windowKind ||
        !t->priority || *t->priority != playerOf(p))
      return Value(0);
    for (const Ref r : c.st().stack())
      if (!same(Value(r), c.self)) return Value(0);
    return Value(1);
  });

  // ---- types. In any case; the type tree counts: a Dog is a Mammal
  add("typesOf", [](Ctx& c, const Args& a) {
    List out;
    for (const Value& x : c.set(a, 0))
      if (const Object* o = object(c, x); o && o->printed)
        for (const Text t : o->printed->types) out.push_back(t);
    return Value(unique(std::move(out)));
  });
  add("hasType", [](Ctx& c, const Args& a) {
    const List xs = c.set(a, 0);
    Texts& texts = c.rules->texts;
    const std::string type = lower(jsText(c.arg(a, 1), texts));
    for (const Value& x : xs) {
      const Object* o = object(c, x);
      if (!o || !o->printed) return Value(0);
      if (type == "summoned" && isSummon(o)) continue;
      const Text id = o->cardId ? *o->cardId : o->sourceCard ? *o->sourceCard : Text{};
      const Card* k = c.rules->pool.card(id);
      const auto& list = k ? k->typeKeys : o->printed->types;
      if (std::any_of(list.begin(), list.end(), [&](Text t) { return lower(texts.str(t)) == type; })) continue;
      if (c.rules->mapped(c.dict, w::typesOf) && has(typesNow(c, x), type)) continue;  // a type a map gives it
      return Value(0);
    }
    return Value(xs.empty() ? 0 : 1);
  });
  add("sharesType", [](Ctx& c, const Args& a) {
    const List xs = c.set(a, 0);
    std::vector<std::string> other;
    for (const Value& y : c.set(a, 1))
      for (std::string& t : typesNow(c, y)) other.push_back(std::move(t));
    if (xs.empty()) return Value(0);
    for (const Value& x : xs) {
      const auto mine = typesNow(c, x);
      if (std::none_of(mine.begin(), mine.end(), [&](const std::string& t) { return has(other, t); })) return Value(0);
    }
    return Value(1);
  });
  // a text written anywhere in the spells of the card (not its own name, nor the descriptions)
  add("mentions", [](Ctx& c, const Args& a) {
    const Text t = c.rules->texts.of(jsText(c.arg(a, 1), c.rules->texts));
    for (const Value& x : c.set(a, 0)) {
      const Object* o = object(c, x);
      const Card* k = o ? c.rules->pool.card(o->cardId ? *o->cardId : o->sourceCard ? *o->sourceCard : Text{}) : nullptr;
      if (!k) continue;
      if (k->defaultSpell && mentions(*k->defaultSpell, t)) return Value(1);
      for (const auto& list : k->spells)
        for (const auto& s : list)
          if (mentions(*s, t)) return Value(1);
      if (holdsText(k->summonCondition, t)) return Value(1);
      for (const Slot& s : k->materials)
        if (holdsText(s.where, t)) return Value(1);
    }
    return Value(0);
  });
  add("declaredName", [](Ctx& c, const Args&) { return Value(c.rules->texts.of(c.job ? c.job->declared : "")); });

  // ---- the event a trigger matched: how much
  add("eventAmount", [](Ctx& c, const Args&) {
    const Event& e = c.run->event;
    if (!e) return Value(0);
    if (get(*e, w::type)->is(w::move)) return Value(1);
    const Value* n = get(*e, w::n);
    return Value(n && n->number() ? *n->number() : 0.0);
  });

  // ---- rules that only answer, before any map
  for (const char* rule : {"canArrive", "canStrikeBack", "canMove", "canBeTargeted", "canBeAffected", "canCast", "canActivate",
                           "canResolve", "canAttack", "diesAtLethal", "canUseSpells"})
    add(rule, fixed1);
  for (const char* rule : {"attackIsDirect", "whenDamageDealt", "whenLifeGained", "spellEffect"}) add(rule, fixed0);
  add("attackSpeed", [](Ctx&, const Args&) { return Value(w::none); });
  add("damageGoesTo", first);
  add("damageTo", [](Ctx& c, const Args& a) { return Value(c.num(a, 1)); });
  add("summonAs", [](Ctx& c, const Args& a) { return c.arg(a, 1); });
  add("controllerAfterCast", [](Ctx& c, const Args& a) { return c.arg(a, 1); });
  add("visibleTo", [](Ctx&, const Args&) { return Value(List{0, 1}); });
  add("canUseZone", [](Ctx&, const Args&) { return Value(true); });  // no status makes a zone unusable any more: only maps do
  add("rowFor", [](Ctx& c, const Args& a) { return Value(c.arg(a, 0).is(w::enchantment) ? w::back : w::front); });
  // a card of the extra deck sent to the hand or the deck goes to the extra deck; no other card goes there
  add("whereCardGoes", [](Ctx& c, const Args& a) {
    const Object* o = object(c, c.arg(a, 0));
    const Value to = c.arg(a, 1);
    const bool extra = o && o->printed && o->printed->frame && *o->printed->frame == w::extraDeckUnit;
    if (to.is(w::extra)) return extra ? Value(w::extra) : Value(0);
    return extra && (to.is(w::hand) || to.is(w::deckTop) || to.is(w::deckBottom)) ? Value(w::extra) : to;
  });
  // what a declared target stands for now: itself, or (a zone under a cloud) what lies there
  add("targetStandsFor", [](Ctx& c, const Args& a) {
    const Value x = c.arg(a, 0);
    const List from = c.set(a, 1);
    if (includes(from, x)) return Value(List{x});
    if (!x.ref() || x.ref()->kind() != Ref::Kind::zone) return Value(List{});
    const Zone& z = c.st().zone(x.ref()->number());
    if (z.main && includes(from, z.main)) return Value(List{z.main});
    for (const Ref s : z.supports)
      if (includes(from, s)) return Value(List{s});
    return Value(List{});
  });
}

}  // namespace tpw
