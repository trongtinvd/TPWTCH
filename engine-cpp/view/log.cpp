#include "view/log.hpp"

#include <algorithm>
#include <cctype>
#include <cmath>
#include <map>
#include <vector>

namespace tpw::log {
namespace {

using Str = std::string;

const Json kNull;
const Json& at(const Json& j, const char* key) {
  if (!j.is_object()) return kNull;
  const auto it = j.find(key);
  return it == j.end() ? kNull : *it;
}
bool yes(const Json& j) {  // as JS reads a value in a condition
  if (j.is_null()) return false;
  if (j.is_boolean()) return j.get<bool>();
  if (j.is_number()) return j.get<double>() != 0;
  if (j.is_string()) return !j.get_ref<const Str&>().empty();
  return true;
}
Str text(const Json& j) {  // as JS writes a value into a text
  if (j.is_string()) return j.get<Str>();
  if (j.is_null()) return "undefined";
  if (j.is_number_float() && std::floor(j.get<double>()) == j.get<double>()) return std::to_string(j.get<long long>());
  if (j.is_array()) {
    Str out;
    for (const Json& x : j) out += (out.empty() ? "" : ",") + text(x);
    return out;
  }
  return j.dump();
}
bool is(const Json& j, const char* t) { return j.is_string() && j.get_ref<const Str&>() == t; }
bool isPlayer(const Json& j) { return j.is_number() && (j.get<double>() == 0 || j.get<double>() == 1); }
double number(const Json& j) { return j.is_number() ? j.get<double>() : 0; }
Str join(const Json& list, const Str& between, const std::function<Str(const Json&)>& say) {
  Str out;
  bool first = true;
  for (const Json& x : list) {
    out += (first ? "" : between) + say(x);
    first = false;
  }
  return out;
}

bool digits(const Str& s, std::size_t from, std::size_t to) {
  return from < to && std::all_of(s.begin() + static_cast<std::ptrdiff_t>(from), s.begin() + static_cast<std::ptrdiff_t>(to),
                                  [](char c) { return c >= '0' && c <= '9'; });
}
// a word a player should never read in a line: engine ids (c17, a20, t0, s3), zone keys (z1f2), stub ids, mode ids, card ids,
// node words, missing values
bool nodeWord(const Str& w) {
  const std::size_t n = w.size();
  if (n > 1 && Str("acst").find(w[0]) != Str::npos && digits(w, 1, n)) return true;
  if (n == 4 && w[0] == 'z' && (w[1] == '0' || w[1] == '1') && (w[2] == 'f' || w[2] == 'b') && digits(w, 3, 4)) return true;
  if (n == 9 && w[0] == 'h' && w.find_first_not_of("0123456789abcdef", 1) == Str::npos) return true;
  if (n > 4 && w.rfind("mode", 0) == 0 && digits(w, 4, n)) return true;
  const std::size_t line = w.find('_');  // 83_impermanences_watch
  if (line != Str::npos && digits(w, 0, line) && w.back() != '_' && w.find("__") == Str::npos &&
      w.find_first_not_of("abcdefghijklmnopqrstuvwxyz0123456789_", line) == Str::npos)
    return true;
  return w == "parameter" || w == "parameters" || w == "undefined" || w == "NaN" || w == "null";
}
bool plain(const Json& j) {
  if (j.is_null()) return false;
  const Str t = text(j);
  if (t.find("[object") != Str::npos || t.find("{\"") != Str::npos) return false;
  const auto letter = [](char c) { return std::isalnum(static_cast<unsigned char>(c)) != 0 || c == '_'; };
  for (std::size_t i = 0; i < t.size();) {
    std::size_t end = i;
    while (end < t.size() && letter(t[end])) ++end;
    if (end == i) {
      ++i;
      continue;
    }
    if (nodeWord(t.substr(i, end - i)) || (i == 0 && t.compare(end, 2, " {") == 0)) return false;
    i = end;
  }
  return true;
}
Str flat(const Json& j) {
  Str out;
  for (const char c : text(j)) {
    const bool space = c == ' ' || (c >= '\t' && c <= '\r');
    if (!space)
      out += c;
    else if (!out.empty() && out.back() != ' ')
      out += ' ';
  }
  if (!out.empty() && out.back() == ' ') out.pop_back();
  return out;
}
// generated card text in a player line only when it reads as plain words; "" = not
Str said(const Json& j) { return plain(j) ? flat(j) : Str(); }
Str up(Str t) {
  if (!t.empty() && t[0] >= 'a' && t[0] <= 'z') t[0] = static_cast<char>(t[0] - 'a' + 'A');
  return t;
}
Str hpLeft(const Json& ev, int sign) {
  if (!at(ev, "left").is_number()) return {};
  return ": " + text(Json(number(at(ev, "left")) - sign * number(at(ev, "n")))) + " → " + text(at(ev, "left")) + " HP";
}
Str reason(const Json& why) {
  static const std::map<Str, Str> words = {{"cost", "its cost cannot be paid"},  {"cond", "its condition is not met"},
                                           {"target", "no legal target"},        {"mode", "no mode can be chosen"},
                                           {"may", "its controller said no"},    {"once", "already used this turn"},
                                           {"forbidden", "an effect forbids it"}};
  const auto it = words.find(text(why));
  return it == words.end() ? text(why) : it->second;
}

struct Words {
  int seat;
  bool mine(const Json& p) const { return seat != kEverybody && isPlayer(p) && static_cast<int>(number(p)) == seat; }
  Str player(const Json& p) const {
    if (!isPlayer(p)) return text(p);
    if (seat == kEverybody) return "P" + std::to_string(static_cast<int>(number(p)) + 1);
    return mine(p) ? "you" : "your foe";
  }
  Str Player(const Json& p) const { return up(player(p)); }
  Str poss(const Json& p) const { return seat == kEverybody ? player(p) + "'s" : mine(p) ? "your" : "your foe's"; }
  Str s(const Json& p) const { return mine(p) ? "" : "s"; }  // "you draw" / "your foe draws"
  Str zone(const Json& r) const {
    static const char* const fingers[] = {"thumb", "index", "middle", "ring", "pinky"};
    return poss(at(r, "owner")) + " " + fingers[static_cast<int>(number(at(r, "column"))) % 5] + " " + text(at(r, "row"));
  }
  Str name(const Json& r) const {
    if (r.is_null()) return "?";
    if (!r.is_object()) return text(r);
    if (!at(r, "player").is_null()) return player(at(r, "player"));
    if (!at(r, "zone").is_null()) return zone(r);
    if (!at(r, "text").is_null()) return text(at(r, "text"));
    if (yes(at(r, "hidden"))) return "a hidden card";
    if (!at(r, "name").is_null()) return text(at(r, "name"));
    return at(r, "raw").is_null() ? "?" : text(at(r, "raw"));
  }
  Str place(const Json& pl) const {
    if (!pl.is_object()) return "?";
    const Str where = text(at(pl, "at"));
    if (where == "board") {
      const Json& role = at(pl, "role");
      return (yes(at(pl, "zone")) ? zone(at(pl, "zone")) : "the board") +
             (yes(role) && !is(role, "main") ? " (" + text(role) + ")" : "");
    }
    static const std::map<Str, Str> piles = {
        {"gy", "GY"}, {"deck", "deck"}, {"hand", "hand"}, {"exile", "exile"}, {"extra", "extra deck"}};
    const auto it = piles.find(where);
    if (it != piles.end() && isPlayer(at(pl, "owner")))
      return poss(at(pl, "owner")) + " " + it->second + (yes(at(pl, "down")) ? " face down" : "");
    return where == "none" ? "nowhere" : where == "stack" ? "the stack" : where;
  }
  Str list(const Json& rs) const {
    return rs.is_array() && !rs.empty() ? join(rs, ", ", [&](const Json& x) { return name(x); }) : "nothing";
  }
  Str until(const Json& u) const {
    const Str t = u.is_string() ? u.get<Str>() : Str();
    if (t == "turnEnd:0" || t == "turnEnd:1") return " until " + poss(Json(t[8] - '0')) + " turn ends";
    if (t == "turnEnd") return " until the end of the turn";
    if (t == "passingPut") return " until the Passing spell is put on the stack";
    return t == "leaves" ? " until it leaves the board" : "";
  }
  // what a move started or ended: passives that start / stop working, effects on it that end
  Str moveEffects(const Json& ev) const {
    Str out;
    const auto add = [&](const Str& t) { out += (out.empty() ? " — " : "; ") + t; };
    if (yes(at(ev, "passivesOn"))) add("its passives start: " + join(at(ev, "passivesOn"), ", ", text));
    if (yes(at(ev, "passivesOff"))) add("its passives stop: " + join(at(ev, "passivesOff"), ", ", text));
    if (yes(at(ev, "mapsEnded")))
      add("effects on it end: " + join(at(ev, "mapsEnded"), ", ", [&](const Json& m) {
            return yes(at(m, "source")) ? name(at(m, "source")) : text(at(m, "map"));
          }));
    return out;
  }
};

}  // namespace

std::optional<Str> line(const Json& ev, int seat) {
  const Words W{seat};
  const auto e = [&](const char* k) -> const Json& { return at(ev, k); };
  const auto n = [&](const Json& r) { return W.name(r); };
  const auto t = [&](const char* k) { return text(at(ev, k)); };
  const Json& p = e("player");
  const Str type = t("type");

  if (type == "step") return "· " + W.poss(p) + " " + t("step") + " step";
  if (type == "turnStart") return "— " + W.poss(p) + " turn starts —";
  if (type == "turnEnded") return W.poss(p) + " turn ends";
  if (type == "raceAdvanced")
    return W.Player(p) + " advance" + W.s(p) + " " + t("by") + " in the turn race (distance " + t("distance") + ", speed " +
           t("speed") + ")";
  if (type == "roleSpell" || type == "unknown" || type == "windowClosed" || type == "putting" || type == "resolving")
    return std::nullopt;  // another line says it (the debug level shows them)
  if (type == "apGained") return W.Player(p) + " gain" + W.s(p) + " an action point";
  if (type == "apSpent") return W.Player(p) + " spend" + W.s(p) + " an action point (" + n(e("why")) + ")";
  if (type == "move") {
    const Json &from = e("from"), &to = e("to"), &what = e("what");
    const Str how = yes(e("as")) ? t("as") : yes(e("by")) ? t("by") : "";
    if (is(at(to, "at"), "stack") && (is(at(from, "at"), "none") || how == "cast"))
      return std::nullopt;  // the cast / trigger line says it
    if (is(at(to, "at"), "none") && yes(at(what, "kind")) && !is(at(what, "kind"), "summon"))
      return std::nullopt;  // left the stack
    const Str fx = W.moveEffects(ev);
    // an arrival on the board is a summon: where it came from, unless from nowhere (a Lesser Summon)
    if (from.is_object() && !is(at(from, "at"), "board") && is(at(to, "at"), "board"))
      return n(what) + " enters " + W.place(to) + (is(at(from, "at"), "none") ? "" : " from " + W.place(from)) + fx;
    if (is(at(to, "at"), "none")) return n(what) + " vanishes (" + W.place(from) + ")" + fx;
    return n(what) + ": " + W.place(from) + " → " + W.place(to) + (how.empty() ? "" : " (" + how + ")") + fx;
  }
  if (type == "map") {
    const Str src = yes(e("source")) ? n(e("source")) : "";
    return up(n(e("on"))) + " is affected by " + (src.empty() ? "an effect" : src) +
           (yes(e("spell")) && t("spell") != src ? " (" + t("spell") + ")" : "") + W.until(e("until"));
  }
  if (type == "secret")
    return W.Player(p) + " make" + W.s(p) + " a secret choice with " + (yes(e("name")) ? t("name") : "an effect") +
           (number(e("cands")) > 1 ? " (one of " + t("cands") + ")" : "");
  if (type == "secretRevealed")
    return "The secret of " + (yes(e("name")) ? t("name") : "an effect") + " is revealed" +
           (e("on").is_null() ? "" : ": it was on " + n(e("on")));
  if (type == "controllerAfterCast") return W.Player(p) + " control" + W.s(p) + " " + n(e("what")) + " now";
  if (type == "copy") return "A copy of " + n(e("card")) + " goes on the stack (" + W.player(p) + " control" + W.s(p) + " it)";
  if (type == "mapEnded")
    return (yes(e("source")) ? "The effect of " + n(e("source")) : "An effect") + " on " + n(e("on")) + " ends";
  if (type == "cast" || type == "activate")
    return W.Player(p) + " " + type + W.s(p) + " " + n(e("what")) + (yes(e("free")) ? " for free" : "");
  if (type == "trigger") {
    const Str does = said(e("does"));
    return "Trigger: " + n(e("what")) + " goes on the stack" + (does.empty() ? "" : " (" + does + ")");
  }
  if (type == "triggerFailed") return "Trigger of " + n(e("self")) + " (" + t("spellName") + ") not used: " + reason(e("why"));
  if (type == "castFailed")
    return W.poss(p) + " " + t("kind") + " of " + n(e("card")) + " failed and was undone: " + reason(e("why"));
  if (type == "resolve") return n(e("what")) + (yes(e("fizzled")) ? " fizzles" : " resolves");
  if (type == "countered")
    return n(e("what")) + " is countered" +
           (!e("hp").is_null()     ? " (stack HP " + t("hp") + " when it would resolve)"
            : is(e("why"), "rule") ? " (an effect stops it from resolving)"
                                   : "");
  if (type == "stackHit")
    return n(e("what")) + " takes " + t("n") + " stack damage" + (yes(e("source")) ? " from " + n(e("source")) : "");
  if (type == "attack") return n(e("what")) + " attacks";
  if (type == "attackCancelled") return n(e("what")) + " is cancelled";
  if (type == "damage" || type == "paid") {
    const Json& who = at(e("what"), "player");
    const Str first = (who.is_null() ? n(e("what").is_null() ? Json::object() : e("what")) : W.Player(who)) +
                      (type == "paid" ? " pay" : " take") + (who.is_null() ? "s" : W.s(who)) + " " + t("n");
    if (type == "paid") return first + " life" + hpLeft(ev, -1);
    const Json& flags = e("flags");
    return first + " damage" + (yes(e("insteadOf")) ? " instead of " + n(e("insteadOf")) : "") +
           (yes(e("source")) ? " from " + n(e("source")) : "") +
           (flags.is_array() && !flags.empty() ? " (" + join(flags, ", ", text) + ")" : "") + hpLeft(ev, -1);
  }
  if (type == "healed") return n(e("what")) + " heals " + t("n");
  if (type == "life") {
    const Json& who = at(e("what"), "player");
    return W.Player(who) + " gain" + W.s(who) + " " + t("n") + " life" + hpLeft(ev, 1);
  }
  if (type == "counter") {
    const double k = number(e("n"));
    return n(e("what")) + (k < 0 ? " loses " + text(Json(-k)) : " gets " + t("n")) + " " + t("name") + " counter" +
           (std::abs(k) == 1 ? "" : "s");
  }
  if (type == "choice") {
    // the prompt is worded for the chooser: the other seat reads only how many
    const Str prompt = seat == kEverybody || W.mine(p) ? said(e("prompt")) : "";
    return W.Player(p) + " " + (W.mine(p) ? "are" : "is") + " asked" + (yes(e("kind")) ? " (" + t("kind") + ")" : "") +
           (yes(e("about")) ? " for " + n(e("about")) : "") + ": " + (prompt.empty() ? "pick " + t("n") : prompt);
  }
  if (type == "answer") {
    if (yes(e("say"))) return t("say");
    if (!e("secret").is_null() && !yes(e("ids"))) return std::nullopt;  // the "secret" line says it
    return W.Player(p) + " answer" + W.s(p) + ": " + W.list(e("ids"));
  }
  if (type == "back") return W.Player(p) + " take" + W.s(p) + " the last answer back";
  if (type == "cancel") {
    // the player's own spell by its name; what is still on the stack still resolves
    const Str own = said(e("name")), what = at(e("card"), "player").is_null()
                                                ? n(e("card"))
                                                : (W.mine(p) ? "your " : "their ") + (own.empty() ? "spell" : own);
    return W.Player(p) + " cancel" + W.s(p) + " " + what +
           (!yes(e("stack"))     ? ""
            : e("stack").empty() ? "; the stack is empty"
                                 : "; still on the stack: " + W.list(e("stack")));
  }
  if (type == "pass") return W.Player(p) + " pass" + (W.mine(p) ? "" : "es");
  if (type == "window") return "· stop: " + t("kind") + " (" + t("stage") + ")";
  if (type == "reveal")
    return n(e("what")) + " revealed to " +
           (e("to").size() > 1 ? "both players" : W.player(e("to").empty() ? kNull : e("to")[0]));
  if (type == "arrivalRefused") {
    const Str by = yes(e("source")) ? n(e("source")) : "a rule";
    return up(yes(e("what"))       ? n(e("what"))
              : yes(e("cardName")) ? t("cardName")
                                   : "a Lesser Summon") +
           " can’t arrive on the board for " + W.player(p) + ": " + (by == "a hidden card" ? "a hidden source" : by) +
           (yes(e("spell")) ? " (" + t("spell") + ")" : "") + " stops it";
  }
  if (type == "noRoom")
    return up(yes(e("what"))       ? n(e("what"))
              : yes(e("cardName")) ? t("cardName")
                                   : "a Lesser Summon") +
           " is not summoned: " +
           (is(e("how"), "support") ? "there is no summon to go beneath"
            : is(e("how"), "zone")  ? "the zone is not free"
                                    : W.player(p) + (W.mine(p) ? " have" : " has") + " no free " + t("row") + " zone");
  if (type == "unaffected") return (yes(e("source")) ? n(e("source")) : "The effect") + " does not affect " + n(e("on"));
  if (type == "declared") return W.Player(p) + " declare" + W.s(p) + (is(e("kind"), "type") ? " the type " : " ") + t("name");
  if (type == "reorder")
    return W.Player(p) + " reorder" + W.s(p) + " the top " + t("n") + " of " + W.poss(e("whose")) + " deck" +
           (yes(e("bottom")) ? " (" + t("bottom") + " to the bottom)" : "");
  if (type == "restacked")
    return up(n(e("what"))) + " is put " + (is(e("end"), "top") ? "on top" : "at the bottom") + " of " + W.poss(e("whose")) +
           " deck";
  if (type == "roll")
    return (p.is_null() ? "A die is rolled: " : W.Player(p) + " roll" + W.s(p) + " ") + t("n") +
           (number(e("sides")) == 6 ? "" : " (die with " + t("sides") + " sides)");
  if (type == "castRefused") return up(n(e("what"))) + " can not be cast: an effect forbids it";
  if (type == "shuffle") return W.poss(!e("who").is_null() ? e("who") : !p.is_null() ? p : e("whose")) + " deck is shuffled";
  if (type == "deckTop") {
    const Json& who = e("who");
    const double got = number(e("got")), want = number(e("want"));
    const auto cards = [&](double k) { return text(Json(k)) + " card" + (k == 1 ? "" : "s"); };
    const Str how = is(e("how"), "step")           ? "draw step"
                    : is(e("how"), "action")       ? "Draw action"
                    : yes(at(e("source"), "kind")) ? "by " + n(e("source"))
                                                   : "by an effect";
    return W.Player(who) + " " + (is(e("as"), "mill") ? "mill" : "draw") + W.s(who) + " " +
           (got == 0     ? "nothing"
            : got < want ? cards(got) + " of " + t("want")
                         : cards(got)) +
           " (" + how + ")" +
           (got == 0     ? ": " + W.poss(who) + " deck is empty"
            : got < want ? ": " + W.poss(who) + " deck ran out"
                         : "");
  }
  if (type == "foundNothing") {
    const Str who = yes(at(e("what"), "kind")) ? n(e("what")) : "A spell", prompt = said(e("prompt"));
    if (is(e("kind"), "target"))
      return who + ": " + (e("gone").size() > 1 ? "its targets are" : "its target is") + " no longer there or no longer legal (" +
             join(e("gone"), ", ", n) + ")";
    if (is(e("kind"), "damage")) return who + " finds nothing to damage";
    if (is(e("kind"), "check")) {
      const Json& self = e("selfAt");
      return who + " does nothing (" + (prompt.empty() ? "a condition in it was not met" : "not met: " + prompt) + ")" +
             (!yes(self)                    ? ""
              : is(at(self, "at"), "stack") ? "; this card is on the stack now"
              : is(at(self, "at"), "board") ? "; this card is on the board now (" + W.place(self) + ")"
                                            : "; this card is in " + W.place(self) + " now");
    }
    return who + " finds nothing" +
           (prompt.empty()     ? " to pick"
            : yes(e("quoted")) ? " (\"" + prompt + "\")"
                               : " (" + prompt + ")");
  }
  if (type == "coinToss") return W.Player(e("winner")) + " win" + W.s(e("winner")) + " the coin toss";
  if (type == "gameOver")
    return "Game over: " + (e("winner").is_null() ? "a draw" : W.player(e("winner")) + " won") +
           (yes(e("why")) ? " (" + (is(e("why"), "deck") ? "empty deck" : t("why")) + ")" : "");
  if (type == "devAdd") return W.Player(p) + " add" + W.s(p) + " a card to the hand (Card Builder)";
  if (type == "continue") return W.Player(p) + " play" + W.s(p) + " on";  // after the end
  Json rest = ev;
  rest.erase("seq");
  return type + " " + rest.dump();
}

Str debug(const Json& ev, int seat) {
  const Words W{seat};
  const auto e = [&](const char* k) -> const Json& { return at(ev, k); };
  const Str type = text(e("type")), how = yes(e("as")) ? text(e("as")) : yes(e("by")) ? text(e("by")) : "";
  const std::optional<Str> said = line(ev, seat);
  Str t = said ? *said : type;
  if (type == "putting")
    t = "putting " + W.name(e("what")) + " on the stack (" + text(e("kind")) + (yes(e("free")) ? ", free" : "") + ", " +
        W.player(e("player")) + ")";
  else if (type == "resolving")
    t = W.name(e("what")) + " resolving";
  else if (!said && type == "move")
    t = W.name(e("what")) + ": " + W.place(e("from")) + " → " + W.place(e("to")) + (how.empty() ? "" : " (" + how + ")");
  std::vector<Str> ids;
  const auto see = [&](const Json& r) {
    if (at(r, "id").is_null()) return;
    const Str id = text(at(r, "id"));
    if (std::find(ids.begin(), ids.end(), id) == ids.end()) ids.push_back(id);
  };
  for (const char* k : {"what", "source", "self", "card", "about", "on"}) see(e(k));
  if (e("gone").is_array())
    for (const Json& x : e("gone")) see(x);
  Str named;
  for (const Str& id : ids) named += (named.empty() ? "" : ", ") + id;
  return "[" + (e("cmdN").is_null() ? "" : "#" + text(e("cmdN")) + " ") + text(e("seq")) +
         (e("parent").is_null() ? "" : "<" + text(e("parent"))) + "] " + t + (ids.empty() ? "" : " {" + named + "}") +
         (type == "mapEnded" ? " [" + text(e("map")) + "]" : "") +
         (type == "map" && yes(e("text")) ? " [" + text(e("map")) + ": " + flat(e("text")) + "]" : "") +
         (yes(e("prompt")) && !plain(e("prompt")) ? " [text: " + flat(e("prompt")) + "]" : "") +
         (yes(e("does")) && !plain(e("does")) ? " [text: " + flat(e("does")) + "]" : "");
}

bool minor(const Json& e) {
  const Str type = text(at(e, "type"));
  if (type == "counter")
    return is(at(e, "name"), "attack") && number(at(e, "n")) < 0;  // spent by an attack: the attack's line says it
  if (type == "move") return !is(at(at(e, "to"), "at"), "board") && !is(at(at(e, "from"), "at"), "board");
  for (const char* k : {"shuffle", "choice", "pass", "window", "apGained", "apSpent", "step", "turnStart", "reorder", "mapEnded"})
    if (type == k) return true;
  return false;
}

Json entry(const Json& e, int seat) {
  if (yes(at(e, "bug")))
    return {{"say", nullptr},
            {"ev", {"Engine error: this action was refused and the game was put back. Export the log to report it."}},
            {"minor", Json::array()},
            {"debug", {"ENGINE ERROR (refused, game put back): " + text(at(e, "bug"))}}};
  std::map<Str, int> depth;
  const auto deep = [&](Json& out, const Json& x) {  // indented under its frame
    const auto it = at(x, "parent").is_null() ? depth.end() : depth.find(text(at(x, "parent")));
    const int d = it == depth.end() ? 0 : it->second + 1;
    depth[text(at(x, "seq"))] = d;
    out.push_back(Str(static_cast<std::size_t>(d) * 2, ' ') + debug(x, seat));
  };
  Json out = {{"say", nullptr}, {"ev", Json::array()}, {"minor", Json::array()}, {"debug", Json::array()}};
  const Json& evs = at(e, "events");
  const Json* own = nullptr;  // the answer = the command's line
  if (evs.is_array()) {
    for (const Json& x : evs)
      if (!own && is(at(x, "type"), "answer") && yes(at(x, "say"))) own = &x;
    if (own) out["say"] = at(*own, "say");
    for (const Json& x : evs) {
      if (&x == own) continue;
      deep(out["debug"], x);
      const std::optional<Str> t = line(x, seat);
      if (!t || t->empty()) continue;
      if (minor(x)) out["minor"].push_back(out["ev"].size());
      out["ev"].push_back(*t);
    }
  }
  if (const Json& b = at(e, "bot"); yes(b))
    out["debug"].insert(
        out["debug"].begin(),
        "BOT (" + text(at(b, "kind")) + "): " +
            (yes(at(b, "planned")) ? "answered from its plan"
                                   : text(at(b, "ms")) + " ms, " + text(at(b, "tried")) + " moves tried" +
                                         (yes(at(b, "cut")) ? ", STOPPED AT THE DEADLINE (best found so far)" : "")));
  if (at(e, "start").is_array()) {
    out["start"] = Json::array();
    out["startDebug"] = Json::array();
    for (const Json& x : at(e, "start")) {
      if (const auto t = line(x, seat); t && !t->empty()) out["start"].push_back(*t);
      deep(out["startDebug"], x);
    }
  }
  return out;
}

}  // namespace tpw::log
