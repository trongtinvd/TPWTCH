// moves.cpp - everything that changes a place (js/engine/board.js). Every change goes through moveTo and makes one move event;
// triggers look at the game just before it and just after it.
#include "core/random.hpp"
#include "rules/common.hpp"

namespace tpw {

// a place as events write it. end: which end of the deck it goes to
Record placeRecord(const Place& p, Text end) {
  constexpr Text words[] = {w::none, w::board, w::stack, w::hand, w::deck, w::extra, w::gy, w::exile};
  Record r{{w::at, words[static_cast<int>(p.at)]}};
  if (p.zone) r.emplace_back(w::zone, p.zone);
  if (p.role != Role::none) r.emplace_back(w::role, p.role == Role::main ? w::main : w::support);
  if (p.down) r.emplace_back(w::down, true);
  if (end.n) r.emplace_back(w::end, end);
  return r;
}

namespace {
Dest boardAt(int zone, Role role) { return {{At::board, role, Ref::zone(zone), false}, {}}; }
Dest nowhere() { return {}; }
// a destination by its word; nothing for a word that is none
std::optional<Dest> destOf(Text to) {
  const auto pile = [](At at, Text end = {}, bool down = false) { return Dest{{at, Role::none, {}, down}, end}; };
  switch (to.n) {
    case w::n_hand:
      return pile(At::hand);
    case w::n_deck:
      return pile(At::deck);
    case w::n_extra:
      return pile(At::extra);
    case w::n_gy:
      return pile(At::gy);
    case w::n_exile:
      return pile(At::exile);
    case w::n_deckTop:
      return pile(At::deck, w::top);
    case w::n_deckBottom:
      return pile(At::deck, w::bottom);
    case w::n_exileFaceDown:
      return pile(At::exile, {}, true);
    case w::n_stack:
      return pile(At::stack);
    default:
      return {};
  }
}
bool samePlace(const Place& a, const Place& b) {
  return a.at == b.at && a.role == b.role && a.zone == b.zone && a.down == b.down;
}
Text kindOf(const Card& c) { return c.frame == w::summonEnchantment ? w::enchantment : w::unit; }
std::shared_ptr<const Printed> asCard(const Card& c) {
  Printed p;
  p.name = c.name;
  p.art = c.art;
  p.types = c.types;
  p.frame = c.frame;
  return std::make_shared<const Printed>(std::move(p));
}
void asSummon(Printed& p, const Card& c) {
  p.kind = kindOf(c);
  p.power = *p.kind == w::unit ? Maybe<double>(c.summonPower) : Maybe<double>::null();
  p.hp = c.summonHp;
}
bool fresh(const Object& o) { return o.place.at == At::stack || o.place.at == At::none; }  // comes from no pile and no zone
Value orNothing(const Value& v) { return v.isNull() ? Value(List{}) : v; }

}  // namespace

bool Rules::summonable(const Object& o) const {
  const Card* c = o.type == Type::card ? cardOf(o) : nullptr;
  return c && !c->token && (c->frame == w::summonUnit || c->frame == w::summonEnchantment || c->frame == w::extraDeckUnit);
}

double Rules::random() { return tpw::random(st.editGame().rng); }

// ---- one move
Move Rules::prepare(const Object& o, Dest to, Text by, Record as) {
  if (o.lesser && *o.lesser && to.place.at != At::board) to = nowhere();  // a Lesser Summon only exists on the board
  Move m;
  m.what = o.id;
  m.to = to;
  if (const Value a = field(as, w::as); a.text()) m.as = *a.text();
  const int seq = nextSeq();
  Record e{{w::type, w::move}, {w::what, o.id}, {w::from, placeRecord(o.place)}, {w::to, placeRecord(to.place, to.end)},
           {w::by, by},        {w::seq, seq}};
  for (auto& x : as) e.push_back(std::move(x));
  // what it was when it moved: a summoned card turns back into a card when it leaves the board
  if (isSummon(&o)) {
    e.emplace_back(w::summon, 1);
    e.emplace_back(w::kind, o.printed->kind ? Value(*o.printed->kind) : Value());
  }
  if (to.place.at == At::board && o.place.at != At::board && field(e, w::player).isNull())
    e.emplace_back(w::player, o.controller);
  // a main unit that leaves: its power as it last was
  if (isMain(&o) && o.printed->kind && *o.printed->kind == w::unit && to.place.at != At::board) {
    Ctx c = context();
    e.emplace_back(w::power, c.call(w::power, {o.id}));
  }
  m.event = std::make_shared<Record>(std::move(e));
  return m;
}

int Rules::moveTo(Ctx& c, Ref id, Dest dest, Text by, Record as, Move* prepared) {
  if (by == w::effect && c.paying) by = w::cost;
  {
    // a card that cannot be summoned can only go beneath a main summon, as a plain card
    const Object& o = st.object(id);
    if (dest.place.at == At::board && isCard(&o) && !summonable(o) && !(dest.place.role == Role::support && !fresh(o))) return 0;
  }
  Move own;
  if (!prepared) own = prepare(st.object(id), dest, by, std::move(as));
  Move& m = prepared ? *prepared : own;
  const Place from = st.object(id).place, to = m.to.place;
  // what "the main left" means is looked up while it is still there, so its own passive counts
  DictPtr held;
  Meaning leaves;
  const bool mainLeft =
      from.at == At::board && from.role == Role::main && !(m.as == w::shift) && !(to.at == At::board && to.zone == from.zone);
  if (mainLeft) {
    held = dictionary();
    leaves = lookup(c.dict.get(), w::whenMainLeaves);
  }
  if (!prepared) before(m, nullptr);
  const auto worked = workingPassives(st.object(id));
  std::vector<Status> maps;
  for (const Status& s : st.object(id).statuses)
    if (s.kind == StatusKind::map) maps.push_back(s);

  // out of where it is
  const auto takeOut = [&](std::vector<Ref>& l) { l.erase(std::remove(l.begin(), l.end(), id), l.end()); };
  if (from.at == At::board) {
    Zone& z = st.editZone(from.zone.number());
    if (from.role == Role::main)
      z.main = {};
    else
      takeOut(z.supports);
  } else if (from.at == At::stack) {
    takeOut(st.editStack());
  } else if (from.at != At::none) {
    takeOut(st.editPile(from.at, st.object(id).owner));
  }
  const int seq = whole(num(*get(*m.event, w::seq)));
  Object& o = st.editObject(id);
  // a card enters and leaves the board without its statuses; elsewhere it only keeps those that say so, and none it got on the
  // stack
  if ((from.at == At::board) != (to.at == At::board)) {
    o.statuses.clear();
  } else if (isCard(&o)) {
    const Maybe<int> since = from.at == At::stack ? o.stackSince : Maybe<int>();
    std::erase_if(o.statuses, [&](const Status& s) { return !(s.map && s.map->keep) || (since && s.seq > *since); });
  }
  o.stackSince = to.at == At::stack ? Maybe<int>(seq) : Maybe<int>();
  if (to.at == At::deck && from.at != At::deck) o.deckIn = (o.deckIn ? *o.deckIn : 0) + 1;
  if (isCard(&o) && to.at == At::board && summonable(o)) {
    const Card& card = *cardOf(o);
    Printed p = *o.printed;
    asSummon(p, card);
    o.type = Type::summon;
    o.sourceCard = card.id;
    o.lesser = false;
    o.printed = std::make_shared<const Printed>(std::move(p));
    o.seq = st.game().seq;
  } else if (isSummon(&o) && !*o.lesser && from.at == At::board && to.at != At::board) {
    o.type = Type::card;
    o.sourceCard = {};
    o.lesser = {};
    o.seq = {};
    o.controller = o.owner;
    o.printed = asCard(*cardOf(o));
  }
  // and into where it goes
  o.place = to;
  if (to.at == At::board) {
    Zone& z = st.editZone(to.zone.number());
    if (to.role == Role::main)
      z.main = id;
    else
      z.supports.insert(z.supports.begin(), id);
  } else if (to.at != At::none) {
    auto& pile = to.at == At::stack ? st.editStack() : st.editPile(to.at, o.owner);
    pile.insert(to.at == At::stack || (to.at == At::deck && !(m.to.end == w::bottom)) ? pile.begin() : pile.end(), id);
  }
  st.changed();

  // what the move started or ended: maps that went with it, passives that began or stopped to work
  List ended;
  for (const Status& s : maps) {
    const auto& now = st.object(id).statuses;
    if (std::any_of(now.begin(), now.end(), [&](const Status& x) { return x.seq == s.seq; })) continue;
    Record r{{w::map, s.map->name}, {w::source, s.source ? Value::of(*s.source) : Value()}};
    if (const Secret* x = secretOf(s); x && x->open) r.emplace_back(w::secret, x->by);
    ended.push_back(std::move(r));
  }
  if (!ended.empty()) m.event->emplace_back(w::mapsEnded, std::move(ended));
  const auto works = workingPassives(st.object(id));
  const auto only = [](const std::vector<Text>& a, const std::vector<Text>& b) {
    List l;
    for (const Text t : a)
      if (std::find(b.begin(), b.end(), t) == b.end()) l.push_back(t);
    return l;
  };
  if (List on = only(works, worked); !on.empty()) m.event->emplace_back(w::passivesOn, std::move(on));
  if (List off = only(worked, works); !off.empty()) m.event->emplace_back(w::passivesOff, std::move(off));
  stamp(*m.event);
  st.addEvent(m.event);
  st.changed();  // since when a passive works is read from the history
  after(m);
  if (mainLeft) {
    const Value arg = List{id, from.zone};
    const Args args(&arg, 1, true);
    if (leaves.map)
      leaves.map->fn->call(c, args, Previous{leaves.map->parent.get(), w::whenMainLeaves});
    else
      leaves.function(c, args);
  }
  return 1;
}

// ---- moves by name
// where a thing a rule moves (a death, a support that dies with its main) really goes
Dest Rules::ruleDest(Ctx& c, const Object& o, Text to) {
  Text d = to;
  if (!(o.lesser && *o.lesser)) {
    const Value v = c.call(w::whereCardGoes, {o.id, to});
    d = v.text() ? *v.text() : Text{};
  }
  if (!d.n || d == w::stack || d == w::board) d = to;
  return *destOf(d);
}

int Rules::move(Ctx& c, Ref id, Text to, Text by, Record as) {
  const Object* o = st.find(id);
  if (!o || o->place.at == At::none) return 0;
  if (by == w::effect && !c.paying && mapped(c.dict, w::canMove)) {
    const Value how = field(as, w::as);
    if (!truthy(c.call(w::canMove,
                       {List{id}, to, orNothing(c.self), orNothing(Value::of(c.run->resolving)),
                        c.controller < 0 ? Value(List{}) : Value(List{c.controller}), how.isNull() ? Value(Text{}) : how})))
      return 0;
    o = st.find(id);
  }
  const auto goes = [&] {
    const Value v = c.call(w::whereCardGoes, {id, to});
    return v.text() ? destOf(*v.text()) : std::nullopt;
  };
  if (isSummon(o)) {
    if (to == w::stack || !destOf(to)) return 0;
    if (*o->lesser) return moveTo(c, id, nowhere(), by, std::move(as));
    const auto d = goes();
    return d && d->place.at != At::stack ? moveTo(c, id, *d, by, std::move(as)) : 0;
  }
  // an activate or trigger moved off the stack vanishes, and that counts as moved
  if ((o->type == Type::ability || o->type == Type::trigger) && o->place.at == At::stack && !(to == w::stack))
    return moveTo(c, id, nowhere(), by, std::move(as));
  if (!isCard(o)) return 0;
  const auto d = goes();
  if (!d) return 0;
  o = st.find(id);
  if (o->place.at == At::deck && d->end.n) {  // to the top or the bottom of the deck it is in: no move
    auto& deck = st.editPile(At::deck, o->owner);
    deck.erase(std::find(deck.begin(), deck.end(), id));
    deck.insert(d->end == w::top ? deck.begin() : deck.end(), id);
    Object& x = st.editObject(id);
    x.deckIn = (x.deckIn ? *x.deckIn : 0) + 1;
    note({{w::type, w::restacked}, {w::what, id}, {w::whose, x.owner}, {w::end, d->end}});
    return 1;
  }
  if (o->place.at == d->place.at) return 0;
  Object& x = st.editObject(id);
  x.controller = d->place.at == At::stack && c.controller >= 0 ? c.controller : x.owner;
  return moveTo(c, id, *d, by, std::move(as));
}

// summons moved together: every trigger looks at the board as it was before them all
int Rules::moveAll(Ctx& c, const std::vector<Ref>& ids, Text to, Text by, Text as) {
  std::vector<Move> moves;
  Places places;
  for (const Ref id : ids)
    if (const Object* o = st.find(id); isSummon(o) && onBoard(o)) places.emplace_back(id, o->place);
  for (const auto& [id, place] : places) {
    const Dest d = ruleDest(c, st.object(id), to);
    moves.push_back(prepare(st.object(id), d, by, {{w::as, as}}));
  }
  for (Move& m : moves) before(m, &places);
  int n = 0;
  for (std::size_t i = 0; i < moves.size(); ++i)
    if (samePlace(st.object(moves[i].what).place, places[i].second))  // still where it was
      n += moveTo(c, moves[i].what, moves[i].to, by, {}, &moves[i]);
  return n;
}

// ---- onto the board
bool Rules::canStand(Ctx& c, Ref id, int zone, bool main) {
  if (zone < 0 || !truthy(c.call(w::canUseZone, {Ref::zone(zone)}))) return false;
  const Ref there = st.zone(zone).main;
  return main ? !there : there && !(there == id);
}

// may a main summon arrive for that player? A refusal says which card's map refused it. id: none for a Lesser Summon not made yet
bool Rules::mayArrive(Ctx& c, int p, Ref id, Text cardId) {
  const std::vector<Value> values{List{p}, id ? List{id} : List{}};
  if (truthy(c.call(w::canArrive, values))) return true;
  const auto [source, spell] = blame(w::canArrive, p, values);
  if (const Object* o = st.find(id); o && !cardId.n) cardId = o->cardId ? *o->cardId : o->sourceCard ? *o->sourceCard : Text{};
  const Event e = note({{w::type, w::arrivalRefused},
                        {w::player, p},
                        {w::what, Value::of(id)},
                        {w::cardId, cardId.n ? Value(cardId) : Value()},
                        {w::source, source},
                        {w::spell, spell}});
  auto& refusals = st.editGame().refusals;
  List l = refusals && refusals->list() ? *refusals->list() : List{};
  l.push_back(*e);
  if (l.size() > 6) l.erase(l.begin());
  refusals = Value(std::move(l));
  return false;
}

int Rules::placeMain(Ctx& c, Ref id, int zone) {
  const Object* o = st.find(id);
  if (!o || o->place.at == At::none || !canStand(c, id, zone, true) || !mayArrive(c, st.object(id).controller, id, {})) return 0;
  return moveTo(c, id, boardAt(zone, Role::main), w::effect, {});
}

namespace {
// the card a thing was picked as a material for, by the spell that runs
Ref materialFor(const Ctx& c, Ref id) {
  if (c.job)
    for (auto it = c.job->materials.rbegin(); it != c.job->materials.rend(); ++it)
      if (it->first == id) return it->second;
  return {};
}
Record coverAs(const Ctx& c, Ref id) {
  if (const Ref m = materialFor(c, id)) return {{w::as, w::material}, {w::pays, m}, {w::job, c.job->id}, {w::cover, 1}};
  return {{w::as, w::cover}};
}
}  // namespace

Ref Rules::summon(Ctx& c, Text cardId, int owner, int controller, int zone, Text role, bool lesser, bool anyRow, Ref self) {
  const Card* card = pool.card(cardId);
  if (!card) return {};
  if (!lesser) return summonCard(c, *card, owner, controller, zone, role, anyRow, self);
  const bool top = role == w::top, main = top || role == w::main;
  if (zone < 0 || (!anyRow && main && !c.call(w::rowFor, {kindOf(*card)}).is(rowOf(zone)))) return {};
  const Ref under = top ? st.zone(zone).main : Ref();
  if (under ? !truthy(c.call(w::canUseZone, {Ref::zone(zone)})) : !canStand(c, {}, zone, main)) return {};
  if (main && !mayArrive(c, controller, {}, cardId)) return {};
  Object o;
  o.id = Ref::object(Ref::Kind::lesser, st.editGame().nextId++);
  o.type = Type::summon;
  o.owner = owner;
  o.controller = controller;
  o.sourceCard = cardId;
  Printed p;
  p.name = card->name;
  p.types = card->types;
  p.art = card->art;
  asSummon(p, *card);
  o.printed = std::make_shared<const Printed>(std::move(p));
  o.lesser = true;
  o.seq = 0;
  o.cast = c.run->cast;
  const Ref id = o.id;
  st.addObject(std::move(o));
  if (under) moveTo(c, under, boardAt(zone, Role::support), w::effect, coverAs(c, under));
  Record as{{w::player, controller}};
  if (under) as.emplace_back(w::over, under);
  moveTo(c, id, boardAt(zone, main ? Role::main : Role::support), w::effect, std::move(as));
  st.editObject(id).seq = st.game().seq;
  return id;
}

// a card is summoned as itself. self: the card whose spell runs; none: a new card
Ref Rules::summonCard(Ctx& c, const Card& card, int owner, int controller, int zone, Text role, bool anyRow, Ref self) {
  Object made;
  made.type = Type::card;
  made.cardId = card.id;
  if (!summonable(made)) return {};
  const Object* o = st.find(self);
  if (!o || !isCard(o) || !(*o->cardId == card.id) || o->place.at == At::none) {
    if (self) return {};  // that card is not there any more, or on the board already
    made.id = Ref::object(Ref::Kind::card, st.game().nextCard);
    made.owner = made.controller = owner;
    made.printed = asCard(card);
  }
  const Ref id = self ? self : made.id;
  const bool top = role == w::top, main = top || role == w::main;
  if (zone < 0 || (!anyRow && main && !c.call(w::rowFor, {kindOf(card)}).is(rowOf(zone)))) return {};
  const Ref under = top ? st.zone(zone).main : Ref();
  if (under ? !truthy(c.call(w::canUseZone, {Ref::zone(zone)})) : !canStand(c, id, zone, main)) return {};
  if (main && !mayArrive(c, controller, self, card.id)) return {};
  if (!self) {
    ++st.editGame().nextCard;
    st.addObject(std::move(made));
  }
  {
    Object& x = st.editObject(id);
    x.controller = controller;
    x.cast = c.run->cast;  // the cast that made it (materialsOf), and the job its own cost's materials were paid in
    x.castJob = c.run->cast ? c.run->castJob : Maybe<int>();
  }
  if (under) moveTo(c, under, boardAt(zone, Role::support), w::effect, coverAs(c, under));
  Record as{{w::player, controller}};
  if (under) as.emplace_back(w::over, under);
  moveTo(c, id, boardAt(zone, main ? Role::main : Role::support), w::effect, std::move(as));
  st.editObject(id).controller = controller;
  return id;
}

// an object goes beneath a main summon, on top of its supports; a summon brings its own supports along
int Rules::beneath(Ctx& c, Ref id, Ref main, Record as) {
  const Object *o = st.find(id), *m = st.find(main);
  if (!o || !m || id == main || !isMain(m) || fresh(*o) || (!isCard(o) && !isSummon(o))) return 0;
  const int zone = m->place.zone.number();
  if (onBoard(o) && o->place.zone.number() == zone) return 0;
  if (onBoard(o) && o->place.role == Role::main) {
    std::vector<Ref> own = st.zone(o->place.zone.number()).supports;
    for (auto it = own.rbegin(); it != own.rend(); ++it)
      moveTo(c, *it, boardAt(zone, Role::support), w::effect, {{w::as, w::beneath}});
  }
  if (as.empty()) as = {{w::as, w::beneath}};
  return moveTo(c, id, boardAt(zone, Role::support), w::effect, std::move(as));
}

// a support becomes the main of its zone, which has none
int Rules::rise(Ctx& c, Ref id) {
  const Object* o = st.find(id);
  if (!isSummon(o) || !onBoard(o) || o->place.role != Role::support || st.zone(o->place.zone.number()).main) return 0;
  return moveTo(c, id, boardAt(o->place.zone.number(), Role::main), w::effect, {{w::as, w::rise}});
}

// a main summon and its supports go to another zone together; nothing dies
int Rules::shiftPile(Ctx& c, Ref id, int zone) {
  const Object* o = st.find(id);
  if (!isMain(o) || zone < 0 || zone == o->place.zone.number()) return 0;
  std::vector<Ref> list{id};
  const auto& supports = st.zone(o->place.zone.number()).supports;
  list.insert(list.end(), supports.rbegin(), supports.rend());  // the bottom one first keeps the order
  Places places;
  std::vector<Move> moves;
  for (const Ref x : list) places.emplace_back(x, st.object(x).place);
  for (const Ref x : list)
    moves.push_back(prepare(st.object(x), boardAt(zone, x == id ? Role::main : Role::support), w::effect, {{w::as, w::shift}}));
  for (Move& m : moves) before(m, &places);
  for (Move& m : moves) moveTo(c, m.what, m.to, w::effect, {}, &m);
  return 1;
}

// the zones a main summon may shift to: next to it, no main there, usable, among the allowed ones (none given = any)
List Rules::shiftOptions(Ctx& c, Ref id, const List& allowed, const Value& mode) {
  const bool all = !truthy(mode) || mode.is(w::all);
  if (!all && !mode.is(w::horizontal) && !mode.is(w::vertical)) return {};
  const Object* o = st.find(id);
  if (!isMain(o)) return {};
  const int here = o->place.zone.number();
  List out;
  for (const int z : neighbours(here)) {
    const bool flat = z / 5 == here / 5;
    if (!all && mode.is(w::horizontal) != flat) continue;
    if (!st.zone(z).main && truthy(c.call(w::canUseZone, {Ref::zone(z)})) && (allowed.empty() || includes(allowed, Ref::zone(z))))
      out.push_back(Ref::zone(z));
  }
  return out;
}

// ---- cards and stack objects made
Ref Rules::addCard(Text cardId, int owner, At pile) {
  const Card* card = pool.card(cardId);
  if (!card || card->token || card->capsule || (pile == At::extra) != (card->frame == w::extraDeckUnit)) return {};
  Object o;
  o.id = Ref::object(Ref::Kind::card, st.editGame().nextCard++);
  o.owner = o.controller = owner;
  o.cardId = cardId;
  o.printed = asCard(*card);
  o.place.at = pile;
  // a spell of it works in the deck: its owner always knows about it
  for (const SpellKind k : {SpellKind::activate, SpellKind::trigger})
    for (const auto& s : card->spells[static_cast<int>(k)])
      if (s->worksIn(w::deck)) o.fromDeck = true;
  const Ref id = o.id;
  st.addObject(std::move(o));
  st.editPile(pile, owner).push_back(id);
  return id;
}

Ref Rules::addAbility(Ctx& c, Ref source, Maybe<int> index, int controller, Type type, Text spell, Text as) {
  Object o;
  Maybe<int>& n = st.editGame().nextAbility;
  n = (n ? *n : 0) + 1;
  o.id = Ref::object(Ref::Kind::ability, *n);
  o.type = type;
  o.owner = o.controller = controller;
  o.source = source;
  o.index = index;
  if (spell.n) o.spell = spell;
  if (const Object* s = st.find(source)) o.srcAt = s->place;  // the log names it by where it was
  const Ref id = o.id;
  st.addObject(std::move(o));
  if (!as.n) as = type == Type::ability ? w::activate : type == Type::trigger ? w::trigger : w::attack;
  moveTo(c, id, *destOf(w::stack), w::rule, {{w::as, as}});
  return id;
}
int Rules::vanish(Ctx& c, Ref id) {
  const Object* o = st.find(id);
  return o && o->place.at != At::none ? moveTo(c, id, nowhere(), w::rule, {}) : 0;
}

int Rules::supportLeaves(Ctx& c, Ref id) { return moveTo(c, id, ruleDest(c, st.object(id), w::gy), w::rule, {}); }

// ---- decks
// the top n cards of a player's deck, one move each. A draw always leaves a note, a mill only when the deck ran short
int Rules::fromTop(Ctx& c, int p, int n, Text to, Text as, Text by, Text how) {
  int k = 0, i = 0;
  for (; i < n && !st.pile(At::deck, p).empty(); ++i) {
    const Ref id = st.pile(At::deck, p).front();
    if (!move(c, id, to, by, {{w::as, as}})) continue;
    ++k;
    if (as == w::draw && c.job) c.job->drawn.push_back(id);
  }
  if (n > 0 && !(as == w::deal) && (as == w::draw || k < n))
    note({{w::type, w::deckTop}, {w::who_, p}, {w::as, as}, {w::want, n}, {w::got, k}, {w::how, how}, {w::source, c.self}});
  if (as == w::draw && i < n) c.call(w::whenCannotDraw, {List{p}, n - i});
  return k;
}

int Rules::shuffle(int p) {
  if (st.pile(At::deck, p).empty()) return 0;
  for (const Ref id : std::vector<Ref>(st.pile(At::deck, p)))  // nobody knows where they are now
    if (const auto& l = st.object(id).statuses;
        std::any_of(l.begin(), l.end(), [](const Status& s) { return s.kind == StatusKind::revealed; }))
      std::erase_if(st.editObject(id).statuses, [](const Status& s) { return s.kind == StatusKind::revealed; });
  auto& deck = st.editPile(At::deck, p);
  for (std::size_t i = deck.size() - 1; i > 0; --i)
    std::swap(deck[i], deck[static_cast<std::size_t>(random() * static_cast<double>(i + 1))]);
  emit({{w::type, w::shuffle}, {w::who_, p}});
  return 1;
}

// cards of a hand, a deck or an extra deck shown to players: they know them while they stay there
int Rules::reveal(const List& ids, const std::vector<int>& players) {
  int k = 0;
  for (const Value& x : ids) {
    const Object* o = x.ref() ? st.find(*x.ref()) : nullptr;
    if (!isCard(o) || (o->place.at != At::hand && o->place.at != At::deck && o->place.at != At::extra)) continue;
    std::vector<int> to;
    for (const int p : players)
      if (std::none_of(o->statuses.begin(), o->statuses.end(), [&](const Status& s) {
            return s.kind == StatusKind::revealed && std::find(s.to.begin(), s.to.end(), p) != s.to.end();
          }))
        to.push_back(p);
    if (to.empty()) continue;
    Status s;
    s.kind = StatusKind::revealed;
    s.seq = nextSeq();
    s.to = to;
    st.editObject(o->id).statuses.push_back(std::move(s));
    note({{w::type, w::reveal}, {w::what, x}, {w::to, List(to.begin(), to.end())}});
    k = 1;
  }
  return k;
}

// ---- statuses that end, secrets
Text Rules::untilOf(const Ctx& c, Text until) {
  if (until == w::myTurnEnd) return texts.of("turnEnd:" + std::to_string(c.controller));
  if (until == w::foeTurnEnd) return texts.of("turnEnd:" + std::to_string(1 - c.controller));
  return until;
}

int Rules::expire(Text when) {
  int n = 0;
  std::vector<Record> ended;
  const auto cut = [&](Ref on) {
    const auto over = [&](const Status& s) { return s.until && *s.until == when; };
    const auto& l = *statusesOf(on);
    if (std::none_of(l.begin(), l.end(), over)) return;
    for (const Status& s : l)
      if (over(s)) {
        ++n;
        if (const Secret* x = secretOf(s); s.kind == StatusKind::map && !(x && x->open))
          ended.push_back({{w::type, w::mapEnded},
                           {w::on, Value::of(on)},
                           {w::map, s.map->name},
                           {w::source, s.source ? Value::of(*s.source) : Value()},
                           {w::why, when}});
      }
    std::erase_if(editStatuses(on), over);
  };
  for (const Object& o : st.objects()) cut(o.id);
  for (int z = 0; z < 20; ++z) cut(Ref::zone(z));
  for (int p = 0; p < 2; ++p) cut(Ref::player(p));
  for (Record& e : ended) note(std::move(e));
  return n;
}

const Secret* Rules::secretOf(const Status& s) const {
  if (!s.secret || !st.secrets()) return nullptr;
  const auto& l = *st.secrets();
  const auto i = static_cast<std::size_t>(*s.secret) - 1;
  return i < l.size() ? &l[i] : nullptr;
}

int Rules::newSecret(Ctx& c, Ref on, Text what, Ref source, Text spell) {
  Secret s;
  const auto& had = st.secrets();
  s.id = had ? static_cast<int>(had->size()) + 1 : 1;
  s.by = c.secret->by;
  s.seq = st.game().seq;
  s.source = asMaybe(Value::of(source));
  const Text name = label(source);
  s.name = name.n ? Maybe<Text>(name) : Maybe<Text>::null();
  s.spell = spell.n ? Maybe<Text>(spell) : Maybe<Text>::null();
  s.what = what;
  s.on = on;
  if (includes(c.secret->cands, Value::of(on)))
    for (const Value& x : c.secret->cands) s.cands.push_back(x.asRef());
  else
    s.cands.push_back(on);
  const int id = s.id;
  const Record e{{w::type, w::secret},
                 {w::player, s.by},
                 {w::name, textOr(s.name)},
                 {w::source, Value::of(source)},
                 {w::cands, static_cast<double>(s.cands.size())}};
  auto& all = st.editSecrets();
  if (!all) all = std::vector<Secret>{};
  all.value.push_back(std::move(s));
  note(e);
  return id;
}
// a secret that is used is public from now on
void Rules::openSecrets(const std::vector<int>& ids) {
  for (const int id : ids) {
    const auto i = static_cast<std::size_t>(id) - 1;
    if (!st.secrets() || i >= st.secrets()->size() || !(*st.secrets())[i].open) continue;
    Secret& s = st.editSecrets().value[i];
    s.open = false;
    note({{w::type, w::secretRevealed}, {w::player, s.by}, {w::name, textOr(s.name)}, {w::on, Value::of(s.on)}});
  }
}

// the end of the game: recorded once, never changed
void Rules::decide(Maybe<int> winner, Text why) {
  if (st.game().result) return;
  const Value who = winner ? Value(*winner) : Value();
  st.editGame().result = Value(Record{{w::winner, who}, {w::why, why}});
  log({{w::type, w::gameOver}, {w::winner, who}, {w::why, why}});
}

}  // namespace tpw
