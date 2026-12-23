extends Control
## The main menu: what to play, with which decks.

const MODES := ["Against the bot", "Against yourself", "Bot against bot"]

var decks: Array = []

func _ready() -> void:
	%Play.pressed.connect(_play)
	%Decks.pressed.connect(func() -> void: get_tree().change_scene_to_file("res://scenes/decks/deck_builder.tscn"))
	%Tournament.pressed.connect(func() -> void: get_tree().change_scene_to_file("res://scenes/tournament/tournament.tscn"))
	%Tournament.visible = not OS.has_feature("web")
	%Market.pressed.connect(func() -> void: get_tree().change_scene_to_file("res://scenes/market/market.tscn"))
	%SettingsButton.pressed.connect(func() -> void: add_child(preload("res://scenes/menu/settings_panel.tscn").instantiate()))
	%Quit.pressed.connect(func() -> void: get_tree().quit())
	%Quit.visible = not OS.has_feature("web")
	for m: String in MODES:
		%Mode.add_item(m)
	for b: Button in [%Play, %Decks, %Tournament, %Market]:
		b.disabled = true
	if not Library.is_loaded and not Library.problem:
		await Library.loaded
	if Library.problem:
		%Problem.text = Library.problem
		return
	for b: Button in [%Decks, %Tournament, %Market]:
		b.disabled = false
	for id in Progress.lists():
		var b := Button.new()
		b.text = Progress.load_list(id).title
		b.size_flags_horizontal = SIZE_EXPAND_FILL
		b.theme_type_variation = "GoButton"
		b.pressed.connect(func() -> void:
			BattlesScreen.list_id = id
			get_tree().change_scene_to_file("res://scenes/battles/battles.tscn"))
		%Lists.add_child(b)
	decks = DeckStore.all()
	for box: OptionButton in [%Mine, %Foe]:
		for d: Dictionary in decks:
			box.add_item(d.name)
	_choose(%Mine, str(Settings.get_value("deck_mine")))
	_choose(%Foe, str(Settings.get_value("deck_foe")))
	%Stage.add_item("No stage")
	for s: Dictionary in Library.stages:
		%Stage.add_item(s.name)
	%Play.disabled = false

func _choose(box: OptionButton, deck_name: String) -> void:
	for i in decks.size():
		if decks[i].name == deck_name:
			box.select(i)

func _play() -> void:
	var two := [decks[%Mine.selected], decks[%Foe.selected]]
	Settings.put("deck_mine", two[0].name)
	Settings.put("deck_foe", two[1].name)
	for d: Dictionary in two:
		var got := Library.request({"do": "deck", "deck": d})
		if got.problem:
			%Problem.text = "%s: %s" % [d.name, got.problem]
			return
	var player := str(Settings.get_value("name"))
	var mode: int = %Mode.selected
	GameScreen.next_replay = {}
	GameScreen.next_options = {
		"seed": int(%Seed.text) if %Seed.text.is_valid_int() else randi() % 1000000000,
		"decks": two,
		"mode": ["bot", "self", "botbot"][mode],
		"bots": [[null, "greedy"], [null, null], ["greedy", "greedy"]][mode],
		"names": [[player, "Bot"], [player, "Player 2"], ["Bot 1", "Bot 2"]][mode],
		"cfg": {"stops": [Settings.get_value("stops"), {}]},
		"date": Time.get_unix_time_from_system() * 1000,
	}
	if %Stage.selected > 0:
		GameScreen.next_options.stage = Library.stages[%Stage.selected - 1].id
	get_tree().change_scene_to_file("res://scenes/game/game.tscn")
