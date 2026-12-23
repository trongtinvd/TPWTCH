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
  X(front,"front") X(back,"back") X(empty_,"empty") X(main,"main") X(support,"support") X(lesser,"lesser") X(top,"top") \
  X(none,"none") X(board,"board") X(stack,"stack") X(hand,"hand") X(deck,"deck") X(extra,"extra") X(gy,"gy") X(exile,"exile") \
  X(deckTop,"deckTop") X(deckBottom,"deckBottom") X(exileFaceDown,"exileFaceDown") X(vanish,"vanish") X(at,"at") X(zone,"zone") X(role,"role") X(down,"down") X(end,"end") X(bottom,"bottom") \
  /* cards and spells */ \
  X(spell,"spell") X(ability,"ability") X(trigger,"trigger") X(attack,"attack") X(card,"card") X(summon,"summon") X(activate,"activate") X(passive,"passive") \
  X(unit,"unit") X(enchantment,"enchantment") X(summonUnit,"summonUnit") X(summonEnchantment,"summonEnchantment") X(extraDeckUnit,"extraDeckUnit") X(character,"character") \
  X(value,"value") X(combat,"combat") X(passing,"passing") X(put,"put") X(resolved,"resolved") X(Slow,"Slow") X(slow,"slow") X(fast,"fast") \
  X(name,"name") X(cardId,"cardId") X(controller,"controller") X(plusOne,"+1/+1") \
  /* events */ \
  X(type,"type") X(seq,"seq") X(what,"what") X(from,"from") X(to,"to") X(by,"by") X(as,"as") X(player,"player") X(n,"n") X(source,"source") X(flags,"flags") X(parent,"parent") X(cmdN,"cmdN") \
  X(move,"move") X(damage,"damage") X(paid,"paid") X(life,"life") X(cast,"cast") X(step,"step") X(start,"start") X(declared,"declared") X(roleSpell,"roleSpell") X(resolving,"resolving") X(putting,"putting") X(when,"when") X(kind,"kind") \
  X(draw,"draw") X(deal,"deal") X(mill,"mill") X(discard,"discard") X(dies,"dies") X(material,"material") X(job,"job") X(pays,"pays") X(over,"over") X(power,"power") X(noCost,"noCost") \
  X(effect,"effect") X(cost,"cost") X(rule,"rule") X(unaffected,"unaffected") X(on,"on") \
  /* history */ \
  X(draws,"draws") X(addedFromDeck,"addedFromDeck") X(mills,"mills") X(discards,"discards") X(casts,"casts") X(summons,"summons") X(mainSummons,"mainSummons") X(deaths,"deaths") X(damageDealt,"damageDealt") \
  X(damageTaken,"damageTaken") X(lifeGained,"lifeGained") X(lifePaid,"lifePaid") X(lifeLost,"lifeLost") X(attacks,"attacks") X(unitDeaths,"unitDeaths") X(toGy,"toGy") X(moves,"moves") X(turn,"turn") \
  /* statuses */ \
  X(map,"map") X(counter,"counter") X(revealed,"revealed") X(stackDamage,"stackDamage") X(bonus,"bonus") X(nonLethal,"nonLethal") X(temporary,"temporary") X(strikeBack,"strikeBack") \
  /* functions the rules ask or map */ \
  X(hp,"hp") X(maxHp,"maxHp") X(spellsOf,"spellsOf") X(spellEffect,"spellEffect") X(canUseSpells,"canUseSpells") X(canAttack,"canAttack") X(diesAtLethal,"diesAtLethal") X(attackIsDirect,"attackIsDirect") \
  X(typesOf,"typesOf") X(visibleTo,"visibleTo") X(canBeTargeted,"canBeTargeted") X(canBeAffected,"canBeAffected") X(targetStandsFor,"targetStandsFor") X(canFillSlot,"canFillSlot") X(attackSpeed,"attackSpeed") \
  X(passiveMap,"passiveMap") X(castCards,"castCards") X(forEach,"forEach") X(forPicked,"forPicked") X(filter,"filter") X(param,"param") X(askForced,"askForced") \
  /* questions */ \
  X(pick,"pick") X(target,"target") X(optional_,"optional") X(different,"different") X(foundNothing,"foundNothing") X(quoted,"quoted") X(gone,"gone") \
  X(i,"i") X(of,"of") X(picked,"picked") X(included,"included") X(topOrBottom,"topOrBottom") \
  X(yes,"yes") X(no,"no") X(may,"may") X(order,"order") X(triggers,"triggers") X(index,"index") X(ids,"ids") X(ev,"ev") X(once,"once") X(arrange,"arrange") X(whose,"whose") X(secret,"secret") X(sayYes,"sayYes") X(it_,"it") X(mode,"mode") \
  X(resolve,"resolve") X(t,"t") X(obj,"obj") X(p,"p") X(cmd,"cmd") X(answer,"answer") X(about,"about") X(why,"why") X(choice,"choice") X(castFailed,"castFailed") \
  /* more events and rules */ \
  X(mapsEnded,"mapsEnded") X(passivesOn,"passivesOn") X(passivesOff,"passivesOff") X(until,"until") X(mapEnded,"mapEnded") X(left,"left") X(insteadOf,"insteadOf") \
  X(rowFor,"rowFor") X(canUseZone,"canUseZone") X(canArrive,"canArrive") X(canMove,"canMove") X(whereCardGoes,"whereCardGoes") X(whenMainLeaves,"whenMainLeaves") X(whenCannotDraw,"whenCannotDraw") X(summonAs,"summonAs") \
  X(damageTo,"damageTo") X(damageGoesTo,"damageGoesTo") X(whenDamageDealt,"whenDamageDealt") X(whenLifeGained,"whenLifeGained") X(stackHp,"stackHp") X(canCast,"canCast") X(canActivate,"canActivate") X(canResolve,"canResolve") X(canStrikeBack,"canStrikeBack") X(controllerAfterCast,"controllerAfterCast") X(speedOf,"speedOf") \
  X(turnEnd,"turnEnd") X(passingPut,"passingPut") X(never,"never") X(leaves,"leaves") X(myTurnEnd,"myTurnEnd") X(foeTurnEnd,"foeTurnEnd") \
  X(shift,"shift") X(cover,"cover") X(beneath,"beneath") X(rise,"rise") X(copy,"copy") X(horizontal,"horizontal") X(vertical,"vertical") X(row,"row") \
  X(winner,"winner") X(stackEmpty,"stackEmpty") X(opp,"opp") X(own,"own") X(stage,"stage") X(window_,"window") X(free,"free") X(check,"check") X(choose,"choose") X(readWhenPut,"readWhenPut") \
  X(temporaryNonLethal,"temporaryNonLethal") X(self_,"self") \
  X(who_,"who") X(want,"want") X(got,"got") X(how,"how") X(cond,"cond") X(place,"place") X(forbidden,"forbidden") X(tooLate,"tooLate") X(control,"control") X(turnStart,"turnStart") X(turnEnded,"turnEnded") \
  X(gameOver,"gameOver") X(shuffle,"shuffle") X(reorder,"reorder") X(restacked,"restacked") X(roll,"roll") X(sides,"sides") X(reveal,"reveal") X(secretRevealed,"secretRevealed") X(cands,"cands") X(used,"used") \
  X(apGained,"apGained") X(apSpent,"apSpent") X(ap,"ap") X(healed,"healed") X(stackHit,"stackHit") X(countered,"countered") X(fizzled,"fizzled") X(noRoom,"noRoom") X(arrivalRefused,"arrivalRefused") X(castRefused,"castRefused") \
  X(triggerFailed,"triggerFailed") X(attackCancelled,"attackCancelled") X(cancel,"cancel") X(pass,"pass") X(windowClosed,"windowClosed") X(coinToss,"coinToss") X(raceAdvanced,"raceAdvanced") X(continue_,"continue") X(devAdd,"devAdd") \
  X(setStop,"setStop") X(surrender,"surrender") X(leave,"leave") X(command,"command") X(shape,"shape") X(open_,"open") X(priority,"priority") X(stop,"stop") X(dev,"dev") X(result,"result") X(cannot,"cannot") X(attacker,"attacker") \
  X(onMove,"onMove") X(onEnter,"onEnter") X(onLeave,"onLeave") X(onDies,"onDies") X(onDamaged,"onDamaged") X(onAttack,"onAttack") X(onGainLife,"onGainLife") X(onTurnStart,"onTurnStart") X(onRoleSpell,"onRoleSpell") X(onDraw,"onDraw") X(onCast,"onCast") X(anyEvent,"anyEvent") X(answerOption,"answerOption") X(answerTwice,"answerTwice") X(answerCount,"answerCount") X(selfAt,"selfAt") X(selfOwner,"selfOwner") \
  X(distance,"distance") X(speed,"speed") X(acceleration,"acceleration") X(race,"race") X(noRace,"noRace") X(avatars,"avatars") X(first,"first") X(drawPhase,"drawPhase") X(drawAction,"drawAction") X(stops,"stops") X(seed,"seed") X(noStrikeBack,"noStrikeBack") \
  X(action,"action") X(printedSpells,"printedSpells") X(union_,"union") X(previousValue,"previousValue") X(chooseNow,"chooseNow") X(pickTotal,"pickTotal") X(force,"force") X(both,"both") X(dealDamage,"dealDamage") X(counters,"counters") X(removeCounter,"removeCounter") \
  X(zones,"zones") X(summonsIn,"summonsIn") X(adjacent,"adjacent") X(nthOldest,"nthOldest") X(hasType,"hasType") X(sharesType,"sharesType") X(isFrame,"isFrame") X(printedPower,"printedPower") X(printedHp,"printedHp") \
  X(spellsOfKind,"spellsOfKind") X(lastPower,"lastPower") X(isUnit,"isUnit") X(isEnchantment,"isEnchantment") X(isLesser,"isLesser") X(hasStatus,"hasStatus") X(column,"column") \
  X(and_,"and") X(or_,"or") X(not_,"not") X(greaterThan,"greaterThan") X(lessThan,"lessThan") X(pickMaterials,"pickMaterials") X(prompt,"prompt") X(prompt1,"prompt1") X(labels,"labels") X(say,"say") X(text_,"text")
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
