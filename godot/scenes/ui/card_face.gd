class_name CardFace
extends Control
## A card as the player reads it: in the hand, in lists, and (as a texture) on the board. The look is card_face.tscn: move, restyle or
## replace its parts freely, only the names with % must stay. A style can bring its own as assets/styles/<style>/ui/card_face.tscn.

signal pressed(face: CardFace)

const BACK := ""

var id := ""  ## the object in the game
var card_id := ""
const DRAWN_FOR := 384.0

var _press := Vector2.INF
var _scaled := []
var _k := 0.0

func _ready() -> void:
	Pictures.made.connect(_picture_made)
	# the scene is drawn for a card 384 wide: texts and frames follow the size it is used at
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

func _show(card: String, title: String, look: String, power: Array, hp: Array, speed: String) -> void:
	card_id = card
	%Back.visible = false
	%Front.visible = true
	%Title.text = title
	var color: Color = Words.COLORS.get(look, Color.WHITE)
	%Kind.text = {"unit": "Unit", "enchantment": "Enchantment", "extra": "Extra deck unit", "spell": "Spell", "slow": "Spell", "ability": ""}[look] + (" · " + speed if speed else "")
	%Edge.self_modulate = color
	%Kind.add_theme_color_override("font_color", color.lightened(0.25))
	_number(%Power, power)
	_number(%Hp, hp)
	%Art.texture = Pictures.art(card)

func _number(badge: Control, n: Array) -> void:
	badge.visible = not n.is_empty()
	if n.is_empty():
		return
	var label: Label = badge.get_node("Number")
	label.text = str(n[0])
	label.add_theme_color_override("font_color", Color.WHITE if n[0] == n[1] else Color("7dff9a") if n[0] > n[1] else Color("ff8d85"))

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
