#include "view/view.hpp"

#include <algorithm>
#include <set>

#include "core/hash.hpp"
#include "rules/common.hpp"
#include "state/state_json.hpp"

namespace tpw {
namespace {

const char* rowWord(int z) { return z % 10 >= 5 ? "back" : "front"; }
bool holdsWord(const Value& v, Text t) {
  if (v.is(t)) return true;
  const List* l = v.list();
  return l && std::any_of(l->begin(), l->end(), [&](const Value& x) { return holdsWord(x, t); });
}
Json orNull(Text t, const Texts& texts) { return t.n ? Json(texts.str(t)) : Json(nullptr); }
constexpr const char* kTypes[] = {"card", "summon", "ability", "trigger", "attack"};
constexpr std::size_t kLook = 400;  // how many events back a death is looked for

}  // namespace

Views::Views(Rules& rules)
    : r(rules),
      st(rules.st),
      text_(rules.pool.catalog(), [&rules](const std::string& id) { return rules.pool.source(id); }),
      bare_(rules.pool.catalog(), [](const std::string&) { return nullptr; }) {
  r.wording = this;
}

Value Views::expr(const Value& tree, bool swapped, bool names) {
  const List* key = tree.list();
  auto& cache = words_[!names ? 2 : swapped ? 1 : 0];
  if (key)
    if (const auto it = cache.find(key); it != cache.end()) return it->second.second;
  Value out;
  try {
    const Json j = json(tree);
    const CardText& t = names ? text_ : bare_;
    if (const std::string s = t.expr(swapped ? t.swapped(j) : j); !s.empty()) out = r.texts.of(s);
  } catch (const std::exception&) {  // a draft with holes in it
  }
  if (key) cache.emplace(key, std::pair{tree, out});  // the tree is kept with it, so its address stays its own
  return out;
}

// ---- ids
Json Views::card(const Object& o, bool cloud, int seat) const {
  std::string key = plainText(json(st.config(w::seed))) + ":" + std::to_string(seat) + ":" + o.id.text();
  if (!cloud && o.deckIn && *o.deckIn) key += "#" + std::to_string(*o.deckIn);  // another one each time it goes into a deck
  Json out = {{"id", "h" + hex(fnv(key))}, {"type", cloud ? "summon" : "card"}, {"hidden", true}, {"owner", o.owner}};
  if (cloud) {
    out["cloud"] = true;
    out["place"] = {{"at", "board"}};
    return out;
  }
  Place p;
  p.at = o.place.at;
  p.down = o.place.down;
  out["place"] = json(Value(placeRecord(p)));
  return out;
}
bool Views::clouded(int seat, bool all, Ref x) { return !all && r.mapped(r.live(), w::visibleTo) && !r.sees(seat, x); }

Value Views::refOf(int seat, bool all, const Value& x) {
  const Object* o = x.ref() ? st.find(*x.ref()) : nullptr;
  if (!o) return x;
  const bool cloud = o->type == Type::summon && o->place.at == At::board && clouded(seat, all, o->id);
  if (cloud || (o->type == Type::card && !all && !r.visible(*o, seat)))
    return r.texts.of(card(*o, cloud, seat)["id"].get<std::string>());
  return x;
}
Value Views::real(int seat, const Value& x) {
  if (!x.text() || r.texts.str(*x.text()).rfind('h', 0) != 0) return x;
  const std::string& s = r.texts.str(*x.text());
  for (const Object& o : st.objects()) {
    if (o.type == Type::card && !r.visible(o, seat) && card(o, false, seat)["id"] == s) return o.id;
    if (o.type == Type::summon && card(o, true, seat)["id"] == s) return o.id;
  }
  return x;
}
Json Views::command(const Json& cmd, int seat) {
  Json out = cmd;
  for (const auto& [key, called] : {std::pair("card", "cardName"), std::pair("obj", "objName")}) {
    if (!cmd.is_object() || !cmd.contains(key) || cmd[key].is_null()) continue;
    const Value x = toValue(cmd[key], r.texts), id = refOf(seat, false, x);
    if (x.ref() && st.find(*x.ref()) && same(x, id))
      if (const std::string called_ = label(*x.ref()); !called_.empty()) out[called] = called_;  // it reads the same when it is gone
    out[key] = json(id);
  }
  if (cmd.is_object() && cmd.contains("ids") && cmd["ids"].is_array())
    for (Json& x : out["ids"]) x = json(refOf(seat, false, toValue(x, r.texts)));
  return out;
}
// data with ids in it as this seat may see it
Json Views::scrub(int seat, bool all, const Json& x) {
  if (x.is_string()) {
    const Ref id = Ref::parse(x.get_ref<const std::string&>());
    return id.isObject() && st.find(id) ? idOf(seat, all, id) : x;
  }
  if (!x.is_structured()) return x;
  Json out = x;
  for (Json& y : out) y = scrub(seat, all, y);
  return out;
}

// ---- names and texts
Json Views::nameOf(const Object& o) {
  Ctx c = r.context();
  const Value n = c.call(w::name, {List{o.id}});
  return n.isNull() ? Json(label(o.id)) : json(n);
}
double Views::ask(Text what, Ref x) {
  Ctx c = r.context();
  return num(c.call(what, {Value::of(x)}));
}
const Json* Views::source(Text ref) const {
  const Spell* s = r.pool.spell(ref);
  const Json* c = s ? r.pool.source(r.texts.str(s->card->id)) : nullptr;
  if (!c) return nullptr;
  if (s->kind == SpellKind::default_) return &c->at("defaultSpell");
  const char* lists[] = {"activate", "trigger", "passive"};
  const std::string& name = r.texts.str(ref);
  return &c->at(lists[static_cast<int>(s->kind)]).at(std::stoul(name.substr(name.rfind(':') + 1)));
}
std::string Views::spellText(Text ref) {
  return text_.spell(*source(ref), r.pool.source(r.texts.str(r.pool.spell(ref)->card->id))).text;
}
Json Views::boxes(Text ref) {
  const Json* s = source(ref);
  if (!s) return Json::array();
  const auto it = boxes_.find(ref.n);
  if (it != boxes_.end()) return it->second;
  return boxes_[ref.n] = text_.spellBoxes(*s, r.pool.source(r.texts.str(r.pool.spell(ref)->card->id)));
}
std::vector<Text> Views::spellsNow(Ref h) {
  std::vector<Text> out;
  for (const SpellKind k : {SpellKind::activate, SpellKind::trigger, SpellKind::passive})
    for (const SpellNow& s : r.spellsOf(h, k)) out.push_back(s.spell->ref);
  return out;
}
bool Views::spellsChanged(Ref x) {
  for (const Status& s : *r.statusesOf(x))
    if (s.kind == StatusKind::map && s.map->name == w::spellsOf) return true;
  return r.isGranted(x);
}
std::string Views::changedText(const Object& o) {
  std::string out = label(o.id) + "\nIts spells were changed. It has now:";
  const auto refs = spellsNow(o.id);
  for (const Text t : refs) out += "\n" + spellText(t);
  return refs.empty() ? out + "\nno spells" : out;
}
// an ability from under a cloud seems to come from what made the cloud
std::string Views::cloudSource(const Object& source, int seat) {
  const int p = r.controllerOf(source.id);
  for (int z = 0; z < 20; ++z) {
    const Ref m = st.zone(z).main;
    if (!m || r.controllerOf(m) != p || clouded(seat, false, m)) continue;
    for (const SpellNow& s : r.spellsOf(m, SpellKind::passive))
      if (std::any_of(s.spell->effect.begin(), s.spell->effect.end(), [](const Value& t) { return holdsWord(t, w::visibleTo); }))
        return label(m);
  }
  return "Cloud";
}

// ---- what lies on things
Json Views::statuses(int seat, bool all, const std::vector<Status>& list) {
  Json out = Json::array();
  for (const Status& s : list) {
    const Secret* x = r.secretOf(s);
    if (!all && x && x->open && x->by != seat) continue;
    out.push_back(scrub(seat, all, statusJson(s, r.texts)));
  }
  return out;
}
bool Views::sourceHidden(int seat, bool all, const Value& x) {
  const Object* o = x.ref() ? st.find(*x.ref()) : nullptr;
  if (!o) return false;
  if (o->type == Type::summon && o->place.at == At::board) return clouded(seat, all, o->id);
  return o->type == Type::card && !all && !r.visible(*o, seat);
}
// the maps that change something, newest first; after: its power or max HP once that map is counted
Json Views::maps(int seat, bool all, Ref x) {
  Json out = Json::array();
  const std::vector<Rules::MapRecord> records = r.maps();
  for (auto m = records.rbegin(); m != records.rend(); ++m) {
    const bool power = m->name == w::power, stat = power || m->name == w::maxHp;
    if (stat && !r.hasStat(x, power)) continue;
    if (!includes(m->held(), Value::of(x))) continue;
    if (!all && m->secret) {
      Status s;
      s.secret = m->secret;
      if (const Secret* k = r.secretOf(s); k && k->open && k->by != seat) continue;
    }
    Json after;
    if (stat) {
      Ctx c = r.context(-1, m->after);
      after = num(c.call(m->name, {List{Value::of(x)}}));
    }
    Json j = {{"seq", m->seq}, {"kind", m->passive ? "passive" : "status"}, {"map", r.texts.str(m->name)}, {"after", after}};
    if (sourceHidden(seat, all, m->source)) {  // only which function it maps
      j["hidden"] = true;
      out.push_back(std::move(j));
      continue;
    }
    const Object* o = m->source.ref() ? st.find(*m->source.ref()) : nullptr;
    j["source"] = json(refOf(seat, all, m->source));
    j["sourceName"] = !o ? Json(nullptr) : o->printed ? nameOf(*o) : Json(label(o->id));
    j["spell"] = json(m->spell);
    j["desc"] = json(m->desc);
    j["until"] = json(m->until);
    j["text"] = json(expr(m->tree, false, true));
    out.push_back(std::move(j));
  }
  return out;
}
// the secrets nobody used yet. Where one is, only its maker reads; the other: what it may be on, less what is ruled out by now (a
// zone something entered, a card played, without it being used)
Json Views::secrets(int seat, bool all) {
  Json out = Json::array();
  if (!st.secrets()) return out;
  for (const Secret& s : *st.secrets()) {
    if (!s.open) continue;
    const bool mine = all || seat == s.by;
    List over;
    if (!mine)
      for (std::size_t i = st.events().size(); i-- > 0;) {
        const Record& e = *st.events()[i];
        if (num(field(e, w::seq)) <= s.seq) break;
        if (!field(e, w::type).is(w::move)) continue;
        const bool board = wasAt(e, w::to, w::board);
        if (board) {
          const Value to = field(*field(e, w::to).record(), w::zone);
          if (!same(to, field(*field(e, w::from).record(), w::zone)) && !clouded(seat, false, *to.ref())) over.push_back(to);
        }
        if (board || (wasAt(e, w::to, w::stack) && field(e, w::as).is(w::cast))) over.push_back(field(e, w::what));
      }
    Json cands = Json::array();
    if (!mine)
      for (const Ref c : s.cands)
        if (!includes(over, Value::of(c))) cands.push_back(idOf(seat, all, c));
    out.push_back({{"id", s.id},
                   {"by", s.by},
                   {"name", json(textOr(s.name))},
                   {"on", mine ? idOf(seat, all, s.on) : Json(nullptr)},
                   {"cands", std::move(cands)}});
  }
  return out;
}
Json Views::targets(int seat, bool all, const Object& o) {
  Json out = Json::array();
  if (o.stackInfo && o.stackInfo->decl)
    for (const Value& l : *o.stackInfo->decl->list()) {
      Json ids = Json::array();
      for (const Value& x : asSet(l)) ids.push_back(json(refOf(seat, all, x)));
      out.push_back(std::move(ids));
    }
  return out;
}
// what set a trigger off, named as this seat saw the move: [{id, name}]
Json Views::setOffBy(int seat, const Value& by) {
  const Record* b = by.record();
  const Value ids = b ? field(*b, w::ids) : Value();
  if (!ids.list()) return nullptr;
  const Value e = field(*b, w::ev);
  Json out = Json::array();
  for (const Value& x : *ids.list())
    out.push_back(
        {{"id", json(x)},
         {"name", e.record() && field(*e.record(), w::type).is(w::move) ? movedName(*e.record(), seat) : name(x, seat)}});
  return out;
}
Json Views::abilities(Ref h) {
  Json out = Json::array();
  for (const SpellNow& s : r.spellsOf(h, SpellKind::activate)) {
    Json j = {{"name", r.texts.str(s.spell->name)}};
    if (s.spell->speed.n) j["speed"] = r.texts.str(s.spell->speed);
    if (h.kind() == Ref::Kind::player) j["role"] = orNull(s.spell->role, r.texts);
    out.push_back(std::move(j));
  }
  return out;
}

// ---- how a card got into a GY, for the client's animations
std::string Views::cameFrom(Ref id) const {
  const auto& ev = st.events();
  for (std::size_t i = ev.size(), stop = ev.size() > kLook ? ev.size() - kLook : 0; i-- > stop;)
    if (field(*ev[i], w::type).is(w::move) && same(field(*ev[i], w::what), Value(id)))
      return r.texts.str(*field(*field(*ev[i], w::from).record(), w::at).text());
  return "";
}
std::string Views::diedHow(Ref id) const {
  const auto& ev = st.events();
  const std::size_t stop = ev.size() > kLook ? ev.size() - kLook : 0;
  bool dead = false;
  for (std::size_t i = ev.size(); i-- > stop;) {
    const Record& e = *ev[i];
    const bool move = field(e, w::type).is(w::move);
    if ((!move && !field(e, w::type).is(w::damage)) || !same(field(e, w::what), Value(id))) continue;
    if (dead) {
      if (!move) return includes(asSet(field(e, w::flags)), w::combat) ? "combat" : "spell";
      if (wasAt(e, w::to, w::board)) return "plain";
      continue;
    }
    if (!move) continue;
    if (!wasAt(e, w::from, w::board) || !wasAt(e, w::to, w::gy)) return "";
    if (!field(e, w::as).is(w::dies)) return "plain";
    dead = true;
  }
  return dead ? "plain" : "";
}

// ---- one object
Json Views::object(const Seen& v, const Object& o) {
  Json out = plainObject(v, o);
  if (out.contains("hidden")) return out;
  out["maps"] = maps(v.seat, v.all, o.id);
  Json base = nullptr;  // before any map
  Ctx c = r.context(-1, r.base());
  if (r.hasStat(o.id, true)) base["power"] = num(c.call(w::power, {List{o.id}}));
  if (r.hasStat(o.id, false)) base["maxHp"] = num(c.call(w::maxHp, {List{o.id}}));
  out["base"] = std::move(base);
  return out;
}
Json Views::plainObject(const Seen& v, const Object& o) {
  if (o.type != Type::card && o.type != Type::summon) return stackObject(v, o);
  const bool summon = o.type == Type::summon;
  if (!summon && !v.all && !r.visible(o, v.seat)) return card(o, false, v.seat);
  if (summon && o.place.at == At::board && clouded(v.seat, v.all, o.id)) return card(o, true, v.seat);
  const Text cardId = summon ? *o.sourceCard : *o.cardId;
  const std::string& id = r.texts.str(cardId);
  const Json* c = r.pool.source(id);
  Json types = Json::array();
  for (const Text t : o.printed->types) types.push_back(r.texts.str(t));
  Json out = {{"id", o.id.text()},
              {"type", kTypes[static_cast<int>(o.type)]},
              {"owner", o.owner},
              {"controller", r.controllerOf(o.id)},
              {"cardId", id},
              {"name", nameOf(o)},
              {"types", std::move(types)},
              {"art", r.texts.str(o.printed->art)},
              {"place", json(Value(placeRecord(o.place)))},
              {"statuses", statuses(v.seat, v.all, o.statuses)},
              {"abilities", abilities(o.id)}};
  const auto number = [](const Maybe<double>& n) { return n ? Json(*n) : Json(nullptr); };
  if (summon) {
    const bool main = Rules::isMain(&o);
    out["kind"] = json(textOr(o.printed->kind));
    out["frame"] = json(textOr(o.printed->frame));
    out["lesser"] = *o.lesser;
    out["printed"] = {{"power", number(o.printed->power)}, {"hp", number(o.printed->hp)}};
    out["suppressed"] = !main;
    out["power"] = main && *o.printed->kind == w::unit ? Json(ask(w::power, o.id)) : Json(nullptr);
    out["hp"] = main ? Json(ask(w::hp, o.id)) : Json(nullptr);
    if (spellsChanged(o.id)) {
      out["text"] = changedText(o);
      Json l = Json::array();
      for (const Text s : spellsNow(o.id))
        for (Json& b : boxes(s)) l.push_back(std::move(b));
      out["boxes"] = std::move(l);
    } else {
      out["text"] = c ? Json(text_.card(*c)) : Json(nullptr);
    }
    return out;
  }
  const Card& k = *r.pool.card(cardId);
  out["frame"] = json(textOr(o.printed->frame));
  out["text"] = c ? Json(text_.card(*c)) : Json(nullptr);
  out["spellHp"] = k.spellHp;
  out["speed"] = k.defaultSpell ? orNull(k.defaultSpell->speed, r.texts) : Json(nullptr);
  if (!(k.frame == w::spell)) {
    Json p = Json::object();
    if (k.frame == w::summonEnchantment)
      p["power"] = nullptr;
    else if (c->contains("summonPower"))
      p["power"] = (*c)["summonPower"];
    if (c->contains("summonHp")) p["hp"] = (*c)["summonHp"];
    out["printed"] = std::move(p);
  }
  if (o.place.at == At::stack) {
    out["stackHp"] = ask(w::stackHp, o.id);
    out["targets"] = targets(v.seat, v.all, o);
  }
  if (o.place.at == At::gy) {
    if (const std::string d = diedHow(o.id); !d.empty()) out["died"] = d;
    if (const std::string f = cameFrom(o.id); !f.empty()) out["from"] = f;
  }
  return out;
}
// an ability, a trigger or an attack. The stack is public: one used from a hand or a deck says which card it is of
Json Views::stackObject(const Seen& v, const Object& o) {
  const Object* src = st.find(*o.source);
  const bool player = o.source->kind() == Ref::Kind::player, zone = o.source->kind() == Ref::Kind::zone,
             cloud = src && src->type == Type::summon && src->place.at == At::board && clouded(v.seat, v.all, src->id),
             shown = player || zone || (src && !cloud);
  Json out = {{"id", o.id.text()},
              {"type", kTypes[static_cast<int>(o.type)]},
              {"owner", o.owner},
              {"controller", o.controller},
              {"source", src || player || zone ? idOf(v.seat, v.all, *o.source) : Json(nullptr)},
              {"index", o.index ? Json(*o.index) : Json(nullptr)},
              {"place", json(Value(placeRecord(o.place)))}};
  if (o.copy) out["copy"] = r.texts.str(*o.copy);
  const Spell* s = o.spell ? r.pool.spell(*o.spell) : nullptr;
  if (player || zone) {
    std::string from = zone ? name(Value::of(*o.source), v.seat) : o.source->number() == v.seat ? "You" : "Your foe";
    if (from[0] >= 'a' && from[0] <= 'z') from[0] = static_cast<char>(from[0] - 'a' + 'A');
    out["name"] = from + ": " + (s && s->name.n ? r.texts.str(s->name) : kTypes[static_cast<int>(o.type)]);
  } else {
    out["name"] = shown ? nameOf(*src) : cloud ? Json(cloudSource(*src, v.seat)) : Json("Hidden card");
  }
  if (o.type == Type::attack) {
    out["zone"] = o.stackInfo && o.stackInfo->zone ? Json(o.stackInfo->zone->text()) : Json(nullptr);
    return out;
  }
  out["text"] = shown && s ? Json(spellText(s->ref)) : Json(nullptr);
  out["role"] = o.role && o.role->n ? Json(r.texts.str(*o.role)) : Json(nullptr);
  out["boxes"] = shown && s ? boxes(s->ref) : Json::array();
  out["stackHp"] = Rules::noStackHp(o) ? Json(nullptr) : Json(ask(w::stackHp, o.id));
  out["targets"] = targets(v.seat, v.all, o);
  out["by"] = Json::array();
  if (const Event e = o.type == Type::trigger && o.stackInfo ? o.stackInfo->event : nullptr)
    if (const Value what = field(*e, w::what); what.ref() && st.find(*what.ref()))
      out["by"] = scrub(v.seat, v.all, setOffBy(v.seat, Record{{w::ids, List{what}}, {w::ev, *e}}));
  return out;
}

// ---- the whole view
Json Views::see(int seat, bool all) {
  Json out;
  // a question in the middle of a resolution: the board as it is at the question
  if (r.atQuestion(true, [&] { out = seeNow(seat, all); })) {
    out["resolving"] = true;
    return out;
  }
  return seeNow(seat, all);
}
std::string Views::add(Seen& v, Ref id) {
  const Object* o = st.find(id);
  if (!o) return id.text();
  Json j = object(v, *o);
  std::string key = j["id"].get<std::string>();
  v.objs[key] = std::move(j);
  return key;
}
// the deck cards of a list sorted by name, everything else where it is: nobody knows the order of a deck
List Views::byName(const List& ids) {
  const auto inDeck = [&](const Value& x) {
    const Object* o = x.ref() ? st.find(*x.ref()) : nullptr;
    return o && o->type == Type::card && o->place.at == At::deck;
  };
  std::vector<std::tuple<std::string, std::string, Value>> sorted;
  const std::string seed = plainText(json(st.config(w::seed)));
  for (const Value& x : ids)
    if (inDeck(x)) sorted.emplace_back(label(*x.ref()), hex(fnv(seed + ":name:" + x.ref()->text())), x);
  std::stable_sort(sorted.begin(), sorted.end(), [](const auto& a, const auto& b) {
    return std::tie(std::get<0>(a), std::get<1>(a)) < std::tie(std::get<0>(b), std::get<1>(b));
  });
  List out;
  std::size_t i = 0;
  for (const Value& x : ids) out.push_back(inDeck(x) ? std::get<2>(sorted[i++]) : x);
  return out;
}
// the deck cards this seat knows: with their place from the top when they were shown to it, else by name
Json Views::known(Seen& v, int p) {
  Json out = Json::array();
  List loose;
  const std::vector<Ref> deck = st.pile(At::deck, p);
  for (std::size_t i = 0; i < deck.size(); ++i) {
    const Object& o = st.object(deck[i]);
    if (!r.visible(o, v.seat)) continue;
    const bool shown = std::any_of(o.statuses.begin(), o.statuses.end(), [&](const Status& s) {
      return s.kind == StatusKind::revealed && std::find(s.to.begin(), s.to.end(), v.seat) != s.to.end();
    });
    if (shown)
      out.push_back({{"id", add(v, o.id)}, {"pos", i + 1}});
    else
      loose.push_back(o.id);
  }
  for (const Value& x : byName(loose)) out.push_back({{"id", add(v, *x.ref())}, {"pos", nullptr}});
  return out;
}
Json Views::zone(Seen& v, int z) {
  const Ref id = Ref::zone(z);
  Json out = {{"key", id.text()}, {"owner", z / 10}, {"row", rowWord(z)}, {"column", z % 5}};
  if (clouded(v.seat, v.all, id)) {
    out.update({{"cloud", true}, {"main", nullptr}, {"supports", Json::array()}, {"statuses", Json::array()}, {"spells", 0}});
    return out;
  }
  const Zone here = st.zone(z);
  out["main"] = here.main ? Json(add(v, here.main)) : Json(nullptr);
  out["supports"] = Json::array();
  for (const Ref s : here.supports) out["supports"].push_back(add(v, s));
  out["statuses"] = statuses(v.seat, v.all, here.statuses);
  out["maps"] = maps(v.seat, v.all, id);
  const double most = ask(w::maxHp, id);
  out["hp"] = most > 0 ? Json{{"now", ask(w::hp, id)}, {"max", most}} : Json(nullptr);
  out["spells"] = 0;
  Ctx c = r.context();
  out["usable"] = truthy(c.call(w::canUseZone, {id}));
  out["covered"] = clouded(1 - v.seat, false, id);  // hidden from the other seat only
  return out;
}
Json Views::player(int seat, bool all, int p) {
  const auto count = [&](At at) { return st.pile(at, p).size(); };
  const Ref id = Ref::player(p);
  Json out = {{"life", r.life(p)},
              {"startLife", r.startLife(p)},
              {"ap", st.actionPoints() ? r.unspentAP(p) : 0},
              {"counts",
               {{"hand", count(At::hand)},
                {"deck", count(At::deck)},
                {"extra", count(At::extra)},
                {"gy", count(At::gy)},
                {"exile", count(At::exile)}}},
              {"stops", nullptr},
              {"statuses", statuses(seat, all, st.player(p).statuses)},
              {"maps", maps(seat, all, id)},
              {"avatar", nullptr},
              {"abilities", abilities(id)},
              {"boxes", Json::array()}};
  if ((all || p == seat) && st.game().stops) out["stops"] = json((*st.game().stops->list())[static_cast<std::size_t>(p)]);
  if (const Value avatars = st.config(w::avatars); avatars.list() && avatars.list()->size() == 2) {
    const Text a = r.asText((*avatars.list())[static_cast<std::size_t>(p)]);
    const Card* c = r.pool.card(a);
    out["avatar"] = {{"cardId", r.texts.str(a)}, {"name", c ? r.texts.str(c->name) : ""}};
    for (const Text s : spellsNow(id))
      for (Json& b : boxes(s)) out["boxes"].push_back(std::move(b));
  }
  return out;
}
// what a question is about, with the texts of the triggers it names
Json Views::about(const Choice& c, int seat) {
  if (!c.about) return nullptr;
  Json out = json(*c.about);
  const Record& a = *c.about->record();
  const auto put = [&](Json& t, const Record& from) {
    if (t.contains("by")) t["by"] = setOffBy(seat, field(from, w::by));
    const Text s = *field(from, w::spell).text();
    t["text"] = r.pool.spell(s) ? spellText(s) : "";
    t["boxes"] = boxes(s);
  };
  if (const Value t = field(a, w::trigger); t.record()) put(out["trigger"], *t.record());
  if (const Value l = field(a, w::triggers); l.list())
    for (std::size_t i = 0; i < l.list()->size(); ++i) put(out["triggers"][i], *(*l.list())[i].record());
  return out;
}

Json Views::seeNow(int seat, bool all) {
  Seen v{seat, all, Json::object()};
  const auto pile = [&](At at) {
    Json both = Json::array();
    for (int p = 0; p < 2; ++p) {
      Json l = Json::array();
      for (const Ref id : std::vector<Ref>(st.pile(at, p))) l.push_back(add(v, id));
      both.push_back(std::move(l));
    }
    return both;
  };
  Json out = {{"seat", seat}, {"avatarTurn", true}, {"choice", nullptr}};
  out["secrets"] = secrets(seat, all);
  if (st.turn()) {
    const Turn& t = *st.turn();
    const auto number = [](const Maybe<int>& n) { return n ? Json(*n) : Json(nullptr); };
    out["turn"] = {{"n", t.n},
                   {"player", number(t.player)},
                   {"step", json(textOr(t.step))},
                   {"priority", number(t.priority)},
                   {"window", nullptr}};
    if (t.windowKind) out["turn"]["window"] = {{"kind", r.texts.str(*t.windowKind)}, {"stage", r.texts.str(*t.windowStage)}};
  } else {
    out["turn"] = {{"window", nullptr}};
  }
  out["order"] = Json::array();
  for (const auto& [n, p] : r.turnOrder(8)) out["order"].push_back({{"turn", n}, {"player", p}});
  out["result"] = st.game().result ? json(*st.game().result) : Json(nullptr);
  out["players"] = {player(seat, all, 0), player(seat, all, 1)};
  out["piles"] = {{"hand", pile(At::hand)}, {"extra", pile(At::extra)}, {"gy", pile(At::gy)}, {"exile", pile(At::exile)}};
  Json k0 = known(v, 0), k1 = known(v, 1);
  out["known"] = {std::move(k0), std::move(k1)};
  if (all) out["piles"]["deck"] = pile(At::deck);
  for (int z = 0; z < 20; ++z) out["zones"][Ref::zone(z).text()] = zone(v, z);
  out["stack"] = Json::array();
  for (const Ref id : std::vector<Ref>(st.stack())) out["stack"].push_back(add(v, id));
  // the latest arrivals canArrive refused, and whose map did it
  out["refused"] = Json::array();
  if (st.game().refusals)
    for (const Value& x : *st.game().refusals->list()) {
      const Record& e = *x.record();
      const Card* c = r.pool.card(r.asText(field(e, w::cardId)));
      const Value source = field(e, w::source);
      out["refused"].push_back({{"seq", json(field(e, w::seq))},
                                {"player", json(field(e, w::player))},
                                {"name", c ? r.texts.str(c->name) : ""},
                                {"source", source.ref() && st.find(*source.ref()) ? Json(add(v, *source.ref())) : json(source)},
                                {"spell", json(field(e, w::spell))}});
    }
  if (st.choice()) {
    const Choice c = *st.choice();
    if (all || c.player == seat) {
      // the chooser sees the cards they choose from, under the ids this seat may use; a face down one stays unknown
      const auto peek = [&](const Value& x) -> Json {
        const Json id = json(refOf(seat, all, x));
        const Object* o = x.ref() ? st.find(*x.ref()) : nullptr;
        if (o && o->type == Type::card && !(o->place.down && o->owner != seat)) {
          const std::string& key = id.get_ref<const std::string&>();
          if (!v.objs.contains(key) || v.objs[key].contains("hidden")) {
            Json full = object(Seen{seat, true, {}}, *o);
            full["id"] = key;
            v.objs[key] = std::move(full);
          }
        }
        return id;
      };
      Json words = about(c, seat);
      if (c.about) {
        const Record& a = *c.about->record();
        if (const Value t = field(a, w::trigger); t.record()) peek(field(*t.record(), w::self_));
        if (const Value l = field(a, w::triggers); l.list())
          for (const Value& t : *l.list()) peek(field(*t.record(), w::self_));
      }
      Json options = Json::array(), shown = Json::array();
      const bool arrange = c.about && field(*c.about->record(), w::kind).is(w::arrange);
      for (const Value& x : arrange ? *c.options.list() : byName(*c.options.list())) options.push_back(peek(x));
      if (c.shown)
        for (const Value& x : *c.shown->list()) shown.push_back(peek(x));
      out["choice"] = {{"player", c.player},
                       {"min", c.min},
                       {"n", c.n},
                       {"cancel", r.canCancel()},
                       {"cancelName", r.canCancel() ? json(r.cancelName()) : Json(nullptr)},
                       {"back", r.canBack()},
                       {"options", std::move(options)},
                       {"about", scrub(seat, all, words)},
                       {"shown", std::move(shown)}};
    } else {
      out["choice"] = {{"player", c.player}, {"waiting", true}};
    }
  }
  // the texts of the cards seen, once per card
  out["cards"] = Json::object();
  for (const auto& [key, o] : v.objs.items()) {
    if (!o.contains("cardId")) continue;
    const std::string id = o["cardId"].get<std::string>();
    if (out["cards"].contains(id)) continue;
    const Text t = r.texts.of(id);
    auto it = cards_.find(t.n);
    if (it == cards_.end()) {
      const Json* c = r.pool.source(id);
      it = cards_.emplace(t.n, c ? Json{{"typeLine", text_.typeLine(*c)}, {"boxes", text_.boxes(*c)}} : Json(nullptr)).first;
    }
    if (!it->second.is_null()) out["cards"][id] = it->second;
  }
  for (auto& [key, j] : v.objs.items()) {
    const Object* o = st.find(Ref::parse(key));
    if (!o) continue;
    const Json t = track(seat, *o);
    if (t.is_null()) continue;
    if (!t["marks"].is_null()) j["track"] = t["marks"];
    if (t.contains("ready")) j["ready"] = t["ready"];
    if (t.contains("noRoom") && !t["noRoom"].is_null()) j["noRoom"] = t["noRoom"];
  }
  out["objs"] = std::move(v.objs);
  return out;
}

// ---- what the seat could do with its own cards and summons: for each box null, or {if: the condition as it sees it, cost: can
// it be paid now}. Tried where the spell would be used, and undone
namespace {
struct Always : Chooser {  // a question while paying: the first options
  List ask(const Question& q) override {
    List out = q.options;
    if (std::ssize(out) > q.n) out.resize(static_cast<std::size_t>(q.n));
    return out;
  }
};
}  // namespace

Json Views::spellMark(int seat, const Object& o, const Spell& s) {
  if (s.cond.isNull() && s.cost.empty()) return nullptr;
  const bool cast = s.kind == SpellKind::default_, card = o.type == Type::card;
  if (cast ? !card || o.place.at != At::hand : false) return nullptr;
  if (!cast) {
    const Text at = Rules::where(o.place);
    if (!at.n || !(s.in.empty() ? at == (card ? w::hand : w::board) : s.worksIn(at))) return nullptr;
  }
  Wording* const words = std::exchange(r.wording, nullptr);
  struct Back {
    Rules& r;
    Wording* w;
    ~Back() { r.wording = w; }
  } const back{r, words};
  const Ref id = o.id;
  Always first;
  Trial trial(st);
  const auto run = [&] {
    Ctx c = r.context(seat);
    c.self = id;
    c.chooser = &first;
    if (card) {
      c.run->cardId = *st.object(id).cardId;
      c.run->cardOwner = st.object(id).owner;
    }
    return c;
  };
  if (cast) {
    Ctx c = run();
    if (!r.move(c, id, w::stack, w::rule, {{w::as, w::cast}}) || st.object(id).place.at != At::stack) return nullptr;
  }
  Json m = Json::object();
  if (!s.cond.isNull()) m["if"] = r.judge(s.cond, run(), seat);
  if (!s.cost.empty()) {
    try {
      m["cost"] = std::all_of(s.cost.begin(), s.cost.end(), [&](const Value& t) { return truthy(r.run(t, run())); });
    } catch (const std::exception&) {
      m["cost"] = nullptr;
    }
  }
  return m;
}
// a unit or enchantment that would find no free zone in its row now: which row. Only a plain summon whose cost frees no zone
Json Views::noRoom(int seat, const Object& o, const Card& c) {
  const Spell* s = c.defaultSpell.get();
  if (!s || (o.place.at != At::hand && o.place.at != At::extra)) return nullptr;
  const List* node = nullptr;
  for (const Value& t : s->effect)
    if (const List* l = t.list(); !node && l && !l->empty() && ((*l)[0].is(w::summonUnit) || (*l)[0].is(w::summonEnchantment)))
      node = l;
  const auto frees = [](const Value& t) { return holdsWord(t, w::summons) || holdsWord(t, w::pickMaterials); };
  if (!node || (node->size() > 1 && !(*node)[1].isNull()) ||
      (node->size() > 2 && truthy((*node)[2]) && !(*node)[2].is(w::main)) || std::any_of(s->cost.begin(), s->cost.end(), frees) ||
      std::any_of(s->params.begin(), s->params.end(), [&](const Param& p) { return frees(p.value) || frees(p.name); }))
    return nullptr;
  Ctx in = r.context(seat);
  const Value row = in.call(w::rowFor, {(*node)[0].is(w::summonEnchantment) ? w::enchantment : w::unit});
  for (int z = seat * 10; z < seat * 10 + 10; ++z)
    if (row.is(rowOf(z)) && !st.zone(z).main && truthy(in.call(w::canUseZone, {Ref::zone(z)}))) return nullptr;
  return json(row);
}
Json Views::track(int seat, const Object& o) {
  const bool isCard = o.type == Type::card, summon = o.type == Type::summon;
  const At at = o.place.at;
  if (isCard ? o.owner != seat || (at != At::hand && at != At::extra && at != At::gy && at != At::exile)
             : !summon || at != At::board)
    return nullptr;
  if (summon && r.controllerOf(o.id) != seat) return nullptr;
  const Card* c = r.pool.card(isCard ? *o.cardId : *o.sourceCard);
  if (!c) return nullptr;
  const Object now = o;  // what is tried changes the object and puts it back
  std::vector<Json> marks;
  if (summon && spellsChanged(o.id)) {
    for (const Text s : spellsNow(now.id)) marks.push_back(spellMark(seat, now, *r.pool.spell(s)));
  } else {
    if (c->frame == w::extraDeckUnit && c->hasSummonRule) {  // the summon rule: a condition box and a materials box
      if (!c->summonCondition.isNull()) {
        Json m = nullptr;
        if (at == At::extra) {
          Ctx in = r.context(seat);
          in.self = now.id;
          in.run->cardId = c->id;
          in.run->cardOwner = now.owner;
          m = {{"if", r.judge(c->summonCondition, in, seat)}};
        }
        marks.push_back(std::move(m));
      }
      if (!c->materials.empty()) marks.emplace_back(nullptr);
    }
    if (!c->token && c->defaultSpell && !c->defaultSpell->effect.empty()) marks.push_back(spellMark(seat, now, *c->defaultSpell));
    for (const auto& l : c->spells)
      for (const auto& s : l) marks.push_back(spellMark(seat, now, *s));
  }
  Json out = {{"marks", nullptr}};
  if (std::any_of(marks.begin(), marks.end(), [](const Json& m) { return !m.is_null(); })) out["marks"] = marks;
  if (!isCard) return out;
  out["noRoom"] = noRoom(seat, now, *c);
  if (at == At::extra) {  // lit in its pile when its condition holds (its materials are not counted)
    if (!c->hasSummonRule || c->summonCondition.isNull())
      out["ready"] = true;
    else
      out["ready"] = marks[0].is_null() || marks[0]["if"].is_null() ? Json(nullptr) : marks[0]["if"]["ok"];
  }
  return out;
}

// ---- the commands a player could send now
Json Views::actions(int p) {
  Json out = Json::array();
  if (r.over() || st.choice()) return out;
  const auto offer = [&](const Record& cmd) {
    if (!r.why(p, cmd).n) out.push_back(json(Value(cmd)));
  };
  offer({{w::t, w::pass}});
  offer({{w::t, w::draw}});
  for (const Ref id : std::vector<Ref>(st.pile(At::hand, p))) offer({{w::t, w::cast}, {w::card, id}});
  std::vector<Ref> all;
  for (const Object& o : st.objects()) all.push_back(o.id);
  for (const Ref id : all) {  // casts from another place its spell names
    const Object& o = st.object(id);
    const Card* c = o.type == Type::card && o.owner == p && o.place.at != At::hand ? r.cardOf(o) : nullptr;
    const Text at = field(placeRecord(o.place), w::at).text() ? *field(placeRecord(o.place), w::at).text() : Text{};
    if (c && c->defaultSpell && c->defaultSpell->worksIn(at)) offer({{w::t, w::cast}, {w::card, id}});
  }
  for (const Ref id : all) {
    const Object& o = st.object(id);
    if ((o.type != Type::card && o.type != Type::summon) || o.place.at == At::none || (o.place.at == At::deck && !o.fromDeck))
      continue;
    if (o.type == Type::card && o.owner != p) continue;
    const bool attacks = o.type == Type::summon && o.place.at == At::board;
    const int n = static_cast<int>(r.spellsOf(id, SpellKind::activate).size());
    for (int i = 0; i < n; ++i) offer({{w::t, w::activate}, {w::obj, id}, {w::i, i}});
    if (attacks) offer({{w::t, w::attack}, {w::obj, id}});
  }
  const int n = static_cast<int>(r.spellsOf(Ref::player(p), SpellKind::activate).size());
  for (int i = 0; i < n; ++i) offer({{w::t, w::activate}, {w::obj, w::player}, {w::i, i}});
  return out;
}

}  // namespace tpw
