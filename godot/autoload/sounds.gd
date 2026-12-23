extends Node
## Sounds and music, asked for by name like every other asset (Assets): a file sounds/hit.ogg in the folder of a style is the sound "hit".
## A card can have its own: sounds/3_zap_resolve. Several files hit_2, hit_3 .. are taken in turn, by chance. No file = silence.

const FADE := 1.2  ## seconds from one music to the next
const VOICES := 12

var _voices: Array[AudioStreamPlayer] = []
var _music: AudioStreamPlayer
var _playing := ""
var _wanted: Array = []
var _last := {}  # sound -> when it played: the same one twice in a moment is one

func _ready() -> void:
	process_mode = PROCESS_MODE_ALWAYS
	for bus in ["Sound", "Music"]:
		if AudioServer.get_bus_index(bus) < 0:
			AudioServer.add_bus()
			AudioServer.set_bus_name(AudioServer.bus_count - 1, bus)
	for i in VOICES:
		var v := AudioStreamPlayer.new()
		v.bus = "Sound"
		add_child(v)
		_voices.append(v)
	_volumes()
	Settings.changed.connect(func(key: String) -> void:
		if key in ["sound", "music"]:
			_volumes())
	Assets.style_changed.connect(func() -> void: music(_wanted))
	# every button of every screen
	get_tree().node_added.connect(func(n: Node) -> void:
		if n is BaseButton:
			n.pressed.connect(play.bind("button")))

func _volumes() -> void:
	for x: Array in [["Sound", "sound"], ["Music", "music"]]:
		var bus := AudioServer.get_bus_index(x[0])
		var much := float(Settings.get_value(x[1])) / 100.0
		AudioServer.set_bus_volume_db(bus, linear_to_db(maxf(much * much, 0.0001)))
		AudioServer.set_bus_mute(bus, much <= 0.0)

## Plays what happens: "hit", or the card's own "3_zap_hit". Returns whether there is a sound for it.
func play(what: String, card := "") -> bool:
	var file := ""
	for title: String in ["%s_%s" % [card, what], what] if card else [what]:
		if Assets.path("sounds/" + title):
			var all := ["sounds/" + title]
			while Assets.path("sounds/%s_%d" % [title, all.size() + 1]):
				all.append("sounds/%s_%d" % [title, all.size() + 1])
			file = all.pick_random()
			break
	if file.is_empty():
		return false
	var now := Time.get_ticks_msec()
	if now - _last.get(what, -1000) < 40:
		return true
	_last[what] = now
	for v in _voices:
		if not v.playing:
			v.stream = Assets.find(file) as AudioStream
			v.play()
			return true
	return true

## The music from now on: the first of the names that has a file. The one that plays goes on when it is the same.
func music(names: Array) -> void:
	_wanted = names
	var file := ""
	for title: String in names:
		file = Assets.path("music/" + title)
		if file:
			break
	if file == _playing:
		return
	_playing = file
	if _music:
		var old := _music
		var fade := create_tween()
		fade.tween_property(old, "volume_db", -60.0, FADE)
		fade.tween_callback(old.queue_free)
		_music = null
	var stream := load(file) as AudioStream if file else null
	if stream == null:
		return
	if stream is AudioStreamWAV:
		stream.loop_mode = AudioStreamWAV.LOOP_FORWARD
		stream.loop_end = int(stream.get_length() * stream.mix_rate)
	elif "loop" in stream:
		stream.set("loop", true)
	_music = AudioStreamPlayer.new()
	_music.bus = "Music"
	_music.stream = stream
	_music.volume_db = -30.0
	add_child(_music)
	_music.play()
	create_tween().tween_property(_music, "volume_db", 0.0, FADE)
