// game.hpp - a golden game being played, for the checks that look at it on the way
#pragma once
#include <filesystem>
#include <fstream>
#include <memory>
#include <stdexcept>
#include <string>

#include "rules/rules.hpp"
#include "view/view.hpp"

namespace tpw::cli {

inline Json readFile(const std::filesystem::path& f) {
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
};

}  // namespace tpw::cli
