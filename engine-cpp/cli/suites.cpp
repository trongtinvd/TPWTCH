// suites.cpp - tpwtch-cli suites FILE ENGINE_CPP_DIR: does again what the JS test suites did (node tests/run.js
// --cpp-suites=FILE): takes over the state before each command or spell node, runs it, and compares the answer and the hash of
// the state after it.
#include <filesystem>
#include <fstream>
#include <iostream>
#include <map>
#include <memory>
#include <stdexcept>
#include <string>

#include "cli/check.hpp"
#include "cli/look.hpp"
#include "core/hash.hpp"
#include "rules/common.hpp"
#include "state/state_json.hpp"
#include "view/view.hpp"

namespace tpw::cli {
namespace {

// gives the answers the test gave, and checks that the same questions come
struct Answers : Chooser {
  const Json& asked;
  Texts& texts;
  std::size_t next = 0;
  std::string wrong;
  Answers(const Json& a, Texts& t) : asked(a), texts(t) {}
  List ask(const Question& q) override {
    const Json got = {q.player < 0 ? Json(nullptr) : Json(q.player), toJson(Value(q.options), texts), q.n, q.min};
    if (next >= asked.size()) {
      wrong = "a question too many: " + got.dump();
      return {};
    }
    const Json& a = asked[next++];
    if (const Json want = {a[0], a[1], a[2], a[3]}; canon(got) != canon(want))
      wrong = "question " + got.dump() + ", not " + want.dump();
    return asSet(toValue(a[4], texts));
  }
};

}  // namespace

int suites(const std::filesystem::path& file, const std::filesystem::path& dir, const std::filesystem::path& write) {
  std::ofstream out;
  if (!write.empty()) out.open(write, std::ios::binary);
  std::ifstream in(file, std::ios::binary), cat(dir / "cards/catalog.json", std::ios::binary);
  if (!in || !cat) throw std::runtime_error("cannot read " + file.string() + " or the catalog");
  const Json catalog = Json::parse(cat);
  Check check;
  std::map<int, std::shared_ptr<const Pool>> pools;
  std::string line;
  int acts = 0, runs = 0, number = 0;
  while (std::getline(in, line)) {
    ++number;
    Json j = Json::parse(line);
    const int poolId = j.at("pool").get<int>();
    if (j.contains("cards")) {
      if (out.is_open()) out << line << "\n";
      LoadedPool loaded;
      for (const Json& c : j["cards"]) {
        const std::string id = c.at("id").get<std::string>();
        loaded.order.push_back(id);
        loaded.cards[id] = c;
      }
      pools[poolId] = std::make_shared<const Pool>(loaded, catalog, std::make_shared<Texts>());
      continue;
    }
    const auto& pool = pools.at(poolId);
    const bool act = j.contains("act");
    std::string name =
        j.at("name").get<std::string>() + ", line " + std::to_string(number) + ", " + (act ? j["act"] : j["run"]).dump();
    if (name.size() > 400) name = name.substr(0, 400) + "..";
    State st(pool->sharedTexts());
    Texts& texts = st.texts();
    std::string got, hash;
    try {
      become(st, j["state"]);
      for (const Json& e : j.at("events")) st.addEvent(toEvent(e, texts));
      Rules rules(pool, st);
      std::unique_ptr<Views> views;
      if (act) {
        views = std::make_unique<Views>(rules);
        ++acts;
        const Value cmd = toValue(j["act"][1], texts);
        const int p = j["act"][0].is_number_integer() ? j["act"][0].get<int>() : -1;
        const Text no = cmd.record() ? rules.act(p, *cmd.record()) : w::command;
        got = no.n ? canon(Json(texts.str(no))) : "null";
      } else {
        ++runs;
        const Json& x = j["ctx"];
        Ctx c = rules.context(x.contains("controller") && x["controller"].is_number() ? x["controller"].get<int>() : -1);
        if (x.contains("self")) c.self = toValue(x["self"], texts);
        if (x.contains("it")) c.it = toValue(x["it"], texts);
        if (x.contains("event") && x["event"].is_object()) c.run->event = toEvent(x["event"], texts);
        if (x.contains("card") && x["card"].is_object()) {
          c.run->cardId = texts.of(x["card"].at("cardId").get<std::string>());
          c.run->cardOwner = x["card"].value("owner", -1);
        }
        if (x.contains("params"))
          for (const auto& [k, v] : x["params"].items()) c.params->emplace_back(texts.of(k), toValue(v, texts));
        Answers answers(j["asked"], texts);
        if (j["asked"].is_array()) c.chooser = &answers;
        got = canon(toJson(rules.run(toTree(j["run"], texts), c), texts));
        if (answers.wrong.empty() && answers.next < answers.asked.size()) answers.wrong = "a question that did not come";
        if (!answers.wrong.empty()) got = answers.wrong;
      }
      hash = StepHasher().step(st);
      if (j.contains("seen"))
        for (std::size_t i = 0; i < kLooks.size(); ++i) {
          std::string saw;
          try {
            saw = hex(fnv(plainText(look(*views, st, kLooks[i], j["from"].get<int>()))));
          } catch (const std::exception& e) {
            saw = std::string("stopped: ") + e.what();
          }
          check.eq(name + ": " + kLooks[i], saw, j["seen"][i].get<std::string>());
          j["seen"][i] = saw;
        }
    } catch (const std::exception& e) {
      got = std::string("stopped: ") + e.what();
    }
    if (check.eq(name, got, canon(j.at("out")))) check.eq(name + ": the state after", hash, j.at("hash").get<std::string>());
    if (out.is_open()) {  // one that asks something else now is left out
      const Json now = Json::parse(got, nullptr, false);
      if (now.is_discarded()) continue;
      j["out"] = now;
      j["hash"] = hash;
      out << j.dump() << "\n";
    }
  }
  return check.report(std::to_string(acts) + " commands, " + std::to_string(runs) + " spell nodes of the suites", acts > 0);
}

}  // namespace tpw::cli
