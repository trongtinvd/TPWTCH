extends SceneTree
## The rules of a run and of the story, and their screens: godot --path godot --script res://tests/battles.gd -- [folder for pictures]
## It plays with files of its own in user://, the player's stay.

var bad := 0
var _progress: Script
var folder := ""

func eq(what: String, got: Variant, want: Variant) -> void:
	if got == want:
		return
	bad += 1
	print("FAIL %s: expected %s, got %s" % [what, want, got])

func shot(name: String) -> void:
	if folder:
		await create_timer(3.0).timeout
		root.get_texture().get_image().save_png("%s/%s.png" % [folder, name])

func _initialize() -> void:
	await process_frame
	var args := OS.get_cmdline_user_args()
	folder = args[0] if args.size() else ""
	var library: Node = root.get_node("Library")
	if not library.is_loaded:
		await library.loaded
	_progress = load("res://game/progress.gd")
	var kept: Variant = null
	if FileAccess.file_exists("user://progress.json"):
		kept = FileAccess.get_file_as_string("user://progress.json")
		DirAccess.remove_absolute("user://progress.json")
	await _run(library)
	if kept != null:
		FileAccess.open("user://progress.json", FileAccess.WRITE).store_string(kept)
	elif FileAccess.file_exists("user://progress.json"):
		DirAccess.remove_absolute("user://progress.json")
	print("battles: ", "ok" if bad == 0 else "%d failed" % bad)
	quit(mini(bad, 1))

func _run(library: Node) -> void:
	var p := _progress
	var bar: Script = load("res://scenes/game/player_bar.gd")
	eq("the picture of a boss on a stage", bar.picture_id("92_prisoner_on_1_test_stage_life12"), "92_prisoner")
	eq("the picture of a boss", bar.picture_id("93_village_maiden"), "93_village_maiden")
	eq("the lists", p.lists(), ["story", "gauntlet"] as Array[String])
	var screen: Script = load("res://scenes/battles/battles.gd")
	var game: Script = load("res://scenes/game/game.gd")
	var own: Array = library.list.filter(func(c: Dictionary) -> bool: return not c.extra).map(func(c: Dictionary) -> String: return c.id)
	var side: Array = library.list.filter(func(c: Dictionary) -> bool: return c.extra).map(func(c: Dictionary) -> String: return c.id)
	var deck := {"name": "Mine", "cards": own.slice(0, 30), "extra": side.slice(0, 2), "avatar": "92_prisoner", "builtin": true}

	# ---- the story: a win opens the next one, a loss changes nothing
	p.finish("story", 0, 1, {})
	eq("a loss opens nothing", p.of("story").won, 0)
	p.finish("story", 0, 0, {})
	eq("a win opens the next", p.of("story").won, 1)
	p.finish("story", 0, 0, {})
	eq("winning it again changes nothing", p.of("story").won, 1)
	var o: Dictionary = p.options("story", 2, deck)
	eq("the stage and the life of the avatar", [o.stage, o.lives, o.decks[1].avatar], ["1_test_stage", [null, null], "92_prisoner"])
	eq("the boss has the same deck every time", o.decks[1], p.options("story", 2, deck).decks[1])
	for id: String in p.lists():
		for b: Resource in p.load_list(id).battles:
			eq("%s %s has a legal deck" % [id, b.name], library.request({"do": "deck", "deck": p.boss_deck(b)}).problem, "")
			eq("%s %s: its avatar" % [id, b.name], b.avatar == "" or library.avatars.any(func(a: Dictionary) -> bool: return a.id == b.avatar), true)

	# ---- a run
	p.start("gauntlet", deck, 77)
	var run: Dictionary = p.of("gauntlet").run
	eq("a run of five", [run.order.size(), run.at, run.life, run.deck.cards.size()], [5, 0, null, 30])
	o = p.options("gauntlet", 0, {})
	eq("the first boss", [o.lives, o.names[1], o.seed == p.options("gauntlet", 0, {}).seed], [[null, 8], "Boss 1", true])
	# the real game says what is left
	var n: int = library.request({"do": "new", "game": o}).game
	var all: Dictionary = library.request({"do": "left", "game": n, "seat": 0})
	eq("everything is left before the first move", [all.life, all.cards.size(), all.extra.size()], [20, 30, 2])
	library.request({"do": "close", "game": n})
	p.finish("gauntlet", 0, 0, {"life": 13, "cards": deck.cards.slice(0, 22), "extra": deck.extra.slice(0, 1)})
	run = p.of("gauntlet").run
	eq("after a win", [run.at, run.life, run.deck.cards.size(), run.deck.extra.size(), run.spent.size(), run.offer.size()], [1, 13, 22, 1, 9, 9])
	eq("nothing twice in the offer", run.offer.all(func(c: String) -> bool: return run.offer.count(c) == 1 and not c in run.deck.cards and not c in run.deck.extra), true)
	p.keep("gauntlet", {"won": 0, "best": 1, "run": run.duplicate(true)})
	p.finish("gauntlet", 1, null, {"life": -3, "cards": [], "extra": []})
	var drawn: Dictionary = p.of("gauntlet").run
	eq("a draw: the same boss again, nothing lost", [drawn.at, drawn.life, drawn.deck.cards.size(), drawn.draws], [1, 13, 22, 1])
	screen.list_id = "gauntlet"
	screen.last = {"at": 0, "won": true}
	change_scene_to_file("res://scenes/battles/battles.tscn")
	await create_timer(0.5).timeout
	eq("no fight before the reward", [current_scene.get_node("%Reward").visible, current_scene.get_node("%Fight").disabled], [true, true])
	for i in 4:
		current_scene.get_node("%Offer").get_child(i).pressed.emit(current_scene.get_node("%Offer").get_child(i))
	eq("three at most", current_scene.picks.size(), 3)
	await shot("reward")
	current_scene.get_node("%Take").pressed.emit()
	await create_timer(0.3).timeout
	run = p.of("gauntlet").run
	eq("three more cards", [run.deck.cards.size() + run.deck.extra.size(), run.offer], [26, []])
	await shot("run")
	current_scene.get_node("%Fight").pressed.emit()
	await create_timer(1.0).timeout
	eq("the second boss, with the life of before", [game.next_options.lives, current_scene.view.players[0].life], [[13, 10], 13])
	await shot("battle")
	current_scene.session.send({"t": "surrender"})
	await create_timer(1.5).timeout
	eq("a loss ends the run", [p.of("gauntlet").run, p.of("gauntlet").best], [null, 1])
	await shot("lost")
	current_scene.get_node("Over/%Again").pressed.emit()
	await create_timer(0.5).timeout
	eq("back at the list", current_scene.scene_file_path, "res://scenes/battles/battles.tscn")
	await shot("over")
	# to the end
	p.start("gauntlet", deck, 78)
	for i in 5:
		p.finish("gauntlet", i, 0, {"life": 5, "cards": deck.cards, "extra": deck.extra})
	eq("the whole run", [p.of("gauntlet").run, p.of("gauntlet").best], [null, 5])
	screen.list_id = "story"
	screen.last = {"at": 0, "won": true}
	change_scene_to_file("res://scenes/battles/battles.tscn")
	await shot("story")
	change_scene_to_file("res://scenes/menu/menu.tscn")
	await shot("menu")
