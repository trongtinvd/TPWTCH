class_name Battle
extends Resource
## One battle against a bot. Made in the Inspector, inside a BattleList (config/battles/*.tres).

@export var name := ""
@export var picture: Texture2D
@export_multiline var before := ""  ## the text before the battle
@export_multiline var after := ""  ## the text after a win
@export_group("The boss")
@export var deck := ""  ## the name of a deck in config/decks.json; empty = a random one, the same every time
@export var avatar := ""  ## the id of an avatar, like 92_prisoner; empty = the avatar of the deck
@export var stage := ""  ## the id of a stage, like 1_test_stage; empty = none
@export_range(0, 200) var life := 0  ## 0 = the life of the avatar
