class_name BattleList
extends Resource
## Battles with rules: a story, a gauntlet .. Every file in config/battles is one and gets a button in the menu.

@export var title := ""
@export_multiline var about := ""
@export var battles: Array[Battle] = []
@export_group("Rules")
@export var is_run := false  ## off: a story (a win opens the next battle, any opened one can be played again). On: a run from the first to the last
@export var your_deck := ""  ## the player must use this deck of config/decks.json; empty = any deck of theirs
@export_subgroup("A run")
@export var random_order := false
@export_range(0, 50) var length := 0  ## how many battles; 0 = all
@export var cards_are_spent := true  ## a card that is not in the hand or the deck when a battle ends is gone for the rest of the run
@export var life_carries_over := true
@export_range(0, 20) var offered := 9  ## cards to choose from after a win
@export_range(0, 20) var chosen := 3
