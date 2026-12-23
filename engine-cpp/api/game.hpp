// game.hpp - one game, as a client talks to it (js/game/engine-match.js, engine-host.js, engine-manager.js): commands in, what a
// seat may see out, all JSON. It keeps each seat's log and the replay, and plays the bot seats. One thread at a time.
#pragma once
#include <functional>
#include <memory>
#include <string>
#include <vector>

#include "api/cards.hpp"
#include "bot/greedy.hpp"
#include "state/state_json.hpp"

namespace tpw::api {

class Game {
 public:
  // o: {seed, decks: [deck, deck] ({name, cards, extra, avatar}), names?, shuffle?, mode?, bots? ([null or "greedy", ..]), stage?
  // (seat 1 is its boss), lives? ([20, null]: a seat's own instead of its avatar's), date?, cfg?: {life, hand, drawPhase,
  // drawAction, strikeBack, noStrikeBack, stops}, setup?: a test table (Rules::putTable)}
  Game(const Cards& cards, const Json& o);
  // a replay played up to its command n (-1 = all of it): the game goes on from there
  Game(Json catalog, const Json& replay, int n = -1);

  // a command of a seat, on the version of the game it saw (rev = the number of commands so far; -1 = whatever it is). "" = done;
  // else why not, and nothing changed. Ids are the ones the seat's view names
  std::string send(int seat, const Json& command, int rev = -1);
  int rev() const { return static_cast<int>(replay_["cmds"].size()); }
  int waiting() const;  // the seat that must act; -1 = the game is over
  // {seat, rev, waiting, view, actions, log, game, bot}: log = the entries this seat was not given yet (all: every one), each {n,
  // p, cmd, turn, step, tp, words: {say, ev, minor, debug}, done?: [{what: a stack object, how: resolve or counter}]}
  Json state(int seat, bool all = false);
  // {life, cards, extra}: the life of a seat and which cards of its deck are in its hand, deck or extra deck now
  Json left(int seat) const;
  // the replay so far, with the result and the hash of its end
  Json replay();

  // ---- bots
  bool botDue() const { return waiting() >= 0 && bots_[waiting()] && !botStopped_; }
  // thinks one step further (a few ms) about the next command; false = decided, or nothing to think about. stop: decide now
  bool botThink(const std::function<bool()>& stop = {});
  bool botSend();  // sends what the bot decided (it thinks to the end first); false = it could not

  int cmdMs = 10000;  // a command that runs longer is stopped as an engine error

 private:
  struct Entry {  // of a seat's log
    Json said;
  };
  void start(const Json& catalog, bool fresh);
  std::string act(int p, const Json& command);
  void note(int p, const Json& command);
  Json when() const;

  Json replay_, info_;
  std::shared_ptr<const Pool> pool_;
  std::unique_ptr<State> st_;
  std::unique_ptr<Rules> rules_;
  std::unique_ptr<Views> views_;
  std::unique_ptr<GreedyBot> bots_[2];
  Json logs_[2];
  std::size_t sent_[2] = {0, 0}, noted_ = 0, setup_ = 0;
  Json at_;
  int thinking_ = -1;  // the version of the game the bot thinks about
  bool botStopped_ = false;
  Json lastBot_;
};

}  // namespace tpw::api
