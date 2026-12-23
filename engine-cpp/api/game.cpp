#include "api/game.hpp"

#include <algorithm>
#include <chrono>
#include <set>

#include "core/hash.hpp"
#include "core/random.hpp"
#include "rules/common.hpp"
#include "view/log.hpp"

namespace tpw::api {
namespace {

using Clock = std::chrono::steady_clock;

Json deckList(const Json& deck, std::uint32_t* rng) {  // the extra deck cards first; the main deck shuffled
  Json main = deck.value("cards", Json::array()), out = deck.value("extra", Json::array());
  if (rng)
    for (std::size_t i = main.size(); i-- > 1;)
      std::swap(main[i], main[static_cast<std::size_t>(randomBelow(*rng, static_cast<int>(i) + 1))]);
  for (Json& id : main) out.push_back(std::move(id));
  return out;
}
bool given(const Json& j, const char* key) { return j.contains(key) && !j[key].is_null() && j[key] != ""; }

}  // namespace

Game::Game(const Cards& cards, const Json& o) {
  const std::uint32_t seed = o.value("seed", 1u);
  std::uint32_t rng = seed * 31u + 7u;
  Json decks = Json::array(), cfg = {{"seed", seed}}, used = cards.source(), avatars = Json::array(), named = Json::array();
  for (const Json& d : o.at("decks")) {
    if (const std::string no = cards.problem(d); !no.empty()) throw std::runtime_error(no);
    decks.push_back(deckList(d, o.value("shuffle", true) ? &rng : nullptr));
    avatars.push_back(cards.avatarOf(d));
    named.push_back(d.value("name", ""));
  }
  const Json c = o.value("cfg", Json::object());
  for (const char* k : {"life", "hand", "drawPhase", "drawAction"})
    if (given(c, k)) cfg[k] = c[k];
  cfg["askForced"] = true;  // questions with no real choice are asked too: the client may answer them itself
  for (const char* k : {"strikeBack", "noStrikeBack", "dev"})
    if (c.value(k, false)) cfg[k] = true;
  if (given(o, "setup")) cfg["setup"] = o["setup"];
  if (given(c, "stops")) cfg["stops"] = c["stops"];
  if (given(o, "stage")) {
    Json boss = cards.onStage(avatars.at(1), o["stage"].get<std::string>());
    avatars[1] = boss["id"];
    used.push_back(std::move(boss));
  }
  const Json lives = o.value("lives", Json::array());
  for (std::size_t p = 0; p < 2 && p < lives.size(); ++p) {
    if (lives[p].is_null()) continue;
    const auto a = std::find_if(used.begin(), used.end(), [&](const Json& c) { return c["id"] == avatars[p]; });
    if (a == used.end()) throw std::runtime_error("a life needs an avatar");
    Json own = Cards::withLife(*a, lives[p].get<int>());
    avatars[p] = own["id"];
    if (std::none_of(used.begin(), used.end(), [&](const Json& c) { return c["id"] == own["id"]; }))
      used.push_back(std::move(own));
  }
  if (avatars.at(0) != "" && avatars.at(1) != "") cfg["avatars"] = avatars;
  Json meta = {{"kind", o.value("mode", "self")},
               {"seed", seed},
               {"names", o.value("names", Json{"Player 1", "Player 2"})},
               {"decks", named},
               {"date", o.value("date", 0.0)}};
  if (given(o, "bots")) meta["bots"] = o["bots"];
  if (given(o, "stage")) meta["stage"] = o["stage"];
  replay_ = {{"format", "tpwtch-replay"}, {"version", 3}, {"cards", std::move(used)}, {"types", cards.types()},
             {"limits", nullptr},         {"cfg", cfg},   {"decks", decks},           {"cmds", Json::array()},
             {"meta", std::move(meta)}};
  start(cards.catalog(), true);
}
Game::Game(Json catalog, const Json& replay, int n) : replay_(replay) {
  if (replay.value("version", 0) != 3) throw std::runtime_error("this replay was made with old rules");
  const Json cmds = replay.at("cmds");
  replay_["cmds"] = Json::array();
  replay_.erase("end");
  start(catalog, false);
  for (std::size_t i = 0; i < cmds.size() && (n < 0 || i < static_cast<std::size_t>(n)); ++i) {
    const int p = cmds[i].at("p").get<int>();
    if (const std::string no = act(p, cmds[i].at("cmd")); !no.empty())
      throw std::runtime_error("replay command " + std::to_string(i) + " refused: " + no);
  }
}

void Game::start(const Json& catalog, bool fresh) {
  LoadOptions o;
  if (replay_.contains("types")) o.types = &replay_["types"];
  pool_ = std::make_shared<const Pool>(loadPool(replay_["cards"], catalog, o), catalog, std::make_shared<Texts>());
  st_ = std::make_unique<State>(pool_->sharedTexts());
  rules_ = std::make_unique<Rules>(pool_, *st_);
  views_ = std::make_unique<Views>(*rules_);
  rules_->setUp(replay_["cfg"], replay_["decks"]);
  const Json meta = replay_.value("meta", Json::object());
  info_ = {{"names", meta.value("names", Json{"Player 1", "Player 2"})},
           {"life", replay_["cfg"].value("life", 20)},
           {"kind", meta.value("kind", "self")}};
  for (Json& l : logs_) l = Json::array();
  setup_ = st_->events().size();
  noted_ = 0;
  at_ = when();
  const std::uint32_t seed = meta.value("seed", 1u);
  if (fresh && given(meta, "bots"))
    for (int s = 0; s < 2; ++s)
      if (meta["bots"].size() > static_cast<std::size_t>(s) && meta["bots"][static_cast<std::size_t>(s)] == "greedy")
        bots_[s] = std::make_unique<GreedyBot>(pool_, static_cast<std::int32_t>(seed * 2u + static_cast<std::uint32_t>(s) + 1u));
}

int Game::waiting() const {
  if (st_->game().result) return -1;
  if (st_->choice()) return st_->choice()->player;
  return st_->turn() && st_->turn()->priority ? *st_->turn()->priority : -1;
}
Json Game::when() const {
  const Turn& t = *st_->turn();
  return {{"turn", t.n},
          {"step", t.step ? Json(rules_->texts.str(*t.step)) : Json(nullptr)},
          {"tp", t.player ? Json(*t.player) : Json(nullptr)}};
}

std::string Game::send(int seat, const Json& command, int seen) {
  if (seat != 0 && seat != 1) return "seat";
  if (seen >= 0 && seen != rev()) return "stale";
  if (bots_[seat]) return "bot";
  Json cmd = command;
  if (cmd.is_object() && cmd.contains("ids") && cmd["ids"].is_array())
    for (Json& x : cmd["ids"])  // a hidden card by the id the seat sees
      x = toJson(views_->real(seat, toValue(x, st_->texts())), st_->texts());
  return act(seat, cmd);
}
std::string Game::act(int p, const Json& command) {
  const Value cmd = toValue(command, st_->texts());
  if (!cmd.record()) return "command";
  const auto end = Clock::now() + std::chrono::milliseconds(cmdMs);
  rules_->patience = [end] { return Clock::now() < end; };
  std::string why;
  try {
    why = st_->texts().str(rules_->act(p, *cmd.record()));
  } catch (const std::exception& e) {  // an engine error: the game is as it was
    why = std::string("threw: ") + e.what();
    for (int s = 0; s < 2; ++s) {
      Json said = at_;
      said.update({{"n", rev()}, {"p", p}, {"cmd", {{"t", command.value("t", "")}}}, {"words", log::entry({{"bug", why}}, s)}});
      logs_[s].push_back(std::move(said));
    }
  }
  rules_->patience = {};
  if (!why.empty()) return why;
  replay_["cmds"].push_back({{"p", p}, {"cmd", command}});
  note(p, command);
  return "";
}
// into both logs, with the ids each seat may name now. A stop is a seat's own setting: the other never hears of it
void Game::note(int p, const Json& command) {
  const int n = rev() - 1;
  const std::size_t from = n == 0 ? setup_ : noted_, to = st_->events().size();
  for (int s = 0; s < 2; ++s) {
    if (s != p && command.value("t", "") == "setStop") continue;
    const auto events = [&](std::size_t a, std::size_t b) {
      Json out = Json::array();
      for (std::size_t i = a; i < b; ++i) out.push_back(views_->event(st_->events()[i], s));
      return out;
    };
    Json e = {{"events", events(from, to)}}, said = at_;
    if (n == 0 && setup_) e["start"] = events(0, setup_);
    if (!lastBot_.is_null()) e["bot"] = lastBot_;
    said.update({{"n", n}, {"p", p}, {"cmd", views_->command(command, s)}, {"words", log::entry(e, s)}});
    Json done = Json::array();  // what left the stack: resolved or countered (not in the JS messages)
    for (std::size_t i = from; i < to; ++i)
      if (const Value type = field(*st_->events()[i], w::type); type.is(w::resolve) || type.is(w::countered))
        done.push_back(
            {{"what", views_->event(st_->events()[i], s)["what"]}, {"how", type.is(w::resolve) ? "resolve" : "counter"}});
    if (!done.empty()) said["done"] = std::move(done);
    logs_[s].push_back(std::move(said));
  }
  noted_ = to;
  at_ = when();
}

Json Game::state(int seat, bool all) {
  if (all) sent_[seat] = 0;
  Json log = Json::array();
  for (std::size_t i = sent_[seat]; i < logs_[seat].size(); ++i) log.push_back(logs_[seat][i]);
  sent_[seat] = logs_[seat].size();
  return {{"seat", seat},
          {"rev", rev()},
          {"waiting", waiting() < 0 ? Json(nullptr) : Json(waiting())},
          {"view", views_->see(seat)},
          {"actions", waiting() == seat ? views_->actions(seat) : Json::array()},
          {"log", std::move(log)},
          {"game", info_},
          {"bot", botDue()}};
}
Json Game::left(int seat) const {
  Json out = {{"life", static_cast<int>(rules_->life(seat))}, {"cards", Json::array()}, {"extra", Json::array()}};
  const Json& deck = replay_["decks"].at(static_cast<std::size_t>(seat));
  std::set<std::string> kept;
  for (const Object& o : st_->objects()) {
    const At at = o.place.at;
    if (o.type != Type::card || o.owner != seat || !o.cardId || (at != At::hand && at != At::deck && at != At::extra)) continue;
    kept.insert(st_->texts().str(*o.cardId));
  }
  for (const Json& id : deck) {
    const Card* card = pool_->card(st_->texts().of(id.get<std::string>()));
    if (kept.contains(id.get<std::string>())) out[card && card->frame == w::extraDeckUnit ? "extra" : "cards"].push_back(id);
  }
  return out;
}
Json Game::replay() {
  Json out = replay_;
  out["end"] = {{"steps", rev()},
                {"form", 2},
                {"hash", hex(fnv(canon(toJson(*st_, eventsJson(*st_)))))},
                {"problem", nullptr},
                {"result", st_->game().result ? toJson(*st_->game().result, st_->texts()) : Json(nullptr)}};
  return out;
}

bool Game::botThink(const std::function<bool()>& stop) {
  if (!botDue()) return false;
  GreedyBot& bot = *bots_[waiting()];
  if (thinking_ != rev()) {
    thinking_ = rev();
    bot.begin(*st_, waiting(), stop);
  }
  return bot.step();
}
bool Game::botSend() {
  if (!botDue()) return false;
  while (botThink()) {
  }
  const int p = waiting();
  const Decision d = bots_[p]->finish(true);
  thinking_ = -1;
  const int n = rev();
  lastBot_ = {{"kind", "greedy"}, {"ms", 0}, {"tried", d.tried}, {"cut", d.cut}, {"planned", d.planned}};
  bool threw = false;
  for (std::size_t i = 0; i < d.ranked.size(); ++i) {
    const std::string no = act(p, toJson(Value(d.ranked[i]), st_->texts()));
    threw = threw || no.rfind("threw", 0) == 0;
    if (!no.empty()) continue;
    lastBot_ = nullptr;
    if (!d.note.is_null() || d.planned) {
      Json note = d.note.is_null() ? Json{{"planned", true}} : d.note;
      note["n"] = n;
      note["p"] = p;
      if (i) note["refused"] = true;
      replay_["think"].push_back(std::move(note));
    }
    return true;
  }
  lastBot_ = nullptr;
  bots_[p]->forget();
  botStopped_ = true;  // it cannot play any more: do not ask it for ever
  return false;
}

}  // namespace tpw::api
