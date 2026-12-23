class_name Maker
extends Control
## Makes a boss (an avatar: cards/<id>.json) or a stage (extra spells for the boss fought on it: stages/<id>.json). The draft is kept in
## user:// until it is saved, also between two starts. Only when the project runs from Godot: a finished game cannot write its files.

static var kind := "boss"  ## what to make: boss, stage

const LISTS := ["activate", "trigger", "passive"]
const PICTURES := "res://assets/styles/default/avatars/"

var draft := {}
var _chosen := []  # the spell that is open: ["trigger", 0]
var _undo: Array[String] = []
var _redo: Array[String] = []
var _typed := 0
var _filling := false
var _opened := ""  # the id of the file the draft came from
var _picture := ""  # a picked file, copied when the boss is saved
var _seen := {}
var _decks: Array = []
var _others: Array = []  # the stages for a boss, the bosses for a stage

func _ready() -> void:
	var boss := kind == "boss"
	%Exit.pressed.connect(func() -> void:
		Library.reload()
		get_tree().change_scene_to_file("res://scenes/menu/menu.tscn"))
	if not SpellTree.load_catalog():
		_say("The rules library is older than this project. Close Godot, run get-library.bat in the project folder, then open the project again.")
		%Columns.visible = false
		return
	%Title.text = "Boss maker" if boss else "Stage maker"
	%BossPart.visible = boss
	%NameLabel.text = "Name of the boss" if boss else "Name of the stage"
	%OtherLabel.text = "Stage" if boss else "Boss"
	_decks = DeckStore.all()
	for box: OptionButton in [%Mine, %Foe]:
		for d: Dictionary in _decks:
			box.add_item(d.name)
		for i in _decks.size():
			if _decks[i].name == Settings.get_value("deck_mine" if box == %Mine else "deck_foe"):
				box.select(i)
	_others = Library.stages.filter(func(s: Dictionary) -> bool: return s.id != "draft") if boss else Library.avatars.filter(func(a: Dictionary) -> bool: return a.id != "0_draft")
	if boss:
		%Other.add_item("None")
	for x: Dictionary in _others:
		%Other.add_item(x.name)
	_files()
	%Open.item_selected.connect(func(i: int) -> void:
		_open(%Open.get_item_metadata(i))
		%Open.select(0))
	%New.pressed.connect(_new)
	%Copy.pressed.connect(func() -> void: _change(func() -> void:
		draft.id = ""
		draft.name += " copy"
		_opened = ""))
	%Save.pressed.connect(_save)
	%Undo.pressed.connect(_step.bind(_undo, _redo))
	%Redo.pressed.connect(_step.bind(_redo, _undo))
	%Try.pressed.connect(_try)
	%Name.text_changed.connect(func(t: String) -> void: _put("name", t))
	%Id.text_changed.connect(func(t: String) -> void: _put("id", t.strip_edges()))
	%Life.value_changed.connect(func(x: float) -> void: _put("life", int(x)))
	for key: String in ["distance", "speed", "acceleration"]:
		var box: SpinBox = {"distance": %Distance, "speed": %RaceSpeed, "acceleration": %Acceleration}[key]
		box.value_changed.connect(func(x: float) -> void:
			var race: Dictionary = draft.race.duplicate()
			race[key] = int(x)
			_put("race", race))
	%PickPicture.pressed.connect(func() -> void: %Files.popup_centered(Vector2i(800, 560)))
	%Files.file_selected.connect(func(f: String) -> void:
		_picture = f
		_show_picture())
	var add: PopupMenu = %Add.get_popup()
	for t in ["Activate spell", "Trigger spell", "Passive spell", "Copy a spell of a card…"]:
		add.add_item(t)
	add.index_pressed.connect(func(i: int) -> void:
		if i < 3:
			_add(SpellTree.new_spell(LISTS[i]))
		else:
			_pick_spell())
	%PickSearch.text_changed.connect(func(_t: String) -> void: _list_spells())
	%PickList.item_selected.connect(func(i: int) -> void:
		var x: Array = %PickList.get_item_metadata(i)
		%PickText.show_boxes([x[1]], [], "generated"))
	%PickList.item_activated.connect(func(_i: int) -> void: _picked())
	%PickAdd.pressed.connect(_picked)
	%PickCancel.pressed.connect(func() -> void: %Pick.visible = false)
	%Spell.before_change.connect(_remember)
	%Spell.changed.connect(_after)
	var kept: Variant = Settings.read_json(_draft_file())
	if kept is Dictionary and kept.get("draft"):
		draft = kept.draft
		_opened = str(kept.get("opened", ""))
		_picture = str(kept.get("picture", ""))
		_chosen = kept.get("chosen", [])
	else:
		draft = _empty()
	_show()

func _draft_file() -> String:
	return "user://draft_%s.json" % kind

func _folder() -> String:
	return "cards" if kind == "boss" else "stages"

func _empty() -> Dictionary:
	return SpellTree.new_boss() if kind == "boss" else SpellTree.new_stage()

## The list of files to open.
func _files() -> void:
	%Open.clear()
	%Open.add_item("Open…")
	var known: Array = Library.avatars if kind == "boss" else Library.stages
	for id: String in CardFile.ids(_folder()):
		var x: Array = known.filter(func(a: Dictionary) -> bool: return a.id == id)
		if x:
			%Open.add_item(x[0].name)
			%Open.set_item_metadata(-1, id)

## ---- changes
func _remember(typing := false) -> void:
	# letters typed one after another are one step
	var now := Time.get_ticks_msec()
	if not typing or _undo.is_empty() or now - _typed > 700:
		_undo.append(JSON.stringify(draft))
		if _undo.size() > 200:
			_undo.pop_front()
	_typed = now if typing else 0
	_redo.clear()

func _put(key: String, value: Variant) -> void:
	if _filling:
		return
	_remember(true)
	draft[key] = value
	_after()

func _change(what: Callable) -> void:
	_remember()
	what.call()
	_show()

func _step(from: Array[String], to: Array[String]) -> void:
	if from.is_empty():
		return
	to.append(JSON.stringify(draft))
	draft = Settings.whole(JSON.parse_string(from.pop_back()))
	_typed = 0
	_show()

func _unhandled_key_input(event: InputEvent) -> void:
	if event.is_pressed() and event.is_action("ui_redo"):
		_step(_redo, _undo)
	elif event.is_pressed() and event.is_action("ui_undo"):
		_step(_undo, _redo)
	elif event is InputEventKey and event.pressed and event.keycode == KEY_S and event.is_command_or_control_pressed():
		_save()

## Shows the whole draft again.
func _show() -> void:
	_filling = true
	%Name.text = draft.name
	%Id.text = draft.id
	%Id.placeholder_text = CardFile.new_id(_folder(), draft.name) + " (made when saved)"
	if kind == "boss":
		%Life.value = draft.life
		%Distance.value = draft.race.distance
		%RaceSpeed.value = draft.race.speed
		%Acceleration.value = draft.race.acceleration
		_show_picture()
	_filling = false
	if SpellTree.get_at(draft, _chosen) == null or _chosen.size() != 2:
		_chosen = []
	%Spell.visible = not _chosen.is_empty()
	%NoSpell.visible = _chosen.is_empty()
	if _chosen:
		%Spell.open(SpellTree.get_at(draft, _chosen))
	_after()

## Asks the rules what they think of the draft; keeps it.
func _after() -> void:
	Settings.write_json(_draft_file(), {"draft": draft, "opened": _opened, "picture": _picture, "chosen": _chosen})
	_seen = Library.request({"do": "check", ("card" if kind == "boss" else "stage"): draft})
	if _seen.has("error"):
		_seen = {"problems": [{"path": [], "level": "error", "msg": str(_seen.error)}], "boxes": {}, "nodes": {}}
	%Undo.disabled = _undo.is_empty()
	%Redo.disabled = _redo.is_empty()
	_show_spells()
	_show_problems()
	if _chosen:
		var key := "%s.%d" % _chosen
		%Spell.show_seen(_seen.problems.filter(func(p: Dictionary) -> bool: return p.path.slice(0, 2) == _chosen).map(func(p: Dictionary) -> Dictionary:
			return {"path": p.path.slice(2), "level": p.level, "msg": p.msg}), _seen.boxes.get(key, []), _seen.nodes.get(key + ".desc", {}))

func _show_problems() -> void:
	for n in %Problems.get_children():
		n.queue_free()
	var missing := 0
	var wrong := 0
	for p: Dictionary in _seen.problems:
		if p.level == "error":
			wrong += 1
		elif p.level == "empty" and p.path != ["id"]:
			missing += 1
	%State.text = "%d mistakes" % wrong if wrong else "%d things missing" % missing if missing else "Complete"
	%State.add_theme_color_override("font_color", Color("ff7a6b") if wrong else Color("ffd34d") if missing else Color("6fd08c"))
	for p: Dictionary in _seen.problems.slice(0, 14):
		if p.path == ["id"] and p.level == "empty":
			continue
		var b := Button.new()
		b.theme_type_variation = "PlainButton"
		b.alignment = HORIZONTAL_ALIGNMENT_LEFT
		b.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		b.add_theme_font_size_override("font_size", 12)
		b.text = "• %s%s" % [_where(p.path), p.msg]
		b.add_theme_color_override("font_color", {"error": Color("ff9a8c"), "empty": Color("ffe08a"), "warn": Color("b9c2d8")}[p.level])
		b.pressed.connect(func() -> void:
			if p.path.size() > 1 and p.path[0] in LISTS:
				_choose(p.path.slice(0, 2)))
		%Problems.add_child(b)
	for key: String in _seen.nodes:
		if _seen.nodes[key].get("old", false):
			var l := Label.new()
			l.theme_type_variation = "Small"
			l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			l.text = "• %sits description was written for other nodes" % _where([key.get_slice(".", 0), int(key.get_slice(".", 1))])
			%Problems.add_child(l)

func _where(path: Array) -> String:
	if path.size() < 2 or not path[0] in LISTS:
		return ""
	var s: Variant = SpellTree.get_at(draft, path.slice(0, 2))
	return "%s: " % _title(s, path[1]) if s else ""

func _title(s: Dictionary, i: int) -> String:
	return s.name if s.name else "%s spell %d" % [s.kind.capitalize(), i + 1]

## ---- the spells
func _show_spells() -> void:
	for n in %Spells.get_children():
		%Spells.remove_child(n)
		n.queue_free()
	var bad := {}
	for p: Dictionary in _seen.problems:
		if p.path.size() > 1 and p.level != "warn":
			bad[str(p.path.slice(0, 2))] = true
	for role: String in ["value", "combat", "passing"] if kind == "boss" else []:
		for l: String in LISTS:
			for i in draft[l].size():
				if draft[l][i].get("role") == role:
					_spell_row(l, i, bad)
	for l: String in LISTS:
		for i in draft[l].size():
			if not draft[l][i].has("role"):
				_spell_row(l, i, bad)

func _spell_row(l: String, i: int, bad: Dictionary) -> void:
	var s: Dictionary = draft[l][i]
	var color: Color = SpellBoxes.COLORS[l]
	var row := HBoxContainer.new()
	var b := Button.new()
	b.text = _title(s, i) + ("  ⚠" if bad.has(str([l, i])) else "")
	b.tooltip_text = "%s spell" % l.capitalize()
	b.alignment = HORIZONTAL_ALIGNMENT_LEFT
	b.clip_text = true
	b.size_flags_horizontal = SIZE_EXPAND_FILL
	var look := SpellBoxes.frame(color)
	if _chosen == [l, i]:
		look.bg_color = Color(color, 0.42)
	for state in ["normal", "hover", "pressed"]:
		b.add_theme_stylebox_override(state, look)
	b.pressed.connect(_choose.bind([l, i]))
	row.add_child(b)
	if not s.has("role"):
		var x := Button.new()
		x.text = "✕"
		x.theme_type_variation = "PlainButton"
		x.tooltip_text = "Delete this spell (Undo brings it back)"
		x.pressed.connect(func() -> void: _change(func() -> void:
			draft[l].remove_at(i)
			_chosen = []))
		row.add_child(x)
	%Spells.add_child(row)

func _choose(path: Array) -> void:
	_chosen = path
	_show()

func _add(s: Dictionary) -> void:
	_change(func() -> void:
		draft[s.kind].append(s)
		_chosen = [s.kind, draft[s.kind].size() - 1])

func _pick_spell() -> void:
	%Pick.visible = true
	%PickSearch.text = ""
	%PickSearch.grab_focus()
	_list_spells()

## The spells of every card that a boss or a stage can have too.
func _list_spells() -> void:
	%PickList.clear()
	%PickText.show_boxes([])
	var q: String = %PickSearch.text.strip_edges().to_lower()
	for c: Dictionary in Library.list + Library.avatars:
		for box: Dictionary in c.boxes:
			if not box.kind in LISTS:
				continue
			var line := "%s: %s" % [c.name, box.name if box.get("name") else box.label]
			var words := (line + " " + str(box.get("written", "")) + " " + " ".join(box.lines.map(func(x: Dictionary) -> String: return str(x.t)))).to_lower()
			if q.is_empty() or words.contains(q):
				%PickList.add_item(line)
				%PickList.set_item_custom_fg_color(-1, SpellBoxes.COLORS[box.kind].lerp(Color.WHITE, 0.4))
				var nth: int = c.boxes.filter(func(b: Dictionary) -> bool: return b.kind == box.kind).find(box)
				%PickList.set_item_metadata(-1, [c.id, box, nth])

func _picked() -> void:
	if %PickList.get_selected_items().is_empty():
		return
	var x: Array = %PickList.get_item_metadata(%PickList.get_selected_items()[0])
	var file: Dictionary = Settings.read_json("res://cards/%s.json" % x[0])
	var s: Dictionary = file[x[1].kind][x[2]]
	for key in ["in", "role"]:
		s.erase(key)
	%Pick.visible = false
	_add(s)

## ---- the picture
func _show_picture() -> void:
	var file := _picture
	if file.is_empty() and draft.id:
		for ext in ["png", "webp", "jpg", "svg"]:
			if FileAccess.file_exists(PICTURES + draft.id + "." + ext):
				file = PICTURES + draft.id + "." + ext
	var image := Image.load_from_file(file) if file else null
	%Picture.texture = ImageTexture.create_from_image(image) if image else null
	%PictureText.text = "Copied into the game when you save" if _picture else "" if image else "No picture: a figure is shown"

## ---- files
func _new() -> void:
	_change(func() -> void:
		draft = _empty()
		_opened = ""
		_picture = ""
		_chosen = [])

func _open(id: Variant) -> void:
	if not id is String:
		return
	var file: Variant = Settings.read_json("res://%s/%s.json" % [_folder(), id])
	if not file is Dictionary:
		_say("Cannot read " + id)
		return
	_change(func() -> void:
		draft = _empty()
		for l: String in LISTS:
			draft[l] = []
		# the fields in the order of a file
		file.merge(draft)
		draft = file
		_opened = id
		_picture = ""
		_chosen = [])
	_say("Opened %s. Undo brings the last draft back." % draft.name)

## What is missing or wrong, "" = it can be played.
func _not_ready() -> String:
	var out := []
	for p: Dictionary in _seen.problems:
		if p.level != "warn" and p.path != ["id"] or p.path == ["id"] and p.level == "error":
			out.append(_where(p.path) + p.msg)
	return "; ".join(out.slice(0, 4))

func _save() -> void:
	var why := _not_ready()
	if why:
		_say("Not saved, it is not complete (the draft is kept here): " + why)
		return
	if draft.id and draft.id != _opened and draft.id in CardFile.ids(_folder()):
		%Sure.dialog_text = "There is already a file %s. Write over it?" % draft.id
		if not %Sure.confirmed.is_connected(_write):
			%Sure.confirmed.connect(_write)
		%Sure.popup_centered()
		return
	_write()

func _write() -> void:
	if not draft.id:
		draft.id = CardFile.new_id(_folder(), draft.name)
	var why := CardFile.save(_folder(), draft)
	if why:
		_say("Not saved: " + why)
		return
	var more := ""
	if _picture:
		DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(PICTURES))
		var to: String = PICTURES + draft.id + "." + _picture.get_extension().to_lower()
		var bad := DirAccess.copy_absolute(_picture, ProjectSettings.globalize_path(to))
		more = " The picture could not be copied: " + error_string(bad) if bad else " The picture shows in games after you were back in the Godot window once."
		_picture = "" if bad == OK else _picture
	_opened = draft.id
	Library.reload()
	_files()
	_show()
	_say("Saved: %s/%s.json. %s%s" % [_folder(), draft.id, "Use this id as Avatar in a battle (config/battles)." if kind == "boss" else "Use this id as Stage in a battle (config/battles).", more])

func _say(text: String) -> void:
	%Message.text = text

## A game against the draft, without saving it.
func _try() -> void:
	var why := _not_ready()
	if why:
		_say("It cannot be played yet: " + why)
		return
	var x := draft.duplicate(true)
	x.id = draft.id if draft.id else "0_draft" if kind == "boss" else "draft"
	Library.reload({("cards" if kind == "boss" else "stages"): [x]})
	if Library.problem:
		_say(Library.problem)
		return
	Settings.put("deck_mine", _decks[%Mine.selected].name)
	Settings.put("deck_foe", _decks[%Foe.selected].name)
	var theirs: Dictionary = _decks[%Foe.selected].duplicate(true)
	var stage := ""
	if kind == "boss":
		theirs.avatar = x.id
		stage = _others[%Other.selected - 1].id if %Other.selected > 0 else ""
	else:
		theirs.avatar = _others[%Other.selected].id
		stage = x.id
	GameScreen.next_replay = {}
	GameScreen.play_on = false
	GameScreen.next_options = {
		"seed": randi() % 1000000000,
		"decks": [_decks[%Mine.selected], theirs],
		"mode": "bot",
		"bots": [null, "greedy"],
		"names": [str(Settings.get_value("name")), x.name if kind == "boss" else _others[%Other.selected].name],
		"cfg": {"stops": [Settings.get_value("stops"), {}]},
		"date": Time.get_unix_time_from_system() * 1000,
		"maker": kind,
	}
	if stage:
		GameScreen.next_options.stage = stage
	get_tree().change_scene_to_file("res://scenes/game/game.tscn")
