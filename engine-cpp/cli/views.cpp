// views.cpp - tpwtch-cli views FILE ENGINE_CPP_DIR: plays the golden games and compares what the seats see with the hashes the JS
// engine wrote (node tests/run.js --cpp-views=FILE). tpwtch-cli view prints one of them.
#include <filesystem>
#include <fstream>
#include <iostream>
#include <memory>
#include <stdexcept>
#include <string>

#include "cli/check.hpp"
#include "cli/game.hpp"
#include "cli/look.hpp"
#include "core/hash.hpp"
#include "view/view.hpp"

namespace tpw::cli {
int views(const std::filesystem::path& file, const std::filesystem::path& dir, const std::filesystem::path& write) {
  std::ofstream out;
  if (!write.empty()) out.open(write, std::ios::binary);
  std::ifstream in(file, std::ios::binary);
  if (!in) throw std::runtime_error("cannot read " + file.string());
  Check check;
  int moments = 0;
  for (std::string line; std::getline(in, line);) {
    Json j = Json::parse(line);
    const std::string name = j.at("game").get<std::string>();
    Game game(dir, name);
    Json done = Json::array();
    for (Json at : j.at("at")) {
      const int step = at[0].get<int>(), from = at[1].get<int>();
      if (step > static_cast<int>(game.rep["cmds"].size())) break;  // the game is shorter now
      game.playTo(step);
      ++moments;
      for (std::size_t i = 0; i < j["what"].size(); ++i) {
        const std::string what = j["what"][i].get<std::string>();
        std::string got;
        try {
          got = hex(fnv(plainText(look(*game.views, *game.st, what, from))));
        } catch (const std::exception& e) {
          got = std::string("stopped: ") + e.what();
        }
        check.eq(name + " " + std::to_string(step) + " \"" + what + "\" " + std::to_string(from), got,
                 at[i + 2].get<std::string>());
        at[i + 2] = got;
      }
      done.push_back(at);
    }
    j["at"] = done;
    if (out.is_open()) out << j.dump() << "\n";
  }
  return check.report(std::to_string(moments) + " moments of the golden games", moments > 0);
}

int view(const std::filesystem::path& dir, const std::string& name, int step, const std::string& what, int from) {
  Game game(dir, name);
  game.playTo(step);
  std::cout << plainText(look(*game.views, *game.st, what, from)) << "\n";
  return 0;
}

}  // namespace tpw::cli
