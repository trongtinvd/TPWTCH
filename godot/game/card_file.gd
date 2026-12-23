class_name CardFile
## The files of the cards and the stages (cards/<id>.json, stages/<id>.json, each folder with an index.json): written the same way the
## Card Builder writes them, so a change shows in git as the change it is.

const WIDTH := 120

## A card or a stage as the text of its file: what fits on a line stays on one line, so a spell reads like code.
static func text(x: Dictionary) -> String:
	return _put(x, "", 0) + "\n"

static func _put(x: Variant, pad: String, used: int) -> String:
	var flat := _flat(x)
	if not (x is Array or x is Dictionary) or pad and pad.length() + used + flat.length() < WIDTH:
		return flat
	var next := pad + "  "
	var rows := PackedStringArray()
	if x is Array:
		for y: Variant in x:
			rows.append(next + _put(y, next, 1))
	else:
		for k: String in x:
			rows.append(next + JSON.stringify(k) + ": " + _put(x[k], next, k.length() + 5))
	if rows.is_empty():
		return flat
	var ends := ["[", "]"] if x is Array else ["{", "}"]
	return "%s\n%s\n%s%s" % [ends[0], ",\n".join(rows), pad, ends[1]]

static func _flat(x: Variant) -> String:
	var parts := PackedStringArray()
	if x is Array:
		for y: Variant in x:
			parts.append(_flat(y))
		return "[" + ", ".join(parts) + "]"
	if x is Dictionary:
		for k: String in x:
			parts.append(JSON.stringify(k) + ": " + _flat(x[k]))
		return "{" + ", ".join(parts) + "}"
	return JSON.stringify(x)

## An id for a new file of a folder: the next number and the name, 118_the_lord_of_sand.
static func new_id(folder: String, title: String) -> String:
	var highest := 0
	for id: String in ids(folder):
		highest = maxi(highest, int(id.get_slice("_", 0)))
	var word := RegEx.create_from_string("[^a-z0-9]+").sub(title.to_lower().replace("'", "").replace("’", ""), "_", true)
	while word.begins_with("_"):
		word = word.substr(1)
	word = word.trim_suffix("_")
	return "%d_%s" % [highest + 1, word if word else folder.trim_suffix("s")]

static func ids(folder: String) -> Array:
	return Settings.read_json("res://%s/index.json" % folder)[folder]

## Writes cards/<id>.json or stages/<id>.json and puts it on the list of its folder. "" = done, else why not.
static func save(folder: String, x: Dictionary) -> String:
	var why := _write("res://%s/%s.json" % [folder, x.id], text(x))
	if why:
		return why
	var list := ids(folder)
	if x.id in list:
		return ""
	list.append(x.id)
	list.sort_custom(func(a: String, b: String) -> bool:
		var n := int(a.get_slice("_", 0))
		var m := int(b.get_slice("_", 0))
		return n < m if n != m else a < b)
	return _write("res://%s/index.json" % folder, JSON.stringify({folder: list}, "  ") + "\n")

static func _write(path: String, what: String) -> String:
	var f := FileAccess.open(path, FileAccess.WRITE)
	if f == null:
		return "cannot write %s: %s" % [path, error_string(FileAccess.get_open_error())]
	f.store_string(what)
	return ""
