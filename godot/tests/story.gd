extends SceneTree
## Cutscenes and the lines of a boss: godot --path godot --script res://tests/story.gd [-- a folder for pictures]

var bad := 0
var folder := ""

func eq(what: String, got: Variant, want: Variant) -> void:
	if got != want:
		bad += 1
		print("FAIL %s: expected %s, got %s" % [what, want, got])

func _click() -> void:
	for down in [true, false]:
		var e := InputEventMouseButton.new()
		e.button_index = MOUSE_BUTTON_LEFT
		e.pressed = down
		e.position = Vector2(400, 300)
		e.global_position = e.position
		root.push_input(e)
	await create_timer(0.15).timeout

func shot(name: String) -> void:
	if folder:
		root.get_texture().get_image().save_png("%s/%s.png" % [folder, name])

func _initialize() -> void:
	await process_frame
	var args := OS.get_cmdline_user_args()
	folder = args[0] if args else ""
	var library: Node = root.get_node("Library")
	if not library.is_loaded:
		await library.loaded
	var player: Script = load("res://scenes/cutscene/cutscene.gd")
	const MENU := "res://scenes/menu/menu.tscn"
	# a dialogue, read by clicks
	player.play(self, load("res://scenes/cutscene/example.tscn"), MENU)
	await create_timer(1.2).timeout
	var d: Node = current_scene.find_children("*", "Dialogue", true, false)[0]
	eq("the first line", [d.at, d.get_node("%Who").text], [0, "The Prisoner"])
	await shot("cutscene")
	await _click()
	if d.at == 0:
		await _click()
	eq("a click goes on", d.at, 1)
	for i in 5:
		if is_instance_valid(d) and d.get_node("%Box").visible:
			await _click()
	await create_timer(0.8).timeout
	eq("then the next screen", current_scene.scene_file_path, MENU)
	# one with an animation ends with it
	var root_ := Control.new()
	var anim := AnimationPlayer.new()
	var clips := AnimationLibrary.new()
	var clip := Animation.new()
	clip.length = 0.5
	clips.add_animation("go", clip)
	anim.add_animation_library("", clips)
	anim.autoplay = "go"
	root_.add_child(anim)
	anim.owner = root_
	var packed := PackedScene.new()
	packed.pack(root_)
	player.play(self, packed, MENU)
	await create_timer(0.3).timeout
	eq("it runs", current_scene.scene_file_path, "res://scenes/cutscene/cutscene.tscn")
	await create_timer(1.4).timeout
	eq("it is over with its animation", current_scene.scene_file_path, MENU)
	player.play(self, null, MENU)
	# the boss speaks
	var progress: Script = load("res://game/progress.gd")
	var story: Resource = progress.load_list("story")
	var game: Script = load("res://scenes/game/game.gd")
	game.next_replay = {}
	game.next_options = progress.options("story", 0, library.full_pool)
	game.next_options.lives = [20, 5]
	change_scene_to_file("res://scenes/game/game.tscn")
	await create_timer(1.5).timeout
	var speech: Node = current_scene.get_node("%Speech")
	eq("the first line of the battle", [speech.visible, speech.get_node("%Words").text], [true, "Show me your cards."])
	await shot("speech")
	eq("both fit: the other one waits", speech._wait.size(), 1)
	var line: Resource = load("res://game/boss_line.gd").new()
	line.when = 4
	line.card = "4_archer"
	eq("a line for one card", [line.fits([[4, 0, "3_zap"]]), line.fits([[4, 0, "4_archer"]])], [false, true])
	eq("the story is there", story.battles.size(), 3)
	print("story: ", "ok" if bad == 0 else "%d failed" % bad)
	quit(mini(bad, 1))
