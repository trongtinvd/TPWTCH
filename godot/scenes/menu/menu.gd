extends Control
## The main menu. Every list of battles in config/battles gets a button of its own.

func _ready() -> void:
	Sounds.music(["menu"])
	for mode: String in ["bot", "self", "botbot"]:
		var b: Button = {"bot": %VsBot, "self": %VsSelf, "botbot": %BotVsBot}[mode]
		b.pressed.connect(func() -> void:
			var panel := preload("res://scenes/menu/start_panel.tscn").instantiate()
			panel.mode = mode
			add_child(panel))
	for b: Array in [[%Decks, "decks/deck_builder"], [%Replays, "replays/replays"], [%Tournament, "tournament/tournament"], [%Market, "market/market"], [%Table, "table/test_table"], [%Missing, "missing/missing"]]:
		b[0].pressed.connect(func() -> void: get_tree().change_scene_to_file("res://scenes/%s.tscn" % b[1]))
	TestTable.from_maker = false
	%Tournament.visible = not OS.has_feature("web")
	for b: Array in [[%CardMaker, "card"], [%BossMaker, "boss"], [%StageMaker, "stage"]]:
		b[0].pressed.connect(func() -> void:
			Maker.kind = b[1]
			get_tree().change_scene_to_file("res://scenes/maker/maker.tscn"))
		b[0].get_parent().visible = OS.has_feature("editor")  # a finished game cannot write its files
	%SettingsButton.pressed.connect(func() -> void: add_child(preload("res://scenes/menu/settings_panel.tscn").instantiate()))
	%Quit.pressed.connect(func() -> void: get_tree().quit())
	%Quit.visible = not OS.has_feature("web")
	resized.connect(_arrange)
	_arrange()
	var needs := [%VsBot, %VsSelf, %BotVsBot, %Decks, %Replays, %Tournament, %Market, %Table, %Missing, %CardMaker, %BossMaker, %StageMaker]
	for b: Button in needs:
		b.disabled = true
	if not Library.is_loaded and not Library.problem:
		await Library.loaded
	if Library.problem:
		%Problem.text = Library.problem
		return
	for b: Button in needs:
		b.disabled = false
	for id in Progress.lists():
		var b := Button.new()
		b.text = Progress.load_list(id).title
		b.size_flags_horizontal = SIZE_EXPAND_FILL
		b.theme_type_variation = "MenuGo"
		b.pressed.connect(func() -> void:
			BattlesScreen.list_id = id
			get_tree().change_scene_to_file("res://scenes/battles/battles.tscn"))
		%Lists.add_child(b)
	%Dancers.start()

func _arrange() -> void:
	%Title.add_theme_font_size_override("font_size", clampi(int(size.x * 0.05), 30, 64))
	%Dancers.visible = size.x > size.y
