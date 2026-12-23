// choices.cpp - the nodes a player answers, and what was settled when a spell was put on the
// stack.
#include <algorithm>
#include <cmath>
#include <limits>
#include <map>
#include <set>

#include "rules/rules.hpp"

namespace tpw {
namespace {

int who(const Ctx& c, const Value& word) {
  if (c.controller < 0) return -1;
  return word.is(w::me) ? c.controller : word.is(w::foe) ? 1 - c.controller : -1;
}
Value playerValue(int p) { return p < 0 ? Value() : Value(p); }
Record with(int p, Record more) {
  more.emplace_back(w::player, playerValue(p));
  return more;
}
int minOf(const Value& need) { return need.is(w::optional_) ? 0 : -1; }
int count(Ctx& c, const Args& a, std::size_t i) { return static_cast<int>(std::clamp(std::floor(c.num(a, i)), -1e9, 1e9)); }

List pick(Ctx& c, const Args& a, const Value& text, const Value& need) {
  const Node node = c.node.list();
  const int p = who(c, c.arg(a, 0)), n = count(c, a, 2);
  const List real = c.set(a, 1);
  const List options =
      c.secret ? c.rules->offer(c, p, a.raw(1), real) : real;  // a secret pick: no option tells what a cloud hides
  if (n > 0 && options.empty()) c.rules->foundNothing(c, w::pick, node, with(p, c.rules->nothingToDo(c, c.node, text, p)));
  return c.rules->choose(c, p, options, n, c.rules->askAbout(c, w::pick, c.node, text, p), minOf(need));
}

// ---- pickTotal: with total s and smallest worth m picked so far, is there a choice among the groups (one of each) that reaches
// "need" with no object that could be left out? For each smallest worth v the end may have: only objects worth v or more
bool canFinish(double s, double m, double need, const std::vector<std::vector<double>>& groups) {
  if (s >= need) return s - m < need;
  std::set<double> lows;
  for (const auto& g : groups)
    for (const double x : g)
      if (x < m) lows.insert(x);
  if (std::isfinite(m)) lows.insert(m);
  for (const double v : lows) {
    const double top = need + v - 1;
    std::set<double> sums{s};
    for (const auto& g : groups) {
      std::set<double> next = sums;
      for (const double t : sums)
        for (const double x : g)
          if (x >= v && t + x <= top) next.insert(t + x);
      sums = std::move(next);
    }
    if (*sums.rbegin() >= need) return true;
  }
  return false;
}

Value pickTotal(Ctx& c, const Args& a) {
  Rules& r = *c.rules;
  const Node node = c.node.list();
  const int p = who(c, c.arg(a, 0));
  const double need = std::ceil(c.num(a, 3));
  const bool apart = c.arg(a, 4).is(w::different);
  struct Item {
    Value x;
    double worth;
    std::string name;
  };
  std::vector<Item> items, out;
  for (const Value& x : unique(c.set(a, 1))) {
    Ctx in = c.each(x);
    const double worth = std::floor(in.num(a, 2));
    if (worth <= 0) continue;
    std::string name;
    if (apart) {
      Ctx plain = r.context();
      name = jsText(plain.call(w::name, {List{x}}), r.texts);
    }
    items.push_back({x, worth, std::move(name)});
  }
  double sum = 0, low = std::numeric_limits<double>::infinity();
  while (sum < need) {
    std::vector<const Item*> free;
    for (const Item& i : items)
      if (std::none_of(out.begin(), out.end(), [&](const Item& o) { return same(o.x, i.x) || (apart && o.name == i.name); }))
        free.push_back(&i);
    List options;
    std::map<std::pair<double, std::string>, bool> known;  // the answer is the same for the same name and worth
    for (const Item* i : free) {
      const auto key = std::pair{i->worth, apart ? i->name : std::string()};
      auto it = known.find(key);
      if (it == known.end()) {
        std::vector<std::vector<double>> groups;
        std::map<std::string, std::size_t> byName;
        for (const Item* y : free) {
          if (y == i || (apart && y->name == i->name)) continue;
          if (!apart) {
            groups.push_back({y->worth});
            continue;
          }
          const auto [g, isNew] = byName.try_emplace(y->name, groups.size());
          if (isNew) groups.emplace_back();
          groups[g->second].push_back(y->worth);
        }
        it = known.emplace(key, canFinish(sum + i->worth, std::min(low, i->worth), need, groups)).first;
      }
      if (it->second) options.push_back(i->x);
    }
    if (options.empty()) {
      // only a written text says what it was
      const Value text = r.written(a.raw(5));
      Record note{{w::player, playerValue(p)}, {w::quoted, !text.isNull()}};
      if (r.wording) note.insert(note.end(), {{w::prompt, text}, {w::prompt1, text}});
      r.foundNothing(c, w::pick, node, std::move(note));
      return List{};
    }
    Record about = r.askAbout(c, w::pick, c.node, a.raw(5), p);
    if (r.wording) {
      const Value said = about.back().second;
      about.back().second = r.texts.of((said.isNull() ? "Choose" : r.texts.str(*said.text())) + " (" + jsText(sum, r.texts) +
                                       " of " + jsText(need, r.texts) + ")");
    }
    const List got = r.choose(c, p, options, 1, std::move(about), 0);
    if (got.empty()) return List{};
    const auto i = std::find_if(items.begin(), items.end(), [&](const Item& x) { return same(x.x, got[0]); });
    out.push_back(*i);
    sum += i->worth;
    low = std::min(low, i->worth);
  }
  List xs;
  for (Item& i : out) xs.push_back(std::move(i.x));
  return xs;
}

// was the latest move of x a cost, paid while this stack object was being put on the stack?
bool paidBy(const State& st, const Value& x, Ref stackObject) {
  const auto& ev = st.events();
  const auto is = [](const Record& e, Text k, const Value& v) {
    const Value* f = get(e, k);
    return f && same(*f, v);
  };
  for (std::size_t i = ev.size(); i-- > 0;) {
    if (!is(*ev[i], w::type, w::move) || !is(*ev[i], w::what, x)) continue;
    const Value* parent = get(*ev[i], w::parent);
    if (!is(*ev[i], w::by, w::cost) || !parent) return false;
    for (std::size_t j = i; j-- > 0;)
      if (is(*ev[j], w::seq, *parent)) return is(*ev[j], w::type, w::putting) && is(*ev[j], w::what, stackObject);
    return false;
  }
  return false;
}

}  // namespace

void choiceNodes(const Adder& add) {
  add("pick", [](Ctx& c, const Args& a) { return Value(pick(c, a, a.raw(3), a.raw(4))); });
  add("forPicked", [](Ctx& c, const Args& a) {
    int k = 0;
    for (const Value& x : pick(c, a, a.raw(4), {})) {
      Ctx in = c.each(x);
      if (in.truthy(a, 3)) k = 1;
    }
    return Value(k);
  });
  add("pickTotal", pickTotal);
  // declared on the stack: those still there and legal; not declared: chosen now
  add("target", [](Ctx& c, const Args& a) {
    Rules& r = *c.rules;
    const Node node = c.node.list();
    const List from = r.legal(c, c.set(a, 1));
    if (const auto it = c.run->targets.find(node); it != c.run->targets.end()) {
      const List ids = it->second;
      List out = r.resolve(c, ids, from);
      if (!ids.empty() && out.empty()) {
        List gone;  // a target this spell's own cost moved is not "gone"
        for (const Value& x : ids)
          if (!c.run->resolving || !paidBy(r.st, x, c.run->resolving)) gone.push_back(x);
        if (!gone.empty()) r.foundNothing(c, w::target, node, {{w::gone, gone}});
      }
      return Value(std::move(out));
    }
    const int p = who(c, c.arg(a, 0));
    return Value(r.resolve(c,
                           r.choose(c, p, r.cloudOptions(c, p, from, false), count(c, a, 2),
                                    r.askAbout(c, w::target, c.node, a.raw(4), p), minOf(a.raw(3))),
                           from));
  });
  // one of the modes: picked when the spell was put on the stack, or now (chooseNow, or a run without the stack)
  add("mode", [](Ctx& c, const Args& a) { return c.arg(a, 1); });
  add("choose", [](Ctx& c, const Args& a) {
    const Value node = c.node;
    const auto it = c.run->modes.find(node.list());
    const bool settled = it != c.run->modes.end();
    const int i = settled ? it->second : c.rules->askMode(c, node);
    if (i < 0 || i + 1 >= std::ssize(*node.list()) - 1) return Value(0);
    const Value mode = a.raw(static_cast<std::size_t>(i) + 1);
    if (settled ? c.run->duds.contains(node.list()) : !c.rules->modeOk(c, mode)) return Value(0);
    return c.eval(Rules::modeDo(mode));
  });
  add("chooseNow", [](Ctx& c, const Args& a) {
    const int i = c.rules->askMode(c, c.node);
    const Value mode = i < 0 ? Value() : a.raw(static_cast<std::size_t>(i) + 1);
    return i < 0 || !c.rules->modeOk(c, mode) ? Value(0) : c.eval(Rules::modeDo(mode));
  });
  // yes = 1, no = 0; nobody to ask = yes
  add("sayYes", [](Ctx& c, const Args& a) {
    List ps;
    for (const Value& x : unique(c.set(a, 0)))
      if (playerOf(x) >= 0) ps.push_back(x);
    ps = c.rules->touch(c, ps);
    if (ps.empty()) return Value(0);
    Record about{{w::kind, w::sayYes}};
    if (!c.it.isNull()) about.emplace_back(w::it_, c.it);
    if (const Value text = c.rules->written(a.raw(1)); !text.isNull()) about.emplace_back(w::prompt, text);
    const List got = c.rules->choose(c, playerOf(ps[0]), {w::yes, w::no}, 1, std::move(about));
    return Value(!got.empty() && got[0].is(w::yes) ? 1 : 0);
  });
  // the number read when the spell was put on the stack
  add("readWhenPut", [](Ctx& c, const Args& a) {
    const auto it = c.run->fixed.find(c.node.list());
    return Value(it != c.run->fixed.end() ? it->second : c.num(a, 0));
  });
  // inside a map's "to": that map ends itself
  add("endThisMap", [](Ctx& c, const Args&) {
    if (!c.map) return Value(0);
    const auto* list = c.rules->statusesOf(c.map->holder);
    if (!list) return Value(0);
    const auto mine = [&](const Status& s) { return s.kind == StatusKind::map && s.seq == c.map->seq; };
    const auto it = std::find_if(list->begin(), list->end(), mine);
    if (it == list->end()) return Value(0);
    const auto i = it - list->begin();
    auto& edit = c.rules->editStatuses(c.map->holder);
    edit.erase(edit.begin() + i);
    return Value(1);
  });
}

}  // namespace tpw
