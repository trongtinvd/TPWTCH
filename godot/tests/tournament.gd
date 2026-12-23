extends SceneTree
## A small tournament and the market after it: godot --path godot --script res://tests/tournament.gd -- GAMES FOLDER

func _initialize() -> void:
	var args := OS.get_cmdline_user_args()
	change_scene_to_file("res://scenes/tournament/tournament.tscn")
	await create_timer(1.0).timeout
	var t: Node = current_scene
	t.get_node("%Games").value = int(args[0])
	var start := Time.get_ticks_msec()
	t._toggle()
	while not t._threads.is_empty():
		await create_timer(0.5).timeout
	print(t.get_node("%Status").text, " in ", Time.get_ticks_msec() - start, " ms")
	root.get_texture().get_image().save_png(args[1] + "/tournament.png")
	change_scene_to_file("res://scenes/market/market.tscn")
	await create_timer(2.0).timeout
	root.get_texture().get_image().save_png(args[1] + "/market.png")
	quit()
