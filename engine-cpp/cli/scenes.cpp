// scenes.cpp - tpwtch-cli scenes ENGINE_CPP_DIR [NAME]: small tests of cards and rules, written as data (tests/scenes/*.json,
// how: the README there): a table, what the players do, what must be true then. The cards are the ones of the game (godot/cards).
#include <algorithm>
#include <filesystem>
#include <stdexcept>
#include <string>
#include <vector>

#include "api/game.hpp"
#include "cli/check.hpp"
#include "cli/game.hpp"

namespace tpw::cli {
namespace {

struct Scene {
  Check& check;
  api::Game game;
  std::string name;

  Json view(int seat) { return game.state(seat)["view"]; }
  // a card by its id: the object a seat sees ("4_archer#2" = the second one); anything else stays as it is
  Json object(int seat, const Json& x) {
    if (!x.is_string()) return x;
    std::string id = x.get<std::string>();
    int nth = 1;
    if (const auto at = id.find('#'); at != std::string::npos) {
      nth = std::stoi(id.substr(at + 1));
      id.resize(at);
    }
    const Json v = view(seat);
    std::vector<std::pair<int, std::string>> found;
    for (const auto& [key, o] : v["objs"].items())
      if ((o.contains("cardId") && o["cardId"] == id) || (o["type"] == "summon" && o.value("source", Json()) == id))
        found.emplace_back(std::stoi(key.substr(1)), key);
    std::sort(found.begin(), found.end());
    return static_cast<int>(found.size()) >= nth ? Json(found[static_cast<std::size_t>(nth) - 1].second) : x;
  }
  Json command(const Json& step) {
    const int p = step.value("p", 0);
    if (step.contains("cast")) return {{"t", "cast"}, {"card", object(p, step["cast"])}};
    if (step.contains("attack")) return {{"t", "attack"}, {"obj", object(p, step["attack"])}};
    if (step.contains("role")) {  // the Combat or Passing spell of a player
      const Json v = view(p), &spells = v["players"][static_cast<std::size_t>(p)]["abilities"];
      for (std::size_t i = 0; i < spells.size(); ++i)
        if (spells[i].value("role", Json()) == step["role"]) return {{"t", "activate"}, {"obj", "player"}, {"i", i}};
      throw std::runtime_error("no spell with this role");
    }
    if (step.contains("activate")) {
      const Json s = game.state(p);
      for (const Json& a : s["actions"])
        if (a["t"] == "activate" && a["obj"] == object(p, step["activate"]) && (!step.contains("i") || a["i"] == step["i"]))
          return a;
      return {{"t", "activate"}, {"obj", object(p, step["activate"])}, {"i", step.value("i", 0)}};
    }
    if (step.contains("answer")) {
      Json ids = Json::array();
      for (const Json& x : step["answer"]) ids.push_back(object(p, x));
      return {{"t", "answer"}, {"ids", ids}};
    }
    return {{"t", "pass"}};
  }
  // both pass until the stack is empty and the turn player may act. A question with nothing to choose is answered
  std::string settle() {
    for (int i = 0; i < 200; ++i) {
      const int p = game.waiting();
      if (p < 0) return "";
      const Json v = view(p), &c = v["choice"];
      if (!c.is_null()) {
        if (c["options"].size() > c.value("min", c["n"]).get<std::size_t>()) return "a question waits: " + c["options"].dump();
        if (const std::string no = game.send(p, {{"t", "answer"}, {"ids", c["options"]}}); !no.empty()) return no;
        continue;
      }
      if (v["stack"].empty() && v["turn"]["player"] == p && v["turn"]["step"] == "main") return "";
      if (const std::string no = game.send(p, {{"t", "pass"}}); !no.empty()) return "pass: " + no;
    }
    return "it does not end";
  }
  Json fact(const std::string& what, const std::string& of) {
    const Json now = view(0);
    if (what == "life" || what == "ap") {
      Json out = Json::array();
      for (const Json& p : now["players"]) out.push_back(p[what].is_number() ? Json(p[what].get<double>()) : p[what]);
      return out;
    }
    if (what == "stack") return now["stack"].size();
    if (what == "turn") return now["turn"]["player"];
    if (what == "winner") return now["result"].is_null() ? Json(nullptr) : now["result"]["winner"];
    if (what == "hand" || what == "deck") {
      Json out = Json::array();
      for (const Json& p : now["players"]) out.push_back(p["counts"][what]);
      return out;
    }
    if (what == "asked") {
      const int p = game.waiting();
      return p >= 0 && !view(p)["choice"].is_null() ? Json(p) : Json(nullptr);
    }
    for (const int seat : {0, 1}) {
      const Json v = view(seat), id = object(seat, of);
      if (!id.is_string() || !v["objs"].contains(id.get<std::string>())) continue;
      const Json& o = v["objs"][id.get<std::string>()];
      if (what == "place") return o["place"]["at"] == "board" ? o["place"]["zone"] : o["place"]["at"];
      if (what == "controller") return o["controller"];
      return o.contains(what) && o[what].is_number() ? Json(o[what].get<double>()) : o.value(what, Json());
    }
    return "not there";
  }
  void run(const Json& steps) {
    int n = 0;
    for (const Json& step : steps) {
      const std::string where = name + ", step " + std::to_string(++n);
      if (step.contains("expect")) {
        for (const auto& [what, want] : step["expect"].items())
          if (want.is_object())
            for (const auto& [of, x] : want.items())
              check.eq(where + ": " + what + " of " + of, number(fact(what, of)), number(x));
          else
            check.eq(where + ": " + what, number(fact(what, "")), number(want));
      } else if (step.contains("settle")) {
        if (!check.eq(where + " " + step.dump(), settle(), "")) return;
      } else if (step.contains("refused")) {
        const Json& no = step["refused"];
        check.eq(where + " " + step.dump(), game.send(no.value("p", 0), command(no)).empty() ? "done" : "refused", "refused");
      } else if (!check.eq(where + " " + step.dump(), game.send(step.value("p", 0), command(step)), "")) {
        return;
      }
    }
  }
  static std::string number(const Json& x) {  // 3 and 3.0 are the same
    if (x.is_number()) return numberText(x.get<double>());
    if (!x.is_array()) return plainText(x);
    std::string out;
    for (const Json& y : x) out += number(y) + " ";
    return out;
  }
};

}  // namespace

// the cards, stages and types of the game, as Library loads them
Json gameFiles(const std::filesystem::path& dir) {
  const std::filesystem::path godot = dir / "../godot";
  Json out = {{"cards", Json::array()}, {"types", Json::array()}, {"stages", Json::array()}};
  for (const char* k : {"cards", "stages"}) {
    const Json index = readFile(godot / k / "index.json");
    for (const Json& id : index.at(k)) out[k].push_back(readFile(godot / k / (id.get<std::string>() + ".json")));
  }
  const Json types = readFile(godot / "config/types/index.json");
  for (const Json& f : types.at("files")) out["types"].push_back(readFile(godot / "config/types" / f.get<std::string>()));
  return out;
}

int scenes(const std::filesystem::path& dir, const std::string& only) {
  const Json catalog = readFile(dir / "cards/catalog.json"), files = gameFiles(dir);
  std::vector<std::filesystem::path> list;
  for (const auto& x : std::filesystem::directory_iterator(dir / "tests/scenes"))
    if (x.path().extension() == ".json") list.push_back(x.path());
  std::sort(list.begin(), list.end());
  Check check;
  int n = 0;
  for (const auto& path : list) {
    const Json all = readFile(path);
    for (const Json& j : all) {
      const std::string name = path.stem().string() + ": " + j.at("name").get<std::string>();
      if (!only.empty() && name.find(only) == std::string::npos) continue;
      ++n;
      try {
        Json with = files;
        for (const Json& c : j.value("cards", Json::array())) with["cards"].push_back(c);
        const api::Cards cards(catalog, with);
        Json table = {{"ap", {9, 9}}, {"first", 0}};
        table.update(j.value("table", Json::object()));
        Json options = {{"seed", 1}, {"shuffle", false}, {"cfg", {{"hand", 0}}}, {"setup", table}};
        for (int p = 0; p < 2; ++p)
          options["decks"].push_back(
              {{"cards", j.value("deck", Json{"1_red_hummingbird", "8_black_hawk", "7_bolt", "10_superbolt"})},
               {"avatar", j.value("avatar", "93_village_maiden")}});
        if (j.contains("stage")) options["stage"] = j["stage"];
        Scene scene{check, api::Game(cards, options), name};
        if (check.eq(name + ", the start", scene.settle(), "")) scene.run(j.at("do"));
      } catch (const std::exception& e) {
        check.eq(name, e.what(), "");
      }
    }
  }
  return check.report(std::to_string(n) + " scenes", n > 0);
}

}  // namespace tpw::cli
