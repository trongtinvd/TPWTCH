// states.cpp - tpwtch-cli states FILE: takes over states the JS engine wrote (node tests/run.js --cpp-states=FILE), turns each one
// into the next one and undoes that again. The hashes must be the golden ones, and after an undo the one from before.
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
      case 0: st.editObject(id).statuses.clear(); break;
      case 1: st.editObject(id).place = {At::gy, Role::none, {}, false}; break;
      case 2: {
        Object o;
        o.id = Ref::object(Ref::Kind::ability, st.game().nextAbility ? *st.game().nextAbility + 1 : 1);
        st.editGame().nextAbility = o.id.number();
        st.addObject(o);
        auto& stack = st.editStack();
        stack.insert(stack.begin(), o.id);
        break;
      }
      case 3: st.editZone(randomBelow(rng, 20)).supports.push_back(id); break;
      case 4: st.editPlayer(randomBelow(rng, 2)).life = -3; break;
      case 5: st.editPile(At::deck, randomBelow(rng, 2)).clear(); break;
      case 6: st.editGame().rng = rng; break;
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

int states(const std::filesystem::path& file) {
  std::ifstream in(file, std::ios::binary);
  if (!in) throw std::runtime_error("cannot read " + file.string());
  Check check;
  std::unique_ptr<State> st;
  StepHasher hasher;
  std::string line, game, before;
  std::uint32_t rng = 1;
  int count = 0, undone = 0;
  while (std::getline(in, line)) {
    const Json j = Json::parse(line);
    const std::string thisGame = j.at("game").get<std::string>(), name = thisGame + ", step " + j.at("step").dump(),
                      want = j.at("hash").get<std::string>();
    const auto keep = j.at("keep").get<std::size_t>();
    // another game, or a step back since the last line: a new state, with the events that stayed
    const bool fresh = !st || game != thisGame || keep != st->events().size() || j["state"]["objs"].size() < st->objects().size();
    if (fresh) {
      auto next = std::make_unique<State>(std::make_shared<Texts>());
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
  }
  return check.report(std::to_string(count) + " states, " + std::to_string(undone) + " undone", count > 0);
}

}  // namespace tpw::cli
