# Card review (redesign old cards in the new system)

Every old card (`backup/js/content/cards.js`, texts in `backup/js/content/cardDescription.json`) with the owner's decision (2026-12-05) and a sketch in the new system (`CARD_DATA.md`: frames, spells, nodes, maps).

Sketch notation: frame; `default:` the default spell; `act:` / `trig:` / `pas:` activate, trigger, passive spells (`[in gy]` = its `in` field when not the default). Numbers are written bare (stored as `value(n)`). **Proposed** = Claude's fix to a problem in the owner's answer, to confirm.

## How to redesign a card

1. Pick the frame: does the card make a Summon (Summon Unit / Enchantment), come from the extra deck (Extra Deck Unit), or just do something (Spell)? The card is never the summon; it goes to the GY after use.
2. Write the default spell. On summon frames it is locked to `SummonUnit` / `SummonEnchantment`.
3. Put the rest in activate / trigger / passive spells and set `on` (card, summon, both) and `in` (hand, board, gy, exile).
4. Continuous changes are maps: a passive node (`buff`, `cantAttack`, ...) or `addMap(what, name, to, until)` for "until end of turn" changes.
5. Use `fallback(#param, default)` so a spell works alone and as a capsule.

## Gap decisions (2026-12-05)

1. Return to hand: the effects only work on cards.
2. Modes: `choose(player, mode ..)`, settled on the stack.
3. Summon from a card: those cards are redesigned (Parasite, Ambush, Double Summon use `castFree`).
4. Resummon: `move` summons from the GY to the board.
5. Damage: `dealDamage` with flags (any mix).
6. Shift: a `shift` effect node.
7. Events `onCombatStart`, `onCombatEnd`.
8. Small nodes: ok (see `CARD_DATA.md`, decided nodes).
9. Not designed (secrets, fusion, declare name, look / reorder): ok, later.

## Open points from the review

Decided 2026-12-05:

- **P1** "Beneath" and "support" are the same thing (support is the old word): the top summon is the main and acts; supports beneath it are suspended unless a spell's `in` lists `support`; the main dies → its supports die (Q57). Shieldguard's save is an "instead" map.
- **P2** War Drum pays the AP inside its effect. A locked default spell must start with the Summon node; more statements may follow (built in the Card Builder).
- **P3** Deep Sea Shark: `may` trigger, "opponent draws 5" in the cost.
- **P4** Shield Army: the Lesser copies get a map that disables their copy trigger. `SummonLesserUnit` accepts a non-token frame (a Lesser copy of it).
- Parameter passed as 0 falls back: fixed per card (`setParam`), no engine rule.

- **Fusion spells** (accepted): Underworld Fusion = Quick, `castFree` of an extra deck card whose summon rule is met, materials from the GY. Depth Sea Fusion = the same, plus a map letting material slots take hand / deck cards, and `ignore: cond` when the materials come only from hand and board.
- **P5** Columns are fingers (thumb .. pinky), the same for both players: facing = same column. No `sameColumn` node.
- **P7** `castFree` uses the stack (it can be answered and counts as a cast).
- `may` / yes-no questions: asked when put on the stack → the player who plays it; at resolution → the controller.

Still open (can wait for the card):

- **P6** Ward: does paying life count as lost life? **Yes** (owner ruling 2026-12-05): paid life is lost life.
- Not reviewed: Widow Maker, Vanguard, Zapping Ground.

## Built (Patch69-72, `js/content/engine-cards.js`, suites `engine-pool`, `engine-more-nodes`)

Built: Heal, Zap, Archer, Throwing Bandages, Charm, Bolt, Red Hummingbird, Black Hawk, Shield Army (Patch69); Superbolt, GrainFall, Quick Intuition, Bolt Master, Scout, Infinity Wall (Patch70); Ward, War Drum (+ Drummer), Heaven and Sun (Patch71); Creeping Parasite, Ambush of the Night, Double Summon (Patch72). Spell HP not given by the old card (the summon cards) = a fixed random 0-3 (owner 2026-12-06).

Patch70 nodes: `union(set ..)`, `players(me/foe/any)`, `outer()` (the `it` of the filter / all / any around this one), `name(what)`, `fix` (read when put on the stack, stored on the stack object), engine function `damageTo(what, n)` (how much damage it takes; dealDamage, combat and hitStack ask it; Quick Intuition maps it to 0). Validator: a player slot takes a set of players; a number slot takes a player (players are 0 / 1, so `equal(controller(it), player(foe))` works).

Patch71 nodes (`js/engine/nodes/extra.js`): `gainAP` / `spendAP(who, n)` (all or nothing: fewer than n = spends none, 0), `sayYes(who)`, `addCounter` / `removeCounter` / `counters` (the kind is a text slot now, so a card name can be read: `name(it)`), `hasWrapper(what, damage/paid/life/map/counter)`, `move(what, board)` (a Summon in a GY / exile returns as a main summon of the spell's controller, in an empty zone of its row it picks).

Patch72 nodes: `choose(chooser, mode ..)` + `mode(cond, do)` (Flow; the mode is picked when the spell is put on the stack among those whose cond is truthy then, stored as `stackObj.modes`; only the chosen mode's targets are asked), `castFree(cards, none/cost/cond/both)` (Effect; each card cast by its owner from where it is, on top of the stack, a `cast` event with `free`), `isFrame(what, frame)` (Value). Stack: one `settle` step (cond, modes, targets, fix, costs) for cast, activate, triggers and castFree.

Claude's choices to confirm: summon cards' spell HP above; Hummingbird's GY ability has no "you lost life" condition (the sketch dropped it); Bolt's "something below it" is a cast condition; Shield Army's copies use `SummonLesserUnit('shieldarmy')` (P4 built); Scout uses `fix(column(self))` (the sketch read the column after the cost moved Scout away); Infinity Wall's target is a front zone of yours whose column is full (all 4 zones occupied), it exiles every summon in the column (supports too); Quick Intuition's "damage denied" is the `damageTo` map (stack damage too); GrainFall / Superbolt let you target yourself; Ward's "you lost life" = you hold damage or paid life (gaining it back does not undo it); War Drum's extra cost is `Then(sayYes(me), spendAP(me, 1), ..)` (no if: a num slot refuses actions); Heaven and Sun's foe picks among your exiled cards whose name has a counter on it (all fillers share one name in tests); castFree is settled before the card moves (a failing cond / target / cost leaves it where it was; costs paid before the failing one stay paid) and does not move priority; the caster of a free cast is the card's owner (Ambush's foe half casts the foe's cards); Ambush's "up to 2" picks 2 when there are 2; Parasite's modes count foe units (main unit summons), 3+ casts any card from your hand ignoring its condition.

Patch76 (owner 2026-12-06): Deep Sea Shark. Maps read `prev` lazily (a `to` without prev replaces the call), maps on players, `unmap()`; the combat button = rules `combatCost(p)` (points, default 1) then `enterCombat(p)` (also a node: no cost, own turn, from main or right after a combat); `combats(p)` = combats this turn. Shark's enter: `addMap(foe, enterCombat, unmap(), never)` (the foe's point is spent, no combat, the map ends); after your first combat (`combats(me) = 1`): may, cost foe draws 5, `enterCombat(me)`.

Patch77: Vanguard. Attack counters = ordinary `attack` counters (owner 2026-12-06), cost `removeCounter(self, "attack", 1)`; damage mode `temporaryNonLethal`. Claude's choice: the target is a main summon (any side).

Patch78: The Vine (+ Vine token `vinetoken`). A zone set named by the card lets the summon nodes use any zone, either row, the foe's side (owner 2026-12-06; still controlled by the spell's controller; empty set = old rule). New nodes `except(set, remove)`, `zoneOf(what)`, `summonsIn(zones, role)`. Claude's choices: "destroy the card there" = the main goes to the GY (its supports die with it); unusable zones (Infinity Wall) stay closed to the Vine.

Patch79: King Eye. Passive node `passiveMap(what, name, to)` (a map while the passive works; `what` read live). Engine functions `visibleTo(what)` (the players who can see it; base both) and `resolveTarget(x, from)`. King Eye: `passiveMap(your other zones + the summons in them, visibleTo, players(me))`. Seat views (`EngineView`) show a hidden zone as `cloud: true` with nothing in it; hidden summons are stubs; an ability from under a cloud shows King Eye as its source. A chooser targeting a set that holds board things gets every hidden zone in place of what stands there (every cloud, so nothing leaks); at resolution a cloud passes to the main summon there if legal, else its first legal support, else nothing. Claude's choices to confirm: clouds only change targeting (`target`), not `pick`; there is no per-seat event log yet, so log hiding waits for it.

Patch80: Shieldguard. Role `top` on `SummonUnit` / `SummonEnchantment`; nodes `covered(what)` (read from the enter event), `rise(what)`, `lastPower(what)`; `onDamaged(.., attack)` (not a strike back); `column` / `row` of an attack on the stack = its attacker's. `mainLeft` is called with one set (the main that left, its zone) and looked up before the main leaves. A `passiveMap` on a function that acts (`mainLeft`, an action node) may hold actions in its "to". An ability used from hand shows its card to both players (the stack is public). Card text: a target parameter is written in full once; a value step of `Then` reads "If ..". Claude's choices to confirm: the Shieldguard card goes to the GY when Swap In resolves (countered or the attack gone: it stays in hand); spell HP 3 (random 0-3).

Waiting for a node or a fix:

| Needs | Cards |
| ----- | ----- |
| `extraDeckRule` (read / check an extra deck card's summon rule and materials) | Underworld / Depth Sea Fusion, Biology Cultivator |
| a `spellsOf` map | Avatar of Rabies |
| look / declare name (not designed) | L4: The Librarian |
| later (secrets, shields, not reviewed) | Widow Maker, Zapping Ground, Secret Twin, Unexpected Betrayal, Spirit of the Sand |

## Cards

| Card                 | Decision     | New system sketch                                                                                                                                                                                                                                                                                                               |
| -------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Heal                 | Keep         | Spell, default Quick: `gainLife(me, 3)`                                                                                                                                                                                                                                                                                         |
| Zap                  | Keep         | Spell, spellHp 0, default Quick: `dealDamage(player(foe), 1)`                                                                                                                                                                                                                                                                   |
| Archer               | Keep         | Summon Unit. act Slow: cond `equal(row(self), 0)`, cost `payLife(me, 1)`, effect `dealDamage(player(foe), 2)`                                                                                                                                                                                                                   |
| Throwing Bandages    | Keep         | Spell, default Quick: `removeDamage(target, 7)`                                                                                                                                                                                                                                                                                 |
| Superbolt            | Keep         | Spell, default Slow: `dealDamage(target(me, any with HP), 20)`                                                                                                                                                                                                                                                                  |
| Infinity Wall        | Keep         | Spell, default Quick: param column = target of full columns; `Then(move(summons in it, exile), addMap(it, zoneUsable, 0, never), move(self, hand))`                                                                                                                                                                             |
| Bolt Master          | Keep         | Summon Unit. trig `onEnter(self)`: `move(filter(cards(me, deck), sameText(name(it), "Superbolt")), hand)`                                                                                                                                                                                                                       |
| Quick Intuition      | Keep         | Spell, default Quick: `draw(me, subtract(7, count(cards(me, hand))))`, `addMap(target, dealDamage, nothing, endOfTurn)`; act Fast `[on card, in gy]`: cost `move(self, exile)`, effect `cancelAttack(..)`                                                                                                                       |
| Ward                 | Redesign     | Summon Enchantment. act Fast: cond `hasWrapper(life(me), damage or lostLife)`, cost `move(self, gy)`, effect `gainLife(me, 3)` (P6)                                                                                                                                                                                             |
| Scout                | Redesign     | Summon Unit. act Fast: cond `count(filter(summons(foe, board, main), equal(column(it), column(self))))`, cost `move(self, gy)`, effect `dealDamage(filter(.. same check ..), 3)`: a unit that moved away dodges                                                                                                                 |
| Charm                | Redesign     | Summon Enchantment. act Slow: cost `move(nth(cards(me, gy), 1), exile)`, effect `draw(me, 1)`                                                                                                                                                                                                                              |
| Bolt                 | Redesign     | Spell, default Quick: `hitStack(nth(stackObjects(any), subtract(stackPos(self), 1)), 3)`                                                                                                                                                                                                                                                         |
| Red Hummingbird      | Redesign     | Summon Unit. trig `onEnter`: `draw(me, 1)`; trig may `onAttack(..)`: `shift(self, ..)`; act Fast `[on summon, in gy]`: cost `move(self, exile)`, effect `gainLife(me, 3)`                                                                                                                                                       |
| Avatar of Rabies     | Redesign     | Summon Unit. trig may: `shift(self, ..)`; trig `onDamaged(self, combat)`: `dealDamage(target, 1)`; on damage it deals: `addMap(eventObj(subject), spellsOf, Avatar's spells, leaves)`                                                                                                                                           |
| King Eye             | Redesign     | Summon Unit. pas: map `visibleTo` (foe can't see my other zones) + `resolveTarget` (a cloud passes the effect down). `visibleTo` also wraps the log messages                                                                                                                                                                    |
| The Vine (+ Vine)    | Redesign     | Summon Unit + token frame Vine. trig `onEnter(self)` and `onTurnStart(me)`: `repeat(4, move(summons at closestZone(self, ..), gy), map(zoneUsable, 1, SummonLesserUnit(vine, that zone)))`                                                                                                                                      |
| GrainFall            | Redesign     | Spell, default Slow: `mill(target(me, players(any), 1), 10)`                                                                                                                                                                                                                                                                    |
| Black Hawk           | Redesign     | Summon Unit. trig `onCombatStart(me)`: `repeat(5, addMap(self, power, ×2, endOfTurn))`                                                                                                                                                                                                                                          |
| Heaven and Sun       | Redesign     | Summon Enchantment. trig `onEnter`: for each of `pick(me, cards(me, deck), 5)`: `move(it, exile)` + a named counter (its name) on self. trig `onTurnStart(me)`: foe picks a counter; `move` the exiled card with that name to hand and remove the counter. Counter removed = lost track; card already gone from exile = fizzles |
| Creeping Parasite    | Redesign     | Summon Unit. trig `onEnter`: `choose(..)`, each mode's cond on `count(summons(foe, board, main))`. 2+: `gainControl(target unit, me)`. 3+: `castFree(pick a spell in my hand, cond)`                                                                                                                                            |
| Shieldguard          | Redesign     | Summon Unit. act Fast `[on card, in hand]`: put your unit in that column beneath it (summon on top). pas map: when this leaves the board, the unit beneath becomes the top instead of dying (P1)                                                                                                                                |
| Spirit of the Sand   | Redesign     | Spell, spellHp 0, default Quick: `choose(red: shield(all mine, red, never), blue: ..)` + `addMap(player(me), gainLife, nothing, never)`                                                                                                                                                                                         |
| War Drum (+ Drummer) | Redesign     | Summon Enchantment + token frame Drummer. pas `buff(foes in nearby columns, power / hp, -1)`; default: `SummonEnchantment`, `SummonLesserUnit(drummer)`, `if(Then(sayYes(me), spendAP(me, 1)), Then(move(pick a summon in my gy, board), attack(it, ..)))` (the AP is paid in the effect)                                       |
| Deep Sea Shark       | Redesign     | Summon Unit. trig `onEnter`: cost `payLife(me, 3)`, effect `addMap(player(foe), phasesOf, no combat, next turn)`; trig may `onCombatEnd(me)`: cost `draw(player(foe), 5)`, effect `addMap(player(me), phasesOf, + combat, endOfTurn)` (P3)                                                                                      |
| Ambush of the Night  | Redesign     | Spell, default Slow, spellHp 0: draw / `move(.. gy, hand)`; units: `castFree(pick up to 2 summon cards in hand, both)`                                                                                                                                                                                                          |
| Double Summon        | Redesign     | Spell, default Slow: cost `payLife(me, 3)`; effect `castFree(pick 2 Summon Unit cards in my hand, both)`                                                                                                                                                                                                                        |
| Shield Army          | Redesign     | Summon Unit. trig `onEnter`, cond `not(isLesser(self))`: `repeat(2, SummonLesserUnit(shieldArmy))` (P4)                                                                                                                                                                                                                         |
| Biology Cultivator   | Redesign     | Summon Unit. trig `onEnter`: `pick(me, cards(me, extra), 1)`, read `extraDeckRule(it)`, move matching materials from deck to hand                                                                                                                                                                                               |
| L4: The Librarian    | Redesign     | Extra Deck Unit. trig `onTurnStart(me)`: `draw(me, 1)`; look / reorder, declare name: nodes later (gap 9)                                                                                                                                                                                                                       |
| Secret Twin          | Redesign     | Spell. Duplicate via map; a `visibleTo` map on the pick: the foe only learns that something was picked                                                                                                                                                                                                                          |
| Unexpected Betrayal  | Redesign     | Spell. `controller` map; same `visibleTo` map as Secret Twin                                                                                                                                                                                                                                                                    |
| Underworld Fusion    | Redesign     | Spell, default Quick: `castFree(pick(me, filter(cards(me, extra), rule met), 1), cost)`, materials from the GY; GY act: `move(self, exile)`, return an extra deck card from the GY to the extra deck (cards only)                                                                                                               |
| Depth Sea Fusion     | Redesign     | Spell, default Quick: same as Underworld + a map so material slots take hand / deck cards, `ignore: cond` when only hand + board; deck / GY act: `spendAP(me, 1)`, `move(self, hand)`                                                                                                                                           |
| Widow Maker          | Not reviewed | Extra Deck Unit. trig `onEnter` / `onAttack`: `move(pick(foe, target two adjacent, 1), gy)`; trig `onEnter(foe summons adjacent)`: `attack(target mine, ..)`                                                                                                                                                                    |
| Vanguard             | Not reviewed | Summon Unit. act Fast: cost spend attack counter, effect `dealDamage(target non-player, 3, temporary + nonLethal)`                                                                                                                                                                                                              |
| Zapping Ground       | Not reviewed | Secrets (later)                                                                                                                                                                                                                                                                                                                 |

## Test fixtures (not in the pool)

Soldier, Knight, Giant, Guard, Wolf (units), Barrier, Aura, Banner, Trap (enchantments): Summon Unit / Enchantment frames with only their summon spell. Rage, Mend, Fireball, Rally, Blast: simple spells. Nothing hard: they are v1 shape (the builder refuses v1), so they are rewritten as v2 cards in step 4, with the rule tests.
