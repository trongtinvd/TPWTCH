extends SubViewportContainer
## Two models of the game dancing beside the menu, others every ten seconds.

var _slots := []  # [{root, model, born}]
var _time := 0.0
var _next := 0.0

func start() -> void:
	_change()

func _change() -> void:
	_next = 10.0
	for s: Dictionary in _slots:
		s.root.queue_free()
	_slots.clear()
	var cards: Array = Library.list.duplicate()
	cards.shuffle()
	for c: Dictionary in cards:
		if _slots.size() == 2:
			break
		var model := Assets.card_model(c.id)
		if model == null:
			continue
		var top := Node3D.new()
		var turn := Node3D.new()
		top.add_child(turn)
		turn.add_child(model)
		Pictures.fit(model, 1.9)
		Assets.play(model, "idle")
		model.position.y -= 0.95
		%World.add_child(top)
		_slots.append({"root": top, "turn": turn, "born": _time})

func _process(delta: float) -> void:
	if _slots.is_empty() or not visible:
		return
	_time += delta
	_next -= delta
	if _next < 0:
		_change()
	var wide := tan(deg_to_rad(17.5)) * 10 * size.x / maxf(1, size.y)
	for i in _slots.size():
		var s: Dictionary = _slots[i]
		var at := i * PI / 2
		var way := -1.0 if i else 1.0
		var age := minf(1, (_time - s.born) / 0.45)
		var grow := maxf(0, 1 + 1.7 * pow(age - 1, 3) + 0.7 * pow(age - 1, 2))
		s.root.position = Vector3((1.0 if i else -1.0) * wide * 0.72, absf(sin(_time * 3 + at)) * 0.6 - 0.3, 0)
		s.turn.rotation = Vector3(0, way * sin(_time * 1.6 + at) * 0.9, way * sin(_time * 3 + at) * 0.14)
		var squash := 1 + 0.07 * sin(_time * 6 + at)
		s.root.scale = Vector3(grow / sqrt(squash), grow * squash, grow / sqrt(squash)).max(Vector3.ONE * 0.001)
