class_name TurnStrip
extends Control
## The turn order: the turn now on top, the later ones fading out below it.

@export var shown := 8
@export var pitch := 46.0
@export var tile := Vector2(112, 38)
@export var small := false  ## a phone: only the sign and the number

const LOOK := [[Color("2f6fd0"), Color("13306e")], [Color("c8443f"), Color("5a1517")]]

var _turns := []  # [{turn, mine, name, at, fade}]
var _going := []

func show_order(order: Array, seat: int, names: Array) -> void:
	var before := {}
	for t: Dictionary in _turns:
		before[t.turn] = t
	_turns = []
	for i in mini(order.size(), shown):
		var o: Dictionary = order[i]
		var t: Dictionary = before.get(o.turn, {"turn": o.turn, "at": i + 0.5, "fade": 0.0})
		before.erase(o.turn)
		t.mine = o.player == seat
		t.name = ("Your turn" if t.mine else "Their turn") if i == 0 else str(names[o.player])
		_turns.append(t)
	_going = before.values()

func _process(delta: float) -> void:
	if not is_visible_in_tree():
		return
	var k := 1.0 - pow(0.86, delta * 60.0)
	for i in _turns.size():
		_turns[i].at = lerpf(_turns[i].at, i, k)
		_turns[i].fade = lerpf(_turns[i].fade, 1.0 if i == 0 else maxf(0.12, 1.0 - float(i) / maxi(1, shown - 1) * 0.88), k)
	for t: Dictionary in _going:
		t.at -= delta * 2
		t.fade -= delta * 3
	_going = _going.filter(func(t: Dictionary) -> bool: return t.fade > 0)
	queue_redraw()

func _draw() -> void:
	var gold := Color("c9a54a")
	var head := get_theme_font("font", "TurnHead")
	draw_string(head, Vector2(0, 10), "T U R N S" if not small else "TURNS", HORIZONTAL_ALIGNMENT_CENTER, size.x, 10 if not small else 8, gold)
	if not small:
		for x in [size.x / 2 - 38, size.x / 2 + 38]:
			draw_polyline(PackedVector2Array([Vector2(x, 2), Vector2(x + 5, 7), Vector2(x, 12), Vector2(x - 5, 7), Vector2(x, 2)]), gold, 1, true)
	for t: Dictionary in _going + _turns:
		_tile(t, t == _turns[0] if _turns else false)

func _tile(t: Dictionary, now: bool) -> void:
	var a: float = clampf(t.fade, 0, 1)
	var s := 1.06 if now else 1.0
	var place := Rect2(Vector2(size.x - tile.x * s, 20 + t.at * pitch), tile * s)
	var look: Array = LOOK[0 if t.mine else 1]
	var time := Time.get_ticks_msec() / 1000.0
	var flash := 0.5 + 0.5 * sin(time * TAU / 1.1) if now else 0.0
	if now:
		for i in 6:
			draw_style_box(_ring(8 + i * 2, Color("ffe28a", (0.1 + 0.25 * flash) * (1 - i / 6.0))), place.grow(i * 2 + 1))
	GradientBox.fill(get_canvas_item(), place, Color(look[0].lightened(0.12 * flash), a), Color(look[1].lightened(0.12 * flash), a), 160, 8)
	GradientBox.fill(get_canvas_item(), Rect2(place.position, Vector2(place.size.x, place.size.y / 2)), Color(1, 1, 1, 0.18 * a), Color(1, 1, 1, 0), 180, 8)
	if now:
		var x := fmod(time, 2.2) / 1.32
		if x < 1:
			var at := place.position.x + place.size.x * (x * 1.4 - 0.4)
			var from := maxf(at, place.position.x + 2)
			var to := minf(at + place.size.x * 0.35, place.end.x - 2)
			if to > from:
				var mid := (from + to) / 2
				for half in [[from, mid, 0.0, 0.35], [mid, to, 0.35, 0.0]]:
					draw_polygon(PackedVector2Array([Vector2(half[0], place.position.y + 1), Vector2(half[1], place.position.y + 1), Vector2(half[1], place.end.y - 1), Vector2(half[0], place.end.y - 1)]),
						PackedColorArray([Color(1, 0.94, 0.78, half[2]), Color(1, 0.94, 0.78, half[3]), Color(1, 0.94, 0.78, half[3]), Color(1, 0.94, 0.78, half[2])]))
	draw_style_box(_ring(8, Color("ffe28a", a) if now else Color(gold_line(), a * 0.5)), place)
	var gem := place.position + Vector2(17 if not small else 12, place.size.y / 2)
	var r := 12.0 if not small else 9.0
	draw_circle(gem, r, Color("1d2550", a), true, -1, true)
	draw_arc(gem, r, 0, TAU, 24, Color(gold_line(), a), 1, true)
	draw_texture_rect(preload("res://assets/icons/turn_mine.svg") if t.mine else preload("res://assets/icons/turn_foe.svg"), Rect2(gem - Vector2.ONE * r * 0.68, Vector2.ONE * r * 1.36), false, Color(gold_line(), a))
	var font := get_theme_font("font", "Title" if now else "TurnName")
	var y := place.position.y + place.size.y / 2 + 4
	if not small:
		draw_string(font, Vector2(place.position.x + 36, y), t.name, HORIZONTAL_ALIGNMENT_LEFT, place.size.x - 58, 11, Color(Color.WHITE if now else Color("f3e6c0"), a))
	draw_string(font, Vector2(place.end.x - 26, y), str(t.turn), HORIZONTAL_ALIGNMENT_RIGHT, 18, 10, Color("f3e6c0", a * 0.8))

func gold_line() -> Color:
	return Color("c9a54a")

func _ring(r: int, c: Color) -> StyleBoxFlat:
	var s := StyleBoxFlat.new()
	s.draw_center = false
	s.border_color = c
	s.set_border_width_all(1 if r == 8 else 2)
	s.set_corner_radius_all(r)
	return s
