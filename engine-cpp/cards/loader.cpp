#include "cards/loader.hpp"

#include <algorithm>
#include <functional>
#include <optional>
#include <set>
#include <stdexcept>
#include <unordered_map>
#include <unordered_set>

namespace tpw {
namespace {

struct LoadError : std::runtime_error {
  using std::runtime_error::runtime_error;
};

using Names = std::vector<std::string>;
bool has(const Names& list, const std::string& x) { return std::find(list.begin(), list.end(), x) != list.end(); }

// the node a tree starts with ("" = no node)
const std::string& head(const Json& t) {
  static const std::string none;
  return t.is_array() && !t.empty() && t[0].is_string() ? t[0].get_ref<const std::string&>() : none;
}
std::string text(const Json& x) { return x.is_string() ? x.get<std::string>() : plainText(x); }

// does a tree use one of these nodes
bool reads(const Json& t, const Names& ids) {
  if (!t.is_array()) return false;
  if (has(ids, head(t))) return true;
  for (std::size_t i = 1; i < t.size(); ++i)
    if (reads(t[i], ids)) return true;
  return false;
}
bool asks(const Json& t) {
  static const Names ids = {"target", "pick", "pickTotal", "choose", "chooseNow", "mode", "sayYes", "readWhenPut"};
  return reads(t, ids);
}

// every param(name) of a declared name becomes param(prefix + name), and so does the remember(name) that makes one
Json rename(const Json& tree, const Names& names, const std::string& prefix) {
  if (!tree.is_array()) return tree;
  const std::string& h = head(tree);
  if (h == "param" && has(names, text(tree.at(1)))) return Json::array({"param", prefix + text(tree[1])});
  if (h == "remember") return Json::array({"remember", prefix + text(tree.at(1)), rename(tree.at(2), names, prefix)});
  Json out = tree;
  for (std::size_t i = 1; i < out.size(); ++i) out[i] = rename(tree[i], names, prefix);
  return out;
}

// the names a tree keeps with remember
void remembered(const Json& t, Names& out) {
  if (!t.is_array()) return;
  if (head(t) == "remember" && t.size() > 1 && t[1].is_string()) out.push_back(t[1].get<std::string>());
  for (const Json& x : t) remembered(x, out);
}

// ---- what the catalog says of the nodes
class Catalog {
 public:
  explicit Catalog(const Json& j) : combineMax(j.at("combineMax").get<std::size_t>()) {
    for (const Json& n : j.at("nodes")) nodes_[n.at("id").get<std::string>()] = &n;
    for (const Json& x : j.at("acting")) acting_.push_back(x.get<std::string>());
    for (const Json& x : j.at("random")) random_.push_back(x.get<std::string>());
  }
  const std::size_t combineMax;

  // does a tree only read the game: no action and no random order in it (checkPure), except in what runs later
  bool pure(const Json& t) const {
    const auto it = nodes_.find(head(t));
    if (it == nodes_.end()) return true;
    const Json& d = *it->second;
    const std::string& id = it->first;
    if (d.at("ret") == "action" || has(random_, id)) return false;
    for (std::size_t i = 1; i < t.size(); ++i) {
      const Json* a = arg(d, i);
      if (a && a->at("kind") == "slot" && !runsLater(t, id, *a) && !pure(t[i])) return false;
    }
    return true;
  }

 private:
  std::unordered_map<std::string, const Json*> nodes_;
  Names acting_, random_;

  static const Json* arg(const Json& d, std::size_t i) {
    const Json& args = d.at("args");
    if (i - 1 < args.size()) return &args[i - 1];
    return !args.empty() && args.back().value("rest", false) ? &args.back() : nullptr;
  }
  bool acts(const Json& name) const {
    if (!name.is_string()) return false;
    const auto& s = name.get_ref<const std::string&>();
    const auto it = nodes_.find(s);
    return has(acting_, s) || (it != nodes_.end() && it->second->at("ret") == "action");
  }
  bool runsLater(const Json& t, const std::string& id, const Json& a) const {
    if (id == "replaceSpell") return a.at("n") == "with";
    return id == "passiveMap" && a.at("n") == "to" && t.size() > 2 && acts(t[2]);
  }
};

// ---- types => the words they answer to (typeIndex). Upper and lower case: A-Z only
std::string lower(std::string s) {
  for (char& c : s)
    if (c >= 'A' && c <= 'Z') c = static_cast<char>(c - 'A' + 'a');
  return s;
}
class TypeIndex {
 public:
  explicit TypeIndex(const Json* vocabularies) {
    if (!vocabularies || !vocabularies->is_array()) return;
    for (const Json& v : *vocabularies) {
      const int base = static_cast<int>(entries_.size());
      for (const Json& n : v.at("nodes")) {
        Entry e;
        e.words.push_back(lower(n.at(0).get<std::string>()));
        for (const Json& a : n.at(1)) e.words.push_back(lower(a.get<std::string>()));
        const int up = n.at(2).get<int>();
        e.up = up < 0 ? -1 : base + up;
        const int at = static_cast<int>(entries_.size());
        for (const std::string& w : e.words) byWord_[w].push_back(at);
        entries_.push_back(std::move(e));
      }
    }
  }
  Json keys(const Json& types) const {
    std::set<std::string> out;
    if (types.is_array())
      for (const Json& t : types) {
        const std::string w = lower(t.get<std::string>());
        out.insert(w);
        if (const auto it = byWord_.find(w); it != byWord_.end())
          for (int e : it->second)
            for (; e >= 0; e = entries_[static_cast<std::size_t>(e)].up)
              for (const std::string& x : entries_[static_cast<std::size_t>(e)].words) out.insert(x);
      }
    return Json(std::vector<std::string>(out.begin(), out.end()));
  }

 private:
  struct Entry {
    std::vector<std::string> words;
    int up = -1;
  };
  std::vector<Entry> entries_;
  std::unordered_map<std::string, std::vector<int>> byWord_;
};

// ---- capsules and checks, written out in place
class Inliner {
 public:
  Inliner(const std::map<std::string, const Json*>& valid, const Catalog& catalog, std::size_t maxBytes)
      : valid_(valid), catalog_(catalog), maxBytes_(maxBytes) {}

  void spell(Json& s, const std::string& id) {
    // one ordered parameter list: a parameter comes after every parameter its value reads
    Spell st;
    const std::string kind = s.contains("kind") && s["kind"].is_string() ? s["kind"].get<std::string>() : "";
    const Names path = kind.empty() || kind == "default" ? Names{id} : Names{};
    const bool declared = s.contains("params") && s["params"].is_array();
    if (declared)
      for (const Json& p : s["params"]) {
        Json value = tree(p.value("value", Json()), path, st);
        st.extra.push_back({{"name", p.at("name")}, {"value", std::move(value)}});
      }
    for (const char* k : {"cond", "when"})
      if (s.contains(k) && !s[k].is_null()) s[k] = tree(s[k], path, st);
    for (const char* k : {"cost", "effect"})
      if (s.contains(k) && s[k].is_array())
        for (Json& x : s[k]) x = tree(x, path, st);
    if (declared || !st.extra.empty()) s["params"] = std::move(st.extra);
    limit(s);
  }

 private:
  struct Spell {
    int n = 0;
    Json extra = Json::array();
  };
  const std::map<std::string, const Json*>& valid_;
  const Catalog& catalog_;
  const std::size_t maxBytes_;

  void limit(const Json& t) const {
    if (jsLength(plainText(t)) > maxBytes_)
      throw LoadError("capsule inlining past the limit (" + std::to_string(maxBytes_) + " bytes)");
  }
  static Names with(Names path, const std::string& id) {
    path.push_back(id);
    return path;
  }
  const Json& target(const Json& t, const Names& path, const char* what) const {
    const std::string id = text(t.at(1));
    if (has(path, id)) {
      std::string all;
      for (const std::string& p : path) all += p + " -> ";
      throw LoadError("capsule cycle " + all + id);
    }
    const auto it = valid_.find(id);
    if (it == valid_.end()) throw LoadError(std::string(what) + " of unknown card " + id);
    return it->second->at("defaultSpell");
  }
  // the arg(name, value) of a capsule or check node; an arg is read in the outer spell's scope
  std::map<std::string, Json> passed(const Json& t, const Names& declared, const char* what, const Names& path, Spell& st) {
    std::map<std::string, Json> out;
    for (std::size_t i = 2; i < t.size(); ++i) {
      const std::string name = text(t[i].at(1));
      if (!has(declared, name)) throw LoadError(std::string(what) + " " + text(t[1]) + " has no parameter " + name);
      out[name] = tree(t[i].at(2), path, st);
    }
    return out;
  }
  static const Json& list(const Json& spell, const char* key) {
    static const Json none = Json::array();
    return spell.contains(key) && spell[key].is_array() ? spell[key] : none;
  }

  Json tree(const Json& t, const Names& path, Spell& st) {
    if (!t.is_array()) return t;
    if (head(t) == "check") return check(t, path, st);
    if (head(t) == "capsule") return capsule(t, path, st);
    Json out = t;
    for (std::size_t i = 1; i < out.size(); ++i) out[i] = tree(t[i], path, st);
    return out;
  }

  Json capsule(const Json& t, const Names& path, Spell& st) {
    const Json& spell = target(t, path, "capsule");
    const std::string id = text(t[1]);
    Names declared;
    for (const Json& p : list(spell, "params")) declared.push_back(p.at("name").get<std::string>());
    Names own = declared;
    remembered(spell.value("effect", Json()), own);
    const auto args = passed(t, declared, "capsule", path, st);
    const std::string prefix = id + "#" + std::to_string(++st.n) + ".";
    const Names inner = with(path, id);
    for (const Json& p : list(spell, "params")) {
      const std::string name = p.at("name").get<std::string>();
      const auto it = args.find(name);
      Json value = it != args.end() ? it->second : tree(rename(p.value("value", Json()), own, prefix), inner, st);
      st.extra.push_back({{"name", prefix + name}, {"value", std::move(value)}});
    }
    Json body = Json::array();
    for (const Json& x : list(spell, "effect")) body.push_back(tree(rename(x, own, prefix), inner, st));
    if (body.size() > catalog_.combineMax)
      throw LoadError("capsule " + id + " has more than " + std::to_string(catalog_.combineMax) + " statements");
    if (body.size() == 1) {
      Json one = std::move(body[0]);
      limit(one);
      return one;
    }
    body.insert(body.begin(), "combine");
    limit(body);
    return body;
  }

  // a check is a value: the one statement of that card's default spell, its parameters replaced by what is passed for them
  Json check(const Json& t, const Names& path, Spell& st) {
    const Json& spell = target(t, path, "check");
    const std::string id = text(t[1]);
    const Json &params = list(spell, "params"), &body = list(spell, "effect");
    Names declared;
    for (const Json& p : params) declared.push_back(p.at("name").get<std::string>());
    if (body.size() != 1) throw LoadError("check " + id + " must be one statement (a value)");
    const auto args = passed(t, declared, "check", path, st);
    bool ok = catalog_.pure(body[0]) && !asks(body[0]);
    for (const Json& p : params) {
      const Json v = p.value("value", Json());
      ok = ok && catalog_.pure(v) && !asks(v);
    }
    if (!ok) throw LoadError("check " + id + " must only read the game (no actions, no questions)");
    // a passed tree reading it / outerIt must not land inside a filter of the check (it would read the wrong object)
    const std::function<Json(const Json&, const Names&, bool)> sub = [&](const Json& x, const Names& seen, bool inside) -> Json {
      if (!x.is_array()) return x;
      const std::string& h = head(x);
      if (h == "param" && has(declared, text(x.at(1)))) {
        const std::string name = text(x[1]);
        if (has(seen, name)) throw LoadError("check " + id + ": parameter " + name + " reads itself");
        if (const auto it = args.find(name); it != args.end()) {
          if (inside && reads(it->second, {"it", "outerIt"}))
            throw LoadError("check " + id + ": parameter " + name + " is read inside a filter, pass it without it / outer");
          return it->second;
        }
        for (const Json& p : params)
          if (p.at("name") == name) {
            const Json v = p.value("value", Json());
            return v.is_null() ? x : sub(v, with(seen, name), inside);
          }
      }
      const bool binds = h == "filter" || h == "forEach" || h == "forPicked";
      Json out = x;
      for (std::size_t i = 1; i < out.size(); ++i) out[i] = sub(x[i], seen, inside || (binds && i > 1));
      return out;
    };
    Json out = tree(sub(body[0], {}, false), with(path, id), st);
    limit(out);
    return out;
  }
};

}  // namespace

LoadedPool loadPool(const Json& cards, const Json& catalogJson, const LoadOptions& options) {
  LoadedPool out;
  const Catalog catalog(catalogJson);
  const TypeIndex types(options.types);
  std::map<std::string, const Json*> valid;
  for (const Json& c : cards) {
    const std::string id = c.at("id").get<std::string>();
    if (!valid.emplace(id, &c).second)
      out.errors.push_back(id + ": two cards have this id");
    else
      out.order.push_back(id);
  }
  Inliner inliner(valid, catalog, options.maxBytes);
  Names loaded;
  for (const std::string& id : out.order) {
    Json c = *valid.at(id);
    c["typeKeys"] = types.keys(c.value("types", Json()));
    try {
      if (c.contains("defaultSpell") && c["defaultSpell"].is_object()) inliner.spell(c["defaultSpell"], id);
      for (const char* k : {"activate", "trigger", "passive"})
        if (c.contains(k) && c[k].is_array())
          for (Json& s : c[k]) inliner.spell(s, id);
    } catch (const LoadError& e) {
      out.errors.push_back(id + ": " + e.what());
      continue;
    }
    loaded.push_back(id);
    out.cards.emplace(id, std::move(c));
  }
  out.order = std::move(loaded);
  return out;
}

}  // namespace tpw
