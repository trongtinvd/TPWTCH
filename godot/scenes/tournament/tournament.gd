extends Control
## Bots play each other with the chosen decks, several games at once, as long as this screen is open. Every result counts for the values
## of the cards (Market).

const LIMIT_MS := 1500  # the longest a bot thinks about one move here
const LONGEST := 1500  # commands of a game; then it is a draw

var decks: Array = []
var _threads: Array[Thread] = []
var _lock := Mutex.new()
var _stop := false
var _left := 0
var _total := 0
var _done := 0
var _playing := {}  # what the threads need, read only
var _results: Array = []  # from the threads, taken in _process
var _table := {}  # deck name -> [wins, losses, draws]

func _ready() -> void:
	%Leave.pressed.connect(func() -> void:
		_end()
		get_tree().change_scene_to_file("res://scenes/menu/menu.tscn"))
	%Start.pressed.connect(_toggle)
	for t in ["Random decks: every card gets played", "The decks chosen below, each against each"]:
		%Kind.add_item(t)
	%Kind.item_selected.connect(func(_i: int) -> void: _arrange())
	decks = DeckStore.all()
	for d: Dictionary in decks:
		%Decks.add_item(d.name)
	_arrange()
	%Status.text = "%d games played so far" % Market.matches().size()

func _arrange() -> void:
	%Decks.visible = %Kind.selected == 1
	%Size.editable = %Kind.selected == 0

func _toggle() -> void:
	if not _threads.is_empty():
		_end()
		return
	var chosen: Array = Array(%Decks.get_selected_items()).map(func(i: int) -> Dictionary: return decks[i])
	if %Kind.selected == 1 and chosen.size() < 2:
		%Status.text = "Choose at least two decks (Ctrl + click)"
		return
	var pool: Array = Library.list.filter(func(c: Dictionary) -> bool: return Market.has_value(c.id))
	_playing = {
		"decks": chosen if %Kind.selected == 1 else [],
		"main": pool.filter(func(c: Dictionary) -> bool: return not c.extra).map(func(c: Dictionary) -> String: return c.id),
		"extra": pool.filter(func(c: Dictionary) -> bool: return c.extra).map(func(c: Dictionary) -> String: return c.id),
		"avatars": Library.avatars.map(func(a: Dictionary) -> String: return a.id),
		"size": int(%Size.value),
	}
	_total = int(%Games.value)
	_left = _total
	_done = 0
	_stop = false
	_table.clear()
	%Start.text = "Stop"
	%Progress.max_value = _total
	%Progress.value = 0
	for i in clampi(OS.get_processor_count() - 1, 1, 8):
		var t := Thread.new()
		_threads.append(t)
		t.start(_play.bind(Library.another(), randi()))

func _end() -> void:
	_stop = true
	for t in _threads:
		t.wait_to_finish()
	_threads.clear()
	_take()
	%Start.text = "Start"

func _exit_tree() -> void:
	_end()

## One thread: game after game with a library of its own.
func _play(library: RefCounted, seed_: int) -> void:
	var rng := RandomNumberGenerator.new()
	rng.seed = seed_
	while true:
		_lock.lock()
		var go := _left > 0 and not _stop
		var number := _total - _left
		if go:
			_left -= 1
		_lock.unlock()
		if not go:
			return
		var two := _pair(number, rng)
		var game_seed := rng.randi() % 1000000000
		var got: Dictionary = library.request({"do": "new", "game": {"seed": game_seed, "decks": two, "mode": "botbot", "bots": ["greedy", "greedy"]}})
		if got.has("error"):
			push_error("tournament: " + str(got.error))
			return
		var moves := 0
		while moves < LONGEST:
			while library.request({"do": "think", "game": got.game, "ms": 100, "limit": LIMIT_MS}).get("more", false):
				if _stop:
					return
			if not library.request({"do": "bot", "game": got.game}).get("sent", false):
				break
			moves += 1
		var view: Dictionary = library.request({"do": "state", "game": got.game, "seat": 0}).view
		library.request({"do": "close", "game": got.game})
		var result: Variant = view.get("result")
		var played := {"date": int(Time.get_unix_time_from_system()), "seed": game_seed, "winner": result.get("winner") if result is Dictionary else null, "turns": view.turn.n,
			"names": two.map(func(d: Dictionary) -> String: return d.name), "decks": two.map(func(d: Dictionary) -> Array: return d.cards + d.extra)}
		_lock.lock()
		_results.append(played)
		_lock.unlock()

func _pair(number: int, rng: RandomNumberGenerator) -> Array:
	var chosen: Array = _playing.decks
	if chosen.is_empty():
		return [_random_deck(rng), _random_deck(rng)]
	var pairs := []
	for i in chosen.size():
		for j in chosen.size():
			if i != j:
				pairs.append([chosen[i], chosen[j]])
	return pairs[number % pairs.size()]

func _random_deck(rng: RandomNumberGenerator) -> Dictionary:
	return {"name": "Random", "cards": _some(_playing.main, _playing.size, rng), "extra": _some(_playing.extra, 5, rng), "avatar": _playing.avatars[rng.randi() % _playing.avatars.size()]}

func _some(from: Array, n: int, rng: RandomNumberGenerator) -> Array:
	var left := from.duplicate()
	var out := []
	while out.size() < n and not left.is_empty():
		out.append(left.pop_at(rng.randi() % left.size()))
	return out

func _take() -> void:
	_lock.lock()
	var new := _results
	_results = []
	_lock.unlock()
	for m: Dictionary in new:
		Market.add(m)
		_done += 1
		for side in 2:
			var row: Array = _table.get_or_add(m.names[side], [0, 0, 0])
			row[2 if m.winner == null else 0 if m.winner == side else 1] += 1
	if not new.is_empty():
		_show()

func _process(_delta: float) -> void:
	if _threads.is_empty():
		return
	_take()
	if _threads.all(func(t: Thread) -> bool: return not t.is_alive()):
		_end()
		%Status.text = "Done: %d games" % _done

func _show() -> void:
	%Progress.value = _done
	%Status.text = "%d of %d games, %d at once" % [_done, _total, _threads.size()]
	var text := ""
	if %Kind.selected == 1:
		var names := _table.keys()
		names.sort_custom(func(a: String, b: String) -> bool: return _rate(a) > _rate(b))
		for n: String in names:
			text += "[b]%s[/b]   %d won, %d lost, %d drawn (%d%%)\n" % [n, _table[n][0], _table[n][1], _table[n][2], roundi(_rate(n) * 100)]
	else:
		var values := Market.values(Market.matches())
		var ids := values.keys()
		ids.sort_custom(func(a: String, b: String) -> bool: return values[a].value > values[b].value)
		for id: String in ids:
			text += "%s   $%.2f   (%d won, %d lost)\n" % [Library.by_id[id].name, values[id].value, values[id].wins, values[id].losses]
	%Table.text = text

func _rate(n: String) -> float:
	return float(_table[n][0]) / maxi(1, _table[n][0] + _table[n][1])
