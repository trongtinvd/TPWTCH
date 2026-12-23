class_name GameScreen
extends Control
## The screen of one game, or of a replay. It draws what the seat may see (GameSession) and turns clicks into commands; the rules are
## the library's. The parts are scenes and scripts of their own in this folder; move and restyle them freely, the % names must stay.

const STEPS := {"start": "Start step", "main": "Main phase"}
const STOP_WORDS := {"stackEmpty": "stack empty", "value": "the Value spell put on the stack", "combat": "the Combat spell put on the stack",
	"passing": "the Passing spell put on the stack"}
const HELP := ["Drag: pan · Wheel: zoom · Right click: pass", "Drag: orbit · Wheel: zoom · Right-drag: pan"]

static var next_options := {}  ## what the menu wants played
static var next_replay := {}
static var next_at := 0  ## the command the replay starts at
static var play_on := false  ## the replay goes on as a game from there

var session: GameSession
var _battle: Battle  # of the story or a run: its boss may have lines
var _said: Array[BossLine] = []
var view := {}
var actions: Array = []
var names := ["Player", "Bot"]

var _selected: Variant = null  # what the inspector shows: {obj}, {player}, {zone}, {trig}
var _hover: Variant = null
var _pile := {}  # {p, pile}
var _asker := ""  # the card whose cast or activation asks
var _wish := {}  # {card, zone}: a unit dropped on a zone goes there
var _muted := {}
var _last_click := ["", 0]
var _note := ""
var _note_until := 0
var _auto := 0.0
var _link := ""  # the stack row under the mouse
var _drops := false
var _over := false
var _at := 0  # the replay's command
var _playing := false
var _speed := 1.0
var _step_in := 0.0

func _ready() -> void:
	session = GameSession.new()
	add_child(session)
	session.state_changed.connect(_show)
	session.refused.connect(func(why: String) -> void: notice("Not possible: " + Words.reason(why)))
	session.bot_thinking.connect(func(yes: bool) -> void: %Foe.modulate.a = 0.75 if yes else 1.0)
	%Overlay.place = _place
	%Board.clicked.connect(_board_clicked)
	%Board.hovered.connect(_board_hovered)
	%Board.dropped.connect(_dropped)
	%Board.dragging.connect(func(on: bool) -> void:
		_drops = on
		%StackPanel.self_modulate = Color(0.75, 1.3, 0.9) if on else Color.WHITE)
	%StackPanel.picked.connect(func(id: String) -> void: _picked_option(id) or pin({"obj": id}))
	%StackPanel.hovered.connect(func(id: Variant) -> void:
		_link = str(id) if id != null else ""
		_hovered({"obj": id} if id != null else null)
		_marks())
	%StackPanel.export_wanted.connect(_export_log)
	%Question.answered.connect(func(ids: Array) -> void: send({"t": "answer", "ids": ids}))
	%Question.command.connect(send)
	%Question.changed.connect(_board)
	%Question.hovered.connect(_hovered)
	%Question.pinned.connect(pin)
	%Inspector.closed.connect(func() -> void:
		_hover = null
		pin(null))
	%Inspector.command.connect(play)
	%Inspector.hovered.connect(_hovered)
	%Pile.closed.connect(func() -> void: _open_pile({}))
	%Pile.picked.connect(func(id: String) -> void:
		pin({"obj": id})
		_open_menu(id))
	%Pile.hovered.connect(func(id: Variant) -> void: _hovered({"obj": id} if id != null else null))
	%Me.pressed.connect(func() -> void: _bar_clicked(view.seat))
	%Foe.pressed.connect(func() -> void: _bar_clicked(1 - view.seat))
	%Me.mouse_entered.connect(func() -> void: _hovered({"player": view.seat}))
	%Foe.mouse_entered.connect(func() -> void: _hovered({"player": 1 - view.seat}))
	for b: Control in [%Me, %Foe]:
		b.mouse_exited.connect(func() -> void: _hovered(null))
	%Menu.id_pressed.connect(func(i: int) -> void: play(%Menu.get_item_metadata(i)))
	%Draw.pressed.connect(func() -> void: play(Words.command(actions, "draw")))
	%Pass.pressed.connect(func() -> void: play(Words.command(actions, "pass")))
	%Surrender.pressed.connect(_surrender)
	%Rematch.pressed.connect(rematch)
	%ViewButton.pressed.connect(func() -> void:
		%Board.show_side(%Board.top_view)
		_view_words())
	%Swap.pressed.connect(session.change_seat)
	%AutoTurn.pressed.connect(func() -> void: _set_side("auto_turn", not Settings.get_value("auto_turn")))
	%Actions.pressed.connect(func() -> void:
		_set_side("auto_actions", {"off": "normal", "normal": "always", "always": "off"}[Settings.get_value("auto_actions")]))
	%StopsButton.pressed.connect(func() -> void: %Stops.visible = not %Stops.visible)
	%SettingsButton.pressed.connect(func() -> void: add_child(preload("res://scenes/menu/settings_panel.tscn").instantiate()))
	%Exit.pressed.connect(_exit)
	_make_stops()
	_replay_buttons()
	resized.connect(_arrange)
	Settings.changed.connect(func(key: String) -> void:
		if view and key in ["auto_turn", "auto_actions", "stops", "auto_answer"]:
			_side()
			_think(0.0))
	_view_words()
	_arrange()
	if not Library.is_loaded:
		await Library.loaded
	var why := ""
	if next_options.has("battle") and next_replay.is_empty():
		_battle = Progress.load_list(next_options.battle.list).battles[next_options.battle.at]
	Sounds.music([str((next_replay.get("meta", {}) if next_replay else next_options).get("stage", "")), "battle"].filter(func(x: String) -> bool: return x != ""))
	%Board.stage = str((next_replay.get("meta", {}) if next_replay else next_options).get("stage", ""))
	if next_replay:
		_at = clampi(next_at, 0, next_replay.cmds.size())
		why = session.show_replay(next_replay, _at)
	else:
		why = session.start(next_options)
	if why:
		%Status.text = why

func watching() -> bool:
	return not next_replay.is_empty() and not play_on

# ---- where the panels are

func _tall() -> bool:
	return size.x < size.y

func _set_box(c: Control, box: Rect2) -> void:
	c.position = box.position
	c.size = box.size

func _arrange() -> void:
	var tall := _tall()
	var safe := 0.0
	if OS.has_feature("mobile"):
		safe = DisplayServer.get_display_safe_area().position.y * size.y / maxf(1, DisplayServer.window_get_size().y)
	%Help.visible = not tall
	%Hud.visible = not tall
	%StopsButton.visible = tall and not watching()
	%Inspector.get_node("%ArtBack").custom_minimum_size.y = 84 if tall else 140
	%Stops.visible = not tall and not watching()
	%Turns.small = tall
	var w := size.x
	var h := size.y
	if tall:
		var top := h * 0.26
		var bottom := h * 0.28
		var half := w / 2
		_set_box(%StackPanel, Rect2(8, h - bottom + 4, half - 12, bottom - 12))
		%Me.position = Vector2(8, top + 4)
		%Foe.position = Vector2(half + 4, top + 4)
		%Me.size.x = half - 12
		%Foe.size.x = half - 12
		%Inspector.position = Vector2(8, 8 + safe)
		%Inspector.size.x = w - 16
		%Inspector.highest = top - 12 - safe
		%Turns.shown = 6
		%Turns.pitch = 31
		%Turns.tile = Vector2(50, 26)
		_set_box(%Turns, Rect2(w - 54, top + 104, 50, 210))
		%Speech.position = Vector2(w - 304, top + 72)
		%ViewButton.position = Vector2(w - 8 - %ViewButton.size.x, top + 72)
		%Fn.position = Vector2(half + 4, h - bottom + 6)
		%Fn.size = Vector2(half - 12, 0)
		%Replay.custom_minimum_size.x = half - 12
		%Side.position = Vector2(half + 4, %Fn.position.y + %Fn.get_combined_minimum_size().y + 6)
		%Side.size = Vector2(half - 12, 0)
		%Status.custom_minimum_size.x = 0
		_set_box(%StatusBox, Rect2(8, h - bottom - 30, w - 16, 26))
		%Pile.position = Vector2(half + 4, h - bottom + 4)
		%Pile.size = Vector2(half - 12, bottom - 12)
		%Question.highest = h * 0.5
		%Board.band = Rect2(0, top + 60, w, h - top - bottom - 60)
	else:
		_set_box(%StackPanel, Rect2(12, 12, 210, h - 76))
		var bar := clampf(w * 0.5 - h * 0.38 - 246, 150, 280)
		for b: Control in [%Me, %Foe]:
			b.size = Vector2(bar, 0)
		%Foe.position = Vector2(234, 12)
		%Me.position = Vector2(234, h - 52 - %Me.size.y)
		var under: float = 12 + maxf(80, %Foe.size.y)
		%Hud.position = Vector2(234, under + 8)
		%Inspector.position = Vector2(234, under + 52)
		%Inspector.size.x = 240
		%Inspector.highest = h - 52 - maxf(80, %Me.size.y) - under - 62
		%Turns.shown = clampi(int((h - 64 - 230) / 46), 3, 8)
		%Turns.pitch = 46
		%Turns.tile = Vector2(112, 38)
		_set_box(%Turns, Rect2(w - 122, 64, 112, 400))
		%ViewButton.position = Vector2(12, h - 12 - %ViewButton.size.y)
		%Help.position = Vector2(132, h - 12 - %Help.size.y)
		%Replay.custom_minimum_size.x = 610
		%Fn.size = Vector2.ZERO
		%Fn.position = Vector2(w - 12 - %Fn.size.x, 12)
		%Side.size = Vector2.ZERO
		%Side.position = Vector2(w - 12 - %Side.size.x, h - 12 - %Side.size.y)
		%Pile.position = Vector2(w - 272, 64)
		%Pile.size = Vector2(260, 0)
		var from: float = 234 + bar + 12
		_set_box(%StatusBox, Rect2(from, 12, maxf(120, %Fn.position.x - 12 - from), 30))
		%Speech.position = Vector2(from, 50)
		%Question.highest = minf(h * 0.6, 420) if %Question.asked.get("fusion", {}).is_empty() else minf(h * 0.82, 760)
		%Board.band = Rect2()
	%Pile.get_node("%PileScroll").highest = (h * 0.28 - 70) if tall else %Side.position.y - 64 - 90
	_place_question()

func _place_question() -> void:
	if %Question.visible:
		var y := size.y * 0.27 if _tall() else 110.0
		if not %Question.asked.get("fusion", {}).is_empty():
			y = 60
		%Question.position = Vector2((size.x - %Question.size.x) / 2, y) + %Question.offset_by_player()

func _view_words() -> void:
	%ViewButton.text = "Side view" if %Board.top_view else "Top view"
	%HelpText.text = HELP[0 if %Board.top_view else 1]

## Where a thing is on the screen: an object, a zone, a player (a number), a stack row.
func _place(x: Variant) -> Variant:
	if Words.is_player(x):
		var bar: Control = %Me if int(x) == view.seat else %Foe
		return bar.get_global_rect().get_center()
	var row: Variant = %StackPanel.row_place(str(x))
	return row if row != null else %Board.screen_place(x)

# ---- drawing

func _show(state: Dictionary) -> void:
	var before := view
	var spots := {}
	var new := Words.changes(before, state.view)
	for x: String in new.stack:  # where a new stack object comes from, before the cards move
		var o := Words.object(state.view, x)
		var from: Variant = x if o.type == "card" else o.get("source")
		var at: Variant = %Board.screen_place(from) if from != null and not before.is_empty() else null
		spots[x] = at if at != null else %Board.screen_place("hand%d" % o.get("owner", 0))
	var done := []  # what left the stack since the last picture
	for e: Dictionary in state.log.slice(-1) if watching() else state.log:
		done.append_array(e.get("done", []))
	view = state.view
	view.rev = state.rev
	names = state.game.names
	actions = state.actions if state.waiting == view.seat and not view.get("result") and not watching() else []
	if not Words.is_asked(view) and view.get("choice") == null and view.stack.is_empty():
		_asker = ""
	if _selected is Dictionary:
		if _selected.has("obj") and not view.objs.has(_selected.obj) or _selected.has("trig") and Words.about(view).get("kind") != "order":
			_selected = null
	if _hover is Dictionary and _hover.has("trig"):
		_hover = null
	var was_asked := Words.is_asked(before) if before else false
	if watching():
		%Question.hide()
	else:
		%Question.show_view(view, _asker)
	if Words.is_asked(view) and not was_asked and not watching():
		if %Question.asked.list.is_empty():
			_selected = _selected if _tall() else null
		elif Words.source(view, _asker):
			_selected = {"obj": Words.source(view, _asker)}
	%Swap.visible = state.game.kind == "self" and not watching()
	_bar(%Me, view.seat)
	_bar(%Foe, 1 - view.seat)
	%Turns.show_order(view.order, view.seat, names)
	%StackPanel.show_log(session.log_entries[session.seat], before.is_empty() or before.seat != view.seat or watching())
	var time := _board()
	_buttons()
	_inspect()
	_open_pile(_pile)
	_side()
	_status()
	_arrange.call_deferred()
	time = maxf(time, _animate(before, new, spots, done))
	_boss_says(before, new)
	session.hold_until = Time.get_ticks_msec() + int(time * 1000)
	if view.get("result"):
		_finish(view.result, time)
	else:
		_think(time)

func _bar(bar: PlayerBar, p: int) -> void:
	var player: Dictionary = view.players[p]
	var full: int = player.startLife
	for a: Dictionary in Library.avatars:  # life carried over from the battle before: the bar shows what is gone
		if next_options.has("battle") and p == 0 and a.id == next_options.decks[0].get("avatar", ""):
			full = maxi(full, a.life)
	bar.show_player(p, names[p], player, full, not view.get("result") and view.turn.player == p,
		not watching() and Words.is_asked(view) and p in view.choice.options)

## The board and everything drawn over it; how long its deaths take.
func _board() -> float:
	var usable := {}
	var castable := {}
	var options := []
	var asked: bool = Words.is_asked(view) and not watching()
	if asked:
		options = view.choice.options
	else:
		for c: Dictionary in actions:
			for key in ["card", "obj"]:
				if c.has(key) and str(c[key]) != "player":
					usable[c[key]] = c.t if usable.get(c[key]) != "attack" else "attack"
			if c.t == "cast":
				castable[c.card] = true
	var roles := {}
	for a: Dictionary in view.players[view.seat].get("abilities", []):
		if a.get("role") in ["combat", "passing"]:
			roles[a.role] = {"text": a.name if a.get("name") else str(a.role).capitalize(), "can": not asked and not Words.role_command(view, actions, a.role).is_empty()}
	var time: float = %Board.show_view(view, {"options": options, "picks": %Question.picks, "usable": usable, "castable": castable, "muted": _muted,
		"roles": roles, "acts": session.state.waiting if session.state.waiting != null else -1})
	_marks()
	return time

func _marks() -> void:
	var asked: bool = Words.is_asked(view) and not watching()
	var marks := []
	var on_stack := {}
	if asked:
		for x: Variant in view.choice.options:
			var how := Words.how(view, x)
			if how in ["table", "stack", "player"]:
				marks.append([x, x in %Question.picks])
			if how == "stack":
				on_stack[x] = "picked" if x in %Question.picks else "option"
	%Overlay.marks = marks
	%StackPanel.show_stack(view, names, on_stack)
	var arrows := []
	if asked:
		var from := Words.source(view, _asker)
		if from and %Question.asked.get("list", []).size() < view.choice.options.size():
			for x: Variant in %Question.picks:
				arrows.append([from, x])
			if %Question.picks.size() < view.choice.n and not DisplayServer.is_touchscreen_available():
				arrows.append([from, "mouse"])
	else:
		var top := _link if _link else str(view.stack[0]) if not view.stack.is_empty() else ""
		var o := Words.object(view, top)
		if o.get("type") == "attack":
			for key: String in view.zones:
				if view.zones[key].main == o.get("source"):
					arrows.append([o.source, "z%df%s" % [1 - int(o.controller), key[3]]])
		elif o:
			for x: Variant in Words.targets(o):
				arrows.append([top, x])
	%Overlay.arrows = arrows
	var tags := []
	var notes := Words.notes(view)
	for x: Variant in notes:
		var o := Words.object(view, x)
		var on_table: bool = view.zones.has(x) or (o.get("place") is Dictionary and o.place.get("at") in ["board", "hand"])
		if not on_table:
			continue
		var maybe := false
		for n: Dictionary in notes[x]:
			if view.zones.has(x) and n.kind != "secret":
				continue
			if not n.sure:
				if not maybe:
					tags.append([x, "?", Color("d9b3ff")])
				maybe = true
				continue
			tags.append([x, n.text, Color("d9b3ff") if n.kind == "secret" else Color("8db8f5") if n.mine else Color("f0a09c")])
	%Overlay.tags = tags

## The card a thing on the stack or the table is of, for its own effects and sounds; "" = hidden or a player's spell.
func _card_of(v: Dictionary, o: Dictionary) -> String:
	if o.get("cardId"):
		return str(o.cardId)
	return str(Words.object(v, o.get("source")).get("cardId", "")) if o.get("source") is String else ""

## Where the source of a thing on the stack is: its summon or card, else its player's hand.
func _spot(o: Dictionary) -> Variant:
	var at: Variant = %Board.table_place(o.get("source")) if o.get("source") is String else null
	return at if at != null else %Board.table_place(o.get("controller", o.get("owner", 0)))

## An effect and a sound for something at one place. Returns how long the effect takes.
func _happens(what: String, o: Dictionary, at: Variant) -> float:
	var card := _card_of(view, o)
	Sounds.play(what, card)
	return %Board.effect(what, card, at if at is Vector3 else %Board.table_place(at)).get("time", 0.0)

func _hit(h: Dictionary) -> void:
	var x: Variant = h.player if h.has("player") else h.id
	var at: Variant = _place(x)
	if at != null:
		%Overlay.number(at, h.n)
	var piece: Piece = %Board.pieces.get(h.get("id"))
	if piece and h.n < 0:
		piece.play("hit")
	_happens("hit" if h.n < 0 else "heal", Words.object(view, h.id) if h.has("id") else {}, x)

func _later(seconds: float, what: Callable) -> void:
	if seconds <= 0.0:
		what.call()
	else:
		get_tree().create_timer(seconds).timeout.connect(func() -> void:
			if is_inside_tree():
				what.call())

static func _is_mine(winner: Variant) -> bool:
	return winner != null and int(winner) == 0

## The lines of the boss (seat 1) that fit what happened now.
func _boss_says(before: Dictionary, new: Dictionary) -> void:
	if _battle == null or watching():
		return
	const W := BossLine.When
	var events := []
	if before.is_empty():
		events.append([W.BATTLE_STARTS, 0, ""])
	events.append([W.BOSS_LIFE_BELOW, view.players[1].life, ""])
	events.append([W.YOUR_LIFE_BELOW, view.players[0].life, ""])
	if before.is_empty() or before.turn.n != view.turn.n:
		events.append([W.TURN, view.turn.n, ""])
	for x: String in new.enters:
		var o := Words.object(view, x)
		events.append([W.BOSS_SUMMONS if o.controller == 1 else W.YOU_SUMMON, 0, _card_of(view, o)])
	for x: String in new.dies:
		var o := Words.object(before, x)
		events.append([W.BOSS_SUMMON_DIES if o.controller == 1 else W.YOUR_SUMMON_DIES, 0, _card_of(before, o)])
	for x: String in new.stack:
		var o := Words.object(view, x)
		if o.type == "card":
			events.append([W.BOSS_CASTS if o.controller == 1 else W.YOU_CAST, 0, _card_of(view, o)])
	if view.get("result"):
		events.append([W.BOSS_LOSES if _is_mine(view.result.get("winner")) else W.BOSS_WINS, 0, ""])
	for line in _battle.lines:
		if line and not line in _said and line.fits(events):
			_said.append(line)
			%Speech.say(names[1], line)

## The sounds of the player's own side: a turn, a question, a card drawn.
func _own_sounds(before: Dictionary) -> void:
	if view.turn.n != before.turn.n and view.turn.player == view.seat:
		Sounds.play("turn")
	if view.piles.hand[view.seat].size() > before.piles.hand[view.seat].size():
		Sounds.play("draw")
	if Words.is_asked(view) and not Words.is_asked(before) and not watching():
		Sounds.play("question")

func _animate(before: Dictionary, new: Dictionary, spots: Dictionary, done: Array) -> float:
	if before.is_empty() or before.seat != view.seat:
		return 0.0
	_own_sounds(before)
	var time := 0.0
	# what left the stack: at its source, or from there to each target
	var wait := 0.0  # until what flies has arrived
	for d: Dictionary in done:
		var o := Words.object(before, d.what)
		var card := _card_of(before, o)
		var how: String = "attack_lands" if o.get("type") == "attack" and d.how == "resolve" else d.how
		var from: Variant = _spot(o)
		var targets := [] if d.how == "counter" else Words.targets(o).map(%Board.table_place).filter(func(p: Variant) -> bool: return p != null)
		for to: Variant in targets if targets else [null]:
			var got: Dictionary = %Board.effect(how, card, from, to)
			time = maxf(time, got.get("time", 0.0))
			wait = maxf(wait, got.get("arrives", 0.0))
		Sounds.play(how, card)
	for h: Dictionary in new.hits:
		_later(wait, func() -> void: _hit(h))
		time = maxf(time, wait + 0.7)
	for x: String in new.enters:
		time = maxf(time, _happens("enter", Words.object(view, x), x))
	for x: String in new.dies:
		time = maxf(time, _happens("dies", Words.object(before, x), x))
	for x: String in new.stack:
		var o := Words.object(view, x)
		if o.type == "attack":
			if %Board.pieces.has(o.get("source")):
				%Board.pieces[o.source].play("attack")
				time = maxf(time, _happens("attack", Words.object(view, o.source), o.source))
			continue
		_happens("cast" if o.type == "card" else "activate", o, _spot(o))
		if %Board.pieces.has(o.get("source")):
			%Board.pieces[o.source].play("playing_card")
		var source := o if o.get("cardId") else Words.object(view, o.get("source"))
		var panel: Rect2 = %StackPanel.get_global_rect()
		var to := Vector2(panel.position.x + panel.size.x * (0.6 if o.controller else 0.4), minf(panel.end.y - 40, panel.position.y + 60 + view.stack.size() * 44))
		%Overlay.fly(str(source.get("cardId", "")) if source.get("cardId") else "", str(o.get("name", "a hidden spell")), {"card": "Spell", "ability": "Ability", "trigger": "Trigger"}.get(o.type, ""),
			Words.COLORS[Words.look(source)], spots[x] if spots[x] != null else to, to)
		time = maxf(time, GameOverlay.FLY)
	if new.mills:
		var total: float = (new.mills.size() - 1) * GameOverlay.MILL_GAP + GameOverlay.MILL
		for p in 2:
			if new.mills.any(func(m: Dictionary) -> bool: return m.p == p):
				var old: Array = before.piles.gy[p]
				%Board.hold_pile(p, "gy", int(total * 1000) + 50, str(Words.object(before, old.back()).get("cardId", "")) if old else "")
		for i in new.mills.size():
			var m: Dictionary = new.mills[i]
			var o := Words.object(view, m.id)
			var card := str(o.get("cardId", ""))
			%Overlay.mill(card, str(o.get("name", "")), Words.COLORS[Words.look(o)], %Board.screen_place("%ddeck" % m.p), %Board.screen_place("%dgy" % m.p),
				i * GameOverlay.MILL_GAP, func() -> void: %Board.show_landed(m.p, "gy", card))
		time = maxf(time, total)
	for i in new.refused.size():
		var r: Dictionary = new.refused[i]
		var o := Words.object(view, r.get("source"))
		var known: bool = o.get("cardId") != null and not o.get("hidden", false)
		var who: String = str(o.name) if known else names[int(r.source)] if Words.is_player(r.get("source")) else "hidden source"
		%Overlay.flash(str(o.cardId) if known else "", who, ("%s can’t arrive" % r.name if r.get("name") else "Arrival stopped") + (" · " + str(r.spell) if r.get("spell") else ""),
			Words.COLORS[Words.look(o)] if known else Color("8a7a4a"), i * GameOverlay.FLASH)
		time = maxf(time, new.refused.size() * GameOverlay.FLASH)
	return time

func _buttons() -> void:
	var over: bool = view.get("result") != null
	var watch := watching()
	%Draw.visible = not Words.command(actions, "draw").is_empty()
	%Pass.visible = not watch and not over and not Words.is_asked(view)
	%Pass.disabled = Words.command(actions, "pass").is_empty()
	%Surrender.visible = not watch and not over
	%Rematch.visible = over and not watch and not next_options.has("battle")
	%Replay.visible = watch
	if watch:
		%ReplayText.text = "%d / %d" % [_at, next_replay.cmds.size()]
		%RPlay.text = "Pause" if _playing else "Play"
		%RSeat.text = "Seen as " + names[view.seat]

func _status() -> void:
	var t: Dictionary = view.turn
	var text := ""
	if Time.get_ticks_msec() < _note_until:
		text = _note
	elif view.get("result"):
		var w: Variant = view.result.get("winner")
		text = "The game is over: %s" % ("a draw" if w == null else names[int(w)] + " wins")
	elif Words.is_asked(view) and not watching():
		var a: Dictionary = %Question.asked
		var title: String = %Question._title()
		text = title + (" Pick in the list." if not a.list.is_empty() else " Click a green zone." if view.choice.options.all(func(x: Variant) -> bool: return Words.how(view, x) == "zone") else " Click a marked target.")
		if view.get("resolving"):
			text = "(Resolving: the board shows the spell so far) " + text
	elif view.get("choice") is Dictionary:
		text = "%s is choosing…" % names[int(view.choice.player)]
	else:
		var ap: int = view.players[t.player].ap
		text = "%s’s turn · %s (%d action point%s) · %s%s · %s has priority" % [names[t.player], STEPS.get(t.step, t.step), ap, "" if ap == 1 else "s",
			"Stack: %d" % view.stack.size() if view.stack else "Stack empty",
			" · Stop: " + STOP_WORDS.get(t.window.kind, t.window.kind) if t.get("window") is Dictionary else "",
			names[session.state.waiting] if session.state.waiting != null else "nobody"]
	%Status.text = text

func notice(text: String) -> void:
	_note = text
	_note_until = Time.get_ticks_msec() + 2500
	if view:
		_status()

func _inspect() -> void:
	%Inspector.view = view
	%Inspector.actions = actions
	%Inspector.names = names
	%Inspector.show_thing(_hover if _hover != null else _selected, _hover == null)
	if not %Inspector.visible and _hover != null and _selected != null:
		%Inspector.show_thing(_selected)

func pin(what: Variant) -> bool:
	_selected = what
	_inspect()
	return true

func _hovered(what: Variant) -> void:
	if view.is_empty() or _tall() and what != null:
		return
	_hover = what
	_inspect()

func _open_pile(which: Dictionary) -> void:
	_pile = which
	%Pile.visible = not which.is_empty()
	%Turns.modulate.a = 0.0 if %Pile.visible and not _tall() else 1.0
	if which:
		var usable := {}
		for c: Dictionary in actions:
			usable[c.get("card", c.get("obj"))] = true
		%Pile.show_pile(view, which.p, which.pile, names[which.p], usable)

func _log_name() -> String:
	return "tpwtch-log-seat%d-%d.txt" % [view.seat + 1, int(Time.get_unix_time_from_system())]

func _export_log() -> void:
	var out := ["TPWTCH game log, seat %d (%s vs %s), %s" % [view.seat + 1, names[0], names[1], Time.get_datetime_string_from_system()], ""]
	for e: Dictionary in session.log_entries[session.seat]:
		if e.words.get("start"):
			out.append("══════ Game start ══════")
			out.append_array(e.words.get("startDebug", e.words.start))
		out.append("#%s [%s] %s   %s" % [e.n, e.get("step", ""), e.words.say if e.words.say else names[e.p] + ": " + str(e.cmd.t), JSON.stringify(e.cmd)])
		for line: String in e.words.get("debug", e.words.ev):
			out.append("    " + line)
	ReplayStore.export("\n".join(out) + "\n", _log_name())

# ---- the pointer

func _board_hovered(hit: Dictionary) -> void:
	var text := "Hover a zone"
	var what: Variant = null
	var hand := false
	if hit.has("id"):
		var o := Words.object(view, hit.id)
		text = str(o.name) if o.get("name") and not o.get("hidden") else "Face-down card"
		if not o.get("hidden"):
			what = {"obj": hit.id}
			hand = true
	elif hit.has("zone"):
		text = Words.zone_name(view, hit.zone) + (" (under a cloud)" if view.zones[hit.zone].get("cloud") else "")
		what = _zone_thing(hit.zone)
		hand = true
	elif hit.has("pile"):
		text = "%s · %s" % [names[hit.p], Board3D.PILE_NAMES[hit.pile]]
		hand = true
	elif hit.has("role"):
		text = "Your Passing spell: it ends your turn" if hit.role == "passing" else "Your Combat spell: attack counters for your summoned units"
		hand = not Words.role_command(view, actions, hit.role).is_empty()
	%HudText.text = text
	mouse_default_cursor_shape = CURSOR_POINTING_HAND if hand else CURSOR_ARROW
	Input.set_default_cursor_shape(Input.CURSOR_POINTING_HAND if hand else Input.CURSOR_ARROW)
	_hovered(what)

func _zone_thing(key: String) -> Dictionary:
	var main: Variant = view.zones[key].main
	return {"obj": main} if main and not Words.object(view, main).get("hidden", true) else {"zone": key}

func _picked_option(id: Variant, zone: Variant = null) -> bool:
	if watching():
		return false
	var x: Variant = Words.option_at(view, id, zone)
	if x == null:
		return false
	%Question.click(x)
	return true

func _bar_clicked(p: int) -> void:
	if view and not _picked_option(p):
		pin({"player": p})

func _board_clicked(hit: Dictionary, right: bool, twice: bool) -> void:
	if hit.has("role"):
		if not right:
			play(Words.role_command(view, actions, hit.role))
		return
	if not right:
		var id: Variant = hit.get("id")
		if id == null and hit.has("zone"):
			id = view.zones[hit.zone].main
		if _picked_option(id, hit.get("zone")):
			return
	if hit.has("id"):
		var o := Words.object(view, hit.id)
		if not o.get("hidden"):
			pin({"obj": hit.id})
		var now := Time.get_ticks_msec()
		if o.get("controller") == view.seat and _last_click[0] == hit.id and now - _last_click[1] < 400 and not watching():
			_last_click = ["", 0]
			if not _muted.erase(hit.id):
				_muted[hit.id] = true
			notice(str(o.name) + (": muted, it no longer stops the game" if _muted.has(hit.id) else ": no longer muted"))
			_board()
			_think(0.0)
			return
		_last_click = [hit.id, now]
		if not right:
			_open_menu(hit.id)
		return
	if hit.has("pile"):
		_open_pile({"p": hit.p, "pile": hit.pile})
		var ids := Board3D.pile_ids(view, hit.p, hit.pile)
		if ids and hit.pile != "deck" and not Words.object(view, ids[0]).get("hidden", true):
			pin({"obj": ids[0]})
		return
	var pass_it := Words.command(actions, "pass")
	if pass_it.is_empty() and view.players[view.seat].ap == 0:
		pass_it = Words.role_command(view, actions, "passing")
	if (right or (twice and DisplayServer.is_touchscreen_available())) and not pass_it.is_empty():
		play(pass_it)
	elif hit.has("zone") and not right:
		pin(_zone_thing(hit.zone))
	elif _pile:
		_open_pile({})
	else:
		pin(null)

## The small menu beside a card: what can be done with it.
func _open_menu(id: String) -> void:
	var list := Words.menu(view, actions, id)
	if list.is_empty():
		return
	%Menu.clear()
	for i in list.size():
		%Menu.add_item(list[i].text, i)
		%Menu.set_item_metadata(i, list[i].cmd)
	%Menu.reset_size()
	%Menu.position = Vector2i(get_viewport().get_screen_transform() * (get_global_mouse_position() + Vector2(10, 10))) if not get_viewport().gui_embed_subwindows else Vector2i(get_global_mouse_position() + Vector2(10, 10))
	%Menu.popup()

func _dropped(id: String, hit: Dictionary, at: Vector2) -> void:
	var on_stack: bool = %StackPanel.get_global_rect().has_point(at)
	if not on_stack and not hit.has("zone") and not hit.has("pile"):
		return
	_wish = {"card": id, "zone": hit.zone} if hit.has("zone") and Words.object(view, id).get("frame") != "spell" and not on_stack else {}
	play({"t": "cast", "card": id})

func _unhandled_key_input(event: InputEvent) -> void:
	if event.is_action_pressed("ui_cancel") and view:
		if _pile:
			_open_pile({})
		else:
			pin(null)

func _notification(what: int) -> void:
	if what == NOTIFICATION_WM_GO_BACK_REQUEST and view:
		_exit()

# ---- commands

func send(c: Dictionary) -> void:
	if c.is_empty() or watching():
		return
	if c.t in ["cast", "activate"]:
		_asker = str(c.get("card", c.get("obj")))
		if _asker == "player":
			_asker = ""
	elif c.t != "answer" and c.t != "setStop":
		_asker = ""
	if session.send(c) and c.t in ["cast", "activate"]:
		_asker = ""

## A command of the player's own hand: one to think about twice is asked first.
func play(c: Dictionary) -> void:
	if c.is_empty():
		return
	var warn := Words.warning(view, actions, c)
	if warn.is_empty():
		send(c)
		return
	_ask(warn.text, warn.yes, warn.no, func() -> void: send(c))

func _ask(text: String, yes: String, no: String, done: Callable) -> void:
	var d := ConfirmationDialog.new()
	d.title = ""
	d.dialog_text = text
	d.dialog_autowrap = true
	d.min_size = Vector2i(340, 110)
	d.ok_button_text = yes
	d.cancel_button_text = no
	d.confirmed.connect(done)
	d.visibility_changed.connect(func() -> void:
		if not d.visible:
			d.queue_free())
	add_child(d)
	d.popup_centered()

func _surrender() -> void:
	_ask("Surrender this game?", "Surrender", "Play on", func() -> void: send({"t": "surrender"}))

## What the client does by itself, when the pictures have come to rest.
func _think(time: float) -> void:
	_auto = 0.0
	if watching() or session.state.waiting != view.seat or view.get("result"):
		return
	if _wished() or Words.auto_answer(view, Settings.get_value("auto_answer")) != null or not _auto_command().is_empty():
		_auto = 0.15 if _wished() else 0.35 + time

func _wished() -> bool:
	return not _wish.is_empty() and Words.is_asked(view) and not view.stack.is_empty() and view.stack[0] == _wish.card and view.choice.n == 1 and _wish.zone in view.choice.options

func _auto_command() -> Dictionary:
	var awake := actions.filter(func(c: Dictionary) -> bool: return not _muted.has(c.get("card", c.get("obj"))))
	return Words.auto_command(view, awake, Settings.values)

func _process(delta: float) -> void:
	if view.is_empty():
		return
	if _note and Time.get_ticks_msec() >= _note_until:
		_note = ""
		_status()
	for a: Array in %Overlay.arrows:
		if a[1] is Vector2 or str(a[1]) == "mouse":
			a[1] = get_global_mouse_position()
	for c: Control in [%Question, %Pile, %Inspector]:  # as high as what is in them
		if c.visible and not is_equal_approx(c.size.y, c.get_combined_minimum_size().y):
			c.size.y = 0
	if %Question.visible:
		_place_question()
	if watching():
		_replay_step(delta)
		return
	if _auto <= 0.0:
		return
	_auto -= delta
	if _auto > 0.0:
		return
	if _wished():
		var zone: String = _wish.zone
		_wish = {}
		send({"t": "answer", "ids": [zone]})
		return
	var ids: Variant = Words.auto_answer(view, Settings.get_value("auto_answer"))
	send({"t": "answer", "ids": ids} if ids != null else _auto_command())

# ---- the buttons in the corner

func _set_side(key: String, value: Variant) -> void:
	Settings.put(key, value)

func _make_stops() -> void:
	for who in ["opp", "own"]:
		var row := HBoxContainer.new()
		row.add_theme_constant_override("separation", 2)
		var l := SpellBoxes._label("Their turn" if who == "opp" else "Your turn", "Tiny", 10)
		l.custom_minimum_size.x = 54
		row.add_child(l)
		for stop: String in Words.STOPS:
			var b := Button.new()
			b.icon = load("res://assets/icons/stop_%s.svg" % stop)
			b.expand_icon = true
			b.custom_minimum_size = Vector2(28, 28)
			b.theme_type_variation = "PlainButton"
			b.set_meta("stop", [who, stop])
			b.pressed.connect(func() -> void:
				var s: Dictionary = Settings.get_value("stops")
				var on: bool = not s[who].get(stop, false)
				s[who][stop] = on
				Settings.put("stops", s)
				send({"t": "setStop", "role": who, "kind": stop, "on": on}))
			row.add_child(b)
		%StopRows.add_child(row)

func _side() -> void:
	%AutoTurn.text = "Auto turn: " + ("on" if Settings.get_value("auto_turn") else "off")
	%Actions.text = "Actions: " + str(Settings.get_value("auto_actions"))
	for c: Control in [%AutoTurn, %Actions]:
		c.visible = not watching()
	var stops: Dictionary = Settings.get_value("stops")
	for row in %StopRows.get_children():
		for b in row.get_children():
			if b is Button:
				var s: Array = b.get_meta("stop")
				var on: bool = stops[s[0]].get(s[1], false)
				var c := Color("ffd34d") if on else Color("8f9cc8")
				for state in ["icon_normal_color", "icon_hover_color", "icon_pressed_color", "icon_focus_color"]:
					b.add_theme_color_override(state, c)
				b.self_modulate = Color.WHITE
				b.tooltip_text = "Stop at: %s, on %s turn: %s" % [STOP_WORDS[s[1]], "your own" if s[0] == "own" else "the other player’s", "on" if on else "off"]

# ---- a replay

func _replay_buttons() -> void:
	%RStart.pressed.connect(func() -> void: _go_to(0))
	%RBack.pressed.connect(func() -> void: _go_to(_at - 1))
	%RNext.pressed.connect(func() -> void: _go_to(_at + 1))
	%REnd.pressed.connect(func() -> void: _go_to(next_replay.cmds.size()))
	%RPlay.pressed.connect(func() -> void:
		_playing = not _playing
		_step_in = 0.0
		_buttons())
	%RSpeed.pressed.connect(func() -> void:
		_speed = {1.0: 2.0, 2.0: 4.0, 4.0: 1.0}[_speed]
		%RSpeed.text = "%d×" % _speed)
	%RSeat.pressed.connect(func() -> void: session.change_seat())
	%ROn.pressed.connect(func() -> void:
		var replay := next_replay
		play_on = true
		next_at = _at
		next_replay = replay
		get_tree().reload_current_scene())
	%RExport.pressed.connect(func() -> void: ReplayStore.export(JSON.stringify(next_replay), "tpwtch-replay.json"))

func _go_to(n: int) -> void:
	_playing = _playing and n == _at + 1
	n = clampi(n, 0, next_replay.cmds.size())
	if n < _at or n > _at + 1:
		view = {}
	_at = n
	var seat := session.seat
	var why := session.show_replay(next_replay, n)
	session.seat = seat
	if why:
		notice(why)
		_playing = false

func _replay_step(delta: float) -> void:
	if not _playing:
		return
	_step_in -= delta * _speed
	if _step_in > 0:
		return
	if _at >= next_replay.cmds.size():
		_playing = false
		_buttons()
		return
	_go_to(_at + 1)
	_step_in = 0.45 + maxf(0, session.hold_until - Time.get_ticks_msec()) / 1000.0

# ---- the end

func _finish(result: Dictionary, time: float) -> void:
	if _over or watching():
		return
	_over = true
	var winner: Variant = result.get("winner")
	_save_replay()
	if next_options.has("battle") and next_replay.is_empty():
		var battle: Dictionary = next_options.battle
		Progress.finish(battle.list, battle.at, winner, Library.request({"do": "left", "game": session.id, "seat": 0}))
		BattlesScreen.list_id = battle.list
		BattlesScreen.last = {"at": battle.at, "won": winner != null and winner == 0, "draw": winner == null}
	await get_tree().create_timer(time + 0.5).timeout
	Sounds.play("draw_game" if winner == null else "win" if winner == view.seat or session.state.game.kind != "bot" else "lose")
	var panel := preload("res://scenes/game/over.tscn").instantiate()
	panel.name = "Over"
	add_child(panel)
	var title: String = "Draw" if winner == null else "%s wins" % names[winner] if session.state.game.kind != "bot" else "Victory" if winner == view.seat else "Defeat"
	panel.show_result(title, "%s (%s) on turn %d. The replay is saved." % ["Nobody wins" if winner == null else names[winner] + " wins", Words.WHY.get(result.get("why"), str(result.get("why"))), view.turn.n], self)

func _save_replay() -> void:
	if session.state.get("rev", 0) > 0 and not watching():
		var title := {"bot": "Vs Bot", "self": "Vs Self", "botbot": "Bot vs Bot"}.get(session.state.game.kind, "Game") as String
		if next_options.has("battle"):
			title = Progress.load_list(next_options.battle.list).title
		ReplayStore.save(session.replay(), title)

func rematch() -> void:
	next_replay = {}
	play_on = false
	if next_options.is_empty():
		leave()
		return
	next_options.seed = randi() % 1000000000
	get_tree().reload_current_scene()

func watch_it() -> void:
	next_replay = session.replay()
	next_at = 0
	play_on = false
	get_tree().reload_current_scene()

func _exit() -> void:
	if watching() or view.get("result") or session.state.get("rev", 0) == 0:
		leave()
		return
	_ask("Leave this game? The replay so far is saved.", "Leave", "Stay", func() -> void:
		_save_replay()
		leave())

func leave() -> void:
	var to_battles: bool = next_options.has("battle") and next_replay.is_empty()
	var to_table: bool = next_options.has("table") and next_replay.is_empty()
	var to_maker: bool = next_options.has("maker") and next_replay.is_empty()
	var to_replays := watching()
	next_replay = {}
	play_on = false
	if to_battles and _battle and view.get("result") and _is_mine(view.result.get("winner")):
		CutscenePlayer.play(get_tree(), _battle.cutscene_after, "res://scenes/battles/battles.tscn")
		return
	get_tree().change_scene_to_file("res://scenes/table/test_table.tscn" if to_table else "res://scenes/maker/maker.tscn" if to_maker else "res://scenes/battles/battles.tscn" if to_battles else "res://scenes/replays/replays.tscn" if to_replays else "res://scenes/menu/menu.tscn")
