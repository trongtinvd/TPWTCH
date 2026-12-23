# The C++ rules engine

The same game as the JS engine in `js/engine/`: the same cards, seed and commands give the same state after every command. The JS engine is the reference until the browser runs on this one.

## Build and test

Needs CMake 3.20 and a C++20 compiler (Visual Studio 2022, GCC 12 or Clang 15 and newer). Nothing else to install.

```
cmake -S engine-cpp -B engine-cpp/build
cmake --build engine-cpp/build --config Release
ctest --test-dir engine-cpp/build -C Release --output-on-failure
```

GitHub does the same on Linux and Windows for every push that touches this folder (`.github/workflows/engine-cpp.yml`).

## What is here

| Folder | Content |
|---|---|
| `core/` | the canonical text and hash of a state, the random numbers, texts as numbers, `Ref` (a player, zone or object) and `Value` |
| `cards/` | the card loader (capsules and checks written out in place, type words); `catalog.json` = the node catalog, made from JS |
| `state/` | everything a game is at one moment, and the undo log |
| `rules/` | the card pool ready to play, the evaluator of spell trees, the dictionary of maps, moves, triggers, damage, the stack, combat, the turn and the commands |
| `nodes/` | one function per catalog node, grouped as in `js/engine/nodes/` |
| `view/` | what one seat may see, as JSON: the view, the events, the commands open to a player; the card text in plain English |
| `bot/` | the greedy bot |
| `api/` | the library as clients use it: `Library::request`, JSON in and out: cards, decks, games, bots, replays |
| `godot/`, `wasm/` | the library for Godot (Windows, Android, Linux) and for a web page |
| `cli/` | the command line; the only part that reads files |
| `tests/golden/` | the golden set: recorded games with the hash of the state after every command |
| `tests/vectors.json` | inputs with the JS engine's answers, made from JS |
| `third_party/` | nlohmann/json 3.11.3 (MIT) |

**After a change to a node, a card or a rule in JS:** `node tests/run.js --golden=engine-cpp/tests/golden --fuzz=100` (about 20 minutes, only when a rule or the cards change), then `node tests/run.js --cpp-files`.

## The state and undo

Reading gives a const reference. The only way to change a part of the state is its `edit..()` / `add..()` function, which first notes the part for the undo log, so a write that skips the log does not compile. `Trial trial(state);` undoes everything at the end of its block unless `trial.keep()` was called; trials can stand inside trials.

`ctest` checks it with about 2500 states of the golden games, which the JS engine writes first (needs Node): each is taken over, turned into the next one and undone again, and every hash is compared.

## Spell trees and maps

A spell tree is a `Value`: a list that starts with the name of its node, never changed. `Rules::eval` looks the name up in the dictionary of its context and calls the function with the arguments not worked out yet (`Args`). A map makes a new dictionary over the old one; `Rules::dictionary()` is the game dictionary (every working passive and every map lying on something, in the order of time), built again when `State::version()` changed. A player inside a `Value` is the number 0 or 1, as in JS.

`ctest` also asks every state what the JS engine asked it (values of cards, maps, random trees that only read) and compares the answers.

## Rules for the code

- Standard C++20 only: no Windows, Android or Godot calls, no files outside `cli/`, no clock in a rule, no threads.
- Random numbers only from `core/random.hpp`. Sorting only with `std::stable_sort`. Never walk an unordered container where the order can reach the state.

## Playing

`Rules::setUp` starts a game from the config and the decks of a replay, `Rules::act` runs one command of a player, `Rules::why` says why a command is refused (nothing = it is legal). A cast, an activation, a resolution and the pending triggers are steps: one that needs an answer stops, everything it did is undone, and the question waits in `State::choice()`; the answer runs the step again with every answer so far.

`tpwtch-cli play engine-cpp` plays every golden game and compares the hash after every command (part of `ctest`). `tpwtch-cli dump engine-cpp golden-007.json 12` prints the state of that game after 12 commands.

## What a seat sees

`Views views(rules);` (made before `setUp`, it also gives the questions their words) then `views.see(seat)`, `views.event(e, seat)` and `views.actions(player)` give the same JSON as `EngineView` and `EngineEvents` in JS. A client draws this and never the state: a hidden card is only a stub whose id says nothing about the card; `views.real(seat, id)` turns that id back when it comes in an answer. While a question waits in the middle of a resolution, the view shows the board as it is at that moment. The texts of a view are never part of the hash.

`tpwtch-cli view engine-cpp golden-004.json 150 "seat 0"` prints what seat 0 sees after 150 commands (also `all`, `"events 1"`, `"commands 0"`).

## The greedy bot

`GreedyBot bot(pool, seed);` then `bot.choose(state, player, stop)` gives the commands it would send, best first. It plays on its own copy of the game, never on yours. The library has no clock: `stop` is asked after every command it tries, and `true` ends the thinking with the best move so far. With the last argument `true` the decision also says why (the note of a replay).

`tpwtch-cli botgame REPLAY.json engine-cpp 29` lets two of them play a new game with the cards and decks of a replay and says how long they thought. The full greedy game with seed 29 (Full Pool decks, no deadline, 120 decisions, 3100 endings; 2026-12-23, the same machine): 381 s in JS, 10 s in C++; the slowest decision 41 s and 1 s.

## Compared with JS in six ways

| What | Command | Where |
|---|---|---|
| the golden games | `tpwtch-cli play engine-cpp` | `ctest` |
| what each seat sees in the golden games: views, events, open commands, ids | `node tests/run.js --cpp-views=FILE`, then `tpwtch-cli views FILE engine-cpp` | `ctest` |
| what the greedy bot decides in golden games: the commands, scores and reasoning | `node tests/run.js --cpp-bots=FILE`, then `tpwtch-cli bots FILE engine-cpp` | `ctest` |
| whole games through the API: every message to both seats, their logs in words, the bots | `node tests/run.js --cpp-games=FILE`, then `tpwtch-cli games FILE engine-cpp` | `ctest` |
| what every JS test suite does: each command and spell node, with the state before it; what the seats see after every 5th command (`--step=1`: every one) | `node tests/run.js --cpp-suites=FILE`, then `tpwtch-cli suites FILE engine-cpp` | `ctest` |
| new random games | `node tests/run.js --cpp-fuzz=DIR --fuzz=100 --seed=5000`, then `tpwtch-cli play engine-cpp DIR` | GitHub, 40 other games on every push |

So a new JS test tests both engines. Rare cases no game reaches stand in `tests/suites/engine-corners.js`.

## Not built yet

Nothing of the rules. The card check stays in JS.
