extends SceneTree
## A picture of every screen: godot --path godot --script res://tests/look.gd -- FOLDER

func _initialize() -> void:
	var folder: String = OS.get_cmdline_user_args()[0]
	for file: String in ["menu/menu", "decks/deck_builder"]:
		change_scene_to_file("res://scenes/%s.tscn" % file)
		await create_timer(9.0 if file.begins_with("decks") else 1.0).timeout
		root.get_texture().get_image().save_png("%s/%s.png" % [folder, file.get_file()])
	change_scene_to_file("res://scenes/menu/menu.tscn")
	await create_timer(0.5).timeout
	current_scene.add_child(load("res://scenes/menu/settings_panel.tscn").instantiate())
	await create_timer(0.5).timeout
	root.get_texture().get_image().save_png(folder + "/settings.png")
	quit()
