@tool
class_name Badge
extends Control
## A round number: power (bronze / silver / gold = below / equal to / above what is printed) or HP (red / blue / green).

const POWER := [[Color("cd7f32"), Color("5e3410")], [Color("cfd3da"), Color("4b505b")], [Color("ffd34d"), Color("7a5a00")]]
const HP := [[Color("e04848"), Color("6e1212")], [Color("3f7fd8"), Color("143672")], [Color("3fb26a"), Color("12522b")]]
const PLAIN := [Color("1d2230"), Color("5a6378")]

@export var text := "3": set = _set_text
@export var fill := Color("3f7fd8")
@export var line := Color("143672")

static var _discs := {}

func _set_text(x: String) -> void:
	text = x
	queue_redraw()

## n = [now, printed]
func show_number(n: Array, power: bool) -> void:
	visible = not n.is_empty()
	if visible:
		var c: Array = colors(n, power)
		fill = c[0]
		line = c[1]
		text = str(n[0])

static func colors(n: Array, power: bool) -> Array:
	return (POWER if power else HP)[0 if n[0] < n[1] else 1 if n[0] == n[1] else 2]

func _draw() -> void:
	var r := minf(size.x, size.y) / 2
	var c := size / 2
	draw_circle(c, r * 0.97, Color.WHITE, true, -1, true)
	draw_circle(c, r * 0.95, line, true, -1, true)
	draw_circle(c, r * 0.8, fill, true, -1, true)
	var font := get_theme_font("font", "Bold")
	var s := int(r * (0.62 if text.length() > 3 else 0.8 if text.length() > 2 else 1.1))
	if s < 4:
		return
	var at := Vector2(0, c.y + (font.get_ascent(s) - font.get_descent(s)) / 2)
	draw_string_outline(font, at, text, HORIZONTAL_ALIGNMENT_CENTER, size.x, s, maxi(1, int(r * 0.14)), Color(0, 0, 0, 0.8))
	draw_string(font, at, text, HORIZONTAL_ALIGNMENT_CENTER, size.x, s, Color.WHITE)

## The same disc without a number, for the 3D board.
static func disc(fill_: Color, line_: Color) -> Texture2D:
	var key := fill_.to_html() + line_.to_html()
	if _discs.has(key):
		return _discs[key]
	const N := 96
	var image := Image.create_empty(N, N, false, Image.FORMAT_RGBA8)
	for y in N:
		for x in N:
			var d := Vector2(x + 0.5 - N / 2.0, y + 0.5 - N / 2.0).length() / (N / 2.0)
			var c := fill_.lerp(line_, smoothstep(0.80, 0.83, d)).lerp(Color.WHITE, smoothstep(0.93, 0.955, d))
			c.a = 1.0 - smoothstep(0.96, 0.99, d)
			image.set_pixel(x, y, c)
	image.generate_mipmaps()
	_discs[key] = ImageTexture.create_from_image(image)
	return _discs[key]
