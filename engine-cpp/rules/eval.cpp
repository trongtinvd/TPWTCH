// eval.cpp - runs spell trees: every node is looked up in the dictionary; it works out its arguments itself, when it needs them.
#include <algorithm>
#include <charconv>
#include <cmath>

#include "rules/rules.hpp"

namespace tpw {

// ---- values
bool truthy(const Value& v) {
  if (v.isNull()) return false;
  if (const bool* b = v.boolean()) return *b;
  if (const double* d = v.number()) return *d != 0 && !std::isnan(*d);
  if (const Text* t = v.text()) return t->n != 0;
  if (const List* l = v.list()) return !l->empty();
  return true;
}
double num(const Value& v) {
  if (const List* l = v.list()) return static_cast<double>(l->size());
  const double* d = v.number();
  return d && std::isfinite(*d) ? *d : 0;
}
List asSet(const Value& v) {
  if (const List* l = v.list()) return *l;
  if (v.isNull() || v.is(Text{})) return {};
  return {v};
}
bool includes(const List& l, const Value& v) {
  return std::any_of(l.begin(), l.end(), [&](const Value& x) { return same(x, v); });
}
List unique(List l) {
  List out;
  out.reserve(l.size());
  for (Value& x : l)
    if (!includes(out, x)) out.push_back(std::move(x));
  return out;
}
int playerOf(const Value& v) {
  const double* d = v.number();
  return d && (*d == 0 || *d == 1) ? static_cast<int>(*d) : -1;
}
std::string jsText(const Value& v, const Texts& texts) {
  if (v.isNull()) return "null";
  if (const bool* b = v.boolean()) return *b ? "true" : "false";
  if (const Text* t = v.text()) return texts.str(*t);
  if (const Ref* r = v.ref()) return r->text();
  if (const double* d = v.number()) return numberText(*d);
  if (const List* l = v.list()) {
    std::string out;
    for (std::size_t i = 0; i < l->size(); ++i) {
      if (i) out += ',';
      if (!(*l)[i].isNull()) out += jsText((*l)[i], texts);
    }
    return out;
  }
  return "[object Object]";
}

// ---- the dictionary
DictPtr extend(const DictPtr& below, Text name, std::shared_ptr<const MapFunction> fn) {
  auto d = std::make_shared<Dict>();
  d->kind = Dict::Kind::map;
  d->parent = below;
  d->name = name;
  d->fn = std::move(fn);
  d->names = below->names | Dict::bit(name);
  return d;
}
DictPtr extendAlias(const DictPtr& below, Text name, Text to) {
  auto d = std::make_shared<Dict>();
  d->kind = Dict::Kind::alias;
  d->parent = below;
  d->name = name;
  d->to = to;
  d->names = below->names | Dict::bit(name);
  return d;
}
void link(const DictPtr& newest) {
  std::size_t n = 0, size = 8;
  for (const Dict* d = newest.get(); d->parent; d = d->parent.get()) ++n;
  while (size < n * 2 + 1) size *= 2;
  auto index = std::make_unique<Dict::Index>();
  index->slots.resize(size);
  std::vector<const Dict*> last(size);  // the oldest entry seen so far of the name in that slot
  for (const Dict* d = newest.get(); d->parent; d = d->parent.get()) {
    std::size_t i = d->name.n * 0x9e3779b1u >> 7 & (size - 1);
    while (index->slots[i] && index->slots[i]->name != d->name) i = (i + 1) & (size - 1);
    if (index->slots[i])
      last[i]->nextSame = d;
    else
      index->slots[i] = d;
    last[i] = d;
    d->linked = true;
  }
  newest->index = std::move(index);
}

Value Previous::operator()(Ctx& c, const Args& a) const {
  return map->linked ? c.rules->invoke(c, map->nextSame, name, a) : c.rules->invoke(c, *map->parent, name, a);
}

Rules::Meaning Rules::lookup(const Dict* d, Text name) {
  DictPtr held;  // the game dictionary lives at least as long as this search
  while (d) {
    switch (d->kind) {
      case Dict::Kind::base: {
        const Function f = name.n < table_.size() ? table_[name.n] : nullptr;
        return {f, nullptr};
      }
      case Dict::Kind::live:
        held = dictionary();
        d = held.get();
        continue;
      case Dict::Kind::map:
        if (d->name == name) return {nullptr, d};
        break;
      case Dict::Kind::alias:
        if (d->name == name) name = d->to;
        break;
    }
    d = d->parent.get();
  }
  return {};
}

bool Rules::mapped(const DictPtr& dict, Text name) { return lookup(dict.get(), name).map != nullptr; }

constexpr int kDeepest = 400;  // the cards use up to about 60; the stack of a thread must hold them

// the entry of a linked dictionary for this name; null = as it is without maps
Value Rules::invoke(Ctx& c, const Dict* entry, Text name, const Args& a) {
  if (entry && entry->kind == Dict::Kind::map) return entry->fn->call(c, a, Previous{entry, name});
  if (entry) return invoke(c, *entry, name, a);  // another name for something
  const Function f = name.n < table_.size() ? table_[name.n] : nullptr;
  if (!f) throw RuleError("unknown node " + texts.str(name));
  return f(c, a);
}
Value Rules::invoke(Ctx& c, const Dict& dict, Text name, const Args& a) {
  // an endless loop of a card is an error, not a frozen or a crashed game
  if (++calls_ % 256 == 0 && patience && !patience()) throw RuleError("this took too long");
  if (depth_ > kDeepest) throw RuleError("nodes inside nodes without an end");
  struct Inside {
    int& n;
    explicit Inside(int& d) : n(++d) {}
    ~Inside() { --n; }
  } const inside(depth_);
  const Dict* d = &dict;
  DictPtr held;
  if (d->kind == Dict::Kind::live) {
    held = dictionary();  // a function may change the state, and with it the game dictionary: this one stays until it is done
    d = held.get();
  }
  if (d->index) return invoke(c, d->names & Dict::bit(name) ? d->index->find(name) : nullptr, name, a);
  const Meaning m = d->names & Dict::bit(name) || d->kind == Dict::Kind::map || d->kind == Dict::Kind::alias
                        ? lookup(d, name)
                        : Meaning{name.n < table_.size() ? table_[name.n] : nullptr, nullptr};
  if (m.map) return m.map->fn->call(c, a, Previous{m.map, name});
  if (!m.function) throw RuleError("unknown node " + texts.str(name));
  return m.function(c, a);
}

// ---- contexts
State& Ctx::st() const { return rules->st; }
Value Ctx::eval(const Value& tree) { return rules->eval(*this, tree); }
List Ctx::set(const Args& a, std::size_t i) { return asSet(arg(a, i)); }
double Ctx::num(const Args& a, std::size_t i) { return tpw::num(arg(a, i)); }
bool Ctx::truthy(const Args& a, std::size_t i) { return tpw::truthy(arg(a, i)); }
Value Ctx::call(Text name, std::vector<Value> values) {
  return rules->invoke(*this, *dict, name, Args(values.data(), values.size(), true));
}
Ctx Ctx::each(const Value& x) const {
  Ctx c = *this;
  auto outers = this->outers ? std::make_shared<std::vector<Value>>(*this->outers) : std::make_shared<std::vector<Value>>();
  outers->push_back(it);
  c.outers = std::move(outers);
  c.it = x;
  return c;
}

Ctx Rules::context(int controller, DictPtr dict) {
  Ctx c;
  c.rules = this;
  c.dict = dict ? std::move(dict) : live_;
  c.controller = controller;
  c.params = std::make_shared<Params>();
  c.run = std::make_shared<Run>();
  return c;
}

Value Rules::eval(Ctx& c, const Value& tree) {
  const List* t = tree.list();
  if (!t) return tree;  // a literal argument
  const Text* name = t->empty() ? nullptr : (*t)[0].text();
  if (!name) throw RuleError("a node without a name");
  if (*name == w::v) return t->size() > 1 ? (*t)[1] : Value();
  struct Node {  // the node being run, for as long as it runs
    Ctx& c;
    Value outer;
    ~Node() { c.node = std::move(outer); }
  } const node{c, std::exchange(c.node, tree)};
  Value out = invoke(c, *c.dict, *name, Args(t->data() + 1, t->size() - 1, false));
  if (c.watch) watched(tree, out, c);
  return out;
}

Value Rules::run(const Value& tree, Ctx c) {
  if (c.statement.isNull()) c.statement = tree;
  return eval(c, tree);
}

std::vector<Value> Rules::runSpell(const Spell& s, Ctx& c) {
  c.params = c.params ? std::make_shared<Params>(*c.params) : std::make_shared<Params>();
  if (!c.job) {
    c.job = std::make_shared<Job>();
    c.job->id = st.game().seq;
  }
  for (const Param& p : s.params) {
    Value v;
    if (!p.value.isNull()) {
      c.statement = p.value;
      v = eval(c, p.value);
    }
    const auto it = std::find_if(c.params->begin(), c.params->end(), [&](const auto& x) { return x.first == p.name; });
    if (it != c.params->end())
      it->second = v;
    else
      c.params->emplace_back(p.name, v);
  }
  std::vector<Value> out;
  for (const Value& t : s.effect) {
    c.statement = t;
    out.push_back(eval(c, t));
  }
  return out;
}

Value Rules::ask(Ctx& c, Text name, const std::vector<Value>& values) {
  std::string key = std::to_string(reinterpret_cast<std::uintptr_t>(c.dict.get())) + ' ' + std::to_string(name.n) + ' ' +
                    plainText(toJson(Value(List(values)), texts));
  const Args args(values.data(), values.size(), true);
  if (std::find(asking_.begin(), asking_.end(), key) != asking_.end()) return invoke(c, *base_, name, args);
  if (askVersion_ != st.version()) {
    asked_.clear();
    askVersion_ = st.version();
  }
  if (const auto it = asked_.find(key); it != asked_.end()) return it->second.second;
  asking_.push_back(key);
  struct Pop {
    std::vector<std::string>& l;
    ~Pop() { l.pop_back(); }
  } const pop{asking_};
  Value out = invoke(c, *c.dict, name, args);
  if (askVersion_ == st.version()) asked_.emplace(std::move(key), std::pair{c.dict, out});
  return out;
}

}  // namespace tpw
