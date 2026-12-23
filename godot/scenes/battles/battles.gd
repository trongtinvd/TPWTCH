class_name BattlesScreen
extends Control
## A list of battles: the story, or a run of the gauntlet. The rules are in game/progress.gd, the battles in config/battles.

const Face := preload("res://scenes/ui/card_face.tscn")

static var list_id := "story"  ## which list to show
static var last := {}  ## the battle that just ended: {at, won}

var list: BattleList
var mine := {}
var decks: Array = []
var at := 0
var picks: Array = []

func _ready() -> void:
	list = Progress.load_list(list_id)
	%Title.text = list.title
	Sounds.music(["battles", "menu"])
	%Leave.pressed.connect(func() -> void: get_tree().change_scene_to_file("res://scenes/menu/menu.tscn"))
	%Fight.pressed.connect(_fight)
	%GiveUp.pressed.connect(_give_up)
	%Take.pressed.connect(func() -> void:
		Progress.take(list_id, picks)
		picks = []
		_show())
	decks = DeckStore.all().filter(func(d: Dictionary) -> bool: return list.your_deck == "" or d.name == list.your_deck)
	for d: Dictionary in decks:
		%Deck.add_item(d.name)
		if d.name == str(Settings.get_value("deck_mine")):
			%Deck.select(%Deck.item_count - 1)
	%Deck.item_selected.connect(func(_i: int) -> void: _cards())
	mine = Progress.of(list_id)
	at = mini(mine.won, list.battles.size() - 1)
	_show()
	last = {}

func _running() -> bool:
	return list.is_run and mine.run is Dictionary

func _show() -> void:
	mine = Progress.of(list_id)
	if _running():
		at = mine.run.order[mine.run.at]
	for n in %Battles.get_children():
		n.queue_free()
	var order: Array = mine.run.order if _running() else range(list.battles.size())
	if list.is_run and not _running() and list.length:
		order = order.slice(0, list.length)
	for i in order.size():
		var open: bool = i <= mine.won
		var done: bool = i < (mine.run.at if _running() else 0 if list.is_run else mine.won)
		var known: bool = open or done or not list.random_order if list.is_run else open
		var b := Button.new()
		b.text = "%d. %s%s" % [i + 1, list.battles[order[i]].name if known else "?", "  ✓" if done else ""]
		b.alignment = HORIZONTAL_ALIGNMENT_LEFT
		b.toggle_mode = true
		b.button_pressed = order[i] == at and (not list.is_run or _running())
		b.disabled = list.is_run or not open
		b.pressed.connect(func() -> void:
			at = i
			_show())
		%Battles.add_child(b)
	_battle()
	_cards()
	var offer: Array = mine.run.offer if _running() else []
	%Reward.visible = not offer.is_empty()
	%Fight.disabled = not offer.is_empty()
	if not offer.is_empty():
		_reward(offer)

func _battle() -> void:
	var battle := list.battles[at]
	var waiting: bool = list.is_run and not _running()
	%Name.text = list.title if waiting else battle.name
	%Picture.texture = null if waiting else battle.picture
	%Picture.visible = %Picture.texture != null
	var text := list.about if waiting else battle.before
	if last:
		if last.get("draw", false):
			text = "[b]A draw: this battle again, with the life and the cards from before it.[/b]\n\n" + text
		if last.won and list.battles[last.at].after:
			text = list.battles[last.at].after + "\n\n" + text
		if list.is_run and not _running():
			text = ("[b]You beat the whole run![/b]" if last.won else "[b]The run is over.[/b]") + "\n\n" + text
	if not waiting:
		var life := battle.life
		for a: Dictionary in Library.avatars:
			if a.id == (battle.avatar if battle.avatar else str(Progress.boss_deck(battle).avatar)):
				text += "\n\nAvatar: %s, %d life" % [a.name, life if life else a.life]
		for s: Dictionary in Library.stages:
			if s.id == battle.stage:
				text += "\nStage: " + str(s.name)
	if list.is_run and mine.best:
		text += "\n\nYour best run: %d won" % mine.best
	%Text.text = text
	%Fight.text = "Start a run" if waiting else "Fight"
	%GiveUp.visible = _running()
	%DeckLabel.visible = not _running()
	%Deck.visible = not _running()

func _cards() -> void:
	for box: Container in [%Cards, %Spent]:
		for n in box.get_children():
			n.queue_free()
	var deck: Dictionary = mine.run.deck if _running() else decks[%Deck.selected] if %Deck.selected >= 0 else {"cards": [], "extra": []}
	var life := "  ·  your life: %d" % mine.run.life if _running() and mine.run.life != null else ""
	%CardsTitle.text = "Your deck: %d cards and %d in the extra deck%s" % [deck.cards.size(), deck.extra.size(), life]
	for id: String in deck.cards + deck.extra:
		_face(%Cards, id)
	var spent: Array = mine.run.spent if _running() else []
	%SpentTitle.visible = not spent.is_empty()
	%SpentTitle.text = "Spent: %d" % spent.size()
	for id: String in spent:
		_face(%Spent, id).modulate.a = 0.4
	var got := Library.request({"do": "deck", "deck": deck}) if deck.cards else {"problem": "", "warning": ""}
	%Problem.text = got.problem if got.problem else got.warning

func _face(to: Container, id: String) -> CardFace:
	var face: CardFace = Face.instantiate()
	to.add_child(face)
	face.show_printed(id)
	return face

func _reward(offer: Array) -> void:
	for n in %Offer.get_children():
		n.queue_free()
	var need := mini(list.chosen, offer.size())
	for id: String in offer:
		var face := _face(%Offer, id)
		face.mouse_entered.connect(func() -> void: %OfferText.text = Library.by_id[id].text)
		face.pressed.connect(func(_f: CardFace) -> void:
			%OfferText.text = Library.by_id[id].text
			if id in picks:
				picks.erase(id)
			elif picks.size() < need:
				picks.append(id)
			_picked(need))
		face.set_meta("card", id)
	_picked(need)

func _picked(need: int) -> void:
	for face: CardFace in %Offer.get_children():
		if not face.is_queued_for_deletion():
			face.mark("picked" if face.get_meta("card") in picks else "")
	%RewardTitle.text = "You won! Choose %d cards (%d chosen)" % [need, picks.size()]
	%Take.disabled = picks.size() != need

func _fight() -> void:
	if list.is_run and not _running():
		var deck: Dictionary = decks[%Deck.selected]
		if Library.request({"do": "deck", "deck": deck}).problem:
			return
		Settings.put("deck_mine", deck.name)
		Progress.start(list_id, deck, randi() % 1000000000)
		_show()
		return
	var own: Dictionary = {} if _running() else decks[%Deck.selected]
	if own and Library.request({"do": "deck", "deck": own}).problem:
		return
	GameScreen.next_replay = {}
	GameScreen.next_options = Progress.options(list_id, at, own)
	CutscenePlayer.play(get_tree(), list.battles[GameScreen.next_options.battle.at].cutscene_before, "res://scenes/game/game.tscn")

func _give_up() -> void:
	var ask := ConfirmationDialog.new()
	ask.dialog_text = "End this run?"
	ask.ok_button_text = "End it"
	ask.cancel_button_text = "Keep going"
	ask.confirmed.connect(func() -> void:
		Progress.give_up(list_id)
		_show())
	add_child(ask)
	ask.popup_centered()
