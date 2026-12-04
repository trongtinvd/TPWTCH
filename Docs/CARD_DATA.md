# Card data (redesign spec, 2026-12-04) [not built, draft]

How cards are written in the Summons redesign (see `RULES.md`, Summons). Replaces the `Fx` builders in `effects.md` once built. Rules are data: the engine has one handler per node, never per card.

## Expressions

Every effect, cost, condition, value and target is an **expression tree in prefix order**, stored as nested JSON arrays: the first item is the node name, the rest are its arguments.

```
["damage", ["target", "t1"], ["add", 2, ["count", ["summons", "foe"]]]]
```

Text form (docs, dev editor, logs): `(damage (target t1) (+ 2 (count (summons foe))))`. Numbers and strings are literals. The node graph editor (dev only) reads and writes this same JSON.

Every node has a **type**; the validator checks each argument's type at load and fails loudly on an unknown node or a wrong type.

| Type     | Means                                          | Examples                                                                                      |
| -------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `num`    | A number, computed when the node runs          | `3`, `(+ a b)`, `(* a b)`, `(- a b)`, `(min a b)`, `(count set)`, `(atk obj)`, `(hp obj)`, `(life player)`, `(var x)` |
| `bool`   | A condition                                    | `(> a b)`, `(= a b)`, `(and ..)`, `(or ..)`, `(not b)`, `(any set)`, `(myTurn)`, `(attackOnStack)` |
| `player` | One player                                     | `me`, `foe`, `(owner obj)`, `(controller obj)`                                                |
| `obj`    | One thing (summon, card, zone, stack object, player) | `self`, `(target t1)`, `(it)` (current item of `each` / `pick`), `(event subject)`          |
| `set`    | Several things, filtered                       | `(summons who ..filters)`, `(zones who ..filters)`, `(cards player zone)`, `(stack kind)`     |
| `action` | Changes the game                               | see Actions                                                                                   |

**Filters** (inside `summons` / `zones`): `main`, `support`, `lesser`, `front`, `back`, `(column obj)`, `(adjacent obj)`, `(hurt)`, `(name "..")`, `(where bool)` (with `(it)`).

**When values are read:** at resolution, like today (Parasite counts when it resolves). `(fix v)` reads `v` when the object is put on the stack instead.

## Actions

| Node                                   | Does                                                                                  |
| -------------------------------------- | ------------------------------------------------------------------------------------- |
| `(seq a b ..)`                         | Runs in order. A choice suspends the rest and resumes after the answer.               |
| `(if bool a [b])`, `(repeat num a)`    | Branch; repeat (re-reads values each time).                                           |
| `(each set a)`                         | Runs `a` once per item, `(it)` = the item.                                            |
| `(pick player set num a [optional])`   | The player picks `num` items (clicked on board/hand, per UI rules), runs `a` on each. |
| `(choose player mode..)`               | Modes; settled when put on the stack (Yu-Gi-Oh way), so normally in the cost part.    |
| `(damage obj-or-set num [opts])`       | `damage` status. opts: `nonLethal`, `temporary`, `combat`.                            |
| `(heal ..)`, `(gainLife ..)`, `(payLife player num)` | As today; `payLife` is the `paid` status.                               |
| `(draw player num)`, `(mill player num)` |                                                                                     |
| `(move set zone)`                      | The only zone-change action: `gy`, `hand`, `deck-top`, `deck-bottom`, `exile`. Destroy / bounce / spin / exile are text words for it. A Lesser Summon that moves vanishes. |
| `(summon key zone-or-pick [role])`     | Puts a summon on the board (role `main` default, or `support` on a zone that has a main). |
| `(status set spec)`                    | Adds a status (`mod`, `shield`, `nodamage`, rule statuses, ...), with `expires`.      |
| `(hitStack obj num)`                   | Damages a stack object (HP 0 resolves, -1 countered). No effect on an Attack.         |
| `(attack obj [target])`, `(cancelAttack obj)`, `(attackBonus obj num)` | Attack objects.                                      |
| `(spendAP player)`, `(spendStatus obj kind)` | Costs.                                                                          |
| `(win player)`                         |                                                                                       |

Secrets, Duplicate, reveal/vault, fusion and the other current ops get nodes when their cards are redesigned, not before.

## Card

```
{ id, name,
  timing: "Slow" | "Quick",      // AP: Slow spells cost 1 AP as today
  hp: 0,                          // stack HP
  targets: [{ id:"t1", set: <set>, n:1, optional:false }],
  cond:   <bool>,                 // "Condition:"  (checked to play, again at resolution)
  cost:   <action>,               // "Cost;"       paid when put on the stack, kept if countered
  effect: <action>,               // "Effect"      at resolution; fizzles if every target is illegal
  summons: { <key>: <Summon> } }
```

`targets` + `cost` are the part before `;`: chosen and paid when put on the stack, re-checked at resolution (illegal = fizzle, costs stay paid).

## Summon

```
{ name, lesser:false, row:"front"|"back", atk, hp,
  abilities: [<Ability>] }
```

## Ability

```
{ kind: "activated" | "trigger" | "passive",
  zone: "board" | "gy" | "hand" | "deck" | "exile" | [..],   // default board; any other zone = works while suppressed there (Q58)
  speed: "Slow" | "Fast",       // activated only
  on: <event pattern>,          // trigger only: (enter self), (attacks foe), (damaged self combat), (turnStart me), ...
  hp, targets, cond, cost, effect,   // same meaning as on a card
  apply: <status spec over a set> }  // passive only, read continuously
```

Keywords (Flash, Retaliate, Duplicate) are named abilities (`kw` field) so Avatar-style "lose abilities" removes them and the text generator prints the keyword.

## Validation and text

- At load: every node exists, arity and types match, every `(target id)` is declared, every `summon` key exists. Unknown = load error (no silent skip, unlike today's `runFx`).
- Card text is generated by walking the tree (each node has a text template); the written text database stays as the toggle.

## Tests for this spec (first, before the engine)

Parser/validator: literals, nesting, type errors, unknown node, undeclared target. Evaluator: each `num`/`bool`/`set` node on a fixture board. Each action on fixture cards, with the rules tests from `OLD_TESTS.md` they cover.

## Open

- Q60: when a spell summons, does the card itself become that summon (so it is the card that later goes to GY / hand / deck), and what happens when a spell summons two?

## Card Builder (dev only)

Main menu > **Card Builder** (shown on localhost, a `file:` page, or with `?dev`). A Vs Self game with empty decks on the left, the builder on the right. Code: `js/dev/node-catalog.js` (nodes, types, card shape, validator; tested in `tests/suites/card-builder.js`) and `js/dev/card-builder.js` (DOM only).

Card shape it exports (`*.card.json`), by frame:

- **spell**: `name, art {type: none|model|png, path}, types [..], hp` (spell HP), `spell`.
- **unit / enchantment**: the same plus `power, unitHp, summon` (the summon spell, top level = Summon nodes), `activated [..], trigger [..], passive [..]`.
- A spell: `{name, kind, speed, hp, when, cond, cost: [statements], effect: [statements]}`; statements run top to bottom. Passive spells hold only Passive nodes and have no stack parts; trigger spells have `when` (an event node).

Node categories: Summon, Pure effect, Passive, Trigger event, Function (then, and, if, any, all, repeat), Target & info, Math, Meta (capsule, force execute, read early, note). The list is data in `node-catalog.js`; nothing runs yet, so "Add constructed spell to hand" is disabled until the node engine exists.

The Summon nodes say "summon **this card**": the builder assumes Q60's first half (the card becomes the summon). Not decided yet.
