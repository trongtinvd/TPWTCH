// common.hpp - small helpers the nodes that change the game share.
#pragma once
#include <algorithm>
#include <cmath>

#include "rules/rules.hpp"

namespace tpw {

inline const Object* objectOf(Ctx& c, const Value& x) { return x.ref() ? c.st().find(*x.ref()) : nullptr; }
inline int zoneNumber(const Value& x) { return x.ref() && x.ref()->kind() == Ref::Kind::zone ? x.ref()->number() : -1; }
inline Text rowOf(int zone) { return zone % 10 >= 5 ? w::back : w::front; }
// me / foe as a player, -1 for anything else
inline int whoIs(const Ctx& c, const Value& word) {
  if (c.controller < 0) return -1;
  return word.is(w::me) ? c.controller : word.is(w::foe) ? 1 - c.controller : -1;
}
inline Value playerOrNull(int p) { return p < 0 ? Value() : Value(p); }
// the players of a set, once each
inline List playersIn(const List& l) {
  List out;
  for (const Value& x : l)
    if (playerOf(x) >= 0 && !includes(out, x)) out.push_back(x);
  return out;
}
inline int whole(double d) { return static_cast<int>(std::clamp(std::floor(d), -1e9, 1e9)); }
inline int wholeArg(Ctx& c, const Args& a, std::size_t i) { return whole(c.num(a, i)); }
// the source of a damage, a counter ..: whose spell it is. JS writes "self || null", so player 0 is left out there
inline Value sourceOf(const Ctx& c) { return truthy(c.self) ? c.self : Value(); }
inline Maybe<Ref> asMaybe(const Value& v) {
  const Ref r = v.asRef();
  return r ? Maybe<Ref>(r) : Maybe<Ref>::null();
}
inline Value field(const Record& e, Text k) {
  const Value* v = get(e, k);
  return v ? *v : Value();
}
Record placeRecord(const Place& p, Text end = {});
// where a move came from or went to
inline bool wasAt(const Record& move, Text side, Text place) {
  const Value v = field(move, side);
  return v.record() && field(*v.record(), w::at).is(place);
}
inline Value textOr(const Maybe<Text>& t) { return t ? Value(*t) : Value(); }
inline bool flagged(const Status& s, Text f) {
  return s.flags && std::find(s.flags->begin(), s.flags->end(), f) != s.flags->end();
}

}  // namespace tpw
