class_name CardRow
extends Button
## A card as a line of a list: its art, its name, a few words under it.

var number := ""
var sub := ""
var kind := ""
var tint := Color("2c3c80")
var ring := Color.TRANSPARENT
var color := Color("888888")
var card_id := ""
var title := ""
var big := false  ## the fusion panel's unit
var struck := false
var extra: Control  ## something more under the words (a spell's text)

var _art: TextureRect
var _under: Label

func show_card(id: String, name_: String, c: Color) -> void:
	card_id = id
	title = name_
	color = c

func _ready() -> void:
	flat = true
	focus_mode = FOCUS_NONE
	size_flags_horizontal = SIZE_EXPAND_FILL
	var row := HBoxContainer.new()
	row.mouse_filter = MOUSE_FILTER_IGNORE
	row.add_theme_constant_override("separation", 8)
	row.set_anchors_and_offsets_preset(PRESET_FULL_RECT, PRESET_MODE_MINSIZE, 4)
	add_child(row)
	if number:
		var n := SpellBoxes._label(number, "Bold", 12)
		n.custom_minimum_size.x = 18
		n.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
		row.add_child(n)
	if card_id or color != Color("888888"):
		_art = TextureRect.new()
		_art.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		_art.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
		_art.custom_minimum_size = Vector2(96, 96) if big else Vector2(34, 42)
		_art.mouse_filter = MOUSE_FILTER_IGNORE
		_art.texture = Pictures.art(card_id) if card_id else null
		_art.draw.connect(func() -> void: _art.draw_rect(Rect2(Vector2.ZERO, _art.size), color, false, 1))
		row.add_child(_art)
		if card_id and _art.texture == null:
			Pictures.made.connect(_made)
	var column := VBoxContainer.new()
	column.mouse_filter = MOUSE_FILTER_IGNORE
	column.alignment = BoxContainer.ALIGNMENT_CENTER
	column.size_flags_horizontal = SIZE_EXPAND_FILL
	column.add_theme_constant_override("separation", 1)
	row.add_child(column)
	for t: Array in [[title, "Bold", 13], [sub, "Small", 11]]:
		if t[0]:
			var l := SpellBoxes._label(t[0], t[1], t[2])
			l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			column.add_child(l)
	if extra:
		column.add_child(extra)
		for c in extra.find_children("*", "Control", true, false) + [extra]:
			c.mouse_filter = MOUSE_FILTER_IGNORE
	if kind:
		row.add_child(SpellBoxes._label(kind, "Tiny", 10))
	row.minimum_size_changed.connect(func() -> void: custom_minimum_size.y = row.get_combined_minimum_size().y + 8)
	custom_minimum_size.y = row.get_combined_minimum_size().y + 8
	mouse_entered.connect(queue_redraw)
	mouse_exited.connect(queue_redraw)

func _made(key: String) -> void:
	if key == "art:" + card_id:
		_art.texture = Pictures.art(card_id)

func _draw() -> void:
	var r := Rect2(Vector2.ZERO, size)
	var hot := is_hovered() and not disabled
	GradientBox.fill(get_canvas_item(), r, tint.lightened(0.14 if not hot else 0.25), Color(tint.darkened(0.18), tint.a), 180, 7)
	var s := StyleBoxFlat.new()
	s.draw_center = false
	s.set_corner_radius_all(7)
	s.set_border_width_all(2 if ring.a > 0 or hot else 1)
	s.border_color = ring if ring.a > 0 else Color("c9a54a") if hot else Color("c9a54a", 0.5)
	draw_style_box(s, r)
	if struck:
		draw_line(Vector2(50, size.y / 2), Vector2(size.x - 10, size.y / 2), Color(1, 1, 1, 0.6), 1)
