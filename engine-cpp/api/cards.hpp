// cards.hpp - the cards of the game as a client needs them: loaded once from the card files, for the deck builder and for every
// game (js/content/engine-cards.js, engine-decks.js, engine-stages.js). JSON in, JSON out, no files.
#pragma once
#include <memory>
#include <string>

#include "rules/pool.hpp"

namespace tpw::api {

class Cards {
 public:
  // catalog: cards/catalog.json of this library. files: {cards: [the card files], types: [the type vocabularies], stages: [..]}
  Cards(Json catalog, const Json& files);

  const Json& source() const { return cards_; }
  const Json& types() const { return types_; }
  const Json& catalog() const { return catalog_; }
  // the cards a deck builder shows: {id, name, frame, type, timing, extra, hp, atk, spellHp, packs, types, art, text, boxes}; no
  // Lesser Summons, capsules or characters
  const Json& list() const { return list_; }
  const Json& avatars() const { return avatars_; }  // {id, name, art, life, boxes}
  const Json& arts() const { return arts_; }        // card id -> its art, every card
  Json stages() const;                              // {id, name}
  // why this is no legal deck ({cards, extra, avatar}); "" = it is. warning: legal, but
  std::string problem(const Json& deck) const;
  std::string warning(const Json& deck) const;
  Json fullPool() const;  // the deck with every card
  std::string avatarOf(const Json& deck) const;
  const Json* card(const std::string& id) const;
  // a boss's avatar with the spells of a stage too, as a card of its own
  Json onStage(const std::string& avatar, const std::string& stage) const;
  // a card or a stage being made: {problems: [{path, level, msg}] (cards/check.hpp), boxes: {"activate.0": its text boxes, ..},
  // nodes: {"activate.0.desc": {of, caps?, old: the text was written for other nodes}, ..}}
  Json check(const Json& draft, bool stage) const;
  static Json withLife(const Json& avatar, int life);  // the avatar card with this much life, under an id of its own

 private:
  Json catalog_, cards_, types_, stages_, list_, avatars_, arts_;
};

}  // namespace tpw::api
