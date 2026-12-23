// games.cpp - tpwtch-cli games FILE ENGINE_CPP_DIR: whole games through the API (api/game.hpp), as a client plays them, compared
// with the JS game manager (node tests/run.js --cpp-games=FILE): every message to both seats, the words of their logs, the bots'
// commands.
#include <filesystem>
#include <fstream>
#include <iostream>
#include <string>

#include "api/game.hpp"
#include "cli/check.hpp"
#include "cli/game.hpp"
#include "core/hash.hpp"

namespace tpw::cli {

int games(const std::filesystem::path& file, const std::filesystem::path& dir, const std::string& show) {
  std::ifstream in(file, std::ios::binary);
  if (!in) throw std::runtime_error("cannot read " + file.string());
  Check check;
  std::string line;
  std::getline(in, line);
  const Json first = Json::parse(line);
  const api::Cards cards(readFile(dir / "cards/catalog.json"), first.at("files"));
  check.eq("the cards of the deck builder", difference(cards.list(), first.at("list")), "");
  check.eq("the avatars", difference(cards.avatars(), first.at("avatars")), "");
  int messages = 0;
  {  // lives of their own, and what is left of a deck
    const Json deck = cards.fullPool();
    api::Game g(cards, {{"seed", 5}, {"decks", {deck, deck}}, {"lives", {70, nullptr}}, {"bots", {"greedy", "greedy"}}});
    const Json players = g.state(0).at("view").at("players");
    check.eq("a life of its own",
             std::to_string(players[0]["life"].get<int>()) + " " + std::to_string(players[1]["life"].get<int>()), "70 20");
    const auto count = [&] { return g.left(0)["cards"].size() + g.left(0)["extra"].size(); };
    const std::size_t all = deck["cards"].size() + deck["extra"].size();
    check.eq("the whole deck is left at first", std::to_string(count()), std::to_string(all));
    for (int i = 0; i < 300 && g.botDue(); ++i) g.botSend();
    std::size_t away = 0;  // on the board, in the graveyard, exiled: the cards seat 0 sees that it owns
    const Json view = g.state(0).at("view");
    for (const char* pile : {"gy", "exile"}) away += view["piles"][pile][0].size();
    check.eq("a card played is not left", count() < all && away > 0 && count() + away <= all ? "yes" : "no", "yes");
    const Json rep = g.replay();
    check.eq("from its replay", plainText(api::Game(cards.catalog(), rep).replay()["end"]), plainText(rep["end"]));
  }
  while (std::getline(in, line)) {
    const Json j = Json::parse(line);
    const std::string name = "game " + j.at("name").get<std::string>();
    api::Game game(cards, j.at("game"));
    int n = 0;
    for (const Json& step : j.at("steps")) {
      const std::string where = name + " " + std::to_string(n++);
      if (!step["p"].is_null()) {  // the first messages come before any command
        if (game.botDue())
          check.eq(where + " sent", std::string(game.botSend() ? "yes" : "no"), std::string("yes"));
        else
          check.eq(where + " sent", game.send(step["p"].get<int>(), step["cmd"], game.rev()), std::string());
        check.eq(where + " command", plainText(game.replay()["cmds"].back()["cmd"]), plainText(step["cmd"]));
      }
      bool ok = true;
      for (int s = 0; s < 2; ++s) {
        Json got = game.state(s);
        got.erase("bot");
        const std::string text = plainText(got);
        if (show == where + " " + std::to_string(s)) std::cout << text << "\n";
        ok = check.eq(where + " seat " + std::to_string(s), hex(fnv(text)),
                      step["seen"][static_cast<std::size_t>(s)].get<std::string>()) &&
             ok;
        ++messages;
      }
      if (!ok) break;
    }
    if (j.contains("end")) check.eq(name + " replay", plainText(game.replay()["end"]), plainText(j["end"]));
    // the same game from its replay
    const Json rep = game.replay();
    api::Game again(cards.catalog(), rep);
    check.eq(name + " from its replay", plainText(again.replay()["end"]), plainText(rep["end"]));
  }
  return check.report(std::to_string(messages) + " messages of whole games", messages > 0);
}

}  // namespace tpw::cli
