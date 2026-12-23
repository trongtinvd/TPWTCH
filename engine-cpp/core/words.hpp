// words.hpp - the texts the rules themselves know, with fixed numbers: a table of texts starts with them, so w::me is the same Text
// in every game. The last letter _ keeps clear of C++ keywords.
#pragma once
#include <array>
#include <cstdint>
#include <string_view>

// clang-format off
#define TPW_WORDS(X) \
  X(v,"$v") \
  /* who, where */ \
  X(me,"me") X(foe,"foe") X(any,"any") X(all,"all") X(active,"active") X(nonActive,"nonActive") \
  X(front,"front") X(back,"back") X(empty_,"empty") X(occupied,"occupied") X(main,"main") X(support,"support") X(lesser,"lesser") X(top,"top") \
  X(none,"none") X(board,"board") X(stack,"stack") X(hand,"hand") X(deck,"deck") X(extra,"extra") X(gy,"gy") X(exile,"exile") \
  X(deckTop,"deckTop") X(deckBottom,"deckBottom") X(exileFaceDown,"exileFaceDown") X(vanish,"vanish") X(at,"at") X(zone,"zone") X(role,"role") X(down,"down") X(end,"end") X(bottom,"bottom") \
  /* cards and spells */ \
  X(spell,"spell") X(ability,"ability") X(trigger,"trigger") X(attack,"attack") X(card,"card") X(summon,"summon") X(activate,"activate") X(passive,"passive") X(default_,"default") \
  X(unit,"unit") X(enchantment,"enchantment") X(summonUnit,"summonUnit") X(summonEnchantment,"summonEnchantment") X(extraDeckUnit,"extraDeckUnit") X(character,"character") \
  X(value,"value") X(combat,"combat") X(passing,"passing") X(put,"put") X(resolved,"resolved") X(summoned,"summoned") X(Slow,"Slow") X(Quick,"Quick") X(Fast,"Fast") X(slow,"slow") X(fast,"fast") \
  X(params,"params") X(name,"name") X(cardId,"cardId") X(id,"id") X(owner,"owner") X(controller,"controller") X(with,"with") X(plusOne,"+1/+1") \
  /* events */ \
  X(type,"type") X(seq,"seq") X(what,"what") X(from,"from") X(to,"to") X(by,"by") X(as,"as") X(player,"player") X(n,"n") X(source,"source") X(flags,"flags") X(parent,"parent") X(cmdN,"cmdN") \
  X(move,"move") X(damage,"damage") X(paid,"paid") X(life,"life") X(cast,"cast") X(step,"step") X(start,"start") X(declared,"declared") X(roleSpell,"roleSpell") X(resolving,"resolving") X(putting,"putting") X(when,"when") X(kind,"kind") \
  X(draw,"draw") X(deal,"deal") X(mill,"mill") X(discard,"discard") X(dies,"dies") X(material,"material") X(job,"job") X(pays,"pays") X(over,"over") X(power,"power") X(noCost,"noCost") \
  X(effect,"effect") X(cost,"cost") X(rule,"rule") X(setup,"setup") X(unaffected,"unaffected") X(on,"on") \
  /* history */ \
  X(draws,"draws") X(addedFromDeck,"addedFromDeck") X(mills,"mills") X(discards,"discards") X(casts,"casts") X(summons,"summons") X(mainSummons,"mainSummons") X(deaths,"deaths") X(damageDealt,"damageDealt") \
  X(damageTaken,"damageTaken") X(lifeGained,"lifeGained") X(lifePaid,"lifePaid") X(lifeLost,"lifeLost") X(attacks,"attacks") X(unitDeaths,"unitDeaths") X(toGy,"toGy") X(moves,"moves") X(turn,"turn") X(game,"game") \
  /* statuses */ \
  X(map,"map") X(counter,"counter") X(revealed,"revealed") X(stackDamage,"stackDamage") X(bonus,"bonus") X(nonLethal,"nonLethal") X(temporary,"temporary") X(strikeBack,"strikeBack") \
  /* functions the rules ask or map */ \
  X(hp,"hp") X(maxHp,"maxHp") X(spellsOf,"spellsOf") X(spellEffect,"spellEffect") X(canUseSpells,"canUseSpells") X(canAttack,"canAttack") X(diesAtLethal,"diesAtLethal") X(attackIsDirect,"attackIsDirect") \
  X(typesOf,"typesOf") X(visibleTo,"visibleTo") X(canBeTargeted,"canBeTargeted") X(canBeAffected,"canBeAffected") X(targetStandsFor,"targetStandsFor") X(canFillSlot,"canFillSlot") X(attackSpeed,"attackSpeed") \
  X(passiveMap,"passiveMap") X(castCards,"castCards") X(forEach,"forEach") X(forPicked,"forPicked") X(filter,"filter") X(param,"param") X(string_,"string") X(askForced,"askForced") \
  /* questions */ \
  X(pick,"pick") X(target,"target") X(optional_,"optional") X(different,"different") X(foundNothing,"foundNothing") X(quoted,"quoted") X(gone,"gone") \
  X(i,"i") X(of,"of") X(picked,"picked") X(included,"included") X(bottomWord,"topOrBottom")
// clang-format on

namespace tpw {

struct Text {
  std::uint32_t n = 0;  // 0 = the empty text
  friend constexpr bool operator==(Text, Text) = default;
};

namespace w {
enum : std::uint32_t {
  zero_,
#define X(name, text) n_##name,
  TPW_WORDS(X)
#undef X
      count_
};
#define X(name, text) inline constexpr Text name{n_##name};
TPW_WORDS(X)
#undef X
inline constexpr std::array<std::string_view, count_ - 1> kAll = {
#define X(name, text) text,
    TPW_WORDS(X)
#undef X
};
}  // namespace w

}  // namespace tpw
