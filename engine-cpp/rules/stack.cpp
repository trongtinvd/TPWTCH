// stack.cpp - casting, activating, triggers going on the stack, resolving, and questions in the middle of a spell
// (js/engine/stack.js). A step (a cast, an activation, a resolution, the pending triggers) that needs an answer it does not have
// stops, everything it did is undone and the question is kept (State::choice); the answer runs the step again from the start with
// every answer so far.
#include "rules/common.hpp"

namespace tpw {
namespace {

Record commandRecord(const Record& cmd) {  // {t, card, obj, i}: what a step keeps of its command
  Record out;
  for (const Text k : {w::t, w::card, w::obj, w::i})
    if (const Value* v = get(cmd, k)) out.emplace_back(k, *v);
  return out;
}
// the card or object a command is about
Value commandThing(const Record& cmd) {
  const Value card = field(cmd, w::card);
  return card.isNull() ? field(cmd, w::obj) : card;
}
bool undoable(const Record& step) {
  const Value kind = field(step, w::kind);
  return kind.is(w::cast) || kind.is(w::activate);
}
bool isStep(const Record& e, Text what) { return field(e, w::type).is(w::step) && field(e, w::step).is(what); }
bool castableFrom(const Spell& s, Text at) { return s.in.empty() ? at == w::hand : s.worksIn(at); }
std::shared_ptr<const StackInfo> kept(StackInfo s) { return std::make_shared<const StackInfo>(std::move(s)); }
bool reads(const Value& t) {  // does a cost read something that is only settled later?
  const List* l = t.list();
  if (!l) return false;
  if (const Text* n = l->empty() ? nullptr : (*l)[0].text())
    for (const Text x :
         {w::target, w::param, w::readWhenPut, w::mode, w::it_, w::pick, w::pickTotal, w::choose, w::chooseNow, w::sayYes})
      if (*n == x) return true;
  return std::any_of(l->begin(), l->end(), reads);
}

// no words while something is only tried
struct Silent {
  Rules& r;
  Wording* was;
  explicit Silent(Rules& rules) : r(rules), was(std::exchange(rules.wording, nullptr)) {}
  ~Silent() { r.wording = was; }
};

struct Asked {};  // a cost asks something
struct Refuser : Chooser {
  List ask(const Question&) override { throw Asked{}; }
};
struct FirstOptions : Chooser {
  List ask(const Question& q) override {
    List out = q.options;
    if (std::ssize(out) > q.n) out.resize(static_cast<std::size_t>(std::max(0, q.n)));
    return out;
  }
};
// every question a trigger asks says which trigger it is
struct ForTrigger : Chooser {
  Chooser& to;
  Record trigger;
  ForTrigger(Chooser& c, Record t) : to(c), trigger(std::move(t)) {}
  List ask(const Question& q) override {
    Question with = q;
    if (!get(with.about, w::trigger)) with.about.emplace_back(w::trigger, trigger);
    return to.ask(with);
  }
};

// events made while it is open belong to it
struct Frame {
  State& st;
  std::size_t depth;
  Frame(Rules& r, Record e) : st(r.st), depth(r.st.game().frames.size()) {
    const Event ev = r.note(std::move(e));
    st.editGame().frames.push_back(whole(num(field(*ev, w::seq))));
  }
  ~Frame() {
    if (st.game().frames.size() > depth) st.editGame().frames.resize(depth);
  }
};

}  // namespace

// ---- answers in order; the first question without one stops the step
struct Rules::Asker : Chooser {
  struct Stop {};
  Rules& r;
  const List& answers;
  int player;  // who is asked when a question names nobody
  std::size_t next = 0, events;
  // what the step knew when it stopped
  Question question;
  std::vector<Ref> seen;
  std::uint32_t rng = 0;
  bool drew = false;
  std::function<void()> look;  // run when the step stops, in the middle of it
  Asker(Rules& rules, const List& a, int p) : r(rules), answers(a), player(p), events(rules.st.events().size()) {}
  std::vector<Ref> known() const {
    std::vector<Ref> out;
    for (const Object& o : r.st.objects())
      for (const Status& s : o.statuses)
        if (s.kind == StatusKind::revealed && std::find(s.to.begin(), s.to.end(), question.player) != s.to.end()) {
          out.push_back(o.id);
          break;
        }
    return out;
  }
  List ask(const Question& q) override {
    if (next < answers.size()) return asSet(answers[next++]);
    question = q;
    if (question.player < 0) question.player = player;
    seen = known();
    rng = r.st.game().rng;
    const auto& ev = r.st.events();
    for (std::size_t i = events; i < ev.size(); ++i)
      drew |= field(*ev[i], w::type).is(w::move) && wasAt(*ev[i], w::from, w::deck);
    if (look) look();
    throw Stop{};
  }
};

const Spell* Rules::spellOf(const Object& o) const {
  if (o.spell) return pool.spell(*o.spell);
  const Card* c = cardOf(o);
  return c ? c->defaultSpell.get() : nullptr;
}

// ---- timing
Text Rules::timing(int p, const Spell& s) {
  Ctx c = context();
  const Value speed = c.call(w::speedOf, {Value(std::shared_ptr<const Boxed>(std::make_shared<SpellBox>(&s)))});
  if (speed.is(w::Slow)) {
    const Text no = openFor(p);
    return no.n ? no : *st.turn()->step == w::main ? Text{} : w::step;
  }
  return st.turn()->priority && *st.turn()->priority == p ? Text{} : w::priority;
}
bool Rules::mayCast(int p, Ref id) {
  Ctx c = context(p);
  return truthy(ask(c, w::canCast, {List{p}, List{id}}));
}

// did this spell of this source go on the stack this turn?
bool Rules::usedThisTurn(Ref source, Text spell) const {
  const auto& ev = st.events();
  for (std::size_t i = ev.size(); i-- > 0;) {
    const Record& e = *ev[i];
    if (isStep(e, w::start)) return false;
    if (!field(e, w::type).is(w::move) || !wasAt(e, w::to, w::stack)) continue;
    if (const Value as = field(e, w::as); !as.is(w::activate) && !as.is(w::trigger)) continue;
    const Object* o = st.find(field(e, w::what).asRef());
    if (o && o->source && *o->source == source && o->spell && *o->spell == spell) return true;
  }
  return false;
}

// ---- settling: condition, modes, targets, fixed numbers, costs. What the stack object keeps, or why it cannot go on the stack
// tried: a player's own cast or activation. A condition that fails only because of something they cannot see does not refuse it,
// or the refusal would tell them; it does nothing when it resolves
std::variant<StackInfo, Text> Rules::settle(const Spell& s, Ctx& c, Skip skip, bool tried) {
  const auto plain = [&] {  // a run without parameters
    Ctx in = c;
    in.params = std::make_shared<Params>();
    return in;
  };
  const bool fails = !skip.cond && !s.cond.isNull() && !truthy(run(s.cond, plain()));
  if (fails && !(tried && hidden(s.cond, plain(), c.controller))) return w::cond;
  if (!skip.cost && !costsPayable(s, c)) return w::cost;
  auto modes = pickModes(s, plain(), nullptr, nullptr);
  if (!modes) return w::mode;
  c.run->modes = modes->modes;
  if (!declare(s, c)) return w::target;
  List decl, shown;
  for (const Value& node : targetNodes(s, &c.run->modes)) {
    const List& ids = c.run->targets[node.list()];
    decl.push_back(ids);
    for (const Value& x : ids)
      if (const Object* o = objectOf(c, x); o && o->place.at == At::extra) shown.push_back(x);
  }
  if (!shown.empty()) reveal(shown, {0, 1});  // a target in an extra deck is shown to both
  List fixed;
  std::vector<std::pair<Node, double>> numbers;
  for (const Value& node : fixedNodes(s)) {
    numbers.emplace_back(node.list(), num(run((*node.list())[1], c)));
    fixed.push_back(numbers.back().second);
  }
  for (const auto& [node, n] : numbers) c.run->fixed[node] = n;
  if (!skip.cost) {
    c.paying = true;
    if (!c.job) {  // materials paid in a cast's own cost are marked by this job
      c.job = std::make_shared<Job>();
      c.job->id = st.game().seq;
    }
    bool paid = true;
    for (const Value& t : s.cost)
      if (!truthy(run(t, c))) {
        paid = false;
        break;
      }
    c.paying = false;
    if (!paid) return w::cost;
  }
  StackInfo out;
  out.decl = Value(std::move(decl));
  if (!skip.cost) out.matJob = materialJob(c);
  if (!fixed.empty()) out.fixed = Value(std::move(fixed));
  if (!modes->list.empty()) out.modes = Value(modes->list);
  if (!modes->duds.empty()) out.duds = Value(modes->duds);
  out.fizzles = fails;
  out.event = c.run->event;
  if (!c.run->events.empty()) out.events = c.run->events;
  return out;
}
std::variant<StackInfo, Text> Rules::settleIn(Record frame, const Spell& s, Ctx& c, Skip skip, bool tried) {
  const Frame open(*this, std::move(frame));
  return settle(s, c, skip, tried);
}

// the job that marked materials paid for this very card
Maybe<int> Rules::materialJob(const Ctx& c) const {
  if (!c.job || c.self.isNull()) return {};
  for (const Event& e : st.events())
    if (field(*e, w::as).is(w::material) && same(field(*e, w::job), Value(c.job->id)) && same(field(*e, w::pays), c.self))
      return c.job->id;
  return {};
}

// can the costs that need no answer be paid? Tried and undone, so a cast that cannot be paid is refused before any question
bool Rules::costsPayable(const Spell& s, const Ctx& c) {
  const Silent silent(*this);
  std::vector<const Value*> free;
  for (const Value& t : s.cost)
    if (!reads(t)) free.push_back(&t);
  if (free.empty()) return true;
  Trial trial(st);
  Refuser refuse;
  try {
    for (const Value* t : free) {
      Ctx in = c;
      in.params = std::make_shared<Params>();
      in.dict = live_;
      in.chooser = &refuse;
      if (!truthy(run(*t, std::move(in)))) return false;
    }
  } catch (const Asked&) {
  }
  return true;
}

// ---- the object is on the stack already: settle it, then its events and who has priority
Text Rules::onto(int p, Ref id, const Spell& s, Ctx& c, Text type) {
  c.run->putting = id;
  auto got = settleIn({{w::type, w::putting}, {w::what, id}, {w::kind, type}, {w::player, p}}, s, c, {}, !(type == w::trigger));
  if (const Text* no = std::get_if<Text>(&got)) return *no;
  StackInfo info = std::get<StackInfo>(std::move(got));
  if (type == w::cast)
    info.cast = whole(num(field(**lastMove(id, [](const Record& e) { return wasAt(e, w::to, w::stack); }), w::seq)));
  Object& o = st.editObject(id);
  o.stackInfo = kept(std::move(info));
  if (s.role.n) o.role = s.role;
  const Text role = o.role ? *o.role : Text{};
  log({{w::type, type}, {w::what, id}, {w::player, p}});
  if (type == w::cast) switchControl(p, id, s, c);
  if (role == w::passing) expire(w::passingPut);
  if (role.n) emit({{w::type, w::roleSpell}, {w::player, p}, {w::role, role}, {w::when, w::put}, {w::what, id}});
  check();
  if (!(type == w::trigger) && !c.run->event) added(p);  // a trigger: whoever would get priority keeps it
  return {};
}

// controllerAfterCast: another player may take over a card once it was cast; they choose its modes and targets anew
void Rules::switchControl(int p, Ref id, const Spell& s, Ctx& c) {
  Ctx a = context(p);
  const Value v = ask(a, w::controllerAfterCast, {id, p});
  const int q = playerOf(v.list() ? (v.list()->empty() ? Value() : (*v.list())[0]) : v);
  if (q < 0 || q == p) return;
  Object& o = st.editObject(id);
  o.controller = q;
  std::vector<int> secrets;
  for (const Status& x : o.statuses)
    if (x.map && x.map->name == w::controllerAfterCast && x.secret) secrets.push_back(*x.secret);
  const StackInfo was = *o.stackInfo;
  const Text cardId = *o.cardId;
  const int owner = o.owner;
  openSecrets(secrets);
  log({{w::type, w::controllerAfterCast}, {w::what, id}, {w::player, q}});
  Ctx in = context(q);
  in.self = id;
  in.chooser = c.chooser;
  in.run->putting = id;
  in.run->cardId = cardId;
  in.run->cardOwner = owner;
  in.run->event = c.run->event;
  in.run->events = c.run->events;
  auto got = settleIn({{w::type, w::putting}, {w::what, id}, {w::kind, w::cast}, {w::player, q}, {w::free, 1}}, s, in,
                      {true, true}, false);
  StackInfo next = was;
  if (const auto* info = std::get_if<StackInfo>(&got)) {
    next = *info;
    next.cast = was.cast;
    if (was.matJob) next.matJob = was.matJob;
    next.fizzles |= was.fizzles;
  } else {
    next.fizzles = true;  // no legal target: it stays on the stack and does nothing
  }
  st.editObject(id).stackInfo = kept(std::move(next));
}

// ---- cast and activate
Text Rules::cast(int p, const Record& cmd, Chooser* ch) {
  const Object* o = st.find(field(cmd, w::card).asRef());
  const Card* card = isCard(o) ? cardOf(*o) : nullptr;
  const Spell* s = card ? card->defaultSpell.get() : nullptr;
  const Text at = o ? where(o->place) : Text{};
  if (!s || !at.n || at == w::board || at == w::support || !castableFrom(*s, at) || o->owner != p) return w::card;
  if (!s->when.isNull()) return w::trigger;  // cast only by its event
  if (const Text no = timing(p, *s); no.n) return no;
  const Ref id = o->id;
  if (!mayCast(p, id)) return w::forbidden;
  Ctx c = context(p);
  c.self = id;
  c.chooser = ch;
  c.run->cardId = card->id;
  c.run->cardOwner = st.object(id).owner;
  if (!move(c, id, w::stack, w::rule, {{w::as, w::cast}}) || st.object(id).place.at != At::stack) return w::card;
  return onto(p, id, *s, c, w::cast);
}

Text Rules::activate(int p, const Record& cmd, Chooser* ch) {
  const Value thing = field(cmd, w::obj);
  if (thing.is(w::player)) return activatePlayer(p, cmd, ch);
  const Object* src = st.find(thing.asRef());
  if (!isSummon(src) && !isCard(src)) return w::ability;
  const Ref id = src->id;
  const auto& all = spellsOf(id, SpellKind::activate);
  const int i = whole(num(field(cmd, w::i)));
  if (i < 0 || i >= std::ssize(all)) return w::ability;
  const Spell& s = *all[static_cast<std::size_t>(i)].spell;
  if (!usable(id)) return w::ability;
  const Text at = where(src->place), home = isSummon(src) ? w::board : w::hand;
  if (!at.n || !(s.in.empty() ? at == home : s.worksIn(at))) return w::place;
  if (controllerOf(id) != p) return w::control;
  if (const Text no = timing(p, s); no.n) return no;
  if (s.oncePerTurn && usedThisTurn(id, s.ref)) return w::once;
  Ctx rule = context(p);
  if (!truthy(ask(rule, w::canActivate, {id}))) return w::ability;
  Ctx c = context(p);
  c.self = id;
  c.chooser = ch;
  if (const Object& o = st.object(id); isCard(&o)) {
    c.run->cardId = *o.cardId;
    c.run->cardOwner = o.owner;
  }
  Ctx plain = context(p);
  return onto(p, addAbility(plain, id, i, p, Type::ability, s.ref, {}), s, c, w::activate);
}
// a player's own spells: the Combat and Passing spells of its avatar, and whatever something grants it
Text Rules::activatePlayer(int p, const Record& cmd, Chooser* ch) {
  const auto& all = spellsOf(Ref::player(p), SpellKind::activate);
  const int i = whole(num(field(cmd, w::i)));
  if (i < 0 || i >= std::ssize(all)) return w::ability;
  const Spell& s = *all[static_cast<std::size_t>(i)].spell;
  Ctx rule = context(p);
  if (!truthy(ask(rule, w::canActivate, {p}))) return w::ability;
  if (const Text no = timing(p, s); no.n) return no;
  if ((s.oncePerTurn || s.role == w::combat || s.role == w::value) && usedThisTurn(Ref::player(p), s.ref)) return w::once;
  Ctx plain = context(p), c = context(p);
  c.self = p;
  c.chooser = ch;
  return onto(p, addAbility(plain, Ref::player(p), i, p, Type::ability, s.ref, {}), s, c, w::activate);
}

// ---- spells put on the stack by a spell
// each card is cast by its owner (or by "by") from where it is, conditions and costs left out as "ignore" says. It is settled
// before it moves: a card that cannot be cast stays where it was
int Rules::castFree(Ctx& c, const List& cards, const Value& ignore, int by) {
  const Skip skip{ignore.is(w::cond) || ignore.is(w::both), ignore.is(w::cost) || ignore.is(w::both)};
  int k = 0;
  for (const Value& x : touch(c, cards)) {
    const Object* o = objectOf(c, x);
    const Card* card = isCard(o) ? cardOf(*o) : nullptr;
    if (!card || !card->defaultSpell || o->place.at == At::stack || o->place.at == At::none) continue;
    const Ref id = o->id;
    const int p = by < 0 ? o->owner : by;
    if (!mayCast(p, id)) {
      log({{w::type, w::castRefused}, {w::what, x}, {w::player, p}});
      continue;
    }
    Ctx in = context(p);
    in.self = id;
    in.chooser = c.chooser;
    in.run->putting = id;
    in.run->cardId = card->id;
    in.run->cardOwner = st.object(id).owner;
    auto got = settleIn({{w::type, w::putting}, {w::what, id}, {w::kind, w::cast}, {w::player, p}, {w::free, 1}},
                        *card->defaultSpell, in, skip, false);
    if (std::holds_alternative<Text>(got)) continue;
    Record as{{w::as, w::cast}};
    if (c.job) as.emplace_back(w::job, c.job->id);
    if (skip.cost) as.emplace_back(w::noCost, 1);
    if (!move(in, id, w::stack, w::effect, std::move(as)) || st.object(id).place.at != At::stack) continue;
    StackInfo info = std::get<StackInfo>(std::move(got));
    info.cast = whole(num(field(**lastMove(id, [](const Record& e) { return wasAt(e, w::to, w::stack); }), w::seq)));
    st.editObject(id).stackInfo = kept(std::move(info));
    log({{w::type, w::cast}, {w::what, id}, {w::player, p}, {w::free, true}});
    switchControl(p, id, *card->defaultSpell, in);
    k = 1;
  }
  return k;
}

// a copy of the spell each card was cast with: nothing paid, no condition, its own modes and targets. It is a spell but no card
int Rules::copySpell(Ctx& c, const List& cards) {
  const int p = c.controller;
  int k = 0;
  for (const Value& x : touch(c, cards)) {
    const Object* o = objectOf(c, x);
    const Card* card = isCard(o) && o->place.at == At::stack ? cardOf(*o) : nullptr;
    if (!card || !card->defaultSpell || p < 0) continue;
    Ctx plain = context(p);
    const Ref id = addAbility(plain, *x.ref(), -1, p, Type::ability, card->defaultSpell->ref, w::copy);
    st.editObject(id).copy = card->id;
    Ctx in = context(p);
    in.self = id;
    in.chooser = c.chooser;
    in.run->putting = id;
    in.run->cardId = card->id;
    in.run->cardOwner = p;
    auto got = settleIn({{w::type, w::putting}, {w::what, id}, {w::kind, w::copy}, {w::player, p}, {w::free, 1}},
                        *card->defaultSpell, in, {true, true}, false);
    if (std::holds_alternative<Text>(got)) {
      vanish(plain, id);
      continue;
    }
    st.editObject(id).stackInfo = kept(std::get<StackInfo>(std::move(got)));
    log({{w::type, w::copy}, {w::what, id}, {w::card, x}, {w::player, p}});
    k = 1;
  }
  return k;
}

// a player's Combat or Passing spell for free: no cost, no timing, once per turn passed over
int Rules::activateRole(Ctx& c, const List& players, const Value& role) {
  int k = 0;
  for (const Value& x : players) {
    const int p = playerOf(x);
    if (p < 0) continue;
    const auto& all = spellsOf(Ref::player(p), SpellKind::activate);
    const auto it = std::find_if(all.begin(), all.end(), [&](const SpellNow& s) { return role.is(s.spell->role); });
    if (it == all.end() || !it->spell->role.n) continue;
    const Spell& s = *it->spell;
    const int i = static_cast<int>(it - all.begin());
    Ctx plain = context(p), in = context(p);
    const Ref id = addAbility(plain, Ref::player(p), i, p, Type::ability, s.ref, {});
    in.self = p;
    in.chooser = c.chooser;
    in.run->putting = id;
    auto got = settleIn({{w::type, w::putting}, {w::what, id}, {w::kind, w::activate}, {w::player, p}, {w::free, 1}}, s, in,
                        {false, true}, false);
    if (std::holds_alternative<Text>(got)) {
      vanish(plain, id);
      continue;
    }
    Object& o = st.editObject(id);
    o.stackInfo = kept(std::get<StackInfo>(std::move(got)));
    o.role = s.role;
    log({{w::type, w::activate}, {w::what, id}, {w::player, p}, {w::free, true}});
    if (s.role == w::passing) expire(w::passingPut);
    emit({{w::type, w::roleSpell}, {w::player, p}, {w::role, s.role}, {w::when, w::put}, {w::what, id}});
    k = 1;
  }
  return k;
}

// the thing loses the granted spell that runs: the map that gave it (the one that set this trigger off, when there are several)
int Rules::loseThisSpell(Ctx& c) {
  const Object* runs = st.find(c.run->putting ? c.run->putting : c.run->resolving);
  const Ref h = c.self.asRef();
  if (!runs || !runs->spell || !h) return 0;
  const std::vector<Status> list = grantedBy(h, *pool.spell(*runs->spell));
  const Status* s = nullptr;
  for (const Status& x : list)
    if (!c.run->grant || x.seq == *c.run->grant) s = &x;
  if (!s) return 0;
  if (s->secret) openSecrets({*s->secret});
  std::erase_if(editStatuses(h), [&](const Status& x) { return x.kind == StatusKind::map && x.seq == s->seq; });
  note({{w::type, w::mapEnded},
        {w::on, c.self},
        {w::map, s->map->name},
        {w::source, s->source ? Value::of(*s->source) : Value()},
        {w::why, w::used}});
  return 1;
}

// ---- triggers going on the stack
// what set a trigger off: its event's object, and where it went
Value Rules::setOffBy(const Event& e) const {
  const Value what = field(*e, w::what);
  if (!what.ref() || !st.find(*what.ref())) return {};
  return Record{
      {w::ids, List{what}},
      {w::ev, Record{{w::type, field(*e, w::type)}, {w::what, what}, {w::from, field(*e, w::from)}, {w::to, field(*e, w::to)}}}};
}

namespace {
Record triggerRecord(const Pending& t) { return {{w::self_, Value::of(t.self)}, {w::index, t.index}, {w::spell, t.spell}}; }
Record failed(const Pending& t, Text why) {
  Record e{{w::type, w::triggerFailed}, {w::why, why}};
  for (auto& x : triggerRecord(t)) e.push_back(std::move(x));
  return e;
}
}  // namespace

// null, or why it could not; then everything is as before
Text Rules::placeTrigger(const Pending& t, Chooser* ch) {
  Trial trial(st);
  const Spell& s = *spellOf(t);
  Ctx c = context(t.controller);
  c.self = Value::of(t.self);
  c.chooser = ch;
  c.run->event = t.event;
  if (t.events) c.run->events = *t.events;
  c.run->grant = t.grant;
  const Object* src = st.find(t.self);
  if (isCard(src)) {
    c.run->cardId = *src->cardId;
    c.run->cardOwner = src->owner;
  }
  Text no;
  if (t.cast) {  // the card itself goes on the stack from where it is
    const Text at = where(src->place);
    if (!at.n || !castableFrom(s, at))
      no = w::place;
    else if (!mayCast(t.controller, t.self))
      no = w::forbidden;
    else if (!move(c, t.self, w::stack, w::rule, {{w::as, w::cast}, {w::trigger, 1}}) || st.object(t.self).place.at != At::stack)
      no = w::card;
    else
      no = onto(t.controller, t.self, s, c, w::cast);
  } else {
    Ctx plain = context(t.controller);
    no = onto(t.controller, addAbility(plain, t.self, t.index, t.controller, Type::trigger, t.spell, {}), s, c, w::trigger);
  }
  if (!no.n) trial.keep();
  return no;
}
// could it go on the stack now? Tried with the first options as answers, and undone
Text Rules::canPlace(const Pending& t) {
  const Silent silent(*this);
  Trial trial(st);
  FirstOptions first;
  return placeTrigger(t, &first);
}

// said: it was picked in the order question, so its "may" is answered
void Rules::putTrigger(const Pending& t, Chooser* ch, bool said) {
  const Spell& s = *spellOf(t);
  Record trigger = triggerRecord(t);
  if (Value by = setOffBy(t.event); !by.isNull()) trigger.emplace_back(w::by, std::move(by));
  ForTrigger from(*ch, std::move(trigger));
  if (s.oncePerTurn && usedThisTurn(t.self, t.spell)) {
    log(failed(t, w::once));
    return;
  }
  if (optional(t, s) && !said) {
    Question q;
    q.player = t.controller;
    q.options = {w::yes, w::no};
    q.n = q.min = 1;
    q.about = {{w::kind, w::may}};
    const List a = from.ask(q);
    if (a.empty() || !a[0].is(w::yes)) {
      log(failed(t, w::may));
      return;
    }
  }
  if (const Text no = placeTrigger(t, &from); no.n) log(failed(t, no));
}

// the turn player's go on first, so the other player's resolve first; a player with two or more orders them
void Rules::putTriggers(Chooser* ch) {
  if (over()) return;  // they go on if the game goes on
  std::vector<Pending> list = st.pending();
  st.editPending().clear();
  const int tp = *st.turn()->player;
  // the Value spell is always the first spell of the turn, outside the order question
  std::vector<Pending> values;
  for (const Pending& t : list)
    if (spellOf(t)->role == w::value) values.push_back(t);
  std::erase_if(list, [&](const Pending& t) { return spellOf(t)->role == w::value; });
  for (const Pending& t : values) putTrigger(t, ch, false);
  for (const int p : {tp, 1 - tp}) {
    std::vector<Pending> g;
    for (const Pending& t : list) {
      if (t.controller != p) continue;
      const Spell& s = *spellOf(t);
      // past its once per turn, or optional and it could not go on: dropped before any question
      Text no = s.oncePerTurn && usedThisTurn(t.self, t.spell) ? w::once : Text{};
      if (!no.n && optional(t, s)) no = canPlace(t);
      if (no.n)
        log(failed(t, no));
      else
        g.push_back(t);
    }
    std::vector<std::size_t> order;
    for (std::size_t i = 0; i < g.size(); ++i) order.push_back(i);
    const bool asked = g.size() > 1;
    if (asked) {
      // the answer: which go on, the first resolves first. An optional one left out = no; a mandatory one left out goes last
      const auto sibling =
          [&](std::size_t i) {  // once per turn siblings (only one of them can go on) share the number of the first
            const auto twin = [&](const Pending& x) { return x.self == g[i].self && x.spell == g[i].spell; };
            if (!spellOf(g[i])->oncePerTurn || std::count_if(g.begin(), g.end(), twin) < 2) return -1;
            return static_cast<int>(std::find_if(g.begin(), g.end(), twin) - g.begin());
          };
      Question q;
      q.player = p;
      q.n = static_cast<int>(g.size());
      List triggers;
      std::set<int> must;
      for (std::size_t i = 0; i < g.size(); ++i) {
        const bool may = optional(g[i], *spellOf(g[i]));
        const int twin = sibling(i);
        q.options.push_back(texts.of("t" + std::to_string(i)));
        Record r = triggerRecord(g[i]);
        r.emplace_back(w::may, may);
        if (twin >= 0) r.emplace_back(w::once, twin);
        if (Value by = setOffBy(g[i].event); !by.isNull()) r.emplace_back(w::by, std::move(by));
        triggers.push_back(std::move(r));
        if (!may) must.insert(twin >= 0 ? twin : 1000 + static_cast<int>(i));
      }
      q.min = static_cast<int>(must.size());
      q.about = {{w::kind, w::order}, {w::triggers, std::move(triggers)}};
      order.clear();
      const auto has = [&](std::size_t i) { return std::find(order.begin(), order.end(), i) != order.end(); };
      for (const Value& x : ch->ask(q))
        for (std::size_t i = 0; i < q.options.size(); ++i)
          if (same(x, q.options[i]) && !has(i)) order.push_back(i);
      for (std::size_t i = 0; i < g.size(); ++i)
        if (!has(i) && optional(g[i], *spellOf(g[i]))) log(failed(g[i], w::may));
      std::vector<std::size_t> late;
      for (std::size_t i = 0; i < g.size(); ++i)
        if (!has(i) && !optional(g[i], *spellOf(g[i]))) late.push_back(i);
      order.insert(order.end(), late.begin(), late.end());
    }
    // of once per turn siblings only the first goes on
    std::vector<std::size_t> goes;
    for (const std::size_t i : order) {
      const Pending& t = g[i];
      if (spellOf(t)->oncePerTurn &&
          std::any_of(goes.begin(), goes.end(), [&](std::size_t j) { return g[j].self == t.self && g[j].spell == t.spell; }))
        log(failed(t, w::once));
      else
        goes.push_back(i);
    }
    for (auto it = goes.rbegin(); it != goes.rend(); ++it) putTrigger(g[*it], ch, asked);  // the last to resolve goes on first
  }
  st.editTurn().value.passes = 0;
}

// before a player gets priority. Putting triggers on the stack can set off more. True when it waits for an answer
bool Rules::triggers() {
  for (int i = 0; i < 100 && !st.pending().empty() && !st.choice(); ++i)
    step(Record{{w::kind, w::triggers}, {w::p, *st.turn()->player}}, {}, false);
  return static_cast<bool>(st.choice());
}

// ---- resolving
void Rules::leaveStack(Ref id, Text as) {
  Object& o = st.editObject(id);
  o.stackInfo = nullptr;
  Ctx c = context(o.controller);
  if (isCard(&o))
    move(c, id, w::gy, w::rule, {{w::as, as}});
  else
    vanish(c, id);
}

void Rules::resolveTop(Chooser* ch) {
  const Ref id = st.stack().front();
  // countered when it would resolve: by its HP on the stack, or by the rule canResolve (asked about it, then about who controls
  // it)
  if (!noStackHp(st.object(id))) {
    Ctx c = context();
    if (const Value hp = c.call(w::stackHp, {id}); num(hp) <= -1) {
      leaveStack(id, w::counter);
      log({{w::type, w::countered}, {w::what, id}, {w::hp, hp}});
      check();
      return;
    }
  }
  {
    const int p = st.object(id).controller;
    Ctx c = context(p);
    if (!truthy(ask(c, w::canResolve, {id, id})) || !truthy(ask(c, w::canResolve, {p, id}))) {
      leaveStack(id, w::counter);
      log({{w::type, w::countered}, {w::what, id}, {w::why, w::rule}});
      check();
      return;
    }
  }
  const Object now = st.object(id);  // as it was when it began to resolve
  const std::shared_ptr<const StackInfo> info = now.stackInfo;
  const bool fizzles = info && info->fizzles;
  {
    const Frame open(*this, {{w::type, w::resolving}, {w::what, id}});
    if (now.type == Type::attack) {
      resolveAttack(now);
    } else if (!fizzles) {
      Ctx c = context(now.controller);
      const Object* self = isCard(&now) ? &now : st.find(*now.source);
      c.self = self ? Value(self->id) : Value::of(*now.source);  // no object: a player's or a zone's spell
      c.chooser = ch;
      Run& run = *c.run;
      run.resolving = id;
      run.hasNothing = true;
      if (isCard(self)) {
        run.cardId = *self->cardId;
        run.cardOwner = self->owner;
      }
      if (now.copy) {  // a copy is not the card it copies
        c.self = id;
        run.cardId = *now.copy;
        run.cardOwner = now.owner;
      }
      if (info) {
        run.cast = info->cast;
        run.castJob = info->matJob;
        run.event = info->event;
        if (info->events) run.events = *info->events;
      }
      Spell s = *spellOf(now);
      if (s.name.n && !isCard(&now) && mapped(live_, w::spellEffect)) {  // replaceSpell: other statements, the same parameters
        Ctx r = context();
        const Value with = r.call(w::spellEffect, {List{Value::of(*now.source)}, s.name});
        if (const auto* x = dynamic_cast<const Replacement*>(with.boxed())) s.effect = x->effect;
      }
      static const Value none = List{};
      Ctx bare = c;
      const auto modes =
          pickModes(s, bare, info && info->modes ? &*info->modes : &none, info && info->duds ? &*info->duds : &none);
      if (modes) {
        run.modes = modes->modes;
        run.duds = modes->dudNodes;
      }
      const auto nth = [](const Maybe<Value>* l, std::size_t i) {
        const List* x = l && *l ? (*l)->list() : nullptr;
        return x && i < x->size() ? (*x)[i] : Value();
      };
      const auto targets = targetNodes(s, &run.modes);
      for (std::size_t i = 0; i < targets.size(); ++i)
        run.targets[targets[i].list()] = asSet(nth(info ? &info->decl : nullptr, i));
      const auto fixed = fixedNodes(s);
      for (std::size_t i = 0; i < fixed.size(); ++i) run.fixed[fixed[i].list()] = num(nth(info ? &info->fixed : nullptr, i));
      runSpell(s, c);
    }
  }
  if (st.object(id).place.at == At::stack)
    leaveStack(id, w::resolve);
  else
    st.editObject(id).stackInfo = nullptr;
  Record e{{w::type, w::resolve}, {w::what, id}};
  if (fizzles) e.emplace_back(w::fizzled, true);
  log(std::move(e));
  if (now.role && now.role->n)
    emit({{w::type, w::roleSpell},
          {w::player, st.object(id).controller},
          {w::role, *now.role},
          {w::when, w::resolved},
          {w::what, id}});
  check();
}
void Rules::resolveStack() { step(Record{{w::kind, w::resolve}, {w::p, st.object(st.stack().front()).controller}}, {}, false); }

// ---- steps
Text Rules::perform(const Record& s, Asker& asker) {
  const Value kind = field(s, w::kind), command = field(s, w::cmd);
  const int p = playerOf(field(s, w::p));
  static const Record none;
  const Record& cmd = command.record() ? *command.record() : none;
  if (kind.is(w::cast)) return cast(p, cmd, &asker);
  if (kind.is(w::activate)) return activate(p, cmd, &asker);
  if (kind.is(w::resolve))
    resolveTop(&asker);
  else
    putTriggers(&asker);
  return {};
}

// the step runs once more up to the question, as it did the first time: the note of the question itself came after it
bool Rules::atQuestion(bool mid, const std::function<void()>& fn) {
  if (!st.choice()) return false;
  const Choice c = *st.choice();
  const Record& s = *c.step.record();
  if (mid && !field(s, w::kind).is(w::resolve)) return false;
  const Silent silent(*this);
  Trial trial(st);
  st.editChoice() = Maybe<Choice>::null();
  --st.editGame().seq;
  Asker asker(*this, *c.answers.list(), playerOf(field(s, w::p)));
  bool there = false;
  asker.look = [&] {
    st.editChoice() = c;
    there = true;
    fn();
  };
  try {
    perform(s, asker);
  } catch (const Asker::Stop&) {
  }
  return there;
}

// runs a step with these answers. Why it cannot (nothing changed), or nothing: done, or a question waits
// fixed: an earlier question of the step told its chooser something, or was the other player's, so it cannot be cancelled any
// more
Text Rules::step(const Value& what, const List& answers, bool fixed) {
  const Record& s = *what.record();
  const Value kind = field(s, w::kind), command = field(s, w::cmd);
  const int p = playerOf(field(s, w::p));
  static const Record none;
  const Record& cmd = command.record() ? *command.record() : none;
  Asker asker(*this, answers, p);
  {
    Trial trial(st);
    try {
      const Text no = perform(s, asker);
      if (!no.n) trial.keep();
      return no;
    } catch (const Asker::Stop&) {
    }
  }
  // everything is as before the step. What the question tells its chooser: cards shown to them, a random result, a drawn card
  const Question& q = asker.question;
  Choice c;
  c.player = q.player;
  c.n = q.n;
  c.min = q.min;
  c.options = q.options;
  if (!q.about.empty()) c.about = Value(q.about);
  const auto before = asker.known();
  List shown;
  for (const Ref id : asker.seen)
    if (std::find(before.begin(), before.end(), id) == before.end()) shown.push_back(id);
  const auto news = [&](const Value& x) {
    const Object* o = x.ref() ? st.find(*x.ref()) : nullptr;
    return isCard(o) && !visible(*o, q.player);
  };
  c.told = asker.rng != st.game().rng || asker.drew || std::any_of(shown.begin(), shown.end(), news) ||
           std::any_of(q.options.begin(), q.options.end(), news);
  if (!shown.empty()) c.shown = Value(shown);
  c.step = what;
  c.answers = answers;
  c.fixed = fixed || c.told || q.player != p;
  st.editChoice() = c;
  Record e{{w::type, w::choice}, {w::player, q.player}, {w::n, q.n}};
  if (const Value k = field(q.about, w::kind); truthy(k)) e.emplace_back(w::kind, k);
  const Value trigger = field(q.about, w::trigger);
  const Value about = trigger.record()      ? field(*trigger.record(), w::self_)
                      : kind.is(w::resolve) ? Value(st.stack().front())
                                            : commandThing(cmd);
  if (truthy(about)) e.emplace_back(w::about, about);
  if (const Value prompt = field(q.about, w::prompt); truthy(prompt)) e.emplace_back(w::prompt, prompt);
  log(std::move(e));
  return {};
}

// would a cast or an activation work? When it asks something, each single pick is tried: with none that works it is refused now,
// not after the answer. Not looked into (= fine): the other player's questions, ones that tell something, several picks at once
// done: when nothing is asked it stays done, and this is set
Text Rules::tryStep(const Value& what, bool* done) {
  const Silent silent(*this);
  const int p = playerOf(field(*what.record(), w::p));
  int left = 24;
  const std::function<Text(const List&)> look = [&](const List& answers) -> Text {
    Choice q;
    {
      Trial trial(st);
      if (const Text no = step(what, answers, false); no.n || !st.choice()) {
        if (!no.n && done && answers.empty()) {
          trial.keep();
          *done = true;
        }
        return no;
      }
      q = *st.choice();
    }
    const List& options = *q.options.list();
    if (q.fixed || q.n != 1 ||
        std::any_of(options.begin(), options.end(), [&](const Value& x) { return x.asRef() && !sees(p, x.asRef()); }))
      return {};
    std::vector<List> picks;
    for (const Value& x : options) picks.push_back({x});
    if (q.min == 0) picks.emplace_back();
    Text bad;
    for (const List& ids : picks) {
      if (--left < 0) return {};
      List next = answers;
      next.push_back(ids);
      const Text no = look(next);
      if (!no.n) return {};
      if (!bad.n) bad = no;
    }
    return bad;
  };
  return look({});
}

// ---- answer, back, cancel
namespace {
Record stepRecord(int p, Text t, const Record& cmd) { return {{w::kind, t}, {w::p, p}, {w::cmd, commandRecord(cmd)}}; }
List withAnswer(const Choice& c, const Record& cmd) {
  List l = *c.answers.list();
  l.push_back(field(cmd, w::ids));
  return l;
}
List withoutLast(const Choice& c) {
  List l = *c.answers.list();
  l.pop_back();
  return l;
}
}  // namespace

// tried: run it too, so that an error in it shows. A command is only looked at: it runs right after (act)
Text Rules::whyAnswer(int p, const Record& cmd, bool tried) {
  if (!st.choice() || st.choice()->player != p) return w::choice;
  const Choice c = *st.choice();
  const List ids = *field(cmd, w::ids).list();
  for (const Value& x : ids)
    if (!includes(*c.options.list(), x)) return w::answerOption;
  if (unique(ids).size() < ids.size()) return w::answerTwice;
  if (static_cast<double>(ids.size()) < c.min || static_cast<double>(ids.size()) > c.n) return w::answerCount;
  if (!tried) return {};
  const Silent silent(*this);
  Trial trial(st);
  st.editChoice() = Maybe<Choice>::null();
  const Text no = step(c.step, withAnswer(c, cmd), false);
  return undoable(*c.step.record()) ? Text{} : no;  // a cast it makes fail is taken back
}
void Rules::answer(int p, const Record& cmd) {
  const Choice c = *st.choice();
  const Record& s = *c.step.record();
  Record e{{w::type, w::answer}, {w::player, p}, {w::ids, field(cmd, w::ids)}};
  if (wording) e.emplace_back(w::say, wording->said(c, *field(cmd, w::ids).list(), p));  // now: the picks may move or hide with it
  st.editChoice() = Maybe<Choice>::null();
  if (c.about && truthy(field(*c.about->record(), w::secret))) e.emplace_back(w::secret, p);
  log(std::move(e));
  if (const Text no = step(c.step, withAnswer(c, cmd), c.fixed); no.n) {
    const Value command = field(s, w::cmd);
    log({{w::type, w::castFailed},
         {w::player, field(s, w::p)},
         {w::kind, field(s, w::kind)},
         {w::card, command.record() ? commandThing(*command.record()) : Value()},
         {w::why, no}});
  }
  if (field(s, w::kind).is(w::resolve) && !st.choice()) afterResolve();
}

// the last answer is taken back: while this question shows its chooser nothing new, and the one before was theirs too
Text Rules::whyBack(int p) {
  if (!st.choice() || st.choice()->player != p) return w::choice;
  const Choice c = *st.choice();
  if (c.answers.list()->empty() || c.told) return w::back;
  const Silent silent(*this);
  Trial trial(st);
  st.editChoice() = Maybe<Choice>::null();
  const Text no = step(c.step, withoutLast(c), c.fixed);
  if (no.n) return no;
  return st.choice() && st.choice()->player == p ? Text{} : w::back;
}
void Rules::back(int p) {
  const Choice c = *st.choice();
  st.editChoice() = Maybe<Choice>::null();
  log({{w::type, w::back}, {w::player, p}});
  step(c.step, withoutLast(c), c.fixed);
}

bool Rules::canCancel() const { return st.choice() && undoable(*st.choice()->step.record()) && !st.choice()->fixed; }
// what a cancel takes back: the name of the card, or of the player's spell
Value Rules::cancelName() {
  const Value command = field(*st.choice()->step.record(), w::cmd);
  const Record& cmd = *command.record();
  if (field(cmd, w::obj).is(w::player)) {
    const auto& all = spellsOf(Ref::player(st.choice()->player), SpellKind::activate);
    const auto i = static_cast<std::size_t>(num(field(cmd, w::i)));
    return i < all.size() && all[i].spell->name.n ? all[i].spell->name : w::spell;
  }
  const Text name = label(commandThing(cmd).asRef());
  return name.n ? Value(name) : Value();
}
void Rules::cancel(int p) {
  const Choice c = *st.choice();
  const Value command = field(*c.step.record(), w::cmd), name = cancelName();
  const Record& cmd = *command.record();
  st.editChoice() = Maybe<Choice>::null();
  const auto& stack = st.stack();
  log({{w::type, w::cancel},
       {w::player, p},
       {w::kind, field(*c.step.record(), w::kind)},
       {w::card, field(cmd, w::obj).is(w::player) ? Value(p) : commandThing(cmd)},
       {w::name, name},
       {w::stack, List(stack.begin(), stack.end())}});
}

// ---- the commands of this file
Text Rules::whyCommand(int p, Text t, const Record& cmd, bool* done) {
  if (t == w::cast || t == w::activate) return tryStep(stepRecord(p, t, cmd), wording ? nullptr : done);  // tried without words
  if (t == w::answer) return whyAnswer(p, cmd, !done);
  if (t == w::back) return whyBack(p);
  if (t == w::cancel) return !st.choice() || st.choice()->player != p ? w::choice : canCancel() ? Text{} : w::cancel;
  if (t == w::attack) return whyAttack(p, cmd);
  return {};
}
void Rules::run(int p, Text t, const Record& cmd) {
  if (t == w::cast || t == w::activate)
    step(stepRecord(p, t, cmd), {}, false);
  else if (t == w::answer)
    answer(p, cmd);
  else if (t == w::back)
    back(p);
  else if (t == w::cancel)
    cancel(p);
  else
    attack(p, field(cmd, w::obj).asRef());
}

void stackNodes(const Adder& add) {
  add("castCards", [](Ctx& c, const Args& a) {
    const Value ignore = c.arg(a, 1);
    return Value(c.rules->castFree(c, c.set(a, 0), ignore, -1));
  });
  add("castCardsAs", [](Ctx& c, const Args& a) {
    const List ps = c.set(a, 0);
    const int p = ps.empty() ? -1 : playerOf(ps[0]);
    if (p < 0) return Value(0);
    const Value ignore = c.arg(a, 2);
    return Value(c.rules->castFree(c, c.set(a, 1), ignore, p));
  });
  add("copySpell", [](Ctx& c, const Args& a) { return Value(c.rules->copySpell(c, c.set(a, 0))); });
  add("activateRole", [](Ctx& c, const Args& a) {
    const Value role = c.arg(a, 1);
    return Value(c.rules->activateRole(c, c.set(a, 0), role));
  });
  add("speedOf", [](Ctx& c, const Args& a) {
    const Value v = c.arg(a, 0);
    const auto* s = dynamic_cast<const SpellBox*>(v.boxed());
    return Value(s && s->spell->speed.n ? s->spell->speed : w::Slow);
  });
  // ends the turn once it is resolved: only the Passing spell of the player whose turn it is
  add("endTurn", [](Ctx& c, const Args& a) {
    const Value v = c.arg(a, 0);
    const int p = playerOf(v.list() ? (v.list()->empty() ? Value() : (*v.list())[0]) : v);
    const Object* o = c.st().find(c.run->resolving);
    const auto& t = c.st().turn();
    if (!t || !o || !o->role || !(*o->role == w::passing) || o->controller != p || !t->player || *t->player != p) return Value(0);
    c.st().editTurn().value.endNow = true;
    return Value(1);
  });
  // extra attacks: no counter spent
  add("attack", [](Ctx& c, const Args& a) {
    List ids;
    for (const Value& x : c.set(a, 0))
      if (Rules::isMain(objectOf(c, x)) && c.rules->canAttack(*x.ref())) ids.push_back(x);
    for (const Value& x : ids) c.rules->declareAttack(*x.ref());
    return Value(ids.empty() ? 0 : 1);
  });
  add("cancelAttack", [](Ctx& c, const Args& a) {
    int k = 0;
    for (const Value& x : c.set(a, 0)) {
      const Object* o = objectOf(c, x);
      if (!o || o->type != Type::attack || o->place.at != At::stack) continue;
      Ctx in = c.rules->context(o->controller);
      c.st().editObject(o->id).stackInfo = nullptr;
      c.rules->vanish(in, *x.ref());
      c.rules->log({{w::type, w::attackCancelled}, {w::what, x}});
      k = 1;
    }
    return Value(k);
  });
}

}  // namespace tpw
