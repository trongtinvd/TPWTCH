# The game in Godot

Open this folder in **Godot 4.8** (Import, `project.godot`): the standard version, not the .NET one, which cannot make a web game. Older versions cannot load the rules library. First run `get-library.bat` once: it downloads the rules library. Run it again when the rules changed (close Godot first).

## Where things are

| Folder | What | Yours to change |
|---|---|---|
| `assets/styles/<style>/` | models, pictures, materials, stages for one look | yes |
| `scenes/` | the screens: `menu`, `game`, `board`, `decks`, `maker`, `table`, `ui` (card face, theme) | the `.tscn` and `.tres` yes; keep the names marked with % |
| `cards/`, `stages/` | the cards, bosses and stages, one file each: made with the Card Builder and the makers in the menu | yes |
| `config/` | styles, decks, card types, the bot's weights | yes |
| `autoload/`, `game/`, the `.gd` files | code | no need |
| `addons/tpwtch/` | the rules library (from `engine-cpp`) | no |

## Changing the look

The full guide for models, animations, the board, the card face, screens and settings: [Docs/ASSETS.md](../Docs/ASSETS.md). In short:

The game asks for its things by name. For `cards/3_zap` it takes the first file it finds:

1. `assets/styles/<style>/<platform>/cards/3_zap.glb` (platform: `windows`, `android`, `web`)
2. `assets/styles/<style>/cards/3_zap.glb`
3. the same two in `assets/styles/default/`
4. the card's own `art` file

`.tscn`, `.glb`, `.tres`, `.gdshader`, `.png` and others work. A style only needs the files that differ. The player picks the style in Settings; the list is `config/styles.json`.

| Name | What it is |
|---|---|
| `cards/<card id>` | the model on the board (and its picture on the card) |
| `cards/<card id>_picture` | another picture for the card face |
| `board/table` | everything around the board: ground, sky, light (now `scenes/board/table.tscn`) |
| `board/tables/<stage id>` | the same for the battles on one stage |
| `board/zone`, `board/pile`, `board/role` | one tile. A node called `Mesh` with a StandardMaterial3D is coloured by the game |
| `materials/zone` | only the material of the tiles |
| `ui/card_face` | the card face (now `scenes/ui/card_face.tscn`) |
| `avatars/<boss id>` | the round picture of a boss or a player's avatar (.png, .svg ..) |

Colours, fonts, buttons and panels of every screen are in one file, `scenes/ui/theme.tres` (open it in Godot, or change one part of a screen in its scene). Panels with a gradient use `GradientBox`, a style box of this project. The fonts in `assets/fonts` are free (their licences are beside them).

Animations of a model are found by name, in any style and with any skeleton: `enter`, `idle`, `idle_wounded`, `attack`, `hit`, `dies`, `playing_card`.

## Cards, bosses and stages

A boss is an avatar for the bot: a name, a life, a picture, the three spells every avatar has (Value, Combat, Passing) and any others. A stage is a list of extra spells for the boss fought on it. When the project runs from Godot the menu has **Card Builder**, **Make a boss** and **Make a stage**. They work the same way:

- Choose a spell on the left, or add one. "Copy a spell of a card" takes one from any card or boss to start from.
- In the middle is the spell, one node on a line. Click a slot (`+` or `○`), then a node on the right; or drag it there. Click a node to replace it. `Ctrl+C`, `Ctrl+V` and `Delete` work on the chosen place, `Ctrl+Z` undoes. Below it stands what the rules read, so you see whether it says what you mean.
- On the left stands what is missing or wrong; click a line to go there.
- "Play against it" (a card: "Play with it in your hand") starts a game with the draft, without saving. Leaving the game comes back to the maker. The draft is also kept when you close the game.
- "Save into the game" writes `cards/<id>.json` or `stages/<id>.json`. A card is in the deck editor at once. The id of a boss or a stage goes in a battle (below) as its Avatar or Stage.
- A card also has a frame, a model or picture (the file is copied into the project), types and packs. **How it is summoned** begins with a node of its frame; an extra deck unit has a **Summon rule** with its materials.

## Test table

**Test table** in the menu starts a game from any position: choose a place, click cards (or drag them), set life, action points, avatars, a stage and who begins. The first card of a zone is its main summon, the next ones lie beneath it. Right click takes a card away. Tables can be saved under a name. The makers have a button "To the test table" that takes the draft along.

## Story, gauntlet and other lists of battles

Every file in `config/battles/` is a list of battles with its own rules and gets a button in the menu. Double-click one in Godot and edit it in the Inspector: add a battle, give it a name, texts, a picture, a cutscene before and after, what the boss says, the boss's deck, avatar, stage and life. For a new list: right-click the folder, New Resource, `BattleList`.

- **The boss's deck** is the name of a built-in deck. Make the deck in the deck builder (start the game from the editor) and press "Put into the game": it is written to `config/decks.json`. Without a deck the boss gets a random one, the same every time.
- **A story** (`Is Run` off): a win opens the next battle.
- **A run** (`Is Run` on): one battle after another with one deck. A card that is not in the hand, the deck or the extra deck at the end of a battle is spent, life carries over, after a win the player chooses new cards, a loss ends the run, a draw is played again with the life and the cards from before it. Each of these can be changed in the Inspector.

The rules are in `game/progress.gd`; `tests/battles.gd` checks them.

## Card values

Every game of the bot tournament is one line in `user://matches.jsonl` (`Project > Open User Data Folder`). The values are worked out from all of them each time, so the formula at the top of `game/market.gd` can be changed without losing anything. Cards of the packs that begin with MTG or YGO have no value.

## Building

`Project > Export` has Windows, Android and Web. For the web copy `tpwtch.js` and `tpwtch.wasm` (from `build/web` after `get-library.bat`) beside `index.html`. GitHub does it after every push: https://trongtinvd.github.io/TPWTCH/play/

Tests: `godot --path godot --script res://tests/play.gd -- 1` plays a game with random clicks; `tests/screens.gd` opens every screen; `tests/look.gd` takes pictures of a replay; `tests/models.gd` checks animations and the table of a stage; `tests/story.gd` checks cutscenes and the lines of a boss; `tests/table.gd` plays from the test table; `tests/maker.gd` makes a stage, a boss and a card.
