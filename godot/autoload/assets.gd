extends Node
## Every model, material, stage or UI part of the game is asked for here by a name, never by its path, so one switch changes them all.
##
## "cards/3_zap" is looked for in this order (the first file there is wins):
##   res://assets/styles/<style>/<platform>/cards/3_zap     this look, made for this platform (windows, android, web)
##   res://assets/styles/<style>/cards/3_zap                this look
##   res://assets/styles/default/<platform>/cards/3_zap     the default look for this platform
##   res://assets/styles/default/cards/3_zap                the default look
##   the card's own "art" file
## with any of the extensions below. So a new asset is only a file in the right folder. Styles may have other skeletons as long as the
## animations have the same names (ANIMATIONS).

signal style_changed

const FOLDER := "res://assets/styles/"
const EXTENSIONS := [".tscn", ".scn", ".glb", ".gltf", ".tres", ".res", ".gdshader", ".png", ".webp", ".jpg", ".svg", ".ogg", ".mp3", ".wav"]
const ANIMATIONS := ["enter", "idle", "idle_wounded", "attack", "hit", "dies", "playing_card"]
const BLEND := 0.15  ## seconds from one animation to the next

var styles: Array = []
var platform := "windows"
var style := "default"
var _found := {}

func _ready() -> void:
	# signs such as the star: a browser has no other font to look for them in (assets/fonts/symbols.res: from DejaVu Sans, free)
	var font := ThemeDB.fallback_font
	font.fallbacks = font.fallbacks + [load("res://assets/fonts/symbols.res")]
	for p in ["web", "android", "windows"]:
		if OS.has_feature(p):
			platform = p
	var list: Variant = Settings.read_json("res://config/styles.json")
	styles = list.styles if list is Dictionary else [{"id": "default", "name": "Default"}]
	style = str(Settings.get_value("style"))

func set_style(id: String) -> void:
	if id == style:
		return
	style = id
	_found.clear()
	Settings.put("style", id)
	style_changed.emit()

## New files were put into the folders.
func look_again() -> void:
	_found.clear()

## The file for a name, "" when there is none.
func path(asset: String) -> String:
	if _found.has(asset):
		return _found[asset]
	var folders := [style + "/" + platform + "/", style + "/", "default/" + platform + "/", "default/"]
	for folder: String in folders:
		for ext: String in EXTENSIONS:
			var file := FOLDER + folder + asset + ext
			if ResourceLoader.exists(file) or _is_new(file):
				_found[asset] = file
				return file
	_found[asset] = ""
	return ""

## The file of a style's own folder (or its platform folder), without the default style and the placeholders; "" = none.
func own_path(asset: String, of_style: String) -> String:
	for folder: String in [of_style + "/" + platform + "/", of_style + "/"]:
		for ext: String in EXTENSIONS:
			var file := FOLDER + folder + asset + ext
			if ResourceLoader.exists(file) or _is_new(file):
				return file
	return ""

## The asset itself (a scene, a material, a texture ..), or null.
func find(asset: String) -> Resource:
	var file := path(asset)
	return _read(file) if file else null

## A new node of the scene or model with this name, or null.
func make(asset: String) -> Node:
	var scene := find(asset) as PackedScene
	return scene.instantiate() if scene else null

## The model of a card: of the style, else the card's own file.
func card_model(card_id: String) -> Node3D:
	var node := make("cards/" + card_id)
	if node == null:
		var art := _own_art(card_id)
		if art and not is_picture(art):
			var scene := _read(art) as PackedScene
			node = scene.instantiate() if scene else null
	return node as Node3D

## The "art" file of a card, "" when it is not there.
func _own_art(card_id: String) -> String:
	var art := str(Library.arts.get(card_id, ""))
	if art and not art.is_absolute_path():
		art = "res://" + art
	return art if art and (ResourceLoader.exists(art) or _is_new(art)) else ""

## A file that Godot has not imported yet: put there by a maker while the game runs from Godot, or picked from the computer.
func _is_new(file: String) -> bool:
	return OS.has_feature("editor") and file.get_extension().to_lower() in ["glb", "gltf", "png", "webp", "jpg", "svg"] and FileAccess.file_exists(file)

func _read(file: String) -> Resource:
	if ResourceLoader.exists(file):
		return load(file)
	if is_picture(file):
		var image := Image.load_from_file(file)
		return ImageTexture.create_from_image(image) if image else null
	var gltf := GLTFDocument.new()
	var state := GLTFState.new()
	if gltf.append_from_file(ProjectSettings.globalize_path(file), state) != OK:
		return null
	var root := gltf.generate_scene(state)
	if root == null:
		return null
	for n in root.find_children("*", "", true, false):
		n.owner = root
	var scene := PackedScene.new()
	scene.pack(root)
	root.free()
	return scene

## A flat picture for a card, when its art is one; else null (its model is photographed, Pictures).
func card_picture(card_id: String) -> Texture2D:
	var made := find("cards/" + card_id + "_picture") as Texture2D
	if made:
		return made
	var own := find("cards/" + card_id) as Texture2D
	if own:
		return own
	var art := _own_art(card_id)
	return _read(art) as Texture2D if art and is_picture(art) else null

static func is_picture(file: String) -> bool:
	return file.get_extension().to_lower() in ["png", "webp", "jpg", "svg"]

## Plays an animation of a model by its name in ANIMATIONS, when it has one; then the animation "rest", over and over. Names are compared
## without case, "Idle" is "idle". Returns how long it takes in seconds, 0 = the model has no such animation.
static func play(model: Node, animation: String, rest := "") -> float:
	var player := _player_of(model, animation)
	if player == null:
		return 0.0
	var clip := _clip(player, animation)
	if animation.begins_with("idle"):
		player.get_animation(clip).loop_mode = Animation.LOOP_LINEAR
	player.clear_queue()
	player.play(clip, BLEND)
	var after := _clip(player, rest) if rest else ""
	if after:
		player.get_animation(after).loop_mode = Animation.LOOP_LINEAR
		player.set_blend_time(clip, after, BLEND)
		player.queue(after)
	return player.get_animation(clip).length

static func has_animation(model: Node, animation: String) -> bool:
	return _player_of(model, animation) != null

## Another rest for a model: now when it is resting, else after what it plays.
static func rest(model: Node, animation: String) -> void:
	var player := _player_of(model, animation)
	if player == null:
		return
	var now := player.current_animation.to_lower().get_file()
	if now.is_empty() or now.begins_with("idle"):
		if now != animation:
			play(model, animation)
		return
	var clip := _clip(player, animation)
	player.get_animation(clip).loop_mode = Animation.LOOP_LINEAR
	player.clear_queue()
	player.queue(clip)

static func _player_of(model: Node, animation: String) -> AnimationPlayer:
	if model:
		for player: AnimationPlayer in model.find_children("*", "AnimationPlayer", true, false):
			if _clip(player, animation):
				return player
	return null

static func _clip(player: AnimationPlayer, animation: String) -> String:
	for clip in player.get_animation_list():
		if clip.to_lower().get_file() == animation:
			return clip
	return ""
