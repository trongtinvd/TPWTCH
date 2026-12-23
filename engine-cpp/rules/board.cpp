// board.cpp - what the rules read off the board: places, neighbours, ages, who controls what, life; notes for the log.
#include <algorithm>
#include <cmath>
#include <map>

#include "rules/rules.hpp"

namespace tpw {

Rules::Rules(std::shared_ptr<const Pool> pool, State& state)
    : st(state), pool(*pool), texts(pool->texts()), pool_(std::move(pool)) {
  base_ = std::make_shared<const Dict>();
  auto live = std::make_shared<Dict>();
  live->kind = Dict::Kind::live;
  live_ = std::move(live);
  dict_.version = granted_.version = askVersion_ = ownVersion_ = fitVersion_ = ~std::uint64_t{0};
  const Adder adder = [this](std::string_view name, Function f) { add(name, f); };
  mathNodes(adder);
  flowNodes(adder);
  setNodes(adder);
  valueNodes(adder);
  historyNodes(adder);
  cardNodes(adder);
  passiveNodes(adder);
  choiceNodes(adder);
  actionNodes(adder);
  statusNodes(adder);
  damageNodes(adder);
  eventNodes(adder);
  stackNodes(adder);
}

void Rules::add(std::string_view name, Function f) {
  const Text t = texts.of(name);
  if (table_.size() <= t.n) table_.resize(t.n + 1, nullptr);
  if (table_[t.n]) throw std::logic_error("node registered twice: " + std::string(name));
  table_[t.n] = f;
}

std::optional<bool>& Rules::slotFit(int controller, Ref card, std::size_t slot, Ref x) {
  if (fitVersion_ != st.version()) {
    fit_.clear();
    fitVersion_ = st.version();
  }
  auto& list = fit_[static_cast<std::uint64_t>(card.number()) << 40 ^ keyOf(x)];
  const std::size_t i = slot * 3 + static_cast<std::size_t>(controller + 1);
  if (i >= list.size()) list.resize(i + 1);
  return list[i];
}

Text Rules::where(const Place& p) {
  if (p.down) return {};  // exiled face down: its spells work nowhere
  switch (p.at) {
    case At::board: return p.role == Role::main ? w::board : w::support;
    case At::stack: return w::stack;
    case At::hand: return w::hand;
    case At::deck: return w::deck;
    case At::extra: return w::extra;
    case At::gy: return w::gy;
    case At::exile: return w::exile;
    default: return {};
  }
}

const std::vector<Status>* Rules::statusesOf(Ref x) const {
  if (x.kind() == Ref::Kind::player) return &st.player(x.number()).statuses;
  if (x.kind() == Ref::Kind::zone) return &st.zone(x.number()).statuses;
  const Object* o = st.find(x);
  return o ? &o->statuses : nullptr;
}

std::vector<Status>& Rules::editStatuses(Ref x) {
  if (x.kind() == Ref::Kind::player) return st.editPlayer(x.number()).statuses;
  if (x.kind() == Ref::Kind::zone) return st.editZone(x.number()).statuses;
  return st.editObject(x).statuses;
}

Text Rules::cardIdOf(const Object& o) const {
  if (o.type == Type::summon) return o.sourceCard ? *o.sourceCard : Text{};
  return o.type == Type::card && o.cardId ? *o.cardId : Text{};
}

// a main summon has HP, a main unit power too; a zone only HP
bool Rules::hasStat(Ref x, bool power) const {
  if (x.kind() == Ref::Kind::zone) return !power;
  const Object* o = st.find(x);
  return o && o->type == Type::summon && o->place.at == At::board && o->place.role == Role::main &&
         (!power || (o->printed && o->printed->kind && *o->printed->kind == w::unit));
}

int Rules::controllerOf(Ctx& c, Ref x) { return playerOf(c.call(w::controller, {Value::of(x)})); }
int Rules::controllerOf(Ref x) {
  Ctx c = context();
  return controllerOf(c, x);
}

const Event* Rules::lastMove(Ref id, const std::function<bool(const Record&)>& test) const {
  const auto& ev = st.events();
  const Value what(id);
  for (std::size_t i = ev.size(); i-- > 0;) {
    const Value *type = get(*ev[i], w::type), *x = get(*ev[i], w::what);
    if (type && type->is(w::move) && x && same(*x, what) && test(*ev[i])) return &ev[i];
  }
  return nullptr;
}

// rows top to bottom: player 1's back and front, player 0's front and back
namespace {
int gridRow(int zone) { return zone >= 10 ? (zone % 10 >= 5 ? 0 : 1) : (zone % 10 >= 5 ? 3 : 2); }
}  // namespace
int Rules::distance(int a, int b) { return std::abs(gridRow(a) - gridRow(b)) + std::abs(a % 5 - b % 5); }
std::vector<int> Rules::neighbours(int zone) const {
  std::vector<int> out;
  for (int z = 0; z < 20; ++z)
    if (distance(z, zone) == 1) out.push_back(z);
  return out;
}

int Rules::age(Ref id) const {
  const Object* o = st.find(id);
  if (!o || o->place.at == At::none || o->place.at == At::board) return 0;
  const bool stack = o->place.at == At::stack;
  const auto& pile = stack ? st.stack() : st.pile(o->place.at, o->owner);
  const auto it = std::find(pile.begin(), pile.end(), id);
  if (it == pile.end()) return 0;
  const int i = static_cast<int>(it - pile.begin());
  return stack || o->place.at == At::deck ? static_cast<int>(pile.size()) - i : i + 1;
}

// oldest first: things in one pile by their position, else by the move that put them there (none = 0); ties keep their order
List Rules::byAge(const List& ids) const {
  std::vector<std::pair<int, Value>> out;
  bool one = true;
  const Object* first = nullptr;
  for (const Value& x : ids) {
    const Object* o = st.find(x.asRef());
    if (!first) first = o;
    if (!o || o->place.at != first->place.at || (o->place.at != At::stack && o->owner != first->owner) || !age(o->id)) one = false;
    if (!one) break;
  }
  std::map<std::uint64_t, int> last;
  if (!one)
    for (const Event& e : st.events())
      if (const Value* t = get(*e, w::type); t && t->is(w::move))
        last[keyOf(get(*e, w::what)->asRef())] = static_cast<int>(num(*get(*e, w::seq)));
  for (const Value& x : ids) {
    const Ref r = x.asRef();
    const auto it = last.find(keyOf(r));
    out.emplace_back(one ? age(r) : it == last.end() ? 0 : it->second, x);
  }
  std::stable_sort(out.begin(), out.end(), [](const auto& a, const auto& b) { return a.first < b.first; });
  List list;
  for (auto& [k, x] : out) list.push_back(std::move(x));
  return list;
}

// an avatar's own life, else what the game gives, else 20
int Rules::startLife(int p) const {
  if (st.player(p).life) return *st.player(p).life;
  const Value& given = st.config(w::life);
  return given.isNull() ? 20 : static_cast<int>(num(given));
}
double Rules::life(int p) {
  const Player& pl = st.player(p);
  double n = startLife(p);
  for (const Status& s : pl.statuses) {
    if (s.kind == StatusKind::life) n += *s.amount;
    if (s.kind == StatusKind::damage || s.kind == StatusKind::paid) n -= *s.amount;
  }
  return n;
}

Event Rules::note(Record e) {
  e.emplace_back(w::seq, nextSeq());
  stamp(e);
  auto out = std::make_shared<const Record>(std::move(e));
  st.addEvent(out);
  return out;
}

Event Rules::log(Record e) {
  Event out = note(std::move(e));
  st.changed();
  return out;
}

// the command an event belongs to, and the frame it happened in (a spell being put on the stack, or resolving)
void Rules::stamp(Record& e) const {
  const Game& g = st.game();
  if (g.cmdAt && !get(e, w::cmdN)) e.emplace_back(w::cmdN, *g.cmdAt);
  if (!g.frames.empty() && !get(e, w::parent) && !same(*get(e, w::seq), Value(g.frames.back())))
    e.emplace_back(w::parent, g.frames.back());
}

Text Rules::label(Ref x) const {
  const Object* o = st.find(x);
  return o && o->printed ? o->printed->name : Text{};
}
Text Rules::asText(const Value& v) const {
  if (const Text* t = v.text()) return *t;
  return v.ref() ? texts.of(v.ref()->text()) : Text{};
}

}  // namespace tpw
