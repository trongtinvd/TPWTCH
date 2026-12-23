class_name SpellTree
## The nodes a spell is built from (engine-cpp/cards/catalog.json, asked from the rules library) and how trees of them are changed.
## A tree is a list: ["draw", ["player", "me"], ["value", 1]]. A place in a spell is a path: ["effect", 0, 2].

const PLACES := ["hand", "board", "support", "gy", "exile", "deck", "extra", "stack"]

static var catalog := {}
static var _nodes := {}

## Asks for the nodes once. false: the rules library is older than this project.
static func load_catalog() -> bool:
	if catalog.is_empty():
		var got := Library.request({"do": "catalog"})
		if not got.has("nodes"):
			return false
		catalog = got
		for n: Dictionary in catalog.nodes:
			_nodes[n.id] = n
	return true

## The description of a node, {} when there is none with this name.
static func node(id: Variant) -> Dictionary:
	return _nodes.get(id, {})

static func fits(slot_type: String, id: String) -> bool:
	return node(id).get("ret") in catalog.accepts.get(slot_type, [])

## A new node: choices take their first option, numbers 0, its slots are empty.
static func make(id: String) -> Array:
	var out: Array = [id]
	for a: Dictionary in node(id).args:
		if a.get("rest", false) or a.get("ask", false):
			break
		out.append(a.opts[0] if a.kind == "enum" else a.get("def", 0 if a.t == "num" else "") if a.kind == "lit" else null)
	return tidy(out)

## The description of argument i of a node (1 = the first), {} when it takes no such one.
static func arg(d: Dictionary, i: int) -> Dictionary:
	if d.is_empty():
		return {}
	if i <= d.args.size():
		return d.args[i - 1]
	return d.args[-1] if d.args and d.args[-1].get("rest", false) else {}

## Leaves out what may be left out at the end of a node and is empty.
static func tidy(tree: Array) -> Array:
	var d := node(tree[0]) if tree else {}
	while tree.size() > 1 and arg(d, tree.size() - 1).get("tail", false) and tree[-1] in [null, ""]:
		tree.pop_back()
	return tree

## The first place of the repeating part of a node.
static func first_rest(tree: Array) -> int:
	var args: Array = node(tree[0]).get("args", [])
	return args.size() if args and args[-1].get("rest", false) else 999

static func get_at(x: Variant, path: Array) -> Variant:
	for k: Variant in path:
		if x is Array and k is int and k < x.size() or x is Dictionary and x.has(k):
			x = x[k]
		else:
			return null
	return x

## Puts a value at a place; the empty arguments before it come along.
static func set_at(x: Variant, path: Array, value: Variant) -> void:
	var o: Variant = get_at(x, path.slice(0, -1))
	if o is Array:
		while o.size() <= path[-1]:
			o.append(null if arg(node(o[0]), o.size()).get("kind") == "slot" else "")
		o[path[-1]] = value
		if o and o[0] is String:
			tidy(o)
	elif o is Dictionary:
		o[path[-1]] = value

## The lists of named trees of a spell: its field -> the field of a tree in it.
const NAMED := {"params": "value", "materials": "where"}

## A new spell. kind: activate, trigger, passive, default (what the card does when it resolves), rule (how an extra deck unit is summoned).
## frame: of its card; "" = a boss or a stage, whose spells work without a place
static func new_spell(kind: String, frame := "") -> Dictionary:
	if kind == "rule":
		return {"kind": kind, "condition": null, "materials": []}
	var s := {"name": "", "kind": kind}
	if kind in ["activate", "default"]:
		s.speed = "Slow"
	if kind in ["activate", "trigger"]:
		s.merge({"hp": 1, "oncePerTurn": false})
	if kind == "trigger":
		s.merge({"when": null, "may": true})
	if kind != "passive":
		s.merge({"cond": null, "cost": [], "params": []})
	s.effect = []
	if frame and kind != "default":
		s["in"] = (catalog.frames[frame].where as Array).duplicate()
	return s

## One of the three spells every avatar has.
static func role_spell(role: String) -> Dictionary:
	var s := new_spell("trigger" if role == "value" else "activate")
	s.merge({"name": role.capitalize() + " spell", "hp": 0, "role": role}, true)
	if role == "value":
		s.merge({"when": ["onTurnStart", ["player", "me"]], "may": false}, true)
	if role == "passing":
		s.effect = [["endTurn", ["player", "me"]]]
	return s

static func new_boss() -> Dictionary:
	return {"v": 2, "frame": "character", "id": "", "name": "", "art": "", "spellHp": 0, "life": 20,
		"race": {"distance": 0, "speed": 1, "acceleration": 0},
		"activate": [role_spell("combat"), role_spell("passing")], "trigger": [role_spell("value")], "passive": []}

static func new_stage() -> Dictionary:
	return {"id": "", "name": "", "activate": [], "trigger": [], "passive": []}

## A new card with every field a frame can have; what its frame does not use is left out of the file (as_file).
static func new_card() -> Dictionary:
	return {"v": 2, "frame": "spell", "id": "", "name": "", "packs": [], "types": [], "art": "", "spellHp": 0, "summonHp": 1, "summonPower": 0,
		"token": false, "summonRule": new_spell("rule"), "defaultSpell": new_spell("default"), "activate": [], "trigger": [], "passive": []}

## Another frame. A default spell and places that were not touched follow it; the one of a summon frame starts with its summon node.
static func set_frame(card: Dictionary, frame: String) -> void:
	var was: Dictionary = catalog.frames[card.frame]
	var now: Dictionary = catalog.frames[frame]
	if now.effect or card.defaultSpell.effect == was.effect:
		card.defaultSpell.effect = now.effect.duplicate(true)
	for l: String in ["activate", "trigger", "passive"]:
		for s: Dictionary in card[l]:
			if s.get("in") == was.where:
				s["in"] = now.where.duplicate()
	card.frame = frame

## The first node of the default spell, given by the frame; "" = none.
static func locked(frame: String) -> String:
	var effect: Array = catalog.frames.get(frame, {}).get("effect", [])
	return effect[0][0] if effect else ""

## The card as its file has it: only what its frame uses.
static func as_file(card: Dictionary) -> Dictionary:
	var frame: Dictionary = catalog.frames[card.frame]
	var out := {}
	for k: String in ["v", "frame", "id", "name", "packs", "types", "art", "spellHp", "summonHp", "summonPower", "token", "capsule", "summonRule", "defaultSpell", "activate", "trigger", "passive"]:
		var use := card.has(k)
		match k:
			"packs", "types": use = use and not card[k].is_empty()
			"summonHp": use = frame.summon
			"summonPower": use = frame.power
			"token": use = card.frame in ["summonEnchantment", "summonUnit"]
			"capsule": use = card.get(k, false)
			"summonRule": use = card.frame == "extraDeckUnit"
		if use:
			out[k] = card[k]
	return out

## The parts of a spell in reading order: [title, key, type of its slot, is it a list?]
static func parts(spell: Dictionary) -> Array:
	var when := [["when", "when", "event", false]] if spell.has("when") else []
	match spell.kind:
		"passive": return [["passive", "effect", "passive", true]]
		"rule": return [["condition", "condition", "num", false], ["materials", "materials", "num", true]]
	var out := when + ([] if spell.kind == "trigger" else [["if", "cond", "num", false]])
	return out + [["cost", "cost", "action", true], ["params", "params", "any", true], ["do", "effect", "action", true]]

## The nodes and the slots that must be filled, top to bottom: [{path}, {path, type, empty}]
static func order(spell: Dictionary) -> Array:
	var out := []
	for p: Array in parts(spell):
		if NAMED.has(p[1]):
			for i in spell[p[1]].size():
				_visit(spell[p[1]][i][NAMED[p[1]]], [p[1], i, NAMED[p[1]]], p[2], false, out)
		elif p[3]:
			for i in spell[p[1]].size():
				_visit(spell[p[1]][i], [p[1], i], p[2], false, out)
		else:
			_visit(spell.get(p[1]), [p[1]], p[2], p[1] in ["cond", "condition"], out)
	return out

static func _visit(tree: Variant, path: Array, type: String, may_be_empty: bool, out: Array) -> void:
	if tree == null:
		if not may_be_empty:
			out.append({"path": path, "type": type, "empty": true})
		return
	out.append({"path": path})
	if not tree is Array:
		return
	var d := node(tree[0])
	for i in range(1, maxi(tree.size(), d.get("args", []).size() + 1)):
		var a := arg(d, i)
		if a.get("kind") != "slot" or a.get("rest", false) and i >= tree.size():
			continue
		_visit(tree[i] if i < tree.size() else null, path + [i], a.t, a.get("opt", false) or a.get("tail", false), out)

## Where the next node goes after the one at this place: {path, type, append} or {}
static func next_slot(spell: Dictionary, at: Array) -> Dictionary:
	var tree: Array = get_at(spell, at)
	var inside := _slot_in(tree, at)
	if inside:
		return inside
	var list := order(spell)
	var i := 0
	while i < list.size() and list[i].path != at:
		i += 1
	for x: Dictionary in list.slice(i + 1):
		if x.get("empty", false):
			return {"path": x.path, "type": x.type, "append": false}
	return {}

static func _slot_in(tree: Array, path: Array) -> Dictionary:
	var args: Array = node(tree[0]).get("args", [])
	for i in range(1, args.size() + 1):
		var a: Dictionary = args[i - 1]
		if a.kind != "slot" or a.get("opt", false) or a.get("tail", false):
			continue
		if a.get("rest", false):
			return {"path": path, "type": a.t, "append": true}
		if i >= tree.size() or tree[i] == null:
			return {"path": path + [i], "type": a.t, "append": false}
		var deeper := _slot_in(tree[i], path + [i])
		if deeper:
			return deeper
	return {}

## The function a map around this place changes: callArg reads its arguments.
static func mapped_around(spell: Dictionary, path: Array) -> String:
	for n in range(path.size() - 1, 0, -1):
		var t: Variant = get_at(spell, path.slice(0, n))
		if t is Array and t and t[0] in ["addMap", "passiveMap"] and path[n] is int and path[n] == 3 and t.size() > 2:
			return str(t[2])
	return ""

static func arg_names(function: String) -> Array:
	if catalog.engineRules.has(function):
		return catalog.engineRules[function]
	return node(function).get("args", []).map(func(a: Dictionary) -> String: return a.n)

## What a node takes and does, for its tooltip.
static func about(d: Dictionary) -> String:
	var args := []
	for a: Dictionary in d.args:
		args.append(a.n + ": " + ("|".join(a.opts) if a.kind == "enum" else str(a.t)) + ("..." if a.get("rest", false) else ""))
	return "%s(%s) → %s\n%s" % [d.id, ", ".join(args), d.ret, d.doc]
