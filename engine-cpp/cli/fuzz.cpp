// fuzz.cpp - tpwtch-cli fuzz ENGINE_CPP_DIR GAMES SEED: random games with random decks of the cards of the game, played by random
// legal commands. No command may stop the engine, every command that is offered works, and the replay ends the same.
#include <algorithm>
#include <filesystem>
#include <stdexcept>
#include <string>

#include "api/game.hpp"
#include "cli/check.hpp"
#include "cli/game.hpp"
#include "core/random.hpp"

namespace tpw::cli {

Json gameFiles(const std::filesystem::path& dir);

int fuzz(const std::filesystem::path& dir, int games, std::uint32_t seed) {
  const Json catalog = readFile(dir / "cards/catalog.json");
  const api::Cards cards(catalog, gameFiles(dir));
  const Json pool = cards.fullPool(), avatars = cards.avatars(), stages = cards.stages();
  Check check;
  int commands = 0;
  for (int g = 0; g < games; ++g, ++seed) {
    std::uint32_t rng = seed * 7919u + 1u;
    const auto below = [&](std::size_t n) { return static_cast<std::size_t>(random(rng) * static_cast<double>(n)); };
    const auto some = [&](Json from, std::size_t n) {
      Json out = Json::array();
      while (out.size() < n && !from.empty()) {
        const std::size_t i = below(from.size());
        out.push_back(from[i]);
        from.erase(i);
      }
      return out;
    };
    const std::string name = "seed " + std::to_string(seed);
    Json options = {{"seed", seed}, {"cfg", {{"drawAction", 1}}}};
    for (int p = 0; p < 2; ++p)
      options["decks"].push_back({{"cards", some(pool["cards"], 30)},
                                  {"extra", some(pool["extra"], 8)},
                                  {"avatar", avatars[below(avatars.size())]["id"]}});
    if (below(3) == 0 && !stages.empty()) options["stage"] = stages[below(stages.size())]["id"];
    std::string last;
    try {
      api::Game game(cards, options);
      for (int n = 0; n < 250 && game.waiting() >= 0; ++n) {
        const int p = game.waiting();
        const Json s = game.state(p), &choice = s["view"]["choice"];
        game.state(1 - p);
        Json cmd;
        if (!choice.is_null()) {
          const auto most = std::min(choice["n"].get<std::size_t>(), choice["options"].size());
          const auto least = std::min(most, choice.value("min", choice["n"]).get<std::size_t>());
          cmd = {{"t", "answer"}, {"ids", some(choice["options"], least + below(most - least + 1))}};
        } else {
          Json can = s["actions"];
          if (can.empty()) throw std::runtime_error("nothing to do");
          cmd = can[below(can.size())];
        }
        last = " after " + std::to_string(n) + " commands, " + cmd.dump();
        const std::string no = game.send(p, cmd);
        // not every set of answers is one (names, materials): then the first ones, or a step back
        if (!no.empty() && (choice.is_null() || no.rfind("threw", 0) == 0)) throw std::runtime_error(no);
        if (!no.empty()) {
          cmd["ids"] = Json::array();
          for (std::size_t i = 0; i < choice.value("min", choice["n"]).get<std::size_t>() && i < choice["options"].size(); ++i)
            cmd["ids"].push_back(choice["options"][i]);
          if (!game.send(p, cmd).empty() && !game.send(p, {{"t", "cancel"}}).empty() && !game.send(p, {{"t", "back"}}).empty())
            throw std::runtime_error("a question without an answer: " + choice["options"].dump());
        }
        ++commands;
      }
      const Json rep = game.replay();
      last = " in its replay";
      check.eq(name, api::Game(catalog, rep).replay()["end"]["hash"].get<std::string>(), rep["end"]["hash"].get<std::string>());
    } catch (const std::exception& e) {
      check.eq(name + last, e.what(), "");
    }
  }
  return check.report(std::to_string(commands) + " random commands in " + std::to_string(games) + " games", commands > 0);
}

}  // namespace tpw::cli
