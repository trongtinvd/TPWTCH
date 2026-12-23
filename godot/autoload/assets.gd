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
const EXTENSIONS := [".tscn", ".scn", ".glb", ".gltf", ".tres", ".res", ".gdshader", ".png", ".webp", ".jpg", ".svg", ".ogg", ".wav"]
const ANIMATIONS := ["enter", "idle", "idle_wounded", "attack", "hit", "dies", "playing_card"]

var styles: Array = []
var platform := "windows"
var style := "default"
var _found := {}

func _ready() -> void:
	# signs such as the star: a browser has no other font to look for them in (assets/fonts/symbols.ttf: from DejaVu Sans, free)
	var font := ThemeDB.fallback_font
	font.fallbacks = font.fallbacks + [load("res://assets/fonts/symbols.ttf")]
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

## The file for a name, "" when there is none.
func path(asset: String) -> String:
	if _found.has(asset):
		return _found[asset]
	var folders := [style + "/" + platform + "/", style + "/", "default/" + platform + "/", "default/"]
	for folder: String in folders:
		for ext: String in EXTENSIONS:
			var file := FOLDER + folder + asset + ext
			if ResourceLoader.exists(file):
				_found[asset] = file
				return file
	_found[asset] = ""
	return ""

## The asset itself (a scene, a material, a texture ..), or null.
func find(asset: String) -> Resource:
	var file := path(asset)
	return load(file) if file else null

## A new node of the scene or model with this name, or null.
func make(asset: String) -> Node:
	var scene := find(asset) as PackedScene
	return scene.instantiate() if scene else null

## The model of a card: of the style, else the card's own file.
func card_model(card_id: String) -> Node3D:
	var node := make("cards/" + card_id)
	if node == null:
		var art := "res://" + str(Library.arts.get(card_id, ""))
		if art != "res://" and ResourceLoader.exists(art) and not is_picture(art):
			var scene := load(art) as PackedScene
			node = scene.instantiate() if scene else null
	return node as Node3D

## A flat picture for a card, when its art is one; else null (its model is photographed, Pictures).
func card_picture(card_id: String) -> Texture2D:
	var made := find("cards/" + card_id + "_picture") as Texture2D
	if made:
		return made
	var own := find("cards/" + card_id) as Texture2D
	if own:
		return own
	var art := "res://" + str(Library.arts.get(card_id, ""))
	return load(art) as Texture2D if is_picture(art) and ResourceLoader.exists(art) else null

static func is_picture(file: String) -> bool:
	return file.get_extension().to_lower() in ["png", "webp", "jpg", "svg"]

## Plays an animation of a model by its name in ANIMATIONS, when it has one. Names are compared without case, "Idle" is "idle".
static func play(model: Node, animation: String) -> bool:
	if model == null:
		return false
	for player: AnimationPlayer in model.find_children("*", "AnimationPlayer", true, false):
		for clip in player.get_animation_list():
			if clip.to_lower().get_file() == animation:
				player.play(clip)
				return true
	return false
