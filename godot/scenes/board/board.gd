class_name Board3D
extends Node3D
## The table: ten zones for each player, their piles and hands, the cards and summons on it. It draws a seat's view and tells what the
## pointer does; what that means is the game screen's business. Seen from above, or from the side with the models standing.
## Its look: assets/styles/<style>/board/tables/<stage id> or board/table (ground, sky, light), board/zone, board/pile, board/hand, board/role (one tile each),
## board/sword, materials/glow, materials/zone.

signal hovered(hit: Dictionary)
signal clicked(hit: Dictionary, right: bool, twice: bool)  ## twice: a double tap on a phone
signal dropped(id: String, hit: Dictionary, at: Vector2)
signal dragging(on: bool)

const TILE := Vector2(2.0, 2.8)
const COLUMN := 2.3
const ROW := 3.05
const HALF_GAP := 1.7
const SIDE_X := 7.4
const HAND := Vector2(4 * COLUMN + TILE.x, 2.8)
const RISE := 0.45  ## how far the half of the player who must act stands up
const PILES := {"deck": [1, 1], "gy": [1, 0], "extra": [-1, 1], "exile": [-1, 0]}
const PILE_NAMES := {"deck": "Deck", "gy": "Graveyard", "extra": "Extra Deck", "exile": "Exile"}
const COLORS := {"f": ["2c4a86", "6e2f3e"], "b": ["243c6e", "58283a"], "pile": ["22345e", "4a2433"], "hand": ["1c2a4e", "3a1e2a"]}
const PAD_DIM := Color("1a224b")
const PAD_LIT := Color("6c7ccd")

@export var side_from := Vector3(3, 17, 21)  ## where the side view starts
@export var turn_speed := 0.12

var view := {}
var pieces := {}  # id -> Piece
var top_view := true
var turn := 0.0  # the camera goes round to the far seat's side
var zoom := 1.0
var stage := "": set = _set_stage  ## the stage of the battle: board/tables/<stage> is its table
var band := Rect2(): set = _set_band  ## the part of the window the table is shown in (a phone: between the panels)

var _zones := {}  # key -> {tile, cloud}
var _piles := {}  # "0gy" -> {tile, card, label, badge, n}
var _hands := []
var _pads := []
var _roles := {}
var _scenery: Node
var _camera: Camera3D
var _lift := [0.0, 0.0]
var _acts := -1
var _pan := Vector2.ZERO
var _orbit := Vector3.ZERO  # yaw, pitch, distance
var _aim := Vector3.ZERO
var _hand_at := [0.0, 0.0]
var _hand_max := [0.0, 0.0]
var _castable := {}
var _hot := {}
var _press := {}
var _fingers := {}
var _drag: Piece
var _last_tap := 0
var _leaving: Array[Piece] = []

func _ready() -> void:
	_camera = $Camera
	_build()
	Assets.style_changed.connect(_restyle)
	get_viewport().size_changed.connect(_frame)
	_reset_camera()

func _set_stage(id: String) -> void:
	if id != stage:
		stage = id
		if is_node_ready():
			_restyle()

func _restyle() -> void:
	for p: Piece in pieces.values() + _leaving:
		p.queue_free()
	pieces.clear()
	_leaving.clear()
	Piece._glow = null
	for n in $Tiles.get_children():
		n.queue_free()
	_build()
	if view:
		var v := view
		view = {}
		show_view(v)

# ---- the table

static func row_z(row: int) -> float:
	return (row + 0.5) * ROW + HALF_GAP / 2

static func zone_place(key: String) -> Vector3:
	var z := row_z(0 if key[2] == "f" else 1)
	return Vector3((int(key[3]) - 2) * COLUMN, 0, -z if key[1] == "1" else z)

static func pile_place(player: int, pile: String) -> Vector3:
	var s := -1 if player else 1
	return Vector3(s * PILES[pile][0] * SIDE_X, 0, s * row_z(PILES[pile][1]))

static func hand_place(player: int) -> Vector3:
	return Vector3(0, 0, (-1 if player else 1) * (row_z(1) + TILE.y / 2 + 0.6 + HAND.y / 2))

func _build() -> void:
	if _scenery:
		_scenery.queue_free()
	_scenery = Assets.make("board/tables/" + stage) if stage else null
	if _scenery == null:
		_scenery = Assets.make("board/table")
	if _scenery == null:
		_scenery = preload("res://scenes/board/table.tscn").instantiate()
	add_child(_scenery)
	_zones.clear()
	_piles.clear()
	_hands.clear()
	_pads.clear()
	for p in 2:
		var half := _scenery.find_child("Half%d" % p, true, false) as Node3D
		if half:  # the table brings its own halves; they rise too, their child Lit shows when that player must act
			_pads.append(half)
			half.set_meta("y", half.position.y)
		else:
			var pad := MeshInstance3D.new()
			pad.mesh = BoxMesh.new()
			pad.mesh.size = Vector3(21, 0.02, 12.5)
			pad.position = Vector3(0, -0.09, -6.25 if p else 6.25)
			pad.material_override = StandardMaterial3D.new()
			pad.material_override.albedo_color = PAD_DIM
			$Tiles.add_child(pad)
			_pads.append(pad)
		for row in ["f", "b"]:
			for column in 5:
				var key := "z%d%s%d" % [p, row, column]
				var t := _tile("board/zone", TILE, Color(COLORS[row][p]), "Front" if row == "f" else "Back", "Col %d" % (column + 1), p)
				t.position = zone_place(key)
				var cloud := MeshInstance3D.new()
				cloud.mesh = BoxMesh.new()
				cloud.mesh.size = Vector3(TILE.x, 0.34, TILE.y)
				cloud.position.y = 0.2
				cloud.visible = false
				cloud.material_override = StandardMaterial3D.new()
				cloud.material_override.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
				t.add_child(cloud)
				_zones[key] = {"tile": t, "cloud": cloud}
		for pile: String in PILES:
			var t := _tile("board/pile", TILE, Color(COLORS.pile[p]), PILE_NAMES[pile], "", p)
			t.position = pile_place(p, pile)
			var card := Piece.new()
			card.visible = false
			t.add_child(card)
			_piles["%d%s" % [p, pile]] = {"tile": t, "card": card, "n": -1, "badge": null, "hold": 0}
		var hand := _tile("board/hand", HAND, Color(COLORS.hand[p]), "", "", p)
		hand.position = hand_place(p)
		_hands.append(hand)
	_roles.clear()
	for role in ["combat", "passing"]:
		var t := _tile("board/role", Vector2(2.4, 0.8), Color("4a4a4a"), "", "", 0)
		$Tiles.remove_child(t)
		var l := _text("", 46, Color.WHITE)
		l.position.y = 0.07
		t.add_child(l)
		$Roles.add_child(t)
		_roles[role] = {"tile": t, "label": l, "can": false}

func _tile(asset: String, size: Vector2, color: Color, title: String, sub: String, player: int) -> Node3D:
	var t := Assets.make(asset) as Node3D
	if t == null:
		t = Node3D.new()
		var mesh := MeshInstance3D.new()
		mesh.name = "Mesh"
		mesh.mesh = BoxMesh.new()
		mesh.mesh.size = Vector3(size.x, 0.12, size.y)
		var m := Assets.find("materials/zone") as Material
		mesh.material_override = m.duplicate() if m else StandardMaterial3D.new()
		t.add_child(mesh)
		var words := Node3D.new()
		words.name = "Words"
		words.rotation.y = PI if player else 0.0
		t.add_child(words)
		words.add_child(_line_frame(size * 0.94))
		if title:
			var l := _text(title, 52 if title.length() < 8 else 40, Color("f3e6c0"))
			l.position = Vector3(0, 0.068, -0.16 if sub else 0.0)
			words.add_child(l)
		if sub:
			var l := _text(sub, 32, Color("f3e6c0", 0.6))
			l.position = Vector3(0, 0.068, 0.24)
			words.add_child(l)
	t.set_meta("color", color)
	$Tiles.add_child(t)
	_light(t, Color.BLACK)
	return t

func _line_frame(size: Vector2) -> Node3D:
	var out := Node3D.new()
	var m := StandardMaterial3D.new()
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	m.albedo_color = Color("c9a54a", 0.45)
	const W := 0.024
	for side in [[Vector2(size.x, W), Vector2(0, -size.y / 2)], [Vector2(size.x, W), Vector2(0, size.y / 2)],
			[Vector2(W, size.y), Vector2(-size.x / 2, 0)], [Vector2(W, size.y), Vector2(size.x / 2, 0)]]:
		var line := Piece._plane(side[0], 0.064, m)
		line.position += Vector3(side[1].x, 0, side[1].y)
		out.add_child(line)
	return out

func _text(words: String, size: int, color: Color) -> Label3D:
	var l := Label3D.new()
	l.text = words
	l.font = preload("res://assets/fonts/text_heavy.tres")
	l.font_size = size
	l.pixel_size = 1.0 / 128
	l.rotation.x = -PI / 2
	l.modulate = color
	l.outline_size = 0
	l.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	return l

func _light(t: Node3D, glow: Color) -> void:
	var mesh := t.get_node_or_null("Mesh") as MeshInstance3D
	if mesh and mesh.material_override is StandardMaterial3D:
		var m: StandardMaterial3D = mesh.material_override
		m.albedo_color = t.get_meta("color")
		m.emission_enabled = glow != Color.BLACK
		m.emission = glow
		m.emission_energy_multiplier = 1.6

# ---- the view

## marks: {options: [ids and zone keys that answer the question], picks, usable: {id: true}, muted, castable: {id: true}, roles:
## {combat: {text, can}, passing: ..}}. Returns how long the deaths it shows take (seconds).
func show_view(v: Dictionary, marks := {}) -> float:
	var fresh: bool = view.is_empty() or view.seat != v.seat
	view = v
	_acts = -1 if v.get("result") else marks.get("acts", -1)
	_castable = marks.get("castable", {})
	var usable: Dictionary = marks.get("usable", {})
	var muted: Dictionary = marks.get("muted", {})
	var options: Array = marks.get("options", [])
	var picks: Array = marks.get("picks", [])
	var attackers := {}
	for x: String in usable:
		if usable[x] == "attack":
			attackers[x] = true
	for x: String in v.stack:
		var o := Words.object(v, x)
		if o.get("type") == "attack":
			attackers[o.get("source")] = true
	var want := {}  # id -> [place, side, turned, zone, from the deck]
	for p in 2:
		var ids: Array = v.piles.hand[p]
		var xs := _spread(ids.size(), HAND.x - Piece.CARD.x - 0.4, 1.75, Piece.CARD.x * 0.42, p)
		for i in ids.size():
			want[ids[i]] = [hand_place(p) + Vector3(xs[i] * (-1 if p else 1), 0.1 + i * 0.02, 0), p, p == 1, null]
	for key: String in v.zones:
		var z: Dictionary = v.zones[key]
		var n: int = z.supports.size()
		for i in n:
			var o := Words.object(v, z.supports[i])
			var back := (1 if o.get("controller") == 1 else -1) * minf(0.3, 0.9 / n) * (i + 1)
			want[z.supports[i]] = [zone_place(key) + Vector3(0, 0.11 + (n - 1 - i) * 0.085, back), z.owner, o.get("controller") == 1, key]
		if z.main:
			var o := Words.object(v, z.main)
			want[z.main] = [zone_place(key) + Vector3(0, 0.11 + n * 0.085 + (0.2 if attackers.has(z.main) else 0.0), 0), z.owner, o.get("controller") == 1, key]
	var swords := Words.sword_ids(v)
	for x: String in want:
		var w: Array = want[x]
		var o := Words.object(v, x)
		var arrives: bool = not fresh and w[3] != null and (not pieces.has(x) or pieces[x].zone == null)
		var piece: Piece = pieces.get(x)
		if piece == null:
			piece = Piece.new()
			$Pieces.add_child(piece)
			pieces[x] = piece
			piece.at = w[0] + Vector3(0, 2.5, 0) if w[3] != null else pile_place(o.get("owner", w[1]), "deck") + Vector3(0, w[0].y, 0)
			if fresh:
				piece.at = w[0]
			piece.position = piece.at
		piece.show_object(o, w[2])
		piece.target = w[0]
		piece.side = w[1]
		piece.zone = w[3]
		piece.dying = false
		piece.set_glow(usable.has(x))
		piece.set_sword(swords.has(x))
		piece.set_muted(muted.has(x))
		piece.stand(not top_view and w[3] != null and v.zones[w[3]].main == x, arrives)
	var deaths := 0.0
	for x: String in pieces.keys():
		if want.has(x):
			continue
		var piece: Piece = pieces[x]
		pieces.erase(x)
		var o := Words.object(v, x)
		var place: Variant = o.get("place")
		if fresh or not place is Dictionary or not PILES.has(place.get("at")):
			piece.queue_free()
			continue
		piece.set_glow(false)
		piece.set_sword(false)
		piece.target = pile_place(o.owner, place.at) + Vector3(0, 0.2, 0)
		piece.dying = true
		if place.at == "gy" and o.get("died") and piece.zone != null:
			deaths = maxf(deaths, piece.die(str(o.died)) + 0.15)
		_leaving.append(piece)
	for key: String in _piles:
		_show_pile(int(key[0]), key.substr(1), v, usable)
	for key: String in v.zones:
		var z: Dictionary = v.zones[key]
		var tile: Node3D = _zones[key].tile
		var ok := key in options
		tile.visible = z.get("usable", true) != false
		tile.set_meta("base", Color("c99a2a") if key in picks else Color("1f6b2f") if ok else Color.BLACK)
		var cloud: MeshInstance3D = _zones[key].cloud
		cloud.visible = (true if z.get("cloud") else false) or (true if z.get("covered") else false)
		cloud.material_override.transparency = BaseMaterial3D.TRANSPARENCY_DISABLED if z.get("cloud") else BaseMaterial3D.TRANSPARENCY_ALPHA
		cloud.material_override.albedo_color = (Color("16402a") if ok else Color("07070c")) if z.get("cloud") else Color("07070c", 0.4)
	var roles: Dictionary = marks.get("roles", {})
	var i := 0
	for role: String in _roles:
		var r: Dictionary = _roles[role]
		r.tile.visible = roles.has(role)
		if not roles.has(role):
			continue
		r.can = roles[role].can
		r.label.text = roles[role].text
		r.label.pixel_size = minf(1.0 / 128, 2.1 / maxf(1, r.label.font.get_string_size(r.label.text, HORIZONTAL_ALIGNMENT_LEFT, -1, 46).x))
		r.label.modulate = Color.WHITE if r.can else Color("b8b8b8")
		r.tile.set_meta("color", Color("94681f" if role == "passing" else "6a2a30") if r.can else Color("4a4a4a"))
		r.tile.position = Vector3((i - (roles.size() - 1) / 2.0) * 2.9, 0, 0)
		i += 1
	$Roles.rotation.y = PI if v.seat else 0.0
	_paint()
	if fresh and view.seat != (1 if absf(turn - PI) < 0.01 else 0) and get_meta("shown", false) == false:
		turn = PI if v.seat else 0.0
	set_meta("shown", true)
	return deaths

## The x of every card of a hand: side by side while there is room, else closer, else scrolled by the wheel.
func _spread(n: int, room: float, widest: float, closest: float, p: int) -> Array:
	var out := []
	var fits := room / (n - 1) if n > 1 else widest
	_hand_max[p] = 0.0
	if n < 2 or fits >= closest:
		for i in n:
			out.append((i - (n - 1) / 2.0) * minf(widest, fits))
		return out
	_hand_max[p] = n - 1 - room / closest
	_hand_at[p] = clampf(_hand_at[p], 0, _hand_max[p])
	for i in n:
		out.append(-room / 2 + (i - _hand_at[p]) * closest)
	return out

func _show_pile(p: int, pile: String, v: Dictionary, usable: Dictionary) -> void:
	var at: Dictionary = _piles["%d%s" % [p, pile]]
	var n: int = v.players[p].counts[pile]
	var list := pile_ids(v, p, pile)
	var hot: bool = p == v.seat and (list.any(func(x: String) -> bool: return usable.has(x)))
	at.tile.set_meta("base", Color("9a7a1c") if hot else Color.BLACK)
	if at.hold > Time.get_ticks_msec():
		return
	var card: Piece = at.card
	card.visible = n > 0
	var words: Node3D = at.tile.get_node_or_null("Words")
	if words:
		words.visible = n == 0
	var top := Words.object(v, list[0]) if not list.is_empty() else {}
	if pile == "deck":
		top = {}
		for k: Dictionary in v.known[p]:
			if k.get("pos") == 1:
				top = Words.object(v, k.id)
	if top.get("place") is Dictionary and top.place.get("down"):
		top = {}
	card.show_card("" if top.is_empty() or top.get("hidden") or not top.get("cardId") else str(top.cardId))
	card._body.rotation.y = PI if p else 0.0
	var h := 0.02 + 0.01 * mini(n, 40)
	card.scale.y = h / Piece.CARD.y
	card.position.y = 0.06 + h / 2
	if at.n != n:
		at.n = n
		if at.badge:
			at.badge.queue_free()
		at.badge = Piece.round_number(str(n), Badge.PLAIN[0], Badge.PLAIN[1]) if n else null
		if at.badge:
			at.tile.add_child(at.badge)
	if at.badge:
		var s := -1 if v.seat else 1
		at.badge.rotation.y = PI if v.seat else 0.0
		at.badge.position = Vector3(s * (Piece.CARD.x / 2 - 0.25), 0.1 + h, s * (Piece.CARD.z / 2 - 0.25))

## What a pile holds as the seat knows it, the newest first.
static func pile_ids(v: Dictionary, p: int, pile: String) -> Array:
	if pile == "deck":
		return v.known[p].map(func(k: Dictionary) -> String: return k.id)
	var list: Array = v.piles.get(pile, [[], []])[p].duplicate()
	if pile != "extra":
		list.reverse()
	return list

## Keeps the GY as it was while milled cards fly to it one by one; then show_landed() for each.
func hold_pile(p: int, pile: String, ms: int, card: String) -> void:
	var at: Dictionary = _piles["%d%s" % [p, pile]]
	at.hold = Time.get_ticks_msec() + ms
	at.card.visible = card != ""
	if card:
		at.card.show_card(card)

func show_landed(p: int, pile: String, card: String) -> void:
	var at: Dictionary = _piles["%d%s" % [p, pile]]
	at.card.visible = true
	at.card.show_card(card)
	if at.tile.has_node("Words"):
		at.tile.get_node("Words").visible = false

func _paint() -> void:
	var tiles := []
	for key: String in _zones:
		tiles.append([_zones[key].tile, _hot.get("zone") == key])
	for key: String in _piles:
		tiles.append([_piles[key].tile, _hot.has("pile") and "%d%s" % [_hot.p, _hot.pile] == key])
	for role: String in _roles:
		tiles.append([_roles[role].tile, _hot.get("role") == role and _roles[role].can])
	for t: Array in tiles:
		var base: Color = t[0].get_meta("base", Color.BLACK)
		_light(t[0], (Color("44aa55") if base != Color.BLACK else Color("333333")) if t[1] else base)

func _process(delta: float) -> void:
	var goal: float = PI if view.get("seat", 0) == 1 else 0.0
	if turn != goal:
		turn = lerpf(turn, goal, 1.0 - pow(1.0 - turn_speed, delta * 60.0))
		if absf(turn - goal) < 0.002:
			turn = goal
		_frame()
	for p in 2:
		var to := RISE if _acts == p else 0.0
		_lift[p] = lerpf(_lift[p], to, 1.0 - pow(0.85, delta * 60.0))
		if _pads.size() > p:
			if _pads[p].has_meta("y"):
				_pads[p].position.y = _pads[p].get_meta("y") + _lift[p]
				var lit := _pads[p].get_node_or_null("Lit") as Node3D
				if lit:
					lit.visible = _acts == p
			else:
				_pads[p].material_override.albedo_color = PAD_DIM.lerp(PAD_LIT, _lift[p] / RISE)
	for key: String in _zones:
		_zones[key].tile.position.y = _lift[int(key[1])]
	for key: String in _piles:
		_piles[key].tile.position.y = _lift[int(key[0])]
	for p in _hands.size():
		_hands[p].position.y = _lift[p]
	$Roles.position.y = -0.04 + maxf(_lift[0], _lift[1]) / 2
	for x: String in pieces:
		pieces[x].hover = _hot.get("id") == x
		pieces[x].step(delta, _lift[pieces[x].side])
	for i in range(_leaving.size() - 1, -1, -1):
		if _leaving[i].step(delta, _lift[_leaving[i].side]):
			_leaving[i].queue_free()
			_leaving.remove_at(i)

# ---- the camera

func _set_band(x: Rect2) -> void:
	if band != x:
		band = x
		_frame()

func show_side(on: bool) -> void:
	top_view = not on
	_reset_camera()
	if view:
		for x: String in pieces:
			var p: Piece = pieces[x]
			p.stand(on and p.zone != null and view.zones[p.zone].main == x)

func _reset_camera() -> void:
	_pan = Vector2.ZERO
	zoom = 1.0
	var size := _room().size
	var far := maxf(1.0, 1.25 / (size.x / maxf(1, size.y)))
	var from := side_from * far
	_aim = Vector3(0, 0, 1.5)
	var d := from - _aim
	_orbit = Vector3(atan2(d.x, d.z), asin(d.y / d.length()), d.length())
	_frame()

func _room() -> Rect2:
	return band if band.has_area() else Rect2(Vector2.ZERO, get_viewport().get_visible_rect().size)

func _frame() -> void:
	if _camera == null or not is_inside_tree():
		return
	var window := get_viewport().get_visible_rect().size
	var room := _room()
	var off := (room.get_center() - window / 2) / room.size.y  # in heights of the room
	var around := Basis(Vector3.UP, turn)
	if top_view:
		_camera.projection = Camera3D.PROJECTION_ORTHOGONAL
		var half := maxf(13.8, 11.4 / (room.size.x / room.size.y)) / zoom
		_camera.size = 2 * half * window.y / room.size.y
		_camera.near = 0.1
		_camera.far = 200
		var c := Vector3(_pan.x - off.x * 2 * half, 60, _pan.y - off.y * 2 * half)
		_camera.transform = Transform3D(around * Basis(Vector3.RIGHT, -PI / 2), around * c)
	else:
		_camera.projection = Camera3D.PROJECTION_PERSPECTIVE
		_camera.fov = rad_to_deg(2 * atan(tan(deg_to_rad(22.5)) * window.y / room.size.y))
		_camera.near = 0.1
		_camera.far = 200
		var d := Vector3(sin(_orbit.x) * cos(_orbit.y), sin(_orbit.y), cos(_orbit.x) * cos(_orbit.y)) * _orbit.z
		var t := Transform3D(Basis(), _aim + d).looking_at(_aim)
		var h := 2 * _orbit.z * tan(deg_to_rad(22.5))
		t.origin -= t.basis.x * off.x * h - t.basis.y * off.y * h
		_camera.transform = Transform3D(around, Vector3.ZERO) * t

## Where a thing is on the screen: a card, a zone key, "0gy" (a pile), "hand0"; null = nowhere.
## Where something is on the table: a card, a summon, a zone, a pile, "hand0", a player (0, 1); null = nowhere.
func table_place(x: Variant) -> Variant:
	if Words.is_player(x):
		return hand_place(int(x))
	if pieces.has(x):
		return pieces[x].position
	for p in _leaving:
		if p.id == x:
			return p.position
	if _zones.has(x):
		return _zones[x].tile.position
	if _piles.has(x):
		return _piles[x].tile.position
	if x is String and x.begins_with("hand"):
		return hand_place(int(x[4]))
	return null

## Plays the scene effects/<card>_<what>, else effects/<what>, at a place; "to" = where it goes. Returns {time, arrives}, empty = there is
## no such scene.
func effect(what: String, card: String, from: Variant, to: Variant = null) -> Dictionary:
	var scene := Assets.make("effects/%s_%s" % [card, what]) if card else null
	if scene == null:
		scene = Assets.make("effects/" + what)
	if scene == null:
		return {}
	add_child(scene)
	var time := Effect.length(scene)
	if scene is Node3D:
		var a: Vector3 = (from if from != null else Vector3.ZERO) + Vector3(0, 0.25, 0)
		var b: Vector3 = (to if to != null else a - Vector3(0, 0.25, 0)) + Vector3(0, 0.25, 0)
		scene.position = a
		if a.distance_to(b) > 0.1:
			scene.look_at(to_global(b))
		var target := scene.find_child("Target", true, false) as Node3D
		if target:
			target.global_position = to_global(b)
	for n: Node in scene.find_children("*", "", true, false):
		if n is GPUParticles3D or n is CPUParticles3D:
			n.restart()
	get_tree().create_timer(time).timeout.connect(func() -> void:
		if is_instance_valid(scene):
			scene.queue_free())
	return {"time": time, "arrives": minf(scene.arrives, time) if scene is Effect else 0.0}

func screen_place(x: Variant) -> Variant:
	if pieces.has(x):
		return _camera.unproject_position(pieces[x].position + Vector3(0, 0.1, 0))
	if _zones.has(x):
		return _camera.unproject_position(_zones[x].tile.position)
	if _piles.has(x):
		return _camera.unproject_position(_piles[x].tile.position)
	if x is String and x.begins_with("hand"):
		return _camera.unproject_position(hand_place(int(x[4])))
	var o := Words.object(view, x)
	if o.get("place") is Dictionary and PILES.has(o.place.get("at")):
		return _camera.unproject_position(_piles["%d%s" % [o.owner, o.place.at]].tile.position)
	return null

# ---- the pointer

## What is under a point of the screen: {id (a card or summon), zone, pile + p, hand, role}; {} = the empty table.
func pick(at: Vector2, tiles_only := false) -> Dictionary:
	var from := _camera.project_ray_origin(at)
	var way := _camera.project_ray_normal(at)
	var best := INF
	var out := {}
	if not tiles_only:
		for x: String in pieces:
			var p: Piece = pieces[x]
			if p.held:
				continue
			var t := _hits(from, way, p.position + Vector3(0, 0.05, 0), Vector2(Piece.CARD.x, Piece.CARD.z))
			if t < best:
				best = t
				out = {"id": x} if p.zone == null else {"id": x, "zone": p.zone}
				if p.zone == null:
					out.hand = p.side
	for key: String in _zones:
		if not _zones[key].tile.visible:
			continue
		var t := _hits(from, way, _zones[key].tile.position + Vector3(0, 0.06, 0), TILE)
		if t < best:
			best = t
			out = {"zone": key}
	for key: String in _piles:
		var t := _hits(from, way, _piles[key].tile.position + Vector3(0, 0.06, 0), TILE)
		if t < best:
			best = t
			out = {"p": int(key[0]), "pile": key.substr(1)}
	for role: String in _roles:
		var r: Node3D = _roles[role].tile
		if r.visible:
			var t := _hits(from, way, r.global_position + Vector3(0, 0.06, 0), Vector2(2.4, 0.8))
			if t < best:
				best = t
				out = {"role": role}
	for p in _hands.size():
		var t := _hits(from, way, _hands[p].position + Vector3(0, 0.06, 0), HAND)
		if t < best:
			best = t
			out = {"hand": p}
	return out

func _hits(from: Vector3, way: Vector3, middle: Vector3, size: Vector2) -> float:
	if absf(way.y) < 0.0001:
		return INF
	var t := (middle.y - from.y) / way.y
	var at := from + way * t
	return t if t > 0 and absf(at.x - middle.x) <= size.x / 2 and absf(at.z - middle.z) <= size.y / 2 else INF

func _set_hot(hit: Dictionary) -> void:
	if hit == _hot:
		return
	_hot = hit
	_paint()
	hovered.emit(hit)

func leave() -> void:
	_set_hot({})

func _unhandled_input(event: InputEvent) -> void:
	if view.is_empty():
		return
	if event is InputEventScreenTouch:
		if event.pressed:
			_fingers[event.index] = event.position
			if _fingers.size() > 1:
				_let_go()
				_press = {}
		else:
			_fingers.erase(event.index)
	elif event is InputEventScreenDrag:
		var before := _reach()
		_fingers[event.index] = event.position
		if _fingers.size() == 2:
			_zoom_by(_reach() / maxf(1, before))
	elif event is InputEventMouseButton:
		_button(event)
	elif event is InputEventMouseMotion:
		_motion(event)

func _reach() -> float:
	var f := _fingers.values()
	return f[0].distance_to(f[1]) if f.size() > 1 else 1.0

func _button(event: InputEventMouseButton) -> void:
	if event.button_index in [MOUSE_BUTTON_WHEEL_UP, MOUSE_BUTTON_WHEEL_DOWN]:
		if not event.pressed:
			return
		var way := -1 if event.button_index == MOUSE_BUTTON_WHEEL_UP else 1
		var hit := pick(event.position)
		if hit.has("hand") and _hand_max[hit.hand] > 0:
			_hand_at[hit.hand] = clampf(_hand_at[hit.hand] + way * 1.5, 0, _hand_max[hit.hand])
			var xs := _spread(view.piles.hand[hit.hand].size(), HAND.x - Piece.CARD.x - 0.4, 1.75, Piece.CARD.x * 0.42, hit.hand)
			for i in xs.size():
				pieces[view.piles.hand[hit.hand][i]].target.x = xs[i] * (-1 if hit.hand else 1)
		else:
			_zoom_by(exp(-way * 0.1))
		return
	if not event.button_index in [MOUSE_BUTTON_LEFT, MOUSE_BUTTON_RIGHT, MOUSE_BUTTON_MIDDLE] or _fingers.size() > 1:
		return
	if event.pressed:
		_press = {"at": event.position, "last": event.position, "button": event.button_index, "far": false}
		var hit := pick(event.position)
		if event.button_index == MOUSE_BUTTON_LEFT and hit.has("id") and _castable.has(hit.id):
			_press.card = hit.id
		return
	if _press.is_empty() or event.button_index != _press.button:
		return
	var press := _press
	_press = {}
	if _drag:
		var x := _drag.id
		_let_go()
		dropped.emit(x, pick(event.position, true), event.position)
	elif not press.far:
		var now := Time.get_ticks_msec()
		var twice := now - _last_tap < 400
		_last_tap = 0 if twice else now
		clicked.emit(pick(event.position), event.button_index == MOUSE_BUTTON_RIGHT, twice)

func _let_go() -> void:
	if _drag:
		_drag.held = false
		_drag.at = _drag.position
		_drag = null
		dragging.emit(false)

func _motion(event: InputEventMouseMotion) -> void:
	if not _press.is_empty():
		if not _press.far and event.position.distance_to(_press.at) > 6:
			_press.far = true
			if _press.has("card") and pieces.has(_press.card):
				_drag = pieces[_press.card]
				_drag.held = true
				dragging.emit(true)
		if _drag:
			var from := _camera.project_ray_origin(event.position)
			var way := _camera.project_ray_normal(event.position)
			_drag.position = from + way * ((1.2 - from.y) / way.y)
		elif _press.far:
			var by: Vector2 = event.position - _press.last
			if top_view or _press.button == MOUSE_BUTTON_RIGHT:
				var k := _camera.size / get_viewport().get_visible_rect().size.y if top_view else _orbit.z * 0.0012
				if top_view:
					_pan = (_pan - by * k).clamp(Vector2(-14, -14), Vector2(14, 14))
				else:
					_aim = (_aim - Vector3(by.x, 0, by.y).rotated(Vector3.UP, _orbit.x) * k).clamp(Vector3(-14, 0, -14), Vector3(14, 0, 14))
			else:
				_orbit.x -= by.x * 0.006
				_orbit.y = clampf(_orbit.y + by.y * 0.006, 0.05, PI / 2 - 0.01)
			_frame()
		_press.last = event.position
	if _fingers.is_empty():
		_set_hot(pick(event.position, _drag != null))

func _zoom_by(k: float) -> void:
	if top_view:
		zoom = clampf(zoom * k, 0.6, 4)
	else:
		_orbit.z = clampf(_orbit.z / k, 6, 60)
	_frame()
