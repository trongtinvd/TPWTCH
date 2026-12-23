class_name Maker
extends Control
## Makes a card (cards/<id>.json), a boss (an avatar, also a card file) or a stage (extra spells for the boss fought on it: stages/<id>.json). The draft is kept in
## user:// until it is saved, also between two starts. Only when the project runs from Godot: a finished game cannot write its files.

static var kind := "boss"  ## what to make: card, boss, stage

const LISTS := ["activate", "trigger", "passive"]
const PICTURES := "res://assets/styles/default/avatars/"
const MODELS := "res://assets/3dModels/cards/"
const DRAFT := "0_draft"  ## the id of a draft without one, in the library
const FRAMES := ["spell", "summonEnchantment", "summonUnit", "extraDeckUnit"]

var draft := {}
var _chosen := []  # the spell that is open: ["trigger", 0], ["defaultSpell"]
var _undo: Array[String] = []
var _redo: Array[String] = []
var _typed := 0
var _filling := false
var _opened := ""  # the id of the file the draft came from
var _picture := ""  # a picked file, copied when the draft is saved
var _seen := {}
var _decks: Array = []
var _others: Array = []  # the stages for a boss, the bosses for a stage
var _on_pick := Callable()  # what the list of the picker is for

func _ready() -> void:
	var boss := kind == "boss"
	%Exit.pressed.connect(func() -> void:
		Library.reload()
		get_tree().change_scene_to_file("res://scenes/menu/menu.tscn"))
	if not SpellTree.load_catalog():
		_say("The rules library is older than this project. Close Godot, run get-library.bat in the project folder, then open the project again.")
		%Columns.visible = false
		return
	%Title.text = {"card": "Card Builder", "boss": "Boss maker", "stage": "Stage maker"}[kind]
	%CardPart.visible = kind == "card"
	%CardMore.visible = kind == "card"
	%BossPart.visible = boss
	%NameLabel.text = "Name of the " + kind
	%OtherLabel.text = "Stage" if boss else "Boss"
	_decks = DeckStore.all()
	for box: OptionButton in [%Mine, %Foe]:
		for d: Dictionary in _decks:
			box.add_item(d.name)
		for i in _decks.size():
			if _decks[i].name == Settings.get_value("deck_mine" if box == %Mine else "deck_foe"):
				box.select(i)
	_others = Library.stages.filter(func(s: Dictionary) -> bool: return s.id != "draft") if boss else Library.avatars.filter(func(a: Dictionary) -> bool: return a.id != "0_draft")
	if kind == "card":
		_others = []
		%OtherLabel.text = "Against"
		%Other.add_item("The bot")
		%Other.add_item("Yourself")
		%Try.text = "Play with it in your hand"
		_card_part()
	elif boss:
		%Other.add_item("None")
	for x: Dictionary in _others:
		%Other.add_item(x.name)
	%Open.pressed.connect(_pick_file)
	%New.pressed.connect(_new)
	%Copy.pressed.connect(func() -> void: _change(func() -> void:
		draft.id = ""
		draft.name += " copy"
		_opened = ""))
	%Save.pressed.connect(_save)
	%Undo.pressed.connect(_step.bind(_undo, _redo))
	%Redo.pressed.connect(_step.bind(_redo, _undo))
	%Try.pressed.connect(_try)
	%ToTable.pressed.connect(_to_table)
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
		_show_picture()
		_after())
	if boss:
		%Files.title = "The picture of the boss"
		%Files.filters = PackedStringArray(["*.png,*.webp,*.jpg,*.svg"])
	var add: PopupMenu = %Add.get_popup()
	for t in ["Activate spell", "Trigger spell", "Passive spell", "Copy a spell of a card…"]:
		add.add_item(t)
	add.index_pressed.connect(func(i: int) -> void:
		if i < 3:
			_add(SpellTree.new_spell(LISTS[i], _frame()))
		else:
			_pick_spell())
	%PickSearch.text_changed.connect(func(_t: String) -> void: _list())
	%PickList.item_selected.connect(func(i: int) -> void: %PickText.show_boxes(%PickList.get_item_metadata(i)[1], [], "generated"))
	%PickList.item_activated.connect(func(_i: int) -> void: _picked())
	%PickAdd.pressed.connect(_picked)
	%PickCancel.pressed.connect(func() -> void: %Pick.visible = false)
	%Spell.before_change.connect(_remember)
	%Spell.changed.connect(_after)
	%Spell.card_wanted.connect(func(done: Callable) -> void: _pick("Choose a card", _all_cards, func(x: Array) -> void: done.call(x[0])))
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
	return "stages" if kind == "stage" else "cards"

## The frame of the card the spells are on; "" = a boss or a stage.
func _frame() -> String:
	return draft.frame if kind == "card" else ""

func _empty() -> Dictionary:
	return SpellTree.new_card() if kind == "card" else SpellTree.new_boss() if kind == "boss" else SpellTree.new_stage()

## ---- the part only a card has
func _card_part() -> void:
	for f: String in FRAMES:
		%Frame.add_item(SpellTree.catalog.frames[f].label)
	%Frame.item_selected.connect(func(i: int) -> void: _change(func() -> void:
		SpellTree.set_frame(draft, FRAMES[i])
		_chosen = []))
	for x: Array in [[%SpellHp, "spellHp"], [%SummonHp, "summonHp"], [%Power, "summonPower"]]:
		x[0].value_changed.connect(func(v: float) -> void: _put(x[1], int(v)))
	%Token.toggled.connect(func(on: bool) -> void: _put("token", on))
	%Capsule.toggled.connect(func(on: bool) -> void: _put("capsule", on))
	%PickModel.pressed.connect(func() -> void: %Files.popup_centered(Vector2i(800, 560)))
	%Files.title = "The model or picture of the card"
	%Files.filters = PackedStringArray(["*.glb,*.gltf,*.png,*.webp,*.jpg"])
	for x: Array in [[%Types, "types"], [%Packs, "packs"]]:
		var words := {}
		for c: Dictionary in Library.files():
			for w: String in c.get(x[1], []):
				words[w] = true
		x[0].used = words.keys()
		x[0].changed.connect(func(list: Array) -> void: _put(x[1], list))
	%Types.known = Library.known_types()

func _show_card_part() -> void:
	%Frame.select(FRAMES.find(draft.frame))
	%SpellHp.value = draft.spellHp
	%SummonHp.value = draft.summonHp
	%Power.value = draft.summonPower
	%Token.button_pressed = draft.token
	%Capsule.button_pressed = draft.get("capsule", false)
	%SummonHp.get_parent().visible = SpellTree.catalog.frames[draft.frame].summon
	%Power.get_parent().visible = SpellTree.catalog.frames[draft.frame].power
	%Token.visible = draft.frame in ["summonEnchantment", "summonUnit"]
	%Types.show_words(draft.types)
	%Packs.show_words(draft.packs)
	_show_picture()

## The card as the player will see it.
func _show_face() -> void:
	var f: Dictionary = SpellTree.catalog.frames[draft.frame]
	var speed: String = draft.defaultSpell.get("speed", "Slow")
	%CardFace.show_draft(_art_key(), draft.name if draft.name else "Name", Words.look({"frame": draft.frame, "speed": speed}),
		[draft.summonPower, draft.summonPower] if f.power else [], [draft.summonHp, draft.summonHp] if f.summon else [draft.spellHp, draft.spellHp],
		"" if f.summon else speed)

## The id whose art is shown: its own when it is in the game with it, else the draft's.
func _art_key() -> String:
	if _picture.is_empty() and draft.id and Library.arts.get(draft.id, "") == draft.art:
		return draft.id
	var art := _picture if _picture else str(draft.art)
	if Library.arts.get(DRAFT, "") != art:
		Library.arts[DRAFT] = art
		Pictures.forget(DRAFT)
	return DRAFT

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
	if kind == "card":
		_show_card_part()
	_filling = false
	if _chosen.is_empty() or _spell_of(_chosen) != _chosen or SpellTree.get_at(draft, _chosen) == null:
		_chosen = []
	%Spell.visible = not _chosen.is_empty()
	%NoSpell.visible = _chosen.is_empty()
	if _chosen:
		%Spell.open(SpellTree.get_at(draft, _chosen), _frame())
	_after()

## Asks the rules what they think of the draft; keeps it.
func _after() -> void:
	Settings.write_json(_draft_file(), {"draft": draft, "opened": _opened, "picture": _picture, "chosen": _chosen})
	_seen = Library.request({"do": "check", ("stage" if kind == "stage" else "card"): _file()})
	if _seen.has("error"):
		_seen = {"problems": [{"path": [], "level": "error", "msg": str(_seen.error)}], "boxes": {}, "nodes": {}}
	%Undo.disabled = _undo.is_empty()
	%Redo.disabled = _redo.is_empty()
	if kind == "card":
		_show_face()
	_show_spells()
	_show_problems()
	if _chosen:
		var key := ".".join(_chosen.map(str))
		var texts := {}
		for k: String in ["desc", "matDesc"]:
			if _seen.nodes.has(key + "." + k):
				texts[k] = _seen.nodes[key + "." + k]
		%Spell.show_seen(_seen.problems.filter(func(p: Dictionary) -> bool: return _spell_of(p.path) == _chosen).map(func(p: Dictionary) -> Dictionary:
			return {"path": p.path.slice(_chosen.size()), "level": p.level, "msg": p.msg}), _seen.boxes.get(key, []), texts)

## The draft as its file will be.
func _file() -> Dictionary:
	return SpellTree.as_file(draft) if kind == "card" else draft

## The place of the spell a path leads into: ["trigger", 0], ["defaultSpell"], [] = none.
static func _spell_of(path: Array) -> Array:
	if path and path[0] in ["defaultSpell", "summonRule"]:
		return path.slice(0, 1)
	return path.slice(0, 2) if path.size() > 1 and path[0] in LISTS else []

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
			if _spell_of(p.path):
				_choose(_spell_of(p.path)))
		%Problems.add_child(b)
	for key: String in _seen.nodes:
		if _seen.nodes[key].get("old", false):
			var l := Label.new()
			l.theme_type_variation = "Small"
			l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			l.text = "• %sits description was written for other nodes" % _where([key.get_slice(".", 0), int(key.get_slice(".", 1))] if key.get_slice_count(".") > 2 else [key.get_slice(".", 0)])
			%Problems.add_child(l)

func _where(path: Array) -> String:
	var at := _spell_of(path)
	var s: Variant = SpellTree.get_at(draft, at) if at else null
	return "%s: " % _title(s, at[1] if at.size() > 1 else 0) if s else ""

func _title(s: Dictionary, i: int) -> String:
	if s.kind == "default":
		return "What it does" if _frame() == "spell" else "How it is summoned"
	if s.kind == "rule":
		return "Summon rule"
	return s.name if s.name else "%s spell %d" % [s.kind.capitalize(), i + 1]

## ---- the spells
func _show_spells() -> void:
	for n in %Spells.get_children():
		%Spells.remove_child(n)
		n.queue_free()
	var bad := {}
	for p: Dictionary in _seen.problems:
		if p.level != "warn":
			bad[str(_spell_of(p.path))] = true
	if kind == "card":
		if draft.frame == "extraDeckUnit":
			_spell_row(["summonRule"], bad)
		_spell_row(["defaultSpell"], bad)
	for role: String in ["value", "combat", "passing"] if kind == "boss" else []:
		for l: String in LISTS:
			for i in draft[l].size():
				if draft[l][i].get("role") == role:
					_spell_row([l, i], bad)
	for l: String in LISTS:
		for i in draft[l].size():
			if not draft[l][i].has("role"):
				_spell_row([l, i], bad)

func _spell_row(at: Array, bad: Dictionary) -> void:
	var s: Dictionary = SpellTree.get_at(draft, at)
	var color: Color = SpellBoxes.COLORS["condition" if s.kind == "rule" else s.kind]
	var row := HBoxContainer.new()
	var b := Button.new()
	b.text = _title(s, at[1] if at.size() > 1 else 0) + ("  ⚠" if bad.has(str(at)) else "")
	b.tooltip_text = {"default": "Default spell: runs when the card resolves", "rule": "Its condition and materials"}.get(s.kind, s.kind.capitalize() + " spell")
	b.alignment = HORIZONTAL_ALIGNMENT_LEFT
	b.clip_text = true
	b.size_flags_horizontal = SIZE_EXPAND_FILL
	var look := SpellBoxes.frame(color)
	if _chosen == at:
		look.bg_color = Color(color, 0.42)
	for state in ["normal", "hover", "pressed"]:
		b.add_theme_stylebox_override(state, look)
	b.pressed.connect(_choose.bind(at))
	row.add_child(b)
	if at.size() > 1 and not s.has("role"):
		var x := Button.new()
		x.text = "✕"
		x.theme_type_variation = "PlainButton"
		x.tooltip_text = "Delete this spell (Undo brings it back)"
		x.pressed.connect(func() -> void: _change(func() -> void:
			draft[at[0]].remove_at(at[1])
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

## ---- the list to choose from: files to open, cards for a node, spells to copy
var _source := Callable()

## Shows a list: source() -> [[key, boxes, line, colour, more words to find it by]]; done(the chosen one)
func _pick(title: String, source: Callable, done: Callable) -> void:
	_source = source
	_on_pick = done
	%PickTitle.text = title
	%Pick.visible = true
	%PickSearch.text = ""
	%PickSearch.grab_focus()
	_list()

func _list() -> void:
	%PickList.clear()
	%PickText.show_boxes([])
	var q: String = %PickSearch.text.strip_edges().to_lower()
	for x: Array in _source.call():
		if q.is_empty() or (x[2] + " " + x[4]).to_lower().contains(q):
			%PickList.add_item(x[2])
			%PickList.set_item_custom_fg_color(-1, x[3])
			%PickList.set_item_metadata(-1, x)

func _picked() -> void:
	if %PickList.get_selected_items().is_empty():
		return
	%Pick.visible = false
	_on_pick.call(%PickList.get_item_metadata(%PickList.get_selected_items()[0]))

static func _boxes_text(boxes: Array) -> String:
	var out := ""
	for b: Dictionary in boxes:
		out += " " + str(b.get("name", "")) + " " + str(b.get("written", "")) + " " + " ".join(b.lines.map(func(x: Dictionary) -> String: return str(x.t)))
	return out

## Every card file, also tokens and capsules.
func _all_cards(characters := false) -> Array:
	var out := []
	for c: Dictionary in Library.files():
		if (c.frame == "character") != characters or c.id == DRAFT:
			continue
		var boxes: Array = Library.by_id.get(c.id, {}).get("boxes", [])
		for a: Dictionary in Library.avatars if characters else []:
			if a.id == c.id:
				boxes = a.boxes
		var what := " (token)" if c.get("token", false) else " (capsule)" if c.get("capsule", false) else ""
		out.append([c.id, boxes, c.name + what, Words.COLORS[Words.look({"frame": c.frame, "speed": c.get("defaultSpell", {}).get("speed", "")})].lerp(Color.WHITE, 0.4),
			c.id + " " + " ".join(c.get("types", [])) + _boxes_text(boxes)])
	out.sort_custom(func(a: Array, b: Array) -> bool: return a[2] < b[2])
	return out

func _pick_file() -> void:
	var source := func() -> Array: return Library.stages.map(func(x: Dictionary) -> Array: return [x.id, [], x.name, Color.WHITE, x.id])
	if kind != "stage":
		source = _all_cards.bind(kind == "boss")
	_pick("Open a " + kind, source, func(x: Array) -> void: _open(x[0]))

## The spells of every card, for a copy.
func _pick_spell() -> void:
	_pick("Copy a spell of a card", func() -> Array:
		var out := []
		for c: Dictionary in Library.list + Library.avatars:
			var count := {}
			for box: Dictionary in c.boxes:
				var nth: int = count.get(box.kind, 0)
				count[box.kind] = nth + 1
				if box.kind in LISTS:
					out.append([[c.id, box.kind, nth], [box], "%s: %s" % [c.name, box.name if box.get("name") else box.label],
						SpellBoxes.COLORS[box.kind].lerp(Color.WHITE, 0.4), _boxes_text([box])])
		return out,
	func(x: Array) -> void:
		var file: Dictionary = Settings.read_json("res://cards/%s.json" % x[0][0])
		var s: Dictionary = file[x[0][1]][x[0][2]]
		s.erase("role")
		if kind != "card":
			s.erase("in")
		elif not s.has("in"):
			s["in"] = SpellTree.new_spell(s.kind, _frame())["in"]
		_add(s))

## ---- the picture
func _show_picture() -> void:
	if kind == "card":
		%ModelText.text = "Copied into the game when you save" if _picture else str(draft.art).get_file() if draft.art else "No model yet"
		return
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
	_say("")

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
		if kind == "card":
			draft.merge(file, true)
		else:  # the fields in the order of a file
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
	if kind == "card" and _picture:
		draft.art = "%s%s.%s" % [MODELS.trim_prefix("res://"), draft.id, _picture.get_extension().to_lower()]
	var why := CardFile.save(_folder(), _file())
	if why:
		_say("Not saved: " + why)
		return
	var more := ""
	if _picture:
		var folder := MODELS if kind == "card" else PICTURES
		DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(folder))
		var to: String = folder + draft.id + "." + _picture.get_extension().to_lower()
		var bad := DirAccess.copy_absolute(_picture, ProjectSettings.globalize_path(to))
		more = " The file could not be copied: " + error_string(bad) if bad else ""
		_picture = "" if bad == OK else _picture
		Assets.look_again()
		Pictures.forget(draft.id)
	_opened = draft.id
	Library.reload()
	_show()
	_say("Saved: %s/%s.json. %s%s" % [_folder(), draft.id,
		{"card": "It is in the deck editor now.", "boss": "Use this id as Avatar in a battle (config/battles).", "stage": "Use this id as Stage in a battle (config/battles)."}[kind], more])

func _say(text: String) -> void:
	%Message.text = text

## The draft as a card or stage of the game, without saving it; {} = it cannot be (and why is said).
func _into_library() -> Dictionary:
	var x := draft.duplicate(true)
	x.id = draft.id if draft.id else "draft" if kind == "stage" else DRAFT
	if kind == "card":
		x = SpellTree.as_file(x)
		x.id = draft.id if draft.id else DRAFT
		if _picture:
			x.art = _picture
			Pictures.forget(x.id)
	Library.reload({_folder(): [x]})
	if Library.problem:
		_say(Library.problem)
		return {}
	return x

## The draft on the test table: any hand, board, life ..
func _to_table() -> void:
	var why := _not_ready()
	if why:
		_say("It cannot be played yet: " + why)
	elif not _into_library().is_empty():
		TestTable.from_maker = true
		get_tree().change_scene_to_file("res://scenes/table/test_table.tscn")

## A game against the draft, without saving it.
func _try() -> void:
	var why := _not_ready()
	if why:
		_say("It cannot be played yet: " + why)
		return
	if kind == "card" and (draft.get("capsule", false) or draft.token and draft.frame != "spell"):
		_say("A token or a capsule is never in a hand. A token can be put on the test table.")
		return
	var x := _into_library()
	if x.is_empty():
		return
	Settings.put("deck_mine", _decks[%Mine.selected].name)
	Settings.put("deck_foe", _decks[%Foe.selected].name)
	var mine: Dictionary = _decks[%Mine.selected].duplicate(true)
	var theirs: Dictionary = _decks[%Foe.selected].duplicate(true)
	var stage := ""
	if kind == "card":  # the first card of the deck, the others in any order
		for d: Dictionary in [mine, theirs]:
			d.cards.shuffle()
		var key := "extra" if draft.frame == "extraDeckUnit" else "cards"
		mine[key] = [x.id] + mine.get(key, []).filter(func(c: String) -> bool: return c != x.id).slice(0, 19 if key == "extra" else 99)
	elif kind == "boss":
		theirs.avatar = x.id
		stage = _others[%Other.selected - 1].id if %Other.selected > 0 else ""
	else:
		theirs.avatar = _others[%Other.selected].id
		stage = x.id
	var alone: bool = kind == "card" and %Other.selected == 1
	GameScreen.next_replay = {}
	GameScreen.play_on = false
	GameScreen.next_options = {
		"seed": randi() % 1000000000,
		"decks": [mine, theirs],
		"shuffle": kind != "card",
		"mode": "self" if alone else "bot",
		"bots": [null, null if alone else "greedy"],
		"names": [str(Settings.get_value("name")), {"card": "Player 2" if alone else "Bot", "boss": x.name}.get(kind, "") if kind != "stage" else _others[%Other.selected].name],
		"cfg": {"stops": [Settings.get_value("stops"), {}]},
		"date": Time.get_unix_time_from_system() * 1000,
		"maker": kind,
	}
	if stage:
		GameScreen.next_options.stage = stage
	get_tree().change_scene_to_file("res://scenes/game/game.tscn")
