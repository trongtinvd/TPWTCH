# Card review (step 2 of the Summons redesign, owner decides)

Every old card (`backup/js/content/cards.js`, texts in `backup/js/content/cardDescription.json`) with what it needs beyond the current node set (`CARD_DATA.md`). Fill **Decision** with Keep / Drop / Redesign (+ a note). "ok" = expressible with today's nodes.

## Gaps that hit several cards (decide these first)

1. **Return to hand is gone for summons** (moving a Summon to hand does nothing). Hits Shieldguard, Creeping Parasite (2+), Underworld Fusion's return. Redesign those effects or accept they now only work on cards.
2. **No mode node** (`choose(player, mode..)`, settled on the stack). Hits Creeping Parasite, Spirit of the Sand.
3. **No "summon from a card" node**: put a summon-frame card from hand / GY into play without casting it (run its default spell for free). Hits Ambush of the Night, Double Summon, Parasite (3+), War Drum, The Librarian. Capsule is not enough (inlined at load, fixed id).
4. **No resummon of a Summon in the GY** (War Drum, Parasite 3+ from GY / exile).
5. **No one-shot stat change** (an action that adds a wrapper until end of turn / forever); `buff` is passive only. Hits Black Hawk.
6. **`dealDamage` mode is one value**: Vanguard needs temporary **and** non-lethal. Suggest flags.
7. **No player / zone statuses**: "you cannot gain life" (Spirit), "column unusable" (Infinity Wall), "no damage this turn" (Quick Intuition).
8. **No shift node** (move a summon to an adjacent empty zone): Red Hummingbird, Avatar of Rabies.
9. **No phase control**: Deep Sea Shark (skip combat, extra combat). Also missing event `onCombatStart` (Black Hawk) and `onCombatEnd` (Shark).
10. **Not designed yet**: secrets, Duplicate, control switch, fusion summon, King Eye clouds, declare a name, look at / reorder deck top.

## Cards

| Card                 | Was                                                                                | Needs                                                                                    | Decision |
| -------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | -------- |
| Ward                 | Enchantment. Fast: you have lost life: sacrifice it, gain 3                        | history kind "life lost" (only damageTaken / lifePaid now); sacrifice = `move(self, gy)` |          |
| Heal                 | Quick: gain 3 life                                                                 | ok                                                                                       |          |
| Zap                  | Quick, 0 HP: 1 damage to opponent                                                  | ok                                                                                       |          |
| Archer               | Unit. Slow, front row: pay 1 life; 2 damage to opponent                            | ok                                                                                       |          |
| Scout                | Unit. Fast, a creature faces this: sacrifice; 3 damage to it                       | a "facing" set (opposite column; `column` is from each controller's left)                |          |
| Charm                | Enchantment. Slow: exile your oldest GY card; draw 1                               | pile order (oldest / top)                                                                |          |
| Infinity Wall        | Quick: exile a full column, column unusable, return this to hand                   | zone status (unusable), "full column" set                                                |          |
| Bolt                 | Quick: 3 damage to the stack object beneath it                                     | stack position ("beneath this")                                                          |          |
| Red Hummingbird      | Unit. Enter: draw. Attack: may shift. GY: exile it, gain 3                         | shift; may (not designed)                                                                |          |
| King Eye             | Unit. Clouds hide your other zones                                                 | clouds / hidden info: not designed                                                       |          |
| The Vine (+ Vine)    | Unit. Enter / turn start: 4x closest zone, destroy, Vine token there (back row ok) | "closest zone" node; Lesser Unit in a back-row zone                                      |          |
| Avatar of Rabies     | Unit. Shift; combat damage taken: 1 damage; damaged units get its abilities        | shift; copy / replace all spells (rider)                                                 |          |
| Throwing Bandages    | Quick: remove 7 damage, split across instances                                     | ok (the split choice is a UI detail)                                                     |          |
| Superbolt            | Slow: 20 damage to any target                                                      | ok                                                                                       |          |
| GrainFall            | Slow: target player mills 10                                                       | a players set to target from (`player` gives one)                                        |          |
| Black Hawk           | Unit. Combat start: double power 5 times                                           | `onCombatStart`; one-shot stat change                                                    |          |
| Bolt Master          | Unit. Enter: Superbolt from deck to hand                                           | ok (`filter` by name, `move` to hand)                                                    |          |
| Heaven and Sun       | Enchantment. Enter: exile 5 from deck; turn start: foe picks one to your hand      | remember a set ("those cards")                                                           |          |
| Creeping Parasite    | Unit. Enter: mode unlocked by foe's unit count (0-5)                               | modes; 2+ bounce (gap 1); 3+ summon from a card (gap 3)                                  |          |
| Shieldguard          | Unit. From hand, after an attack: return your unit there, take its zone            | bounce of a summon is gone (gap 1)                                                       |          |
| Spirit of the Sand   | Quick, 0 HP: mode: red or blue shields on all yours; you can't gain life           | modes; player status                                                                     |          |
| War Drum (+ Drummer) | Enchantment. -1/-1 nearby foes; optional AP cost: reanimate + attack; Drummer      | optional cost; resummon from GY (gap 4); Drummer = token ok                              |          |
| Deep Sea Shark       | Unit. Pay 3: skip foe's combat; foe draws 5: second combat                         | phase control (gap 9)                                                                    |          |
| Quick Intuition      | Quick: draw to 7, damage denied on a target; GY: cancel an attack                  | "no damage" status                                                                       |          |
| Ambush of the Night  | Slow: both players draw, regrow, put units into play                               | summon from a card (gap 3)                                                               |          |
| Underworld Fusion    | Quick: fusion from GY materials; GY: undo a fusion                                 | fusion summon; remember materials; bounce (gap 1)                                        |          |
| Depth Sea Fusion     | Quick: fusion from field / hand / deck; deck/GY: pay AP, to hand                   | fusion summon                                                                            |          |
| Biology Cultivator   | Unit. Enter: materials of a fusable unit from deck to hand                         | read another card's `summonRule`                                                         |          |
| Widow Maker          | Extra. Enter / attack: foe sends one of two adjacent; adjacency entry: attack      | ok (event filter on adjacency is verbose)                                                |          |
| L4: The Librarian    | Extra. Reorder foe's top 3; declare a name, play hits; draw each turn              | summon source; look / reorder; declare name; cast a card for free                        |          |
| Vanguard             | Unit. Fast: spend attack counter; 3 temporary non-lethal damage                    | damage flags (gap 6)                                                                     |          |
| Shield Army          | Unit. Duplicate 2                                                                  | Duplicate                                                                                |          |
| Zapping Ground       | Enchantment. Secret zone traps                                                     | secrets                                                                                  |          |
| Secret Twin          | Slow, 0 AP: foe secretly gives one of your cards Duplicate                         | secrets; Duplicate                                                                       |          |
| Unexpected Betrayal  | Slow: a foe card secretly gains "switch controller when played"                    | secrets; control switch                                                                  |          |
| Double Summon        | Slow: pay 3 life; put two units from hand into play                                | summon from a card (gap 3)                                                               |          |

## Test fixtures (not in the pool)

Soldier, Knight, Giant, Guard, Wolf (units), Barrier, Aura, Banner, Trap (enchantments), Rage, Mend, Fireball, Rally, Blast (spells). Suggest: rebuild them as v2 fixture cards for the rule tests (step 4). Decision:
