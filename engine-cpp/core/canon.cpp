#include "core/canon.hpp"

#include <algorithm>
#include <array>
#include <charconv>
#include <cmath>
#include <string_view>

namespace tpw {
namespace {

// js/engine/replay.js SKIP
constexpr std::array<std::string_view, 13> kSkip = {"pool", "ver",  "cmdN", "parent", "frames",  "cmds",
                                                    "cmdAt", "text", "say",  "prompt", "prompt1", "desc", "labels"};
bool skipped(const std::string& key) { return std::find(kSkip.begin(), kSkip.end(), key) != kSkip.end(); }

// a text as JSON.stringify writes it: only the quote, the backslash and the control characters are escaped
void quote(const std::string& s, std::string& out) {
  static constexpr char digits[] = "0123456789abcdef";
  out += '"';
  for (const char ch : s) {
    const auto c = static_cast<unsigned char>(ch);
    switch (c) {
      case '"': out += "\\\""; break;
      case '\\': out += "\\\\"; break;
      case '\b': out += "\\b"; break;
      case '\f': out += "\\f"; break;
      case '\n': out += "\\n"; break;
      case '\r': out += "\\r"; break;
      case '\t': out += "\\t"; break;
      default:
        if (c < 0x20) {
          out += "\\u00";
          out += digits[c >> 4];
          out += digits[c & 15];
        } else {
          out += ch;
        }
    }
  }
  out += '"';
}

// a number as JS writes it. The state holds whole numbers (checked over the fuzz games); a card may hold a fraction. Numbers JS
// writes with an exponent (from 1e21 up, below 1e-6) are not expected in either
void number(double d, std::string& out) {
  if (!std::isfinite(d)) {
    out += "null";
    return;
  }
  if (d == 0) d = 0;  // -0 is written 0
  char buf[400];
  const auto end = std::to_chars(buf, buf + sizeof buf, d, std::chars_format::fixed).ptr;
  out.append(buf, end);
}

void write(const Json& x, bool all, std::string& out) {
  switch (x.type()) {
    case Json::value_t::object: {
      out += '{';
      bool first = true;
      for (const auto& [k, v] : x.items()) {  // nlohmann::json keeps its keys sorted by their bytes
        if (!all && skipped(k)) continue;
        if (!first) out += ',';
        first = false;
        quote(k, out);
        out += ':';
        write(v, all, out);
      }
      out += '}';
      break;
    }
    case Json::value_t::array: {
      out += '[';
      bool first = true;
      for (const auto& v : x) {
        if (!first) out += ',';
        first = false;
        write(v, all, out);
      }
      out += ']';
      break;
    }
    case Json::value_t::string: quote(x.get_ref<const std::string&>(), out); break;
    case Json::value_t::boolean: out += x.get<bool>() ? "true" : "false"; break;
    case Json::value_t::number_integer:
    case Json::value_t::number_unsigned:
    case Json::value_t::number_float: number(x.get<double>(), out); break;
    default: out += "null";
  }
}

}  // namespace

std::string canon(const Json& x) {
  std::string out;
  write(x, false, out);
  return out;
}

std::string plainText(const Json& x) {
  std::string out;
  write(x, true, out);
  return out;
}

std::size_t jsLength(const std::string& utf8) {
  std::size_t n = 0;
  for (const char ch : utf8) {
    const auto c = static_cast<unsigned char>(ch);
    if ((c & 0xc0) != 0x80) n += c >= 0xf0 ? 2 : 1;  // a character outside the first plane takes two units
  }
  return n;
}

}  // namespace tpw
