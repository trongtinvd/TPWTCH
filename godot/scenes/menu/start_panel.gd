extends ColorRect
## What to play and with what: against the bot, against yourself, or two bots. Everything chosen is kept for the next time.

const TITLES := {"bot": "Vs Bot", "self": "Vs Self", "botbot": "Bot vs Bot"}

var mode := "bot"
var decks: Array = []

func _ready() -> void:
	%Title.text = TITLES[mode]
	decks = DeckStore.all()
	for box: OptionButton in [%Mine, %Foe]:
		for d: Dictionary in decks:
			box.add_item("%s (%d)" % [d.name, d.cards.size()])
	%MineLabel.text = "Bot 1 deck" if mode == "botbot" else "Player 1 deck"
	%FoeLabel.text = {"bot": "Bot deck (Player 2)", "self": "Player 2 deck", "botbot": "Bot 2 deck"}[mode]
	_choose(%Mine, str(Settings.get_value("deck_mine")))
	_choose(%Foe, str(Settings.get_value("deck_foe")))
	%Stage.add_item("None")
	for s: Dictionary in Library.stages:
		%Stage.add_item(s.name)
	%StageRow.visible = mode == "bot"
	%Names.visible = mode != "botbot"
	%Name2Row.visible = mode == "self"
	%Name1.text = str(Settings.get_value("name"))
	var last: Variant = Settings.get_value("last_game")
	if last is Dictionary:
		%Name2.text = last.get("name2", "Player 2")
		%Hand.value = last.get("hand", 5)
		%Life.text = last.get("life", "")
		%Shuffle.button_pressed = last.get("shuffle", true)
		%RuleDraw.value = last.get("rule_draw", 0)
		%DrawAction.value = last.get("draw_action", 0)
		%NoStrike.button_pressed = last.get("no_strike", false)
		for i in Library.stages.size():
			if Library.stages[i].id == last.get("stage"):
				%Stage.select(i + 1)
	%Debug.visible = %RuleDraw.value > 0 or %DrawAction.value > 0 or %NoStrike.button_pressed
	%DebugButton.pressed.connect(func() -> void: %Debug.visible = not %Debug.visible)
	%Start.pressed.connect(_start)
	%Cancel.pressed.connect(queue_free)

func _choose(box: OptionButton, deck_name: String) -> void:
	for i in decks.size():
		if decks[i].name == deck_name:
			box.select(i)

func _start() -> void:
	var two := [decks[%Mine.selected], decks[%Foe.selected]]
	for d: Dictionary in two:
		var got := Library.request({"do": "deck", "deck": d})
		if got.problem:
			%Problem.text = "%s: %s" % [d.name, got.problem]
			return
	Settings.put("deck_mine", two[0].name)
	Settings.put("deck_foe", two[1].name)
	var player: String = %Name1.text.strip_edges() if %Name1.text.strip_edges() else "Player"
	var second: String = %Name2.text.strip_edges() if %Name2.text.strip_edges() else "Player 2"
	Settings.put("name", player)
	var stage: String = Library.stages[%Stage.selected - 1].id if %Stage.selected > 0 else ""
	Settings.put("last_game", {"name2": second, "hand": int(%Hand.value), "life": %Life.text, "shuffle": %Shuffle.button_pressed, "stage": stage,
		"rule_draw": int(%RuleDraw.value), "draw_action": int(%DrawAction.value), "no_strike": %NoStrike.button_pressed})
	var cfg := {"stops": [Settings.get_value("stops"), {}], "hand": int(%Hand.value), "drawPhase": int(%RuleDraw.value), "drawAction": int(%DrawAction.value),
		"noStrikeBack": %NoStrike.button_pressed}
	if %Life.text.is_valid_int():
		cfg.life = maxi(1, int(%Life.text))
	GameScreen.next_replay = {}
	GameScreen.play_on = false
	GameScreen.next_options = {
		"seed": int(%Seed.text) if %Seed.text.is_valid_int() else randi() % 1000000000,
		"decks": two,
		"mode": mode,
		"bots": {"bot": [null, "greedy"], "self": [null, null], "botbot": ["greedy", "greedy"]}[mode],
		"names": {"bot": [player, "Bot"], "self": [player, second], "botbot": ["Bot 1", "Bot 2"]}[mode],
		"shuffle": %Shuffle.button_pressed,
		"cfg": cfg,
		"date": Time.get_unix_time_from_system() * 1000,
	}
	if mode == "bot" and stage:
		GameScreen.next_options.stage = stage
	get_tree().change_scene_to_file("res://scenes/game/game.tscn")
