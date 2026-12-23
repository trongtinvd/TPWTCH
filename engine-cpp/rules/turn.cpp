// turn.cpp - the game from its start, turns, action points, priority and windows, and the commands of a player
// (js/engine/turn.js).
#include "core/random.hpp"
#include "rules/common.hpp"
#include "state/state_json.hpp"

namespace tpw {
namespace {

Value with(const Record& r, Text key, Value v) {  // the record with one value changed
  Record out = r;
  for (auto& [k, x] : out)
    if (k == key) {
      x = std::move(v);
      return out;
    }
  out.emplace_back(key, std::move(v));
  return out;
}
bool isGiven(const Json& j, const char* key) { return j.contains(key) && !j[key].is_null(); }
Value at(const Value& list, int i) {
  const List* l = list.list();
  return l && i >= 0 && i < std::ssize(*l) ? (*l)[static_cast<std::size_t>(i)] : Value();
}
Value in(const Value& record, Text k) { return record.record() ? field(*record.record(), k) : Value(); }
bool whole(const Value& v) { return v.number() && std::floor(*v.number()) == *v.number(); }

constexpr Text kRace[] = {w::distance, w::speed, w::acceleration};

}  // namespace

// ---- action points: the oldest unspent one goes first, unspent ones stay
int Rules::unspentAP(int p) const {
  const auto& l = (*st.actionPoints())[static_cast<std::size_t>(p)];
  return static_cast<int>(std::count_if(l.begin(), l.end(), [](const ActionPoint& a) { return !a.spent; }));
}
void Rules::gainAP(int p) {
  auto& ap = st.editActionPoints().value;
  ActionPoint a;
  a.id = static_cast<int>(ap[0].size() + ap[1].size()) + 1;
  a.turn = st.turn()->n;
  const Text name = texts.of("ap" + std::to_string(a.id));
  ap[static_cast<std::size_t>(p)].push_back(std::move(a));
  log({{w::type, w::apGained}, {w::player, p}, {w::ap, name}});
}
bool Rules::spendAP(int p, const Value& why) {
  if (!unspentAP(p)) return false;
  auto& l = st.editActionPoints().value[static_cast<std::size_t>(p)];
  ActionPoint& a = *std::find_if(l.begin(), l.end(), [](const ActionPoint& x) { return !x.spent; });
  a.spent = true;
  a.why = why;
  a.spentTurn = st.turn()->n;
  log({{w::type, w::apSpent}, {w::player, p}, {w::ap, texts.of("ap" + std::to_string(a.id))}, {w::why, why}});
  return true;
}

// ---- who has the next turn. The race: farthest ahead, then faster, then more acceleration, then who did not have the last turn,
// then a coin; the other player moves on
int Rules::pickRace(Maybe<int> last) {
  const Value race = *st.game().race;
  const auto stat = [&](int p, Text k) { return num(in(at(race, p), k)); };
  int p = -1;
  for (const Text k : kRace)
    if (p < 0 && stat(0, k) != stat(1, k)) p = stat(0, k) > stat(1, k) ? 0 : 1;
  if (p < 0 && last) p = 1 - *last;
  if (p < 0) {
    p = random() < 0.5 ? 0 : 1;
    log({{w::type, w::coinToss}, {w::winner, p}});
  }
  const int q = 1 - p;
  const double speed = stat(q, w::speed), distance = stat(q, w::distance) + speed, next = speed + stat(q, w::acceleration);
  List both = *race.list();
  both[static_cast<std::size_t>(q)] = with(*with(*at(race, q).record(), w::distance, distance).record(), w::speed, next);
  st.editGame().race = Value(std::move(both));
  log({{w::type, w::raceAdvanced}, {w::player, q}, {w::by, speed}, {w::distance, distance}, {w::speed, next}});
  return p;
}
// the next n turns, the current one first: the race played on, nothing changed
std::vector<std::pair<int, int>> Rules::turnOrder(int n) {
  if (!st.turn() || !st.turn()->player) return {};
  int turn = st.turn()->n, p = *st.turn()->player;
  std::vector<std::pair<int, int>> out{{turn, p}};
  double race[2][3] = {};
  const bool races = static_cast<bool>(st.game().race);
  if (races)
    for (int q = 0; q < 2; ++q)
      for (int k = 0; k < 3; ++k) race[q][k] = num(in(at(*st.game().race, q), kRace[k]));
  for (int i = 1; i < n; ++i) {
    int next = 1 - p;
    if (races) {
      for (int k = 2; k >= 0; --k)
        if (race[0][k] != race[1][k]) next = race[0][k] > race[1][k] ? 0 : 1;
      double* other = race[1 - next];
      other[0] += other[1];
      other[1] += other[2];
    }
    p = next;
    out.emplace_back(++turn, p);
  }
  return out;
}
int Rules::nextPlayer(Maybe<int> last) {
  if (st.game().race) return pickRace(last);
  return last ? 1 - *last : tpw::whole(num(st.config(w::first)));
}

// ---- steps and windows
void Rules::turnStep(Text s) {
  st.editTurn().value.step = s;
  log({{w::type, w::step}, {w::step, s}, {w::player, *st.turn()->player}});
}
void Rules::drawByRule(int p, int n, Text as, Text how) {
  Ctx c = context(p);
  fromTop(c, p, n, w::hand, as, w::rule, how);
  if (as == w::draw) check();
}
// opens the window that is due if a player wants it: the other player's stop first, else the turn player's own
bool Rules::openDue() {
  Turn& t = st.editTurn().value;
  const Maybe<Text> due = t.due;
  t.due = Maybe<Text>::null();
  if (!due) return false;
  const int foe = 1 - *t.player;
  const Value stops = *st.game().stops;
  const Text stage = truthy(in(in(at(stops, foe), w::opp), *due))         ? w::foe
                     : truthy(in(in(at(stops, *t.player), w::own), *due)) ? w::turn
                                                                          : Text{};
  if (!stage.n) return false;
  t.windowKind = *due;
  t.windowStage = stage;
  t.priority = stage == w::foe ? foe : *t.player;
  t.passes = 0;
  log({{w::type, w::window_}, {w::kind, *due}, {w::stage, stage}});
  return true;
}
void Rules::startTurn(int p) {
  Turn& t = st.editTurn().value;
  ++t.n;
  t.player = t.priority = p;
  t.passes = 0;
  turnStep(w::start);
  if (const double n = num(st.config(w::drawPhase)); n > 0) drawByRule(p, tpw::whole(n), w::draw, w::step);
  emit({{w::type, w::turnStart}, {w::player, p}});  // the Value spell triggers on it
}
// the Passing spell resolved with endTurn: triggers it set off come too late, what ends with the turn ends
void Rules::endNow() {
  st.editTurn().value.endNow = false;
  const int p = *st.turn()->player;
  for (const Pending& x : std::vector<Pending>(st.pending()))
    log({{w::type, w::triggerFailed},
         {w::why, w::tooLate},
         {w::self_, Value::of(x.self)},
         {w::index, x.index},
         {w::spell, x.spell}});
  st.editPending().clear();
  expire(w::turnEnd);
  expire(texts.of("turnEnd:" + std::to_string(p)));
  log({{w::type, w::turnEnded}, {w::player, p}});
  st.editTurn().value.windowKind = {};
  st.editTurn().value.windowStage = {};
  startTurn(nextPlayer(p));
}
// goes on until a player must act. Pending triggers go on the stack first, every time
void Rules::flow() {
  for (int guard = 0; guard < 1000; ++guard) {
    if (st.choice() || triggers()) return;
    if (st.turn()->windowKind || !st.stack().empty() || openDue()) return;
    if (!(*st.turn()->step == w::start)) {
      st.editTurn().value.priority = *st.turn()->player;
      return;
    }
    turnStep(w::main);
  }
  throw RuleError("no player to act after 1000 steps");
}
void Rules::added(int p) {
  Turn& t = st.editTurn().value;
  t.priority = 1 - p;
  t.passes = 0;
}
void Rules::afterResolve() {
  if (st.turn()->endNow && *st.turn()->endNow) return endNow();
  Turn& t = st.editTurn().value;
  t.priority = t.windowKind && *t.windowStage == w::foe ? 1 - *t.player : *t.player;
  t.passes = 0;
  if (st.stack().empty() && !t.windowKind && st.pending().empty()) t.due = w::stackEmpty;
}

// ---- a new game. cfg as in a replay; decks: [[card ids], [card ids]], the first is drawn first
void Rules::setUp(const Json& cfg, const Json& decks) {
  Json c = {{"hand", 5}, {"drawPhase", 0}, {"drawAction", 0}, {"first", 0}, {"race", nullptr}, {"seed", 1}};
  for (const auto& [k, x] : cfg.items()) c[k] = x;
  st.setConfig(toValue(c, texts));
  st.editGame().rng = static_cast<std::uint32_t>(static_cast<std::int64_t>(num(st.config(w::seed))));
  st.editGame().result = Maybe<Value>::null();
  for (std::size_t p = 0; p < 2; ++p)
    for (const Json& id : decks.at(p)) {
      const Text t = texts.of(id.get<std::string>());
      const Card* card = pool.card(t);
      addCard(t, static_cast<int>(p), card && card->frame == w::extraDeckUnit ? At::extra : At::deck);
    }
  const Value none, given = st.config(w::stops);
  const Value usual = Record{{w::opp, Record{{w::stackEmpty, true}, {w::passing, true}}}, {w::own, Record{}}};
  st.editGame().stops = truthy(given) ? given : Value(List{usual, usual});
  st.editGame().race = truthy(st.config(w::race)) ? Maybe<Value>(st.config(w::race)) : Maybe<Value>::null();
  // the avatars: the spells of each are its player's, for good; its life and race too unless the game gives its own
  std::vector<const Card*> avatars;
  for (const Value& id : asSet(st.config(w::avatars)))
    if (const Card* card = pool.card(asText(id)); card && card->frame == w::character) avatars.push_back(card);
  if (avatars.size() == 2) {
    for (int p = 0; p < 2; ++p) {
      const Card& a = *avatars[static_cast<std::size_t>(p)];
      Ctx x = context(p);
      run(List{texts.of("addMap"), List{w::v, List{p}}, w::spellsOf,
               List{w::union_, List{w::previousValue}, List{w::printedSpells, a.id}}, w::never},
          x);
      if (st.config(w::life).isNull()) st.editPlayer(p).life = tpw::whole(a.life);
    }
    if (!st.game().race && !truthy(st.config(w::noRace))) st.editGame().race = Value(List{avatars[0]->race, avatars[1]->race});
  }
  st.editActionPoints() = std::array<std::vector<ActionPoint>, 2>{};
  Turn t;
  t.player = t.priority = Maybe<int>::null();
  t.step = t.due = Maybe<Text>::null();
  st.editTurn() = t;
  for (int p = 0; p < 2; ++p) drawByRule(p, tpw::whole(num(st.config(w::hand))), w::deal, w::effect);
  const Json setup = cfg.value("setup", Json::object());
  putTable(setup);
  startTurn(isGiven(setup, "first") ? setup["first"].get<int>() : nextPlayer({}));
  if (isGiven(setup, "ap"))
    for (int p = 0; p < 2; ++p)
      for (int n = setup["ap"].at(static_cast<std::size_t>(p)).get<int>(); n > 0; --n) gainAP(p);
  flow();
}
// A test table (not in JS): cards that are somewhere when the game starts, besides the decks. {hand, gy, exile: [ids of player 0,
// ids of player 1], board: [{zone: "z0f0", cards: [the main summon, what lies beneath it, from the top]}], life, ap: [n, n],
// first}. Nothing triggers on it
void Rules::putTable(const Json& setup) {
  const auto fail = [&](const std::string& id, const std::string& where) {
    throw std::runtime_error((pool.card(texts.of(id)) ? texts.str(pool.card(texts.of(id))->name) : id) + " cannot be " + where);
  };
  for (const auto& [name, pile] : {std::pair("hand", At::hand), std::pair("gy", At::gy), std::pair("exile", At::exile)})
    for (int p = 0; isGiven(setup, name) && p < 2; ++p)
      for (const Json& id : setup[name].at(static_cast<std::size_t>(p))) {
        const Text t = texts.of(id.get<std::string>());
        const Card* card = pool.card(t);
        const bool extra = card && card->frame == w::extraDeckUnit;
        const Ref made = extra && pile == At::hand ? Ref() : addCard(t, p, extra ? At::extra : pile);
        if (!made) fail(id.get<std::string>(), std::string("in the ") + name);
        Ctx c = context(p);
        Dest to;
        to.place.at = pile;
        if (extra) moveTo(c, made, to, w::rule, {});
      }
  for (const Json& z : setup.value("board", Json::array())) {
    const std::string key = z.at("zone").get<std::string>();
    if (key.size() != 4 || key[0] != 'z') throw std::runtime_error("no zone " + key);
    const int p = key[1] - '0', zone = Ref::parse(key).number();
    Ctx c = context(p);
    const Json cards = z.at("cards");
    if (cards.empty()) continue;
    const std::string top = cards[0].get<std::string>();
    const Card* first = pool.card(texts.of(top));
    const Ref main = first ? summon(c, first->id, p, p, zone, w::main, first->token, false, {}) : Ref();
    if (!main) fail(top, "a main summon there");
    for (std::size_t i = cards.size() - 1; i > 0; --i) {  // the lowest first
      const std::string id = cards[i].get<std::string>();
      const Text t = texts.of(id);
      const Card* card = pool.card(t);
      const Ref made = card ? addCard(t, p, card->frame == w::extraDeckUnit ? At::extra : At::gy) : Ref();
      if (!made || !beneath(c, made, main, {})) fail(id, "beneath a summon");
    }
  }
  for (int p = 0; isGiven(setup, "life") && p < 2; ++p)
    if (const Json& n = setup["life"].at(static_cast<std::size_t>(p)); !n.is_null()) st.editPlayer(p).life = n.get<int>();
  st.editPending().clear();
}

// ---- commands
// the turn player's own actions: no window, an empty stack, their priority
Text Rules::openFor(int p) const {
  const Turn& t = *st.turn();
  if (*t.player != p) return w::turn;
  if (t.windowKind) return w::open_;
  return !st.stack().empty() || !t.priority || *t.priority != p ? w::priority : Text{};
}
// decided, and not both players chose to go on
bool Rules::over() const {
  const Game& g = st.game();
  return g.result && (!g.goOn || g.goOn->size() < 2);
}

namespace {
enum class Is { word, whole, yesNo, list };
struct Shape {
  Text t;
  std::vector<std::pair<Text, Is>> fields;
  bool anyTime = false;  // also while a question waits
};
const std::vector<Shape>& shapes() {
  static const std::vector<Shape> all = {
      {w::pass, {}, false},
      {w::draw, {}, false},
      {w::setStop, {{w::role, Is::word}, {w::kind, Is::word}, {w::on, Is::yesNo}}, true},
      {w::surrender, {}, true},
      {w::leave, {}, true},
      {w::devAdd, {{w::cardId, Is::word}}, true},
      {w::continue_, {}, true},
      {w::cast, {{w::card, Is::word}}, false},
      {w::activate, {{w::obj, Is::word}, {w::i, Is::whole}}, false},
      {w::answer, {{w::ids, Is::list}}, true},
      {w::back, {}, true},
      {w::cancel, {}, true},
      {w::attack, {{w::obj, Is::word}}, false},
  };
  return all;
}
bool fits(const Shape& s, const Record& cmd) {  // every field of its command, no other, of the right kind
  for (const auto& [k, is] : s.fields) {
    const Value v = field(cmd, k);
    if (is == Is::word ? !v.text() && !v.ref() : is == Is::whole ? !whole(v) : is == Is::yesNo ? !v.boolean() : !v.list())
      return false;
  }
  return std::all_of(cmd.begin(), cmd.end(), [&](const auto& x) {
    return x.first == w::t || std::any_of(s.fields.begin(), s.fields.end(), [&](const auto& f) { return f.first == x.first; });
  });
}
}  // namespace

Text Rules::why(int p, const Record& cmd, bool* done) {
  const Value t = field(cmd, w::t);
  const auto shape = std::find_if(shapes().begin(), shapes().end(), [&](const Shape& s) { return t.is(s.t); });
  if (shape == shapes().end()) return w::command;
  if (p != 0 && p != 1) return w::player;
  if (!fits(*shape, cmd)) return w::shape;
  if (!t.is(w::continue_) && over()) return w::over;
  if (st.choice() && !shape->anyTime) return w::choice;
  const Turn& now = *st.turn();
  const bool ended = static_cast<bool>(st.game().result);
  if (t.is(w::pass)) return now.priority && *now.priority == p && (now.windowKind || !st.stack().empty()) ? Text{} : w::priority;
  if (t.is(w::draw)) {
    if (!(num(st.config(w::drawAction)) > 0)) return w::step;
    const Text no = openFor(p);
    return no.n ? no : *now.step == w::main ? Text{} : w::step;
  }
  if (t.is(w::setStop)) {
    const Value kind = field(cmd, w::kind), role = field(cmd, w::role);
    return (kind.is(w::stackEmpty) || kind.is(w::value) || kind.is(w::combat) || kind.is(w::passing)) &&
                   (role.is(w::opp) || role.is(w::own))
               ? Text{}
               : w::stop;
  }
  if (t.is(w::surrender) || t.is(w::leave)) return ended ? w::over : Text{};
  if (t.is(w::devAdd)) {
    const Card* card = pool.card(asText(field(cmd, w::cardId)));
    return !truthy(st.config(w::dev)) ? w::dev : !card || card->token ? w::card : Text{};
  }
  if (t.is(w::continue_)) {
    const auto& go = st.game().goOn;
    return !ended ? w::result : go && std::find(go->begin(), go->end(), p) != go->end() ? w::over : Text{};
  }
  // asking changes nothing: working out targets may use the random generator
  const std::uint32_t rng = st.game().rng;
  const Text no = whyCommand(p, *t.text(), cmd, done);
  if (!(done && *done) && st.game().rng != rng) st.editGame().rng = rng;
  return no;
}

void Rules::pass(int p) {
  log({{w::type, w::pass}, {w::player, p}});
  if (!st.stack().empty()) {
    Turn& t = st.editTurn().value;
    if (++t.passes < 2) {
      t.priority = 1 - p;
      return;
    }
    t.passes = 0;
    resolveStack();
    if (!st.choice()) afterResolve();  // a question: once it is answered
    return;
  }
  // a window: the other player's, then the turn player's when they want the same stop, else it closes
  Turn& t = st.editTurn().value;
  const Text kind = *t.windowKind;
  if (*t.windowStage == w::foe && truthy(in(in(at(*st.game().stops, *t.player), w::own), kind))) {
    t.windowStage = w::turn;
    t.priority = t.player;
    log({{w::type, w::window_}, {w::kind, kind}, {w::stage, w::turn}});
    return;
  }
  t.windowKind = {};
  t.windowStage = {};
  t.priority = t.player;
  log({{w::type, w::windowClosed}, {w::kind, kind}});
}

// an error undoes the whole command
Text Rules::act(int p, const Record& cmd) {
  Trial trial(st);
  const int n = st.game().cmds ? *st.game().cmds : 0;
  st.editGame().cmdAt = n;  // every event says which command it came from
  bool done = false;
  if (const Text no = why(p, cmd, &done); no.n) return no;
  const Text t = *field(cmd, w::t).text();
  if (done) {
    // a cast or activation that asked nothing
  } else if (t == w::pass) {
    pass(p);
  } else if (t == w::draw) {
    drawByRule(p, tpw::whole(num(st.config(w::drawAction))), w::draw, w::action);
  } else if (t == w::setStop) {
    const Text role = *field(cmd, w::role).text();
    List stops = *st.game().stops->list();
    const Value mine = stops[static_cast<std::size_t>(p)];
    stops[static_cast<std::size_t>(p)] =
        with(*mine.record(), role, with(*in(mine, role).record(), *field(cmd, w::kind).text(), field(cmd, w::on)));
    st.editGame().stops = Value(std::move(stops));
  } else if (t == w::surrender || t == w::leave) {
    decide(1 - p, t == w::leave ? w::left : w::surrender);
  } else if (t == w::devAdd) {
    const Text id = asText(field(cmd, w::cardId));
    const Ref made = addCard(id, p, pool.card(id)->frame == w::extraDeckUnit ? At::extra : At::hand);
    log({{w::type, w::devAdd}, {w::player, p}, {w::card, Value::of(made)}});
  } else if (t == w::continue_) {
    auto& go = st.editGame().goOn;
    if (!go) go = std::vector<int>{};
    go.value.push_back(p);
    log({{w::type, w::continue_}, {w::player, p}});
  } else {
    run(p, t, cmd);
  }
  if (!(t == w::surrender) && !(t == w::leave) && !(t == w::continue_)) flow();
  st.editGame().cmdAt = Maybe<int>::null();
  st.editGame().cmds = n + 1;
  trial.keep();
  return {};
}

}  // namespace tpw
