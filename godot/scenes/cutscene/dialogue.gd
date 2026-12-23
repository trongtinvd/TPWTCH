class_name Dialogue
extends Control
## Lines of text at the bottom of a cutscene, letter by letter; a click shows the whole line, the next click the next line. Write them in
## the Inspector as "Name: what they say". With an AnimationPlayer: turn Starts Itself off and add a Call Method track with say(0), say(1)
## ..: the animation waits until the player has read that line.

signal finished
signal said(line: int)

@export_multiline var lines: PackedStringArray = []
@export var starts_itself := true  ## off: say(n) is called by an animation
@export var letters_a_second := 45.0
@export var waits: AnimationPlayer  ## the animation that waits while a line is read

var at := -1
var _shown := 0.0

func _ready() -> void:
	%Box.visible = false
	if starts_itself:
		next()

func next() -> void:
	if at + 1 < lines.size():
		say(at + 1)
	else:
		%Box.visible = false
		finished.emit()

func say(line: int) -> void:
	at = line
	_shown = 0.0
	var text := lines[line] if line < lines.size() else ""
	var cut := text.find(": ")
	%Who.text = text.left(cut) if cut > 0 else ""
	%Who.visible = cut > 0
	%Words.text = text.substr(cut + 2) if cut > 0 else text
	%Words.visible_characters = 0
	%Box.visible = true
	if waits:
		waits.pause()

func _process(delta: float) -> void:
	if %Box.visible and %Words.visible_characters >= 0:
		_shown += delta * letters_a_second
		%Words.visible_characters = int(_shown) if _shown < %Words.get_total_character_count() else -1
		%More.visible = %Words.visible_characters < 0

func _input(event: InputEvent) -> void:
	if get_viewport().gui_get_hovered_control() is BaseButton:
		return
	if %Box.visible and (event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_LEFT or event.is_action_pressed("ui_accept")):
		get_viewport().set_input_as_handled()
		_click()

func _click() -> void:
	if %Words.visible_characters >= 0:
		_shown = INF
		return
	said.emit(at)
	if starts_itself:
		next()
	else:
		%Box.visible = false
		if waits:
			waits.play()
		if at == lines.size() - 1 and waits == null:
			finished.emit()
