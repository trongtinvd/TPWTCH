extends Node
## What the player chose, kept in user://settings.json (in the browser: its storage).

signal changed(key: String)

const FILE := "user://settings.json"

var values := {
	"style": "default",  # the look of the game (config/styles.json)
	"name": "Player",
	"auto_actions": "normal",  # off: passes everything; normal: waits when a card could be used; always: never passes
	"auto_turn": true,  # a turn with nothing left to do ends by itself
	"auto_answer": {},  # a question with one possible answer, by its kind: target, pick, material, zone, mode, other
	"stops": {"own": {}, "opp": {"passing": true, "stackEmpty": true}},  # where the game waits for you: value, combat, passing, stackEmpty
	"all_events": false,
	"card_text": "written",  # written, generated, nodes
	"sound": 70,  # 0 to 100
	"music": 50,
	"quality": "auto",
}

func _ready() -> void:
	var saved: Variant = read_json(FILE)
	if saved is Dictionary:
		values.merge(saved, true)
	get_window().size_changed.connect(_scale)
	_scale()

## A window held upright (a phone) is drawn for 560 points of width, any other for 1280 x 720.
func _scale() -> void:
	var w := get_window()
	var base := Vector2i(560, 1000) if w.size.x < w.size.y else Vector2i(1280, 720)
	if w.content_scale_size != base:
		w.content_scale_size = base

func get_value(key: String) -> Variant:
	return values.get(key)

func put(key: String, value: Variant) -> void:
	values[key] = value
	write_json(FILE, values)
	changed.emit(key)

static func read_json(path: String) -> Variant:
	if not FileAccess.file_exists(path):
		return null
	return whole(JSON.parse_string(FileAccess.get_file_as_string(path)))

static func write_json(path: String, value: Variant, indent := "") -> bool:
	var file := FileAccess.open(path, FileAccess.WRITE)
	if file == null:
		push_warning("cannot write %s: %s" % [path, error_string(FileAccess.get_open_error())])
		return false
	file.store_string(JSON.stringify(value, indent))
	return true

## JSON has one kind of number and Godot reads it as 3.0: whole ones are made 3 again.
static func whole(x: Variant) -> Variant:
	match typeof(x):
		TYPE_FLOAT:
			return int(x) if x == floorf(x) and absf(x) < 1e15 else x
		TYPE_ARRAY:
			for i in x.size():
				x[i] = whole(x[i])
		TYPE_DICTIONARY:
			for k in x:
				x[k] = whole(x[k])
	return x
