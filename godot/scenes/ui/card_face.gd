class_name CardFace
extends Control
## A card as the player reads it: in the hand, in lists, and (as a texture) on the board. The look is card_face.tscn: move, restyle or
## replace its parts freely, only the names with % must stay. A style can bring its own as assets/styles/<style>/ui/card_face.tscn.

signal pressed(face: CardFace)

const BACK := ""

var id := ""  ## the object in the game
var card_id := ""
var show_numbers := true  ## the 3D board puts its own on the card
const DRAWN_FOR := 320.0

var _press := Vector2.INF
var _scaled := []
var _k := 0.0

func _ready() -> void:
	Pictures.made.connect(_picture_made)
	# the scene is drawn for a card 320 wide: texts and frames follow the size it is used at
	for label: Label in find_children("*", "Label"):
		_scaled.append([label, label.get_theme_font_size("font_size")])
	for panel: Panel in find_children("*", "Panel"):
		_scaled.append([panel, panel.get_theme_stylebox("panel")])
	resized.connect(_fit)
	_fit()

func _fit() -> void:
	var k := size.x / DRAWN_FOR
	if k <= 0.0 or is_equal_approx(k, _k):
		return
	_k = k
	for part: Array in _scaled:
		if part[0] is Label:
			part[0].add_theme_font_size_override("font_size", maxi(6, roundi(part[1] * k)))
		elif part[1] is StyleBoxFlat:
			var box: StyleBoxFlat = part[1].duplicate()
			for side in 4:
				box.set_border_width(side, ceili(box.get_border_width(side) * k))
				box.set_corner_radius(side, roundi(box.get_corner_radius(side) * k))
			part[0].add_theme_stylebox_override("panel", box)

## A thing of a seat's view.
func show_object(o: Dictionary) -> void:
	id = str(o.get("id", ""))
	if o.get("hidden", false) or not o.get("cardId"):
		show_printed(BACK)
		return
	var n := Words.numbers(o)
	_show(str(o.cardId), str(o.name), Words.look(o), n.get("power", []), n.get("hp", []), str(o.get("speed", "")) if o.get("speed") else "")

## A card outside a game ("" = the back).
func show_printed(card: String) -> void:
	card_id = card
	%Back.visible = card == BACK
	%Front.visible = card != BACK
	if card == BACK:
		return
	var c: Dictionary = Library.by_id.get(card, {})
	if c.is_empty():  # an avatar, a Lesser Summon ..
		for a: Dictionary in Library.avatars:
			if a.id == card:
				_show(card, a.name, "ability", [], [a.life, a.life], "Avatar")
				return
		_show(card, card.trim_prefix(card.get_slice("_", 0) + "_").capitalize(), "ability", [], [], "")
		return
	_show(card, c.name, Words.look({"frame": c.frame, "speed": c.timing}), [c.atk, c.atk] if c.has("atk") else [], [c.hp, c.hp], c.timing if c.type == "spell" else "")

## A card that is being made: no file, no id yet. look: a key of Words.COLORS
func show_draft(art: String, title: String, look: String, power: Array, hp: Array, speed: String) -> void:
	_show(art, title, look, power, hp, speed)

func _show(card: String, title: String, look: String, power: Array, hp: Array, speed: String) -> void:
	card_id = card
	%Back.visible = false
	%Front.visible = true
	%Title.text = title
	_title_size(title)
	%Paper.color = Words.COLORS.get(look, Color.WHITE)
	%Kind.text = {"unit": "UNIT", "enchantment": "ENCHANTMENT", "extra": "EXTRA UNIT", "spell": "SPELL", "slow": "SPELL", "ability": ""}[look] + (" · " + speed.to_upper() if speed and look != "ability" else "")
	%Power.show_number(power if show_numbers else [], true)
	%Hp.show_number(hp if show_numbers else [], false)
	%Art.texture = Pictures.art(card)

## A long name is written smaller, on two lines.
func _title_size(title: String) -> void:
	for part: Array in _scaled:
		if part[0] == %Title:
			part[1] = 36 if title.length() <= 13 else 29 if title.length() <= 17 else 25
			%Title.add_theme_font_size_override("font_size", maxi(6, roundi(part[1] * maxf(_k, 0.01))))

## "", "usable" (something to do with it now), "option" (an answer), "picked"
func mark(how: String) -> void:
	%Glow.visible = how != ""
	%Glow.self_modulate = {"": Color.WHITE, "usable": Color("ffd34d"), "option": Color("ff5a4d"), "picked": Color("3fe07a")}[how]

func _picture_made(key: String) -> void:
	if key == "art:" + card_id:
		%Art.texture = Pictures.art(card_id)

func _gui_input(event: InputEvent) -> void:
	if event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT:
		if event.pressed:
			_press = event.global_position
		elif _press.distance_to(event.global_position) < 12:  # not a drag of the list
			pressed.emit(self)
