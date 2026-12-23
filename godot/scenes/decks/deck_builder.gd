extends Control
## The deck editor: the inspector, the deck grid with the extra deck and the avatars, the list of cards. Click a card of the list to add
## it, right click to remove it (on a phone: double tap); drag to insert or to put in order.

const ROWS := 9
const EXTRA := 20
const MOST := 100
const TYPES := {"All types": "", "Units": "creature", "Extra deck units": "extra", "Enchantments": "enchantment", "Quick spells": "Quick", "Slow spells": "Slow"}

var deck := {"name": "", "cards": [], "extra": [], "avatar": "92_prisoner"}
var decks: Array = []

var _loaded := ""  # the player's own deck that is open; "" = a new or a built-in one
var _saved := ""
var _selected := ""
var _rows := {}

func _ready() -> void:
	for t: String in TYPES:
		%Type.add_item(t)
	for t in ["In deck or not", "Not in deck", "In deck"]:
		%In.add_item(t)
	%Pack.add_item("All packs")
	var packs := {}
	for c: Dictionary in Library.list:
		for p: String in c.packs:
			packs[p] = true
	var names := packs.keys()
	names.sort()
	for p: String in names:
		%Pack.add_item(p)
	%Pack.add_item("No pack")
	for t in ["Sort: best match", "Sort: by pack", "Sort: by power", "Sort: by HP"]:
		%Sort.add_item(t)
	%Search.text_changed.connect(func(_t: String) -> void: _pool())
	for b: OptionButton in [%Type, %In, %Pack, %Sort]:
		b.item_selected.connect(func(_i: int) -> void: _pool())
	%DeckList.item_selected.connect(func(i: int) -> void: _discard("This deck has unsaved changes. Discard them?", func() -> void: _open(i), func() -> void: _list()))
	%DeckName.text_changed.connect(func(t: String) -> void:
		deck.name = t
		_top())
	%Save.pressed.connect(_save)
	%Delete.pressed.connect(_delete)
	%IntoGame.visible = OS.has_feature("editor")  # for the maker of the game
	%IntoGame.pressed.connect(_into_game)
	%Leave.pressed.connect(func() -> void: _discard("Leave the deck editor? Unsaved changes will be lost.", func() -> void: get_tree().change_scene_to_file("res://scenes/menu/menu.tscn"), Callable()))
	%Inspector.get_node("%Close").visible = false
	resized.connect(_arrange)
	_arrange()
	_list()
	var last := str(Settings.get_value("deck_open"))
	for i in decks.size():
		if decks[i].name == last:
			_open(i)
			return
	_open(0)

func _arrange() -> void:
	var tall := size.x < size.y
	%Columns.vertical = tall
	%Columns.move_child(%Center, 0 if tall else 1)
	%Left.custom_minimum_size = Vector2(0, size.y * 0.2) if tall else Vector2(clampf(size.x * 0.21, 200, 260), 0)
	%Right.custom_minimum_size = Vector2(0, size.y * 0.3) if tall else Vector2(clampf(size.x * 0.27, 240, 340), 0)
	%Center.custom_minimum_size.y = size.y * 0.44 if tall else 0.0
	%Inspector.highest = size.y * 0.2 if tall else size.y - 20
	if not is_node_ready() or decks.is_empty():
		return
	_grids()

func _snap() -> String:
	return JSON.stringify([deck.name.strip_edges(), deck.cards, deck.extra, deck.avatar])

func _discard(question: String, yes: Callable, no: Callable) -> void:
	if _snap() == _saved:
		yes.call()
		return
	var d := ConfirmationDialog.new()
	d.title = ""
	d.dialog_text = question
	d.ok_button_text = "Discard"
	d.confirmed.connect(yes)
	if no.is_valid():
		d.canceled.connect(no)
	add_child(d)
	d.popup_centered()

func _list() -> void:
	decks = DeckStore.all()
	%DeckList.clear()
	var open := decks.size()
	for i in decks.size():
		var d: Dictionary = decks[i]
		%DeckList.add_item("%s%s · %d" % [d.name, " (default)" if d.get("builtin") else "", d.cards.size()])
		if d.name == deck.name:
			open = i
	%DeckList.add_item("+ New deck")
	%DeckList.select(open)

func _open(i: int) -> void:
	if i >= decks.size():
		var n := "New deck"
		var k := 2
		while decks.any(func(d: Dictionary) -> bool: return d.name == n):
			n = "New deck %d" % k
			k += 1
		deck = {"name": n, "cards": [], "extra": [], "avatar": "92_prisoner"}
		_loaded = ""
	else:
		deck = decks[i].duplicate(true)
		_loaded = "" if deck.get("builtin", false) else str(deck.name)
		deck.erase("builtin")
		if not deck.get("avatar"):
			deck.avatar = "92_prisoner"
		Settings.put("deck_open", deck.name)
	_saved = _snap()
	%DeckName.text = deck.name
	%DeckList.select(i)
	_selected = str(deck.cards[0]) if deck.cards else ""
	_changed()

func _changed() -> void:
	_grids()
	_pool()
	_show_card(_selected)
	_top()

# ---- the grids

func _grids() -> void:
	var n: int = deck.cards.size()
	var columns := clampi(ceili(minf(n + 1, MOST) / ROWS), 10, 20)
	%Main.columns = columns
	_grid(%Main, "main", deck.cards, mini(ROWS * columns, maxi(MOST, n)))
	_grid(%Extra, "extra", deck.extra, EXTRA)
	for c in %Avatars.get_children():
		c.queue_free()
	var own: Dictionary = {}
	for a: Dictionary in Library.avatars:
		if a.id == deck.avatar:
			own = a
	for a: Dictionary in ([own] if own else []) + Library.avatars:
		var c := _cell(%Avatars, "avatars")
		c.first = %Avatars.get_child_count() - _dying(%Avatars) == 1
		c.picked = a.id == deck.avatar and not c.first
		c.sub = "Life %s" % a.life
		c.show_card(a.id, a.name, Color("c9a54a"))
		if not c.first:
			c.clicked.connect(func(_right: bool) -> void:
				deck.avatar = a.id
				_selected = a.id
				_changed())

func _dying(box: Node) -> int:
	return box.get_children().filter(func(c: Node) -> bool: return c.is_queued_for_deletion()).size()

func _cell(to: Container, from: String) -> DeckCell:
	var c := DeckCell.new()
	c.from = from
	c.size_flags_horizontal = SIZE_EXPAND_FILL
	c.size_flags_vertical = SIZE_EXPAND_FILL
	to.add_child(c)
	c.mouse_entered.connect(func() -> void:
		if c.id:
			_show_card(c.id))
	c.mouse_exited.connect(func() -> void: _show_card(_selected))
	return c

func _grid(to: GridContainer, from: String, cards: Array, places: int) -> void:
	while to.get_child_count() > places:
		var last := to.get_child(-1)
		to.remove_child(last)
		last.queue_free()
	while to.get_child_count() < places:
		var c := _cell(to, from)
		c.clicked.connect(func(right: bool) -> void:
			if c.id == "":
				return
			if right:
				_remove(c.id)
			else:
				_selected = c.id
				_show_card(c.id))
		c.dropped.connect(func(data: Dictionary) -> void: _drop(data, from, c.get_index()))
	for i in places:
		var c: DeckCell = to.get_child(i)
		var id: String = cards[i] if i < cards.size() else ""
		c.number = str(i + 1) if id and from == "main" else ""
		var known: Dictionary = Library.by_id.get(id, {})
		c.show_card(id, str(known.get("name", "")), Words.COLORS[Words.look({"frame": known.get("frame", ""), "speed": known.get("timing")})])

func _drop(data: Dictionary, to: String, at: int) -> void:
	var id: String = data.card
	var list: Array = deck.extra if Library.by_id[id].extra else deck.cards
	if data.from == "list":
		if id in list or (to == "extra") != Library.by_id[id].extra:
			return
		list.insert(mini(at, list.size()), id)
		_selected = id
	elif data.from == to:
		list.erase(id)
		list.insert(mini(at, list.size()), id)
	_changed()

func _add(id: String) -> void:
	var list: Array = deck.extra if Library.by_id[id].extra else deck.cards
	if not id in list and list.size() < (EXTRA if Library.by_id[id].extra else MOST):
		list.append(id)
		_changed()

func _remove(id: String) -> void:
	deck.cards.erase(id)
	deck.extra.erase(id)
	_changed()

# ---- the list of cards

## How well a name fits the words typed: 0 = exactly, more = worse, -1 = not at all.
func _fit(c: Dictionary, words: String) -> int:
	var n: String = c.name.to_lower()
	if n == words:
		return 0
	if n.begins_with(words):
		return 1
	if n.contains(words):
		return 2
	if words.is_subsequence_of(n):
		return 3
	return 4 if c.text.to_lower().contains(words) else -1

func _pool() -> void:
	var words: String = %Search.text.strip_edges().to_lower()
	var type: String = TYPES.values()[%Type.selected]
	var pack: String = "" if %Pack.selected == 0 else %Pack.get_item_text(%Pack.selected)
	var list: Array = Library.list.filter(func(c: Dictionary) -> bool:
		if type == "extra" and not c.extra or type in ["Quick", "Slow"] and (c.type != "spell" or c.timing != type) or type in ["creature", "enchantment"] and (c.type != type or c.extra):
			return false
		if pack == "No pack" and c.packs or pack and pack != "No pack" and not pack in c.packs:
			return false
		var inside: bool = c.id in deck.cards or c.id in deck.extra
		if %In.selected == 1 and inside or %In.selected == 2 and not inside:
			return false
		return words == "" or _fit(c, words) >= 0)
	match %Sort.selected:
		0:
			if words:
				list.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return [_fit(a, words), a.name] < [_fit(b, words), b.name])
			else:
				list.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return a.name < b.name)
		1: list.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return [a.packs.is_empty(), a.packs, a.name] < [b.packs.is_empty(), b.packs, b.name])
		2: list.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return [-int(a.get("atk", -1)), a.name] < [-int(b.get("atk", -1)), b.name])
		3: list.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return [-int(a.hp), a.name] < [-int(b.hp), b.name])
	for r: Control in _rows.values():
		r.visible = false
	for i in list.size():
		var c: Dictionary = list[i]
		if not _rows.has(c.id):
			_rows[c.id] = _row(c)
		var row: CardRow = _rows[c.id]
		%Pool.move_child(row, i)
		row.visible = true
		row.modulate.a = 0.45 if c.id in deck.cards or c.id in deck.extra else 1.0

func _row(c: Dictionary) -> CardRow:
	var row := CardRow.new()
	row.show_card(c.id, c.name, Words.COLORS[Words.look({"frame": c.frame, "speed": c.timing})])
	var kind: String = {"creature": "Unit", "enchantment": "Enchantment"}.get(c.type, "Spell")
	row.sub = kind + (" · Power %s · HP %s" % [c.atk, c.hp] if c.has("atk") else " · HP %s" % c.hp if c.type != "spell" else " · %s · HP %s" % [c.timing, c.hp]) + (" · " + ", ".join(c.packs) if c.packs else "")
	row.tint = Color(0.5, 0.5, 0.5, 0.14)
	%Pool.add_child(row)
	row.pressed.connect(func() -> void:
		_selected = c.id
		_add(c.id)
		_show_card(c.id))
	row.gui_input.connect(func(e: InputEvent) -> void:
		if e is InputEventMouseButton and e.pressed and (e.button_index == MOUSE_BUTTON_RIGHT or e.double_click and DisplayServer.is_touchscreen_available()):
			_remove(c.id))
	row.mouse_entered.connect(func() -> void: _show_card(c.id))
	row.mouse_exited.connect(func() -> void: _show_card(_selected))
	row.set_drag_forwarding(func(_at: Vector2) -> Variant:
		if DisplayServer.is_touchscreen_available():
			return null
		row.set_drag_preview(DeckCell.preview(c.id, c.name, row.color))
		return {"card": c.id, "from": "list", "at": -1}, Callable(), Callable())
	return row

func _show_card(id: String) -> void:
	%Inspector.show_thing({"card": id} if id else null)

# ---- saving

func _problem() -> String:
	var n: String = deck.name.strip_edges()
	if _snap() == _saved:
		return "Nothing to save"
	if n == "":
		return "Give the deck a name"
	if DeckStore.is_builtin(n):
		return "A default deck can't be changed: save it under a new name"
	if n != _loaded and decks.any(func(d: Dictionary) -> bool: return d.name == n):
		return "Another deck has this name"
	return str(Library.request({"do": "deck", "deck": deck}).problem)

func _top() -> void:
	var p := _problem()
	%Save.disabled = p != ""
	%Delete.disabled = _loaded == ""
	var warning := str(Library.request({"do": "deck", "deck": deck}).warning)
	%Problem.text = p if p and p != "Nothing to save" else warning

func _save() -> void:
	deck.name = deck.name.strip_edges()
	DeckStore.save(deck.duplicate(true))
	_loaded = deck.name
	_saved = _snap()
	Settings.put("deck_open", deck.name)
	_list()
	_top()

## Writes the deck into config/decks.json: a built-in deck, which a Battle can name.
func _into_game() -> void:
	var n: String = deck.name.strip_edges()
	if n == "" or n == Library.full_pool.name:
		%Problem.text = "Give the deck a name of its own first"
		return
	deck.name = n
	var file: Variant = Settings.read_json(DeckStore.PRESETS)
	var list: Array = file.decks if file is Dictionary else []
	list = list.filter(func(d: Dictionary) -> bool: return d.name != n)
	list.append(deck.duplicate(true))
	Settings.write_json(DeckStore.PRESETS, {"decks": list}, "  ")
	_saved = _snap()
	_loaded = ""
	_list()
	_top()
	%Problem.text = "\"%s\" is a built-in deck now (config/decks.json)" % n

func _delete() -> void:
	var d := ConfirmationDialog.new()
	d.title = ""
	d.dialog_text = "Delete the deck \"%s\"? This cannot be undone." % _loaded
	d.ok_button_text = "Delete"
	d.confirmed.connect(func() -> void:
		DeckStore.remove(_loaded)
		deck.name = ""
		_list()
		_open(0))
	add_child(d)
	d.popup_centered()
