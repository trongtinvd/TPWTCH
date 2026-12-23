class_name GameOverlay
extends Control
## What is drawn over the board on the flat screen: the marks on targets, the red arrows, "Targeted by", the numbers of damage and
## healing, cards flying to the stack or milled.

const RED := Color("ff3b3b")
const FLY := 1.1
const MILL := 0.52
const MILL_GAP := 0.24
const FLASH := 1.3

var place: Callable  ## (id, zone key, player number ..) -> Vector2 or null
var marks := []  # [[what, picked]]
var arrows := []  # [[from what, to what]]
var tags := []  # [[what, text, colour]]

func _process(_d: float) -> void:
	if marks or arrows or tags or _drawn:
		queue_redraw()

var _drawn := false

func _draw() -> void:
	_drawn = false
	if not place.is_valid():
		return
	var time := Time.get_ticks_msec() / 1000.0
	for m: Array in marks:
		var at: Variant = place.call(m[0])
		if at == null:
			continue
		_drawn = true
		var flash := 0.5 + 0.5 * cos(time * TAU / 0.6)
		var c := RED if m[1] else Color("ff2a2a").lerp(Color("ffd0d0"), flash)
		c.a = 1.0 if m[1] else 0.45 + 0.55 * flash
		_mark(at, time * TAU / 3, c, m[1])
	for a: Array in arrows:
		var from: Variant = a[0] if a[0] is Vector2 else place.call(a[0])
		var to: Variant = a[1] if a[1] is Vector2 else place.call(a[1])
		if from != null and to != null and from.distance_to(to) > 4:
			_drawn = true
			_arrow(from, to)
	var font := get_theme_font("font", "Bold")
	var lines := {}
	for t: Array in tags:
		var at: Variant = place.call(t[0])
		if at == null:
			continue
		_drawn = true
		var n: int = lines.get(t[0], 0)
		lines[t[0]] = n + 1
		var size_ := font.get_string_size(t[1], HORIZONTAL_ALIGNMENT_LEFT, -1, 11)
		var box := Rect2(at + Vector2(-size_.x / 2 - 6, 26 + n * 18), size_ + Vector2(12, 3))
		draw_rect(box, Color(0.02, 0.03, 0.086, 0.82))
		draw_rect(box, Color("c9a54a", 0.5), false, 1)
		draw_string(font, box.position + Vector2(6, 12), t[1], HORIZONTAL_ALIGNMENT_LEFT, -1, 11, t[2])

func _mark(at: Vector2, turn: float, c: Color, picked: bool) -> void:
	const K := 1.6
	for w: Array in [[14.0, 0.18], [9.0, 0.3]]:
		draw_arc(at, 14 * K, 0, TAU, 40, Color(c, c.a * w[1]), w[0], true)
	var width := 7.0 if not picked else 8.5
	draw_arc(at, 14 * K, 0, TAU, 40, c, width * 0.75, true)
	if picked:
		draw_circle(at, 6 * K, c, true, -1, true)
	else:
		draw_arc(at, 5 * K, 0, TAU, 24, c, width * 0.75, true)
	for i in 4:
		var d := Vector2.from_angle(turn + i * PI / 2)
		draw_line(at + d * 10 * K, at + d * 19 * K, c, width * 0.75, true)

func _arrow(from: Vector2, to: Vector2) -> void:
	var bend := minf(90, from.distance_to(to) * 0.25)
	var mid := (from + to) / 2 - Vector2(0, bend)
	var points := PackedVector2Array()
	for i in 25:
		var t := i / 24.0
		points.append(from.lerp(mid, t).lerp(mid.lerp(to, t), t))
	var way := (points[24] - points[21]).normalized()
	points[24] = to - way * 8
	draw_polyline(points, Color(RED, 0.25), 8, true)
	draw_polyline(points, RED, 2.5, true)
	draw_colored_polygon(PackedVector2Array([to, to - way * 13 + way.orthogonal() * 6, to - way * 13 - way.orthogonal() * 6]), RED)

func number(at: Vector2, n: int) -> void:
	var l := Label.new()
	l.text = "%+d" % n
	l.theme_type_variation = "Heading"
	l.add_theme_font_size_override("font_size", 30)
	l.add_theme_color_override("font_color", Color("ff6a5c") if n < 0 else Color("6fe69a"))
	l.add_theme_constant_override("outline_size", 8)
	l.add_theme_color_override("font_outline_color", Color(0, 0, 0, 0.9))
	l.position = at - Vector2(16, 20)
	l.pivot_offset = Vector2(16, 20)
	l.scale = Vector2.ONE * 1.5
	add_child(l)
	var t := create_tween().set_parallel().set_ease(Tween.EASE_OUT).set_trans(Tween.TRANS_QUAD)
	t.tween_property(l, "position:y", at.y - 70, 1.3)
	t.tween_property(l, "scale", Vector2.ONE, 1.3)
	t.tween_property(l, "modulate:a", 0.0, 1.3).set_ease(Tween.EASE_IN)
	t.chain().tween_callback(l.queue_free)

## A small card with its art, its name and a word under it, for the flights.
func _ghost(card: String, title: String, word: String, color: Color) -> Control:
	var p := PanelContainer.new()
	p.custom_minimum_size = Vector2(140, 196)
	p.size = Vector2(140, 196)
	var s := GradientBox.new()
	s.border_color = color
	s.border_width = 3
	s.radius = 12
	s.shadow_size = 14
	for side in 4:
		s.set_content_margin(side, 8)
	p.add_theme_stylebox_override("panel", s)
	var c := VBoxContainer.new()
	p.add_child(c)
	var art := TextureRect.new()
	art.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	art.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	art.custom_minimum_size.y = 112
	art.texture = Pictures.art(card) if card else null
	c.add_child(art)
	for t: Array in [[title, "Bold", 14], [word, "Small", 11]]:
		var l := SpellBoxes._label(t[0], t[1], t[2])
		l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		l.custom_minimum_size.x = 120
		c.add_child(l)
	for n: Control in p.find_children("*", "Control", true, false) + [p]:
		n.mouse_filter = MOUSE_FILTER_IGNORE
	p.pivot_offset = Vector2(70, 98)
	add_child(p)
	p.reset_size()
	return p

func _go(t: Tween, p: Control, to: Vector2, scale_: float, alpha: float, time: float, ease_ := Tween.EASE_IN_OUT) -> void:
	t.set_ease(ease_).set_trans(Tween.TRANS_QUAD)
	t.tween_property(p, "position", to - Vector2(70, 98), time)
	t.parallel().tween_property(p, "scale", Vector2.ONE * scale_, time)
	t.parallel().tween_property(p, "modulate:a", alpha, time)

## A spell goes to the stack: big in the middle for a moment.
func fly(card: String, title: String, word: String, color: Color, from: Vector2, to: Vector2) -> void:
	var p := _ghost(card, title, word, color)
	p.position = from - Vector2(70, 98)
	p.scale = Vector2.ONE * 0.45
	p.modulate.a = 0.9
	var t := create_tween()
	var middle := size / 2
	_go(t, p, middle, 1.4, 1.0, FLY * 0.35, Tween.EASE_OUT)
	t.tween_interval(FLY * 0.35)
	_go(t, p, to, 0.32, 0.7, FLY * 0.3, Tween.EASE_IN)
	t.tween_callback(p.queue_free)

func mill(card: String, title: String, color: Color, from: Vector2, to: Vector2, wait: float, landed: Callable) -> void:
	var p := _ghost(card, title, "Milled", color)
	p.position = from - Vector2(70, 98)
	p.scale = Vector2.ONE * 0.3
	p.modulate.a = 0
	var t := create_tween()
	t.tween_interval(wait)
	_go(t, p, from, 0.34, 1.0, MILL * 0.1)
	_go(t, p, Vector2((from.x + to.x) / 2, minf(from.y, to.y) - 70), 0.5, 1.0, MILL * 0.4)
	_go(t, p, to, 0.32, 1.0, MILL * 0.5)
	t.tween_callback(landed)
	t.tween_callback(p.queue_free)

## The card that stopped another one from arriving.
func flash(card: String, title: String, word: String, color: Color, wait: float) -> void:
	var p := _ghost(card, title, word, color)
	p.position = size / 2 - Vector2(70, 98)
	p.scale = Vector2.ONE * 0.5
	p.modulate.a = 0
	var t := create_tween()
	t.tween_interval(wait)
	_go(t, p, size / 2, 1.4, 1.0, FLASH * 0.2, Tween.EASE_OUT)
	t.tween_interval(FLASH * 0.6)
	_go(t, p, size / 2, 1.2, 0.0, FLASH * 0.2)
	t.tween_callback(p.queue_free)
