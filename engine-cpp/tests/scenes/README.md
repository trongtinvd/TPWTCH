# Scenes: tests of cards and rules as data

Each file is a list of scenes. `tpwtch-cli scenes engine-cpp [part of a name]` plays them with the cards in `godot/cards`; GitHub does it after every push.

```json
{
  "name": "Archer: its cost",
  "table": {"board": [{"zone": "z0f1", "cards": ["4_archer"]}], "life": [10, 10]},
  "do": [
    {"activate": "4_archer"},
    {"settle": true},
    {"expect": {"life": [9, 8], "hp": {"4_archer": 2}}}
  ]
}
```

- `table`: the same as the Test table in the game: `hand`, `gy`, `exile` (a list for each player), `board` (zone `z0f1` = player 0, front, column 1 from 0; the first card is the main summon, the others lie beneath it), `life`, `ap` (9 each when left out), `first`. Also beside it: `deck`, `avatar`, `stage`, `cards` (cards that exist only in this test).
- `do`, one after another, `"p": 1` for the second player: `cast`, `activate` (with `i` for the second spell), `attack`, `role` (`combat`, `passing`), `pass`, `answer` (a list), `settle` (both pass until the stack is empty), `refused` (a command that must not work), `expect`.
- `expect`: `life`, `ap`, `hand`, `deck` (both players), `stack`, `turn`, `winner`, `asked` (who is asked something), and for a card `place` (a zone, `hand`, `gy` ..), `hp`, `power`, `controller`.
- A card is named by its id; `4_archer#2` is the second one.
