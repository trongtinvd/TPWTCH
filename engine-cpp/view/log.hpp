// log.hpp - the log in words, from seat events alone (js/game/log-words.js): no game state is read here. Two levels: line = what
// a player reads; debug = every event, with its command, number, frame and ids. seat 0 / 1: that seat's words ("you", "your
// foe"); kEverybody: players P1 / P2.
#pragma once
#include <optional>
#include <string>

#include "core/canon.hpp"
#include "view/view.hpp"

namespace tpw::log {

std::optional<std::string> line(const Json& event, int seat);  // nothing = not worth a line
std::string debug(const Json& event, int seat);
bool minor(const Json& event);  // a small line: shown only with "All events"
// one entry of a seat's log (a command and the events it made): {say, ev, minor, debug, start?, startDebug?}
Json entry(const Json& e, int seat);

}  // namespace tpw::log
