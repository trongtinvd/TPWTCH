# The game in Godot

Open this folder in **Godot 4.8** (Import, `project.godot`). First run `get-library.bat` once: it downloads the rules library. Run it again when the rules changed (close Godot first).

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

## Card values

Every game of the bot tournament is one line in `user://matches.jsonl` (`Project > Open User Data Folder`). The values are worked out from all of them each time, so the formula at the top of `game/market.gd` can be changed without losing anything. Cards of the packs that begin with MTG or YGO have no value.

## Building

`Project > Export` has Windows, Android and Web. For the web copy `tpwtch.js` and `tpwtch.wasm` (from `build/web` after `get-library.bat`) beside `index.html`. GitHub does it after every push: https://trongtinvd.github.io/TPWTCH/play/

Tests: `godot --path godot --script res://tests/play.gd -- 1` plays a game with random clicks; `tests/look.gd` takes pictures of the screens.
