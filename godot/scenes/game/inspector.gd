class_name Inspector
extends PanelContainer
## Everything about one thing: a card or summon, a zone, a player, a trigger waiting to be ordered; outside a game a card or an avatar.

signal closed
signal command(c: Dictionary)
signal hovered(id: Variant)  ## the mouse is over the name of another thing (a target); null = no longer

const PILE_TEXT := {"gy": "In the graveyard", "exile": "In exile", "extra": "In the extra deck", "deck": "In the deck", "stack": "On the stack"}

@export var highest := 420.0: set = _set_highest

var view := {}
var actions: Array = []
var names := ["", ""]
var _shown: Variant = null
var _pinned := false
var _whole := ""  # the card on the stack that shows all its spells
var _art := ""
var _open := {}  # the maps whose details are open

func _ready() -> void:
	%Close.pressed.connect(func() -> void: closed.emit())
	%TextMode.pressed.connect(func() -> void:
		SpellBoxes.next_mode()
		show_thing(_shown, _pinned))
	Pictures.made.connect(func(key: String) -> void:
		if _art and key == "art:" + _art:
			%Art.texture = Pictures.art(_art))
	_set_highest(highest)

func _set_highest(x: float) -> void:
	highest = x
	if is_node_ready():
		%Scroll.highest = maxf(60, x - 46)

## what: {obj: id}, {player: p}, {zone: key}, {trig: "t0"}, {card: id} (outside a game), null = hidden
func show_thing(what: Variant, pinned := true) -> void:
	_shown = what
	_pinned = pinned
	visible = what is Dictionary and _fill(what)

func _fill(what: Dictionary) -> bool:
	for box: Container in [%Stats, %Body, %Acts]:
		for n in box.get_children():
			box.remove_child(n)
			n.queue_free()
	%Acts.visible = false
	%TextMode.text = "Text: " + SpellBoxes.mode().capitalize()
	%TextMode.visible = true
	if what.has("card"):
		return _card(what.card)
	if view.is_empty():
		return false
	if what.has("zone"):
		return _zone_alone(what.zone)
	if what.has("player"):
		return _player(what.player)
	if what.has("trig"):
		return _trigger(what.trig)
	return _object(str(what.obj))

func _head(title: String, sub: String, color: Color, art := "", words := "") -> void:
	%Name.text = title
	%Meta.text = sub
	%Meta.visible = sub != ""
	%ArtBack.color = color
	%Art.texture = Pictures.art(art) if art else null
	%ArtWords.text = words
	_art = art

func _stat(text: String, colors: Array = []) -> void:
	var p := PanelContainer.new()
	var s := StyleBoxFlat.new()
	s.bg_color = colors[0] if colors else Color(0.5, 0.5, 0.5, 0.22)
	s.set_corner_radius_all(6)
	s.content_margin_left = 8
	s.content_margin_right = 8
	s.content_margin_top = 3
	s.content_margin_bottom = 3
	if colors:
		s.border_color = colors[1]
		s.set_border_width_all(2)
	p.add_theme_stylebox_override("panel", s)
	var l := SpellBoxes._label(text, "Bold", 13)
	if colors:
		l.add_theme_color_override("font_color", Color.WHITE)
	p.add_child(l)
	%Stats.add_child(p)

func _words(text: String, look := "", size := 12) -> Label:
	var l := SpellBoxes._label(text, look, size)
	l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	%Body.add_child(l)
	return l

func _spells(boxes: Array, marks: Array = []) -> void:
	if boxes.is_empty():
		return
	var s := SpellBoxes.new()
	%Body.add_child(s)
	s.show_boxes(boxes, marks)

func _object(id: String) -> bool:
	var o := Words.object(view, id)
	if o.is_empty() or o.get("hidden"):
		return false
	var source := o if o.get("cardId") else Words.object(view, o.get("source"))
	var is_card: bool = o.type in ["card", "summon"]
	var type: String = Words.type_line(view, o) + (" · Lesser" if o.get("lesser") else "") if is_card else {"attack": "Attack", "trigger": "Trigger", "ability": "Ability"}.get(o.type, "")
	_head(str(o.name), type, Words.COLORS[Words.look(source)], str(source.get("cardId", "")) if source.get("cardId") else "")
	var n := Words.numbers(o)
	if n.has("power"):
		_stat("Power %s" % n.power[0], Badge.colors(n.power, true))
	if n.has("hp"):
		_stat("%s %s" % ["HP" if o.get("printed") or o.type == "summon" else "Spell HP", n.hp[0]], Badge.colors(n.hp, false))
	if o.type == "card" and o.get("printed"):
		_stat("Spell HP %s" % o.get("spellHp"))
	if o.get("stackHp") != null:
		_stat("Stack HP %s" % o.stackHp)
	if o.get("by") is Array and not o.by.is_empty():
		_stat("Set off by " + ", ".join(o.by.map(func(b: Dictionary) -> String: return str(b.name))))
	var place: Dictionary = o.place if o.get("place") is Dictionary else {}
	var every := Words.boxes(view, o)
	var marks: Array = o.track if o.get("track") is Array else []
	var on_stack: bool = o.type == "card" and place.get("at") == "stack"
	var list := []
	var list_marks := []
	for i in every.size():
		if not on_stack or _whole == id or every[i].kind == "default":
			list.append(every[i])
			list_marks.append(marks[i] if i < marks.size() else null)
	if o.type == "summon" and o.get("boxes"):
		_words("Its spells were changed. It has now%s" % (":" if list else " no spells."), "Small")
	_spells(list, list_marks)
	var only: int = every.filter(func(b: Dictionary) -> bool: return b.kind == "default").size()
	if on_stack and every.size() > only:
		var b := Button.new()
		b.text = "Show only the spell cast" if _whole == id else "Show all spells (%d)" % every.size()
		b.theme_type_variation = "PassButton"
		b.pressed.connect(func() -> void:
			_whole = "" if _whole == id else id
			show_thing(_shown, _pinned))
		%Body.add_child(b)
	var where := ""
	match str(place.get("at", "")):
		"hand": where = "In %s’s hand" % _name(o.owner)
		"board": where = "On the board, beneath another summon" if o.get("suppressed") else "On the board"
		"exile": where = "In exile, face down" if place.get("down") else "In exile"
		_: where = PILE_TEXT.get(str(place.get("at", "")), "")
	if o.get("owner") != null:
		where += (" · " if where else "") + _name(o.owner)
		if o.get("controller") != null and o.controller != o.owner:
			where += ", controlled by " + _name(o.controller)
	_words(where, "Small", 12)
	if o.type != "attack":
		var targets := Words.targets(o)
		if targets:
			_words("Targets", "Bold")
			for t: Variant in targets:
				var l := _words("• " + (_name(int(t)) if Words.is_player(t) else Words.option_name(view, t)))
				if t is String and not Words.object(view, t).get("hidden", true):
					l.mouse_filter = MOUSE_FILTER_STOP
					l.mouse_entered.connect(func() -> void: hovered.emit({"obj": t}))
					l.mouse_exited.connect(func() -> void: hovered.emit(null))
	_notes(id)
	_statuses(o)
	_maps(o)
	if place.get("at") == "board" and place.get("zone"):
		%Body.add_child(HSeparator.new())
		_zone(place.zone)
	if _pinned and not place.get("at") in ["board", "hand", "stack"]:
		for entry: Dictionary in Words.menu(view, actions, id):
			var b := Button.new()
			b.text = entry.text
			b.theme_type_variation = "GoButton"
			b.pressed.connect(func() -> void: command.emit(entry.cmd))
			%Acts.add_child(b)
			%Acts.visible = true
	return true

func _name(p: int) -> String:
	return str(names[p])

func _zone_alone(key: String) -> bool:
	if not view.zones.has(key):
		return false
	_head(_zone_title(key), "Zone", Words.PLAYER_COLORS[view.zones[key].owner], "", _zone_title(key))
	%TextMode.visible = false
	_zone(key, false)
	return true

func _zone_title(key: String) -> String:
	var t := Words.zone_name(view, key)
	return t[0].to_upper() + t.substr(1)

func _zone(key: String, title := true) -> void:
	var z: Dictionary = view.zones[key]
	if title:
		_words(_zone_title(key), "Title", 14)
	if z.get("cloud"):
		_words("Hidden from you (under a cloud)", "Small")
		return
	if z.get("hp"):
		_words("HP %s / %s" % [z.hp.now, z.hp.max], "Bold")
	if z.get("usable") == false:
		_words("Unusable", "Bold")
	var under: Array = z.supports.map(func(x: String) -> String: return Words.name_of(view, x))
	_words(("Main summon: " + Words.name_of(view, z.main) if z.main else "Empty") + (" · beneath: " + ", ".join(under) if under else ""), "Small")
	_statuses(z)
	_notes(key)
	_maps(z)

func _player(p: int) -> bool:
	var x: Dictionary = view.players[p]
	var avatar: Variant = x.get("avatar")
	_head(_name(p), "Player · Avatar: %s" % avatar.name if avatar else "Player", Words.PLAYER_COLORS[p], "", _name(p))
	for t in ["Life %s" % x.life, "Action points %s" % x.ap, "Hand %s" % x.counts.hand, "Deck %s" % x.counts.deck, "GY %s" % x.counts.gy, "Exile %s" % x.counts.exile]:
		_stat(t)
	_statuses(x)
	_spells(x.get("boxes", []))
	_maps(x)
	return true

func _trigger(x: String) -> bool:
	var list: Array = Words.about(view).get("triggers", [])
	var i := int(x.substr(1))
	if i >= list.size():
		return false
	var t: Dictionary = list[i]
	var o := Words.object(view, t.self)
	var boxes: Array = t.get("boxes", [])
	var spell := str(boxes[0].name) if boxes and boxes[0].get("name") else ""
	_head(str(o.get("name", "Trigger")) + (": " + spell if spell else ""), "Trigger · waiting to go on the stack" + (" · optional" if t.get("may") else ""),
		Words.COLORS[Words.look(o)], str(o.get("cardId", "")) if o.get("cardId") else "")
	if t.get("by"):
		_stat("Set off by " + ", ".join(t.by.map(func(b: Dictionary) -> String: return str(b.name))))
	_spells(boxes)
	return true

## A card or an avatar outside a game.
func _card(id: String) -> bool:
	var c: Dictionary = Library.by_id.get(id, {})
	for a: Dictionary in Library.avatars:
		if a.id == id:
			_head(a.name, "Avatar", Words.COLORS.ability, id)
			_stat("Life %s" % a.life)
			if a.has("boxes"):
				_spells(a.boxes)
			else:
				_words(str(a.get("text", "")), "", 13)
			return true
	if c.is_empty():
		return false
	var text := str(c.text)
	var lines := text.split("\n")
	_head(c.name, lines[1] if lines.size() > 1 else "", Words.COLORS[Words.look({"frame": c.frame, "speed": c.timing})], id)
	if c.has("boxes"):
		_spells(c.boxes)
	else:
		_words("\n".join(lines.slice(2)), "", 13)
	if c.get("packs"):
		_words("Packs: " + ", ".join(c.packs), "Small")
	return true

func _notes(id: Variant) -> void:
	for n: Dictionary in Words.notes(view).get(id, []):
		_words(n.text, "Bold", 11).add_theme_color_override("font_color", Color("d9b3ff") if n.kind == "secret" else Color("8db8f5") if n.mine else Color("f0a09c"))

func _statuses(x: Dictionary) -> void:
	var lines := []
	for s: Dictionary in x.statuses if x.get("statuses") is Array else []:
		var t := Words.status_text(view, s)
		if t:
			lines.push_front("• " + t)
	if lines:
		_words("Statuses", "Bold")
		_words("\n".join(lines))

func _maps(x: Dictionary) -> void:
	var lines := Words.map_lines(view, x)
	if lines.is_empty():
		return
	_words("Maps", "Bold")
	for t: String in Words.stat_steps(view, x):
		_words(t, "Bold").add_theme_color_override("font_color", Color("c9a54a"))
	for m: Dictionary in lines:
		var p := PanelContainer.new()
		var s := StyleBoxFlat.new()
		s.bg_color = Color(1, 1, 1, 0.03)
		s.border_color = Color("c9a54a", 0.5)
		s.border_width_left = 2
		s.set_content_margin_all(5)
		p.add_theme_stylebox_override("panel", s)
		var c := VBoxContainer.new()
		c.add_theme_constant_override("separation", 1)
		p.add_child(c)
		%Body.add_child(p)
		var head := HBoxContainer.new()
		c.add_child(head)
		var name_ := SpellBoxes._label(m.name, "Bold", 12)
		name_.size_flags_horizontal = SIZE_EXPAND_FILL
		name_.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		head.add_child(name_)
		head.add_child(SpellBoxes._label(m.tag, "Tiny", 10))
		c.add_child(SpellBoxes._label(m.source, "Small", 11))
		for t: Array in [[m.desc, 12, true], [m.text, 11, _open.has(m.key)]]:
			if t[0] and t[2]:
				var l := SpellBoxes._label(t[0], "", t[1])
				l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
				c.add_child(l)
		if m.text:
			var b := Button.new()
			b.text = ("▾" if _open.has(m.key) else "▸") + " Details"
			b.theme_type_variation = "PlainButton"
			b.add_theme_font_size_override("font_size", 11)
			b.alignment = HORIZONTAL_ALIGNMENT_LEFT
			b.pressed.connect(func() -> void:
				if not _open.erase(m.key):
					_open[m.key] = true
				show_thing(_shown, _pinned))
			c.add_child(b)
