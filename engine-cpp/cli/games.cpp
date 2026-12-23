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

int games(const std::filesystem::path& file, const std::filesystem::path& dir, const std::string& show,
          const std::filesystem::path& write) {
  std::ofstream out;
  if (!write.empty()) out.open(write, std::ios::binary);
  std::ifstream in(file, std::ios::binary);
  if (!in) throw std::runtime_error("cannot read " + file.string());
  Check check;
  std::string line;
  std::getline(in, line);
  Json first = Json::parse(line);
  const api::Cards cards(readFile(dir / "cards/catalog.json"), first.at("files"));
  check.eq("the cards of the deck builder", difference(cards.list(), first.at("list")), "");
  check.eq("the avatars", difference(cards.avatars(), first.at("avatars")), "");
  int messages = 0, finished = 0;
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
  {  // a test table
    const Json deck = cards.fullPool(), setup = {{"hand", {{"3_zap"}, Json::array()}},
                                                 {"gy", {Json::array(), {"2_heal", "54_tearlaments_kitkallos"}}},
                                                 {"board",
                                                  {{{"zone", "z0f2"}, {"cards", {"4_archer", "9_shield_army", "2_heal"}}},
                                                   {{"zone", "z1f0"}, {"cards", {"116_stone_wall"}}}}},
                                                 {"life", {7, nullptr}},
                                                 {"ap", {3, 1}},
                                                 {"first", 0}};
    const Json o = {{"seed", 5}, {"decks", {deck, deck}}, {"cfg", {{"hand", 0}}}, {"setup", setup}};
    api::Game g(cards, o);
    const Json v = g.state(0).at("view");
    const auto name = [&](const Json& id) { return v["objs"][id.get<std::string>()]["name"].get<std::string>(); };
    const auto names = [&](const Json& ids) {
      std::string out;
      for (const Json& id : ids) out += name(id) + "; ";
      return out;
    };
    check.eq("table: the hand", names(v["piles"]["hand"][0]), "Zap; ");
    check.eq("table: the foe's graveyard", names(v["piles"]["gy"][1]), "Heal; Tearlaments Kitkallos; ");
    check.eq("table: a main summon", name(v["zones"]["z0f2"]["main"]), "Archer");
    check.eq("table: beneath it", names(v["zones"]["z0f2"]["supports"]), "Shield Army; Heal; ");
    check.eq("table: a token", name(v["zones"]["z1f0"]["main"]), "Stone Wall");
    check.eq("table: life, turn, points",
             std::to_string(v["players"][0]["life"].get<int>()) + " " + v["turn"]["player"].dump() + " " +
                 v["players"][0]["ap"].dump() + " " + v["players"][1]["ap"].dump(),
             "7 0 3 1");
    check.eq("table: its replay is the same game", plainText(api::Game(cards.catalog(), g.replay()).state(0)["view"]["zones"]),
             plainText(v["zones"]));
    std::string why;
    Json wrong = o;
    wrong["setup"]["board"][0]["cards"] = {"3_zap"};
    try {
      api::Game bad(cards, wrong);
    } catch (const std::exception& e) {
      why = e.what();
    }
    check.eq("table: a spell is no summon", why, "Zap cannot be a main summon there");
  }
  if (out.is_open()) {
    first["list"] = cards.list();
    first["avatars"] = cards.avatars();
    out << first.dump() << "\n";
  }
  while (std::getline(in, line)) {
    Json j = Json::parse(line), done = Json::array();
    const std::string name = "game " + j.at("name").get<std::string>();
    api::Game game(cards, j.at("game"));
    int n = 0;
    std::string refused;
    for (Json step : j.at("steps")) {
      const std::string where = name + " " + std::to_string(n++);
      if (!step["p"].is_null()) {  // the first messages come before any command
        if (game.botDue())
          check.eq(where + " sent", std::string(game.botSend() ? "yes" : "no"), std::string("yes"));
        else
          check.eq(where + " sent", refused = game.send(step["p"].get<int>(), step["cmd"], game.rev()), std::string());
        if (!refused.empty()) break;
        check.eq(where + " command", plainText(game.replay()["cmds"].back()["cmd"]), plainText(step["cmd"]));
      }
      bool ok = true;
      for (int s = 0; s < 2; ++s) {
        Json got = game.state(s);
        got.erase("bot");
        for (Json& e : got["log"]) finished += static_cast<int>(e.value("done", Json::array()).size()), e.erase("done");
        const std::string text = plainText(got);
        if (show == where + " " + std::to_string(s)) std::cout << text << "\n";
        ok = check.eq(where + " seat " + std::to_string(s), hex(fnv(text)),
                      step["seen"][static_cast<std::size_t>(s)].get<std::string>()) &&
             ok;
        step["seen"][static_cast<std::size_t>(s)] = hex(fnv(text));
        ++messages;
      }
      if (!ok && !out.is_open()) break;
      if (out.is_open() && !step["p"].is_null()) step["cmd"] = game.replay()["cmds"].back()["cmd"];
      done.push_back(step);
    }
    if (j.contains("end")) check.eq(name + " replay", plainText(game.replay()["end"]), plainText(j["end"]));
    if (out.is_open()) {
      j["steps"] = done;
      if (j.contains("end")) j["end"] = game.replay()["end"];
      out << j.dump() << "\n";
    }
    // the same game from its replay
    const Json rep = game.replay();
    api::Game again(cards.catalog(), rep);
    check.eq(name + " from its replay", plainText(again.replay()["end"]), plainText(rep["end"]));
  }
  check.eq("the logs say what resolved", finished > 100 ? "yes" : "no", "yes");
  return check.report(std::to_string(messages) + " messages of whole games", messages > 0);
}

}  // namespace tpw::cli
