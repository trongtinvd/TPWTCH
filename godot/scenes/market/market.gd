extends Control
## The stock market: what every card is worth and how that changed. Only for looking.

const Face := preload("res://scenes/ui/card_face.tscn")
const LAST := 20  # "lately" = the last games of a card

var values := {}
var chosen := ""
var _face: CardFace

func _ready() -> void:
	%Leave.pressed.connect(func() -> void: get_tree().change_scene_to_file("res://scenes/menu/menu.tscn"))
	for s in ["Highest value", "Lowest value", "Rising", "Falling", "Name"]:
		%Sort.add_item(s)
	%Sort.item_selected.connect(func(_i: int) -> void: _fill())
	%Search.text_changed.connect(func(_t: String) -> void: _fill())
	%Chart.draw.connect(_draw_chart)
	_face = Face.instantiate()
	%Face.add_child(_face)
	_face.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	var games := Market.matches()
	values = Market.values(games)
	%Info.text = "from %d bot games" % games.size() if games.size() else "No games yet: run a bot tournament first"
	_fill()

func lately(id: String) -> float:
	var h: Array = values[id].history
	return values[id].value / h[maxi(0, h.size() - 1 - LAST)][1] - 1.0

func _fill() -> void:
	for n in %List.get_children():
		n.queue_free()
	var words: String = %Search.text.to_lower()
	var ids := values.keys().filter(func(id: String) -> bool: return words == "" or Library.by_id[id].name.to_lower().contains(words))
	match %Sort.selected:
		0: ids.sort_custom(func(a: String, b: String) -> bool: return values[a].value > values[b].value)
		1: ids.sort_custom(func(a: String, b: String) -> bool: return values[a].value < values[b].value)
		2: ids.sort_custom(func(a: String, b: String) -> bool: return lately(a) > lately(b))
		3: ids.sort_custom(func(a: String, b: String) -> bool: return lately(a) < lately(b))
		4: ids.sort_custom(func(a: String, b: String) -> bool: return Library.by_id[a].name < Library.by_id[b].name)
	for id: String in ids:
		var b := Button.new()
		b.alignment = HORIZONTAL_ALIGNMENT_LEFT
		var change := lately(id)
		b.text = "%s\n$%.2f   %s %.1f%%" % [Library.by_id[id].name, values[id].value, "▲" if change >= 0 else "▼", absf(change) * 100]
		b.add_theme_color_override("font_color", _color(change))
		b.pressed.connect(_choose.bind(id))
		%List.add_child(b)
	if not chosen and not ids.is_empty():
		_choose(ids[0])

func _color(change: float) -> Color:
	return Color("ece6d4") if is_zero_approx(change) else Color("7dff9a") if change > 0 else Color("ff8d85")

func _choose(id: String) -> void:
	chosen = id
	var v: Dictionary = values[id]
	%Name.text = Library.by_id[id].name
	%Price.text = "$%.2f" % v.value
	%Price.add_theme_color_override("font_color", _color(lately(id)))
	var prices: Array = v.history.map(func(p: Array) -> float: return p[1])
	%Numbers.text = "Won with it: %d\nLost with it: %d\nHighest: $%.2f\nLowest: $%.2f" % [v.wins, v.losses, prices.max(), prices.min()]
	_face.show_printed(id)
	%Chart.queue_redraw()

func _draw_chart() -> void:
	if not chosen:
		return
	var h: Array = values[chosen].history
	var room := Rect2(Vector2(56, 10), %Chart.size - Vector2(66, 34))
	var low := INF
	var high := -INF
	for p: Array in h:
		low = minf(low, p[1])
		high = maxf(high, p[1])
	var pad := maxf((high - low) * 0.1, 1.0)
	low -= pad
	high += pad
	var last: float = maxf(1.0, h.back()[0])
	var font := ThemeDB.fallback_font
	for i in 5:
		var y := room.end.y - room.size.y * i / 4.0
		%Chart.draw_line(Vector2(room.position.x, y), Vector2(room.end.x, y), Color(1, 1, 1, 0.12))
		%Chart.draw_string(font, Vector2(2, y + 5), "$%.0f" % lerpf(low, high, i / 4.0), HORIZONTAL_ALIGNMENT_LEFT, 52, 13, Color(1, 1, 1, 0.7))
	%Chart.draw_string(font, Vector2(room.position.x, room.end.y + 20), "game 0", HORIZONTAL_ALIGNMENT_LEFT, -1, 13, Color(1, 1, 1, 0.7))
	%Chart.draw_string(font, Vector2(room.end.x - 90, room.end.y + 20), "game %d" % last, HORIZONTAL_ALIGNMENT_RIGHT, 90, 13, Color(1, 1, 1, 0.7))
	var line := PackedVector2Array()
	for p: Array in h:
		var at := Vector2(room.position.x + room.size.x * p[0] / last, room.end.y - room.size.y * (p[1] - low) / (high - low))
		if not line.is_empty():
			line.append(Vector2(at.x, line[-1].y))
		line.append(at)
	line.append(Vector2(room.end.x, line[-1].y))
	%Chart.draw_polyline(line, _color(lately(chosen)), 2.5, true)
