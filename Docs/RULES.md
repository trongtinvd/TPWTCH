# Rules

How the game plays, as the engine (`js/engine/`) runs it now. **[not built]** marks what is designed but not in the engine yet. Only the current rules are here: the history of rulings is in git. How cards are written: `CARD_DATA.md`. How the code is split: `ARCHITECTURE.md`.

## Board

- 2 players x 2 rows (front, back) x 5 columns = 20 zones (details: "Board model").
- Each player: Deck, Extra Deck, Hand, Graveyard (GY), Exile. One shared **Stack** for spells, abilities, triggers and Attacks.
- Units go to the front row, enchantments to the back row, unless a map says otherwise (`rowFor`, `zoneUsable`). A zone with a main summon can still take **supports**; only role main fails on an occupied zone.

## Summons

- **Every card is a spell.** Creatures and enchantments are not card types: spells summon them (Noita spells and wands, `CARD_DATA.md` "Vision"). A spell card resolves, runs its default spell, then goes to the GY.
- **The summon rule:** summoning puts **the card itself** onto the board (same object, same id). It gains the type **"summoned"** (`hasType(x, "summoned")`; `isSummon(x)` says the same) and is a **summon** while it is there: power, HP, damage, statuses, attack counters.
- **Leaving the board:** a summoned card loses "summoned" and every damage, status and map, and is a plain card again wherever it goes: GY, hand, deck, exile (bounce, spin and the like work). It goes to its **owner's** pile, under its owner's control; an Extra Deck Unit card sent to a hand or a deck goes to the extra deck (`cardDest`). Summons are only ever on the board.
- **Every arrival of a card on the board is a summon:** a summon node, a cast resolving, a `move(card, board)` from any pile (not the stack). Each one gives "summoned" and sets off `onEnter`. Only unit, enchantment and extra deck unit cards can be summoned.
- **Casting a summon card:** it goes on the stack, resolves, and its `SummonUnit` / `SummonEnchantment` moves it from the stack onto the board; it does not go to the GY. Countered, or its summon fails (no free zone), it goes to the GY **by rule**. It enters the board **fresh**: the maps and counters it got on the stack (or in a pile) end when it enters; countered, they end too.
- **`SummonUnit` / `SummonEnchantment` only ever summon the card whose spell runs** (`self`, from wherever it is: the stack, the hand, the GY ...). Anything else is a **Lesser Summon** (`SummonLesserUnit(cardId)`), or a `move(card, board)`.
- **Lesser Summon** (the old tokens): not a card; it has "summoned" too; it exists only on the board, and leaving the board (to any place) makes it vanish.
- **No summon numbering**: a summon shows its printed name.
- **Several summons per zone:** the top one is the zone's **main summon** and acts normally; the ones beneath are **supports** ("beneath" and "support" are the same thing). A support is suspended: no stats, no HP, no spells, except spells whose `in` lists `support`. When the main summon leaves the zone, all its supports die: summons go to the GY, Lesser Summons vanish. A card can change that (Shieldguard: the summon it covered rises instead).
- **Card data:** effects are math-like expression trees (stored in prefix order). The Card Builder is a dev-only tool; players do not build cards. Our rules stay: costs ("Condition: Cost; Effect"), modes / costs / targets settled when put on the stack (the Yu-Gi-Oh way), stack HP 0 resolves / -1 countered when it would resolve, players alive at 0.

## Board model

- **Zones:** columns are named after each player's **right hand**, left to right from that player: **thumb, index, middle, ring, pinky** (`column` = 0-4). Columns face by finger: my thumb column faces the opponent's thumb column. Each client draws its own side thumb-left and mirrors the opponent's side so the fingers line up.
- **Adjacent:** the four zones up, down, left and right of a zone; the facing zone of the other side is "up" from a front zone. Both players' summons count unless the card says otherwise (Widow Maker: the foe's side only).
- **Zones' granted triggers** (owner 2026-12-17, Infinite Impermanence): a `spellsOf` map on a zone (`addMap(zone, spellsOf, union(prev(), printedSpells(capsule)), until)`) gives it trigger spells; they work like a player's (self = the zone key, controlled by the player who granted them, no `in`). Granted zone passives and activates are not read yet.
- **A zone is an object:** owner, row, column, a **main summon**, any number of **supports** beneath it (ordered, top first), zone statuses (zone HP, maps such as unusable or hidden) and **spells granted to the zone** by other spells (passive / trigger / activate). Spells and statuses on the zone stay when summons leave; they end by their own `until`.
- **Cards** are objects: id, owner, controller (the caster while on the stack, else the owner), printed values, statuses, place. Piles per player: hand, deck (top first), extra deck, GY, exile (oldest first); one shared stack (top first). A card always goes to its **owner's** pile. A card's statuses end when it changes place, unless `keep`; entering or leaving the board ends every status, `keep` included. Token frames are not deckable; extra deck units only go in the extra deck.
- **A summon is a card on the board**: the same object, with its printed stats from its frame (power, HP), its place (a zone as main or support), its controller and when it entered (for "newest wins"). A **Lesser Summon** is an object of its own (ids `s1, s2 ..`), made from a token frame or a copy of a card. `cards(..)` lists the cards in piles; `summons(..)` lists what is on the board (none are anywhere else).
- **Extra deck units sent to hand or deck go to the extra deck instead** (the Yu-Gi-Oh way; rule `cardDest`, a map can change it). **Every** move of a card to a pile asks `cardDest`, deaths and supports dying with their main included (Reinoheart: "exiled when it leaves the board" holds when it dies).
- **Draw / mill** move the top cards one by one (one move event each, marked `as: draw / mill`); a short deck gives what it has, an empty deck gives nothing. Losing to an empty deck: not ruled (it can come later as a map).
- **Summoning:** `SummonUnit` / `SummonEnchantment(zone, role)`. Role main: the zone must have no main (else the summon fails). Role support: the zone must have a main; the new summon goes on top of its supports. Role `top`: the new summon becomes the main and the old main goes beneath it (it does not leave the board, its supports do not die). An effect may summon into a zone that is normally illegal for it only if the card says so (The Vine: the foe's zones too).
- **Put beneath** (owner 2026-12-17, `putBeneath(what, summon)`: Time Thief, AA-ZEUS): an object goes beneath a main summon as a support, on top of its supports. A unit, enchantment or extra deck unit card is summoned there (not asked `canArrive`); any other card (a spell card) lies there as a **plain card**: no stats, no HP, never rises, not a summon (`summons(..)` leaves it out, `summonsIn(.., support)` lists it), and goes to its owner's pile like the supports when the main leaves. A main summon put beneath brings its own supports (nothing dies).
- **Main leaves:** all its supports die unless a map on `mainLeft` changes it. The map is looked up while the main is still there (look-back), so the leaving main's own passive counts.
- **Shieldguard:** it tracks the summon it covered; when Shieldguard leaves, that summon **rises** to main instead of dying; the other supports stay beneath it. A risen summon does **not** enter, keeps its damage and statuses and gets no attack counter mid-combat. Its Swap In (Fast, from hand) is only usable while a foe's attack is on the stack in that column.
- **Fusions:** the extra deck card is a target chosen at cast (revealed to both players); its materials are picked at resolution by the caster. The extra deck unit only says what its materials are; the fusion card says where they come from and what happens to them (Underworld Fusion: the cards in your GY, exiled; Depth Sea Fusion: cards in your hand and deck and summons you control, to the GY). Material checks read printed stats. Undo Fusion: sacrifice your fusion summon (to the GY), then that card goes back to the extra deck and its materials to your hand. `materialsOf(x)` reads the **latest** time the card was summoned; summoned again without a cast, it has none. Details: `CARD_DATA.md` "Fusions".
- **Revealed cards:** a card in a hand, deck or extra deck revealed to a player stays known to them while it stays there; shuffling a deck ends it. The chooser sees the cards they choose from. A card with a spell that works in the deck (Depth Sea Fusion) is always known to its owner.
- **Dependent targets:** targets are chosen in order; a later one may depend on an earlier one (Widow Maker: the second summon is next to the first). At resolution each is checked again in full, in the same order: a pair that is no pair any more does nothing.
- **History:** `history(who, kind, game / turn)` reads the event log. Life lost = damage taken + life paid, removed damage still counts; the opening hand is not drawn.
- **L4: The Librarian:** "summoned using Heaven and Sun" is read from the history (the game is singleton): the materials of the **latest** time L4 was summoned. The 3 cards looked at stay revealed to you in the deck, with their places. The declared name may be any card of the game. A hit is cast free by you (cost and condition ignored): you control the spell and the summon it becomes, the foe stays the owner (it goes to the foe's GY when it leaves). The loop ends at a miss, a "no", a card that cannot be cast (no legal target: it stays on top) or an empty deck.
- **Spells of an object:** `spellsOf(x)` = its card's printed spells, changed by map statuses on x (newest wins). **Infection** (Avatar of Rabies) is a passive, instant, never on the stack: whatever it deals damage to, **0 damage included**, loses every spell it had at that moment and has Avatar's printed spells, Infect included (it spreads), until it leaves the board; spells granted later work; it keeps its own power / HP; players are never infected. The infecting hit triggers neither the "damaged" triggers it lost nor the ones it gained. An ability or trigger already on the stack keeps its spell.
- **Damage dealt:** `dealtDamage(source, to, n)` is called right after each damage (nodes, attacks, strike backs), also when it was 0. An attack of 0 still reaches the first main summon in its way (or the foe) for 0; it is not struck back.
- **Retaliate:** an ordinary trigger, not a keyword rule: an **attack** deals this summon damage, it deals its power to the attacker. Not for effect damage or a strike back. If it died, its last power.
- **Leaving the board** ends all statuses on the summon unless the card says otherwise.
- **Control:** control is a pure `controller` map (`gainControl(what, player, until)`): newest wins, and a map older than it still reads the old controller (a stolen War Drum's own passive keeps hitting its old foe). A stolen summon **stays in its zone**. Control ends when the summon leaves the board, or at `until`. The owner never changes; a card leaving goes to its owner's pile. Spells, abilities and attacks care about the controller unless the text says otherwise.
- **Shift:** a main summon shifts with **its supports** (same order); nothing dies; a support cannot shift on its own. `shift(what, zone, mode)`: `horizontal` = left / right on its own side, `vertical` = up / down, `all` = the four adjacent zones (default). Any row: a unit may shift into a back zone. Red Hummingbird and Avatar of Rabies shift horizontally. Each summon gets its own board to board onMove.
- **Positions:** position 1 is the **oldest**, the one least likely to change: the bottom of the deck and of the stack, the first card into the GY, exile, hand or extra deck. `nth(set, n)` counts that way (out of range = empty); `stackPos(x)` = x's position on the stack, **-1** when it is not there.
- **onMove(what, from, to)** fires on every place change: board to board (shift), main to support, to / from GY, exile, vanish, and card moves (hand, deck, extra, stack). Enter / leave / dies are shorthands of it. **A death is a move from the board to a GY, nothing else**: `onDies` and the history counts `deaths` / `unitDeaths` agree; a bounce, a move to the deck, an exile or a Lesser Summon vanishing is not a death. Each move records `by` (rule, effect, cost). Words like destroy, bounce, spin and exile are only shorthand for a move; a rule-sent card moves exactly like an effect-sent one.
- **castFree** is a cast: it uses the stack (it can be answered) and counts as a cast; it only skips the cost and / or the condition.
- **Yes / no questions** (`may` triggers, `sayYes`): asked when the spell is put on the stack, the player who plays it answers; asked at resolution, the controller answers.

## Card types

Every card is a spell; the frame is its data layout (full spec: `CARD_DATA.md` "Frames").

| Frame                                   | Default spell                                                               | Makes                                 |
| --------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------- |
| Spell                                   | any                                                                         | nothing by itself                     |
| Summon Unit                             | starts with `SummonUnit`                                                    | itself: a summon with power and HP, front row |
| Summon Enchantment                      | starts with `SummonEnchantment`                                             | itself: a summon with HP, no power, back row  |
| Extra Deck Unit                         | starts with `SummonUnit` (or `Then(a pure check, SummonUnit ..)`); `summonRule` = condition + what the materials are | itself, from the extra deck                   |
| token (`token: true` on a summon frame) | only via `SummonLesserUnit` / `SummonLesserEnchantment`                     | a Lesser Summon, not deckable         |

**Where a card is cast from** (owner 2026-12-17): the hand, unless its default spell's `in` lists other piles (the same rule as a card cast as a trigger): an extra deck unit with `in: ['extra']` is cast from its owner's extra deck, as a cast (Slow or Quick, on the stack; countered or failed = the GY). Other extra deck units are only summoned by other spells.

Speed (Slow / Quick for a card, Slow / Fast for an ability), cost and condition are per spell. No universal mana: action points pay for the big actions (below).

## Setup

- Decks are **singleton** (one copy of each card): a main deck (0 to 100 cards, an empty deck is allowed) and an **extra deck** (0 to 20 extra deck units, never shuffled). The start dialog may shuffle the main decks (seeded: replays repeat it).
- **Game options** (the Vs Self / Vs Bot dialog, `cfg`): cards at the start (`hand`, 5), cards per draw phase (`drawPhase`, 1), cards per Draw action (`drawAction`, 2), starting life (`life`, 20), the player names (the bot is "Bot"), **Defender strike back** (`strikeBack`, off; see "Combat"). Replays record them.
- Opening hands are **dealt**, not drawn (they do not count as draws). Player 1 takes the first turn unless the turn order race is on.

## Victory

- A player **loses at life -1 or less** (0 is still alive), checked by the state-based check after every spell, ability, attack and command. Both players at -1 or less at once = a **draw**. A win effect (`win` node) and a life loss: whichever happens first decides.
- `surrender` ends the game at once (the other player wins) and is allowed at any time, even during a question. `leave` is the same with the reason "left".
- The result is set **once** (`st.result = {winner, why}`) and never changes. Once the game is decided no command is accepted until both players send `continue`; then the same game goes on, result unchanged. The client offers **Rematch** (a new game), **Continue** and **Leave** (back to the menu).

## Turn and action points

- **Steps:** start (action point, turn-start triggers, the turn-start stop) -> **draw phase** (the turn player draws `drawPhase` cards, then the "cards drawn" stop; the first turn has one too) -> main phase -> combat (optional) -> main phase or end -> the next turn. A step's stop opens once the stack is empty and nothing is pending.
- Each player holds **action points** (stars under the life bar). A player gains **one at the start of their own turn**; **unspent points stay** (no cap). Points pay for:
  1. **Draw** (`drawAction` cards; fewer if the deck runs short; legal on an empty deck, it draws what is left), one point;
  2. casting a card whose cost says so: casting itself costs nothing; a card that should cost a point prints `spendAP(me, 1)` in its cost (the older Slow cards do; a card with no cost given gets 1 AP as a placeholder);
  3. **entering combat**, one point (`combatCost`, a map can change it).
- Draw, Slow cards and combat need the turn player's own main phase, priority and an empty stack with no window open. Free: Quick cards and Fast abilities whenever you hold priority, the draw phase, inspecting piles. Abilities cost nothing unless their cost says so; a card may spend points itself, also on the opponent's turn (War Drum's "spend 1 action point" inside its effect, Depth Sea Fusion's Recover, a Slow ability).
- **Ending combat goes back to the main phase.** Another combat costs another point (new attack counters, so a summon can attack again). End turn during combat ends combat, then the turn ("combat ended" triggers still fire). Entering combat and not attacking is legal. The client asks before ending a combat while a summon can still attack.
- No "main phase ended" stop and no deferred commands: Combat happens at once (point spent, combat-started stop), End turn goes to the end step.
- Deep Sea Shark is maps: its enter trigger maps the foe's next combat away; its second combat is a map that adds one and is entered at once because its node says so.

## Turn order race (Distance / Speed / Acceleration)

- Start: Distance = Initial Distance. The player farthest ahead takes the turn. Tie breakers, in order: greater Speed, greater Acceleration, the player who did not take the previous turn, a seeded coin toss (only possible at the start).
- The player who did _not_ get the turn advances: `Distance += Speed; Speed += Acceleration` (D10 S3 A2 -> D13 S5). Overtaking grants the next turn; streaks are possible.
- The engine runs it when the game has `cfg.race = [{distance, speed, acceleration}, ...]` (`Turn.raceOf`, `Turn.order` projects the next turns for the turn strip). Without a race, turns alternate. **[not built]** where the numbers come from (the avatars' outfit stats) and the start dialog's race toggle: menu games alternate for now.

## Stack and priority

Add object -> priority -> both pass -> top resolves -> pending triggers -> priority. Objects: cards being cast, activated abilities, triggers, **Attacks**. **Stack HP** = resistance to countering: **HP -1 or less: countered; HP 0 resolves.** A stack object is countered **only when it would resolve** (it is the top object and both players passed): its stack HP is read at that moment, maps included. Until then it stays on the stack at its negative HP, can still be targeted and hit, and is brought back if its HP rises to 0 or more (e.g. the passive lowering it ends). Hitting it never removes it at once (owner 2026-12-16; engine v2 stage 10b had brought back the instant counter, tests `engine-stack` guard it). A card's stack HP is its spell HP (a card with no spell HP given gets a random 0 to 3 as a placeholder); an ability or trigger has its spell's `hp`. Attacks have no HP.

- **Priority:** a player must hold priority to cast or activate. After a spell or ability goes on the stack its controller's **opponent** gets priority first. The top object resolves after **two passes in a row**; then priority goes to the turn player (or back to the player whose stop it is).
- **Speed:** Slow (cards and abilities): the turn player's main phase, empty stack, no stop open. Quick cards and Fast abilities: whenever you hold priority.
- **A cast goes in steps:** `cast` -> approved or refused -> one `answer` per question for modes, targets and costs -> on the stack -> passes -> one `answer` per question at resolution. The condition is checked once, on cast, with the card already on the stack (it does not count itself in the hand). Costs are paid when the spell goes on the stack and stay paid if it is countered or does nothing; paying life can kill you. A card with several parts asks several times (Ambush of the Night).
- **Refused:** an illegal request changes nothing and gets a reason (`ARCHITECTURE.md` "Commands"). A cost that needs no answer and cannot be paid refuses the cast before any question. When no single pick can work (Vanguard's ability without an attack counter) the cast is refused when sent and is not among the legal actions.
- **A spell never targets itself** (owner 2026-12-17): the object being put on the stack (a cast card, an activation, a trigger) is never one of its own target options, whatever its `from` set says. A spell whose only option was itself cannot be put on the stack (`target`).
- **Undone:** when an answer makes the cast fail (a cost that cannot be paid once a target is picked), the cast is undone: card back in hand, nothing paid (`castFailed`). The caster may `cancel` while the cast still asks them, nothing paid; not once it showed them something hidden (a draw, a hidden hand or deck, a random result) or the foe answered for it. Triggers and resolution cannot be cancelled.
- **Hidden information never refuses (`js/engine/known.js`):** a condition that is false only because of something you cannot see (under a King Eye cloud, in the foe's hand, the order of a deck) does not refuse your cast: it goes on the stack, its cost is paid and it **fizzles at resolution**, no undo. A condition false from what you can see is refused. In the same way every target and mode you cannot rule out is offered. Known to you: your own summons, which cards are in your own deck (not their order), how many cards the foe holds. Triggers and `castFree` are not tried by a player: their condition still refuses.
- **Back** (owner 2026-12-15, the fusion panel): the chooser may take the last answer of a step back (`back`) and be asked that question again, while the question now shown reveals nothing they could not know before the step and the one before it was theirs too.
- **Questions with only one answer are asked too** (owner 2026-12-15, `cfg.askForced`, set by every new game): a target, pick, material, zone or mode with no more options than picks still asks, so the player sees what happens. The client answers them by itself only where its in-game Settings panel says so, per kind (off by default). An order question with one trigger, a yes / no and a reorder of one card are not questions. Replays recorded before keep the old way (no `askForced` in their cfg: such a question is settled by itself).
- **An activate or trigger moved off the stack** (moved to a deck, a GY ...) vanishes, and the move counts as done (Tearlaments Cryme). Attacks are not moved.
- **Resolution:** values are read at resolution, step by step (a spell that summons War Drum and then reads power sees the +1). Every target is checked again in full against its `from` set and `legalTarget` (control switched = illegal); an illegal one is dropped and the card's composition decides what still runs (`Combine` runs each step, `Then(X, Y)` runs Y only if X did something, `if` branches); the engine never fizzles a whole spell. The resolving card stays on the stack until its spell is done, then goes to the GY unless the spell moved it.
- **Choices mid-spell:** a step that needs an answer waits for it (the state goes back to before the step and runs it again with every answer, so a rerun is exact). Only `answer`, `cancel`, `setStop`, `surrender`, `leave` (and the dev command) are legal while a question waits. A question with no more options than picks is settled by the engine today; the plan is that the engine always asks and the client picks the only option by itself.

## Triggers

- **Look-back:** a trigger is checked against the board just before the event as well as just after it. A summon leaving with the event still triggers its own spells (onDies(self), Retaliate when the damage kills it); a summon entering sees itself. Summons dying together each see the board before the whole batch. A trigger spell is pending at most once per event. Damage triggers fire when the damage is dealt, not at the death check.
- **The event's condition:** every trigger event but `anyEvent` takes an optional last argument, its condition (`if`). It is checked when the event happens (at the look before or after it): false = the trigger does not happen at all, no question is asked and nothing is logged. A trigger has no other condition. Beware: a condition that reads history (`movedBy`, `arrivedFrom`) sees the move being matched even at the look before it.
- **Onto the stack:** pending triggers go on the stack whenever a player would get priority. The turn player's go on first, so the other player's resolve first. Enter triggers of summons go on the stack like MTG.
- **Ordering:** a player with two or more pending triggers answers one order question: the triggers to put on the stack, first resolves first. Each one says whether it is optional (`may`). An optional one left out is declined; one listed is a yes, with no second question; a mandatory one left out still goes on, last to resolve. The client lets the player drag optional triggers onto a bin to skip them. A lone optional trigger asks yes / no.
- Each trigger, as it goes on the stack: targets and costs as for an activated ability. A trigger that fails is dropped (`triggerFailed`), its partial costs undone. A trigger past its once-per-turn limit is dropped before the order question. Once-per-turn siblings (one spell of one card set off by several events at once, e.g. three fusion materials going into the deck) are marked as such in the order question (the client greys out the others once one is picked; the mandatory ones count once for the answer): the first one listed goes on the stack, the others are dropped (`once`). Every trigger in the order question, the may question and on the stack says what set it off (its event's object, named as that player saw the move).
- **One or more** (`oneOrMore`, owner 2026-12-16): a trigger (or a default spell cast as one) with this flag is pending once for all its events until the pending triggers go on the stack: a later matching event joins the pending one instead of adding a second (a mill of 5 sets it off once). `eventObj` then gives the objects of all those events. Without the flag a trigger is pending once per event.
- **Default spell cast as a trigger** (owner 2026-12-16, Kelbek / Agido): a default spell with a `when` is cast only when that event happens, never the usual way (a cast command is refused: `trigger`). Its event is matched like a trigger's, where the default spell's `in` says (default: the hand); it is always optional (it joins the order question as optional, alone it asks yes / no). Yes = the card itself goes on the stack as a cast (no trigger object, no reveal): condition, targets and costs settled then, no timing; it fails (`triggerFailed`) if the card is no longer there or a target / cost fails. It resolves like any cast.
- **Once per turn:** an activate or trigger with `oncePerTurn` can go on the stack once per turn per card, read from the history (did this spell of this card go on the stack this turn, countered or not). The limit stays with the card wherever it goes that turn (hand, board, GY). A trigger past its limit is dropped (`triggerFailed`, why `once`); an activate is refused (`once`).
- **History of moves:** every move records how it was made: `effect` (a spell's effect), `cost` (while a spell's cost is paid), `rule`, `setup`. `movedBy(x)` reads the latest; a death (by rule at HP -1 or less) looks one step back to the latest damage since x last entered the board: a spell's damage = `effect` ("sent to the GY by a spell"), combat damage = `combat`. `arrivedFrom(x)` = where x came from the last time it entered the board (`stack` = cast). `castAsTrigger(x)` = x is a card on the stack that went there cast as a trigger (a default spell with a `when`), not by a plain cast (owner 2026-12-16, Herald of Orange Light).
- **Reading the turn and the cards** (owner 2026-12-16): `turnStep()` = the step the turn is in (`draw` for the normal draw); `slowTiming(player)` = 1 if that player could cast a Slow spell now (their main step, no window, their priority, nothing on the stack but the spell being cast), for a cost that depends on the timing; `mentions(what, name)` = 1 if the card has that exact text written in its spells (capsules and checks included, not its own name or descriptions). `lastDeclared(what)` = the card name that object's spells declared last this turn (from the history, "" if none): one trigger declares, another reads it (Gravekeeper's Trap).
- **Spells that cannot be used** (owner 2026-12-16, Gravekeeper's Trap): the engine rule `spellsUsable(object)` (1 by default) is checked before an object's activate spell can be activated and before its trigger spells (and a default spell cast as a trigger) trigger. A `passiveMap(what, spellsUsable, 0)` turns them off for those objects; their passives still work. (A `spellsOf` map from a passive is never read: which passives exist depends on it.)
- **Arrivals that are refused** (owner 2026-12-16, El Shaddoll Winda): the engine rule `canArrive(player, object)` (1 by default) is asked by every arrival on the board as a main summon (a summon node, a Lesser Summon, a move to the board, a summon on top of a main); a `passiveMap(players, canArrive, 0)` stops them for those players. A refused summon or move does nothing (no zone question is asked); a cast whose summon is refused goes to the GY like any failed summoning cast. Supports and cards put beneath are not asked. A refusal is never silent (owner 2026-12-17): it leaves an `arrivalRefused` note naming the card whose map refused it (the log: "Pup can't arrive on the board for you: El Shaddoll Winda (…) stops it"), and the board flashes that card in the middle of the screen for both seats (a card the seat cannot see: a card back, "hidden source"). `history(who, mainSummons, turn)` counts the arrivals as a main summon (supports, cards put beneath and a support rising to main do not count).
- Passive spells are not on the stack; they and trigger events may not change the game (no action nodes). A passive that reacts to something (`passiveMap` on `gainedLife`, `dealtDamage`) acts at once and cannot be answered; a trigger or an activate goes on the stack and can.
- **Where a passive works:** on the board for a main summon (as before); in any other place only when its `in` names that place (King of the Swamp in a hand or GY). Its time is the object's latest move.
- **Player spells:** a player can have trigger, activate and passive spells like a card or a summon. A player prints none: they come from a `spellsOf` map on the player (`addMap(player, spellsOf, union(prev, printedSpells(card)))`), so they stay whatever happens to the card that gave them (Avacyn: horror gives "Back in 1 turn"). They work wherever the player's cards are; `self` is the player. Built: triggers and passives; activates wait for a place to click them (the avatar).

## Stops

- Stops: turn started, cards drawn, main started, combat started, combat ended, stack emptied, end. Each opens an empty-stack window: the non-turn player gets priority first, then the turn player if their own stop for it is on (Arena style). Which stops are on is a **per-player** setting for each role (their turn / the foe's turn); default on as the non-turn player: stack emptied and end. `setStop` is legal at any time and recorded in replays; the client keeps the choice for the next game.
- In a window only Quick cards and Fast abilities are legal. A window stays open when something is cast in it: once the stack is empty, priority goes back to the player whose stop it is, and the window closes after they pass.
- **Mute counter** (client only): double click a card you control to mute it; the automatic pass then ignores its Quick spells and abilities. The engine and the other player never see it.

## Combat

- Entering combat costs an action point (above). Each main summon the turn player controls gets an **attack counter**; the turn player's summons attack one at a time.
- **An Attack is a stack object** with no HP: `attack {obj}` (combat step, open game state, a main summon they control that `canAttack`, a counter, which is spent). Its attack triggers go above it. The **defender gets priority first**. Damage dealt to it does nothing. **Cancel Attack** removes it (its triggers stay).
- It resolves **down its column**: the foe's front zone, back zone, then the foe. Only a zone's **main summon** takes damage; supports are suspended. Zone HP is never hit. Every summon on the foe's side absorbs damage whoever controls it. Empty column = direct damage.
- Damage = the attacker's current power if it is still a main summon (its zone read again), else 0, plus the Attack's `bonus` statuses (the bonus still lands down the column it stood in).
- **Trample:** a main summon with more coming than its remaining HP (0 or less counts as 0) takes HP + 1 and dies, and the rest minus its HP goes on; otherwise it takes it all and nothing goes on (4 power into 3 HP: dies, 1 on; 3 into 3: lives at 0). The damage has the `combat` flag, source = the attacker. Deaths are checked after the whole attack.
- **Defender strike back** (`cfg.strikeBack`, off by default): every main summon the attack damages deals its power (read before it is hit) to the attacker at once (no stack, combat + strikeBack flags), if the attacker is still a main summon; never on a hit to the player; never struck back. A Shieldguard first strikes back by the rule, then its Retaliate goes on the stack.
- **Extra attacks** made by an effect (`attack(attacker)`: War Drum's returned summon, Widow Maker) need no counter and are declared during that effect's resolution (after it the turn player gets priority). `canAttack(summon)` is a dictionary check (a map to 0 forbids; `cantAttack` also stops effect attacks).
- Normal attacks need an empty stack unless a card says otherwise.
- **Attacks directly** (`attacksDirectly`, Draconic Visitor's Dragons): the attack skips both rows and hits the foe.

## Attack counters

- Attack counters are ordinary counters named `attack`: the game runs `addCounter(main summons, "attack", 1)` when a combat starts and removes them all when it ends. A summon that enters later in that combat gets none; one that rises to main mid-combat gets none.
- `attack` spends one. Extra attacks made by effects need none. A card may spend one as a cost (Vanguard: `removeCounter(self, "attack", 1)`).
- A summon with no power (an enchantment) gets its counter but cannot attack; a unit with 0 power can.

## HP and damage

- Main summons die at **HP -1 or less** (damage > HP). So a summon at **HP 0 lives**: one whose printed HP is 0 (e.g. a 0/0 unit) enters and stays on the board, and any damage after that kills it. HP = `maxHp` (printed HP changed by maps, newest wins) minus damage statuses. Death is checked after the whole spell, ability or attack (`Damage.check`), never in the middle of it: a spell that deals damage then counts summons still counts the one about to die. Summons die together, again until none dies; then the players' life is checked.
- Damage is a status per instance (amount, source, flags). Flags (any mix): `combat`, `nonLethal`, `temporary`, `strikeBack`. A card may remove chosen damage (Throwing Bandages).
- **Non-lethal:** while the newest HP change is non-lethal damage, HP at or below the death line does not kill (a summon, a zone bar); a later HP change takes over and can kill. On the stack it changes nothing: stack HP -1 still counters.
- **Temporary:** the damage ends at the end of the turn.
- **Indestructible** (`indestructible`, Avacyn: hope): the summon does not die for being at HP -1 or less; it dies at the next check once the passive ends. Other ways to the GY still work.
- **+1/+1 counters** (a game rule): each counter named `+1/+1` on a summon adds 1 to its base power and HP (a `setBase` replaces them, later maps still apply).
- **Non-player targets** = anything with HP except players: main summons, zones with an HP bar, spells and abilities on the stack (not Attacks). New kinds of HP things must fit in.

### Life

Gaining life adds to a player's life (`gainLife`); paying life (`payLife`) is losing life : anything that reads lost life counts paid life too (Ward, Widow Maker's condition). Life is uncapped both ways.

## Zones and columns

- A zone is an object (see "Board model"). Columns are fingers (thumb..pinky, 0-4) and face the same finger.
- **Unusable zones** are maps (`zoneUsable` to 0: Infinity Wall); nothing can be summoned or moved there.
- **Zone HP:** a zone's bar = its `maxHp`, base 0 (no bar); maps on a zone's `hp` change that one bar (several effects share it); `dealDamage` / `removeDamage` act on it. A zone with no bar takes no damage. **Running out does nothing by itself**: what happens depends entirely on the effect that gave the bar. Attacks do not hit zone HP. Damage to the zone never touches its summons; the bar stays when the summons leave and is gone when its passive ends.
- **King Eye clouds:** a `visibleTo` map hides the zones around it from the foe and a `resolveTarget` map passes an effect on a cloud down to what is beneath. A summon under an enemy cloud counts as none for the foe; a cloud zone is a legal pick (every such zone is offered, empty or not).

## Information (anti-cheat)

- **Public to both players:** the board (unless hidden by a map), graveyards, exile, the stack. **Private to the owner:** hand, extra deck; a deck is known to nobody (its size is public). Cards change that (King Eye hides, Creeping Parasite and L4 reveal; targeting an extra deck card reveals it to both). A hidden card is shown to a seat that can not see it as a stub id; the stub stays the same while the card stays hidden, and a card that goes into a deck gets a **new** stub, so a card known before (a bounced summon) can not be followed through the deck.
- Each seat gets only what it may see (`EngineView.see`): hidden cards are stubs whose ids are hashes of seed + seat + real id (stable while hidden); a question is detailed only for its chooser. Each seat has its own log, written with the ids that seat may name. The manager never sends hidden data to a client, so a modified client cannot read it.
- What a player may try never tells them what is hidden ("Stack and priority").

## Summon replacement

- `summonAs(player, cardId)` (Draconic Visitor): every unit summon of that player (`SummonUnit`, `SummonLesserUnit`, a fusion's too) asks it; when a map gives another Summon Unit card id, a Lesser Summon of that card is made instead, in the same zone choice and role. The card's own spell goes on as usual; the card itself is not summoned (from the stack it goes to the GY by rule).

## Statuses and maps

- Every change to an object after it was printed is a **status** on it, in order: damage, counters (`attack`, named counters), revealed, and **map statuses** (`addMap`, passives, control, buffs) that change how a function reads for that object. **Newest wins**: maps fold oldest to newest, the newest outside (`B(A(base))`); an older passive cannot disable a newer one. Details: `CARD_DATA.md` "Engine functions and maps".
- Statuses end by their own `until` (end of turn, leaves the board, never) or when the object changes place, unless `keep`.
- Every state change is also an **event** in one flat list (`st.events`), in the order things happened; logs, replays and animations read it.

## Not built yet

- **Secrets** (proposal and the old spec: project doc `claude/HANDOFF.md` "Secret cards"): Zapping Ground (traps on zones), Secret Twin, Unexpected Betrayal. The engine holds the truth; the other player only learns that a secret was placed and its candidates.
- **Duplicate N** (Shield Army's copies are built with `SummonLesserUnit`; the keyword for spells waits for Secret Twin).
- **Shields** (out of the engine plan; the owner adds them himself): Spirit of the Sand waits for them.
- **Player stats** (Power, Defense, HP, Initial Distance, Speed, Acceleration) from avatars and outfits, character selection, the race from those stats.
- **Stat layers:** Original -> Base (persistent) -> Current (temporary + equipment).
- **A cap on the game's history** (200 MB of logs and statuses ends the game as a draw).
- **Real-time input** (Parriable): an input window asked by the engine.

## Open questions

- Losing to an empty deck (not ruled; a map can add it).
- The game's central skill identity (README "Central risk").
- Cards not designed for the new system yet: Fracture Ground ("each zone": board zones only, or piles and the stack too?), The Seven Steves (damage per creature not given), Parriable (who owns simultaneous input windows, in what order).
