// pool.hpp - the cards of a game, ready to play: the loader's cards (cards/loader.hpp) as structs. A spell tree is a Value: a list
// that starts with the name of its node. Nothing here changes during a game.
#pragma once
#include <memory>
#include <string>
#include <unordered_map>
#include <unordered_set>
#include <vector>

#include "cards/loader.hpp"
#include "core/value.hpp"

namespace tpw {

enum class SpellKind : std::uint8_t { activate, trigger, passive, default_ };

struct Param {
  Text name;
  Value value;
};
struct Card;
struct Spell {
  Text ref;  // "92_prisoner:activate:1", what the state names it by
  const Card* card = nullptr;
  SpellKind kind = SpellKind::default_;
  Text name, speed, role, desc;
  double hp = 0;
  bool oncePerTurn = false, may = false, oneOrMore = false;
  Value cond, when;  // null = none
  std::vector<Value> cost, effect;
  std::vector<Param> params;
  std::vector<Text> in;  // where it works
  bool worksIn(Text place) const;
};
struct Slot {
  Text name;
  Value where;
  bool alone = false;  // it reads no other slot: whether a card fits does not depend on the ones picked before
};
struct Card {
  Text id, name, art, frame;
  bool token = false, capsule = false;
  std::vector<Text> types, typeKeys;
  double spellHp = 0, summonPower = 0, summonHp = 0, life = 0;
  Value race;
  std::unique_ptr<Spell> defaultSpell;
  std::vector<std::unique_ptr<Spell>> spells[3];  // by SpellKind: activate, trigger, passive
  bool hasSummonRule = false;
  Value summonCondition;
  std::vector<Slot> materials;
};

class Pool {
 public:
  // catalog: cards/catalog.json. order: the cards in the order JS walks them (as loaded)
  Pool(LoadedPool loaded, const Json& catalog, std::shared_ptr<Texts> texts);

  Texts& texts() const { return *texts_; }
  const std::shared_ptr<Texts>& sharedTexts() const { return texts_; }
  const Card* card(Text id) const;
  // the card as it was loaded, null when there is none; the node catalog (for card text)
  const Json* source(const std::string& id) const;
  const Json& catalog() const { return catalog_; }
  // the cards in the order they were loaded
  const std::vector<std::unique_ptr<Card>>& cards() const { return cards_; }
  const Spell* spell(Text ref) const;  // "cardId:activate:0" or "cardId:default"
  // the names of the arguments of a function a map can change (callArg)
  const std::vector<Text>& argNames(Text fn) const;
  // the passives that hold a map on spellsOf (Rules::granted)
  bool grantsSpells(const Spell* s) const;
  // does a tree only read the game, and ask nobody (a failed check in a then is worth a note)
  bool onlyReads(const Value& tree) const;
  // could a map change what an event node says? Then a trigger is always asked in full
  bool mapsEvents() const { return mapsEvents_; }
  bool anyGrants() const { return !granters_.empty(); }

 private:
  LoadedPool loaded_;
  Json catalog_;
  std::shared_ptr<Texts> texts_;
  std::vector<std::unique_ptr<Card>> cards_;
  std::vector<const Card*> byId_;  // by the number of the text
  std::vector<const Spell*> byRef_;
  std::unordered_map<std::uint32_t, std::vector<Text>> args_;
  std::vector<const Spell*> granters_;
  bool mapsEvents_ = false;
  std::unordered_set<std::uint32_t> notOnlyReading_;  // the nodes that act, ask or make something random
};

}  // namespace tpw
