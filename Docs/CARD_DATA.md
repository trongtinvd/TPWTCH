# Card data

How cards are written (see `RULES.md` "Summons"). Rules are data: the engine (`js/engine/`, `ARCHITECTURE.md` "Card engine") has one handler per node, never per card. The node list below mirrors `js/dev/node-catalog.js`; if they differ, the catalog wins.

## Vision (Noita spells and wands)

- Each spell is simple and tested on its own; combinations may produce whatever they produce. Balance is not a technical problem: the engine and validator never block a legal-but-strong design.
- **Card frame**: a data layout + semantic weight. A spell frame is a one-use wand: it holds spells and goes to the GY after use.
- **The summon rule:** summoning puts **the card itself** onto the board; it gains the type "summoned" and is a summon while it is there. Leaving the board it is a plain card again (RULES.md "Summons").
- Spell kinds: **Summon** (the card itself on the board, Noita rock/oil), **Lesser Summon** (not a card, temporary, Noita acid/dynamite), modifiers (change other spells; not designed yet), passives.

## Frames

| Frame                  | Fields (beyond the spell frame)                                                                            | Default spell                              |
| ---------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| **Spell**              | `id`, `name`, `packs`?, `types`?, `art`, `spellHp`, `defaultSpell`, `activate[]`, `trigger[]`, `passive[]` | anything                                   |
| **Summon Enchantment** | + `summonHp`, `token`                                                                                      | starts with `SummonEnchantment` (back row) |
| **Summon Unit**        | + `summonHp`, `summonPower`, `token`                                                                       | starts with `SummonUnit` (front row)       |
| **Extra Deck Unit**    | + `summonHp`, `summonPower`, `summonRule {condition, materials}`                                           | starts with `SummonUnit` (no payment)      |
| **Character**          | `id`, `name`, `packs`?, `types`?, `art`, `spellHp`, `life`, `race {distance, speed, acceleration}`, `activate[]`, `trigger[]`, `passive[]` | none (its spells are its player's)         |

- `id`: `number_name`, readable and unique: `1_red_hummingbird`, `17_l4_the_librarian`; letters, digits, `_`. It is the file name and the capsule, Lesser Summon and deck lookup key, so it **stays when the card is renamed**. Left empty in the builder, Save makes it (the next free number + the name).
- `art`: the card's model, a `.glb` (or a `.png`) path, by default `assets/3dModels/cards/<id>.glb` (the file is the only source; replace it any time, any size fits: it is scaled to its bounding box). Every card picture (lists, inspector, card faces, side view, menu) is drawn from it (`CardArt` in js/view/card-view.js); a missing or unreadable file shows a grey block with a question mark. The Card Builder offers the files the cards use, a typed path, or a file from the computer (Save writes it to `assets/3dModels/cards/`, a PNG to `assets/cardArt/`, when the project folder was picked; else it is downloaded). Suite `card-art` checks every card's file.
- `packs` (optional): a list of texts, the collections the card is in (like MTG sets or Yu-Gi-Oh packs; a card can be in several). For now they only sort and filter the deck editor's card list (the filter shows a card under each of its packs; sorting by pack uses its first pack A-Z). Each one non-empty, none twice. Missing or empty = no packs, and the file leaves it out. Every card made before packs existed is in `beta`.
- `types` (optional): a list of texts, the species, jobs, titles .. a card has (`hasType` reads them). Each one non-empty, none twice. Missing or empty = no types, and the file leaves it out. The Card Builder suggests the types the cards already use and the names in the type vocabularies (`config/types/`, see "Type vocabularies" below); a typed text that is in no list is fine too.
- **Printed fields are fixed values** (name, types, art, HPs, power) so the deck editor, search, singleton check and card text can read them outside a game. In-game changes come only from wrappers (statuses), e.g. `rename`, `buff`.
- **Locked default spell**: on Summon Unit / Enchantment frames it must start with the frame's Summon node; more statements may follow (War Drum).
- `defaultSpell` runs when the card resolves. "Normal summon" = the default spell of a summon frame. Other ways to summon (Scheiren's "summon herself, send, mill") are separate activate spells.
- **Character** (the avatar update, owner 2026-12-18; RULES "Avatars"): an avatar, never in a deck; a game's `cfg.avatars = [id, id]` gives each player its spells (a `spellsOf` map that never ends), its `life` (unless the game gives one) and its `race` (unless the game gives one or `noRace`). Its spells have no `in` (they are its player's). Exactly one spell of each **role**: `role: "value"` on a trigger (its event: the player's turn starts), `role: "combat"` and `role: "passing"` on activates; a role is only allowed on a character, a missing one is an unfilled slot (a draft), two is an error. Role spells have no stack HP; Value and Combat are once per turn. `endTurn(who)` is only allowed in a Passing spell, `onTurnStart` only in a Value spell (a card check error; other cards use `onRoleSpell(whose, value, resolved)`). Reading role spells (owner 2026-12-19): `roleOf(what)` (`value` / `combat` / `passing`, "" for anything else), `roleSpells(who, role, put | resolved)` (how many times this turn), `eventSource()` (inside a trigger: the stack object whose resolution the event happened in); `activateRole(who, role)` puts the player's Combat or Passing spell on the stack for free (cost not paid, once per turn ignored). The file stays in `cards/` like any card. Card Builder (owner 2026-12-19): the Character frame adds the three role spells (Value: a trigger on `onTurnStart(me)`; Combat; Passing ending with `endTurn(me)`) as fixed slots, and drops them when the frame changes; "Use as P1's / P2's avatar" (once the card is complete) starts a new builder game with the draft as that seat's avatar (`EngineMatch.create` `avatarCard`).
- `capsule` (optional): `true` = a card only other cards use (a capsule like `47_amass_cadet`, or the holder of spells given by a `spellsOf` map like `48_back_in_1_turn`). Never in a deck or a pile; any frame. Left out when false.
- **Lesser Summons** = a Summon Unit / Enchantment frame with `token: true`: not deckable, only made by `SummonLesserUnit(cardId)` / `SummonLesserEnchantment(cardId)`, looked up like a capsule. A non-token card of the same frame works too: a Lesser copy of it.
- **Extra Deck Unit**: `summonRule.condition` is a pure number expression (e.g. `greaterThan(history(me, draws, game), 7)`). `summonRule.materials` = one slot per material `{name, where}`; `where` says only **what** the material is (a predicate on `param(name)`; it may read the slots before it), e.g. `a: isUnit(param(a))`, `b: equal(printedHp(param(b)), printedHp(param(a)))`. Summoned by another spell (a fusion's `castFree`), its default spell is just `SummonUnit(_, main)`. **Cast on its own** (owner 2026-12-17): a default spell with `in: ['extra']` is cast from the extra deck like a hand card, and it pays or picks its own materials: in the **cost** (`materials()`, Baronne, Underworld Goddess) or picked at resolution in a param guarded by `castWithoutCost(self)` (Time Thief, Bagooska), because `castFree` skips only the cost / condition and runs the params again (the Card Builder warns about a `target` param here). The effect may start with `Then(a pure check, SummonUnit ..)`: the materials are gone at resolution = no summon, the card goes to the GY (a failed summoning cast).
- **Fusions**: the fusion card says where materials come from, who picks and what happens to them. `extraDeckRule(card, from)` = the condition holds and every slot can be filled with different objects of `from`. `materials(chooser, card, from)` = one pick per slot at resolution (only picks that can still be completed; empty when the rule is not met). Pattern: `fu = target(me, filter(cards(me, extra), extraDeckRule(it, FROM)), 1)`, `Then(move(materials(me, #fu, FROM), exile), castFree(#fu, both))`. Targeting a card in an extra deck reveals it to both players. The target is checked again at resolution: the rule lost = nothing is paid.
- **Include and material maps**: `extraDeckRule(card, from, include)` / `materials(chooser, card, from, include)`: the optional `include` set must be among the materials (a Tearlaments card fusing with itself). Every slot check goes through the engine function `materialFits(candidate, extraCard, slot)` (slot 1 = the first; base = the slot's own predicate), so a `passiveMap` on a card changes only the checks about it: `passiveMap(self, materialFits, 0)` = never a material (Kaleido-Heart); `or(prev(), namedSlot(callArg(2), callArg(3)))` = also fits any slot that names a card (King of the Swamp). `namedSlot(card, n)` = the slot's predicate reads a name (uses `name`).
- **Materials history**: the move of materials is marked `{as: material, pays, job}`, the cast made by the same spell carries the same `job`, the summon keeps its `cast`; `materialsOf(summon)` reads them, so each summon has only its own. A card cast on its own that pays its materials in its cost (or picks them at resolution and puts them beneath itself) gets the job that marked them as `castJob` (owner 2026-12-17): `materialsOf` reads them the same way; the summon covered by a `top` summon is marked too when it is one of them.
- **Cards or summons as materials**: piles hold cards, the board holds summons (summoned cards: `isFrame` still sees their frame). A rule that should take both says `or(isUnit(x), isFrame(x, summonUnit))`.

## Spells

Every spell has a structure; the builder shows only the fields of its kind.

```
{ name, kind: default|activate|trigger|passive,
  speed,            // default: Slow|Quick; activate: Slow|Fast
  hp,               // stack HP (activate, trigger); the card's spellHp for the default spell
  oncePerTurn,      // activate, trigger: read from history, see RULES "Triggers"
  when, may,        // trigger only: the event node; may = optional (default true; false = mandatory): the player who puts it on the stack answers yes / no
                    // a default spell may have a when too: cast as a trigger, only when that event happens (always optional; RULES "Triggers")
  oneOrMore,        // optional, trigger (or a default spell cast as one): once for all its events until they go on the stack; eventObj = all
  cond,             // Condition: a number expression, no action nodes (not on triggers: a trigger's condition is its event's `if`)
  cost: [..],       // Cost; paid when put on the stack, kept if countered
  params: [{name, value}],   // real parameters, e.g. target = target(me, summons(foe, board, all), value(1), required)
  effect: [..],     // statements, read top to bottom
  in: [hand|board|support|gy|exile|deck] }   // activate, trigger, passive
```

- **Where a spell works**: every spell is the card's, and a summoned card is that card, so `in` alone says where a spell works (`board` = while it is a main summon, `support` = beneath one). There is no `on` field any more (an old one is a validator error). Defaults: summon frame `in: [board]`; spell frame `in: [hand]`. A spell card is never summoned, so its spells are never `in: board / support`.
- A spell works only while its object is in one of its `in` places.
- A card whose activate spell runs `SummonUnit` from hand goes from the hand onto the board itself (Shieldguard's Swap In).
- Passive spells hold only Passive nodes and never use the stack.
- **Parameters and fallback.** A spell reads its parameters with `param(name)` (shorthand `#name`). A parameter that was not passed is empty (falsy), so a spell can fall back to another value: `fallback(a, b)` returns a if it is truthy, else b. Example: `dealDamage(fallback(#target, player(me)), 3)` reads "deal 3 damage to you" on its own card, and "deal 3 damage to the target" when a capsule passes `target`. The card text generator prints the fallback branch on the card and the passed value in a capsule. Notes: a passed target that became illegal is empty, so it falls back too; a card that must not fall back guards it: `if(setParam(target(..), "@param"), capsule("spell name", @param), 0)` runs the capsule only when the target is still legal. A number passed as 0 is falsy, so it falls back too; that is fixed per card (the card passes what it needs, e.g. `setParam(..)` around the capsule), not by an engine rule.
- **Condition** is checked once, when cast (the spell is put on the stack, so it does not count itself in hand). A resolution-time check is an `if` inside the effect.
- **Targets, modes and costs** are settled when put on the stack (Yu-Gi-Oh way). At resolution each `target` is checked again against its whole `from` set and `legalTarget` (moved away, or still there but no longer matching, e.g. control switched: illegal); illegal ones are dropped and never asked again. A step left with nothing does nothing (returns 0); what runs next is the card's flow (`Then` stops, `Combine` goes on, `if` takes the else branch, `force` runs anyway). The engine never fizzles a whole spell. A required target with no legal option: the spell cannot be put on the stack. `pick` is chosen at resolution and is not targeting (`legalTarget` does not apply).
- **Question texts**: `pick`, `target`, `any` and `mode` take an optional last text, e.g. `pick(me, cards(me, gy), 2, "Select two cards to return to your hand")`, `mode(cond, do, "0+: draw a card")`. It is never run and is not part of a written description's hash. The chooser sees it as it is (write it so it reads right for whoever chooses); without one the engine words the statement holding the node (a mode: what the mode does), with me / foe swapped when the controller's foe chooses. A bare statement used as a mode has no text: wrap it in `mode(value(1), do, text)` to give it one.
- Pay life can kill you (paying to -1 loses). Stack HP 0 resolves, -1 countered (when it would resolve, not at once); players alive at 0, lose at -1.

## Expressions

Every effect, cost, condition, value and target is an **expression tree in prefix order**, stored as nested JSON arrays (first item = node id, rest = arguments; numbers and texts are `value(n)` / `string(t)` nodes or inline enum/literal arguments):

```
["dealDamage", ["target", "me", ["summons", "foe", "board", "all"], ["value", 1], "required"], ["value", 3], "normal"]
```

Text form printed by the builder and logs (`toText`): `(dealDamage (target me (summons foe board all) (value 1) required) (value 3) normal)`; `_` = an empty optional slot. The whole expression can be printed to the log. This doc writes `f(a, b)` for readability and often drops `value(..)` around numbers.

**Conventions**

- Everything returns a number at run time: 0 / empty set = falsy. The validator still has real types and rejects wrong ones.
- Types: `action`, `num`, `str`, `obj` (one object), `set`, `player`, `passive`, `event`, `arg`; `param` = any (real type known at load). An action slot also takes a num (Then guard); a num slot refuses actions except the `bit` / `countBits` masks. Conditions (`cond`, summon rule) refuse any action node.
- `and`, `or`, `not`, `equal`, `greaterThan`, `lessThan` return 1 / 0.
- `Then(a, b ..)`: runs a; if truthy runs b, and so on; returns 1 if the last step was truthy, else 0.
- `Combine(a, b ..)`: runs all, returns a bitmask of the steps that succeeded, first argument = highest bit (`Combine(a, b)` with only a = `0b10`). Max 31 steps. Read with `bit(mask, i)` (0 = last step), `countBits(mask)`; "all succeeded" = `equal(countBits(..), n)`.
- One `move(set, zone)` replaces toGY / toHand / exile (the editor may show friendly aliases). Moving a Summon to hand or deck does nothing: it stays, and the move counts as not happened (a `Then` chain stops). A Lesser Summon that leaves the board vanishes.
- `cards(..)` never counts summons; summons have their own set node `summons(..)`. Summons are only on the board, in the GY or in exile.
- History is generic: `history(player, kind, game|turn)`.
- Math: `pow` (not `power`, which is the stat); division and stat values round down, toward minus infinity (`-7 / 2 = -4`); bad input (÷0, sqrt of negative, log of 0) gives 0. Every node must handle any valid input (empty set, dead object, 0 or negative numbers, a target that left).

**Expression-system rules**

- **Never mutate stored trees.** A value = printed base + the ordered list of wrappers (`statuses[]`), folded in order. Removing the source removes its wrapper.
- **Transforms are maps, not rewrites**: see Engine functions and maps. Maps from outside a spell touch only engine functions and action / value nodes, never a raw `add` inside a damage formula.
- **Capsules** (Noita void egg): `capsule(spellId, arg(name, value) ..)` runs another card's default spell (or the card's own default spell, from one of its other spells: Lightning Bolt's Flashback). Cycles: only capsule nodes are inlined, and only default spells can be capsuled, so every loop goes through default spells; the inliner keeps the path of capsule ids above it and refuses an id already on it (a default spell starts with its own id on the path, the card's other spells start empty). A default spell that capsules its own card, directly or through other cards, is refused at load. At load every capsule is inlined with its parameters filled, so the engine and log only see the flat spell. The validator builds the capsule graph and rejects cycles and inlining past the engine limit (200 MB or 10 s, whichever comes first); the same spell capsuled twice is fine (each use is a copy). Capsules reference ids, not names; editing a spell changes its users at the next load, and their tests re-run. Example: Double fire ball = `Duplicate(capsule(fireBall))` (Duplicate = a map on `cast`, see below).
- **Checks** (owner 2026-12-15): `check(spellId, arg(name, value) ..)` is the capsule for values, a node of its own. The check card (usually `capsule: true`) has one default spell statement that only reads the game (no action node, no question); its parameters have default values. At load the statement is put in place of the node, each parameter replaced by the tree passed for it (read where the check stands: `check(x, arg(x, it))` inside a filter reads each object) or by its own default; no spell parameters are made, so a check works in conditions, trigger events and filters. Refused at load: more than one statement, an action or question inside, an unknown parameter, a cycle, a passed tree reading `it` / `outer` that would land inside the check's own filter / all / any.
- **Granting spells** (owner 2026-12-22): `spellsOfKind(what, all/activate/trigger/passive, name?)` = the spells the objects have now (references), for a map on `spellsOf`: `passiveMap(x, spellsOf, union(prev(), spellsOfKind(y, trigger)))` while a passive works, or `addMap(..)` until something ends.
- **Secrets and copies** (owner 2026-12-22): `secretly(me / foe, do)`: the maps `do` puts and the picks it asks are known to that player only. `loseThis()`: the object loses the granted spell that is running (a trap that works once; as a cost). `copySpell(what)`: copies of cards on the stack, new targets, nothing paid. `summonLesserCopy(what)`: a Lesser Summon of each object's card. Engine rule `castControl(card, player)`: who controls a card once it was cast. A spell's `in` may name `stack` (Duplicate).
- **Live references** (owner 2026-12-15): `capsule`, `check` and `printedSpells` keep the card id in the card file; nothing is copied. Changing that card changes every card using it at the next load. A written description notes the cards it reads, `caps: {id: hash of that card's spells}`, so a change there marks it outdated (builder: "capsule X changed"; the shipped-cards test fails) until it is written again or confirmed ("Still right").
- **Fuzz test** (built, `tests/fuzz.js`): random cards built from the implemented nodes play seeded random games; invariants after every command (no crash, integer HP, card counts kept, every object in one place, nobody stuck, replay is deterministic). Details in ARCHITECTURE.md.
- **Reads never change the game**: conditions, material predicates, **passive spells and trigger events** (`when`, its `if` included) may not hold an action node anywhere inside (also not hidden in a `fallback` / `map` slot), because they are read again and again. Exception: slots holding statements run later (`replacement` instead, `replaceSpell` with, `extendSpell` also). Validator errors: "a passive can’t change the game: X", "a trigger event can’t change the game: X".

## Engine functions and maps

How passives, transforms and modifiers work. Nothing is rewritten: every name is looked up in a **dictionary**, and effects change what a name points to.

**Engine functions.** Every card node (actions, values) **and every engine check** is a named function in the dictionary. The engine (combat, draw phase, targeting, the UI, the bot) reads only through it, never around it. Engine checks so far:

| Function                                                                               | Used for (examples)                                                                           |
| -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `power`, `hp`, `name`, `hasType`, `stackHp`                                            | stat and text changes                                                                         |
| `apCost(spell)`, `speedOf(spell)`                                                      | cost changes, Flash                                                                           |
| `canAttack`, `mustAttack`                                                              | can't attack / must attack                                                                    |
| `legalTarget(x, source, running, player)`, `resolveTarget(x, from)` | can't be targeted (Mudragon, Bagooska, Spirit of the Sand's red shield), King Eye clouds passing effects. x first (owner 2026-12-17): a `passiveMap` on x changes only the checks about it; source = whose spell, running = the stack object resolving now (none while put on the stack, for a passive or a rule), player = who plays it |
| `affects(x, source, running, player)`                                                  | what an effect may touch (every action skips the rest; a target it may not touch stays legal). Unaffected by the foe's stack spells that do not target it (Underworld Goddess, Spirit of the Sand's blue shield): refuse when `count(callArg(3))`, the foe plays it and x is not in `targetsOf(callArg(3))`; passives are never stack objects |
| `canMove(x, to, source, running, player)`                                              | may an effect move x there (Bagooska: the foe's effects never move it to the GY); asked by effect moves only, not costs or rules (deaths) |
| `zoneUsable(zone)`, `rowFor(summon)`, `adjacent`                                       | unusable column, back-row units, Widow adjacency                                              |
| `spellsOf(x)`, `spellWorks(spell, zone)`                          | lose / gain / copy spells, where a spell works (`addMap(x, spellsOf, noObjects, ..)` = no spells; `noObjects` is the empty set) |
| `dealtDamage(source, to, n)`                                      | after each damage, 0 included (Avatar of Rabies)                                              |
| `gainedLife(player, n)`                                         | right after a player gains life, at once (Ajani Resolute's passive)                           |
| `summonAs(player, cardId)`                                      | what a unit summon of that player makes; another id = a Lesser Summon of it (Draconic Visitor) |
| `diesAtLethal(summon)`, `attackIsDirect(summon)`                | the `indestructible` / `attacksDirectly` passives                                             |
| `materialFits(candidate, extraCard, slot)`                      | can this object fill this material slot (Kaleido-Heart: never; King of the Swamp: named slots) |
| `canArrive(player, object)`                                    | can a main summon arrive on the board for this player (El Shaddoll Winda: once a turn) |
| `canActivate(object)`                                          | may its controller activate its activate spells now (1; a player = its index; Prisoner's lock) |
| `attackSpeed(player)`                                          | `none` / `slow` / `fast`: when that player's summoned units attack (the avatar's Combat rules) |
| `canStrikeBack(summon, attacker)`                              | may a summon hit by an attack strike back (1; Prisoner: not the foe's summons)               |
| `resolves(x, object)`                                          | asked when a stack object would resolve, first x = the object, then x = its controller (1; 0 = countered: it leaves the stack and does nothing. Deep Sea Shark: a map on the foe player that counters their next Combat spell and ends itself, `and(not(and(sameText(roleOf(callArg(2)), "combat"), unmap())), prev())`; `unmap()` gives 1 when it ends the map) |
| `mainLeft({main, zone})`                                          | the supports when their main left (Shieldguard)                                               |
| `drawCount(p)`, `handLimit(p)` | extra draws, hand size |
| `controller(x)`, `printed(x)`                                                          | control switch, "is a copy of"                                                                |
| `visibleTo(x)` = the players who can see x                        | hidden zones (King Eye), reveals                                                              |
| `loses(player)`, `cast(spell)`, `summons(..)`                                          | can't lose, Duplicate, "counts as two"                                                        |

**Maps.** A map points a name to another function: `{add: subtract}`, or to a capsule: `{add: capsule(mySubtract)}`.

- The new function gets the **previous** function plus the arguments. So "+1 power" = `power(x) → prev(x) + 1` when x is in the set, else `prev(x)`.
- **Same signature**: the target takes the same arguments and returns the same type (validator). Variadic nodes map only to variadic ones (`subtract` becomes variadic: a − b − c ..). A capsule target declares matching params.
- **Where maps come from**, outermost last: board passives → statuses on an object → wrappers on one spell → inline `map(..)` in an expression.
- **Inline maps** may remap anything, math included (the designer wrapped that part on purpose). **Outside maps** (passives, statuses, modifier cards) may remap only engine functions and action / value nodes, never Math, Flow or Meta nodes.

**Rules**

1. **Newest wins.** Newer wraps older: `B(A(base))`. A map can only affect what is inside it (older maps), never a newer one. The order cards were played is part of the game.
2. **No self-loops.** A map's target is looked up in the dictionary where the map was declared, so `{add: capsule(x)}` where x uses `add` calls the old `add`.
3. **Once per event.** Each map changes an event at most once (the event remembers which maps changed it), so "instead" maps can't ping-pong. Endless loops are only possible through triggers (they use the stack, e.g. a Sanguine Bond + Exquisite Blood style combo).
4. **Allow against forbid:** newest wins, like everything else.
5. **Two steps.** (a) Spells: each object's spell list is folded from its wrappers (disable, grant, replace, extend); disables go newest first, and an active one removes older wrappers. Conditions in this step read **printed** values. (b) Values: only passives that survived (a) add their maps.
6. **Granted passives are local.** A passive granted by a map lives inside that map's dictionary and takes its time position; it disappears with it. Grants inside grants stop at the engine limit (200 MB or 10 s, whichever comes first); past it the game stops nesting and logs a warning.
7. **Self-reading values** (a value asked for again while it is being worked out) return the base value: always ends, same result every time. Confusing combos are avoided when designing cards, not blocked by the engine.
8. **Cache** each result per game state; any change clears it.
9. **Log** shows the chain: `power(Wolf): 3 → +1 War Drum → ×2 Black Hawk = 8`; a remapped call shows `add→subtract(3, 3) = 0`.

- **Lazy prev:** the older meaning runs only when the map's `to` reads `prev`; a `to` that never reads it **replaces** the call. `unmap()` (Meta) inside a `to` removes that map status (a one-time map: Deep Sea Shark). Maps can sit on players too.

**How the dictionary is read**

- **The game dictionary** = the base functions, then the passives and the map statuses, oldest to newest (newest wins). A passive works on the board for a main summon, and anywhere else only where its `in` names the place; its time is when its object entered the board, or its latest move off the board. A map status's time is its seq (the game clock shared with events). It is live: a spell reads the passives and statuses as they are at each step.
- `power` / `hp` of a set = the sum; a stat map skips objects without that stat (enchantment power, supports). A passive's sets and numbers are read when asked (a summon entering later is buffed), in the dictionary below it. Stat maps (`buff`, `setBase`, an `addMap` on power / hp) apply per object; any other map applies when its call's first argument holds one of the map's objects (or zones, players).
- `addMap(what, name, to, until: passingResolved|passingPut|leaves|never)` gives a map status: `to` is read where the map is, `prev` inside it is the value before the map (Black Hawk = `addMap(x, power, multiply(prev, 2), passingResolved)`). `map(name, to, expr)` (Meta) maps a name only inside `expr`. `fallback(a, b)`: a if truthy, else b.
- The Passive nodes (`buff`, `setBase`, `rename`, `cantAttack`, `indestructible`, `attacksDirectly`, `passiveMap`) are friendly names for maps on the functions above. Not built yet: `disableSpells`, `grantKeyword`, `replaceSpell`, `extendSpell`, `replacement`, `mustAttack`.
- **Triggers** (`js/engine/triggers.js`): every move is matched twice (before: the moved object at its old place, after: at its new one); other events (damage, life, turn start, combat start / end, attack ...) are matched once when they happen. A spell works where its `in` says (default: summon frame board, spell frame hand). Matches wait in `st.pending` until a player would get priority. Sets in `when` (and its `if`) are read at each look, so `onDies(summons(..))` sees the dying summon. `eventObj(subject)` = the event's object, `eventObj(source)` = what caused it; `eventAmount` = the damage / life amount, 1 for a move.
- **Control and shift:** `Board.ctl(ctx or state, id)` reads `controller` in a dictionary (triggers, `onCast` and `summons(me / foe)` use the game dictionary; a passive gets its controller from the dictionary below it). `gainControl` skips summons off the board or already controlled by that player (none left: 0); `until` default `leaves`. `shift(what, zone, mode)`: only a main moves, with its supports; legal = adjacent (dictionary), no main, `zoneUsable`, the summon's `rowFor` row, either side; the spell's controller picks; `mainLeft` is not run. `closestZone(from, set)`: grid distance, all ties in set order.
- **Hand and randomness:** `discard(who, n)`: each player picks n cards of their own hand (all if fewer), hand → GY `as: discard`. `shuffle(who)` and `shuffled(set)`: seeded (`cfg.seed`; generator state `st.rng`). `shuffled` works only where it runs once (an effect, a cost, a target's set, what an `addMap` is put on, a map on a function that acts): the card check refuses it in a condition, a trigger event, a passive and the "to" of a map on a value, which are read again and again (owner 2026-12-22). `nth`: objects all in one pile (or the stack) by position; a mixed set by the move that put each one there. `stackObjects(any / spell / ability / trigger / attack)`.
- **Zone HP:** a zone has `hp` only (no power); `maxHp` base 0 = no bar. Stat maps on a zone change its one shared bar; `dealDamage` / `removeDamage` act on a zone whose `maxHp` > 0. Nothing happens when it runs out (the effect that gave the bar decides); attacks do not hit it.
- **Open:** a forced endless trigger loop nobody can stop (today only the 200 MB log cap would end it; MTG calls it a draw).
- **Not built (owner 2026-12-16: skipped, probably unused): "unaffected by other spells and passives".** Newest wins means an older passive cannot undo a newer map, so it needs two things: an `original()` node in a map's "to" (the base meaning, like `prev()` but the bottom layer; `Dict.baseLookup`) and passives / map statuses dropping the objects that `affects(their source, x)` refuses, read below them. Then an `unaffected(what)` passive maps `affects` (refuse every other source) and every function about `what` to `original()`. Counters and damage are statuses, not maps, so they stay.

## Nodes

Enum choices are written `a/b`.

**Summon** (Make Summons (persistent) and Lesser Summons (vanish when they leave the board))

| Node                                                 | Returns | Does                                                                                                                             |
| ---------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `SummonUnit(zone: set?, role: main/support/top)`     | action  | Moves **this card** (the one whose spell runs, from wherever it is) onto the board as a unit, in a zone picked from the set (empty = an empty front zone). Summon Unit / Extra Deck Unit frames only. |
| `SummonEnchantment(zone: set?, role: main/support)`  | action  | Moves **this card** onto the board as an enchantment, in a zone picked from the set (empty = an empty back zone). Summon Enchantment frame only. |
| `SummonLesserUnit(cardId: "str", zone: set?, name: str?)` | action  | Creates the Lesser Summon of the token frame with this id (looked up like a capsule). Vanishes when it leaves the board. name: it is printed with this name instead (amass X). |
| `SummonLesserEnchantment(cardId: "str", zone: set?)` | action  | Creates the lesser enchantment of the token frame with this id, in the back row. Vanishes when it leaves the board.              |

**Effect** (Change the game: draw, damage, life, move, counters..)

| Node                                                                   | Returns | Does                                                                                                                                                                                   |
| ---------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `draw(who: player, n: num)`                                            | action  | The player draws n cards.                                                                                                                                                              |
| `mill(who: player, n: num)`                                            | action  | The top n cards of the deck go to the GY.                                                                                                                                              |
| `discard(who: player, n: num)`                                         | action  | The player discards n cards of their choice.                                                                                                                                           |
| `dealDamage(to: set, n: num, mode: normal/nonLethal/temporary/combat)` | action  | Deals n damage to each object. **[built, stage 5]** the engine also takes a list of flags (any mix); the builder still offers one.                                                     |
| `removeDamage(from: set, n: num)`                                      | action  | Removes n damage from each object.                                                                                                                                                     |
| `gainLife(who: player, n: num)`                                        | action  | The player gains n life.                                                                                                                                                               |
| `payLife(who: player, n: num)`                                         | action  | The player pays n life. Paying to -1 loses the game.                                                                                                                                   |
| `move(what: set, to: gy/hand/deckTop/deckBottom/exile/extra/board)`    | action  | The only zone change (destroy / bounce / spin / exile are words for it). A summoned card goes to its owner's pile as a plain card. A Lesser Summon that leaves the board vanishes. `board`: a unit / enchantment / extra deck unit card from any pile (not the stack) is summoned by the spell's controller. |
| `addCounter(to: set, kind: "str", n: num)`                             | action  | Puts n counters of a kind on each object.                                                                                                                                              |
| `removeCounter(from: set, kind: "str", n: num)`                        | action  | Removes up to n counters of a kind.                                                                                                                                                    |
| `hitStack(what: set, n: num)`                                          | action  | Damages a stack object (HP 0 resolves, -1 countered when it would resolve). No effect on an Attack.                                                                                                          |
| `attack(attacker: set, target: set)`                                   | action  | The summon attacks the target (an Attack stack object).                                                                                                                                |
| `cancelAttack(what: set)`                                              | action  | Removes the Attack from the stack.                                                                                                                                                     |
| `gainAP(who: player, n: num)`                                          | action  | The player gains n action points.                                                                                                                                                      |
| `spendAP(who: player, n: num)`                                         | action  | The player spends n action points (a cost).                                                                                                                                            |
| `reveal(what: set)`                                                    | action  | Reveals the cards to both players.                                                                                                                                                     |
| `shuffle(who: player)`                                                 | action  | Shuffles the player’s deck.                                                                                                                                                            |
| `win(who: player)`                                                     | action  | The player wins.                                                                                                                                                                       |

**Passive** (Continuous effects. Only in passive spells)

| Node                                                            | Returns | Does                                                                                |
| --------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------- |
| `buff(what: set, stat: power/hp, n: num)`                       | passive | The objects get +n to the stat while this applies (a wrapper on the printed value). |
| `setBase(what: set, stat: power/hp, n: num)`                    | passive | The objects have the stat equal to n (later wrappers still apply).                  |
| `grantKeyword(what: set, keyword: Flash/Retaliate/Duplicate)`   | passive | The objects have the keyword.                                                       |
| `disableSpells(what: set, which: all/activate/trigger/passive)` | passive | The objects’ spells of that kind do nothing (crossed out).                          |
| `replaceSpell(what: set, spell: "str", with: action ..)`        | passive | The named spell of the objects does these statements instead.                       |
| `extendSpell(what: set, spell: "str", also: action ..)`         | passive | The named spell of the objects also does these statements after its own.            |
| `replacement(if: event, instead: action ..)`                    | passive | If the event would happen, these statements happen instead.                         |
| `rename(what: set, name: "str")`                                | passive | The objects’ name is this name.                                                     |
| `cantAttack(what: set)`                                         | passive | The objects can’t attack, by an effect neither.                                     |
| `indestructible(what: set)`                                     | passive | The objects don’t die for having HP -1 or less (a spell can still move them to the GY). |
| `attacksDirectly(what: set)`                                    | passive | The objects’ attacks skip both rows and hit the foe.                                |

**Trigger event** (What a trigger spell waits for (its "when" slot))

| Node                                                                                                                                               | Returns | Does                                                                                                                        |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------- |
| `onEnter(what: set)`                                                                                                                               | event   | When one of the objects enters the board.                                                                                   |
| `onLeave(what: set)`                                                                                                                               | event   | When one of the objects leaves the board.                                                                                   |
| `onDies(what: set)`                                                                                                                                | event   | When one of the objects goes from the board to the GY.                                                                      |
| `onAttack(what: set)`                                                                                                                              | event   | When one of the objects attacks.                                                                                            |
| `onDamaged(what: set, by: any/combat/effect)`                                                                                                      | event   | When one of the objects takes damage.                                                                                       |
| `onGainLife(who: player)`  | event | When the player gains life (event amount = how much). |
| `anyEvent(events: event ..)`  | event | When any one of the events happens ("when this enters or dies"). |
| `onTurnStart(whose: player)` | event | At the start of the player’s turn: only in a Value spell. |
| `onRoleSpell(whose: player, role: value/combat/passing, when: put/resolved)` | event | When the player’s Value / Combat / Passing spell is put on the stack or resolves (the turn-start, combat and turn-end cards). |
| `onDraw(who: player)`                                                                                                                              | event   | When the player draws a card.                                                                                               |
| `onCast(who: player)`                                                                                                                              | event   | When the player puts a spell on the stack.                                                                                  |
| `onMove(what: set, from: any/board/main/support/hand/deck/extra/gy/exile/stack, to: any/board/main/support/hand/deck/extra/gy/exile/stack/vanish)` | event   | When one of the objects changes place (shift and main ↔ support included). onEnter / onLeave / onDies are shorthands of it. |

**Flow** (Then, Combine, if, all, any, repeat: combine simple spells)

| Node                                              | Returns | Does                                                                                                                |
| ------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------- |
| `Then(do: action ..)`                             | action  | Runs a; if truthy runs the next, and so on. Returns 1 if the last step ran truthy, else 0.                          |
| `Combine(do: action ..)`                          | action  | Runs all; returns a bitmask of the ones that succeeded (first = highest bit, max 31). Read it with bit / countBits. |
| `if(cond: num, do: action, else: action?)`        | action  | Branch on a number (non-zero = true), read when it runs.                                                            |
| `all(in: set, do: action)`                        | action  | Runs "do" once per object of the set ("it" = that object).                                                          |
| `any(who: me/foe, from: set, n: num, do: action)` | action  | all(pick(who, from, n), do).                                                                                        |
| `repeat(times: num, do: action)`                  | action  | Runs "do" n times (values read again each time).                                                                    |

**Sets & targets** (Targets, picks and sets of game objects)

| Node                                                                             | Returns | Does                                                                                                            |
| -------------------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------- |
| `self()`                                                                         | obj     | The card or summon this spell is on.                                                                            |
| `it()`                                                                           | obj     | The current object of all / any / filter.                                                                       |
| `player(who: me/foe/active/nonActive)`                                           | player  | One player, seen from this spell’s controller.                                                                  |
| `target(chooser: me/foe, from: set, n: num, need: required/optional)`            | set     | Chosen when put on the stack (Yu-Gi-Oh way). At resolution: those still in `from` and legal; never asked again. |
| `pick(chooser: me/foe, from: set, n: num)`                                       | set     | Chosen at resolution (the UI or bot answers).                                                                   |
| `summons(of: me/foe/any, at: board/gy/exile/any, role: all/main/support/lesser)` | set     | Summons: only ever on the board (`gy` / `exile` give nothing). Cards in piles: `cards(..)`.     |
| `cards(whose: player, pile: hand/deck/gy/exile/extra)`                           | set     | The cards in a player’s pile. Never counts summons.                                                             |
| `zones(of: me/foe/any, row: front/back/any, state: empty/occupied/any)`          | set     | Board zones.                                                                                                    |
| `stackObjects(kind: any/spell/ability/attack)`                                   | set     | Objects on the stack.                                                                                           |
| `filter(set: set, where: num)`                                                   | set     | The objects of the set for which "where" is non-zero ("it" = the object).                                       |
| `adjacent(what: set)`                                                            | set     | Zones / summons next to the objects (both players).                                                             |
| `eventObj(part: subject/source)`                                                 | set     | In a trigger: the object of the event, or what caused it.                                                       |

**Values** (Read a number or a text from the game)

| Node                                                                                                                                                | Returns | Does                                                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------- |
| `value(n: "num")`                                                                                                                                   | num     | A constant number.                                                                                                         |
| `string(text: "str")`                                                                                                                               | str     | A constant text.                                                                                                           |
| `isUnit(what: set)`                                                                                                                                 | num     | 1 if every object is a unit summon, else 0.                                                                                |
| `isEnchantment(what: set)`                                                                                                                          | num     | 1 if every object is an enchantment summon.                                                                                |
| `isSummon(what: set)`                                                                                                                               | num     | 1 if every object is on the board as a summon (a summoned card or a Lesser Summon; same as `hasType(x, "summoned")`). |
| `isLesser(what: set)`                                                                                                                               | num     | 1 if every object is a Lesser Summon.                                                                                      |
| `isIn(what: set, place: board/hand/deck/gy/exile/extra/stack)`                                                                                      | num     | 1 if every object is there.                                                                                                |
| `hasType(what: set, type: "str")`                                                                                                                   | num     | 1 if every object has the type. `"summoned"`: every summon on the board has it.                               |
| `row(what: obj)`                                                                                                                                    | num     | Front 0, back 1.                                                                                                           |
| `column(what: obj)`                                                                                                                                 | num     | Column 0-4: thumb, index, middle, ring, pinky (each player’s right hand). The same for both players: same column = facing. |
| `history(who: player, kind: draws/casts/summons/mainSummons/deaths/unitDeaths/toGy/damageDealt/damageTaken/lifeGained/lifePaid/mills/discards/attacks/moves, scope: game/turn)` | num     | How many times it happened to the player this game / turn.                                                                 |
| `life(who: player)`                                                                                                                                 | num     | The player’s life.                                                                                                         |
| `actionPoints(who: player)`                                                                                                                         | num     | How many unspent action points the player has now (War Drum).                                                              |
| `power(what: set)`                                                                                                                                  | num     | Power (the sum for several), rounded down.                                                                                 |
| `hp(what: set)`                                                                                                                                     | num     | Current HP (the sum for several).                                                                                          |
| `stackHp(what: set)`                                                                                                                                | num     | The stack HP of stack objects.                                                                                             |
| `counters(what: set, kind: "str")`                                                                                                                  | num     | Counters of a kind (the sum).                                                                                              |
| `count(set: set)`                                                                                                                                   | num     | How many objects are in the set.                                                                                           |
| `name(what: obj)`                                                                                                                                   | str     | The object’s name (after rename wrappers).                                                                                 |
| `owner(what: obj)`                                                                                                                                  | player  | The object’s owner.                                                                                                        |
| `controller(what: obj)`                                                                                                                             | player  | The object’s controller.                                                                                                   |
| `eventAmount()`                                                                                                                                     | num     | In a trigger: the event’s number (damage dealt, cards drawn...).                                                           |

**Math** (Arithmetic and logic. Bad input (÷0, sqrt of negative, log of 0) gives 0)

| Node                          | Returns | Does                                                        |
| ----------------------------- | ------- | ----------------------------------------------------------- |
| `add(n: num ..)`              | num     | Sum.                                                        |
| `subtract(a: num, b: num)`    | num     | a - b.                                                      |
| `multiply(n: num ..)`         | num     | Product.                                                    |
| `divide(a: num, b: num)`      | num     | a / b, rounded down; ÷0 gives 0.                            |
| `pow(a: num, b: num)`         | num     | a to the power b, rounded down.                             |
| `sqrt(a: num)`                | num     | Square root, rounded down; negative gives 0.                |
| `log(a: num, base: num)`      | num     | Logarithm, rounded down; a <= 0 or a bad base gives 0.      |
| `min(n: num ..)`              | num     | The smallest.                                               |
| `max(n: num ..)`              | num     | The largest.                                                |
| `equal(a: num, b: num)`       | num     | 1 if a = b, else 0.                                         |
| `greaterThan(a: num, b: num)` | num     | 1 if a > b, else 0.                                         |
| `lessThan(a: num, b: num)`    | num     | 1 if a < b, else 0.                                         |
| `and(c: num ..)`              | num     | 1 if every one is non-zero, else 0.                         |
| `or(c: num ..)`               | num     | 1 if at least one is non-zero, else 0.                      |
| `not(c: num)`                 | num     | 1 if c is 0, else 0.                                        |
| `sameText(a: str, b: str)`    | num     | 1 if the texts are equal (card names).                      |
| `bit(mask: action, i: num)`   | num     | Bit i of a Combine mask (0 = the last step of the Combine). |
| `countBits(mask: action)`     | num     | How many steps of a Combine succeeded.                      |

**Meta** (Capsule, parameters, force execute, read early, notes)

| Node                                    | Returns | Does                                                                                                                          |
| --------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `capsule(spellId: "str", args: arg ..)` | action  | Runs the default spell of the card with this id, with these parameters (Noita void egg). Inlined at load; cycles are refused. |
| `arg(name: "str", value: any)`          | arg     | A parameter passed to a capsule or a check.                                                                                   |
| `check(spellId: "str", args: arg ..)`   | any     | Reads the value of a check card (one statement that only reads the game). Works in conditions and events. Inlined at load.    |
| `param(name: "str")`                    | any     | A parameter of this spell (or a material slot of an extra deck unit).                                                         |
| `force(do: action)`                     | action  | Runs even if an earlier Then step did not happen or the targets became illegal.                                               |
| `fix(value: num)`                       | num     | Reads the number when the spell is put on the stack.                                                                          |
| `note(text: "str")`                     | action  | A comment for the designer. Does nothing.                                                                                     |

## Card data file (builder export, v2)

**One file per card: `cards/<id>.json`, listed in `cards/index.json`** (a web page cannot list a folder). They are the only card data: `js/content/engine-cards.js` (`EngineCards`) reads them when the page opens, the tests read the same files. Changing a card = changing its file. The page must be served (GitHub Pages, `python -m http.server`), not opened by double-click. A broken file costs that card only: the menu names it. `NodeCatalog.cardJson` writes the files, so loading and saving a card unchanged leaves its file unchanged (suite `card-files`). Replays hold their own copy of the cards. Decks saved with the old ids are converted when read (`EngineCards.current`).

```
{ v: 2, frame: spell|summonEnchantment|summonUnit|extraDeckUnit,
  id, name, packs?: [..], types?: [..], art, spellHp,   // ? = optional, left out when empty
  summonHp, summonPower, token,           // only the frames that have them
  defaultSpell, activate: [..], trigger: [..], passive: [..],
  summonRule: {condition, materials: [{name, where}]} }   // extraDeckUnit only
```

Export keeps only the frame's fields. v1 cards are refused on import. Capsule args are `capsule(id, arg(name, value) ..)`.

## Validation and text

- At load: every node exists, arity, enums and types match, every `param` is declared, ids are valid, Combine has at most 31 steps, locked default spells use their node, `in` fits the frame (no `on`). Unknown = load error (no silent skip). An unfilled slot is "empty" (a draft may have them; a playable card may not).
- Still to build in the loader: unique ids across the pool, capsule inlining, capsule cycle / limit check (200 MB or 10 s), Lesser Summon id lookup (must be a token frame).
- Written descriptions (suite `card-desc`): an optional text per spell, a data field that is never run: `desc: {text, of, caps?}` (caps: the capsule cards it reads, see Live references); a summon rule has two, `desc` (the condition) and `matDesc` (the materials). Line breaks are kept. `of` = a hash of the nodes it was written for (`when`, `may`, `cond`, `cost`, `params`, `effect`; not the name, HP, speed, once per turn or place, which are shown beside the text). When those nodes change the text is outdated: `NodeCatalog.outdated(card)`, a warning in the Card Builder (rewrite it or press "Still right") and a `WARN` line of `node tests/run.js`; never an error, the card still plays and the run still passes. Always write it with `NodeCatalog.setDesc(spell, key, text)`.
- Boxes: the inspectors draw one coloured box per spell from `EngineText.boxes(card)`: `{kind, label, name, head, written, lines, nodes}`; kinds default (grey), activate (blue), trigger (orange), passive (purple), condition (gold), materials (pink), colours `--sp-*` in theme.css. `lines` = the generated text, When / If / Cost / Effect each on its own line; `nodes` = the spell as an indented tree. The button "Text: Written / Generated / Nodes" (`js/view/spell-boxes.js`, setting `spellText`) switches all cards; a spell with no written text shows the generated one. A default spell that only summons reads "Summon the described unit." (or enchantment). A token shows no default spell: it is never cast. A seat view holds the boxes once per card seen (`view.cards[cardId]`); a summon whose spells changed and an ability on the stack carry their own `boxes`.
- Card text (`js/engine/text.js` `EngineText`, suite `engine-text`): plain English generated by walking the trees. Node templates are data in `node-catalog.js` (`TEXT`, attached as `node.text`); sets, flow, meta, players and sums are written in `text.js`; a test keeps every catalog node covered. Template syntax: `{arg}`, `{arg:mode|text if empty}` (modes `each`, `one`, `poss`, `pl`, `in`, `to`, `among`, `s`, `signed`, `bare`, `op`, `name`), `[plural or you|single|after would]`, `words` for enum values, events `lead` + `t`. Rules: a sentence whose subject is "you" is an order ("Draw 1 card"); a plain set reads "each ..."; a number that is not a literal goes in brackets ("Deal (its power + 2) damage"); a parameter not passed prints its fallback, a capsule prints its spell with the passed values (nesting printed up to 6, then "Cast the spell of .."); notes print nothing. Layout: `[Speed.] If condition: cost, cost; effect. Then ...`; activate / trigger / passive lines start with `Kind, "name", HP n, once per turn, where:` (where only when not the frame default); triggers read `When ..., [if ..., ] you may ...`; the summon rule prints its condition and one line per material (the material is "it"). Card: name, type line (frame — types · Spell HP · Power · HP), one line per spell. Every fuzz card must print text with no unfilled part. The written text database (old `CardText`, js/content) stays as the toggle.

## Tests for this spec

Validator: literals, nesting, type errors, unknown node, undeclared param, frame rules (`tests/suites/card-builder.js`). Capsule inlining and cycles (`engine-loader`), each node on a fixture board including empty set, dead object, 0 / negative input (`engine`, `engine-*` stage suites, `engine-more-nodes`), every card played through real commands (`engine-pool`, `engine-pool2`), and the fuzz harness (`engine-fuzz`).

## Not designed yet

shields (Spirit of the Sand), a forced endless trigger loop.

## Card Builder (dev only)

Main menu > **Card Builder** (shown on localhost, a `file:` page, or with `?dev`). A Vs Self game on the left (two clients, `js/screens/engine-vs.js`; both players the Full Pool deck unshuffled, cfg `dev`), the builder on the right: frame select, frame panel, spell builder read top to bottom like code, node palette by category. **Load** lists the card files: _Load_ changes that card (Save writes over its file), _Load as copy_ makes a new card with a new id. **Save** checks that the card loads with the whole pool, then writes `cards/<id>.json` (and `index.json` for a new card): Chrome / Edge on a PC ask once for the project or cards folder (`js/dev/card-files.js`); a phone or Firefox downloads the files. The next game uses a saved card at once. Export / Import / Paste JSON keep unfinished drafts. Code: `js/dev/node-catalog.js` (nodes, types, card shape, validator; no DOM) and `js/dev/card-builder.js` (DOM only). **Add to Player 1's / Player 2's hand** puts the draft in that hand (an Extra Deck Unit: the extra deck), at any time, no trigger: `EngineManager.dev` -> `EngineHost.addCard` (the card joins the game's cards; an unchanged pool card keeps its id, a changed one plays as `<id>_v2`, `_v3` .., so the cards already in the game stay as they are) -> the dev command `devAdd {cardId}` (refused `dev` outside a cfg.dev game). The replay holds the card, so it plays again. The other player's log only says a card was added. A rematch starts without the added cards (suite `engine-builder`). Still to do: a settings panel before entering (auto actions off by default); an engine guard against endless turn passing when nobody has cards.

## Type vocabularies

`config/types/<name>.json`, listed in `config/types/index.json`: the names a card's `types` can take, as trees. `js/dev/type-vocab.js` (`TypeVocab`, suite `typevocab`) reads them for the Card Builder's suggestions, and the engine's loader turns them into the **type tree** `hasType` reads. One file per kind (species now; jobs, titles .. later):

```
{"format": "species", "version": 1, "nodes": [
  ["LUCA", ["last universal common ancestor", "last universal common ancestor (luca)"], -1],  // [name, [aliases], parent index], -1 = a root
  ["Bacterium", ["eubacteria", "Bacteria"], 0],                                              // a parent comes before its children
  ..]}
```

- The name is the **friendly name**: what the builder puts on the card (_Dog_). Aliases are the same thing under other words, the scientific name among them (_domestic dog_, _Canis lupus familiaris_): they find the entry in the builder, and to `hasType` they are that entry. A name or alias appears once per file (any case).
- **The tree counts**: a type is also every group above it, by any of their names. A card typed _Dog_ has type _Dog_, _Canis lupus familiaris_, _Canid_, _Mammal_, _mammals_, _Animal_ .. but not _Gray Wolf_ (a sibling). A card typed by an alias (_domestic dog_) is the same entry. A type in no vocabulary is only itself. `hasType` ignores case.
- How: `EngineLoader.load(cards, {types: [the files' JSON]})` gives each loaded card `typeKeys`, the lowercase words its types answer to (the type, its entry's names, every ancestor's names, in each vocabulary that has it); `hasType` reads them. The game state keeps only the printed types. A broken vocabulary is a load error ("types: ..."); in the app a broken file is skipped and named in the console, the others still count. A new file needs its name added to `index.json`.
- **Replays keep the vocabularies** they were played with (`rep.types`), so a replay plays the same after the files change; an older replay has none (each type only itself, as before).
- The species file: friendly names first (one-word groups singular: _Mammal_, _Bird_; "X and Y" groups keep the pair: _Frogs and Toads_; groups with no common word keep the scientific one: _Bilateria_), the scientific name an alias; a group's word moved from a member to the group (elephant, rhino, penguin, hummingbird, gibbon, jellyfish, hyena, pangolin, sea urchin, lancelet); _Dog_ beside _Gray Wolf_ under _Canis_ (domestic forms are siblings, like pig and chicken); the three sharks under _Shark_ (the manta ray stays a cartilaginous fish); _Tetrapod_ under _Jawed Vertebrate_, not inside _Bony Fish_ / _Lobe-finned Fish_ (a dog is not a fish); _Cetacean_ beside the ungulates, not inside _Even-toed Ungulate_; a _Conifer_ group for the Scots pine (a ginkgo is a gymnosperm, not a conifer); _Plant_ lost the alias viridiplantae (that includes the green algae). Kept as science has it: a bird is a _Dinosaur_ and an _Archosaur_; everything is a _LUCA_.
- In the Card Builder's frame panel: **Packs** and **Types** are one box per pack / type plus a box to add one (empty a box or press × to remove it). While typing, a list drops down: for a pack, the packs the cards use; for a type, the types the cards use (marked "in use", first) and the vocabulary names that match the name, an alias or a word of either, with the alias matched, the parent and the file's label. Click a row (or arrows + Enter) to fill it in; Enter or leaving the box keeps what was typed.
