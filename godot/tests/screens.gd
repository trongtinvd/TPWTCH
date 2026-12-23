extends SceneTree
## Opens every screen the way a player does, by the buttons of the menu, and comes back: godot --path godot --script res://tests/screens.gd

func _initialize() -> void:
	for button: String in ["Decks", "Tournament", "Market", "Replays", "VsBot"]:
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
	# a game by the mouse alone
	var units: Array = root.get_node("Library").list.filter(func(c: Dictionary) -> bool: return c.frame == "summonUnit" and c.hp > 1).map(func(c: Dictionary) -> String: return c.id)
	var deck := {"name": "Units", "cards": units, "extra": [], "avatar": "93_village_maiden"}
	load("res://scenes/game/game.gd").next_options = {"seed": 3, "decks": [deck, deck], "mode": "bot", "bots": [null, "greedy"], "names": ["Ann", "Bot"]}
	change_scene_to_file("res://scenes/game/game.tscn")
	await create_timer(3.0).timeout
	await _mouse_game(current_scene)
	print("finished")
	quit()

func _mouse(at: Vector2, button := 0, down := false, held := 0) -> void:
	if button == 0:
		var m := InputEventMouseMotion.new()
		m.position = at
		m.global_position = at
		m.button_mask = held
		root.push_input(m)
	else:
		var e := InputEventMouseButton.new()
		e.button_index = button
		e.pressed = down
		e.position = at
		e.global_position = at
		root.push_input(e)
	await process_frame
	await process_frame

## Drags a unit to a zone of its row and sees it arrive there; hover, click and right click do what they should.
func _mouse_game(game: Node) -> void:
	var board: Node = game.get_node("%Board")
	var start := Time.get_ticks_msec()
	while Time.get_ticks_msec() - start < 60000:
		await process_frame
		if game.session.state.waiting != 0 or game._auto > 0.0 or board.pieces.values().any(func(p: Node3D) -> bool: return p.is_moving()):
			continue
		if game.view.get("choice"):
			var c: Dictionary = game.view.choice
			game.send({"t": "answer", "ids": c.options.slice(0, maxi(1, c.min))})
			continue
		var unit := ""
		for a: Dictionary in game.actions:
			if a.t == "cast" and game.view.objs[a.card].get("frame") == "summonUnit" and not game.view.objs[a.card].get("noRoom"):
				unit = a.card
		if unit == "" or game.view.zones["z0f3"].main:
			await _mouse(Vector2(640, 40), MOUSE_BUTTON_RIGHT, true)
			await _mouse(Vector2(640, 40), MOUSE_BUTTON_RIGHT, false)
			if game.actions.all(func(a: Dictionary) -> bool: return a.t != "pass"):
				game.play(load("res://game/rules_words.gd").role_command(game.view, game.actions, "passing"))
			continue
		var from: Vector2 = board.screen_place(unit)
		await _mouse(from)
		print("  hover: ", game.get_node("%HudText").text, ", inspector ", game.get_node("%Inspector").visible)
		await _mouse(from, MOUSE_BUTTON_LEFT, true)
		await _mouse(from, MOUSE_BUTTON_LEFT, false)
		print("  click: menu ", game.get_node("%Menu").visible, " ", game.get_node("%Menu").get_item_text(0) if game.get_node("%Menu").item_count else "")
		game.get_node("%Menu").hide()
		await create_timer(0.5).timeout
		from = board.screen_place(unit)
		var to: Vector2 = board.screen_place("z0f3")
		await _mouse(from, MOUSE_BUTTON_LEFT, true)
		for i in 8:
			await _mouse(from.lerp(to, (i + 1) / 8.0), 0, false, MOUSE_BUTTON_MASK_LEFT)
		await _mouse(to, MOUSE_BUTTON_LEFT, false)
		for i in 600:
			await process_frame
			if game.view.zones["z0f3"].main:
				break
			if game.view.get("choice") and not game._wished():
				var c: Dictionary = game.view.choice
				game.send({"t": "answer", "ids": c.options.slice(0, maxi(1, c.min))})
		print("  dragged to a zone: ", "ok" if game.view.zones["z0f3"].main else "NOT THERE")
		return
	print("  no unit to play: turn ", game.view.turn, ", waiting ", game.session.state.waiting, ", choice ", game.view.get("choice"), ", actions ", game.actions.size(), ", result ", game.view.get("result"), " auto ", game._auto, " moving ", board.pieces.values().filter(func(p: Node3D) -> bool: return p.is_moving()).size())
