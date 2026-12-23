class_name DeckCell
extends Control
## A place of the deck grid: a card with its art, its name and its number, or empty. Cards are dragged from place to place.

signal clicked(right: bool)
signal dropped(data: Dictionary)

var id := ""
var title := ""
var number := ""
var sub := ""
var color := Color("888888")
var picked := false
var first := false  ## the deck's avatar, at the start of the avatar row
var from := ""  ## the grid it belongs to: main, extra, avatars

var _press := Vector2.INF

func _ready() -> void:
	clip_contents = true
	Pictures.made.connect(func(key: String) -> void:
		if key == "art:" + id:
			queue_redraw())
	mouse_entered.connect(queue_redraw)
	mouse_exited.connect(queue_redraw)

func show_card(card: String, name_: String, c: Color) -> void:
	id = card
	title = name_
	color = c
	queue_redraw()

func _draw() -> void:
	var r := Rect2(Vector2.ZERO, size)
	var s := StyleBoxFlat.new()
	s.set_corner_radius_all(5)
	s.bg_color = Color(0.5, 0.5, 0.5, 0.08 if id == "" else 0.18)
	if first or picked:
		s.bg_color = Color("c9a54a", 0.2)
	if id:
		s.border_width_left = 4
		s.border_color = color
	draw_style_box(s, r)
	if id == "":
		return
	var small := size.y < 34
	var words := 0 if small else 13 if sub == "" else 24
	var art := Pictures.art(id)
	var room := Rect2(4, 1, size.x - 5, size.y - words - 2)
	if art:
		var k := minf(room.size.x / art.get_width(), room.size.y / art.get_height())
		var box := art.get_size() * k
		draw_texture_rect(art, Rect2(room.position + (room.size - box) / 2, box), false)
	elif from == "avatars":  # no picture: a figure
		var k := room.size.y / 40
		var c := room.get_center()
		draw_circle(c + Vector2(0, -7) * k, 8 * k, Color(color, 0.7), true, -1, true)
		var body := PackedVector2Array()
		for i in 15:
			body.append(c + Vector2(cos(PI + PI * i / 14) * 14, 17 + sin(PI + PI * i / 14) * 13) * k)
		draw_colored_polygon(body, Color(color, 0.7))
	if not small:
		var font := get_theme_font("font", "Label")
		var f := clampi(int(size.x / 8.5), 7, 11)
		var y := size.y - 4 - (11 if sub else 0)
		var w := font.get_string_size(title, HORIZONTAL_ALIGNMENT_LEFT, -1, f).x
		draw_string(font, Vector2(6, y), title, HORIZONTAL_ALIGNMENT_CENTER if w < size.x - 8 else HORIZONTAL_ALIGNMENT_LEFT, size.x - 8, f, Color("ece6d4"))
		if sub:
			draw_string(font, Vector2(6, size.y - 4), sub, HORIZONTAL_ALIGNMENT_CENTER, size.x - 8, 9, Color("ece6d4", 0.7))
		if number:
			draw_string(font, Vector2(7, 10), number, HORIZONTAL_ALIGNMENT_LEFT, -1, 8, Color("ece6d4", 0.6))
	if picked or get_global_rect().has_point(get_global_mouse_position()):
		var ring := StyleBoxFlat.new()
		ring.draw_center = false
		ring.set_corner_radius_all(5)
		ring.set_border_width_all(2)
		ring.border_color = Color("c9a54a") if picked else Color("3fe07a") if get_viewport().gui_is_dragging() else Color("ece6d4", 0.6)
		draw_style_box(ring, r)

func _gui_input(event: InputEvent) -> void:
	if event is InputEventMouseButton:
		if event.button_index == MOUSE_BUTTON_LEFT:
			if event.pressed:
				_press = event.position
				if event.double_click and DisplayServer.is_touchscreen_available():
					clicked.emit(true)
					_press = Vector2.INF
			elif _press.distance_to(event.position) < 8:
				clicked.emit(false)
		elif event.button_index == MOUSE_BUTTON_RIGHT and event.pressed:
			clicked.emit(true)

func _get_drag_data(_at: Vector2) -> Variant:
	if id == "" or from == "avatars":
		return null
	set_drag_preview(preview(id, title, color))
	return {"card": id, "from": from, "at": get_index()}

static func preview(card: String, name_: String, c: Color) -> Control:
	var ghost := DeckCell.new()
	ghost.show_card(card, name_, c)
	ghost.size = Vector2(64, 72)
	ghost.position = Vector2(-32, -36)
	ghost.modulate.a = 0.9
	var hold := Control.new()
	hold.add_child(ghost)
	return hold

func _can_drop_data(_at: Vector2, data: Variant) -> bool:
	queue_redraw()
	return data is Dictionary and data.has("card") and from != "avatars"

func _drop_data(_at: Vector2, data: Variant) -> void:
	dropped.emit(data)
