// check.hpp - what is wrong or missing in a card (NodeCatalog.validateCard in js/dev/node-catalog.js): for the makers and the
// tests. Same rules, same words, same order.
#pragma once
#include <functional>
#include <string>

#include "core/canon.hpp"

namespace tpw {

// [{path: [keys into the card], level, msg}]. level: error = broken, empty = a slot to fill, warn = allowed, probably a mistake.
// catalog: cards/catalog.json. card: a card file with every field its frame has (a missing one is a mistake)
Json checkCard(const Json& catalog, const Json& card);

// A written description holds a hash of the nodes it was written for: {of} and, with capsules, {caps: {card id: hash}}. When they
// change, the text is outdated. key: "desc", or "matDesc" for the materials of a summon rule. find: a card file by its id
Json describedNodes(const Json& catalog, const Json& spell, const std::string& key,
                    const std::function<const Json*(const std::string&)>& find);

}  // namespace tpw
