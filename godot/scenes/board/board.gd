class_name Board3D
extends Node3D
## The table: ten zones for each player, the piles beside them, the summons standing on them. It draws a seat's view and tells what
## was clicked; what a click means is the game screen's business.
## The look: assets/styles/<style>/board/table (everything around: ground, sky, light), board/zone and board/pile (one tile each).

signal clicked(id: Variant, zone: Variant)  ## a summon and / or its zone
signal pile_clicked(player: int, pile: String)
signal role_clicked(role: String)

@export var tile := Vector2(2.0, 2.8)
@export var column_step := 2.3
@export var row_step := 3.05
@export var gap := 1.9  ## between the two halves
@export var side := 7.2  ## where the piles are

var view := {}
var pieces := {}  # id -> Piece
var _zones := {}  # key -> MeshInstance3D
var _piles := {}  # "0gy" -> {tile, label, top}
var _roles := {}
var _scenery: Node
var _camera: Camera3D
var _press := Vector2.INF

func _ready() -> void:
	_camera = $Camera
	_build()
	Assets.style_changed.connect(_restyle)
	get_viewport().size_changed.connect(_frame)
	_frame()

func _restyle() -> void:
	for p: Piece in pieces.values():
		p.queue_free()
	pieces.clear()
	for n in $Tiles.get_children():
		n.queue_free()
	_build()
	if view:
		show_view(view, true)

func _build() -> void:
	if _scenery:
		_scenery.queue_free()
	_scenery = Assets.make("board/table")
	if _scenery == null:
		_scenery = preload("res://scenes/board/table.tscn").instantiate()
	add_child(_scenery)
	_zones.clear()
	_piles.clear()
	for owner_ in 2:
		for row in ["f", "b"]:
			for column in 5:
				var key := "z%d%s%d" % [owner_, row, column]
				_zones[key] = _tile("board/zone", tile, {"zone": key})
		for pile in ["deck", "gy", "exile", "extra"]:
			var t := _tile("board/pile", Vector2(1.7, 2.4), {"pile": pile, "player": owner_})
			var label := _text(pile.to_upper() if pile == "gy" else pile.capitalize(), 40)
			t.add_child(label)
			var top := Piece.new()
			top.visible = false
			t.add_child(top)
			_piles["%d%s" % [owner_, pile]] = {"tile": t, "label": label, "top": top}
	_roles.clear()
	for role in ["combat", "passing"]:
		var t := _tile("board/role", Vector2(4.2, 0.95), {"role": role})
		t.position = Vector3(-2.6 if role == "combat" else 2.6, 0.02, 0)
		var label := _text("", 60)
		label.position.y = 0.03
		t.add_child(label)
		_roles[role] = {"tile": t, "label": label}
	_place_tiles(0)

func _tile(asset: String, size: Vector2, meta: Dictionary) -> Node3D:
	var t := Assets.make(asset) as Node3D
	if t == null:
		t = Node3D.new()
		var mesh := MeshInstance3D.new()
		mesh.name = "Mesh"
		var plane := PlaneMesh.new()
		plane.size = size
		mesh.mesh = plane
		var m := Assets.find("materials/zone") as Material
		mesh.material_override = m.duplicate() if m else StandardMaterial3D.new()
		t.add_child(mesh)
	var body := StaticBody3D.new()
	var shape := CollisionShape3D.new()
	shape.shape = BoxShape3D.new()
	shape.shape.size = Vector3(size.x, 0.05, size.y)
	body.add_child(shape)
	body.set_meta("hit", meta)
	t.add_child(body)
	$Tiles.add_child(t)
	return t

func _text(words: String, size: int) -> Label3D:
	var l := Label3D.new()
	l.text = words
	l.font_size = size
	l.pixel_size = 0.008
	l.rotation_degrees.x = -90
	l.position.y = 0.02
	l.modulate = Color("f3e6c0")
	l.outline_size = 8
	return l

func _tint(t: Node3D, color: Color, light := 0.0) -> void:
	var mesh := t.get_node_or_null("Mesh") as MeshInstance3D
	if mesh and mesh.material_override is StandardMaterial3D:
		mesh.material_override.albedo_color = color
		mesh.material_override.emission_enabled = light > 0.0
		mesh.material_override.emission = color
		mesh.material_override.emission_energy_multiplier = light

## The seat on screen sits at the near side. Columns face each other: thumb opposite thumb.
func zone_place(key: String, seat: int) -> Vector3:
	var near := int(key[1]) == seat
	var row := 0 if key[2] == "f" else 1
	var z := gap / 2 + tile.y / 2 + row * row_step
	var x := (int(key[3]) - 2) * column_step
	return Vector3(x, 0, z if near else -z)

func _pile_place(player: int, pile: String, seat: int) -> Vector3:
	var near := player == seat
	var z: float = {"deck": 1, "extra": 1, "gy": 0, "exile": 0}[pile] * row_step + gap / 2 + tile.y / 2
	var right := pile in ["deck", "gy"]
	return Vector3((side if right == near else -side), 0, z if near else -z)

func _place_tiles(seat: int) -> void:
	for key: String in _zones:
		_zones[key].position = zone_place(key, seat)
	for key: String in _piles:
		_piles[key].tile.position = _pile_place(int(key[0]), key.substr(1), seat)

## marks: id or zone key -> "usable", "option", "picked", "selected"; roles: {combat: usable, passing: usable} (missing = no such spell)
func show_view(v: Dictionary, at_once := false, marks := {}, roles := {}) -> void:
	var other_seat: bool = not view.is_empty() and view.seat != v.seat
	at_once = at_once or view.is_empty() or other_seat
	var before := view
	view = v
	_place_tiles(v.seat)
	var here := {}
	for key: String in v.zones:
		var z: Dictionary = v.zones[key]
		var mine: bool = z.owner == v.seat
		var color := Color("2c4a86") if mine else Color("6e2f3e")
		if z.row == "back":
			color = color.darkened(0.2)
		if z.get("cloud", false):
			color = Color("07070c")
		elif not z.get("usable", true):
			color = Color("333333")
		var how: String = marks.get(key, "")
		_tint(_zones[key], {"option": Color("a83a33"), "picked": Color("2f9a57"), "usable": Color("9a7a1c")}.get(how, color), 0.5 if how else 0.0)
		var under := 0
		for x: Variant in z.supports + ([z.main] if z.main else []):
			here[x] = [zone_place(key, v.seat) + Vector3(0, 0.03, 0.22 * (z.supports.size() - under) if x != z.main else 0.0), x == z.main]
			under += 1
	for x: String in pieces.keys():
		if not here.has(x):
			pieces[x].leave()
			pieces.erase(x)
	for x: String in here:
		var o := Words.object(v, x)
		var piece: Piece = pieces.get(x)
		var new := piece == null
		if new:
			piece = Piece.new()
			$Pieces.add_child(piece)
			pieces[x] = piece
			piece.position = _from(o, v) if not at_once else here[x][0]
		piece.show_object(o, here[x][1])
		piece.go(here[x][0], at_once)
		piece.mark(marks.get(x, ""))
		if not at_once and not new:
			_hurt(Words.object(before, x), o, piece)
	for x: String in v.stack:  # a new attack: its summon jumps
		var o := Words.object(v, x)
		if o.get("type") == "attack" and not before.is_empty() and not x in before.stack and pieces.has(o.get("source")):
			var p: Piece = pieces[o.source]
			p.lunge(p.position + Vector3(0, 0, -4 if p.position.z > 0 else 4))
	for key: String in _piles:
		_show_pile(int(key[0]), key.substr(1), v)
	for role: String in _roles:
		_roles[role].tile.visible = roles.has(role)
		_roles[role].label.text = roles.get(role, {}).get("text", "")
		var can: bool = roles.get(role, {}).get("can", false)
		_tint(_roles[role].tile, Color("7a5c14") if can else Color("2b2f45"), 0.35 if can else 0.0)
		_roles[role].label.modulate = Color("fff3c8") if can else Color("8b8fa5")

func _from(o: Dictionary, v: Dictionary) -> Vector3:
	var near: bool = o.get("controller", o.get("owner", 0)) == v.seat
	return Vector3(0, 1.5, 7.5 if near else -7.5)

func _hurt(was: Dictionary, now: Dictionary, piece: Piece) -> void:
	if was.get("hp") == null or now.get("hp") == null or was.hp == now.hp or now.type != "summon":
		return
	float_text(piece.position + Vector3(0, 1.2, 0), now.hp - was.hp)
	if now.hp < was.hp:
		Assets.play(piece.model, "hit")

func float_text(at: Vector3, n: int) -> void:
	var l := _text(("+%d" if n > 0 else "%d") % n, 130)
	l.rotation = Vector3.ZERO
	l.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	l.no_depth_test = true
	l.modulate = Color("7dff9a") if n > 0 else Color("ff5a4d")
	l.position = at
	add_child(l)
	var t := create_tween().set_parallel()
	t.tween_property(l, "position:y", at.y + 1.2, 0.9)
	t.tween_property(l, "modulate:a", 0.0, 0.9).set_ease(Tween.EASE_IN)
	t.chain().tween_callback(l.queue_free)

func _show_pile(player: int, pile: String, v: Dictionary) -> void:
	var p: Dictionary = _piles["%d%s" % [player, pile]]
	var n: int = v.players[player].counts[pile]
	p.label.text = "%s  %d" % ["GY" if pile == "gy" else pile.capitalize(), n]
	p.label.position.z = 1.5
	_tint(p.tile, Color("22345e") if player == v.seat else Color("4a2433"))
	var top: Piece = p.top
	top.visible = n > 0
	if n == 0:
		return
	var list: Array = v.piles.get(pile, [[], []])[player]
	top.show_object(Words.object(v, list.back()) if not list.is_empty() and pile != "extra" else {"hidden": true}, false)
	top.mark("")
	top._numbers.text = ""
	top.position.y = minf(0.012 * n, 0.5)

func _unhandled_input(event: InputEvent) -> void:
	if not event is InputEventMouseButton or event.button_index != MOUSE_BUTTON_LEFT:
		return
	if event.pressed:
		_press = event.position
	elif _press.distance_to(event.position) < 16:
		var hit := pick(event.position)
		if hit.has("zone"):
			var z: Dictionary = view.zones.get(hit.zone, {})
			clicked.emit(z.get("main"), hit.zone)
		elif hit.has("pile"):
			pile_clicked.emit(hit.player, hit.pile)
		elif hit.has("role"):
			role_clicked.emit(hit.role)
		else:
			clicked.emit(null, null)

## What is under a point of the screen: {zone}, {pile, player}, {role} or {}.
func pick(at: Vector2) -> Dictionary:
	var from := _camera.project_ray_origin(at)
	var query := PhysicsRayQueryParameters3D.create(from, from + _camera.project_ray_normal(at) * 100)
	var hit := get_world_3d().direct_space_state.intersect_ray(query)
	return hit.collider.get_meta("hit", {}) if hit else {}

func screen_place(world: Vector3) -> Vector2:
	return _camera.unproject_position(world)

## The part of the window that no panel covers (the game screen sets it): the camera shows the whole table inside it.
var open_area := Rect2():
	set(value):
		open_area = value
		_frame()

func _frame() -> void:
	if _camera == null:
		return
	var size := get_viewport().get_visible_rect().size
	var room := open_area if open_area.has_area() else Rect2(Vector2.ZERO, size)
	var deep := gap / 2 + tile.y / 2 + row_step + tile.y / 2 + 0.3
	var wide := side + 1.0
	var corners: Array[Vector3] = [Vector3(-wide, 0, -deep), Vector3(wide, 0, -deep), Vector3(-wide, 0, deep + 0.3), Vector3(wide, 0, deep + 0.3), Vector3(0, 1.4, -deep)]
	_camera.fov = 40
	var far := 14.0
	var aim := Vector2.ZERO  # where the camera looks on the table
	for step in 60:
		_camera.look_at_from_position(Vector3(aim.x, far * 0.87, aim.y + far * 0.49), Vector3(aim.x, 0, aim.y))
		var box := Rect2(_camera.unproject_position(corners[0]), Vector2.ZERO)
		for c in corners:
			box = box.expand(_camera.unproject_position(c))
		var need := maxf(box.size.x / room.size.x, box.size.y / room.size.y)
		var off := box.get_center() - room.get_center()
		if absf(need - 1.0) < 0.004 and off.length() < 2.0:
			break
		far *= lerpf(1.0, need, 0.8)
		aim += off * (2.0 * wide / box.size.x) * 0.8
