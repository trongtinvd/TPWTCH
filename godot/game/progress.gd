class_name Progress
## How far the player is in every list of battles, kept in user://progress.json: {list id: {won: battles of a story won, best: of a run,
## run: {deck, life, order, at, seed, spent, offer, draws}}}. No screen in here.

const FILE := "user://progress.json"
const FOLDER := "res://config/battles/"
const RANDOM_DECK := 25

static func lists() -> Array[String]:
	var out: Array[String] = []
	for file in ResourceLoader.list_directory(FOLDER):
		if file.get_extension() == "tres":
			out.append(file.get_basename())
	out.sort_custom(func(a: String, b: String) -> bool: return [load_list(a).is_run, a] < [load_list(b).is_run, b])
	return out

static func load_list(id: String) -> BattleList:
	return load(FOLDER + id + ".tres")

static func of(id: String) -> Dictionary:
	var all: Variant = Settings.read_json(FILE)
	var mine: Dictionary = all.get(id, {}) if all is Dictionary else {}
	return {"won": 0, "best": 0, "run": null}.merged(mine, true)

static func keep(id: String, mine: Dictionary) -> void:
	var all: Variant = Settings.read_json(FILE)
	if not all is Dictionary:
		all = {}
	all[id] = mine
	Settings.write_json(FILE, all)

## A new run with this deck.
static func start(id: String, deck: Dictionary, seed_: int) -> void:
	var list := load_list(id)
	var order: Array = range(list.battles.size())
	var rng := _rng(seed_)
	if list.random_order:
		order = _some(order, order.size(), rng)
	if list.length:
		order = order.slice(0, list.length)
	var mine := of(id)
	var own := deck.duplicate(true)
	own.erase("builtin")
	mine.run = {"deck": own, "life": null, "order": order, "at": 0, "seed": seed_, "spent": [], "offer": [], "draws": 0}
	keep(id, mine)

static func give_up(id: String) -> void:
	var mine := of(id)
	mine.run = null
	keep(id, mine)

## The options of a game (GameScreen.next_options) for a battle of a list: "at" is its place in the list (of a run: the next one).
static func options(id: String, at: int, deck: Dictionary) -> Dictionary:
	var list := load_list(id)
	var run: Variant = of(id).run
	var life: Variant = null
	var seed_ := randi() % 1000000000
	if list.is_run:
		at = run.order[run.at]
		deck = run.deck
		life = run.life
		seed_ = (int(run.seed) + 7919 * int(run.at) + 104729 * int(run.get("draws", 0))) % 1000000000  # leaving and coming back gives the same game
	var battle := list.battles[at]
	var o := {
		"seed": seed_,
		"decks": [deck, boss_deck(battle)],
		"mode": "bot",
		"bots": [null, "greedy"],
		"names": [str(Settings.get_value("name")), battle.name],
		"lives": [life, battle.life if battle.life else null],
		"cfg": {"stops": [Settings.get_value("stops"), {}]},
		"date": Time.get_unix_time_from_system() * 1000,
		"battle": {"list": id, "at": at},
	}
	if battle.stage:
		o.stage = battle.stage
	return o

static func boss_deck(battle: Battle) -> Dictionary:
	var deck := {}
	for d: Dictionary in DeckStore.all():
		if battle.deck and d.name == battle.deck and d.get("builtin", false):
			deck = d.duplicate(true)
	if deck.is_empty():
		if battle.deck:
			push_warning("%s: no deck \"%s\" in config/decks.json, a random one is used" % [battle.name, battle.deck])
		var rng := _rng(hash(battle.name))
		var pool := Library.list.filter(func(c: Dictionary) -> bool: return Market.has_value(c.id))
		deck = {
			"name": battle.name,
			"cards": _some(pool.filter(func(c: Dictionary) -> bool: return not c.extra).map(_id), RANDOM_DECK, rng),
			"extra": pool.filter(func(c: Dictionary) -> bool: return c.extra).map(_id),
			"avatar": "92_prisoner",
		}
	if battle.avatar:
		if not Library.avatars.any(func(a: Dictionary) -> bool: return a.id == battle.avatar):
			push_warning("%s: \"%s\" is no avatar" % [battle.name, battle.avatar])
		deck.avatar = battle.avatar
	return deck

## A battle is over. winner: 0 = the player, null = a draw. left: {life, cards, extra} of the player (the library's "left"). A draw ends
## no run: the same battle again, with another shuffle and with the life and the cards from before it.
static func finish(id: String, at: int, winner: Variant, left: Dictionary) -> void:
	var won: bool = winner != null and winner == 0
	var list := load_list(id)
	var mine := of(id)
	if not list.is_run:
		if won:
			mine.won = maxi(mine.won, at + 1)
			keep(id, mine)
		return
	var run: Dictionary = mine.run
	if winner == null:
		run.draws = int(run.get("draws", 0)) + 1
		keep(id, mine)
		return
	if not won:
		mine.best = maxi(mine.best, run.at)
		mine.run = null
		keep(id, mine)
		return
	run.at += 1
	mine.best = maxi(mine.best, run.at)
	if list.life_carries_over:
		run.life = left.life
	if list.cards_are_spent:
		for pile: String in ["cards", "extra"]:
			run.spent.append_array(run.deck[pile].filter(func(c: String) -> bool: return not c in left[pile]))
			run.deck[pile] = left[pile]
	if run.at >= run.order.size():
		mine.run = null
	elif list.chosen:
		run.offer = _offer(run, list.offered)
	keep(id, mine)

## Cards to choose from: none the deck has now, a spent one may come back. The cards of other games only when there are too few.
static func _offer(run: Dictionary, n: int) -> Array:
	var free := Library.list.filter(func(c: Dictionary) -> bool:
		return not c.id in run.deck.cards and not c.id in run.deck.extra and not (c.extra and run.deck.extra.size() >= 17))
	var rng := _rng(int(run.seed) + 31 * int(run.at) + 5)
	var out := _some(free.filter(func(c: Dictionary) -> bool: return Market.has_value(c.id)).map(_id), n, rng)
	return out + _some(free.filter(func(c: Dictionary) -> bool: return not Market.has_value(c.id)).map(_id), n - out.size(), rng)

static func take(id: String, cards: Array) -> void:
	var mine := of(id)
	for c: String in cards:
		mine.run.deck["extra" if Library.by_id[c].extra else "cards"].append(c)
		mine.run.spent.erase(c)
	mine.run.offer = []
	keep(id, mine)

static func _id(c: Dictionary) -> String:
	return c.id

static func _rng(seed_: int) -> RandomNumberGenerator:
	var rng := RandomNumberGenerator.new()
	rng.seed = seed_
	return rng

static func _some(from: Array, n: int, rng: RandomNumberGenerator) -> Array:
	var left := from.duplicate()
	var out := []
	while out.size() < n and not left.is_empty():
		out.append(left.pop_at(rng.randi() % left.size()))
	return out
