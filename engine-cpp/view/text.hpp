// text.hpp - card text in plain English, made from the spell trees (js/engine/text.js). The words of a node are in the catalog
// (cards/catalog.json); sets, sums and the order of statements are written in text.cpp. Works on the cards as JSON, outside a
// game too.
#pragma once
#include <functional>
#include <memory>
#include <string>
#include <vector>

#include "core/canon.hpp"

namespace tpw {

class CardText {
 public:
  // cards: the loaded cards, by id. Both must outlive this
  CardText(const Json& catalog, std::function<const Json*(const std::string&)> card);
  ~CardText();

  // one tree as a line
  std::string expr(const Json& tree) const;
  // the tree with "me" and "foe" changed over: how the other player reads it
  Json swapped(const Json& tree) const;
  struct SpellText {
    std::string kind, body, text;
    std::vector<std::string> head;
  };
  SpellText spell(const Json& spell, const Json* card) const;
  // what an inspector draws: a box per spell {kind, label, name, head, written, lines, nodes}
  Json spellBoxes(const Json& spell, const Json* card) const;
  Json boxes(const Json& card) const;
  // the spells of a card in the order of its boxes: the summon rule, the default spell, activates, triggers, passives
  static std::vector<const Json*> spellList(const Json& card);
  std::string typeLine(const Json& card) const;
  std::string card(const Json& card) const;

 private:
  struct Words;
  std::unique_ptr<const Words> w_;
};

}  // namespace tpw
