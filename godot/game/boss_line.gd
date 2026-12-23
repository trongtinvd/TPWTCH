class_name BossLine
extends Resource
## Something the boss says during a battle. Made in the Inspector, in the list Lines of a Battle. Each is said once.

enum When {
	BATTLE_STARTS,
	BOSS_LIFE_BELOW,  ## the boss's life is at or below Number
	YOUR_LIFE_BELOW,  ## yours is
	TURN,  ## turn Number begins
	BOSS_SUMMONS,  ## a card of the boss comes to the board (Card: only that one)
	YOU_SUMMON,
	BOSS_SUMMON_DIES,
	YOUR_SUMMON_DIES,
	BOSS_CASTS,  ## the boss puts a card on the stack
	YOU_CAST,
	BOSS_WINS,
	BOSS_LOSES,
}

@export var when := When.BATTLE_STARTS
@export var number := 0
@export var card := ""  ## a card id: only for this card; empty = any
@export_multiline var text := ""
@export var voice: AudioStream

## What happened as [[when, number, card]]: is this line meant?
func fits(events: Array) -> bool:
	return events.any(func(e: Array) -> bool:
		if e[0] != when:
			return false
		match when:
			When.BOSS_LIFE_BELOW, When.YOUR_LIFE_BELOW: return e[1] <= number
			When.TURN: return e[1] == number
		return card.is_empty() or card == e[2])
