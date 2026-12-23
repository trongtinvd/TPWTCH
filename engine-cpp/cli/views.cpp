// views.cpp - tpwtch-cli views FILE ENGINE_CPP_DIR: plays the golden games and compares what the seats see with the hashes the JS
// engine wrote (node tests/run.js --cpp-views=FILE). tpwtch-cli view prints one of them.
#include <filesystem>
#include <fstream>
#include <iostream>
#include <memory>
#include <stdexcept>
#include <string>

#include "cli/check.hpp"
#include "cli/look.hpp"
#include "core/hash.hpp"
#include "view/view.hpp"

namespace tpw::cli {
namespace {

Json readFile(const std::filesystem::path& f) {
  std::ifstream in(f, std::ios::binary);
  if (!in) throw std::runtime_error("cannot read " + f.string());
  return Json::parse(in);
}

struct Game {  // a golden game being played
  Json rep;
  std::shared_ptr<const Pool> pool;
  std::unique_ptr<State> st;
  std::unique_ptr<Rules> rules;
  std::unique_ptr<Views> views;
  int done = 0;
  Game(const std::filesystem::path& dir, const std::string& file) : rep(readFile(dir / "tests/golden" / file).at("replay")) {
    const Json catalog = readFile(dir / "cards/catalog.json"),
               src = rep["cards"].is_string() ? readFile(dir / "tests/golden/pool.json") : rep;
    LoadOptions o;
    o.types = &src.at("types");
    pool = std::make_shared<const Pool>(loadPool(src.at("cards"), catalog, o), catalog, std::make_shared<Texts>());
    st = std::make_unique<State>(pool->sharedTexts());
    rules = std::make_unique<Rules>(pool, *st);
    views = std::make_unique<Views>(*rules);
    rules->setUp(rep.at("cfg"), rep.at("decks"));
  }
  void playTo(int step) {
    for (; done < step; ++done) {
      const Json& c = rep["cmds"].at(static_cast<std::size_t>(done));
      const Value cmd = toValue(c.at("cmd"), st->texts());
      if (const Text no = rules->act(c.at("p").get<int>(), *cmd.record()); no.n)
        throw std::runtime_error("refused: " + st->texts().str(no));
    }
  }
  Json look(const std::string& what, int from) { return cli::look(*views, *st, what, from); }
};

}  // namespace

int views(const std::filesystem::path& file, const std::filesystem::path& dir) {
  std::ifstream in(file, std::ios::binary);
  if (!in) throw std::runtime_error("cannot read " + file.string());
  Check check;
  int moments = 0;
  for (std::string line; std::getline(in, line);) {
    const Json j = Json::parse(line);
    const std::string name = j.at("game").get<std::string>();
    Game game(dir, name);
    for (const Json& at : j.at("at")) {
      const int step = at[0].get<int>(), from = at[1].get<int>();
      game.playTo(step);
      ++moments;
      for (std::size_t i = 0; i < j["what"].size(); ++i) {
        const std::string what = j["what"][i].get<std::string>();
        std::string got;
        try {
          got = hex(fnv(plainText(game.look(what, from))));
        } catch (const std::exception& e) {
          got = std::string("stopped: ") + e.what();
        }
        check.eq(name + " " + std::to_string(step) + " \"" + what + "\" " + std::to_string(from), got,
                 at[i + 2].get<std::string>());
      }
    }
  }
  return check.report(std::to_string(moments) + " moments of the golden games", moments > 0);
}

int view(const std::filesystem::path& dir, const std::string& name, int step, const std::string& what, int from) {
  Game game(dir, name);
  game.playTo(step);
  std::cout << plainText(game.look(what, from)) << "\n";
  return 0;
}

}  // namespace tpw::cli
