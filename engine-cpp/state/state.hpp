// state.hpp - everything a game is at one moment. Plain structs without pointers between the parts;
// an object is named by its Ref. Reading: the const functions. Changing: edit..() and add..(), which feed the undo log
// (undo.hpp). "Maybe" is for a field JS leaves out or sets to null: the two are different in the hash.
#pragma once
#include <array>
#include <cstdint>
#include <memory>
#include <optional>
#include <string>
#include <vector>

#include "core/value.hpp"
#include "state/undo.hpp"

namespace tpw {

// left out / null / a value
template <class T>
struct Maybe {
  enum class Is : std::uint8_t { absent, null, set };
  Is is = Is::absent;
  T value{};
  Maybe() = default;
  Maybe(T v) : is(Is::set), value(std::move(v)) {}
  static Maybe null() {
    Maybe m;
    m.is = Is::null;
    return m;
  }
  explicit operator bool() const { return is == Is::set; }
  const T& operator*() const { return value; }
  const T* operator->() const { return &value; }
};

enum class At : std::uint8_t { none, board, stack, hand, deck, extra, gy, exile };
enum class Role : std::uint8_t { none, main, support };
inline constexpr int kPiles = 5;  // hand, deck, extra, gy, exile: At::hand + i

struct Place {
  At at = At::none;
  Role role = Role::none;  // on the board
  Ref zone;                // on the board
  bool down = false;       // face down in the exile
};

enum class StatusKind : std::uint8_t { map, damage, counter, life, paid, revealed, stackDamage, bonus };
// a map's own part; never changed once made
struct MapInfo {
  Text name;
  Value to;      // the spell tree of the new meaning
  Value params;  // the parameters it reads
  Maybe<int> controller;
  Maybe<Text> spell, desc;
  bool keep = false;
};
struct Status {
  StatusKind kind = StatusKind::map;
  int seq = 0;
  Maybe<double> amount;
  Maybe<Text> until;
  Maybe<Ref> source;
  Maybe<int> player;                       // damage: who dealt it
  Maybe<double> orig;                      // damage: as it was dealt
  Maybe<Text> name;                        // counter
  Maybe<int> secret;                       // map: the number of its secret
  std::shared_ptr<const MapInfo> map;      // map
  std::optional<std::vector<Text>> flags;  // damage
  std::vector<int> to;                     // revealed: to which players
};

// what a card or summon has printed on it; a change makes a new one
struct Printed {
  Text name, art;
  std::vector<Text> types;
  Maybe<Text> frame, kind;
  Maybe<double> power, hp;
};

using Event = std::shared_ptr<const Record>;
// what a spell on the stack was put there with
struct StackInfo {
  Maybe<Value> decl;  // the targets: a list of lists
  Maybe<Value> fixed, modes, duds;
  Maybe<int> cast, matJob;
  bool fizzles = false;
  Event event;  // the event a trigger matched
  std::optional<std::vector<Event>> events;
  Maybe<Ref> zone;  // an attack: the column it goes down
};

enum class Type : std::uint8_t { card, summon, ability, trigger, attack };
struct Object {
  Ref id;
  Type type = Type::card;
  int owner = 0, controller = 0;
  Place place;
  bool fromDeck = false;
  Maybe<Text> cardId;
  std::shared_ptr<const Printed> printed;
  std::vector<Status> statuses;
  Maybe<int> stackSince, deckIn, cast, castJob, seq;
  Maybe<bool> lesser;
  Maybe<Text> sourceCard;  // a summon's source: {cardId}
  // on the stack
  Maybe<Ref> source;  // what the ability, trigger or attack is of
  Maybe<int> index;
  Maybe<Text> spell, role, copy;
  Maybe<Place> srcAt;
  std::shared_ptr<const StackInfo> stackInfo;  // a change makes a new one
};

struct Zone {
  Ref main;
  std::vector<Ref> supports;  // top first
  std::vector<Status> statuses;
};
struct Player {
  std::vector<Status> statuses;
  Maybe<int> life;
  bool deckOut = false;
};
struct ActionPoint {
  int id = 0, turn = 0;  // id: the number in "ap3"
  bool spent = false;
  Value why;
  int spentTurn = 0;
};

struct Pending {
  bool cast = false;  // a card cast as a trigger, not a trigger spell
  Ref self;
  int index = 0;
  Text spell;
  int controller = 0;
  Event event;
  std::optional<std::vector<Event>> events;
  Maybe<int> grant;
};
struct Secret {
  int id = 0, by = 0, seq = 0;
  Maybe<Ref> source;
  Maybe<Text> name, spell;
  Text what;
  Ref on;
  std::vector<Ref> cands;
  bool open = true;
};
struct Choice {
  int player = 0;
  double n = 0, min = 0;
  Value options, answers, step;
  Maybe<Value> about, shown;
  bool fixed = false, told = false;
};
struct Turn {
  int n = 0, passes = 0;
  Maybe<int> player, priority;
  Maybe<Text> step, due, windowKind, windowStage;
  Maybe<bool> endNow;  // JS sets it back to false, it does not take it away
};
// the counters and the game around the board
struct Game {
  int seq = 0, nextId = 1, nextCard = 1;
  Maybe<int> nextAbility, cmdAt, cmds;
  std::uint32_t rng = 0;
  std::vector<int> frames;  // the seqs of the open frames (Board.frame)
  Maybe<Value> result;      // {winner, why}
  Maybe<std::vector<int>> goOn;
  Maybe<Value> refusals, stops, race;
};

class State {
 public:
  explicit State(std::shared_ptr<Texts> texts);
  State(const State&) = delete;
  State& operator=(const State&) = delete;

  Texts& texts() const { return *texts_; }

  // ---- reading
  const Object* find(Ref id) const;  // null when there is no such object
  const Object& object(Ref id) const { return *find(id); }
  const Tracked<Object>& objects() const { return objects_; }  // in the order they were made
  const Zone& zone(int i) const { return zones_[static_cast<std::size_t>(i)]; }
  const Player& player(int p) const { return players_[static_cast<std::size_t>(p)]; }
  const std::vector<Ref>& pile(At at, int owner) const { return piles_[pileIndex(at, owner)]; }
  const std::vector<Ref>& stack() const { return stack_[0]; }
  const std::vector<Pending>& pending() const { return pending_[0]; }
  const Maybe<std::vector<Secret>>& secrets() const { return secrets_[0]; }
  const Maybe<Choice>& choice() const { return choice_[0]; }
  const Maybe<std::array<std::vector<ActionPoint>, 2>>& actionPoints() const { return ap_[0]; }
  const Maybe<Turn>& turn() const { return turn_[0]; }
  const Game& game() const { return game_[0]; }
  const std::vector<Event>& events() const { return events_; }
  const Value& config() const { return config_; }
  // an entry of the config, null when it has none
  const Value& config(Text key) const {
    static const Value none;
    const Value* v = config_.record() ? get(*config_.record(), key) : nullptr;
    return v ? *v : none;
  }
  // counts the changes: a cached value is good while this is the same. An undo is a change too, so an old number never comes back
  std::uint64_t version() const { return version_; }

  // ---- changing
  Object& editObject(Ref id);
  Object& addObject(Object o);  // its id must be new and the next of its kind
  Zone& editZone(int i) { return touch(), zones_.edit(static_cast<std::size_t>(i)); }
  Player& editPlayer(int p) { return touch(), players_.edit(static_cast<std::size_t>(p)); }
  std::vector<Ref>& editPile(At at, int owner) { return touch(), piles_.edit(pileIndex(at, owner)); }
  std::vector<Ref>& editStack() { return touch(), stack_.edit(0); }
  std::vector<Pending>& editPending() { return pending_.edit(0); }  // no rule reads them: no change either
  Maybe<std::vector<Secret>>& editSecrets() { return touch(), secrets_.edit(0); }
  Maybe<Choice>& editChoice() { return touch(), choice_.edit(0); }
  Maybe<std::array<std::vector<ActionPoint>, 2>>& editActionPoints() { return touch(), ap_.edit(0); }
  Maybe<Turn>& editTurn() { return touch(), turn_.edit(0); }
  // the counters and the history are read as they are, never through a cached value: they do not count as a change of the state
  Game& editGame() { return game_.edit(0); }
  void addEvent(Event e) { events_.push_back(std::move(e)); }
  void changed() { touch(); }                          // something a cached value may have read from the history
  void setConfig(Value v) { config_ = std::move(v); }  // at the setup only: not undone

  // becomes a full copy of another game with the same table of texts (a bot's own game to try things in); no mark may be open
  void copyFrom(const State& o);

  // ---- undo. Marks close in the opposite order they were opened, each by undoTo or keep
  struct Mark {
    Tracked<Object>::Mark objects;
    Tracked<Zone>::Mark zones;
    Tracked<Player>::Mark players;
    Tracked<std::vector<Ref>>::Mark piles, stack;
    Tracked<std::vector<Pending>>::Mark pending;
    Tracked<Maybe<std::vector<Secret>>>::Mark secrets;
    Tracked<Maybe<Choice>>::Mark choice;
    Tracked<Maybe<std::array<std::vector<ActionPoint>, 2>>>::Mark ap;
    Tracked<Maybe<Turn>>::Mark turn;
    Tracked<Game>::Mark game;
    std::size_t events;
  };
  Mark mark();
  void undoTo(const Mark& m);
  void keep();  // the changes since the latest mark stay (an outer mark can still undo them)

 private:
  static std::size_t pileIndex(At at, int owner) {
    return static_cast<std::size_t>((static_cast<int>(at) - static_cast<int>(At::hand)) * 2 + owner);
  }
  std::size_t indexOf(Ref id) const;  // npos when there is none
  void touch() { ++version_; }
  void closed();

  std::shared_ptr<Texts> texts_;
  UndoClock clock_;
  std::uint64_t version_ = 0;
  Tracked<Object> objects_;
  std::array<std::vector<std::uint32_t>, 3> index_;  // per kind (card, lesser, ability): number - 1 -> place in objects_
  Tracked<Zone> zones_;
  Tracked<Player> players_;
  Tracked<std::vector<Ref>> piles_, stack_;
  Tracked<std::vector<Pending>> pending_;
  Tracked<Maybe<std::vector<Secret>>> secrets_;
  Tracked<Maybe<Choice>> choice_;
  Tracked<Maybe<std::array<std::vector<ActionPoint>, 2>>> ap_;
  Tracked<Maybe<Turn>> turn_;
  Tracked<Game> game_;
  std::vector<Event> events_;  // only ever grows, so an undo cuts it
  Value config_;
};

// changes tried out: undone at the end of the block unless kept
class Trial {
 public:
  explicit Trial(State& st) : st_(st), mark_(st.mark()) {}
  ~Trial() {
    if (!done_) st_.undoTo(mark_);
  }
  Trial(const Trial&) = delete;
  Trial& operator=(const Trial&) = delete;
  void keep() {
    st_.keep();
    done_ = true;
  }

 private:
  State& st_;
  State::Mark mark_;
  bool done_ = false;
};

}  // namespace tpw
