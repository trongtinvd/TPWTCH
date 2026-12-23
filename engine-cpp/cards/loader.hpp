// loader.hpp - loads a card pool (js/engine/loader.js): refuses duplicate ids, writes every capsule and check out in place, gives
// each card the words its types answer to. The errors read the same as in JS.
// Not here yet: the card check (NodeCatalog.validateCard): cards are expected to have passed it.
#pragma once
#include <map>
#include <string>
#include <vector>

#include "core/canon.hpp"

namespace tpw {

struct LoadedPool {
  std::vector<std::string> order;     // the ids, in the order of the source
  std::map<std::string, Json> cards;  // id -> the card with flat spells and typeKeys
  std::vector<std::string> errors;
};

struct LoadOptions {
  const Json* types = nullptr;                   // the type vocabularies (config/types/*.json), a list
  std::size_t maxBytes = 200u * 1024u * 1024u;  // how long one spell may get (Engine.LIMITS.bytes)
};

// catalog: cards/catalog.json (node tests/run.js --cpp-files): what each node returns and takes
LoadedPool loadPool(const Json& cards, const Json& catalog, const LoadOptions& options = {});

}  // namespace tpw
