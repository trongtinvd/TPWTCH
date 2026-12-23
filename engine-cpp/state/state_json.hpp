// state_json.hpp - the state in the shape of the JS engine: for its hash, for looking at it, and for taking over a state JS wrote.
#pragma once
#include <cstdint>
#include <string>
#include <vector>

#include "state/state.hpp"

namespace tpw {

// everything but the pool. events: the history, or any other value to put in its place
Json toJson(const State& st, const Json& events);
Json statusJson(const Status& s, const Texts& texts);
Json eventsJson(const State& st);

// makes st the state of j (as JS writes it, but "objs" is a list, in the order the objects were made). Only through the changing
// functions of State, so it can be undone. An object that is in st must be in j too. The history is left alone: j's is not read
void become(State& st, const Json& j);
Event toEvent(const Json& j, Texts& texts);

// the hash after every command (js/engine/replay.js hasher): the history as a running value, the rest in full
class StepHasher {
 public:
  std::string step(const State& st);

 private:
  std::vector<Event> seen_;
  std::vector<std::uint32_t> run_;
};

// where two JSON values differ first, or "" ; what is not in the canonical text is passed over
std::string difference(const Json& a, const Json& b, const std::string& path = "");

}  // namespace tpw
