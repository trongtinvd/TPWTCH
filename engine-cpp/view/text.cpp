#include "view/text.hpp"

#include <algorithm>
#include <functional>
#include <map>
#include <optional>
#include <unordered_map>

namespace tpw {
namespace {

using Strings = std::vector<std::string>;
const Json kNull;
constexpr const char* kEmpty = "…";  // an unfilled slot of a draft card
constexpr int kMaxCapsule = 6;

// ---- small texts
bool letter(char c) { return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z'); }
bool wordChar(char c) { return letter(c) || (c >= '0' && c <= '9') || c == '_'; }
bool starts(const std::string& s, std::string_view x) { return s.compare(0, x.size(), x) == 0; }
std::string lower(std::string s) {
  for (char& c : s)
    if (c >= 'A' && c <= 'Z') c = static_cast<char>(c - 'A' + 'a');
  return s;
}
std::string up(std::string s) {
  if (!s.empty() && s[0] >= 'a' && s[0] <= 'z') s[0] = static_cast<char>(s[0] - 'a' + 'A');
  return s;
}
std::string low(std::string s) {
  for (const std::string_view keep : {"Lesser", "HP", "GY"})
    if (starts(s, keep) && (s.size() == keep.size() || !wordChar(s[keep.size()]))) return s;
  const auto capital = [&](std::size_t i) { return i < s.size() && s[i] >= 'A' && s[i] <= 'Z'; };
  if (capital(0) && !capital(1)) s[0] = static_cast<char>(s[0] - 'A' + 'a');
  return s;
}
std::string art(const std::string& s) {
  return (!s.empty() && std::string_view("aeiouAEIOU").find(s[0]) != std::string_view::npos ? "an " : "a ") + s;
}
std::string joined(const Strings& l, const std::string& sep) {
  std::string out;
  for (std::size_t i = 0; i < l.size(); ++i) out += (i ? sep : "") + l[i];
  return out;
}
std::string listed(const Strings& l) {  // a, b and c
  if (l.size() < 2) return joined(l, "");
  return joined(Strings(l.begin(), l.end() - 1), ", ") + " and " + l.back();
}
std::string spaced(std::initializer_list<std::string> l) {  // the ones that say something
  Strings out;
  for (const std::string& s : l)
    if (!s.empty()) out.push_back(s);
  return joined(out, " ");
}
std::string bodyOf(const Strings& l) {
  if (l.empty()) return "do nothing";
  Strings out;
  for (const std::string& s : l) out.push_back(low(s));
  return joined(out, "; ");
}
std::string plain(const Json& x) { return x.is_string() ? x.get<std::string>() : plainText(x); }
// the i-th part of a node; nothing when it is left out
const Json& at(const Json& n, std::size_t i) { return n.is_array() && i < n.size() ? n[i] : kNull; }
bool is(const Json& x, std::string_view s) { return x.is_string() && x.get_ref<const std::string&>() == s; }
std::string name(const Json& n) { return n.is_array() && !n.empty() && n[0].is_string() ? n[0].get<std::string>() : ""; }
const Json& field(const Json& o, const char* k) {
  if (!o.is_object()) return kNull;
  const auto it = o.find(k);
  return it == o.end() ? kNull : *it;
}
std::string word(const Json& o, const char* k) { return field(o, k).is_string() ? field(o, k).get<std::string>() : ""; }
bool yes(const Json& x) {  // as JS reads it
  return x.is_boolean()  ? x.get<bool>()
         : x.is_number() ? x.get<double>() != 0
         : x.is_string() ? !x.get_ref<const std::string&>().empty()
                         : !x.is_null();
}

// ---- a phrase: a plain text, a set (one / many of it), a player, a number or sentences
struct Phrase {
  std::optional<std::string> t, poss;
  bool set = false;  // has sg and pl
  std::string sg, pl, noun;
  bool single = false, noEach = false, you = false, simple = false, op = false, empty = false, members = false;
  std::optional<double> lit;
  bool sentences = false;
  Strings sents;
};
Phrase plainPhrase(std::string t, bool simple = false) {
  Phrase p;
  p.t = std::move(t);
  p.simple = simple;
  return p;
}
Phrase sentences(Strings l) {
  Phrase p;
  p.sentences = true;
  p.sents = std::move(l);
  return p;
}
Phrase many(std::string sg, std::string pl, std::string noun) {
  Phrase p;
  p.set = true;
  p.sg = std::move(sg);
  p.pl = std::move(pl);
  p.noun = std::move(noun);
  return p;
}
Phrase kindOf(const std::string& one, const std::string& more, const std::string& pre, const std::string& post) {
  return many(spaced({pre, one, post}), spaced({pre, more, post}), one);
}
Phrase one(const std::string& sg, std::string poss = "", std::string noun = "") {
  Phrase p = many(sg, sg, noun.empty() ? sg : std::move(noun));
  p.single = true;
  p.poss = poss.empty() ? sg + "'s" : std::move(poss);
  return p;
}
Phrase noEach(Phrase p) {
  p.noEach = true;
  return p;
}
Phrase playerPhrase(std::string t, std::string poss, bool you = false) {
  Phrase p = plainPhrase(std::move(t));
  p.poss = std::move(poss);
  p.single = true;
  p.you = you;
  return p;
}
Phrase playerWord(const Json& w) {
  if (is(w, "foe")) return playerPhrase("your foe", "your foe's");
  if (is(w, "active")) return playerPhrase("the turn player", "the turn player's");
  if (is(w, "nonActive")) return playerPhrase("the other player", "the other player's");
  return playerPhrase("you", "your", true);
}
std::string text(const Phrase& p) {
  if (p.sentences) {
    Strings l;
    for (const std::string& s : p.sents) l.push_back(low(s));
    return joined(l, "; ");
  }
  return p.t ? *p.t : p.single ? p.sg : p.pl;
}
std::string sgOf(const Phrase& p) { return !p.sg.empty() ? p.sg : text(p); }
std::string plOf(const Phrase& p) { return !p.pl.empty() ? p.pl : text(p); }
Strings sentsOf(const Phrase& p) { return p.sentences ? p.sents : Strings{up(text(p))}; }

// a phrase in a slot
std::string fmt(const Phrase& p, std::string_view mode, std::string_view type = "") {
  if (p.sentences) {  // an action read as a value: its result
    const std::string s = text(p);
    if (mode == "s") return "s";
    return !type.empty() && type != "action" && type != "any" && mode != "bare" ? "(the result of: " + s + ")" : s;
  }
  if (mode == "each") return !p.set || p.single || p.noEach ? text(p) : "each " + p.sg;
  if (mode == "one") return !p.set ? text(p) : p.single ? p.sg : (p.noEach ? "one of " : "one of the ") + p.pl;
  if (mode == "pl") return p.set ? p.pl : text(p);
  if (mode == "poss") return p.poss && !p.poss->empty() ? *p.poss : p.set && !p.single ? p.pl + "'" : text(p) + "'s";
  if (mode == "in" || mode == "to") return std::string(mode) + " " + (!p.set || p.single ? text(p) : art(p.sg));
  if (mode == "with") return " with " + text(p);
  if (mode == "incl") return ", including " + (p.set ? p.pl : text(p));
  if (mode == "among") return " among the " + (p.set ? p.pl : text(p));
  if (mode == "s") return p.lit && (*p.lit == 1 || *p.lit == -1) ? "" : "s";
  if (mode == "signed") return p.lit ? (*p.lit < 0 ? "" : "+") + plainText(Json(*p.lit)) : "+(" + text(p) + ")";
  if (mode == "bare") return text(p);
  if (mode == "op") return p.op ? "(" + text(p) + ")" : text(p);
  if (type == "num" || mode == "num" || (type == "any" && p.lit)) return p.lit || p.simple ? text(p) : "(" + text(p) + ")";
  return text(p);
}

// ---- what a phrase is read in
struct Context {
  std::string self = "card";
  const Json* params = nullptr;
  std::shared_ptr<std::map<std::string, Phrase>> seen;  // the targets already written in full
  std::shared_ptr<const std::map<std::string, Phrase>> args;
  std::shared_ptr<const Strings> materials;
  std::string material, acts;  // the material a predicate is about; the rule whose map this is
  std::optional<std::string> eventThing;
  std::optional<Phrase> it;
  int depth = 0;
};
struct EventText {
  std::string lead = "When", clause = kEmpty;
};

}  // namespace

// ---- the reader of trees
struct CardText::Words {
  const Json& catalog;
  std::function<const Json*(const std::string&)> cardOf;
  std::unordered_map<std::string, const Json*> nodes;
  using Rule = Phrase (Words::*)(const Json&, const Context&) const;
  std::unordered_map<std::string, std::function<Phrase(const Json&, const Context&)>> own;

  Words(const Json& c, std::function<const Json*(const std::string&)> card);

  const Json* node(const Json& n) const {
    const auto it = nodes.find(name(n));
    return it == nodes.end() ? nullptr : it->second;
  }
  static int argIndex(const Json& d, const std::string& arg) {
    int i = 0;
    for (const Json& a : d.at("args")) {
      if (is(a.at("n"), arg)) return i;
      ++i;
    }
    return -1;
  }
  static const Json* argAt(const Json& d, std::size_t i) {
    const Json& args = d.at("args");
    if (i - 1 < args.size()) return &args[i - 1];
    return !args.empty() && yes(field(args.back(), "rest")) ? &args.back() : nullptr;
  }
  std::string cardName(const Json& id) const {
    const Json* c = id.is_string() ? cardOf(id.get<std::string>()) : nullptr;
    const std::string n = c ? word(*c, "name") : "";
    return n.empty() ? plain(id) : n;
  }
  // trees as they are, for what has no words
  static std::string raw(const Json& n) {
    if (n.is_null()) return "_";
    if (n.is_array()) {
      Strings l;
      for (const Json& x : n) l.push_back(raw(x));
      return "(" + joined(l, " ") + ")";
    }
    if (!n.is_string()) return plainText(n);
    const auto& s = n.get_ref<const std::string&>();
    const bool simple =
        !s.empty() && std::all_of(s.begin(), s.end(), [](char c) { return wordChar(c) || c == '.' || c == '+' || c == '-'; });
    return simple ? s : plainText(n);
  }

  Strings stmts(const Json& n, const Context& c) const { return n.is_null() ? Strings{} : sentsOf(read(n, c)); }
  Strings all(const Json& list, std::size_t from, const Context& c) const {
    Strings out;
    if (list.is_array())
      for (std::size_t i = from; i < list.size(); ++i)
        for (std::string& s : stmts(list[i], c)) out.push_back(std::move(s));
    return out;
  }
  Phrase read(const Json& n, const Context& c) const {
    if (n.is_null()) return plainPhrase(kEmpty, true);
    if (!n.is_array()) return plainPhrase(plain(n), true);
    const auto it = own.find(name(n));
    return it != own.end() ? it->second(n, c) : byTemplate(n, c);
  }
  std::string put(const Json& n, const Context& c, std::string_view mode) const { return fmt(read(n, c), mode); }
  // a number read as yes / no
  std::string cond(const Json& n, const Context& c) const {
    if (name(n) != "count" || !at(n, 1).is_array()) return put(n, c, "bare");
    const Phrase s = read(n[1], c);
    if (!s.set) return put(n, c, "bare");
    return s.single ? s.sg + " is still legal" : "there is " + art(s.sg);
  }

  // {name:mode|other} and [plural|singular]
  std::string fill(const Json& n, const Json& d, const Context& c, bool order) const {
    const Json& words = field(d.at("text"), "words");
    const Json* pattern = &d.at("text");
    if (pattern->is_object() && pattern->contains("by"))
      pattern = &pattern->at("cases").at(plain(at(n, static_cast<std::size_t>(argIndex(d, word(*pattern, "by"))) + 1)));
    else if (pattern->is_object())
      pattern = &pattern->at("t");
    const auto& p = pattern->get_ref<const std::string&>();
    bool has = false, plural = false, you = false;
    std::string subject;
    const auto meant = [&](const std::string& arg, const Json& key) -> std::string {
      const Json& w = words.is_object() && words.contains(arg) ? words[arg] : kNull;
      const std::string k = plain(key);
      return w.is_object() && w.contains(k) ? plain(w[k]) : k;
    };
    const auto piece = [&](const std::string& arg, const std::string& mode,
                           const std::optional<std::string>& other) -> std::string {
      const int i = argIndex(d, arg);
      if (i < 0) return "";
      const Json& a = d.at("args")[static_cast<std::size_t>(i)];
      const Json& v = at(n, static_cast<std::size_t>(i) + 1);
      if (is(a.at("kind"), "enum")) return meant(arg, v.is_null() ? at(field(a, "opts"), 0) : v);
      if (is(a.at("kind"), "lit")) return mode == "name" ? cardName(v) : meant(arg, v.is_null() ? Json("") : v);
      if (yes(field(a, "rest"))) return bodyOf(all(n, static_cast<std::size_t>(i) + 1, c));
      if (v.is_null()) return other ? *other : kEmpty;
      if (mode == "ifc") return ", if " + cond(v, c);
      const Phrase ph = read(v, c);
      if (!has) {
        has = true;
        subject = arg;
        you = ph.you;
        plural = !((mode == "each" && !(ph.noEach && !ph.single)) || mode == "one") && (ph.you || (ph.set && !ph.single));
      }
      return fmt(ph, mode, word(a, "t"));
    };
    std::string out;
    for (std::size_t i = 0; i < p.size();) {
      if (p[i] == '{') {
        const std::size_t end = p.find('}', i);
        std::string inside = p.substr(i + 1, end - i - 1), mode;
        std::optional<std::string> other;
        if (const auto bar = inside.find('|'); bar != std::string::npos) {
          other = inside.substr(bar + 1);
          inside.resize(bar);
        }
        if (const auto colon = inside.find(':'); colon != std::string::npos) {
          mode = inside.substr(colon + 1);
          inside.resize(colon);
        }
        out += piece(inside, mode, other);
        i = end + 1;
      } else if (p[i] == '[') {
        const std::size_t end = p.find(']', i), bar = p.find('|', i), next = p.find('|', bar + 1);
        out += has && plural ? p.substr(i + 1, bar - i - 1) : p.substr(bar + 1, std::min(end, next) - bar - 1);
        i = end + 1;
      } else {
        out += p[i++];
      }
    }
    if (order && has && you && starts(p, "{" + subject) && starts(out, "you ")) out.erase(0, 4);
    return out;
  }
  Phrase byTemplate(const Json& n, const Context& c) const {
    const Json* d = node(n);
    if (!d || field(*d, "text").is_null()) return plainPhrase(raw(n));
    if (is(d->at("cat"), "event")) {
      const EventText e = event(n, c);
      return plainPhrase(e.lead + " " + e.clause);
    }
    const bool acts = is(d->at("ret"), "action") || is(d->at("ret"), "passive");
    const std::string t = fill(n, *d, c, acts);
    if (acts) return sentences({up(t)});
    Phrase p = plainPhrase(t);
    p.op = yes(field((*d)["text"], "op"));
    return p;
  }

  EventText event(const Json& n, const Context& c) const {
    if (name(n) == "anyEvent") {
      if (n.size() < 2) return {};
      Strings clauses;
      for (std::size_t i = 1; i < n.size(); ++i) clauses.push_back(event(n[i], c).clause);
      return {event(n[1], c).lead, joined(clauses, " or ")};
    }
    const Json* d = node(n);
    if (!d || word(field(*d, "text"), "lead").empty()) return {};
    return {word((*d)["text"], "lead"), fill(n, *d, c, false)};
  }
  // what "that object" is inside a trigger of this event
  std::optional<std::string> eventThing(const Json& when, const Context& c) const {
    const Json* d = node(when);
    const int i = d ? argIndex(*d, "what") : -1;
    if (i < 0 || at(when, static_cast<std::size_t>(i) + 1).is_null()) return {};
    const Phrase p = read(when[static_cast<std::size_t>(i) + 1], c);
    if (p.single) return p.sg.empty() ? std::nullopt : std::optional(p.sg);  // a player has no such word
    return "that " + (p.noun.empty() ? "object" : p.noun);
  }

  void structure();
  Phrase addMap(const Json& n, const Context& c) const;
  Phrase passiveMap(const Json& n, const Context& c) const;
  Phrase then(const Json& n, const Context& c) const;
  Phrase param(const Json& n, const Context& c) const;
  Phrase inside(const Json& n, const Context& c, bool check) const;

  // ---- spells and cards
  Context context(const Json* spell, const Json* card) const {
    Context c;
    c.seen = std::make_shared<std::map<std::string, Phrase>>();
    if (!spell) return c;
    c.params = &field(*spell, "params");
    if (card && is(field(*card, "frame"), "extraDeckUnit") && is(field(*spell, "kind"), "rule") &&
        yes(field(*card, "summonRule"))) {
      auto names = std::make_shared<Strings>();
      for (const Json& m : field((*card)["summonRule"], "materials")) names->push_back(word(m, "name"));
      c.materials = names;
    }
    return c;
  }
  struct Parts {
    std::optional<EventText> event;
    std::optional<std::string> cond;
    Strings cost, effect;
  };
  static bool castsAsTrigger(const Json& s) { return is(field(s, "kind"), "default") && s.contains("when"); }
  Parts parts(const Json& s, const Json* card, Context& c) const {
    Parts out;
    const bool triggers = is(field(s, "kind"), "trigger") || castsAsTrigger(s);
    const Json &when = field(s, "when"), &effect = field(s, "effect");
    if (triggers) c.eventThing = eventThing(when, c);
    // the untouched summon node a summon card's default spell starts with
    const Json* frame = card ? &field(catalog.at("frames"), word(*card, "frame").c_str()) : nullptr;
    if (frame && is(field(s, "kind"), "default") && Json::array({at(effect, 0)}) == field(*frame, "effect")) {
      out.effect = all(effect, 1, c);
      out.effect.insert(out.effect.begin(), "Summon the described " +
                                                std::string(is((*card)["frame"], "summonEnchantment") ? "enchantment" : "unit"));
    } else {
      out.effect = all(effect, 0, c);
    }
    out.cost = all(field(s, "cost"), 0, c);
    if (triggers) out.event = yes(when) ? event(when, c) : EventText{};
    if (yes(field(s, "cond"))) out.cond = cond(s["cond"], c);
    return out;
  }
  static std::string youMay(const std::string& main) {
    const std::string s = lower(main);
    bool subject = !s.empty() && (s[0] == '(' || (s[0] >= '0' && s[0] <= '9'));
    for (const std::string_view x :
         {"your foe", "the ", "this ", "it ", "its ", "each ", "one of ", "up to ", "target ", "summons ", "foe ", kEmpty})
      subject |= starts(s, x);
    return subject ? "you may: " : "you may ";
  }
  static std::string sentenceList(const Strings& l) {
    std::string out;
    for (std::size_t i = 0; i < l.size(); ++i) out += i ? ". " + l[i] : low(l[i]);
    return out.empty() ? "do nothing" : out;
  }
  static std::string upAll(const Strings& l) {
    Strings out;
    for (const std::string& s : l) out.push_back(up(s));
    return joined(out, ". ");
  }
  static std::string costText(const Strings& l) {
    Strings out;
    for (const std::string& s : l) out.push_back(low(s));
    return joined(out, ", ");
  }
  static std::string kindWord(const Json& s) {
    const Json& k = field(s, "kind");
    return is(k, "activate") ? "Activate" : is(k, "trigger") ? "Trigger" : is(k, "passive") ? "Passive" : "";
  }
  Strings heads(const Json& s, const Json* card) const {
    Strings out;
    const Json& role = field(s, "role");
    if (yes(role))
      out.push_back("no HP");
    else if (!field(s, "hp").is_null() && !is(field(s, "kind"), "default"))
      out.push_back("HP " + plain(s["hp"]));
    if (yes(field(s, "oncePerTurn")) || is(role, "value") || is(role, "combat")) out.push_back("once per turn");
    if (yes(field(s, "oneOrMore"))) out.push_back("once for one or more at a time");
    const Json& in = field(s, "in");
    if (in.is_array() && !kindWord(s).empty()) {
      const Json& frame = field(catalog.at("frames"), card ? word(*card, "frame").c_str() : "spell");
      if (in != field(frame, "where")) {
        static const std::map<std::string, std::string> where = {
            {"hand", "in hand"},      {"board", "on the board"}, {"support", "beneath a main summon"},
            {"gy", "in the GY"},      {"exile", "in exile"},     {"deck", "in the deck"},
            {"stack", "on the stack"}};
        Strings l;
        for (const Json& p : in) {
          const auto it = where.find(plain(p));
          l.push_back(it == where.end() ? plain(p) : it->second);
        }
        out.push_back(joined(l, " or "));
      }
    }
    return out;
  }
  std::string material(const Json& m, Context c) const {
    if (!yes(field(m, "where"))) return "any";
    c.material = word(m, "name");
    return put(m["where"], c, "bare");
  }

  // the nodes of a spell as an indented tree: [{d: depth, t: text}]
  void treeLines(const Json& n, int depth, const std::string& label, Json& out) const {
    if (n.is_null()) return;
    const std::string pre = label.empty() ? "" : label + ": ";
    const Json* d = n.is_array() ? node(n) : nullptr;
    if (!d) return out.push_back({{"d", depth}, {"t", pre + raw(n)}});
    if (name(n) == "value") return out.push_back({{"d", depth}, {"t", pre + plain(at(n, 1))}});
    Strings line;
    std::vector<std::pair<const Json*, std::string>> below;
    for (std::size_t i = 1; i < n.size(); ++i) {
      const Json* a = argAt(*d, i);
      if (!a || is(a->at("kind"), "slot"))
        below.emplace_back(&n[i], a ? word(*a, "n") : "");
      else if (!n[i].is_null() && !is(n[i], ""))
        line.push_back(is(a->at("kind"), "lit") && !is(field(*a, "t"), "num") ? "\"" + plain(n[i]) + "\"" : plain(n[i]));
    }
    out.push_back({{"d", depth}, {"t", pre + word(*d, "label") + (line.empty() ? "" : " (" + joined(line, ", ") + ")")}});
    for (const auto& [k, l] : below) treeLines(*k, depth + 1, l, out);
  }
  Json nodeLines(const Json& s, const std::string& part) const {
    Json out = Json::array();
    const auto list = [&](const char* title, const Json& l, const char* value) {
      Json lines = Json::array();
      bool any = false;
      if (l.is_array())
        for (const Json& x : l) {
          if (value && std::string_view(value) == "value" && field(x, value).is_null()) continue;
          any = true;
          treeLines(value ? field(x, value) : x, 1, value ? word(x, "name") : "", lines);
        }
      if (!any) return;
      out.push_back({{"d", 0}, {"t", title}});
      for (Json& x : lines) out.push_back(std::move(x));
    };
    const auto single = [&](const char* title, const char* k) {
      if (!field(s, k).is_null()) list(title, Json::array({s[k]}), nullptr);
    };
    if (part == "condition") {
      single("condition", "condition");
    } else if (part == "materials") {
      list("materials", field(s, "materials"), "where");
    } else {
      single("when", "when");
      single("if", "cond");
      list("cost", field(s, "cost"), nullptr);
      list("params", field(s, "params"), "value");
      list(is(field(s, "kind"), "passive") ? "passive" : "do", field(s, "effect"), nullptr);
    }
    return out;
  }
};

// ---- the nodes with words of their own
Phrase CardText::Words::addMap(const Json& n, const Context& c) const {
  if (!is(at(n, 2), "spellsOf")) return byTemplate(n, c);
  static const std::map<std::string, std::string> untils = {{"turnEnd", " until end of turn"},
                                                            {"passingPut", " until the Passing spell is put on the stack"},
                                                            {"leaves", " until it leaves the board"},
                                                            {"myTurnEnd", " until the end of your next turn"},
                                                            {"foeTurnEnd", " until the end of your foe's next turn"}};
  const auto u = untils.find(plain(at(n, 4)));
  const std::string until = u == untils.end() ? "" : u->second, who = put(at(n, 1), c, "each");
  const Json& to = at(n, 3);
  const auto older = [](const Json& x) { return name(x) == "previousValue"; };
  if (name(to) == "union" && std::any_of(to.begin() + 1, to.end(), older)) {  // it keeps its spells and gains more
    Strings more;
    for (std::size_t i = 1; i < to.size(); ++i)
      if (!older(to[i])) more.push_back(put(to[i], c, "bare"));
    return sentences({up(who) + (lower(who) == "you" ? " gain " : " gains ") + joined(more, " and ") + until});
  }
  if (name(to) == "noObjects") return sentences({up(who) + " loses all its spells" + until});
  return sentences({up(who) + " loses all its spells and has " + put(to, c, "bare") + until});
}

// a map on something the game does: what happens then
Phrase CardText::Words::passiveMap(const Json& n, const Context& c) const {
  const std::string rule = plain(at(n, 2));
  if (rule == "spellsOf") return addMap(Json::array({"addMap", at(n, 1), "spellsOf", at(n, 3), "never"}), c);
  const std::string who = put(at(n, 1), c, "each");
  if (rule == "summonAs") {
    const Json& to = at(n, 3);
    const std::string what = name(to) == "string" && yes(at(to, 1)) ? "a Lesser " + cardName(to[1]) : put(to, c, "bare");
    return sentences({"If " + who + " would summon a unit, " + what + " is summoned instead"});
  }
  static const std::map<std::string, std::pair<std::string, std::string>> leads = {
      {"whenMainLeaves", {"When ", " leaves the board: "}},
      {"whenDamageDealt", {"Whenever ", " deals damage (even 0): "}},
      {"whenLifeGained", {"Whenever ", " gains life (at once, not on the stack): "}},
      {"whenCannotDraw", {"If ", " would draw from an empty deck, instead of losing: "}}};
  const auto lead = leads.find(rule);
  if (lead == leads.end()) return byTemplate(n, c);
  const bool you = lower(who) == "you";
  if (rule == "whenCannotDraw" && at(n, 3) == Json::array({"value", 0}))
    return sentences({(you ? "You don't lose" : up(who) + " doesn't lose") + " by drawing from an empty deck"});
  Context in = c;
  in.acts = rule;
  const std::string does = bodyOf(sentsOf(read(at(n, 3), in)));
  if (rule == "whenLifeGained" && you) return sentences({"Whenever you gain life (at once, not on the stack): " + does});
  return sentences({lead->second.first + who + lead->second.second + does});
}

Phrase CardText::Words::then(const Json& n, const Context& c) const {
  Strings out, ifs;  // checks: what comes after them happens only if they hold
  for (std::size_t i = 1; i < n.size(); ++i) {
    const Json* d = node(n[i]);
    if (d && is(d->at("ret"), "num")) {
      ifs.push_back(cond(n[i], c));
      continue;
    }
    const bool force = name(n[i]) == "force";
    Strings s = stmts(force ? at(n[i], 1) : n[i], c);
    if (s.empty()) continue;
    if (!ifs.empty() && !force) {
      s[0] = (out.empty() ? "If " : "Then if ") + joined(ifs, " and ") + ", " + low(s[0]);
      ifs.clear();
    } else if (!out.empty()) {
      s[0] = (force ? "Then, in any case, " : "Then ") + low(s[0]);
    } else if (force) {
      s[0] = "In any case, " + low(s[0]);
    }
    out.insert(out.end(), s.begin(), s.end());
  }
  if (!ifs.empty()) out.push_back((out.empty() ? "Check that " : "Then check that ") + joined(ifs, " and "));
  return sentences(std::move(out));
}

Phrase CardText::Words::param(const Json& n, const Context& c) const {
  const std::string key = plain(at(n, 1));
  if (c.args)
    if (const auto it = c.args->find(key); it != c.args->end()) return it->second;
  if (!c.material.empty() && c.material == key) return one("it", "its", "material");
  if (c.materials && std::find(c.materials->begin(), c.materials->end(), key) != c.materials->end())
    return one("material \"" + key + "\"", "", "material");
  const Json* p = nullptr;
  if (c.params && c.params->is_array())
    for (const Json& x : *c.params)
      if (!p && word(x, "name") == key) p = &x;
  if (!p) return one("the noted " + key);  // kept by remember
  const Json& value = field(*p, "value");
  if (value.is_null()) {
    Phrase e = one("the \"" + key + "\" parameter");
    e.empty = true;
    return e;
  }
  const bool target = name(value) == "target";
  if (target && c.seen)
    if (const auto it = c.seen->find(key); it != c.seen->end()) return one("that " + it->second.noun, "", it->second.noun);
  Context in = c;
  in.args = nullptr;
  const Phrase full = read(value, in);
  if (target && full.single && c.seen) (*c.seen)[key] = full;  // written in full once
  return full;
}

// a capsule runs a card's spell, a check is a value: worded in place, with what is passed as its parameters
Phrase CardText::Words::inside(const Json& n, const Context& c, bool check) const {
  const Json* card = at(n, 1).is_string() ? cardOf(n[1].get<std::string>()) : nullptr;
  const Json& spell = card ? field(*card, "defaultSpell") : kNull;
  const Json& effect = field(spell, "effect");
  if (!spell.is_object() || c.depth >= kMaxCapsule || (check && at(effect, 0).is_null() && effect.size() == 0)) {
    if (check) return plainPhrase("the check \"" + cardName(at(n, 1)) + "\"");
    Strings args;
    for (std::size_t i = 2; i < n.size(); ++i) args.push_back(put(n[i], c, "bare"));
    return sentences({"Cast the spell of \"" + cardName(at(n, 1)) + "\"" + (args.empty() ? "" : " with " + listed(args))});
  }
  auto args = std::make_shared<std::map<std::string, Phrase>>();
  for (std::size_t i = 2; i < n.size(); ++i)
    if (name(n[i]) == "arg") (*args)[plain(at(n[i], 1))] = read(at(n[i], 2), c);
  Context in = c;
  in.args = args;
  in.params = &field(spell, "params");
  in.depth = c.depth + 1;
  in.materials = nullptr;
  in.material.clear();
  if (check) return read(effect[0], in);
  in.seen = std::make_shared<std::map<std::string, Phrase>>();
  return sentences(all(effect, 0, in));
}

void CardText::Words::structure() {
  using C = const Context&;
  using N = const Json&;
  const auto add = [this](const char* id, std::function<Phrase(N, C)> f) { own[id] = std::move(f); };
  const auto choice = [](N who) { return std::string(is(who, "foe") ? "your foe's" : "your"); };
  const auto without = [](C c) {
    Context in = c;
    in.it.reset();
    return in;
  };
  const auto after = [](Phrase s, const std::string& more) {  // the same set, with something said after it
    s = many(sgOf(s) + more, plOf(s) + more, s.noun);
    return s;
  };
  add("anyEvent", [this](N n, C c) {
    const EventText e = event(n, c);
    return plainPhrase(e.lead + " " + e.clause);
  });
  add("value", [](N n, C) {
    Phrase p = plainPhrase(plain(at(n, 1)), true);
    if (at(n, 1).is_number()) p.lit = n[1].get<double>();
    return p;
  });
  add("string", [](N n, C) { return plainPhrase("\"" + plain(at(n, 1)) + "\"", true); });
  add("self", [](N, C c) {
    return c.self == "summon" ? one("this summon", "", "summon")
           : c.self == "both" ? one("this", "", "object")
                              : one("this card", "", "card");
  });
  add("it", [](N, C c) { return c.it ? *c.it : one("it", "its", "object"); });
  add("outerIt", [](N, C) { return one("that object", "", "object"); });
  add("union", [this](N n, C c) {
    Strings l;
    bool named = true;
    for (std::size_t i = 1; i < n.size(); ++i) {
      const Phrase p = read(n[i], c);
      named &= p.single;
      l.push_back(p.single ? sgOf(p) : plOf(p));
    }
    std::string sg = joined(l, " or ");
    if (starts(sg, "target ")) sg.erase(0, 7);
    Phrase p = many(sg, joined(l, " and "), "object");
    p.members = named;
    return p;
  });
  add("players", [](N n, C) { return is(at(n, 1), "any") ? many("player", "players", "player") : playerWord(at(n, 1)); });
  add("player", [](N n, C) { return playerWord(at(n, 1)); });
  for (const char* who : {"owner", "controller"})
    add(who, [this, who](N n, C c) {
      const std::string p = put(at(n, 1), c, "poss") + " " + who;
      return playerPhrase(p, p + "'s");
    });
  add("eventAmount", [](N, C) { return plainPhrase("that amount", true); });
  add("previousValue", [](N, C c) { return c.acts.empty() ? plainPhrase("the previous value", true) : sentences({}); });
  add("endThisMap", [](N, C) {
    Phrase p = plainPhrase("nothing, once");
    p.single = true;
    return p;
  });
  add("eventObj", [](N n, C c) {
    return is(at(n, 1), "source") ? one("the source of that", "its source", "source")
                                  : one(c.eventThing ? *c.eventThing : "that object", "", "object");
  });
  add("summons", [](N n, C) {
    const std::string role = plain(at(n, 2));
    return kindOf("summon", "summons",
                  spaced({is(at(n, 1), "foe") ? "foe" : "", role == "lesser" ? "Lesser"
                                                            : role == "all"  ? ""
                                                                             : role}),
                  is(at(n, 1), "me") ? "you control" : "");
  });
  add("cards", [this](N n, C c) {
    const std::string pile = plain(at(n, 2));
    return kindOf("card", "cards", "",
                  "in " + put(at(n, 1), c, "poss") + " " +
                      (pile == "gy"      ? "GY"
                       : pile == "extra" ? "extra deck"
                                         : pile));
  });
  add("zones", [](N n, C) {
    const auto word = [&](std::size_t i) { return is(at(n, i), "any") ? "" : plain(at(n, i)); };
    return kindOf("zone", "zones", spaced({word(3), word(2)}),
                  is(at(n, 1), "me")    ? "on your side"
                  : is(at(n, 1), "foe") ? "on your foe's side"
                                        : "");
  });
  add("stackObjects", [](N n, C) {
    const std::string k = plain(at(n, 1));
    return kindOf(k == "any" ? "object" : k, k == "any" ? "objects" : k == "ability" ? "abilities" : k + "s", "", "on the stack");
  });
  add("target", [this](N n, C c) {
    const Phrase s = read(at(n, 2), c), k = read(at(n, 3), c);
    const std::string by = is(at(n, 1), "foe") ? " (chosen by your foe)" : "", sg = "target " + sgOf(s) + by;
    const bool upTo = is(at(n, 4), "optional");
    if (k.lit && *k.lit == 1) return noEach(one(upTo ? "up to 1 " + sg : sg, "", s.noun));
    return noEach(many(sg, (upTo ? "up to " : "") + fmt(k, "num") + " target " + plOf(s) + by, s.noun));
  });
  add("pick", [this, choice](N n, C c) {
    const Phrase s = read(at(n, 2), c), k = read(at(n, 3), c);
    const std::string upTo = is(at(n, 5), "optional") ? "up to " : "", of = " of " + choice(at(n, 1)) + " choice";
    if (k.lit && *k.lit == 1)
      return noEach(one(s.members ? upTo + "one of " + s.pl + " (" + choice(at(n, 1)) + " choice)" : upTo + "1 " + sgOf(s) + of,
                        "", s.noun));
    return noEach(many(sgOf(s) + of, upTo + fmt(k, "num") + " " + plOf(s) + of, s.noun));
  });
  add("filter", [this, without](N n, C c) {
    Phrase s = read(at(n, 1), c);
    const std::string where = " where " + cond(at(n, 2), without(c)), sg = sgOf(s) + where, pl = plOf(s) + where;
    s.set = true;
    s.sg = sg;
    s.pl = pl;
    return s;
  });
  add("adjacent", [this](N n, C c) {
    const std::string to = put(at(n, 1), c, "each");
    return many("zone or summon adjacent to " + to, "zones and summons adjacent to " + to, "object");
  });
  add("nthOldest", [this](N n, C c) {
    N from = at(n, 1);
    if (name(from) == "cards" && is(at(from, 2), "deck") && at(n, 2) == Json::array({"count", from}))
      return one("the top card of " + put(at(from, 1), c, "poss") + " deck", "", "card");
    const Phrase s = read(from, c);
    return one("the " + sgOf(s) + " at position " + put(at(n, 2), c, "num"), "", s.noun);
  });
  add("except", [this, after](N n, C c) {
    const Phrase s = read(at(n, 1), c), x = read(at(n, 2), c);
    if (s.single) return one(text(s) + " (not " + (x.single || x.sg.empty() ? text(x) : art(x.sg)) + ")", "", s.noun);
    return after(s, " other than " + fmt(x, "each"));
  });
  add("intersect", [this](N n, C c) {
    const bool adjacent = name(at(n, 1)) == "adjacent";
    const Phrase s = read(at(n, adjacent ? 2 : 1), c);
    const std::string w = adjacent ? " adjacent to " + put(at(n[1], 1), c, "each") : " that are also " + put(at(n, 2), c, "pl"),
                      w1 = adjacent ? w : " that is also one of the " + put(at(n, 2), c, "pl");
    return many(sgOf(s) + w1, plOf(s) + w, s.noun.empty() ? "object" : s.noun);
  });
  add("zoneOf", [this](N n, C c) {
    const Phrase x = read(at(n, 1), c);
    return x.single ? one("the zone of " + text(x), "", "zone") : many("zone of " + sgOf(x), "zones of " + plOf(x), "zone");
  });
  add("summonsIn", [this](N n, C c) {
    const std::string adj = is(at(n, 2), "main") ? "main " : is(at(n, 2), "support") ? "support " : "";
    return kindOf(adj + "summon", adj + "summons", "", "in " + put(at(n, 1), c, "each"));
  });
  add("summonedOnTopOf", [this](N n, C c) { return one("the summon covered by " + put(at(n, 1), c, "each"), "", "summon"); });
  add("printedSpells", [this](N n, C) { return one("the spells of " + cardName(at(n, 1)), "", "spell"); });
  add("spellsOfKind", [this](N n, C c) {
    const std::string k = is(at(n, 2), "all") ? "" : plain(at(n, 2)) + " ";
    if (name(at(n, 3)) == "string")
      return one("the " + k + "spell \"" + plain(at(n[3], 1)) + "\" of " + put(at(n, 1), c, "each"), "", "spell");
    return one("the " + k + "spells of " + put(at(n, 1), c, "pl"), "", "spell");
  });
  add("noObjects", [](N, C) { return one("nothing", "", "object"); });
  add("eventSpell", [](N, C) { return one("the spell it happened in", "", "object"); });
  add("callArg", [](N n, C c) {
    const std::string k = plain(at(n, 1));
    if (c.acts == "whenDamageDealt" && k != "n") return one(k == "source" ? "the source" : "the damaged object", "", "object");
    if (c.acts == "whenLifeGained" && k == "n") return plainPhrase("the life gained", true);
    if (c.acts == "whenCannotDraw" && k == "n") return plainPhrase("the number of cards missing", true);
    return plainPhrase(k + " (call argument)", true);
  });
  add("addMap", [this](N n, C c) { return addMap(n, c); });
  add("passiveMap", [this](N n, C c) { return passiveMap(n, c); });
  add("pickMaterials", [this, choice](N n, C c) {
    const std::string card = put(at(n, 2), c, "each"), from = put(at(n, 3), c, "pl"),
                      must = at(n, 4).is_null() ? "" : ", including " + put(n[4], c, "each");
    const std::string t = "the materials of " + card + " (" + choice(at(n, 1)) + " choice among " + from + must + ")";
    return noEach(many(t, t, "material"));
  });
  add("shuffled", [this, after](N n, C c) {
    const Phrase s = read(at(n, 1), c);
    Phrase p = noEach(after(s, " in a random order"));
    p.single = s.single;
    return p;
  });
  add("randomOf", [this](N n, C c) {
    const Phrase s = read(at(n, 1), c), k = read(at(n, 2), c);
    if (k.lit && *k.lit == 1) return noEach(one("1 random " + sgOf(s), "", s.noun));
    const std::string t = fmt(k, "num") + " random " + plOf(s);
    return noEach(many(t, t, s.noun));
  });
  add("pickTotal", [this, choice, without](N n, C c) {
    const Phrase s = read(at(n, 2), c);
    const std::string worth = put(at(n, 3), without(c), "bare"), least = put(at(n, 4), c, "bare");
    const std::string t = plOf(s) + (is(at(n, 5), "different") ? " with different names" : "") + " of " + choice(at(n, 1)) +
                          " choice, whose " + worth + " adds up to " + least + " or more (none that could be left out)";
    return noEach(many(t, t, s.noun));
  });
  add("drawnByThis", [](N, C) { return kindOf("card", "cards", "", "drawn this way"); });
  add("materialsOf",
      [this](N n, C c) { return kindOf("material", "materials", "", "used to summon " + put(at(n, 1), c, "each")); });
  add("cardOf", [this](N n, C c) { return kindOf("card", "cards", "", "that summoned " + put(at(n, 1), c, "each")); });
  add("closestZones", [this, after](N n, C c) {
    const Phrase s = read(at(n, 2), c);
    return after(s, " closest to " + put(at(n, 1), c, "each"));
  });
  for (const auto& [id, label] : std::initializer_list<std::pair<const char*, const char*>>{{"power", "power"},
                                                                                            {"lastPower", "last power"},
                                                                                            {"printedPower", "printed power"},
                                                                                            {"printedHp", "printed HP"},
                                                                                            {"hp", "HP"},
                                                                                            {"stackHp", "stack HP"}})
    add(id, [this, label = std::string(label)](N n, C c) {
      const Phrase p = read(at(n, 1), c);
      return plainPhrase(p.single || !p.set ? fmt(p, "poss") + " " + label : "the total " + label + " of " + p.pl);
    });
  for (const auto& [id, sign] :
       std::initializer_list<std::pair<const char*, const char*>>{{"add", " + "}, {"subtract", " - "}, {"multiply", " × "}})
    add(id, [this, sign = std::string(sign)](N n, C c) {
      Strings l;
      for (std::size_t i = 1; i < n.size(); ++i) l.push_back(put(n[i], c, "op"));
      Phrase p = plainPhrase(joined(l, sign));
      p.op = true;
      return p;
    });
  for (const auto& [id, lead] :
       std::initializer_list<std::pair<const char*, const char*>>{{"min", "the lowest of "}, {"max", "the highest of "}})
    add(id, [this, lead = std::string(lead)](N n, C c) {
      Strings l;
      for (std::size_t i = 1; i < n.size(); ++i) l.push_back(put(n[i], c, "bare"));
      std::string t = joined(l, ", ");
      if (const auto comma = t.rfind(','); comma != std::string::npos && comma + 1 < t.size() && t[comma + 1] == ' ')
        t.replace(comma, 2, " and ");
      return plainPhrase(lead + t);
    });
  add("and", [this](N n, C c) {
    Strings l;
    for (std::size_t i = 1; i < n.size(); ++i) l.push_back(name(n[i]) == "or" ? "(" + cond(n[i], c) + ")" : cond(n[i], c));
    return plainPhrase(listed(l));
  });
  add("or", [this](N n, C c) {
    Strings l;
    for (std::size_t i = 1; i < n.size(); ++i) l.push_back(put(n[i], c, "bare"));
    return plainPhrase(joined(l, " or "));
  });
  add("readWhenPut", [this](N n, C c) { return plainPhrase(put(at(n, 1), c, "bare") + " (read when cast)"); });

  // ---- statements
  add("then", [this](N n, C c) { return then(n, c); });
  add("combine", [this](N n, C c) { return sentences(all(n, 1, c)); });
  add("if", [this](N n, C c) {
    const std::string when = cond(at(n, 1), c);  // in order: a target is written in full only the first time
    Strings out{"If " + when + ", " + bodyOf(stmts(at(n, 2), c))};
    if (const Strings other = stmts(at(n, 3), c); !other.empty()) out.push_back("Otherwise, " + bodyOf(other));
    return sentences(std::move(out));
  });
  add("forEach", [this](N n, C c) {
    const Phrase s = read(at(n, 1), c);
    const std::string lead = !s.set     ? "For " + text(s)
                             : s.noEach ? "For each of " + text(s)
                                        : (s.single ? "For " : "For each ") + s.sg;
    return sentences({lead + ": " + bodyOf(stmts(at(n, 2), c))});
  });
  add("forPicked", [this](N n, C c) {
    const Phrase s = read(at(n, 2), c), k = read(at(n, 3), c);
    const bool single = k.lit && *k.lit == 1;
    return sentences({(is(at(n, 1), "foe") ? "Your foe chooses " : "Choose ") +
                      (single ? "1 " + sgOf(s) : fmt(k, "num") + " " + plOf(s)) + (single ? ": " : "; for each: ") +
                      bodyOf(stmts(at(n, 4), c))});
  });
  for (const char* id : {"choose", "chooseNow"})
    add(id, [this](N n, C c) {
      Strings modes;
      for (std::size_t i = 2; i < n.size(); ++i) modes.push_back(bodyOf(stmts(n[i], c)));
      return sentences({std::string(is(at(n, 1), "foe") ? "Your foe chooses one" : "Choose one") + " — " + joined(modes, " • ")});
    });
  add("mode", [this](N n, C c) {
    const Phrase when = read(at(n, 1), c);
    const std::string does = bodyOf(stmts(at(n, 2), c));
    return sentences({when.lit && *when.lit != 0 ? does : "if " + fmt(when, "bare") + ": " + does});
  });
  add("repeat", [this](N n, C c) {
    const Phrase k = read(at(n, 1), c);
    const std::string times = k.lit ? plainText(Json(*k.lit)) + " time" + (*k.lit == 1 ? "" : "s") : "(" + text(k) + ") times";
    return sentences({"Repeat " + times + ": " + bodyOf(stmts(at(n, 2), c))});
  });
  add("secretly", [this](N n, C c) {
    return sentences({"In secret (only " + std::string(is(at(n, 1), "foe") ? "your foe knows" : "you know") +
                      "): " + bodyOf(stmts(at(n, 2), c))});
  });
  add("loop",
      [this](N n, C c) { return sentences({up(bodyOf(stmts(at(n, 1), c))) + "; if all of that happened, repeat this"}); });
  add("force", [this](N n, C c) {
    Strings s = stmts(at(n, 1), c);
    if (!s.empty()) s[0] = "In any case, " + low(s[0]);
    return sentences(std::move(s));
  });
  add("note", [](N, C) { return sentences({}); });

  // ---- parameters, capsules, maps
  add("param", [this](N n, C c) { return param(n, c); });
  add("orElse", [this](N n, C c) {
    const Phrase a = read(at(n, 1), c);
    if (!c.acts.empty() && a.sentences) {
      Strings out = a.sents;
      for (const std::string& s : stmts(at(n, 2), c)) out.push_back("If that did not happen, " + low(s));
      return sentences(std::move(out));
    }
    return a.empty ? read(at(n, 2), c) : a;
  });
  add("arg", [this](N n, C c) { return plainPhrase(plain(at(n, 1)) + " = " + put(at(n, 2), c, "bare")); });
  add("capsule", [this](N n, C c) { return inside(n, c, false); });
  add("check", [this](N n, C c) { return inside(n, c, true); });
  add("map", [this](N n, C c) {
    const auto label = [&](N id) { return nodes.contains(plain(id)) ? plain(id) : cardName(id); };
    const std::string tail = " (with " + label(at(n, 1)) + " read as " + label(at(n, 2)) + ")";
    Phrase d = read(at(n, 3), c);
    if (!d.sentences) return plainPhrase(fmt(d, "bare") + tail);
    if (!d.sents.empty()) d.sents.back() += tail;
    return sentences(d.sents);
  });
}

CardText::Words::Words(const Json& c, std::function<const Json*(const std::string&)> card) : catalog(c), cardOf(std::move(card)) {
  for (const Json& n : catalog.at("nodes")) nodes[n.at("id").get<std::string>()] = &n;
  structure();
}

CardText::CardText(const Json& catalog, std::function<const Json*(const std::string&)> card)
    : w_(std::make_unique<const Words>(catalog, std::move(card))) {}
CardText::~CardText() = default;

std::string CardText::expr(const Json& tree) const {
  const Phrase p = w_->read(tree, w_->context(nullptr, nullptr));
  return p.sentences ? joined(p.sents, ". ") : text(p);
}

Json CardText::swapped(const Json& t) const {
  if (name(t).empty()) return t;
  const Json* d = w_->node(t);
  Json out = t;
  for (std::size_t i = 1; i < out.size(); ++i) {
    const Json* a = d ? Words::argAt(*d, i) : nullptr;
    if (a && is(a->at("kind"), "enum"))
      out[i] = is(t[i], "me") ? Json("foe") : is(t[i], "foe") ? Json("me") : t[i];
    else if (!a || !is(a->at("kind"), "lit"))
      out[i] = swapped(t[i]);
  }
  return out;
}

CardText::SpellText CardText::spell(const Json& s, const Json* card) const {
  Context c = w_->context(&s, card);
  SpellText out;
  out.kind = word(s, "kind");
  std::string b;
  if (out.kind == "rule") {
    Strings l;
    if (yes(field(s, "condition"))) l.push_back("If " + w_->put(s["condition"], c, "bare"));
    for (const Json& m : field(s, "materials")) l.push_back("Material \"" + word(m, "name") + "\": " + w_->material(m, c));
    out.head = {"Summon rule"};
    out.body = joined(l, ". ") + (l.empty() ? "" : ".");
    out.text = "Summon rule: " + out.body;
    return out;
  }
  if (const std::string k = Words::kindWord(s); !k.empty()) out.head.push_back(k);
  if (const std::string n = word(s, "name"); !n.empty()) out.head.push_back("\"" + n + "\"");
  for (std::string& h : w_->heads(s, card)) out.head.push_back(std::move(h));
  const Words::Parts p = w_->parts(s, card, c);
  if (out.kind == "passive") {
    b = Words::upAll(p.effect);
  } else {
    const std::string main = (p.cost.empty() ? "" : Words::costText(p.cost) + "; ") + Words::sentenceList(p.effect);
    if (p.event) {
      b = p.event->lead + " " + p.event->clause + ", " + (p.cond ? "if " + *p.cond + ", " : "") +
          (Words::castsAsTrigger(s) ? "you may cast this card. " + up(main)
                                    : (yes(field(s, "may")) ? Words::youMay(main) : "") + main);
    } else {
      b = (p.cond ? "If " + *p.cond + ": " : "") + main;
      if (const std::string speed = word(s, "speed"); !speed.empty() && speed != "Slow") b = speed + ". " + up(b);
    }
  }
  out.body = up(b) + (b.empty() ? "" : ".");
  out.text = out.head.empty() ? out.body : joined(out.head, ", ") + ": " + out.body;
  return out;
}

Json CardText::spellBoxes(const Json& s, const Json* card) const {
  Context c = w_->context(&s, card);
  const auto box = [&](const std::string& kind, const char* label, const char* written, Json lines, const char* part) {
    const Json& w = field(s, written);
    return Json{{"kind", kind},
                {"label", label},
                {"name", ""},
                {"head", Json::array()},
                {"written", yes(w) ? field(w, "text") : kNull},
                {"lines", std::move(lines)},
                {"nodes", w_->nodeLines(s, part)}};
  };
  const auto line = [](const char* k, const std::string& t) { return Json{{"k", k}, {"t", t}}; };
  Json lines = Json::array();
  if (is(field(s, "kind"), "rule")) {
    Json out = Json::array();
    if (yes(field(s, "condition")))
      out.push_back(
          box("condition", "Condition", "desc", Json::array({line("if", up(w_->put(s["condition"], c, "bare")))}), "condition"));
    for (const Json& m : field(s, "materials")) lines.push_back(line("mat", word(m, "name") + ": " + w_->material(m, c)));
    if (!lines.empty()) out.push_back(box("materials", "Materials", "matDesc", lines, "materials"));
    return out;
  }
  const Words::Parts p = w_->parts(s, card, c);
  if (p.event)
    lines.push_back(
        line("when", p.event->lead + " " + p.event->clause + (Words::castsAsTrigger(s) ? ", you may cast this card" : "")));
  if (p.cond) lines.push_back(line("if", "If " + *p.cond));
  if (!p.cost.empty()) lines.push_back(line("cost", "Cost: " + Words::costText(p.cost)));
  std::string effect = is(field(s, "kind"), "passive") ? Words::upAll(p.effect) : Words::sentenceList(p.effect);
  if (effect.empty()) effect = kEmpty;
  const std::string main = (yes(field(s, "may")) ? Words::youMay(effect) : "") + effect;
  lines.push_back(line("effect", (lines.empty() ? up(main) : "Effect: " + main) + "."));
  const std::string label = Words::kindWord(s);
  Json b = box(word(s, "kind"), label.empty() ? "Spell" : label.c_str(), "desc", std::move(lines), "");
  b["name"] = word(s, "name");
  if (const std::string speed = word(s, "speed"); !speed.empty()) b["head"].push_back(speed);
  for (const std::string& h : w_->heads(s, card)) b["head"].push_back(h);
  return Json::array({std::move(b)});
}

std::vector<const Json*> CardText::spellList(const Json& c) {
  std::vector<const Json*> out;
  if (is(field(c, "frame"), "extraDeckUnit") && yes(field(c, "summonRule"))) out.push_back(&c["summonRule"]);
  if (!yes(field(c, "token")) && yes(field(c, "defaultSpell")) && field(c["defaultSpell"], "effect").is_array() &&
      !c["defaultSpell"]["effect"].empty())
    out.push_back(&c["defaultSpell"]);
  for (const char* l : {"activate", "trigger", "passive"})
    for (const Json& s : field(c, l)) out.push_back(&s);
  return out;
}
Json CardText::boxes(const Json& c) const {
  Json out = Json::array();
  for (const Json* s : spellList(c))
    for (Json& b : spellBoxes(*s, &c)) out.push_back(std::move(b));
  return out;
}

std::string CardText::typeLine(const Json& c) const {
  const Json& frame = field(w_->catalog.at("frames"), word(c, "frame").c_str());
  const bool token = yes(field(c, "token"));
  std::string first = (token ? "Lesser " : "") + (frame.is_object() ? word(frame, "label") : word(c, "frame"));
  Strings types, out;
  for (const Json& t : field(c, "types")) types.push_back(plain(t));
  if (!types.empty()) first += " — " + joined(types, ", ");
  out.push_back(first);
  const auto n = [&](const char* k) { return yes(field(c, k)) ? plain(c[k]) : "0"; };
  if (!token) out.push_back("Spell HP " + n("spellHp"));
  if (yes(field(frame, "power"))) out.push_back("Power " + n("summonPower"));
  if (yes(field(frame, "summon"))) out.push_back("HP " + n("summonHp"));
  return joined(out, " · ");
}
std::string CardText::card(const Json& c) const {
  const std::string called = word(c, "name").empty() ? word(c, "id") : word(c, "name");
  Strings out{called, typeLine(c)};
  const Json& d = field(c, "defaultSpell");
  if (field(d, "effect").is_array() && !d["effect"].empty()) out.push_back(spell(d, &c).text);
  if (is(field(c, "frame"), "extraDeckUnit") && yes(field(c, "summonRule"))) out.push_back(spell(c["summonRule"], &c).text);
  for (const char* l : {"activate", "trigger", "passive"})
    for (const Json& s : field(c, l)) out.push_back(spell(s, &c).text);
  return joined(out, "\n");
}

}  // namespace tpw
