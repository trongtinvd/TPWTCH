// combat.cpp - attacks (js/engine/combat.js). An attack is a stack object with no HP. It goes down the attacker's column: the
// front and back zone of the foe, then the foe; what is more than a summon's HP goes on. Main units hit deal their power back at
// once.
#include "rules/common.hpp"

namespace tpw {

// a summon with no power never attacks; power 0 can
bool Rules::canAttack(Ref x) {
  if (!hasStat(x, true)) return false;
  Ctx c = context();
  return truthy(c.call(w::canAttack, {x}));
}

void Rules::declareAttack(Ref id) {
  const int p = controllerOf(id);
  const Ref zone = st.object(id).place.zone;
  Ctx c = context(p);
  const Ref k = addAbility(c, id, Maybe<int>::null(), p, Type::attack, {}, {});
  StackInfo info;
  info.zone = zone;
  st.editObject(k).stackInfo = std::make_shared<const StackInfo>(std::move(info));
  emit({{w::type, w::attack}, {w::what, id}, {w::attack, k}, {w::player, p}});
}

void Rules::resolveAttack(const Object& attack) {
  const Ref source = *attack.source;
  const bool here = isMain(st.find(source));  // it hits from where it stands, or stood
  if (here) {
    StackInfo info = *attack.stackInfo;
    info.zone = st.object(source).place.zone;
    st.editObject(attack.id).stackInfo = std::make_shared<const StackInfo>(std::move(info));
  }
  const int from = (here ? st.object(source).place.zone : *attack.stackInfo->zone).number(), foe = 1 - attack.controller;
  const auto value = [&](Text what, Ref x) {
    Ctx c = context();
    return num(c.call(what, {x}));
  };
  const auto hit = [&](const Value& what, double n, List flags, int by, Ref self) {
    Ctx c = context(by);
    c.self = self;
    c.call(w::dealDamage, {what, n, flags.size() == 1 ? flags[0] : Value(flags)});
  };
  std::vector<Text> rows{w::front, w::back};
  if (here && value(w::attackIsDirect, source) != 0)
    rows.clear();
  else if (from / 10 == foe)  // on the foe's side it only hits what lies beyond it
    rows = rowOf(from) == w::front ? std::vector<Text>{w::back} : std::vector<Text>{};
  double left = here ? value(w::power, source) : 0;
  for (const Status& s : st.object(attack.id).statuses)
    if (s.kind == StatusKind::bonus) left += *s.amount;
  left = std::max(0.0, left);
  if (!here && left == 0) return;
  bool any = false;  // an attack of 0 still hits the first thing in its way
  for (const Text row : rows) {
    if (any && left == 0) return;
    const Ref m = st.zone(foe * 10 + (row == w::back ? 5 : 0) + from % 5).main;
    if (!m || !hasStat(m, false)) continue;
    const double hp = std::max(value(w::hp, m), 0.0), deal = left > hp ? hp + 1 : left;
    Ctx c = context(attack.controller);
    const bool unit = !truthy(st.config(w::noStrikeBack)) && truthy(ask(c, w::canStrikeBack, {m, source})) &&
                      *st.object(m).printed->kind == w::unit;
    const double back = unit ? value(w::power, m) : 0;  // read before it may die
    any = true;
    hit(m, deal, {w::combat}, attack.controller, source);
    if (deal > 0 && unit && isMain(st.find(source))) hit(source, back, {w::combat, w::strikeBack}, controllerOf(m), m);
    left = left > hp ? left - hp : 0;
  }
  if (left > 0 || !any) hit(foe, left, {w::combat}, attack.controller, source);
}

// a main summon with an attack counter; the attackSpeed of the player (their Combat rules) says when
Text Rules::whyAttack(int p, const Record& cmd) {
  Ctx c = context(p);
  const Value speed = ask(c, w::attackSpeed, {p});
  if (speed.is(w::fast)) {
    if (!st.turn()->priority || *st.turn()->priority != p) return w::priority;
  } else if (!speed.is(w::slow)) {
    return w::cannot;
  } else {
    if (const Text no = openFor(p); no.n) return no;
    if (!(*st.turn()->step == w::main)) return w::step;
  }
  const Object* o = st.find(field(cmd, w::obj).asRef());
  if (!isMain(o) || controllerOf(o->id) != p) return w::attacker;
  if (!canAttack(o->id)) return w::cannot;
  Ctx in = context();
  return num(in.call(w::counters, {List{o->id}, w::attack})) > 0 ? Text{} : w::counter;
}
void Rules::attack(int p, Ref id) {
  Ctx c = context(p);
  c.call(w::removeCounter, {List{id}, w::attack, 1});
  declareAttack(id);
  added(p);
}

}  // namespace tpw
