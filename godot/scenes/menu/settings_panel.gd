extends PanelContainer
## The settings, over the menu or a game.

const KINDS := {"target": "targets", "pick": "picks", "material": "fusion materials", "zone": "zones", "mode": "modes", "other": "other questions"}

func _ready() -> void:
	%Close.pressed.connect(queue_free)
	%PlayerName.text = str(Settings.get_value("name"))
	%PlayerName.text_changed.connect(func(t: String) -> void: Settings.put("name", t))
	for s: Dictionary in Assets.styles:
		%Style.add_item(s.name)
		if s.id == Assets.style:
			%Style.select(%Style.item_count - 1)
	%Style.item_selected.connect(func(i: int) -> void: Assets.set_style(Assets.styles[i].id))
	for x: Array in [[%Sound, "sound"], [%Music, "music"]]:
		x[0].value = Settings.get_value(x[1])
		x[0].value_changed.connect(func(v: float) -> void: Settings.put(x[1], int(v)))
	%Sound.drag_ended.connect(func(_c: bool) -> void: Sounds.play("button"))
	var ways := ["off", "normal", "always"]
	for t in ["Pass everything", "Wait when a card could be used", "Never pass for me"]:
		%Actions_.add_item(t)
	%Actions_.select(ways.find(Settings.get_value("auto_actions")))
	%Actions_.item_selected.connect(func(i: int) -> void: Settings.put("auto_actions", ways[i]))
	_box(%Boxes, "End a turn with nothing left to do", Settings.get_value("auto_turn"), func(on: bool) -> void: Settings.put("auto_turn", on))
	_box(%Boxes, "Show all events in the log", Settings.get_value("all_events"), func(on: bool) -> void: Settings.put("all_events", on))
	for kind: String in KINDS:
		_box(%Answers, "Answer %s with only one choice" % KINDS[kind], Settings.get_value("auto_answer").get(kind, false), func(on: bool) -> void:
			var a: Dictionary = Settings.get_value("auto_answer")
			a[kind] = on
			Settings.put("auto_answer", a))
	for who: String in ["own", "opp"]:
		for stop: String in Words.STOPS:
			_box(%Stops, "%s: %s" % ["Your turn" if who == "own" else "Foe's turn", Words.STOP_NAMES[stop]],
				Settings.get_value("stops")[who].get(stop, false), func(on: bool) -> void:
					var s: Dictionary = Settings.get_value("stops")
					s[who][stop] = on
					Settings.put("stops", s)
					var game := get_parent() as GameScreen
					if game and game.session:
						game.session.send({"t": "setStop", "role": who, "kind": stop, "on": on}))

func _box(to: Container, text: String, on: Variant, done: Callable) -> void:
	var b := CheckBox.new()
	b.text = text
	b.button_pressed = (true if on else false)
	b.toggled.connect(done)
	to.add_child(b)
