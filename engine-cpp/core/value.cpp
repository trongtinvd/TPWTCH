#include "core/value.hpp"

namespace tpw {

std::string Ref::text() const {
  const int n = number();
  switch (kind()) {
    case Kind::zone:
      return std::string("z") + (n >= 10 ? '1' : '0') + (n % 10 >= 5 ? 'b' : 'f') + static_cast<char>('0' + n % 5);
    case Kind::card: return "c" + std::to_string(n);
    case Kind::lesser: return "s" + std::to_string(n);
    case Kind::ability: return "a" + std::to_string(n);
    default: return "";
  }
}

Ref Ref::parse(std::string_view s) {
  if (s.size() < 2 || s.size() > 9) return {};
  if (s[0] == 'z') {
    if (s.size() != 4 || (s[1] != '0' && s[1] != '1') || (s[2] != 'f' && s[2] != 'b') || s[3] < '0' || s[3] > '4') return {};
    return zone((s[1] - '0') * 10 + (s[2] == 'b' ? 5 : 0) + (s[3] - '0'));
  }
  const Kind k = s[0] == 'c' ? Kind::card : s[0] == 's' ? Kind::lesser : s[0] == 'a' ? Kind::ability : Kind::none;
  if (k == Kind::none || s[1] == '0') return {};
  int n = 0;
  for (const char c : s.substr(1)) {
    if (c < '0' || c > '9') return {};
    n = n * 10 + (c - '0');
  }
  return object(k, n);
}

Json toJson(const Value& v, const Texts& texts) {
  if (const bool* b = v.boolean()) return *b;
  if (const double* d = v.number()) return *d;
  if (const Text* t = v.text()) return texts.str(*t);
  if (const Ref* r = v.ref()) {
    if (r->kind() == Ref::Kind::player) return r->number();
    return *r ? Json(r->text()) : Json();
  }
  if (const List* l = v.list()) {
    Json out = Json::array();
    for (const Value& x : *l) out.push_back(toJson(x, texts));
    return out;
  }
  if (const Record* r = v.record()) {
    Json out = Json::object();
    for (const auto& [k, x] : *r) out[texts.str(k)] = toJson(x, texts);
    return out;
  }
  return nullptr;
}

Value toValue(const Json& j, Texts& texts) {
  if (j.is_boolean()) return j.get<bool>();
  if (j.is_number()) return j.get<double>();
  if (j.is_string()) {
    const auto& s = j.get_ref<const std::string&>();
    if (const Ref r = Ref::parse(s)) return r;
    return texts.of(s);
  }
  if (j.is_array()) {
    List out;
    out.reserve(j.size());
    for (const Json& x : j) out.push_back(toValue(x, texts));
    return out;
  }
  if (j.is_object()) {
    Record out;
    out.reserve(j.size());
    for (const auto& [k, x] : j.items()) out.emplace_back(texts.of(k), toValue(x, texts));
    return out;
  }
  return {};
}

Value toTree(const Json& j, Texts& texts) {
  if (j.is_string()) return texts.of(j.get_ref<const std::string&>());
  if (j.is_array()) {
    if (j.size() == 2 && j[0] == "$v") return List{w::v, toValue(j[1], texts)};
    List out;
    out.reserve(j.size());
    for (const Json& x : j) out.push_back(toTree(x, texts));
    return out;
  }
  if (j.is_object()) {
    Record out;
    out.reserve(j.size());
    for (const auto& [k, x] : j.items()) out.emplace_back(texts.of(k), toTree(x, texts));
    return out;
  }
  return toValue(j, texts);
}

}  // namespace tpw
