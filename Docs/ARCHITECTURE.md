# Architecture

**Rules are data + simulation, not presentation code.**

```
Content -> Simulation -> Events/Observations -> Presentation
Human and AI both drive the same Simulation.
```

## Simulation / presentation split

Simulation never touches Node3D, meshes, animations, cameras, VFX. It takes **Commands**, emits **Events**; presentation animates events. Events are rules facts (`CreatureAttackDeclared`), not visual (`AttackAnimationStarted`) unless a mechanic needs real-time interaction. Enables human/AI/headless matches, replays, tests, balance runs.

- Commands (design): Draw, Summon, PlayCard, Attack, ActivateAbility, ChooseTarget, PassPriority, MovePermanent, AttemptParry.
- Events (design): TurnStarted/Ended, PermanentEntered/Left/Summoned, CreatureAttackDeclared, AttackStarted, DamageAttempted/Dealt/Received, CreatureDestroyed/PermanentDestroyed, CardDrawn/Played/Exiled, StackObjectCreated/Resolved, AbilityActivated.

### Implemented in the prototype

- **Commands:** `ReorderDeck`, `Start`, `Draw`, `PlayCard`, `Pass`, `SetAttackPhase`, `Attack`, `Choose`, `Activate`, `EndTurn`, `Surrender`, `Leave`, `SetStop` (any time, also during a choice or deck building), `SetAutoPick` (any time: a player turns off / on the automatic pick of a single legal option, `state.noAuto[player]`), `DebugToHand` (debug). (`Choose` answers any pending choice; `Surrender` / `Leave` are allowed at any time.)
- **Events:** `DeckReordered`, `PlayerReady`, `GameStarted`, `CardDrawn/Added/Milled/Discarded`, `PermanentSummoned/Moved/Destroyed/Returned`, `StackObjectCreated/Resolved/Damaged/Countered/Fizzled`, `DamageDenied`, `PriorityPassed`, `ResponseWindowOpened/Closed`, `AbilityActivated`, `AttackPhaseChanged`, `CreatureAttackDeclared`, `AttackCancelled`, `AttackBoosted`, `CombatSkipped`, `DamageDealt`, `DamageRemoved`, `PlayerDamaged`, `LifePaid`, `LifeCounterAdded`, `CounterAdded`, `CardExiled`, `ZoneUnusable`, `AbilitiesTransformed`, `ChoiceRequested/Made`, `TurnChanged`, `StackEmptied`, `GameDecided`, `ActionPointGained` / `ActionPointSpent` (action points, `js/sim/ap.js`: one per player turn, spent by Draw, combat, summons, Slow cards, and cards that ask for it), `CardRevealed`, `CardReturnedExtra`, `DrawStepEntered`, `StopChanged`, `EffectFailed` (an effect could not do anything; the host shows why), `CardPlayed` (a card played from a hand).
- `Sim.dispatch(state, cmd)` mutates state and returns `{ok, why, events}`. Content (`DEFS`) is injected into `Sim.create(n, defs)`.
- **Presentation host:** `send(cmd)` keeps `sim` (authoritative) and `game` (on screen). While showcase animations play, `game` is the pre-command snapshot; input is rejected until they finish. Animations are derived by diffing stack snapshots (Q13).
- **Undo** = `structuredClone` snapshots (max 200); `eventLog` keeps 200 events (not yet a replay format).
- **UI seat vs priority:** `ui.view` is the viewed seat; "Auto view" follows priority; "Switch player" pins it.
- **Click-based choices:** a pending `state.choice` without `labels` is answered by clicking; with `labels` the picker lists the options.
- **Determinism:** `mulberry32(seed)`; seeds from the game number. The only other generator is the bot's own seeded `botRng` (its choices, never the game's).

## Engine, manager, client (owner 2026-12-10)

Three parts that only exchange JSON. What is built is marked; the rest is the plan.

| Part                   | Owns                                                                                                                                                                                                 | Never does                                                                                              |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| **Engine**             | The rules: `(state, player, request) -> new state, events` or an error code. Legality, questions, stops, the turn's automatic steps, the seeded random numbers                                       | Keep a game, wait, know who runs it (browser, game engine, terminal), pick for a player, word a message |
| **Game manager**       | The games and their full state, whose seat a request comes from, the version (`rev`), the history and replays, hiding what a seat may not see. All calculation is on this side                       | Rules, drawing                                                                                          |
| **Client** (UI or bot) | Everything the player sees and does: asking, picking the only legal target by itself, automatic passes, warnings before an illegal play, wording, animations. Sends only the action it wants to take | Work out rules: it reads the legal actions and options it is sent                                       |

- **Requests are explicit** [built, Patch85]: a request holds every field of its command, no other field, the right types, else `shape`. No defaults, nothing implied.
- **Reject or fizzle** [built]: a request that is illegal when it is sent gets an error code and changes nothing. A spell that was legal when cast and whose target became illegal fizzles at resolution without a warning (how much of it: the card's composition).
- **A cast goes in steps** [built]: `cast` -> approved or refused -> one `answer` per question for modes, targets and costs -> on the stack -> (passes) -> one `answer` per question at resolution. A card with several parts asks several times (Ambush of the Night). `cast` / `activate` carry no answers.
- **The engine never picks for a player** [planned]: it asks even when one option is legal; the client answers by itself if the player wants that. No option at all = no question: a cast is refused, an effect does nothing.
- **Replies** [built, Patch96]: the seat's whole state, the new history entries, the legal actions and the new `rev`; the full history on request. A request names the `rev` it was made on; an old one is refused (`stale`, the click is not sent again).
- **Manager** [built, Patch96]: `js/game/engine-manager.js` (no DOM, suite `engine-manager`) keeps one game (an `EngineHost`) and speaks JSON text only. A client is attached to a seat and never names it. In: `{t: 'hello' | 'history', id}`, `{t: 'cmd', id, rev, cmd}`. Out: `{t: 'state', for?, error?, full?, seat, rev, waiting, view, actions, log, game}` to every attached seat after an accepted command (`for` only to the sender), a refusal to its sender only; `actions` are `[]` unless the seat must act; `game` = `{names, life, kind}`. Each seat has its own log: every command written with the ids that seat may name after it happened (`EngineView.idFor`, a hidden card = its stub), a stop only in its own seat's log. Bot seats: the manager plays them one step at a time (`botStep`), the page decides when. `js/game/engine-link.js` is a client's end: the last state it was sent, one command out at a time.
- **Two clients** [built, Patch96, owner 2026-12-11 "as from two different machines"]: `js/screens/engine-vs.js` (in index.html) keeps the manager, saves the replay and opens one `client.html?seat=N` frame per human seat; frames and page exchange JSON text by postMessage (messages listed in `js/client/client-main.js`). A client page loads no rules (no js/engine, no js/sim): the board, its drawing helpers, the card files (names, art) and the link. The stop kinds it shows are `EngineClient.STOPS` (tested equal to `Turn.STOPS`). It still loads the old `view/scene.js` and `view/board.js` for their sizes and zone shapes and drops their renderer at once (a later clean-up: move those constants into their own file). Vs Self, wide screen: side by side, Enlarge (one big), Swap; narrow or portrait: one at a time, the swap button changes seat. No automatic switch unless "Auto switch" is on (setting `engineAutoSwitch`): the swap button flashes while a client out of sight waits for its player. A hidden client keeps its automatic steps (auto pass, Auto turn) without animations or flights. Vs Bot: one frame, the manager plays seat 1 (it waits for the client's flights). Rematch / Leave / Watch replay are asked by a client and done by the page (both clients restart on a rematch).
- **Animations** [client]: they only show how the newest state came about; the player may act while they run. A click on something that already changed skips to the newest state and is not sent.
- **The board** [built, Patch89; a client page since Patch96]: Vs Bot and Vs Self are played on `js/screens/engine-board.js`, the old board's look on the new engine, one per client page. It reads only what the manager sent (seat view, legal actions, who must act) (what a click, an option or a button means: `js/game/engine-client.js`, suite `engine-client`) and has its own scene; its DOM sits in a shadow root that loads the same stylesheets, so css changes reach both boards. What it does by itself (Actions off / normal / always, Auto turn, mute counters) is the client's, as on the old board. Replays and Bot vs Bot are still shown on the plain table (`engine-table.js`). Missing against the old board: character selection and avatars, character animations and the 3D hand of the side view, the pinned log modes.
- **Legacy:** the old 3D board and `js/sim/` stay as they are (owner 2026-12-10); the new client does not go through them.

**Commands** (player `p` is 0 / 1; anything else `player`; an unknown command `command`):

| Command                                      | Fields                                | Refused with                                                              |
| -------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------- |
| `pass` `draw` `combat` `endCombat` `endTurn` | none                                  | `turn` `open` `priority` `step` `ap`                                      |
| `cast`                                       | `card` (id)                           | `card` `cond` `mode` `target` `cost`, timing as above                     |
| `activate`                                   | `obj` (id), `i` (number)              | `ability` `place` `control` `once`, the same as cast                      |
| `attack`                                     | `obj` (id)                            | `step` `attacker` `cannot` `counter`                                      |
| `answer`                                     | `ids` (list)                          | `choice` (none, or not yours), `answerOption` `answerTwice` `answerCount` |
| `cancel`                                     | none                                  | `choice`, `cancel` (cannot be taken back)                                 |
| `setStop`                                    | `role`, `kind`, `on` (true / false)   | `stop`                                                                    |
| `surrender` `leave`                          | none                                  | `over`                                                                    |
| `continue`                                   | none                                  | `result` (not decided), `over` (already said)                             |
| `devAdd` (DEV ONLY, Card Builder)            | `cardId` (a card of the game's cards) | `dev` (not a cfg.dev game), `card` (unknown or a token)                   |

While a question waits only `answer`, `cancel`, `setStop`, `surrender`, `leave`, `devAdd` are legal (`choice`). After the end everything but `continue` is `over`; once both players continue the game goes on.

A question (`st.choice`): `player`, `options`, `min`, `n` (the most), `about`, `shown`; the seat view adds `cancel`. `min` = `n` except optional targets and fusion materials (0).

**For the C++ port** (owner 2026-12-10: the Godot version is a C++ dll): the state, requests and events stay plain JSON data (no functions, no references between objects but ids); no clock, no `Math.random`, no browser call in a rule; integers wherever `CARD_DATA.md` says so. Recorded replays are the test of a port: the same commands must give the same game. Still to settle for it: `Replay.hash` depends on JavaScript's key order, and the 10 s load limit reads a clock.

## Card engine v2 (Summons redesign) [not built, proposed 2026-12-05, owner review pending]

The interpreter for the card data in `CARD_DATA.md`. Spec = `CARD_DATA.md` + `RULES.md` "Board model"; `js/dev/node-catalog.js` wins if they differ. The old `js/sim/` keeps running the old cards (`backup/`) untested, kept as legacy (owner 2026-12-10). The sections below marked **[old sim]** describe that old code.

**Files** (plain scripts in one global scope like `js/sim/`, listed in `index.html`; `tests/run.js` must also load `js/engine/`):

| File                         | Holds                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `js/dev/node-catalog.js`     | Node signatures only (id, category, argument and return types, text template) and the validator. No game logic. Stays the one list of nodes.                                                                                                                                                                                                                               |
| `js/engine/loader.js`        | Load a card pool: validate every card, unique ids, Lesser Summon ids point to token frames, inline every capsule with its args (cycle check, size / time cap). Output: frozen flat cards. Never mutated afterwards.                                                                                                                                                        |
| `js/engine/eval.js`          | `Engine.run(tree, ctx)`: walks one prefix tree, looks each node up in the dictionary, returns its value.                                                                                                                                                                                                                                                                   |
| `js/engine/dict.js`          | The base dictionary (node id -> implementation) and the map chain (below).                                                                                                                                                                                                                                                                                                 |
| `js/engine/nodes/*.js`       | Implementations by category: `math`, `logic`, `flow` (Then, Combine, if), `meta` (param, fallback, map), `values`, `sets`, `actions`, `passives`, `events`. Each file registers into the base dictionary.                                                                                                                                                                  |
| `js/engine/text.js`          | Card text (built 2026-12-06): `EngineText.card / spell / expr` print plain English from the card data (templates in the catalog; details in CARD_DATA.md "Validation and text"). Reads only card data and a pool, never a game state.                                                                                                                                      |
| `js/engine/stats.js`         | Stage 4, Stats (built): the live game dictionary (board passives and map statuses, newest wins), `power`, `maxHp` (HP changes map it), `buff`, `setBase`, `addMap`, `prev`.                                                                                                                                                                                                |
| `js/engine/damage.js`        | Stage 5, Damage and life (built): damage statuses, current `hp` = `maxHp` - damage, `life`, `dealDamage`, `removeDamage`, `gainLife`, `payLife`, the state-based death and loss check `Damage.check`.                                                                                                                                                                      |
| `js/engine/nodes/fusion.js`  | Extra deck rules: `extraDeckRule`, `materials`, `materialsOf`, printed stats (Patch82)                                                                                                                                                                                                                                                                                     |
| `js/engine/nodes/history.js` | `history(who, kind, scope)` from the event log (Patch83)                                                                                                                                                                                                                                                                                                                   |
| `js/engine/nodes/look.js`    | `reveal`, `revealTo`, `lookReorder`, `declareName` (Patch84)                                                                                                                                                                                                                                                                                                               |
| `js/engine/board.js`         | Stage 2, Board (built): zone and Summon objects, places, the one place change `moveTo` (one `move` event each: what, from, to, by, seq), suppression; rules `zoneUsable`, `rowFor`, `mainLeft` as dictionary functions. Board nodes (Summon*, `move`, `summons`, `zones`, `adjacent`, board values) in `nodes/board.js`. Cards (stage 3): card objects, piles, draw, mill. |

**Build stages** (one patch each, named by what they add; renamed 2026-12-05 from "step 1 / 2a / 2b part 1 / 2b part 2a"):

| #   | Stage               | Holds                                                                                                                                                                  |
| --- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Core                | interpreter, values, dictionary, maps, loader                                                                                                                          |
| 2   | Board               | zones, Summon objects, `moveTo`, board nodes                                                                                                                           |
| 3   | Cards               | card objects, piles, stack pile, draw, mill                                                                                                                            |
| 4   | Stats               | game dictionary, power, HP, buff, setBase, addMap                                                                                                                      |
| 5   | Damage and life     | damage, current HP, life, pay life, death and loss check                                                                                                               |
| 6   | Targeting           | `legalTarget`, `affects`, self / it / filter / all / any / pick / target, `Targets.declare` (built, Patch39); zone HP (built, Patch41); shields: owner adds them later |
| 7   | Triggers            | event nodes, matching with look-back, the pending queue `st.pending` (built, Patch43); stack order and `may` built in 10c                                              |
| 8   | Control and shift   | `gainControl` (pure `controller` map), `shift` (the pile moves), `closestZone`, `Board.ctl` (built, Patch45)                                                           |
| 9   | Hand and randomness | discard, shuffle (seeded), `nth`, `stackPos` (built, Patch48)                                                                                                          |
| 10  | Turn and stack      | turns, priority, stack resolution, `hitStack`, expiry                                                                                                                  |

**Stage 10 plan (owner 2026-12-05):** new `js/engine/turn.js` and `js/engine/stack.js`, tests first; the old `js/sim` (turn.js, priority.js transition tables, RULES.md stack/turn rules) is only a reference until the UI moves over. Sub-stages: 10a turn steps, action points, priority / passes, stops; 10b cast / activate, stack, resolve, stack HP (`hitStack`), death check; 10c triggers onto the stack and their order; 10d attacks and combat.

**Stage 10a built** (`js/engine/turn.js`, suite `engine-turn.js`): the only writer of `st.turn` `{n, player, step, combats, ending, window, due, priority, passes}`, `st.ap`, `st.stops`, `st.race`. `Turn.begin(st)` (cfg `hand` 5, `drawPhase` 1, `drawAction` 2, `first` 0, `race`, `stops`; opening hands move as `deal`, not draw), `Turn.act(st, p, {t})` / `Turn.why` (null = legal, else a reason: turn, open, priority, step, ap, stop, command) with `pass`, `draw`, `combat`, `endCombat`, `endTurn`, `setStop`. Steps start -> draw -> main, combat, combatEnded, end; `flow` runs steps nobody needs. A step makes its window _due_; it opens once the stack is empty (10c will push pending triggers first). Two passes in a row on a non-empty stack call `Turn.resolver` (set by 10b). `Turn.ap`, `Turn.spendAP` (cards, any turn), `Turn.raceOf`, `Turn.order` (projection). Race: `cfg.race = [{distance, speed, acceleration}, ...]` (indices, not Player/Opponent), coin toss on `st.rng`.

**Stage 10b built** (`js/engine/stack.js`, suite `engine-stack.js`): commands `cast {card}` (a card's default spell from its owner's hand), `activate {obj, i}` (an activate spell of a summon or card, its `on` / `in`, by its controller; `oncePerTurn` = a `used` status until end of turn), `answer {ids}`. Cast: the card moves to the stack (`as: cast`), the condition is checked once, targets are declared (`Targets.declare`; kept as `o.stackObj.decl`, one id list per `Targets.nodesOf(spell)`), costs run (a falsy cost = illegal); any failure undoes the whole cast. Abilities are objects `a1..` (`Board.addAbility`), vanish when they leave the stack, and are not casts (`onCast` ignores them). Stack HP = `spellHp` / the spell's `hp` minus `stackDamage` statuses (`stackHp`, `hitStack`); `Stack.check` counters objects at -1 or less (card to GY `as: counter`, ability vanishes), then `Damage.check`; run after every cast, activate and resolve. Resolve: the top spell runs with the declared targets; then the card goes to the GY unless the spell moved it (`as: resolve`). Choices: a step missing an answer restores the state from before it (JSON snapshot without the pool; `st.ver` never reused) and records `st.choice {player, options, n, step, answers}`; every other command but `setStop` waits (`choice`); `answer` reruns the step with all answers. `Turn.why` of cast / activate / answer runs the step on a copy. Speed through the dictionary function `speedOf`. New node `count(set)`.

**Stage 10c built** (`Stack.triggers`, suite `engine-stack-triggers.js`; owner 2026-12-05: whenever a player would get priority): `Turn.flow` puts `st.pending` on the stack first, every time (after a cast, activate, resolve or answer, before a window, before the turn player acts freely). The turn player's triggers go on first, the other player's on top (they resolve first). A player with two or more orders them: choice `about {kind: 'order', triggers}`, options `t0..`, answer = resolve order (first resolves first, every trigger named). Each trigger: `may` (choice `about {kind: 'may'}`, yes / no by its controller), then like an activate: cond once, targets, costs; a failure drops only that trigger (`triggerFailed {why}`, its partial costs undone). Trigger objects: type `trigger` (`Board.addAbility(..., 'trigger')`, moved `as: trigger`), stack HP = the spell's `hp`, `stackObj.event` = the matched event (read at resolution: `eventObj`, `eventAmount`), `stackObjects(trigger)`. Claude's choices to confirm: placing triggers does not move priority (the player who would get it keeps it, passes reset); stack emptied is not due while triggers are pending.

**Stage 10d built** (`js/engine/combat.js`, suite `engine-combat.js`; owner 2026-12-05): entering combat puts an `attackCounter` status (`until: combatEnd`, expired by `endCombat`) on each main summon the turn player controls. Command `attack {obj}` (`Turn.command`): open game state, step combat, a main summon they control, `canAttack`, a counter (spent); reasons `step`, `attacker`, `cannot`, `counter`. An attack object: type `attack` (`Board.addAbility(..., 'attack')`, `stackObj.zone`), event `attack {what: attacker, attack}` (onAttack), its controller's opponent gets priority. No HP: `stackHp` 0, `hitStack` skips it, `Stack.check` never counters it. `stackObjects(attack)`. Resolve (`Combat.resolve`, called by `Stack` for type attack): power if the attacker is still a main summon (its zone read again) else 0, plus `bonus` statuses, down the column (RULES "Combat"). Nodes `attack(attacker)` (extra attacks, no counter; the old `target` param is gone, owner: attacks go down the column) and `cancelAttack(what)` (event `attackCancelled`). Claude's choices to confirm: extra attacks declared while a spell resolves do not move priority (after the resolve the turn player gets it, as usual); counters only on main summons (supports are suspended).

**Fuzz harness built** (`tests/fuzz.js`, suite `engine-fuzz.js`, 2026-12-06): random pools (2 token cards + deck cards: spells, units, enchantments with random trigger / activate / passive spells) built from every catalog node that has an engine implementation (new nodes join by themselves; left out: `param`, `arg`, `prev`, `note`), trees depth 3, small numbers, `repeat` at most 3. A card the validator or loader refuses is made again (the count is checked: under half). Seeded games of random legal commands (`Turn.why` decides; answers to choices random). Checked after every command: no throw, a legal command is never refused and always changes the state, every object in exactly one list matching its `place`, card count kept, Summons only board / GY / exile, Lesser Summons only on the board, abilities / triggers / attacks only on the stack, Q57 (no supports without a main), integer life / HP / power / stack HP, a valid turn, somebody always has a legal command, no command over 2 s. At the end: plain JSON state, and the same commands replay to the same game. Every test run plays 4 games (~1 s); `node tests/run.js --fuzz=500 --seed=1` plays more; a failing seed replays alone with `--fuzz=1 --seed=N`. First runs found 3 bugs, fixed: a cast / activation stuck on a choice whose every answer failed (owner: undo it), `move` crashing on an ability on the stack, passives that change the game when read (owner: refused by the validator). 500 games clean after the fixes (seeds 1-500).

**Choices mid-spell (owner 2026-12-05, option A, replay with answers):** when a step needs an answer it does not have, the engine restores the state from before that step and records a pending choice; when the answer comes, the step runs again from that snapshot with every answer so far. Nodes stay synchronous (`ctx.choose` reads the answer list); the seeded generator lives in the state, so a rerun is exact.

**Contract of a node implementation:** `impl(ctx, args)` where `args` are the raw subtrees and `ctx.ev(arg)` evaluates one. Arguments are evaluated only when the node asks (Then, Combine, if, and, or, fallback need that; plain nodes evaluate all, left to right). A node never throws on game input: empty set, dead object, a target that left, 0 or negative numbers give a defined result (bad math = 0). Unknown nodes cannot reach the engine (the loader rejects them).

**`ctx`** (one per run): `state`, `self` (the card or Summon the spell is on), `controller`, `params` (filled at stack time: targets, modes, costs), `dict` (the dictionary in force at this point), `event` (the event a trigger or map is working on), `log` (the chain for the log line).

**Values at run time:** numbers; sets = arrays of object ids; one object = an id; players = 0 / 1. `Engine.truthy(v)`: 0, empty set and "no object" are falsy. Results are integers where `CARD_DATA.md` says so (division and stats round down: `-7 / 2 = -4`).

**Dictionary and maps** (`CARD_DATA.md` "Engine functions and maps"):

- A dictionary is a chain of map entries `{name, to, declaredIn, source, seq}` over the base dictionary. Lookup walks newest to oldest; the first entry for the name wins and gets `prev` = the same name looked up in the rest of the chain (rule 1, newest outside).
- `to` is resolved in `declaredIn`, the dictionary where the map was declared (rule 2, no self-loops). A capsule target is already inlined, so it is just a tree run with that dictionary.
- Chain order, oldest first: base -> board passives -> statuses on the object -> wrappers on the spell -> inline `map(..)`. Within one level: `seq` (when it entered).
- Engine checks (`power`, `legalTarget`, `zoneUsable`, ...) are dictionary entries too. Combat, targeting, the UI and the bot call `Engine.call(name, args, state)`, never a field directly.
- **Once per event:** an event carries the set of map ids that changed it; a map already in it is skipped (rule 3).
- **Two steps** (rule 5): first fold each object's spell list (`spellsOf`) reading printed values; then only the surviving passives add their value maps.
- **Self-reading:** a call already in progress (same name + args) returns the base value (rule 7).
- **Cache:** results keyed by name + args, cleared when `state.ver` changes; every state write bumps `state.ver` (rule 8).
- **Granted passives** live inside the dictionary of the map that granted them (rule 6).

**Limits** (owner ruling 2026-12-05): capsule inlining and nested grants stop at **200 MB or 10 s, whichever comes first**. Size = the inlined tree measured as JSON length; time = a deadline checked while nesting. Inlining past the limit = load error; nested grants past it stop nesting and log a warning. Both values are configurable (owner ruling 2026-12-05: 10 s is generous; raise it if a real card needs more). While a game action takes long, the screen shows a "Resolving..." message (owner ruling 2026-12-05); the page can only draw it if the engine runs off the main thread (a Web Worker). **Replays** (proposed): when the time limit stops nesting, the replay record stores the depth reached, and a replay uses that depth instead of the clock, so a faster or slower computer replays the same game.

**Log:** each call can add a step to `ctx.log`, giving `power(Wolf): 3 -> +1 War Drum -> x2 Black Hawk = 8` and `add->subtract(3, 3) = 0`.

**Tests first** (`tests/suites/engine-*.js`, in this order): math / logic / values; Then / Combine and bit helpers; param / fallback; capsule inlining, cycles and the limit; dictionary and maps (rules 1-9). Then board rules on v2 fixture cards (plain Summon frames), ticking `Docs/OLD_TESTS.md`; then the fuzz harness. A test checks that every catalog node has an implementation and every implementation a catalog node.

## Core systems [old sim]

GameState, PlayerState, BoardState, CardInstance, PermanentInstance, StackObject, CharacterState, EquipmentState; Turn, Combat, Stack, Effect, Trigger, Damage, Zone systems.
**[proto]** One `state` object: `cards` (iid -> instance), `piles` per player, `slots`, `stack`, `players[p].statuses`, `life` (cache), priority, `respond` (response window), `choice`, `unusable`. Logic is plain functions in `Sim`.

## Cards [old sim]

- **CardDefinition** (immutable). **[proto]** Deep-frozen; factories receive `Fx`.
- **CardInstance** (mutable): zone, owner, slot and **`statuses[]`**. **[proto]** `{iid, def, owner, loc, slot, statuses[], logs[]}`; nothing else is stored on an instance (no `damage[]`, `life[]`, `counters`, `atk`, `xform`, `revealed`, `vault`, `extraPaid`).
- Primitives (design): `DealDamage, Destroy, Exile, Move, Summon, Draw, ModifyStat, ModifyRule, AddAbility, RemoveAbility, CreateTrigger, CreateDelayedEffect, CreateChoice, WaitForInput`. **[proto]** see `effects.md`.
- Effect kinds: one-shot, triggered, continuous, rule/restriction. **[proto]** One-shot and triggered effects; continuous effects are **statuses** (shield, nogain, skipCombat, mod, atkMul...).

## Statuses (the modifier layer) [proto] [old sim]

**One ordered list per card and per player replaces the ad-hoc fields.** This is the first implementation of the modifier registry:

- Every change is `addStatus`; every undo is `removeStatus(why)`. A removed status stays in the list (greyed in the UI), so the list is also the history of the card.
- **State = fold of the list, oldest to newest** (`hpOf`, `atkOf`, `lifeOf`, `abDef`, `has`). No status reads another card's fields except through a declared requirement.
- **Lifecycle is generic, not per card:** `zone` (removed when the card leaves it; `keep` overrides), `aura` requirement, `link`, `expires`. `recalc` applies them after every command; effects never clean up after themselves.
- Precedence is the list order ("newest applied last"). This answers Q8 for stat folds; it does not yet cover rule statuses that contradict each other (`cannot` vs `can`).
- `Sim.statusLines(owner)` is the only thing the UI reads for statuses: card inspector and player panel are the same renderer, with a show/hide toggle for removed ones.
- **[proto]** Statuses also live on **zones** (`state.zones[key].statuses`: `unusable`, `cloud`, `zonehp` / `zonedmg`) and on **stack objects** (`bonus`, `nodamage`). King Eye clouds are `cloud` statuses kept equal to the board. Rule statuses `cannot` / `can` (folded in list order, `Sim.allowed`) replace ad-hoc flags. Not yet on the list: `s.combats`, action points (`players[p].ap`, their own list with the same keep-the-history idea).

## Logs [proto]

**Debug log** (`js/log/debuglog.js`, headless): one entry per accepted command: the state before it in one line (turn, stage, who acts / priority, HP, action points, hand / deck / GY / board sizes, stack, open stop, pending choice), the command with cards as `Name#iid[P1]` and its sender (player / auto / bot / replay), the bot's decision (`botDecide(..., trace)`: candidates and every command tried, without changing the random draws), every rule event as a sentence plus all its fields, and what changed (`delta`). It shows ALL information. The game log's "All events" mode shows it; **Export** (log panel, result window, replay bar) saves the whole game as `.txt` (header with seed, decks, options, result; `#0` = opening hands and deck order) or `.json` (the replay record + every entry). `DebugLog.build(rec)` replays any record headless, so a file can be made for any replay. A test fails when a Sim event type has no sentence.

`logs[]` sits next to `statuses[]` on every card and player: statuses = current state, logs = the whole history (deck position, zone changes with their reason taken from the rule events of the command, status applied / removed). Zone changes are detected by `syncLogs` (end of every `recalc`, so also at the end of every command) and labelled from the events; a move with no matching event is logged as "moved". Status add/remove hook into `addStatus` / `removeStatus` (status stamped with `own`). State grows: see Q43/Q44.

## Effective-state queries [old sim]

GameState is truth; queries apply statuses: `CanEnterZone, GetEffectiveStat, GetEffectiveDistance, GetEffectiveAbilities, GetVisibleInformation, CanDealDamage, CanTarget, CanMove, CanAttack`. **[proto]** Reason-string checks (`canPlay`, `canActivate`, `canAttack`) plus folds: `hpOf`, `atkOf`, `abDef` (ability layer), `has(card,'red'|'blue')`, `hasSt(o, kind)`, `isRevealed`, `cloudMap`. `canAttack` reads the `attacked` status.

## Abilities [old sim]

Layered: original, granted, disabled/removed, effective. Never delete; compute the effective set. **[proto]** `abDef(card)`: the newest active `ability` status decides; it is linked to the damage status that caused it, so removing that damage ends it.

## Turn state machine [proto]

`js/sim/turn.js` is the only writer of the turn's fields (`step`, `attackPhase`, `combats`, `turn`, and the pending flags `drawPending`, `mainPending`, `turnEnding`, `mainEndDone`); every other file reads them. The stage is `step`, or `ending` while `turnEnding` holds. Transitions (`Sim.TURN`, each with the stages it may start from): `gameStarted`, `drawBegins` / `drawEnds` (start -> draw -> main), `mainDue` / `mainSeen` (the main phase started stop), `combat` (on / off), `combatEndsTurn` (End turn during combat), `extraCombat` (Shark; it cancels the first combat's `combatEnd` window through the priority machine), `endStepDue`, `endStep`, `nextTurn` / `turnStarts`, `deferredRuns` / `deferredDone`, `forceCombat` (tests only). The rules tests turn `RULES.strictTurn` on: a transition from another stage throws. The fields stay on the state, so replays and the golden games keep their shape.

## Priority state machine [proto]

`js/sim/priority.js` is the only writer of the priority fields (`priority`, `passes`, and `respond`, the empty-stack response window `{kind, stage:'foe'|'turn', then?}`); every other file calls its transitions (a source-scan test, `priority-write-guard`, enforces it). The stops (`stopOn`, `stopWants`), `respPri`, `openRespond` and `stopAt` live there too; the stop icons read `Sim.stopOn`.

Situations (`Sim.prSituation`): `choice` (a pending choice), `stack` (the stack is not empty), `window:foe` / `window:turn` (an empty-stack window), `idle` (the turn player acts). A push is noted once the object is on the stack, so push transitions start from `stack`. With `RULES.strictTurn` (the rules tests) a transition from another situation throws, like the turn transitions.

| Transition (`Sim.PRIORITY`)      | From                  | Effect                                                                                                                                          |
| -------------------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `objectPushed(controller)`       | stack                 | passes = 0; priority -> other(controller) (spells, abilities)                                                                                   |
| `pushedByEffect`                 | stack                 | passes = 0; priority stays (L4 playing a card from inside its effect)                                                                           |
| `attackDeclared(controller)`     | stack, choice         | passes = 0; priority -> other(controller), after the attack triggers                                                                            |
| `triggersPushed`                 | stack                 | passes = 0; priority -> the non-turn player                                                                                                     |
| `passed`                         | stack                 | passes++; returns `'resolve'` at 2 (the count stays until the object is done), else priority -> other                                           |
| `resolved`                       | idle, stack, window:* | passes = 0; priority -> the window holder if a window is open, else the turn player                                                             |
| `windowOpened({kind, then, ev})` | idle, stack, choice   | foe if the non-turn player wants the stop, else turn if the turn player does, else none; returns whether one opened                             |
| `windowPassed(ev)`               | window:*              | foe -> turn when the turn player wants the same stop (Q49), else closes (priority -> turn player, except `end`); returns `{closed, kind, then}` |
| `windowCancelled({kind, ev})`    | any                   | closes that window if it is open (called by the turn transition `extraCombat` for `combatEnd`)                                                  |
| `drawStepBegan` / `turnBegan`    | idle                  | passes = 0; priority -> the turn player (`turnBegan` also clears `respond`)                                                                     |
| `gameStarted(first)`             | idle                  | priority -> the first player of a race                                                                                                          |

The deferred `then` command (a Combat / End turn press waiting for "main phase ended") still runs in `dispatch.js`. `tests/golden/priority.json` pins `[priority, passes, respond]` after every golden command (suite `golden-priority`).

## Stack, priority, attacks

**[proto]** The stack holds spells, abilities and **Attacks** (`kind:'attack'`, no HP, no snapshot; they read the attacker when they resolve). Triggers of an attack sit above it as their own objects; the defender has priority first. Response windows remain only for _enter_ and _end_. `s.pending` and the attack window no longer exist.

## Targeting [old sim]

Categories: Card, Permanent, Creature, Zone, Column, Player, Stack Object, Damage Instance. **[proto]** Finders: `opposingFront`, `attacker`, zone targets, column targets, player targets, list picks. Damage instances are `damage` statuses, so "target a damage instance" (Bandages) is picking from the status list. Red-shielded cards are filtered from all of them.

## Information

**[proto] `Sim.canSee(state, player, card)` is the one rule** for what a player may know: the board (unless covered by a cloud the owner controls), the GY, exile and the stack are public; a hand or the extra deck is known to its owner and to whoever it was revealed to; a deck is known to nobody. The table (face-down cards), the inspector, the deck / extra deck lists and BOTH logs ask it, so a hidden card cannot leak by accident (a test plays bot games with decks that share no card name and fails when a name shows up in a log that may not know it). Each player has their own log (`Narrate.story(Sim.observeStep(pre, post, cmd, events, viewer))`; narrate.js only formats, it never sees the full state, so all hiding lives in `js/sim/observe.js`; an ability whose source is hidden is hidden too): their own cards by name, the other player's hidden cards as "a card", names coloured by owner; the two logs together are the whole game. "All events" shows the raw events (debug; not offered in a Vs Bot game, nor is the bot's log).
AI and UI get a filtered **Observation**, not raw GameState. **[proto]** `Sim.observe(state, player)` (`js/sim/observe.js`) returns plain data with only what that player may know: own hand and extra deck by name; the other hand and extra deck as opaque stubs (ids are hashes of seed + viewer + real id); decks as sizes; cards under an enemy cloud not mentioned; stack objects from hidden sources masked ("King Eye: Ability"); a choice only for its chooser; status texts scrubbed of hidden names. `Sim.observeEvents` filters a command's events the same way. `tests/suites/14-rulings-information.js` plays bot games with disjoint decks and fails when a hidden name or id shows up in an Observation, an event or a log line. The bot reads only its options (`Sim.optionsFor`, below) and the leak test checks those too. The view still reads the full state (a single-process prototype): moving it onto Observations is the next step.

**[engine v2]** `EngineView.see(st, seat, {all})` (`js/engine/view.js`, owner choice 2026-12-06: a new host draws this, the 3D views are reused) is the new engine's Observation: plain JSON with the turn, life / AP / pile counts, zones (main, supports), the stack, every visible object (cards with EngineText text; summons with live power / HP, none when suppressed; stack objects with stack HP and targets), the other hand / extra deck and every deck as stubs (id = hash of seed + seat + real id, stable while hidden), a choice in full only for its chooser. `all` shows everything (Vs self, dev). `EngineView.actions(st, p)` lists the legal commands (Turn.why) for highlights. Suite engine-view replays a fuzz game and checks every step for hidden ids.

**[engine v2]** `EngineHost` (`js/game/engine-host.js`, no DOM): one game state behind `send(p, cmd)` / `view(seat)` / `actions(p)` / `waitingFor()`, every accepted command recorded (`replay()`); `send` turns stub ids back into real ids (`EngineView.real`), so a screen sends what its view shows. **Dev table** (`js/screens/engine-table.js`, main menu "New Engine", dev only; owner choice 2026-12-06: a plain HTML table before the 3D sync): an `EngineHost.fuzz(seed)` game drawn from the seat view only (board as foe back / foe front / own front / own back, thumb..pinky; stack, hand with text, piles, inspector, log), legal commands as buttons, a pending choice as option buttons (order = click order). Vs Bot: seat 1 plays `randomStep`; Vs Self: the seat follows whoever must act, everything shown. New game (seed + 1), Export replay (a `tpwtch-replay` file for `node tests/run.js --replay=FILE`). Labels and layout are `EngineTableLogic` (`js/game/engine-table-logic.js`, suite engine-table).

## Real-time input

Simulation -> `InputWindowRequested` -> presentation prompt -> `PlayerCommand` -> simulation resolves. **[proto]** Only `WaitingForChoice` and empty-stack response windows.

## Determinism and replays

Initial state + RNG seed + commands = same result. Statuses use the global `s.seq` counter, so ids are deterministic too.
**Golden replays** (removed 2026-12-04, re-record once the new decks exist; `tests/golden/replays.json`, suite `26-golden-replays.js`): 12 recorded bot-vs-bot games (seed, options, decks as card ids, commands, an FNV-1a hash of each command's events and of the final state). Replaying the commands must give the same hashes and the bot must choose the same commands: the safety net for refactors and the spec a port must replay. After an intended rules or bot change, `node tests/run.js --record-golden` rewrites the file (one command per line, so the diff shows what changed).

**Bot vs Bot** (`js/game/bot-match.js`, start panel `js/screens/bot-match-ui.js`, main menu button): `BOTS` is the bot list the panel offers (only `random` now; a new bot is one more entry with `decide(state, p, rnd, mem, trace)`). `BotMatch.record(cfg)` makes a replay record with `bb = {seed, bots}`; the Sim seed and each seat's bot generator come from that one seed, so seed + decks + options + bots always play the same match. `BotMatch.run(rec)` plays it headless (max 4000 commands; `end` = decided / max / stuck), then the replay viewer opens it: watched with the animations, or with "Skip presentation" jumped to the end (`Replays.jumpEnd`). The viewer plays the bots again to show their decisions in the log. A summary opens at the end (Export log, Save replay, Watch from start, Run again, Main menu); matches are not saved to Replays unless asked (only 5 are kept).

Replays (`js/screens/replay.js`) are exactly that: seed + both decks + the accepted commands. A replay only views (no gameplay UI, switchable seat, minimisable controls). **Take over** continues it as a new duel (kind `over`, from the start or from the current position; the bot seat is `ui.botSeat`).

## AI

```
AI: BeliefModel (hidden info, sampled worlds) | IPlanner (Greedy/Beam/Determinized/MCTS/ISMCTS) | PersonalityEvaluator (weights)
```

- Loop: observe -> sample worlds -> simulate own actions + responses -> evaluate -> execute first action -> re-plan. Belief: probabilities for opponent hand/deck; revealed cards are certain information.
- Score = StateEvaluation + EventEvaluation; personality = weight vector. Difficulty = search depth, beam width, samples, time budget, noise.
- Branching: hand abilities, response windows, mode / pick choices and Attack objects on the stack add branching; the planner needs to enumerate `Choose` options cheaply. Statuses make state hashing larger: removed statuses should be excluded from hashes.
- **[proto]** Planning not started. The bot (`js/game/bot.js`) is random and never sees the state: `Sim.optionsFor(state, p)` (`js/sim/options.js`) gives it plain data (its legal plays with their zones / columns, abilities, attackers, the pending choice's options, action points), and `Sim.accepts(state, cmd)` tells it whether a command would be accepted without changing the state. `botDecide(options, rnd, mem, legal)` is the whole decision; `botChoose(state, p, rnd, mem)` is the host's wrapper. `Sim.actionsOf` / `Sim.hasAction` drive the UI highlights and automation.

## Simulation lab (dev only)

Headless runs, replay, stats, AI tournaments, personality evolution. Benchmark first: simulated turns/sec on target PC. Removed statuses grow the state; pruning policy needed before long runs (Q32).

## Risks

1. Too many independent systems / no central skill identity (README, Q18).
2. Rule interaction explosion -> generic effect system, not per-card exceptions.
3. Modifier order conflicts (list order solves stat folds only).
4. AI compute.
5. Real-time input vs deterministic sim.
6. Information complexity.
7. Hidden information leaking through timing or through status lists.
8. State growth from kept-but-removed statuses.

## Rules tests

**2026-12-04: every suite and the golden replays were deleted for the card-system redesign (clean rewrite). `Docs/OLD_TESTS.md` lists every old check; the list below describes the old suite.**

Status of the tests in `tests/suites/` (`node tests/run.js`, or `cardGame.selfTest()` in the console; headless):

- [x] Effect APIs valid; determinism; deck phase; draw / action points; placement.
- [x] **Action points** (gain per turn, persist, several, off-turn spending, events) and the **extra deck** (default / custom lists, Fusion cards, materials solver, Widow Maker, L4 with temporary control, deck store and `deckProblem` with an extra deck).
- [x] Combat trample and edge cases; Attack objects (no HP, bonus, cancel, attacker leaving, defender priority).
- [x] Stack HP, LIFO, costs, fizzle; triggers and simultaneous order.
- [x] Infinity Wall, King Eye, Bandages, Avatar, Vine, Superbolt/GrainFall, Black Hawk/Bolt Master, Flash, Retaliate, shields, Spirit, Shieldguard.
- [x] War Drum, Deep Sea Shark, Quick Intuition, Ambush of the Night.
- [x] **Statuses:** list order and folds (order matters), removal on leaving the board (kept, greyed), `keep`, zone-bound (`revealed`, vault), expiry, aura enter / leave / return, linked ability, player list folds, `nogain`.
- [ ] Creeping Parasite modes other than 0 reveal.
- [ ] Undo removing tokens (view); foe-side attacker direction in the view.
- [ ] Zone/column restrictions block the intended operations _(partly)_.
- [ ] Base stats persist; equipment changes only current stats _(not built)_.
- [x] Observations and logs leak nothing hidden (bot games with disjoint decks); [ ] the AI and the view read Observations only _(not built)_.
- [ ] Simulated games reproduce real-game outcomes _(needs command recording)_.

## 3D side view

`js/anim/` holds the 3D side view: config in `config/`, assets in `assets/`. The Sim is untouched; the view reads its events (attack, damage, cards leaving the board) and plays the animations. Details: `Docs/ANIMATION_3D.md`. `js/view/hand-scroll.js` scrolls a big hand with the mouse wheel (top and side view); `js/core/back-nav.js` maps the browser Back button (popup: cancel, deck editor / replay: Exit, game: Surrender popup, menu: nothing).

`js/content/cardDescription.json` = the written card descriptions (CardText in cards.js; the generated text is the default, the inspector's "Text" button switches, the card data never changes). `js/core/camera-config.js` + `config/camera.json` = top view / classic camera / seat turn (see `Docs/CAMERA.md`). `anim3d.html` + `js/anim/card-models.js` + `js/anim/card-preview.js` = the standalone 3D card preview (`?anim3d`), models in `assets/3dModels/cards/`. Sim: `Sim.choicePicks` (the legal picks of a choice and HOW each is answered: click / zone / player / list / button, plus the kind of the whole choice: pick / pair / trigorder / declare / shift; the highlight, board clicks, target selection and pick panel read only that), `Sim.stopOn`, `Sim.slotSeen` (logs and observed events hide where a hidden card stands).

**Player avatars** (`js/avatar/`, `js/screens/character-select.js`, `config/avatars.json`, `config/stats.json`, `Docs/AVATARS.md`). Start > character selection scene (own screen and renderer) > Confirm > duel. The Sim only records `state.avatars` (`{character, outfit}` per seat, public in Observations, kept by replays) and emits `CardPlayed`; everything else is presentation: `AvatarView` keeps one `Character3D` per seat (made at the duel start, shown in the side view only), the life bar rows carry the avatar icons. The 3D view keeps a camera the player moved across resizes and lets the own hand slide sideways (`Docs/CAMERA.md`).
