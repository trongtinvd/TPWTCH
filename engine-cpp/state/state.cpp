#include "state/state.hpp"

#include <stdexcept>

namespace tpw {

State::State(std::shared_ptr<Texts> texts)
    : texts_(std::move(texts)),
      objects_(clock_),
      zones_(clock_, 20),
      players_(clock_, 2),
      piles_(clock_, kPiles * 2),
      stack_(clock_, 1),
      pending_(clock_, 1),
      secrets_(clock_, 1),
      choice_(clock_, 1),
      ap_(clock_, 1),
      turn_(clock_, 1),
      game_(clock_, 1) {}

namespace {
constexpr std::size_t kNone = static_cast<std::size_t>(-1);
std::size_t slot(Ref id) { return static_cast<std::size_t>(id.kind()) - static_cast<std::size_t>(Ref::Kind::card); }
}  // namespace

std::size_t State::indexOf(Ref id) const {
  if (!id.isObject()) return kNone;
  const auto& list = index_[slot(id)];
  const auto n = static_cast<std::size_t>(id.number());
  return n >= 1 && n <= list.size() ? list[n - 1] : kNone;
}

const Object* State::find(Ref id) const {
  const std::size_t i = indexOf(id);
  return i == kNone ? nullptr : &objects_[i];
}

Object& State::editObject(Ref id) {
  const std::size_t i = indexOf(id);
  if (i == kNone) throw std::logic_error("no object " + id.text());
  touch();
  return objects_.edit(i);
}

Object& State::addObject(Object o) {
  auto& list = index_[slot(o.id)];
  if (!o.id.isObject() || static_cast<std::size_t>(o.id.number()) != list.size() + 1)
    throw std::logic_error("object " + o.id.text() + " is not the next one");
  touch();
  list.push_back(static_cast<std::uint32_t>(objects_.size()));
  return objects_.add(std::move(o));
}

void State::copyFrom(const State& o) {
  if (clock_.open || texts_ != o.texts_) throw std::logic_error("a copy inside a trial or with other texts");
  objects_.copyFrom(o.objects_);
  index_ = o.index_;
  zones_.copyFrom(o.zones_);
  players_.copyFrom(o.players_);
  piles_.copyFrom(o.piles_);
  stack_.copyFrom(o.stack_);
  pending_.copyFrom(o.pending_);
  secrets_.copyFrom(o.secrets_);
  choice_.copyFrom(o.choice_);
  ap_.copyFrom(o.ap_);
  turn_.copyFrom(o.turn_);
  game_.copyFrom(o.game_);
  events_ = o.events_;
  config_ = o.config_;
  touch();
}

State::Mark State::mark() {
  const Mark m{objects_.mark(), zones_.mark(), players_.mark(), piles_.mark(), stack_.mark(), pending_.mark(),
               secrets_.mark(), choice_.mark(), ap_.mark(),      turn_.mark(),  game_.mark(),  events_.size()};
  ++clock_.open;
  ++clock_.epoch;
  return m;
}

void State::undoTo(const Mark& m) {
  for (std::size_t i = objects_.size(); i > m.objects.size; --i) index_[slot(objects_[i - 1].id)].pop_back();
  objects_.undoTo(m.objects);
  zones_.undoTo(m.zones);
  players_.undoTo(m.players);
  piles_.undoTo(m.piles);
  stack_.undoTo(m.stack);
  pending_.undoTo(m.pending);
  secrets_.undoTo(m.secrets);
  choice_.undoTo(m.choice);
  ap_.undoTo(m.ap);
  turn_.undoTo(m.turn);
  game_.undoTo(m.game);
  events_.resize(m.events);
  touch();
  closed();
}

void State::keep() { closed(); }

void State::closed() {
  if (clock_.open == 0) throw std::logic_error("no mark is open");
  ++clock_.epoch;
  if (--clock_.open) return;
  objects_.forget();
  zones_.forget();
  players_.forget();
  piles_.forget();
  stack_.forget();
  pending_.forget();
  secrets_.forget();
  choice_.forget();
  ap_.forget();
  turn_.forget();
  game_.forget();
}

}  // namespace tpw
