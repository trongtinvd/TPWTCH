#include "rules/pool.hpp"

#include <algorithm>
#include <functional>

namespace tpw {
namespace {

constexpr const char* kLists[3] = {"activate", "trigger", "passive"};

bool holdsSpellsMap(const Value& t) {
  const List* l = t.list();
  if (!l) return false;
  if (l->size() > 2 && (*l)[0].is(w::passiveMap) && (*l)[2].is(w::spellsOf)) return true;
  return std::any_of(l->begin(), l->end(), holdsSpellsMap);
}

struct Compiler {
  Texts& texts;

  Text text(const Json& j, const char* key) const {
    const auto it = j.find(key);
    return it != j.end() && it->is_string() ? texts.of(it->get_ref<const std::string&>()) : Text{};
  }
  static double number(const Json& j, const char* key) {
    const auto it = j.find(key);
    return it != j.end() && it->is_number() ? it->get<double>() : 0;
  }
  static bool yes(const Json& j, const char* key, bool otherwise = false) {
    const auto it = j.find(key);
    return it != j.end() && it->is_boolean() ? it->get<bool>() : otherwise;
  }
  std::vector<Text> list(const Json& j, const char* key) const {
    std::vector<Text> out;
    if (const auto it = j.find(key); it != j.end() && it->is_array())
      for (const Json& x : *it) out.push_back(texts.of(x.get_ref<const std::string&>()));
    return out;
  }
  Value tree(const Json& j, const char* key) const {
    const auto it = j.find(key);
    return it == j.end() ? Value() : toTree(*it, texts);
  }
  std::vector<Value> trees(const Json& j, const char* key) const {
    std::vector<Value> out;
    if (const auto it = j.find(key); it != j.end() && it->is_array())
      for (const Json& x : *it) out.push_back(toTree(x, texts));
    return out;
  }
  std::unique_ptr<Spell> spell(const Json& j, const Card& card, SpellKind kind, const std::string& ref) const {
    auto s = std::make_unique<Spell>();
    s->ref = texts.of(ref);
    s->card = &card;
    s->kind = kind;
    s->name = text(j, "name");
    s->speed = text(j, "speed");
    s->role = text(j, "role");
    if (const auto it = j.find("desc"); it != j.end() && it->is_object()) s->desc = text(*it, "text");
    s->hp = number(j, "hp");
    s->oncePerTurn = yes(j, "oncePerTurn");
    s->may = yes(j, "may");
    s->oneOrMore = yes(j, "oneOrMore");
    s->cond = tree(j, "cond");
    s->when = tree(j, "when");
    s->cost = trees(j, "cost");
    s->effect = trees(j, "effect");
    s->in = list(j, "in");
    if (const auto it = j.find("params"); it != j.end() && it->is_array())
      for (const Json& p : *it) s->params.push_back({text(p, "name"), tree(p, "value")});
    return s;
  }
};

}  // namespace

bool Spell::worksIn(Text place) const { return std::find(in.begin(), in.end(), place) != in.end(); }

namespace {
bool isEventNode(Text t) {
  for (const Text x : {w::onMove, w::onEnter, w::onLeave, w::onDies, w::onDamaged, w::onAttack, w::onGainLife, w::onTurnStart, w::onRoleSpell,
                       w::onDraw, w::onCast, w::anyEvent})
    if (t == x) return true;
  return false;
}
// no parameter of another name in a tree
bool readsOnly(const Value& t, Text param) {
  const List* l = t.list();
  if (!l) return true;
  if (l->size() > 1 && (*l)[0].is(w::param)) return (*l)[1].is(param);
  return std::all_of(l->begin(), l->end(), [&](const Value& x) { return readsOnly(x, param); });
}
}  // namespace

Pool::Pool(LoadedPool given, const Json& catalog, std::shared_ptr<Texts> texts)
    : loaded_(std::move(given)), catalog_(catalog), texts_(std::move(texts)) {
  const LoadedPool& loaded = loaded_;
  const Compiler c{*texts_};
  for (const std::string& id : loaded.order) {
    const Json& j = loaded.cards.at(id);
    auto card = std::make_unique<Card>();
    card->id = texts_->of(id);
    card->name = c.text(j, "name");
    card->art = c.text(j, "art");
    card->frame = c.text(j, "frame");
    card->token = Compiler::yes(j, "token");
    card->capsule = Compiler::yes(j, "capsule");
    card->types = c.list(j, "types");
    card->typeKeys = c.list(j, "typeKeys");
    card->spellHp = Compiler::number(j, "spellHp");
    card->summonPower = Compiler::number(j, "summonPower");
    card->summonHp = Compiler::number(j, "summonHp");
    card->life = Compiler::number(j, "life");
    card->race = c.tree(j, "race");
    if (const auto it = j.find("defaultSpell"); it != j.end() && it->is_object())
      card->defaultSpell = c.spell(*it, *card, SpellKind::default_, id + ":default");
    for (int k = 0; k < 3; ++k)
      if (const auto it = j.find(kLists[k]); it != j.end() && it->is_array())
        for (std::size_t i = 0; i < it->size(); ++i)
          card->spells[k].push_back(
              c.spell((*it)[i], *card, static_cast<SpellKind>(k), id + ":" + kLists[k] + ":" + std::to_string(i)));
    if (const auto it = j.find("summonRule"); it != j.end() && it->is_object()) {
      card->hasSummonRule = true;
      card->summonCondition = c.tree(*it, "condition");
      if (const auto m = it->find("materials"); m != it->end() && m->is_array())
        for (const Json& x : *m) {
          Slot s{c.text(x, "name"), c.tree(x, "where")};
          s.alone = readsOnly(s.where, s.name);
          card->materials.push_back(std::move(s));
        }
    }
    const auto put = [](auto& list, Text key, auto* x) {
      if (key.n >= list.size()) list.resize(key.n + 1);
      list[key.n] = x;
    };
    put(byId_, card->id, card.get());
    if (card->defaultSpell) put(byRef_, card->defaultSpell->ref, card->defaultSpell.get());
    for (const auto& list : card->spells)
      for (const auto& s : list) put(byRef_, s->ref, s.get());
    for (const auto& s : card->spells[static_cast<int>(SpellKind::passive)])
      if (std::any_of(s->effect.begin(), s->effect.end(), holdsSpellsMap)) granters_.push_back(s.get());
    cards_.push_back(std::move(card));
  }
  // the name of an event node as an argument: a map on it
  const std::function<bool(const Json&)> namesEvent = [&](const Json& x) {
    if (x.is_string()) return isEventNode(texts_->of(x.get<std::string>()));
    if (!x.is_array() && !x.is_object()) return false;
    std::size_t i = 0;
    for (const Json& y : x)
      if (!(x.is_array() && i++ == 0 && y.is_string()) && namesEvent(y)) return true;
    return false;
  };
  for (const auto& [id, card] : loaded_.cards) mapsEvents_ = mapsEvents_ || namesEvent(card);
  for (const Json& n : catalog.at("nodes")) {
    auto& list = args_[texts_->of(n.at("id").get<std::string>()).n];
    for (const Json& a : n.at("args")) list.push_back(texts_->of(a.at("n").get<std::string>()));
    if (n.at("ret") == "action") notOnlyReading_.insert(texts_->of(n.at("id").get<std::string>()).n);
  }
  for (const Json& id : catalog.at("random")) notOnlyReading_.insert(texts_->of(id.get<std::string>()).n);
  for (const char* id : {"target", "pick", "forPicked", "pickTotal", "choose", "chooseNow", "mode", "sayYes", "readWhenPut"})
    notOnlyReading_.insert(texts_->of(id).n);
  for (const auto& [name, args] : catalog.at("engineRules").items()) {
    auto& list = args_[texts_->of(name).n];
    list.clear();
    for (const Json& a : args) list.push_back(texts_->of(a.get<std::string>()));
  }
}

bool Pool::onlyReads(const Value& t) const {
  const List* l = t.list();
  if (!l) return true;
  if (const Text* name = l->empty() ? nullptr : (*l)[0].text(); name && notOnlyReading_.contains(name->n)) return false;
  return std::all_of(l->begin(), l->end(), [&](const Value& x) { return onlyReads(x); });
}

const Json* Pool::source(const std::string& id) const {
  const auto it = loaded_.cards.find(id);
  return it == loaded_.cards.end() ? nullptr : &it->second;
}
const Card* Pool::card(Text id) const {
  return id.n < byId_.size() ? byId_[id.n] : nullptr;
}
const Spell* Pool::spell(Text ref) const {
  return ref.n < byRef_.size() ? byRef_[ref.n] : nullptr;
}
const std::vector<Text>& Pool::argNames(Text fn) const {
  static const std::vector<Text> none;
  const auto it = args_.find(fn.n);
  return it == args_.end() ? none : it->second;
}
bool Pool::grantsSpells(const Spell* s) const {
  return std::find(granters_.begin(), granters_.end(), s) != granters_.end();
}

}  // namespace tpw
