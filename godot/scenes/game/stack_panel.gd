class_name StackPanel
extends PanelContainer
## The stack (the newest at the bottom: it resolves first), and on its other side the log of the game.

signal picked(id: String)
signal hovered(id: Variant)
signal export_wanted

const LOG_LINES := 400
const ROLES := {"value": "Value", "combat": "Combat", "passing": "Passing"}

var _view := {}
var _names := ["", ""]
var _entries := []
var _logged := 0

func _ready() -> void:
	%Flip.pressed.connect(func() -> void: _turn(not %Log.visible))
	%Events.pressed.connect(func() -> void:
		Settings.put("all_events", not Settings.get_value("all_events"))
		show_log(_entries, true))
	%Export.pressed.connect(func() -> void: export_wanted.emit())
	_turn(false)

func _turn(to_log: bool) -> void:
	%Log.visible = to_log
	%StackScroll.visible = not to_log
	%Events.visible = to_log
	%Export.visible = to_log
	_title()

func _title() -> void:
	%Title.text = "Log" if %Log.visible else "Stack · " + ("bottom resolves first" if _view.get("stack") else "empty")
	%Events.modulate = Color("ffd34d") if Settings.get_value("all_events") else Color.WHITE

func show_stack(v: Dictionary, names: Array, marks: Dictionary) -> void:
	_view = v
	_names = names
	_title()
	for n in %Rows.get_children():
		n.queue_free()
	for i in range(v.stack.size() - 1, -1, -1):
		%Rows.add_child(_row(v.stack[i], i == 0, marks.get(v.stack[i], "")))
	await get_tree().process_frame
	%StackScroll.scroll_vertical = 100000

func _row(id: String, top: bool, mark: String) -> Control:
	var o := Words.object(_view, id)
	var source := o if o.get("cardId") else Words.object(_view, o.get("source"))
	var mine: bool = o.get("controller") == 0
	var b := PanelContainer.new()
	var s := StyleBoxFlat.new()
	s.bg_color = Color(1, 1, 1, 0.05)
	s.set_corner_radius_all(7)
	s.border_color = Words.COLORS[Words.look(source)]
	s.set_content_margin_all(7)
	if mine:
		s.border_width_left = 6
		s.content_margin_left = 13
	else:
		s.border_width_right = 6
		s.content_margin_right = 13
	b.add_theme_stylebox_override("panel", s)
	b.size_flags_horizontal = SIZE_SHRINK_BEGIN if mine else SIZE_SHRINK_END
	b.custom_minimum_size.x = 165
	b.set_meta("id", id)
	var column := VBoxContainer.new()
	column.add_theme_constant_override("separation", 2)
	b.add_child(column)
	var kind := "Attack (no HP)"
	if o.type != "attack":
		if o.get("role"):
			kind = ROLES[o.role] + " spell (no HP)"
		else:
			kind = "%s · HP %s" % [{"card": "Spell", "trigger": "Trigger"}.get(o.type, "Ability"), o.stackHp]
			if o.get("stackHp") != null and o.stackHp <= -1:
				kind += " ✖ countered when it would resolve"
	var lines := [[str(o.get("name", "a hidden spell")), "Bold", 13], ["%s  ·  %s" % [kind, _names[o.controller]], "Small", 12]]
	if o.get("by"):
		lines.append(["Set off by " + ", ".join(o.by.map(func(x: Dictionary) -> String: return str(x.name))), "Small", 11])
	for l: Array in lines:
		var label := SpellBoxes._label(l[0], l[1], l[2])
		label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		label.custom_minimum_size.x = 144
		label.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT if mine else HORIZONTAL_ALIGNMENT_RIGHT
		column.add_child(label)
	if top or mark:
		var ring := Panel.new()
		var r := StyleBoxFlat.new()
		r.draw_center = false
		r.set_border_width_all(2)
		r.set_corner_radius_all(7)
		r.set_expand_margin_all(7)
		if mine:
			r.expand_margin_left = 7
		r.border_color = {"option": Color("ff3b3b"), "picked": Color("3fe07a")}.get(mark, Color("c9a54a"))
		ring.add_theme_stylebox_override("panel", r)
		ring.mouse_filter = MOUSE_FILTER_IGNORE
		b.add_child(ring)
	b.gui_input.connect(func(e: InputEvent) -> void:
		if e is InputEventMouseButton and e.pressed and e.button_index == MOUSE_BUTTON_LEFT:
			picked.emit(id))
	b.mouse_entered.connect(func() -> void: hovered.emit(id))
	b.mouse_exited.connect(func() -> void: hovered.emit(null))
	return b

## Where the row of a stack object is on the screen; null = not there.
func row_place(id: String) -> Variant:
	if %StackScroll.visible:
		for n: Control in %Rows.get_children():
			if n.get_meta("id") == id and not n.is_queued_for_deletion():
				return n.get_global_rect().get_center()
	return null

func show_log(entries: Array, again := false) -> void:
	_entries = entries
	if again or _logged > entries.size():
		%Log.clear()
		_logged = 0
		_title()
	var everything: bool = Settings.get_value("all_events")
	for i in range(_logged, entries.size()):
		var e: Dictionary = entries[i]
		for line: String in e.words.get("start", []):
			_line(line, "opaque")
		if e.words.say:
			_line(e.words.say, "8db8f5" if e.p == 0 else "f0a09c")
		if everything:
			for line: String in e.words.get("debug", []):
				_line(line, "aab0c8", 10)
		else:
			for k in e.words.ev.size():
				if not k in e.words.minor:
					_line("   " + e.words.ev[k], "ffd34d" if str(e.words.ev[k]).begins_with("—") else "c4c0b4", 11)
	_logged = entries.size()

func _line(t: String, color: String, size := 12) -> void:
	%Log.append_text("[font_size=%d]%s%s%s[/font_size]\n" % [size, "" if color == "opaque" else "[color=#%s]" % color, t.replace("[", "[lb]"), "" if color == "opaque" else "[/color]"])
	if %Log.get_paragraph_count() > LOG_LINES:
		%Log.remove_paragraph(0)
