#include "state/state_json.hpp"

#include <array>
#include <stdexcept>
#include <string_view>

#include "core/hash.hpp"

namespace tpw {
namespace {

// ---- the words of the enums
constexpr std::array<std::string_view, 8> kAt = {"none", "board", "stack", "hand", "deck", "extra", "gy", "exile"};
constexpr std::array<std::string_view, 3> kRole = {"", "main", "support"};
constexpr std::array<std::string_view, 5> kType = {"card", "summon", "ability", "trigger", "attack"};
constexpr std::array<std::string_view, 8> kStatus = {"map",  "damage",   "counter",     "life",
                                                     "paid", "revealed", "stackDamage", "bonus"};
template <class E, std::size_t N>
E word(const std::array<std::string_view, N>& words, const std::string& s) {
  for (std::size_t i = 0; i < N; ++i)
    if (words[i] == s) return static_cast<E>(i);
  throw std::runtime_error("unknown word \"" + s + "\"");
}
template <class E, std::size_t N>
std::string word(const std::array<std::string_view, N>& words, E e) {
  return std::string(words[static_cast<std::size_t>(e)]);
}

// ---- writing
struct Writer {
  const Texts& texts;

  Json out(bool b) const { return b; }
  Json out(int i) const { return i; }
  Json out(double d) const { return d; }
  Json out(Text t) const { return texts.str(t); }
  Json out(Ref r) const { return toJson(Value(r), texts); }
  Json out(const Value& v) const { return toJson(v, texts); }
  Json out(const Place& p) const {
    Json j = {{"at", word(kAt, p.at)}};
    if (p.zone) j["zone"] = out(p.zone);
    if (p.role != Role::none) j["role"] = word(kRole, p.role);
    if (p.down) j["down"] = true;
    return j;
  }
  Json out(const Event& e) const {
    Json j = Json::object();
    for (const auto& [k, x] : *e) j[texts.str(k)] = out(x);
    return j;
  }
  template <class T>
  Json out(const std::vector<T>& l) const {
    Json j = Json::array();
    for (const T& x : l) j.push_back(out(x));
    return j;
  }
  template <class T>
  void put(Json& j, const char* key, const Maybe<T>& m) const {
    if (m.is == Maybe<T>::Is::null) j[key] = nullptr;
    if (m) j[key] = out(*m);
  }

  Json out(const Status& s) const {
    Json j = {{"kind", word(kStatus, s.kind)}, {"seq", s.seq}};
    put(j, "amount", s.amount);
    put(j, "until", s.until);
    put(j, "source", s.source);
    put(j, "player", s.player);
    put(j, "orig", s.orig);
    put(j, "name", s.name);
    put(j, "secret", s.secret);
    if (s.flags) j["flags"] = out(*s.flags);
    if (s.kind == StatusKind::revealed) j["to"] = out(s.to);
    if (s.map) {
      j["name"] = out(s.map->name);
      j["to"] = out(s.map->to);
      j["params"] = out(s.map->params);
      put(j, "controller", s.map->controller);
      put(j, "spell", s.map->spell);
      put(j, "desc", s.map->desc);
      if (s.map->keep) j["keep"] = true;
    }
    return j;
  }
  Json out(const Printed& p) const {
    Json j = {{"name", out(p.name)}, {"types", out(p.types)}, {"art", out(p.art)}};
    put(j, "frame", p.frame);
    put(j, "kind", p.kind);
    put(j, "power", p.power);
    put(j, "hp", p.hp);
    return j;
  }
  Json out(const StackInfo& s) const {
    Json j = Json::object();
    put(j, "decl", s.decl);
    put(j, "fixed", s.fixed);
    put(j, "modes", s.modes);
    put(j, "duds", s.duds);
    put(j, "cast", s.cast);
    put(j, "matJob", s.matJob);
    put(j, "zone", s.zone);
    if (s.fizzles) j["fizzles"] = true;
    if (s.event) j["event"] = out(s.event);
    if (s.events) j["events"] = out(*s.events);
    return j;
  }
  Json out(const Object& o) const {
    Json j = {{"id", out(o.id)},           {"type", word(kType, o.type)}, {"owner", o.owner},
              {"controller", o.controller}, {"place", out(o.place)},       {"statuses", out(o.statuses)}};
    if (o.fromDeck) j["fromDeck"] = true;
    if (o.printed) j["printed"] = out(*o.printed);
    put(j, "cardId", o.cardId);
    put(j, "stackSince", o.stackSince);
    put(j, "deckIn", o.deckIn);
    put(j, "cast", o.cast);
    put(j, "castJob", o.castJob);
    put(j, "seq", o.seq);
    put(j, "lesser", o.lesser);
    if (o.sourceCard) j["source"] = {{"cardId", out(*o.sourceCard)}};
    put(j, "source", o.source);
    put(j, "index", o.index);
    put(j, "spell", o.spell);
    put(j, "role", o.role);
    put(j, "copy", o.copy);
    put(j, "srcAt", o.srcAt);
    if (o.stackInfo) j["stackObj"] = out(*o.stackInfo);
    return j;
  }
  Json out(const Pending& p) const {
    Json j = {{"kind", p.cast ? "cast" : "trigger"}, {"self", out(p.self)},           {"index", p.index},
              {"spell", out(p.spell)},               {"controller", p.controller}, {"event", out(p.event)}};
    if (p.events) j["events"] = out(*p.events);
    put(j, "grant", p.grant);
    return j;
  }
  Json out(const Secret& s) const {
    Json j = {{"id", s.id},         {"by", s.by},     {"seq", s.seq},          {"what", out(s.what)},
              {"on", out(s.on)}, {"open", s.open}, {"cands", out(s.cands)}};
    put(j, "source", s.source);
    put(j, "name", s.name);
    put(j, "spell", s.spell);
    return j;
  }
  Json out(const Choice& c) const {
    Json j = {{"player", c.player},      {"n", c.n},           {"min", c.min}, {"options", out(c.options)},
              {"answers", out(c.answers)}, {"step", out(c.step)}};
    put(j, "about", c.about);
    put(j, "shown", c.shown);
    if (c.fixed) j["fixed"] = true;
    if (c.told) j["told"] = true;
    return j;
  }
  Json out(const ActionPoint& a) const {
    Json j = {{"id", "ap" + std::to_string(a.id)}, {"turn", a.turn}, {"spent", nullptr}};
    if (a.spent) j["spent"] = {{"why", out(a.why)}, {"turn", a.spentTurn}};
    return j;
  }
  Json out(const std::array<std::vector<ActionPoint>, 2>& ap) const { return Json::array({out(ap[0]), out(ap[1])}); }
  Json out(const Turn& t) const {
    Json j = {{"n", t.n}, {"passes", t.passes}, {"window", nullptr}};
    put(j, "player", t.player);
    put(j, "priority", t.priority);
    put(j, "step", t.step);
    put(j, "due", t.due);
    if (t.windowKind) {
      j["window"] = Json::object();
      put(j["window"], "kind", t.windowKind);
      put(j["window"], "stage", t.windowStage);
    }
    put(j, "endNow", t.endNow);
    return j;
  }
};

// ---- reading
struct Reader {
  Texts& texts;

  void in(const Json& j, bool& x) const { x = j.get<bool>(); }
  void in(const Json& j, int& x) const { x = j.get<int>(); }
  void in(const Json& j, double& x) const { x = j.get<double>(); }
  void in(const Json& j, Text& x) const { x = texts.of(j.get_ref<const std::string&>()); }
  void in(const Json& j, Value& x) const { x = toValue(j, texts); }
  void in(const Json& j, Event& x) const { x = toEvent(j, texts); }
  void in(const Json& j, Ref& x) const {
    x = j.is_number() ? Ref::player(j.get<int>()) : j.is_string() ? Ref::parse(j.get_ref<const std::string&>()) : Ref();
  }
  void in(const Json& j, Place& p) const {
    p = {};
    p.at = word<At>(kAt, j.at("at").get<std::string>());
    if (j.contains("zone")) in(j["zone"], p.zone);
    if (j.contains("role")) p.role = word<Role>(kRole, j["role"].get<std::string>());
    p.down = j.value("down", false);
  }
  template <class T>
  void in(const Json& j, std::vector<T>& l) const {
    l.clear();
    l.reserve(j.size());
    for (const Json& x : j) in(x, l.emplace_back());
  }
  template <class T>
  void in(const Json& j, std::array<T, 2>& l) const {
    in(j.at(0), l[0]);
    in(j.at(1), l[1]);
  }
  template <class T>
  Maybe<T> get(const Json& j, const char* key) const {
    const auto it = j.find(key);
    if (it == j.end()) return {};
    if (it->is_null()) return Maybe<T>::null();
    Maybe<T> m{T{}};
    in(*it, m.value);
    return m;
  }
  template <class T>
  T must(const Json& j, const char* key) const {
    T x{};
    in(j.at(key), x);
    return x;
  }
  template <class T>
  std::optional<T> maybe(const Json& j, const char* key) const {
    if (!j.contains(key)) return {};
    return must<T>(j, key);
  }

  void in(const Json& j, Status& s) const {
    s = {};
    s.kind = word<StatusKind>(kStatus, j.at("kind").get<std::string>());
    s.seq = must<int>(j, "seq");
    s.amount = get<double>(j, "amount");
    s.until = get<Text>(j, "until");
    s.source = get<Ref>(j, "source");
    s.player = get<int>(j, "player");
    s.orig = get<double>(j, "orig");
    s.secret = get<int>(j, "secret");
    s.flags = maybe<std::vector<Text>>(j, "flags");
    if (s.kind == StatusKind::revealed) s.to = must<std::vector<int>>(j, "to");
    if (s.kind != StatusKind::map) {
      s.name = get<Text>(j, "name");
      return;
    }
    MapInfo m;
    m.name = must<Text>(j, "name");
    m.to = toTree(j.at("to"), texts);
    m.params = must<Value>(j, "params");
    m.controller = get<int>(j, "controller");
    m.spell = get<Text>(j, "spell");
    m.desc = get<Text>(j, "desc");
    m.keep = j.value("keep", false);
    s.map = std::make_shared<const MapInfo>(std::move(m));
  }
  void in(const Json& j, StackInfo& s) const {
    s.decl = get<Value>(j, "decl");
    s.fixed = get<Value>(j, "fixed");
    s.modes = get<Value>(j, "modes");
    s.duds = get<Value>(j, "duds");
    s.cast = get<int>(j, "cast");
    s.matJob = get<int>(j, "matJob");
    s.zone = get<Ref>(j, "zone");
    s.fizzles = j.value("fizzles", false);
    if (j.contains("event")) in(j["event"], s.event);
    s.events = maybe<std::vector<Event>>(j, "events");
  }
  void in(const Json& j, Object& o) const {
    o = {};
    in(j.at("id"), o.id);
    o.type = word<Type>(kType, j.at("type").get<std::string>());
    o.owner = must<int>(j, "owner");
    o.controller = must<int>(j, "controller");
    in(j.at("place"), o.place);
    in(j.at("statuses"), o.statuses);
    o.fromDeck = j.value("fromDeck", false);
    o.cardId = get<Text>(j, "cardId");
    o.stackSince = get<int>(j, "stackSince");
    o.deckIn = get<int>(j, "deckIn");
    o.cast = get<int>(j, "cast");
    o.castJob = get<int>(j, "castJob");
    o.seq = get<int>(j, "seq");
    o.lesser = get<bool>(j, "lesser");
    if (j.contains("source") && j["source"].is_object())
      o.sourceCard = get<Text>(j["source"], "cardId");
    else
      o.source = get<Ref>(j, "source");
    o.index = get<int>(j, "index");
    o.spell = get<Text>(j, "spell");
    o.role = get<Text>(j, "role");
    o.copy = get<Text>(j, "copy");
    o.srcAt = get<Place>(j, "srcAt");
    if (j.contains("printed")) {
      const Json& q = j["printed"];
      Printed p;
      p.name = must<Text>(q, "name");
      p.art = must<Text>(q, "art");
      p.types = must<std::vector<Text>>(q, "types");
      p.frame = get<Text>(q, "frame");
      p.kind = get<Text>(q, "kind");
      p.power = get<double>(q, "power");
      p.hp = get<double>(q, "hp");
      o.printed = std::make_shared<const Printed>(std::move(p));
    }
    if (j.contains("stackObj")) {
      StackInfo s;
      in(j["stackObj"], s);
      o.stackInfo = std::make_shared<const StackInfo>(std::move(s));
    }
  }
  void in(const Json& j, Pending& p) const {
    p.cast = j.at("kind") == "cast";
    in(j.at("self"), p.self);
    p.index = must<int>(j, "index");
    p.spell = must<Text>(j, "spell");
    p.controller = must<int>(j, "controller");
    in(j.at("event"), p.event);
    p.events = maybe<std::vector<Event>>(j, "events");
    p.grant = get<int>(j, "grant");
  }
  void in(const Json& j, Secret& s) const {
    s.id = must<int>(j, "id");
    s.by = must<int>(j, "by");
    s.seq = must<int>(j, "seq");
    s.source = get<Ref>(j, "source");
    s.name = get<Text>(j, "name");
    s.spell = get<Text>(j, "spell");
    s.what = must<Text>(j, "what");
    in(j.at("on"), s.on);
    in(j.at("cands"), s.cands);
    s.open = must<bool>(j, "open");
  }
  void in(const Json& j, Choice& c) const {
    c.player = must<int>(j, "player");
    c.n = must<double>(j, "n");
    c.min = must<double>(j, "min");
    c.options = must<Value>(j, "options");
    c.answers = must<Value>(j, "answers");
    c.step = must<Value>(j, "step");
    c.about = get<Value>(j, "about");
    c.shown = get<Value>(j, "shown");
    c.fixed = j.value("fixed", false);
    c.told = j.value("told", false);
  }
  void in(const Json& j, ActionPoint& a) const {
    a.id = std::stoi(j.at("id").get<std::string>().substr(2));
    a.turn = must<int>(j, "turn");
    const Json& s = j.at("spent");
    a.spent = !s.is_null();
    if (!a.spent) return;
    a.why = must<Value>(s, "why");
    a.spentTurn = must<int>(s, "turn");
  }
  void in(const Json& j, Turn& t) const {
    t.n = must<int>(j, "n");
    t.passes = must<int>(j, "passes");
    t.player = get<int>(j, "player");
    t.priority = get<int>(j, "priority");
    t.step = get<Text>(j, "step");
    t.due = get<Text>(j, "due");
    if (!j.at("window").is_null()) {
      t.windowKind = get<Text>(j["window"], "kind");
      t.windowStage = get<Text>(j["window"], "stage");
    }
    t.endNow = get<bool>(j, "endNow");
  }
};

}  // namespace

Event toEvent(const Json& j, Texts& texts) {
  Record r;
  r.reserve(j.size());
  for (const auto& [k, x] : j.items()) r.emplace_back(texts.of(k), toValue(x, texts));
  return std::make_shared<const Record>(std::move(r));
}

Json statusJson(const Status& s, const Texts& texts) { return Writer{texts}.out(s); }
Json eventsJson(const State& st) { return Writer{st.texts()}.out(st.events()); }

Json toJson(const State& st, const Json& events) {
  const Writer w{st.texts()};
  const Game& g = st.game();
  Json j = {{"events", events},
            {"cfg", w.out(st.config())},
            {"seq", g.seq},
            {"nextId", g.nextId},
            {"nextCard", g.nextCard},
            {"rng", g.rng},
            {"stack", w.out(st.stack())},
            {"pending", w.out(st.pending())}};
  Json& objs = j["objs"] = Json::object();
  for (const Object& o : st.objects()) objs[o.id.text()] = w.out(o);
  Json& zones = j["zones"] = Json::object();
  for (int i = 0; i < 20; ++i) {
    const Zone& z = st.zone(i);
    const std::string key = Ref::zone(i).text();
    zones[key] = {{"key", key},
                  {"owner", i / 10},
                  {"row", i % 10 >= 5 ? "back" : "front"},
                  {"column", i % 5},
                  {"main", w.out(z.main)},
                  {"supports", w.out(z.supports)},
                  {"statuses", w.out(z.statuses)},
                  {"spells", Json::array()}};
  }
  Json& players = j["players"] = Json::array();
  for (int p = 0; p < 2; ++p) {
    Json x = {{"statuses", w.out(st.player(p).statuses)}};
    w.put(x, "life", st.player(p).life);
    if (st.player(p).deckOut) x["deckOut"] = true;
    players.push_back(std::move(x));
  }
  for (int i = 0; i < kPiles; ++i) {
    const auto at = static_cast<At>(static_cast<int>(At::hand) + i);
    j[word(kAt, at)] = Json::array({w.out(st.pile(at, 0)), w.out(st.pile(at, 1))});
  }
  w.put(j, "nextAbility", g.nextAbility);
  w.put(j, "result", g.result);
  w.put(j, "goOn", g.goOn);
  w.put(j, "refusals", g.refusals);
  w.put(j, "stops", g.stops);
  w.put(j, "race", g.race);
  w.put(j, "secrets", st.secrets());
  w.put(j, "choice", st.choice());
  w.put(j, "ap", st.actionPoints());
  w.put(j, "turn", st.turn());
  return j;
}

void become(State& st, const Json& j) {
  const Reader r{st.texts()};
  st.setConfig(r.must<Value>(j, "cfg"));
  for (const Json& x : j.at("objs")) {
    Object o;
    r.in(x, o);
    if (st.find(o.id))
      st.editObject(o.id) = std::move(o);
    else
      st.addObject(std::move(o));
  }
  if (st.objects().size() != j["objs"].size()) throw std::runtime_error("an object is gone");
  for (int i = 0; i < 20; ++i) {
    const Json& x = j.at("zones").at(Ref::zone(i).text());
    Zone& z = st.editZone(i);
    r.in(x.at("main"), z.main);
    r.in(x.at("supports"), z.supports);
    r.in(x.at("statuses"), z.statuses);
  }
  for (int p = 0; p < 2; ++p) {
    const Json& x = j.at("players").at(static_cast<std::size_t>(p));
    Player& pl = st.editPlayer(p);
    r.in(x.at("statuses"), pl.statuses);
    pl.life = r.get<int>(x, "life");
    pl.deckOut = x.value("deckOut", false);
  }
  for (int i = 0; i < kPiles; ++i) {
    const auto at = static_cast<At>(static_cast<int>(At::hand) + i);
    for (int p = 0; p < 2; ++p) r.in(j.at(word(kAt, at)).at(static_cast<std::size_t>(p)), st.editPile(at, p));
  }
  r.in(j.at("stack"), st.editStack());
  r.in(j.at("pending"), st.editPending());
  st.editSecrets() = r.get<std::vector<Secret>>(j, "secrets");
  st.editChoice() = r.get<Choice>(j, "choice");
  st.editActionPoints() = r.get<std::array<std::vector<ActionPoint>, 2>>(j, "ap");
  st.editTurn() = r.get<Turn>(j, "turn");
  Game& g = st.editGame();
  g.seq = r.must<int>(j, "seq");
  g.nextId = r.must<int>(j, "nextId");
  g.nextCard = r.must<int>(j, "nextCard");
  g.nextAbility = r.get<int>(j, "nextAbility");
  g.rng = j.at("rng").get<std::uint32_t>();
  g.cmds = r.get<int>(j, "cmds");
  g.cmdAt = r.get<int>(j, "cmdAt");
  g.result = r.get<Value>(j, "result");
  g.goOn = r.get<std::vector<int>>(j, "goOn");
  g.refusals = r.get<Value>(j, "refusals");
  g.stops = r.get<Value>(j, "stops");
  g.race = r.get<Value>(j, "race");
}

std::string StepHasher::step(const State& st) {
  const auto& ev = st.events();
  std::size_t n = 0;
  while (n < seen_.size() && n < ev.size() && seen_[n] == ev[n]) ++n;
  seen_.resize(n);
  run_.resize(n);
  const Writer w{st.texts()};
  for (; n < ev.size(); ++n) {
    seen_.push_back(ev[n]);
    run_.push_back(fnv(canon(w.out(ev[n])) + "\n", n ? run_[n - 1] : kFnvStart));
  }
  return hex(fnv(canon(toJson(st, hex(n ? run_[n - 1] : kFnvStart)))));
}

std::string difference(const Json& a, const Json& b, const std::string& path) {
  if (canon(a) == canon(b)) return "";
  if (a.is_object() && b.is_object()) {
    Json keys = Json::object();
    for (const Json* x : {&a, &b})
      for (const auto& [k, v] : x->items()) keys[k] = 0;
    for (const auto& [k, v] : keys.items()) {
      const Json one = {{k, 0}};
      if (canon(one) == "{}") continue;
      if (!a.contains(k)) return path + "." + k + ": only in the second, " + canon(b[k]).substr(0, 200);
      if (!b.contains(k)) return path + "." + k + ": only in the first, " + canon(a[k]).substr(0, 200);
      if (const std::string d = difference(a[k], b[k], path + "." + k); !d.empty()) return d;
    }
  }
  if (a.is_array() && b.is_array() && a.size() == b.size())
    for (std::size_t i = 0; i < a.size(); ++i)
      if (const std::string d = difference(a[i], b[i], path + "[" + std::to_string(i) + "]"); !d.empty()) return d;
  return path + ": " + canon(a).substr(0, 200) + " / " + canon(b).substr(0, 200);
}

}  // namespace tpw
