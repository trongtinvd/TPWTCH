class_name SpellEditor
extends BoxContainer
## One spell as a tree of nodes, one node on a line, read top to bottom (section 3 and 4 of the browser's Card Builder). Click a slot, or a
## node to replace it, then a node of the list; or drag a node from the list onto a slot. Ctrl+C, Ctrl+V and Delete work on the chosen
## place.

signal before_change(typing: bool)  ## the spell is about to change (undo); typing: letter by letter
signal changed
signal card_wanted(done: Callable)  ## a node names a card: done(card id) when it is chosen

const COLORS := {"summon": Color("c9a54a"), "effect": Color("d4524f"), "passive": Color("3fa66a"), "event": Color("d98a2b"), "function": Color("8e5bd0"),
	"set": Color("3f7fd8"), "value": Color("5b9be8"), "math": Color("3aa7b8"), "meta": Color("8f9cc8"), "bad": Color("ff5a4d")}
const CHOSEN := Color("3fe07a")
const WRONG := Color("ff5a4d")

const PILES := ["hand", "deck", "gy", "exile", "extra"]
const TEXTS := {"desc": "Text", "matDesc": "Text2"}  ## the texts of a spell -> their boxes; a summon rule has two

var spell := {}
var frame := ""  ## the frame of its card, "" = a boss or a stage
var locked := ""  ## the node its effect must start with
var slot := {}  ## the place the next node goes to: {path, type, append}

var _chips := []  # [the control of a place, its path, is it the slot that adds a line?, category]
var _nodes := {}  # id -> its button in the list
var _heads := {}
var _folded := {}
var _seen := {}  # what the rules said of the spell last: {problems, boxes, nodes: {desc: ..}}
var _filling := false

func _ready() -> void:
	if not SpellTree.load_catalog():
		return
	for cat: Dictionary in SpellTree.catalog.cats:
		var head := Button.new()
		head.theme_type_variation = "PlainButton"
		head.alignment = HORIZONTAL_ALIGNMENT_LEFT
		head.tooltip_text = cat.doc
		head.add_theme_color_override("font_color", COLORS[cat.id])
		var flow := HFlowContainer.new()
		flow.add_theme_constant_override("h_separation", 4)
		flow.add_theme_constant_override("v_separation", 4)
		%Nodes.add_child(head)
		%Nodes.add_child(flow)
		_heads[cat.id] = [head, flow, cat.label]
		head.pressed.connect(func() -> void:
			if not _folded.erase(cat.id):
				_folded[cat.id] = true
			_filter())
	for n: Dictionary in SpellTree.catalog.nodes:
		if n.get("missing", false):
			continue
		var b := _chip(n.label, COLORS[n.cat])
		b.tooltip_text = SpellTree.about(n)
		b.pressed.connect(insert.bind(n.id))
		b.set_drag_forwarding(func(_at: Vector2) -> Variant:
			b.set_drag_preview(_chip(n.label, COLORS[n.cat]))
			return {"node": n.id}, Callable(), Callable())
		_heads[n.cat][1].add_child(b)
		_nodes[n.id] = b
	%Search.text_changed.connect(func(_t: String) -> void: _filter())
	%Fit.toggled.connect(func(_on: bool) -> void: _filter())
	%Name.text_changed.connect(func(t: String) -> void: _put("name", t))
	%Speed.item_selected.connect(func(i: int) -> void: _put("speed", %Speed.get_item_text(i)))
	%Hp.value_changed.connect(func(x: float) -> void: _put("hp", int(x)))
	%Once.toggled.connect(func(on: bool) -> void: _put("oncePerTurn", on))
	%May.toggled.connect(func(on: bool) -> void: _put("may", on))
	%OneOrMore.toggled.connect(func(on: bool) -> void: _put("oneOrMore", on if on else null))
	%AsTrigger.toggled.connect(func(on: bool) -> void:
		if not _filling:
			_change(func() -> void:
				if on:
					spell.when = null
				else:
					spell.erase("when")
					spell.erase("oneOrMore"))
			open(spell, frame))
	for key: String in TEXTS:
		var box: TextEdit = get_node("%" + TEXTS[key])
		box.focus_exited.connect(func() -> void: describe(box.text, false, key))
	%StillRight.pressed.connect(func() -> void:
		for key: String in TEXTS:
			if _seen.nodes.get(key, {}).get("old", false):
				describe(get_node("%" + TEXTS[key]).text, true, key))
	resized.connect(func() -> void: vertical = size.x < 560)

## Opens a spell; it is changed in place. of_frame: the frame of its card, "" = a boss or a stage
func open(s: Dictionary, of_frame := "") -> void:
	_filling = true
	spell = s
	frame = of_frame
	var kind: String = s.kind
	locked = SpellTree.locked(frame) if kind == "default" else ""
	if locked and (s.effect.is_empty() or s.effect[0] is not Array or s.effect[0][0] != locked):
		locked = ""  # it asks something first: then(.., summonUnit ..)
	%Kind.text = "Summon rule" if kind == "rule" else kind.capitalize() + " spell"
	%Kind.add_theme_color_override("font_color", SpellBoxes.COLORS["condition" if kind == "rule" else kind])
	%Name.text = str(s.get("name", ""))
	%Name.visible = not kind in ["rule", "default"]
	%SpeedRow.visible = s.has("speed")
	%Speed.clear()
	%Speed.add_item("Slow")
	%Speed.add_item("Quick" if kind == "default" else "Fast")
	%Speed.select(0 if s.get("speed", "Slow") == "Slow" else 1)
	%AsTrigger.visible = kind == "default"
	%AsTrigger.set_pressed_no_signal(s.has("when"))
	_places()
	%HpRow.visible = kind in ["activate", "trigger"]
	%Hp.set_value_no_signal(s.get("hp", 0))
	%Once.visible = kind in ["activate", "trigger"]
	%Once.set_pressed_no_signal(s.get("oncePerTurn", false))
	%May.visible = kind == "trigger"
	%May.set_pressed_no_signal(s.get("may", true))
	%OneOrMore.visible = s.has("when")
	%OneOrMore.set_pressed_no_signal(s.get("oneOrMore", false))
	for key: String in TEXTS:
		get_node("%" + TEXTS[key]).text = str(s[key].text) if s.get(key) else ""
	%TextLabel.text = "Description of the condition" if kind == "rule" else "Description"
	%Text2.visible = kind == "rule"
	%Text2Label.visible = kind == "rule"
	_filling = false
	slot = {"path": ["when"], "type": "event", "append": false} if s.has("when") and s.when == null else _next_line()
	rebuild()

## Where it works: some of the places for the spells of a card, some of the piles its card is cast from for a default spell.
func _places() -> void:
	for n in %Places.get_children():
		n.queue_free()
	var is_default: bool = spell.kind == "default"
	%PlacesRow.visible = frame != "" and spell.kind != "rule"
	%PlacesLabel.text = "Cast from" if is_default else "Works in"
	if not %PlacesRow.visible:
		return
	var now: Array = spell.get("in", ["hand"])
	for z: String in PILES if is_default else SpellTree.PLACES:
		if z == "extra" and is_default and frame != "extraDeckUnit":
			continue
		var b := CheckBox.new()
		b.text = {"gy": "GY", "extra": "extra deck", "support": "beneath a summon"}.get(z, z)
		b.button_pressed = z in now
		b.toggled.connect(func(on: bool) -> void:
			var next: Array = SpellTree.PLACES.filter(func(x: String) -> bool: return on if x == z else x in spell.get("in", ["hand"]))
			_put("in", null if is_default and next == ["hand"] else next))
		%Places.add_child(b)

## What the rules say of the spell now. problems: [{path in the spell, level, msg}], about_text: {desc: {of, caps?, old}, matDesc?}
func show_seen(problems: Array, boxes: Array, about_text: Dictionary) -> void:
	_seen = {"problems": problems, "nodes": about_text}
	%Read.show_boxes(boxes, [], "generated")
	%Outdated.visible = about_text.values().any(func(x: Dictionary) -> bool: return x.get("old", false))
	%Text.placeholder_text = "What the spell does, in your words (optional). Empty: the text below is shown."
	_mark()

func _put(key: String, value: Variant) -> void:
	if _filling:
		return
	before_change.emit(true)
	if value == null:
		spell.erase(key)
	else:
		spell[key] = value
	changed.emit()

## Writes the player's text of the spell. again: it fits the nodes as they are now
func describe(text: String, again := false, key := "desc") -> void:
	text = text.strip_edges()
	var old: String = str(spell[key].text) if spell.get(key) else ""
	if spell.is_empty() or text == old and not again:
		return
	before_change.emit(false)
	if text:
		spell[key] = {"text": text, "of": _seen.nodes[key].of}
		if _seen.nodes[key].has("caps"):
			spell[key].caps = _seen.nodes[key].caps
	else:
		spell.erase(key)
	changed.emit()

func _change(what: Callable) -> void:
	before_change.emit(false)
	what.call()
	rebuild()
	changed.emit()

## ---- the tree
func rebuild() -> void:
	_chips.clear()
	for n in %Code.get_children():
		%Code.remove_child(n)
		n.queue_free()
	for p: Array in SpellTree.parts(spell):
		var l := Label.new()
		l.text = p[0] + ":"
		l.theme_type_variation = "Bold"
		%Code.add_child(l)
		if SpellTree.NAMED.has(p[1]):
			_named(p[1], p[2])
		elif p[3]:
			_list(spell[p[1]], [p[1]], p[2])
		else:
			_tree(spell.get(p[1]), [p[1]], p[2], 0, "", p[1] in ["cond", "condition"])
	_mark()
	_filter()

func _row(depth: int, label := "") -> HBoxContainer:
	var r := HBoxContainer.new()
	r.add_theme_constant_override("separation", 5)
	var pad := Control.new()
	pad.custom_minimum_size.x = depth * 16
	r.add_child(pad)
	if label:
		var l := Label.new()
		l.text = label + ":"
		l.theme_type_variation = "Small"
		r.add_child(l)
	%Code.add_child(r)
	return r

func _list(list: Array, path: Array, type: String) -> void:
	for i in list.size():
		_tree(list[i], path + [i], type, 0, "", false, true, locked != "" and path == ["effect"] and i == 0)
	_slot(path, type, 0, "", true)

func _slot(path: Array, type: String, depth: int, label := "", append := false, may_be_empty := false) -> void:
	var b := _chip(("+ " if append else "○ ") + type + (" (optional)" if may_be_empty else ""), Color("8a93a8"), true)
	var place := {"path": path, "type": type, "append": append}
	b.pressed.connect(_choose.bind(place))
	b.set_drag_forwarding(Callable(), func(_at: Vector2, x: Variant) -> bool: return x is Dictionary and x.has("node") and SpellTree.fits(type, x.node),
		func(_at: Vector2, x: Variant) -> void:
			slot = place
			insert(x.node))
	_row(depth, label).add_child(b)
	_chips.append([b, path, append, ""])

func _tree(tree: Variant, path: Array, type: String, depth: int, label := "", may_be_empty := false, movable := false, fixed := false) -> void:
	if not tree is Array or tree.is_empty():
		_slot(path, type, depth, label, false, may_be_empty)
		return
	var d := SpellTree.node(tree[0])
	var r := _row(depth, label)
	var cat: String = d.get("cat", "bad")
	var b := _chip(d.label if d else str(tree[0]) + " ?", COLORS[cat])
	b.tooltip_text = SpellTree.about(d) if d else "There is no such node"
	var place := {"path": path, "type": type, "append": false}
	if fixed:
		b.tooltip_text += "\nThe frame of the card gives it: more may follow."
	else:
		b.pressed.connect(_choose.bind(place))
		b.set_drag_forwarding(Callable(), func(_at: Vector2, x: Variant) -> bool: return x is Dictionary and x.has("node") and SpellTree.fits(type, x.node),
			func(_at: Vector2, x: Variant) -> void:
				slot = place
				insert(x.node))
	r.add_child(b)
	_chips.append([b, path, false, cat])
	for i in range(1, maxi(tree.size(), d.get("args", []).size() + 1)):
		var a := SpellTree.arg(d, i)
		if a.get("kind") in ["enum", "lit"]:
			r.add_child(_field(a, path + [i], tree[i] if i < tree.size() else null, tree))
	var space := Control.new()
	space.size_flags_horizontal = SIZE_EXPAND_FILL
	r.add_child(space)
	if movable and not fixed:
		_tool(r, "↑", "Move up", _move.bind(path, -1))
		_tool(r, "↓", "Move down", _move.bind(path, 1))
	if not fixed:
		_tool(r, "✕", "Take it out", _remove.bind(path, movable))
	for i in range(1, maxi(tree.size(), d.get("args", []).size() + 1)):
		var a := SpellTree.arg(d, i)
		if a.get("kind") != "slot":
			continue
		if a.get("rest", false):
			for j in range(i, tree.size()):
				_tree(tree[j], path + [j], a.t, depth + 1, a.n, false, true)
			_slot(path, a.t, depth + 1, a.n, true)
			break
		_tree(tree[i] if i < tree.size() else null, path + [i], a.t, depth + 1, a.n, a.get("opt", false) or a.get("tail", false))

## The parameters of a spell, the materials of a summon rule: a name and a tree each.
func _named(key: String, type: String) -> void:
	var field: String = SpellTree.NAMED[key]
	var list: Array = spell[key]
	for i in list.size():
		var p: Dictionary = list[i]
		var r := _row(0)
		var line := LineEdit.new()
		line.text = p.name
		line.placeholder_text = "name"
		line.custom_minimum_size.x = 110
		line.text_changed.connect(func(t: String) -> void:
			before_change.emit(true)
			p.name = t.strip_edges()
			changed.emit())
		r.add_child(line)
		_chips.append([line, [key, i, "name"], false, ""])
		_tool(r, "✕", "Take it out", func() -> void: _change(func() -> void:
			list.remove_at(i)
			slot = {}))
		_tree(p[field], [key, i, field], type, 1, field)
	var add := _chip("+ parameter" if key == "params" else "+ material", Color("8a93a8"), true)
	add.tooltip_text = "A value with a name, read once when the spell is used. The node \"param\" gives it back" if key == "params" \
		else "One material of the summon: \"where\" says what it must be. The node \"param\" with its name is the material"
	add.pressed.connect(func() -> void: _change(func() -> void:
		var used := list.map(func(x: Dictionary) -> String: return x.name)
		var n := 0
		while _name_no(key, n) in used:
			n += 1
		list.append({"name": _name_no(key, n), field: null})
		slot = {"path": [key, list.size() - 1, field], "type": type, "append": false}))
	_row(0).add_child(add)

func _name_no(key: String, n: int) -> String:
	return "p%d" % (n + 1) if key == "params" else char(97 + n) if n < 26 else "m%d" % n

## The names "param" can read here.
func _known_names() -> Array:
	var out := []
	for key: String in SpellTree.NAMED:
		for p: Dictionary in spell.get(key, []):
			out.append(p.name)
	_remembered(spell.get("effect", []), out)
	return out

func _remembered(x: Variant, out: Array) -> void:
	if x is Array:
		if x.size() > 1 and x[0] is String and x[0] == "remember" and x[1] is String:
			out.append(x[1])
		for y: Variant in x:
			_remembered(y, out)

## A choice, a number or a text, on the line of its node.
func _field(a: Dictionary, path: Array, value: Variant, tree: Array) -> Control:
	var options: Array = a.get("opts", [])
	if tree[0] == "callArg":
		options = SpellTree.arg_names(SpellTree.mapped_around(spell, path))
	if options:
		var o := OptionButton.new()
		o.add_theme_font_size_override("font_size", 12)
		if value and not value in options:
			options = options + [value]
		for x: String in options:
			o.add_item(x)
		o.select(maxi(0, options.find(value)))  # one that is left out = the first
		o.item_selected.connect(func(i: int) -> void: _change(func() -> void: SpellTree.set_at(spell, path, options[i])))
		o.tooltip_text = a.n
		return o
	var line := LineEdit.new()
	line.add_theme_font_size_override("font_size", 12)
	line.placeholder_text = a.n
	line.tooltip_text = a.n
	if tree[0] == "param":
		line.tooltip_text = "Names here: " + ", ".join(_known_names())
	line.text = "" if value == null else str(value)
	line.expand_to_text_length = true
	line.custom_minimum_size.x = 44 if a.t == "num" else 90
	line.text_changed.connect(func(t: String) -> void:
		var x: Variant = t
		if a.t == "num":
			x = Settings.whole(t.to_float()) if t.is_valid_float() else 0
		before_change.emit(true)
		SpellTree.set_at(spell, path, x)
		changed.emit())
	_chips.append([line, path, false, ""])
	if not a.n in ["cardId", "spellId"]:
		return line
	var both := HBoxContainer.new()  # a card by its name
	both.add_theme_constant_override("separation", 2)
	both.add_child(line)
	_tool(both, "…", "Choose the card", func() -> void: card_wanted.emit(func(id: String) -> void: _change(func() -> void: SpellTree.set_at(spell, path, id))))
	return both

func _tool(row: HBoxContainer, text: String, hint: String, what: Callable) -> void:
	var b := Button.new()
	b.text = text
	b.tooltip_text = hint
	b.theme_type_variation = "PlainButton"
	b.add_theme_font_size_override("font_size", 12)
	b.focus_mode = FOCUS_NONE
	b.pressed.connect(what)
	row.add_child(b)

func _choose(place: Dictionary) -> void:
	slot = place
	_mark()
	_filter()

## Puts a new node of this kind in the chosen place.
func insert(id: String) -> void:
	if slot and SpellTree.fits(slot.type, id):
		put(SpellTree.make(id))

func put(tree: Array) -> void:
	_change(func() -> void:
		var at: Array = slot.path
		if slot.append:
			var list: Array = SpellTree.get_at(spell, at)
			list.append(tree)
			at = at + [list.size() - 1]
		else:
			SpellTree.set_at(spell, at, tree)
		var next := SpellTree.next_slot(spell, at)
		slot = next if next else slot if slot.append else _next_line())

## The slot that adds a line to what the spell does.
func _next_line() -> Dictionary:
	var main: Array = SpellTree.parts(spell)[-1]
	if spell.kind == "rule":
		return {}
	return {"path": [main[1]], "type": main[2], "append": true}

func _remove(path: Array, from_list: bool) -> void:
	_change(func() -> void:
		if from_list:
			(SpellTree.get_at(spell, path.slice(0, -1)) as Array).remove_at(path[-1])
			slot = {}
		else:
			SpellTree.set_at(spell, path, null)
			slot = {"path": path, "type": _type_at(path), "append": false})

func _move(path: Array, by: int) -> void:
	var list: Array = SpellTree.get_at(spell, path.slice(0, -1))
	var i: int = path[-1]
	var least := SpellTree.first_rest(list) if list[0] is String else 0
	if locked and path.size() == 2 and path[0] == "effect":
		least = 1
	if i + by < least or i + by >= list.size():
		return
	_change(func() -> void:
		var x: Variant = list[i]
		list[i] = list[i + by]
		list[i + by] = x
		slot = {})

func _type_at(path: Array) -> String:
	if path.size() == 1:
		return "event" if path[0] == "when" else "num"
	if SpellTree.NAMED.has(path[0]) and path.size() == 3:
		return "any" if path[0] == "params" else "num"
	var parent: Variant = SpellTree.get_at(spell, path.slice(0, -1))
	if parent and parent[0] is String:
		return SpellTree.arg(SpellTree.node(parent[0]), path[-1]).get("t", "any")
	return "passive" if spell.kind == "passive" else "action"

func _unhandled_key_input(event: InputEvent) -> void:
	if not is_visible_in_tree() or not event.is_pressed() or slot.is_empty() or get_viewport().gui_get_focus_owner() is LineEdit:
		return
	var tree: Variant = null if slot.append else SpellTree.get_at(spell, slot.path)
	if event.is_action("ui_copy") and tree:
		DisplayServer.clipboard_set(JSON.stringify(tree))
	elif event.is_action("ui_paste"):
		var got: Variant = Settings.whole(JSON.parse_string(DisplayServer.clipboard_get()))
		if got is Array and got and SpellTree.fits(slot.type, str(got[0])):
			put(got)
	elif event.is_action("ui_text_delete") and tree:
		var parent: Variant = SpellTree.get_at(spell, slot.path.slice(0, -1))
		_remove(slot.path, parent is Array and (not parent[0] is String or slot.path[-1] >= SpellTree.first_rest(parent)))
	else:
		return
	get_viewport().set_input_as_handled()

## ---- the look
## The chosen place is green, a place with a mistake is red.
func _mark() -> void:
	var wrong := {}
	for p: Dictionary in _seen.get("problems", []):
		if p.level != "warn":
			wrong[str(p.path)] = p.msg
	for c: Array in _chips:
		var chosen: bool = slot and slot.path == c[1] and slot.append == c[2]
		var bad: bool = wrong.has(str(c[1])) and not c[2]
		if c[0] is Button:
			(c[0] as Button).button_pressed = chosen
			var look: StyleBoxFlat = c[0].get_theme_stylebox("normal")
			look.border_color = CHOSEN if chosen else WRONG if bad else c[0].get_meta("color")
			look.set_border_width_all(2 if chosen or bad else 1)
		c[0].self_modulate = Color.WHITE if c[0] is Button or not bad else Color(1, 0.55, 0.5)

func _chip(text: String, color: Color, empty := false) -> Button:
	var b := Button.new()
	b.text = text
	b.focus_mode = FOCUS_NONE
	b.set_meta("color", color)
	b.add_theme_font_size_override("font_size", 12)
	var s := StyleBoxFlat.new()
	s.bg_color = Color(color, 0.06 if empty else 0.26)
	s.border_color = color
	s.set_border_width_all(1)
	s.set_corner_radius_all(5)
	s.content_margin_left = 7
	s.content_margin_right = 7
	s.content_margin_top = 2
	s.content_margin_bottom = 2
	for state in ["normal", "pressed", "hover_pressed"]:
		b.add_theme_stylebox_override(state, s)
	var hover: StyleBoxFlat = s.duplicate()
	hover.bg_color = Color(color, 0.5)
	b.add_theme_stylebox_override("hover", hover)
	var off: StyleBoxFlat = s.duplicate()
	off.bg_color = Color(color, 0.05)
	off.border_color = Color(color, 0.25)
	b.add_theme_stylebox_override("disabled", off)
	b.add_theme_color_override("font_color", color.lerp(Color.WHITE, 0.25 if empty else 0.65))
	return b

## Nodes the rules allow only in one spell, or only on a card that is summoned.
func _never_here(id: String) -> bool:
	return id in ["summonUnit", "summonEnchantment"] and id != SpellTree.locked(frame) or id == "endTurn" and spell.get("role") != "passing" or id == "onTurnStart" and spell.get("role") != "value"

## The list of nodes: what is searched for, and what fits in the chosen place.
func _filter() -> void:
	%SlotText.text = "For the slot: %s%s" % [slot.type, " (adds a line)" if slot.append else ""] if slot else "Click a slot of the spell first"
	var q: String = %Search.text.strip_edges().to_lower()
	var shown := {}
	for id: String in _nodes:
		var d := SpellTree.node(id)
		var ok: bool = slot and SpellTree.fits(slot.type, id)
		var found: bool = q.is_empty() or (d.label + " " + d.id + " " + d.doc).to_lower().contains(q)
		_nodes[id].visible = found and not _never_here(id) and (ok or not %Fit.button_pressed or slot.is_empty())
		_nodes[id].disabled = not ok
		if _nodes[id].visible:
			shown[d.cat] = shown.get(d.cat, 0) + 1
	for cat: String in _heads:
		var closed: bool = _folded.has(cat) and q.is_empty()
		_heads[cat][0].visible = shown.has(cat)
		_heads[cat][0].text = "%s %s (%d)" % ["▸" if closed else "▾", _heads[cat][2], shown.get(cat, 0)]
		_heads[cat][1].visible = shown.has(cat) and not closed
