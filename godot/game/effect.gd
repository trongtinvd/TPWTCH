class_name Effect
extends Node3D
## For the root of an effect scene (effects/hit.tscn ..), when it needs more than the usual. The scene is put where it happens and taken
## away when its animation (an AnimationPlayer with autoplay) and its particles are done. A child named Target is put on what the spell
## hits, and the root looks at it (-Z). A child named Flies goes from the root to Target in the time of "arrives".

@export var time := 0.0  ## seconds until it is taken away; 0 = found out from its animation and particles
@export var arrives := 0.0  ## the numbers of the damage, the hit and its sound wait this long: when the thing that flies is there

const SHORTEST := 0.3
const LONGEST := 6.0

func _ready() -> void:
	_fly.call_deferred()

func _fly() -> void:
	var flies := find_child("Flies", true, false) as Node3D
	var target := find_child("Target", true, false) as Node3D
	if flies == null or target == null or arrives <= 0.0:
		return
	var way := create_tween()
	way.tween_property(flies, "global_position", target.global_position, arrives).set_ease(Tween.EASE_IN).set_trans(Tween.TRANS_QUAD)
	way.tween_callback(flies.hide)

static func length(scene: Node) -> float:
	if scene is Effect and scene.time > 0.0:
		return scene.time
	var out: float = maxf(SHORTEST, scene.arrives + 0.1) if scene is Effect else SHORTEST
	for n: Node in [scene] + scene.find_children("*", "", true, false):
		if n is AnimationPlayer and n.autoplay:
			var clip: Animation = n.get_animation(n.autoplay)
			out = maxf(out, clip.length if clip.loop_mode == Animation.LOOP_NONE else 0.0)
		elif n is GPUParticles3D or n is CPUParticles3D:
			out = maxf(out, n.lifetime / maxf(0.01, n.speed_scale) * (2.0 - n.explosiveness))
	return minf(out, LONGEST)
