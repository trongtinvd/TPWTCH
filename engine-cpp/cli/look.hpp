// look.hpp - the things a check compares about what the seats see, by the names tests/cpp-files.js gives them ("seen" there)
#pragma once
#include <algorithm>
#include <array>
#include <string>

#include "view/log.hpp"
#include "view/view.hpp"

namespace tpw::cli {

inline const std::array<std::string, 13> kLooks = {"seat 0",     "seat 1",     "all",        "events 0", "events 1",
                                                   "events all", "commands 0", "commands 1", "ids 0",    "ids 1",
                                                   "log 0",      "log 1",      "log all"};

// from: the first event that counts
inline Json look(Views& views, const State& st, const std::string& what, int from) {
  if (what == "all") return views.see(0, true);
  const std::string who = what.substr(what.rfind(' ') + 1);
  const int seat = who == "all" ? kEverybody : std::stoi(who);
  if (what[0] == 's') return views.see(seat);
  if (what[0] == 'c') return views.actions(seat);
  if (what[0] == 'i') {
    Json ids = Json::object();
    for (const Object& o : st.objects()) {
      const Value id = views.idFor(seat, o.id);
      ids[toJson(id, st.texts()).get<std::string>()] = toJson(views.real(seat, id), st.texts());
    }
    return ids;
  }
  Json out = Json::array();
  for (std::size_t i = std::min(static_cast<std::size_t>(from), st.events().size()); i < st.events().size(); ++i)
    if (what[0] == 'l') {
      const Json e = views.event(st.events()[i], seat);
      const auto line = log::line(e, seat);
      out.push_back({line ? Json(*line) : Json(nullptr), log::debug(e, seat), log::minor(e)});
    } else {
      out.push_back(views.event(st.events()[i], seat));
    }
  return out;
}

}  // namespace tpw::cli
