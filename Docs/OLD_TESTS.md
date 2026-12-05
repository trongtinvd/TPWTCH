# Old tests (removed 2026-12-04)

Every check the old suite ran before the card-system redesign (1158 checks, run suite by suite, at commit 1b1a214).
Tests were deleted for a clean rewrite; use this list to see what the new tests still miss. Tick a line (`[x]`) once a new test covers it, or strike it (`~~...~~`) if the rule no longer applies.
Old code: `git show 1b1a214:tests/suites/<file>`.

## 01-setup.js

01-setup.js - game setup, determinism, deck building, Draw, action points, placement.

### setup

- [ ] every card only uses published effect APIs
- [ ] same seed -> same state
- [ ] different seed -> different state (so the comparison above is not vacuous)
- [ ] replaying the same commands from the same seed reproduces the same final state
- [ ] deck building: only Start/ReorderDeck are accepted
- [ ] ReorderDeck moves position 0 to position 3 and shifts the others up
- [ ] reordering keeps the same set of cards
- [ ] ReorderDeck rejects an out-of-range position
- [ ] a ready player’s deck is locked
- [ ] Start twice by the same player is rejected
- [ ] no hands are dealt until BOTH players are ready
- [ ] both ready: play phase, opening hand = first five cards of the reordered deck, then the first turn’s draw phase draws the next one
- [ ] Start after the game began is rejected

### draw

- [x] Draw adds the top two deck cards to the hand, in order (v2: engine-cards)
- [ ] Draw: deck shrinks by exactly 2, drawn cards are in hand, action point used
- [ ] a second action point in the same turn is rejected
- [x] with one card left, Draw takes just that card (v2: engine-cards)
- [ ] Draw with an empty deck is rejected
- [ ] Draw is rejected while the stack is not empty
- [ ] Draw is rejected during the battle phase
- [ ] the non-turn player cannot Draw (a action point) in the end-step window; nothing changes

### action-points

- [ ] start: the first player holds one action point, the other none
- [ ] the next turn gives its player one point; the unspent one stays
- [ ] unspent points pile up: a player can hold several
- [ ] spending one is an event naming the player and the reason; the oldest point goes first
- [ ] a spent point stays in the list, with when and why
- [ ] with a second point the same turn can take a second action
- [ ] ...and a third is refused
- [ ] setup: Player 1’s turn again, Player 2 kept its unspent point
- [ ] War Drum: the additional cost can be paid on the opponent’s turn
- [ ] War Drum paid off-turn: one of the opponent’s points is spent, the turn player’s is untouched
- [ ] Slow spells still need the controller’s own turn, whatever points they hold
- [ ] no point, no Draw
- [ ] RULES.apLimit = false lifts the limit and spends nothing
- [ ] the new turn’s point is announced by an event

### placement

- [x] a creature cannot be placed in a back-row zone (v2: engine-board)
- [x] a creature cannot be placed on the opponent’s side (v2: engine-board)
- [x] a non-creature permanent cannot be placed in a front-row zone (v2: engine-board)
- [ ] summon: creature stands on the chosen zone, left the hand, action point used
- [ ] summon opens an enter-response window for the opponent and puts nothing on the stack
- [ ] the turn player cannot act while the opponent may respond
- [ ] after a summon a second permanent is rejected (action point used)
- [ ] after a summon a Slow spell is rejected (action point used)
- [ ] after a summon a Quick spell is still legal (free action)
- [x] an occupied zone is rejected (v2: engine-board)
- [x] full front row: a sixth creature is rejected for the right reason, nothing is created or moved (v2: engine-board)
- [x] full front row: the five creatures are still in place, back row is still usable (v2: engine-board)
- [ ] the non-turn player cannot place a permanent on the turn player’s turn
- [ ] with priority but off-turn, permanents are still turn-player-only
- [ ] battle phase: permanents are rejected
- [ ] battle phase: Quick spells are still legal

## 02-combat.js

02-combat.js - combat damage and trample, attack legality, defender responses, combat phases, Attack objects, the sword rule.

### combat-damage

- [ ] empty column: knight (ATK 4) deals 4 to the opponent and nothing to its controller
- [ ] attack bookkeeping: attacker recorded, declared in column 0, no stack objects, no damage counters
- [ ] giant (ATK 6) destroys soldier (HP 3): it is in its owner’s GY, zone freed, counters cleared
- [ ] excess damage 6-3 tramples to the player
- [ ] no counter-damage to the attacker; a card in another column is untouched
- [ ] ATK == HP (3 vs 3): target survives at effective HP 0, no trample
- [ ] ATK == HP+1 (4 vs 3): target dies (HP -1), exactly 1 tramples
- [ ] front-to-back trample: soldier dies, the back knight takes only the remaining 3 as one combat instance from the giant
- [ ] a front card that absorbs everything (6 vs HP 6) shields the back card: no damage instance on it, player untouched
- [ ] a pre-damaged target absorbs only its remaining HP: soldier (HP 3, 2 damage) absorbs 1, wolf tramples 2
- [ ] a back-row card with an empty front row is hit: barrier (HP 2) dies, 6-2=4 tramples
- [ ] a creature standing in a back-row zone can attack (current rule: attacks go down its own column)
- [ ] back-row attacker with an empty column hits the player

### combat-rules

- [ ] attack requires the attack phase
- [ ] a non-creature permanent cannot attack
- [ ] a creature in hand cannot attack
- [ ] the non-turn player’s creature cannot attack
- [ ] a creature cannot attack twice in a turn
- [ ] no attack while the stack is not empty
- [ ] only the turn player can enter the battle phase
- [ ] entering the battle phase uses the action point
- [ ] leaving the battle phase goes back to the main phase: another combat needs another action point
- [ ] after another action point the battle phase is unavailable

### combat-response

- [ ] attack declared: the Attack and Hummingbird’s trigger are TWO separate stack objects, damage is deferred
- [ ] in response the Opponent’s Scout kills the attacker (HP 1) before damage
- [ ] trigger resolved: shift choice for the Opponent
- [ ] an attacker that left the field deals NO damage (the Attack resolves, nothing hit)

### combat-phase

- [ ] combat is a phase: several creatures attack one at a time in the same turn (wolf 3 + knight 4)
- [ ] ...but each creature attacks only once per phase
- [ ] Avatar destroyed by the damage that triggers it: its trigger is already on the stack
- [ ] current rule: the trigger still resolves after Avatar died (1 effect damage from Avatar to the other creature)
- [ ] King Eye cloud covers the soldier before the attack
- [ ] Avatar damages King Eye: it gains Avatar’s abilities and its clouds disappear

### attack-object

- [ ] an Attack has no HP and keeps no snapshot of the attacker’s power
- [ ] damage added to the Attack still lands after the attacker left (5), the attacker’s own power (3) does not
- [ ] Bolt cannot hurt an Attack: damage against it does nothing, the Attack is still there with no HP
- [ ] ...and then it resolves normally (3 damage)
- [ ] a normal attack cannot be declared while the stack is not empty (a second attacker must wait)
- [ ] Rage needs an Attack on the stack
- [ ] Rage resolves above the Attack: its bonus becomes 4 and the Attack is still there
- [ ] the Attack then deals the attacker’s power 3 + bonus 4 = 7
- [ ] the defender may also boost the Attack (effect has whose:any): bonus 4
- [ ] the bonus still lands after the attacker left the board; the attacker’s own power does not (guard HP 6 absorbs 4)

### combat-sword

- [ ] sword rule: no creature can attack outside the combat phase
- [ ] sword rule: in the combat phase the turn player’s creature can attack, the other player’s cannot
- [ ] sword rule: once it attacked (and while the stack is not empty) the sword is gone

## 03-stack.js

03-stack.js - the stack and priority, activated abilities and their costs, response windows, stops, actionsOf, DebugToHand.

### stack-priority

- [ ] casting puts the spell on the stack and gives the opponent priority first
- [ ] only the player holding priority may pass
- [ ] one pass does not resolve: Zap still on the stack, no damage, priority to the caster
- [ ] two consecutive passes resolve it (0 HP still resolves): 1 damage, Zap in GY, priority back to the turn player
- [ ] Pass with an empty stack and no response window is rejected
- [ ] LIFO: the response (Heal, +3 to the Opponent) resolves first; Zap is still waiting beneath
- [ ] then Zap resolves (23 -> 22) and the stack is empty
- [ ] adding a response resets the pass count: one pass after it does not resolve anything
- [ ] Bolt (3) on Zap (HP 0) -> HP -3: Zap stays on the stack at negative HP, Bolt is resolved
- [ ] ...and is countered only when it would resolve: Zap’s effect never happens, no Resolved event
- [ ] boundary: Bolt (3) on Heal (HP 3) leaves HP 0: NOT countered, still on the stack
- [ ] ...and it then resolves normally (+3 life)
- [ ] Bolt cannot be played with nothing on the stack
- [ ] the non-turn player cannot cast a Slow spell even with priority
- [ ] ...but can respond with a Quick spell
- [ ] a Slow spell needs an empty stack
- [ ] a Slow spell consumes the action point when cast, not when it resolves
- [ ] ...so no Draw afterwards

### abilities

- [ ] Scout cannot activate with no opposing creature
- [ ] Scout: the sacrifice cost is paid on activation; the effect is still pending
- [ ] Scout: 3 effect damage from Scout; soldier (HP 3) survives at effective HP 0
- [ ] fizzle: target gone -> StackObjectFizzled, no damage, cost stays paid, ability token cleaned up
- [ ] damage instances add up across sources: Scout 3 + Wolf 3 kills Soldier (HP 3), counters are cleared, wolf tramples 3
- [ ] Volley: 1 life is paid on activation, no action point is used (Slow abilities are free, Q19), effect pending
- [ ] Volley resolves: 2 damage to the opponent; ability token gone
- [ ] Volley requires a front-row zone
- [ ] Volley with 0 life: cannot pay the 1-life cost (it would leave life -1)
- [ ] Volley (Slow) after the action point was used: still legal, Slow abilities are free (Q19)
- [ ] Volley (Slow) needs an empty stack
- [ ] countered ability (stack HP 1 - 3): cost is NOT refunded, effect never happens, source stays, token removed
- [ ] Recall needs a card in the graveyard to exile
- [ ] Recall: the OLDEST graveyard card is exiled on activation, the newest stays; no action point used
- [ ] Recall resolves: draws exactly the top deck card
- [ ] Ward needs lost life
- [ ] Ward: +3 life, then sacrificed (in GY, zone freed)
- [ ] Ward countered at exactly HP -1 (2 - 3): object removed, no life gained, Ward is NOT sacrificed (sacrifice is an effect)

### response-windows

- [ ] placing a permanent opens a response window for the opponent
- [ ] the turn player cannot act while the opponent may respond
- [ ] passing closes the window and priority returns to the turn player
- [ ] ending the turn opens an end step window; the turn has not changed yet
- [ ] passing in the end step window ends the turn
- [ ] the opponent can play Infinity Wall in the window after the 4th card is placed
- [ ] the response resolves: column exiled and unusable, wall back in the opponent’s hand
- [ ] the window stays open after the response

### stops-actions

- [ ] the first turn’s draw phase opens the "cards drawn" stop
- [ ] stop "cards drawn": after the turn player draws, the non-turn player gets a window
- [ ] ...the turn player cannot act meanwhile
- [ ] ...passing closes it
- [ ] the first turn’s draw phase opens the "cards drawn" stop
- [ ] stop "combat started"
- [ ] no attack while that window is open
- [ ] stop "combat ended"
- [ ] combat ended: back in the main phase, no end step window
- [ ] End turn opens the end step window
- [ ] stop "turn started": the new turn’s non-turn player gets a window
- [ ] the first turn’s draw phase opens the "cards drawn" stop
- [ ] stop "stack emptied": a StackEmptied event, then the non-turn player gets a window
- [ ] without stops (the default) no window opens after a draw
- [ ] actionsOf lists what can be done: draw, the playable hand card and the graveyard ability
- [ ] hasAction agrees with it; the player without priority has no action
- [ ] DebugToHand needs the debug flag
- [ ] DebugToHand moves a deck card to its owner’s hand
- [ ] ...and only from a deck
- [ ] bot vs bot with every stop on: every command legal, never stuck, turns keep passing

## 04-hummingbird-avatar.js

04-hummingbird-avatar.js - Red Hummingbird (shift trigger, GY ability, trigger order), Avatar of Rabies (ability layer), Throwing Bandages.

### hummingbird

- [ ] attack damage waits: the Attack stays on the stack under the trigger (nothing damaged yet)
- [ ] shift choice: stay + both adjacent empty zones, offered to the Hummingbird’s controller
- [ ] while a choice is pending other commands are rejected
- [ ] only the choosing player may choose
- [ ] an option outside the list is rejected
- [ ] shifted Hummingbird dodges: it moved, is undamaged, the giant hits the now-empty column 1 for 6
- [ ] choosing "stay": Hummingbird (HP 1) takes the hit and dies, 6-1=5 tramples
- [ ] no legal adjacent zone (edge column + unusable neighbour): no choice is asked and the attack proceeds
- [ ] an occupied neighbour is not offered either: no choice with both sides blocked
- [ ] enter trigger goes on the stack (not resolved yet)
- [ ] enter trigger draws exactly the top card of the deck
- [ ] enter triggers fire only for the card that entered (other Hummingbirds stay silent)
- [ ] GY ability needs missing life (life is full)
- [ ] GY ability: the exile cost is paid on activation, effect still pending
- [ ] GY ability resolves: +3 life, Hummingbird stays exiled
- [ ] GY ability cannot be used from the board
- [ ] trigger eligibility: own non-attacking Hummingbird does not trigger, the foe’s does (Attack at the bottom)
- [ ] simultaneous triggers (Player turn): the Attack is at the bottom, then Player’s trigger, Opponent’s on top, Opponent gets priority
- [ ] the Opponent’s trigger (top) resolves first
- [ ] simultaneous triggers (Opponent turn): the Attack, Opponent’s trigger, Player’s on top, Player gets priority

### avatar-bandages

- [ ] Avatar: any creature attacking puts its shift trigger above the Attack; damage waits
- [ ] Avatar: shift choice for its controller (stay + 2 neighbours)
- [ ] Avatar: the Attack resolves: giant deals 6 combat damage (HP 7): Avatar survives, no trample; its damage trigger is on the stack
- [ ] Avatar: its trigger deals 1 EFFECT damage (from Avatar) to the only other creature
- [ ] Avatar: the damaged creature gains Avatar’s abilities; its definition and Avatar’s are untouched
- [ ] removing the damage (Bandages, 1 point total) ends the ability swap
- [ ] Bandages: an empty zone is not a legal target
- [ ] Bandages: the controller is asked which damage instance to remove
- [ ] Bandages: instance 2 (1 point) is gone and 6 more points remain to remove
- [ ] Bandages: 7 points removed in total; only instance 1 remains, with 1 point left
- [ ] Bandages: when all damage (6) fits in 7 points everything is removed without asking
- [ ] Bandages on an undamaged permanent: no choice, no change, spell still goes to the GY

## 05-board-effects.js

05-board-effects.js - cards that reshape the board or the hidden information: Infinity Wall (unusable zones), King Eye (clouds),

### infinity-wall

- [ ] Infinity Wall cannot be played without a fully filled column
- [ ] Infinity Wall is playable once a column is full
- [ ] Infinity Wall cannot target a column that is not full
- [ ] Infinity Wall exiles every card on the column
- [ ] all four zones of the column become unusable
- [ ] Infinity Wall returns to its owner’s hand
- [x] a card cannot be placed on an unusable zone (v2: engine-board)
- [ ] a card found on an unusable zone is sent to the graveyard

### king-eye

- [ ] column 1 with 2 cards of mine and none of the opponent: Wall cannot be played
- [ ] King Eye clouds act as legal targets: Wall is playable on column 1
- [ ] clouds never cover King Eye’s own zone
- [ ] Wall fizzles when nothing legal is underneath the clouds, and nothing is revealed
- [ ] with one real card under the clouds the Wall also fizzles (column not really full)
- [ ] clouds vanish when King Eye leaves the board
- [ ] Superbolt on an empty zone under a cloud fizzles and reveals nothing
- [ ] without clouds an empty zone is not a legal Superbolt target

### superbolt-grainfall

- [ ] Superbolt deals exactly 20 to a player (20 -> 0); the game does not end by itself (no win rule implemented)
- [ ] Superbolt on a permanent destroys it and leaves players’ life alone
- [ ] GrainFall needs a player target
- [ ] GrainFall: the top ten cards go to the GY (newest first), the rest stay in order; the caster’s deck is untouched
- [x] GrainFall with fewer than 10 cards mills what exists, no error (v2: engine-cards)
- [ ] GrainFall may target its own caster

### black-hawk

- [ ] Black Hawk: combat-step trigger is on the stack, power not doubled yet, non-turn player has priority
- [ ] no attack until the combat trigger has resolved
- [ ] power doubled 5 times: 1 x 2^5 = 32 (five atkMul statuses, in order)
- [ ] Black Hawk deals its doubled power (32) to the player through an empty column
- [ ] an opposing Black Hawk does not trigger in my combat step
- [ ] Bolt Master fetches Superbolt from the deck into the hand (hand: -Bolt Master +Superbolt)
- [ ] Bolt Master with no Superbolt in the deck: fetches nothing, no error (a Superbolt in the GY is not fetched)

### vine

- [ ] Vine enter: one token on each of the 4 nearest zones (any row), owned by the Vine’s controller
- [ ] Vine destroys the card on the zone it picks; the Vine itself stays put
- [ ] Vine: no trigger at the OPPONENT’s turn start
- [ ] Vine: trigger goes on the stack at its controller’s turn start
- [ ] Vine turn-start: 4 more tokens (8 total), never on the Vine or an existing token
- [ ] Vine with no legal zone (every other zone unusable): nothing is created, nothing destroyed
- [ ] with exactly one legal zone the 4 repetitions create just one token there (re-evaluated each time)
- [ ] Vine on a full board: the 4 nearest non-Vine zones are converted: 4 fillers destroyed, 4 tokens, 15 fillers untouched
- [ ] a token standing on the foe’s front row hits the foe (1), not its own side
- [ ] ...and damages the foe’s back card in its column, not the player
- [ ] Vine Y (yours) standing in the foe’s column blocks Vine X’s attack: Y takes the damage, the player is untouched

## 06-keywords-cards.js

06-keywords-cards.js - Flash, Retaliate, shields, Spirit of the Sand, Shieldguard, War Drum, Deep Sea Shark, Quick Intuition,

### flash-retaliate-shields

- [ ] Flash: the non-turn player can play a Flash creature while holding priority
- [ ] Flash creature entered without spending an action point
- [ ] Retaliate: Shieldguard takes 3 and hits the attacker back for 5 (wolf HP 3 dies)
- [ ] Red shield: its zone is not a legal target
- [ ] Blue shield: attacks still hit it (soldier dies, 3 tramples)
- [ ] Spirit of the Sand asks red or blue
- [ ] Spirit (blue): counter on each own board card; life gain is disabled
- [ ] Shieldguard: the Attack is on the stack, the defender has priority first, damage waits
- [ ] Shieldguard swap: soldier returns to hand, Shieldguard takes its zone

### war-drum

- [ ] Drummer: its controller picks the front zone (every free front zone is offered)
- [ ] War Drum -1/-1: a 3/3 holding 3 damage in its column dies (HP 2), one two columns away lives
- [ ] Drummer token (3/3) is created on the Drum’s column; own cards in range get +1/+1 (knight 4/5 -> 5/6)
- [ ] Drum is listed before Drummer on a card affected by both (older source first)
- [ ] moving out of the Drummer’s columns removes the bonus
- [ ] War Drum paid: action point spent, creature picker is open
- [ ] the returned Knight attacks at once outside combat (4 +1 Drummer = 5 to the face)
- [ ] additional cost cannot be paid once the action point is used

### shark

- [ ] Shark: 3 life paid, opponent flagged to skip combat
- [ ] opponent presses combat: it becomes End turn, flag consumed, action point untouched
- [ ] Shark second combat: opponent drew 5 (cost), attack phase is on again, attacked list reset
- [ ] the Wolf attacks a second time (3 + 3)
- [ ] Shark: End turn during combat first ends the combat phase, so its trigger goes on the stack (turn not over yet)
- [ ] ...and the second combat starts (opponent drew 5, attack phase on)
- [ ] Shark skip shows as a status on the player while waiting, not on the other player
- [ ] once the skip is used the status is gone

### intuition

- [ ] Quick Intuition draws until 7 cards in hand
- [ ] damage to the protected creature is denied (it still absorbs its HP: 6 - 3 tramples)
- [ ] the defender gets priority on the Attack and can answer it with Cancel Attack from the GY
- [ ] cancelled attack: no damage, Quick Intuition exiled by its cost

### ambush

- [ ] Ambush: step 2 asks which GY card to return (the only card + Done)
- [ ] returned Knight is in hand; step 3 (put into play) is now asked, the later steps are still pending
- [ ] Ambush finishes in one resolution: opponent drew 2, action point spent, spell in GY

### parasite-click

- [ ] Creeping Parasite, 4 damage to any target: board cards are click, life bars are player, nothing in the list

### parasite

- [ ] War Drum answered by War Drum: both die on entering (-1/-1 each) but BOTH enter triggers are on the stack
- [ ] ...and both resolve: each dead Drum still creates its Drummer
- [ ] King Eye: Creeping Parasite sees ONE creature (King Eye), so only modes 0 and 1 are unlocked
- [ ] a cloud zone is a legal pick (empty or not); the cards under clouds are never offered themselves; King Eye and players are
- [ ] picking a cloud with nothing underneath is accepted and fizzles: nothing happens, nothing is revealed
- [ ] picking a cloud with a card underneath hits that card (4 damage kills the Soldier)

### continuations

- [ ] Repeat: a choice inside it is answered before the next repetition (two choices, none overwritten)
- [ ] continuation frames keep the picked zone: NearestZone, a choice, then CreateToken still has its zone
- [ ] an unknown trigger condition never crashes the Sim (fails closed: the trigger does not fire)
- [ ] Sim.API lists the trigger conditions (the validator checks them)

### counted-values

- [ ] four opposing creatures: modes 0-4 are unlocked
- [ ] 4+: draws one card for each of the 4 creatures
- [ ] the card data names the value, not a card-specific op
- [ ] a counted value is a number at resolution

## 07-statuses.js

07-statuses.js - the ordered status list (folds, removal, keep, expiry, auras, links, player list, vault) and the logs[] history.

### statuses-fold

- [ ] statuses are ordered oldest to newest (ids increase) and each has source name, turn and id
- [ ] HP and ATK are folds: HP 3 +2 life = 5; ATK ((2+1)x2)+3 = 9; damage 2
- [ ] order matters: (2+3)x2 = 10, not 2x2+3 = 7

### statuses-lifecycle

- [ ] a card that stays on the board keeps its statuses
- [ ] a destroyed card has every status REMOVED (not deleted): the list keeps them, greyed, with the reason
- [ ] a status with keep:true survives leaving the board; the others are removed
- [ ] bounced to hand: the card’s board statuses are removed (greyed), none are live in hand
- [ ] a board-zone status on a card that is NOT on the board is removed by the next recalc
- [ ] 0-mode reveal is a status on the card in hand, visible to the revealer only
- [ ] the revealed status is removed (greyed) when the card leaves the hand
- [ ] "already attacked" is a status on the attacker
- [ ] expiring statuses (turnEnd) are removed when the turn ends, with the reason "expired"/"turn ended"
- [ ] Quick Intuition puts a nodamage status (expires at end of turn) on its target
- [ ] ...and it is removed when the turn ends but stays in the list, greyed

### statuses-aura-link

- [ ] War Drum puts a -1/-1 status on a foe in range (src, atk, hp readable from the list)
- [ ] a foe outside the columns has none
- [ ] leaving the columns REMOVES the status (greyed, "no longer in range"); no new one while out of range
- [ ] moving back in range adds a NEW status at the end of the list (the old one stays greyed)
- [ ] when the War Drum leaves the board its auras end: no live mod statuses remain
- [ ] ability replacement is a status; abDef reads the newest live one
- [ ] removing the linked damage status removes the ability status too (linked status ended)

### statuses-player

- [ ] player list: damage then life, in order; life total is the fold (20 -8 +3 = 15)
- [ ] Archer: life paid is a status on the player and the opponent’s damage is too
- [ ] Spirit of the Sand: red shield statuses + a cannot-gain-life rule status on the player; healing now does nothing
- [ ] ...no life status is added while the cannot-gain-life status is active
- [ ] removing a damage status from a player restores the life it took (fold ignores removed statuses)

### statuses-vault

- [ ] Heaven and Sun: each exiled card is a vault status on it
- [ ] when it leaves the board its vault statuses are removed: the exiled cards can no longer be retrieved

### zone-gone-rule

- [ ] Infinity Wall: unshielded cards are exiled
- [ ] the blue card is not exiled (an effect cannot touch it) but its zone is gone: the RULES send it to the GY, the slot is empty
- [ ] that destruction is marked as a rule (event + status removal reason + log)

### logs

- [ ] logs: a card starts with its shuffled deck position
- [ ] logs: deck position when the deck locked, then leaving the deck (opening hand) and how
- [ ] logs: Draw is recorded as deck -> hand (drawn)
- [ ] logs: a milled card shows deck -> gy (milled); a spell shows stack, then gy
- [ ] logs: applying and removing a status are both recorded with the status id and the reason
- [ ] logs: when the card dies every status it ever had has a matching removal entry
- [ ] logs: chronological (n strictly increasing) and the last entry is the move to the GY
- [ ] logs: players have a log too (life changes are statuses)

## 08-game-flow.js

08-game-flow.js - turn structure and life boundaries, victory conditions (life, Surrender, Leave, WinGame).

### turn-structure

- [ ] EndTurn by the non-turn player
- [ ] EndTurn opens the end-step window; the turn has not changed yet
- [ ] EndTurn cannot be repeated while the window is open
- [ ] passing in the window ends the turn and resets per-turn state
- [ ] the new turn player can take a action point
- [ ] EndTurn with a non-empty stack is rejected
- [ ] life can go above the starting value (no cap): 20 + 3 = 23
- [ ] life can go below zero: 5 - 20 = -15

### victory

- [ ] life 0 is still alive: no result
- [ ] life -1 loses: the other player wins by life, and a GameDecided event says so
- [ ] the first decision stands: the result does not change when the other player also drops
- [ ] after the decision the game can go on (continue): commands are still accepted
- [ ] both players at -1 or less at once: a draw
- [ ] Surrender: an unknown player is rejected
- [ ] Surrender: the other player wins
- [ ] a decided game cannot be surrendered again
- [ ] Surrender before the game started is rejected
- [ ] Leave: the other player wins, marked as left
- [ ] WinGame: the controller wins by an effect
- [ ] WinGame with who:foe: the opponent wins
- [ ] Sim.API lists WinGame
- [ ] the bot never surrenders or leaves

### turn-machine

- [ ] after the first draw: the main phase
- [ ] a transition from the wrong stage throws in the tests
- [ ] ...and changes nothing
- [ ] no other sim file assigns step, attackPhase, combats, turn or a pending flag

## 09-decks-bot-replay.js

09-decks-bot-replay.js - deck validation and the deck store, card search, Sim.create options, the bot, replays, derived card text, Store.

### decks

- [ ] default decks: two or more, unique names, every one valid (10-100 singleton known cards)
- [ ] deckProblem: 9 cards are too few, 10 are fine
- [ ] deckProblem: duplicates and unknown ids are rejected
- [ ] saveProblem: empty name, used name (defaults too) and too few cards block saving
- [ ] saveProblem: a saved deck may be saved again under its own name
- [ ] search: the closest match is first (exact, partial, misspelled)
- [ ] search: everything after the closest match is alphabetical
- [ ] search: an empty query is plain alphabetical order

### create-options

- [ ] create with decks + no shuffle + autoStart: play phase, hand = first five of the list + the draw phase card, the rest stays in the deck in order
- [ ] the second player has its own list
- [ ] shuffle on: same cards in another order; without autoStart the deck phase waits
- [ ] unknown card ids in a deck list are skipped
- [ ] Sim.create without options: deck phase, the whole pool (extra deck creatures go to the extra deck)
- [ ] ReorderDeck in a running game needs the debug flag (decks are locked)
- [ ] debug ReorderDeck works mid-game: the top card moves to position 3, same cards remain

### bot

- [ ] bot vs bot: 600 commands, every one legal, never stuck, turns keep passing

### bot-options

- [ ] the options are plain data: no card definition, name, status or log
- [ ] a JSON copy of the options gives the same decisions (300 commands)
- [ ] Sim.accepts does not change the state

### deck-store

- [ ] DeckStore.remove deletes a saved deck
- [ ] deck editor "Only matches": names containing the query (or a typo of it) match, others do not

### deck-extra

- [ ] deckProblem: a valid extra deck, an unknown or non-extra card in it, a duplicate, an extra creature in the main deck
- [ ] the default decks all have an extra deck list (the full pool has every extra creature)
- [ ] DeckStore keeps the extra deck; decks saved without one load with an empty one

### replay

- [ ] replay: seed + decks + the recorded commands rebuild the identical game state

### card-text

- [ ] card text is derived from the abilities: Red Hummingbird = its action point cost, 2 triggers, then 1 ability
- [ ] ...and def.text is exactly those parts joined
- [ ] War Drum: its two enter triggers have different texts (the stack inspector highlights one of them)
- [ ] every trigger, ability and passive of every pool card has its own text
- [ ] every pool card has a derived text; Avatar’s rider is a part of its own
- [ ] Store: set / get / keys / del

## 10-extra-deck.js

10-extra-deck.js - extra deck creatures: materials and conditions data, Underworld Fusion, Depth Sea Fusion, Biology Cultivator,

### extra-deck

- [ ] the pool’s extra deck creatures start in the extra deck, never in the main deck
- [ ] materials and conditions are plain data on the card (they do nothing by themselves): the creature cannot be played from the extra deck
- [ ] extra deck creatures are purple, the card text lists conditions and materials
- [ ] logs: an extra deck card starts with its extra deck position
- [ ] Sim.create: an extra deck list holds only extra deck creatures, the main deck none
- [ ] cards drawn are counted per player (the opening hand does not count; the draw phase and the Draw action do)

### underworld

- [ ] Underworld Fusion needs a creature whose conditions are met: none yet
- [ ] ...a lost life makes the conditions of Widow Maker true: now it can be played
- [ ] it reveals only creatures whose conditions are met and whose materials are in the GY
- [ ] the revealed card gets a revealed status (to the opponent) that lives while it stays in the extra deck
- [ ] Widow Maker needs 2 creatures with the same power or HP: every fitting GY card is offered for the first one
- [ ] the second material is the only one left: chosen by itself, then the summon zone is asked
- [ ] the materials are exiled, the creature is summoned; the extra deck is one smaller; the spell is in the GY
- [ ] the materials used are remembered on the summoned creature
- [ ] the memory of the materials survives the card leaving the board
- [ ] Underworld Fusion’s GY ability: exiled by its cost
- [ ] ...then an extra deck creature in the GY is picked
- [ ] the creature goes back to the extra deck and the materials come back from exile to the hand
- [ ] only the materials that are in exile return; a creature summoned by another card works the same
- [ ] the GY ability needs an extra deck creature in the GY

### depthsea

- [ ] materials may come from the field, hand or deck: the extra deck creatures that can be paid are offered
- [ ] the second material can come from another zone: the offer lists it with its zone
- [ ] only hand and field cards used: the conditions are ignored (nobody lost life) and the creature is summoned; the materials are in the GY
- [ ] a material from the deck: the conditions are checked (unmet): materials are sent to the GY, nothing is summoned
- [ ] ...with the conditions met the deck materials summon it
- [ ] actionsOf lists the deck ability
- [ ] the ability costs an action point (spent on activation)
- [ ] from the deck: this card is added to the hand
- [ ] no action point, no ability
- [ ] from the GY too, on any turn the player has an action point
- [ ] Depth Sea Fusion needs something to summon
- [ ] ...with an empty extra deck it cannot be played

### cultivator

- [ ] Cultivator: the trigger asks which extra deck creature to reveal
- [ ] conditions not met: only the reveal happens
- [ ] conditions met: the materials go from the deck to the hand, the creature stays in the extra deck

### widowmaker

- [ ] Widow Maker attacks: the only adjacent pair is chosen at once and the opponent is asked
- [ ] the opponent chooses which of the two goes to the GY
- [ ] several adjacent pairs: the controller picks one when the trigger is put on the stack (column neighbours and row neighbours)
- [ ] ...and, when the trigger resolves, the foe is asked about exactly those two
- [ ] a creature + a token: the foe is asked about both
- [ ] ...sending the token is allowed: it ceases to exist, the creature stays
- [ ] a red-shielded card cannot be targeted: no pair, nothing happens
- [ ] a foe card enters next to another foe card: Widow Maker’s 0 HP trigger goes on the stack
- [ ] it asks the controller for a creature to attack with
- [ ] the chosen creature attacks at once (an extra Attack object on the stack)
- [ ] a foe card entering next to MY card only (no other card of theirs): no trigger
- [ ] a card I control entering does not trigger it

### librarian

- [ ] both players drew more than 7 cards: the conditions are met and L4 is offered
- [ ] materials: a creature and an enchantment from the GY
- [ ] summoned without Heaven and Sun: only the declare trigger (10 HP) and no reorder trigger
- [ ] with both players over the threshold L4 can be summoned (a creature and an enchantment are in the GY)
- [ ] 7 cards is not more than 7: one player short of it, nothing can be summoned
- [ ] summoned using Heaven and Sun: both enter triggers are on the stack (5 HP below, 10 HP above)
- [ ] declare: every card name can be declared
- [ ] the top card is Zap: it may be played
- [ ] played Zap is on the stack under MY control; its real owner is remembered
- [ ] the effect repeats: declare again
- [ ] the new top card is not a Giant: you only look at it
- [ ] the repetition ends there
- [ ] Zap resolves for its controller (1 damage to the Opponent) and goes to its OWNER’s graveyard
- [ ] the reorder trigger: pick the top card of the new order first
- [ ] ...the last card is placed by itself: the deck now starts in the chosen order
- [ ] the opponent’s top 3 were really the cards that were looked at
- [ ] L4 declares Quick Intuition (optional target): it may be played
- [ ] ...it is on the stack under my control, with no target
- [ ] ...and resolves to its owner’s GY
- [ ] L4 declares Superbolt (must target): it may be played
- [ ] ...on the stack under my control, untargeted
- [ ] ...it fizzles (no damage), to its owner’s GY
- [ ] L4: no trigger at the opponent’s turn start
- [ ] L4: at the start of its controller’s turn a draw trigger is on the stack
- [ ] ...it draws a card, then the draw phase draws one more
- [ ] a permanent: its controller picks the zone on their own side
- [ ] the Wolf stands under my control (it belongs to the opponent)
- [ ] ...and the effect repeats
- [ ] when it leaves the board it goes to its owner’s graveyard and is the owner’s again

### choice-need

- [ ] Underworld Fusion: picking material 1 of 2 needs 2 picks, then material 2 needs 1

### autopick-off

- [ ] Underworld Fusion with two materials: on (default) the second one is picked by itself; off it is asked (one option)
- [ ] SetAutoPick is accepted at any time and recorded per player

### widow-attack-pair

- [ ] Parasite (front 1) + Avatar (front 2) are the only adjacent pair: targeted; with Parasite red shielded there is no pair, the trigger is not used (Avatar shifting next to the Shark later does not matter)

## 11-rulings-timing.js

11-rulings-timing.js - rulings 2026-11-22, group 1: free Slow abilities (Q19), combat ends then the turn ends (Q21),

### slow-abilities

- [ ] no action point left: the Slow ability Volley is still legal (own turn, empty stack)
- [ ] activating a Slow ability does not spend an action point
- [ ] Slow timing stays: not with an object on the stack
- [ ] a card may still ask for a point: a Slow ability with a spendAP cost spends exactly one
- [ ] ...and cannot be used without one

### combat-ends-turn

- [ ] entering combat and not attacking is legal
- [ ] ending combat does not end the turn: back in the main phase, the turn player keeps priority
- [ ] ...another combat needs another action point
- [ ] ...with one, the player enters a second combat: the action point is spent, new attack counters
- [ ] ...a creature that attacked in an earlier combat attacks again in the next one (its new counter)
- [ ] End turn during combat ends combat, then the turn: the end step window opens
- [ ] passing ends the turn
- [ ] Deep Sea Shark: its combat-end trigger is on the stack
- [ ] declining the second combat: back in the main phase
- [ ] the second combat starts (no action point needed)
- [ ] ...and when it ends the player is back in the main phase

### player-stops

- [ ] only the turn player has the "draw" stop: the opponent gets none, the turn player gets one
- [ ] in a turn-player stop there is no open game state: no combat
- [ ] ...and no Draw
- [ ] ...but Quick spells are legal and Slow spells are not
- [ ] passing closes it
- [ ] both want it: the opponent first
- [ ] ...then the turn player, announced by an event naming the player
- [ ] ...then it closes
- [ ] enter: the opponent’s window is always on
- [ ] ...the turn player’s own enter stop follows when it is on
- [ ] ...and closes
- [ ] end step: the turn player’s stop comes before the turn changes
- [ ] ...then the turn ends
- [ ] a flat stops object (older replays, the tests) means: both players, as the non-turn player only

### trigger-groups

- [ ] pushed in this order: turn player mandatory, other mandatory, turn player optional, other optional
- [ ] only the two mandatory triggers can be ordered: a choice with two arrangements, for their controller
- [ ] ...and the optional trigger is on top whatever the order chosen

## 12-rulings-statuses.js

12-rulings-statuses.js - rulings 2026-11-22, group 2: rule statuses cannot / can (Q8, Q37), statuses on stack objects (Q33),

### rule-statuses

- [ ] everything is allowed by default
- [ ] a cannot status forbids it
- [ ] a later can overrides it
- [ ] a still later cannot wins again; another rule is untouched
- [ ] a removed status is ignored: the can before it applies again
- [ ] the status lines say what the rule is
- [ ] GainLife obeys it: Heal resolves and gains nothing
- [ ] ...and with a later can Heal works again
- [ ] Spirit of the Sand is a cannot-gain-life status on the player (no separate nogain kind)
- [ ] a creature may attack by default
- [ ] cannot attack: the Attack command is refused
- [ ] a later can lets it attack again

### stack-statuses

- [ ] an Attack has an empty statuses list and no bonus field
- [ ] damage added to an Attack is a status on it, with its amount and source
- [ ] the stack object keeps its own log of that status
- [ ] the Attack deals the attacker’s power 3 + the bonus status 4
- [ ] damage denial on a stack object is a status too: Bolt is denied, Zap keeps its HP
- [ ] ...and Zap resolves

### zone-statuses

- [ ] every board zone is an object with its own statuses list
- [ ] there is no separate unusable table any more
- [ ] nothing is unusable or covered at the start
- [ ] Infinity Wall puts an unusable status (with its name) on each of the four zones, and no other zone has one
- [ ] ...the status is kept for good and reads as text
- [ ] King Eye: a cloud status on each of its controller’s other nine zones (read from a state built by hand), none on its own zone or the foe’s
- [ ] the status names its source
- [ ] the clouds follow King Eye when it moves; the old one stays in the list, greyed
- [ ] when King Eye leaves the board every cloud status is removed

### expiry-turns

- [ ] the controller defaults to the card’s controller and the status counts its turns down
- [ ] after Player 1’s turn: self 1 left, foe not counted, any 1 left, the old turnEnd form is gone
- [ ] after Player 2’s turn: the foe one and the any one are gone (reason: expired), the self one is not counted
- [ ] after Player 1’s second turn the self one is gone
- [ ] a rule status on a player that lasts through that player’s next turn only: still on after the other turn, off after its own
- [ ] zones and stack objects count turns too (a zone status for the opponent’s next turn)

### zone-hp

- [ ] Sim.API lists the zone HP effects
- [ ] zone HP is off by default; damaging such a zone does nothing
- [ ] an effect gives the zone HP
- [ ] another effect adds to the SAME bar
- [ ] zone damage lowers the bar and does not touch the card standing there
- [ ] at 0 the contents are exiled (a rule, so even a blue card), the zone is unusable, the bar is gone
- [ ] the events say so, the HP statuses are greyed (zone HP used up) and the unusable status stays
- [ ] an empty zone collapses the same way: unusable, nothing to exile

## 13-rulings-control.js

13-rulings-control.js - rulings 2026-11-22, group 3 and 6: owner vs controller (Q56), effects that pick an Attack ask which one (Q41),

### control

- [ ] Sim.ctl is the controller, else the owner
- [ ] a card under my control can attack on my turn (the controller decides, not the owner)
- [ ] ...and shows in my actions
- [ ] its attack hits the controller’s foe: the owner is not hurt
- [ ] a card that leaves the board goes to its OWNER’s graveyard and control ends
- [ ] triggers follow the controller: the foe’s attack triggers a Hummingbird I control, on the stack under my name

### attack-pick

- [ ] Rage with two Attacks on the stack asks which one
- [ ] the options are labelled with the attacker and its column
- [ ] the chosen Attack gets the bonus status, the other none
- [ ] Cancel Attack with two Attacks asks which one to cancel
- [ ] the chosen Attack is gone, the other stays
- [ ] with ONE Attack nothing is asked (as before)

### self-pick

- [ ] without the flag the spell is not offered (Ambush of the Night does not imply itself)
- [ ] with the flag it is offered too
- [ ] picking itself: the spell ends in the hand, not the graveyard, and the effect asks no more
- [ ] picking another card: it goes to the hand, the spell goes to the graveyard as usual

## 14-rulings-information.js

14-rulings-information.js - rulings 2026-11-22, group 4 and 5: Observations and filtered logs (Q39, Q44), the history cap (Q43), the event array (Q13).

### observe

- [ ] own hand: names and definitions
- [ ] the other player’s hand: opaque stubs only (hidden, owner, zone), the real ids are not in it
- [ ] no name or definition id of the other deck anywhere, and no seed
- [ ] decks are sizes, never lists (nobody knows the order)
- [ ] the same state gives the same Observation
- [ ] the two players’ views differ, and each shows its own hand
- [ ] an Observation is plain data (it survives a JSON round trip)
- [ ] a card revealed to me is known to me, the other hand card is not
- [ ] cards under an enemy cloud are not told: the zone is empty in my Observation and the card is not listed
- [ ] King Eye itself and the clouds (statuses on the zones) are public
- [ ] the owner sees everything
- [ ] an ability from under a cloud appears to come from King Eye; the life paid for it does not name the Archer
- [ ] a pending choice: its options go to the chooser only, the other player learns just who must choose
- [ ] events: a card the viewer sees on the board keeps its id
- [ ] events: a card drawn by the other player is an opaque id

### leaks

- [ ] 5 bot games, both players: no hidden card name, id or ability name in any Observation, bot options, observed step, event or log line

### log-from-observations

- [ ] Narrate.story refuses the full state (it only takes Sim.observeStep)
- [ ] what the Player may know of both commands holds no "Archer", no "Volley", no real id, no zone it stands on
- [ ] ...the public part stays: the life paid as the cost (with the life total) and the stack HP
- [ ] the ability on the stack: opaque id, no ability name or text, its stack HP shown
- [ ] a hidden card damages another hidden card: neither is named, the amount is shown

### history-cap

- [ ] the cap is 200 MB by default
- [ ] ...and a normal game is far below it
- [ ] a command that pushes the history over the cap: the game ends in a draw by the cap
- [ ] afterwards every command is refused
- [ ] a game decided earlier keeps its result (the first decision stands) but still stops

### event-array

- [ ] the events are in causal order: ready, then the hands, then the game starts
- [ ] 300 bot commands: every result is a flat array of plain events, none nested
- [ ] a permanent entering: summoned, THEN its trigger goes on the stack (the view plays them in this order)
- [ ] an attack: declared, then put on the stack

## 15-rulings-sent-to-gy.js

15-rulings-sent-to-gy.js - Q45: "destroy" is only a description of a card being sent from the field to the graveyard; the move records from / to / by.

### sent-to-gy

- [ ] lethal damage is a rule: the move is from the field to the graveyard, by the rules
- [ ] a card sent to the graveyard by an effect (Superbolt’s damage is lethal: still the rule)
- [ ] paying a sacrifice cost is a move by "cost"
- [ ] an effect that sends its own card (Ward) is a move by "effect"
- [ ] a zone that is gone: the rules send its card to the graveyard (even a blue one), exactly the same move, by the rules
- [ ] ...and it is in the graveyard of its owner like any other
- [ ] the log reads it as a move, not as a special event

### sent-to-gy-tokens

- [ ] a token sent from the field: to "gone", by the rules (lethal damage)
- [ ] (the cast itself was legal)

## 16-attack-counters-hp.js

16-attack-counters-hp.js - attack counters, non-lethal and temporary damage, non-player HP targets (hp.js HPKINDS), Vanguard.

### attack-counters

- [ ] combat starts: each creature the turn player controls gets ONE attack counter, the foe’s get none
- [ ] an attack spends the counter (removed, reason "spent")
- [ ] no counter left: it cannot attack again
- [ ] a creature that entered after combat started has no counter: it cannot attack
- [ ] unspent counters end with the combat phase (reason "combat ended")
- [ ] counter status text

### non-player-hp

- [ ] outside combat Vanguard has no counter: the ability is not usable
- [ ] targets: every board card with HP (its own too), a zone with HP; never a player
- [ ] nothing is paid before the target is picked
- [ ] picked: the counter is spent, the ability is on the stack with the pick, the opponent has priority
- [ ] the counter is spent: Vanguard cannot attack now
- [ ] non-lethal: 3 damage takes the 2-HP Archer to -1 and it lives
- [ ] a newer non-lethal damage still holds (-2, alive)
- [ ] normal damage entered afterwards overrides it: the Archer dies
- [ ] a +1 HP status entered after non-lethal damage takes over: -2 HP kills
- [ ] temporary damage expires at the end of the turn (wolf back to 3 HP)
- [ ] a spell on the stack is a target; the Attack is not
- [ ] non-lethal damage still counters a spell (stack HP <= -1)
- [ ] a zone bar taken to -1 by non-lethal damage holds; normal damage afterwards uses it up
- [ ] a card under a cloud is targeted through its cloud (zone ref); a red-shielded card is not a target
- [ ] the cloud passes the damage down to the card beneath
- [ ] a target that became illegal fizzles the ability
- [ ] an illegal pick is rejected
- [ ] a registered HPKINDS entry is targetable and takes the damage

## 17-keywords-derived-text.js

17-keywords-derived-text.js - keyworded abilities are ordinary abilities (Avatar disables them), card text derived from the ability data

### keywords-are-abilities

- [ ] Retaliate is a keyworded TRIGGER of the card, Flash a keyworded passive (op Keyword); no ad-hoc def flags
- [ ] ...and their text is derived like any ability
- [ ] Sim.hasKw reads the effective ability set
- [ ] control: a plain creature hitting Shieldguard is retaliated (5 damage, the 3/3 Wolf dies)
- [ ] Avatar of Rabies takes Shieldguard’s abilities away, keywords included: it loses Retaliate (the damage and the rider are one event, so this hit is not retaliated)
- [ ] Flash is read the same way (a hand card keeps its printed abilities)

### derived-text

- [ ] card text is translated from the ability data (Yu-Gi-Oh: Condition: cost; effect)
- [ ] the card data holds no written text (overrideText / useOverrideText moved to cardDescription.json)
- [ ] translate(abilities[]) is the card text of an ability-only card (after its action point cost)
- [ ] the generated text states the action point cost of playing the card: creatures and Slow spells cost 1, Quick spells, Flash, tokens and extra deck cards nothing
- [ ] King Eye shows its generated text by default too
- [ ] ...and the machine text is still there (Translate.translateOne)
- [ ] a spell is translated too: targeting before ";"
- [ ] Avatar’s rider names the card
- [ ] every ability of every card has a readable text (no undefined / NaN)

### draw-count

- [ ] L4 bug fix: a card that draws (Hummingbird) counts for "cards drawn this game"
- [ ] ...Quick Intuition’s draws count
- [ ] ...and Deep Sea Shark’s 5 cards count for the opponent

### widow-cost

- [ ] Widow Maker: the targeting is written before ";" (part of the cost)
- [ ] ...the trigger is on the stack WITH its pick before anything resolves

## 18-draw-phase-options.js

18-draw-phase-options.js - the draw phase (start -> draw -> main -> combat (optional) -> main or end), the game options of the start dialog

### draw-phase

- [ ] the first turn has a draw phase: 5 + 1 cards for the turn player, 5 for the other, then the main phase
- [ ] next turn: start, then the draw phase draws the top card of the new turn player, then the main phase
- [ ] entering combat: the combat phase
- [ ] ending combat: back in the main phase
- [ ] End turn: the end phase
- [ ] (a creature was on the board)
- [ ] events: the turn changes, then the draw phase and its card
- [ ] with the "cards drawn" stop on, the draw phase opens it for the other player
- [ ] the draw phase waits for the turn start: its stop is open, nothing drawn yet
- [ ] ...the turn player cannot end the turn before the draw phase
- [ ] ...after the stop the draw phase comes

### game-options

- [ ] opening hand 3, draw phase 2, life 30
- [ ] the Draw action draws 4
- [ ] the names are part of the state
- [ ] the logs use them
- [ ] draw phase 0 (older replays): no card, no event
- [ ] defaults: 5 cards, 1 per draw phase, 2 per Draw action, 20 life
- [ ] bad values are clamped or ignored (life 0 is allowed)

### set-stop

- [ ] a stop can be set during deck building (no stops before: they are created)
- [ ] the Player’s new stop opens on the opponent’s turn start
- [ ] ...it can be turned off at any time, even without priority
- [ ] ...the open window stays open
- [ ] turned off: no window on the next opponent turn start
- [ ] an unknown player is refused

### deck-reveal

- [ ] L4 looked at the top card of the opponent’s deck: it is revealed to the Player while it stays there
- [ ] ...its status says so
- [ ] ...the Player’s Observation knows that deck position
- [ ] ...the owner’s does not
- [ ] drawn by its owner: it left the deck, the status ended

### draw-count

- [ ] L4 bug fix: a card that draws (Hummingbird) counts for "cards drawn this game"
- [ ] ...Quick Intuition’s draws count
- [ ] ...and Deep Sea Shark’s 5 cards count for the opponent

### draw-l4-threshold

- [ ] L4 is off at 8/7 and 7/8, on at 8/8
- [ ] its text says both players, the count needed and that the opening hand does not count

### draw-lint

- [ ] deck.shift / CardDrawn in js/sim only inside drawCards (and the whitelisted Mill, log label)

## 19-life-zero-main-stops.js

19-life-zero-main-stops.js - life 0 is alive (paying life down to 0, starting life 0), the "main phase started" / "main phase ended" stops,

### life-zero

- [ ] Volley with 1 life: the 1-life cost is paid, life 0, the game goes on
- [ ] starting life 0: both players at 0 and alive
- [ ] a negative starting life becomes 0

### main-stops

- [ ] own turn, own mainStart off: no window after the draw phase
- [ ] End turn in the main phase: the turn player’s own "main ended" stop opens first, the turn has not ended
- [ ] ...passing it runs the End turn: the end step window opens for the opponent
- [ ] opponent’s turn: after the draw phase the "main phase started" stop opens for the Player
- [ ] Combat pressed: "main phase ended" opens first; no combat yet, no action point spent
- [ ] ...while it is open the turn player cannot press Combat again
- [ ] ...the Player passes: combat starts and the action point is spent
- [ ] combat ended: back in the main phase, "main phase started" opens again
- [ ] End turn: "main phase ended" first
- [ ] ...then the end step
- [ ] without stops nothing waits: combat starts at once

## 20-side-view-3d.js

20-side-view-3d.js - the 3D side view logic (Anim3DLogic): board layout, camera config, character / animation config,

### 3d-board-layout

- [ ] default zone is 2 x 2 m
- [ ] front and back row of a player: 1 m between the zones
- [ ] the two front rows: 4 m between the zones
- [ ] the board is symmetric round its centre
- [ ] columns: 2 m zones, 0.5 m apart
- [ ] side zones are point-symmetric and outside the columns
- [ ] the layout follows the config (nothing hardcoded)
- [ ] bad values fall back / clamp
- [ ] models are shown for creatures by default

### 3d-camera-config

- [ ] position, target, fov, near, far come from the config
- [ ] a bad value falls back / clamps
- [ ] the Opponent seat is the Player seat turned half way round
- [ ] a narrow screen moves the camera back along its view line
- [ ] rotationDeg replaces the target (looking straight down)
- [ ] the hand spreads evenly and stays inside the view width
- [ ] an empty hand has no positions

### 3d-character-config

- [ ] animation ids must be unique within a character
- [ ] camera animation ids must be unique within an entry
- [ ] an unknown category is reported
- [ ] an entry without an id is reported
- [ ] a transition to an unknown id is reported
- [ ] a card mapped to an unknown character is reported and dropped
- [ ] the eight categories always exist
- [ ] model settings
- [ ] loop defaults: idle repeats, attack once, die holds, explicit pingpong kept
- [ ] speed = entry speed x character speed
- [ ] a one-shot goes back to idle
- [ ] the interpolation of the character is the default of its transitions
- [ ] a transition keeps its own interpolation
- [ ] finishing_attack without entries uses the attack entries
- [ ] a category with no entries is empty (procedural animation)
- [ ] the card map and the default
- [ ] no config at all: the placeholder for everyone, no errors
- [ ] the placeholder has no model file (cube)

### 3d-random-pick

- [ ] several choices: never the same twice in a row, every one comes up
- [ ] one choice: it repeats
- [ ] nothing to pick: null
- [ ] the pick is random (not always the first other one)

### 3d-transitions

- [ ] A -> B is found
- [ ] B -> A is not (transitions are directional)
- [ ] no transition between unrelated ids
- [ ] camera transitions are their own list, also directional

### 3d-cues

- [ ] an attack that destroys the creature it hits is NOT a finishing attack (only one that decides the game)
- [ ] the creature hit gets hit
- [ ] then it dies: it went to the graveyard
- [ ] a hit that does not kill is a normal attack
- [ ] a strike back that kills the attacker (the creature hit survives) is a normal attack
- [ ] an empty column: the player is hit, not lethal at 16
- [ ] a hit that takes the player below 0 and decides the game is a finishing attack
- [ ] a hit that leaves the player at 0 (alive) is a normal attack
- [ ] no hit at all: no cue
- [ ] leaving for the hand / exile / deck is not a death
- [ ] a token that ceased to exist dies

### 3d-shipped-config

- [ ] config/characters.json has no errors
- [ ] config/board3d.json loads (its values are yours to change; the defaults are tested by 3d-board-config)
- [ ] config/camera3d.json loads
- [ ] camera transitions name camera animations that exist

## 21-second-combat-hand-scroll.js

21-second-combat-hand-scroll.js - Shark's second combat with the stops on, the "attacking" animation category, the hand scroll spread,

### second-combat-stops

- [ ] combat ended: Shark trigger on the stack, the combat-ended window open
- [ ] the trigger asks for its mode
- [ ] second combat: opponent drew 5, attack phase on, the turn order shows combat, the old combat-ended window is closed
- [ ] ...the turn player has priority in the second combat
- [ ] ...and the Wolf can attack again

### 3d-attacking-category

- [ ] "attacking" is an animation category
- [ ] ...it loops until the attack resolves or is gone
- [ ] ...a character may give clips for it

### 3d-hand-scroll

- [ ] a hand that fits: centred, normal spacing, no scroll
- [ ] a bigger hand squeezes up to the minimum spacing
- [ ] a huge hand keeps the minimum spacing and can scroll
- [ ] ...scrolled to the start: the first card at the left edge
- [ ] ...scrolled to the end (clamped): the last card at the right edge
- [ ] ...scrolling never goes below 0
- [ ] one card / no card

### 3d-board-config

- [ ] defaults: 2 x 2 m zones, 1 m between rows, 4 m between the front rows
- [ ] side view sword defaults
- [ ] the sword settings follow the config
- [ ] bad sword values fall back to the defaults
- [ ] config/board3d.json loads (its values are yours to change)

## 22-retaliate-text-stops-cameras.js

22-retaliate-text-stops-cameras.js - Retaliate is a keyworded TRIGGER (stack, priority, responses), generated card text with Stack HP + the

### retaliate-keyword

- [ ] Shieldguard: Retaliate is a TRIGGER in the card data (on damaged, combat or effect damage), not a passive or a def flag
- [ ] the Attack hit Shieldguard: its Retaliate trigger is ON THE STACK (one ability object from Shieldguard), the attacker is untouched so far
- [ ] ...it carries the damage it saw (source = the attacker, power 5), read when it resolves
- [ ] ...and a player holds priority on it (normal priority: the stack waits for two passes)
- [ ] both players pass: it resolves through the normal resolution (token resolves) and deals 5 retaliate damage to the Wolf
- [ ] Retaliate can be RESPONDED to: Bolt is played on top of it
- [ ] ...Bolt resolves first (LIFO), the Retaliate trigger is countered (HP 1 - 3 = -2): the Wolf takes nothing
- [ ] Superbolt (20 effect damage) kills Shieldguard, its Retaliate still triggers (Q24) and waits on the stack
- [ ] ...resolves: the spell’s controller takes Shieldguard’s last power (5)
- [ ] Shieldguard vs Shieldguard: one Retaliate (the defender’s); its damage (type retaliate) does not trigger the attacker’s
- [ ] a test creature with Fx.retaliate() triggers the same way (no Shieldguard-specific code)
- [ ] regression guard: no special case is left in the damage code (a passive "retaliate" keyword does nothing)
- [ ] the log: "Shieldguard triggers: Retaliate (...)" with its Stack HP

### strike-back

- [ ] option OFF (the default rules): the attacker takes nothing back
- [ ] ...and the option is not in the rules at all
- [ ] option ON: the game rules carry it
- [ ] a creature attacks a creature: the defender (4 power) deals 4 combat damage back to the attacker (3/3 Wolf dies)
- [ ] ...it is combat damage FROM the defender, marked as strike back (not attack damage of the attacker)
- [ ] the damage equals the DEFENDER’s power (Soldier 2 -> Wolf takes 2)
- [ ] a creature attacking the PLAYER (empty column): no strike back
- [ ] no trample: 6 strike-back damage kills the 2/3 Soldier and nothing passes on (the Barrier behind it, the Player)
- [ ] a non-creature hit by the attack (an enchantment) does not strike back
- [ ] Shieldguard is attacked: the rule’s strike back is applied at once (5 to the Giant), THEN its Retaliate goes on the stack
- [ ] ...the strike back did not replace or merge the trigger: it waits for priority like any trigger
- [ ] ...Retaliate resolves: the attacker received BOTH retaliations (5 strike back + 5 Retaliate = 10 > 8 HP: the Giant dies)
- [ ] ...the Retaliate after the strike back is still answerable (Bolt counters it: only the 5 strike back stays)
- [ ] option OFF: Shieldguard gives only its Retaliate (on the stack, nothing dealt yet)

### stops-removable

- [ ] defaults: on the opponent’s turn "permanent entered" and "end step" are on (Sim.stopOn), other stops off
- [ ] SetStop turns the opponent’s end step stop OFF (it used to be forced on)
- [ ] end step stop off: End turn ends the turn at once (no window that nobody can answer), the next turn starts
- [ ] ...the end step still happens (EndStepEntered, then TurnChanged)
- [ ] the other stops keep working: the turn player’s own end step stop still opens a window (for the Player only)
- [ ] ...passing it ends the turn
- [ ] "permanent entered" off: a permanent enters with no response window, the turn player keeps priority
- [ ] turned back on, the window opens again (the opponent answers first)
- [ ] priority on the stack is untouched by the stop (the Attack still waits for both passes)
- [ ] ending the turn during combat with the stop off: combat ends, then the turn (once nothing is pending)

### stops-copies

- [ ] a flat stop list (the default for real games) gives each player their OWN copy: one player’s change never moves the other’s

### choice-picks

- [ ] step 1 (GY to hand): the GY cards are not clicked where they stand (a list)
- [ ] step 2 (hand into play): the Sim exposes the legal cards: every creature / enchantment of the hand, nothing else
- [ ] ...the same list Choose validates (cards + buttons = the options)
- [ ] ...the other player gets nothing (it is not their choice)
- [ ] while the choice is pending nothing else is usable: canPlay / canActivate refuse like dispatch (so only the picks are highlighted)
- [ ] a card that is not highlighted is refused (the spell in hand)
- [ ] a highlighted card is accepted

### choice-how

- [ ] Parasite under an enemy King Eye: the covered Knight is never click or list (its zone is the pick); every click is a visible card
- [ ] ...the other player gets nothing to answer
- [ ] a dry-run choice can be classified too (the view passes it): the same answer for the same choice

### choice-how-invariant

- [ ] bot games: at every choice, Choose accepts exactly the options in the how groups

### king-eye-log

- [ ] a card played under the cloud: the other player’s log names neither the card nor the zone it entered
- [ ] ...the owner’s log tells both
- [ ] observed events follow the same rule: no zone for the other player, the zone for the owner
- [ ] its ability: the other player’s log hides the ability’s name (no "Volley") and its source (it comes from King Eye)
- [ ] ...public information stays: the action, the life paid as the cost, the stack HP
- [ ] ...the owner sees the name
- [ ] a covered card killed in one command: the damage line says "a card", only its move to the GY names it
- [ ] ...the observed events too: the hit carries a one-off id, not the id the card has once in the GY
- [ ] control: with no King Eye the same play is public (card and zone)

### generated-text

- [ ] the descriptions database is loaded (js/content/cardDescription.json)
- [ ] every database entry names a real card by id, with its name, and only parts that card has
- [ ] the generated text of EVERY stack ability (triggers, activated abilities, spells) states its Stack HP from the data
- [ ] Retaliate reads as its keyword with its reminder and HP
- [ ] generated by default: textParts = the generated texts (o.text)
- [ ] Written: the original description from the database (Archer, King Eye), marked as written
- [ ] ...a part with no written text shows its generated text (Shieldguard’s Retaliate)
- [ ] switching never changes the card data (DEFS identical before / after, def.text still generated)
- [ ] the card data holds no written text any more (one place: the database)
- [ ] accuracy: Creeping Parasite lists all six modes with their unlock counts (no mode dropped)
- [ ] accuracy: Deep Sea Shark’s modes come from their effects (pay 3 life, skip a combat; or nothing)

### camera-config

- [ ] camera config defaults = the old hard-coded values (top height 60, side camera (3, 29, 22), fov 45)
- [ ] a wrong value takes its default, zoomMax never below zoomMin
- [ ] the Opponent seat = the same camera turned half way round
- [ ] config/camera.json is complete (every value read from the file, none falls back)
- [ ] assets/3dModels/cards/index.json: a script model and a GLB model resolve, a missing file is still a gltf entry (the preview falls back)
- [ ] every model entry names a real card
- [ ] card model entries: no entry = none; byConvention = <id>.glb; unknown type / script without builder = none, with the reason
- [ ] the selection clip: the entry’s "select", else a clip named like select, else none (procedural)

## 23-animation-templates.js

23-animation-templates.js - the animation templates (assets/templates/sample-card/, Docs/animationGuide.md) are valid as shipped.

### anim-templates

- [ ] character.json: no config error
- [ ] ...its clips come from the model (clip names, no file), the attack has both camera animations
- [ ] camera_push.json is a "tpw-camera" file with sorted keys (t, position, target)
- [ ] card-model.json: the GLB entry and the script entry resolve
- [ ] card-model-template.js registers the builder named in the entry
- [ ] sample-card.glb holds the clips Idle, Select, Attack
- [ ] camera_orbit.glb holds a camera node and its animation

## 24-avatars.js

24-avatars.js - player avatars. The shipped character / outfit / stat configs, selection (six characters, outfits, defaults,

### avatar-catalog

- [ ] config/avatars.json + config/stats.json: no config error
- [ ] six characters, named exactly as written, in this order
- [ ] the stats are the player stats of Docs/RULES.md, in order, each with an icon
- [ ] every character: a unique id, at least one outfit, a default outfit that exists, an animation set
- [ ] every outfit: a value for every stat (from the config), flavor text, an abilities list (empty for now)
- [ ] outfits differ: within a character, no two outfits have the same stats and look (meshes / materials)
- [ ] each character has its own placeholder (proportions, shapes and colours differ)
- [ ] no character has a GLB yet: the placeholder humanoid (model null)
- [ ] ...and the valid characters still load
- [ ] a broken config: duplicate ids, unknown stat, missing default outfit / animation set, no outfit, unknown category are all reported

### avatar-selection

- [ ] > goes through all six characters (default outfit each time)
- [ ] ...and wraps to the first
- [ ] < from the first goes to the last
- [ ] an outfit switch changes the outfit, its stats and its text, never the character
- [ ] outfits wrap both ways
- [ ] the stats shown are the outfit config values, in the stats.json order
- [ ] the resolved model and animations follow the selection (outfit materials and meshes travel with it)
- [ ] an unknown outfit is not valid
- [ ] an unknown character is not valid
- [ ] another character’s outfit is not valid
- [ ] fix: a bad outfit becomes the character’s default
- [ ] fix: an unknown character becomes the seat default (opponent: the second character)
- [ ] the bot never takes the player’s character (200 draws), always with a valid outfit
- [ ] what a duel records: ids only, junk dropped
- [ ] the icon follows character and outfit (label, outfit colours, title); no PNG yet: a generated one

### avatar-animations

- [ ] the avatar categories
- [ ] loop / one-shot: idle and idle_wounded loop; enter and playing_card play once and go back to idle; dies is held
- [ ] an overlay keeps its weight; a built-in clip is named by "procedural"
- [ ] random pick, never the same playing_card twice in a row when there is a choice
- [ ] transitions are directional (idle -> card, not card -> idle)
- [ ] a card category (attack) is unknown for an avatar; ids are unique per character
- [ ] every shipped character has all five categories, each an array of uniquely named animations
- [ ] no shipped animation names a file yet: each plays its built-in clip (the placeholder fallback)

### avatar-life-state

- [ ] starting life 20: 20 / 10 normal, 9 / 1 / 0 wounded (below half), -1 dead
- [ ] starting life 7 (half = 3.5): 4 normal, 3 wounded
- [ ] a duel started at 30 life: maxLife 30, 14 is wounded, 15 is not
- [ ] back up to half or more: normal again
- [ ] starting life 0: never wounded, -1 dead

### avatar-duel

- [ ] the duel records the avatars (state.avatars)
- [ ] no avatars given (old replays, tests): null seats
- [ ] only plain ids are kept
- [ ] both players see them (public)
- [ ] a snapshot (undo) keeps them
- [ ] a spell from the hand: one CardPlayed event {iid, player}
- [ ] ...the Player’s avatar plays playing_card, the Opponent’s nothing
- [ ] a creature from the hand: CardPlayed too
- [ ] other commands: no CardPlayed
- [ ] a refused PlayCard: no event at all
- [ ] the observed event hides nothing new (the iid is aliased like every other event)
- [ ] determinism with avatars

### avatar-placement

- [ ] the Player’s avatar stands behind the Player’s back row (z beyond its far edge), the Opponent’s mirrored
- [ ] the offset along the row is mirrored, the scale is the configured one
- [ ] they face each other (half a turn apart)
- [ ] shipped: centred behind the board, at least 1 m behind it

### avatar-hand-drag

- [ ] defaults: the own hand can be dragged, centre within 30% of the visible width
- [ ] limits are clamped to +-0.49 (the hand’s centre stays on screen: it never disappears)
- [ ] the range always includes 0 (the default position)
- [ ] switched off by config
- [ ] shipped camera3d.json: on, a range on both sides

### avatar-no-hardcoded-characters

- [ ] the selection scene and the avatar code name no character (everything comes from config/avatars.json)
- [ ] index.html loads the avatar scripts in order (logic, catalog, models, icons, view) and the selection scene
- [ ] the life bar rows hold the avatar icon INSIDE them (one click area, no handler of its own)

## 25-hand-drag-status-preview.js

25-hand-drag-status-preview.js - the opponent's hand drags like the own one (its own offset), the landscape status line moves up into the

### hand-drag-both

- [ ] defaults: the opponent hand drags like the own one
- [ ] each hand keeps its own offset (two Settings keys)
- [ ] the own key is unchanged (stored offsets are kept)
- [ ] clamped to the range
- [ ] a stored value that is not a number = the default position
- [ ] switched off by config, own hand unaffected
- [ ] shipped camera3d.json: the opponent hand drags, a range on both sides
- [ ] shipped: the opponent hand sits higher than before (y > 1.0)
- [ ] shipped: its centre stays in the top quarter, on screen
- [ ] view3d: the grab works on either hand zone (grabRole), offsets per role

### status-slot

- [ ] a narrow gap: no slot (the status line stays under the buttons)
- [ ] a wide gap: centred between the row and the buttons
- [ ] it never touches either side
- [ ] a very wide gap: the line stays readable (<= 520 px)
- [ ] buttons over the row (phone on its side): no slot
- [ ] css: body.statusTop moves the status line to the top

### stops-toggle

- [ ] a "Stops" button among the bottom buttons, portrait only
- [ ] landscape hides that button
- [ ] portrait folds the stops when hidden
- [ ] the choice is kept (Settings stopsPortrait), hidden by default

### anim3d-preview-ids

- [ ] a bare id is a card (old links keep working)
- [ ] the default cube
- [ ] an avatar with its outfit
- [ ] an avatar alone = its default outfit
- [ ] nothing = nothing
- [ ] round trip card
- [ ] round trip char
- [ ] round trip avatar

### anim3d-preview-animations

- [ ] the default cube: every category, each built-in
- [ ] labelled built-in
- [ ] parse: a category
- [ ] parse: one entry
- [ ] parse: a clip of a card model
- [ ] card model: the selection, then its clips
- [ ] a character with two idles: "idle (random)" and each of them
- [ ] Bot: its five avatar categories, the overlay marked
- [ ] Epsy: its five avatar categories, the overlay marked
- [ ] Urines: its five avatar categories, the overlay marked
- [ ] 8 by 12: its five avatar categories, the overlay marked
- [ ] Furiona: its five avatar categories, the overlay marked
- [ ] Finna Emily: its five avatar categories, the overlay marked
- [ ] anim3d.html loads the character controller and the avatar scripts, and has the Animation list

## 26-golden-replays.js

26-golden-replays.js - recorded bot-vs-bot games (tests/golden/replays.json): seed, options, both decks, the commands, a hash of

### golden-replays

- [ ] 12 recorded games, most of them decided
- [ ] every recorded game replays identically (events, final state, bot choices)

### golden-priority

- [ ] one priority record per recorded game
- [ ] priority, passes and respond after every recorded command are unchanged

## 27-bot-match-debuglog.js

27-bot-match-debuglog.js - Bot vs Bot matches (js/game/bot-match.js) and the debug log (js/log/debuglog.js).

### bot-match

- [ ] the bot list offers the random bot, with a name and a note
- [ ] a match record: replay format, kind botbot, seed and bots kept
- [ ] the seats are named after their bots
- [ ] a match ends: decided, or stopped with a reason
- [ ] the same seed plays exactly the same match
- [ ] another seed plays another match
- [ ] the input record is not changed
- [ ] every recorded command replays, to the same final state
- [ ] most matches are decided
- [ ] tracing does not change the match
- [ ] one bot decision per command
- [ ] each decision ends with the chosen command, every earlier try was refused
- [ ] a decision names its seat and bot
- [ ] the game options are used (starting HP 7, strike back)
- [ ] the bot seeds differ per seat and follow the seed

### debuglog

- [ ] a record builds one entry per command, with nothing refused
- [ ] a Bot vs Bot record gets its bot decisions back
- [ ] the first entry shows the state before it
- [ ] the context line names the stage, who acts and the piles
- [ ] damage to a player shows in what changed
- [ ] a Draw shows hand and deck changes and the spent action point
- [ ] the decisive command shows the result
- [ ] every event type the bots caused has a sentence
- [ ] many event types were seen
- [ ] every Sim event type has a sentence in the debug log
- [ ] cards show as Name#iid[P1/P2]
- [ ] a command shows its cards by name
- [ ] the text export starts with the match header
- [ ] the text export lists the opening hands and decks (#0)
- [ ] the text export has one block per command
- [ ] the JSON export holds the record and every entry
- [ ] the running game log is used when it covers the record
- [ ] a partial log is not used: the record is replayed
- [ ] a Vs Self record: no bot decisions, sender player
- [ ] a command the game refuses stops the log, with the reason

## 28-turn-order.js

28-turn-order.js - the turn order race (Docs/RULES.md "Turn order"): Distance / Speed / Acceleration decide who takes each turn.

### turn-order

- [ ] no race (no avatars): the state has no race field, turns alternate
- [ ] ...and the projection alternates too
- [ ] a race with a missing value is dropped (turns alternate)
- [ ] the farthest ahead takes the first turn (priority and its action point too)
- [ ] the other player advances: Distance += Speed, Speed += Acceleration
- [ ] RaceAdvanced is logged
- [ ] no coin toss without a tie
- [ ] the rules example: D10 S3 A2 -> D13 S5
- [ ] a tie at the start is a coin toss: its winner takes the turn
- [ ] ...both players win some tosses (20 seeds)
- [ ] ...and the same seed gives the same toss (replays)
- [ ] overtaking grants the next turn; streaks are possible
- [ ] ...the turn number still counts every turn
- [ ] ...the streaking player gains a point every turn
- [ ] a tie later goes to the player who did not have the last turn
- [ ] a Distance tie goes to the greater Speed (no coin toss)
- [ ] ...a Speed tie too goes to the greater Acceleration
- [ ] a later tie breaks on Speed before the last-turn rule
- [ ] the projection lists the current turn first, with its number
- [ ] ...and the real game follows it turn by turn
- [ ] ...the projection does not change the race
- [ ] a speed change recomputes the projection
- [ ] ...Sim.raceOf folds the status (base speed stays 1)
- [ ] ...and the turns follow the new projection
- [ ] the race is public (observe)
- [ ] a `set` race status replaces the value
- [ ] AvatarLogic.raceOf: each seat's outfit stats as the Sim's race
- [ ] ...null when a seat has no avatar or a value is missing

## 29-priority-machine.js

29-priority-machine.js - the priority side as one state machine (js/sim/priority.js): who holds priority (s.priority), the pass

### priority-write-guard

- [ ] no file but js/sim/priority.js assigns priority, passes or respond

### priority-strict

- [ ] an idle game: the situation is idle
- [ ] passing on an empty stack throws
- [ ] passing a window that is not open throws
- [ ] ...and nothing changed
- [ ] an unknown transition throws

### priority-rules

- [ ] a spell on the stack: the other player answers first, the pass count is 0
- [ ] one pass: priority goes over, nothing resolves
- [ ] a push resets the count
- [ ] two passes in a row resolve the top object only, priority back to the turn player
- [ ] enter trigger on the stack and the enter window open: the non-turn player has priority
- [ ] the trigger resolves inside the window: priority back to the window holder (the non-turn player)
- [ ] with every stop on, the stack-emptied stop does not replace the open enter window
- [ ] Q49: the foe passed, the turn player gets their own enter stop
- [ ] a spell in the window: the other player answers first
- [ ] ...it resolves: priority back to the window holder (the turn player)
- [ ] ...then the window closes
- [ ] nobody wants the end step stop: the same command ends the turn, no window
- [ ] Combat in the main phase first opens the main-ended window
- [ ] ...the foe passes: it closes, then combat starts once (one action point)
- [ ] ...when the deferred press became illegal: DeferredCommandFailed, no combat

### priority-extra-combat

- [ ] extraCombat closes the combat-ended window
- [ ] ...and leaves any other window alone

### priority-shark

- [ ] second combat from main: the combat-ended window was open, the second combat closes it
- [ ] ...ResponseWindowClosed right after the 5 draws, before the new attack counters
- [ ] second combat from ending: the combat-ended window was open, the second combat closes it
- [ ] ...ResponseWindowClosed right after the 5 draws, before the new attack counters

## 30-duplicate.js

30-duplicate.js - the Duplicate keyword (permanent mode) and Shield Army.

### duplicate-text

- [ ] Shield Army is a 0/10 creature
- [ ] Duplicate 2 is a keyworded trigger whose Stack HP is the card HP
- [ ] Its text names the keyword and the count
- [ ] The token copy is Shield Army without Duplicate

### duplicate-play

- [ ] Duplicate goes on the stack with 10 HP
- [ ] The controller picks a free zone of their front row
- [ ] Then the second copy, among the zones still free
- [ ] Two token copies entered where picked
- [ ] The copies have no Duplicate: nothing more on the stack, no choice
- [ ] One free zone: one token, placed by itself
- [ ] No free zone: no token

### duplicate-any-entry

- [ ] Put into play by an effect: Duplicate still makes its copy

## 31-secrets.js

31-secrets.js - the secret mechanic (js/sim/secrets.js) and Zapping Ground (spec: claude/SPEC_secret_cards.md).

### secret-text

- [ ] No card names anything the Sim lacks (Sim.loadErrors: main.js warns when the browser mixed old and new files)
- [ ] Zapping Ground is a 6 HP enchantment
- [ ] It arms a zone when it enters and at the start of your turn (Stack HP 1, secret zone target)
- [ ] The trap text
- [ ] The trigger text says it is secret and quotes the trap

### secret-place

- [ ] The enter trigger asks its controller for a secret zone
- [ ] Options: every empty usable zone (not its own, the Soldier or the unusable one)
- [ ] The other player sees a secret pick, no options, no labels
- [ ] It goes on the stack with 1 HP, its pick is the zone
- [ ] The other player does not see the pick
- [ ] Its controller does
- [ ] The observed Choose hides the zone from the other player
- [ ] The other player’s log says a zone was secretly targeted, never which
- [ ] The zone has the trap, placed by Player
- [ ] The secret record
- [ ] The other player sees no trap status on the zone
- [ ] Its placer does
- [ ] The other player knows the secret and its candidates, not its zone
- [ ] Its placer knows the zone

### secret-trigger

- [ ] SecretPlaced: no slot for the other player, the slot for its placer
- [ ] The other player’s log: a secret with its candidate count, no zone
- [ ] No Zapping trigger on the other player’s turn start
- [ ] A card entering another zone triggers nothing
- [ ] That zone is no longer a candidate
- [ ] A card entering the trapped zone: the trap goes on the stack (HP 2), controlled by its placer, targeting that card
- [ ] Its cost is paid: the status is consumed
- [ ] The secret is revealed
- [ ] It resolves: 1 damage to the Soldier, from Zapping Ground

### secret-entries

- [ ] A shift into the zone triggers the trap
- [ ] Zapping Ground left: the trap stays
- [ ] A Duplicate token entering the zone triggers it; the trap still deals its damage

### secret-turnstart-cloud

- [ ] At the start of its controller’s turn it asks again
- [ ] A zone already trapped can be picked again
- [ ] A covered zone with a card under it is an option
- [ ] The King Eye zone is not (seen, filled)
- [ ] Filled at resolution: it fizzles, no trap, no secret

## 32-secret-twin.js

32-secret-twin.js - card secrets, grants (a status that adds an ability) and Duplicate's spell mode (spec: claude/SPEC_secret_cards.md).

### twin-text

- [ ] Secret Twin is a Slow spell with Stack HP 1 and costs no action point
- [ ] Its text shows no action point cost
- [ ] Its text: reveal your hand (a cost), the opponent secretly selects, it gains Duplicate
- [ ] A spell with a gained Duplicate: a cast trigger on the stack whose Stack HP is the spell HP
- [ ] A permanent with a gained Duplicate: the enter trigger, its copy without it

### twin-cast

- [ ] It can be cast with no action point left, and spends none
- [ ] The cost reveals every other card of the hand to the opponent
- [ ] A HandRevealed event names them
- [ ] On resolution the opponent secretly selects one of the revealed cards
- [ ] The caster sees a secret pick, no options
- [ ] Heal secretly gains Duplicate (a grant status that stays when it changes zones)
- [ ] The caster never sees the status
- [ ] The caster knows a secret and its candidates, never the card
- [ ] The picker knows the card
- [ ] The caster’s SecretPlaced has no card
- [ ] The caster’s log: a card was secretly selected, never which
- [ ] The Twin went to the graveyard

### twin-spell

- [ ] Duplicate triggers when the spell is put on the stack, with the spell’s HP
- [ ] The secret is revealed
- [ ] Once revealed the caster sees the status
- [ ] A token copy goes on the stack above the spell, same targets and HP
- [ ] Both resolve: twice the damage
- [ ] The copy ceases to exist: only the spell is in the graveyard

### twin-narrow

- [ ] A candidate played without Duplicate triggering is ruled out
- [ ] The permanent: Duplicate triggers when it enters, Stack HP = its HP
- [ ] A token copy entered, without Duplicate
- [ ] The grant stayed on the card when it entered the board

## 33-betrayal.js

33-betrayal.js - Unexpected Betrayal (spec: claude/SPEC_secret_cards.md, "Betrayal control switch").

### betrayal-text

- [ ] Unexpected Betrayal is a Slow spell with Stack HP 1
- [ ] Its text: reveal the opponent’s hand, secretly select, the passive
- [ ] The gained passive is not on the stack: a Betray passive with its text

### betrayal-cast

- [ ] The opponent’s hand is revealed to the caster
- [ ] The caster secretly selects one of those cards
- [ ] The owner’s SecretPlaced has no card
- [ ] The owner never sees the status
- [ ] The owner knows a secret on one of 3 cards

### betrayal-spell

- [ ] Its owner plays it; it goes on the stack under the thief’s control
- [ ] The switch is a passive (nothing more on the stack) and reveals the secret
- [ ] The thief gets priority first
- [ ] It resolves for the thief: the owner takes the damage
- [ ] It goes to its owner’s graveyard

### betrayal-permanent

- [ ] Its owner pays (an action point) and picks a zone of their own
- [ ] Before it enters, the thief picks a free zone of their front row
- [ ] It enters there under the thief’s control, still the owner’s card
- [ ] The owner’s zone stays empty
- [ ] No free zone on the thief’s side: it goes to its owner’s graveyard

### betrayal-narrow

- [ ] A candidate played without switching is ruled out
- [ ] It stayed under its owner’s control

## 34-double-summon.js

34-double-summon.js - Double Summon (spec: claude/SPEC_secret_cards.md, card 4 and "Betrayal control switch").

### double-summon-text

- [ ] Double Summon is a Slow spell, Stack HP 1, 1 AP
- [ ] Its cost: pay 3 life
- [ ] Its text: pay 3 life; the player who played it puts 2 creatures or enchantments from their hand into play

### double-summon-basic

- [ ] Played: 1 action point and 3 life, paid at once
- [ ] On resolution its player picks among the creatures/enchantments of their hand, no Done
- [ ] Both enter the board under their owner’s control
- [ ] Then it goes to the graveyard

### double-summon-fewer

- [ ] One creature in hand: it alone enters
- [ ] None: nothing to choose, it resolves
- [ ] 2 life: it cannot be played
- [ ] 3 life: paying down to 0 is fine

### double-summon-duplicate

- [ ] Entering by Double Summon is entering: Duplicate 2 makes two token copies

### double-summon-granted-token

- [ ] Its copies entered and their triggers resolved without error

### double-summon-stolen

- [ ] Its owner plays it and pays the life; it goes on the stack under the thief’s control
- [ ] The thief picks among the owner’s hand
- [ ] Revealed cards are clicked, the others listed
- [ ] They enter the owner’s board under the owner’s control
- [ ] Soldier stays in the hand; no new card became revealed
- [ ] The spell went to its owner’s graveyard

### double-summon-betray-candidate

- [ ] Double Summon itself (played) is ruled out, the two cards it put into play are not

### double-summon-l4

- [ ] The declare list has card names only: no gained-ability variant (x+duplicate), no token
- [ ] The top card is Double Summon: it may be played
- [ ] The L4 player pays the 3 life
- [ ] It resolves: the L4 player puts in their own cards
- [ ] Soldier entered; the Opponent’s Knight stays in their hand

### double-summon-l4-cost

- [ ] It cannot be played
