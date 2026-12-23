// triggers.cpp - the trigger spells an event sets off (js/engine/triggers.js), and the event nodes ("when"). A move is looked at
// twice, just before it and just after it: a summon that leaves still triggers, one that enters sees itself. A spell is pending
// once per event.
#include "rules/common.hpp"

namespace tpw {
namespace {

bool worksAt(const Spell& s, Text otherwise, Text at) { return s.in.empty() ? at == otherwise : s.worksIn(at); }
bool spellsMap(const Status& s) { return s.kind == StatusKind::map && s.map->name == w::spellsOf; }
bool holdsText(const Value& v, Text t) {
  if (v.is(t)) return true;
  const List* l = v.list();
  return l && std::any_of(l->begin(), l->end(), [&](const Value& x) { return holdsText(x, t); });
}
std::vector<int> secretsOf(const std::vector<Status>& l) {
  std::vector<int> out;
  for (const Status& s : l)
    if (s.secret) out.push_back(*s.secret);
  return out;
}

}  // namespace

// the maps on something that give it that spell: their "to" names its card
std::vector<Status> Rules::grantedBy(Ref h, const Spell& s) const {
  std::vector<Status> out;
  if (const auto* l = statusesOf(h))
    for (const Status& x : *l)
      if (spellsMap(x) && holdsText(x.map->to, s.card->id)) out.push_back(x);
  return out;
}

// "one or more": a spell already pending for that source takes the new event too, instead of a second trigger
void Rules::pend(const Spell& s, Pending p) {
  auto& list = st.editPending();
  if (s.oneOrMore)
    for (Pending& had : list)
      if (had.self == p.self && had.spell == p.spell) {
        if (!had.events) had.events = std::vector<Event>{had.event};
        if (std::find(had.events->begin(), had.events->end(), p.event) == had.events->end()) had.events->push_back(p.event);
        return;
      }
  list.push_back(std::move(p));
}

namespace {
bool placeIs(const Record& e, Text side, const Value& word);
bool wasOn(const Record& e, Text side, const Value& word) {  // word: not worked out yet, so only a plain one says something
  return (!word.isNull() && !word.text()) || placeIs(e, side, word);
}
// Could a trigger with this "when" fire at the event? Read from the names of its event nodes alone, so most triggers are left out
// before anything is worked out; "true" is only a maybe
bool mayFire(const Value& when, const Record& e) {
  const List* t = when.list();
  const Text* name = t && !t->empty() ? (*t)[0].text() : nullptr;
  if (!name) return true;
  if (*name == w::anyEvent) return std::any_of(t->begin() + 1, t->end(), [&](const Value& x) { return mayFire(x, e); });
  const Value type = field(e, w::type);
  const auto arg = [&](std::size_t i) { return i < t->size() ? (*t)[i] : Value(); };
  if (*name == w::onMove) return type.is(w::move) && wasOn(e, w::from, arg(2)) && wasOn(e, w::to, arg(3));
  if (*name == w::onEnter) return type.is(w::move) && !wasAt(e, w::from, w::board) && wasAt(e, w::to, w::board);
  if (*name == w::onLeave) return type.is(w::move) && wasAt(e, w::from, w::board) && !wasAt(e, w::to, w::board);
  if (*name == w::onDies) return type.is(w::move) && wasAt(e, w::from, w::board) && wasAt(e, w::to, w::gy);
  if (*name == w::onDraw) return type.is(w::move) && field(e, w::as).is(w::draw);
  if (*name == w::onCast) return type.is(w::move) && wasAt(e, w::to, w::stack);
  if (*name == w::onDamaged) return type.is(w::damage);
  if (*name == w::onAttack) return type.is(w::attack);
  if (*name == w::onGainLife) return type.is(w::life);
  if (*name == w::onTurnStart) return type.is(w::turnStart);
  if (*name == w::onRoleSpell) return type.is(w::roleSpell);
  return true;
}
}  // namespace

void Rules::match(const Event& e, Matched& done, const std::function<Place(const Object&)>& placeOf) {
  const bool always = pool.mapsEvents();
  const auto could = [&](const Spell& s) { return !s.when.isNull() && (always || mayFire(s.when, *e)); };
  const auto fires = [&](const Spell& s, Ref self, int controller, const Object* card) {
    Ctx c = context(controller);
    c.self = Value::of(self);
    c.run->event = e;
    if (card) {
      c.run->cardId = *card->cardId;
      c.run->cardOwner = card->owner;
    }
    return truthy(run(s.when, std::move(c)));
  };
  const auto pending = [&](const Spell& s, Ref self, int index, int controller, bool cast = false, Maybe<int> grant = {}) {
    Pending p;
    p.cast = cast;
    p.self = self;
    p.index = index;
    p.spell = s.ref;
    p.controller = controller;
    p.event = e;
    p.grant = grant;
    pend(s, std::move(p));
  };
  for (const Object& o : st.objects()) {
    if (!isCard(&o) && !isSummon(&o)) continue;
    const Text at = where(placeOf(o));
    if (!at.n) continue;
    const auto& now = spellsOf(o.id, SpellKind::trigger);
    if (std::any_of(now.begin(), now.end(), [&](const SpellNow& x) { return could(*x.spell); })) {
      const std::vector<SpellNow> spells = now;  // a map that ends or opens may change the list
      for (std::size_t i = 0; i < spells.size(); ++i) {
        const Spell& s = *spells[i].spell;
        const std::tuple key{keyOf(o.id), s.ref.n, 0};
        if (!could(s) || done.contains(key) || !worksAt(s, isSummon(&o) ? w::board : w::hand, at)) continue;
        const int c = controllerOf(o.id);
        if (!fires(s, o.id, c, isCard(&o) ? &o : nullptr) || !usable(o.id)) continue;
        done.insert(key);
        if (st.secrets()) openSecrets(secretsOf(grantedBy(o.id, s)));  // a secret spell that triggers is none any more
        pending(s, o.id, static_cast<int>(i), c);
      }
    }
    // a default spell with a "when" is cast as a trigger: the card itself goes on the stack
    const Card* card = isCard(&o) ? cardOf(o) : nullptr;
    const Spell* s = card ? card->defaultSpell.get() : nullptr;
    if (!s || !could(*s)) continue;
    const std::tuple key{keyOf(o.id), s->ref.n, 0};
    if (done.contains(key) || !worksAt(*s, w::hand, at)) continue;
    const int c = controllerOf(o.id);
    if (!fires(*s, o.id, c, &o) || !usable(o.id)) continue;
    done.insert(key);
    pending(*s, o.id, -1, c, true);
  }
  // the triggers of a zone: one for each map that gives it; the player who made the map controls it
  const auto newest = [](const std::vector<Status>& l) {
    const Status* out = nullptr;
    for (const Status& s : l)
      if (spellsMap(s)) out = &s;
    return out;
  };
  for (int z = 0; z < 20; ++z) {
    const Ref self = Ref::zone(z);
    const Status* last = newest(st.zone(z).statuses);
    if (!last || !last->map->controller) continue;
    const int c = *last->map->controller;
    const std::vector<SpellNow> spells = spellsOf(self, SpellKind::trigger);
    for (std::size_t i = 0; i < spells.size(); ++i) {
      const Spell& s = *spells[i].spell;
      std::vector<Status> by = grantedBy(self, s);
      if (by.empty()) by.emplace_back();
      for (const Status& m : by) {
        const std::tuple key{keyOf(self), s.ref.n, m.seq};
        const int who = m.map && m.map->controller ? *m.map->controller : c;
        if (!could(s) || done.contains(key) || !fires(s, self, who, nullptr)) continue;
        done.insert(key);
        if (st.secrets() && m.secret) openSecrets({*m.secret});
        pending(s, self, static_cast<int>(i), who, false, m.seq ? Maybe<int>(m.seq) : Maybe<int>());
      }
    }
  }
  // the triggers of a player: they work wherever its cards are
  for (int p = 0; p < 2; ++p) {
    if (!newest(st.player(p).statuses)) continue;
    const Ref self = Ref::player(p);
    const std::vector<SpellNow> spells = spellsOf(self, SpellKind::trigger);
    for (std::size_t i = 0; i < spells.size(); ++i) {
      const Spell& s = *spells[i].spell;
      const std::tuple key{keyOf(self), s.ref.n, 0};
      if (!could(s) || done.contains(key) || !fires(s, self, p, nullptr)) continue;
      done.insert(key);
      pending(s, self, static_cast<int>(i), p);
    }
  }
}

// lookBack: for moves made together, the places before them all
void Rules::before(Move& m, const Places* lookBack) {
  match(m.event, m.matched, [lookBack](const Object& o) {
    if (lookBack)
      for (const auto& [id, place] : *lookBack)
        if (id == o.id) return place;
    return o.place;
  });
}
void Rules::after(Move& m) {
  match(m.event, m.matched, [](const Object& o) { return o.place; });
}
Event Rules::emit(Record r) {
  const Event e = note(std::move(r));
  Matched done;
  match(e, done, [](const Object& o) { return o.place; });
  return e;
}

// a damage and what it did at once are one moment: the triggers of the damaged thing on it are dropped when it lost their spell
void Rules::lost(const Event& e) {
  const Ref what = field(*e, w::what).asRef();
  const auto mine = [&](const Pending& p) { return !p.cast && p.event == e && p.self == what; };
  const auto& list = st.pending();
  if (!what.isObject() || std::none_of(list.begin(), list.end(), mine)) return;
  const std::vector<SpellNow> now = spellsOf(what, SpellKind::trigger);
  std::erase_if(st.editPending(), [&](const Pending& p) {
    return mine(p) && std::none_of(now.begin(), now.end(), [&](const SpellNow& s) { return s.spell->ref == p.spell; });
  });
}

// ---- event nodes: does the event a trigger is matched against fit?
namespace {
bool is(Ctx& c, Text type) { return c.run->event && field(*c.run->event, w::type).is(type); }
bool placeIs(const Record& e, Text side, const Value& word) {
  if (word.isNull() || word.is(w::any)) return true;
  const Record p = *field(e, side).record();
  const Value at = field(p, w::at);
  if (word.is(w::vanish)) return at.is(w::none);
  if (word.is(w::main) || word.is(w::support)) return at.is(w::board) && same(field(p, w::role), word);
  return same(at, word);
}
bool about(Ctx& c, const Args& a, Text key) { return includes(c.set(a, 0), field(*c.run->event, key)); }
bool moved(Ctx& c, const Args& a, const Value& from, const Value& to) {
  if (!is(c, w::move)) return false;
  const Record& e = *c.run->event;
  return placeIs(e, w::from, from) && placeIs(e, w::to, to) && about(c, a, w::what);
}
// the last argument of an event node, its own condition: when it is false the trigger does not happen at all
template <std::size_t N, bool (*Test)(Ctx&, const Args&)>
Value eventNode(Ctx& c, const Args& a) {
  return Value(Test(c, a) && (!a.has(N) || c.truthy(a, N)) ? 1 : 0);
}
}  // namespace

void eventNodes(const Adder& add) {
  add("onMove", eventNode<3, [](Ctx& c, const Args& a) {
        const Value from = c.arg(a, 1), to = c.arg(a, 2);
        return moved(c, a, from, to);
      }>);
  add("onEnter", eventNode<1, [](Ctx& c, const Args& a) {
        return is(c, w::move) && !wasAt(*c.run->event, w::from, w::board) && moved(c, a, {}, w::board);
      }>);
  add("onLeave", eventNode<1, [](Ctx& c, const Args& a) {
        return is(c, w::move) && !wasAt(*c.run->event, w::to, w::board) && moved(c, a, w::board, {});
      }>);
  add("onDies", eventNode<1, [](Ctx& c, const Args& a) { return moved(c, a, w::board, w::gy); }>);
  add("onDamaged", eventNode<2, [](Ctx& c, const Args& a) {
        if (!is(c, w::damage) || !about(c, a, w::what)) return false;
        const List flags = asSet(field(*c.run->event, w::flags));
        const Value by = c.arg(a, 1);
        const bool combat = includes(flags, w::combat);
        if (by.is(w::attack)) return combat && !includes(flags, w::strikeBack);
        return by.is(w::combat) ? combat : by.is(w::effect) ? !combat : true;
      }>);
  add("onAttack", eventNode<1, [](Ctx& c, const Args& a) { return is(c, w::attack) && about(c, a, w::what); }>);
  add("onGainLife", eventNode<1, [](Ctx& c, const Args& a) { return is(c, w::life) && about(c, a, w::what); }>);
  add("onTurnStart", eventNode<1, [](Ctx& c, const Args& a) { return is(c, w::turnStart) && about(c, a, w::player); }>);
  // a Value / Combat / Passing spell put on the stack, or resolved
  add("onRoleSpell", eventNode<3, [](Ctx& c, const Args& a) {
        return is(c, w::roleSpell) && about(c, a, w::player) && same(field(*c.run->event, w::role), c.arg(a, 1)) &&
               same(field(*c.run->event, w::when), c.arg(a, 2));
      }>);
  add("onDraw", eventNode<1, [](Ctx& c, const Args& a) {
        if (!is(c, w::move) || !field(*c.run->event, w::as).is(w::draw)) return false;
        const Object* o = objectOf(c, field(*c.run->event, w::what));
        return o && includes(c.set(a, 0), o->owner);
      }>);
  // the caster = who controls the card on the stack; an activated ability is no cast
  add("onCast", eventNode<1, [](Ctx& c, const Args& a) {
        if (!is(c, w::move) || !wasAt(*c.run->event, w::to, w::stack)) return false;
        const Object* o = objectOf(c, field(*c.run->event, w::what));
        return Rules::isCard(o) && includes(c.set(a, 0), c.rules->controllerOf(c, o->id));
      }>);
  add("anyEvent", [](Ctx& c, const Args& a) {
    for (std::size_t i = 0; i < a.size(); ++i)
      if (c.truthy(a, i)) return Value(1);
    return Value(0);
  });
}

}  // namespace tpw
