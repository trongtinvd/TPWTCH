// stats.cpp - the game dictionary: the base, then every map in the order of the game clock: the passives that
// work (time = when the summon entered) and the maps lying on things (time = when they were put there). Built again when the
// state changes. A map reads its own numbers in the dictionary below it, so it never reads itself.
#include <algorithm>
#include <cmath>

#include "rules/rules.hpp"

namespace tpw {
namespace {

bool isSpellsMap(const Status& s) { return s.kind == StatusKind::map && s.map->name == w::spellsOf; }
bool worksOnBoard(const Spell& s) { return s.in.empty() || s.worksIn(w::board); }
constexpr int kKinds = 3;

// a map lying on something: its "to" is the new meaning for that thing
class StatusMap : public MapFunction {
 public:
  StatusMap(Rules& r, Ref holder, int seq, std::shared_ptr<const MapInfo> map, DictPtr below, bool stat, bool power)
      : r_(r), holder_{holder, seq}, map_(std::move(map)), below_(std::move(below)), stat_(stat), power_(power) {}

  Value call(Ctx& c, const Args& a, const Previous& previous) const override {
    const Value holder = Value::of(holder_.holder);
    if (stat_) {  // power and HP work per object: the sum of a set, with this one changed
      double sum = 0;
      for (const Value& x : c.set(a, 0)) {
        const Value before = previous(c, Args(&x, 1, true));
        if (same(x, holder) && r_.hasStat(holder_.holder, power_)) {
          Ctx in = inner(false);
          in.previousValue = before;
          sum += std::floor(num(r_.run(map_->to, std::move(in))));
        } else {
          sum += num(before);
        }
      }
      return sum;
    }
    if (!a.size() || !includes(c.set(a, 0), holder)) return previous(c, a);
    Ctx in = inner(true);
    Thunk before{&c, &a, previous, false, {}};
    const CallArgs args{&c, &a, &r_.pool.argNames(map_->name)};
    in.previous = &before;
    in.callArgs = &args;
    in.map = &holder_;
    return r_.run(map_->to, std::move(in));
  }

 private:
  Ctx inner(bool own) const {
    Ctx c = r_.context(map_->controller ? *map_->controller : -1, below_);
    if (const Record* p = map_->params.record()) {
      (void)own;  // always a copy of its own: remember in a map that acts writes to it
      c.params = std::make_shared<Params>(*p);
    }
    return c;
  }
  Rules& r_;
  MapHeld holder_;
  std::shared_ptr<const MapInfo> map_;
  DictPtr below_;
  bool stat_, power_;
};

}  // namespace

const SpellsNow& Rules::printedSpells(Text cardId) {
  if (cardId.n >= printed_.size()) printed_.resize(cardId.n + 1);
  auto& known = printed_[cardId.n];
  if (!known) {
    auto list = std::make_unique<SpellsNow>();
    if (const Card* c = pool.card(cardId))
      for (int k = 0; k < kKinds; ++k)
        for (const auto& s : c->spells[k]) (*list)[static_cast<std::size_t>(k)].push_back({s.get(), 0});
    known = std::move(list);
  }
  return *known;
}

SpellsNow Rules::sorted(const std::vector<std::pair<const Spell*, int>>& list) const {
  SpellsNow out;
  for (const auto& [s, since] : list)
    if (s->kind != SpellKind::default_) out[static_cast<std::size_t>(s->kind)].push_back({s, since});
  return out;
}

std::shared_ptr<const MapFunction> Rules::statusFunction(Ref holder, const Status& s, const DictPtr& below) {
  const Text name = s.map->name;
  return std::make_shared<StatusMap>(*this, holder, s.seq, s.map, below, name == w::power || name == w::hp, name == w::power);
}
// a map on "hp" changes maxHp: what is left is that minus the damage
DictPtr Rules::extendStatus(const DictPtr& d, Ref holder, const Status& s) {
  return extend(d, s.map->name == w::hp ? w::maxHp : s.map->name, statusFunction(holder, s, d));
}

namespace {
// the spells the references of a list name, each once
std::vector<const Spell*> named(const Pool& pool, const Value& refs) {
  std::vector<const Spell*> out;
  for (const Value& x : asSet(refs))
    if (const Text* t = x.text())
      if (const Spell* s = pool.spell(*t); s && std::find(out.begin(), out.end(), s) == out.end()) out.push_back(s);
  return out;
}
}  // namespace

// the printed spells, changed by the spellsOf maps lying on the thing itself
const SpellsNow& Rules::ownSpells(Ref h) {
  const std::vector<Status>& list = *statusesOf(h);
  if (std::none_of(list.begin(), list.end(), isSpellsMap)) {
    const Object* o = st.find(h);
    return printedSpells(o ? cardIdOf(*o) : Text{});
  }
  if (ownVersion_ != st.version()) {
    own_.clear();
    ownVersion_ = st.version();
  }
  if (const auto it = own_.find(keyOf(h)); it != own_.end()) return it->second;
  DictPtr d = base_;
  for (const Status& s : list)
    if (isSpellsMap(s)) d = extendStatus(d, h, s);
  Ctx c = context(-1, d);
  std::vector<std::pair<const Spell*, int>> out;
  for (const Spell* s : named(pool, c.call(w::spellsOf, {List{Value::of(h)}}))) out.emplace_back(s, 0);
  return own_[keyOf(h)] = sorted(out);
}

const std::vector<SpellNow>& Rules::spellsOf(Ref h, SpellKind kind) {
  static const std::vector<SpellNow> none;
  if (!statusesOf(h)) return none;
  if (const auto* by = granted())
    if (const auto it = by->find(keyOf(h)); it != by->end()) return it->second[static_cast<std::size_t>(kind)];
  return ownSpells(h)[static_cast<std::size_t>(kind)];
}

// Spells granted by passives. Which passives work depends on which spells things have, so it is worked out in rounds, before the
// game dictionary: each round reads the spells of the round before, until nothing changes (8 at most)
const std::unordered_map<std::uint64_t, SpellsNow>* Rules::granted() {
  if (!pool.anyGrants()) return nullptr;
  if (granted_.version == st.version()) return granted_.any ? &granted_.by : nullptr;  // also while it is worked out
  granted_.version = st.version();
  granted_.any = false;
  granted_.by.clear();
  const bool was = building_;
  building_ = true;
  try {
    const auto sign = [](const auto& by) {
      std::vector<std::vector<std::uint64_t>> out;
      for (const auto& [k, v] : by) {
        std::vector<std::uint64_t> one{k};
        for (const auto& l : v)
          for (const SpellNow& s : l) one.push_back(std::uint64_t{s.spell->ref.n} << 32 | static_cast<std::uint32_t>(s.since));
        out.push_back(std::move(one));
      }
      std::sort(out.begin(), out.end());
      return out;
    };
    std::vector<std::vector<std::uint64_t>> last;
    for (int r = 0; r < 8; ++r) {
      auto by = grantRound();
      auto now = sign(by);
      if (now == last) break;
      last = std::move(now);
      granted_.by = std::move(by);
      granted_.any = !granted_.by.empty();
    }
  } catch (...) {
    granted_.version = ~std::uint64_t{0};
    building_ = was;
    throw;
  }
  building_ = was;
  return granted_.any ? &granted_.by : nullptr;
}

std::unordered_map<std::uint64_t, SpellsNow> Rules::grantRound() {
  struct Granter {
    int seq;
    Ref o;
    const Spell* spell;
  };
  std::vector<Granter> layers;
  for (const Object& o : st.objects()) {
    const Text at = where(o.place);
    if (!at.n || (o.type != Type::card && o.type != Type::summon)) continue;
    for (const SpellNow& s : spellsOf(o.id, SpellKind::passive)) {
      if (!pool.grantsSpells(s.spell) || !(at == w::board ? worksOnBoard(*s.spell) : s.spell->worksIn(at))) continue;
      int seq = s.since;
      if (!seq)
        if (const Event* e = lastMove(o.id, [](const Record&) { return true; })) seq = static_cast<int>(num(*get(**e, w::seq)));
      if (!seq && o.seq) seq = *o.seq;
      layers.push_back({seq, o.id, s.spell});
    }
  }
  std::stable_sort(layers.begin(), layers.end(), [](const auto& a, const auto& b) { return a.seq < b.seq; });
  struct Grant {
    int seq;
    std::shared_ptr<const MapFunction> fn;
  };
  std::vector<std::pair<Ref, std::vector<Grant>>> of;
  for (const Granter& l : layers) {
    const Object& o = st.object(l.o);
    Ctx c = context(o.controller, base_);
    c.self = l.o;
    c.run->cardId = cardIdOf(o);
    c.run->cardOwner = o.owner;
    for (const Value& v : runSpell(*l.spell, c)) {
      const auto* e = dynamic_cast<const MapEntry*>(v.boxed());
      if (!e || e->name != w::spellsOf) continue;
      for (const Value& x : unique(e->held())) {
        const Ref h = x.asRef();
        if (!h || !statusesOf(h)) continue;
        auto it = std::find_if(of.begin(), of.end(), [&](const auto& p) { return p.first == h; });
        if (it == of.end()) it = of.insert(of.end(), {h, {}});
        it->second.push_back({l.seq, e->fn});
      }
    }
  }
  std::unordered_map<std::uint64_t, SpellsNow> by;
  for (const auto& [key, grants] : of) {  // the maps on the thing and the granting passives, folded in the order of time
    const auto h = key;                   // a lambda below holds it
    struct Fold {
      int seq;
      const Status* status;
      std::shared_ptr<const MapFunction> fn;
    };
    std::vector<Fold> all;
    for (const Status& s : *statusesOf(h))
      if (isSpellsMap(s)) all.push_back({s.seq, &s, nullptr});
    for (const Grant& g : grants) all.push_back({g.seq, nullptr, g.fn});
    std::stable_sort(all.begin(), all.end(), [](const Fold& a, const Fold& b) { return a.seq < b.seq; });
    DictPtr d = base_;
    const auto read = [&] {
      Ctx c = context(-1, d);
      return named(pool, c.call(w::spellsOf, {List{Value::of(h)}}));
    };
    std::vector<std::pair<const Spell*, int>> since;
    for (const Spell* s : read()) since.emplace_back(s, 0);
    for (const Fold& f : all) {
      d = f.status ? extendStatus(d, h, *f.status) : extend(d, w::spellsOf, f.fn);
      std::vector<std::pair<const Spell*, int>> now;
      for (const Spell* s : read()) {
        const auto old = std::find_if(since.begin(), since.end(), [&](const auto& p) { return p.first == s; });
        now.emplace_back(s, old != since.end() ? old->second : f.status ? 0 : f.seq);
      }
      since = std::move(now);
    }
    by[keyOf(h)] = sorted(since);
  }
  return by;
}

struct Rules::Layer {
  int seq;
  Ref holder;  // of the status, or whose passive it is
  const Status* status = nullptr;
  const Spell* spell = nullptr;
};

DictPtr Rules::dictionary() {
  if (building_) return base_;  // a passive that reads the board while the dictionary is being made
  if (dict_.dict && dict_.version == st.version()) return dict_.dict;
  std::vector<Layer> layers;
  const auto statusMaps = [&](Ref h, const std::vector<Status>& list) {
    for (const Status& s : list)
      if (s.kind == StatusKind::map) layers.push_back({s.seq, h, &s, nullptr});
  };
  const auto newestSpellsMap = [](const std::vector<Status>& list) {
    int seq = -1;
    for (const Status& s : list)
      if (isSpellsMap(s)) seq = s.seq;
    return seq;
  };
  for (int i = 0; i < 20; ++i) {
    const Zone& z = st.zone(i);
    if (z.main) {
      const Object& o = st.object(z.main);
      const int maps = newestSpellsMap(o.statuses), seq = maps >= 0 ? maps : o.seq ? *o.seq : 0;  // spells gained later are newer
      for (const SpellNow& s : spellsOf(o.id, SpellKind::passive))
        if (worksOnBoard(*s.spell)) layers.push_back({s.since ? s.since : seq, o.id, nullptr, s.spell});
    }
    statusMaps(Ref::zone(i), z.statuses);
  }
  for (const Object& o : st.objects())
    if (o.place.at != At::none) statusMaps(o.id, o.statuses);
  // off the board a passive works where its "in" says; its time = when the card arrived there
  for (const Object& o : st.objects()) {
    const Text at = where(o.place);
    if (!at.n || at == w::board || (o.type != Type::card && o.type != Type::summon)) continue;
    for (const SpellNow& s : spellsOf(o.id, SpellKind::passive)) {
      if (!s.spell->worksIn(at)) continue;
      int seq = s.since;
      if (!seq)
        if (const Event* e = lastMove(o.id, [](const Record&) { return true; })) seq = static_cast<int>(num(*get(**e, w::seq)));
      layers.push_back({seq, o.id, nullptr, s.spell});
    }
  }
  for (int p = 0; p < 2; ++p) {
    const Ref h = Ref::player(p);
    statusMaps(h, st.player(p).statuses);
    if (const int seq = newestSpellsMap(st.player(p).statuses); seq >= 0)
      for (const SpellNow& s : spellsOf(h, SpellKind::passive)) layers.push_back({seq, h, nullptr, s.spell});
  }
  std::stable_sort(layers.begin(), layers.end(), [](const Layer& a, const Layer& b) { return a.seq < b.seq; });

  DictPtr d = base_;
  std::vector<MapRecord> maps;
  building_ = true;
  struct Done {
    bool& b;
    ~Done() { b = false; }
  } const done{building_};
  for (const Layer& l : layers) {
    if (l.status) {
      d = extendStatus(d, l.holder, *l.status);
      const Status& s = *l.status;
      maps.push_back({s.map->name, s.source ? Value::of(*s.source) : Value(),
                      s.map->spell && s.map->spell->n ? Value(*s.map->spell) : Value(),
                      [x = Value::of(l.holder)] { return List{x}; }, d, l.seq, s.map->desc ? Value(*s.map->desc) : Value(),
                      s.until && s.until->n ? Value(*s.until) : Value(), s.map->to, s.secret, false});
      if (maps.back().name == w::hp) maps.back().name = w::maxHp;
      continue;
    }
    Ctx c = context(-1, d);
    if (const Object* o = st.find(l.holder)) {
      c.controller = controllerOf(c, o->id);  // read below it
      c.self = o->id;
      c.run->cardId = o->sourceCard ? *o->sourceCard : o->cardId ? *o->cardId : Text{};
      c.run->cardOwner = o->owner;
    } else {
      c.controller = l.holder.number();
      c.self = Value::of(l.holder);
    }
    const auto made = runSpell(*l.spell, c);
    for (std::size_t i = 0; i < made.size(); ++i)
      if (const auto* e = dynamic_cast<const MapEntry*>(made[i].boxed())) {
        d = extend(d, e->name, e->fn);
        maps.push_back({e->name,
                        Value::of(l.holder),
                        l.spell->name.n ? Value(l.spell->name) : Value(),
                        e->held,
                        d,
                        l.seq,
                        l.spell->desc.n ? Value(l.spell->desc) : Value(),
                        Value(),
                        l.spell->effect[i],
                        {},
                        true});
      }
  }
  if (d->parent) link(d);
  dict_ = {st.version(), d, std::move(maps)};
  return d;
}

const std::vector<Rules::MapRecord>& Rules::maps() {
  dictionary();
  return dict_.maps;
}

// what refused: the newest map on a rule that holds this thing and turned the answer from yes to no: {whose it is, its spell}
std::pair<Value, Value> Rules::blame(Text rule, const Value& holder, const std::vector<Value>& values) {
  const DictPtr all = dictionary();
  const std::vector<MapRecord> maps = dict_.maps;
  const auto yes = [&](const DictPtr& d) {
    Ctx c = context(-1, d);
    return truthy(c.call(rule, values));
  };
  bool before = yes(base_);
  std::pair<Value, Value> by;
  for (const MapRecord& m : maps) {
    if (!(m.name == rule) || !includes(m.held(), holder)) continue;
    const bool now = yes(m.after);
    if (before && !now) by = {m.source, m.spell};
    before = now;
  }
  return by;
}

// the names of the passives that work where an object is now
std::vector<Text> Rules::workingPassives(const Object& o) {
  std::vector<Text> out;
  if (!isCard(&o) && !isSummon(&o)) return out;
  const Text at = where(o.place);
  if (!at.n || at == w::support) return out;
  for (const SpellNow& s : spellsOf(o.id, SpellKind::passive))
    if (at == w::board ? worksOnBoard(*s.spell) : s.spell->worksIn(at))
      out.push_back(s.spell->name.n ? s.spell->name : w::passive);
  return out;
}

bool Rules::usable(Ref o) {
  if (!o.isObject() || !mapped(live_, w::canUseSpells)) return true;
  Ctx c = context();
  return truthy(c.call(w::canUseSpells, {List{Value::of(o)}}));
}

}  // namespace tpw
