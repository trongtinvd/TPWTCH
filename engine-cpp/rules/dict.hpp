// dict.hpp - the dictionary of functions and the maps over it. Every node and every rule is a name. A dictionary
// is never changed: a map makes a new one over the old, the newest is asked first, and its "previousValue" is the next older
// meaning.
#pragma once
#include <cstdint>
#include <memory>
#include <stdexcept>
#include <vector>

#include "core/value.hpp"

namespace tpw {

class Rules;
struct Ctx;

struct RuleError : std::runtime_error {
  using std::runtime_error::runtime_error;
};

// The arguments of a call: the subtrees of a node, worked out when the function asks for them, or (quoted) values as they are.
class Args {
 public:
  Args(const Value* p, std::size_t n, bool quoted) : p_(p), n_(n), quoted_(quoted) {}
  std::size_t size() const { return n_; }
  bool quoted() const { return quoted_; }
  // the argument itself, not worked out; null when it is left out
  const Value& raw(std::size_t i) const {
    static const Value none;
    return i < n_ ? p_[i] : none;
  }
  bool has(std::size_t i) const { return i < n_ && !p_[i].isNull(); }

 private:
  const Value* p_;
  std::size_t n_;
  bool quoted_;
};

using Function = Value (*)(Ctx&, const Args&);

struct Dict;
using DictPtr = std::shared_ptr<const Dict>;

// the older meaning of the name a map changes
struct Previous {
  const Dict* map;  // the older one is below it
  Text name;
  Value operator()(Ctx& c, const Args& a) const;
};
struct MapFunction {
  virtual ~MapFunction() = default;
  virtual Value call(Ctx& c, const Args& a, const Previous& previous) const = 0;
};

struct Dict {
  enum class Kind : std::uint8_t { base, live, map, alias };  // live = the game dictionary as it is at that moment
  Kind kind = Kind::base;
  DictPtr parent;                         // map, alias: the dictionary below
  Text name;                              // map, alias
  Text to;                                // alias: the name it points to, looked up below
  std::shared_ptr<const MapFunction> fn;  // map
  std::uint64_t names = 0;                // which names are mapped here or below (a bit per name, shared): a quick no

  // the finished game dictionary (link): the newest entry of every name, and from each entry the next older one of the same name
  struct Index {
    std::vector<const Dict*> slots;  // open addressing, a power of 2 long
    const Dict* find(Text t) const {
      const std::size_t mask = slots.size() - 1;
      for (std::size_t i = t.n * 0x9e3779b1u >> 7 & mask;; i = (i + 1) & mask)
        if (!slots[i] || slots[i]->name == t) return slots[i];
    }
  };
  mutable std::unique_ptr<const Index> index;  // on the newest entry
  mutable const Dict* nextSame = nullptr;
  mutable bool linked = false;

  static std::uint64_t bit(Text t) { return std::uint64_t{1} << (t.n * 0x9e3779b1u >> 26); }
};

DictPtr extend(const DictPtr& below, Text name, std::shared_ptr<const MapFunction> fn);
void link(const DictPtr& newest);  // no entry may be made over it by then
DictPtr extendAlias(const DictPtr& below, Text name, Text to);

}  // namespace tpw
