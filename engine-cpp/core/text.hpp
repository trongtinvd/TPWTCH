// text.hpp - the short texts of a game (names, types, counter names, words of a rule) as numbers: comparing two is comparing two
// numbers. One table per game; a text keeps its number for good, also when what used it is undone.
#pragma once
#include <cstdint>
#include <deque>
#include <string>
#include <string_view>
#include <unordered_map>

#include "core/words.hpp"

namespace tpw {

class Texts {
 public:
  Texts() {
    of("");
    for (const std::string_view s : w::kAll) of(s);  // the words of the rules first: their numbers are fixed (words.hpp)
  }
  Texts(const Texts&) = delete;  // the views in the map point into this table
  Texts& operator=(const Texts&) = delete;

  Text of(std::string_view s) {
    if (const auto it = byText_.find(s); it != byText_.end()) return Text{it->second};
    const auto n = static_cast<std::uint32_t>(list_.size());
    list_.emplace_back(s);
    byText_.emplace(list_.back(), n);
    return Text{n};
  }
  const std::string& str(Text t) const { return list_[t.n]; }
  std::size_t size() const { return list_.size(); }

 private:
  std::deque<std::string> list_;  // a deque never moves its texts
  std::unordered_map<std::string_view, std::uint32_t> byText_;
};

}  // namespace tpw
