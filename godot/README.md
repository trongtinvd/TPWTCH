# The game in Godot

Open this folder in **Godot 4.8** (Import, `project.godot`). Older versions cannot load the rules library. First run `get-library.bat` once: it downloads the rules library. Run it again when the rules changed (close Godot first).

## Where things are

| Folder | What | Yours to change |
|---|---|---|
| `assets/styles/<style>/` | models, pictures, materials, stages for one look | yes |
| `scenes/` | the screens: `menu`, `game`, `board`, `decks`, `ui` (card face, theme) | the `.tscn` and `.tres` yes; keep the names marked with % |
| `cards/`, `stages/` | the cards and stages, one file each, made with the Card Builder | yes |
| `config/` | styles, decks, card types, the bot's weights | yes |
| `autoload/`, `game/`, the `.gd` files | code | no need |
| `addons/tpwtch/` | the rules library (from `engine-cpp`) | no |

## Changing the look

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
| `board/zone`, `board/pile`, `board/role` | one tile. A node called `Mesh` with a StandardMaterial3D is coloured by the game |
| `materials/zone` | only the material of the tiles |
| `ui/card_face` | the card face (now `scenes/ui/card_face.tscn`) |

Animations of a model are found by name, in any style and with any skeleton: `enter`, `idle`, `idle_wounded`, `attack`, `hit`, `dies`, `playing_card`.

## Story, gauntlet and other lists of battles

Every file in `config/battles/` is a list of battles with its own rules and gets a button in the menu. Double-click one in Godot and edit it in the Inspector: add a battle, give it a name, texts, a picture, the boss's deck, avatar, stage and life. For a new list: right-click the folder, New Resource, `BattleList`.

- **The boss's deck** is the name of a built-in deck. Make the deck in the deck builder (start the game from the editor) and press "Put into the game": it is written to `config/decks.json`. Without a deck the boss gets a random one, the same every time.
- **A story** (`Is Run` off): a win opens the next battle.
- **A run** (`Is Run` on): one battle after another with one deck. A card that is not in the hand, the deck or the extra deck at the end of a battle is spent, life carries over, after a win the player chooses new cards, a loss ends the run. Each of these can be changed in the Inspector.

The rules are in `game/progress.gd`; `tests/battles.gd` checks them.

## Card values

Every game of the bot tournament is one line in `user://matches.jsonl` (`Project > Open User Data Folder`). The values are worked out from all of them each time, so the formula at the top of `game/market.gd` can be changed without losing anything. Cards of the packs that begin with MTG or YGO have no value.

## Building

`Project > Export` has Windows, Android and Web. For the web copy `tpwtch.js` and `tpwtch.wasm` (from `build/web` after `get-library.bat`) beside `index.html`. GitHub does it after every push: https://trongtinvd.github.io/TPWTCH/play/

Tests: `godot --path godot --script res://tests/play.gd -- 1` plays a game with random clicks; `tests/screens.gd` opens every screen; `tests/look.gd` takes pictures of the screens.
