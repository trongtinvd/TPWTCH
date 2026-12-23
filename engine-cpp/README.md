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
| `core/` | the canonical text and hash of a state, the random numbers |
| `cards/` | the card loader (capsules and checks written out in place, type words); `catalog.json` = the node catalog, made from JS |
| `cli/` | the command line; the only part that reads files |
| `tests/golden/` | the golden set: recorded games with the hash of the state after every command |
| `tests/vectors.json` | inputs with the JS engine's answers, made from JS |
| `third_party/` | nlohmann/json 3.11.3 (MIT) |

**After a change to a node, a card or a rule in JS:** `node tests/run.js --golden=engine-cpp/tests/golden --fuzz=100` (about 20 minutes, only when a rule or the cards change), then `node tests/run.js --cpp-files`.

## Rules for the code

- Standard C++20 only: no Windows, Android or Godot calls, no files outside `cli/`, no clock in a rule, no threads.
- Random numbers only from `core/random.hpp`. Sorting only with `std::stable_sort`. Never walk an unordered container where the order can reach the state.

## Not built yet

The card check, the state with its undo log, the rules. Next: the state and the undo log, then board, turn and stack.
