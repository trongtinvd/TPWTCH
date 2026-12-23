// main.cpp - the command line. The only part that reads files.
//   tpwtch-cli vectors DIR   DIR = engine-cpp: checks the small parts against kept values (tests/vectors.json) and loads the
//   cards of every
//                            golden game (tests/golden/)
//   tpwtch-cli states FILE DIR   states.cpp
//   tpwtch-cli suites FILE DIR   suites.cpp
//   tpwtch-cli views FILE DIR   views.cpp
//   tpwtch-cli bots FILE DIR   bots.cpp
//   tpwtch-cli botgame REPLAY DIR [SEED]   bots.cpp
//   tpwtch-cli games FILE DIR [SHOW]   games.cpp
//   tpwtch-cli checks FILE DIR   checks.cpp
//   tpwtch-cli scenes DIR [NAME]   scenes.cpp
//   tpwtch-cli fuzz DIR GAMES SEED   fuzz.cpp
//   tpwtch-cli replay DIR   play.cpp: writes the hashes of now into the golden games (tests/bless.sh)
//   tpwtch-cli view DIR FILE N WHAT [FROM]   what a seat sees after N commands, as JSON ("seat 0", "events 1", ..)
//   tpwtch-cli play DIR [FILE ..]   play.cpp
//   tpwtch-cli dump DIR FILE N   the state of a golden game after N commands, as JSON
#include <cstdint>
#include <exception>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <map>
#include <stdexcept>
#include <string>

#include "cards/loader.hpp"
#include "cli/check.hpp"
#include "core/canon.hpp"
#include "core/hash.hpp"
#include "core/random.hpp"
#include "view/text.hpp"

namespace fs = std::filesystem;
using tpw::Json;

namespace tpw::cli {
int states(const std::filesystem::path& file, const std::filesystem::path& dir, const std::filesystem::path& write = {});
int views(const std::filesystem::path& file, const std::filesystem::path& dir, const std::filesystem::path& write = {});
int view(const std::filesystem::path& dir, const std::string& game, int step, const std::string& what, int from);
int bots(const std::filesystem::path& file, const std::filesystem::path& dir, const std::filesystem::path& write = {});
int botGame(const std::filesystem::path& file, const std::filesystem::path& dir, int seed);
int games(const std::filesystem::path& file, const std::filesystem::path& dir, const std::string& show,
          const std::filesystem::path& write = {});
int scenes(const std::filesystem::path& dir, const std::string& only);
int fuzz(const std::filesystem::path& dir, int games, std::uint32_t seed);
int checks(const std::filesystem::path& file, const std::filesystem::path& dir, const std::filesystem::path& write = {});
int suites(const std::filesystem::path& file, const std::filesystem::path& dir, const std::filesystem::path& write = {});
int play(const std::filesystem::path& dir, std::vector<std::string> files, int dump, bool write = false);
}  // namespace tpw::cli

namespace {

Json readJson(const fs::path& file) {
  std::ifstream in(file, std::ios::binary);
  if (!in) throw std::runtime_error("cannot read " + file.string());
  return Json::parse(in);
}

std::string lines(const std::vector<std::string>& list) { return tpw::plainText(Json(list)); }

int vectors(const fs::path& dir) {
  tpw::cli::Check check;
  const auto eq = [&](const std::string& what, const std::string& got, const std::string& want) { check.eq(what, got, want); };
  const Json v = readJson(dir / "tests/vectors.json"), catalog = readJson(dir / "cards/catalog.json");
  for (const Json& x : v.at("fnv")) eq("fnv", tpw::hex(tpw::fnv(x[0].get<std::string>())), x[1].get<std::string>());
  for (const Json& x : v.at("canon")) eq("canon", tpw::canon(x[0]), x[1].get<std::string>());
  for (const Json& x : v.at("random")) {
    auto rng = x[0].get<std::uint32_t>();
    for (const Json& want : x[1])
      eq("random, seed " + x[0].dump(), std::to_string(static_cast<std::uint32_t>(tpw::random(rng) * 4294967296.0)), want.dump());
    eq("random, the generator after, seed " + x[0].dump(), std::to_string(rng), x[2].dump());
  }
  for (const Json& x : v.at("loader")) {
    const Json types = x.value("types", Json::array());
    tpw::LoadOptions o;
    o.types = &types;
    if (x.contains("bytes")) o.maxBytes = x["bytes"].get<std::size_t>();
    const auto pool = tpw::loadPool(x.at("cards"), catalog, o);
    const std::string name = "loader, " + x.at("name").get<std::string>();
    eq(name + ": the errors", lines(pool.errors), tpw::plainText(x.at("errors")));
    eq(name + ": the cards", tpw::hex(tpw::fnv(tpw::canon(Json(pool.cards)))), x.at("hash").get<std::string>());
  }
  // every card of the golden games
  const fs::path golden = dir / "tests/golden";
  int cards = 0;
  for (const auto& [file, want] : v.at("golden").items()) {
    const Json j = readJson(golden / file), &src = j.contains("replay") ? j["replay"] : j;
    tpw::LoadOptions o;
    o.types = &src.at("types");
    const auto pool = tpw::loadPool(src.at("cards"), catalog, o);
    eq(file + ": the errors", lines(pool.errors), "[]");
    eq(file + ": how many cards", std::to_string(pool.cards.size()), std::to_string(want.size()));
    for (const auto& [id, hash] : want.items()) {
      const auto it = pool.cards.find(id);
      eq(file + ", card " + id, it == pool.cards.end() ? "not loaded" : tpw::hex(tpw::fnv(tpw::canon(it->second))),
         hash.get<std::string>());
      ++cards;
    }
  }
  // the words of every card, and of random trees
  for (const auto& [file, want] : v.at("texts").items()) {
    const Json j = readJson(golden / file), &src = j.contains("replay") ? j["replay"] : j;
    tpw::LoadOptions o;
    o.types = &src.at("types");
    const auto pool = tpw::loadPool(src.at("cards"), catalog, o);
    std::map<std::string, const Json*> loaded, source;
    for (const auto& [id, c] : pool.cards) loaded[id] = &c;
    for (const Json& c : src.at("cards")) source[c.at("id").get<std::string>()] = &c;
    for (const auto& [name, cards] : {std::pair{"loaded", &loaded}, std::pair{"source", &source}}) {
      const tpw::CardText text(catalog, [cards = cards](const std::string& id) {
        const auto it = cards->find(id);
        return it == cards->end() ? nullptr : it->second;
      });
      for (const auto& [id, hash] : want.at(name).items()) {
        const Json& c = *cards->at(id);
        const std::string all = tpw::plainText(Json{text.card(c), text.typeLine(c)}) + tpw::canon(text.boxes(c));
        check.eq(file + ", the text of " + id + " (" + name + ")", tpw::hex(tpw::fnv(all)), hash.get<std::string>());
      }
      if (file == "pool.json" && name == std::string("source"))
        for (const Json& x : v.at("trees")) {
          check.eq("the words of " + x[0].dump(), text.expr(x[0]), x[1].is_null() ? "(none)" : x[1].get<std::string>());
          check.eq("for the foe, the words of " + x[0].dump(), text.expr(text.swapped(x[0])),
                   x[2].is_null() ? "(none)" : x[2].get<std::string>());
        }
    }
  }
  return check.report(std::to_string(cards) + " cards of " + std::to_string(v.at("golden").size()) + " golden files", cards > 0);
}

}  // namespace

int main(int argc, char** argv) {
  try {
    if (argc == 3 && std::string(argv[1]) == "vectors") return vectors(argv[2]);
    if (argc >= 4 && std::string(argv[1]) == "states") return tpw::cli::states(argv[2], argv[3], argc > 4 ? argv[4] : "");
    if (argc >= 4 && std::string(argv[1]) == "views") return tpw::cli::views(argv[2], argv[3], argc > 4 ? argv[4] : "");
    if (argc >= 4 && std::string(argv[1]) == "bots") return tpw::cli::bots(argv[2], argv[3], argc > 4 ? argv[4] : "");
    if (argc >= 4 && std::string(argv[1]) == "botgame")
      return tpw::cli::botGame(argv[2], argv[3], argc > 4 ? std::stoi(argv[4]) : 29);
    if (argc >= 4 && std::string(argv[1]) == "games")
      return tpw::cli::games(argv[2], argv[3], argc > 5 ? argv[5] : "", argc > 4 ? argv[4] : "");
    if (argc >= 6 && std::string(argv[1]) == "view")
      return tpw::cli::view(argv[2], argv[3], std::stoi(argv[4]), argv[5], argc > 6 ? std::stoi(argv[6]) : 0);
    if (argc >= 4 && std::string(argv[1]) == "checks") return tpw::cli::checks(argv[2], argv[3], argc > 4 ? argv[4] : "");
    if (argc >= 4 && std::string(argv[1]) == "suites") return tpw::cli::suites(argv[2], argv[3], argc > 4 ? argv[4] : "");
    if (argc >= 3 && std::string(argv[1]) == "play") return tpw::cli::play(argv[2], {argv + 3, argv + argc}, -1);
    if (argc >= 3 && std::string(argv[1]) == "replay") return tpw::cli::play(argv[2], {argv + 3, argv + argc}, -1, true);
    if (argc >= 3 && std::string(argv[1]) == "scenes") return tpw::cli::scenes(argv[2], argc > 3 ? argv[3] : "");
    if (argc == 5 && std::string(argv[1]) == "fuzz")
      return tpw::cli::fuzz(argv[2], std::stoi(argv[3]), static_cast<std::uint32_t>(std::stoul(argv[4])));
    if (argc == 5 && std::string(argv[1]) == "dump") return tpw::cli::play(argv[2], {argv[3]}, std::stoi(argv[4]));
    std::cerr << "usage: tpwtch-cli vectors ENGINE_CPP_DIR | states FILE ENGINE_CPP_DIR | suites FILE ENGINE_CPP_DIR | play "
                 "ENGINE_CPP_DIR [FILE ..] | dump ENGINE_CPP_DIR FILE N\n";
    return 2;
  } catch (const std::exception& e) {
    std::cerr << "error: " << e.what() << "\n";
    return 1;
  }
}
