class_name Words
## What a seat's view means for the screen: names, questions, which click answers what, what the client does by itself. No rules here:
## everything is read from the view and the list of legal commands.

const STOPS := ["value", "combat", "passing", "stackEmpty"]
const STOP_NAMES := {"value": "Value spell", "combat": "Combat spell", "passing": "Passing spell", "stackEmpty": "Stack emptied"}
const FINGERS := ["thumb", "index", "middle", "ring", "pinky"]
const PILES := {"gy": "GY", "exile": "exile", "deck": "deck", "extra": "extra deck", "hand": "hand"}
const REASONS := {
	"over": "The game is over", "choice": "A question must be answered first", "cancel": "This can no longer be taken back",
	"answerCount": "Pick the number asked for", "answerOption": "That is not one of the options", "turn": "Not your turn",
	"priority": "It is not your move", "cost": "Its cost cannot be paid", "cond": "Its condition is not met",
	"target": "No legal target", "speed": "Too slow to use now", "ap": "Not enough action points", "stale": "The game has moved on",
	"wait": "The bot is thinking", "forbidden": "An effect forbids it", "once": "Already used this turn", "attackCounter": "It has no attack counter",
}
const AUTO_KINDS := ["target", "pick", "material", "zone", "mode", "other"]

static func reason(why: String) -> String:
	return REASONS.get(why, "Not possible now (%s)" % why)

static func option_key(x: Variant) -> String:
	return str(x)

static func is_player(x: Variant) -> bool:
	return x is int or x is float

static func about(v: Dictionary) -> Dictionary:
	var c: Variant = v.get("choice")
	if c is Dictionary and c.get("about") is Dictionary:
		return c.about
	return {}

## This seat is asked something now.
static func is_asked(v: Dictionary) -> bool:
	return v.get("choice") is Dictionary and not v.choice.get("waiting", false) and v.choice.has("options")

static func object(v: Dictionary, x: Variant) -> Dictionary:
	return v.objs.get(x, {}) if x is String else {}

static func name_of(v: Dictionary, x: Variant) -> String:
	var o := object(v, x)
	if o.get("hidden", false):
		return "a hidden card"
	return str(o.get("name", x))

static func zone_name(v: Dictionary, key: String) -> String:
	var z: Dictionary = v.zones[key]
	return "%s %s %s" % ["your" if z.owner == v.seat else "your foe's", FINGERS[z.column], z.row]

static func option_name(v: Dictionary, x: Variant) -> String:
	if is_player(x):
		return "You" if int(x) == v.seat else "Your foe"
	var s := str(x)
	var a := about(v)
	if s == "yes" or s == "no":
		return s.capitalize()
	if s.begins_with("name:") or s.begins_with("type:"):
		return s.substr(5)
	if s == "deck" and a.get("kind") == "arrange":
		return "Your deck" if a.get("whose") == v.seat else "Your foe's deck"
	if a.get("labels") is Dictionary and a.labels.has(s):
		return a.labels[s]
	if a.get("kind") == "order" and s.begins_with("t"):
		return name_of(v, a.triggers[int(s.substr(1))].self)
	if v.objs.has(s):
		var o: Dictionary = v.objs[s]
		var at := str(o.get("place", {}).get("at", "")) if o.get("place") is Dictionary else ""
		var where := ""
		if PILES.has(at) and a.get("kind") != "arrange":
			where = " (%s %s)" % ["your" if o.get("owner") == v.seat else "your foe's", PILES[at]]
		return name_of(v, s) + where
	if v.zones.has(s):
		return zone_name(v, s)
	if s.begins_with("mode"):
		return "Mode " + s.substr(4)
	return s

## How an option is answered: "player" (a life bar), "zone", "table" (a card on the board or in the hand), "stack", or "list" (the panel).
static func how(v: Dictionary, x: Variant) -> String:
	if about(v).get("kind") in ["order", "arrange"]:
		return "list"
	if is_player(x):
		return "player"
	if v.zones.has(x):
		return "zone"
	if x in v.stack:
		return "stack"
	for z: Dictionary in v.zones.values():
		if z.main == x or x in z.supports:
			return "table"
	return "table" if x in v.piles.hand[v.seat] else "list"

## What is asked: {title, list: the options shown in the panel, quick: one click answers it, cancel, back}; {} = nothing.
static func question(v: Dictionary, asker := "") -> Dictionary:
	if not is_asked(v):
		return {}
	var c: Dictionary = v.choice
	var a := about(v)
	var kind := str(a.get("kind", ""))
	var quick: bool = c.n == 1 and c.min == 1 and not kind in ["order", "arrange"]
	var who := ""
	var from := source(v, asker)
	if from and kind != "order":
		who = name_of(v, from) + ": "
	var title := str(a.prompt) if a.get("prompt") else ""
	if title == "":
		match kind:
			"order": title = "Order the triggers"
			"may": title = "Use this trigger?"
			"sayYes": title = "Yes or no?"
			"mode": title = "Choose a mode"
			"name": title = "Declare a card name"
			"type": title = "Declare a type"
			"arrange": title = "Put the cards back"
			"material": title = "Material %d of %d for %s" % [a.i, a.of, name_of(v, a.card)]
			"zone": title = "Choose a zone"
			_: title = "Choose %s" % amount(c)
	elif not quick and not kind in ["order", "arrange"]:
		title += " (%s)" % amount(c)
	var shown: Array = c.options.filter(func(x: Variant) -> bool: return how(v, x) == "list")
	return {"title": who + title, "kind": kind, "list": shown, "quick": quick, "cancel": c.get("cancel", false), "back": c.get("back", false),
		"cancel_text": "Cancel " + str(c.cancelName) if c.get("cancelName") else "Cancel"}

static func amount(c: Dictionary) -> String:
	if c.min == c.n:
		return str(c.n)
	return "up to %d" % c.n if c.min == 0 else "%d to %d" % [c.min, c.n]

## The picks after a click on an option: a second click takes it back, a single pick is replaced.
static func toggle(c: Dictionary, picks: Array, x: Variant) -> Array:
	if not x in c.options:
		return picks
	var out := picks.duplicate()
	if x in out:
		out.erase(x)
	elif c.n == 1:
		out = [x]
	elif out.size() < c.n:
		out.append(x)
	return out

## The option a click on a thing stands for: the summon, else its zone; null = none.
static func option_at(v: Dictionary, id: Variant, zone: Variant) -> Variant:
	if is_asked(v):
		for x: Variant in [id, zone]:
			if x != null and x in v.choice.options and how(v, x) != "list":
				return x
	return null

## The answer the client gives by itself to a question with one possible answer, when the player wants that for its kind; else null.
static func auto_answer(v: Dictionary, wanted: Dictionary) -> Variant:
	if not is_asked(v):
		return null
	var c: Dictionary = v.choice
	var kind := str(about(v).get("kind", "other"))
	if kind in ["order", "arrange", "may", "sayYes"]:
		return null
	if not kind in AUTO_KINDS:
		kind = "other"
	if not wanted.get(kind, false) or c.options.is_empty() or c.options.size() > c.n:
		return null
	return c.options.slice(0, c.n)

## The command of the seat's own Combat or Passing spell when it is legal now; else {}.
static func role_command(v: Dictionary, actions: Array, role: String) -> Dictionary:
	var spells: Array = v.players[v.seat].get("abilities", [])
	for i in spells.size():
		if spells[i].get("role") == role:
			for c: Dictionary in actions:
				if c.t == "activate" and str(c.obj) == "player" and c.i == i:
					return c
	return {}

static func has_role(v: Dictionary, role: String) -> bool:
	return v.players[v.seat].get("abilities", []).any(func(a: Dictionary) -> bool: return a.get("role") == role)

static func command(actions: Array, t: String) -> Dictionary:
	for c: Dictionary in actions:
		if c.t == t:
			return c
	return {}

## What the client does by itself: a pass, or the Passing spell of a turn with nothing left to do; {} = the player decides.
static func auto_command(v: Dictionary, actions: Array, settings: Dictionary) -> Dictionary:
	if v.get("choice") or v.get("result") or settings.auto_actions == "always":
		return {}
	var pass_it := command(actions, "pass")
	if not pass_it.is_empty():
		if _stopped(v):
			return {}
		var could := actions.any(func(c: Dictionary) -> bool: return c.has("card") or c.has("obj"))
		return pass_it if settings.auto_actions == "off" or not could else {}
	if not settings.auto_turn or v.turn.player != v.seat:
		return {}
	var end := role_command(v, actions, "passing")
	var nothing_left: bool = v.players[v.seat].ap == 0 if settings.auto_actions == "off" else actions.size() == 1
	return end if nothing_left else {}

static func _stopped(v: Dictionary) -> bool:
	if v.stack.is_empty():
		return false
	var role: Variant = object(v, v.stack[0]).get("role")
	var stops: Variant = v.players[v.seat].get("stops")
	if not role or not stops is Dictionary:
		return false
	return stops.get("own" if v.turn.player == v.seat else "opp", {}).get(role, false)

static func attack_counters(o: Dictionary) -> int:
	var n := 0
	for s: Dictionary in o.get("statuses", []):
		if s.kind == "counter" and s.name == "attack" and s.amount > 0:
			n += s.amount
	return n

## The things a player can do with one card or summon: [{text, cmd}].
static func menu(v: Dictionary, actions: Array, id: String) -> Array:
	var o := object(v, id)
	var out := []
	for c: Dictionary in actions:
		if c.get("card") != id and str(c.get("obj")) != id:
			continue
		var text := "Play"
		if c.t == "attack":
			text = "Attack"
		elif c.t == "activate":
			var a: Dictionary = o.get("abilities", [])[c.i] if c.i < o.get("abilities", []).size() else {}
			text = "%s: %s" % [a.get("speed", "Activate"), a.get("name", "ability %d" % (c.i + 1))]
		out.append({"text": text, "cmd": c})
	return out

## A command the player should think about twice: {text, yes, no}; {} = none.
static func warning(v: Dictionary, actions: Array, c: Dictionary) -> Dictionary:
	if c.t == "cast":
		var o := object(v, c.card)
		if o.get("noRoom"):
			return {"text": "You have no free %s zone: %s will not be summoned and goes to the GY. Cast it anyway?" % [o.noRoom, o.name], "yes": "Cast it", "no": "Keep it"}
	if c == role_command(v, actions, "passing"):
		var n := 0
		for a: Dictionary in actions:
			if a.t == "attack":
				for s: Dictionary in object(v, a.obj).get("statuses", []):
					if s.kind == "counter" and s.name == "attack" and s.amount > 0 and s.get("until") in ["passingPut", "turnEnd", "turnEnd:%d" % v.seat]:
						n += 1
						break
		if n:
			return {"text": "%s can still attack, and the attack counters end with the turn. End your turn?" % ("A summon of yours" if n == 1 else "%d summons of yours" % n), "yes": "End turn", "no": "Keep attacking"}
	return {}

## The kind of a card for its colour: unit, enchantment, spell, slow, extra, ability.
static func look(o: Dictionary) -> String:
	if o.get("type") == "summon":
		return "unit" if o.get("kind") == "unit" else "enchantment"
	match o.get("frame", ""):
		"summonUnit": return "unit"
		"extraDeckUnit": return "extra"
		"summonEnchantment": return "enchantment"
		"spell": return "spell" if o.get("speed") in ["Quick", "Fast"] else "slow"
		"character": return "ability"
	return "ability"

const COLORS := {"unit": Color("f0821e"), "enchantment": Color("3cb34a"), "spell": Color("e04fc8"), "slow": Color("9a5cf0"),
	"ability": Color("45d4e8"), "extra": Color("ececec")}
const PLAYER_COLORS := [Color("3f7fd8"), Color("d4524f")]

## The numbers on a card: {power, hp} as texts with the change from what is printed ("up", "down", ""); missing = none.
static func numbers(o: Dictionary) -> Dictionary:
	var out := {}
	if o.get("hidden", false) or o.get("suppressed", false):
		return out
	var printed: Dictionary = o.printed if o.get("printed") is Dictionary else {}
	if o.get("type") == "summon":
		if o.get("power") != null:
			out.power = [o.power, printed.get("power", o.power)]
		out.hp = [o.get("hp", 0), printed.get("hp", o.get("hp", 0))]
	elif not printed.is_empty():
		if printed.get("power") != null:
			out.power = [printed.power, printed.power]
		out.hp = [printed.hp, printed.hp]
	elif o.has("spellHp"):
		out.hp = [o.spellHp, o.spellHp]
	return out

## The boxes of a thing's text: its own when its spells changed, else its card's.
static func boxes(v: Dictionary, o: Dictionary) -> Array:
	if o.get("boxes"):
		return o.boxes
	return v.get("cards", {}).get(o.get("cardId"), {}).get("boxes", [])

static func type_line(v: Dictionary, o: Dictionary) -> String:
	return v.get("cards", {}).get(o.get("cardId"), {}).get("typeLine", "")

static func status_text(v: Dictionary, s: Dictionary) -> String:
	var from := " from " + name_of(v, s.source) if s.get("source") is String and v.objs.has(s.source) else ""
	var ends := until_text(v, str(s.get("until", "")))
	var until := " (%s)" % ends if ends else ""
	match s.kind:
		"damage": return "%d damage%s%s%s" % [s.amount, ", non-lethal" if "nonLethal" in s.get("flags", []) else "", from, until]
		"paid": return "Paid %d life%s" % [s.amount, from]
		"stackDamage": return "%d damage on the stack%s" % [s.amount, from]
		"counter": return "%d %s counter%s" % [s.amount, s.name, "" if s.amount == 1 else "s"]
		"revealed": return "Revealed"
	return ""

static func until_text(v: Dictionary, until: String) -> String:
	if until == "turnEnd":
		return "until end of turn"
	if until == "passingPut":
		return "until the Passing spell is put on the stack"
	if until.begins_with("turnEnd:"):
		return "until %s turn ends" % ("your" if int(until.substr(8)) == v.seat else "your foe's")
	return ""

# ---- what maps (changes) a thing: the Maps section of the inspector
const MAP_NAMES := {"power": "Power", "maxHp": "Max HP", "canBeAffected": "Affected by effects", "attackSpeed": "Attack speed",
	"canActivate": "Activate spells usable", "canArrive": "Can arrive on the board", "whereCardGoes": "Where cards go",
	"damageTo": "Damage taken", "damageGoesTo": "Damage goes to", "spellEffect": "Spell replaced", "whenDamageDealt": "Damage dealt",
	"diesAtLethal": "Dies at lethal damage", "gainLife": "Life gain", "whenLifeGained": "Life gained", "whenCannotDraw": "Empty deck",
	"whenMainLeaves": "Main summon left", "canFillSlot": "Fits as material", "canResolve": "Resolves", "spellsOf": "Spells",
	"controllerAfterCast": "Controller once cast", "canUseSpells": "Spells usable", "stackHp": "HP on the stack",
	"summonAs": "Summoned as", "typesOf": "Types", "visibleTo": "Seen by", "canUseZone": "Zone usable"}

static func map_source(v: Dictionary, m: Dictionary) -> String:
	if m.get("hidden"):
		return "a hidden source"
	if is_player(m.get("source")):
		var a: Variant = v.players[int(m.source)].get("avatar")
		return str(a.name) if a is Dictionary else "you" if int(m.source) == v.seat else "your foe"
	return str(m.sourceName) if m.get("sourceName") else "an effect"

## [{key, name, tag (how long), source, desc, text}], the newest first
static func map_lines(v: Dictionary, x: Dictionary) -> Array:
	var out := []
	for m: Dictionary in x.get("maps", []) if x.get("maps") is Array else []:
		var hidden: bool = m.get("hidden", false)
		var tag := "passive"
		if m.kind == "status":
			tag = until_text(v, str(m.get("until", "")))
			if tag == "":
				tag = {"leaves": "until it leaves", "never": "permanent"}.get(str(m.get("until", "")), "status")
		out.append({"key": "%s:%s" % [m.get("seq"), m.map], "name": MAP_NAMES.get(m.map, str(m.map).capitalize().to_lower().capitalize()), "tag": tag,
			"source": map_source(v, m) + (" · " + str(m.spell) if m.get("spell") and not hidden else ""),
			"desc": "" if hidden or not m.get("desc") else str(m.desc),
			"text": "" if hidden or not m.get("text") else ("becomes: " if m.kind == "status" else "") + str(m.text)})
	return out

## "Power 3 → 4 (War Drum) → 8 (a hidden source)"
static func stat_steps(v: Dictionary, x: Dictionary) -> Array:
	var out := []
	if not x.get("base") is Dictionary or not x.get("maps") is Array:
		return out
	for k: String in ["power", "maxHp"]:
		var steps: Array = x.maps.filter(func(m: Dictionary) -> bool: return m.map == k and m.get("after") != null)
		if steps.is_empty() or x.base.get(k) == null:
			continue
		steps.reverse()
		var words := ["%s %s" % [MAP_NAMES[k], x.base[k]]]
		for m: Dictionary in steps:
			words.append("%s (%s)" % [m.after, map_source(v, m)])
		out.append(" → ".join(words))
	return out

# ---- the table
## Every summon that holds an attack counter, and an attacker whose attack is on the stack.
static func sword_ids(v: Dictionary) -> Dictionary:
	var out := {}
	for z: Dictionary in v.zones.values():
		if z.main and attack_counters(object(v, z.main)) > 0:
			out[z.main] = true
	for x: String in v.stack:
		var o := object(v, x)
		if o.get("type") == "attack" and o.get("source"):
			out[o.source] = true
	return out

static func _targets(o: Dictionary) -> Array:
	var out := []
	for t: Variant in o.get("targets", []) if o.get("targets") is Array else []:
		for x: Variant in t if t is Array else [t]:
			if not x in out:
				out.append(x)
	return out

static func targets(o: Dictionary) -> Array:
	return _targets(o)

## id -> [{text, mine, sure}]: what targets it, and the secrets that are or may be on it.
static func notes(v: Dictionary) -> Dictionary:
	var out := {}
	var stack: Array = v.stack.duplicate()
	stack.reverse()
	for x: String in stack:
		var o := object(v, x)
		if o.get("type") == "attack":
			continue
		for t: Variant in _targets(o):
			out.get_or_add(t, []).append({"text": "◎ Targeted by " + str(o.get("name")), "mine": o.get("controller") == v.seat, "kind": "target", "sure": true})
	var found := {}
	for r: Dictionary in v.get("secrets", []) if v.get("secrets") is Array else []:
		var sure: bool = r.get("on") != null
		for x: Variant in [r.on] if sure else r.cands:
			var key := "%s|%s|%s" % [x, r.get("name"), sure]
			if found.has(key):
				found[key].n += 1
				continue
			found[key] = {"name": str(r.name) if r.get("name") else "an effect", "n": 1, "mine": r.by == v.seat, "kind": "secret", "sure": sure}
			out.get_or_add(x, []).append(found[key])
	for s: Dictionary in found.values():
		s.text = "Secret: %s%s" % [s.name, " ×%d" % s.n if s.n > 1 else ""] if s.sure else "Might have %s%s" % ["up to %d " % s.n if s.n > 1 else "", s.name]
	return out

## Which object asks the question on screen: the trigger being put on the stack, the card being cast (asker), else the top of the stack.
static func source(v: Dictionary, asker: String) -> String:
	var a := about(v)
	if a.get("trigger") is Dictionary:
		return str(a.trigger.self)
	if a.get("kind") == "order":
		return ""
	return asker if asker else str(v.stack[0]) if not v.stack.is_empty() else ""

## The fusion panel: {step: "unit"} or {step: "material", unit, slot, of, picked, included, slots (words of each)}; {} = another question.
static func fusion(v: Dictionary) -> Dictionary:
	if not is_asked(v) or v.choice.options.is_empty():
		return {}
	var a := about(v)
	if a.get("kind") == "material":
		var lines := []
		for b: Dictionary in v.get("cards", {}).get(object(v, a.card).get("cardId"), {}).get("boxes", []):
			if b.kind == "materials":
				for l: Dictionary in b.lines:
					if l.k == "mat":
						lines.append(l.t)
		var slots := []
		for i in int(a.of):
			slots.append(lines[i] if i < lines.size() else "Material %d" % (i + 1))
		return {"step": "material", "unit": a.card, "slot": int(a.i), "of": int(a.of), "picked": a.get("picked", []), "included": a.get("included", []), "slots": slots}
	var extra: Array = v.piles.extra[v.seat]
	if a.get("kind") == "pick" and v.choice.n == 1 and v.choice.options.all(func(x: Variant) -> bool: return x in extra):
		return {"step": "unit"}
	return {}

## The new objects of the stack, the summons that came and died, the life and HP that changed, the cards milled, the arrivals refused.
static func changes(a: Dictionary, b: Dictionary) -> Dictionary:
	var out := {"stack": [], "enters": [], "dies": [], "hits": [], "mills": [], "refused": []}
	if a.is_empty() or a.seat != b.seat:
		return out
	out.stack = b.stack.filter(func(x: String) -> bool: return not x in a.stack)
	for p in 2:
		if a.players[p].life != b.players[p].life:
			out.hits.append({"player": p, "n": b.players[p].life - a.players[p].life})
		for x: String in b.piles.gy[p]:
			if not x in a.piles.gy[p] and object(b, x).get("from") == "deck":
				out.mills.append({"id": x, "p": p})
	for x: String in b.objs:
		var was := object(a, x)
		var now := object(b, x)
		var here: bool = now.get("place") is Dictionary and now.place.get("at") == "board"
		var there: bool = was.get("place") is Dictionary and was.place.get("at") == "board"
		if here and not there and not now.get("suppressed", false):
			out.enters.append(x)
		if there and not here and now.get("died"):
			out.dies.append(x)
		if now.get("type") == "summon" and was.get("hp") != null and now.get("hp") != null and was.hp != now.hp:
			out.hits.append({"id": x, "n": now.hp - was.hp})
	var seen: Array = (a.refused if a.get("refused") is Array else []).map(func(r: Dictionary) -> int: return r.seq)
	for r: Dictionary in b.refused if b.get("refused") is Array else []:
		if not r.seq in seen:
			out.refused.append(r)
	return out

const WHY := {"life": "no life left", "deck": "a draw from an empty deck", "surrender": "surrender", "left": "the other player left", "effect": "a card effect"}
