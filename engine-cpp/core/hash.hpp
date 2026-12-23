// hash.hpp - FNV-1a, 32 bits, over the UTF-8 bytes of a text: the same digits as Replay.fnv in js/engine/replay.js.
#pragma once
#include <cstdint>
#include <string>
#include <string_view>

namespace tpw {

inline constexpr std::uint32_t kFnvStart = 0x811c9dc5u;

// goes on from the value of an earlier text, so a long text can be hashed in pieces
constexpr std::uint32_t fnv(std::string_view text, std::uint32_t from = kFnvStart) {
  for (const char c : text) from = (from ^ static_cast<unsigned char>(c)) * 0x01000193u;
  return from;
}

// 8 hex digits
std::string hex(std::uint32_t h);

}  // namespace tpw
