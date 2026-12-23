class_name SpellBoxes
extends VBoxContainer
## The text of a card: one coloured box for each spell. Three ways to read it, kept in the settings: written (the card's own words),
## generated (what the rules read), nodes (the spell as it is built).

const MODES := ["written", "generated", "nodes"]
const COLORS := {"default": Color("9aa3b8"), "activate": Color("4f8fe8"), "trigger": Color("e8923a"), "passive": Color("a56be0"),
	"condition": Color("d9b44a"), "materials": Color("ea7bb0")}
const MET := Color("6fd08c")
const UNMET := Color("ef6f6f")

static func mode() -> String:
	var m := str(Settings.get_value("card_text"))
	return m if m in MODES else "written"

static func next_mode() -> void:
	Settings.put("card_text", MODES[(MODES.find(mode()) + 1) % MODES.size()])

## marks: what the rules say of each box now ({if: {ok, nums}, cost}), or empty. how: one of MODES, "" = the one in the settings
func show_boxes(boxes: Array, marks: Array = [], how := "") -> void:
	for n in get_children():
		n.queue_free()
	for i in boxes.size():
		var m: Variant = marks[i] if i < marks.size() else null
		add_child(_box(boxes[i], m if m is Dictionary else {}, how if how else mode()))

func _box(b: Dictionary, marks: Dictionary, how: String) -> Control:
	var color: Color = COLORS.get(b.kind, COLORS.default)
	var out := PanelContainer.new()
	out.add_theme_stylebox_override("panel", frame(color))
	var column := VBoxContainer.new()
	column.add_theme_constant_override("separation", 3)
	out.add_child(column)
	var head := HFlowContainer.new()
	column.add_child(head)
	var name_ := _label(str(b.label) + (" · " + str(b.name) if b.get("name") else ""), "Bold", 11)
	name_.add_theme_color_override("font_color", color.lerp(Color.WHITE, 0.25))
	name_.size_flags_horizontal = SIZE_EXPAND_FILL
	head.add_child(name_)
	if not b.get("head", []).is_empty():
		head.add_child(_label(" · ".join(b.head), "Small", 11))
	if how == "nodes" and b.get("nodes"):
		for n: Dictionary in b.nodes:
			var l := _label("  ".repeat(maxi(0, int(n.d) - 1)) + str(n.t), "Bold" if n.d == 0 else "", 11)
			l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			column.add_child(l)
	elif how == "written" and b.get("written"):
		var l := _label(str(b.written), "", 13)
		l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		column.add_child(l)
	else:
		for line: Dictionary in b.lines:
			column.add_child(_line(line, marks, color))
		return out
	var row := _marks(marks)
	if row:
		column.add_child(row)
	return out

static func frame(color: Color) -> StyleBoxFlat:
	var s := StyleBoxFlat.new()
	s.bg_color = Color(color, 0.14)
	s.border_color = color
	s.set_border_width_all(1)
	s.border_width_left = 4
	s.set_corner_radius_all(6)
	s.set_content_margin_all(6)
	s.content_margin_left = 10
	return s

func _line(line: Dictionary, marks: Dictionary, color: Color) -> Control:
	var l := RichTextLabel.new()
	l.bbcode_enabled = true
	l.fit_content = true
	l.mouse_filter = MOUSE_FILTER_PASS
	var text := str(line.t)
	var word := RegEx.create_from_string("^(Cost:|Effect:|If|When|Whenever|At|\\w+:)(?= )").search(text)
	var shown := text.replace("[", "[lb]")
	if word:
		shown = "[b][color=#%s]%s[/color][/b]%s" % [color.lerp(Color.WHITE, 0.25).to_html(false), word.get_string(), text.substr(word.get_end()).replace("[", "[lb]")]
	if line.k == "if" and marks.get("if") is Dictionary:
		shown = _sign(marks["if"].ok) + shown + " " + numbers(marks["if"])
	elif line.k == "cost" and marks.get("cost") != null:
		shown = _sign(marks.cost) + shown
	l.text = shown
	return l

static func _sign(ok: Variant) -> String:
	if ok is bool:
		return "[b][color=#%s]%s[/color][/b] " % [(MET if ok else UNMET).to_html(false), "✓" if ok else "✗"]
	return "[b][color=#3fe07a]?[/color][/b] "

## "You 5/8 · Foe 0/8"
static func numbers(j: Dictionary) -> String:
	var out := []
	for x: Dictionary in j.nums if j.get("nums") is Array else []:
		var who: String = {"me": "You ", "foe": "Foe "}.get(str(x.get("who", "")), "")
		out.append("%s%s%s" % [who, x.a, " (at most %s)" % x.need if x.op == "<=" else "/%s" % x.need])
	return " · ".join(out)

func _marks(marks: Dictionary) -> Control:
	var words := []
	if marks.get("if") is Dictionary:
		words.append(_sign(marks["if"].ok) + "If " + numbers(marks["if"]))
	if marks.get("cost") != null:
		words.append(_sign(marks.cost) + "Cost")
	if words.is_empty():
		return null
	var l := RichTextLabel.new()
	l.bbcode_enabled = true
	l.fit_content = true
	l.mouse_filter = MOUSE_FILTER_PASS
	l.add_theme_font_size_override("normal_font_size", 11)
	l.add_theme_font_size_override("bold_font_size", 11)
	l.text = "  ·  ".join(words)
	return l

static func _label(text: String, look: String, size: int) -> Label:
	var l := Label.new()
	l.text = text
	l.theme_type_variation = look
	l.add_theme_font_size_override("font_size", size)
	return l
