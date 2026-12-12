# Rules (current design)

Tags: **[proto]** = how the three.js prototype behaves today (where it differs from or refines the design); **[not built]** = designed but not implemented.

## Board

- 2 players x 2 rows (front, back) x 5 columns = 20 zones; zones, columns and what a zone holds: "Board model" below.
- Each player: Deck, Extra Deck, Hand, Graveyard (GY), Exile. Shared **Stack** for spells, abilities and Attacks.
- Units go to the front row, enchantments to the back row, unless a map says otherwise. A zone with a main summon can still take **supports** (role support); only role main fails on an occupied zone.
- **[old system, game code on backup/ cards]** Creatures, enchantments and tokens are cards; one card per zone (occupied destination: move fails); slots are a map `owner|row|col -> card id`; Extra Deck and Exile exist only as board zones.

## Summons (card-system redesign 2026-12-04) [not built]

Replaces the creature / enchantment card types and tokens below (Glyphcast doc used only as a reference). Rules not final.

- **Every card is a spell.** Creatures and enchantments are no longer card types: spells summon them.
- **Summon** (replaces creatures / enchantments): a game object created by a spell, never a card (Q60). It is only ever on the board, in the GY or in exile (never hand or deck). Off the board it is a **suppressed summon**: no stats and no spells, except spells whose `in` names that zone (Q58). Moving a Summon to hand or deck does nothing: it stays, and the move counts as not happened (2026-12-05).
- **Lesser Summon** (replaces tokens): exists only on the board; leaving the board makes it disappear.
- **Several summons per zone:** the top one is the zone's **main summon** and acts normally; the ones beneath are **supports** ("beneath" and "support" are the same thing). A support is suspended: no stats and no spells, except spells whose `in` lists `support`. When the main summon leaves the zone, all its supports die (Q57): summons go to the GY, Lesser Summons vanish. A card can replace that (Shieldguard: the support becomes the main instead).
- **Card data:** effects are math-like expression trees (stored in prefix order). The node graph editor is a dev-only tool; there is no player card builder. Our rules stay: costs ("Condition: Cost; Effect"), modes / costs / targets settled when put on the stack, stack HP 0 resolves / -1 countered, players alive at 0.
- Card data format: `CARD_DATA.md` (frames, spells, nodes; draft for review).

## Board model (Summons redesign, decided 2026-12-05) [not built]

- **Zones:** 2 players x 2 rows (front, back) x 5 columns = 20 zones. Columns are named after each player's **right hand**, left to right from that player: **thumb, index, middle, ring, pinky** (`column` = 0-4). Columns face by finger: my thumb column faces the opponent's thumb column. Each player's screen draws its own side thumb-left and mirrors the opponent's side so the fingers line up. Adjacent = neighbouring fingers, the same for both players (both players' summons count unless the card says otherwise). Replaces "columns from the controller's left".
- **A zone is an object:** owner, row, column, a **main summon**, any number of **supports** beneath it (ordered, top first), zone statuses (unusable, cloud, zone HP) and **spells granted to the zone** by other spells (passive / trigger / activate). Spells and statuses on the zone stay when summons leave; they end by their own `until`.
- **A Summon is an object:** id, owner, controller, source card (the card that made it), printed values from its frame (name, types, art, power, HP), ordered statuses (wrappers), its spells, its place (a zone as main or support, the GY, or exile), lesser or not, and when it entered (for "newest wins").
- **Places:** a Summon is only on the board (main or support), in the GY or in exile. Moving it to hand or deck does nothing (the move counts as not happened). A **Lesser Summon** is only on the board: leaving it, it vanishes (never GY or exile).
- **Cards** are objects too: id, owner, controller (the caster while on the stack, else the owner), printed values, statuses, place. Piles per player: hand, deck (top first), extra deck, GY, exile (oldest first); one shared stack (top first). The GY and exile hold cards and summons; `cards(..)` never counts summons, `summons(..)` never counts cards. A card always goes to its **owner's** pile. A card's statuses end when it changes place, unless `keep`. Token frames are not deckable; extra deck units only in the extra deck. **[built 2026-12-05, engine stage 3, Cards]**
- **Extra deck units sent to hand or deck go to the extra deck instead** (Yu-Gi-Oh way; rule `cardDest`, a map can change it). Owner ruling 2026-12-05.
- **Draw / mill** move the top cards one by one (one move event each, marked `as: draw / mill`); a short deck gives what it has, an empty deck gives nothing (the action counts as not happened). Losing to an empty deck: not ruled.
- **Suppressed:** a support, or a summon in the GY / exile, has no stats and no spells, except spells whose `in` lists that place (`support`, `gy`, `exile`) (Q58).
- **Summoning:** `SummonUnit` / `SummonEnchantment(zone, role)`. Role main: the zone must have no main (else the summon fails). Role support: the zone must have a main; the new summon goes on top of its supports. Units go to the front row, enchantments to the back row, unless a map says otherwise (`rowFor`, `zoneUsable`).
- **Main leaves:** all its supports die (Q57): summons to the GY, Lesser Summons vanish, unless a map on `mainLeft` changes it. The map is looked up while the main is still there (look-back), so the leaving main's own passive counts.
- **Summon on top, cover, rise (owner 2026-12-09/10) [built, Patch80]:** role `top` = the new summon is the zone's main and the main that was there goes beneath it (it does not leave the board, its supports do not die). **Shieldguard** tracks the summon it covered: when Shieldguard leaves, that summon **rises** to main instead of dying; the other supports stay beneath it. A risen summon does **not** enter, keeps its damage and statuses and gets no attack counter mid-combat. The tracked summon is gone: the default rule (Q57).
- **Fusions (owner 2026-12-10) [built, Patch82]:** the extra deck card is a target chosen at cast (revealed to both players); its materials are picked at resolution by the caster. Underworld Fusion: the **summons** in your GY, exiled. Depth Sea Fusion: cards in your hand and deck and summons you control, to the GY. Details: CARD_DATA.md "Fusions".
- **Summon numbering (owner 2026-12-10) [built, Patch82]:** every summon, Lesser ones included, is counted per card per game (both players together): the first keeps its name, later ones are "Name #2", "Name #3". Card texts that look for a name read the printed name.
- **Revealed cards [built, Patch82]:** a card in a hand, deck or extra deck revealed to a player stays known to them while it stays there; shuffling a deck ends it. The chooser sees the cards they choose from. A card with a spell that works in the deck (Depth Sea Fusion) is always known to its owner.
- **Dependent targets (owner 2026-12-10) [built, Patch83]:** targets are chosen in order; a later one may depend on an earlier one (Widow Maker: the second summon is next to the first). At resolution each is checked again in full, in the same order: a pair that is no pair any more does nothing.
- **History (owner 2026-12-10) [built, Patch83]:** `history(who, kind, game / turn)` reads the event log. Life lost = damage taken + life paid, removed damage still counts; the opening hand is not drawn.
- **L4: The Librarian (owner 2026-12-10) [built, Patch84]:** the 3 cards looked at stay revealed to you in the deck, with their places. The declared name may be any card of the game. A hit is cast free by you (cost and condition ignored): you control the spell and its summon, the foe stays the owner (both go to the foe's GY). The loop ends at a miss, a "no", a card that cannot be cast (no legal target: it stays on top) or an empty deck.
- **Spells of an object (owner 2026-12-10) [built, Patch81]:** `spellsOf(x)` = its card's printed spells, changed by map statuses on x (newest wins). **Infection** (Avatar of Rabies) is a passive, instant, never on the stack: whatever it deals damage to, **0 damage included** (a 0-power attack, denied damage), loses everything it had at that moment and has Avatar's printed spells, Infect included (it spreads), until it leaves the board; spells granted later work; it keeps its own power / HP; players are never infected. The infecting hit triggers neither the "damaged" triggers it lost nor the ones it gained. An ability or trigger already on the stack keeps its spell.
- **Damage dealt:** `dealtDamage(source, to, n)` is called right after each damage (nodes, attacks, strike backs), also when it was 0. An attack of 0 still reaches the first main summon in its way (or the foe) for 0; it is not struck back.
- **Retaliate in the new engine (owner 2026-12-09):** an ordinary trigger: an **attack** deals this damage → it deals its power to the attacker. Not for effect damage or a strike back. If it died, its last power (Q24).
- Leaving the board ends all statuses on the summon (as before).
- **Control (owner 2026-12-05):** control is a pure `controller` map (`gainControl(what, player, until)`): newest wins, and a map older than it still reads the old controller (a stolen War Drum's own passive keeps hitting its old foe). A stolen summon **stays in its zone**. Control ends when the summon leaves the board, or at `until`. The owner never changes.
- **Shift (owner 2026-12-05):** a main summon shifts with **its supports** (same order); nothing dies. A support cannot shift on its own (owner 2026-12-05). Each one gets its own board → board onMove.
- **Shift modes (owner 2026-12-12):** adjacent = the four zones up, down, left and right of a zone (the facing zone of the other side is "up" from a front zone). `shift(what, zone, mode)`: `horizontal` = left / right on its own side, `vertical` = up / down, `all` = the four (default, also when the mode is left out). Any row: a unit may shift into a back zone. Red Hummingbird and Avatar of Rabies shift horizontally.
- **Positions (owner 2026-12-05):** position 1 is the **oldest**, the one least likely to change: the bottom of the deck and of the stack, the first card into the GY, exile, hand or extra deck. `nth(set, n)` counts that way (out of range = empty); `stackPos(x)` = x's position on the stack, **-1** when it is not there.
- **onMove(what, from, to)** fires on every place change: board ↔ board (shift), main ↔ support, to / from GY, exile, vanish, and card moves (hand, deck, extra, stack). Enter / leave / dies are shorthands of it. Each move records `by` (rule, effect, cost) (Q45).
- **castFree** is a cast: it uses the stack (it can be answered) and counts as a cast; it only skips the cost and / or the condition.
- **Yes / no questions** (`may` triggers, `sayYes`): asked when the spell is put on the stack → the player who plays it answers; asked at resolution → the controller answers.

## Card types

Every card is a spell; the frame is its data layout (full spec: `CARD_DATA.md` "Frames").

| Frame                                   | Default spell                                                               | Makes                                 |
| --------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------- |
| Spell                                   | any                                                                         | nothing by itself                     |
| Summon Unit                             | starts with `SummonUnit`                                                    | a Summon with power and HP, front row |
| Summon Enchantment                      | starts with `SummonEnchantment`                                             | a Summon with HP, no power, back row  |
| Extra Deck Unit                         | starts with `SummonUnit`; `summonRule` = condition + what the materials are | a Summon from the extra deck          |
| token (`token: true` on a summon frame) | only via `SummonLesserUnit` / `SummonLesserEnchantment`                     | a Lesser Summon, not deckable         |

A card resolves, runs its default spell, then goes to the GY (one-use wand). Speed (Slow / Fast), cost and condition are per spell. No universal mana.

**[old system, game code]** Creature / non-creature permanent / Quick / Slow card types; permanents entered without the stack.

## Statuses (one ordered list per card and per player) [proto]

Everything that changes a card or a player after it was printed/started is a **status** in ONE list: `card.statuses[]` and `state.players[p].statuses[]`.

- **Ordered.** Oldest first, **newest is applied last**. Each status has an id (`seq`), kind, source name, turn, and kind-specific data.
- **Current state = a fold of the list.** Reading the list is enough to know the state without replaying the duel. HP = printed HP + life/modifier statuses. ATK = printed ATK, then every `mod` (add) and `atkMul` (multiply) in list order: (2+3)x2 = 10, but 2x2+3 = 7. Damage taken = sum of active `damage` statuses; a card dies at damage > HP. A player's life = 20 + life - damage - paid. `state.life` is only a cache of that fold.
- **Removal, not deletion.** A status is removed when:
  1. its card **leaves the board** (or the zone the status lives in, e.g. a `revealed` status lives in the hand), unless the status has `keep` (an effect says it stays);
  2. it **stops meeting its requirement** (an aura status when the card leaves the source's columns or the source leaves; a status linked to another status when that one ends);
  3. it **clears itself** (Shark's skip-combat once used);
  4. it **expires** (`expires:'turnEnd'`: Quick Intuition's damage denial, "already attacked"; or `expires:{turns:n, whose:'any'|'self'|'foe'}`: it ends after n turns that count, `self` / `foe` relative to the status's controller `by`, counted down at each turn end) **[proto]**;
  5. an effect removes it (Throwing Bandages).
- A removed status **stays in the list** with `removed:{why, turn, seq}`. Every fold ignores it. The inspector and player panel show it **greyed and struck through** when the "Removed: hidden/shown" button in the panel header is on.
- A status that re-applies (a card moves back into War Drum's columns) is a **new** status at the end of the list; the old one stays greyed.

| Kind                                  | On                               | Effect                                                                                                                                                                                      |
| ------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `damage` {amount, orig, type, source} | card, player                     | Damage instance. Bandages lowers `amount` (orig stays) or removes it.                                                                                                                       |
| `life` {amount}                       | card (+HP), player               | Gained life. Blocked by a `cannot gainLife` rule status.                                                                                                                                    |
| `paid` {amount}                       | player                           | Life paid as a cost.                                                                                                                                                                        |
| `mod` {atk, hp}                       | card                             | Additive modifier. Aura ones carry `aura` + source and end when out of range.                                                                                                               |
| `atkMul` {n}                          | card                             | Multiplies ATK at its place in the list (Black Hawk: five x2).                                                                                                                              |
| `ability` {to, link}                  | card                             | Ability layer (Avatar). The newest active one decides; `link` = the damage status that caused it.                                                                                           |
| `nodamage`                            | card                             | Damage denied; expires at end of turn.                                                                                                                                                      |
| `attacked`                            | card                             | Record: it attacked this phase; expires at end of turn or at a new combat phase.                                                                                                            |
| `attackCounter`                       | card                             | **[proto]** Put on each creature the turn player controls when a combat phase starts; an Attack spends one; `expires:'combatEnd'` (also at turn end).                                       |
| `revealed` {to, zone}                 | card in hand / extra deck / deck | Revealed to that player while it stays in that zone (hand: Parasite; extra deck: Fusion cards; deck: L4 looked at it).                                                                      |
| `vault` {card}                        | card                             | A card exiled by it (Heaven and Sun); removed when it leaves, or when taken.                                                                                                                |
| `extraPaid`                           | card                             | The optional additional cost was paid (War Drum).                                                                                                                                           |
| `entered` {n}                         | card                             | Board entry order (orders aura sources).                                                                                                                                                    |
| `mats` {cards}                        | extra deck creature              | The materials it was summoned with (`keep`: survives leaving the board). Read by "return the materials used" and by `cond:'usedMat'`. Removed when the materials are returned.              |
| `cannot` / `can` {what}               | card, player                     | Rule statuses (Q8, Q37): `cannot` forbids `what` (`gainLife`, `attack`), a later `can` allows it again; the later-entered one wins (`Sim.allowed`). Spirit of the Sand = `cannot gainLife`. |
| `bonus` {amount}                      | stack object (Attack)            | Damage added to an Attack (Rage). The Attack deals its attacker's power + the sum of its bonus statuses.                                                                                    |
| `cloud` {src}                         | zone                             | King Eye covers this zone. Kept equal to the board by `syncClouds` (recalc, and before `cloudMap` answers).                                                                                 |
| `unusable`                            | zone                             | The zone is unusable (Infinity Wall, a used-up zone HP bar). `keep`: permanent.                                                                                                             |
| `zonehp` / `zonedmg` {amount}         | zone                             | Zone HP: every `zonehp` adds to ONE shared bar, `zonedmg` lowers it. At 0 the contents are exiled (a rule) and the zone becomes `unusable`.                                                 |
| `skipCombat`                          | player                           | Next combat becomes End turn; removed when used (Deep Sea Shark).                                                                                                                           |

King Eye clouds are `cloud` statuses on the zones, kept equal to the board (a passive of the source): they vanish (greyed) when King Eye leaves, and follow it when it moves. **[proto]** Stack objects (spells, abilities, Attacks) hold `statuses[]` too (`bonus`, `nodamage`); they have no lifecycle rules, they simply end with the object.

## Logs (one per card and per player, next to statuses) [proto]

`card.logs[]` / `players[p].logs[]`: append-only history since the duel began. **statuses[] rebuilds the current state; logs[] rebuilds the whole story.** Entries: `start` (position in the shuffled deck), `locked` (position when the deck was locked), `zone` (from -> to and **how**: drawn, milled, entered the board, shifted, destroyed, destroyed by the rules, exiled, returned to hand, put on the stack, resolved, countered), `status+` (applied, with id) and `status-` (removed, with id and reason). The inspector toggles between Statuses and Log; both list the newest on top. Ability tokens have no log. Own counter (`s.lseq`), so status ids do not change.

## Extra deck [proto]

- Each player has an **extra deck**: extra deck creatures (purple cards, `extra:true`, still `type:'creature'`). They are never drawn; they enter only through effects (the Fusion cards), into a front-row zone. Zones: board zone "Extra Deck" (click: list), pile `piles[p].extra`, `loc:'extra'`.
- An extra deck creature has two fields, **`materials`** and **`conditions`**. They do nothing by themselves; effects read them. `materials`: `[{type:'creature'|'enchantment'|'any', n, same?:['atk','hp']}]` (`same`: the n cards share at least one of those stats; current values). `conditions`: `[{op}]` naming an `EXCOND` entry: `LostLife` (a player has lost life at some point, removed damage still counts), `BothDrewMoreThan` (n: each player drew more than n cards since the game started; the opening hand does not count).
- **Fusion effect** (`fusion({from, pay, summon, pick, cond})`): reveal an extra deck creature (`pick`: `conditions` = conditions met and materials available, `fusable` = materials available, `any`), choose its materials among the `from` zones (`board`, `hand`, `deck`, `gy`; a choice with one option is made by itself), pay them (`pay`: `gy`, `exile`, `hand`), and if `summon`, summon it (the controller picks the zone). `cond`: `must` (conditions must be met), `ignoreHB` (ignored when every material comes from hand or field), `none`. The materials are spent even if the conditions end up unmet. A revealed card gets a `revealed` status (to the opponent) while it stays in the extra deck.
- The materials used are remembered on the summoned creature (`mats`, kept for good) whichever card summoned it.
- **Temporary control** (L4: The Librarian plays the opponent's top card): the card keeps its `owner`; a `controller` field names who controls it (`Sim.ctl(c)` = controller, else owner; Q56). Control decides the side (zones), who may attack or activate, whose turn triggers, who pays, whose foe is hit. When the card leaves the board or the stack, control ends (`release`) and it goes to its OWNER's graveyard / hand / exile. The L4 player pays a spell's costs (`def.cost`; one they cannot pay: it cannot be played). Spells are played without a target: one whose target is optional (Quick Intuition) resolves normally; one that must target can be played but fizzles when it resolves (its other requirements still apply; "a legal target exists" is skipped). [decided 2026-11-25]

## Keywords

Keyworded abilities are ordinary abilities with a short name, so they can be reused and referenced; anything that removes or replaces abilities (Avatar of Rabies) removes them too. **[proto]**

- **Flash** (Creeping Parasite, War Drum): the permanent can be played like a Quick spell: whenever its owner holds priority, including the opponent's turn and the battle phase, even with objects on the stack. It does **not** spend an action point. It still needs a free zone in the right row. It opens the "permanent entered" window only when the turn player played it. [proto]
- **Retaliate** (Shieldguard): a **triggered ability** abbreviated by its keyword (it is NOT a special rule): whenever the card takes damage (combat or effect) the trigger goes on the stack like any trigger (Stack HP 1, priority, responses, it can be countered). When it resolves it deals damage equal to the card's power (its current power if it is still on the board, else its power when it was damaged) to the source: the creature that dealt it (if it is still on the board), or, if the source was a spell, the spell's controller. It triggers even if the card dies from that damage (Q24). Retaliation damage has type `retaliate` and never triggers Retaliate. Damage whose rider replaces the victim's abilities (Avatar of Rabies) triggers neither the 'damaged' abilities it lost nor the ones it gained. [proto]
- **Duplicate N** (Shield Army: Duplicate 2): a keyworded trigger. **Permanent mode** [proto]: whenever the card enters the board, by any means (played, put into play by an effect), the trigger goes on the stack with Stack HP = the card's HP; it resolves into N token copies of the card on free zones of the controller's row (creature: front, enchantment: back), picked one at a time by the controller (one free zone is filled by itself); fewer free zones = fewer copies. The copies have no Duplicate, so they never copy themselves. **Spell mode** (with Secret Twin, not built yet): when the spell enters the stack, a token copy of the spell as it is now (modifications kept, Duplicate not) goes on the stack; Stack HP = the spell's HP. (Decided 2026-11-27.)
- **Defender strike back** (game option, off by default; start dialog): when an Attack hits a creature, that creature deals damage equal to its power (read before it may be destroyed) to the attacking creature (if it is still on the board). It is combat damage from the defender (blue shields do not stop it, 'damaged' triggers see it), applied at once by the rule (no stack), to the attacker only (it never tramples on), and it is never struck back. Every creature the Attack damages strikes back; non-creatures do not; an Attack that reaches the player does not. It happens before the defender's own triggers: a Shieldguard first strikes back by the rule, then its Retaliate goes on the stack. `state.cfg.strikeBack`.
- **Fast** (abilities): usable whenever the owner holds priority. **Slow** abilities: see "Turn".

## Secrets [proto 2026-11-27]

Spec: project doc `claude/SPEC_secret_cards.md`. Code: `js/sim/secrets.js`.

- A **secret** is known to the player who placed it only. The Sim holds the truth (`state.secrets` + a hidden status); the other player is told that a secret was placed and its **candidates**: the zones it may be on, as that player could know them at that moment (empty usable zones, plus zones under an enemy cloud). Candidates **narrow** when a card enters a candidate zone the other player can see and nothing triggers. A secret is **revealed** when it triggers.
- `Sim.observe` hides from the other player: the secret status on the zone, the secret pick of a stack object (`pick: null`), the options / labels of the secret choice, the zone of the observed `Choose` command and of the `SecretPlaced` event. `observation.secrets` / `Sim.secretsFor(state, p)` = what p knows of every secret.
- **Zapping Ground** (enchantment, 6 HP): when it enters and at the start of your turn (Stack HP 1): secretly target an empty zone (a cost: picked when it goes on the stack; a zone under a King Eye cloud may be picked: if the zone is filled when it resolves, it fizzles); that zone secretly gains a **trap**: "when a card enters this zone (Stack HP 2): consume this status (cost); deal 1 damage to that card" (source: Zapping Ground). Entering = played, put into play by an effect, a token, or **shifting in**. A trap stays armed after Zapping Ground leaves; it is controlled by the player who targeted the zone. The same zone may be trapped twice (both trigger).
- **Card secrets** (Secret Twin; Unexpected Betrayal next): a card in a hand secretly gains an ability: a `grant` status (`{kind:'grant', what, secret, by, keep:true}`: it stays when the card changes zones) + a `kind:'card'` record whose candidates are the cards the picker chose from. Revealed (the status becomes public) when the granted ability triggers; a candidate played (put on the stack or entering) without it triggering is ruled out. Card statuses, their log lines and the `SecretPlaced.card` field are hidden from the other player.
- **Grants**: an ability a card gains from a status. `cards.js` GRANTS precomputes the card with it (`def.grants[what]`, id `<id>+<what>`, generated text included); `abDef` uses it when the grant status entered after the newest ability-replacing status (an Avatar entered later wins).
- **Duplicate, spell mode**: when the spell is put on the stack (trigger `cast`, Stack HP = the spell's HP; played from the hand or by L4) its token copies go on the stack above it with the same targets, HP and statuses (modifications kept), without Duplicate; a copy ceases to exist when it leaves the stack. No spell on the stack any more: nothing.
- **Secret Twin** (Slow spell, 0 AP: `def.ap: 0` spends no action point, Stack HP 1): cost: reveal your hand (each card stays revealed to the opponent while in the hand); effect: the opponent secretly selects one of those cards still in the hand; it secretly gains Duplicate.
- **Unexpected Betrayal** (Slow spell, 1 AP, Stack HP 1): reveal your opponent's hand (each card stays revealed to you while in that hand); secretly select one of those cards; it secretly gains the passive "when you play this card, switch its controller" (op `Betray`, not on the stack). When its owner plays it: they pay every cost (action point, spell costs, the targets they picked) and the other player controls it (`ControlSwitched`; the secret is revealed). A spell goes on the stack under the thief's control (the thief gets priority first) and goes to its owner's graveyard. A permanent: the owner's zone pick is a formality; before it enters, the thief picks a free zone of their row (front for a creature, back for an enchantment; one free zone fills by itself); none free: it goes to its owner's graveyard (`BetrayalNoZone`). Leaving the board ends the control (owner's graveyard); the thief pays its abilities' costs (they care about the controller). Played by L4 from a deck: the passive does nothing (not "you play" by its owner) [proto].
- **Double Summon** (Slow spell, 1 AP, Stack HP 1): cost: pay 3 life (paid when played; playable while paying leaves 0 or more). Effect: the player who played it puts two creatures/enchantments from their hand into play under their control (`Fx.putIn`: an UpTo with `who:'player'`, `must`: exactly min(2, how many can enter), no Done; each one picks a free zone). Entering this way is entering (Duplicate copies, enter triggers, traps) but not playing: a Betrayal candidate put in this way is not ruled out. Stolen by Betrayal: its owner pays the life, the stack object records `by` (the owner); the thief picks which of the owner's cards and their zones, the cards enter the owner's side under the owner's control; a card the thief has not seen is offered in a list (no card becomes revealed). Played by L4: the L4 player pays and puts in their own cards.
- Picks: a card in the other player's hand that the picker may see (revealed) is clicked, like their own hand (`choicePicks` how 'click').
- Presentation: the placer sees gold sparks on their trapped zones; the other player sees a purple ring on every candidate zone, and hovering a zone says "might have Zapping Ground" ("might have up to n Zapping Ground" when several secrets may be there).

## Setup [proto]

- Decks are **singleton** (one copy of each card): a main deck (10 to 100 cards, currently 28 in the pool) shuffled from a seed, and an **extra deck** (0 to 20 extra deck creatures, never shuffled).
- **Deck-building phase:** each player reorders their own deck, then presses Start. Decks lock when a player is ready. When both are ready each gets an opening hand of 5 and Player 1's turn starts.
- Life: 20 each. A player at life -1 or less has lost (see Victory). Paying life may bring a player down to 0, not below (life 0 can still pay 0); starting life can be set from 0 up.
- **Game options [proto]** (the Vs Bot / Vs Self dialog, `state.cfg`, Sim option `rules`): cards at the start (default 5), cards per draw phase (1), cards per Draw action (2), starting HP (20, also the max life), and the player names (`state.names`, default "Player"; the bot is "Bot"). Replays record them; a replay recorded before the draw phase existed replays with 0 cards per draw phase.

## Victory [proto]

- A player **loses at life <= -1** (0 is still alive), checked by `recalc` after every command. Both players at -1 or less at once = a **draw**.
- An effect can make a player win (`winGame`: the controller, or with `'foe'` the opponent).
- `Surrender` ends the game at once (the other player wins) and is allowed at any time, even during a choice. `Leave` is the same with the reason "left" (a player walking away from a running game).
- The result is recorded **once** in `state.result = {winner, why, turn}` and never changes (`why`: life, surrender, left, effect). Play is not stopped by the Sim: the host shows the result dialog, and **Continue** (both players) just goes on with the same game, result unchanged. **Rematch** (both players) starts a new game at once. **Leave** returns to the menu; the other side's dialog disappears and its Exit button pulses.

**Engine v2 (built, owner 2026-12-10):** once the game is decided no command is accepted until both players continue.

## Turn and action points [proto]

**Engine v2 (stage 10a, owner rulings 2026-12-05, built):** no "main phase ended" stop and no deferred commands: Combat happens at once (point spent, combatStart window), End turn goes to the end step (end window). Stops: turn started, cards drawn, main started, combat started, combat ended, stack emptied (replaces "enter": summons only enter through a resolving spell, and enter triggers go on the stack), end; default on as the non-turn player: stack emptied and end. The Draw action is legal with an empty deck (draws what is left, no loss; a loss on an empty draw can come later as a map). The race stays, with the start dialog's toggle.

**Engine v2 (stage 10b, owner rulings 2026-12-05, built):** after a spell or ability goes on the stack its controller's opponent gets priority first. A window stays open when something is cast in it: once the stack is empty, priority goes back to the player whose stage it is, and the window closes after they pass (no stack-emptied stop inside a window). Casting a card costs no action point (a card that should cost one prints `spendAP(me, 1)` in its cost). **Owner 2026-12-12:** every Slow card cast from a hand prints it (the old rule: a permanent without Flash or a Slow spell spends a point); Quick cards, extra deck units and tokens do not. A cost that needs no answer and cannot be paid refuses the cast / activation before any question (the server, not the client, refuses it). Slow: the turn player's main phase, empty stack, no window; Quick / Fast: whenever you hold priority.

**Engine v2 (Patch85, owner 2026-12-10):** casting goes in steps: cast, then one answer per question (modes, targets, costs), then the spell is on the stack; questions at resolution are answered one by one too. An illegal answer is refused and nothing changes: a required target must be picked. The caster may cancel while the cast still asks them, nothing is paid (to confirm); not once the cast showed them something hidden (a draw, a hidden hand or deck, a random result) or the foe answered for it. Triggers and resolution cannot be cancelled.

**Engine v2 (stage 10c, owner rulings 2026-12-05, built):** pending triggers go on the stack whenever a player would get priority. The turn player's go on first, so the other player's resolve first; each player orders their own. An optional (`may`) trigger is answered yes / no by its controller as it goes on the stack; its condition is checked once then; targets and costs as for an activated ability; a trigger that fails any of them is dropped.

**Turn order [rule update 2026-11-24, proto]:** start (action point, turn-start triggers, the turn-start stop) -> **draw phase** (the turn player draws `cfg.drawPhase` cards, 1 by default, then the "cards drawn" stop) -> main phase -> combat phase (optional) -> main phase or end phase. The draw phase comes once the start is over (nothing on the stack, no open window or choice); the first turn of the game has one too. `state.step` = start | draw | main | combat | end (shown in the status line).

Each player holds **action points** (shown as four-point stars under the life bar; click one for its inspection panel). A player gains **one at the start of their own turn** (the first player when the game starts). **Unspent points stay**, so a player can hold several. Spending one is how the old "major action" works:

1. **Draw** two (`cfg.drawAction`; fewer if the deck runs short; illegal on an empty deck), costs one point, OR 2. **Summon** one permanent / play one **Slow** spell, costs one point. **Slow abilities are free** unless the card says otherwise (a `spendAP` cost): they only need an open game state and their controller's turn **[proto since 2026-11-22]**, OR 3. **Enter the attack phase**, costs one point.

- All of these still need an **open game state** (empty stack, no open window) and **the controller's own turn**; a point alone is not enough. Free: Fast abilities, legal Quick spells, **Flash permanents**, inspecting piles. The draw phase is free (it is not the Draw action).
- Cards can spend a point themselves, **also on the opponent's turn** when the player has one: War Drum's optional additional cost (`extraCost:{ap:true}`), the `spendAP` cost (Depth Sea Fusion's ability).
- Entering the attack phase spends a point; the phase can be toggled off but entering it again costs another.
- A spent point stays in the player's list (`players[p].ap`: `{id, turn, spent:{why, turn}}`) and is written to the game log (`ActionPointSpent`); clicking that log line opens the point's inspection panel (gained on turn N, spent on turn M by what).
- **Ending combat goes back to the main phase [rule update 2026-11-24, proto]** (replaces "combat ends, then the turn ends"). The turn player may spend another action point on another combat (new attack counters, so a creature can attack again). Pressing **End turn** during combat ends combat and then the turn (`state.turnEnding`: "after combat" triggers still fire; the end-step window opens once nothing is pending). Entering combat and not attacking is legal.
- Deep Sea Shark: while a `skipCombat` status is on a player, pressing combat becomes End turn and the status is removed. The point is not spent. The skipped player's own Shark second-combat ability also uses it up instead of starting a combat.
- `RULES.apLimit = false` (console) lifts the limit for sandboxing (no point is needed or spent).

## Turn order (Distance/Speed/Acceleration) [proto 2026-11-25]

- Start: Distance = Initial Distance. Player farthest ahead takes the turn. Tie breakers, in order: greater Speed, greater Acceleration, the player who did not take the previous turn, coin toss (only possible at the start). [decided 2026-11-25]
- The player who did _not_ get the turn advances: `Distance += Speed; Speed += Acceleration`. (D10 S3 A2 -> D13 S5.)
- Overtaking grants the next turn; streaks possible.
- **[proto]** The stats are the avatars' outfit stats (`initialDistance`, `speed`, `acceleration`), passed to the Sim as the game option `rules.race` (recorded with replays). No race (no avatars, older replays, the rules tests): turns strictly alternate.
- **[proto]** The start coin toss is seeded from the game seed (replays repeat it).
- **[proto]** Stats change through `race` statuses on the player (`{kind:'race', stat:'distance'|'speed'|'acceleration', amount}` adds, `set` replaces; folded in list order, like card stats). Advancing grows the base Distance and Speed; statuses stay on top. Events: `CoinToss`, `RaceAdvanced`.
- **[proto]** `Sim.turnOrder(s, n)` projects the next n turns (current first) from a copy of the race; the **turn order strip** (right side, `js/view/turn-strip.js`) redraws it on every sync, so any stat change re-projects at once. Blue = your turns, red = the opponent's; the top tile flashes, later ones fade out.

## Stack

Add object -> priority/responses -> both pass -> top resolves -> triggers -> priority resumes. Objects: Quick/Slow spells, activated and triggered abilities, **Attacks**. Stack HP = resistance to counter. **HP <= -1 countered; HP 0 resolves.**

- **[proto] Priority:** a player must hold priority to play a spell or activate an ability. After a spell/ability goes on the stack the **opponent** gets priority first. The top object resolves after **two consecutive passes**, then priority returns to the turn player (or the non-turn player in an open window).
- **[proto]** Quick spells: any time the holder has priority. Slow spells and non-Flash permanents: turn player, own priority, empty stack, an action point available, not in the attack phase. In the attack phase only Quick spells, Flash permanents and Fast abilities.
- **A cast that fails after its choices is undone (owner 2026-12-05, built):** when an answer to a choice of a cast or activation makes it fail (e.g. a cost that cannot be paid once a target or zone is picked), the answer is accepted and the cast / activation is undone: the game is as just before it (card in hand, nothing paid, no choice), logged as `castFailed {player, kind, card, why}`. Found by the fuzz harness: before, every answer was refused and the game was stuck. When **no** single pick can work (Vanguard's ability without an attack counter), the cast / activation is refused when it is sent, with that reason, and is not among the legal actions (Patch87; owner 2026-12-10: illegal when sent = an error). Not looked into: questions to the foe, several picks at once, and picks among clouds or hidden cards (a refusal would tell what they hide).
- **What you may try never tells you what is hidden (owner 2026-12-11, built, `js/engine/known.js`):** a condition that is false only because of something you cannot see (under a King Eye cloud, in the foe's hand, the order of a deck) does not refuse your cast or activation: it goes on the stack, its cost is paid, and it **fizzles at resolution**, no undo. A condition that is false from what you can see is refused as before. In the same way every target you cannot rule out is offered (a wrong one is dropped at resolution), and every mode you cannot rule out (one that was not met does nothing). Known to you: your own summons, which cards are in your own deck (not their order), how many cards the foe holds. Triggers and `castFree` are not tried by a player: their condition still refuses.
- **Trigger look-back (owner 2026-12-05, option A), built stage 7:** a trigger is checked against the board just before the event as well as just after it. A summon leaving with the event still triggers its own spells (onDies(self), Retaliate when the damage kills it, Q24); a summon entering sees itself (onEnter(self)). Summons dying together (`Damage.check`) each see the board before the whole batch, so "whenever a summon dies" sees every death of the batch, its own included. A trigger spell is pending at most once per event. Damage triggers fire when the damage is dealt (the summon is still on the board), not at the death check.
- **[proto] Triggers:** all triggers from one event are pushed together, turn player's first (so the other player's resolve first); priority goes to the turn player's opponent. Order within one player: card creation order (placeholder).
- **[proto] Enter triggers are queued before the state-based check.** A permanent that dies the moment it enters (War Drum answered by War Drum: each one's -1/-1 aura kills the other) still has its enter triggers on the stack, and they resolve.
- **[proto] Auto selection:** a pick with one legal option only (a target, a material, a zone, Widow Maker's pair) is made by the Sim for the player, unless that player sent `SetAutoPick {player, on:false}` (the setting "Auto select ... when it is the only legal one"; any time, recorded for replays): then it is asked like any choice. The bot keeps it on.
- **[proto] Response windows** (empty-stack priority for the non-turn player): _enter_ and _end_ always; and, when the host turns them on (`state.stops`: on in real games, off in the rules tests), seven more **stops**: turn started, cards drawn, main phase started, main phase ended, combat started, combat ended, stack emptied (each gives the non-turn player priority on an empty stack; the Pass button names it). _Enter_ and _end_ are **on by default, not forced**: a player turns them off like any stop; with nobody wanting the end step the turn ends at once (`Sim.stopOn` = the one answer, defaults included). **Per-player stops, turn-player stop [proto]:** `state.stops = {Player:{opp:{kind:true}, own:{kind:true}}, Opponent:{...}}`; `opp` = the windows a player gets as the non-turn player (enter and end on unless turned off), `own` = as the turn player; a flat object means `opp` for both. The window is `{kind, stage:'foe'|'turn'}`: the non-turn player first, then the turn player (if their `own` stop is on). In the turn stage only Quick spells, Flash permanents and Fast abilities are legal (no open game state: no Slow card, Draw, combat or End turn). The stops are set in the game: small icons in the bottom right corner (their turn / your turn, MTG Arena style); a click sends `SetStop {player, role, kind, on}` (allowed at any time, recorded for replays) and keeps the choice as the default for the next game . _Main phase started_ opens after the draw phase and after each combat (once nothing is pending). _Main phase ended_ opens when the turn player presses Combat or End turn in the main phase: the press waits, and happens (Combat: the action point is spent then) when the window closes; if it became illegal meanwhile it is dropped (`DeferredCommandFailed`). **The old "attack" window is gone**: the Attack is a stack object, so the defender simply gets priority on it (Q30 resolved).
- **[proto]** A targeted object whose target left the board by resolution **fizzles** (costs stay paid).
- **[proto] Resolving:** a spell or ability whose effect asks for choices (Fusion: materials, summon zone; Ambush of the Night) stays _resolving_ (shown in the stack panel as "Resolving…" ) (`state.resolving`, a spell is neither on the stack nor in the GY) until the last answer. Only then does it go to the GY, `StackObjectResolved` is logged and the stack-emptied stop opens. So the order is: materials paid, creature summoned, spell to the GY.
- **[proto] Trigger order and targeting:** all triggers of one event wait in `state.trg`. With `state.orderTriggers` on (the host sets it; the rules tests do not), a player with several of them gets a `trigorder` choice (non-turn player first, then the turn player; the top row resolves first). A trigger with a `targeting` (Widow Maker: `adjacentPair`) picks its target when it is put on the stack (Yu-Gi-Oh: condition : cost / targeting ; effect), stored as `pick` on the stack object; with no legal target it is not put on the stack. Then they are pushed in this order: turn player's mandatory, the other player's mandatory, turn player's optional, the other player's optional (`optional:true` on the trigger; no pool card has one yet). Only a player's mandatory triggers are reorderable (Q7). Attacks and extra attacks declared by those effects are declared during resolution, so they land above them.
- **[proto] Hand abilities** (`zone:'hand'`): activated before anything goes on the stack, so declining reveals nothing (Shieldguard _Swap In_).
- **[proto] Choices:** an effect that needs a decision sets a pending _choice_; only `Choose` is accepted. A multi-step effect (Ambush of the Night, Parasite) suspends the rest of its effect list as a continuation and resumes after each answer. The resolving spell is never a legal pick for its own effect.

## Combat

Enter the combat phase (an action point). Then the turn player's creatures attack one at a time, each at most once per phase. When combat ends the player is back in the main phase **[proto]** (see Turn).

- **An Attack is a stack object.** `Attack` (turn player, attack phase, **empty stack**, no open window, not yet attacked) puts an Attack object on the stack and marks the attacker `attacked`. Its attack triggers go **above** it as separate objects (so they resolve and can be answered first). The **defender gets priority first**.
- **An Attack has no HP and no snapshot.** Damage dealt to it (Bolt) does nothing. It reads the attacker when it resolves: the attacker's _current_ power if it is still on the board, plus the Attack's own **bonus** (damage added by effects, e.g. `addAttackDamage`). If the attacker left the board the attacker's power is 0, but the bonus still lands, down the column it stood in.
- **Cancel Attack** removes the Attack object (no damage; its triggers stay).
- **Normal attacks need an empty stack** unless a card says otherwise. Extra attacks made by an effect (War Drum's returned creature) are declared during that effect's resolution.
- The attacker's column: damage passes through the cards on the foe's side (front, then back), then reaches the foe. **Every** card on the foe's side absorbs damage whoever controls it. An attacker standing on the foe's side hits only what lies beyond it, never backward. Empty column = direct damage. No automatic counter-damage (except Retaliate).
- **Trample:** each target absorbs its _remaining HP_ of ATK; the rest continues. A target dies at damage > HP, so ATK = HP + 1 kills **and** tramples 1 (Q20).
- **Engine v2 (owner 2026-12-05, built stage 10d):** an attack goes down its column: the foe's front zone, back zone, then the foe. Only a zone's **main summon** takes damage; the summons beneath are suspended (no HP, no damage). Zone HP is never hit. Q20 confirmed: a main summon with more coming than its remaining HP (0 or less counts as 0) takes HP + 1 and dies, and the rest minus its HP goes on; otherwise it takes it all and nothing goes on (4 power into 3 HP: dies, 1 on; 3 into 3: lives at 0). The damage has the `combat` flag, source = the attacker. Deaths after the whole attack. **Strike back** (`cfg.strikeBack`, off by default, owner 2026-12-05): every main summon the attack damages deals its power (read before it is hit) to the attacker at once (no stack, combat flag), if the attacker is still a main summon; never on a hit to the player. `canAttack(summon)` is a dictionary check (a map to 0 forbids).
- Any creature on the board can attack, including one in a back-row zone.
- Damage to a player is a `damage` status on the player.

## Attack counters [proto]

- When a combat phase starts (entering combat, or a second combat), each creature the turn player controls gets **one attack counter**. A creature that enters later in that phase gets none, so it cannot attack.
- `Attack` spends one counter (it also records `attacked`). No counter = no normal attack. Extra attacks made by effects (Shark, Widow Maker, War Drum) need no counter.
- Unspent counters end when the combat phase ends. A card may spend a counter as a cost (Vanguard).
- **Owner 2026-12-12:** a summon with no power (an enchantment) still gets its counter but cannot attack (the attack command and `attack()` refuse it); a unit with 0 power can. The client asks before ending a combat (End combat, or End turn during combat) while a summon can still attack.
- **New engine (owner 2026-12-06, Patch77):** attack counters are ordinary counters named `attack`: the game runs `addCounter(main summons, "attack", 1)` when a combat starts and `removeCounter` on all of them when it ends; the attack command and cards (Vanguard: `removeCounter(self, "attack", 1)` as a cost) use the same nodes.

## HP and damage

Permanents die at **HP <= -1** (damage > HP). Damage = `damage` statuses (amount, source, type, turn). Types: combat, effect, retaliate. A card may remove chosen instances (Bandages: the controller picks instances; a partly removed one keeps `orig`).
**Ruled 2026-12-05 (owner), built stage 5:** death is checked after the whole spell resolves (`Damage.check`), never in the middle of it: a spell that deals damage then counts summons still counts the one about to die.
**[proto]** Death is checked by `recalc` after every command, from the folded values: a card at -1 HP inside an aura's columns lives, and dies when it leaves them.

### Non-lethal and temporary damage [proto]

- **Non-lethal**: the newest live status that changes HP (damage, life, HP modifier, zone HP / zone damage) decides. While it is non-lethal damage, HP at or below the death line does not kill (a card, a zone bar). Any HP status entered afterwards (normal damage, +HP, -HP) takes over and can kill; a newer non-lethal damage keeps holding.
- On the stack non-lethal changes nothing: stack HP <= -1 still counters the spell or ability.
- **Temporary**: the damage status expires at the end of the turn (`expires:'turnEnd'`).
- **Non-player HP targets** (`hp.js` registry `HPKINDS`): board cards with HP, zones with an HP bar (a black cloud counts and passes the effect down to the card beneath, else to the zone bar, else fizzles), spells and abilities on the stack (not Attacks). Never a player. A new kind of HP thing is one registry entry.

### Life [proto]

Gaining life adds a `life` status to a player (or +HP to a target card). Life total = 20 + life - damage - paid; uncapped both ways.
Paying life is losing life (P6, 2026-12-05): anything that checks lost life (Ward) counts paid life too.

## Other card statuses [proto]

- **Revealed:** Creeping Parasite's 0 mode adds a `revealed` status (to the Parasite's controller) to each card in the opponent's hand. It lives in the hand: it is removed (greyed) when the card leaves it.
- **Clouds hide counts and picks [proto]:** a creature under an enemy cloud counts as none when an effect counts the foe's creatures (Creeping Parasite's modes and its draw count): next to a King Eye the foe sees one creature, King Eye. A zone under a cloud is a legal pick (Parasite: 4 damage, return to hand): every such zone is offered, empty or not, and a card under a cloud is never offered by itself. If the picked zone is empty, the effect fizzles and nothing is revealed.
- **Auras (War Drum -1/-1 on foes, Drummer +1/+1 on own):** while the source is on the board each card in range (its column and the adjacent ones) holds a `mod` status. Leaving the range, or the source leaving, removes it; coming back adds a new one.

## Player stats [not built]

Power, Defense, HP, Initial Distance, Speed, Acceleration.
Defined (name, icon, description) in `config/stats.json`; each avatar outfit gives them placeholder values (`config/avatars.json`, shown in the character selection scene). Gameplay does not read them yet; the duel's life is still the start dialog's Starting HP. A duel records each player's avatar (`state.avatars`: `{character, outfit}` ids, public); the Sim emits **`CardPlayed {iid, player}`** for every card played from a hand (presentation: the avatar's `playing_card`). See `Docs/AVATARS.md`.

## Stat layers [not built]

`Original` -> `Base` (persistent) -> `Current` (temporary + equipment). **[proto]** The statuses list replaces the ad-hoc fields: printed stats, then every status in order. Persistence across zones is the `keep` flag. The Base/Current split (equipment) still has to be built on top.

## Zones and columns

A zone is an object (see "Board model"): owner, row, column, main summon, ordered supports, zone statuses, granted spells. Columns are fingers (thumb..pinky, 0-4) and face the same finger.
Zone statuses: `unusable` (nothing can be summoned or moved there), `cloud` (King Eye), zone HP. Zone HP is **disabled by default**; it exists only after an effect gives a zone HP, and several such effects share **one** HP bar (Q10). Zone HP is separate from summon HP.
**Ruled 2026-12-05 (owner), built stage 6:** a zone's bar = its `maxHp`, base 0 (no bar); `buff` / `setBase` / `addMap` `hp` on a zone change that one bar, `dealDamage` / `removeDamage` act on it (a zone with `maxHp` <= 0 takes no damage). **Running out does nothing by itself**: what happens depends entirely on the effect that gave the bar (a trigger or condition reading the zone's `hp`). Attacks do not hit zone HP by default. Damage to the zone never touches its summons; the bar stays when the summons leave. (Replaces the old "at <= 0 exiled and unusable".)
**[old system, game code]** `state.zones[key] = {key, statuses[]}` holds `unusable`, `cloud`, `zonehp` / `zonedmg`; effects `GiveZoneHp`, `DamageZone` (tests only).

## Rulings 2026-11-22 (decided; **[not built]** unless marked **[proto]**)

Answers to the numbered questions in `OPEN_QUESTIONS.md`. Where this section and an older line above disagree, **this section wins** and the older line is tagged.

### Leaving play and zones

- Words like destroy, bounce, spin (to the deck) and exile are only shorthand for what a card does; they are **not keywords**. The game only cares about **from which zone to which zone, how and why**. A card leaving the board goes to its **owner's** zone X.
- A card sent from the field to the graveyard is a single kind of move (the event `PermanentDestroyed` is only its name): it records `from`, `to` and `by` (`rule`: lethal damage, a zone that is gone; `effect`; `cost`), and a rule-sent card is sent exactly like an effect-sent one (Q45). **[proto]**
- Leaving the board ends **all** statuses on the card unless the card text says otherwise (also for card life statuses on bounce). **[proto]**
- Zone HP is disabled until an effect gives a zone HP; effects share one HP bar. **[proto]** (Running out: no rule, see "Zones and columns", 2026-12-05.)
- An effect may create a creature in a zone that is normally illegal for it **only if the card text says so** (The Vine: any usable zone, back row included).

### Targeting

- A legal target meets the requirement written on the card (`from`) **and** `legalTarget(source, x)` (a map can block it). Checked when declared and again at resolution; illegal ones are dropped; the card's flow decides what still runs (no whole-spell fizzle). **[built 2026-12-05, engine stage 6]**
- `affects(source, x)`: what an effect may touch; actions skip the rest (damage, life, move, draw / mill, addMap). **[built 2026-12-05]**
- A resolving spell stays on the stack (resolving) until all its effects are done. It is a legal pick of its own effect only if the effect says so (`upTo(..., types, true)`: offered from the graveyard it is about to enter, and picking itself sends it to the hand instead). Ambush of the Night does not imply itself. **[proto]**
- Effects that pick an Attack ask the player to choose which one when several match (`attackpick` choice: Rage's bonus, Cancel Attack). With one Attack nothing is asked. **[proto]**

### Statuses

- Contradicting modifiers are statuses, folded in list order; **effects that entered later win**. `mod` and `atkMul` fold in list order too (no "auras last" rule). Aura sources are applied oldest first. Rule statuses `cannot` / `can` follow the same order (`Sim.allowed`). **[proto]**
- A card re-entering an aura's range gets a **new** status. **[proto]** The `entered` status stays visible. **[proto]**
- Stack objects (spells, abilities, **Attacks**) also have `statuses[]`; "damage added to an Attack" becomes a status. **[proto]**
- Clouds (King Eye) and unusable zones become statuses **on the zones**. Action points stay their own objects. An Attack is a unique stack object, not a card. **[proto]**
- A damage counter is one instance (one `damage` status). **[proto]**
- A multi-turn effect says which turns count: any turn, its controller's turns only, or the opponent's turns only (`expires:{turns:n, whose:'any'|'self'|'foe'}`). **[proto]**

### Information and logs (anti-cheat)

- **Public to both players:** cards on the board, in graveyards, in exile. **Private to the owner:** deck, extra deck, hand. A card may change that (King Eye hides, Creeping Parasite reveals).
- The Observation a player gets (state, events, logs) contains **only** what is public to that player. `Sim.observe(state, p)` builds it (`js/sim/observe.js`; `Sim.canSee` is the one rule): a card p may not know is an opaque stub (hidden hand / extra deck cards) or not mentioned at all (a card under an enemy cloud, a deck: only its size); ids of hidden cards are hashes of the seed, the viewer and the real id, so the position in the deck list cannot be read back; names in statuses and texts are masked; a pending choice is detailed only for its chooser. `Sim.observeEvents(pre, post, events, p)` does the same for a command's events, `Sim.observeStep` for everything a command tells p (the log is built from it only); an ability whose source p cannot see is hidden like that source. Treat this as a security feature: the host must not send hidden data to a client, so a modified client cannot read it. **[proto; no host sends Observations yet, the view still reads the state]**
- Each player's log shows only what is available to them (the opponent's hand card is "a card"). `revealed` ends when the card leaves the hand (or the extra deck for extra deck cards, or the deck). **[proto]**
- **[proto]** **A card hidden on the board that becomes public in the same command** (a covered card hit and sent to the GY): the log names it only from the line of its move off the board; earlier lines say "a card", and the observed events before that move carry a one-off opaque id (they cannot be tied to the card in the GY).
- **A card looked at in a deck stays revealed while it is in that deck:** L4's "look at the top cards" and "look at the top card" give each card a `revealed` status (to L4's controller, zone `deck`); `canSee` lets that player know it (the board shows it face up on top of the deck, the Observation lists it in `piles[q].deckKnown`). Reordering the deck keeps it; drawing or any other move ends it.
- Logs and statuses share a **200 MB cap**; reaching it **ends the game**: `RULES.historyCap`, estimated from the number of status and log entries (`Sim.historyBytes`: bytes per entry, no serialising); the game becomes a draw by `cap` (a game decided earlier keeps its result), `state.capped` is set and every later command is refused. **[proto]**

### Timing and stack

- Mandatory effects go on the stack first; mandatory effects may be rearranged among themselves. Simultaneous triggers: turn player's first, so the other player's resolve first. **[proto]**
- Slow/Fast is declared **per card**. Abilities cost nothing unless the card says so (they do **not** spend an action point by default). **[proto]**
- **Flash** permanents enter immediately, even with objects on the stack. **[proto]**
- An extra attack (War Drum): the effect that put the card in play resolves; then the Attack goes on the stack; the defender may respond (a Shieldguard played in response enters; the Attack deals damage and goes away; Shieldguard's trigger resolves; then the rest of the stack).
- **Stops:** the opponent gets a stop, then the turn player gets one. Which stops are on is a **per-player** setting, Arena style. **[proto]**
- **Mute counter [UI, proto 2026-11-25]:** double click (double tap) a card you control (board, hand, GY) to put a mute counter on it, again to remove it. While something waits for a response (a stack object, a stop), the automatic pass treats its Quick spells and abilities as Slow ones: it no longer stops the game for them. It is a marker of the host (`ui.muted`), not a game status: the Sim and the other player never see it, and the card can still be used by hand when the game stops for something else.
- **Combat:** entering combat and not attacking is legal. When combat ends the player is back in the main phase **[proto]**. Friendly cards ahead of a back-row attacker do not absorb its damage. ATK = HP + 1 kills and tramples 1. **[proto]**
- **Simulation output:** the sim emits the result of each command as ONE flat (1D) array of events, in the order things happened; the presentation layer reads that array in order so animations play in the right order. **[proto]** (tests: no nested events, a permanent is summoned before its trigger is stacked, an attack is declared before it is stacked)

### Win and end

- If a win effect and a life loss happen together, **whichever resolves first** decides; if they are truly simultaneous the game is a **draw**. Continuing a decided game never changes the result. **[proto]** Leaving a running game: as in Victory. **[proto]**

### Action points and the extra deck

- No cap; a player gets **one point when their turn starts**. Opening hands do not count as drawn. **[proto]**
- Fusion is not a gamble: the game tells the player whether the conditions are met, and the player is responsible for checking they can perform the summon (conditions, materials and every card in hand, board and deck are visible to them). **[proto reveals; the UI hint is partly built]**
- Control: the **owner** stays the owner; the **controller** is the player who plays or controls the card. Spells, abilities and attacks care about the controller unless the text says otherwise. **[proto]** (`card.controller`, `Sim.ctl`; stack objects had `controller` already.)
- "Adjacent" counts cards of both players unless the card says otherwise (Widow Maker: the opponent's adjacent cards only). Same-stat material checks use current values. **[proto]**
- Heaven and Sun: if it leaves play its `vault` statuses are removed and the exiled cards can no longer be retrieved (intended). **[proto]**
