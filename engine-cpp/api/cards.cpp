#include "api/cards.hpp"

#include <algorithm>
#include <set>
#include <stdexcept>

#include "cards/check.hpp"
#include "view/text.hpp"

namespace tpw::api {
namespace {

// what a card file leaves out (NodeCatalog.emptyCard)
Json whole(const Json& file) {
  if (!file.is_object() || file.value("v", 0) != 2) throw std::runtime_error("not a card of version 2");
  static const Json spell = {{"name", ""},
                             {"kind", "default"},
                             {"speed", "Slow"},
                             {"cond", nullptr},
                             {"cost", Json::array()},
                             {"params", Json::array()},
                             {"effect", Json::array()},
                             {"in", {"hand"}}};
  Json out = {{"v", 2},
              {"frame", "spell"},
              {"id", ""},
              {"name", ""},
              {"packs", Json::array()},
              {"types", Json::array()},
              {"art", ""},
              {"spellHp", 0},
              {"summonHp", 1},
              {"summonPower", 0},
              {"token", false},
              {"defaultSpell", spell},
              {"activate", Json::array()},
              {"trigger", Json::array()},
              {"passive", Json::array()},
              {"summonRule", {{"kind", "rule"}, {"condition", nullptr}, {"materials", Json::array()}}},
              {"life", 20},
              {"race", {{"distance", 0}, {"speed", 1}, {"acceleration", 0}}}};
  out.update(file);
  return out;
}
double numberOf(const Json& card) {
  const std::string id = card["id"].get<std::string>();
  std::size_t n = 0;
  while (n < id.size() && id[n] >= '0' && id[n] <= '9') ++n;
  return n ? std::stod(id.substr(0, n)) : 1e18;
}
Json listed(const Json& deck, const char* key) { return deck.contains(key) && deck[key].is_array() ? deck[key] : Json::array(); }

}  // namespace

Cards::Cards(Json catalog, const Json& files) : catalog_(std::move(catalog)), cards_(Json::array()) {
  types_ = files.value("types", Json::array());
  stages_ = files.value("stages", Json::array());
  std::vector<Json> all;
  for (const Json& f : files.at("cards")) all.push_back(whole(f));
  std::stable_sort(all.begin(), all.end(), [](const Json& a, const Json& b) {
    const double x = numberOf(a), y = numberOf(b);
    return x != y ? x < y : a["id"].get<std::string>() < b["id"].get<std::string>();
  });
  for (Json& c : all) cards_.push_back(std::move(c));

  LoadOptions o;
  o.types = &types_;
  const LoadedPool loaded = loadPool(cards_, catalog_, o);
  const CardText text(catalog_, [&](const std::string& id) {
    const auto it = loaded.cards.find(id);
    return it == loaded.cards.end() ? nullptr : &it->second;
  });
  list_ = Json::array();
  avatars_ = Json::array();
  arts_ = Json::object();
  for (const Json& c : cards_) {
    const std::string id = c["id"].get<std::string>(), frame = c["frame"].get<std::string>();
    const auto l = loaded.cards.find(id);
    if (l == loaded.cards.end()) continue;
    arts_[id] = c["art"];
    if (frame == "character") {
      avatars_.push_back(
          {{"id", id}, {"name", c["name"]}, {"art", c["art"]}, {"life", c["life"]}, {"boxes", text.boxes(l->second)}});
      continue;
    }
    if (c["token"] == true || c.value("capsule", false)) continue;
    const std::string type = frame == "spell"               ? "spell"
                             : frame == "summonEnchantment" ? "enchantment"
                                                            : "creature",
                      speed = c["defaultSpell"].value("speed", "Slow");
    Json d = {{"id", id},
              {"name", c["name"]},
              {"frame", frame},
              {"type", type},
              {"timing", speed == "Quick" || speed == "Fast" ? "Quick" : "Slow"},
              {"extra", frame == "extraDeckUnit"},
              {"hp", type == "spell" ? c["spellHp"] : c["summonHp"]},
              {"spellHp", c["spellHp"]},
              {"packs", c["packs"]},
              {"types", c["types"]},
              {"art", c["art"]},
              {"text", text.card(l->second)},
              {"boxes", text.boxes(l->second)}};
    if (type == "creature") d["atk"] = c["summonPower"];
    list_.push_back(std::move(d));
  }
}

const Json* Cards::card(const std::string& id) const {
  for (const Json& c : cards_)
    if (c["id"] == id) return &c;
  return nullptr;
}
Json Cards::stages() const {
  Json out = Json::array();
  for (const Json& s : stages_) out.push_back({{"id", s.at("id")}, {"name", s.at("name")}});
  return out;
}

std::string Cards::problem(const Json& deck) const {
  const Json cards = listed(deck, "cards"), extra = listed(deck, "extra");
  if (extra.size() > 20) return "The extra deck holds at most 20 cards";
  std::map<std::string, bool> known;  // is it an extra deck card?
  for (const Json& d : list_) known[d["id"].get<std::string>()] = d["extra"].get<bool>();
  std::set<std::string> main, side;
  for (const auto& [from, to] : {std::pair(&cards, &main), std::pair(&extra, &side)})
    for (const Json& id : *from)
      if (!id.is_string() || !to->insert(id.get<std::string>()).second) return "Decks are singleton: no duplicate cards";
  for (const auto* s : {&main, &side})
    for (const std::string& id : *s)
      if (!known.contains(id)) return "Unknown card in the deck";
  for (const std::string& id : side)
    if (!known[id]) return "Only extra deck units go in the extra deck";
  for (const std::string& id : main)
    if (known[id]) return "Extra deck units go in the extra deck";
  return main.size() > 100 ? "A deck holds at most 100 cards" : "";
}
std::string Cards::warning(const Json& deck) const {
  const std::size_t n = listed(deck, "cards").size();
  if (n >= 20) return "";
  return (n ? "Only " + std::to_string(n) + (n > 1 ? " cards" : " card") : std::string("No cards")) +
         ": drawing from an empty deck loses the game";
}
Json Cards::fullPool() const {
  Json out = {{"name", "Full Pool"}, {"builtin", true}, {"cards", Json::array()}, {"extra", Json::array()}};
  for (const Json& d : list_) out[d["extra"] == true ? "extra" : "cards"].push_back(d["id"]);
  return out;
}
std::string Cards::avatarOf(const Json& deck) const {
  const auto is = [&](const std::string& id) {
    return std::any_of(avatars_.begin(), avatars_.end(), [&](const Json& a) { return a["id"] == id; });
  };
  if (deck.contains("avatar") && deck["avatar"].is_string() && is(deck["avatar"])) return deck["avatar"];
  return is("92_prisoner") ? "92_prisoner" : "";
}
Json Cards::check(const Json& draft, bool stage) const {
  Json card = draft, problems;
  std::map<std::string, std::size_t> own;  // of a stage: how many spells of each list are its own
  if (stage) {                             // on a plain character
    card = {{"v", 2}, {"frame", "character"}, {"id", draft.value("id", "")}, {"name", draft.value("name", "")}};
    const Json ap = {"gainAP", {"player", "me"}, {"value", 1}};
    Json value = {{"name", ""},
                  {"kind", "trigger"},
                  {"hp", 0},
                  {"when", {"onTurnStart", {"player", "me"}}},
                  {"may", false},
                  {"cond", nullptr},
                  {"cost", Json::array()},
                  {"params", Json::array()},
                  {"effect", {ap}},
                  {"role", "value"}},
         act = {{"name", ""},      {"kind", "activate"},    {"speed", "Slow"},         {"hp", 0},        {"oncePerTurn", false},
                {"cond", nullptr}, {"cost", Json::array()}, {"params", Json::array()}, {"effect", {ap}}, {"role", "combat"}};
    for (const char* l : {"activate", "trigger", "passive"}) {
      card[l] = listed(draft, l);
      own[l] = card[l].size();
    }
    card["trigger"].push_back(value);
    card["activate"].push_back(act);
    act["role"] = "passing";
    card["activate"].push_back(act);
  }
  card = whole(card);
  problems = checkCard(catalog_, card);
  if (stage) {
    for (const char* l : {"activate", "trigger"})
      for (std::size_t i = 0; i < own[l]; ++i)
        if (card[l][i].is_object() && card[l][i].contains("role"))
          problems.push_back({{"path", {l, i, "role"}},
                              {"level", "error"},
                              {"msg", "a role spell (Value, Combat, Passing) is the avatar’s, not a stage’s"}});
    problems.erase(
        std::remove_if(problems.begin(), problems.end(),
                       [](const Json& p) { return p["msg"].get_ref<const std::string&>().rfind("a character has", 0) == 0; }),
        problems.end());
  }
  // with the other cards, as the game loads it: its capsules and checks
  const std::string id = card["id"].is_string() ? card["id"].get<std::string>() : "";
  Json all = Json::array(), shown = card;
  std::map<std::string, const Json*> byId;
  for (const Json& c : cards_) {
    if (c["id"] == id) continue;
    all.push_back(c);
    byId[c["id"].get<std::string>()] = &c;
  }
  LoadedPool loaded;
  if (std::none_of(problems.begin(), problems.end(), [](const Json& p) { return p["level"] != "warn"; })) {
    all.push_back(card);
    LoadOptions o;
    o.types = &types_;
    loaded = loadPool(all, catalog_, o);
    for (const std::string& e : loaded.errors) problems.push_back({{"path", Json::array()}, {"level", "error"}, {"msg", e}});
    if (const auto it = loaded.cards.find(id); it != loaded.cards.end()) shown = it->second;
  }
  const CardText text(catalog_, [&](const std::string& x) -> const Json* {
    if (const auto it = loaded.cards.find(x); it != loaded.cards.end()) return &it->second;
    const auto it = byId.find(x);
    return it == byId.end() ? nullptr : it->second;
  });
  const auto find = [&](const std::string& x) -> const Json* {
    if (x == id) return &card;
    const auto it = byId.find(x);
    return it == byId.end() ? nullptr : it->second;
  };
  Json boxes = Json::object(), nodes = Json::object();
  const auto one = [&](const Json& s, const Json& flat, const std::string& path) {
    if (!s.is_object()) return;
    try {
      boxes[path] = text.spellBoxes(flat, &shown);
    } catch (const std::exception&) {
      boxes[path] = Json::array();  // no text yet: something is missing in it
    }
    for (const char* k : {"desc", "matDesc"}) {
      if (k[0] == 'm' && s.value("kind", "") != "rule") continue;
      Json d = describedNodes(catalog_, s, k, find);
      if (s.contains(k) && s[k].is_object()) {
        const Json caps = s[k].value("caps", Json()), now = d.value("caps", Json());
        d["old"] = s[k].value("of", Json()) != d["of"] || (caps.is_object() && caps != now);
      }
      nodes[path + "." + k] = std::move(d);
    }
  };
  if (card["frame"] != "character") one(card["defaultSpell"], shown["defaultSpell"], "defaultSpell");
  if (card["frame"] == "extraDeckUnit") one(card["summonRule"], shown["summonRule"], "summonRule");
  for (const char* l : {"activate", "trigger", "passive"})
    for (std::size_t i = 0; i < listed(card, l).size() && (!stage || i < own[l]); ++i)
      one(card[l][i], shown[l][i], std::string(l) + "." + std::to_string(i));
  return {{"problems", problems}, {"boxes", boxes}, {"nodes", nodes}};
}
Json Cards::withLife(const Json& avatar, int life) {
  Json out = avatar;
  out["id"] = avatar.at("id").get<std::string>() + "_life" + std::to_string(life);
  out["life"] = life;
  return out;
}
Json Cards::onStage(const std::string& avatar, const std::string& stage) const {
  const auto s = std::find_if(stages_.begin(), stages_.end(), [&](const Json& x) { return x["id"] == stage; });
  if (s == stages_.end()) throw std::runtime_error("no stage \"" + stage + "\"");
  const Json* boss = card(avatar);
  if (!boss) throw std::runtime_error("no avatar \"" + avatar + "\"");
  Json out = *boss;
  for (const char* l : {"activate", "trigger", "passive"})
    for (const Json& x : listed(*s, l)) out[l].push_back(x);
  out["id"] = avatar + "_on_" + stage;
  return out;
}

}  // namespace tpw::api
