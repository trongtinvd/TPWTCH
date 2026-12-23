extends Control
## The games played: watch them again, save one as a file, open a file.

func _ready() -> void:
	%Leave.pressed.connect(func() -> void: get_tree().change_scene_to_file("res://scenes/menu/menu.tscn"))
	%OpenFile.visible = not OS.has_feature("web")
	%OpenFile.pressed.connect(func() -> void: %Files.popup_centered_ratio(0.8))
	%Files.file_selected.connect(func(path: String) -> void:
		var x: Variant = Settings.read_json(path)
		if x is Dictionary and x.get("replay") is Dictionary:
			x = x.replay
		if x is Dictionary and x.get("cmds") is Array:
			_watch(x)
		else:
			%Message.text = "That is not a replay.")
	_fill()

func _fill() -> void:
	for n in %List.get_children():
		n.queue_free()
	var files := ReplayStore.files()
	if files.is_empty():
		%Message.text = "No replays yet: finished or left games are kept here (the newest %d)." % ReplayStore.MAX
	for file: String in files:
		var x := ReplayStore.read(file)
		if x.is_empty():
			continue
		var replay: Dictionary = x.replay
		var box := PanelContainer.new()
		box.theme_type_variation = "Dim"
		var row := HFlowContainer.new()
		box.add_child(row)
		var words := VBoxContainer.new()
		words.size_flags_horizontal = SIZE_EXPAND_FILL
		words.custom_minimum_size.x = 260
		row.add_child(words)
		words.add_child(SpellBoxes._label("%s · %s" % [x.get("title", "Game"), " vs ".join(ReplayStore.names(replay))], "Bold", 13))
		var when := Time.get_datetime_string_from_unix_time(int(x.get("date", 0)) + Time.get_time_zone_from_system().bias * 60, true)
		words.add_child(SpellBoxes._label("%s · %d commands · %s" % [ReplayStore.result_text(replay), replay.cmds.size(), when], "Small", 12))
		for b: Array in [["Play", "GoButton", _watch.bind(replay)], ["Export", "Button", func() -> void: ReplayStore.export(JSON.stringify(replay), "tpwtch-replay-%d.json" % int(x.get("date", 0)))],
				["Delete", "AttackButton", func() -> void:
					ReplayStore.remove(file)
					_fill()]]:
			var button := Button.new()
			button.text = b[0]
			button.theme_type_variation = b[1]
			button.size_flags_vertical = SIZE_SHRINK_CENTER
			button.pressed.connect(b[2])
			row.add_child(button)
		%List.add_child(box)

func _watch(replay: Dictionary) -> void:
	GameScreen.next_replay = replay
	GameScreen.next_at = 0
	GameScreen.play_on = false
	get_tree().change_scene_to_file("res://scenes/game/game.tscn")
