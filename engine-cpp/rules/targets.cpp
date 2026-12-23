// targets.cpp - who may touch, target and see what, and the questions to a player (js/engine/targets.js).
#include "rules/common.hpp"

namespace tpw {
namespace {

Value orNone(const Value& v) { return v.isNull() ? Value(List{}) : v; }
// x, whose spell it is, the stack object resolving now, the player who plays it
bool allowed(Ctx& c, Text rule, const Value& x) {
  return truthy(c.call(rule, {x, orNone(c.self), orNone(Value::of(c.run->resolving)),
                              c.controller < 0 ? Value(List{}) : Value(List{c.controller})}));
}

}  // namespace

List Rules::touch(Ctx& c, const List& xs) {
  List out;
  for (const Value& x : xs) {
    if (allowed(c, w::canBeAffected, x)) {
      out.push_back(x);
      continue;
    }
    // while a stack object resolves, a thing it may not touch is named in the log, once
    if (x.ref() && c.run->hasNothing && !c.quiet && c.run->nothing.insert(keyOf(*x.ref())).second)
      note({{w::type, w::unaffected}, {w::source, Value::of(c.run->resolving)}, {w::on, x}});
  }
  return out;
}

bool Rules::sees(int p, Ref x) {
  Ctx c = context();
  if (!mapped(live_, w::visibleTo)) return true;
  // a player always sees a summon they control, and the zone it stands in
  const Object* o = st.find(x);
  if (o && o->place.at == At::board && controllerOf(o->id) == p) return true;
  const Ref z = o ? o->place.zone : x;
  if (z.kind() == Ref::Kind::zone)
    if (const Ref main = st.zone(z.number()).main; main && controllerOf(main) == p) return true;
  return includes(asSet(ask(c, w::visibleTo, {Value::of(x)})), p);
}

List Rules::legal(Ctx& c, const List& xs) {
  List out;
  for (const Value& x : xs)
    if (allowed(c, w::canBeTargeted, x)) out.push_back(x);
  return out;
}

List Rules::choose(Ctx& c, int player, const List& given, int n, Record about, int min) {
  List options = unique(given);
  if (c.secret) {  // secretly: its options are what the other player cannot rule out, and the answer is not told
    c.secret->cands = options;
    about.emplace_back(w::secret, 1);
  }
  if (n <= 0 || options.empty()) return {};
  const auto forced = [&] {
    const bool* on = st.config(w::askForced).boolean();
    return on && *on;
  };
  if (!c.chooser || (std::ssize(options) <= n && !forced())) {
    if (std::ssize(options) > n) options.resize(static_cast<std::size_t>(n));
    return options;
  }
  Question q;
  q.player = player;
  q.n = std::min(n, static_cast<int>(options.size()));
  q.min = std::min(min < 0 ? n : min, q.n);
  q.about = std::move(about);
  q.options = options;
  List out;
  for (Value& x : unique(c.chooser->ask(q)))
    if (includes(options, x) && std::ssize(out) < q.n) out.push_back(std::move(x));
  return out;
}

List Rules::cloudOptions(Ctx& c, int p, const List& from, bool board) {
  if (p < 0 || !mapped(c.dict, w::visibleTo)) return from;
  const auto boardish = [&](const Value& x) {
    const Ref r = x.ref() ? *x.ref() : Ref();
    const Object* o = st.find(r);
    return r.kind() == Ref::Kind::zone || (o && o->place.at == At::board);
  };
  if (!board && std::none_of(from.begin(), from.end(), boardish)) return from;
  List hidden;
  for (int z = 0; z < 20; ++z)
    if (!sees(p, Ref::zone(z))) hidden.push_back(Ref::zone(z));
  if (hidden.empty()) return from;
  List out;
  for (const Value& x : from)
    if (!boardish(x) || sees(p, *x.ref())) out.push_back(x);
  for (const Value& x : hidden) out.push_back(x);
  return unique(std::move(out));
}

List Rules::resolve(Ctx& c, const List& declared, const List& from) {
  List out;
  for (const Value& x : declared)
    for (const Value& y : asSet(c.call(w::targetStandsFor, {x, from}))) out.push_back(y);
  return unique(std::move(out));
}

// a pick with no option, or targets that are all gone, while a stack object resolves: said in the log, once for each node
void Rules::foundNothing(Ctx& c, Text kind, Node node, Record more) {
  if (!c.run->hasNothing || c.quiet || !c.run->nothing.insert(reinterpret_cast<std::uintptr_t>(node)).second) return;
  Record e{{w::type, w::foundNothing}, {w::kind, kind}, {w::what, Value::of(c.run->resolving)}};
  for (auto& x : more) e.push_back(std::move(x));
  note(std::move(e));
}

// ---- the words of a question
namespace {
bool holds(const Value& t, const Value& node) {
  if (same(t, node)) return true;
  const List* l = t.list();
  return l && std::any_of(l->begin(), l->end(), [&](const Value& x) { return holds(x, node); });
}
}  // namespace

Value Rules::written(const Value& v) {
  if (!v.text()) return {};
  const std::string& s = texts.str(*v.text());
  const std::size_t from = s.find_first_not_of(" \t\r\n");
  if (from == std::string::npos) return {};
  return texts.of(s.substr(from, s.find_last_not_of(" \t\r\n") - from + 1));
}
Value Rules::worded(const Ctx& c, int p, const Value& tree) {
  if (!wording || tree.isNull()) return {};
  return wording->expr(tree, p >= 0 && c.controller >= 0 && p != c.controller, true);
}
Record Rules::askAbout(const Ctx& c, Text kind, const Value& node, const Value& text, int p) {
  Record out{{w::kind, kind}};
  if (!wording) return out;
  Value prompt = written(text);
  if (prompt.isNull()) prompt = worded(c, p, !c.statement.isNull() && holds(c.statement, node) ? c.statement : node);
  out.emplace_back(w::prompt, prompt);
  return out;
}
// a written text is on the card, so both read it as it is; a made one is worded for each
Record Rules::nothingToDo(const Ctx& c, const Value& node, const Value& text, int p) {
  const Value own = written(text);
  Record out{{w::quoted, !own.isNull()}};
  if (!wording) return out;
  const Value& about = !c.statement.isNull() && holds(c.statement, node) ? c.statement : node;
  out.emplace_back(w::prompt, own.isNull() ? worded(c, p, about) : own);
  out.emplace_back(w::prompt1, own.isNull() ? worded(c, p < 0 ? 1 : 1 - p, about) : own);
  return out;
}

// ---- settling a spell for the stack
namespace {
bool isNode(const Value& t, Text name) {
  const List* l = t.list();
  return l && !l->empty() && (*l)[0].is(name);
}
// every part of a spell that may hold a node, in tree order
template <class F>
void parts(const Spell& s, bool when, F f) {
  for (const Param& p : s.params) f(p.value);
  f(s.cond);
  if (when) f(s.when);
  for (const auto* l : {&s.cost, &s.effect})
    for (const Value& t : *l) f(t);
}
void findTargets(const Value& t, const std::unordered_map<Node, int>* modes, std::vector<Value>& out) {
  const List* l = t.list();
  if (!l) return;
  if (isNode(t, w::target)) out.push_back(t);
  if (modes && isNode(t, w::choose))
    if (const auto it = modes->find(l); it != modes->end()) {  // only the mode that was picked
      if (const std::size_t i = static_cast<std::size_t>(it->second) + 2; i < l->size()) findTargets((*l)[i], modes, out);
      return;
    }
  for (std::size_t i = 1; i < l->size(); ++i) findTargets((*l)[i], modes, out);
}
void findFixed(const Value& t, std::vector<Value>& out) {
  const List* l = t.list();
  if (!l) return;
  if (isNode(t, w::readWhenPut)) out.push_back(t);
  for (std::size_t i = 1; i < l->size(); ++i) findFixed((*l)[i], out);
}
}  // namespace

std::vector<Value> Rules::targetNodes(const Spell& s, const std::unordered_map<Node, int>* modes) {
  std::vector<Value> out;
  parts(s, true, [&](const Value& t) { findTargets(t, modes, out); });
  return out;
}
std::vector<Value> Rules::fixedNodes(const Spell& s) {
  std::vector<Value> out;
  parts(s, false, [&](const Value& t) { findFixed(t, out); });
  return out;
}

// a mode is mode(condition, do) or a bare statement
bool Rules::modeOk(Ctx& c, const Value& m) { return !isNode(m, w::mode) || truthy(c.eval((*m.list())[1])); }
Value Rules::modeDo(const Value& m) { return isNode(m, w::mode) ? (*m.list())[2] : m; }

// asks one mode of a choose node now; -1 when none can be chosen. A mode that is only refused because of something its chooser
// cannot see is offered too, and does nothing
int Rules::askMode(Ctx& c, const Value& node) {
  const List& t = *node.list();
  const int p = whoIs(c, c.eval(t[1]));
  List options;
  for (std::size_t i = 2; i < t.size(); ++i)
    if (modeOk(c, t[i]) || (p >= 0 && hidden((*t[i].list())[1], c, p))) options.push_back(texts.of("mode" + std::to_string(i - 1)));
  if (options.empty()) return -1;
  Record about{{w::kind, w::mode}};
  if (wording) {  // each mode in words: its written text, else what it does
    Record labels;
    for (const Value& o : options) {
      const Value& m = t[static_cast<std::size_t>(std::stoi(texts.str(*o.text()).substr(4))) + 1];
      Value label = isNode(m, w::mode) && m.list()->size() > 3 ? written((*m.list())[3]) : Value();
      if (label.isNull()) label = worded(c, p, modeDo(m));
      labels.emplace_back(*o.text(), label.isNull() ? o : label);
    }
    about.emplace_back(w::labels, std::move(labels));
  }
  const List got = choose(c, p, options, 1, std::move(about));
  return got.empty() ? -1 : std::stoi(texts.str(*got[0].text()).substr(4)) - 1;
}

// the choose nodes of a spell in tree order; one inside a mode that was not picked is passed over. given: the picks of the stack
// object, to find the nodes again; none: asked now. Nothing when a choose has no mode to offer
std::optional<Rules::Modes> Rules::pickModes(const Spell& s, Ctx c, const Value* given, const Value* givenDuds) {
  Modes out;
  bool bad = false;
  const std::function<void(const Value&)> walk = [&](const Value& t) {
    const List* l = t.list();
    if (bad || !l) return;
    if (isNode(t, w::choose)) {
      const std::size_t n = out.list.size();
      const List* had = given ? given->list() : nullptr;
      const int i = given ? (had && n < had->size() ? static_cast<int>(num((*had)[n])) : -1) : askMode(c, t);
      out.list.push_back(i);
      if (i < 0) {
        bad = !given;
        return;
      }
      out.modes[l] = i;
      const Value& mode = (*l)[static_cast<std::size_t>(i) + 2];
      const List* duds = givenDuds ? givenDuds->list() : nullptr;
      if (given ? duds && includes(*duds, static_cast<double>(n)) : !modeOk(c, mode)) {
        out.duds.push_back(static_cast<double>(n));
        out.dudNodes.insert(l);
      }
      walk(mode);
      return;
    }
    for (std::size_t i = 1; i < l->size(); ++i) walk((*l)[i]);
  };
  parts(s, false, walk);
  if (bad) return {};
  return out;
}

// what a chooser may target: the real options; with clouds about, everything they cannot rule out from what they see
List Rules::offer(Ctx& c, int p, const Value& tree, const List& real) {
  if (p < 0 || !mapped(c.dict, w::visibleTo)) return real;
  Watch k;
  k.player = p;
  k.open = true;
  Ctx in = c;
  in.watch = &k;
  const List maybe = legal(c, asSet(in.eval(tree)));
  return cloudOptions(c, p, k.any ? maybe : real, k.board);
}

// the targets of a spell, in tree order. A parameter that is a target is set as soon as it is chosen: a later "from" may read it
bool Rules::declare(const Spell& s, Ctx& c) {
  c.params = c.params ? std::make_shared<Params>(*c.params) : std::make_shared<Params>();
  for (const Value& node : targetNodes(s, &c.run->modes)) {
    if (wording) {  // the statement that holds it words the question
      c.statement = node;
      parts(s, true, [&](const Value& x) {
        if (same(c.statement, node) && holds(x, node)) c.statement = x;
      });
    }
    const List& t = *node.list();
    const auto arg = [&](std::size_t i) { return i < t.size() ? t[i] : Value(); };
    const int p = whoIs(c, c.eval(arg(1)));
    List real;
    for (Value& x : legal(c, asSet(c.eval(arg(2)))))
      if (!c.run->putting || !same(x, Value(c.run->putting))) real.push_back(std::move(x));  // a spell never targets itself
    const List from = offer(c, p, arg(2), real);
    const int n = whole(num(c.eval(arg(3))));
    const bool optional = arg(4).is(w::optional_);
    if (!optional && n > 0 && from.empty()) return false;
    const List ids = choose(c, p, from, n, askAbout(c, w::target, node, arg(5), p), optional ? 0 : -1);
    c.run->targets[t.empty() ? nullptr : &t] = ids;
    for (const Param& q : s.params)
      if (same(q.value, node)) {
        const Value v = resolve(c, ids, real);
        const auto it = std::find_if(c.params->begin(), c.params->end(), [&](const auto& x) { return x.first == q.name; });
        if (it != c.params->end())
          it->second = v;
        else
          c.params->emplace_back(q.name, v);
      }
  }
  return true;
}

}  // namespace tpw
