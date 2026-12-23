// bots.cpp - tpwtch-cli bots FILE ENGINE_CPP_DIR: the greedy bot at the same moments of the golden games as in JS (node
// tests/run.js
// --cpp-bots=FILE): the same decisions, scores and reasoning.
// tpwtch-cli botgame REPLAY ENGINE_CPP_DIR [SEED]: two greedy bots play a new game with the cards, config and decks of a replay,
// and how long they thought.
#include <algorithm>
#include <chrono>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <string>

#include "bot/greedy.hpp"
#include "cli/check.hpp"
#include "cli/game.hpp"

namespace tpw::cli {
namespace {

struct Time {
  int decisions = 0, endings = 0;
  double all = 0, slowest = 0;
  std::string text() const {
    return std::to_string(decisions) + " decisions, " + std::to_string(endings) + " endings, " +
           std::to_string(static_cast<int>(all)) + " ms, slowest " + std::to_string(static_cast<int>(slowest)) + " ms";
  }
};

// a decision as the JS side writes it
Json decide(GreedyBot& bot, const State& st, int p, bool notes, Decision& d, Time& time) {
  try {
    const auto start = std::chrono::steady_clock::now();
    d = bot.choose(st, p, {}, notes);
    const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start).count();
    time.all += ms;
    time.slowest = std::max(time.slowest, ms);
    ++time.decisions;
    time.endings += d.endings;
  } catch (const std::exception& e) {
    return std::string("stopped: ") + e.what();
  }
  Json ranked = Json::array();
  for (const Record& c : d.ranked) ranked.push_back(toJson(Value(c), st.texts()));
  return {{"p", p},
          {"ranked", ranked},
          {"planned", d.planned},
          {"capped", d.capped},
          {"tried", d.tried},
          {"endings", d.endings},
          {"score", d.score ? Json(*d.score) : Json(nullptr)},
          {"base", d.base ? Json(*d.base) : Json(nullptr)},
          {"note", d.note}};
}

}  // namespace

int bots(const std::filesystem::path& file, const std::filesystem::path& dir, const std::filesystem::path& write) {
  std::ofstream out;
  if (!write.empty()) out.open(write, std::ios::binary);
  std::ifstream in(file, std::ios::binary);
  if (!in) throw std::runtime_error("cannot read " + file.string());
  Check check;
  Time time;
  for (std::string line; std::getline(in, line);) {
    Json j = Json::parse(line), done = Json::array();
    const std::string name = j.at("game").get<std::string>();
    Game game(dir, name);
    for (Json at : j.at("at")) {
      const int k = at.at("at").get<int>();
      if (k > static_cast<int>(game.rep["cmds"].size())) break;  // the game is shorter now
      game.playTo(k);
      State st(game.pool->sharedTexts());
      st.copyFrom(*game.st);
      Rules rules(game.pool, st);
      GreedyBot two[2] = {{game.pool, k * 2}, {game.pool, k * 2 + 1}};
      {  // out of time at once: the best so far, and a legal one
        const int p = st.choice() ? st.choice()->player : *st.turn()->priority;
        const Decision d = GreedyBot(game.pool, k).choose(st, p, [] { return true; });
        const bool legal = std::any_of(d.ranked.begin(), d.ranked.end(), [&](const Record& c) { return !rules.why(p, c).n; });
        check.eq(name + " " + std::to_string(k) + " cut", legal && (d.cut || d.tried < 2) ? "a legal command" : "none",
                 "a legal command");
      }
      int n = 0;
      for (Json& want : at["said"]) {
        const int p = want.at("p").get<int>();
        Decision d;
        const Json got = decide(two[p], st, p, true, d, time);
        const bool same =
            check.eq(name + " " + std::to_string(k) + " decision " + std::to_string(n++), plainText(got), plainText(want));
        want = got;
        if (!same) {
          at["said"].erase(at["said"].begin() + n, at["said"].end());
          break;
        }
        if (d.ranked.empty() || rules.act(p, d.ranked[0]).n) break;
      }
      done.push_back(at);
    }
    j["at"] = done;
    if (out.is_open()) out << j.dump() << "\n";
  }
  std::cout << time.text() << "\n";
  return check.report(std::to_string(time.decisions) + " decisions of the greedy bot", time.decisions > 0);
}

int botGame(const std::filesystem::path& file, const std::filesystem::path& dir, int seed) {
  const Json j = readFile(file), catalog = readFile(dir / "cards/catalog.json");
  const Json& rep = j.contains("replay") ? j["replay"] : j;
  LoadOptions o;
  if (rep.contains("types")) o.types = &rep["types"];
  const auto pool = std::make_shared<const Pool>(loadPool(rep.at("cards"), catalog, o), catalog, std::make_shared<Texts>());
  State st(pool->sharedTexts());
  Rules rules(pool, st);
  rules.setUp(rep.at("cfg"), rep.at("decks"));
  GreedyBot two[2] = {{pool, seed * 2 + 1}, {pool, seed * 2 + 2}};
  Check check;
  Time time;
  int n = 0;
  for (; !st.game().result && n < 1500; ++n) {
    const int p = st.choice() ? st.choice()->player : *st.turn()->priority;
    Decision d;
    const Json got = decide(two[p], st, p, true, d, time);
    if (j.contains("said") && static_cast<std::size_t>(n) < j["said"].size()) {
      Json want = j["said"][static_cast<std::size_t>(n)];
      want.erase("ms");
      if (!check.eq("decision " + std::to_string(n), plainText(got), plainText(want))) break;
    }
    if (d.ranked.empty() || rules.act(p, d.ranked[0]).n) break;
  }
  std::cout << n << " commands, turn " << st.turn()->n << ", "
            << (st.game().result ? plainText(toJson(*st.game().result, st.texts())) : "no result") << "; " << time.text() << "\n";
  return check.report("the bot game", n > 0);
}

}  // namespace tpw::cli
