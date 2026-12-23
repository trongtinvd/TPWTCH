extends SceneTree
## The boss maker and the stage maker: builds a stage and a boss node by node, saves the boss as a file (and takes it away again), plays
## against the draft: godot --headless --path godot --script res://tests/maker.gd [-- a folder for pictures]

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
	for kind in ["boss", "stage"]:
		DirAccess.remove_absolute(ProjectSettings.globalize_path("user://draft_%s.json" % kind))
	_files()
	await _stage()
	await _boss()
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
	m._list_spells()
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
