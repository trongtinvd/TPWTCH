extends Node
## Flat pictures of things that are 3D or drawn by a scene: the art of a card (its model, photographed once) and the whole face of a card
## as a texture for the board. Made one after another and kept; made again when the style changes.

signal made(key: String)

const ART := Vector2i(256, 256)
const FACE := Vector2i(320, 460)

var _done := {}  # key -> Texture2D
var _wanted: Array[String] = []
var _busy := false
var _photo: SubViewport
var _camera: Camera3D
var _stand: Node3D
var _paper: SubViewport

func _ready() -> void:
	_photo = _viewport(ART)
	_photo.own_world_3d = true
	_stand = Node3D.new()
	_photo.add_child(_stand)
	_camera = Camera3D.new()
	_camera.fov = 30
	_photo.add_child(_camera)
	_camera.look_at_from_position(Vector3(1.35, 0.95, 2.3), Vector3(0, 0.42, 0))
	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-45, 30, 0)
	_photo.add_child(sun)
	var room := WorldEnvironment.new()
	room.environment = Environment.new()
	room.environment.background_mode = Environment.BG_CLEAR_COLOR
	room.environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	room.environment.ambient_light_color = Color(0.75, 0.8, 1)
	room.environment.ambient_light_energy = 0.8
	_photo.add_child(room)
	_paper = _viewport(FACE)
	Assets.style_changed.connect(func() -> void: _done.clear())

func _viewport(size: Vector2i) -> SubViewport:
	var v := SubViewport.new()
	v.size = size
	v.transparent_bg = true
	v.render_target_update_mode = SubViewport.UPDATE_DISABLED
	v.gui_disable_input = true
	add_child(v)
	return v

## The art of a card; null while it is being made (then the signal made("art:<id>") comes).
func art(card_id: String) -> Texture2D:
	return _picture("art:" + card_id)

## The whole face of a card as a texture; "" = the back. Signal made("face:<id>").
func face(card_id: String) -> Texture2D:
	return _picture("face:" + card_id)

## Its art changed: the next one who asks gets a new picture.
func forget(card_id: String) -> void:
	_done.erase("art:" + card_id)
	_done.erase("face:" + card_id)

func _picture(key: String) -> Texture2D:
	if _done.has(key):
		return _done[key]
	if not key in _wanted:
		_wanted.append(key)
		if not _busy:
			_work()
	return null

func _work() -> void:
	_busy = true
	while not _wanted.is_empty():
		var key: String = _wanted[0]
		var id := key.get_slice(":", 1)
		var texture: Texture2D
		if key.begins_with("art:"):
			texture = await _take_art(id)
		else:
			if id and not _done.has("art:" + id):
				_done["art:" + id] = await _take_art(id)
				made.emit("art:" + id)
			texture = await _take_face(id)
		_done[key] = texture
		_wanted.erase(key)
		made.emit(key)
	_busy = false

func _take_art(id: String) -> Texture2D:
	var flat := Assets.card_picture(id)
	if flat:
		return flat
	var model := Assets.card_model(id)
	if model == null:
		return null
	_stand.add_child(model)
	fit(model, 1.0)
	Assets.play(model, "idle")  # not in its rest pose
	var out := await _snap(_photo)
	model.queue_free()
	return out

func _take_face(id: String) -> Texture2D:
	var paper: CardFace = Assets.make("ui/card_face") as CardFace
	if paper == null:
		paper = preload("res://scenes/ui/card_face.tscn").instantiate()
	_paper.add_child(paper)
	paper.size = FACE
	paper.show_numbers = false
	paper.show_printed(id)
	var out := await _snap(_paper)
	paper.queue_free()
	return out

func _snap(v: SubViewport) -> Texture2D:
	v.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	await RenderingServer.frame_post_draw
	await RenderingServer.frame_post_draw
	v.render_target_update_mode = SubViewport.UPDATE_DISABLED
	var image := v.get_texture().get_image()
	if image == null or image.is_empty():
		return null
	image.generate_mipmaps()
	return ImageTexture.create_from_image(image)

## Makes a model "size" metres at its largest and stands it on the ground in the middle.
static func fit(model: Node3D, size: float) -> void:
	var box := AABB()
	var first := true
	for m: Node in model.find_children("*", "VisualInstance3D", true, false) + ([model] if model is VisualInstance3D else []):
		if m is Light3D:
			continue
		var at := (m as Node3D).transform
		var up := m.get_parent()
		while m != model and up is Node3D and up != model:
			at = (up as Node3D).transform * at
			up = up.get_parent()
		if m == model:
			at = Transform3D()
		var part := at * (m as VisualInstance3D).get_aabb()
		box = part if first else box.merge(part)
		first = false
	if first or box.get_longest_axis_size() <= 0.0:
		return
	var k := size / box.get_longest_axis_size()
	model.transform = Transform3D(Basis.from_scale(Vector3.ONE * k), Vector3(-box.get_center().x, -box.position.y, -box.get_center().z) * k)
