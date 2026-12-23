class_name QuestionPanel
extends PanelContainer
## The question the game asks this player, when it cannot be answered with one click on the table: a list, several picks to confirm, the
## order of triggers, cards to put back, a fusion. It can be dragged by its background.

signal answered(ids: Array)
signal command(c: Dictionary)
signal changed  ## other picks: the marks on the table
signal hovered(what: Variant)
signal pinned(what: Variant)

const HINTS := {
	"order": "Read like the stack: the top one goes on first and resolves last; the bottom one resolves first.",
	"top": "Top to bottom: the first row goes back as the top card.",
	"both": "Top to bottom: cards above the deck go back on top, cards below it go to the bottom, in this order.",
}

var picks := []
var asked := {}
var highest := 420.0

var _view := {}
var _order := []  # the rows of an order, top to bottom
var _skipped := []  # optional triggers left out
var _key := ""
var _drag := {}
var _moved := Vector2.ZERO

func _ready() -> void:
	%QSearch.text_changed.connect(func(_t: String) -> void: _fill())
	resized.connect(_place)

func show_view(v: Dictionary, asker: String) -> void:
	_view = v
	asked = Words.question(v, asker)
	if asked.is_empty():
		picks = []
		_key = ""
		visible = false
		return
	var key := JSON.stringify([v.choice.options, v.choice.get("about"), v.rev if v.has("rev") else 0, v.stack])
	if key != _key:
		_key = key
		picks = []
		_skipped = []
		_moved = Vector2.ZERO
		%QSearch.text = ""
		_order = v.choice.options.duplicate()
		if asked.kind == "order":
			_order.reverse()
	asked.fusion = Words.fusion(v)
	visible = not asked.list.is_empty() or not asked.quick
	if visible:
		_fill()

func is_ordering() -> bool:
	return asked.get("kind") in ["order", "arrange"]

## A click on an option, here or on the table.
func click(x: Variant) -> void:
	if asked.is_empty():
		return
	if asked.quick and not asked.get("fusion"):
		answered.emit([x])
		return
	picks = Words.toggle(_view.choice, picks, x)
	if visible:
		_fill()
	changed.emit()

func _place() -> void:
	pass

func _clear(box: Container) -> void:
	for n in box.get_children():
		box.remove_child(n)
		n.queue_free()

func _button(text: String, look: String, done: Callable, on := true) -> Button:
	var b := Button.new()
	b.text = text
	b.theme_type_variation = look
	b.disabled = not on
	b.size_flags_horizontal = SIZE_EXPAND_FILL
	b.pressed.connect(done)
	%QButtons.add_child(b)
	return b

func _fill() -> void:
	for box: Container in [%QText, %QButtons, %QRows, %QBin]:
		_clear(box)
	%QBinBox.visible = false
	%QSearch.visible = false
	var fusion: bool = not asked.fusion.is_empty()
	custom_minimum_size.x = 320.0 if not fusion else minf(760, get_parent_area_size().x * 0.94)
	var c: Dictionary = _view.choice
	%QTitle.text = _title()
	%QHint.visible = is_ordering()
	if is_ordering():
		%QHint.text = HINTS["order" if asked.kind == "order" else "both" if Words.about(_view).get("bottom") else "top"]
	if fusion:
		_fusion()
		_fit()
		return
	var a := Words.about(_view)
	if a.get("trigger") is Dictionary:
		var s := SpellBoxes.new()
		%QText.add_child(s)
		s.show_boxes(a.trigger.get("boxes", []))
		if a.trigger.get("by"):
			%QText.add_child(SpellBoxes._label("Set off by " + ", ".join(a.trigger.by.map(func(b: Dictionary) -> String: return str(b.name))), "Small", 11))
	for x: Variant in c.shown if c.get("shown") is Array else []:
		var o := Words.object(_view, x)
		if o:
			var row := _row(x, "You see: " + Words.name_of(_view, x))
			row.pressed.connect(func() -> void: pinned.emit({"obj": x}))
			%QText.add_child(row)
	%QTextScroll.visible = %QText.get_child_count() > 0
	if is_ordering():
		_button("Confirm", "GoButton", _confirm)
	elif not asked.quick:
		_button("Confirm (%d/%d)" % [picks.size(), c.n], "GoButton", _confirm, picks.size() >= c.min and picks.size() <= c.n)
	if c.get("back"):
		_button("Back", "PassButton", func() -> void: command.emit({"t": "back"}))
	if c.get("cancel"):
		_button(asked.cancel_text, "PassButton", func() -> void: command.emit({"t": "cancel"}))
	%QButtons.visible = %QButtons.get_child_count() > 0
	if is_ordering():
		_ordering()
	else:
		_options()
	%QScroll.visible = %QRows.get_child_count() > 0
	_fit()

func _title() -> String:
	var t: String = asked.title
	var f: Dictionary = asked.fusion
	if f:
		if f.step == "unit":
			return "Fusion summon: choose the extra deck unit."
		return "Fusion summon: %s · material %d of %d." % [Words.name_of(_view, f.unit), f.slot, f.of]
	return t if t.right(1) in [".", "?", "!"] else t + "."

func _fit() -> void:
	var rest := 120.0
	%QTextScroll.highest = highest * 0.4
	%QScroll.highest = maxf(120, highest - rest - (%QText.get_combined_minimum_size().y if %QTextScroll.visible else 0.0))
	%QTextScroll.fit()
	%QScroll.fit()
	reset_size.call_deferred()

func _row(x: Variant, text: String) -> CardRow:
	var o := Words.object(_view, x)
	var row := CardRow.new()
	if o and o.get("cardId") and not o.get("hidden"):
		row.show_card(str(o.cardId), text, Words.COLORS[Words.look(o)])
	else:
		row.title = text
	if o:
		row.mouse_entered.connect(func() -> void: hovered.emit({"obj": x}))
		row.mouse_exited.connect(func() -> void: hovered.emit(null))
	return row

func _options() -> void:
	var list: Array = asked.list.duplicate()
	var mine := list.filter(func(x: Variant) -> bool: return Words.object(_view, x).get("owner", _view.seat) == _view.seat)
	list = mine + list.filter(func(x: Variant) -> bool: return not x in mine)
	%QSearch.visible = list.size() > 12
	var words: String = %QSearch.text.strip_edges().to_lower() if %QSearch.visible else ""
	var notes := Words.notes(_view)
	var shown := 0
	for x: Variant in list:
		var text := Words.option_name(_view, x)
		if words and not text.to_lower().contains(words):
			continue
		shown += 1
		if shown > 120:
			%QRows.add_child(SpellBoxes._label("… type a name to see the others", "Small", 11))
			break
		var row := _row(x, text)
		var o := Words.object(_view, x)
		if o.get("owner") != null:
			row.tint = Color("8db8f5", 0.32) if o.owner == _view.seat else Color("f0a09c", 0.32)
		row.sub = "\n".join(notes.get(x, []).map(func(n: Dictionary) -> String: return n.text))
		if x in picks:
			row.ring = Color("ff3b3b")
			if _view.choice.n > 1:
				row.number = str(picks.find(x) + 1)
		row.pressed.connect(func() -> void: click(x))
		%QRows.add_child(row)

# ---- orders

func _optional(x: Variant) -> bool:
	return asked.kind == "order" and bool(Words.about(_view).triggers[int(str(x).substr(1))].get("may"))

## Once per turn siblings: only the lowest of them goes on the stack.
func _greyed() -> Array:
	var seen := []
	var out := []
	if asked.kind == "order":
		for i in range(_order.size() - 1, -1, -1):
			var once: Variant = Words.about(_view).triggers[int(str(_order[i]).substr(1))].get("once")
			if once == null or _order[i] in _skipped:
				continue
			if once in seen:
				out.append(_order[i])
			seen.append(once)
	return out

func _ordering() -> void:
	var a := Words.about(_view)
	var fixed: bool = asked.kind == "arrange" and not a.get("bottom")
	if asked.kind == "order":
		for i in range(_view.stack.size() - 1, -1, -1):
			var row := _row(_view.stack[i], Words.name_of(_view, _view.stack[i]))
			row.kind = "on the stack"
			row.modulate.a = 0.45
			row.disabled = true
			%QRows.add_child(row)
	var shown := _order.filter(func(x: Variant) -> bool: return not x in _skipped and not (fixed and str(x) == "deck"))
	var greyed := _greyed()
	for i in shown.size():
		var x: Variant = shown[i]
		var text := Words.option_name(_view, x)
		var row: CardRow
		if asked.kind == "order":
			var t: Dictionary = a.triggers[int(str(x).substr(1))]
			row = _row(t.self, text + (": " + str(t.boxes[0].name) if t.get("boxes") and t.boxes[0].get("name") else ""))
			row.sub = "Set off by " + ", ".join(t.by.map(func(b: Dictionary) -> String: return str(b.name))) if t.get("by") else ""
			if x in greyed:
				row.modulate.a = 0.5
				row.sub = "Once per turn: the one lower down goes on the stack instead"
			row.mouse_entered.connect(func() -> void: hovered.emit({"trig": x}))
		else:
			row = _row(x, ("▤ " if str(x) == "deck" else "") + text)
			if str(x) == "deck":
				row.tint = Color("1d2733")
		var line := HBoxContainer.new()
		line.set_meta("x", x)
		line.add_theme_constant_override("separation", 2)
		line.add_child(row)
		row.mouse_default_cursor_shape = CURSOR_DRAG
		row.gui_input.connect(_drag_row.bind(line, x, row))
		var ways := VBoxContainer.new()
		ways.add_theme_constant_override("separation", 0)
		for way in [-1, 1]:
			var b := Button.new()
			b.text = "▲" if way < 0 else "▼"
			b.theme_type_variation = "PlainButton"
			b.add_theme_font_size_override("font_size", 11)
			b.disabled = i + way < 0 or i + way >= shown.size()
			b.pressed.connect(_shift.bind(x, i + way))
			ways.add_child(b)
		line.add_child(ways)
		%QRows.add_child(line)
	if fixed:
		var d := _row("deck", "▤ " + Words.option_name(_view, "deck"))
		d.tint = Color("1d2733")
		d.disabled = true
		%QRows.add_child(d)
	if asked.kind == "order" and _order.any(_optional):
		%QBinBox.visible = true
		%QBin.add_child(SpellBoxes._label("Drag optional triggers here to skip them", "Small", 11))
		for x: Variant in _skipped:
			var row := _row(a.triggers[int(str(x).substr(1))].self, Words.option_name(_view, x))
			row.struck = true
			row.modulate.a = 0.6
			row.pressed.connect(func() -> void:
				_skipped.erase(x)
				_fill())
			%QBin.add_child(row)

func _drag_row(event: InputEvent, line: Control, x: Variant, row: CardRow) -> void:
	if event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT:
		if event.pressed:
			_drag = {"x": x, "from": event.global_position, "on": false}
		elif _drag:
			var d := _drag
			_drag = {}
			%QMark.visible = false
			if not d.on:
				pinned.emit({"trig": x} if asked.kind == "order" else {"obj": x})
			elif %QBinBox.visible and _optional(x) and %QBinBox.get_global_rect().has_point(event.global_position):
				_skipped.append(x)
				_fill()
			else:
				_shift(x, _slot(event.global_position, x))
	elif event is InputEventMouseMotion and _drag:
		if not _drag.on and event.global_position.distance_to(_drag.from) > 8:
			_drag.on = true
			line.modulate.a = 0.35
		if _drag.on:
			%QMark.visible = true
			%QMark.text = row.title
			%QMark.global_position = event.global_position + Vector2(10, -8)

func _slot(at: Vector2, x: Variant) -> int:
	var lines := %QRows.get_children().filter(func(n: Node) -> bool: return n.has_meta("x"))
	var i := 0
	var own := 0
	for k in lines.size():
		if lines[k].get_meta("x") == x:
			own = k
		if at.y > lines[k].get_global_rect().get_center().y:
			i = k + 1
	return i - 1 if i > own else i

## The row x goes to place "to" among the rows shown.
func _shift(x: Variant, to: int) -> void:
	var fixed: bool = asked.kind == "arrange" and not Words.about(_view).get("bottom")
	var shown := _order.filter(func(y: Variant) -> bool: return not y in _skipped and not (fixed and str(y) == "deck"))
	shown.erase(x)
	shown.insert(clampi(to, 0, shown.size()), x)
	if fixed:
		shown.append("deck")
	var k := 0
	for i in _order.size():
		if not _order[i] in _skipped:
			_order[i] = shown[k]
			k += 1
	_fill()

func _confirm() -> void:
	if not is_ordering():
		answered.emit(picks)
		return
	var out := _order.filter(func(x: Variant) -> bool: return not x in _skipped)
	if asked.kind == "order":
		out.reverse()
	answered.emit(out)

# ---- a fusion: the unit first, then its materials one by one

func _fusion() -> void:
	var f: Dictionary = asked.fusion
	var c: Dictionary = _view.choice
	%QTextScroll.visible = false
	if c.options.size() == 1 and picks.is_empty():
		picks = c.options.duplicate()
	if f.step == "unit":
		var grid := HFlowContainer.new()
		for x: Variant in c.options:
			var tile := VBoxContainer.new()
			tile.custom_minimum_size.x = 232
			var row := _fusion_card(x, "", true)
			tile.add_child(row)
			tile.add_child(_rule(x))
			grid.add_child(tile)
		%QRows.add_child(grid)
	else:
		var body: BoxContainer = VBoxContainer.new() if get_parent_area_size().x < 640 else HBoxContainer.new()
		body.add_theme_constant_override("separation", 12)
		var left := VBoxContainer.new()
		left.size_flags_horizontal = SIZE_EXPAND_FILL
		var unit := _row(f.unit, Words.name_of(_view, f.unit))
		unit.big = true
		unit.tint = Color("14182a")
		left.add_child(unit)
		left.add_child(_rule(f.unit))
		body.add_child(left)
		var right := VBoxContainer.new()
		right.size_flags_horizontal = SIZE_EXPAND_FILL
		right.size_flags_stretch_ratio = 1.3
		body.add_child(right)
		for i in range(1, f.of + 1):
			var box := PanelContainer.new()
			var s := StyleBoxFlat.new()
			s.bg_color = Color(0, 0, 0, 0.15)
			s.set_border_width_all(2 if i == f.slot else 1)
			s.border_color = Color("c9a54a") if i == f.slot else Color(1, 1, 1, 0.12)
			s.set_corner_radius_all(8)
			s.set_content_margin_all(8)
			box.add_theme_stylebox_override("panel", s)
			var column := VBoxContainer.new()
			box.add_child(column)
			var words := RegEx.create_from_string("^[^:]{1,20}: ").sub(str(f.slots[i - 1]), "")
			var head := SpellBoxes._label("Material %d: %s" % [i, words], "Bold", 12)
			head.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			column.add_child(head)
			if i < f.slot:
				var x: Variant = f.picked[i - 1]
				var row := _fusion_card(x, "must be used" if x in f.included else "✓ picked", false)
				column.add_child(row)
			elif i == f.slot:
				for x: Variant in c.options:
					column.add_child(_fusion_card(x, "must be used" if x in f.included else "", true))
			else:
				column.add_child(SpellBoxes._label("Picked after material %d" % (i - 1), "Small", 12))
				box.modulate.a = 0.5
			right.add_child(box)
		%QRows.add_child(body)
	%QScroll.visible = true
	%QButtons.visible = true
	if c.get("back"):
		_button("Back", "PassButton", func() -> void: command.emit({"t": "back"}))
	if f.step == "material" and c.min == 0:
		_button("Cancel fusion", "PassButton", func() -> void: answered.emit([]))
	elif c.get("cancel"):
		_button(asked.cancel_text, "PassButton", func() -> void: command.emit({"t": "cancel"}))
	_button("Next: materials" if f.step == "unit" else "Fuse" if f.slot == f.of else "Next material", "GoButton", func() -> void: answered.emit(picks), picks.size() == 1)

func _fusion_card(x: Variant, note: String, can: bool) -> CardRow:
	var row := _row(x, Words.name_of(_view, x))
	var o := Words.object(_view, x)
	var at := str(o.place.at) if o.get("place") is Dictionary else ""
	var where: String = {"hand": "from your hand", "board": "on the board"}.get(at, "")
	row.sub = " · ".join([note, where].filter(func(t: String) -> bool: return t != ""))
	row.tint = Color("14182a")
	if x in picks and can:
		row.ring = Color("c9a54a")
		row.tint = Color("4a3f22")
	row.disabled = not can
	row.pressed.connect(func() -> void:
		picks = [x]
		_fill()
		changed.emit())
	return row

func _rule(x: Variant) -> Control:
	var boxes := Words.boxes(_view, Words.object(_view, x)).filter(func(b: Dictionary) -> bool: return b.kind in ["condition", "materials"])
	if boxes.is_empty():
		return SpellBoxes._label("No summon rule shown", "Small", 12)
	var s := SpellBoxes.new()
	s.show_boxes(boxes)
	return s

# ---- the panel itself is moved by its background

func _gui_input(event: InputEvent) -> void:
	if event is InputEventMouseMotion and event.button_mask & MOUSE_BUTTON_MASK_LEFT:
		_moved += event.relative
		position += event.relative

func offset_by_player() -> Vector2:
	return _moved
