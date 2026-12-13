# TPWTCH

Offline single-player **3D tactical deck-building card game** (inspired by Yu-Gi-Oh!/MTG): positional board, shared stack, PvE NPCs that each play differently.
Status: early design/prototyping; rules will change.

## Pitch

Pick a **story** (series of **stages**). Each stage is a duel vs an NPC with narrative, personality, and sometimes unique rules ("gimmicks") listed in the stage description (solution discoverable; brute force/alternatives allowed). Losing has no permanent cost: retry. Beating stories unlocks more (one available at start).

## Differentiators

- **Positional combat:** 5 columns, 20 zones; attacks go down a column (front -> back -> player).
- **Action points:** one per own turn, unspent ones stay (shown as stars under the life bar). An action point pays for: the Draw action, a Slow card, or entering combat. Quick cards and abilities are free (some cards spend points too).
- **Summons, not creatures:** a unit or enchantment card is cast like a spell and, when it resolves, the card itself goes onto the board as a summon; several summons can share a zone (a main summon and its supports). Lesser Summons (tokens) exist only on the board.
- **Extra deck:** Extra Deck Units with a summon rule (condition + what the materials are), summoned by Fusion cards.
- **Distance/Speed/Acceleration turn order:** no fixed alternation; streaks possible.
- **Shared stack** with HP-based countering.
- **Composable cards:** each card is data, math-like expression trees of small nodes that combine (Noita spells), no per-card engine code.
- **Planning AI:** simulation-based, belief model, personality weight vectors.

## Design goals

Meaningful positioning; composable interactions; unusual/NPC-exclusive cards; distinct (not just stronger) opponents; AI that reasons about future states; deterministic sim for large-scale runs; rules separate from 3D presentation; scalable card pool; informative losses.

## Central risk

Many independent systems (position, stack, card HP, zone HP, base stats, D/S/A, hidden info, real-time input, gimmicks, predictive AI) are hard to teach/balance. Needs one clear central skill identity (RULES "Open questions").

## Tech

Godot (final presentation; the engine as a C++ dll behind the same JSON); this three.js prototype settles the rules and the feel. Principle: **rules are data + an engine, not presentation code.** Live build: https://trongtinvd.github.io/TPWTCH/

## Files (`Docs/`)

- `RULES.md` the rules as the engine plays them, what is not built yet, open questions
- `CARD_DATA.md` how cards are written: frames, spells, nodes, maps, the card files, the Card Builder
- `ARCHITECTURE.md` engine / manager / client, a map of the code, replays, bots, tests

## Code

Plain scripts loaded in order by `index.html` (menu, deck editor, Card Builder, game manager) and `client.html` (one player's board), no build step. The cards are JSON files in `cards/`. Folder by folder: `ARCHITECTURE.md` "Code map".

- `js/engine/` the engine (no THREE / DOM), `js/game/` host, manager, link, menu games, `js/client/` + `js/screens/engine-board.js` the client
- `js/screens/` menu, deck editor, game page, dev table; `js/view/` drawing helpers; `js/dev/` node catalog and Card Builder; `js/content/` card and deck loading; `js/core/` theme, storage, settings, camera config, Back button
- `css/theme.css` every colour, distance and sprite setting as a CSS variable; `config/camera.json` the cameras

## Running

Serve the folder over http (`python -m http.server`) and open `index.html`; a page opened by double-click cannot read the card files. The Card Builder and the Dev Table show on localhost, a `file:` page or with `?dev`.

## Running the tests

`node tests/run.js` (Node 18+, no dependencies). The same tests run in the browser console with `cardGame.selfTest()`. `node tests/run.js --replay=FILE` checks a replay file, `--trace=FILE` prints it command by command, `--fuzz=N` plays N random games.
`npm run format` formats the code (see `.prettierrc.json`); CI runs the tests and `npm run format:check` before each deploy.
