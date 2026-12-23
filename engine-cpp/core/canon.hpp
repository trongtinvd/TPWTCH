// canon.hpp - the canonical text of a JSON value (js/engine/replay.js canon): no spaces, the keys of every object sorted, and the
// keys that change no play left out at any depth. The hash of a state is the FNV of this text.
#pragma once
#include <string>

#include "nlohmann/json.hpp"

namespace tpw {

using Json = nlohmann::json;

std::string canon(const Json& x);
// the text JSON.stringify gives (all keys, in sorted order): for lengths and messages
std::string plainText(const Json& x);
std::string numberText(double d);  // a finite number as JS writes it
// how many UTF-16 units a UTF-8 text has: what .length says in JS
std::size_t jsLength(const std::string& utf8);

}  // namespace tpw
