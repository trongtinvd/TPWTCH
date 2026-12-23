@tool
class_name CardPaper
extends Control
## What a card is printed on: the colour of its kind running into navy, a fine lattice, a gold double frame, a name banner, the window
## of the art. "back" = the back of every card: a house in a ring of rays. Drawn for a card of 320 x 460 and scaled to any size.

@export var back := false: set = _set_back
@export var color := Color("f0821e"): set = _set_color  ## the kind of the card
@export var navy := Color("0b0f26")
@export var navy_light := Color("1d2550")
@export var gold := Color("c9a54a")

const W := 320.0
const H := 460.0

static var _rays: GradientTexture2D

func _set_back(x: bool) -> void:
	back = x
	queue_redraw()

func _set_color(x: Color) -> void:
	color = x
	queue_redraw()

func _draw() -> void:
	draw_set_transform(Vector2.ZERO, 0.0, size / Vector2(W, H))
	if back:
		_draw_back()
	else:
		_draw_front()

func _lattice(alpha: float, step: float, width: float) -> void:
	var line := Color(gold, alpha)
	var i := -H
	while i < W + H:
		for way in 2:
			var a := Vector2(i, 0 if way == 0 else H)
			var b := Vector2(i + H, H if way == 0 else 0)
			var cut_a := a.lerp(b, clampf(-a.x / H, 0, 1))
			var cut_b := a.lerp(b, clampf((W - a.x) / H, 0, 1))
			if cut_a.x < cut_b.x:
				draw_line(cut_a, cut_b, line, width)
		i += step

func _glow(rect: Rect2, inside: Color, outside: Color) -> void:
	draw_rect(rect, outside)
	if _rays == null:
		_rays = GradientTexture2D.new()
		_rays.gradient = Gradient.new()
		_rays.gradient.set_color(0, Color.WHITE)
		_rays.gradient.set_color(1, Color(1, 1, 1, 0))
		_rays.fill = GradientTexture2D.FILL_RADIAL
		_rays.fill_from = Vector2(0.5, 0.5)
		_rays.fill_to = Vector2(0.5, -0.2)
		_rays.width = 128
		_rays.height = 128
	draw_texture_rect(_rays, rect, false, inside)

func _diamond(at: Vector2, w: float, h: float) -> void:
	draw_colored_polygon(PackedVector2Array([at + Vector2(0, -h), at + Vector2(w, 0), at + Vector2(0, h), at + Vector2(-w, 0)]), gold)

func _draw_front() -> void:
	var middle := H * 0.55
	draw_polygon(PackedVector2Array([Vector2(0, 0), Vector2(W, 0), Vector2(W, middle), Vector2(0, middle)]), PackedColorArray([color, color, navy, navy]))
	draw_rect(Rect2(0, middle, W, H - middle), navy)
	_lattice(0.08, 28, 2)
	draw_rect(Rect2(12, 12, W - 24, H - 24), gold, false, 10)
	draw_rect(Rect2(26, 26, W - 52, H - 52), gold, false, 3)
	draw_rect(Rect2(26, 26, W - 52, 64), Color(0.02, 0.03, 0.086, 0.72))
	draw_rect(Rect2(26, 88, W - 52, 3), gold)
	_glow(Rect2(46, 108, W - 92, W - 92), color, navy)
	draw_rect(Rect2(46, 108, W - 92, W - 92), gold, false, 4)
	for x in [44.0, W - 44]:
		_diamond(Vector2(x, H - 44), 8, 12)

func _draw_back() -> void:
	draw_set_transform(Vector2.ZERO, 0.0, size / Vector2(160, 230))
	_glow(Rect2(0, 0, 160, 230), navy_light, navy)
	var c := Vector2(80, 115)
	draw_set_transform(Vector2.ZERO, 0.0, size / Vector2(W, H))
	_lattice(0.13, 28, 2)
	draw_set_transform(Vector2.ZERO, 0.0, size / Vector2(160, 230))
	draw_rect(Rect2(6, 6, 148, 218), gold, false, 5)
	draw_rect(Rect2(13, 13, 134, 204), gold, false, 1.5)
	for i in 16:
		var a := Vector2.from_angle(TAU * i / 16)
		draw_line(c + a * 30, c + a * 52, Color(gold, 0.35), 2, true)
	draw_circle(c, 27, navy)
	draw_arc(c, 27, 0, TAU, 48, gold, 3, true)
	draw_colored_polygon(PackedVector2Array([c + Vector2(-13, 12), c + Vector2(-13, -1), c + Vector2(0, -13), c + Vector2(13, -1), c + Vector2(13, 12)]), gold)
	draw_rect(Rect2(c.x - 3.5, c.y + 2, 7, 10), navy)
	for x in [-1, 1]:
		for y in [-1, 1]:
			_diamond(c + Vector2(x * 54, y * 89), 5, 7)
