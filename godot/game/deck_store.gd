class_name DeckStore
## The player's decks: {name, cards, extra, avatar}. The built-in ones come first and are never overwritten.

const FILE := "user://decks.json"
const PRESETS := "res://config/decks.json"

static func all() -> Array:
	var out: Array = [Library.full_pool.duplicate(true)]
	var preset: Variant = Settings.read_json(PRESETS)
	if preset is Dictionary:
		for d: Dictionary in preset.decks:
			d.builtin = true
			out.append(d)
	var own: Variant = Settings.read_json(FILE)
	if own is Array:
		out.append_array(own)
	return out

static func save(deck: Dictionary) -> void:
	var own: Variant = Settings.read_json(FILE)
	var list: Array = own if own is Array else []
	deck.erase("builtin")
	for i in list.size():
		if list[i].name == deck.name:
			list[i] = deck
			Settings.write_json(FILE, list)
			return
	list.append(deck)
	Settings.write_json(FILE, list)

static func remove(deck_name: String) -> void:
	var own: Variant = Settings.read_json(FILE)
	if own is Array:
		Settings.write_json(FILE, own.filter(func(d: Dictionary) -> bool: return d.name != deck_name))

static func is_builtin(deck_name: String) -> bool:
	return all().any(func(d: Dictionary) -> bool: return d.name == deck_name and d.get("builtin", false))
