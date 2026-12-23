// greedy.hpp - B1, the greedy bot (js/game/bot-greedy.js, project doc claude/BOT_B1_DESIGN.md). One step deep: every legal move
// is tried on the bot's own copy of the game, played until the stack is empty again (a play-out), and the result scored; the best
// move wins only when it scores more than doing nothing. The bot knows what is public, its own private cards, and which cards the
// foe has left, not where they are. The same seed and game give the same decision as in JS (when no deadline cuts it).
#pragma once
#include <cstdint>
#include <functional>
#include <memory>
#include <optional>
#include <string>
#include <unordered_map>
#include <vector>

#include "core/pauses.hpp"
#include "rules/rules.hpp"
#include "view/view.hpp"

namespace tpw {

struct BotWeights {  // config/bots/greedy.json
  double win = 1000, foeLifeLost = 3, ownLife = 2, summon = 1, power = 1, hp = 0.5, hand = 1, ap = 0.5, attack = 0.8, lasting = 1;
};

struct Decision {
  std::vector<Record> ranked;         // the commands, best first: the next one when the engine refuses. Empty: nothing to do
  bool planned = false;               // an answer the last decision settled already
  bool capped = false;                // endings were left untried
  bool cut = false;                   // stopped before the end
  int tried = 0, endings = 0;         // moves, play-outs
  std::optional<double> score, base;  // of the best move, and of doing nothing
  Json note;                          // the reasoning (rep.think of a replay), when asked for; null = nothing to tell
};

class GreedyBot {
 public:
  GreedyBot(std::shared_ptr<const Pool> pool, std::int32_t seed, BotWeights weights = {});
  ~GreedyBot();
  GreedyBot(const GreedyBot&) = delete;
  GreedyBot& operator=(const GreedyBot&) = delete;

  // the next command of a player. stop: asked after every command tried once there is a move to play; true = decide now (the
  // library has no clock: the deadline is the caller's)
  Decision choose(const State& game, int player, const std::function<bool()>& stop = {}, bool notes = false);
  // the same in slices, for a screen that must go on drawing: begin, then step until it says false (each one is one play-out, a
  // few ms), then finish. The game may not change in between
  void begin(const State& game, int player, std::function<bool()> stop = {});
  bool step();
  Decision finish(bool notes = false);
  void forget();  // the last answers were not taken: no plan any more

 private:
  struct Search;
  struct Step;
  std::shared_ptr<const Pool> pool_;
  std::unique_ptr<Search> search_;
  Pauses thinking_;  // of search_: goes first
  std::optional<Decision> planned_;
  bool asked_ = false;  // the decision is an answer
  int count_ = 0;       // the commands the game had
  std::uint32_t rng_;
  BotWeights weights_;
  State work_;  // the bot's own game
  Rules rules_;
  std::unique_ptr<Views> words_;                // for the notes
  std::unordered_map<std::string, List> hint_;  // the answers expected for the questions to come
  struct {
    int at = 0;                                        // the number of commands the game must have had
    std::vector<std::pair<Record, std::string>> rest;  // the answers still to give for the move being made, and to which question
  } plan_;
};

}  // namespace tpw
