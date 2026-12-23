extends SceneTree
## Pictures of the battle screen in a recorded game: godot --path godot --script res://tests/look.gd -- folder replay.json command [command ..]
## For every command: the board as that game had it, from above; for the last one also the side view, a pile, the log.

var folder := "/tmp"  # (the golden games of engine-cpp/tests/golden are not replays of their own: "replay" in them is, with the cards of pool.json)

func shot(name: String) -> void:
	await create_timer(1.6).timeout
	root.get_texture().get_image().save_png("%s/%s.png" % [folder, name])
	print(name)

func _initialize() -> void:
	await process_frame
	var args := OS.get_cmdline_user_args()
	folder = args[0]
	var library: Node = root.get_node("Library")
	if not library.is_loaded:
		await library.loaded
	var type: Script = load("res://scenes/game/game.gd")
	var settings: Script = load("res://autoload/settings.gd")
	type.next_replay = settings.read_json(args[1])
	type.play_on = true
	for i in range(2, args.size()):
		type.next_at = int(args[i])
		change_scene_to_file("res://scenes/game/game.tscn")
		await create_timer(1.0).timeout
		if current_scene.view.is_empty():
			print("no game at ", args[i])
			continue
		current_scene.session.paused = true
		if current_scene.session.state.waiting == 1:
			current_scene.session.change_seat()
		await shot("at" + args[i])
	var game := current_scene
	game.get_node("%Board").show_side(true)
	game.pin({"zone": "z0f2"})
	await shot("side")
	game.get_node("%Board").show_side(false)
	game._open_pile({"p": game.view.seat, "pile": "gy"})
	game.get_node("%StackPanel")._turn(true)
	game.pin({"player": 1})
	await shot("pile")
	type.play_on = false
	change_scene_to_file("res://scenes/game/game.tscn")
	await shot("replay")
	quit()
