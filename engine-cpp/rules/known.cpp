// known.cpp - does a value depend on something a player cannot see? What a player may try must never tell
// them what lies under a cloud or in a hidden hand. A watched run marks every read of hidden things; the maps and passives it
// asks run on their own, so the power of a visible summon stays known whatever changes it.
#include "rules/common.hpp"

namespace tpw {
namespace {

bool readsValues(Text node) {
  switch (node.n) {
    case w::n_name:
    case w::n_hasType:
    case w::n_typesOf:
    case w::n_sharesType:
    case w::n_isFrame:
    case w::n_printedPower:
    case w::n_printedHp:
    case w::n_spellsOf:
    case w::n_spellsOfKind:
    case w::n_power:
    case w::n_lastPower:
    case w::n_hp:
    case w::n_maxHp:
    case w::n_isUnit:
    case w::n_isEnchantment:
    case w::n_isLesser:
    case w::n_counters:
    case w::n_hasStatus:
    case w::n_row:
    case w::n_column:
      return true;
    default:
      return false;
  }
}

}  // namespace

bool Rules::visible(const Object& o, int p) const {
  const At at = o.place.at;
  const bool closed = at == At::hand || at == At::extra || o.place.down;
  if (at == At::deck || closed)
    for (const Status& s : o.statuses)
      if (s.kind == StatusKind::revealed && std::find(s.to.begin(), s.to.end(), p) != s.to.end()) return true;
  if (at == At::deck) return o.fromDeck && o.owner == p;
  return !closed || o.owner == p;
}

std::shared_ptr<const std::vector<int>> Rules::hiddenZones(int p) {
  auto out = std::make_shared<std::vector<int>>();
  if (mapped(live_, w::visibleTo))
    for (int z = 0; z < 20; ++z)
      if (!sees(p, Ref::zone(z))) out->push_back(z);
  return out;
}

void Rules::watched(const Value& tree, const Value& out, Ctx& c) {
  Watch& k = *c.watch;
  if (k.any && k.board) return;
  const List& t = *tree.list();
  const Text node = *t[0].text();
  const auto arg = [&](std::size_t i) {
    Ctx in = c;
    in.watch = nullptr;
    return i < t.size() ? asSet(in.eval(t[i])) : List{};
  };
  const auto zones = [&]() -> const std::vector<int>& {
    if (!k.hiddenZones) k.hiddenZones = hiddenZones(k.player);
    return *k.hiddenZones;
  };
  const auto isHidden = [&](int z) { return std::find(zones().begin(), zones().end(), z) != zones().end(); };
  const auto word = [&](std::size_t i) { return i < t.size() ? t[i] : Value(); };
  const auto all = [&] { k.any = k.board = true; };
  if (node == w::summons) {  // a player knows where their own summons are
    if (whoIs(c, word(1)) != k.player && !zones().empty()) all();
  } else if (node == w::zones) {
    if (word(3).is(w::any)) return;
    const int p = whoIs(c, word(1));
    for (const int z : zones())
      if ((p < 0 || z / 10 == p) && (word(2).is(w::any) || word(2).is(rowOf(z)))) return all();
  } else if (node == w::summonsIn) {
    if (zones().empty()) return;
    for (const Value& x : arg(1))
      if (const int z = zoneNumber(x); z >= 0 && isHidden(z)) return all();
  } else if (node == w::adjacent) {
    if (zones().empty()) return;
    for (const Value& x : arg(1))
      if (const Object* o = objectOf(c, x); onBoard(o))
        for (const int z : neighbours(o->place.zone.number()))
          if (isHidden(z)) return all();
  } else if (node == w::nthOldest) {
    for (const Value& x : asSet(out))
      if (const Object* o = objectOf(c, x); isCard(o) && o->place.at == At::deck && !visible(*o, k.player)) k.any = true;
  } else if (readsValues(node)) {
    for (const Value& x : arg(1)) {
      const Object* o = objectOf(c, x);
      if (!o) continue;
      // their own deck: they know which cards are in it, not where
      if (isCard(o) ? !visible(*o, k.player) && !(o->place.at == At::deck && o->owner == k.player)
                    : onBoard(o) && !sees(k.player, o->id))
        k.any = true;
    }
  }
}

// one object of a watched filter: its test has marks of its own (the set's stay apart)
bool Rules::watchedTest(Ctx& c, const Value& x, const Value& test) {
  Watch inner = *c.watch;
  inner.open = inner.any = inner.board = false;
  Ctx in = c.each(x);
  in.watch = &inner;
  const bool ok = truthy(in.eval(test));
  if (inner.any) c.watch->any = true;
  return ok || (c.watch->open && inner.any);
}

bool Rules::hidden(const Value& tree, Ctx c, int player) {
  Watch k;
  k.player = player;
  c.watch = &k;
  c.eval(tree);
  return k.any;
}

// ---- a condition as a player sees it. nums: one for each comparison with a fixed number under and / or / not ("You 6 of 8")
namespace {
bool names(const Value& t, Text who) {  // does it hold player(who)?
  const List* l = t.list();
  if (!l) return false;
  if (l->size() == 2 && (*l)[0].is(w::player) && (*l)[1].is(who)) return true;
  return std::any_of(l->begin(), l->end(), [&](const Value& x) { return names(x, who); });
}
}  // namespace

Json Rules::judge(const Value& tree, const Ctx& c, int player) {
  const auto look = [&](const Value& t) {
    Watch k;
    k.player = player;
    Ctx in = c;
    in.watch = &k;
    Value v = in.eval(t);
    return std::pair{std::move(v), k.any};
  };
  try {
    const auto [all, unsure] = look(tree);
    Json nums = Json::array();
    const std::function<void(const Value&)> walk = [&](const Value& t) {
      const List* l = t.list();
      if (!l || l->empty()) return;
      const Value& node = (*l)[0];
      if (node.is(w::and_) || node.is(w::or_)) {
        for (std::size_t i = 1; i < l->size(); ++i) walk((*l)[i]);
        return;
      }
      if (node.is(w::not_)) return l->size() > 1 ? walk((*l)[1]) : void();
      const bool more = node.is(w::greaterThan);
      if ((!more && !node.is(w::lessThan)) || l->size() < 3) return;
      const List* fixed = (*l)[2].list();
      if (!fixed || fixed->size() < 2 || !(*fixed)[0].is(w::value) || !(*fixed)[1].number()) return;
      const auto [v, hides] = look((*l)[1]);
      nums.push_back({{"who", names((*l)[1], w::me)    ? "me"
                              : names((*l)[1], w::foe) ? "foe"
                                                       : ""},
                      {"a", hides ? Json("?") : Json(num(v))},
                      {"need", *(*fixed)[1].number() + (more ? 1 : -1)},
                      {"op", more ? ">=" : "<="}});
    };
    walk(tree);
    return {{"ok", unsure ? Json("?") : Json(truthy(all))}, {"nums", std::move(nums)}};
  } catch (const std::exception&) {
    return nullptr;
  }
}

}  // namespace tpw
