// math.cpp - Math and Values literals (js/engine/nodes/math.js). Bad input gives 0; division rounds toward minus infinity.
#include <algorithm>
#include <cmath>
#include <cstdint>

#include "rules/rules.hpp"

namespace tpw {
namespace {

double fin(double x) { return std::isfinite(x) ? x : 0; }
Value yes(bool b) { return b ? 1 : 0; }
// a number as JS makes it a 32-bit one
std::uint32_t bits(double d) {
  if (!std::isfinite(d)) return 0;
  const double m = std::fmod(std::trunc(d), 4294967296.0);
  return static_cast<std::uint32_t>(static_cast<std::int64_t>(m < 0 ? m + 4294967296.0 : m));
}
template <class F>
Value fold(Ctx& c, const Args& a, F f) {
  if (!a.size()) return 0;
  double x = c.num(a, 0);
  for (std::size_t i = 1; i < a.size(); ++i) x = f(x, c.num(a, i));
  return fin(x);
}

}  // namespace

void mathNodes(const Adder& add) {
  add("value", [](Ctx&, const Args& a) { return a.raw(0); });
  add("string", [](Ctx&, const Args& a) { return a.raw(0); });
  add("add", [](Ctx& c, const Args& a) { return fold(c, a, [](double x, double y) { return x + y; }); });
  add("subtract", [](Ctx& c, const Args& a) { return fold(c, a, [](double x, double y) { return x - y; }); });
  add("multiply", [](Ctx& c, const Args& a) { return fold(c, a, [](double x, double y) { return x * y; }); });
  add("divide", [](Ctx& c, const Args& a) {
    const double x = c.num(a, 0), y = c.num(a, 1);
    return Value(y == 0 ? 0 : fin(std::floor(x / y)));
  });
  add("pow", [](Ctx& c, const Args& a) {
    const double x = c.num(a, 0), y = c.num(a, 1);
    // JS: 1 or -1 to an endless power is no number; numbers here are finite
    return Value(fin(std::floor(std::pow(x, y))));
  });
  add("sqrt", [](Ctx& c, const Args& a) {
    const double x = c.num(a, 0);
    return Value(x < 0 ? 0 : std::floor(std::sqrt(x)));
  });
  add("log", [](Ctx& c, const Args& a) {
    const double x = c.num(a, 0), b = c.num(a, 1);
    if (x <= 0 || b <= 0 || b == 1) return Value(0);
    return Value(fin(std::floor(std::log(x) / std::log(b) + 1e-9)));
  });
  add("min", [](Ctx& c, const Args& a) { return fold(c, a, [](double x, double y) { return std::min(x, y); }); });
  add("max", [](Ctx& c, const Args& a) { return fold(c, a, [](double x, double y) { return std::max(x, y); }); });
  add("equal", [](Ctx& c, const Args& a) {
    const double x = c.num(a, 0);
    return yes(x == c.num(a, 1));
  });
  add("greaterThan", [](Ctx& c, const Args& a) {
    const double x = c.num(a, 0);
    return yes(x > c.num(a, 1));
  });
  add("lessThan", [](Ctx& c, const Args& a) {
    const double x = c.num(a, 0);
    return yes(x < c.num(a, 1));
  });
  add("and", [](Ctx& c, const Args& a) {
    for (std::size_t i = 0; i < a.size(); ++i)
      if (!c.truthy(a, i)) return Value(0);
    return Value(1);
  });
  add("or", [](Ctx& c, const Args& a) {
    for (std::size_t i = 0; i < a.size(); ++i)
      if (c.truthy(a, i)) return Value(1);
    return Value(0);
  });
  add("not", [](Ctx& c, const Args& a) { return yes(!c.truthy(a, 0)); });
  add("sameText", [](Ctx& c, const Args& a) {
    const std::string x = jsText(c.arg(a, 0), c.rules->texts);
    return yes(x == jsText(c.arg(a, 1), c.rules->texts));
  });
  add("stepWorked", [](Ctx& c, const Args& a) {
    const double i = c.num(a, 1) - 1;
    if (i < 0 || i > 30) return Value(0);
    return Value(static_cast<int>(bits(c.num(a, 0)) >> bits(i) & 1u));
  });
  add("stepsWorked", [](Ctx& c, const Args& a) {
    int n = 0;
    for (std::uint32_t m = bits(c.num(a, 0)); m; m >>= 1) n += static_cast<int>(m & 1u);
    return Value(n);
  });
}

}  // namespace tpw
