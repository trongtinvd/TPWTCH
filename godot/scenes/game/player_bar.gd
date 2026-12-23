class_name PlayerBar
extends PanelContainer
## A player: the avatar's picture, the name, the life, the action points. Gold round the picture = their turn; green = can be picked.

signal pressed

const LIFE := [Color("3f7fd8"), Color("d4524f")]

func _ready() -> void:
	%Life.add_theme_stylebox_override("fill", %Life.get_theme_stylebox("fill").duplicate())
	for n: Control in find_children("*", "Control", true, false):
		n.mouse_filter = MOUSE_FILTER_IGNORE

func show_player(p: int, who: String, player: Dictionary, full: int, is_turn: bool, is_option: bool) -> void:
	%Name.text = who
	%Life.max_value = maxi(1, maxi(full, player.life))
	%Life.value = maxi(0, player.life)
	var fill := %Life.get_theme_stylebox("fill") as GradientBox
	if fill:
		fill.from = LIFE[p]
		fill.to = LIFE[p]
	%Number.text = str(player.life)
	%Portrait.show_player(p, who, picture_id(str(player.avatar.cardId)) if player.get("avatar") else "", is_turn)
	for n in %Points.get_children():
		n.queue_free()
	for i in mini(player.ap, 12):
		var s := TextureRect.new()
		s.texture = preload("res://assets/icons/star.svg")
		s.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		s.custom_minimum_size = Vector2(16, 16)
		s.modulate = Color("ffd34d")
		s.mouse_filter = MOUSE_FILTER_IGNORE
		%Points.add_child(s)
	%Option.visible = is_option

func _process(_d: float) -> void:
	if %Option.visible:
		%Option.modulate.a = 0.6 + 0.4 * sin(Time.get_ticks_msec() * TAU / 1000.0)

func _gui_input(event: InputEvent) -> void:
	if event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_LEFT:
		pressed.emit()

## The id an avatar's picture is named after: in a battle its card can be 93_village_maiden_on_1_test_stage_life15.
static func picture_id(card_id: String) -> String:
	var out := card_id
	for a: Dictionary in Library.avatars:
		if card_id.begins_with(a.id + "_on_") or card_id.begins_with(a.id + "_life"):
			out = a.id
	return out
