extends Control
## The deck builder: the cards on the left, the deck on the right with its avatar row under the extra deck.

const Face := preload("res://scenes/ui/card_face.tscn")
const SORTS := ["Number", "Name", "Type", "Power", "HP"]
const TYPES := ["Every type", "Units", "Enchantments", "Spells", "Extra deck"]

var deck := {"name": "", "cards": [], "extra": [], "avatar": "92_prisoner"}
var decks: Array = []

func _ready() -> void:
	for s in SORTS:
		%Sort.add_item("Sort: " + s)
	for t in TYPES:
		%Type.add_item(t)
	%Pack.add_item("Every pack")
	var packs := {}
	for c: Dictionary in Library.list:
		for p: String in c.packs:
			packs[p] = true
	for p: String in packs:
		%Pack.add_item(p)
	%Search.text_changed.connect(func(_t: String) -> void: _pool())
	for b: OptionButton in [%Sort, %Type, %Pack]:
		b.item_selected.connect(func(_i: int) -> void: _pool())
	%DeckList.item_selected.connect(func(i: int) -> void: _open(decks[i]))
	%New.pressed.connect(func() -> void: _open({"name": "", "cards": [], "extra": [], "avatar": "92_prisoner"}))
	%Save.pressed.connect(_save)
	%Delete.pressed.connect(_delete)
	%IntoGame.visible = OS.has_feature("editor")  # for the maker of the game
	%IntoGame.pressed.connect(_into_game)
	%Leave.pressed.connect(func() -> void: get_tree().change_scene_to_file("res://scenes/menu/menu.tscn"))
	_list()
	_open(decks[0])

func _list() -> void:
	decks = DeckStore.all()
	%DeckList.clear()
	for d: Dictionary in decks:
		%DeckList.add_item(d.name + (" (built in)" if d.get("builtin") else ""))

func _open(d: Dictionary) -> void:
	deck = d.duplicate(true)
	deck.erase("builtin")
	if not deck.get("avatar"):
		deck.avatar = "92_prisoner"
	%DeckName.text = deck.name + (" copy" if d.get("builtin", false) else "")
	_draw_deck()
	_pool()

func _pool() -> void:
	for n in %Pool.get_children():
		n.queue_free()
	var words: String = %Search.text.to_lower()
	var pack: String = "" if %Pack.selected == 0 else %Pack.get_item_text(%Pack.selected)
	var list: Array = Library.list.filter(func(c: Dictionary) -> bool:
		var kind: int = 4 if c.extra else {"creature": 1, "enchantment": 2, "spell": 3}[c.type]
		if %Type.selected and %Type.selected != kind:
			return false
		if pack and not pack in c.packs:
			return false
		return words == "" or c.name.to_lower().contains(words) or c.text.to_lower().contains(words))
	match %Sort.selected:
		1: list.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return a.name < b.name)
		2: list.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return [a.type, a.name] < [b.type, b.name])
		3: list.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return a.get("atk", -1) > b.get("atk", -1))
		4: list.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return a.hp > b.hp)
	for c: Dictionary in list:
		var face := _face(%Pool, c.id, _add)
		face.modulate.a = 0.35 if c.id in deck.cards or c.id in deck.extra else 1.0

func _face(to: Container, id: String, done: Callable) -> CardFace:
	var face: CardFace = Face.instantiate()
	to.add_child(face)
	face.show_printed(id)
	face.pressed.connect(func(_f: CardFace) -> void: done.call(id))
	face.mouse_entered.connect(_show_card.bind(id))
	return face

func _add(id: String) -> void:
	_show_card(id)
	var to: Array = deck.extra if Library.by_id[id].extra else deck.cards
	if id in to:
		to.erase(id)
	else:
		to.append(id)
	_draw_deck()
	_pool()

func _draw_deck() -> void:
	for box: Container in [%Main, %Extra, %Avatars]:
		for n in box.get_children():
			n.queue_free()
	for id: String in deck.cards:
		_face(%Main, id, _add)
	for id: String in deck.extra:
		_face(%Extra, id, _add)
	for a: Dictionary in Library.avatars:
		var face := _face(%Avatars, a.id, func(id: String) -> void:
			deck.avatar = id
			_show_card(id)
			_draw_deck())
		face.mark("picked" if a.id == deck.avatar else "")
	%MainTitle.text = "Deck: %d cards" % deck.cards.size()
	%ExtraTitle.text = "Extra deck: %d / 20" % deck.extra.size()
	var got := Library.request({"do": "deck", "deck": deck})
	%Problem.text = got.problem if got.problem else got.warning

func _show_card(id: String) -> void:
	var boxes: Array = []
	var title := ""
	for c: Dictionary in Library.list + Library.avatars:
		if c.id == id:
			boxes = c.boxes
			title = c.name
	var text := "[font_size=20][b]%s[/b][/font_size]\n" % title
	for b: Dictionary in boxes:
		text += "\n[b][color=#%s]%s[/color][/b]\n" % [GameScreen.BOX_COLORS.get(b.kind, "ffffff"), " · ".join([b.label] + ([b.name] if b.get("name") else []) + b.head)]
		if b.get("written"):
			text += GameScreen._plain(b.written) + "\n"
		else:
			for line: Dictionary in b.lines:
				text += GameScreen._plain(line.t) + "\n"
	%CardText.text = text

func _save() -> void:
	deck.name = %DeckName.text.strip_edges()
	if deck.name == "":
		%Problem.text = "Give the deck a name first"
	elif DeckStore.is_builtin(deck.name):
		%Problem.text = "That is a built-in deck: choose another name"
	else:
		DeckStore.save(deck.duplicate(true))
		_list()
		%Problem.text = "Saved"

## Writes the deck into config/decks.json: a built-in deck, which a Battle can name.
func _into_game() -> void:
	deck.name = %DeckName.text.strip_edges()
	if deck.name == "" or deck.name == Library.full_pool.name:
		%Problem.text = "Give the deck a name of its own first"
		return
	var file: Variant = Settings.read_json(DeckStore.PRESETS)
	var list: Array = file.decks if file is Dictionary else []
	list = list.filter(func(d: Dictionary) -> bool: return d.name != deck.name)
	list.append(deck.duplicate(true))
	Settings.write_json(DeckStore.PRESETS, {"decks": list}, "  ")
	_list()
	%Problem.text = "\"%s\" is a built-in deck now (config/decks.json)" % deck.name

func _delete() -> void:
	if DeckStore.is_builtin(deck.name):
		%Problem.text = "A built-in deck cannot be deleted"
		return
	DeckStore.remove(deck.name)
	_list()
	_open(decks[0])
