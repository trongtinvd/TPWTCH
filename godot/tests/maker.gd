extends SceneTree
## The three makers: builds a stage, a boss and a card node by node, saves the boss and the card as files (and takes them away again),
## plays with the drafts: godot --headless --path godot --script res://tests/maker.gd [-- a folder for pictures]

var _bad := 0
var _pictures := ""
var trees: GDScript  # game/spell_tree.gd and game/card_file.gd: loaded late, they need the autoloads
var files: GDScript

func _initialize() -> void:
	await process_frame
	trees = load("res://game/spell_tree.gd")
	files = load("res://game/card_file.gd")
	var args := OS.get_cmdline_user_args()
	_pictures = args[0] if args else ""
	for kind in ["card", "boss", "stage"]:
		DirAccess.remove_absolute(ProjectSettings.globalize_path("user://draft_%s.json" % kind))
	_files()
	await _stage()
	await _boss()
	await _card()
	print("maker: ", "%d wrong" % _bad if _bad else "ok")
	quit(1 if _bad else 0)

func _check(what: String, got: Variant, want: Variant) -> void:
	if str(got) != str(want):
		_bad += 1
		printerr("FAIL %s: %s, not %s" % [what, got, want])

func _picture(title: String) -> void:
	if _pictures:
		await create_timer(0.4).timeout
		root.get_texture().get_image().save_png("%s/%s.png" % [_pictures, title])

## A file read and written again is the same file.
func _files() -> void:
	for folder in ["cards", "stages"]:
		for id: String in files.ids(folder):
			var path := "res://%s/%s.json" % [folder, id]
			_check(path, files.text(root.get_node("Settings").read_json(path)) == FileAccess.get_file_as_string(path), true)

func _open(kind: String) -> Node:
	load("res://scenes/maker/maker.gd").kind = kind
	change_scene_to_file("res://scenes/maker/maker.tscn")
	await create_timer(0.3).timeout
	return current_scene

func _stage() -> void:
	var m := await _open("stage")
	m.get_node("%Name").text = "Burning field"
	m.get_node("%Name").text_changed.emit("Burning field")
	m._add(trees.new_spell("trigger"))
	var e: Node = m.get_node("%Spell")
	_check("the first slot", e.slot.type, "event")
	for id in ["onRoleSpell", "players"]:
		e.insert(id)
	_check("the event is filled, the statement comes next", e.slot, {"path": ["effect"], "type": "action", "append": true})
	for id in ["dealDamage", "player", "value"]:
		e.insert(id)
	_check("no mistake", m._not_ready(), "")
	trees.set_at(e.spell, ["effect", 0, 1, 1], "foe")
	e.rebuild()
	e.changed.emit()
	e.describe("Fire!")
	_check("the text is up to date", m._seen.nodes["trigger.0.desc"].old, false)
	await _picture("stage")
	e.insert("dealDamage")
	_check("something is missing", m._not_ready() != "", true)
	_check("the text is outdated", m._seen.nodes["trigger.0.desc"].old, true)
	m.get_node("%Undo").pressed.emit()
	_check("undone", m._not_ready(), "")
	m._undo.clear()
	# kept for the next time
	m = await _open("stage")
	_check("the draft is kept", m.draft.name + str(m.draft.trigger[0].effect.size()), "Burning field1")
	m.get_node("%Try").pressed.emit()
	await create_timer(1.0).timeout
	_check("a game with it", current_scene.scene_file_path, "res://scenes/game/game.tscn")
	var boxes: Array = current_scene.view.players[1].boxes
	_check("the boss has the spell of the stage", boxes.any(func(b: Dictionary) -> bool: return b.get("written") == "Fire!"), true)
	current_scene.leave()
	await create_timer(0.3).timeout
	_check("back in the maker", current_scene.scene_file_path, "res://scenes/maker/maker.tscn")

func _boss() -> void:
	var index := FileAccess.get_file_as_string("res://cards/index.json")
	var m := await _open("boss")
	_check("a new boss has its three spells", m._seen.boxes.size(), 3)
	m._open("93_village_maiden")
	_check("an opened boss is complete", m._not_ready(), "")
	m._choose(["activate", 0])
	await _picture("boss")
	m.get_node("%Copy").pressed.emit()
	m._pick_spell()
	m.get_node("%PickSearch").text = "shark"
	m._list()
	await _picture("pick")
	var list: ItemList = m.get_node("%PickList")
	_check("a spell to copy is found", list.item_count > 0, true)
	list.select(0)
	list.item_selected.emit(0)
	m._picked()
	_check("it has no place of a card", m.get_node("%Spell").spell.has("in"), false)
	await _picture("copied")
	m.get_node("%Undo").pressed.emit()
	m._choose(["passive", 0])
	m.get_node("%Life").value = 33
	m.get_node("%Save").pressed.emit()
	var id: String = m.draft.id
	print(m.get_node("%Message").text)
	_check("saved", id.ends_with("_village_maiden_copy") and id in files.ids("cards"), true)
	_check("the game has it", root.get_node("Library").avatars.any(func(a: Dictionary) -> bool: return a.id == id and a.life == 33), true)
	DirAccess.remove_absolute(ProjectSettings.globalize_path("res://cards/%s.json" % id))
	FileAccess.open("res://cards/index.json", FileAccess.WRITE).store_string(index)
	m._new()
	await _picture("new_boss")

func _card() -> void:
	var index := FileAccess.get_file_as_string("res://cards/index.json")
	var library: Node = root.get_node("Library")
	var m := await _open("card")
	# every card opened and written again is the same file, and nothing is missing in it
	for id: String in files.ids("cards"):
		var file: Dictionary = root.get_node("Settings").read_json("res://cards/%s.json" % id)
		if file.frame == "character":
			continue
		var draft: Dictionary = trees.new_card()
		draft.merge(file, true)
		_check("the card file " + id, files.text(trees.as_file(draft)) == FileAccess.get_file_as_string("res://cards/%s.json" % id), true)
	m._open("54_tearlaments_kitkallos")
	_check("an opened card is complete", m._not_ready(), "")
	m._choose(["summonRule"])
	await _picture("card_rule")
	var e: Node = m.get_node("%Spell")
	_check("a rule has two texts", e.get_node("%Text2").visible and e.get_node("%Text2").text != "", true)
	m._new()
	m.get_node("%Name").text_changed.emit("Test bolt")
	m._choose(["defaultSpell"])
	for id in ["dealDamage", "player", "value"]:
		e.insert(id)
	_check("a spell card", m._not_ready(), "")
	e.get_node("%Speed").item_selected.emit(1)
	_check("a default spell is quick, not fast", m.draft.defaultSpell.speed, "Quick")
	m.get_node("%Frame").item_selected.emit(2)
	_check("a unit summons itself", m.draft.defaultSpell.effect, [["summonUnit", null, "main"]])
	m._choose(["defaultSpell"])
	e.insert("draw")
	e._move(["effect", 1], -1)
	_check("nothing goes above it", m.draft.defaultSpell.effect[0][0], "summonUnit")
	m.get_node("%Undo").pressed.emit()
	m._add(trees.new_spell("activate", "summonUnit"))
	_check("a new spell works on the board", m.draft.activate[0]["in"], ["board"])
	for id in ["gainLife", "player", "value"]:
		e.insert(id)
	_check("words are found", load("res://scenes/maker/word_list.gd").find("dog", [], ["Dogma"], library.known_types())[0][0] != "", true)
	m.get_node("%Types")._add("Knight")
	m.get_node("%Power").value = 3
	m._picture = ProjectSettings.globalize_path("res://assets/3dModels/cards/3_zap.glb")
	m._show()
	await create_timer(1.0).timeout
	_check("the picked model is on the card", m.get_node("%CardFace").get_node("%Art").texture != null, true)
	await _picture("card_new")
	_check("complete", m._not_ready(), "")
	m.get_node("%Try").pressed.emit()
	await create_timer(1.0).timeout
	var hand: Array = current_scene.view.piles.hand[0].map(func(x: String) -> String: return current_scene.view.objs[x].name)
	_check("it is in the hand", "Test bolt" in hand, true)
	current_scene.leave()
	await create_timer(0.3).timeout
	m = current_scene
	_check("the draft is still there", m.draft.name + str(m.draft.types), "Test bolt" + str(["Knight"]))
	m.get_node("%Save").pressed.emit()
	print(m.get_node("%Message").text)
	var id: String = m.draft.id
	_check("saved", id.ends_with("_test_bolt") and library.by_id.has(id), true)
	_check("its model is there at once", root.get_node("Assets").card_model(id) != null, true)
	_check("its file has only what a unit uses", root.get_node("Settings").read_json("res://cards/%s.json" % id).keys(),
		["v", "frame", "id", "name", "types", "art", "spellHp", "summonHp", "summonPower", "token", "defaultSpell", "activate", "trigger", "passive"])
	for f: String in ["res://cards/%s.json" % id, "res://assets/3dModels/cards/%s.glb" % id]:
		DirAccess.remove_absolute(ProjectSettings.globalize_path(f))
	FileAccess.open("res://cards/index.json", FileAccess.WRITE).store_string(index)
	m._new()
