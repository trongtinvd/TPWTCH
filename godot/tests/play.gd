extends SceneTree
## Plays a game on the real screen with random clicks and checks that nothing goes wrong:
##   godot --path godot --script res://tests/play.gd -- [seed] [folder for pictures]
## The clicks go through the same functions as a player's.

var done := false

func _initialize() -> void:
	_run()

func _run() -> void:
	await process_frame
	var args := OS.get_cmdline_user_args()
	var seed_ := int(args[0]) if args.size() > 0 else 1
	var folder := args[1] if args.size() > 1 else ""
	var library: Node = root.get_node("Library")
	if not library.is_loaded:
		await library.loaded
	print("cards ", library.list.size(), ", avatars ", library.avatars.size(), ", threads ", library.has_threads())
	var screen_type: Script = load("res://scenes/game/game.gd")
	screen_type.next_options = {"seed": seed_, "decks": [library.full_pool, library.full_pool], "mode": "bot", "bots": [null, "greedy"], "names": ["Ann", "Bot"]}
	change_scene_to_file("res://scenes/game/game.tscn")
	await process_frame
	await process_frame
	var game: Node = current_scene
	var rng := RandomNumberGenerator.new()
	rng.seed = seed_
	var moves := 0
	var shots := 0
	var start := Time.get_ticks_msec()
	while Time.get_ticks_msec() - start < 150000 and moves < (int(args[2]) if args.size() > 2 else 160):
		await process_frame
		var s: Dictionary = game.session.state
		if s.is_empty() or s.waiting != game.view.seat or game.session._thinking or game._auto > 0.0:
			if not s.is_empty() and s.waiting == null:
				break
			continue
		moves += 1
		if folder and (moves in [2, 12, 30, 60, 100] or (game.view.get("choice") and shots < 9 and moves > 5)):
			await create_timer(0.7).timeout
			root.get_texture().get_image().save_png("%s/shot%02d_%d.png" % [folder, shots, moves])
			shots += 1
		var v: Dictionary = game.view
		if v.get("choice"):
			var c: Dictionary = v.choice
			var question: Node = game.get_node("%Question")
			if not question.visible and not question.asked.list.is_empty():
				print("PROBLEM: asked but no question is shown: ", c)
			if c.n == 1 and c.min == 1 and not question.is_ordering():
				question.click(c.options[rng.randi() % c.options.size()])
			else:
				if not question.is_ordering():
					for i in c.min:
						for x: Variant in c.options:
							if not x in question.picks:
								question.click(x)
								break
				question._confirm()
		else:
			var a: Array = game.actions.filter(func(x: Dictionary) -> bool: return x.t != "pass" and x.t != "surrender")
			var pick: Dictionary = {}
			if not a.is_empty() and rng.randf() < 0.85:
				pick = a[rng.randi() % a.size()]
			elif not game.actions.is_empty():
				pick = game.actions[0]
			if pick.is_empty():
				print("PROBLEM: nothing to do ", s.waiting)
				break
			if pick.has("card") or (pick.has("obj") and str(pick.obj) != "player"):
				game.pin({"obj": str(pick.get("card", pick.get("obj")))})
			var why: String = game.session.send(pick)
			if why:
				print("refused: ", why, " ", pick)
	print("moves ", moves, ", commands ", game.session.state.get("rev"), ", turn ", game.view.turn.n, ", result ", game.view.get("result"), ", ms ", Time.get_ticks_msec() - start)
	if folder:
		await create_timer(0.8).timeout
		root.get_texture().get_image().save_png(folder + "/end.png")
	quit()
