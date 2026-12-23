// states.cpp - tpwtch-cli states FILE ENGINE_CPP_DIR: takes over states the JS engine wrote (node tests/run.js
// --cpp-states=FILE), turns each one into the next one and undoes that again. The hashes must be the golden ones, and after an
// undo the one from before. Then it asks each state what JS asked it (values of cards, random trees that only read): the answers
// must be the same.
#include <cstdint>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <memory>
#include <stdexcept>
#include <string>
#include <vector>

#include "cli/check.hpp"
#include "core/random.hpp"
#include "rules/rules.hpp"
#include "state/state.hpp"
#include "state/state_json.hpp"

namespace tpw::cli {
namespace {

// changes a bit of everything, as a trial would
void scramble(State& st, std::uint32_t& rng) {
  for (int i = 0; i < 30; ++i) {
    const auto& objs = st.objects();
    const Ref id = objs[static_cast<std::size_t>(randomBelow(rng, static_cast<int>(objs.size())))].id;
    switch (randomBelow(rng, 10)) {
      case 0:
        st.editObject(id).statuses.clear();
        break;
      case 1:
        st.editObject(id).place = {At::gy, Role::none, {}, false};
        break;
      case 2: {
        Object o;
        o.id = Ref::object(Ref::Kind::ability, st.game().nextAbility ? *st.game().nextAbility + 1 : 1);
        st.editGame().nextAbility = o.id.number();
        st.addObject(o);
        auto& stack = st.editStack();
        stack.insert(stack.begin(), o.id);
        break;
      }
      case 3:
        st.editZone(randomBelow(rng, 20)).supports.push_back(id);
        break;
      case 4:
        st.editPlayer(randomBelow(rng, 2)).life = -3;
        break;
      case 5:
        st.editPile(At::deck, randomBelow(rng, 2)).clear();
        break;
      case 6:
        st.editGame().rng = rng;
        break;
      case 7:
        st.editChoice() = {};
        st.editPending().clear();
        break;
      case 8:
        st.editTurn() = {};
        st.editActionPoints() = {};
        st.editSecrets() = {};
        break;
      default:
        if (!st.events().empty()) st.addEvent(st.events().front());
    }
  }
}

Json eventJson(const Event& e, const Texts& texts) {
  Json x = Json::object();
  for (const auto& [k, v] : *e) x[texts.str(k)] = toJson(v, texts);
  return x;
}

}  // namespace

int states(const std::filesystem::path& file, const std::filesystem::path& dir, const std::filesystem::path& write) {
  std::ofstream out;
  if (!write.empty()) out.open(write, std::ios::binary);
  std::ifstream in(file, std::ios::binary);
  if (!in) throw std::runtime_error("cannot read " + file.string());
  Check check;
  std::unique_ptr<State> st;
  StepHasher hasher;
  std::string line, game, before;
  std::uint32_t rng = 1;
  int count = 0, undone = 0, asked = 0;
  const auto read = [&](const std::string& name) {
    std::ifstream f(dir / name, std::ios::binary);
    if (!f) throw std::runtime_error("cannot read " + (dir / name).string());
    return Json::parse(f);
  };
  const Json catalog = read("cards/catalog.json"), realCards = read("tests/golden/pool.json");
  std::shared_ptr<const Pool> pool;
  while (std::getline(in, line)) {
    Json j = Json::parse(line);
    const std::string thisGame = j.at("game").get<std::string>(), name = thisGame + ", step " + j.at("step").dump(),
                      want = j.at("hash").get<std::string>();
    const auto keep = j.at("keep").get<std::size_t>();
    // another game, or a step back since the last line: a new state, with the events that stayed
    const bool fresh = !st || game != thisGame || keep != st->events().size() || j["state"]["objs"].size() < st->objects().size();
    if (game != thisGame) {  // the cards of that game
      const Json rep = read("tests/golden/" + thisGame)["replay"];
      const Json& src = rep["cards"].is_string() ? realCards : rep;
      LoadOptions o;
      o.types = &src.at("types");
      pool = std::make_shared<const Pool>(loadPool(src.at("cards"), catalog, o), catalog, std::make_shared<Texts>());
    }
    if (fresh) {
      auto next = std::make_unique<State>(pool->sharedTexts());
      for (std::size_t i = 0; i < keep; ++i) next->addEvent(toEvent(eventJson(st->events()[i], st->texts()), next->texts()));
      st = std::move(next);
    }
    game = thisGame;
    const auto change = [&] {
      become(*st, j["state"]);
      for (const Json& e : j.at("events")) st->addEvent(toEvent(e, st->texts()));
    };
    if (!fresh) {
      {
        Trial trial(*st);
        change();
        const std::string there = hasher.step(*st);
        check.eq(name + ", tried", there, want);
        {
          Trial inner(*st);
          scramble(*st, rng);
          {
            Trial kept(*st);
            scramble(*st, rng);
            kept.keep();
          }
          scramble(*st, rng);
          check.eq(name + ", scrambled: another hash", hasher.step(*st) == there ? "no" : "yes", "yes");
        }
        check.eq(name + ", the inner trial undone", hasher.step(*st), there);
      }
      check.eq(name + ", undone", hasher.step(*st), before);
      ++undone;
    }
    change();
    before = hasher.step(*st);
    if (!check.eq(name, before, want) && check.failed <= 20) {
      Json w = j["state"], objs = Json::object();
      for (const Json& o : w["objs"]) objs[o["id"].get<std::string>()] = o;
      w["objs"] = objs;
      w["events"] = nullptr;
      const std::string d = difference(toJson(*st, nullptr), w);
      std::cout << "  " << (d.empty() ? "(in the events)" : d) << "\n";
    }
    ++count;
    Rules rules(pool, *st);
    for (Json& q : j["asks"]) {
      std::string got;
      try {
        Ctx c = rules.context(q[1].get<int>());
        if (const Object* self = q[2].is_string() ? st->find(Ref::parse(q[2].get<std::string>())) : nullptr) {
          c.self = self->id;
          c.run->cardId = self->cardId ? *self->cardId : self->sourceCard ? *self->sourceCard : Text{};
          c.run->cardOwner = self->owner;
        }
        got = canon(toJson(rules.run(toTree(q[0], st->texts()), c), st->texts()));
      } catch (const std::exception& e) {
        got = std::string("threw: ") + e.what();
      }
      check.eq(name + ", " + q[0].dump() + " for player " + q[1].dump() + ", self " + q[2].dump(), got, canon(q[3]));
      if (const Json now = Json::parse(got, nullptr, false); !now.is_discarded()) q[3] = now;
      ++asked;
    }
    if (out.is_open()) out << j.dump() << "\n";
  }
  return check.report(
      std::to_string(count) + " states, " + std::to_string(undone) + " undone, " + std::to_string(asked) + " questions",
      count > 0);
}

}  // namespace tpw::cli
