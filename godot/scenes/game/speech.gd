class_name Speech
extends PanelContainer
## What the boss says in a battle: beside its bar, for as long as it takes to read. A click takes it away.

const LETTERS_A_SECOND := 14.0

var _wait: Array[BossLine] = []
var _voice := AudioStreamPlayer.new()
var _left := 0.0

func _ready() -> void:
	_voice.bus = "Sound"
	add_child(_voice)
	gui_input.connect(func(e: InputEvent) -> void:
		if e is InputEventMouseButton and e.pressed:
			_left = 0.0)
	visible = false

func say(who: String, line: BossLine) -> void:
	%Who.text = who
	_wait.append(line)
	if not visible:
		_next()

func _next() -> void:
	visible = not _wait.is_empty()
	if not visible:
		return
	var line: BossLine = _wait.pop_front()
	%Words.text = line.text
	_left = 2.0 + line.text.length() / LETTERS_A_SECOND
	if line.voice:
		_voice.stream = line.voice
		_voice.play()
		_left = maxf(_left, line.voice.get_length() + 0.5)
	modulate.a = 0.0
	create_tween().tween_property(self, "modulate:a", 1.0, 0.2)

func _process(delta: float) -> void:
	if visible:
		_left -= delta
		size.y = 0
		if _left <= 0.0:
			_next()
