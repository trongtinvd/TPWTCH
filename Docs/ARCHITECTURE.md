# Architecture

**Rules are data + an engine, not presentation code.** The engine plays the cards' data (`CARD_DATA.md`) by the rules (`RULES.md`). It knows nothing of models, sounds or screens: it takes **commands** and says what each player may see. Players and bots use it the same way, so games without a picture, replays, tests and balance runs come for free.

```
godot/cards/*.json -> rules library (C++) <- JSON -> Godot: screens, board, makers, bot in the background
```

| Folder | What | How it works |
|---|---|---|
| `godot/` | the game: a Godot 4.8 project (GDScript), the cards, stages, models | `godot/README.md`, `ASSETS.md` |
| `engine-cpp/` | the rules library: standard C++20, no files, no clock, no platform code. Built by GitHub for Windows, Android, Linux and the web | `engine-cpp/README.md` |
| `Docs/` | the rules, how cards are written, this | |
| `.github/workflows/` | `engine-cpp.yml` tests, `godot.yml` builds the library and tries Android, `static.yml` publishes the web game | |

Until December 2026 there was a three.js version with an engine in JavaScript. The C++ engine was compared with it command by command; its answers live on as tests. It is in git before the commit that removed it.

## Who does what

| Part | Owns | Never does |
|---|---|---|
| **Engine** (`rules/`, `nodes/`) | the rules: a command gives a new state and events, or a reason why not. Legality, questions, stops, random numbers from the seed | know who runs it, pick for a player, wait |
| **Game** (`api/game`) | one game: whose command it is, its version (`rev`), the replay, the logs in words, the bot seats, hiding what a seat may not see | rules, drawing |
| **Client** (`godot/`) | everything the player sees and does: automatic passes, answering questions with one possible answer, warnings, wording, animations | work out rules: it reads the legal commands and options it is sent |

- **One function:** `Library::request`, JSON in and out (`engine-cpp/api/library.hpp`). In Godot `Library.request(..)`, in the browser the same as WebAssembly beside the page.
- **Commands are explicit:** every field, no other field, the right types, else `shape`. A command names the `rev` it was made on; an old one is refused (`stale`).
- **Refused or fizzled:** a command that is illegal when it is sent changes nothing. A spell whose target became illegal fizzles when it resolves.
- **The engine never picks for a player.** It asks even when one answer is possible; the client answers by itself if the player wants that.
- **Hidden things** reach a seat as stubs whose ids say nothing.
- **The view while a question waits** in the middle of a resolution shows the board as it is at that moment.
- **The log** is first a tool for finding bugs: every change is an event with its place in the replay; the player's lines are made from them, "all events" shows them all.

**Commands** (player `p` is 0 / 1; anything else `player`; an unknown command `command`):

| Command | Fields | Refused with |
| -------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------- |
| `pass` `draw` (debug only) | none | `turn` `open` `priority` `step` |
| `cast` | `card` (id) | `card` `cond` `mode` `target` `cost`, timing as above |
| `activate` | `obj` (id), `i` (number) | `ability` `place` `control` `once`, the same as cast |
| `attack` | `obj` (id) | `step` `attacker` `cannot` `counter` |
| `answer` | `ids` (list) | `choice` (none, or not yours), `answerOption` `answerTwice` `answerCount` |
| `cancel` | none | `choice`, `cancel` (cannot be taken back) |
| `setStop` | `role`, `kind`, `on` (true / false) | `stop` |
| `surrender` `leave` | none | `over` |
| `continue` | none | `result` (not decided), `over` (already said) |
| `devAdd` (DEV ONLY, Card Builder) | `cardId` (a card of the game's cards) | `dev` (not a cfg.dev game), `card` (unknown or a token) |

While a question waits only `answer`, `cancel`, `setStop`, `surrender`, `leave`, `devAdd` are legal (`choice`). After the end everything but `continue` is `over`; once both players continue the game goes on.

A question (`st.choice`): `player`, `options`, `min`, `n` (the most), `about`, `shown`; the seat view adds `cancel`. `min` = `n` except optional targets and fusion materials (0).


## The card engine

One function per node of the catalog (`engine-cpp/cards/catalog.json`: arguments, words and explanation of each).

**Choices mid-spell (replay with answers):** when a step needs an answer it does not have, the engine restores the state from before that step and records a pending choice; when the answer comes, the step runs again from that snapshot with every answer so far. Nodes stay synchronous (`ctx.choose` reads the answer list); the seeded generator lives in the state, so a rerun is exact.

**Contract of a node implementation:** `impl(ctx, args)` where `args` are the raw subtrees and `ctx.ev(arg)` evaluates one. Arguments are evaluated only when the node asks (then, combine, if, and, or, fallback need that; plain nodes evaluate all, left to right). A node never throws on game input: empty set, dead object, a target that left, 0 or negative numbers give a defined result (bad math = 0). Unknown nodes cannot reach the engine (the loader rejects them).

**Dictionary and maps** (`CARD_DATA.md` "Engine functions and maps"):

- A dictionary is a chain of map entries `{name, to, declaredIn, source, seq}` over the base dictionary. Lookup walks newest to oldest; the first entry for the name wins and gets `previousValue` = the same name looked up in the rest of the chain (rule 1, newest outside).
- `to` is resolved in `declaredIn`, the dictionary where the map was declared (rule 2, no self-loops). A capsule target is already inlined, so it is just a tree run with that dictionary.
- Chain order, oldest first: base -> board passives -> statuses on the object -> wrappers on the spell -> inline `map(..)`. Within one level: `seq` (when it entered).
- Engine checks (`power`, `canBeTargeted`, `canUseZone`, ...) are dictionary entries too. Combat, targeting, the UI and the bot call `Engine.call(name, args, state)`, never a field directly.
- **Once per event:** an event carries the set of map ids that changed it; a map already in it is skipped (rule 3).
- **Two steps** (rule 5): first fold each object's spell list (`spellsOf`) reading printed values; then only the surviving passives add their value maps. **Granted spells** (owner 2026-12-22, `rules/stats.cpp`): a passive may map `spellsOf` too. The granting passives are worked out before the game dictionary, in rounds (each reads the spells of the round before, until nothing changes, 8 at most) and with the base dictionary: board places and printed values only, a changed power / controller is not seen. Cached per state version; a pool without such a passive costs nothing. `Stats.spellsOf` gives granted ones a `seq` (since when), `Stats.spellsChanged` tells the view to show the live spells. Zones and players get no spells this way (`addMap` for them). Suite `engine-attach`.
- **No free zone** (owner 2026-12-22): a seat's view marks its own unit / enchantment cards that would find no free zone now: `noRoom: 'front' | 'back'` (the view); the client asks before the cast, `sendChecked` in the board sends it. The engine leaves a `noRoom` event when a summon finds none. Other log-only events: `unaffected` (`Targets.touch`), `foundNothing` kind `damage`, `counter` with a negative `n`.
- **Secrets** (owner 2026-12-22, `rules/`): a secret map status has `secret` = the id of its record in `st.secrets` (`{id, by, source, name, what, on, cands, seq, open}`). the view leaves the status and its map out of the other seat's view (`Board.knows`) and gives `view.secrets` (`on` only for its maker, else the candidates not ruled out yet); events with `secret` = the seat that may read them reach the other one as `unknown` / an answer without ids. A trigger granted by a secret opens it when it triggers; `GreedyBot.eyeCopy` drops the foe's.
- **Self-reading:** a call already in progress (same name + args) returns the base value (rule 7).
- **Cache:** results keyed by name + args, cleared when `state.ver` changes; every state write bumps `state.ver` (rule 8).
- **Granted passives** live inside the dictionary of the map that granted them (rule 6).


**Limits:** capsules in capsules stop at 200 MB; a command may run 10 s, then it is an engine error: it is refused, the game is as before, and the log says so.

## The same game everywhere

- The same cards, seed and commands give the same state after every command, on every computer. Random numbers come only from the seed in the state.
- **A replay** holds everything to play the game again: the cards, type words, decks, seed, commands, and the hash of the end. A test table is part of it.
- **The hash** of a state is the FNV-1a of its canonical text (sorted keys, UTF-8), 8 digits.

## Bots

The greedy bot (`engine-cpp/bot/`) tries every legal move on a copy of the game, plays the turn on in a simple way, and scores the ends with the weights in `godot/config/bots/`. It never uses what its seat may not know. In Godot it thinks in a thread of its own, in the browser in small slices. The bot tournament plays many games at once and keeps every result for the card values (`godot/game/market.gd`).

## Tests

- Engine: `engine-cpp/README.md`, "The tests". New tests are scenes: a table, what the players do, what must be true then (`engine-cpp/tests/scenes/README.md`).
- Every card and stage file is checked by GitHub after every push.
- Godot: `godot/tests/*.gd`, started by hand (`godot/README.md`, "Building").
