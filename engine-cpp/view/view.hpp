// view.hpp - what one seat may see, as plain JSON (js/engine/view.js, events.js, the names of narrate.js). A screen draws this,
// never the state. A hidden card is a stub {id: "h..", hidden: true, owner, place}: its id is a hash of the seed, the seat and
// the real id, so it says nothing about which card it is. Decks are counts only. A question is shown in full only to its chooser.
#pragma once
#include <memory>
#include <optional>
#include <string>
#include <unordered_map>
#include <vector>

#include "rules/rules.hpp"
#include "view/text.hpp"

namespace tpw {

inline constexpr int kEverybody = -1;  // the seat that sees everything: a full log

class Views : public Wording {
 public:
  explicit Views(Rules& rules);  // and gives the rules their words

  // the whole view of a seat (0 / 1). all: nothing hidden (playing against yourself)
  Json see(int seat, bool all = false);
  // one event as a seat may know it; the words come later, from this alone
  Json event(const Event& e, int seat);
  // the commands a player could send now; none while a question waits (it is answered through the view)
  Json actions(int player);
  // an id as a seat may name it, and the real one behind such an id
  Value idFor(int seat, const Value& x) { return refOf(seat, false, x); }
  Value real(int seat, const Value& x);

  // a command as a seat may read it: the ids it may name now, with the names it may see
  Json command(const Json& cmd, int seat);

  // for notes about a game, as somebody who sees everything reads them: a name, an answer ("picks Havnis for Merrli: Fusion")
  std::string nameFor(const Value& x) { return name(x, kEverybody); }
  std::string answered(const Choice& c, const List& ids) { return answerWords(c, ids, c.player, kEverybody, {}); }

  // Wording
  Value expr(const Value& tree, bool swapped, bool names) override;
  Value said(const Choice& c, const List& ids, int player) override;

 private:
  struct Seen {  // a view being made
    int seat;
    bool all;
    Json objs = Json::object();
  };
  Json seeNow(int seat, bool all);
  std::string add(Seen& v, Ref id);
  Json object(const Seen& v, const Object& o);
  Json plainObject(const Seen& v, const Object& o);
  Json stackObject(const Seen& v, const Object& o);
  Json card(const Object& o, bool cloud, int seat) const;  // a stub
  bool clouded(int seat, bool all, Ref x);
  Value refOf(int seat, bool all, const Value& x);
  Json idOf(int seat, bool all, Ref x) { return json(refOf(seat, all, Value::of(x))); }
  Json scrub(int seat, bool all, const Json& x);
  Json statuses(int seat, bool all, const std::vector<Status>& list);
  Json maps(int seat, bool all, Ref x);
  Json secrets(int seat, bool all);
  Json targets(int seat, bool all, const Object& o);
  Json setOffBy(int seat, const Value& by);
  Json about(const Choice& c, int seat);
  Json abilities(Ref holder);
  Json zone(Seen& v, int z);
  Json player(int seat, bool all, int p);
  Json known(Seen& v, int p);
  List byName(const List& ids);
  bool sourceHidden(int seat, bool all, const Value& x);
  std::string diedHow(Ref id) const;
  std::string cameFrom(Ref id) const;

  // names, as a seat saw the things (kEverybody: P1 and P2)
  std::string playerName(int p, int seat) const;
  std::string whose(int p, int seat) const;
  std::string zoneName(int z, int seat) const;
  std::string name(const Value& x, int seat);
  std::string movedName(const Record& e, int seat);
  bool inSight(const Value& place, int owner, int seat);
  Json nameOf(const Object& o);  // its name now: a map may change it
  std::string label(Ref x) const { return r.texts.str(r.label(x)); }
  std::string cloudSource(const Object& source, int seat);
  std::string answerWords(const Choice& c, const List& ids, int player, int seat,
                          const std::unordered_map<std::uint64_t, std::string>& gone);
  Json ref(const Value& x, int seat, const std::string* name = nullptr);
  Json place(const Value& p, int owner, int seat);
  // card text
  const Json* source(Text spellRef) const;
  std::string spellText(Text spellRef);
  Json boxes(Text spellRef);
  std::vector<Text> spellsNow(Ref holder);
  std::string changedText(const Object& o);
  bool spellsChanged(Ref x);
  // what the seat's own things could do now, one mark per box
  Json track(int seat, const Object& o);
  Json spellMark(int seat, const Object& o, const Spell& s);
  Json noRoom(int seat, const Object& o, const Card& c);

  Json json(const Value& v) const { return toJson(v, r.texts); }
  double ask(Text what, Ref x);

  Rules& r;
  State& st;
  CardText text_, bare_;  // with and without the names of cards
  std::unordered_map<const List*, std::pair<Value, Value>> words_[3];
  std::unordered_map<std::uint32_t, Json> cards_, boxes_;
};

}  // namespace tpw
