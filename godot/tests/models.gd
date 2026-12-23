extends SceneTree
## The animations of a model on the board and the table of a stage: godot --path godot --script res://tests/models.gd

var bad := 0

func eq(what: String, got: Variant, want: Variant) -> void:
	if got != want:
		bad += 1
		print("FAIL %s: expected %s, got %s" % [what, want, got])

func _model(clips: Array) -> Node3D:
	var out := Node3D.new()
	var player := AnimationPlayer.new()
	var all := AnimationLibrary.new()
	for clip: Array in clips:
		var a := Animation.new()
		a.length = clip[1]
		a.track_set_path(a.add_track(Animation.TYPE_POSITION_3D), NodePath("."))
		a.position_track_insert_key(0, 0.0, Vector3.ZERO)
		all.add_animation(clip[0], a)
	player.add_animation_library("", all)
	out.add_child(player)
	return out

func _initialize() -> void:
	await process_frame
	var library: Node = root.get_node("Library")
	if not library.is_loaded:
		await library.loaded
	var piece: Node3D = load("res://scenes/board/piece.gd").new()
	root.add_child(piece)
	piece.model = _model([["Idle", 0.5], ["idle_wounded", 0.5], ["Attack", 0.3], ["dies", 1.2]])
	piece.add_child(piece.model)
	var player: AnimationPlayer = piece.model.get_child(0)
	piece.show_numbers({"hp": [3, 3]})
	eq("it rests", player.current_animation, "Idle")
	await create_timer(0.8).timeout
	eq("and goes on resting", player.current_animation, "Idle")
	eq("an attack has a length", snappedf(piece.play("attack"), 0.01), 0.3)
	eq("it attacks", player.current_animation, "Attack")
	piece.show_numbers({"hp": [1, 3]})
	eq("being hurt does not stop the attack", player.current_animation, "Attack")
	await create_timer(0.6).timeout
	eq("then it rests wounded", player.current_animation, "idle_wounded")
	piece.show_numbers({"hp": [3, 3]})
	eq("healed", player.current_animation, "Idle")
	eq("what it has not is left out", piece.play("playing_card"), 0.0)
	eq("and it goes on resting", player.current_animation, "Idle")
	eq("its own death takes its time", snappedf(piece.die("combat"), 0.01), 1.2)
	eq("it dies", player.current_animation, "dies")
	piece.queue_free()
	# the table of a stage
	var assets: Node = root.get_node("Assets")
	var table := Node3D.new()
	for i in 2:
		var half := Node3D.new()
		half.name = "Half%d" % i
		table.add_child(half)
		half.owner = table
		var lit := Node3D.new()
		lit.name = "Lit"
		half.add_child(lit)
		lit.owner = table
	var scene := PackedScene.new()
	scene.pack(table)
	ResourceSaver.save(scene, "user://table_test.tscn")
	assets._found["board/tables/1_test_stage"] = "user://table_test.tscn"
	var decks: Dictionary = library.full_pool
	for stage: String in ["1_test_stage", ""]:
		var game: Script = load("res://scenes/game/game.gd")
		game.next_replay = {}
		game.next_options = {"seed": 3, "decks": [decks, decks], "mode": "bot", "bots": [null, "greedy"], "names": ["Ann", "Bot"]}
		if stage:
			game.next_options.stage = stage
		change_scene_to_file("res://scenes/game/game.tscn")
		await create_timer(1.5).timeout
		var board: Node = current_scene.get_node("%Board")
		eq("the table of stage \"%s\"" % stage, board._scenery.scene_file_path.get_file(), "table_test.tscn" if stage else "table.tscn")
		eq("it has its zones", board._zones.size(), 20)
		if stage and board._acts >= 0:
			eq("the half of the player who must act is lit", board._pads.map(func(p: Node) -> bool: return p.get_node("Lit").visible), [board._acts == 0, board._acts == 1])
	DirAccess.remove_absolute("user://table_test.tscn")
	# effects and sounds
	change_scene_to_file("res://scenes/game/game.tscn")
	await create_timer(1.5).timeout
	var on: Node = current_scene.get_node("%Board")
	var got: Dictionary = on.effect("resolve", "3_zap", on.table_place("z0f0"), on.table_place("z1f0"))
	eq("what flies arrives", got.arrives, 0.35)
	var scene_: Node = on.get_child(-1)
	await create_timer(0.3).timeout
	eq("it flies", scene_.find_child("Flies").global_position.distance_to(scene_.global_position) > 0.5, true)
	await create_timer(0.5).timeout
	eq("and is taken away", is_instance_valid(scene_), false)
	eq("no scene, no effect", on.effect("no_such_thing", "", Vector3.ZERO), {})
	var sounds: Node = root.get_node("Sounds")
	eq("a sound", sounds.play("hit", "3_zap"), true)
	eq("no sound", sounds.play("no_such_thing"), false)
	print("models: ", "ok" if bad == 0 else "%d failed" % bad)
	quit(mini(bad, 1))
