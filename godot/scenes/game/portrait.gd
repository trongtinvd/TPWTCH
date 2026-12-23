class_name Portrait
extends Control
## The round picture of a player. An own one: assets/styles/<style>/avatars/<avatar id>.png (or .svg ..); else a figure in their colour.

const LOOK := [[Color("13306e"), Color("a9c8f5")], [Color("5a1517"), Color("e7a09a")]]

var _p := 0
var _letter := "?"
var _picture: Texture2D
var _turn := false

func show_player(p: int, who: String, avatar: String, is_turn: bool) -> void:
	_p = p
	_letter = who.left(1).to_upper()
	_picture = Assets.find("avatars/" + avatar) as Texture2D if avatar else null
	_turn = is_turn
	queue_redraw()

func _process(_d: float) -> void:
	if _turn:
		queue_redraw()

func _draw() -> void:
	var r := minf(size.x, size.y) / 2
	var c := size / 2
	if _turn:
		var k := 0.5 + 0.5 * sin(Time.get_ticks_msec() * TAU / 1600.0)
		for i in 6:
			draw_arc(c, r + 1 + i * (1.0 + k), 0, TAU, 40, Color("c9a54a", (0.55 - i * 0.08) * (0.6 + 0.4 * k)), 2.5, true)
	draw_circle(c, r, LOOK[_p][0], true, -1, true)
	if _picture:
		var points := PackedVector2Array()
		var uvs := PackedVector2Array()
		for i in 40:
			var d := Vector2.from_angle(TAU * i / 40)
			points.append(c + d * (r - 1))
			uvs.append(Vector2(0.5, 0.5) + d * 0.5)
		draw_colored_polygon(points, Color.WHITE, uvs, _picture)
	else:
		var k := r / 24
		draw_circle(c + Vector2(0, -5) * k, 8 * k, LOOK[_p][1], true, -1, true)
		var body := PackedVector2Array()
		for i in 21:
			body.append(c + Vector2(cos(PI + PI * i / 20) * 15, 17 + sin(PI + PI * i / 20) * 12) * k)
		draw_colored_polygon(body, LOOK[_p][1])
		var font := get_theme_font("font", "Bold")
		var s := int(15 * k)
		var at := Vector2(0, c.y + 20.5 * k)
		draw_string_outline(font, at, _letter, HORIZONTAL_ALIGNMENT_CENTER, size.x, s, 3, Color(0, 0, 0, 0.6))
		draw_string(font, at, _letter, HORIZONTAL_ALIGNMENT_CENTER, size.x, s)
	draw_arc(c, r - 1, 0, TAU, 40, Color("c9a54a"), 2.5, true)
