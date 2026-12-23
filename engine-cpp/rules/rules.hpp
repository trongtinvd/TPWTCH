// rules.hpp - the rules at work on one state: runs spell trees, keeps the game dictionary, answers what cards and the board ask.
// A run has a context (Ctx): who controls it, what "this card" is, the parameters ...
#pragma once
#include <array>
#include <functional>
#include <memory>
#include <optional>
#include <set>
#include <tuple>
#include <unordered_map>
#include <unordered_set>
#include <variant>
#include <vector>

#include "rules/dict.hpp"
#include "rules/pool.hpp"
#include "state/state.hpp"

namespace tpw {

inline std::uint64_t keyOf(Ref r) { return static_cast<std::uint64_t>(r.kind()) << 32 | static_cast<std::uint32_t>(r.number()); }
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
  std::unordered_map<Node, int> modes;  // choose -> the mode picked
  std::unordered_set<Node> duds;        // choose whose picked mode does nothing
  Maybe<int> grant;                     // the map that gave a zone the trigger that runs
};
// secretly: the player who knows, and what the last pick could have been put on
struct SecretPick {
  int by = 0;
  List cands;
};
// a watched run (rules/known.cpp): does it read something this player cannot see?
struct Watch {
  int player = 0;
  bool open = false;   // a filter keeps what it cannot rule out
  bool any = false;    // something hidden was read
  bool board = false;  // the set itself takes in hidden zones
  std::shared_ptr<const std::vector<int>> hiddenZones;
};

// the words of questions and of the log, made while playing (view/view.hpp). Without one nothing is worded: bots, trials
struct Wording {
  virtual ~Wording() = default;
  // a tree as one line, null when it has no words. swapped: as the other player reads it; names: with the names of cards
  virtual Value expr(const Value& tree, bool swapped, bool names) = 0;
  // an answer in words, for player 0, player 1 and a full log
  virtual Value said(const struct Choice& c, const List& ids, int player) = 0;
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
  std::shared_ptr<SecretPick> secret;
  Watch* watch = nullptr;
  bool paying = false;  // the costs of a spell: what moves now moves as a cost
  bool quiet = false;   // in repeat / loop: a failed check is how it ends, not worth a note
  Value statement;      // the statement being run
  Value node;           // the node being run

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
int playerOf(const Value& v);                            // 0, 1 or -1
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
// speedOf reads the spell itself
struct SpellBox : Boxed {
  const Spell* spell;
  explicit SpellBox(const Spell* s) : spell(s) {}
};
using SpellsNow = std::array<std::vector<SpellNow>, 3>;  // activate, trigger, passive

// where a move goes: a place, and which end of a deck
struct Dest {
  Place place;
  Text end;
};
// a move that is about to happen or happening: its event, still open, and which triggers it has set off
struct Move {
  std::shared_ptr<Record> event;
  Ref what;
  Dest to;
  Text as;
  std::set<std::tuple<std::uint64_t, std::uint32_t, int>> matched;
};
using Places = std::vector<std::pair<Ref, Place>>;
// what is left out when a spell is settled
struct Skip {
  bool cond = false, cost = false;
};

class Rules {
 public:
  Rules(std::shared_ptr<const Pool> pool, State& state);
  Rules(const Rules&) = delete;
  Rules& operator=(const Rules&) = delete;

  State& st;
  const Pool& pool;
  Texts& texts;

  Wording* wording = nullptr;

  // ---- running
  Ctx context(int controller = -1, DictPtr dict = nullptr);  // no dict: the game dictionary, live
  Value run(const Value& tree, Ctx ctx);
  // a spell: its parameters in order, then each statement
  std::vector<Value> runSpell(const Spell& s, Ctx& ctx);
  Value eval(Ctx& c, const Value& tree);
  Value invoke(Ctx& c, const Dict& dict, Text name, const Args& a);
  Value invoke(Ctx& c, const Dict* entry, Text name, const Args& a);
  // what a name means in a dictionary: fn = its own function, or map = the newest map
  struct Meaning {
    Function function = nullptr;
    const Dict* map = nullptr;
  };
  Meaning lookup(const Dict* dict, Text name);
  bool mapped(const DictPtr& dict, Text name);
  // a value asked by the rules: kept while the state stays the same; asked again while it is worked out, it is the base meaning
  Value ask(Ctx& c, Text name, const std::vector<Value>& values);

  // ---- the game dictionary
  const DictPtr& live() const { return live_; }
  const DictPtr& base() const { return base_; }
  DictPtr dictionary();
  // whether something fits a material slot, worked out once for a state (nodes/cards.cpp): empty = not known yet
  std::optional<bool>& slotFit(int controller, Ref card, std::size_t slot, Ref x);
  const std::vector<SpellNow>& spellsOf(Ref holder, SpellKind kind);
  const std::vector<Status>* statusesOf(Ref holder) const;
  std::vector<Status>& editStatuses(Ref holder);
  bool hasStat(Ref x, bool power) const;
  bool usable(Ref object);

  // ---- the board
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
  Event log(Record e);   // the same, and what was read from the history before is read again
  Text label(Ref x) const;

  // ---- moves (rules/moves.cpp). The only writer of places; 1 if it moved
  Text asText(const Value& v) const;  // a word, also when it looks like the name of a thing
  static bool isCard(const Object* o) { return o && o->type == Type::card; }
  static bool isSummon(const Object* o) { return o && o->type == Type::summon; }
  static bool onBoard(const Object* o) { return o && o->place.at == At::board; }
  static bool isMain(const Object* o) { return isSummon(o) && onBoard(o) && o->place.role == Role::main; }
  bool summonable(const Object& o) const;
  int move(Ctx& c, Ref id, Text to, Text by, Record as);
  int moveAll(Ctx& c, const std::vector<Ref>& ids, Text to, Text by, Text as);
  int placeMain(Ctx& c, Ref id, int zone);  // an object already in the game, onto the board
  int beneath(Ctx& c, Ref id, Ref main, Record as);
  int rise(Ctx& c, Ref id);
  int shiftPile(Ctx& c, Ref id, int zone);
  List shiftOptions(Ctx& c, Ref id, const List& allowed, const Value& mode);
  // a new summon of a card; none if the zone cannot take it. top: on top of the main there; self: the card that is summoned
  Ref summon(Ctx& c, Text cardId, int owner, int controller, int zone, Text role, bool lesser, bool anyRow, Ref self);
  bool mayArrive(Ctx& c, int player, Ref id, Text cardId);
  Ref addCard(Text cardId, int owner, At pile);
  Ref addAbility(Ctx& c, Ref source, Maybe<int> index, int controller, Type type, Text spell, Text as);
  int vanish(Ctx& c, Ref id);
  int supportLeaves(Ctx& c, Ref id);  // its main left: it dies
  int fromTop(Ctx& c, int player, int n, Text to, Text as, Text by, Text how);
  int shuffle(int player);
  int reveal(const List& ids, const std::vector<int>& players);
  bool visible(const Object& o, int player) const;
  int nextSeq() { return ++st.editGame().seq; }
  double random();
  int expire(Text when);
  Text untilOf(const Ctx& c, Text until);
  int newSecret(Ctx& c, Ref x, Text what, Ref source, Text spell);
  const Secret* secretOf(const Status& s) const;
  void openSecrets(const std::vector<int>& ids);
  void decide(Maybe<int> winner, Text why);
  std::vector<Text> workingPassives(const Object& o);

  // ---- triggers (rules/triggers.cpp)
  Event emit(Record e);  // an event triggers can see
  void lost(const Event& e);
  // the maps on something that give it a spell
  std::vector<Status> grantedBy(Ref holder, const Spell& s) const;

  // ---- damage (rules/damage.cpp)
  void check();  // deaths, and who has lost
  bool canTakeDamage(Ctx& c, const Value& x);
  int damageTo(Ctx& c, const Value& x, double n, Text mode);
  Value hpLeft(const Ctx& c, const Value& x);

  // ---- what a player cannot see (rules/known.cpp)
  bool hidden(const Value& tree, Ctx c, int player);
  void watched(const Value& tree, const Value& out, Ctx& c);
  bool watchedTest(Ctx& c, const Value& x, const Value& test);
  std::shared_ptr<const std::vector<int>> hiddenZones(int player);

  // ---- settling a spell for the stack (rules/targets.cpp)
  static std::vector<Value> targetNodes(const Spell& s, const std::unordered_map<Node, int>* modes);
  static std::vector<Value> fixedNodes(const Spell& s);
  struct Modes {
    std::unordered_map<Node, int> modes;
    List list, duds;  // the picks in order; which of them do nothing
    std::unordered_set<Node> dudNodes;
  };
  std::optional<Modes> pickModes(const Spell& s, Ctx c, const Value* given, const Value* givenDuds);
  int askMode(Ctx& c, const Value& node);
  bool modeOk(Ctx& c, const Value& mode);
  static Value modeDo(const Value& mode);
  bool declare(const Spell& s, Ctx& c);  // the targets and the parameters that are targets; false = no legal target
  List offer(Ctx& c, int player, const Value& tree, const List& real);

  // ---- the stack (rules/stack.cpp)
  const Spell* spellOf(const Object& o) const;                                             // what a stack object runs
  Text putFree(Ctx& c, Ref id, const Spell& s, Ctx in, Skip skip, Text kind, int player);  // .. settled inside a frame
  int castFree(Ctx& c, const List& cards, const Value& ignore, int by);
  int copySpell(Ctx& c, const List& cards);
  int activateRole(Ctx& c, const List& players, const Value& role);
  int loseThisSpell(Ctx& c);
  static bool noStackHp(const Object& o) { return o.type == Type::attack || (o.role && o.role->n); }

  // ---- the turn (rules/turn.cpp) and combat (rules/combat.cpp)
  void gainAP(int player);
  void putTable(const Json& setup);
  bool spendAP(int player, const Value& why);
  int unspentAP(int player) const;
  // asked now and then while a command runs; false = it has run too long and ends as an error (RuleError)
  std::function<bool()> patience;
  void setUp(const Json& cfg, const Json& decks);  // a new game: the decks, the opening hands, turn 1
  // a command of a player: {t: what, ..}. The empty text = done / legal; else why not, and nothing changed
  Text act(int player, const Record& command);
  Text why(int player, const Record& command) { return why(player, command, nullptr); }
  void declareAttack(Ref attacker);
  bool canAttack(Ref x);

  // ---- for the views (view/)
  // runs fn in the game as it is at the open question, in the middle of its step; then all is undone. mid: only when a spell
  // resolves
  bool isGranted(Ref holder) { return granted() && granted()->contains(keyOf(holder)); }  // a passive gives it spells
  bool atQuestion(bool mid, const std::function<void()>& fn);
  bool canCancel() const;
  bool canBack() const { return st.choice() && !st.choice()->answers.list()->empty() && !st.choice()->told; }
  Value cancelName();
  bool over() const;
  std::vector<std::pair<int, int>> turnOrder(int n);  // {turn, player}, the current one first
  struct MapRecord {                                  // a map of the game dictionary: whose it is
    Text name;
    Value source, spell;
    std::function<List()> held;
    DictPtr after;  // the dictionary with this map
    int seq = 0;
    Value desc, until, tree;
    Maybe<int> secret;
    bool passive = false;
  };
  const std::vector<MapRecord>& maps();  // oldest first
  int startLife(int player) const;
  // a condition as a player sees it: {ok: true / false / "?", nums: [{who, a, need, op}]}, null when it cannot be told
  Json judge(const Value& tree, const Ctx& c, int player);

  // ---- targets
  List touch(Ctx& c, const List& xs);  // those an action may change
  bool sees(int player, Ref x);        // through the clouds
  // n of the options (min: the fewest, -1 = n); asked only when there is something to choose
  List choose(Ctx& c, int player, const List& options, int n, Record about, int min = -1);
  List legal(Ctx& c, const List& xs);  // those that can be targeted
  // the zones a chooser cannot see stand in for what lies there
  List cloudOptions(Ctx& c, int player, const List& from, bool board);
  List resolve(Ctx& c, const List& declared, const List& from);  // what declared targets stand for now
  void foundNothing(Ctx& c, Text kind, Node node, Record more);
  // a tree as a player reads it; the text written for a question (without spaces around it), null when there is none
  Value worded(const Ctx& c, int player, const Value& tree);
  Value written(const Value& text);
  // what a question is about: its kind, and its written text or else the statement that asks
  Record askAbout(const Ctx& c, Text kind, const Value& node, const Value& text, int player);
  // the prompts of a foundNothing note, one per player
  Record nothingToDo(const Ctx& c, const Value& node, const Value& text, int player);

  const Card* cardOf(const Object& o) const { return o.cardId ? pool.card(*o.cardId) : nullptr; }
  // the card a card or summon is of (a Lesser Summon: the card it was made from)
  Text cardIdOf(const Object& o) const;

 private:
  // moves
  Move prepare(const Object& o, Dest to, Text by, Record as);
  int moveTo(Ctx& c, Ref id, Dest to, Text by, Record as, Move* prepared = nullptr);
  Dest ruleDest(Ctx& c, const Object& o, Text to);
  bool canStand(Ctx& c, Ref id, int zone, bool main);
  void stamp(Record& e) const;
  Ref summonCard(Ctx& c, const Card& card, int owner, int controller, int zone, Text role, bool anyRow, Ref self);
  std::pair<Value, Value> blame(Text rule, const Value& holder, const std::vector<Value>& values);
  // triggers
  using Matched = std::set<std::tuple<std::uint64_t, std::uint32_t, int>>;
  void before(Move& m, const Places* lookBack);
  void after(Move& m);
  void match(const Event& e, Matched& done, const std::function<Place(const Object&)>& placeOf);
  void pend(const Spell& s, Pending p);
  const Spell* spellOf(const Pending& p) const { return pool.spell(p.spell); }
  static bool optional(const Pending& p, const Spell& s) { return p.cast || s.may; }
  // damage
  bool held(const std::vector<Status>& list) const;
  // the stack
  struct Asker;
  std::variant<StackInfo, Text> settle(const Spell& s, Ctx& c, Skip skip, bool tried);
  std::variant<StackInfo, Text> settleIn(Record frame, const Spell& s, Ctx& c, Skip skip, bool tried);
  bool costsPayable(const Spell& s, const Ctx& c);
  Maybe<int> materialJob(const Ctx& c) const;
  Text onto(int p, Ref id, const Spell& s, Ctx& c, Text type);
  void switchControl(int p, Ref id, const Spell& s, Ctx& c);
  bool mayCast(int p, Ref id);
  Text timing(int p, const Spell& s);
  Text cast(int p, const Record& cmd, Chooser* ch);
  Text activate(int p, const Record& cmd, Chooser* ch);
  Text activatePlayer(int p, const Record& cmd, Chooser* ch);
  bool usedThisTurn(Ref source, Text spell) const;
  Value setOffBy(const Event& e) const;
  void putTrigger(const Pending& t, Chooser* ch, bool said);
  Text placeTrigger(const Pending& t, Chooser* ch);
  Text canPlace(const Pending& t);
  void putTriggers(Chooser* ch);
  bool triggers();
  void leaveStack(Ref id, Text as);
  void resolveTop(Chooser* ch);
  void resolveStack();
  Text perform(const Record& step, Asker& asker);
  Text step(const Value& step, const List& answers, bool fixed);
  Text tryStep(const Value& step, bool* done);
  // done: the command runs right after, so what a look at it would do twice is left to the run; true = it ran already
  Text why(int p, const Record& cmd, bool* done);
  Text whyAnswer(int p, const Record& cmd, bool tried);
  void answer(int p, const Record& cmd);
  Text whyBack(int p);
  void back(int p);
  void cancel(int p);
  // the turn
  void turnStep(Text s);
  void drawByRule(int p, int n, Text as, Text how);
  bool openDue();
  void startTurn(int p);
  int pickRace(Maybe<int> last);
  int nextPlayer(Maybe<int> last);
  void endNow();
  void flow();
  void added(int p);
  void afterResolve();
  Text openFor(int p) const;
  Text whyCommand(int p, Text t, const Record& cmd, bool* done);
  void run(int p, Text t, const Record& cmd);
  void pass(int p);
  // combat
  Text whyAttack(int p, const Record& cmd);
  void attack(int p, Ref id);
  void resolveAttack(const Object& o);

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
    std::vector<MapRecord> maps;  // oldest first
  } dict_;
  bool building_ = false;
  std::vector<std::unique_ptr<const SpellsNow>> printed_;  // by the number of the card id
  std::uint64_t ownVersion_ = 0;
  std::unordered_map<std::uint64_t, SpellsNow> own_;
  struct {
    std::uint64_t version = 0;
    bool any = false;
    std::unordered_map<std::uint64_t, SpellsNow> by;
  } granted_;
  std::uint64_t askVersion_ = 0;
  std::unordered_map<std::string, std::pair<DictPtr, Value>> asked_;
  int depth_ = 0;  // nodes inside nodes now
  unsigned calls_ = 0;
  std::vector<std::string> asking_;
  std::uint64_t fitVersion_ = 0;
  std::unordered_map<std::uint64_t, std::vector<std::optional<bool>>> fit_;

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
void actionNodes(const Adder& add);
void statusNodes(const Adder& add);
void damageNodes(const Adder& add);
void eventNodes(const Adder& add);
void stackNodes(const Adder& add);

}  // namespace tpw
