# AIAgent: resume kit for TPWTCH (saved 2026-12-19)

This folder lets any AI agent (or a new chat) pick up the TPWTCH work where it stopped. Read the files in this order:

1. **README.md** (this file): who the owner is, his rules, where the work stopped.
2. **HANDOFF.md**: the full technical hand-off (repo state, what was built, workflow, test traps, engine facts).
3. **BOT_B1_DESIGN.md**: the job in progress (the greedy bot), the open questions G1-G12 and the open "wait for C++?" question.
4. **PLAN_2026-12-18.md**: the project plan and the owner's design answers (avatar update, roadmap, bot principles).
5. **NOTES_rulings_history.md**: every ruling and preference the owner gave since the start (dated, oldest first). Search it before asking him something he may already have answered.
6. **PLAYTEST_YGO_2026-12-17.md**: an older playtest report (all its points were answered and fixed in Patch191-195); kept for reference.

The current rules, card format and code contracts are in the repo itself: `Docs/RULES.md`, `Docs/CARD_DATA.md`, `Docs/ARCHITECTURE.md`.

## The project in one paragraph

TPWTCH ("The Places Where They Call Home") is a deck-building card game prototyped in three.js (repo github.com/trongtinvd/TPWTCH, public, hosted on GitHub Pages). The rules engine is plain JS with no DOM (`js/engine/`), cards are JSON node trees (`cards/<number_name>.json`), the client is a 3D board talking to a game manager through JSON messages. Once the core logic is done the game is ported to Godot (C++ engine as a GDExtension, Godot client, anime look like Genshin Impact / Wuthering Waves).

## Owner's rules (always follow)

- **No code without his explicit permission.** Discuss first, then code.
- **Never decide alone.** Batch every open question in one numbered list, each with your own pick; he answers by number.
- **Push back** on poorly planned requests. Detailed answers are welcome.
- **Use the game's own words** (summon, main summon, spell, cast, move, GY, exile, AP, stack HP …), never Yu-Gi-Oh / MTG wording, and say exactly which object, spell and node a card uses.
- Rules are data: generic nodes, no per-card engine code. Tests first; every rule gets a test.
- No endless-loop rule: loops (and a player who cannot end their turn) are bugs, fixed in the card when reported.
- He commits and pushes himself. Delivery = `git format-patch` files `PatchN.patch` (one commit per change, author `Claude <noreply@anthropic.com>` or the agent's own name), written to `D:\Projects\TPWTCH\Patches`; he applies them with `git am -3`.
- Keep sessions cheap: read files with `grep -n` / `sed -n`, never dump whole files.

## Where the work stopped (2026-12-19, 18:00 Saigon time)

- origin/main = `e26f348` (Patch219), all delivered patches are pushed. **Next patch: Patch220. Next free card number: 94.**
- The avatar update (steps 1-4) is done. **Step 5 = B1, a simple greedy JS bot**, is being discussed; **no bot code has been written.**
- Claude sent the design and questions G1-G12 (BOT_B1_DESIGN.md). The owner then asked whether the bot should wait for the C++ engine, since the JS engine is unoptimized. Claude's answer: build a lean B1 now (no performance work) **only if he will actually play Vs Bot before the port**; otherwise freeze G1-G12 as the C++ bot spec and move on. **Waiting for his answer to that, then to G1-G12.**
- First thing to do when resuming: `git fetch` (he may have pushed more), then ask him that pending question if he has not answered it.
