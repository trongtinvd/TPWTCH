# Your manual work in Godot: looks, models, animations, settings

All folders below are inside `godot/` (Godot calls that folder `res://`). Use the standard Godot 4.8. "Card id" is the name of the card's file without `.json`, for example `3_zap`.

Never change these: `addons/tpwtch`, `.godot`, `build`. Every imported file gets a `.import` file beside it: commit both.

## 1. Where everything is

| I want to change | Where |
|---|---|
| The model of a card or summon | `assets/styles/<style>/cards/<card id>.glb` |
| The picture on the card face | `assets/styles/<style>/cards/<card id>_picture.png` |
| The round picture of a boss or avatar | `assets/styles/<style>/avatars/<avatar id>.png` |
| Table, sky, light, everything around the board | `assets/styles/<style>/board/table.tscn`, for one stage `board/tables/<stage id>.tscn` |
| The tiles, the attack sword, the glow | `assets/styles/<style>/board/`, `assets/styles/<style>/materials/` |
| The card itself (frame, title, numbers) | `assets/styles/<style>/ui/card_face.tscn` |
| Colours, buttons, panels, fonts of all screens | `scenes/ui/theme.tres` |
| The layout of one screen | its scene in `scenes/` (section 7) |
| Effects of spells, hits, deaths | `assets/styles/<style>/effects/` (section 9) |
| Sounds, music | `assets/styles/<style>/sounds/`, `assets/styles/<style>/music/` (section 10) |
| Small icons | `assets/icons/` |
| The list of styles | `config/styles.json` |
| Story and gauntlet | `config/battles/*.tres` (Inspector) |
| Cards, bosses and stages | menu: "Card Builder", "Make a boss", "Make a stage" (only when the game runs from Godot) |
| Built-in decks | deck editor: "Put into the game" (writes `config/decks.json`) |

The placeholder models are in `assets/3dModels/cards/`. Leave them: the game uses them for every card that has no model of yours yet.

## 2. Styles (the asset profiles)

A style is a folder in `assets/styles/`. It only needs the files that are different. The rest comes from the `default` style, then from the placeholders.

The game asks for a thing by its name, for example `cards/3_zap`, and takes the first file it finds:

1. `assets/styles/anime_3d/windows/cards/3_zap` : this style, made for this platform
2. `assets/styles/anime_3d/cards/3_zap` : this style
3. `assets/styles/default/windows/cards/3_zap`
4. `assets/styles/default/cards/3_zap`
5. the placeholder

The platform folder is `windows`, `android` or `web`. You need it only for a lighter or heavier version of one thing.

These styles are on the list already. Their folders do not exist yet, so create the one you need:

| Folder | Name in the settings |
|---|---|
| `default` | Default |
| `anime_3d` | 3D anime |
| `anime_2d` | 2D anime |
| `realistic` | Realistic |
| `outside` | Outside assets (AI, store, free: anything you did not make yourself) |

**A new style:** add a line to `config/styles.json`. `id` is the folder, `name` is what the player sees.

**Switch the style:** in the game, Settings, Style. It changes at once, also during a battle.

**File types:** `.tscn`, `.glb`, `.gltf`, `.tres`, `.gdshader`, `.png`, `.webp`, `.jpg`, `.svg`. When one name has several, `.tscn` comes first, then `.glb`.

### Try it in two minutes

1. Create the folder `assets/styles/anime_3d/cards`.
2. Copy any model into it and name it `3_zap.glb`.
3. Go to the Godot window and wait for the import.
4. Start the game, Settings, Style: 3D anime.
5. Zap now shows your model in the deck editor and on its card. The other cards look as before.

If nothing changes, check the spelling: the name must be exactly the card id, in small letters.

## 3. Models

- **Size does not matter.** The game scales a model so that its longest side is 1.5 (a tile is 2 × 2.8), puts it on the ground and centres it.
- **Front:** in Blender the face looks to **-Y** (front view, numpad 1). Apply rotation and scale (Ctrl+A) before the export.
- **On the board** a model stands on its card in the **side view** only. It looks towards the player who controls it: you see the front of yours and the back of your foe's.
- **On the card face** the game takes a photo of the model, a little from the right and from above, with a light of its own. The model stands at the start of its `idle` then; without an `idle` a rigged character stands in its rest pose (T-pose). For a better picture, make a `<card id>_picture.png`: square, transparent background, 512 × 512 is plenty.
- Lights inside a model are not measured for its size, but particles are: large particle boxes make the model small.

### With your own shaders

A shader cannot come with a `.glb`. Make a scene from the model:

1. Put the `.glb` somewhere else, for example `assets/models/archer/archer.glb`.
2. Right-click it, **New Inherited Scene**.
3. Click the mesh. In the Inspector, put your material in **Surface Material Override** (outline: the material's **Next Pass**).
4. Save the scene as `assets/styles/anime_3d/cards/4_archer.tscn`.

The game finds the scene, and when you export the `.glb` again from Blender the scene keeps your materials.

Test shaders on every renderer the game uses: **Forward+** on Windows, **Mobile** on Android, **Compatibility** on the web. Switch it at the top right of the Godot window, and put it back to Forward+ when you are done. If a shader needs a simpler version on one platform, put that scene in the platform folder.

## 4. Animations

Put them in the model (Blender: one action for each) or in an `AnimationPlayer` of its scene. The game finds them by name. Capital letters do not matter, and skeletons can be different for every model and style.

| Name | When |
|---|---|
| `enter` | it comes to the board |
| `idle` | it stands there, over and over; also on its card picture and beside the menu |
| `idle_wounded` | the same, while it has less HP than printed. Without this one it uses `idle` |
| `attack` | its attack begins |
| `hit` | it takes damage |
| `playing_card` | it uses one of its spells |
| `dies` | it dies. The game waits for it, 4 seconds at most. Without this one the card is knocked back, burnt or sinks |

- A missing animation is no problem, the game skips it.
- After every other animation the model goes back to `idle` by itself, with a short blend (`BLEND` in `autoload/assets.gd`). `idle` and `idle_wounded` always loop, you do not have to set it.
- They are seen in the side view only.
- Animations in separate files (like `assets/models/ShieldArmy/Idle.glb`) are not found by themselves. Bring them into one file or into the `AnimationPlayer` of the scene.

## 5. The board

Open `scenes/board/table.tscn`, save a copy as `assets/styles/<style>/board/table.tscn`, and change the copy.

| Name | What it is | Size |
|---|---|---|
| `board/table` | ground, sky (`WorldEnvironment`), lights, anything around the board | the table is 21 × 25, its top at height -0.1 |
| `board/tables/<stage id>` | the table of one stage, for example `board/tables/1_test_stage.tscn`. A stage without one uses `board/table` | the same |
| `board/zone` | one of the 20 zones | 2 × 0.12 × 2.8 |
| `board/pile` | deck, GY, extra deck, exile | 2 × 0.12 × 2.8 |
| `board/hand` | the strip under a hand | 11.2 × 0.12 × 2.8 |
| `board/role` | the Combat and Passing buttons in the middle | 2.4 × 0.12 × 0.8 |
| `board/sword` | the sword over a summon that can attack | about 1.7 long |
| `materials/zone` | only the material of all tiles, without a new shape | |
| `materials/glow` | the glow round a card that can be used (now `default/materials/glow.gdshader`) | the plane is 2.1 × 2.8 |

- The middle of the board is 0, 0, 0. The near player is on the +Z side.
- **A tile of your own** has a `Node3D` as its root. The game colours a `MeshInstance3D` named exactly `Mesh`: blue and red for the players, green and gold when a zone can be picked. For that, its **Material Override** must be a `StandardMaterial3D` with **Resource > Local To Scene** on. With another material it keeps your colours, but then it does **not** show which zones can be picked.
- Your own tiles have no words ("Front", "Deck") and no gold line. Add them to the scene if you want them.
- `materials/zone` must be a `StandardMaterial3D` too. The game sets its colour. A very metallic one looks black unless the sky gives it something to reflect.
- Two large coloured plates (the two halves) lie on the table and light up for the player who must act. To have your own instead, put two nodes named exactly `Half0` (near) and `Half1` (far) in the table scene. They rise with the player who must act, and a child named `Lit` is shown only then. Two empty nodes = no plates.
- Where the side view starts: `scenes/board/board.tscn`, node `Board`, **Side From** and **Turn Speed** in the Inspector.
- Shadows of the light are off. On the web and with Compatibility, a light with shadows comes out much brighter: look at it there before you turn them on.

## 6. The card face

Copy `scenes/ui/card_face.tscn` to `assets/styles/<style>/ui/card_face.tscn` and change the copy. It is drawn at 320 × 460, and the art window is 220 × 220.

Move, restyle or replace any part, but keep these nodes, their type and their `%` sign: `Front`, `Paper`, `Art`, `Title`, `Kind`, `Power`, `Hp`, `Back`, `Glow`. To get rid of one, make it transparent instead of deleting it. Do not hide `Front`, `Back`, `Glow`: the game shows and hides those itself.

`Paper` and `Back` have their colours in the Inspector.

A style’s own card face is used for the cards on the board and in the hands. The reward and market screens still use the one in `scenes/ui/`.

## 7. The screens

| Screen | Scene |
|---|---|
| Main menu, start window, settings | `scenes/menu/menu.tscn`, `start_panel.tscn`, `settings_panel.tscn` |
| The battle | `scenes/game/game.tscn` |
| Its parts | `scenes/game/`: `player_bar`, `stack_panel`, `inspector`, `pile_panel`, `question`, `over` |
| Story and gauntlet | `scenes/battles/battles.tscn` |
| Deck editor, replays, market, tournament | `scenes/decks`, `scenes/replays`, `scenes/market`, `scenes/tournament` |

- Move things, change sizes, add pictures and decoration: all fine. **Do not rename or delete a node with a `%` sign**, the code looks for it.
- To restyle every screen at once, open `scenes/ui/theme.tres`. The looks of buttons are named: `GoButton` (green), `PassButton` (gold), `ExitButton` and `AttackButton` (red), `MenuButton_`, `MenuGo`, `SmallButton`, `PlainButton`. Texts: `BigTitle`, `Heading`, `Title`, `Bold`, `Small`, `Tiny`.
- Panels with a gradient use `GradientBox`: click the style box to change its two colours, border, corners and shadow.
- Fonts: `assets/fonts/text.tres` and its bold versions for text, `title.tres` for titles. Change the base font there and it changes everywhere. Keep the fallbacks: they hold Vietnamese letters and signs such as ▶.
- The screens do not change with the style yet. Only the board, the cards, the models and the portraits do.

## 8. Settings

| What | Where |
|---|---|
| What the player can choose | Settings in the game. How it starts for a new player: `values` at the top of `autoload/settings.gd` |
| Renderer, window size, app name and icon | Godot: Project > Project Settings |
| What goes into a Windows, Android or web build | Godot: Project > Export |
| Rules of the story or gauntlet (9 offered, 3 chosen ..) | the `.tres` in `config/battles`, group Rules |
| Formula of the card values | the top of `game/market.gd` |

Your own decks, settings, replays and logs are not in the project. Godot: Project > Open User Data Folder. Delete `settings.json` there to start with the default settings.

**Smaller builds:** every style and every platform folder goes into every build. To leave one out: Project > Export > Resources, and add it to "Filters to exclude", for example `assets/styles/*/android/*` in the Windows build.

## 9. Effects

An effect is a scene that the game puts on the table when something happens, and takes away when it is done. Look at the examples in `assets/styles/default/effects/`: copy one and change it. Particles, shaders, meshes, lights and an `AnimationPlayer` all work.

| Name | When | Where |
|---|---|---|
| `effects/cast` | a card is put on the stack | its player's hand |
| `effects/activate` | an activate or trigger spell is put on the stack | its card, or its player's hand |
| `effects/resolve` | a spell resolves | from its card (or hand) to each target |
| `effects/counter` | a spell is countered | its card, or its player's hand |
| `effects/enter` | a summon comes to the board | on it |
| `effects/attack` | an attack begins | the attacker |
| `effects/attack_lands` | the attack resolves | the attacker |
| `effects/hit`, `effects/heal` | HP or life goes down or up | the summon or the player |
| `effects/dies` | a summon dies | where it was |

**For one card only:** put its id in front: `effects/3_zap_resolve.tscn`, `effects/4_archer_attack.tscn`.

- The root is a `Node3D`. A tile is 2 wide, up is +Y.
- Particles start by themselves. Turn **One Shot** on.
- An animation plays when it is set to **Autoplay**. The scene is taken away after the longest animation or particles, 6 seconds at most.
- **Things that fly:** give the root the script `game/effect.gd`, set **Arrives** (seconds), and add two child nodes: `Flies` (what moves) and `Target` (is put on what the spell hits). The number of the damage waits until it has arrived. The root looks at the target (-Z), so a beam can be drawn along -Z.
- `CPUParticles3D` works everywhere. Test `GPUParticles3D` on the web and on a phone.

## 10. Sounds and music

Files: `.ogg` (best), `.mp3`, `.wav`. The sounds in the default style are placeholders, replace them.

- **Sounds** have the names of the effects above, without `effects/`: `sounds/hit.ogg`, `sounds/cast.ogg`. For one card: `sounds/3_zap_resolve.ogg`.
- More names: `button`, `draw` (you draw), `question` (you are asked something), `turn` (your turn starts), `win`, `lose`, `draw_game`.
- **Variety:** add `hit_2.ogg`, `hit_3.ogg` and the game takes one by chance.
- **Music:** `music/menu`, `music/battles` (the story and gauntlet screen), `music/battle`, and `music/<stage id>` for the battles on one stage. It loops by itself and fades from one to the next.
- The volumes are in the settings of the game.

## 11. What is missing

The menu has **What is missing** when the game runs from Godot. Choose a style, and it lists every card, boss, stage and shared thing with what it has: ✓ its own, • from the default style, – a placeholder or nothing. Click a sign to see which file to make, and open its folder.

## 12. Cutscenes and what a boss says

Both are set in the Inspector, for each battle in `config/battles/*.tres`. The first battle of the story has an example of each.

**Cutscene:** make any scene and drag it into **Cutscene Before** or **Cutscene After** (after a win). It fills the window. It is over when

1. its root sends a signal `finished` (if your script has one), or
2. its `AnimationPlayer` with Autoplay ends (camera, models, sound: all in one animation), or
3. its dialogue has been read, or
4. there is none of these: the player presses "Go on".

The player can always skip it. A 3D scene needs its own camera and light.

**Text in a cutscene:** add `scenes/cutscene/dialogue.tscn` to your scene and write its **Lines** as `Name: what they say`. The player clicks through them. To put lines into an animation: turn **Starts Itself** off, set **Waits** to your `AnimationPlayer`, and add a Call Method track that calls `say(0)`, `say(1)` .. The animation waits at each line until it is read.

**The boss speaks in a battle:** add a `BossLine` to **Lines** of the battle. Choose **When**: the battle starts, its life or yours is at or below a number, a turn begins, a summon comes or dies, a card is cast, it wins or loses. **Card** limits it to one card. **Voice** takes a sound file. Each line is said once.

## 13. Not built yet

- Models for bosses: they have only the round picture.
- Screens and theme for each style.
- Trying the Android or web files on your PC: the game started from Godot on Windows always takes the `windows` folder.
- The 3D home.

## 14. A good order to start

1. One card model in `assets/styles/default/cards`, to learn the way it goes.
2. The same model as a scene with your toon shader, looked at in all three renderers.
3. Its animations: `idle` first, then `attack`, `hit`, `dies`.
4. The table: `board/table` with your sky and light.
5. `hit` and `resolve` effects, then a few sounds.
6. `theme.tres` and the card face.
