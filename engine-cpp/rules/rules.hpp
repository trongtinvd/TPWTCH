// rules.hpp - the rules at work on one state: runs spell trees, keeps the game dictionary, answers what cards and the board ask.
// A run has a context (Ctx): who controls it, what "this card" is, the parameters .. (js/engine/eval.js).
#pragma once
#include <array>
#include <functional>
#include <memory>
#include <optional>
#include <unordered_map>
#include <unordered_set>
#include <vector>

#include "rules/dict.hpp"
#include "rules/pool.hpp"
#include "state/state.hpp"

namespace tpw {

using Params = std::vector<std::pair<Text, Value>>;

// what the nodes of one run of a spell tell each other
struct Job {
  int id = 0;
  std::vector<std::pair<Ref, Ref>> materials;  // picked as a material -> of which card
  List drawn;
  std::string declared;
  int loops = 0;
};

// a question to a player in the middle of a run, and who answers it: the stack (which stops the run and asks), a bot, a test
struct Question {
  int player = -1;  // -1: whoever runs the spell
  List options;
  int n = 0, min = 0;  // the most and the fewest that may be picked
  Record about;        // {kind, ..}: what it is about
};
struct Chooser {
  virtual ~Chooser() = default;
  virtual List ask(const Question& q) = 0;
};
// nodes of a spell on the stack by what was settled when it was put there. A node is named by its own list
using Node = const List*;

// what stays the same through a whole run, and is shared by all its contexts
struct Run {
  Text cardId;  // the card whose spell it is, and its owner
  int cardOwner = -1;
  Ref resolving, putting;  // the stack object that resolves / is being put on the stack
  Maybe<int> cast, castJob;
  Event event;
  std::vector<Event> events;
  bool hasNothing = false;  // while a stack object resolves: say once what finds nothing to work with
  std::unordered_set<std::uint64_t> nothing;
  std::unordered_map<Node, List> targets;
  std::unordered_map<Node, double> fixed;
};

struct Thunk;  // previousValue: worked out when it is read
struct CallArgs {
  Ctx* ctx;
  const Args* args;
  const std::vector<Text>* names;
};
struct MapHeld {
  Ref holder;
  int seq;
};

struct Ctx {
  Rules* rules = nullptr;
  DictPtr dict;
  int controller = -1;  // -1 = nobody
  Value self;           // null, an object, a zone or a player
  Value it;
  std::shared_ptr<const std::vector<Value>> outers;
  std::shared_ptr<Params> params;
  std::shared_ptr<Run> run;
  std::shared_ptr<Job> job;
  std::shared_ptr<Params> materialsBound;  // the slots filled so far (canFillSlot)
  // inside a map's "to"
  Thunk* previous = nullptr;
  Value previousValue;
  const CallArgs* callArgs = nullptr;
  const MapHeld* map = nullptr;
  Chooser* chooser = nullptr;  // nobody to ask: the first options are taken
  bool quiet = false;  // in repeat / loop: a failed check is how it ends, not worth a note
  Value statement;     // the statement being run
  Value node;          // the node being run

  State& st() const;
  // the value of a tree, of the i-th argument, of a set (a value that is no list = a set of one; null and "" = none)
  Value eval(const Value& tree);
  Value arg(const Args& a, std::size_t i) { return a.quoted() ? a.raw(i) : eval(a.raw(i)); }
  List set(const Args& a, std::size_t i);
  double num(const Args& a, std::size_t i);
  bool truthy(const Args& a, std::size_t i);
  // a function with values as arguments, in this context's dictionary
  Value call(Text name, std::vector<Value> values);
  // the same run, with "it" = x
  Ctx each(const Value& x) const;
};

struct Thunk {
  Ctx* ctx;
  const Args* args;
  Previous previous;
  bool done = false;
  Value value;
  Value get() {
    if (!done) {
      done = true;
      value = previous(*ctx, *args);
    }
    return value;
  }
};

bool truthy(const Value& v);
double num(const Value& v);  // a list counts, what is no number is 0
List asSet(const Value& v);
bool includes(const List& l, const Value& v);
List unique(List l);
int playerOf(const Value& v);          // 0, 1 or -1
std::string jsText(const Value& v, const Texts& texts);  // String(v)

// a map a passive spell makes: what a passive node gives
struct MapEntry : Boxed {
  Text name;
  std::shared_ptr<const MapFunction> fn;
  std::function<List()> held;  // the things it is about
};
// what replaceSpell gives instead of a spell's own effect
struct Replacement : Boxed {
  std::vector<Value> effect;
};

// a spell something has now; since: when a passive granted it (0 = its own)
struct SpellNow {
  const Spell* spell;
  int since = 0;
};
using SpellsNow = std::array<std::vector<SpellNow>, 3>;  // activate, trigger, passive

class Rules {
 public:
  Rules(std::shared_ptr<const Pool> pool, State& state);
  Rules(const Rules&) = delete;
  Rules& operator=(const Rules&) = delete;

  State& st;
  const Pool& pool;
  Texts& texts;

  // ---- running
  Ctx context(int controller = -1, DictPtr dict = nullptr);  // no dict: the game dictionary, live
  Value run(const Value& tree, Ctx ctx);
  // a spell: its parameters in order, then each statement
  std::vector<Value> runSpell(const Spell& s, Ctx& ctx);
  Value eval(Ctx& c, const Value& tree);
  Value invoke(Ctx& c, const Dict& dict, Text name, const Args& a);
  // what a name means in a dictionary: fn = its own function, or map = the newest map
  struct Meaning {
    Function function = nullptr;
    const Dict* map = nullptr;
  };
  Meaning lookup(const Dict* dict, Text name);
  bool mapped(const DictPtr& dict, Text name);
  // a value asked by the rules: kept while the state stays the same; asked again while it is worked out, it is the base meaning
  Value ask(Ctx& c, Text name, const std::vector<Value>& values);

  // ---- the game dictionary (js/engine/stats.js)
  const DictPtr& live() const { return live_; }
  const DictPtr& base() const { return base_; }
  DictPtr dictionary();
  const std::vector<SpellNow>& spellsOf(Ref holder, SpellKind kind);
  const std::vector<Status>* statusesOf(Ref holder) const;
  std::vector<Status>& editStatuses(Ref holder);
  bool hasStat(Ref x, bool power) const;
  bool usable(Ref object);

  // ---- the board (js/engine/board.js)
  int controllerOf(Ctx& c, Ref x);  // with the maps of that context
  int controllerOf(Ref x);
  Value rule(Ctx& c, Text name, std::vector<Value> values) { return c.call(name, std::move(values)); }
  static Text where(const Place& p);  // an object's place as a spell's "in" word; the empty text = nowhere
  const Event* lastMove(Ref id, const std::function<bool(const Record&)>& test) const;
  std::vector<int> neighbours(int zone) const;
  static int distance(int a, int b);
  int age(Ref id) const;  // its position in its pile, 1 = the oldest; 0 = in none
  List byAge(const List& ids) const;
  double life(int player);
  Event note(Record e);  // an event for the log only: the next seq, the command and the frame it is in

  // ---- targets (js/engine/targets.js)
  List touch(Ctx& c, const List& xs);  // those an action may change
  bool sees(int player, Ref x);        // through the clouds
  // n of the options (min: the fewest, -1 = n); asked only when there is something to choose
  List choose(Ctx& c, int player, const List& options, int n, Record about, int min = -1);
  List legal(Ctx& c, const List& xs);  // those that can be targeted
  // the zones a chooser cannot see stand in for what lies there
  List cloudOptions(Ctx& c, int player, const List& from, bool board);
  List resolve(Ctx& c, const List& declared, const List& from);  // what declared targets stand for now
  void foundNothing(Ctx& c, Text kind, Node node, Record more);

  const Card* cardOf(const Object& o) const { return o.cardId ? pool.card(*o.cardId) : nullptr; }
  // the card a card or summon is of (a Lesser Summon: the card it was made from)
  Text cardIdOf(const Object& o) const;

 private:
  struct Layer;
  const SpellsNow& printedSpells(Text cardId);
  const SpellsNow& ownSpells(Ref holder);
  const std::unordered_map<std::uint64_t, SpellsNow>* granted();
  std::unordered_map<std::uint64_t, SpellsNow> grantRound();
  SpellsNow sorted(const std::vector<std::pair<const Spell*, int>>& list) const;
  std::shared_ptr<const MapFunction> statusFunction(Ref holder, const Status& s, const DictPtr& below);
  DictPtr extendStatus(const DictPtr& d, Ref holder, const Status& s);

  std::shared_ptr<const Pool> pool_;
  DictPtr base_, live_;
  std::vector<Function> table_;  // by the number of the name

  struct Cached {
    std::uint64_t version = 0;
    DictPtr dict;
  } dict_;
  bool building_ = false;
  std::unordered_map<std::uint32_t, SpellsNow> printed_;
  std::uint64_t ownVersion_ = 0;
  std::unordered_map<std::uint64_t, SpellsNow> own_;
  struct {
    std::uint64_t version = 0;
    bool any = false;
    std::unordered_map<std::uint64_t, SpellsNow> by;
  } granted_;
  std::uint64_t askVersion_ = 0;
  std::unordered_map<std::string, std::pair<DictPtr, Value>> asked_;
  std::vector<std::string> asking_;

  friend void registerNodes(Rules& r);
  void add(std::string_view name, Function f);
};

// the functions of nodes/*.cpp
using Adder = std::function<void(std::string_view, Function)>;
void mathNodes(const Adder& add);
void flowNodes(const Adder& add);
void setNodes(const Adder& add);
void valueNodes(const Adder& add);
void historyNodes(const Adder& add);
void cardNodes(const Adder& add);
void passiveNodes(const Adder& add);
void choiceNodes(const Adder& add);

inline std::uint64_t keyOf(Ref r) { return static_cast<std::uint64_t>(r.kind()) << 32 | static_cast<std::uint32_t>(r.number()); }

}  // namespace tpw
