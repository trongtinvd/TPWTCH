#include "core/hash.hpp"

namespace tpw {

std::string hex(std::uint32_t h) {
  static constexpr char digits[] = "0123456789abcdef";
  std::string out(8, '0');
  for (int i = 7; i >= 0; --i, h >>= 4) out[static_cast<std::size_t>(i)] = digits[h & 15u];
  return out;
}

}  // namespace tpw
