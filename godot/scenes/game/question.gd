class_name QuestionPanel
extends PanelContainer
## The question the game asks this player: its words, the options that cannot be clicked on the table, Confirm, Back, Cancel.

signal answered(ids: Array)
signal command(c: Dictionary)
signal picks_changed

var picks := []
var _view := {}
var _asked := {}
var _order := []  # an order question: the rows, top to bottom
var _key := ""

func _ready() -> void:
	%QConfirm.pressed.connect(_confirm)
	%QBack.pressed.connect(func() -> void: command.emit({"t": "back"}))
	%QCancel.pressed.connect(func() -> void: command.emit({"t": "cancel"}))
	%QSearch.text_changed.connect(func(_t: String) -> void: _fill())

func show_view(v: Dictionary) -> void:
	_view = v
	_asked = Words.question(v)
	visible = not _asked.is_empty()
	if not visible:
		picks = []
		_key = ""
		return
	var key := JSON.stringify(v.choice)
	if key != _key:
		_key = key
		picks = []
		%QSearch.text = ""
		_order = v.choice.options.duplicate()
		if _asked.kind == "order":
			_order.reverse()  # it reads like the stack: the bottom one resolves first
	_fill()

func is_ordering() -> bool:
	return _asked.get("kind") in ["order", "arrange"]

## A click on an option, here or on the table.
func click(x: Variant) -> void:
	if _asked.is_empty():
		return
	if _asked.quick:
		answered.emit([x])
		return
	picks = Words.toggle(_view.choice, picks, x)
	_fill()
	picks_changed.emit()

func _fill() -> void:
	for n in %QList.get_children():
		n.queue_free()
	%QTitle.text = _asked.title
	%QBack.visible = _asked.back
	%QCancel.visible = _asked.cancel
	%QCancel.text = _asked.cancel_text
	var list: Array = _order if is_ordering() else _asked.list
	%QSearch.visible = list.size() > 24
	%QScroll.visible = not list.is_empty()
	var words: String = %QSearch.text.to_lower()
	var shown := 0
	for x: Variant in list:
		var text := Words.option_name(_view, x)
		if words and not text.to_lower().contains(words):
			continue
		shown += 1
		if shown > 60:
			break
		%QList.add_child(_row(x, text) if is_ordering() else _option(x, text))
	%QScroll.custom_minimum_size.y = 62 if not is_ordering() and list.all(func(x: Variant) -> bool: return not _view.objs.has(x)) and list.size() < 6 else 196
	var c: Dictionary = _view.choice
	%QConfirm.visible = not _asked.quick
	%QConfirm.disabled = not is_ordering() and (picks.size() < c.min or picks.size() > c.n)
	%QConfirm.text = "Confirm" if is_ordering() else "Confirm (%d/%d)" % [picks.size(), c.n]

func _option(x: Variant, text: String) -> Control:
	var o := Words.object(_view, x)
	if o.get("cardId"):
		var column := VBoxContainer.new()
		var face: CardFace = preload("res://scenes/ui/card_face.tscn").instantiate()
		face.custom_minimum_size = Vector2(104, 150)
		column.add_child(face)
		face.show_object(o)
		face.mark("picked" if x in picks else "")
		face.pressed.connect(func(_f: CardFace) -> void: click(x))
		var label := Label.new()
		label.text = text
		label.theme_type_variation = "Small"
		label.custom_minimum_size.x = 104
		label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		label.modulate = Words.PLAYER_COLORS[0 if o.get("owner") == _view.seat else 1].lightened(0.5)
		column.add_child(label)
		return column
	var b := Button.new()
	b.text = text
	if x in picks:
		b.theme_type_variation = "GoButton"
	b.pressed.connect(func() -> void: click(x))
	return b

func _row(x: Variant, text: String) -> Control:
	var row := HBoxContainer.new()
	row.custom_minimum_size.x = 540
	var label := Label.new()
	label.text = text
	label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	if str(x) == "deck":
		label.add_theme_color_override("font_color", Color("ffd34d"))
	row.add_child(label)
	for way in [-1, 1]:
		var b := Button.new()
		b.text = "▲" if way < 0 else "▼"
		b.pressed.connect(func() -> void: _shift(x, way))
		row.add_child(b)
	if _asked.kind == "order" and _view.choice.min < _view.choice.n:
		var skip := Button.new()
		skip.text = "Use" if x in picks else "Leave out"
		skip.pressed.connect(func() -> void:
			picks = picks.filter(func(y: Variant) -> bool: return y != x) if x in picks else picks + [x]
			_fill())
		label.modulate.a = 0.4 if x in picks else 1.0
		row.add_child(skip)
	return row

func _shift(x: Variant, way: int) -> void:
	var i := _order.find(x)
	var j := clampi(i + way, 0, _order.size() - 1)
	_order.remove_at(i)
	_order.insert(j, x)
	if _asked.kind == "arrange" and not Words.about(_view).get("bottom"):  # these cards may not go to the bottom
		_order.erase("deck")
		_order.append("deck")
	_fill()

func _confirm() -> void:
	if not is_ordering():
		answered.emit(picks)
		return
	var out := _order.filter(func(x: Variant) -> bool: return not (_asked.kind == "order" and x in picks))
	if _asked.kind == "order":
		out.reverse()
	answered.emit(out)
