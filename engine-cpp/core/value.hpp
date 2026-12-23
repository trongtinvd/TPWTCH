// value.hpp - Ref, a thing of the game, and Value, whatever a spell works with or an event says.
#pragma once
#include <cstdint>
#include <memory>
#include <string>
#include <string_view>
#include <utility>
#include <variant>
#include <vector>

#include "core/canon.hpp"
#include "core/text.hpp"

namespace tpw {

// A player, a zone or an object, as one number. JS writes them 0 / 1, "z0f3" and "c12" (a card), "s4" (a Lesser Summon), "a7" (an
// ability, trigger or attack on the stack).
class Ref {
 public:
  enum class Kind : std::uint32_t { none, player, zone, card, lesser, ability };

  constexpr Ref() = default;
  static constexpr Ref player(int p) { return {Kind::player, p}; }
  static constexpr Ref zone(int z) { return {Kind::zone, z}; }  // 0-19: owner * 10 + (back ? 5 : 0) + column, the order JS walks them
  static constexpr Ref object(Kind k, int number) { return {k, number}; }

  constexpr Kind kind() const { return static_cast<Kind>(bits_ >> 28); }
  constexpr int number() const { return static_cast<int>(bits_ & 0x0fffffffu); }
  constexpr bool isObject() const { return kind() >= Kind::card; }
  constexpr explicit operator bool() const { return bits_ != 0; }
  friend constexpr bool operator==(Ref, Ref) = default;

  // "c12", "z0f3"; a player has no text form (JS uses the number)
  std::string text() const;
  // the Ref a text names, or none
  static Ref parse(std::string_view s);

 private:
  constexpr Ref(Kind k, int number) : bits_(static_cast<std::uint32_t>(k) << 28 | static_cast<std::uint32_t>(number)) {}
  std::uint32_t bits_ = 0;
};

// Something only the engine knows (a map a passive makes): it never reaches the state
struct Boxed {
  virtual ~Boxed() = default;
};

class Value;
using List = std::vector<Value>;
using Record = std::vector<std::pair<Text, Value>>;  // in the order it was made; a key once

// Nothing (null), yes / no, a number, a text, a Ref, a list or a record. Lists and records are never changed once made, so copying
// a Value is cheap and the undo log needs nothing for them.
class Value {
 public:
  Value() = default;
  Value(bool b) : v_(b) {}
  Value(double d) : v_(d) {}
  Value(int i) : v_(static_cast<double>(i)) {}
  Value(Text t) : v_(t) {}
  Value(Ref r) : v_(r) {}
  Value(List l) : v_(std::make_shared<const List>(std::move(l))) {}
  Value(Record r) : v_(std::make_shared<const Record>(std::move(r))) {}
  Value(std::shared_ptr<const Boxed> b) : v_(std::move(b)) {}
  // a thing as a value: a player is a number there, as in JS, so "0" from a sum and player 0 are the same
  static Value of(Ref r) {
    if (!r) return {};
    return r.kind() == Ref::Kind::player ? Value(r.number()) : Value(r);
  }

  bool isNull() const { return v_.index() == 0; }
  const bool* boolean() const { return std::get_if<bool>(&v_); }
  const double* number() const { return std::get_if<double>(&v_); }
  const Text* text() const { return std::get_if<Text>(&v_); }
  const Ref* ref() const { return std::get_if<Ref>(&v_); }
  const List* list() const { return get<List>(); }
  const Record* record() const { return get<Record>(); }
  const Boxed* boxed() const { return get<Boxed>(); }
  bool is(Text t) const {
    const Text* x = text();
    return x && *x == t;
  }
  // the thing a value names: an object or zone, 0 / 1 = a player; none for anything else
  Ref asRef() const {
    if (const Ref* r = ref()) return *r;
    if (const double* d = number(); d && (*d == 0 || *d == 1)) return Ref::player(static_cast<int>(*d));
    return {};
  }
  // === in JS: lists and records only when they are the same one
  friend bool same(const Value& a, const Value& b) { return a.v_ == b.v_; }

 private:
  template <class T>
  const T* get() const {
    const auto* p = std::get_if<std::shared_ptr<const T>>(&v_);
    return p ? p->get() : nullptr;
  }
  std::variant<std::monostate, bool, double, Text, Ref, std::shared_ptr<const List>, std::shared_ptr<const Record>,
               std::shared_ptr<const Boxed>>
      v_;
};

// to and from JSON. From: a text that names a thing becomes its Ref; a player stays a number (JS cannot tell them apart either)
Json toJson(const Value& v, const Texts& texts);
Value toValue(const Json& j, Texts& texts);
// a spell tree: its texts are texts, whatever they look like; only what an engine value ("$v") holds names things
Value toTree(const Json& j, Texts& texts);

// the first value under a key, or null
inline const Value* get(const Record& r, Text key) {
  for (const auto& [k, x] : r)
    if (k == key) return &x;
  return nullptr;
}

}  // namespace tpw
