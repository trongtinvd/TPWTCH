// cards.cpp - the nodes that look inside cards: their spells, the materials an extra deck unit asks for.
#include <algorithm>
#include <cmath>

#include "rules/rules.hpp"

namespace tpw {
namespace {

const Object* object(Ctx& c, const Value& x) { return x.ref() ? c.st().find(*x.ref()) : nullptr; }

// ---- fusions. A rule says only what the materials are: one predicate per slot
struct Rule {
  Ref id;
  const Card* card = nullptr;
};
Rule ruleOf(Ctx& c, const List& xs) {
  const Object* o = xs.empty() ? nullptr : object(c, xs[0]);
  const Card* k = o && o->type == Type::card ? c.rules->cardOf(*o) : nullptr;
  return k && k->frame == w::extraDeckUnit && k->hasSummonRule ? Rule{o->id, k} : Rule{};
}
Params with(const Params& bound, Text slot, const Value& x) {
  Params out;
  out.reserve(bound.size() + 1);
  out = bound;
  for (auto& [k, v] : out)
    if (k == slot) {
      v = List{x};
      return out;
    }
  out.emplace_back(slot, List{x});
  return out;
}
Ctx slots(const Ctx& c, const Rule& r, Params bound) {
  Ctx in = c;
  in.self = r.id;
  in.params = std::make_shared<Params>(std::move(bound));
  return in;
}
// c: with the slots filled so far (filled)
bool fits(Ctx& c, const Rule& r, std::size_t i, const Value& x) {
  const auto ask = [&] { return truthy(c.call(w::canFillSlot, {List{x}, List{r.id}, static_cast<double>(i + 1)})); };
  // a watched run notes what it reads, and another dictionary may say something else
  if (!r.card->materials[i].alone || c.watch || c.dict != c.rules->live() || !x.ref()) return ask();
  if (const auto known = c.rules->slotFit(c.controller, r.id, i, *x.ref())) return *known;
  const std::uint64_t version = c.st().version();
  const bool out = ask();
  if (c.st().version() == version) c.rules->slotFit(c.controller, r.id, i, *x.ref()) = out;
  return out;
}
Ctx filled(const Ctx& c, const Params& bound) {
  Ctx in = c;
  in.materialsBound = std::make_shared<Params>(bound);
  return in;
}
// can slots i.. be filled with different objects of "from", so that every object of "must" is among them?
bool fillable(Ctx& c, const Rule& r, const List& from, std::size_t i, const Params& bound, const List& must) {
  List used;
  for (const auto& [k, v] : bound)
    for (const Value& x : asSet(v)) used.push_back(x);
  std::size_t missing = 0;
  for (const Value& x : must) missing += !includes(used, x);
  if (i >= r.card->materials.size()) return missing == 0;
  if (missing > r.card->materials.size() - i) return false;
  Ctx in = filled(c, bound);
  for (const Value& x : from)
    if (!includes(used, x) && fits(in, r, i, x) && fillable(c, r, from, i + 1, with(bound, r.card->materials[i].name, x), must))
      return true;
  return false;
}
bool met(Ctx& c, const Rule& r, const List& from, const List& must) {
  if (!r.card->summonCondition.isNull()) {
    Ctx in = slots(c, r, {});
    if (!truthy(in.eval(r.card->summonCondition))) return false;
  }
  return fillable(c, r, from, 0, {}, must);
}
const Slot* slotOf(const Rule& r, double n) {
  const double i = std::floor(n) - 1;
  return r.card && i >= 0 && i < static_cast<double>(r.card->materials.size()) ? &r.card->materials[static_cast<std::size_t>(i)]
                                                                               : nullptr;
}
bool usesName(const Value& t) {
  const List* l = t.list();
  return l && !l->empty() && ((*l)[0].is(w::name) || std::any_of(l->begin(), l->end(), usesName));
}

// ---- a node anywhere in a tree; word: only one with that word among its own arguments
bool uses(const Value& t, Text node, const Value& word) {
  const List* l = t.list();
  if (!l) return false;
  if (!l->empty() && (*l)[0].is(node) &&
      (word.isNull() || std::any_of(l->begin() + 1, l->end(), [&](const Value& x) { return same(x, word); })))
    return true;
  return std::any_of(l->begin(), l->end(), [&](const Value& x) { return uses(x, node, word); });
}
bool uses(const Spell* s, Text node, const Value& word) {
  if (!s) return false;
  const auto in = [&](const Value& t) { return uses(t, node, word); };
  return in(s->cond) || in(s->when) || std::any_of(s->effect.begin(), s->effect.end(), in) ||
         std::any_of(s->cost.begin(), s->cost.end(), in) ||
         std::any_of(s->params.begin(), s->params.end(), [&](const Param& p) { return in(p.value); });
}
// the spells of an object: what it runs on the stack, else all it has
std::vector<const Spell*> spellsIn(Ctx& c, const Object& o) {
  if (o.type == Type::ability || o.type == Type::trigger) return {o.spell ? c.rules->pool.spell(*o.spell) : nullptr};
  const Card* k = c.rules->cardOf(o);
  if (!k) return {};
  std::vector<const Spell*> out{k->defaultSpell.get()};
  if (o.place.at != At::stack)
    for (const SpellKind kind : {SpellKind::activate, SpellKind::trigger, SpellKind::passive})
      for (const SpellNow& s : c.rules->spellsOf(o.id, kind)) out.push_back(s.spell);
  return out;
}

// ---- wouldCastSummon: the castCards of a tree, with "it" as each thing of the set around it. Nobody answers its questions
struct Nobody : Chooser {
  List ask(const Question&) override { return {}; }
};
struct CastFinder {
  bool hit = false;
  int n = 0;
  void walk(const Value& tree, const std::vector<Ctx>& runs) {
    const List* t = tree.list();
    if (!t || t->empty() || hit || n > 2000) return;
    ++n;
    if ((*t)[0].is(w::castCards) && t->size() > 1)
      for (Ctx in : runs)
        for (const Value& x : asSet(in.eval((*t)[1]))) {
          const Object* o = object(in, x);
          const Card* k = o ? in.rules->cardOf(*o) : nullptr;
          if (k && (k->frame == w::summonUnit || k->frame == w::summonEnchantment || k->frame == w::extraDeckUnit)) {
            hit = true;
            return;
          }
        }
    const bool one = (*t)[0].is(w::forEach) || (*t)[0].is(w::filter), picked = (*t)[0].is(w::forPicked);
    for (std::size_t i = 1; i < t->size(); ++i) {
      if (!(*t)[i].list()) continue;
      if (!(one && i == 2) && !(picked && i == 4)) {
        walk((*t)[i], runs);
        continue;
      }
      std::vector<Ctx> each;
      for (Ctx in : runs) {
        List xs = asSet(in.eval((*t)[picked ? 2 : 1]));
        if (xs.size() > 60) xs.resize(60);
        for (const Value& x : xs)
          if (each.size() < 200) each.push_back(in.each(x));
      }
      walk((*t)[i], each);
    }
  }
};

}  // namespace

void cardNodes(const Adder& add) {
  add("canFillSlot", [](Ctx& c, const Args& a) {
    const List xs = c.set(a, 0);
    const Rule r = ruleOf(c, c.set(a, 1));
    const Slot* slot = slotOf(r, c.num(a, 2));
    if (xs.empty() || !slot) return Value(0);
    Ctx in = slots(c, r, with(c.materialsBound ? *c.materialsBound : Params{}, slot->name, xs[0]));
    return Value(truthy(in.eval(slot->where)) ? 1 : 0);
  });
  add("slotNeedsName", [](Ctx& c, const Args& a) {
    const Slot* slot = slotOf(ruleOf(c, c.set(a, 0)), c.num(a, 1));
    return Value(slot && usesName(slot->where) ? 1 : 0);
  });
  add("summonRuleMet", [](Ctx& c, const Args& a) {
    const Rule r = ruleOf(c, c.set(a, 0));
    if (!r.card) return Value(0);
    const List from = unique(c.set(a, 1)), must = a.has(2) ? unique(c.set(a, 2)) : List{};
    return Value(met(c, r, from, must) ? 1 : 0);
  });
  // the chooser picks one object for each slot, in order, only ones that can still be completed; none = the fusion is cancelled
  add("pickMaterials", [](Ctx& c, const Args& a) {
    const int p = c.controller < 0 ? -1 : c.arg(a, 0).is(w::foe) ? 1 - c.controller : c.controller;
    const Rule r = ruleOf(c, c.set(a, 1));
    if (!r.card) return Value(List{});
    const List from = unique(c.set(a, 2)), must = a.has(3) ? unique(c.set(a, 3)) : List{};
    if (!met(c, r, from, must)) return Value(List{});
    const auto& list = r.card->materials;
    Params bound;
    List out;
    for (std::size_t i = 0; i < list.size(); ++i) {
      List options;
      Ctx in = filled(c, bound);
      for (const Value& x : from)
        if (!includes(out, x) && fits(in, r, i, x) && fillable(c, r, from, i + 1, with(bound, list[i].name, x), must))
          options.push_back(x);
      const List got = c.rules->choose(c, p, options, 1,
                                       {{w::kind, w::material},
                                        {w::card, r.id},
                                        {w::i, static_cast<double>(i + 1)},
                                        {w::of, static_cast<double>(list.size())},
                                        {w::picked, out},
                                        {w::included, must}},
                                       0);
      if (got.empty()) return Value(List{});
      out.push_back(got[0]);
      bound = with(bound, list[i].name, got[0]);
    }
    if (c.job)  // the move node marks their move
      for (const Value& x : out) c.job->materials.emplace_back(x.asRef(), r.id);
    return Value(std::move(out));
  });

  // ---- spells, by their references
  add("printedSpells", [](Ctx& c, const Args& a) {
    const Value id = c.arg(a, 0);
    const Card* k = id.text() ? c.rules->pool.card(*id.text()) : nullptr;
    List out;
    if (k)
      for (const auto& list : k->spells)
        for (const auto& s : list) out.push_back(s->ref);
    return Value(std::move(out));
  });
  add("spellsOf", [](Ctx& c, const Args& a) {
    List out;
    for (const Value& x : c.set(a, 0)) {
      const Object* o = object(c, x);
      const Card* k = o ? c.rules->pool.card(c.rules->cardIdOf(*o)) : nullptr;
      if (k)
        for (const auto& list : k->spells)
          for (const auto& s : list) out.push_back(s->ref);
    }
    return Value(std::move(out));
  });
  add("spellsOfKind", [](Ctx& c, const Args& a) {
    const Value kind = c.arg(a, 1), given = a.has(2) ? c.arg(a, 2) : Value();
    const Text name = truthy(given) ? c.rules->texts.of(jsText(given, c.rules->texts)) : Text{};
    constexpr Text kinds[] = {w::activate, w::trigger, w::passive};
    List out;
    for (const Value& x : c.set(a, 0))
      for (int k = 0; k < 3; ++k)
        if (kind.is(w::all) || kind.is(kinds[k]))
          for (const SpellNow& s : c.rules->spellsOf(x.asRef(), static_cast<SpellKind>(k)))
            if (!name.n || s.spell->name == name) out.push_back(s.spell->ref);
    return Value(unique(std::move(out)));
  });
  // would a castCards in the spells of the objects cast a card that summons? Its cards are read as the state is now
  add("wouldCastSummon", [](Ctx& c, const Args& a) {
    Rules& r = *c.rules;
    const std::uint32_t rng = r.st.game().rng;
    bool hit = false;
    try {
      for (const Value& x : c.set(a, 0)) {
        const Object* o = object(c, x);
        if (!o || hit) continue;
        Nobody nobody;
        Ctx in = r.context(r.controllerOf(o->id));
        in.self = o->type == Type::ability || o->type == Type::trigger ? Value::of(*o->source) : Value(o->id);
        in.chooser = &nobody;
        CastFinder find;
        for (const Spell* s : spellsIn(c, *o))
          if (s)
            for (const Value& t : s->effect) find.walk(t, {in});
        hit = find.hit;
      }
    } catch (const std::exception&) {
      hit = false;
    }
    if (r.st.game().rng != rng) r.st.editGame().rng = rng;
    return Value(hit ? 1 : 0);
  });
  add("spellUses", [](Ctx& c, const Args& a) {
    const Value node = c.arg(a, 1), given = a.has(2) ? c.arg(a, 2) : Value();
    const Value word = truthy(given) ? given : Value();
    if (!node.text() || !node.text()->n) return Value(0);
    for (const Value& x : c.set(a, 0))
      if (const Object* o = object(c, x))
        for (const Spell* s : spellsIn(c, *o))
          if (uses(s, *node.text(), word)) return Value(1);
    return Value(0);
  });
}

}  // namespace tpw
