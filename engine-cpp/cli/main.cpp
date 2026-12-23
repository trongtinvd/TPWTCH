// main.cpp - the command line. The only part that reads files.
//   tpwtch-cli vectors DIR   DIR = engine-cpp: checks the library against the values the JS engine gave (tests/vectors.json, made by
//                            node tests/run.js --cpp-files) and loads the cards of every golden game (tests/golden/)
#include <cstdint>
#include <exception>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <string>

#include "cards/loader.hpp"
#include "core/canon.hpp"
#include "core/hash.hpp"
#include "core/random.hpp"

namespace fs = std::filesystem;
using tpw::Json;

namespace {

Json readJson(const fs::path& file) {
  std::ifstream in(file, std::ios::binary);
  if (!in) throw std::runtime_error("cannot read " + file.string());
  return Json::parse(in);
}

int passed = 0, failed = 0;
void eq(const std::string& what, const std::string& got, const std::string& want) {
  if (got == want) {
    ++passed;
    return;
  }
  if (++failed <= 20) std::cout << "FAIL " << what << "\n  expected " << want << "\n  got      " << got << "\n";
}

std::string lines(const std::vector<std::string>& list) { return tpw::plainText(Json(list)); }

int vectors(const fs::path& dir) {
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
  std::cout << "---- " << passed << " passed, " << failed << " failed (" << cards << " cards of "
            << v.at("golden").size() << " golden files)\n";
  return failed ? 1 : 0;
}

}  // namespace

int main(int argc, char** argv) {
  try {
    if (argc == 3 && std::string(argv[1]) == "vectors") return vectors(argv[2]);
    std::cerr << "usage: tpwtch-cli vectors ENGINE_CPP_DIR\n";
    return 2;
  } catch (const std::exception& e) {
    std::cerr << "error: " << e.what() << "\n";
    return 1;
  }
}
