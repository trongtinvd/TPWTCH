class_name Piece
extends Node3D
## A card or summon on the 3D board: the card with its face, the model standing on it, its numbers, what is marked on it.

const CARD := Vector3(1.6, 0.05, 2.3)

var id := ""
var card_id := "?"
var model: Node3D
var data := {}

var _face := StandardMaterial3D.new()
var _glow: MeshInstance3D
var _numbers: Label3D
var _name: Label3D
var _sword: Label3D
var _move: Tween

func _init() -> void:
	var card := MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = CARD
	card.mesh = box
	card.material_override = _edge_material()
	card.position.y = CARD.y / 2
	add_child(card)
	var top := MeshInstance3D.new()
	var plane := PlaneMesh.new()
	plane.size = Vector2(CARD.x, CARD.z) * 0.99
	top.mesh = plane
	top.position.y = CARD.y + 0.004
	top.material_override = _face
	_face.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	_face.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA_SCISSOR
	add_child(top)
	_glow = MeshInstance3D.new()
	var ring := PlaneMesh.new()
	ring.size = Vector2(CARD.x, CARD.z) * 1.16
	_glow.mesh = ring
	_glow.position.y = 0.012
	_glow.visible = false
	_glow.material_override = StandardMaterial3D.new()
	_glow.material_override.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	add_child(_glow)
	_numbers = _label(72, Vector3(0, 0.32, 1.02))
	_name = _label(34, Vector3(0, 0.1, 1.3))
	_sword = _label(110, Vector3(0.75, 0.5, -0.9))
	_sword.text = "⚔"
	_sword.modulate = Color("ffd34d")
	Pictures.made.connect(_picture_made)

func _edge_material() -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = Color("c9a54a")
	return m

func _label(size: int, at: Vector3) -> Label3D:
	var l := Label3D.new()
	l.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	l.font_size = size
	l.outline_size = 18
	l.pixel_size = 0.006
	l.no_depth_test = true
	l.position = at
	add_child(l)
	return l

func show_object(o: Dictionary, with_model: bool) -> void:
	data = o
	id = str(o.get("id", ""))
	var hidden: bool = o.get("hidden", false) or not o.get("cardId")
	var now := "" if hidden else str(o.cardId)
	if now != card_id:
		card_id = now
		_wear(Pictures.face(card_id))
		if model:
			model.queue_free()
			model = null
	if with_model and card_id and model == null:
		model = Assets.card_model(card_id)
		if model:
			add_child(model)
			Pictures.fit(model, 1.25)
			model.position.y += CARD.y
			Assets.play(model, "enter") or Assets.play(model, "idle")
	elif model and not with_model:
		model.queue_free()
		model = null
	if model and o.get("owner") != null:
		model.rotation.y = 0.0
	var n := Words.numbers(o) if not hidden else {}
	_numbers.text = ("%s / %s" % [n.power[0], n.hp[0]] if n.has("power") else str(n.hp[0]) if n.has("hp") else "")
	_numbers.modulate = Color.WHITE
	for key: String in n:
		if n[key][0] != n[key][1]:
			_numbers.modulate = Color("ff8d85") if n[key][0] < n[key][1] else Color("7dff9a")
	_name.text = "" if hidden or not with_model else str(o.name)
	_sword.visible = Words.attack_counters(o) > 0

func mark(how: String) -> void:
	_glow.visible = how != ""
	if how:
		_glow.material_override.albedo_color = {"usable": Color("ffd34d"), "option": Color("ff5a4d"), "picked": Color("3fe07a"), "selected": Color("8fb4ff")}[how]

func go(to: Vector3, at_once: bool) -> void:
	if _move:
		_move.kill()
	if at_once or not is_inside_tree():
		position = to
		return
	if position.is_equal_approx(to):
		return
	_move = create_tween().set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	_move.tween_property(self, "position", to + Vector3(0, 0.6, 0), 0.18)
	_move.tween_property(self, "position", to, 0.14)

## An attack: a jump towards the foe and back.
func lunge(toward: Vector3) -> void:
	Assets.play(model, "attack")
	var from := position
	var t := create_tween().set_trans(Tween.TRANS_QUAD)
	t.tween_property(self, "position", from.lerp(toward, 0.45) + Vector3(0, 0.5, 0), 0.14)
	t.tween_property(self, "position", from, 0.2)

func leave() -> void:
	id = ""
	Assets.play(model, "dies")
	var t := create_tween().set_parallel()
	t.tween_property(self, "scale", Vector3.ONE * 0.05, 0.25)
	t.tween_property(self, "position:y", position.y + 0.8, 0.25)
	t.chain().tween_callback(queue_free)

func _picture_made(key: String) -> void:
	if key == "face:" + card_id:
		_wear(Pictures.face(card_id))

func _wear(picture: Texture2D) -> void:
	_face.albedo_texture = picture
	_face.albedo_color = Color.WHITE if picture else Color("1d2550")  # still being made
