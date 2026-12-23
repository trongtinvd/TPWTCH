extends Node
## The rules of the game (engine-cpp): one function, a request and its answer as dictionaries (engine-cpp/api/library.hpp says which).
## On Windows, Android and Linux it is the C++ library in addons/tpwtch, in the browser tpwtch.js beside the page.

signal loaded

var list: Array = []  ## the cards a deck may have
var by_id := {}
var avatars: Array = []
var arts := {}  ## card id -> its own art file
var stages: Array = []
var full_pool := {}
var problem := ""  ## why the game cannot start
var is_loaded := false

var _native: RefCounted
var _page: JavaScriptObject
var _files := {}

func _ready() -> void:
	if ClassDB.class_exists("Tpw"):
		_native = ClassDB.instantiate("Tpw")
	elif OS.has_feature("web"):
		_page = JavaScriptBridge.get_interface("window")
		while JavaScriptBridge.eval("typeof window.tpwRequest === 'function' ? 1 : 0") != 1:
			await get_tree().create_timer(0.05).timeout
	else:
		var v := Engine.get_version_info()
		if v.major == 4 and v.minor < 8:
			problem = "This project needs Godot 4.8, this is Godot %d.%d. Close it and open the project with 4.8." % [v.major, v.minor]
		else:
			problem = "The rules library is missing. Close Godot, run get-library.bat in the project folder, then open the project again."
		push_error(problem)
		return
	_load_cards()

func request(r: Dictionary) -> Dictionary:
	if _native:
		return _native.request(r)
	if _page:
		var answer: Variant = JSON.parse_string(str(_page.tpwRequest(JSON.stringify(r))))
		return Settings.whole(answer) if answer is Dictionary else {"error": "no answer"}
	return {"error": problem}

## Can the bot think in a thread of its own? (not in the browser)
func has_threads() -> bool:
	return _native != null and OS.has_feature("threads")

## Another library of its own with the same cards, for a thread that plays games beside this one; null in the browser.
func another() -> RefCounted:
	if _native == null:
		return null
	var other: RefCounted = ClassDB.instantiate("Tpw")
	other.request(_files)
	return other

## Reads the cards and stages again. drafts: {cards: [..], stages: [..]} of a maker, in the place of the files with their ids
func reload(drafts := {}) -> void:
	_load_cards(drafts)

## Every card file as it is, with the drafts of the last reload.
func files() -> Array:
	return _files.get("cards", [])

## The words a card's types can take, with other names for them: [[name, [other names]]] (config/types)
func known_types() -> Array:
	var out := []
	for vocabulary: Dictionary in _files.get("types", []):
		for n: Array in vocabulary.nodes:
			out.append([n[0], n[1]])
	return out

func _load_cards(drafts := {}) -> void:
	_files = {"do": "load", "cards": _folder("res://cards/", "cards"), "stages": _folder("res://stages/", "stages"), "types": []}
	for key: String in drafts:
		for x: Dictionary in drafts[key]:
			_files[key] = _files[key].filter(func(f: Dictionary) -> bool: return f.id != x.id) + [x]
	for file: String in Settings.read_json("res://config/types/index.json").files:
		_files.types.append(Settings.read_json("res://config/types/" + file))
	var got := request(_files)
	if got.has("error"):
		problem = "The cards could not be read: " + str(got.error)
		push_error(problem)
		return
	list = got.list
	avatars = got.avatars
	arts = got.arts
	stages = got.stages
	full_pool = got.fullPool
	by_id.clear()
	for card: Dictionary in list:
		by_id[card.id] = card
	is_loaded = true
	loaded.emit()

func _folder(dir: String, key: String) -> Array:
	var out := []
	for id: String in Settings.read_json(dir + "index.json")[key]:
		var file: Variant = Settings.read_json(dir + id + ".json")
		if file is Dictionary:
			out.append(file)
		else:
			push_error("cannot read " + dir + id + ".json")
	return out
