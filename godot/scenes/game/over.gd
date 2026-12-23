extends PanelContainer
## The end of a game.

func show_result(text: String, session: GameSession) -> void:
	%Result.text = text
	var battle: bool = GameScreen.next_options.has("battle") and not GameScreen.next_replay
	if battle:
		%Again.text = "Go on"
	%Again.pressed.connect(func() -> void:
		if battle:
			get_tree().change_scene_to_file("res://scenes/battles/battles.tscn")
			return
		GameScreen.next_options.seed = randi() % 1000000000
		get_tree().reload_current_scene())
	%Look.pressed.connect(hide)
	%Export.pressed.connect(func() -> void:
		var text_ := JSON.stringify(session.replay())
		if OS.has_feature("web"):
			JavaScriptBridge.download_buffer(text_.to_utf8_buffer(), "replay.json", "application/json")
			return
		var file := "user://replay_%s.json" % Time.get_datetime_string_from_system().replace(":", "-")
		FileAccess.open(file, FileAccess.WRITE).store_string(text_)
		%Export.text = "Saved"
		OS.shell_open(ProjectSettings.globalize_path("user://")))
	%Menu.pressed.connect(func() -> void: get_tree().change_scene_to_file("res://scenes/menu/menu.tscn"))
