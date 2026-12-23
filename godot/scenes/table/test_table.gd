class_name TestTable
extends Control
## Sets up a game the way you want it: which cards are in the hands, on the board and in the piles, life and action points, whose turn.
## Choose a place, then click cards; or drag them. Right click takes the last card of a place away. For testing cards; the replay of
## such a game works like any other.

static var from_maker := false  ## leave goes back to the maker

const FILE := "user://tables.json"  ## {name: table}; "" = the one on the screen
const PILES := {"hand": "Hand", "gy": "GY", "exile": "Exile"}

var table := {}
var _tables := {}
var _place := []  # the chosen place: ["hand", 0], ["board", "z0f0"]
var _decks: Array = []
var _cells := {}  # str(place) -> its cell, or the flow of a pile
var _filling := false
var _names := {}  # card id -> its file

func _ready() -> void:
	for c: Dictionary in Library.files():
		if c.frame != "character" and not c.get("capsule", false):
			_names[c.id] = c
	_decks = DeckStore.all()
	for p in 2:
		for d: Dictionary in _decks:
			_of("Deck", p).add_item(d.name)
		for a: Dictionary in Library.avatars:
			_of("Avatar", p).add_item(a.name)
		_of("Deck", p).item_selected.connect(func(i: int) -> void: _put("decks", p, _decks[i].name))
		_of("Avatar", p).item_selected.connect(func(i: int) -> void: _put("avatars", p, Library.avatars[i].id))
		_of("Life", p).value_changed.connect(func(x: float) -> void: _put("life", p, int(x)))
		_of("Ap", p).value_changed.connect(func(x: float) -> void: _put("ap", p, int(x)))
	for t in ["You begin", "Your foe begins"]:
		%First.add_item(t)
	for t in ["The bot", "Yourself", "Two bots"]:
		%Against.add_item(t)
	%Stage.add_item("No stage")
	for s: Dictionary in Library.stages:
		%Stage.add_item(s.name)
	%First.item_selected.connect(func(i: int) -> void: _put("first", -1, i))
	%Against.item_selected.connect(func(i: int) -> void: _put("against", -1, i))
	%Stage.item_selected.connect(func(i: int) -> void: _put("stage", -1, Library.stages[i - 1].id if i else ""))
	%Drawn.value_changed.connect(func(x: float) -> void: _put("drawn", -1, int(x)))
	%Search.text_changed.connect(func(_t: String) -> void: _pool())
	%Start.pressed.connect(_start)
	%Clear.pressed.connect(func() -> void:
		var keep := table
		table = _empty()
		for k in ["decks", "avatars", "against", "stage"]:
			table[k] = keep[k]
		_show())
	%Leave.pressed.connect(func() -> void: get_tree().change_scene_to_file("res://scenes/maker/maker.tscn" if from_maker else "res://scenes/menu/menu.tscn"))
	%SaveTable.pressed.connect(func() -> void:
		var title: String = %TableName.text.strip_edges()
		if title.is_empty():
			_say("Give the table a name first.")
			return
		_tables[title] = table.duplicate(true)
		_keep()
		_list_tables()
		_say("Saved: " + title))
	%DeleteTable.pressed.connect(func() -> void:
		_tables.erase(%TableName.text.strip_edges())
		_keep()
		_list_tables())
	%Tables.item_selected.connect(func(i: int) -> void:
		if i > 0:
			table = _whole(_tables[%Tables.get_item_text(i)].duplicate(true))
			%TableName.text = %Tables.get_item_text(i)
			_show()
		%Tables.select(0))
	_build()
	var kept: Variant = Settings.read_json(FILE)
	_tables = kept if kept is Dictionary else {}
	table = _whole(_tables.get("", {}))
	_place = ["hand", 0]
	_list_tables()
	_pool()
	_show()

func _of(what: String, p: int) -> Control:
	return get_node("%" + what + str(p + 1))

static func _empty() -> Dictionary:
	return {"hand": [[], []], "gy": [[], []], "exile": [[], []], "board": {}, "life": [20, 20], "ap": [3, 0], "first": 0, "against": 0, "stage": "",
		"drawn": 0, "decks": ["", ""], "avatars": ["", ""]}

## A saved table with every field, without cards that are no longer there.
func _whole(t: Dictionary) -> Dictionary:
	t.merge(_empty())
	for pile: String in PILES:
		for p in 2:
			t[pile][p] = t[pile][p].filter(func(id: String) -> bool: return _names.has(id))
	for key: String in t.board.keys():
		t.board[key] = t.board[key].filter(func(id: String) -> bool: return _names.has(id))
	return t

func _put(key: String, p: int, value: Variant) -> void:
	if _filling:
		return
	if p < 0:
		table[key] = value
	else:
		table[key][p] = value
	_keep()

func _keep() -> void:
	_tables[""] = table
	Settings.write_json(FILE, _tables)

func _say(text: String) -> void:
	%Message.text = text

func _list_tables() -> void:
	%Tables.clear()
	%Tables.add_item("Open a table…")
	for t: String in _tables:
		if t:
			%Tables.add_item(t)

# ---- the places

func _build() -> void:
	for p in [1, 0]:
		var rows: VBoxContainer = %Foe if p else %Mine
		var piles := HBoxContainer.new()
		piles.add_theme_constant_override("separation", 6)
		for pile: String in PILES:
			var box := PanelContainer.new()
			box.theme_type_variation = "Tile"
			box.size_flags_horizontal = SIZE_EXPAND_FILL
			box.size_flags_stretch_ratio = 2.0 if pile == "hand" else 1.0
			box.custom_minimum_size.y = 86
			var column := VBoxContainer.new()
			column.mouse_filter = MOUSE_FILTER_IGNORE
			box.add_child(column)
			var l := SpellBoxes._label(PILES[pile], "Small", 11)
			column.add_child(l)
			var flow := HFlowContainer.new()
			flow.mouse_filter = MOUSE_FILTER_IGNORE
			column.add_child(flow)
			var place := [pile, p]
			_cells[str(place)] = flow
			box.set_meta("place", place)
			box.gui_input.connect(func(e: InputEvent) -> void: _clicked(e, place))
			_takes(box, place)
			piles.add_child(box)
		var zones := GridContainer.new()
		zones.columns = 5
		for g in ["h_separation", "v_separation"]:
			zones.add_theme_constant_override(g, 5)
		for row: String in ["b", "f"] if p else ["f", "b"]:
			for column in 5:
				var place := ["board", "z%d%s%d" % [p, row, column]]
				var cell := DeckCell.new()
				cell.from = "table"
				cell.custom_minimum_size = Vector2(60, 72)
				cell.size_flags_horizontal = SIZE_EXPAND_FILL
				cell.clicked.connect(func(right: bool) -> void: _at(place, right))
				cell.set_drag_forwarding(func(_a: Vector2) -> Variant:
					if cell.id.is_empty():
						return null
					cell.set_drag_preview(DeckCell.preview(cell.id, cell.title, cell.color))
					return {"card": cell.id, "place": place, "at": 0},
					func(_a: Vector2, d: Variant) -> bool: return d is Dictionary and d.has("card"),
					func(_a: Vector2, d: Variant) -> void: _drop(place, d))
				cell.mouse_entered.connect(func() -> void: _hover(cell.id))
				zones.add_child(cell)
				_cells[str(place)] = cell
		for x: Control in [piles, zones] if p else [zones, piles]:
			rows.add_child(x)

func _takes(c: Control, place: Array) -> void:
	c.set_drag_forwarding(Callable(), func(_at_: Vector2, d: Variant) -> bool: return d is Dictionary and d.has("card"),
		func(_at_: Vector2, d: Variant) -> void: _drop(place, d))

func _drop(place: Array, d: Dictionary) -> void:
	if d.has("place"):
		var from := _cards(d.place)
		from.remove_at(d.at)
	_place = place
	_add(d.card)

func _clicked(e: InputEvent, place: Array) -> void:
	if e is InputEventMouseButton and e.pressed and e.button_index in [MOUSE_BUTTON_LEFT, MOUSE_BUTTON_RIGHT]:
		_at(place, e.button_index == MOUSE_BUTTON_RIGHT)

func _at(place: Array, right: bool) -> void:
	_place = place
	if right:
		_cards(place).pop_back()
	_show()

func _cards(place: Array) -> Array:
	if place[0] == "board":
		if not table.board.has(place[1]):
			table.board[place[1]] = []
		return table.board[place[1]]
	return table[place[0]][place[1]]

func _add(id: String) -> void:
	_cards(_place).append(id)
	_say("")
	_show()

func _hover(id: String) -> void:
	%Inspector.show_thing({"card": id} if Library.by_id.has(id) else null)

func _color(id: String) -> Color:
	var c: Dictionary = _names[id]
	return Words.COLORS[Words.look({"frame": c.frame, "speed": c.get("defaultSpell", {}).get("speed", "")})]

func _show() -> void:
	_filling = true
	for key: String in _cells:
		var place: Array = str_to_var(key)
		var ids: Array = table.board.get(place[1], []) if place[0] == "board" else _cards(place)
		var chosen: bool = place == _place
		if place[0] == "board":
			var cell: DeckCell = _cells[key]
			cell.picked = chosen
			cell.sub = "+%d beneath" % (ids.size() - 1) if ids.size() > 1 else ""
			cell.tooltip_text = ", beneath it ".join([_names[ids[0]].name, ", ".join(ids.slice(1).map(func(x: String) -> String: return _names[x].name))]) if ids.size() > 1 else \
				"Front row" if place[1][2] == "f" and ids.is_empty() else "Back row" if ids.is_empty() else ""
			cell.show_card(ids[0] if ids else "", _names[ids[0]].name if ids else "", _color(ids[0]) if ids else Color.GRAY)
			continue
		var flow: HFlowContainer = _cells[key]
		var head: Label = flow.get_parent().get_child(0)
		head.text = ("▶ " if chosen else "") + str(PILES[place[0]])
		head.modulate = Color("ffd34d") if chosen else Color.WHITE
		for n in flow.get_children():
			n.queue_free()
		for i in ids.size():
			var c := DeckCell.new()
			c.from = "table"
			c.custom_minimum_size = Vector2(46, 54)
			c.show_card(ids[i], _names[ids[i]].name, _color(ids[i]))
			c.mouse_entered.connect(func() -> void: _hover(c.id))
			c.clicked.connect(func(right: bool) -> void:
				_place = place
				if right:
					ids.remove_at(i)
				_show())
			c.set_drag_forwarding(func(_a: Vector2) -> Variant:
				c.set_drag_preview(DeckCell.preview(c.id, c.title, c.color))
				return {"card": c.id, "place": place, "at": i},
				func(_a: Vector2, d: Variant) -> bool: return d is Dictionary and d.has("card"),
				func(_a: Vector2, d: Variant) -> void: _drop(place, d))
			flow.add_child(c)
	for p in 2:
		_of("Life", p).value = table.life[p]
		_of("Ap", p).value = table.ap[p]
		for i in _decks.size():
			if _decks[i].name == table.decks[p]:
				_of("Deck", p).select(i)
		for i in Library.avatars.size():
			if Library.avatars[i].id == table.avatars[p]:
				_of("Avatar", p).select(i)
	%First.select(table.first)
	%Against.select(table.against)
	%Drawn.value = table.drawn
	for i in Library.stages.size():
		if Library.stages[i].id == table.stage:
			%Stage.select(i + 1)
	%PlaceText.text = "Cards go to: " + _place_name(_place)
	_filling = false
	_keep()

static func _place_name(place: Array) -> String:
	if place[0] == "board":
		return "%s %s row, column %d (the first card is the main summon, the others lie beneath it)" % ["your foe’s" if place[1][1] == "1" else "your",
			"front" if place[1][2] == "f" else "back", int(place[1][3]) + 1]
	return ("your foe’s " if place[1] else "your ") + str(PILES[place[0]])

# ---- the cards

func _pool() -> void:
	for n in %Pool.get_children():
		n.queue_free()
	var q: String = %Search.text.strip_edges().to_lower()
	var list := _names.values()
	list.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return a.name < b.name)
	for c: Dictionary in list:
		var text := str(Library.by_id.get(c.id, {}).get("text", ""))
		if not q.is_empty() and not (c.name + " " + text + " " + " ".join(c.get("types", []))).to_lower().contains(q):
			continue
		var row := CardRow.new()
		row.show_card(c.id, c.name, _color(c.id))
		row.sub = _kind(c)
		row.pressed.connect(func() -> void: _add(c.id))
		row.mouse_entered.connect(func() -> void: _hover(c.id))
		row.set_drag_forwarding(func(_a: Vector2) -> Variant:
			row.set_drag_preview(DeckCell.preview(c.id, c.name, _color(c.id)))
			return {"card": c.id}, Callable(), Callable())
		%Pool.add_child(row)

static func _kind(c: Dictionary) -> String:
	return {"spell": "Spell", "summonUnit": "Unit", "summonEnchantment": "Enchantment", "extraDeckUnit": "Extra deck unit"}[c.frame] + (" · token" if c.get("token", false) else "")

# ---- the game

func _start() -> void:
	var decks := []
	for p in 2:
		var d: Dictionary = _decks[_of("Deck", p).selected].duplicate(true)
		d.avatar = Library.avatars[_of("Avatar", p).selected].id
		decks.append(d)
	var board := []
	for key: String in table.board:
		if table.board[key]:
			board.append({"zone": key, "cards": table.board[key]})
	var player := str(Settings.get_value("name"))
	var options := {
		"seed": randi() % 1000000000,
		"decks": decks,
		"mode": ["bot", "self", "botbot"][table.against],
		"bots": [[null, "greedy"], [null, null], ["greedy", "greedy"]][table.against],
		"names": [["%s" % player, "Bot"], [player, "Player 2"], ["Bot 1", "Bot 2"]][table.against],
		"cfg": {"stops": [Settings.get_value("stops"), {}], "hand": table.drawn},
		"setup": {"hand": table.hand, "gy": table.gy, "exile": table.exile, "board": board, "life": table.life, "ap": table.ap, "first": table.first},
		"date": Time.get_unix_time_from_system() * 1000,
		"table": true,
	}
	if table.stage:
		options.stage = table.stage
	var got := Library.request({"do": "new", "game": options})  # does it work?
	if got.has("error"):
		_say(str(got.error))
		return
	Library.request({"do": "close", "game": got.game})
	GameScreen.next_replay = {}
	GameScreen.play_on = false
	GameScreen.next_options = options
	get_tree().change_scene_to_file("res://scenes/game/game.tscn")
