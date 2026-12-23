#include "cards/check.hpp"

#include <algorithm>
#include <cmath>
#include <map>
#include <set>
#include <string_view>
#include <unordered_map>
#include <vector>

#include "core/hash.hpp"

namespace tpw {
namespace {

using Path = Json;  // keys and numbers, a list
using Texts = std::vector<std::string>;

const Json kNull;
const Json kNone = Json::array();

const Json& at(const Json& o, const char* key) {
  if (!o.is_object()) return kNull;
  const auto it = o.find(key);
  return it == o.end() ? kNull : *it;
}
const Json& at(const Json& o, std::size_t i) { return o.is_array() && i < o.size() ? o[i] : kNull; }
const Json& listOf(const Json& o, const char* key) {
  const Json& l = at(o, key);
  return l.is_array() ? l : kNone;
}
bool has(const Json& list, const std::string& x) { return std::find(list.begin(), list.end(), x) != list.end(); }
bool has(const Texts& list, const std::string& x) { return std::find(list.begin(), list.end(), x) != list.end(); }
Path plus(Path p, const Json& a) {
  p.push_back(a);
  return p;
}
Path plus(Path p, const Json& a, const Json& b) { return plus(plus(std::move(p), a), b); }
// is it a statement or a value: ["name", ..]
bool isNode(const Json& x) { return x.is_array() && !x.empty() && x[0].is_string(); }
std::string nameOf(const Json& x) { return isNode(x) ? x[0].get<std::string>() : std::string(); }
bool isWhole(const Json& x, double least) {
  return x.is_number() && std::isfinite(x.get<double>()) && x.get<double>() == std::floor(x.get<double>()) &&
         x.get<double>() >= least;
}
bool truthy(const Json& x) { return !x.is_null() && x != false && x != 0 && x != ""; }  // as JS takes it
// a value inside a message, as JS writes it
std::string shown(const Json& x) {
  if (x.is_string()) return x.get<std::string>();
  if (x.is_null()) return "null";
  if (!x.is_array()) return x.is_object() ? "[object Object]" : plainText(x);
  std::string out;
  for (std::size_t i = 0; i < x.size(); ++i) out += (i ? "," : "") + (x[i].is_null() ? std::string() : shown(x[i]));
  return out;
}
std::string joined(const Json& list, const char* by) {
  std::string out;
  for (const Json& x : list) out += (out.empty() ? "" : by) + x.get<std::string>();
  return out;
}
std::string number(std::size_t n) { return std::to_string(n); }

bool letter(char c) { return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c == '_'; }
bool digit(char c) { return c >= '0' && c <= '9'; }
bool isName(const Json& x) {
  if (!x.is_string()) return false;
  const auto& s = x.get_ref<const std::string&>();
  return !s.empty() && letter(s[0]) && std::all_of(s.begin(), s.end(), [](char c) { return letter(c) || digit(c); });
}
bool isCardId(const std::string& s) {
  return std::all_of(s.begin(), s.end(), [](char c) { return letter(c) || digit(c); }) &&
         std::any_of(s.begin(), s.end(), [](char c) { return letter(c) && c != '_'; });
}
bool isBlank(const std::string& s) { return s.find_first_not_of(" \t\r\n") == std::string::npos; }
bool isArt(std::string s) {
  std::transform(s.begin(), s.end(), s.begin(), [](char c) { return c >= 'A' && c <= 'Z' ? static_cast<char>(c + 32) : c; });
  for (const std::string end : {".png", ".glb", ".gltf", ".js"})
    for (auto i = s.find(end); i != std::string::npos; i = s.find(end, i + 1))
      if (i + end.size() == s.size() || s[i + end.size()] == '?') return true;
  return false;
}

// ---- the card data shape
const Texts kFrames = {"spell", "summonEnchantment", "summonUnit", "extraDeckUnit", "character"};
const Texts kPlaces = {"hand", "board", "support", "gy", "exile", "deck", "extra", "stack"};
const Texts kPiles = {"hand", "deck", "gy", "exile", "extra"};
const std::pair<const char*, const char*> kRoles[] = {{"value", "trigger"}, {"combat", "activate"}, {"passing", "activate"}};
const char* const kLists[] = {"activate", "trigger", "passive"};
bool isSummon(const std::string& frame) {
  return frame == "summonEnchantment" || frame == "summonUnit" || frame == "extraDeckUnit";
}
bool hasPower(const std::string& frame) { return frame == "summonUnit" || frame == "extraDeckUnit"; }
// the default spell of a summon frame starts with this node
std::string lockedTo(const std::string& frame) {
  return !isSummon(frame) ? "" : frame == "summonEnchantment" ? "summonEnchantment" : "summonUnit";
}
bool castsAsTrigger(const Json& s) { return at(s, "kind") == "default" && s.contains("when"); }

struct Checker {
  const Json& catalog;
  std::unordered_map<std::string, const Json*> nodes;
  Json out = Json::array();

  explicit Checker(const Json& c) : catalog(c) {
    for (const Json& n : c.at("nodes")) nodes[n["id"].get<std::string>()] = &n;
  }

  const Json* node(const std::string& id) const {
    const auto it = nodes.find(id);
    return it == nodes.end() ? nullptr : it->second;
  }
  const Json* nodeOf(const Json& tree) const { return isNode(tree) ? node(nameOf(tree)) : nullptr; }
  // the argument at place i of a tree (1 = the first)
  static const Json* arg(const Json& node, std::size_t i) {
    const Json& args = node["args"];
    if (i <= args.size()) return &args[i - 1];
    return !args.empty() && args.back().value("rest", false) ? &args.back() : nullptr;
  }
  static bool isSlot(const Json* a) { return a && (*a)["kind"] == "slot"; }
  bool random(const std::string& id) const { return has(catalog["random"], id); }
  // a map on it runs when the game calls it, not again and again
  bool acts(const Json& name) const {
    if (!name.is_string()) return false;
    const Json* n = node(name);
    return has(catalog["acting"], name) || (n && (*n)["ret"] == "action");
  }
  Texts argNames(const std::string& fn) const {
    if (catalog["engineRules"].contains(fn)) return catalog["engineRules"][fn].get<Texts>();
    Texts l;
    if (const Json* n = node(fn))
      for (const Json& a : (*n)["args"]) l.push_back(a["n"]);
    return l;
  }

  void add(const Path& path, const char* level, const std::string& msg) {
    out.push_back({{"path", path}, {"level", level}, {"msg", msg}});
  }
  void error(const Path& path, const std::string& msg) { add(path, "error", msg); }

  template <class F>
  void walk(const Json& tree, const Path& path, const F& f) const {
    if (!isNode(tree)) return;
    f(tree, path);
    const Json* d = nodeOf(tree);
    if (!d) return;
    for (std::size_t i = 1; i < tree.size(); ++i)
      if (isSlot(arg(*d, i))) walk(tree[i], plus(path, i), f);
  }

  void notRandom(const Path& path, const std::string& id, const std::string& what) {
    error(path, what + " is read again and again, so it can’t use a random order: " + id);
  }
  // why a map may not turn one node into the other ("" = it may): they take and return the same
  std::string mapProblem(const Json& from, const Json& to) const {
    const Json *a = from.is_string() ? node(from) : nullptr, *b = to.is_string() ? node(to) : nullptr;
    if (!a) return "unknown node \"" + shown(from) + "\"";
    if (!b) return "unknown node \"" + shown(to) + "\"";
    const auto shape = [](const Json& n) {
      Json l = {n["ret"]};
      for (const Json& x : n["args"])
        l.push_back({x["kind"], x.contains("t") ? x["t"] : at(x, "opts"), x.value("rest", false), x.value("opt", false)});
      return l;
    };
    return shape(*a) == shape(*b) ? "" : shown(from) + " and " + shown(to) + " have different signatures";
  }
  // callArg names an argument of the function that is mapped around it
  void callArgs(const Json& x, const Path& path, const std::string& fn) {
    if (!x.is_array() || x.empty()) return;
    if (x[0] == "callArg" && at(x, 1).is_string() && !has(argNames(fn), x[1].get<std::string>()))
      error(path,
            "callArg: " + fn + " has no argument \"" + shown(x[1]) + "\" (it has " + joined(Json(argNames(fn)), ", ") + ")");
    const bool inner = x[0] == "addMap" || x[0] == "passiveMap";
    for (std::size_t i = 1; i < x.size(); ++i)
      if (!(inner && i == 3)) callArgs(x[i], plus(path, i), fn);
  }

  // one tree in a slot of a type ("" = any)
  void tree(const Json& x, const std::string& type, const Path& path) {
    if (x.is_null()) return add(path, "empty", "empty " + type + " slot");
    if (!isNode(x)) return error(path, "not a node: " + plainText(x));
    const Json* def = nodeOf(x);
    if (!def) return error(path, "unknown node \"" + nameOf(x) + "\"");
    const Json &d = *def, &args = d["args"];
    const std::string id = d["id"], ret = d["ret"];
    if (d.value("missing", false)) error(path, "the engine can’t run " + id + " yet");
    if (!type.empty() && !has(at(catalog["accepts"], type.c_str()), ret))
      error(path, id + " returns " + ret + ", the slot wants " + type);
    std::size_t fixed = 0, tail = 0;  // tail: arguments at the end that may be left out
    for (const Json& a : args) fixed += !a.value("rest", false);
    while (tail < args.size() && args[args.size() - 1 - tail].value("tail", false)) ++tail;
    const bool rest = fixed < args.size();
    if (x.size() - 1 + tail < fixed || (!rest && x.size() - 1 > fixed))
      error(path, id + " takes " + (rest ? "at least " : "") + number(fixed) + " argument(s), got " + number(x.size() - 1));
    const auto steps = catalog["combineMax"].get<std::size_t>();
    if (id == "combine" && x.size() - 1 > steps) error(path, "combine takes at most " + number(steps) + " steps");
    const bool map = id == "addMap" || id == "passiveMap";
    if (map && at(x, 2).is_string()) {
      const std::string fn = x[2];
      const Json* t = node(fn);
      if (!t && !catalog["engineRules"].contains(fn))
        error(path, id + ": unknown function \"" + fn + "\"");
      else if (t && ((*t)["cat"] == "math" || (*t)["cat"] == "function" || (*t)["cat"] == "meta"))
        error(path, id + ": an outside map cannot remap " + fn + " (Math, Flow and Meta only inside map)");
    }
    if (id == "addMap" && !acts(at(x, 2)))
      walk(at(x, 3), plus(path, 3), [&](const Json& y, const Path& p) {
        if (random(nameOf(y))) notRandom(p, nameOf(y), "the \"to\" of a map");
      });
    if (map && at(x, 2).is_string()) callArgs(at(x, 3), plus(path, 3), x[2]);
    if (id == "map")
      if (const std::string why = mapProblem(at(x, 1), at(x, 2)); !why.empty()) error(path, "map: " + why);
    for (std::size_t i = 1; i < x.size(); ++i) {
      const Json* a = arg(d, i);
      if (!a) continue;
      const Json& v = x[i];
      const std::string name = id + "." + (*a)["n"].get<std::string>(), kind = (*a)["kind"];
      if (kind == "enum") {
        if (!v.is_string() || !has((*a)["opts"], v))
          error(plus(path, i), name + ": \"" + shown(v) + "\" is not one of " + joined((*a)["opts"], "/"));
      } else if (kind == "lit") {
        const bool num = (*a)["t"] == "num";
        if (num ? !v.is_number() : !v.is_string()) error(plus(path, i), name + " must be a " + (num ? "number" : "text"));
      } else if (!v.is_null() || !a->value("opt", false)) {
        tree(v, (*a)["t"], plus(path, i));
      }
    }
  }
  // it only reads the game: no action inside, but in the parts that run later
  void pure(const Json& x, const Path& path, const std::string& what) {
    const Json* def = nodeOf(x);
    if (!def) return;
    const std::string id = nameOf(x);
    if ((*def)["ret"] == "action") error(path, what + " can’t change the game: " + id);
    if (random(id)) notRandom(path, id, what);
    for (std::size_t i = 1; i < x.size(); ++i) {
      const Json* a = arg(*def, i);
      if (!isSlot(a)) continue;
      const bool later =
          (id == "replaceSpell" && (*a)["n"] == "with") || (id == "passiveMap" && (*a)["n"] == "to" && acts(at(x, 2)));
      if (!later) pure(x[i], plus(path, i), what);
    }
  }
  static void remembered(const Json& x, Texts& names) {
    if (!x.is_array()) return;
    if (!x.empty() && x[0] == "remember" && at(x, 1).is_string()) names.push_back(x[1]);
    for (const Json& y : x) remembered(y, names);
  }

  void names(const Json& list, const Path& path, const char* field, const char* type, const std::string& bad,
             const std::string& twice, const std::function<void(const Json&, const Path&)>& more) {
    std::set<std::string> seen;
    for (std::size_t i = 0; i < list.size(); ++i) {
      const Json& p = list[i];
      const Path here = plus(path, i);
      if (!isName(at(p, "name")))
        error(plus(here, "name"), bad);
      else if (!seen.insert(p["name"]).second)
        error(plus(here, "name"), twice + p["name"].get<std::string>());
      tree(at(p, field), type, plus(here, field));
      if (!at(p, field).is_null()) more(p[field], plus(here, field));
    }
  }

  void spell(const Json& s, const Path& path, const Json& card) {
    const std::string kind = at(s, "kind").is_string() ? s["kind"].get<std::string>() : "", frame = at(card, "frame");
    const bool rule = kind == "rule", isDefault = kind == "default", activate = kind == "activate", trigger = kind == "trigger",
               passive = kind == "passive";
    if (!rule && !isDefault && !activate && !trigger && !passive)
      return error(path, "unknown spell kind " + (s.contains("kind") ? shown(s["kind"]) : "undefined"));
    for (const char* k : {"desc", "matDesc"}) {
      if (!s.contains(k) || (k[0] == 'm' && !rule)) continue;
      const Json &d = s[k], &caps = at(d, "caps");
      const bool ok = at(d, "text").is_string() && d["text"] != "" && at(d, "of").is_string() &&
                      (caps.is_null() || (caps.is_structured() &&
                                          std::all_of(caps.begin(), caps.end(), [](const Json& x) { return x.is_string(); })));
      if (!ok) error(plus(path, k), "a description is {text, of, caps?}");
    }
    Texts known;  // the parameters a spell can read
    for (const Json& p : listOf(s, "params"))
      if (at(p, "name").is_string()) known.push_back(p["name"]);
    if (frame == "extraDeckUnit" && rule)
      for (const Json& m : listOf(at(card, "summonRule"), "materials"))
        if (at(m, "name").is_string()) known.push_back(m["name"]);
    remembered(at(s, "effect"), known);
    const std::function<void(const Json&, const Path&)> refs = [&](const Json& x, const Path& p) {
      walk(x, p, [&](const Json& n, const Path& np) {
        if (n[0] == "param" && at(n, 1).is_string() && n[1] != "" && !has(known, n[1].get<std::string>()))
          error(np, "unknown parameter \"" + n[1].get<std::string>() + "\"");
      });
    };
    if (rule) {
      if (!at(s, "condition").is_null()) {
        const Path p = plus(path, "condition");
        tree(s["condition"], "num", p);
        pure(s["condition"], p, "a condition");
        refs(s["condition"], p);
      }
      if (!at(s, "materials").is_array()) return error(plus(path, "materials"), "materials must be a list");
      return names(s["materials"], plus(path, "materials"), "where", "num", "a material slot needs a name (letters, digits, _)",
                   "two material slots named ", [&](const Json& x, const Path& p) {
                     pure(x, p, "a condition");
                     refs(x, p);
                   });
    }
    const Json &speed = at(s, "speed"), &in = at(s, "in");
    if ((isDefault || activate) && speed != "Slow" && speed != (isDefault ? "Quick" : "Fast"))
      error(plus(path, "speed"), std::string("speed must be Slow or ") + (isDefault ? "Quick" : "Fast"));
    if ((activate || trigger) && !isWhole(at(s, "hp"), 0)) error(plus(path, "hp"), "HP must be a whole number >= 0");
    if ((activate && !at(s, "oncePerTurn").is_boolean()) ||
        (trigger && s.contains("oncePerTurn") && !s["oncePerTurn"].is_boolean()))
      error(plus(path, "oncePerTurn"), "once per turn must be true / false");
    if (trigger && !at(s, "may").is_boolean()) error(plus(path, "may"), "may must be true / false");
    const bool waits = trigger || castsAsTrigger(s);
    if (waits) {
      tree(at(s, "when"), "event", plus(path, "when"));
      pure(at(s, "when"), plus(path, "when"), "a trigger event");
    }
    if (s.contains("oneOrMore") && !(s["oneOrMore"].is_boolean() && waits))
      error(plus(path, "oneOrMore"), "one or more is true / false, on a trigger or a default spell cast as one");
    if (trigger && !at(s, "cond").is_null()) {
      error(plus(path, "cond"),
            "a trigger has no condition of its own: put it in its event’s \"if\" (checked when the event happens)");
    } else if (!passive && !at(s, "cond").is_null()) {
      tree(s["cond"], "num", plus(path, "cond"));
      pure(s["cond"], plus(path, "cond"), "a condition");
    }
    if (!passive) {
      if (!at(s, "params").is_array())
        error(plus(path, "params"), "params must be a list");
      else
        names(s["params"], plus(path, "params"), "value", "any", "a parameter needs a name (letters, digits, _)",
              "two parameters named ", refs);
    }
    if (s.contains("role")) {
      const auto role = std::find_if(std::begin(kRoles), std::end(kRoles), [&](const auto& r) { return s["role"] == r.first; });
      if (frame != "character")
        error(plus(path, "role"), "a role (Value / Combat / Passing) is only on a character");
      else if (role == std::end(kRoles) || kind != role->second)
        error(plus(path, "role"), "role: the value spell is a trigger, the combat and passing spells are activates");
    }
    if (at(s, "when").is_array() && at(s, "role") != "value")
      walk(s["when"], plus(path, "when"), [&](const Json& x, const Path& p) {
        if (x[0] == "onTurnStart") error(p, "onTurnStart is only in a Value spell: use onRoleSpell(whose, value, resolved)");
      });
    for (const char* f : {"cost", "effect"})
      for (std::size_t i = 0; i < listOf(s, f).size(); ++i)
        walk(s[f][i], plus(path, f, i), [&](const Json& x, const Path& p) {
          if (x[0] == "endTurn" && at(s, "role") != "passing") error(p, "endTurn is only in a Passing spell");
        });
    const auto someOf = [&](const Texts& places) {
      return in.is_array() && !in.empty() &&
             std::all_of(in.begin(), in.end(), [&](const Json& z) { return z.is_string() && has(places, z.get<std::string>()); });
    };
    if (!isDefault && frame != "character") {
      if (s.contains("on")) error(plus(path, "on"), "there is no \"on\" any more: \"in\" alone says where a spell works");
      if (!someOf(kPlaces)) {
        error(plus(path, "in"), "in must list some of " + joined(Json(kPlaces), " / "));
      } else {
        Json hidden = Json::array();
        for (const Json& z : in)
          if (z == "hand" || z == "deck" || z == "extra") hidden.push_back(z);
        if (!passive && !truthy(at(card, "capsule")) && !hidden.empty() &&
            plainText(at(s, "cost")).find("[\"reveal\",[\"self\"]]") == std::string::npos)
          add(plus(path, "cost"), "warn",
              "it works from a hidden place (" + joined(hidden, " / ") + "): its cost should reveal this card (reveal(self))");
        else if (frame == "spell" && (has(in, "board") || has(in, "support")))
          error(plus(path, "in"), "a spell card is never summoned: never on the board");
      }
    }
    if (isDefault && s.contains("in")) {
      if (!someOf(kPiles))
        error(plus(path, "in"), "a default spell is cast from some of " + joined(Json(kPiles), " / "));
      else if (has(in, "extra") && frame != "extraDeckUnit")
        error(plus(path, "in"), "only an Extra Deck Unit card is in an extra deck");
    }
    for (const char* f : {"cond", "when"})
      if (!at(s, f).is_null()) refs(s[f], plus(path, f));
    const std::string statement = passive ? "passive" : "action";
    for (const char* f : {"cost", "effect"}) {
      const bool effect = f[0] == 'e';
      if (passive && !effect) continue;
      if (!at(s, f).is_array()) {
        error(plus(path, f), std::string(f) + " must be a list");
        continue;
      }
      for (std::size_t i = 0; i < s[f].size(); ++i) {
        const Json& n = s[f][i];
        const Path p = plus(path, f, i);
        tree(n, effect ? statement : "action", p);
        if (const Json* d = nodeOf(n); passive && d && (*d)["ret"] == "passive") pure(n, p, "a passive");
        refs(n, p);
        walk(n, p, [&](const Json& x, const Path& xp) {
          if (x[0] == "summonUnit" && !hasPower(frame)) error(xp, "summonUnit needs a Summon Unit or Extra Deck Unit frame");
          if (x[0] == "summonEnchantment" && frame != "summonEnchantment")
            error(xp, "summonEnchantment needs a Summon Enchantment frame");
        });
      }
    }
    if (listOf(s, "effect").empty()) add(plus(path, "effect"), "empty", "the spell does nothing yet");
  }

  void card(const Json& c) {
    if (!c.is_object()) return error(Path::array(), "not a card object");
    const auto here = [](const char* k) { return Path::array({k}); };
    const std::string frame = at(c, "frame").is_string() ? c["frame"].get<std::string>() : "";
    const bool known = has(kFrames, frame), character = frame == "character";
    if (!known) error(here("frame"), "frame must be " + joined(Json(kFrames), " / "));
    const Json &id = at(c, "id"), &name = at(c, "name");
    if (!id.is_string() || id == "")
      add(here("id"), "empty", "no id");
    else if (!isCardId(id))
      error(here("id"), "id: letters, digits and _ only, with a letter (17_fire_ball)");
    if (!name.is_string() || isBlank(name)) add(here("name"), "empty", "no name");
    for (const char* k : {"packs", "types"}) {
      const Json& l = at(c, k);
      const std::string one = std::string("a ") + (k[0] == 'p' ? "pack" : "type");
      if (l.is_null()) continue;
      if (!l.is_array() || !std::all_of(l.begin(), l.end(), [](const Json& t) { return t.is_string(); }))
        error(here(k), std::string(k) + " must be a list of texts");
      else if (std::any_of(l.begin(), l.end(), [](const Json& t) { return isBlank(t); }))
        error(here(k), one + " is empty");
      else if (std::set<Json>(l.begin(), l.end()).size() != l.size())
        error(here(k), one + " is given twice");
    }
    const Json& art = at(c, "art");
    if (!art.is_string() || (art != "" && !isArt(art))) error(here("art"), "art must be a .png or .glb path (or empty)");
    const auto whole = [&](const char* k) {
      if (!isWhole(at(c, k), 0)) error(here(k), std::string(k) + " must be a whole number >= 0");
    };
    whole("spellHp");
    if (character) {
      whole("life");
      const Json& r = at(c, "race");
      if (!isWhole(at(r, "distance"), -1e300) || !isWhole(at(r, "speed"), -1e300) || !isWhole(at(r, "acceleration"), -1e300))
        error(here("race"), "race needs whole numbers distance, speed, acceleration");
      for (const auto& [role, list] : kRoles) {
        const auto count = [&, r = role](const char* l) {
          const Json& all = listOf(c, l);
          return std::count_if(all.begin(), all.end(), [&](const Json& x) { return at(x, "role") == r; });
        };
        const auto n = count(list);
        if (n != 1 && !count(list[0] == 't' ? "activate" : "trigger"))
          add(here(list), n ? "error" : "empty",
              std::string("a character has exactly one ") + role + " spell (" + (list[0] == 't' ? "a trigger" : "an activate") +
                  ")");
      }
    }
    if (isSummon(frame)) whole("summonHp");
    if (hasPower(frame)) whole("summonPower");
    if ((frame == "summonEnchantment" || frame == "summonUnit") && !at(c, "token").is_boolean())
      error(here("token"), "token must be true / false");
    if (!at(c, "capsule").is_null() && !c["capsule"].is_boolean()) error(here("capsule"), "capsule must be true / false");
    for (const char* f : kLists)
      if (!at(c, f).is_array()) error(here(f), std::string(f) + " must be a list");
    const Json& first = at(c, "defaultSpell");
    if (!character && at(first, "kind") != "default") error(here("defaultSpell"), "the default spell is missing");
    if (const std::string lock = lockedTo(frame); !lock.empty() && !first.is_null()) starts(first, frame, lock);
    if (!known) return;
    const auto one = [&](const Json& s, const Path& p) {
      if (s.is_structured()) spell(s, p, c);
    };
    if (!character) one(first, here("defaultSpell"));
    if (frame == "extraDeckUnit") one(at(c, "summonRule"), here("summonRule"));
    for (const char* f : kLists)
      for (std::size_t i = 0; i < listOf(c, f).size(); ++i) one(c[f][i], Path::array({f, i}));
  }
  // the default spell of a summon frame: the summon node first, or then(a check of the materials, the summon node ..)
  void starts(const Json& s, const std::string& frame, const std::string& lock) {
    const bool extra = frame == "extraDeckUnit";
    const Json& n = at(at(s, "effect"), std::size_t{0});
    bool ok = nameOf(n) == lock;
    if (!ok && extra && nameOf(n) == "then" && n.size() >= 3 && nameOf(n[2]) == lock) {
      Checker c(catalog);
      c.pure(n[1], Path::array(), "a condition");
      ok = c.out.empty();
    }
    if (!ok) {
      error(Path::array({"defaultSpell", "effect"}), "the default spell of this frame starts with " + lock +
                                                         (extra ? " or then(a pure check, " + lock + " ..)" : "") +
                                                         " (more statements may follow)");
    } else if (extra) {
      const Json& l = listOf(s, "params");
      if (std::any_of(l.begin(), l.end(),
                      [](const Json& p) { return plainText(at(p, "value")).find("\"target\"") != std::string::npos; }))
        add(Path::array({"defaultSpell", "params"}), "warn",
            "a fusion spell that casts this card free asks these targets again: put materials in the cost");
    }
  }

  // ---- the nodes of a description
  // without the texts of questions: writing one never outdates a description
  Json withoutAsk(const Json& t) const {
    if (!t.is_array()) return t;
    const Json* d = nodeOf(t);
    std::size_t end = t.size();
    if (d)
      for (std::size_t i = 0; i < (*d)["args"].size(); ++i)
        if ((*d)["args"][i].value("ask", false)) end = std::min(end, i + 1);
    Json out = Json::array();
    for (std::size_t i = 0; i < end; ++i) out.push_back(d && !i ? t[i] : withoutAsk(t[i]));
    return out;
  }
  Json part(const Json& s, const std::string& key) const {
    const auto named = [&](const char* list, const char* field) {
      Json l = Json::array();
      for (const Json& x : listOf(s, list)) l.push_back({at(x, "name"), at(x, field)});
      return l;
    };
    if (key == "matDesc") return withoutAsk(named("materials", "where"));
    if (at(s, "kind") == "rule") return withoutAsk(at(s, "condition"));
    const auto given = [&](const char* k) { return truthy(at(s, k)) ? s[k] : kNull; };
    Json l = {given("when"),     truthy(at(s, "may")),     given("cond"),
              listOf(s, "cost"), named("params", "value"), listOf(s, "effect")};
    if (truthy(at(s, "oneOrMore"))) l.push_back("oneOrMore");
    return withoutAsk(l);
  }
  // the capsule cards a tree reads
  static void capsules(const Json& x, Texts& ids) {
    if (!x.is_array()) return;
    if (const std::string n = nameOf(x); (n == "capsule" || n == "check" || n == "printedSpells") && at(x, 1).is_string())
      if (const std::string id = x[1]; !id.empty() && !has(ids, id)) ids.push_back(id);
    for (const Json& y : x) capsules(y, ids);
  }
  static std::string hashOf(const Json& x) {  // over the characters, not the bytes
    const std::string s = plainText(x);
    std::uint32_t h = kFnvStart;
    for (std::size_t i = 0; i < s.size();) {
      const auto c = static_cast<unsigned char>(s[i]);
      const int more = c < 0x80 ? 0 : c < 0xe0 ? 1 : c < 0xf0 ? 2 : 3;
      std::uint32_t code = more == 0 ? c : c & (0x3fu >> more);
      for (int k = 1; k <= more && i + k < s.size(); ++k) code = code << 6 | (static_cast<unsigned char>(s[i + k]) & 0x3fu);
      h = (h ^ code) * 0x01000193u;
      i += static_cast<std::size_t>(more) + 1;
    }
    return hex(h);
  }
  using Find = std::function<const Json*(const std::string&)>;
  std::string capsuleHash(const std::string& id, const Find& find, Texts seen) const {
    const Json* c = find(id);
    if (!c) return "missing";
    if (has(seen, id)) return "cycle";
    seen.push_back(id);
    Json parts = Json::array(), reads = Json::array();
    const auto one = [&](const Json& s) {
      if (!s.is_object()) return;
      parts.push_back(part(s, "desc"));
      if (at(s, "kind") == "rule") parts.push_back(part(s, "matDesc"));
    };
    if (at(*c, "frame") != "character") one(at(*c, "defaultSpell"));
    if (at(*c, "frame") == "extraDeckUnit") one(at(*c, "summonRule"));
    for (const char* l : kLists)
      for (const Json& s : listOf(*c, l)) one(s);
    Texts ids;
    capsules(parts, ids);
    for (const std::string& r : ids) reads.push_back({r, capsuleHash(r, find, seen)});
    return hashOf({parts, reads});
  }
};

}  // namespace

Json checkCard(const Json& catalog, const Json& card) {
  Checker c(catalog);
  c.card(card);
  return c.out;
}

Json describedNodes(const Json& catalog, const Json& spell, const std::string& key,
                    const std::function<const Json*(const std::string&)>& find) {
  const Checker c(catalog);
  const Json nodes = c.part(spell, key);
  Json out = {{"of", Checker::hashOf(nodes)}};
  Texts ids;
  Checker::capsules(nodes, ids);
  for (const std::string& id : ids) out["caps"][id] = c.capsuleHash(id, find, {});
  return out;
}

}  // namespace tpw
