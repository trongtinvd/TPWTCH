// random.hpp - the game's random numbers: mulberry32 on one 32-bit number that is part of the state (js/engine/board.js random).
// The same seed gives the same game in both engines, so nothing else in the library may make a random number.
#pragma once
#include <cstdint>

namespace tpw {

// the next number, 0 <= x < 1; moves the generator
constexpr double random(std::uint32_t& rng) {
  rng += 0x6d2b79f5u;
  std::uint32_t t = rng;
  t = (t ^ (t >> 15)) * (t | 1u);
  t ^= t + (t ^ (t >> 7)) * (t | 61u);
  return static_cast<double>(t ^ (t >> 14)) / 4294967296.0;
}

// a whole number, 0 <= x < n
constexpr int randomBelow(std::uint32_t& rng, int n) { return static_cast<int>(random(rng) * n); }

}  // namespace tpw
