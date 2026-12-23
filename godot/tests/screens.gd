extends SceneTree
## Opens every screen the way a player does, by the buttons of the menu, and comes back: godot --path godot --script res://tests/screens.gd

func _initialize() -> void:
	for button: String in ["Decks", "Tournament", "Market", "Decks", "Play"]:
		change_scene_to_file("res://scenes/menu/menu.tscn")
		await create_timer(1.5).timeout
		var at: Vector2 = current_scene.get_node("%" + button).get_global_rect().get_center()
		print("open ", button)
		for down in [true, false]:
			var click := InputEventMouseButton.new()
			click.button_index = MOUSE_BUTTON_LEFT
			click.pressed = down
			click.position = at
			click.global_position = at
			root.push_input(click)
			await process_frame
		await create_timer(4.0).timeout
		print("  ", current_scene.scene_file_path if current_scene else "no screen")
	print("finished")
	quit()
