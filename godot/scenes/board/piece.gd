class_name Piece
extends Node3D
## A card or summon on the 3D board, in a hand or in a zone: the card with its face, its numbers, the sword of a summon that can
## attack, the glow of a card that can be used, and in the side view the model standing on it. The board moves it.

const CARD := Vector3(1.6, 0.08, 2.3)
const DEATH_TIME := 0.85
const DEATH_LONGEST := 4.0  ## an animation "dies" is cut here
const RINGS := {"combat": Color("ff3b3b"), "spell": Color("ffa020"), "plain": Color("9aa4b8")}
const BADGE := 0.62

static var _glow: Material
static var _side: StandardMaterial3D

var id := ""
var card_id := "?"
var side := 0  ## whose half it lies on: it rises with it
var zone: Variant = null
var target := Vector3.ZERO  ## where the board wants it (without the rise of its half)
var at := Vector3.ZERO
var model: Node3D
var dying := false  ## gliding to its pile
var held := false  ## dragged by the player
var hover := false
var wounded := false  ## less HP than printed: it rests in idle_wounded

var _body := Node3D.new()  # turned round for a card of the far player
var _face := StandardMaterial3D.new()
var _back := StandardMaterial3D.new()
var _glow_plane: MeshInstance3D
var _badges: Array[Node3D] = []
var _badge_key := ""
var _sword: Node3D
var _mute: Sprite3D
var _death := {}

func _init() -> void:
	add_child(_body)
	var card := MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = CARD
	card.mesh = box
	if _side == null:
		_side = StandardMaterial3D.new()
		_side.albedo_color = Color("1b1d24")
	card.material_override = _side
	card.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_body.add_child(card)
	_body.add_child(_plane(Vector2(CARD.x, CARD.z), CARD.y / 2 + 0.002, _face))
	var under := _plane(Vector2(CARD.x, CARD.z), -CARD.y / 2 - 0.002, _back)
	under.rotation.x = PI
	_body.add_child(under)
	for m: StandardMaterial3D in [_face, _back]:
		m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		m.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	Pictures.made.connect(_picture_made)
	_wear(_back, "")

static func _plane(size: Vector2, y: float, material: Material) -> MeshInstance3D:
	var m := MeshInstance3D.new()
	var p := PlaneMesh.new()
	p.size = size
	m.mesh = p
	m.position.y = y
	m.material_override = material
	m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	return m

func show_object(o: Dictionary, turned: bool) -> void:
	id = str(o.get("id", ""))
	_body.rotation.y = PI if turned else 0.0
	var hidden: bool = o.get("hidden", false) or not o.get("cardId")
	show_card("" if hidden else str(o.cardId))
	show_numbers({} if hidden else Words.numbers(o))

func show_card(card: String) -> void:
	if card == card_id:
		return
	card_id = card
	_wear(_face, card)
	if model:
		model.queue_free()
		model = null

func show_numbers(n: Dictionary) -> void:
	wounded = n.has("hp") and int(n.hp[0]) < int(n.hp[1])
	if model and _death.is_empty():
		Assets.rest(model, _rest())
	var key := str(n)
	if key == _badge_key:
		return
	_badge_key = key
	for b in _badges:
		b.queue_free()
	_badges.clear()
	for what: String in n:
		var c := Badge.colors(n[what], what == "power")
		var b := round_number(str(n[what][0]), c[0], c[1])
		b.position = Vector3((-1 if what == "power" else 1) * (CARD.x / 2 - 0.3), 0.07, CARD.z / 2 - 0.3)
		_body.add_child(b)
		_badges.append(b)

## A disc with a number lying on the board.
static func round_number(text: String, fill: Color, line: Color) -> Node3D:
	var out := Node3D.new()
	var m := StandardMaterial3D.new()
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.albedo_texture = Badge.disc(fill, line)
	m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA_DEPTH_PRE_PASS
	m.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	out.add_child(_plane(Vector2(BADGE, BADGE), 0.0, m))
	var l := Label3D.new()
	l.text = text
	l.font = preload("res://assets/fonts/text_heavy.tres")
	l.font_size = 64
	l.outline_size = 14
	l.outline_modulate = Color(0, 0, 0, 0.8)
	l.pixel_size = BADGE / 64.0 * (0.3 if text.length() > 3 else 0.4 if text.length() > 2 else 0.53)
	l.rotation.x = -PI / 2
	l.position.y = 0.006
	l.render_priority = 2
	l.outline_render_priority = 1
	l.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	out.add_child(l)
	return out

func set_glow(on: bool) -> void:
	if on and _glow_plane == null:
		if _glow == null:
			_glow = Assets.find("materials/glow") as Material
		_glow_plane = _plane(Vector2(CARD.x, CARD.z) + Vector2(0.5, 0.5), 0.052, _glow)
		add_child(_glow_plane)
	if _glow_plane:
		_glow_plane.visible = on

func set_sword(on: bool) -> void:
	if on and _sword == null:
		_sword = Assets.make("board/sword") as Node3D
		if _sword == null:
			_sword = _make_sword()
		_sword.position.y = 0.45
		_body.add_child(_sword)
	if _sword:
		_sword.visible = on

func _make_sword() -> Node3D:
	var out := Node3D.new()
	for part: Array in [[Vector3(0.16, 0.05, 1.2), Vector3.ZERO, Color("dfe6f0")], [Vector3(0.6, 0.08, 0.1), Vector3(0, 0, 0.62), Color("d9a93a")],
			[Vector3(0.08, 0.08, 0.4), Vector3(0, 0, 0.85), Color("d9a93a")]]:
		var m := MeshInstance3D.new()
		m.mesh = BoxMesh.new()
		m.mesh.size = part[0]
		m.position = part[1]
		m.material_override = _metal(part[2])
		out.add_child(m)
	var tip := MeshInstance3D.new()
	var cone := CylinderMesh.new()
	cone.top_radius = 0.0
	cone.bottom_radius = 0.08
	cone.height = 0.35
	cone.radial_segments = 4
	tip.mesh = cone
	tip.rotation.x = -PI / 2
	tip.position.z = -0.77
	tip.material_override = _metal(Color("dfe6f0"))
	out.add_child(tip)
	out.scale = Vector3.ONE * 0.85
	return out

func _metal(c: Color) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = c
	m.metallic = 0.3
	m.roughness = 0.35
	return m

## The mark of a card the player told to stop asking for attention.
func set_muted(on: bool) -> void:
	if on and _mute == null:
		_mute = Sprite3D.new()
		_mute.texture = preload("res://assets/icons/mute.svg")
		_mute.pixel_size = 0.5 / _mute.texture.get_width()
		_mute.axis = Vector3.AXIS_Y
		_mute.position = Vector3(-CARD.x / 2 + 0.3, 0.07, -CARD.z / 2 + 0.3)
		add_child(_mute)
	if _mute:
		_mute.visible = on

## The side view: the art of a main summon stands on its card. arrives: it came to the board just now
func stand(on: bool, arrives := false) -> void:
	if on and model == null and card_id:
		model = Assets.card_model(card_id)
		if model:
			var box := Node3D.new()
			box.add_child(model)
			Pictures.fit(model, 1.5)
			model = box
			model.position.y = 0.06
			_body.add_child(model)
			if arrives:
				play("enter")
			Assets.rest(model, _rest())
	elif not on and model and _death.is_empty():
		model.queue_free()
		model = null

## Plays an animation of the model, then it rests again. Returns its length, 0 = there is none.
func play(animation: String) -> float:
	return Assets.play(model, animation, "" if animation == "dies" else _rest())

func _rest() -> String:
	return "idle_wounded" if wounded and Assets.has_animation(model, "idle_wounded") else "idle"

## A summon that died shows it before it glides to the GY: "combat" knocked back, "spell" burnt up, "plain" sinks away. With an animation
## of its own the
## model plays that and the card stays where it is. Returns how long it takes.
func die(how: String) -> float:
	var ring := MeshInstance3D.new()
	var t := TorusMesh.new()
	t.inner_radius = 0.42
	t.outer_radius = 0.5
	ring.mesh = t
	ring.scale.y = 0.1
	var m := StandardMaterial3D.new()
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	m.albedo_color = RINGS.get(how, RINGS.plain)
	ring.material_override = m
	get_parent().add_child(ring)
	var own := minf(play("dies"), DEATH_LONGEST)
	_death = {"how": "own" if own else how, "t": 0.0, "ring": ring, "from": at, "time": own if own else DEATH_TIME}
	return _death.time

func is_moving() -> bool:
	return not _death.is_empty() or not at.is_equal_approx(target)

## One picture further; lift = how far its half stands up now. True = it arrived in its pile and can go.
func step(delta: float, lift: float) -> bool:
	if held:
		return false
	if not _death.is_empty():
		_dying(delta, lift)
		return false
	var k := 1.0 - pow(0.8, delta * 60.0)
	at = at.lerp(target, k)
	if at.distance_squared_to(target) < 0.00001:
		at = target
	position = at + Vector3(0, lift, 0)
	var s := lerpf(scale.x, 1.12 if hover and zone == null else 1.0, 1.0 - pow(0.7, delta * 60.0))
	scale = Vector3(s, 1, s)
	return dying and at.distance_to(target) < 0.03

func _dying(delta: float, lift: float) -> void:
	_death.t += delta / _death.time
	var t := minf(_death.t, 1.0)
	var ring: MeshInstance3D = _death.ring
	ring.position = _death.from + Vector3(0, 0.05 + lift, 0)
	ring.scale = Vector3(1 + 2.2 * t, 0.1, 1 + 2.2 * t)
	ring.material_override.albedo_color.a = 0.9 * (1 - t)
	var way := -1.0 if side else 1.0
	var move := Vector3.ZERO
	var turn := Vector3.ZERO
	var size := 1.0
	match _death.how:
		"own":
			pass
		"combat":
			move = Vector3(0, sin(PI * t) * 1.1, way * 1.3 * t)
			turn.x = way * 2.2 * t
		"spell":
			move.y = 0.7 * t
			turn.y = 4 * PI * t * t
			size = 1 - 0.85 * t
		_:
			move.y = -0.45 * t
			size = 1 - 0.3 * t
	position = _death.from + move + Vector3(0, lift, 0)
	rotation = turn
	scale = Vector3.ONE * size
	if _death.t >= 1.0:
		ring.queue_free()
		_death = {}
		rotation = Vector3.ZERO
		scale = Vector3.ONE
		stand(false)

func _picture_made(key: String) -> void:
	if key == "face:" + card_id:
		_wear(_face, card_id)
	if key == "face:":
		_wear(_back, "")

func _wear(m: StandardMaterial3D, card: String) -> void:
	var picture := Pictures.face(card)
	m.albedo_texture = picture
	m.albedo_color = Color.WHITE if picture else Color("1d2550")  # still being made
