# Playtest of the YGO pack (2026-12-17) — all points answered and fixed (Patch191-195), kept for reference

Claude played two Vs Self games by hand on origin/main `631672e` (both seats, whole "YGO: Tearlaments Ishizu" pack as each deck, shuffled), checking that each result makes sense, not only that the game runs. Replays: `YGO playtest game1 seed11.json` (214 commands) and `YGO playtest game2 seed22.json` (238 commands). Command numbers (#N) are replay steps.

## Owner's answers (2026-12-17) → Patch191-195

1 fixed (no spell targets itself); 2 fixed (zone trigger named); 3 singleton: same object, no change (RULES.md); 4 the MTG way (RULES.md); 5 Reinoheart reveals any Tearlaments in hand / board as cost, sends it at resolution, else another, else itself; 6 mill 5 (text fixed); 7 text fixed: Kaleido-Heart itself can't be a material; 8 text fixed: fires on an Aqua unit sent to your GY by a spell; 9 already shown in the text box ("once per turn"), no change; 10-16: logging system needed a full rework (done as Patch196-204).

## Engine / rules bugs

1. An activation could target itself (Baronne de Fleur's Fast counter listed its own new stack object; game 2 #148-149). The self-exclusion only compared with the card.
2. A trigger granted to a zone showed as "Hidden card" on the stack (Impermanence's Watch, game 2 #67): `objView` fell through for a zone key source.

## Questions (were answered above)

3. Stale "this card" after it left and came back (Scheiren's fusion trigger; Herald of Orange Light vs a revived Kelbek).
4. Priority after a trigger or a castFree goes on the stack (the player who would get priority keeps it = the MTG way).
5. Reinoheart's revive lost when there is nothing to send.

## Card data vs written description

6. Kitkallos "Kitkallos Sinks": nodes mill 5, text said 3.
7. Kaleido-Heart passive: nodes stop Kaleido-Heart itself being a material; text named Reinoheart.
8. Kaleido-Heart "Kaleido Tide": nodes fire on an Aqua unit sent to your GY by an effect; text said "put from your hand or GY into the deck".
9. Rulkallos's counter once per turn in the nodes, not in the text.

## Log and UI

10. Mid-resolution questions showed the board from before the resolution (Kelbek, game 1 #124).
11. The discard question had no prompt.
12. Raw ids in the log ("targets a20", "chooses mode1").
13. Herald: a target param sent as the cost was reported as gone at resolution though its power was used.
14. Maps given by an effect were not logged.
15. Generated text of Kitkallos Gathers numbered both modes "1:".
16. A summoning cast that failed at resolution logged node words.

## Checked and correct

Foolish Burial / Diviner / Kitkallos / Reinoheart / Sulliek / Heartbeat / Cryme / Scream "sent by a spell" triggers; Havnis from hand; Tearlaments fusions incl. King of the Swamp; Rulkallos counter; Kelbek / Agido cast as triggers and their mill triggers; Exchange of the Spirit; Mudora shuffle; once-per-turn notes; trigger order question; Kaleido-Heart's no-material rule; Goddess with a foe main as material; Diviner's cost trigger; Herald; Impermanence; Baronne summon and destroy; Mudragon type declaration; Dragostapelia counter; Scream −1 power; Winda's one-arrival lock; Instant Fusion; combat column rule and trample; Reinoheart exile-on-leave map.

Not reached: AA-ZEUS, Bagooska, a successful Time Thief, Gravekeeper's Trap on the board, Perlereino on the board, Goddess's Fast counter.
