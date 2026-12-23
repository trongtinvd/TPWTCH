#include "api/library.hpp"

namespace tpw::api {

extern const unsigned char kCatalog[];
extern const std::size_t kCatalogSize;

const Json& catalog() {
  static const Json j = Json::parse(kCatalog, kCatalog + kCatalogSize);
  return j;
}

Json Library::request(const Json& r) {
  const std::unique_lock lock(busy_, std::try_to_lock);
  if (!lock) return {{"error", "busy"}};
  try {
    return done(r);
  } catch (const std::exception& e) {
    return {{"error", e.what()}};
  }
}
std::string Library::request(const std::string& text) {
  const Json r = Json::parse(text, nullptr, false);
  return (r.is_discarded() ? Json{{"error", "not JSON"}} : request(r)).dump(-1, ' ', false, Json::error_handler_t::replace);
}

Json Library::done(const Json& r) {
  using Clock = std::chrono::steady_clock;
  const std::string what = r.at("do").get<std::string>();
  if (what == "catalog") return catalog();
  if (what == "load") {
    cards_.emplace(catalog(), r);
    return {{"list", cards_->list()},
            {"avatars", cards_->avatars()},
            {"arts", cards_->arts()},
            {"stages", cards_->stages()},
            {"fullPool", cards_->fullPool()}};
  }
  const auto cards = [&]() -> const Cards& {
    if (!cards_) throw std::runtime_error("no cards are loaded");
    return *cards_;
  };
  if (what == "deck") return {{"problem", cards().problem(r.at("deck"))}, {"warning", cards().warning(r.at("deck"))}};
  if (what == "check") return r.contains("stage") ? cards().check(r["stage"], true) : cards().check(r.at("card"), false);
  if (what == "new" || what == "replay") {
    auto game = what == "new" ? std::make_unique<Game>(cards(), r.at("game"))
                              : std::make_unique<Game>(catalog(), r.at("replay"), r.value("n", -1));
    games_[next_].game = std::move(game);
    return {{"game", next_++}};
  }
  const int id = r.at("game").get<int>();
  const auto it = games_.find(id);
  if (it == games_.end()) throw std::runtime_error("no such game");
  Playing& g = it->second;
  if (what == "send") return {{"why", g.game->send(r.at("seat").get<int>(), r.at("cmd"), r.value("rev", -1))}};
  if (what == "state") return g.game->state(r.at("seat").get<int>(), r.value("all", false));
  if (what == "think") {
    const auto now = Clock::now();
    if (g.rev != g.game->rev()) {
      g.rev = g.game->rev();
      g.since = now;
    }
    const auto until = now + std::chrono::milliseconds(r.at("ms").get<int>());
    const auto limit = g.since + std::chrono::milliseconds(r.value("limit", 10000));  // then the best move so far
    bool more = true;
    while (more && Clock::now() < until) more = g.game->botThink([limit] { return Clock::now() >= limit; });
    return {{"more", more}};
  }
  if (what == "bot") return {{"sent", g.game->botSend()}};
  if (what == "left") return g.game->left(r.at("seat").get<int>());
  if (what == "save") return g.game->replay();
  if (what == "close") {
    games_.erase(it);
    return Json::object();
  }
  throw std::runtime_error("unknown request \"" + what + "\"");
}

}  // namespace tpw::api
