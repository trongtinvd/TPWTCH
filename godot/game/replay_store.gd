class_name ReplayStore
## The games played, newest first: user://replays/<time>.json, the last MAX of them.

const FOLDER := "user://replays/"
const MAX := 40

static func save(replay: Dictionary, title: String) -> void:
	if replay.get("cmds", []).is_empty():
		return
	DirAccess.make_dir_recursive_absolute(FOLDER)
	var time := Time.get_unix_time_from_system()
	Settings.write_json("%s%d.json" % [FOLDER, int(time * 1000)], {"title": title, "date": time, "replay": replay})
	var all := files()
	for i in range(MAX, all.size()):
		DirAccess.remove_absolute(FOLDER + all[i])

static func files() -> Array:
	var out := Array(DirAccess.get_files_at(FOLDER)) if DirAccess.dir_exists_absolute(FOLDER) else []
	out = out.filter(func(f: String) -> bool: return f.ends_with(".json"))
	out.sort()
	out.reverse()
	return out

## {title, date, replay} or {}
static func read(file: String) -> Dictionary:
	var x: Variant = Settings.read_json(FOLDER + file)
	return x if x is Dictionary and x.get("replay") is Dictionary else {}

static func remove(file: String) -> void:
	DirAccess.remove_absolute(FOLDER + file)

static func result_text(replay: Dictionary) -> String:
	var end: Variant = replay.get("end")
	var result: Variant = end.get("result") if end is Dictionary else replay.get("result")
	if not result is Dictionary:
		return "unfinished"
	if result.get("winner") == null:
		return "draw"
	return "%s won" % names(replay)[int(result.winner)]

static func names(replay: Dictionary) -> Array:
	var m: Variant = replay.get("meta")
	if m is Dictionary and m.get("names") is Array:
		return m.names
	return replay.get("names", ["Player 1", "Player 2"])

## Gives the player a file: a download in the browser, else the folder it was written to.
static func export(text: String, name_: String) -> void:
	if OS.has_feature("web"):
		JavaScriptBridge.download_buffer(text.to_utf8_buffer(), name_)
		return
	var f := FileAccess.open("user://" + name_, FileAccess.WRITE)
	f.store_string(text)
	f.close()
	OS.shell_show_in_file_manager(ProjectSettings.globalize_path("user://" + name_))
