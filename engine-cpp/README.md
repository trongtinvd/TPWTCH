# The C++ rules engine

The rules of the game: the same cards, seed and commands give the same state after every command, on every computer. It was made after a JavaScript engine (gone since December 2026, still in git), whose answers are kept as tests.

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
| `cards/` | the card loader (capsules and checks written out in place, type words); `check` = what is wrong in a card; `catalog.json` = the node catalog: every node with its arguments, words and explanation |
| `state/` | everything a game is at one moment, and the undo log |
| `rules/` | the card pool ready to play, the evaluator of spell trees, the dictionary of maps, moves, triggers, damage, the stack, combat, the turn and the commands |
| `nodes/` | one function per catalog node |
| `view/` | what one seat may see, as JSON: the view, the events, the commands open to a player; the card text in plain English |
| `bot/` | the greedy bot |
| `api/` | the library as clients use it: `Library::request`, JSON in and out: cards, decks, games, bots, replays |
| `godot/`, `wasm/` | the library for Godot (Windows, Android, Linux) and for a web page |
| `cli/` | the command line; the only part that reads files |
| `tests/golden/` | the golden set: recorded games with the hash of the state after every command |
| `tests/scenes/` | small tests of cards and rules, written as data (how: the README there) |
| `tests/answers.tar.xz` | what the engine answered before (below) |
| `tests/vectors.json` | inputs and answers of the small parts: hash, texts, random numbers, the loader |
| `third_party/` | nlohmann/json 3.11.3 (MIT) |

**A new node:** describe it in `cards/catalog.json` (one node on a line) and write its function in `nodes/`. **A new card:** the Card Builder in the game; `ctest` checks every card file.

## The state and undo

Reading gives a const reference. The only way to change a part of the state is its `edit..()` / `add..()` function, which first notes the part for the undo log, so a write that skips the log does not compile. `Trial trial(state);` undoes everything at the end of its block unless `trial.keep()` was called; trials can stand inside trials.

`ctest` checks it with about 2500 states of the golden games: each is taken over, turned into the next one and undone again, and every hash is compared.

## Spell trees and maps

A spell tree is a `Value`: a list that starts with the name of its node, never changed. `Rules::eval` looks the name up in the dictionary of its context and calls the function with the arguments not worked out yet (`Args`). A map makes a new dictionary over the old one; `Rules::dictionary()` is the game dictionary (every working passive and every map lying on something, in the order of time), built again when `State::version()` changed. A player inside a `Value` is the number 0 or 1.

`ctest` also asks every state about 180 questions (values of cards, maps, random trees that only read) and compares the answers.

## Rules for the code

- Standard C++20 only: no Windows, Android or Godot calls, no files outside `cli/`, no clock in a rule, no threads.
- Random numbers only from `core/random.hpp`. Sorting only with `std::stable_sort`. Never walk an unordered container where the order can reach the state.

## Playing

`Rules::setUp` starts a game from the config and the decks of a replay, `Rules::act` runs one command of a player, `Rules::why` says why a command is refused (nothing = it is legal). A cast, an activation, a resolution and the pending triggers are steps: one that needs an answer stops, everything it did is undone, and the question waits in `State::choice()`; the answer runs the step again with every answer so far.

`tpwtch-cli play engine-cpp` plays every golden game and compares the hash after every command (part of `ctest`). `tpwtch-cli dump engine-cpp golden-007.json 12` prints the state of that game after 12 commands.

## What a seat sees

`Views views(rules);` (made before `setUp`, it also gives the questions their words) then `views.see(seat)`, `views.event(e, seat)` and `views.actions(player)` give JSON. A client draws this and never the state: a hidden card is only a stub whose id says nothing about the card; `views.real(seat, id)` turns that id back when it comes in an answer. While a question waits in the middle of a resolution, the view shows the board as it is at that moment. The texts of a view are never part of the hash.

`tpwtch-cli view engine-cpp golden-004.json 150 "seat 0"` prints what seat 0 sees after 150 commands (also `all`, `"events 1"`, `"commands 0"`).

## The greedy bot

`GreedyBot bot(pool, seed);` then `bot.choose(state, player, stop)` gives the commands it would send, best first. It plays on its own copy of the game, never on yours. The library has no clock: `stop` is asked after every command it tries, and `true` ends the thinking with the best move so far. With the last argument `true` the decision also says why (the note of a replay).

`tpwtch-cli botgame REPLAY.json engine-cpp 29` lets two of them play a new game with the cards and decks of a replay and says how long they thought.

## The tests

| What | Command |
|---|---|
| the golden games: 203 whole games, the hash of the state after every command | `tpwtch-cli play engine-cpp` |
| scenes: a table, what the players do, what must be true then | `tpwtch-cli scenes engine-cpp` |
| random games: nothing stops the engine, every command it offers works, a replay is the same game | `tpwtch-cli fuzz engine-cpp GAMES SEED` |
| the card check, and every card and stage file of the game | `tpwtch-cli checks FILE engine-cpp` |
| 17,000 commands and spell nodes of 3,200 older tests, each with the state before it | `tpwtch-cli suites FILE engine-cpp` |
| states and undo, what each seat sees, the greedy bot, whole games through the API | `tpwtch-cli states / views / bots / games FILE engine-cpp` |

`ctest` runs all of them (the files are unpacked from `tests/answers.tar.xz`), GitHub too, with other random games every time.

**After a rule was changed on purpose** the golden games and the kept answers differ. Look at what differs first: it must be what you wanted. Then `engine-cpp/tests/bless.sh path/to/tpwtch-cli` writes the answers of the engine as it is now.
