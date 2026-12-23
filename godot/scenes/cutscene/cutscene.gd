class_name CutscenePlayer
extends Control
## Shows a scene of yours over the whole window, then goes on. The scene is over when it says so (a signal "finished" of its root, or of a
## Dialogue in it), else when its AnimationPlayer with autoplay has ended, else when the player clicks. Skip or Esc ends it at once.

static var scene: PackedScene
static var then := ""  ## the scene that comes after it

const FADE := 0.4

var _over := false

## Plays a cutscene and opens another screen after it; without a cutscene it opens that screen.
static func play(tree: SceneTree, cutscene: PackedScene, next: String) -> void:
	scene = cutscene
	then = next
	tree.change_scene_to_file("res://scenes/cutscene/cutscene.tscn" if cutscene else next)

func _ready() -> void:
	%Skip.pressed.connect(end)
	%Black.color.a = 1.0
	create_tween().tween_property(%Black, "color:a", 0.0, FADE)
	if scene == null:
		end()
		return
	var shown := scene.instantiate()
	%Place.add_child(shown)
	if shown is Control:
		shown.set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	var signs := [shown] + shown.find_children("*", "Dialogue", true, false)
	if shown.has_signal("finished"):
		shown.connect("finished", end)
		return
	for player: AnimationPlayer in shown.find_children("*", "AnimationPlayer", true, false):
		if player.autoplay and player.get_animation(player.autoplay).loop_mode == Animation.LOOP_NONE:
			player.animation_finished.connect(func(_a: StringName) -> void: end())
			return
	for d: Node in signs.slice(1):
		d.finished.connect(end)
		return
	%Go.visible = true
	%Go.pressed.connect(end)

func _unhandled_input(event: InputEvent) -> void:
	if event.is_action_pressed("ui_cancel"):
		end()

func end() -> void:
	if _over:
		return
	_over = true
	var fade := create_tween()
	fade.tween_property(%Black, "color:a", 1.0, FADE)
	fade.tween_callback(func() -> void: get_tree().change_scene_to_file(then))
