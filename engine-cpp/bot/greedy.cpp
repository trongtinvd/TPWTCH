#include "bot/greedy.hpp"

#include <algorithm>
#include <cmath>
#include <limits>
#include <numeric>

#include "core/random.hpp"
#include "rules/common.hpp"

namespace tpw {
namespace {

constexpr int kEndings = 200;    // more endings tried per decision, past the first one of each move
constexpr int kAnswerSets = 24;  // answer sets tried per question, and sequences per move
constexpr int kPlayout = 200;    // commands per play-out: a loop is a bug of a card
constexpr int kDepth = 6;        // questions of one cast or activation expanded into sequences

struct Stop {};  // the caller wants the decision now

// a whole number, lo <= x <= hi
int between(std::uint32_t& rng, int lo, int hi) { return lo + static_cast<int>(std::floor(random(rng) * (hi - lo + 1))); }
template <class T>
void shuffle(std::vector<T>& l, std::uint32_t& rng) {
  for (std::size_t i = l.size(); i-- > 1;)
    std::swap(l[i], l[static_cast<std::size_t>(std::floor(random(rng) * static_cast<double>(i + 1)))]);
}

// ---- questions
struct Range {  // how many options an answer takes
  int lo, hi;
};
Range range(const Choice& c) {
  const double m = static_cast<double>(c.options.list()->size()), hi = std::min(c.n, m);
  return {static_cast<int>(std::max(0.0, std::min(c.min, hi))), static_cast<int>(hi)};
}
// the order of triggers, cards arranged on the deck: the answer is a sequence, not a set
bool ordered(const Choice& c) {
  const Value kind = c.about && c.about->record() ? field(*c.about->record(), w::kind) : Value();
  return kind.is(w::order) || kind.is(w::arrange);
}
double ways(int m, int k) {  // m over k
  double r = 1;
  for (int i = 0; i < k; ++i) r = r * (m - i) / (i + 1);
  return r;
}
double factorial(int k) {
  double r = 1;
  for (int i = 2; i <= k; ++i) r *= i;
  return r;
}

// the answers to try: every one when they are few, else random ones, all different
std::vector<List> answerSets(const Choice& c, std::uint32_t& rng) {
  const List& options = *c.options.list();
  const int m = static_cast<int>(options.size());
  const auto [lo, hi] = range(c);
  const bool seq = ordered(c);
  const auto at = [&](int i) { return options[static_cast<std::size_t>(i)]; };
  std::vector<List> out;
  double total = 0;
  for (int k = lo; k <= hi; ++k) total += ways(m, k) * (seq ? factorial(k) : 1);
  if (total <= kAnswerSets) {
    std::vector<bool> used(options.size());
    List acc;
    const std::function<void(int, std::size_t)> walk = [&](int start, std::size_t k) {
      if (acc.size() == k) return void(out.push_back(acc));
      for (int i = seq ? 0 : start; i < m; ++i) {
        if (used[static_cast<std::size_t>(i)]) continue;
        used[static_cast<std::size_t>(i)] = true;
        acc.push_back(at(i));
        walk(i + 1, k);
        acc.pop_back();
        used[static_cast<std::size_t>(i)] = false;
      }
    };
    for (int k = lo; k <= hi; ++k) walk(0, static_cast<std::size_t>(k));
    return out;
  }
  std::vector<std::vector<int>> seen;
  for (int tries = 0; static_cast<int>(out.size()) < kAnswerSets && tries < kAnswerSets * 20; ++tries) {
    const int k = between(rng, lo, hi);
    std::vector<int> pick(options.size());
    std::iota(pick.begin(), pick.end(), 0);
    shuffle(pick, rng);
    pick.resize(static_cast<std::size_t>(k));
    for (int& i : pick)  // the same option twice counts as one
      i = static_cast<int>(std::find_if(options.begin(), options.end(), [&](const Value& x) { return same(x, at(i)); }) -
                           options.begin());
    if (!seq) std::sort(pick.begin(), pick.end());
    if (std::find(seen.begin(), seen.end(), pick) != seen.end()) continue;
    List ids;
    for (const int i : pick) ids.push_back(at(i));
    out.push_back(std::move(ids));
    seen.push_back(std::move(pick));
  }
  return out;
}
// the first option: a sequence keeps its order with everything in it, a set takes the fewest (at least one). Then single options,
// then none, for a first one the engine refuses
std::vector<List> defaults(const Choice& c) {
  const List& options = *c.options.list();
  const auto [lo, hi] = range(c);
  const int n = ordered(c) ? hi : std::min(hi, std::max(lo, 1));
  std::vector<List> out{List(options.begin(), options.begin() + n)};
  if (lo <= 1)
    for (const Value& x : options) out.push_back({x});
  if (lo == 0) out.push_back({});
  return out;
}
bool sameList(const List& a, const List& b) {
  return std::equal(a.begin(), a.end(), b.begin(), b.end(), [](const Value& x, const Value& y) { return same(x, y); });
}
// what a question looks like: a later one is matched with the one that was expected
std::string looks(const Choice& c, const Texts& texts) {
  std::vector<std::string> options;
  for (const Value& x : *c.options.list()) options.push_back(plainText(toJson(x, texts)));
  std::sort(options.begin(), options.end());
  std::string out = std::to_string(c.player) + "|" + std::to_string(c.n) + "|" + std::to_string(c.min) + "|";
  if (c.about && c.about->record()) out += jsText(field(*c.about->record(), w::kind), texts);
  for (const std::string& s : options) out += "|" + s;
  return out;
}

Record answer(const List& ids) { return {{w::t, w::answer}, {w::ids, ids}}; }
double rounded(double x) { return std::floor(x * 10 + 0.5) / 10; }
// an expected answer without the spell that asks it: "picks Havnis for Merrli: Fusion" -> "picks Havnis"
std::string brief(const std::string& t) {
  const std::size_t at = t.rfind(" for ");
  return t.rfind("picks material", 0) == 0 || at == std::string::npos ? t : t.substr(0, at);
}

}  // namespace

// a command of a play-out, after the one before it
struct GreedyBot::Step {
  std::shared_ptr<const Step> before;
  int player;
  Record cmd;
  enum class Own {
    no,
    yes,
    late
  } own = Own::no;  // an answer of the bot; late: named before it was given (an ending tried later)
  std::string key;  // own: which question
};

struct GreedyBot::Search {
  using StepPtr = std::shared_ptr<const Step>;
  using Saved = std::shared_ptr<const State>;
  enum class Kind { pass, passing, attack, cast, activate, answer };
  struct Open {  // an answer not tried yet
    Saved at;
    List ids;
    std::string key;
    StepPtr line;
    int i;
    bool zone;
    double v;
  };
  struct Part {  // a command of a move, and the question it answers (empty: the move itself)
    Record cmd;
    std::string asked;
  };
  struct Move {
    std::vector<Part> parts;
    Kind kind;
    bool ended = false;
    double v = 0;  // its best ending
    StepPtr line;
    std::vector<Open> open;
  };

  GreedyBot& bot;
  State& st;
  Rules& r;
  std::uint32_t& rng;
  const BotWeights& w8;
  const int p;
  const std::function<bool()> stop;
  Saved eye;
  int turn = 0;
  std::vector<Move> moves;
  int endings = 0;
  bool capped = false, cut = false;
  std::optional<double> base;

  Search(GreedyBot& b, int player, std::function<bool()> s)
      : bot(b), st(b.work_), r(b.rules_), rng(b.rng_), w8(b.weights_), p(player), stop(std::move(s)) {}

  Saved save() const {
    auto s = std::make_shared<State>(bot.pool_->sharedTexts());
    s->copyFrom(st);
    return s;
  }
  // an engine error is a refusal
  bool act(int player, const Record& cmd) {
    try {
      return !r.act(player, cmd).n;
    } catch (const std::exception&) {
      return false;
    }
  }
  void tick() const {
    if (!moves.empty() && stop && stop()) throw Stop{};
  }

  void look(const State& game);
  double score();
  double call(Text name, std::vector<Value> args) {
    try {
      Ctx c = r.context();
      return num(c.call(name, std::move(args)));
    } catch (const std::exception&) {
      return 0;
    }
  }
  int sign(Ref id) {
    int c;
    try {
      c = r.controllerOf(id);
    } catch (const std::exception&) {
      c = st.object(id).owner;
    }
    return c == p ? 1 : -1;
  }
  bool attacks(Ref id) {
    try {
      return r.canAttack(id);
    } catch (const std::exception&) {
      return false;
    }
  }

  void playout(Move& m, StepPtr line, int from);
  void first(std::vector<Part> parts, Kind kind);
  Pauses deepen();
  bool ownStep() const { return st.choice() && st.choice()->player == p && r.canCancel(); }
  std::vector<std::pair<Record, Kind>> commands();
  Pauses run();
  Json note(const Move* chosen);
  std::string told(int player, const Record& cmd);
  Json board();
};

// the bot's-eye copy: what it may not see is dealt again
void GreedyBot::Search::look(const State& game) {
  st.copyFrom(game);
  const int q = 1 - p;
  struct Slot {
    At at;
    std::size_t i;
  };
  std::vector<Slot> slots;
  std::vector<Ref> cards;
  const auto hidden = [&](At at, int who) {
    const auto& pile = st.pile(at, who);
    for (std::size_t i = 0; i < pile.size(); ++i)
      if (!r.visible(st.object(pile[i]), p)) slots.push_back({at, i}), cards.push_back(pile[i]);
  };
  hidden(At::deck, p);  // its own deck: these change places among themselves
  shuffle(cards, rng);
  for (std::size_t k = 0; k < slots.size(); ++k) st.editPile(At::deck, p)[slots[k].i] = cards[k];
  slots.clear();
  cards.clear();
  for (const At at : {At::hand, At::deck, At::exile}) hidden(at, q);
  shuffle(cards, rng);
  for (std::size_t k = 0; k < slots.size(); ++k) {
    st.editPile(slots[k].at, q)[slots[k].i] = cards[k];
    Place place;
    place.at = slots[k].at;
    place.down = place.at == At::exile;
    st.editObject(cards[k]).place = place;
  }
  if (st.secrets()) {  // it may not know where the foe's secrets are: its copy has none
    const auto unknown = [&](const Status& s) {
      const Secret* x = r.secretOf(s);
      return x && x->open && x->by != p;
    };
    const auto clean = [&](const std::vector<Status>& l, auto edit) {
      if (std::any_of(l.begin(), l.end(), unknown)) std::erase_if(edit(), unknown);
    };
    for (std::size_t i = 0; i < st.objects().size(); ++i) {
      const Object& o = st.objects()[i];
      clean(o.statuses, [&]() -> auto& { return st.editObject(o.id).statuses; });
    }
    for (int z = 0; z < 20; ++z) clean(st.zone(z).statuses, [&]() -> auto& { return st.editZone(z).statuses; });
    for (int i = 0; i < 2; ++i) clean(st.player(i).statuses, [&]() -> auto& { return st.editPlayer(i).statuses; });
  }
  st.editGame().rng = static_cast<std::uint32_t>(random(rng) * 4294967296.0);  // it may not foresee a random result
  turn = st.turn()->n;
  eye = save();
}

double GreedyBot::Search::score() {
  const int q = 1 - p;
  double summons = 0, attack = 0, lasting = 0;
  const auto maps = [&](const std::vector<Status>& l) {
    for (const Status& s : l)
      if (s.kind == StatusKind::map && s.map->controller && (*s.map->controller == 0 || *s.map->controller == 1))
        lasting += *s.map->controller == p ? 1 : -1;
  };
  for (int z = 0; z < 20; ++z) {
    const Ref id = st.zone(z).main;
    if (!id || !st.find(id)) continue;
    const int k = sign(id);
    double v = w8.summon;
    if (k > 0 || r.sees(p, id)) {
      const bool unit = r.hasStat(id, true);
      const double power = unit ? call(w::power, {id}) : 0;
      v += w8.power * power + w8.hp * std::max(0.0, call(w::hp, {id}));
      if (unit && power > 0 && call(w::counters, {List{id}, w::attack}) > 0 && attacks(id)) attack += k * power;
      lasting += k * static_cast<double>(r.workingPassives(st.object(id)).size());
    }
    summons += k * v;
  }
  for (int i = 0; i < 2; ++i) maps(st.player(i).statuses);
  for (int z = 0; z < 20; ++z) maps(st.zone(z).statuses);
  for (const Object& o : st.objects())
    if (o.place.at != At::none && !o.statuses.empty() && (o.place.at == At::board || o.place.at == At::stack || r.visible(o, p)))
      maps(o.statuses);
  double result = 0;
  if (st.game().result) {
    const Value winner = field(*st.game().result->record(), w::winner);
    if (const double* n = winner.number()) result = *n == p ? 1 : -1;
  }
  const auto ap = [&](int i) { return st.actionPoints() ? r.unspentAP(i) : 0; };
  return w8.win * result + w8.ownLife * r.life(p) - w8.foeLifeLost * r.life(q) + summons +
         w8.hand * static_cast<double>(st.pile(At::hand, p).size()) + w8.ap * (ap(p) - ap(q)) + w8.attack * attack +
         w8.lasting * lasting;
}

// both players pass until the stack is empty again, the turn ends or the game ends. The foe's questions take the first option,
// the bot's own the expected answer or the first option; every other answer is kept in m.open
void GreedyBot::Search::playout(Move& m, StepPtr line, int from) {
  std::vector<Open> opened;
  const Texts& texts = r.texts;
  for (int i = from; i < kPlayout; ++i) {
    if (st.game().result || st.turn()->n != turn) break;
    if (st.choice()) {
      const Choice c = *st.choice();
      const bool own = c.player == p;
      std::string key;
      std::vector<List> tries, sets;
      if (own) {
        key = looks(c, texts);
        if (const auto it = bot.hint_.find(key); it != bot.hint_.end()) tries.push_back(it->second);
        sets = answerSets(c, rng);
      }
      for (List& l : defaults(c)) tries.push_back(std::move(l));
      const Saved at = sets.size() > 1 ? save() : nullptr;
      const auto ids = std::find_if(tries.begin(), tries.end(), [&](const List& l) { return act(c.player, answer(l)); });
      tick();
      if (ids == tries.end()) break;  // nothing answers: leave it
      if (at) {
        const List& options = *c.options.list();
        const bool zone = std::all_of(options.begin(), options.end(),
                                      [](const Value& x) { return x.ref() && x.ref()->kind() == Ref::Kind::zone; });
        for (List& l : sets)
          if (!sameList(l, *ids)) opened.push_back({at, std::move(l), key, line, i + 1, zone, 0});
      }
      line = std::make_shared<Step>(Step{line, c.player, answer(*ids), own ? Step::Own::yes : Step::Own::no, key});
    } else if (!st.stack().empty() || (st.turn()->windowKind)) {
      const int who = *st.turn()->priority;
      const bool ok = act(who, {{w::t, w::pass}});
      tick();
      if (!ok) break;
      line = std::make_shared<Step>(Step{line, who, {{w::t, w::pass}}, Step::Own::no, {}});
    } else {
      break;
    }
  }
  const double v = score();
  for (Open& o : opened) {
    o.v = v;
    m.open.push_back(std::move(o));
  }
  if (!m.ended || v > m.v) {
    m.ended = true;
    m.v = v;
    m.line = line;
  }
}
void GreedyBot::Search::first(std::vector<Part> parts, Kind kind) {
  Move m{std::move(parts), kind, false, 0, nullptr, {}};
  playout(m, nullptr, 0);
  moves.push_back(std::move(m));
  ++endings;
  tick();
}
// the other endings, one more per move in turn until none is left: the one branching off the best ending first, zone picks last
Pauses GreedyBot::Search::deepen() {
  if (moves.size() < 2) co_return;  // nothing to compare
  int left = kEndings;
  const auto open = [&] { return std::any_of(moves.begin(), moves.end(), [](const Move& m) { return !m.open.empty(); }); };
  while (left > 0 && open()) {
    std::vector<Move*> live;
    for (Move& m : moves)
      if (!m.open.empty()) live.push_back(&m);
    for (Move* m : live)
      while (left > 0 && !m->open.empty()) {
        std::size_t k = 0;
        for (std::size_t j = 1; j < m->open.size(); ++j) {
          const Open &a = m->open[j], &b = m->open[k];
          if (a.zone != b.zone ? b.zone : a.v > b.v) k = j;
        }
        const Open o = std::move(m->open[k]);
        m->open.erase(m->open.begin() + static_cast<std::ptrdiff_t>(k));
        st.copyFrom(*o.at);
        const bool ok = act(p, answer(o.ids));
        tick();
        if (!ok) continue;  // a refused answer costs nothing
        --left;
        ++endings;
        playout(*m, std::make_shared<Step>(Step{o.line, p, answer(o.ids), Step::Own::late, o.key}), o.i);
        co_yield 0;
        break;
      }
  }
  capped = open();
}

// the commands at priority, in the order they are tried when the decision is cut
std::vector<std::pair<Record, GreedyBot::Search::Kind>> GreedyBot::Search::commands() {
  std::vector<std::pair<Record, Kind>> out;
  out.push_back({{{w::t, w::pass}}, Kind::pass});
  out.push_back({{{w::t, w::draw}}, Kind::cast});
  for (const Ref id : st.pile(At::hand, p)) out.push_back({{{w::t, w::cast}, {w::card, id}}, Kind::cast});
  const auto activates = [&](Ref holder, const Value& obj) {
    const auto& spells = r.spellsOf(holder, SpellKind::activate);
    for (std::size_t i = 0; i < spells.size(); ++i)
      out.push_back({{{w::t, w::activate}, {w::obj, obj}, {w::i, static_cast<int>(i)}},
                     holder.kind() == Ref::Kind::player && spells[i].spell->role == w::passing ? Kind::passing : Kind::activate});
  };
  for (std::size_t i = 0; i < st.objects().size(); ++i) {
    const Object& o = st.objects()[i];
    if (o.type != Type::card && o.type != Type::summon) continue;
    activates(o.id, o.id);
    if (o.type == Type::summon && o.place.at == At::board) out.push_back({{{w::t, w::attack}, {w::obj, o.id}}, Kind::attack});
  }
  activates(Ref::player(p), w::player);
  const auto rank = [](Kind k) { return static_cast<int>(k); };
  std::stable_sort(out.begin(), out.end(), [&](const auto& a, const auto& b) { return rank(a.second) < rank(b.second); });
  return out;
}

Pauses GreedyBot::Search::run() {
  if (st.choice()) {  // a question asked of the bot now: each answer, played out
    if (st.choice()->player != p) co_return;
    for (const List& ids : answerSets(*st.choice(), rng)) {
      st.copyFrom(*eye);
      const bool ok = act(p, answer(ids));
      tick();
      if (!ok) continue;
      first({{answer(ids), {}}}, Kind::answer);
      co_yield 0;
    }
    for (Pauses more = deepen(); more.step();) co_yield 0;
    co_return;
  }
  base = score();
  struct Front {
    Saved at;
    std::vector<Part> parts;
  };
  for (const auto& [cmd, kind] : commands()) {
    // the move and its own questions: one sequence per answer set
    std::vector<Front> front{{eye, {}}};
    for (int d = 0; d <= kDepth && !front.empty(); ++d) {
      std::vector<Front> next, done;
      for (Front& f : front) {
        st.copyFrom(*f.at);
        if (d && !ownStep()) {
          done.push_back(std::move(f));
          continue;
        }
        std::vector<Record> steps;
        std::string asked;
        if (d) {
          asked = looks(*st.choice(), r.texts);
          for (const List& ids : answerSets(*st.choice(), rng)) steps.push_back(answer(ids));
        } else {
          steps.push_back(cmd);
        }
        bool moved = false;
        for (const Record& c : steps) {
          if (moved) st.copyFrom(*f.at);
          moved = act(p, c);
          tick();
          if (!moved) continue;
          std::vector<Part> parts = f.parts;
          parts.push_back({c, asked});
          next.push_back({save(), std::move(parts)});
        }
      }
      const bool more = !next.empty();
      if (next.size() > static_cast<std::size_t>(kAnswerSets)) {
        shuffle(next, rng);
        next.resize(static_cast<std::size_t>(kAnswerSets));
      }
      front = std::move(done);
      for (Front& f : next) front.push_back(std::move(f));
      if (!more) break;
    }
    for (Front& f : front)
      if (!f.parts.empty()) {
        st.copyFrom(*f.at);
        first(std::move(f.parts), kind);
        co_yield 0;
      }
  }
  for (Pauses more = deepen(); more.step();) co_yield 0;
}

// ---- the reasoning, in names as the players know them. The words are made afterwards: the noted lines are played once more
std::string GreedyBot::Search::told(int player, const Record& cmd) {
  Views& v = *bot.words_;
  const Value t = field(cmd, w::t), obj = field(cmd, w::obj);
  if (t.is(w::answer)) {
    const std::string s = v.answered(*st.choice(), *field(cmd, w::ids).list());
    return s.size() > 3 && s[0] == 'P' && s[2] == ' ' ? s.substr(3) : s;
  }
  if (t.is(w::cast)) return "cast " + v.nameFor(field(cmd, w::card));
  if (t.is(w::attack)) return "attack with " + v.nameFor(obj);
  if (!t.is(w::activate)) return r.texts.str(*t.text());
  const bool own = obj.is(w::player);
  const auto& spells = r.spellsOf(own ? Ref::player(player) : *obj.ref(), SpellKind::activate);
  const Text name = spells.at(static_cast<std::size_t>(num(field(cmd, w::i)))).spell->name;
  const std::string n = name.n ? r.texts.str(name) : "ability";
  return own ? "use the " + n : "activate " + v.nameFor(obj) + ": " + n;
}
Json GreedyBot::Search::board() {
  Json out = {Json::array(), Json::array()};
  for (int z = 0; z < 20; ++z) {
    const Ref id = st.zone(z).main;
    if (!id || !st.find(id)) continue;
    const auto text = [&](double x) { return jsText(Value(x), r.texts); };
    out[static_cast<std::size_t>(r.controllerOf(id))].push_back(bot.words_->nameFor(id) + " " +
                                                                (r.hasStat(id, true) ? text(call(w::power, {id})) + "/" : "HP ") +
                                                                text(call(w::hp, {id})));
  }
  return out;
}
Json GreedyBot::Search::note(const Move* chosen) {
  if (moves.size() < 2 || !chosen) return nullptr;
  std::vector<const Move*> all;
  for (const Move& m : moves) all.push_back(&m);
  std::stable_sort(all.begin(), all.end(),
                   [&](const Move* a, const Move* b) { return a->v != b->v ? a->v > b->v : a == chosen && b != chosen; });
  if (!bot.words_) bot.words_ = std::make_unique<Views>(r);
  r.wording = bot.words_.get();
  Json top = Json::array();
  for (std::size_t i = 0; i < all.size(); ++i) {
    const Move& m = *all[i];
    if (i >= 5 && &m != chosen) continue;
    st.copyFrom(*eye);
    std::string what;
    for (const Part& part : m.parts) {
      what += (what.empty() ? "" : ", ") + told(p, part.cmd);
      act(p, part.cmd);
    }
    std::vector<const Step*> line;
    for (const Step* s = m.line.get(); s; s = s->before.get()) line.push_back(s);
    std::reverse(line.begin(), line.end());
    Json then = Json::array();
    for (const Step* s : line) {
      const std::optional<Choice> asked = s->own == Step::Own::yes ? std::optional(*st.choice()) : std::nullopt;
      if (s->own == Step::Own::late) then.push_back(brief(told(p, s->cmd)));
      act(s->player, s->cmd);
      if (!asked) continue;
      const std::string t = bot.words_->answered(*asked, *field(s->cmd, w::ids).list());
      then.push_back(brief(t.size() > 3 && t[0] == 'P' && t[2] == ' ' ? t.substr(3) : t));
    }
    Json j = {{"do", what},
              {"v", rounded(m.v)},
              {"then", then},
              {"life", {r.life(0), r.life(1)}},
              {"hand", st.pile(At::hand, p).size()},
              {"board", board()}};
    if (&m == chosen) j["chosen"] = true;
    top.push_back(std::move(j));
  }
  r.wording = nullptr;
  return {{"base", base ? Json(rounded(*base)) : Json(nullptr)},
          {"moves", moves.size()},
          {"endings", endings},
          {"capped", capped},
          {"cut", cut},
          {"top", top}};
}

GreedyBot::GreedyBot(std::shared_ptr<const Pool> pool, std::int32_t seed, BotWeights weights)
    : pool_(std::move(pool)),
      rng_(static_cast<std::uint32_t>(seed) * 2654435761u),
      weights_(weights),
      work_(pool_->sharedTexts()),
      rules_(pool_, work_) {}
GreedyBot::~GreedyBot() = default;

void GreedyBot::forget() {
  plan_ = {};
  hint_.clear();
}

Decision GreedyBot::choose(const State& game, int p, const std::function<bool()>& stop, bool notes) {
  begin(game, p, stop);
  while (step()) {
  }
  return finish(notes);
}
void GreedyBot::begin(const State& game, int p, std::function<bool()> stop) {
  thinking_ = {};
  search_.reset();
  planned_.reset();
  asked_ = static_cast<bool>(game.choice());
  count_ = game.game().cmds ? *game.game().cmds : 0;
  if (!plan_.rest.empty() && game.choice() && game.choice()->player == p && plan_.at == count_ &&
      plan_.rest.front().second == looks(*game.choice(), rules_.texts)) {
    planned_.emplace();
    planned_->planned = true;
    planned_->ranked.push_back(std::move(plan_.rest.front().first));
    plan_.rest.erase(plan_.rest.begin());
    ++plan_.at;
    return;
  }
  plan_ = {};
  search_ = std::make_unique<Search>(*this, p, std::move(stop));
  search_->look(game);
  thinking_ = search_->run();
}
bool GreedyBot::step() {
  if (!search_) return false;
  try {
    return thinking_.step();
  } catch (const Stop&) {
    search_->cut = true;
    return false;
  }
}
Decision GreedyBot::finish(bool notes) {
  if (planned_) return *std::exchange(planned_, std::nullopt);
  Decision out;
  if (!search_) return out;
  Search& s = *search_;
  // the best move by its best ending; a pass (doing nothing) is not one of them. Equal scores: the bot's random numbers pick
  using Kind = Search::Kind;
  const auto of = [&](Kind k) -> const Search::Move* {
    const auto it = std::find_if(s.moves.begin(), s.moves.end(), [&](const auto& m) { return m.kind == k; });
    return it == s.moves.end() ? nullptr : &*it;
  };
  const Search::Move *pass = of(Kind::pass), *passing = of(Kind::passing);
  std::vector<const Search::Move*> others, ties;
  for (const auto& m : s.moves)
    if (&m != pass) others.push_back(&m);
  double top = -std::numeric_limits<double>::infinity();
  for (const auto* m : others) top = std::max(top, m->v);
  for (const auto* m : others)
    if (m->v == top) ties.push_back(m);
  const Search::Move* best = ties.empty() ? nullptr
                             : ties.size() == 1
                                 ? ties[0]
                                 : ties[static_cast<std::size_t>(between(rng_, 0, static_cast<int>(ties.size()) - 1))];
  if (pass) s.base = pass->v;
  const Search::Move* chosen = asked_ || (best && best->v > *s.base) ? best : pass ? pass : passing ? passing : best;

  hint_.clear();
  if (chosen) {
    for (const Step* x = chosen->line.get(); x; x = x->before.get())
      if (x->own != Step::Own::no)
        hint_.try_emplace(x->key, *field(x->cmd, w::ids).list());  // the last answer to a question counts
    if (chosen->parts.size() > 1) {
      plan_.at = count_ + 1;
      for (std::size_t i = 1; i < chosen->parts.size(); ++i)
        plan_.rest.emplace_back(chosen->parts[i].cmd, chosen->parts[i].asked);
    }
  }
  std::vector<std::string> said;
  const auto add = [&](const Search::Move* m) {
    if (!m) return;
    const Record& cmd = m->parts[0].cmd;
    std::string t = plainText(toJson(Value(cmd), rules_.texts));
    if (std::find(said.begin(), said.end(), t) != said.end()) return;
    said.push_back(std::move(t));
    out.ranked.push_back(cmd);
  };
  std::stable_sort(others.begin(), others.end(), [](const auto* a, const auto* b) { return a->v > b->v; });
  add(chosen);
  for (const auto* m : others) add(m);
  add(pass);
  add(passing);
  out.capped = s.capped;
  out.cut = s.cut;
  out.tried = static_cast<int>(s.moves.size());
  out.endings = s.endings;
  if (best) out.score = best->v;
  out.base = s.base;
  if (notes) out.note = s.note(chosen);
  thinking_ = {};
  search_.reset();
  return out;
}

}  // namespace tpw
