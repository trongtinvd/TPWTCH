class_name PilePanel
extends PanelContainer
## The cards of a pile, the newest first; of a deck only the ones this seat knows.

signal picked(id: String)
signal hovered(id: Variant)
signal closed

const TITLES := {"deck": "Deck", "gy": "Graveyard", "exile": "Exile", "extra": "Extra deck"}

func _ready() -> void:
	%PileClose.pressed.connect(func() -> void: closed.emit())

func show_pile(v: Dictionary, p: int, pile: String, who: String, usable: Dictionary) -> void:
	var n: int = v.players[p].counts[pile]
	%PileTitle.text = "%s · %s (%d)" % [who, TITLES[pile], n]
	for x in %PileRows.get_children():
		x.queue_free()
	var ids := Board3D.pile_ids(v, p, pile)
	%PileNote.visible = pile == "deck" or ids.is_empty()
	%PileNote.text = ("The cards you know in it:" if ids else "No known cards.") if pile == "deck" else "Empty"
	var notes := Words.notes(v)
	for i in ids.size():
		var o := Words.object(v, ids[i])
		var known: bool = o.get("cardId") != null and not o.get("hidden", false)
		var row := CardRow.new()
		row.show_card(str(o.cardId) if known else "", str(o.name) if known else "Hidden card", Words.COLORS[Words.look(o)] if known else Color("666666"))
		var hue := 0.764 if pile in ["gy", "exile"] else 0.117  # the newest strongest
		row.tint = Color.from_hsv(hue, 0.75, 0.95, 0.12 + 0.5 * (1.0 - float(i) / (ids.size() - 1) if ids.size() > 1 else 1.0))
		var place := str(i + 1)
		if pile == "deck":
			var k: Dictionary = v.known[p][i]
			place = str(k.pos) if k.get("pos") else "?"
		row.number = place
		var under := []
		if pile == "extra" and o.get("track") is Array:
			for m: Variant in o.track:
				if m is Dictionary and m.get("if") is Dictionary:
					under.append(SpellBoxes.numbers(m["if"]))
		for note: Dictionary in notes.get(ids[i], []):
			under.append(note.text)
		row.sub = "\n".join(under.filter(func(t: String) -> bool: return t != ""))
		row.kind = "face down" if o.get("place") is Dictionary and o.place.get("down") else ""
		if usable.has(ids[i]) or o.get("ready") == true:
			row.ring = Color("3fe07a")
		elif o.get("ready") == false:
			row.modulate.a = 0.55
		row.pressed.connect(func() -> void:
			if known:
				picked.emit(ids[i]))
		row.mouse_entered.connect(func() -> void: hovered.emit(ids[i]))
		row.mouse_exited.connect(func() -> void: hovered.emit(null))
		%PileRows.add_child(row)
