// play.cpp - tpwtch-cli play ENGINE_CPP_DIR [FILE or FOLDER ..]: plays the golden games (tests/golden/, or only these files) and
// compares the hash after the setup and after every command with the one the JS engine gave. The first one that differs names the
// game and the command.
#include <algorithm>
#include <chrono>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <memory>
#include <stdexcept>
#include <string>
#include <vector>

#include "cli/check.hpp"
#include "rules/rules.hpp"
#include "state/state_json.hpp"

namespace tpw::cli {
namespace {

Json readFile(const std::filesystem::path& f) {
  std::ifstream in(f, std::ios::binary);
  if (!in) throw std::runtime_error("cannot read " + f.string());
  return Json::parse(in);
}
std::shared_ptr<const Pool> makePool(const Json& src, const Json& catalog) {
  LoadOptions o;
  o.types = &src.at("types");
  return std::make_shared<const Pool>(loadPool(src.at("cards"), catalog, o), catalog, std::make_shared<Texts>());
}

}  // namespace

// write: the files get the hashes of now (a game stops where a command is refused). dump: stop after that many commands (0 =
// after the setup) and print the state
int play(const std::filesystem::path& dir, std::vector<std::string> files, int dump, bool write) {
  const Json catalog = readFile(dir / "cards/catalog.json"), real = readFile(dir / "tests/golden/pool.json");
  const std::filesystem::path golden = dir / "tests/golden";
  if (files.empty()) files.push_back(golden.string());
  std::vector<std::filesystem::path> list;  // a file by its name is one of the golden set
  for (const std::string& f : files) {
    const std::filesystem::path p = std::filesystem::exists(f) ? std::filesystem::path(f) : golden / f;
    if (!std::filesystem::is_directory(p)) {
      list.push_back(p);
      continue;
    }
    for (const auto& x : std::filesystem::directory_iterator(p))
      if (x.path().filename().string().rfind("golden-", 0) == 0) list.push_back(x.path());
  }
  std::sort(list.begin(), list.end());
  Check check;
  int games = 0, commands = 0;
  double seconds = 0;
  for (const std::filesystem::path& path : list) {
    const std::string file = path.filename().string();
    Json j = readFile(path);
    const Json &rep = j.at("replay"), &want = j.at("hashes"), &cmds = rep.at("cmds");
    const auto pool = makePool(rep.at("cards").is_string() ? real : rep, catalog);
    State st(pool->sharedTexts());
    Rules rules(pool, st);
    StepHasher hasher;
    std::string wrong;
    Json now = Json::array();
    std::size_t i = 0;  // hashes compared
    const auto compare = [&] {
      const std::string got = hasher.step(st);
      now.push_back(got);
      if (!write && got != want.at(i).get<std::string>()) wrong = "another state";
      ++i;
    };
    const auto start = std::chrono::steady_clock::now();
    try {
      rules.setUp(rep.at("cfg"), rep.at("decks"));
      compare();
      while (wrong.empty() && i <= cmds.size() && (dump < 0 || static_cast<int>(i) <= dump)) {
        const Json& c = cmds[i - 1];
        const Value cmd = toValue(c.at("cmd"), st.texts());
        if (const Text no = rules.act(c.at("p").get<int>(), *cmd.record()); no.n) {
          wrong = "refused: " + st.texts().str(no);
          break;
        }
        compare();
        ++commands;
      }
    } catch (const std::exception& e) {
      wrong = std::string("stopped: ") + e.what();
    }
    seconds += std::chrono::duration<double>(std::chrono::steady_clock::now() - start).count();
    ++games;
    if (dump >= 0) {
      std::cout << plainText(toJson(st, eventsJson(st))) << "\n";
      return wrong.empty() ? 0 : 1;
    }
    if (write) {
      Json next = j;
      next["hashes"] = now;
      next["steps"] = now.size() - 1;
      Json& cut = next["replay"]["cmds"];
      cut.erase(cut.begin() + static_cast<std::ptrdiff_t>(now.size() - 1), cut.end());
      next["end"] = {{"result", st.game().result ? toJson(*st.game().result, st.texts()) : Json(nullptr)},
                     {"turn", st.turn()->n},
                     {"hash", now.back()}};
      std::ofstream(path, std::ios::binary) << next.dump() << "\n";
    }
    const std::size_t n = wrong == "another state" ? i - 1 : i;  // commands done before the one that went wrong
    if (!wrong.empty()) wrong += n ? " after command " + std::to_string(n - 1) + " " + cmds[n - 1].dump() : " after the setup";
    check.eq(file, wrong, "");
  }
  return check.report(std::to_string(commands) + " commands of " + std::to_string(games) + " games in " +
                          std::to_string(static_cast<int>(seconds)) + " s",
                      games > 0);
}

}  // namespace tpw::cli
