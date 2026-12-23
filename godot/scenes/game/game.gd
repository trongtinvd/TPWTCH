class_name GameScreen
extends Control
## The screen of one game. It draws what the seat may see (GameSession) and turns clicks into commands; the rules are the library's.

const Face := preload("res://scenes/ui/card_face.tscn")
const LOG_LINES := 400

static var next_options := {}  ## what the menu wants played
static var next_replay := {}

var session: GameSession
var view := {}
var actions: Array = []
var selected: Variant = null  # an object id, or "player0" / "player1", "pile0gy" ..
var _raw := false
var _auto := 0.0
var _logged := 0
var _was_life := [null, null]

func _ready() -> void:
	session = GameSession.new()
	add_child(session)
	session.state_changed.connect(_show)
	session.refused.connect(func(why: String) -> void: notice(Words.reason(why)))
	session.bot_thinking.connect(func(yes: bool) -> void: %FoeName.modulate.a = 0.6 if yes else 1.0)
	%Board.clicked.connect(_board_clicked)
	%Board.pile_clicked.connect(func(p: int, pile: String) -> void: select("pile%d%s" % [p, pile]))
	%Board.role_clicked.connect(func(role: String) -> void: play(Words.role_command(view, actions, role)))
	%Question.answered.connect(func(ids: Array) -> void: play({"t": "answer", "ids": ids}))
	%Question.command.connect(play)
	%Question.picks_changed.connect(_marks)
	%Pass.pressed.connect(func() -> void: play(Words.command(actions, "pass")))
	%Draw.pressed.connect(func() -> void: play(Words.command(actions, "draw")))
	%DetailsClose.pressed.connect(func() -> void: select(null))
	%DetailsMore.toggled.connect(func(on: bool) -> void:
		_raw = on
		_details())
	%Swap.pressed.connect(session.change_seat)
	%PanelsButton.pressed.connect(func() -> void: %Side.visible = not %Side.visible)
	%SettingsButton.pressed.connect(func() -> void: add_child(preload("res://scenes/menu/settings_panel.tscn").instantiate()))
	%LeaveButton.pressed.connect(_leave)
	for p in 2:
		var bar: Control = [%Me, %Foe][p]
		bar.gui_input.connect(_bar_input.bind(p == 0))
	Settings.changed.connect(func(_k: String) -> void: _log(true))
	resized.connect(_arrange)
	_arrange()
	if not Library.is_loaded:
		await Library.loaded
	var why := session.start_replay(next_replay) if next_replay else session.start(next_options)
	if why:
		notice(why)

func _arrange() -> void:
	var tall := size.x < size.y * 1.15
	%PanelsButton.visible = tall
	%Side.visible = not tall
	%Side.offset_top = 60.0
	%Details.offset_right = size.x - 8 if tall else 318.0
	%Details.anchor_bottom = 0.42 if tall else 1.0
	%Details.offset_bottom = 0.0 if tall else -160.0
	%Side.offset_left = 8 - size.x if tall else -318.0
	%Side.anchor_bottom = 0.6 if tall else 1.0
	%Side.offset_bottom = 0.0 if tall else -204.0
	var bar := minf(230, size.x / 2 - 8)
	for b: Control in [%Me, %Foe]:
		b.offset_left = -bar
		b.offset_right = bar
	%Foe.offset_top = 56 if tall else 8
	%Foe.offset_bottom = %Foe.offset_top + 44
	%Actions.offset_top = -244 if tall else -196
	%Actions.offset_bottom = %Actions.offset_top + 44
	%Question.offset_left = -minf(300, size.x / 2 - 6)
	%Question.offset_right = -%Question.offset_left
	%Question.offset_bottom = -250.0 if tall else -204.0
	%Question.offset_top = %Question.offset_bottom - 56
	var left := 8.0 if tall else 326.0
	%Board.open_area = Rect2(left, %Foe.offset_bottom + 6, size.x - 2 * left, size.y - %Foe.offset_bottom - (254 if tall else 208))

# ---- drawing

func _show(state: Dictionary) -> void:
	view = state.view
	actions = state.actions
	%Swap.visible = state.game.kind == "self"
	_bar(%Me, "Me", view.seat, state)
	_bar(%Foe, "Foe", 1 - view.seat, state)
	%Question.show_view(view)
	_hand()
	_stack()
	_marks()
	_details()
	_log(false)
	var t: Dictionary = view.turn
	var whose := "Your turn" if t.player == view.seat else "Your foe's turn"
	var wait := "" if state.waiting == null else " · your move" if state.waiting == view.seat else " · waiting for your foe"
	%Turn.text = "Turn %d · %s%s" % [t.n, whose, wait]
	%Pass.disabled = Words.command(actions, "pass").is_empty()
	%Draw.visible = not Words.command(actions, "draw").is_empty()
	if view.get("result"):
		_over(view.result)
	else:
		_think()

func _bar(bar: Control, prefix: String, p: int, state: Dictionary) -> void:
	var player: Dictionary = view.players[p]
	get_node("%" + prefix + "Name").text = "%s (%s)" % [state.game.names[p], player.avatar.name if player.get("avatar") else "-"]
	get_node("%" + prefix + "Name").add_theme_color_override("font_color", Words.PLAYER_COLORS[0 if p == view.seat else 1].lightened(0.45))
	get_node("%" + prefix + "Ap").text = "✦ %d" % player.ap
	get_node("%" + prefix + "Hand").text = "Hand %d" % player.counts.hand
	var life: ProgressBar = get_node("%" + prefix + "Life")
	var full: int = player.startLife
	for a: Dictionary in Library.avatars:  # life carried over from the battle before: the bar shows what is gone
		if next_options.has("battle") and p == 0 and a.id == next_options.decks[0].avatar:
			full = maxi(full, a.life)
	life.max_value = maxi(full, player.life)
	life.value = maxi(player.life, 0)
	life.get_node("Number").text = str(player.life)
	life.modulate = Color.WHITE if p == view.seat else Color(1.6, 0.75, 0.75)
	var option: bool = Words.is_asked(view) and (p in view.choice.options)
	bar.self_modulate = Color("ff8d85") if option else Color("ffe28a") if view.turn.player == p else Color.WHITE
	if _was_life[p] != null and _was_life[p] != player.life:
		%Board.float_text(Vector3(-4 if p == view.seat else 4, 1.5, 6 if p == view.seat else -6), player.life - _was_life[p])
	_was_life[p] = player.life

func _hand() -> void:
	var ids: Array = view.piles.hand[view.seat]
	var faces := %Hand.get_children()
	for i in maxi(ids.size(), faces.size()):
		if i >= ids.size():
			faces[i].queue_free()
			continue
		var face: CardFace = faces[i] if i < faces.size() else Face.instantiate()
		if i >= faces.size():
			%Hand.add_child(face)
			face.pressed.connect(_face_pressed)
		face.show_object(Words.object(view, ids[i]))

func _face_pressed(face: CardFace) -> void:
	_object_clicked(face.id)

func _stack() -> void:
	for n in %Stack.get_children():
		n.queue_free()
	%StackTitle.text = "Stack (top resolves first)" if not view.stack.is_empty() else "Stack: empty"
	for id: String in view.stack:
		var o := Words.object(view, id)
		var b := Button.new()
		var hp := "no HP" if o.get("stackHp") == null else "HP %s" % o.stackHp
		b.text = "%s  (%s)" % [o.get("name", "a hidden spell"), hp]
		b.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		b.alignment = HORIZONTAL_ALIGNMENT_LEFT
		b.add_theme_color_override("font_color", Words.PLAYER_COLORS[0 if o.get("controller") == view.seat else 1].lightened(0.5))
		b.set_meta("id", id)
		b.pressed.connect(func() -> void: _object_clicked(id))
		%Stack.add_child(b)

## What can be used or answered now, on the board, in the hand and on the stack.
func _marks() -> void:
	var marks := {}
	if Words.is_asked(view):
		for x: Variant in view.choice.options:
			marks[x] = "picked" if x in %Question.picks else "option"
	else:
		for c: Dictionary in actions:
			for key in ["card", "obj"]:
				if c.has(key) and str(c[key]) != "player":
					marks[c[key]] = "usable"
	if selected is String and not marks.has(selected):
		marks[selected] = "selected"
	var roles := {}
	for role in ["combat", "passing"]:
		if Words.has_role(view, role):
			for a: Dictionary in view.players[view.seat].abilities:
				if a.get("role") == role:
					roles[role] = {"text": a.name, "can": not Words.role_command(view, actions, role).is_empty()}
	%Board.show_view(view, false, marks, roles)
	for face: CardFace in %Hand.get_children():
		if not face.is_queued_for_deletion():
			var how: String = marks.get(face.id, "")
			face.mark("usable" if how == "selected" and false else "" if how == "selected" else how)
	for b in %Stack.get_children():
		var how: String = marks.get(b.get_meta("id", ""), "")
		b.self_modulate = {"option": Color("ff9a90"), "picked": Color("8dffb0")}.get(how, Color.WHITE)

func select(what: Variant) -> void:
	selected = what
	_details()
	_marks()

func _details() -> void:
	for n in %Commands.get_children():
		n.queue_free()
	%Details.visible = selected != null
	%DetailsMore.visible = false
	if selected == null:
		return
	var s := str(selected)
	var text := ""
	if s.begins_with("pile"):
		var p := int(s[4])
		var pile := s.substr(5)
		%DetailsName.text = "%s %s" % ["Your" if p == view.seat else "Your foe's", Words.PILES[pile]]
		var ids: Array = view.piles.get(pile, [[], []])[p]
		if pile == "deck" or ids.is_empty():
			text = "%d cards" % view.players[p].counts[pile]
		else:
			var scroll := ScrollContainer.new()
			scroll.custom_minimum_size.y = 330
			scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
			var grid := HFlowContainer.new()
			grid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			scroll.add_child(grid)
			for i in range(ids.size() - 1, -1, -1):  # the newest first
				var face: CardFace = Face.instantiate()
				grid.add_child(face)
				face.show_object(Words.object(view, ids[i]))
				if actions.any(func(c: Dictionary) -> bool: return c.get("card") == ids[i] or str(c.get("obj")) == ids[i]):
					face.mark("usable")
				face.pressed.connect(_face_pressed)
			%Commands.add_child(scroll)
	elif s.begins_with("player"):
		var p := int(s[6])
		var player: Dictionary = view.players[p]
		%DetailsName.text = str(player.avatar.name) if player.get("avatar") else "Player"
		text = _boxes(player.get("boxes", []))
		text += _statuses(player)
	else:
		var o := Words.object(view, s)
		if o.is_empty():
			selected = null
			%Details.visible = false
			return
		%DetailsName.text = "A hidden card" if o.get("hidden") else str(o.name)
		for entry: Dictionary in Words.menu(view, actions, s):
			var b := Button.new()
			b.text = entry.text
			b.theme_type_variation = "GoButton"
			b.pressed.connect(func() -> void: play(entry.cmd))
			%Commands.add_child(b)
		text = "[color=#aeb6dd]%s[/color]\n" % Words.type_line(view, o)
		text += _boxes(Words.boxes(view, o))
		text += _statuses(o)
		%DetailsMore.visible = true
	%DetailsText.text = text

const BOX_COLORS := {"default": "9aa3b8", "activate": "4f8fe8", "trigger": "e8923a", "passive": "a56be0", "condition": "d9b44a", "materials": "ea7bb0"}

func _boxes(list: Array) -> String:
	var out := ""
	for b: Dictionary in list:
		var head: Array = [b.label] + ([b.name] if b.get("name") else []) + b.get("head", [])
		out += "\n[b][color=#%s]%s[/color][/b]\n" % [BOX_COLORS.get(b.kind, "ffffff"), _plain(" · ".join(head))]
		if b.get("written") and not _raw:
			out += _plain(b.written) + "\n"
		else:
			for line: Dictionary in b.lines:
				out += _plain(line.t) + "\n"
	return out

func _statuses(o: Dictionary) -> String:
	var out := ""
	for s: Dictionary in o.get("statuses", []):
		var t := Words.status_text(view, s)
		if t:
			out += "• " + _plain(t) + "\n"
	for m: Dictionary in o.get("maps", []):
		if not _raw and not m.get("sourceName") and m.get("kind") != "status":
			continue  # what the avatars' own rules do is the same for every card
		var by := "a hidden source" if m.get("hidden") else str(m.sourceName) if m.get("sourceName") else str(m.get("spell", "an effect"))
		out += "• " + _plain("%s: %s" % [by, m.desc if m.get("desc") else m.get("text", "")]) + "\n"
	return "\n[b]Now[/b]\n" + out if out else ""

static func _plain(t: String) -> String:
	return t.replace("[", "[lb]")

func _log(all: bool) -> void:
	var list: Array = session.log_entries[session.seat]
	if all or _logged > list.size():
		%Log.clear()
		_logged = 0
	var everything: bool = Settings.get_value("all_events")
	for i in range(_logged, list.size()):
		var e: Dictionary = list[i]
		for line: String in e.words.get("start", []):
			_line(line, -1)
		if e.words.say:
			_line(e.words.say, e.p)
		for k in e.words.ev.size():
			if everything or not k in e.words.minor:
				_line(e.words.ev[k], e.p)
	_logged = list.size()

func _line(t: String, p: int) -> void:
	var color: String = "c9cfe8" if p < 0 else Words.PLAYER_COLORS[0 if p == session.seat else 1].lightened(0.55).to_html(false)
	if t.begins_with("—"):
		color = "ffd34d"
	%Log.append_text("[color=#%s]%s[/color]\n" % [color, _plain(t[0].to_upper() + t.substr(1))])
	if %Log.get_paragraph_count() > LOG_LINES:
		%Log.remove_paragraph(0)

func notice(text: String) -> void:
	%Notice.text = text
	%Notice.modulate.a = 1.0
	var t := create_tween()
	t.tween_interval(1.6)
	t.tween_property(%Notice, "modulate:a", 0.0, 0.6)

# ---- the player

func _bar_input(event: InputEvent, me: bool) -> void:
	if event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_LEFT and view:
		var p: int = view.seat if me else 1 - view.seat
		if Words.is_asked(view) and p in view.choice.options:
			%Question.click(p)
		else:
			select("player%d" % p)

func _board_clicked(id: Variant, zone: Variant) -> void:
	if view.is_empty():
		return
	var option: Variant = Words.option_at(view, id, zone)
	if option != null:
		%Question.click(option)
	else:
		select(id)

func _object_clicked(id: String) -> void:
	if Words.is_asked(view) and id in view.choice.options:
		%Question.click(id)
		selected = id
		_details()
	elif selected == id:  # a second click plays the only thing it can do
		var menu := Words.menu(view, actions, id)
		if menu.size() == 1:
			play(menu[0].cmd)
	else:
		select(id)

func play(c: Dictionary) -> void:
	if c.is_empty():
		return
	var warn := Words.warning(view, actions, c)
	if warn:
		var ask := ConfirmationDialog.new()
		ask.dialog_text = warn.text
		ask.dialog_autowrap = true
		ask.min_size = Vector2i(380, 120)
		ask.ok_button_text = warn.yes
		ask.cancel_button_text = warn.no
		ask.confirmed.connect(func() -> void: session.send(c))
		ask.visibility_changed.connect(func() -> void:
			if not ask.visible:
				ask.queue_free())
		add_child(ask)
		ask.popup_centered()
		return
	session.send(c)

## What the client does by itself, a moment later so that it can be seen.
func _think() -> void:
	_auto = 0.0
	if session.state.waiting != view.seat or next_replay:
		return
	if Words.auto_answer(view, Settings.get_value("auto_answer")) != null or not Words.auto_command(view, actions, Settings.values).is_empty():
		_auto = 0.35

func _process(delta: float) -> void:
	if _auto <= 0.0:
		return
	_auto -= delta
	if _auto > 0.0:
		return
	var ids: Variant = Words.auto_answer(view, Settings.get_value("auto_answer"))
	if ids != null:
		session.send({"t": "answer", "ids": ids})
		return
	var c := Words.auto_command(view, actions, Settings.values)
	if not c.is_empty():
		session.send(c)

func _over(result: Dictionary) -> void:
	if has_node("Over"):
		return
	var panel := preload("res://scenes/game/over.tscn").instantiate()
	panel.name = "Over"
	add_child(panel)
	var winner: Variant = result.get("winner")
	if next_options.has("battle") and not next_replay:
		var battle: Dictionary = next_options.battle
		var won: bool = winner != null and winner == 0
		Progress.finish(battle.list, battle.at, won, Library.request({"do": "left", "game": session.id, "seat": 0}))
		BattlesScreen.list_id = battle.list
		BattlesScreen.last = {"at": battle.at, "won": won}
	panel.show_result("A draw" if winner == null else "You won" if winner == view.seat else "You lost", session)

func _leave() -> void:
	get_tree().change_scene_to_file("res://scenes/battles/battles.tscn" if next_options.has("battle") and not next_replay else "res://scenes/menu/menu.tscn")
