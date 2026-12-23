// actions.cpp - the nodes that move and summon (js/engine/nodes/board.js, look.js), and what only runs in a spell that resolves:
// then, combine, repeat, loop (flow.js), random results, remembering, declaring a name.
#include <map>
#include <set>

#include "core/random.hpp"
#include "rules/common.hpp"

namespace tpw {
namespace {

// asked even with one zone
Value pickZone(Ctx& c, const List& options) {
  const List got = c.rules->choose(c, c.controller, options, 1, {{w::kind, w::zone}});
  return got.empty() ? Value() : got[0];
}
// a summon with no zone to go to says so. how: row, zone (the zones the card names), support (no summon to go beneath)
Value noRoom(Ctx& c, const Value& id, Text cardId, const Value& row, Text how) {
  c.rules->note(
      {{w::type, w::noRoom}, {w::player, c.controller}, {w::what, id}, {w::cardId, cardId}, {w::row, row}, {w::how, how}});
  return 0;
}

// one summon into a zone of the set; none given = a zone of the controller in the row of the summon. A zone the card names may be
// any
Value summonInto(Ctx& c, Text cardId, const List& zones, const Value& role, bool lesser) {
  Rules& r = *c.rules;
  const Card* card = r.pool.card(cardId);
  if (!card) return 0;
  const int p = c.controller;
  const Value row = c.call(w::rowFor, {card->frame == w::summonEnchantment ? w::enchantment : w::unit});
  const bool named = !zones.empty(), support = role.is(w::support);
  const Value self = lesser ? Value() : c.self;
  if (!support && !r.mayArrive(c, p, self.asRef(), cardId)) return 0;
  List all = zones;
  if (!named)
    for (int z = 0; z < 20; ++z) all.push_back(Ref::zone(z));
  List options;
  for (const Value& x : all) {
    const int z = zoneNumber(x);
    if (z < 0 || !truthy(c.call(w::canUseZone, {x}))) continue;
    const bool mine = named || (z / 10 == p && row.is(rowOf(z)));
    if (support ? c.st().zone(z).main && (named || z / 10 == p) : role.is(w::top) ? mine : !c.st().zone(z).main && mine)
      options.push_back(x);
  }
  if (options.empty()) return noRoom(c, self, cardId, row, support ? w::support : named ? w::zone : w::row);
  const Value zone = pickZone(c, options);
  const Ref made = r.summon(c, cardId, c.run->cardOwner >= 0 ? c.run->cardOwner : p, p, zoneNumber(zone),
                            role.text() ? *role.text() : w::main, lesser, named, self.asRef());
  return made ? Value(made) : Value(0);
}
// a unit summon may make something else (summonAs)
Value unitInto(Ctx& c, Text id, const List& zones, const Value& role, bool lesser) {
  const Value as = c.call(w::summonAs, {List{c.controller}, id});
  const Card* card = as.text() && !as.is(id) ? c.rules->pool.card(*as.text()) : nullptr;
  if (card && card->frame == w::summonUnit) return summonInto(c, card->id, zones, role, true);
  return summonInto(c, id, zones, role, lesser);
}
// the card whose spell runs, when it is of one of these frames
const Card* ownCard(Ctx& c, std::initializer_list<Text> frames) {
  const Card* k = c.rules->pool.card(c.run->cardId);
  return k && !k->token && std::find(frames.begin(), frames.end(), k->frame) != frames.end() ? k : nullptr;
}
Value roleArg(const Args& a) { return truthy(a.raw(1)) ? a.raw(1) : Value(w::main); }

// a card from any pile is summoned as a main summon of the spell's controller, in a zone of its row they pick
int toBoard(Ctx& c, const Value& x) {
  Rules& r = *c.rules;
  const Object* o = objectOf(c, x);
  const int p = c.controller;
  if (!o || !r.summonable(*o) || o->place.at == At::stack || p < 0 || !r.mayArrive(c, p, o->id, {})) return 0;
  const Card& card = *r.cardOf(*o);
  const Value row = c.call(w::rowFor, {card.frame == w::summonEnchantment ? w::enchantment : w::unit});
  List options;
  for (int z = p * 10; z < p * 10 + 10; ++z)
    if (row.is(rowOf(z)) && !c.st().zone(z).main && truthy(c.call(w::canUseZone, {Ref::zone(z)})))
      options.push_back(Ref::zone(z));
  if (options.empty()) return noRoom(c, x, card.id, row, w::row), 0;
  const Value zone = pickZone(c, options);
  if (zone.isNull()) return 0;
  const Ref id = *x.ref();
  Object& e = c.st().editObject(id);
  const int was = e.controller;
  e.controller = p;
  e.cast = {};  // not summoned by a cast: no materials
  const bool there = r.placeMain(c, id, zoneNumber(zone));
  c.st().editObject(id).controller = there ? p : was;
  return there;
}

Value moveNode(Ctx& c, const Args& a) {
  Rules& r = *c.rules;
  const Value to = c.arg(a, 1);
  if (to.is(w::board)) {
    int k = 0;
    for (const Value& x : r.touch(c, c.set(a, 0))) k |= toBoard(c, x);
    return k;
  }
  bool known = false;
  for (const Text t : {w::gy, w::hand, w::deckTop, w::deckBottom, w::exile, w::exileFaceDown, w::extra}) known |= to.is(t);
  if (!known) return 0;
  // materials picked by this spell: their move is marked, the supports first (a main takes its supports along)
  const auto material = [&](const Value& x) {
    if (c.job)
      for (auto it = c.job->materials.rbegin(); it != c.job->materials.rend(); ++it)
        if (it->first == x.asRef()) return it->second;
    return Ref();
  };
  List xs = r.touch(c, c.set(a, 0));
  std::stable_partition(xs.begin(), xs.end(), [&](const Value& x) {
    const Object* o = objectOf(c, x);
    return !(material(x) && o && o->place.role == Role::main);
  });
  int n = 0;
  for (const Value& x : xs) {
    if (!x.ref()) continue;
    const Ref m = material(x);
    n += r.move(c, *x.ref(), *to.text(), w::effect,
                m ? Record{{w::as, w::material}, {w::pays, m}, {w::job, c.job->id}} : Record{});
    if (m) std::erase_if(c.job->materials, [&](const auto& p) { return p.first == *x.ref(); });
  }
  return n ? 1 : 0;
}

List touched(Ctx& c, const Args& a) { return c.rules->touch(c, playersIn(c.set(a, 0))); }
template <bool Draw>
Value topCards(Ctx& c, const Args& a) {
  const int n = wholeArg(c, a, 1);
  int k = 0;
  for (const Value& p : touched(c, a))
    k += c.rules->fromTop(c, playerOf(p), n, Draw ? w::hand : w::gy, Draw ? w::draw : w::mill, w::effect, w::effect);
  return k ? 1 : 0;
}

// ---- looking at cards
List closed(Ctx& c, const List& xs) {
  List out;
  for (const Value& x : xs)
    if (const Object* o = objectOf(c, x);
        Rules::isCard(o) && (o->place.at == At::hand || o->place.at == At::deck || o->place.at == At::extra))
      out.push_back(x);
  return out;
}
// 1 when there was something to see: a card they already knew counts
int show(Ctx& c, const List& ids, const List& ps) {
  if (ids.empty() || ps.empty()) return 0;
  std::vector<int> to;
  for (const Value& p : ps) to.push_back(playerOf(p));
  c.rules->reveal(ids, to);
  return 1;
}
// one question for every deck reorder: the cards, top first, and "deck"; the cards above "deck" go back on top in that order,
// those below it to the bottom
Value lookReorder(Ctx& c, const Args& a) {
  Rules& r = *c.rules;
  const List who = playersIn(c.set(a, 0)), whose = playersIn(c.set(a, 1));
  const int n = wholeArg(c, a, 2);
  const bool bottom = a.has(3) && c.arg(a, 3).is(w::topOrBottom);
  if (who.empty() || whose.empty() || n < 1) return 0;
  const int p = playerOf(who[0]), q = playerOf(whose[0]);
  const auto& deck = c.st().pile(At::deck, q);
  const std::vector<Ref> ids(deck.begin(), deck.begin() + std::min<std::ptrdiff_t>(n, std::ssize(deck)));
  const List cards(ids.begin(), ids.end());
  if (!show(c, cards, {who[0]})) return 0;
  List options = cards, answer;
  options.push_back(w::deck);
  if (c.chooser && (ids.size() > 1 || bottom)) {
    Question ask;
    ask.player = p;
    ask.options = options;
    ask.n = ask.min = static_cast<int>(options.size());
    ask.about = {{w::kind, w::arrange}, {w::whose, q}, {w::bottom, bottom}};
    for (Value& x : unique(c.chooser->ask(ask)))
      if (includes(options, x)) answer.push_back(std::move(x));
  }
  std::vector<Ref> top, under;
  bool below = false;
  for (const Value& x : answer) {
    if (x.is(w::deck))
      below = bottom;
    else
      (below ? under : top).push_back(*x.ref());
  }
  for (const Ref x : ids)
    if (std::find(top.begin(), top.end(), x) == top.end() && std::find(under.begin(), under.end(), x) == under.end())
      top.push_back(x);
  auto& edit = c.st().editPile(At::deck, q);
  edit.erase(edit.begin(), edit.begin() + std::ssize(ids));
  edit.insert(edit.begin(), top.begin(), top.end());
  edit.insert(edit.end(), under.begin(), under.end());
  r.emit({{w::type, w::reorder},
          {w::player, p},
          {w::whose, q},
          {w::n, static_cast<double>(ids.size())},
          {w::bottom, static_cast<double>(under.size())}});
  c.st().changed();
  return 1;
}

// the names of the cards a deck can hold, or the types of the cards with the groups above them, sorted by their characters
std::set<std::string> cardNames(const Pool& pool) {
  std::set<std::string> out;
  for (const auto& k : pool.cards())
    if (!k->token && !k->capsule && !(k->frame == w::character)) out.insert(pool.texts().str(k->name));
  return out;
}
std::map<std::string, std::string> cardTypes(const Pool& pool) {
  std::map<std::string, std::string> out;  // in small letters -> as it was written first
  for (const auto& k : pool.cards())
    for (const auto* l : {&k->types, &k->typeKeys})
      for (const Text t : *l) {
        const std::string& s = pool.texts().str(t);
        std::string low = s;
        for (char& ch : low)
          if (ch >= 'A' && ch <= 'Z') ch = static_cast<char>(ch - 'A' + 'a');
        if (!low.empty()) out.emplace(low, s);
      }
  out.erase("summoned");
  return out;
}
Value declareName(Ctx& c, const Args& a) {
  Rules& r = *c.rules;
  const List ps = playersIn(c.set(a, 0));
  const bool type = a.size() > 1 && c.arg(a, 1).is(w::type);
  if (ps.empty()) return 0;
  const std::string prefix = type ? "type:" : "name:";
  List options;
  if (type)
    for (const auto& [low, s] : cardTypes(r.pool)) options.push_back(r.texts.of(prefix + s));
  else
    for (const std::string& s : cardNames(r.pool)) options.push_back(r.texts.of(prefix + s));
  const Text kind = type ? w::type : w::name;
  const List got = r.choose(c, playerOf(ps[0]), options, 1, {{w::kind, kind}});
  if (got.empty()) return 0;
  const std::string said = r.texts.str(*got[0].text()).substr(prefix.size());
  if (c.job) c.job->declared = said;
  Record e{{w::type, w::declared}, {w::player, ps[0]}, {w::name, r.texts.of(said)}, {w::source, c.self}};
  if (type) e.emplace_back(w::kind, kind);
  r.emit(std::move(e));
  r.st.changed();
  return 1;
}

// ---- then: a step that only checks something and came out false, while a spell resolves, leaves a note
bool readsSelf(const Value& t) {
  const List* l = t.list();
  return l && ((l->size() == 1 && (*l)[0].is(w::self_)) || std::any_of(l->begin(), l->end(), readsSelf));
}
void unmet(Ctx& c, const Value& t) {
  Rules& r = *c.rules;
  if (!c.run->hasNothing || c.quiet || !t.list() || c.run->nothing.contains(reinterpret_cast<std::uintptr_t>(t.list())) ||
      !r.pool.onlyReads(t))
    return;
  const Object* self = readsSelf(t) ? objectOf(c, c.self) : nullptr;
  const Value at = self ? Value(placeRecord(self->place)) : Value();
  Record note = r.wording ? Record{{w::prompt, r.worded(c, c.controller, t)},
                                   {w::prompt1, c.controller < 0 ? Value() : r.worded(c, 1 - c.controller, t)}}
                          : Record{};
  note.insert(note.end(), {{w::player, playerOrNull(c.controller)},
                           {w::self_, self ? Value(self->id) : Value()},
                           {w::selfAt, at},
                           {w::selfOwner, self ? Value(self->owner) : Value()}});
  r.foundNothing(c, w::check, t.list(), std::move(note));
}
bool isForce(const Value& t) {
  const List* l = t.list();
  return l && !l->empty() && (*l)[0].is(w::force);
}

}  // namespace

void actionNodes(const Adder& add) {
  add("summonUnit", [](Ctx& c, const Args& a) {
    const Card* k = ownCard(c, {w::summonUnit, w::extraDeckUnit});
    return k ? unitInto(c, k->id, c.set(a, 0), roleArg(a), false) : Value(0);
  });
  add("summonEnchantment", [](Ctx& c, const Args& a) {
    const Card* k = ownCard(c, {w::summonEnchantment});
    return k ? summonInto(c, k->id, c.set(a, 0), roleArg(a), false) : Value(0);
  });
  // a third argument is the name the new Lesser Summon gets; not when something else was summoned instead
  add("summonLesserUnit", [](Ctx& c, const Args& a) {
    Rules& r = *c.rules;
    const Text id = r.asText(c.arg(a, 0));
    const Card* k = r.pool.card(id);
    const Value given = a.has(2) ? c.arg(a, 2) : Value();
    const Text name = truthy(given) && !given.list() ? r.texts.of(jsText(given, r.texts)) : Text{};
    if (!k || !(k->frame == w::summonUnit)) return Value(0);
    const Value made = unitInto(c, id, c.set(a, 1), w::main, true);
    const Object* o = objectOf(c, made);
    if (o && name.n && *o->sourceCard == id) {
      Printed p = *o->printed;
      p.name = name;
      r.st.editObject(o->id).printed = std::make_shared<const Printed>(std::move(p));
    }
    return made;
  });
  add("summonLesserEnchantment", [](Ctx& c, const Args& a) {
    const Text id = c.rules->asText(c.arg(a, 0));
    const Card* k = c.rules->pool.card(id);
    return k && k->frame == w::summonEnchantment ? summonInto(c, id, c.set(a, 1), w::main, true) : Value(0);
  });
  add("summonLesserCopy", [](Ctx& c, const Args& a) {
    int k = 0;
    for (const Value& x : c.set(a, 0)) {
      const Object* o = objectOf(c, x);
      const Card* card = o ? c.rules->pool.card(o->cardId ? *o->cardId : o->sourceCard ? *o->sourceCard : Text{}) : nullptr;
      if (!card || card->frame == w::spell || card->frame == w::character) continue;
      if (truthy(card->frame == w::summonEnchantment ? summonInto(c, card->id, {}, w::main, true)
                                                     : unitInto(c, card->id, {}, w::main, true)))
        k = 1;
    }
    return Value(k);
  });
  add("move", moveNode);
  add("draw", topCards<true>);
  add("mill", topCards<false>);
  add("discard", [](Ctx& c, const Args& a) {
    const int n = wholeArg(c, a, 1);
    int k = 0;
    for (const Value& p : touched(c, a)) {
      if (n < 1) continue;
      const auto& hand = c.st().pile(At::hand, playerOf(p));
      Record about{{w::kind, w::pick}};
      if (c.rules->wording)
        about.emplace_back(w::prompt, c.rules->texts.of("Discard " + std::to_string(n) + (n == 1 ? " card" : " cards") + " from your hand"));
      for (const Value& x : c.rules->choose(c, playerOf(p), List(hand.begin(), hand.end()), n, about))
        k += c.rules->move(c, *x.ref(), w::gy, w::effect, {{w::as, w::discard}});
    }
    return Value(k ? 1 : 0);
  });
  add("shuffle", [](Ctx& c, const Args& a) {
    int k = 0;
    for (const Value& p : touched(c, a)) k |= c.rules->shuffle(playerOf(p));
    return Value(k);
  });
  add("shift", [](Ctx& c, const Args& a) {
    Rules& r = *c.rules;
    const Object* o = nullptr;
    for (const Value& x : r.touch(c, c.set(a, 0)))
      if (const Object* y = objectOf(c, x); !o && Rules::isSummon(y) && Rules::onBoard(y)) o = y;
    if (!Rules::isMain(o)) return Value(0);
    const Ref id = o->id;
    const List allowed = c.set(a, 1);
    const List options = r.shiftOptions(c, id, allowed, a.size() > 2 ? c.arg(a, 2) : Value());
    if (options.empty()) return Value(0);
    const Value zone = pickZone(c, options);
    return Value(zone.isNull() ? 0 : r.shiftPile(c, id, zoneNumber(zone)));
  });
  add("putBeneath", [](Ctx& c, const Args& a) {
    Rules& r = *c.rules;
    Ref main;
    for (const Value& x : c.set(a, 1))
      if (!main && Rules::isMain(objectOf(c, x))) main = *x.ref();
    if (!main) return Value(0);
    int n = 0;
    for (const Value& x : r.touch(c, c.set(a, 0))) {
      if (!x.ref()) continue;
      Record as;
      if (c.job)
        for (const auto& [id, pays] : c.job->materials)
          if (id == *x.ref()) as = {{w::as, w::material}, {w::pays, pays}, {w::job, c.job->id}};
      n += r.beneath(c, *x.ref(), main, std::move(as));
    }
    // materials of this spell: the summon remembers its job, so materialsOf finds them
    if (c.job)
      for (const Event& e : c.st().events())
        if (field(*e, w::as).is(w::material) && same(field(*e, w::job), Value(c.job->id)) &&
            same(field(*e, w::pays), Value(main))) {
          c.st().editObject(main).castJob = c.job->id;
          break;
        }
    return Value(n);
  });
  add("riseToMain", [](Ctx& c, const Args& a) {
    int k = 0;
    for (const Value& x : c.rules->touch(c, c.set(a, 0)))
      if (x.ref()) k |= c.rules->rise(c, *x.ref());
    return Value(k);
  });
  // the main of a zone left: its supports die, top first. Called with one set, the main and its zone
  add("whenMainLeaves", [](Ctx& c, const Args& a) {
    int n = 0;
    for (const Value& x : c.set(a, 0)) {
      const int z = zoneNumber(x);
      if (z < 0) continue;
      for (const Ref id : std::vector<Ref>(c.st().zone(z).supports)) n += c.rules->supportLeaves(c, id);
      break;
    }
    return Value(n);
  });
  // a player had to draw more cards than their deck holds: they lose at the next check
  add("whenCannotDraw", [](Ctx& c, const Args& a) {
    const List ps = c.set(a, 0);
    if (!ps.empty() && playerOf(ps[0]) >= 0) c.st().editPlayer(playerOf(ps[0])).deckOut = true;
    return Value(1);
  });

  add("reveal", [](Ctx& c, const Args& a) { return Value(show(c, closed(c, c.set(a, 0)), {0, 1})); });
  add("revealTo", [](Ctx& c, const Args& a) {
    const List ids = closed(c, c.set(a, 1));
    return Value(show(c, ids, playersIn(c.set(a, 0))));
  });
  add("lookReorder", lookReorder);
  add("declareName", declareName);

  // ---- random results, all from the seed of the game
  add("shuffled", [](Ctx& c, const Args& a) {
    List out = c.set(a, 0);
    for (std::size_t i = out.size(); i-- > 1;)
      std::swap(out[i], out[static_cast<std::size_t>(c.rules->random() * static_cast<double>(i + 1))]);
    return Value(std::move(out));
  });
  add("randomOf", [](Ctx& c, const Args& a) {
    List from = c.set(a, 0), out;
    const int n = std::max(0, wholeArg(c, a, 1));
    while (std::ssize(out) < n && !from.empty()) {
      const auto i = static_cast<std::ptrdiff_t>(c.rules->random() * static_cast<double>(from.size()));
      out.push_back(from[static_cast<std::size_t>(i)]);
      from.erase(from.begin() + i);
    }
    return Value(std::move(out));
  });
  add("rollDie", [](Ctx& c, const Args& a) {
    const int sides = wholeArg(c, a, 0);
    if (sides < 1) return Value(0);
    const int n = static_cast<int>(c.rules->random() * sides) + 1;
    c.rules->note({{w::type, w::roll}, {w::player, playerOrNull(c.controller)}, {w::n, n}, {w::sides, sides}});
    return Value(n);
  });
  // a value worked out now and read with param by the rest of the effect, and by the maps it leaves
  add("remember", [](Ctx& c, const Args& a) {
    const Value v = c.arg(a, 1), name = c.arg(a, 0);
    if (!name.text() || !c.params) return Value(1);
    for (auto& [k, x] : *c.params)
      if (k == *name.text()) {
        x = v;
        return Value(1);
      }
    c.params->emplace_back(*name.text(), v);
    return Value(1);
  });
  add("secretly", [](Ctx& c, const Args& a) {
    const int by = whoIs(c, c.arg(a, 0));
    if (by < 0) return Value(0);
    Ctx in = c;
    in.secret = std::make_shared<SecretPick>();
    in.secret->by = by;
    return in.arg(a, 1);
  });

  // ---- order of the statements
  // each step only when the one before it worked; after one that did not, only force steps run
  add("then", [](Ctx& c, const Args& a) {
    bool failed = false;
    for (std::size_t i = 0; i < a.size(); ++i) {
      const Value& t = a.raw(i);
      if (failed) {
        if (isForce(t)) c.arg(a, i);
      } else if (!c.truthy(a, i)) {
        failed = true;
        unmet(c, t);
      }
    }
    return Value(failed || !a.size() ? 0 : 1);
  });
  // every step; which of them worked, the first step = the lowest bit
  add("combine", [](Ctx& c, const Args& a) {
    std::uint32_t mask = 0;
    for (std::size_t i = 0; i < a.size(); ++i)
      if (c.truthy(a, i)) mask |= 1u << (i & 31);
    return Value(static_cast<double>(static_cast<std::int32_t>(mask)));
  });
  add("repeat", [](Ctx& c, const Args& a) {
    const int n = wholeArg(c, a, 0);
    Ctx in = c;
    in.quiet = true;
    int k = 0;
    for (int i = 0; i < n; ++i) k += in.truthy(a, 1);
    return Value(k);
  });
  // until it does not work any more; at most 100 runs in one spell, all its loops together
  add("loop", [](Ctx& c, const Args& a) {
    const auto job = c.job ? c.job : std::make_shared<Job>();
    Ctx in = c;
    in.quiet = true;
    int k = 0;
    while (++job->loops <= 100 && in.truthy(a, 0)) ++k;
    return Value(k);
  });
}

}  // namespace tpw
