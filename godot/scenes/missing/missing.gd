extends Control
## What each card, boss and stage still needs in a style: its model, animations, picture, effects, sounds. Only when the project runs
## from Godot. ✓ = the style has its own, • = it uses the default style's, – = a placeholder or nothing.

const KINDS := ["Cards", "Bosses", "Stages", "Shared things"]
const EFFECTS := ["cast", "resolve", "enter", "attack", "hit", "dies"]
const SHARED := {"Board": ["board/table", "board/zone", "board/pile", "board/hand", "board/role", "board/sword", "materials/zone", "materials/glow", "ui/card_face"],
	"Effects": ["effects/cast", "effects/activate", "effects/resolve", "effects/counter", "effects/enter", "effects/attack", "effects/attack_lands", "effects/hit", "effects/heal", "effects/dies"],
	"Sounds": ["sounds/button", "sounds/draw", "sounds/question", "sounds/turn", "sounds/cast", "sounds/activate", "sounds/resolve", "sounds/counter", "sounds/enter",
		"sounds/attack", "sounds/attack_lands", "sounds/hit", "sounds/heal", "sounds/dies", "sounds/win", "sounds/lose", "sounds/draw_game"],
	"Music": ["music/menu", "music/battles", "music/battle"]}
const GOOD := Color("6fd08c")
const DEFAULT := Color("d9b44a")
const NONE := Color("8a93a8")

var _style := "default"
var _kind := 0

func _ready() -> void:
	%Leave.pressed.connect(func() -> void: get_tree().change_scene_to_file("res://scenes/menu/menu.tscn"))
	_style = Assets.style
	for s: Dictionary in Assets.styles:
		%Style.add_item(s.name)
		if s.id == _style:
			%Style.select(%Style.item_count - 1)
	%Style.item_selected.connect(func(i: int) -> void:
		_style = Assets.styles[i].id
		_show())
	for k: String in KINDS:
		%Kind.add_item(k)
	%Kind.item_selected.connect(func(i: int) -> void:
		_kind = i
		_show())
	%Search.text_changed.connect(func(_t: String) -> void: _show())
	%OnlyMissing.toggled.connect(func(_on: bool) -> void: _show())
	%List.cell_selected.connect(_tell)
	%Copy.pressed.connect(func() -> void: DisplayServer.clipboard_set(%File.text))
	%Folder.pressed.connect(func() -> void:
		var folder := ProjectSettings.globalize_path("res://" + str(%File.text).get_base_dir())
		DirAccess.make_dir_recursive_absolute(folder)
		OS.shell_open(folder))
	_show()

## [name, [[column, sign, colour, the file to make]]]
func _rows() -> Array:
	var out := []
	match _kind:
		0:
			for c: Dictionary in Library.files():
				if c.frame != "character":
					out.append([c.name, _card(c)])
		1:
			for a: Dictionary in Library.avatars:
				out.append([a.name, [_thing("Picture", "avatars/" + a.id, ".png")]])
		2:
			for s: Dictionary in Library.stages:
				out.append([s.name, [_thing("Table", "board/tables/" + s.id, ".tscn"), _thing("Music", "music/" + s.id, ".ogg")]])
		3:
			for group: String in SHARED:
				for x: String in SHARED[group]:
					out.append([x.get_file().capitalize() + " (" + group.to_lower() + ")", [_thing("File", x, {"Board": ".tscn", "Effects": ".tscn", "Sounds": ".ogg", "Music": ".ogg"}[group])]])
	if _kind < 3:
		out.sort_custom(func(a: Array, b: Array) -> bool: return a[0] < b[0])
	return out

func _thing(column: String, asset: String, ext: String) -> Array:
	var file := "assets/styles/%s/%s%s" % [_style, asset, ".tres" if asset.begins_with("materials/") else ext]
	var own := Assets.own_path(asset, _style)
	if own:
		return [column, "✓", GOOD, own.trim_prefix("res://")]
	if _style != "default" and Assets.own_path(asset, "default"):
		return [column, "•", DEFAULT, file]
	return [column, "–", NONE, file]

func _card(c: Dictionary) -> Array:
	var id: String = c.id
	var model := _thing("Model", "cards/" + id, ".glb")
	var out := [model]
	var names := []
	if model[1] != "–":
		var node := (Assets._read(Assets.own_path("cards/" + id, _style if model[1] == "✓" else "default")) as PackedScene)
		var made: Node = node.instantiate() if node else null
		if made:
			names = Assets.ANIMATIONS.filter(func(a: String) -> bool: return Assets.has_animation(made, a))
			made.free()
	if c.frame != "spell":
		var all: int = Assets.ANIMATIONS.size()
		var lacks: Array = Assets.ANIMATIONS.filter(func(a: String) -> bool: return not a in names)
		out.append(["Animations", "%d/%d" % [names.size(), all], GOOD if lacks.is_empty() else DEFAULT if names else NONE, "in the model: " + (", ".join(lacks) if lacks else "all there")])
	else:
		out.append(["Animations", "", NONE, ""])
	out.append(_thing("Picture", "cards/" + id + "_picture", ".png"))
	for x: Array in [["Effects", "effects/", ".tscn"], ["Sounds", "sounds/", ".ogg"]]:
		var own := EFFECTS.filter(func(e: String) -> bool: return Assets.own_path(x[1] + id + "_" + e, _style) != "")
		out.append([x[0], str(own.size()) if own else "–", GOOD if own else NONE, "assets/styles/%s/%s%s_resolve%s" % [_style, x[1], id, x[2]]])
	return out

func _show() -> void:
	%List.clear()
	var q: String = %Search.text.strip_edges().to_lower()
	var rows := _rows()
	var columns: Array = rows[0][1].map(func(x: Array) -> String: return x[0]) if rows else []
	%List.columns = maxi(1, columns.size() + 1)
	for k in columns.size() + 1:
		%List.set_column_title(k, columns[k - 1] if k else "Name")
		%List.set_column_expand(k, k == 0)
		%List.set_column_custom_minimum_width(k, 300 if k == 0 else 130)
		%List.set_column_title_alignment(k, HORIZONTAL_ALIGNMENT_CENTER if k else HORIZONTAL_ALIGNMENT_LEFT)
	var root: TreeItem = %List.create_item()
	var done := 0
	for r: Array in rows:
		var ok: bool = r[1][0][1] == "✓"
		done += 1 if ok else 0
		if q and not r[0].to_lower().contains(q) or ok and %OnlyMissing.button_pressed:
			continue
		var line: TreeItem = %List.create_item(root)
		line.set_text(0, r[0])
		line.set_selectable(0, false)
		for k in r[1].size():
			var x: Array = r[1][k]
			line.set_text(k + 1, x[1])
			line.set_text_alignment(k + 1, HORIZONTAL_ALIGNMENT_CENTER)
			line.set_custom_color(k + 1, x[2])
			line.set_metadata(k + 1, [r[0], x])
			line.set_selectable(k + 1, x[1] != "")
	%Sum.text = "%d of %d have their own %s in this style" % [done, rows.size(), str(columns[0]).to_lower() if columns else "file"]
	%File.text = ""
	%About.text = "Click a sign to see which file it is.   ✓ its own   • from the default style   – a placeholder or nothing"

func _tell() -> void:
	var m: Variant = %List.get_selected().get_metadata(%List.get_selected_column())
	if m == null:
		return
	%About.text = "%s: %s" % [m[0], m[1][0]]
	%File.text = m[1][3]
