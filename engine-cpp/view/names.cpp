// names.cpp - names of things as a seat saw them, answers in words, and one event as a seat may know it (js/engine/narrate.js,
// events.js). Names of an event: {player}, {zone, ..}, {id, kind, owner, name} or {id, kind, owner, hidden}, {text}.
#include <algorithm>

#include "rules/common.hpp"
#include "view/view.hpp"

namespace tpw {
namespace {

constexpr const char* kFingers[] = {"thumb", "index", "middle", "ring", "pinky"};
constexpr const char* kTypes[] = {"card", "summon", "ability", "trigger", "attack"};
constexpr const char* kHidden = "a hidden card";

std::string up(std::string s) {
  if (!s.empty() && s[0] >= 'a' && s[0] <= 'z') s[0] = static_cast<char>(s[0] - 'a' + 'A');
  return s;
}
std::string joined(const std::vector<std::string>& l) {
  std::string out;
  for (std::size_t i = 0; i < l.size(); ++i) out += (i ? ", " : "") + l[i];
  return out;
}
std::string oneLine(const std::string& s) {  // every run of spaces as one, none at the ends
  std::string out;
  for (const char c : s) {
    const bool space = c == ' ' || c == '\t' || c == '\n' || c == '\r';
    if (!space)
      out += c;
    else if (!out.empty() && out.back() != ' ')
      out += ' ';
  }
  if (!out.empty() && out.back() == ' ') out.pop_back();
  return out;
}
bool isSeat(int seat) { return seat == 0 || seat == 1; }

}  // namespace

std::string Views::playerName(int p, int seat) const {
  if (!isSeat(p)) return p < 0 ? "null" : std::to_string(p);
  return !isSeat(seat) ? "P" + std::to_string(p + 1) : p == seat ? "you" : "your foe";
}
std::string Views::whose(int p, int seat) const {
  return !isSeat(seat) ? playerName(p, seat) + "'s" : p == seat ? "your" : "your foe's";
}
std::string Views::zoneName(int z, int seat) const {
  return whose(z / 10, seat) + " " + kFingers[z % 5] + " " + (z % 10 >= 5 ? "back" : "front");
}

// did this seat see what lay there? own hand counts; a face down card in exile only for its owner
bool Views::inSight(const Value& where, int owner, int seat) {
  const Record* p = where.record();
  if (!p) return false;
  const Value at = field(*p, w::at);
  const bool down = truthy(field(*p, w::down)), own = isSeat(seat) && owner == seat;
  if (at.is(w::gy) || at.is(w::exile) || at.is(w::stack)) return !down || own;
  if (down) return own;
  if (at.is(w::board)) return !isSeat(seat) || r.sees(seat, field(*p, w::zone).asRef());
  return at.is(w::hand) && own;
}

std::string Views::name(const Value& x, int seat) {
  if (x.number()) return playerName(playerOf(x), seat);
  const Object* o = x.ref() ? st.find(*x.ref()) : nullptr;
  if (!o) {
    if (const int z = zoneNumber(x); z >= 0) return zoneName(z, seat);
    const std::string s = jsText(x, r.texts);
    return x.text() && (s.rfind("name:", 0) == 0 || s.rfind("type:", 0) == 0) ? s.substr(5) : s;
  }
  if (o->type == Type::attack) return name(Value::of(*o->source), seat) + "'s attack";
  if (o->type == Type::ability || o->type == Type::trigger) {
    const Spell* s = o->spell ? r.pool.spell(*o->spell) : nullptr;
    const Object* source = st.find(*o->source);
    std::string from;
    if (source && o->srcAt && inSight(placeRecord(*o->srcAt), -1, seat)) {  // as it was seen when this went on the stack
      from = label(source->id);
      if (from.empty()) from = source->id.text();
    } else {
      from = name(Value::of(*o->source), seat);
    }
    return from + ": " + (s && s->name.n ? r.texts.str(s->name) : o->type == Type::trigger ? "trigger" : "ability");
  }
  if (isSeat(seat) && !same(refOf(seat, false, x), x)) return kHidden;
  const std::string n = label(o->id);
  return n.empty() ? o->id.text() : n;
}
// a card in a move is named when the seat saw it at either end, also when it is hidden now
std::string Views::movedName(const Record& e, int seat) {
  const Value what = field(e, w::what);
  const Object* o = what.ref() ? st.find(*what.ref()) : nullptr;
  if ((Rules::isCard(o) || Rules::isSummon(o)) &&
      (inSight(field(e, w::from), o->owner, seat) || inSight(field(e, w::to), o->owner, seat))) {
    const std::string n = label(o->id);
    return n.empty() ? o->id.text() : n;
  }
  return name(what, seat);
}

// ---- an answer in words, as each seat saw the picks then. gone: names of what only the step had made
Value Views::said(const Choice& c, const List& ids, int player) {
  std::unordered_map<std::uint64_t, std::string> gone[3];
  const auto missing = [&](const Value& x) { return x.ref() && x.ref()->isObject() && !st.find(*x.ref()); };
  if (std::any_of(ids.begin(), ids.end(), missing))
    r.atQuestion(false, [&] {
      for (int i = 0; i < 3; ++i)
        for (const Value& x : ids)
          if (x.ref() && st.find(*x.ref())) gone[i][keyOf(*x.ref())] = name(x, i < 2 ? i : kEverybody);
    });
  List out;
  for (int i = 0; i < 3; ++i) out.push_back(r.texts.of(answerWords(c, ids, player, i < 2 ? i : kEverybody, gone[i])));
  return out;
}

std::string Views::answerWords(const Choice& c, const List& ids, int p, int seat,
                               const std::unordered_map<std::uint64_t, std::string>& gone) {
  static const Record none;
  const Record& about = c.about && c.about->record() ? *c.about->record() : none;
  const Record& step = *c.step.record();
  const Value trigger = field(about, w::trigger), command = field(step, w::cmd), triggers = field(about, w::triggers),
              kind = field(about, w::kind);
  Value asker;
  if (trigger.record())
    asker = field(*trigger.record(), w::self_);
  else if (field(step, w::kind).is(w::resolve))
    asker = st.stack().empty() ? Value() : Value(st.stack().front());  // empty: worded after it resolved (a bot's note)
  else if (command.record())
    asker = truthy(field(*command.record(), w::card)) ? field(*command.record(), w::card) : field(*command.record(), w::obj);
  const std::string who = up(playerName(p, seat)), s = seat == p ? "" : "s";
  const auto pile = [&](const Object& o) -> std::string {
    switch (o.place.at) {
      case At::hand:
        return "hand";
      case At::deck:
        return "deck";
      case At::extra:
        return "extra deck";
      case At::exile:
        return "exile";
      default:
        return "";
    }
  };
  const auto pick = [&](const Value& x) -> std::string {
    if (const int z = zoneNumber(x); z >= 0) return zoneName(z, seat);
    const std::string t = jsText(x, r.texts);
    if (x.is(w::yes) || x.is(w::no)) return t;
    const auto numbered = [&](std::size_t from) {
      return t.size() > from && t.find_first_not_of("0123456789", from) == std::string::npos;
    };
    if (x.text() && t.rfind("mode", 0) == 0 && numbered(4)) {
      const Value labels = field(about, w::labels), l = labels.record() ? field(*labels.record(), *x.text()) : Value();
      return truthy(l) && !same(l, x) ? "\"" + oneLine(jsText(l, r.texts)) + "\"" : "option " + t.substr(4);
    }
    if (x.text() && t[0] == 't' && numbered(1) && triggers.list()) {
      const auto i = static_cast<std::size_t>(std::stoi(t.substr(1)));
      if (i >= triggers.list()->size()) return t;
      const Record& g = *(*triggers.list())[i].record();
      const Value ref = field(g, w::spell), by = field(g, w::by);
      const Spell* spell = ref.text() ? r.pool.spell(*ref.text()) : nullptr;
      std::string from;
      if (by.record()) {
        const Value ev = field(*by.record(), w::ev);
        from = ev.record() && field(*ev.record(), w::type).is(w::move) ? movedName(*ev.record(), seat)
                                                                       : name((*field(*by.record(), w::ids).list())[0], seat);
      }
      return name(field(g, w::self_), seat) + ": " + (spell && spell->name.n ? r.texts.str(spell->name) : "trigger") +
             (from.empty() ? "" : " (set off by " + from + ")");
    }
    const Object* o = x.ref() ? st.find(*x.ref()) : nullptr;
    if (!o) {
      if (const Spell* spell = x.text() ? r.pool.spell(*x.text()) : nullptr) {  // a spell by its place in its card
        const char* words[] = {"ability", "trigger", "passive", "spell"};
        return r.texts.str(spell->card->name) + ": " +
               (spell->name.n ? r.texts.str(spell->name) : words[static_cast<int>(spell->kind)]);
      }
      if (x.ref())
        if (const auto it = gone.find(keyOf(*x.ref())); it != gone.end()) return it->second;
      return name(x, seat);
    }
    const std::string n = name(x, seat);
    if (n != kHidden) {
      const std::string where = o->owner == seat && !pile(*o).empty() ? pile(*o)
                                : o->place.at == At::gy               ? "GY"
                                : o->place.at == At::exile            ? "exile"
                                                                      : "";
      return n + (where.empty() ? "" : " (" + whose(o->owner, seat) + " " + where + ")");
    }
    return pile(*o).empty() ? n : "a card from " + whose(o->owner, seat) + " " + pile(*o);
  };
  const auto all = [&](const List& l) {
    std::vector<std::string> out;
    for (const Value& x : l) out.push_back(pick(x));
    return joined(out);
  };
  const std::string what = asker.ref() && st.find(*asker.ref()) ? name(asker, seat) : "",
                    list = ids.empty() ? "nothing" : all(ids), forWhat = what.empty() ? "" : " for " + what;
  if (kind.is(w::order)) {
    List left;
    for (const Value& x : *c.options.list())
      if (!includes(ids, x)) left.push_back(x);
    return who + " order" + s + " the triggers: " + list + (left.empty() ? "" : " (left out: " + all(left) + ")");
  }
  if (kind.is(w::may)) return who + " say" + s + " " + list + " to " + (what.empty() ? "a trigger" : what);
  if (kind.is(w::mode)) return who + " choose" + s + " " + list + forWhat;
  if (kind.is(w::material)) {
    const Value card = field(about, w::card);
    const bool there = card.ref() && st.find(*card.ref());
    return who + " pick" + s + " material " + jsText(field(about, w::i), r.texts) + " of " +
           jsText(field(about, w::of), r.texts) + (there ? " for " + name(card, seat) : forWhat) + ": " + list;
  }
  if (kind.is(w::target)) return who + " target" + s + " " + list + forWhat;
  if (kind.is(w::arrange)) {  // above "deck" back on top, below it to the bottom
    List top, under;
    bool below = false;
    for (const Value& x : ids) {
      if (x.is(w::deck))
        below = true;
      else
        (below ? under : top).push_back(x);
    }
    const std::string deck = whose(playerOf(field(about, w::whose)), seat) + " deck";
    return who + " put" + s + (top.empty() ? "" : " " + all(top) + " on top of " + deck) +
           (!top.empty() && !under.empty() ? " and" : "") +
           (under.empty() ? "" : " " + all(under) + " at the bottom of " + deck) +
           (top.empty() && under.empty() ? " nothing back" : "");
  }
  if (!ids.empty() && std::all_of(ids.begin(), ids.end(), [](const Value& x) { return zoneNumber(x) >= 0; }))
    return who + " choose" + s + " " + list + forWhat;
  return who + " pick" + s + " " + list + forWhat;
}

// ---- events
Json Views::ref(const Value& x, int seat, const std::string* called) {
  if (x.isNull()) return nullptr;
  if (const int p = playerOf(x); p >= 0) return {{"player", p}};
  if (const int z = zoneNumber(x); z >= 0)
    return {{"zone", x.ref()->text()}, {"owner", z / 10}, {"column", z % 5}, {"row", z % 10 >= 5 ? "back" : "front"}};
  const std::string s = jsText(x, r.texts);
  if (x.text() && (s.rfind("name:", 0) == 0 || s.rfind("type:", 0) == 0)) return {{"text", s.substr(5)}};
  const Object* o = x.ref() ? st.find(*x.ref()) : nullptr;
  if (!o) return {{"raw", s}};
  Json out = {
      {"id", json(isSeat(seat) ? refOf(seat, false, x) : x)}, {"kind", kTypes[static_cast<int>(o->type)]}, {"owner", o->owner}};
  const std::string n = called ? *called : name(x, seat);
  if (n == kHidden)
    out["hidden"] = 1;
  else
    out["name"] = n;
  return out;
}
Json Views::place(const Value& where, int owner, int seat) {
  const Record* p = where.record();
  if (!p) return nullptr;
  Json out = {{"at", json(field(*p, w::at))}};
  if (owner >= 0) out["owner"] = owner;
  if (const Value z = field(*p, w::zone); !z.isNull()) out["zone"] = ref(z, seat);
  if (const Value role = field(*p, w::role); truthy(role)) out["role"] = json(role);
  if (truthy(field(*p, w::down))) out["down"] = true;
  return out;
}

Json Views::event(const Event& event, int seat) {
  const Record& e = *event;
  const Value type = field(e, w::type), secret = field(e, w::secret);
  const Json whole = json(Value(e));
  // a secret: the other player reads only that it was made, never what or where
  if (!secret.isNull() && isSeat(seat) && playerOf(secret) != seat) {
    Json out = {{"type", type.is(w::answer) ? "answer" : "unknown"}};
    for (const char* k : {"seq", "cmdN", "parent"})
      if (whole.contains(k)) out[k] = whole[k];
    if (type.is(w::answer))
      for (const char* k : {"player", "secret"})
        if (whole.contains(k)) out[k] = whole[k];
    return out;
  }
  Json out = whole;
  const auto object = [&](const Value& x) { return x.ref() ? st.find(*x.ref()) : nullptr; };
  const auto refs = [&](const Value& l) {
    Json a = Json::array();
    for (const Value& x : *l.list()) a.push_back(ref(x, seat));
    return a;
  };
  if (type.is(w::move)) {
    const Object* o = object(field(e, w::what));
    const int owner = o ? o->owner : -1;
    const std::string moved = movedName(e, seat);
    out["what"] = ref(field(e, w::what), seat, &moved);
    out["from"] = place(field(e, w::from), owner, seat);
    out["to"] = place(field(e, w::to), owner, seat);
    out.erase("mapsEnded");
    if (const Value ended = field(e, w::mapsEnded); ended.list()) {
      Json l = Json::array();
      for (const Value& m : *ended.list()) {
        const Value by = field(*m.record(), w::secret);
        if (by.isNull() || !isSeat(seat) || playerOf(by) == seat)
          l.push_back({{"map", json(field(*m.record(), w::map))}, {"source", ref(field(*m.record(), w::source), seat)}});
      }
      if (!l.empty()) out["mapsEnded"] = std::move(l);
    }
    return out;
  }
  for (const Text k : {w::what, w::source, w::self_, w::card, w::about, w::on, w::insteadOf})
    if (const Value x = field(e, k); !x.isNull() && !x.list() && !x.record() && !x.boolean()) out[r.texts.str(k)] = ref(x, seat);
  if (type.is(w::apSpent)) {
    const Value why = field(e, w::why);
    if (playerOf(why) >= 0) {  // a player's own spell: the spell is the frame the point was spent in
      const Value parent = field(e, w::parent);
      Value spell;
      for (std::size_t i = st.events().size(); !parent.isNull() && i-- > 0;)
        if (same(field(*st.events()[i], w::seq), parent)) {
          spell = field(*st.events()[i], w::what);
          break;
        }
      out["why"] = spell.isNull() ? Json("effect") : ref(spell, seat);
    } else if (object(why)) {
      out["why"] = ref(why, seat);
    }
  } else if (type.is(w::trigger)) {
    const Object* o = object(field(e, w::what));
    const Spell* s = o && o->spell ? r.pool.spell(*o->spell) : nullptr;
    out["does"] = nullptr;
    if (s) {
      const Json* card = r.pool.source(r.texts.str(s->card->id));
      const std::string t = oneLine(s->desc.n ? r.texts.str(s->desc) : text_.spell(*source(s->ref), card).body);
      if (!t.empty()) out["does"] = t;
    }
  } else if (type.is(w::triggerFailed)) {
    const Value given = field(e, w::spell);
    const Spell* s = given.text() ? r.pool.spell(*given.text()) : nullptr;
    out["spellName"] = s && s->name.n ? r.texts.str(s->name) : "trigger " + std::to_string(whole.value("index", 0) + 1);
  } else if (type.is(w::foundNothing)) {
    if (const Value gone = field(e, w::gone); gone.list()) out["gone"] = refs(gone);
    if (const Value at = field(e, w::selfAt); at.record()) out["selfAt"] = place(at, playerOf(field(e, w::selfOwner)), seat);
    const bool own = !isSeat(seat) || same(field(e, w::player), Value(seat));
    out.erase("prompt");
    out.erase("prompt1");
    if (const Value* p = get(e, own ? w::prompt : w::prompt1)) out["prompt"] = json(*p);
  } else if (type.is(w::cancel)) {
    if (const Value l = field(e, w::stack); l.list()) out["stack"] = refs(l);
  } else if (type.is(w::noRoom) || type.is(w::arrivalRefused)) {
    const Card* c = r.pool.card(r.asText(field(e, w::cardId)));
    out["cardName"] = c && c->name.n ? Json(r.texts.str(c->name)) : Json(nullptr);
  } else if (type.is(w::answer)) {
    if (const Value say = field(e, w::say); say.list())
      out["say"] = json((*say.list())[isSeat(seat) ? static_cast<std::size_t>(seat) : 2]);
    if (const Value l = field(e, w::ids); l.list()) out["ids"] = refs(l);
  }
  return out;
}

}  // namespace tpw
