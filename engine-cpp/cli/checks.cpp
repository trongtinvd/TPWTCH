// checks.cpp - tpwtch-cli checks FILE ENGINE_CPP_DIR: cards, most of them with mistakes, and what the JS card check says of them
// (node tests/run.js --cpp-check=FILE).
#include <filesystem>
#include <fstream>
#include <map>
#include <sstream>
#include <string>

#include "api/cards.hpp"
#include "cards/check.hpp"
#include "cli/check.hpp"
#include "cli/game.hpp"

namespace tpw::cli {

namespace {

// what the makers ask (api::Cards::check): the files of the game are complete, the mistakes are found
void makers(Check& check, const std::filesystem::path& dir, const Json& catalog, const std::map<std::string, Json>& files) {
  const auto read = [&](const std::string& f) { return readFile(dir / "../godot" / (f + ".json")); };
  Json all = {{"cards", Json::array()}, {"types", Json::array()}, {"stages", Json::array()}};
  for (const auto& [id, c] : files) all["cards"].push_back(c);
  const Json types = read("config/types/index"), stages = read("stages/index");
  for (const Json& f : types.at("files")) all["types"].push_back(readFile(dir / "../godot/config/types" / f.get<std::string>()));
  const api::Cards cards(catalog, all);
  const auto problems = [&](const Json& x, bool stage) {
    std::string out;
    const Json found = cards.check(x, stage);
    for (const Json& p : found["problems"])
      if (p["level"] != "warn") out += plainText(p["path"]) + " " + p["msg"].get<std::string>() + "; ";
    return out;
  };
  for (const auto& [id, c] : files) check.eq("the card file " + id, problems(c, false), "");
  for (const Json& id : stages.at("stages")) {
    Json s = read("stages/" + id.get<std::string>());
    check.eq("the stage file " + id.get<std::string>(), problems(s, true), "");
    const Json seen = cards.check(s, true);
    check.eq("its spells have a text", std::to_string(seen["boxes"].size()),
             std::to_string(s["activate"].size() + s["trigger"].size() + s["passive"].size()));
    check.eq("its descriptions are up to date", plainText(seen["nodes"]["trigger.0.desc"]["old"]), "false");
    s["trigger"][0]["effect"].push_back(nullptr);
    check.eq("an empty slot", problems(s, true), "[\"trigger\",0,\"effect\",2] empty action slot; ");
    check.eq("an outdated text", plainText(cards.check(s, true)["nodes"]["trigger.0.desc"]["old"]), "true");
    s["trigger"][0]["effect"].erase(2);
    s["trigger"][0]["role"] = "value";
    check.eq("a role on a stage", problems(s, true).empty() ? "no problem" : "found", "found");
  }
  Json boss = files.at("93_village_maiden");
  boss["passive"][0]["effect"].push_back({"capsule", "no_such_card"});
  check.eq("a capsule of no card", problems(boss, false).empty() ? "no problem" : "found", "found");
}

}  // namespace

int checks(const std::filesystem::path& file, const std::filesystem::path& dir) {
  std::ifstream in(file, std::ios::binary);
  if (!in) throw std::runtime_error("cannot read " + file.string());
  const Json catalog = readFile(dir / "cards/catalog.json"), index = readFile(dir / "../godot/cards/index.json");
  std::map<std::string, Json> cards;
  for (const Json& id : index.at("cards")) cards[id] = readFile(dir / "../godot/cards" / (id.get<std::string>() + ".json"));
  const auto find = [&](const std::string& id) {
    const auto it = cards.find(id);
    return it == cards.end() ? nullptr : &it->second;
  };
  Check check;
  int n = 0;
  for (std::string line; std::getline(in, line); ++n) {
    const Json x = Json::parse(line), &card = x.at("card");
    const std::string name = "card " + std::to_string(n) + " " + plainText(card.at("id")) + ": ";
    check.eq(name + "problems", plainText(checkCard(catalog, card)), plainText(x.at("problems")));
    for (const auto& [path, want] : x.at("of").items()) {
      Json at = card;
      std::stringstream keys(path);
      std::string key, last;
      while (std::getline(keys, key, '.')) {
        if (!last.empty()) {
          const Json next = at.is_array() ? at[std::stoul(last)] : at[last];
          at = next;
        }
        last = key;
      }
      const Json got = describedNodes(catalog, at, last, find);
      check.eq(name + path, plainText({got["of"], got.value("caps", Json())}), plainText(want));
    }
  }
  makers(check, dir, catalog, cards);
  return check.report(std::to_string(n) + " cards", n > 0);
}

}  // namespace tpw::cli
