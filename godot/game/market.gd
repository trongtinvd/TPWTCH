class_name Market
## What the cards are worth. Every finished bot game is kept as one line in user://matches.jsonl, and the values are worked out from all of
## them, so another formula can be tried later on the same games.
## For now: every card starts at START; a win of a deck makes each of its cards worth STEP more, a loss STEP less. A card in both decks,
## or a draw, changes nothing.

const FILE := "user://matches.jsonl"
const START := 100.0
const STEP := 0.02
const LEAST := 1.0

## The test packs with cards of other games have no value.
static func has_value(card_id: String) -> bool:
	var c: Dictionary = Library.by_id.get(card_id, {})
	return not c.is_empty() and not c.packs.any(func(p: String) -> bool: return p.begins_with("MTG") or p.begins_with("YGO"))

## match: {date, seed, winner: 0, 1 or null, turns, names: [..], decks: [[card ids], [card ids]]}
static func add(played: Dictionary) -> void:
	var file := FileAccess.open(FILE, FileAccess.READ_WRITE if FileAccess.file_exists(FILE) else FileAccess.WRITE)
	if file == null:
		push_error("cannot write " + FILE)
		return
	file.seek_end()
	file.store_line(JSON.stringify(played))

static func matches() -> Array:
	var out := []
	if FileAccess.file_exists(FILE):
		for line in FileAccess.get_file_as_string(FILE).split("\n", false):
			var m: Variant = JSON.parse_string(line)
			if m is Dictionary:
				out.append(Settings.whole(m))
	return out

## card id -> {value, history: [[number of the game, value], ..], wins, losses}
static func values(games: Array) -> Dictionary:
	var out := {}
	for c: Dictionary in Library.list:
		if has_value(c.id):
			out[c.id] = {"value": START, "history": [[0, START]], "wins": 0, "losses": 0}
	for i in games.size():
		var m: Dictionary = games[i]
		if m.get("winner") == null:
			continue
		for side in 2:
			var won: bool = side == m.winner
			for id: String in m.decks[side]:
				if not out.has(id) or id in m.decks[1 - side]:
					continue
				var v: Dictionary = out[id]
				v.value = maxf(LEAST, v.value * (1.0 + STEP) if won else v.value / (1.0 + STEP))
				v.history.append([i + 1, v.value])
				v["wins" if won else "losses"] += 1
	return out
