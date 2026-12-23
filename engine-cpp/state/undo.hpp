// undo.hpp - the undo log. A part of the state is kept in a Tracked list: reading gives a const reference, and the only way to a
// changeable one is edit(), which first notes the part as it is. So a write that skips the log does not compile.
//   Mark m = state.mark();  .. any changes ..  state.undoTo(m)   everything is as it was at the mark
// A part is noted once per mark, however often it is changed.
#pragma once
#include <cstddef>
#include <cstdint>
#include <deque>
#include <utility>
#include <vector>

namespace tpw {

struct UndoClock {
  std::uint64_t epoch = 1;  // a new one at every mark and every undo: what was noted before counts no more
  int open = 0;             // how many marks are open; with none, nothing needs to be noted
};

template <class T>
class Tracked {
 public:
  struct Mark {
    std::size_t size, noted;
  };
  explicit Tracked(const UndoClock& clock, std::size_t n = 0) : clock_(&clock), items_(n), seen_(n, 0) { point(); }

  std::size_t size() const { return items_.size(); }
  const T& operator[](std::size_t i) const { return *at_[i]; }
  auto begin() const { return items_.begin(); }
  auto end() const { return items_.end(); }

  T& edit(std::size_t i) {
    if (clock_->open && seen_[i] != clock_->epoch) {
      noted_.emplace_back(i, *at_[i]);
      seen_[i] = clock_->epoch;
    }
    return *at_[i];
  }
  // a new part at the end; an undo takes it away again
  T& add(T x) {
    items_.push_back(std::move(x));
    seen_.push_back(clock_->epoch);
    at_.push_back(&items_.back());
    return items_.back();
  }

  Mark mark() const { return {items_.size(), noted_.size()}; }
  void undoTo(const Mark& m) {
    while (noted_.size() > m.noted) {
      auto& [i, was] = noted_.back();
      *at_[i] = std::move(was);
      noted_.pop_back();
    }
    while (items_.size() > m.size) items_.pop_back();
    seen_.resize(items_.size());
    at_.resize(items_.size());
  }
  // the same parts as another list; only while no mark is open
  void copyFrom(const Tracked& o) {
    items_ = o.items_;
    point();
    seen_.assign(items_.size(), 0);
    noted_.clear();
  }
  void forget() { noted_.clear(); }  // no mark is open any more

  // the pointers of at_ are its own
  Tracked(const Tracked&) = delete;
  Tracked& operator=(const Tracked&) = delete;

 private:
  void point() {
    at_.clear();
    for (T& x : items_) at_.push_back(&x);
  }
  const UndoClock* clock_;
  std::deque<T> items_;  // a deque: a reference stays good when a part is added
  std::vector<T*> at_;   // where each part is: quicker than asking the deque
  std::vector<std::uint64_t> seen_;
  std::vector<std::pair<std::size_t, T>> noted_;
};

}  // namespace tpw
