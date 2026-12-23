extends SceneTree
## The test table: sets one up, plays from it, saves it: godot --path godot --script res://tests/table.gd [-- a folder for pictures]

var bad := 0

func eq(what: String, got: Variant, want: Variant) -> void:
	if str(got) != str(want):
		bad += 1
		print("FAIL %s: expected %s, got %s" % [what, want, got])

func _initialize() -> void:
	await process_frame
	var library: Node = root.get_node("Library")
	if not library.is_loaded:
		await library.loaded
	var args := OS.get_cmdline_user_args()
	var kept := FileAccess.get_file_as_string("user://tables.json") if FileAccess.file_exists("user://tables.json") else ""
	DirAccess.remove_absolute("user://tables.json")
	change_scene_to_file("res://scenes/table/test_table.tscn")
	await create_timer(0.5).timeout
	var t := current_scene
	t._add("3_zap")
	t._drop(["board", "z0f1"], {"card": "4_archer"})
	t._add("9_shield_army")
	t._drop(["board", "z1f1"], {"card": "116_stone_wall"})
	t._drop(["gy", 1], {"card": "2_heal"})
	t._drop(["gy", 1], {"card": "54_tearlaments_kitkallos"})
	t._drop(["exile", 0], {"card": "2_heal", "place": ["gy", 1], "at": 0})
	t.get_node("%Life2").value = 5
	t.get_node("%Ap1").value = 4
	eq("the cards are where they were put", [t.table.hand, t.table.gy, t.table.exile, t.table.board],
		[[["3_zap"], []], [[], ["54_tearlaments_kitkallos"]], [["2_heal"], []], {"z0f1": ["4_archer", "9_shield_army"], "z1f1": ["116_stone_wall"]}])
	await create_timer(1.5).timeout
	if args:
		root.get_texture().get_image().save_png(args[0] + "/table.png")
	t.get_node("%TableName").text = "Wall"
	t.get_node("%SaveTable").pressed.emit()
	t.get_node("%Start").pressed.emit()
	await create_timer(1.0).timeout
	eq("a game", current_scene.scene_file_path, "res://scenes/game/game.tscn")
	var v: Dictionary = current_scene.view
	var names := func(ids: Array) -> Array: return ids.map(func(x: String) -> String: return v.objs[x].name)
	eq("the hand", names.call(v.piles.hand[0]).has("Zap"), true)
	eq("the board", [v.objs[v.zones.z0f1.main].name, names.call(v.zones.z0f1.supports), v.objs[v.zones.z1f1.main].name], ["Archer", ["Shield Army"], "Stone Wall"])
	eq("life", v.players[1].life, 5)
	current_scene.leave()
	await create_timer(0.3).timeout
	t = current_scene
	eq("back at the table, as it was", t.scene_file_path + str(t.table.life), "res://scenes/table/test_table.tscn[20, 5]")
	t._drop(["board", "z0f2"], {"card": "3_zap"})
	t.get_node("%Start").pressed.emit()
	eq("what cannot be is said", t.get_node("%Message").text, "Zap cannot be a main summon there")
	t.get_node("%Clear").pressed.emit()
	eq("cleared", t.table.board, {})
	t.get_node("%Tables").item_selected.emit(1)
	eq("a saved table", t.table.hand, [["3_zap"], []])
	if kept:
		FileAccess.open("user://tables.json", FileAccess.WRITE).store_string(kept)
	else:
		DirAccess.remove_absolute("user://tables.json")
	print("table: ", "ok" if bad == 0 else "%d failed" % bad)
	quit(mini(bad, 1))
