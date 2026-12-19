# B1: a simple greedy JS bot (in discussion, nothing built)

Agreed in the plan (2026-12-18): "B1 a simple greedy JS bot (one step deep, weight vector) before the port [yes]". Bot principles from the old design doc are in PLAN_2026-12-18.md ("Old design doc: bot sections").

## What exists today

- Only a random bot: `EngineMatch.step(host, rng)` -> `host.randomStep(p, rng)` (js/game/engine-host.js) picks a legal command among `Fuzz.candidates(st, p, r)` (tests/fuzz.js; weights in `W`, the Passing spell weighted like End turn). Used by Vs Bot (`js/screens/engine-table.js`, `js/screens/engine-vs.js`), Bot vs Bot and the manager's `botStep` (js/game/engine-manager.js, `BOT_MS = 650` think delay). It reads the full state.
- Legality: `Turn.why(st, p, cmd)` (restores `st.rng`); a command: `Turn.act(st, p, cmd)`.
- Seat view: `EngineView.see(st, seat)` (js/engine/view.js exports `see, actions, visible, real, idFor`).

## Measurements (seed 29, Full Pool vs Full Pool shuffled, at command 150, Node 22 in a sandbox)

- a random-bot command ~24 ms (history makes it grow)
- state JSON 252 KB (pool 150 KB, objs 44 KB, events 52 KB); `structuredClone(st)` 3.4 ms
- 8 candidates, legality scan 12 ms; copy + one command on the copy ~11 ms
- `EngineView.see` ~8 ms (too slow to call per scored move)
- => 10-30 moves each played out to an empty stack ≈ 0.3-1.5 s per decision, on the page thread.

How to benchmark: a scratch suite file run with `node tests/run.js path/to/suite.js`, code inside `Tests.add('name', () => {...})` (the cards are only loaded when suites run), `console.error` for output (console.log is silenced), no `performance` global (use Date.now()).

## Proposed design

- New file `js/game/bot-greedy.js`, no engine changes: `GreedyBot.choose(st, p, weights, rng)` returns one command.
- Candidates = the random bot's list (cast, activate, attack, the player's Value / Combat / Passing spells, pass); a cast / activation that opens a question becomes one candidate per answer set.
- Each candidate is played on a copy, then both players pass until the stack is empty again (questions inside the play-out get a default answer); the result is scored with a weight vector; the best wins.
- On its own turn with an empty stack, the Passing spell is cast only when nothing beats doing nothing.
- Real questions asked of the bot (order, may-triggers, arrange, picks at resolution) are handled the same way: try each answer set, keep the best.

## Questions sent to the owner (Claude's pick in brackets), NOT YET ANSWERED

- **G1 What the bot may know.** Play-outs run on a copy of the real state, but the score reads only public facts plus the bot's own hand count. Leak: a play-out's result can depend on hidden cards (e.g. own deck order when an effect draws). Accept for B1, proper possible-world sampling with later planners; a test checks that shuffling the foe's hidden hand / deck never changes a score. [yes]
- **G2 "One step"** = the bot's move plus its own answers to that move's questions, played until the stack is empty or the turn ends (a spell on the stack alone changed nothing yet). [yes]
- **G3 Foe in play-outs:** always passes; its questions take the first option; never casts responses. [yes]
- **G4 Score features and starting weights** (tournament tunes them later): win +1000 / loss −1000; foe life lost +3 per point; own life +2 per point; each main summon on your side +1, +1 per power, +0.5 per HP (foe's the same, negated); own hand +1 per card; AP held +0.5 per AP; attack potential +0.8 per power of your units holding an attack counter that could attack (otherwise one-step greedy never casts the Combat spell). [as listed]
- **G5 Setup cards ignored:** a spell / enchantment whose value comes later (trigger, passive, delayed effect) scores ~0, so the bot rarely plays it; accept as a known B1 limit, no "card played" bonus. [accept]
- **G6 Many answer sets:** try every combination up to 24, beyond that 24 random ones (seeded); declaring a name from the whole pool falls here. [yes]
- **G7 Thinking time:** cap 1.5 s per decision (page freezes until the engine runs in a Web Worker); order when over budget: pass and the Passing spell always scored first, then attacks, casts, activates; thinking time subtracted from `BOT_MS`. [yes]
- **G8 Menu:** Vs Bot gets "Bot: Greedy / Random" (default Greedy); Bot vs Bot one choice per seat; the replay records which bot played; the fuzz stays random. [yes]
- **G9 Weights** in a named JSON file `config/bots/greedy.json` (personalities later = more files), no editor UI. [yes]
- **G10 Ties** broken by a seeded RNG (same game, same choices); a move is taken only if it scores strictly higher than doing nothing. [yes]
- **G11** The bot never uses cancel / back (like the random bot). [yes]
- **G12 Tests:** small set positions with the Village Maidens and the test hero (`tests/avatar-kit.js`): takes lethal, picks the better target, casts its Combat spell then attacks, ends its turn when nothing helps, never reads hidden cards (G1), deterministic; plus one capped greedy-vs-random game that must never get stuck; no full greedy-vs-greedy game in the normal run (minutes). [yes]

## Owner's follow-up (2026-12-19): "should we wait until we have the C++ engine?"

Claude's answer, waiting for his reply:
- Throwaway: only the JS bot's code (~300-400 lines). Carries over: move / answer-set listing, what "one step" means with the stack and priority, the foe model, score features and weights, the no-hidden-info rule, ties and determinism.
- Gains now: (1) a real playtest opponent for cards and avatars during the months before the port (the random bot can't judge whether Prisoner vs Village Maiden feels right); (2) engine gaps found early (cheap state copy, full legal-move list with answer sets, public-only state reading) so the C++ API has them from day one; (3) a reference to check the C++ port (same seed + weights = same choices).
- Waits for C++ as already agreed: anything search-heavy (beam search, sampled worlds, MCTS, tournament-tuned personalities, win-rate card values).
- Skip B1 if he rarely plays Vs Bot (mostly Vs Self): then G1-G12 on paper only, as the C++ bot spec, and move on (test stage, more cards, or the port).
- **The pending question to him: will you actually play against the bot before the port?** If yes: lean B1, no performance work, the G7 time cap as the only safety. If no: freeze the design as a doc and move on.
