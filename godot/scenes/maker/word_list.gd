class_name WordList
extends VBoxContainer
## A list of words of a card (its types, its packs): each with a ✕, and a line to add one with suggestions while typing. Enter adds the
## first suggestion that begins with what was typed, or the word as it is.

signal changed(words: Array)

@export var hint := ""

var words: Array = []
var used: Array = []  ## the words other cards have: suggested first
var known: Array = []  ## more to suggest: [name, other names for it]

const MOST := 8

var _chips := HFlowContainer.new()
var _line := LineEdit.new()
var _list := ItemList.new()

func _ready() -> void:
	add_child(_chips)
	add_child(_line)
	add_child(_list)
	_line.placeholder_text = hint
	_line.add_theme_font_size_override("font_size", 12)
	_list.auto_height = true
	_list.visible = false
	_list.focus_mode = FOCUS_NONE
	_list.add_theme_font_size_override("font_size", 12)
	_line.text_changed.connect(func(_t: String) -> void: _suggest())
	_line.focus_entered.connect(_suggest)
	_line.focus_exited.connect(func() -> void: _list.visible = false)
	_line.text_submitted.connect(func(t: String) -> void:
		var first: String = str(_list.get_item_metadata(0)) if _list.visible and _list.item_count else ""
		_add(first if first.to_lower().begins_with(t.strip_edges().to_lower()) and t.strip_edges() else t.strip_edges()))
	_list.item_clicked.connect(func(i: int, _at: Vector2, _b: int) -> void: _add(str(_list.get_item_metadata(i))))

func show_words(list: Array) -> void:
	words = list.duplicate()
	for n in _chips.get_children():
		n.queue_free()
	for w: String in words:
		var b := Button.new()
		b.text = w + "  ✕"
		b.theme_type_variation = "SmallButton"
		b.tooltip_text = "Take it off"
		b.pressed.connect(func() -> void: _set_words(words.filter(func(x: String) -> bool: return x != w)))
		_chips.add_child(b)

func _set_words(list: Array) -> void:
	show_words(list)
	changed.emit(words)

func _add(word: String) -> void:
	_line.text = ""
	_list.visible = false
	if word and not word in words:
		_set_words(words + [word])

func _suggest() -> void:
	_list.clear()
	for x: Array in find(_line.text, words, used, known):
		_list.add_item(x[0] if x[1].is_empty() else "%s  (%s)" % x)
		_list.set_item_metadata(-1, x[0])
	_list.visible = _list.item_count > 0 and _line.has_focus()

## The best words for what was typed: [[word, the other name it was found by]]. Nothing typed: the words in use.
static func find(text: String, have: Array, in_use: Array, more: Array) -> Array:
	var q := text.strip_edges().to_lower()
	var found := []
	var seen := {}
	for w: String in have:
		seen[w.to_lower()] = true
	var sources := [in_use.map(func(w: String) -> Array: return [w, []]), more if q else []]
	for later in 2:
		for x: Array in sources[later]:
			if seen.has(x[0].to_lower()):
				continue
			var best := _fits(q, x[0]) * 2
			var by := ""
			for other: String in x[1]:
				if _fits(q, other) * 2 + 1 < best:
					best = _fits(q, other) * 2 + 1
					by = other
			if best < 90:
				seen[x[0].to_lower()] = true
				found.append([best * 2 + later, x[0], by])
	found.sort_custom(func(a: Array, b: Array) -> bool: return a[0] < b[0] if a[0] != b[0] else a[1] < b[1])
	return found.slice(0, MOST).map(func(x: Array) -> Array: return [x[1], x[2]])

## 0 the same, 1 begins with it, 2 a word of it does, 3 holds it, 99 no
static func _fits(q: String, text: String) -> int:
	var t := text.to_lower()
	if t == q or q.is_empty():
		return 0
	if t.begins_with(q):
		return 1
	if (" " + t.replace("-", " ").replace("_", " ")).contains(" " + q):
		return 2
	return 3 if t.contains(q) else 99
